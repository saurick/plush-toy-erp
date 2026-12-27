import assert from 'node:assert/strict'
import test from 'node:test'
import { installRpcCallHarness, mockRpc } from './rpcApiTestHarness.mjs'
import { JsonRpc, isRpcAbortError } from '../../src/common/utils/jsonRpc.js'
import {
  createRequestScopeAbortReason,
  RequestScopeOwner,
  RequestScopeCancellationCause,
} from '../../src/common/utils/requestScopeCancellation.mjs'

const request = (signal) =>
  new JsonRpc({ url: 'workflow' }).call('get_task', { task_id: 7 }, { signal })

test('已中止的请求不会到达处理器，未配置的测试不能复用上次响应', async (t) => {
  const setResponse = mockRpc(t)
  await assert.rejects(
    request(),
    (e) => e.cause?.message === 'RPC test handler is not configured'
  )
  let calls = 0
  setResponse(() => {
    calls++
    return { data: {} }
  })
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(request(controller.signal), isRpcAbortError)
  assert.equal(calls, 0)
})

test('在途查询取消保留作用域中止原因并释放监听，晚到响应不能覆盖失败', async (t) => {
  const pending = Promise.withResolvers()
  const controller = new AbortController()
  const remove = t.mock.method(controller.signal, 'removeEventListener')
  mockRpc(t)(() => pending.promise)
  const result = request(controller.signal)
  const reason = createRequestScopeAbortReason({
    owner: RequestScopeOwner.WORKFLOW_ACTION_ACCESS,
    cause: RequestScopeCancellationCause.DISPOSED,
    generation: 2,
  })
  controller.abort(reason)
  pending.resolve({ data: { id: 7 } })
  await assert.rejects(result, (e) => isRpcAbortError(e) && e.cause === reason)
  assert.ok(remove.mock.calls.some((c) => c.arguments[0] === 'abort'))
})

test('显式迟到响应场景保留原取消信号并把结果交给应用判断', async (t) => {
  const pending = Promise.withResolvers()
  const controller = new AbortController()
  let signal
  installRpcCallHarness((fn) => t.after(fn), { allowLateResponse: true })(
    (method, params, request) => {
      signal = request.init.signal
      return pending.promise
    }
  )
  const result = request(controller.signal)
  controller.abort()
  assert.equal(signal === controller.signal, true)
  assert.equal(signal.aborted, true)
  pending.resolve({ data: { id: 7 } })
  assert.deepEqual(await result, { data: { id: 7 } })
})
