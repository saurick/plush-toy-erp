import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadConfigFromFile } from 'vite'
import { CI_STRICT_JOB_NAMES } from '../../scripts/qa/ci-quality-shard.mjs'
import { createGitlabDeliveryProvider } from '../../scripts/deploy/gitlab-delivery-provider.mjs'
import { normalizeDevQualityGateSummary } from '../src/dev-workbench/config/devQualityGates.mjs'

import {
  DEV_QUALITY_GATE_SERVER_EVIDENCE_KIND,
  QUALITY_GATE_TIMEOUT_MS,
  buildDevQualityGateCommand,
  captureDevQualityGateServerEnvironment,
  createDevQualityGateMiddleware,
  createDevQualityGatePlugin,
  createDevQualityGateService,
  projectDevQualityGateServerEvidence,
  loadDevQualityGateServerEvidence,
  resolveDevQualityGateEnvironment,
  validateDevQualityGateAction,
  validateDevQualityGateCancel,
} from './devQualityGatePlugin.mjs'

const ID = '123e4567-e89b-42d3-a456-426614174000'
const ID_TWO = '123e4567-e89b-42d3-a456-426614174001'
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

function deferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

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

test('quality gate action accepts only fixed full or strict intent', () => {
  const action = {
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  }
  assert.equal(validateDevQualityGateAction(action), action)
  assert.equal(
    validateDevQualityGateCancel({ action: 'cancel' }).action,
    'cancel'
  )
  assert.throws(() =>
    validateDevQualityGateAction({
      ...action,
      command: 'bash arbitrary.sh',
    })
  )
  for (const payload of [
    { ...action.payload, profile: 'shell' },
    { ...action.payload, path: '/tmp/run' },
    { ...action.payload, env: { TOKEN: 'value' } },
    { ...action.payload, gitRef: 'main' },
    { ...action.payload, dsn: 'database' },
  ]) {
    assert.throws(() =>
      validateDevQualityGateAction({ action: 'run', payload })
    )
  }
})

test('quality gate projects GitLab exact-SHA CI separately from local dirty state', () => {
  const names = [
    'plan',
    'prepare',
    'quality_static',
    'quality_node_release_preflight_a',
    'quality_node_release_preflight_b',
    'quality_node_release_a',
    'quality_node_release_b',
    'quality_node_release_c',
    'quality_node_core',
    'quality_resource_contract_a',
    'quality_resource_contract_b',
    'quality_resource_runtime_a',
    'quality_resource_runtime_b',
    'quality_web_checks',
    'quality_web_build',
    'quality_server_schema',
    'quality_server_upgrade',
    'quality_server_test_build',
    'quality_server_critical_postgres',
    'quality_browser 1/2',
    'quality_node',
    'quality_web',
    'quality_server',
    'quality_resource',
    'quality_browser 2/2',
    'quality_security',
    'quality_aggregate',
    'CI Gate',
  ]
  const evidence = projectDevQualityGateServerEvidence(
    {
      schemaVersion: 'plush.delivery-pipeline-timings/v1',
      runs: [
        {
          id: 91,
          attempt: 17,
          workflow: 'ci',
          event: 'push',
          status: 'completed',
          conclusion: 'success',
          gitSha: REPOSITORY.commit,
          createdAt: '2026-08-29T01:00:00.000Z',
          queueMs: 3000,
          durationMs: 420000,
          finishedAt: '2026-08-29T01:07:00.000Z',
          url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/91',
          jobs: [
            {
              id: 50,
              name: 'quality_node_release_preflight_a',
              status: 'completed',
              conclusion: 'failure',
              durationMs: 90_000,
              queueMs: 800,
            },
            ...names.map((name, index) => ({
              id: index + 100,
              name,
              status: 'completed',
              conclusion: 'success',
              durationMs: (index + 1) * 1000,
              queueMs: (index + 1) * 100,
            })),
          ],
        },
      ],
    },
    REPOSITORY
  )
  assert.equal(evidence.kind, DEV_QUALITY_GATE_SERVER_EVIDENCE_KIND)
  assert.equal(evidence.status, 'passed')
  assert.equal(evidence.current, true)
  assert.equal(evidence.coversWorkingTree, false)
  assert.equal(evidence.jobs.length, names.length)
  assert.equal(evidence.jobGuides.length, names.length)
  assert.equal(
    evidence.jobGuides.find((guide) => guide.name === 'quality_node').label,
    'Node 汇总'
  )
  assert(evidence.jobGuides.every((guide) => guide.registered === true))
  assert.equal(evidence.jobs[0].status, 'completed')
  const releasePreflight = evidence.jobs.find(
    (job) => job.name === 'quality_node_release_preflight_a'
  )
  assert.equal(releasePreflight.attemptCount, 2)
  assert.equal(releasePreflight.role, 'execution')
  assert.equal(releasePreflight.group, 'node')
  assert.equal(releasePreflight.queueMs, 400)
  assert.equal(
    evidence.jobs.find((job) => job.name === 'quality_node').role,
    'aggregate'
  )
  assert.equal(evidence.history.length, 1)
  assert.equal(evidence.history[0].result, 'success')
  assert.equal(evidence.history[0].gitSha, REPOSITORY.commit)
  assert.equal('jobs' in evidence.history[0], false)
  assert.equal(evidence.historyStatus, 'available')
  assert.match(evidence.message, /不覆盖工作区未提交改动/u)
})

