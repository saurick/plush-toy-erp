import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import {
  createOrReuseDeliveryOperation,
  DELIVERY_OPERATION_STORE_REPO_ROOT_ENV,
  listDeliveryOperations,
  readDeliveryOperation,
  resolveDeliveryOperationStore,
  transitionDeliveryOperation,
} from '../../scripts/deploy/delivery-operation-store.mjs'
import {
  captureDevDeliveryProviderEnvironments,
  createDevDeliveryMiddleware,
  createDevDeliveryService,
  validateDevDeliveryAction,
} from './devDeliveryBridgePlugin.mjs'
import { RepositoryIdentityError } from '../../scripts/qa/lib/repository-identity.mjs'
import { CI_STRICT_JOB_NAMES } from '../../scripts/qa/ci-quality-shard.mjs'
import { readLatestBackupRestoreEvidence } from './devRecoveryEvidence.mjs'

const SHA = 'a'.repeat(40)
const OPERATION_ID = '11111111-1111-4111-8111-111111111111'
const ROLLBACK_OPERATION_ID = '22222222-2222-4222-8222-222222222222'
const IDEMPOTENCY_KEY = 'version-center:fixed:0001'

function directControlDownload(directory, manifestSha256 = 'f'.repeat(64)) {
  return {
    directory,
    transportMode: 'v2_direct',
    fetch: {
      formal: {
        files: [
          {
            name: 'release-manifest.json',
            sha256: manifestSha256,
          },
        ],
      },
    },
  }
}

test('delivery bridge keeps read and write provider credentials isolated', () => {
  const environments = captureDevDeliveryProviderEnvironments({
    PLUSH_GITLAB_READ_TOKEN: 'read-only-token',
    PLUSH_GITLAB_TOKEN: 'write-token',
    PLUSH_GITLAB_TARGET_FETCH_TOKEN: 'target-fetch-token',
    [DELIVERY_OPERATION_STORE_REPO_ROOT_ENV]: '/tmp/operation-store',
    KEEP_ME: 'visible',
  })

  assert.equal(
    environments.readEnvironment.PLUSH_GITLAB_TOKEN,
    'read-only-token'
  )
  assert.equal(environments.writeEnvironment.PLUSH_GITLAB_TOKEN, 'write-token')
  assert.equal(environments.releaseDispatchAllowed, true)
  for (const environment of [
    environments.readEnvironment,
    environments.writeEnvironment,
  ]) {
    assert.equal(environment.KEEP_ME, 'visible')
    assert.equal(Object.hasOwn(environment, 'PLUSH_GITLAB_READ_TOKEN'), false)
    assert.equal(
      Object.hasOwn(environment, 'PLUSH_GITLAB_TARGET_FETCH_TOKEN'),
      false
    )
    assert.equal(
      Object.hasOwn(environment, DELIVERY_OPERATION_STORE_REPO_ROOT_ENV),
      false
    )
  }

  const readOnly = captureDevDeliveryProviderEnvironments({
    PLUSH_GITLAB_READ_TOKEN: 'read-only-token',
  })
  assert.equal(readOnly.readEnvironment.PLUSH_GITLAB_TOKEN, 'read-only-token')
  assert.equal(
    Object.hasOwn(readOnly.writeEnvironment, 'PLUSH_GITLAB_TOKEN'),
    false
  )
  assert.equal(readOnly.releaseDispatchAllowed, false)
})

test('read-only GitLab evidence does not authorize release dispatch', async (t) => {
  const { root, store } = createProject(t)
  const environment = { PLUSH_GITLAB_READ_TOKEN: 'read-only-token' }
  let versionReads = 0
  let timingReads = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    env: environment,
    readProvider: {
      provider: 'gitlab',
      listVersions() {
        versionReads += 1
        return []
      },
      listPipelineTimings() {
        timingReads += 1
        return null
      },
      getReleaseStatus: () => ({ status: 'missing', release: null }),
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (target) => ({
      status: 'passed',
      target,
      purpose:
        target === 'production-133'
          ? 'customer-production'
          : target === 'customer-test-133'
            ? 'customer-clean-acceptance'
            : 'project-demo-simulated',
    }),
    readRecoveryEvidence: () => null,
  })

  const summary = await service.summary()
  assert.equal(versionReads, 1)
  assert.equal(timingReads, 0)
  assert.equal(summary.boundaries.releaseDispatchAllowed, false)
  assert.equal(
    summary.issues.some(
      (issue) => issue.code === 'release_dispatch_credential_unavailable'
    ),
    false
  )
  assert.equal(summary.status, 'success')
  assert.equal(Object.hasOwn(environment, 'PLUSH_GITLAB_READ_TOKEN'), false)
  await assert.rejects(
    service.act({
      action: 'dispatch-release',
      payload: {
        gitSha: SHA,
        version: '2026.09.01-1',
        idempotencyKey: IDEMPOTENCY_KEY,
      },
    }),
    /credential is unavailable/u
  )
  assert.equal(listDeliveryOperations(store, { limit: 10 }).length, 0)
})

test('交付摘要仅在本地快照变化时重采一次，发布写入口的身份核验失败不重试', async (t) => {
  const { root, store } = createProject(t)
  const diagnostics = []
  let reads = 0
  let versionReads = 0
  let preflights = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      ...releaseCI(),
      listVersions() { versionReads++; return [] },
      dispatchRelease() { assert.fail('身份未确认时不得发起发布') },
    },
    readRepositoryState() {
      reads++
      if (reads === 2) return { commit: SHA, dirty: true, fingerprint: 'd'.repeat(64) }
      throw new RepositoryIdentityError('changed', 'private-path')
    },
    runPreflight(target) { preflights++; return { target, status: 'passed' } },
    onDiagnostic: (event) => diagnostics.push(event),
  })
  const first = await service.summary({ requestId: 'snapshot-1' })
  assert.equal(first.status, 'success')
  assert.equal(first.repository.dirty, true)
  assert.equal(reads, 2)
  assert.equal(versionReads, 1)
  assert.equal(preflights, first.targets.length)
  assert.equal(await service.summary(), first)
  const second = await service.summary({ requestId: 'snapshot-2', forcePreflight: true })
  assert.equal(reads, 4)
  assert.equal(second.status, 'partial')
  assert.equal(second.repository, null)
  assert.equal(second.issues[0].code, 'repository_identity_unavailable')
  assert.match(second.issues[0].message, /工作区持续变化/u)
  assert.ok(second.targets.every(({ preflight }) => preflight.status === 'passed'))
  assert.deepEqual(diagnostics.map(({ requestId, reason, attempt, outcome }) => [requestId, reason, attempt, outcome]), [
    ['snapshot-1', 'changed', 1, 'retry'],
    ['snapshot-2', 'changed', 1, 'retry'],
    ['snapshot-2', 'changed', 2, 'error'],
  ])
  assert.doesNotMatch(JSON.stringify([second, diagnostics]), /private-path/u)
  await assert.rejects(service.act({
    action: 'dispatch-release',
    payload: { gitSha: SHA, version: '2026.07.29-1', idempotencyKey: IDEMPOTENCY_KEY },
  }), { reason: 'changed' })
  assert.equal(reads, 5)
  assert.equal(listDeliveryOperations(store).length, 0)
})

test('仓库异常按白名单诊断，不透传异常或重试不可恢复的读取', async (t) => {
  const { root, store } = createProject(t)
  const diagnostics = []
  let error
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: { ...releaseCI(), listVersions: () => [] },
    readRepositoryState: async () => { throw error },
    runPreflight: (target) => ({ target, status: 'passed' }),
    onDiagnostic: (event) => {
      if (!error) throw new Error('private-path')
      diagnostics.push(event)
    },
  })
  for (const [reason, pattern] of [['git_read', /本机 Git/u], ['file_read', /文件权限/u], ['unsupported_entry', /符号链接/u], ['size_limit', /上限/u], ['unavailable', /当前代码版本/u]]) {
    error = new RepositoryIdentityError(reason === 'unavailable' ? 'private-token' : reason, 'private-path')
    const result = await service.summary()
    assert.equal(result.repository, null)
    assert.match(result.issues[0].message, pattern)
    assert.equal(diagnostics.length, 1)
    assert.doesNotMatch(JSON.stringify([result, diagnostics]), /private-token|private-path/u)
    assert.equal(diagnostics.pop().reason, reason)
  }
  error = null
  const result = await service.summary()
  assert.match(result.issues[0].message, /当前代码版本/u)
  assert.doesNotMatch(JSON.stringify(result), /private-path/u)
})

test('missing GitLab credentials produce one actionable read issue while target evidence remains available', async (t) => {
  const { root, store } = createProject(t)
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    env: {},
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (target) => ({ status: 'passed', target }),
    readRecoveryEvidence: () => null,
  })
  const summary = await service.summary()
  assert.equal(summary.status, 'partial')
  assert.deepEqual(
    summary.issues.map((issue) => issue.code),
    ['gitlab_provider_unavailable']
  )
  assert.match(summary.issues[0].message, /未登记 GitLab 只读凭据/u)
  assert(
    summary.targets.every((target) => target.preflight.status === 'passed')
  )
  assert.equal(summary.boundaries.releaseDispatchAllowed, false)
  assert.equal(summary.releaseVersionPolicy, null)
  assert.equal('timings' in summary, false)
})

test('version reads never depend on the pipeline timing provider', async (t) => {
  const { root, store } = createProject(t)
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    env: { PLUSH_GITLAB_READ_TOKEN: 'fixture-read-token' },
    readProvider: {
      provider: 'gitlab',
      listVersions: () => [],
      listPipelineTimings: () => {
        throw new Error('timing read failed')
      },
      getReleaseStatus: () => ({ status: 'missing', release: null }),
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (target) => ({ status: 'passed', target }),
    readRecoveryEvidence: () => null,
  })
  const summary = await service.summary()
  assert.deepEqual(
    summary.issues.map((issue) => issue.code),
    []
  )
  assert(summary.releaseVersionPolicy)
  assert.equal('timings' in summary, false)
})

function createProject(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'plush-delivery-bridge-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return {
    root,
    store: resolveDeliveryOperationStore(root),
  }
}

