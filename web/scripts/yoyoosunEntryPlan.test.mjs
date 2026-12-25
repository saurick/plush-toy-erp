import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import test from 'node:test'

import { loadDevPorts } from '../../scripts/dev-ports.mjs'
import { canListenOnPort, resolveWorkbenchDevPort, selectWebDevPort } from './localPort.mjs'
import { checkDevCustomerPackage } from './devCustomerEntry.mjs'
import { createViteChildEnvironment, parseStartWebDevArgs, runERPDevVite } from './startWebDev.mjs'
import {
  buildYoyoosunLocalEntryAudit,
  classifyAssetResponse,
  classifyCustomerConfigResponse,
  parseDarwinNetstatListener,
} from './yoyoosunLocalEntryAudit.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..', '..')
const webRoot = path.join(repoRoot, 'web')

test('日常前端和客户命令使用同一入口，独立控制台与临时验证互不占用', async () => {
  const ports = loadDevPorts(repoRoot)
  assert.equal(ports.web, ports.auxStart)
  assert.equal(resolveWorkbenchDevPort(ports), ports.web + 2)
  const daily = parseStartWebDevArgs([], {})
  const fixed = parseStartWebDevArgs(['--local'], { CODEX_CI: '1' })
  assert.deepEqual(fixed, daily)
  assert.equal(await selectWebDevPort({ ports, isolated: daily.isolated, env: {} }), ports.web)
  const { scripts } = JSON.parse(readFileSync(path.join(webRoot, 'package.json'), 'utf8'))
  for (const command of ['start', 'start:yoyoosun', 'restart', 'stop']) {
    const [runtime, ...args] = scripts[command].split(' ')
    assert.equal(runtime, 'node')
    const result = spawnSync(process.execPath, [...args, '--print-plan'], {
      cwd: webRoot,
      encoding: 'utf8',
      env: { ...process.env, CODEX_THREAD_ID: '', CODEX_CI: '', PORT: '', ERP_VITE_PORT: '', ERP_CUSTOMER_KEY: '', ERP_DEV_CUSTOMER_KEY: '' },
    })
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /customer=yoyoosun/u)
    assert.match(result.stdout, new RegExp(`url=http://localhost:${ports.web}/erp`, 'u'))
    assert.doesNotMatch(result.stdout, /:5175\b/u)
  }
})

test('customer development entry carries the resolved read credential through the shared Vite environment', () => {
  const credential = { source: 'file', token: 'fixture-read-only-token' }
  let captured
  const result = runERPDevVite(
    {
      customer: 'yoyoosun',
      viteArgs: [],
      port: '15200',
      apiOrigin: 'http://127.0.0.1:8300',
      signature: 'fixture-signature',
    },
    { apiOrigin: 'http://127.0.0.1:8300' },
    credential,
    {
      env: { PLUSH_GITLAB_READ_TOKEN_FILE: '/fixture/protected-token' },
      run(args, startup, gitlabCredential, env) {
        captured = {
          args,
          gitlabCredential,
          env: createViteChildEnvironment({
            ...startup,
            gitlabCredential,
            env,
          }),
        }
        return 0
      },
    }
  )
  assert.equal(result, 0)
  assert.equal(captured.gitlabCredential, credential)
  assert.deepEqual(captured.args, [])
  assert.equal(captured.env.PLUSH_GITLAB_READ_TOKEN, credential.token)
  assert.equal(
    Object.hasOwn(captured.env, 'PLUSH_GITLAB_READ_TOKEN_FILE'),
    false
  )
  assert.equal(captured.env.ERP_DEV_CUSTOMER_KEY, 'yoyoosun')
  assert.equal(captured.env.ERP_VITE_PORT, '15200')
  assert.equal(captured.env.ERP_DEV_START_SIGNATURE, 'fixture-signature')
})

