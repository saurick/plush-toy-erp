import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkflowHookHarness } from '../../../scripts/test/workflowHookHarness.mjs'

const task = { id: 42, version: 3 }
const assignment = {
  task_id: 42,
  task_version: 3,
  task_status_key: 'ready',
  owner_role_key: 'pmc',
  owner_role_label: '计划',
  reason_code: '',
  reason: '',
  can_reassign: true,
  can_return_to_pool: false,
  candidates: [
    {
      admin_id: 8,
      username: 'next',
      display_name: '计划员',
      role_keys: ['pmc'],
      role_label: '计划',
    },
  ],
}

async function mount(t, options) {
  const ui = await createWorkflowHookHarness(t, options)
  const { default: useAccess } =
    await import('./useWorkflowTaskAssignmentAccess.js')
  const render = (version, config_revision) =>
    ui.render(useAccess, {
      task: { ...task, version },
      adminProfile: { id: 7, effective_session: { config_revision } },
    })
  await render(3, 'a')
  return { ui, render }
}

test('切换会话或任务版本后清空转交候选，过期权限响应不能恢复候选', async (t) => {
  const { ui, render } = await mount(t, { allowLateResponse: true })
  const initial = await ui.respond(0, { assignment })
  assert.equal(initial.can_reassign, true)
  assert.equal(initial.candidates[0].admin_id, 8)
  assert.deepEqual((await render(3, 'b')).candidates, [])
  await render(4, 'b')
  assert.equal(ui.calls[1].signal.aborted, true)
  assert.equal(ui.calls.length, 3)
  for (const call of ui.calls) {
    assert.equal(call.method, 'get_task_assignment_options')
    assert.deepEqual(call.params, { task_id: 42 })
  }
  await ui.respond(1, { assignment })
  assert.equal(ui.current.loading, true)
  assert.equal(ui.current.can_reassign, false)
  await ui.unmount()
  assert.equal(ui.calls[2].signal.aborted, true)
})

test('转交版本漂移时提示刷新，重试只接受当前任务及版本', async (t) => {
  const { ui } = await mount(t)
  assert.equal(ui.current.loading, true)
  const view = await ui.respond(0, {
    assignment: { ...assignment, task_version: 4 },
  })
  assert.equal(view.loading, false)
  assert.equal(view.failed, false)
  assert.equal(view.stale, true)
  assert.equal(view.can_reassign, false)
  assert.match(view.reason, /任务信息已更新/u)
  await ui.act(() => view.retry())
  await ui.respond(1, { assignment: { ...assignment, task_id: 99 } })
  assert.equal(ui.current.failed, true)
  assert.deepEqual(ui.current.candidates, [])
  await ui.act(() => ui.current.retry())
  assert.equal((await ui.respond(2, { assignment })).can_reassign, true)
})

test('转交请求中止不显示故障，网络失败后重试可恢复候选', async (t) => {
  const { ui } = await mount(t)
  const aborted = await ui.fail(0, new DOMException('cancelled', 'AbortError'))
  assert.equal(ui.calls[0].signal.aborted, false)
  assert.equal(aborted.failed, false)
  assert.equal(aborted.can_reassign, false)
  assert.deepEqual(aborted.candidates, [])
  await ui.act(() => aborted.retry())
  const failed = await ui.fail(1, new Error('offline'))
  assert.equal(failed.failed, true)
  assert.equal(failed.can_reassign, false)
  await ui.act(() => failed.retry())
  const recovered = await ui.respond(2, { assignment })
  assert.equal(recovered.failed, false)
  assert.equal(recovered.candidates[0].admin_id, 8)
})

test('转交查询切换版本自动中止，后继查询可正常完成', async (t) => {
  const { ui, render } = await mount(t)
  await render(4, 'a')
  assert.equal(ui.calls[0].cancelled, true)
  assert.equal(ui.current.failed, false)
  assert.equal(ui.current.loading, true)
  const view = await ui.respond(1, {
    assignment: { ...assignment, task_version: 4 },
  })
  assert.equal(view.can_reassign, true)
  assert.equal(view.failed, false)
})
