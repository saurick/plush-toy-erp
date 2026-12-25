const NOW = '2026-08-09T08:00:00.000Z'
const OPERATION_ID = '11111111-1111-4111-8111-111111111111'
const HISTORY_OPERATION_IDS = Object.freeze([
  OPERATION_ID,
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
])

const repository = Object.freeze({
  commit: '0d3f91e24d82133ba8ff1893ad6333fd7d6d1c54',
  dirty: true,
  fingerprint: 'b'.repeat(64),
})
const historicalRepository = Object.freeze({
  commit: 'f'.repeat(40),
  dirty: false,
  fingerprint: 'a'.repeat(64),
})

function passedStage(id, label, startedAt, finishedAt, durationMs) {
  return Object.freeze({
    id,
    label,
    status: 'passed',
    startedAt,
    finishedAt,
    durationMs,
  })
}

const PRE_WEB_STAGE_TIMINGS = Object.freeze([
  passedStage(
    'strict_profile',
    '严格门禁配置',
    '2026-08-09T07:55:00.000Z',
    '2026-08-09T07:55:10.000Z',
    10_000
  ),
  passedStage(
    'shellcheck',
    'Shell 静态检查',
    '2026-08-09T07:55:10.000Z',
    '2026-08-09T07:55:15.000Z',
    5_000
  ),
  passedStage(
    'shfmt',
    'Shell 格式检查',
    '2026-08-09T07:55:15.000Z',
    '2026-08-09T07:55:20.000Z',
    5_000
  ),
  passedStage(
    'yamllint',
    'YAML 静态检查',
    '2026-08-09T07:55:20.000Z',
    '2026-08-09T07:55:25.000Z',
    5_000
  ),
  passedStage(
    'environment_profile',
    '环境与工具链准备',
    '2026-08-09T07:55:25.000Z',
    '2026-08-09T07:55:45.000Z',
    20_000
  ),
  passedStage(
    'shared',
    '共享基础检查',
    '2026-08-09T07:55:45.000Z',
    '2026-08-09T07:55:55.000Z',
    10_000
  ),
  passedStage(
    'secrets',
    '敏感信息扫描',
    '2026-08-09T07:55:55.000Z',
    '2026-08-09T07:56:00.000Z',
    5_000
  ),
])
const PASSED_WEB_STAGE_TIMING = passedStage(
  'web',
  'Web 测试与生产构建',
  '2026-08-09T07:56:00.000Z',
  '2026-08-09T07:58:00.000Z',
  120_000
)
const POST_WEB_STAGE_TIMINGS = Object.freeze([
  passedStage(
    'server',
    '隔离数据库、迁移与 Server 测试',
    '2026-08-09T07:58:00.000Z',
    '2026-08-09T07:59:00.000Z',
    60_000
  ),
  passedStage(
    'resource_sensitive_node',
    '资源敏感发布合同',
    '2026-08-09T07:59:00.000Z',
    '2026-08-09T07:59:15.000Z',
    15_000
  ),
  passedStage(
    'critical_postgres',
    '关键 PostgreSQL 合同',
    '2026-08-09T07:59:15.000Z',
    '2026-08-09T07:59:35.000Z',
    20_000
  ),
  passedStage(
    'browser',
    '浏览器回归',
    '2026-08-09T07:59:35.000Z',
    '2026-08-09T07:59:50.000Z',
    15_000
  ),
  passedStage(
    'govulncheck',
    'Go 可达漏洞检查',
    '2026-08-09T07:59:50.000Z',
    NOW,
    10_000
  ),
])

function qualityOperation(
  status = 'running',
  operationRepository = repository
) {
  const terminal = ['failed', 'passed', 'cancelled', 'timed_out'].includes(
    status
  )
  const stageTimings =
    status === 'passed'
      ? [
          ...PRE_WEB_STAGE_TIMINGS,
          PASSED_WEB_STAGE_TIMING,
          ...POST_WEB_STAGE_TIMINGS,
        ]
      : [
          ...PRE_WEB_STAGE_TIMINGS,
          {
            id: 'web',
            label: 'Web 测试与生产构建',
            status: status === 'failed' ? 'failed' : 'running',
            startedAt: '2026-08-09T07:56:00.000Z',
            finishedAt: status === 'running' ? null : NOW,
            durationMs: status === 'running' ? null : 240_000,
          },
        ]
  const receiptStatus = ['failed', 'passed'].includes(status) ? status : null
  return {
    kind: 'plush.dev-quality-gate-operation-public',
    id: OPERATION_ID,
    profile: 'strict',
    repository: operationRepository,
    status,
    stage: status === 'passed' ? 'govulncheck' : 'web',
    stageTimings,
    receipt: receiptStatus
      ? {
          profile: 'strict',
          status: receiptStatus,
          gitCommit: operationRepository.commit,
          treeState: operationRepository.dirty ? 'dirty' : 'clean',
          durationMs: 300_000,
          finishedAt: NOW,
          executed: status === 'passed' ? 13 : 8,
          passed: status === 'passed' ? 13 : 7,
          failed: status === 'failed' ? 1 : 0,
          skipped: 0,
          environmentFingerprint: 'e'.repeat(64),
          bottleneckStageId: 'web',
          stageTimings,
        }
      : null,
    cleanup: terminal
      ? { status: 'complete', message: '进程组和运行锁已完成清理读回' }
      : { status: 'pending', message: '等待运行结束后清理' },
    firstFailure: status === 'failed' ? 'Web 测试与生产构建未通过' : '',
    cancelRequestedAt: null,
    revision: 3,
    createdAt: '2026-08-09T07:55:00.000Z',
    updatedAt: NOW,
    finishedAt: terminal ? NOW : null,
    message:
      status === 'failed'
        ? 'Web 测试与生产构建未通过，请修复后重新运行'
        : status === 'running'
          ? '正在运行 Web 测试与生产构建'
          : '质量门禁已通过',
  }
}

