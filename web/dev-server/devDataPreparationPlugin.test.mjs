import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { assertRetiredEndpoints } from './evidenceRead.test-support.mjs'
import { createOrReuseDataPreparationOperation, hashDataPreparationPlan, readDataPreparationOperation, transitionDataPreparationOperation } from '../../scripts/qa/dev-data-preparation-operation-store.mjs'
import { validateDevDataPreparationSummary } from '../src/dev-workbench/config/devDataPreparation.mjs'
import { MANUAL_ACCEPTANCE_CORE_CONTRACT } from '../../scripts/qa/manual-acceptance-core-contract.mjs'
import { buildManualAcceptanceSemanticPlan, digestManualAcceptanceSemanticPlan } from '../../scripts/qa/manual-acceptance-dataset.mjs'
import { buildScenarioDemoPlan } from '../../scripts/qa/scenario-demo-data.mjs'
import { createDevDataPreparationMiddleware, createDevDataPreparationPlugin, createDevDataPreparationService, DEV_DATA_PREPARATION_PROFILES, DEV_DATA_PREPARATION_SUMMARY_API_PATH, unresolvedDataPreparationOutcomeBlocksExecution, validateAcceptanceReceipt } from './devDataPreparationPlugin.mjs'

const REPOSITORY = Object.freeze({
  commit: 'a'.repeat(40),
  dirty: false,
  fingerprint: 'b'.repeat(64),
})
const CORE_DSN =
  'postgres://dev_user:do-not-return@192.168.0.133:5432/plush_erp?sslmode=disable'
const FULL_DSN =
  'postgres://dev_user:do-not-return@192.168.0.133:5432/postgres?sslmode=disable'
const SCENARIO_TARGET_FINGERPRINT = createHash('sha256')
  .update('postgres://192.168.0.133:5432/plush_erp')
  .digest('hex')
const SCENARIO_SEMANTIC_DIGEST = digestManualAcceptanceSemanticPlan(
  buildManualAcceptanceSemanticPlan({ sourceScaleProfile: 'volume' })
)
const IDEMPOTENCY_KEY =
  'data-preparation:prepare:core-demo:local-development:123e4567-e89b-42d3-a456-426614174000'
const SCENARIO_IDEMPOTENCY_KEY =
  'data-preparation:prepare:scenario-demo:local-development:223e4567-e89b-42d3-a456-426614174000'
function createFixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dev-data-preparation-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return {
    root,
    store: path.join(root, 'operation-store'),
  }
}

function successfulRunner(calls) {
  return async (command, args, options) => {
    calls.push({ command, args: [...args], options })
    if (
      command === 'go' &&
      args.join(' ') === 'run ./cmd/dburl -conf ./configs/dev/config.yaml'
    ) {
      return { stdout: `${CORE_DSN}\n`, stderr: '' }
    }
    if (args[0]?.endsWith('scenario-demo-data.mjs') && !args.includes('--apply')) {
      return { stdout: JSON.stringify(buildScenarioDemoPlan({
        sourceFingerprint: '6'.repeat(64),
        repository: REPOSITORY,
        databaseTarget: {
          databaseName: 'plush_erp',
          host: '192.168.0.133',
          port: 5432,
          safeTarget: 'registered-development:plush_erp',
          targetFingerprint: SCENARIO_TARGET_FINGERPRINT,
        },
        migrationFingerprint: 'e'.repeat(64),
        migrationVersion: '20260916090000',
      })) }
    }
    throw new Error('unexpected command in data preparation test')
  }
}

test('data preparation plugin is a Vite serve-only plugin', () => {
  const plugin = createDevDataPreparationPlugin({
    service: {},
  })
  assert.equal(plugin.name, 'plush-dev-data-preparation')
  assert.equal(plugin.apply, 'serve')
  assert.equal(typeof plugin.configureServer, 'function')
})

