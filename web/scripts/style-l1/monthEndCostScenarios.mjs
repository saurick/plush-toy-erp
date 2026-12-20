import path from 'node:path'
import { expect } from 'playwright/test'
import { RpcDomain, RpcMethod } from '../../src/common/consts/rpcMethods.generated.mjs'
import { PRODUCTION_WIP_ROUTE_CODE } from '../../src/erp/utils/productionWipModel.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

const costPath = '/erp/production/monthly-cost'
const closePath = '/erp/finance/month-end-check'
const month = '2026-11'
const releasedAt = Date.parse('2026-11-03T08:00:00+08:00') / 1000
const sourceOrders = [
  { id: 701, order_no: 'MO-SIM-001', product: '坐姿熊', status: 'RELEASED' },
  { id: 702, order_no: 'MO-SIM-002', product: '兔子挂件', status: 'CLOSED' },
].map((order) => ({ ...order, version: 1, item_count: 1, released_at: releasedAt }))
const amountNames = ['期初在制', '领料金额', '退料金额', '委外加工费', '直接人工', '制造费用', '期末在制', '计划成本']
const reviewedRpcDomains = new Set([
  RpcDomain.BUSINESS,
  RpcDomain.CUSTOMER_CONFIG,
  RpcDomain.INVENTORY,
  RpcDomain.OPERATIONAL_FACT,
  RpcDomain.OUTSOURCING_ORDER,
  RpcDomain.PRODUCTION_ORDER,
  RpcDomain.PRODUCTION_WIP,
])

async function addCost(page, order, progress, amounts) {
  await page.getByRole('button', { name: '添加工单' }).click()
  const picker = page.getByRole('dialog', { name: /^添加工单/u })
  await picker.getByRole('textbox', { name: '查询生产订单' }).fill('MO-SIM')
  await picker.getByRole('textbox', { name: '查询生产订单' }).press('Enter')
  await picker.getByRole('button', { name: `选择 ${order.order_no}` }).click()
  const detail = page.getByRole('dialog', { name: `成本明细 · ${order.order_no}` })
  await detail.getByRole('combobox', { name: '期末完工进度' }).click()
  await page.getByText(progress, { exact: true }).last().click()
  for (const [index, value] of amounts.entries()) {
    const label = amountNames[index]
    await detail.getByRole('textbox', { name: label, exact: true }).fill(String(value))
    if (value > 0) await detail.getByRole('textbox', { name: `${label}来源`, exact: true }).fill(`SIM-${order.id}-${index}`)
  }
  return detail
}

