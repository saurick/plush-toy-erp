import assert from 'node:assert/strict'

import test from 'node:test'
import { act, createElement } from 'react'
import { WORKFLOW_TASK_RECEIPT_OUTCOMES } from '../../utils/workflowTaskReceipt.mjs'
import { registerJSXTestLoader, installTestDOM } from '../../../../scripts/test/reactRuntime.mjs'
import { readContractSource as readFileSync } from '../../../../scripts/test/publicContractSource.mjs'

const actionScreenSource = readFileSync(
  new URL('./MobileTaskActionScreen.jsx', import.meta.url),
  'utf8'
)

test('手机详情按办理权限与关联能力显示单排页签', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Header }] = await Promise.all([import('react-dom/client'), import('./MobileTaskFlowHeader.jsx')])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); dom.restore() })
  const render = (props) => act(async () => root.render(createElement(Header, props)))
  await render({ currentStep: 'detail', canOpenProcess: true })
  const tabs = Array.from(container.querySelectorAll('[role="tab"]'))
  assert.deepEqual(tabs.map((tab) => tab.textContent), ['任务办理', '任务资料', '处理记录'])
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true')
  await render({ currentStep: 'process', busy: true, panelPrefix: 'mobile-task' })
  assert.equal(container.querySelector('[data-step-key="process"]').getAttribute('aria-controls'), 'mobile-task-action')
  assert.equal(Array.from(container.querySelectorAll('[role="tab"]')).every((tab) => tab.disabled), true)
  await render({ currentStep: 'process' })
  assert.equal(container.querySelectorAll('[data-step-key]').length, 3)
  assert.equal(container.querySelector('[data-step-key="result"]'), null)
  await render({ currentStep: 'detail', canRelate: true })
  assert.deepEqual([...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent), ['任务资料', '同单关联', '处理记录'])
})

test('历史任务不开放编辑页签，保留未确认提交的恢复入口', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { MemoryRouter }, { default: Receipt }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('react-router-dom'), import('./MobileTaskReceiptScreen.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const originalCall = JsonRpc.prototype.call
  JsonRpc.prototype.call = async (method) => {
    assert.equal(method, 'list_task_events', '历史回看只读取处理记录')
    return { data: { items: [], truncated: false } }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); JsonRpc.prototype.call = originalCall; dom.restore() })
  let formOpens = 0
  let retryOpens = 0
  const onOpenTaskForm = () => { formOpens += 1 }
  const task = { id: 3414, version: 1, task_name: '查看返工资料', task_status_key: 'done', source_type: 'production-progress', source_id: 42, owner_role_key: 'production' }
  const render = (props) => act(async () => root.render(createElement(MemoryRouter, null, createElement(Receipt, { task, ...props }))))
  const processStep = () => container.querySelector('[data-step-key="process"]')
  await render({ outcome: 'recorded', onOpenTaskForm })
  assert.equal(processStep(), null)
  assert.equal(formOpens, 0)
  assert.doesNotMatch(container.textContent, /继续填写办理表单/u, '历史回看不提示继续提交')
  assert.ok(container.querySelector('[data-outcome="recorded"]'))
  await render({ outcome: 'recorded' })
  assert.equal(processStep(), null, '没有办理入口时不能启用空跳转')
  await render({ outcome: 'recorded', onOpenTaskForm, busy: true })
  assert.equal(processStep(), null)
  await render({ outcome: 'confirmed', onOpenTaskForm })
  assert.equal(processStep(), null)
  assert.doesNotMatch(container.textContent, /继续办理/u, '已结束任务不能继续提交')
  await render({ outcome: 'confirmed', task: { ...task, task_status_key: 'ready' }, onOpenTaskForm })
  assert.match(container.textContent, /继续办理/u)
  for (const outcome of ['failed', 'unknown']) {
    await render({ outcome, onOpenTaskForm })
    assert.equal(processStep(), null, '待确认或失败沿用提交恢复入口')
  }
  await render({ outcome: 'unknown', task: { ...task, task_status_key: 'ready' }, onOpenTaskForm, onOpenProcess: () => { retryOpens += 1 } })
  assert.equal(processStep().disabled, false)
  await act(async () => processStep().click())
  assert.equal(retryOpens, 1)
  assert.equal(formOpens, 0, '重试入口不误跳业务表单')
})

