import { QUALITY_GATE_CATALOG } from '../../../../scripts/qa/lib/quality-gate-definitions.mjs'
import { QUALITY_GATE_RULE_VIEWS } from './devQualityGateGuide.mjs'
import { normalizeQaBusy } from './devTestingOperation.mjs'
import { requestWorkbenchJson } from './devWorkbenchRequest.mjs'
import { DEV_QUALITY_GATES_ROUTE } from './devRoutes.mjs'

export { DEV_QUALITY_GATES_ROUTE }

export const DEV_QUALITY_GATE_API_PATH = '/__dev/api/qa/quality-gates'
export const DEV_QUALITY_GATE_GOVERNANCE_API_PATH = `${DEV_QUALITY_GATE_API_PATH}/governance`
export const DEV_QUALITY_GATE_GAPS_API_PATH = `${DEV_QUALITY_GATE_API_PATH}/gaps`
export const DEV_QUALITY_GATE_OPERATION_KIND =
  'plush.dev-quality-gate-operation-public'
export const QUERY_KEYS = Object.freeze({
  view: 'view',
  guide: 'guide',
  profile: 'profile',
  operation: 'operation',
  q: 'q',
  filter: 'filter',
  range: 'range',
  risk: 'risk',
})
export const VIEW_ITEMS = Object.freeze([
  Object.freeze({
    value: 'run',
    label: '诊断记录',
    description:
      '核对诊断进度和历史回执。提交结果以对应的 GitLab CI Gate 为准。',
  }),
  Object.freeze({
    value: 'governance',
    label: '门禁目录',
    description: '查各门禁适用范围、触发时机与失败影响。',
  }),
  Object.freeze({
    value: 'checks',
    label: '门禁证据',
    description: '按改动核对门禁回执、耗时和调整建议。',
  }),
  Object.freeze({
    value: 'gaps',
    label: '改动缺口',
    description: '检查当前改动还有哪些高风险证据没有补齐。',
  }),
])
export const VIEW_KEYS = Object.freeze(VIEW_ITEMS.map((item) => item.value))
export function getQualityGateViewGroup(view) {
  return view === 'checks' ? 'workspace' : view
}

export function getQualityGateViewGroups(standalone = false) {
  return [
    { value: 'workspace', label: standalone ? '服务端检查' : '本地检查' },
    { value: 'closeout', label: 'Git 收口检查' },
  ]
}

export function getQualityGateEnvironment(view, standalone = false) {
  if (view === 'governance') {
    return {
      kind: 'reference',
      label: '通用门禁规则',
      detail: '通用规则不读取工作区或诊断结果。',
    }
  }
  return {
    kind: standalone ? 'server' : 'local',
    label: standalone ? '服务器工作区' : '本地开发机',
    detail: view === 'checks' ? '按工作区改动核对适用门禁与已有回执。' : view === 'gaps'
      ? `分析${standalone ? '服务端' : '本地'}工作区的当前或已暂存改动，列出待补证据。`
      : standalone
        ? '仅显示本服务保存的诊断历史。本机诊断记录保存在开发机。'
        : '查看本机隔离环境的诊断进度和结果。验证由 Codex 在会话中按授权执行。',
  }
}

export const VIEW_QUERY_KEYS = Object.freeze({
  run: Object.freeze(['view', 'profile', 'operation']),
  governance: Object.freeze(['view', 'q', 'filter', 'guide']),
  checks: Object.freeze(['view', 'q', 'filter']),
  gaps: Object.freeze(['view', 'range', 'risk']),
})
export const DEFAULT_VIEW = 'governance'
export const RULE_FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'full', label: '完整门禁' },
  { value: 'strict', label: '严格门禁' },
]

