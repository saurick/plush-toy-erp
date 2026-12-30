import { createElement } from 'react'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { BUSINESS_ROUTE_PATHS } from '../utils/masterDataOrderView.mjs'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

const source = readFileSync(
  fileURLToPath(new URL('./DashboardPage.jsx', import.meta.url)),
  'utf8'
)
const desktopTaskActionSource = readFileSync(
  fileURLToPath(
    new URL('../utils/desktopWorkflowTaskAction.mjs', import.meta.url)
  ),
  'utf8'
)
test('任务管理共用固定分栏，主表聚焦待审批、风险与终态', async (t) => {
  await createReactTestHarness(t)
  const { taskBoardStatusTags } = await import('../utils/workflowTaskStatusTags.mjs')
  const { taskInfoPanel } = await import('../config/sidePanelSizes.mjs')
  assert.deepEqual(taskInfoPanel, { purpose: 'task-panel', initialRatio: 0.48, min: 320, minOther: 480 })
  const labels = (patch, risk = false) => taskBoardStatusTags({ task_status_key: 'ready', ...patch }, 1800000000000, risk).map((tag) => tag.label)
  assert.deepEqual(labels({ task_group: 'business_followup' }), ['待处理'])
  assert.deepEqual(labels({ required_capability_key: 'finance.payment.approve' }), ['待审批'])
  assert.deepEqual(labels({ due_at: 1800000010 }), ['即将到期'])
  assert.deepEqual(labels({ critical_path: true }, true), ['关键路径'])
  assert.deepEqual(labels({ task_status_key: 'blocked', due_at: 1799999999, critical_path: true }), ['已阻塞', '逾期', '关键路径'])
  for (const [status, label] of [['done', '已完成'], ['rejected', '已退回'], ['withdrawn', '已撤回']]) {
    assert.deepEqual(labels({ task_status_key: status, due_at: 1799999999 }), [label])
  }
})

