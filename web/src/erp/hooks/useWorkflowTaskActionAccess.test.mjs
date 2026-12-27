import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkflowHookHarness } from '../../../scripts/test/workflowHookHarness.mjs'
import {
  getRequestScopeCancellation,
  RequestScopeOwner,
  RequestScopeCancellationCause,
} from '../../common/utils/requestScopeCancellation.mjs'
import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'

test('useWorkflowTaskActionAccess: effective customer projection changes the request identity', () => {
  const baseProfile = {
    id: 7,
    is_super_admin: false,
    roles: [{ role_key: 'warehouse' }],
    permissions: ['workflow.task.read', 'workflow.task.complete'],
    effective_session: {
      customer: { key: 'yoyoosun' },
      config_revision: 'revision-1',
      config_hash: 'hash-1',
      actions: ['workflow.task.read', 'workflow.task.complete'],
    },
  }
  const baseKey = adminAccessRequestIdentity(baseProfile)
  for (const effectiveSession of [
    { ...baseProfile.effective_session, actions: ['workflow.task.read'] },
    { ...baseProfile.effective_session, config_revision: 'revision-2' },
    { ...baseProfile.effective_session, config_hash: 'hash-2' },
    {
      ...baseProfile.effective_session,
      customer: { key: 'another-customer' },
    },
  ]) {
    assert.notEqual(
      adminAccessRequestIdentity({
        ...baseProfile,
        effective_session: effectiveSession,
      }),
      baseKey
    )
  }
  assert.equal(
    adminAccessRequestIdentity({
      ...baseProfile,
      roles: [...baseProfile.roles].reverse(),
      permissions: [...baseProfile.permissions].reverse(),
      effective_session: {
        ...baseProfile.effective_session,
        actions: [...baseProfile.effective_session.actions].reverse(),
      },
    }),
    baseKey
  )
})

const task = { id: 42, version: 3 }
const profile = {
  id: 7,
  effective_session: {
    config_revision: 'a',
    actions: ['workflow.task.complete'],
  },
}
const projection = {
  actions: [{ action_key: 'complete', allowed: true }],
  source_access: { applicable: true, resolved: true, allowed: true },
}

async function mount(t, options) {
  const ui = await createWorkflowHookHarness(t, options)
  const { default: useAccess } =
    await import('./useWorkflowTaskActionAccess.js')
  const render = (props = {}) =>
    ui.render(useAccess, { task, adminProfile: profile, ...props })
  await render()
  return { ui, render }
}

test('任务版本和操作范围变化时重查权限，只向服务端传任务编号', async (t) => {
  const { ui, render } = await mount(t)
  assert.equal((await ui.respond(0, projection)).canRun('complete'), true)
  await render()
  assert.equal(ui.calls.length, 1)
  const next = { ...task, version: 4 }
  const pending = await render({ task: next })
  assert.equal(pending.loading, true)
  assert.equal(pending.canRun('complete'), false)
  await render({ task: next, actionModes: ['block'] })
  assert.equal(ui.calls.length, 3)
  for (const call of ui.calls) {
    assert.equal(call.method, 'explain_action_access')
    assert.deepEqual(call.params, { task_id: 42 })
  }
  await render({ enabled: false })
  assert.equal(ui.calls[2].signal.aborted, true)
  assert.equal(ui.calls[1].cancelled, true)
  assert.equal(ui.calls[2].cancelled, true)
  assert.equal(ui.current.failed, false)
  assert.equal(ui.current.loading, false)
})

test('会话修订后取消旧权限请求，旧响应无法开放操作', async (t) => {
  const { ui, render } = await mount(t, { allowLateResponse: true })
  await render({
    adminProfile: {
      ...profile,
      effective_session: { ...profile.effective_session, config_revision: 'b' },
    },
  })
  assert.equal(ui.calls.length, 2)
  assert.equal(ui.calls[0].signal.aborted, true)
  assert.deepEqual(getRequestScopeCancellation(ui.calls[0].signal.reason), {
    owner: RequestScopeOwner.WORKFLOW_ACTION_ACCESS,
    cause: RequestScopeCancellationCause.DISPOSED,
    generation: 1,
  })
  const pending = await ui.respond(0, projection)
  assert.equal(pending.loading, true)
  assert.equal(pending.canHandle, false)
  const view = await ui.respond(1, {
    ...projection,
    actions: [{ action_key: 'complete', allowed: false }],
  })
  assert.equal(view.loading, false)
  assert.equal(view.source, 'backend')
  assert.equal(view.canRun('complete'), false)
})

test('权限查询失败时保持只读，显式重试后只开放获准动作', async (t) => {
  const { ui } = await mount(t)
  const failed = await ui.fail(0, new Error('offline'))
  assert.equal(failed.failed, true)
  assert.equal(failed.canHandle, false)
  await ui.act(() => failed.retry())
  assert.deepEqual(
    ui.calls.map((c) => c.params),
    [{ task_id: 42 }, { task_id: 42 }]
  )
  const view = await ui.respond(1, projection)
  assert.equal(view.failed, false)
  assert.deepEqual(view.allowedModes, ['complete'])
})
