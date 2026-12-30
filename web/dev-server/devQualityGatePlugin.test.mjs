import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadConfigFromFile } from 'vite'
import { assertRetiredEndpoints } from './evidenceRead.test-support.mjs'
import { normalizeDevQualityGateSummary } from '../src/dev-workbench/config/devQualityGates.mjs'

import { createDevQualityGateMiddleware, createDevQualityGatePlugin, createDevQualityGateService, resolveDevQualityGateEnvironment } from './devQualityGatePlugin.mjs'

const REPOSITORY = Object.freeze({
  commit: 'a'.repeat(40),
  dirty: true,
  fingerprint: 'b'.repeat(64),
})
const DATABASE_ENV = Object.freeze({
  PATH: '/usr/local/bin',
  DISPOSABLE_DATABASE_BASE_URL:
    'postgres://tester:local-fixture@127.0.0.1:55433/postgres?sslmode=disable',
})

function middlewareResponse() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    end(body) {
      this.body = String(body)
    },
  }
}

function middlewareRequest({ body = '', headers = {}, method, url }) {
  const request = Readable.from(body ? [body] : [])
  request.method = method
  request.url = url
  request.headers = { host: '127.0.0.1:5175', ...headers }
  request.socket = { remoteAddress: '127.0.0.1' }
  return request
}

async function project(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'plush-quality-plugin-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

function formalReceipt(profile = 'strict') {
  const stages = profile === 'strict' ? ['strict_profile', 'web'] : ['web']
  return {
    profile,
    gate: profile,
    status: 'passed',
    gitCommit: REPOSITORY.commit,
    treeState: 'dirty',
    startedAt: '2026-08-09T10:00:00.000Z',
    finishedAt: '2026-08-09T10:00:02.000Z',
    durationMs: 2000,
    executed: 12,
    passed: 12,
    failed: 0,
    skipped: 0,
    environmentFingerprint: 'c'.repeat(64),
    metrics: {
      stageTimings: stages.map((id, index) => ({
        id,
        label: id === 'web' ? 'Web 测试与构建' : '严格门禁配置',
        status: 'passed',
        durationMs: index + 1,
      })),
      bottleneckStageId: 'web',
    },
  }
}

test('quality gate environment prefers an explicit loopback base and otherwise probes managed Docker', async () => {
  let probes = 0
  const explicit = await resolveDevQualityGateEnvironment({
    env: DATABASE_ENV,
    probeManagedDatabase: () => {
      probes += 1
      return { ready: true, message: 'must not run' }
    },
  })
  assert.equal(explicit.mode, 'explicit')
  assert.equal(explicit.disposableDatabaseReady, true)
  assert.equal(probes, 0)

  const managed = await resolveDevQualityGateEnvironment({
    env: {},
    projectRoot: '/repo',
    probeManagedDatabase: ({ repoRoot }) => {
      probes += 1
      assert.equal(repoRoot, '/repo')
      return { ready: true, message: '运行时自动创建并清理隔离数据库' }
    },
  })
  assert.equal(managed.mode, 'managed')
  assert.equal(managed.disposableDatabaseReady, true)
  assert.equal(probes, 1)

  const bounded = await resolveDevQualityGateEnvironment({
    env: {},
    probeManagedDatabase: () => ({ ready: true, message: 'x'.repeat(201) }),
  })
  assert.equal(bounded.message, '本机托管一次性数据库环境已就绪')
})

test('quality gate summary distinguishes a current failed receipt from an old result', async (t) => {
  const root = await project(t)
  const cleanRepository = {
    ...REPOSITORY,
    dirty: false,
    fingerprint: 'd'.repeat(64),
  }
  const failedReceipt = {
    ...formalReceipt('strict'),
    status: 'failed',
    treeState: 'clean',
    passed: 11,
    failed: 1,
  }
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    readRepositoryState: async () => cleanRepository,
    readReceipt: (profile) => (profile === 'strict' ? failedReceipt : null),
  })

  const summary = await service.summary()
  assert.equal(summary.proofs.strict.current, true)
  assert.equal(summary.proofs.strict.status, 'failed')
  assert.equal(summary.proofs.strict.releaseEligible, false)
  assert.equal(summary.proofs.strict.reused, false)
  assert.equal(summary.status.title, '当前工作区严格门禁未通过')
  assert.match(summary.status.recommendation, /Codex.*首个失败阶段.*复验/u)
  assert.doesNotMatch(summary.status.title, /旧版本/u)
})

