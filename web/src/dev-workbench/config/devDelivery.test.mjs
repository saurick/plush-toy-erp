import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_VERSION_GUIDE_ROUTE } from './devRoutes.mjs'
import { resolveDevWorkspaceTool } from './devWorkspaceTools.mjs'
import { readDevWorkbenchPageSource } from '../../../scripts/test/pageSources.mjs'

import {
  releaseDocumentPresentation,
  DEV_DELIVERY_OPERATION_API_PREFIX,
  DEV_DELIVERY_SUMMARY_API_PATH,
  DEV_DELIVERY_TARGETS,
  DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
  DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS,
  DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION,
  DEV_VERSION_CENTER_HISTORY_RESULT_PASSED,
  DEV_VERSION_CENTER_ROUTE,
  DEV_VERSION_CENTER_VIEW_HISTORY,
  DEV_VERSION_CENTER_VIEW_OVERVIEW,
  DEV_VERSION_CENTER_VIEW_TOPOLOGY,
  DEV_VERSION_CENTER_VIEW_VERSIONS,
  createDevDeliveryClient,
  deliveryOperationMessagePresentation,
  deliveryViewIssues,
  deliveryReadOnlyReleasePresentation,
  deliveryOperationDetailPresentation,
  deliveryIdempotencyPresentation,
  deliveryRetryPresentation,
  deliveryOperationRetryPolicy,
  deliveryStatusPresentation,
  deliveryTargetCachePresentation,
  deliveryVersionForTarget,
  filterDevOperationHistory,
  formatDeliveryBytes,
  formatDeliveryText,
  formatDeliveryDuration,
  formatDeliveryPercent,
  formatDeliveryRate,
  resolveDevOperationHistoryFilters,
  resolveDevOperationHistoryState,
  resolveDevVersionCenterView,
  shortGitSha,
  validateDevDeliverySummary,
} from './devDelivery.mjs'
import {
  clearDevSummarySnapshot,
  formatDevSummaryCheckedAt,
  loadDevSummarySnapshot,
  readDevSummarySnapshot,
  updateDevSummarySnapshot,
} from './devSummarySnapshot.mjs'

test('交付文案只在中英文边界补空格', () => {
  assert.equal(formatDeliveryText('GitLab不可变版本'), 'GitLab 不可变版本')
  assert.equal(formatDeliveryText('入口与demo 环境版本一致'), '入口与 demo 环境版本一致')
  assert.equal(formatDeliveryText('尚无完整GitLab不可变发布版本'), '尚无完整 GitLab 不可变发布版本')
  assert.equal(formatDeliveryText('入口与正式环境版本一致'), '入口与正式环境版本一致')
  assert.equal(formatDeliveryText('当前提交已在 test 环境运行'), '当前提交已在 test 环境运行')
})

const SHA = 'a'.repeat(40)
const versionCenterPageSource = readDevWorkbenchPageSource(
  'DevVersionCenterPage.jsx'
)
const databaseMigrationPageSource = readDevWorkbenchPageSource(
  'DevDatabaseMigrationPage.jsx'
)
function response(payload, ok = true) {
  return {
    ok,
    async json() {
      return payload
    },
  }
}

test('交付摘要按证据用途和当前目标展示，未知告警保留', () => {
  const repository = 'repository_identity_unavailable'
  const versions = 'gitlab_provider_unavailable'
  const catalog = 'release_version_catalog_invalid'
  const recovery = 'recovery_evidence_unavailable'
  const demo = 'target_preflight_unavailable_demo_133'
  const testTarget = 'target_preflight_unavailable_customer_test_133'
  const summary = {
    boundaries: { target: 'demo-133' },
    issues: [repository, versions, catalog, recovery, demo, testTarget, 'unknown'].map((code) => ({ code })),
  }
  const check = (view, expected, target = 'demo-133') =>
    assert.deepEqual(deliveryViewIssues(summary, view, target).map(({ code }) => code), [...expected, 'unknown'])
  check('security', [versions, recovery, demo])
  check('drills', [versions, recovery, demo])
  check('receipt', [recovery, demo])
  check('receipt', [testTarget], 'customer-test-133')
  check('backups', [])
  check('versions', [repository, versions, catalog, demo])
  check('overview', [repository, versions, catalog, recovery, demo])
  check('overview', [repository, versions, catalog, testTarget], 'customer-test-133')
  check('topology', [testTarget], 'customer-test-133')
  check('history', [])
  check('delivery', [demo])
})

test('read-only release status does not claim unread versions or pipeline evidence is available', () => {
  const issue = {
    code: 'gitlab_provider_unavailable',
    message: '当前服务未登记 GitLab 只读凭据，版本尚未读取',
  }
  const unread = deliveryReadOnlyReleasePresentation({
    ...summaryFixture(),
    issues: [issue],
  })
  assert.equal(unread.color, 'warning')
  assert.equal(unread.label, '读取未就绪')
  assert.equal(unread.description, issue.message)
  assert.doesNotMatch(unread.title, /可查看/u)

  const versionOnly = deliveryReadOnlyReleasePresentation(summaryFixture())
  assert.equal(versionOnly.color, 'blue')
  assert.match(versionOnly.title, /版本可查看/u)
  assert.doesNotMatch(versionOnly.title, /流水线可查看/u)
  assert.match(versionOnly.description, /部署资格见目标预检/u)

  const read = deliveryReadOnlyReleasePresentation({
    ...summaryFixture(),
    timings: { pipelines: [] },
  })
  assert.doesNotMatch(read.title, /流水线/u)
  assert.doesNotMatch(read.description, /部署.*不受影响/u)
  assert.equal(
    deliveryReadOnlyReleasePresentation({
      ...summaryFixture(),
      releaseVersionPolicy: null,
    }).color,
    'warning'
  )
})