export function selectGateRules({ q, filter }) {
  const keyword = q.trim().toLowerCase()
  return QUALITY_GATE_CATALOG.filter((gate) =>
    (filter === 'all' || gate.profiles.includes(filter)) &&
    [gate.label, gate.key, gate.trigger, gate.prevents, gate.blocks].join(' ').toLowerCase().includes(keyword)
  )
}
export const DEV_QUALITY_GATE_PROFILES = Object.freeze(['full', 'strict'])
export const DEV_QUALITY_GATE_GOVERNANCE_FILTERS = Object.freeze([
  'relevant',
  'attention',
  'all',
])
export const DEV_QUALITY_GATE_GAP_RANGES = Object.freeze(['current', 'staged'])
export const DEV_QUALITY_GATE_GAP_RISKS = Object.freeze(['all', 'high'])
export const DEV_QUALITY_GATE_ACTIVE_STATUSES = Object.freeze([
  'queued',
  'running',
  'cancelling',
])

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const COMMIT_PATTERN = /^[0-9a-f]{40}$/u
const HASH_PATTERN = /^[0-9a-f]{64}$/u
const STRUCTURED_ID_PATTERN = /^[a-z][a-z0-9_]{1,63}$/u
const AFFECTED_SCOPE_PATTERN = /^T[0-8]$/u
const LOCAL_GATE_VALUES = Object.freeze(['focused', 'full'])
const OPERATION_STATUSES = Object.freeze([
  'queued',
  'running',
  'cancelling',
  'passed',
  'failed',
  'cancelled',
  'timed_out',
  'blocked',
  'not_proven',
])
const STAGE_STATUSES = Object.freeze(['pending', 'running', 'passed', 'failed'])
const STATUS_META = Object.freeze({
  queued: Object.freeze({ label: '等待启动', tone: 'processing' }),
  running: Object.freeze({ label: '正在运行', tone: 'processing' }),
  cancelling: Object.freeze({ label: '正在取消', tone: 'warning' }),
  passed: Object.freeze({ label: '已通过', tone: 'success' }),
  failed: Object.freeze({ label: '未通过', tone: 'error' }),
  cancelled: Object.freeze({ label: '已取消', tone: 'default' }),
  timed_out: Object.freeze({ label: '已超时', tone: 'error' }),
  blocked: Object.freeze({ label: '前置未就绪', tone: 'warning' }),
  not_proven: Object.freeze({ label: '结果无法证明', tone: 'warning' }),
  missing: Object.freeze({ label: '尚未运行', tone: 'default' }),
  stale: Object.freeze({ label: '旧版本结果', tone: 'warning' }),
})

function assertExactKeys(value, expected, field) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(`${field} must be a plain object`)
  }
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (
    actual.length !== wanted.length ||
    actual.some((key, index) => key !== wanted[index])
  ) {
    throw new Error(`${field} contains unsupported fields`)
  }
  return value
}

function hasControlCharacter(value) {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0)
    return codePoint <= 31 || codePoint === 127
  })
}

function safeText(value, field, { allowEmpty = false, max = 2000 } = {}) {
  if (
    typeof value !== 'string' ||
    (!allowEmpty && value.length < 1) ||
    value.length > max ||
    hasControlCharacter(value)
  ) {
    throw new Error(`${field} is invalid`)
  }
  return value
}

function isIsoDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function normalizeRepository(repository) {
  assertExactKeys(
    repository,
    ['commit', 'dirty', 'fingerprint'],
    'quality gate repository'
  )
  if (
    !COMMIT_PATTERN.test(repository.commit) ||
    typeof repository.dirty !== 'boolean' ||
    !HASH_PATTERN.test(repository.fingerprint)
  ) {
    throw new Error('quality gate repository is invalid')
  }
  return { ...repository }
}

function normalizeStageTiming(stage) {
  assertExactKeys(
    stage,
    ['durationMs', 'finishedAt', 'id', 'label', 'startedAt', 'status'],
    'quality gate stage timing'
  )
  if (
    !/^[a-z][a-z0-9_]{1,63}$/u.test(stage.id) ||
    !STAGE_STATUSES.includes(stage.status) ||
    !isIsoDate(stage.startedAt) ||
    (stage.finishedAt !== null && !isIsoDate(stage.finishedAt)) ||
    (stage.durationMs !== null &&
      (!Number.isSafeInteger(stage.durationMs) || stage.durationMs < 0))
  ) {
    throw new Error('quality gate stage timing is invalid')
  }
  return {
    ...stage,
    label: safeText(stage.label, 'quality gate stage label', { max: 120 }),
  }
}

function normalizeReceipt(receipt) {
  if (receipt === null) return null
  assertExactKeys(
    receipt,
    [
      'bottleneckStageId',
      'durationMs',
      'environmentFingerprint',
      'executed',
      'failed',
      'finishedAt',
      'gitCommit',
      'passed',
      'profile',
      'skipped',
      'stageTimings',
      'status',
      'treeState',
    ],
    'quality gate receipt'
  )
  if (
    !DEV_QUALITY_GATE_PROFILES.includes(receipt.profile) ||
    !['passed', 'failed'].includes(receipt.status) ||
    !COMMIT_PATTERN.test(receipt.gitCommit) ||
    !['clean', 'dirty'].includes(receipt.treeState) ||
    !isIsoDate(receipt.finishedAt) ||
    !HASH_PATTERN.test(receipt.environmentFingerprint) ||
    !Array.isArray(receipt.stageTimings) ||
    !['durationMs', 'executed', 'passed', 'failed', 'skipped'].every(
      (field) => Number.isSafeInteger(receipt[field]) && receipt[field] >= 0
    )
  ) {
    throw new Error('quality gate receipt is invalid')
  }
  return {
    ...receipt,
    stageTimings: receipt.stageTimings.map(normalizeStageTiming),
  }
}