function historicalQualityOperation(id, durationMs, createdAt, finishedAt) {
  const operation = qualityOperation('passed', historicalRepository)
  return {
    ...operation,
    id,
    createdAt,
    updatedAt: finishedAt,
    finishedAt,
    receipt: {
      ...operation.receipt,
      durationMs,
      finishedAt,
    },
  }
}

export function createQualityGateStyleSummary(
  mode = 'idle',
) {
  const historicalOperations = [
    historicalQualityOperation(
      HISTORY_OPERATION_IDS[0],
      300_000,
      '2026-08-09T07:55:00.000Z',
      NOW
    ),
    historicalQualityOperation(
      HISTORY_OPERATION_IDS[1],
      345_000,
      '2026-08-09T06:54:15.000Z',
      '2026-08-09T07:00:00.000Z'
    ),
    historicalQualityOperation(
      HISTORY_OPERATION_IDS[2],
      270_000,
      '2026-08-09T05:55:30.000Z',
      '2026-08-09T06:00:00.000Z'
    ),
  ]
  const operations =
    mode === 'idle'
      ? []
      : mode === 'history'
        ? historicalOperations
        : [qualityOperation(mode)]
  const operation = operations[0] || null
  const active = mode === 'running'
  return {
    kind: 'plush.dev-quality-gates-summary',
    browserEnvironment: {
      playwrightVersion: '1.60.0',
      chromiumVersion: '150.0.1234.5',
      installedPlaywright: '1.60.0',
      installedChrome: '148.0.1234.6',
      chromiumRun: null,
      chromeRun: null,
    },
    generatedAt: NOW,
    repository,
    environment: {
      disposableDatabaseReady: true,
      message: '一次性数据库环境已就绪',
    },
    busy: active
      ? { active: true, kind: 'quality', profile: 'strict' }
      : { active: false, kind: '', profile: '' },
    profiles: {
      full: {
        timeoutMs: 5_400_000,
        stages: [
          {
            id: 'environment_profile',
            label: '环境与工具链准备',
            parallel: false,
          },
          { id: 'shared', label: '共享基础检查', parallel: true },
          { id: 'secrets', label: '敏感信息扫描', parallel: false },
          { id: 'web', label: 'Web 测试与生产构建', parallel: true },
          {
            id: 'server',
            label: '隔离数据库、迁移与 Server 测试',
            parallel: true,
          },
          {
            id: 'resource_sensitive_node',
            label: '资源敏感发布合同',
            parallel: false,
          },
          {
            id: 'critical_postgres',
            label: '关键 PostgreSQL 合同',
            parallel: false,
          },
          { id: 'browser', label: '浏览器回归', parallel: false },
          { id: 'govulncheck', label: 'Go 可达漏洞检查', parallel: false },
        ],
        substeps: {
          shared: [
            { id: 'repository_guards', label: '仓库与生成物守卫' },
            { id: 'node_tests', label: 'Scripts Node 合同测试' },
            { id: 'script_boundaries', label: '脚本与私有化边界' },
            { id: 'customer_config', label: '客户配置合同' },
          ],
          web: [
            { id: 'eslint', label: 'JavaScript 静态检查' },
            { id: 'stylelint', label: '样式静态检查' },
            { id: 'web_test', label: 'Web 自动化测试' },
            { id: 'production_build', label: 'Web 生产构建' },
            { id: 'production_boundary', label: 'DEV 与生产隔离检查' },
          ],
        },
      },
      strict: {
        timeoutMs: 10_800_000,
        stages: [
          { id: 'strict_profile', label: '严格门禁配置', parallel: false },
          { id: 'shellcheck', label: 'Shell 静态检查', parallel: false },
          { id: 'shfmt', label: 'Shell 格式检查', parallel: false },
          { id: 'yamllint', label: 'YAML 静态检查', parallel: false },
          {
            id: 'environment_profile',
            label: '环境与工具链准备',
            parallel: false,
          },
          { id: 'shared', label: '共享基础检查', parallel: true },
          { id: 'secrets', label: '敏感信息扫描', parallel: false },
          { id: 'web', label: 'Web 测试与生产构建', parallel: true },
          {
            id: 'server',
            label: '隔离数据库、迁移与 Server 测试',
            parallel: true,
          },
          {
            id: 'resource_sensitive_node',
            label: '资源敏感发布合同',
            parallel: false,
          },
          {
            id: 'critical_postgres',
            label: '关键 PostgreSQL 合同',
            parallel: false,
          },
          { id: 'browser', label: '浏览器回归', parallel: false },
          { id: 'govulncheck', label: 'Go 可达漏洞检查', parallel: false },
        ],
        substeps: {
          shared: [
            { id: 'repository_guards', label: '仓库与生成物守卫' },
            { id: 'node_tests', label: 'Scripts Node 合同测试' },
            { id: 'script_boundaries', label: '脚本与私有化边界' },
            { id: 'customer_config', label: '客户配置合同' },
          ],
          web: [
            { id: 'eslint', label: 'JavaScript 静态检查' },
            { id: 'stylelint', label: '样式静态检查' },
            { id: 'web_test', label: 'Web 自动化测试' },
            { id: 'production_build', label: 'Web 生产构建' },
            { id: 'production_boundary', label: 'DEV 与生产隔离检查' },
          ],
        },
      },
    },
    currentOperation: active ? operation : null,
    operations,
    proofs: {
      full: {
        profile: 'full',
        status: 'missing',
        current: false,
        releaseEligible: false,
        reused: false,
        receipt: null,
      },
      strict: {
        profile: 'strict',
        status: 'missing',
        current: false,
        releaseEligible: false,
        reused: false,
        receipt: null,
      },
    },
    status: {
      tone: active ? 'info' : mode === 'failed' ? 'warning' : 'warning',
      title: active
        ? '严格门禁正在运行'
        : mode === 'failed'
          ? '最近严格门禁未通过'
          : '工作区还有未提交改动',
      description: active
        ? '正在运行 Web 测试与生产构建'
        : mode === 'failed'
          ? '请先修复第一失败阶段，再重新运行。'
          : '可以验证当前改动，但结果不能作为固定版本发布证明。',
      recommendation: active
        ? '进度会自动更新，结束后可查看诊断结果和资源清理记录。'
        : '由 Codex 核对当前改动和已有回执，补测缺少的项目。',
      releaseEligible: false,
      notProven: ['干净 exact SHA', '目标环境发布', '客户 UAT'],
    },
  }
}

