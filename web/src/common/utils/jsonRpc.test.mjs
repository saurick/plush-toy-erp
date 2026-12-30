import assert from 'node:assert/strict'
import test from 'node:test'

import { authBus } from '../auth/authBus.js'
import {
  JsonRpc,
  isRpcAbortError,
  pauseAuthenticatedRpcCalls,
  requireRpcData,
  requireRpcPage,
  requireRpcEntity,
  requireRpcArray,
} from './jsonRpc.js'
import { observeRpcContractFailures } from './rpcError.js'

test('required RPC data distinguishes malformed payloads from valid empty objects', () => {
  for (const result of [
    undefined,
    {},
    { data: null },
    { data: [] },
    { data: 'value' },
  ]) {
    assert.throws(
      () => requireRpcData(result),
      (error) => error.isInvalidResponse === true
    )
  }
  assert.deepEqual(requireRpcData({ data: {} }), {})
})

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    clear() {
      values.clear()
    },
    getItem(key) {
      return values.has(key) ? values.get(key) : null
    },
    removeItem(key) {
      values.delete(key)
    },
    setItem(key, value) {
      values.set(key, String(value))
    },
  }
}

function replaceGlobal(name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  })
  return () => {
    if (descriptor) {
      Object.defineProperty(globalThis, name, descriptor)
    } else {
      delete globalThis[name]
    }
  }
}

function createJsonRpcHarness(t, { token = 'stored-token' } = {}) {
  const events = []
  const logoutCalls = []
  const fetchCalls = []
  let tokenWasRemoved = false
  let fetchImpl = async (url, init) => {
    fetchCalls.push({ url, init })
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          jsonrpc: '2.0',
          id: JSON.parse(init.body).id,
          result: { code: 0, data: { ok: true } },
        }
      },
    }
  }
  const localStorage = memoryStorage()
  const originalRemoveItem = localStorage.removeItem
  localStorage.getItem = (key) => {
    if (key !== 'admin_access_token' || tokenWasRemoved) return null
    const value = typeof token === 'function' ? token() : token
    return value ? `${value}:admin` : null
  }
  localStorage.removeItem = (key) => {
    if (key === 'admin_access_token') {
      tokenWasRemoved = true
      logoutCalls.push('admin')
    }
    originalRemoveItem(key)
  }

  const restoreGlobals = [
    replaceGlobal('fetch', (...args) => fetchImpl(...args)),
    replaceGlobal('localStorage', localStorage),
    replaceGlobal('sessionStorage', memoryStorage()),
    replaceGlobal('window', {
      location: {
        pathname: '/admin-login',
        search: '',
        hash: '',
      },
    }),
  ]
  const unsubscribe = authBus.onUnauthorized((payload) => events.push(payload))
  t.after(() => {
    unsubscribe()
    for (const restore of restoreGlobals.reverse()) restore()
  })

  return {
    JsonRpc,
    isRpcAbortError,
    pauseAuthenticatedRpcCalls,
    fetchCalls,
    logoutCalls,
    events,
    setFetch(fn) {
      fetchImpl = fn
    },
  }
}

test('jsonRpc: withAuth=false 不携带旧 token', async (t) => {
  const harness = createJsonRpcHarness(t)
  const rpc = new harness.JsonRpc({
    url: 'auth',
    authScope: 'admin',
    withAuth: false,
  })

  await rpc.call('capabilities')

  assert.equal(harness.fetchCalls.length, 1)
  assert.equal(harness.fetchCalls[0].init.headers.Authorization, undefined)
  assert.deepEqual(harness.logoutCalls, [])
  assert.deepEqual(harness.events, [])
})