test('quality gate distinguishes a readable GitLab response from a missing exact-SHA pipeline', () => {
  const evidence = projectDevQualityGateServerEvidence(
    {
      schemaVersion: 'plush.delivery-pipeline-timings/v1',
      runs: [
        {
          id: 90,
          attempt: 16,
          workflow: 'ci',
          event: 'push',
          status: 'completed',
          conclusion: 'failure',
          gitSha: 'c'.repeat(40),
          createdAt: '2026-08-28T01:00:00.000Z',
          finishedAt: '2026-08-28T01:06:00.000Z',
          durationMs: 360_000,
          url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/90',
          jobs: [
            {
              id: 900,
              name: 'quality_web',
              status: 'completed',
              conclusion: 'failure',
              durationMs: 120_000,
            },
          ],
        },
      ],
    },
    REPOSITORY
  )

  assert.equal(evidence.status, 'missing')
  assert.equal(evidence.gitSha, REPOSITORY.commit)
  assert.equal(evidence.pipeline, null)
  assert.deepEqual(evidence.jobs, [])
  assert.deepEqual(evidence.jobGuides, [])
  assert.equal(evidence.history.length, 1)
  assert.equal(evidence.history[0].result, 'failed')
  assert.equal(evidence.history[0].result, 'failed')
  assert.match(evidence.message, /GitLab 凭据与 API 读取正常/u)
  assert.match(evidence.message, /尚无绑定当前已提交 SHA/u)
})

test('documentation success is visible without granting strict proof or release eligibility', async (t) => {
  const repository = { ...REPOSITORY, dirty: false }
  const run = {
    id: 92,
    attempt: 1,
    workflow: 'ci',
    event: 'push',
    gitSha: repository.commit,
    status: 'completed',
    conclusion: 'success',
    createdAt: '2026-10-06T00:00:00.000Z',
    finishedAt: '2026-10-06T00:00:05.000Z',
    durationMs: 5000,
    queueMs: 0,
    url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/92',
    jobs: ['plan', 'quality_docs', 'CI Gate'].map((name, index) => ({
      id: index + 100,
      name,
      status: 'completed',
      conclusion: 'success',
      durationMs: 1000,
      queueMs: 0,
    })),
  }
  const projectEvidence = (value) =>
    projectDevQualityGateServerEvidence(
      { schemaVersion: 'plush.delivery-pipeline-timings/v1', runs: [value] },
      repository
    )
  const evidence = projectEvidence(run)
  assert.equal(evidence.status, 'docs_passed')
  assert.equal(evidence.coversWorkingTree, false)
  assert.equal(evidence.history[0].result, 'success')
  assert.match(evidence.message, /QA_MODE=full/u)
  assert(evidence.jobGuides.every((guide) => guide.registered))
  assert.equal(
    projectEvidence({
      ...run,
      jobs: run.jobs.filter((job) => job.name !== 'quality_docs'),
    }).status,
    'failed'
  )
  assert.equal(
    projectEvidence({
      ...run,
      jobs: run.jobs.map((job) =>
        job.name === 'quality_docs' ? { ...job, conclusion: 'failure' } : job
      ),
    }).status,
    'failed'
  )
  const fullRun = {
    ...run,
    event: 'web',
    jobs: CI_STRICT_JOB_NAMES.map((name, index) => ({
      id: index + 200,
      name,
      status: 'completed',
      conclusion: 'success',
    })),
  }
  assert.equal(projectEvidence(fullRun).status, 'passed')
  assert.equal(projectEvidence({ ...fullRun, event: 'api' }).status, 'missing')
  const root = await project(t)
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    readRepositoryState: async () => repository,
    readReceipt: () => null,
    loadServerEvidence: () => evidence,
  })
  const summary = normalizeDevQualityGateSummary(await service.summary())
  assert.equal(summary.status.releaseEligible, false)
  assert.equal(summary.proofs.strict.releaseEligible, false)
  assert.equal(summary.serverEvidence.status, 'docs_passed')
  assert.match(summary.status.title, /文档检查已通过/u)
})