function backupRestoreReport(overrides = {}) {
  const report = {
    customerCode: 'yoyoosun',
    environment: 'customer-trial-133',
    releaseId: SHA,
    backupId: 'br-yoyoosun-20260814T225613+0800',
    verifiedAt: '2026-08-14T14:56:26Z',
    restoreTarget: 'temp-postgres-container:postgres:18.6:removed-after-run',
    backup: {
      databaseBackupSize: 837_713,
      databaseBackupHash: 'b'.repeat(64),
      migrationVersion: '20260812043327',
      sourcePolicy: 'dedicated-backup',
      sourceRole: 'erp_backup',
    },
    restore: {
      restoreTestStatus: 'passed-temp-container',
      migrationBeforeApply: '20260812043327',
      restoreMigrationVersion: '20260812043327',
      pendingFiles: '0',
      schemaReadbackSha256: 'c'.repeat(64),
      programmability: '0|0|0',
      permissionReadbackStatus: 'passed',
      populatedUpgradeAuditStatus: 'passed',
      customerConfigCutoverAuditStatus: 'passed',
      databaseConstraintAuditStatus: 'passed',
    },
    smoke: {
      smokeQueryStatus: 'passed',
      publicTableCount: '74',
      backendHealthStatus: 'passed',
      backendReadyStatus: 'passed',
      webSmokeStatus: 'passed',
    },
    redaction: {
      containsSecrets: false,
      containsRawCustomerRows: false,
      containsDumpContent: false,
      containsFullDsn: false,
    },
    summary: {
      backupCreated: true,
      restoreCompleted: true,
      migrationStatus: 'ok',
      populatedUpgradeAuditStatus: 'passed',
      customerConfigCutoverAuditStatus: 'passed',
      databaseConstraintAuditStatus: 'passed',
      smokeQueryStatus: 'passed',
    },
  }
  return {
    ...report,
    ...overrides,
    backup: { ...report.backup, ...overrides.backup },
    restore: { ...report.restore, ...overrides.restore },
    smoke: { ...report.smoke, ...overrides.smoke },
    redaction: { ...report.redaction, ...overrides.redaction },
    summary: { ...report.summary, ...overrides.summary },
  }
}

function writeBackupRestoreReport(root, report, directory = 'target/run') {
  const reportDirectory = path.join(
    root,
    'output/customers/yoyoosun/backup-restore-rehearsal',
    directory
  )
  mkdirSync(reportDirectory, { recursive: true })
  writeFileSync(
    path.join(reportDirectory, 'backup-restore-report.json'),
    `${JSON.stringify(report)}\n`
  )
}

function requestMiddleware(
  middleware,
  {
    url = '/__dev/api/delivery/summary',
    method = 'GET',
    host = '127.0.0.1:5175',
    remoteAddress = '127.0.0.1',
    headers = {},
    body = '',
  } = {}
) {
  return new Promise((resolve, reject) => {
    const request = Readable.from(body ? [body] : [])
    request.url = url
    request.method = method
    request.headers = { host, ...headers }
    request.socket = { remoteAddress }
    const responseHeaders = {}
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const response = {
      statusCode: 200,
      setHeader(name, value) {
        responseHeaders[String(name).toLowerCase()] = value
      },
      end(payload = '') {
        finish({
          statusCode: this.statusCode,
          headers: responseHeaders,
          body: String(payload),
          nextCalled: false,
        })
      },
    }
    Promise.resolve(
      middleware(request, response, () =>
        finish({
          statusCode: response.statusCode,
          headers: responseHeaders,
          body: '',
          nextCalled: true,
        })
      )
    ).catch(reject)
  })
}

test('delivery action contract accepts fixed actions and bounded explicit retry', () => {
  assert.equal(
    validateDevDeliveryAction({
      action: 'prepare-promotion',
      payload: {
        gitSha: SHA,
        version: '2026.07.29-1',
        target: 'customer-test-133',
        idempotencyKey: IDEMPOTENCY_KEY,
      },
    }).action,
    'prepare-promotion'
  )
  assert.equal(
    validateDevDeliveryAction({
      action: 'prepare-promotion',
      payload: {
        gitSha: SHA,
        version: '2026.07.29-1',
        target: 'demo-133',
        idempotencyKey: IDEMPOTENCY_KEY,
      },
    }).payload.target,
    'demo-133'
  )
  assert.equal(
    validateDevDeliveryAction({
      action: 'prepare-database-rebuild',
      payload: {
        gitSha: SHA,
        version: '2026.07.29-1',
        target: 'customer-test-133',
        idempotencyKey: IDEMPOTENCY_KEY,
      },
    }).action,
    'prepare-database-rebuild'
  )
  assert.equal(
    validateDevDeliveryAction({
      action: 'execute-database-rebuild',
      payload: {
        operationId: OPERATION_ID,
        confirmation: `REBUILD_DATABASE:customer-test-133:${SHA}:${OPERATION_ID}`,
      },
    }).action,
    'execute-database-rebuild'
  )
  assert.throws(
    () =>
      validateDevDeliveryAction({
        action: 'prepare-promotion',
        payload: {
          gitSha: SHA,
          version: '2026.07.29-1',
          target: 'production',
          idempotencyKey: IDEMPOTENCY_KEY,
        },
      }),
    /invalid/u
  )
  assert.throws(
    () =>
      validateDevDeliveryAction({
        action: 'execute-shell',
        payload: { command: 'rm -rf /' },
      }),
    /allowlisted/u
  )
  assert.throws(
    () =>
      validateDevDeliveryAction({
        action: 'dispatch-release',
        payload: {
          gitSha: SHA,
          version: '2026.07.29-1',
          idempotencyKey: IDEMPOTENCY_KEY,
          repository: 'attacker/repo',
        },
      }),
    /unsupported fields/u
  )
  assert.equal(
    validateDevDeliveryAction({
      action: 'prepare-rollback',
      payload: {
        fromGitSha: SHA,
        fromVersion: '2026.07.29-2',
        toGitSha: 'b'.repeat(40),
        toVersion: '2026.07.29-1',
        target: 'customer-test-133',
        idempotencyKey: IDEMPOTENCY_KEY,
      },
    }).action,
    'prepare-rollback'
  )
  assert.equal(
    validateDevDeliveryAction({
      action: 'retry-operation',
      payload: {
        operationId: OPERATION_ID,
        idempotencyKey: 'version-center:retry:fixed-0001',
      },
    }).action,
    'retry-operation'
  )
  assert.throws(
    () =>
      validateDevDeliveryAction({
        action: 'retry-operation',
        payload: {
          operationId: OPERATION_ID,
          idempotencyKey: 'version-center:retry:fixed-0001',
          gitSha: SHA,
        },
      }),
    /unsupported fields/u
  )
})

test('version center keeps test data rebuild on its dedicated two-step executor', async (t) => {
  const { root, store } = createProject(t)
  const child = new EventEmitter()
  const downloads = []
  let preparedRequest
  let spawned
  let preflightReads = 0
  const qualified = {
    status: 'passed',
    remote: { runtime: { serverSha: SHA } },
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [
        {
          gitSha: SHA,
          version: '2026.07.29-1',
          status: 'published',
          completeAssets: true,
        },
      ],
      downloadReleaseControl(gitSha, destination) {
        downloads.push(gitSha)
        return directControlDownload(destination)
      },
    },
    async runPreflight(target) {
      assert.equal(target, 'customer-test-133')
      preflightReads += 1
      return qualified
    },
    prepareDatabaseRebuildAction(request, { runPreflight }) {
      const preflight = runPreflight(request.targetKey)
      assert.equal(preflight.remote?.runtime?.serverSha, SHA)
      assert.equal(preflight, qualified)
      preparedRequest = request
      let { operation } = createOrReuseDeliveryOperation(store, {
        action: 'rebuild-database',
        target: request.targetKey,
        gitSha: SHA,
        version: '2026.07.29-1',
        idempotencyKey: request.idempotencyKey,
        operationId: OPERATION_ID,
      })
      operation = transitionDeliveryOperation(store, operation.id, {
        status: 'running',
        message: 'fixed rebuild qualification started',
      })
      operation = transitionDeliveryOperation(store, operation.id, {
        status: 'ready',
        message: 'database rebuild is ready',
      })
      return {
        operation,
        plan: { status: 'eligible' },
        reused: false,
      }
    },
    spawnProcess(command, args, options) {
      spawned = { command, args, options }
      return child
    },
  })

  const prepared = await service.act({
    action: 'prepare-database-rebuild',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      target: 'customer-test-133',
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  })
  assert.equal(preflightReads, 1)
  assert.equal(prepared.operation.action, 'rebuild-database')
  assert.equal(prepared.operation.status, 'ready')
  assert.equal(
    prepared.operation.confirmationRequired,
    `REBUILD_DATABASE:customer-test-133:${SHA}:${OPERATION_ID}`
  )
  assert.equal(preparedRequest.targetKey, 'customer-test-133')
  assert.match(preparedRequest.releaseManifestPath, /release-manifest[.]json$/u)
  assert.deepEqual(downloads, [SHA])

  const accepted = await service.act({
    action: 'execute-database-rebuild',
    payload: {
      operationId: OPERATION_ID,
      confirmation: prepared.operation.confirmationRequired,
    },
  })
  assert.equal(accepted.accepted, true)
  assert.equal(accepted.operation.status, 'launching')
  assert.equal(spawned.command, process.execPath)
  assert.match(spawned.args[0], /database-rebuild-executor[.]mjs$/u)
  assert.doesNotMatch(spawned.args.join(' '), /promotion-executor/u)
  assert.equal(spawned.options.cwd, root)

  child.emit('close', 1)
  const failed = await service.readOperation(OPERATION_ID)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.issues[0].code, 'database_rebuild_executor_start_failed')
  assert.equal(failed.retry.allowed, false)
})

