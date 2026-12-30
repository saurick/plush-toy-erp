import path from 'node:path'
import { expect } from 'playwright/test'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { RpcDomain, RpcMethod } from '../../src/common/consts/rpcMethods.generated.mjs'
import { PRODUCTION_WIP_ROUTE_CODE } from '../../src/erp/utils/productionWipModel.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

import { assertBusinessMainTableHasNoOperationColumn } from './businessTableAssertions.mjs'

async function measureCostLayout(panel, state) {
  const footer = panel.locator('.erp-business-form-page__footer')
  await expect(footer.getByRole('button', { name: '重新试算' })).toBeInViewport({ ratio: 1 })
  await expect(footer.getByRole('button', { name: /保存成本核对|保存待核记录/u })).toBeInViewport({ ratio: 1 })
  const metrics = await panel.evaluate((root) => {
    const body = root.querySelector('.erp-business-form-page__body')
    const table = root.querySelector('table')
    const { top } = body.getBoundingClientRect()
    return {
      viewport: [window.innerWidth, window.innerHeight, window.devicePixelRatio],
      stateTop: top,
      tableTop: table.getBoundingClientRect().top,
      toolbarHeight: table.getBoundingClientRect().top - top,
      firstRow: table.querySelector('tbody tr')?.getBoundingClientRect().top,
      tabLists: root.querySelectorAll('[role="tablist"]').length,
      tabs: root.querySelectorAll('[role="tab"]').length,
      fontSize: getComputedStyle(table.querySelector('th')).fontSize,
      overflow: body.scrollWidth - body.clientWidth,
    }
  })
  console.log('[cost-layout]', JSON.stringify({ state, ...metrics }))
  expect(metrics.tabLists).toBe(1)
  expect(metrics.tabs).toBe(4)
  expect(metrics.overflow).toBeLessThanOrEqual(1)
  if (metrics.viewport[0] === 1920) {
    expect(metrics.toolbarHeight, '常规核对只保留一行导航和月份工具').toBeLessThanOrEqual(76)
  }
}

async function chooseMaterialMode(panel, label) {
  const mode = panel.getByRole('combobox', { name: '用料核对方式', exact: true })
  await chooseSelectOption(mode, { label })
}

async function checkBasis(page, panel, check) {
  await panel.getByRole('button', { name: '核算依据' }).click()
  const dialog = page.getByRole('dialog', { name: /核算依据 · MO-SIM-002/u })
  await expect(dialog.getByText(/不生成库存或财务过账/u)).toBeVisible()
  await check(dialog)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
}

async function assertReviewLayout(page, panel) {
  await expect(panel).toBeVisible()
  const layout = panel.locator('xpath=ancestor::*[contains(@class,"erp-business-page-layout")][1]')
  await expect(layout.locator('.erp-business-data-table-card:visible, .erp-business-selection-action-bar:visible')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '返回工单列表' })).toBeInViewport({ ratio: 1 })
  const nav = panel.getByRole('tablist', { name: '核对内容' })
  if (await nav.count()) await expect(nav).toBeInViewport()
  else await expect(panel.getByRole('combobox', { name: '用料核对方式' })).toBeInViewport()
  expect(await panel.getByRole('tablist').count()).toBeLessThanOrEqual(1)
  const boxes = await panel.locator('table:visible').evaluateAll((tables) => tables.map((table) => table.getBoundingClientRect().toJSON()))
  expect(boxes.length).toBeGreaterThan(0)
  for (const box of boxes.slice(1)) {
    expect(box.left, '核对表只能左右对照，不可纵向追加').toBeGreaterThanOrEqual(boxes[0].right - 1)
  }
}

async function selectAndAct(page, label, action) {
  const row = page.getByRole('row').filter({ hasText: label })
  await row.getByRole('radio').check()
  const bar = page.locator('.erp-business-selection-action-bar:visible')
  await expect(bar).toContainText(label)
  await bar.getByRole('button', { name: action, exact: true }).click()
}

const costPath = '/erp/production/monthly-cost'
const closePath = '/erp/finance/month-end-check'
const month = '2026-11'
const releasedAt = Date.parse('2026-11-03T08:00:00+08:00') / 1000
const sourceOrders = [
  { id: 701, order_no: 'MO-SIM-001', product: '坐姿熊', status: 'RELEASED' },
  { id: 702, order_no: 'MO-SIM-002', product: '兔子挂件', status: 'CLOSED' },
].map((order) => ({ ...order, version: 1, item_count: 1, released_at: releasedAt }))
const amountNames = ['期初在制', '领料金额', '退料金额', '委外加工费', '直接人工', '制造费用', '期末在制', '计划成本']
const reviewMethod = RpcMethod.production_order.LIST_PRODUCTION_COST_REVIEWS
const reviewPermissions = [
  'production.fact.read', 'warehouse.inventory.read', 'field.procurement_commercial.read',
  'field.sales_commercial.read', 'field.finance_settlement.read', 'sales_order.read',
  'sales_order_item.read', 'shipment.read', 'purchase.receipt.read', 'purchase.order.read',
  'outsourcing.order.read', 'outsourcing.fact.read',
]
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
  await expect(picker.getByRole('button', { name: `选择 ${order.order_no}` })).toBeVisible()
  await picker.getByRole('textbox', { name: '查询生产订单' }).fill('MO-SIM')
  await picker.getByRole('textbox', { name: '查询生产订单' }).press('Enter')
  const choice = picker.getByRole('button', { name: `选择 ${order.order_no}` })
  await expect(choice).toHaveText(order.order_no)
  await expect(picker.getByRole('columnheader', { name: '选择', exact: true })).toHaveCount(0)
  await choice.click()
  const detail = page.getByRole('dialog', { name: `成本明细 · ${order.order_no}` })
  await expect(detail.locator('a[href*="/erp/"]')).toHaveCount(0)
  await expect(detail.getByText(order.status === 'CLOSED' ? /选取时已关闭/ : /选取时已发布/)).toBeVisible()
  await detail.getByRole('combobox', { name: '期末完工进度' }).click()
  await page.getByText(progress, { exact: true }).last().click()
  for (const [index, value] of amounts.entries()) {
    const label = amountNames[index]
    await detail.getByRole('textbox', { name: label, exact: true }).fill(String(value))
    if (value > 0) await detail.getByRole('textbox', { name: `${label}来源`, exact: true }).fill(`SIM-${order.id}-${index}`)
  }
  return detail
}

async function verifySavedMonthEnd(page, costCheck) {
  let pending = true
  let denied = false
  const saved = {
    period: month,
    production_order_id: 701,
    order_no: 'MO-SIM-001',
    revision: 2,
    cursor: 3,
    basis: 'a'.repeat(64),
    input: { closing: '0', plan: '' },
    rows: [],
    products: [],
    contracts: [],
    problems: [],
    total: '10.000000',
    finished: '10.000000',
  }
  await page.route('**/rpc/production_order', async (route) => {
    const { id, method, params } = route.request().postDataJSON()
    if (method !== reviewMethod) return route.fallback()
    if (params.period === '2026-12') return route.fallback()
    expect(params).toEqual({ period: month })
    const reviews = [
      saved,
      { ...saved, cursor: 2, revision: 1, problems: ['旧版缺价'] },
      { ...saved, cursor: 1, production_order_id: 702, order_no: 'MO-SIM-002', problems: pending ? ['待核价格'] : [] },
    ]
    const result = denied ? { code: RpcErrorCode.PERMISSION_DENIED, message: '完整成本核对需要全部仓库数据范围' } : styleRpcResult({ reviews })
    return route.fulfill({ json: { jsonrpc: '2.0', id, result } })
  })
  await page.reload()
  await expect(costCheck).toContainText('已保存 2 张（其中 1 张已核对、1 张待核）')
  await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
  pending = false
  const refresh = page.getByRole('button', { name: '刷新当前页', exact: true })
  await refresh.click()
  await expect(costCheck).toContainText('已保存 2 张（其中 2 张已核对、0 张待核）')
  // 换月期间其他会话新增待核版本，返回时不能沿用旧的「已核对」。
  pending = true
  const picker = page.getByRole('textbox', { name: '检查月份' })
  await picker.click()
  await page.getByTitle('2026-12', { exact: true }).click()
  await expect(costCheck).toContainText('已保存 0 张')
  await picker.click()
  await page.getByTitle(month, { exact: true }).click()
  await expect(costCheck).toContainText('已保存 2 张（其中 1 张已核对、1 张待核）')
  await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
  pending = false
  await refresh.click()
  await expect(costCheck).toContainText('已保存 2 张（其中 2 张已核对、0 张待核）')
  await expect(costCheck.getByText('已录工单核完', { exact: true })).toBeVisible()
  await expect(costCheck).toContainText('全月结果见工单成本复核')
  await costCheck.getByRole('button', { name: '库存与成本检查' }).click()
  await expect(page.getByRole('dialog')).toContainText('在制 0.00 / 完工 20.00 CNY 元')
  denied = true
  const response = page.waitForResponse((res) => res.url().endsWith('/rpc/production_order') && res.request().postDataJSON().method === reviewMethod)
  await page.reload()
  await response
  await expect(costCheck).toContainText('核对本月工单范围')
  await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
  await expect(page.locator('.ant-message-error')).toHaveCount(0)
}

