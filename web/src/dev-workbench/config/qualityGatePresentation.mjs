import { DEV_DOCS_ROUTE } from './devDocs.mjs'
import {
  DEV_QUALITY_GATE_ACTIVE_STATUSES,
  formatQualityGateDuration,
  getQualityGateFlowSegments,
  getQualityGateStageLabel,
} from './devQualityGates.mjs'

export const SOURCE_PATH = 'scripts/qa/README.md'

export const SECURITY_GUIDE_HREF = `${DEV_DOCS_ROUTE}?path=${encodeURIComponent('docs/engineering/security/应用安全与验证边界.md')}`

const PROFILE_LABELS = Object.freeze({
  full: '本机完整诊断',
  strict: '本机严格诊断',
})

export function getQualityGateProfileLabel(profile, standalone = false) {
  if (!Object.hasOwn(PROFILE_LABELS, profile)) return '未登记门禁'
  return standalone
    ? `服务端${profile === 'full' ? '完整' : '严格'}诊断`
    : PROFILE_LABELS[profile]
}

export const STAGE_STATUS = Object.freeze({
  pending: Object.freeze({ label: '等待运行', color: 'default' }),
  running: Object.freeze({ label: '正在运行', color: 'processing' }),
  passed: Object.freeze({ label: '已通过', color: 'success' }),
  failed: Object.freeze({ label: '未通过', color: 'error' }),
  not_run: Object.freeze({ label: '未执行', color: 'default' }),
})

export const GOVERNANCE_FILTER_OPTIONS = Object.freeze([
  Object.freeze({ label: '与当前改动有关', value: 'relevant' }),
  Object.freeze({ label: '需要关注', value: 'attention' }),
  Object.freeze({ label: '全部门禁', value: 'all' }),
])

export const GAP_RANGE_OPTIONS = Object.freeze([
  Object.freeze({ label: '当前改动', value: 'current' }),
  Object.freeze({ label: '已暂存改动', value: 'staged' }),
])

export const GAP_RISK_OPTIONS = Object.freeze([
  Object.freeze({ label: '全部风险', value: 'all' }),
  Object.freeze({ label: '只看高风险', value: 'high' }),
])

export const COVERAGE_STATUS = Object.freeze({
  current: Object.freeze({ label: '✓ 当前有效', tone: 'success' }),
  stale: Object.freeze({ label: '△ 待复验', tone: 'warning' }),
  missing: Object.freeze({ label: '— 缺回执', tone: 'missing' }),
  not_applicable: Object.freeze({ label: '· 不适用', tone: 'neutral' }),
})

export const MANAGED_DATABASE_STEPS = Object.freeze([
  '优先核对是否已登记可用的本机隔离数据库环境。',
  '未登记时，为本次 operation 创建专用 PostgreSQL 运行环境。',
  '在选定环境中运行同一套正式 full 或 strict runner。',
  '无论通过、失败或取消，都精确清理本次进程与数据库资源。',
  '只有正式回执和清理读回都能证明时，operation 才能报告终态。',
])

export const MANAGED_DATABASE_FLOW = String.raw`flowchart LR
  START["发起 full 或 strict"] --> READY{"已有登记的本机隔离环境？"}
  READY -->|"有"| REGISTERED["使用已登记环境"]
  READY -->|"没有"| MANAGED["创建本次专用 PostgreSQL"]
  REGISTERED --> RUNNER["运行同一正式门禁"]
  MANAGED --> RUNNER
  RUNNER --> CLEANUP["精确清理本次资源并读回"]
  CLEANUP --> PROVEN{"回执与清理都可证明？"}
  PROVEN -->|"是"| TERMINAL["报告正式终态"]
  PROVEN unproven@-.->|"否"| CLOSED(["失败关闭，不报告通过"])
  class CLOSED diagramBranchTerminal
  class unproven diagramWarningWire`

export function shortCommit(commit) {
  return typeof commit === 'string' && commit.length >= 12
    ? commit.slice(0, 12)
    : '尚未证明'
}

export function operationDuration(operation, nowMs = Date.now()) {
  if (!operation) return null
  if (operation.receipt?.durationMs !== undefined) {
    return operation.receipt.durationMs
  }
  const startedAt = Date.parse(operation.createdAt)
  const finishedAt = operation.finishedAt
    ? Date.parse(operation.finishedAt)
    : nowMs
  if (!Number.isFinite(startedAt) || !Number.isFinite(finishedAt)) return null
  return Math.max(0, finishedAt - startedAt)
}

