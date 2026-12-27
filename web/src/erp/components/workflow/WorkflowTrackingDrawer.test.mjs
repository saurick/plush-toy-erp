import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { installTestDOM, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

const now = 1791367200
const task = { task_id: 30, task_name: '订单审批', node_instance_id: 20, owner_role_key: 'boss', required_capability_key: 'workflow.task.approve', assignee_name: '', status: 'ready', created_at: now, completed_at: null, due_at: null }
const detail = {
  summary: { kind: 'process', id: 10, process_key: 'sales_order_acceptance', title: '', source_type: 'sales_order', source_id: 1, source_no: 'SO-TRACK', display_context: null, status: 'active', resolution_kind: null, started_at: now, updated_at: now, completed_at: null, initiator_name: '业务小李', initiator_role_key: 'sales', current_tasks: [task] },
  tasks: [task],
  current_task_access: [{ task_id: 30, can_read: false, can_handle: false }],
  nodes: [{ id: 20, process_instance_id: 10, node_key: 'order_approval', node_type: 'approval', status: 'active', started_at: now, completed_at: null, completed_by_name: '' }],
  events: [],
  events_truncated: false,
  next_event_id: 0,
}

test('多任务选择清空后保留入口，禁用办理且不读取或打开旧任务', async (t) => {
  const tasks = [task, { ...task, task_id: 31, task_name: '核对订单' }]
  const calls = []
  const harness = await businessFormHarness(t, { rpc: async (method) => {
    calls.push(method)
    if (method === 'list_exceptions') return { data: { items: [], total: 0, view_total: 0 } }
    return { data: { tracking: { ...detail, summary: { ...detail.summary, current_tasks: tasks }, tasks, current_task_access: tasks.map(({ task_id }) => ({ task_id, can_read: true, can_handle: true })) } } }
  } })
  const { default: Drawer } = await import('./WorkflowTrackingDrawer.jsx')
  await harness.render(createElement(Drawer, { trackingRef: { kind: 'process', id: 10 }, onClose() {}, onOpenTask() { assert.fail('清空不得打开任务') } }))
  const input = document.querySelector('.erp-workflow-tracking-footer [role="combobox"]')
  await act(() => input.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })))
  await harness.flush()
  await harness.click(document.querySelector('.ant-select-item-option'))
  const button = () => document.querySelector('.erp-workflow-tracking-open-task')
  assert.equal(button().disabled, false)
  await act(() => input.closest('.ant-select').querySelector('.ant-select-clear').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })))
  await harness.flush()
  assert.equal(button().disabled, true)
  assert.match(button().textContent, /选择任务后继续/u)
  assert.ok(input.closest('.ant-select').querySelector('.ant-select-selection-placeholder'))
  assert.deepEqual(calls, ['get_tracking', 'list_exceptions'])
})

