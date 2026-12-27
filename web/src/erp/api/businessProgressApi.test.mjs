import assert from 'node:assert/strict'
import test from 'node:test'
import { checkAdminAccess } from '../../../scripts/test/rpcPageContract.mjs'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import { progressFixtureData } from '../../../scripts/style-l1/businessProgressFixtures.mjs'

registerJSXTestLoader()
const api = await import('./businessProgressApi.mjs')

test('进度列表和详情请求保留筛选条件和取消信号', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  const { signal } = new AbortController()
  setResponse((method, params, { url, init }) => {
    calls.push({ method, params, url, cancellable: init.signal === signal })
    return {
      data: progressFixtureData(params, { detail: method === 'get_progress' }),
    }
  })
  const filters = {
    view: 'production',
    due_status: 'overdue',
    blocked_only: true,
    unlinked_only: true,
    offset: 20,
  }
  await checkAdminAccess(() => api.listBusinessProgress(filters), calls)
  await api.listBusinessProgress(filters, { signal })
  await api.getBusinessProgress({ view: 'orders', id: 3 }, { signal })
  assert.deepEqual(calls, [
    {
      method: 'list_progress',
      params: filters,
      url: '/rpc/business',
      cancellable: true,
    },
    {
      method: 'get_progress',
      params: { view: 'orders', id: 3 },
      url: '/rpc/business',
      cancellable: true,
    },
  ])
})

test('进度数据残缺或网络中断时保留失败原因', async (t) => {
  const setResponse = mockRpc(t)
  setResponse(() => ({ data: { rows: [] } }))
  await assert.rejects(api.listBusinessProgress(), /进度数据暂不可用/u)
  const failure = new Error('network unavailable')
  setResponse(() => {
    throw failure
  })
  await assert.rejects(
    api.getBusinessProgress({ id: 1 }),
    (error) => error.isNetworkError && error.cause === failure
  )
})

test('逐款查阅只接受本单的完整一页，越界空页留给看板恢复页码', async (t) => {
  const respond = mockRpc(t)
  const params = { view: 'orders', display: 'lines', scope: 'all', id: 1, limit: 20, offset: 0 }
  const page = progressFixtureData(params)
  respond(() => ({ data: page }))
  assert.equal((await api.listBusinessProgress(params)).rows.length, 2)
  respond(() => ({ data: progressFixtureData({ ...params, id: 2 }) }))
  await assert.rejects(api.listBusinessProgress(params), /进度数据暂不可用/u)
  respond(() => ({ data: { ...page, rows: page.rows.slice(0, 1) } }))
  await assert.rejects(api.listBusinessProgress(params), /进度数据暂不可用/u)
  respond(() => ({ data: { ...page, rows: [] } }))
  assert.equal((await api.listBusinessProgress({ ...params, offset: 20 })).total, 2)
})
