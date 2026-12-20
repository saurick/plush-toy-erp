import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import test from 'node:test'

const scriptPath = path.join(import.meta.dirname, 'serveStaticApp.mjs')

test('静态服务没有显式端口时直接退出，不占用本地开发地址', () => {
  const result = spawnSync(process.execPath, [scriptPath], {
    env: { ...process.env, PORT: '', APP_ID: 'desktop' },
    encoding: 'utf8',
    timeout: 5_000,
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /需要显式指定 PORT/u)
})

async function reservePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
  return port
}

function healthPassed(port) {
  return new Promise((resolve) => {
    const request = http.get(
      {
        hostname: '127.0.0.1',
        path: '/healthz',
        port,
        timeout: 250,
      },
      (response) => {
        response.resume()
        response.once('end', () => resolve(response.statusCode === 200))
      }
    )
    request.once('timeout', () => {
      request.destroy()
      resolve(false)
    })
    request.once('error', () => resolve(false))
  })
}

async function waitForHealth(port) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await healthPassed(port)) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('static server did not become healthy')
}

function requestServer({ port, pathname, method = 'GET', headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers,
      },
      (response) => {
        const chunks = []
        response.on('data', (chunk) => chunks.push(chunk))
        response.once('end', () => {
          resolve({
            body: Buffer.concat(chunks).toString('utf8'),
            headers: response.headers,
            statusCode: response.statusCode,
          })
        })
      }
    )
    request.once('error', reject)
    if (body) request.write(body)
    request.end()
  })
}

test(
  'production static server exits promptly and cleanly on SIGTERM',
  { timeout: 10_000 },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'serve-static-app-'))
    const port = await reservePort()
    await writeFile(
      path.join(root, 'index.html'),
      '<!doctype html><title>ok</title>'
    )
    const child = spawn(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        API_ORIGIN: '',
        HOST: '127.0.0.1',
        PORT: String(port),
        STATIC_ROOT: root,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    const completion = new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => resolve({ code, signal }))
    })
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
        await completion.catch(() => {})
      }
      await rm(root, { recursive: true, force: true })
    })

    await waitForHealth(port)
    const startedAt = performance.now()
    assert.equal(child.kill('SIGTERM'), true)
    const result = await completion
    const durationMs = performance.now() - startedAt

    assert.deepEqual(result, { code: 0, signal: null }, stderr)
    assert(durationMs < 3_000, `SIGTERM shutdown took ${durationMs}ms`)
    assert.match(stdout, /shutdown signal=SIGTERM status=complete/u)
    assert.equal(stderr, '')
  }
)

