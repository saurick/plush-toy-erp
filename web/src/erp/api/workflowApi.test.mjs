import assert from 'node:assert/strict'

import { fileURLToPath } from 'node:url'
import test, { after } from 'node:test'
import { workflowOrderScopeFixture } from '../../../scripts/test/workflowOrderScopeFixture.mjs'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

import { createTaskMutationAttemptStore } from '../utils/workflowTaskMutation.mjs'
import { JsonRpc } from '../../common/utils/jsonRpc.js'
import * as workflowApi from './workflowApi.mjs'

function read(relativePath) {
  return readFileSync(
    fileURLToPath(new URL(relativePath, import.meta.url)),
    'utf8'
  )
}

const originalRpcCall = JsonRpc.prototype.call

after(() => {
  JsonRpc.prototype.call = originalRpcCall
})

async function loadWorkflowApi(call) {
  JsonRpc.prototype.call = call
  return workflowApi
}

function validTask(overrides = {}) {
  return {
    id: 42,
    version: 8,
    task_status_key: 'done',
    urge_count: 1,
    last_urged_at: 1_720_000_000,
    last_urged_by: 7,
    last_urged_by_role_key: 'pmc',
    escalated_at: null,
    escalate_target_role_key: null,
    assignee_id: 8,
    ...overrides,
  }
}