function comparableDurations(summary, profile) {
  const operations = Array.isArray(summary?.operations)
    ? summary.operations
    : []
  const candidates = operations.filter(
    (operation) =>
      operation.profile === profile &&
      operation.status === 'passed' &&
      operation.repository?.dirty === summary?.repository?.dirty &&
      operation.receipt?.status === 'passed' &&
      Number.isFinite(operation.receipt.durationMs)
  )
  const environmentFingerprint =
    candidates[0]?.receipt?.environmentFingerprint || ''
  return candidates
    .filter(
      (operation) =>
        operation.receipt.environmentFingerprint === environmentFingerprint
    )
    .map((operation) => operation.receipt.durationMs)
    .sort((left, right) => left - right)
}

export function estimatedRemaining(summary, operation) {
  if (!operation) return '尚未运行'
  if (!DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status)) {
    return operation.status === 'passed' ? '已完成' : '已结束'
  }
  const durations = comparableDurations(summary, operation.profile)
  if (durations.length < 3) return '暂无法估计'
  const median = durations[Math.floor((durations.length - 1) / 2)]
  return formatQualityGateDuration(
    Math.max(0, median - operationDuration(operation))
  )
}

export function deriveStages(summary, operation) {
  if (!operation) return []
  const definition = summary?.profiles?.[operation.profile]
  const expected = definition?.stages || []
  const substeps = definition?.substeps || {}
  const actual = new Map(
    (operation.stageTimings || []).map((stage) => [stage.id, stage])
  )
  const stages = expected.map((stage) => ({
    ...stage,
    status: 'pending',
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    ...actual.get(stage.id),
    label: getQualityGateStageLabel(stage, expected),
    substeps: substeps[stage.id] || [],
  }))
  for (const stage of operation.stageTimings || []) {
    if (!stages.some((item) => item.id === stage.id)) {
      stages.push({
        ...stage,
        label: getQualityGateStageLabel(stage, expected),
        parallel: false,
        substeps: [],
      })
    }
  }
  return stages
}

export function completedStageCount(stages) {
  return stages.filter(({ status }) => ['passed', 'failed'].includes(status)).length
}

export function stageProgress(stages) {
  if (stages.length === 0) return 0
  const completed = completedStageCount(stages)
  return Math.round((completed / stages.length) * 100)
}

export function flowStageStatus(stage, operation) {
  if (stage.status !== 'pending' || !operation) return stage.status
  return DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status)
    ? 'pending'
    : 'not_run'
}

export function flowGroups(summary, profile, stages) {
  const definitions = getQualityGateFlowSegments(summary?.profiles, profile)
  const actual = new Map(stages.map((stage) => [stage.id, stage]))
  const knownIds = new Set()
  const groups = definitions
    .map((segment) => {
      const segmentStages = segment.stages
        .map((stage) => {
          knownIds.add(stage.id)
          return actual.get(stage.id)
        })
        .filter(Boolean)
      return { ...segment, stages: segmentStages }
    })
    .filter((segment) => segment.stages.length > 0)
  const unregistered = stages.filter((stage) => !knownIds.has(stage.id))
  if (unregistered.length > 0) {
    groups.push({
      id: 'unregistered-runtime',
      label: '未登记运行阶段',
      scopeLabel: '需要核对',
      stages: unregistered,
    })
  }
  return groups
}

export function terminalEvidence(operation) {
  const active = Boolean(
    operation && DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status)
  )
  const receipt = !operation
    ? { status: 'pending', label: '运行后生成' }
    : operation.receipt?.status === 'passed'
      ? { status: 'passed', label: '已取得通过回执' }
      : operation.receipt?.status === 'failed'
        ? { status: 'failed', label: '已取得失败回执' }
        : active
          ? { status: 'pending', label: '等待门禁终态' }
          : { status: 'not_run', label: '未取得正式回执' }
  const cleanup = !operation
    ? { status: 'pending', label: '运行后读回' }
    : operation.cleanup?.status === 'complete'
      ? { status: 'passed', label: '已完成清理读回' }
      : operation.cleanup?.status === 'not_required'
        ? { status: 'passed', label: '无需页面管理的清理' }
        : operation.cleanup?.status === 'failed'
          ? { status: 'failed', label: '清理读回未通过' }
          : active
            ? { status: 'pending', label: '等待运行结束' }
            : { status: 'not_run', label: '清理状态尚未证明' }
  return { receipt, cleanup }
}

