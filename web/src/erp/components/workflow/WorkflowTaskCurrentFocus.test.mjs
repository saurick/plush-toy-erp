import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { installTestDOM, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'

async function mount(t, name, props) {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Component }] = await Promise.all([
    import('react-dom/client'),
    import(`./${name}.jsx`),
  ])
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const render = (next, key) => act(async () => root.render(createElement(Component, { ...next, key })))
  t.after(async () => { await act(async () => root.unmount()); container.remove(); dom.restore() })
  await render(props)
  return { container, render }
}

const stageModel = {
  processLabel: '销售订单受理',
  summaryLabel: '已结束步骤 2 · 当前步骤 2',
  handoffKind: 'blocked',
  handoffLabel: '工程资料受阻，财务正在核对用料。',
  items: [
    { key: 'submitted', label: '提交销售订单', tone: 'completed', statusLabel: '已完成' },
    { key: 'approved', label: '订单审批', tone: 'completed', statusLabel: '已完成' },
    { key: 'engineering', label: '工程资料', tone: 'blocked', statusLabel: '受阻', linked: true, current: true },
    { key: 'finance', label: '财务核对用料', tone: 'active', statusLabel: '办理中', current: true },
  ],
}

test('流程查询保留所有前序步骤，按实际节点选择并行事项并恢复焦点目标', async (t) => {
  const selections = []
  const props = { model: stageModel, stepDetailID: 'node-detail', onSelectStep: (id) => selections.push(id) }
  const { container, render } = await mount(t, 'WorkflowProcessStageTrack', props)
  const ordered = container.querySelector('ol[data-short-track]')
  const parallel = container.querySelector('ol[data-parallel]')
  assert.equal(ordered.children.length, 2)
  assert.match(ordered.textContent, /提交销售订单.*订单审批/u)
  assert.equal(parallel.children.length, 2)
  assert.equal(parallel.querySelectorAll('[aria-current="step"]').length, 2)
  assert.match(parallel.textContent, /工程资料.*受阻.*财务核对用料.*办理中/u)
  assert.equal(parallel.hasAttribute('data-short-track'), false)
  assert.equal(container.querySelectorAll('li').length, stageModel.items.length)
  const selected = parallel.querySelector('button')
  await act(async () => selected.click())
  assert.deepEqual(selections, ['engineering'])
  await render({ ...props, selectedStepID: 'engineering' })
  assert.equal(selected.isConnected, true)
  assert.equal(selected.getAttribute('aria-pressed'), 'true')
  assert.equal(selected.getAttribute('aria-controls'), 'node-detail')
  const items = stageModel.items.map((item) => item.linked ? { ...item, current: false, tone: 'completed', statusLabel: '已完成' } : item)
  await render({ ...props, model: { ...stageModel, items } })
  assert.equal(container.querySelectorAll('ol').length, 1)
  assert.equal(container.querySelectorAll('[aria-current="step"]').length, 1)
  assert.match(container.querySelector('[aria-current="step"]').textContent, /财务核对用料/u)
  assert.equal(container.querySelectorAll('li').length, items.length)
})

test('processing records stay visible across refresh, task changes, loading and failure', async (t) => {
  const task = { id: 1, owner_role_key: 'engineering', task_status_key: 'ready' }
  const props = { task, state: 'ready', events: [{ id: 9, event_type: 'created', created_at: 1800000000 }], showResponsibility: false, compact: true, truncated: true }
  const { container, render } = await mount(t, 'WorkflowTaskEventTrail', props)
  for (const variant of ['desktop', 'mobile']) {
    await render({ ...props, variant })
    const history = container.querySelector('.workflow-task-event-trail__body')
    assert.equal(container.querySelectorAll('details, summary').length, 0)
    assert.match(history.textContent, /任务已创建.*更早记录未加载/u)
    await render({ ...props, variant, events: [...props.events] })
    assert.equal(container.querySelector('.workflow-task-event-trail__body') === history, true)
    assert.equal(history.querySelectorAll('li').length, 1)
    await render({ ...props, variant, task: { ...task, id: 2 } })
    assert.equal(container.querySelectorAll('li').length, 1)
    assert.equal(container.querySelectorAll('details, summary').length, 0)
    await render({ ...props, variant, state: 'error', errorMessage: '记录暂时无法读取，请刷新。' })
    assert.match(container.querySelector('[role="alert"]').textContent, /暂时无法读取/u)
    await render({ ...props, variant, state: 'loading' })
    assert.match(container.querySelector('[role="status"]').textContent, /正在加载/u)
    await render({ ...props, variant })
    assert.match(container.querySelector('ol').textContent, /任务已创建/u)
  }
})

