import { checkToolbarInsets } from './businessTableAssertions.mjs'
import { RpcErrorCode } from '../../src/common/consts/errorCodes.generated.js'
import { assertInViewport } from './pageLayoutViewport.mjs'
import { createDashboardTaskScenarios } from './dashboardTaskScenarios.mjs'
import { createTaskTrackingScenarios } from './taskTrackingScenarios.mjs'
import { createBusinessProgressScenarios } from './businessProgressScenarios.mjs'
import { progressFixtureData } from './businessProgressFixtures.mjs'
import { assertStickyToolbarSurfaces } from './businessListStickyScenarios.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

async function verifyTaskViewKeyboardRecovery(page, assert) {
  const tabs = page.getByRole('tablist', { name: '待办显示方式', exact: true })
  const list = tabs.getByRole('tab', { name: '列表', exact: true })
  const calendarTab = tabs.getByRole('tab', { name: '日历', exact: true })
  const calendar = page.getByRole('region', { name: '待办日历', exact: true })
  const pager = page.locator('.erp-task-pagination')
  const rows = page.locator('.erp-work-center-table tr[data-row-key]')
  const waitForList = async () => {
    await pager.getByText('第 51-100 条 / 共 105 条', { exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelectorAll('.erp-work-center-table tr[data-row-key]').length === 50)
    await page.locator('.erp-task-board-lanes[aria-busy="false"]').waitFor()
  }
  const search = page.getByPlaceholder('搜单号、产品、物料', { exact: true })
  await search.fill('核对')
  // 路由先于请求更新。等到本次查询返回并恢复分页，再切换每页条数。
  const result = page.waitForResponse((response) => {
    if (!response.url().endsWith('/rpc/workflow') || response.request().method() !== 'POST') return false
    const { method, params } = response.request().postDataJSON()
    return method === 'get_task_board' && params?.keyword === '核对' && params.limit === 20 && params.offset === 0
  })
  await search.press('Enter')
  await page.waitForURL((url) => url.searchParams.get('q') === '核对')
  const response = await result
  assert.equal(response.ok(), true)
  assert.equal((await response.json()).result.code, 0)
  await page.locator('.erp-task-board-lanes[aria-busy="false"]').waitFor()
  await pager.getByText('第 1-20 条 / 共 105 条', { exact: true }).waitFor()
  await waitForFiniteAnimations(page, { selector: '.erp-task-pagination' })
  await pager.locator('.ant-select-selector').click()
  await page.locator('.ant-select-dropdown:visible').getByText('50 条/页', { exact: true }).click()
  await pager.getByText('第 1-50 条 / 共 105 条', { exact: true }).waitFor()
  await pager.getByRole('button', { name: '下一页', exact: true }).click()
  await waitForList()
  const originalRows = await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.rowKey))
  const originalQuery = Object.fromEntries(new URL(page.url()).searchParams)
  const originalTabs = await tabs.elementHandle()
  const verifyQuery = () => {
    for (const [key, value] of Object.entries(originalQuery)) assert.equal(new URL(page.url()).searchParams.get(key), value, `切换视图保留查询条件 ${key}`)
  }
  await list.focus()
  for (const [key, layout] of [['ArrowRight', 'calendar'], ['ArrowLeft', 'list'], ['End', 'calendar'], ['Home', 'list']]) {
    await page.keyboard.press(key)
    if (layout === 'calendar') await calendar.waitFor()
    else await waitForList()
    const selected = layout === 'calendar' ? calendarTab : list
    const other = layout === 'calendar' ? list : calendarTab
    assert.equal(await selected.getAttribute('aria-selected'), 'true', `${key} 选中对应视图`)
    assert.equal(await selected.getAttribute('tabindex'), '0')
    assert.equal(await other.getAttribute('tabindex'), '-1')
    assert(await selected.evaluate((node) => node === document.activeElement), `${key} 将焦点移到选中页签`)
    assert(await originalTabs.evaluate((node) => node.isConnected), '键盘切换保留同一个页签条')
    assert.equal(new URL(page.url()).searchParams.get('layout'), layout === 'calendar' ? 'calendar' : null)
    verifyQuery()
  }
  await originalTabs.dispose()
  await page.keyboard.press('Tab')
  assert.equal(await tabs.evaluate((node) => node.contains(document.activeElement)), false, 'Tab 键离开页签组，不重复停在未选中项')
  await list.focus()
  const focus = await list.evaluate((node) => ({ visible: node.matches(':focus-visible'), style: getComputedStyle(node).outlineStyle, width: parseFloat(getComputedStyle(node).outlineWidth) }))
  assert(focus.visible && focus.style !== 'none' && focus.width > 0, `键盘焦点可见：${JSON.stringify(focus)}`)
  await calendarTab.click()
  await calendar.waitFor()
  const calendarURL = page.url()
  await page.reload()
  await calendar.waitFor()
  assert.equal(page.url(), calendarURL, '刷新保留日历视图与列表查询条件')
  assert.equal(await calendarTab.getAttribute('aria-selected'), 'true')
  assert.equal(await search.inputValue(), '核对')
  await list.click()
  await waitForList()
  assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.rowKey)), originalRows, '日历返回后恢复原页记录')
  const listURL = page.url()
  await page.reload()
  await waitForList()
  assert.equal(page.url(), listURL, '刷新保留列表页码、每页条数和搜索条件')
  assert.equal(await list.getAttribute('aria-selected'), 'true')
  assert.equal(new URL(page.url()).searchParams.get('layout'), null)
  assert.equal(await search.inputValue(), '核对')
  assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.rowKey)), originalRows, '列表刷新后恢复同一页记录')
}

