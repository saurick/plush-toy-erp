import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { workflowOrderScopeFixture } from '../../../../scripts/test/workflowOrderScopeFixture.mjs'
import {
  createReactTestHarness,
  registerJSXTestLoader,
  installTestDOM,
} from '../../../../scripts/test/reactRuntime.mjs'
import {
  buildEngineeringMaterialStageModel,
  buildCurrentTaskStageModel,
} from '../../utils/workflowTaskHandlingChain.mjs'

const taskFor = (stage = 'finance', requestID = 3) => ({
  id: 7,
  version: 4,
  task_name: '用料审批',
  source_type: 'engineering_material_request',
  source_id: requestID,
  task_status_key: 'ready',
  task_group:
    stage === 'revision'
      ? 'engineering_material_revision'
      : `engineering_material_${stage}_review`,
  task_code: `source-material-${stage}${stage === 'revision' ? '' : '-review'}-${requestID}`,
  owner_role_key: stage === 'revision' ? 'engineering' : stage,
  required_capability_key: `engineering.material.${stage === 'revision' ? 'submit' : `${stage}_approve`}`,
  payload: {
    sales_order_id: 8,
    engineering_material_request_id: requestID,
    source_task_contract: 'workflow.source-task/v1',
    source_task_producer: 'engineering_material_request.approval',
    source_task_intent_hash: 'a'.repeat(64),
  },
})
const request = {
  id: 3,
  sales_order_id: 8,
  order_status: 'active',
  status: 'BOSS_APPROVED',
  submitted_at: '2026-09-14T01:00:00Z',
  boss_reviewed_at: '2026-09-14T02:00:00Z',
  boss_review_note: '用量已核对',
}
const profile = {
  id: 12,
  permissions: ['sales_order.read', 'engineering.material.read'],
  effective_session: {
    actions: ['sales_order.read', 'engineering.material.read'],
  },
}

test('路线标签按任务组或真实环节显示，切换到缺字段的事项时清掉旧标签', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Tag } = await import('./WorkflowTaskRouteTag.jsx')
  for (const [task, expected] of [
    [{ task_group: 'order_approval' }, 'blocking_branch'],
    [{ source_type: 'sales_order', discovery: { path: '订单审批' } }, undefined],
    [{ discovery: { stage_key: 'finished_goods_rework' } }, 'exception_route'],
    [{ task_group: 'business_followup', discovery: { stage_key: 'shipment' } }, 'non_blocking_branch'],
    [{ discovery: { stage_key: 'shipment' } }, 'mainline'],
    [undefined, undefined],
  ]) {
    await ui.render(createElement(Tag, { task }))
    assert.equal(ui.container.querySelector('[data-route-role]')?.dataset.routeRole, expected)
    if (!expected) assert.equal(ui.container.textContent, '')
  }
  await ui.render(createElement(Tag, { task: { critical_path: true } }))
  assert.equal(ui.container.textContent, '关键路径')
  assert.equal(ui.container.querySelector('[data-route-role]'), null)
})

test('同单事项与直接关联任务合并保留真实路线，缺少任务依据时不继承其他行', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Related } = await import('./TrackingRelatedWork.jsx')
  const { JsonRpc } = await import('../../../common/utils/jsonRpc.js')
  const summary = { kind: 'task', id: 10, source_type: 'purchase_order', source_id: 71 }
  const task = { id: 11, task_name: '核对到货', task_group: 'business_followup', task_status_key: 'done', owner_role_key: 'purchase' }
  const now = 1791367200
  const original = JsonRpc.prototype.call
  t.after(() => { JsonRpc.prototype.call = original })
  JsonRpc.prototype.call = async (method, params) => {
    if (method === 'get_task_handling_chain') return { data: { items: [task], truncated: false } }
    assert.equal(method, 'list_tracking')
    const items = [11, 12].map((id) => ({
      ...summary,
      id,
      title: id === 11 ? task.task_name : '核对单据',
      process_key: '',
      source_no: 'PO-71',
      display_context: null,
      status: 'done',
      resolution_kind: null,
      started_at: now,
      updated_at: now,
      completed_at: now,
      initiator_name: '采购',
      current_tasks: [],
    }))
    return { data: { items, limit: params.limit, offset: 0, total: 2, status_counts: { completed: 2 } } }
  }
  const user = { permissions: ['workflow.task.read'], effective_session: { actions: ['workflow.task.read'] } }
  await ui.render(createElement(Related, { summary, profile: user, readable: true }))
  await ui.flush()
  const rows = [...ui.container.querySelectorAll('tbody tr')]
  assert.equal(rows.length, 2)
  assert.match(rows[0].textContent, /直接关联 · 同单/u)
  assert.equal(rows[0].querySelector('[data-route-role]')?.dataset.routeRole, 'non_blocking_branch')
  assert.equal(rows[1].querySelector('[data-route-role]'), null)
})