test('task board exposes server sorting for every list', () => {
  assert.match(source, /TASK_BOARD_SORT_OPTIONS/u)
  assert.match(
    source,
    /!calendarView\s*\?\s*\([\s\S]{0,260}aria-label="任务排序"[\s\S]{0,260}updateFilter\('sort', value\)/u
  )
  assert.match(
    source,
    /onChange=\{\(shortcut\) => updateFilter\(selectWorkflowTaskBoardShortcut\(filters, shortcut\)\)/u
  )
})

test('desktop queue shortcuts render each scope’s choices with its full matching counts', async (t) => {
  const view = await createReactTestHarness(t)
  const { TaskBoardProgressRail } = await import('../components/workflow/WorkflowDashboardViews.jsx')
  const selections = []
  const variants = [
    ['todo', 'all', { all: 23, exception: 14, due: 3 }, ['全部待办', '异常待办', '到期提醒']],
    ['approval', 'blocked', { all: 6, blocked: 0 }, ['全部待审批', '受阻']],
    ['risk', 'all', { all: 15, overdue: 8, blocked: 10 }, ['全部风险', '逾期', '受阻']],
    ['all', 'open', { all: 51, open: 30, finished: 21 }, ['全部可见', '进行中', '已结束']],
    ['all', 'finished', { all: 51, open: 30, finished: 21 }, ['全部可见', '进行中', '已结束']],
  ]
  for (const [mode, value, counts, titles] of variants) {
    await view.render(createElement(TaskBoardProgressRail, { mode, value, counts, onChange: (next) => selections.push(next) }))
    const shortcutButtons = [...view.container.querySelectorAll('button[data-lane]')]
    assert.deepEqual(shortcutButtons.map((button) => button.querySelector('.erp-task-progress-rail__label')?.textContent), titles)
    assert.deepEqual(shortcutButtons.map((button) => button.querySelector('strong')?.textContent), Object.values(counts).map(String))
    const selected = shortcutButtons.filter((button) => button.getAttribute('aria-pressed') === 'true')
    assert.deepEqual(selected.map((button) => button.dataset.lane), [value])
    const removable = shortcutButtons.filter((button) => button.querySelector('.erp-filter-chip__clear'))
    assert.deepEqual(removable.map((button) => button.dataset.lane), value === 'all' ? [] : [value])
    await view.act(async () => selected[0].click())
  }
  assert.deepEqual(selections, variants.map(() => 'all'))
})

test('related document entry is gated by backend source access and menu projection on every path', () => {
  assert.match(
    source,
    /canOpenWorkflowTaskEntry\(\s*adminProfile,\s*actionDrawerEntryPath,\s*actionDrawerAccess\.sourceAccess/u
  )
  assert.match(
    source,
    /canOpenWorkflowTaskEntry\(\s*adminProfile,\s*entryPath,\s*access\?\.sourceAccess/u
  )
  assert.match(source, /canOpenEntry=\{actionDrawerCanOpenEntry\}/u)
})

test('task board alone injects the controlled assignment action into the shared drawer', () => {
  assert.match(source, /useWorkflowTaskAssignmentAccess/u)
  assert.match(source, /assignmentAccess\.can_reassign/u)
  assert.match(source, /\[\.\.\.actionDrawerAccess\.allowedModes, 'assign'\]/u)
  assert.match(source, /reassignWorkflowTask/u)
  assert.match(desktopTaskActionSource, /assignmentTarget === 'pool'/u)
  assert.match(source, /assignmentTarget:\s*assignmentTargetSnapshot/u)
  assert.match(desktopTaskActionSource, /assignee_id:/u)
  assert.match(source, /assignmentAccessSnapshot\.stale/u)
  assert.match(source, /assignmentAccess=\{assignmentAccess\}/u)
  assert.match(source, /onAssignmentTargetChange=\{setAssignmentTarget\}/u)
})

test('desktop task board preserves the drawer decision and refuses to invent approval payloads', () => {
  assert.match(
    source,
    /submitTaskAction = async \(\{ processDecision = null, retryReceipt = null \} = \{\}\)/u
  )
  assert.match(source, /buildDesktopWorkflowTaskActionParams/u)
  assert.match(source, /processDecision,/u)
  assert.match(source, /审批表单与当前流程节点不一致/u)
  assert.doesNotMatch(source, /process_decision:/u)
})

test('desktop task board preserves the canonical mutation result as the shared drawer receipt', () => {
  assert.match(
    source,
    /const \[actionReceipt, setActionReceipt\] = useState\(null\)/u
  )
  assert.match(
    source,
    /const confirmedTask = await mutationAttemptsRef\.current\.run/u
  )
  assert.match(
    source,
    /setSelectedTask\(\s*retainWorkflowTaskIdentity\(taskSnapshot, confirmedTask\)\s*\)/u
  )
  assert.match(source, /setActionReceipt\(\{/u)
  assert.match(source, /successMessage: actionMetaSnapshot\.successMessage/u)
  assert.match(source, /actionReceipt=\{actionReceipt\}/u)
  const confirmedMutationStart = source.indexOf(
    'const confirmedTask = await mutationAttemptsRef.current.run'
  )
  const successMessageIndex = source.indexOf(
    'message.success(actionMetaSnapshot.successMessage)',
    confirmedMutationStart
  )
  assert.ok(confirmedMutationStart >= 0)
  assert.ok(successMessageIndex > confirmedMutationStart)
  assert.doesNotMatch(
    source,
    /closeSubmittedTaskDrawer\(\)\s*message\.success\(actionMetaSnapshot\.successMessage\)/u
  )
})

test('product preview renders useful entries and delegates navigation without customer data', async (t) => {
  const view = await createReactTestHarness(t)
  const { ProductCoreDashboard } =
    await import('../components/workflow/WorkflowDashboardViews.jsx')
  const navigations = []
  await view.render(
    createElement(ProductCoreDashboard, {
      onNavigate: (path) => navigations.push(path),
    })
  )
  assert.ok(view.container.textContent.includes('尚未连接客户环境'))
  const entry = [...view.container.querySelectorAll('button')].find((button) =>
    button.textContent.includes('销售订单')
  )
  assert.ok(entry)
  await view.act(async () => entry.click())
  assert.deepEqual(navigations, [BUSINESS_ROUTE_PATHS.salesOrders])
})

test('task lanes expose visible business names and keep technical evidence outside the visible copy', async (t) => {
  const view = await createReactTestHarness(t)
  const { TaskLane } =
    await import('../components/workflow/WorkflowDashboardViews.jsx')
  const task = {
    id: 11,
    version: 1,
    task_status_key: 'ready',
    task_name: '工程资料核对',
    task_code: 'SIM-TASK-11',
    task_group: 'engineering_review',
    owner_role_key: 'engineering',
  }
  const opened = []
  await view.render(
    createElement(TaskLane, {
      lane: {
        key: 'actionable',
        title: '待处理',
        count: 1,
        total: 1,
        tasks: [task],
      },
      onOpenTask: (record) => opened.push(record),
    })
  )
  assert.ok(view.container.textContent.includes('工程资料核对'))
  assert.equal(view.container.textContent.includes('SIM-TASK-11'), false)
  assert.ok(view.container.querySelector('[data-task-code="SIM-TASK-11"]'))
  const entry = [...view.container.querySelectorAll('button')].find((button) =>
    button.textContent.includes('工程资料核对')
  )
  assert.ok(entry)
  await view.act(async () => entry.click())
  assert.deepEqual(opened, [task])
})

test('task management header avoids crowding the six scope tabs with inline helper text', () => {
  assert.doesNotMatch(source, /erp-task-count-scope/u)
  assert.match(source, /aria-description="角标统计个人全部待办"/u)
})