function summaryFixture() {
  return {
    kind: 'plush.dev-delivery-summary',
    status: 'success',
    generatedAt: '2026-07-29T01:00:00.000Z',
    releaseVersionPolicy: {
      schemaVersion: 'plush.release-version-catalog/v1',
      timeZone: 'Asia/Shanghai',
      date: '2026.07.29',
      nextVersion: '2026.07.29-2',
      officialVersionCount: 1,
      dateVersionCount: 1,
    },
    repository: {
      commit: SHA,
      dirty: false,
      fingerprint: 'b'.repeat(64),
    },
    versions: [
      {
        schemaVersion: 'plush.delivery-version/v1',
        status: 'published',
        tag: `artifact-${SHA}`,
        gitSha: SHA,
        version: '2026.07.29-1',
        publishedAt: '2026-07-29T01:00:00.000Z',
        url: `https://gitlab.saurick.me/saurick/plush-toy-erp/-/releases/artifact-${SHA}`,
        assets: [
          'checksums.sha256',
          'release-artifact.json',
          'release-manifest.json',
          'release-rehearsal.json',
          'sbom.cdx.json',
          'server-image.tar',
          'web-image.tar',
        ],
        artifactSummary: {
          totalBytes: 1_265_345_566,
          serverImageBytes: 1_029_740_032,
          webImageBytes: 235_604_992,
          sbomBytes: 542,
        },
        buildPerformance: {
          schemaVersion: 'plush.release-build-performance/v1',
          durationMs: 240_000,
          cacheMode: 'builder',
          completedVertexCount: 20,
          cacheHitCount: 16,
          cacheMissCount: 4,
          cacheHitRateBasisPoints: 8_000,
        },
        imageDigests: {
          server: `sha256:${'c'.repeat(64)}`,
          web: `sha256:${'d'.repeat(64)}`,
        },
        completeAssets: true,
        promotionEligible: false,
        actionClass: 'blocked',
        actionReason: 'target_identity_unavailable',
        actionsByTarget: {
          'production-133': {
            actionClass: 'blocked',
            actionReason: 'target_identity_unavailable',
          },
          'customer-test-133': {
            actionClass: 'blocked',
            actionReason: 'target_identity_unavailable',
          },
          'demo-133': {
            actionClass: 'blocked',
            actionReason: 'target_identity_unavailable',
          },
        },
      },
    ],
    target: null,
    targets: DEV_DELIVERY_TARGETS.map((target) => ({
      key: target.key,
      purpose: target.purpose,
      endpoint: target.endpoint,
      preflight: null,
      initializationPreflight: null,
    })),
    operations: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        action: 'release',
        target: 'github-release',
        gitSha: SHA,
        version: '2026.07.29-1',
        status: 'passed',
        revision: 3,
        createdAt: '2026-07-29T01:00:00.000Z',
        updatedAt: '2026-07-29T01:02:00.000Z',
        durationMs: 120_000,
        stages: [
          {
            id: 'release_dispatch',
            label: 'GitHub 发布调度',
            status: 'passed',
            durationMs: 10_000,
          },
        ],
        metrics: {
          transferBytes: 1_265_345_566,
          transferDurationMs: 65_000,
          transferBytesPerSecond: 19_466_855,
          serverArchiveBytes: 1_029_740_032,
          webArchiveBytes: 235_604_992,
          backupSizeBytes: 612_412,
          serverDigest: `sha256:${'c'.repeat(64)}`,
          webDigest: `sha256:${'d'.repeat(64)}`,
          buildPerformance: null,
        },
        issues: [],
        events: [
          {
            status: 'passed',
            at: '2026-07-29T01:02:00.000Z',
            message: 'immutable GitHub release is published',
          },
        ],
        idempotency: {
          attempt: 1,
          retryOfOperationId: null,
          rootOperationId: '11111111-1111-4111-8111-111111111111',
          requestCount: 2,
          reuseCount: 1,
          basis: ['action', 'target', 'git_sha', 'version', 'delivery_inputs'],
        },
        retry: {
          allowed: false,
          reason: 'terminal_no_retry_needed',
        },
        confirmationRequired: '',
        terminal: true,
      },
    ],
    issues: [],
    documentSync: { total: 4, blocked: 0, review: 0, broken: 0, unverified: 0, ready: true },
    boundaries: {
      provider: 'gitlab',
      releaseDispatchAllowed: true,
      target: 'demo-133',
      targets: ['demo-133', 'customer-test-133', 'production-133'],
      browserShellAccess: false,
      targetBuildAllowed: false,
      automaticRetryAllowed: false,
      automaticDatabaseDownMigration: false,
    },
  }
}

test('version center uses fixed dev-only routes and engineering truth source', () => {
  assert.equal(DEV_VERSION_CENTER_ROUTE, '/__dev/version-center')
  assert.equal(DEV_DELIVERY_SUMMARY_API_PATH, '/__dev/api/delivery/summary')
  assert.equal(
    DEV_DELIVERY_OPERATION_API_PREFIX,
    '/__dev/api/delivery/operations'
  )
})

test('target cache metrics require exact identity evidence and use Chinese presentation', () => {
  const metrics = {
    ...summaryFixture().operations[0].metrics,
    targetCacheHit: true,
    targetImageCacheHit: true,
    targetCacheSource: 'formal',
    avoidedTransferBytes: 1_325_933_239,
    avoidedTransferDurationMs: 114_267,
    avoidedTransferBaselineOperationId: '22222222-2222-4222-8222-222222222222',
    dockerLoadSkipped: true,
    cacheBasis: [
      'release_manifest_sha256',
      'archive_sha256',
      'registry_digest',
      'docker_content_id',
      'embedded_git_sha',
    ],
    stillExecutedChecks: ['migration', 'health', 'ready', 'public_entry'],
  }
  const summary = summaryFixture()
  summary.operations[0] = { ...summary.operations[0], metrics }
  assert.equal(validateDevDeliverySummary(summary).status, 'success')
  assert.deepEqual(deliveryTargetCachePresentation(metrics), {
    status: '目标缓存命中',
    source: '正式保留版本缓存',
    basis: [
      '发布清单校验和',
      '制品归档校验和',
      '镜像仓库摘要',
      'Docker 内容标识',
      '镜像内完整 Git SHA',
    ],
    stillExecuted: ['数据库迁移', '健康检查', '就绪检查', '公网入口读回'],
  })
  assert.throws(
    () =>
      validateDevDeliverySummary({
        ...summary,
        operations: [
          {
            ...summary.operations[0],
            metrics: { ...metrics, cacheBasis: ['archive_sha256'] },
          },
        ],
      }),
    /operation/u
  )
})

