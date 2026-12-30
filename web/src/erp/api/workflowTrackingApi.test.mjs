import assert from 'node:assert/strict'
import test from 'node:test'
import { observeRpcContractFailures, rememberRpcResponse } from '../../common/utils/rpcError.js'

import { workflowOrderScopeFixture } from '../../../scripts/test/workflowOrderScopeFixture.mjs'
import {
  loadWorkflowApi,
  validTask,
} from '../../../scripts/test/workflowApiFixture.mjs'

test('workflowApi: shared links preserve task identity, paging and cancellation without claiming an action', async (t) => {
  const calls = []
  const { signal } = new AbortController()
  const data = {
    items: [
      {
        id: 42,
        task_name: '工程资料',
        owner_role_key: 'engineering',
        task_status_key: 'ready',
        can_handle: true,
      },
    ],
    truncated: false,
  }
  const api = await loadWorkflowApi(t, async (method, params, options) => {
    calls.push({ method, params, options })
    return { data }
  })
  assert.equal(await api.getWorkflowTaskLink(41, { signal }), data)
  assert.equal(await api.getWorkflowTaskLink(41, { offset: 100, signal }), data)
  assert.deepEqual(calls, [
    { method: 'get_task_link', params: { task_id: 41 }, options: { signal } },
    {
      method: 'get_task_link',
      params: { task_id: 41, offset: 100 },
      options: { signal },
    },
  ])
  for (const id of [0, -1, 1.5, '41', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(api.getWorkflowTaskLink(id), /任务链接无效/u)
  }
  await assert.rejects(
    api.getWorkflowTaskLink(41, { offset: -1 }),
    /任务链接无效/u
  )
  assert.equal(calls.length, 2)
})

test('workflowApi: incomplete or contradictory shared task access fails closed', async (t) => {
  const task = {
    id: 42,
    task_name: '工程资料',
    owner_role_key: 'engineering',
    task_status_key: 'ready',
    can_handle: true,
  }
  let data
  const api = await loadWorkflowApi(t, async () => ({ data }))
  for (const invalid of [
    null,
    { items: [task] },
    { items: [], truncated: false },
    { items: [task], truncated: true },
    { items: [task, task], truncated: false },
    { items: [{ ...task, can_handle: undefined }], truncated: false },
    { items: [{ ...task, task_status_key: 'done' }], truncated: false },
  ]) {
    data = invalid
    await assert.rejects(api.getWorkflowTaskLink(41))
  }
  data = { items: [], truncated: false }
  assert.equal(await api.getWorkflowTaskLink(41, { offset: 100 }), data)
})

test('workflowApi: calendar reads preserve scope, cancellation and complete date counts', async (t) => {
  const { signal } = new AbortController()
  let incomplete = false
  const api = await loadWorkflowApi(t, async (method, params, options) => {
    assert.equal(method, params.role_key ? 'list_role_tasks' : 'get_task_board')
    assert.equal(options.signal, signal)
    assert.equal(params.keyword, '待跟进')
    return {
      data: {
        calendar: {
          month: params.calendar_month,
          selection: params.calendar_selection,
          days: {},
          overdue: 0,
          undated: 1,
          total: 1,
          limit: 30,
          offset: 0,
          snapshot_at: 1791900000,
          revision: 'a'.repeat(64),
          items: incomplete
            ? []
            : [validTask({ task_status_key: 'ready', due_at: null })],
        },
      },
    }
  })
  const params = {
    calendar_month: '2026-10',
    calendar_selection: 'undated',
    limit: 30,
    keyword: '待跟进',
  }
  for (const scope of [
    { todo_only: true },
    { view_key: 'todo', role_key: 'sales' },
  ]) {
    assert.equal(
      (await api.getWorkflowTaskCalendar({ ...params, ...scope }, { signal }))
        .items[0].id,
      42
    )
  }
  incomplete = true
  await assert.rejects(
    api.getWorkflowTaskCalendar({ ...params, todo_only: true }, { signal }),
    { isInvalidResponse: true }
  )
})

test('workflowApi: tracking reads preserve cancellation and reject mismatched receipts', async (t) => {
  const { signal } = new AbortController()
  let wrongID = false
  const api = await loadWorkflowApi(t, async (method, params, options) => {
    assert.equal(options.signal, signal)
    if (method === 'list_tracking') {
      assert.equal(params.scope, 'started')
      return {
        data: { items: [], total: 0, status_counts: {}, limit: 20, offset: 0 },
      }
    }
    assert.equal(method, 'get_tracking')
    const now = 1791367200
    return {
      data: {
        tracking: {
          summary: {
            kind: 'process',
            id: wrongID ? 11 : 10,
            process_key: 'sales_order_acceptance',
            title: '',
            source_type: 'sales_order',
            source_id: 1,
            source_no: 'SO-TRACK',
            display_context: null,
            status: 'completed',
            resolution_kind: 'succeeded',
            started_at: now,
            updated_at: now,
            completed_at: now,
            initiator_name: '业务',
            initiator_role_key: 'sales',
            current_tasks: [],
          },
          tasks: [],
          current_task_access: [],
          nodes: [],
          events: [],
          events_truncated: false,
          next_event_id: 0,
        },
      },
    }
  })
  assert.deepEqual(
    await api.listWorkflowTracking({ scope: 'started' }, { signal }),
    { items: [], total: 0, status_counts: {}, limit: 20, offset: 0 }
  )
  assert.equal(
    (await api.getWorkflowTracking({ kind: 'process', id: 10 }, { signal }))
      .summary.id,
    10
  )
  wrongID = true
  await assert.rejects(
    api.getWorkflowTracking({ kind: 'process', id: 10 }, { signal }),
    { isInvalidResponse: true }
  )
})

test('workflowApi: 单据发起使用受控接口并校验来源和完整回执', async (t) => {
  const params = {
    source_type: 'sales_order',
    source_id: 42,
    task_name: '核实交期',
    description: '请反馈交期',
    owner_role_key: 'sales',
    assignee_id: null,
    due_at: 1_900_000_000,
    priority: 0,
    idempotency_key: 'followup:api',
  }
  const calls = []
  const api = await loadWorkflowApi(t, async (method, sent) => {
    calls.push(method)
    if (method === 'get_task_create_options') {
      return {
        data: {
          ...sent,
          source_no: 'SO-42',
          can_create: true,
          roles: [
            {
              role_key: 'sales',
              label: '销售',
              assignees: [{ admin_id: 7, display_name: '销售员' }],
            },
          ],
        },
      }
    }
    assert.equal(method, 'create_followup_task')
    assert.deepEqual(sent, params)
    return {
      data: {
        task: {
          ...params,
          id: 99,
          version: 1,
          task_group: 'business_followup',
          task_status_key: 'ready',
          payload: { description: params.description },
        },
      },
    }
  })
  assert.equal(
    (
      await api.getWorkflowTaskCreateOptions({
        source_type: 'sales_order',
        source_id: 42,
      })
    ).source_no,
    'SO-42'
  )
  assert.equal((await api.createWorkflowFollowupTask(params)).id, 99)
  await assert.rejects(
    api.createWorkflowFollowupTask({ ...params, source_no: 'FORGED' })
  )
  assert.deepEqual(calls, ['get_task_create_options', 'create_followup_task'])
})

test('workflowApi: 单任务读取按准确身份校验，并保留取消信号', async (t) => {
  const controller = new AbortController()
  const api = await loadWorkflowApi(t, async (method, params, options) => {
    assert.equal(method, 'get_task')
    assert.deepEqual(params, { task_id: 42 })
    assert.equal(options.signal, controller.signal)
    return { data: { task: validTask() } }
  })
  assert.equal(
    (await api.getWorkflowTask(42, { signal: controller.signal })).version,
    8
  )
  await assert.rejects(api.getWorkflowTask(0), /任务参数无效/u)
  const wrong = await loadWorkflowApi(t, async () => ({
    data: { task: validTask({ id: 43 }) },
  }))
  await assert.rejects(wrong.getWorkflowTask(42), /任务详情暂不可用/u)
})

function validProcessContext(overrides = {}) {
  const completedNode = {
    id: 19,
    process_instance_id: 10,
    node_key: 'submit_sales_order',
    node_type: 'domain_command',
    attempt: 1,
    version: 2,
    status: 'completed',
  }
  const currentNode = {
    id: 20,
    process_instance_id: 10,
    node_key: 'order_approval',
    node_type: 'approval',
    attempt: 1,
    version: 1,
    status: 'active',
  }
  return {
    source: { type: 'sales_order', id: 1001, no: 'SO-1001' },
    process_instance: {
      id: 10,
      process_key: 'sales_order_acceptance',
      process_version: 'v1',
      status: 'active',
      started_at: 1_800_000_000,
    },
    linked_node: currentNode,
    approval_form: null,
    nodes: [completedNode, currentNode],
    current_nodes: [currentNode],
    completed_nodes: [completedNode],
    current_responsibilities: [
      { node_instance_id: currentNode.id, owner_role_key: 'boss' },
    ],
    ...overrides,
  }
}

test('workflowApi: reads and validates task-scoped process context', async (t) => {
  const calls = []
  const processContext = validProcessContext()
  const api = await loadWorkflowApi(t, async (method, params) => {
    calls.push({ method, params })
    return { data: { process_context: processContext } }
  })

  assert.equal(await api.getWorkflowTaskProcessContext(42), processContext)
  assert.deepEqual(calls, [
    { method: 'get_task_process_context', params: { task_id: 42 } },
  ])
  await assert.rejects(
    api.getWorkflowTaskProcessContext(0),
    /任务流程参数无效/u
  )
})

test('workflowApi: reports sanitized process-context contract failures without weakening validation', async (t) => {
  const diagnostics = []
  const originalWarn = console.warn
  console.warn = (...args) => diagnostics.push(args)
  try {
    const api = await loadWorkflowApi(t, async () => ({
      data: {
        process_context: validProcessContext({ approval_form: {} }),
      },
    }))

    await assert.rejects(
      api.getWorkflowTaskProcessContext(42),
      /业务轨迹暂时无法确认/u
    )
  } finally {
    console.warn = originalWarn
  }

  assert.deepEqual(diagnostics, [
    [
      '[workflow] 响应合同校验失败',
      {
        method: 'get_task_process_context',
        reason: 'response_contract_invalid',
      },
    ],
  ])
})

test('workflowApi: task events require an explicit bounded projection', async (t) => {
  const calls = []
  const items = [{ id: 7, event_type: 'status_changed' }]
  const api = await loadWorkflowApi(t, async (method, params) => {
    calls.push({ method, params })
    return { data: { items, truncated: true } }
  })

  assert.deepEqual(await api.listWorkflowTaskEvents(42, { limit: 25 }), {
    items,
    truncated: true,
  })
  assert.deepEqual(calls, [
    { method: 'list_task_events', params: { task_id: 42, limit: 25 } },
  ])
  await assert.rejects(
    api.listWorkflowTaskEvents(42, { limit: 101 }),
    /任务轨迹参数无效/u
  )

  const malformedApi = await loadWorkflowApi(t, async () => ({
    data: { items },
  }))
  await assert.rejects(
    malformedApi.listWorkflowTaskEvents(42),
    /本任务处理记录返回格式无效/u
  )
})

test('workflowApi: source process reads stay bound to the task source', async (t) => {
  const task = {
    id: 42,
    source_type: 'purchase_order',
    source_id: 71,
    source_no: 'PO-071',
  }
  const sourceProcess = {
    source: { type: task.source_type, id: task.source_id, no: task.source_no },
    material_review: {
      status: 'APPROVED',
      submitted_at: 1_800_000_000,
      boss_reviewed_at: 1_800_000_001,
      finance_reviewed_at: 1_800_000_002,
    },
  }
  const calls = []
  const api = await loadWorkflowApi(t, async (method, params) => {
    calls.push({ method, params })
    const result = { data: { source_process: sourceProcess } }
    rememberRpcResponse(result, 200, 'source-request', true)
    return result
  })
  assert.equal(await api.getWorkflowTaskSourceProcess(task), sourceProcess)
  assert.deepEqual(calls, [
    {
      method: 'get_task_process_context',
      params: { task_id: 42, scope: 'source' },
    },
  ])
  const reports = []
  t.after(observeRpcContractFailures((error) => reports.push(error.requestId)))
  const { warn } = console
  try {
    console.warn = () => {}
    await assert.rejects(
      api.getWorkflowTaskSourceProcess({ ...task, source_id: 72 }),
      /任务进度暂时无法读取/
    )
    assert.deepEqual(reports, ['source-request'])
  } finally {
    console.warn = warn
  }
})

test('workflowApi: flow scope validates the originating task and bounded cursor', async (t) => {
  const calls = []
  const task = {
    id: 43,
    task_name: '老板用料审核',
    task_group: 'engineering_material_boss_review',
    owner_role_key: 'boss',
  }
  const items = [{ id: 7, task_id: 43, event_type: 'status_changed', task }]
  const api = await loadWorkflowApi(t, async (method, params, options) => {
    calls.push({ method, params, signal: options?.signal })
    return { data: { items, truncated: false } }
  })
  const controller = new AbortController()
  assert.deepEqual(
    await api.listWorkflowTaskEvents(42, {
      scope: 'flow',
      beforeEventId: 8,
      signal: controller.signal,
    }),
    { items, truncated: false }
  )
  assert.deepEqual(calls[0].params, {
    task_id: 42,
    limit: 100,
    scope: 'flow',
    before_event_id: 8,
  })
  assert.equal(calls[0].signal === controller.signal, true)
  await assert.rejects(
    api.listWorkflowTaskEvents(42, { scope: 'order' }),
    /任务轨迹参数无效/u
  )
  for (const taskContext of [
    undefined,
    { ...task, id: 44 },
    { ...task, task_name: '' },
  ]) {
    const invalid = await loadWorkflowApi(t, async () => ({
      data: { items: [{ ...items[0], task: taskContext }], truncated: false },
    }))
    await assert.rejects(
      invalid.listWorkflowTaskEvents(42, { scope: 'flow' }),
      /流程处理记录返回格式无效/u
    )
  }
})

test('task progress accepts recorded or missing completion times and rejects malformed ones', async (t) => {
  const item = {
    id: 7,
    task_name: '核对入库',
    task_status_key: 'done',
    owner_role_key: 'warehouse',
  }
  const api = await loadWorkflowApi(t, async () => ({
    data: { truncated: false, items: [{ ...item }] },
  }))
  for (const time of [1795843740, null]) {
    item.completed_at = time
    const result = await api.getWorkflowTaskHandlingChain(7)
    assert.equal(result.items[0].completed_at, time)
  }
  for (const time of ['1795843740', 1.5]) {
    item.completed_at = time
    await assert.rejects(
      api.getWorkflowTaskHandlingChain(7),
      /任务链返回格式无效/u
    )
  }
})

test('task handling chain defaults to task scope and keeps order scope explicit', async (t) => {
  const calls = []
  const api = await loadWorkflowApi(t, async (method, params, options) => {
    calls.push({ method, params, options })
    return {
      data: {
        ...(params.view === 'order' ? workflowOrderScopeFixture() : {}),
        truncated: false,
        items: [
          {
            id: 41,
            task_name: '返工复检',
            task_status_key: 'blocked',
            owner_role_key: 'quality',
          },
        ],
      },
    }
  })
  const controller = new AbortController()
  await api.getWorkflowTaskHandlingChain(41, { signal: controller.signal })
  assert.deepEqual(calls[0].params, { task_id: 41, view: 'task' })
  assert.equal(calls[0].options.signal, controller.signal)
  await api.getWorkflowTaskHandlingChain(41, { view: 'order' })
  assert.deepEqual(calls[1].params, { task_id: 41, view: 'order' })
  for (const view of ['', 'all', null, true]) {
    await assert.rejects(
      api.getWorkflowTaskHandlingChain(41, { view }),
      /范围无效/u
    )
  }
  const selected = await api.getWorkflowTaskHandlingChain(41, {
    view: 'order',
    sourceKey: 'orders:1',
    offset: 100,
  })
  assert.equal(selected.source_key, 'orders:1')
  assert.deepEqual(calls[2].params, {
    task_id: 41,
    view: 'order',
    offset: 100,
    source_key: 'orders:1',
  })
  await assert.rejects(
    api.getWorkflowTaskHandlingChain(41, { sourceKey: 'orders:1' }),
    /来源范围无效/u
  )
  assert.equal(calls.length, 3)
})

test('workflowApi: older event cursors are bounded, ordered and never sent as request options', async (t) => {
  const calls = []
  const controller = new AbortController()
  const api = await loadWorkflowApi(t, async (method, params, options) => {
    calls.push({ method, params, options })
    return { data: { items: [{ id: 9 }, { id: 8 }], truncated: false } }
  })
  await api.listWorkflowTaskEvents(42, {
    limit: 2,
    beforeEventId: 10,
    signal: controller.signal,
  })
  assert.deepEqual(calls[0].params, {
    task_id: 42,
    limit: 2,
    before_event_id: 10,
  })
  assert.equal(calls[0].options.signal, controller.signal)
  for (const beforeEventId of [-1, 1.5, 'invalid']) {
    await assert.rejects(
      api.listWorkflowTaskEvents(42, { beforeEventId }),
      /任务轨迹参数无效/u
    )
  }
  for (const items of [
    [{ id: 10 }],
    [{ id: 9 }, { id: 9 }],
    [{ id: 8 }, { id: 9 }],
    [{ id: 0 }],
  ]) {
    const malformed = await loadWorkflowApi(t, async () => ({
      data: { items, truncated: false },
    }))
    await assert.rejects(
      malformed.listWorkflowTaskEvents(42, { beforeEventId: 10 }),
      /返回格式无效/u
    )
  }
})
