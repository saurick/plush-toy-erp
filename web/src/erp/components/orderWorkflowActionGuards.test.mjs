import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkflowHookHarness } from '../../../scripts/test/workflowHookHarness.mjs'

function access(action_key, allowed = true) {
  return {
    actions: [{ action_key, allowed: true }],
    source_access: { applicable: true, resolved: true, allowed },
  }
}

async function mount(t, surfaceKey, onRefresh) {
  const ui = await createWorkflowHookHarness(t)
  const { useSourceOrderWorkflowActions } =
    await import('./workflow/useSourceOrderWorkflowActions.mjs')
  let refreshes = 0
  const actions = await ui.render(useSourceOrderWorkflowActions, {
    surfaceKey,
    loadWorkflowTasks: async () => {
      refreshes++
      await onRefresh?.()
    },
  })
  return { ui, actions, refreshes: () => refreshes }
}

for (const surfaceKey of ['purchase_orders', 'outsourcing_orders']) {
  test(`${surfaceKey} 完成预检中同任务不能阻塞，确认后只提交一次并刷新`, async (t) => {
    const { ui, actions, refreshes } = await mount(t, surfaceKey)
    const task = { id: 42, version: 7 }
    const submit = actions.completeWorkflowTask(task)
    assert.equal(
      await actions.blockWorkflowTask(task, { reason: '等待资料' }),
      false
    )
    assert.deepEqual(
      ui.calls.map((c) => c.method),
      ['explain_action_access']
    )
    assert.deepEqual(ui.calls[0].params, {
      task_id: 42,
      action_key: 'complete',
    })
    await ui.respond(0, access('complete'))
    assert.deepEqual(
      ui.calls.map((c) => c.method),
      ['explain_action_access', 'complete_task_action']
    )
    const { params } = ui.calls[1]
    assert.equal(params.task_id, 42)
    assert.equal(params.expected_version, 7)
    assert.equal(params.payload.surface_key, surfaceKey)
    assert.match(params.idempotency_key, /^wf:42:complete:/u)
    const taskResult = { id: 42, task_status_key: 'done', version: 8 }
    await ui.respond(1, { task: taskResult })
    assert.deepEqual(await submit, taskResult)
    assert.equal(refreshes(), 1)
    assert.equal(ui.calls.length, 2)
  })

  test(`${surfaceKey} 来源不可读时拒绝解除阻塞，恢复权限后携带版本和原因重试`, async (t) => {
    const { ui, actions, refreshes } = await mount(t, surfaceKey)
    const task = { id: 42, task_status_key: 'blocked', version: 7 }
    const reason = '资料已补齐，可以继续处理'
    const denied = actions.resumeWorkflowTask(task, { reason })
    await ui.respond(0, access('resume', false))
    assert.equal(await denied, false)
    assert.equal(refreshes(), 0)
    assert.equal(ui.calls.length, 1)
    const retry = actions.resumeWorkflowTask(task, { reason })
    await ui.respond(1, access('resume'))
    assert.deepEqual(
      ui.calls.map((c) => c.method),
      ['explain_action_access', 'explain_action_access', 'resume_task_action']
    )
    for (const call of ui.calls.slice(0, 2)) {
      assert.deepEqual(call.params, { task_id: 42, action_key: 'resume' })
    }
    const { idempotency_key, ...intent } = ui.calls[2].params
    assert.match(idempotency_key, /^wf:42:resume:/u)
    assert.deepEqual(intent, {
      task_id: 42,
      expected_version: 7,
      action_key: 'resume',
      reason,
      payload: { surface_key: surfaceKey },
    })
    const taskResult = { id: 42, task_status_key: 'ready', version: 8 }
    await ui.respond(2, { task: taskResult })
    assert.deepEqual(await retry, taskResult)
    assert.equal(refreshes(), 1)
  })
}

const assignment = {
  task_id: 42,
  task_version: 7,
  task_status_key: 'ready',
  owner_role_key: 'purchase',
  owner_role_label: '采购',
  reason_code: '',
  reason: '',
  can_reassign: true,
  can_return_to_pool: false,
  candidates: [
    {
      admin_id: 8,
      username: 'next',
      display_name: '采购员',
      role_keys: ['purchase'],
      role_label: '采购',
    },
  ],
}
const task = { id: 42, version: 7 }