test('delivery summary keeps incomplete releases alongside complete versions and rejects false eligibility', async () => {
  const summary = summaryFixture()
  const complete = summary.versions[0]
  const sha = 'b'.repeat(40)
  const incomplete = {
    ...complete,
    version: '2026.07.29-2',
    gitSha: sha,
    tag: `artifact-${sha}`,
    url: complete.url.replace(SHA, sha),
    assets: complete.assets.filter((name) => name !== 'release-rehearsal.json'),
    completeAssets: false,
  }
  summary.versions.push(incomplete)
  const client = createDevDeliveryClient({ fetchImpl: async () => response(summary) })
  assert.deepEqual((await client.summary()).versions.map((v) => v.completeAssets), [true, false])
  for (const invalid of [{ completeAssets: true }, { promotionEligible: true }]) {
    assert.throws(() => validateDevDeliverySummary({
      ...summary,
      versions: [complete, { ...incomplete, ...invalid }],
    }), /version/u)
  }
})

test('delivery summary requires both target contracts and no-shell boundaries', () => {
  assert.equal(validateDevDeliverySummary(summaryFixture()).status, 'success')
  for (const generatedAt of [
    'not-a-time',
    '2026-08-31',
    '2026-08-31T12:00:00',
  ]) {
    assert.throws(
      () =>
        validateDevDeliverySummary({
          ...summaryFixture(),
          generatedAt,
        }),
      /generation/u
    )
  }
  assert.throws(
    () =>
      validateDevDeliverySummary({
        ...summaryFixture(),
        boundaries: {
          ...summaryFixture().boundaries,
          browserShellAccess: true,
        },
      }),
    /contract/u
  )
  assert.throws(
    () =>
      validateDevDeliverySummary({
        ...summaryFixture(),
        boundaries: {
          ...summaryFixture().boundaries,
          releaseDispatchAllowed: 'yes',
        },
      }),
    /contract/u
  )
  assert.throws(
    () =>
      validateDevDeliverySummary({
        ...summaryFixture(),
        versions: [
          {
            ...summaryFixture().versions[0],
            gitSha: 'not-a-sha',
          },
        ],
      }),
    /version/u
  )
  for (const publishedAt of ['', 'not-a-date', '2026-07-29']) {
    assert.throws(
      () =>
        validateDevDeliverySummary({
          ...summaryFixture(),
          versions: [
            {
              ...summaryFixture().versions[0],
              publishedAt,
            },
          ],
        }),
      /version/u
    )
  }
  const deployed = summaryFixture()
  deployed.target = {
    target: 'demo-133',
    purpose: 'project-demo-simulated',
    status: 'passed',
    remote: {
      runtime: { serverSha: SHA, webSha: SHA },
      publicEntry: {
        status: 'passed',
        container: `plush-toy-erp-demo-web-public-${SHA.slice(0, 8)}`,
        gitSha: SHA,
        health: 'passed',
        provider: 'passed',
        endpoint: 'https://demo.yoyoosun.net',
      },
    },
  }
  deployed.targets = deployed.targets.map((descriptor) =>
    descriptor.key === 'demo-133'
      ? { ...descriptor, preflight: deployed.target }
      : descriptor
  )
  assert.equal(validateDevDeliverySummary(deployed).target.status, 'passed')
  const initializationEvidence = {
    schemaVersion: 'plush.target-initialization-preflight/v1',
    generatedAt: '2026-07-29T01:00:00.000Z',
    status: 'eligible',
    target: 'customer-test-133',
    purpose: 'customer-clean-acceptance',
    customer: 'yoyoosun',
    trialTarget: 'customer-trial-133',
    remote: {
      schemaVersion: 'plush.remote-target-initialization-preflight/v1',
      status: 'eligible',
      target: 'customer-test-133',
      host: { hostname: 'r640', user: 'simon' },
      rootState: 'absent',
      conflicts: {
        targetContainers: 0,
        targetNetworks: 0,
        publicContainers: 0,
        tcpPorts: 0,
        udpPorts: 0,
      },
      capacity: {
        availableBytes: 64 * 1024 ** 3,
        minimumAvailableBytes: 30 * 1024 ** 3,
      },
      tooling: 'passed',
      atlas: 'passed',
      baseImages: 'passed',
      blockers: [],
    },
    blockers: [],
    nextAction:
      'initialize this pristine registered target from one immutable release',
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsSshTarget: false,
      containsAbsolutePaths: false,
    },
  }
  const pristine = summaryFixture()
  pristine.targets = pristine.targets.map((descriptor) =>
    descriptor.key === 'customer-test-133'
      ? { ...descriptor, initializationPreflight: initializationEvidence }
      : descriptor
  )
  assert.equal(
    validateDevDeliverySummary(pristine).targets[1].initializationPreflight
      .status,
    'eligible'
  )
  const mismatchedPublicEntry = {
    ...deployed.target,
    remote: {
      ...deployed.target.remote,
      publicEntry: {
        ...deployed.target.remote.publicEntry,
        gitSha: 'f'.repeat(40),
      },
    },
  }
  assert.throws(
    () =>
      validateDevDeliverySummary({
        ...deployed,
        target: mismatchedPublicEntry,
        targets: deployed.targets.map((descriptor) =>
          descriptor.key === 'demo-133'
            ? { ...descriptor, preflight: mismatchedPublicEntry }
            : descriptor
        ),
      }),
    /target evidence/u
  )
  const blockedEvidence = {
    ...deployed.target,
    status: 'blocked',
    remote: {
      runtime: { serverSha: SHA, webSha: 'unknown' },
      publicEntry: {
        ...deployed.target.remote.publicEntry,
        status: 'blocked',
        gitSha: 'unknown',
        health: 'failed',
        provider: 'failed',
      },
    },
  }
  const blockedTarget = {
    ...deployed,
    target: blockedEvidence,
    targets: deployed.targets.map((descriptor) =>
      descriptor.key === 'demo-133'
        ? { ...descriptor, preflight: blockedEvidence }
        : descriptor
    ),
  }
  assert.equal(
    validateDevDeliverySummary(blockedTarget).target.status,
    'blocked'
  )
  assert.throws(
    () =>
      validateDevDeliverySummary({
        ...summaryFixture(),
        versions: [
          {
            ...summaryFixture().versions[0],
            buildPerformance: {
              ...summaryFixture().versions[0].buildPerformance,
              cacheHitCount: 19,
            },
          },
        ],
      }),
    /version/u
  )
})