test('recovery evidence reader exposes only the newest strict passed receipt', (t) => {
  const { root } = createProject(t)
  writeBackupRestoreReport(root, backupRestoreReport(), 'target/valid')
  writeBackupRestoreReport(
    root,
    backupRestoreReport({
      backupId: 'br-yoyoosun-20260815T010000+0800',
      verifiedAt: '2026-08-14T17:00:00Z',
      summary: { restoreCompleted: false },
    }),
    'target/invalid-newer'
  )

  const receipt = readLatestBackupRestoreEvidence({
    projectRoot: root,
    target: 'customer-test-133',
    customer: 'yoyoosun',
    environment: 'customer-trial-133',
  })
  assert.equal(receipt.status, 'passed')
  assert.equal(receipt.target, 'customer-test-133')
  assert.equal(receipt.customer, 'yoyoosun')
  assert.equal(receipt.releaseVersion, SHA)
  assert.equal(receipt.verifiedAt, '2026-08-14T14:56:26.000Z')
  assert.equal(receipt.pendingFiles, 0)
  assert.equal(receipt.disposableCleanup, 'passed')
  assert.match(receipt.reportPath, /^output\/customers\/yoyoosun\//u)
  assert.match(receipt.reportSha256, /^[0-9a-f]{64}$/u)
  assert.equal(Object.hasOwn(receipt, 'restoreTarget'), false)
  assert.equal(Object.hasOwn(receipt, 'sourceAlias'), false)
  assert.equal(Object.hasOwn(receipt, 'smoke'), false)
})

test('recovery evidence reader rejects a report that does not prove cleanup', (t) => {
  const { root } = createProject(t)
  writeBackupRestoreReport(
    root,
    backupRestoreReport({
      restoreTarget: 'temp-postgres-container:still-running',
    })
  )
  assert.equal(
    readLatestBackupRestoreEvidence({
      projectRoot: root,
      target: 'customer-test-133',
      customer: 'yoyoosun',
      environment: 'customer-trial-133',
    }),
    null
  )
})

test('delivery summary binds a recovery receipt to registered target identity', async (t) => {
  const { root, store } = createProject(t)
  const receipt = Object.freeze({ status: 'passed', backupId: 'br-fixed' })
  const contexts = []
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (targetKey) => ({
      status: 'passed',
      target: targetKey,
      purpose:
        targetKey === 'customer-test-133'
          ? 'customer-clean-acceptance'
          : 'project-demo-simulated',
      ...(targetKey === 'demo-133'
        ? {
            customer: 'yoyoosun',
            trialTarget: 'customer-trial-133',
          }
        : {}),
    }),
    readRecoveryEvidence(context) {
      contexts.push(context)
      return receipt
    },
  })

  const result = await service.summary()
  assert.deepEqual(
    result.targets.map((target) => target.key),
    ['demo-133', 'customer-test-133', 'production-133']
  )
  assert.strictEqual(result.recovery.backupRestore, receipt)
  assert.deepEqual(contexts, [
    {
      projectRoot: root,
      target: 'demo-133',
      customer: 'yoyoosun',
      environment: 'customer-trial-133',
    },
  ])
})

test('delivery summary exposes the complete current operation-store window', async (t) => {
  const { root, store } = createProject(t)
  for (let index = 1; index <= 83; index += 1) {
    createOrReuseDeliveryOperation(store, {
      action: 'release',
      target: 'gitlab-release',
      gitSha: SHA,
      version: `2026.07.29-${String(index)}`,
      idempotencyKey: `version-center:history:${String(index).padStart(4, '0')}`,
      metadata: { source: 'version-center' },
    })
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (targetKey) => ({
      status: 'passed',
      target: targetKey,
      purpose:
        targetKey === 'customer-test-133'
          ? 'customer-clean-acceptance'
          : 'project-demo-simulated',
    }),
    readRecoveryEvidence: () => null,
  })

  const result = await service.summary()
  assert.equal(result.operations.length, 83)
})

test('delivery summary binds version actions to Git ancestry instead of timestamps', async (t) => {
  const { root, store } = createProject(t)
  const currentSha = 'b'.repeat(40)
  const version = {
    gitSha: SHA,
    version: '2026.07.29-1',
    publishedAt: '2025-01-01T00:00:00.000Z',
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [version],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (targetKey) => ({
      status: 'passed',
      target: targetKey,
      purpose:
        targetKey === 'customer-test-133'
          ? 'customer-clean-acceptance'
          : 'project-demo-simulated',
      ...(targetKey === 'customer-test-133'
        ? {
            customer: 'yoyoosun',
            trialTarget: 'customer-trial-133',
          }
        : {}),
      remote: {
        runtime: { serverSha: currentSha, webSha: currentSha },
      },
    }),
    classifyRelation: ({ currentGitSha, candidateGitSha }) => ({
      schemaVersion: 'plush.git-ancestry-relation/v1',
      currentGitSha,
      candidateGitSha,
      relation: 'ahead',
      actionClass: 'promote',
      actionReason: 'candidate_descends_from_current',
    }),
    readRecoveryEvidence: () => null,
  })

  const result = await service.summary()
  assert.equal(result.versions[0].publishedAt, version.publishedAt)
  assert.equal(result.versions[0].actionClass, 'promote')
  assert.equal(
    result.versions[0].actionsByTarget['demo-133'].actionClass,
    'promote'
  )
  assert.equal(
    result.versions[0].actionReason,
    'candidate_descends_from_current'
  )
})

test('delivery summary exposes explicit initialization only for pristine eligible targets', async (t) => {
  const { root, store } = createProject(t)
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [
        {
          gitSha: SHA,
          version: '2026.07.29-1',
          publishedAt: '2026-07-29T01:00:00.000Z',
        },
      ],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (targetKey) => ({
      status: 'blocked',
      target: targetKey,
      purpose:
        targetKey === 'customer-test-133'
          ? 'customer-clean-acceptance'
          : 'project-demo-simulated',
      remote: {
        runtime: { serverSha: 'unknown', webSha: 'unknown' },
      },
    }),
    runInitializationPreflight: (targetKey) => ({
      schemaVersion: 'plush.target-initialization-preflight/v1',
      status: targetKey === 'demo-133' ? 'eligible' : 'blocked',
      target: targetKey,
      purpose:
        targetKey === 'customer-test-133'
          ? 'customer-clean-acceptance'
          : 'project-demo-simulated',
      remote: {
        rootState: 'absent',
      },
      blockers:
        targetKey === 'demo-133'
          ? []
          : ['initialization_base_image_unavailable'],
    }),
    readRecoveryEvidence: () => null,
  })

  const result = await service.summary()
  assert.deepEqual(result.versions[0].actionsByTarget['demo-133'], {
    actionClass: 'initialize',
    actionReason: 'pristine_target_initialization_available',
  })
  assert.deepEqual(result.versions[0].actionsByTarget['customer-test-133'], {
    actionClass: 'blocked',
    actionReason: 'target_identity_unavailable',
  })
  assert.equal(result.targets[0].initializationPreflight.status, 'eligible')
})

test('delivery middleware only reads evidence even with an old CSRF token', async () => {
  const calls = []
  const middleware = createDevDeliveryMiddleware({
    service: {
      async summary() {
        return { status: 'success' }
      },
      readOperation() {
        return { id: OPERATION_ID }
      },
      async act(action) {
        calls.push(action)
        return { action: action.action, accepted: true }
      },
    },
  })
  const session = await requestMiddleware(middleware, { url: '/__dev/api/delivery/session' })
  assert.equal(session.statusCode, 405)
  assert.equal(JSON.parse(session.body).csrfToken, undefined)

  const remote = await requestMiddleware(middleware, {
    remoteAddress: '192.168.0.8',
  })
  assert.equal(remote.statusCode, 403)

  const payload = JSON.stringify({
    action: 'dispatch-release',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  })
  const blocked = await requestMiddleware(middleware, {
    url: '/__dev/api/delivery/actions',
    method: 'POST',
    body: payload,
    headers: {
      'content-type': 'application/json',
      origin: 'http://127.0.0.1:5175',
      'sec-fetch-site': 'same-origin',
      'x-csrf-token': 'fixed-csrf-token',
    },
  })
  assert.equal(blocked.statusCode, 405)
  assert.equal(calls.length, 0)

  const unrelated = await requestMiddleware(middleware, {
    url: '/assets/application.js',
  })
  assert.equal(unrelated.nextCalled, true)
})

const passedDocuments = { total: 3, review: 0, blocked: 0, broken: 0, unverified: 0, ready: true }

function releaseCI() {
  return {
    listPipelineTimings: async () => ({
      schemaVersion: 'plush.delivery-pipeline-timings/v1',
      runs: [{ id: 83,
attempt: 1,
workflow: 'ci',
event: 'push',
gitSha: SHA,
        status: 'completed',
conclusion: 'success',
url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/83',
        jobs: CI_STRICT_JOB_NAMES.map((name, i) => ({
          id: i + 1, name, status: 'completed', conclusion: 'success',
        })),
      }],
    }),
    readCiEvidencePackage: async () => ({ validUntil: Date.now() + 60000 }),
  }
}

test('release dispatch is idempotent and never writes the target', async (t) => {
  const { root, store } = createProject(t)
  let dispatchCount = 0
  let dispatchedVersionReference = null
  const provider = {
    getReleaseStatus() {
      return { status: 'missing', release: null }
    },
    ...releaseCI(),
    dispatchRelease(input, { onSending }) {
      onSending()
      dispatchCount += 1
      dispatchedVersionReference = input.versionReference
      return { status: 'accepted', pipelineId: 392 }
    },
    listVersions() {
      return []
    },
    downloadRelease() {
      throw new Error('not used')
    },
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    readDocuments: () => passedDocuments,
    operationStore: store,
    provider,
    now: () => '2026-07-29T01:00:00.000Z',
    readRepositoryState: async () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'b'.repeat(64),
    }),
    runPreflight: () => {
      throw new Error('target preflight must not run for release dispatch')
    },
  })
  const request = {
    action: 'dispatch-release',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  }
  const first = await service.act(request)
  const second = await service.act({
    ...request,
    payload: {
      ...request.payload,
      idempotencyKey: 'version-center:fixed:0002',
    },
  })
  assert.equal(first.operation.status, 'waiting')
  assert.match(first.operation.trace.pipelineUrl, /\/pipelines\/392$/u)
  assert.equal(second.operation.id, first.operation.id)
  assert.equal(second.operation.idempotency.requestCount, 2)
  assert.equal(second.operation.idempotency.reuseCount, 1)
  assert.deepEqual(second.operation.idempotency.basis, [
    'action',
    'target',
    'git_sha',
    'version',
    'delivery_inputs',
  ])
  assert.equal(dispatchCount, 1)
  assert.equal(dispatchedVersionReference, '2026-07-29T01:00:00.000Z')
})