test('scenario target is fixed to the registered 133 development database and rejects other 133 instances', async (t) => {
  const fixture = createFixture(t)
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: async () => ({
      stdout:
        'postgres://dev:credential@192.168.0.133:5435/plush_erp?sslmode=disable',
    }),
    readRepositoryState: async () => REPOSITORY,
    environment: {},
    now: () => new Date('2026-07-29T02:03:04.000Z'),
  })
  const summary = await service.summary()
  assert.equal(summary.target.scenarioDemo.status, 'blocked')
  assert.equal(JSON.stringify(summary).includes('credential@'), false)
})

test('summary fails local scenario closed when the migration preflight is not ready', async (t) => {
  const fixture = createFixture(t)
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: async (command) => {
      if (command === 'go') return { stdout: `${CORE_DSN}\n` }
      throw new Error('schema and migration are not aligned')
    },
    readRepositoryState: async () => REPOSITORY,
    environment: {},
    now: () => new Date('2026-07-29T02:03:04.000Z'),
  })

  const summary = await service.summary()
  assert.equal(summary.target.scenarioDemo.status, 'blocked')
  assert.equal(
    summary.issues.some(
      (issue) =>
        issue.code === 'scenario_demo_target_unavailable' &&
        issue.message.includes('迁移')
    ),
    true
  )
  assert.deepEqual(summary.currentOperations, [])
  assert.deepEqual(summary.historicalOperations, [])
  assert.deepEqual(summary.unresolvedOperations, [])
})

test('summary coalesces concurrent reads, caches route remounts, and supports an authoritative refresh', async (t) => {
  const fixture = createFixture(t)
  const calls = []
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: successfulRunner(calls),
    readRepositoryState: async () => REPOSITORY,
    environment: { LOCAL_ACCEPTANCE_DATABASE_BASE_URL: FULL_DSN },
    now: () => new Date('2026-07-29T02:03:04.000Z'),
    summaryTtlMs: 60_000,
  })

  const records = await service.summary({ recordsOnly: true })
  assert.equal(records.kind, 'plush.dev-data-preparation-records')
  assert.equal(records.target, null)
  assert.equal(calls.length, 0, '历史查询不调用目标预检或造数命令')
  assert.throws(() => validateDevDataPreparationSummary(records))
  assert.equal(validateDevDataPreparationSummary(records, { recordsOnly: true }), records)
  const [left, right] = await Promise.all([
    service.summary(),
    service.summary(),
  ])
  assert.strictEqual(left, right)
  const firstReadCallCount = calls.length
  await service.summary()
  assert.equal(calls.length, firstReadCallCount)
  await service.summary({ force: true })
  assert.ok(calls.length > firstReadCallCount)
})

