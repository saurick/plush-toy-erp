import { cancelMobileListSearch, mobileSearchPage, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { mobileTaskListOptionsScenario } from './mobileTaskListOptionsScenario.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { clickMobileThemeOption } from './mobileTaskThemeAssertions.mjs'
import { pullToRefresh } from './mobileGestureAssertions.mjs'
import { assertMobileFilterDensity } from './mobileFilterPopoverAssertions.mjs'

export function mobileTaskDiscoveryScenario({ assert, path, outputDir }) {
  const base = mobileTaskListOptionsScenario({ assert, path, outputDir })
  const task = base.workflowTaskFixtures[0]
  const reads = []
  let failNext = false
  let browseFixture = ''
  return {
    ...base,
    name: 'mobile-task-discovery-entry',
    deviceScaleFactor: 3,
    beforeNavigate: async (page) => {
      reads.length = 0
      failNext = false
      browseFixture = ''
      await page.route('**/rpc/workflow', async (route) => {
        const { id, method, params = {} } = route.request().postDataJSON()
        reads.push({ method, params })
        if (method === 'get_task_board' && params.limit === 1) {
          const lanes = ['actionable', 'exception', 'due', 'finished']
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data: {
            snapshot_at: Math.floor(Date.now() / 1000), total: 0,
            counts: Object.fromEntries(lanes.map((key) => [key, 0])),
            lanes: lanes.map((key) => ({ key, total: 0, limit: 1, offset: 0, tasks: [] })),
            source_types: ['sales_order', 'purchase_order', 'production_order', 'shipment', 'purchase_receipt'], owner_role_keys: ['engineering'], assignees: [{ id: 12, name: '工程小李' }, ...Array.from({ length: 8 }, (_, index) => ({ id: 13 + index, name: `工程同事 ${13 + index}` }))],
          } } } })
        }
        if (method !== 'list_exceptions') return route.fallback()
        if (failNext) {
          failNext = false
          return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 50000, message: '暂时无法读取异常跟踪信息', data: null } } })
        }
        const fixture = params.keyword || browseFixture
        const empty = fixture === '无匹配'
        const item = {
          key: 'quality:1',
number: 'EX-ENTRY-001',
state: 'open',
          orders: [{ id: 1, number: 'SO-ENTRY-001' }],
batch_no: 'WIP-ENTRY-001',
          reason: '裁片尺寸需要复检',
occurred_at: '2026-10-12T08:00:00Z',
          task_ids: [task.id, task.id + 10000, task.id + 10001],
          quality_photo_sources: [],
tasks: [task, { ...task, id: task.id + 10000, task_name: '办理加工回货检验', task_status_key: 'done' }, { ...task, id: task.id + 10001, task_name: '决定质量异常处理方案', task_status_key: 'done' }],
        }
        const total = empty ? 0 : fixture === '长文本' ? 123456789 : fixture === '多条' ? 45 : 1
        const items = Array.from({ length: Math.min(45, total) }, (_, index) => ({
          ...item,
          key: `quality:${index + 1}`,
          number: fixture === '长文本' ? `EX-${'LONG'.repeat(20)}-${index}` : `EX-ENTRY-${String(index + 1).padStart(3, '0')}`,
          tasks: fixture === '长文本' ? [{ ...task, task_name: `复核${'LongTaskName'.repeat(12)}` }] : item.tasks,
        })).slice(params.offset || 0, (params.offset || 0) + params.limit)
        const selectedTotal = ['closed', 'executing'].includes(params.state) ? 0 : total
        const data = {
          total: selectedTotal,
          view_total: params.view ? (selectedTotal ? 1 : 0) : selectedTotal,
          pending_tasks: selectedTotal ? 1 : 0,
          affected_orders: selectedTotal ? 1 : 0,
          open: total,
          closed: 0,
          pending_plan: total,
          executing: 0,
          items: selectedTotal ? items : [],
          tasks: selectedTotal ? [task] : [],
          orders: selectedTotal ? item.orders : [],
        }
        return route.fulfill({ json: { jsonrpc: '2.0', id, result: { code: 0, message: '', data } } })
      })
    },
    verify: async (page) => {
      page.setDefaultTimeout(15000)
      const tabs = page.getByLabel('任务状态', { exact: true })
      const chooseTab = async (name) => {
        if (name === '异常跟踪') {
          const toggle = page.getByRole('button', { name: '查流程与异常', exact: true })
          if (await toggle.isVisible()) await toggle.click()
          await page.getByLabel('跟踪内容', { exact: true }).getByText(name, { exact: true }).click()
        } else await tabs.getByText(name, { exact: true }).click()
        await waitForFiniteAnimations(page)
      }
      const select = async (root, label, option) => {
        assert.equal(await root.locator('input, select, textarea').count(), 0)
        await root.getByRole('group', { name: label, exact: true }).getByRole('button', { name: option, exact: true }).click()
      }
      const taskToolbar = page.getByTestId('mobile-task-list-toolbar')
      const searchLayer = mobileSearchPage(page)
      const trigger = taskToolbar.getByTestId('mobile-task-list-filter-trigger')
      const searchTrigger = searchLayer.getByTestId('mobile-task-list-filter-trigger')
      const dialog = page.getByRole('dialog', { name: '筛选任务', exact: true })
      const waitForFilter = async (panel) => {
        await panel.waitFor()
        await waitForFiniteAnimations(page)
        await page.waitForFunction((element) => {
          const popup = element.closest('.ant-popover')
          return popup && getComputedStyle(popup).opacity === '1' && !/-(appear|enter|leave)(-|\s|$)/u.test(popup.className)
        }, await panel.elementHandle())
      }
      const open = async () => {
        await (await searchLayer.isVisible() ? searchTrigger : trigger).click()
        await waitForFilter(dialog)
      }
      const close = async (panel = dialog) => {
        await panel.getByRole('button', { name: '关闭筛选', exact: true }).click()
        await panel.waitFor({ state: 'hidden' })
      }
      await trigger.waitFor()
      assert.equal(await page.getByRole('button', { name: '按模块、环节和办理人查找' }).count(), 0)
      assert.equal(await page.locator('.mobile-task-discovery').count(), 0)
      assert.equal(await tabs.getByText('异常跟踪', { exact: true }).count(), 0)
      assert.deepEqual(
        (await tabs.getByRole('tab').allTextContents()).map((label) => label.replace(/\s+\d+$/u, '').trim()),
        ['待办', '已办']
      )
      assert.equal(await taskToolbar.getByRole('button', { name: '按单据汇总', exact: true }).count(), 0)
      const taskSearch = searchLayer.getByRole('searchbox')
      await submitMobileListSearch(page, taskSearch, '排序')
      await open()
      await dialog.getByRole('group', { name: '显示方式', exact: true }).getByRole('button', { name: '按单据汇总', exact: true }).waitFor()
      for (const label of ['业务模块', '业务流程', '业务环节', '办理人']) assert.equal(await dialog.getByText(label, { exact: true }).count(), 0)
      await assertMobileFilterDensity({ assert, dialog })
      await select(dialog, '单据类型', '销售订单')
      await close()
      await searchLayer.getByTestId('mobile-task-list-filter-trigger').and(page.locator('[title="单据类型：销售订单"]')).waitFor()
      assert(reads.some(({ method, params }) => method === 'list_role_tasks' && params.source_type === 'sales_order' && !params.assignee))
      await open()
      await Promise.all([
        page.waitForResponse((response) => response.url().endsWith('/rpc/workflow') && response.request().postDataJSON()?.method === 'list_role_tasks' && !response.request().postDataJSON()?.params.source_type),
        select(dialog, '单据类型', '全部'),
      ])
      await close()
      assert.equal(reads.findLast(({ method }) => method === 'list_role_tasks').params.source_type || '', '')
      assert.equal(await taskSearch.inputValue(), '排序', '清除来源条件保留已有搜索词')
      await cancelMobileListSearch(page)
      await chooseTab('已办')
      const historyTrigger = page.getByTestId('mobile-history-filter-trigger')
      await historyTrigger.click()
      const historyDialog = page.getByRole('dialog', { name: '筛选已办', exact: true })
      await waitForFilter(historyDialog)
      await assertMobileFilterDensity({ assert, dialog: historyDialog })
      assert.equal(await historyDialog.getByText('办理人', { exact: true }).count(), 0)
      assert.equal(await historyDialog.getByRole('button', { name: '自定义日期', exact: true }).count(), 0)
      await close(historyDialog)
      await page.evaluate(() => {
        const saved = window.history.state
        saved.mobileRoleTasksQueryPages.history = { ...saved.mobileRoleTasksQueryPages.history, assignee: '12', moduleKey: 'quality', chainKey: 'fulfillment', stageKey: 'cutting_quality', due: 'noDue', period: 'custom', dateFrom: '2026-09-01', dateTo: '2026-09-30' }
        window.history.replaceState(saved, '')
      })
      await page.reload()
      await historyTrigger.waitFor()
      await page.waitForFunction(() => {
        const query = window.history.state?.mobileRoleTasksQueryPages?.history
        return query && !query.assignee && !query.moduleKey && !query.chainKey && !query.stageKey && !query.due && !query.period && !query.dateFrom && !query.dateTo
      })
      const restoredHistory = reads.findLast(({ method, params }) => method === 'list_role_tasks' && params.view_key === 'history').params
      for (const key of ['module_key', 'chain_key', 'stage_key', 'assignee', 'due', 'date_from', 'date_to']) assert.equal(restoredHistory[key], undefined)
      await chooseTab('待办')
      await open()
      await dialog.getByRole('group', { name: '显示方式', exact: true }).getByRole('button', { name: '按任务', exact: true, pressed: true }).waitFor()
      await close()
      await page.getByRole('button', { name: '查流程与异常', exact: true }).click()
      await verifyMobileNavigationMotion(page, assert, '.mobile-workspace-tracking-views .erp-navigation-tabs', 2)
      const exceptions = page.getByRole('region', { name: '异常跟踪', exact: true })
      await exceptions.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      const counts = () => exceptions.locator('.workflow-exceptions__states .erp-filter-chip__count').allTextContents()
      assert.deepEqual(await counts(), ['1', '1', '0', '1', '0'])
      assert.equal(await exceptions.getByText(/共 \d+ 项异常/).count(), 0)
      await exceptions.getByRole('button', { name: /^已处理完/ }).click()
      await exceptions.getByText('当前条件下没有可跟踪的异常', { exact: true }).waitFor()
      assert.deepEqual(await counts(), ['1', '1', '0', '1', '0'])
      assert.equal(await exceptions.getByRole('button', { name: /^已处理完/ }).locator('.erp-filter-chip__clear').count(), 1)
      await exceptions.getByRole('button', { name: /^已处理完/ }).click()
      await exceptions.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      assert.equal(await exceptions.getByRole('button', { name: /^全部异常/ }).getAttribute('aria-pressed'), 'true')
      assert.equal(await exceptions.getByRole('button', { name: /^筛选异常跟踪/ }).count(), 0, '异常沿用状态按钮，不保留空筛选入口')

      const firstException = exceptions.locator('.workflow-exceptions__item').first()
      assert.equal(await firstException.locator('details').getAttribute('open'), null)
      assert.equal(await firstException.getByRole('button', { name: '办理加工回货检验', exact: true }).count(), 0)
      await firstException.locator('summary').click()
      await firstException.getByRole('button', { name: '办理加工回货检验', exact: true }).waitFor()
      await firstException.locator('summary').click()
      assert.equal(await firstException.locator('.workflow-exceptions__pending').getByRole('button', { name: task.task_name, exact: true }).count(), 1)
      assert.equal(await page.locator('.mobile-role-task-query').count(), 0)
      assert.equal(reads.findLast(({ method }) => method === 'list_exceptions').params.owner_role_key, undefined)
      await exceptions.getByText('未处理完', { exact: true }).click()
      const search = searchLayer.getByLabel('搜索异常单号、订单、批次或原因')
      const liveSearch = page.waitForResponse((response) => response.url().endsWith('/rpc/workflow') && response.request().postDataJSON()?.params?.keyword === '裁片')
      await submitMobileListSearch(page, search, '裁片')
      const searchParams = (await liveSearch).request().postDataJSON().params
      assert.equal(searchParams.state, 'open')
      await searchLayer.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      await searchLayer.locator('.workflow-exceptions__pending').getByRole('button', { name: task.task_name, exact: true }).click()
      await page.getByTestId('mobile-task-detail-screen').waitFor()
      await page.getByRole('button', { name: '返回搜索结果', exact: true }).click()
      assert.equal(await search.inputValue(), '裁片')
      await searchLayer.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      await cancelMobileListSearch(page)
      await exceptions.getByRole('button', { name: /^关联待办/ }).click()
      await exceptions.getByRole('button', { name: task.task_name, exact: true }).click()
      await page.getByTestId('mobile-task-detail-screen').waitFor()
      await page.getByRole('button', { name: '返回关联待办', exact: true }).click()
      await exceptions.getByRole('button', { name: task.task_name, exact: true }).waitFor()
      assert.equal(await search.count(), 0, '关联明细不重复搜索与筛选')
      const restored = reads.findLast(({ method }) => method === 'list_exceptions').params
      assert.equal(restored.keyword, undefined)
      assert.equal(restored.state, 'open')
      assert.equal(restored.view, 'tasks')
      await page.reload()
      await exceptions.getByRole('button', { name: task.task_name, exact: true }).waitFor()
      await exceptions.getByRole('heading', { name: /^关联待办/ }).waitFor()
      await verifyMobileNavigationMotion(page, assert, '.mobile-workspace-task-views .erp-navigation-tabs', 1, true)
      await chooseTab('异常跟踪')
      await exceptions.getByRole('button', { name: '返回异常跟踪', exact: true }).click()
      assert.equal(await exceptions.getByRole('button', { name: /^未处理完/u }).getAttribute('aria-pressed'), 'true')
      await exceptions.getByRole('button', { name: /^关联订单/ }).click()
      await exceptions.getByRole('heading', { name: /^关联订单/ }).waitFor()
      await exceptions.getByRole('button', { name: '返回异常跟踪', exact: true }).click()
      assert.equal(await exceptions.getByRole('button', { name: '刷新', exact: true }).count(), 0)
      assert.equal(await exceptions.getByText('查看明细', { exact: true }).count(), 0)
      const scroll = page.getByTestId('mobile-role-scroll')
      let readCount = reads.filter(({ method }) => method === 'list_exceptions').length
      await pullToRefresh(page, scroll)
      await exceptions.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-task-pull-refresh"]')?.dataset.state === 'idle')
      assert(reads.filter(({ method }) => method === 'list_exceptions').length > readCount)
      failNext = true
      await pullToRefresh(page, scroll)
      await exceptions.getByText('已保留上次结果。', { exact: true }).waitFor()
      assert.equal(await exceptions.getByText('EX-ENTRY-001', { exact: true }).count(), 1)
      await exceptions.getByRole('button', { name: '重试', exact: true }).click()
      await exceptions.getByText('已保留上次结果。', { exact: true }).waitFor({ state: 'detached' })
      browseFixture = '多条'
      await pullToRefresh(page, scroll)
      await exceptions.getByText('已显示 20 / 共 45 条', { exact: true }).waitFor()
      assert.deepEqual(await counts(), ['45', '45', '0', '45', '0'])
      failNext = true
      await scroll.evaluate((node) => { node.scrollTop = node.scrollHeight })
      await exceptions.getByRole('button', { name: '重新读取更多', exact: true }).waitFor()
      assert.equal(await exceptions.locator('.workflow-exceptions__item').count(), 20)
      await exceptions.getByRole('button', { name: '重新读取更多', exact: true }).click()
      await exceptions.getByText('已显示 40 / 共 45 条', { exact: true }).waitFor()
      assert.equal(await exceptions.locator('.ant-pagination').count(), 0)
      await exceptions.getByText('EX-ENTRY-021', { exact: true }).scrollIntoViewIfNeeded()
      const linkedTask = exceptions.locator('.workflow-exceptions__item').nth(20).getByRole('button', { name: task.task_name, exact: true })
      await linkedTask.scrollIntoViewIfNeeded()
      const originalPosition = await scroll.evaluate((node) => node.scrollTop)
      await linkedTask.click()
      await page.getByTestId('mobile-task-detail-screen').waitFor()
      await page.getByRole('button', { name: '返回异常跟踪', exact: true }).click()
      await exceptions.getByText('EX-ENTRY-021', { exact: true }).waitFor()
      assert.equal(await exceptions.locator('.workflow-exceptions__item').count(), 40)
      const restoredPosition = await scroll.evaluate((node) => node.scrollTop)
      const savedPosition = await page.evaluate(() => window.history.state.mobileWorkflowExceptions?.query?.scrollTop)
      assert(Math.abs(restoredPosition - originalPosition) < 2, `返回应恢复已读位置：${JSON.stringify({ originalPosition, restoredPosition, savedPosition })}`)
      // Keep the related entry below the sticky query bar while testing a nonzero position.
      await scroll.evaluate((node) => { node.scrollTop = 20 })
      const listPosition = await scroll.evaluate((node) => node.scrollTop)
      await exceptions.getByRole('button', { name: /^关联待办/ }).click()
      await exceptions.getByRole('heading', { name: /^关联待办/ }).waitFor()
      await exceptions.getByRole('button', { name: '返回异常跟踪', exact: true }).click()
      await exceptions.getByText('EX-ENTRY-021', { exact: true }).waitFor()
      assert.equal(await exceptions.locator('.workflow-exceptions__item').count(), 40, '关联明细返回保留已加载范围')
      const relatedRestoredPosition = await scroll.evaluate((node) => node.scrollTop)
      const relatedSavedPosition = await page.evaluate(() => window.history.state.mobileWorkflowExceptions?.query?.listPosition?.scrollTop)
      assert(Math.abs(relatedRestoredPosition - listPosition) < 2, `关联明细返回保留异常列表位置：${JSON.stringify({ listPosition, relatedRestoredPosition, relatedSavedPosition })}`)
      assert.equal(await exceptions.getByRole('button', { name: /^关联待办/ }).evaluate((node) => node === document.activeElement), true, '返回后焦点回到原入口')
      readCount = reads.filter(({ method }) => method === 'list_exceptions').length
      await pullToRefresh(page, scroll)
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-task-pull-refresh"]')?.dataset.state === 'idle')
      assert.equal(await exceptions.locator('.workflow-exceptions__item').count(), 40)
      assert.deepEqual(reads.filter(({ method }) => method === 'list_exceptions').slice(readCount).map(({ params }) => params.offset), [0, 20])
      await scroll.evaluate((node) => { node.scrollTop = node.scrollHeight })
      await exceptions.getByText('已显示全部 45 条', { exact: true }).waitFor()
      await scroll.evaluate((node) => { node.scrollTop = 0 })
      await submitMobileListSearch(page, search, '无匹配')
      await searchLayer.getByText('没有找到符合条件的记录', { exact: true }).waitFor()
      await cancelMobileListSearch(page)
      browseFixture = '无匹配'
      await pullToRefresh(page, scroll)
      await exceptions.getByText('当前条件下没有可跟踪的异常', { exact: true }).waitFor()
      assert.deepEqual(await counts(), ['0', '0', '0', '0', '0'])
      browseFixture = ''
      await pullToRefresh(page, scroll)
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-task-pull-refresh"]')?.dataset.state === 'idle')
      await exceptions.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      assert.equal(reads.findLast(({ method }) => method === 'list_exceptions').params.keyword, undefined)
      await chooseTab('待办')
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 })
        await open()
        await select(dialog, '单据类型', '销售订单')
        await assertMobileFilterDensity({ assert, dialog })
        const boxes = await dialog.evaluate((el) => ({
          left: el.getBoundingClientRect().left,
right: el.getBoundingClientRect().right,
          width: document.documentElement.clientWidth,
          scroll: document.documentElement.scrollWidth,
          client: el.querySelector('.mobile-filter-fields').clientHeight,
content: el.querySelector('.mobile-filter-fields').scrollHeight,
overflow: getComputedStyle(el.querySelector('.mobile-filter-fields')).overflowY,
        }))
        assert(boxes.left >= 0 && boxes.right <= width + 1 && boxes.scroll <= boxes.width + 1, JSON.stringify(boxes))
        assert(boxes.content <= boxes.client || boxes.overflow === 'auto', JSON.stringify(boxes))
        await close()
        await page.screenshot({ path: path.join(outputDir, `mobile-task-entry-${width}.png`) })
      }
      await open()
      await page.screenshot({ path: path.join(outputDir, 'mobile-task-entry-filter.png') })
      await close()
      browseFixture = '长文本'
      await chooseTab('异常跟踪')
      await pullToRefresh(page, scroll)
      await exceptions.getByRole('button', { name: /^全部异常\s*123456789$/ }).waitFor()
      assert.deepEqual(await counts(), ['123456789', '123456789', '0', '123456789', '0'])
      await page.setViewportSize({ width: 320, height: 844 })
      const longContent = await exceptions.evaluate((root) => ({ width: root.clientWidth, content: root.scrollWidth, pageWidth: document.documentElement.clientWidth, pageContent: document.documentElement.scrollWidth }))
      assert(longContent.content <= longContent.width + 1 && longContent.pageContent <= longContent.pageWidth + 1, JSON.stringify(longContent))
      await page.screenshot({ path: path.join(outputDir, 'mobile-exceptions-long-320.png') })
      browseFixture = ''
      await pullToRefresh(page, scroll)
      await exceptions.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: path.join(outputDir, 'mobile-exceptions-light-390.png') })
      await page.getByTestId('mobile-role-nav-mine').click()
      await clickMobileThemeOption(page, '暗色')
      await page.getByTestId('mobile-role-nav-tasks').click()
      await chooseTab('异常跟踪')
      await exceptions.getByText('EX-ENTRY-001', { exact: true }).waitFor()
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 })
        await waitForFiniteAnimations(page)
        const searchBox = await page.getByTestId('mobile-list-search-toggle').boundingBox()
        const geometry = await exceptions.evaluate((node) => {
          const controls = node.querySelector('.workflow-exceptions__controls').getBoundingClientRect()
          const views = node.querySelector('.workflow-exceptions__summary').getBoundingClientRect()
          const first = node.querySelector('.workflow-exceptions__item').getBoundingClientRect()
          return { firstTop: first.top, controlsTop: controls.top, viewsHeight: views.height, width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }
        })
        assert(searchBox.width >= 44 && searchBox.height >= 44)
        assert(geometry.firstTop - geometry.controlsTop < 180 && geometry.viewsHeight <= 56, JSON.stringify(geometry))
        assert(geometry.scroll <= geometry.width + 1, JSON.stringify(geometry))
        assert.equal(await exceptions.getByRole('button', { name: /^筛选异常跟踪/ }).count(), 0)
        await page.screenshot({ path: path.join(outputDir, `mobile-exceptions-compact-${width}.png`) })
      }
      await page.screenshot({ path: path.join(outputDir, 'mobile-task-entry-exceptions-dark.png') })
    },
  }
}