test('timeline keeps the business transition visible, leaves exact task states in details and distinguishes outcomes', async (t) => {
  const events = [
    { id: 8, event_type: 'status_changed', from_status_key: 'ready', to_status_key: 'done', reason: '已复核' },
    { id: 7, event_type: 'reassigned' },
    { id: 6, event_type: 'status_changed', to_status_key: 'rejected', reason: '缺少附件' },
    { id: 5, event_type: 'status_changed', to_status_key: 'withdrawn' },
    { id: 4, event_type: 'source_state_changed', payload: { from_business_status_key: 'project_pending', to_business_status_key: 'project_approved' } },
    { id: 3, event_type: 'escalate_to_pmc' },
    { id: 2, event_type: 'payload_refreshed', to_status_key: 'ready' },
    { id: 1, event_type: 'created' },
  ]
  const { container } = await mount(t, 'WorkflowTaskEventTrail', { task: { id: 6 }, events, approvalTask: true, showResponsibility: false })
  const rows = [...container.querySelectorAll('.workflow-task-event-trail__item')]
  assert.ok(rows.every((row) => row.querySelectorAll('.workflow-task-event-trail__meta').length === 1))
  assert.deepEqual(rows.map((row) => row.querySelector('[data-event-marker] svg')?.dataset.icon), [
    'check', 'swap', 'rollback', 'undo', undefined, 'arrow-up', undefined, 'file-add',
  ])
  assert.match(rows[0].textContent, /审批已通过.*已复核/u)
  assert.match(rows[2].textContent, /审批已退回.*缺少附件/u)
  assert.doesNotMatch(rows[0].textContent, /待处理 → 已完成/u)
  assert.match(rows[4].querySelector('.workflow-task-event-trail__transition').textContent, /→/u)
  assert.equal(rows[6].querySelector('.workflow-task-event-trail__transition'), null)
  await act(async () => rows[0].querySelector('button').click())
  assert.match(document.querySelector('.workflow-task-event-trail__audit').textContent, /待处理 → 已完成/u)
})

test('processing record details retain exact audit evidence on desktop and mobile', async (t) => {
  const event = {
    id: 9,
    event_type: 'created',
    created_at: 1800000000,
    task_version: 4,
    actor_display_name: '林工',
    actor_role_key: 'engineering',
  }
  const props = {
    task: { id: 1 },
    events: [event],
    showResponsibility: false,
  }
  const { container, render } = await mount(t, 'WorkflowTaskEventTrail', props)
  for (const variant of ['desktop', 'mobile']) {
    await render({ ...props, variant }, variant)
    const record = container.querySelector('.workflow-task-event-trail__item')
    assert.match(record.textContent, /任务已创建.*林工.*工程/u)
    assert.doesNotMatch(record.textContent, /版本 4/u)
    assert.equal(document.querySelector('.workflow-task-event-trail__audit'), null)
    const detail = record.querySelector(
      'button[aria-label="查看任务已创建记录详情"]'
    )
    assert.ok(detail)
    await act(async () => detail.click())
    const evidence = document.querySelector('.workflow-task-event-trail__audit')
    assert.ok(evidence)
    assert.deepEqual(
      [...evidence.querySelectorAll('dt')].map((item) => item.textContent),
      ['记录分类', '精确时间', '处理说明', '任务版本']
    )
    assert.deepEqual(
      [...evidence.querySelectorAll('dd')].map((item) => item.textContent),
      ['进度', formatWorkflowTaskEventTime(event.created_at), '未补充说明', '版本 4']
    )
  }
})

test('processing record details keep missing audit evidence explicit without inventing a version', async (t) => {
  const { container } = await mount(t, 'WorkflowTaskEventTrail', {
    task: { id: 1 },
    events: [{ id: 9, event_type: 'created' }],
    showResponsibility: false,
  })
  assert.match(
    container.querySelector('.workflow-task-event-trail__meta-time').textContent,
    /时间未记录/u
  )
  await act(async () =>
    container
      .querySelector('button[aria-label="查看任务已创建记录详情"]')
      .click()
  )
  const evidence = document.querySelector('.workflow-task-event-trail__audit')
  assert.ok(evidence)
  assert.deepEqual(
    [...evidence.querySelectorAll('dt')].map((item) => item.textContent),
    ['记录分类', '精确时间', '处理说明']
  )
  assert.deepEqual(
    [...evidence.querySelectorAll('dd')].map((item) => item.textContent),
    ['进度', '时间未记录', '未补充说明']
  )
})