test('macOS listener lookup reads process identity without filesystem scans', () => {
  const output = [
    'Active Internet connections (including servers)',
    'tcp4 0 0 *.15200 *.* LISTEN 0 0 131072 131072 node:93050 00100 00000106',
    'tcp4 0 0 127.0.0.1.15201 *.* LISTEN 0 0 131072 131072 Code Helper:3586 00100 00000106',
  ].join('\n')

  assert.deepEqual(parseDarwinNetstatListener(output, '15200'), {
    listening: true,
    pid: '93050',
    command: 'node',
  })
  assert.deepEqual(parseDarwinNetstatListener(output, '15201'), {
    listening: true,
    pid: '3586',
    command: 'Code Helper',
  })
  assert.deepEqual(parseDarwinNetstatListener(output, '15202'), {
    listening: false,
    pid: '',
    command: '',
  })
})

function runScript(scriptName, env = {}) {
  return spawnSync(
    process.execPath,
    [
      path.join(webRoot, 'scripts', scriptName),
      '--print-plan',
      '--port',
      '15288',
      '--api-origin',
      'http://127.0.0.1:8300',
    ],
    {
      cwd: webRoot,
      encoding: 'utf8',
      env: {
        ...process.env,
        ERP_CUSTOMER_KEY: '',
        PORT: '',
        API_ORIGIN: '',
        ERP_FRONTEND_ONLY: '',
        ...env,
      },
    }
  )
}

function assertCommonYoyoosunPlan(output, label) {
  assert.match(output, new RegExp(`\\[${label}\\] customer=yoyoosun`, 'u'))
  assert.match(output, new RegExp(`\\[${label}\\] port=\\d+`, 'u'))
  assert.match(
    output,
    new RegExp(`\\[${label}\\] url=http://localhost:\\d+/erp`, 'u')
  )
  assert.match(
    output,
    new RegExp(`\\[${label}\\] backend=http://127\\.0\\.0\\.1:8300`, 'u')
  )
  assert.match(
    output,
    new RegExp(
      `\\[${label}\\] customer_config publish/activate is not executed`,
      'u'
    )
  )
  assert.match(
    output,
    new RegExp(
      `\\[${label}\\] verify customer config: curl -fsS http://localhost:\\d+/customer-config\\.js \\| grep -E '"\\?customerKey"\\?: "yoyoosun"'`,
      'u'
    )
  )
  assert.match(
    output,
    new RegExp(
      `\\[${label}\\] verify customer asset: curl -fsSI http://localhost:\\d+/customer-assets/yoyoosun/favicon-yoyoosun\\.svg \\| grep -i 'content-type: image/svg\\+xml'`,
      'u'
    )
  )
}

async function findConsecutiveFreePortPair(
  startPort = 15280,
  maxProbeCount = 19
) {
  for (let offset = 0; offset < maxProbeCount; offset += 1) {
    const port = startPort + offset
    if ((await canListenOnPort(port)) && (await canListenOnPort(port + 1))) {
      return port
    }
  }

  throw new Error(
    `no consecutive free ports found from ${startPort} within ${maxProbeCount} ports`
  )
}

test('start:yoyoosun print-plan describes dev injection without publishing customer config', () => {
  const result = runScript('startWebDev.mjs')

  assert.equal(result.status, 0, result.stderr)
  assertCommonYoyoosunPlan(result.stdout, 'start-yoyoosun')
  assert.match(result.stdout, /mode=vite dev server with HMR/u)
  assert.match(
    result.stdout,
    /reuse a matching instance or automatically replace an outdated Vite from this workspace/u
  )
  assert.match(
    result.stdout,
    /preflight=database migration \+ backend health\/ready; recoverable local blockers open the restricted migration page/u
  )
  assert.match(result.stdout, /ERP_DEV_CUSTOMER_KEY=yoyoosun/u)
  assert.match(
    result.stdout,
    /\[start-yoyoosun\] desktop fallback=same-key builtin RBAC is local preview only; customer business pages still require an active revision/u
  )
  assert.match(result.stdout, /make dev_restart/u)
  assert.match(result.stdout, /local default=yoyoosun/u)
  assert.match(result.stdout, /local-test gate enabled/u)
  assert.match(result.stdout, /explicit demo override remains available/u)
  assert.match(
    result.stdout,
    /\/__dev\/customer-config\?customer=yoyoosun&view=import/u
  )
  assert.doesNotMatch(result.stdout, /action=test-apply|apply explicitly/u)
  assert.match(result.stdout, /ERP_VITE_PORT=\d+/u)
  assert.match(result.stdout, /pnpm start --local/u)
})

