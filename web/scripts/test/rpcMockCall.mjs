import assert from 'node:assert/strict'

export function rpcMockCall(handler) {
  assert.equal(typeof handler, 'function')

  return async function call(method, params = {}) {
    let responseBody = null
    const request = {
      postDataJSON: () => ({
        jsonrpc: '2.0',
        id: method,
        method,
        params,
      }),
    }
    await handler({
      request: () => request,
      fulfill: async ({ body }) => {
        responseBody = JSON.parse(body)
      },
    })
    return responseBody
  }
}