test('shared current summary keeps cause, responsibility and lifecycle time without pending labels for ended tasks', async (t) => {
  const task = { id: 1, task_status_key: 'blocked', owner_role_key: 'engineering', created_at: 1800000000 }
  const props = { task, roleLabel: '工程', assigneeLabel: '由岗位人员处理', reason: '物料规格待补齐', guidance: '当前账号仅可查看。' }
  const { container, render } = await mount(t, 'WorkflowTaskCurrentSummary', props)
  assert.match(container.textContent, /当前卡点.*工程.*物料规格待补齐.*仅可查看/u)
  assert.ok(container.querySelector('.erp-task-timing--compact'))
  await render({ ...props, task: { ...task, task_status_key: 'done', completed_at: 1800000100 }, reason: '', guidance: '' })
  assert.match(container.textContent, /本任务处理结果/u)
  assert.doesNotMatch(container.textContent, /由岗位人员处理|物料规格待补齐|当前卡点/u)
})

test('流程查询按节点标识保留同名的退回、撤回和再办理记录', async (t) => {
  const items = [
    { id: 61, label: '订单审批', statusLabel: '已退回', tone: 'rejected' },
    { id: 64, label: '订单审批', statusLabel: '已撤回', tone: 'withdrawn', attemptLabel: '第 2 次' },
    { id: 65, label: '订单审批', statusLabel: '办理中', tone: 'active', current: true, attemptLabel: '第 3 次' },
  ]
  const selected = []
  const props = { model: { processLabel: '销售订单受理', items }, selectedStepID: 64, onSelectStep: (id) => selected.push(id) }
  const { container, render } = await mount(t, 'WorkflowProcessStageTrack', props)
  const buttons = [...container.querySelectorAll('button')]
  assert.deepEqual(buttons.map((button) => button.querySelector('.workflow-process-stage__meta').textContent), ['已退回', '已撤回 · 第 2 次', '办理中 · 第 3 次'])
  assert.equal(buttons[1].getAttribute('aria-pressed'), 'true')
  for (const button of buttons) await act(async () => button.click())
  assert.deepEqual(selected, [61, 64, 65])
  await render({ ...props, model: { ...props.model, items: items.map((item) => ({ ...item, key: `${item.id}:2` })) } })
  assert.ok(buttons.every((node) => node.isConnected))
})

test('records keep the newest event first with only a count in the heading', async (t) => {
  const props = {
    task: { id: 8 },
state: 'ready',
showResponsibility: false,
compact: true,
    events: [
      { id: 52, event_type: 'updated', created_at: 1800000100, reason: '保留原任务办理记录' },
      { id: 51, event_type: 'created', created_at: 1800000000 },
    ],
  }
  const { container, render } = await mount(t, 'WorkflowTaskEventTrail', props)
  assert.match(container.querySelector('.workflow-task-event-trail__head').textContent, /本任务处理记录2 条/u)
  assert.doesNotMatch(container.querySelector('.workflow-task-event-trail__head').textContent, /最近在前|从早到晚/u)
  assert.equal(container.querySelectorAll('select, [role="combobox"]').length, 0)
  const rows = [...container.querySelectorAll('.workflow-task-event-trail__item')]
  assert.match(rows[0].textContent, /任务记录已更新.*保留原任务办理记录/u)
  assert.equal(container.querySelectorAll('.workflow-task-event-trail__latest').length, 0)
  assert.match(rows[1].textContent, /任务已创建/u)
  assert.equal(rows[1].querySelector('.workflow-task-event-trail__latest'), null)
  await render({ ...props, events: [] })
  assert.match(container.querySelector('.workflow-task-event-trail__head').textContent, /暂无记录/u)
  assert.equal(container.querySelector('.workflow-task-event-trail__latest'), null)
  await render({ ...props, state: 'error' })
  assert.match(container.querySelector('.workflow-task-event-trail__head').textContent, /读取失败/u)
  assert.doesNotMatch(container.querySelector('.workflow-task-event-trail__head').textContent, /2 条|最近在前/u)
  await render({ ...props, state: 'loading' })
  assert.match(container.querySelector('.workflow-task-event-trail__head').textContent, /读取中/u)
  assert.doesNotMatch(container.querySelector('.workflow-task-event-trail__head').textContent, /2 条|最近在前/u)
})

