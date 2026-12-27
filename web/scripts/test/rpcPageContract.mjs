import assert from 'node:assert/strict'
import { REFERENCE_PAGE_SIZE as limit } from '../../src/erp/utils/referencePagination.mjs'
import { AUTH_SCOPE } from '../../src/common/auth/auth.js'
import {
  pauseAuthenticatedRpcCalls,
  isRpcAbortError,
} from '../../src/common/utils/jsonRpc.js'

export async function checkAdminPages({
  setResponse,
  load,
  url,
  method,
  key,
  filters,
  record = (id) => ({ id }),
}) {
  const { signal } = new AbortController()
  const records = Array.from({ length: limit + 1 }, (_, i) => record(i + 1))
  const calls = []
  const page = (offset) => ({
    [key]: records.slice(offset, offset + limit),
    total: records.length,
    limit,
    offset,
  })
  setResponse((name, params, request) => {
    calls.push({
      url: request.url,
      method: name,
      params,
      cancellable: request.init.signal === signal,
    })
    return { data: structuredClone(page(params.offset)) }
  })
  // 预期值不交给被测函数，避免预检原地清空筛选后连同预期一起改变。
  const preflight = structuredClone(filters)
  await checkAdminAccess(() => load(preflight, { signal }), calls)
  assert.deepEqual(preflight, filters)
  const input = { ...structuredClone(filters), offset: 3, limit: 1 }
  const result = await load(input, { signal })
  assert.deepEqual(input, { ...filters, offset: 3, limit: 1 })
  assert.deepEqual(result, { ...page(0), [key]: records })
  assert.deepEqual(
    calls,
    [0, limit].map((offset) => ({
      url,
      method,
      params: { ...filters, limit, offset },
      cancellable: true,
    }))
  )

  // A repeated first page must not turn into a partial successful result.
  setResponse(() => ({ data: page(0) }))
  await assert.rejects(
    load(structuredClone(filters)),
    (error) => error.isInvalidResponse === true
  )
}

export async function checkAdminAccess(execute, calls) {
  const resume = pauseAuthenticatedRpcCalls(AUTH_SCOPE.ADMIN)
  try {
    await assert.rejects(execute(), isRpcAbortError)
    assert.equal(calls.length, 0)
  } finally {
    resume()
  }
}

// Validate the public request and returned data at the fetch boundary.
export async function checkRpcCall(
  setResponse,
  execute,
  { url, method, params, data, expected = data, signal }
) {
  const calls = []
  setResponse((method, params, request) => {
    calls.push({
      url: request.url,
      method,
      params,
      signalMatches: request.init.signal === signal,
    })
    return { data: structuredClone(data) }
  })
  const want = structuredClone(params)
  assert.deepEqual(await execute(), expected)
  assert.deepEqual(calls, [{ url, method, params: want, signalMatches: true }])
}