export function normalizeDevQualityGateOperation(operation) {
  assertExactKeys(
    operation,
    [
      'cancelRequestedAt',
      'cleanup',
      'createdAt',
      'finishedAt',
      'firstFailure',
      'id',
      'message',
      'profile',
      'receipt',
      'repository',
      'revision',
      'kind',
      'stage',
      'stageTimings',
      'status',
      'updatedAt',
    ],
    'quality gate operation'
  )
  if (
    operation.kind !== DEV_QUALITY_GATE_OPERATION_KIND ||
    !UUID_PATTERN.test(operation.id) ||
    !DEV_QUALITY_GATE_PROFILES.includes(operation.profile) ||
    !OPERATION_STATUSES.includes(operation.status) ||
    !/^[a-z][a-z0-9_]{1,63}$/u.test(operation.stage) ||
    !Number.isSafeInteger(operation.revision) ||
    operation.revision < 1 ||
    !isIsoDate(operation.createdAt) ||
    !isIsoDate(operation.updatedAt) ||
    (operation.finishedAt !== null && !isIsoDate(operation.finishedAt)) ||
    (operation.cancelRequestedAt !== null &&
      !isIsoDate(operation.cancelRequestedAt)) ||
    !Array.isArray(operation.stageTimings)
  ) {
    throw new Error('quality gate operation is invalid')
  }
  assertExactKeys(operation.cleanup, ['message', 'status'], 'quality cleanup')
  if (
    !['pending', 'complete', 'failed', 'not_required'].includes(
      operation.cleanup.status
    )
  ) {
    throw new Error('quality gate cleanup is invalid')
  }
  return {
    ...operation,
    repository: normalizeRepository(operation.repository),
    message: safeText(operation.message, 'quality gate message'),
    firstFailure: safeText(operation.firstFailure, 'quality gate failure', {
      allowEmpty: true,
    }),
    cleanup: {
      ...operation.cleanup,
      message: safeText(operation.cleanup.message, 'quality cleanup message'),
    },
    stageTimings: operation.stageTimings.map(normalizeStageTiming),
    receipt: normalizeReceipt(operation.receipt),
  }
}

function normalizeProof(proof, profile) {
  assertExactKeys(
    proof,
    ['current', 'profile', 'receipt', 'releaseEligible', 'reused', 'status'],
    'quality gate proof'
  )
  if (
    proof.profile !== profile ||
    !['missing', 'passed', 'failed'].includes(proof.status) ||
    typeof proof.current !== 'boolean' ||
    proof.releaseEligible !== false ||
    typeof proof.reused !== 'boolean'
  ) {
    throw new Error('quality gate proof is invalid')
  }
  return { ...proof, receipt: normalizeReceipt(proof.receipt) }
}