test('delivery summary accepts dedicated database rebuild records without generic retry', () => {
  const summary = summaryFixture()
  summary.operations = [
    {
      ...summary.operations[0],
      action: 'rebuild-database',
      target: 'customer-test-133',
      status: 'failed',
      stages: summary.operations[0].stages.map((stage) => ({
        ...stage,
        status: 'failed',
      })),
      events: [
        {
          status: 'failed',
          at: summary.operations[0].updatedAt,
          message: 'database rebuild failed within a recovered boundary',
        },
      ],
      retry: {
        allowed: false,
        reason: 'action_not_retryable',
      },
    },
  ]

  const operation = validateDevDeliverySummary(summary).operations[0]
  assert.equal(operation.action, 'rebuild-database')
  assert.deepEqual(operation.retry, {
    allowed: false,
    reason: 'action_not_retryable',
  })
})

test('delivery operations require timezone-bearing ordered event timestamps', () => {
  const assertInvalidTimeline = (change) => {
    const summary = summaryFixture()
    const operation = {
      ...summary.operations[0],
      events: summary.operations[0].events.map((event) => ({ ...event })),
    }
    summary.operations = [change(operation)]
    assert.throws(() => validateDevDeliverySummary(summary), /operation/u)
  }

  assertInvalidTimeline((operation) => ({
    ...operation,
    createdAt: '2026-07-29T01:00:00',
  }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    updatedAt: '2026-07-29T00:59:00.000Z',
    events: [
      {
        ...operation.events[0],
        at: '2026-07-29T00:59:00.000Z',
      },
    ],
  }))
  assertInvalidTimeline((operation) => ({ ...operation, events: [] }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    idempotency: { ...operation.idempotency, reuseCount: 3 },
  }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    retry: { allowed: true, reason: 'explicit_retry_available' },
  }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    events: [{ ...operation.events[0], at: '2026-07-29T01:02:00' }],
  }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    events: [{ ...operation.events[0], status: 'running' }],
  }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    events: [{ ...operation.events[0], message: '' }],
  }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    events: [
      {
        status: 'running',
        at: '2026-07-29T01:01:30.000Z',
        message: 'operation is running',
      },
      {
        status: 'running',
        at: '2026-07-29T01:01:00.000Z',
        message: 'event order drifted',
      },
      operation.events[0],
    ],
  }))
  assertInvalidTimeline((operation) => ({
    ...operation,
    events: [
      {
        ...operation.events[0],
        at: '2026-07-29T01:01:59.000Z',
      },
    ],
  }))
})

test('delivery browser client exposes evidence reads only', () => {
  const client = createDevDeliveryClient()
  assert.deepEqual(Object.keys(client).sort(), ['history', 'operation', 'summary'])
})

test('delivery version actions remain isolated by deployment target', () => {
  const version = summaryFixture().versions[0]
  const demoVersion = deliveryVersionForTarget(version, 'demo-133')
  assert.equal(demoVersion.actionClass, 'blocked')
  assert.equal(demoVersion.gitSha, SHA)
  assert.equal(deliveryVersionForTarget(version, 'unknown'), null)
})

test('delivery presentation helpers are deterministic and bounded', () => {
  assert.deepEqual(
    deliveryIdempotencyPresentation(summaryFixture().operations[0].idempotency),
    {
      label: '首次执行，已合并 1 个重复请求',
      basis: ['交付动作', '固定目标', 'Exact-SHA', '版本', '发布输入'],
    }
  )
  assert.equal(
    deliveryRetryPresentation({ reason: 'target_readback_required' }),
    '结果未知，必须先读回目标'
  )
  assert.equal(
    deliveryRetryPresentation({ reason: 'action_not_retryable' }),
    '该动作须返回专用流程处理，不能在此重试'
  )
  assert.equal(shortGitSha(SHA), 'aaaaaaaaaaaa')
  assert.equal(shortGitSha('bad'), '未证明')
  assert.equal(formatDeliveryBytes(30 * 1024 ** 3), '30.0 GiB')
  assert.equal(formatDeliveryBytes(512), '512 B')
  assert.equal(formatDeliveryRate(20 * 1024 ** 2), '20.0 MiB/s')
  assert.equal(formatDeliveryPercent(8_125), '81.3%')
  assert.equal(formatDeliveryDuration(950), '950 ms')
  assert.equal(formatDeliveryDuration(5_400), '5.4 秒')
  assert.equal(formatDeliveryDuration(125_000), '2 分 5 秒')
  assert.equal(deliveryStatusPresentation('not_proven').label, '结果未证明')
  assert.equal(deliveryStatusPresentation('success').label, '成功')
  assert.equal(
    deliveryOperationMessagePresentation(
      'target promotion and basic runtime verification passed'
    ).label,
    '133 显式版本提升与基础运行核验已通过'
  )
  assert.equal(
    deliveryOperationMessagePresentation(
      'fresh database generation and basic runtime verification passed'
    ).label,
    '全新数据代与基础运行核验已通过'
  )
  assert.match(
    deliveryOperationMessagePresentation('Future executor event').title,
    /Future executor event/u
  )
  assert.deepEqual(deliveryOperationDetailPresentation({ action: 'release' }), {
    title: '制品发布详情',
    timingLabel: '控制台发布操作历时',
    metricsKind: 'release',
    metricsTitle: '构建与制品',
    scopeNote: '本次仅发布不可变制品，未向 demo 或 test 执行部署。',
  })
  assert.equal(
    deliveryOperationDetailPresentation({
      action: 'promote',
      promotionMode: 'initialize',
    }).title,
    '首次部署详情'
  )
  assert.equal(
    deliveryOperationDetailPresentation({ action: 'promote' }).title,
    '版本部署详情'
  )
  assert.equal(
    deliveryOperationDetailPresentation({ action: 'rollback' }).metricsTitle,
    '目标回滚与传输'
  )
  assert.equal(
    deliveryOperationDetailPresentation({ action: 'rebuild-database' })
      .timingLabel,
    '控制台数据重建操作历时'
  )
})

