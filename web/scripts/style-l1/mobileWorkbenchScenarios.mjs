import path from 'node:path'
import { expect } from 'playwright/test'
import { checkSiblingTabs } from './slidingMotionAssertions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'

const access = ['workflow.task.read', 'erp.workbench.read']
const salesAccess = ['sales_order.read', 'sales_order_item.read']
const allSummaries = [...salesAccess, 'engineering.material.read', 'finance.payment.read']
const materialsAccess = ['sales_order.read', 'engineering.material.read', 'engineering.material.boss_approve']
const methodNames = ['list_sales_order_summary', 'list_engineering_material_requests', 'get_engineering_material_request']

const orders = ['演示长尾小猫', '演示云朵小熊', '演示挂兔', '演示花园小猫', '演示短尾小猫', '演示白熊'].map((product, index) => ({
  id: index + 1,
  order_no: `SO-WB-${index + 1}`,
  requested_product_name: product,
  customer_name: '演示客户',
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
            const rows = orders.filter((row) => [row.order_no, row.requested_product_name].some((value) => value.includes(params.keyword ?? '')))
            data = stylePaginatedRpcData(rows, 'items', params)
          } else if (method === 'list_engineering_material_requests') {
            if (params.page === 2 && failMaterialAppend) {
              failMaterialAppend = false
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '模拟续载失败' } } })
            }
            const rows = requests.filter(({ order_no }) => order_no.includes(params.keyword ?? ''))
            data = stylePaginatedRpcData(rows, 'items', { ...params, offset: (params.page - 1) * params.limit })
          } else {
            if (failMaterial) {
              failMaterial = false
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '模拟读取失败' } } })
            }
            data = { ...request, items: [], issues: [], sources: [], version: 1 }
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        })
        await page.route('**/rpc/operational_fact', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_finance_payments') return route.fallback()
          calls.push({ method, params })
          const totals = [
            { currency: 'CNY', status: 'POSTED', direction: 'RECEIPT', amount: '125.00', count: 1 },
            { currency: 'USD', status: 'POSTED', direction: 'DISBURSEMENT', amount: '80.15', count: 1 },
          ]
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ totals, total: 2 }) } })
        })
      },
      verify: async (page) => {
        const nav = page.locator('.mobile-task-workbench__navigation')
        const tabs = nav.getByRole('tablist', { name: '工作概览视图' })
        const summaryTab = (label) => tabs.getByRole('tab', { name: label, exact: true })
        const summaryPanel = (label) => page.getByRole('tabpanel', { name: label, exact: true })
        const todo = rights.length ? summaryPanel('待办') : page.getByRole('region', { name: '工作概览' })
        const scroll = page.getByTestId('mobile-role-scroll')
        const scrollToTail = () => scroll.evaluate((node) => { node.scrollTop = node.scrollHeight })
        const capture = (state) => page.screenshot({ path: path.join(outputDir, `${name}-${state}.png`), animations: 'disabled' })
        await page.getByTestId('mobile-role-nav-workbench').tap()
        await expect(todo.locator('.erp-business-card')).toHaveCount(workflowTaskFixtures.length)
        assert.deepEqual(calls, [], '待办首屏无需请求任何汇总')
        if (!rights.length) {
          await expect(nav.getByRole('tab')).toHaveCount(0)
          await expect(tabs).toHaveCount(0)
          return
        }
        const labels = rights === allSummaries ? ['待办', '销售订单汇总', '材料汇总', '收付款汇总']
          : ['待办', rights === materialsAccess ? '材料汇总' : '销售订单汇总']
        const checkTabs = await checkSiblingTabs(tabs, assert, labels)
        await checkTabs('待办')
        const mainControl = await tabs.boundingBox()
        const firstCard = await todo.locator('.erp-business-card').first().boundingBox()
        assert.ok(mainControl.y + mainControl.height <= firstCard.y)
        for (const tab of await tabs.getByRole('tab').all()) {
          assert.ok((await tab.boundingBox()).height >= 44, '视图切换保留 44px 点按范围')
        }
        const shortcuts = todo.getByRole('group', { name: '工作概览任务' })
        assert.equal(await shortcuts.locator('button,a,[role="button"]').count(), 0)
        assert.ok(await shortcuts.locator('.mobile-workbench-count').count() >= 2)
        assert.ok(await shortcuts.evaluate((row) => [...row.querySelectorAll('.mobile-workbench-count')].every((button) => {
          const label = button.querySelector('span').getBoundingClientRect()
          const count = button.querySelector('strong').getBoundingClientRect()
          return label.right <= count.left && Math.abs(label.bottom - count.bottom) <= 2
        })), '概览统计名称和数量同行')
        const scrollable = await shortcuts.evaluate((row) => {
          const counts = [...row.querySelectorAll('strong')]
          const original = counts.map((el) => el.textContent)
          const left = row.scrollLeft
          try {
            // 没有审批权限时只有两个入口，也要让测试数据超过整行宽度。
            counts.forEach((el) => { el.textContent = '123456789012345678' })
            row.scrollLeft = row.scrollWidth
            const last = counts.at(-1).getBoundingClientRect()
            return row.scrollLeft > 0 && last.right <= row.getBoundingClientRect().right + 1 &&
              row.closest('.mobile-task-workbench').scrollWidth <= document.documentElement.clientWidth
          } finally {
            counts.forEach((el, i) => { el.textContent = original[i] })
            row.scrollLeft = left
          }
        })
        assert.ok(scrollable, '大数量只横向滚动工作概览任务，最后一个数量可完整查看')
        await capture('todo')
        await summaryTab(labels[1]).tap()
        await checkTabs(labels[1])
        if (rights === materialsAccess) {
          const materials = summaryPanel('材料汇总')
          await materials.getByRole('button', { name: '重试', exact: true }).tap()
          const task = materials.getByRole('button', { name: '查看当前任务', exact: true })
          await task.tap()
          await expect(page.getByTestId('mobile-task-detail-screen')).toBeVisible()
          await page.getByRole('button', { name: '返回工作概览', exact: true }).tap()
          await checkTabs('材料汇总')
          await expect(task).toBeFocused()
          await expect(tabs.getByRole('tab')).toHaveCount(2)
          return
        }
        await expect(page.getByText('SO-WB-1 · 演示客户', { exact: true })).toBeVisible()
        await expect(todo).toHaveCount(0)
        assert.deepEqual(calls.map(({ method }) => method), ['list_sales_order_summary'])
        if (rights === salesAccess) {
          await expect(tabs.getByRole('tab')).toHaveCount(2)
          await expect(summaryPanel('销售订单汇总')).toBeVisible()
          return
        }
        await expect(tabs.getByRole('tab')).toHaveCount(4)
        await expect(page.getByTestId('mobile-role-nav-progress')).toBeVisible()
        const sales = summaryPanel('销售订单汇总')
        const search = sales.getByRole('textbox', { name: '搜索汇总' })
        const searchPosition = await search.boundingBox()
        const strip = await tabs.boundingBox()
        assert.ok(strip.y + strip.height <= searchPosition.y, '结果搜索紧跟页头切换区')
        await capture('sales')

        await page.setViewportSize({ width: 320, height: 540 })
        await assertNoHorizontalOverflow(page, name)
        const narrowStrip = await tabs.boundingBox()
        const checkNarrow = await checkSiblingTabs(tabs, assert, labels)
        await checkNarrow('销售订单汇总')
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
        await summaryTab('材料汇总').tap()
        const materials = summaryPanel('材料汇总')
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

        await search.fill('演示续载产品 17')
        await search.press('Enter')
        await expect(salesCards).toHaveCount(1)
        await search.fill('待提交的词')
        await summaryTab('收付款汇总').tap()
        const payments = summaryPanel('收付款汇总')
        await expect(payments.getByText('2026-12-01 至 2026-12-13 已入账')).toBeVisible()
        await expect(payments.getByText('CNY 125.00', { exact: true })).toHaveCount(2)
        await expect(payments.getByText('USD -80.15', { exact: true })).toBeVisible()
        await expect(payments.getByText('USD 80.15')).toBeVisible()
        await expect(payments.getByRole('textbox')).toHaveCount(0)
        const paymentCall = calls.find(({ method }) => method === 'list_finance_payments')
        assert.equal(paymentCall.params.status, 'POSTED')
        assert.equal(paymentCall.params.include_totals, true)
        await capture('payments-narrow')
        await summaryTab('销售订单汇总').tap()
        await expect(search).toHaveValue('待提交的词')
        await expect(sales.getByText('演示续载产品 17', { exact: true })).toBeVisible()
        await search.fill('无此单号')
        await search.press('Enter')
        await expect(sales.getByText('暂无符合条件的记录')).toBeVisible()
        await sales.getByRole('button', { name: '清除搜索', exact: true }).tap()
        await expect(salesCards).toHaveCount(20)

        await summaryTab('待办').tap()
        await page.setViewportSize({ width: 320, height: 460 })
        const card = todo.locator('[data-mobile-task-id="803"]')
        await card.scrollIntoViewIfNeeded()
        const taskScroll = await scroll.evaluate((node) => node.scrollTop)
        assert.ok(taskScroll > 0, '短视口的最后一张待办卡需要向下滚动')
        await clickTaskCardContent(card, card.getByText('确认材料入库', { exact: true }))
        await expect(page.getByTestId('mobile-task-detail-screen')).toBeVisible()
        await page.getByRole('button', { name: '返回工作概览', exact: true }).tap()
        await expect(summaryTab('待办')).toHaveAttribute('aria-selected', 'true')
        await expect(card.locator('.erp-business-card__open')).toBeFocused()
        assert.ok(Math.abs(await scroll.evaluate((node) => node.scrollTop) - taskScroll) <= 1)
        await summaryTab('销售订单汇总').tap()
        await expect(summaryTab('销售订单汇总')).toHaveAttribute('aria-selected', 'true')
        await expect(search).toHaveValue('')
        await assertNoHorizontalOverflow(page, name)
      },
    }
  })
}
