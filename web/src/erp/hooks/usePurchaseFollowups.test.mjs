import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { installRpcCallHarness } from '../../../scripts/test/rpcApiTestHarness.mjs'

test('采购明细：刷新等待本次查询，换页取消旧结果，失败和恢复不丢筛选', async (t) => {
  const view = await createReactTestHarness(t)
  const mock = installRpcCallHarness((cleanup) => t.after(cleanup), { allowLateResponse: true })
  const { default: usePurchaseFollowups } = await import('./usePurchaseFollowups.js')
  const reads = []
  mock(async (method, params, request) => {
    assert.equal(method, 'list_purchase_followups')
    const gate = Promise.withResolvers()
    reads.push({ params, signal: request.init.signal, reply: gate.resolve })
    return gate.promise
  })
  let state
  function Panel({ offset, profile, enabled = true }) {
    state = usePurchaseFollowups({ enabled, profile, params: { keyword: 'cloth', offset, limit: 25 } })
    return null
  }
  const data = (total) => ({
    code: 0,
    data: { rows: [], total, counts: {}, days: {}, access: {}, as_of_date: '2026-11-01' },
  })
  await view.render(createElement(Panel, { offset: 0 }))
  await view.act(async () => reads[0].reply(data(1)))
  let result
  await view.act(async () => { result = state.reload() })
  assert.equal(state.loading, true)
  await view.render(createElement(Panel, { offset: 25 }))
  assert.equal(reads[1].signal.aborted, true)
  await view.act(async () => reads[1].reply(data(2)))
  assert.equal(await result, null)
  assert.equal(state.board, null)
  await view.act(async () => reads[2].reply(data(3)))
  await view.act(async () => { result = state.reload() })
  await view.act(async () => reads[3].reply({ code: 0, data: {} }))
  assert.equal(await result, false)
  assert.ok(state.error)
  await view.act(async () => { result = state.reload() })
  await view.act(async () => reads[4].reply(data(4)))
  assert.equal(await result, true)
  assert.deepEqual(reads[4].params, reads[2].params)
  assert.equal(state.board.total, 4)
  assert.equal(state.error, '')
  await view.render(createElement(Panel, { offset: 25, enabled: false }))
  assert.equal(state.board, null)
  await view.render(createElement(Panel, { offset: 25 }))
  assert.equal(state.board, null, '重新进入前不可用旧行恢复操作')
  await view.act(async () => reads[5].reply(data(6)))
  assert.equal(state.board.total, 6)
  await view.render(createElement(Panel, { offset: 25, profile: { id: 2 } }))
  assert.equal(state.board, null, '换账号后不能继续显示上一账号的数量和价格状态')
  await view.act(async () => reads[6].reply(data(5)))
  assert.equal(state.board.total, 5)
})