test('quality gate summary reuses only a passed receipt for the current clean SHA', async (t) => {
  const root = await project(t)
  const cleanRepository = {
    ...REPOSITORY,
    dirty: false,
    fingerprint: 'd'.repeat(64),
  }
  const passedReceipt = {
    ...formalReceipt('strict'),
    treeState: 'clean',
  }
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    readRepositoryState: async () => cleanRepository,
    readReceipt: (profile) => (profile === 'strict' ? passedReceipt : null),
  })

  const summary = await service.summary()
  assert.equal(summary.proofs.strict.current, true)
  assert.equal(summary.proofs.strict.releaseEligible, false)
  assert.equal(summary.proofs.strict.reused, true)
  assert.equal(summary.status.tone, 'success')
  assert.equal('serverEvidence' in normalizeDevQualityGateSummary(summary), false)
})

test('quality gate never promotes a local receipt without GitLab CI exact-SHA evidence', async (t) => {
  const root = await project(t)
  const cleanRepository = {
    ...REPOSITORY,
    dirty: false,
    fingerprint: 'd'.repeat(64),
  }
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    readRepositoryState: async () => cleanRepository,
    readReceipt: (profile) =>
      profile === 'strict'
        ? { ...formalReceipt('strict'), treeState: 'clean' }
        : null,
  })

  const summary = await service.summary()
  assert.equal(summary.proofs.strict.releaseEligible, false)
  assert.equal(summary.status.releaseEligible, false)
  assert.equal(summary.status.tone, 'success')
  assert.match(summary.status.title, /工作区严格门禁已通过/u)
})

test('quality gate summary keeps current proof authoritative when rerun environment is unavailable', async (t) => {
  const root = await project(t)
  const cleanRepository = {
    ...REPOSITORY,
    dirty: false,
    fingerprint: 'd'.repeat(64),
  }
  const passedReceipt = {
    ...formalReceipt('strict'),
    treeState: 'clean',
  }
  const service = createDevQualityGateService({
    projectRoot: root,
    env: {},
    probeManagedDatabase: () => ({
      ready: false,
      message: '本机 Docker 服务尚未就绪',
    }),
    readRepositoryState: async () => cleanRepository,
    readReceipt: (profile) => (profile === 'strict' ? passedReceipt : null),
  })

  const summary = await service.summary()
  assert.equal(summary.environment.disposableDatabaseReady, false)
  assert.equal(summary.status.tone, 'success')
  assert.match(summary.status.title, /工作区严格门禁已通过/u)
})

test('browser environment reads only bounded local reports and never returns scenario details', async (t) => {
  const root = await project(t)
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    readRepositoryState: async () => REPOSITORY,
  })
  const read = async () => normalizeDevQualityGateSummary(await service.summary()).browserEnvironment
  const first = await read()
  assert.equal(first.chromeRun, null)
  assert.equal(first.chromiumRun, null)
  assert.equal(first.installedPlaywright, null)
  const installed = path.join(root, 'web/node_modules/playwright')
  const dir = path.join(root, 'web/output/playwright')
  const defaultFolder = path.join(dir, 'style-l1')
  const chromeFolder = path.join(dir, 'style-l1-chrome')
  const file = path.join(defaultFolder, 'scenario-results.json')
  await mkdir(installed, { recursive: true })
  await mkdir(defaultFolder, { recursive: true })
  await mkdir(chromeFolder)
  await writeFile(path.join(installed, 'package.json'), '{"version":"1.61.0"}')
  const row = {
    browser: 'chromium',
    browserVersion: first.chromiumVersion,
    playwrightVersion: first.playwrightVersion,
    name: 'private-scenario',
    status: 'passed',
    selectedCount: 2,
    recordedAt: '2026-12-01T01:02:03.000Z',
  }
  const save = (rows) => writeFile(file, JSON.stringify(rows))
  await save([row])
  await writeFile(path.join(chromeFolder, 'scenario-results.json'), JSON.stringify([
    { ...row, browser: 'chrome', status: 'failed', error: 'private-message', selectedCount: 1 },
  ]))
  const current = await read()
  assert.equal(current.installedPlaywright, '1.61.0')
  assert.deepEqual(current.chromiumRun, {
    browserVersion: row.browserVersion,
    playwrightVersion: row.playwrightVersion,
    selectedCount: 2,
    passed: 1,
    failed: 0,
    recordedAt: row.recordedAt,
  })
  assert.equal(current.chromeRun.failed, 1)
  assert.doesNotMatch(JSON.stringify(current), /private-|node_modules|output/u)
  await save([row, { ...row, name: 'second' }])
  assert.equal((await read()).chromiumRun.passed, 2)
  for (const rows of [[], [row, row], [{ ...row, browser: 'chrome' }], [{ ...row, recordedAt: undefined }],
    [{ ...row, browserVersion: 'private-message' }], [{ ...row, status: 'skipped' }]]) {
    await save(rows)
    assert.equal((await read()).chromiumRun, 'invalid')
  }
  await writeFile(file, 'x'.repeat(4 * 1024 * 1024 + 1))
  assert.equal((await read()).chromiumRun, 'invalid')
  await rm(file)
  assert.equal((await read()).chromiumRun, null)
  await symlink(path.join(chromeFolder, 'scenario-results.json'), file)
  assert.equal((await read()).chromiumRun, 'invalid')
})

