import { expect } from 'playwright/test'
import { chooseWorkspaceTool } from './devWorkspaceNavigation.mjs'
import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { DELIVERY_RELEASE_ASSETS } from '../../../scripts/deploy/delivery-provider.mjs'
import { DEV_DELIVERY_TARGETS, deliveryOperationRetryPolicy, filterDevOperationHistory, validateDevDeliverySummary } from '../../src/dev-workbench/config/devDelivery.mjs'
import { CI_WORKFLOW_SECTIONS } from '../../src/dev-workbench/config/devCiWorkflow.mjs'
import { DEV_VERSION_GUIDE_ROUTE } from '../../src/dev-workbench/config/devRoutes.mjs'
import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { assertMermaidFits, assertMermaidZoomMode, switchMermaidLayout, waitForMermaidFit } from './mermaidViewerAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

function deliverySha(index) {
  return index.toString(16).padStart(40, '0')
}

function buildPerformance() {
  return {
    schemaVersion: 'plush.release-build-performance/v1',
    durationMs: 240_000,
    cacheMode: 'builder',
    completedVertexCount: 20,
    cacheHitCount: 16,
    cacheMissCount: 4,
    cacheHitRateBasisPoints: 8_000,
  }
}

function operationMetrics({ transferred = false } = {}) {
  return {
    transferBytes: transferred ? 620_000_000 : null,
    transferDurationMs: transferred ? 62_000 : null,
    transferBytesPerSecond: transferred ? 10_000_000 : null,
    serverArchiveBytes: transferred ? 510_000_000 : null,
    webArchiveBytes: transferred ? 110_000_000 : null,
    backupSizeBytes: transferred ? 84_000_000 : null,
    serverDigest: transferred ? `sha256:${'c'.repeat(64)}` : null,
    webDigest: transferred ? `sha256:${'d'.repeat(64)}` : null,
    buildPerformance: null,
  }
}

export function operationIdempotency(
  operationId,
  { attempt = 1, retryOfOperationId = null, requestCount = 1 } = {}
) {
  return {
    attempt,
    retryOfOperationId,
    rootOperationId: retryOfOperationId || operationId,
    requestCount,
    reuseCount: requestCount - 1,
    basis: ['action', 'target', 'git_sha', 'version', 'delivery_inputs'],
  }
}

function operationRetry(status) {
  const allowed = ['failed', 'blocked'].includes(status)
  return {
    allowed,
    reason: allowed
      ? 'explicit_retry_available'
      : status === 'not_proven'
        ? 'target_readback_required'
        : status === 'passed'
          ? 'terminal_no_retry_needed'
          : 'operation_in_progress',
  }
}

