import { BusinessPaginationPolicy } from '../../common/consts/policies.generated.mjs'
import { DELIVERY_RELEASE_ASSETS, validateDeliveryReleaseVersion } from '../../../../scripts/deploy/delivery-provider.mjs'
import { requestWorkbenchJson } from './devWorkbenchRequest.mjs'
import { DEV_VERSION_CENTER_ROUTE } from './devRoutes.mjs'

export { DEV_VERSION_CENTER_ROUTE }

export const DEV_DELIVERY_SUMMARY_API_PATH = '/__dev/api/delivery/summary'
export const DEV_DELIVERY_OPERATION_API_PREFIX =
  '/__dev/api/delivery/operations'
export const DEV_DELIVERY_SUMMARY_SNAPSHOT_KEY = 'version-center'
export const DEV_VERSION_CENTER_VIEW_QUERY_KEY = 'view'
export const DEV_VERSION_CENTER_VIEW_VERSIONS = 'versions'
export const DEV_VERSION_CENTER_VIEW_OVERVIEW = 'overview'
export const DEV_VERSION_CENTER_VIEW_TOPOLOGY = 'topology'
export const DEV_VERSION_CENTER_VIEW_HISTORY = 'history'
export const DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS = Object.freeze({
  action: 'history_action',
  result: 'history_result',
  target: 'history_target',
  keyword: 'history_q',
})
export const DEV_VERSION_CENTER_HISTORY_FILTER_ALL = 'all'
export const DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION = 'attention'
export const DEV_VERSION_CENTER_HISTORY_RESULT_PASSED = 'passed'
export const DEV_DELIVERY_TARGETS = Object.freeze([
  Object.freeze({
    key: 'demo-133',
    label: 'demo 项目演练造数',
    shortLabel: 'demo 环境',
    purpose: 'project-demo-simulated',
    endpoint: 'https://demo.yoyoosun.net',
    dataBoundary: '保留 seed / fixture / 模拟业务数据',
  }),
  Object.freeze({
    key: 'customer-test-133',
    label: 'test 甲方测试验收',
    shortLabel: 'test 环境',
    purpose: 'customer-clean-acceptance',
    endpoint: 'https://test.yoyoosun.net',
    dataBoundary: '普通部署默认保留现有数据；需要时独立清空并重建测试数据',
  }),
  Object.freeze({
    key: 'production-133',
    label: 'erp 正式业务',
    shortLabel: 'erp 正式环境',
    purpose: 'customer-production',
    endpoint: 'https://erp.yoyoosun.net',
    dataBoundary: '独立正式数据；仅显式部署，不提供测试数据重建',
  }),
])
const DEV_DELIVERY_TARGET_KEYS = Object.freeze(
  DEV_DELIVERY_TARGETS.map((target) => target.key)
)

const DEV_VERSION_CENTER_VIEW_VALUES = new Set([
  DEV_VERSION_CENTER_VIEW_VERSIONS,
  DEV_VERSION_CENTER_VIEW_OVERVIEW,
  DEV_VERSION_CENTER_VIEW_TOPOLOGY,
  DEV_VERSION_CENTER_VIEW_HISTORY,
])
const DEV_VERSION_CENTER_HISTORY_RESULT_VALUES = new Set([
  DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
  DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION,
  DEV_VERSION_CENTER_HISTORY_RESULT_PASSED,
])
const DEV_VERSION_CENTER_HISTORY_TARGET_VALUES = new Set([
  ...DEV_DELIVERY_TARGET_KEYS,
  'test-133',
  'gitlab-release',
  'github-release',
])
const DEV_VERSION_CENTER_HISTORY_ATTENTION_STATUSES = new Set([
  'failed',
  'blocked',
  'not_proven',
  'invalidated',
])

const SHA_PATTERN = /^[0-9a-f]{40}$/u
const VERSION_PATTERN = /^[0-9A-Za-z](?:[0-9A-Za-z._-]{0,62}[0-9A-Za-z])?$/u
const OFFICIAL_VERSION_PATTERN =
  /^[0-9]{4}[.][0-9]{2}[.][0-9]{2}-[1-9][0-9]{0,3}$/u
const TIMESTAMP_WITH_TIME_ZONE_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[.]\d+)?(?:Z|[+-]\d{2}:\d{2})$/u
const OPERATION_STATUSES = new Set([
  'queued',
  'running',
  'ready',
  'launching',
  'waiting',
  'passed',
  'failed',
  'blocked',
  'not_proven',
  'abandoned',
  'invalidated',
])
const DELIVERY_OPERATION_ACTIONS = new Set([
  'release',
  'promote',
  'rollback',
  'rebuild-database',
])
const RETRYABLE_DELIVERY_OPERATION_ACTIONS = new Set([
  'release',
  'promote',
  'rollback',
])
const OPERATION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/u
const DELIVERY_VERSION_ACTION_REASONS = Object.freeze({
  current: new Set(['exact_sha_current']),
  initialize: new Set(['pristine_target_initialization_available']),
  promote: new Set(['candidate_descends_from_current']),
  rollback: new Set(['candidate_is_ancestor_of_current']),
  blocked: new Set([
    'git_histories_diverged',
    'git_ancestry_unavailable',
    'target_identity_unavailable',
  ]),
})
const IDEMPOTENCY_BASIS = Object.freeze([
  'action',
  'target',
  'git_sha',
  'version',
  'delivery_inputs',
])
const IDEMPOTENCY_BASIS_LABELS = Object.freeze({
  action: '交付动作',
  target: '固定目标',
  git_sha: 'Exact-SHA',
  version: '版本',
  delivery_inputs: '发布输入',
})
export function formatDeliveryText(text) {
  return text.replace(/(?<=\p{Script=Han})(?=[A-Za-z0-9])|(?<=[A-Za-z0-9])(?=\p{Script=Han})/gu, ' ')
}

export function resolveDevVersionCenterView(value) {
  const normalized = String(value || '').trim()
  return DEV_VERSION_CENTER_VIEW_VALUES.has(normalized)
    ? normalized
    : DEV_VERSION_CENTER_VIEW_VERSIONS
}

export function resolveDevOperationHistoryFilters(value = {}) {
  const action = String(value.action || '').trim()
  const result = String(value.result || '').trim()
  const target = String(value.target || '').trim()
  const keyword = String(value.keyword || '')
    .trim()
    .slice(0, 128)
  return {
    action: DELIVERY_OPERATION_ACTIONS.has(action)
      ? action
      : DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
    result: DEV_VERSION_CENTER_HISTORY_RESULT_VALUES.has(result)
      ? result
      : DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
    target: DEV_VERSION_CENTER_HISTORY_TARGET_VALUES.has(target)
      ? target
      : 'demo-133',
    keyword,
  }
}