test('managed yoyoosun entrypoints reject ports outside the plush auxiliary block', () => {
  for (const scriptName of ['startWebDev.mjs', 'previewYoyoosun.mjs']) {
    const result = spawnSync(
      process.execPath,
      [
        path.join(webRoot, 'scripts', scriptName),
        '--print-plan',
        '--port',
        '5177',
      ],
      {
        cwd: webRoot,
        encoding: 'utf8',
        env: { ...process.env, PORT: '', API_ORIGIN: '' },
      }
    )
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /must be inside 15200-15299/u)
  }
})

test('customer restart keeps the requested occupied port and print-plan never stops it', async (t) => {
  const port = await findConsecutiveFreePortPair()
  const server = net.createServer()
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const result = spawnSync(
    process.execPath,
    [
      path.join(webRoot, 'scripts/startWebDev.mjs'),
      '--restart',
      '--print-plan',
      '--port',
      String(port),
    ],
    { cwd: webRoot, encoding: 'utf8' }
  )
  assert.equal(result.status, 0, result.stderr)
  assert.match(
    result.stdout,
    new RegExp(`\\[start-yoyoosun\\] port=${port}\\n`, 'u')
  )
  assert.equal(await canListenOnPort(port), false)
})

test('start:yoyoosun statically verifies the dev customer config and public asset sources', () => {
  const result = checkDevCustomerPackage('yoyoosun', repoRoot)
  assert.equal(result.customerKey, 'yoyoosun')
  assert.match(result.configPath, /customer-config\.example\.js$/u)
  assert.match(result.faviconPath, /favicon-yoyoosun\.svg$/u)
})