function emptyMonthReview({ period, item }) {
  return { period, item, lines: [], open_periods: [], submitted: false, can_approve: false, basis: 'a'.repeat(64), counts: {}, history: [], revision: 0, confirmed: false, changed: false, can_confirm: true }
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
  const scenarios = [
    {
      name: 'month-end-cost-two-orders',
      path: `${closePath}?month=${month}`,
      auth: 'admin',
      adminProfile: { ...profile, permissions: [...actions, ...reviewPermissions] },
      effectiveSession: { ...session, actions: [...actions, ...reviewPermissions] },
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        const activity = []
        activityByPage.set(page, activity)
        page.on('request', (request) => {
          const { pathname } = new URL(request.url())
          const domain = pathname.match(/\/rpc\/([^/]+)$/u)?.[1]
          if (reviewedRpcDomains.has(domain)) {
            const { method, params } = request.postDataJSON()
            activity.push({ domain, method, period: params?.period })
          }
        })
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== RpcMethod.operational_fact.GET_FINANCE_MONTH_REVIEW) return route.fallback()
          const review = emptyMonthReview(params)
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ review }) } })
        })
        await page.route('**/rpc/production_order', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          let data
          if (method === reviewMethod) {
            data = { reviews: [] }
          } else if (method === 'list_production_orders') {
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
        const reads = () => activityByPage.get(page).filter(({ method }) => method === reviewMethod).map(({ period }) => period)
        await expect(page.getByText(/已保存 0 张/u)).toBeVisible()
        expect(reads()).toEqual([month])
        await selectAndAct(page, '库存与成本检查', '查看月度成本')
        await expect(page.getByRole('textbox', { name: '核算月份' })).toHaveValue(month)
        await expect(page.getByText('本月试算合计', { exact: true })).toBeVisible()
        await expect(page.getByRole('button', { name: '成本核对记录' })).toBeVisible()
        await expect.poll(reads).toEqual([month, month])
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
        await assertBusinessMainTableHasNoOperationColumn(page, { scenarioName: '月度成本 · 两张工单' })
        const remove = actionBar.getByRole('button', { name: '移出试算', exact: true })
        await expect(remove).toBeDisabled()
        await expect(actionBar.getByRole('button', { name: '用料核对', exact: true })).toBeDisabled()
        await expect(viewCost).toBeDisabled()
        await page.getByRole('row').filter({ hasText: 'MO-SIM-001' }).getByRole('radio').check()
        const secondOrder = page.getByRole('row').filter({ hasText: 'MO-SIM-002' })
        await secondOrder.locator('td').nth(3).click()
        await expect(secondOrder.getByRole('radio')).toBeChecked()
        await expect(actionBar).toContainText('MO-SIM-002')
        await expect(secondOrder.getByRole('button')).toHaveCount(1)
        await expect(secondOrder.getByRole('button', { name: '查看 MO-SIM-002 成本明细' })).toBeVisible()
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, 'monthly-cost-selection-4k.png') })
        await remove.click()
        const removal = page.getByRole('dialog').filter({ hasText: '移出 MO-SIM-002 的本月试算？' })
        await removal.getByRole('button', { name: '保留', exact: true }).click()
        await expect(removal).toBeHidden()
        await expect(secondOrder.getByRole('radio')).toBeChecked()
        await viewCost.click()
        await expect(b).toBeVisible()
        await b.getByRole('button', { name: '返回列表' }).click()
        await expect(b).not.toBeVisible()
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
        await page.goBack()
        await expect(page).toHaveURL(new RegExp(`${closePath}\\?month=${month}$`, 'u'))
        const costCheck = page.getByRole('row').filter({ hasText: '库存与成本检查' })
        await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
        await selectAndAct(page, '库存与成本检查', '查看月度成本')
        await page.getByRole('button', { name: '查看 MO-SIM-001 成本明细' }).click()
        await a.getByRole('textbox', { name: '期末在制', exact: true }).fill('420')
        await a.getByRole('textbox', { name: '直接人工', exact: true }).fill('120')
        await a.getByRole('button', { name: '应用试算' }).click()
        await page.goBack()
        await expect(page.getByRole('textbox', { name: '检查月份' })).toHaveValue(month)
        await expect(costCheck.getByText('试算就绪', { exact: true })).toBeVisible()
        await expect(page.getByText('外部办理', { exact: true })).toHaveCount(3)
        await assertNoHorizontalOverflow(page)
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, 'finance-month-end-check.png') })
        await selectAndAct(page, '应收应付核对', '查看收付款')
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
        await selectAndAct(page, '库存与成本检查', '查看月度成本')
        await expect(page.getByText('本月暂无试算工单。添加工单后录入费用和来源。', { exact: true })).toBeVisible()
        await page.goBack()
        await expect(monthInput).toHaveValue('2026-12')
        await expect.poll(() => reads().filter((period) => period === '2026-12').length).toBe(3)
        await page.goBack()
        const november = new RegExp(`${closePath}\\?month=${month}$`, 'u')
        await expect(page).toHaveURL(november)
        await expect(costCheck.getByText('试算就绪', { exact: true })).toBeVisible()
        await page.reload()
        await expect(page).toHaveURL(november)
        await expect(monthInput).toHaveValue(month)
        await expect(costCheck.getByText('待核', { exact: true })).toBeVisible()
        await selectAndAct(page, '库存与成本检查', '查看月度成本')
        await expect(page.getByText('本月暂无试算工单。添加工单后录入费用和来源。', { exact: true })).toBeVisible()
        expect(activity.filter(({ domain, method }) =>
          domain === RpcDomain.PRODUCTION_ORDER && method === RpcMethod.production_order.GET_PRODUCTION_ORDER
        )).toHaveLength(2)
        await expect.poll(reads).toEqual([
          month, month, month, month, month, month,
          '2026-12', '2026-12', '2026-12',
          month, month, month,
        ])
        await page.goBack()
        await expect(page).toHaveURL(november)
        await verifySavedMonthEnd(page, costCheck)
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
      beforeNavigate: (page) => scenarios[0].beforeNavigate(page),
      verify: async (page) => {
        await expect(page).toHaveURL(new RegExp(closePath, 'u'))
        await expect(page.getByRole('button', { name: /^刷新/u })).toHaveCount(0)
        await expect(page.getByRole('button', { name: '添加工单' })).toHaveCount(0)
        await page.getByRole('row').filter({ hasText: '库存与成本检查' }).getByRole('radio').check()
        await expect(page.getByRole('button', { name: '查看月度成本' })).toHaveCount(0)
        await expect(page.getByRole('link', { name: '查看月度成本' })).toHaveCount(0)
        await page.getByRole('row').filter({ hasText: '应收应付核对' }).getByRole('radio').check()
        await expect(page.getByRole('button', { name: '查看收付款' })).toHaveCount(0)
        await expect(page.getByRole('link', { name: '查看收付款' })).toHaveCount(0)
        await expect(page.getByRole('row').filter({ hasText: '库存与成本检查' })).toContainText('待核')
        expect(activityByPage.get(page).filter(({ method }) => method === reviewMethod)).toEqual([])
        expect(activityByPage.get(page).filter(({ method }) => method === RpcMethod.operational_fact.GET_FINANCE_MONTH_REVIEW)).toEqual([])
        await expect(page.locator('.ant-message-error')).toHaveCount(0)
      },
    },
  ]
  const monthActions = [...actions, 'field.finance_settlement.read', 'finance.reconciliation.confirm']
  scenarios.push({
    name: 'finance-month-review',
    path: `${closePath}?month=${month}`,
    auth: 'admin',
    adminProfile: { ...profile, permissions: monthActions },
    effectiveSession: { ...session, actions: monthActions },
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    beforeNavigate: async (page) => {
      const records = new Map()
      await page.route('**/rpc/operational_fact', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        const rpc = RpcMethod.operational_fact
        if (![rpc.GET_FINANCE_MONTH_REVIEW, rpc.SAVE_FINANCE_MONTH_REVIEW].includes(method)) return route.fallback()
        const key = params.period + params.item
        const review = records.get(key) || emptyMonthReview(params)
        review.lines = params.item === 'cash'
          ? [{ key: 'statement', kind: 'reference', title: '模拟银行对账单' }, {key:'pay1',kind:'payment',account:'模拟户',title:'收款单 1',amount:'10',currency:'CNY'}]
          : [{ key: 'party1', kind: 'balance', title: '模拟客户', amount: '100', currency: 'CNY' }]
        review.counts = params.item === 'cash' ? { RECEIPT: 2 } : { RECEIVABLE: 1, PAYABLE: 2 }
        if (method === rpc.SAVE_FINANCE_MONTH_REVIEW) {
          expect(params.expected_revision).toBe(review.revision)
          expect(params.basis).toBe(review.basis)
          expect(params.idempotency_key).toBeTruthy()
          review.revision++
          review.confirmed = params.action === 'approve'
          review.submitted = params.action === 'submit'
          review.can_approve = review.submitted
          const input = review.submitted ? params.input : review.history[0].evidence.input
          review.history.unshift({ revision: review.revision, confirmed: review.confirmed, note: params.note, actor: review.confirmed ? '模拟复核人' : '模拟经办人', saved_at: '2026-11-28T00:00:00Z', counts: review.counts, evidence: { action: params.action, lines: review.lines, input, problems: [] } })
          records.set(key, review)
        }
        await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ review }) } })
      })
    },
    verify: async (page) => {
      const cash = page.getByRole('row').filter({ hasText: '银行对账与出纳交接' })
      const dialog = page.getByRole('dialog')
      await expect(cash).toContainText('收款 2 笔')
      for (const [title, label, action, note, result] of [
        ['应收应付核对', '核对说明', '提交复核', '模拟往来单 01', '已复核'],
        ['银行对账与出纳交接', '对账与交接依据', '提交复核', '模拟交接单 02', '已交接'],
      ]) {
        await page.getByRole('button', { name: title, exact: true }).click()
        if (label === '核对说明') {
          await expect(dialog.getByRole('link', { name: '查看单笔核对' })).toHaveAttribute('href', /reconciliation\?workspace=records$/u)
          await expect(dialog.getByRole('link', { name: '查看期间对账' })).toHaveAttribute('href', /reconciliation\?month=2026-11&workspace=statement$/u)
        }
        const submit = dialog.getByRole('button', { name: action })
        await expect(submit).toBeDisabled()
        await dialog.getByRole('textbox', { name: label }).fill(note)
        await dialog.getByRole('textbox', { name: /凭据或回执编号/u }).fill('测试依据')
        if (label === '核对说明') {
          await dialog.getByRole('textbox', { name: /对方确认余额/u }).fill('100')
        } else {
          await dialog.getByRole('button', {name:'添加对账单'}).click()
          for (const [name,value] of [['账单编号','模拟月结单'],['账单账户','模拟户'],['账单币种','CNY'],['账单笔数','1'],['账单收入','10'],['账单支出','0']]){
            await dialog.getByRole('textbox',{name,exact:true}).fill(value)
          }
          await dialog.getByRole('button', { name: '添加流水' }).click()
          for (const [name, value] of [['流水日期 YYYY-MM-DD', '2026-11-05'], ['账户摘要', '模拟户'], ['币种', 'CNY'], ['流水号', '流水01'], ['带符号金额','10']]) {
            await dialog.getByRole('textbox', {name,exact:true}).fill(value)
          }
          const choice = dialog.getByRole('combobox', {name:'匹配收付款'})
          await choice.click()
          await choice.press('Enter')
        }
        await submit.click()
        await expect(dialog.getByText(note, {exact:false})).toBeVisible()
        await dialog.getByRole('textbox', {name:'复核意见或退回原因'}).fill('模拟复核无误')
        await dialog.getByRole('button', {name:'复核通过'}).click()
        await expect(dialog.getByRole('textbox', { name: '重新核对原因' })).toHaveValue('')
        await expect(dialog.getByText('模拟复核无误', { exact: false })).toBeVisible()
        await dialog.getByRole('button', { name: '返回检查清单' }).click()
        await expect(page.getByRole('row').filter({ hasText: title }).getByText(result, { exact: true })).toBeVisible()
      }
      await page.reload()
      await expect(cash.getByText('已交接', { exact: true })).toBeVisible()
      await cash.getByRole('button', { name: '银行对账与出纳交接' }).click()
      await dialog.getByRole('textbox', { name: '重新核对原因' }).fill('模拟补录')
      await dialog.getByRole('button', { name: '退回待核' }).click()
      await expect(dialog.getByRole('textbox', { name: '对账与交接依据' })).toHaveValue('')
      await expect(dialog.getByText('模拟补录', { exact: false })).toBeVisible()
      await dialog.getByRole('button',{name:'第 1 版 · 提交复核'}).click()
      await expect(dialog.getByText('模拟交接单 02', { exact: false })).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await dialog.getByRole('button', { name: '返回检查清单' }).click()
      await expect(cash.getByText('待核', { exact: true })).toBeVisible()
      await page.route('**/rpc/operational_fact', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        if (method !== RpcMethod.operational_fact.GET_FINANCE_MONTH_REVIEW || params.item !== 'settlement') return route.fallback()
        const old = { actor:'原经办', confirmed:false, note:'旧版说明', counts:{}, revision:1, saved_at:'2026-11-03T00:00:00Z', evidence:null }
        const lines = [{key:'A',kind:'difference',title:'仅新版差异'}]
        const review = {...emptyMonthReview(params), revision:2,lines,history:[{...old,note:'新版说明',revision:2,evidence:{action:'draft',input:{},lines,problems:['仅新版差异']}},old]}
        return route.fulfill({json:{jsonrpc:'2.0',id,result:styleRpcResult({review})}})
      })
      await page.reload()
      await page.getByRole('button',{name:'应收应付核对',exact:true}).click()
      await dialog.getByRole('button',{name:'第 1 版 · 历史记录'}).click()
      await expect(dialog.getByText(/此历史版本未保存逐项依据/u)).toBeVisible()
      await expect(dialog.getByText('仅新版差异',{exact:true})).toHaveCount(0)
      await dialog.getByRole('button',{name:'返回检查清单'}).click()
      let incomplete = true
      await page.route('**/rpc/operational_fact', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        if (method !== RpcMethod.operational_fact.GET_FINANCE_MONTH_REVIEW || params.item !== 'cash') return route.fallback()
        if (incomplete) {
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ review: null }) } })
        }
        const review = { ...emptyMonthReview(params), counts: { pending_payment: 1 }, can_confirm: false }
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ review }) } })
      })
      await expect(page.getByRole('button', { name: /^刷新/u })).toHaveCount(1)
      const refresh = page.locator('.erp-page-actions').getByRole('button', { name: '刷新当前页', exact: true })
      await expect(refresh).toBeInViewport()
      await refresh.click()
      await expect(cash).toContainText('读取失败')
      await expect(refresh).toBeEnabled()
      await expect(page.getByText('当前页面数据已刷新', { exact: true })).toHaveCount(0)
      incomplete = false
      await refresh.click()
      await expect(page.getByText('当前页面数据已刷新', { exact: true })).toBeVisible()
      await expect(page.getByRole('textbox', { name: '检查月份' })).toHaveValue(month)
      await expect(cash).toContainText('未入账收付款 1 笔')
      await cash.getByRole('button', { name: '银行对账与出纳交接' }).click()
      await expect(dialog.getByRole('button', { name: '提交复核' })).toBeDisabled()
      const bounds = await dialog.evaluate((node) => ({
        overflow: node.scrollWidth - node.clientWidth,
        visible: getComputedStyle(node).visibility,
      }))
      expect(bounds.overflow).toBeLessThanOrEqual(1)
      expect(bounds.visible).toBe('visible')
      await dialog.getByRole('button', { name: '返回检查清单' }).click()
    },
  })
  const materialScenario = {
    ...scenarios[0],
    name: 'month-material-review',
    path: `${costPath}?month=${month}`,
    effectiveSession: { ...session, pages: [...pages, 'material-bom', 'production-progress', 'production-exceptions', 'global-dashboard', 'task-board', 'inventory', 'sales-orders', 'accessories-purchase', 'quality-inspections'], actions: [...actions, 'bom.read', 'production.fact.read', 'warehouse.inventory.read', 'sales_order.read', 'purchase.order.read', 'quality.inspection.read'] },
    adminProfile: { ...profile, permissions: [...actions, 'bom.read', 'production.fact.read', 'warehouse.inventory.read', 'sales_order.read', 'purchase.order.read', 'quality.inspection.read'] },
    beforeNavigate: async (page) => {
      await scenarios[0].beforeNavigate(page)
      await page.route('**/rpc/production_order', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        if (method !== 'get_production_order' || !params.include_material_review) return route.fallback()
        const order = sourceOrders.find((item) => item.id === params.production_order_id)
        const data = reviewSample(order)
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
      })
      await page.route('**/rpc/bom', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        const current = { id: 22, product_id: 902, version: 'V3', status: 'ACTIVE' }
        const data = method === 'list_bom_versions' ? { bom_versions: [current], total: 1, offset: params.offset, limit: params.limit } : { bom_version: { ...current, ...(params.id === 21 ? { id: 21, version: 'V2', status: 'ARCHIVED' } : {}), items: [{ id: 1, bom_header_id: params.id, position: '身体', quantity: params.id === 21 ? '0.5' : '0.6', loss_rate: '0.05', material_id: 21, unit_id: 1 }, { id: 2, bom_header_id: params.id, position: '填充', quantity: '0.2', loss_rate: '0', material_id: 22, unit_id: 2 }] } }
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
      })
    },
    verify: async (page) => {
      const first = await addCost(page, sourceOrders[0], '部分完工', [0, 1000, 200, 200, 120, 80, 420, 1100])
      await first.getByRole('button', { name: '应用试算' }).click()
      const second = await addCost(page, sourceOrders[1], '已完工', [0, 600, 100, 150, 100, 50, 0, 800])
      await second.getByRole('button', { name: '应用试算' }).click()
      const search = page.getByRole('textbox', { name: '搜索工单或产品' })
      await search.fill('MO-SIM')
      await search.press('Enter')
      const open = (i) => selectAndAct(page, sourceOrders[i].order_no, '用料核对')
      await open(1)
      const review = page.locator('.monthly-cost-review-page:visible')
      await expect(review.getByText('+1.5', { exact: true })).toBeVisible()
      await assertReviewLayout(page, review)
      await expect(review.locator('table:visible')).toHaveCount(1)
      await assertNoHorizontalOverflow(page)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'monthly-material-review.png') })
      await chooseMaterialMode(review, '逐料复核')
      await review.getByRole('button', { name: '领退料凭证', exact: true }).click()
      await expect(review.getByText('TL-702', { exact: true })).toBeVisible()
      await assertReviewLayout(page, review)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'material-split-4k.png') })
      const divider = review.getByRole('slider', { name: '调整用料依据宽度' })
      const original = await divider.getAttribute('aria-valuenow')
      await divider.press('ArrowLeft')
      await expect(divider).not.toHaveAttribute('aria-valuenow', original)
      await divider.dblclick()
      await expect(divider).toHaveAttribute('aria-valuenow', original)
      await page.setViewportSize({ width: 940, height: 760 })
      await expect(review.locator('table:visible')).toHaveCount(1)
      await expect(review.getByRole('combobox', { name: '选择核对材料' })).toBeVisible()
      await expect(review.getByText('TL-702', { exact: true })).toBeVisible()
      await assertReviewLayout(page, review)
      await assertNoHorizontalOverflow(page)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'material-narrow.png') })
      await page.setViewportSize({ width: 1920, height: 1080 })
      await expect(review.locator('table:visible')).toHaveCount(2)
      await review.getByRole('checkbox').check()
      await expect(review.getByText('吊牌 · 第 1 行')).toHaveCount(0)
      await review.getByRole('button', { name: '核对说明', exact: true }).press('Enter')
      await expect(review.getByRole('textbox', { name: '核对说明' })).toBeFocused()
      await review.getByRole('button', { name: '保存核对说明' }).click()
      await expect(review.getByRole('alert')).toContainText('请填写')
      const explanation = review.getByRole('textbox', { name: '核对说明' })
      await explanation.fill('复核裁床余料')
      const switchOrder = review.getByRole('combobox', { name: '切换核对工单' })
      await chooseSelectOption(switchOrder, { label: 'MO-SIM-001' })
      await expect(review).toHaveAccessibleName('工单核对 · MO-SIM-001')
      await chooseMaterialMode(review, '逐料复核')
      await review.getByRole('button', { name: '核对说明', exact: true }).click()
      await expect(explanation).toHaveValue('')
      await chooseSelectOption(switchOrder, { label: 'MO-SIM-002' })
      await chooseMaterialMode(review, '逐料复核')
      await review.getByRole('button', { name: '核对说明', exact: true }).click()
      await expect(explanation).toHaveValue('复核裁床余料')
      await review.getByRole('button', { name: '保存核对说明' }).click()
      await expect(review.getByText(/已加入本次试算/u)).toBeVisible()
      await waitForFiniteAnimations(page)
      await chooseMaterialMode(review, 'BOM 变更')
      await expect(review.getByText('当前版 V3')).toBeVisible()
      for (const name of ['冻结单耗', '冻结损耗率', '当前单耗', '当前损耗率']) {
        await expect(review.getByRole('columnheader', { name, exact: true })).toBeVisible()
      }
      await review.getByRole('button', { name: 'PP 棉 · 第 1 行' }).click()
      await expect(review.getByText('填充', { exact: true })).toBeVisible()
      await expect(review.getByRole('columnheader', { name: '当前单耗' })).toBeVisible()
      await review.getByRole('button', { name: '成本试算', exact: true }).click()
      const trial = page.getByRole('dialog', { name: /成本试算 · MO-SIM-002/u })
      await expect(trial.getByText('SIM-702-3')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(trial).toBeHidden()
      const back = review.getByRole('button', { name: '返回工单列表' })
      await back.click()
      await expect(page.getByRole('button', { name: '用料核对', exact: true })).toBeFocused()
      await expect(search).toHaveValue('MO-SIM')
      await expect(page.getByRole('row').filter({ hasText: 'MO-SIM-002' }).getByRole('radio')).toBeChecked()
      await open(0)
      await chooseMaterialMode(review, '逐料复核')
      await expect(review.getByText('待核 3')).toBeVisible()
      await expect(review.getByText('TL-702')).toHaveCount(0)
      await review.getByRole('button', { name: '核对说明', exact: true }).click()
      await expect(review.getByRole('textbox', { name: '核对说明' })).toHaveValue('')
      await back.click()
      await open(1)
      await chooseMaterialMode(review, '逐料复核')
      await review.getByRole('button', { name: '核对说明', exact: true }).click()
      await expect(review.getByRole('textbox', { name: '核对说明' })).toHaveValue('复核裁床余料')
      await review.getByRole('button', { name: '返回工单列表' }).click()
      await expect(review).toHaveCount(0)
      await selectAndAct(page, 'MO-SIM-001', '移出试算')
      await page.getByRole('dialog').filter({ hasText: '移出 MO-SIM-001' }).getByRole('button', { name: '移出', exact: true }).click()
      await expect(page.getByRole('row').filter({ hasText: 'MO-SIM-001' })).toHaveCount(0)
      await expect(page.getByRole('row').filter({ hasText: 'MO-SIM-002' })).toBeVisible()
      await expect(page.getByRole('button', { name: '移出试算', exact: true })).toBeDisabled()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await waitForFiniteAnimations(page)
      const accountingMonth = page.getByRole('textbox', { name: '核算月份' })
      await accountingMonth.click()
      await page.getByTitle('2026-12', { exact: true }).click()
      await expect(page.getByRole('dialog').filter({ hasText: '放弃未保存的核对内容？' })).toHaveCount(1)
      await page.getByRole('button', { name: '放弃修改' }).click()
      await expect(accountingMonth).toHaveValue('2026-12')
      await accountingMonth.click()
      await page.getByTitle(month, { exact: true }).click()
      await open(1)
      await chooseMaterialMode(review, '逐料复核')
      await review.getByRole('button', { name: '核对说明', exact: true }).click()
      await expect(explanation).toHaveValue('')
      await back.click()
      expect(activityByPage.get(page).filter(({ method }) => !/^(get|list|count)_/u.test(method))).toEqual([])
      expect(activityByPage.get(page).filter(({ method }) => method === reviewMethod)).toEqual([])
      await expect(page.getByRole('button', { name: '成本核对记录' })).toHaveCount(0)
    }
  }
  return [...scenarios, materialScenario, costReviewScenario(materialScenario, outputDir, assertNoHorizontalOverflow)]
}