test('jsonRpc: 暂停期间拒绝业务读写，不排队，恢复读取与其他认证域独立', async (t) => {
  const harness = createJsonRpcHarness(t)
  const resume = harness.pauseAuthenticatedRpcCalls('admin')
  const releaseSecondPause = harness.pauseAuthenticatedRpcCalls('admin')
  t.after(() => {
    resume()
    releaseSecondPause()
  })
  const business = new harness.JsonRpc({ url: 'sales_order' })
  for (const method of ['list', 'save']) {
    await assert.rejects(business.call(method), { isAbortError: true })
  }
  assert.equal(harness.fetchCalls.length, 0)
  await new harness.JsonRpc({ url: 'admin' }).call('me')
  await new harness.JsonRpc({ url: 'customer_config' }).call(
    'get_effective_session'
  )
  await new harness.JsonRpc({ url: 'auth' }).call('logout')
  await new harness.JsonRpc({ url: 'auth', withAuth: false }).call('login')
  await new harness.JsonRpc({ url: 'orders', authScope: 'customer' }).call(
    'list'
  )
  assert.equal(harness.fetchCalls.length, 5)
  resume()
  await assert.rejects(business.call('save'), { isAbortError: true })
  releaseSecondPause()
  resume()
  assert.equal(harness.fetchCalls.length, 5, '恢复不会补发断连期间的写操作')
  await business.call('list')
  assert.equal(harness.fetchCalls.length, 6)
})

test('jsonRpc: 旧登录请求的迟到鉴权失败不能清除新登录', async (t) => {
  let token = 'old-session'
  const harness = createJsonRpcHarness(t, { token: () => token })
  let complete
  harness.setFetch(
    () =>
      new Promise((resolve) => {
        complete = resolve
      })
  )
  const request = new harness.JsonRpc({ url: 'admin' }).call('me')
  token = 'new-session'
  complete({
    ok: false,
    status: 401,
    json: async () => ({ code: 10005, message: 'expired' }),
  })
  await assert.rejects(request)
  assert.equal(harness.logoutCalls.length, 0)
  assert.equal(harness.events.length, 0)
})

test('jsonRpc: AbortError 标记为取消请求而不是网络错误', async (t) => {
  const harness = createJsonRpcHarness(t)
  harness.setFetch(async () => {
    const error = new Error('The user aborted a request.')
    error.name = 'AbortError'
    throw error
  })
  const rpc = new harness.JsonRpc({ url: 'masterdata', authScope: 'admin' })

  await assert.rejects(
    () => rpc.call('list_materials'),
    (error) => {
      assert.equal(error.message, 'Request aborted')
      assert.equal(error.isAbortError, true)
      assert.equal(error.isNetworkError, false)
      assert.equal(harness.isRpcAbortError(error), true)
      return true
    }
  )
})

test('jsonRpc: 只接受版本、请求 id 和对象 result 完整匹配的成功响应', async (t) => {
  const invalidResponses = [
    () => null,
    () => [],
    () => ({}),
    (id) => ({ jsonrpc: '1.0', id, result: { code: 0 } }),
    () => ({ jsonrpc: '2.0', id: 'other', result: { code: 0 } }),
    (id) => ({ jsonrpc: '2.0', id }),
    (id) => ({ jsonrpc: '2.0', id, result: null }),
    (id) => ({ jsonrpc: '2.0', id, result: [] }),
    (id) => ({ jsonrpc: '2.0', id, result: 'ok' }),
  ]

  const harness = createJsonRpcHarness(t)
  for (const responseBody of invalidResponses) {
    harness.setFetch(async (_url, init) => ({
      ok: true,
      status: 200,
      async json() {
        return responseBody(JSON.parse(init.body).id)
      },
    }))
    const rpc = new harness.JsonRpc({ url: 'business', authScope: 'admin' })

    await assert.rejects(
      () => rpc.call('list'),
      (error) => {
        assert.equal(error.isInvalidResponse, true)
        assert.equal(error.httpStatus, 200)
        assert.equal(
          error.message,
          'Invalid JSON-RPC success response from server'
        )
        return true
      }
    )
  }
})

test('jsonRpc: 返回匹配请求 id 的对象 result', async (t) => {
  const harness = createJsonRpcHarness(t)
  const rpc = new harness.JsonRpc({ url: 'business', authScope: 'admin' })

  const result = await rpc.call('list')

  assert.deepEqual(result, { code: 0, data: { ok: true } })
})