test('workflowApi: shared links preserve task identity, paging and cancellation without claiming an action', async () => {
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
  const api = await loadWorkflowApi(async (method, params, options) => {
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

test('workflowApi: incomplete or contradictory shared task access fails closed', async () => {
  const task = {
    id: 42,
    task_name: '工程资料',
    owner_role_key: 'engineering',
    task_status_key: 'ready',
    can_handle: true,
  }
  let data
  const api = await loadWorkflowApi(async () => ({ data }))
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

test('workflowApi: calendar reads preserve scope, cancellation and complete date counts', async () => {
  const { signal } = new AbortController()
  let incomplete = false
  const api = await loadWorkflowApi(async (method, params, options) => {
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

test('workflowApi: tracking reads preserve cancellation and reject mismatched receipts', async () => {
  const { signal } = new AbortController()
  let wrongID = false
  const api = await loadWorkflowApi(async (method, params, options) => {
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

test('workflowApi: 单据发起使用受控接口并校验来源和完整回执', async () => {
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
  const api = await loadWorkflowApi(async (method, sent) => {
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

test('workflowApi: 单任务读取按准确身份校验，并保留取消信号', async () => {
  const controller = new AbortController()
  const api = await loadWorkflowApi(async (method, params, options) => {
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
  const wrong = await loadWorkflowApi(async () => ({
    data: { task: validTask({ id: 43 }) },
  }))
  await assert.rejects(wrong.getWorkflowTask(42), /任务详情暂不可用/u)
})

function roleTaskCounts({
  ready = 0,
  blocked = 0,
  done = 0,
  rejected = 0,
  withdrawn = 0,
  approval = 0,
  risk = 0,
  overdue = 0,
} = {}) {
  const todo = ready + blocked
  const history = done + rejected + withdrawn
  return {
    approval,
    blocked,
    done,
    history,
    overdue,
    ready,
    rejected,
    risk,
    todo,
    total: todo + history,
    withdrawn,
  }
}

test('workflowApi: 已办处理结果与日期完整传递，非法或跨视图条件不发请求', async () => {
  const calls = []
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push(params)
    return {
      data: {
        items: [validTask()],
        has_more: false,
        next_cursor: '',
        server_time: 1_800_000_000,
        counts: roleTaskCounts({ done: 1 }),
        status_counts: { done: 1 },
        risk_scope: 'role',
      },
    }
  })
  const query = {
    view_key: 'history',
    role_key: 'sales',
    limit: 50,
    sort_key: 'completed',
    status_key: 'done',
    period: 'custom',
    date_from: '2026-10-01',
    date_to: '2026-10-12',
  }
  await api.listWorkflowRoleTasks(query)
  assert.deepEqual(calls, [query])
  for (const invalid of [
    { ...query, status_key: 'ready' },
    { ...query, sort_key: 'newest' },
    { ...query, period: '7d' },
    { ...query, date_to: '2026-09-30' },
    { ...query, date_from: '2026-02-30' },
    { ...query, period: null },
    { view_key: 'todo', role_key: 'sales', limit: 50, period: 'today' },
  ]) {
    await assert.rejects(api.listWorkflowRoleTasks(invalid), /任务查询条件有误/)
  }
  assert.equal(calls.length, 1)
})

test('workflowApi: 截止和来源筛选通过真实 API 包装传递，非法条件不发请求', async () => {
  const calls = []
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return {
      data: {
        items: [validTask({ task_status_key: 'ready' })],
        has_more: false,
        next_cursor: '',
        server_time: 1_800_000_000,
        ...(method === 'list_role_tasks'
          ? {
              counts: roleTaskCounts({ ready: 1 }),
              status_counts: { ready: 1 },
              risk_scope: 'role',
            }
          : {}),
      },
    }
  })
  const query = {
    view_key: 'todo',
    role_key: 'sales',
    limit: 50,
    due: 'noDue',
    source_type: 'sales_order',
  }
  for (const read of [
    api.listWorkflowRoleTasks,
    api.listWorkflowWorkbenchRoleTasks,
  ]) {
    await read(query)
    for (const patch of [
      { due: 'unknown' },
      { due: null },
      { source_type: '' },
      { source_type: ' padded ' },
      { source_type: '源'.repeat(65) },
      { source_type: 1 },
    ]) {
      await assert.rejects(read({ ...query, ...patch }), /任务查询条件有误/)
    }
  }
  assert.deepEqual(
    calls.map(({ params }) => params),
    [query, query]
  )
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

test('workflowApi: reads and validates task-scoped process context', async () => {
  const calls = []
  const processContext = validProcessContext()
  const api = await loadWorkflowApi(async (method, params) => {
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

test('workflowApi: reports sanitized process-context contract failures without weakening validation', async () => {
  const diagnostics = []
  const originalWarn = console.warn
  console.warn = (...args) => diagnostics.push(args)
  try {
    const api = await loadWorkflowApi(async () => ({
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

test('workflowApi: task events require an explicit bounded projection', async () => {
  const calls = []
  const items = [{ id: 7, event_type: 'status_changed' }]
  const api = await loadWorkflowApi(async (method, params) => {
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

  const malformedApi = await loadWorkflowApi(async () => ({
    data: { items },
  }))
  await assert.rejects(
    malformedApi.listWorkflowTaskEvents(42),
    /本任务处理记录返回格式无效/u
  )
})

test('workflowApi: source process reads stay bound to the task source', async () => {
  const task = { id: 42, source_type: 'purchase_order', source_id: 71, source_no: 'PO-071' }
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
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return { data: { source_process: sourceProcess } }
  })
  assert.equal(await api.getWorkflowTaskSourceProcess(task), sourceProcess)
  assert.deepEqual(calls, [{ method: 'get_task_process_context', params: { task_id: 42, scope: 'source' } }])
  const { warn } = console
  try {
    console.warn = () => {}
    await assert.rejects(api.getWorkflowTaskSourceProcess({ ...task, source_id: 72 }), /任务进度暂时无法读取/)
  } finally {
    console.warn = warn
  }
})

test('workflowApi: flow scope validates the originating task and bounded cursor', async () => {
  const calls = []
  const task = {
    id: 43,
    task_name: '老板用料审核',
    task_group: 'engineering_material_boss_review',
    owner_role_key: 'boss',
  }
  const items = [{ id: 7, task_id: 43, event_type: 'status_changed', task }]
  const api = await loadWorkflowApi(async (method, params, options) => {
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
    const invalid = await loadWorkflowApi(async () => ({
      data: { items: [{ ...items[0], task: taskContext }], truncated: false },
    }))
    await assert.rejects(
      invalid.listWorkflowTaskEvents(42, { scope: 'flow' }),
      /流程处理记录返回格式无效/u
    )
  }
})

const mutationCases = [
  {
    exportName: 'completeWorkflowTaskAction',
    method: 'complete_task_action',
    params: {
      task_id: 42,
      expected_version: 7,
      idempotency_key: 'workflow-complete-42',
      action_key: 'complete',
    },
  },
  {
    exportName: 'blockWorkflowTaskAction',
    method: 'block_task_action',
    params: {
      task_id: 42,
      expected_version: 7,
      idempotency_key: 'workflow-block-42',
      action_key: 'block',
      reason: '等待资料',
    },
  },
  {
    exportName: 'rejectWorkflowTaskAction',
    method: 'reject_task_action',
    params: {
      task_id: 42,
      expected_version: 7,
      idempotency_key: 'workflow-reject-42',
      action_key: 'reject',
      reason: '资料不完整',
    },
  },
  {
    exportName: 'resumeWorkflowTaskAction',
    method: 'resume_task_action',
    params: {
      task_id: 42,
      expected_version: 7,
      idempotency_key: 'workflow-resume-42',
      action_key: 'resume',
      reason: '阻塞事项已处理',
    },
  },
  {
    exportName: 'urgeWorkflowTask',
    method: 'urge_task',
    params: {
      task_id: 42,
      expected_version: 7,
      idempotency_key: 'workflow-urge-42',
      action: 'urge_task',
      reason: '请尽快处理',
      payload: {
        evidence_refs: ['proof-b', 'proof-a'],
        surface_key: 'desktop_task_board',
        entry_path: '/erp/dashboard',
      },
    },
  },
  {
    exportName: 'reassignWorkflowTask',
    method: 'reassign_task',
    params: {
      task_id: 42,
      expected_version: 7,
      idempotency_key: 'workflow-assign-42',
      assignee_id: 8,
      reason: '原处理人请假',
    },
  },
]

test('workflowApi: task board uses the dedicated server projection contract', async () => {
  const calls = []
  const response = {
    snapshot_at: 1_720_000_000,
    total: 478,
    counts: {
      actionable: 144,
      exception: 110,
      due: 143,
      finished: 81,
    },
    lanes: [
      {
        key: 'actionable',
        total: 144,
        limit: 20,
        offset: 20,
        tasks: [],
      },
    ],
    source_types: ['inbound', 'project-orders'],
    owner_role_keys: ['warehouse'],
  }
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return { data: response }
  })
  const params = {
    keyword: '包装',
    status: 'ready',
    owner_role_key: 'warehouse',
    due: 'dueSoon',
    source_type: 'inbound',
    lane_key: 'actionable',
    limit: 20,
    offset: 20,
  }

  assert.equal(await api.getWorkflowTaskBoard(params), response)
  assert.deepEqual(calls, [{ method: 'get_task_board', params }])
})

test('workflowApi: task board rejects malformed successful responses', async () => {
  const api = await loadWorkflowApi(async () => ({
    data: {
      snapshot_at: 1_720_000_000,
      total: 2,
      counts: { actionable: 1, exception: 0, due: 0, finished: 0 },
      lanes: [],
      source_types: [],
      owner_role_keys: [],
    },
  }))

  await assert.rejects(
    api.getWorkflowTaskBoard({ limit: 5, offset: 0 }),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: workbench uses one bounded queue projection and forwards cancellation', async () => {
  const calls = []
  const response = {
    snapshot_at: 1_720_000_000,
    queue_key: 'actionable',
    total: 2,
    limit: 100,
    offset: 0,
    items: [
      validTask({ id: 11, version: 1, task_status_key: 'ready' }),
      validTask({ id: 10, version: 1, task_status_key: 'ready' }),
    ],
    counts: { actionable: 2, approval: 1, risk: 3 },
  }
  const api = await loadWorkflowApi(async (method, params, options) => {
    calls.push({ method, params, options })
    return { data: response }
  })
  const params = {
    queue_key: 'actionable',
    sort: 'time_desc',
    limit: 100,
    offset: 0,
  }
  const controller = new AbortController()

  assert.equal(
    await api.getWorkflowWorkbench(params, { signal: controller.signal }),
    response
  )
  assert.deepEqual(calls, [
    {
      method: 'get_workbench',
      params,
      options: { signal: controller.signal },
    },
  ])
  response.attention_counts = { blocked: 0, overdue: 0 }
  await assert.rejects(api.getWorkflowWorkbench(params), (error) => error.isInvalidResponse === true)
})

test('workflowApi: workbench rejects unsafe queries and malformed successful responses', async () => {
  const calls = []
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return {
      data: {
        snapshot_at: 1_720_000_000,
        queue_key: 'risk',
        total: 2,
        limit: 8,
        offset: 0,
        items: [validTask({ id: 11, version: 1, task_status_key: 'ready' })],
        counts: { actionable: 2, approval: 1, risk: 2 },
        attention_counts: { blocked: 0, overdue: 1 },
      },
    }
  })

  for (const params of [
    {},
    { queue_key: 'unknown', limit: 8, offset: 0 },
    { queue_key: 'risk', sort: 'newest', limit: 8, offset: 0 },
    { queue_key: 'risk', limit: 0, offset: 0 },
    { queue_key: 'risk', limit: 101, offset: 0 },
    { queue_key: 'risk', limit: 8, offset: -1 },
    { queue_key: 'risk', limit: 8, offset: 0, role_key: 'boss' },
    { queue_key: 'risk', limit: 8, offset: 0, keyword: 42 },
    { queue_key: 'risk', limit: 8, offset: 0, keyword: '熊'.repeat(201) },
    { queue_key: 'risk', limit: 8, offset: 0, attention: 'done' },
    { queue_key: 'actionable', limit: 8, offset: 0, keyword: 'SO-DEMO-001' },
    { queue_key: 'approval', limit: 8, offset: 0, attention: 'blocked' },
  ]) {
    await assert.rejects(
      api.getWorkflowWorkbench(params),
      /工作概览查询条件有误/u
    )
  }
  assert.equal(calls.length, 0)

  await assert.rejects(
    api.getWorkflowWorkbench({ queue_key: 'risk', limit: 8, offset: 0 }),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: filtered risk pages validate both attention counts against the queue and selected total', async () => {
  const query = { queue_key: 'risk', limit: 2, offset: 1, keyword: 'SO-DEMO-001', attention: 'blocked' }
  const response = {
    snapshot_at: 1_720_000_000,
    queue_key: 'risk',
    limit: 2,
    offset: 1,
    total: 2,
    items: [validTask({ id: 12, task_status_key: 'blocked' })],
    counts: { actionable: 2, approval: 1, risk: 5 },
    attention_counts: { blocked: 2, overdue: 3 },
  }
  let data = response
  const api = await loadWorkflowApi(async (method, params) => {
    assert.equal(method, 'get_workbench')
    assert.deepEqual(params, query)
    return { data }
  })
  assert.equal(await api.getWorkflowWorkbench({ ...query, keyword: ' SO-DEMO-001 ' }), response)
  for (const attentionCounts of [
    undefined, null, { blocked: 2 }, { blocked: 2, overdue: 3, other: 0 },
    { blocked: 2, overdue: -1 }, { blocked: 2, overdue: 1.5 },
    { blocked: 2, overdue: 6 }, { blocked: 3, overdue: 3 },
  ]) {
    data = { ...response, attention_counts: attentionCounts }
    await assert.rejects(api.getWorkflowWorkbench(query), (error) => error.isInvalidResponse === true)
  }
  data = { ...response, total: 0, offset: 1, items: [], attention_counts: { blocked: 0, overdue: 3 } }
  assert.equal(await api.getWorkflowWorkbench(query), data)
})

test('workflowApi: mobile role task view uses the strict server cursor contract', async () => {
  const calls = []
  const response = {
    items: [
      {
        id: 42,
        version: 3,
        task_name: '关键路径跟进',
        task_status_key: 'ready',
      },
    ],
    next_cursor: 'opaque-page-2',
    has_more: true,
    server_time: 1_720_000_000,
  }
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return { data: response }
  })

  assert.equal(
    await api.listWorkflowRoleTasks({
      view_key: 'risk',
      role_key: 'pmc',
      limit: 50,
      cursor: 'opaque-page-1',
    }),
    response
  )
  assert.deepEqual(calls, [
    {
      method: 'list_role_tasks',
      params: {
        view_key: 'risk',
        role_key: 'pmc',
        limit: 50,
        cursor: 'opaque-page-1',
      },
    },
  ])
})

test('workflowApi: 排序状态传递给服务端并拒绝状态不匹配的响应', async () => {
  let sent
  let status = 'blocked'
  const api = await loadWorkflowApi(async (_method, params) => {
    sent = params
    return {
      data: {
        items: [validTask({ task_status_key: status })],
        has_more: false,
        next_cursor: '',
        server_time: 1_788_840_000,
        counts: roleTaskCounts({ blocked: 1 }),
        status_counts: { blocked: 1, ready: 3 },
        risk_scope: 'role',
      },
    }
  })
  const query = {
    role_key: 'boss',
    view_key: 'todo',
    limit: 50,
    sort_key: 'due',
    status_key: 'blocked',
  }
  await api.listWorkflowRoleTasks(query)
  assert.deepEqual(sent, query)
  status = 'ready'
  await assert.rejects(
    api.listWorkflowRoleTasks(query),
    /岗位任务暂时无法显示/u
  )
  await assert.rejects(
    api.listWorkflowRoleTasks({ ...query, sort_key: 'updated_at' }),
    /任务查询条件有误/u
  )
})

test('workflowApi: approval role view accepts only registered active approval tasks', async () => {
  const approvalTask = {
    id: 43,
    version: 1,
    task_name: '付款审批',
    task_status_key: 'ready',
    required_capability_key: 'finance.payment.approve',
  }
  const api = await loadWorkflowApi(async () => ({
    data: {
      items: [approvalTask],
      next_cursor: '',
      has_more: false,
      server_time: 1_720_000_000,
      counts: roleTaskCounts({ ready: 8, approval: 1, risk: 3, overdue: 2 }),
      status_counts: { ready: 1 },
      risk_scope: 'role',
    },
  }))
  assert.deepEqual(
    await api.listWorkflowRoleTasks({
      view_key: 'approval',
      role_key: 'finance',
      limit: 50,
    }),
    {
      items: [approvalTask],
      next_cursor: '',
      has_more: false,
      server_time: 1_720_000_000,
      counts: roleTaskCounts({ ready: 8, approval: 1, risk: 3, overdue: 2 }),
      status_counts: { ready: 1 },
      risk_scope: 'role',
    }
  )

  const invalidApi = await loadWorkflowApi(async () => ({
    data: {
      items: [
        {
          ...approvalTask,
          required_capability_key: 'workflow.task.complete',
        },
      ],
      next_cursor: '',
      has_more: false,
      server_time: 1_720_000_000,
      counts: roleTaskCounts({ ready: 8, approval: 1, risk: 3, overdue: 2 }),
      status_counts: { ready: 1 },
      risk_scope: 'role',
    },
  }))
  await assert.rejects(
    invalidApi.listWorkflowRoleTasks({
      view_key: 'approval',
      role_key: 'finance',
      limit: 50,
    }),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: initial mobile role page requires exact authoritative counts', async () => {
  let response = {
    items: [{ id: 42, version: 1, task_status_key: 'ready' }],
    next_cursor: 'page-2',
    has_more: true,
    server_time: 1_720_000_000,
    counts: roleTaskCounts({
      ready: 348,
      blocked: 3,
      done: 5,
      rejected: 2,
      approval: 7,
      risk: 93,
      overdue: 61,
    }),
    risk_scope: 'supervised',
    status_counts: { ready: 348, blocked: 3 },
  }
  const api = await loadWorkflowApi(async () => ({ data: response }))
  const params = { view_key: 'todo', role_key: 'sales', limit: 50 }

  assert.equal((await api.listWorkflowRoleTasks(params)).counts.todo, 351)
  for (const counts of [
    undefined,
    { ...roleTaskCounts({ ready: 1 }), history: 1 },
    { ...roleTaskCounts({ ready: 1 }), ready: -1 },
    { ...roleTaskCounts({ ready: 1 }), approval: '0' },
    { ...roleTaskCounts({ ready: 1, risk: 1 }), overdue: 2 },
    { ...roleTaskCounts({ ready: 1 }), loaded: 1 },
  ]) {
    response = {
      items: [],
      next_cursor: '',
      has_more: false,
      server_time: 1_720_000_000,
      ...(counts === undefined ? {} : { counts }),
      risk_scope: 'role',
    }
    await assert.rejects(
      api.listWorkflowRoleTasks(params),
      (error) => error.isInvalidResponse === true
    )
  }

  response = {
    items: [],
    next_cursor: '',
    has_more: false,
    server_time: 1_720_000_000,
    counts: roleTaskCounts({ ready: 1 }),
    risk_scope: 'role',
  }
  await assert.rejects(
    api.listWorkflowRoleTasks({ ...params, cursor: 'page-2' }),
    (error) => error.isInvalidResponse === true
  )
  await assert.rejects(
    api.listWorkflowWorkbenchRoleTasks(params),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: workbench role task view uses its dedicated read method', async () => {
  const calls = []
  const response = {
    items: [],
    next_cursor: '',
    has_more: false,
    server_time: 1_720_000_000,
  }
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return { data: response }
  })

  assert.equal(
    await api.listWorkflowWorkbenchRoleTasks({
      view_key: 'todo',
      role_key: 'sales',
      limit: 100,
    }),
    response
  )
  assert.deepEqual(calls, [
    {
      method: 'list_workbench_role_tasks',
      params: {
        view_key: 'todo',
        role_key: 'sales',
        limit: 100,
      },
    },
  ])
})

test('workflowApi: all workbench role task pages use the dedicated method and keep one snapshot', async () => {
  const calls = []
  const pageSizes = [100, 100, 100, 50]
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    const pageIndex = calls.length - 1
    const size = pageSizes[pageIndex]
    const startID = 350 - pageIndex * 100
    return {
      data: {
        items: Array.from({ length: size }, (_, index) => ({
          id: startID - index,
          version: 1,
          task_status_key: 'ready',
        })),
        next_cursor: pageIndex < 3 ? `opaque-page-${pageIndex + 2}` : '',
        has_more: pageIndex < 3,
        server_time: 1_720_000_000,
      },
    }
  })

  const result = await api.listAllWorkflowWorkbenchRoleTasks({
    view_key: 'todo',
    role_key: 'sales',
    limit: 100,
  })
  assert.equal(result.items.length, 350)
  assert.equal(result.items[0].id, 350)
  assert.equal(result.items.at(-1).id, 1)
  assert.equal(result.has_more, false)
  assert.equal(result.server_time, 1_720_000_000)
  assert.equal(calls.length, 4)
  assert.deepEqual(
    calls.map((call) => call.method),
    Array.from({ length: 4 }, () => 'list_workbench_role_tasks')
  )
  assert.deepEqual(
    calls.map((call) => call.params.cursor || ''),
    ['', 'opaque-page-2', 'opaque-page-3', 'opaque-page-4']
  )
  assert.equal(api.listAllWorkflowRoleTasks, undefined)
})

test('workflowApi: all workbench role task pages fail closed on cursor or snapshot drift', async () => {
  let callCount = 0
  const repeatedCursorApi = await loadWorkflowApi(async () => {
    callCount += 1
    return {
      data: {
        items: [
          {
            id: 10 - callCount,
            version: 1,
            task_status_key: 'ready',
          },
        ],
        next_cursor: 'repeated-cursor',
        has_more: true,
        server_time: 1_720_000_000,
      },
    }
  })
  await assert.rejects(
    repeatedCursorApi.listAllWorkflowWorkbenchRoleTasks({
      view_key: 'todo',
      role_key: 'sales',
      limit: 50,
    }),
    (error) => error.isInvalidResponse === true
  )

  callCount = 0
  const driftedSnapshotApi = await loadWorkflowApi(async () => {
    callCount += 1
    return {
      data: {
        items: [
          {
            id: 20 - callCount,
            version: 1,
            task_status_key: 'ready',
          },
        ],
        next_cursor: callCount === 1 ? 'page-2' : '',
        has_more: callCount === 1,
        server_time: 1_720_000_000 + callCount,
      },
    }
  })
  await assert.rejects(
    driftedSnapshotApi.listAllWorkflowWorkbenchRoleTasks({
      view_key: 'todo',
      role_key: 'sales',
      limit: 50,
    }),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: role task views share strict query validation before RPC', async () => {
  const calls = []
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return { data: {} }
  })

  for (const listRoleTasks of [
    api.listWorkflowRoleTasks,
    api.listWorkflowWorkbenchRoleTasks,
  ]) {
    for (const params of [
      {},
      { view_key: 'all', role_key: 'pmc', limit: 50 },
      { view_key: 'todo', role_key: '', limit: 50 },
      { view_key: 'todo', role_key: 'pmc', limit: 101 },
      { view_key: 'todo', role_key: 'pmc', limit: 50, cursor: '' },
      { view_key: 'todo', role_key: 'pmc', limit: 50, offset: 0 },
    ]) {
      await assert.rejects(listRoleTasks(params), /任务查询条件有误/u)
    }
  }
  assert.equal(calls.length, 0)
})

test('workflowApi: role task views share strict response validation', async () => {
  let response
  const api = await loadWorkflowApi(async () => ({ data: response }))
  const params = { view_key: 'todo', role_key: 'sales', limit: 50 }
  const malformedResponses = [
    null,
    {},
    { items: null, next_cursor: '', has_more: false, server_time: 1 },
    { items: [], next_cursor: 2, has_more: false, server_time: 1 },
    { items: [], next_cursor: '', has_more: 'false', server_time: 1 },
    { items: [], next_cursor: '', has_more: false, server_time: 0 },
    { items: [], next_cursor: '', has_more: true, server_time: 1 },
    {
      items: [],
      next_cursor: 'page-2',
      has_more: true,
      server_time: 1,
    },
    {
      items: [{ id: '42' }],
      next_cursor: '',
      has_more: false,
      server_time: 1,
    },
    {
      items: [{ id: 42 }],
      next_cursor: '',
      has_more: false,
      server_time: 1,
    },
    {
      items: [{ id: 42, version: 0, task_status_key: 'ready' }],
      next_cursor: '',
      has_more: false,
      server_time: 1,
    },
    {
      items: [{ id: 42, version: 1, task_status_key: 'rejected' }],
      next_cursor: '',
      has_more: false,
      server_time: 1,
    },
    {
      items: Array.from({ length: 51 }, (_, index) => ({
        id: index + 1,
        version: 1,
        task_status_key: 'ready',
      })),
      next_cursor: 'page-2',
      has_more: true,
      server_time: 1,
    },
    ...['pending', 'processing', 'cancelled', 'closed'].map(
      (taskStatusKey) => ({
        items: [{ id: 42, version: 1, task_status_key: taskStatusKey }],
        next_cursor: '',
        has_more: false,
        server_time: 1,
      })
    ),
  ]
  for (const listRoleTasks of [
    api.listWorkflowRoleTasks,
    api.listWorkflowWorkbenchRoleTasks,
  ]) {
    for (const malformed of malformedResponses) {
      response = malformed
      await assert.rejects(
        listRoleTasks(params),
        (error) => error.isInvalidResponse === true
      )
    }
  }
})

test('workflowApi: all public task mutations validate params before RPC', async () => {
  const calls = []
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    const statusByMethod = {
      complete_task_action: 'done',
      block_task_action: 'blocked',
      reject_task_action: 'rejected',
      resume_task_action: 'ready',
      urge_task: 'ready',
      reassign_task: 'ready',
    }
    return {
      data: {
        task: validTask({
          task_status_key: statusByMethod[method],
          ...(method === 'reassign_task'
            ? { assignee_id: params.assignee_id }
            : {}),
        }),
      },
    }
  })

  for (const entry of mutationCases) {
    const callCount = calls.length
    await assert.rejects(
      api[entry.exportName]({ ...entry.params, task_id: '42' }),
      /页面已更新/u
    )
    await assert.rejects(
      api[entry.exportName]({ ...entry.params, expected_version: 0 }),
      /页面已更新/u
    )
    await assert.rejects(
      api[entry.exportName]({
        ...entry.params,
        idempotency_key: ' '.repeat(3),
      }),
      /页面已更新/u
    )
    await assert.rejects(
      api[entry.exportName]({ ...entry.params, id: 42 }),
      /页面已更新/u
    )
    assert.equal(calls.length, callCount)

    const task = await api[entry.exportName](entry.params)
    assert.equal(task.id, 42)
    assert.equal(calls.at(-1).method, entry.method)
  }

  const callCount = calls.length
  await assert.rejects(
    api.urgeWorkflowTask({
      ...mutationCases.find((entry) => entry.method === 'urge_task').params,
      payload: { urge_count: 99 },
    }),
    /页面已更新/u
  )
  assert.equal(calls.length, callCount)
})

test('workflowApi: every public task mutation rejects malformed successful responses', async () => {
  let response = { data: { task: null } }
  const api = await loadWorkflowApi(async () => response)

  for (const entry of mutationCases) {
    await assert.rejects(api[entry.exportName](entry.params), (error) => {
      assert.equal(error.isInvalidResponse, true)
      return true
    })
  }

  const statusByMethod = {
    complete_task_action: 'done',
    block_task_action: 'blocked',
    reject_task_action: 'rejected',
    resume_task_action: 'ready',
    urge_task: 'ready',
    reassign_task: 'ready',
  }
  for (const entry of mutationCases) {
    for (const task of [
      validTask({
        id: 43,
        task_status_key: statusByMethod[entry.method],
      }),
      validTask({
        task_status_key:
          entry.method === 'urge_task'
            ? 'done'
            : entry.method === 'reassign_task'
              ? 'done'
              : entry.method === 'resume_task_action'
                ? 'blocked'
                : 'ready',
      }),
    ]) {
      response = { data: { task } }
      await assert.rejects(
        api[entry.exportName](entry.params),
        (error) => error.isInvalidResponse === true
      )
    }
  }

  for (const task of [
    [],
    validTask({ id: '42' }),
    validTask({ id: 0 }),
    validTask({ id: Number.MAX_SAFE_INTEGER + 1 }),
    validTask({ id: 43 }),
    validTask({ version: '8' }),
    validTask({ version: 0 }),
    validTask({ version: Number.MAX_SAFE_INTEGER + 1 }),
    validTask({ task_status_key: 'unknown' }),
    validTask({ task_status_key: ' done ' }),
    validTask({ task_status_key: 'blocked' }),
  ]) {
    response = { data: { task } }
    await assert.rejects(
      api.completeWorkflowTaskAction(mutationCases[0].params),
      (error) => error.isInvalidResponse === true
    )
  }

  response = { data: { task: validTask() } }
  assert.equal(
    (await api.completeWorkflowTaskAction(mutationCases[0].params)).version,
    8
  )

  response = {
    data: { task: validTask({ version: 2, task_status_key: 'ready' }) },
  }
  await assert.rejects(
    api.urgeWorkflowTask({
      ...mutationCases.find((entry) => entry.method === 'urge_task').params,
      expected_version: 999,
    }),
    (error) => error.isInvalidResponse === true
  )

  for (const taskStatusKey of [
    'pending',
    'processing',
    'cancelled',
    'closed',
  ]) {
    response = {
      data: { task: validTask({ version: 2, task_status_key: taskStatusKey }) },
    }
    await assert.rejects(
      api.urgeWorkflowTask(
        mutationCases.find((entry) => entry.method === 'urge_task').params
      ),
      (error) => error.isInvalidResponse === true
    )
  }

  response = {
    data: {
      task: validTask({
        version: 2,
        task_status_key: 'ready',
        urge_count: 0,
      }),
    },
  }
  await assert.rejects(
    api.urgeWorkflowTask(
      mutationCases.find((entry) => entry.method === 'urge_task').params
    ),
    (error) => error.isInvalidResponse === true
  )

  response = {
    data: {
      task: validTask({
        version: 3,
        task_status_key: 'blocked',
        escalated_at: 1_720_000_001,
        escalate_target_role_key: 'boss',
      }),
    },
  }
  assert.equal(
    (
      await api.urgeWorkflowTask({
        ...mutationCases.find((entry) => entry.method === 'urge_task').params,
        expected_version: 2,
        action: 'escalate_to_boss',
      })
    ).version,
    3
  )
  response = { data: { task: validTask({ version: 2 }) } }
  await assert.rejects(
    api.completeWorkflowTaskAction({
      ...mutationCases[0].params,
      expected_version: 999,
    }),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: assignment options expose only the strict task-scoped projection', async () => {
  const calls = []
  let response = {
    data: {
      assignment: {
        task_id: 42,
        task_version: 7,
        task_status_key: 'ready',
        owner_role_key: 'quality',
        owner_role_label: '品质',
        can_reassign: true,
        can_return_to_pool: true,
        reason_code: 'allowed',
        reason: '可以转交',
        current_assignee: {
          admin_id: 7,
          username: 'quality_primary',
          display_name: '主检员',
        },
        candidates: [
          {
            admin_id: 8,
            username: 'quality_backup',
            display_name: '备用质检员',
            role_keys: ['quality'],
            role_label: '品质',
          },
        ],
      },
    },
  }
  const api = await loadWorkflowApi(async (method, params) => {
    calls.push({ method, params })
    return response
  })
  const assignment = await api.getWorkflowTaskAssignmentOptions({
    task_id: 42,
  })
  assert.equal(assignment.candidates[0].username, 'quality_backup')
  assert.equal(assignment.candidates[0].display_name, '备用质检员')
  assert.deepEqual(calls, [
    { method: 'get_task_assignment_options', params: { task_id: 42 } },
  ])

  const callCount = calls.length
  await assert.rejects(
    api.getWorkflowTaskAssignmentOptions({ task_id: 42, limit: 10 }),
    /任务转交参数无效/u
  )
  assert.equal(calls.length, callCount)

  for (const malformed of [
    null,
    { ...response.data.assignment, task_id: 43 },
    { ...response.data.assignment, candidates: [{ admin_id: 8 }] },
    {
      ...response.data.assignment,
      candidates: [
        response.data.assignment.candidates[0],
        response.data.assignment.candidates[0],
      ],
    },
  ]) {
    response = { data: { assignment: malformed } }
    await assert.rejects(
      api.getWorkflowTaskAssignmentOptions({ task_id: 42 }),
      (error) => error.isInvalidResponse === true
    )
  }
})

test('workflowApi: assignment requires an explicit target and verifies returned ownership', async () => {
  let response = {
    data: {
      task: validTask({
        version: 8,
        task_status_key: 'blocked',
        assignee_id: 8,
      }),
    },
  }
  const api = await loadWorkflowApi(async () => response)
  const { params } = mutationCases.find(
    (entry) => entry.method === 'reassign_task'
  )
  assert.equal((await api.reassignWorkflowTask(params)).assignee_id, 8)
  await assert.rejects(
    api.reassignWorkflowTask({ ...params, assignee_id: undefined }),
    /页面已更新/u
  )
  await assert.rejects(
    api.reassignWorkflowTask({ ...params, assignee_id: 0 }),
    /页面已更新/u
  )

  response = {
    data: {
      task: validTask({
        version: 8,
        task_status_key: 'ready',
        assignee_id: 0,
      }),
    },
  }
  assert.equal(
    (
      await api.reassignWorkflowTask({
        ...params,
        assignee_id: null,
      })
    ).assignee_id,
    0
  )
  response = {
    data: {
      task: validTask({
        version: 9,
        task_status_key: 'ready',
        assignee_id: 8,
      }),
    },
  }
  await assert.rejects(
    api.reassignWorkflowTask(params),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: invalid success responses retain one frozen retry key', async () => {
  const requests = []
  const api = await loadWorkflowApi(async (_method, params) => {
    requests.push(params)
    return { data: { task: { id: 42, version: 8 } } }
  })
  const store = createTaskMutationAttemptStore({
    createUUID: () => 'invalid-response',
  })
  const params = {
    task_id: 42,
    expected_version: 7,
    action_key: 'complete',
  }

  await assert.rejects(
    store.run({
      scope: '42:complete',
      operation: 'complete',
      params,
      mutate: api.completeWorkflowTaskAction,
    }),
    (error) => error.isInvalidResponse === true
  )
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[0], requests[1])
  assert.equal(requests[0].idempotency_key, 'wf:42:complete:invalid-response')
  assert.equal(
    store.hasRetainedAttempt({
      scope: '42:complete',
      operation: 'complete',
      params,
    }),
    true
  )
})

test('workflow task callers own a frozen user-intent attempt store', () => {
  for (const path of [
    '../pages/DashboardPage.jsx',
    '../pages/WorkflowBusinessModulePage.jsx',
    '../mobile/hooks/useMobileRoleTaskActions.js',
    '../components/workflow/useSourceOrderWorkflowActions.mjs',
  ]) {
    const source = read(path)
    const runPattern = path.includes('useMobileRoleTaskActions')
      ? /const mutationAttempts = mutationAttemptsRef\.current[\s\S]*?mutationAttempts\.run/u
      : /mutationAttemptsRef\.current\.run/u
    assert.match(
      source,
      /createTaskMutationAttemptStore/u,
      `${path} must create a user-intent attempt store`
    )
    assert.match(
      source,
      runPattern,
      `${path} must route task mutations through the frozen attempt`
    )
    assert.match(
      source,
      /verifyNewWorkflowTaskMutationAttempt/u,
      `${path} must bypass repeated preflight only for an exact retained attempt`
    )
  }
})

test('workflow task request IDs stay cryptographically strong on non-secure HTTP targets', () => {
  const mutationSource = read('../utils/workflowTaskMutation.mjs')
  const secureSource = read('../utils/mutationAttempt.mjs')
  assert.match(mutationSource, /secureMutationUUID/u)
  assert.match(secureSource, /cryptoProvider\?\.randomUUID/u)
  assert.match(secureSource, /cryptoProvider\?\.getRandomValues/u)
  assert.doesNotMatch(secureSource, /Math\.random/u)
})

test('workflow browser and simulated closure fixtures submit idempotency keys', () => {
  const styleScenario = read(
    '../../../scripts/style-l1/dashboardTaskScenarios.mjs'
  )
  const simulatedClosure = read(
    '../../../../scripts/qa/mobile-workflow-simulated-closure.mjs'
  )
  assert.match(styleScenario, /style-l1-dashboard-conflict/u)
  assert.match(simulatedClosure, /mobile-workflow-closure:/u)
})

test('workflow mocks support mobile role reads and the bounded workbench projection', () => {
  for (const path of [
    '../../mocks/jsonRpcMockServer.js',
    '../../../scripts/style-l1/factRpcMocks.mjs',
  ]) {
    const source = read(path)
    assert.match(source, /['"]list_role_tasks['"]/u)
    assert.match(source, /['"]list_workbench_role_tasks['"]/u)
    assert.match(source, /['"]get_workbench['"]/u)
    assert.match(
      source,
      /'workflow\.task\.read'[\s\S]{0,320}\['get_workbench', 'list_workbench_role_tasks'\]\.includes\(method\)[\s\S]{0,240}'erp\.workbench\.read'/u
    )
  }
})

test('workflow mocks enforce the formal task mutation contract', () => {
  for (const path of [
    '../../mocks/jsonRpcMockServer.js',
    '../../../scripts/style-l1/factRpcMocks.mjs',
  ]) {
    const source = read(path)
    assert.match(source, /requireWorkflowTaskMutationParams/u)
    assert.doesNotMatch(source, /params\.task_id\s*\|\|\s*params\.id/u)
    assert.doesNotMatch(source, /params\.action_key\s*\|\|\s*params\.action/u)
    assert.doesNotMatch(source, /params\.action\s*\|\|\s*['"]urge_task/u)
  }
})

test('workflowApi: only validated mutation receipts invalidate menu counts', async () => {
  const previousWindow = globalThis.window
  const target = new EventTarget()
  globalThis.window = target
  let changed = 0
  target.addEventListener('erp-workflow-tasks-changed', () => {
    changed += 1
  })
  try {
    let task = { id: 42, version: 8, task_status_key: 'done' }
    const api = await loadWorkflowApi(async () => ({ data: { task } }))
    const params = {
      task_id: 42,
      expected_version: 7,
      idempotency_key: 'navigation-count-confirmed',
      action_key: 'complete',
    }
    await api.completeWorkflowTaskAction(params)
    assert.equal(changed, 1)
    task = { ...task, version: 7 }
    await assert.rejects(
      () => api.completeWorkflowTaskAction(params),
      /暂时无法确认/
    )
    assert.equal(
      changed,
      1,
      'an unconfirmed receipt cannot change the displayed workload'
    )
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
})

test('task progress accepts recorded or missing completion times and rejects malformed ones', async () => {
  const item = { id: 7, task_name: '核对入库', task_status_key: 'done', owner_role_key: 'warehouse' }
  const api = await loadWorkflowApi(async () => ({ data: { truncated: false, items: [{ ...item }] } }))
  for (const time of [1795843740, null]) {
    item.completed_at = time
    const result = await api.getWorkflowTaskHandlingChain(7)
    assert.equal(result.items[0].completed_at, time)
  }
  for (const time of ['1795843740', 1.5]) {
    item.completed_at = time
    await assert.rejects(api.getWorkflowTaskHandlingChain(7), /任务链返回格式无效/u)
  }
})

test('task handling chain defaults to task scope and keeps order scope explicit', async () => {
  const calls = []
  const api = await loadWorkflowApi(async (method, params, options) => {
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
  const selected = await api.getWorkflowTaskHandlingChain(41, { view: 'order', sourceKey: 'orders:1', offset: 100 })
  assert.equal(selected.source_key, 'orders:1')
  assert.deepEqual(calls[2].params, { task_id: 41, view: 'order', offset: 100, source_key: 'orders:1' })
  await assert.rejects(api.getWorkflowTaskHandlingChain(41, { sourceKey: 'orders:1' }), /来源范围无效/u)
  assert.equal(calls.length, 3)
})

test('workflowApi: older event cursors are bounded, ordered and never sent as request options', async () => {
  const calls = []
  const controller = new AbortController()
  const api = await loadWorkflowApi(async (method, params, options) => {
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
    const malformed = await loadWorkflowApi(async () => ({
      data: { items, truncated: false },
    }))
    await assert.rejects(
      malformed.listWorkflowTaskEvents(42, { beforeEventId: 10 }),
      /返回格式无效/u
    )
  }
})