test('GitLab native reports survive the service and strict browser response contract', async (t) => {
  const root = await project(t)
  const repository = { ...REPOSITORY, dirty: false }
  const provider = createGitlabDeliveryProvider({
    projectRoot: root,
    env: { PLUSH_GITLAB_TOKEN: 'fixture-token' },
    request: async (url) => {
      const value = url.endsWith('/test_report_summary')
        ? { total: { count: 2, success: 2, failed: 0, skipped: 0, error: 0 } }
        : url.includes('/jobs?')
          ? [{ id: 301, name: 'quality_web_checks', status: 'success', coverage: '81.25', artifacts_file: { filename: 'artifacts.zip', size: 1024 } }]
          : { id: 91, iid: 91, sha: repository.commit, source: 'push', status: 'success', created_at: '2026-10-24T01:00:00Z', finished_at: '2026-10-24T01:01:00Z', web_url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/91' }
      return new Response(JSON.stringify(value), { status: 200 })
    },
  })
  const reports = await provider.readPipelineReports({ pipelineId: 91, sha: repository.commit })
  const evidence = projectDevQualityGateServerEvidence(
    {
      schemaVersion: 'plush.delivery-pipeline-timings/v1',
      runs: [{
        id: 91,
        attempt: 91,
        workflow: 'ci',
        event: 'push',
        gitSha: repository.commit,
        status: 'completed',
        conclusion: 'success',
        createdAt: '2026-10-24T01:00:00.000Z',
        finishedAt: '2026-10-24T01:01:00.000Z',
        durationMs: 60_000,
        queueMs: 0,
        url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/91',
        jobs: [{ id: 301, name: 'quality_web_checks', status: 'completed', conclusion: 'success', durationMs: 60_000, queueMs: 0 }],
      }],
    },
    repository
  )
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    readRepositoryState: async () => repository,
    readReceipt: () => null,
    loadServerEvidence: () => ({ ...evidence, reports }),
  })
  const result = normalizeDevQualityGateSummary(await service.summary()).serverEvidence
  assert.deepEqual(result.reports, reports)
  assert.equal(result.reports.coverage[0].percent, 81.25)
  assert.equal(result.status, 'failed', 'report counts alone must not grant strict CI proof')
})

test('quality gate command uses only fixed formal runners', () => {
  assert.deepEqual(
    buildDevQualityGateCommand({
      environment: DATABASE_ENV,
      nodeRuntime: '/pinned/node',
      profile: 'strict',
      projectRoot: '/repo',
    }).args,
    ['scripts/qa/run-gate-with-receipt.mjs', '--gate', 'strict']
  )
  const managed = buildDevQualityGateCommand({
    environment: {
      ...DATABASE_ENV,
      DISPOSABLE_DATABASE_BASE_URL: 'must-not-leak',
      PLUSH_GITLAB_READ_TOKEN: 'must-not-reach-quality-child',
      PLUSH_GITLAB_TARGET_FETCH_TOKEN: 'must-not-reach-quality-child',
      PLUSH_GITLAB_TOKEN: 'must-not-reach-quality-child',
    },
    environmentMode: 'managed',
    nodeRuntime: '/pinned/node',
    operationId: ID,
    profile: 'full',
    projectRoot: '/repo',
  })
  assert.deepEqual(managed.args, [
    'scripts/qa/run-gate-with-managed-database.mjs',
    '--gate',
    'full',
    '--operation-id',
    ID,
  ])
  assert.equal(
    Object.hasOwn(managed.env, 'DISPOSABLE_DATABASE_BASE_URL'),
    false
  )
  assert.equal(Object.hasOwn(managed.env, 'PLUSH_GITLAB_TOKEN'), false)
  assert.equal(Object.hasOwn(managed.env, 'PLUSH_GITLAB_READ_TOKEN'), false)
  assert.equal(
    Object.hasOwn(managed.env, 'PLUSH_GITLAB_TARGET_FETCH_TOKEN'),
    false
  )
  assert.equal(QUALITY_GATE_TIMEOUT_MS.full, 90 * 60 * 1000)
  assert.equal(QUALITY_GATE_TIMEOUT_MS.strict, 180 * 60 * 1000)
})

test('quality gate keeps a private server evidence credential snapshot', () => {
  const sharedEnvironment = {
    PLUSH_GITLAB_READ_TOKEN: 'fixture-read-api-token',
    PLUSH_GITLAB_TOKEN: 'fixture-delivery-token',
  }
  const serverEnvironment =
    captureDevQualityGateServerEnvironment(sharedEnvironment)
  delete sharedEnvironment.PLUSH_GITLAB_READ_TOKEN

  assert.equal(serverEnvironment.PLUSH_GITLAB_TOKEN, 'fixture-read-api-token')
  assert.equal(Object.isFrozen(serverEnvironment), true)
})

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

