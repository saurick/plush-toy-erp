import { cancelMobileListSearch, mobileSearchPage, openMobileListSearch } from './mobileListSearchActions.mjs'
import { mobileTaskListOptionsScenario } from './mobileTaskListOptionsScenario.mjs'
import { createDashboardTaskScenarios } from './dashboardTaskScenarios.mjs'
import { verifyMobileNavigationMotion } from './slidingMotionAssertions.mjs'
import { currentBusinessDate } from '../../src/erp/utils/businessDate.mjs'
import { buildWorkflowTaskCalendarMock, matchesWorkflowTaskMockListFilters } from '../../src/mocks/workflowTaskBoardMock.mjs'
import { shiftCalendarMonth } from '../../src/erp/utils/workflowTaskCalendar.mjs'
import { WORKFLOW_TASKS_CHANGED } from '../../src/erp/utils/workflowTaskChanges.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { assertBoxedTabAffordance } from './controlAffordanceAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { withDeadline } from './boundedWait.mjs'

async function verifyCalendarAlignment(calendar, assert) {
  const geometry = await calendar.evaluate((root) => {
    const center = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2, width, height }
    }
    const day = root.querySelector('button[data-date][aria-pressed="true"]')
    const selection = day.querySelector('.workflow-task-calendar__date')
    const number = day.querySelector('.workflow-task-calendar__number')
    const toolbar = root.querySelector('.workflow-task-calendar__toolbar')
    const trigger = toolbar.querySelector('.workflow-task-calendar__year-trigger')
    const week = [...root.querySelectorAll('.workflow-task-calendar__week span')]
    const dayCells = [...root.querySelector('.workflow-task-calendar__grid').children]
    return {
      selected: day.dataset.date,
      selection: center(selection),
      number: center(number),
      toolbar: center(toolbar),
      month: center(trigger),
      headerGap: toolbar.querySelector('.workflow-task-calendar__navigation').getBoundingClientRect().left - trigger.getBoundingClientRect().right,
      columnOffsets: dayCells.flatMap((node, index) => node.matches('button') ? [Math.abs(center(node).x - center(week[index % 7]).x)] : []),
      overflow: root.scrollWidth - root.clientWidth,
      foreground: getComputedStyle(number).color,
      background: getComputedStyle(selection).backgroundColor,
      dayStyle: { display: getComputedStyle(day).display, padding: getComputedStyle(day).padding, lineHeight: getComputedStyle(number).lineHeight },
    }
  })
  assert(Math.abs(geometry.selection.x - geometry.number.x) <= 1 && Math.abs(geometry.selection.y - geometry.number.y) <= 1, `date number is centered in its selection: ${JSON.stringify(geometry)}`)
  assert(Math.abs(geometry.toolbar.x - geometry.month.x) <= 1, `month title is centered in the whole toolbar: ${JSON.stringify(geometry)}`)
  assert(geometry.headerGap >= 0, `larger month title does not overlap navigation: ${JSON.stringify(geometry)}`)
  assert(Math.max(...geometry.columnOffsets) <= 1, `weekdays and dates share column centers: ${JSON.stringify(geometry)}`)
  assert(geometry.overflow <= 1, `calendar has no horizontal overflow: ${JSON.stringify(geometry)}`)
  assert(getContrastRatio(parseRgb(geometry.foreground), parseRgb(geometry.background)) >= 4.5, `selected date remains readable: ${JSON.stringify(geometry)}`)
  return geometry
}

async function verifyYearSelection(calendar, assert, { month, mobile, calls, screenshot }) {
  const page = calendar.page()
  const year = Number(month.slice(0, 4))
  const trigger = calendar.getByRole('button', { name: /月，选择年份$/u })
  const picker = calendar.getByRole('group', { name: '选择年份' })
  const panel = calendar.locator('.workflow-task-calendar__month')
  const choice = (value) => picker.getByRole('button', { name: `${value}年`, exact: true })
  const focused = (button) => button.evaluate((node) => node === document.activeElement)
  const idle = calendar.locator('.workflow-task-calendar__agenda[aria-busy="false"]')
  await calendar.locator(`button[data-date="${month}-12"]`).click()
  await idle.getByText('当前筛选下暂无待办', { exact: true }).waitFor()
  const original = page.url()
  const before = calls.length
  const { height } = await panel.boundingBox()
  await trigger.press('Enter')
  await picker.waitFor()
  assert(await focused(choice(year)), '键盘打开后定位正在查看的年份')
  assert.equal(await choice(year).getAttribute('aria-pressed'), 'true')
  assert.equal(await picker.getByRole('button', { name: /^\d{4}年$/u }).count(), 12)
  assert.equal((await panel.boundingBox()).height, height, '选年时保持待办列表的位置')
  assert(await panel.locator('.workflow-task-calendar__dates').evaluate((node) =>
    node.inert && !node.checkVisibility({ checkOpacity: true })), '选年时整个月历不可见且不能误触')
  assert(await picker.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), '年份及翻页操作不溢出')
  if (mobile) {
    assert(await picker.evaluate((node) => Array.from(node.querySelectorAll('button')).every((button) =>
      button.offsetWidth >= 44 && button.offsetHeight >= 44)), '手机选年和翻页触区至少 44px')
  }
  await panel.screenshot({ path: screenshot })
  await picker.getByRole('button', { name: '前12年' }).click()
  await choice(year - 12).waitFor()
  await picker.getByRole('button', { name: '后12年' }).click()
  await choice(year).waitFor()
  await page.keyboard.press('Escape')
  await trigger.waitFor()
  assert(await focused(trigger), 'Esc 返回年月标题')
  await trigger.click()
  await picker.getByRole('button', { name: '取消' }).click()
  await trigger.click()
  await choice(year).click()
  await calendar.locator(`button[data-date="${month}-12"][aria-pressed="true"]`).waitFor()
  assert.equal(page.url(), original, '浏览年份、取消和重选原年份保留日期')
  assert.equal(calls.length, before, '浏览年份不重新查询')

  await trigger.click()
  const target = await choice(year + 1).count() ? year + 1 : year - 1
  const destination = `${target}${month.slice(4)}`
  await choice(target).click()
  await calendar.locator(`button[data-date="${destination}-01"][aria-pressed="true"]`).waitFor()
  await idle.waitFor()
  assert(await focused(trigger), '选年后焦点回到年月标题')
  const expected = new URL(original)
  expected.searchParams.set('month', destination)
  expected.searchParams.set('day', `${destination}-01`)
  assert.equal(page.url(), expected.href)
  assert.deepEqual(
    calls.slice(before).map((q) => [q.calendar_month, q.calendar_selection, q.calendar_offset]),
    [[destination, `${destination}-01`, 0]],
    '换年只查询同月默认日期一次'
  )
  await trigger.click()
  await choice(year).click()
  await idle.getByText('下月跟进', { exact: true }).waitFor()
}