test('material chain uses recorded approvals and identifies the selected task without inventing future stages', () => {
  const model = buildEngineeringMaterialStageModel(taskFor(), request)
  assert.deepEqual(
    model.items.map(({ label }) => label),
    ['用料汇总', '老板审核', '财务审核']
  )
  assert.deepEqual(
    model.items.map(({ tone }) => tone),
    ['completed', 'completed', 'active']
  )
  assert.equal(model.items[2].linked, true)
  assert.equal(model.items[0].completedAt, Date.parse(request.submitted_at) / 1000)
  assert.equal(model.items[1].completedAt, Date.parse(request.boss_reviewed_at) / 1000)
  assert.equal(model.items[2].completedAt, null)
  assert.match(model.items[1].detail, /2026.*09.*14/)
  assert.match(model.items[1].detail, /用量已核对/)
  const boss = buildEngineeringMaterialStageModel(taskFor('boss'), {
    ...request,
    status: 'SUBMITTED',
    boss_reviewed_at: null,
    boss_review_note: null,
  })
  assert.deepEqual(
    boss.items.map(({ key }) => key),
    ['submit', 'boss_review']
  )
  assert.equal(boss.items[1].current, true)
})

test('approval, both rejection stages, resubmission and order closure preserve the source history boundary', () => {
  const approved = buildEngineeringMaterialStageModel(taskFor(), {
    ...request,
    status: 'APPROVED',
    finance_reviewed_at: '2026-09-14T03:00:00Z',
  })
  assert.ok(approved.items.every(({ current }) => !current))
  assert.equal(approved.items.at(-1).statusLabel, '已批准采购')
  for (const stage of ['boss', 'finance']) {
    const rejected = {
      ...request,
      status: 'REJECTED',
      rejected_at: '2026-09-14T03:00:00Z',
      review_note: '请修正用量',
      ...(stage === 'boss' ? { boss_reviewed_at: null } : {}),
    }
    const model = buildEngineeringMaterialStageModel(taskFor(stage), rejected)
    assert.equal(model.items.at(-1).key, `${stage}_review`)
    assert.equal(model.items.at(-1).tone, 'rejected')
    assert.match(model.items.at(-1).detail, /请修正用量/)
    const resubmitted = buildEngineeringMaterialStageModel(
      {
        ...taskFor('revision'),
        task_status_key: 'done',
        completed_at: 1789354800,
      },
      rejected
    )
    assert.match(resubmitted.handoffLabel, /自动重新送审.*新的用料汇总/u)
    assert.equal(resubmitted.items.at(-1).current, false)
    assert.equal(resubmitted.items.at(-1).tone, 'completed')
  }
  const closed = buildEngineeringMaterialStageModel(
    { ...taskFor(), task_status_key: 'withdrawn' },
    { ...request, order_status: 'closed' }
  )
  assert.ok(closed.items.every(({ current }) => !current))
  assert.match(closed.handoffLabel, /订单已结束/)
})

test('mismatched source, untrusted task and missing approval evidence cannot fabricate a chain', () => {
  for (const patch of [
    { id: 9 },
    { sales_order_id: 99 },
    { submitted_at: null },
    { boss_reviewed_at: null },
    { status: 'UNKNOWN' },
    { status: 'APPROVED' },
    { status: 'REJECTED' },
  ]) {
    assert.equal(
      buildEngineeringMaterialStageModel(taskFor(), { ...request, ...patch }),
      null
    )
  }
  assert.equal(
    buildEngineeringMaterialStageModel(
      { ...taskFor(), task_code: 'fake' },
      request
    ),
    null
  )
  const standalone = buildCurrentTaskStageModel({
    id: 1,
    task_name: '核对账单',
    task_status_key: 'blocked',
    owner_role_key: 'finance',
  })
  assert.equal(standalone.items.length, 1)
  assert.equal(standalone.items[0].tone, 'blocked')
  assert.match(standalone.handoffLabel, /尚无可核对的跨岗处理链/)
})