test('jsonRpc: withAuth=false 的鉴权错误不触发全局重新登录弹窗', async (t) => {
  const harness = createJsonRpcHarness(t)
  harness.setFetch(async (_url, init) => ({
    ok: true,
    status: 200,
    async json() {
      return {
        jsonrpc: '2.0',
        id: JSON.parse(init.body).id,
        result: { code: 10005, message: 'expired' },
      }
    },
  }))
  const rpc = new harness.JsonRpc({
    url: 'auth',
    authScope: 'admin',
    withAuth: false,
  })

  await assert.rejects(() => rpc.call('capabilities'), {
    name: 'RpcError',
    code: 10005,
  })
  assert.deepEqual(harness.logoutCalls, [])
  assert.deepEqual(harness.events, [])
})

test('jsonRpc: 默认认证调用仍会处理登录态失效', async (t) => {
  const harness = createJsonRpcHarness(t)
  harness.setFetch(async (_url, init) => ({
    ok: true,
    status: 200,
    async json() {
      return {
        jsonrpc: '2.0',
        id: JSON.parse(init.body).id,
        result: { code: 10005, message: 'expired' },
      }
    },
  }))
  const rpc = new harness.JsonRpc({ url: 'business', authScope: 'admin' })

  await assert.rejects(() => rpc.call('list'), {
    name: 'RpcError',
    code: 10005,
  })
  assert.deepEqual(harness.logoutCalls, ['admin'])
  assert.equal(harness.events.length, 1)
  assert.equal(harness.events[0].loginPath, '/admin-login')
  assert.equal(harness.events[0].message, '登录已过期，请重新登录')
  assert.notEqual(harness.events[0].message, 'expired')
})

test('jsonRpc: HTTP 鉴权失败响应触发全局重新登录弹窗并脱敏', async (t) => {
  const harness = createJsonRpcHarness(t)
  harness.setFetch(async () => ({
    ok: false,
    status: 401,
    async json() {
      return {
        code: 40302,
        message: 'token expired',
      }
    },
  }))
  const rpc = new harness.JsonRpc({ url: 'business', authScope: 'admin' })

  await assert.rejects(() => rpc.call('list'), {
    name: 'RpcError',
    code: 40302,
  })
  assert.deepEqual(harness.logoutCalls, ['admin'])
  assert.equal(harness.events.length, 1)
  assert.equal(harness.events[0].loginPath, '/admin-login')
  assert.equal(harness.events[0].message, '请先登录')
  assert.notEqual(harness.events[0].message, 'token expired')
})

test('jsonRpc: HTTP 权限不足不触发重新登录弹窗', async (t) => {
  const harness = createJsonRpcHarness(t)
  harness.setFetch(async () => ({
    ok: false,
    status: 403,
    async json() {
      return {
        code: 40304,
        message: 'permission denied',
      }
    },
  }))
  const rpc = new harness.JsonRpc({ url: 'business', authScope: 'admin' })

  await assert.rejects(() => rpc.call('list'), {
    name: 'RpcError',
    code: 40304,
  })
  assert.deepEqual(harness.logoutCalls, [])
  assert.deepEqual(harness.events, [])
})

test('jsonRpc: withAuth=false 的 HTTP 鉴权失败不触发重新登录弹窗', async (t) => {
  const harness = createJsonRpcHarness(t)
  harness.setFetch(async () => ({
    ok: false,
    status: 401,
    async json() {
      return {
        code: 40302,
        message: 'token expired',
      }
    },
  }))
  const rpc = new harness.JsonRpc({
    url: 'auth',
    authScope: 'admin',
    withAuth: false,
  })

  await assert.rejects(() => rpc.call('capabilities'), {
    name: 'RpcError',
    code: 40302,
  })
  assert.deepEqual(harness.logoutCalls, [])
  assert.deepEqual(harness.events, [])
})