export function filterDevOperationHistory(operations, filters = {}) {
  const resolved = resolveDevOperationHistoryFilters(filters)
  const keyword = resolved.keyword.toLocaleLowerCase('zh-CN')
  return (Array.isArray(operations) ? operations : []).filter((operation) => {
    if (
      resolved.action !== DEV_VERSION_CENTER_HISTORY_FILTER_ALL &&
      operation.action !== resolved.action
    ) {
      return false
    }
    if (
      resolved.target !== DEV_VERSION_CENTER_HISTORY_FILTER_ALL &&
      operation.target !== resolved.target
    ) {
      return false
    }
    if (
      resolved.result === DEV_VERSION_CENTER_HISTORY_RESULT_PASSED &&
      operation.status !== 'passed'
    ) {
      return false
    }
    if (
      resolved.result === DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION &&
      !DEV_VERSION_CENTER_HISTORY_ATTENTION_STATUSES.has(operation.status)
    ) {
      return false
    }
    if (!keyword) return true
    return [operation.version, operation.gitSha, operation.id].some((value) =>
      String(value || '')
        .toLocaleLowerCase('zh-CN')
        .includes(keyword)
    )
  })
}

export function resolveDevOperationHistoryState({
  initialLoading = false,
  loadError = '',
  hasSummary = false,
  summaryFresh = false,
  operationCount = 0,
} = {}) {
  if (initialLoading) return 'loading'
  if (loadError && !hasSummary) return 'failure'
  if (hasSummary && !summaryFresh) return 'stale'
  return operationCount === 0 ? 'empty' : 'normal'
}

const OPERATION_MESSAGE_LABELS = Object.freeze({
  'operation accepted': '操作已受理',
  'controlled retry operation accepted': '受控的新尝试已受理',
  'read-only fixed-target preflight started': '已开始固定目标只读预检',
  'read-only rollback qualification started': '已开始只读回滚资格检查',
  'read-only fixed-target database rebuild qualification started':
    '已开始固定目标的数据清空重建资格检查',
  'promotion plan is eligible and requires explicit confirmation':
    '显式版本提升资格已通过，等待明确确认',
  'promotion plan is eligible; explicit confirmation is required':
    '显式版本提升资格已通过，等待明确确认',
  'rollback plan is eligible and requires explicit confirmation':
    '回滚资格已通过，等待明确确认',
  'code-only rollback is eligible; explicit confirmation is required':
    '仅代码回滚资格已通过，等待明确确认',
  'database rebuild is eligible; exact destructive-scope confirmation is required':
    '数据清空重建资格已通过，等待精确破坏范围确认',
  'target write started with the fixed promotion contract':
    '已按固定版本提升合同开始写入目标',
  'code-only target rollback started with the fixed contract':
    '已按固定合同开始仅代码回滚',
  'target write started with the fixed database rebuild contract':
    '已按固定合同开始清空并重建目标数据',
  'target promotion and basic runtime verification passed':
    '133 显式版本提升与基础运行核验已通过',
  'code-only rollback and basic runtime verification passed':
    '代码回滚与基础运行核验已通过',
  'fresh database generation and basic runtime verification passed':
    '全新数据代与基础运行核验已通过',
  'immutable GitHub release and complete assets are published':
    'GitHub 不可变版本及完整制品已发布',
  'immutable GitLab release and complete assets are published':
    'GitLab 不可变版本及完整制品已发布',
  'GitHub immutable release dispatch started': '已开始触发 GitHub 不可变发布',
  'GitLab immutable release dispatch started': '已开始触发 GitLab 不可变发布',
  'GitHub immutable release workflow accepted': 'GitHub 不可变发布流水线已受理',
  'GitHub release workflow accepted; waiting for terminal assets':
    'GitHub 发布流水线已受理，正在等待完整制品',
  'GitHub release pipeline accepted; waiting for terminal assets':
    'GitHub 发布流水线已受理，正在等待完整制品',
  'GitLab release pipeline accepted; waiting for terminal assets':
    'GitLab 发布流水线已受理，正在等待完整制品',
  'immutable release already exists with complete assets':
    '该 SHA 已存在完整不可变制品，本次直接复用',
  'requested exact SHA is already current and healthy':
    '该 Exact-SHA 已在 133 健康运行',
  'requested rollback SHA is already current': '目标回滚 SHA 已是当前版本',
  'promotion is blocked by fixed-target preflight':
    '显式版本提升被固定目标预检阻断',
  'code-only rollback is blocked by fixed qualification':
    '仅代码回滚被固定资格检查阻断',
  'database rebuild is blocked by fixed-target qualification':
    '数据清空重建被固定目标资格检查阻断',
  'promotion preparation failed without starting a target write':
    '版本提升准备失败，未开始写入目标',
  'rollback qualification failed without starting a target write':
    '回滚资格检查失败，未开始写入目标',
  'database rebuild qualification failed without starting a target write':
    '数据清空重建资格检查失败，未开始目标写入',
  'promotion executor child is launching': '版本提升执行器正在启动',
  'rollback executor child is launching': '回滚执行器正在启动',
  'database rebuild executor child is launching': '数据清空重建执行器正在启动',
  'promotion executor did not start a target write':
    '版本提升执行器未开始写入目标',
  'promotion executor ended while target outcome was unknown':
    '版本提升执行器已结束，但目标结果尚未证明',
  'rollback executor did not start a target write': '回滚执行器未开始写入目标',
  'rollback executor ended while target outcome was unknown':
    '回滚执行器已结束，但目标结果尚未证明',
  'database rebuild executor did not start a target write':
    '数据清空重建执行器未开始写入目标',
  'database rebuild executor ended while target outcome was unknown':
    '数据清空重建执行器已结束，但目标结果尚未证明',
  'GitHub release workflow reached a failed terminal state':
    'GitHub 发布流水线已失败结束',
  'GitHub release pipeline reached a failed terminal state':
    'GitHub 发布流水线已失败结束',
  'GitLab release pipeline reached a failed terminal state':
    'GitLab 发布流水线已失败结束',
  'promotion was blocked by the immediate target preflight':
    '显式版本提升被目标即时预检阻断',
  'remote promotion result could not be proven; automatic retry is disabled':
    '远端版本提升结果无法证明，已禁止自动重试',
  'promotion package transfer failed before remote execution':
    '版本提升包在远端执行前传输失败',
  'rollback was blocked by the immediate target readback':
    '回滚被目标即时读回阻断',
  'rollback package preparation failed before target write':
    '回滚包准备失败，未开始写入目标',
  'database rebuild was blocked by the immediate target preflight':
    '数据清空重建被目标即时预检阻断',
  'database rebuild failed within a recovered boundary':
    '数据清空重建在可恢复边界内失败',
  'database rebuild outcome requires target readback':
    '数据清空重建结果需要重新读回确认',
  'remote database rebuild result is unproven; automatic retry is disabled':
    '远端数据清空重建结果未证明，已禁止自动重试',
  'database rebuild transfer failed before remote execution':
    '数据清空重建包在远端执行前传输失败',
  'target promotion failed before migration apply':
    '目标版本提升在数据库迁移前失败',
  'target promotion outcome requires readback':
    '目标版本提升结果需要重新读回确认',
  'process restarted while target outcome was unknown; read back before retry':
    '进程重启时目标结果未知，重试前必须先读回',
})

