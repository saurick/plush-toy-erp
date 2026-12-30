import { existsSync, lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { readBrowserEnvironment } from './devBrowserEnvironment.mjs'
import { readIntegrationRunEvidence } from './devIntegrationEvidence.mjs'
import { INTEGRATION_EVIDENCE_API } from '../src/dev-workbench/config/devIntegration.mjs'
import { readDevRPCContractReview } from './devRPCContractReview.mjs'
import { RPC_CONTRACT_REVIEW_API } from '../src/dev-workbench/config/devRPCContractReview.mjs'

import { DEV_QUALITY_GATE_ACTIVE_STATUSES, DEV_QUALITY_GATE_PROFILES, listDevQualityGateOperations, readDevQualityGateOperation, resolveDevQualityGateOperationStore } from '../../scripts/qa/dev-quality-gate-operation-store.mjs'
import { readDevQaExecutionLock } from '../../scripts/qa/dev-qa-execution-lock.mjs'
import { validateDevWorkbenchReceipt } from '../../scripts/qa/dev-workbench-receipt.mjs'
import { readRepositoryIdentity } from '../../scripts/qa/lib/repository-identity.mjs'
import { EVIDENCE_WRITE_DENIED, isDevWorkbenchRequest, sendQaJson as sendJson } from './devServerSecurity.mjs'

export const DEV_QUALITY_GATE_API_PATH = '/__dev/api/qa/quality-gates'
export const DEV_QUALITY_GATE_SESSION_API_PATH = `${DEV_QUALITY_GATE_API_PATH}/session`
export const DEV_QUALITY_GATE_ACTION_API_PATH = `${DEV_QUALITY_GATE_API_PATH}/actions`
export const DEV_QUALITY_GATE_GOVERNANCE_API_PATH = `${DEV_QUALITY_GATE_API_PATH}/governance`
export const DEV_QUALITY_GATE_GAPS_API_PATH = `${DEV_QUALITY_GATE_API_PATH}/gaps`
export const DEV_QUALITY_GATE_OPERATION_API_PREFIX = `${DEV_QUALITY_GATE_API_PATH}/operations`
export const DEV_QUALITY_GATE_PUBLIC_OPERATION_KIND =
  'plush.dev-quality-gate-operation-public'
export const QUALITY_GATE_TIMEOUT_MS = Object.freeze({
  full: 90 * 60 * 1000,
  strict: 180 * 60 * 1000,
})

const QA_RUNTIME_ROOT = path.resolve(import.meta.dirname, '..', '..')
const QA_RUNTIME_MODULE_URLS = Object.freeze({
  affected: pathToFileURL(
    path.join(QA_RUNTIME_ROOT, 'scripts', 'qa', 'affected.mjs')
  ).href,
  databaseTarget: pathToFileURL(
    path.join(QA_RUNTIME_ROOT, 'scripts', 'qa', 'database-target.mjs')
  ).href,
  qualityCatalog: pathToFileURL(
    path.join(QA_RUNTIME_ROOT, 'scripts', 'qa', 'quality-gate-catalog.mjs')
  ).href,
  managedDatabase: pathToFileURL(
    path.join(
      QA_RUNTIME_ROOT,
      'scripts',
      'qa',
      'run-gate-with-managed-database.mjs'
    )
  ).href,
  receiptGate: pathToFileURL(
    path.join(QA_RUNTIME_ROOT, 'scripts', 'qa', 'run-gate-with-receipt.mjs')
  ).href,
})
const qaRuntimeModulePromises = new Map()

function loadQaRuntimeModule(key) {
  if (!Object.hasOwn(QA_RUNTIME_MODULE_URLS, key)) {
    throw new Error('quality gate runtime module is not allowlisted')
  }
  if (!qaRuntimeModulePromises.has(key)) {
    qaRuntimeModulePromises.set(key, import(QA_RUNTIME_MODULE_URLS[key]))
  }
  return qaRuntimeModulePromises.get(key)
}

const OPERATION_PATH_PATTERN = new RegExp(
  `^${DEV_QUALITY_GATE_OPERATION_API_PREFIX}/([0-9a-f-]{36})$`,
  'u'
)
const MAX_RECEIPT_BYTES = 256 * 1024
function receiptFile(projectRoot, profile) {
  if (!DEV_QUALITY_GATE_PROFILES.includes(profile)) {
    throw new Error('quality gate receipt profile is invalid')
  }
  return path.join(
    projectRoot,
    'output',
    'dev-workbench',
    'receipts',
    `${profile}-latest.json`
  )
}

export function readFixedQualityGateReceipt(projectRoot, profile) {
  const file = receiptFile(projectRoot, profile)
  if (!existsSync(file)) return null
  const stats = lstatSync(file)
  if (
    !stats.isFile() ||
    stats.isSymbolicLink() ||
    stats.size > MAX_RECEIPT_BYTES
  ) {
    throw new Error('quality gate receipt file is invalid')
  }
  const receipt = validateDevWorkbenchReceipt(
    JSON.parse(readFileSync(file, 'utf8')),
    { repoRoot: projectRoot }
  )
  if (receipt.gate !== profile || receipt.profile !== profile) {
    throw new Error('quality gate receipt profile does not match')
  }
  return receipt
}

function receiptStageTimings(receipt) {
  let cursor = Date.parse(receipt.startedAt)
  return (receipt.metrics?.stageTimings || []).map((stage) => {
    const startedAt = new Date(cursor).toISOString()
    cursor += stage.durationMs
    return {
      id: stage.id,
      label: stage.label,
      status: stage.status,
      startedAt,
      finishedAt: new Date(cursor).toISOString(),
      durationMs: stage.durationMs,
    }
  })
}

export function projectQualityGateReceipt(receipt) {
  if (!receipt) return null
  return {
    profile: receipt.profile,
    status: receipt.status,
    gitCommit: receipt.gitCommit,
    treeState: receipt.treeState,
    durationMs: receipt.durationMs,
    finishedAt: receipt.finishedAt,
    executed: receipt.executed,
    passed: receipt.passed,
    failed: receipt.failed,
    skipped: receipt.skipped,
    environmentFingerprint: receipt.environmentFingerprint,
    bottleneckStageId: receipt.metrics?.bottleneckStageId || '',
    stageTimings: receiptStageTimings(receipt),
  }
}

function publicOperation(operation) {
  if (!operation) return null
  return {
    kind: DEV_QUALITY_GATE_PUBLIC_OPERATION_KIND,
    id: operation.id,
    profile: operation.profile,
    repository: operation.repository,
    status: operation.status,
    stage: operation.stage,
    stageTimings: operation.stageTimings,
    receipt: operation.receipt,
    cleanup: operation.cleanup,
    firstFailure: operation.firstFailure,
    cancelRequestedAt: operation.cancelRequestedAt,
    revision: operation.revision,
    createdAt: operation.createdAt,
    updatedAt: operation.updatedAt,
    finishedAt: operation.finishedAt,
    message: operation.message,
  }
}

function busyProjection(lock) {
  if (!lock) return { active: false, kind: '', profile: '' }
  return { active: true, kind: lock.kind, profile: lock.profile }
}

function boundedEnvironmentMessage(value, fallback) {
  const message = typeof value === 'string' ? value : ''
  const hasControlCharacter = [...message].some((character) => {
    const codePoint = character.codePointAt(0)
    return codePoint <= 31 || codePoint === 127
  })
  return message && message.length <= 200 && !hasControlCharacter
    ? message
    : fallback
}

export async function resolveDevQualityGateEnvironment({
  env = process.env,
  probeManagedDatabase,
  projectRoot = QA_RUNTIME_ROOT,
} = {}) {
  const value = String(env.DISPOSABLE_DATABASE_BASE_URL || '')
  if (value) {
    try {
      const { parseLoopbackDatabaseURL } =
        await loadQaRuntimeModule('databaseTarget')
      parseLoopbackDatabaseURL(value)
      return Object.freeze({
        mode: 'explicit',
        disposableDatabaseReady: true,
        message: '已使用显式登记的本机一次性数据库环境',
      })
    } catch {
      return Object.freeze({
        mode: 'blocked',
        disposableDatabaseReady: false,
        message: '显式登记的一次性数据库环境不符合本机隔离要求',
      })
    }
  }
  try {
    const probe =
      probeManagedDatabase ||
      (await loadQaRuntimeModule('managedDatabase')).probeManagedDatabaseRuntime
    const readiness = await probe({ repoRoot: projectRoot })
    if (readiness?.ready === true) {
      return Object.freeze({
        mode: 'managed',
        disposableDatabaseReady: true,
        message: boundedEnvironmentMessage(
          readiness.message,
          '本机托管一次性数据库环境已就绪'
        ),
      })
    }
    return Object.freeze({
      mode: 'blocked',
      disposableDatabaseReady: false,
      message: boundedEnvironmentMessage(
        readiness?.message,
        '本机一次性数据库运行环境尚未就绪'
      ),
    })
  } catch {
    return Object.freeze({
      mode: 'blocked',
      disposableDatabaseReady: false,
      message: '本机一次性数据库运行环境检查失败',
    })
  }
}

function publicEnvironment(environment) {
  return {
    disposableDatabaseReady: environment.disposableDatabaseReady,
    message: environment.message,
  }
}

function receiptMatchesCurrent(receipt, repository, operations) {
  if (!receipt) return false
  if (receipt.gitCommit !== repository.commit) return false
  if (!repository.dirty) return receipt.treeState === 'clean'
  return operations.some(
    (operation) =>
      operation.profile === receipt.profile &&
      operation.repository.fingerprint === repository.fingerprint &&
      operation.receipt?.finishedAt === receipt.finishedAt
  )
}

function proofProjection(profile, receipt, repository, operations) {
  if (!receipt) {
    return {
      profile,
      status: 'missing',
      current: false,
      releaseEligible: false,
      reused: false,
      receipt: null,
    }
  }
  const projected = projectQualityGateReceipt(receipt)
  const current = receiptMatchesCurrent(projected, repository, operations)
  const pageOperation = operations.find(
    (operation) =>
      operation.profile === profile &&
      operation.receipt?.finishedAt === projected.finishedAt
  )
  return {
    profile,
    status: projected.status,
    current,
    releaseEligible: false,
    reused: current && projected.status === 'passed' && !pageOperation,
    receipt: projected,
  }
}

function statusProjection({
  repository,
  environment,
  currentOperation,
  strictProof,
}) {
  if (currentOperation) {
    return {
      tone: 'info',
      title:
        currentOperation.status === 'cancelling'
          ? '严格清理当前运行'
          : `${currentOperation.profile === 'strict' ? '严格' : '完整'}门禁正在运行`,
      description:
        currentOperation.status === 'cancelling'
          ? '正在停止测试并等待一次性数据库和进程完成清理。'
          : currentOperation.message,
      releaseEligible: false,
      recommendation: '进度会自动更新，结束后可查看诊断结果和资源清理记录。',
      notProven: ['目标环境发布', '客户 UAT'],
    }
  }
  if (repository.dirty) {
    const currentPassed =
      strictProof.current && strictProof.receipt?.status === 'passed'
    return {
      tone: 'warning',
      title: '工作区还有未提交改动',
      description: currentPassed
        ? '当前改动已经过严格门禁，但结果不能作为固定版本发布证明。'
        : strictProof.current
          ? '当前改动的严格门禁未通过，且 dirty 结果不能作为固定版本发布证明。'
          : '可以验证当前改动，但结果不能作为固定版本发布证明。',
      releaseEligible: false,
      recommendation: currentPassed
        ? '提交后按对应版本核对 GitLab CI 结果。'
        : strictProof.current
          ? '由 Codex 排查失败原因，修复后按影响范围复验。'
          : '由 Codex 核对当前改动和已有回执，补测缺少的项目。',
      notProven: ['干净 exact SHA', '目标环境发布', '客户 UAT'],
    }
  }
  if (strictProof.current) {
    if (strictProof.receipt?.status === 'passed') {
      return {
        tone: 'success',
        title: '当前工作区严格门禁已通过',
        description:
          '诊断回执匹配当前版本，发布资格须另行核验。',
        releaseEligible: false,
        recommendation: '发布前按固定版本核验。',
        notProven: ['当前版本 GitLab CI 严格门禁', '目标环境发布', '客户 UAT'],
      }
    }
    return {
      tone: 'error',
      title: '当前工作区严格门禁未通过',
      description:
        '最近诊断失败结果属于当前版本。',
      releaseEligible: false,
      recommendation: '由 Codex 排查首个失败阶段，修复后按影响范围复验。',
      notProven: [
        '当前工作区严格门禁',
        '当前版本 GitLab CI 严格门禁',
        '目标环境发布',
        '客户 UAT',
      ],
    }
  }
  if (!environment.disposableDatabaseReady) {
    return {
      tone: 'warning',
      title: '当前运行环境尚未就绪',
      description: environment.message,
      releaseEligible: false,
      recommendation:
        '本地诊断需要已登记的隔离数据库，或开发机上的 Docker 和 postgres:18.6 镜像。',
      notProven: ['当前版本严格门禁', '目标环境发布', '客户 UAT'],
    }
  }
  if (strictProof.receipt) {
    return {
      tone: 'warning',
      title: '最近严格结果属于旧版本',
      description: '该结果不能用于当前版本发布。',
      releaseEligible: false,
      recommendation: '由 Codex 核对当前版本的验证缺口。需要完整诊断时，在会话中单独确认。',
      notProven: ['当前版本严格门禁', '目标环境发布', '客户 UAT'],
    }
  }
  return {
    tone: 'info',
    title: '当前版本尚未通过严格门禁',
    description: '尚无可用于当前版本的严格验证记录。',
    releaseEligible: false,
    recommendation: '由 Codex 按改动核对验证范围。需要完整诊断时，在会话中单独确认。',
    notProven: ['当前版本严格门禁', '目标环境发布', '客户 UAT'],
  }
}

export function createDevQualityGateService({
  projectRoot,
  operationStore,
  env = process.env,
  probeManagedDatabase,
  readRepositoryState = readRepositoryIdentity,
  readReceipt,
  collectChanges,
  now = () => new Date(),
  timeoutMs = QUALITY_GATE_TIMEOUT_MS,
} = {}) {
  const root = path.resolve(projectRoot || process.cwd())
  const store = operationStore || resolveDevQualityGateOperationStore(root)
  let environmentReadinessCache = null
  const loadReceipt =
    readReceipt || ((profile) => readFixedQualityGateReceipt(root, profile))
  const loadChangedFiles =
    collectChanges ||
    (async (options) => {
      const { collectChangedFiles } = await loadQaRuntimeModule('affected')
      return collectChangedFiles(options)
    })

  async function loadEnvironmentReadiness() {
    const timestamp = Date.now()
    if (
      environmentReadinessCache &&
      environmentReadinessCache.expiresAt > timestamp
    ) {
      return environmentReadinessCache.value
    }
    const value = await resolveDevQualityGateEnvironment({
      env,
      probeManagedDatabase,
      projectRoot: root,
    })
    environmentReadinessCache = {
      expiresAt: timestamp + 8_000,
      value,
    }
    return value
  }

  async function commonSummary() {
    const repository = await readRepositoryState(root)
    const operations = listDevQualityGateOperations(store, { limit: 40 })
    const receipts = Object.fromEntries(
      DEV_QUALITY_GATE_PROFILES.map((profile) => {
        try {
          return [profile, loadReceipt(profile)]
        } catch {
          return [profile, null]
        }
      })
    )
    const proofs = Object.fromEntries(
      DEV_QUALITY_GATE_PROFILES.map((profile) => [
        profile,
        proofProjection(profile, receipts[profile], repository, operations),
      ])
    )
    const currentOperation =
      operations.find((operation) =>
        DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status)
      ) || null
    const [environment, receiptGateModule] = await Promise.all([
      loadEnvironmentReadiness(),
      loadQaRuntimeModule('receiptGate'),
    ])
    const parallelStageIds = new Set(
      receiptGateModule.RECEIPT_GATE_PARALLEL_STAGE_IDS
    )
    const registeredSubsteps = {
      shared: receiptGateModule.RECEIPT_GATE_SHARED_SUBSTEP_LABELS,
      web: receiptGateModule.RECEIPT_GATE_WEB_SUBSTEP_LABELS,
    }
    return {
      kind: 'plush.dev-quality-gates-summary',
      generatedAt: now().toISOString(),
      repository,
      environment: publicEnvironment(environment),
      busy: busyProjection(readDevQaExecutionLock(store)),
      profiles: Object.fromEntries(
        DEV_QUALITY_GATE_PROFILES.map((profile) => [
          profile,
          {
            timeoutMs: timeoutMs[profile],
            stages: receiptGateModule.RECEIPT_GATE_STAGE_IDS[profile].map(
              (id) => ({
                id,
                label: receiptGateModule.RECEIPT_GATE_STAGE_LABELS[id] || id,
                parallel: parallelStageIds.has(id),
              })
            ),
            substeps: Object.fromEntries(
              Object.entries(registeredSubsteps)
                .filter(([stageId]) =>
                  receiptGateModule.RECEIPT_GATE_STAGE_IDS[profile].includes(
                    stageId
                  )
                )
                .map(([stageId, labels]) => [
                  stageId,
                  Object.entries(labels).map(([id, label]) => ({ id, label })),
                ])
            ),
          },
        ])
      ),
      currentOperation: publicOperation(currentOperation),
      operations: operations.map(publicOperation),
      proofs,
      status: statusProjection({
        repository,
        environment,
        currentOperation,
        strictProof: proofs.strict,
      }),
    }
  }

  return {
    async summary() {
      const [summary, browserEnvironment] = await Promise.all([
        commonSummary(),
        readBrowserEnvironment(root),
      ])
      return { ...summary, browserEnvironment }
    },
    readOperation(operationId) {
      return publicOperation(readDevQualityGateOperation(store, operationId))
    },
    async governance({ filter = 'relevant', q = '' } = {}) {
      const [summary, changedFiles, qualityCatalog] = await Promise.all([
        commonSummary(),
        loadChangedFiles({ root }),
        loadQaRuntimeModule('qualityCatalog'),
      ])
      const receipts = Object.fromEntries(
        DEV_QUALITY_GATE_PROFILES.map((profile) => [
          profile,
          summary.proofs[profile].receipt,
        ])
      )
      const operations = listDevQualityGateOperations(store, { limit: 40 })
      return qualityCatalog.buildQualityGateGovernance({
        changedFiles,
        operations,
        receipts,
        repository: summary.repository,
        filter,
        q,
        root,
      })
    },
    async gaps({ range = 'current', risk = 'all' } = {}) {
      const [summary, changedFiles, qualityCatalog] = await Promise.all([
        commonSummary(),
        loadChangedFiles({ root, staged: range === 'staged' }),
        loadQaRuntimeModule('qualityCatalog'),
      ])
      const operations = listDevQualityGateOperations(store, { limit: 40 })
      const receipts = Object.fromEntries(
        DEV_QUALITY_GATE_PROFILES.map((profile) => [
          profile,
          summary.proofs[profile].receipt,
        ])
      )
      return qualityCatalog.buildQualityGateGapAnalysis({
        changedFiles,
        repository: summary.repository,
        receipts,
        operations,
        range,
        risk,
        root,
      })
    },
  }
}