export function createVersionCenterSummary() {
  const versions = Array.from({ length: 14 }, (_, offset) => {
    const sequence = 14 - offset
    const gitSha = deliverySha(sequence)
    return {
      schemaVersion: 'plush.delivery-version/v1',
      status: 'published',
      tag: `artifact-${gitSha}`,
      gitSha,
      version: `2026.08.08-${String(sequence)}`,
      publishedAt: new Date(Date.UTC(2026, 7, 8, sequence, 0, 0)).toISOString(),
      url: `https://gitlab.saurick.me/saurick/plush-toy-erp/-/releases/artifact-${gitSha}`,
      assets: DELIVERY_RELEASE_ASSETS,
      artifactSummary: {
        totalBytes: 1_300_000_000 + sequence,
        serverImageBytes: 1_000_000_000,
        webImageBytes: 220_000_000,
        sbomBytes: 10_000,
      },
      buildPerformance: buildPerformance(),
      imageDigests: {
        server: `sha256:${'c'.repeat(64)}`,
        web: `sha256:${'d'.repeat(64)}`,
      },
      completeAssets: true,
      promotionEligible: true,
    }
  })
  const currentVersion = versions[7]
  versions.forEach((version, index) => {
    if (index < 7) {
      version.actionClass = 'promote'
      version.actionReason = 'candidate_descends_from_current'
    } else if (index === 7) {
      version.actionClass = 'current'
      version.actionReason = 'exact_sha_current'
    } else {
      version.actionClass = 'rollback'
      version.actionReason = 'candidate_is_ancestor_of_current'
    }
    version.actionsByTarget = Object.fromEntries(DEV_DELIVERY_TARGETS.map(({ key }) => [
      key,
      ['demo-133', 'customer-test-133'].includes(key)
        ? { actionClass: version.actionClass, actionReason: version.actionReason }
        : { actionClass: 'blocked', actionReason: 'target_identity_unavailable' },
    ]))
  })
  const readyVersion = versions[6]
  const openOperation = {
    id: 'f0000001-0000-4000-8000-000000000001',
    action: 'promote',
    target: 'customer-test-133',
    gitSha: readyVersion.gitSha,
    version: readyVersion.version,
    status: 'ready',
    terminal: false,
    revision: 2,
    createdAt: '2026-08-09T01:00:00.000Z',
    updatedAt: '2026-08-09T01:00:30.000Z',
    durationMs: 30_000,
    confirmationRequired: `DEPLOY ${readyVersion.gitSha} TO customer-test-133`,
    stages: [
      {
        id: 'preflight',
        label: '固定目标只读预检',
        status: 'ready',
        durationMs: 30_000,
      },
    ],
    issues: [],
    events: [
      {
        status: 'ready',
        at: '2026-08-09T01:00:30.000Z',
        message:
          'promotion plan is eligible and requires explicit confirmation',
      },
    ],
    metrics: operationMetrics(),
    idempotency: operationIdempotency('f0000001-0000-4000-8000-000000000001', {
      requestCount: 2,
    }),
    retry: operationRetry('ready'),
  }
  const historyOperations = Array.from({ length: 12 }, (_, offset) => {
    const sequence = offset + 1
    const version = versions[offset + 1]
    const isPromotion = sequence % 2 === 1
    const status = sequence === 1 ? 'failed' : 'passed'
    const operationId = `a${String(sequence).padStart(7, '0')}-0000-4000-8000-${String(sequence).padStart(12, '0')}`
    return {
      id: operationId,
      action: isPromotion ? 'promote' : 'release',
      target: isPromotion ? 'customer-test-133' : 'github-release',
      gitSha: version.gitSha,
      version: version.version,
      status,
      terminal: true,
      revision: 3,
      createdAt: new Date(
        Date.UTC(2026, 7, 8, 13 - offset, 0, 0)
      ).toISOString(),
      updatedAt: new Date(
        Date.UTC(2026, 7, 8, 13 - offset, 0, 2)
      ).toISOString(),
      durationMs: 120_000,
      confirmationRequired: null,
      stages: [
        {
          id: 'completed',
          label: isPromotion
            ? '部署与基础运行核验'
            : 'GitHub release pipeline accepted; waiting for terminal assets',
          status,
          durationMs: 120_000,
        },
      ],
      issues:
        status === 'failed'
          ? [
              {
                code: 'release_dispatch_failed',
                level: 'error',
                message: '发布调度失败，未写入任何 demo/test 目标',
              },
            ]
          : [],
      events: [
        {
          status,
          at: new Date(Date.UTC(2026, 7, 8, 13 - offset, 0, 2)).toISOString(),
          message:
            status === 'failed'
              ? 'promotion preparation failed without starting a target write'
              : isPromotion
                ? 'target promotion and basic runtime verification passed'
                : 'immutable GitHub release and complete assets are published',
        },
      ],
      metrics: operationMetrics({ transferred: isPromotion }),
      idempotency: operationIdempotency(operationId, {
        requestCount: sequence === 2 ? 3 : 1,
      }),
      retry: operationRetry(status),
    }
  })
  const scopedHistory = [
    ...historyOperations.filter((operation) => operation.action === 'release').map((operation) => ({ ...operation, action: 'promote', target: 'customer-test-133' })),
    ...historyOperations.slice(0, 3).map((operation) => ({ ...operation, action: 'promote', target: 'demo-133' })),
    ...historyOperations.slice(0, 2).map((operation) => ({ ...operation, action: 'promote', target: 'production-133' })),
    { ...historyOperations[0], action: 'promote', target: 'test-133' },
  ].map((operation, index) => {
    const id = `b0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
    return { ...operation, id, idempotency: operationIdempotency(id), retry: deliveryOperationRetryPolicy(operation) }
  })
  const targetPreflight = ({
    target,
    purpose,
    endpoint,
    containerPrefix,
    trialTarget,
  }) => ({
    schemaVersion: 'plush.target-preflight/v1',
    generatedAt: '2026-08-09T02:00:00.000Z',
    status: 'passed',
    target,
    purpose,
    customer: 'yoyoosun',
    trialTarget,
    remote: {
      runtime: {
        serverSha: currentVersion.gitSha,
        webSha: currentVersion.gitSha,
      },
      capacity: {
        availableBytes: 80_000_000_000,
        minimumAvailableBytes: 30 * 1024 ** 3,
        status: 'passed',
        deploymentStatus: 'passed',
        system: {
          availableBytes: 20 * 1024 ** 3,
          minimumAvailableBytes: 10 * 1024 ** 3,
          warningAvailableBytes: 15 * 1024 ** 3,
          status: 'passed',
        },
        docker: {
          availableBytes: 60 * 1024 ** 3,
          minimumAvailableBytes: 30 * 1024 ** 3,
          status: 'passed',
        },
      },
      publicEntry: {
        status: 'passed',
        container: `${containerPrefix}${currentVersion.gitSha.slice(0, 8)}`,
        gitSha: currentVersion.gitSha,
        health: 'passed',
        provider: 'passed',
        endpoint,
      },
    },
  })
  const customerTestTarget = targetPreflight({
    target: 'customer-test-133',
    purpose: 'customer-clean-acceptance',
    endpoint: 'https://test.yoyoosun.net',
    containerPrefix: 'plush-toy-erp-test-web-public-',
    trialTarget: 'none',
  })
  const demoTarget = targetPreflight({
    target: 'demo-133',
    purpose: 'project-demo-simulated',
    endpoint: 'https://demo.yoyoosun.net',
    containerPrefix: 'plush-toy-erp-demo-web-public-',
    trialTarget: 'customer-trial-133',
  })

  return validateDevDeliverySummary({
    kind: 'plush.dev-delivery-summary',
    status: 'success',
    generatedAt: '2026-08-09T02:00:00.000Z',
    releaseVersionPolicy: {
      schemaVersion: 'plush.release-version-catalog/v1',
      timeZone: 'Asia/Shanghai',
      date: '2026.08.09',
      nextVersion: '2026.08.09-1',
      officialVersionCount: versions.length,
      dateVersionCount: 0,
    },
    repository: {
      commit: versions[0].gitSha,
      dirty: false,
      fingerprint: 'b'.repeat(64),
    },
    versions,
    target: demoTarget,
    targets: DEV_DELIVERY_TARGETS.map(({ key, purpose, endpoint }) => ({
      key,
      purpose,
      endpoint,
      preflight: key === 'demo-133' ? demoTarget : key === 'customer-test-133' ? customerTestTarget : null,
      initializationPreflight: null,
    })),
    operations: [openOperation, ...historyOperations, ...scopedHistory],
    issues: [],
    documentSync: { total: 8, review: 0, blocked: 0, broken: 0, unverified: 0, ready: true },
    boundaries: {
      provider: 'gitlab',
      releaseDispatchAllowed: true,
      target: 'demo-133',
      targets: DEV_DELIVERY_TARGETS.map(({ key }) => key),
      browserShellAccess: false,
      targetBuildAllowed: false,
      automaticRetryAllowed: false,
    },
  })
}

export async function installDeliverySummaryRoute(page, onRequest = () => {}) {
  const summary = createVersionCenterSummary()
  await page.route('**/__dev/api/delivery/summary', async (route) => {
    onRequest()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(summary),
    })
  })
  await page.route('**/__dev/api/delivery/operations?*', async (route) => {
    const query = Object.fromEntries(
      new URL(route.request().url()).searchParams
    )
    const all = summary.operations.filter((operation) =>
      operation.target === (query.target || 'demo-133') &&
      ['passed', 'failed', 'blocked', 'not_proven', 'abandoned', 'invalidated'].includes(operation.status)
    )
    const matches = filterDevOperationHistory(all, query)
    const pageSize = Number(query.pageSize || 50)
    const current = Math.min(
      Number(query.page || 1),
      Math.max(1, Math.ceil(matches.length / pageSize))
    )
    const counts = Object.fromEntries(
      ['passed', 'failed', 'blocked', 'not_proven', 'abandoned', 'invalidated'].map((status) => [
        status,
        matches.filter((operation) => operation.status === status).length,
      ])
    )
    const durations = matches
      .filter((operation) => operation.status === 'passed')
      .map((operation) => operation.durationMs)
      .sort((a, b) => a - b)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        kind: 'plush.dev-delivery-history',
        target: query.target || 'demo-133',
        integrity: { unreadableOperations: 0, unreadableRequests: 0 },
        generatedAt: summary.generatedAt,
        total: all.length,
        matched: matches.length,
        page: current,
        pageSize,
        statistics: {
          counts,
          passedDurationSamples: durations.length,
          passedDurationMedianMs: durations.length
            ? durations[Math.floor(durations.length / 2)]
            : null,
        },
        operations: matches.slice((current - 1) * pageSize, current * pageSize),
      }),
    })
  })
  await page.route('**/__dev/api/delivery/operations/*', async (route) => {
    const operationId = new URL(route.request().url()).pathname
      .split('/')
      .at(-1)
    const operation = summary.operations.find((item) => item.id === operationId)
    await route.fulfill({
      status: operation ? 200 : 404,
      contentType: 'application/json',
      body: JSON.stringify(
        operation
          ? {
              kind: 'plush.dev-delivery-operation-result',
              operation,
            }
          : { message: 'Operation 不存在' }
      ),
    })
  })
  return summary
}

export async function installDataPreparationContractFailureRoute(page) {
  await page.route('**/__dev/api/data-preparation/summary', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        kind: 'plush.dev-data-preparation-summary',
      }),
    })
  })
}

export async function installSummaryRoute(page, onRequest = () => {}) {
  const summary = await installDeliverySummaryRoute(page, onRequest)
  const qualityGateSummary = createQualityGateStyleSummary('passed')
  const strictReceipt = {
    ...qualityGateSummary.operations[0].receipt,
    gitCommit: summary.repository.commit,
  }
  qualityGateSummary.repository = {
    ...qualityGateSummary.repository,
    commit: summary.repository.commit,
    dirty: false,
  }
  qualityGateSummary.proofs.strict = {
    profile: 'strict',
    status: 'passed',
    current: true,
    releaseEligible: false,
    reused: true,
    receipt: strictReceipt,
  }
  qualityGateSummary.status = {
    ...qualityGateSummary.status,
    tone: 'success',
    title: '当前工作区严格门禁已通过',
    releaseEligible: false,
  }
  await page.route('**/__dev/api/qa/quality-gates', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(qualityGateSummary),
    })
  })

  return summary
}

export async function waitForView(page, view) {
  await page.waitForURL((url) => url.searchParams.get('view') === view, {
    timeout: 10_000,
  })
  const label = { versions: '版本与部署', overview: '候选资格', topology: '部署拓扑', history: '发布记录' }[view]
  await page.locator('[role="tab"][aria-selected="true"]').filter({ hasText: label }).waitFor({ state: 'visible', timeout: 10_000 })
}

async function openVersionRecordView(page) {
  await page.getByRole('tab', { name: '发布记录', exact: true }).click()
}

export async function selectDeploymentEnvironment(page, targetKey) {
  const target = DEV_DELIVERY_TARGETS.find(({ key }) => key === targetKey)
  await page.locator('.erp-dev-version-target-select').click()
  await page.getByRole('option', { name: target.label, exact: true }).click()
  await page.waitForURL((url) => url.searchParams.get('target') === targetKey)
}

export async function verifyDeploymentHeaderLayout(page, assert) {
  const header = page.locator('.erp-dev-version-page > .erp-dev-page-header')
  const title = header.getByRole('heading', { name: '版本与发布', exact: true })
  const scope = page.getByRole('region', { name: '版本发布范围', exact: true })
  const customer = scope.getByRole('region', { name: '客户选择', exact: true })
  const environment = scope.locator('.erp-dev-version-target-select')
  const help = scope.getByRole('button', { name: '查看数据保留方式说明', exact: true })
  const refresh = header.getByRole('button', { name: '刷新状态', exact: true })
  const tabs = header.getByRole('tablist', { name: '版本与发布视图', exact: true })
  const [shell, scopeBox, ...boxes] = await Promise.all(
    [header, scope, title, customer, environment, help, refresh, tabs].map((item) => item.boundingBox())
  )
  assert(shell && scopeBox && boxes.every(Boolean), '版本与部署的页头和范围控件保持可见')
  const contains = (root, box) => box.x >= root.x - 1 && box.x + box.width <= root.x + root.width + 1
  assert(boxes.every((box, index) => contains([1, 2, 3].includes(index) ? scopeBox : shell, box)), '换行后页头和范围控件都留在所属区域')
  assert(scopeBox.y >= shell.y + shell.height - 1, '范围紧邻常驻导航下方')
  assert(await header.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), '换行后的页头没有横向溢出')
  const [heading, customerBox, select, helpBox, , tabList] = boxes
  const centerY = ({ y, height }) => y + height / 2
  const { width } = page.viewportSize()
  if (width >= 1024) {
    assert([customerBox, select, helpBox].every((box) => Math.abs(centerY(box) - centerY(select)) <= 1), '桌面客户、部署环境与数据方式同行')
  }
  assert(centerY(tabList) + 1 >= centerY(heading), '一级页签位于标题同行或下一行')
  if (width === 1280) {
    let previousControl = tabs.getByRole('tab', { selected: true })
    const focusOrder = []
    focusOrder.push(header.getByRole('link', { name: 'GitLab 流水线', exact: true }), header.getByRole('button', { name: '更多 GitLab 入口', exact: true }))
    focusOrder.push(header.getByRole('button', { name: '打开全局搜索', exact: true }))
    if (await refresh.isEnabled()) focusOrder.push(refresh)
    focusOrder.push(scope.getByRole('combobox', { name: '部署环境', exact: true }), help)
    for (const focusTarget of focusOrder) {
      await previousControl.press('Tab')
      assert(await focusTarget.evaluate((node) => node === document.activeElement), '键盘顺序与页头显示顺序一致')
      previousControl = focusTarget
    }
    await help.press('Escape')
  }
}

async function verifyTargetDataBoundaryHelp(page, assert, expectedText) {
  const trigger = page.getByRole('button', { name: '查看数据保留方式说明', exact: true })
  const content = page.getByText(expectedText, { exact: true })
  const anchors = [
    trigger,
    page.locator('.erp-dev-version-target-select'),
    page.locator('.erp-dev-version-page > .erp-dev-page-header'),
    page.locator('.erp-dev-version-workspace'),
  ]
  const measure = () => Promise.all(anchors.map((anchor) => anchor.boundingBox()))
  // 从窄屏回到桌面后，部署拓扑会按新宽度重新排版。先等实际图和工作区稳定，再比较帮助展开前后。
  for (const diagram of await anchors[3].locator('.erp-markdown-mermaid:visible').all()) {
    await expect(diagram).toHaveAttribute('data-mermaid-status', 'rendered')
  }
  await waitForFiniteAnimations(page, { selector: '.erp-dev-version-page' })
  await expect.poll(() => anchors[3].evaluate(async (node) => {
    const before = node.getBoundingClientRect().height
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return Math.abs(node.getBoundingClientRect().height - before)
  })).toBeLessThanOrEqual(1)
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  const before = await measure()
  const assertStable = async () => {
    const current = await measure()
    for (const [index, box] of before.entries()) {
      assert(box && current[index], '页头控件和工作区保持可见')
      for (const edge of ['x', 'y', 'width', 'height']) {
        assert(Math.abs(box[edge] - current[index][edge]) <= 1, `数据说明不挤动页头或正文：位置 ${index} ${edge}`)
      }
    }
  }
  await trigger.click()
  await content.waitFor({ state: 'visible' })
  await assertStable()
  await trigger.press('Escape')
  await content.waitFor({ state: 'hidden' })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  assert(await trigger.evaluate((node) => node === document.activeElement), '收起说明后保留按钮焦点')
  await assertStable()
}

async function assertManualGuideViewport(page, assert) {
  const metrics = await page
    .locator('.erp-dev-version-guide-content')
    .evaluate((node) => {
      const content = node.getBoundingClientRect()
      return {
        left: content.left,
        right: content.right,
        guide: node.closest('.erp-dev-version-guide-page').getBoundingClientRect().toJSON(),
        width: innerWidth,
        height: innerHeight,
        contentHeight: content.height,
        dialogs: document.querySelectorAll('[role="dialog"]').length,
        header: document
          .querySelector('.erp-dev-version-guide-page > .erp-dev-page-header')
          .getBoundingClientRect()
          .toJSON(),
        toc: document
          .querySelector('.erp-dev-version-guide-toc')
          .getBoundingClientRect()
          .toJSON(),
        scrollTop: scrollY,
        contentTop: content.top,
      }
    })
  assert(
    metrics.left >= 0 && metrics.right <= metrics.width + 1,
    '指引正文应适配页面宽度'
  )
  assert(metrics.contentHeight > metrics.height, '长指引应使用完整页面阅读')
  assert.equal(metrics.dialogs, 0, '独立指引页不应保留原弹窗')
  assert(Math.abs(metrics.header.left - metrics.guide.left) <= 1, '标题栏应与指引容器左侧对齐，页面外围只留一次间距')
  assert(
    Math.abs(metrics.header.right - metrics.guide.right) <= 1,
    '标题栏应铺满页面可用宽度'
  )
  if (metrics.width > 900) {
    assert(
      Math.abs(metrics.left - metrics.toc.right - 12) <= 1,
      '目录与正文应保持统一栏间距'
    )
    if (metrics.scrollTop === 0) {
      assert(
        Math.abs(metrics.contentTop - metrics.toc.top) <= 1,
        '目录与正文应齐顶'
      )
      assert(
        Math.abs(metrics.toc.top - metrics.header.bottom - 6) <= 1,
        '目录应与标题栏保持统一间距'
      )
    }
  }
}

async function verifyHistoryIsolationRecovery(page, assert, assertNoHorizontalOverflow) {
        await installSummaryRoute(page)
        await page.route('**/__dev/api/delivery/summary', (route) => route.fulfill({
          status: 503, contentType: 'application/json', body: JSON.stringify({ message: '目标摘要暂不可读' }),
        }))
        await page.goto(new URL('/__dev/version-center?view=history&target=demo-133&customer=yoyoosun', page.url()).href)
        const history = page.locator('.erp-dev-version-tab--history')
        await history.getByText('共 3 条记录', { exact: true }).waitFor()
        const filters = page.locator('.erp-dev-version-context[data-workbench-area="operations"]').getByRole('search', { name: '筛选发布与部署记录' })
        const scope = filters.getByRole('button', { name: /^记录归属：/u })
        const chooseScope = async (label) => {
          await scope.press('ArrowDown')
          await page.getByRole('dialog', { name: '选择记录归属' }).getByRole('button', { name: label, exact: true }).click()
        }
        // Detail reads remain usable when every remote summary read fails.
        const detailRead = page.waitForResponse((response) => response.url().includes('/__dev/api/delivery/operations/') && response.url().includes('target=demo-133') && response.status() === 200)
        const detailTrigger = history.locator('tr[data-row-action]').first()
        await detailTrigger.click()
        assert.equal((await (await detailRead).json()).operation.target, 'demo-133')
        const detailDialog = page.getByRole('dialog', { name: '版本部署详情', exact: true })
        const directory = detailDialog.getByRole('navigation', { name: '操作详情目录', exact: true })
        const currentItem = directory.locator('[aria-current="location"]')
        const timingItem = directory.getByRole('button', { name: '操作耗时', exact: true })
        const directoryItems = directory.getByRole('button')
        await timingItem.waitFor()
        assert.deepEqual(await directoryItems.allTextContents(), ['操作概况', '检查结果与追溯', '操作耗时', '目标部署与传输', '技术详情与状态事件'])
        assert.equal(await currentItem.innerText(), '操作概况')
        const originalViewport = page.viewportSize()
        await page.setViewportSize({ width: 420, height: 680 })
        await waitForFiniteAnimations(page, { selector: '.app-side-layout' })
        try {
          const reader = detailDialog.locator('.erp-dev-operation-detail__scroll')
          const technical = detailDialog.locator('section.erp-dev-operation-technical-details')
          const topBefore = await directory.evaluate((node) => node.getBoundingClientRect().top)
          await timingItem.press('Enter')
          assert.equal(await currentItem.innerText(), '操作耗时')
          assert.equal(await detailDialog.getByRole('region', { name: '操作耗时', exact: true }).evaluate((node) => node === document.activeElement), true)
          await directory.getByRole('button', { name: '技术详情与状态事件', exact: true }).click()
          await technical.getByText(/^操作 ID：/u).waitFor()
          assert.equal(await technical.evaluate((node) => {
            const bounds = node.closest('.erp-dev-operation-detail__scroll').getBoundingClientRect()
            const title = node.querySelector('h3').getBoundingClientRect()
            return title.top >= bounds.top - 1 && title.bottom <= bounds.bottom + 1
          }), true, '定位到技术详情时标题进入阅读区，操作标识可核对')
          assert.equal(await currentItem.innerText(), '技术详情与状态事件')
          assert((await reader.evaluate((node) => node.scrollTop)) > 0)
          assert.equal(await reader.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true)
          assert.equal(await directory.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true)
          assert(Math.abs(await directory.evaluate((node) => node.getBoundingClientRect().top) - topBefore) <= 1)
          await reader.evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }))
          await currentItem.filter({ hasText: '操作概况' }).waitFor()
        } finally {
          await page.setViewportSize(originalViewport)
        }
        await detailDialog.getByRole('button', { name: '关闭', exact: true }).click()
        await detailDialog.waitFor({ state: 'hidden' })
        await detailTrigger.and(page.locator(':focus')).waitFor()
        for (const [label, count] of [['test 环境', 12], ['erp 正式环境', 2], ['历史制品 · GitHub', 6], ['历史目标 test-133', 1]]) {
          await chooseScope(label)
          await history.getByText(`共 ${count} 条记录`, { exact: true }).waitFor()
          const texts = await history.locator('tbody tr').allTextContents()
          assert.equal(texts.some((text) => text.includes(label === '历史制品 · GitHub' ? 'test 环境' : 'GitHub Release')), false)
          if (label === '历史制品 · GitHub') {
            await chooseWorkbenchFilter(page, '结果', '已通过')
            await history.getByText('匹配 6 / 共 6 条记录', { exact: true }).waitFor()
            await filters.getByRole('button', { name: '清空筛选', exact: true }).click()
            await history.getByText('共 6 条记录', { exact: true }).waitFor()
            assert.equal(new URL(page.url()).searchParams.get('history_target'), 'github-release')
          }
        }
        assert.equal(await history.getByRole('button', { name: '再次尝试', exact: true }).count(), 0)
        await history.getByText(/原始目标已退役/u).waitFor()
        // An old response that finishes after switching scope must never replace it.
        let releaseDemo
        let sawDemo
        const demoStarted = new Promise((resolve) => { sawDemo = resolve })
        const gate = new Promise((resolve) => { releaseDemo = resolve })
        await page.route('**/__dev/api/delivery/operations?*', async (route) => {
          if (new URL(route.request().url()).searchParams.get('target') !== 'demo-133') return route.fallback()
          sawDemo()
          await gate
          return route.fallback().catch(() => {})
        })
        await chooseScope('demo 环境')
        await demoStarted
        await chooseScope('erp 正式环境')
        await history.getByText('共 2 条记录', { exact: true }).waitFor()
        releaseDemo()
        await filters.getByRole('button', { name: '刷新记录', exact: true }).click()
        await history.getByText('共 2 条记录', { exact: true }).waitFor()
        let failing = true
        await page.route('**/__dev/api/delivery/operations?*', (route) => failing
          ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: '连接暂时中断' }) })
          : route.fallback())
        await filters.getByRole('button', { name: '刷新记录', exact: true }).click()
        await history.getByText('当前显示上次成功读回的操作记录', { exact: true }).waitFor()
        assert.equal(await history.locator('tbody tr[data-row-key]').count(), 2)
        failing = false
        await filters.getByRole('button', { name: '重试读取', exact: true }).click()
        await filters.getByRole('button', { name: '刷新记录', exact: true }).waitFor()
        await history.getByText('共 2 条记录', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, 'dev-version-history-isolation-recovery-desktop')

        const gitlabSummary = await installSummaryRoute(page)
        const archived = gitlabSummary.operations.find((item) => item.target === 'demo-133' && item.status === 'passed')
        const gitLabRoot = 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/'
        archived.trace = {
          commitUrl: `${gitLabRoot}commit/${archived.gitSha}`,
          pipelinesUrl: `${gitLabRoot}commit/${archived.gitSha}/pipelines`,
          releaseUrl: `${gitLabRoot}releases/artifact-${archived.gitSha}`,
          pipelineUrl: null,
        }
        archived.gitlabRecord = { status: 'recorded', mode: 'historical', deploymentId: 77, environmentUrl: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/environments/2', deploymentUrl: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/environments/2', evidenceUrl: 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/packages/99' }
        await page.goto(new URL('/__dev/version-center?view=history&target=demo-133&customer=yoyoosun', page.url()).href)
        await waitForView(page, 'history')
        const row = history.getByRole('row').filter({ hasText: '已归档' }).filter({ hasText: archived.version }).first()
        await row.waitFor()
        assert.equal(await row.getByRole('button', { name: '补录 GitLab', exact: true }).count(), 0)
        await row.press('Enter')
        const detail = page.getByRole('dialog')
        await detail.getByText('已登记 GitLab', { exact: true }).waitFor()
        assert.equal(await detail.locator('a[href]').evaluateAll((links, commitUrl) => links.some((link) => link.href === commitUrl), archived.trace.commitUrl), false)
        assert.equal(await detail.getByRole('navigation', { name: '操作详情目录' }).getByRole('button', { name: '目标部署与传输', exact: true }).count(), 0, '缺少传输指标的记录不提供该目录项')
        assert.equal(await detail.locator('a[href^="https://gitlab.saurick.me/"]').count(), 0)
        await page.getByRole('dialog').getByText(/历史补录：本页保留实际执行时间/u).waitFor()
        await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
}

export function createDevVersionCenterScenarios({
  assert,
  assertNoHorizontalOverflow,
  expectHeading,
}) {
  let summaryRequests = 0

  return [
    {
      name: 'dev-version-center-tabs-pagination-desktop',
      path: '/__dev/version-center?view=history&view=pipeline&history_action=promote&history_action=release',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [
        /console error \[path=\/__dev\/version-center\]: Failed to load resource: the server responded with a status of 503 .*\/__dev\/api\/delivery\/(?:operations\?|summary)/u,
      ],
      beforeNavigate: async (page) => {
        summaryRequests = 0
        const summary = await installSummaryRoute(page, () => {
          summaryRequests += 1
        })
        const sample = summary.operations.find((item) => item.target === 'customer-test-133' && item.status === 'passed')
        const more = Array.from({ length: 40 }, (_, index) => {
          const id = `c0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
          return { ...sample, id, version: `2026.08.07-${index + 1}`, idempotency: operationIdempotency(id) }
        })
        summary.operations.unshift(...more)
      },
      verify: async (page) => {
        await expectHeading(page, '版本与发布')
        await waitForView(page, 'versions')
        await page.waitForURL(
          (url) =>
            url.searchParams.getAll('view').length === 1 &&
            !url.searchParams.has('history_action'),
          { timeout: 10_000 }
        )
        await page
          .locator('.erp-dev-version-workspace')
          .waitFor({ state: 'visible' })
        assert.equal(
          await page
            .locator('.erp-dev-version-page > .erp-dev-page-header')
            .evaluate((node) => getComputedStyle(node).backgroundColor),
          'rgb(255, 255, 255)',
          '版本中心的标题与导航共用完整白色页头'
        )
        const versionEntry = page.getByRole('heading', { name: '版本与制品', exact: true })
        const versionTableBox = await versionEntry.boundingBox()
        const tabNavigationBox = await page
          .locator('.erp-dev-version-page > .erp-dev-page-header [role="tablist"]')
          .boundingBox()
        assert(versionTableBox && tabNavigationBox)
        assert(
          versionTableBox.y >= tabNavigationBox.y + tabNavigationBox.height &&
            versionTableBox.y < 500,
          '版本与制品入口应紧邻任务栏并在首屏出现'
        )
        assert.equal(await page.getByRole('table', { name: '发布状态摘要' }).count(), 0)
        assert.equal(await page.getByRole('button', { name: /生成发布制品|准备部署|检查回滚|清空并重建/u }).count(), 0)
        const environment = page.getByRole('region', { name: '版本发布范围', exact: true }).locator('.erp-dev-version-target-select')
        const environmentSelect = environment.getByRole('combobox', { name: '部署环境', exact: true })
        const assertEnvironment = async (target) => {
          await environment.getByText('部署环境', { exact: true }).waitFor()
          const value = environment.getByTitle(target.label, { exact: true })
          await value.waitFor()
          assert(await value.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), '页头应显示完整的部署环境名称')
          assert.equal(new URL(page.url()).searchParams.get('target'), target.key)
        }
        const [demoTarget, testTarget, productionTarget] = DEV_DELIVERY_TARGETS
        await assertEnvironment(demoTarget)
        const originalViewport = page.viewportSize()
        try {
          for (const width of [1920, 1280, 1024, 420]) {
            await page.setViewportSize({ ...originalViewport, width })
            await verifyDeploymentHeaderLayout(page, assert)
            if (width >= 1024) await assertNoHorizontalOverflow(page, `版本发布页头 ${width}px`)
          }
        } finally {
          await page.setViewportSize(originalViewport)
        }
        await expect(page.locator('.erp-dev-version-tab--versions tr[data-row-action]').first()).toBeVisible()
        await verifyTargetDataBoundaryHelp(page, assert, '保留 seed / fixture / 模拟业务数据')
        assert.equal(await page.locator('.erp-dev-version-current-operation').count(), 0, 'another environment operation must not appear under demo')
        const versionTable = page.locator('.erp-dev-version-tab--versions .ant-table')
        await expect(versionTable.getByRole('columnheader')).toHaveCount(5)
        assert.equal(await versionTable.getByRole('button', { name: '检查回滚', exact: true }).count(), 0)
        const firstRow = versionTable.locator('tbody tr[data-row-key]').first()
        await firstRow.getByText('已核验', { exact: true }).waitFor()
        assert.doesNotMatch(await firstRow.innerText(), /BuildKit|总大小|Server.*Web|七项制品/u)
        await expect(versionTable.getByRole('radio')).toHaveCount(0)
        await firstRow.click()
        const detail = page.getByRole('dialog', { name: '版本与制品' })
        await detail.getByText('七项制品、演练回执和同一提交的归档包已核验', { exact: true }).waitFor()
        await detail.getByRole('group', { name: '保留与可用性说明' }).waitFor()
        await detail.getByRole('button', { name: '关闭', exact: true }).click()
        await detail.waitFor({ state: 'hidden' })
        assert.equal(
          await page.locator('.erp-dev-environment-evidence').count(),
          0
        )
        const initialSummaryRequests = summaryRequests
        assert(initialSummaryRequests > 0)
        const historyLength = await page.evaluate(() => window.history.length)
        await page.getByRole('tab', { name: '版本与部署', exact: true, selected: true }).click()
        assert.equal(await page.evaluate(() => window.history.length), historyLength, '重复点击当前页签不新增浏览历史')

        await environment.click()
        const options = page.getByRole('listbox').getByRole('option')
        await options.first().waitFor()
        assert.deepEqual(await options.allTextContents(), DEV_DELIVERY_TARGETS.map(({ label }) => label))
        await page.getByRole('option', { name: testTarget.label, exact: true }).click()
        await waitForView(page, 'versions')
        await assertEnvironment(testTarget)
        await page.getByRole('tab', { name: '候选资格', exact: true }).click()
        await waitForView(page, 'overview')
        await assertEnvironment(testTarget)
        const summaryTable = page.getByRole('table', { name: '发布状态摘要' })
        await summaryTable.getByRole('rowgroup', { name: '准备条件' }).waitFor()
        assert.equal(await summaryTable.locator('tbody tr[data-kind]').count(), 7)
        await page.getByRole('table', { name: '发布状态摘要' }).waitFor()
        await page.goBack()
        await waitForView(page, 'versions')
        await assertEnvironment(testTarget)
        await verifyTargetDataBoundaryHelp(page, assert, '普通部署默认保留现有数据；需要时独立清空并重建测试数据')

        await openVersionRecordView(page)
        await waitForView(page, 'history')
        await assertEnvironment(testTarget)
        assert.equal(await page.getByRole('button', { name: '生成发布制品', exact: true }).count(), 0)
        await page
          .locator('.erp-dev-version-tab--history')
          .waitFor({ state: 'visible' })
        assert.equal(await page.locator('.erp-dev-version-current-operation').isVisible(), true)

        const historyView = page.locator('.erp-dev-version-tab--history')
        await historyView.getByText('共 52 条记录', { exact: true }).waitFor()
        const filters = page.locator('.erp-dev-version-context[data-workbench-area="operations"]').getByRole('search', { name: '筛选发布与部署记录' })
        const action = filters.getByRole('button', { name: /^动作：/u })
        const results = filters.getByRole('button', { name: /^结果：/u })
        const clearFilters = filters.getByRole('button', { name: '清空筛选', exact: true })
        const statistics = historyView.getByRole('group', { name: '当前筛选的操作统计' })
        await statistics.getByText('通过 51', { exact: true }).waitFor()
        const distribution = statistics.getByRole('img', { name: /筛选结果分布/u })
        await distribution.waitFor()
        assert((await distribution.boundingBox()).width > 0)
        const filterBoxes = () => filters.evaluate((node) => Array.from(
          node.querySelectorAll('.erp-dev-operation-history-result, .erp-dev-operation-history-filter-field, .erp-dev-operation-history-actions'),
          (field) => {
            const box = field.getBoundingClientRect()
            return {
              x: box.x,
              center: box.y + box.height / 2,
              width: box.width,
              basis: getComputedStyle(field).flexBasis,
              groupWidth: field.parentElement.clientWidth,
              groupGap: getComputedStyle(field.parentElement).columnGap,
              toolbarWidth: node.clientWidth,
            }
          }
        ))
        const initialBoxes = await filterBoxes()
        assert.equal(initialBoxes.length, 5)
        assert(initialBoxes.every(({ center }) => Math.abs(center - initialBoxes[0].center) <= 1), `桌面筛选和操作应共用一行，实测 ${JSON.stringify(initialBoxes)}`)
        assert((await historyView.locator('thead').boundingBox()).y - (await statistics.boundingBox()).y <= 32, '统计摘要应与表头紧邻')
        assert.equal(await clearFilters.isDisabled(), true)
        await action.press('ArrowDown')
        const actionOptions = page.getByRole('dialog', { name: '选择动作' }).getByRole('group', { name: '动作' }).getByRole('button')
        await expect(actionOptions).toHaveText(['全部动作', '部署版本', '回滚版本', '清空并重建数据'])
        await expect(actionOptions.first()).toBeFocused()
        await actionOptions.nth(1).click()
        await page.waitForURL((url) => url.searchParams.get('history_action') === 'promote')
        await chooseWorkbenchFilter(page, '结果', '需处理')
        await statistics.getByText('匹配 1 / 共 52 条记录', { exact: true }).waitFor()
        await expect(results).toHaveAccessibleName('结果：需处理')
        const filteredBoxes = await filterBoxes()
        assert(filteredBoxes.every((box, index) => ['x', 'center', 'width'].every((dimension) => Math.abs(box[dimension] - initialBoxes[index][dimension]) <= 1)), '启用清空和切换已选条件时，筛选控件应保持原位')
        await clearFilters.click()
        await statistics.getByText('共 52 条记录', { exact: true }).waitFor()
        assert.equal(await clearFilters.isDisabled(), true)
        await expect(results).toHaveAccessibleName('结果：全部')
        assert(!new URL(page.url()).searchParams.has('history_action'))
        const desktopViewport = page.viewportSize()
        await page.setViewportSize({ width: 420, height: 720 })
        try {
          await assertEnvironment(testTarget)
          await environmentSelect.press('ArrowDown')
          await options.first().waitFor()
          const dropdown = await page.getByRole('listbox').boundingBox()
          assert(dropdown && dropdown.x >= 0 && dropdown.x + dropdown.width <= 420, '窄窗口的部署环境选项保持可见')
          await environmentSelect.press('Escape')
          await options.first().waitFor({ state: 'hidden' })
          await waitForFiniteAnimations(page, { selector: '.erp-dev-operation-history-filters' })
          const narrowBoxes = await filterBoxes()
          assert(narrowBoxes.at(-1).center > narrowBoxes[0].center, '窄屏筛选应按空间换行')
          const touchBoxes = await filters.locator('.erp-choice-popover__trigger, .ant-input-affix-wrapper, .erp-dev-operation-history-actions .ant-btn').evaluateAll((controls) => controls.map((node) => {
            const { bottom, height, left, right, top } = node.getBoundingClientRect()
            return { bottom, height, left, right, top }
          }))
          assert.equal(touchBoxes.length, 6)
          assert(touchBoxes.every(({ height }) => height >= 44), `窄屏选择、搜索和操作保持 44px 触区 ${JSON.stringify(touchBoxes)}`)
          assert(touchBoxes.every((box, index) => touchBoxes.slice(index + 1).every((next) =>
            box.right <= next.left + 1 || box.bottom <= next.top + 1
          )), '窄屏换行后的控件边框应互不覆盖')
          await assertNoHorizontalOverflow(page, 'dev-version-history-filters-narrow')
        } finally {
          await page.setViewportSize(desktopViewport)
        }
        await historyView.locator('.ant-pagination-item-2').click()
        await historyView.getByText('2026.08.08-2', { exact: true }).waitFor()
        assert.equal(await historyView.getByRole('row').count(), 3)
        await historyView.locator('.app-pagination .ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible').getByText('100 条/页', { exact: true }).click()
        await expect(historyView.locator('.app-pagination')).toContainText('第 1-52 条 / 共 52 条')
        await expect(historyView.locator('tbody tr.ant-table-row')).toHaveCount(52)
        const historySearch = page.getByRole('textbox', { name: '搜索版本、SHA 或操作 ID' })
        await historySearch.fill('2026.08.08-1')
        await historySearch.press('Enter')
        await historyView.getByText('匹配 4 / 共 52 条记录', { exact: true }).waitFor()
        await historySearch.fill('does-not-exist')
        await historySearch.press('Enter')
        await historyView.getByText('没有符合筛选条件的记录，请调整或清空上方条件', { exact: true }).waitFor()
        await page.getByRole('button', { name: '清空筛选', exact: true }).click()
        await historyView.getByText('共 52 条记录', { exact: true }).waitFor()
        let historyUnavailable = true
        await page.route('**/__dev/api/delivery/operations?*', async (route) => {
          if (!historyUnavailable) return route.fallback()
          return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: '暂时不可读' }) })
        })
        await historySearch.fill('2026.08.08-9')
        await historySearch.press('Enter')
        await historyView.getByText('控制台操作记录当前不可读', { exact: true }).waitFor()
        assert.equal(await historySearch.inputValue(), '2026.08.08-9')
        assert.equal(await historyView.getByRole('table').count(), 0)
        assert.equal(await historyView.getByText('共 0 条记录', { exact: true }).count(), 0)
        historyUnavailable = false
        await filters.getByRole('button', { name: '重试读取', exact: true }).click()
        await historyView.getByText('匹配 1 / 共 52 条记录', { exact: true }).waitFor()
        await page.getByRole('button', { name: '清空筛选', exact: true }).click()
        await historyView.getByText('共 52 条记录', { exact: true }).waitFor()

        await page.getByRole('link', { name: 'GitLab 流水线', exact: true }).waitFor()
        assert.equal(await page.getByRole('tab', { name: '发布与部署耗时' }).count(), 0)
        assert.equal(summaryRequests, initialSummaryRequests, '切换记录复用版本快照')
        await chooseWorkspaceTool(page, '交付核对')
        await page.locator('[data-station="candidate"]').click()
        assert.equal(await page.getByRole('link', { name: '制品核验', exact: true }).count(), 0)
        await chooseWorkspaceTool(page, '版本与发布')
        await page.getByRole('tab', { name: '版本与部署', exact: true }).click()
        await waitForView(page, 'versions')
        await assertEnvironment(testTarget)
        await expect(page.locator('.erp-dev-version-tab--versions .app-pagination')).toContainText('第 1-14 条 / 共 14 条')
        await versionTable
          .getByText('2026.08.08-7', { exact: true })
          .waitFor()
        assert.equal(await versionTable.locator('tbody tr[data-row-key]').count(), 14)
        const runningRow = versionTable.getByRole('row').filter({ hasText: '2026.08.08-7' })
        assert.equal(await runningRow.getByText('当前运行', { exact: true }).count(), 1)
        assert.equal(await runningRow.getByRole('button').count(), 0)
        const rollbackRow = versionTable.getByRole('row').filter({ hasText: '2026.08.08-6' })
        assert.equal(await rollbackRow.getByRole('button', { name: '检查回滚', exact: true }).count(), 0)
        assert.equal(await rollbackRow.getByRole('button', { name: '准备部署', exact: true }).count(), 0)
        assert.equal(summaryRequests, initialSummaryRequests + 2, '交付概览和重新进入版本中心各核对一次，翻页不重读')
        await assertNoHorizontalOverflow(
          page,
          'dev-version-center-tabs-pagination-desktop'
        )

        assert.equal(await page.getByRole('link', { name: /操作指引/u }).count(), 0, '版本页沿用常驻导航，不重复提供跨页指引入口')
        const originalTargetKey = new URL(page.url()).searchParams.get('target')
        const guideUrl = new URL(DEV_VERSION_GUIDE_ROUTE, page.url())
        guideUrl.searchParams.set('customer', new URL(page.url()).searchParams.get('customer'))
        const initialPageCount = page.context().pages().length
        const guideRequests = []
        const isolateGuideApi = async (route) => {
          if (!new URL(page.url()).pathname.endsWith('/guide')) return route.fallback()
          guideRequests.push(route.request().url())
          return route.abort()
        }
        await page.route('**/__dev/api/**', isolateGuideApi)
        await page.goto(guideUrl.href)
        await page.waitForURL((url) => url.pathname === DEV_VERSION_GUIDE_ROUTE)
        const guidePage = page
        try {
          await expectHeading(guidePage, '发布指引')
          await guidePage.reload()
          await expectHeading(guidePage, '发布指引')
          assert.match(await guidePage.title(), /发布指引/u)
          assert.equal(await guidePage.getByRole('link', { name: '返回版本发布' }).count(), 0, '独立阅读页沿用浏览器历史恢复来源')
          const ciGuide = guidePage.getByRole('region', {
            name: 'CI/CD 流程与原理',
          })
          const diagrams = ciGuide.locator('.erp-markdown-mermaid')
          const chartCount = CI_WORKFLOW_SECTIONS.reduce(
            (count, { chart, charts }) => count + (charts?.length ?? Number(Boolean(chart))),
            0
          )
          await expect(diagrams).toHaveCount(chartCount)
          await ciGuide.locator('[data-section="delivery"] [data-mermaid-status="rendered"]').waitFor()
          for (const diagram of await diagrams.all()) {
            await waitForMermaidFit(guidePage, diagram)
            await assertMermaidFits(diagram, assert)
            await assertMermaidZoomMode(diagram, assert, 'fit-all')
          }
          await assertManualGuideViewport(guidePage, assert)
          for (const viewport of [
            { width: 1920, height: 1080 },
            { width: 1440, height: 500 },
          ]) {
            await guidePage.setViewportSize(viewport)
            await assertManualGuideViewport(guidePage, assert)
            for (const diagram of await diagrams.all()) {
              await waitForMermaidFit(guidePage, diagram)
              await assertMermaidFits(diagram, assert)
            }
            if (viewport.width === 1920) {
              const layoutDiagram = ciGuide.locator('[data-section="ci-entry"] .erp-markdown-mermaid')
              await layoutDiagram.locator('[data-diagram-zoom-action="fit"]').click()
              await guidePage.mouse.move(0, 0)
              await assertMermaidZoomMode(layoutDiagram, assert, 'fit')
              await layoutDiagram.scrollIntoViewIfNeeded()
              await layoutDiagram.locator('[data-diagram-zoom-action="reset"]').click()
              await guidePage.mouse.move(0, 0)
              await assertMermaidZoomMode(layoutDiagram, assert, 'reset')
              await layoutDiagram.locator('[data-diagram-zoom-action="fit-all"]').click()
              await assertMermaidZoomMode(layoutDiagram, assert, 'fit-all')
              await switchMermaidLayout(guidePage, layoutDiagram, assert)
              await layoutDiagram.scrollIntoViewIfNeeded()
              await switchMermaidLayout(guidePage, layoutDiagram, assert)
            }
          }
          await guidePage.setViewportSize({ width: 1440, height: 900 })
          assert.equal(
            await ciGuide.locator('.ant-collapse').count(),
            0,
            '独立阅读页不应提供折叠面板'
          )
          assert.equal(
            await ciGuide.locator('.erp-dev-ci-guide__chapter').count(),
            CI_WORKFLOW_SECTIONS.length
          )
          for (const section of CI_WORKFLOW_SECTIONS) {
            assert.equal(
              await ciGuide
                .getByRole('heading', { name: section.label, exact: true })
                .isVisible(),
              true,
              `${section.label}应直接展开可读`
            )
          }
          assert.equal(await diagrams.count(), chartCount)
          const chapterNav = guidePage.getByRole('navigation', {
            name: '发布指引章节目录',
          })
          assert.equal(await guidePage.locator('.erp-dev-workspace-nav:visible').count(), 1, '宽屏只保留控制台共用侧栏')
          assert.equal(await guidePage.locator('.erp-dev-version-guide-page .erp-dev-workspace-nav').count(), 0, '指引内部不再嵌套控制台侧栏')
          assert.equal(
            await chapterNav.getByRole('link').count(),
            CI_WORKFLOW_SECTIONS.length + 7
          )
          assert.equal(
            await chapterNav.getByRole('link').evaluateAll((links) =>
              links.every((link) => {
                const href = link.getAttribute('href')
                return (
                  href.startsWith('#') &&
                  link.target !== '_blank' &&
                  document.getElementById(href.slice(1))
                )
              })
            ),
            true,
            '目录链接应在本页指向真实章节'
          )

          const parallelLink = chapterNav.getByRole('link', {
            name: 'Job 并行、汇总与等待',
            exact: true,
          })
          await guidePage.evaluate(() => window.scrollTo(0, 0))
          await parallelLink.click()
          const parallelHeading = ciGuide.getByRole('heading', {
            name: 'Job 并行、汇总与等待',
            exact: true,
          })
          await parallelHeading.waitFor()
          await guidePage.waitForFunction(() => {
            const { top } = document
              .getElementById('dev-version-guide-ci-parallel')
              .getBoundingClientRect()
            return top >= 0 && top <= 48
          })
          assert.equal(new URL(guidePage.url()).hash, '#dev-version-guide-ci-parallel')
          assert(await guidePage.evaluate(() => scrollY > 0), '点击章节目录应滚动整页正文')
          await guidePage.reload()
          await parallelHeading.waitFor()
          await guidePage.waitForFunction(() => {
            const top = document
              .getElementById('dev-version-guide-ci-parallel')
              ?.getBoundingClientRect().top
            return top >= 0 && top <= 48
          })

          for (const [title, id] of [
            ['四处操作各管什么', 'dev-version-guide-scope-title'],
            ['先判断能不能继续', 'dev-version-guide-conditions-title'],
            ['自动续办怎么交接', 'dev-version-guide-automation-title'],
            ['Git 索引锁怎么处理', 'dev-version-guide-lock-title'],
            ['交付核验入口', 'dev-version-guide-steps-title'],
            ['发布边界与结果核验', 'dev-version-guide-boundary'],
          ]) {
            await chapterNav.getByRole('link', { name: title, exact: true }).click()
            await guidePage.waitForFunction((targetId) => {
              const box = document.getElementById(targetId).getBoundingClientRect()
              return box.top >= 0 && box.top < innerHeight
            }, id)
            assert.equal(new URL(guidePage.url()).hash, `#${id}`)
            if (id === 'dev-version-guide-conditions-title') {
              const decision = guidePage.getByRole('region', { name: title })
              const branches = decision.getByRole('group', { name: '发布判断分支' })
              for (const [label, expected] of [
                ['条件齐全', /确认本次操作的授权范围/u],
                ['缺少回执', /回到缺项复核/u],
                ['存在冲突', /从第 1 步重新核对/u],
              ]) {
                const branch = branches.getByRole('button', { name: new RegExp(label, 'u') })
                await branch.click()
                assert.equal(await branch.getAttribute('aria-pressed'), 'true')
                assert.match(await decision.getByRole('status').innerText(), expected)
                assert.equal(await decision.getByRole('list').getByText(label, { exact: true }).count(), 3)
              }
              await branches.getByRole('button', { name: /存在冲突/u }).click()
              assert.equal(await branches.getByRole('button', { pressed: false }).count(), 3)
            }
          }
          assert.equal(
            page.context().pages().length,
            initialPageCount,
            '进入指引与章节跳转都不应新开标签页'
          )
          const automationSection = guidePage.getByRole('region', {
            name: '自动续办怎么交接',
          })
          await automationSection
            .locator('[data-mermaid-status="rendered"]')
            .waitFor({ state: 'visible', timeout: 10_000 })
          assert.equal(
            await automationSection.getByText(/先删除并读回本次心跳/u).isVisible(),
            true
          )
          const lockSection = guidePage.getByRole('region', {
            name: 'Git 索引锁怎么处理',
          })
          const lockDiagram = lockSection.locator('[data-mermaid-status="rendered"]')
          await lockDiagram.waitFor({ state: 'visible', timeout: 10_000 })
          const lockCanvas = lockSection.locator('.erp-markdown-mermaid__canvas')
          await lockCanvas.scrollIntoViewIfNeeded()
          await waitForMermaidFit(guidePage, lockDiagram)
          const previewZoom = Number(await lockCanvas.getAttribute('data-mermaid-zoom'))
          await lockSection
            .getByRole('button', {
              name: '放大Git index.lock 检查与恢复流程',
            })
            .click()
          await guidePage.waitForFunction(
            ({ canvas, previous }) => Number(canvas.dataset.mermaidZoom) > previous,
            { canvas: await lockCanvas.elementHandle(), previous: previewZoom }
          )
          await lockSection
            .getByRole('button', {
              name: '重置Git index.lock 检查与恢复流程为 100%',
            })
            .click()
          assert.equal(await lockCanvas.getAttribute('data-mermaid-zoom'), '100')
          await switchMermaidLayout(
            guidePage,
            lockSection.locator('.erp-markdown-mermaid'),
            assert
          )
          await switchMermaidLayout(
            guidePage,
            lockSection.locator('.erp-markdown-mermaid'),
            assert
          )

          await guidePage.setViewportSize({ width: 480, height: 850 })
          await assertManualGuideViewport(guidePage, assert)
          const guideBody = guidePage.locator('.erp-dev-version-guide-content')
          assert.equal(
            await guideBody.evaluate((node) => node.scrollWidth <= node.clientWidth),
            true,
            '窄屏指引页不得被流程图撑宽'
          )
          assert.equal(
            await lockSection
              .locator('.erp-markdown-mermaid__viewport')
              .evaluate((node) => node.scrollWidth <= node.clientWidth + 2),
            true,
            '窄屏流程图应适配自身视口，不再被固定最小宽度撑开'
          )
          await assertNoHorizontalOverflow(guidePage, 'dev-version-guide-narrow')
          assert.deepEqual(guideRequests, [], '阅读指引不应读取实时操作或目标状态')
        } finally {
          await page.unroute('**/__dev/api/**', isolateGuideApi)
        }
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.goBack()
        await expectHeading(page, '版本与发布')
        await waitForView(page, 'versions')
        assert.equal(new URL(page.url()).searchParams.get('customer'), 'yoyoosun')
        assert.equal(new URL(page.url()).searchParams.get('target'), originalTargetKey, '浏览器返回恢复原部署目标')
        assert.equal(page.context().pages().length, initialPageCount)
        await selectDeploymentEnvironment(page, productionTarget.key)
        await assertEnvironment(productionTarget)
        await verifyTargetDataBoundaryHelp(page, assert, '独立正式数据；仅显式部署，不提供测试数据重建')
        await page.goBack()
        await assertEnvironment(testTarget)
        await selectDeploymentEnvironment(page, demoTarget.key)
        await assertEnvironment(demoTarget)
        await openVersionRecordView(page)
        await waitForView(page, 'history')
        assert.equal(new URL(page.url()).searchParams.get('target'), 'demo-133')
        assert.equal(await page.locator('.erp-dev-version-current-operation').count(), 0, 'returning to demo must not display the test operation')
        await assertNoHorizontalOverflow(
          page,
          'dev-version-center-tabs-pagination-desktop-history'
        )
        await verifyHistoryIsolationRecovery(page, assert, assertNoHorizontalOverflow)
      },
    },
  ]
}
