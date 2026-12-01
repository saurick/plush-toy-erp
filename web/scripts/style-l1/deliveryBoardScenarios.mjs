import path from 'node:path'
import { cancelMobileListSearch, chooseMobileTaskDisplay, mobileSearchPage, scrollMobileTaskListToEnd, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { progressFixtureData } from './businessProgressFixtures.mjs'
import { assertControlCursor } from './controlAffordanceAssertions.mjs'
import { BUSINESS_ROUTE_PATHS } from '../../src/erp/utils/masterDataOrderView.mjs'
import { assertTaskCopy } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function assertMobileDocumentTaskLayout(assert, region, label) {
  const overflow = await region.evaluate((element) => [...element.querySelectorAll('div')]
    .filter((node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1 &&
      ['scroll', 'auto'].includes(getComputedStyle(node).overflowX))
    .map((node) => `${node.className}: ${node.scrollWidth}/${node.clientWidth}px`))
  assert.deepEqual(overflow, [], `${label}需能在手机上纵向读完`)
  assert.equal(await region.getByRole('table').count(), 0, `${label}使用手机列表`)
}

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
  const display = (page, label) => page.locator('[aria-label="交付查看方式"]').getByText(label, { exact: true })
  const details = (page) => page.getByRole('table', { name: '交付明细', exact: true })
  const facets = (page) => page.getByRole('group', { name: '交付明细状态', exact: true })
  const select = (page) => page.locator('.erp-sales-orders-page tbody tr[data-row-key="1"]')
  const deliveryModal = (page) => page.getByRole('dialog', { name: '交付进度', exact: true })
  const deliveryData = ({ id }) => {
    const board = progressFixtureData({ display: 'lines', id })
    return {
      order_id: id,
label: orders.find((order) => order.id === id)?.order_no,
      status: 'active',
customer: '模拟客户 1',
owner: '模拟业务员',
      snapshot_at: board.snapshot_at,
lines: board.rows,
total: board.rows.length,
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
    const extraDocuments = Array.from({ length: 21 }, (_, index) => ({
      ...items[1],
      id: 901 + index,
      task_code: `RW20261120-${1901 + index}`,
      task_name: '核对来料数量与本批次实际收货记录',
      source_type: 'purchase_receipt',
      source_id: 901 + index,
      source_no: `PR20261124WAREHOUSEMOBILE${String(index + 1).padStart(3, '0')}`,
      due_at: null,
    }))
    const documentCalls = []
    return {
      ...common,
      name: mobile ? 'unified-role-progress-mobile' : 'unified-role-progress-desktop',
      path: mobile ? '/m/sales/tasks' : '/erp/task-board',
      customerKey: 'yoyoosun',
      ...(mobile ? {
        hasTouch: true,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        expectedConsoleErrorPatterns: [/\[path=\/m\/sales\/tasks\]: Failed to load resource: the server responded with a status of 503 \(Service Unavailable\).*\/rpc\/workflow:0:0$/u],
      } : {}),
      adminProfile: {
        id: 1,
username: 'style-role-progress-sales',
display_name: '跟单经办',
is_super_admin: false,
        roles: [{ role_key: 'sales' }],
permissions,
        menus: [
          { key: 'business-dashboard', path: BUSINESS_ROUTE_PATHS.businessDashboard, label: '进度看板' },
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
      workflowTaskFixtures: [...items, inaccessible, ...extraDocuments],
      beforeNavigate: async (page) => {
        documentCalls.length = 0
        let failedAppend = false
        await page.route('**/rpc/workflow', (route) => {
          const { method, params = {} } = route.request().postDataJSON()
          if (params.document_view) documentCalls.push({ method, ...params })
          if (mobile && params.document_view === 'groups' && params.document_offset === 20 && !failedAppend) {
            failedAppend = true
            return route.fulfill({ status: 503, json: {} })
          }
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
          if (method === 'get_delivery_progress') return fulfill(route, id, deliveryData(params))
          return route.fallback()
        })
      },
      verify: async (page) => {
        if (mobile) await page.getByTestId('mobile-role-nav-tasks').click()
        else await page.getByRole('tab', { name: '全部任务', exact: true }).click()
        const panel = page.getByRole('region', { name: '按单据汇总的任务列表', exact: true })
        const toggle = page.getByRole('button', { name: '按单据汇总', exact: true })
        const related = page.getByRole('dialog', { name: '单据关联事项', exact: true })
        const documentButton = (region) => region.getByRole('button', { name: 'SO-0001 关联事项', exact: true })
        const pending = related.getByRole('region', { name: '本单待处理', exact: true })
        const history = related.getByRole('region', { name: '本单处理记录', exact: true })
        const pendingTask = pending.getByRole('button', { name: /跟进出货预约/u })
        const backLabel = '返回单据汇总'
        const desktopSearch = page.getByPlaceholder('搜单号、产品、物料')
        const desktopClass = page.getByRole('navigation', { name: '任务分类', exact: true }).getByRole('button', { name: /^异常处理/u })
        const selectedClass = desktopClass.and(page.locator('[aria-pressed="true"]'))
        if (!mobile) {
          await desktopSearch.fill('SO-0001')
          await desktopSearch.press('Enter')
          await page.waitForURL((url) => url.searchParams.get('q') === 'SO-0001')
          await desktopClass.click()
          await selectedClass.waitFor()
        }
        const toolbar = page.getByTestId('mobile-task-list-toolbar')
        const toolbarHeight = mobile ? (await toolbar.boundingBox()).height : null
        if (mobile) {
          assert.equal(await toggle.count(), 0, '显示方式留在筛选面板')
          await chooseMobileTaskDisplay(page, '按单据汇总')
        } else await toggle.click()
        await panel.waitFor()
        if (!mobile) assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
        assert.equal(await page.getByRole('tab', { name: '按单据', exact: true }).count(), 0)
        if (mobile) {
          const cards = panel.getByRole('list', { name: '单据及独立事项', exact: true })
          const rows = cards.locator(':scope > li')
          await rows.nth(19).waitFor()
          assert.equal(await rows.count(), 20)
          assert(Math.abs((await toolbar.boundingBox()).height - toolbarHeight) <= 1, '切换显示方式不增加顶栏高度')
          assert.equal(await panel.getByRole('navigation', { name: '单据汇总分页' }).count(), 0)
          assert.equal(await panel.getByRole('button', { name: '下一页', exact: true }).count(), 0)
          await scrollMobileTaskListToEnd(page)
          const retry = panel.getByRole('button', { name: '重试', exact: true })
          await retry.waitFor()
          assert.equal(await rows.count(), 20, '追加失败保留已经读取的卡片')
          await retry.click()
          await documentButton(panel).waitFor()
          assert.equal(await rows.count(), 22)
          assert.equal(documentCalls.find(({ document_offset: offset }) => offset === 20)?.role_key, 'sales')
          for (const width of [390, 320]) {
            await page.setViewportSize({ width, height: 844 })
            await assertMobileDocumentTaskLayout(assert, panel, `单据汇总 ${width}px`)
          }
        } else {
          await panel.getByRole('table').waitFor()
          assert.equal(await desktopSearch.inputValue(), 'SO-0001')
          assert(await selectedClass.isVisible(), '打开汇总后保留已应用的异常分类')
        }

        const source = documentButton(panel)
        await source.scrollIntoViewIfNeeded()
        const copy = panel.getByRole('button', { name: '复制单号 SO-0001', exact: true })
        const [entryBox, copyBox] = await Promise.all([source.boundingBox(), copy.boundingBox()])
        const copyGap = copyBox.x - entryBox.x - entryBox.width
        assert(copyGap >= 3 && copyGap <= 5 && Math.abs(entryBox.y + entryBox.height / 2 - copyBox.y - copyBox.height / 2) <= 1,
          `短单号与复制同排：${JSON.stringify({ entryBox, copyBox })}`)
        if (mobile) assert(copyBox.width >= 44 && copyBox.height >= 44, '手机短单号复制的触区至少 44px')
        await assertTaskCopy(page, copy, 'SO-0001', { keyboard: !mobile })
        assert.equal(await related.isVisible(), false, '复制单号不打开关联事项')
        assert.equal(await source.getAttribute('aria-haspopup'), 'dialog')
        const sourceElement = await source.elementHandle()
        const before = await source.boundingBox()
        await source.click()
        await pendingTask.waitFor()
        await history.getByText('处理结果：已按客户确认日期核对', { exact: true }).waitFor()
        assert.equal(await history.getByText('财务私有处理记录').count(), 0)
        assert.equal(await page.getByRole('dialog', { name: '流程跟踪', exact: true }).count(), 0)
        assert(Math.abs((await sourceElement.boundingBox()).y - before.y) <= 1, '展开时保留单号所在行的位置')
        if (mobile) await assertMobileDocumentTaskLayout(assert, related, '展开后手机单据汇总 320px')
        await page.screenshot({ path: path.join(outputDir, `${mobile ? 'mobile' : 'desktop'}-document-summary-expanded.png`) })
        await page.keyboard.press('Escape')
        await history.waitFor({ state: 'hidden' })
        await source.and(page.locator(':focus')).waitFor()
        if (mobile) await chooseMobileTaskDisplay(page, '按任务')
        else await toggle.click()
        await panel.waitFor({ state: 'hidden' })
        if (mobile) await chooseMobileTaskDisplay(page, '按单据汇总')
        else await toggle.click()
        await source.click()
        await pendingTask.waitFor()
        await pendingTask.click()
        const taskDetail = mobile ? page.getByTestId('mobile-task-detail-screen') : page.locator('.erp-task-action-drawer')
        await taskDetail.waitFor()
        await taskDetail.getByRole('button', { name: mobile ? '选择处理方式' : '任务办理', exact: true }).click()
        const action = mobile ? page.getByTestId('mobile-task-action-screen') : taskDetail.locator('#erp-task-action-step-action')
        if (!mobile) await action.getByRole('radio', { name: '完成跟进任务', exact: true }).click()
        await action.locator('textarea').fill(resultText)
        if (!mobile) await taskDetail.getByRole('button', { name: '核对并确认', exact: true }).click()
        const submit = mobile ? action.locator('button[type="submit"]') : taskDetail.getByRole('button', { name: /确认完成/u })
        const [response] = await Promise.all([
          page.waitForResponse((res) => res.url().includes('/rpc/workflow') && res.request().postDataJSON()?.method === 'complete_task_action'),
          submit.click(),
        ])
        const { result } = await response.json()
        assert.equal(result.code, 0, result.message)
        assert.equal(result.data.task.id, 803)
        assert.equal(result.data.task.task_status_key, 'done')
        const receipt = mobile ? page.getByTestId('mobile-task-receipt-screen') : taskDetail
        await receipt.getByRole('button', { name: backLabel, exact: true }).last().click()
        await taskDetail.waitFor({ state: 'hidden' })
        await history.getByText(`处理结果：${resultText}`, { exact: true }).waitFor()
        await waitForFiniteAnimations(page, { selector: '.ant-drawer' })
        if (!mobile) {
          const focus = await related.evaluate((node) => ({
            inside: document.activeElement?.closest('.ant-drawer') === node.closest('.ant-drawer'),
            tag: document.activeElement?.tagName,
            layer: document.activeElement?.closest('.ant-drawer')?.className,
          }))
          assert(focus.inside, `桌面回执返回关联事项后恢复抽屉内焦点：${JSON.stringify(focus)}`)
        }
        await page.keyboard.press('Escape')
        await related.waitFor({ state: 'hidden' })
        await source.and(page.locator(':focus')).waitFor()
        if (mobile) {
          const searchPage = mobileSearchPage(page)
          const search = searchPage.getByPlaceholder('搜任务或单号')
          await submitMobileListSearch(page, search, '没有匹配的单据')
          await searchPage.getByText('没有符合条件的任务', { exact: true }).waitFor()
          await submitMobileListSearch(page, search, 'SO-0001')
          await documentButton(searchPage).waitFor()
          assert.equal(await search.inputValue(), 'SO-0001')
          const filter = page.getByRole('dialog', { name: '筛选任务', exact: true })
          await searchPage.getByTestId('mobile-task-list-filter-trigger').click()
          await filter.getByRole('group', { name: '单据类型', exact: true }).getByRole('button', { name: '销售订单', exact: true }).click()
          await filter.getByRole('button', { name: '关闭筛选', exact: true }).click()
          await documentButton(searchPage).waitFor()
          await chooseMobileTaskDisplay(page, '按任务', searchPage)
          await searchPage.getByText('确认包装规格', { exact: true }).waitFor()
          assert.equal(await search.inputValue(), 'SO-0001')
          await chooseMobileTaskDisplay(page, '按单据汇总', searchPage)
          await documentButton(searchPage).click()
          await related.getByRole('region', { name: '本单处理记录', exact: true }).getByText(`处理结果：${resultText}`, { exact: true }).waitFor()
          assert(documentCalls.some((call) => call.method === 'list_role_tasks' && call.keyword === 'SO-0001' && call.view_key === 'todo' && call.source_type === 'sales_order'))
          await page.keyboard.press('Escape')
          await related.waitFor({ state: 'hidden' })
          await cancelMobileListSearch(page)
          await page.getByTestId('mobile-role-nav-progress').click()
        } else {
          assert.equal(await desktopSearch.inputValue(), 'SO-0001')
          const groups = documentCalls.filter((call) => call.document_view === 'groups')
            .map(({ method, keyword, lane_key }) => ({ method, keyword, lane: lane_key }))
          assert(groups.some(({ method, keyword, lane }) => method === 'get_task_board' && keyword === 'SO-0001' && lane === 'exception'),
            `桌面单据汇总沿用搜索和异常分类：${JSON.stringify(groups)}`)
          await page.locator('.erp-admin-menu:visible').getByRole('menuitem', { name: '进度看板', exact: true }).click()
        }
        assert.equal(await page.getByRole('tab', { name: '经营统计', exact: true }).count(), 0)
        const drill = (mobile ? page : details(page)).getByRole('button', { name: mobile ? /SO-0001.*第 1 行进度/u : /查看进度：SO-0001.*第 1 行/u })
        await drill.click()
        const orderProgress = mobile ? page.getByRole('dialog', { name: /交付进度/u }) : deliveryModal(page)
        await orderProgress.getByText(mobile ? /剩余待交\s*72 只/u : '72 只', { exact: !mobile }).waitFor()
        if (mobile) {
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
        await deliveryModal(page).getByRole('button', { name: '在进度看板查看', exact: true }).click()
        await page.waitForURL((url) => url.pathname === BUSINESS_ROUTE_PATHS.businessDashboard &&
          url.searchParams.get('sales_order_id') === '1' && url.searchParams.get('display') === 'lines')
        await details(page).locator('tbody tr').last().waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 2, '按所选订单读取，排除同客户或同名其他单')
        const first = details(page).locator('tbody tr').first()
        await assertControlCursor(first.getByRole('cell').nth(2), 'auto')
        assert.match(await first.textContent(), /云朵小熊.*120 只.*48 只.*72 只/u)
        assert.match(await details(page).locator('tbody tr').last().textContent(), /星星挂兔.*120 套.*0 套.*120 套/u)
        await page.screenshot({ path: `${outputDir}/delivery-board-lines-4k.png` })
        await facets(page).getByRole('button', { name: /逾期.*1 条/u }).click()
        await page.waitForURL((url) => url.searchParams.get('delivery_status') === 'overdue')
        await details(page).locator('tbody tr[data-progress-line-id="102"]').waitFor({ state: 'hidden' })
        await details(page).locator('tbody tr[data-progress-line-id="101"]').waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 1)
        await display(page, '整单').click()
        await page.getByRole('table', { name: '订单交付紧凑总览' }).waitFor()
        await display(page, '产品明细').click()
        await details(page).locator('tbody tr').first().waitFor()
        assert.equal(await details(page).locator('tbody tr').count(), 1, '切回明细恢复本视图的快捷条件')
        assert.deepEqual(await details(page).locator('th').allTextContents(), ['订单 / 客户', '产品', '交付日期', '订购数量', '实际出货', '剩余待交', '交付状态', '操作'])
        const cells = details(page).locator('tbody tr').first().getByRole('cell')
        const drill = cells.last().getByRole('button', { name: /查看进度：SO-0001.*第 1 行/u })
        await drill.waitFor()
        const date = cells.nth(2)
        await date.click()
        const dialog = page.getByRole('dialog')
        assert.equal(await dialog.isVisible(), false)
        await date.dblclick()
        await dialog.locator('[data-progress-line-selected]').waitFor()
        assert.match(await dialog.textContent(), /SO-0001.*云朵小熊/u)
        await dialog.getByRole('button', { name: '返回进度看板', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert(await drill.evaluate((node) => node === document.activeElement))
        await page.getByRole('button', { name: '返回销售订单', exact: true }).click()
        await page.waitForURL((url) => url.pathname === BUSINESS_ROUTE_PATHS.salesOrders)
        await select(page).filter({ has: page.getByRole('radio', { checked: true }) }).waitFor()
        assert.equal(await search.inputValue(), '尚未提交的输入', '返回保留输入但未替换已提交的筛选词')
        assert.equal(await page.locator('.erp-sales-orders-page tbody tr[data-row-key="2"]').count(), 0)
        await page.getByRole('button', { name: '查看交付进度', exact: true }).click()
        await deliveryModal(page).getByRole('button', { name: '在进度看板查看', exact: true }).click()
        await details(page).waitFor()
        await page.goBack()
        await select(page).filter({ has: page.getByRole('radio', { checked: true }) }).waitFor()
        assert.equal(await search.inputValue(), '尚未提交的输入')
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
        await details(page).getByRole('button', { name: '按订单号升序排列' }).press('Enter')
        await details(page).locator('tbody tr:first-child[data-progress-line-id="101"]').waitFor()
        await details(page).getByRole('button', { name: '按订单号降序排列' }).press('Enter')
        await details(page).locator('tbody tr:first-child[data-progress-line-id="123"]').waitFor()
        await details(page).getByRole('button', { name: '按产品升序排列' }).click()
        await details(page).locator('th[aria-sort="ascending"]').getByText('产品', { exact: true }).waitFor()
        await details(page).getByRole('button', { name: '按产品降序排列' }).click()
        await details(page).getByRole('button', { name: '恢复默认排序' }).click()
        await details(page).locator('tbody tr:first-child[data-progress-line-id="101"]').waitFor()
        await facets(page).getByRole('button', { name: /待核对.*1 条/u }).click()
        await details(page).locator('tbody tr:only-child[data-progress-line-id="105"]').waitFor()
        const cells = details(page).locator('tbody tr').first().locator('td')
        assert.match(await cells.nth(4).textContent(), /待核对/u)
        assert.equal((await cells.nth(5).textContent()).trim(), '—')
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