test('quality gate managed runtime requires container and disposable database cleanup events', async (t) => {
  const root = await project(t)
  const completion = deferred()
  let processSpec
  const service = createDevQualityGateService({
    projectRoot: root,
    env: {},
    probeManagedDatabase: () => ({
      ready: true,
      message: '运行时自动创建并清理隔离数据库',
    }),
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => formalReceipt('strict'),
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    launchProcess(spec) {
      processSpec = spec
      return {
        pid: 43219,
        completion: completion.promise,
        killGroup() {},
      }
    },
    now: () => new Date('2026-08-09T10:00:02.000Z'),
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  })
  assert.equal(
    processSpec.args[0],
    'scripts/qa/run-gate-with-managed-database.mjs'
  )
  processSpec.onLine('[qa:stage] gate=strict id=server status=running')
  processSpec.onLine(
    '[disposable-database] status=passed run=fixture cleanup=complete report=redacted'
  )
  processSpec.onLine('[qa:managed-database] status=cleanup-complete')
  completion.resolve({ code: 0, signal: '' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const finished = service.readOperation(ID)
  assert.equal(finished.status, 'passed')
  assert.equal(finished.cleanup.status, 'complete')
  assert.match(finished.cleanup.message, /托管容器/u)
})

test('quality gate managed runtime refuses a formal pass without container cleanup readback', async (t) => {
  const root = await project(t)
  const completion = deferred()
  const service = createDevQualityGateService({
    projectRoot: root,
    env: {},
    probeManagedDatabase: () => ({ ready: true, message: 'ready' }),
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => formalReceipt('full'),
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    launchProcess: () => ({
      pid: 43220,
      completion: completion.promise,
      killGroup() {},
    }),
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'full',
      idempotencyKey: `quality-gate:full:${ID}`,
    },
  })
  completion.resolve({ code: 0, signal: '' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const finished = service.readOperation(ID)
  assert.equal(finished.status, 'failed')
  assert.equal(finished.cleanup.status, 'failed')
  assert.match(finished.cleanup.message, /托管容器/u)
})

test('quality gate service streams stages, persists formal proof and releases the lock', async (t) => {
  const root = await project(t)
  const completion = deferred()
  let processSpec
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => formalReceipt('strict'),
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    launchProcess(spec) {
      processSpec = spec
      return {
        pid: 43210,
        completion: completion.promise,
        killGroup() {},
      }
    },
    now: () => new Date('2026-08-09T10:00:02.000Z'),
  })
  const started = await service.act({
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  })
  assert.equal(started.operation.status, 'running')
  const reused = await service.act({
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  })
  assert.equal(reused.reused, true)
  assert.equal(reused.operation.id, started.operation.id)
  processSpec.onLine('[qa:stage] gate=strict id=strict_profile status=running')
  processSpec.onLine(
    '[qa:stage] gate=strict id=strict_profile status=passed durationMs=10'
  )
  completion.resolve({ code: 0, signal: '' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const finished = service.readOperation(ID)
  assert.equal(finished.status, 'passed')
  assert.equal(finished.receipt.executed, 12)
  assert.equal(finished.cleanup.status, 'complete')
  const summary = await service.summary()
  assert.equal(summary.busy.active, false)
  assert.deepEqual(summary.repository, REPOSITORY)
  assert.equal(summary.proofs.strict.current, true)
  assert.equal(summary.proofs.strict.releaseEligible, false)
  assert.match(summary.status.title, /未提交改动/u)
  assert.deepEqual(
    summary.profiles.strict.stages.find((stage) => stage.id === 'web'),
    {
      id: 'web',
      label: 'Web 测试与生产构建',
      parallel: true,
    }
  )
  assert.deepEqual(summary.profiles.strict.substeps.shared, [
    { id: 'repository_guards', label: '仓库与生成物守卫' },
    { id: 'node_tests', label: 'Scripts Node 合同测试' },
    { id: 'script_boundaries', label: '脚本与私有化边界' },
    { id: 'customer_config', label: '客户配置合同' },
  ])
  assert.deepEqual(summary.profiles.strict.substeps.web, [
    { id: 'eslint', label: 'JavaScript 静态检查' },
    { id: 'stylelint', label: '样式静态检查' },
    { id: 'web_test', label: 'Web 自动化测试' },
    { id: 'production_build', label: 'Web 生产构建' },
    { id: 'production_boundary', label: 'DEV 与生产隔离检查' },
  ])
  assert.deepEqual(Object.keys(summary.profiles.strict), [
    'timeoutMs',
    'stages',
    'substeps',
  ])
  for (const substeps of Object.values(summary.profiles.strict.substeps)) {
    for (const substep of substeps) {
      assert.deepEqual(Object.keys(substep), ['id', 'label'])
    }
  }
})

test('quality gate preserves the first failed fixed Web substep', async (t) => {
  const root = await project(t)
  const completion = deferred()
  let processSpec
  const failedReceipt = {
    ...formalReceipt('strict'),
    status: 'failed',
    passed: 11,
    failed: 1,
  }
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => failedReceipt,
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    launchProcess(spec) {
      processSpec = spec
      return {
        pid: 43218,
        completion: completion.promise,
        killGroup() {},
      }
    },
    now: () => new Date('2026-08-09T10:00:02.000Z'),
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  })
  processSpec.onLine('[qa:stage] gate=strict id=web status=running')
  processSpec.onLine(
    '[qa:substep] gate=strict stage=web id=production_build status=running'
  )
  processSpec.onLine(
    '[qa:substep] gate=strict stage=web id=production_build status=failed durationMs=9'
  )
  processSpec.onLine(
    '[qa:stage] gate=strict id=web status=failed durationMs=20'
  )
  completion.resolve({ code: 1, signal: '' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))

  const finished = service.readOperation(ID)
  assert.equal(finished.status, 'failed')
  assert.equal(finished.firstFailure, 'Web 测试与生产构建：Web 生产构建未通过')
  assert.doesNotMatch(finished.firstFailure, /\/|command|environment/iu)
  assert.equal(finished.cleanup.status, 'complete')
})

test('quality gate cancel waits for database and process cleanup readback', async (t) => {
  const root = await project(t)
  const completion = deferred()
  let processSpec
  let killedWith = ''
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => null,
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    launchProcess(spec) {
      processSpec = spec
      return {
        pid: 43211,
        completion: completion.promise,
        killGroup(signal) {
          killedWith = signal
        },
      }
    },
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'full',
      idempotencyKey: `quality-gate:full:${ID}`,
    },
  })
  processSpec.onLine('[qa:stage] gate=full id=server status=running')
  processSpec.onLine(
    '[disposable-database] status=failed run=fixture cleanup=complete report=redacted'
  )
  const cancelling = await service.cancel(ID, { action: 'cancel' })
  assert.equal(cancelling.operation.status, 'cancelling')
  assert.equal(killedWith, 'SIGTERM')
  completion.resolve({ code: null, signal: 'SIGTERM' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const cancelled = service.readOperation(ID)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.cleanup.status, 'complete')
})

