import assert from 'node:assert/strict'
import test from 'node:test'

import {
  loadWorkflowApi,
  validTask,
  roleTaskCounts,
} from '../../../scripts/test/workflowApiFixture.mjs'

test('workflowApi: 已办处理结果与日期完整传递，非法或跨视图条件不发请求', async (t) => {
  const calls = []
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: 截止和来源筛选通过真实 API 包装传递，非法条件不发请求', async (t) => {
  const calls = []
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: mobile role task view uses the strict server cursor contract', async (t) => {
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
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: 排序状态传递给服务端并拒绝状态不匹配的响应', async (t) => {
  let sent
  let status = 'blocked'
  const api = await loadWorkflowApi(t, async (_method, params) => {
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

test('workflowApi: approval role view accepts only registered active approval tasks', async (t) => {
  const approvalTask = {
    id: 43,
    version: 1,
    task_name: '付款审批',
    task_status_key: 'ready',
    required_capability_key: 'finance.payment.approve',
  }
  const api = await loadWorkflowApi(t, async () => ({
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

  const invalidApi = await loadWorkflowApi(t, async () => ({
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

test('workflowApi: initial mobile role page requires exact authoritative counts', async (t) => {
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
  const api = await loadWorkflowApi(t, async () => ({ data: response }))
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

test('workflowApi: workbench role task view uses its dedicated read method', async (t) => {
  const calls = []
  const response = {
    items: [],
    next_cursor: '',
    has_more: false,
    server_time: 1_720_000_000,
  }
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: all workbench role task pages use the dedicated method and keep one snapshot', async (t) => {
  const calls = []
  const pageSizes = [100, 100, 100, 50]
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: all workbench role task pages fail closed on cursor or snapshot drift', async (t) => {
  let callCount = 0
  const repeatedCursorApi = await loadWorkflowApi(t, async () => {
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
  const driftedSnapshotApi = await loadWorkflowApi(t, async () => {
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

test('workflowApi: role task views share strict query validation before RPC', async (t) => {
  const calls = []
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: role task views share strict response validation', async (t) => {
  let response
  const api = await loadWorkflowApi(t, async () => ({ data: response }))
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
