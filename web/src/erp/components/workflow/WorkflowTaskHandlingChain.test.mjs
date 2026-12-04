import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { workflowOrderScopeFixture } from '../../../../scripts/test/workflowOrderScopeFixture.mjs'
import {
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

test('material chain uses recorded approvals and identifies the selected task without inventing future stages', () => {
  const model = buildEngineeringMaterialStageModel(taskFor(), request)
  assert.deepEqual(
    model.items.map(({ label }) => label),
    ['自动生成用料汇总', '老板审核', '财务审核']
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
  const render = (task = taskFor(), user = profile) =>
    act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Chain, { task, profile: user, showEmptySections: true }))))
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
  const progress = () => container.querySelector('section[aria-label="任务进度"]')
  assert.match(progress().textContent, /当前账号无权查看任务进度/u)
  assert.equal(calls.length, count)
  await render({ id: 30, task_name: '核对账单', task_status_key: 'ready' })
  assert.match(container.textContent, /尚无可核对的跨岗处理链/u)
  assert.match(container.querySelector('.workflow-task-progress__row .workflow-task-section-summary__status')?.textContent, /尚无可核对的跨岗处理链/u)
  assert.equal(progress().querySelector('.workflow-task-section-summary__status')?.textContent, '此类任务未提供任务进度')
  assert.equal(calls.length, count)
  assert.equal(Boolean(container.querySelector('button[aria-label="查看本次流程说明"]')), true)
  assert.equal(Boolean(progress().querySelector('button[aria-label="查看任务进度说明"]')), true)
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
  assert.deepEqual([...container.querySelectorAll('a')].map((a) => a.getAttribute('href')), ['/erp/purchase/accessories?purchase_order_id=91', '/erp/purchase/accessories?purchase_order_id=92'])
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
  const progress = container.querySelector('section[aria-label="任务进度"]')
  assert.ok(progress)
  assert.equal(container.querySelectorAll('section[aria-label="任务进度"]').length, 1)
  assert.equal(progress.querySelectorAll('[data-task-row]').length, 1)
  await click('其他任务 2 项 · 受阻 2 项')
  assert.equal(progress.querySelectorAll('[data-task-row="802"]').length, 1)
  assert.match(progress.textContent, /本次返工复检/u)
  assert.doesNotMatch(container.textContent, /查看订单任务进度|查看相关任务明细/u)
  await click('定位本任务')
  assert.ok(progress.querySelector('[data-progress-current="801"]'))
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
  const trackingHost = document.body.appendChild(document.createElement('div'))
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
  t.after(async () => { await act(async () => root.unmount()); container.remove(); trackingHost.remove(); JsonRpc.prototype.call = original; dom.restore() })
  const render = (props) => act(async () => root.render(createElement(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, createElement(Chain, { profile: user, focused: true, showEmptySections: true, ...props }))))
  await render({ task, trackingHost })
  assert.match(trackingHost.textContent, /来源用料审批.*自动生成用料汇总.*老板审核.*财务审核/su)
  assert.match(container.textContent, /任务进度.*其他任务 1 项/su)
  assert.equal(calls.filter(({ method }) => method === 'get_task_process_context').length, 1)
  const peer = () => container.querySelector('[data-progress-current="43"]')
  await render({ task })
  assert.equal(Boolean(peer()), false)
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === '其他任务 1 项').click())
  assert.ok(peer()?.closest('[data-task-row]')?.querySelector('dl'))
  await render({ task, trackingHost })
  assert.equal(calls.filter(({ method }) => method === 'get_task_process_context').length, 2)
  assert.match(trackingHost.textContent, /来源用料审批/u)
  await render({ task })
  assert.ok(peer()?.closest('[data-task-row]')?.querySelector('dl'))
  assert.match(container.querySelector('[data-task-row="43"]').textContent, /任务范围关联任务/u)
  denied = true
  await render({ task, trackingHost })
  assert.match(trackingHost.textContent, /当前账号无权查看流程详情/u)
  await render({ task })
  assert.match(container.textContent, /当前账号无权查看流程详情/u)
  assert.doesNotMatch(container.textContent, /未关联正式流程/u)
  const readCount = calls.length
  await render({ task, profile: { ...user, effective_session: { actions: ['workflow.task.read'] } } })
  assert.equal(calls.slice(readCount).filter(({ method }) => method === 'get_task_process_context').length, 0)
  assert.match(container.textContent, /当前账号无权查看流程详情/u)
  await render({ task: { ...task, id: 50, task_group: 'purchase_order_approval', process_instance_id: 27 }, processContextState: 'ready', processContext: { process_instance: { process_key: 'material_supply' } } })
  assert.equal(Boolean(container.querySelector('button[aria-label="查看流程详情"]')), true)
  assert.match(container.textContent, /任务进度.*待办 2/su)
  assert.equal(Boolean(peer()), false)
  assert.equal(Boolean(container.querySelector('.workflow-business-chain__heading .workflow-task-progress__subtitle')), false)
  assert.equal(calls.filter(({ method }) => method === 'get_task_process_context').length, 3)
})