function normalizeProfiles(profiles) {
  assertExactKeys(profiles, DEV_QUALITY_GATE_PROFILES, 'quality profiles')
  return Object.fromEntries(
    DEV_QUALITY_GATE_PROFILES.map((profile) => {
      const definition = profiles[profile]
      assertExactKeys(
        definition,
        ['stages', 'substeps', 'timeoutMs'],
        'quality profile'
      )
      if (
        !Number.isSafeInteger(definition.timeoutMs) ||
        definition.timeoutMs < 1 ||
        !Array.isArray(definition.stages) ||
        definition.stages.length < 1 ||
        definition.stages.length > 32
      ) {
        throw new Error('quality profile is invalid')
      }
      const stageIds = new Set()
      const stages = definition.stages.map((stage) => {
        assertExactKeys(
          stage,
          ['id', 'label', 'parallel'],
          'quality profile stage'
        )
        if (
          !STRUCTURED_ID_PATTERN.test(stage.id) ||
          stageIds.has(stage.id) ||
          typeof stage.parallel !== 'boolean'
        ) {
          throw new Error('quality profile stage is invalid')
        }
        stageIds.add(stage.id)
        return {
          id: stage.id,
          label: safeText(stage.label, 'quality profile stage label', {
            max: 120,
          }),
          parallel: stage.parallel,
        }
      })
      if (
        !definition.substeps ||
        typeof definition.substeps !== 'object' ||
        Array.isArray(definition.substeps) ||
        Object.getPrototypeOf(definition.substeps) !== Object.prototype
      ) {
        throw new Error('quality profile substeps are invalid')
      }
      const substeps = Object.fromEntries(
        Object.entries(definition.substeps).map(([stageId, items]) => {
          if (
            !stageIds.has(stageId) ||
            !Array.isArray(items) ||
            items.length < 1 ||
            items.length > 20
          ) {
            throw new Error('quality profile substeps are invalid')
          }
          const substepIds = new Set()
          return [
            stageId,
            items.map((item) => {
              assertExactKeys(item, ['id', 'label'], 'quality profile substep')
              if (
                !STRUCTURED_ID_PATTERN.test(item.id) ||
                substepIds.has(item.id)
              ) {
                throw new Error('quality profile substep is invalid')
              }
              substepIds.add(item.id)
              return {
                id: item.id,
                label: safeText(item.label, 'quality profile substep label', {
                  max: 120,
                }),
              }
            }),
          ]
        })
      )
      return [
        profile,
        {
          timeoutMs: definition.timeoutMs,
          stages,
          substeps,
        },
      ]
    })
  )
}

function validateBrowserEnvironment(data) {
  assertExactKeys(data, [
    'playwrightVersion', 'chromiumVersion', 'installedPlaywright', 'installedChrome',
    'chromiumRun', 'chromeRun',
  ], 'browser environment')
  const version = (value) => typeof value === 'string' && /^\d{1,5}(?:\.\d{1,6}){2,3}$/u.test(value)
  if (!version(data.playwrightVersion) || !version(data.chromiumVersion) ||
    ![data.installedPlaywright, data.installedChrome].every((value) => value === null || version(value))) {
    throw new Error('browser environment version is invalid')
  }
  for (const run of [data.chromiumRun, data.chromeRun]) {
    if (run === null || run === 'invalid') continue
    assertExactKeys(run, [
      'browserVersion', 'playwrightVersion', 'recordedAt', 'selectedCount', 'passed', 'failed',
    ], 'browser run')
    const executed = run.passed + run.failed
    if (!version(run.browserVersion) || !version(run.playwrightVersion) ||
      !isIsoDate(run.recordedAt) || new Date(run.recordedAt).toISOString() !== run.recordedAt ||
      ![run.selectedCount, run.passed, run.failed].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      executed < 1 || executed > run.selectedCount) throw new Error('browser run is invalid')
  }
}

export function normalizeDevQualityGateSummary(summary) {
  // 前端热更新时，已运行的 ERP 开发进程可能仍按旧摘要响应。缺字段时单独提示服务版本。
  const hasBrowserEnvironment = Object.hasOwn(summary, 'browserEnvironment')
  assertExactKeys(
    summary,
    [
      ...(hasBrowserEnvironment ? ['browserEnvironment'] : []),
      'busy',
      'currentOperation',
      'environment',
      'generatedAt',
      'operations',
      'profiles',
      'proofs',
      'repository',
      'kind',
      'status',
    ],
    'quality gate summary'
  )
  if (
    summary.kind !== 'plush.dev-quality-gates-summary' ||
    !isIsoDate(summary.generatedAt) ||
    !Array.isArray(summary.operations)
  ) {
    throw new Error('quality gate summary is invalid')
  }
  if (hasBrowserEnvironment) validateBrowserEnvironment(summary.browserEnvironment)
  assertExactKeys(
    summary.environment,
    ['disposableDatabaseReady', 'message'],
    'quality environment'
  )
  assertExactKeys(summary.proofs, DEV_QUALITY_GATE_PROFILES, 'quality proofs')
  assertExactKeys(
    summary.status,
    [
      'description',
      'notProven',
      'recommendation',
      'releaseEligible',
      'title',
      'tone',
    ],
    'quality status'
  )
  if (summary.status.releaseEligible !== false) throw new Error('local diagnostics cannot authorize release')
  const operations = summary.operations.map(normalizeDevQualityGateOperation)
  const currentOperation = summary.currentOperation
    ? normalizeDevQualityGateOperation(summary.currentOperation)
    : null
  if (
    currentOperation &&
    !operations.some((operation) => operation.id === currentOperation.id)
  ) {
    throw new Error('quality current operation is inconsistent')
  }
  return {
    ...summary,
    repository: normalizeRepository(summary.repository),
    environment: {
      disposableDatabaseReady: Boolean(
        summary.environment.disposableDatabaseReady
      ),
      message: safeText(summary.environment.message, 'quality environment'),
    },
    busy: normalizeQaBusy(summary.busy),
    profiles: normalizeProfiles(summary.profiles),
    operations,
    currentOperation,
    proofs: Object.fromEntries(
      DEV_QUALITY_GATE_PROFILES.map((profile) => [
        profile,
        normalizeProof(summary.proofs[profile], profile),
      ])
    ),
    status: {
      tone: ['success', 'info', 'warning', 'error'].includes(
        summary.status.tone
      )
        ? summary.status.tone
        : 'warning',
      title: safeText(summary.status.title, 'quality status title'),
      description: safeText(
        summary.status.description,
        'quality status description'
      ),
      recommendation: safeText(
        summary.status.recommendation,
        'quality recommendation'
      ),
      notProven: Array.isArray(summary.status.notProven)
        ? summary.status.notProven.map((item) =>
            safeText(item, 'quality not proven item')
          )
        : [],
    },
  }
}