export function deliveryOperationMessagePresentation(value) {
  const original = String(value || '').trim()
  if (!original) return { label: '等待状态更新', title: '等待状态更新' }
  const label = OPERATION_MESSAGE_LABELS[original]
  if (label) return { label, title: `${label}（原始回执：${original}）` }
  if (/\p{Script=Han}/u.test(original)) {
    return { label: original, title: original }
  }
  return {
    label: '操作状态已更新',
    title: `操作状态已更新（原始回执：${original}）`,
  }
}

function assertObject(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${field} is invalid`)
  }
  return value
}

function validBuildPerformance(value) {
  return (
    value === null ||
    (value?.schemaVersion === 'plush.release-build-performance/v1' &&
      Number.isSafeInteger(value.durationMs) &&
      value.durationMs >= 0 &&
      ['builder', 'gha'].includes(value.cacheMode) &&
      Number.isSafeInteger(value.completedVertexCount) &&
      value.completedVertexCount >= 0 &&
      Number.isSafeInteger(value.cacheHitCount) &&
      value.cacheHitCount >= 0 &&
      Number.isSafeInteger(value.cacheMissCount) &&
      value.cacheMissCount >= 0 &&
      value.cacheHitCount + value.cacheMissCount ===
        value.completedVertexCount &&
      Number.isSafeInteger(value.cacheHitRateBasisPoints) &&
      value.cacheHitRateBasisPoints >= 0 &&
      value.cacheHitRateBasisPoints <= 10_000)
  )
}

function validTargetCacheMetrics(metrics) {
  const hit = metrics.targetCacheHit
  if (hit === undefined || hit === null) {
    return (
      [undefined, null].includes(metrics.targetImageCacheHit) &&
      [undefined, null].includes(metrics.targetCacheSource) &&
      [undefined, null].includes(metrics.avoidedTransferBytes) &&
      [undefined, null].includes(metrics.avoidedTransferDurationMs) &&
      [undefined, null].includes(metrics.avoidedTransferBaselineOperationId) &&
      [undefined, null].includes(metrics.dockerLoadSkipped) &&
      (metrics.cacheBasis === undefined ||
        (Array.isArray(metrics.cacheBasis) &&
          metrics.cacheBasis.length === 0)) &&
      (metrics.stillExecutedChecks === undefined ||
        (Array.isArray(metrics.stillExecutedChecks) &&
          metrics.stillExecutedChecks.length === 0))
    )
  }
  const basis = [
    'release_manifest_sha256',
    'archive_sha256',
    'registry_digest',
    'docker_content_id',
    'embedded_git_sha',
  ]
  const stillExecuted = [
    ['migration', 'health', 'ready', 'public_entry'],
    ['migration_status', 'health', 'ready', 'public_entry'],
  ]
  return (
    typeof hit === 'boolean' &&
    typeof metrics.targetImageCacheHit === 'boolean' &&
    ['none', 'formal', 'retained_operation'].includes(
      metrics.targetCacheSource
    ) &&
    Number.isSafeInteger(metrics.avoidedTransferBytes) &&
    metrics.avoidedTransferBytes >= 0 &&
    ((metrics.avoidedTransferDurationMs === null &&
      metrics.avoidedTransferBaselineOperationId === null) ||
      (Number.isSafeInteger(metrics.avoidedTransferDurationMs) &&
        metrics.avoidedTransferDurationMs > 0 &&
        OPERATION_ID_PATTERN.test(
          metrics.avoidedTransferBaselineOperationId
        ))) &&
    metrics.dockerLoadSkipped === metrics.targetImageCacheHit &&
    Array.isArray(metrics.cacheBasis) &&
    Array.isArray(metrics.stillExecutedChecks) &&
    stillExecuted.some(
      (expected) => metrics.stillExecutedChecks.join(',') === expected.join(',')
    ) &&
    (hit
      ? metrics.targetCacheSource !== 'none' &&
        metrics.avoidedTransferBytes > 0 &&
        metrics.cacheBasis.join(',') === basis.join(',')
      : metrics.targetImageCacheHit === false &&
        metrics.targetCacheSource === 'none' &&
        metrics.avoidedTransferBytes === 0 &&
        metrics.cacheBasis.length === 0)
  )
}

function validOperationTimeline(operation) {
  if (
    typeof operation.createdAt !== 'string' ||
    typeof operation.updatedAt !== 'string' ||
    !TIMESTAMP_WITH_TIME_ZONE_PATTERN.test(operation.createdAt) ||
    !TIMESTAMP_WITH_TIME_ZONE_PATTERN.test(operation.updatedAt) ||
    !Array.isArray(operation.events) ||
    operation.events.length < 1 ||
    operation.events.length > 100
  ) {
    return false
  }

  const createdAt = Date.parse(operation.createdAt)
  const updatedAt = Date.parse(operation.updatedAt)
  if (
    !Number.isFinite(createdAt) ||
    !Number.isFinite(updatedAt) ||
    createdAt > updatedAt
  ) {
    return false
  }

  let previousEventAt = createdAt
  for (const event of operation.events) {
    const eventAt = Date.parse(String(event?.at || ''))
    if (
      !OPERATION_STATUSES.has(event?.status) ||
      typeof event?.at !== 'string' ||
      !TIMESTAMP_WITH_TIME_ZONE_PATTERN.test(event.at) ||
      !Number.isFinite(eventAt) ||
      eventAt < previousEventAt ||
      eventAt > updatedAt ||
      typeof event?.message !== 'string' ||
      event.message.length < 1 ||
      event.message.length > 500
    ) {
      return false
    }
    previousEventAt = eventAt
  }

  const lastEvent = operation.events.at(-1)
  return (
    lastEvent.status === operation.status &&
    lastEvent.at === operation.updatedAt
  )
}

function validOperationIdempotency(operation) {
  const value = operation.idempotency
  return (
    value &&
    Number.isSafeInteger(value.attempt) &&
    value.attempt >= 1 &&
    OPERATION_ID_PATTERN.test(String(value.rootOperationId || '')) &&
    (value.retryOfOperationId === null ||
      OPERATION_ID_PATTERN.test(String(value.retryOfOperationId || ''))) &&
    (value.attempt === 1
      ? value.retryOfOperationId === null
      : value.retryOfOperationId !== null) &&
    Number.isSafeInteger(value.requestCount) &&
    value.requestCount >= 1 &&
    Number.isSafeInteger(value.reuseCount) &&
    value.reuseCount === value.requestCount - 1 &&
    Array.isArray(value.basis) &&
    value.basis.join(',') === IDEMPOTENCY_BASIS.join(',')
  )
}

export function deliveryOperationRetryPolicy(operation) {
  if (operation.source === 'gitlab_archive') {
    return { allowed: false, reason: 'archived_operation_read_only' }
  }
  if (
    operation.action !== 'release' &&
    !DEV_DELIVERY_TARGET_KEYS.includes(operation.target)
  ) {
    return { allowed: false, reason: 'historical_target_read_only' }
  }
  const retryableAction = RETRYABLE_DELIVERY_OPERATION_ACTIONS.has(
    operation.action
  )
  const allowed =
    retryableAction &&
    ['failed', 'blocked', 'abandoned', 'invalidated'].includes(operation.status)
  const reason = allowed
    ? 'explicit_retry_available'
    : operation.status === 'not_proven'
      ? 'target_readback_required'
      : ['failed', 'blocked', 'abandoned', 'invalidated'].includes(
            operation.status
          )
        ? 'action_not_retryable'
        : ['passed', 'failed', 'blocked', 'not_proven'].includes(
              operation.status
            )
          ? 'terminal_no_retry_needed'
          : 'operation_in_progress'
  return { allowed, reason }
}

function validOperationRetry(operation) {
  const expected = deliveryOperationRetryPolicy(operation)
  return (
    operation.retry?.allowed === expected.allowed &&
    operation.retry?.reason === expected.reason
  )
}

function validateOperation(operation) {
  assertObject(operation, 'delivery operation')
  if (
    (operation.source !== undefined &&
      !['local', 'gitlab_archive'].includes(operation.source)) ||
    typeof operation.id !== 'string' ||
    !DELIVERY_OPERATION_ACTIONS.has(operation.action) ||
    (operation.promotionMode !== undefined &&
      operation.promotionMode !== null &&
      (operation.action !== 'promote' ||
        !['initialize', 'upgrade'].includes(operation.promotionMode))) ||
    !SHA_PATTERN.test(String(operation.gitSha || '')) ||
    !VERSION_PATTERN.test(String(operation.version || '')) ||
    !OPERATION_STATUSES.has(operation.status) ||
    !validOperationTimeline(operation) ||
    !Number.isSafeInteger(operation.durationMs) ||
    operation.durationMs < 0 ||
    !Array.isArray(operation.stages) ||
    operation.stages.some(
      (stage) =>
        !stage ||
        typeof stage.id !== 'string' ||
        typeof stage.label !== 'string' ||
        !['passed', 'failed', ...OPERATION_STATUSES].includes(stage.status) ||
        !Number.isSafeInteger(stage.durationMs) ||
        stage.durationMs < 0
    ) ||
    !Array.isArray(operation.issues) ||
    !operation.metrics ||
    [
      'transferBytes',
      'transferDurationMs',
      'transferBytesPerSecond',
      'serverArchiveBytes',
      'webArchiveBytes',
      'backupSizeBytes',
    ].some(
      (key) =>
        operation.metrics[key] !== null &&
        (!Number.isSafeInteger(operation.metrics[key]) ||
          operation.metrics[key] < 0)
    ) ||
    (operation.metrics.serverDigest === null) !==
      (operation.metrics.webDigest === null) ||
    (operation.metrics.serverDigest !== null &&
      (!DIGEST_PATTERN.test(operation.metrics.serverDigest) ||
        !DIGEST_PATTERN.test(operation.metrics.webDigest))) ||
    (operation.metrics.transferDurationMs !== null &&
      operation.metrics.transferDurationMs > operation.durationMs) ||
    !validBuildPerformance(operation.metrics.buildPerformance) ||
    !validTargetCacheMetrics(operation.metrics) ||
    !validOperationIdempotency(operation) ||
    !validOperationRetry(operation)
  ) {
    throw new Error('delivery operation is invalid')
  }
  if (operation.trace) {
    const base = 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/'
    if (
      operation.trace.commitUrl !== `${base}commit/${operation.gitSha}` ||
      operation.trace.pipelinesUrl !==
        `${base}commit/${operation.gitSha}/pipelines` ||
      operation.trace.releaseUrl !==
        `${base}releases/artifact-${operation.gitSha}` ||
      (operation.trace.pipelineUrl !== null &&
        !/^https:\/\/gitlab\.saurick\.me\/saurick\/plush-toy-erp\/-\/pipelines\/[1-9][0-9]*$/u.test(
          operation.trace.pipelineUrl
        ))
    ) {
      throw new Error('delivery trace links are invalid')
    }
  }
  if (operation.gitlabRecord) {
    const record = operation.gitlabRecord
    if (
      !['recorded', 'pending', 'unavailable'].includes(record.status) ||
      (record.environmentUrl &&
        !/^https:\/\/gitlab\.saurick\.me\/saurick\/plush-toy-erp\/-\/environments\/[1-9][0-9]*$/u.test(
          record.environmentUrl
        )) ||
      (record.deploymentUrl &&
        record.deploymentUrl !== record.environmentUrl) ||
      (record.evidenceUrl &&
        !/^https:\/\/gitlab\.saurick\.me\/saurick\/plush-toy-erp\/-\/packages\/[1-9][0-9]*$/u.test(
          record.evidenceUrl
        ))
    ) {
      throw new Error('GitLab deployment record links are invalid')
    }
  }
  if (operation.evidence) {
    const { evidence } = operation
    const migrationVersion = (value) =>
      value === null || /^[0-9]{14}$/u.test(String(value))
    if (
      !/^[a-f0-9]{64}$/u.test(String(evidence.receiptSha256)) ||
      !['passed', 'failed', 'not_proven'].includes(evidence.status) ||
      typeof evidence.contract !== 'string' ||
      evidence.contract.length > 100 ||
      !evidence.checks ||
      Object.values(evidence.checks).some(
        (value) => typeof value !== 'boolean'
      ) ||
      !evidence.migration ||
      !migrationVersion(evidence.migration.required) ||
      !migrationVersion(evidence.migration.readback) ||
      ![null, 'passed', 'failed'].includes(evidence.migration.readbackStatus) ||
      ![null, true, false].includes(evidence.migration.applyStarted) ||
      (evidence.backup &&
        (!/^[a-zA-Z0-9._-]{1,160}$/u.test(evidence.backup.alias) ||
          (evidence.backup.sha256 !== null &&
            !/^[a-f0-9]{64}$/u.test(evidence.backup.sha256)) ||
          !Number.isSafeInteger(evidence.backup.sizeBytes) ||
          evidence.backup.sizeBytes < 0 ||
          typeof evidence.backup.restoreChecked !== 'boolean'))
    ) {
      throw new Error('delivery execution evidence is invalid')
    }
    validatePipelineTimestamp(evidence.finishedAt, 'delivery receipt finish')
  }
  return operation
}

function validatePipelineTimestamp(value, field, { optional = false } = {}) {
  if (value === null && optional) return value
  if (
    typeof value !== 'string' ||
    !TIMESTAMP_WITH_TIME_ZONE_PATTERN.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new Error(`${field} timestamp is invalid`)
  }
  return value
}

function validateVersion(version) {
  validateDeliveryReleaseVersion(version)
  const { actionsByTarget } = version
  if (
    !TIMESTAMP_WITH_TIME_ZONE_PATTERN.test(version.publishedAt) ||
    !DELIVERY_VERSION_ACTION_REASONS[version.actionClass]?.has(
      version.actionReason
    ) ||
    !actionsByTarget ||
    Object.keys(actionsByTarget).sort().join(',') !==
      [...DEV_DELIVERY_TARGET_KEYS].sort().join(',') ||
    DEV_DELIVERY_TARGET_KEYS.some(
      (targetKey) =>
        !DELIVERY_VERSION_ACTION_REASONS[
          actionsByTarget[targetKey]?.actionClass
        ]?.has(actionsByTarget[targetKey]?.actionReason)
    ) ||
    version.actionClass !== actionsByTarget['demo-133'].actionClass ||
    version.actionReason !== actionsByTarget['demo-133'].actionReason
  ) {
    throw new Error('delivery version is invalid')
  }
  return version
}

export function missingReleaseAssets(version) {
  return DELIVERY_RELEASE_ASSETS.filter((name) => !version.assets.includes(name))
}

export function deliveryReleaseEvidenceDescription(version) {
  if (!version) return '尚无发布制品'
  if (!version.completeAssets) {
    const missing = missingReleaseAssets(version)
    return `缺少发布制品：${missing.join('、')}`
  }
  if (version.promotionBlocker === 'source_package_missing') {
    return '缺少同一提交的归档包'
  }
  if (!version.promotionEligible) return '七项制品齐全，发布证据待核验'
  return '七项制品、演练回执和同一提交的归档包已核验'
}

function validateReleaseVersionPolicy(value) {
  if (
    !value ||
    value.schemaVersion !== 'plush.release-version-catalog/v1' ||
    value.timeZone !== 'Asia/Shanghai' ||
    !/^[0-9]{4}[.][0-9]{2}[.][0-9]{2}$/u.test(String(value.date || '')) ||
    !OFFICIAL_VERSION_PATTERN.test(String(value.nextVersion || '')) ||
    !String(value.nextVersion).startsWith(`${value.date}-`) ||
    !Number.isSafeInteger(value.officialVersionCount) ||
    value.officialVersionCount < 0 ||
    !Number.isSafeInteger(value.dateVersionCount) ||
    value.dateVersionCount < 0 ||
    value.dateVersionCount > value.officialVersionCount
  ) {
    throw new Error('release version policy is invalid')
  }
  return value
}

export const DELIVERY_ISSUE = Object.freeze({
  repository: 'repository_identity_unavailable',
  versions: 'gitlab_provider_unavailable',
  catalog: 'release_version_catalog_invalid',
  recovery: 'recovery_evidence_unavailable',
  preflight: (target) => `target_preflight_unavailable_${target.replaceAll('-', '_')}`,
})

// Each view consumes only part of the shared summary. Keep unknown failures
// visible until their scope is defined. Operation issues use a separate contract.
export function deliveryViewIssues(summary, view, target) {
  const release = view === DEV_VERSION_CENTER_VIEW_VERSIONS || view === DEV_VERSION_CENTER_VIEW_OVERVIEW
  const recovery = view === 'security' || view === 'drills'
  const checksTarget = release || recovery || view === 'receipt' || view === DEV_VERSION_CENTER_VIEW_TOPOLOGY || view === 'delivery'
  return (summary?.issues || []).filter(({ code }) => {
    if (code === DELIVERY_ISSUE.repository || code === DELIVERY_ISSUE.catalog) return release
    if (code === DELIVERY_ISSUE.versions) return release || recovery
    if (code === DELIVERY_ISSUE.recovery) {
      return recovery || ((view === DEV_VERSION_CENTER_VIEW_OVERVIEW || view === 'receipt') && target === summary.boundaries?.target)
    }
    if (DEV_DELIVERY_TARGETS.some(({ key }) => code === DELIVERY_ISSUE.preflight(key))) {
      return checksTarget && Boolean(target) && code === DELIVERY_ISSUE.preflight(target)
    }
    return true
  })
}

export function deliveryVersionsUnavailable(summary) {
  return Boolean(summary?.issues?.some(({ code }) => code === DELIVERY_ISSUE.versions))
}

export function deliveryReadOnlyReleasePresentation(summary) {
  const readIssue = summary?.issues?.find((issue) =>
    [DELIVERY_ISSUE.versions, DELIVERY_ISSUE.catalog].includes(issue.code)
  )
  if (!summary?.releaseVersionPolicy || readIssue) {
    return {
      color: 'warning',
      label: '读取未就绪',
      title: 'GitLab 版本尚未读取',
      description:
        readIssue?.message || '先取得正式版本目录，再核对发布与部署资格。',
    }
  }
  return {
    color: 'blue',
    label: '只读模式',
    title: '版本可查看，当前不能创建新发布',
    description:
      '创建新发布需要短期 GitLab 发布凭据；已有版本的部署资格见目标预检结果。',
  }
}

export function releaseDocumentPresentation(result) {
  if (!result || !Number.isSafeInteger(result.total) || result.total < 1 ||
      ![result.review, result.blocked, result.broken, result.unverified].every((n) => Number.isSafeInteger(n) && n >= 0)) {
    return { ready: false, title: '发版文档尚未核验', detail: '请在完整工作区重新核对。' }
  }
  const { review, blocked, broken, unverified } = result
  const problems = [
    blocked && `需修正 ${blocked} 篇`,
    broken && `失效引用 ${broken} 处`,
    unverified && `未核验 ${unverified} 篇`,
  ].filter(Boolean)
  if (result.ready === true && !review && !problems.length) {
    return { ready: true, title: '发版文档核对通过，待复核已清零' }
  }
  return {
    ready: false,
    title: review ? `文档待复核 ${review} 篇，正式发版前请先核对清零` : '发版文档核对未通过',
    detail: problems.length ? `${problems.join('，')}。` : '请核对正文和生成依据。',
  }
}

export function validateDevDeliverySummary(summary) {
  assertObject(summary, 'delivery summary')
  validatePipelineTimestamp(summary.generatedAt, 'delivery summary generation')
  if (
    summary.kind !== 'plush.dev-delivery-summary' ||
    !['success', 'partial'].includes(summary.status) ||
    !Array.isArray(summary.versions) ||
    !Array.isArray(summary.targets) ||
    summary.targets.length !== DEV_DELIVERY_TARGETS.length ||
    !Array.isArray(summary.operations) ||
    !Array.isArray(summary.issues) ||
    !Object.hasOwn(summary, 'releaseVersionPolicy') ||
    summary.boundaries?.provider !== 'gitlab' ||
    typeof summary.boundaries?.releaseDispatchAllowed !== 'boolean' ||
    summary.boundaries?.target !== 'demo-133' ||
    !Array.isArray(summary.boundaries?.targets) ||
    summary.boundaries.targets.join(',') !==
      DEV_DELIVERY_TARGET_KEYS.join(',') ||
    summary.boundaries?.browserShellAccess !== false ||
    summary.boundaries?.targetBuildAllowed !== false ||
    summary.boundaries?.automaticRetryAllowed !== false
  ) {
    throw new Error('delivery summary contract is invalid')
  }
  if (summary.releaseVersionPolicy === null && summary.status === 'success') {
    throw new Error('delivery release version policy is unavailable')
  }
  if (summary.releaseVersionPolicy !== null) {
    validateReleaseVersionPolicy(summary.releaseVersionPolicy)
  }
  if (
    summary.repository !== null &&
    (!SHA_PATTERN.test(String(summary.repository?.commit || '')) ||
      typeof summary.repository?.dirty !== 'boolean' ||
      !/^[0-9a-f]{64}$/u.test(String(summary.repository?.fingerprint || '')))
  ) {
    throw new Error('delivery repository identity is invalid')
  }
  const validateTargetEvidence = (target, definition) => {
    if (target === null) return
    const runtime = target?.remote?.runtime
    const publicEntry = target?.remote?.publicEntry
    const validTargetSha = (value) =>
      value === 'unknown' || SHA_PATTERN.test(String(value || ''))
    const prefix =
      definition.key === 'demo-133'
        ? 'plush-toy-erp-demo-web-public-'
        : definition.key === 'production-133'
          ? 'plush-toy-erp-production-web-public-'
          : 'plush-toy-erp-test-web-public-'
    if (
      target?.target !== definition.key ||
      target?.purpose !== definition.purpose ||
      !['passed', 'blocked'].includes(target?.status) ||
      !validTargetSha(runtime?.serverSha) ||
      !validTargetSha(runtime?.webSha) ||
      !['passed', 'blocked'].includes(publicEntry?.status) ||
      !['passed', 'failed'].includes(publicEntry?.health) ||
      !['passed', 'failed'].includes(publicEntry?.provider) ||
      typeof publicEntry?.container !== 'string' ||
      (publicEntry.container !== 'unknown' &&
        !new RegExp(`^${prefix}[0-9a-f]{8}$`, 'u').test(
          publicEntry.container
        )) ||
      (publicEntry.gitSha !== 'unknown' &&
        !SHA_PATTERN.test(String(publicEntry.gitSha || ''))) ||
      publicEntry?.endpoint !== definition.endpoint ||
      (target.status === 'passed' &&
        (!SHA_PATTERN.test(runtime.serverSha) ||
          runtime.serverSha !== runtime.webSha ||
          publicEntry.status !== 'passed' ||
          publicEntry.gitSha !== runtime.serverSha))
    ) {
      throw new Error('delivery target evidence is invalid')
    }
  }
  const validateInitializationEvidence = (initialization, definition) => {
    if (initialization === null) return
    const remote = initialization?.remote
    const conflicts = remote?.conflicts
    const capacity = remote?.capacity
    if (
      initialization?.schemaVersion !==
        'plush.target-initialization-preflight/v1' ||
      initialization?.target !== definition.key ||
      initialization?.purpose !== definition.purpose ||
      !['eligible', 'blocked'].includes(initialization?.status) ||
      remote?.schemaVersion !==
        'plush.remote-target-initialization-preflight/v1' ||
      remote?.target !== definition.key ||
      remote?.status !== initialization.status ||
      !['absent', 'present'].includes(remote?.rootState) ||
      !['passed', 'blocked'].includes(remote?.tooling) ||
      !['passed', 'blocked'].includes(remote?.atlas) ||
      !['passed', 'blocked'].includes(remote?.baseImages) ||
      !Array.isArray(initialization?.blockers) ||
      JSON.stringify(initialization.blockers) !==
        JSON.stringify(remote?.blockers) ||
      initialization.blockers.some(
        (blocker) => !/^[a-z][a-z0-9_]{2,63}$/u.test(blocker)
      ) ||
      !conflicts ||
      Object.keys(conflicts).sort().join(',') !==
        [
          'publicContainers',
          'targetContainers',
          'targetNetworks',
          'tcpPorts',
          'udpPorts',
        ].join(',') ||
      Object.values(conflicts).some(
        (value) => !Number.isSafeInteger(value) || value < 0
      ) ||
      !Number.isSafeInteger(capacity?.availableBytes) ||
      capacity.availableBytes < 0 ||
      capacity?.minimumAvailableBytes !== 30 * 1024 ** 3 ||
      initialization?.redaction?.containsSecrets !== false ||
      initialization?.redaction?.containsCredentials !== false ||
      initialization?.redaction?.containsSshTarget !== false ||
      initialization?.redaction?.containsAbsolutePaths !== false ||
      (initialization.status === 'eligible' &&
        (initialization.blockers.length !== 0 ||
          remote.rootState !== 'absent' ||
          remote.tooling !== 'passed' ||
          remote.atlas !== 'passed' ||
          remote.baseImages !== 'passed' ||
          Object.values(conflicts).some((value) => value !== 0))) ||
      (initialization.status === 'blocked' &&
        initialization.blockers.length === 0)
    ) {
      throw new Error('delivery target initialization evidence is invalid')
    }
  }
  for (const [index, descriptor] of summary.targets.entries()) {
    const definition = DEV_DELIVERY_TARGETS[index]
    if (
      descriptor?.key !== definition.key ||
      descriptor?.purpose !== definition.purpose ||
      descriptor?.endpoint !== definition.endpoint ||
      !Object.hasOwn(descriptor, 'preflight') ||
      !Object.hasOwn(descriptor, 'initializationPreflight')
    ) {
      throw new Error('delivery target descriptor is invalid')
    }
    validateTargetEvidence(descriptor.preflight, definition)
    validateInitializationEvidence(
      descriptor.initializationPreflight,
      definition
    )
  }
  if (
    JSON.stringify(summary.target) !==
    JSON.stringify(summary.targets[0].preflight)
  ) {
    throw new Error('delivery primary target projection is inconsistent')
  }
  summary.versions.forEach(validateVersion)
  summary.operations.forEach(validateOperation)
  return summary
}

export function createDevDeliveryClient({
  fetchImpl = globalThis.fetch,
  readTimeoutMs = 8000,
  summaryTimeoutMs = 90_000,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is unavailable')
  }

  const readOperationJson = (url, signal) =>
    requestWorkbenchJson(fetchImpl, url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      timeoutMs: readTimeoutMs,
      exposeResponseMessage: true,
      attempts: 2,
      signal,
    })

  return {
    async history({
      page = 1,
      pageSize = BusinessPaginationPolicy.defaultPageSize,
      signal,
      ...filters
    } = {}) {
      const resolved = resolveDevOperationHistoryFilters(filters)
      const query = new URLSearchParams({
        ...resolved,
        page: String(page),
        pageSize: String(pageSize),
      })
      const payload = await readOperationJson(
        `${DEV_DELIVERY_OPERATION_API_PREFIX}?${query}`,
        signal
      )
      if (
        payload?.kind !== 'plush.dev-delivery-history' ||
        payload.target !== resolved.target ||
        !['unreadableOperations', 'unreadableRequests'].every(
          (key) =>
            Number.isSafeInteger(payload.integrity?.[key]) &&
            payload.integrity[key] >= 0
        ) ||
        (payload.integrity.archiveStatus !== undefined &&
          !['not_applicable', 'ready', 'partial', 'unavailable'].includes(
            payload.integrity.archiveStatus
          )) ||
        !['page', 'pageSize', 'total', 'matched'].every(
          (key) => Number.isSafeInteger(payload[key]) && payload[key] >= 0
        ) ||
        payload.page < 1 ||
        payload.pageSize !== pageSize ||
        payload.matched > payload.total ||
        !Array.isArray(payload.operations) ||
        payload.operations.length > pageSize ||
        !payload.statistics ||
        ![
          'passed',
          'failed',
          'blocked',
          'not_proven',
          'abandoned',
          'invalidated',
        ].every(
          (key) =>
            Number.isSafeInteger(payload.statistics.counts?.[key]) &&
            payload.statistics.counts[key] >= 0
        ) ||
        Object.values(payload.statistics.counts).reduce(
          (sum, count) => sum + count,
          0
        ) !== payload.matched ||
        payload.statistics.passedDurationSamples !==
          payload.statistics.counts.passed ||
        (payload.statistics.passedDurationMedianMs !== null &&
          (!Number.isSafeInteger(payload.statistics.passedDurationMedianMs) ||
            payload.statistics.passedDurationMedianMs < 0))
      ) {
        throw new Error('发布历史响应无效')
      }
      payload.operations.forEach((operation) => {
        validateOperation(operation)
        if (operation.target !== resolved.target)
          { throw new Error('操作记录环境不匹配') }
      })
      return payload
    },
    async summary({ signal } = {}) {
      return validateDevDeliverySummary(
        await requestWorkbenchJson(fetchImpl, DEV_DELIVERY_SUMMARY_API_PATH, {
          method: 'GET',
          timeoutMs: summaryTimeoutMs,
          exposeResponseMessage: true,
          headers: { accept: 'application/json' },
          signal,
        })
      )
    },
    async operation(operationId, { target, signal } = {}) {
      if (!OPERATION_ID_PATTERN.test(String(operationId || ''))) {
        throw new Error('版本中心 operation ID 无效')
      }
      if (
        target !== undefined &&
        !DEV_VERSION_CENTER_HISTORY_TARGET_VALUES.has(target)
      ) {
        throw new Error('操作记录环境无效')
      }
      const query = target ? `?${new URLSearchParams({ target })}` : ''
      const payload = await readOperationJson(
        `${DEV_DELIVERY_OPERATION_API_PREFIX}/${operationId}${query}`,
        signal
      )
      if (payload?.kind !== 'plush.dev-delivery-operation-result') {
        throw new Error('版本中心 operation 响应无效')
      }
      if (target && payload.operation?.target !== target)
        { throw new Error('操作记录环境不匹配') }
      return validateOperation(payload.operation)
    },
  }
}
export function deliveryIdempotencyPresentation(value) {
  const basis = Array.isArray(value?.basis)
    ? value.basis.map((item) => IDEMPOTENCY_BASIS_LABELS[item]).filter(Boolean)
    : []
  const attempt = Number.isSafeInteger(value?.attempt) ? value.attempt : 1
  const reuseCount = Number.isSafeInteger(value?.reuseCount)
    ? value.reuseCount
    : 0
  return {
    label:
      attempt > 1
        ? `第 ${String(attempt)} 次受控尝试`
        : reuseCount > 0
          ? `首次执行，已合并 ${String(reuseCount)} 个重复请求`
          : '首次执行',
    basis,
  }
}

export function deliveryRetryPresentation(value) {
  const labels = {
    explicit_retry_available: '可发起一次关联的新尝试',
    target_readback_required: '结果未知，必须先读回目标',
    action_not_retryable: '该动作须返回专用流程处理，不能在此重试',
    historical_target_read_only: '历史目标只供查阅，不能再次执行',
    archived_operation_read_only: '归档回执只供查阅，请在原执行端处理后续操作',
    terminal_no_retry_needed: '已完成，无需重试',
    operation_in_progress: '操作进行中',
  }
  return labels[value?.reason] || '重试状态未证明'
}

export function deliveryOperationDetailPresentation(operation) {
  if (operation?.action === 'release') {
    return {
      title: '制品发布详情',
      timingLabel: '控制台发布操作历时',
      metricsKind: 'release',
      metricsTitle: '构建与制品',
      scopeNote: '本次仅发布不可变制品，未向 demo 或 test 执行部署。',
    }
  }
  if (operation?.action === 'promote') {
    return {
      title:
        operation.promotionMode === 'initialize'
          ? '首次部署详情'
          : '版本部署详情',
      timingLabel: '控制台部署操作历时',
      metricsKind: 'target',
      metricsTitle: '目标部署与传输',
      scopeNote: '',
    }
  }
  if (operation?.action === 'rollback') {
    return {
      title: '版本回滚详情',
      timingLabel: '控制台回滚操作历时',
      metricsKind: 'target',
      metricsTitle: '目标回滚与传输',
      scopeNote: '',
    }
  }
  if (operation?.action === 'rebuild-database') {
    const customerTest = operation.target === 'customer-test-133'
    return {
      title: customerTest ? '清空并重建测试数据详情' : '数据重建详情',
      timingLabel: '控制台数据重建操作历时',
      metricsKind: 'target',
      metricsTitle: '备份、重建与恢复',
      scopeNote: '该操作独立于版本部署；普通部署不会自动清空或重建数据。',
    }
  }
  return {
    title: '操作详情',
    timingLabel: '控制台操作历时',
    metricsKind: 'target',
    metricsTitle: '执行指标',
    scopeNote: '',
  }
}

export function shortGitSha(value) {
  return SHA_PATTERN.test(String(value || ''))
    ? String(value).slice(0, 12)
    : '未证明'
}

export function formatDeliveryBytes(value) {
  if (!Number.isSafeInteger(value) || value < 0) return '未证明'
  if (value < 1024) return `${String(value)} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB']
  let amount = value / 1024
  let unitIndex = 0
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024
    unitIndex += 1
  }
  return `${amount.toFixed(amount >= 10 ? 1 : 2)} ${units[unitIndex]}`
}