test('quality gate never reports pass when database cleanup readback is missing', async (t) => {
  const root = await project(t)
  const completion = deferred()
  let processSpec
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => formalReceipt('full'),
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    launchProcess(spec) {
      processSpec = spec
      return {
        pid: 43214,
        completion: completion.promise,
        killGroup() {},
      }
    },
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'full',
      idempotencyKey: `quality-gate:full:${ID}`,
    },
  })
  processSpec.onLine('[qa:stage] gate=full id=server status=running')
  processSpec.onLine(
    '[qa:stage] gate=full id=server status=passed durationMs=20'
  )
  completion.resolve({ code: 0, signal: '' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))

  const finished = service.readOperation(ID)
  assert.equal(finished.status, 'failed')
  assert.equal(finished.cleanup.status, 'failed')
  assert.match(finished.firstFailure, /清理读回/u)
  assert.doesNotMatch(
    finished.firstFailure,
    /隔离数据库、迁移与 Server 测试未通过/u
  )
})

test('quality gate keeps the lock until a partially started process group is cleaned', async (t) => {
  const root = await project(t)
  const completion = deferred()
  let killedWith = ''
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    attachExecutionChild() {
      throw new Error('simulated lock persistence failure')
    },
    launchProcess: () => ({
      pid: 43215,
      completion: completion.promise,
      killGroup(signal) {
        killedWith = signal
      },
    }),
  })

  const started = await service.act({
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  })
  assert.equal(started.operation.status, 'running')
  assert.equal(killedWith, 'SIGTERM')
  assert.equal((await service.summary()).busy.active, true)

  completion.resolve({ code: null, signal: 'SIGTERM' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const finished = service.readOperation(ID)
  assert.equal(finished.status, 'failed')
  assert.equal(finished.cleanup.status, 'complete')
  assert.equal((await service.summary()).busy.active, false)
})

test('quality gate cleans a residual process group and refuses a false pass', async (t) => {
  const root = await project(t)
  const completion = deferred()
  const killSignals = []
  let groupChecks = 0
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => formalReceipt('strict'),
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => {
      groupChecks += 1
      return groupChecks === 1
    },
    waitForProcessReadback: async () => {},
    launchProcess: () => ({
      pid: 43216,
      completion: completion.promise,
      killGroup(signal) {
        killSignals.push(signal)
      },
    }),
    now: () => new Date('2026-08-09T10:00:02.000Z'),
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  })

  completion.resolve({ code: 0, signal: '' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const finished = service.readOperation(ID)
  assert.equal(finished.status, 'failed')
  assert.equal(finished.cleanup.status, 'complete')
  assert.match(finished.firstFailure, /残留进程组/u)
  assert.deepEqual(killSignals, ['SIGTERM'])
  assert.equal((await service.summary()).busy.active, false)
})

test('quality gate timeout uses the fixed timer and remains a distinct terminal state', async (t) => {
  const root = await project(t)
  const completion = deferred()
  const timers = []
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    readReceipt: () => null,
    resolveNodeRuntime: () => '/pinned/node',
    processGroupAlive: () => false,
    launchProcess: () => ({
      pid: 43212,
      completion: completion.promise,
      killGroup() {},
    }),
    setTimer(callback, delay) {
      const timer = { callback, delay }
      timers.push(timer)
      return timer
    },
    clearTimer() {},
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'full',
      idempotencyKey: `quality-gate:full:${ID}`,
    },
  })
  assert.equal(timers[0].delay, QUALITY_GATE_TIMEOUT_MS.full)
  timers[0].callback()
  await new Promise((resolve) => setImmediate(resolve))
  completion.resolve({ code: null, signal: 'SIGTERM' })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(service.readOperation(ID).status, 'timed_out')
})