test(
  'production static server proxies safely and reports backend readiness',
  { timeout: 10_000 },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'serve-static-app-'))
    const port = await reservePort()
    const backendPort = await reservePort()
    let readinessStatus = 200
    let removedRequestHeader
    await writeFile(
      path.join(root, 'index.html'),
      '<!doctype html><title>ok</title>'
    )

    const backend = http.createServer((request, response) => {
      if (request.url === '/readyz') {
        response.writeHead(readinessStatus)
        response.end(readinessStatus === 200 ? 'ready' : 'not ready')
        return
      }
      if (request.url === '/readyz/runtime-identity') {
        response.writeHead(200, {
          'x-erp-runtime-identity-proof': 'matched-v1',
        })
        response.end('runtime identity matched')
        return
      }
      if (request.url === '/rpc/echo') {
        removedRequestHeader = request.headers['x-remove-me']
        response.writeHead(201, {
          connection: 'x-remove-response',
          'x-remove-response': 'secret',
          'x-visible': 'yes',
        })
        request.pipe(response)
        return
      }
      if (request.url === '/rpc/slow-upload') {
        request.resume()
        request.once('end', () => {
          response.writeHead(200)
          response.end('uploaded')
        })
        return
      }
      response.writeHead(404)
      response.end()
    })
    await new Promise((resolve, reject) => {
      backend.once('error', reject)
      backend.listen(backendPort, '127.0.0.1', resolve)
    })

    const child = spawn(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        API_ORIGIN: `http://127.0.0.1:${backendPort}`,
        HOST: '127.0.0.1',
        PORT: String(port),
        PROXY_PREFIXES: '/rpc,/templates,/readyz/runtime-identity',
        READINESS_TIMEOUT_MS: '2000',
        STATIC_ROOT: root,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const completion = new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => resolve({ code, signal }))
    })
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM')
        await completion.catch(() => {})
      }
      await new Promise((resolve) => backend.close(resolve))
      await rm(root, { recursive: true, force: true })
    })

    await waitForHealth(port)
    assert.equal(
      (await requestServer({ port, pathname: '/readyz' })).statusCode,
      200
    )

    readinessStatus = 503
    assert.equal(
      (await requestServer({ port, pathname: '/readyz' })).statusCode,
      503
    )

    const runtimeIdentity = await requestServer({
      port,
      pathname: '/readyz/runtime-identity',
    })
    assert.equal(runtimeIdentity.statusCode, 200)
    assert.equal(runtimeIdentity.body, 'runtime identity matched')
    assert.equal(
      runtimeIdentity.headers['x-erp-runtime-identity-proof'],
      'matched-v1'
    )

    const proxied = await requestServer({
      port,
      pathname: '/rpc/echo',
      method: 'POST',
      headers: {
        connection: 'x-remove-me',
        'content-type': 'text/plain',
        'x-remove-me': 'secret',
      },
      body: 'proxied body',
    })
    assert.equal(proxied.statusCode, 201)
    assert.equal(proxied.body, 'proxied body')
    assert.equal(removedRequestHeader, undefined)
    assert.equal(proxied.headers['x-remove-response'], undefined)
    assert.equal(proxied.headers['x-visible'], 'yes')

    const knownOversized = await requestServer({
      port,
      pathname: '/rpc/echo',
      method: 'POST',
      headers: { 'content-length': String(2 * 1024 * 1024 + 1) },
      body: 'small',
    })
    assert.equal(knownOversized.statusCode, 413)

    const knownOversizedAttachment = await requestServer({
      port,
      pathname: '/rpc/attachment',
      method: 'POST',
      headers: { 'content-length': String(280 * 1024 * 1024 + 1) },
      body: 'small',
    })
    assert.equal(knownOversizedAttachment.statusCode, 413)

    const chunkedOversized = await requestServer({
      port,
      pathname: '/rpc/slow-upload',
      method: 'POST',
      body: Buffer.alloc(2 * 1024 * 1024 + 1, 'a'),
    })
    assert.equal(
      chunkedOversized.statusCode,
      413,
      JSON.stringify(chunkedOversized)
    )
  }
)

test(
  'production static server enforces the configured proxy deadline independently of body limits',
  { timeout: 10_000 },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'serve-static-timeout-'))
    const port = await reservePort()
    const backend = http.createServer((request, response) => {
      if (request.url === '/rpc/attachment') {
        setTimeout(() => response.end('attachment complete'), 200)
      }
    })
    await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve))
    await writeFile(
      path.join(root, 'index.html'),
      '<!doctype html><title>ok</title>'
    )
    const child = spawn(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        API_ORIGIN: `http://127.0.0.1:${backend.address().port}`,
        HOST: '127.0.0.1',
        PORT: String(port),
        PROXY_PREFIXES: '/templates,/rpc',
        PROXY_TIMEOUT_MS: '100',
        STATIC_ROOT: root,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const completion = new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => resolve({ code, signal }))
    })
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM')
        await completion.catch(() => {})
      }
      backend.closeAllConnections()
      await new Promise((resolve) => backend.close(resolve))
      await rm(root, { recursive: true, force: true })
    })
    await waitForHealth(port)
    const timedOut = await requestServer({ port, pathname: '/templates/slow' })
    assert.equal(timedOut.statusCode, 504)
    assert.equal(timedOut.body, 'Gateway Timeout')
    const attachment = await requestServer({ port, pathname: '/rpc/attachment', method: 'POST', body: '{}' })
    assert.equal(attachment.statusCode, 200, '附件请求应使用独立超时，普通请求仍按原设置超时')
    assert.equal(attachment.body, 'attachment complete')
  }
)

