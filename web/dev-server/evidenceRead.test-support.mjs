import assert from 'node:assert/strict'

export async function assertRetiredEndpoints(createMiddleware, routes) {
  const middleware = createMiddleware({ service: {} })
  for (const url of routes) {
    for (const method of ['GET', 'HEAD', 'POST']) {
      const response = {
        headers: {},
        setHeader(key, value) { this.headers[key.toLowerCase()] = value },
        end(value) { this.body = JSON.parse(value) },
      }
      await middleware({
        url,
        method,
        headers: { host: 'localhost:5175', origin: 'http://localhost:5175' },
        socket: { remoteAddress: '127.0.0.1' },
        [Symbol.asyncIterator]() { throw new Error('unexpected body read') },
      }, response, assert.fail)
      assert.equal(response.statusCode, 403)
      assert.equal(response.headers['cache-control'], 'no-store')
      assert.equal(response.body.status, 'blocked')
      assert.equal(Object.hasOwn(response.body, 'csrfToken'), false)
    }
  }
}
