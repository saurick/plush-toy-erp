import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_VERSION_GUIDE_ROUTE } from './devRoutes.mjs'
import { resolveDevWorkspaceTool } from './devWorkspaceTools.mjs'
import { readDevWorkbenchPageSource } from '../../../scripts/test/pageSources.mjs'

import {
  DEV_DELIVERY_ACTION_API_PATH,
  DEV_DELIVERY_OPERATION_API_PREFIX,
  DEV_DELIVERY_SESSION_API_PATH,
  DEV_DELIVERY_SUMMARY_API_PATH,
  DEV_DELIVERY_TARGETS,
  DEV_VERSION_CENTER_HISTORY_FILTER_ALL,
  DEV_VERSION_CENTER_HISTORY_FILTER_QUERY_KEYS,
  DEV_VERSION_CENTER_HISTORY_PAGE_SIZE,
  DEV_VERSION_CENTER_HISTORY_RESULT_ATTENTION,
  DEV_VERSION_CENTER_HISTORY_RESULT_PASSED,
  DEV_VERSION_CENTER_ROUTE,
  DEV_VERSION_CENTER_VERSION_PAGE_SIZE,
  DEV_VERSION_CENTER_VIEW_HISTORY,
  DEV_VERSION_CENTER_VIEW_OVERVIEW,
  DEV_VERSION_CENTER_VIEW_PIPELINE,
  DEV_VERSION_CENTER_VIEW_VERSIONS,
  createDeliveryIdempotencyKey,
  createDevDeliveryClient,
  deliveryOperationMessagePresentation,
  deliveryReadOnlyReleasePresentation,
  deliveryOperationDetailPresentation,
  deliveryIdempotencyPresentation,
  deliveryPipelinePresentation,
  deliveryPipelineRunMode,
  deliveryPipelineRunModePresentation,
  deliveryRetryPresentation,
  deliveryOperationRetryPolicy,
  deliveryStatusPresentation,
  deliveryTargetCachePresentation,
  deliveryVersionActionKind,
  deliveryVersionForTarget,
  filterDevOperationHistory,
  findLatestTransferredPromotion,
  formatDeliveryBytes,
  formatDeliveryDuration,
  formatDeliveryPercent,
  formatDeliveryRate,
  isDevInitialCustomerConfigActivationReady,
  resolveDevOperationHistoryFilters,
  resolveDevOperationHistoryState,
  resolveDevVersionCenterView,
  shortGitSha,
  summarizePipelineStatus,
  validateDevDeliverySummary,
  validatePipelineTimings,
} from './devDelivery.mjs'
import {
  clearDevSummarySnapshot,
  formatDevSummaryCheckedAt,
  loadDevSummarySnapshot,
  readDevSummarySnapshot,
  updateDevSummarySnapshot,
} from './devSummarySnapshot.mjs'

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