async function verifyCalendarScroll(calendar, assert, { monthSticks, headingSticks, screenshot }) {
  const scrollRegion = '[data-testid="mobile-role-scroll"], .erp-admin-content'
  await waitForFiniteAnimations(calendar.page(), { selector: scrollRegion })
  const initialScroll = await calendar.evaluate((root, selector) => root.closest(selector).scrollTop, scrollRegion)
  try {
    const layout = await calendar.evaluate(async (root, selector) => {
      const scroller = root.closest(selector)
      const month = root.querySelector('.workflow-task-calendar__month')
      const heading = root.querySelector('.workflow-task-calendar__heading')
      const firstTask = root.querySelector('.workflow-task-calendar__task')
      const scroll = async (top) => {
        scroller.scrollTo({ top, behavior: 'instant' })
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      }
      await scroll(1000)
      const firstScrollTop = scroller.scrollTop
      const firstTop = firstTask.getBoundingClientRect().top
      const firstMonthTop = month.getBoundingClientRect().top
      const firstHeadingTop = heading.getBoundingClientRect().top
      await scroll(1300)
      const viewport = scroller.getBoundingClientRect()
      const monthBox = month.getBoundingClientRect()
      const headingBox = heading.getBoundingClientRect()
      return {
        firstScrollTop,
        lastScrollTop: scroller.scrollTop,
        taskTravel: firstTop - firstTask.getBoundingClientRect().top,
        monthTravel: firstMonthTop - monthBox.top,
        headingTravel: firstHeadingTop - headingBox.top,
        monthVisible: monthBox.top >= viewport.top - 1 && monthBox.bottom <= viewport.bottom + 1,
        monthAbove: monthBox.bottom <= viewport.top,
        headingVisible: headingBox.top >= viewport.top - 1 && headingBox.bottom <= viewport.bottom + 1,
        headingAbove: headingBox.bottom <= viewport.top,
      }
    }, scrollRegion)
    const distance = layout.lastScrollTop - layout.firstScrollTop
    assert(distance >= 250, `主滚动区应有足够滚动距离 ${JSON.stringify(layout)}`)
    assert(Math.abs(layout.taskTravel - distance) <= 1, `任务卡跟随主滚动区移动 ${JSON.stringify(layout)}`)
    assert(monthSticks ? layout.monthVisible && Math.abs(layout.monthTravel) <= 1 : layout.monthAbove, '月历在高双栏保持吸顶，在矮屏和单栏随任务滚走')
    assert(headingSticks ? layout.headingVisible && Math.abs(layout.headingTravel) <= 1 : layout.headingAbove, '日期摘要在桌面双栏保持吸顶，在单栏随任务滚走')
    if (screenshot) await calendar.page().screenshot({ path: screenshot })
  } finally {
    await calendar.evaluate(async (root, { selector, top }) => {
      root.closest(selector).scrollTo({ top, behavior: 'instant' })
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }, { selector: scrollRegion, top: initialScroll })
  }
}

