import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import path from 'node:path'

import { databaseNameForRun, normalizeDatabaseRunID } from '../../scripts/qa/database-target.mjs'
import { LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT, LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA } from '../../scripts/qa/lib/local-acceptance-receipt.mjs'

const MAX_RECEIPT_BYTES = 256 * 1024

function validRunId(runId) {
  try {
    return normalizeDatabaseRunID(runId) === runId
  } catch {
    return false
  }
}

async function receiptDirectory(projectRoot, runId) {
  let directory = path.resolve(projectRoot)
  const parts = LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT.split('/')
  if (runId) parts.push(runId)
  for (const part of parts) {
    directory = path.join(directory, part)
    if (!(await lstat(directory)).isDirectory()) {
      throw new Error('acceptance receipt directory is invalid')
    }
  }
  return directory
}

export async function readLocalAcceptanceReceipt(projectRoot, runId) {
  if (!validRunId(runId)) throw new Error('acceptance run id is invalid')
  const directory = await receiptDirectory(projectRoot, runId)
  const file = path.join(directory, 'receipt.json')
  const before = await lstat(file)
  if (!before.isFile() || before.size > MAX_RECEIPT_BYTES) {
    throw new Error('acceptance receipt file is invalid')
  }
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const opened = await handle.stat()
    if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev || opened.size !== before.size) {
      throw new Error('acceptance receipt file changed')
    }
    const bytes = Buffer.alloc(opened.size + 1)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, null)
      if (!bytesRead) break
      offset += bytesRead
    }
    const after = await handle.stat()
    if (offset !== opened.size || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs) {
      throw new Error('acceptance receipt file changed')
    }
    return JSON.parse(bytes.toString('utf8', 0, offset))
  } finally {
    await handle.close()
  }
}

export function validReceiptTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
}

function receiptScope(receipt) {
  if (receipt.scope === 'full' || receipt.scope === 'task-information') return receipt.scope
  // The original lifecycle v1 contract recorded the full-run boundary before adding scope.
  if (!Object.hasOwn(receipt, 'scope') && receipt.boundary?.exceptionBrowserBusinessWrites === true &&
    receipt.boundary?.sourceDatabaseClonedOnlyAfterBackendStop === true) return 'full'
  throw new Error('acceptance receipt scope is invalid')
}

function recordedCounts(stage, evidence, keys, flag = 'passed') {
  if (stage?.status !== 'passed' || stage[flag] !== true || evidence?.[flag] !== true) return null
  if (keys.some((key) => !Number.isSafeInteger(evidence[key]) || evidence[key] < 1 || stage[key] !== evidence[key])) return null
  return Object.fromEntries(keys.map((key) => [key, evidence[key]]))
}