test('summary keeps legacy scenario receipts on disk but omits them from the current public contract', async (t) => {
  const fixture = createFixture(t)
  const targetSummary = {
    safeTarget: 'local-development:plush_erp',
    targetFingerprint: SCENARIO_TARGET_FINGERPRINT,
    preflightFingerprint: 'd'.repeat(64),
    disposable: false,
    automaticCleanup: false,
    targetKey: 'local-development',
  }
  const runId = 'scenario_demo_legacy'
  const created = createOrReuseDataPreparationOperation(fixture.store, {
    idempotencyKey: SCENARIO_IDEMPOTENCY_KEY,
    profileKey: 'scenario-demo',
    repository: REPOSITORY,
    runId,
    targetSummary,
    planHash: hashDataPreparationPlan({
      profileKey: 'scenario-demo',
      repository: REPOSITORY,
      runId,
      targetSummary,
    }),
    operationId: '523e4567-e89b-42d3-a456-426614174000',
    now: '2026-07-29T02:03:04.000Z',
  })
  transitionDataPreparationOperation(fixture.store, created.operation.id, {
    status: 'launching',
    message: 'legacy execution launched',
    now: '2026-07-29T02:04:04.000Z',
  })
  transitionDataPreparationOperation(fixture.store, created.operation.id, {
    status: 'running',
    message: 'legacy execution running',
    now: '2026-07-29T02:05:04.000Z',
  })
  transitionDataPreparationOperation(fixture.store, created.operation.id, {
    status: 'passed',
    message: 'legacy execution passed',
    readback: {
      schemaVersion: 'plush.dev-data-preparation-readback/v1',
      profileKey: 'scenario-demo',
      targetKey: 'local-development',
      targetEnvironment: 'local-development',
      targetFingerprint: SCENARIO_TARGET_FINGERPRINT,
      databaseName: 'plush_erp',
      release: REPOSITORY.commit,
      migrationVersion: '20260916090000',
      customerConfigRevision: 'yoyoosun-local-test.runtime-v1',
      datasetKey: 'yoyoosun-manual-acceptance',
      dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
      runId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
      semanticDigest: SCENARIO_SEMANTIC_DIGEST,
      stageCount: 9,
      sourceDocumentCount: 16,
      processRuntimeCount: 20,
      factCount: 14,
      catalogReadyCount: 41,
      catalogTargetCount: 51,
      browserChecksPending: 10,
      manualAcceptanceCompleted: false,
      cleanupSupported: false,
      replayMode: 'exact-create-or-readback',
    },
    now: '2026-07-29T02:06:04.000Z',
  })
  const operationPath = path.join(
    fixture.store,
    'operations',
    `${created.operation.id}.json`
  )
  const persisted = JSON.parse(readFileSync(operationPath, 'utf8'))
  persisted.readback = {
    schemaVersion: 'plush.dev-data-preparation-readback/v1',
    profileKey: 'scenario-demo',
    targetFingerprint: SCENARIO_TARGET_FINGERPRINT,
    datasetKey: 'yoyoosun-manual-acceptance',
    dataVersion: '2026.07.16-v5',
    runId: '20260716-V5',
    sourceDocumentCount: 16,
    processRuntimeCount: 20,
    factCount: 14,
    catalogReadyCount: 40,
    catalogTargetCount: 50,
    browserChecksPending: 10,
    manualAcceptanceCompleted: false,
    cleanupSupported: false,
    replayMode: 'exact-create-or-readback',
  }
  writeFileSync(operationPath, `${JSON.stringify(persisted)}\n`, {
    mode: 0o600,
  })
  const originalReceipt = readFileSync(operationPath)

  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: successfulRunner([]),
    readRepositoryState: async () => REPOSITORY,
    environment: { LOCAL_ACCEPTANCE_DATABASE_BASE_URL: FULL_DSN },
    now: () => new Date('2026-07-29T02:07:04.000Z'),
  })
  const summary = await service.summary()
  assert.equal(
    summary.currentOperations.some(
      (operation) => operation.id === created.operation.id
    ),
    false
  )
  assert.equal(
    summary.historicalOperations.some(
      (operation) => operation.id === created.operation.id
    ),
    true
  )
  assert.equal(
    summary.issues.some(
      (issue) => issue.code === 'historical_operation_contract_preserved'
    ),
    true
  )
  assert.equal(
    readDataPreparationOperation(fixture.store, created.operation.id).status,
    'passed'
  )
  assert.deepEqual(readFileSync(operationPath), originalReceipt, 'summary preserves the complete historical receipt')
})