test('ambiguous release dispatch requires readback and refuses a duplicate retry', async (t) => {
  const { root, store } = createProject(t)
  let dispatchCount = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    readDocuments: () => passedDocuments,
    operationStore: store,
    now: () => '2026-07-29T01:00:00.000Z',
    provider: {
      getReleaseStatus: () => ({ status: 'missing', release: null }),
      ...releaseCI(),
      dispatchRelease(input, { onSending }) {
        onSending()
        dispatchCount += 1
        if (dispatchCount === 1) throw new Error('temporary dispatch failure')
        return { status: 'accepted' }
      },
      listVersions: () => [],
      downloadRelease: () => {
        throw new Error('not used')
      },
    },
    readRepositoryState: async () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'b'.repeat(64),
    }),
  })
  await assert.rejects(
    service.act({
      action: 'dispatch-release',
      payload: {
        gitSha: SHA,
        version: '2026.07.29-1',
        idempotencyKey: 'version-center:release:fixed-0001',
      },
    }),
    /temporary dispatch failure/u
  )
  const pending = listDeliveryOperations(store)[0]
  assert.equal(pending.status, 'waiting')
  await assert.rejects(
    service.act({
      action: 'retry-operation',
      payload: {
        operationId: pending.id,
        idempotencyKey: 'version-center:retry:fixed-0002',
      },
    })
  )
  assert.equal(dispatchCount, 1)
  assert.equal(listDeliveryOperations(store).length, 1)
})

test('workbench retry refuses an unknown target outcome', async (t) => {
  const { root, store } = createProject(t)
  const created = createOrReuseDeliveryOperation(store, {
    action: 'promote',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: 'version-center:promote:fixed-0001',
  })
  transitionDeliveryOperation(store, created.operation.id, {
    status: 'running',
    message: 'target write started',
  })
  transitionDeliveryOperation(store, created.operation.id, {
    status: 'not_proven',
    message: 'target outcome is unknown',
  })
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
  })
  await assert.rejects(
    service.act({
      action: 'retry-operation',
      payload: {
        operationId: created.operation.id,
        idempotencyKey: 'version-center:retry:fixed-0002',
      },
    }),
    /read back before retry/u
  )
})

test('workbench does not offer generic retry for dedicated high-risk actions', async (t) => {
  const { root, store } = createProject(t)
  const created = createOrReuseDeliveryOperation(store, {
    action: 'rebuild-database',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: 'version-center:rebuild:fixed-0001',
  })
  transitionDeliveryOperation(store, created.operation.id, {
    status: 'failed',
    message: 'database qualification failed before target write',
  })
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
  })
  const operation = await service.readOperation(created.operation.id)
  assert.equal(operation.retry.allowed, false)
  assert.equal(operation.retry.reason, 'action_not_retryable')
  await assert.rejects(
    service.act({
      action: 'retry-operation',
      payload: {
        operationId: created.operation.id,
        idempotencyKey: 'version-center:retry:fixed-0002',
      },
    }),
    /cannot be retried/u
  )
})

test('delivery summary exposes operation durations without requesting pipeline timings', async (t) => {
  const { root, store } = createProject(t)
  createOrReuseDeliveryOperation(store, {
    action: 'release',
    target: 'gitlab-release',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: IDEMPOTENCY_KEY,
    operationId: OPERATION_ID,
    now: '2026-08-08T01:00:00.000Z',
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'running',
    message: 'release dispatch started',
    now: '2026-08-08T01:00:05.000Z',
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'waiting',
    message: 'release workflow accepted',
    metadata: {
      transferBytes: 1_265_345_566,
      transferDurationMs: 65_000,
      transferBytesPerSecond: 19_466_855,
      serverArchiveBytes: 1_029_740_032,
      webArchiveBytes: 235_604_992,
      backupSizeBytes: 612_412,
      serverDigest: `sha256:${'c'.repeat(64)}`,
      webDigest: `sha256:${'d'.repeat(64)}`,
      buildPerformance: {
        schemaVersion: 'plush.release-build-performance/v1',
        durationMs: 240_000,
        cacheMode: 'builder',
        completedVertexCount: 20,
        cacheHitCount: 16,
        cacheMissCount: 4,
        cacheHitRateBasisPoints: 8_000,
      },
    },
    now: '2026-08-08T01:01:10.000Z',
  })
  const directOperationId = '123e4567-e89b-42d3-a456-426614174003'
  createOrReuseDeliveryOperation(store, {
    action: 'promote',
    target: 'demo-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: 'version-center:promote:fixed-0003',
    operationId: directOperationId,
    now: '2026-08-08T02:00:00.000Z',
  })
  transitionDeliveryOperation(store, directOperationId, {
    status: 'running',
    message: 'promotion started',
    now: '2026-08-08T02:00:01.000Z',
  })
  transitionDeliveryOperation(store, directOperationId, {
    status: 'waiting',
    message: 'target acquisition completed',
    metadata: {
      controlTransferBytes: 2_048,
      controlTransferDurationMs: 200,
      controlTransferBytesPerSecond: 10_240,
      targetAcquisitionBytes: 1_000_000,
      targetAcquisitionDurationMs: 4_000,
      targetAcquisitionBytesPerSecond: 250_000,
    },
    now: '2026-08-08T02:00:10.000Z',
  })
  let timingReads = 0
  const timingPayload = {
    schemaVersion: 'plush.delivery-pipeline-timings/v1',
    generatedAt: '2026-08-08T01:01:00.000Z',
    runs: [],
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      listPipelineTimings() {
        timingReads += 1
        return timingPayload
      },
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'b'.repeat(64),
    }),
    runPreflight: (targetKey) => ({
      status: 'passed',
      target: targetKey,
      purpose:
        targetKey === 'customer-test-133'
          ? 'customer-clean-acceptance'
          : 'project-demo-simulated',
    }),
  })

  const first = await service.summary()
  const second = await service.summary()
  assert.equal('timings' in first, false)
  assert.equal('timings' in second, false)
  assert.equal(timingReads, 0)
  const historicalOperation = first.operations.find(
    (operation) => operation.id === OPERATION_ID
  )
  const directOperation = first.operations.find(
    (operation) => operation.id === directOperationId
  )
  assert.equal(historicalOperation.durationMs, 70_000)
  assert.deepEqual(
    historicalOperation.stages.map((item) => item.durationMs),
    [65_000]
  )
  assert.equal(historicalOperation.stages[0].label, '历史制品中转')
  assert.deepEqual(historicalOperation.metrics, {
    transferBytes: 1_265_345_566,
    transferDurationMs: 65_000,
    transferBytesPerSecond: 19_466_855,
    serverArchiveBytes: 1_029_740_032,
    webArchiveBytes: 235_604_992,
    backupSizeBytes: 612_412,
    serverDigest: `sha256:${'c'.repeat(64)}`,
    webDigest: `sha256:${'d'.repeat(64)}`,
    buildPerformance: {
      schemaVersion: 'plush.release-build-performance/v1',
      durationMs: 240_000,
      cacheMode: 'builder',
      completedVertexCount: 20,
      cacheHitCount: 16,
      cacheMissCount: 4,
      cacheHitRateBasisPoints: 8_000,
    },
    targetCacheHit: null,
    targetImageCacheHit: null,
    targetCacheSource: null,
    avoidedTransferBytes: null,
    avoidedTransferDurationMs: null,
    avoidedTransferBaselineOperationId: null,
    dockerLoadSkipped: null,
    cacheBasis: [],
    stillExecutedChecks: [],
  })
  assert.deepEqual(
    directOperation.stages.map((stage) => [
      stage.id,
      stage.label,
      stage.durationMs,
    ]),
    [
      ['control_transfer', '控制包传输', 200],
      ['artifact_fetch', 'GitLab 内部取件', 4_000],
    ]
  )
  assert.equal(directOperation.metrics.transferBytes, 1_000_000)
  assert.equal(directOperation.metrics.transferDurationMs, 4_000)
  assert.equal(directOperation.metrics.transferBytesPerSecond, 250_000)
})

test('promotion executor is launched once and an unstarted child fails closed', async (t) => {
  const { root, store } = createProject(t)
  createOrReuseDeliveryOperation(store, {
    action: 'promote',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: IDEMPOTENCY_KEY,
    operationId: OPERATION_ID,
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'running',
    message: 'preflight started',
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'ready',
    message: 'promotion ready',
  })
  const currentSha = 'b'.repeat(40)
  createOrReuseDeliveryOperation(store, {
    action: 'rollback',
    target: 'customer-test-133',
    gitSha: 'c'.repeat(40),
    version: '2026.07.28-1',
    idempotencyKey: 'version-center:rollback:fixed-0002',
    operationId: ROLLBACK_OPERATION_ID,
    metadata: {
      source: 'version-center',
      currentGitSha: currentSha,
      currentVersion: '2026.07.29-1',
    },
  })
  transitionDeliveryOperation(store, ROLLBACK_OPERATION_ID, {
    status: 'running',
    message: 'rollback qualification started',
  })
  transitionDeliveryOperation(store, ROLLBACK_OPERATION_ID, {
    status: 'ready',
    message: 'rollback ready',
  })
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  let spawnCount = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
    spawnProcess(command, args, options) {
      spawnCount += 1
      assert.equal(command, process.execPath)
      assert.equal(options.shell, undefined)
      assert.deepEqual(options.stdio, ['ignore', 'ignore', 'pipe'])
      assert(
        args.some((item) => String(item).endsWith('/promotion-executor.mjs'))
      )
      return child
    },
  })
  const confirmation = `PROMOTE:customer-test-133:${SHA}:${OPERATION_ID}`
  const accepted = await service.act({
    action: 'execute-promotion',
    payload: { operationId: OPERATION_ID, confirmation },
  })
  assert.equal(accepted.accepted, true)
  assert.equal(accepted.operation.status, 'launching')
  await assert.rejects(
    service.act({
      action: 'execute-promotion',
      payload: { operationId: OPERATION_ID, confirmation },
    }),
    /already running/u
  )
  await assert.rejects(
    service.act({
      action: 'execute-rollback',
      payload: {
        operationId: ROLLBACK_OPERATION_ID,
        confirmation: `ROLLBACK:customer-test-133:${currentSha}:${'c'.repeat(40)}:${ROLLBACK_OPERATION_ID}`,
      },
    }),
    /already running/u
  )
  child.stderr.emit(
    'data',
    Buffer.from(
      'startup failed token=child-secret https://user:pass@example.test/private'
    )
  )
  child.emit('close', 1)
  assert.equal(spawnCount, 1)
  const failed = readDeliveryOperation(store, OPERATION_ID)
  assert.equal(failed.status, 'failed')
  assert.match(failed.issues[0].message, /executor_exit=1/u)
  assert.doesNotMatch(
    failed.issues[0].message,
    /child-secret|user:pass|example[.]test/u
  )
})