function projectReceipt(receipt, runId) {
  if (receipt?.schemaVersion !== LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA ||
    receipt.runID !== runId || typeof receipt.commit !== 'string' || !/^[0-9a-f]{40}$/u.test(receipt.commit) ||
    !['passed', 'failed'].includes(receipt.status) || typeof receipt.failure !== 'string' ||
    !validReceiptTimestamp(receipt.generatedAt) || !validReceiptTimestamp(receipt.completedAt) ||
    receipt.completedAt < receipt.generatedAt || !Array.isArray(receipt.stages)) {
    throw new Error('acceptance receipt identity is invalid')
  }

  const scope = receiptScope(receipt)
  const full = scope === 'full'
  const acceptanceDatabase = databaseNameForRun('acceptance', runId)
  const browserActionsDatabase = full ? databaseNameForRun('browser-actions', runId) : null
  const databases = [acceptanceDatabase, browserActionsDatabase].filter(Boolean)
  const residual = receipt.cleanup?.residualDatabases
  if (receipt.databases?.acceptance !== acceptanceDatabase || receipt.databases?.browserActions !== browserActionsDatabase ||
    typeof receipt.cleanup?.complete !== 'boolean' || !Array.isArray(residual) ||
    residual.some((value) => !databases.includes(value)) || new Set(residual).size !== residual.length) {
    throw new Error('acceptance receipt database identity is invalid')
  }

  const stages = new Map()
  for (const stage of receipt.stages) {
    if (typeof stage?.stage !== 'string' || !['passed', 'failed'].includes(stage.status) || stages.has(stage.stage)) {
      throw new Error('acceptance receipt stages are invalid')
    }
    stages.set(stage.stage, stage)
  }
  const passed = (key) => stages.get(key)?.status === 'passed'
  const failed = receipt.stages.some((stage) => stage.status === 'failed')
  const preflight = stages.get('preflight')
  const sourceVerified = passed('preflight') && preflight.sourceClean === true && preflight.commitVerified === true
  const target = typeof preflight?.target === 'string' ? /^((?:192\.168\.)[\d.]+):5432$/u.exec(preflight.target) : null
  const environment = passed('preflight') && target && isIPv4(target[1]) && passed('acceptance-create')
    ? 'isolated-development-postgres' : null
  const cleanupFailed = receipt.stages.some((stage) => stage.stage.startsWith('cleanup-') && stage.status === 'failed')
  const cleanup = !receipt.cleanup.complete || residual.length || cleanupFailed ? 'incomplete'
    : databases.every((name) => passed(`cleanup-readback-${name}`)) && receipt.boundary?.databasesDroppedAfterEvidence === true
      ? 'complete' : 'not_proven'

  const evidence = receipt.evidence
  const datasetCounts = recordedCounts(stages.get('manual-dataset-apply'), evidence?.dataset, ['completedStages'], 'ok')
  const version = evidence?.dataset?.dataVersion
  const dataset = datasetCounts && {
    ...datasetCounts,
    dataVersion: typeof version === 'string' && /^20\d{2}\.\d{2}\.\d{2}-v[1-9]\d{0,3}$/u.test(version) ? version : null,
  }
  const browser = full ? recordedCounts(stages.get('manual-browser-readonly'), evidence?.manualBrowser, ['pages', 'formalAccounts', 'mobileAccounts']) : null
  const writes = full ? recordedCounts(stages.get('exception-browser-real-write'), evidence?.exceptionBrowser, ['flows']) : null
  const taskInformation = full ? null : recordedCounts(stages.get('manual-browser-task-information'), evidence?.manualBrowser, ['accounts', 'taskInformationChecks', 'shipments'])

  const boundary = receipt.boundary
  const verifiedScope = full
    ? browser && writes && passed('browser-actions-clone') && passed('backend-verify-browser-actions') &&
      !stages.has('manual-browser-task-information') && boundary?.sourceDatabaseClonedOnlyAfterBackendStop === true
    : taskInformation && receipt.sourceScaleProfile === 'volume' && evidence?.manualBrowser?.scope === 'task-information' &&
      !evidence.exceptionBrowser && !stages.has('exception-browser-real-write') && !stages.has('manual-browser-readonly')
  const verifiedPass = !failed && !receipt.failure && sourceVerified && environment && cleanup === 'complete' &&
    dataset && verifiedScope && passed('acceptance-migrate') && passed('backend-verify-acceptance') && passed('web-verify') &&
    passed('cleanup-stop-web') && databases.every((name) => passed(`cleanup-drop-${name}`)) &&
    boundary?.simulatedDataOnly === true && boundary.realLocalBackend === true && boundary.realBrowser === true &&
    boundary.manualBrowserBusinessWrites === false && boundary.exceptionBrowserBusinessWrites === full
  const validResult = receipt.status === 'passed' ? verifiedPass : failed && Boolean(receipt.failure)

  return {
    runId, commit: receipt.commit, scope, sourceVerified, environment, cleanup, dataset, browser, writes, taskInformation,
    status: validResult ? receipt.status : 'not_proven',
    startedAt: receipt.generatedAt,
    completedAt: receipt.completedAt,
    residualDatabaseCount: residual.length,
  }
}

function receiptKey(runId, commit) {
  return `${runId}:${commit}`
}

function currentStatus(repository, evidence, operations, unreadableCount) {
  if (!repository) return 'repository_unavailable'
  if (repository.dirty) return 'workspace_dirty'
  const matching = evidence.filter((receipt) => receipt.scope === 'full' && receipt.commit === repository.commit)
  const attempts = matching.map((receipt) => {
    const operation = operations.get(receiptKey(receipt.runId, receipt.commit))
    const conflicting = receipt.status === 'passed' && ['failed', 'not_proven', 'blocked'].includes(operation?.status)
    return { at: receipt.completedAt, status: receipt.sourceVerified && !conflicting ? receipt.status : 'not_proven' }
  })
  const receivedRunIds = new Set(matching.map(({ runId }) => runId))
  for (const operation of operations.values()) {
    if (operation.repository.commit !== repository.commit || operation.repository.dirty ||
      receivedRunIds.has(operation.runId) || operation.status === 'ready') continue
    const status = ['launching', 'running'].includes(operation.status) ? 'running'
      : operation.status === 'failed' ? 'failed' : 'not_proven'
    attempts.push({ at: operation.updatedAt, status })
  }
  return attempts.sort((left, right) => right.at.localeCompare(left.at))[0]?.status ?? (unreadableCount ? 'not_proven' : 'missing')
}

export async function readFullAcceptanceReceipts(projectRoot, repository, visibleOperations = []) {
  const receipts = []
  let unreadableCount = 0
  let candidates = []
  try {
    const directory = await receiptDirectory(projectRoot)
    candidates = (await readdir(directory)).filter(validRunId)
  } catch (error) {
    if (error.code !== 'ENOENT') unreadableCount += 1
  }
  const operations = new Map()
  for (const operation of visibleOperations) {
    if (operation.profileKey !== 'full-acceptance') continue
    const key = receiptKey(operation.runId, operation.repository.commit)
    if (!operations.has(key)) operations.set(key, operation)
  }
  for (const runId of candidates) {
    try {
      const receipt = projectReceipt(await readLocalAcceptanceReceipt(projectRoot, runId), runId)
      const operation = receipt.scope === 'full' ? operations.get(receiptKey(runId, receipt.commit)) : null
      receipts.push({ ...receipt, operationId: operation?.id ?? null })
    } catch (error) {
      if (error.code !== 'ENOENT') unreadableCount += 1
    }
  }
  receipts.sort((left, right) => right.completedAt.localeCompare(left.completedAt) || left.runId.localeCompare(right.runId))
  return { receipts, unreadableCount, currentStatus: currentStatus(repository, receipts, operations, unreadableCount) }
}
