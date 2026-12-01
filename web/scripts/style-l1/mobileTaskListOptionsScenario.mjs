import { cancelMobileListSearch, mobileSearchPage, openMobileListSearch, scrollMobileTaskListToEnd, submitMobileListSearch } from './mobileListSearchActions.mjs'
import { clickMobileThemeOption } from './mobileTaskThemeAssertions.mjs'
import { clickTaskCardContent } from './taskCopyAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { assertFilterAffordance, assertMobileSearchAffordance } from './controlAffordanceAssertions.mjs'
import {
  assertMobileFilterEdgePositions,
  assertMobileFilterOutsideDismissal,
} from './mobileFilterPopoverAssertions.mjs'
import { assertMobileFilterClearControl } from './mobileFilterConsistencyAssertions.mjs'

export async function chooseMobileFilterOption(control, label) {
  await control.getByRole('button', { name: label, exact: true }).click()
}

export function mobileTaskListOptionsScenario({ assert, path, outputDir }) {
  const baseTime = 1_788_840_000
  const tasks = Array.from({ length: 64 }, (_, index) => ({
    id: 97000 + index,
    version: 1,
    task_code: `STYLE-L1-SORT-${index}`,
    task_name: `排序模拟任务 ${index}`,
    task_group: 'engineering_check',
    owner_role_key: 'engineering',
    task_status_key: index % 3 === 0 ? 'blocked' : 'ready',
    required_capability_key: 'workflow.task.approve',
    source_type: 'style_task',
    source_id: index + 1,
    source_no: `SORT-${index}`,
    created_at: baseTime + Math.floor(index / 2) * 60,
    updated_at: baseTime + (64 - index) * 60,
    due_at:
      index % 5 === 0 ? null : baseTime + Math.floor((64 - index) / 2) * 60,
    priority: index % 4,
    blocked_reason: index % 3 === 0 ? '等待确认' : '',
    payload: {},
  }))
  const permissions = [
    'mobile.engineering.access',
    'workflow.task.read',
    'workflow.task.approve',
  ]
  return {
    name: 'mobile-task-list-sort-and-status',
    path: '/m/engineering/tasks',
    auth: 'admin',
    customerKey: 'yoyoosun',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    adminProfile: {
      username: 'style-l1-task-order',
      is_super_admin: false,
      roles: [{ role_key: 'engineering', name: '工程' }],
      permissions,
      menus: [],
    },
    effectiveSession: {
      configRevision: 'style-l1-task-order',
      configHash: 'style-l1-task-order-hash',
      customer: { key: 'yoyoosun', name: '永绅' },
      pages: [],
      actions: permissions,
      workflow_visible_owner_role_keys_by_capability: {
        'workflow.task.read': ['engineering'],
        'workflow.task.approve': ['engineering'],
      },
      fieldPolicies: {},
      workPools: [],
      source: 'active_customer_config_revision',
    },
    workflowTaskFixtures: [
      ...tasks,
      {
        ...tasks[0],
        id: 98000,
        task_code: 'STYLE-L1-SORT-DONE',
        task_name: '已办模拟任务',
        task_status_key: 'done',
        completed_at: baseTime + 7200,
      },
    ],
    beforeNavigate: async (page) => {
      await page.route('**/rpc/workflow', (route) => {
        const { id, method, params } = route.request().postDataJSON()
        if (method !== 'list_role_tasks' || params.limit !== 1) return route.fallback()
        return route.fulfill({ json: {
          jsonrpc: '2.0', id, result: { code: 0, data: {
            items: [tasks[1]], has_more: true, next_cursor: 'navigation-counts',
            counts: { ready: 888, blocked: 0, todo: 888, done: 999, rejected: 0, withdrawn: 0, history: 999, total: 1887, approval: 888, risk: 0, overdue: 0 },
            status_counts: { ready: 888, blocked: 0 },
            risk_scope: 'role', server_time: baseTime,
          } },
        } })
      })
    },
    verify: async (page) => {
      const searchPage = mobileSearchPage(page)
      const searchRoot = searchPage.getByRole('search')
      await openMobileListSearch(page)
      await searchRoot.waitFor()
      await assertMobileSearchAffordance(searchRoot)
      await cancelMobileListSearch(page)

      const rows = page.locator('.erp-mobile-list-item')
      const range = page.getByTestId('mobile-task-list-range')
      const scroller = page.getByTestId('mobile-role-scroll')
      const filterTrigger = page.getByTestId('mobile-task-list-filter-trigger')
      const assertRiskFilters = async (theme) => {
        const filters = page.getByTestId('mobile-role-risk-filters')
        const warning = page.getByTestId('mobile-role-risk-filter-warning')
        const overdue = page.getByTestId('mobile-role-risk-filter-notice')
        await page.evaluate(() => document.fonts.ready)
        assert.equal(await filters.getAttribute('role'), 'group')
        assert.equal(await filters.getByRole('tab').count(), 0)
        if (await overdue.getAttribute('aria-pressed') === 'true') await warning.click()
        await page.waitForFunction(() => {
          const counts = document.querySelectorAll('[data-testid="mobile-role-risk-filters"] .erp-filter-chip__count')
          return counts.length === 2 && Array.from(counts).every((item) => /^\d+$/.test(item.textContent.trim())) && document.querySelectorAll('.mobile-role-message-card').length > 0
        })
        const filterLabel = await filterTrigger.getAttribute('aria-label')
        const counts = await filters.locator('.erp-filter-chip__count').allTextContents()
        for (const width of [320, 390, 430]) {
          await page.setViewportSize({ width, height: 844 })
          await assertFilterAffordance(filters.getByRole('button'), 44, { mobileVisualHeight: 40 })
          const geometry = await filters.evaluate((node) => {
            const box = node.getBoundingClientRect()
            const buttons = Array.from(node.querySelectorAll('button')).map((button) => {
              const label = button.querySelector('.erp-filter-chip__label').getBoundingClientRect()
              const count = button.querySelector('.erp-filter-chip__count').getBoundingClientRect()
              return { box: button.getBoundingClientRect().toJSON(), centerDelta: Math.abs((label.top + label.bottom - count.top - count.bottom) / 2) }
            })
            const row = node.closest('.mobile-role-task-query').getBoundingClientRect()
            return { width: node.clientWidth, scrollWidth: node.scrollWidth, edgesVisible: Boolean(node.querySelector(':scope > .app-scroll-edges:not([hidden])[data-left="true"],:scope > .app-scroll-edges:not([hidden])[data-right="true"]')), box: box.toJSON(), buttons, rowHeight: row.height, pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }
          })
          assert(geometry.pageOverflow <= 1, JSON.stringify(geometry))
          assert(geometry.scrollWidth <= geometry.width + 1, JSON.stringify(geometry))
          assert.equal(geometry.edgesVisible, false, `${theme}/${width} 两项筛选完整显示时不得渐隐`)
          assert(Math.abs(geometry.rowHeight - 46) <= 1, `风险操作仍在 46px 高的单行内：${JSON.stringify(geometry)}`)
          assert(geometry.buttons.every((item) => item.centerDelta <= 1 && item.box.right <= geometry.box.right + 1), JSON.stringify(geometry))
        }
        await page.setViewportSize({ width: 390, height: 844 })
        const before = await filters.boundingBox()
        await overdue.focus()
        await page.keyboard.press('Enter')
        assert.equal(await overdue.getAttribute('aria-pressed'), 'true')
        assert.equal(await warning.getAttribute('aria-pressed'), 'false')
        await page.waitForFunction(() => document.querySelectorAll('.mobile-role-message-card').length > 0)
        const overdueIDs = await page.locator('.mobile-role-message-card').evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.mobileTaskId)))
        assert(overdueIDs.length > 0, '超时筛选需要实际匹配的任务')
        assert(overdueIDs.every((id) => tasks.some((task) => task.id === id && task.due_at && task.due_at < Date.now() / 1000)), '超时结果只含已超过截止时间的风险任务')
        await assertFilterAffordance(filters.getByRole('button'), 44, { mobileVisualHeight: 40 })
        await warning.focus()
        await page.keyboard.press('Space')
        assert.equal(await warning.getAttribute('aria-pressed'), 'true')
        assert.equal(await overdue.getAttribute('aria-pressed'), 'false')
        await page.waitForFunction((expected) => {
          const counts = Array.from(document.querySelectorAll('[data-testid="mobile-role-risk-filters"] .erp-filter-chip__count'), (node) => node.textContent.trim())
          return counts.length === expected.length && counts.every((count, index) => count === expected[index].trim())
        }, counts)
        assert.equal(await filterTrigger.getAttribute('aria-label'), filterLabel)
        assert.deepEqual(await filters.locator('.erp-filter-chip__count').allTextContents(), counts)
        const after = await filters.boundingBox()
        assert(Math.abs(before.height - after.height) <= 1, '切换风险筛选后高度稳定')
        if (theme === 'light') {
          await scroller.evaluate((node) => node.scrollTo({ top: 420, behavior: 'instant' }))
          assert(await scroller.evaluate((node) => node.scrollTop > 0), '风险列表需实际发生滚动')
          const pinned = await filters.boundingBox()
          assert(Math.abs(pinned.y - after.y) <= 1, '风险筛选与搜索整体吸顶')
        }
        await scroller.evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }))
        await page.screenshot({ path: path.join(outputDir, `mobile-risk-filters-${theme}.png`) })
      }
      const ids = () =>
        rows.evaluateAll((elements) =>
          elements.map((element) => Number(element.dataset.mobileTaskId))
        )
      const waitCount = async (count) =>
        page.waitForFunction(
          (expected) =>
            document.querySelectorAll('.erp-mobile-list-item').length ===
            expected,
          count
        )
      const waitFirst = async (id) =>
        page.waitForFunction(
          (expected) =>
            Number(
              document.querySelector('.erp-mobile-list-item')?.dataset
                .mobileTaskId
            ) === expected,
          id
        )
      const openFilters = async (contextLabel = '任务') => {
        await filterTrigger.click()
        const dropdown = page.getByRole('dialog', {
          name: `筛选${contextLabel}`,
          exact: true,
        })
        await dropdown.waitFor({ state: 'visible' })
        assert.equal(await dropdown.getByRole('textbox', { name: '搜索办理人', exact: true }).count(), 0, '少量办理人直接点选')
        return dropdown
      }
      const tapCloseFilter = async (dropdown) => {
        const bounds = await dropdown.getByRole('button', { name: '关闭筛选', exact: true }).boundingBox()
        await page.touchscreen.tap(
          bounds.x + bounds.width / 2,
          bounds.y + bounds.height / 2
        )
      }
      const chooseFilter = async (dropdown, label) => {
        const sort = { 最近进入: 'newest', 截止最早: 'due', 等待最久: 'oldest' }[label]
        if (sort) await chooseMobileFilterOption(dropdown.getByRole('group', { name: '任务排序', exact: true }), label)
        else await dropdown.getByText(label, { exact: true }).click()
        assert(await dropdown.isVisible(), '即时筛选保持浮层打开，允许连续切换')
        await dropdown
          .getByRole('button', { name: '关闭筛选', exact: true })
          .click()
        await dropdown.waitFor({ state: 'hidden' })
      }
      const applyFilters = async ({ sort, status, contextLabel = '任务' }) => {
        if (sort) await chooseFilter(await openFilters(contextLabel), sort)
        if (status) await chooseFilter(await openFilters(contextLabel), status)
      }

      await waitFirst(97063)
      assert.match(await range.innerText(), /已显示 12 项.*共 64 项/u)
      assert.equal(await filterTrigger.getAttribute('aria-label'), '筛选任务')

      await page.getByTestId('mobile-role-filter-overdue').click()
      const deadlineFilters = await openFilters()
      await deadlineFilters.getByRole('group', { name: '截止时间', exact: true }).getByRole('button', { name: '未设置到期', exact: true }).click()
      assert.equal(await page.getByTestId('mobile-role-filter-overdue').getAttribute('aria-pressed'), 'false', '具体截止条件替换超时快捷范围')
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-task-list-range"]')?.textContent.includes('共 13 项'))
      const sourceOption = deadlineFilters.getByRole('group', { name: '单据类型', exact: true }).getByRole('button', { name: '来源待核对', exact: true })
      await sourceOption.waitFor({ timeout: 5000 })
      await Promise.all([
        page.waitForRequest((request) => request.url().endsWith('/rpc/workflow') && request.postDataJSON()?.method === 'list_role_tasks' && request.postDataJSON()?.params.due === 'noDue' && request.postDataJSON()?.params.source_type === 'style_task'),
        sourceOption.click(),
      ])
      await deadlineFilters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await deadlineFilters.waitFor({ state: 'hidden' })
      await chooseFilter(await openFilters(), '全部截止时间')
      await waitFirst(97063)
      const sourceFilters = await openFilters()
      await sourceFilters.getByRole('group', { name: '单据类型', exact: true }).getByRole('button', { name: '全部', exact: true }).click()
      await sourceFilters.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await waitFirst(97063)
      assert.match(await range.innerText(), /共 64 项/u)
      const approvalShortcut = page.getByTestId('mobile-role-filter-approval')
      await approvalShortcut.click()
      assert.equal(await approvalShortcut.locator('.erp-filter-chip__clear').count(), 1)
      await approvalShortcut.click()
      assert.equal(await approvalShortcut.getAttribute('aria-pressed'), 'false')
      await waitFirst(97063)

      const taskTabs = page.getByRole('tablist', { name: '任务状态', exact: true })
      await taskTabs.getByRole('tab', { name: '待办 888', exact: true }).waitFor()
      await taskTabs.getByRole('tab', { name: '已办 999', exact: true }).waitFor()
      for (const width of [320, 390, 440]) {
        await page.setViewportSize({ width, height: 844 })
        const geometry = await page.evaluate(() => {
          const rect = (selector) =>
            document.querySelector(selector)?.getBoundingClientRect().toJSON()
          const views = document.querySelector('.mobile-workspace-task-views')
          const tabItems = Array.from(views.querySelectorAll('[role="tab"]'), (tab) => {
            const label = tab.firstElementChild.getBoundingClientRect()
            const count = tab.lastElementChild.getBoundingClientRect()
            return {
              box: tab.getBoundingClientRect().toJSON(),
              overflow: tab.scrollWidth - tab.clientWidth,
              singleLine: Math.abs(label.top - count.top) <= 1,
            }
          })
          const selected = document.querySelector(
            '.mobile-role-task-filters .erp-filter-chip[aria-pressed="true"]'
          )
          return {
            clientWidth: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
            query: rect('.mobile-role-task-query'),
            views: views.getBoundingClientRect().toJSON(),
            tracking: rect('.mobile-workspace-tracking-action'),
            search: rect('.mobile-workspace-task-views .erp-mobile-list-search-trigger'),
            filter: rect('.mobile-role-task-query .mobile-filter-control'),
            tabs: rect('.mobile-workspace-task-views .erp-sliding-tab-list'),
            tabItems,
            chips: rect('.mobile-role-task-filters'),
            selectedShadow: selected
              ? getComputedStyle(selected).boxShadow
              : null,
            checkCount: document.querySelectorAll('.erp-filter-chip__check')
              .length,
          }
        })
        assert(
          geometry.scrollWidth <= geometry.clientWidth + 1,
          JSON.stringify(geometry)
        )
        assert(
          geometry.query.height === 46 && geometry.filter.height === 46,
          `快捷项和统一筛选保持同一行：${JSON.stringify(geometry)}`
        )
        assert(
          geometry.tabs.right <= geometry.search.x - 6 && Math.abs(geometry.tabs.y - geometry.search.y) <= 1,
          `搜索入口与主视图同行并保留清晰间距：${JSON.stringify(geometry)}`
        )
        assert(
          geometry.views.height <= 47 &&
            geometry.tabs.right <= geometry.tracking.left - 5 &&
            geometry.tracking.right <= geometry.search.left - 5 &&
            geometry.search.right <= geometry.views.right + 1 &&
            [geometry.tracking, geometry.search, ...geometry.tabItems.map(({ box }) => box)]
              .every(({ width, height, top, bottom }) => width >= 44 && height >= 44 && top >= geometry.views.top - 1 && bottom <= geometry.views.bottom + 1) &&
            geometry.tabItems.every(({ box, overflow, singleLine }) =>
              overflow <= 1 && singleLine && box.left >= geometry.tabs.left - 1 && box.right <= geometry.tabs.right + 1),
          `${width}px 页签、三位计数、查流程与搜索完整同行：${JSON.stringify(geometry)}`
        )
        assert(
          geometry.chips.bottom - geometry.query.top <= 110,
          `列表顶部控制区保持紧凑：${JSON.stringify(geometry)}`
        )
        assert.equal(geometry.checkCount, 0, '选中控件不使用勾选图标')
        assert.equal(
          geometry.selectedShadow,
          'none',
          '快捷筛选不使用粗底边或阴影'
        )
        if (width === 320) await page.screenshot({ path: path.join(outputDir, 'mobile-task-three-digit-toolbar-320.png') })
        await assertMobileFilterEdgePositions({
          page,
          assert,
          trigger: filterTrigger,
          dialog: page.getByRole('dialog', { name: '筛选任务', exact: true }),
        })
      }
      await page.setViewportSize({ width: 390, height: 844 })

      for (const fromField of [false, true]) {
        const escapeDropdown = await openFilters()
        if (fromField) await escapeDropdown.getByRole('group', { name: '任务排序', exact: true }).getByRole('button', { name: '最近进入', exact: true }).focus()
        await page.keyboard.press('Escape')
        await escapeDropdown.waitFor({ state: 'hidden' })
        await page.waitForFunction(
          () =>
            document.activeElement?.getAttribute('data-testid') ===
            'mobile-task-list-filter-trigger'
        )
        assert.equal(
          await filterTrigger.getAttribute('aria-label'),
          '筛选任务',
          'Escape 只关闭浮层，不改变查询'
        )
      }

      const immediateDropdown = await openFilters()
      assert.equal(await immediateDropdown.locator('details').count(), 0, '手机常用条件保持直接可见')
      assert.equal(await immediateDropdown.locator('.ant-select').count(), 0, '固定来源、状态与任务排序均直接点选')
      for (const label of ['任务状态筛选', '截止时间']) await immediateDropdown.getByRole('group', { name: label, exact: true }).waitFor()
      await immediateDropdown.getByRole('group', { name: '任务排序', exact: true }).waitFor()
      await page.waitForFunction((panel) => {
        const popup = panel.closest('.mobile-filter-popover')
        return panel.contains(document.activeElement) && popup && getComputedStyle(popup).opacity === '1'
      }, await immediateDropdown.elementHandle())
      const controls = await immediateDropdown.locator('.mobile-filter-options .erp-filter-chip').evaluateAll((nodes) => nodes.map((node) => ({ height: node.getBoundingClientRect().height, overflow: node.scrollWidth - node.clientWidth })))
      assert(controls.length > 0 && controls.every(({ height, overflow }) => height >= 44 && overflow <= 1), JSON.stringify(controls))
      await chooseMobileFilterOption(immediateDropdown.getByRole('group', { name: '任务排序', exact: true }), '截止最早')
      assert(await immediateDropdown.isVisible(), '点选立即生效且保留筛选面板')
      await chooseMobileFilterOption(immediateDropdown.getByRole('group', { name: '任务排序', exact: true }), '最近进入')
      await chooseFilter(immediateDropdown, '等待最久')
      await waitFirst(97001)
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选任务，已应用 1 项',
        '下拉层内选择应立即生效'
      )
      assert(
        await filterTrigger.evaluate((node) => node === document.activeElement),
        '收起后焦点返回筛选入口'
      )
      await assertMobileFilterOutsideDismissal({
        page,
        assert,
        trigger: filterTrigger,
        dialog: page.getByRole('dialog', { name: '筛选任务', exact: true }),
      })
      await waitFirst(97001)

      const resetDropdown = await openFilters()
      await resetDropdown
        .getByRole('button', { name: '重置筛选', exact: true })
        .click()
      assert(await resetDropdown.isVisible(), '重置后浮层保持打开')
      await resetDropdown
        .getByRole('button', { name: '关闭筛选', exact: true })
        .click()
      await resetDropdown.waitFor({ state: 'hidden' })
      await waitFirst(97063)
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选任务',
        '重置应立即恢复默认条件'
      )
      await applyFilters({ sort: '截止最早', status: '阻塞' })
      const applied = page.getByRole('group', { name: '当前任务筛选', exact: true })
      await assertMobileFilterClearControl({ assert, trigger: filterTrigger })
      await page.getByRole('button', { name: '清空任务筛选', exact: true }).tap()
      await waitFirst(97063)
      assert.equal(await filterTrigger.getAttribute('aria-label'), '筛选任务')
      assert.equal(await filterTrigger.getAttribute('aria-expanded'), 'false')
      assert(await filterTrigger.evaluate((node) => document.activeElement === node))
      assert.equal(await applied.count(), 0)
      await applyFilters({ sort: '截止最早', status: '阻塞' })
      await waitFirst(97063)
      await waitCount(12)
      assert.match(await range.innerText(), /共 22 项/u)
      assert((await ids()).every((id) => (id - 97000) % 3 === 0))
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选任务，已应用 2 项'
      )

      while ((await rows.count()) < 22) {
        const previous = await rows.count()
        await scrollMobileTaskListToEnd(page)
        await page.waitForFunction(
          (count) =>
            document.querySelectorAll('.erp-mobile-list-item').length > count,
          previous
        )
      }
      const deadlineOrder = await ids()
      const orderedTasks = deadlineOrder.map((id) =>
        tasks.find((task) => task.id === id)
      )
      for (let index = 1; index < orderedTasks.length; index += 1) {
        assert(
          (orderedTasks[index - 1].due_at || Infinity) <=
            (orderedTasks[index].due_at || Infinity),
          '截止排序覆盖已加载的全部阻塞任务且缺值置后'
        )
      }

      await page.getByTestId('mobile-role-filter-approval').click()
      await waitCount(12)
      assert.equal(await filterTrigger.getAttribute('aria-label'), '筛选任务，已应用 2 项', '审批快捷条件在原胶囊表达，不重复计数')
      const selectedID = (await ids())[0]
      await clickTaskCardContent(
        rows.first(),
        rows.first().locator('.erp-task-identity__card-heading')
      )
      await page
        .getByTestId('mobile-task-detail-screen')
        .waitFor({ state: 'visible' })
      await page.reload()
      await page
        .getByTestId('mobile-task-detail-screen')
        .waitFor({ state: 'visible' })
      await page
        .getByRole('button', { name: '返回任务列表', exact: true })
        .click()
      await waitFirst(selectedID)
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选任务，已应用 2 项',
        '进入详情并返回后保留筛选条件'
      )
      assert.equal(await page.getByTestId('mobile-role-filter-approval').getAttribute('aria-pressed'), 'true', '返回后保留审批快捷范围')

      const search = searchRoot.getByRole('searchbox')
      await submitMobileListSearch(page, search, '不存在的模拟订单')
      await page
        .getByText('没有找到符合条件的记录', { exact: true })
        .waitFor({ state: 'visible' })
      await cancelMobileListSearch(page)
      await waitFirst(97063)
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选任务，已应用 2 项',
        '取消搜索保留任务筛选'
      )
      assert.equal(await page.getByTestId('mobile-role-filter-approval').getAttribute('aria-pressed'), 'true', '取消搜索保留审批快捷范围')

      const appliedResetDropdown = await openFilters()
      await appliedResetDropdown
        .getByRole('button', { name: '重置筛选', exact: true })
        .click()
      assert(await appliedResetDropdown.isVisible(), '重置后浮层保持打开')
      await appliedResetDropdown
        .getByRole('button', { name: '关闭筛选', exact: true })
        .click()
      await appliedResetDropdown.waitFor({ state: 'hidden' })
      await waitFirst(97063)
      assert.match(await range.innerText(), /共 64 项/u)
      assert.equal(await page.getByTestId('mobile-role-filter-approval').getAttribute('aria-pressed'), 'true', '重置额外条件保留审批快捷范围')
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选任务',
        '重置应立即清除任务筛选'
      )
      await applyFilters({ sort: '等待最久', status: '阻塞' })
      await waitFirst(97000)
      await page.getByTestId('mobile-role-nav-tasks').click()
      await page
        .getByLabel('任务状态', { exact: true })
        .getByText('已办', { exact: true })
        .click()
      await waitFirst(98000)
      assert.equal(await rows.count(), 1, '已办不受待办状态筛选影响')
      assert.equal(
        await page.getByTestId('mobile-history-filter-trigger').count(),
        1,
        '已办展示独立的处理时间与结果筛选'
      )
      await page
        .getByLabel('任务状态', { exact: true })
        .getByText('待办', { exact: true })
        .click()
      await waitFirst(97000)
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选任务，已应用 2 项',
        '返回待办后恢复原筛选'
      )

      await page.getByTestId('mobile-role-nav-messages').click()
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="mobile-task-list-filter-trigger"]')
            ?.getAttribute('aria-label') === '筛选风险'
      )
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选风险',
        '首次进入风险页使用该页默认筛选'
      )
      await assertRiskFilters('light')
      const overdueRisk = page.getByTestId('mobile-role-risk-filter-notice')
      await overdueRisk.click()
      const riskDates = await openFilters('风险')
      await riskDates.getByRole('group', { name: '截止时间', exact: true }).getByRole('button', { name: '未设置到期', exact: true }).click()
      await page.waitForFunction(() => document.querySelector('[data-testid="mobile-role-risk-filter-notice"]')?.getAttribute('aria-pressed') === 'false')
      await riskDates.getByRole('button', { name: '关闭筛选', exact: true }).click()
      await riskDates.waitFor({ state: 'hidden' })
      await page.evaluate(() => window.history.replaceState({ ...window.history.state, mobileRoleTasksMessageTab: 'notice' }, ''))
      await page.reload()
      await overdueRisk.waitFor()
      assert.equal(await overdueRisk.getAttribute('aria-pressed'), 'false', '恢复旧查询时丢弃冲突的超时快捷范围')
      await chooseFilter(await openFilters('风险'), '全部截止时间')
      assert.equal(await overdueRisk.getAttribute('aria-pressed'), 'false', '清空截止条件不恢复旧超时范围')
      await applyFilters({ sort: '截止最早', contextLabel: '风险' })
      await submitMobileListSearch(page, search, 'SORT-6')
      await searchPage.getByRole('region', { name: '搜索结果' }).getByRole('status').first().waitFor()
      await cancelMobileListSearch(page)
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选风险，已应用 1 项'
      )
      await page.reload()
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="mobile-task-list-filter-trigger"]')
            ?.getAttribute('aria-label') === '筛选风险，已应用 1 项'
      )
      await page.getByTestId('mobile-role-nav-tasks').click()
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="mobile-task-list-filter-trigger"]')
            ?.getAttribute('aria-label') === '筛选任务，已应用 2 项'
      )
      await page.getByTestId('mobile-role-nav-messages').click()
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="mobile-task-list-filter-trigger"]')
            ?.getAttribute('aria-label') === '筛选风险，已应用 1 项'
      )
      const riskDropdown = await openFilters('风险')
      await page.waitForTimeout(250)
      await riskDropdown.waitFor({ state: 'visible' })
      await page.screenshot({
        path: path.join(
          outputDir,
          'mobile-risk-list-filter-dropdown-light.png'
        ),
      })
      await riskDropdown
        .getByRole('button', { name: '重置筛选', exact: true })
        .click()
      assert(await riskDropdown.isVisible(), '重置后浮层保持打开')
      await riskDropdown
        .getByRole('button', { name: '关闭筛选', exact: true })
        .click()
      await riskDropdown.waitFor({ state: 'hidden' })
      assert.equal(
        await filterTrigger.getAttribute('aria-label'),
        '筛选风险',
        '风险页重置只恢复风险页默认条件'
      )
      await overdueRisk.tap()
      await applyFilters({ sort: '截止最早', contextLabel: '风险' })
      assert.equal(await filterTrigger.getAttribute('aria-label'), '筛选风险，已应用 1 项', '超时快捷条件在原胶囊表达，不重复计数')
      await page.getByRole('button', { name: '清空风险筛选', exact: true }).tap()
      assert.equal(await filterTrigger.getAttribute('aria-label'), '筛选风险')
      assert.equal(await overdueRisk.getAttribute('aria-pressed'), 'true', '清空额外条件保留超时快捷条件')
      await page.reload()
      await page.getByRole('button', { name: '筛选风险', exact: true }).waitFor()
      assert.equal(await overdueRisk.getAttribute('aria-pressed'), 'true', '刷新后保留超时快捷条件')
      await page.getByTestId('mobile-role-nav-tasks').click()
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="mobile-task-list-filter-trigger"]')
            ?.getAttribute('aria-label') === '筛选任务，已应用 2 项'
      )
      await waitFirst(97000)

      await page.setViewportSize({ width: 320, height: 568 })
      const narrowDropdown = await openFilters()
      await waitForFiniteAnimations(page)
      const narrowGeometry = await page.evaluate(() => {
        const root = document.querySelector('.mobile-filter-popover')
        const panel = root?.querySelector('.mobile-filter-panel')
        return {
          viewport: {
            width: document.documentElement.clientWidth,
            height: document.documentElement.clientHeight,
          },
          scrollWidth: document.documentElement.scrollWidth,
          root: root?.getBoundingClientRect().toJSON(),
          panel: panel?.getBoundingClientRect().toJSON(),
          footer: panel?.querySelector('footer').getBoundingClientRect().toJSON(),
        }
      })
      assert(
        narrowGeometry.scrollWidth <= narrowGeometry.viewport.width + 1,
        JSON.stringify(narrowGeometry)
      )
      assert(
        narrowGeometry.root.x >= 0 &&
          narrowGeometry.root.y >= 0 &&
          narrowGeometry.root.right <= narrowGeometry.viewport.width + 1 &&
          narrowGeometry.root.bottom <= narrowGeometry.viewport.height + 1 &&
          narrowGeometry.panel.top >= 11 &&
          narrowGeometry.panel.bottom <= narrowGeometry.viewport.height - 11 &&
          narrowGeometry.footer.bottom <= narrowGeometry.panel.bottom + 1,
        `窄屏任务筛选下拉层保持在视口内：${JSON.stringify(narrowGeometry)}`
      )
      await tapCloseFilter(narrowDropdown)
      await narrowDropdown.waitFor({ state: 'hidden' })

      await page.setViewportSize({ width: 390, height: 844 })
      await scroller.evaluate((node) => {
        node.scrollTop = 0
      })
      await page.screenshot({
        path: path.join(outputDir, 'mobile-task-list-options-light.png'),
        fullPage: true,
      })
      const lightDropdown = await openFilters()
      await page.waitForTimeout(350)
      await page.screenshot({
        path: path.join(
          outputDir,
          'mobile-task-list-filter-dropdown-light.png'
        ),
      })
      await tapCloseFilter(lightDropdown)
      await lightDropdown.waitFor({ state: 'hidden' })

      await clickMobileThemeOption(page, '暗色')
      const darkDropdown = await openFilters()
      await page.waitForTimeout(350)
      const darkColors = await darkDropdown.evaluate((node) => {
        const surface = node.closest('.ant-popover-inner') || node
        return {
          background: getComputedStyle(surface).backgroundColor,
          color: getComputedStyle(node).color,
        }
      })
      assert.notEqual(darkColors.background, 'rgb(255, 255, 255)')
      assert.notEqual(darkColors.background, darkColors.color)
      await page.screenshot({
        path: path.join(outputDir, 'mobile-task-list-filter-dropdown-dark.png'),
      })
      await tapCloseFilter(darkDropdown)
      await darkDropdown.waitFor({ state: 'hidden' })
      await page.getByTestId('mobile-role-nav-messages').click()
      await assertRiskFilters('dark')
    },
  }
}
