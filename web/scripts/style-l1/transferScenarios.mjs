import { readFile } from 'node:fs/promises'
import { businessWorkbookBlob } from '../../src/erp/utils/businessWorkbook.mjs'
import { readXlsxWorkbook } from '../../src/erp/utils/xlsxWorkbook.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function template(page, download, values, action = '带入新建草稿') {
  const [sheet] = await download(page, '下载模板')
  const buffer = await businessWorkbookBlob([
    {
      name: sheet.name,
      headers: sheet.rows[0].values,
      rows: [typeof values === 'function' ? values(sheet) : values],
    },
  ])
  const dialog = page.getByRole('dialog').filter({ hasText: '下载模板' })
  await dialog.locator('input[type=file]').setInputFiles({
    name: '模拟.xlsx',
    mimeType: buffer.type,
    buffer: Buffer.from(await buffer.arrayBuffer()),
  })
  await dialog.getByRole('button', { name: action }).click({ timeout: 8000 })
  await dialog.waitFor({ state: 'hidden' })
}
async function mockArrivals(page) {
  await page.route('**/rpc/{purchase,quality}', async (route) => {
    const { method, id, params } = route.request().postDataJSON()
    const reply = (rows, key) =>
      route.fulfill({
        json: {
          jsonrpc: '2.0',
          id,
          result: styleRpcResult(stylePaginatedRpcData(rows, key, params)),
        },
      })
    if (method === 'list_purchase_receipts' && params.purchase_order_id === 1) {
      return reply(
        [1, 2].map((n) => ({
          id: n,
          receipt_no: `RC-${n}`,
          purchase_order_id: 1,
          status: 'DRAFT',
          received_at: 1791648000,
          items: [
            {
              id: 20 + n,
              receipt_id: n,
              material_id: 1,
              unit_id: 1,
              purchase_order_item_id: 1,
              quantity: '5',
              posted: n === 1,
            },
          ],
        })),
        'purchase_receipts'
      )
    }
    if (
      method === 'list_quality_inspections' &&
      params.purchase_order_id === 1
    ) {
      return reply(
        [
          {
            id: 8,
            inspection_no: 'IQC-8',
            purchase_receipt_id: 1,
            purchase_receipt_item_id: 21,
            status: 'PASSED',
            result: 'PASS',
          },
        ],
        'quality_inspections'
      )
    }
    return route.fallback()
  })
}
async function mockPlannable(page) {
  await page.route('**/rpc/production_order', async (route) => {
    const { method, id, params } = route.request().postDataJSON()
    if (
      method !== 'list_production_order_reference_options' ||
      params.reference_type !== 'sales_order_item'
    ) {
      return route.fallback()
    }
    const line = {
      value: 601,
      product_value: 301,
      sku_value: 401,
      unit_value: 501,
      unit_precision: 0,
      selectable: true,
      sales_order_no: 'SO-STYLE-L1',
      sales_line_no: 1,
      remaining_plannable_quantity: '12',
      label: 'SO-STYLE-L1 第 1 行',
    }
    return route.fulfill({
      json: {
        jsonrpc: '2.0',
        id,
        result: styleRpcResult({
          reference_type: params.reference_type,
          options: [line],
          limit: params.limit || 20,
          offset: 0,
          total: 1,
        }),
      },
    })
  })
}
export function transferScenarios({
  assert,
  path,
  outputDir,
  assertNoHorizontalOverflow,
  menu,
  view,
  download,
}) {
  const input = async (page) =>
    page
      .getByRole('button', { name: '导入 Excel', exact: true })
      .click({ timeout: 10000 })
  const rows = [
    [
      'purchase',
      '/erp/purchase/accessories',
      '导出采购明细',
      ['PO-XLS', 'SUP-STYLE-L1', 'CNY', 'MAT-STYLE-L1', '12', '1.5', '备注'],
      mockArrivals,
    ],
    [
      'outsourcing',
      '/erp/purchase/processing-contracts',
      '导出加工明细',
      [
        'OUT-XLS',
        'SUP-STYLE-L1',
        'CNY',
        '材料',
        'MAT-STYLE-L1',
        '',
        'PROC-SEWING-L1',
        '车缝',
        '11',
        '2',
        '备注',
      ],
    ],
    [
      'production',
      '/erp/production/orders',
      '导出生产明细',
      ['MO-XLS', 'SO-STYLE-L1', 1, '8', '备注'],
      mockPlannable,
    ],
    [
      'payment',
      '/erp/finance/payments',
      '导出核销明细',
      ['PAY-XLS', '收款', 'CUS-STYLE-L1', '60', 'CNY', '模拟结算'],
    ],
    ['receipt', '/erp/warehouse/inbound', '导出入库明细'],
    ['quality', '/erp/production/quality-inspections', '导出质检与处置明细'],
    ['shipment', '/erp/warehouse/shipments', '导出出货明细'],
    ['inventory', '/erp/warehouse/inventory'],
  ]
  return rows.map(([type, url, detail, values, beforeNavigate]) => ({
    ...view,
    name: `transfer-${type}`,
    path: url,
    beforeNavigate,
    ...(type === 'inventory'
      ? {
          effectiveSession: {
            ...view.effectiveSession,
            actions: [
              ...view.effectiveSession.actions,
              'warehouse.adjustment.create',
            ],
          },
        }
      : {}),
    ...(type === 'purchase'
      ? { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 }
      : {}),
    verify: async (page) => {
      const writes = []
      page.on('request', (request) => {
        if (request.url().includes('/rpc/') && request.method() === 'POST') {
          const method = request.postDataJSON()?.method
          if (/^(?:create_|save_|post_|submit_|approve_)/u.test(method)) {
            writes.push(method)
          }
        }
      })
      await page.locator('tr[data-row-key]').first().waitFor({ timeout: 9000 })
      await page
        .getByRole('button', { name: '表格工具', exact: true })
        .first()
        .click()
      const listAction = page.getByRole('menuitem', { name: /导出筛选/u })
      await listAction.waitFor()
      assert.equal(await listAction.count(), 1)
      assert.equal(await listAction.textContent(), '导出筛选结果（Excel）')
      if (type === 'purchase') {
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, 'purchase-excel-menu.png'),
        })
      }
      const [list] = await Promise.all([
        page.waitForEvent('download', { timeout: 10000 }),
        listAction.click(),
      ])
      assert.match(list.suggestedFilename(), /\.xlsx$/u)
      const file = await readXlsxWorkbook(await readFile(await list.path()))
      assert(file.sheets[0].rows.length > 1)
      assert.equal(file.sheets[0].name, '筛选结果')
      if (detail) {
        await menu(page, detail)
        const sheets = await download(page, '下载 Excel')
        assert(sheets[0].rows.length > 1)
      }
      if (type === 'purchase') {
        await menu(page, '导出采购到货对账表')
        const [lines, arrivals, checks] = await download(page, '下载 Excel')
        assert.equal(lines.rows.length, 2)
        assert.equal(arrivals.rows.length, 3)
        assert.equal(checks.rows[1].values[4], 'IQC-8')
        assert.equal(arrivals.rows[1].values[9], '已入库')
        assert.equal(arrivals.rows[2].values[9], '尚未入库')
      }
      if (type === 'inventory') {
        await page.locator('.ant-table-row').first().click()
        await page
          .locator('button:visible')
          .filter({ hasText: /盘\s*点/u })
          .first()
          .click()
        await page
          .getByRole('button', { name: '导入实盘数', exact: true })
          .click({ timeout: 6000 })
        await template(
          page,
          download,
          (sheet) => [...sheet.rows[1].values.slice(0, 2), '0'],
          '填入实盘数量'
        )
        await page.waitForFunction(
          () =>
            Array.from(document.querySelectorAll('input')).some(
              (el) => el.id.endsWith('counted_quantity') && el.value === '0'
            ),
          null,
          { timeout: 5000 }
        )
      }
      if (type === 'outsourcing') {
        // 共用分页夹具有其他订单的来源行，先验证不会下载串行结果，再用同一订单的有效批次重试。
        await menu(page, '导出委外收发表')
        await page.getByText(/明细与来源不一致/u).waitFor({ timeout: 9000 })
        const dialog = page
          .getByRole('dialog')
          .filter({ hasText: '导出委外收发表' })
        assert.equal(
          await dialog.getByRole('button', { name: '下载 Excel' }).isDisabled(),
          true
        )
        await dialog
          .getByRole('button', { name: '关闭', exact: true })
          .last()
          .click()
        await dialog.waitFor({ state: 'hidden' })
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_outsourcing_facts') return route.fallback()
          assert.equal(params.source_id, 1)
          const facts = ['MATERIAL_ISSUE', 'RETURN_RECEIPT'].map(
            (fact_type, i) => ({
              id: i + 1,
              source_id: 1,
              source_type: 'OUTSOURCING_ORDER',
              source_line_id: 12,
              unit_id: 1,
              quantity: '6',
              status: 'POSTED',
              fact_type,
              fact_no: `FACT-${i}`,
            })
          )
          const data = stylePaginatedRpcData(facts, 'outsourcing_facts', params)
          return route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: styleRpcResult({ ...data, full_warehouse_scope: true }),
            },
          })
        })
      }
      if (type === 'production' || type === 'outsourcing') {
        await menu(
          page,
          type === 'production' ? '导出生产跟踪表' : '导出委外收发表'
        )
        const result = await download(page, '下载 Excel')
        if (type === 'outsourcing') {
          assert.deepEqual(
            result[1].rows.slice(1).map((row) => row.values[1]),
            ['1', '1']
          )
        }
        assert.equal(result.length, type === 'production' ? 3 : 2)
      }
      if (values) {
        await input(page)
        await template(
          page,
          download,
          values,
          type === 'payment' ? '带入收付款表单' : undefined
        )
        await page.waitForFunction(
          (value) =>
            Array.from(document.querySelectorAll('input')).some(
              (el) => el.value === value && el.getBoundingClientRect().width > 0
            ),
          values[0],
          { timeout: 6000 }
        )
        await waitForFiniteAnimations(page)
        await page.screenshot({
          path: path.join(outputDir, `${type}-workbook-draft.png`),
        })
      }
      assert.deepEqual(writes, [])
      await assertNoHorizontalOverflow(page, `transfer-${type}`)
    },
  }))
}