test('upgrade promotion proves the current direct-fetch rollback transport before prepare and launch', async (t) => {
  const { root, store } = createProject(t)
  const currentSha = 'b'.repeat(40)
  const downloads = []
  const child = new EventEmitter()
  let spawnCount = 0
  const preparePromotionAction = async (
    { idempotencyKey, targetKey },
    { qualifyEligiblePlan }
  ) => {
    let { operation } = createOrReuseDeliveryOperation(store, {
      action: 'promote',
      target: targetKey,
      gitSha: SHA,
      version: '2026.07.29-1',
      idempotencyKey,
      operationId: OPERATION_ID,
      metadata: { source: 'version-center' },
    })
    operation = transitionDeliveryOperation(store, operation.id, {
      status: 'running',
      message: 'fixed preflight',
    })
    const plan = {
      status: 'eligible',
      ancestry: { currentGitSha: currentSha },
    }
    const qualification = await qualifyEligiblePlan({
      operation,
      plan,
      promotionMode: 'upgrade',
    })
    operation = transitionDeliveryOperation(store, operation.id, {
      status: qualification.status,
      message: qualification.message,
      issues: qualification.issues,
      metadata: {
        ...operation.metadata,
        ...(qualification.metadata || {}),
        promotionMode: 'upgrade',
      },
    })
    return {
      operation,
      plan,
      reused: false,
    }
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [
        {
          gitSha: SHA,
          version: '2026.07.29-1',
          status: 'published',
          completeAssets: true,
          promotionEligible: true,
        },
      ],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadReleaseControl(gitSha, destination) {
        downloads.push(gitSha)
        return directControlDownload(destination)
      },
    },
    preparePromotionAction,
    spawnProcess() {
      spawnCount += 1
      return child
    },
  })
  const prepared = await service.act({
    action: 'prepare-promotion',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      target: 'demo-133',
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  })
  assert.equal(prepared.operation.status, 'ready')
  const preparedRaw = readDeliveryOperation(store, OPERATION_ID)
  assert.equal(preparedRaw.metadata.currentGitSha, currentSha)
  assert.equal(preparedRaw.metadata.currentReleaseTransportVerified, true)
  assert.deepEqual(
    preparedRaw.events.map((event) => event.status),
    ['queued', 'running', 'ready']
  )
  const confirmation = `PROMOTE:demo-133:${SHA}:${OPERATION_ID}`
  const accepted = await service.act({
    action: 'execute-promotion',
    payload: { operationId: OPERATION_ID, confirmation },
  })
  assert.equal(accepted.operation.status, 'launching')
  assert.deepEqual(downloads, [SHA, currentSha, currentSha])
  assert.equal(spawnCount, 1)
  child.emit('close', 1)
})

test('promotion preparation binds recovery drill only when it is the newest passed rollback', async (t) => {
  const { root, store } = createProject(t)
  const recoveryDrillId = '123e4567-e89b-42d3-a456-426614174009'
  const rollbackGitSha = 'b'.repeat(40)
  createOrReuseDeliveryOperation(store, {
    action: 'rollback',
    target: 'demo-133',
    gitSha: rollbackGitSha,
    version: '2026.07.28-1',
    idempotencyKey: `version-center:rollback:${recoveryDrillId}`,
    operationId: ROLLBACK_OPERATION_ID,
    metadata: {
      source: 'version-center',
      currentGitSha: SHA,
      currentVersion: '2026.07.29-1',
      recoveryDrillId,
    },
  })
  transitionDeliveryOperation(store, ROLLBACK_OPERATION_ID, {
    status: 'running',
    message: 'rollback qualification started',
  })
  transitionDeliveryOperation(store, ROLLBACK_OPERATION_ID, {
    status: 'passed',
    message: 'rollback completed',
  })

  let capturedLineage = null
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [
        {
          gitSha: SHA,
          version: '2026.07.29-1',
          status: 'published',
          completeAssets: true,
          promotionEligible: true,
        },
      ],
      downloadReleaseControl: (_gitSha, destination) =>
        directControlDownload(destination),
    },
    async preparePromotionAction(input) {
      capturedLineage = input.recoveryLineage
      const created = createOrReuseDeliveryOperation(store, {
        action: 'promote',
        target: input.targetKey,
        gitSha: SHA,
        version: '2026.07.29-1',
        idempotencyKey: input.idempotencyKey,
        operationId: OPERATION_ID,
      })
      let { operation } = created
      const { reused } = created
      if (!reused) {
        operation = transitionDeliveryOperation(store, operation.id, {
          status: 'running',
          message: 'promotion qualification started',
        })
        operation = transitionDeliveryOperation(store, operation.id, {
          status: 'ready',
          message: 'promotion ready',
        })
      }
      return { operation, plan: { status: 'eligible' }, reused }
    },
  })

  await service.act({
    action: 'prepare-promotion',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      target: 'demo-133',
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  })

  assert.deepEqual(capturedLineage, {
    drillId: recoveryDrillId,
    rollbackOperationId: ROLLBACK_OPERATION_ID,
    rollbackGitSha,
  })

  const ordinaryRollbackId = '33333333-3333-4333-8333-333333333333'
  createOrReuseDeliveryOperation(store, {
    action: 'rollback',
    target: 'demo-133',
    gitSha: rollbackGitSha,
    version: '2026.07.28-1',
    idempotencyKey: 'version-center:rollback:ordinary-later',
    operationId: ordinaryRollbackId,
    metadata: { currentGitSha: SHA },
    now: '2030-01-01T00:00:00.000Z',
  })
  transitionDeliveryOperation(store, ordinaryRollbackId, {
    status: 'running',
    message: 'ordinary rollback started',
    now: '2030-01-01T00:00:01.000Z',
  })
  transitionDeliveryOperation(store, ordinaryRollbackId, {
    status: 'passed',
    message: 'ordinary rollback completed',
    now: '2030-01-01T00:00:02.000Z',
  })
  await service.act({
    action: 'prepare-promotion',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      target: 'demo-133',
      idempotencyKey: `${IDEMPOTENCY_KEY}:after-ordinary-rollback`,
    },
  })
  assert.equal(capturedLineage, null)
})

test('upgrade promotion is blocked before target write when current rollback transport is missing', async (t) => {
  const { root, store } = createProject(t)
  const currentSha = 'b'.repeat(40)
  let spawnCount = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [
        {
          gitSha: SHA,
          version: '2026.07.29-1',
          status: 'published',
          completeAssets: true,
          promotionEligible: true,
        },
      ],
      downloadReleaseControl(gitSha, destination) {
        if (gitSha === currentSha) throw new Error('missing source package')
        return directControlDownload(destination)
      },
    },
    async preparePromotionAction(
      { idempotencyKey, targetKey },
      { qualifyEligiblePlan }
    ) {
      let { operation } = createOrReuseDeliveryOperation(store, {
        action: 'promote',
        target: targetKey,
        gitSha: SHA,
        version: '2026.07.29-1',
        idempotencyKey,
        operationId: OPERATION_ID,
      })
      operation = transitionDeliveryOperation(store, operation.id, {
        status: 'running',
        message: 'fixed preflight',
      })
      const plan = {
        status: 'eligible',
        ancestry: { currentGitSha: currentSha },
      }
      const qualification = await qualifyEligiblePlan({
        operation,
        plan,
        promotionMode: 'upgrade',
      })
      operation = transitionDeliveryOperation(store, operation.id, {
        status: qualification.status,
        message: qualification.message,
        issues: qualification.issues,
        metadata: {
          ...operation.metadata,
          ...(qualification.metadata || {}),
          promotionMode: 'upgrade',
        },
      })
      return {
        operation,
        plan,
        reused: false,
      }
    },
    spawnProcess() {
      spawnCount += 1
      return new EventEmitter()
    },
  })
  const prepared = await service.act({
    action: 'prepare-promotion',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      target: 'demo-133',
      idempotencyKey: IDEMPOTENCY_KEY,
    },
  })
  assert.equal(prepared.operation.status, 'blocked')
  assert.equal(
    prepared.operation.issues[0].code,
    'promotion_current_release_transport_unavailable'
  )
  assert.deepEqual(
    readDeliveryOperation(store, OPERATION_ID).events.map(
      (event) => event.status
    ),
    ['queued', 'running', 'blocked']
  )
  assert.equal(spawnCount, 0)
})

test('a synchronous executor start failure is terminal and is not retried', async (t) => {
  const { root, store } = createProject(t)
  const originalFetchToken = process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN
  const originalProviderToken = process.env.PLUSH_GITLAB_TOKEN
  const originalReadToken = process.env.PLUSH_GITLAB_READ_TOKEN
  process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN = 'promotion-target-fetch-token'
  process.env.PLUSH_GITLAB_TOKEN = 'must-not-reach-promotion-child'
  process.env.PLUSH_GITLAB_READ_TOKEN = 'must-not-reach-promotion-child'
  t.after(() => {
    if (originalFetchToken === undefined) {
      delete process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN
    } else {
      process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN = originalFetchToken
    }
    if (originalProviderToken === undefined) {
      delete process.env.PLUSH_GITLAB_TOKEN
    } else {
      process.env.PLUSH_GITLAB_TOKEN = originalProviderToken
    }
    if (originalReadToken === undefined) {
      delete process.env.PLUSH_GITLAB_READ_TOKEN
    } else {
      process.env.PLUSH_GITLAB_READ_TOKEN = originalReadToken
    }
  })
  createOrReuseDeliveryOperation(store, {
    action: 'promote',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: IDEMPOTENCY_KEY,
    operationId: OPERATION_ID,
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'running',
    message: 'preflight started',
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'ready',
    message: 'promotion ready',
  })
  let spawnCount = 0
  let spawnedOptions
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
    spawnProcess(_command, _args, options) {
      spawnCount += 1
      spawnedOptions = options
      throw new Error(
        'executor unavailable token=start-secret /Users/example/private/runner'
      )
    },
  })
  const confirmation = `PROMOTE:customer-test-133:${SHA}:${OPERATION_ID}`
  await assert.rejects(
    service.act({
      action: 'execute-promotion',
      payload: { operationId: OPERATION_ID, confirmation },
    }),
    /executor unavailable/u
  )
  assert.equal(spawnCount, 1)
  assert.equal(
    spawnedOptions.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN,
    'promotion-target-fetch-token'
  )
  assert.equal(Object.hasOwn(spawnedOptions.env, 'PLUSH_GITLAB_TOKEN'), false)
  assert.equal(
    Object.hasOwn(spawnedOptions.env, 'PLUSH_GITLAB_READ_TOKEN'),
    false
  )
  const failed = readDeliveryOperation(store, OPERATION_ID)
  assert.equal(failed.status, 'failed')
  assert.match(failed.issues[0].message, /executor unavailable/u)
  assert.doesNotMatch(
    failed.issues[0].message,
    /start-secret|\/Users\/|private\/runner/u
  )
  await assert.rejects(
    service.act({
      action: 'execute-promotion',
      payload: { operationId: OPERATION_ID, confirmation },
    }),
    /not ready/u
  )
  assert.equal(spawnCount, 1)
})