test('read-only release status does not claim unread versions or pipeline evidence is available', () => {
  const issue = {
    code: 'gitlab_provider_unavailable',
    message: '当前服务未登记 GitLab 只读凭据，版本与流水线尚未读取',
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
  assert.match(read.title, /版本与流水线可查看/u)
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
    timings: null,
    issues: [],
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
  assert.equal(DEV_DELIVERY_SESSION_API_PATH, '/__dev/api/delivery/session')
  assert.equal(DEV_DELIVERY_SUMMARY_API_PATH, '/__dev/api/delivery/summary')
  assert.equal(DEV_DELIVERY_ACTION_API_PATH, '/__dev/api/delivery/actions')
  assert.equal(
    DEV_DELIVERY_OPERATION_API_PREFIX,
    '/__dev/api/delivery/operations'
  )
})

test('latest transferred promotion ignores same-SHA no-op receipts', () => {
  const alreadyCurrent = {
    action: 'promote',
    status: 'passed',
    durationMs: 2_650,
    metrics: {
      transferBytes: null,
      transferDurationMs: null,
    },
  }
  const targetWrite = {
    action: 'promote',
    status: 'passed',
    durationMs: 187_869,
    metrics: {
      transferBytes: 1_325_933_237,
      transferDurationMs: 114_267,
      transferBytesPerSecond: 11_603_816,
    },
  }

  assert.equal(
    findLatestTransferredPromotion([alreadyCurrent, targetWrite]),
    targetWrite
  )
  assert.equal(findLatestTransferredPromotion([alreadyCurrent]), null)
  assert.equal(findLatestTransferredPromotion(null), null)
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

test('delivery client reuses one CSRF session and posts only the fixed action envelope', async () => {
  const requests = []
  const client = createDevDeliveryClient({
    async fetchImpl(url, options) {
      requests.push({ url, options })
      if (url === DEV_DELIVERY_SESSION_API_PATH) {
        return response({
          kind: 'plush.dev-delivery-session',
          csrfToken: 'c'.repeat(43),
          target: 'demo-133',
          targets: ['demo-133', 'customer-test-133', 'production-133'],
        })
      }
      if (url === DEV_DELIVERY_SUMMARY_API_PATH) {
        return response(summaryFixture())
      }
      if (url.startsWith(DEV_DELIVERY_OPERATION_API_PREFIX)) {
        return response({
          kind: 'plush.dev-delivery-operation-result',
          operation: summaryFixture().operations[0],
        })
      }
      return response({
        kind: 'plush.dev-delivery-action-result',
        action: 'dispatch-release',
      })
    },
  })
  assert.equal((await client.summary()).versions.length, 1)
  assert.equal(
    (await client.operation('11111111-1111-4111-8111-111111111111')).status,
    'passed'
  )
  await client.action('dispatch-release', {
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: 'version-center:release:fixed-0001',
  })
  await client.action('dispatch-release', {
    gitSha: SHA,
    version: '2026.07.29-1',
    idempotencyKey: 'version-center:release:fixed-0001',
  })
  assert.equal(
    requests.filter((request) => request.url === DEV_DELIVERY_SESSION_API_PATH)
      .length,
    1
  )
  assert.equal(
    requests.filter((request) =>
      request.url.startsWith(DEV_DELIVERY_OPERATION_API_PREFIX)
    ).length,
    1
  )
  const posts = requests.filter(
    (request) => request.url === DEV_DELIVERY_ACTION_API_PATH
  )
  assert.equal(posts.length, 2)
  assert.equal(posts[0].options.method, 'POST')
  assert.equal(posts[0].options.headers['x-csrf-token'], 'c'.repeat(43))
  assert.deepEqual(JSON.parse(posts[0].options.body), {
    action: 'dispatch-release',
    payload: {
      gitSha: SHA,
      version: '2026.07.29-1',
      idempotencyKey: 'version-center:release:fixed-0001',
    },
  })
})

test('delivery version actions remain isolated by deployment target', () => {
  const version = summaryFixture().versions[0]
  const demoVersion = deliveryVersionForTarget(version, 'demo-133')
  assert.equal(demoVersion.actionClass, 'blocked')
  assert.equal(demoVersion.gitSha, SHA)
  assert.equal(deliveryVersionForTarget(version, 'unknown'), null)
})

test('version center defers only the proven first customer-config activation blocker', () => {
  const target = {
    status: 'blocked',
    blockers: ['target_customer_config_readback_failed'],
    remote: {
      runtime: {
        customerConfigState: 'absent',
        database: 'blocked',
        serverSha: SHA,
        webSha: SHA,
        activeCustomerConfig: {
          revision: 'unknown',
          productVersion: 'unknown',
          datasetVersion: 'unknown',
        },
      },
    },
  }
  assert.equal(isDevInitialCustomerConfigActivationReady(target), true)
  assert.equal(
    isDevInitialCustomerConfigActivationReady({
      ...target,
      blockers: [
        'target_customer_config_readback_failed',
        'target_server_health_failed',
      ],
    }),
    false
  )
  assert.equal(
    isDevInitialCustomerConfigActivationReady(target, 'rollback'),
    false
  )
  assert.equal(
    isDevInitialCustomerConfigActivationReady({
      ...target,
      remote: {
        runtime: {
          ...target.remote.runtime,
          customerConfigState: 'invalid',
        },
      },
    }),
    false
  )
})

test('delivery presentation helpers are deterministic and bounded', () => {
  assert.equal(
    createDeliveryIdempotencyKey(
      'promote',
      () => '11111111-1111-4111-8111-111111111111'
    ),
    'version-center:promote:11111111-1111-4111-8111-111111111111'
  )
  assert.equal(
    createDeliveryIdempotencyKey(
      'retry',
      () => '11111111-1111-4111-8111-111111111111'
    ),
    'version-center:retry:11111111-1111-4111-8111-111111111111'
  )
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
  assert.equal(
    deliveryPipelineRunModePresentation('exact_sha_reuse'),
    '相同 SHA 幂等复用'
  )
  assert.deepEqual(deliveryOperationDetailPresentation({ action: 'release' }), {
    title: '制品发布详情',
    timingLabel: '工作台发布操作历时',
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
    '工作台数据重建操作历时'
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

test('pipeline jobs and timing stages use Chinese-first presentation labels', () => {
  assert.equal(
    deliveryPipelinePresentation('plan').label,
    '可信提交范围与影响计划'
  )
  assert.equal(
    deliveryPipelinePresentation('publish_release').label,
    '发布不可变制品集'
  )
  assert.equal(
    deliveryPipelinePresentation('Initialize containers').label,
    '初始化测试容器'
  )
  assert.equal(
    deliveryPipelinePresentation('Post Set up Node.js').label,
    '清理：准备 Node.js 工具链'
  )
  assert.equal(
    deliveryPipelinePresentation('Future GitLab step').label,
    '其他流水线环节'
  )
  assert.match(
    deliveryPipelinePresentation('Future GitLab step').title,
    /Future GitLab step/u
  )
})

test('pipeline timing contracts validate nested stages and distinguish exact-SHA reuse', () => {
  const timings = {
    schemaVersion: 'plush.delivery-pipeline-timings/v1',
    generatedAt: '2026-08-08T03:00:00.000Z',
    runs: [
      {
        id: 321,
        attempt: 1,
        workflow: 'release',
        event: 'workflow_dispatch',
        status: 'completed',
        conclusion: 'success',
        gitSha: SHA,
        createdAt: '2026-08-08T02:00:00.000Z',
        startedAt: '2026-08-08T02:00:10.000Z',
        finishedAt: '2026-08-08T02:10:10.000Z',
        queueMs: 10_000,
        durationMs: 600_000,
        url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/321',
        jobs: [
          {
            id: 654,
            name: 'Publish immutable release',
            status: 'completed',
            conclusion: 'success',
            startedAt: '2026-08-08T02:00:20.000Z',
            finishedAt: '2026-08-08T02:10:00.000Z',
            durationMs: 580_000,
            steps: [
              {
                number: 1,
                name: 'Build both images',
                status: 'completed',
                conclusion: 'success',
                startedAt: '2026-08-08T02:00:30.000Z',
                finishedAt: '2026-08-08T02:08:30.000Z',
                durationMs: 480_000,
              },
              {
                number: 2,
                name: 'Publish assets',
                status: 'completed',
                conclusion: 'success',
                startedAt: '2026-08-08T02:08:30.000Z',
                finishedAt: '2026-08-08T02:10:00.000Z',
                durationMs: 90_000,
              },
            ],
          },
        ],
      },
    ],
  }
  assert.strictEqual(validatePipelineTimings(timings), timings)
  const invalidStage = structuredClone(timings)
  invalidStage.runs[0].jobs[0].steps[0].startedAt = 'not-a-time'
  assert.throws(() => validatePipelineTimings(invalidStage), /pipeline/u)
  const reuseRun = {
    ...timings.runs[0],
    id: 320,
    durationMs: 24_000,
    url: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines/320',
    jobs: [
      {
        ...timings.runs[0].jobs[0],
        id: 650,
        name: 'Exact-SHA strict quality',
        conclusion: 'skipped',
        durationMs: 0,
        steps: [],
      },
      {
        ...timings.runs[0].jobs[0],
        id: 651,
        name: 'Publish immutable artifact set',
        conclusion: 'skipped',
        durationMs: 0,
        steps: [],
      },
    ],
  }
  assert.equal(deliveryPipelineRunMode(reuseRun), 'exact_sha_reuse')
  assert.equal(
    deliveryPipelineRunMode({
      ...reuseRun,
      jobs: [
        { ...reuseRun.jobs[0], conclusion: 'failure', durationMs: 0 },
        reuseRun.jobs[1],
      ],
    }),
    'full_release'
  )
  assert.throws(
    () =>
      validatePipelineTimings({
        ...timings,
        runs: [{ ...timings.runs[0], url: 'https://example.com/run/321' }],
      }),
    /run/u
  )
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

test('version actions use Git ancestry classes rather than publication time', () => {
  const current = {
    gitSha: 'b'.repeat(40),
    actionClass: 'current',
    actionReason: 'exact_sha_current',
  }
  assert.equal(
    deliveryVersionActionKind({
      gitSha: SHA,
      actionClass: 'initialize',
      actionReason: 'pristine_target_initialization_available',
    }),
    'initialize'
  )
  assert.equal(
    deliveryVersionActionKind({
      gitSha: SHA,
      publishedAt: '2026-07-29T01:00:00.000Z',
      actionClass: 'promote',
      actionReason: 'candidate_descends_from_current',
    }),
    'promote'
  )
  assert.equal(
    deliveryVersionActionKind({
      gitSha: SHA,
      publishedAt: '2026-07-29T03:00:00.000Z',
      actionClass: 'rollback',
      actionReason: 'candidate_is_ancestor_of_current',
    }),
    'rollback'
  )
  assert.equal(deliveryVersionActionKind(current), 'current')
  assert.equal(
    deliveryVersionActionKind({
      gitSha: SHA,
      actionClass: 'blocked',
      actionReason: 'git_histories_diverged',
    }),
    'blocked'
  )
  assert.equal(
    deliveryVersionActionKind({ gitSha: SHA, publishedAt: '' }),
    'blocked'
  )
})

test('version center page does not expose shell, SSH or arbitrary target inputs', () => {
  const source = versionCenterPageSource
  assert.match(source, /exact SHA/u)
  assert.match(source, /DEV_DELIVERY_TARGETS/u)
  assert.match(source, /test 甲方测试验收环境/u)
  assert.match(source, /demo 项目演练造数环境/u)
  assert.doesNotMatch(source, /admin\.yoyoosun\.net/u)
  assert.match(source, /查看详情/u)
  assert.match(source, /确认回滚/u)
  assert.match(source, /公网入口/u)
  assert.match(source, /入口与.*版本一致/u)
  assert.match(source, /headAlreadyPublished/u)
  assert.match(source, /当前 SHA 已发布并部署，无需重复发布/u)
  assert.match(source, /deliveryOperationMessagePresentation/u)
  assert.match(source, /清空并重建测试数据/u)
  assert.match(source, /prepare-database-rebuild/u)
  assert.match(source, /execute-database-rebuild/u)
  assert.match(source, /先发布制品，不会直接部署到任一目标/u)
  assert.match(source, /“准备部署”和“确认部署”/u)
  const guide = resolveDevWorkspaceTool(DEV_VERSION_GUIDE_ROUTE)
  assert.equal(guide.tool.key, 'delivery')
  assert.equal(guide.view.label, '发布指引')
  assert.match(source, /手动与应急发布指引/u)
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
  assert.match(source, /<MermaidDiagram/u)
  assert.match(source, /label="Git index[.]lock 检查与恢复流程"/u)
  assert.match(source, /不因“非空锁”重复请求确认/u)
  assert.match(source, /本页不创建 commit、不 push/u)
  assert.match(source, /在版本发布页部署已发布版本/u)
  assert.match(source, /代码推送不会自动部署/u)
  assert.match(source, /应急不等于绕过/u)
  assert.match(source, /禁止 force push、跳过质量门禁/u)
  assert.doesNotMatch(source, /href=\{[\s\S]*?DEV_VERSION_GUIDE_ROUTE/u)
  assert.doesNotMatch(source, /manualTakeoverTriggerRef|ManualGuideModal/u)
  assert.doesNotMatch(source, /查看发布当前版本制品说明/u)
  assert.match(source, /title="发布当前版本制品"/u)
  assert.equal(
    source.match(/onClick=\{\(\) => setReleaseModalOpen\(true\)\}/gu)?.length,
    1
  )
  assert.match(source, /aria-label="当前发布结论与下一步"/u)
  assert.match(source, /summary[?][.]boundaries[?][.]releaseDispatchAllowed/u)
  assert.match(source, /deliveryReadOnlyReleasePresentation\(summary\)/u)
  assert.doesNotMatch(source, /当前只加载 GitLab 只读凭据/u)
  assert.match(source, /<AppSelect\b[^>]*label="部署环境"[^>]*value=\{selectedTargetKey\}[^>]*allowClear=\{false\b[^>]*disabled=\{isMutationRunning\}[^>]*onChange=\{setSelectedTargetKey\}/u)
  assert.match(source, /selectedTargetDefinition[.]dataBoundary/u)
  assert.doesNotMatch(source, /erp-dev-version-target-selector__boundaries/u)
  assert.doesNotMatch(
    source,
    /(?:spawn|child_process|192[.]168|\/home\/simon)/iu
  )
  assert.doesNotMatch(source, /name=["'](?:host|path|command|target)["']/iu)
  assert.doesNotMatch(
    source,
    /client[.]action\(['"](?:manual|emergency|takeover)/iu
  )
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
    resolveDevVersionCenterView(DEV_VERSION_CENTER_VIEW_PIPELINE),
    DEV_VERSION_CENTER_VIEW_PIPELINE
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
  assert.equal(DEV_VERSION_CENTER_VERSION_PAGE_SIZE, 7)
  assert.equal(DEV_VERSION_CENTER_HISTORY_PAGE_SIZE, 10)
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
  assert.match(versionCenterPageSource, /label: '版本与部署'/u)
  assert.match(versionCenterPageSource, /label: '发布与部署耗时'/u)
  assert.match(versionCenterPageSource, /label: '操作记录'/u)
  assert.match(versionCenterPageSource, /筛选发布与部署记录/u)
  assert.match(versionCenterPageSource, /搜索版本、SHA 或操作 ID/u)
  assert.match(
    versionCenterPageSource,
    /dataSource=\{filteredHistoryOperations\}/u
  )
  assert.match(versionCenterPageSource, /没有符合筛选条件的记录/u)
  assert.match(versionCenterPageSource, /执行与重试/u)
  assert.match(versionCenterPageSource, /OperationIdempotencyText/u)
  assert.match(versionCenterPageSource, /retry-operation/u)
  assert.match(versionCenterPageSource, /再次尝试/u)
  assert.doesNotMatch(versionCenterPageSource, /label: '幂等/u)
  assert.match(
    versionCenterPageSource,
    /<CurrentDeliveryOperations[\s\S]*operations=\{openOperations\}/u
  )
  assert.match(
    versionCenterPageSource,
    /compact=\{activeView !== 'versions'\}/u
  )
  assert.match(versionCenterPageSource, /放弃计划/u)
  assert.match(
    versionCenterPageSource,
    /operationHistoryState === 'failure' \? null : \([\s\S]*?<Table/u
  )
  assert.match(versionCenterPageSource, /DevPipelineStatusStrip/u)
  assert.match(versionCenterPageSource, /保留与可用性说明/u)
  assert.match(versionCenterPageSource, /href=\{record.url\} target="_blank"/u)
  assert.match(
    versionCenterPageSource,
    /value=\{strictProof[?][.]receipt[?][.]finishedAt\}/u
  )
  assert.match(
    versionCenterPageSource,
    /value=\{versions\[0\][?][.]publishedAt\}/u
  )
  assert.match(
    versionCenterPageSource,
    /operation.status === 'ready' \? '准备完成于'/u
  )
  assert.match(versionCenterPageSource, /value=\{operation[.]updatedAt\}/u)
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
    /\.\.\.DEV_PAGINATION,[\s\S]*pageSize: DEV_VERSION_CENTER_VERSION_PAGE_SIZE/u
  )
  assert.match(
    versionCenterPageSource,
    /\.\.\.DEV_PAGINATION,[\s\S]*pageSize: DEV_VERSION_CENTER_HISTORY_PAGE_SIZE/u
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
  assert.match(
    versionCenterPageSource,
    /key: DEV_VERSION_CENTER_VIEW_PIPELINE[\s\S]*?<DevPipelineStatusStrip/u
  )
  assert.match(
    versionCenterPageSource,
    /<table[\s\S]*?aria-label="发布状态摘要"/u
  )
})

test('delivery pages expose one canonical dangerous action and lock concurrent mutations', () => {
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

  assert.match(versionCenterPageSource, /mutationInFlightRef/u)
  assert.match(versionCenterPageSource, /hasOpenOperation/u)
  assert.match(versionCenterPageSource, /POLLING_OPERATION_STATUSES/u)
  assert.match(versionCenterPageSource, /setOperationPollError/u)
  assert.match(
    versionCenterPageSource,
    /danger: \['rollback', 'rebuild-database'\][.]includes\([\s\S]*?confirmOperation\?\.action/u
  )
  assert.doesNotMatch(
    versionCenterPageSource,
    /danger: confirmOperation\?\.action === 'promote'/u
  )
  assert.match(
    versionCenterPageSource,
    /cancelButtonProps=\{\{[\s\S]*?disabled: actionKey === 'dispatch-release'/u
  )
  assert.match(versionCenterPageSource, /正式版本号（由发布目录自动生成）/u)
  assert.match(
    versionCenterPageSource,
    /value=\{releaseVersion\}[\s\S]*?readOnly/u
  )
  assert.doesNotMatch(versionCenterPageSource, /setReleaseVersion/u)
})

test('delivery pages keep cached summaries visible while rechecking and gate writes on fresh state', () => {
  for (const source of [versionCenterPageSource, databaseMigrationPageSource]) {
    assert.match(source, /readDevSummarySnapshot/u)
    assert.match(source, /loadDevSummarySnapshot/u)
    assert.match(source, /loading=\{initialLoading\}/u)
    assert.match(source, /正在后台核对/u)
    assert.match(source, /summaryFresh/u)
    assert.match(source, /上次结果，写操作已停用/u)
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB/u)
  }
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
    /else if \(readOnly && summaryFresh\)[\s\S]*?else if \(readyOperation\)[\s\S]*?disabled=\{!summaryFresh \|\| Boolean\(actionKey\)\}/u
  )
  assert.match(
    databaseMigrationPageSource,
    /disabled:\s*!summaryFresh \|\|\s*readOnly \|\|\s*!confirmationOperation \|\|[\s\S]*?confirmationOperation\.plan\?\.hash !== readyOperation\?\.plan\?\.hash/u
  )
  assert.match(
    databaseMigrationPageSource,
    /summaryRef\.current\?\.readOnly === true/u
  )
})

test('history client validates bounded server pages and statistics without loading the summary window', async () => {
  const operation = summaryFixture().operations[0]
  const data = {
    kind: 'plush.dev-delivery-history',
    target: operation.target,
    integrity: { unreadableOperations: 0, unreadableRequests: 0 },
    generatedAt: '2026-10-22T14:00:00Z',
    page: 21,
    pageSize: 10,
    total: 231,
    matched: 231,
    operations: Array.from({ length: 10 }, () => operation),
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
        page: 21,
        keyword: '2026',
        target: operation.target,
      })
    ).total,
    231
  )
  assert.equal(requested.pathname, '/__dev/api/delivery/operations')
  assert.equal(requested.searchParams.get('page'), '21')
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
    pageSize: 10,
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

test('pipeline status summary keeps an active native run and skips historical performance calculations', () => {
  const active = {
    id: 3,
    workflow: 'ci',
    status: 'in_progress',
    jobs: [],
    durationMs: null,
  }
  const release = {
    id: 2,
    workflow: 'release',
    status: 'completed',
    jobs: [],
    durationMs: 100,
  }
  const summary = summarizePipelineStatus({ runs: [active, release] })
  assert.strictEqual(summary.latest, active)
  assert.strictEqual(summary.latestFullRelease, release)
  assert.equal('criticalPath' in summary, false)
  assert.equal(summarizePipelineStatus(null).latest, null)
})

test('native failure links use the latest attempt and do not revive a recovered failure', () => {
  const run = {
    workflow: 'ci',
    status: 'completed',
    conclusion: 'failure',
    jobs: [
      { id: 2, name: 'retried', conclusion: 'success' },
      { id: 1, name: 'retried', conclusion: 'failure' },
      { id: 3, name: 'failed', conclusion: 'failure' },
    ],
  }
  assert.equal(summarizePipelineStatus({ runs: [run] }).failureJob.id, 3)
  assert.equal(
    summarizePipelineStatus({ runs: [{ ...run, conclusion: 'success' }] })
      .failureJob,
    null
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
