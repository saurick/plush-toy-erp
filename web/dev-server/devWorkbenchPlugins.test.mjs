import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readThroughCache } from './devReadCache.mjs'

import { loadDevPorts } from '../../scripts/dev-ports.mjs'
import {
  DEV_WORKBENCH_SERVE_PLUGIN_NAMES,
  createDevWorkbenchServePlugins,
  onFirstRequest,
} from './devWorkbenchPlugins.mjs'
import { createERPViteConfig } from '../vite.shared.mjs'
import workbenchConfig from '../vite.workbench.config.mjs'
import { PRODUCT_CHANGE_API, PRODUCT_CHANGE_TRACE_API } from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import {
  DEV_DATABASE_MIGRATION_RECOVERY_PLUGIN_NAME,
  createDevDatabaseMigrationRecoveryController,
} from './devDatabaseMigrationRecoveryPlugin.mjs'
import {
  DEV_DATABASE_MIGRATION_RECOVERY_ROUTE,
  DEV_RUNTIME_RECOVERY_HEADER,
  DEV_RUNTIME_STATUS_API_PATH,
  DEV_RUNTIME_STATUS_KIND,
} from '../src/dev-workbench/config/devRuntimeRecovery.mjs'

test('Vite loads personal-network access from the local development env, with environment override', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'plush-workbench-access-'))
  const previousCwd = process.cwd()
  const previousAccess = process.env.PLUSH_DEV_WORKBENCH_ACCESS
  t.after(async () => {
    process.chdir(previousCwd)
    if (previousAccess === undefined) delete process.env.PLUSH_DEV_WORKBENCH_ACCESS
    else process.env.PLUSH_DEV_WORKBENCH_ACCESS = previousAccess
    await rm(directory, { recursive: true, force: true })
  })
  await writeFile(path.join(directory, '.env.development.local'), 'PLUSH_DEV_WORKBENCH_ACCESS=private-network\n')
  process.chdir(directory)
  delete process.env.PLUSH_DEV_WORKBENCH_ACCESS
  const invokeAccess = async () => {
    const config = await createERPViteConfig('desktop')({ command: 'serve', mode: 'development' })
    let middleware
    config.plugins.find((plugin) => plugin.name === 'plush-dev-operator-auth')
      .configureServer({ middlewares: { use(value) { middleware = value } } })
    let passed = false
    const response = { statusCode: 200, setHeader() {}, end() {} }
    middleware({
      url: '/__dev/api/delivery/session',
method: 'GET',
      headers: { host: '192.168.0.133:15200' },
      socket: { remoteAddress: '192.168.0.66', localAddress: '192.168.0.133', localPort: 15200 },
    }, response, () => { passed = true })
    return { passed, status: response.statusCode }
  }
  assert.deepEqual(await invokeAccess(), { passed: true, status: 200 })
  process.env.PLUSH_DEV_WORKBENCH_ACCESS = 'operator'
  assert.deepEqual(await invokeAccess(), { passed: false, status: 403 })
  process.env.PLUSH_DEV_WORKBENCH_ACCESS = 'public'
  assert.deepEqual(await invokeAccess(), { passed: false, status: 503 })
})