export function formatDeliveryRate(value) {
  if (!Number.isSafeInteger(value) || value < 0) return '未证明'
  return `${formatDeliveryBytes(value)}/s`
}

export function formatDeliveryPercent(basisPoints) {
  if (
    !Number.isSafeInteger(basisPoints) ||
    basisPoints < 0 ||
    basisPoints > 10_000
  ) {
    return '未证明'
  }
  return `${(basisPoints / 100).toFixed(1)}%`
}

export function formatDeliveryDuration(value) {
  if (!Number.isSafeInteger(value) || value < 0) return '未证明'
  if (value < 1000) return `${String(value)} ms`
  if (value < 60_000) return `${(value / 1000).toFixed(1)} 秒`
  const roundedSeconds = Math.round(value / 1000)
  const minutes = Math.floor(roundedSeconds / 60)
  const seconds = roundedSeconds % 60
  if (minutes < 60) return `${String(minutes)} 分 ${String(seconds)} 秒`
  const hours = Math.floor(minutes / 60)
  return `${String(hours)} 小时 ${String(minutes % 60)} 分`
}

const TARGET_CACHE_BASIS_LABELS = Object.freeze({
  release_manifest_sha256: '发布清单校验和',
  archive_sha256: '制品归档校验和',
  registry_digest: '镜像仓库摘要',
  docker_content_id: 'Docker 内容标识',
  embedded_git_sha: '镜像内完整 Git SHA',
})
const TARGET_STILL_EXECUTED_LABELS = Object.freeze({
  migration: '数据库迁移',
  migration_status: '迁移状态核对',
  health: '健康检查',
  ready: '就绪检查',
  public_entry: '公网入口读回',
})

