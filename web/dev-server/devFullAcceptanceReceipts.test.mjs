import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT } from '../../scripts/qa/lib/local-acceptance-receipt.mjs'
import { runLocalAcceptanceLifecycle } from '../../scripts/qa/local-acceptance-lifecycle.mjs'
import { readFullAcceptanceReceipts } from './devFullAcceptanceReceipts.mjs'

const COMMIT = 'a'.repeat(40)
const REPOSITORY = { commit: COMMIT, dirty: false }
const OTHER_COMMIT = 'b'.repeat(40)
const RUN_ID = '20260821_a1234567'
const START = '2026-08-21T03:03:00.584Z'
const END = '2026-08-21T03:17:56.380Z'
const INTERNAL_REPORT = '/private/receipt-test/internal.json'

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'full-acceptance-receipts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const directory = (runId) => path.join(root, LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT, runId)
  async function write(runId, value) {
    await mkdir(directory(runId), { recursive: true })
    await writeFile(path.join(directory(runId), 'receipt.json'), typeof value === 'string' ? value : JSON.stringify(value))
  }
  return { root, write, directory }
}

async function runnerReceipt({ runId = RUN_ID, taskInformation = false, failed = false } = {}) {
  const databases = new Set()
  const noop = () => undefined
  const runtime = {
    preflight: () => ({ sourceClean: true, commitVerified: true, target: '192.168.0.106:5432' }),
    databaseExists: (name) => databases.has(name),
    createDatabase: (name) => databases.add(name),
    cloneDatabase: (_, name) => databases.add(name),
    dropDatabase: (name) => databases.delete(name),
    migrateDatabase: noop,
    startBackend: noop,
    stopBackend: noop,
    verifyBackend: noop,
    bootstrapFormalAccounts: noop,
    activateCustomerConfig: noop,
    seedCoreReferences: noop,
    applyManualDataset: () => {
      if (failed) throw new Error(`private execution error ${INTERNAL_REPORT}`)
      return { ok: true, completedStages: 9, report: INTERNAL_REPORT, dataVersion: '2026.08.15-v6' }
    },
    startWeb: noop,
    stopWeb: noop,
    verifyWeb: noop,
    runManualBrowser: () => taskInformation ? {
      scope: 'task-information', passed: true, accounts: 11, taskInformationChecks: 22, shipments: 1, report: INTERNAL_REPORT,
    } : {
      passed: true, formalAccounts: 10, mobileAccounts: 9, pages: 51, report: INTERNAL_REPORT,
    },
    runExceptionBrowser: () => ({ passed: true, flows: 3, report: INTERNAL_REPORT }),
    verifyBackendLogHygiene: () => ({ passed: true }),
  }
  return {
    ...(await runLocalAcceptanceLifecycle({
      commit: COMMIT, runID: runId, runtime, generatedAt: new Date(START),
      taskInformationOnly: taskInformation, sourceScaleProfile: taskInformation ? 'volume' : 'acceptance',
    })),
    completedAt: END,
  }
}

test('historical lifecycle receipts expose their own totals and a safe environment only', async (t) => {
  const { root, write } = await fixture(t)
  const { scope: _scope, sourceScaleProfile: _profile, ...legacy } = await runnerReceipt()
  await write(RUN_ID, { ...legacy, arbitrary: 'postgres://user:password@private-dev/acceptance' })
  const report = await readFullAcceptanceReceipts(root, { commit: OTHER_COMMIT, dirty: false })
  assert.deepEqual(report, {
    currentStatus: 'missing', unreadableCount: 0,
    receipts: [{
      runId: RUN_ID, commit: COMMIT, scope: 'full', sourceVerified: true,
      environment: 'isolated-development-postgres', cleanup: 'complete',
      dataset: { completedStages: 9, dataVersion: '2026.08.15-v6' },
      browser: { pages: 51, formalAccounts: 10, mobileAccounts: 9 },
      writes: { flows: 3 }, taskInformation: null,
      status: 'passed', startedAt: START, completedAt: END, residualDatabaseCount: 0, operationId: null,
    }],
  })
  assert.equal((await readFullAcceptanceReceipts(root, REPOSITORY)).currentStatus, 'passed')
  assert.equal((await readFullAcceptanceReceipts(root, { ...REPOSITORY, dirty: true })).currentStatus, 'workspace_dirty')
  assert.equal((await readFullAcceptanceReceipts(root, null)).currentStatus, 'repository_unavailable')
})

