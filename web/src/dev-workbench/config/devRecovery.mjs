import { DELIVERY_ISSUE, deliveryVersionsUnavailable } from './devDelivery.mjs'

export const DEV_DRILL_RECOVERY_SOURCE_PATH =
  'docs/engineering/security/运维安全与勒索恢复.md'

const SECURITY_CHECKS = Object.freeze([
  Object.freeze({
    key: 'application',
    title: '应用与依赖安全',
    evidence: '本页尚未接入与当前运行版本绑定的安全审计回执。',
    actionLabel: '核对审计与依赖',
    next: '核对应用审计、秘密检查和依赖检查的范围及未完成项。',
    guidePath: DEV_DRILL_RECOVERY_SOURCE_PATH,
    guideAnchor: 'application-security',
  }),
  Object.freeze({
    key: 'access',
    title: '入口与运维身份',
    evidence: '本页尚未接入端口暴露、访问限制及运维多因素认证的核验回执。',
    actionLabel: '核对入口与身份',
    next: '核对数据库、附件存储、远程管理入口和特权身份隔离。',
    guidePath: DEV_DRILL_RECOVERY_SOURCE_PATH,
    guideAnchor: 'access-boundary',
  }),
  Object.freeze({
    key: 'monitoring',
    title: '账号与异常监测',
    evidence: '尚未接入登录、权限变更及异常下载的告警证据。',
    actionLabel: '核对日志与告警',
    next: '核对账号与会话控制、主机外日志及告警是否能通知到人。',
    guidePath: DEV_DRILL_RECOVERY_SOURCE_PATH,
    guideAnchor: 'security-monitoring',
  }),
  Object.freeze({
    key: 'backup',
    title: '备份隔离与完整恢复',
    evidence: '数据库与附件的共同恢复点、备份隔离及删除权限尚未核验。',
    actionLabel: '核对隔离备份与恢复',
    next: '核对配套附件、离线或不可变副本，并在隔离目标恢复验证。',
    guidePath: DEV_DRILL_RECOVERY_SOURCE_PATH,
    guideAnchor: 'ransomware-backup',
  }),
])

export const DEV_DRILL_PRIORITIES = Object.freeze({
  p0: 'P0',
  p1: 'P1',
  p2: 'P2',
})