test('summary isolates an unregistered operation contract and rejects its execution', async (t) => {
  const fixture = createFixture(t)
  const targetSummary = {
    safeTarget: 'local-development:plush_erp',
    targetFingerprint: SCENARIO_TARGET_FINGERPRINT,
    preflightFingerprint: 'd'.repeat(64),
    disposable: false,
    automaticCleanup: false,
    targetKey: 'local-development',
  }
  const runId = 'scenario_demo_unregistered'
  const planHash = hashDataPreparationPlan({
    profileKey: 'scenario-demo',
    repository: REPOSITORY,
    runId,
    targetSummary,
  })
  const created = createOrReuseDataPreparationOperation(fixture.store, {
    idempotencyKey: SCENARIO_IDEMPOTENCY_KEY,
    profileKey: 'scenario-demo',
    repository: REPOSITORY,
    runId,
    targetSummary,
    planHash,
    operationId: '623e4567-e89b-42d3-a456-426614174000',
    now: '2026-07-29T02:03:04.000Z',
  })
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: successfulRunner([]),
    readRepositoryState: async () => REPOSITORY,
    environment: { LOCAL_ACCEPTANCE_DATABASE_BASE_URL: FULL_DSN },
    now: () => new Date('2026-07-29T02:07:04.000Z'),
  })

  const summary = await service.summary()
  assert.equal(
    summary.unresolvedOperations.some(
      (operation) => operation.id === created.operation.id
    ),
    true
  )
  assert.equal(summary.unresolvedOperations.find((operation) => operation.id === created.operation.id).targetKey, 'local-development')
  assert.equal(
    summary.currentOperations.some(
      (operation) => operation.id === created.operation.id
    ),
    false
  )
  assert.equal(service.act, undefined)
})

test('scenario target rejects other development database names', async (t) => {
  const fixture = createFixture(t)
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: async () => ({
      stdout:
        'postgres://dev:credential@192.168.0.133:5432/plush_erp__dev?sslmode=disable',
    }),
    readRepositoryState: async () => REPOSITORY,
    environment: {},
    now: () => new Date('2026-07-29T02:03:04.000Z'),
  })
  assert.equal((await service.summary()).target.scenarioDemo.status, 'blocked')
})

test('full acceptance receipt binds the latest chain contract and nine stage timings', async (t) => {
  const fixture = createFixture(t)
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: successfulRunner([]),
    readRepositoryState: async () => REPOSITORY,
    environment: { LOCAL_ACCEPTANCE_DATABASE_BASE_URL: FULL_DSN },
  })
  const { acceptancePlan } = await service.summary()
  const operation = {
    repository: REPOSITORY,
    runId: 'd260729020304_01020304',
    targetSummary: { targetFingerprint: 'e'.repeat(64) },
  }
  const stageTimings = acceptancePlan.dataStages.map(({ key }, index) => ({
    key,
    status: 'completed',
    startedAt: `2026-07-29T02:03:${String(index).padStart(2, '0')}.000Z`,
    completedAt: `2026-07-29T02:03:${String(index + 1).padStart(2, '0')}.000Z`,
    durationMs: 1000,
  }))
  const readback = validateAcceptanceReceipt(
    {
      schemaVersion: 'plush-local-acceptance-lifecycle/v1',
      commit: REPOSITORY.commit,
      runID: operation.runId,
      status: 'passed',
      cleanup: { complete: true, residualDatabases: [] },
      evidence: {
        dataset: {
          ok: true,
          dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
          chainDataDigest: acceptancePlan.chainDataDigest,
          chainVerificationDigest: acceptancePlan.chainVerificationDigest,
          startedAt: '2026-07-29T02:03:00.000Z',
          completedAt: '2026-07-29T02:04:00.000Z',
          durationMs: 60_000,
          stageTimings,
        },
      },
    },
    operation
  )
  assert.equal(readback.datasetDurationMs, 60_000)
  assert.equal(readback.stageTimings.length, 9)
  assert.equal(readback.catalogTargetCount, 51)
  assert.throws(
    () =>
      validateAcceptanceReceipt(
        {
          schemaVersion: 'plush-local-acceptance-lifecycle/v1',
          commit: REPOSITORY.commit,
          runID: operation.runId,
          status: 'passed',
          cleanup: { complete: true, residualDatabases: [] },
          evidence: {
            dataset: {
              ...readback,
              ok: true,
              dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
              chainDataDigest: '0'.repeat(64),
              chainVerificationDigest: acceptancePlan.chainVerificationDigest,
              startedAt: '2026-07-29T02:03:00.000Z',
              completedAt: '2026-07-29T02:04:00.000Z',
              durationMs: 60_000,
              stageTimings,
            },
          },
        },
        operation
      ),
    /timing evidence/u
  )
})

