import { readFile } from 'node:fs/promises'
import { validateDatabaseMigrationSummary } from '../../src/dev-workbench/config/devDatabaseMigration.mjs'
import { DEV_DATABASE_MIGRATION_RECOVERY_GLOBAL } from '../../src/dev-workbench/config/devRuntimeRecovery.mjs'
import { installDataPreparationContractFailureRoute, installDeliverySummaryRoute } from './devVersionCenterScenarios.mjs'
import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { installDrillRecoveryRoutes } from './devDrillRecoveryScenarios.mjs'
import { assertMermaidEdgeLabelContrast } from './mermaidViewerAssertions.mjs'
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { verifyDevStaticGuidance } from './devStaticGuidanceAssertions.mjs'
import { styleRpcResult } from './rpcMockResult.mjs'

const OPERATION_ID = '11111111-1111-4111-8111-111111111111'
const LONG_RELEASE_BATCH = 'review-b-configuration-configuration-configuration-configuration-archive'

function migrationFixture() {
  const target = {
    key: 'shared-dev',
    safeTarget: '登记的隔离浏览器夹具',
    currentVersion: '20260728100514',
    latestVersion: '20260729043852',
    appliedFiles: 104,
    availableFiles: 105,
    pendingFiles: 1,
  }
  const operation = {
    schemaVersion: 'plush.dev-database-migration-operation/v1',
    id: OPERATION_ID,
    idempotencyKey: `database-migration:prepare:${OPERATION_ID}`,
    kind: 'migration',
status: 'ready',
revision: 2,
    createdAt: '2026-07-29T08:00:00.000Z',
updatedAt: '2026-07-29T08:01:00.000Z',
    message: '升级计划与隔离恢复验证已完成',
target,
    source: { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64) },
    plan: { hash: 'c'.repeat(64), preparedAt: '2026-07-29T08:00:30.000Z' },
    backup: {
      id: 'browser-verified-backup',
sizeBytes: 1234,
sha256: 'd'.repeat(64),
restoreVerified: true,
      migrationBefore: target.currentVersion,
migrationAfter: target.latestVersion,
      verifiedAt: '2026-07-29T08:00:50.000Z',
    },
    readback: null,
confirmationPrompt: `升级共享开发库:${target.latestVersion}:${OPERATION_ID}`,
    issues: [],
events: [{ at: '2026-07-29T08:01:00.000Z', status: 'ready', message: '准备完成，等待确认' }],
  }
  const summary = {
    kind: 'plush.dev-database-migration-summary',
status: 'success',
target,
    readOnly: false,
runtime: { available: true, health: { status: 'passed', httpCode: 200 }, ready: { status: 'passed', httpCode: 200 } },
    tools: {
      kind: 'plush.dev-database-migration-tools',
status: 'ready',
      checks: [
        { key: 'container_runtime', label: '容器运行环境', status: 'passed', message: '已就绪' },
        { key: 'atlas', label: 'Atlas', status: 'passed', message: '已就绪' },
        { key: 'postgresql_client', label: 'PostgreSQL 客户端', status: 'passed', message: '已就绪' },
        { key: 'supporting_commands', label: '基础命令', status: 'passed', message: '已就绪' },
      ],
    },
    operations: [],
issues: [],
    boundary: { targetKey: 'shared-dev', arbitraryTargetAccepted: false, arbitraryCommandAccepted: false, automaticApply: false, automaticRetry: false, productionSupported: false },
  }
  validateDatabaseMigrationSummary({ ...summary, operations: [operation] })
  return { summary, operation, actions: [], failReads: false }
}

async function installMigrationRoutes(page, fixture) {
  await page.route('**/__dev/api/database-migration/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (pathname.endsWith('/summary')) return fixture.failReads ? json({ message: '状态读取失败' }, 503) : json(fixture.summary)
    if (pathname.endsWith('/session')) return json({ kind: 'plush.dev-database-migration-session', target: 'shared-dev', csrfToken: 'browser-migration-csrf-token-fixture' })
    if (pathname.endsWith('/actions')) {
      const action = route.request().postDataJSON()
      fixture.actions.push(action)
      if (action.action !== 'prepare') throw new Error('浏览器布局回归不能执行迁移或重启')
      fixture.summary.operations = [fixture.operation]
      fixture.summary.readyPlan = { operationId: fixture.operation.id, status: 'current' }
      return json({ operation: fixture.operation })
    }
    if (pathname.endsWith(`/operations/${OPERATION_ID}`)) return json({ operation: fixture.operation })
    throw new Error(`未登记的迁移夹具路径：${pathname}`)
  })
}

export async function installDatabaseMigrationFixture(page) {
  const fixture = migrationFixture()
  await installMigrationRoutes(page, fixture)
  return fixture
}