export const DEV_DRILL_RECOVERY_CATALOG = Object.freeze([
  Object.freeze({
    key: 'target-readiness',
    priority: DEV_DRILL_PRIORITIES.p0,
    title: '目标身份、容量与健康核验',
    objective: '检查服务器、磁盘空间、运行版本和公网入口是否正常。',
    nextStep: '核对目标服务器、可用空间和服务状态，再刷新只读核验。',
    cadence: '每次发布前自动执行；每月再人工抽查一次',
    trigger: '服务器迁移、网络、证书、Compose 或 Provider 变化后立即执行',
    risk: 'read_only',
    surface: 'refresh',
    evidence: Object.freeze([
      '目标身份与可用空间',
      'Server / Web exact SHA',
      'health / ready 与公网入口',
      '备份、归档与 migration 锁工具状态',
    ]),
    boundary: '只读；不创建备份、不切换版本、不修改目标。',
  }),
  Object.freeze({
    key: 'same-sha-idempotency',
    priority: DEV_DRILL_PRIORITIES.p0,
    title: '相同 SHA 幂等与缓存核验',
    objective: '确认重复部署同一版本时，不会重复构建、传输或写入服务器。',
    nextStep: '核对当前版本和缓存。获授权后重复请求部署同一版本，确认未重复写入且服务正常。',
    cadence: '发布链路或缓存合同变化后；稳定期每月一次',
    trigger:
      '制品缓存、传输、Docker load 或显式版本提升（Explicit Promotion）脚本变化',
    risk: 'controlled_target',
    surface: 'version_center',
    evidence: Object.freeze([
      'exact SHA 已是当前版本',
      'no-target-write 幂等回执',
      '缓存命中依据与避免传输字节',
      '仍执行的 health / ready / 公网读回',
    ]),
    boundary:
      '只选择当前已运行的 exact SHA；身份不一致时不得把普通部署冒充幂等演练。',
  }),
  Object.freeze({
    key: 'rollback-forward',
    priority: DEV_DRILL_PRIORITIES.p0,
    title: '兼容回滚与再前滚',
    objective: '确认新版出现问题时能退回兼容的旧版，再安全地切回当前版本。',
    nextStep: '先核对旧版与数据库的兼容性和回切方案。获授权后分两次核验切换结果。',
    cadence: '正式生产启用前、migration 合同变化后；稳定期每季度一次',
    trigger: '回滚资格、缓存、Compose、公网切换或 migration 规则变化',
    risk: 'controlled_target',
    surface: 'version_center',
    evidence: Object.freeze([
      '回滚 manifest 与 digest',
      'migration sequence 兼容资格',
      '缓存命中与未重复传输',
      '回滚后及再前滚后的 health / ready / 公网 SHA',
    ]),
    boundary:
      '只允许已登记且兼容的不可变版本；不自动 down migration，不覆盖新数据。',
  }),
  Object.freeze({
    key: 'backup-restore-isolated',
    priority: DEV_DRILL_PRIORITIES.p1,
    title: '备份恢复到隔离环境',
    objective:
      '证明数据库与附件可恢复，恢复后能登录和读取业务，且不会触碰当前、共享或生产数据。',
    nextStep: '在独立临时环境恢复同一批数据库和附件，核验登录及业务读取，完成后清理临时资源。',
    cadence: '数据库或备份工具升级后复核，稳定期每月一次',
    trigger: 'PostgreSQL、备份格式、存储路径或恢复脚本变化',
    risk: 'isolated_write',
    surface: 'runbook_only',
    evidence: Object.freeze([
      '备份 SHA-256 与大小',
      '带 operation 标识和 TTL 的隔离库',
      'migration / schema 读回',
      '附件完整性、恢复后登录与业务读取',
      '演练后 inventory 为零',
    ]),
    boundary:
      '必须使用 disposable database lifecycle；不得以共享库或正式库代替演练库。',
  }),
  Object.freeze({
    key: 'target-cutover',
    priority: DEV_DRILL_PRIORITIES.p1,
    title: '新服务器或正式环境切换',
    objective: '在迁移服务器或新增正式环境前，证明新目标合同和切换路径。',
    cadence: '仅在目标、域名、证书、网络或正式环境发生变化时',
    trigger: '服务器迁移、新增生产环境、域名或公网入口调整',
    risk: 'controlled_target',
    surface: 'not_available',
    evidence: Object.freeze([
      '新目标已进入受控 registry',
      '独立 preflight 与不可变制品读回',
      '旧目标保留及回切计划',
      'DNS / Provider / 浏览器资源一致性',
    ]),
    boundary:
      'demo 与 test 已登记为独立目标；不得共享凭据、数据库、持久目录，也不能在页面临时输入主机、路径和命令。',
  }),
  Object.freeze({
    key: 'fault-injection',
    priority: DEV_DRILL_PRIORITIES.p2,
    title: '故障注入与恢复',
    objective: '验证服务、网络或依赖故障发生时的告警、降级和恢复证据。',
    cadence: '具备独立隔离环境和故障注入执行器后，每季度一次',
    trigger: '新增关键依赖、超时重试、告警或恢复策略变化',
    risk: 'interrupting',
    surface: 'not_available',
    evidence: Object.freeze([
      '故障类型与影响范围',
      '触发、发现、恢复时间',
      '告警与用户可见行为',
      '恢复后数据、health / ready 与残留读回',
    ]),
    boundary:
      '尚未开放；只允许未来在隔离目标使用固定故障目录，禁止对当前试用或正式环境临时执行命令。',
  }),
])

const RISK_PRESENTATION = Object.freeze({
  read_only: Object.freeze({ label: '只读核验', color: 'blue' }),
  isolated_write: Object.freeze({ label: '隔离写入', color: 'gold' }),
  controlled_target: Object.freeze({ label: '受控目标操作', color: 'orange' }),
  interrupting: Object.freeze({ label: '中断性演练', color: 'red' }),
})