function normalizeStatistics(statistics) {
  assertExactKeys(
    statistics,
    [
      'enoughSamples',
      'environmentFingerprint',
      'medianDurationMs',
      'sampleCount',
      'slowerDurationMs',
      'treeState',
    ],
    'quality statistics'
  )
  return { ...statistics }
}

export function normalizeDevQualityGateGovernance(value) {
  assertExactKeys(
    value,
    ['changedCount', 'complexity', 'filter', 'q', 'rows', 'kind'],
    'quality governance'
  )
  if (
    value.kind !== 'plush.quality-gate-governance' ||
    !DEV_QUALITY_GATE_GOVERNANCE_FILTERS.includes(value.filter) ||
    !Number.isSafeInteger(value.changedCount) ||
    value.changedCount < 0 ||
    !Array.isArray(value.rows) ||
    !Array.isArray(value.complexity)
  ) {
    throw new Error('quality governance is invalid')
  }
  return {
    ...value,
    rows: value.rows.map((row) => ({
      ...row,
      label: safeText(row.label, 'gate label'),
      prevents: safeText(row.prevents, 'gate risk'),
      trigger: safeText(row.trigger, 'gate trigger'),
      advice: safeText(row.advice, 'gate advice'),
      statistics: normalizeStatistics(row.statistics),
      sources: Array.isArray(row.sources)
        ? row.sources.map((source) => safeText(source, 'gate source'))
        : [],
    })),
    complexity: value.complexity.map((item) => ({
      ...item,
      signal: safeText(item.signal, 'complexity signal'),
      detail: safeText(item.detail, 'complexity detail'),
      recommendation: safeText(
        item.recommendation,
        'complexity recommendation'
      ),
    })),
  }
}

export function normalizeDevQualityGateGaps(value) {
  assertExactKeys(
    value,
    [
      'affectedScopes',
      'boundaries',
      'categories',
      'changedCount',
      'localGate',
      'matched',
      'maxAffectedScope',
      'range',
      'risk',
      'kind',
    ],
    'quality gaps'
  )
  if (
    value.kind !== 'plush.quality-gate-gap-analysis' ||
    !DEV_QUALITY_GATE_GAP_RANGES.includes(value.range) ||
    !DEV_QUALITY_GATE_GAP_RISKS.includes(value.risk) ||
    !Array.isArray(value.affectedScopes) ||
    value.affectedScopes.length < 1 ||
    !value.affectedScopes.every((scope) =>
      AFFECTED_SCOPE_PATTERN.test(scope)
    ) ||
    !AFFECTED_SCOPE_PATTERN.test(value.maxAffectedScope) ||
    value.affectedScopes.at(-1) !== value.maxAffectedScope ||
    !LOCAL_GATE_VALUES.includes(value.localGate) ||
    !Array.isArray(value.categories) ||
    !Array.isArray(value.boundaries)
  ) {
    throw new Error('quality gaps are invalid')
  }
  return {
    ...value,
    affectedScopes: [...value.affectedScopes],
    categories: value.categories.map((category) => ({
      ...category,
      label: safeText(category.label, 'gap label'),
      risk: safeText(category.risk, 'gap risk'),
      gateResults: Array.isArray(category.gateResults)
        ? category.gateResults.map((result) => ({
            ...result,
            label: safeText(result.label, 'gap gate label'),
          }))
        : [],
      evidence: Array.isArray(category.evidence)
        ? category.evidence.map((item) => safeText(item, 'gap evidence'))
        : [],
    })),
    boundaries: value.boundaries.map((item) => safeText(item, 'gap boundary')),
  }
}