test('tracking hides unauthorized entries, keeps footer actions separate and cancels stale opens', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Drawer }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('./WorkflowTrackingDrawer.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  const calls = []
  const opened = []
  const exceptionReads = []
  let closed = 0
  let outcome = 'denied'
  let pending
  JsonRpc.prototype.call = async (method, params, options) => {
    calls.push(method)
    if (method === 'get_tracking') return { data: { tracking: detail } }
    if (method === 'list_exceptions') {
      exceptionReads.push({ params, signal: options.signal })
      return { data: { items: [], total: 0, view_total: 0 } }
    }
    assert.equal(method, 'get_task')
    assert.deepEqual(params, { task_id: 30 })
    if (outcome === 'denied') throw Object.assign(new Error('没有查看该任务的权限'), { code: 40304 })
    if (outcome === 'pending') return new Promise((resolve) => { pending = { resolve, signal: options.signal } })
    return { data: { task: { id: outcome === 'mismatch' ? 99 : 30, version: 7, task_status_key: 'ready' } } }
  }
  const node = document.createElement('div')
  document.body.appendChild(node)
  const root = createRoot(node)
  const render = (ref, refreshKey = 'session-one', closeLabel = '返回列表') => act(async () => root.render(createElement(Drawer, { trackingRef: ref, refreshKey, closeLabel, onClose() { closed += 1 }, onOpenTask: (value) => opened.push(value) })))
  const taskButton = () => document.querySelector('.erp-workflow-tracking-footer .erp-workflow-tracking-open-task')
  const refreshButton = () => [...document.querySelectorAll('.app-panel-footer button')].find((button) => button.textContent.trim() === '刷新进度')
  const clickTask = () => act(async () => taskButton().click())
  t.after(async () => {
    await act(async () => root.unmount())
    node.remove(); JsonRpc.prototype.call = original; dom.restore()
  })
  const ref = { kind: 'process', id: 10 }
  await render(ref)
  assert.equal(taskButton(), null)
  const backButton = document.querySelector('.app-panel-header button')
  assert.equal(backButton.getAttribute('aria-label'), '返回列表')
  assert.ok(backButton.querySelector('.anticon-left'))
  assert.equal(document.querySelector('.anticon-close'), null)
  assert.doesNotMatch(document.querySelector('.app-panel-footer').textContent, /返回列表/)
  await act(async () => backButton.click())
  assert.equal(closed, 1, 'header back returns to the caller')
  assert.doesNotMatch(document.querySelector('.app-panel-header').textContent, /刷新进度/)
  assert.ok(refreshButton(), 'tracking refresh remains in the fixed footer even without task access')
  assert.match(document.querySelector('[aria-label="流程概况"] [aria-label="当前进度"]').textContent, /订单审批.*岗位：老板.*待审批.*下一步.*核对单据并给出审批结果/u)
  assert.equal(document.querySelector('.erp-workflow-tracking-history').tagName, 'SECTION')
  assert.equal(document.querySelector('[aria-label="已发生的流程节点"] button')?.getAttribute('aria-pressed'), 'true')
  assert.equal(document.querySelector('[aria-label="当前进度"] button'), null)
  assert.deepEqual(calls, ['get_tracking', 'list_exceptions'], '可读取流程内异常，任务详情仍由单独动作读取')
  await act(async () => refreshButton().click())
  assert.deepEqual(calls.filter((method) => method === 'get_tracking'), ['get_tracking', 'get_tracking'], '刷新继续读取当前流程')
  detail.current_task_access[0].can_read = true
  await render(ref, 'read-only')
  assert.equal(taskButton().textContent, '查看任务')
  await clickTask()
  assert.match(document.querySelector('.erp-workflow-tracking-footer [role="alert"]').textContent, /权限/)
  assert.equal(document.querySelector('[aria-label="当前进度"] [role="alert"]'), null)
  assert.equal(opened.length, 0)
  detail.current_task_access[0].can_handle = true
  await render(ref, 'can-handle')
  assert.equal(taskButton().textContent, '去审批')
  outcome = 'mismatch'
  await clickTask()
  assert.equal(opened.length, 0)
  outcome = 'pending'
  await clickTask()
  assert.equal(refreshButton().disabled, true, 'refresh cannot cancel a pending task entry')
  await act(async () => refreshButton().click())
  assert.equal(pending.signal.aborted, false)
  await render(null)
  assert.equal(taskButton(), null)
  assert.equal(pending.signal.aborted, true)
  await act(async () => pending.resolve({ data: { task: { id: 30, version: 7, task_status_key: 'ready' } } }))
  assert.equal(opened.length, 0)
  await render(ref, 'session-two')
  outcome = 'allowed'
  await clickTask()
  assert.deepEqual(opened, [{ id: 30, version: 7, task_status_key: 'ready' }])
  detail.current_task_access[0] = { task_id: 30, can_read: false, can_handle: false }
  await render(ref, 'permission-revoked', '返回任务')
  assert.equal(document.querySelector('.app-panel-header button').getAttribute('aria-label'), '返回任务')
  assert.equal(taskButton(), null, 'permission refresh must remove an earlier task action')
  assert.equal(document.querySelector('.erp-workflow-tracking-footer [role="alert"]'), null)
  assert.ok(exceptionReads.length >= 2)
  for (const read of exceptionReads) {
    assert.deepEqual(read.params, { tracking_kind: 'process', tracking_id: 10, limit: 20, offset: 0 })
    assert.ok(read.signal)
  }
  assert.equal(calls.filter((method) => method === 'list_exceptions').length, exceptionReads.length)
})

