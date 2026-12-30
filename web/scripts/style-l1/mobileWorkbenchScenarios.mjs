import path from 'node:path'
import { expect } from 'playwright/test'
import { checkSiblingTabs } from './slidingMotionAssertions.mjs'
import { cancelMobileListSearch, mobileListSearchToggle, mobileSearchPage, openMobileListSearch, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'

const access = ['workflow.task.read', 'erp.workbench.read']
const salesAccess = ['sales_order.read', 'sales_order_item.read']
const allSummaries = [...salesAccess, 'engineering.material.read', 'finance.payment.read']
const materialsAccess = ['sales_order.read', 'engineering.material.read', 'engineering.material.boss_approve']
const methodNames = ['list_sales_order_summary', 'list_engineering_material_requests', 'get_engineering_material_request']

const orders = ['演示长尾小猫', '演示云朵小熊', '演示挂兔', '演示花园小猫', '演示短尾小猫', '演示白熊'].map((product, index) => ({
  id: index + 1,
  sales_order_id: index + 101,
  order_no: `SO-WB-${index + 1}`,
  requested_product_name: product,
  customer_name: '演示客户',
  customer_product_no: 'DEMO-C01',
  pre_shipment_sample_quantity: '0',
  ordered_quantity: '120',
  unit_name: '个',
  lifecycle_status: 'active',
}))
orders.push(
  ...Array.from({ length: 17 }, (_, index) => ({
    ...orders[0],
    id: index + 7,
    order_no: `SO-ADDITIONAL-${index + 1}`,
    requested_product_name: `演示续载产品 ${index + 1}`,
  })),
  { ...orders[0], id: 24, requested_product_name: '同订单另一项产品' },
  ...Array.from({ length: 20 }, (_, index) => ({
    ...orders[0],
    id: index + 25,
    order_no: `SO-EXTRA-${index + 1}`,
    requested_product_name: `演示后续产品 ${index + 1}`,
  })),
)
const request = {
  id: 51,
  sales_order_id: 101,
  order_no: 'SO-MATERIAL-WB',
  order_status: 'active',
  products: ['演示云朵小熊'],
  status: 'APPROVED',
}
const material = { material_id: 21, material_name: '短毛绒', material_code: 'MAT-21', required_quantity: '6', unit_id: 1, unit_name: '米' }
const requests = [request, ...Array.from({ length: 22 }, (_, index) => ({
  ...request,
  id: request.id + index + 1,
  sales_order_id: request.sales_order_id + index + 1,
  order_no: `SO-MATERIAL-ADDITIONAL-${index + 1}`,
}))]
const sampleTasks = ['登记成品收仓', '确认加工回货入库', '确认材料入库'].map((name, index) => ({
  id: 801 + index,
  version: 1,
  task_code: `TASK-WB-${index + 1}`,
  task_name: name,
  task_group: 'warehouse_inbound',
  owner_role_key: 'warehouse',
  task_status_key: 'ready',
  source_type: 'sales_order',
  source_id: index + 1,
  source_no: orders[index].order_no,
  created_at: 1797024000 - index,
  payload: {},
  display_context: {
    available: true,
    source_no: orders[index].order_no,
    items: [{ kind: 'product', name: orders[index].requested_product_name, code: `PROD-WB-${index + 1}` }],
  },
}))
const materialTask = {
  ...sampleTasks[0],
  task_code: 'source-material-boss-review-51',
  task_name: '审核工程用料',
  task_group: 'engineering_material_boss_review',
  owner_role_key: 'boss',
  required_capability_key: 'engineering.material.boss_approve',
  source_type: 'engineering_material_request',
  source_id: request.id,
  source_no: request.order_no,
  display_context: { ...sampleTasks[0].display_context, source_no: request.order_no },
  payload: {
    sales_order_id: request.sales_order_id,
    engineering_material_request_id: request.id,
    source_task_contract: 'workflow.source-task/v1',
    source_task_producer: 'engineering_material_request.approval',
    source_task_intent_hash: 'a'.repeat(64),
  },
}

export function createMobileWorkbenchScenarios({ assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, outputDir }) {
  return [
    ['mobile-workbench-tabs', allSummaries],
    ['mobile-workbench-summary-only', salesAccess],
    ['mobile-workbench-tasks-only', []],
    ['mobile-workbench-material-return', materialsAccess, 'boss'],
  ].map(([name, rights, role = 'warehouse']) => {
    const workflowTaskFixtures = role === 'boss' ? [materialTask] : sampleTasks
    const actions = [...access, `mobile.${role}.access`, ...rights]
    if (rights === allSummaries) actions.push('workflow.task.approve', 'erp.business_dashboard.read', 'pmc.plan.read', 'production.wip.read')
    let calls
    let failMaterial
    let failAppend
    let failMaterialAppend
    return {
      name,
      path: `/m/${role}/tasks`,
      auth: 'admin',
      customerKey: 'yoyoosun',
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      adminProfile: {
        is_super_admin: false,
        roles: [{ role_key: role }],
        permissions: actions,
        erp_preferences: { appearance: { accent: 'mauve' } },
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
        actions,
        pages: ['global-dashboard', 'task-board', 'business-dashboard'],
        workflow_visible_owner_role_keys_by_capability: { 'workflow.task.read': [role] },
      },
      workflowTaskFixtures,
      beforeNavigate: async (page) => {
        calls = []
        failMaterial = true
        failAppend = true
        failMaterialAppend = true
        await page.clock.setFixedTime(new Date('2026-12-12T18:00:00Z'))
        await page.route('**/rpc/sales_order', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!methodNames.includes(method)) return route.fallback()
          calls.push({ method, params })
          let data
          if (method === 'list_sales_order_summary') {
            if (params.offset === 20 && failAppend) {
              failAppend = false
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '模拟续载失败' } } })
            }
            const rows = orders.filter((row) => [row.order_no, row.requested_product_name, row.customer_product_no]
              .some((value) => value.toLowerCase().includes((params.keyword ?? '').toLowerCase())))
            data = stylePaginatedRpcData(rows, 'items', params)
          } else if (method === 'list_engineering_material_requests') {
            if (params.page === 2 && failMaterialAppend) {
              failMaterialAppend = false
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '模拟续载失败' } } })
            }
            const rows = requests.filter(({ order_no, products }) => [order_no, ...products, material.material_name, material.material_code]
              .some((value) => value.includes(params.keyword ?? '')))
            data = stylePaginatedRpcData(rows, 'items', { ...params, offset: (params.page - 1) * params.limit })
          } else {
            if (failMaterial) {
              failMaterial = false
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '模拟读取失败' } } })
            }
            data = { ...request, items: [material], issues: [], sources: [], version: 1 }
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        })
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_finance_payments') return route.fallback()
          calls.push({ method, params })
          if (params.include_totals && params.date_from === '2026-12-13' && params.date_to === params.date_from) {
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ totals: [], total: 0 }) } })
          }
          const totals = [
            { currency: 'CNY', status: 'POSTED', direction: 'RECEIPT', amount: '125.00', count: 1 },
            { currency: 'USD', status: 'POSTED', direction: 'DISBURSEMENT', amount: '80.15', count: 1 },
          ]
          if (!params.include_totals) {
            const payments = totals.filter((row) => row.direction === params.direction && row.currency === params.currency)
              .map((row) => ({ ...row, id: 1, payment_no: 'PAY-01', occurred_at: 1797098400, evidence_ref: '凭证摘要' }))
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ payments, total: payments.length }) } })
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ totals, total: 2 }) } })
        })
      },
      verify: async (page) => {
        const nav = page.locator('.mobile-task-workbench__navigation')
        const toggle = mobileListSearchToggle(nav)
        const searchPage = mobileSearchPage(page)
        const search = searchPage.getByRole('searchbox')
        const results = searchPage.getByRole('region', { name: '搜索结果' })
        const tabs = nav.getByRole('tablist', { name: '业务汇总视图' })
        const summaryTab = (label) => tabs.getByRole('tab', { name: label, exact: true })
        const summaryPanel = (label) => page.getByRole('tabpanel', { name: label, exact: true })
        const taskEntry = page.getByTestId('mobile-role-nav-tasks')
        const summaryEntry = page.getByTestId('mobile-role-nav-workbench')
        const scroll = page.getByTestId('mobile-role-scroll')
        const scrollToTail = () => scroll.evaluate((node) => { node.scrollTop = node.scrollHeight })
        const capture = (state) => page.screenshot({ path: path.join(outputDir, `${name}-${state}.png`), animations: 'disabled' })
        const checkTabDivider = async (tablist) => {
          const line = await tablist.evaluate((list) => {
            const header = list.parentElement
            return {
              gap: header.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom,
              divider: getComputedStyle(header, '::after').borderTopWidth,
            }
          })
          assert.deepEqual(line, { gap: 0, divider: '1px' }, '页签底边与顶栏的通宽分隔线重合')
        }
        await expect(taskEntry).toHaveAttribute('aria-selected', 'true')
        await expect(page.locator('[data-mobile-task-id]')).toHaveCount(workflowTaskFixtures.length)
        assert.deepEqual(calls, [], '待办首屏无需请求任何汇总')
        await capture('todo')
        await checkTabDivider(page.getByRole('tablist', { name: '任务状态' }))
        if (!rights.length) {
          await expect(summaryEntry).toHaveCount(0)
          await expect(tabs).toHaveCount(0)
          return
        }
        await summaryEntry.tap()
        const labels = rights === allSummaries ? ['销售订单汇总', '材料核对', '收付款汇总']
          : [rights === materialsAccess ? '材料核对' : '销售订单汇总']
        const checkTabs = await checkSiblingTabs(tabs, assert, labels)
        await checkTabs(labels[0])
        await checkTabDivider(tabs)
        await expect(summaryTab('待办')).toHaveCount(0)
        await expect(page.locator('.mobile-task-workbench__counts, [data-mobile-task-id]:visible')).toHaveCount(0)
        for (const tab of await tabs.getByRole('tab').all()) {
          assert.ok((await tab.boundingBox()).height >= 44, '视图切换保留 44px 点按范围')
        }
        if (rights === materialsAccess) {
          const materials = summaryPanel('材料核对')
          await materials.getByRole('button', { name: '重试', exact: true }).tap()
          const task = materials.getByRole('button', { name: '查看当前任务', exact: true })
          await task.tap()
          await expect(page.getByTestId('mobile-task-detail-screen')).toBeVisible()
          await page.getByRole('button', { name: '返回汇总', exact: true }).tap()
          await checkTabs('材料核对')
          await expect(task).toBeFocused()
          await expect(tabs.getByRole('tab')).toHaveCount(1)
          await submitMobileListSearch(nav, search, 'SO-MATERIAL-WB')
          await expect(results.locator('mark')).toHaveText('SO-MATERIAL-WB')
          const linked = results.getByRole('button', { name: '查看当前任务' })
          await search.fill('待提交的词')
          await linked.tap()
          await page.getByRole('button', { name: '返回搜索结果', exact: true }).tap()
          await expect(search).toHaveValue('待提交的词')
          await expect(results.locator('mark')).toHaveText('SO-MATERIAL-WB')
          await expect(linked).toBeFocused()
          await cancelMobileListSearch(page)
          await expect(task).toBeVisible()
          return
        }
        await expect(page.getByText('SO-WB-1 · 演示客户', { exact: true })).toBeVisible()
        await expect(taskEntry).toHaveAttribute('aria-selected', 'false')
        assert.deepEqual(calls.map(({ method }) => method), ['list_sales_order_summary'])
        if (rights === salesAccess) {
          await expect(tabs.getByRole('tab')).toHaveCount(1)
          await expect(summaryPanel('销售订单汇总')).toBeVisible()
          return
        }
        await expect(tabs.getByRole('tab')).toHaveCount(3)
        await expect(page.getByTestId('mobile-role-nav-progress')).toBeVisible()
        const sales = summaryPanel('销售订单汇总')
        await expect(sales.locator('input')).toHaveCount(0)
        const searchPosition = await toggle.boundingBox()
        const strip = await tabs.boundingBox()
        assert.ok(searchPosition.width >= 44 && searchPosition.height >= 44 && searchPosition.x > strip.width / 2 &&
          searchPosition.y + searchPosition.height <= strip.y + 1, '放大镜位于标题右侧，汇总页签保留整行')
        await capture('sales')

        await page.setViewportSize({ width: 320, height: 540 })
        await assertNoHorizontalOverflow(page, name)
        const orderCheck = sales.getByRole('button', { name: /演示长尾小猫/u }).first()
        await orderCheck.tap()
        await expect(orderCheck).toHaveAttribute('aria-expanded', 'true')
        await expect(sales.getByText('DEMO-C01', { exact: true })).toBeVisible()
        await expect(sales.getByText('0 个', { exact: true })).toBeVisible()
        const attachment = sales.getByRole('button', { name: '查看订单附件' })
        await attachment.scrollIntoViewIfNeeded()
        await capture('attachment')
        const spacing = await attachment.evaluate((button) => {
          const card = button.closest('.erp-business-card')
          const box = button.getBoundingClientRect()
          const bounds = card.getBoundingClientRect()
          const fields = card.querySelector('.mobile-task-workbench__fields').getBoundingClientRect()
          return {
            bottom: bounds.bottom - card.clientTop - box.bottom,
            left: box.left - bounds.left - card.clientLeft,
            gap: box.top - fields.bottom,
            height: box.height,
          }
        })
        assert.ok(spacing.bottom === 8 && spacing.left === 10 && spacing.gap === 8 && spacing.height >= 44, JSON.stringify(spacing))
        await assertNoHorizontalOverflow(page, name)
        await orderCheck.tap()
        await expect(orderCheck).toHaveAttribute('aria-expanded', 'false')
        const narrowStrip = await tabs.boundingBox()
        const checkNarrow = await checkSiblingTabs(tabs, assert, labels)
        await checkNarrow('销售订单汇总')
        await checkTabDivider(tabs)
        for (const tab of await tabs.getByRole('tab').all()) {
          const box = await tab.boundingBox()
          assert.ok(box.height >= 44 && box.x >= narrowStrip.x - 1 && box.x + box.width <= narrowStrip.x + narrowStrip.width + 1)
        }
        const salesCards = sales.locator('.mobile-task-workbench__card')
        await expect(salesCards).toHaveCount(20)
        await scrollToTail()
        const moreSales = sales.getByRole('button', { name: '再显示 20 项', exact: true })
        const shownSalesOffsets = () => calls.filter(({ method }) => method === 'list_sales_order_summary').map(({ params }) => params.offset)
        await page.waitForTimeout(250)
        assert.deepEqual(shownSalesOffsets(), [0], '停在尾部只显示入口，等待主动点击')
        await expect(moreSales).toBeInViewport({ ratio: 1 })
        await expect(sales.getByRole('button', { name: /^(上一页|下一页)$/u })).toHaveCount(0)
        const moreBox = await moreSales.boundingBox()
        const arrowBox = await page.getByTestId('mobile-back-to-top').boundingBox()
        const lastCard = await salesCards.last().boundingBox()
        assert.ok(moreBox && moreBox.height >= 44 && arrowBox && arrowBox.y + arrowBox.height <= moreBox.y, '小屏整行续载按钮可点，回顶避开按钮')
        assert.ok(lastCard && arrowBox.y >= lastCard.y + lastCard.height - 1, '回顶与续载入口并存时不遮住最后一张卡片')
        assert.equal(await moreSales.evaluate((node) => getComputedStyle(node).borderTopStyle), 'dashed')
        await capture('sales-next-batch')
        await moreSales.tap()
        await expect(sales.getByText('继续加载失败', { exact: true })).toBeVisible()
        await expect(salesCards).toHaveCount(20)
        assert.deepEqual(shownSalesOffsets(), [0, 20])
        const retry = sales.getByRole('button', { name: '重试', exact: true })
        const retryBox = await retry.boundingBox()
        const backToTopBox = await page.getByTestId('mobile-back-to-top').boundingBox()
        assert.ok(backToTopBox && retryBox, '小屏底部应能同时看到重试与回顶')
        assert.ok(retryBox.x + retryBox.width <= backToTopBox.x || backToTopBox.y + backToTopBox.height <= retryBox.y, '回顶不挡住续载重试')
        const scrollBox = await scroll.boundingBox()
        assert.ok(retryBox.y + retryBox.height <= scrollBox.y + scrollBox.height + 1, '重试入口应完整露出在导航上方')
        await capture('sales-append-retry')
        const beforeRetry = await scroll.evaluate((node) => node.scrollTop)
        await retry.tap()
        await expect(salesCards).toHaveCount(40)
        assert.ok(Math.abs(await scroll.evaluate((node) => node.scrollTop) - beforeRetry) <= 1, '追加成功后从原来的阅读位置继续')
        await expect(sales.getByText('同订单另一项产品', { exact: true })).toBeAttached()
        await expect(sales.getByText('SO-WB-1 · 演示客户', { exact: true })).toHaveCount(2)
        await scrollToTail()
        const lastSalesBatch = sales.getByRole('button', { name: '再显示 4 项', exact: true })
        await expect(lastSalesBatch).toBeInViewport({ ratio: 1 })
        await page.waitForTimeout(250)
        assert.deepEqual(shownSalesOffsets(), [0, 20, 20])
        await lastSalesBatch.tap()
        await expect(salesCards).toHaveCount(44)
        await expect(sales.getByText('已全部显示', { exact: true })).toBeAttached()
        assert.deepEqual(shownSalesOffsets(), [0, 20, 20, 40])
        const savedScroll = await scroll.evaluate((node) => node.scrollTop)
        assert.ok(savedScroll > 0)
        assert.deepEqual(await tabs.boundingBox(), narrowStrip, '正文滚动时汇总页签位置稳定')
        await summaryTab('材料核对').tap()
        const materials = summaryPanel('材料核对')
        await expect(materials.getByRole('alert')).toHaveText(/无法读取用料/u)
        await materials.getByRole('button', { name: '重试', exact: true }).tap()
        await expect(materials.getByRole('region', { name: '用料核对' })).toBeVisible()
        const materialCards = materials.locator('.mobile-task-workbench__card')
        const shownMaterialPages = () => calls.filter(({ method }) => method === 'list_engineering_material_requests').map(({ params }) => params.page)
        await expect(materialCards).toHaveCount(20)
        await expect(materials.getByRole('button', { name: /^(上一页|下一页)$/u })).toHaveCount(0)
        await scrollToTail()
        const moreMaterials = materials.getByRole('button', { name: '再显示 3 项', exact: true })
        await expect(moreMaterials).toBeInViewport()
        await page.waitForTimeout(250)
        assert.deepEqual(shownMaterialPages(), [1])
        await moreMaterials.tap()
        await expect(materials.getByText('继续加载失败', { exact: true })).toBeVisible()
        await expect(materialCards).toHaveCount(20)
        assert.deepEqual(shownMaterialPages(), [1, 2])
        const materialRetryTop = await scroll.evaluate((node) => node.scrollTop)
        await materials.getByRole('button', { name: '重试', exact: true }).tap()
        await expect(materialCards).toHaveCount(23)
        assert.deepEqual(shownMaterialPages(), [1, 2, 2])
        assert.ok(Math.abs(await scroll.evaluate((node) => node.scrollTop) - materialRetryTop) <= 1)
        await expect(materials.getByRole('region', { name: '用料核对' })).toBeAttached()
        await materials.getByText('已全部显示', { exact: true }).scrollIntoViewIfNeeded()
        await capture('materials-end')
        await summaryTab('销售订单汇总').tap()
        assert.equal(await scroll.evaluate((node) => node.scrollTop), savedScroll, '切回同一汇总恢复滚动位置')
        await expect(salesCards).toHaveCount(44)

        await openMobileListSearch(nav)
        await expect(search).toBeFocused()
        await expect(searchPage.getByText('范围：销售订单汇总')).toBeVisible()
        await search.fill('续载产品 17')
        await expect(results).toHaveCount(0)
        await search.press('Enter')
        await expect(results.locator('mark.erp-search-match')).toHaveText('续载产品 17')
        await capture('search')
        await search.fill('待提交的词')
        await expect(results.locator('mark')).toHaveText('续载产品 17')
        await submitMobileListSearch(nav, search, 'c01')
        await expect(results.locator('.mobile-task-workbench__card')).toHaveCount(20)
        await results.getByRole('button', { name: '再显示更多' }).tap()
        await expect(results.locator('.mobile-task-workbench__card')).toHaveCount(40)
        const hit = results.locator('.mobile-task-workbench__card').last()
        await expect(hit.locator('mark')).toHaveText('C01')
        await hit.locator('.mobile-task-workbench__row').tap()
        await expect(hit.locator('.mobile-task-workbench__detail mark')).toHaveText('C01')
        await assertNoHorizontalOverflow(page, name)
        await cancelMobileListSearch(page)
        await expect(toggle).toBeFocused()
        await expect(salesCards).toHaveCount(44)
        assert.equal(await scroll.evaluate((node) => node.scrollTop), savedScroll)
        await summaryTab('材料核对').tap()
        await submitMobileListSearch(nav, search, 'MAT-21')
        await expect(searchPage.getByText('范围：材料核对')).toBeVisible()
        await expect(results.locator('td mark')).toHaveText('MAT-21')
        const materialEdges = await results.getByRole('region', { name: '用量比较' }).evaluate((table) => {
          const card = table.closest('.erp-business-card')
          const outer = card.getBoundingClientRect()
          const inner = table.getBoundingClientRect()
          return [inner.left - outer.left - card.clientLeft, outer.right - inner.right - card.clientLeft, card.scrollWidth - card.clientWidth]
        })
        assert.deepEqual(materialEdges, [0, 0, 0], '材料表格占满卡片内宽，横向滚动留在表格内')
        await submitMobileListSearch(nav, search, '小熊')
        await expect(results.locator('strong mark')).toHaveCount(20)
        await page.goBack()
        await expect(toggle).toBeFocused()
        await expect(materialCards).toHaveCount(23)
        await summaryTab('收付款汇总').tap()
        await expect(toggle).toHaveCount(0)
        const payments = summaryPanel('收付款汇总')
        await expect(payments.getByText('2026-12-01 至 2026-12-13 已入账')).toBeVisible()
        await expect(payments.getByText('CNY 125.00', { exact: true })).toHaveCount(2)
        await expect(payments.getByText('USD -80.15', { exact: true })).toBeVisible()
        await expect(payments.getByText('USD 80.15')).toBeVisible()
        await expect(payments.getByRole('textbox')).toHaveCount(0)
        const paymentCall = calls.find(({ method }) => method === 'list_finance_payments')
        assert.equal(paymentCall.params.status, 'POSTED')
        assert.equal(paymentCall.params.include_totals, true)
        await payments.getByRole('button', { name: /已入账付款.*USD/u }).tap()
        await expect(payments.getByText('PAY-01')).toBeVisible()
        await expect(payments.getByText('凭证摘要')).toBeVisible()
        await assertNoHorizontalOverflow(page, name)
        await capture('payments-narrow')
        const paymentRow = payments.getByRole('button', { name: /已入账付款.*CNY/u })
        await paymentRow.tap()
        const detailEmpty = payments.locator('[data-empty-variant="inline"][data-empty-state="empty"]')
        await expect(detailEmpty).toHaveText('没有符合条件的已入账记录')
        await expect(detailEmpty).toBeVisible()
        const copyBox = await detailEmpty.locator('.erp-empty__copy').boundingBox()
        assert.equal(copyBox.x, (await paymentRow.locator('span').first().boundingBox()).x, '行内空提示与收付款方向左对齐')
        await payments.getByRole('button', { name: '今天', exact: true }).tap()
        const summaryEmpty = payments.locator('[data-empty-variant="default"][data-empty-state="empty"]')
        await expect(summaryEmpty.locator('.ant-empty-description')).toHaveText('所选期间没有已入账的收付款')
        await expect(summaryEmpty).toHaveCSS('text-align', 'center')
        await expect(summaryEmpty.locator('.ant-empty-image')).toBeVisible()
        await expect(detailEmpty).toHaveCount(0)
        await assertNoHorizontalOverflow(page, name)
        await capture('payments-empty')
        await payments.getByRole('button', { name: '全部历史', exact: true }).tap()
        await expect(payments.getByText('PAY-01')).toHaveCount(0)
        await expect(payments.getByText('USD -80.15', { exact: true })).toBeVisible()
        await expect(summaryEmpty).toHaveCount(0)
        assert.equal(Object.hasOwn(calls.at(-1).params, 'date_from'), false)
        await summaryTab('销售订单汇总').tap()
        await openMobileListSearch(nav)
        await expect(search).toHaveValue('')
        await submitMobileListSearch(nav, search, '无此单号')
        await expect(results.getByText('没有找到符合条件的记录')).toBeVisible()
        await searchPage.getByRole('button', { name: '清除搜索', exact: true }).tap()
        await expect(searchPage.getByText('输入关键词后搜索')).toBeVisible()
        await cancelMobileListSearch(page)
        await expect(salesCards).toHaveCount(44)

        await taskEntry.tap()
        await page.setViewportSize({ width: 320, height: 460 })
        const card = page.locator('[data-mobile-task-id="803"]')
        await card.scrollIntoViewIfNeeded()
        const taskScroll = await scroll.evaluate((node) => node.scrollTop)
        assert.ok(taskScroll > 0, '短视口的最后一张待办卡需要向下滚动')
        await clickTaskCardContent(card, card.getByText('确认材料入库', { exact: true }))
        await expect(page.getByTestId('mobile-task-detail-screen')).toBeVisible()
        await page.getByRole('button', { name: '返回任务列表', exact: true }).tap()
        await expect(taskEntry).toHaveAttribute('aria-selected', 'true')
        await expect(card.locator('.erp-business-card__open')).toBeFocused()
        assert.ok(Math.abs(await scroll.evaluate((node) => node.scrollTop) - taskScroll) <= 1)
        await summaryEntry.tap()
        await expect(summaryTab('销售订单汇总')).toHaveAttribute('aria-selected', 'true')
        await expect(toggle).toBeVisible()
        await expect(searchPage).toHaveCount(0)
        await assertNoHorizontalOverflow(page, name)
      },
    }
  })
}