test('shared chain handles read errors, retry, source switching and permission withdrawal without stale records', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { MemoryRouter }, { default: Chain }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'),
    import('react-router-dom'),
    import('./WorkflowTaskHandlingChain.jsx'),
    import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  const calls = []
  let fail = true
  let pending
  JsonRpc.prototype.call = async function call(method, params, options) {
    calls.push({ method, params, options })
    assert.equal(method, 'get_engineering_material_request')
    if (pending) return pending
    if (fail) throw new Error('read failed')
    return { data: { ...request, id: params.request_id } }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const render = (task = taskFor(), user = profile, reading = 'related') =>
    act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Chain, { task, profile: user, reading }))))
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    JsonRpc.prototype.call = original
    dom.restore()
  })
  await render()
  assert.match(container.textContent, /暂时无法读取任务处理链/)
  assert.doesNotMatch(container.textContent, /老板审核/)
  fail = false
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === '重新读取').click())
  assert.match(container.textContent, /老板审核/)
  assert.deepEqual(calls[0].params, { sales_order_id: 8, request_id: 3 })
  let resolve
  pending = new Promise((next) => {
    resolve = next
  })
  await render(taskFor('finance', 4))
  assert.doesNotMatch(container.textContent, /用量已核对/)
  assert.match(container.textContent, /正在读取/)
  const pendingRead = calls.at(-1)
  await render(taskFor('finance', 4), {
    id: 12,
    permissions: [],
    effective_session: { actions: [] },
  })
  assert.equal(pendingRead.options.signal.aborted, true)
  const count = calls.length
  await act(async () => resolve({ data: { ...request, id: 4 } }))
  assert.equal(calls.length, count)
  assert.match(container.textContent, /未开放用料审批记录查看/)
  assert.doesNotMatch(container.textContent, /用量已核对/)
  const progress = () => container.querySelector('section[aria-label="相关工作"]')
  assert.match(progress().textContent, /当前账号无权查看相关工作/u)
  assert.equal(calls.length, count)
  const independent = { id: 30, task_name: '核对账单', task_status_key: 'ready' }
  await render(independent)
  assert.equal(container.querySelector('.workflow-task-progress'), null)
  assert.equal(progress(), null)
  assert.match(container.textContent, /当前为独立事项，无关联单据流程/u)
  for (const reading of ['context', 'history']) {
    await render(independent, profile, reading)
    assert.equal(container.textContent, '')
  }
  assert.equal(calls.length, count)
  assert.equal(container.querySelector('button[aria-label="查看流程详情"]'), null)
})

test('approved material task exposes supplier-specific purchase links only with purchase access', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { MemoryRouter }, { default: Chain }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('react-router-dom'), import('./WorkflowTaskHandlingChain.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  JsonRpc.prototype.call = async () => ({ data: {
    ...request,
status: 'APPROVED',
finance_reviewed_at: '2026-09-16T02:38:04Z',
    purchase_orders: [{ id: 91, purchase_order_no: 'PO-91', supplier_name: '面料厂' }, { id: 92, purchase_order_no: 'PO-92', supplier_name: '辅料厂' }],
  } })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    JsonRpc.prototype.call = original
    dom.restore()
  })
  const render = (canOpen, mobile = false) => act(async () => root.render(createElement(MemoryRouter, { key: mobile ? 'mobile' : 'desktop', initialEntries: [mobile ? '/m/engineering/tasks' : '/erp/task-board'], future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Chain, {
    task: taskFor(), variant: mobile ? 'mobile' : 'desktop', profile: { ...profile, permissions: [...profile.permissions, ...(canOpen ? ['purchase.order.read'] : [])], effective_session: { actions: [...profile.effective_session.actions, ...(canOpen ? ['purchase.order.read'] : [])] } },
  }))))
  await render(true)
  assert.match(container.textContent, /已生成 2 张采购订单/)
  assert.match(container.textContent, /面料厂.*辅料厂/)
  assert.match(container.textContent, /PO-91.*PO-92/u)
  assert.equal(container.querySelectorAll('a').length, 0, '电脑端的本次分单信息也就地核对')
  assert.match(container.textContent, /打印本次采购合同/u)
  await render(false)
  assert.equal(container.querySelectorAll('a').length, 0)
  assert.match(container.textContent, /PO-91/)
  await render(true, true)
  assert.equal(container.querySelectorAll('a, button[data-purchase-order-id]').length, 0, '手机保留采购摘要，不提供完整单据跳转')
  assert.match(container.textContent, /PO-91.*PO-92/u)
  assert.doesNotMatch(container.textContent, /打印本次采购合同/u)
})

