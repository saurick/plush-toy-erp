import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkflowHookHarness } from '../../../../scripts/test/workflowHookHarness.mjs'
import { RpcErrorCode } from '../../../common/consts/errorCodes.js'

const profile = {
  id: 1,
  effective_session: {
    customer: { key: 'demo' },
    source: 'active_customer_config_revision',
    config_revision: 'a',
  },
}
const scope = { adminProfile: profile, roleKey: 'pmc', canReadTasks: true }

function firstPage(todo = 124, risk = 7, overdue = 3) {
  return {
    items: todo ? [{ id: 1, version: 2, task_status_key: 'ready' }] : [],
    next_cursor: todo > 1 ? 'next' : '',
    has_more: todo > 1,
    server_time: 1720000000,
    counts: {
      todo,
      ready: todo,
      risk,
      overdue,
      total: todo,
      approval: 0,
      blocked: 0,
      done: 0,
      history: 0,
      rejected: 0,
      withdrawn: 0,
    },
    status_counts: { ready: todo },
    risk_scope: 'supervised',
  }
}

async function mount(t, props = scope) {
  const ui = await createWorkflowHookHarness(t)
  const { default: useCounts } = await import('./useMobileNavigationCounts.js')
  const render = (input) => ui.render(useCounts, input)
  await render(props)
  const refresh = () =>
    ui.act(() => {
      ui.current.refresh()
    })
  return { ui, render, refresh }
}

test('导航只请求岗位首条和权威计数，列表筛选不刷新或重复加逾期数', async (t) => {
  const { ui, render } = await mount(t, {
    ...scope,
    keyword: '筛选项',
    status: 'blocked',
    page: 9,
  })
  assert.equal(ui.current.counts, null)
  assert.equal(ui.calls[0].method, 'list_role_tasks')
  assert.deepEqual(ui.calls[0].params, {
    role_key: 'pmc',
    view_key: 'todo',
    limit: 1,
  })
  const view = await ui.respond(0, firstPage())
  assert.equal(view.riskScope, 'supervised')
  assert.equal(view.counts.todo, 124)
  assert.equal(view.counts.risk, 7)
  await render({ ...scope, keyword: '另一个条件', status: 'ready', page: 1 })
  assert.equal(ui.calls.length, 1)
})

test('刷新失败保留已知计数，重试成功可以归零', async (t) => {
  const { ui, refresh } = await mount(t)
  await ui.respond(0, firstPage())
  await refresh()
  const failed = await ui.fail(1, new Error('offline'))
  assert.equal(failed.counts.todo, 124)
  assert.equal(failed.error, true)
  await refresh()
  const recovered = await ui.respond(2, firstPage(0, 0, 0))
  assert.equal(recovered.counts.todo, 0)
  assert.equal(recovered.error, false)
})

test('首次失败时计数保持未知', async (t) => {
  const { ui } = await mount(t)
  const failed = await ui.fail(0, new Error('offline'))
  assert.equal(failed.counts, null)
  assert.equal(failed.error, true)
})

test('迟到的旧响应不能覆盖最新计数', async (t) => {
  const { ui, refresh } = await mount(t)
  await refresh()
  await ui.respond(1, firstPage(8, 2, 0))
  await ui.respond(0, firstPage())
  assert.equal(ui.current.counts.todo, 8)
})

for (const [name, next] of [
  ['岗位', { ...scope, roleKey: 'warehouse' }],
  ['账号', { ...scope, adminProfile: { ...profile, id: 2 } }],
  [
    '配置修订',
    {
      ...scope,
      adminProfile: {
        ...profile,
        effective_session: {
          ...profile.effective_session,
          config_revision: 'b',
        },
      },
    },
  ],
]) {
  test(`${name}变化时立即清空旧计数与风险范围`, async (t) => {
    const { ui, render } = await mount(t)
    await ui.respond(0, firstPage())
    assert.equal(ui.current.counts.todo, 124)
    const pending = await render(next)
    assert.equal(pending.counts, null)
    assert.equal(pending.riskScope, null)
    assert.equal(ui.calls.length, 2)
    assert.equal((await ui.respond(1, firstPage(1, 0, 0))).counts.todo, 1)
  })
}

test('权限撤回后清除已知计数，配置失效时停止请求', async (t) => {
  const { ui, refresh, render } = await mount(t)
  await ui.respond(0, firstPage())
  await refresh()
  await ui.act(async () =>
    ui.calls[1].resolve({
      code: RpcErrorCode.PERMISSION_DENIED,
      message: '权限不足',
    })
  )
  assert.equal(ui.current.counts, null)
  assert.equal(ui.current.riskScope, null)
  assert.equal(
    (await render({ ...scope, adminProfile: { id: 1 } })).counts,
    null
  )
  assert.equal(ui.calls.length, 2)
})

test('列表刷新修订触发同一分钟内的计数重读', async (t) => {
  const { ui, render } = await mount(t)
  await ui.respond(0, firstPage())
  await render({ ...scope, refreshRevision: { todo: 1 } })
  assert.equal(ui.calls.length, 2)
  assert.equal((await ui.respond(1, firstPage(123, 6))).counts.todo, 123)
})

test('网络恢复触发刷新，卸载后不再监听或发布迟到响应', async (t) => {
  const { ui } = await mount(t)
  await ui.fail(0, new Error('offline'))
  const online = () => {
    window.dispatchEvent(new Event('online'))
  }
  await ui.act(online)
  assert.equal(ui.calls.length, 2)
  await ui.unmount()
  online()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(ui.calls.length, 2)
  await ui.respond(1, firstPage())
  assert.equal(ui.current.counts, null)
})

test('仅进度账号不发起岗位任务查询，授权撤销后清空旧角标', async (t) => {
  const denied = { ...scope, canReadTasks: false }
  const { ui, render, refresh } = await mount(t, denied)
  await refresh()
  assert.equal(ui.calls.length, 0)
  await render(scope)
  const state = await ui.respond(0, firstPage())
  assert.equal(state.counts.todo, 124)
  assert.equal((await render(denied)).counts, null)
  await refresh()
  assert.equal(ui.calls.length, 1)
})