export function parseQualityGateSearch(search, { operationIds = null } = {}) {
  const params =
    search instanceof URLSearchParams
      ? new URLSearchParams(search)
      : new URLSearchParams(String(search || '').replace(/^\?/u, ''))
  const issues = []
  let canonicalSearch = ''
  const keys = [...new Set(params.keys())]
  for (const key of keys) {
    if (!Object.values(QUERY_KEYS).includes(key)) {
      issues.push(`不支持参数“${key}”`)
    }
    if (params.getAll(key).length > 1) {
      issues.push(`参数“${key}”重复出现`)
    }
  }
  if (params.size === 1 && params.get(QUERY_KEYS.view) === 'server') {
    params.set(QUERY_KEYS.view, DEFAULT_VIEW)
    canonicalSearch = `?${params.toString()}`
  }
  const requestedView = params.get(QUERY_KEYS.view) || DEFAULT_VIEW
  const view = VIEW_KEYS.includes(requestedView) ? requestedView : DEFAULT_VIEW
  if (!VIEW_KEYS.includes(requestedView)) {
    issues.push('当前视图不存在或已经过期')
  }
  const allowed = new Set(VIEW_QUERY_KEYS[view])
  for (const key of keys) {
    if (Object.values(QUERY_KEYS).includes(key) && !allowed.has(key)) {
      issues.push(`参数“${key}”不属于当前视图`)
    }
  }
  const values = { view }
  if (view === 'run') {
    const profile = params.get(QUERY_KEYS.profile) || ''
    const operation = params.get(QUERY_KEYS.operation) || ''
    if (profile && !DEV_QUALITY_GATE_PROFILES.includes(profile)) {
      issues.push('门禁类型只能是完整门禁或严格门禁')
    }
    if (operation && !UUID_PATTERN.test(operation)) {
      issues.push('运行记录标识无效或已经过期')
    } else if (
      operation &&
      Array.isArray(operationIds) &&
      !operationIds.includes(operation)
    ) {
      issues.push('运行记录不存在或已经过期')
    }
    values.profile = profile
    values.operation = operation
  } else if (view === 'governance' || view === 'checks') {
    const requestedGuide = params.get(QUERY_KEYS.guide)
    let guide = requestedGuide || 'catalog'
    if (requestedGuide === 'tests' || requestedGuide === 'review') {
      guide = requestedGuide === 'tests' ? 'catalog' : 'flows'
      params.set(QUERY_KEYS.guide, guide)
      canonicalSearch = `?${params.toString()}`
    }
    if (!QUALITY_GATE_RULE_VIEWS.some((item) => item.value === guide)) issues.push('门禁规则内容不存在或已经过期')
    if (view === 'governance') values.guide = guide
    const q = params.get(QUERY_KEYS.q) || ''
    const catalog = view === 'governance'
    const filter = params.get(QUERY_KEYS.filter) || (catalog ? 'all' : 'relevant')
    if (q.length > 80 || hasControlCharacter(q)) {
      issues.push('搜索内容过长或包含无效字符')
    }
    if (catalog ? !RULE_FILTERS.some((item) => item.value === filter) : !DEV_QUALITY_GATE_GOVERNANCE_FILTERS.includes(filter)) {
      issues.push('门禁筛选条件无效或已经过期')
    }
    values.q = q
    values.filter = filter
  } else if (view === 'gaps') {
    const range = params.get(QUERY_KEYS.range) || 'current'
    const risk = params.get(QUERY_KEYS.risk) || 'all'
    if (!DEV_QUALITY_GATE_GAP_RANGES.includes(range)) {
      issues.push('改动范围无效或已经过期')
    }
    if (!DEV_QUALITY_GATE_GAP_RISKS.includes(risk)) {
      issues.push('风险筛选无效或已经过期')
    }
    values.range = range
    values.risk = risk
  }
  return Object.freeze({
    valid: issues.length === 0,
    canonicalMissingView: !params.has(QUERY_KEYS.view),
    ...(canonicalSearch && issues.length === 0 ? { canonicalSearch } : {}),
    issues: Object.freeze([...new Set(issues)]),
    view,
    values: Object.freeze(values),
  })
}