test('delivery executor child receives only the declared canonical operation store root', async (t) => {
  const execution = createProject(t)
  const canonical = createProject(t)
  createOrReuseDeliveryOperation(canonical.store, {
    action: 'promote',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: IDEMPOTENCY_KEY,
    operationId: OPERATION_ID,
  })
  transitionDeliveryOperation(canonical.store, OPERATION_ID, {
    status: 'running',
    message: 'preflight started',
  })
  transitionDeliveryOperation(canonical.store, OPERATION_ID, {
    status: 'ready',
    message: 'promotion ready',
  })
  const child = new EventEmitter()
  let spawnedOptions
  const env = {
    [DELIVERY_OPERATION_STORE_REPO_ROOT_ENV]: canonical.root,
  }
  const service = createDevDeliveryService({
    projectRoot: execution.root,
    env,
    provider: {
      provider: 'gitlab',
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadReleaseControl: (_gitSha, destination) =>
        directControlDownload(destination),
    },
    spawnProcess(_command, _args, options) {
      spawnedOptions = options
      return child
    },
  })
  const confirmation = `PROMOTE:customer-test-133:${SHA}:${OPERATION_ID}`
  const accepted = await service.act({
    action: 'execute-promotion',
    payload: { operationId: OPERATION_ID, confirmation },
  })
  assert.equal(accepted.accepted, true)
  assert.equal(
    spawnedOptions.env[DELIVERY_OPERATION_STORE_REPO_ROOT_ENV],
    path.resolve(canonical.store, '../../..')
  )
  assert.equal(
    Object.hasOwn(process.env, DELIVERY_OPERATION_STORE_REPO_ROOT_ENV),
    false
  )
  assert.deepEqual(env, {})
  child.emit('close', 1)
  assert.equal(
    readDeliveryOperation(canonical.store, OPERATION_ID).status,
    'failed'
  )

  assert.throws(
    () =>
      createDevDeliveryService({
        projectRoot: execution.root,
        operationStore: canonical.store,
        operationStoreRepoRoot: execution.root,
        provider: {
          provider: 'gitlab',
          listVersions: () => [],
        },
      }),
    /does not match its declared repository root/u
  )
})

test('rollback executor uses the operation-bound current and target versions', async (t) => {
  const { root, store } = createProject(t)
  const currentSha = 'b'.repeat(40)
  createOrReuseDeliveryOperation(store, {
    action: 'rollback',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: IDEMPOTENCY_KEY,
    operationId: OPERATION_ID,
    metadata: {
      source: 'version-center',
      currentGitSha: currentSha,
      currentVersion: '2026.07.29-2',
      currentManifestSha256: 'f'.repeat(64),
      targetManifestSha256: 'f'.repeat(64),
      rollbackTransportMode: 'gitlab_internal_or_target_cache',
    },
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'running',
    message: 'rollback qualification started',
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'ready',
    message: 'rollback ready',
  })
  const originalToken = process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN
  const originalProviderToken = process.env.PLUSH_GITLAB_TOKEN
  process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN = 'v2-target-fetch-token'
  process.env.PLUSH_GITLAB_TOKEN = 'must-not-reach-v2-child'
  t.after(() => {
    if (originalToken === undefined) {
      delete process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN
    } else {
      process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN = originalToken
    }
    if (originalProviderToken === undefined) {
      delete process.env.PLUSH_GITLAB_TOKEN
    } else {
      process.env.PLUSH_GITLAB_TOKEN = originalProviderToken
    }
  })
  const child = new EventEmitter()
  let spawnedArgs = []
  let spawnedOptions
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadReleaseControl(_gitSha, destination) {
        return directControlDownload(destination)
      },
    },
    spawnProcess(_command, args, options) {
      spawnedArgs = args
      spawnedOptions = options
      return child
    },
  })
  const confirmation = `ROLLBACK:customer-test-133:${currentSha}:${SHA}:${OPERATION_ID}`
  const accepted = await service.act({
    action: 'execute-rollback',
    payload: { operationId: OPERATION_ID, confirmation },
  })
  assert.equal(accepted.accepted, true)
  assert.equal(accepted.operation.status, 'launching')
  assert(
    spawnedArgs.some((item) => String(item).endsWith('/rollback-executor.mjs'))
  )
  assert(spawnedArgs.some((item) => String(item).includes(currentSha)))
  assert(spawnedArgs.some((item) => String(item).includes(SHA)))
  assert.equal(
    spawnedOptions.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN,
    'v2-target-fetch-token'
  )
  assert.equal(
    Object.hasOwn(process.env, 'PLUSH_GITLAB_TARGET_FETCH_TOKEN'),
    false
  )
  assert.equal(Object.hasOwn(spawnedOptions.env, 'PLUSH_GITLAB_TOKEN'), false)
  assert.equal(Object.hasOwn(process.env, 'PLUSH_GITLAB_TOKEN'), false)
  child.emit('close', 1)
  assert.equal(readDeliveryOperation(store, OPERATION_ID).status, 'failed')
})

test('a saved rollback plan for retired transport is blocked before spawn', async (t) => {
  const { root, store } = createProject(t)
  const currentSha = 'b'.repeat(40)
  const currentManifestSha256 = 'f'.repeat(64)
  const targetManifestSha256 = 'e'.repeat(64)
  createOrReuseDeliveryOperation(store, {
    action: 'rollback',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: 'version-center:retired-rollback:0001',
    operationId: ROLLBACK_OPERATION_ID,
    metadata: {
      source: 'version-center',
      currentGitSha: currentSha,
      currentVersion: '2026.07.29-2',
      currentManifestSha256,
      targetManifestSha256,
      rollbackTransportMode: 'legacy_target_cache',
    },
  })
  transitionDeliveryOperation(store, ROLLBACK_OPERATION_ID, {
    status: 'running',
    message: 'rollback qualification started',
  })
  transitionDeliveryOperation(store, ROLLBACK_OPERATION_ID, {
    status: 'ready',
    message: 'rollback ready',
  })
  let spawnCount = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadReleaseControl(gitSha, destination) {
        return gitSha === currentSha
          ? directControlDownload(destination, currentManifestSha256)
          : { directory: destination, transportMode: 'legacy_v1_cache_only' }
      },
    },
    spawnProcess() {
      spawnCount += 1
      return new EventEmitter()
    },
  })
  const confirmation = `ROLLBACK:customer-test-133:${currentSha}:${SHA}:${ROLLBACK_OPERATION_ID}`
  await assert.rejects(
    service.act({
      action: 'execute-rollback',
      payload: { operationId: ROLLBACK_OPERATION_ID, confirmation },
    }),
    /rollback release transport is unavailable/u
  )
  const blocked = readDeliveryOperation(store, ROLLBACK_OPERATION_ID)
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.issues[0].code, 'rollback_target_transport_unavailable')
  assert.equal(spawnCount, 0)
})

test('workbench startup freezes an interrupted launch as not_proven', (t) => {
  const { root, store } = createProject(t)
  createOrReuseDeliveryOperation(store, {
    action: 'promote',
    target: 'customer-test-133',
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: IDEMPOTENCY_KEY,
    operationId: OPERATION_ID,
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'running',
    message: 'preflight started',
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'ready',
    message: 'promotion ready',
  })
  transitionDeliveryOperation(store, OPERATION_ID, {
    status: 'launching',
    message: 'promotion child launched',
  })
  createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
      dispatchRelease: () => {},
      downloadRelease: () => {},
    },
  })
  assert.equal(readDeliveryOperation(store, OPERATION_ID).status, 'not_proven')
})

test('delivery middleware reacquires a registered read credential once after reload and only on allowed requests', async () => {
  let loads = 0
  let configured
  const middleware = createDevDeliveryMiddleware({
    projectRoot: '/unused',
    resolveReadCredential: async () => {
      loads += 1
      return { token: 'reloaded-read-token', source: 'keychain' }
    },
    createService: (options) => {
      configured = options
      return { summary: async () => ({ status: 'success' }) }
    },
  })
  await requestMiddleware(middleware, { url: '/unrelated' })
  await requestMiddleware(middleware, {
    host: 'external.invalid',
    remoteAddress: '203.0.113.10',
  })
  assert.equal(loads, 0)
  const results = await Promise.all([
    requestMiddleware(middleware),
    requestMiddleware(middleware),
  ])
  assert.equal(loads, 1)
  assert.equal(configured.env.PLUSH_GITLAB_READ_TOKEN, 'reloaded-read-token')
  assert(
    results.every(
      (result) =>
        result.statusCode === 200 &&
        !result.body.includes('reloaded-read-token')
    )
  )
})

