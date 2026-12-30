import assert from 'node:assert/strict'
import test from 'node:test'
import { readDevWorkbenchPageSource } from '../../../scripts/test/pageSources.mjs'

import {
  DEV_DRILL_RECOVERY_CATALOG,
  buildDevRecoveryOverview,
  restoreCoverage,
  recoveryVerification,
  resolveDevRecoveryTarget,
  validateDevDrillRecoveryCatalog,
} from './devRecovery.mjs'

const CURRENT_SHA = 'a'.repeat(40)
const PREVIOUS_SHA = 'b'.repeat(40)

function operation({
  id,
  action,
  gitSha,
  updatedAt,
  target = 'demo-133',
  message = 'target promotion and basic runtime verification passed',
  metadata = {},
}) {
  return {
    id,
    action,
    target,
    gitSha,
    status: 'passed',
    terminal: true,
    updatedAt,
    events: [{ message }],
    metadata,
  }
}

function backupRestoreReceipt(overrides = {}) {
  return {
    schemaVersion: 'plush.backup-restore-evidence/v1',
    status: 'passed',
    target: 'demo-133',
    customer: 'yoyoosun',
    environment: 'customer-trial-133',
    releaseVersion: CURRENT_SHA,
    verifiedAt: '2026-08-14T14:56:26.000Z',
    backupId: 'br-yoyoosun-20260814T225613+0800',
    reportPath:
      'output/customers/yoyoosun/backup-restore-rehearsal/target/run/backup-restore-report.json',
    reportSha256: 'c'.repeat(64),
    backupSha256: 'd'.repeat(64),
    backupSizeBytes: 837_713,
    migrationBefore: '20260812043327',
    migrationAfter: '20260812043327',
    pendingFiles: 0,
    disposableCleanup: 'passed',
    ...overrides,
  }
}

function summary({
  targetStatus = 'passed',
  operations = [],
  recoveryReceipt = null,
} = {}) {
  return {
    generatedAt: '2026-08-10T01:00:00.000Z',
    boundaries: { target: 'demo-133' },
    target: {
      schemaVersion: 'plush.target-preflight/v1',
      generatedAt: '2026-08-10T00:59:00.000Z',
      status: targetStatus,
      target: 'demo-133',
      purpose: 'project-demo-simulated',
      customer: 'yoyoosun',
      trialTarget: 'customer-trial-133',
      remote: {
        runtime: { serverSha: CURRENT_SHA, webSha: CURRENT_SHA },
        publicEntry: {
          gitSha: CURRENT_SHA,
          status: 'passed',
          health: 'passed',
          provider: 'passed',
        },
      },
    },
    versions: [
      {
        gitSha: CURRENT_SHA,
        status: 'published',
        completeAssets: true,
      },
      {
        gitSha: PREVIOUS_SHA,
        status: 'published',
        completeAssets: true,
      },
    ],
    operations,
    recovery: {
      kind: 'plush.dev-recovery-summary',
      backupRestore: recoveryReceipt,
    },
  }
}

test('devRecovery: 演练目录按 P0、P1、P2 排序且不暴露任意执行输入', () => {
  assert.equal(
    validateDevDrillRecoveryCatalog(DEV_DRILL_RECOVERY_CATALOG),
    DEV_DRILL_RECOVERY_CATALOG
  )
  assert.deepEqual(
    DEV_DRILL_RECOVERY_CATALOG.map((drill) => drill.priority),
    ['P0', 'P0', 'P0', 'P1', 'P1', 'P2']
  )
  assert.deepEqual(
    DEV_DRILL_RECOVERY_CATALOG.map((drill) => drill.key),
    [
      'target-readiness',
      'same-sha-idempotency',
      'rollback-forward',
      'backup-restore-isolated',
      'target-cutover',
      'fault-injection',
    ]
  )
  const forbiddenKeys = new Set([
    'command',
    'argv',
    'host',
    'path',
    'ssh',
    'sql',
    'databaseUrl',
  ])
  const visit = (value) => {
    if (!value || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value)) {
      assert.equal(forbiddenKeys.has(key), false, `禁止演练目录字段 ${key}`)
      visit(child)
    }
  }
  visit(DEV_DRILL_RECOVERY_CATALOG)
})