test('opening the reader does not rewrite an interrupted operation', (t) => {
  const fixture = createFixture(t)
  const targetSummary = {
    safeTarget: 'host=192.168.0.133 port=5432 database=plush_erp',
    targetFingerprint: 'c'.repeat(64),
    preflightFingerprint: 'd'.repeat(64),
    disposable: false,
    automaticCleanup: false,
  }
  const runId = '20260729z_01020304'
  const created = createOrReuseDataPreparationOperation(fixture.store, {
    idempotencyKey: IDEMPOTENCY_KEY,
    profileKey: 'scenario-demo',
    repository: REPOSITORY,
    runId,
    targetSummary,
    planHash: hashDataPreparationPlan({
      profileKey: 'scenario-demo',
      repository: REPOSITORY,
      runId,
      targetSummary,
    }),
    operationId: '123e4567-e89b-42d3-a456-426614174000',
    now: '2026-07-29T02:03:04.000Z',
  })
  transitionDataPreparationOperation(fixture.store, created.operation.id, {
    status: 'launching',
    message: 'fixed profile executor is launching',
    now: '2026-07-29T02:04:04.000Z',
  })
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: successfulRunner([]),
    readRepositoryState: async () => REPOSITORY,
    environment: {},
    now: () => new Date('2026-07-29T02:04:20.000Z'),
  })
  assert.equal(service.readOperation(created.operation.id).status, 'launching')
})

test('scenario-demo allows only a newer explicit same-target replay after an unknown outcome', () => {
  const targetSummary = {
    safeTarget: 'host=192.168.0.133 port=5432 database=plush_erp',
    targetFingerprint: 'c'.repeat(64),
    preflightFingerprint: 'd'.repeat(64),
    disposable: false,
    automaticCleanup: false,
  }
  const candidate = {
    id: '223e4567-e89b-42d3-a456-426614174000',
    profileKey: 'scenario-demo',
    status: 'ready',
    createdAt: '2026-07-29T02:06:04.000Z',
    targetSummary,
  }
  const unknown = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    profileKey: 'scenario-demo',
    status: 'not_proven',
    createdAt: '2026-07-29T02:03:04.000Z',
    updatedAt: '2026-07-29T02:05:04.000Z',
    targetSummary,
  }
  assert.equal(
    unresolvedDataPreparationOutcomeBlocksExecution(candidate, [unknown]),
    false
  )
  assert.equal(
    unresolvedDataPreparationOutcomeBlocksExecution(candidate, [
      {
        ...unknown,
        profileKey: 'core-demo',
      },
    ]),
    true
  )
  assert.equal(
    unresolvedDataPreparationOutcomeBlocksExecution(candidate, [
      {
        ...unknown,
        targetSummary: {
          ...targetSummary,
          targetKey: 'customer-trial-133',
          targetFingerprint: 'e'.repeat(64),
        },
      },
    ]),
    false
  )
  assert.equal(
    unresolvedDataPreparationOutcomeBlocksExecution(candidate, [
      {
        ...unknown,
        targetSummary: {
          ...targetSummary,
          targetFingerprint: 'e'.repeat(64),
        },
      },
    ]),
    true
  )
  assert.equal(
    unresolvedDataPreparationOutcomeBlocksExecution(candidate, [
      {
        ...unknown,
        status: 'running',
      },
    ]),
    true
  )
})

