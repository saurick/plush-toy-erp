import assert from 'node:assert/strict'
import test from 'node:test'

import { createTaskMutationAttemptStore } from '../utils/workflowTaskMutation.mjs'
import {
  loadWorkflowApi,
  validTask,
} from '../../../scripts/test/workflowApiFixture.mjs'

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

test('workflowApi: all public task mutations validate params before RPC', async (t) => {
  const calls = []
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: every public task mutation rejects malformed successful responses', async (t) => {
  let response = { data: { task: null } }
  const api = await loadWorkflowApi(t, async () => response)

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

test('workflowApi: assignment options expose only the strict task-scoped projection', async (t) => {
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
  const api = await loadWorkflowApi(t, async (method, params) => {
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

test('workflowApi: assignment requires an explicit target and verifies returned ownership', async (t) => {
  let response = {
    data: {
      task: validTask({
        version: 8,
        task_status_key: 'blocked',
        assignee_id: 8,
      }),
    },
  }
  const api = await loadWorkflowApi(t, async () => response)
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

test('workflowApi: invalid success responses retain one frozen retry key', async (t) => {
  const requests = []
  const api = await loadWorkflowApi(t, async (_method, params) => {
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

test('workflowApi: only validated mutation receipts invalidate menu counts', async (t) => {
  const previousWindow = globalThis.window
  const target = new EventTarget()
  globalThis.window = target
  let changed = 0
  target.addEventListener('erp-workflow-tasks-changed', () => {
    changed += 1
  })
  try {
    let task = { id: 42, version: 8, task_status_key: 'done' }
    const api = await loadWorkflowApi(t, async () => ({ data: { task } }))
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