test('formal rollback lineage survives the public operation and client contracts into recovery status', async (t) => {
  const { createDevDeliveryClient } =
    await import('../src/dev-workbench/config/devDelivery.mjs')
  const { buildDevRecoveryOverview } =
    await import('../src/dev-workbench/config/devRecovery.mjs')
  const { root, store } = createProject(t)
  const drillId = '33333333-3333-4333-8333-333333333333'
  const oldSha = 'b'.repeat(40)
  const at = (minute) =>
    `2026-10-22T08:${String(minute).padStart(2, '0')}:00.000Z`
  for (const [id, action, sha, minute, metadata] of [
    [
      ROLLBACK_OPERATION_ID,
      'rollback',
      oldSha,
      0,
      { currentGitSha: SHA, recoveryDrillId: drillId },
    ],
    [
      OPERATION_ID,
      'promote',
      SHA,
      3,
      {
        currentGitSha: oldSha,
        recoveryDrillId: drillId,
        recoveryRollbackOperationId: ROLLBACK_OPERATION_ID,
        recoveryRollbackGitSha: oldSha,
      },
    ],
  ]) {
    createOrReuseDeliveryOperation(store, {
      operationId: id,
      action,
      target: 'demo-133',
      gitSha: sha,
      version: '2026.10.18-1',
      idempotencyKey: `recovery-proof:${id}`,
      metadata: { ...metadata, source: 'version-center' },
      now: at(minute),
    })
    transitionDeliveryOperation(store, id, {
      status: 'running',
      message: 'execution started',
      now: at(minute + 1),
    })
    transitionDeliveryOperation(store, id, {
      status: 'passed',
      message: 'runtime verification passed',
      now: at(minute + 2),
    })
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: { provider: 'gitlab' },
    now: () => at(6),
  })
  const client = createDevDeliveryClient({
    fetchImpl: async (url) => ({
      ok: true,
      json: async () => ({
        kind: 'plush.dev-delivery-operation-result',
        operation: await service.readOperation(url.split('/').at(-1)),
      }),
    }),
  })
  const operations = await Promise.all(
    [ROLLBACK_OPERATION_ID, OPERATION_ID].map((id) => client.operation(id))
  )
  assert.equal(operations[0].metadata.source, undefined)
  assert.deepEqual(Object.keys(operations[1].metadata).sort(), [
    'currentGitSha',
    'recoveryDrillId',
    'recoveryRollbackGitSha',
    'recoveryRollbackOperationId',
  ])
  const overview = buildDevRecoveryOverview(
    {
      target: {
        target: 'demo-133',
        status: 'passed',
        remote: { runtime: { serverSha: SHA, webSha: SHA } },
      },
      operations,
      versions: [],
    },
    { nowMs: Date.parse(at(6)) }
  )
  assert.equal(
    overview.drills.find((drill) => drill.key === 'rollback-forward').status,
    'current'
  )
})

test('delivery history searches all retained operations and returns bounded pages with matching statistics', async (t) => {
  const { root, store } = createProject(t)
  for (let index = 0; index < 231; index += 1) {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    const started = new Date(Date.UTC(2026, 7, 1, 0, index)).toISOString()
    const finished = new Date(Date.parse(started) + 10_000).toISOString()
    createOrReuseDeliveryOperation(store, {
      operationId: id,
      action: 'promote',
      target: index % 2 ? 'production-133' : 'demo-133',
      gitSha: SHA,
      version: `2026.08.01-${index + 1}`,
      idempotencyKey: `history-query:${id}`,
      now: started,
    })
    transitionDeliveryOperation(store, id, {
      status: 'running',
      message: 'started',
      now: started,
    })
    transitionDeliveryOperation(store, id, {
      status: index % 3 ? 'passed' : 'failed',
      message: 'finished',
      now: finished,
    })
  }
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: { provider: 'gitlab' },
  })
  const all = await service.history()
  assert.equal(all.total, 116)
  assert.equal(all.target, 'demo-133')
  assert.ok(
    all.operations.every((operation) => operation.target === 'demo-133')
  )
  assert.equal(all.operations.length, 50)
  assert.equal(all.statistics.counts.passed, 77)
  assert.equal(all.statistics.counts.failed, 39)
  assert.equal(all.statistics.passedDurationMedianMs, 10_000)
  assert.equal((await service.history({ page: '3' })).operations.length, 16)
  assert.equal((await service.history({ page: '999' })).page, 3)
  const large = await service.history({ pageSize: '500' })
  assert.equal(large.operations.length, 116)
  assert.equal(large.pageSize, 500)
  assert.deepEqual(large.statistics, all.statistics)
  assert.equal((await service.history({ pageSize: '100', page: '2' })).operations.length, 16)
  const oldest = await service.history({
    keyword: '00000000-0000-4000-8000-000000000000',
  })
  assert.equal(oldest.matched, 1)
  assert.equal(oldest.operations[0].version, '2026.08.01-1')
  const filtered = await service.history({
    target: 'production-133',
    result: 'attention',
    pageSize: '50',
  })
  assert.equal(filtered.total, 115)
  assert.equal(filtered.matched, 38)
  await assert.rejects(
    () => service.readOperation(all.operations[0].id, 'production-133'),
    /target does not match/u
  )
  assert.equal(filtered.statistics.counts.failed, 38)
  assert.equal(filtered.statistics.passedDurationMedianMs, null)
  assert.equal(
    (await service.history({ keyword: 'no-such-version' })).matched,
    0
  )
  for (const query of [
    { page: '0' },
    { pageSize: '501' },
    { result: 'unexpected' },
    { target: 'all' },
    { target: 'unknown' },
    { keyword: 'a'.repeat(129) },
    { command: 'anything' },
  ]) {
    await assert.rejects(() => service.history(query), /invalid/u)
  }
  const middleware = createDevDeliveryMiddleware({
    service,
    csrfToken: 'a'.repeat(32),
  })
  const response = await requestMiddleware(middleware, {
    url: '/__dev/api/delivery/operations?page=2',
  })
  assert.equal(response.statusCode, 200)
  const duplicated = await requestMiddleware(middleware, {
    url: '/__dev/api/delivery/operations?page=1&page=2',
  })
  assert.equal(duplicated.statusCode, 409)
})

test('history isolates all three deployments and shared releases even when another record is damaged at startup', async (t) => {
  const { root, store } = createProject(t)
  const targets = [
    'demo-133',
    'customer-test-133',
    'production-133',
    'gitlab-release',
    'test-133',
  ]
  const ids = targets.map((target, index) => {
    const { operation } = createOrReuseDeliveryOperation(store, {
      action: target.endsWith('-release') ? 'release' : 'promote',
      target,
      gitSha: SHA,
      version: '2026.10.22-1',
      idempotencyKey: `isolated-history-${index}`,
    })
    transitionDeliveryOperation(store, operation.id, {
      status: 'running',
      message: 'started',
    })
    transitionDeliveryOperation(store, operation.id, {
      status: 'passed',
      message: 'finished',
    })
    return operation.id
  })
  const damaged = path.join(
    store,
    'operations',
    'ffffffff-ffff-4fff-8fff-ffffffffffff.json'
  )
  writeFileSync(damaged, '{')
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: { provider: 'gitlab' },
  })
  for (const [index, target] of targets.entries()) {
    const history = await service.history({ target })
    assert.equal(history.total, 1)
    assert.equal(history.matched, 1)
    assert.equal(history.operations[0].id, ids[index])
    assert.equal(history.integrity.unreadableOperations, 1)
    if (target === 'test-133')
      { assert.deepEqual(history.operations[0].retry, {
        allowed: false,
        reason: 'historical_target_read_only',
      }) }
    assert.equal(
      (
        await service.history({
          target,
          keyword: ids[(index + 1) % ids.length],
        })
      ).matched,
      0
    )
    assert.equal(
      (await service.readOperation(ids[index], target)).target,
      target
    )
    await assert.rejects(
      () =>
        service.readOperation(ids[index], targets[(index + 1) % ids.length]),
      /target does not match/u
    )
  }
  await assert.rejects(service.summary())
  // Mutation/recovery must stay fail-closed even while intact history is readable.
  await assert.rejects(
    service.act({
      action: 'dispatch-release',
      payload: {
        gitSha: SHA,
        version: '2026.10.22-1',
        idempotencyKey: 'isolation-no-write-1',
      },
    })
  )
  rmSync(damaged)
  assert.equal((await service.history()).integrity.unreadableOperations, 0)
  await assert.rejects(
    service.act({
      action: 'retry-operation',
      payload: {
        operationId: ids.at(-1),
        idempotencyKey: 'historical-target-no-retry',
      },
    }),
    /historical deployment target is read-only/u
  )
  const middleware = createDevDeliveryMiddleware({
    service,
    csrfToken: 'a'.repeat(32),
  })
  const response = await requestMiddleware(middleware, {
    url: `/__dev/api/delivery/operations/${ids[0]}?target=production-133`,
  })
  assert.equal(response.statusCode, 409)
})

test('large version summaries yield to local history and share ancestry work for identical deployed SHAs', async (t) => {
  const { root, store } = createProject(t)
  const versions = Array.from({ length: 40 }, (_, index) => ({
    gitSha: index.toString(16).padStart(40, '0'),
    version: `2026.10.22-${index + 1}`,
  }))
  let comparisons = 0
  let historyServedDuringSummary = false
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => versions,
      getReleaseStatus: () => ({ status: 'missing' }),
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (target) => ({
      status: 'passed',
      target,
      remote: { runtime: { serverSha: SHA, webSha: SHA } },
    }),
    readRecoveryEvidence: () => null,
    classifyRelation: () => {
      comparisons += 1
      if (comparisons === 1) {
        setImmediate(async () => {
          assert.equal(
            (await service.history({ target: 'production-133' })).target,
            'production-133'
          )
          historyServedDuringSummary = comparisons < versions.length
        })
      }
      return {
        actionClass: 'promote',
        actionReason: 'candidate_descends_from_current',
      }
    },
  })
  const summary = await service.summary()
  assert.equal(historyServedDuringSummary, true)
  assert.equal(comparisons, versions.length)
  assert.equal(summary.versions.length, versions.length)
  assert.equal(
    summary.versions[0].actionsByTarget['production-133'].actionClass,
    'promote'
  )
})

test('GitLab record repair is terminal-only and cannot spawn a deployment or mutate its original result', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'plush-record-repair-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = resolveDeliveryOperationStore(root)
  const { operation } = createOrReuseDeliveryOperation(store, {
    action: 'promote',
    target: 'demo-133',
    gitSha: SHA,
    version: '2026.10.22-1',
    idempotencyKey: IDEMPOTENCY_KEY,
  })
  let recordings = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: { provider: 'gitlab' },
    spawnProcess: () => {
      throw new Error('recording must never spawn target execution')
    },
    syncDeploymentRecord: async ({ operationId, store: source }) => {
      assert.equal(operationId, operation.id)
      assert.equal(source, store)
      recordings++
    },
  })
  const request = {
    action: 'sync-gitlab-record',
    payload: { operationId: operation.id },
  }
  assert.throws(
    () =>
      validateDevDeliveryAction({
        ...request,
        payload: { ...request.payload, command: 'deploy' },
      }),
    /unsupported fields/u
  )
  await assert.rejects(service.act(request), /terminal/u)
  assert.equal(recordings, 0)
  transitionDeliveryOperation(store, operation.id, {
    status: 'blocked',
    message: 'preflight blocked',
  })
  const before = readDeliveryOperation(store, operation.id)
  const result = await service.act(request)
  assert.equal(result.operation.status, 'blocked')
  assert.equal(recordings, 1)
  assert.deepEqual(readDeliveryOperation(store, operation.id), before)
})