test('Vite scopes HTTPS proxy configuration to development serving and the exact allowed domain', async (t) => {
  const previousOrigin = process.env.PLUSH_DEV_HTTPS_ORIGIN
  t.after(() => {
    if (previousOrigin === undefined) delete process.env.PLUSH_DEV_HTTPS_ORIGIN
    else process.env.PLUSH_DEV_HTTPS_ORIGIN = previousOrigin
  })
  process.env.PLUSH_DEV_HTTPS_ORIGIN = 'https://dev.example.test:8443'
  const factory = createERPViteConfig('desktop')
  const config = await factory({ command: 'serve', mode: 'development' })
  assert.deepEqual(config.server.allowedHosts, ['dev.example.test'])
  assert.equal(config.server.hmr.clientPort, undefined)
  const middlewares = []
  config.plugins.find((plugin) => plugin.name === 'plush-dev-operator-auth')
    .configureServer({ middlewares: { use: (middleware) => middlewares.push(middleware) } })
  const request = {
    method: 'GET',
    headers: { host: 'dev.example.test:8443', 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.168.0.66' },
    socket: { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1' },
  }
  middlewares[0](request, {}, () => {})
  const { isDevWorkbenchRequest } = await import('./devServerSecurity.mjs')
  assert.equal(isDevWorkbenchRequest(request), true)
  process.env.PLUSH_DEV_HTTPS_ORIGIN = 'http://invalid.example.test'
  await assert.rejects(factory({ command: 'serve', mode: 'development' }), /PLUSH_DEV_HTTPS_ORIGIN/u)
  for (const mode of ['development', 'production']) {
    const build = await factory({ command: 'build', mode })
    assert.deepEqual(build.server.allowedHosts, [])
  }
})

test('独立控制台开发入口使用独立页面并保留专库 API，ERP 恢复状态独立', async (t) => {
  const previousPort = process.env.ERP_VITE_PORT
  t.after(() => {
    if (previousPort === undefined) delete process.env.ERP_VITE_PORT
    else process.env.ERP_VITE_PORT = previousPort
  })
  delete process.env.ERP_VITE_PORT
  const ports = loadDevPorts(path.resolve(import.meta.dirname, '../..'))
  const htmlEntries = ['workbench.html', 'erp-design-preview.html']
  const local = await workbenchConfig({ command: 'serve', mode: 'development' })
  assert.equal(local.appType, 'custom')
  assert.equal(local.server.port, ports.auxStart + 2)
  assert.equal(local.define['import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT'], ports.auxStart)
  assert.deepEqual(local.optimizeDeps.entries, htmlEntries)
  assert.ok(local.plugins.some((plugin) => plugin.name === 'plush-local-workbench-page'))
  assert.ok(local.plugins.some((plugin) => plugin.name === 'plush-dev-erp-design-preview'))
  assert.ok(local.plugins.some((plugin) => plugin.name === 'plush-dev-product-changes'))
  assert.ok(local.plugins.some((plugin) => plugin.name === 'plush-dev-codex-subagents'))
  assert.ok(!local.plugins.some((plugin) => plugin.name === DEV_DATABASE_MIGRATION_RECOVERY_PLUGIN_NAME))
  const build = await workbenchConfig({ command: 'build', mode: 'workbench' })
  assert.equal(build.define['import.meta.env.PLUSH_STANDALONE_WORKBENCH'], true)
  assert.deepEqual(
    build.build.rollupOptions.input,
    htmlEntries.map((entry) => path.resolve(import.meta.dirname, '..', entry)),
  )
  assert.ok(!build.plugins.some((plugin) => plugin.name === 'plush-local-workbench-page'))
  assert.ok(!build.plugins.some((plugin) => plugin.name === 'plush-dev-codex-subagents'))
  assert.ok(!build.plugins.some((plugin) => plugin.name === 'plush-dev-erp-design-preview'))
})

test('development serve registry is exact with and without a customer, and absent from all builds', async (t) => {
  const ports = loadDevPorts(path.resolve(import.meta.dirname, '../..'))
  const previousPort = process.env.ERP_VITE_PORT
  const previousCustomerKey = process.env.ERP_DEV_CUSTOMER_KEY
  t.after(() => {
    if (previousPort === undefined) delete process.env.ERP_VITE_PORT
    else process.env.ERP_VITE_PORT = previousPort
    if (previousCustomerKey === undefined) {
      delete process.env.ERP_DEV_CUSTOMER_KEY
    } else {
      process.env.ERP_DEV_CUSTOMER_KEY = previousCustomerKey
    }
  })
  assert.deepEqual(DEV_WORKBENCH_SERVE_PLUGIN_NAMES, [
    'plush-dev-operator-auth',
    'plush-dev-web-instance',
    'plush-dev-evidence-reads',
    'plush-dev-customer-import-dry-run-api',
    'plush-dev-customer-config',
    'plush-dev-database-migration',
    'plush-dev-data-preparation',
    'plush-dev-qa-testing',
    'plush-dev-quality-gates',
    'plush-dev-qa-coverage',
    'plush-dev-business-chain-audit',
    'plush-dev-permission-relationships',
    'plush-dev-project-skills',
    'plush-dev-codex-subagents',
    'plush-dev-product-changes',
    'plush-dev-delivery-bridge',
  ])
  assert.deepEqual(
    createDevWorkbenchServePlugins({
      command: 'build',
      mode: 'development',
      projectRoot: '/unused/project',
    }),
    []
  )
  assert.deepEqual(
    createDevWorkbenchServePlugins({
      command: 'serve',
      mode: 'production',
      projectRoot: '/unused/project',
    }),
    []
  )

  for (const [port, customerKey, inject] of [
    [ports.web, '', true],
    [ports.style, '', false],
    [ports.auxStart + 1, 'test-customer', true],
  ]) {
    process.env.ERP_VITE_PORT = String(port)
    process.env.ERP_DEV_CUSTOMER_KEY = customerKey
    const configFactory = createERPViteConfig('desktop')
    const pluginNames = (config) => config.plugins.map((plugin) => plugin.name)
    const developmentServe = await configFactory({
      command: 'serve',
      mode: 'development',
    })
    const developmentBuild = await configFactory({
      command: 'build',
      mode: 'development',
    })
    const productionBuild = await configFactory({
      command: 'build',
      mode: 'production',
    })
    for (const config of [developmentServe, developmentBuild]) {
      assert.ok(pluginNames(config).includes('plush-dev-docs-metadata'))
    }
    assert.ok(!pluginNames(productionBuild).includes('plush-dev-docs-metadata'))
    const serveOnlyNames = (config) => pluginNames(config).filter((name) =>
      name === 'plush-dev-erp-design-preview' || DEV_WORKBENCH_SERVE_PLUGIN_NAMES.includes(name)
    )
    assert.deepEqual(serveOnlyNames(developmentServe), [
      'plush-dev-erp-design-preview',
      'plush-dev-operator-auth',
      'plush-dev-web-instance',
      'plush-dev-evidence-reads',
      'plush-dev-customer-import-dry-run-api',
      ...(inject ? ['plush-dev-customer-config'] : []),
      'plush-dev-database-migration',
      'plush-dev-data-preparation',
      'plush-dev-qa-testing',
      'plush-dev-quality-gates',
      'plush-dev-qa-coverage',
      'plush-dev-business-chain-audit',
      'plush-dev-permission-relationships',
      'plush-dev-project-skills',
      'plush-dev-product-changes',
      'plush-dev-delivery-bridge',
    ])
    for (const config of [developmentBuild, productionBuild]) {
      assert.deepEqual(serveOnlyNames(config), [])
    }
  }
})

function runRecoveryMiddleware(
  middleware,
  {
    url,
    accept = '*/*',
    method = 'GET',
    host = '127.0.0.1:15295',
    remoteAddress = '127.0.0.1',
    fetchSite,
  }
) {
  return new Promise((resolve) => {
    const headers = {}
    const response = {
      statusCode: 200,
      setHeader(name, value) {
        headers[name.toLowerCase()] = value
      },
      end(body = '') {
        resolve({
          body: String(body),
          headers,
          nextCalled: false,
          statusCode: this.statusCode,
        })
      },
    }
    middleware(
      {
        method,
        url,
        headers: { accept, host, 'sec-fetch-site': fetchSite },
        socket: { remoteAddress },
      },
      response,
      () =>
        resolve({
          body: '',
          headers,
          nextCalled: true,
          statusCode: response.statusCode,
        })
    )
  })
}

test('database migration recovery plugin blocks ERP traffic until verified runtime recovery', async () => {
  const recovery = createDevDatabaseMigrationRecoveryController({
    mode: 'database-migration',
  })
  assert.equal(
    recovery.plugin.name,
    DEV_DATABASE_MIGRATION_RECOVERY_PLUGIN_NAME
  )
  let middleware
  recovery.plugin.configureServer({
    middlewares: {
      use(candidate) {
        middleware = candidate
      },
    },
  })

  const migrationApi = await runRecoveryMiddleware(middleware, {
    url: '/__dev/api/database-migration/summary',
  })
  assert.equal(migrationApi.nextCalled, true)
  for (const method of ['GET', 'POST']) {
    const productChanges = await runRecoveryMiddleware(middleware, { method, url: PRODUCT_CHANGE_API })
    assert.equal(productChanges.nextCalled, true)
  }
  assert.equal((await runRecoveryMiddleware(middleware, { method: 'GET', url: PRODUCT_CHANGE_TRACE_API })).nextCalled, true)
  assert.equal((await runRecoveryMiddleware(middleware, { method: 'POST', url: PRODUCT_CHANGE_TRACE_API })).statusCode, 503)
  const otherChangeApi = await runRecoveryMiddleware(middleware, { url: `${PRODUCT_CHANGE_API}/other` })
  assert.equal(otherChangeApi.statusCode, 503)

  const rpc = await runRecoveryMiddleware(middleware, { url: '/rpc' })
  assert.equal(rpc.statusCode, 503)
  assert.equal(JSON.parse(rpc.body).code, 'dev_runtime_recovery_active')

  const productPage = await runRecoveryMiddleware(middleware, {
    url: '/erp/dashboard',
    accept: 'text/html,application/xhtml+xml',
  })
  assert.equal(productPage.nextCalled, true)
  assert.equal(productPage.headers.location, undefined)

  recovery.markRuntimeReady()
  const released = await runRecoveryMiddleware(middleware, { url: '/rpc' })
  assert.equal(released.nextCalled, true)
  const scripts = recovery.plugin.transformIndexHtml()
  assert.match(scripts[0].children, /= false;/u)
  assert.equal(scripts[1].injectTo, 'head-prepend')
  assert.equal(scripts[1].attrs.type, 'module')
  assert.match(
    scripts[1].children,
    /import \{ installDevRuntimeRecoveryFetch \} from "\/src\/dev-workbench\/config\/devRuntimeRecovery\.mjs"; installDevRuntimeRecoveryFetch\(window\);/u
  )
})

test('Vite recovery mode keeps automated browsers closed and installs the guard only for development serve', async () => {
  const previousRecoveryMode = process.env.ERP_DEV_RECOVERY_MODE
  process.env.ERP_DEV_RECOVERY_MODE = 'database-migration'
  try {
    const configFactory = createERPViteConfig('desktop')
    const serve = await configFactory({ command: 'serve', mode: 'development' })
    const build = await configFactory({ command: 'build', mode: 'production' })
    assert.equal(serve.server.open, false)
    assert.equal(
      serve.plugins.some(
        (plugin) => plugin.name === DEV_DATABASE_MIGRATION_RECOVERY_PLUGIN_NAME
      ),
      true
    )
    assert.equal(
      build.plugins.some(
        (plugin) => plugin.name === DEV_DATABASE_MIGRATION_RECOVERY_PLUGIN_NAME
      ),
      false
    )
  } finally {
    if (previousRecoveryMode === undefined) {
      delete process.env.ERP_DEV_RECOVERY_MODE
    } else {
      process.env.ERP_DEV_RECOVERY_MODE = previousRecoveryMode
    }
  }
})

test('停服保留电脑、手机与登录地址，恢复页与源码均可达但业务请求关闭', async () => {
  const recovery = createDevDatabaseMigrationRecoveryController({
    mode: 'database-migration',
    reason: 'local_backend_unavailable',
  })
  let middleware
  recovery.plugin.configureServer({
    middlewares: {
      use: (handler) => {
        middleware = handler
      },
    },
  })
  for (const url of [
    '/erp/dashboard',
    '/m/boss/tasks',
    '/admin-login',
    '/entry',
    '/',
  ]) {
    const response = await runRecoveryMiddleware(middleware, {
      url,
      accept: 'text/html',
    })
    assert.equal(response.nextCalled, true)
    assert.equal(response.headers.location, undefined)
  }
  for (const url of [
    '/__dev',
    '/__dev/',
    '/__dev/database-migration',
    '/__dev/api/database-migration/summary',
    '/src/index.jsx',
  ]) {
    const response = await runRecoveryMiddleware(middleware, {
      url,
      accept:
        url.startsWith('/__dev/api') || url.startsWith('/src')
          ? '*/*'
          : 'text/html',
    })
    assert.equal(response.nextCalled, true)
  }
  for (const url of ['/rpc/admin', '/templates', '/__dev/api/qa/testing']) {
    const response = await runRecoveryMiddleware(middleware, { url })
    assert.equal(response.statusCode, 503)
    assert.equal(
      response.headers[DEV_RUNTIME_RECOVERY_HEADER],
      DEV_DATABASE_MIGRATION_RECOVERY_ROUTE
    )
  }
})

test('前端已启动后停服会关闭业务，恢复必须由完整就绪检查显式解除', async () => {
  let online = true
  const recovery = createDevDatabaseMigrationRecoveryController({
    runtimeChecks: true,
    fetchImpl: async (url) => {
      if (!online) throw new Error('ECONNREFUSED private diagnostic')
      return new Response(url.endsWith('/readyz') ? 'ready' : 'ok')
    },
  })
  let middleware
  recovery.plugin.configureServer({
    middlewares: {
      use: (handler) => {
        middleware = handler
      },
    },
  })
  assert.equal(
    (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' })).nextCalled,
    true
  )
  online = false
  const offline = await runRecoveryMiddleware(middleware, { url: '/rpc/admin' })
  assert.equal(offline.statusCode, 503)
  assert.equal(
    offline.headers[DEV_RUNTIME_RECOVERY_HEADER],
    DEV_DATABASE_MIGRATION_RECOVERY_ROUTE
  )
  assert.doesNotMatch(offline.body, /ECONNREFUSED|private/u)
  online = true
  assert.equal(
    (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' })).statusCode,
    503
  )
  recovery.markRuntimeReady()
  assert.equal(
    (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' })).nextCalled,
    true
  )
})

test('数据库断连或就绪响应异常时关闭业务，恢复仍须完整预检', async (t) => {
  for (const [label, entryUrl, failure] of [
    [
      '状态读取',
      DEV_RUNTIME_STATUS_API_PATH,
      () => new Response('postgres not ready', { status: 503 }),
    ],
    ['业务请求', '/rpc/admin', () => new Response('ok')],
    [
      '业务页面',
      '/erp/dashboard',
      () => {
        throw new Error('private connection diagnostic')
      },
    ],
  ]) {
    await t.test(label, async () => {
      let ready = false
      let checksPass = false
      let checks = 0
      const recovery = createDevDatabaseMigrationRecoveryController({
        runtimeChecks: true,
        fetchImpl: async (url) => {
          if (url.endsWith('/healthz')) return new Response('ok')
          assert.equal(url, 'http://127.0.0.1:8300/readyz')
          return ready ? new Response('ready') : failure()
        },
        verifyReadiness: async () => {
          checks++
          if (!checksPass) throw new Error('private preflight diagnostic')
        },
      })
      let middleware
      recovery.plugin.configureServer({
        middlewares: {
          use: (handler) => {
            middleware = handler
          },
        },
      })
      const status = async () => {
        const response = await runRecoveryMiddleware(middleware, {
          url: DEV_RUNTIME_STATUS_API_PATH,
        })
        assert.doesNotMatch(response.body, /postgres|private|diagnostic/u)
        return JSON.parse(response.body).status
      }
      await runRecoveryMiddleware(middleware, {
        url: entryUrl,
        accept: 'text/html',
      })
      assert.equal(recovery.isActive(), true)
      assert.equal(await status(), 'blocked')
      assert.equal(checks, 0)
      assert.equal(
        (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' }))
          .statusCode,
        503
      )
      assert.equal(
        (
          await runRecoveryMiddleware(middleware, {
            url: DEV_DATABASE_MIGRATION_RECOVERY_ROUTE,
            accept: 'text/html',
          })
        ).nextCalled,
        true
      )
      ready = true
      assert.equal(await status(), 'blocked')
      checksPass = true
      assert.equal(await status(), 'ready')
      assert.equal(checks, 2)
      assert.equal(
        (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' }))
          .nextCalled,
        true
      )
    })
  }
})

test('只读状态等待完整启动证明，健康恢复不能跳过数据库或就绪检查，支持再次停服', async () => {
  let online = false
  let checksPass = false
  let checks = 0
  const recovery = createDevDatabaseMigrationRecoveryController({
    mode: 'database-migration',
    runtimeChecks: true,
    fetchImpl: async (url) => {
      if (!online) throw new Error('private backend diagnostic')
      return new Response(url.endsWith('/readyz') ? 'ready' : 'ok')
    },
    verifyReadiness: async () => {
      checks++
      if (!checksPass) throw new Error('private migration diagnostic')
    },
  })
  let middleware
  recovery.plugin.configureServer({
    middlewares: {
      use: (handler) => {
        middleware = handler
      },
    },
  })
  const status = async () => {
    const result = await runRecoveryMiddleware(middleware, {
      url: DEV_RUNTIME_STATUS_API_PATH,
    })
    assert.equal(result.statusCode, 200)
    assert.equal(result.headers['cache-control'], 'no-store')
    assert.doesNotMatch(result.body, /private|diagnostic/u)
    const data = JSON.parse(result.body)
    assert.equal(data.kind, DEV_RUNTIME_STATUS_KIND)
    return data.status
  }
  assert.equal(await status(), 'blocked')
  assert.equal(checks, 0)
  online = true
  assert.equal(await status(), 'blocked')
  assert.equal(
    (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' })).statusCode,
    503
  )
  checksPass = true
  assert.equal(await status(), 'ready')
  assert.equal(recovery.isActive(), false)
  assert.equal(
    (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' })).nextCalled,
    true
  )
  online = false
  assert.equal(
    (await runRecoveryMiddleware(middleware, { url: '/rpc/admin' })).statusCode,
    503
  )
  assert.equal(await status(), 'blocked')
  online = true
  assert.equal(await status(), 'ready')
  assert.equal(checks, 3)
})

test('并发状态检查共用完整预检，电脑和局域网手机均可读取，不接受写请求', async () => {
  let resolveProof
  let checks = 0
  const recovery = createDevDatabaseMigrationRecoveryController({
    mode: 'database-migration',
    runtimeChecks: true,
    fetchImpl: async (url) =>
      new Response(url.endsWith('/readyz') ? 'ready' : 'ok'),
    verifyReadiness: () => {
      checks++
      return new Promise((resolve) => {
        resolveProof = resolve
      })
    },
  })
  let middleware
  recovery.plugin.configureServer({
    middlewares: {
      use: (handler) => {
        middleware = handler
      },
    },
  })
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const denied = await runRecoveryMiddleware(middleware, {
      url: DEV_RUNTIME_STATUS_API_PATH,
      method,
    })
    assert.equal(denied.statusCode, 405)
  }
  assert.equal(checks, 0)
  const pending = Array.from({ length: 3 }, (_value, index) =>
    runRecoveryMiddleware(middleware, {
      url: DEV_RUNTIME_STATUS_API_PATH,
      ...(index === 0
        ? {
            host: '192.168.0.66:15295',
            remoteAddress: '192.168.0.2',
            fetchSite: 'same-origin',
          }
        : {}),
    })
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(checks, 1)
  assert.equal(recovery.isActive(), true)
  resolveProof()
  const results = await Promise.all(pending)
  assert.ok(
    results.every((result) => JSON.parse(result.body).status === 'ready')
  )
  assert.equal(recovery.isActive(), false)
})

test('并发业务读取共用健康与就绪检查，静态资源、仅前端调试和外部后端不检查', async () => {
  const resolveProbes = new Map()
  let calls = 0
  const recovery = createDevDatabaseMigrationRecoveryController({
    runtimeChecks: true,
    fetchImpl: (url) => {
      calls += 1
      return new Promise((resolve) => {
        resolveProbes.set(url, resolve)
      })
    },
  })
  let middleware
  recovery.plugin.configureServer({
    middlewares: {
      use: (handler) => {
        middleware = handler
      },
    },
  })
  assert.equal(
    (await runRecoveryMiddleware(middleware, { url: '/src/index.jsx' }))
      .nextCalled,
    true
  )
  assert.equal(
    (
      await runRecoveryMiddleware(middleware, {
        url: '/__dev/',
        accept: 'text/html',
      })
    ).nextCalled,
    true
  )
  assert.equal(calls, 0)
  const pending = ['/rpc/admin', '/rpc/workflow', '/rpc/customer_config'].map(
    (url) => runRecoveryMiddleware(middleware, { url })
  )
  assert.equal(calls, 2)
  resolveProbes.get('http://127.0.0.1:8300/healthz')(new Response('ok'))
  resolveProbes.get('http://127.0.0.1:8300/readyz')(new Response('ready'))
  assert.equal(
    (await Promise.all(pending)).every((response) => response.nextCalled),
    true
  )
  for (const options of [
    { runtimeChecks: false },
    { runtimeChecks: true, apiOrigin: 'https://example.com' },
  ]) {
    assert.equal(
      createDevDatabaseMigrationRecoveryController(options).plugin,
      null
    )
  }
})

test('服务未启动时 Vite 保留业务配置且自动化不打开浏览器，生产构建不安装恢复插件', async (t) => {
  const previousMode = process.env.ERP_DEV_RECOVERY_MODE
  const previousReason = process.env.ERP_DEV_RECOVERY_REASON
  t.after(() => {
    for (const [key, value] of [
      ['ERP_DEV_RECOVERY_MODE', previousMode],
      ['ERP_DEV_RECOVERY_REASON', previousReason],
    ]) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.ERP_DEV_RECOVERY_MODE = 'database-migration'
  process.env.ERP_DEV_RECOVERY_REASON = 'local_backend_unavailable'
  const configFactory = createERPViteConfig('desktop')
  const serve = await configFactory({ command: 'serve', mode: 'development' })
  const build = await configFactory({ command: 'build', mode: 'production' })
  assert.equal(serve.server.open, false)
  assert.equal(
    build.plugins.some(
      (plugin) => plugin.name === DEV_DATABASE_MIGRATION_RECOVERY_PLUGIN_NAME
    ),
    false
  )
})

test('日常验证路径只读，历史查询和独立授权入口继续各自校验', () => {
  const plugins = createDevWorkbenchServePlugins({ command: 'serve', mode: 'development', projectRoot: process.cwd() })
  const index = plugins.findIndex((entry) => entry.name === 'plush-dev-evidence-reads')
  assert(index > 0 && index < plugins.findIndex((entry) => entry.name === 'plush-dev-customer-import-dry-run-api'))
  let gate
  plugins[index].configureServer({ middlewares: { use(handler) { gate = handler } } })
  const check = (path, method) => {
    let status
    gate({ url: `/__dev/api/${path}`, method }, {
      writeHead(value) { status = value },
      end(body) { assert.equal(JSON.parse(body).status, 'blocked') },
    }, () => { status = 'next' })
    return status
  }
  for (const path of ['qa/testing/actions', 'qa/coverage/actions', 'qa/quality-gates/actions', 'qa/quality-gates/operations/123/cancel',
    'customer-import/dry-run', 'customer-config/drafts', 'customer-config/release-readiness', 'customer-config/runtime-manifest', 'delivery/actions', 'data-preparation/actions']) {
    assert.equal(check(path, 'POST'), 403, path)
  }
  for (const path of ['qa/testing/session?x=1', 'customer-config/session', 'delivery/session']) assert.equal(check(path, 'GET'), 403)
  for (const path of ['qa/testing/plan', 'qa/quality-gates', 'qa/coverage/snapshot', 'customer-config/operations', 'data-preparation/summary']) {
    assert.equal(check(path, 'GET'), 'next', path)
  }
  for (const path of ['product-change-records', 'database-migration/actions']) {
    assert.equal(check(path, 'POST'), 'next', path)
  }
})

test('首次匹配 API 才安装单个中间件，保留 Vite 上下文及路由边界', () => {
  let mounts = 0
  let handler
  const plugin = onFirstRequest('/__dev/api/qa/testing', {
    name: 'fixture',
    apply: 'serve',
    configureServer(server) {
      mounts++
      server.middlewares.use((request) => server.ssrLoadModule(request.url))
    },
  })
  assert.equal(plugin.apply, 'serve')
  plugin.configureServer({
    middlewares: { use(value) { handler = value } },
    ssrLoadModule(id) { return this.marker + id },
    marker: 'registered:',
  })
  assert.equal(handler({ url: '/__dev/api/qa/testing-other' }, {}, () => 'next'), 'next')
  assert.equal(mounts, 0)
  for (const suffix of ['', '/plan?mode=x']) {
    const url = `/__dev/api/qa/testing${suffix}`
    assert.equal(handler({ url }), `registered:${url}`)
  }
  assert.equal(mounts, 1)
})

test('读取合并不会保留错误、过期数据或失效前的在途结果', async (t) => {
  const cache = new Map()
  let now = 10
  t.mock.method(Date, 'now', () => now)
  const read = (load, version = 'a') => readThroughCache(cache, 'snapshot', 5000, load, { version })
  const old = Promise.withResolvers()
  const first = read(() => old.promise)
  assert.equal(read(assert.fail), first)
  cache.clear()
  assert.equal(await read(() => 2), 2)
  old.resolve(1)
  await first
  assert.equal(await read(assert.fail), 2)
  assert.equal(await read(() => 3, 'b'), 3)
  now += 5000
  await assert.rejects(read(() => Promise.reject(new Error('failed')), 'b'), /failed/u)
  assert.equal(await read(() => 4, 'b'), 4)
})