export function createDevDeliveryWorkspaceScenarios({ assert, assertNoHorizontalOverflow, expectHeading }) {
  let migration
  let checklistEvidence
  let finishDryRun
  let dryRunRequests = 0
  return [
    {
      name: 'dev-delivery-workspace-views-desktop',
      path: '/__dev/delivery',
      viewport: { width: 1920, height: 818 },
      beforeNavigate: async (page) => {
        await installDrillRecoveryRoutes(page)
        await installDatabaseMigrationFixture(page)
        await page.route('**/__dev/api/customer-config/release-batches*', (route) => route.fulfill({ json: { batches: ['review-a'] } }))
        await page.route('**/__dev/api/customer-config/operations*', (route) => route.fulfill({ json: { operations: [] } }))
      },
      verify: async (page) => {
        const origin = new URL(page.url()).origin
        const views = [
          ['客户配置', '/__dev/customer-config', '对照与证据'],
          ['客户配置', '/__dev/customer-config?view=import', '配置预检与本地验证'],
          ['客户配置', '/__dev/customer-config?view=import&action=release', '发布交接清单'],
          ['交付准备', '/__dev/delivery', '当前候选'],
          ['交付准备', '/__dev/database-migration', '升级范围'],
          ['交付准备', '/__dev/version-center/guide', '章节目录'],
          ['版本与环境', '/__dev/version-center', '当前候选与目标'],
          ['版本与环境', '/__dev/version-center?view=overview', '发布状态摘要', 'table'],
          ['版本与环境', '/__dev/testing?view=server&section=targets', '环境读回'],
          ['版本与环境', '/__dev/version-center?view=pipeline', '发布与部署耗时'],
          ['安全与恢复', '/__dev/drill-recovery', '安全检查'],
          ['安全与恢复', '/__dev/drill-recovery?view=drills', '当前演练建议'],
          ['安全与恢复', '/__dev/drill-recovery?view=backups', '备份保留记录'],
          ['安全与恢复', '/__dev/drill-recovery?view=emergency', '选择故障现象'],
        ]
        const measured = []
        const navigate = (path) => page.goto(new URL(path, origin).href)
        for (const [menu, path, task, role = 'heading'] of views) {
          await page.setViewportSize({ width: 1920, height: 818 })
          await navigate(path)
          const entry = page.getByRole(role, { name: task, exact: true })
          await entry.waitFor()
          const sidebar = page.getByRole('navigation', { name: '开发页面导航' })
          assert.equal(await sidebar.getByRole('link', { name: menu, exact: true }).getAttribute('aria-current'), 'page')
          const layout = await entry.boundingBox()
          assert(layout && layout.y >= 0 && layout.y < 818, `${menu} · ${task} 应在首屏可见`)
          measured.push([task, Math.round(layout.y)])
          await page.setViewportSize({ width: 1024, height: 768 })
          await assertNoHorizontalOverflow(page, `${menu} · ${task} 1024px`)
        }
        assert.equal(measured.length, 14)
        console.info(`[style:l1] delivery primary view y=${JSON.stringify(measured)}`)

        await page.setViewportSize({ width: 1440, height: 900 })
        await navigate('/__dev/customer-config?view=import')
        const preflight = page.getByRole('region', { name: '配置预检与本地验证', exact: true })
        const impact = page.getByRole('region', { name: '候选配置影响图', exact: true })
        await impact.locator('[data-mermaid-status="rendered"] .erp-markdown-mermaid__canvas > svg').waitFor()
        const [checks, graph] = await Promise.all([preflight.boundingBox(), impact.boundingBox()])
        assert(checks && graph && checks.y + checks.height <= graph.y && Math.abs(checks.width - graph.width) <= 1)
        await impact.getByRole('button', { name: '岗位与责任池', exact: true }).click()
        await impact.getByRole('button', { name: '查配置关系与岗位矩阵', exact: true }).waitFor()
        await impact.getByRole('button', { name: '新建流程实例', exact: true }).click()
        await impact.getByRole('status').getByText(/新实例按生效配置使用登记变体/u).waitFor()
        await impact.getByRole('button', { name: '冻结在途实例', exact: true }).click()
        await impact.getByRole('status').getByText(/冻结的流程版本和任务上下文.*追溯审计/u).waitFor()
        await impact.getByRole('link', { name: '查冻结流程与责任', exact: true }).waitFor()

        await navigate('/__dev/customer-config?customer=yoyoosun&view=import&action=release')
        await page.getByRole('button', { name: '回查配置与差异', exact: true }).click()
        await page.getByRole('region', { name: '对照与证据', exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('customer'), 'yoyoosun')

        await navigate('/__dev/database-migration')
        const migrationViews = page.getByRole('tablist', { name: '数据库迁移视图' })
        await migrationViews.getByRole('tab', { name: '运行检查', exact: true }).click()
        await page.locator('#dev-migration-panel-runtime').waitFor()
        await migrationViews.getByRole('tab', { name: '操作记录', exact: true }).click()
        await page.locator('#dev-migration-panel-history').waitFor()
        await migrationViews.getByRole('tab', { name: '数据库升级', exact: true }).click()
        await page.getByText('查看事务边界与恢复图', { exact: true }).click()
        await page.getByRole('region', { name: '数据库完整升级流程图画布', exact: true }).locator('svg.flowchart').waitFor()

        await navigate('/__dev/version-center/guide')
        const guide = page.getByRole('navigation', { name: '发布指引章节目录', exact: true })
        await guide.locator('a[href="#dev-version-guide-ci"]').click()
        await page.waitForURL((url) => url.hash.startsWith('#dev-version-guide-ci'))
        await page.getByRole('heading', { name: '手动操作顺序', exact: true }).waitFor()
        const manualLinks = page.getByRole('navigation', { name: '发布顺序相关入口', exact: true })
        assert.deepEqual(await manualLinks.getByRole('link').allTextContents(), ['版本与部署', '发布核验', '数据迁移', '环境核验', '安全与恢复'])
        assert.match(await manualLinks.getByRole('link', { name: '环境核验', exact: true }).getAttribute('href'), /^\/__dev\/testing\?view=server&section=targets$/u)

        await navigate('/__dev/version-center?view=pipeline')
        const records = page.getByRole('tablist', { name: '耗时与记录内容', exact: true })
        await records.getByRole('tab', { name: '操作记录', exact: true }).click()
        await page.getByRole('search', { name: '筛选发布与部署记录', exact: true }).waitFor()
        await records.getByRole('tab', { name: '发布与部署耗时', exact: true }).click()
        await page.getByRole('heading', { name: '发布与部署耗时', exact: true }).waitFor()

        await navigate('/__dev/testing?view=server&section=targets')
        const results = page.getByRole('table', { name: '目标服务器验证结果', exact: true })
        const topology = page.getByRole('region', { name: '部署拓扑', exact: true })
        const [resultBox, topologyBox] = await Promise.all([results.boundingBox(), topology.boundingBox()])
        assert(resultBox && topologyBox && resultBox.y + resultBox.height <= topologyBox.y, '环境读回先于拓扑')
        await navigate('/__dev/version-center')
        await topology.getByRole('button', { name: '手机岗位端', exact: true }).waitFor()
        const versionUrl = page.url()
        await topology.getByRole('button', { name: '手机岗位端', exact: true }).click()
        await topology.getByRole('link', { name: '核对所选环境', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('target') === 'demo-133' && url.searchParams.get('section') === 'targets')
        await page.getByRole('button', { name: '返回 版本与环境', exact: true }).click()
        await page.waitForURL(versionUrl)
        await topology.locator('.erp-workbench-facts').getByText('手机岗位端', { exact: true }).waitFor()
      },
    },
    {
      name: 'dev-recovery-menu-navigation-desktop',
      path: '/__dev/database-migration',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await page.addInitScript((key) => { window[key] = true }, DEV_DATABASE_MIGRATION_RECOVERY_GLOBAL)
        await installMigrationRoutes(page, migrationFixture())
      },
      verify: async (page) => {
        assert.equal(await page.evaluate((key) => window[key], DEV_DATABASE_MIGRATION_RECOVERY_GLOBAL), true)
        await page.getByText('当前处于数据库迁移恢复模式', { exact: true }).waitFor()
        const nav = page.getByRole('navigation', { name: '开发页面导航' })
        for (const [label, pathname] of [
          ['项目文档', '/__dev/docs'],
          ['产品能力', '/__dev/product-core'],
          ['交互设计', '/__dev/ui-design'],
          ['数据库迁移', '/__dev/database-migration'],
        ]) {
          await nav.getByRole('link', { name: label, exact: true }).click()
          await expectHeading(page, label)
          assert.equal(new URL(page.url()).pathname, pathname)
          await assertNoHorizontalOverflow(page, `recovery-${label}`)
          await nav.getByRole('link', { name: label, exact: true }).click()
          assert.equal(new URL(page.url()).pathname, pathname)
          assert.equal(await nav.getAttribute('aria-busy'), null)
        }
        await page.goBack()
        await expectHeading(page, '交互设计')
        await page.goForward()
        await expectHeading(page, '数据库迁移')

        const deepLink = new URL('/__dev/docs?path=README.md#navigation', page.url()).href
        await page.goto(deepLink)
        await expectHeading(page, '项目文档')
        assert.equal(page.url(), deepLink)
        await page.reload()
        await expectHeading(page, '项目文档')
        assert.equal(page.url(), deepLink)
      },
    },
    {
      name: 'dev-delivery-task-navigation-desktop',
      path: '/__dev/delivery',
      viewport: { width: 1280, height: 720 },
      expectedConsoleErrorPatterns: [
        /console error.*status of 503.*\/__dev\/api\/qa\/quality-gates:0:0$/u,
        /console error.*status of 503.*\/__dev\/api\/delivery\/summary:0:0$/u,
      ],
      beforeNavigate: async (page) => {
        const summary = await installDeliverySummaryRoute(page)
        const demo = summary.targets.find(({ key }) => key === 'demo-133')
        const receipt = summary.operations.find(({ target, status }) => target === demo.key && status === 'passed')
        const migrationVersion = '20261023044447'
        Object.assign(demo.preflight.remote.runtime, { serverSha: receipt.gitSha, webSha: receipt.gitSha, migrationVersion })
        demo.preflight.remote.publicEntry.gitSha = receipt.gitSha
        receipt.evidence = {
          status: 'passed',
          contract: 'browser-verification-layout',
          receiptSha256: 'c'.repeat(64),
          finishedAt: receipt.updatedAt,
          checks: {},
          migration: { required: migrationVersion, readback: migrationVersion, readbackStatus: 'passed', applyStarted: false },
        }
        checklistEvidence = { initialCi: Promise.withResolvers(), refresh: null, fail: false, serverStatus: 'passed' }
        await page.route('**/__dev/api/delivery/summary', async (route) => {
          await checklistEvidence.refresh?.promise
          if (checklistEvidence.fail) return route.fulfill({ status: 503, json: {} })
          return route.fallback()
        })
        await page.route('**/__dev/api/qa/quality-gates', async (route) => {
          await checklistEvidence.initialCi.promise
          await checklistEvidence.refresh?.promise
          if (checklistEvidence.fail) return route.fulfill({ status: 503, json: {} })
          return route.fulfill({ json: createQualityGateStyleSummary('passed', { serverStatus: checklistEvidence.serverStatus }) })
        })
        await installDatabaseMigrationFixture(page)
        await installDataPreparationContractFailureRoute(page)
      },
      verify: async (page) => {
        await expectHeading(page, '交付准备')
        const checklist = page.getByRole('table', { name: '交付准备清单', exact: true })
        const checklistRegion = page.getByRole('region', { name: '交付准备清单', exact: true })
        const checklistRow = (name) => checklist.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
        const settled = () => checklistRegion.and(page.locator('[aria-busy="false"]')).waitFor()
        const gate = checklistRow('质量门禁')
        const candidate = checklistRow('固定版本与制品')
        const gateFallback = gate.getByRole('link', { name: '服务器 CI', exact: true })
        const gatePipeline = gate.getByRole('link', { name: 'GitLab 流水线 #41', exact: true })
        try {
          await gate.getByText('读取中', { exact: true }).waitFor()
          await gate.getByText('尚未取得证据', { exact: true }).waitFor()
          assert.equal(await gateFallback.getAttribute('href'), '/__dev/quality-gates?view=server')
          await candidate.getByText('已核验', { exact: true }).waitFor()
        } finally {
          checklistEvidence.initialCi.resolve()
        }
        await settled()
        const checklistUrl = page.url()
        await gate.getByText('待证明', { exact: true }).waitFor()
        await gate.getByText(/该流水线通过，当前交付范围待证明/u).waitFor()
        const ci = createQualityGateStyleSummary('passed').serverEvidence
        assert.equal(await gate.locator('code').getAttribute('title'), ci.gitSha)
        assert.equal(await gatePipeline.getAttribute('href'), ci.pipeline.url)
        assert.equal(await gatePipeline.getAttribute('target'), '_blank')
        assert.match(await gatePipeline.getAttribute('rel'), /noopener/u)
        await checklistRow('数据结构与迁移').getByRole('link', { name: '结构 20261023044447', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('target') === 'demo-133' && url.searchParams.get('testingDetail') === 'verification-receipt-demo-133')
        await page.getByRole('dialog', { name: 'demo 环境 · 执行回执', exact: true }).getByText(/实际读回：20261023044447/u).waitFor()
        await page.goBack()
        await page.waitForURL(checklistUrl)
        await settled()

        const refresh = checklistRegion.getByRole('button', { name: '重新核对证据', exact: true })
        const warning = checklistRegion.getByText('有证据尚未读取', { exact: true })
        checklistEvidence.fail = true
        checklistEvidence.refresh = Promise.withResolvers()
        try {
          await refresh.click()
          await gate.getByText('上次读取 · 核对中', { exact: true }).waitFor()
          await candidate.getByText('上次读取 · 核对中', { exact: true }).waitFor()
        } finally {
          checklistEvidence.refresh.resolve()
        }
        await settled()
        await gate.getByText('上次读取 · 读取失败', { exact: true }).waitFor()
        await candidate.getByText('上次读取 · 读取失败', { exact: true }).waitFor()
        assert.equal(await gatePipeline.getAttribute('href'), ci.pipeline.url)
        await warning.waitFor()
        checklistEvidence.fail = false
        checklistEvidence.serverStatus = 'missing'
        await refresh.click()
        await warning.waitFor({ state: 'detached' })
        await gatePipeline.waitFor({ state: 'detached' })
        await gateFallback.waitFor()
        await candidate.getByText('已核验', { exact: true }).waitFor()
        checklistEvidence.serverStatus = 'passed'
        assert.deepEqual(await checklist.getByRole('columnheader').allTextContents(), ['核对项', '核验要求', '证据状态', '现有证据', '查看入口'])
        assert.deepEqual(await checklist.getByRole('rowheader').allTextContents(), [
          '客户配置', '本地校验', '质量门禁', '固定版本与制品', '数据结构与迁移', '目标环境', '备份与恢复', '发布回执',
        ])
        const candidateCells = candidate.getByRole('cell')
        assert.match(await candidateCells.nth(0).innerText(), /同一提交的固定版本/u)
        assert.equal(await candidateCells.nth(1).innerText(), '已核验')
        assert.match(await candidateCells.nth(2).innerText(), /^2026\.08\.08-14 · 七项制品/u)
        assert.equal(await candidateCells.nth(3).getByRole('link').getAttribute('href'), '/__dev/version-center?customer=yoyoosun')
        for (const [label, href] of [
          ['配置与差异', '/__dev/customer-config?customer=yoyoosun'],
          ['校验与影响', '/__dev/customer-config?view=import&customer=yoyoosun'],
          ['环境核验', '/__dev/testing?view=server&section=targets'],
          ['恢复演练', '/__dev/drill-recovery?view=drills&customer=yoyoosun'],
          ['操作记录', '/__dev/version-center?view=history&customer=yoyoosun'],
        ]) {
          assert.equal(await checklist.getByRole('link', { name: label, exact: true }).getAttribute('href'), href)
        }
        const guide = page.getByRole('region', { name: '发布上线的顺序' })
        assert.equal(await guide.isVisible(), false, '准备清单默认直接可读，发布顺序按需展开')
        const candidateOverview = page.getByRole('region', { name: '当前候选', exact: true })
        const requirements = candidateOverview.getByRole('link', { name: '正式证据要求', exact: true })
        const evidenceUrl = new URL(await requirements.getAttribute('href'), checklistUrl)
        assert.equal(evidenceUrl.searchParams.get('path'), 'docs/engineering/部署约定.md')
        assert.equal(decodeURIComponent(evidenceUrl.hash), '#固定版本交付路径--delivery-flow')
        await candidateOverview.getByRole('link', { name: '查看发布顺序', exact: true }).click()
        await page.waitForURL((url) => url.hash === '#delivery-release-sequence')
        await guide.waitFor()
        assert.equal(await guide.getByRole('listitem').count(), 3)
        const releaseCheck = page.getByRole('link', { name: '查看发布核验', exact: true })
        assert.match(await releaseCheck.getAttribute('href'), /^\/__dev\/version-center\?.*\bview=overview/u)
        await page.getByText('发布顺序', { exact: true }).click()
        await page.goBack()
        await page.waitForURL(checklistUrl)
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, 'dev-delivery-narrow-desktop')
        await page.setViewportSize({ width: 1280, height: 720 })
        await checklist.getByRole('link', { name: '本地运行检查', exact: true }).click()
        await expectHeading(page, '数据库迁移')
        assert.equal(new URL(page.url()).searchParams.get('view'), 'runtime')
        await page.goBack()
        await page.waitForURL(checklistUrl)
        await checklist.waitFor()

        const environmentUrl = new URL(checklistUrl)
        environmentUrl.searchParams.set('view', 'environments')
        await page.goto(environmentUrl.href)
        await expectHeading(page, '版本与环境')
        await page.locator('.erp-dev-environment-evidence').waitFor({ state: 'visible' })
        assert.equal(await checklist.isVisible(), false)
        const environmentTable = page.getByRole('table', { name: '环境证据对照表' })
        const environments = environmentTable.locator('tr[data-environment]')
        assert.equal(await environments.count(), 4)
        assert.equal(await environmentTable.getByRole('columnheader').count(), 6, '四类证据继续并排比较')
        const detailButton = environmentTable.getByRole('button', { name: '查看本地开发证据', exact: true })
        const detail = page.getByRole('region', { name: '本地开发证据详情', exact: true })
        assert.equal(await detail.isVisible(), false)
        assert.equal(await detailButton.getAttribute('aria-expanded'), 'false')
        const rowHeight = await environments.first().evaluate((element) => element.getBoundingClientRect().height)
        assert(rowHeight <= 120, '默认环境行不应被重复说明撑成长卡片')
        await detailButton.click()
        await detail.waitFor({ state: 'visible' })
        await detail.getByText('Release / SHA', { exact: true }).waitFor()
        await detail.getByText('人工验收', { exact: true }).waitFor()
        await page.reload()
        await detail.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('evidenceTarget'), 'local-development')
        await page.getByRole('button', { name: '收起本地开发证据', exact: true }).click()
        await detail.waitFor({ state: 'hidden' })
        assert.equal(new URL(page.url()).searchParams.has('evidenceTarget'), false)
        assert.equal(await detailButton.getAttribute('aria-expanded'), 'false')
        await assertNoHorizontalOverflow(page, 'dev-delivery-environment-evidence')
        await page.goto(checklistUrl)
        await checklistRegion.and(page.locator('[aria-busy="false"]')).waitFor()
      },
    },
    {
      name: 'dev-customer-config-json-desktop',
      path: '/__dev/customer-config?customer=yoyoosun',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await page.route('**/__dev/api/customer-config/release-batches*', (route) => route.fulfill({ json: { batches: [] } }))
        await page.route('**/__dev/api/customer-config/operations*', (route) => route.fulfill({ json: { operations: [] } }))
      },
      verify: async (page) => {
        await expectHeading(page, '客户配置')
        const trigger = page.getByRole('button', { name: '查看配置声明', exact: true })
        const panel = page.getByRole('region', { name: '配置声明', exact: true })
        const tableTab = panel.getByRole('tab', { name: '表格视图', exact: true })
        const jsonTab = panel.getByRole('tab', { name: 'JSONC', exact: true })
        const table = panel.getByRole('table', { name: '客户包声明', exact: true })
        const search = panel.getByRole('textbox', { name: '搜索配置声明', exact: true })
        const sourceFilter = panel.getByRole('combobox', { name: '配置来源', exact: true })
        const locate = table.getByRole('button', { name: /^定位 JSONC：/u })
        const preview = panel.getByLabel('JSON 内容预览', { exact: true })
        const locatedLine = preview.locator('.erp-dev-customer-json-location')
        const jsonFromPreview = () => preview.locator('code').evaluate((code) => {
          const original = code.cloneNode(true)
          original.querySelectorAll('.erp-dev-customer-json-comment').forEach((comment) => comment.remove())
          return original.textContent
        })
        const meanings = panel.getByRole('switch', { name: '显示字段含义', exact: true })
        const downloadButton = panel.getByRole('button', { name: '下载 JSON', exact: true })
        const downloadJson = async (filename, originalJson) => {
          const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: 15000 }),
            downloadButton.click(),
          ])
          assert.equal(download.suggestedFilename(), filename)
          const json = await readFile(await download.path(), 'utf8')
          assert.equal(json, originalJson)
          return JSON.parse(json)
        }

        const filter = page.getByRole('checkbox', { name: '只看客户单独设置', exact: true })
        await filter.click()
        await page.waitForURL((url) => url.searchParams.get('fieldScope') === 'all')
        await page.getByRole('checkbox', { name: '只看客户单独设置', exact: true, checked: false }).waitFor()
        await trigger.click()
        await table.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('detail'), 'export')
        assert.equal(await tableTab.getAttribute('aria-selected'), 'true')
        assert.equal(await locate.count(), 20)
        await panel.getByRole('button', { name: '下一页', exact: true }).click()
        await search.fill('buyerCompany')
        await search.press('Enter')
        await table.getByText('"永绅"', { exact: true }).first().waitFor()
        assert.equal(await locate.count(), 2)
        const processingBuyer = table.getByRole('row').filter({ hasText: 'templateKey = processing-contract' })
        await processingBuyer.getByRole('button', { name: /^定位 JSONC：/u }).click()
        assert.equal(await jsonTab.getAttribute('aria-selected'), 'true')
        await preview.locator('.erp-dev-customer-json-location:focus').waitFor()
        assert.match(await locatedLine.textContent(), /"buyerCompany": "永绅",? {2}\/\/ 加工合同/u)
        assert(await locatedLine.evaluate((line) => {
          const rect = line.getBoundingClientRect()
          return rect.top >= 0 && rect.bottom <= window.innerHeight
        }), '定位后对应的 JSONC 行进入视口')
        await tableTab.click()
        assert.equal(await search.inputValue(), 'buyerCompany')
        await processingBuyer.locator('button:focus').waitFor()
        await chooseSelectOption(sourceFilter, { label: 'menuConfig.mjs' })
        await panel.getByText('没有匹配的配置字段', { exact: true }).waitFor()
        await panel.getByRole('button', { name: '清除筛选', exact: true }).click()
        await page.waitForFunction(() => document.querySelector('input[aria-label="搜索配置声明"]')?.value === '')
        await table.waitFor()
        assert.equal(await locate.count(), 20)

        await jsonTab.click()
        await preview.waitFor()
        assert.equal(await panel.getByRole('radio').count(), 0)
        assert.equal(await meanings.getAttribute('aria-checked'), 'true')
        const yoyoAnnotated = await preview.textContent()
        assert.match(yoyoAnnotated, /^\{\n {2}"[^"]+\/customerPackage\.mjs": \{\n {4}"customerKey": "yoyoosun", {2}\/\/ 客户标识/u)
        assert.match(yoyoAnnotated, /"buyerCompany": "永绅",? {2}\/\/ 采购合同/u)
        assert.match(yoyoAnnotated, /"buyerCompany": "永绅",? {2}\/\/ 加工合同/u)
        assert.match(yoyoAnnotated, /"brandMark": "永",? {2}\/\/ 品牌简称/u)
        const customerKeyComment = preview.locator('.erp-dev-customer-json-comment').filter({ hasText: /\/\/ 客户标识。/u })
        const rightOfSource = await customerKeyComment.evaluate((comment) => {
          const source = comment.previousSibling
          const range = document.createRange()
          range.setStart(source, source.textContent.lastIndexOf('\n') + 1)
          range.setEnd(source, source.textContent.length)
          const codeRect = range.getBoundingClientRect()
          const commentRect = comment.getBoundingClientRect()
          return Math.abs(codeRect.top - commentRect.top) <= 1 && commentRect.left >= codeRect.right - 1
        })
        assert(rightOfSource, '桌面上字段值和注释同行，注释在右侧')
        const yoyoSourceText = await jsonFromPreview()
        await meanings.press('Space')
        assert.equal(await meanings.getAttribute('aria-checked'), 'false')
        const yoyoJson = await preview.textContent()
        assert.equal(yoyoJson, yoyoSourceText)
        await meanings.press('Space')
        const yoyoSource = await downloadJson('yoyoosun-配置声明.json', yoyoJson)
        assert.equal(Object.hasOwn(yoyoSource['config/customers/yoyoosun/customerPackage.mjs'], 'moduleStates'), false)
        assert.equal(yoyoSource['config/customers/yoyoosun/menuConfig.mjs'].brand.brandMark, '永')
        await meanings.press('Space')
        assert.equal(await preview.textContent(), yoyoJson)

        await panel.getByRole('button', { name: '返回配置核对', exact: true }).click()
        await trigger.waitFor()
        assert.equal(await trigger.evaluate((button) => button === document.activeElement), true)
        assert.equal(await filter.isChecked(), false)
        await trigger.click()
        const customer = page.getByRole('combobox', { name: '客户包选择' })
        await chooseSelectOption(customer, { label: '标准样例毛绒制造有限公司（工程参考）' })
        await panel.getByText('reference-customer-配置声明.json', { exact: true }).waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(await tableTab.getAttribute('aria-selected'), 'true')
        assert.equal(await sourceFilter.count(), 0)
        await search.fill('supplier_type false')
        await search.press('Enter')
        await table.getByText('false', { exact: true }).waitFor()
        assert.equal(await locate.count(), 1)
        await assertNoHorizontalOverflow(page, '配置声明表格 390px')
        await locate.click()
        assert.match(await locatedLine.textContent(), /"visible": false/u)
        assert.equal(await meanings.getAttribute('aria-checked'), 'true')
        const referenceAnnotated = await preview.textContent()
        assert.match(referenceAnnotated, /"fieldKey": "supplier_type",\n +"visible": false,? {2}\/\/ [^\n]*供应商分类。隐藏/u)
        assert.doesNotMatch(referenceAnnotated, /"brandMark"/u)
        const referenceSourceText = await jsonFromPreview()
        await meanings.click()
        const referenceJson = await preview.textContent()
        assert.equal(referenceJson, referenceSourceText)
        await meanings.click()
        assert.equal(await preview.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), true)
        const referenceSource = await downloadJson('reference-customer-配置声明.json', referenceJson)
        const referencePath = 'config/customers/reference-customer/customerPackage.mjs'
        assert.deepEqual(Object.keys(referenceSource), [referencePath])
        assert.equal(referenceSource[referencePath].fieldPolicyOverrides[0].visible, false)
        await assertNoHorizontalOverflow(page, '配置声明 JSON 390px')
      },
    },
    {
      name: 'dev-customer-chain-review',
      path: '/__dev/customer-config?view=preflight&section=flow&reviewChain=purchase_quality_disposition',
      viewport: { width: 1280, height: 720 },
      auth: 'admin',
      mockAdminRpc: true,
      beforeNavigate: async (page) => {
        await page.route('**/rpc/customer_config', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (!['get_effective_session', 'explain_process_definition'].includes(method)) {
            throw new Error(`链路核对只允许正式读回：${method}`)
          }
          assert.equal(params.customer_key, 'yoyoosun')
          const configRevision = 'workbench-isolated-config-revision'
          const configHash = 'a'.repeat(64)
          const data = method === 'get_effective_session' ? { session: {
            customer: { key: params.customer_key }, source: 'active_customer_config_revision',
            configRevision, configHash, configTarget: 'isolated',
          } } : { process_definition: {
            customer_key: params.customer_key, process_key: params.process_key, config_revision: configRevision, config_hash: configHash,
            variant_key: 'exception_decision_approval', process_version: 'v1', business_ref_type: 'production_exception_decision',
            can_start_runtime: true, can_execute_runtime_commands: true,
          } }
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        })
      },
      verify: async (page) => {
        const review = page.getByRole('region', { name: '链路配置与核对', exact: true })
        const chain = review.getByRole('combobox', { name: '核对的业务链路', exact: true })
        const branch = review.getByRole('combobox', { name: '分支预演', exact: true })
        const check = review.getByRole('button', { name: '核对当前环境生效配置', exact: true })
        const evidence = review.getByRole('link', { name: '查看本动作的校验依据', exact: true })
        await page.getByRole('button', { name: '生成客户包流程候选', exact: true }).waitFor()
        await review.getByText(/^固定领域规则/u).waitFor()
        assert.equal(await review.getByText('候选校验', { exact: true }).count(), 0)
        await review.getByText('过账退供应商处置，不扣减库存', { exact: true }).waitFor()
        await chooseSelectOption(branch, { label: '仓库确认补换实点并生成新待收' })
        await review.getByText('补换实点确认后建立逐行 IQC', { exact: true }).waitFor()
        const selectedStep = new URL(page.url()).searchParams.get('reviewStep')
        await evidence.click()
        const rules = page.getByRole('dialog', { name: '规则与验证', exact: true })
        await rules.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('step'), selectedStep)
        await rules.getByRole('button', { name: '返回 流程配置与核对', exact: true }).click()
        await evidence.waitFor()
        await page.waitForFunction(() => document.activeElement?.textContent === '查看本动作的校验依据')
        assert.equal(new URL(page.url()).searchParams.get('reviewStep'), selectedStep)
        await check.click()
        await review.getByText('workbench-isolated-config-revision', { exact: true }).waitFor()
        assert.equal(await review.getByText('同版本流程', { exact: true }).count(), 0)

        await chooseSelectOption(chain, { label: '生产异常决策与执行' })
        await review.getByText('拒绝或取消后结束，不进入执行', { exact: true }).waitFor()
        assert.equal(await review.getByText('workbench-isolated-config-revision', { exact: true }).count(), 0)
        await chooseSelectOption(branch, { label: '报废已执行，原批终止' })
        await review.getByText(/生产在制批次为“已取消”/u).waitFor()
        await review.getByRole('button', { name: '核对本链候选', exact: true }).click()
        const candidate = page.getByRole('dialog', { name: '生成客户包流程候选', exact: true })
        await candidate.getByRole('button', { name: '校验候选', exact: true }).click()
        await candidate.getByText('流程候选已通过登记合同校验', { exact: true }).waitFor({ timeout: 30000 })
        await candidate.getByRole('button', { name: 'Close', exact: true }).press('Escape')
        await candidate.waitFor({ state: 'hidden' })
        await review.getByText(/已通过登记合同校验/u).waitFor()
        await check.click()
        await review.getByText('已生效走法与所选流程相同', { exact: true }).waitFor()

        await chooseSelectOption(chain, { label: '采购入库的退货、调整与冲正' })
        await review.getByText(/^固定领域规则/u).waitFor()
        assert.equal(await review.getByText('候选校验', { exact: true }).count(), 0)
        await chooseSelectOption(branch, { label: '采购入库调整 · 正式冲正恢复原影响' })
        await review.getByText(/原事实引用 · 已过账采购入库/u).waitFor()
        await review.getByText(/采购入库调整为“已过账”/u).waitFor()
        assert.equal(await review.getByRole('button', { name: '核对本链候选', exact: true }).count(), 0)
        await check.click()
        await review.getByText('workbench-isolated-config-revision', { exact: true }).waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        await assertNoHorizontalOverflow(page, '链路配置与核对 390px')
      },
    },
    {
      name: 'dev-customer-config-workspace-desktop',
      path: '/__dev/customer-config',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [/Failed to load resource:.*503/u],
      beforeNavigate: async (page) => {
        finishDryRun = null
        dryRunRequests = 0
        await page.route('**/__dev/api/customer-config/**', async (route) => {
          const { pathname } = new URL(route.request().url())
          const request = route.request().postDataJSON()
          const batch = request?.releaseBatch
          const missing = batch === LONG_RELEASE_BATCH
            ? Array.from({ length: 10 }, (_, index) => `缺少发布证据 ${index + 1}`)
            : []
          const body = pathname.endsWith('/session')
            ? { kind: 'plush.dev-customer-config-session', csrfToken: 'browser-config-csrf-token-fixture-32' }
            : pathname.endsWith('/release-batches') ? { batches: ['review-a', LONG_RELEASE_BATCH] }
              : pathname.endsWith('/release-readiness')
                ? {
                    status: missing.length > 0 ? 'blocked' : 'ready',
                    customerKey: request.customerKey,
                    deploymentTarget: request.deploymentTarget,
                    releaseBatch: batch,
                    manifestPath: 'output/customer-config/browser-fixture/config-manifest.json',
                    evidenceDir: 'output/customer-config/browser-fixture',
                    missing,
                    generatedAt: '2026-10-17T02:00:00Z',
                    summary: {},
                  }
                : { operations: [{ action: 'release-readiness', status: 'passed', result: { releaseBatch: 'review-a', deploymentTarget: 'demo-133', generatedAt: '2026-10-16T02:00:00Z' } }] }
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
        })
        await page.route('**/__dev/api/customer-import/dry-run', async (route) => {
          dryRunRequests += 1
          const heldRequest = new Promise((resolve) => { finishDryRun = resolve })
          await heldRequest
          await route.fulfill({
            status: dryRunRequests === 1 ? 503 : 200,
            contentType: 'application/json',
            body: JSON.stringify(dryRunRequests === 1 ? { message: '试跑失败' } : {
              generatedAt: '2026-10-22T02:00:00Z',
              outputPath: 'output/customer-import/browser-fixture',
              reportPath: 'output/customer-import/browser-fixture/report.json',
              summary: { totalSources: 3, blockerCount: 1, candidateCountsByAction: { create: 2 }, unresolvedCountsBySeverity: { block: 1 }, canExecuteRealImport: false },
            }),
          })
        })
      },
      verify: async (page) => {
        await expectHeading(page, '客户配置')
        const nav = page.getByRole('tablist', { name: '客户配置视图', exact: true })
        const sections = page.getByRole('tablist', { name: '配置核对内容', exact: true })
        const validationTab = nav.getByRole('tab', { name: '校验与影响', exact: true })
        const validationPanel = page.getByRole('tabpanel', { name: '校验与影响', exact: true })
        const closeDialog = async (dialog) => {
          await dialog.getByRole('button', { name: 'Close', exact: true }).press('Escape')
          await dialog.waitFor({ state: 'hidden' })
          await page.locator('.erp-dev-customer-dialog .ant-modal-wrap:visible').waitFor({ state: 'hidden' })
        }
        const customerSelector = page.getByRole('combobox', { name: '客户包选择' })
        assert.deepEqual(await nav.getByRole('tab').allTextContents(), ['配置与差异', '校验与影响', '发布交接'])
        assert.deepEqual(await sections.getByRole('tab').allTextContents(), ['配置字段', '流程与策略', '扩展登记'])
        assert.equal(await page.getByRole('region', { name: '样本试跑', exact: true }).count(), 0)
        const fields = page.getByRole('table', { name: '配置字段及影响', exact: true })
        await fields.waitFor()
        assert.equal(await page.locator('.erp-dev-customer-workspace details').count(), 0)
        await fields.getByRole('columnheader', { name: '系统默认值', exact: true }).waitFor()
        const previewValueColumn = fields.getByRole('columnheader', { name: '客户包预览值', exact: true })
        const overrides = page.getByRole('checkbox', { name: '只看客户单独设置', exact: true })
        const filterHelp = page.getByRole('button', { name: '查看客户单独设置说明', exact: true })
        const fieldHelp = page.getByRole('button', { name: '查看字段取值说明', exact: true })
        const fieldHelpInHeader = previewValueColumn.getByRole('button', { name: '查看字段取值说明', exact: true })
        await fieldHelpInHeader.waitFor()
        const labelBox = await previewValueColumn.getByText('客户包预览值', { exact: true }).boundingBox()
        const headerHelpBox = await fieldHelpInHeader.boundingBox()
        assert(labelBox && headerHelpBox && headerHelpBox.x >= labelBox.x + labelBox.width, '说明在预览值列名右边')
        assert.equal(await fieldHelp.count(), 1)
        const helpPopup = page.locator('.erp-supplemental-help-popover:visible')
        const valuePopup = helpPopup.filter({ hasText: /服务器实际生效的值需到目标环境核对/u })
        const filterPopup = helpPopup.filter({ hasText: /值和系统默认一样也会显示/u })
        const locationPopup = helpPopup.filter({ hasText: /怎么在配置文件里找到这项设置/u })
        const locationHelpName = '查看配置文件位置说明'
        const locationCellSelector = 'td[data-customer-value-label="配置文件位置"]'
        assert.deepEqual(await fields.getByRole('columnheader').allTextContents(), [
          '配置字段', '配置文件位置', '系统默认值', '客户包预览值', '用途与影响',
        ])
        const locationHelpInHeader = fields.getByRole('columnheader', { name: '配置文件位置', exact: true })
          .getByRole('button', { name: locationHelpName, exact: true })
        await locationHelpInHeader.press('Enter')
        await locationPopup.getByText('moduleStates[].state', { exact: true }).waitFor()
        await locationPopup.getByText('moduleKey = production_orders', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await locationPopup.waitFor({ state: 'hidden' })
        const checkboxBox = await page.locator('label').filter({ has: overrides }).boundingBox()
        const filterHelpBox = await filterHelp.boundingBox()
        assert(checkboxBox && filterHelpBox && filterHelpBox.x >= checkboxBox.x + checkboxBox.width &&
          filterHelpBox.x - checkboxBox.x - checkboxBox.width <= 8, '筛选说明紧邻复选框')
        await fieldHelp.hover()
        await valuePopup.getByText(/客户没单独设置时，沿用系统默认值/u).waitFor()
        await filterHelp.click()
        await filterPopup.waitFor()
        assert.equal(await fieldHelp.getAttribute('aria-expanded'), 'false')
        await page.keyboard.press('Escape')
        await filterPopup.waitFor({ state: 'hidden' })
        await valuePopup.waitFor({ state: 'hidden' })
        assert.equal(await overrides.isChecked(), true)
        await overrides.click()
        await page.waitForURL((url) => url.searchParams.get('fieldScope') === 'all')
        await page.getByRole('checkbox', { name: '只看客户单独设置', exact: true, checked: false }).waitFor()
        const productionRow = fields.getByRole('row').filter({ hasText: 'production_orders' })
        const productionLocation = productionRow.locator(locationCellSelector)
        assert.deepEqual(await productionLocation.locator('code').allTextContents(), ['moduleStates[].state', 'moduleKey', 'production_orders'])
        assert.match((await productionLocation.innerText()).replace(/\s+/gu, ' '), /记录条件 moduleKey 为 production_orders/u)
        await verifySlidingMotion(page, assert, '[aria-label="配置核对内容"]', 1)
        const review = page.getByRole('region', { name: '本包的流程与策略', exact: true })
        const flows = review.getByRole('table', { name: '发布候选流程', exact: true })
        const drafts = review.getByRole('table', { name: '流程策略草案', exact: true })
        assert.equal(await flows.locator('tbody tr').count(), 6)
        assert.equal(await drafts.locator('tbody tr').count(), 3)
        await drafts.getByText('preview_only', { exact: true }).first().waitFor()
        const sales = flows.getByRole('button', { name: '查看销售订单受理（审批 + 工程 + PMC）', exact: true })
        await sales.click()
        const flowDialog = page.getByRole('dialog', { name: '销售订单受理（审批 + 工程 + PMC）', exact: true })
        const reviewGraph = flowDialog.locator('[data-mermaid-status="rendered"] .erp-markdown-mermaid__canvas > svg')
        await reviewGraph.waitFor()
        assert.doesNotMatch(await reviewGraph.textContent(), /engineering_data|order_review/u)
        await flowDialog.getByText('compiled_snapshot.runtimeProcessSelections[0]', { exact: true }).waitFor()
        assert.match(await flowDialog.locator('pre').innerText(), /approval_engineering_pmc/u)
        await closeDialog(flowDialog)
        await page.waitForFunction(() => document.activeElement?.textContent === '查看销售订单受理（审批 + 工程 + PMC）')
        await drafts.getByRole('button', { name: '查看关闭策略', exact: true }).click()
        const policyDialog = page.getByRole('dialog', { name: '关闭策略', exact: true })
        await policyDialog.getByText('仅预览 · 不执行', { exact: true }).waitFor()
        await policyDialog.getByRole('button', { name: '条件：必需节点完成后', exact: true }).waitFor()
        await policyDialog.getByRole('button', { name: '结果：需要业务规则评审', exact: true }).waitFor()
        await policyDialog.getByText('compiled_snapshot.policyCatalog.process_policies[2]', { exact: true }).waitFor()
        await closeDialog(policyDialog)
        await review.getByRole('button', { name: '其他草案与通用审批规则' }).click()
        const approvals = page.getByRole('dialog', { name: '其他流程草案与审批规则', exact: true })
        const policy = approvals.getByRole('region', { name: '销售与采购订单审批', exact: true })
        const graph = policy.locator('[data-mermaid-status="rendered"] .erp-markdown-mermaid__canvas > svg')
        await graph.waitFor()
        assert.match(await graph.textContent(), /人工审批/u)
        assert.match(await graph.textContent(), /按规则免审/u)
        assert.equal(await policy.getByRole('link', { name: /审批责任/u }).getAttribute('href'), '/erp/system/permissions?tab=approvals')
        await closeDialog(approvals)
        await sections.getByRole('tab', { name: '扩展登记', exact: true }).click()
        await page.getByText('暂无扩展登记', { exact: true }).waitFor()
        await page.getByText('extensionPoints: []', { exact: true }).waitFor()
        await page.goBack()
        await sections.getByRole('tab', { name: '流程与策略', selected: true }).waitFor()
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
        assert.equal(await overrides.isChecked(), false, '换页签后保留字段筛选')
        await page.getByRole('button', { name: '校验与来源', exact: true }).click()
        const validation = page.getByRole('dialog', { name: '校验与来源', exact: true })
        await validation.getByRole('table', { name: '配置校验明细' }).waitFor()
        const guide = validation.getByRole('region', { name: '配置字段说明', exact: true })
        const moduleFields = guide.getByRole('table', { name: '模块运行设置', exact: true })
        const fieldTrace = moduleFields.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^运行状态/u }) })
          .getByRole('region', { name: '配置来源与使用位置' })
        await fieldTrace.getByText('module_states[].state', { exact: true }).waitFor()
        await fieldTrace.getByText('config/customers/yoyoosun/customerPackage.mjs', { exact: true }).waitFor()
        await chooseSelectOption(guide.getByRole('combobox', { name: '配置字段分类' }), { label: '列表与导出字段' })
        const reason = guide.getByRole('table', { name: '列表与导出字段', exact: true }).getByRole('row')
          .filter({ has: page.getByRole('rowheader', { name: /^原因/u }) })
        await reason.getByRole('region', { name: '配置来源与使用位置' }).getByText('不进入发布清单', { exact: true }).waitFor()
        await closeDialog(validation)
        await page.getByRole('button', { name: '界面预览', exact: true }).click()
        const preview = page.getByRole('dialog', { name: '界面预览', exact: true })
        const menu = preview.getByRole('table', { name: '菜单分组与页面', exact: true })
        await menu.locator('tbody tr').first().waitFor()
        assert.equal(await menu.locator('tbody tr:visible').count(), 13)
        assert.equal(await menu.locator('li:visible').count(), 27)
        const menuKeys = preview.getByRole('checkbox', { name: '显示菜单代码', exact: true })
        await preview.getByRole('button', { name: '查看菜单代码说明', exact: true }).click()
        await helpPopup.getByText('global-dashboard', { exact: true }).waitFor()
        assert.equal(await menuKeys.isChecked(), false)
        await page.keyboard.press('Escape')
        await helpPopup.waitFor({ state: 'hidden' })
        assert.equal(await preview.isVisible(), true)
        await menuKeys.check()
        await menu.getByText('global-dashboard', { exact: true }).waitFor()
        await menuKeys.uncheck()
        assert.equal(await menu.locator('code').count(), 0)
        for (const [name, count] of [['字段显示候选', 12], ['编号规则候选', 5], ['打印模板清单', 5]]) {
          assert.equal(await preview.getByRole('table', { name, exact: true }).locator('tbody tr:visible').count(), count)
        }
        const printButton = preview.getByRole('button', { name: '加工合同字段依据', exact: true })
        await printButton.click()
        const printDetails = page.getByRole('dialog', { name: '打印模板字段依据', exact: true })
        await printDetails.getByRole('region', { name: '加工合同字段依据', exact: true }).waitFor()
        await printDetails.getByRole('button', { name: '关闭', exact: true }).click()
        await printDetails.waitFor({ state: 'hidden' })
        await closeDialog(preview)

        await verifySlidingMotion(page, assert, '[aria-label="客户配置视图"]', 1)
        await validationPanel.waitFor()
        assert.equal(await sections.count(), 0)
        assert.equal(await validationPanel.getByRole('tab').count(), 0)
        assert.equal(await fields.count(), 0)
        const runButton = validationPanel.getByRole('button', { name: '运行样本试跑', exact: true })
        const requestReached = page.waitForRequest((request) => request.url().endsWith('/customer-import/dry-run'), { timeout: 10000 })
        await runButton.click()
        await requestReached
        await page.getByText('试跑正在生成', { exact: true }).waitFor()
        for (const tab of await nav.getByRole('tab').all()) assert.equal(await tab.isDisabled(), true)
        await page.getByText('配置操作进行中，客户包已锁定；离开页面不会撤销操作。', { exact: true }).waitFor()
        assert.equal(typeof finishDryRun, 'function')
        finishDryRun()
        await page.getByRole('region', { name: '样本试跑', exact: true }).getByText('试跑生成失败', { exact: true }).waitFor()
        assert.equal(await runButton.isDisabled(), false)
        assert.equal(dryRunRequests, 1, '失败后不能自动重复试跑')
        const retryReached = page.waitForRequest((request) => request.url().endsWith('/customer-import/dry-run'))
        await runButton.click()
        await retryReached
        finishDryRun()
        await page.getByText('样本试跑报告已生成', { exact: true }).waitFor()
        const reportButton = validationPanel.getByRole('button', { name: '查看本次报告', exact: true })
        const reportBox = await reportButton.boundingBox()
        const resultBox = await validationPanel.locator('.erp-dev-customer-dry-run-result').boundingBox()
        assert(reportBox && resultBox && reportBox.width < resultBox.width / 2, '报告入口应随内容取宽')
        await reportButton.click()
        const report = page.getByRole('dialog', { name: '本次样本试跑报告', exact: true })
        await report.getByText('阻塞 1 / 延后 0 / 复核 0', { exact: true }).waitFor()
        assert.equal(await report.locator('.ant-typography-copy').count(), 2)
        await closeDialog(report)
        assert.equal(dryRunRequests, 2, '查阅报告不重复试跑')
        await verifySlidingMotion(page, assert, '[aria-label="客户配置视图"]', 0, true)
        await fields.waitFor()
        assert.equal(await overrides.isChecked(), false)
        await validationTab.click()
        await reportButton.waitFor()
        assert.equal(dryRunRequests, 2, '切回本地验证应恢复报告')
        await page.setViewportSize({ width: 390, height: 844 })
        await assertNoHorizontalOverflow(page, '本地验证 390px')
        await page.setViewportSize({ width: 1440, height: 900 })

        await page.goto(new URL('/__dev/customer-config?customer=yoyoosun&view=import&action=test-apply', page.url()).href)
        await validationPanel.waitFor()
        await page.getByRole('region', { name: '应用本地配置', exact: true }).waitFor()
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '应用本地配置')
        await page.getByRole('button', { name: '应用本地配置', exact: true }).click()
        const confirmation = page.getByRole('dialog', { name: '确认应用测试配置？', exact: true })
        await confirmation.getByRole('button', { name: '取消', exact: true }).click()
        await confirmation.waitFor({ state: 'hidden' })
        await nav.getByRole('tab', { name: '发布交接', exact: true }).click()
        const batchSelect = page.getByRole('combobox', { name: '选择发布证据批次' })
        const releasePath = page.getByRole('table', { name: '发布检查与交接路径', exact: true })
        const executor = page.getByRole('button', { name: '复制已检查清单的计划命令', exact: true })
        assert.equal(await executor.count(), 0)
        await batchSelect.press('ArrowDown')
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText('review-a', { exact: true }).click()
        await chooseSelectOption(page.getByRole('combobox', { name: '选择发布目标', exact: true }), { label: 'demo 环境' })
        await page.getByText('所选批次有历史检查记录，请重新检查当前工作区。', { exact: true }).waitFor()
        assert.match(await releasePath.innerText(), /历史检查，待复核.*待取得本次检查清单/su)
        assert.equal(await executor.count(), 0, '历史成功不能开放当前执行器输入')
        await page.getByRole('button', { name: '重新检查发布条件', exact: true }).click()
        await page.getByText('选定批次的发布门禁已通过', { exact: true }).waitFor()
        assert.match(await releasePath.innerText(), /本次检查通过.*可以交接/su)
        assert.equal(await executor.isDisabled(), false)
        await batchSelect.press('ArrowDown')
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText(LONG_RELEASE_BATCH, { exact: true }).click()
        assert.equal(await executor.count(), 0, '切换批次必须使上一批次的成功失效')
        await page.getByRole('button', { name: '检查发布条件', exact: true }).click()
        await page.getByText('发布门禁未通过', { exact: true }).waitFor()
        await page.getByText('缺少发布证据 10', { exact: true }).waitFor()
        assert.match(await releasePath.innerText(), /条件未通过.*待取得本次检查清单/su)
        assert.equal(await executor.count(), 0, '缺证据时不能交接执行器')
        await assertNoHorizontalOverflow(page, 'dev-customer-config-release')
        await page.route('**/__dev/api/customer-config/release-batches*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ batches: [] }) }))
        await page.reload()
        await page.getByText('还没有登记发布证据批次', { exact: true }).waitFor()
        assert.equal(await batchSelect.count(), 0)
        assert.equal(await page.getByRole('button', { name: /检查发布条件/u }).count(), 0)
        await page.getByRole('button', { name: '刷新批次', exact: true }).click()
        await page.getByText('还没有登记发布证据批次', { exact: true }).waitFor()
        await page.setViewportSize({ width: 1100, height: 900 })
        await assertNoHorizontalOverflow(page, 'dev-customer-config-narrow-desktop')
        await page.setViewportSize({ width: 1440, height: 900 })
        const missing = new URL(page.url())
        missing.searchParams.set('customer', 'unregistered-customer')
        await page.goto(missing.href)
        await page.getByText(/未登记客户配置包：unregistered-customer/u).waitFor()
        await chooseSelectOption(customerSelector, { label: '永绅 yoyoosun' })
        await page.waitForURL((url) => url.searchParams.get('customer') === 'yoyoosun')
        await page.getByRole('tablist', { name: '客户配置视图' }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('customer'), 'yoyoosun')
        assert.equal(await nav.getByRole('tab', { name: /^发布交接/u }).getAttribute('aria-selected'), 'true')
        assert.equal(await page.getByText(/未登记客户配置包：unregistered-customer/u).count(), 0)
        await nav.getByRole('tab', { name: '配置与差异', exact: true }).click()
        await chooseSelectOption(customerSelector, { label: '标准样例毛绒制造有限公司（工程参考）' })
        await page.waitForURL((url) => url.searchParams.get('customer') === 'reference-customer')
        const vendorField = fields.getByRole('row').filter({ hasText: 'supplier_type' })
        await vendorField.getByText('false', { exact: true }).waitFor()
        assert.match(await vendorField.innerText(), /suppliers.default/u)
        await page.getByRole('button', { name: '界面预览', exact: true }).click()
        await preview.getByRole('heading', { name: '标准样例毛绒制造有限公司（工程参考）', exact: true }).waitFor()
        await closeDialog(preview)
        await sections.getByRole('tab', { name: '流程与策略', exact: true }).click()
        await flows.getByText('approval_pmc', { exact: true }).waitFor()
        assert.equal(await flows.locator('tbody tr').count(), 1)
        await review.getByText('暂无流程策略草案', { exact: true }).waitFor()
        await page.reload()
        await sections.getByRole('tab', { name: '流程与策略', exact: true, selected: true }).waitFor()
        await sections.getByRole('tab', { name: '扩展登记', exact: true }).click()
        await page.getByText('暂无扩展登记', { exact: true }).waitFor()
        await validationTab.click()
        await validationPanel.getByText('当前客户包未开放样本试跑。', { exact: true }).waitFor()
        assert.equal(await runButton.isDisabled(), true)
        assert.equal(await validationPanel.getByRole('button', { name: '应用本地配置', exact: true }).isDisabled(), true)
        assert.equal(await validationPanel.getByRole('button', { name: /查看.*报告/u }).count(), 0)
        await nav.getByRole('tab', { name: '发布交接', exact: true }).click()
        assert.equal(await executor.count(), 0)
        assert.equal(await page.getByRole('button', { name: /检查发布条件/u }).count(), 0)
        await nav.getByRole('tab', { name: '配置与差异', exact: true }).click()
        await sections.getByRole('tab', { name: '扩展登记', exact: true, selected: true }).waitFor()
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
        const filterBeforeResize = await overrides.isChecked()
        await fieldHelpInHeader.click()
        await valuePopup.waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        const fieldHelpAboveTable = page.getByRole('region', { name: '配置字段对照', exact: true })
          .locator('.erp-workbench-toolbar').getByRole('button', { name: '查看字段取值说明', exact: true })
        await fieldHelpAboveTable.waitFor()
        assert.equal(await fieldHelp.count(), 1)
        await valuePopup.waitFor({ state: 'hidden' })
        await fieldHelpAboveTable.click()
        await valuePopup.waitFor()
        const helpBox = await valuePopup.boundingBox()
        assert(helpBox && helpBox.x >= 0 && helpBox.x + helpBox.width <= 391, '窄屏说明在视口内')
        await filterHelp.click()
        await filterPopup.waitFor()
        const narrowFilterHelpBox = await filterPopup.boundingBox()
        assert(narrowFilterHelpBox && narrowFilterHelpBox.x >= 0 &&
          narrowFilterHelpBox.x + narrowFilterHelpBox.width <= 391, '窄屏筛选说明在视口内')
        assert.equal(await overrides.isChecked(), filterBeforeResize)
        await page.keyboard.press('Escape')
        await filterPopup.waitFor({ state: 'hidden' })
        await valuePopup.waitFor({ state: 'hidden' })
        const locationHelpAboveTable = page.getByRole('region', { name: '配置字段对照', exact: true })
          .locator('.erp-workbench-toolbar').getByRole('button', { name: locationHelpName, exact: true })
        await locationHelpAboveTable.getByText('配置文件位置', { exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: locationHelpName, exact: true }).count(), 1)
        await locationHelpAboveTable.click()
        await locationPopup.getByText('moduleKey = production_orders', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await locationPopup.waitFor({ state: 'hidden' })
        const compactLocation = fields.getByRole('row').filter({ hasText: 'supplier_type' }).locator(locationCellSelector)
        const compactLocationLayout = await compactLocation.evaluate((cell) => ({
          widthGap: Math.abs(cell.closest('tr').getBoundingClientRect().width - cell.getBoundingClientRect().width),
          caption: getComputedStyle(cell, '::before').content,
        }))
        assert(compactLocationLayout.widthGap <= 1, '窄屏配置文件位置独占一行')
        assert.equal(compactLocationLayout.caption, '"配置文件位置"')
        await assertNoHorizontalOverflow(page, '工程参考客户包 390px')
        await page.setViewportSize({ width: 1440, height: 900 })
        await fieldHelpInHeader.waitFor()
        assert.equal(await fieldHelp.count(), 1)
        assert.equal(await overrides.isChecked(), filterBeforeResize)
      },
    },
    {
      name: 'dev-database-migration-workspace-desktop',
path: '/__dev/database-migration',
viewport: { width: 1440, height: 900 },
      expectedConsoleErrorPatterns: [/Failed to load resource:.*503/u],
      beforeNavigate: async (page) => {
        migration = migrationFixture()
        await page.addInitScript(() => {
          Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async (text) => { window.copiedMigrationHandoff = text } },
          })
        })
        migration.summary.tools.status = 'blocked'
        migration.summary.tools.checks[1] = { key: 'atlas', label: 'Atlas', status: 'blocked', message: '迁移工具暂不可用，请先修复工具' }
        await installMigrationRoutes(page, migration)
      },
      verify: async (page) => {
        await expectHeading(page, '数据库迁移')
        const header = page.locator('.erp-dev-page-header')
        const scope = page.getByRole('region', { name: '数据库迁移范围' })
        await scope.getByText('共享开发库', { exact: true }).waitFor()
        await verifyDevStaticGuidance(page, {
          title: '固定安全边界', hint: '数据库目标与执行限制', narrowWidth: 1100,
        })
        const navigationBox = await header.getByRole('tablist', { name: '数据库迁移视图' }).boundingBox()
        const headerBox = await header.boundingBox()
        assert(navigationBox && headerBox && navigationBox.x >= headerBox.x && navigationBox.x + navigationBox.width <= headerBox.x + headerBox.width && Math.abs(navigationBox.y + navigationBox.height / 2 - headerBox.y - headerBox.height / 2) <= 1, '迁移页签在共享页头内垂直居中且不溢出')
        const prepare = page.getByRole('button', { name: '检查并准备', exact: true })
        await page.waitForFunction(() => document.querySelector('header [role=status]')?.textContent.includes('已核对'))
        assert.equal(await prepare.isDisabled(), true)
        const boundaries = page.getByText('查看事务边界与恢复图', { exact: true })
        const diagram = page.getByRole('region', { name: '数据库完整升级流程图画布', exact: true, includeHidden: true })
        const guide = page.getByRole('region', { name: '数据库升级步骤' })
        assert.equal(await guide.getByRole('listitem').count(), 6)
        assert.equal(await guide.locator('li[data-status="guide"]').count(), 6, '没有操作记录时，所有步骤只作示意')
        assert.equal(await boundaries.isVisible(), true)
        assert.equal(await diagram.count(), 0, '默认不挂载补充流程图')
        await boundaries.click()
        const viewer = diagram.locator('..')
        await diagram.locator('svg.flowchart .nodes g.node text').first().waitFor()
        assert.equal(await viewer.getAttribute('data-mermaid-detailed'), 'true')
        assert.equal(await viewer.getAttribute('data-mermaid-html-labels'), 'false')
        assert.equal(await diagram.locator('.edgeLabel rect.background').first().evaluate((node) => getComputedStyle(node).opacity), '1')
        await assertMermaidEdgeLabelContrast(viewer, assert)
        await boundaries.click()
        await verifySlidingMotion(page, assert, '.erp-dev-delivery-taskbar', 1)
        await page.getByText('迁移工具暂不可用，请先修复工具', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, 'dev-migration-tools-blocked')
        migration.summary.tools.status = 'ready'
        migration.summary.tools.checks[1] = { key: 'atlas', label: 'Atlas', status: 'passed', message: '已就绪' }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        assert.equal(await prepare.isVisible(), false, '运行检查不重复提供迁移准备动作')
        await verifySlidingMotion(page, assert, '.erp-dev-delivery-taskbar', 0, true)
        await prepare.waitFor({ state: 'visible' })
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === '检查并准备' && !button.disabled))
        await page.getByText('选择“检查并准备”，先在隔离库验证候选版本。', { exact: true }).waitFor()
        const readyReceipt = migration.operation
        const preparingEvent = { at: readyReceipt.createdAt, status: 'preparing', message: '正在隔离数据库验证升级' }
        migration.operation = { ...readyReceipt, status: 'preparing', plan: null, backup: null, events: [preparingEvent] }
        migration.summary.operations = [migration.operation]
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText(`最近记录 · ${preparingEvent.message}`, { exact: true }).waitFor()
        assert.equal(await guide.locator('li[data-status="finish"]').count(), 0, '准备事件不能证明原库事务或恢复演练已完成')
        migration.operation = readyReceipt
        migration.summary.operations = []
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await prepare.click()
        const confirm = page.getByRole('button', { name: '确认升级并重启', exact: true })
        await confirm.waitFor({ state: 'visible' })
        assert.equal(await page.getByRole('button', { name: '查看当前操作', exact: true }).count(), 0)
        const path = page.getByRole('region', { name: '数据库升级步骤' })
        assert.equal(await path.getByRole('listitem').count(), 6)
        const alignment = await path.locator('li').evaluateAll((items) => items.map((item) => { const number = item.querySelector('.erp-dev-delivery-path__number').getBoundingClientRect(); const title = item.querySelector('.erp-dev-delivery-path__title').getBoundingClientRect(); return Math.abs(number.y + number.height / 2 - title.y - title.height / 2) }))
        assert(alignment.every((offset) => offset <= 1), '升级步骤编号与标题中心对齐')
        await page.setViewportSize({ width: 1100, height: 900 })
        await assertNoHorizontalOverflow(page, 'dev-migration-numbered-path-narrow')
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.getByRole('tab', { name: '操作记录', exact: true }).click()
        await page.getByRole('status').filter({ hasText: '当前数据库升级' }).waitFor({ state: 'visible' })
        await page.getByRole('button', { name: '查看当前操作', exact: true }).click()
        await confirm.click()
        const dialog = page.getByRole('dialog', { name: '确认升级共享开发库', exact: true })
        const execute = dialog.getByRole('button', { name: '确认升级并重启', exact: true })
        assert.equal(await execute.isDisabled(), true)
        await dialog.getByRole('textbox', { name: '数据库升级确认文本' }).fill('错误文本')
        assert.equal(await execute.isDisabled(), true)
        await dialog.getByRole('textbox', { name: '数据库升级确认文本' }).fill(migration.operation.confirmationPrompt)
        assert.equal(await execute.isDisabled(), false)
        await dialog.getByRole('button', { name: '取消', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert.deepEqual(migration.actions.map((action) => action.action), ['prepare'])
        migration.summary.readyPlan = { operationId: OPERATION_ID, status: 'unverified' }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText('计划状态待核对', { exact: true }).waitFor()
        assert.equal(await confirm.isVisible(), false)
        migration.summary.readyPlan.status = 'stale'
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText('候选或目标发生变化，旧计划已失效', { exact: true }).waitFor()
        assert.equal(await confirm.isVisible(), false)
        assert.equal(await page.getByRole('button', { name: '重新检查并准备', exact: true }).isEnabled(), true)
        migration.summary.readyPlan = null
        migration.operation = { ...readyReceipt, status: 'applying', confirmationPrompt: null }
        migration.summary.operations = [migration.operation]
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText('执行已受理，正在升级', { exact: true }).waitFor()
        assert.equal(await confirm.isVisible(), false)
        migration.operation = {
          ...migration.operation,
          status: 'not_proven',
          issues: [{ code: 'migration_outcome_unknown', severity: 'blocked', message: '夹具原始原因 SECRET-MARKER' }],
        }
        migration.summary.operations = [migration.operation]
        migration.summary.target = { ...migration.summary.target, currentVersion: migration.summary.target.latestVersion, pendingFiles: 0 }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        const readback = page.getByRole('button', { name: '只读核对本次执行', exact: true })
        await readback.waitFor()
        await page.getByRole('button', { name: '复制 Codex 排障交接', exact: true }).click()
        const handoff = await page.evaluate(() => window.copiedMigrationHandoff)
        assert.match(handoff, /共享开发库 \(shared-dev\).*本次读取/u)
        assert(handoff.includes(`/__dev/database-migration?view=history&operation=${OPERATION_ID}`))
        assert.doesNotMatch(handoff, /SECRET-MARKER|CSRF|确认文本|idempotencyKey|登记的隔离浏览器夹具/iu)
        assert.equal(await confirm.isVisible(), false)
        await readback.click()
        const receipt = page.getByRole('dialog', { name: '数据库迁移 Operation', exact: true })
        await receipt.waitFor()
        await receipt.getByText(OPERATION_ID, { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await receipt.waitFor({ state: 'hidden' })
        migration.summary.operations = [{ ...migration.operation, status: 'passed', terminal: true }]
        migration.summary.target = { ...migration.summary.target, currentVersion: migration.summary.target.latestVersion, pendingFiles: 0 }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByRole('tab', { name: '数据库升级', exact: true }).click()
        const completedPath = page.getByRole('region', { name: '数据库升级步骤' })
        const lastUpgrade = page.getByText('最近一次升级', { exact: true })
        await lastUpgrade.waitFor()
        assert.equal(await page.getByRole('button', { name: '无需迁移', exact: true }).count(), 0)
        assert.equal(await prepare.count(), 0)
        await completedPath.waitFor({ state: 'visible' })
        assert.equal(await completedPath.locator('li').count(), 6)
        await lastUpgrade.click()
        assert.equal(await completedPath.isVisible(), false, '默认展开后仍可手动收起')
        await boundaries.click()
        await diagram.locator('svg').waitFor({ state: 'visible' })
        for (const label of ['提交前失败：', '提交后验证失败：', '提交结果不明：']) {
          await page.getByText(label, { exact: true }).waitFor({ state: 'visible' })
        }
        await page.setViewportSize({ width: 1100, height: 900 })
        await assertNoHorizontalOverflow(page, 'dev-migration-boundaries-narrow')
        await boundaries.press('Enter')
        await diagram.waitFor({ state: 'detached' })
        await page.setViewportSize({ width: 1440, height: 900 })
        await lastUpgrade.click()
        await completedPath.waitFor({ state: 'visible' })
        await page.getByRole('button', { name: '查看运行检查', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('view') === 'runtime')
        await page.locator('#dev-migration-panel-runtime').waitFor({ state: 'visible' })
        assert.equal(await page.getByRole('tab', { name: '运行检查', exact: true }).getAttribute('aria-selected'), 'true')
        await page.getByRole('tab', { name: '数据库升级', exact: true }).click()
        await completedPath.waitFor({ state: 'visible' })
        migration.summary.operations = []
        migration.summary.target = { ...migration.summary.target, currentVersion: migration.summary.target.latestVersion, pendingFiles: 0 }
        migration.summary.runtime.available = false
        migration.summary.runtime.health = { status: 'unavailable', httpCode: null }
        migration.summary.runtime.ready = { status: 'unavailable', httpCode: null }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText(/迁移已完成，服务尚未恢复/u).waitFor()
        const restart = page.getByRole('button', { name: '恢复已验证后端', exact: true })
        assert.equal(await restart.isDisabled(), false)
        await page.getByRole('tab', { name: '运行检查', exact: true }).click()
        await page.locator('#dev-migration-panel-runtime').waitFor({ state: 'visible' })
        assert.equal(await restart.isVisible(), false)
        await page.getByRole('tab', { name: '数据库升级', exact: true }).click()
        migration.failReads = true
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText('最新状态核对失败', { exact: true }).waitFor()
        assert.equal(await restart.isDisabled(), true)
        await assertNoHorizontalOverflow(page, 'dev-migration-failed-refresh')
        migration.failReads = false
        migration.summary.readOnly = true
        await page.reload()
        await page.getByText('局域网只读查看', { exact: true }).waitFor()
        assert.equal(await page.getByRole('tab', { name: '数据库升级', exact: true }).getAttribute('aria-selected'), 'true')
        assert.equal(await restart.isVisible(), false)
        assert.deepEqual(migration.actions.map((action) => action.action), ['prepare'])
      },
    },
  ]
}