function governance() {
  const statistics = {
    sampleCount: 2,
    medianDurationMs: 704_000,
    slowerDurationMs: 760_000,
    enoughSamples: false,
    environmentFingerprint: 'e'.repeat(64),
    treeState: 'dirty',
  }
  return {
    kind: 'plush.quality-gate-governance',

    filter: 'relevant',
    q: '',
    changedCount: 18,
    rows: [
      {
        key: 'strict',
        label: '严格门禁',
        prevents: '发版前工具链、Shell、YAML 和完整质量证据缺失',
        trigger: '准备发版或需要严格发布候选证据时',
        riskLevel: 'high',
        profiles: ['strict'],
        sources: ['scripts/qa/strict.sh', '.gitlab-ci.yml'],
        evidence: 'dev-workbench-receipt/v1',
        blocks: '当前版本进入版本发布',
        relationship: '在 full 主路径前增加严格静态检查',
        exitCondition: '不能因耗时或近期无失败删除',
        highConsequence: true,
        current: false,
        recentResult: 'missing',
        statistics,
        advice: '有独立高风险价值，建议保留',
      },
      {
        key: 'browser-experience',
        label: '页面与真实浏览器',
        prevents: '路由、交互、暗色、移动端和真实渲染回归',
        trigger: '用户可见页面或样式变化时',
        riskLevel: 'high',
        profiles: ['full', 'strict'],
        sources: ['web/scripts/styleL1.mjs'],
        evidence: 'browser stage and scenario evidence',
        blocks: '用户可见页面交付',
        relationship: '静态测试不能替代真实浏览器',
        exitCondition: '只有等价真实浏览器证据稳定接入后才能替代',
        highConsequence: false,
        current: false,
        recentResult: 'missing',
        statistics,
        advice: '暂无足够样本',
      },
    ],
    complexity: [
      {
        key: 'strict-sample-shortage',
        gateKeys: ['strict'],
        signal: '暂无足够样本',
        detail: '严格门禁的同环境、同工作区状态样本少于 3 次，暂不判断趋势。',
        recommendation: '需要人工确认，不能自动删除',
        severity: 'info',
      },
      {
        key: 'strict-full-layering',
        gateKeys: ['full', 'strict'],
        signal: '共享同一 full 主路径',
        detail: 'strict 复用 full，不复制第二份测试列表。',
        recommendation: '有独立高风险价值，建议保留',
        severity: 'success',
      },
    ],
  }
}