test('tracking exceptions read the current process and cancel stale requests', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Drawer }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('./WorkflowTrackingDrawer.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  const calls = []
  let mode = 'failure'
  let pending
  JsonRpc.prototype.call = async (method, params, options) => {
    calls.push({ method, params, options })
    if (method === 'get_tracking' && params.kind === 'task') {
      const summary = { ...detail.summary, kind: 'task', id: params.id, title: '确认材料入库', process_key: '', status: 'done', current_tasks: [] }
      return { data: { tracking: { ...detail, summary, nodes: [], tasks: [], current_task_access: [] } } }
    }
    if (method === 'get_tracking') return { data: { tracking: { ...detail, summary: { ...detail.summary, id: params.id }, nodes: detail.nodes.map((node) => ({ ...node, process_instance_id: params.id })) } } }
    assert.equal(method, 'list_exceptions')
    if (mode === 'failure') throw new Error('unavailable')
    const data = { items: mode === 'empty' ? [] : [{ key: 'quality:1', number: 'EX-CONTEXT', state: 'open', tasks: [], task_ids: [], orders: [], quality_photo_sources: [] }], tasks: [], orders: [], total: mode === 'empty' ? 0 : 1, view_total: mode === 'empty' ? 0 : 1, pending_tasks: 0, affected_orders: 0, open: 1, closed: 0, pending_plan: 1, executing: 0 }
    if (mode === 'pending') return new Promise((resolve) => { pending = { signal: options.signal, resolve: () => resolve({ data }) } })
    return { data }
  }
  const node = document.createElement('div')
  document.body.appendChild(node)
  const root = createRoot(node)
  t.after(async () => { await act(async () => root.unmount()); node.remove(); JsonRpc.prototype.call = original; dom.restore() })
  const render = (ref) => act(async () => root.render(createElement(Drawer, { trackingRef: ref, onClose() {} })))
  const ref = { kind: 'process', id: 10 }
  await render(ref)
  const panel = () => document.querySelector('.erp-workflow-tracking-exceptions .workflow-exceptions')
  assert.ok(panel().querySelector('[role="alert"]'), 'load failure must not look like no incidents')
  assert.deepEqual(calls.at(-1).params, { tracking_kind: 'process', tracking_id: 10, limit: 20, offset: 0 })
  assert.equal(panel().querySelector('.workflow-exceptions__query'), null)
  assert.equal(panel().querySelector('.workflow-exceptions__states'), null)
  assert.equal(panel().querySelector('.workflow-exceptions__summary'), null)
  mode = 'success'
  await act(async () => [...panel().querySelectorAll('button')].find((button) => /重\s*试/u.test(button.textContent)).click())
  assert.match(panel().textContent, /EX-CONTEXT/u)
  mode = 'empty'
  await render({ kind: 'process', id: 11 })
  assert.doesNotMatch(document.querySelector('.erp-workflow-tracking-detail').textContent, /EX-CONTEXT/u)
  assert.equal(calls.at(-1).params.tracking_id, 11)
  assert.match(panel().textContent, /本流程暂无可见异常/u)
  await render({ kind: 'task', id: 11 })
  assert.equal(calls.at(-1).params.tracking_kind, 'task')
  assert.match(panel().textContent, /本任务暂无可见异常/u)
  assert.doesNotMatch(panel().textContent, /本流程/u)
  mode = 'pending'
  await render(ref)
  await render(null)
  assert.equal(pending.signal.aborted, true)
  await act(async () => pending.resolve())
  assert.equal(panel(), null)
  mode = 'empty'
  await render(ref)
  assert.match(panel().textContent, /本流程暂无可见异常/u)
})