for (const surface of ['purchase_orders', 'outsourcing_orders']) {
  test(`${surface} 转交拒绝过期版本、撤权、失效候选和未开放的任务池`, async (t) => {
    const { ui, actions, refreshes } = await mount(t, surface)
    for (const [assignmentTarget, patch] of [
      [8, { task_version: 8 }],
      [8, { can_reassign: false }],
      [9, {}],
      ['pool', {}],
    ]) {
      const i = ui.calls.length
      const result = actions.assignWorkflowTask(task, {
        reason: '岗位交接',
        assignmentTarget,
      })
      assert.equal(ui.calls[i].method, 'get_task_assignment_options')
      assert.deepEqual(ui.calls[i].params, { task_id: 42 })
      await ui.respond(i, { assignment: { ...assignment, ...patch } })
      assert.equal(await result, false)
      assert.equal(ui.calls.length, i + 1)
    }
    assert.equal(refreshes(), 0)
  })

  test(`${surface} 转交成功但列表刷新失败时保留回执且不重复提交`, async (t) => {
    const { ui, actions, refreshes } = await mount(t, surface, async () => {
      throw new Error('offline')
    })
    const { message } = await import('../../common/utils/antdApp.js')
    const warnings = []
    t.mock.method(message, 'warning', (text) => warnings.push(text))
    const submit = actions.assignWorkflowTask(task, {
      reason: ' 岗位交接 ',
      assignmentTarget: 8,
    })
    await ui.respond(0, { assignment })
    assert.deepEqual(
      ui.calls.map((c) => c.method),
      ['get_task_assignment_options', 'reassign_task']
    )
    const { idempotency_key, ...intent } = ui.calls[1].params
    assert.match(idempotency_key, /^wf:42:assign:/u)
    assert.deepEqual(intent, {
      task_id: 42,
      expected_version: 7,
      assignee_id: 8,
      reason: '岗位交接',
    })
    const updated = {
      id: 42,
      version: 8,
      task_status_key: 'ready',
      assignee_id: 8,
    }
    await ui.respond(1, { task: updated })
    assert.deepEqual(await submit, updated)
    assert.equal(refreshes(), 1)
    assert.equal(ui.calls.length, 2)
    assert.deepEqual(warnings, ['转交已成功但列表刷新失败，请手动刷新'])
  })

  for (const [action, invoke, method, status] of [
    ['block', 'blockWorkflowTask', 'block_task_action', 'blocked'],
    ['reject', 'rejectWorkflowTask', 'reject_task_action', 'rejected'],
    ['urge', 'urgeSourceWorkflowTask', 'urge_task', 'ready'],
  ]) {
    test(`${surface} ${action} 核对权限后按同一版本办理且仅刷新一次`, async (t) => {
      const { ui, actions, refreshes } = await mount(t, surface)
      const reason = '请补齐资料'
      const submit = actions[invoke](task, { reason })
      assert.deepEqual(ui.calls[0].params, { task_id: 42, action_key: action })
      await ui.respond(0, access(action))
      const { idempotency_key, ...params } = ui.calls[1].params
      assert.ok(idempotency_key.startsWith(`wf:42:${action}:`))
      assert.deepEqual(params, {
        task_id: 42,
        expected_version: 7,
        reason,
        payload: { surface_key: surface },
        ...(action === 'urge'
          ? { action: 'urge_task' }
          : { action_key: action }),
      })
      const updated = {
        id: 42,
        version: 8,
        task_status_key: status,
        ...(action === 'urge'
          ? {
              urge_count: 1,
              last_urged_at: 1700000000,
              last_urged_by: 7,
              last_urged_by_role_key: 'purchase',
            }
          : {}),
      }
      await ui.respond(1, { task: updated })
      assert.deepEqual(await submit, updated)
      assert.deepEqual(
        ui.calls.map((c) => c.method),
        ['explain_action_access', method]
      )
      assert.equal(refreshes(), 1)
    })
  }
}