async function verifySeparatedPanels(page, assert, selector = '.erp-work-center-results') {
  await page.locator('.erp-admin-content').evaluate((node) => { node.scrollTop = 0 })
  const metrics = await page.locator(selector).evaluate((results) => {
    const region = results.closest('[data-page-table-region]')
    const toolbar = region.querySelector('[data-page-table-toolbar]')
    const toolbarPanel = toolbar.matches('.ant-card') ? toolbar : toolbar.querySelector('.ant-card')
    const toolbarRect = toolbarPanel.getBoundingClientRect()
    const resultsRect = results.getBoundingClientRect()
    const gap = resultsRect.top - toolbarRect.bottom
    const gapElement = document.elementFromPoint(resultsRect.left + resultsRect.width / 2, toolbarRect.bottom + gap / 2)
    return {
      gap,
      expectedGap: parseFloat(getComputedStyle(region).getPropertyValue('--erp-page-gap')),
      gapBackground: getComputedStyle(gapElement).backgroundColor,
      gapInsideCard: Boolean(gapElement.closest('.ant-card')),
      leftDifference: Math.abs(resultsRect.left - toolbarRect.left),
      rightDifference: Math.abs(resultsRect.right - toolbarRect.right),
      borders: [toolbarPanel, ...(results.matches('.erp-workflow-tracking-layout')
        ? [results.querySelector(':scope > .erp-workflow-tracking-list'), results.querySelector(':scope > .erp-workflow-tracking-pane')]
        : results.matches('.workflow-exceptions__workspace')
          ? [results.querySelector('.workflow-exceptions__list'), results.querySelector('.workflow-exceptions__record')]
          : [results])].map((node) => ({
        width: parseFloat(getComputedStyle(node).borderTopWidth),
        radius: parseFloat(getComputedStyle(node).borderTopLeftRadius),
      })),
    }
  })
  assert(metrics.gap > 0 && Math.abs(metrics.gap - metrics.expectedGap) <= 1, `查询与结果沿用业务页间距：${JSON.stringify(metrics)}`)
  assert.equal(metrics.gapInsideCard, false, '分区间隙不应留在同一张卡片内')
  assert.equal(metrics.gapBackground, 'rgba(0, 0, 0, 0)', '分区间隙透出页面底色')
  assert(metrics.leftDifference <= 1 && metrics.rightDifference <= 1, `查询与结果边缘对齐：${JSON.stringify(metrics)}`)
  assert(metrics.borders.every((border) => border.width > 0 && border.radius > 0), '查询与结果分别保留面板边框与圆角')
}

async function verifyStickyTable(page, assert) {
  await page.locator('.erp-work-center-table .ant-table-sticky-holder').waitFor()
  await page.locator('.erp-admin-content').evaluate((node) => { node.scrollTop = 260 })
  await page.waitForFunction(() => {
    const table = document.querySelector('.erp-work-center-table')
    const region = table?.closest('[data-page-table-region]')
    const root = region?.closest('.erp-admin-content')
    const toolbar = region?.querySelector('[data-page-table-toolbar]')
    const header = table?.querySelector('.ant-table-sticky-holder')
    const cells = [...(table?.querySelector('.ant-table-body tr.ant-table-row')?.cells || [])]
    const headers = [...(header?.querySelectorAll('th') || [])]
    const aligned = cells.length > 0 && cells.length === headers.length && headers.every((node, index) => {
      const heading = node.getBoundingClientRect()
      const cell = cells[index].getBoundingClientRect()
      return Math.abs(heading.left - cell.left) <= 1 && Math.abs(heading.width - cell.width) <= 1
    })
    if (!root || !toolbar || !header || !aligned) return false
    const toolbarBox = toolbar.getBoundingClientRect()
    return root.scrollTop > 50 &&
      Math.abs(toolbarBox.top - root.getBoundingClientRect().top) <= 1 &&
      Math.abs(header.getBoundingClientRect().top - toolbarBox.bottom) <= 1
  })
  await assertInViewport(page.locator('[data-page-table-toolbar]'), '工作中心滚动后工具栏')
  const metrics = await page.locator('.erp-work-center-table').evaluate((table) => {
    const region = table.closest('[data-page-table-region]')
    const toolbar = region.querySelector('[data-page-table-toolbar]')
    const root = region.closest('.erp-admin-content')
    const card = table.closest('.erp-work-center-results')
    const body = table.querySelector('.ant-table-body')
    const cells = [...body.querySelector('tr.ant-table-row').cells].map((node) => node.getBoundingClientRect())
    const headers = [...table.querySelectorAll('.ant-table-sticky-holder th')].map((node) => node.getBoundingClientRect())
    return {
      scrollTop: root.scrollTop,
      toolbarTop: toolbar.getBoundingClientRect().top,
      rootTop: root.getBoundingClientRect().top,
      leftGap: table.getBoundingClientRect().left - card.getBoundingClientRect().left,
      rightGap: card.getBoundingClientRect().right - table.getBoundingClientRect().right,
      aligned: headers.length === cells.length && headers.every((header, index) =>
        Math.abs(header.left - cells[index].left) <= 1 && Math.abs(header.width - cells[index].width) <= 1),
      bodyHeight: body.clientHeight,
      bodyScrollHeight: body.scrollHeight,
      horizontalOverflow: body.scrollWidth - body.clientWidth,
      scrollButtonsInToolbar: Boolean(toolbar.querySelector('[data-table-scroll-toolbar] .app-table-scroll-buttons')),
      overflow: document.documentElement.scrollWidth - innerWidth,
    }
  })
  assert(metrics.scrollTop > 50, JSON.stringify(metrics))
  assert(Math.abs(metrics.toolbarTop - metrics.rootTop) <= 1, JSON.stringify(metrics))
  assert(metrics.leftGap <= 1 && metrics.rightGap <= 1, JSON.stringify(metrics))
  assert(metrics.aligned && metrics.overflow <= 1, JSON.stringify(metrics))
  assert(metrics.bodyScrollHeight <= metrics.bodyHeight + 1, '任务表应沿用页面纵向滚动')
  if (metrics.horizontalOverflow > 1) assert(metrics.scrollButtonsInToolbar, '横向查看按钮应保留在吸顶工具栏内')
  await assertStickyToolbarSurfaces(page, true)
}

