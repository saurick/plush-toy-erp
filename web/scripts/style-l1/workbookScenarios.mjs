import { readFile } from 'node:fs/promises'
import { transferScenarios } from './transferScenarios.mjs'
import { businessWorkbookBlob } from '../../src/erp/utils/businessWorkbook.mjs'
import { readXlsxWorkbook } from '../../src/erp/utils/xlsxWorkbook.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function download(page, name) {
  if (name === '下载 Excel') {
    await page.getByRole('dialog').getByText(/· 已就绪$/u).waitFor({ timeout: 10000 })
    await waitForFiniteAnimations(page)
  }
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name, exact: true }).click(),
  ])
  return (await readXlsxWorkbook(await readFile(await file.path()))).sheets
}

export function createWorkbookScenarios({
  assert,
  path,
  outputDir,
  assertNoHorizontalOverflow,
  customerRuntimeEffectiveSession,
}) {
  const view = {
    auth: 'admin',
    effectiveSession: customerRuntimeEffectiveSession,
    viewport: { width: 1440, height: 900 },
  }
  const menu = async (page, label) => {
    await page.getByRole('button', { name: '表格工具', exact: true }).click()
    await page.getByText(label, { exact: true }).click()
  }
  return [
    ...transferScenarios({ assert, path, outputDir, assertNoHorizontalOverflow, menu, view, download }),
    {
      ...view,
      name: 'master-workbook-create',
      path: '/erp/master/partners/customers',
      verify: async (page) => {
        const writes = []
        page.on('request', (request) => {
          if (
            request.url().endsWith('/rpc/masterdata') &&
            request.method() === 'POST'
          ) {
            const { method, params } = request.postDataJSON()
            if (method.startsWith('create_')) writes.push(params)
          }
        })
        await page.getByRole('button', { name: '导入 Excel' }).click()
        const [template] = await download(page, '下载模板')
        assert.equal(template.rows.length, 1)
        const blob = await businessWorkbookBlob([
          {
            name: template.name,
            headers: template.rows[0].values,
            rows: [
              ['0012', '样例客户', '', '月结', 0],
              ['C-13', '缺项客户', '', '月结'],
            ],
          },
        ])
        await page.locator('.ant-modal input[type=file]').setInputFiles({
          name: '客户.xlsx',
          mimeType: blob.type,
          buffer: Buffer.from(await blob.arrayBuffer()),
        })
        await page
          .getByText(/付款方式和周期须同时/)
          .first()
          .waitFor()
        assert.equal(writes.length, 0)
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'master-workbook-preview.png'),
        })
        await page.getByRole('button', { name: '确认新增 1 条' }).click()
        await page
          .getByText(/已新增 1 条，待核对 1 条/)
          .first()
          .waitFor()
        assert.equal(writes.length, 1)
        assert.equal(writes[0].code, '0012')
        assert.equal(writes[0].default_payment_term_days, 0)
        await page.getByRole('button', { name: '完成', exact: true }).click()
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      ...view,
      name: 'sales-workbook-delivery',
      path: '/erp/sales/project-orders/sales-orders',
      beforeNavigate: async (page) => {
        const order = {
          id: 1,
          version: 3,
          item_count: 1,
          order_no: 'SO-BOOK',
          lifecycle_status: 'active',
          customer_id: 1,
          customer_snapshot: { name: '示例客户' },
        }
        const line = {
          id: 12,
          line_no: 1,
          sales_order_id: 1,
          unit_id: 1,
          requested_product_name: '棕色小熊',
          ordered_quantity: '100',
          shipped_quantity: '60',
          unshipped_quantity: '40',
        }
        const shipments = [40, 20].map((qty, i) => ({
          id: i + 1,
          sales_order_id: 1,
          shipment_no: `SH-${i}`,
          status: 'SHIPPED',
          shipped_at: 1791648000,
          items: [
            {
              id: 25 + i,
              shipment_id: i + 1,
              sales_order_item_id: 12,
              unit_id: 1,
              quantity: String(qty),
            },
          ],
        }))
        await page.route(
          '**/rpc/{sales_order,operational_fact}',
          async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            const reply = (data) =>
              route.fulfill({
                json: { jsonrpc: '2.0', id, result: styleRpcResult(data) },
              })
            if (method === 'list_sales_orders')
              { return reply(
                stylePaginatedRpcData([order], 'sales_orders', params)
              ) }
            if (method === 'export_sales_orders') {
              const data = { sales_orders: [order], total: 1 }
              if (params.workbook) data.sales_order_items = [line]
              if (params.workbook === 'delivery') data.shipments = shipments
              return reply(data)
            }
            if (method === 'get_sales_order')
              { return reply({ sales_order: order }) }
            if (method === 'list_sales_order_items')
              { return reply(
                stylePaginatedRpcData([line], 'sales_order_items', params)
              ) }
            if (method === 'list_shipments') {
              assert.equal(params.source_id, order.id)
              assert.equal(params.status, 'SHIPPED')
              return reply(
                stylePaginatedRpcData(shipments, 'shipments', params)
              )
            }
            return route.fallback()
          }
        )
      },
      verify: async (page) => {
        await page.getByText('SO-BOOK', { exact: true }).first().click()
        const reads = []
        page.on('request', (req) => {
          if (!/\/rpc\/(sales_order|operational_fact)$/u.test(req.url())) return
          const { method, params } = req.postDataJSON()
          if (['get_sales_order', 'list_sales_order_items', 'list_shipments', 'export_sales_orders'].includes(method)) {
            reads.push([method, params.workbook, params.id])
          }
        })
        await menu(page, '导出订单明细')
        const lineSheets = await download(page, '下载 Excel')
        assert.equal(lineSheets.length, 1)
        assert.equal(lineSheets[0].rows.length, 2)
        await menu(page, '导出交付对账表')
        await page.getByRole('button', { name: /出货明细 · 2 行/ }).click()
        await page.getByText('当前筛选 · 全部分页 · 已就绪', { exact: true }).waitFor()
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'sales-workbook-preview.png'),
        })
        const [orders, batches] = await download(page, '下载 Excel')
        assert.deepEqual(orders.rows[1].values.slice(-3), ['100', '60', '40'])
        assert.deepEqual(
          batches.rows.slice(1).map((row) => row.values.at(-1)),
          ['40', '20']
        )
        await waitForFiniteAnimations(page)
        const single = page.locator('[data-business-action-key="shipment-export"]:visible')
        if (!await single.count()) {
          await page.locator('.erp-business-selection-action-bar__compact-more:visible').click()
        }
        await single.click()
        await page.getByText(/仅本单 · SO-BOOK/).first().waitFor()
        const singleBook = await download(page, '下载 Excel')
        assert.deepEqual(singleBook[1].rows, batches.rows)
        assert.deepEqual(reads, [
          ['export_sales_orders', 'lines', undefined],
          ['export_sales_orders', 'delivery', undefined],
          ['export_sales_orders', 'delivery', 1],
        ])
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      ...view,
      name: 'sales-workbook-read-only',
      path: '/erp/sales/project-orders/sales-orders',
      adminProfile: {
        is_super_admin: false,
        roles: [{ role_key: 'sales', name: '业务' }],
        permissions: ['sales_order.read'],
      },
      effectiveSession: { ...customerRuntimeEffectiveSession, actions: ['sales_order.read'] },
      verify: async (page) => {
        await page.getByRole('button', { name: '表格工具', exact: true }).click()
        await page.getByText('导出筛选结果（Excel）', { exact: true }).waitFor()
        for (const label of ['导出交付对账表', '导出订单明细', '导入 Excel', '本单出货明细']) {
          assert.equal(await page.getByText(label, { exact: true }).count(), 0)
        }
        await page.keyboard.press('Escape')
      },
    },
    {
      ...view,
      name: 'bom-workbook-usage',
      path: '/erp/purchase/material-bom',
      beforeNavigate: async (page) => {
        const version = {
          id: 1,
          product_id: 1,
          version: 'V1',
          status: 'ACTIVE',
          edit_version: 2,
          item_count: 1,
        }
        await page.route('**/rpc/bom', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          const reply = (data) =>
            route.fulfill({
              json: { jsonrpc: '2.0', id, result: styleRpcResult(data) },
            })
          if (method === 'list_bom_versions')
            { return reply(
              stylePaginatedRpcData([version], 'bom_versions', params)
            ) }
          if (method === 'get_bom_version')
            { return reply({
              bom_version: {
                ...version,
                items: [
                  {
                    id: 1,
                    bom_header_id: 1,
                    material_id: 1,
                    quantity: '2.5',
                    unit_id: 1,
                    loss_rate: '0',
                  },
                ],
              },
            }) }
          return route.fallback()
        })
      },
      verify: async (page) => {
        await page.getByText('V1', { exact: true }).first().waitFor()
        await menu(page, '导出用料明细')
        const [sheet] = await download(page, '下载 Excel')
        assert.equal(sheet.name, '用料明细')
        assert.deepEqual(sheet.rows[1].values.slice(9, 11), ['2.5', '0'])
      },
    },
  ]
}