test('a passing task-information run remains scoped even on the exact clean commit', async (t) => {
  const { root, write } = await fixture(t)
  await write(RUN_ID, await runnerReceipt({ taskInformation: true }))
  const report = await readFullAcceptanceReceipts(root, REPOSITORY)
  assert.equal(report.currentStatus, 'missing')
  assert.equal(report.receipts[0].scope, 'task-information')
  assert.equal(report.receipts[0].status, 'passed')
  assert.equal(report.receipts[0].writes, null)
  assert.deepEqual(report.receipts[0].taskInformation, { accounts: 11, taskInformationChecks: 22, shipments: 1 })
})

test('declared passing and actual failure cannot produce current success', async (t) => {
  const { root, write } = await fixture(t)
  const complete = await runnerReceipt()
  await write(RUN_ID, { ...complete, evidence: { ...complete.evidence, manualBrowser: { ...complete.evidence.manualBrowser, passed: false } } })
  const inconsistent = await readFullAcceptanceReceipts(root, REPOSITORY)
  assert.equal(inconsistent.currentStatus, 'not_proven')
  assert.equal(inconsistent.receipts[0].status, 'not_proven')
  assert.equal(inconsistent.receipts[0].browser, null)

  await write(RUN_ID, await runnerReceipt({ failed: true }))
  const failed = await readFullAcceptanceReceipts(root, REPOSITORY)
  assert.equal(failed.currentStatus, 'failed')
  assert.equal(failed.receipts[0].status, 'failed')
  assert.equal(failed.receipts[0].cleanup, 'complete')
  assert.equal(failed.receipts[0].dataset, null)
  assert.doesNotMatch(JSON.stringify(failed), /private execution error|internal\.json/u)
})

test('bad files and symlinks preserve other receipts, and unfinished directories carry no result', async (t) => {
  const { root, write, directory } = await fixture(t)
  const complete = await runnerReceipt()
  await write(RUN_ID, complete)
  await write('malformed_run', '{')
  await write('wrong_identity', complete)
  await write('oversized_run', ' '.repeat(256 * 1024 + 1))
  await mkdir(directory('unfinished_run'))
  await mkdir(directory('linked_file'))
  await symlink(path.join(directory(RUN_ID), 'receipt.json'), path.join(directory('linked_file'), 'receipt.json'))
  await symlink(directory(RUN_ID), directory('linked_directory'))
  const report = await readFullAcceptanceReceipts(root, { commit: OTHER_COMMIT, dirty: false })
  assert.equal(report.currentStatus, 'not_proven')
  assert.equal(report.unreadableCount, 5)
  assert.deepEqual(report.receipts.map(({ runId }) => runId), [RUN_ID])
})

test('workbench operations and lifecycle receipts join by run id and exact commit', async (t) => {
  const { root, write } = await fixture(t)
  const operation = {
    id: '44444444-4444-4444-8444-444444444444', profileKey: 'full-acceptance',
    runId: RUN_ID, repository: REPOSITORY, status: 'running', updatedAt: START,
  }
  assert.equal((await readFullAcceptanceReceipts(root, REPOSITORY, [operation])).currentStatus, 'running')
  await write(RUN_ID, await runnerReceipt())
  const releaseMismatch = await readFullAcceptanceReceipts(root, REPOSITORY, [
    { ...operation, repository: { commit: OTHER_COMMIT, dirty: false } },
  ])
  assert.equal(releaseMismatch.receipts[0].operationId, null)
  const joined = await readFullAcceptanceReceipts(root, REPOSITORY, [{ ...operation, status: 'passed' }])
  assert.equal(joined.receipts.length, 1)
  assert.equal(joined.receipts[0].operationId, operation.id)
  assert.equal(joined.currentStatus, 'passed')
  const conflict = await readFullAcceptanceReceipts(root, REPOSITORY, [{ ...operation, status: 'failed' }])
  assert.equal(conflict.currentStatus, 'not_proven')
})