test('quality gate middleware is loopback-only and plugin remains serve-only', async () => {
  const middleware = createDevQualityGateMiddleware({
    service: { summary: async () => ({ status: 'ok' }) },
  })
  const response = middlewareResponse()
  await middleware(
    {
      method: 'GET',
      url: '/__dev/api/qa/quality-gates',
      headers: { host: '127.0.0.1:5175' },
      socket: { remoteAddress: '10.0.0.2' },
    },
    response,
    assert.fail
  )
  assert.equal(response.statusCode, 403)
  assert.equal(createDevQualityGatePlugin().name, 'plush-dev-quality-gates')
  assert.equal(createDevQualityGatePlugin().apply, 'serve')
})

test('quality gate summary remains available after retiring the source-only test directory', async () => {
  let reads = 0
  const middleware = createDevQualityGateMiddleware({
    service: {
      async summary() {
        reads++
        return { status: 'ok' }
      },
    },
  })
  const base = '/__dev/api/qa/quality-gates'
  const retired = middlewareResponse()
  await middleware(middlewareRequest({ method: 'GET', url: `${base}/test-directory` }), retired, () => assert.fail('expected a quality API response'))
  assert.equal(retired.statusCode, 405)
  assert.equal(JSON.parse(retired.body).status, 'failed')
  assert.equal(reads, 0)

  const summary = middlewareResponse()
  await middleware(middlewareRequest({ method: 'GET', url: base }), summary, () => assert.fail('expected the quality summary'))
  assert.equal(summary.statusCode, 200)
  assert.deepEqual(JSON.parse(summary.body), { status: 'ok' })
  assert.equal(reads, 1)
})

test('Vite development config registers the quality gate plugin', async () => {
  const webRoot = fileURLToPath(new URL('../', import.meta.url))
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development' },
    path.join(webRoot, 'vite.config.mjs'),
    webRoot
  )
  assert(loaded)
  assert(
    loaded.config.plugins.some(
      (plugin) => plugin.name === 'plush-dev-quality-gates'
    )
  )
})

test('retired endpoints deny even same-origin requests without reading a body', async () => {
  await assertRetiredEndpoints(createDevQualityGateMiddleware, [
    '/__dev/api/qa/quality-gates/session',
    '/__dev/api/qa/quality-gates/actions',
    '/__dev/api/qa/quality-gates/operations/123e4567-e89b-42d3-a456-426614174000/cancel',
  ])
})

test('governance, gaps and operation queries retain validated read parameters', async () => {
  const service = {
    governance: (options) => options,
    gaps: (options) => options,
    readOperation: (id) => ({ id }),
  }
  const handler = createDevQualityGateMiddleware({ service })
  const query = async (suffix, method = 'GET') => {
    const response = middlewareResponse()
    const url = `/__dev/api/qa/quality-gates/${suffix}`
    await handler(middlewareRequest({ method, url }), response, assert.fail)
    return { code: response.statusCode, body: JSON.parse(response.body) }
  }
  assert.deepEqual((await query('governance?filter=all&q=scope')).body, { filter: 'all', q: 'scope' })
  assert.deepEqual((await query('gaps?range=staged&risk=high')).body, { range: 'staged', risk: 'high' })
  const id = '123e4567-e89b-42d3-a456-426614174000'
  assert.deepEqual((await query(`operations/${id}`)).body.operation, { id })
  for (const invalid of ['governance?q=one&q=two', 'gaps?range=other', 'gaps?command=run']) {
    assert.equal((await query(invalid)).code, 400)
  }
})