function reviewSample(order) {
  const item = { id: order.id + 100, production_order_id: order.id, line_no: 1, product_id: order.id + 200, unit_id: 1, unit_name_snapshot: '只', planned_quantity: '100', product_name_snapshot: order.product, route_code: PRODUCTION_WIP_ROUTE_CODE, customer_inspection_required: false, bom_header_id: 21, bom_version_snapshot: 'V2' }
  const completed = order.status === 'CLOSED'
  const lines = [['短毛绒', '米', '0.5', '0.05', '52.5', '2.5', '55', '55', '0', '1', '54', '1.5'], ['PP 棉', '千克', '0.2', '0', '20', '0', '20', '19', '1', '0', '19', '-1'], ['吊牌', '张', '1', '0', '100', '0', '100', '100', '0', '0', '100', '0']]
  const requirements = lines.map(([name, unit, q, loss, planned, approved, limit, issued, remaining], i) => ({
    id: i + 1,
production_order_id: order.id,
production_order_item_id: item.id,
bom_header_id: 21,
bom_item_id: i + 1,
material_id: 21 + i,
unit_id: 1 + i,
material_code_snapshot: `ML-00${i + 1}`,
material_name_snapshot: name,
unit_name_snapshot: unit,
    planned_quantity: planned,
unit_quantity_snapshot: q,
loss_rate_snapshot: loss,
approved_over_issue_quantity: approved,
effective_limit_quantity: limit,
issued_quantity: issued,
remaining_quantity: remaining
  }))
  const review = lines.map((line, i) => ({ requirement_id: i + 1, returned_quantity: completed ? line[9] : '0', net_quantity: completed ? line[10] : line[7], difference: completed ? line[11] : null, entries: completed && i === 0 ? [{ fact_no: 'LL-702', fact_type: 'MATERIAL_ISSUE', quantity: '55', occurred_at: releasedAt }, { fact_no: 'TL-702', fact_type: 'MATERIAL_RETURN', quantity: '1', occurred_at: releasedAt + 86400 }] : [] }))
  return { production_order: order, production_order_items: [item], production_material_requirements: requirements, material_requirements_state: 'READY', material_review: review }
}