test('手机确认回执和历史回执共用任务进度，未确认及失败回执不展示交接结果', async (t) => {
  const { businessFormHarness } = await import('../../../../scripts/test/businessFormHarness.mjs')
  const linked = { id: 72, process_instance_id: 71, node_key: 'finance_payment_execution', node_type: 'human_task', attempt: 1, version: 2, status: 'completed' }
  const task = { id: 7, version: 2, task_name: '收付款执行交接', task_status_key: 'done', source_type: 'finance_payment', source_id: 2, process_instance_id: 71, process_node_instance_id: 72 }
  const context = {
    source: { type: task.source_type, id: task.source_id, no: 'PAY-2' },
    process_instance: { id: 71, process_key: 'finance_payment_approval', process_version: 'v1', status: 'completed', resolution_kind: 'succeeded', started_at: 1800000000, completed_at: 1800000001 },
    linked_node: linked,
    nodes: [linked],
    completed_nodes: [linked],
    current_nodes: [],
    current_responsibilities: [],
  }
  let reads = 0
  const ui = await businessFormHarness(t, { rpc: async (method) => {
    if (method === 'get_task_process_context') {
      reads++
      return { data: { process_context: context } }
    }
    if (method === 'get_tracking') {
      return { data: { summary: { status: 'completed', resolution_kind: 'succeeded' }, nodes: [linked] } }
    }
    assert.ok(['list_attachments', 'list_task_events'].includes(method))
    return { data: { items: [], truncated: false } }
  } })
  const [{ MemoryRouter }, { default: Receipt }] = await Promise.all([
    import('react-router-dom'), import('./MobileTaskReceiptScreen.jsx'),
  ])
  const { MobileTaskHeaderContext } = await import('./MobileTaskFlowHeader.jsx')
  const history = (props) => createElement(MemoryRouter, null, createElement(MobileTaskHeaderContext.Provider, { value: { reading: 'history' } }, createElement(Receipt, props)))
  for (const outcome of ['confirmed', 'unknown', 'recorded', 'failed']) {
    await ui.render(history({ task, outcome }))
    const progress = document.querySelector('[data-testid="mobile-task-receipt-handoff"]')
    if (['confirmed', 'recorded'].includes(outcome)) {
      assert.equal(progress.querySelector('h3').textContent, '任务进度')
      assert.match(progress.textContent, /收付款审批 · 正常结束.*收付款执行交接/u)
      assert.equal(progress.querySelector('[aria-label="查看流程详情"]'), null)
      assert.equal(progress.querySelector('[aria-label="相关工作"]'), null)
    } else {
      assert.equal(progress, null)
    }
  }
  const independent = { id: 8, version: 2, task_name: '核对账单', task_status_key: 'done' }
  await ui.render(history({ task: independent, outcome: 'recorded' }))
  const progress = document.querySelector('[data-testid="mobile-task-receipt-handoff"]')
  assert.match(progress.querySelector('[aria-label="本次流程"]').textContent, /独立任务，无跨岗位流程/u)
  assert.equal(progress.querySelector('[aria-label="相关工作"]'), null)
  assert.equal(reads, 2)
})

const attachmentSource = readFileSync(new URL('./MobileTaskAttachments.jsx', import.meta.url), 'utf8')
const detailScreenSource = readFileSync(
  new URL('./MobileTaskDetailScreen.jsx', import.meta.url),
  'utf8'
)
const informationSource = readFileSync(
  new URL('../../components/workflow/WorkflowTaskInformation.jsx', import.meta.url),
  'utf8'
)
const handlingChainSource = readFileSync(new URL('../../components/workflow/WorkflowTaskHandlingChain.jsx', import.meta.url), 'utf8')
const taskProgressSource = readFileSync(new URL('../../components/workflow/WorkflowBusinessChain.jsx', import.meta.url), 'utf8')
const listScreenSource = readFileSync(
  new URL('./MobileTaskListScreen.jsx', import.meta.url),
  'utf8'
)