export function createTaskCalendarScenarios(deps) {
  const { assert, path, outputDir } = deps
  const mobileBase = mobileTaskListOptionsScenario(deps)
  const desktopBase = createDashboardTaskScenarios(deps).find((scenario) => scenario.name === 'erp-task-board-desktop')
  return [
    { mobile: false, themeMode: 'light', viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 },
    { mobile: false, themeMode: 'dark', viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 },
    { mobile: true, themeMode: 'light', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
    { mobile: true, themeMode: 'dark', viewport: { width: 320, height: 844 }, deviceScaleFactor: 3 },
  ].map(({ mobile, themeMode, viewport, deviceScaleFactor }) => {
    // 生成清单和实际打开日历可能分属两个业务日。页面和两类查询共用同一时刻。
    const fixtureTime = Date.now()
    const nowUnix = () => Math.floor(fixtureTime / 1000)
    const today = currentBusinessDate(new Date(fixtureTime))
    const month = today.slice(0, 7)
    const nextMonth = shiftCalendarMonth(month, 1)
    const timestamp = (date) => Date.parse(`${date}T23:59:59+08:00`) / 1000
    const tasks = Array.from({ length: 65 }, (_, index) => ({
      ...mobileBase.workflowTaskFixtures[0],
id: 98100 + index,
      task_code: `STYLE-L1-CALENDAR-${index}`,
task_name: `日历跟进 ${index + 1}`,
      task_status_key: 'ready',
due_at: timestamp(today),
      display_context: { available: true, source_no: `CAL-${index}`, items: [] },
    }))
    const fixture = (id, name, due) => ({ ...tasks[0], id, task_code: `STYLE-L1-CALENDAR-${id}`, task_name: name, due_at: due })
    tasks.push(fixture(98201, '未设置截止的跟进', null), fixture(98202, '上月尚未处理的跟进', timestamp(`${shiftCalendarMonth(month, -1)}-01`)), fixture(98203, '下月跟进', timestamp(`${nextMonth}-01`)))
    let failNext = false
    let slowNext = false
    let heldNext = null
    let duplicateNext = false
    const calls = []
    const name = `task-calendar-${mobile ? 'mobile' : 'desktop'}-${themeMode}`
    return {
      ...(mobile ? mobileBase : desktopBase),
name,
themeMode,
viewport,
deviceScaleFactor,
      effectiveSession: mobile ? mobileBase.effectiveSession : { ...desktopBase.effectiveSession, actions: [...desktopBase.effectiveSession.actions, 'erp.workbench.read'] },
      path: mobile ? '/m/engineering/tasks' : '/erp/task-board?mode=todo',
      workflowTaskFixtures: tasks,
      nowUnix,
      beforeNavigate: async (page) => {
        await page.clock.setFixedTime(new Date(fixtureTime))
        await page.route('**/rpc/workflow', async (route) => {
          const { id, method, params: q = {} } = route.request().postDataJSON()
          if (!q.calendar_month) return route.fallback()
          calls.push({ method, ...q })
          if (heldNext &&
            (heldNext.expectedSelection === undefined || heldNext.expectedSelection === q.calendar_selection) &&
            (heldNext.expectedKeyword === undefined || heldNext.expectedKeyword === String(q.keyword || ''))) {
            const held = heldNext
            heldNext = null
            held.id = id
            held.selection = q.calendar_selection
            held.started.resolve()
            await held.release.promise
          }
          if (slowNext) { slowNext = false; await new Promise((resolve) => setTimeout(resolve, 450)) }
          const reply = (result) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id, result }) })
          if (failNext) { failNext = false; return reply({ code: 50000, message: '暂时无法读取' }) }
          const now = nowUnix()
          const candidates = tasks.filter((task) => matchesWorkflowTaskMockListFilters(task, q, now))
          const duplicate = duplicateNext && q.calendar_offset > 0
          const data = buildWorkflowTaskCalendarMock({
            candidates,
            params: duplicate ? { ...q, calendar_offset: 0 } : q,
            snapshotAt: now,
          })
          if (duplicate) {
            duplicateNext = false
            data.calendar.offset = q.calendar_offset
          }
          return reply({ code: 0, message: 'OK', data })
        })
      },
      verify: async (page) => {
        const switcher = '[aria-label="待办显示方式"]'
        const desktopTools = page.locator('.erp-task-board-filters')
        const desktopFilterTrigger = desktopTools.getByRole('button', { name: /^筛选/u })
        const desktopFilters = page.getByRole('dialog', { name: '筛选条件', exact: true })
        const desktopDeadline = desktopFilters.getByRole('group', { name: '任务截止', exact: true })
        const deadlineChoice = (label) => desktopDeadline.getByRole('button', { name: new RegExp(`^${label}`, 'u') })
        const verifyLayout = async (layout) => {
          if (mobile) {
            const button = page.getByRole('button', { name: layout === 'calendar' ? '切换到列表' : '切换到日历', exact: true })
            await button.waitFor()
            assert.equal(await button.getAttribute('aria-pressed'), String(layout === 'calendar'), '日历按钮的选中状态与当前内容一致')
            assert.equal(await button.locator('svg').getAttribute('data-icon'), layout === 'calendar' ? 'calendar' : 'unordered-list', '图标表示当前视图')
          } else {
            const tabs = page.getByRole('tablist', { name: '待办显示方式', exact: true })
            const selected = tabs.getByRole('tab', { name: layout === 'calendar' ? '日历' : '列表', selected: true, exact: true })
            await selected.waitFor()
            assert.equal(await selected.getAttribute('tabindex'), '0')
            await assertBoxedTabAffordance(tabs)
          }
          assert.equal(await page.locator('html').getAttribute('data-erp-theme'), themeMode, '场景使用指定的浅色或深色主题')
          assert.equal(await page.getByRole('region', { name: '待办日历', exact: true }).count(), layout === 'calendar' ? 1 : 0)
          assert.equal(new URL(page.url()).searchParams.get('layout'), layout === 'calendar' ? 'calendar' : null)
        }
        if (mobile) await page.getByRole('button', { name: '切换到日历', exact: true }).waitFor()
        else await page.locator(switcher).waitFor()
        assert.equal(await page.getByRole('region', { name: '待办日历', exact: true }).count(), 0)
        await verifyLayout('list')
        let listPageTaskIDs = []
        if (!mobile) {
          const rows = page.locator('.erp-task-board-lane--all tr[data-task-id]')
          await rows.first().waitFor()
          assert.equal(await rows.count(), 20, '待我处理默认显示全部待办的完整分页')
          const firstTaskID = await rows.first().getAttribute('data-task-id')
          await page.locator('.erp-task-pagination .ant-pagination-item-2').click()
          await page.waitForFunction((previousID) => {
            const first = document.querySelector('.erp-task-board-lane--all tr[data-task-id]')
            return first && first.dataset.taskId !== previousID
          }, firstTaskID)
          listPageTaskIDs = await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.taskId))
          assert.equal(listPageTaskIDs.length, 20, '全部待办第二页保持每页条数')
          await page.locator(switcher).evaluate((node) => {
            for (let parent = node.parentElement; parent; parent = parent.parentElement) parent.scrollTop = 0
          })
        }
        const initial = { expectedSelection: today, started: Promise.withResolvers(), release: Promise.withResolvers() }
        heldNext = initial
        if (mobile) await page.getByRole('button', { name: '切换到日历', exact: true }).click()
        else await verifyMobileNavigationMotion(page, assert, switcher, 1)
        const calendar = page.getByRole('region', { name: '待办日历', exact: true })
        await withDeadline(initial.started.promise, '待办日历首次加载请求', 30_000)
        await verifyLayout('calendar')
        try {
          assert.equal(await calendar.locator('.workflow-task-calendar__count').count(), 0, 'initial load leaves unavailable counts blank')
          await calendar.locator('.ant-spin-spinning').waitFor()
          assert.equal(await calendar.locator('.ant-spin-spinning').count(), 1, 'slow initial reads have one local loading indicator')
        } finally {
          initial.release.resolve()
        }
        const selectBucket = async (selection) => {
          const label = selection === 'undated' ? '未设置截止' : selection === 'overdue' ? '已逾期' : '按日期'
          if (!mobile) {
            await desktopFilterTrigger.click()
            const option = deadlineChoice(label)
            await option.click()
            await option.and(page.locator('[aria-pressed="true"]')).waitFor()
            await desktopFilters.getByRole('button', { name: '收起', exact: true }).click()
            await desktopFilters.waitFor({ state: 'hidden' })
            if (selection !== 'date') {
              await desktopTools.getByRole('button', { name: new RegExp(`^筛选，${label}，已应用 `, 'u') }).waitFor()
            }
            return
          }
          await page.getByTestId('mobile-task-list-filter-trigger').click()
          const filters = page.getByRole('dialog', { name: '筛选任务', exact: true })
          assert.equal(await filters.getByText('截止时间', { exact: true }).count(), 0, 'calendar has one date condition')
          await filters.getByLabel('任务截止筛选', { exact: true }).getByText(label, { exact: true }).click()
          await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
          await filters.waitFor({ state: 'hidden' })
          assert.equal(await calendar.locator('.workflow-task-calendar__month').count(), selection === 'date' ? 1 : 0, 'cross-date results hide the month')
          if (selection !== 'date') assert((await page.getByTestId('mobile-task-list-filter-trigger').getAttribute('title')).includes(label))
        }
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        assert(calls.every((call) => !call.due), 'calendar requests do not retain list deadline conditions')
        if (!mobile) {
          assert(calls.every((call) => !call.lane_key && !call.sort && call.offset === 0), '日历查询独立于列表分类、排序和分页')
          await verifyMobileNavigationMotion(page, assert, switcher, 0, true)
          const rows = page.locator('.erp-task-board-lane--all tr[data-task-id]')
          await rows.first().waitFor()
          assert.equal(new URL(page.url()).searchParams.get('page'), '2', '从日历返回保留全部待办页码')
          assert.deepEqual(await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.taskId)), listPageTaskIDs, '从日历返回恢复同一页待办')
          await verifyMobileNavigationMotion(page, assert, switcher, 1, true)
          await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
          await desktopFilterTrigger.click()
          assert.equal(await desktopFilters.getByText('截止时间', { exact: true }).count(), 0, 'desktop calendar has one date condition')
          assert.equal(await deadlineChoice('按日期').getAttribute('aria-pressed'), 'true')
          assert.equal(await deadlineChoice('已逾期').locator('.erp-filter-chip__count').textContent(), '1')
          assert.equal(await deadlineChoice('未设置截止').locator('.erp-filter-chip__count').textContent(), '1')
          const deadlineLayout = await desktopDeadline.evaluate((group) => {
            const field = group.closest('fieldset')
            const status = field.parentElement.querySelector('[role="group"][aria-label="任务状态"]').closest('fieldset')
            const deadlineBounds = field.getBoundingClientRect()
            const statusBounds = status.getBoundingClientRect()
            return {
              last: field === field.parentElement.lastElementChild,
              aligned: Math.abs(deadlineBounds.left - statusBounds.left) <= 1 && Math.abs(deadlineBounds.width - statusBounds.width) <= 1,
              rows: new Set(Array.from(group.querySelectorAll('button'), (button) => button.offsetTop)).size,
            }
          })
          assert.deepEqual(deadlineLayout, { last: true, aligned: true, rows: 1 }, '任务截止位于筛选末尾并与任务状态等宽')
          await desktopFilters.getByRole('button', { name: '收起', exact: true }).click()
          await desktopFilters.waitFor({ state: 'hidden' })
        }
        assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 30)
        const captureInsets = !mobile && themeMode === 'light'
        if (!mobile) {
          const insets = await calendar.evaluate((root) => {
            const card = root.closest('.erp-work-center-results')
            const innerTop = card.getBoundingClientRect().top + card.clientTop
            const month = root.querySelector('.workflow-task-calendar__month')
            const heading = root.querySelector('.workflow-task-calendar__heading')
            return {
              month: month.getBoundingClientRect().top - innerTop,
              heading: heading.getBoundingClientRect().top - innerTop,
            }
          })
          assert(Math.abs(insets.month - 12) <= 0.5 && Math.abs(insets.heading - 12) <= 0.5,
            `月历与任务摘要首屏对齐并留 12px 内距：${JSON.stringify(insets)}`)
        }
        if (captureInsets) {
          await page.mouse.move(0, 0)
          await page.screenshot({ path: path.join(outputDir, `${name}-first-screen.png`) })
        }
        await verifyCalendarScroll(calendar, assert, {
          monthSticks: !mobile,
          headingSticks: !mobile,
          screenshot: captureInsets ? path.join(outputDir, `${name}-sticky.png`) : undefined,
        })
        const monthPanel = calendar.locator('.workflow-task-calendar__month')
        const emptyDay = calendar.locator('button[data-date][aria-label$="，0 项待办"]').first()
        await emptyDay.scrollIntoViewIfNeeded()
        const monthBefore = await monthPanel.boundingBox()
        const emptySelection = await emptyDay.getAttribute('data-date')
        const held = { expectedSelection: emptySelection, started: Promise.withResolvers(), release: Promise.withResolvers() }
        heldNext = held
        await emptyDay.click()
        await withDeadline(held.started.promise, '待办日历切换日期请求', 30_000)
        try {
          await calendar.locator('.ant-spin-spinning').waitFor()
          await page.screenshot({ path: path.join(outputDir, `${name}-pending-date.png`), fullPage: false })
          const pendingCounts = await calendar.locator('.workflow-task-calendar__count').allTextContents()
          assert(!pendingCounts.some((value) => value.trim() === '—'), `switching dates must not replace the month with placeholders: ${JSON.stringify(pendingCounts)}`)
          assert.equal(await calendar.locator(`button[data-date="${today}"] .workflow-task-calendar__count`).textContent(), '65 项', 'same-month totals remain visible while another date loads')
          assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 0, 'another date never displays the previous date tasks')
          const monthPending = await monthPanel.boundingBox()
          for (const dimension of ['x', 'y', 'width', 'height']) {
            assert(
              Math.abs(monthBefore[dimension] - monthPending[dimension]) <= 1,
              `month ${dimension} stays stable during selection: ${monthBefore[dimension]} -> ${monthPending[dimension]}`,
            )
          }
        } finally {
          held.release.resolve()
        }
        await calendar.getByText('当前筛选下暂无待办', { exact: true }).waitFor()
        await calendar.getByRole('button', { name: '今天', exact: true }).click()
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        await calendar.locator('.workflow-task-calendar__agenda[aria-busy="false"]').waitFor()
        const cancelled = { expectedSelection: emptySelection, started: Promise.withResolvers(), release: Promise.withResolvers() }
        heldNext = cancelled
        await page.evaluate(() => {
          const originalFetch = window.fetch
          window.__calendarAbortProbe = { originalFetch, requests: [] }
          window.fetch = (input, options) => {
            if (typeof options?.body === 'string') {
              const payload = JSON.parse(options.body)
              if (payload?.params?.calendar_selection) window.__calendarAbortProbe.requests.push({ id: payload.id, selection: payload.params.calendar_selection, signal: options.signal })
            }
            return originalFetch(input, options)
          }
        })
        await emptyDay.click()
        await withDeadline(cancelled.started.promise, '待办日历取消前的日期切换请求', 30_000)
        assert.equal(cancelled.selection, emptySelection, 'the held request belongs to the date the user selected')
        try {
          await calendar.getByRole('button', { name: '今天', exact: true }).click()
          await calendar.locator(`button[data-date="${today}"][aria-pressed="true"]`).waitFor()
          await calendar.locator('.workflow-task-calendar__agenda[aria-busy="false"]').waitFor()
          const requests = await page.evaluate(() => window.__calendarAbortProbe.requests.map(({ id, selection, signal }) => ({ id, selection, aborted: signal?.aborted })))
          assert.equal(requests.find(({ id }) => id === cancelled.id)?.aborted, true, `superseded date reads abort their actual fetch signal: ${JSON.stringify({ held: { id: cancelled.id, selection: cancelled.selection }, requests, url: page.url() })}`)
          cancelled.release.resolve()
          assert.equal(await calendar.locator(`button[data-date="${today}"]`).getAttribute('aria-pressed'), 'true', 'the final date selection wins while an earlier read is pending')
          assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 30)
        } finally {
          cancelled.release.resolve()
          await page.evaluate(() => {
            window.fetch = window.__calendarAbortProbe.originalFetch
            delete window.__calendarAbortProbe
          })
        }
        const filtered = { expectedKeyword: '未设置截止的跟进', started: Promise.withResolvers(), release: Promise.withResolvers() }
        heldNext = filtered
        const searchPage = mobileSearchPage(page)
        const search = mobile ? searchPage.getByRole('searchbox') : page.getByPlaceholder('搜单号、产品、物料', { exact: true })
        const submitSearch = async (keyword) => {
          if (mobile) await openMobileListSearch(page)
          await search.fill(keyword)
          await search.press('Enter')
        }
        await submitSearch('未设置截止的跟进')
        await withDeadline(filtered.started.promise, '待办日历搜索请求', 30_000)
        try {
          if (mobile) {
            await searchPage.getByText('正在搜索…', { exact: true }).waitFor()
            assert.equal(await searchPage.locator('.mobile-task-list-row').count(), 0)
          } else {
            assert.equal(await calendar.locator('.workflow-task-calendar__count').count(), 0, 'changed filters cannot reuse totals from the previous scope')
            assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 0, 'changed filters cannot reuse the previous agenda')
            await desktopFilterTrigger.click()
            await desktopDeadline.waitFor()
            assert.equal(await desktopDeadline.locator('.erp-filter-chip__count').count(), 0, 'changed filters cannot reuse deadline counts from the previous scope')
            await desktopFilters.getByRole('button', { name: '收起', exact: true }).click()
            await desktopFilters.waitFor({ state: 'hidden' })
          }
        } finally {
          filtered.release.resolve()
        }
        if (mobile) {
          await searchPage.getByText('没有找到符合条件的记录', { exact: true }).waitFor()
          await cancelMobileListSearch(page)
        } else {
          await calendar.getByText('当前筛选下暂无待办', { exact: true }).waitFor()
          await submitSearch('')
        }
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        tasks[0].task_status_key = 'done'
        await page.evaluate((event) => window.dispatchEvent(new Event(event)), WORKFLOW_TASKS_CHANGED)
        await calendar.locator(`button[data-date="${today}"]`).getByText('64 项', { exact: true }).waitFor()
        const successText = mobile ? '待办日历已刷新' : '当前页面数据已刷新'
        const refreshSuccess = page.getByRole('status').filter({ hasText: successText })
        assert.equal(await refreshSuccess.count(), 0, 'initial loads, date changes and automatic updates do not announce manual refresh success')
        tasks[0].task_status_key = 'ready'
        const localRefresh = calendar.getByRole('button', { name: '刷新待办日历', exact: true })
        const headerRefresh = page.locator('.erp-page-actions').getByRole('button', { name: '刷新当前页', exact: true })
        assert.equal(await localRefresh.count(), mobile ? 1 : 0)
        assert.equal(await headerRefresh.count(), mobile ? 0 : 1)
        const refreshButton = mobile ? localRefresh : headerRefresh
        const refreshing = { expectedSelection: today, expectedKeyword: '', started: Promise.withResolvers(), release: Promise.withResolvers() }
        heldNext = refreshing
        await refreshButton.click()
        await withDeadline(refreshing.started.promise, '待办日历刷新请求', 30_000)
        try {
          assert.equal(await refreshButton.isDisabled(), true, 'refresh stays disabled for the whole request')
          assert.equal(await refreshButton.getAttribute('aria-busy'), 'true')
          await refreshButton.locator('.anticon-loading').waitFor()
          assert.equal(await refreshSuccess.count(), 0, 'success is not shown before the response')
          assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 30, 'refresh retains the current agenda')
        } finally {
          refreshing.release.resolve()
        }
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        await refreshSuccess.waitFor()
        assert.equal(await refreshSuccess.count(), 1)
        assert.equal(await refreshButton.isEnabled(), true)
        await page.waitForFunction((text) => {
          const notice = [...document.querySelectorAll('[role="status"]')].find((node) => node.textContent === text)
          if (!notice) return false
          for (let node = notice; node; node = node.parentElement) {
            if (Number(getComputedStyle(node).opacity) < 0.99) return false
          }
          return true
        }, successText)
        await page.screenshot({ path: path.join(outputDir, `${name}-refresh-success.png`), fullPage: false })
        // 上一次成功提示会在页面上短暂停留，不能用它判定失败后的重试结果。
        await refreshSuccess.waitFor({ state: 'detached' })
        failNext = true
        await refreshButton.click()
        const refreshFailure = page.locator('.ant-message-error [role="alert"]')
        await refreshFailure.waitFor()
        await calendar.getByRole('alert').waitFor()
        assert.equal(await refreshFailure.textContent(), await calendar.locator('.ant-alert-message').textContent(), 'refresh failure has one consistent error explanation')
        assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 30, 'a failed refresh retains loaded tasks')
        assert.equal(await refreshButton.isEnabled(), true, 'a failed refresh can be retried')
        assert.equal(await refreshSuccess.count(), 0, '失败的刷新不能提示成功')
        const beforeRetry = calls.length
        await refreshButton.click()
        await calendar.getByRole('alert').waitFor({ state: 'hidden' })
        await calendar.locator('.workflow-task-calendar__agenda[aria-busy="false"]').waitFor()
        await refreshSuccess.waitFor()
        assert.equal(calls.length, beforeRetry + 1, '重试只发起一次日历读取')
        assert.equal(await refreshSuccess.count(), 1, '重试成功只提示一次')
        if (mobile) {
          await page.getByTestId('mobile-task-list-filter-trigger').click()
          const filters = page.getByRole('dialog', { name: '筛选任务', exact: true })
          assert.equal(await filters.getByText('任务排序', { exact: true }).count(), 0)
          await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
        }
        if (mobile) {
          await openMobileListSearch(page)
          const shortcuts = searchPage.getByRole('group', { name: '搜索快捷筛选', exact: true })
          await shortcuts.getByRole('button', { name: '未设置截止', exact: true }).click()
          await submitSearch('未设置截止的跟进')
          await searchPage.locator('mark').filter({ hasText: '未设置截止的跟进' }).waitFor()
          await cancelMobileListSearch(page)
          await calendar.locator(`button[data-date="${today}"][aria-pressed="true"]`).waitFor()
          await selectBucket('undated')
        } else {
          await submitSearch('未设置截止的跟进')
          await selectBucket('undated')
        }
        await calendar.getByText('未设置截止的跟进', { exact: true }).waitFor()
        const filteredCalendarURL = page.url()
        await page.reload()
        await calendar.getByText('未设置截止的跟进', { exact: true }).waitFor()
        await verifyLayout('calendar')
        assert.equal(page.url(), filteredCalendarURL, '刷新保留日历视图和选定范围')
        if (mobile) {
          assert.equal(await searchPage.isVisible(), false, '刷新返回日历浏览')
        } else {
          assert.equal(await search.inputValue(), '未设置截止的跟进', '刷新后搜索框与当前日历结果一致')
          await submitSearch('')
        }
        await selectBucket('undated')
        await calendar.getByText('未设置截止的跟进', { exact: true }).waitFor()
        await calendar.locator('.erp-task-timing').getByText('未设置截止', { exact: true }).waitFor()
        assert.equal(await calendar.locator('.erp-task-timing time').count(), 0)
        await calendar.locator('.erp-business-card__open').click()
        if (mobile) {
          await page.getByTestId('mobile-task-action-screen').waitFor()
          await page.getByTestId('mobile-task-detail-screen').waitFor()
          await page.locator('.mobile-task-flow-header').getByRole('tab', { name: '任务详情', selected: true }).waitFor()
          await page.locator('.mobile-task-flow-header').getByRole('button', { name: '返回任务列表', exact: true }).click()
        } else {
          await page.locator('.erp-task-action-drawer:visible').waitFor()
          await page.getByRole('button', { name: '返回列表', exact: true }).click()
        }
        if (mobile) assert((await page.getByTestId('mobile-task-list-filter-trigger').getAttribute('title')).includes('未设置截止'))
        else await desktopTools.getByRole('button', { name: /筛选，未设置截止/u }).waitFor()
        await page.reload()
        await calendar.getByText('未设置截止的跟进', { exact: true }).waitFor()
        await verifyLayout('calendar')
        await selectBucket('overdue')
        await calendar.getByText('上月尚未处理的跟进', { exact: true }).waitFor()
        if (mobile) {
          await page.screenshot({ path: path.join(outputDir, `${name}-overdue.png`) })
          await page.getByRole('button', { name: '清空任务筛选', exact: true }).click()
          await calendar.locator('.workflow-task-calendar__month').waitFor()
          assert.equal(await page.getByTestId('mobile-task-list-filter-trigger').getAttribute('aria-label'), '筛选任务')
          await selectBucket('undated')
          await page.getByRole('button', { name: '清空任务筛选', exact: true }).tap()
          await calendar.locator(`button[data-date="${today}"][aria-pressed="true"]`).waitFor()
          assert.equal(await page.getByRole('button', { name: '清空任务筛选', exact: true }).count(), 0)
          await selectBucket('undated')
          await page.getByTestId('mobile-task-list-filter-trigger').click()
          const filters = page.getByRole('dialog', { name: '筛选任务', exact: true })
          await filters.getByRole('button', { name: '重置筛选', exact: true }).click()
          await filters.getByRole('button', { name: '关闭筛选', exact: true }).click()
          await calendar.locator(`button[data-date="${today}"][aria-pressed="true"]`).waitFor()
        }
        await calendar.getByRole('button', { name: '下个月', exact: true }).click()
        await calendar.getByText('下月跟进', { exact: true }).waitFor()
        await verifyCalendarAlignment(calendar, assert)
        await verifyYearSelection(calendar, assert, {
          month: nextMonth, mobile, calls, screenshot: path.join(outputDir, `${name}-year-picker.png`),
        })
        assert.equal(await calendar.getByRole('button', { name: /^(已逾期|未设置截止)/u }).count(), 0, 'calendar shows deadline choices only in filters')
        if (!mobile) {
          await selectBucket('undated')
          await calendar.getByText('未设置截止的跟进', { exact: true }).waitFor()
          await desktopTools.getByRole('button', { name: '清空筛选', exact: true }).click()
          await calendar.locator(`button[data-date="${nextMonth}-01"][aria-pressed="true"]`).waitFor()
          await desktopTools.getByRole('button', { name: '筛选', exact: true }).waitFor()

          // 搜索前后都显示同一条任务，先确认新查询已到达，再用空闲状态核对结果。
          const nextMonthSearch = {
            expectedSelection: `${nextMonth}-01`,
            expectedKeyword: '跟进',
            started: Promise.withResolvers(),
            release: Promise.withResolvers(),
          }
          heldNext = nextMonthSearch
          await submitSearch('跟进')
          await withDeadline(nextMonthSearch.started.promise, '待办日历下月搜索请求', 30_000)
          nextMonthSearch.release.resolve()
          const nextMonthTask = calendar.locator('.workflow-task-calendar__agenda[aria-busy="false"]').getByText('下月跟进', { exact: true })
          await nextMonthTask.waitFor()
          await selectBucket('overdue')
          await calendar.getByText('上月尚未处理的跟进', { exact: true }).waitFor()
          await desktopFilterTrigger.click()
          await desktopFilters.getByRole('button', { name: '阻塞', exact: true }).click()
          await deadlineChoice('已逾期').getByText('0', { exact: true }).waitFor()
          await desktopFilters.getByRole('button', { name: '收起', exact: true }).click()
          await desktopFilters.waitFor({ state: 'hidden' })
          await desktopTools.getByRole('button', { name: '筛选，已逾期，已应用 2 项', exact: true }).waitFor()
          await desktopFilterTrigger.click()
          await desktopFilters.getByRole('button', { name: '清空筛选', exact: true }).click()
          await calendar.locator(`button[data-date="${nextMonth}-01"][aria-pressed="true"]`).waitFor()
          assert.equal(await deadlineChoice('按日期').getAttribute('aria-pressed'), 'true')
          assert.equal(await search.inputValue(), '跟进')
          await desktopFilters.getByRole('button', { name: '收起', exact: true }).click()
          await desktopFilters.waitFor({ state: 'hidden' })
          await nextMonthTask.waitFor()
          assert.equal(calls.at(-1).keyword, '跟进', '清空筛选后日历仍使用已提交的搜索')
          const searchCleared = {
            expectedSelection: `${nextMonth}-01`,
            expectedKeyword: '',
            started: Promise.withResolvers(),
            release: Promise.withResolvers(),
          }
          heldNext = searchCleared
          await submitSearch('')
          await withDeadline(searchCleared.started.promise, '待办日历清空搜索请求', 30_000)
          searchCleared.release.resolve()
          await calendar.getByText('下月跟进', { exact: true }).waitFor()
        }
        failNext = true
        await calendar.locator(`button[data-date="${nextMonth}-02"]`).click()
        await calendar.getByRole('alert').waitFor()
        assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 0, 'failed date never retains another day')
        await calendar.getByRole('button', { name: '重新加载', exact: true }).click()
        await calendar.getByText('当前筛选下暂无待办', { exact: true }).waitFor()
        slowNext = true
        await calendar.getByRole('button', { name: '上个月', exact: true }).click()
        await calendar.getByRole('button', { name: '下个月', exact: true }).click()
        await calendar.getByText('下月跟进', { exact: true }).waitFor()
        await calendar.getByRole('button', { name: '今天', exact: true }).click()
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        const idleAgenda = calendar.locator('.workflow-task-calendar__agenda[aria-busy="false"]')
        const loadNext = async () => {
          await idleAgenda.waitFor()
          const next = idleAgenda.getByRole('button', { name: mobile ? /^再显示/u : /^继续加载/u })
          if (!mobile) {
            const count = await idleAgenda.locator('.workflow-task-calendar__task').count()
            assert.equal(await next.getAttribute('aria-label'), `继续加载 · 已显示 ${count} / 65 项`)
          }
          await next.click()
        }
        duplicateNext = true
        await loadNext()
        await calendar.getByRole('alert').waitFor()
        assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 30, 'changed pagination stops instead of repeatedly appending duplicates')
        await calendar.getByRole('button', { name: mobile ? '重试' : '重新加载', exact: true }).click()
        await calendar.getByRole('alert').waitFor({ state: 'hidden' })
        tasks[0].task_status_key = 'done'
        await loadNext()
        await calendar.locator(`button[data-date="${today}"]`).getByText('64 项', { exact: true }).waitFor()
        assert.equal(await calendar.locator('.workflow-task-calendar__task').count(), 30, 'a changed live result set replaces the first page')
        await calendar.getByText('日历跟进 31', { exact: true }).waitFor()
        tasks[0].task_status_key = 'ready'
        await refreshButton.click()
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        // 同月数量可以先于日程列表更新。等当前日程完成每一页，再触发下一次续读。
        const waitForPage = async (size) => {
          const cards = idleAgenda.locator('.workflow-task-calendar__task')
          await cards.nth(size - 1).waitFor({ state: 'attached' })
          assert.equal(await cards.count(), size)
        }
        await waitForPage(30)
        for (const size of [60, 65]) {
          await loadNext()
          await waitForPage(size)
        }
        assert.equal(new Set(await calendar.locator('.workflow-task-calendar__task').evaluateAll((nodes) => nodes.map((node) => node.dataset.taskId))).size, 65)
        if (mobile) {
          await page.getByTestId('mobile-role-scroll').evaluate((node) => node.scrollTo({ top: 0 }))
          await page.getByRole('button', { name: '切换到列表', exact: true }).click()
          await verifyLayout('list')
          await page.reload()
          await verifyLayout('list')
          await page.getByRole('button', { name: '切换到日历', exact: true }).click()
          await verifyLayout('calendar')
        } else {
          await page.locator(switcher).scrollIntoViewIfNeeded()
          await verifyMobileNavigationMotion(page, assert, switcher, 0, true)
          await verifyMobileNavigationMotion(page, assert, switcher, 1, true)
        }
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        assert(calls.every((q) => mobile ? q.method === 'list_role_tasks' && q.role_key === 'engineering' && q.view_key === 'todo' : q.method === 'get_task_board' && q.todo_only === true), 'both views preserve their original server scope')
        await calendar.getByRole('button', { name: '今天', exact: true }).click()
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        const geometry = await calendar.evaluate((node) => {
          const month = node.querySelector('.workflow-task-calendar__month').getBoundingClientRect()
          const agenda = node.querySelector('.workflow-task-calendar__agenda').getBoundingClientRect()
          return { monthRight: month.right, monthBottom: month.bottom, agendaLeft: agenda.left, agendaTop: agenda.top, overflow: node.scrollWidth - node.clientWidth }
        })
        assert(geometry.overflow < 2 && (mobile ? geometry.agendaTop >= geometry.monthBottom : geometry.agendaLeft >= geometry.monthRight), `responsive calendar layout: ${JSON.stringify(geometry)}`)
        await page.keyboard.press('Escape')
        if (!mobile) await page.locator('.ant-popover:visible').waitFor({ state: 'hidden' })
        const emptyDate = calendar.locator('button[data-date][aria-label$="，0 项待办"]').first()
        await emptyDate.click()
        await calendar.getByText('当前筛选下暂无待办', { exact: true }).waitFor()
        await page.screenshot({ path: path.join(outputDir, `${name}-empty-preview.png`), fullPage: false })
        await verifyCalendarAlignment(calendar, assert)
        await emptyDate.focus()
        await page.keyboard.press('Space')
        assert.equal(await emptyDate.getAttribute('aria-pressed'), 'true', 'dates support keyboard selection')
        const focus = await emptyDate.locator('.workflow-task-calendar__date').evaluate((node) => getComputedStyle(node).outlineStyle)
        assert.equal(focus, 'solid', 'keyboard focus is visible on the date marker')
        await calendar.getByRole('button', { name: '今天', exact: true }).click()
        await calendar.locator(`button[data-date="${today}"]`).getByText('65 项', { exact: true }).waitFor()
        const ordinary = await verifyCalendarAlignment(calendar, assert)
        const fixtureLength = tasks.length
        tasks.push(...Array.from({ length: 70 }, (_, index) => fixture(98900 + index, `大量待办 ${index + 1}`, timestamp(today))))
        await refreshButton.click()
        const crowdedDay = calendar.locator(`button[data-date="${today}"]`)
        await crowdedDay.getByText('99+', { exact: true }).waitFor()
        assert.equal(await crowdedDay.getAttribute('aria-label'), `${today}，135 项待办`, 'compact day count preserves the complete accessible count')
        await calendar.getByText(/到期 · 135 项/, { exact: false }).waitFor()
        const crowded = await verifyCalendarAlignment(calendar, assert)
        assert(Math.abs(ordinary.selection.width - crowded.selection.width) <= 1, 'wide counts do not stretch the selection marker')
        tasks.length = fixtureLength
        await refreshButton.click()
        await crowdedDay.getByText('65 项', { exact: true }).waitFor()
        await page.mouse.move(0, 0)
        await page.screenshot({ path: path.join(outputDir, `${name}-preview.png`), fullPage: false })
        // 窗口尺寸会触发控件过渡，滚动断点单独核对，不与切换日期的位置变化混测。
        if (!mobile && themeMode === 'light') {
          try {
            await page.setViewportSize({ width: 1280, height: 700 })
            await verifyCalendarScroll(calendar, assert, { monthSticks: false, headingSticks: true })
            await page.setViewportSize({ width: 760, height: 900 })
            await verifyCalendarScroll(calendar, assert, { monthSticks: false, headingSticks: false })
          } finally {
            await page.setViewportSize(viewport)
          }
        }
      },
    }
  })
}