test('current step number uses only this task’s linked active node and clears on a source change or terminal result', async (t) => {
  const completed = { id: 11, process_instance_id: 10, node_key: 'submit_sales_order', node_type: 'domain_command', status: 'completed', attempt: 1, version: 1 }
  const current = { id: 12, process_instance_id: 10, node_key: 'order_approval', node_type: 'approval', status: 'active', attempt: 1, version: 1 }
  const processContext = {
    source: { type: 'sales_order', id: 42, no: 'SO-42' },
    process_instance: { id: 10, process_key: 'sales_order_acceptance', process_version: 'v1', status: 'active', started_at: 1800000000 },
    nodes: [completed, current],
current_nodes: [current],
completed_nodes: [completed],
linked_node: current,
    current_responsibilities: [{ node_instance_id: current.id, owner_role_key: 'boss' }],
approval_form: null,
  }
  const task = { id: 1, process_node_instance_id: 12, task_status_key: 'ready', owner_role_key: 'boss', created_at: 1800000000 }
  const props = { task, processContext, roleLabel: '老板' }
  const { container, render } = await mount(t, 'WorkflowTaskCurrentSummary', props)
  assert.equal(container.querySelector('.workflow-task-current__step-number').textContent, '2')
  const other = { ...current, id: 13, node_key: 'engineering_data', node_type: 'human_task' }
  await render({ ...props, processContext: { ...processContext, nodes: [completed, current, other], current_nodes: [current, other] } })
  assert.equal(container.querySelector('.workflow-task-current__step-number'), null, '并行环节不能标成单一顺序')
  await render({ ...props, task: { ...task, process_node_instance_id: 99 } })
  assert.equal(container.querySelector('.workflow-task-current__step-number'), null)
  await render({ ...props, task: { ...task, task_status_key: 'done' } })
  assert.equal(container.querySelector('.workflow-task-current__step-number'), null)
  assert.match(container.textContent, /本任务处理结果/u)
})

test('fused task information preserves role and deadline rows, cause and lifecycle truth', async (t) => {
  const props = { task: { id: 33, task_status_key: 'blocked', owner_role_key: 'sales', created_at: 1800000000 }, roleLabel: '业务', assigneeLabel: '由岗位人员处理', appearance: 'facts', reason: '等待客户确认' }
  const { container, render } = await mount(t, 'WorkflowTaskCurrentSummary', props)
  assert.deepEqual([...container.querySelectorAll('dt')].map((el) => el.textContent), ['负责岗位', '截止'])
  assert.match(container.querySelector('.workflow-task-info-cause').textContent, /受阻原因：等待客户确认/u)
  assert.match(container.querySelector('.workflow-task-info-facts').textContent, /业务.*未指派.*截止未设置/su)
  assert.deepEqual([...container.querySelectorAll('dt svg')].map((icon) => icon.dataset.icon), ['team', 'clock-circle'])
  const now = Math.floor(Date.now() / 1000)
  for (const [offset, tone, copy] of [[300, 'warning', '即将到期'], [-300, 'danger', '已超时']]) {
    await render({ ...props, task: { ...props.task, task_status_key: 'ready', due_at: now + offset } })
    const due = container.querySelector('[data-task-time="due"]')
    assert.equal(due.dataset.tone, tone)
    assert.ok(due.querySelector('time').textContent.includes(copy))
  }
  await render({ ...props, task: { ...props.task, due_at: 'bad-date' } })
  assert.match(container.querySelector('[data-task-time="due"]').textContent, /时间待核对/u)
  await render({ ...props, task: { ...props.task, id: 34, task_status_key: 'done' }, assigneeLabel: '由岗位人员处理', reason: '' })
  assert.equal(container.querySelector('.workflow-task-info-cause'), null)
  assert.equal(container.querySelector('[data-task-time="due"] dt').textContent, '处理截止')
  assert.doesNotMatch(container.textContent, /等待客户确认|由岗位人员处理/u)
})

test('fused information card uses the same identity and recorded lifecycle on both surfaces', async (t) => {
  const props = { view: { showData: true }, task: { id: 8, task_status_key: 'ready', created_at: 1800000000, owner_role_key: 'engineering', display_context: { available: true, items: [{ kind: 'product', name: '海盐企鹅', code: '27007#' }] } }, title: '核对资料', source: createElement('span', {}, '销售订单 SO-8'), status: '可执行' }
  const { container, render } = await mount(t, 'WorkflowTaskInfoCard', props)
  assert.match(container.querySelector('.erp-task-identity__item').textContent, /销售订单 SO-8.*海盐企鹅/u)
  assert.equal(container.querySelectorAll('[aria-label="复制任务信息"]').length, 0)
  assert.equal(container.querySelectorAll('[aria-label="复制产品信息"]').length, 0)
  assert.equal(container.querySelectorAll('[aria-label="复制产品编号"]').length, 1)
  assert.equal(container.querySelectorAll('.workflow-task-info-card__actions').length, 0, '没有材料入口时不保留空操作行')
  assert.equal(container.querySelectorAll('[data-task-time="arrived"]').length, 1)
  assert.equal(container.querySelector('[data-task-time="due"]'), null)
  await render({ ...props, task: { ...props.task, id: 9, display_context: { available: false, items: [] } }, source: '关联单据已不可用' })
  assert.doesNotMatch(container.textContent, /海盐企鹅|27007#/u)
  assert.equal(container.querySelectorAll('.erp-task-copy').length, 0)
})