test('a later authoritative scenario readback releases the resolved unknown outcome for core demo', () => {
  const targetSummary = {
    targetKey: 'local-development',
    safeTarget: 'local-development:plush_erp',
    targetFingerprint: 'c'.repeat(64),
    preflightFingerprint: 'd'.repeat(64),
    disposable: false,
    automaticCleanup: false,
    releaseSha: REPOSITORY.commit,
    databaseName: 'plush_erp',
    migrationVersion: '20260916090000',
    customerConfigRevision: 'yoyoosun-local-test.runtime-v1',
    datasetVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
    datasetRunId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
    semanticDigest: SCENARIO_SEMANTIC_DIGEST,
    rollbackPoint: `forward-only:plush_erp:${MANUAL_ACCEPTANCE_CORE_CONTRACT.runId}`,
  }
  const coreCandidate = {
    id: '323e4567-e89b-42d3-a456-426614174000',
    profileKey: 'core-demo',
    status: 'ready',
    createdAt: '2026-07-29T02:07:04.000Z',
    targetSummary,
  }
  const unknown = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    profileKey: 'scenario-demo',
    status: 'not_proven',
    createdAt: '2026-07-29T02:03:04.000Z',
    updatedAt: '2026-07-29T02:05:04.000Z',
    targetSummary,
  }
  const authoritativeReadback = {
    id: '223e4567-e89b-42d3-a456-426614174000',
    profileKey: 'scenario-demo',
    status: 'passed',
    createdAt: '2026-07-29T02:05:30.000Z',
    updatedAt: '2026-07-29T02:06:04.000Z',
    targetSummary,
    repository: REPOSITORY,
    readback: {
      schemaVersion: 'plush.dev-data-preparation-readback/v1',
      profileKey: 'scenario-demo',
      targetKey: 'local-development',
      targetEnvironment: 'local-development',
      targetFingerprint: targetSummary.targetFingerprint,
      databaseName: 'plush_erp',
      release: REPOSITORY.commit,
      migrationVersion: '20260916090000',
      customerConfigRevision: 'yoyoosun-local-test.runtime-v1',
      datasetKey: 'yoyoosun-manual-acceptance',
      dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
      runId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
      semanticDigest: SCENARIO_SEMANTIC_DIGEST,
      stageCount: 9,
      sourceDocumentCount: 135,
      processRuntimeCount: 5,
      factCount: 500,
      catalogReadyCount: 41,
      catalogTargetCount: 51,
      browserChecksPending: 10,
      manualAcceptanceCompleted: false,
      cleanupSupported: false,
      replayMode: 'exact-create-or-readback',
    },
  }

  assert.equal(
    unresolvedDataPreparationOutcomeBlocksExecution(coreCandidate, [
      unknown,
      authoritativeReadback,
    ]),
    false
  )
  for (const drift of [
    { readback: { ...authoritativeReadback.readback, dataVersion: 'older' } },
    { readback: { ...authoritativeReadback.readback, runId: 'older' } },
    {
      targetSummary: {
        ...targetSummary,
        targetFingerprint: 'e'.repeat(64),
      },
    },
    { updatedAt: '2026-07-29T02:04:04.000Z' },
  ]) {
    assert.equal(
      unresolvedDataPreparationOutcomeBlocksExecution(coreCandidate, [
        unknown,
        { ...authoritativeReadback, ...drift },
      ]),
      true
    )
  }
})

test('only a provably different legacy database stops blocking current local preparation', () => {
  const activeTarget = {
    targetKey: 'local-development',
    targetFingerprint: SCENARIO_TARGET_FINGERPRINT,
  }
  const operation = {
    id: 'new-plan',
    profileKey: 'scenario-demo',
    targetSummary: activeTarget,
    createdAt: '2026-07-30T00:00:00.000Z',
  }
  const legacy = {
    id: 'old-record',
    profileKey: 'scenario-demo',
    status: 'not_proven',
    updatedAt: '2026-07-29T00:00:00.000Z',
    targetSummary: {
      safeTarget: 'host=192.168.0.200 port=5432 database=plush_erp',
      targetFingerprint: createHash('sha256').update('postgres://192.168.0.200:5432/plush_erp').digest('hex'),
      disposable: false,
      automaticCleanup: false,
    },
  }
  assert.equal(unresolvedDataPreparationOutcomeBlocksExecution(operation, [legacy]), false)
  for (const predecessor of [
    { ...legacy, status: 'running' },
    { ...legacy, profileKey: 'core-demo' },
    { ...legacy, targetSummary: { ...legacy.targetSummary, targetKey: 'local-development' } },
    { ...legacy, targetSummary: { ...legacy.targetSummary, targetFingerprint: 'f'.repeat(64) } },
    { ...legacy, targetSummary: { ...legacy.targetSummary, safeTarget: 'unknown' } },
  ]) {
    assert.equal(unresolvedDataPreparationOutcomeBlocksExecution(operation, [predecessor]), true)
  }
})

