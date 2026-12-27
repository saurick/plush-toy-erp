import assert from 'node:assert/strict'
import test from 'node:test'

import {
  loadWorkflowApi,
  validTask,
} from '../../../scripts/test/workflowApiFixture.mjs'

test('workflowApi: task board uses the dedicated server projection contract', async (t) => {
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
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: task board rejects malformed successful responses', async (t) => {
  const api = await loadWorkflowApi(t, async () => ({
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

test('workflowApi: workbench uses one bounded queue projection and forwards cancellation', async (t) => {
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
  const api = await loadWorkflowApi(t, async (method, params, options) => {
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
  await assert.rejects(
    api.getWorkflowWorkbench(params),
    (error) => error.isInvalidResponse === true
  )
})

test('workflowApi: workbench rejects unsafe queries and malformed successful responses', async (t) => {
  const calls = []
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: filtered risk pages validate both attention counts against the queue and selected total', async (t) => {
  const query = {
    queue_key: 'risk',
    limit: 2,
    offset: 1,
    keyword: 'SO-DEMO-001',
    attention: 'blocked',
  }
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
  const api = await loadWorkflowApi(t, async (method, params) => {
    assert.equal(method, 'get_workbench')
    assert.deepEqual(params, query)
    return { data }
  })
  assert.equal(
    await api.getWorkflowWorkbench({ ...query, keyword: ' SO-DEMO-001 ' }),
    response
  )
  for (const attentionCounts of [
    undefined,
    null,
    { blocked: 2 },
    { blocked: 2, overdue: 3, other: 0 },
    { blocked: 2, overdue: -1 },
    { blocked: 2, overdue: 1.5 },
    { blocked: 2, overdue: 6 },
    { blocked: 3, overdue: 3 },
  ]) {
    data = { ...response, attention_counts: attentionCounts }
    await assert.rejects(
      api.getWorkflowWorkbench(query),
      (error) => error.isInvalidResponse === true
    )
  }
  data = {
    ...response,
    total: 0,
    offset: 1,
    items: [],
    attention_counts: { blocked: 0, overdue: 3 },
  }
  assert.equal(await api.getWorkflowWorkbench(query), data)
})
