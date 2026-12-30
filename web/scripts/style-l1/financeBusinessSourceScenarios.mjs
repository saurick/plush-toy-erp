import path from 'node:path'
import { setERPFormDisplay } from './themeAssertions.mjs'
import { assertInViewport } from './pageLayoutViewport.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { BUSINESS_SEARCH_SCOPES } from '../../src/erp/utils/businessSearchScopes.mjs'
import { getBusinessModule } from '../../src/erp/config/businessModules.mjs'

import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { assertBusinessModalViewport } from './modalAssertions.mjs'
import { assertCompactSettingsModal } from './compactSettingsAssertions.mjs'

export function createFinanceBusinessSourceScenarios(deps) {
  const {
    assert,
    assertNoHorizontalOverflow,
    customerRuntimeEffectiveSession,
    expectHeading,
    expectText,
  } = deps

  const selectRow = async (page, businessNo) => {
    const row = page
      .getByRole('row')
      .filter({ has: page.getByText(businessNo, { exact: true }) })
      .first()
    await row.waitFor({ state: 'visible', timeout: 10_000 })
    const radio = row.getByRole('radio')
    if (await radio.count()) {
      await radio.check()
    } else {
      await row.click()
    }
    return row
  }

  const clickSelectionAction = async (page, actionName) => {
    const actionLabel = new RegExp(
      actionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'u'
    )
    const direct = page.getByRole('button', { name: actionLabel }).first()
    const more = page.getByRole('button', { name: /^更多操作，共/u }).first()
    await direct.or(more).first().waitFor({ state: 'visible' })
    if (await direct.isVisible().catch(() => false)) {
      await direct.click({ timeout: 10_000 })
      return direct
    }
    await more.click()
    const menu = page.locator('.erp-business-selection-action-menu:visible')
    const action = menu.getByRole('button', { name: actionLabel }).first()
    await action.click({ timeout: 10_000 })
    return more
  }

  const clearFilters = async (page) => {
    await page
      .locator('.erp-business-operation-panel button[aria-haspopup="dialog"]')
      .click()
    const filters = page.getByRole('dialog', { name: '筛选条件' })
    await filters.getByRole('button', { name: '清空筛选' }).click()
    await filters.getByRole('button', { name: '收起', exact: true }).click()
  }

  const assertFinanceSourceModal = async (
    page,
    { title, sourceNo, reconciliation = false }
  ) => {
    const modal = page.getByRole('dialog', { name: title }).last()
    await modal.waitFor({ state: 'visible', timeout: 10_000 })
    await assertCompactSettingsModal(page, modal, assert, { label: title, maxWidth: 480 })
    await modal.getByLabel('业务编号').waitFor({ state: 'visible' })
    if (reconciliation) await modal.getByLabel('发生时间').waitFor({ state: 'visible' })
    const modalText = String((await modal.innerText()) || '').replace(
      /\s+/gu,
      ' '
    )
    assert(
      modalText.includes(sourceNo),
      `${title} 应显示业务来源 ${sourceNo}: ${modalText}`
    )
    assert(
      modalText.includes(
        reconciliation ? '不是多单据核销' : '金额和币种由系统核算'
      ),
      `${title} 应说明来源锁定边界: ${modalText}`
    )
    const formLabels = await modal
      .locator('.ant-form-item-label label')
      .allTextContents()
    assert.deepEqual(
      formLabels.map((label) => label.trim()),
      reconciliation ? ['业务编号', '发生时间', '备注'] : ['业务编号', '备注'],
      `${title} 只允许填写当前来源的业务字段`
    )
    const noteInput = modal.getByLabel('备注')
    await noteInput.scrollIntoViewIfNeeded()
    await noteInput.waitFor({ state: 'visible' })
    for (const technicalText of [
      'source_type',
      'source_id',
      'idempotency_key',
      'RBAC',
      'API',
    ]) {
      assert.equal(
        modalText.includes(technicalText),
        false,
        `${title} 不应显示技术字段 ${technicalText}`
      )
    }
    return modal
  }

  const mockPayableSource = async (
    page,
    { factNo, sourceType, sourceID, sourceNo }
  ) => {
    await page.route('**/rpc/operational_fact', async (route) => {
      const body = route.request().postDataJSON() || {}
      if (body.method !== 'list_finance_facts') {
        await route.fallback()
        return
      }
      const now = Math.floor(Date.now() / 1000)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: body.id || 'finance-related-source',
          result: {
            code: 0,
            message: 'OK',
            data: {
              finance_facts: [
                {
                  id: 91,
                  fact_no: factNo,
                  fact_type: 'PAYABLE',
                  status: 'POSTED',
                  counterparty_type: 'SUPPLIER',
                  counterparty_id: 1,
                  amount: '70.00',
                  fee_amount: '0',
                  currency: 'CNY',
                  source_type: sourceType,
                  source_id: sourceID,
                  source_no: sourceNo,
                  occurred_at: now,
                  note: '关联单据跳转回归',
                  created_at: now,
                  updated_at: now,
                },
              ],
              total: 1,
              limit: 20,
              offset: 0,
            },
          },
        }),
      })
    })
  }

  const mockEmptyPaginatedLists = async (
    page,
    routePattern,
    recordKeyByMethod
  ) => {
    await page.route(routePattern, async (route) => {
      const body = route.request().postDataJSON() || {}
      const recordKey = recordKeyByMethod[body.method]
      if (!recordKey) {
        await route.fallback()
        return
      }
      const limit = Number(body.params?.limit || 200)
      const offset = Number(body.params?.offset || 0)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: body.id || `empty-${body.method}`,
          result: {
            code: 0,
            message: 'OK',
            data: {
              [recordKey]: [],
              total: 0,
              limit,
              offset,
            },
          },
        }),
      })
    })
  }

  const openPayableSource = async (page, factNo) => {
    await expectHeading(page, '应付与对账')
    const row = await selectRow(page, factNo)
    await row.locator('a.erp-source-document-link').click()
  }

  return [
    {
      name: 'finance-source-adjustment-compact-desktop',
      path: '/erp/finance/payables',
      auth: 'admin',
      effectiveSession: { ...customerRuntimeEffectiveSession, pages: [...customerRuntimeEffectiveSession.pages, 'finance-payments'], actions: [...customerRuntimeEffectiveSession.actions, 'finance.payable.read', 'finance.credit_note.create', 'purchase_receipt.read', 'purchase_return.read', 'purchase_receipt_adjustment.read'] },
      viewport: { width: 1280, height: 720 },
      beforeNavigate: async (page) => {
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method } = route.request().postDataJSON()
          if (method !== 'list_finance_source_adjustments') return route.fallback()
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ adjustments: [{ source_type: 'PURCHASE_RETURN', source_id: 81, source_no: 'RET-COMPACT-STYLE', finance_fact_no: 'AP-COMPACT-STYLE', counterparty_name: '模拟供应商', balance_direction: 'DECREASE', amount: '5', outstanding_amount: '10', currency: 'CNY' }], total: 1 }) } })
        })
      },
      verify: async (page) => {
        await page.getByRole('tab', { name: '采购待调整', exact: true }).click()
        await selectRow(page, 'RET-COMPACT-STYLE')
        await clickSelectionAction(page, '确认差额')
        const modal = page.getByRole('dialog', { name: '确认采购应付差额', exact: true })
        await assertCompactSettingsModal(page, modal, assert, { label: 'finance-source-adjustment', maxWidth: 480 })
        await modal.getByLabel('调整原因', { exact: true }).fill('')
        await modal.getByRole('button', { name: '确认调整', exact: true }).click()
        await modal.getByText('请填写调整原因', { exact: true }).waitFor()
        await assertCompactSettingsModal(page, modal, assert, { label: 'finance-source-adjustment-validation', maxWidth: 480 })
        await modal.screenshot({ path: path.join(deps.outputDir, 'finance-source-adjustment-compact.png') })
        await modal.getByRole('button', { name: '取消', exact: true }).click()
        await modal.waitFor({ state: 'hidden' })
      },
    },
    {
      name: 'finance-shipment-receivable-invoice-source-desktop',
      path: '/erp/warehouse/shipments',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await page.route('**/rpc/operational_fact', async (route) => {
          const body = route.request().postDataJSON() || {}
          if (body.method !== 'list_shipments') {
            await route.fallback()
            return
          }
          const now = Math.floor(Date.now() / 1000)
          const shipment = {
            id: 1,
            shipment_no: 'SHIP-STYLE-L1',
            status: 'SHIPPED',
            sales_order_id: 1,
            customer_id: 1,
            customer_snapshot: '暗色客户',
            planned_ship_at: now - 86_400,
            shipped_at: now,
            total_net_weight_g: '2.5',
            note: '已确认出货，等待财务记录',
            items: [
              {
                id: 1,
                shipment_id: 1,
                sales_order_item_id: 1,
                product_id: 1,
                warehouse_id: 1,
                unit_id: 1,
                lot_id: 1,
                quantity: '10',
                note: '样式出货明细',
                created_at: now,
                updated_at: now,
              },
            ],
            created_at: now - 86_400,
            updated_at: now,
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: body.id || 'finance-shipment-source',
              result: {
                code: 0,
                message: 'OK',
                data: stylePaginatedRpcData(
                  [shipment],
                  'shipments',
                  body.params || {}
                ),
              },
            }),
          })
        })
      },
      verify: async (page) => {
        await expectHeading(page, getBusinessModule('shipments').title)
        await selectRow(page, 'SHIP-STYLE-L1')
        await clickSelectionAction(page, '生成应收')
        let modal = page.getByRole('dialog', { name: '生成应收' }).last()
        await modal.waitFor({ state: 'visible', timeout: 10_000 })
        await assertCompactSettingsModal(page, modal, assert, { label: 'shipment-receivable', maxWidth: 480 })
        let modalText = String((await modal.innerText()) || '').replace(
          /\s+/gu,
          ' '
        )
        assert(modalText.includes('SHIP-STYLE-L1'))
        assert(modalText.includes('暗色客户'))
        assert(modalText.includes('客户、金额和应收账期由来源单据确定'))
        assert.deepEqual(
          (
            await modal.locator('.ant-form-item-label label').allTextContents()
          ).map((label) => label.trim()),
          ['发生时间', '备注']
        )
        await modal.locator('textarea').fill('出货应收来源核对')
        await modal.getByRole('button', { name: '生成应收草稿' }).click()
        await expectText(page, '应收草稿已生成，请到应收与对账核对并确认')
        await modal.waitFor({ state: 'hidden', timeout: 10_000 })

        await selectRow(page, 'SHIP-STYLE-L1')
        await clickSelectionAction(page, '生成开票记录')
        modal = page.getByRole('dialog', { name: '生成开票记录' }).last()
        await modal.waitFor({ state: 'visible', timeout: 10_000 })
        await assertCompactSettingsModal(page, modal, assert, { label: 'shipment-invoice', maxWidth: 480 })
        modalText = String((await modal.innerText()) || '').replace(
          /\s+/gu,
          ' '
        )
        assert(modalText.includes('SHIP-STYLE-L1'))
        assert(modalText.includes('暗色客户'))
        assert(modalText.includes('客户、金额和应收账期由来源单据确定'))
        assert.deepEqual(
          (
            await modal.locator('.ant-form-item-label label').allTextContents()
          ).map((label) => label.trim()),
          ['发票类别', '发生时间', '备注']
        )
        assert.equal(await modal.locator('textarea').inputValue(), '')
        for (const technicalText of [
          'source_type',
          'source_id',
          'idempotency_key',
          'RBAC',
          'API',
        ]) {
          assert.equal(modalText.includes(technicalText), false)
        }
        await modal.getByRole('combobox', { name: '发票类别' }).click()
        await page
          .locator('.ant-select-dropdown:visible')
          .locator('.ant-select-item-option')
          .filter({ hasText: '出口普通发票' })
          .click()
        await modal.locator('textarea').fill('出货开票来源核对')
        await modal.getByRole('button', { name: '生成开票草稿' }).click()
        await expectText(page, '开票记录草稿已生成，尚未确认开票')
        await modal.waitFor({ state: 'hidden', timeout: 10_000 })
        await assertNoHorizontalOverflow(
          page,
          'finance-shipment-receivable-invoice-source-desktop'
        )
      },
    },
    (() => {
      let invoiceListRequests = []
      let shipmentGetRequests = []
      return {
        name: 'finance-invoice-shipment-invoice-related-roundtrip-desktop',
        path: '/erp/finance/invoices',
        auth: 'admin',
        adminProfile: {
          username: 'style-l1-invoice-shipment-roundtrip',
          is_super_admin: false,
          permissions: ['finance.invoice.read', 'shipment.read'],
        },
        effectiveSession: {
          ...customerRuntimeEffectiveSession,
          pages: ['invoices', 'shipments'],
          actions: ['finance.invoice.read', 'shipment.read'],
        },
        viewport: { width: 1440, height: 900 },
        beforeNavigate: async (page) => {
          invoiceListRequests = []
          shipmentGetRequests = []
          await page.route('**/rpc/operational_fact', async (route) => {
            const body = route.request().postDataJSON() || {}
            if (body.method === 'list_finance_facts') {
              invoiceListRequests.push(body.params || {})
            }
            if (body.method === 'get_shipment') {
              shipmentGetRequests.push(body.params || {})
            }
            await route.fallback()
          })
        },
        verify: async (page) => {
          await expectHeading(page, getBusinessModule('invoices').tabLabel)
          await selectRow(page, 'INV-STYLE-L1')
          assert.equal(await page.locator('[data-business-action-key="related-records"]').count(), 0)
          await page.getByRole('row').filter({ hasText: 'INV-STYLE-L1' }).locator('a.erp-source-document-link').click()

          await expectHeading(page, getBusinessModule('shipments').title)
          await expectText(page, 'SHIP-STYLE-L1')
          let search = page.getByPlaceholder(BUSINESS_SEARCH_SCOPES.shipment.placeholder)
          assert.equal(await search.inputValue(), 'SHIP-STYLE-L1')
          let url = new URL(page.url())
          assert.equal(url.searchParams.get('shipment_id'), '1')
          assert(
            shipmentGetRequests.some((params) => params.id === 1),
            `出货精确读取必须使用数值 ID: ${JSON.stringify(
              shipmentGetRequests
            )}`
          )
          const firstShipmentGetCount = shipmentGetRequests.filter(
            (params) => params.id === 1
          ).length
          await page.screenshot({
            path: path.resolve(
              import.meta.dirname,
              '../../output/playwright/style-l1/finance-invoice-roundtrip-shipment-filter.png'
            ),
            fullPage: true,
          })

          await clickSelectionAction(page, '相关单据')
          await page
            .getByRole('menuitem', { name: '开票记录', exact: true })
            .click()

          await expectHeading(page, getBusinessModule('invoices').tabLabel)
          await expectText(page, 'INV-STYLE-L1')
          search = page.getByPlaceholder(BUSINESS_SEARCH_SCOPES.finance.placeholder)
          url = new URL(page.url())
          assert.equal(url.searchParams.get('source_type'), 'SHIPMENT')
          assert.equal(url.searchParams.get('source_id'), '1')
          assert.equal(url.searchParams.get('link_keyword'), 'SHIP-STYLE-L1')
          assert(
            invoiceListRequests.some(
              (params) =>
                params.fact_type === 'INVOICE' &&
                params.source_type === 'SHIPMENT' &&
                params.source_id === 1
            ),
            `第二跳必须以数值来源 ID 精确请求发票列表: ${JSON.stringify(
              invoiceListRequests
            )}`
          )
          await page.waitForFunction(
            ({ input, value }) => input.value === value,
            { input: await search.elementHandle(), value: 'INV-STYLE-L1' }
          )
          assert.equal(await search.inputValue(), 'INV-STYLE-L1')
          const firstInvoiceExactRequestCount = invoiceListRequests.filter(
            (params) =>
              params.fact_type === 'INVOICE' &&
              params.source_type === 'SHIPMENT' &&
              params.source_id === 1
          ).length

          assert.equal(await page.locator('[data-business-action-key="related-records"]').count(), 0)
          await page.getByRole('row').filter({ hasText: 'INV-STYLE-L1' }).locator('a.erp-source-document-link').click()

          await expectHeading(page, getBusinessModule('shipments').title)
          await expectText(page, 'SHIP-STYLE-L1')
          search = page.getByPlaceholder(BUSINESS_SEARCH_SCOPES.shipment.placeholder)
          await page.waitForFunction(
            ({ input, value }) => input.value === value,
            { input: await search.elementHandle(), value: 'SHIP-STYLE-L1' }
          )
          assert.equal(await search.inputValue(), 'SHIP-STYLE-L1')
          url = new URL(page.url())
          assert.equal(url.searchParams.get('shipment_id'), '1')
          assert(
            shipmentGetRequests.filter((params) => params.id === 1).length >
              firstShipmentGetCount,
            `第二轮出货精确读取仍必须使用数值 ID: ${JSON.stringify(
              shipmentGetRequests
            )}`
          )

          await clickSelectionAction(page, '相关单据')
          await page
            .getByRole('menuitem', { name: '开票记录', exact: true })
            .click()

          await expectHeading(page, getBusinessModule('invoices').tabLabel)
          await expectText(page, 'INV-STYLE-L1')
          search = page.getByPlaceholder(BUSINESS_SEARCH_SCOPES.finance.placeholder)
          await page.waitForFunction(
            ({ input, value }) => input.value === value,
            { input: await search.elementHandle(), value: 'INV-STYLE-L1' }
          )
          assert.equal(await search.inputValue(), 'INV-STYLE-L1')
          url = new URL(page.url())
          assert.equal(url.searchParams.get('source_type'), 'SHIPMENT')
          assert.equal(url.searchParams.get('source_id'), '1')
          assert.equal(url.searchParams.get('link_keyword'), 'SHIP-STYLE-L1')
          assert(
            invoiceListRequests.filter(
              (params) =>
                params.fact_type === 'INVOICE' &&
                params.source_type === 'SHIPMENT' &&
                params.source_id === 1
            ).length > firstInvoiceExactRequestCount,
            `第二轮发票精确请求仍必须使用数值来源 ID: ${JSON.stringify(
              invoiceListRequests
            )}`
          )
          await assertNoHorizontalOverflow(
            page,
            'finance-invoice-roundtrip-invoice-canonical-filter'
          )
          await page.screenshot({
            path: path.resolve(
              import.meta.dirname,
              '../../output/playwright/style-l1/finance-invoice-roundtrip-invoice-canonical-filter.png'
            ),
            fullPage: true,
          })
          assert.equal(
            await page.locator('.ant-message-error').count(),
            0,
            `不应出现错误提示: ${(
              await page.locator('.ant-message-error').allTextContents()
            ).join(' / ')}`
          )

          await search.fill('')
          await search.press('Enter')
          await page.waitForFunction(
            ({ input, value }) => input.value === value,
            { input: await search.elementHandle(), value: '' }
          )
          assert.equal(await search.inputValue(), '')
          url = new URL(page.url())
          assert.equal(url.searchParams.has('source_type'), false)
          assert.equal(url.searchParams.has('source_id'), false)
          assert.equal(url.searchParams.has('link_keyword'), false)
          await assertNoHorizontalOverflow(
            page,
            'finance-invoice-shipment-invoice-related-roundtrip-desktop'
          )
        },
      }
    })(),
    {
      name: 'purchase-invoice-comparison',
      path: '/erp/warehouse/inbound',
      auth: 'admin',
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: [...customerRuntimeEffectiveSession.actions, 'finance.invoice.read', 'finance.invoice.confirm', 'finance.payable.read', 'purchase.order.read', 'purchase.receipt.read', 'finance.reconciliation.read'],
      },
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        const line = { receipt_item_id: 3, order_no: 'PO-CHECK', line_no: 1, material: '短毛绒', unit: '米', ordered: '10', received: '4', order_price: '5', receipt_price: '5', invoiced: '0', invoice_amount: '0', differences: [] }
        const lines = Array.from({ length: 24 }, (_, i) => ({ ...line, receipt_item_id: i + 3, line_no: i + 1 }))
        let originalInvoice
        let replies = 0
        let check = { revision: 0, created_at: 0, supplier_name: '示例供应商', receipt_no: 'PR-STYLE-L1', currency: 'CNY', invoice_supplier: '', invoice_currency: '', items: [], lines, differences: ['尚未登记发票'] }
        let receiptID
        await page.route('**/rpc/purchase', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method === 'save_purchase_invoice_check') {
            receiptID = params.receipt_id
            assert.equal(params.expected_revision, 0)
            assert.ok(params.idempotency_key)
            assert.deepEqual(params.items, [{ receipt_item_id: 3, invoice_no: 'FP-1', quantity: '4', unit_price: '5', amount: '18' }])
            assert.equal(params.invoice_currency, 'CNY')
            originalInvoice ??= params
            assert.deepEqual(params, originalInvoice, '回执未确认时只能重试同一请求')
            const postedLine = {
              ...line, invoiced: '4', invoice_amount: '18',
              differences: ['FP-1 票面数量、单价与金额不符', '分摊金额与净入库金额相差 2 CNY'],
            }
            const unallocated = lines.slice(1).map((row) => ({
              ...row, differences: ['开票量与净入库量相差 4', '分摊金额与净入库金额相差 20 CNY'],
            }))
            const saved = {
              ...check,
              revision: 1,
              invoice_supplier: params.invoice_supplier,
              invoice_currency: params.invoice_currency,
              items: params.items,
              differences: [],
              lines: [postedLine, ...unallocated],
            }
            const malformed = [
              { receipt_no: 'PR-OTHER' },
              { items: [{ receipt_item_id: 3, invoice_no: 'FP-1' }] },
              { items: [{ ...params.items[0], amount: '17.999999' }] },
              { lines: [{ ...postedLine, differences: undefined }, ...unallocated] },
            ][replies++]
            if (malformed) return route.fulfill({ json: { id, jsonrpc: '2.0', result: styleRpcResult({ ...saved, ...malformed }) } })
            check = saved
          } else if (method === 'list_purchase_receipts' && check.revision === 1 && params.status === 'POSTED') {
            const rows = [{ id: receiptID, status: 'POSTED', receipt_no: check.receipt_no, supplier_name: check.supplier_name, purchase_order_no: line.order_no, posted_lines: lines.length, received_at: 1790000000 }]
            return route.fulfill({ json: { id, jsonrpc: '2.0', result: styleRpcResult(stylePaginatedRpcData(rows, 'purchase_receipts', params)) } })
          } else if (method === 'get_purchase_invoice_check' && check.revision === 1) {
            assert.equal(params.receipt_id, receiptID)
          } else if (method === 'get_purchase_invoice_check') check.receipt_id = params.receipt_id
          else return route.fallback()
          await route.fulfill({ json: { id, jsonrpc: '2.0', result: styleRpcResult(check) } })
        })
      },
      verify: async (page) => {
        await selectRow(page, 'PR-STYLE-L1')
        const trigger = await clickSelectionAction(page, '三单核对')
        const editor = page.getByRole('region', { name: '采购三单核对 · PR-STYLE-L1', exact: true })
        const back = editor.getByRole('button', { name: '返回列表' })
        const version = editor.getByRole('combobox', { name: '核对版本' })
        const unrecorded = editor.getByText('尚未登记发票', { exact: true })
        await unrecorded.nth(23).waitFor()
        assert.equal(await unrecorded.count(), 24)
        for (const name of ['采购单与行', '材料', '单位', '单价']) {
          await editor.getByRole('columnheader', { name, exact: true }).waitFor()
        }
        assert.equal(await editor.getByRole('columnheader', { name: '净入库', exact: true }).count(), 2)
        const invoiceRow = editor.getByRole('row').filter({ has: page.getByLabel('发票号码 1', { exact: true }) })
        await invoiceRow.getByRole('cell', { name: '4 米', exact: true }).waitFor()
        await invoiceRow.getByRole('cell', { name: '5 CNY', exact: true }).waitFor()
        await waitForFiniteAnimations(page)
        assert.equal(await page.getByRole('dialog', { name: /采购三单核对/u }).count(), 0)
        assert.equal(await page.locator('.erp-business-selection-action-bar:visible').count(), 0)
        await assertInViewport(back, '核对页返回入口', { initial: true })
        await page.screenshot({ path: path.join(deps.outputDir, 'invoice-editor.png') })
        const invoice = editor.getByRole('button', { name: '供应商发票', exact: true })
        await assertInViewport(invoice, '长入库单的发票入口', { initial: true })
        await invoice.press('Enter')
        await editor.getByRole('heading', { name: '供应商发票' }).and(page.locator(':focus')).waitFor()
        await editor.getByLabel('发票销方').fill('示例供应商')
        await editor.getByLabel('发票币种').locator("xpath=ancestor::div[contains(@class,'ant-select-selector')][1]").click()
        await page.locator('.ant-select-dropdown:visible').getByText('人民币（CNY）', { exact: true }).click()
        for (const [label, value] of [['发票号码', 'FP-1'], ['本次开票量', '4'], ['发票单价', '5'], ['本次分摊金额', '18']]) {
          await editor.getByLabel(`${label} 1`, { exact: true }).fill(value)
        }
        const number = editor.getByLabel('发票号码 1', { exact: true })
        assert(await version.isDisabled())
        await editor.getByRole('button', { name: '加一张' }).first().click()
        const second = editor.getByLabel('发票号码 2', { exact: true })
        await second.fill('FP-2')
        await editor.getByRole('button', { name: /移\s*除/u }).nth(1).click()
        assert.equal(await second.inputValue(), '')
        await editor.getByRole('button', { name: '专注编辑' }).click()
        await number.press('Escape')
        await editor.getByRole('button', { name: '专注编辑' }).waitFor()
        assert.equal(await number.inputValue(), 'FP-1')
        const leaveWithChanges = async (choice) => {
          await back.click()
          const action = page.getByRole('button', { name: choice, exact: true })
          await action.waitFor()
          await waitForFiniteAnimations(page)
          await action.click()
          await action.waitFor({ state: 'hidden' })
        }
        await leaveWithChanges('继续编辑')
        assert.equal(await number.inputValue(), 'FP-1')
        const lastAmount = editor.getByLabel('本次分摊金额 24', { exact: true })
        await lastAmount.scrollIntoViewIfNeeded()
        await assertInViewport(lastAmount, '末行分摊金额')
        await assertInViewport(editor.getByRole('button', { name: '保存并核对' }), '末行保存入口', { initial: true })
        await assertInViewport(editor.getByRole('columnheader', { name: '发票号码' }), '末行分摊表头')
        const retryCheck = editor.getByRole('button', { name: '重试原核对' })
        for (const index of [0, 1, 2, 3]) {
          const response = page.waitForResponse((r) => r.url().endsWith('/rpc/purchase') &&
            r.request().postDataJSON()?.method === 'save_purchase_invoice_check')
          const submit = index ? retryCheck : editor.getByRole('button', { name: '保存并核对' })
          await submit.click()
          await response
          await editor.locator('button[aria-label="重试原核对"][aria-busy="false"]').waitFor()
          const pending = editor.getByRole('alert').filter({ hasText: '输入内容和原请求已保留' })
          await assertInViewport(pending, '核对未确认时应同时看到保留说明和重试入口', { initial: true })
          await assertInViewport(retryCheck, '原请求重试入口', { initial: true })
          assert.equal(await editor.getByText(/PR-OTHER/u).count(), 0)
          assert.equal(await editor.getByText('FP-1', { exact: true }).count(), 1)
          assert.equal(await page.getByText('已保存本次核对，差异不影响付款').count(), 0)
          assert(await back.isDisabled())
          assert(await version.isDisabled())
          await page.keyboard.press('Escape')
          assert.equal(await retryCheck.isVisible(), true)
        }
        await page.screenshot({ path: path.join(deps.outputDir, 'invoice-receipt-pending.png') })
        await page.getByRole('tab', { name: '库存台账', exact: true }).click()
        await page.getByRole('tab', { name: '收货入库', selected: true }).waitFor({ timeout: 3000 })
        assert(await retryCheck.isEnabled())
        assert.equal(await page.getByRole('button', { name: '放弃修改' }).count(), 0)
        await retryCheck.click()
        await editor.getByText('分摊金额与净入库金额相差 2 CNY').waitFor()
        assert.equal(await editor.getByText('开票量与净入库量相差 4').count(), 23)
        assert.equal(await retryCheck.count(), 0)
        assert.equal(await number.inputValue(), 'FP-1')
        await assertNoHorizontalOverflow(page, 'purchase-invoice-comparison')
        await page.screenshot({ path: path.join(deps.outputDir, 'invoice-difference.png') })
        await editor.getByText('分摊金额与净入库金额相差 2 CNY').scrollIntoViewIfNeeded()
        await page.screenshot({ path: path.join(deps.outputDir, 'invoice-comparison-result.png') })
        await back.click()
        await editor.waitFor({ state: 'hidden' })
        await trigger.and(page.locator(':focus')).waitFor({ timeout: 3000 })
        await clickSelectionAction(page, '生成应付')
        const payable = await assertFinanceSourceModal(page, { title: '从采购入库生成应付', sourceNo: 'PR-STYLE-L1' })
        await payable.getByRole('button', { name: '生成应付草稿' }).click()
        await expectText(page, '应付草稿已生成，待核对并过账')
        await payable.waitFor({ state: 'hidden' })
        await page.goto(new URL('/erp/finance/payables?workspace=invoice-checks', page.url()).href)
        await page.getByRole('tab', { name: '采购三单核对', exact: true }).click()
        await selectRow(page, 'PR-STYLE-L1')
        await clickSelectionAction(page, '核对发票')
        await editor.getByText('分摊金额与净入库金额相差 2 CNY').waitFor()
        assert.equal(await number.inputValue(), 'FP-1')
        assert.equal(await page.locator('.erp-business-selection-action-bar:visible').count(), 0)
        await version.locator("xpath=ancestor::div[contains(@class,'ant-select-selector')][1]").click()
        await page.locator('.ant-select-dropdown:visible').getByText('第 1 次核对', { exact: true }).click()
        await editor.getByText('只读查看', { exact: true }).waitFor()
        await editor.getByText('FP-1', { exact: true }).waitFor()
        assert.equal(await editor.getByRole('button', { name: '保存并核对' }).count(), 0)
        assert.equal(await number.count(), 0)
        await page.setViewportSize({ width: 1024, height: 768 })
        await waitForFiniteAnimations(page)
        await assertInViewport(back, '窄窗历史核对返回入口', { initial: true })
        await assertNoHorizontalOverflow(page, 'invoice-history')
        await page.screenshot({ path: path.join(deps.outputDir, 'invoice-history.png') })
        await page.setViewportSize({ width: 1440, height: 900 })
        await back.click()
        await editor.waitFor({ state: 'hidden' })
        const returnAction = page.locator('.erp-business-selection-action-bar:visible').getByRole('button', { name: '核对发票', exact: true })
        await returnAction.waitFor()
        assert(await returnAction.isEnabled())
        await returnAction.click()
        await number.waitFor()
        await number.fill('FP-discard')
        await leaveWithChanges('放弃修改')
        await editor.waitFor({ state: 'hidden' })
        await returnAction.click()
        await number.waitFor()
        assert.equal(await number.inputValue(), 'FP-1')
        await back.click()
        await editor.waitFor({ state: 'hidden' })
        await page.reload()
        await page.getByRole('tab', { name: '采购三单核对', selected: true }).waitFor()
        const invoiceAction = page.locator('.erp-business-selection-action-bar:visible').getByRole('button', { name: '核对发票', exact: true })
        await invoiceAction.waitFor()
        assert(await invoiceAction.isDisabled())
        await selectRow(page, 'PR-STYLE-L1')
        await page.locator('.ant-spin-blur').waitFor({ state: 'detached' })
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some((node) => node.innerText.trim() === '核对发票' && !node.disabled))
        await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getTiming().iterations)).map((animation) => animation.finished.catch(() => {}))))

        await assertNoHorizontalOverflow(page, 'finance-invoice-checks')
        await page.screenshot({ path: path.join(deps.outputDir, 'finance-invoice-checks.png') })
        await page.setViewportSize({ width: 1920, height: 1080 })
        await invoiceAction.click()
        await number.waitFor()
        await waitForFiniteAnimations(page)
        await assertInViewport(number, '宽屏首行发票录入', { initial: true })
        await page.screenshot({ path: path.join(deps.outputDir, 'invoice-editor-wide.png') })
        await setERPFormDisplay(page, 'section')
        const invoicesTab = editor.getByRole('tab', { name: '供应商发票' })
        await invoicesTab.click()
        await number.fill('FP-tabs')
        await editor.getByRole('tab', { name: '采购与入库' }).click()
        await number.waitFor({ state: 'hidden' })
        await invoicesTab.click()
        assert.equal(await number.inputValue(), 'FP-tabs')
        await leaveWithChanges('放弃修改')
        await editor.waitFor({ state: 'hidden' })
      },
    },
    {
      name: 'finance-purchase-payable-source-desktop',
      path: '/erp/warehouse/inbound',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await page.getByRole('tab', { name: '采购收货', exact: true, selected: true }).waitFor()
        await selectRow(page, 'PR-STYLE-L1')
        await clickSelectionAction(page, '生成应付')
        const modal = await assertFinanceSourceModal(page, {
          title: '从采购入库生成应付',
          sourceNo: 'PR-STYLE-L1',
        })
        assert.equal(
          await modal.getByLabel('业务编号').inputValue(),
          'AP-PR-STYLE-L1'
        )
        await modal.getByLabel('备注').fill('采购入库应付核对')
        await modal.getByRole('button', { name: '生成应付草稿' }).click()
        await expectText(page, '应付草稿已生成，待核对并过账')
        await modal.waitFor({ state: 'hidden', timeout: 10_000 })
        await assertNoHorizontalOverflow(
          page,
          'finance-purchase-payable-source-desktop'
        )
      },
    },
    {
      name: 'shipment-related-quality-inspection-desktop',
      path: '/erp/warehouse/shipments',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await mockEmptyPaginatedLists(page, '**/rpc/masterdata', {
          list_customers: 'customers',
          list_materials: 'materials',
          list_products: 'products',
          list_product_skus: 'product_skus',
          list_units: 'units',
          list_warehouses: 'warehouses',
        })
        await mockEmptyPaginatedLists(page, '**/rpc/inventory', {
          list_inventory_lots: 'inventory_lots',
        })
        await mockEmptyPaginatedLists(page, '**/rpc/sales_order', {
          list_sales_orders: 'sales_orders',
        })
        await mockEmptyPaginatedLists(page, '**/rpc/purchase', {
          list_purchase_receipts: 'purchase_receipts',
        })
        await page.route('**/rpc/quality', async (route) => {
          const body = route.request().postDataJSON() || {}
          if (body.method !== 'list_quality_inspections') {
            await route.fallback()
            return
          }
          const now = Math.floor(Date.now() / 1000)
          const matchesShipment =
            String(body.params?.source_type || '').toUpperCase() ===
              'SHIPMENT' && Number(body.params?.source_id || 0) === 1
          const qualityInspections = matchesShipment
            ? [
                {
                  id: 791,
                  inspection_no: 'QI-SHIP-RELATED-L1',
                  inventory_lot_id: 1,
                  warehouse_id: 1,
                  source_type: 'SHIPMENT',
                  source_id: 1,
                  source_no: 'SHIP-STYLE-L1',
                  inspection_type: 'FINISHED_GOODS',
                  subject_type: 'PRODUCT',
                  subject_id: 1,
                  status: 'SUBMITTED',
                  result: '',
                  original_lot_status: 'HOLD',
                  inspected_at: 0,
                  inspector_id: null,
                  decision_note: '等待客户出货验货判定',
                  created_at: now,
                  updated_at: now,
                },
              ]
            : []
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: body.id || 'shipment-related-quality',
              result: {
                code: 0,
                message: 'OK',
                data: stylePaginatedRpcData(
                  qualityInspections,
                  'quality_inspections',
                  body.params || {}
                ),
              },
            }),
          })
        })
      },
      verify: async (page) => {
        await expectHeading(page, getBusinessModule('shipments').title)
        await selectRow(page, 'SHIP-STYLE-L1')
        await clickSelectionAction(page, '相关单据')
        await page
          .getByRole('menuitem', { name: '客户出货验货', exact: true })
          .click()
        await expectHeading(page, '质量检验')
        await expectText(page, 'QI-SHIP-RELATED-L1')
        const search = page.getByPlaceholder('搜单号、产品、材料、批次')
        assert.equal(await search.inputValue(), 'SHIP-STYLE-L1')
        const url = new URL(page.url())
        assert.equal(url.searchParams.get('source_type'), 'SHIPMENT')
        assert.equal(url.searchParams.get('source_id'), '1')
        assert.equal(url.searchParams.get('link_keyword'), 'SHIP-STYLE-L1')
        assert.equal(
          await page.locator('.ant-message-error').count(),
          0,
          `不应出现错误提示: ${(
            await page.locator('.ant-message-error').allTextContents()
          ).join(' / ')}`
        )
        await clearFilters(page)
        await page.waitForFunction(
          () =>
            document.querySelector(
              'input[placeholder="搜单号、产品、材料、批次"]'
            )?.value === ''
        )
        assert.equal(new URL(page.url()).searchParams.has('source_type'), false)
        assert.equal(new URL(page.url()).searchParams.has('source_id'), false)
        assert.equal(
          new URL(page.url()).searchParams.has('link_keyword'),
          false
        )
        await assertNoHorizontalOverflow(
          page,
          'shipment-related-quality-inspection-desktop'
        )
      },
    },
    {
      name: 'finance-payable-related-purchase-receipt-desktop',
      path: '/erp/finance/payables',
      auth: 'admin',
      adminProfile: {
        username: 'style-l1-finance-related-source',
        is_super_admin: false,
        roles: [{ role_key: 'finance', name: '财务' }],
        permissions: ['finance.payable.read', 'purchase.receipt.read'],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        pages: ['payables', 'inbound'],
        actions: ['finance.payable.read', 'purchase.receipt.read'],
      },
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await mockPayableSource(page, {
          factNo: 'AP-RELATED-PR-L1',
          sourceType: 'PURCHASE_RECEIPT',
          sourceID: 601,
          sourceNo: 'PR-STYLE-L1',
        })
      },
      verify: async (page) => {
        await openPayableSource(page, 'AP-RELATED-PR-L1')
        await expectHeading(page, '收货入库')
        await expectText(page, 'PR-STYLE-L1')
        const search = page.getByPlaceholder('搜单号、供应商、材料、产品')
        assert.equal(await search.inputValue(), 'PR-STYLE-L1')
        const url = new URL(page.url())
        assert.equal(url.searchParams.get('receipt_id'), '601')
        assert.equal(url.searchParams.get('link_keyword'), 'PR-STYLE-L1')
        assert.equal(
          await page.locator('.ant-message-error').count(),
          0,
          `不应出现错误提示: ${(
            await page.locator('.ant-message-error').allTextContents()
          ).join(' / ')}`
        )
        await clearFilters(page)
        await page.waitForFunction(
          () =>
            document.querySelector(
              'input[placeholder="搜单号、供应商、材料、产品"]'
            )?.value === ''
        )
        assert.equal(await search.inputValue(), '')
        assert.equal(new URL(page.url()).searchParams.has('receipt_id'), false)
        assert.equal(
          new URL(page.url()).searchParams.has('link_keyword'),
          false
        )
        await assertNoHorizontalOverflow(
          page,
          'finance-payable-related-purchase-receipt-desktop'
        )
      },
    },
    {
      name: 'finance-payable-related-source-permission-gate-desktop',
      path: '/erp/finance/payables',
      auth: 'admin',
      adminProfile: {
        username: 'style-l1-payable-only-restricted',
        is_super_admin: false,
        permissions: ['finance.payable.read'],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        pages: ['payables'],
        actions: ['finance.payable.read'],
      },
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await mockPayableSource(page, {
          factNo: 'AP-RELATED-GATED-L1',
          sourceType: 'PURCHASE_RECEIPT',
          sourceID: 601,
          sourceNo: 'PR-STYLE-L1',
        })
      },
      verify: async (page) => {
        await expectHeading(page, '应付与对账')
        const row = await selectRow(page, 'AP-RELATED-GATED-L1')
        assert.equal(await row.locator('a.erp-source-document-link').count(), 0)
        assert.ok((await row.textContent()).includes('PR-STYLE-L1'))
        const relatedButton = page.getByRole('button', {
          name: /相关单据/u,
        })
        assert.equal(
          await relatedButton.count(),
          0,
          '缺少收付款读取权限时不应展示相关单据入口'
        )
        assert.equal(await page.locator('.ant-message-error').count(), 0)
        assert.equal(new URL(page.url()).pathname, '/erp/finance/payables')
        await assertNoHorizontalOverflow(
          page,
          'finance-payable-related-source-permission-gate-desktop'
        )
      },
    },
    {
      name: 'finance-payable-related-outsourcing-order-desktop',
      path: '/erp/finance/payables',
      auth: 'admin',
      adminProfile: {
        username: 'style-l1-payable-outsourcing-related',
        is_super_admin: true,
        permissions: [
          'finance.payable.read',
          'outsourcing.order.read',
          'outsourcing.fact.read',
          'workflow.task.read',
        ],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: [
          ...(customerRuntimeEffectiveSession?.actions || []),
          'finance.payable.read',
          'outsourcing.order.read',
          'outsourcing.fact.read',
          'workflow.task.read',
        ],
      },
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await mockEmptyPaginatedLists(page, '**/rpc/masterdata', {
          list_contacts_by_owner: 'contacts',
          list_materials: 'materials',
          list_processes: 'processes',
          list_products: 'products',
          list_product_skus: 'product_skus',
          list_suppliers: 'suppliers',
          list_units: 'units',
          list_warehouses: 'warehouses',
        })
        await mockEmptyPaginatedLists(page, '**/rpc/inventory', {
          list_inventory_lots: 'inventory_lots',
        })
        await mockPayableSource(page, {
          factNo: 'AP-RELATED-OUT-L1',
          sourceType: 'OUTSOURCING_FACT',
          sourceID: 3,
          sourceNo: 'OUT-RR-POSTED-L1',
        })
      },
      verify: async (page) => {
        await openPayableSource(page, 'AP-RELATED-OUT-L1')
        await expectHeading(page, '委外管理')
        await expectText(page, 'SIM-OUTSOURCE-CONTRACT-L1')
        const search = page.getByPlaceholder('合同、厂家、产品、材料')
        assert.equal(await search.inputValue(), 'SIM-OUTSOURCE-CONTRACT-L1')
        const url = new URL(page.url())
        assert.equal(url.searchParams.get('outsourcing_fact_id'), '3')
        assert.equal(url.searchParams.get('link_keyword'), 'OUT-RR-POSTED-L1')
        assert.equal(
          await page.locator('.ant-message-error').count(),
          0,
          `不应出现错误提示: ${(
            await page.locator('.ant-message-error').allTextContents()
          ).join(' / ')}`
        )
        await clearFilters(page)
        await page.waitForFunction(
          () =>
            document.querySelector(
              'input[placeholder="合同、厂家、产品、材料"]'
            )?.value === ''
        )
        assert.equal(await search.inputValue(), '')
        assert.equal(
          new URL(page.url()).searchParams.has('outsourcing_fact_id'),
          false
        )
        assert.equal(
          new URL(page.url()).searchParams.has('link_keyword'),
          false
        )
        await assertNoHorizontalOverflow(
          page,
          'finance-payable-related-outsourcing-order-desktop'
        )
      },
    },
    {
      name: 'finance-outsourcing-payable-source-desktop',
      path: '/erp/purchase/processing-contracts',
      auth: 'admin',
      adminProfile: {
        username: 'style-l1-outsourcing-payable',
        is_super_admin: true,
        permissions: [
          'outsourcing.order.read',
          'outsourcing.fact.read',
          'quality.inspection.read',
          'workflow.task.read',
          'finance.payable.read',
          'finance.payable.confirm',
        ],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions: [
          ...(customerRuntimeEffectiveSession?.actions || []),
          'outsourcing.order.read',
          'outsourcing.fact.read',
          'quality.inspection.read',
          'workflow.task.read',
          'finance.payable.read',
          'finance.payable.confirm',
        ],
      },
      viewport: { width: 1440, height: 900 },
      verify: async (page) => {
        await expectHeading(page, '委外管理')
        await selectRow(page, 'SIM-OUTSOURCE-CONTRACT-L1')
        await clickSelectionAction(page, '委外记录')
        const recordsModal = page
          .getByRole('dialog', { name: /委外记录/u })
          .last()
        await recordsModal.waitFor({ state: 'visible', timeout: 10_000 })
        const postedRow = recordsModal
          .getByRole('row')
          .filter({ hasText: 'OUT-RR-POSTED-L1' })
          .first()
        await postedRow.waitFor({ state: 'visible', timeout: 10_000 })
        await postedRow
          .getByText('质检合格', { exact: true })
          .waitFor({ state: 'visible', timeout: 10_000 })
        assert(
          String((await postedRow.innerText()) || '').includes('质检合格'),
          '委外回货应付入口必须展示当前合格质检状态'
        )
        await postedRow.click()
        const createPayableButton = recordsModal.getByRole('button', {
          name: '生成应付',
          exact: true,
        })
        assert.equal(await createPayableButton.isEnabled(), true)
        await createPayableButton.click()
        const sourceModal = await assertFinanceSourceModal(page, {
          title: '从委外回货生成应付',
          sourceNo: 'OUT-RR-POSTED-L1',
        })
        assert(
          String((await sourceModal.innerText()) || '').includes(
            'SKU-OUTSOURCE-SNAPSHOT-L1'
          ),
          '委外回货应付弹窗必须显示来源行冻结的产品规格'
        )
        await sourceModal.getByLabel('备注').fill('委外回货应付核对')
        await sourceModal.getByRole('button', { name: '生成应付草稿' }).click()
        await expectText(page, '应付草稿已生成，请到应付与对账核对并确认')
        await sourceModal.waitFor({ state: 'hidden', timeout: 10_000 })
        await assertNoHorizontalOverflow(
          page,
          'finance-outsourcing-payable-source-desktop'
        )
      },
    },
    {
      name: 'finance-single-reconciliation-source-narrow',
      path: '/erp/finance/receivables',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 390, height: 844 },
      verify: async (page) => {
        await page.getByRole('tab', { name: '应收与对账', exact: true, selected: true }).waitFor()
        await selectRow(page, 'AR-STYLE-L1')
        await clickSelectionAction(page, '单笔核对')
        const modal = await assertFinanceSourceModal(page, {
          title: '登记单笔核对',
          sourceNo: 'AR-STYLE-L1',
          reconciliation: true,
        })
        await modal.getByLabel('备注').fill('客户应收单笔核对')
        await assertBusinessModalViewport(page, modal, {
          label: 'finance-source-local-form-narrow',
          maxWidth: 480,
        })
        await modal.getByRole('button', { name: '生成核对草稿' }).click()
        await expectText(page, '单笔核对草稿已生成，请到相应账款页的单笔核对中确认')
        await modal.waitFor({ state: 'hidden', timeout: 10_000 })
        await assertNoHorizontalOverflow(
          page,
          'finance-single-reconciliation-source-narrow'
        )
      },
    },
    (() => {
      let factStatus = 'DRAFT'
      let cancellationParams = null
      let cancellationResult = null
      return {
        name: 'finance-draft-cancellation-desktop',
        path: '/erp/finance/receivables',
        auth: 'admin',
        effectiveSession: {
          ...customerRuntimeEffectiveSession,
          pages: ['receivables'],
          actions: ['finance.receivable.read', 'finance.receivable.confirm'],
        },
        viewport: { width: 1440, height: 900 },
        adminProfile: {
          username: 'style-l1-finance-draft-cancel',
          is_super_admin: true,
          permissions: [
            'finance.receivable.read',
            'finance.receivable.confirm',
          ],
        },
        beforeNavigate: async (page) => {
          factStatus = 'DRAFT'
          cancellationParams = null
          cancellationResult = null
          await page.route('**/rpc/operational_fact', async (route) => {
            const body = route.request().postDataJSON() || {}
            if (
              !['list_finance_facts', 'cancel_finance_fact'].includes(
                body.method
              )
            ) {
              await route.fallback()
              return
            }
            const now = Math.floor(Date.now() / 1000)
            if (body.method === 'cancel_finance_fact') {
              cancellationParams = body.params || {}
              factStatus = 'CANCELLED'
            }
            const financeFact = {
              id: 9501,
              version: factStatus === 'CANCELLED' ? 2 : 1,
              fact_no: 'AR-DRAFT-CANCEL-L1',
              fact_type: 'RECEIVABLE',
              status: factStatus,
              counterparty_type: 'CUSTOMER',
              counterparty_id: 1,
              amount: '1200.00',
              fee_amount: '0',
              currency: 'CNY',
              source_type: 'SHIPMENT',
              source_id: 1,
              source_no: 'SHIP-STYLE-L1',
              idempotency_key: 'AR-DRAFT-CANCEL-L1',
              occurred_at: now,
              note: '草稿退出浏览器回归',
              created_at: now,
              updated_at: now,
              ...(factStatus === 'CANCELLED'
                ? {
                    cancelled_at: now,
                    cancelled_by: 1,
                    cancelled_by_name: 'style-l1-finance-draft-cancel',
                    cancel_reason: cancellationParams?.reason,
                  }
                : {}),
            }
            if (body.method === 'cancel_finance_fact') {
              cancellationResult = financeFact
            }
            const data =
              body.method === 'list_finance_facts'
                ? {
                    finance_facts: [financeFact],
                    total: 1,
                    limit: Number(body.params?.limit || 20),
                    offset: Number(body.params?.offset || 0),
                  }
                : { finance_fact: financeFact }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: body.id || 'finance-draft-cancellation',
                result: { code: 0, message: 'OK', data },
              }),
            })
          })
        },
        verify: async (page) => {
          await page.locator('.erp-business-module-header').getByRole('tab', { name: '应收与对账', exact: true, selected: true }).waitFor()
          await selectRow(page, 'AR-DRAFT-CANCEL-L1')
          await page
            .locator('button:visible')
            .filter({ hasText: '作废应收账款草稿' })
            .first()
            .click()
          const modal = page
            .getByRole('dialog', { name: '作废应收账款草稿' })
            .last()
          await modal.waitFor({ state: 'visible', timeout: 10_000 })
          await expectText(page, '作废不会产生正式财务结果或库存变动')
          await modal
            .getByPlaceholder('填写业务原因')
            .fill('来源出货资料修正')
          const cancellationResponse = page.waitForResponse((response) => {
            if (
              !response.url().includes('/rpc/operational_fact') ||
              response.status() !== 200
            ) {
              return false
            }
            return (
              response.request().postDataJSON()?.method ===
              'cancel_finance_fact'
            )
          })
          const successNotice = page
            .locator('.ant-message-notice')
            .filter({ hasText: '应收账款草稿已作废' })
            .last()
          await modal
            .getByRole('button', { name: '作废应收账款草稿', exact: true })
            .click()
          const response = await cancellationResponse
          const responseBody = await response.json()
          assert.equal(responseBody?.result?.code, 0)
          await successNotice.waitFor({ state: 'visible', timeout: 10_000 })
          assert.equal(factStatus, 'CANCELLED')
          assert.equal(cancellationParams?.id, 9501)
          assert.equal(cancellationParams?.expected_version, 1)
          assert.equal(cancellationParams?.customer_key, 'yoyoosun')
          assert.equal(cancellationParams?.reason, '来源出货资料修正')
          assert.equal(cancellationResult?.status, 'CANCELLED')
          assert.equal(cancellationResult?.version, 2)
          assert.equal(
            cancellationResult?.cancelled_by_name,
            'style-l1-finance-draft-cancel'
          )
          assert.equal(cancellationResult?.cancel_reason, '来源出货资料修正')
          assert(Number(cancellationResult?.cancelled_at) > 0)
          await modal.waitFor({ state: 'hidden', timeout: 10_000 })
          await assertNoHorizontalOverflow(
            page,
            'finance-draft-cancellation-desktop'
          )
        },
      }
    })(),
  ]
}
