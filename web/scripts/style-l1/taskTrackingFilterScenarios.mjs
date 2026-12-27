import assert from 'node:assert/strict'
import { expect } from 'playwright/test'
import path from 'node:path'
import { dateFilterButton, openDateFilter, visibleCalendarDays } from './dateFilterActions.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export function createTaskTrackingFilterScenarios({ outputDir, assertNoHorizontalOverflow, customerRuntimeEffectiveSession }) {
  const scenarios = ['light', 'dark'].map((themeMode) => ({
    name: `task-tracking-filters-${themeMode}`,
    path: '/erp/task-board?tracking=started&view=flow',
    auth: 'admin',
    themeMode,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    effectiveSession: customerRuntimeEffectiveSession,
    beforeNavigate: async (page) => {
      const now = 1791367200
      const base = { kind: 'process', process_key: 'sales_order_acceptance', title: '', source_type: 'sales_order', source_id: 1, status: 'active', resolution_kind: null, started_at: now, updated_at: now, completed_at: null, initiator_name: '业务小李', initiator_role_key: 'sales', display_context: null, current_tasks: [] }
      const rows = [
        { ...base, id: 801, source_no: 'SO-FILTER-801', display_context: { available: true, source_no: 'SO-FILTER-801', source_line_count: null, items: [{ kind: 'product', name: '长耳小熊', code: 'BEAR-801', style_no: 'STYLE-801', supplier_item_no: '', order_no: '', product_id: 1, image_attachment_id: 0 }] }, current_tasks: [{ task_id: 31, task_name: '工程资料', node_instance_id: 21, owner_role_key: 'engineering', assignee_name: '', status: 'ready', created_at: now, completed_at: null, due_at: now - 60 }] },
        { ...base, id: 802, process_key: 'material_supply', source_type: 'purchase_order', source_no: 'PO-FILTER-802', status: 'completed', completed_at: now, resolution_kind: 'succeeded' },
      ]
      await page.route('**/rpc/workflow', async (route) => {
        const body = route.request().postDataJSON()
        if (body.method !== 'list_tracking') return route.fallback()
        const p = body.params || {}
        assert.equal(p.record_type, 'flow')
        const facets = rows.filter((row) => {
          const day = new Date(row.started_at * 1000 + 8 * 3600000).toISOString().slice(0, 10)
          return (!p.source_type || row.source_type === p.source_type) && (!p.owner_role_key || row.current_tasks.some((task) => task.owner_role_key === p.owner_role_key)) && (!p.attention || p.attention === 'overdue' && row.id === 801) && (!p.keyword || `${row.source_no} ${row.id === 801 ? '长耳小熊 STYLE-801' : ''}`.includes(p.keyword)) && (!p.date_from || day >= p.date_from) && (!p.date_to || day <= p.date_to)
        })
        const status_counts = { active: facets.filter((row) => row.status === 'active').length, completed: facets.filter((row) => row.status === 'completed').length }
        const items = facets.filter((row) => !p.status || row.status === p.status)
        const limit = p.limit ?? 20
        const offset = p.offset ?? 0
        await route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, message: '', data: { items: items.slice(offset, offset + limit), total: items.length, status_counts, limit, offset } } } })
      })
    },
    verify: async (page) => {
      const panel = page.locator('.erp-workflow-tracking-panel')
      const controls = page.locator('.erp-workflow-tracking-controls')
      await panel.getByText('SO-FILTER-801', { exact: true }).waitFor()
      const navigation = page.getByRole('tablist', { name: '任务范围', exact: true })
      assert.equal(await navigation.count(), 0)
      await page.getByRole('menuitem', { name: '工作跟踪', exact: true }).waitFor()
      const trackingNavigation = page.getByRole('tablist', { name: '跟踪内容', exact: true })
      assert.deepEqual((await trackingNavigation.locator('[role="tab"]').allTextContents()).map((text) => text.trim()), ['流程追溯', '异常跟踪'])
      assert.equal(await page.getByRole('combobox', { name: '跟踪范围', exact: true }).count(), 0)
      const scopeBox = await trackingNavigation.boundingBox()
      const controlsBox = await controls.boundingBox()
      assert.ok(scopeBox.y + scopeBox.height <= controlsBox.y + 1, '跟踪内容页签在操作区上方')
      assert.equal(await controls.locator('.erp-business-operation-panel [aria-label="跟踪范围"]').count(), 1)
      await page.screenshot({ path: path.join(outputDir, `task-tracking-tabs-${themeMode}-4k.png`) })
      const filterTrigger = controls.getByRole('button', { name: /^筛选/ })
      const filterDialog = page.getByRole('dialog', { name: '筛选条件', exact: true })
      const openFilters = async () => {
        await waitForFiniteAnimations(page)
        if (!await filterDialog.isVisible()) await filterTrigger.click()
        await filterDialog.waitFor()
        await waitForFiniteAnimations(page)
      }
      const closeFilters = async () => {
        if (await filterDialog.isVisible()) {
          await filterDialog.getByRole('button', { name: '收起', exact: true }).click()
          await filterDialog.waitFor({ state: 'hidden' })
        }
      }
      const states = controls.getByRole('group', { name: '流转状态', exact: true })
      const scopes = controls.locator('[aria-label="跟踪范围"]')
      const attention = controls.getByRole('group', { name: '关注事项', exact: true })
      const search = controls.getByPlaceholder('搜单号、任务、产品')
      await states.getByRole('button', { name: '全部，共 2 条', exact: true }).waitFor()
      assert.deepEqual(await states.locator('.erp-filter-chip__count').allTextContents(), ['2', '1', '1'])
      const list = panel.getByRole('region', { name: '流程记录', exact: true })
      const before = await list.boundingBox()
      await openFilters()
      await waitForFiniteAnimations(page)
      assert.deepEqual(await scopes.locator('label').allTextContents(), ['全部相关', '我发起的', '我参与的'])
      assert.equal(await filterDialog.getByRole('group', { name: /跟踪范围|关注事项/u }).count(), 0)
      assert.equal(await filterDialog.getByText('事项类型', { exact: true }).count(), 0)
      const after = await list.boundingBox()
      assert.ok(Math.abs(before.y - after.y) < 1, 'opening filters must not push the tracking list down')
      await page.keyboard.press('Escape')
      await filterDialog.waitFor({ state: 'hidden' })
      assert.equal(await filterTrigger.evaluate((node) => node === document.activeElement), true)
      const change = async (action, predicate) => {
        const request = page.waitForRequest((r) => {
          if (!r.url().endsWith('/rpc/workflow') || r.method() !== 'POST') return false
          const body = r.postDataJSON()
          return body.method === 'list_tracking' && predicate(body.params)
        })
        const [captured] = await Promise.all([request, action()])
        return captured.postDataJSON().params
      }
      const choose = async (label, option) => {
        if (label === '跟踪范围') {
          await closeFilters()
          await scopes.getByText(option, { exact: true }).click()
          return
        }
        if (label === '关注事项') {
          await closeFilters()
          await controls.getByRole('group', { name: label, exact: true }).getByRole('button', { name: option, exact: true }).click()
          return
        }
        if (label === '流转状态') {
          await closeFilters()
          await controls.getByRole('group', { name: label }).getByRole('button', { name: new RegExp(`^${option}，`) }).click()
          return
        }
        await openFilters()
        await waitForFiniteAnimations(page)
        const choices = filterDialog.getByRole('group', { name: label, exact: true })
        if (await choices.count()) {
          await choices.getByRole('button', { name: option, exact: true }).click()
          return
        }
        await page.locator(`.ant-select[aria-label="${label}"]`).click()
        await waitForFiniteAnimations(page)
        await page.locator('.ant-select-dropdown:visible').getByText(option, { exact: true }).click()
      }
      const searchBefore = await search.boundingBox()
      const searchNode = await search.elementHandle()
      const scopeNode = await scopes.elementHandle()
      const participated = scopes.getByRole('radio', { name: '我参与的', exact: true })
      await change(() => participated.press('Space'), (p) => p.scope === 'participated')
      await expect(participated).toBeFocused()
      assert.ok(await search.evaluate((node, original) => node === original, searchNode), '切换范围保留搜索节点')
      assert.ok(await scopes.evaluate((node, original) => node === original, scopeNode), '切换范围保留快捷筛选节点')
      const searchAfter = await search.boundingBox()
      assert.ok(Object.keys(searchBefore).every((key) => Math.abs(searchBefore[key] - searchAfter[key]) <= 1), '切换范围不挤动搜索')
      await change(() => choose('跟踪范围', '我发起的'), (p) => p.scope === 'started')
      const restoredScopeBox = await trackingNavigation.boundingBox()
      assert.ok(Math.abs(restoredScopeBox.y - scopeBox.y) < 1, '切换范围保持追踪视图导航位置')
      await change(() => choose('流转状态', '进行中'), (p) => p.status === 'active')
      await change(() => choose('当前岗位', '工程'), (p) => p.owner_role_key === 'engineering' && p.status === 'active')
      await closeFilters()
      await change(async () => { await search.fill('小熊'); await search.press('Enter') }, (p) => p.keyword === '小熊')
      await change(() => choose('跟踪范围', '我参与的'), (p) => p.scope === 'participated' && !p.status && !p.owner_role_key && !p.keyword)
      await change(() => choose('流转状态', '已结束'), (p) => p.scope === 'participated' && p.status === 'completed')
      await states.getByRole('button', { name: '全部，共 2 条', exact: true }).waitFor()
      assert.deepEqual(await states.locator('.erp-filter-chip__count').allTextContents(), ['2', '1', '1'])
      await change(() => choose('单据类型', '采购订单'), (p) => p.source_type === 'purchase_order')
      await panel.getByText('PO-FILTER-802', { exact: true }).waitFor()
      await change(() => choose('跟踪范围', '我发起的'), (p) => p.scope === 'started' && p.status === 'active' && p.owner_role_key === 'engineering' && p.keyword === '小熊' && !p.source_type)
      assert.equal(await search.inputValue(), '小熊')
      await closeFilters()
      const directClear = controls.getByRole('button', { name: '清空筛选', exact: true })
      assert.equal(await directClear.count(), 1, '已有筛选时提供直接清空入口')
      await change(() => directClear.click(), (p) => p.status === 'active' && !p.owner_role_key && p.keyword === '小熊')
      await waitForFiniteAnimations(page)
      assert.equal(await filterDialog.isVisible(), false, '直接清空不打开筛选面板')
      assert.equal(await directClear.count(), 0, '恢复默认后隐藏清空入口')
      assert.equal(await filterTrigger.innerText(), '筛选')
      assert.equal(await filterTrigger.evaluate((node) => node === document.activeElement), true)
      await page.screenshot({ path: path.join(outputDir, `task-tracking-filter-cleared-${themeMode}-4k.png`) })
      await change(() => choose('关注事项', '只看受阻'), (p) => p.attention === 'blocked')
      assert.equal(await directClear.count(), 0, '关注事项独立于额外筛选')
      await panel.getByText('当前筛选下没有匹配记录', { exact: true }).waitFor()
      await change(() => choose('关注事项', '只看逾期'), (p) => p.attention === 'overdue')
      await panel.getByText('SO-FILTER-801', { exact: true }).waitFor()
      await expect(attention.getByRole('button', { name: '只看逾期', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(attention.getByRole('button', { name: '只看受阻', exact: true })).toHaveAttribute('aria-pressed', 'false')
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, `task-tracking-filters-${themeMode}-4k.png`) })
      await openFilters()
      const dates = await openDateFilter(page, filterDialog)
      const cell = visibleCalendarDays(dates).nth(10)
      const selected = await cell.getAttribute('aria-label')
      await cell.click()
      assert.equal(await dateFilterButton(dates, '应用日期').isDisabled(), true)
      await cell.click()
      await change(() => dateFilterButton(dates, '应用日期').click(), (p) => p.date_from === selected && p.date_to === selected)
      await filterDialog.waitFor()
      await waitForFiniteAnimations(page)
      await assertNoHorizontalOverflow(page)
      await closeFilters()
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 })
        await waitForFiniteAnimations(page)
        const geometry = await controls.evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth, boxes: [...element.querySelectorAll('input, button, .ant-select')].filter((node) => node.getBoundingClientRect().width).map((node) => ({ left: node.getBoundingClientRect().left, right: node.getBoundingClientRect().right })) }))
        assert.ok(geometry.scroll <= geometry.client + 1 && geometry.boxes.every((box) => box.left >= 0 && box.right <= width + 1), JSON.stringify(geometry))
        const filterButtons = await controls.getByRole('group', { name: '筛选操作', exact: true }).getByRole('button').evaluateAll((buttons) => buttons.map((button) => {
          const box = button.getBoundingClientRect()
          return { left: box.left, right: box.right, top: box.top, height: box.height, width: box.width }
        }))
        assert.equal(filterButtons.length, 2)
        assert.ok(filterButtons.every((box) => box.height >= 44 && box.left >= 0 && box.right <= width + 1), JSON.stringify(filterButtons))
        assert.ok(filterButtons[1].width >= 44 && filterButtons[0].right <= filterButtons[1].left + 1 && Math.abs(filterButtons[0].top - filterButtons[1].top) <= 1, JSON.stringify(filterButtons))
        const tabBoxes = await trackingNavigation.locator('[role="tab"]').evaluateAll((nodes) => nodes.map((node) => ({ left: node.getBoundingClientRect().left, right: node.getBoundingClientRect().right, height: node.getBoundingClientRect().height })))
        assert.ok(tabBoxes.every((box) => box.left >= 0 && box.right <= width + 1 && box.height >= 44), JSON.stringify(tabBoxes))
        await openFilters()
        await waitForFiniteAnimations(page)
        const popupBox = await filterDialog.boundingBox()
        assert.ok(popupBox.x >= 0 && popupBox.x + popupBox.width <= width + 1 && popupBox.y >= 0 && popupBox.y + popupBox.height <= 845, JSON.stringify(popupBox))
        await page.screenshot({ path: path.join(outputDir, `task-tracking-filters-${themeMode}-${width}.png`) })
        await closeFilters()
        await assertNoHorizontalOverflow(page)
      }
      await page.setViewportSize({ width: 1920, height: 1080 })
      await openFilters()
      await change(() => filterDialog.getByRole('button', { name: /清空筛选/ }).click(), (p) => !p.date_from && !p.date_to && p.attention === 'overdue')
      await change(() => choose('跟踪范围', '我参与的'), (p) => p.status === 'completed' && p.source_type === 'purchase_order' && !p.date_from)
      await expect(attention.getByRole('button', { name: '只看逾期', exact: true })).toBeDisabled()
      const trackingLink = page.url()
      const tasksMenu = page.getByRole('menuitem', { name: '任务管理', exact: true })
      await tasksMenu.click()
      await expect(navigation.getByRole('tab', { name: '待我处理', exact: true })).toHaveAttribute('aria-selected', 'true')
      const openTracking = page.getByRole('button', { name: '查流程与异常', exact: true })
      assert.equal(await openTracking.count(), 0, '待我处理没有跨单入口')
      await navigation.getByRole('tab', { name: '任务查询', exact: true }).click()
      assert.equal(await openTracking.count(), 0, '任务查询没有跨单跟踪入口')
      await change(() => page.goto(trackingLink), (p) => p.scope === 'participated' && p.status === 'completed')
      await change(() => choose('跟踪范围', '我发起的'), (p) => p.scope === 'started' && p.keyword === '小熊' && p.attention === 'overdue')
      await panel.getByText('SO-FILTER-801', { exact: true }).waitFor()
      await change(() => choose('关注事项', '只看逾期'), (p) => p.scope === 'started' && !p.attention)
      await search.fill('尚未提交的搜索')
      await change(() => choose('跟踪范围', '我参与的'), (p) => p.scope === 'participated' && p.status === 'completed')
      await page.waitForTimeout(400)
      assert.equal(await search.inputValue(), '', 'a pending search must not move into another tab')
      assert.equal(new URL(page.url()).searchParams.get('track_search_participated'), null)
      await tasksMenu.click()
      const allTasks = navigation.getByRole('tab', { name: '任务查询', exact: true })
      await allTasks.click()
      await expect(allTasks).toHaveAttribute('aria-selected', 'true')
      await expect(allTasks).toBeFocused()
      assert.equal(new URL(page.url()).searchParams.has('tracking'), false)
      await navigation.getByRole('tab', { name: '待我处理', exact: true }).click()
      await expect(navigation.getByRole('tab', { name: '待我处理', exact: true })).toHaveAttribute('aria-selected', 'true')
      const taskSearch = page.getByPlaceholder('搜单号、产品、物料')
      await taskSearch.fill('订单甲')
      await taskSearch.press('Enter')
      await page.waitForFunction(() => new URLSearchParams(location.search).get('q') === '订单甲')
      await navigation.getByRole('tab', { name: '任务查询', exact: true }).click()
      await expect(taskSearch).toHaveValue('')
      assert.equal(new URL(page.url()).searchParams.has('q'), false)
      await taskSearch.fill('业务乙')
      await taskSearch.press('Enter')
      await page.waitForFunction(() => new URLSearchParams(location.search).get('q') === '业务乙')
      await navigation.getByRole('tab', { name: '待我审批', exact: true }).click()
      await expect(taskSearch).toHaveValue('')
      assert.equal(new URL(page.url()).searchParams.has('q'), false)
      await verifyMobileNavigationMotion(page, assert, '.erp-task-management-scope .erp-sliding-tab-list', 0, true)
      await expect(taskSearch).toHaveValue('订单甲')
      await taskSearch.fill('尚未提交的任务搜索')
      await navigation.getByRole('tab', { name: '任务查询', exact: true }).click()
      await page.waitForTimeout(400)
      assert.equal(await taskSearch.inputValue(), '业务乙')
      assert.equal(new URL(page.url()).searchParams.get('q'), '业务乙', 'an earlier view cannot submit search into the active view')
      const taskFilters = page.locator('.erp-task-board-filters').getByRole('button', { name: /^筛选/ })
      const taskList = page.locator('.erp-task-board-lanes')
      await page.locator('.erp-task-board-lanes[aria-busy="false"]').waitFor()
      const taskBefore = await taskList.boundingBox()
      await taskFilters.click()
      await filterDialog.waitFor()
      await waitForFiniteAnimations(page)
      const taskAfter = await taskList.boundingBox()
      assert.ok(Math.abs(taskBefore.y - taskAfter.y) < 1, 'opening filters must not push task lanes down')
      await page.screenshot({ path: path.join(outputDir, `task-board-filters-${themeMode}-4k.png`) })
      assert.equal(await filterDialog.getByRole('button', { name: '保存筛选', exact: true }).count(), 0)
      assert.equal(await filterDialog.getByText('本机常用筛选', { exact: true }).count(), 0)
      for (const label of ['业务模块', '业务流程', '业务环节']) assert.equal(await filterDialog.getByText(label, { exact: true }).count(), 0)
      await filterDialog.getByRole('combobox', { name: '办理人', exact: true }).waitFor()
      await filterDialog.getByRole('combobox', { name: '办理人', exact: true }).press('ArrowDown')
      await page.locator('.ant-select-dropdown:visible').getByText('未指定办理人', { exact: true }).click()
      await page.waitForFunction(() => new URLSearchParams(location.search).get('assignee') === 'unassigned')
      await filterDialog.getByRole('button', { name: /清空筛选/ }).click()
      await waitForFiniteAnimations(page)
      assert.equal(await filterDialog.evaluate((node) => node.contains(document.activeElement)), true, '清空筛选后焦点保留在弹层内')
      await page.keyboard.press('Escape')
      await filterDialog.waitFor({ state: 'hidden' })
      assert.equal(await taskFilters.evaluate((node) => node === document.activeElement), true)
      const taskKeyword = await taskSearch.inputValue()
      await taskFilters.click()
      await filterDialog.getByRole('combobox', { name: '办理人', exact: true }).press('ArrowDown')
      await page.locator('.ant-select-dropdown:visible').getByText('未指定办理人', { exact: true }).click()
      await page.waitForFunction(() => new URLSearchParams(location.search).get('assignee') === 'unassigned')
      await page.locator('.erp-task-board-filters').getByRole('button', { name: '清空筛选', exact: true }).click()
      await page.waitForFunction(() => !new URLSearchParams(location.search).has('assignee'))
      await filterDialog.waitFor({ state: 'hidden' })
      assert.equal(await taskSearch.inputValue(), taskKeyword, '直接清空沿用任务页只清条件、保留搜索的合同')
      assert.equal(await taskFilters.evaluate((node) => node === document.activeElement), true)
      await page.goto(new URL('/erp/task-board?mode=all&stage_key=cutting_quality&module_key=quality&chain_key=order_fulfillment', page.url()).href)
      await page.locator('.erp-task-board-lanes[aria-busy="false"]').waitFor()
      await taskFilters.click()
      await filterDialog.getByRole('note', { name: '来源环节范围', exact: true }).waitFor()
      assert.match(await filterDialog.innerText(), /裁片.*颜色与尺寸检验/u)
      assert.equal(new URL(page.url()).searchParams.has('module_key'), false)
      assert.equal(new URL(page.url()).searchParams.has('chain_key'), false)
      await waitForFiniteAnimations(page)
      await page.screenshot({ path: path.join(outputDir, `task-source-stage-${themeMode}-4k.png`) })
      await filterDialog.getByRole('button', { name: '清除环节范围', exact: true }).click()
      await page.waitForFunction(() => !new URLSearchParams(location.search).has('stage_key'))
      await filterDialog.getByRole('note', { name: '来源环节范围', exact: true }).waitFor({ state: 'detached' })
      await change(() => page.goto(new URL('/erp/task-board?tracking=visible&view=flow&track_source_type=sales_order&track_source_id=1', page.url()).href), (p) => p.scope === 'visible' && p.source_type === 'sales_order' && p.source_id === 1)
      await panel.getByText('SO-FILTER-801', { exact: true }).waitFor()
      assert.deepEqual((await trackingNavigation.locator('[role="tab"]').allTextContents()).map((text) => text.trim()), ['流程追溯', '异常跟踪'])
      assert.equal(new URL(page.url()).searchParams.get('tracking'), 'visible')
      await page.setViewportSize({ width: 320, height: 844 })
      await waitForFiniteAnimations(page)
      const sourceScopeBox = await trackingNavigation.boundingBox()
      assert.ok(sourceScopeBox.x >= 0 && sourceScopeBox.x + sourceScopeBox.width <= 320, JSON.stringify(sourceScopeBox))
      await change(() => choose('跟踪范围', '我发起的'), (p) => p.scope === 'started' && p.source_id === 1)
      await change(() => choose('跟踪范围', '全部相关'), (p) => p.scope === 'visible' && p.source_id === 1)
      await change(() => controls.getByRole('button', { name: '清除单据范围', exact: true }).click(), (p) => p.scope === 'visible' && !p.source_id && !p.source_type)
      await change(() => choose('跟踪范围', '我参与的'), (p) => p.scope === 'participated' && !p.source_id)
      assert.equal(await trackingNavigation.getByText('全部相关', { exact: true }).count(), 0)
      await assertNoHorizontalOverflow(page)
    },
  }))

  return scenarios.flatMap((scenario) => [scenario, {
    ...scenario,
    name: `task-tracking-source-clear-${scenario.themeMode}`,
    path: '/erp/task-board?tracking=visible&view=flow&track_source_type=sales_order&track_source_id=1',
    verify: async (page) => {
      const panel = page.locator('.erp-workflow-tracking-panel')
      const controls = page.locator('.erp-workflow-tracking-controls')
      const change = async (action, predicate) => {
        const request = page.waitForRequest((candidate) => {
          if (!candidate.url().endsWith('/rpc/workflow') || candidate.method() !== 'POST') return false
          const body = candidate.postDataJSON()
          return body.method === 'list_tracking' && predicate(body.params)
        })
        const [captured] = await Promise.all([request, action()])
        return captured.postDataJSON().params
      }
      const chooseScope = async (label) => {
        const choices = controls.locator('[aria-label="跟踪范围"]')
        await choices.getByText(label, { exact: true }).click()
      }
      await panel.getByText('SO-FILTER-801', { exact: true }).waitFor()
      await change(() => chooseScope('我发起的'), (params) => params.scope === 'started' && params.source_type === 'sales_order' && params.source_id === 1)
      await change(() => chooseScope('全部相关'), (params) => params.scope === 'visible' && params.source_type === 'sales_order' && params.source_id === 1)
      await page.setViewportSize({ width: 320, height: 844 })
      await waitForFiniteAnimations(page)
      const clear = controls.getByRole('button', { name: '清除单据范围', exact: true })
      const request = await change(() => clear.click(), (params) => params.scope === 'visible' && !params.source_id && !params.source_type)
      assert.equal(request.offset, 0, '清除单据范围后从第一页查询')
      const params = new URL(page.url()).searchParams
      assert.equal(params.get('tracking'), 'visible')
      assert.equal(params.has('track_source_type'), false)
      assert.equal(params.has('track_source_id'), false)
      await clear.waitFor({ state: 'detached' })
      await panel.getByText('PO-FILTER-802', { exact: true }).waitFor()
      await assertNoHorizontalOverflow(page)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.getByRole('menuitem', { name: '任务管理', exact: true }).press('Enter')
      const allTasks = page.getByRole('tab', { name: '任务查询', exact: true })
      await allTasks.click()
      await expect(allTasks).toHaveAttribute('aria-selected', 'true')
      await expect(allTasks).toBeFocused()
      assert.equal(new URL(page.url()).searchParams.has('tracking'), false)
      assert.equal(await page.getByRole('button', { name: '查流程与异常', exact: true }).count(), 0)
      await page.getByRole('button', { name: '按单据汇总', exact: true }).waitFor()
    },
  }])
}