test('jsonRpc: 各类响应错误保留服务端请求编号且不改变错误处理', async (t) => {
  const harness = createJsonRpcHarness(t)
  const rpc = new harness.JsonRpc({ url: 'system', withAuth: false })
  const scenarios = [
    { name: 'HTTP', status: 503, body: () => ({ message: 'unavailable' }) },
    { name: 'invalid JSON', body: () => 'not-json', raw: true },
    { name: 'invalid envelope', body: () => ({}) },
    {
      name: 'framework',
      body: () => ({ code: 500, message: 'failed' }),
      canReturn: true,
    },
    {
      name: 'RPC',
      body: () => ({ error: { code: -32603, message: 'failed' } }),
      canReturn: true,
    },
    {
      name: 'business',
      body: (id) => ({
        jsonrpc: '2.0',
        id,
        result: { code: 40304, message: 'denied' },
      }),
      canReturn: true,
    },
  ]
  for (const scenario of scenarios) {
    harness.setFetch(async (_url, init) => {
      const body = scenario.body(JSON.parse(init.body).id)
      return new Response(scenario.raw ? body : JSON.stringify(body), {
        status: scenario.status || 200,
        headers: {
          'X-Request-Id': `req-${scenario.name.replaceAll(' ', '-')}`,
        },
      })
    })
    for (const receiveError of [false, true]) {
      const expected = `req-${scenario.name.replaceAll(' ', '-')}`
      if (receiveError && scenario.canReturn) {
        const error = await rpc.call('ping', {}, { receiveError })
        assert.equal(error.name, 'RpcError')
        assert.equal(error.requestId, expected)
      } else {
        await assert.rejects(
          rpc.call('ping', {}, { receiveError }),
          (error) => {
            assert.equal(error.name, 'RpcError')
            assert.equal(error.requestId, expected, scenario.name)
            assert.equal(error.message.includes(expected), false)
            return true
          }
        )
      }
    }
  }
})

test('jsonRpc: 缺失或非法请求编号及无响应的网络失败不伪造关联', async (t) => {
  const harness = createJsonRpcHarness(t)
  const rpc = new harness.JsonRpc({ url: 'system', withAuth: false })
  for (const requestId of ['', 'private value', 'x'.repeat(129)]) {
    harness.setFetch(
      async () => new Response('{}', { headers: { 'X-Request-Id': requestId } })
    )
    await assert.rejects(rpc.call('ping'), (error) => {
      assert.equal(error.requestId, null)
      return true
    })
  }
  harness.setFetch(async () => {
    throw new TypeError('network unavailable')
  })
  await assert.rejects(rpc.call('ping'), (error) => {
    assert.equal(error.isNetworkError, true)
    assert.equal(error.requestId, null)
    return true
  })
})