test('operation history filters normalize invalid input and compose useful dimensions', () => {
  const operations = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      action: 'release',
      target: 'gitlab-release',
      version: '2026.08.31-10',
      gitSha: 'a'.repeat(40),
      status: 'passed',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      action: 'promote',
      target: 'demo-133',
      version: '2026.08.31-9',
      gitSha: 'b'.repeat(40),
      status: 'failed',
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      action: 'rollback',
      target: 'customer-test-133',
      version: '2026.08.31-8',
      gitSha: 'c'.repeat(40),
      status: 'not_proven',
    },
  ]

  assert.deepEqual(
    resolveDevOperationHistoryFilters({
      action: 'unknown',
      result: 'unknown',
      target: 'unknown',
      keyword: '  2026.08.31  ',
    }),
    {
      action: DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
      result: DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
      target: 'demo-133',
      keyword: '2026.08.31',
    }
  )
  assert.deepEqual(
    filterDevOperationHistory(operations, {
      result: DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION,
    }).map((operation) => operation.id),
    [operations[1].id]
  )
  assert.deepEqual(
    filterDevOperationHistory(operations, {
      result: DEV_VERSION_CENTER_HISTORY_RESULT_PASSED,
      action: 'release',
      target: 'gitlab-release',
      keyword: '11111111',
    }).map((operation) => operation.id),
    [operations[0].id]
  )
  assert.deepEqual(
    filterDevOperationHistory(operations, { keyword: 'BBBBBBBBBBBB' }).map(
      (operation) => operation.id
    ),
    [operations[1].id]
  )
  assert.deepEqual(DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS, {
    action: 'history_action',
    result: 'history_result',
    target: 'history_target',
    keyword: 'history_q',
  })
})

test('dev summary snapshots stay in memory, deduplicate refreshes and retain the last good result', async () => {
  const key = 'test-summary'
  const checkedAt = '2026-08-07T03:04:05.000Z'
  clearDevSummarySnapshot(key)
  let loads = 0
  const firstLoad = loadDevSummarySnapshot(
    key,
    async () => {
      loads += 1
      await Promise.resolve()
      return { status: 'success', revision: 1 }
    },
    { now: () => checkedAt }
  )
  const repeatedLoad = loadDevSummarySnapshot(key, async () => {
    throw new Error('同一缓存键不应重复读取')
  })

  assert.strictEqual(repeatedLoad, firstLoad)
  const snapshot = await firstLoad
  assert.equal(loads, 1)
  assert.deepEqual(snapshot, {
    summary: { status: 'success', revision: 1 },
    checkedAt,
  })
  assert.strictEqual(readDevSummarySnapshot(key), snapshot)

  const updated = updateDevSummarySnapshot(key, (summary) => ({
    ...summary,
    revision: 2,
  }))
  assert.equal(updated.checkedAt, checkedAt)
  assert.equal(updated.summary.revision, 2)

  await assert.rejects(
    loadDevSummarySnapshot(key, async () => {
      throw new Error('offline')
    }),
    /offline/u
  )
  assert.strictEqual(readDevSummarySnapshot(key), updated)
  assert.equal(formatDevSummaryCheckedAt('not-a-date'), '尚未核对')
  assert.notEqual(formatDevSummaryCheckedAt(checkedAt), '尚未核对')
  clearDevSummarySnapshot(key)
  assert.equal(readDevSummarySnapshot(key), null)
})