test('ready-plan projection uses the execution guard and never rewrites unresolved evidence', async (t) => {
  for (const targetKey of ['local-development', null]) {
    const fixture = createFixture(t)
    const targetSummary = {
      safeTarget: 'local-development:plush_erp',
      targetFingerprint: 'c'.repeat(64),
      preflightFingerprint: 'd'.repeat(64),
      disposable: false,
      automaticCleanup: false,
      ...(targetKey ? { targetKey } : {}),
    }
    const input = { profileKey: 'core-demo', repository: REPOSITORY, runId: 'unregistered', targetSummary }
    const { operation } = createOrReuseDataPreparationOperation(fixture.store, {
      ...input,
      planHash: hashDataPreparationPlan(input),
      idempotencyKey: IDEMPOTENCY_KEY,
      operationId: '623e4567-e89b-42d3-a456-426614174000',
      now: '2026-07-29T02:00:00.000Z',
    })
    transitionDataPreparationOperation(fixture.store, operation.id, { status: 'launching', message: 'started', now: '2026-07-29T02:01:00.000Z' })
    transitionDataPreparationOperation(fixture.store, operation.id, { status: 'not_proven', message: 'outcome unknown', now: '2026-07-29T02:02:00.000Z' })
    const recordPath = path.join(fixture.store, 'operations', `${operation.id}.json`)
    const original = readFileSync(recordPath)
    const service = createDevDataPreparationService({
      projectRoot: fixture.root,
      operationStore: fixture.store,
      commandRunner: successfulRunner([]),
      readRepositoryState: async () => REPOSITORY,
      environment: {},
      now: () => new Date('2026-07-29T02:07:04.000Z'),
    })
    const plan = {
      profileKey: 'scenario-demo',
      repository: REPOSITORY,
      runId: 'd260729020704_01020304',
      targetSummary: {
        ...targetSummary,
        targetKey: 'local-development',
        targetFingerprint: SCENARIO_TARGET_FINGERPRINT,
        databaseName: 'plush_erp',
        releaseSha: REPOSITORY.commit,
        migrationVersion: '20260916090000',
        customerConfigRevision: 'yoyoosun-local-test.runtime-v1',
        datasetVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
        datasetRunId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
        semanticDigest: SCENARIO_SEMANTIC_DIGEST,
        rollbackPoint: 'manual',
      },
    }
    const created = createOrReuseDataPreparationOperation(fixture.store, {
      ...plan,
      planHash: hashDataPreparationPlan(plan),
      idempotencyKey: SCENARIO_IDEMPOTENCY_KEY,
      operationId: '723e4567-e89b-42d3-a456-426614174000',
      now: '2026-07-29T02:07:04.000Z',
    })
    const prepared = { operation: service.readOperation(created.operation.id) }
    assert.equal(prepared.operation.status, 'ready')
    const blocker = prepared.operation.issues.find(({ code }) => code === 'unresolved_operation_outcome')
    assert.equal(blocker?.severity, 'blocked')
    assert.match(blocker.message, new RegExp(operation.id))
    assert.deepEqual(service.readOperation(prepared.operation.id).issues, prepared.operation.issues)
    const summary = await service.summary({ force: true })
    validateDevDataPreparationSummary(summary)
    assert.equal(summary.unresolvedOperations.find(({ id }) => id === operation.id).targetKey, targetKey)
    assert.deepEqual(readFileSync(recordPath), original, 'reads preserve the original receipt byte for byte')
    const persisted = readDataPreparationOperation(fixture.store, prepared.operation.id)
    assert(!persisted.issues.some(({ code }) => code === 'unresolved_operation_outcome'), 'blocking is a live projection, not an edit to the frozen plan')
  }
})