test('quality gate service blocks missing database readiness and concurrent profiles', async (t) => {
  const root = await project(t)
  const blocked = createDevQualityGateService({
    projectRoot: root,
    env: {},
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    probeManagedDatabase: () => ({
      ready: false,
      message: 'Docker runtime unavailable',
    }),
  })
  await assert.rejects(
    () =>
      blocked.act({
        action: 'run',
        payload: {
          profile: 'strict',
          idempotencyKey: `quality-gate:strict:${ID}`,
        },
      }),
    (error) => error?.code === 'DEV_QUALITY_GATE_ENVIRONMENT_BLOCKED'
  )

  const completion = deferred()
  const service = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    resolveNodeRuntime: () => '/pinned/node',
    launchProcess: () => ({
      pid: 43213,
      completion: completion.promise,
      killGroup() {},
    }),
    setTimer: () => null,
    clearTimer() {},
  })
  await service.act({
    action: 'run',
    payload: {
      profile: 'full',
      idempotencyKey: `quality-gate:full:${ID}`,
    },
  })
  await assert.rejects(
    () =>
      service.act({
        action: 'run',
        payload: {
          profile: 'strict',
          idempotencyKey: `quality-gate:strict:${ID_TWO}`,
        },
      }),
    (error) => error?.code === 'DEV_QA_EXECUTION_LOCKED'
  )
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
  assert.match(summary.status.recommendation, /在本地开发机运行严格诊断/u)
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
    loadServerEvidence: () => ({
      kind: DEV_QUALITY_GATE_SERVER_EVIDENCE_KIND,
      status: 'passed',
      current: true,
      coversWorkingTree: true,
      releaseValidUntil: Date.now() + 60000,
      gitSha: cleanRepository.commit,
      pipeline: null,
      jobs: [],
      history: [],
      message: 'GitLab exact-SHA CI 已通过',
      notProven: ['不可变 Release'],
    }),
  })

  const summary = await service.summary()
  assert.equal(summary.proofs.strict.current, true)
  assert.equal(summary.proofs.strict.releaseEligible, true)
  assert.equal(summary.proofs.strict.reused, true)
  assert.equal(summary.status.tone, 'success')
  assert.match(summary.status.title, /GitLab CI/u)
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
    loadServerEvidence: () => ({
      kind: DEV_QUALITY_GATE_SERVER_EVIDENCE_KIND,
      status: 'missing',
      current: false,
      coversWorkingTree: false,
      gitSha: cleanRepository.commit,
      pipeline: null,
      jobs: [],
      history: [],
      message: '当前 SHA 无服务器证据',
      notProven: ['当前 exact SHA 的 GitLab 普通 push CI'],
    }),
  })

  const summary = await service.summary()
  assert.equal(summary.proofs.strict.releaseEligible, false)
  assert.equal(summary.status.releaseEligible, false)
  assert.equal(summary.status.tone, 'warning')
  assert.match(summary.status.title, /仍缺 GitLab CI/u)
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
    loadServerEvidence: () => ({
      kind: DEV_QUALITY_GATE_SERVER_EVIDENCE_KIND,
      status: 'passed',
      current: true,
      coversWorkingTree: true,
      releaseValidUntil: Date.now() + 60000,
      gitSha: cleanRepository.commit,
      pipeline: null,
      jobs: [],
      history: [],
      message: 'GitLab exact-SHA CI 已通过',
      notProven: ['不可变 Release'],
    }),
  })

  const summary = await service.summary()
  assert.equal(summary.environment.disposableDatabaseReady, false)
  assert.equal(summary.status.tone, 'success')
  assert.match(summary.status.title, /当前版本已通过 GitLab CI/u)
})

test('quality gate recovery stops an orphaned process group and then fails closed', async (t) => {
  const root = await project(t)
  const completion = deferred()
  const original = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    processId: 9001,
    randomOperationId: () => ID,
    readRepositoryState: async () => REPOSITORY,
    resolveNodeRuntime: () => '/pinned/node',
    launchProcess: () => ({
      pid: 43217,
      completion: completion.promise,
      killGroup() {},
    }),
    setTimer: () => null,
    clearTimer() {},
  })
  await original.act({
    action: 'run',
    payload: {
      profile: 'full',
      idempotencyKey: `quality-gate:full:${ID}`,
    },
  })

  let childAlive = true
  const killed = []
  let forceStop
  const recovered = createDevQualityGateService({
    projectRoot: root,
    env: DATABASE_ENV,
    readRepositoryState: async () => REPOSITORY,
    processAlive: () => false,
    processGroupAlive: (pid) => pid === 43217 && childAlive,
    killOrphanedProcessGroup(pid, signal) {
      killed.push([pid, signal])
      if (signal === 'SIGKILL') childAlive = false
    },
    setTimer(callback, delay) {
      forceStop = { callback, delay }
      return forceStop
    },
    clearTimer() {},
  })
  const stopping = await recovered.summary()
  assert.equal(stopping.currentOperation.status, 'cancelling')
  assert.deepEqual(killed, [[43217, 'SIGTERM']])
  assert.equal(forceStop.delay, 120_000)

  forceStop.callback()
  assert.deepEqual(killed, [
    [43217, 'SIGTERM'],
    [43217, 'SIGKILL'],
  ])

  const closed = await recovered.summary()
  assert.equal(closed.currentOperation, null)
  assert.equal(closed.operations[0].status, 'not_proven')
  assert.equal(closed.operations[0].cleanup.status, 'failed')
  assert.equal(closed.busy.active, false)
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
    () => {}
  )
  assert.equal(response.statusCode, 403)
  assert.equal(createDevQualityGatePlugin().name, 'plush-dev-quality-gates')
  assert.equal(createDevQualityGatePlugin().apply, 'serve')
})