test('version center page does not expose shell, SSH or arbitrary target inputs', () => {
  const source = versionCenterPageSource
  assert.match(source, /exact-SHA/u)
  assert.match(source, /DEV_DELIVERY_TARGETS/u)
  assert.doesNotMatch(source, /admin\.yoyoosun\.net/u)
  assert.match(source, /查看详情/u)
  assert.match(source, /公网入口/u)
  assert.match(source, /formatDeliveryText\(`入口与.*版本一致`\)/u)
  assert.match(source, /aria-label="版本与制品清单"/u)
  assert.match(source, /aria-label="发布与部署操作记录"/u)
  assert.match(source, /headAlreadyPublished/u)
  assert.match(source, /当前 SHA 已发布并部署，无需重复发布/u)
  assert.match(source, /deliveryOperationMessagePresentation/u)
  const guide = resolveDevWorkspaceTool(DEV_VERSION_GUIDE_ROUTE)
  assert.equal(guide.tool.key, 'version-center')
  assert.equal(guide.primaryView.label, '候选资格')
  assert.equal(guide.view.label, '发布指引')
  assert.match(source, /发布指引/u)
  assert.match(source, /四处操作各管什么/u)
  assert.match(source, /Codex \/ 本地终端/u)
  assert.match(source, /先判断能不能继续/u)
  assert.match(source, /自动续办怎么交接/u)
  assert.match(source, /AUTOMATION_EXECUTION_HANDOFF_FLOW/u)
  assert.match(source, /先删除本次等待心跳/u)
  assert.match(source, /label="等待心跳移除与执行阶段交接流程"/u)
  assert.match(source, /删除失败时不得开始写入、Git 或部署动作/u)
  assert.match(source, /Git 索引锁怎么处理/u)
  assert.match(source, /GIT_INDEX_LOCK_RECOVERY_FLOW/u)
  assert.match(source, /flowchart LR/u)
  assert.match(source, /有活动 owner、仓库 Git 进程/u)
  assert.match(source, /同盘隔离锁与 PID 旁车/u)
  assert.match(source, /候选不同或损坏/u)
  assert.match(source, /<DiagramViewer/u)
  assert.match(source, /label="Git index[.]lock 检查与恢复流程"/u)
  assert.match(source, /不因“非空锁”重复请求确认/u)
  assert.match(source, /禁止 force push、跳过质量门禁/u)
  assert.doesNotMatch(source, /href=\{[\s\S]*?DEV_VERSION_GUIDE_ROUTE/u)
  assert.match(source, /aria-label="当前发布结论与下一步"/u)
  assert.match(source, /summary[?][.]boundaries[?][.]releaseDispatchAllowed/u)
  assert.match(source, /deliveryReadOnlyReleasePresentation\(summary\)/u)
  assert.doesNotMatch(source, /当前只加载 GitLab 只读凭据/u)
  assert.match(source, /<AppSelect\b[^>]*label="部署环境"[^>]*value=\{selectedTargetKey\}[^>]*allowClear=\{false\b[^>]*onChange=\{setSelectedTargetKey\}/u)
  assert.match(source, /selectedTargetDefinition[.]dataBoundary/u)
  assert.doesNotMatch(source, /erp-dev-version-target-selector__boundaries/u)
  assert.doesNotMatch(
    source,
    /(?:spawn|child_process|192[.]168|\/home\/simon)/iu
  )
  assert.doesNotMatch(source, /name=["'](?:host|path|command|target)["']/iu)
})

test('version center keeps critical state visible and uses stable tab pagination contracts', () => {
  assert.equal(
    resolveDevVersionCenterView(''),
    DEV_VERSION_CENTER_VIEW_VERSIONS
  )
  assert.equal(
    resolveDevVersionCenterView('unexpected'),
    DEV_VERSION_CENTER_VIEW_VERSIONS
  )
  assert.equal(
    resolveDevVersionCenterView(DEV_VERSION_CENTER_VIEW_OVERVIEW),
    DEV_VERSION_CENTER_VIEW_OVERVIEW
  )
  assert.equal(
    resolveDevVersionCenterView(DEV_VERSION_CENTER_VIEW_HISTORY),
    DEV_VERSION_CENTER_VIEW_HISTORY
  )
  assert.match(
    versionCenterPageSource,
    /searchParams[.]getAll\(\s*DEV_VERSION_CENTER_VIEW_QUERY_KEY/u
  )
  assert.match(versionCenterPageSource, /requestedViewCount !== 1/u)
  assert.match(versionCenterPageSource, /requestedCount !== 1/u)
  assert.match(versionCenterPageSource, /useState\(DEFAULT_BUSINESS_PAGE_SIZE\)/u)
  assert.equal(
    resolveDevOperationHistoryState({ initialLoading: true }),
    'loading'
  )
  assert.equal(
    resolveDevOperationHistoryState({ loadError: 'unreadable' }),
    'failure'
  )
  assert.equal(
    resolveDevOperationHistoryState({
      loadError: 'latest read failed',
      hasSummary: true,
      summaryFresh: false,
      operationCount: 2,
    }),
    'stale'
  )
  assert.equal(
    resolveDevOperationHistoryState({
      hasSummary: true,
      summaryFresh: true,
      operationCount: 0,
    }),
    'empty'
  )
  assert.equal(
    resolveDevOperationHistoryState({
      hasSummary: true,
      summaryFresh: true,
      operationCount: 2,
    }),
    'normal'
  )

  assert.match(versionCenterPageSource, /useSearchParams/u)
  assert.equal(resolveDevVersionCenterView('topology'), DEV_VERSION_CENTER_VIEW_TOPOLOGY)
  assert.match(versionCenterPageSource, /label: '版本与部署'/u)
  assert.match(versionCenterPageSource, /label: '部署拓扑'/u)
  assert.match(versionCenterPageSource, /dataSource=\{filteredVersions\}/u)
  assert.doesNotMatch(versionCenterPageSource, /label: '发布与部署耗时'/u)
  assert.match(versionCenterPageSource, /label: '操作记录'/u)
  assert.match(versionCenterPageSource, /筛选发布与部署记录/u)
  assert.match(versionCenterPageSource, /搜索版本、SHA 或操作 ID/u)
  assert.match(
    versionCenterPageSource,
    /dataSource=\{filteredHistoryOperations\}/u
  )
  assert.match(versionCenterPageSource, /没有符合筛选条件的记录/u)
  assert.match(versionCenterPageSource, /执行与重试/u)
  assert.match(versionCenterPageSource, /deliveryIdempotencyPresentation\(operationDetail\.idempotency\)/u)
  assert.match(versionCenterPageSource, /<Text strong>\{operationDetailIdempotency\.label\}<\/Text>/u)
  assert.doesNotMatch(versionCenterPageSource, /retry-operation|再次尝试/u)
  assert.doesNotMatch(versionCenterPageSource, /label: '幂等/u)
  assert.match(
    versionCenterPageSource,
    /<CurrentDeliveryOperations[\s\S]*operations=\{openOperations\}/u
  )
  assert.match(
    versionCenterPageSource,
    /operationHistoryState === 'failure' \? historyStatistics : \([\s\S]*?<WorkbenchRecordList/u
  )
  assert.doesNotMatch(versionCenterPageSource, /DevPipelineStatusStrip/u)
  assert.match(versionCenterPageSource, /保留与可用性说明/u)
  assert.doesNotMatch(versionCenterPageSource, /href=\{record.url\} target="_blank"/u)
  assert.match(
    versionCenterPageSource,
    /value=\{strictProof[?][.]receipt[?][.]finishedAt\}/u
  )
  assert.match(
    versionCenterPageSource,
    /const latest = versionsUnavailable \? null : versions\[0\][\s\S]*?value=\{latest[?][.]publishedAt\}/u
  )
  assert.match(
    versionCenterPageSource,
    /value=\{operationDetail[.]createdAt\}/u
  )
  assert.match(
    versionCenterPageSource,
    /value=\{operationDetail[.]updatedAt\}/u
  )
  assert.match(versionCenterPageSource, /value=\{event[.]at\}/u)
  assert.match(
    versionCenterPageSource,
    /versionPagination: createBusinessTablePagination\(\{[\s\S]*?pageSize: versionSize/u
  )
  assert.match(
    versionCenterPageSource,
    /historyPagination: createBusinessTablePagination\(\{[\s\S]*?pageSize: historySize/u
  )
  assert.match(
    versionCenterPageSource,
    /<CurrentDeliveryOperations[\s\S]*<Tabs/u
  )
})

test('version center separates deployment decisions from pipeline timing', () => {
  assert.match(
    versionCenterPageSource,
    /key: DEV_VERSION_CENTER_VIEW_OVERVIEW[\s\S]*?\{versionOverview\}/u
  )
  assert.doesNotMatch(versionCenterPageSource, /DevPipelineTimingPanel|发布与部署耗时/u)
  assert.match(
    versionCenterPageSource,
    /<AppReadTable[^>]*aria-label="发布状态摘要"/u
  )
})

test('migration recovery alone can confirm a plan and the version page only reads evidence', () => {
  assert.equal(
    databaseMigrationPageSource.match(/确认升级并重启/gu)?.length,
    2,
    'one ready-state button and its confirmation modal may share the action label'
  )
  assert.equal(
    databaseMigrationPageSource.match(/setConfirmationOperation\(record\)/gu)
      ?.length || 0,
    0,
    'operation history must stay read-only'
  )
  assert.match(
    databaseMigrationPageSource,
    /cancelButtonProps=\{\{[\s\S]*?disabled:[\s\S]*?execute:/u
  )
  assert.match(databaseMigrationPageSource, /danger: true/u)
  assert.match(
    databaseMigrationPageSource,
    /window[.]setTimeout\(poll, OPERATION_POLL_INTERVAL_MS\)/u
  )
  assert.doesNotMatch(databaseMigrationPageSource, /setInterval\(async/u)

  assert.doesNotMatch(versionCenterPageSource, /performAction|client[.]action|setReleaseModalOpen|prepare-database-rebuild|放弃计划|确认回滚/u)
  assert.match(versionCenterPageSource, /hasOpenOperation/u)
  assert.match(versionCenterPageSource, /POLLING_OPERATION_STATUSES/u)
  assert.match(versionCenterPageSource, /setOperationPollError/u)
})

test('delivery pages keep cached summaries visible while rechecking and gate writes on fresh state', () => {
  for (const source of [versionCenterPageSource, databaseMigrationPageSource]) {
    assert.match(source, /readDevSummarySnapshot/u)
    assert.match(source, /loadDevSummarySnapshot/u)
    assert.match(source, /loading=\{initialLoading\}/u)
    assert.match(source, /summaryFresh/u)
    assert.match(source, /上次(核对)?结果/u)
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB/u)
  }
  assert.match(versionCenterPageSource, /正在后台核对/u)
  assert.match(databaseMigrationPageSource, /refreshing\s*\? `核对中 · 上次 \$\{formatDevSummaryCheckedAt\(checkedAt\)\}/u)
  assert.match(databaseMigrationPageSource, /上次 \$\{formatDevSummaryCheckedAt\(checkedAt\)\} · 仅供参考/u)
  assert.match(
    versionCenterPageSource,
    /const canDispatch = Boolean\([\s\S]*?summaryFresh/u
  )
  assert.match(
    databaseMigrationPageSource,
    /const canPrepare =[\s\S]*?summaryFresh/u
  )
  assert.match(
    databaseMigrationPageSource,
    /else if \(readOnly \|\| planStatus === 'unverified'\) \{\s*nextAction = null\s*\} else if \(readyOperation\)[\s\S]*?disabled=\{!summaryFresh \|\| Boolean\(actionKey\)\}/u
  )
  assert.match(
    databaseMigrationPageSource,
    /disabled:\s*!summaryFresh \|\|\s*readOnly \|\|\s*!confirmationOperation \|\|[\s\S]*?confirmationOperation\.plan\?\.hash !== readyOperation\?\.plan\?\.hash/u
  )
  assert.match(
    databaseMigrationPageSource,
    /summaryRef\.current\?\.readOnly !== false/u
  )
})

test('history client validates bounded server pages and statistics without loading the summary window', async () => {
  const operation = summaryFixture().operations[0]
  const data = {
    kind: 'plush.dev-delivery-history',
    target: operation.target,
    integrity: { unreadableOperations: 0, unreadableRequests: 0 },
    generatedAt: '2026-10-22T14:00:00Z',
    page: 5,
    pageSize: 50,
    total: 231,
    matched: 231,
    operations: Array.from({ length: 31 }, () => operation),
    statistics: {
      counts: {
        passed: 231,
        failed: 0,
        blocked: 0,
        not_proven: 0,
        abandoned: 0,
        invalidated: 0,
      },
      passedDurationSamples: 231,
      passedDurationMedianMs: 1000,
    },
  }
  let requested
  const client = createDevDeliveryClient({
    fetchImpl: async (url) => {
      requested = new URL(url, 'http://localhost')
      return response(data)
    },
  })
  assert.equal(
    (
      await client.history({
        page: 5,
        keyword: '2026',
        target: operation.target,
      })
    ).total,
    231
  )
  assert.equal(requested.pathname, '/__dev/api/delivery/operations')
  assert.equal(requested.searchParams.get('page'), '5')
  assert.equal(requested.searchParams.get('pageSize'), '50')
  assert.equal(requested.searchParams.get('keyword'), '2026')
  data.statistics.counts.passed = 230
  await assert.rejects(client.history(), /发布历史响应无效/u)
})

test('operation details reject unrelated or executable trace links', async () => {
  const operation = summaryFixture().operations[0]
  const base = 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/'
  operation.trace = {
    commitUrl: `${base}commit/${operation.gitSha}`,
    pipelinesUrl: `${base}commit/${operation.gitSha}/pipelines`,
    releaseUrl: `${base}releases/artifact-${operation.gitSha}`,
    pipelineUrl: `${base}pipelines/91`,
  }
  const client = createDevDeliveryClient({
    fetchImpl: async () =>
      response({ kind: 'plush.dev-delivery-operation-result', operation }),
  })
  assert.equal(
    (await client.operation(operation.id)).trace.pipelineUrl,
    `${base}pipelines/91`
  )
  // Malformed evidence must never turn a trace link into executable code.
  // eslint-disable-next-line no-script-url
  operation.trace.commitUrl = 'javascript:alert(1)'
  await assert.rejects(
    client.operation(operation.id),
    /trace links are invalid/u
  )
})

test('record reads retry one transient failure, bound timeouts and cancel without retrying', async () => {
  const operation = summaryFixture().operations[0]
  let attempts = 0
  const client = createDevDeliveryClient({
    fetchImpl: async () => {
      attempts += 1
      if (attempts === 1) throw new TypeError('network disconnected')
      return response({
        kind: 'plush.dev-delivery-operation-result',
        operation,
      })
    },
  })
  assert.equal(
    (await client.operation(operation.id, { target: operation.target })).id,
    operation.id
  )
  assert.equal(attempts, 2)
  attempts = 0
  const timeoutClient = createDevDeliveryClient({
    readTimeoutMs: 5,
    fetchImpl: async (url, { signal }) => {
      attempts += 1
      return new Promise((resolve, reject) => {
        if (signal.aborted) reject(signal.reason)
        else {
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          })
        }
      })
    },
  })
  await assert.rejects(timeoutClient.operation(operation.id), {
    name: 'TimeoutError',
  })
  assert.equal(attempts, 2)
  const controller = new AbortController()
  attempts = 0
  const pending = timeoutClient.operation(operation.id, {
    signal: controller.signal,
  })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(attempts, 1)
})

test('record reads reject cross-environment responses and do not retry contract failures', async () => {
  const operation = summaryFixture().operations[0]
  let attempts = 0
  const client = createDevDeliveryClient({
    fetchImpl: async () => {
      attempts += 1
      return response({
        kind: 'plush.dev-delivery-operation-result',
        operation,
      })
    },
  })
  const wrongTarget =
    operation.target === 'production-133' ? 'demo-133' : 'production-133'
  await assert.rejects(
    client.operation(operation.id, { target: wrongTarget }),
    /环境不匹配/u
  )
  assert.equal(attempts, 1)
  const data = {
    kind: 'plush.dev-delivery-history',
    target: wrongTarget,
    integrity: { unreadableOperations: 0, unreadableRequests: 0 },
    page: 1,
    pageSize: 50,
    total: 1,
    matched: 1,
    operations: [operation],
    statistics: {
      counts: {
        passed: 1,
        failed: 0,
        blocked: 0,
        not_proven: 0,
        abandoned: 0,
        invalidated: 0,
      },
      passedDurationSamples: 1,
      passedDurationMedianMs: 10,
    },
  }
  const historyClient = createDevDeliveryClient({
    fetchImpl: async () => response(data),
  })
  await assert.rejects(
    historyClient.history({ target: wrongTarget }),
    /环境不匹配/u
  )
  data.target = operation.target
  await assert.rejects(
    historyClient.history({ target: wrongTarget }),
    /发布历史响应无效/u
  )
})

test('archived execution records stay read-only and reject a forged retry grant', () => {
  const summary = summaryFixture()
  const operation = summary.operations[0]
  operation.source = 'gitlab_archive'
  operation.target = 'demo-133'
  operation.action = 'promote'
  operation.retry = deliveryOperationRetryPolicy(operation)
  assert.deepEqual(operation.retry, {
    allowed: false,
    reason: 'archived_operation_read_only',
  })
  assert.equal(
    validateDevDeliverySummary(summary).operations[0].source,
    'gitlab_archive'
  )
  operation.retry.allowed = true
  assert.throws(() => validateDevDeliverySummary(summary))
})

test('发版文档只在计数完整且清零时通过，缺证、过期或混合错误均可辨认', () => {
  const { documentSync } = summaryFixture()
  assert.equal(releaseDocumentPresentation(documentSync).ready, true)
  const issue = releaseDocumentPresentation({ ...documentSync, review: 2, blocked: 1, broken: 1 })
  assert.equal(issue.ready, false)
  assert.equal(issue.title, '文档待复核 2 篇，正式发版前请先核对清零')
  assert.match(issue.detail, /需修正 1 篇，失效引用 1 处/u)
  for (const invalid of [null, {}, { ...documentSync, review: -1 }, { ...documentSync, unverified: 1 }, { ...documentSync, ready: false }]) {
    assert.equal(releaseDocumentPresentation(invalid).ready, false)
  }
})