function validateReadQuery(requestUrl, kind) {
  const allowed =
    kind === 'governance'
      ? new Set(['filter', 'q'])
      : new Set(['range', 'risk'])
  for (const key of requestUrl.searchParams.keys()) {
    if (!allowed.has(key) || requestUrl.searchParams.getAll(key).length !== 1) {
      throw new Error('quality gate read query is invalid')
    }
  }
  if (kind === 'governance') {
    const filter = requestUrl.searchParams.get('filter') || 'relevant'
    const q = requestUrl.searchParams.get('q') || ''
    if (
      !['relevant', 'all', 'attention'].includes(filter) ||
      q.length > 80 ||
      [...q].some((character) => {
        const codePoint = character.codePointAt(0)
        return codePoint <= 31 || codePoint === 127
      })
    ) {
      throw new Error('quality gate governance query is invalid')
    }
    return { filter, q }
  }
  const range = requestUrl.searchParams.get('range') || 'current'
  const risk = requestUrl.searchParams.get('risk') || 'all'
  if (
    !['current', 'staged'].includes(range) ||
    !['all', 'high'].includes(risk)
  ) {
    throw new Error('quality gate gap query is invalid')
  }
  return { range, risk }
}

export function createDevQualityGateMiddleware({
  projectRoot,
  service,
  readRPCReview = readDevRPCContractReview,
} = {}) {
  const qualityService = service || createDevQualityGateService({ projectRoot })
  return async (request, response, next) => {
    let requestUrl
    try {
      requestUrl = new URL(request.url || '/', 'http://localhost')
    } catch {
      next()
      return
    }
    const requestPath = requestUrl.pathname
    if (
      requestPath !== DEV_QUALITY_GATE_API_PATH &&
      !requestPath.startsWith(`${DEV_QUALITY_GATE_API_PATH}/`)
    ) {
      next()
      return
    }
    const endpoint = requestPath.replace(/\/$/u, '')
    if ([DEV_QUALITY_GATE_SESSION_API_PATH, DEV_QUALITY_GATE_ACTION_API_PATH].includes(endpoint) ||
        /\/operations\/[^/]+\/cancel$/u.test(endpoint)) {
      return sendJson(response, 403, EVIDENCE_WRITE_DENIED)
    }
    if (!isDevWorkbenchRequest(request)) {
      sendJson(response, 403, {
        status: 'failed',
        message: '开发工具只允许通过当前开发服务的本机或内网地址访问',
      })
      return
    }
    try {
      if (['GET', 'HEAD'].includes(request.method) && requestPath === RPC_CONTRACT_REVIEW_API) {
        const range = requestUrl.searchParams.get('range') || 'worktree'
        if ([...requestUrl.searchParams.keys()].some((key) => key !== 'range') || requestUrl.searchParams.getAll('range').length > 1 || !['worktree', 'staged'].includes(range)) throw new Error('unsupported RPC contract review query')
        const report = await readRPCReview(path.resolve(projectRoot || process.cwd()), { range })
        if (!response.destroyed) sendJson(response, 200, report)
        return
      }
      if (['GET', 'HEAD'].includes(request.method) && requestPath === INTEGRATION_EVIDENCE_API) {
        if (requestUrl.search) throw new Error('integration evidence query is unsupported')
        sendJson(response, 200, await readIntegrationRunEvidence(path.resolve(projectRoot || process.cwd())))
        return
      }
      if (
        ['GET', 'HEAD'].includes(request.method) &&
        requestPath === DEV_QUALITY_GATE_GOVERNANCE_API_PATH
      ) {
        sendJson(
          response,
          200,
          await qualityService.governance(
            validateReadQuery(requestUrl, 'governance')
          )
        )
        return
      }
      if (
        ['GET', 'HEAD'].includes(request.method) &&
        requestPath === DEV_QUALITY_GATE_GAPS_API_PATH
      ) {
        sendJson(
          response,
          200,
          await qualityService.gaps(validateReadQuery(requestUrl, 'gaps'))
        )
        return
      }
      const operationMatch = OPERATION_PATH_PATTERN.exec(requestPath)
      if (['GET', 'HEAD'].includes(request.method) && operationMatch) {
        if (requestUrl.search) throw new Error('operation query is unsupported')
        sendJson(response, 200, {
          kind: 'plush.dev-quality-gate-operation-result',
          operation: qualityService.readOperation(operationMatch[1]),
        })
        return
      }
      if (
        ['GET', 'HEAD'].includes(request.method) &&
        requestPath === DEV_QUALITY_GATE_API_PATH
      ) {
        if (requestUrl.search) throw new Error('summary query is unsupported')
        sendJson(response, 200, await qualityService.summary())
        return
      }
      sendJson(
        response,
        405,
        { status: 'failed', message: '该开发接口不支持当前请求方法' },
        { Allow: 'GET' }
      )
    } catch {
      sendJson(response, 400, {
        status: 'failed',
        message: '固定质量门禁请求无效或当前无法执行',
      })
    }
  }
}

export function createDevQualityGatePlugin(options = {}) {
  return {
    name: 'plush-dev-quality-gates',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(createDevQualityGateMiddleware(options))
    },
  }
}