test('repository identity requires an exact 40-character commit', async (t) => {
  const fixture = createFixture(t)
  const service = createDevDataPreparationService({
    projectRoot: fixture.root,
    operationStore: fixture.store,
    commandRunner: successfulRunner([]),
    readRepositoryState: async () => ({
      ...REPOSITORY,
      commit: 'a'.repeat(64),
    }),
    environment: {},
  })
  const summary = await service.summary()
  assert.equal(summary.repository, null)
})

async function invokeMiddleware(
  middleware,
  {
    url,
    method = 'GET',
    headers = {},
    remoteAddress = '127.0.0.1',
    body = '',
  } = {}
) {
  const request = Readable.from(body ? [body] : [])
  request.url = url
  request.method = method
  request.headers = headers
  request.socket = { remoteAddress }
  const response = new EventEmitter()
  response.headers = {}
  response.setHeader = (name, value) => {
    response.headers[String(name).toLowerCase()] = value
  }
  const result = new Promise((resolve) => {
    response.end = (payload = '') => {
      resolve({
        statusCode: response.statusCode,
        headers: response.headers,
        body: String(payload),
      })
    }
  })
  let nextCalled = false
  await middleware(request, response, () => {
    nextCalled = true
    response.statusCode = 599
    response.end('')
  })
  return { ...(await result), nextCalled }
}

test('history and authoritative refresh use separate read contracts', async () => {
  const calls = []
  const middleware = createDevDataPreparationMiddleware({
    service: {
      summary(options) {
        calls.push(options)
        return { status: 'success' }
      },
    },
  })
  const read = (url) => invokeMiddleware(middleware, { url, headers: { host: 'localhost:5175' } })
  for (const query of ['scope=records', 'refresh=authoritative', 'scope=records&scope=records']) {
    const result = await read(`${DEV_DATA_PREPARATION_SUMMARY_API_PATH}?${query}`)
    assert.equal(result.statusCode, query.includes('&') ? 400 : 200)
  }
  assert.deepEqual(calls, [{ recordsOnly: true }, { force: true }])
})

test('profile metadata states retention, cleanup, and browser-safe requirements without claiming customer UAT', () => {
  assert.deepEqual(
    DEV_DATA_PREPARATION_PROFILES.map(
      ({ key, dataRetention, cleanupMode, exactCleanCommitRequired }) => ({
        key,
        dataRetention,
        cleanupMode,
        exactCleanCommitRequired,
      })
    ),
    [
      {
        key: 'full-acceptance',
        dataRetention: 'ephemeral',
        cleanupMode: 'automatic',
        exactCleanCommitRequired: true,
      },
      {
        key: 'scenario-demo',
        dataRetention: 'long-lived',
        cleanupMode: 'forward-only',
        exactCleanCommitRequired: false,
      },
    ]
  )
  const scenario = DEV_DATA_PREPARATION_PROFILES.find(
    ({ key }) => key === 'scenario-demo'
  )
  assert.deepEqual(scenario.requiredEnvironment, [
    '登记本地开发库与本机 8300 后端',
    '登记 demo 演练库、固定隧道与带外证明',
  ])
  assert.equal(
    scenario.requiredEnvironment.some((value) =>
      /password|secret|token|authorization|cookie|dsn/iu.test(value)
    ),
    false
  )
})

test('retired endpoints deny even same-origin requests without reading a body', async () => {
  await assertRetiredEndpoints(createDevDataPreparationMiddleware, [
    '/__dev/api/data-preparation/session',
    '/__dev/api/data-preparation/actions',
  ])
})