test('proxy failure logs one redacted result with a correlated request ID', { timeout: 10_000 }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'serve-static-log-'))
  const port = await reservePort()
  const closedBackendPort = await reservePort()
  await writeFile(path.join(root, 'index.html'), '<!doctype html><title>ok</title>')
  const child = spawn(process.execPath, [scriptPath], {
    env: { ...process.env, API_ORIGIN: `http://127.0.0.1:${closedBackendPort}`, HOST: '127.0.0.1', PORT: String(port), STATIC_ROOT: root },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
  const completion = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { child.kill('SIGTERM'); await completion }
    await rm(root, { recursive: true, force: true })
  })
  await waitForHealth(port)
  const response = await requestServer({
    port, pathname: '/rpc/auth?access_token=private-query-token&password=private-query-password',
    headers: { 'x-request-id': 'req-web-redacted', authorization: 'Bearer private-header-token' },
  })
  assert.equal(response.statusCode, 502)
  assert.equal(response.headers['x-request-id'], 'req-web-redacted')
  child.kill('SIGTERM')
  await completion
  const events = stderr.trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(events.length, 1)
  assert.equal(events[0].request_id, 'req-web-redacted')
  assert.equal(events[0].status, 502)
  assert.equal(events[0].outcome, 'error')
  assert.equal(events[0].reason, 'dependency_connection_refused')
  assert.equal(events[0].path, '/rpc/auth')
  assert.equal(typeof events[0].latency, 'number')
  assert(!stderr.includes('private-'))
  assert(!stderr.includes(`:${closedBackendPort}`))
})

test('proxy distinguishes canceled clients from a broken upstream response', { timeout: 15_000 }, async (t) => {
  for (const phase of ['before-headers', 'during-response', 'upstream-aborted', 'server-error-aborted']) {
    await t.test(phase, async (t) => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'serve-static-cancel-'))
      const port = await reservePort()
      await writeFile(path.join(root, 'index.html'), '<!doctype html><title>ok</title>')
      let arrived
      let disconnected
      const arrival = new Promise((resolve) => { arrived = resolve })
      const disconnection = new Promise((resolve) => { disconnected = resolve })
      const backend = http.createServer((request, response) => {
        request.resume()
        response.once('close', disconnected)
        arrived()
        if (phase !== 'before-headers') {
          response.writeHead(phase === 'server-error-aborted' ? 500 : 200, { 'content-type': 'text/plain' })
          response.write('partial response')
          if (phase === 'upstream-aborted') setImmediate(() => response.destroy())
        }
      })
      await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve))
      const child = spawn(process.execPath, [scriptPath], {
        env: { ...process.env, API_ORIGIN: `http://127.0.0.1:${backend.address().port}`, HOST: '127.0.0.1', PORT: String(port), STATIC_ROOT: root },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let output = ''
      child.stdout.on('data', (chunk) => { output += chunk.toString('utf8') })
      child.stderr.on('data', (chunk) => { output += chunk.toString('utf8') })
      const completion = new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('close', (code, signal) => resolve({ code, signal }))
      })
      t.after(async () => {
        backend.closeAllConnections()
        await new Promise((resolve) => backend.close(resolve))
        if (child.exitCode === null && child.signalCode === null) { child.kill('SIGTERM'); await completion }
        await rm(root, { recursive: true, force: true })
      })
      await waitForHealth(port)
      const requestID = `req-${phase}`
      const client = http.request({ hostname: '127.0.0.1', port, path: '/rpc/system', method: 'POST', headers: { 'x-request-id': requestID } })
      client.on('error', () => {})
      const closed = new Promise((resolve) => client.once('close', resolve))
      client.once('response', (response) => {
        response.on('error', () => {})
        response.resume()
        if (phase === 'during-response' || phase === 'server-error-aborted') client.destroy()
      })
      client.end('{}')
      await arrival
      if (phase === 'before-headers') client.destroy()
      await closed
      await disconnection
      child.kill('SIGTERM')
      await completion
      const events = output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
      assert.equal(events.length, 1, output)
      const event = events[0]
      assert.equal(event.request_id, requestID)
      assert.equal(event.path, '/rpc/system')
      if (phase === 'server-error-aborted') {
        assert.equal(event.status, 500)
        assert.equal(event.outcome, 'error')
        assert.equal(event.level, 'ERROR')
      } else if (phase === 'upstream-aborted') {
        assert.equal(event.outcome, 'error')
        assert.equal(event.level, 'ERROR')
        assert.equal(event.reason, 'dependency_response_aborted')
      } else {
        assert.equal(event.outcome, 'canceled')
        assert.equal(event.level, 'INFO')
        assert.equal(event.reason, 'client_aborted')
      }
    })
  }
})