test('devRecovery: 目标展示使用业务环境语义并保留技术 key', () => {
  assert.deepEqual(resolveDevRecoveryTarget(summary()), {
    key: 'demo-133',
    label: '项目方演练造数环境',
    purpose: 'project-demo-simulated',
    customer: 'yoyoosun',
    trialTarget: 'customer-trial-133',
  })
  assert.deepEqual(
    resolveDevRecoveryTarget({
      boundaries: { target: 'customer-test-133' },
      target: {
        target: 'customer-test-133',
        purpose: 'customer-clean-acceptance',
        customer: 'yoyoosun',
      },
    }),
    {
      key: 'customer-test-133',
      label: '甲方测试环境',
      purpose: 'customer-clean-acceptance',
      customer: 'yoyoosun',
      trialTarget: '',
    }
  )
  assert.deepEqual(
    resolveDevRecoveryTarget({
      boundaries: { target: 'prod-primary' },
      target: { purpose: 'production', customer: 'yoyoosun' },
    }),
    {
      key: 'prod-primary',
      label: '正式生产环境',
      purpose: 'production',
      customer: 'yoyoosun',
      trialTarget: '',
    }
  )
  assert.doesNotMatch(
    DEV_DRILL_RECOVERY_CATALOG.map((drill) => drill.title).join(' '),
    /133|192\.168|admin\.yoyoosun/u,
    '演练名称不能绑定当前物理服务器'
  )
})

test('devRecovery: 只把近期精确幂等和同一演练链的回滚再前滚认作最近证据', () => {
  const recoveryDrillId = '90000000-0000-4000-8000-000000000009'
  const overview = buildDevRecoveryOverview(
    summary({
      operations: [
        operation({
          id: '30000000-0000-4000-8000-000000000003',
          action: 'promote',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-08-10T00:50:00.000Z',
          message: 'requested exact SHA is already current and healthy',
        }),
        operation({
          id: '20000000-0000-4000-8000-000000000002',
          action: 'promote',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-08-10T00:40:00.000Z',
          metadata: {
            recoveryDrillId,
            recoveryRollbackOperationId: '10000000-0000-4000-8000-000000000001',
            recoveryRollbackGitSha: PREVIOUS_SHA,
          },
        }),
        operation({
          id: '10000000-0000-4000-8000-000000000001',
          action: 'rollback',
          gitSha: PREVIOUS_SHA,
          updatedAt: '2026-08-10T00:30:00.000Z',
          message: 'code-only rollback and basic runtime verification passed',
          metadata: {
            recoveryDrillId,
            currentGitSha: CURRENT_SHA,
          },
        }),
      ],
    }),
    { nowMs: Date.parse('2026-08-11T00:00:00.000Z') }
  )
  assert.equal(overview.target.label, '项目方演练造数环境')
  assert.equal(overview.currentSha, CURRENT_SHA)
  const { steps } = recoveryVerification(overview, false)
  assert.match(steps.access.detail, /aaaaaaaaaaaa · 入口未核验/u)
  assert.equal(steps.restore.tone, 'warning')
  assert.equal(steps.receipt.tone, 'warning', '幂等和回滚回执不能代替成套还原')
  assert.equal(overview.publicSha, CURRENT_SHA)
  assert.deepEqual(
    overview.drills.slice(0, 3).map((drill) => drill.status),
    ['current', 'current', 'current']
  )
  assert.equal(overview.next.key, 'backup-restore-isolated')
  const full = summary({
    operations: overview.operations,
    recoveryReceipt: backupRestoreReceipt({
      coverage: 'database-and-attachments',
      publicTableCount: 79,
      attachmentCount: 45,
      attachmentBytes: 1024,
      businessSmoke: 'passed',
    }),
  })
  const nowMs = Date.parse('2026-08-15T00:00:00Z')
  assert.equal(buildDevRecoveryOverview(full, { nowMs }).next, null, '不推荐尚未开放的项目')
  full.recovery.backupRestore = backupRestoreReceipt()
  const databaseOnly = buildDevRecoveryOverview(full, { nowMs })
  assert.equal(databaseOnly.next.key, 'backup-restore-isolated')
  assert.equal(databaseOnly.next.statusPresentation.label, '仅数据库已核验')
  const expiry = Date.parse('2026-08-10T00:30:00Z') + 100 * 86400000
  assert.equal(buildDevRecoveryOverview(full, { nowMs: expiry }).drills[2].status, 'current')
  const expired = buildDevRecoveryOverview(full, { nowMs: expiry + 1 })
  assert.equal(expired.drills[2].status, 'guarded')
  assert.equal(expired.drills[2].statusPresentation.label, '回执已过期')
  assert.equal(expired.drills[3].statusPresentation.label, '回执已过期')
  assert.equal(
    overview.drills.find((drill) => drill.key === 'same-sha-idempotency')
      .evidenceState.operationId,
    '30000000-0000-4000-8000-000000000003'
  )
})