test('task detail combines the related and document queries and cancels them on a task change', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { MemoryRouter }, { default: Chain }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('react-router-dom'), import('./WorkflowTaskHandlingChain.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  const views = []
  let pendingOrderRead
  let orderReadSignal
  let resolveOrderRead
  const delayOrderRead = () => {
    pendingOrderRead = new Promise((resolve) => {
      resolveOrderRead = resolve
    })
  }
  const task = { id: 801, version: 1, task_name: '处理本次返工', source_type: 'production_fact', source_id: 41, task_status_key: 'ready', owner_role_key: 'production' }
  const user = { id: 12, permissions: ['workflow.task.read'], effective_session: { actions: ['workflow.task.read'] } }
  JsonRpc.prototype.call = async (method, params, options) => {
    assert.equal(method, 'get_task_handling_chain')
    views.push(params.view)
    if (params.view === 'order' && pendingOrderRead) {
      orderReadSignal = options.signal
      return pendingOrderRead
    }
    return { data: { truncated: false,
...(params.view === 'order' ? workflowOrderScopeFixture() : {}),
items: [
      { ...task, id: params.task_id },
      { ...task, id: 802, task_name: '本次返工复检', source_type: 'quality_inspection', task_status_key: 'blocked' },
      ...(params.view === 'order' ? [{ ...task, id: 803, task_name: '另一张采购单收货', source_type: 'purchase_order', task_status_key: 'blocked' }] : []),
    ] } }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); JsonRpc.prototype.call = original; dom.restore() })
  const render = (id = 801) => act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Chain, { task: { ...task, id }, profile: user }))))
  const click = (label) => act(async () => [...container.querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') || button.textContent) === label).click())
  await render()
  assert.deepEqual(views.sort(), ['order', 'task'])
  const progress = container.querySelector('section[aria-label="相关工作"]')
  assert.ok(progress)
  assert.equal(container.querySelectorAll('section[aria-label="相关工作"]').length, 1)
  assert.equal(progress.querySelectorAll('[data-task-row]').length, 2)
  await click('受阻 2')
  assert.equal(progress.querySelectorAll('[data-task-row="802"]').length, 1)
  assert.match(progress.textContent, /本次返工复检/u)
  assert.doesNotMatch(container.textContent, /查看订单任务进度|查看相关任务明细/u)
  assert.equal(progress.querySelectorAll('[data-task-row="801"]').length, 0)
  assert.equal(progress.querySelector('[aria-label="收起相关工作"]'), null)
  delayOrderRead()
  await render(804)
  const pending = orderReadSignal
  await render(805)
  assert.equal(pending.aborted, true)
  await act(async () => resolveOrderRead({ data: { ...workflowOrderScopeFixture(), truncated: false, items: [{ ...task, id: 805, task_name: '本任务的订单明细' }] } }))
  assert.equal(views.filter((view) => view === 'order').length, 3)
})

test('source and linked process views both keep related task progress on the same task', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { MemoryRouter }, { default: Chain }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('react-router-dom'), import('./WorkflowTaskHandlingChain.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const original = JsonRpc.prototype.call
  const task = { id: 42, version: 1, task_name: '核对采购资料', source_type: 'purchase_order', source_id: 71, source_no: 'PO-071', task_status_key: 'ready', task_group: 'business_followup', owner_role_key: 'purchase', discovery: { stage_key: 'followup' } }
  const user = { id: 12, permissions: ['workflow.task.read', 'purchase.order.read'], effective_session: { actions: ['workflow.task.read', 'purchase.order.read'] } }
  const sourceProcess = {
    source: { type: 'purchase_order', id: 71, no: 'PO-071' },
    material_review: { status: 'APPROVED', submitted_at: 1_800_000_000, boss_reviewed_at: 1_800_000_001, finance_reviewed_at: 1_800_000_002 },
  }
  const calls = []
  let denied = false
  JsonRpc.prototype.call = async (method, params) => {
    calls.push({ method, params })
    if (method === 'get_task_process_context') {
      if (denied) throw Object.assign(new Error('permission withdrawn'), { code: 40304 })
      return { data: { source_process: sourceProcess } }
    }
    assert.equal(method, 'get_task_handling_chain')
    return { data: { ...(params.view === 'order' ? workflowOrderScopeFixture() : {}), truncated: false, items: [task, { ...task, id: 43, task_name: '核对到货标签' }] } }
  }
  t.after(async () => { await act(async () => root.unmount()); container.remove(); JsonRpc.prototype.call = original; dom.restore() })
  const render = (props) => act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Chain, { profile: user, ...props }))))
  let sourceVersion = task.version || 1
  const refreshFlow = () => render({ task: { ...task, version: ++sourceVersion } })
  await render({ task })
  assert.ok(container.querySelector('[aria-label="相关工作"] [role="tabpanel"]'))
  const peer = () => container.querySelector('[data-task-row="43"]')
  assert.ok(peer())
  assert.equal(peer().querySelector('[data-route-role]')?.dataset.routeRole, 'non_blocking_branch')
  assert.equal(container.querySelectorAll('.workflow-task-steps [data-route-role]').length, 0, '来源审批不沿用跟进任务路线')
  assert.match(container.textContent, /任务进度.*待办 1/su)
  assert.equal(calls.filter(({ method }) => method === 'get_task_process_context').length, 1)
  await refreshFlow()
  assert.equal(calls.filter(({ method }) => method === 'get_task_process_context').length, 2)
  assert.match(container.textContent, /来源用料审批.*用料汇总已自动送审.*老板审核.*财务审核/su)
  assert.equal(container.querySelectorAll('[aria-label="本次流程步骤"] > li').length, 3)
  assert.deepEqual([...container.querySelectorAll('.erp-task-flow-detail h4')].map((node) => node.textContent), ['流转步骤', '发起信息', '异常跟踪', '全部节点处理记录'])
  assert.match(container.querySelector('[aria-label="来源单据流程"]').textContent, /来源资料未提供发起信息.*来源资料未提供异常跟踪.*来源资料未提供节点记录/u)
  assert.equal(container.querySelectorAll('.workflow-task-steps > li').length, 3)
  assert.equal(container.querySelectorAll('[data-task-row="43"]').length, 1)
  assert.match(container.querySelector('.workflow-task-steps').textContent, /用料汇总已自动送审.*老板审核.*财务审核/u)
  assert.ok(container.querySelector('[aria-label="来源单据流程"]'))
  assert.ok(peer())
  denied = true
  await refreshFlow()
  assert.match(container.textContent, /当前账号无权查看流程详情/u)
  assert.doesNotMatch(container.textContent, /未关联正式流程|用料汇总已自动送审/u)
  const readCount = calls.length
  await render({ task, profile: { ...user, effective_session: { actions: ['workflow.task.read'] } } })
  assert.equal(calls.slice(readCount).filter(({ method }) => method === 'get_task_process_context').length, 0)
  assert.match(container.textContent, /当前账号无权查看流程详情/u)
  const current = { id: 12, process_instance_id: 27, node_key: 'order_approval', node_type: 'approval', attempt: 1, version: 1, status: 'active' }
  const context = {
    source: { type: 'sales_order', id: 42, no: 'SO-42' },
    process_instance: { id: 27, process_key: 'sales_order_acceptance', process_version: 'v1', status: 'active', started_at: 1_800_000_000 },
    nodes: [current],
    current_nodes: [current],
    completed_nodes: [],
    linked_node: current,
    current_responsibilities: [{ node_instance_id: current.id, owner_role_key: 'boss' }],
  }
  await render({ task: { ...task, id: 50, task_group: 'purchase_order_approval', process_instance_id: 27 }, processContextState: 'ready', processContext: context })
  assert.ok(container.querySelector('[aria-label="流程详情"]'))
  assert.match(container.textContent, /任务进度.*待办 2/su)
  assert.ok(container.querySelector('.workflow-task-steps [aria-current="step"]'))
  assert.equal(container.querySelector('.workflow-task-steps [data-linked-task] [data-route-role]')?.dataset.routeRole, 'blocking_branch')
  assert.ok(container.querySelector('[aria-label="相关工作"] [role="tabpanel"]'))
  assert.ok(peer())
  assert.equal(calls.filter(({ method }) => method === 'get_task_process_context').length, 3)
})