test('上传进度只启用于真实入口，传输结束后仍校验请求 ID、结果和取消', async (t) => {
  const harness = createJsonRpcHarness(t)
  const rpc = new JsonRpc({ url: 'attachment' })
  const fractions = []
  const options = { onUploadProgress: (fraction) => fractions.push(fraction) }
  await rpc.call('upload_attachment', {}, options)
  assert.equal(harness.fetchCalls.length, 1, '预览使用原有隔离请求')
  const requests = []
  class UploadRequest {
    upload = {}

    headers = {}

    open(method, url) { this.endpoint = [method, url] }

    setRequestHeader(name, value) { this.headers[name] = value }

    getResponseHeader(name) { return name === 'X-Request-Id' ? 'attachment-test' : null }

    send(body) {
      this.request = JSON.parse(body)
      requests.push(this)
      this.upload.onloadstart()
    }

    respond(status, id = this.request.id) {
      this.status = status
      this.responseText = JSON.stringify({ jsonrpc: '2.0', id, result: { data: { ok: true } } })
      this.onload()
      this.onloadend()
    }

    abort() {
      this.onabort()
      this.onloadend()
    }
  }
  t.after(replaceGlobal('XMLHttpRequest', UploadRequest))
  const { enableRpcUploadProgress } = await import('./rpcUpload.mjs')
  let unavailable
  enableRpcUploadProgress((response) => { unavailable = response.status })
  const pending = rpc.call('upload_attachment', { owner_id: 7 }, options)
  const request = requests[0]
  assert.deepEqual(request.endpoint, ['POST', '/rpc/attachment'])
  assert.ok(request.headers.Authorization)
  assert.deepEqual(request.request.params, { owner_id: 7 })
  request.upload.onprogress({ lengthComputable: false, loaded: 1, total: 0 })
  request.upload.onprogress({ lengthComputable: true, loaded: 60, total: 100 })
  request.upload.onload()
  assert.deepEqual(fractions, [0, 0.6, 1])
  request.respond(200, 'wrong-id')
  await assert.rejects(pending, { isInvalidResponse: true, requestId: 'attachment-test' })
  const success = rpc.call('upload_attachment', {}, options)
  requests[1].respond(200)
  assert.equal((await success).data.ok, true)
  const controller = new AbortController()
  const cancelled = rpc.call('upload_attachment', {}, { ...options, signal: controller.signal })
  controller.abort()
  await assert.rejects(cancelled, { isAbortError: true })
  await assert.rejects(rpc.call('upload_attachment', {}, { ...options, signal: controller.signal }), { isAbortError: true })
  const offline = rpc.call('upload_attachment', {}, options)
  requests[3].respond(503)
  await assert.rejects(offline, { httpStatus: 503, requestId: 'attachment-test' })
  assert.equal(unavailable, 503)
  await rpc.call('list_attachments')
  assert.equal(harness.fetchCalls.length, 2)
  assert.equal(requests.length, 4)
})

test('successful responses keep separate request IDs through data validation without changing business data', async (t) => {
  const harness = createJsonRpcHarness(t)
  const rpc = new harness.JsonRpc({ url: 'inventory' })
  const reports = []
  t.after(observeRpcContractFailures((error) => reports.push(error.requestId)))
  const ids = ['receipt-1', 'receipt-2', 'receipt-3', 'invalid id']
  let n = 0
  harness.setFetch(
    async (_url, init) =>
      new Response(
        JSON.stringify({
          id: JSON.parse(init.body).id,
          jsonrpc: '2.0',
          result: { code: 0, data: n === 0 ? null : {} },
        }),
        { headers: { 'X-Request-Id': ids[n++] } }
      )
  )
  const operations = [
    requireRpcData,
    requireRpcEntity,
    requireRpcArray,
    requireRpcPage,
  ]
  const results = await Promise.all(
    operations.map(() => rpc.call('post_inventory_operation'))
  )
  for (const i of [3, 0, 2, 1]) {
    assert.deepEqual(Object.keys(results[i]), ['code', 'data'])
    assert.throws(() => operations[i](results[i], 'inventory_operation'), {
      requestId: i === 3 ? null : ids[i],
      httpStatus: 200,
      isInvalidResponse: true,
    })
  }
  assert.deepEqual(reports, [null, 'receipt-1', 'receipt-3', 'receipt-2'])
  assert.equal(n, 4)
})

test('late responses keep their own diagnostic ID but cannot report as a different account', async (t) => {
  let token = 'first'
  const harness = createJsonRpcHarness(t, { token: () => token })
  const rpc = new harness.JsonRpc({ url: 'inventory' })
  const reports = []
  t.after(observeRpcContractFailures((error) => reports.push(error.requestId)))
  harness.setFetch(async (_url, init) => {
    token = 'second'
    return new Response(JSON.stringify({
      jsonrpc: '2.0', id: JSON.parse(init.body).id, result: { code: 0, data: {} },
    }), { headers: { 'X-Request-Id': 'first-request' } })
  })
  const result = await rpc.call('post_inventory_operation')
  assert.throws(() => requireRpcEntity(result, 'inventory_operation'), { requestId: 'first-request' })
  assert.deepEqual(reports, [])
})