test('devRecovery: 先区分未读回、目标预检失败、制品不足和缺少演练证明', () => {
  assert.equal(buildDevRecoveryOverview(null).next, null)
  const unavailable = buildDevRecoveryOverview({ ...summary(), target: null })
  assert.equal(unavailable.next.status, 'unknown')
  assert.equal(unavailable.next.statusPresentation.color, 'default')
  const blocked = buildDevRecoveryOverview(summary({ targetStatus: 'blocked' }))
  assert.equal(blocked.next.statusPresentation.label, '目标预检未通过')
  assert.equal(blocked.next.statusPresentation.color, 'error')
  assert.equal(blocked.drills[1].statusPresentation.color, 'warning')
  const absent = buildDevRecoveryOverview({ ...summary(), versions: [] })
  assert.equal(absent.next.key, 'same-sha-idempotency')
  assert.match(absent.next.nextStep, /制品完整性/u)
  assert.equal(absent.drills[3].statusPresentation.label, '尚无有效回执')
  const readFailure = buildDevRecoveryOverview({
    ...summary(),
    versions: [],
    issues: [{ code: 'gitlab_provider_unavailable' }, { code: 'recovery_evidence_unavailable' }],
  })
  assert.equal(readFailure.next.statusPresentation.label, '证据读取失败')
  assert.equal(readFailure.drills[3].statusPresentation.label, '证据读取失败')
  assert.match(readFailure.next.nextStep, /刷新只读核验/u)
  const ready = buildDevRecoveryOverview(summary())
  assert.equal(ready.next.status, 'available')
  assert.match(ready.next.evidenceState.note, /尚无回执/u)
  assert.equal(ready.next.riskPresentation.label, '受控目标操作')
  assert.match(ready.next.nextStep, /获授权后/u)
})