test('各岗位共用进度摘要，长流程、并行受阻、重办、缺失结束结果与切换来源分开处理', async (t) => {
  const { businessFormHarness } = await import('../../../../scripts/test/businessFormHarness.mjs')
  const ui = await businessFormHarness(t)
  const { default: Chain } = await import('./WorkflowTaskHandlingChain.jsx')
  const nodes = Array.from({ length: 6 }, (_, index) => ({
    id: 20 + index,
    process_instance_id: 17,
    node_key: 'order_approval',
    node_type: 'approval',
    status: 'completed',
    version: 1,
    attempt: index + 1,
    started_at: 1800000000 + index,
  }))
  const active = { ...nodes[5], status: 'active' }
  const blocked = { ...active, id: 27, node_key: 'engineering_data', node_type: 'human_task', attempt: 1, status: 'blocked' }
  const waiting = { ...blocked, id: 28, node_key: 'end', node_type: 'end', status: 'waiting' }
  const task = { id: 31, version: 1, process_instance_id: 17, process_node_instance_id: 25, source_type: 'sales_order', source_id: 3 }
  const render = (current, variant) => {
    const completed = current.length ? nodes.slice(0, -1) : nodes
    const context = {
      source: { type: 'sales_order', id: 3, no: 'SO-3' },
      process_instance: { id: 17, status: current.length > 1 ? 'blocked' : current.length ? 'active' : 'completed', process_key: 'sales_order_acceptance', process_version: 'v1', started_at: 1800000000 },
      nodes: [waiting, ...current, ...completed],
      current_nodes: current,
      completed_nodes: completed,
      linked_node: current[0] || nodes[5],
      current_responsibilities: current.map((node) => ({ node_instance_id: node.id, owner_role_key: node === blocked ? 'engineering' : 'boss' })),
    }
    return ui.render(createElement(Chain, { task, variant, processContext: context, processContextState: 'ready' }))
  }
  const summary = () => document.querySelector('.workflow-task-progress')
  for (const variant of ['desktop', 'mobile']) {
    await render([active], variant)
    assert.equal(summary().querySelectorAll('li').length, 3)
    assert.match(summary().querySelector('[aria-current="step"]').textContent, /第 6 次.*办理中/u)
    assert.match(summary().textContent, /共 6 个办理步骤，另 3 步见流程详情.*当前责任岗位：老板/u)
    assert.doesNotMatch(summary().textContent, /流程结束/u)
    await render([active, blocked], variant)
    const parallel = summary().querySelector('ol[data-parallel]')
    assert.equal(parallel.children.length, 2)
    assert.match(parallel.textContent, /老板 · 办理中.*工程 · 受阻/u)
    assert.doesNotMatch(summary().textContent, /受阻阶段：订单审批/u)
    await render([], variant)
    assert.match(summary().textContent, /结束结果待确认/u)
    assert.equal(summary().querySelector('time'), null)
    assert.doesNotMatch(summary().textContent, /正常结束|当前责任岗位/u)
  }
})