const flowHeaderSource = readFileSync(
  new URL('./MobileTaskFlowHeader.jsx', import.meta.url),
  'utf8'
)
const processReadSource = readFileSync(new URL('../../hooks/useWorkflowTaskProcessContext.js', import.meta.url), 'utf8')
const taskEventTrailSource = readFileSync(
  new URL(
    '../../components/workflow/WorkflowTaskEventTrail.jsx',
    import.meta.url
  ),
  'utf8'
)
const taskEventEntriesSource = readFileSync(
  new URL('../../components/workflow/WorkflowTaskEventEntries.jsx', import.meta.url),
  'utf8'
)
const receiptScreenSource = readFileSync(
  new URL('./MobileTaskReceiptScreen.jsx', import.meta.url),
  'utf8'
)
const actionHookSource = readFileSync(
  new URL('../hooks/useMobileRoleTaskActions.js', import.meta.url),
  'utf8'
)
const flowStyleSource = readFileSync(
  new URL('../mobileRoleTasks.css', import.meta.url),
  'utf8'
)
const taskModelSource = readFileSync(
  new URL('../utils/mobileRoleTaskModel.mjs', import.meta.url),
  'utf8'
)
const roleTaskPageSource = readFileSync(
  new URL('../pages/MobileRoleTasksPage.jsx', import.meta.url),
  'utf8'
)
const draftHistorySource = readFileSync(new URL('../hooks/useMobileTaskDraftHistory.js', import.meta.url), 'utf8')
const taskHistorySource = readFileSync(new URL('../utils/mobileTaskHistory.mjs', import.meta.url), 'utf8')
const taskListViewSource = readFileSync(new URL('../utils/mobileRoleTaskListView.mjs', import.meta.url), 'utf8')

