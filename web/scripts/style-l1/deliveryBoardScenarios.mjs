import { expect } from 'playwright/test'
import { returnFromMobileTaskAction } from './mobileTaskNavigation.mjs'
import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { progressFixtureData } from './businessProgressFixtures.mjs'
import { assertControlCursor } from './controlAffordanceAssertions.mjs'
import { BUSINESS_ROUTE_PATHS } from '../../src/erp/utils/masterDataOrderView.mjs'
import { assertTaskCopy, clickTaskCardContent } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function createDeliveryBoardScenarios({
  assert, assertNoHorizontalOverflow, customerRuntimeEffectiveSession, outputDir,
}) {
  const effectiveSession = {
    ...customerRuntimeEffectiveSession,
    actions: ['erp.business_dashboard.read', 'sales_order.read', 'sales_order_item.read', 'product.read'],
  }
  const common = {
    auth: 'admin', effectiveSession, viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2,
  }
  const orders = [1, 2].map((id) => ({
    id,
order_no: `SO-000${id}`,
lifecycle_status: 'active',
    customer_snapshot: { name: `模拟客户 ${id}` },
version: 1,
order_date: 1789963200,
updated_at: 1789963200,
  }))
  const fulfill = (route, id, data) => route.fulfill({ json: {
    jsonrpc: '2.0', id, result: { code: 0, message: 'OK', data },
  } })
  const details = (page) => page.getByRole('table', { name: '交付明细', exact: true })
  const facets = (page) => page.getByRole('group', { name: '交付明细状态', exact: true })
  const select = (page) => page.locator('.erp-sales-orders-page tbody tr[data-row-key="1"]')
  const deliveryModal = (page) => page.getByRole('dialog', { name: '交付进度', exact: true })
  const deliveryData = ({ id, offset = 0, limit = 20 }, longList = false) => {
    const board = progressFixtureData({ display: 'lines', id })
    const lines = longList ? Array.from({ length: 22 }, (_, index) => {
      const line = board.rows[index % board.rows.length]
      return { ...line, id: 101 + index, line: { ...line.line, line_no: index + 1 } }
    }) : board.rows
    return {
      order_id: id,
label: orders.find((order) => order.id === id)?.order_no,
      status: 'active',
customer: '模拟客户 1',
owner: '模拟业务员',
      snapshot_at: board.snapshot_at,
      lines: lines.slice(offset, offset + limit),
      total: lines.length,
tasks_available: true,
      current: { label: '工程资料', role: 'engineering', assignee: '工程经办', status: 'blocked', date: '2026-09-24', reason: '' },
      recent: [{ label: '订单审批', role: 'boss', assignee: '', status: 'done', date: '2026-09-22', reason: '' }],
    }
  }
  const roleProgressScenarios = [false, true].map((mobile) => {
    const permissions = ['mobile.sales.access', 'workflow.task.read', 'workflow.task.complete', 'sales_order.read', 'sales_order_item.read', 'product.read']
    const roles = ['sales']
    const snapshot = Math.floor(Date.now() / 1000)
    const items = [
      { id: 801, task_name: '确认包装规格', task_status_key: 'blocked', assignee_id: 1, blocked_reason: '等待包装规格确认' },
      { id: 802, task_name: '核对客户交期', task_status_key: 'ready', assignee_id: 1, due_at: snapshot + 3600 },
      { id: 803, task_name: '跟进出货预约', task_status_key: 'ready', assignee_id: null },
      { id: 804, task_name: '交期核对完成', task_status_key: 'done', assignee_id: 1, completed_at: snapshot - 30 },
    ].map((item) => ({
      ...item,
task_code: `RW20261120-0${item.id}`,
version: 1,
task_group: 'business_followup',
      owner_role_key: 'sales',
source_type: 'sales_order',
source_id: 1,
source_no: 'SO-0001',
      process_instance_id: null,
required_capability_key: 'workflow.task.complete',
      created_at: snapshot - 86400,
payload: {},
    }))
    const resultText = '已预约次日出货。'
    items[3].payload = { feedback: '已按客户确认日期核对' }
    for (const item of items) {
      if (item.assignee_id) item.discovery = { assignee_name: '跟单经办' }
    }
    const inaccessible = { ...items[3], id: 805, assignee_id: 55, owner_role_key: 'finance', task_name: '财务私有处理记录' }
    const documentCalls = []
    const deliveryOffsets = []
    return {
      ...common,
      name: mobile ? 'unified-role-progress-mobile' : 'unified-role-progress-desktop',
      path: mobile ? '/m/sales/tasks' : '/erp/task-board',
      customerKey: 'yoyoosun',
      ...(mobile ? {
        hasTouch: true,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
      } : {}),
      adminProfile: {
        id: 1,
username: 'style-role-progress-sales',
display_name: '跟单经办',
is_super_admin: false,
        roles: [{ role_key: 'sales' }],
permissions,
        menus: [
          { key: 'business-dashboard', path: BUSINESS_ROUTE_PATHS.businessDashboard, label: '交付进度' },
          { key: 'task-board', path: '/erp/task-board', label: '任务管理' },
        ],
      },
      effectiveSession: {
        ...customerRuntimeEffectiveSession,
roles,
actions: permissions,
workPools: roles,
        pages: ['business-dashboard', 'task-board', 'sales-orders'],
        workflow_visible_owner_role_keys_by_capability: { 'workflow.task.read': roles, 'workflow.task.complete': roles },
      },
      workflowTaskFixtures: [...items, inaccessible],
      beforeNavigate: async (page) => {
        documentCalls.length = 0
        deliveryOffsets.length = 0
        await page.route('**/rpc/workflow', (route) => {
          const { method, params = {} } = route.request().postDataJSON()
          if (method === 'list_tracking') {
            assert.equal(params.record_type, 'task')
            return fulfill(route, route.request().postDataJSON().id, {
              items: [], total: 0, limit: params.limit, offset: 0, status_counts: { active: 0, completed: 0 },
            })
          }
          if (params.document_view) documentCalls.push({ method, ...params })
          return route.fallback()
        })
        await page.route('**/rpc/business', (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'list_progress') return route.fallback()
          assert.equal(params.view, 'orders')
          assert.equal(params.display, 'lines')
          return fulfill(route, id, progressFixtureData(params, { restricted: true }))
        })
        await page.route('**/rpc/sales_order', (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method === 'get_delivery_progress') {
            deliveryOffsets.push(params.offset)
            if (mobile && params.offset === 20 && deliveryOffsets.length === 2) {
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 99999, message: '稍后重试' } } })
            }
            return fulfill(route, id, deliveryData(params, mobile))
          }
          return route.fallback()
        })
      },
      verify: async (page) => {
        if (mobile) {
          await page.getByTestId('mobile-role-nav-tasks').click()
          const actions = page.getByTestId('mobile-task-list-toolbar')
          assert.equal(await actions.getByRole('button', { name: '按单据汇总', exact: true }).count(), 0)
          const searchPage = mobileSearchPage(page)
          const search = searchPage.getByPlaceholder('搜任务或单号')
          await submitMobileListSearch(page, search, 'SO-0001')
          const pending = searchPage.getByRole('button', { name: '查看跟进出货预约详情', exact: true })
          await pending.click()
          await returnFromMobileTaskAction(page)
          await page.getByRole('button', { name: '返回搜索结果', exact: true }).click()
          await pending.waitFor()
          assert.equal(await search.inputValue(), 'SO-0001')
          assert.equal(documentCalls.length, 0)
          await cancelMobileListSearch(page)
          await page.getByTestId('mobile-role-nav-progress').click()
        } else {
          await page.getByRole('tab', { name: '任务查询', exact: true }).click()
          const panel = page.getByRole('region', { name: '按单据汇总的任务列表', exact: true })
          const toggle = page.getByRole('button', { name: '按单据汇总', exact: true })
          const related = panel.getByRole('group', { name: 'SO-0001 的关联事项', exact: true })
          const documentButton = (region) => region.getByRole('button', { name: 'SO-0001 关联事项', exact: true })
          const pending = related.getByRole('region', { name: '本单待处理', exact: true })
          const history = related.getByRole('region', { name: '本单处理记录', exact: true })
          const pendingTask = pending.getByRole('button', { name: /跟进出货预约/u })
          const backLabel = '返回单据汇总'
          const desktopSearch = page.getByPlaceholder('搜单号、产品、物料')
          const desktopFilters = page.getByRole('dialog', { name: '筛选条件', exact: true })
          const filterTrigger = page.getByRole('button', { name: /^筛选/u }).first()
          const desktopClass = desktopFilters.getByRole('group', { name: '任务分类', exact: true }).getByRole('button', { name: '异常待办', exact: true })
          await desktopSearch.fill('SO-0001')
          await desktopSearch.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('q') === 'SO-0001')
          await filterTrigger.click()
          await desktopClass.click()
          await desktopFilters.getByRole('button', { name: '收起', exact: true }).click()
          await page.waitForURL((url) => url.searchParams.get('lane') === 'exception')
          const onlyIndependent = page.getByRole('button', { name: '仅看独立任务', exact: true })
          await onlyIndependent.waitFor()
          const start = await toggle.boundingBox()
          await toggle.click()
          await panel.waitFor()
          assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
          assert.equal(await onlyIndependent.getAttribute('aria-pressed'), 'false')
          await onlyIndependent.click()
          await page.waitForURL((url) => url.searchParams.get('view') === 'task' && url.searchParams.get('track_search_visible') === 'SO-0001')
          await page.getByRole('button', { name: '仅看独立任务', exact: true, pressed: true }).waitFor()
          assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
          const position = await toggle.boundingBox()
          assert.ok(Math.abs(position.x - start.x) <= 1 && Math.abs(position.y - start.y) <= 1, JSON.stringify({ start, position }))
          await toggle.click()
          await panel.waitFor()
          assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
          assert.equal(await onlyIndependent.getAttribute('aria-pressed'), 'false')
          assert.equal(new URL(page.url()).searchParams.has('tracking'), false)
          assert.equal(await page.getByRole('tab', { name: '按单据', exact: true }).count(), 0)
          await panel.getByRole('table').waitFor()
          assert.equal(await desktopSearch.inputValue(), 'SO-0001')
          assert.equal(new URL(page.url()).searchParams.get('lane'), 'exception', '打开汇总后保留已应用的异常分类')

          const source = documentButton(panel)
          await source.scrollIntoViewIfNeeded()
          const copy = panel.getByRole('button', { name: '复制单号 SO-0001', exact: true })
          const [entryBox, copyBox] = await Promise.all([source.boundingBox(), copy.boundingBox()])
          const copyGap = copyBox.x - entryBox.x - entryBox.width
          assert(copyGap >= 3 && copyGap <= 5 && Math.abs(entryBox.y + entryBox.height / 2 - copyBox.y - copyBox.height / 2) <= 1,
            `桌面短单号与复制同排：${JSON.stringify({ entryBox, copyBox })}`)
          await assertTaskCopy(page, copy, 'SO-0001', { keyboard: true })
          assert.equal(await related.isVisible(), false, '复制单号不打开关联事项')
          assert.equal(await source.getAttribute('aria-expanded'), 'false')
          const sourceElement = await source.elementHandle()
          const before = await source.boundingBox()
          await source.click()
          await pendingTask.waitFor()
          assert.equal(await source.getAttribute('aria-expanded'), 'true')
          assert.equal(await page.getByRole('dialog', { name: '单据关联事项' }).count(), 0)
          await history.getByText('处理结果：已按客户确认日期核对', { exact: true }).waitFor()
          assert.equal(await history.getByText('财务私有处理记录').count(), 0)
          assert.equal(await page.getByRole('dialog', { name: '流程跟踪', exact: true }).count(), 0)
          assert(Math.abs((await sourceElement.boundingBox()).y - before.y) <= 1, '展开时保留单号所在行的位置')
          await page.keyboard.press('Escape')
          await history.waitFor({ state: 'hidden' })
          await source.and(page.locator(':focus')).waitFor()
          await toggle.click()
          await panel.waitFor({ state: 'hidden' })
          await toggle.click()
          await source.click()
          await pendingTask.waitFor()
          await pendingTask.click()
          const taskDetail = page.locator('.erp-task-action-drawer')
          await taskDetail.waitFor()
          await taskDetail.getByRole('tab', { name: '任务详情', selected: true }).waitFor()
          const action = taskDetail.locator('#erp-task-action-step-context')
          await action.getByRole('radio', { name: '完成跟进任务', exact: true }).click()
          await action.locator('textarea').fill(resultText)
          await taskDetail.getByRole('button', { name: '核对并确认', exact: true }).click()
          const submit = taskDetail.getByRole('button', { name: /确认完成/u })
          const [response] = await Promise.all([
            page.waitForResponse((res) => res.url().includes('/rpc/workflow') && res.request().postDataJSON()?.method === 'complete_task_action'),
            submit.click(),
          ])
          const { result } = await response.json()
          assert.equal(result.code, 0, result.message)
          assert.equal(result.data.task.id, 803)
          assert.equal(result.data.task.task_status_key, 'done')
          await taskDetail.getByRole('button', { name: backLabel, exact: true }).last().click()
          await taskDetail.waitFor({ state: 'hidden' })
          await history.getByText(`处理结果：${resultText}`, { exact: true }).waitFor()
          await waitForFiniteAnimations(page, { selector: '.app-panel' })
          await history.locator('[data-task-id="803"] [data-document-task-entry]:focus').waitFor()
          await page.keyboard.press('Escape')
          await related.waitFor({ state: 'hidden' })
          await source.and(page.locator(':focus')).waitFor()
          assert.equal(await desktopSearch.inputValue(), 'SO-0001')
          const groups = documentCalls.filter((call) => call.document_view === 'groups')
            .map(({ method, keyword, lane_key }) => ({ method, keyword, lane: lane_key }))
          assert(groups.some(({ method, keyword, lane }) => method === 'get_task_board' && keyword === 'SO-0001' && lane === 'exception'),
            `桌面单据汇总沿用搜索和异常分类：${JSON.stringify(groups)}`)
          await page.locator('.erp-admin-menu:visible').getByRole('menuitem', { name: '交付进度', exact: true }).click()
        }
        assert.equal(await page.getByRole('tab', { name: '经营统计', exact: true }).count(), 0)
        const drill = page.getByRole('button', { name: mobile ? /SO-0001.*第 1 行进度/u : /^查看交付详情$/u })
        if (mobile) {
          const card = page.locator('.mobile-progress-card').filter({ has: drill })
          await card.waitFor()
          const panel = page.getByTestId('mobile-progress-panel')
          assert.equal(await panel.getByRole('button', { name: '返回整单' }).count(), 0)
          await panel.getByRole('button', { name: /^筛选进度/u }).click()
          const filters = page.getByRole('dialog', { name: '筛选进度', exact: true })
          await filters.getByRole('group', { name: '交付明细状态' }).waitFor()
          assert.equal(await filters.getByRole('group', { name: '查看方式' }).count(), 0, '跟单岗位只显示获准的产品明细')
          await filters.getByRole('button', { name: '关闭筛选' }).click()
          await filters.waitFor({ state: 'hidden' })
          await assertTaskCopy(page, card.getByRole('button', { name: '复制订单号', exact: true }), 'SO-0001')
          await page.getByRole('button', { name: '关闭「订单号已复制」提示', exact: true }).click()
          assert.equal(await page.getByRole('dialog', { name: /交付进度/u }).count(), 0)
          await clickTaskCardContent(card, card.locator('.mobile-progress-line-due'))
        } else {
          const row = details(page).getByRole('radio', { name: /SO-0001.*第 1 行/u })
          await row.click()
          await expect(row).toBeChecked()
          await expect(drill).toBeEnabled()
          await drill.click()
        }
        const orderProgress = mobile ? page.getByRole('dialog', { name: /交付进度/u }) : deliveryModal(page)
        await orderProgress.getByText(mobile ? /剩余待交\s*72 只/u : '72 只', { exact: !mobile }).first().waitFor()
        if (mobile) {
          await orderProgress.locator('.app-panel-footer').getByRole('button', { name: '刷新交付进度', exact: true }).click({ trial: true })
          const deliveryRows = orderProgress.getByRole('list', { name: '本单产品交付明细' }).getByRole('listitem')
          assert.equal(await deliveryRows.count(), 20)
          const tail = orderProgress.locator('.erp-mobile-list-continuation')
          await tail.getByRole('button', { name: '再显示 2 条', exact: true }).click()
          await tail.getByText('继续加载失败', { exact: true }).waitFor()
          assert.equal(await deliveryRows.count(), 20)
          await tail.getByRole('button', { name: '重试', exact: true }).click()
          await tail.getByText('已全部显示', { exact: true }).waitFor()
          assert.equal(await deliveryRows.count(), 22)
          assert.deepEqual(deliveryOffsets, [0, 20, 20])
          await page.goBack()
          await orderProgress.waitFor({ state: 'hidden' })
          assert.equal(await page.getByRole('button', { name: '查看 SO-0001 的关联任务', exact: true }).count(), 0)
          await drill.waitFor()
        }
        await assertNoHorizontalOverflow(page, 'role-progress')
      },
    }
  })
  return [
    ...roleProgressScenarios,
    {
      ...common,
      name: 'unified-sales-interactions',
      path: BUSINESS_ROUTE_PATHS.salesOrders,
      beforeNavigate: async (page) => {
        await page.route('**/rpc/sales_order', (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method === 'list_sales_orders') {
            const sales_orders = orders.filter((row) => !params.keyword || row.order_no.includes(params.keyword))
            return fulfill(route, id, { sales_orders, total: sales_orders.length, status_counts: { active: sales_orders.length } })
          }
          if (method === 'get_sales_order') return fulfill(route, id, { sales_order: orders.find((row) => row.id === params.id) })
          if (method === 'get_delivery_progress') return fulfill(route, id, deliveryData(params))
          return route.fallback()
        })
        await page.route('**/rpc/business', (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!['list_progress', 'get_progress'].includes(method)) return route.fallback()
          const detail = method === 'get_progress'
          const data = progressFixtureData(params, { detail })
          if (detail) {
            data.sections.lines[0].id = 101
          }
          return fulfill(route, id, data)
        })
      },
      verify: async (page) => {
        const search = page.locator('.erp-sales-orders-page input.erp-search-input, .erp-sales-orders-page .erp-search-input input').first()
        await select(page).waitFor()
        await assertControlCursor(page.getByRole('button', { name: '表格工具', exact: true }), 'pointer')
        await search.fill('SO-0001')
        const applied = page.waitForRequest((req) => req.url().endsWith('/rpc/sales_order') &&
          req.postDataJSON()?.params?.keyword === 'SO-0001')
        await search.press('Enter')
        await applied
        await select(page).click()
        assert.equal(await page.getByRole('tab', { name: '交付进度', exact: true }).count(), 0)
        await search.fill('尚未提交的输入')
        await page.getByRole('button', { name: '查看交付进度', exact: true }).click()
        const modal = deliveryModal(page)
        const orderURL = page.url()
        await modal.getByText('72 只', { exact: true }).first().waitFor()
        await modal.getByText('120 套', { exact: true }).first().waitFor()
        assert.equal(await modal.getByRole('button', { name: '在进度看板查看' }).count(), 0)
        assert.equal(await modal.locator('a[href*="/erp/"]').count(), 0)
        await modal.getByRole('button', { name: '刷新', exact: true }).click()
        await modal.getByText('72 只', { exact: true }).first().waitFor()
        await modal.getByRole('button', { name: '关闭', exact: true }).click()
        await modal.waitFor({ state: 'hidden' })
        assert.equal(page.url(), orderURL)
        await select(page).filter({ has: page.getByRole('radio', { checked: true }) }).waitFor()
        assert.equal(await search.inputValue(), '尚未提交的输入', '关闭进度保留输入和当前筛选')
        assert.equal(await page.locator('.erp-sales-orders-page tbody tr[data-row-key="2"]').count(), 0)

        // 看板按订单筛选仍支持直接访问，和销售订单页的交付明细独立验证。
        await page.goto(new URL(`${BUSINESS_ROUTE_PATHS.businessDashboard}?view=orders&display=lines&sales_order_id=1`, orderURL).href)
        await details(page).locator('tbody tr').last().waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 2, '按所选订单读取，排除同客户或同名其他单')
        const first = details(page).locator('tbody tr').first()
        await assertControlCursor(first.getByRole('cell').nth(2), 'pointer')
        assert.match(await first.textContent(), /云朵小熊.*120 只.*48 只.*72 只/u)
        assert.match(await details(page).locator('tbody tr').last().textContent(), /星星挂兔.*120 套.*0 套.*120 套/u)
        await page.screenshot({ path: `${outputDir}/delivery-board-lines-4k.png` })
        await facets(page).getByRole('button', { name: /逾期.*1 条/u }).click()
        await page.waitForURL((url) => url.searchParams.get('delivery_status') === 'overdue')
        await details(page).locator('tbody tr[data-progress-line-id="102"]').waitFor({ state: 'hidden' })
        await details(page).locator('tbody tr[data-progress-line-id="101"]').waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 1)
        await page.getByRole('button', { name: '返回订单交付', exact: true }).click()
        await page.getByRole('table', { name: '订单交付紧凑总览' }).waitFor()
        await page.getByRole('button', { name: /^筛选进度/u }).click()
        await page.getByRole('button', { name: '按产品筛选交付' }).click()
        await page.getByRole('dialog', { name: '筛选进度', exact: true }).waitFor({ state: 'hidden' })
        await details(page).locator('tbody tr').first().waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 1, '切回明细恢复本视图的快捷条件')
        assert.deepEqual(await details(page).locator('th:not(.ant-table-selection-column)').allTextContents(), ['订单与客户', '产品', '交付日期', '订购数量', '实际出货', '剩余待交', '交付状态'])
        const cells = details(page).locator('tbody tr').first().getByRole('cell')
        assert.equal(await cells.count(), 8)
        const drill = page.getByRole('button', { name: '查看交付详情', exact: true })
        await cells.getByText('云朵小熊', { exact: true }).waitFor()
        await details(page).locator('td[data-label="交付日期"]').click()
        await drill.click()
        const dialog = page.getByRole('dialog')
        await dialog.locator('[data-progress-line-selected]').waitFor()
        assert.match(await dialog.textContent(), /SO-0001.*云朵小熊/u)
        await dialog.getByRole('button', { name: '关闭订单进度', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert(await drill.evaluate((node) => node === document.activeElement))
        assert.equal(await page.getByRole('button', { name: '返回销售订单' }).count(), 0)
        assert.equal(new URL(page.url()).searchParams.get('sales_order_id'), '1')
      },
    },
    {
      ...common,
      name: 'delivery-board-pagination-and-recovery',
      path: `${BUSINESS_ROUTE_PATHS.businessDashboard}?view=orders&display=lines`,
      beforeNavigate: async (page) => {
        let first = true
        await page.route('**/rpc/business', (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'list_progress') return route.fallback()
          if (first) {
            first = false
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '查询失败' } } })
          }
          return fulfill(route, id, progressFixtureData(params))
        })
      },
      verify: async (page) => {
        await page.getByRole('button', { name: '重试', exact: true }).click()
        await details(page).locator('tbody tr').first().waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 20)
        await facets(page).getByRole('button', { name: /全部明细.*24 条/u }).waitFor()
        const pager = page.getByRole('navigation', { name: '进度分页', exact: true })
        await pager.getByRole('button', { name: '下一页' }).click()
        await details(page).locator('tbody tr[data-progress-line-id="121"]').waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 4)
        const selectPageSize = async (size) => {
          await pager.locator('.ant-select-selector').click()
          await page.locator('.ant-select-dropdown:visible').getByText(`${size} 条/页`, { exact: true }).click()
        }
        await selectPageSize(50)
        await pager.getByText('第 1-24 条 / 共 24 条', { exact: true }).waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 24)
        await selectPageSize(20)
        await pager.getByText('第 1-20 条 / 共 24 条', { exact: true }).waitFor()
        const table = details(page)
        const orderHeader = table.getByRole('columnheader', { name: '订单与客户', exact: true })
        const productHeader = table.getByRole('columnheader', { name: '产品', exact: true })
        const sorted = (header, direction) => header.and(table.locator(`th[aria-sort="${direction}"]`)).waitFor()
        const firstLine = (id) => table.locator(`tbody tr:first-child[data-progress-line-id="${id}"]`).waitFor()
        // 默认与升序的首行都是 101。只聚焦一次，避免定位器替键盘用户重新聚焦。
        await orderHeader.focus()
        for (const [direction, first] of [['ascending', 101], ['descending', 123]]) {
          await page.keyboard.press('Enter')
          await sorted(orderHeader, direction)
          await firstLine(first)
          assert.equal(await orderHeader.evaluate((node) => node === document.activeElement), true, '排序后表头保持键盘焦点')
        }
        await productHeader.click()
        await sorted(productHeader, 'ascending')
        await productHeader.click()
        await sorted(productHeader, 'descending')
        await productHeader.click()
        await table.locator('th[aria-sort]').waitFor({ state: 'detached' })
        await firstLine(101)
        // 连续输入不等待第一轮渲染，最终仍需展示降序结果。
        await orderHeader.focus()
        await page.keyboard.press('Enter')
        await page.keyboard.press('Enter')
        await sorted(orderHeader, 'descending')
        await firstLine(123)
        assert.equal(await orderHeader.evaluate((node) => node === document.activeElement), true)
        await facets(page).getByRole('button', { name: /待核对.*1 条/u }).click()
        await details(page).locator('tbody tr:only-child[data-progress-line-id="105"]').waitFor()
        const unknownLine = table.locator('tbody tr[data-progress-line-id="105"]')
        const cells = unknownLine.locator('td')
        assert.match(await unknownLine.locator('td[data-label="实际出货"]').textContent(), /待核对/u)
        assert.equal((await unknownLine.locator('td[data-label="剩余待交"]').textContent()).trim(), '—')
        for (const width of [1440, 840, 390]) {
          await page.setViewportSize({ width, height: 900 })
          await assertNoHorizontalOverflow(page, `delivery-board-${width}`)
          const overflow = await cells.evaluateAll((nodes) => nodes.some((el) => el.scrollWidth > el.clientWidth + 1))
          assert.equal(overflow, false, '列内容无需页面横向滚动')
        }
      },
    },
  ]
}