test('工作跟踪在原位查阅可读任务，底栏只保留可办环节', async (t) => {
  const tasks = [task, { ...task, task_id: 31, task_name: '核对资料' }, { ...task, task_id: 32, task_name: '评估交期' }]
  const calls = []
  const opened = []
  const harness = await businessFormHarness(t, { rpc: async (method, params) => {
    if (method === 'list_exceptions') return { data: { items: [], total: 0, view_total: 0 } }
    if (method === 'get_task') {
      calls.push(params.task_id)
      return { data: { task: { id: params.task_id, version: 1, task_status_key: 'ready' } } }
    }
    return { data: { tracking: {
      ...detail,
summary: { ...detail.summary, current_tasks: tasks },
tasks,
      current_task_access: tasks.map(({ task_id }) => ({ task_id, can_read: task_id !== 30, can_handle: task_id === 32 })),
    } } }
  } })
  const { WorkflowTrackingDetailPane } = await import('./WorkflowTrackingDrawer.jsx')
  await harness.render(createElement(WorkflowTrackingDetailPane, { inWorkspace: true, trackingRef: { kind: 'process', id: 10 }, onOpenTask: (item) => opened.push(item.id) }))
  const actions = [...document.querySelectorAll('.tracking-reading__actions button')]
  assert.deepEqual(actions.map((button) => button.textContent), ['去审批'])
  assert.equal(document.querySelector('.erp-workflow-tracking-footer'), null)
  assert.doesNotMatch(document.body.textContent, /查看任务|同单事项/u)
  assert.deepEqual(calls, [])
  await harness.click(actions[0])
  assert.deepEqual(calls, [32])
  assert.deepEqual(opened, [32])
})

test('独立入库任务从已授权的任务详情补齐初始阻塞原因，切页签复用读取，撤权后清除旧值', async (t) => {
  const item = { ...task, task_name: '确认材料入库', node_instance_id: null, owner_role_key: 'warehouse', status: 'blocked' }
  const summary = {
    ...detail.summary,
    kind: 'task',
    id: item.task_id,
    title: item.task_name,
    process_key: '',
    source_type: 'purchase_receipt',
    source_no: 'IN-031',
    display_context: {
      available: true,
      source_no: 'IN-031',
      source_line_count: 1,
      items: [{ kind: 'material', name: '短毛绒', code: 'M-031', style_no: '', supplier_item_no: '', order_no: '', product_id: 0, image_attachment_id: 0 }],
    },
    current_tasks: [item],
    status: 'blocked',
  }
  let readable = true
  const reads = []
  const ui = await businessFormHarness(t, { rpc: async (method, params) => {
    if (method === 'list_exceptions') return { data: { items: [], total: 0, view_total: 0 } }
    if (method === 'get_task') {
      reads.push(params.task_id)
      return { data: { task: { id: item.task_id, version: 2, task_status_key: item.status, blocked_reason: '等待其余收货行检验或拒收处置', task_name: item.task_name, owner_role_key: 'warehouse' } } }
    }
    assert.equal(method, 'get_tracking')
    return { data: { tracking: {
      ...detail,
      summary,
      tasks: [item],
      nodes: [],
      current_task_access: [{ task_id: item.task_id, can_read: readable, can_handle: false }],
    } } }
  } })
  const { WorkflowTrackingDetailPane } = await import('./WorkflowTrackingDrawer.jsx')
  const render = (refreshKey) => ui.render(createElement(WorkflowTrackingDetailPane, { inWorkspace: true, trackingRef: { kind: 'task', id: item.task_id }, refreshKey }))
  await render('allowed')
  const notice = () => document.querySelector('.tracking-reading__notice').textContent
  const tab = (label) => [...document.querySelectorAll('[aria-label="详情查阅"] [role="tab"]')].find((node) => node.textContent === label)
  assert.match(notice(), /等待其余收货行检验或拒收处置/u)
  const activePanel = () => document.querySelector('.tracking-reading__body > [role="tabpanel"]:not([hidden])')
  assert.match(activePanel().textContent, /关联产品与物料.*短毛绒/u)
  await ui.click(tab('任务资料'))
  assert.doesNotMatch(activePanel().textContent, /关联产品与物料/u)
  assert.equal(document.querySelectorAll('.erp-workflow-tracking-identity').length, 1)
  assert.match(document.querySelector('.tracking-reading__task').textContent, /等待其余收货行检验或拒收处置/u)
  await ui.click(tab('任务追溯'))
  assert.deepEqual(reads, [30])
  readable = false
  await render('revoked')
  assert.match(notice(), /受阻原因暂不可见/u)
  await ui.click(tab('任务资料'))
  assert.doesNotMatch(document.body.textContent, /等待其余收货行|查看任务|去处理/u)
  assert.deepEqual(reads, [30])
})