export function buildQualityGateViewSearch(view, values = {}) {
  if (!VIEW_KEYS.includes(view)) throw new Error('质量门禁视图无效')
  const params = new URLSearchParams({ view })
  for (const key of VIEW_QUERY_KEYS[view]) {
    if (key === 'view' || values[key] === undefined || values[key] === '') {
      continue
    }
    params.set(key, String(values[key]))
  }
  const parsed = parseQualityGateSearch(params)
  if (!parsed.valid) throw new Error('质量门禁视图参数无效')
  return parsed.canonicalSearch || `?${params.toString()}`
}

export function getQualityGateStatusMeta(status) {
  return STATUS_META[status] || STATUS_META.not_proven
}

export function getQualityGateStageLabel(stage, registeredStages = []) {
  if (!stage || !Array.isArray(registeredStages)) return '未登记阶段'
  const registered = registeredStages.find((item) => item?.id === stage.id)
  return typeof registered?.label === 'string' && registered.label
    ? registered.label
    : '未登记阶段'
}

function matchingStageSuffixLength(leftStages, rightStages) {
  let matched = 0
  const limit = Math.min(leftStages.length, rightStages.length)
  while (
    matched < limit &&
    leftStages[leftStages.length - matched - 1]?.id ===
      rightStages[rightStages.length - matched - 1]?.id
  ) {
    matched += 1
  }
  return matched
}

export function getQualityGateFlowSegments(profiles, profile) {
  if (!DEV_QUALITY_GATE_PROFILES.includes(profile)) return []
  const stages = Array.isArray(profiles?.[profile]?.stages)
    ? profiles[profile].stages
    : []
  if (stages.length === 0) return []

  if (profile === 'full') {
    const strictStages = Array.isArray(profiles?.strict?.stages)
      ? profiles.strict.stages
      : []
    const shared =
      matchingStageSuffixLength(strictStages, stages) === stages.length
    return [
      {
        id: 'full-core',
        label: shared ? '完整门禁共用主路径' : '完整门禁主路径',
        scopeLabel: shared ? 'full / strict 共用' : '仅 full',
        stages: [...stages],
      },
    ]
  }

  const fullStages = Array.isArray(profiles?.full?.stages)
    ? profiles.full.stages
    : []
  const sharedCount = matchingStageSuffixLength(stages, fullStages)
  const specificCount = stages.length - sharedCount
  const segments = []
  if (specificCount > 0) {
    segments.push({
      id: 'strict-extra',
      label: '严格门禁附加检查',
      scopeLabel: '仅 strict',
      stages: stages.slice(0, specificCount),
    })
  }
  if (sharedCount > 0) {
    segments.push({
      id: 'full-core',
      label: '完整门禁共用主路径',
      scopeLabel: 'full / strict 共用',
      stages: stages.slice(specificCount),
    })
  }
  if (segments.length === 0) {
    segments.push({
      id: 'strict-core',
      label: '严格门禁主路径',
      scopeLabel: '仅 strict',
      stages: [...stages],
    })
  }
  return segments
}

export function buildQualityGateCoverageMatrix(categories) {
  const source = Array.isArray(categories) ? categories : []
  const gates = []
  const gateKeys = new Set()
  for (const category of source) {
    for (const result of category.gateResults || []) {
      if (gateKeys.has(result.gateKey)) continue
      gateKeys.add(result.gateKey)
      gates.push({ key: result.gateKey, label: result.label })
    }
  }
  return {
    gates,
    rows: source.map((category) => {
      const results = new Map(
        (category.gateResults || []).map((result) => [result.gateKey, result])
      )
      return {
        key: category.key,
        label: category.label,
        highRisk: Boolean(category.highRisk),
        cells: gates.map((gate) => ({
          gateKey: gate.key,
          status: results.get(gate.key)?.status || 'not_applicable',
        })),
      }
    }),
  }
}