test('quality gate summary remains available after retiring the source-only test directory', async () => {
  let reads = 0
  const middleware = createDevQualityGateMiddleware({
    service: { summary: async () => { reads++; return { status: 'ok' } } },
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

test('quality gate middleware enforces same-origin, CSRF, JSON and request size', async () => {
  const csrfToken = 'c'.repeat(48)
  let actions = 0
  const middleware = createDevQualityGateMiddleware({
    csrfToken,
    service: {
      async act(value) {
        actions += 1
        return { accepted: value.payload.profile }
      },
    },
  })
  const action = JSON.stringify({
    action: 'run',
    payload: {
      profile: 'strict',
      idempotencyKey: `quality-gate:strict:${ID}`,
    },
  })

  const forbidden = middlewareResponse()
  await middleware(
    middlewareRequest({
      method: 'POST',
      url: '/__dev/api/qa/quality-gates/actions',
      body: action,
      headers: { 'content-type': 'application/json' },
    }),
    forbidden,
    () => {}
  )
  assert.equal(forbidden.statusCode, 403)
  assert.equal(actions, 0)

  const accepted = middlewareResponse()
  await middleware(
    middlewareRequest({
      method: 'POST',
      url: '/__dev/api/qa/quality-gates/actions',
      body: action,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        origin: 'http://127.0.0.1:5175',
        'sec-fetch-site': 'same-origin',
        'x-csrf-token': csrfToken,
      },
    }),
    accepted,
    () => {}
  )
  assert.equal(accepted.statusCode, 202)
  assert.equal(actions, 1)

  const oversized = middlewareResponse()
  await middleware(
    middlewareRequest({
      method: 'POST',
      url: '/__dev/api/qa/quality-gates/actions',
      body: 'x'.repeat(4097),
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:5175',
        'sec-fetch-site': 'same-origin',
        'x-csrf-token': csrfToken,
      },
    }),
    oversized,
    () => {}
  )
  assert.equal(oversized.statusCode, 400)
  assert.equal(actions, 1)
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

test('server Job timeline preserves upstream timestamps for the latest retry', () => {
  const startedAt = '2026-10-02T00:00:00.000Z'
  const finishedAt = '2026-10-02T00:00:05.000Z'
  const result = projectDevQualityGateServerEvidence(
    {
      schemaVersion: 'plush.delivery-pipeline-timings/v1',
      runs: [
        {
          id: 91,
          workflow: 'ci',
          event: 'push',
          gitSha: REPOSITORY.commit,
          status: 'completed',
          conclusion: 'success',
          jobs: [
            {
              id: 1,
              name: 'quality_node_core',
              status: 'completed',
              conclusion: 'failure',
              startedAt: '2026-10-01T00:00:00.000Z',
              finishedAt: '2026-10-01T00:00:01.000Z',
            },
            {
              id: 2,
              name: 'quality_node_core',
              status: 'completed',
              conclusion: 'success',
              startedAt,
              finishedAt,
            },
          ],
        },
      ],
    },
    REPOSITORY
  )
  assert.equal(result.jobs.length, 1)
  assert.equal(result.jobs[0].attemptCount, 2)
  assert.equal(result.jobs[0].startedAt, startedAt)
  assert.equal(result.jobs[0].finishedAt, finishedAt)
  assert.equal('jobs' in result.history[0], false)
})

function exactCiTimings() {
  return {
    schemaVersion: 'plush.delivery-pipeline-timings/v1',
    runs: [{ id: 91,
attempt: 1,
workflow: 'ci',
event: 'push',
gitSha: REPOSITORY.commit,
      status: 'completed',
conclusion: 'success',
createdAt: '2026-10-24T01:00:00.000Z',
      finishedAt: '2026-10-24T01:01:00.000Z',
durationMs: 60000,
queueMs: 0,
      url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/91',
      jobs: CI_STRICT_JOB_NAMES.map((name, index) => ({ id: index + 100, name, status: 'completed', conclusion: 'success' })),
    }],
  }
}

test('light history never grants strict proof; exact SHA retains every required successful job', async () => {
  const timings = exactCiTimings()
  const historical = { ...timings.runs[0], id: 99, gitSha: 'b'.repeat(40), url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/99' }
  const queries = []
  const provider = {
    listPipelineTimings: async (query) => { queries.push(query); return timings },
    listPipelineHistory: async () => [historical],
    readPipelineReports: async ({ pipeline }) => { assert.strictEqual(pipeline, timings.runs[0]); throw new Error('report temporarily unavailable') },
  }
  const result = await loadDevQualityGateServerEvidence(provider, REPOSITORY)
  assert.equal(result.status, 'passed')
  assert.equal(result.coversWorkingTree, false)
  assert.equal(result.history[0].result, 'success')
  assert.deepEqual(Object.keys(result.history[0]).sort(), ['gitSha', 'id', 'result', 'url'])
  assert.equal(result.reports.status, 'unavailable')
  assert.deepEqual(queries, [{ limit: 20, sha: REPOSITORY.commit }])
  for (const conclusion of ['skipped', 'cancelled', 'failure']) {
    timings.runs[0].jobs[0].conclusion = conclusion
    assert.equal((await loadDevQualityGateServerEvidence(provider, REPOSITORY)).status, 'failed', conclusion)
  }
  timings.runs[0].jobs[0].conclusion = 'success'
  timings.runs[0].jobs = timings.runs[0].jobs.filter((job) => job.name !== 'CI Gate')
  assert.equal((await loadDevQualityGateServerEvidence(provider, REPOSITORY)).status, 'failed')
  timings.runs[0].gitSha = 'c'.repeat(40)
  assert.equal((await loadDevQualityGateServerEvidence(provider, REPOSITORY)).status, 'missing')
})

test('history and report failures stay separate from exact-SHA CI proof', async (t) => {
  const timings = exactCiTimings()
  const provider = {
    listPipelineTimings: async () => timings,
    listPipelineHistory: async () => { throw new Error('history offline') },
    readPipelineReports: async () => { throw new Error('reports offline') },
  }
  const result = await loadDevQualityGateServerEvidence(provider, { ...REPOSITORY, dirty: false })
  assert.equal(result.status, 'passed')
  assert.equal(result.historyStatus, 'unavailable')
  assert.deepEqual(result.history, [])
  const root = await project(t)
  const service = createDevQualityGateService({ projectRoot: root,
env: DATABASE_ENV,
    readRepositoryState: async () => REPOSITORY,
readReceipt: () => null,
loadServerEvidence: () => result })
  assert.equal(normalizeDevQualityGateSummary(await service.summary()).serverEvidence.status, 'passed')
  provider.listPipelineHistory = async () => timings.runs
  provider.listPipelineTimings = async () => { throw new Error('exact pipeline offline') }
  const unavailable = await loadDevQualityGateServerEvidence(provider, REPOSITORY)
  assert.equal(unavailable.status, 'unavailable')
  assert.equal(unavailable.history.length, 1)
  assert.equal(unavailable.pipeline, null)
  assert.equal(unavailable.coversWorkingTree, false)
})

test('concurrent page reads share one CI request and refreshed repository identity bypasses it', async (t) => {
  const root = await project(t)
  let repository = REPOSITORY
  let calls = 0
  const response = deferred()
  const entered = deferred()
  const service = createDevQualityGateService({ projectRoot: root,
env: DATABASE_ENV,
    readRepositoryState: async () => repository,
readReceipt: () => null,
    loadServerEvidence: async () => { calls += 1; entered.resolve(); return response.promise },
  })
  const first = service.summary()
  const second = service.summary()
  await entered.promise
  response.resolve(projectDevQualityGateServerEvidence(exactCiTimings(), repository))
  const results = await Promise.all([first, second])
  assert.equal(calls, 1)
  assert(results.every((result) => normalizeDevQualityGateSummary(result).serverEvidence.status === 'passed'))
  await service.summary()
  assert.equal(calls, 1)
  repository = { ...repository, dirty: false }
  await service.summary()
  assert.equal(calls, 2)
})

test('a complete exact run requires an independently readable current CI package for release', async () => {
  const timings = exactCiTimings()
  const repository = { ...REPOSITORY, dirty: false }
  const provider = {
    listPipelineTimings: async () => timings,
    listPipelineHistory: async () => [],
    readPipelineReports: async () => null,
    readCiEvidencePackage: async ({ pipeline }) => {
      assert.equal(pipeline, timings.runs[0])
      return { validUntil: Date.now() + 60000 }
    },
  }
  const result = await loadDevQualityGateServerEvidence(provider, repository)
  assert(result.releaseValidUntil > Date.now())
  for (const read of [async () => { throw new Error('missing package') }, async () => ({ validUntil: Date.now() - 1 })]) {
    const stale = await loadDevQualityGateServerEvidence({ ...provider, readCiEvidencePackage: read }, repository)
    assert.equal(stale.status, 'passed')
    assert.equal(stale.releaseValidUntil, undefined)
    assert.match(stale.message, /证据包/u)
  }
  assert.equal(captureDevQualityGateServerEnvironment({ PLUSH_GITLAB_TOKEN: 'write-only' }).PLUSH_GITLAB_TOKEN, '')
})