test('流程切换取消在途请求，过期详情、无权和失败不串用旧的进度或审批表单', async (t) => {
  const { businessFormHarness } = await import('../../../../scripts/test/businessFormHarness.mjs')
  const node = { id: 32, process_instance_id: 17, node_key: 'finance_payment_execution', node_type: 'human_task', attempt: 1, version: 2, status: 'completed', started_at: 1800000000, completed_at: 1800000000, completed_by_name: '经办人' }
  const task = { id: 30, version: 2, task_status_key: 'done', process_instance_id: 17, process_node_instance_id: node.id, source_type: 'finance_payment', source_id: 3 }
  const context = {
    source: { type: 'finance_payment', id: 3, no: 'PAY-3' },
    process_instance: { id: 17, status: 'completed', process_key: 'finance_payment_approval', process_version: 'v1', started_at: 1800000000, resolution_kind: 'succeeded', completed_at: 1800000000 },
    nodes: [node],
    linked_node: node,
    current_nodes: [],
    current_responsibilities: [],
    completed_nodes: [node],
  }
  const tracking = {
    summary: { ...context.process_instance, kind: 'process', title: '', source_type: task.source_type, source_id: 3, source_no: 'PAY-3', display_context: null, updated_at: 1800000000, initiator_name: '发起人', current_tasks: [] },
    current_task_access: [],
    nodes: [node],
    tasks: [],
    events: [],
    next_event_id: 0,
    events_truncated: false,
  }
  let state = 'stale'
  let pending
  let reads = 0
  let detailReads = 0
  const ui = await businessFormHarness(t, { rpc: async (method, params, { signal }) => {
    if (method === 'get_task_process_context') {
      reads++
      if (state === 'pending') return new Promise((resolve) => { pending = { signal, resolve } })
      if (state === 'denied') throw Object.assign(new Error('forbidden'), { httpStatus: 403 })
      if (state === 'error') throw new Error('offline')
      return { data: { process_context: context } }
    }
    if (method === 'get_tracking') {
      detailReads++
      if (state === 'detail-denied') throw Object.assign(new Error('forbidden'), { httpStatus: 403 })
      if (state === 'detail-error') throw new Error('offline')
      return { data: { tracking: state === 'stale' ? { ...tracking, nodes: [{ ...node, status: 'withdrawn' }] } : tracking } }
    }
    assert.equal(method, 'list_exceptions')
    return { data: { items: [], tasks: [], orders: [], total: 0, view_total: 0, open: 0, closed: 0, pending_plan: 0, executing: 0, pending_tasks: 0, affected_orders: 0 } }
  } })
  const { default: Chain } = await import('./WorkflowTaskHandlingChain.jsx')
  const { default: useContextRead } = await import('../../hooks/useWorkflowTaskProcessContext.js')
  function Task({ profile, selected }) {
    const process = useContextRead(selected, profile)
    return createElement(Chain, { profile, task: selected, ...process })
  }
  const render = (id, selected = task) => ui.render(createElement(Task, { profile: { id }, selected }))
  let processVersion = task.version || 1
  const refreshFlow = () => render(1, { ...task, version: ++processVersion })
  const pane = () => document.querySelector('[aria-label="流程详情"]')
  await render(1)
  assert.match(document.body.textContent, /流程进度已变化/u)
  assert.doesNotMatch(document.body.textContent, /经办人|已撤回/u)
  assert.equal(pane().querySelector('[role="alert"] button').textContent.trim(), '重新读取')
  assert.equal(document.querySelector('.workflow-task-progress__button'), null)
  state = 'ready'
  await ui.click(ui.button('重新读取'))
  assert.equal(reads, 2)
  assert.equal(detailReads, 2)
  assert.equal(pane().querySelector('.erp-workflow-tracking-pane-footer'), null)
  assert.match(document.body.textContent, /经办人.*开始与结束/u)
  assert.equal(document.querySelectorAll('.workflow-inline-journey time').length, 1)
  assert.equal(document.querySelectorAll('[aria-label="异常跟踪"] [data-empty-variant="inline"]').length, 1)
  assert.match(document.querySelector('[aria-label="全部节点处理记录"]').textContent, /暂无可见节点记录/u)
  state = 'detail-error'
  await refreshFlow()
  assert.equal(detailReads, 3)
  assert.match(pane().textContent, /暂时无法读取任务进度/u)
  assert.equal(pane().querySelector('[role="alert"] button').textContent.trim(), '重新读取')
  assert.equal(pane().querySelector('.erp-workflow-tracking-pane-footer'), null)
  state = 'ready'
  await ui.click(ui.button('重新读取'))
  assert.equal(reads, 4)
  assert.equal(detailReads, 4)
  assert.match(pane().textContent, /经办人.*开始与结束/u)
  assert.equal(pane().querySelector('.erp-workflow-tracking-pane-footer'), null)
  state = 'detail-denied'
  await refreshFlow()
  assert.match(document.body.textContent, /当前账号无权查看流程详情/u)
  assert.doesNotMatch(document.body.textContent, /经办人|读取失败/u)
  state = 'pending'
  await render(2)
  assert.doesNotMatch(document.body.textContent, /正常结束|经办人/u)
  state = 'denied'
  await render(3)
  assert.equal(pending.signal.aborted, true)
  await act(async () => pending.resolve({ data: { process_context: context } }))
  assert.match(document.body.textContent, /当前账号无权查看流程详情/u)
  assert.equal(document.querySelector('.workflow-task-steps'), null)
  state = 'error'
  await render(4)
  assert.match(document.body.textContent, /暂时无法读取任务处理链/u)
  state = 'ready'
  await ui.click(ui.button('重新读取'))
  assert.match(document.body.textContent, /正常结束/u)
  await render(4, { ...task, process_node_instance_id: 33 })
  assert.match(document.body.textContent, /暂时无法读取任务处理链/u)
  assert.doesNotMatch(document.body.textContent, /正常结束/u)
})