const STATUS_PRESENTATION = Object.freeze({
  current: Object.freeze({ label: '最近证据可用', color: 'success' }),
  available: Object.freeze({ label: '前置条件已具备', color: 'processing' }),
  guarded: Object.freeze({ label: '需按门禁准备', color: 'warning' }),
  blocked: Object.freeze({ label: '前置条件待补齐', color: 'warning' }),
  failed: Object.freeze({ label: '目标预检未通过', color: 'error' }),
  expired: Object.freeze({ label: '回执已过期', color: 'warning' }),
  missing: Object.freeze({ label: '尚无有效回执', color: 'default' }),
  database: Object.freeze({ label: '仅数据库已核验', color: 'warning' }),
  business: Object.freeze({ label: '业务读取待核验', color: 'warning' }),
  unavailable: Object.freeze({ label: '证据读取失败', color: 'warning' }),
  planned: Object.freeze({ label: '尚未开放执行', color: 'default' }),
  unknown: Object.freeze({ label: '证据未取得', color: 'default' }),
})

const SHA_PATTERN = /^[0-9a-f]{40}$/u
const TIMESTAMP_WITH_TIME_ZONE_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u
const BACKUP_RESTORE_CURRENT_WINDOW_MS = 35 * 24 * 60 * 60 * 1000
const BACKUP_RESTORE_CLOCK_SKEW_MS = 5 * 60 * 1000
const SAME_SHA_CURRENT_WINDOW_MS = 35 * 24 * 60 * 60 * 1000
const ROLLBACK_FORWARD_CURRENT_WINDOW_MS = 100 * 24 * 60 * 60 * 1000
const RECOVERY_DRILL_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

function isExactSha(value) {
  return SHA_PATTERN.test(String(value || ''))
}

function targetRuntimeSha(summary) {
  const serverSha = summary?.target?.remote?.runtime?.serverSha
  const webSha = summary?.target?.remote?.runtime?.webSha
  return isExactSha(serverSha) && serverSha === webSha ? serverSha : ''
}

function targetOperations(summary) {
  const target = summary?.target?.target || summary?.boundaries?.target || ''
  const operations = Array.isArray(summary?.operations)
    ? summary.operations
    : []
  return operations.filter(
    (operation) =>
      ['promote', 'rollback'].includes(operation?.action) &&
      target !== '' &&
      operation.target === target
  )
}

function passedOperation(operation) {
  return operation?.status === 'passed' && operation?.terminal === true
}

function operationHasMessage(operation, expected) {
  return (operation?.events || []).some((event) => event?.message === expected)
}

