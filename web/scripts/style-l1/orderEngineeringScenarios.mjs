import { assertDocumentHistory, prepareDocumentHistory } from './documentHistoryAssertions.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { createBOMPreparationScenarios } from './bomPreparationScenarios.mjs'
import { assertProductFieldLayout } from './productFieldLayoutAssertions.mjs'

const fulfill = (route, id, data) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ jsonrpc: '2.0', id, result: styleRpcResult(data) }),
  })

export function createOrderEngineeringScenarios(deps) {
  let calls
  let request
  let order
  let item
  return [
    ...createBOMPreparationScenarios(deps),
    {
      name: 'sales-order-demand-and-material-approval-desktop',
      path: '/erp/sales/project-orders/sales-orders',
      auth: 'admin',
      effectiveSession: deps.customerRuntimeEffectiveSession,
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        calls = []
        order = {
          id: 1,
          order_no: 'SO-REQUIREMENT-001',
          customer_id: 1,
          currency: 'CNY',
          customer_snapshot: { name: '模拟定制客户' },
          order_date: 1788883200,
          lifecycle_status: 'draft',
          version: 1,
          item_count: 1,
          tax_mode: 'NONE',
          tax_rate: null,
          freight_terms: 'INCLUDED',
        }
        item = {
          id: 1,
          sales_order_id: 1,
          line_no: 1,
          product_id: null,
          product_sku_id: null,
          requested_product_name: '待开发定制玩偶',
          customer_product_no: 'STYLE-NEW',
          order_category: 'NEW',
          ordered_quantity: '1000',
          pre_shipment_sample_quantity: '12',
          unit_id: 1,
          unit_price: '10',
          amount: '10000',
          line_status: 'open',
        }
        request = {
          id: 5,
          sales_order_id: 1,
          order_no: order.order_no,
          source_order_version: 4,
          version: 1,
          source_hash: 'a'.repeat(64),
          status: 'SUBMITTED',
          issues: [],
          sources: [
            {
              sales_order_item_id: 1,
              line_no: 1,
              product_name: '模拟定制玩偶',
              bom_version: 'V1',
              bom_item_id: 1,
              material_id: 1,
              unit_id: 1,
              position: '身体',
              piece_count: '2',
              unit_usage: '0.1',
              loss_rate: '0.1',
              production_quantity: '1012',
              total_usage: '111.32',
            },
          ],
          purchase_orders: [],
          items: [
            {
              id: 11,
              material_id: 1,
              unit_id: 1,
              supplier_id: 1,
              supplier_name: '模拟厂商',
              supplier_item_no: 'A10',
              color: '01',
              material_name: '短绒',
              unit_name: '米',
              spec: '1.5 米宽',
              required_quantity: '111.32',
            },
          ],
        }
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          switch (method) {
            case 'list_sales_orders':
              return fulfill(
                route,
                id,
                stylePaginatedRpcData([order], 'sales_orders', params)
              )
            case 'get_sales_order':
              return fulfill(route, id, { sales_order: order })
            case 'list_sales_order_items':
              return fulfill(
                route,
                id,
                stylePaginatedRpcData([item], 'sales_order_items', params)
              )
            case 'save_sales_order_with_items':
              calls.push({ method, params })
              item = { ...item, ...params.items[0] }
              order = { ...order, ...params, version: order.version + 1 }
              return fulfill(route, id, {
                sales_order: order,
                sales_order_items: [item],
              })
            case 'save_sales_order_engineering':
              calls.push({ method, params })
              order.version += 1
              return fulfill(route, id, {
                sales_order_id: 1,
                version: order.version,
              })
            case 'get_engineering_material_request':
              return fulfill(route, id, request)
            case 'boss_review_engineering_material_request':
              request = { ...request, status: 'BOSS_APPROVED', version: 2 }
              calls.push({ method, params })
              return fulfill(route, id, request)
            case 'finance_review_engineering_material_request':
              calls.push({ method, params })
              request = {
                ...request,
                status: 'APPROVED',
                version: 3,
                purchase_orders: [{ id: 77, purchase_order_no: 'PO-MR-5-1' }],
              }
              return fulfill(route, id, request)
            default:
              return route.fallback()
          }
        })
      },
      verify: async (page) => {
        await deps.expectHeading(page, '销售订单')
        await page.getByText(order.order_no, { exact: true }).first().dblclick()
        const edit = page
          .locator('[data-business-form-page]')
          .filter({ hasText: '编辑销售订单' })
          .last()
        await edit.waitFor({ state: 'visible' })
        await edit
          .locator('textarea[id$="requested_product_name"]')
          .fill('需求先录入，工程后开发')
        await edit
          .locator('.erp-business-form-page__footer .ant-btn-primary')
          .click()
        try {
          await edit.waitFor({ state: 'hidden', timeout: 12000 })
        } catch (error) {
          throw new Error(
            `${error.message}; validation: ${await edit.locator('.ant-form-item-explain-error').allTextContents()}; alerts: ${await page.locator('[role=alert], .ant-message').allTextContents()}; saves: ${calls.length}`
          )
        }
        const save = calls.find(
          (call) => call.method === 'save_sales_order_with_items'
        )
        deps.assert.ok(save, 'customer requirement must save without a product')
        deps.assert.ok(!save.params.items[0].product_id)
        deps.assert.equal(
          save.params.items[0].pre_shipment_sample_quantity,
          '12'
        )
        await page.getByText(order.order_no, { exact: true }).first().click()
        await page
          .getByRole('button', { name: '工程资料', exact: true })
          .click()
        const engineering = page.locator('[data-business-editor-workspace]')
        await engineering
          .locator('.erp-compact-field-table')
          .waitFor({ state: 'visible' })
        await engineering.evaluate(async (node) => {
          await Promise.all(
            node
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished.catch(() => {}))
          )
        })
        const engineeringWidth = await engineering
          .locator('.erp-compact-field-table')
          .evaluate((node) => node.getBoundingClientRect().width)
        await page.screenshot({
          path: `${deps.outputDir}/sales-order-engineering-form.png`,
          fullPage: true,
        })
        const engineeringLayout = await engineering
          .locator('.erp-compact-field-table')
          .evaluate((node) =>
            Array.from(
              (function* ancestors() {
                for (
                  let p = node;
                  p && !p.matches('[role=dialog]');
                  p = p.parentElement
                ) {
                  yield p
                }
              })()
            ).map((p) => ({
              class: p.className,
              width: p.getBoundingClientRect().width,
              display: getComputedStyle(p).display,
              columns: getComputedStyle(p).gridTemplateColumns,
            }))
          )
        deps.assert.ok(
          engineeringWidth >
            (await engineering.evaluate((node) => node.clientWidth)) * 0.85,
          JSON.stringify(engineeringLayout)
        )
        const engineeringRow = engineering.locator('.erp-compact-field-table__fields')
        const productInput = engineeringRow.locator('input[id$="_product_id"]')
        const peers = ['input[id$="_product_sku_id"]', 'input[id$="_bom_id"]', 'input[placeholder="由物料清单带入"]']
        await productInput.press('ArrowDown')
        const options = page.locator('.ant-select-dropdown:visible')
        await options.locator('.ant-select-item-option').filter({ hasText: 'PROD-STYLE-L1' }).first().click()
        await options.waitFor({ state: 'hidden' })
        await assertProductFieldLayout(engineeringRow, peers)
        const productSelect = engineeringRow.locator('.erp-product-field-control .ant-select')
        await productSelect.hover()
        await productSelect.locator('.ant-select-clear').click()
        await assertProductFieldLayout(engineeringRow, peers, { hasImage: false })
        await engineering.getByRole('button', { name: '保存工程资料', exact: true }).click()
        await engineering.waitFor({ state: 'hidden', timeout: 10000 })
        const engineeringSave = calls.find(
          (call) => call.method === 'save_sales_order_engineering'
        )
        deps.assert.ok(engineeringSave)
        deps.assert.equal(Object.hasOwn(engineeringSave.params.items[0], 'sample_note'), false)
        deps.assert.equal(engineeringSave.params.items[0].id, 1)
        deps.assert.ok(!engineeringSave.params.items[0].product_id)
        deps.assert.equal(Object.hasOwn(engineeringSave.params.items[0], 'engineering_status'), false)
        await page.getByRole('button', { name: /更多操作/u }).click()
        const materialRequestAction = page.locator(
          '.erp-business-selection-action-menu:visible button[data-business-action-key="engineering-material"]'
        )
        deps.assert.equal(
          (await materialRequestAction.innerText()).trim(),
          '审核用料汇总'
        )
        const historyEvent = { event_key: 'submit', action_label: '提交', from_status: '', to_status: 'SUBMITTED' }
        const preparedHistory = await prepareDocumentHistory(page, historyEvent)
        await materialRequestAction.click()
        const modal = page
          .getByRole('dialog')
          .filter({ hasText: '审核工程用料' })
          .last()
        const materials = modal.locator('.erp-material-sheet__table')
        const row = materials.getByRole('row').filter({ hasText: '短绒' })
        await row.waitFor()
        const headers = await materials.getByRole('columnheader').allTextContents()
        for (const label of ['材料耗量', '总用数量']) {
          const index = headers.findIndex((title) => title.includes(label))
          deps.assert.ok(index >= 0, label)
          await row.getByRole('cell').nth(index).getByText('111.32', { exact: true }).waitFor()
        }
        await assertDocumentHistory(page, modal, 'engineering_material_request', request.id, {
          prepared: preparedHistory, event: historyEvent,
        })
        await modal.getByRole('button', { name: '查看短绒部位用量', exact: true }).click()
        const parts = page.getByRole('dialog', { name: '短绒 · 部位用量', exact: true })
        await parts.getByText('身体', { exact: true }).waitFor({ state: 'visible' })
        await parts.locator('.ant-modal-close').click()
        await parts.waitFor({ state: 'hidden' })
        deps.assert.equal(await modal.getByRole('button', { name: '提交老板审核', exact: true }).count(), 0)
        await modal
          .getByRole('button', { name: '审核通过，交财务', exact: true })
          .click()
        const tableWidth = await modal
          .locator('.erp-material-sheet__table')
          .evaluate((node) => node.getBoundingClientRect().width)
        const modalWidth = await modal.evaluate((node) => node.clientWidth)
        deps.assert.ok(
          tableWidth > modalWidth * 0.85,
          'finance material table must occupy the modal row'
        )
        await modal
          .locator('.ant-table-body, .ant-table-content')
          .evaluateAll((nodes) =>
            nodes.forEach((node) => {
              node.scrollLeft = 0
            })
          )
        await page.screenshot({
          path: `${deps.outputDir}/engineering-material-finance-review.png`,
          fullPage: true,
        })
        const reviewURL = page.url()
        await modal
          .getByRole('button', { name: '批准并生成采购订单', exact: true })
          .click()
        const receipt = modal.locator('[aria-label="生成的采购订单"]')
        await receipt.getByText('已生成 1 张采购订单（按供应商分单）', { exact: true }).waitFor()
        const number = receipt.getByText('PO-MR-5-1', { exact: true })
        await number.waitFor({ state: 'visible' })
        deps.assert.equal(await number.evaluate((node) => Boolean(node.closest('a, button, [role="link"], [role="button"]'))), false)
        deps.assert.equal(page.url(), reviewURL)
        const approvals = calls.filter(
          (call) =>
            call.method === 'finance_review_engineering_material_request'
        )
        deps.assert.equal(approvals.length, 1)
        deps.assert.equal(approvals[0].params.items, undefined)
      },
    },
  ]
}