test('start:yoyoosun ignores ambient frontend-only environment state', () => {
  const result = runScript('startWebDev.mjs', {
    ERP_FRONTEND_ONLY: '1',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(
    result.stdout,
    /preflight=database migration \+ backend health\/ready; recoverable local blockers open the restricted migration page/u
  )
  assert.doesNotMatch(result.stdout, /frontend-only/u)
})

test('preview:yoyoosun print-plan describes static package injection without publishing customer config', () => {
  const result = runScript('previewYoyoosun.mjs')

  assert.equal(result.status, 0, result.stderr)
  assertCommonYoyoosunPlan(result.stdout, 'preview-yoyoosun')
  assert.match(result.stdout, /pnpm build:all/u)
  assert.match(
    result.stdout,
    /apply-customer-web-config\.mjs --customer yoyoosun/u
  )
  assert.match(
    result.stdout,
    /APP_ID=desktop PORT=\d+ API_ORIGIN=http:\/\/127\.0\.0\.1:8300 pnpm serve:prod/u
  )
})

test('start:yoyoosun keeps an occupied port; only static preview selects another port', async () => {
  const occupiedPort = await findConsecutiveFreePortPair()
  const server = net.createServer()

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(occupiedPort, '0.0.0.0', resolve)
  })

  try {
    const runAtOccupiedPort = (scriptName) =>
      spawnSync(
        process.execPath,
        [
          path.join(webRoot, 'scripts', scriptName),
          '--print-plan',
          '--port',
          String(occupiedPort),
          '--api-origin',
          'http://127.0.0.1:8300',
        ],
        {
          cwd: webRoot,
          encoding: 'utf8',
          env: {
            ...process.env,
            ERP_CUSTOMER_KEY: '',
            PORT: '',
            API_ORIGIN: '',
          },
        }
      )

    const start = runAtOccupiedPort('startWebDev.mjs')
    assert.equal(start.status, 0, start.stderr)
    assert.match(start.stdout, new RegExp(`\\[start-yoyoosun\\] port=${occupiedPort}\\n`, 'u'))
    assert.match(start.stdout, /port policy=fixed; reuse a matching instance/u)
    assert.doesNotMatch(start.stdout, /using 152\d+/u)

    const preview = runAtOccupiedPort('previewYoyoosun.mjs')
    assert.equal(preview.status, 0, preview.stderr)
    assert.match(
      preview.stdout,
      new RegExp(
        `\\[preview-yoyoosun\\] requested port ${occupiedPort} is occupied; using ${occupiedPort + 1}`,
        'u'
      )
    )
    assert.equal(await canListenOnPort(occupiedPort), false)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('audit:yoyoosun-entry classifies product core, other app fallback, and yoyoosun injection', async () => {
  assert.deepEqual(
    classifyCustomerConfigResponse({
      ok: true,
      status: 200,
      contentType: 'text/javascript',
      body: 'window.__PLUSH_ERP_CUSTOMER_CONFIG__ = Object.freeze({ customerKey: "yoyoosun" })',
    }),
    {
      status: 'yoyoosun_config',
      matchedCustomer: true,
      reason: 'customerKey=yoyoosun',
    }
  )
  assert.equal(
    classifyCustomerConfigResponse({
      ok: true,
      status: 200,
      contentType: 'text/javascript',
      body: 'window.__PLUSH_ERP_CUSTOMER_CONFIG__ = window.__PLUSH_ERP_CUSTOMER_CONFIG__ || null',
    }).status,
    'product_core_placeholder'
  )
  assert.equal(
    classifyCustomerConfigResponse({
      ok: true,
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Other App</title>',
    }).status,
    'html_fallback'
  )
  assert.deepEqual(
    classifyAssetResponse({
      ok: true,
      status: 200,
      contentType: 'image/svg+xml',
    }),
    {
      status: 'yoyoosun_asset',
      matchedCustomerAsset: true,
      reason: 'content-type=image/svg+xml',
    }
  )

  const report = await buildYoyoosunLocalEntryAudit(
    {
      ports: ['15201', '15203', '15200'],
      backendHealthURL: 'http://127.0.0.1:8300/healthz',
    },
    {
      getPortProcess: async (port) => ({
        listening: true,
        pid: `pid-${port}`,
        command: `vite-${port}`,
        cwd:
          port === '15203'
            ? path.resolve(repoRoot, '..', 'openai-oauth-api-service', 'web')
            : webRoot,
      }),
      fetchText: async (url) => {
        if (url.endsWith('/healthz')) {
          return {
            ok: true,
            status: 200,
            contentType: 'text/plain',
            body: 'ok',
          }
        }
        if (url.includes(':15200/')) {
          return {
            ok: true,
            status: 200,
            contentType: 'text/javascript',
            body: 'window.__PLUSH_ERP_CUSTOMER_CONFIG__ = Object.freeze({ customerKey: "yoyoosun" })',
          }
        }
        if (url.includes(':15201/')) {
          return {
            ok: true,
            status: 200,
            contentType: 'text/javascript',
            body: 'window.__PLUSH_ERP_CUSTOMER_CONFIG__ = window.__PLUSH_ERP_CUSTOMER_CONFIG__ || null',
          }
        }
        return {
          ok: true,
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><title>OpenAI OAuth API Service</title>',
        }
      },
      fetchHead: async (url) => ({
        ok: true,
        status: 200,
        contentType: url.includes(':15200/')
          ? 'image/svg+xml'
          : 'text/html; charset=utf-8',
        body: '',
      }),
    }
  )

  assert.equal(report.scope, 'yoyoosun-local-entry-audit')
  assert.equal(report.readOnly, true)
  assert.equal(report.writesDatabase, false)
  assert.equal(report.writesReport, false)
  assert.equal(report.callsJSONRPC, false)
  assert.equal(report.readsSecrets, false)
  assert.deepEqual(report.summary.yoyoosunPorts, ['15200'])
  assert.deepEqual(report.summary.productCorePlaceholderPorts, ['15201'])
  assert.deepEqual(report.summary.htmlFallbackPorts, ['15201', '15203'])
  assert(report.notProvenByThisAudit.includes('real login'))
  assert(
    report.notProvenByThisAudit.includes(
      'customer_config.get_effective_session source'
    )
  )
})

test('audit:yoyoosun-entry checks the ERP site and nearby ports, excluding the workbench', async () => {
  const report = await buildYoyoosunLocalEntryAudit(
    {
      backendHealthURL: 'http://127.0.0.1:8300/healthz',
    },
    {
      getPortProcess: async (port) => ({
        listening: false,
        pid: '',
        command: '',
        cwd: `mock-${port}`,
      }),
      fetchText: async (url) => {
        if (url.endsWith('/healthz')) {
          return {
            ok: true,
            status: 200,
            contentType: 'text/plain',
            body: 'ok',
          }
        }
        return {
          ok: false,
          status: 0,
          contentType: '',
          body: '',
        }
      },
      fetchHead: async () => ({
        ok: false,
        status: 0,
        contentType: '',
        body: '',
      }),
    }
  )

  assert.deepEqual(report.summary.checkedPorts, [
    '15200',
    '15201',
    '15203',
    '15204',
  ])
})

test('audit:yoyoosun-entry CLI rejects backend health URLs with credentials', () => {
  const result = spawnSync(
    process.execPath,
    [
      path.join(webRoot, 'scripts/yoyoosunLocalEntryAudit.mjs'),
      '--backend-health-url',
      'http://demo:secret@127.0.0.1:8300/healthz',
    ],
    {
      cwd: webRoot,
      encoding: 'utf8',
    }
  )

  assert.equal(result.status, 1)
  assert.match(result.stderr, /must not include username or password/u)
})

test('audit:yoyoosun-entry help documents current default port range', () => {
  const result = spawnSync(
    process.execPath,
    [path.join(webRoot, 'scripts/yoyoosunLocalEntryAudit.mjs'), '--help'],
    {
      cwd: webRoot,
      encoding: 'utf8',
    }
  )

  assert.equal(result.status, 0)
  assert.match(
    result.stdout,
    /--ports 15200,15201,15203,15204/u
  )
  assert.match(
    result.stdout,
    /--report output\/yoyoosun-local-entry-audit\.json/u
  )
})

test('audit:yoyoosun-entry CLI can write a local no-write report outside release evidence', () => {
  const reportPath = path.join(
    repoRoot,
    'output',
    'yoyoosun-entry-audit-test.json'
  )
  rmSync(reportPath, { force: true })

  const result = spawnSync(
    process.execPath,
    [
      path.join(webRoot, 'scripts/yoyoosunLocalEntryAudit.mjs'),
      '--ports',
      '51980',
      '--backend-health-url',
      'http://localhost:51981/healthz',
      '--report',
      'output/yoyoosun-entry-audit-test.json',
      '--json',
    ],
    {
      cwd: webRoot,
      encoding: 'utf8',
    }
  )
  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  const stdoutReport = JSON.parse(result.stdout)

  assert.equal(result.status, 0, result.stderr)
  assert.match(
    result.stderr,
    /report written: output\/yoyoosun-entry-audit-test\.json/u
  )
  assert.equal(report.scope, 'yoyoosun-local-entry-audit')
  assert.equal(report.readOnly, true)
  assert.equal(report.writesDatabase, false)
  assert.equal(report.writesReport, true)
  assert.equal(report.callsJSONRPC, false)
  assert.equal(report.readsSecrets, false)
  assert.deepEqual(stdoutReport.summary.checkedPorts, ['51980'])

  rmSync(reportPath, { force: true })
})

test('audit:yoyoosun-entry CLI refuses writing reports into deployments evidence', () => {
  const result = spawnSync(
    process.execPath,
    [
      path.join(webRoot, 'scripts/yoyoosunLocalEntryAudit.mjs'),
      '--report',
      'deployments/yoyoosun/evidence/releases/2026-06-29/yoyoosun-entry-audit.json',
    ],
    {
      cwd: webRoot,
      encoding: 'utf8',
    }
  )

  assert.equal(result.status, 1)
  assert.match(result.stderr, /must not be inside deployments evidence/u)
})

test('package scripts expose yoyoosun local entry audit', () => {
  const packageJson = JSON.parse(
    readFileSync(path.join(webRoot, 'package.json'), 'utf8')
  )

  assert.equal(
    packageJson.scripts['audit:yoyoosun-entry'],
    'node ./scripts/yoyoosunLocalEntryAudit.mjs'
  )
})