function newestOperation(operations = [], predicate = () => true) {
  return [...operations]
    .filter(predicate)
    .sort(
      (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
    )[0]
}

function operationTimeValid(operation, nowMs) {
  const updatedAtMs = Date.parse(String(operation?.updatedAt || ''))
  return (
    Number.isFinite(updatedAtMs) &&
    updatedAtMs <= nowMs + BACKUP_RESTORE_CLOCK_SKEW_MS
  )
}

function rollbackForwardEvidence(summary, nowMs) {
  const currentSha = targetRuntimeSha(summary)
  const operations = targetOperations(summary)
  const forwards = operations
    .filter(
      (operation) =>
        passedOperation(operation) &&
        operation.action === 'promote' &&
        operation.gitSha === currentSha &&
        operationTimeValid(operation, nowMs) &&
        RECOVERY_DRILL_ID_PATTERN.test(
          String(operation.metadata?.recoveryDrillId || '')
        )
    )
    .sort(
      (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
    )
  let expired = null
  for (const forward of forwards) {
    const rollback = newestOperation(
      operations,
      (operation) =>
        passedOperation(operation) &&
        operation.action === 'rollback' &&
        operation.id === forward.metadata?.recoveryRollbackOperationId &&
        operation.metadata?.recoveryDrillId ===
          forward.metadata?.recoveryDrillId &&
        operation.metadata?.currentGitSha === forward.gitSha &&
        operation.gitSha === forward.metadata?.recoveryRollbackGitSha &&
        operation.gitSha !== forward.gitSha &&
        operationTimeValid(operation, nowMs) &&
        Date.parse(operation.updatedAt) < Date.parse(forward.updatedAt)
    )
    if (!rollback) continue
    // 回滚发生在前，两次操作都须在窗口内。较新的前滚也可能关联更早的回滚。
    if (nowMs - Date.parse(rollback.updatedAt) <= ROLLBACK_FORWARD_CURRENT_WINDOW_MS) {
      return { rollback, forward, expired: false }
    }
    expired ??= { rollback, forward, expired: true }
  }
  return expired
}

function backupRestoreEvidenceState(summary, nowMs) {
  const receipt = summary?.recovery?.backupRestore
  if (!receipt) {
    if (summary.issues?.some(({ code }) => code === DELIVERY_ISSUE.recovery)) {
      return { status: 'unknown', reason: 'unavailable', note: '恢复回执读取失败，暂时无法判断恢复结果。' }
    }
    return {
      reason: 'missing',
      status: 'guarded',
      at: '',
      operationId: '',
      note: '尚无通过校验的隔离恢复回执',
    }
  }
  const verifiedAt = String(receipt.verifiedAt || '')
  const verifiedAtMs = Date.parse(verifiedAt)
  const validContract =
    receipt.schemaVersion === 'plush.backup-restore-evidence/v1' &&
    receipt.status === 'passed' &&
    isExactSha(receipt.releaseVersion) &&
    typeof receipt.target === 'string' &&
    typeof receipt.customer === 'string' &&
    typeof receipt.environment === 'string' &&
    typeof receipt.backupId === 'string' &&
    receipt.backupId !== '' &&
    TIMESTAMP_WITH_TIME_ZONE_PATTERN.test(verifiedAt) &&
    Number.isFinite(verifiedAtMs) &&
    /^[0-9a-f]{64}$/u.test(String(receipt.reportSha256 || '')) &&
    /^[0-9a-f]{64}$/u.test(String(receipt.backupSha256 || '')) &&
    ((receipt.coverage === undefined &&
      Number.isSafeInteger(receipt.backupSizeBytes) &&
      receipt.backupSizeBytes > 0) ||
      (receipt.coverage === 'database-and-attachments' &&
        Number.isSafeInteger(receipt.publicTableCount) &&
        receipt.publicTableCount > 0 &&
        Number.isSafeInteger(receipt.attachmentCount) &&
        receipt.attachmentCount >= 0 &&
        Number.isSafeInteger(receipt.attachmentBytes) &&
        receipt.attachmentBytes >= 0 &&
        ['passed', 'not-run'].includes(receipt.businessSmoke))) &&
    receipt.pendingFiles === 0 &&
    receipt.disposableCleanup === 'passed'
  if (!validContract) {
    return {
      status: 'guarded',
      at: '',
      operationId: '',
      note: '隔离恢复回执未通过页面合同校验',
    }
  }
  const target = resolveDevRecoveryTarget(summary)
  if (
    receipt.target !== target.key ||
    receipt.customer !== target.customer ||
    receipt.environment !== target.trialTarget
  ) {
    return {
      status: 'guarded',
      at: verifiedAt,
      operationId: receipt.backupId,
      note: '隔离恢复回执属于其他目标、甲方或环境',
    }
  }
  const currentSha = targetRuntimeSha(summary)
  if (!currentSha || receipt.releaseVersion !== currentSha) {
    return {
      status: 'guarded',
      at: verifiedAt,
      operationId: receipt.backupId,
      note: '隔离恢复回执属于其他运行版本',
    }
  }
  if (verifiedAtMs > nowMs + BACKUP_RESTORE_CLOCK_SKEW_MS) {
    return {
      status: 'guarded',
      at: verifiedAt,
      operationId: receipt.backupId,
      note: '隔离恢复回执时间晚于当前核对时间',
    }
  }
  if (nowMs - verifiedAtMs > BACKUP_RESTORE_CURRENT_WINDOW_MS) {
    return {
      status: 'guarded',
      at: verifiedAt,
      operationId: receipt.backupId,
      reason: 'expired',
      note: '隔离恢复回执已超过每月复核窗口，需重新验证备份能否还原。',
    }
  }
  if (summary?.target?.status !== 'passed') {
    return {
      status: 'guarded',
      at: verifiedAt,
      operationId: receipt.backupId,
      note: '演练回执有效，但当前目标预检未通过',
    }
  }
  if (receipt.coverage === 'database-and-attachments') {
    const businessPassed = receipt.businessSmoke === 'passed'
    return {
      status: businessPassed ? 'current' : 'guarded',
      reason: businessPassed ? 'current' : 'business',
      at: verifiedAt,
      operationId: receipt.backupId,
      coverage: receipt.coverage,
      businessSmoke: receipt.businessSmoke,
      note: `已恢复 ${receipt.publicTableCount} 张表、${receipt.attachmentCount} 份附件；${businessPassed ? '恢复后登录、配置、业务与附件读取通过，临时资源已清理' : '尚未验证恢复后的登录与业务读取，临时资源已清理'}。`,
    }
  }
  return {
    status: 'current',
    at: verifiedAt,
    operationId: receipt.backupId,
    reason: 'database',
    note: `版本 ${currentSha.slice(0, 12)} 的数据库隔离恢复回执已通过，尚缺附件和业务读取验证。`,
  }
}

// 仅消费已核验身份、版本和时效的回执。旧版数据库演练不能证明附件和业务读取。
export function restoreCoverage(evidence) {
  const attachments = evidence?.coverage === 'database-and-attachments'
  return {
    database: attachments || evidence?.status === 'current',
    attachments,
    business: attachments && evidence.businessSmoke === 'passed',
  }
}

// 有效演练可能只覆盖幂等、回滚或旧版单库还原，不能据此认定成套恢复和业务对账通过。
export function recoveryVerification(overview, stale) {
  const access = overview.securityChecks.find(({ key }) => key === 'access')
  const backup = overview.securityChecks.find(({ key }) => key === 'backup')
  const restore = overview.drills.find(({ key }) => key === 'backup-restore-isolated')
  const coverage = restoreCoverage(restore.evidenceState)
  const drillCount = overview.drills.filter(({ status, evidenceState }) => status === 'current' && evidenceState.operationId).length
  const paired = !stale && restore.status === 'current' && coverage.business && Boolean(restore.evidenceState.operationId)
  const lastRead = '上次读取，待复核'
  const receipt = stale ? lastRead : drillCount ? `有效演练回执 ${drillCount} 项` : '尚无有效演练回执'
  const restoreLabel = coverage.database && !coverage.attachments ? '仅数据库恢复已核验'
    : coverage.attachments && !coverage.business ? '业务读取待核验'
      : !restore.evidenceState.operationId ? '缺少有效回执' : restore.statusPresentation.label
  return {
    access,
    backup,
    receipt,
    paired,
    steps: {
      access: {
        label: '目标身份与入口',
        detail: stale ? lastRead : `${overview.currentSha ? overview.currentSha.slice(0, 12) : '版本未证明'} · 入口${access.statusLabel}`,
        tone: !stale && overview.currentSha ? 'warning' : 'neutral',
        requirement: access.next,
      },
      backup: {
        label: '同批次库与附件备份',
        detail: stale ? lastRead : backup.statusLabel,
        tone: stale ? 'neutral' : 'warning',
        requirement: '按同一备份编号保留 PostgreSQL 数据库与 SeaweedFS 附件，另查离线副本和删除权限。',
      },
      restore: {
        label: '隔离目标成套还原',
        detail: stale ? lastRead : restoreLabel,
        tone: stale ? 'neutral' : paired ? 'success' : 'warning',
        requirement: stale ? '重新核验目标版本和备份编号，再查隔离恢复回执。' : restore.evidenceState.note,
      },
      reconcile: {
        label: '单据 / 库存 / 财务对账',
        detail: '待核对',
        tone: 'warning',
        requirement: '按恢复点核对单据、库存流水和财务余额。业务读取成功不能证明账实一致。',
      },
      receipt: {
        label: '有效演练回执（禁直写生产）',
        detail: receipt,
        tone: stale || !drillCount ? 'neutral' : paired ? 'success' : 'warning',
        requirement: '分项核对回执的目标、版本和有效期。缺证时回到目标核验，禁止直接覆盖生产环境。',
      },
    },
  }
}

export function devDrillRiskPresentation(risk) {
  return RISK_PRESENTATION[risk] || RISK_PRESENTATION.interrupting
}

export function devDrillStatusPresentation(status) {
  return STATUS_PRESENTATION[status] || STATUS_PRESENTATION.unknown
}

export function resolveDevRecoveryTarget(summary = {}) {
  const target = summary.target || {}
  const key = target.target || summary.boundaries?.target || '未登记目标'
  const purpose = target.purpose || 'unknown'
  const label =
    purpose === 'project-demo-simulated'
      ? '项目方演练造数环境'
      : purpose === 'customer-clean-acceptance'
        ? '甲方测试环境'
        : purpose === 'production'
          ? '正式生产环境'
          : '受控交付环境'
  return Object.freeze({
    key,
    label,
    purpose,
    customer: target.customer || '',
    trialTarget: target.trialTarget || '',
  })
}

function drillEvidence(drill, summary, nowMs) {
  if (drill.surface === 'not_available') {
    return { status: 'planned', note: '此项尚未开放执行，可查看适用条件和准备要求。' }
  }
  if (!summary.target) {
    return { status: 'unknown', note: '尚未取得目标预检结果，无法确认演练条件。' }
  }
  const targetPassed = summary.target.status === 'passed'
  if (drill.key === 'target-readiness') {
    return {
      status: targetPassed ? 'current' : 'blocked',
      reason: targetPassed ? 'current' : 'failed',
      at: summary.target.generatedAt || summary.generatedAt || '',
      note: targetPassed ? '目标服务器只读预检通过。' : '目标预检未通过，先排查服务器和公网入口，再安排演练。',
    }
  }
  if (drill.key === 'backup-restore-isolated') return backupRestoreEvidenceState(summary, nowMs)

  const currentSha = targetRuntimeSha(summary)
  const operations = targetOperations(summary)
  const versions = summary.versions || []
  const sameVersion = drill.key === 'same-sha-idempotency'
  const operation = sameVersion && newestOperation(operations, (item) =>
    passedOperation(item) && item.action === 'promote' && item.gitSha === currentSha &&
    operationTimeValid(item, nowMs) &&
    operationHasMessage(item, 'requested exact SHA is already current and healthy')
  )
  const chain = !sameVersion && rollbackForwardEvidence(summary, nowMs)
  const completed = operation || chain?.forward
  const expired = operation
    ? nowMs - Date.parse(operation.updatedAt) > SAME_SHA_CURRENT_WINDOW_MS
    : chain?.expired
  const receipt = { at: completed?.updatedAt || '', operationId: completed?.id || '' }
  if (completed && !expired) {
    return {
      ...receipt,
      status: 'current',
      note: sameVersion
        ? '再次请求部署当前版本时没有重复写入服务器。'
        : '同一次演练已先回滚到旧版，再切回当前版本。',
    }
  }
  if (!targetPassed || !currentSha) {
    return { ...receipt, status: 'blocked', note: '先通过目标预检，并确认前后端运行同一版本。' }
  }
  if (deliveryVersionsUnavailable(summary)) {
    return { ...receipt, status: 'unknown', reason: 'unavailable', note: '未能读取已发布版本，暂时无法确认演练条件。' }
  }
  const ready = sameVersion
    ? versions.some((version) => version.gitSha === currentSha && version.status === 'published' && version.completeAssets)
    : versions.filter((version) => version.completeAssets).length > 1
  if (!ready) {
    return {
      ...receipt,
      status: 'blocked',
      note: sameVersion ? '当前运行版本缺少完整的已发布制品。' : '缺少可供回滚和切回的两套完整制品。',
      nextStep: sameVersion ? '先核对当前版本的发布记录和制品完整性。' : '先备齐两个版本的制品，并确认数据库兼容性。',
    }
  }
  const status = sameVersion ? 'available' : 'guarded'
  if (expired) {
    return {
      ...receipt,
      status,
      reason: 'expired',
      note: sameVersion ? '同版本重复部署的回执已超过 35 天。' : '回滚与切回的成套回执已超过 100 天的复核期限。',
    }
  }
  const rollback = !sameVersion && newestOperation(operations, (item) => passedOperation(item) && item.action === 'rollback')
  return {
    status,
    at: rollback?.updatedAt || '',
    operationId: rollback?.id || '',
    note: sameVersion
      ? '当前版本的制品已齐备，尚无回执证明重复部署不会再次写入服务器。'
      : rollback ? '已有回滚记录，尚缺同一次演练切回当前版本的有效回执。' : '尚无回滚到旧版再切回当前版本的完整回执。',
  }
}

export function buildDevRecoveryOverview(input, { nowMs = Date.now() } = {}) {
  const summary = input || {}
  const drills = DEV_DRILL_RECOVERY_CATALOG.map((drill) => {
    const evidenceState = Object.freeze(drillEvidence(drill, summary, nowMs))
    const { status, reason } = evidenceState
    return Object.freeze({
      ...drill,
      status,
      statusPresentation: devDrillStatusPresentation(reason || status),
      riskPresentation: devDrillRiskPresentation(drill.risk),
      evidenceState,
      nextStep: reason === 'unavailable' || status === 'unknown'
        ? '刷新只读核验，取得最新证据后再决定是否演练。'
        : evidenceState.nextStep || drill.nextStep,
      action:
        drill.surface === 'refresh'
          ? Object.freeze({ type: 'refresh', label: '刷新只读核验' })
          : drill.surface === 'version_center'
            ? Object.freeze({
                type: 'disabled',
                label: '按演练方案核对目标、门禁与执行回执。',
              })
            : Object.freeze({ type: 'disabled', label: '暂不在页面执行' }),
    })
  })
  // 目录已按优先级排序。单库回执不能结束成套恢复核验，未开放项目不参与推荐。
  const next = input && drills.find((drill) =>
    drill.status !== 'planned' && (drill.status !== 'current' || drill.evidenceState.reason === 'database')
  ) || null
  const operations = targetOperations(summary)
    .sort(
      (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
    )
    .slice(0, 6)
  const databaseRestore = drills.find(
    (drill) => drill.key === 'backup-restore-isolated'
  )
  const coverage = restoreCoverage(databaseRestore.evidenceState)
  const securityChecks = SECURITY_CHECKS.map((check) => {
    const pairedVerified = check.key === 'backup' && coverage.attachments
    const databaseVerified = check.key === 'backup' && coverage.database
    return Object.freeze({
      ...check,
      status: databaseVerified ? 'partial' : 'not_checked',
      statusLabel: pairedVerified
        ? '数据库与附件恢复已核验'
        : databaseVerified
          ? '仅数据库恢复已核验'
          : '未核验',
      evidence: pairedVerified
        ? `${databaseRestore.evidenceState.note} 离线或不可变副本及删除权限仍需独立核验。`
        : databaseVerified
          ? '数据库隔离恢复回执有效；附件、离线或不可变副本及删除权限仍未核验。'
          : check.evidence,
      verifiedAt: databaseVerified ? databaseRestore.evidenceState.at : '',
      evidenceId: databaseVerified
        ? databaseRestore.evidenceState.operationId
        : '',
    })
  })
  return Object.freeze({
    target: resolveDevRecoveryTarget(summary),
    targetStatus: summary?.target?.status || 'unknown',
    currentSha: targetRuntimeSha(summary),
    publicSha: isExactSha(summary?.target?.remote?.publicEntry?.gitSha)
      ? summary.target.remote.publicEntry.gitSha
      : '',
    publicEntry: summary?.target?.remote?.publicEntry || null,
    next,
    drills: Object.freeze(drills),
    securityChecks: Object.freeze(securityChecks),
    operations: Object.freeze(operations),
  })
}

export function validateDevDrillRecoveryCatalog(
  catalog = DEV_DRILL_RECOVERY_CATALOG
) {
  if (!Array.isArray(catalog) || catalog.length !== 6) {
    throw new Error('演练目录必须保持六项受控能力')
  }
  const keys = new Set()
  const priorityOrder = ['P0', 'P1', 'P2']
  let previousPriority = -1
  for (const drill of catalog) {
    const priority = priorityOrder.indexOf(drill?.priority)
    if (
      !drill ||
      typeof drill.key !== 'string' ||
      keys.has(drill.key) ||
      priority === -1 ||
      priority < previousPriority ||
      !RISK_PRESENTATION[drill.risk] ||
      !['refresh', 'version_center', 'runbook_only', 'not_available'].includes(
        drill.surface
      ) ||
      !Array.isArray(drill.evidence) ||
      drill.evidence.length < 3
    ) {
      throw new Error('演练目录合同无效')
    }
    keys.add(drill.key)
    previousPriority = priority
  }
  return catalog
}