export function deliveryTargetCachePresentation(metrics) {
  if (
    metrics?.targetCacheHit === null ||
    metrics?.targetCacheHit === undefined
  ) {
    return Object.freeze({
      status: '尚无缓存回执',
      source: '未证明',
      basis: [],
      stillExecuted: [],
    })
  }
  const source = {
    none: '目标无可用缓存',
    formal: '正式保留版本缓存',
    retained_operation: '历史演练保留制品',
  }[metrics.targetCacheSource]
  return Object.freeze({
    status: metrics.targetCacheHit ? '目标缓存命中' : '目标缓存未命中',
    source,
    basis: metrics.cacheBasis.map(
      (item) => TARGET_CACHE_BASIS_LABELS[item] || item
    ),
    stillExecuted: metrics.stillExecutedChecks.map(
      (item) => TARGET_STILL_EXECUTED_LABELS[item] || item
    ),
  })
}

export function deliveryStatusPresentation(status) {
  const presentations = {
    queued: ['已排队', 'default'],
    running: ['执行中', 'processing'],
    ready: ['待确认', 'blue'],
    abandoned: ['已放弃', 'default'],
    invalidated: ['已失效', 'default'],
    launching: ['正在启动', 'processing'],
    waiting: ['等待 CI', 'processing'],
    requested: ['已请求', 'blue'],
    pending: ['等待执行', 'default'],
    in_progress: ['执行中', 'processing'],
    completed: ['已完成', 'success'],
    success: ['成功', 'success'],
    failure: ['失败', 'error'],
    cancelled: ['已取消', 'default'],
    skipped: ['已跳过', 'warning'],
    neutral: ['无状态', 'default'],
    passed: ['已通过', 'success'],
    failed: ['失败', 'error'],
    blocked: ['已阻断', 'warning'],
    not_proven: ['结果未证明', 'error'],
    published: ['已发布', 'success'],
    draft: ['草稿', 'default'],
    prerelease: ['预发布', 'warning'],
  }
  const [label, color] = presentations[status] || ['未知', 'default']
  return { label, color }
}

export function deliveryVersionForTarget(version, targetKey) {
  if (!DEV_DELIVERY_TARGET_KEYS.includes(String(targetKey || ''))) {
    return null
  }
  const action = version?.actionsByTarget?.[targetKey]
  if (!action) return null
  return { ...version, ...action }
}