export function createQualityGapFixture() {
  return {
    kind: 'plush.quality-gate-gap-analysis',
    range: 'current',
    risk: 'all',
    changedCount: 18,
    affectedScopes: ['T0', 'T1', 'T5'],
    maxAffectedScope: 'T5',
    localGate: 'full',
    matched: true,
    categories: [
      {
        key: 'frontend',
        label: '前端页面',
        risk: '静态检查通过仍可能遗漏真实交互、错误态和移动端布局问题。',
        highRisk: false,
        gates: ['browser-experience', 'full'],
        evidence: [
          '页面合同测试',
          '错误边界',
          '真实浏览器',
          '浅色与深色',
          '移动端、长文本和失败态',
        ],
        matchedCount: 12,
        gateResults: [
          {
            gateKey: 'browser-experience',
            label: '页面与真实浏览器',
            status: 'missing',
          },
          { gateKey: 'full', label: '完整门禁', status: 'missing' },
        ],
        status: 'missing',
        missing: ['browser-experience', 'full'],
      },
      {
        key: 'test-data',
        label: '测试数据',
        risk: '一次性数据库清理不完整会留下错误现场。',
        highRisk: true,
        gates: ['test-data-isolation', 'full'],
        evidence: [
          '固定 profile',
          '一次性数据库',
          'run identity 与 TTL',
          '成功和失败清理',
          'cleanup readback',
        ],
        matchedCount: 3,
        gateResults: [
          {
            gateKey: 'test-data-isolation',
            label: '测试数据隔离',
            status: 'missing',
          },
          { gateKey: 'full', label: '完整门禁', status: 'missing' },
        ],
        status: 'missing',
        missing: ['test-data-isolation', 'full'],
      },
    ],
    boundaries: [
      '本地门禁结果不证明目标环境发布',
      '部署 smoke 与回滚证据需要固定目标读回',
      '自动化通过不替代客户 UAT 与签收',
    ],
  }
}

async function installQualityRoutes(page, mode, counters, options = {}) {
  await page.route('**/__dev/api/qa/quality-gates**', async (route) => {
    const url = new URL(route.request().url())
    let payload
    if (url.pathname.endsWith('/governance')) {
      counters.governance += 1
      payload = governance()
    } else if (url.pathname.endsWith('/gaps')) {
      counters.gaps += 1
      payload = createQualityGapFixture()
    } else {
      counters.summary += 1
      payload = createQualityGateStyleSummary(mode, options)
      if (options.summaryDelayMs) {
        await new Promise((resolve) =>
          setTimeout(resolve, options.summaryDelayMs)
        )
      }
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(payload),
    })
  })
}

export function createDevQualityGateScenarios({
  assert,
  assertNoHorizontalOverflow,
  expectHeading,
}) {
  return [
    {
      name: 'dev-quality-gates-desktop-light',
      path: '/__dev/quality-gates?view=server',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await installQualityRoutes(page, 'idle', {
          summary: 0,
          governance: 0,
          gaps: 0,
        })
      },
      verify: async (page) => {
        await expectHeading(page, '质量门禁')
        const link = page.getByRole('link', { name: 'GitLab 流水线', exact: true })
        await link.waitFor()
        assert.equal(await link.count(), 1)
        assert.equal(await link.getAttribute('href'), 'https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines?ref=main')
        assert.equal(await link.getAttribute('target'), '_blank')
        assert.match(await link.getAttribute('rel'), /noopener/u)
        assert.equal(await page.getByRole('tab', { name: '流水线' }).count(), 0)
        assert.equal(await page.getByText('重新读取 CI').count(), 0)
        await page.getByRole('tab', { name: '门禁目录', exact: true, selected: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('view'), 'governance')
        await page.reload()
        const catalog = page.getByRole('region', { name: '门禁目录结果' })
        await catalog.getByRole('columnheader', { name: '失败影响' }).waitFor()
        assert.equal(await catalog.getByRole('columnheader', { name: '当前证据' }).count(), 0)
        assert.equal(await page.locator('.erp-dev-quality-context').count(), 0)
        await assertNoHorizontalOverflow(page, '规则目录与统一跳转入口')
      },
    },
  ]
}