test('mobile task flow keeps document workspaces outside its detail, action and receipt entries', () => {
  const routerSource = readFileSync(new URL('../../router.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(roleTaskPageSource, /onOpenBusiness=|taskBusinessPath|workflowTaskEntryNavigation/u)
  assert.doesNotMatch(routerSource, /path="tasks\/:taskID\/handle"/u)
  assert.doesNotMatch(routerSource, /path="help-center" element=\{<HelpCenterPage \/>\}/u)
})

test('mobile task action screen fails closed and covers every backend-explained action mode', () => {
  assert.match(
    taskModelSource,
    /ACTIONABLE:\s*'actionable'[\s\S]*CHECKING:\s*'checking'[\s\S]*FAILED:\s*'failed'[\s\S]*READONLY:\s*'readonly'[\s\S]*URGE_ONLY:\s*'urge-only'/u
  )
  assert.match(
    actionScreenSource,
    /import \{[\s\S]*MOBILE_TASK_ACTION_ACCESS_STATES,[\s\S]*\} from '\.\.\/utils\/mobileRoleTaskModel\.mjs'/u
  )
  for (const action of ['done', 'blocked', 'rejected', 'resume', 'urge']) {
    assert.match(actionScreenSource, new RegExp(`key: '${action}'`, 'u'))
  }
  assert.match(
    actionScreenSource,
    /accessState = MOBILE_TASK_ACTION_ACCESS_STATES\.CHECKING/u
  )
  assert.match(actionScreenSource, /workflowTaskPrimaryModes\(availableActions\)/u)
})

test('mobile task action screen separates a single command from multiple choices', () => {
  assert.match(
    actionScreenSource,
    /visibleActions\.length === 1 \? visibleActions\[0\] : null/u
  )
  assert.match(actionScreenSource, /visibleActions\.length > 1/u)
  assert.match(
    actionScreenSource,
    /const restoredAction = accessState === MOBILE_TASK_ACTION_ACCESS_STATES\.URGE_ONLY &&\s*availableActions\.includes\('urge'\) \? 'urge' : singleVisibleAction\?\.key \|\| ''/u
  )
  assert.match(
    actionScreenSource,
    /!accessAllowsSubmit \|\|\s*!restoredAction \|\|\s*selectedAction === restoredAction[\s\S]*onActionChange\(restoredAction\)/u
  )
  assert.match(actionScreenSource, /role="radiogroup"/u)
  assert.match(actionScreenSource, /type="radio"/u)
  assert.match(actionScreenSource, /data-testid="mobile-task-action-options"/u)
  assert.match(actionScreenSource, /data-testid="mobile-task-single-action"/u)
  assert.match(
    actionScreenSource,
    /data-testid="mobile-task-single-action-summary"/u
  )
  assert.match(actionScreenSource, />\s*本次可执行操作\s*</u)
  assert.match(actionScreenSource, /`确认\$\{effectiveActionLabel\}`/u)
  assert.doesNotMatch(actionScreenSource, /<legend/u)
  assert.doesNotMatch(actionScreenSource, /aria-pressed/u)
})

test('mobile task action screen validates and focuses the first missing field', () => {
  assert.match(
    actionScreenSource,
    /workflowTaskActionRequiresReason\(task, effectiveAction\)/u
  )
  assert.match(
    actionScreenSource,
    /workflowTaskActionInput\(task, action\)\.label/u
  )
  assert.match(actionScreenSource, /isWorkflowApprovalTask\(task\)/u)
  assert.match(actionScreenSource, /resolveMobileActionLabel\(key, task\)/u)
  assert.match(actionScreenSource, /placeholder=\{actionInput\.placeholder\}/u)
  assert.match(actionScreenSource, /actionChoiceRef\.current\?\.focus\(\)/u)
  assert.match(actionScreenSource, /reasonRef\.current\?\.focus\(\)/u)
  assert.doesNotMatch(actionScreenSource, /现场证据|onEvidenceChange/u)
  assert.match(actionScreenSource, /aria-invalid=/u)
  assert.match(actionScreenSource, /noValidate/u)
  assert.match(actionScreenSource, /min-h-\[48px\]/u)
  assert.match(actionScreenSource, /const \{ visualViewport \} = window/u)
  assert.match(actionScreenSource, /screen\.requestSubmit\(\)/u)
  assert.match(actionScreenSource, /event\.key === 'Escape'/u)
})

test('mobile task action screen loads authoritative approval form and fails closed on drift', () => {
  assert.match(actionScreenSource, /getWorkflowTaskProcessContext/u)
  assert.match(actionScreenSource, /expectedApprovalProfile/u)
  assert.match(
    actionScreenSource,
    /processApprovalForm\?\.profile_key === 'production_exception_approval'/u
  )
  assert.match(actionScreenSource, /审批表单读取或核对失败，请重新读取后提交/u)
  assert.match(actionScreenSource, /重新读取流程表单/u)
  assert.match(actionScreenSource, /mobile-task-action-footer[\s\S]*审批表单读取或核对失败/u)
  assert.match(actionScreenSource, /processDecisionRequired \? 255 : 500/u)
  assert.match(taskHistorySource, /mobileRoleTasksApprovedQuantity/u)
  assert.match(
    roleTaskPageSource,
    /approvedQuantity:\s*detailApprovedQuantityValue/u
  )
  assert.match(roleTaskPageSource, /useMobileTaskDraftHistory/u)
  assert.match(draftHistorySource, /persistMobileTaskDraftBackup/u)
  assert.match(actionScreenSource, /showDisabledSubmit/u)
})

test('mobile task flow exposes one shared tab navigation contract', () => {
  for (const source of [
    detailScreenSource,
    actionScreenSource,
    receiptScreenSource,
  ]) {
    assert.match(source, /MobileTaskFlowHeader/u)
  }
  assert.match(flowHeaderSource, /<WorkflowTaskStepNavigation/u)
  assert.match(
    flowStyleSource,
    /\.mobile-task-flow-back\s*\{[\s\S]*?width:\s*44px;[\s\S]*?height:\s*44px;/u
  )
  assert.match(
    flowStyleSource,
    /\.mobile-task-flow-step\s*\{[\s\S]*?min-height:\s*44px;/u
  )
  assert.doesNotMatch(flowHeaderSource, /mobile-task-flow-step__subtitle/u)
  assert.doesNotMatch(flowHeaderSource, /subtitle:/u)
  assert.match(detailScreenSource, /data-testid="mobile-task-detail-screen"/u)
  assert.match(detailScreenSource, /!terminal && !desktopHandling && !processingComplete/u)
  assert.match(detailScreenSource, /selectedCanUrge && !selectedCanOperate \? 'urge'/u)
  assert.doesNotMatch(
    detailScreenSource,
    />\s*发起催办\s*</u,
    '催办必须先进入独立处理步骤填写原因，不能在详情中伪装成直接提交'
  )
})

test('mobile task overview, list heading and loaded counts stay concise', () => {
  assert.doesNotMatch(
    listScreenSource,
    /renderLoadedTaskOverview|mobile-role-total-count|当前岗位任务状态/u
  )
  assert.match(listScreenSource, /data-testid="mobile-task-list-range"/u)
  assert.match(listScreenSource, /搜索任务编号、订单、产品、物料或款号/u)
  const donePanelSource = listScreenSource.slice(
    listScreenSource.indexOf('const renderDonePanel'),
    listScreenSource.indexOf('const renderRiskFilters')
  )
  assert.ok(donePanelSource)
  assert.doesNotMatch(donePanelSource, /renderLoadedTaskOverview/u)
  assert.match(donePanelSource, /data-testid="mobile-role-done-count"/u)
  assert.match(
    listScreenSource,
    /count=\{countAvailable \? item\.count : '—'\}/u
  )
  assert.match(listScreenSource, /countAvailable \? `共 \$\{item\.count\} 条`/u)
  assert.match(listScreenSource, /'数量暂不可用'/u)
  const riskFiltersSource = listScreenSource.slice(
    listScreenSource.indexOf('const renderRiskFilters'),
    listScreenSource.indexOf('const renderWarningMessages')
  )
  assert.match(riskFiltersSource, /count=\{countAvailable \? item\.count : '—'\}/u)
  assert.doesNotMatch(listScreenSource, /\(\{item\.count\}\)/u)
  assert.doesNotMatch(listScreenSource, /const renderTabSummary/u)
  assert.doesNotMatch(listScreenSource, /renderTabSummary\(\)/u)
  assert.doesNotMatch(listScreenSource, /\{roleLabel\}任务端/u)
  assert.match(
    flowStyleSource,
    /\.mobile-role-count-tag\s*\{[\s\S]*?border-radius:\s*999px;[\s\S]*?font-variant-numeric:\s*tabular-nums;/u
  )
  assert.match(
    flowStyleSource,
    /\[data-erp-theme='dark'\] \.mobile-role-count-tag\s*\{/u
  )
  assert.doesNotMatch(listScreenSource, /mobile-role-focus-card/u)
  assert.doesNotMatch(listScreenSource, /已加载任务优先事项/u)
  assert.doesNotMatch(listScreenSource, /progressPercent/u)
  assert.doesNotMatch(roleTaskPageSource, /progressPercent/u)
})

test('mobile task list keeps approval in the primary filter row and gates it by the effective capability set', () => {
  const filterKeySource = taskModelSource.slice(
    taskModelSource.indexOf('export const MOBILE_TASK_FILTER_KEYS'),
    taskModelSource.indexOf('export const MOBILE_LIST_KEYS')
  )
  assert.match(roleTaskPageSource, /canViewWorkflowApprovalInbox/u)
  assert.match(roleTaskPageSource, /MOBILE_ROLE_TASK_VIEW_KEYS\.APPROVAL/u)
  assert.match(roleTaskPageSource, /isWorkflowApprovalTask/u)
  assert.match(roleTaskPageSource, /countSummary: activeTaskSlot\.count_summary/u)
  assert.doesNotMatch(
    taskListViewSource,
    /count:\s*(?:activeTasks|approvalTasks|riskTasks|overdueTasks)\.length/u
  )
  assert.match(
    taskListViewSource,
    /canViewApprovalInbox[\s\S]*MOBILE_TASK_FILTER_KEYS\.APPROVAL[\s\S]*label: '审批'[\s\S]*ariaLabel: isAdminReview \? '待审批' : '待我审批'/u
  )
  assert.match(roleTaskPageSource, /isAdminReview: adminProfile\?\.is_super_admin === true/u)
  assert.match(
    listScreenSource,
    /data-testid=\{`mobile-role-filter-\$\{item\.key\}`\}/u
  )
  assert.match(listScreenSource, /item\.ariaLabel \|\| item\.label/u)
  assert.doesNotMatch(
    listScreenSource,
    /!initialLoading && renderTaskFilters\(\)/u,
    '首屏加载时保留真实筛选栏，权限仍由 filterItems 决定'
  )
  assert.doesNotMatch(listScreenSource, /当前岗位的审批事项/u)
  assert.doesNotMatch(roleTaskPageSource, /isMobileTaskMine/u)
  assert.doesNotMatch(roleTaskPageSource, /label: '我负责'/u)
  assert.doesNotMatch(filterKeySource, /\bMINE:\s*'mine'/u)
  assert.match(listScreenSource, /canReadTasks \? .*label: '待办'[\s\S]*?progressAccess\?\.enabled \? .*label: '进度'[\s\S]*?summaryOptions\.length \? .*label: '汇总'[\s\S]*?label: '我的'/u)
  assert.match(roleTaskPageSource, /defaultMainTabKey = canReadTasks \? MOBILE_MAIN_TAB_KEYS\.TODO/u)
  assert.match(listScreenSource, /key === 'tasks' \? MOBILE_MAIN_TAB_KEYS\.TODO/u)
  assert.doesNotMatch(
    listScreenSource,
    /MOBILE_MAIN_TAB_KEYS\.APPROVAL/u,
    '审批不能扩成第五个移动端底部导航'
  )
})

test('mobile task processing explains business boundaries before submit without repeating developer copy in the receipt', () => {
  assert.match(actionScreenSource, /getWorkflowTaskActionOutcomeHint/u)
  assert.match(actionScreenSource, /actionMode: effectiveAction/u)
  assert.doesNotMatch(
    receiptScreenSource,
    /结果边界|流程锚点|未来分支|领域单据|业务事实|审计记录/u
  )
})

test('mobile detail shares current responsibility and keeps feedback in the receipt', () => {
  assert.match(detailScreenSource, /WorkflowTaskCurrentSummary/u)
  assert.match(detailScreenSource, /roleLabel=\{ownerRoleLabel\}/u)
  assert.match(detailScreenSource, /assigneeLabel=\{assigneeLabel\}/u)
  assert.match(detailScreenSource, /getWorkflowTaskExceptionContactPresentation/u)
  assert.match(detailScreenSource, /reason=\{isTaskRisk\(selectedTask\) \? taskReason : ''\}/u)
  assert.match(detailScreenSource, /contact=\{exceptionContact\}/u)
  assert.doesNotMatch(detailScreenSource, /resolveMobileTaskCompletionFeedback/u)
  assert.doesNotMatch(detailScreenSource, />\s*完成反馈\s*</u)
  assert.match(detailScreenSource, /WorkflowTaskInfoCard/u)
  assert.match(informationSource, /aria-label="业务资料"/u)
  assert.match(detailScreenSource, /business=\{sourcePreview \? <>\{sourcePreview\}\{business\}<\/> : business\}/u)
})

test('mobile task detail loads formal process position without QA-only banners', () => {
  assert.doesNotMatch(actionScreenSource, /WorkflowTaskIdentity/u)
  assert.match(detailScreenSource, /useWorkflowTaskProcessContext/u)
  assert.match(processReadSource, /getWorkflowTaskProcessContext/u)
  assert.match(handlingChainSource, /getWorkflowTaskSourceProcess/u)
  assert.match(handlingChainSource, /mobile-task-process-context/u)
  assert.match(handlingChainSource, /<WorkflowBusinessChain/u)
  assert.match(taskProgressSource, /aria-label="相关工作"/u)
  assert.doesNotMatch(taskProgressSource, /任务进度/u)
  assert.doesNotMatch(taskProgressSource, /onOpenTask|getWorkflowTask\(/u)
  assert.match(taskProgressSource, /view: 'task'[\s\S]*view: 'order'/u)
  assert.match(handlingChainSource, /aria-label="本次流程"/u)
  assert.match(handlingChainSource, /canTrack && \(\s*<WorkflowTrackingDetailPane/u)
  assert.match(handlingChainSource, /刷新流程/u)
  assert.doesNotMatch(handlingChainSource, /createPortal|trackingHost/u)
  assert.match(informationSource, /WorkflowTaskHandlingChain/u)
  assert.match(handlingChainSource, /workflow-task-steps/u)
  assert.match(handlingChainSource, /aria-current=\{item\.current \? 'step'/u)
  assert.match(handlingChainSource, /data-linked-task=/u)
  assert.doesNotMatch(detailScreenSource, /模拟任务|不计入业务流程/u)
  assert.doesNotMatch(detailScreenSource, /<dt[^>]*>来源单据<\/dt>/u)
})

test('mobile task detail loads current-task records for every task and keeps the reading order', () => {
  assert.match(detailScreenSource, /useWorkflowTaskEventRecords\(\{ task: selectedTask, profile: adminProfile \}\)/u)
  assert.match(detailScreenSource, /WorkflowTaskEventTrail/u)
  assert.match(detailScreenSource, /showResponsibility=\{false\}/u)
  assert.match(taskEventTrailSource, /处理记录/u)
  assert.match(taskEventTrailSource, /<WorkflowTaskEventEntries/u)
  assert.match(taskEventEntriesSource, /workflow-task-event-trail__actor-name/u)
  assert.match(taskEventEntriesSource, /workflow-task-event-trail__actor-role/u)
  assert.match(taskEventEntriesSource, /workflow-task-event-trail__meta-time/u)
  assert.doesNotMatch(taskEventTrailSource, /完整审批链/u)
  assert.match(detailScreenSource, /taskEventsTruncated/u)
  assert.match(detailScreenSource, /truncated=\{taskEventsTruncated\}/u)
  assert.match(taskEventTrailSource, /更早记录未加载/u)
  assert.doesNotMatch(
    detailScreenSource,
    /!selectedTask\?\.id \|\| !approvalTask/u
  )
  assert.doesNotMatch(detailScreenSource, /mobile-approval-trajectory/u)

  assert.match(detailScreenSource, /<WorkflowTaskInformation[\s\S]*records=\{[\s\S]*<WorkflowTaskEventTrail/u)
  assert.match(informationSource, /\{overview\}[\s\S]*\{business \|\|[\s\S]*<WorkflowTaskHandlingChain[\s\S]*\{records\}/u)
})

test('mobile task detail separates real attachments from historical text references', () => {
  assert.match(
    attachmentSource,
    /'data-testid': 'mobile-task-attachment-action'/u
  )
  assert.match(detailScreenSource, />\s*历史处理线索\s*</u)
  assert.match(
    detailScreenSource,
    /data-testid="mobile-role-historical-evidence"/u
  )
  assert.match(attachmentSource, /buttonText=\{compact \? '附件' : '任务附件'\}/u)
  assert.match(attachmentSource, /countLabel=\{compact \? '附件' : '任务附件'\}/u)
  assert.match(attachmentSource, /panelTitle="任务附件"/u)
  assert.match(attachmentSource, /showAttachmentCount/u)
  assert.match(attachmentSource, /canUpload=\{canManage\}/u)
  assert.doesNotMatch(detailScreenSource, /PaperClipOutlined/u)
  assert.doesNotMatch(detailScreenSource, /查看与补充附件|查看任务附件/u)
  assert.doesNotMatch(detailScreenSource, /附件只记录任务办理情况/u)
  assert.doesNotMatch(detailScreenSource, /不会改变库存/u)
  assert.doesNotMatch(detailScreenSource, /当前任务尚无可显示的处理证据/u)
  assert.match(detailScreenSource, /materialTools: inlineReview \? <>\{taskResources\}\{taskAttachments\}<\/> : null/u)
  assert.match(detailScreenSource, /hidden=\{flowView.active \|\| inlineReview\}>\s*\{!inlineReview && taskAttachments\}/u)
  assert.match(
    roleTaskPageSource,
    /selectedCanOperate &&[\s\S]*hasActionPermission\(adminProfile, 'workflow\.task\.update'\)/u
  )
})

test('mobile task receipt has explicit outcomes without fabricated actor or timestamp', () => {
  assert.deepEqual(Object.values(WORKFLOW_TASK_RECEIPT_OUTCOMES).sort(), ['confirmed', 'failed', 'recorded', 'unknown'])
  assert.match(receiptScreenSource, /import \{ getWorkflowTaskReceiptRetryLabel, WORKFLOW_TASK_RECEIPT_OUTCOMES \}/u)
  assert.match(receiptScreenSource, /重新确认结果/u)
  assert.match(receiptScreenSource, /返回列表/u)
  assert.match(receiptScreenSource, /办理说明/u)
  assert.match(receiptScreenSource, /approvalAction \? '审批意见' : '办理说明'/u)
  assert.match(
    receiptScreenSource,
    /isWorkflowApprovalTask\(task\)[\s\S]*candidateActionKey === 'done'[\s\S]*label: '审批通过'/u
  )
  assert.match(receiptScreenSource, /办理说明/u)
  assert.match(receiptScreenSource, /办理凭据/u)
  assert.match(receiptScreenSource, /confirmed \|\| recorded \? taskStatus : `已知状态：\$\{taskStatus\}`/u)
  assert.match(receiptScreenSource, /正在恢复可重试任务/u)
  assert.match(receiptScreenSource, /重新载入任务/u)
  assert.match(receiptScreenSource, /mobile-task-receipt-handoff/u)
  assert.match(receiptScreenSource, /useWorkflowTaskProcessContext\(showProgress \? task : null, profile\)/u)
  assert.match(receiptScreenSource, /<WorkflowTaskHandlingChain task=\{task\} profile=\{profile\} variant="mobile"/u)
  assert.match(processReadSource, /task\?\.process_node_instance_id/u)
  assert.match(processReadSource, /task\.version/u)
  assert.doesNotMatch(
    receiptScreenSource,
    /确认后的流程位置|本次办理已确认；这里重新读取|结果边界/u
  )
  assert.doesNotMatch(
    receiptScreenSource,
    /处理人|操作人|处理时间|Date\.now|new Date/u
  )
  assert.doesNotMatch(receiptScreenSource, />\s*当前任务\s*</u)
  assert.doesNotMatch(receiptScreenSource, /aria-label="查看任务"/u)
  assert.doesNotMatch(receiptScreenSource, /RightOutlined/u)
})

test('mobile task result step only reopens a receipt produced by the current trusted action flow', () => {
  assert.match(actionHookSource, /taskReceiptsByKey/u)
  assert.match(actionHookSource, /publishActionReceipt/u)
  assert.match(
    actionHookSource,
    /const receipt = key \? taskReceiptsByKey\[key\]/u
  )
  assert.ok(
    actionHookSource.includes(
      ['initialReceiptCandidate.scope_key', 'normalizedReceiptScopeKey'].join(
        ' === '
      )
    )
  )
  assert.match(
    actionHookSource,
    /normalized\.scope_key !== normalizedReceiptScopeKey/u
  )
  assert.doesNotMatch(
    actionHookSource,
    /taskStatusKey === 'done'[\s\S]*status: 'confirmed'/u
  )
})

test('mobile task page isolates history drafts and deep restore targets by exact access scope', () => {
  assert.match(
    roleTaskPageSource,
    /const initialHistoryState = canMountCustomerTasks[\s\S]*readMobileRoleTaskScopedHistoryState\([\s\S]*initialHistoryCandidate,[\s\S]*taskScopeKey/u
  )
  assert.match(
    roleTaskPageSource,
    /MOBILE_TASK_HISTORY_LOADED_COUNTS_KEY[\s\S]*readMobileRoleTaskLoadedCounts/u
  )
  assert.match(
    roleTaskPageSource,
    /resolveMobileRoleTaskRestoreLimit\(\{[\s\S]*loadedCounts:\s*historyLoadedTaskCountsRef\.current/u
  )
  assert.match(
    roleTaskPageSource,
    /const sameScope = isMobileRoleTaskHistoryScope\(historyState, taskScopeKey\)[\s\S]*if \(!sameScope\)/u
  )
})

test('mobile task terminal receipt keeps a scoped read-only detail step', () => {
  assert.match(
    roleTaskPageSource,
    /resolveMobileRoleTaskReceiptDetailTask\(\{[\s\S]*receipt:\s*receiptDetailSnapshot[\s\S]*scopeKey:\s*taskScopeKey/u
  )
  assert.match(
    roleTaskPageSource,
    /const detailTask = selectedTask \|\| receiptDetailTask/u
  )
  assert.match(
    roleTaskPageSource,
    /onViewTask=\{actionReceipt\.task \? handleViewTaskFromReceipt : null\}/u
  )
  assert.match(
    roleTaskPageSource,
    /const receiptSnapshotOnly = Boolean\(receiptDetailTask && !selectedTask\)[\s\S]*selectedCanOperate=\{receiptSnapshotOnly \? false : selectedCanOperate\}/u
  )
})