export function createMonthEndCostScenarios({ customerRuntimeEffectiveSession, assertNoHorizontalOverflow, outputDir }) {
  const activityByPage = new WeakMap()
  const pages = ['production-orders', 'production-monthly-cost', 'finance-month-end-check', 'finance-payments', 'receivables', 'payables', 'reconciliation', 'invoices']
  const actions = ['finance.report.read', 'pmc.plan.read', 'production.wip.read', 'finance.payment.read', 'finance.receivable.read', 'finance.payable.read', 'finance.reconciliation.read', 'finance.invoice.read']
  const session = {
    ...customerRuntimeEffectiveSession,
    pages,
    actions,
    roles: ['finance'],
  }
  const profile = { is_super_admin: false, roles: [{ role_key: 'finance', name: '财务' }], permissions: actions }
  return [
    {
      name: 'month-end-cost-two-orders',
      path: `${costPath}?month=${month}`,
      auth: 'admin',
      adminProfile: profile,
      effectiveSession: session,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        const activity = []
        activityByPage.set(page, activity)
        page.on('request', (request) => {
          const { pathname } = new URL(request.url())
          const domain = pathname.match(/\/rpc\/([^/]+)$/u)?.[1]
          if (reviewedRpcDomains.has(domain)) {
            activity.push({ domain, method: request.postDataJSON()?.method || '' })
          }
        })
        await page.route('**/rpc/production_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          let data
          if (method === 'list_production_orders') {
            const rows = sourceOrders.filter((order) => order.status === params.status && order.order_no.includes(params.keyword))
            data = stylePaginatedRpcData(rows, 'production_orders', params)
          } else if (method === 'get_production_order') {
            const order = sourceOrders.find((item) => item.id === params.production_order_id)
            data = {
              production_order: order,
              production_order_items: [{
                id: order.id + 100,
                production_order_id: order.id,
                line_no: 1,
                product_id: order.id + 200,
                unit_id: 1,
                planned_quantity: '100',
                product_name_snapshot: order.product,
                route_code: PRODUCTION_WIP_ROUTE_CODE,
                customer_inspection_required: false,
              }],
              production_material_requirements: [],
              material_requirements_state: 'NOT_REQUIRED',
            }
          } else return route.fallback()
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        })
      },
      verify: async (page) => {
        await expect(page.getByText('本月试算合计', { exact: true })).toBeVisible()
        const a = await addCost(page, sourceOrders[0], '部分完工', [0, 1000, 200, 200, 120, 80, 420, 1100])
        await expect(a.getByText('1,200.00 = 在制 420.00 + 完工 780.00', { exact: true })).toBeVisible()
        await a.getByRole('button', { name: '应用试算' }).click()
        const b = await addCost(page, sourceOrders[1], '已完工', [0, 600, 100, 150, 100, 50, 0, 800])
        await expect(b.getByText('800.00 = 在制 0.00 + 完工 800.00', { exact: true })).toBeVisible()
        await b.getByRole('button', { name: '应用试算' }).click()
        await expect(page.getByText('归集金额 2,000.00', { exact: true })).toBeVisible()
        await expect(page.getByText('完工成本 1,580.00', { exact: true })).toBeVisible()
        await assertNoHorizontalOverflow(page)
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, 'month-cost-two-orders.png') })

        const actionBar = page.locator('.erp-business-selection-action-bar:visible')
        const viewCost = actionBar.getByRole('button', { name: '查看成本明细', exact: true })
        await expect(viewCost).toBeDisabled()
        for (const order of ['MO-SIM-002', 'MO-SIM-001']) {
          await page.getByRole('row').filter({ hasText: order }).getByRole('radio').check()
          await expect(viewCost).toBeEnabled()
          await expect(actionBar).toContainText(order)
        }
        await viewCost.click()
        await expect(a.getByRole('textbox', { name: '委外加工费来源', exact: true })).toHaveValue('SIM-701-3')
        await a.getByRole('textbox', { name: '期末在制', exact: true }).fill('480')
        await expect(a.getByText('1,200.00 = 在制 480.00 + 完工 720.00', { exact: true })).toBeVisible()
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, 'month-cost-order-detail.png') })
        await a.getByRole('textbox', { name: '直接人工', exact: true }).clear()
        await a.getByRole('button', { name: '应用试算' }).click()
        const row = page.getByRole('row').filter({ hasText: 'MO-SIM-001' })
        await expect(row.getByText('待核', { exact: true })).toBeVisible()
        await expect(row.getByText('—', { exact: true })).toHaveCount(3)
        await page.getByRole('button', { name: '仅看待核', exact: true }).click()
        await expect(page.getByRole('row').filter({ hasText: 'MO-SIM-002' })).toHaveCount(0)
        await page.getByRole('button', { name: '全部状态', exact: true }).click()
        await expect(page.getByRole('row').filter({ hasText: 'MO-SIM-002' })).toBeVisible()
        await page.getByRole('link', { name: '去月末检查' }).click()
        await expect(page).toHaveURL(new RegExp(`${closePath}\\?month=${month}$`, 'u'))
        const costCheck = page.getByRole('row').filter({ hasText: '库存与成本检查' })
        await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
        await costCheck.getByRole('link', { name: '查看月度成本' }).click()
        await page.getByRole('button', { name: '查看 MO-SIM-001 成本明细' }).click()
        await a.getByRole('textbox', { name: '期末在制', exact: true }).fill('420')
        await a.getByRole('textbox', { name: '直接人工', exact: true }).fill('120')
        await a.getByRole('button', { name: '应用试算' }).click()
        await page.getByRole('link', { name: '去月末检查' }).click()
        await expect(page.getByRole('textbox', { name: '检查月份' })).toHaveValue(month)
        await expect(costCheck.getByText('试算就绪', { exact: true })).toBeVisible()
        await expect(page.getByText('外部办理', { exact: true })).toHaveCount(3)
        await assertNoHorizontalOverflow(page)
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, 'finance-month-end-check.png') })
        await page.getByRole('row').filter({ hasText: '应收应付核对' }).getByRole('link', { name: '查看收付款' }).click()
        await expect(page).toHaveURL(/\/erp\/finance\/payments$/u)
        await expect(page.locator('.erp-finance-payments-page')).toBeVisible()
        const activity = activityByPage.get(page)
        await expect.poll(() => activity.some(({ domain, method }) =>
          domain === RpcDomain.OPERATIONAL_FACT && method === RpcMethod.operational_fact.LIST_FINANCE_PAYMENTS
        )).toBe(true)

        await page.goBack()
        await expect(costCheck.getByText('试算就绪', { exact: true })).toBeVisible()
        const monthInput = page.getByRole('textbox', { name: '检查月份' })
        await monthInput.click()
        await page.getByTitle('2026-12', { exact: true }).click()
        await expect(page).toHaveURL(new RegExp(`${closePath}\\?month=2026-12$`, 'u'))
        await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
        await costCheck.getByRole('link', { name: '查看月度成本' }).click()
        await expect(page.getByText('本月暂无试算工单。添加工单后录入费用和来源。', { exact: true })).toBeVisible()
        await page.goBack()
        await page.goBack()
        const november = new RegExp(`${closePath}\\?month=${month}$`, 'u')
        await expect(page).toHaveURL(november)
        await expect(costCheck.getByText('试算就绪', { exact: true })).toBeVisible()
        await page.reload()
        await expect(page).toHaveURL(november)
        await expect(monthInput).toHaveValue(month)
        await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
        await costCheck.getByRole('link', { name: '查看月度成本' }).click()
        await expect(page.getByText('本月暂无试算工单。添加工单后录入费用和来源。', { exact: true })).toBeVisible()
        expect(activity.filter(({ domain, method }) =>
          domain === RpcDomain.PRODUCTION_ORDER && method === RpcMethod.production_order.GET_PRODUCTION_ORDER
        )).toHaveLength(2)
        const businessWrites = activity.filter(({ method }) => !/^(?:get|list|count)_/u.test(method))
        expect(businessWrites).toEqual([])
        console.log(`[month-end-cost:readback] month=${month} reloaded=pending businessReads=${activity.length} businessWrites=${businessWrites.length}`)
      },
    },
    {
      name: 'month-end-cost-permission',
      path: `${costPath}?month=${month}`,
      auth: 'admin',
      adminProfile: { ...profile, permissions: ['finance.report.read'] },
      effectiveSession: { ...session, pages: ['finance-month-end-check'], actions: ['finance.report.read'] },
      viewport: { width: 960, height: 800 },
      verify: async (page) => {
        await expect(page).toHaveURL(new RegExp(closePath, 'u'))
        await expect(page.getByRole('button', { name: '添加工单' })).toHaveCount(0)
        await expect(page.getByRole('link', { name: '查看月度成本' })).toHaveCount(0)
        await expect(page.getByRole('link', { name: '查看收付款' })).toHaveCount(0)
        await expect(page.getByRole('row').filter({ hasText: '库存与成本检查' })).toContainText('待核')
      },
    },
  ]
}