test('同一任务的进度结构、当前责任和相关工作不随查看岗位或设备变化', async (t) => {
  const { businessFormHarness } = await import('../../../../scripts/test/businessFormHarness.mjs')
  const { ROLE_DISPLAY_NAMES } = await import('../../utils/roleKeys.mjs')
  const task = { id: 21, version: 1, task_name: '订单审批', source_type: 'sales_order', source_id: 3, source_no: 'SO-3', task_status_key: 'ready', owner_role_key: 'boss', process_instance_id: 18, process_node_instance_id: 16 }
  const peer = { id: 22, task_name: '核对样品', task_status_key: 'ready', owner_role_key: 'sales', source_type: 'sales_order', source_id: 3 }
  const node = { id: 16, process_instance_id: 18, node_key: 'order_approval', node_type: 'approval', attempt: 1, version: 2, status: 'active' }
  const context = {
    source: { type: task.source_type, id: task.source_id, no: task.source_no },
    process_instance: { id: 18, status: 'active', process_key: 'sales_order_acceptance', process_version: 'v1', started_at: 1800000000 },
    linked_node: node,
    nodes: [node],
    current_nodes: [node],
    completed_nodes: [],
    current_responsibilities: [{ node_instance_id: node.id, owner_role_key: 'boss' }],
  }
  const ui = await businessFormHarness(t, { rpc: async (method, params) => {
    assert.equal(method, 'get_task_handling_chain')
    assert.equal(params.task_id, task.id)
    return { data: { ...(params.view === 'order' ? workflowOrderScopeFixture(task.source_no) : {}), items: [task, peer], truncated: false } }
  } })
  const { default: Chain } = await import('./WorkflowTaskHandlingChain.jsx')
  const actions = ['workflow.task.read']
  for (const role of Object.keys(ROLE_DISPLAY_NAMES)) {
    const profile = { id: 1, roles: [{ role_key: role }], permissions: actions, effective_session: { actions } }
    for (const variant of ['desktop', 'mobile']) {
      await ui.render(createElement(Chain, { task, profile, variant, processContext: context, processContextState: 'ready' }))
      const card = document.querySelector('.workflow-task-progress')
      assert.deepEqual([...card.querySelectorAll('h3,h4')].map((title) => title.textContent.trim()), ['任务进度', '本次流程', '相关工作'], role)
      assert.deepEqual([...card.querySelectorAll('.workflow-task-section-heading h3')].map((title) => title.textContent), ['任务进度', '相关工作'], role)
      assert.equal(card.querySelector('[aria-label="本次流程"]').contains(card.querySelector('[aria-label="相关工作"]')), false)
      assert.match(card.textContent, /当前责任岗位：老板.*待办 1/u, role)
      assert.match(card.textContent, /当前账号可见/u, role)
      assert.equal(card.querySelector('li[aria-current="step"] strong').textContent, '订单审批')
      assert.ok(card.querySelector('[aria-label="流程详情"]'))
      assert.ok(card.querySelector('[aria-label="相关工作"] [role="tabpanel"]'))
      assert.equal(card.querySelectorAll('[data-task-row]').length, 1)
    }
  }
})