test('overlapping refreshes share probes, keep history readable and age successful evidence from completion', async (t) => {
  const { root, store } = createProject(t)
  let clock = 0
  t.mock.method(Date, 'now', () => clock)
  const probesStarted = Promise.withResolvers()
  let resolveProbe
  const pending = new Promise((resolve) => {
    resolveProbe = resolve
  })
  const reads = []
  let versions = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    preflightTtlMs: 30,
    provider: {
      provider: 'gitlab',
      listVersions: () => {
        versions++
        return []
      },
      getReleaseStatus: () => ({ status: 'missing' }),
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: async (target) => {
      reads.push(target)
      if (reads.length === 3) probesStarted.resolve()
      await pending
      return { target, status: 'passed' }
    },
    readRecoveryEvidence: () => null,
  })
  const loads = Array.from({ length: 4 }, () => service.summary())
  await probesStarted.promise
  assert.equal(reads.length, 3)
  assert.equal(versions, 1)
  assert.equal(
    (await service.history({ target: 'customer-test-133' })).total,
    0
  )
  clock = 100
  resolveProbe()
  const results = await Promise.all(loads)
  assert(
    results.every(
      (result) => result === results[0] && result.status === 'success'
    )
  )
  clock = 101
  await service.summary()
  assert.equal(
    reads.length,
    3,
    'probe duration must not consume the evidence TTL'
  )
  assert.equal(
    versions,
    1,
    'successful summaries share the completion-based short TTL'
  )
  clock = 131
  await service.summary()
  assert.equal(versions, 2)
  assert.equal(reads.length, 6)
})

test('failed target refreshes retain isolated history, report safe diagnostics and never infer a pristine deployment', async (t) => {
  const { root, store } = createProject(t)
  const diagnostics = []
  let broken = true
  let targetReads = 0
  let initializationReads = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [{ gitSha: SHA, version: '2026.10.23-1' }],
      getReleaseStatus: () => ({ status: 'missing' }),
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: (target) => {
      if (target === 'customer-test-133') {
        targetReads++
        if (broken) {
          throw Object.assign(new Error('private-token-must-not-leak'), {
            preflightDiagnostic: {
              code: 'target_preflight_timeout',
              stage: 'retention',
              elapsedMs: 30000,
              exitCode: null,
              transport: 'local',
            },
          })
        }
      }
      return {
        target,
        status: 'passed',
        remote: { runtime: { serverSha: SHA, webSha: SHA } },
      }
    },
    runInitializationPreflight: () => {
      initializationReads++
      throw new Error('failed transport is not an empty target')
    },
    readRecoveryEvidence: () => null,
    classifyRelation: () => ({
      actionClass: 'current',
      actionReason: 'exact_sha_current',
    }),
    onDiagnostic: (event) => diagnostics.push(event),
  })
  const first = await service.summary({ requestId: 'safe-request-id' })
  assert.equal(first.status, 'partial')
  assert.equal(first.targets[1].preflight, null)
  assert.equal(first.targets[1].initializationPreflight, null)
  assert.equal(
    first.versions[0].actionsByTarget['customer-test-133'].actionClass,
    'blocked'
  )
  assert.match(first.issues[0].message, /只读预检超时/u)
  assert.equal(initializationReads, 0)
  assert.equal(
    (await service.history({ target: 'customer-test-133' })).integrity
      .unreadableOperations,
    0
  )
  assert.equal(diagnostics.length, 1)
  assert.equal(diagnostics[0].requestId, 'safe-request-id')
  assert.equal(diagnostics[0].stage, 'retention')
  assert.doesNotMatch(JSON.stringify({ first, diagnostics }), /private-token/u)
  broken = false
  const second = await service.summary()
  assert.equal(second.status, 'success')
  assert.equal(second.targets[1].preflight.status, 'passed')
  assert.equal(targetReads, 2, 'failed promises must be evicted immediately')
})

test('a write invalidates pending read evidence without letting an older completion repopulate it', async (t) => {
  const { root, store } = createProject(t)
  const { operation } = createOrReuseDeliveryOperation(store, {
    action: 'promote',
    target: 'demo-133',
    gitSha: SHA,
    version: '2026.10.23-1',
    idempotencyKey: IDEMPOTENCY_KEY,
  })
  transitionDeliveryOperation(store, operation.id, {
    status: 'running',
    message: 'started',
  })
  transitionDeliveryOperation(store, operation.id, {
    status: 'passed',
    message: 'finished',
  })
  const oldStarted = Promise.withResolvers()
  let finishOld
  const old = new Promise((resolve) => {
    finishOld = resolve
  })
  let generation = 0
  let reads = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    operationStore: store,
    provider: {
      provider: 'gitlab',
      listVersions: () => [],
      getReleaseStatus: () => ({ status: 'missing' }),
    },
    readRepositoryState: () => ({
      commit: SHA,
      dirty: false,
      fingerprint: 'd'.repeat(64),
    }),
    runPreflight: async (target) => {
      const captured = generation
      reads++
      if (reads === 3) oldStarted.resolve()
      if (!captured) await old
      return { status: 'passed', target, generation: captured }
    },
    readRecoveryEvidence: () => null,
    syncDeploymentRecord: () => {
      generation++
    },
  })
  const stale = service.summary()
  await oldStarted.promise
  await service.act({
    action: 'sync-gitlab-record',
    payload: { operationId: operation.id },
  })
  const current = await service.summary()
  assert.equal(current.targets[0].preflight.generation, 1)
  finishOld()
  await stale
  const reread = await service.summary()
  assert.equal(reread.targets[0].preflight.generation, 1)
  assert.equal(reads, 6)
})

test('preflight rejection never strands an operation in waiting, missing evidence prevents dispatch', async (t) => {
  const isolated = captureDevDeliveryProviderEnvironments({ PLUSH_GITLAB_TOKEN: 'write-only' })
  assert.equal(isolated.readEnvironment.PLUSH_GITLAB_TOKEN, undefined)
  for (const hasPackage of [false, true]) {
    const { root, store } = createProject(t)
    let attempted = 0
    const service = createDevDeliveryService({
      projectRoot: root,
      readDocuments: () => passedDocuments,
operationStore: store,
      now: () => '2026-07-29T01:00:00.000Z',
      provider: {
        ...releaseCI(),
        ...(!hasPackage ? { readCiEvidencePackage: async () => { throw new Error('expired') } } : {}),
        getReleaseStatus: () => ({ status: 'missing' }),
        listVersions: () => [],
        dispatchRelease() { attempted += 1; throw new Error('main changed before sending') },
      },
      readRepositoryState: async () => ({ commit: SHA, dirty: false, fingerprint: 'b'.repeat(64) }),
    })
    await assert.rejects(service.act({
      action: 'dispatch-release',
      payload: { gitSha: SHA, version: '2026.07.29-1', idempotencyKey: IDEMPOTENCY_KEY },
    }), hasPackage ? /main changed/u : /verified current CI/u)
    assert.equal(attempted, hasPackage ? 1 : 0)
    assert.equal(listDeliveryOperations(store)[0].status, 'failed')
  }
})

test('rejected requests require explicit retry, uncertain sends cannot inherit an older failure', async (t) => {
  const { root, store } = createProject(t)
  let attempts = 0
  const service = createDevDeliveryService({
    projectRoot: root,
    readDocuments: () => passedDocuments,
    operationStore: store,
    now: () => '2026-07-29T01:00:00.000Z',
    readRepositoryState: async () => ({ commit: SHA, dirty: false, fingerprint: 'b'.repeat(64) }),
    provider: {
      ...releaseCI(),
      getReleaseStatus: () => ({ status: 'failed', run: { id: 10 } }),
      listVersions: () => [],
      dispatchRelease(input, { onSending }) {
        onSending()
        attempts += 1
        if (attempts === 1) throw Object.assign(new Error('denied'), { code: 'gitlab_request_rejected' })
        throw new Error('response lost')
      },
    },
  })
  const request = {
    action: 'dispatch-release',
    payload: { gitSha: SHA, version: '2026.07.29-1', idempotencyKey: IDEMPOTENCY_KEY },
  }
  await assert.rejects(service.act(request), /denied/u)
  const parent = listDeliveryOperations(store)[0]
  assert.equal(parent.status, 'failed')
  await assert.rejects(service.act(request), { code: 'release_retry_required' })
  assert.equal(attempts, 1)
  await assert.rejects(service.act({
    action: 'retry-operation',
    payload: { operationId: parent.id, idempotencyKey: 'version-center:retry:fixed-0001' },
  }), /response lost/u)
  const next = listDeliveryOperations(store).find((item) => item.id !== parent.id)
  assert.equal((await service.readOperation(next.id)).status, 'waiting')
  assert.equal(attempts, 2)
})

test('文档核对独立于历史制品，派发前重读并拒绝待复核项', async (t) => {
  for (const published of [false, true]) {
    const { root, store } = createProject(t)
    let reads = 0
    const version = '2026.07.29-1'
    const service = createDevDeliveryService({
      projectRoot: root,
      operationStore: store,
      now: () => '2026-07-29T01:00:00.000Z',
      readRepositoryState: () => ({ commit: SHA, dirty: false, fingerprint: 'b'.repeat(64) }),
      readDocuments: () => ++reads === 1 ? passedDocuments : { ...passedDocuments, review: 2, ready: false },
      runPreflight: (target) => ({ target, status: 'passed' }),
      provider: {
        ...releaseCI(),
        listVersions: () => [],
        getReleaseStatus: () => published
          ? { status: 'published', release: { version, completeAssets: true, promotionEligible: true } }
          : { status: 'missing' },
        dispatchRelease: () => assert.fail('不得派发'),
      },
    })
    assert.equal((await service.summary()).documentSync.ready, true)
    const request = service.act({
      action: 'dispatch-release',
      payload: { gitSha: SHA, version, idempotencyKey: IDEMPOTENCY_KEY },
    })
    if (published) {
      assert.equal((await request).operation.status, 'passed')
      assert.equal(reads, 1)
    } else {
      await assert.rejects(request, { code: 'release_documents_not_ready', message: /文档待复核 2 篇/u })
      assert.equal(reads, 2)
      assert.equal(listDeliveryOperations(store)[0].status, 'failed')
    }
  }
})