test('devRecovery: 过期幂等回执和未绑定 lineage 的回滚前滚不会显示为 current', () => {
  const overview = buildDevRecoveryOverview(
    summary({
      operations: [
        operation({
          id: '30000000-0000-4000-8000-000000000003',
          action: 'promote',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-01-01T00:50:00.000Z',
          message: 'requested exact SHA is already current and healthy',
        }),
        operation({
          id: '20000000-0000-4000-8000-000000000002',
          action: 'promote',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-08-10T00:40:00.000Z',
        }),
        operation({
          id: '10000000-0000-4000-8000-000000000001',
          action: 'rollback',
          gitSha: PREVIOUS_SHA,
          updatedAt: '2026-08-10T00:30:00.000Z',
        }),
      ],
    }),
    { nowMs: Date.parse('2026-08-11T00:00:00.000Z') }
  )
  assert.equal(
    overview.drills.find((drill) => drill.key === 'same-sha-idempotency')
      .status,
    'available'
  )
  assert.equal(overview.next.statusPresentation.label, '回执已过期')
  assert.match(overview.next.evidenceState.note, /35 天/u)
  assert.notEqual(overview.drills[2].statusPresentation.label, '回执已过期')
  assert.equal(
    overview.drills.find((drill) => drill.key === 'rollback-forward').status,
    'guarded'
  )
})

test('devRecovery: 普通部署不冒充幂等演练，故障注入保持禁用', () => {
  const overview = buildDevRecoveryOverview(
    summary({
      operations: [
        operation({
          id: '10000000-0000-4000-8000-000000000001',
          action: 'promote',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-08-10T00:30:00.000Z',
        }),
      ],
    })
  )
  assert.equal(
    overview.drills.find((drill) => drill.key === 'same-sha-idempotency')
      .status,
    'available'
  )
  assert.equal(
    overview.drills.find((drill) => drill.key === 'fault-injection').action
      .type,
    'disabled'
  )
  assert.equal(
    overview.drills.find((drill) => drill.key === 'target-readiness').action
      .type,
    'refresh'
  )
})

test('devRecovery: 当前版本的近期隔离恢复回执显示为最近证据', () => {
  const overview = buildDevRecoveryOverview(
    summary({ recoveryReceipt: backupRestoreReceipt() }),
    { nowMs: Date.parse('2026-08-15T00:48:03+08:00') }
  )
  const drill = overview.drills.find(
    (item) => item.key === 'backup-restore-isolated'
  )
  assert.equal(drill.status, 'current')
  assert.equal(drill.evidenceState.at, '2026-08-14T14:56:26.000Z')
  assert.equal(
    drill.evidenceState.operationId,
    'br-yoyoosun-20260814T225613+0800'
  )
  assert.match(drill.evidenceState.note, /隔离恢复回执已通过/u)
  const { steps } = recoveryVerification(overview, false)
  assert.equal(recoveryVerification(overview, false).paired, false)
  assert.equal(steps.restore.detail, '仅数据库恢复已核验')
  assert.equal(steps.restore.tone, 'warning')
  assert.match(
    drill.evidenceState.note,
    new RegExp(CURRENT_SHA.slice(0, 12), 'u')
  )
})

test('devRecovery: 健康目标和发布成功不能证明应用、身份、监测或备份安全', () => {
  const overview = buildDevRecoveryOverview(
    summary({
      operations: [
        operation({
          id: '40000000-0000-4000-8000-000000000004',
          action: 'promote',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-08-14T14:56:26.000Z',
        }),
      ],
    }),
    { nowMs: Date.parse('2026-08-15T00:48:03+08:00') }
  )
  assert.equal(overview.targetStatus, 'passed')
  assert.deepEqual(
    overview.securityChecks.map((check) => [check.status, check.verifiedAt]),
    Array.from({ length: 4 }, () => ['not_checked', ''])
  )
})

test('devRecovery: 数据库恢复回执只补齐数据库证据，不代替完整抗勒索核验', () => {
  const overview = buildDevRecoveryOverview(
    summary({ recoveryReceipt: backupRestoreReceipt() }),
    { nowMs: Date.parse('2026-08-15T00:48:03+08:00') }
  )
  const backup = overview.securityChecks.find((check) => check.key === 'backup')
  assert.equal(backup.status, 'partial')
  assert.equal(backup.statusLabel, '仅数据库恢复已核验')
  assert.equal(backup.verifiedAt, backupRestoreReceipt().verifiedAt)
  assert.equal(backup.evidenceId, backupRestoreReceipt().backupId)
  assert.match(backup.evidence, /附件、离线或不可变副本及删除权限仍未核验/u)
  assert(
    overview.securityChecks
      .filter((check) => check.key !== 'backup')
      .every((check) => check.status === 'not_checked')
  )
})