function costReviewScenario(material, outputDir, assertNoHorizontalOverflow) {
  const actions = [...new Set([...material.effectiveSession.actions, ...reviewPermissions, 'finance.cost.confirm', 'material.read'])]
  return {
    ...material,
    name: 'production-cost-history',
    effectiveSession: { ...material.effectiveSession, actions },
    adminProfile: { ...material.adminProfile, permissions: actions },
    beforeNavigate: async (page) => {
      await material.beforeNavigate(page)
      let saved = null
      const revisions = []
      let automaticContinuation = true
      let originalSave
      let continuationAttempts = 0
      await page.route('**/rpc/production_order', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        const reply = (data) => route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        if (method === 'get_production_bom_impact') {
          const part = { material: '短毛绒 · ML-001', unit: '米', material_id: 21, unit_id: 1, position: '身体', operation: '裁剪', loss_rate: '0.05' }
          return reply({ from_version: 'V2', planned_quantity: '100', from_hair: '顺毛', to_hair: '逆毛',
to_version: 'V3',
note: '调整裁片',
orders: [{ order_no: 'MO-SIM-002', line_no: 1, bom_header_id: 21, quantity: '100', changes: ['短毛绒（米）+10.5'] }],
lines: [
            { ...part, bom_header_id: 21, required: '52.5', quantity: '0.5' },
            { ...part, bom_header_id: 22, required: '63', quantity: '0.6' },
          ] })
        }
        // 原月补录 3 米按 5 元计入第二个月，随后冲销。历史快照不随预览改变。
        const priorKey = '2026-10/old'
        const original = {
          period: month,
          order_no: 'MO-SIM-001',
          production_order_id: 701,
          revision: 2,
          cursor: 99,
          basis: 'b'.repeat(64),
          actor: '成本会计',
          saved_at: releasedAt + 90000,
          input: {
            materials: { [priorKey]: { price: '5', price_source: '原月凭证' } },
            labor: '0',
            overhead: '0',
            closing: '15',
            closing_source: '原盘点',
            plan: '',
            notes: { '801:88:1': '核对原裁片' },
          },
          note_labels: { '801:88:1': '第 1 行 · 旧裁片' },
          rows: [{
            key: priorKey,
            name: '旧裁片',
            line: 1,
            lot: 'LOT-080',
            unit: '米',
            channel: '本厂',
            prior_period: '2026-10',
            documents: ['ISS-01'],
            issued: '3',
            returned: '0',
            used: '3',
            price: '5',
            amount: '15',
          }],
          products: [],
          contracts: [],
          problems: [],
          material: '15',
          opening: '0',
          outsourced: '0',
          total: '15',
          finished: '0',
        }
        if (params.production_order_id === 701 && ['get_production_cost_basis', 'save_production_cost_review'].includes(method)) {
          const restoring = Boolean(params.input.materials?.[priorKey])
          expect(params.input.notes).toEqual(restoring ? original.input.notes : {})
          const saving = method === 'save_production_cost_review'
          if (saving) {
            expect(params.expected_revision).toBe(2)
            expect(params.input.materials).toEqual({})
            expect(params.input.closing).toBe('0')
          }
          return reply({ reviews: [{
            ...original,
            revision: saving ? 3 : 2,
            actor: saving ? '成本会计' : '',
            saved_at: saving ? releasedAt + 99000 : 0,
            rows: [],
            products: [{ line: 1, product_id: 10, product: '坐姿熊', planned_quantity: '10', quantity: '0' }],
            input: { ...params.input, materials: {}, notes: {} },
            total: '0',
            material: '0',
            removed_materials: restoring ? ['旧裁片 · LOT-080', '第 1 行 · 旧裁片核对说明'] : [],
            problems: restoring ? ['期末在制不能超过归集金额'] : [],
          }] })
        }
        if (method === reviewMethod) {
          expect(params.period).toBe(month)
          if (!saved) return reply({ reviews: [] })
          const older = (cursor) => {
            if (cursor === 99) return original
            if (cursor === 98 || cursor === 97) return revisions[cursor - 97]
            return {
              ...saved,
              cursor,
              revision: 1,
              order_no: `MO-HISTORY-${cursor}`,
              production_order_id: 900 + cursor,
              estimated: cursor === 76,
              ...(cursor === 75 ? { problems: ['待核单价'], finished: null, total: null, variance: null } : {}),
            }
          }
          if (!params.before) return reply({ reviews: [saved, ...Array.from({ length: 24 }, (_, i) => older(99 - i))] })
          expect(params.before).toBe(76)
          // 重载主表先完整取得两页。只有随后主动查历史才注入续页错误。
          if (automaticContinuation) {
            automaticContinuation = false
            return reply({ reviews: [older(76), older(75)] })
          }
          if (++continuationAttempts <= 2) {
            return route.fulfill({ json: { id, jsonrpc: '2.0', result: { code: RpcErrorCode.INTERNAL, message: '模拟续页失败' } } })
          }
          if (continuationAttempts === 3) {
            // 结构完整但整页重复，不能把当前游标当成翻页成功。
            return reply({ reviews: [saved, ...Array.from({ length: 24 }, (_, i) => older(99 - i))] })
          }
          // 返回一行交叠数据，已读版本不能因此重复出现。
          return reply({ reviews: [older(76), older(75)] })
        }
        if (method === 'save_production_cost_review') {
          expect(params.expected_revision).toBe(saved?.revision || 0)
          expect(params.input.materials.cloth.remaining).toBe('4')
          expect(params.input.labor).toBe('145')
          expect(params.idempotency_key).toBeTruthy()
          if (!originalSave) {
            originalSave = params
            return route.fulfill({ json: { id, jsonrpc: '2.0', result: { code: RpcErrorCode.INTERNAL, message: '模拟结果未明' } } })
          }
          if (!saved) expect(params).toEqual(originalSave)
          else {
            expect(params.idempotency_key).not.toBe(originalSave.idempotency_key)
            expect(Object.values(params.input.notes)).toEqual(saved.revision === 1 ? ['核对余料四米'] : [''])
            originalSave = params
          }
          saved = { ...sample(params), revision: params.expected_revision + 1, saved_at: releasedAt + 90000, actor: '成本会计', cursor: [97, 98, 100][params.expected_revision] }
          revisions.push(saved)
          return reply({ reviews: [saved] })
        }
        if (method === 'get_production_cost_basis') {
          const current = sample(params)
          if (saved?.revision === 3) {
            current.input.materials.cloth.price = '10'
            current.input.materials.cloth.price_source = '成本会计核价凭证'
            current.rows[0].price_source = '成本会计核价凭证'
            current.rows.push({
              key: '2026-10/thread',
              line: 1,
              channel: '本厂',
              name: '缝线',
              lot: 'LOT-082',
              unit: '米',
              prior_period: '2026-10',
              documents: ['ISS-02', 'RET-02'],
              opening: '0',
              issued: '0',
              returned: '-2',
              used: '2',
              price: '10',
              amount: '20',
              price_source: 'RK-082 · CNY 采购正式补价',
            })
            Object.assign(current, { material: '520', total: '865', finished: '865', variance: '65' })
            Object.assign(current.products[0], { cost: '865', unit_cost: '8.65', margin: '335' })
          }
          return reply({ reviews: [current] })
        }
        return route.fallback()
      })
      function sample(params) {
        const ready = params.input.materials?.cloth?.remaining === '4'
        // 此样例整单完工且全部发货。每次可以结算的请求都必须对应这组输入。
        if (ready) expect(params.input).toMatchObject({ labor: '145', overhead: '50', closing: '0', plan: '800' })
        return {
          period: month,
          order_no: 'MO-SIM-002',
          production_order_id: 702,
          basis: 'a'.repeat(64),
          input: params.input,
          note_labels: { '802:21:1': '第 1 行 · 短毛绒' },
          revision: saved?.revision || 0,
          saved_at: 0,
          rows: [{ key: 'cloth', line: 1, channel: '本厂', name: '短毛绒', lot: 'LOT-081', unit: '米', opening: '0', issued: '55', returned: '1', used: ready ? '50' : null, price: '10', price_source: 'RK-081 · CNY 入库原价', amount: ready ? '500' : null }],
          products: [{ line: 1, product: '兔子挂件', sku: '30 cm', sale: 'SO-2208', product_id: 81, month_quantity: '100', direct: '500', quantity: '100', shipped: '100', shipped_cost: ready ? '845' : null, revenue: '1200', cost: ready ? '845' : null, unit_cost: ready ? '8.45' : null, margin: ready ? '355' : null }],
          contracts: ['WX-026 · 150 元'],
          problems: ready ? [] : ['短毛绒待核余料或单价'],
          material: ready ? '500' : null,
          opening: '0',
          prior_finished: '0',
          outsourced: '150',
          total: ready ? '845' : null,
          finished: ready ? '845' : null,
          variance: ready ? '45' : null,
        }
      }
    },
    verify: async (page) => {
      const tools = page.getByRole('group', { name: '列表工具', exact: true })
      await expect(tools.getByRole('button', { name: '成本核对记录' })).toBeVisible()
      await expect(tools.getByRole('link')).toHaveCount(0)
      await expect(tools.getByRole('button', { name: '毛利汇总' })).toBeVisible()
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'monthly-cost-toolbar.png') })
      await tools.getByRole('button', { name: '成本核对记录' }).click()
      const emptyHistory = page.getByRole('dialog', { name: `${month} 成本核对记录` })
      await expect(emptyHistory.getByText('本月暂无已保存核对。')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(emptyHistory).toBeHidden()
      const dialog = await addCost(page, sourceOrders[1], '已完工', [0, 600, 100, 150, 100, 50, 0, 800])
      await dialog.getByRole('button', { name: '应用试算' }).click()
      await selectAndAct(page, 'MO-SIM-002', '用料核对')
      const panel = page.locator('.monthly-cost-review-page:visible')
      await expect(panel.locator('table:visible')).toHaveCount(1)
      await chooseMaterialMode(panel, '整单改版')
      await expect(panel.getByText('+10.5', { exact: true })).toBeVisible()
      for (const name of ['原单耗', '原损耗率', '原加工方式', '新单耗', '新损耗率', '新加工方式']) {
        await expect(panel.getByRole('columnheader', { name, exact: true })).toBeVisible()
      }
      await panel.getByRole('button', { name: /引用工单/u }).click()
      await expect(panel.getByText('引用版本', { exact: true })).toBeVisible()
      await expect(panel.getByText('短毛绒（米）+10.5', { exact: true })).toBeVisible()
      await assertReviewLayout(page, panel)
      await panel.getByRole('button', { name: '返回材料变化' }).click()
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'version-impact.png') })
      await panel.getByRole('tab', { name: '实耗计价' }).click()
      const remaining = panel.getByRole('textbox', { name: '短毛绒 月末余料' })
      const roundTrip = async () => {
        await panel.getByRole('tab', { name: '用料核对' }).click()
        await panel.getByRole('tab', { name: '实耗计价' }).click()
        await expect(remaining).toHaveValue('4')
      }
      await panel.getByRole('button', { name: '成本试算', exact: true }).click()
      await page.getByRole('dialog', { name: /成本试算 · MO-SIM-002/u }).getByRole('button', { name: '调整试算' }).click()
      const edit = page.getByRole('dialog', { name: /成本明细 · MO-SIM-002/u })
      await edit.getByRole('textbox', { name: '直接人工', exact: true }).fill('145')
      const previewLabor = []
      const capturePreview = (request) => {
        if (!request.url().endsWith('/rpc/production_order')) return
        const body = request.postDataJSON()
        if (body?.method === 'get_production_cost_basis') previewLabor.push(body.params.input.labor)
      }
      page.on('request', capturePreview)
      await edit.getByRole('button', { name: '应用试算' }).click()
      await remaining.fill('4')
      await assertReviewLayout(page, panel)
      await waitForFiniteAnimations(page)
      await expect(panel.getByText('已修改，待试算')).toBeVisible()
      await expect(panel.getByText(/待重算|修改后请重新试算|用料按整单累计|本月完工|计划差额/u)).toHaveCount(0)
      await expect(panel.getByRole('button', { name: '刷新用料' })).toHaveCount(0)
      await expect(panel.getByText('已修改，待试算')).toHaveCount(1)
      await measureCostLayout(panel, 'actual')
      await page.screenshot({ path: path.join(outputDir, 'cost-actual-4k.png') })
      await page.setViewportSize({ width: 940, height: 760 })
      await measureCostLayout(panel, 'narrow')
      await assertNoHorizontalOverflow(page)
      await expect(remaining).toHaveValue('4')
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'cost-narrow.png') })
      await page.setViewportSize({ width: 1920, height: 1080 })
      expect(previewLabor).toEqual(['145'])
      await page.getByRole('textbox', { name: '核算月份' }).click()
      await page.getByTitle('2026-12', { exact: true }).click()
      await page.getByRole('button', { name: '继续编辑' }).click()
      await expect(remaining).toHaveValue('4')
      await roundTrip()
      await expect(panel.getByRole('button', { name: '保存待核记录', exact: true })).toBeDisabled()
      await panel.getByRole('button', { name: '重新试算' }).click()
      await panel.getByRole('tab', { name: '费用与在制' }).click()
      await expect(panel.getByRole('textbox', { name: '直接人工', exact: true })).toHaveValue('145')
      await assertReviewLayout(page, panel)
      await waitForFiniteAnimations(page)
      await measureCostLayout(panel, 'expenses')
      await page.screenshot({ path: path.join(outputDir, 'cost-expenses-4k.png') })
      await panel.getByRole('tab', { name: '订单毛利' }).click()
      await expect(panel.getByText('355', { exact: true })).toBeVisible()
      await expect(panel.getByText('8.45', { exact: true })).toBeVisible()
      await assertReviewLayout(page, panel)
      await waitForFiniteAnimations(page)
      await measureCostLayout(panel, 'margin')
      await page.screenshot({ path: path.join(outputDir, 'cost-margin-4k.png') })
      await expect(panel.getByText('本月完工 845 元', { exact: true })).toBeVisible()
      await expect(panel).toContainText('计划差额 45')
      await roundTrip()
      await expect(panel.getByText('尚未保存', { exact: true })).toBeVisible()
      await expect(panel.getByText('已核对', { exact: true })).toHaveCount(0)
      await expect(panel.getByText('试算结果', { exact: true })).toBeVisible()
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'cost-preview.png') })
      await panel.getByRole('button', { name: '保存成本核对' }).click()
      const retry = panel.getByRole('button', { name: '重试原保存' })
      await expect(retry).toBeVisible()
      await roundTrip()
      await expect(remaining).toBeDisabled()
      const back = panel.getByRole('button', { name: '返回工单列表' })
      await back.click()
      await expect(page.getByRole('button', { name: '移出试算', exact: true })).toBeDisabled()
      await expect(page.getByRole('button', { name: '查看成本明细', exact: true })).toBeDisabled()
      await page.getByRole('button', { name: '用料核对', exact: true }).click()
      await panel.getByRole('tab', { name: '实耗计价' }).click()
      await expect(remaining).toHaveValue('4')
      await expect(retry).toBeVisible()
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'cost-pending.png') })
      await retry.click()
      await expect(panel.getByText(/已保存第 1 版/u)).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'production-cost.png') })
      await panel.getByRole('button', { name: '重新试算' }).click()
      await expect(panel.getByText('试算结果', { exact: true })).toBeVisible()
      await checkBasis(page, panel, async (basis) => {
        await expect(basis.getByText(/上次保存 · 第 1 版 · 成本会计/u)).toBeVisible()
        await expect(basis.getByText(/实耗 = 上月余料/u)).toBeVisible()
      })
      await expect(panel.getByText(/已保存第 1 版/u)).toHaveCount(0)
      await panel.getByRole('tab', { name: '用料核对' }).click()
      await chooseMaterialMode(panel, '逐料复核')
      await panel.getByRole('button', { name: '核对说明', exact: true }).click()
      const note = panel.getByRole('textbox', { name: '核对说明' })
      await note.fill('核对余料四米')
      await page.getByRole('textbox', { name: '核算月份' }).click()
      await page.getByTitle('2026-12', { exact: true }).click()
      await page.getByRole('button', { name: '继续编辑' }).click()
      await expect(note).toHaveValue('核对余料四米')
      await panel.getByRole('button', { name: '保存核对说明' }).click()
      await panel.getByRole('tab', { name: '实耗计价' }).click()
      await expect(panel.getByRole('button', { name: '保存成本核对' })).toBeEnabled()
      await expect(panel.getByText('已核对', { exact: true })).toHaveCount(0)
      await checkBasis(page, panel, async (basis) => {
        await expect(basis.getByText(/第 1 行 · 短毛绒 · 核对说明 · 核对余料四米/u)).toBeVisible()
        await expect(basis.getByText(/上次保存 · 第 1 版/u)).toBeVisible()
        await waitForFiniteAnimations(page)
        await page.screenshot({ path: path.join(outputDir, 'cost-note-unsaved.png') })
      })
      await panel.getByRole('button', { name: '保存成本核对' }).click()
      await expect(panel.getByText(/已保存第 2 版/u)).toBeVisible()
      await expect(panel.getByText('已核对', { exact: true })).toBeVisible()
      await panel.getByRole('tab', { name: '用料核对' }).click()
      await panel.getByRole('button', { name: '核对说明', exact: true }).click()
      await panel.getByRole('button', { name: '清空说明' }).click()
      await panel.getByRole('tab', { name: '实耗计价' }).click()
      await checkBasis(page, panel, async (basis) => {
        await expect(basis.getByText(/核对说明 · 核对余料四米/u)).toHaveCount(0)
      })
      await panel.getByRole('button', { name: '保存成本核对' }).click()
      await expect(panel.getByText(/已保存第 3 版/u)).toBeVisible()
      await checkBasis(page, panel, async (basis) => {
        await expect(basis.getByText(/核对说明 · 核对余料四米/u)).toHaveCount(0)
      })
      page.off('request', capturePreview)
      expect(previewLabor.length).toBeGreaterThanOrEqual(2)
      expect([...new Set(previewLabor)]).toEqual(['145'])
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'cost-note-cleared.png') })
      const cursors = []
      const trackHistory = (request) => {
        if (!request.url().endsWith('/rpc/production_order')) return
        const body = request.postDataJSON()
        if (body?.method === reviewMethod) cursors.push(body.params.before ?? null)
      }
      page.on('request', trackHistory)
      await page.reload()
      const mainRows = page.locator('tbody tr[data-row-key]')
      await expect(mainRows).toHaveCount(24)
      expect(cursors).toEqual([null, 76])
      cursors.length = 0
      const latest = mainRows.filter({ hasText: 'MO-SIM-002' })
      await expect(latest).toHaveCount(1)
      await expect(latest).toContainText('核对已保存第 3 版')
      await expect(latest.getByText('已核对', { exact: true })).toBeVisible()
      await expect(latest.getByText('845.00', { exact: true })).toHaveCount(2)
      await expect(latest.getByText('45.00', { exact: true })).toBeVisible()
      await expect(mainRows.filter({ hasText: 'MO-HISTORY-76' })).toContainText('含暂估')
      await expect(mainRows.filter({ hasText: 'MO-HISTORY-75' })).toContainText('待核')
      const search = page.getByRole('textbox', { name: '搜索工单或产品' })
      await search.fill('MO-SIM-001')
      await search.press('Enter')
      await expect(mainRows).toHaveCount(1)
      await page.getByRole('button', { name: '成本核对记录' }).click()
      const history = page.getByRole('dialog', { name: /成本核对记录/u })
      const next = history.getByRole('button', { name: '重试加载下一页' })
      const versions = history.locator('tbody tr[data-row-key]')
      const snapshot = history.getByRole('button', { name: '查看快照', exact: true })
      await expect(snapshot).toBeDisabled()
      await expect(history.getByRole('columnheader', { name: '查阅' })).toHaveCount(0)
      await history.getByRole('button', { name: '继续查看历史' }).click()
      for (let attempt = 1; attempt <= 3; attempt++) {
        await expect(next).toBeEnabled()
        await expect(versions).toHaveCount(25)
        expect(cursors).toEqual([null, ...Array(attempt).fill(76)])
        await next.click()
      }
      await expect(versions).toHaveCount(26)
      await assertBusinessMainTableHasNoOperationColumn(page, { scenarioName: '月度成本 · 成本核对记录' })
      await expect(history.getByText('MO-HISTORY-76', { exact: true })).toHaveCount(1)
      await expect(history.getByText('MO-HISTORY-75', { exact: true })).toBeVisible()
      await expect(next).toHaveCount(0)
      page.off('request', trackHistory)
      expect(cursors).toEqual([null, 76, 76, 76, 76])
      const versionsOfOrder = versions.filter({ hasText: 'MO-SIM-002' })
      await expect(versionsOfOrder).toHaveCount(3)
      await versionsOfOrder.first().getByRole('radio').check()
      await expect(history.locator('.erp-business-selection-action-bar')).toContainText('MO-SIM-002 · 第 3 版')
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'monthly-cost-history-selection.png') })
      await snapshot.click()
      await history.getByRole('tab', { name: '订单毛利' }).click()
      await expect(history.locator('table:visible')).toHaveCount(1)
      await expect(history.getByText('355', { exact: true })).toBeVisible()
      await expect(history.getByText(/成本会计/u)).toBeVisible()
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'cost-history.png') })
      await history.getByRole('button', { name: /带回最新版本/u }).click()
      await expect(panel).toHaveAccessibleName('工单核对 · MO-SIM-002')
      await panel.getByRole('tab', { name: '实耗计价' }).click()
      await expect(panel.getByText(/前期调整 · 2026-10 · ISS-02、RET-02/u)).toBeVisible()
      await expect(panel.getByText(/CNY 采购正式补价/u)).toBeVisible()
      for (const label of ['月末余料', '报废', '返工']) {
        await expect(panel.getByRole('textbox', { name: `缝线 ${label}` })).toHaveCount(0)
        await expect(panel.getByRole('textbox', { name: `短毛绒 ${label}` })).toBeEnabled()
      }
      const manual = panel.getByRole('textbox', { name: '短毛绒 单价', exact: true })
      await expect(manual).toHaveValue('10')
      await manual.clear()
      await roundTrip()
      await expect(manual).toHaveValue('')
      await manual.fill('11')
      await expect(manual).toHaveValue('11')
      await back.click()
      await expect(page.getByText('核对已保存第 3 版', { exact: true })).toBeVisible()
      await expect(search).toHaveValue('')
      await search.fill('MO-SIM-001')
      await search.press('Enter')
      await expect(mainRows).toHaveCount(1)
      await expect(mainRows).toContainText('MO-SIM-001')
      await expect(mainRows.getByText('15.00', { exact: true })).toHaveCount(2)
      await page.getByRole('button', { name: '成本核对记录' }).click()
      await history.getByRole('row').filter({ hasText: 'MO-SIM-001' }).getByRole('radio').check()
      await snapshot.click()
      await expect(history.getByText(/前期调整 · 2026-10 · ISS-01/u)).toBeVisible()
      await history.getByRole('button', { name: '核算依据' }).click()
      const basis = page.getByRole('dialog', { name: /核算依据 · MO-SIM-001/u })
      await expect(basis.getByText(/第 1 行 · 旧裁片 · 核对说明 · 核对原裁片/u)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(basis).toBeHidden()
      await history.getByRole('button', { name: /带回最新版本/u }).click()
      await expect(panel).toHaveAccessibleName('工单核对 · MO-SIM-001')
      await panel.getByRole('tab', { name: '费用与在制' }).click()
      await expect(panel.getByText(/已排除失效材料输入.*LOT-080.*旧裁片核对说明/u)).toBeVisible()
      await expect(panel.getByRole('button', { name: '保存待核记录' })).toBeDisabled()
      const closing = panel.getByRole('textbox', { name: '期末在制', exact: true })
      await expect(closing).toHaveValue('15')
      await closing.fill('0')
      await panel.getByRole('button', { name: '确认移除并试算' }).click()
      await expect(panel.getByText(/已排除失效材料输入/u)).toHaveCount(0)
      await panel.getByRole('button', { name: '保存成本核对', exact: true }).click()
      await expect(panel.getByText(/已保存第 3 版/u)).toBeVisible()
      await back.click()
      await expect(mainRows.filter({ hasText: 'MO-SIM-001' })).toContainText('核对已保存第 3 版')
      await expect(mainRows.filter({ hasText: 'MO-SIM-001' }).getByText('未完工', { exact: true })).toBeVisible()
      // 两张工单对应同一订单和产品，另一张来源变动的工单不显示过期利润。
      let restricted = false
      let revision = 1
      await page.route('**/rpc/production_order', async (route) => {
        const { id, method } = route.request().postDataJSON()
        if (method !== reviewMethod) return route.fallback()
        if (restricted) {
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: RpcErrorCode.PERMISSION_DENIED, message: '完整成本核对需要全部仓库数据范围' } } })
        }
        const reviews = [3, 2, 1].map((key) => ({
          period: month,
          production_order_id: key,
          order_no: `MO-GROSS-${key}`,
          cursor: key,
          revision: key === 3 ? revision : 1,
          basis: 'a'.repeat(64),
          problems: [],
          contracts: [],
          rows: [],
          opening: '0',
          material: '100',
          outsourced: '0',
          input: { labor: '100', labor_source: '派工单', overhead: '0', plan: '200', plan_source: '预算', closing: '0' },
          total: '200',
          finished: '200',
          source_changed: key === 1,
          products: [{
            product_id: key === 1 ? 11 : 12,
            product: key === 1 ? '小熊' : '兔子挂件',
            sku: '30 cm',
            planned_quantity: '10',
            quantity: key === 1 ? '0' : key === 2 ? '5' : '10',
            line: 1,
            sale: key === 1 ? 'SO-2209' : 'SO-2208',
            revenue: '300',
            shipped_cost: '200',
            margin: '100',
          }],
        }))
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ reviews }) } })
      })
      await page.reload()
      const grossButton = page.getByRole('button', { name: '毛利汇总', exact: true })
      const grossLine = (key) => mainRows.filter({ hasText: `MO-GROSS-${key}` })
      for (const [key, label] of [[1, '待核'], [2, '部分完工'], [3, '已完工']]) {
        await expect(grossLine(key).getByRole('cell', { name: label, exact: true })).toBeVisible()
      }
      await grossButton.click()
      const gross = page.getByRole('dialog', { name: /工单毛利汇总/u })
      const ready = gross.getByRole('row').filter({ hasText: 'SO-2208' })
      await expect(ready).toContainText('400.00')
      await expect(ready).toContainText('200.00')
      await expect(gross.getByRole('row').filter({ hasText: 'SO-2209' })).toContainText('来源已变化')
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'cost-orders-4k.png') })
      await gross.getByRole('tab', { name: '按产品规格' }).click()
      await expect(gross.getByRole('row').filter({ hasText: '兔子挂件' })).toContainText('200.00')
      await assertNoHorizontalOverflow(page)
      await page.keyboard.press('Escape')
      await expect(gross).toBeHidden()
      await selectAndAct(page, 'MO-GROSS-3', '查看成本明细')
      const manualDetails = page.getByRole('dialog', { name: '成本明细 · MO-GROSS-3' })
      await manualDetails.getByRole('textbox', { name: '直接人工', exact: true }).fill('123')
      await manualDetails.getByRole('button', { name: '应用试算' }).click()
      await expect(grossLine(3)).toContainText('223.00')
      revision = 2
      await grossButton.click()
      await expect(gross.getByRole('tab', { name: '按产品规格' })).toHaveAttribute('aria-selected', 'true')
      await gross.getByRole('tab', { name: '按销售订单' }).click()
      await expect(ready).toContainText('400.00')
      await page.keyboard.press('Escape')
      await expect(gross).toBeHidden()
      await expect(grossLine(3)).toContainText('试算依据第 1 版')
      await expect(grossLine(3)).toContainText('最新保存第 2 版')
      await expect(grossLine(3)).toContainText('223.00')
      await expect(grossLine(3)).not.toContainText('试算就绪')
      await page.getByRole('button', { name: '仅看待核', exact: true }).click()
      await expect(grossLine(3)).toBeVisible()
      await page.getByRole('button', { name: '全部状态', exact: true }).click()
      restricted = true
      await grossButton.click()
      await expect(page.getByText(/当前账号无权读取完整成本/u)).toBeVisible()
      await expect(page.getByText(/本月暂无试算工单/u)).toHaveCount(0)
      await expect(grossButton).toHaveCount(0)
      await expect(page.getByRole('button', { name: '成本核对记录' })).toHaveCount(0)
      await expect(mainRows).toHaveCount(0)
      await expect(page.getByText('223.00', { exact: true })).toHaveCount(0)
      restricted = false
      await page.getByRole('button', { name: '重新读取', exact: true }).click()
      await expect(grossLine(3)).toContainText('核对已保存第 2 版')
      await expect(grossLine(3)).not.toContainText('223.00')
      await expect(grossButton).toBeVisible()
      // 在另一月份挂起一次读取，模拟权限恢复后才收到旧请求的拒绝。
      const delayed = Promise.withResolvers()
      let inFlight = false
      await page.route('**/rpc/production_order', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        if (method !== reviewMethod || params.period !== '2026-12') return route.fallback()
        inFlight = true
        await delayed.promise
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: RpcErrorCode.PERMISSION_DENIED, message: '完整成本核对需要全部仓库数据范围' } } })
      })
      const picker = page.getByRole('textbox', { name: '核算月份' })
      await picker.click()
      await page.getByTitle('2026-12', { exact: true }).click()
      await expect(picker).toHaveValue('2026-12')
      await expect.poll(() => inFlight).toBe(true)
      await picker.click()
      await page.getByTitle(month, { exact: true }).click()
      await expect(grossLine(3)).toContainText('核对已保存第 2 版')
      // 单独打开历史触发拒绝，也必须撤下共享主表。恢复时不能自动重开旧快照。
      const historyButton = page.getByRole('button', { name: '成本核对记录', exact: true })
      restricted = true
      await historyButton.click()
      await expect(page.getByText(/当前账号无权读取完整成本/u)).toBeVisible()
      await expect(history).toHaveCount(0)
      await expect(historyButton).toHaveCount(0)
      await expect(grossButton).toHaveCount(0)
      await expect(mainRows).toHaveCount(0)
      await expect(page.getByText('200.00', { exact: true })).toHaveCount(0)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, 'cost-denied-4k.png') })
      restricted = false
      await page.getByRole('button', { name: '重新读取', exact: true }).click()
      await expect(grossLine(3)).toContainText('核对已保存第 2 版')
      await expect(historyButton).toBeVisible()
      await expect(history).toHaveCount(0)
      const late = page.waitForResponse((response) => response.url().endsWith('/rpc/production_order') &&
        response.request().postDataJSON()?.params?.period === '2026-12')
      delayed.resolve()
      await (await late).finished()
      await waitForFiniteAnimations(page)
      await expect(grossLine(3)).toContainText('核对已保存第 2 版')
      await expect(historyButton).toBeVisible()
      await expect(page.getByText(/当前账号无权读取完整成本/u)).toHaveCount(0)
    },
  }
}