test('同权限的老板和财务用同一流程实例核对节点、办理人和起止时间', async (t) => {
  const { businessFormHarness } = await import('../../../../scripts/test/businessFormHarness.mjs')
  const { formatWorkflowTaskEventTime } = await import('../../utils/workflowTaskEventPresentation.mjs')
  const { buildTrackingStageModel } = await import('../../utils/workflowTracking.mjs')
  const task = {
    id: 37,
    version: 1,
    task_name: '收付款执行交接',
    task_status_key: 'done',
    owner_role_key: 'finance',
    source_type: 'finance_payment',
    source_id: 73,
    source_no: 'PAY-73',
    process_instance_id: 18,
    process_node_instance_id: 16,
  }
  const baseNode = { process_instance_id: 18, attempt: 1, version: 2, status: 'completed' }
  const approval = { ...baseNode, id: 15, node_key: 'finance_payment_approval', node_type: 'approval', completed_by_name: '老板演示人员', started_at: 1800000000, completed_at: 1800000008 }
  const execution = { ...baseNode, id: 16, node_key: 'finance_payment_execution', node_type: 'human_task', completed_by_name: '财务演示人员', started_at: 1800000009, completed_at: 1800000012 }
  const instance = { id: 18, process_key: 'finance_payment_approval', process_version: 'v1', status: 'completed', resolution_kind: 'succeeded', started_at: approval.started_at, completed_at: execution.completed_at }
  const nodes = [approval, execution]
  const context = {
    source: { type: task.source_type, id: task.source_id, no: task.source_no },
    process_instance: instance,
    linked_node: execution,
    nodes,
    current_nodes: [],
    completed_nodes: nodes,
    current_responsibilities: [],
  }
  const tracking = {
    summary: { ...instance, kind: 'process', title: '', source_type: task.source_type, source_id: task.source_id, source_no: task.source_no, display_context: null, updated_at: instance.completed_at, initiator_name: '财务演示人员', initiator_role_key: 'finance', current_tasks: [] },
    nodes,
    tasks: [],
    events: [],
    current_task_access: [],
    next_event_id: 0,
    events_truncated: false,
  }
  const calls = []
  const ui = await businessFormHarness(t, { rpc: async (method, params) => {
    if (method === 'get_task_process_context') {
      calls.push([method, params.task_id])
      return { data: { process_context: context } }
    }
    if (method === 'get_tracking') {
      calls.push([method, params.id])
      assert.deepEqual(params, { kind: 'process', id: instance.id })
      return { data: { tracking } }
    }
    assert.equal(method, 'list_exceptions')
    return { data: { items: [], tasks: [], orders: [], total: 0, view_total: 0, open: 0, closed: 0, pending_plan: 0, executing: 0, pending_tasks: 0, affected_orders: 0 } }
  } })
  const { default: Chain } = await import('./WorkflowTaskHandlingChain.jsx')
  const { default: useContextRead } = await import('../../hooks/useWorkflowTaskProcessContext.js')
  function Task({ profile, variant }) {
    const process = useContextRead(task, profile)
    return createElement(Chain, { profile, task, variant, ...process })
  }
  const actions = ['workflow.task.read']
  const shape = (role, variant) => ({ role, variant, id: role === 'boss' ? 11 : 12 })
  const projections = []
  for (const { role, variant, id } of [shape('boss', 'desktop'), shape('finance', 'mobile')]) {
    const profile = { id, roles: [{ role_key: role }], permissions: actions, effective_session: { actions } }
    await ui.render(createElement(Task, { profile, variant }))
    assert.ok(document.querySelector('[aria-label="流程详情"]'))
    const detail = [...document.querySelectorAll('.workflow-inline-journey li')].map((row) => ({
      label: row.querySelector('strong').textContent,
      actor: row.querySelector('.workflow-inline-journey__row > span:last-child').textContent,
      times: [...row.querySelectorAll('time')].map((node) => node.textContent),
    }))
    assert.equal(detail.length, 2, role)
    assert.deepEqual(detail.map((row) => [row.actor, row.times]), nodes.map((node) => [
      node.completed_by_name, [formatWorkflowTaskEventTime(node.started_at), formatWorkflowTaskEventTime(node.completed_at)],
    ]), role)
    projections.push(detail)
  }
  assert.deepEqual(projections[0], projections[1])
  assert.deepEqual(buildTrackingStageModel(tracking).items.map((item) => item.id), [15, 16])
  assert.deepEqual(calls, [['get_task_process_context', 37], ['get_tracking', 18], ['get_task_process_context', 37], ['get_tracking', 18]])
})