export function formatQualityGateDuration(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return '尚无可用耗时记录'
  if (durationMs > 0 && durationMs < 1000) return `${durationMs} 毫秒`
  const totalSeconds = Math.floor(durationMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [
    hours ? `${hours} 小时` : '',
    minutes ? `${minutes} 分` : '',
    `${seconds} 秒`,
  ]
    .filter(Boolean)
    .join(' ')
}

function operationMatchesCurrentRepository(operation, repository) {
  return Boolean(
    operation?.repository?.commit === repository?.commit &&
    operation?.repository?.dirty === repository?.dirty &&
    operation?.repository?.fingerprint === repository?.fingerprint
  )
}

function projectHistoricalQualityGateOperation(operation) {
  return {
    ...operation,
    displayContext: 'history',
    message:
      '这是旧版本的历史运行记录，不代表当前版本；请以当前仓库身份的正式回执为准。',
  }
}

export function projectCurrentQualityGateProof(summary, profile) {
  if (!DEV_QUALITY_GATE_PROFILES.includes(profile)) return null
  const proof = summary?.proofs?.[profile]
  const receipt = proof?.receipt
  if (!proof?.current || !receipt) return null
  const { finishedAt } = receipt
  const startedAt = new Date(
    Math.max(0, Date.parse(finishedAt) - receipt.durationMs)
  ).toISOString()
  const failedStage = receipt.stageTimings.find(
    (stage) => stage.status === 'failed'
  )
  return {
    kind: DEV_QUALITY_GATE_OPERATION_KIND,
    id: `current-proof-${profile}`,
    profile,
    repository: summary.repository,
    status: receipt.status,
    stage:
      failedStage?.id || receipt.stageTimings.at(-1)?.id || 'formal_receipt',
    stageTimings: receipt.stageTimings,
    receipt,
    cleanup: {
      status: 'complete',
      message: '当前版本正式回执已完成门禁终态与一次性数据库清理证明',
    },
    firstFailure: failedStage ? `${failedStage.label}未通过` : '',
    cancelRequestedAt: null,
    revision: 1,
    createdAt: startedAt,
    updatedAt: finishedAt,
    finishedAt,
    message:
      receipt.status === 'passed'
        ? '当前版本的正式验证回执已通过，并与当前仓库身份一致。'
        : '当前版本的正式验证回执未通过，请先修复失败阶段。',
    displayContext: 'current-proof',
    proofOnly: true,
  }
}

export function selectDisplayedQualityGateOperation(
  summary,
  { operationId = '', profile = '' } = {}
) {
  if (!summary) return null
  if (summary.currentOperation) {
    return { ...summary.currentOperation, displayContext: 'active' }
  }
  const operations = Array.isArray(summary.operations) ? summary.operations : []
  if (operationId) {
    const selected = operations.find(
      (operation) => operation.id === operationId
    )
    if (!selected) return null
    return operationMatchesCurrentRepository(selected, summary.repository)
      ? { ...selected, displayContext: 'current-operation' }
      : projectHistoricalQualityGateOperation(selected)
  }
  const profiles = profile ? [profile] : ['strict', 'full']
  for (const candidateProfile of profiles) {
    if (!DEV_QUALITY_GATE_PROFILES.includes(candidateProfile)) continue
    const currentOperation = operations.find(
      (operation) =>
        operation.profile === candidateProfile &&
        operationMatchesCurrentRepository(operation, summary.repository)
    )
    if (currentOperation) {
      return { ...currentOperation, displayContext: 'current-operation' }
    }
    const proof = projectCurrentQualityGateProof(summary, candidateProfile)
    if (proof) return proof
  }
  const historical = profile
    ? operations.find((operation) => operation.profile === profile)
    : operations[0]
  return historical ? projectHistoricalQualityGateOperation(historical) : null
}

export function createDevQualityGateClient({
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = 30_000,
} = {}) {
  const requestJson = (url, options) => requestWorkbenchJson(fetchImpl, url, {
    ...options, timeoutMs, failureMessage: '质量门禁接口暂时不可用',
  })
  return {
    async summary({ signal } = {}) {
      const payload = await requestJson(DEV_QUALITY_GATE_API_PATH, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        credentials: 'same-origin',
        signal,
      })
      return normalizeDevQualityGateSummary(payload)
    },
    async governance({ filter = 'relevant', q = '', signal } = {}) {
      const query = new URLSearchParams({ filter })
      if (q) query.set('q', q)
      const payload = await requestJson(
        `${DEV_QUALITY_GATE_GOVERNANCE_API_PATH}?${query.toString()}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          credentials: 'same-origin',
          signal,
        }
      )
      return normalizeDevQualityGateGovernance(payload)
    },
    async gaps({ range = 'current', risk = 'all', signal } = {}) {
      const query = new URLSearchParams({ range, risk })
      const payload = await requestJson(
        `${DEV_QUALITY_GATE_GAPS_API_PATH}?${query.toString()}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          credentials: 'same-origin',
          signal,
        }
      )
      return normalizeDevQualityGateGaps(payload)
    },
  }
}