export function createWorkCenterTableScenarios(deps) {
  const { assert, path, outputDir } = deps
  const base = createDashboardTaskScenarios(deps).find((item) => item.name === 'erp-task-board-desktop')
  const tasks = Array.from({ length: 105 }, (_, index) => ({
    ...base.workflowTaskFixtures[0],
    id: 94000 + index,
    task_code: `STYLE-TABLE-${index}`,
    task_name: `核对出货资料与数量 ${index + 1}`,
    source_no: `SHIP-TABLE-${index}`,
    due_at: null,
  }))
  const taskScenarios = ['tasks-light', 'tasks-dark', 'risk'].map((kind) => ({
    ...base,
    name: `work-center-table-${kind}`,
    path: kind === 'risk' ? '/erp/task-board?view=risk' : '/erp/task-board?mode=todo&lane=actionable',
    themeMode: kind === 'tasks-dark' ? 'dark' : 'light',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    effectiveSession: { ...base.effectiveSession, actions: [...base.effectiveSession.actions, 'erp.workbench.read'] },
    workflowTaskFixtures: kind === 'risk' ? tasks.map((task) => ({ ...task, urge_count: 1 })) : tasks,
    verify: async (page) => {
      const rows = page.locator('.erp-work-center-table tr[data-row-key]')
      await rows.first().waitFor()
      const pager = page.locator('.erp-task-pagination')
      await pager.getByText('第 1-20 条 / 共 105 条', { exact: true }).waitFor()
      await assertInViewport(page.locator('[data-page-table-toolbar]'), '工作中心长列表工具栏', { initial: true })
      assert.equal(await rows.count(), 20)
      await verifySeparatedPanels(page, assert)
      for (const size of [50, 100]) {
        let releaseRead
        const heldRead = new Promise((resolve) => { releaseRead = resolve })
        const delayWorkbenchRead = async (route) => {
          const body = route.request().postDataJSON()
          if (body?.method === 'get_workbench' && body.params?.limit === 50) await heldRead
          return route.fallback()
        }
        const holdRead = kind === 'risk' && size === 50
        if (holdRead) await page.route('**/rpc/workflow', delayWorkbenchRead)
        await pager.locator('.ant-select-selector').click()
        const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option-content')
        await options.first().waitFor({ state: 'visible' })
        await waitForFiniteAnimations(page, { selector: '.ant-select-dropdown' })
        assert.deepEqual(await options.allTextContents(), ['20 条/页', '50 条/页', '100 条/页'])
        const geometry = await options.evaluateAll((nodes) => nodes.map((node) => ({
          height: node.getBoundingClientRect().height,
          lineHeight: Number.parseFloat(getComputedStyle(node).lineHeight),
          overflow: node.scrollWidth - node.clientWidth,
        })))
        assert(geometry.every((item) => item.height <= item.lineHeight + 1 && item.overflow <= 1), '页数选项应保持单行')
        const read = page.waitForRequest((request) => {
          if (!request.url().endsWith('/rpc/workflow')) return false
          const body = request.postDataJSON()
          return body?.method === (kind === 'risk' ? 'get_workbench' : 'get_task_board') && body.params.limit === size && body.params.offset === 0
        })
        await page.locator('.ant-select-dropdown:visible').getByText(`${size} 条/页`, { exact: true }).click()
        await read
        if (holdRead) {
          try {
            await pager.getByRole('status').getByText('正在加载任务…', { exact: true }).waitFor()
            assert.equal(await rows.count(), 20, '读取新条数期间保留原页记录')
            assert.equal(await pager.locator('.ant-select-selection-item').innerText(), '20 条/页', '读取期间条数仍对应当前记录')
            assert(await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled())
          } finally {
            releaseRead()
          }
        }
        await pager.getByText(`第 1-${size} 条 / 共 105 条`, { exact: true }).waitFor()
        if (holdRead) await page.unroute('**/rpc/workflow', delayWorkbenchRead)
        await page.waitForFunction((expected) => document.querySelectorAll('.erp-work-center-table tr[data-row-key]').length === expected, size)
        assert.equal(await rows.count(), size)
      }
      await page.screenshot({ path: path.join(outputDir, `work-center-${kind}-100-rows.png`) })
      await pager.getByRole('button', { name: '下一页', exact: true }).click()
      await pager.getByText('第 101-105 条 / 共 105 条', { exact: true }).waitFor()
      assert.equal(await rows.count(), 5)
      assert.equal(await pager.getByRole('button', { name: '下一页', exact: true }).isDisabled(), true)
      await pager.locator('.ant-select-selector').click()
      await page.locator('.ant-select-dropdown:visible').getByText('20 条/页', { exact: true }).click()
      await pager.getByText('第 1-20 条 / 共 105 条', { exact: true }).waitFor()
      assert.equal(await pager.getByRole('button', { name: '上一页', exact: true }).isDisabled(), true)
      if (kind === 'tasks-light' || kind === 'risk') {
        let failNext = true
        const rejectReadOnce = async (route) => {
          const body = route.request().postDataJSON()
          if (failNext && body?.method === (kind === 'risk' ? 'get_workbench' : 'get_task_board') && body.params?.limit === 50) {
            failNext = false
            return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: RpcErrorCode.INTERNAL, message: '任务列表暂时无法读取', data: {} } } })
          }
          return route.fallback()
        }
        await page.route('**/rpc/workflow', rejectReadOnce)
        await pager.locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible').getByText('50 条/页', { exact: true }).click()
        await page.locator('.ant-alert').filter({ hasText: kind === 'risk' ? '风险任务加载失败' : '任务管理加载失败' }).waitFor()
        await pager.getByRole('status').getByText('任务加载失败', { exact: true }).waitFor()
        if (kind === 'risk') {
          assert.equal(await rows.count(), 20, '失败保留上次成功读取的记录')
          assert.equal(await pager.locator('.ant-select-selection-item').innerText(), '20 条/页')
        }
        await page.getByRole('button', { name: '重新加载', exact: true }).click()
        await pager.getByText('第 1-50 条 / 共 105 条', { exact: true }).waitFor()
        await page.waitForFunction(() => document.querySelectorAll('.erp-work-center-table tr[data-row-key]').length === 50)
        await page.unroute('**/rpc/workflow', rejectReadOnce)
        await pager.locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible').getByText('20 条/页', { exact: true }).click()
        await pager.getByText('第 1-20 条 / 共 105 条', { exact: true }).waitFor()
      }
      if (kind !== 'risk') {
        const sameRow = await page.locator('.erp-task-board-controls').evaluate((node) => {
          const toggle = node.querySelector('[aria-label="待办显示方式"]').getBoundingClientRect()
          const search = node.querySelector('.erp-business-operation-panel__search').getBoundingClientRect()
          return Math.abs(toggle.y + toggle.height / 2 - search.y - search.height / 2) <= 1
        })
        assert(sameRow, '列表与日历应和搜索同排')
      }
      await verifySeparatedPanels(page, assert)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, `work-center-table-${kind}-top.png`) })
      await verifyStickyTable(page, assert)
      await page.screenshot({ path: path.join(outputDir, `work-center-table-${kind}-scrolled.png`) })
      await page.setViewportSize({ width: 900, height: 760 })
      await verifySeparatedPanels(page, assert)
      await verifyStickyTable(page, assert)
      await page.locator('.erp-work-center-table .ant-table-body').evaluate((node) => { node.scrollLeft = node.scrollWidth })
      await verifyStickyTable(page, assert)
      await page.setViewportSize({ width: 700, height: 800 })
      await page.locator('.erp-work-center-table .ant-table-sticky-holder').waitFor({ state: 'detached' })
      await verifySeparatedPanels(page, assert)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      await page.setViewportSize({ width: 1920, height: 440 })
      await page.locator('.erp-work-center-table .ant-table-sticky-holder').waitFor({ state: 'detached' })
      await page.setViewportSize({ width: 1920, height: 1080 })
      await page.locator('.erp-admin-content').evaluate((node) => { node.scrollTop = 0 })
      if (kind !== 'risk') {
        const switchSelector = '[aria-label="待办显示方式"]'
        await verifyMobileNavigationMotion(page, assert, switchSelector, 1)
        await page.locator('.workflow-task-calendar').waitFor()
        await verifySeparatedPanels(page, assert)
        await verifyMobileNavigationMotion(page, assert, switchSelector, 0, true)
        await verifyStickyTable(page, assert)
        await verifyTaskViewKeyboardRecovery(page, assert)
      }
    },
  }))
  const tracking = createTaskTrackingScenarios(deps)[0]
  const progress = createBusinessProgressScenarios(deps).find(({ name }) => name === 'erp-business-dashboard-desktop')
  return [
    ...taskScenarios,
    {
      ...taskScenarios[0],
      name: 'work-center-table-operation-rail',
      adminProfile: { erp_preferences: { appearance: { listOperationLayout: 'side' } } },
      verify: async (page) => {
        const rail = page.locator('[data-erp-list-operation-rail]')
        await rail.waitFor()
        await page.locator('.erp-work-center-table tr[data-row-key]').first().waitFor()
        const geometry = () => rail.evaluate((node) => {
          const header = node.closest('[data-page-table-region]').querySelector('.ant-table-sticky-holder')
          const rect = node.getBoundingClientRect()
          const table = header.getBoundingClientRect()
          return { width: rect.width, gap: table.left - rect.right, top: rect.top, tableTop: table.top }
        })
        await waitForFiniteAnimations(page)
        const panel = await geometry()
        assert.equal(panel.width, 246)
        assert(panel.gap >= 0 && panel.gap <= 8 && Math.abs(panel.top - panel.tableTop) <= 1)
        assert.equal(await rail.locator('.erp-list-operation-rail__control').count(), 0)
        const pane = page.locator('.erp-admin-content')
        const top = await pane.evaluate((node) => {
          node.scrollTop = 260
          return node.getBoundingClientRect().top
        })
        await waitForFiniteAnimations(page)
        const scrolled = await geometry()
        assert(await pane.evaluate((node) => node.scrollTop > 200), '任务列表产生实际滚动')
        assert(Math.abs(scrolled.top - top) <= 1 && Math.abs(scrolled.tableTop - top) <= 1,
          '操作区和任务表头均贴合滚动区顶部')
        assert.equal(scrolled.width, 246)
      },
    },
    {
      ...tracking,
      name: 'work-center-table-tracking',
      path: '/erp/task-board?tracking=visible&view=task',
      beforeNavigate: async (page) => {
        await tracking.beforeNavigate(page)
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (!['list_tracking', 'get_tracking', 'get_task_handling_chain', 'get_task'].includes(method)) return route.fallback()
          if (params.record_type === 'flow') {
            const data = { items: [], total: 0, limit: params.limit, offset: 0, status_counts: { active: 0, completed: 0 } }
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          }
          const items = Array.from({ length: 45 }, (_, index) => ({
            kind: 'task',
id: 95000 + index,
title: `核对流程资料 ${index + 1}`,
            source_type: 'sales_order',
source_no: `SO-TABLE-${index}`,
status: 'done',
            initiator_name: '业务经办',
initiator_role_key: 'sales',
current_tasks: [],
            process_key: '',
source_id: index + 1,
display_context: null,
            started_at: 1791367200 - index,
updated_at: 1791367300,
completed_at: 1791367300,
            resolution_kind: null,
          }))
          const subject = items[0]
          const sourceNo = 'IN-TEST-20261214-PO-0036'
          const blocked = {
            task_id: subject.id,
            task_name: '确认材料入库',
            owner_role_key: 'warehouse',
            assignee_name: '',
            status: 'blocked',
            node_instance_id: null,
            created_at: subject.started_at,
            due_at: null,
            completed_at: null,
          }
          Object.assign(subject, {
            title: blocked.task_name,
            source_type: 'purchase_receipt',
            source_no: sourceNo,
            initiator_name: '',
            initiator_role_key: '',
            status: 'blocked',
            current_tasks: [blocked],
            completed_at: null,
            display_context: {
              available: true,
              source_no: sourceNo,
              source_line_count: 1,
              items: [{ kind: 'material', name: '手工辅布（每条一米）', code: 'MAT-20261214-AUX', supplier_item_no: '', order_no: '', style_no: '', image_attachment_id: 0, product_id: 0 }],
            },
          })
          const reply = (data) => route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data } } })
          const anchor = { id: subject.id, task_name: blocked.task_name, version: 3, owner_role_key: 'warehouse', task_status_key: 'blocked', source_type: subject.source_type, source_id: subject.source_id, source_no: sourceNo, task_no: 'RW-20261214-011', created_at: subject.started_at }
          const peer = { ...anchor, id: 95001, task_name: '核对采购应付', task_status_key: 'done', owner_role_key: 'finance' }
          Object.assign(items[1], { title: peer.task_name, source_type: subject.source_type, source_id: subject.source_id, source_no: sourceNo })
          if (method === 'get_task' && params.task_id === subject.id) return reply({ task: anchor })
          if (method === 'get_task_handling_chain' && params.task_id === subject.id) {
            assert.equal(params.view, 'task')
            return reply({ items: [anchor, peer, { ...peer, id: 95086, task_name: '办理来料检验', task_status_key: 'ready', owner_role_key: 'quality', source_type: 'quality_inspection', source_no: 'IQC-086' }], truncated: false })
          }
          if (method === 'list_tracking' && params.source_id) {
            assert.equal(params.source_type, subject.source_type)
            assert.equal(params.source_id, subject.source_id)
            return reply({ items: items.slice(0, 2), total: 2, limit: params.limit, offset: 0, status_counts: { active: 1, completed: 1 } })
          }
          if (method === 'get_tracking') {
            const summary = items.find((entry) => entry.id === params.id)
            const tracking = {
              summary,
              nodes: [],
              tasks: summary.current_tasks,
              current_task_access: summary.current_tasks.map(({ task_id }) => ({ task_id, can_read: true, can_handle: false })),
              events: summary === subject ? [{
                id: 51,
task_id: subject.id,
event_type: 'created',
to_status_key: blocked.status,
reason: null,
                created_at: subject.started_at,
actor_display_name: '',
actor_role_key: null,
              }] : [],
              events_truncated: false,
              next_event_id: 0,
            }
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, data: { tracking } } } })
          }
          if (params.sort_direction === 'asc') items.reverse()
          return route.fulfill({ json: { jsonrpc: '2.0',
id,
result: { code: 0,
data: {
            items: items.slice(params.offset || 0, (params.offset || 0) + (params.limit || 20)),
            total: items.length,
status_counts: { active: 1, completed: items.length - 1 },
            limit: params.limit || 20,
offset: params.offset || 0,
          } } } })
        })
      },
      verify: async (page) => {
        const records = page.getByRole('region', { name: '任务记录', exact: true })
        const detail = page.getByRole('region', { name: '流程详情', exact: true })
        await records.locator('[data-tracking-entry]').first().waitFor()
        await detail.getByRole('heading', { name: '确认材料入库', exact: true }).waitFor()
        await waitForFiniteAnimations(page)
        const metrics = await records.evaluate((root) => {
          const row = root.querySelector('.erp-workflow-tracking-entry')
          const card = document.querySelector('.tracking-reading__notice')
          const head = root.querySelector('th:nth-child(3)')
          return {
            row: row.getBoundingClientRect().height,
            header: [head.clientWidth, head.scrollWidth, getComputedStyle(head).paddingInline],
            block: [getComputedStyle(card).borderColor, getComputedStyle(card).color],
            listOverflow: root.scrollWidth - root.clientWidth,
          }
        })
        assert.ok(metrics.header[1] <= metrics.header[0] + 1 && metrics.listOverflow <= 1, JSON.stringify(metrics))
        const first = records.locator('.erp-workflow-tracking-entry').first()
        assert.equal((await first.innerText()).match(/确认材料入库/gu)?.length, 1)
        assert.equal(await first.locator('[data-business-tone="warning"]').count(), 1)
        assert.equal(await first.locator('.ant-tag').count(), 1)
        assert.equal(await detail.locator('.erp-workflow-tracking-summary .ant-tag').count(), 1)
        const address = page.url()
        const tabsInDetail = detail.getByRole('tablist', { name: '详情查阅' })
        const position = await tabsInDetail.boundingBox()
        const panelSwitch = '.erp-workflow-tracking-pane [aria-label="详情查阅"]'
        await detail.getByText('受阻原因暂不可见', { exact: true }).waitFor()
        assert.doesNotMatch(await detail.innerText(), /发起人和岗位未记录|查看任务|同单事项|未设截止|款号未填写|解决受阻事项后继续办理|由岗位人员处理/u)
        assert.equal(await detail.getByRole('button', { name: /^去处理/u }).count(), 0)
        await page.screenshot({ path: path.join(outputDir, 'tracking-blocked.png'), animations: 'disabled' })
        await verifyMobileNavigationMotion(page, assert, panelSwitch, 1)
        const related = detail.getByRole('region', { name: '同单及关联事项', exact: true })
        await related.getByText('直接关联 · 同单', { exact: true }).waitFor()
        assert.equal(await related.locator('tbody tr').count(), 2, '同单与直接关联按身份去重且排除本条')
        await related.getByRole('button', { name: '核对采购应付' }).click()
        await related.getByRole('region', { name: '所选关联事项' }).waitFor()
        await page.screenshot({ path: path.join(outputDir, 'tracking-related.png'), animations: 'disabled' })
        await verifyMobileNavigationMotion(page, assert, panelSwitch, 2)
        await detail.getByText('RW-20261214-011', { exact: true }).waitFor()
        await page.screenshot({ path: path.join(outputDir, 'tracking-documents.png'), animations: 'disabled' })
        await tabsInDetail.getByRole('tab', { name: '任务资料' }).press('ArrowLeft')
        await related.getByRole('region', { name: '所选关联事项' }).waitFor()
        await verifyMobileNavigationMotion(page, assert, panelSwitch, 0, true)
        assert.deepEqual(await tabsInDetail.boundingBox(), position)
        assert.equal(page.url(), address)
        assert.equal(await page.locator('.erp-task-action-drawer:visible').count(), 0)
        assert.equal(await records.locator('[aria-current="true"][data-tracking-entry]').getAttribute('data-tracking-entry'), 'task:95000')
        const header = records.getByRole('columnheader', { name: '发起时间', exact: true })
        for (const [direction, ariaSort, id] of [['asc', 'ascending', 95044], ['desc', 'descending', 95000], [undefined, null, 95000]]) {
          const read = page.waitForResponse((response) => response.url().endsWith('/rpc/workflow') && response.request().postDataJSON()?.method === 'list_tracking')
          await header.press('Enter')
          const { params } = (await read).request().postDataJSON()
          assert.equal(params.sort_direction, direction)
          await page.waitForFunction((key) => document.querySelector('.erp-workflow-tracking-entry [data-tracking-entry]')?.dataset.trackingEntry === key, `task:${id}`)
          await detail.getByRole('heading', { name: id === 95000 ? '确认材料入库' : `核对流程资料 ${id - 94999}`, exact: true }).waitFor()
          assert.equal(await header.getAttribute('aria-sort'), ariaSort)
        }
        await verifySeparatedPanels(page, assert, '.erp-workflow-tracking-layout')
        await page.getByRole('slider', { name: '调整流转记录列表宽度' }).waitFor()
        await page.screenshot({ path: path.join(outputDir, 'work-center-tracking-toolbar.png') })
        const toolbarGeometry = await page.locator('.erp-dashboard-task-board-card').evaluate((node) => {
          const views = node.querySelector('[aria-label="跟踪范围"]').getBoundingClientRect()
          const states = node.querySelector('[aria-label="流转状态"]').getBoundingClientRect()
          const search = node.querySelector('.erp-business-operation-panel__search').getBoundingClientRect()
          return { viewCenter: views.top + views.height / 2, searchCenter: search.top + search.height / 2, statesTop: states.top, searchBottom: search.bottom, overflow: document.documentElement.scrollWidth - innerWidth }
        })
        assert(Math.abs(toolbarGeometry.viewCenter - toolbarGeometry.searchCenter) <= 2 && toolbarGeometry.statesTop < toolbarGeometry.searchBottom, JSON.stringify(toolbarGeometry))
        assert(toolbarGeometry.overflow <= 1, JSON.stringify(toolbarGeometry))
        await page.locator('.erp-workflow-tracking-controls').screenshot({ path: path.join(outputDir, 'work-center-tracking-toolbar-detail.png') })
        assert.equal(await page.getByRole('tab', { name: '任务查询', selected: true }).count(), 1)
        const taskLocation = page.url()
        await page.getByRole('tab', { name: '流程追溯', exact: true }).click()
        const tabs = '.erp-task-board-scope-filter'
        await page.locator(tabs).getByRole('tab', { name: '流程追溯', selected: true }).waitFor()
        const labels = await page.locator(tabs).getByRole('tab').allTextContents()
        const flowIndex = labels.indexOf('流程追溯')
        const exceptionIndex = labels.indexOf('异常跟踪')
        assert.ok(flowIndex >= 0 && exceptionIndex > flowIndex)
        const exceptionRecord = page.getByRole('button', { name: 'EX-UNRELATED', exact: true })
        await verifyMobileNavigationMotion(page, assert, tabs, exceptionIndex)
        await exceptionRecord.waitFor()
        await verifySeparatedPanels(page, assert, '.workflow-exceptions__workspace')
        const exceptionGeometry = await page.locator('.workflow-exceptions__controls').evaluate((node) => {
          const controls = ['.workflow-exceptions__states', '.workflow-task-discovery', '.erp-business-operation-panel__search']
          return controls.map((selector) => { const box = node.querySelector(selector).getBoundingClientRect(); return box.top + box.height / 2 })
        })
        assert(Math.max(...exceptionGeometry) - Math.min(...exceptionGeometry) <= 2, JSON.stringify(exceptionGeometry))
        await page.screenshot({ path: path.join(outputDir, 'work-center-exception-toolbar.png') })
        await verifyMobileNavigationMotion(page, assert, tabs, flowIndex, true)
        await verifySeparatedPanels(page, assert, '.erp-workflow-tracking-layout')
        await page.goto(taskLocation)
        await detail.getByRole('heading', { name: '确认材料入库', exact: true }).waitFor()
        await waitForFiniteAnimations(page)
        const panePosition = await detail.boundingBox()
        await records.locator('.erp-workflow-tracking-list-body').evaluate((node) => { node.scrollTop = 320 })
        assert.deepEqual(await detail.boundingBox(), panePosition, '清单滚动不移动详情')
        await page.setViewportSize({ width: 1000, height: 760 })
        await records.waitFor()
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        await page.locator('.erp-admin-content').evaluate((node) => { node.scrollTop = 0 })
        await page.goto(new URL('/erp/task-board?tracking=visible', page.url()).href)
        await page.locator(tabs).getByRole('tab', { name: '流程追溯', selected: true }).waitFor()
        await verifyMobileNavigationMotion(page, assert, tabs, exceptionIndex)
        await exceptionRecord.waitFor()
        await verifyMobileNavigationMotion(page, assert, tabs, flowIndex, true)
        await page.setViewportSize({ width: 700, height: 800 })
        await waitForFiniteAnimations(page)
        const compact = await page.locator('.erp-workflow-tracking-controls').evaluate((bar) =>
          ['.erp-business-operation-panel__search', '.erp-business-operation-panel__filter']
            .map((selector) => bar.querySelector(selector).getBoundingClientRect())
            .map((rect) => rect.top + rect.height / 2))
        assert(Math.max(...compact) - Math.min(...compact) <= 2, JSON.stringify(compact))
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      },
    },
    {
      ...progress,
      name: 'work-center-table-progress',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        await progress.beforeNavigate(page)
        // 总览第二页有一张同单位、25 行的单据。两种分页的总数和偏移量应彼此独立。
        await page.route('**/rpc/business', (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'list_progress' || params.view !== 'orders') return route.fallback()
          const data = progressFixtureData(params)
          if (params.display === 'lines') {
            assert.equal(params.id, 25)
            assert.equal(params.scope, 'all')
            const sample = progressFixtureData({ ...params, id: 1, offset: 0 }).rows[0]
            data.total = 25
            data.counts = { ...data.counts, total: 25, overdue: 25 }
            data.rows = Array.from({ length: 25 }, (_, i) => ({
              ...sample,
              id: 1001 + i,
              order_no: 'SO-0025',
              customer: '查找目标客户',
              line: { ...sample.line, sales_order_id: 25, line_no: i + 1 },
            })).slice(params.offset, params.offset + params.limit)
          } else {
            const order = data.rows.find((row) => row.id === 25)
            if (order) Object.assign(order, { product_count: 25, ordered_quantity: '3000', shipped_quantity: '1200', remaining_quantity: '1800' })
          }
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: 'OK', data } } })
        })
      },
      verify: async (page) => {
        await page.locator('.erp-progress-table tbody tr').first().waitFor()
        const table = page.locator('.erp-progress-table')
        const checkAreas = async () => {
          await checkToolbarInsets(page, '交付进度')
          const layout = await page.locator('.erp-progress-board').evaluate((board) => {
            const title = board.querySelector('.erp-business-page-header-card')
            const controls = board.querySelector('.erp-business-operation-panel')
            const card = board.querySelector('.erp-progress-list-panel')
            const rect = (el) => el.getBoundingClientRect()
            return {
              surfaces: [title, controls, controls.querySelector('.erp-business-operation-panel__selection'), card].map((el) => getComputedStyle(el).backgroundColor),
              gaps: [rect(controls).top - rect(title).bottom, rect(card).top - rect(controls).bottom],
              top: rect(card.querySelector('thead')).top - rect(card).top - card.clientTop,
              actions: controls.contains(board.querySelector('.erp-business-selection-action-bar')),
              query: controls.contains(board.querySelector('.erp-progress-query')),
            }
          })
          assert.deepEqual(layout.surfaces, Array(4).fill('rgb(255, 255, 255)'))
          assert.deepEqual(layout.gaps, page.viewportSize().width < 768 ? [9, 9] : [6, 6])
          assert(Math.abs(layout.top) <= 1 && layout.actions && layout.query, JSON.stringify(layout))
        }
        // 选中态由路由回写，等对应单选框和操作区同步后再继续。
        const selectOrder = async () => {
          const row = table.locator('[data-progress-order-id="25"]')
          await row.getByRole('radio').click()
          await row.getByRole('radio', { checked: true }).waitFor()
          await page.locator('.erp-business-operation-panel').getByText('SO-0025', { exact: true }).waitFor()
        }
        await checkAreas()
        const pager = page.getByRole('navigation', { name: '进度分页', exact: true })
        const checkPage = async (count) => {
          const layout = await table.evaluate((node) => {
            const rows = Array.from(node.querySelectorAll('tbody tr'))
            const header = node.querySelector('th')
            const { cells } = rows[0]
            return {
              rows: rows.length,
              orders: new Set(rows.map((row) => row.dataset.progressOrderId).filter(Boolean)).size,
              regular: rows.every((row) => row.cells.length === 5 && [...row.cells].every((cell) => cell.colSpan === 1)),
              pagers: node.querySelectorAll('.ant-pagination').length,
              headerHeight: header.getBoundingClientRect().height,
              aligned: Array.from(node.querySelectorAll('th')).every((th, i) =>
                Math.abs(th.getBoundingClientRect().left - cells[i].getBoundingClientRect().left) <= 1),
            }
          })
          assert.deepEqual(layout, { rows: count, orders: count, regular: true, pagers: 0, headerHeight: 40, aligned: true })
          assert.equal(await page.locator('.erp-progress-list-panel .ant-pagination').count(), 1)
          assert.equal(await table.locator('[data-progress-line-id], [colspan], [role="navigation"]').count(), 0)
        }
        await checkPage(20)
        await page.screenshot({ path: path.join(outputDir, 'order-delivery-table.png'), animations: 'disabled' })
        await pager.getByRole('button', { name: '下一页' }).click()
        await table.locator('tr[data-progress-order-id="25"]').waitFor()
        await checkPage(4)
        await selectOrder()
        await checkAreas()
        await page.screenshot({ path: path.join(outputDir, 'order-delivery-selected.png'), animations: 'disabled' })
        const board = await page.locator('.erp-progress-board').boundingBox()
        const heading = await table.locator('thead').boundingBox()
        await page.screenshot({
          path: path.join(outputDir, 'delivery-areas.png'),
          clip: { ...board, height: heading.y + heading.height - board.y + 80 },
          animations: 'disabled',
        })
        await page.setViewportSize({ width: 760, height: 900 })
        await waitForFiniteAnimations(page)
        await checkAreas()
        await page.setViewportSize({ width: 1920, height: 1080 })
        await waitForFiniteAnimations(page)
        await checkAreas()
        const listURL = page.url()
        const products = page.getByRole('button', { name: '查看逐款明细' })
        await products.click()
        await table.locator('[data-progress-line-id="1001"]').waitFor()
        await pager.getByText('第 1-20 条 / 共 25 条', { exact: true }).waitFor()
        await checkAreas()
        assert.equal(await table.locator('tbody tr').count(), 20)
        assert.equal(await table.locator('.ant-pagination, [colspan], [data-progress-order-id]').count(), 0)
        await pager.getByRole('button', { name: '下一页' }).click()
        await table.locator('[data-progress-line-id="1025"]').waitFor()
        await pager.getByText('第 21-25 条 / 共 25 条', { exact: true }).waitFor()
        assert.equal(await table.locator('tbody tr').count(), 5)
        await page.screenshot({ path: path.join(outputDir, 'order-products-page-2.png'), animations: 'disabled' })
        await page.getByRole('button', { name: '返回订单交付', exact: true }).click()
        await products.and(page.locator(':focus')).waitFor()
        assert.equal(page.url(), listURL)
        await checkPage(4)
        await pager.getByText('第 21-24 条 / 共 24 条', { exact: true }).waitFor()
        await table.getByRole('columnheader', { name: '订单与产品', exact: true }).press('Enter')
        await table.locator('tbody tr:first-child[data-progress-order-id="1"]').waitFor()
        const orderHead = table.getByRole('columnheader', { name: '订单与产品', exact: true })
        const headBox = await orderHead.boundingBox()
        await orderHead.click({ position: { x: headBox.width - 6, y: headBox.height / 2 } })
        await table.locator('tbody tr:first-child[data-progress-order-id="25"]').waitFor()
        assert.equal(await table.locator('th[aria-sort="descending"]').count(), 1)
        await selectOrder()
        await page.getByRole('button', { name: '查看交付详情', exact: true }).click()
        const detail = page.getByRole('dialog')
        await detail.getByRole('button', { name: '关闭订单进度', exact: true }).click()
        await table.locator('tbody tr:first-child[data-progress-order-id="25"]').waitFor()
        assert.equal(await table.locator('th[aria-sort="descending"]').count(), 1)
        await table.getByRole('columnheader', { name: '订单与产品', exact: true }).press('Enter')
        await table.locator('tbody tr:first-child[data-progress-order-id="1"]').waitFor()
        assert.equal(await table.locator('th[aria-sort]').count(), 0)
        await page.setViewportSize({ width: 1440, height: 600 })
        await page.locator('.erp-progress-list').evaluate((node) => { node.scrollTop = node.scrollHeight })
        const metrics = await page.locator('.erp-progress-list').evaluate((node) => ({
          top: node.getBoundingClientRect().top,
          heading: node.querySelector('th').getBoundingClientRect().top,
          scrollTop: node.scrollTop,
        }))
        assert(metrics.scrollTop > 0 && Math.abs(metrics.top - metrics.heading) <= 1, JSON.stringify(metrics))
        await page.getByRole('tab', { name: '生产进度', exact: true }).click()
        const due = table.getByRole('columnheader', { name: '计划结束', exact: true })
        await due.waitFor()
        await checkAreas()
        await due.press('Enter')
        await due.and(table.locator('th[aria-sort="ascending"]')).waitFor()
        await table.locator('tbody tr:first-child[data-progress-order-id="1"]').waitFor()
        await due.press('Enter')
        await due.and(table.locator('th[aria-sort="descending"]')).waitFor()
        await table.locator('tbody tr:first-child[data-progress-order-id="24"]').waitFor()
        await page.getByRole('tab', { name: '订单交付', exact: true }).click()
        await table.locator('tbody tr:first-child[data-progress-order-id="1"]').waitFor()
        assert.equal(await table.locator('th[aria-sort]').count(), 0)
        await page.getByRole('tab', { name: '生产进度', exact: true }).click()
        await table.locator('tbody tr:first-child[data-progress-order-id="24"]').waitFor()
        assert.equal(await table.locator('th[aria-sort="descending"]').innerText(), '计划结束')
      },
    },
  ]
}