export function longestStageId(stages) {
  return stages.reduce(
    (longest, stage) =>
      (stage.durationMs || 0) > (longest?.durationMs || 0) ? stage : longest,
    null
  )?.id
}

export function currentStageLabel(stages, operation) {
  if (operation?.status === 'passed') return '全部完成'
  if (
    operation &&
    !DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status)
  ) {
    return stages.find((stage) => stage.status === 'failed')?.label || '已结束'
  }
  return (
    stages.find((stage) => stage.status === 'running')?.label ||
    stages.find((stage) => stage.status === 'failed')?.label ||
    stages.filter((stage) => stage.status !== 'pending').at(-1)?.label ||
    '正在准备'
  )
}

export function operationUpdateAction(operation) {
  return operation?.finishedAt ? '完成于' : '更新于'
}

// 与测试策略的受影响范围对应。计数来自选测计划，不能推断执行次数或覆盖率。
const selectionLabels = {
  T0: '静态检查',
  T1: '文档与边界',
  T2: '数据结构与迁移',
  T3: '领域逻辑',
  T4: '接口与权限',
  T5: '页面与浏览器',
  T6: '配置与导入',
  T7: '业务集成',
  T8: '发布与恢复',
  LOCAL_FULL: '本地完整门禁',
}

export function plannedChecks(plan) {
  const scopes = new Set([...plan.affectedScopes, ...plan.commands.map(({ scope }) => scope), ...plan.followUps.map(({ scope }) => scope)])
  return Array.from(scopes, (key) => ({
    key,
    label: selectionLabels[key],
    checks: plan.commands.filter(({ scope }) => scope === key).length,
    reviews: plan.followUps.filter(({ scope }) => scope === key).length,
  }))
}

// 选测只描述范围。源码身份或读取状态不同的诊断不能转成当前结论。
export function diagnosticVerdict({ summary, operation, plan, failed, pending, planFailed }) {
  const identity = summary?.repository
  const aligned = Boolean(identity && plan && ['commit', 'fingerprint', 'dirty'].every((key) => plan.repository[key] === identity[key]))
  const currentPlan = aligned && !pending && !failed && !planFailed ? plan : null
  const current = operation?.displayContext === 'current-operation' || operation?.displayContext === 'current-proof'
  const running = operation && DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(operation.status)
  const state = (title, advice, tone = 'default') => ({ title, advice, tone, plan: currentPlan })
  if (failed) return state('当前状态未核实', '下方记录仅供追溯。', 'error')
  if (!summary || pending) return state('正在核对本次改动', '匹配工作区、验证范围和已有回执。', 'processing')
  if (running) return state('诊断进行中', '自动跟踪进度，结束后更新结果。', 'processing')
  if (plan && !aligned) return state('工作区已变化', '选测计划与诊断版本不一致，需重新核对。', 'warning')
  if (current && operation.status === 'failed') return state('本次诊断未通过', operation.firstFailure || '先排查失败阶段。', 'error')
  if (current && terminalEvidence(operation).cleanup.status === 'failed') return state('清理未完成', '优先核实隔离资源回收情况。', 'error')
  if (current && operation.status === 'passed' && operation.receipt?.status === 'passed' && terminalEvidence(operation).cleanup.status === 'passed') {
    return state('当前版本已有通过回执', '相同范围无需重跑，交付状态单独核实。', 'success')
  }
  if (current) return state('本次结果未证明', operation.firstFailure || '未取得完整的通过回执和清理结果。', 'warning')
  if (planFailed) return state('选测范围读取失败', '保留已有诊断，重读后再判断。', 'warning')
  if (!plan) return state('正在匹配检查范围', '读取已有记录，不启动测试。', 'processing')
  if (summary.busy?.active) return state('其他验证进行中', '同一执行通道暂不重复安排。', 'processing')
  if (!plan.changedCount) return state('当前没有待验证改动', '提交结果以对应流水线为准。')
  if (!summary.environment?.disposableDatabaseReady) return state('隔离环境未就绪', '涉及数据库的诊断暂时受阻。', 'warning')
  return plan.localGate === 'full'
    ? state('涉及完整验证', '如需执行完整诊断，Codex 会在会话中单独请求授权。', 'warning')
    : state('已按改动选测', '选测计划仅说明范围，结果以当前版本的回执为准。', 'processing')
}