test('devRecovery: 错误版本、目标、过期、失败和缺失回执均不冒充最近证据', () => {
  const cases = [
    {
      receipt: backupRestoreReceipt({ releaseVersion: PREVIOUS_SHA }),
      note: /其他运行版本/u,
    },
    {
      receipt: backupRestoreReceipt({ target: 'prod-primary' }),
      note: /其他目标、甲方或环境/u,
    },
    {
      receipt: backupRestoreReceipt({
        verifiedAt: '2026-06-30T00:00:00.000Z',
      }),
      note: /超过每月复核窗口/u,
    },
    {
      receipt: backupRestoreReceipt({ status: 'failed' }),
      note: /未通过页面合同校验/u,
    },
    {
      receipt: null,
      note: /尚无通过校验的隔离恢复回执/u,
    },
  ]
  for (const item of cases) {
    const overview = buildDevRecoveryOverview(
      summary({ recoveryReceipt: item.receipt }),
      { nowMs: Date.parse('2026-08-15T00:48:03+08:00') }
    )
    const drill = overview.drills.find(
      (candidate) => candidate.key === 'backup-restore-isolated'
    )
    assert.equal(drill.status, 'guarded')
    assert.match(drill.evidenceState.note, item.note)
    const backup = overview.securityChecks.find(
      (check) => check.key === 'backup'
    )
    assert.equal(backup.status, 'not_checked')
    assert.equal(backup.verifiedAt, '')
    assert.equal(backup.evidenceId, '')
  }
})

test('devRecovery: 新增目标后只消费当前目标自己的演练证据', () => {
  const overview = buildDevRecoveryOverview(
    summary({
      operations: [
        operation({
          id: '40000000-0000-4000-8000-000000000004',
          action: 'promote',
          target: 'prod-primary',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-08-10T00:55:00.000Z',
          message: 'requested exact SHA is already current and healthy',
        }),
        operation({
          id: '30000000-0000-4000-8000-000000000003',
          action: 'promote',
          gitSha: CURRENT_SHA,
          updatedAt: '2026-08-10T00:50:00.000Z',
        }),
      ],
    })
  )
  assert.equal(
    overview.drills.find((drill) => drill.key === 'same-sha-idempotency')
      .status,
    'available'
  )
  assert.deepEqual(
    overview.operations.map((item) => item.id),
    ['30000000-0000-4000-8000-000000000003']
  )
})

test('devRecovery: 页面只读消费版本摘要，不创建第二套写动作', () => {
  const source = readDevWorkbenchPageSource('DevDrillRecoveryPage.jsx')
  assert.match(source, /createDevDeliveryClient/u)
  assert.match(source, /client\.summary\(\{ signal \}\)/u)
  assert.doesNotMatch(source, /client\.action|fetch\(|WebSocket|EventSource/u)
  assert.match(source, /DevCustomerScopeSelector/u)
  assert.match(source, /useDevCustomerScope/u)
  assert.match(source, /buildDevCustomerSnapshotKey/u)
  assert.doesNotMatch(source, /navigateWithinCustomerScope|onNavigate|action\.route/u)
  assert.match(source, /disabled=\{!customerReady\}/u)
  assert.doesNotMatch(
    source,
    /loadDevSummarySnapshot\(\s*DEV_DELIVERY_SUMMARY_SNAPSHOT_KEY/u,
    '演练状态缓存必须按甲方隔离'
  )
  assert.match(source, /普通成功部署不自动算作演练/u)
  assert.match(source, /drill\.evidenceState\.note/u)
  assert.match(source, /禁止对当前试用或正式环境临时注入故障/u)
})

test('paired restore keeps business verification separate and becomes current only after bound smoke passes', () => {
  const receipt = backupRestoreReceipt({
    coverage: 'database-and-attachments',
    businessSmoke: 'not-run',
    attachmentCount: 45,
    attachmentBytes: 10197864,
    publicTableCount: 79,
    backupSizeBytes: undefined,
  })
  const options = { nowMs: Date.parse('2026-08-15T00:00:00Z') }
  const partial = buildDevRecoveryOverview(
    summary({ recoveryReceipt: receipt }),
    options
  )
  assert.equal(
    partial.drills.find((item) => item.key === 'backup-restore-isolated')
      .status,
    'guarded'
  )
  assert.equal(
    partial.securityChecks.find((item) => item.key === 'backup').statusLabel,
    '数据库与附件恢复已核验'
  )
  assert.equal(recoveryVerification(partial, false).steps.restore.detail, '业务读取待核验')
  const complete = buildDevRecoveryOverview(
    summary({ recoveryReceipt: { ...receipt, businessSmoke: 'passed' } }),
    options
  )
  assert.equal(
    complete.drills.find((item) => item.key === 'backup-restore-isolated')
      .status,
    'current'
  )
  assert.match(
    complete.drills.find((item) => item.key === 'backup-restore-isolated')
      .evidenceState.note,
    /79 张表、45 份附件/
  )
  const { steps, paired } = recoveryVerification(complete, false)
  assert.equal(paired, true)
  assert.equal(steps.restore.tone, 'success')
  assert.equal(steps.receipt.tone, 'success')
  assert.equal(steps.receipt.detail, '有效演练回执 1 项')
  assert.equal(steps.backup.tone, 'warning')
  assert.equal(steps.reconcile.detail, '待核对')
  for (const state of [recoveryVerification(complete, true), recoveryVerification(buildDevRecoveryOverview(), false)]) {
    assert.ok(Object.values(state.steps).every(({ tone }) => ['neutral', 'warning'].includes(tone)))
    assert.equal(state.paired, false)
    assert.doesNotMatch(state.receipt, /有效演练回执 \d+ 项/u)
  }
  const stale = buildDevRecoveryOverview(
    summary({ recoveryReceipt: receipt }),
    { nowMs: Date.parse('2026-10-22T00:00:00Z') }
  )
  assert.equal(
    stale.securityChecks.find((item) => item.key === 'backup').statusLabel,
    '未核验'
  )
})

test('restore coverage requires the same verified backup and a separate business read', () => {
  const coverage = (overrides) => {
    const overview = buildDevRecoveryOverview(
      summary({ recoveryReceipt: backupRestoreReceipt(overrides) }),
      { nowMs: Date.parse('2026-08-15T00:00:00Z') }
    )
    return restoreCoverage(overview.drills.find(({ key }) => key === 'backup-restore-isolated').evidenceState)
  }
  const paired = {
    coverage: 'database-and-attachments',
    businessSmoke: 'not-run',
    attachmentCount: 45,
    attachmentBytes: 10197864,
    publicTableCount: 79,
  }
  const none = { database: false, attachments: false, business: false }
  assert.deepEqual(restoreCoverage(), none)
  assert.deepEqual(coverage({}), { ...none, database: true })
  assert.deepEqual(coverage(paired), { database: true, attachments: true, business: false })
  assert.deepEqual(coverage({ ...paired, businessSmoke: 'passed' }), { database: true, attachments: true, business: true })
  for (const invalid of [
    { coverage: 'unknown' }, { attachmentCount: -1 }, { publicTableCount: 0 },
    { businessSmoke: 'unknown' }, { releaseVersion: PREVIOUS_SHA },
    { target: 'production-133' }, { verifiedAt: '2025-01-01T01:00:00Z' },
  ]) {
    assert.deepEqual(coverage({ ...paired, ...invalid }), none)
  }
})
