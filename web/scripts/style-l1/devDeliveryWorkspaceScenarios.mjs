import { chooseWorkspaceTool, domainTools } from './devWorkspaceNavigation.mjs'
import { verifyReadingDivider } from './splitDividerAssertions.mjs'
import { yoyoosunMenuConfig } from '../../../config/customers/yoyoosun/menuConfig.mjs'
import { customerPackageFieldGuide } from '../../../config/schemas/customerPackageFieldGuide.mjs'
import { customerPackageTraceForItem } from '../../../config/schemas/customerPackageFieldTrace.mjs'
import { validateDatabaseMigrationSummary } from '../../src/dev-workbench/config/devDatabaseMigration.mjs'
import { DEV_DATABASE_MIGRATION_RECOVERY_GLOBAL } from '../../src/dev-workbench/config/devRuntimeRecovery.mjs'
import { installDataPreparationContractFailureRoute, installDeliverySummaryRoute } from './devVersionCenterScenarios.mjs'
import { expectDefaultDesignSamples } from './devUIDesignNavigation.mjs'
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
    boundary: { targetKey: 'shared-dev', arbitraryTargetAccepted: false, arbitraryCommandAccepted: false, automaticApply: 'verified-structure', automaticRetry: false, productionSupported: false },
  }
  validateDatabaseMigrationSummary({ ...summary, operations: [operation] })
  return { summary, operation, actions: [], failReads: false }
}

async function installMigrationRoutes(page, fixture) {
  await page.route('**/__dev/api/database-migration/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (pathname.endsWith('/summary')) return fixture.failReads ? json({ message: '状态读取失败 {"detail":"internal-migration-details"}' }, 503) : json(fixture.summary)
    if (pathname.endsWith('/session')) return json({ kind: 'plush.dev-database-migration-session', target: 'shared-dev', csrfToken: 'browser-migration-csrf-token-fixture' })
    if (pathname.endsWith('/actions')) {
      const action = route.request().postDataJSON()
      fixture.actions.push(action)
      if (action.action !== 'upgrade') throw new Error('模拟升级不应提交额外确认或重启')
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
  let operationReads = 0
  let configWrites = 0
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
        const { origin } = new URL(page.url())
        const views = [
          ['客户配置', '/__dev/customer-config', '影响分析', 'tab'],
          ['客户配置', '/__dev/customer-config?view=import', '整包校验', 'tab'],
          ['客户配置', '/__dev/customer-config?view=import&action=release', '发布交接清单', 'region'],
          ['交付实施', '/__dev/delivery', '交付状态', 'region'],
          ['版本与环境', '/__dev/database-migration', '共享开发库'],
          ['版本与环境', '/__dev/version-center/guide', '章节目录'],
          ['版本与环境', '/__dev/version-center', '当前候选与目标'],
          ['版本与环境', '/__dev/version-center?view=overview', '发布状态摘要', 'table'],
          ['版本与环境', '/__dev/version-center?view=topology', '部署拓扑'],
          ['版本与环境', '/__dev/version-center?view=history', '操作记录', 'region'],
          ['交付核对', '/__dev/delivery?view=environments', '环境读回'],
          ['安全与恢复', '/__dev/drill-recovery', '安全检查', 'region'],
          ['安全与恢复', '/__dev/drill-recovery?view=drills', '当前演练建议', 'region'],
          ['安全与恢复', '/__dev/drill-recovery?view=backups', '备份保留记录', 'region'],
        ]
        const measured = []
        const navigate = (path) => page.goto(new URL(path, origin).href)
        for (const [menu, path, task, role = 'heading'] of views) {
          await page.setViewportSize({ width: 1920, height: 818 })
          await navigate(path)
          const entry = page.getByRole(role, { name: task, exact: true })
          await entry.waitFor()
          if (path.startsWith('/__dev/customer-config') || path === '/__dev/delivery' || path.startsWith('/__dev/drill-recovery')) {
            const scope = page.locator('[data-workbench-area="operations"]:visible .erp-dev-workbench-scope')
            assert.equal(await scope.count(), 1, `${task}操作区仅有一组范围`)
            if (path.startsWith('/__dev/drill-recovery')) await scope.getByText('只读核验', { exact: true }).waitFor()
            if (path.startsWith('/__dev/customer-config')) await scope.getByText(/^工作区(草案|候选)$/u).waitFor()
          }
          const sidebar = page.getByRole('navigation', { name: '开发页面导航' })
          const selected = path.includes('customer-config') ? '客户配置' : path.includes('version-center') ? '版本与发布'
            : path.includes('drill-recovery') ? '安全与恢复' : '交付核对'
          assert.deepEqual(await sidebar.locator('[aria-current="page"]').allTextContents(), [selected])
          const layout = await entry.boundingBox()
          assert(layout && layout.y >= 0 && layout.y < 818, `${menu} · ${task} 应在首屏可见`)
          measured.push([task, Math.round(layout.y)])
          await page.setViewportSize({ width: 1024, height: 768 })
          await assertNoHorizontalOverflow(page, `${menu} · ${task} 1024px`)
        }
        assert.equal(measured.length, 14)
        console.info(`[style:l1] delivery primary view y=${JSON.stringify(measured)}`)

        await page.setViewportSize({ width: 1440, height: 900 })
        await navigate('/__dev/customer-config?view=import&action=test-apply')
        await page.waitForURL((url) => !url.searchParams.has('action'))
        const effective = page.getByRole('region', { name: '配置生效核对', exact: true })
        await effective.getByText(/在流程与策略查看当前登录环境的配置版本/u).waitFor()
        assert.equal(await effective.locator('details,button').count(), 0)
        const preflight = page.getByRole('region', { name: '配置预检与本地验证', exact: true })
        await preflight.waitFor()
        assert.equal(await preflight.getByRole('button', { name: '配置影响' }).count(), 0)
        await page.getByRole('tab', { name: '影响分析', exact: true }).click()
        await page.getByRole('button', { name: '候选配置影响图', exact: true }).click()
        const impact = page.getByRole('region', { name: '候选配置影响图', exact: true })
        await impact.locator('[data-mermaid-status="rendered"] .erp-markdown-mermaid__canvas > svg').waitFor()
        assert.equal(await preflight.count(), 0)
        await assertNoHorizontalOverflow(page, '候选配置影响图')
        await impact.getByRole('button', { name: '岗位与责任池', exact: true }).click()
        await impact.getByRole('button', { name: '查配置关系与岗位矩阵', exact: true }).waitFor()
        await impact.getByRole('button', { name: '新建流程实例', exact: true }).click()
        await impact.getByRole('status').getByText(/新实例按生效配置使用登记变体/u).waitFor()
        await impact.getByRole('button', { name: '冻结在途实例', exact: true }).click()
        await impact.getByRole('status').getByText(/冻结的流程版本和任务上下文.*追溯审计/u).waitFor()
        await impact.getByRole('link', { name: '查冻结流程与责任', exact: true }).waitFor()

        await navigate('/__dev/customer-config?customer=yoyoosun&view=import&action=release')
        const configViews = page.getByRole('tablist', { name: '客户配置视图' })
        await configViews.getByRole('tab', { name: '配置差异与影响', selected: true }).waitFor()
        await page.getByRole('tab', { name: '发布交接', selected: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: '回查配置与差异' }).count(), 0)
        await page.getByRole('tab', { name: '配置字段', exact: true }).click()
        await page.getByRole('region', { name: '对照与证据', exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('customer'), 'yoyoosun')

        await navigate('/__dev/delivery?target=production-133&customer=yoyoosun')
        const deliveryViews = page.getByRole('tablist', { name: '交付核对视图', exact: true })
        await deliveryViews.getByRole('tab', { name: '开发库迁移（本机）', exact: true }).click()
        assert.equal(new URL(page.url()).search, '', '迁移工具不接收交付目标或客户范围')
        const migrationViews = page.getByRole('tablist', { name: '数据库迁移视图' })
        await migrationViews.getByRole('tab', { name: '运行检查', exact: true }).click()
        await page.locator('#dev-migration-panel-runtime').waitFor()
        await deliveryViews.getByRole('tab', { name: '开发库迁移（本机）', selected: true }).waitFor()
        await page.reload()
        await migrationViews.getByRole('tab', { name: '运行检查', selected: true }).waitFor()
        await deliveryViews.getByRole('tab', { name: '开发库迁移（本机）', selected: true }).waitFor()
        await migrationViews.getByRole('tab', { name: '操作记录', exact: true }).click()
        await page.locator('#dev-migration-panel-history').waitFor()
        await migrationViews.getByRole('tab', { name: '数据库升级', exact: true }).click()
        await page.getByRole('heading', { name: '事务与恢复', exact: true }).waitFor()
        await page.getByRole('region', { name: '数据库完整升级流程图画布', exact: true }).locator('svg.flowchart').waitFor()

        await navigate('/__dev/version-center/guide')
        const guide = page.getByRole('navigation', { name: '发布指引章节目录', exact: true })
        await verifyReadingDivider(page, '调整发布指引目录宽度')
        await guide.locator('a[href="#dev-version-guide-ci"]').click()
        await page.waitForURL((url) => url.hash.startsWith('#dev-version-guide-ci'))
        await page.getByRole('heading', { name: '交付核验入口', exact: true }).waitFor()
        const manualLinks = page.getByRole('navigation', { name: '发布顺序相关入口', exact: true })
        assert.deepEqual(await manualLinks.getByRole('link').allTextContents(), ['版本与部署', '候选资格', '数据库迁移', '环境核验', '安全与恢复'])
        assert.match(await manualLinks.getByRole('link', { name: '环境核验', exact: true }).getAttribute('href'), /^\/__dev\/delivery\?view=environments&customer=yoyoosun$/u)

        await navigate('/__dev/version-center/guide?target=customer-test-133&customer=yoyoosun#dev-version-guide-conditions-title')
        await page.getByRole('group', { name: '发布判断分支' }).waitFor()
        assert.equal(await manualLinks.getByRole('link', { name: '环境核验', exact: true }).getAttribute('href'), '/__dev/delivery?view=environments&target=customer-test-133&customer=yoyoosun')

        await navigate('/__dev/version-center?view=history')
        await page.getByRole('tab', { name: '发布记录', selected: true }).waitFor()
        assert.equal(await page.getByRole('tablist', { name: '耗时与记录内容' }).count(), 0)
        await page.getByRole('search', { name: '筛选发布与部署记录', exact: true }).waitFor()

        await navigate('/__dev/testing?view=server&section=targets')
        assert.equal(await page.getByRole('link', { name: '查看网络架构与故障推演' }).count(), 0)
        const results = page.getByRole('table', { name: '目标服务器验证结果', exact: true })
        const topology = page.getByRole('region', { name: '部署拓扑', exact: true })
        await results.waitFor()
        assert.equal(new URL(page.url()).pathname, '/__dev/delivery')
        assert.equal(new URL(page.url()).searchParams.get('view'), 'environments')
        assert.equal(await topology.count(), 0)
        await page.getByRole('link', { name: '版本与发布 → 部署拓扑', exact: true }).click()
        await page.waitForURL((url) => url.pathname === '/__dev/version-center' && url.searchParams.get('view') === 'topology')
        await topology.getByRole('button', { name: '手机岗位端', exact: true }).waitFor()
        const versionUrl = page.url()
        await topology.getByRole('button', { name: '手机岗位端', exact: true }).click()
        const environmentLink = topology.getByRole('link', { name: '核对所选环境', exact: true })
        await environmentLink.waitFor()
        const destination = new URL(await environmentLink.getAttribute('href'), versionUrl)
        assert.equal(destination.pathname, '/__dev/delivery')
        assert.deepEqual(Object.fromEntries(destination.searchParams), { view: 'environments', customer: 'yoyoosun', target: 'demo-133' })
        await environmentLink.click()
        await page.waitForURL((url) => url.searchParams.get('target') === 'demo-133' && url.pathname === '/__dev/delivery' && url.searchParams.get('view') === 'environments')
        await page.goBack()
        await page.waitForURL(versionUrl)
        await topology.locator('.erp-workbench-object__name').filter({ hasText: /^手机岗位端$/u }).waitFor()
        assert.equal(await topology.getByRole('button', { name: /^(收起)?分栏$/u }).count(), 0)
        await topology.getByRole('button', { name: '查看详情', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: '手机岗位端', exact: true })
        await dialog.locator('.erp-workbench-facts').getByText('手机岗位端', { exact: true }).waitFor()
        await dialog.locator('.ant-modal-footer').getByRole('button', { name: '关闭', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(await topology.locator('.erp-workbench-object__name').textContent(), '手机岗位端')
        await navigate('/__dev/visualization')
        const figure = page.getByRole('link', { name: '部署拓扑图', exact: true })
        assert.equal(await figure.getAttribute('href'), '/__dev/version-center?view=topology')
        await figure.click()
        await topology.getByRole('button', { name: '电脑 ERP', exact: true }).waitFor()
        await page.getByRole('tab', { name: '部署拓扑', selected: true, exact: true }).waitFor()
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
        assert.equal(await page.locator('.erp-dev-page-header button').filter({ hasText: /复制|Codex/u }).count(), 0)
        const nav = page.getByRole('navigation', { name: '开发页面导航' })
        await nav.locator('.erp-dev-workspace-nav__utility').filter({ hasText: /^数据库迁移$/u }).waitFor()
        for (const [label, pathname] of [
          ['文档与规范', '/__dev/docs'],
          ['需求变更', '/__dev/product-core'],
          ['设计与组件', '/__dev/ui-design'],
          ['数据库迁移', '/__dev/database-migration'],
        ]) {
          await nav.getByRole('link', { name: label, exact: true }).click()
          await expectHeading(page, label)
          assert.equal(new URL(page.url()).pathname, pathname)
          if (pathname === '/__dev/ui-design') await expectDefaultDesignSamples(page)
          await assertNoHorizontalOverflow(page, `recovery-${label}`)
          await nav.getByRole('link', { name: label, exact: true }).click()
          assert.equal(new URL(page.url()).pathname, pathname)
          assert.equal(await nav.getAttribute('aria-busy'), null)
        }
        await page.goBack()
        await expectHeading(page, '设计与组件')
        await expectDefaultDesignSamples(page)
        await page.goForward()
        await expectHeading(page, '数据库迁移')

        const deepLink = new URL('/__dev/docs?path=README.md#navigation', page.url()).href
        await page.goto(deepLink)
        await expectHeading(page, '文档与规范')
        assert.equal(page.url(), deepLink)
        await page.reload()
        await expectHeading(page, '文档与规范')
        assert.equal(page.url(), deepLink)
      },
    },
    {
      name: 'dev-delivery-task-navigation-desktop',
      path: '/__dev/delivery',
      viewport: { width: 1280, height: 720 },
      expectedConsoleErrorPatterns: [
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
        checklistEvidence = { summary, refresh: Promise.withResolvers(), fail: false, qualityReads: 0 }
        await page.route('**/__dev/api/delivery/summary', async (route) => {
          await checklistEvidence.refresh?.promise
          if (checklistEvidence.fail) return route.fulfill({ status: 503, json: {} })
          return route.fallback()
        })
        await page.route('**/__dev/api/qa/quality-gates', async (route) => {
          checklistEvidence.qualityReads += 1
          return route.fallback()
        })
        await installDatabaseMigrationFixture(page)
        await installDataPreparationContractFailureRoute(page)
      },
      verify: async (page) => {
        await expectHeading(page, '交付核对')
        await page.getByRole('tab', { name: '交付概览', selected: true }).waitFor()
        const checklist = page.getByRole('table', { name: '交付状态', exact: true })
        const checklistRegion = page.getByRole('region', { name: '交付状态', exact: true })
        const tabs = page.getByRole('tablist', { name: '交付核对视图' })
        assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['交付概览', '环境核验', '开发库迁移（本机）'])
        assert.deepEqual((await domainTools(page)).map((item) => item.label), ['客户配置', '版本与发布', '交付核对', '安全与恢复'])
        assert.equal(await page.getByRole('button', { name: /生成发布制品|清空并重建|新建草稿/ }).count(), 0)
        const graph = checklistRegion.getByRole('group', { name: '交付状态', exact: true })
        await graph.locator('button[data-station]').first().waitFor()
        assert.equal(await graph.locator('button[data-station]').count(), 7)
        assert.equal(await checklist.count(), 0)
        try {
          await checklistRegion.getByText('正在核对', { exact: true }).waitFor()
          assert.equal(await graph.locator('[aria-pressed="true"][data-station]').count(), 0)
          assert.equal(await checklistRegion.getByRole('link').count(), 0)
          assert.equal(await checklistRegion.getByRole('button', { name: /查看回执|查看详情|查看缺口/u }).count(), 0)
          await graph.locator('[data-station="tests"]').click()
          await graph.locator('[data-station="tests"][aria-pressed="true"]').waitFor()
        } finally {
          checklistEvidence.refresh.resolve()
        }
        await checklistRegion.and(page.locator('[aria-busy="false"]')).waitFor()
        assert.equal(await graph.locator('[data-station="tests"][aria-pressed="true"]').count(), 1)
        for (const node of ['tests', 'candidate', 'config', 'workspace', 'recovery', 'deployment', 'migration']) {
          await graph.locator(`[data-station="${node}"]`).click()
          await graph.locator(`[data-station="${node}"][aria-pressed="true"]`).waitFor()
          assert.equal(await checklistRegion.getByRole('link').count(), 0)
          assert.equal(await checklistRegion.getByRole('button', { name: '查看详情' }).count(), 0)
        }
        const receiptButton = checklistRegion.getByRole('button', { name: '查看回执', exact: true })
        const receiptPanel = page.getByRole('dialog', { name: 'demo 环境 · 执行回执', exact: true })
        await receiptButton.click()
        await receiptPanel.getByText(/实际读回：20261023044447/u).waitFor()
        assert.equal(await page.locator('.erp-dev-reference').count(), 0)
        await receiptPanel.locator('.app-panel-close').click()
        await receiptPanel.waitFor({ state: 'hidden' })
        await graph.locator('[data-station="migration"][aria-pressed="true"]').waitFor()
        await page.getByText('明细表', { exact: true }).click()
        const checklistRow = (name) => checklist.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
        const settled = () => checklistRegion.and(page.locator('[aria-busy="false"]')).waitFor()
        const candidate = checklistRow('固定版本与制品')
        await candidate.getByText('已核验', { exact: true }).waitFor()
        await settled()
        const checklistUrl = page.url()
        assert.equal(checklistEvidence.qualityReads, 0)
        assert.equal(await checklistRow('质量门禁').count(), 0)
        await receiptButton.click()
        await page.waitForURL((url) => url.searchParams.get('target') === 'demo-133' && url.searchParams.get('testingDetail') === 'verification-receipt-demo-133')
        await receiptPanel.getByText(/实际读回：20261023044447/u).waitFor()
        assert.equal(new URL(page.url()).pathname, '/__dev/delivery')
        await receiptPanel.locator('.app-panel-close').click()
        await page.waitForURL(checklistUrl)
        await settled()

        const refresh = page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '重新核对证据', exact: true })
        const warning = checklistRegion.getByText('有证据尚未读取', { exact: true })
        checklistEvidence.fail = true
        checklistEvidence.refresh = Promise.withResolvers()
        try {
          await refresh.click()
          await candidate.getByText('上次读取 · 核对中', { exact: true }).waitFor()
        } finally {
          checklistEvidence.refresh.resolve()
        }
        await settled()
        await candidate.getByText('上次读取 · 读取失败', { exact: true }).waitFor()
        await warning.waitFor()
        checklistEvidence.fail = false
        await refresh.click()
        await warning.waitFor({ state: 'detached' })
        await candidate.getByText('已核验', { exact: true }).waitFor()
        await settled()
        const { summary } = checklistEvidence
        const { repository, versions: releases, status, issues, documentSync } = summary
        summary.documentSync = { ...documentSync, review: 2, ready: false }
        summary.status = 'partial'
        summary.repository = null
        summary.issues = [{ code: 'repository_identity_unavailable', level: 'error', message: '无法创建新发布' }]
        await refresh.click()
        await candidate.getByText(/工作区版本未读回/u).waitFor()
        await checklistRegion.getByText('文档待复核 2 篇，正式发版前请先核对清零', { exact: true }).waitFor()
        const review = checklistRegion.getByRole('link', { name: '查看待复核文档' })
        assert.equal(await review.getAttribute('href'), '/__dev/docs?sync=review')
        await checklistRegion.getByText('node scripts/docs/check-document-sync.mjs --verify', { exact: true }).waitFor()
        summary.documentSync = documentSync
        await settled()
        assert.equal(await candidate.getByText('已核验').count(), 0)
        await checklistRow('数据结构与迁移').getByText(/结构 20261023044447/u).waitFor()
        summary.repository = repository
        summary.versions = []
        summary.issues = [{ code: 'gitlab_provider_unavailable', level: 'error', message: '版本读取失败' }]
        await refresh.click()
        await candidate.getByText(/GitLab 版本未读回/u).waitFor()
        await settled()
        assert.doesNotMatch(await candidate.innerText(), /未绑定|尚无发布制品/u)
        Object.assign(summary, { status, issues, versions: releases })
        await refresh.click()
        await candidate.getByText('已核验', { exact: true }).waitFor()
        await settled()
        assert.equal(checklistEvidence.qualityReads, 0)
        assert.deepEqual(await checklist.getByRole('columnheader').allTextContents(), ['核对项', '状态', '现有证据'])
        assert.deepEqual(await checklist.getByRole('rowheader').allTextContents(), [
          '客户配置', '固定版本与制品', '数据结构与迁移', '目标环境', '备份与恢复', '发布回执',
        ])
        const versions = checklistRegion.getByLabel('目标与版本', { exact: true })
        assert.match(await checklistRegion.getByRole('table', { name: '交付状态' }).innerText(), /固定候选\s*2026\.08\.08-14/u)
        assert.match(await versions.innerText(), /独立签收\s*需另行核对/u)
        assert.equal(await checklistRegion.getByRole('link').count(), 0)
        assert.equal((await domainTools(page)).find((item) => item.label === '安全与恢复').href, '/__dev/drill-recovery?customer=yoyoosun')
        const candidateCells = candidate.getByRole('cell')
        assert.equal(await candidateCells.nth(0).innerText(), '已核验')
        assert.match(await candidateCells.nth(1).innerText(), /^固定候选 2026\.08\.08-14 · 七项制品/u)
        const versionTarget = new URL((await domainTools(page)).find((item) => item.label === '版本与发布').href, page.url())
        assert.equal(versionTarget.searchParams.get('target'), 'demo-133')
        assert.equal(versionTarget.searchParams.get('customer'), 'yoyoosun')
        assert.equal(versionTarget.searchParams.get('view'), 'overview')
        assert.equal(await tabs.getByRole('tab', { name: '环境核验', exact: true }).getAttribute('href'), '/__dev/delivery?view=environments&target=demo-133&customer=yoyoosun')
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, 'dev-delivery-narrow-desktop')
        await page.setViewportSize({ width: 1280, height: 720 })
        const configReads = []
        page.on('request', (request) => {
          if (/\/api\/customer-config\/(operations|release-batches)/u.test(request.url())) configReads.push(request.url())
        })
        await chooseWorkspaceTool(page, '客户配置')
        await page.getByRole('tab', { name: '配置差异与影响', selected: true }).waitFor()
        assert.equal(await page.getByRole('dialog', { name: '客户配置' }).count(), 0)
        await expectHeading(page, '客户配置')
        assert.equal(await page.getByRole('button', { name: '从模板新建草稿' }).count(), 0)
        await page.getByRole('region', { name: '对照与证据', exact: true }).waitFor()
        assert.deepEqual(configReads, [], '只查影响分析时不读取操作历史或发布批次')
        await chooseWorkspaceTool(page, '交付核对')
        await page.getByText('明细表', { exact: true }).click()
        await checklist.waitFor()
        await chooseWorkspaceTool(page, '版本与发布')
        await page.getByRole('tab', { name: '候选资格', selected: true }).waitFor()
        await page.getByRole('tab', { name: '发布记录', exact: true }).click()
        await page.getByRole('search', { name: '筛选发布与部署记录', exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: '生成发布制品' }).count(), 0)
        await chooseWorkspaceTool(page, '交付核对')
        await page.getByText('明细表', { exact: true }).click()
        await checklist.waitFor()
        await chooseWorkspaceTool(page, '安全与恢复')
        await expectHeading(page, '安全与恢复')
        assert.equal(await page.getByRole('region', { name: '服务器测试与交付证据' }).count(), 0)
        await page.goBack()
        await checklist.waitFor()

        const environmentUrl = new URL(checklistUrl)
        environmentUrl.searchParams.set('view', 'environments')
        await page.goto(environmentUrl.href)
        await expectHeading(page, '交付核对')
        await page.locator('.erp-dev-environment-evidence').waitFor({ state: 'visible' })
        assert.equal(await checklist.isVisible(), false)
        const environmentTable = page.getByRole('table', { name: '环境证据对照表' })
        const environments = environmentTable.locator('tr[data-environment]')
        assert.equal(await environments.count(), 4)
        assert.equal(await environmentTable.getByRole('columnheader').count(), 6, '四类证据继续并排比较')
        assert.equal(await environmentTable.locator('[aria-expanded]').count(), 0)
        const detail = page.getByRole('region', { name: '本地开发证据详情', exact: true })
        assert.equal(await environments.first().locator('..').getByRole('row').count(), 4, '环境摘要连续排列，便于横向比较')
        const rowHeight = await environments.first().evaluate((element) => element.getBoundingClientRect().height)
        assert(rowHeight <= 120, '默认环境行不应被重复说明撑成长卡片')
        await detail.waitFor({ state: 'visible' })
        await detail.getByText('Release / SHA', { exact: true }).waitFor()
        await detail.getByText('人工验收', { exact: true }).waitFor()
        await page.reload()
        await detail.waitFor()
        assert.equal(await page.locator('.erp-dev-environment-detail:visible').count(), 4)
        assert.equal(new URL(page.url()).searchParams.has('evidenceTarget'), false)
        await assertNoHorizontalOverflow(page, 'dev-delivery-environment-evidence')
        await page.goto(checklistUrl)
        await checklistRegion.and(page.locator('[aria-busy="false"]')).waitFor()
      },
    },
    {
      name: 'dev-customer-config-declarations',
      path: '/__dev/customer-config?customer=yoyoosun&view=preflight&section=fields',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        await page.route('**/__dev/api/customer-config/release-batches*', (route) => route.fulfill({ json: { batches: [] } }))
        await page.route('**/__dev/api/customer-config/operations*', (route) => route.fulfill({ json: { operations: [] } }))
      },
      verify: async (page) => {
        await expectHeading(page, '客户配置')
        assert.equal(await page.getByRole('button', { name: '查看配置声明' }).count(), 0)
        const panel = page.getByRole('region', { name: '配置声明', exact: true })
        const table = panel.getByRole('table', { name: '客户包声明', exact: true })
        const tools = page.getByRole('region', { name: '配置声明查询', exact: true })
        const search = tools.getByRole('textbox', { name: '搜索配置声明', exact: true })
        const fields = page.getByRole('table', { name: '配置字段及影响', exact: true })
        const declarations = page.getByRole('tab', { name: '配置声明', exact: true })
        const fieldTools = page.getByRole('region', { name: '配置字段对照', exact: true })
        await fields.waitFor()
        assert.equal(await panel.count(), 0)
        const filter = page.getByRole('checkbox', { name: '只看客户单独设置', exact: true })
        const firstRow = fields.getByRole('row').filter({ hasText: '品牌简称' })
        const bar = await fieldTools.boundingBox()
        const box = await firstRow.boundingBox()
        assert(bar && box && box.y >= bar.y + bar.height && box.y - bar.y - bar.height < 100,
          '字段表首行紧跟本表操作区')
        await filter.click()
        await page.waitForURL((url) => url.searchParams.get('fieldScope') === 'all')
        const fieldPager = page.getByLabel('配置字段分页', { exact: true })
        await fieldPager.getByText('第 1-50 条 / 共 62 条', { exact: true }).waitFor()
        await fields.locator('tbody tr').last().scrollIntoViewIfNeeded()
        const checkSticky = async (table) => {
          const metrics = await table.evaluate((el) => {
            const box = el.parentElement
            return [box.scrollTop, el.querySelector('thead').getBoundingClientRect().top - box.getBoundingClientRect().top]
          })
          assert(metrics[0] > 0 && Math.abs(metrics[1]) <= 1, '表内滚动后仍能阅读列名')
        }
        await checkSticky(fields)
        await fieldPager.getByRole('button', { name: '下一页', exact: true }).click()
        await fieldPager.getByText('第 51-62 条 / 共 62 条', { exact: true }).waitFor()
        assert.equal(await fields.locator('tbody tr').count(), 12)
        assert.equal(await fields.evaluate((el) => el.parentElement.scrollTop), 0)
        await fields.locator('tbody tr').first().press('Enter')
        await page.getByRole('dialog').getByRole('button', { name: '关闭详情' }).click()
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        await fieldPager.getByText('第 51-62 条 / 共 62 条', { exact: true }).waitFor()
        await fieldPager.getByRole('button', { name: '上一页', exact: true }).click()
        const company = fields.getByRole('row').filter({ hasText: 'brand.companyName' })
        const side = page.locator('.app-side-target')
        const detail = side.getByRole('dialog')
        const fullWidth = (await fields.boundingBox()).width
        assert.equal(await detail.count(), 0)
        assert.equal(await fieldTools.getByText('当前操作').count(), 0)
        assert.equal(await page.getByRole('button', { name: '查看详情' }).count(), 0)
        await page.setViewportSize({ width: 1920, height: 1080 })
        await fields.getByText('brand.systemName', { exact: true }).click()
        const graph = detail.locator('[data-mermaid-status="rendered"] .erp-connections')
        await graph.locator('[role="slider"]').waitFor()
        const dimensions = await graph.evaluate((frame) => {
          const plot = frame.querySelector('.erp-connections__plot')
          const svg = plot.querySelector('svg')
          const legend = frame.querySelector('.erp-connections__legend')
          return {
            width: frame.clientWidth,
            natural: svg.viewBox.baseVal.width,
            rendered: svg.getBoundingClientRect().width,
            gap: legend.getBoundingClientRect().left - plot.getBoundingClientRect().right,
            overflow: legend.scrollWidth - legend.clientWidth,
          }
        })
        assert(dimensions.width < 640 && dimensions.gap === 12 && dimensions.overflow <= 1, '默认详情栏内小图和图例并排且不溢出')
        assert(Math.abs(dimensions.natural - dimensions.rendered) < 1, '并排时保留配置关系图原宽')
        await page.setViewportSize({ width: 1440, height: 900 })
        await graph.locator('[role="slider"]').waitFor({ state: 'detached' })
        await graph.locator('.erp-connections__legend').waitFor()
        await detail.press('Escape')
        await detail.waitFor({ state: 'hidden' })
        await firstRow.press('Enter')
        await detail.getByText('brand.brandMark', { exact: true }).waitFor()
        await detail.locator('[data-mermaid-status="rendered"] svg').first().waitFor()
        assert((await fields.boundingBox()).width < fullWidth, '打开记录后列表和详情并排')
        const { handle, adjusted } = await verifyReadingDivider(page, '调整右侧面板宽度', { right: true, keep: true })
        await company.locator('td').first().click()
        await detail.getByText('brand.companyName', { exact: true }).waitFor()
        assert.equal(await detail.count(), 1)
        assert.equal(await detail.getByText('brand.brandMark', { exact: true }).count(), 0)
        assert.equal(await fields.getByRole('row', { selected: true }).getByText('公司名称', { exact: true }).count(), 1)
        await detail.getByRole('button', { name: '关闭详情' }).click()
        await detail.waitFor({ state: 'hidden' })
        await page.waitForFunction((trigger) => document.activeElement === trigger, await company.elementHandle())
        assert.equal((await fields.boundingBox()).width, fullWidth)
        await company.press('Space')
        await page.waitForFunction((width) => Math.abs(document.querySelector('.app-side-target').getBoundingClientRect().width - width) <= 1, adjusted)
        await handle.press('Enter')
        await detail.press('Escape')
        await detail.waitFor({ state: 'hidden' })
        const checkDeclarationInsets = async () => {
          const distances = await page.evaluate(() => {
            const inset = (node, right = false) => {
              const card = node.closest('.erp-workbench-surface')
              const start = card.getBoundingClientRect().left + card.clientLeft
              const box = node.getBoundingClientRect()
              return right ? start + card.clientWidth - box.right : box.left - start
            }
            const query = document.querySelector('[aria-label="配置声明查询"]')
            return [
              inset(query.closest('[data-workbench-area="operations"]').querySelector('#dev-customer-declaration-title')),
              inset(query.closest('[data-workbench-area="operations"]').querySelector('[aria-label="客户配置范围"]')),
              inset(query.closest('[data-workbench-area="operations"]').querySelector('.erp-workbench-toolbar__tools'), true),
            ]
          })
          assert(distances.every((n) => Math.abs(n - 12) <= 1), `配置声明标题和合并后工具栏两端只缩进一层 ${distances}`)
        }
        const sourceFilter = tools.getByRole('button', { name: /^配置来源：/u })
        await declarations.click()
        await table.waitFor()
        assert.equal(await fieldTools.count(), 0)
        assert.equal(await fields.count(), 0)
        assert.equal(await page.getByRole('combobox', { name: '比较基线' }).count(), 0)
        assert.equal(new URL(page.url()).searchParams.get('section'), 'declarations')
        await checkDeclarationInsets()
        assert.equal(new URL(page.url()).searchParams.has('detail'), false)
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['配置字段', '记录条件', '声明值', '字段含义'])
        assert.equal(await panel.locator('pre').count(), 0)
        assert.equal(await panel.getByRole('button', { name: /下载 JSON|定位 JSONC/u }).count(), 0)
        await table.locator('tbody tr').last().scrollIntoViewIfNeeded()
        await checkSticky(table)
        await panel.getByRole('button', { name: '下一页', exact: true }).click()
        const longValue = table.locator('.erp-dev-customer-declaration-values code').first()
        await longValue.waitFor()
        assert.equal(await table.evaluate((el) => el.parentElement.scrollTop), 0)
        assert.equal(await table.locator('td[data-customer-value-label="声明值"]').count(), 50)
        assert((await longValue.boundingBox()).width > (await table.boundingBox()).width * 0.9)
        assert(Array.isArray(JSON.parse(await longValue.innerText())))
        await search.fill('buyerCompany')
        await search.press('Enter')
        const processingBuyer = table.getByRole('row').filter({ hasText: 'templateKey = processing-contract' })
        await processingBuyer.getByText('"永绅"', { exact: true }).waitFor()
        await processingBuyer.getByText('加工合同 · 买方 / 委托方名称', { exact: true }).waitFor()
        const checkReadOnlyRow = async (target) => {
          assert.equal(await table.locator('tbody tr:is([tabindex], [aria-selected], [aria-haspopup])').count(), 0)
          const { width } = await table.boundingBox()
          await target.click()
          assert.equal(await page.getByRole('dialog').count(), 0, '声明行不打开右栏或弹窗')
          assert.equal((await table.boundingBox()).width, width)
        }
        assert.match(await processingBuyer.getByRole('cell').last().innerText(), /^用于合同抬头的默认名称。/u)
        await processingBuyer.getByRole('region', { name: '配置用途与去向' }).getByText(/采购合同与加工合同/u).waitFor()
        await checkReadOnlyRow(processingBuyer)
        await sourceFilter.click()
        await page.getByRole('dialog', { name: '选择配置来源' }).getByRole('button', { name: '客户菜单配置', exact: true }).click()
        await panel.getByText('没有匹配的配置字段', { exact: true }).waitFor()
        await checkDeclarationInsets()
        await panel.getByRole('button', { name: '清除筛选', exact: true }).click()
        await page.waitForFunction(() => document.querySelector('input[aria-label="搜索配置声明"]')?.value === '')
        await table.waitFor()
        assert.equal(await search.inputValue(), '')
        assert.doesNotMatch(await table.innerText(), /config\/customers|customerPackage\.mjs|menuConfig\.mjs/u)

        assert.equal(await panel.isVisible(), true)
        await page.goBack()
        await fields.waitFor()
        assert.equal(await filter.isChecked(), false)
        assert.equal(await search.count(), 0)
        assert.equal(await company.getAttribute('aria-current'), 'location')
        assert.equal(await detail.count(), 0)
        await page.goForward()
        await table.waitFor()
        const customer = page.getByRole('combobox', { name: '客户包选择' })
        await chooseSelectOption(customer, { label: '标准样例毛绒制造有限公司（工程参考）' })
        await page.locator('[data-workbench-area="operations"] [data-workbench-heading]').getByText('标准样例毛绒制造有限公司（工程参考）', { exact: true }).waitFor()
        assert.equal(await panel.locator('[data-workbench-heading], [data-workbench-toolbar], [role="alert"]').count(), 0)
        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(await sourceFilter.count(), 0)
        await search.fill('supplier_type false')
        await search.press('Enter')
        await table.getByText('false', { exact: true }).waitFor()
        await checkDeclarationInsets()
        const row = table.locator('tbody tr:has(td)').first()
        assert.deepEqual(await row.evaluate((node) => {
          const style = getComputedStyle(node)
          return [style.paddingLeft, style.paddingRight]
        }), ['12px', '12px'], '窄屏按行保留一次间距')
        assert.equal(await panel.locator('pre, [aria-label^="定位 JSONC"]').count(), 0)
        await row.getByRole('region', { name: '配置用途与去向' }).getByText(/列表与 CSV/u).waitFor()
        await checkReadOnlyRow(row)
        assert.equal(await side.isVisible(), false)
        assert.equal(await search.inputValue(), 'supplier_type false')
        await assertNoHorizontalOverflow(page, '配置声明表格 390px')

        await page.setViewportSize({ width: 1280, height: 720 })
        await page.goto(new URL('/__dev/customer-config?customer=yoyoosun&view=preflight&section=fields&fieldScope=all&field=workPoolRoleOverrides.production', page.url()).href)
        await fieldPager.getByText('第 51-62 条 / 共 62 条', { exact: true }).waitFor()
        const located = fields.locator('tr[aria-current="location"]')
        await located.getByText('workPoolRoleOverrides.production', { exact: true }).waitFor()
        assert(await located.evaluate((row) => {
          const table = row.closest('table')
          return document.activeElement === row &&
            row.getBoundingClientRect().top >= table.querySelector('thead').getBoundingClientRect().bottom - 1 &&
            row.getBoundingClientRect().bottom <= table.parentElement.getBoundingClientRect().bottom + 1
        }), '字段直达时目标行要在表头下方可见并获得焦点')
        await fieldTools.getByRole('searchbox', { name: '搜索配置字段' }).fill('brand.brandMark')
        await fieldPager.getByText('第 1-1 条 / 共 1 条', { exact: true }).waitFor()
        assert.equal(await located.count(), 0)
        assert.equal(new URL(page.url()).searchParams.has('field'), false)
      },
    },
    {
      name: 'dev-customer-chain-review',
      path: '/__dev/customer-config?view=preflight&section=flow&reviewChain=purchase_quality_disposition',
      viewport: { width: 1280, height: 720 },
      auth: 'admin',
      mockAdminRpc: true,
      beforeNavigate: async (page) => {
        // 从配置页进入动作规则时允许暂无覆盖基线，不依赖开发机上的历史报告。
        await page.route('**/__dev/api/qa/coverage', async (route) => {
          assert.equal(route.request().method(), 'GET')
          await route.fulfill({ json: { status: 'missing', report: null, operation: null } })
        })
        await page.route('**/rpc/customer_config', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (!['get_effective_session', 'explain_process_definition'].includes(method)) {
            throw new Error(`链路核对只允许正式读回：${method}`)
          }
          assert.equal(params.customer_key, 'yoyoosun')
          const configRevision = 'workbench-isolated-config-revision'
          const configHash = 'a'.repeat(64)
          const data = method === 'get_effective_session' ? { session: {
            customer: { key: params.customer_key },
            source: 'active_customer_config_revision',
            configRevision,
            configHash,
            configTarget: 'isolated',
          } } : { process_definition: {
            customer_key: params.customer_key,
            process_key: params.process_key,
            config_revision: configRevision,
            config_hash: configHash,
            variant_key: 'exception_decision_approval',
            process_version: 'v1',
            business_ref_type: 'production_exception_decision',
            can_start_runtime: true,
            can_execute_runtime_commands: true,
          } }
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
        })
      },
      verify: async (page) => {
        const review = page.getByRole('region', { name: '链路配置与核对', exact: true })
        const conditions = page.locator('[data-workbench-area="operations"]').getByRole('group', { name: '流程核对条件' })
        const chooseReview = async (field, label) => {
          await conditions.getByRole('button', { name: new RegExp(`^${field}：`, 'u') }).click()
          const dialog = page.getByRole('dialog', { name: `选择${field}` })
          await dialog.getByRole('button', { name: label, exact: true }).click()
          await dialog.waitFor({ state: 'hidden' })
        }
        const check = review.getByRole('button', { name: '重新读取生效配置', exact: true })
        assert.equal(await page.getByRole('button', { name: '生成客户包流程候选', exact: true }).count(), 0)
        await review.getByText(/^固定领域规则/u).waitFor()
        assert.equal(await review.getByText('候选校验', { exact: true }).count(), 0)
        await conditions.getByText('过账退供应商处置，不扣减库存', { exact: true }).waitFor()
        const preview = review.getByRole('group', { name: '所选分支的登记结果' })
        const stages = preview.getByRole('listitem')
        assert.equal(await stages.count(), 4)
        const positions = await stages.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().left))
        assert(positions.every((x, i) => !i || x > positions[i - 1]))
        await preview.getByText('采购拒收处置单', { exact: true }).waitFor()
        await preview.getByText(/原收货尚未入库/u).waitFor()
        await preview.getByText('采购、仓库', { exact: true }).waitFor()
        await preview.getByText('退供应商处置记录', { exact: true }).waitFor()
        assert.equal(await page.getByRole('table', { name: '配置字段及影响' }).count(), 0)
        await page.getByRole('button', { name: '配置关系图', exact: true }).click()
        const relations = page.getByRole('dialog', { name: '配置关系与岗位', exact: true })
        await relations.getByRole('combobox', { name: '比较基线' }).waitFor()
        await relations.getByRole('link', { name: '岗位矩阵' }).waitFor()
        await relations.getByRole('button', { name: '定位字段' }).click()
        await page.getByRole('table', { name: '配置字段及影响' }).waitFor()
        await page.goBack()
        await relations.getByRole('button', { name: '关闭', exact: true }).click()
        await relations.waitFor({ state: 'hidden' })
        await chooseReview('分支预演', '仓库确认补换实点并生成新待收')
        await review.getByText('补换实点确认后建立逐行 IQC', { exact: true }).waitFor()
        assert(new URL(page.url()).searchParams.get('reviewStep'))
        await review.getByText('workbench-isolated-config-revision', { exact: true }).waitFor()
        await Promise.all([
          page.waitForResponse((response) => response.url().endsWith('/rpc/customer_config') &&
            response.request().postDataJSON()?.method === 'get_effective_session'),
          check.click({ timeout: 6000 }),
        ])
        await review.getByText('workbench-isolated-config-revision', { exact: true }).waitFor()
        assert.equal(await review.getByText('同版本流程', { exact: true }).count(), 0)

        await chooseReview('业务链路', '生产异常决策与执行')
        await conditions.getByText('拒绝或取消后结束，不进入执行', { exact: true }).waitFor()
        await review.getByText('已生效走法与所选流程相同', { exact: true }).waitFor()
        await chooseReview('分支预演', '报废已执行，原批终止')
        await review.getByText(/生产在制批次为“已取消”/u).waitFor()
        assert.equal(await review.getByRole('button', { name: '核对本链候选', exact: true }).count(), 0)
        await review.getByText('发布候选', { exact: true }).waitFor()
        await review.getByText('exception_decision_approval · v1', { exact: true }).waitFor()
        await review.getByText('已生效走法与所选流程相同', { exact: true }).waitFor()
        assert.equal(await review.getByText('同版本流程', { exact: true }).count(), 0)
        await page.route('**/rpc/customer_config', async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          if (method !== 'explain_process_definition') return route.fallback()
          const process = {
            customer_key: params.customer_key,
            process_key: params.process_key,
            config_revision: 'workbench-isolated-config-revision',
            config_hash: 'a'.repeat(64),
            variant_key: 'different-active-variant',
            process_version: 'v1',
            business_ref_type: 'production_exception_decision',
            can_start_runtime: false,
            can_execute_runtime_commands: false,
          }
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ process_definition: process }) } })
        })
        await check.click()
        await review.getByText('已生效走法与所选流程不同', { exact: true }).waitFor()
        await review.getByText('different-active-variant · v1', { exact: true }).waitFor()
        await review.getByText('exception_decision_approval · v1', { exact: true }).waitFor()
        await review.getByText(/命令执行条件未满足/u).waitFor()

        await chooseReview('业务链路', '采购入库的退货、调整与冲正')
        await review.getByText(/^固定领域规则/u).waitFor()
        assert.equal(await review.getByText(/different-active-variant/u).count(), 0)
        assert.equal(await review.getByText('候选校验', { exact: true }).count(), 0)
        await chooseReview('分支预演', '采购入库调整 · 正式冲正恢复原影响')
        await review.getByText(/原事实引用 · 已过账采购入库/u).waitFor()
        await review.getByText(/采购入库调整为“已过账”/u).waitFor()
        assert.equal(await review.getByRole('button', { name: '核对本链候选', exact: true }).count(), 0)
        await review.getByText('workbench-isolated-config-revision', { exact: true }).waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        const narrow = await stages.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top))
        assert.equal(narrow.length, 4)
        assert(narrow.every((y, i) => !i || y > narrow[i - 1]))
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
        operationReads = 0
        configWrites = 0
        await page.route('**/__dev/api/customer-{config,import}/**', async (route) => {
          const url = new URL(route.request().url())
          if (route.request().method() !== 'GET' || url.pathname.endsWith('/session')) {
            configWrites += 1
            return route.fulfill({ status: 405 })
          }
          if (url.pathname.endsWith('/release-batches')) {
            return route.fulfill({ json: { batches: ['review-a', LONG_RELEASE_BATCH] } })
          }
          if (++operationReads === 1) return route.fulfill({ status: 503, json: {} })
          const customerKey = 'yoyoosun'
          const generatedAt = '2026-10-22T02:00:00Z'
          const operations = [
            {
              action: 'dry-run',
              status: 'passed',
              customerKey,
              result: {
                generatedAt,
                outputPath: 'output/customer-import/browser-fixture',
                reportPath: 'output/customer-import/browser-fixture/report.json',
                summary: { totalSources: 3, normalizedRows: 3, forbiddenCount: 0, blockerCount: 1, candidateCountsByAction: { create: 2 }, unresolvedCountsBySeverity: { block: 1, defer: 0, review: 0 }, canExecuteRealImport: false },
              },
            },
            ...['review-a', LONG_RELEASE_BATCH].map((releaseBatch, index) => ({
              action: 'release-readiness',
              status: index ? 'blocked' : 'passed',
              customerKey,
              result: {
                releaseBatch,
                deploymentTarget: 'demo-133',
                generatedAt,
                status: index ? 'blocked' : 'ready',
                missing: index ? Array.from({ length: 10 }, (_, k) => `缺少发布证据 ${k + 1}`) : [],
              },
            })),
          ]
          return route.fulfill({ json: { operations } })
        })
      },
      verify: async (page) => {
        await expectHeading(page, '客户配置')
        const nav = page.getByRole('tablist', { name: '客户配置视图', exact: true })
        const sections = page.getByRole('tablist', { name: '配置核对内容', exact: true })
        const validationTab = sections.getByRole('tab', { name: '整包校验', exact: true })
        const validationPanel = page.getByRole('tabpanel', { name: '整包校验', exact: true })
        const closeDialog = async (dialog) => {
          await dialog.getByRole('button', { name: '关闭', exact: true }).press('Escape')
          await dialog.waitFor({ state: 'hidden' })
          await page.locator('.erp-dev-customer-dialog .ant-modal-wrap:visible').waitFor({ state: 'hidden' })
        }
        const customerSelector = page.getByRole('combobox', { name: '客户包选择' })
        assert.deepEqual(await nav.getByRole('tab').allTextContents(), ['配置差异与影响', '扩展与 SDK 边界'])
        assert.deepEqual(await sections.getByRole('tab').allTextContents(), ['影响分析', '配置字段', '配置声明', '流程与策略', '整包校验', '发布交接'])
        await sections.getByRole('tab', { name: '影响分析', selected: true }).waitFor()
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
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
        const locationPopup = helpPopup.filter({ hasText: /怎么按字段键核对配置/u })
        const locationHelpName = '查看配置字段键说明'
        const locationCellSelector = 'td[data-customer-value-label="配置字段键"]'
        assert.deepEqual(await fields.getByRole('columnheader').allTextContents(), [
          '配置字段', '配置字段键', '系统默认值', '客户包预览值', '用途与影响',
        ])
        const locationHelpInHeader = fields.getByRole('columnheader', { name: '配置字段键', exact: true })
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
        await verifySlidingMotion(page, assert, '[aria-label="配置核对内容"]', 3)
        assert.equal(await page.getByRole('table', { name: '客户包声明' }).count(), 0)
        const review = page.getByRole('region', { name: '本包的流程与策略', exact: true })
        const flows = review.getByRole('table', { name: '发布候选流程', exact: true })
        const drafts = review.getByRole('table', { name: '流程策略草案', exact: true })
        await flows.waitFor()
        const strategy = page.getByRole('group', { name: '流程与策略查阅方式' })
        const showDrafts = () => strategy.getByRole('button', { name: /^策略草案/u }).click()
        assert.equal(await flows.locator('tbody tr').count(), 6)
        const flowBox = await flows.boundingBox()
        await showDrafts()
        await drafts.waitFor()
        assert.equal(await flows.count(), 0)
        assert.equal(await drafts.locator('tbody tr').count(), 3)
        await drafts.getByText('条件：必需节点完成后', { exact: true }).waitFor()
        await drafts.getByText('结果：需要业务规则评审', { exact: true }).waitFor()
        assert.doesNotMatch(await drafts.innerText(), /preview_only|close_policy/u)
        assert.equal(await fields.count(), 0)
        const draftBox = await drafts.boundingBox()
        assert(Math.max(flowBox.y + flowBox.height, draftBox.y + draftBox.height) <= page.viewportSize().height, '每张清单切换后均在桌面首屏完整可读')
        await strategy.getByRole('button', { name: /^发布候选流程/u }).click()
        assert.equal(await drafts.count(), 0)
        const sales = flows.getByRole('row').filter({ hasText: '销售订单受理（审批 + 工程 + PMC）' })
        await sales.click()
        const flowDialog = page.getByRole('dialog', { name: '销售订单受理（审批 + 工程 + PMC）', exact: true })
        const definition = flowDialog.getByRole('link', { name: '查看审批流程', exact: true })
        await definition.waitFor()
        assert.equal(await flowDialog.getByRole('table', { name: '审批流程节点合同' }).count(), 0)
        await definition.click()
        await page.waitForURL((url) => url.searchParams.get('view') === 'processes' &&
          url.searchParams.get('process') === 'sales_order_acceptance/approval_engineering_pmc')
        const reviewGraph = page.locator('.erp-dev-flow-process-definition [data-notation="bpmn"] svg.erp-task-pool')
        await reviewGraph.waitFor()
        assert.doesNotMatch(await reviewGraph.textContent(), /engineering_data|order_review/u)
        await page.goBack()
        await definition.waitFor()
        await page.waitForFunction((link) => document.activeElement === link, await definition.elementHandle())
        const selectionTrace = customerPackageTraceForItem('runtimeProcessSelections', 0)
        assert.equal(selectionTrace.path, 'compiled_snapshot.runtimeProcessSelections[0]')
        await flowDialog.getByText(selectionTrace.use, { exact: true }).waitFor()
        await flowDialog.getByText('发布 JSON', { exact: true }).waitFor()
        assert.doesNotMatch(await sales.innerText(), /approval_engineering_pmc|sales_order_acceptance/u)
        assert.match(await flowDialog.innerText(), /approval_engineering_pmc/u)
        await flowDialog.getByText('sales_order_acceptance', { exact: true }).waitFor()
        await flowDialog.getByText('sales_order', { exact: true }).waitFor()
        assert.equal(await flowDialog.locator('pre').count(), 0, '配置用途直接查阅，避免显示原始配置')
        await flowDialog.getByRole('button', { name: '关闭详情' }).press('Escape')
        await flowDialog.waitFor({ state: 'hidden' })
        await page.waitForFunction((trigger) => document.activeElement === trigger, await sales.elementHandle())
        await showDrafts()
        await drafts.getByRole('row').filter({ hasText: '关闭策略' }).click()
        const policyDialog = page.getByRole('dialog', { name: '关闭策略', exact: true })
        await policyDialog.getByText('仅预览 · 不执行', { exact: true }).waitFor()
        await policyDialog.getByText('close_policy · preview_only', { exact: true }).waitFor()
        await policyDialog.getByRole('button', { name: '条件：必需节点完成后', exact: true }).waitFor()
        await policyDialog.getByRole('button', { name: '结果：需要业务规则评审', exact: true }).waitFor()
        const policyTrace = customerPackageTraceForItem('processPolicies', 2)
        assert.equal(policyTrace.path, 'compiled_snapshot.policyCatalog.process_policies[2]')
        await policyDialog.getByText(policyTrace.use, { exact: true }).waitFor()
        await policyDialog.getByText('发布 JSON · 仅评审', { exact: true }).waitFor()
        await policyDialog.getByRole('button', { name: '关闭详情' }).click()
        await policyDialog.waitFor({ state: 'hidden' })
        await review.getByRole('button', { name: '其他草案与通用审批规则' }).click()
        const approvals = page.getByRole('dialog', { name: '其他流程草案与审批规则', exact: true })
        const policy = approvals.getByRole('region', { name: '销售与采购订单审批', exact: true })
        const graph = policy.locator('[data-mermaid-status="rendered"] .erp-markdown-mermaid__canvas > svg')
        await graph.waitFor()
        assert.match(await graph.textContent(), /人工审批/u)
        assert.match(await graph.textContent(), /按规则免审/u)
        assert.equal(await policy.getByRole('link', { name: /审批责任/u }).getAttribute('href'), '/erp/system/permissions?tab=approvals')
        await closeDialog(approvals)
        await nav.getByRole('tab', { name: '扩展与 SDK 边界', exact: true }).click()
        await page.getByRole('button', { name: '本包扩展登记', exact: true }).click()
        await page.getByText('暂无扩展登记', { exact: true }).waitFor()
        await page.getByText(/当前没有运行时扩展能力.*具体需求/u).waitFor()
        assert.equal(await page.getByText('extensionPoints: []', { exact: true }).count(), 0)
        assert.equal(await page.getByRole('table', { name: '客户包声明' }).count(), 0)
        assert.equal(await page.getByRole('combobox', { name: '比较基线' }).count(), 0)
        await page.goBack()
        await sections.getByRole('tab', { name: '流程与策略', selected: true }).waitFor()
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
        await sections.getByRole('tab', { name: '配置字段', exact: true, selected: true }).waitFor()
        const previewButton = page.getByRole('button', { name: '界面预览', exact: true })
        await previewButton.waitFor()
        assert.equal(await overrides.isChecked(), false, '换页签后保留字段筛选')
        await page.getByRole('button', { name: '校验与来源', exact: true }).click()
        const validation = page.getByRole('dialog', { name: '校验与来源', exact: true })
        await validation.getByRole('table', { name: '配置校验明细' }).waitFor()
        const guide = validation.getByRole('region', { name: '配置字段说明', exact: true })
        const moduleFields = guide.getByRole('table', { name: '模块运行设置', exact: true })
        const fieldTrace = moduleFields.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^运行状态/u }) })
          .getByRole('region', { name: '配置用途与去向' })
        const stateField = customerPackageFieldGuide.find(({ label }) => label === '模块运行设置').fields.find(({ path }) => path === 'moduleStates[].state')
        assert.equal(stateField.trace.path, 'module_states[].state')
        await fieldTrace.getByText('发布 JSON', { exact: true }).waitFor()
        await fieldTrace.getByText(stateField.trace.use, { exact: true }).waitFor()
        assert.doesNotMatch(await fieldTrace.innerText(), /config\/customers|customerPackage\.mjs|manifest\.json/u)
        assert.equal(await validation.getByRole('heading', { name: '预检来源路径', exact: true }).count(), 0)
        await guide.getByRole('button', { name: /^配置字段分类：/u }).click()
        await page.getByRole('dialog', { name: '选择配置字段分类' }).getByRole('button', { name: '列表与导出字段', exact: true }).click()
        const reason = guide.getByRole('table', { name: '列表与导出字段', exact: true }).getByRole('row')
          .filter({ has: page.getByRole('rowheader', { name: /^原因/u }) })
        await reason.getByRole('region', { name: '配置用途与去向' }).getByText('不进入发布清单', { exact: true }).waitFor()
        await closeDialog(validation)
        await previewButton.click()
        const preview = page.getByRole('dialog', { name: '界面预览', exact: true })
        const categories = preview.getByRole('tablist', { name: '界面预览分类' })
        await categories.getByRole('tab').last().waitFor()
        assert.equal(await categories.getByRole('tab').count(), 4)
        const menu = preview.getByRole('table', { name: '菜单分组与页面', exact: true })
        await menu.locator('tbody tr').first().waitFor()
        assert.equal(await menu.locator('tbody tr:visible').count(), 13)
        const expectedItems = yoyoosunMenuConfig.desktopMenu.sections.flatMap(({ items }) => items)
        assert.equal(await menu.locator('li:visible').count(), expectedItems.length)
        const menuKeys = preview.getByRole('checkbox', { name: '显示菜单代码', exact: true })
        await preview.getByRole('button', { name: '查看菜单代码说明', exact: true }).click()
        await helpPopup.getByText('global-dashboard', { exact: true }).waitFor()
        assert.equal(await menuKeys.isChecked(), false)
        await page.keyboard.press('Escape')
        await helpPopup.waitFor({ state: 'hidden' })
        assert.equal(await preview.isVisible(), true)
        await menuKeys.check()
        await menu.getByText('global-dashboard', { exact: true }).waitFor()
        assert.deepEqual(await menu.locator('li code').allTextContents(), expectedItems)
        await menuKeys.uncheck()
        assert.equal(await menu.locator('code').count(), 0)
        for (const [name, count] of [['字段显示候选', 12], ['编号规则候选', 5], ['打印模板清单', 5]]) {
          await categories.getByRole('tab', { name: new RegExp(name.slice(0, 4), 'u') }).click()
          await preview.getByRole('table', { name, exact: true }).waitFor()
          assert.equal(await preview.getByRole('table').count(), 1)
          assert.equal(await preview.getByRole('table', { name, exact: true }).locator('tbody tr:visible').count(), count)
        }
        const printRow = preview.getByRole('table', { name: '打印模板清单' }).getByTitle('加工合同字段依据', { exact: true })
        await printRow.click()
        const printDetails = page.getByRole('dialog', { name: '打印模板字段依据', exact: true })
        await printDetails.getByRole('region', { name: '加工合同字段依据', exact: true }).waitFor()
        await printDetails.getByRole('button', { name: '关闭', exact: true }).click()
        await printDetails.waitFor({ state: 'hidden' })
        await closeDialog(preview)

        await verifySlidingMotion(page, assert, '[aria-label="配置核对内容"]', 4)
        await validationPanel.waitFor()
        assert.equal(await sections.count(), 1)
        assert.equal(await validationTab.getAttribute('aria-selected'), 'true')
        assert.equal(await validationPanel.getByRole('tab').count(), 0)
        assert.equal(await fields.count(), 0)
        const runButton = validationPanel.getByRole('button', { name: '运行样本试跑', exact: true })
        assert.equal(await runButton.count(), 0)
        await page.getByText('操作历史暂不可读', { exact: true }).waitFor()
        assert.equal(operationReads, 1, '读取失败后等待主动重读')
        await page.getByRole('button', { name: '重试读取', exact: true }).click()
        await page.getByRole('button', { name: '样本试跑', exact: true }).click()
        const reportButton = validationPanel.getByRole('button', { name: '查看上次报告', exact: true })
        await reportButton.waitFor()
        assert.equal(operationReads, 2)
        const reportBox = await reportButton.boundingBox()
        const resultBox = await validationPanel.locator('.erp-dev-customer-dry-run-result').boundingBox()
        assert(reportBox && resultBox && reportBox.width < resultBox.width / 2, '报告入口应随内容取宽')
        await reportButton.click()
        const report = page.getByRole('dialog', { name: '上次样本试跑报告', exact: true })
        await report.getByText('阻塞 1 / 延后 0 / 复核 0', { exact: true }).waitFor()
        assert.doesNotMatch(await report.innerText(), /output\/customer-import|report\.json/u)
        assert.equal(await report.locator('dt').filter({ hasText: '禁止自动导入' }).locator('..').locator('dd')
          .innerText(), '0')
        assert.equal(await report.locator('dt').filter({ hasText: '阻塞项' }).locator('..').locator('dd')
          .innerText(), '1')
        assert.equal(await report.locator('.ant-typography-copy').count(), 0)
        await closeDialog(report)
        assert.equal(configWrites, 0, '查阅报告不重复试跑')
        await verifySlidingMotion(page, assert, '[aria-label="配置核对内容"]', 1, true)
        await fields.waitFor()
        assert.equal(await overrides.isChecked(), false)
        await validationTab.click()
        await page.getByRole('button', { name: '样本试跑', exact: true }).click()
        await reportButton.waitFor()
        assert.equal(configWrites, 0, '切回本地验证不触发写入')
        await page.setViewportSize({ width: 390, height: 844 })
        await assertNoHorizontalOverflow(page, '本地验证 390px')
        await page.setViewportSize({ width: 1440, height: 900 })

        await page.goto(new URL('/__dev/customer-config?customer=yoyoosun&view=import&action=test-apply', page.url()).href)
        await validationPanel.waitFor()
        await page.getByRole('region', { name: '配置生效核对', exact: true }).waitFor()
        await page.waitForURL((url) => !url.searchParams.has('action'))
        assert.equal(configWrites, 0)
        assert.equal(await page.getByRole('button', { name: '应用本地配置', exact: true }).count(), 0)
        await sections.getByRole('tab', { name: '发布交接', exact: true }).click()
        await verifyDevStaticGuidance(page, { title: '发布依据与执行要求', narrowWidth: 1024 })
        const batchSelect = page.getByRole('combobox', { name: '选择发布证据批次' })
        const releasePath = page.getByRole('table', { name: '发布检查与交接路径', exact: true })
        const executor = page.getByRole('button', { name: '复制已检查清单的计划命令', exact: true })
        assert.equal(await executor.count(), 0)
        await batchSelect.press('ArrowDown')
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText('review-a', { exact: true }).click()
        await chooseSelectOption(page.getByRole('combobox', { name: '选择发布目标', exact: true }), { label: 'demo 环境' })
        await page.getByText('历史检查 · 当时通过', { exact: true }).waitFor()
        assert.match(await releasePath.innerText(), /仅有历史记录.*需目标读回/su)
        assert.equal(await executor.count(), 0, '历史成功不能开放当前执行器输入')
        assert.equal(await page.getByRole('button', { name: /检查发布条件/u }).count(), 0)
        // 目标下拉关闭后用鼠标打开批次，命中可见选项，避开虚拟列表的辅助读屏副本。
        await page.locator('.ant-select').filter({ has: batchSelect }).locator('.ant-select-selector').click()
        await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText(LONG_RELEASE_BATCH, { exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('release') === LONG_RELEASE_BATCH)
        assert.equal(await executor.count(), 0, '切换批次必须使上一批次的成功失效')
        await page.getByText('历史检查 · 当时受阻', { exact: true }).waitFor()
        await page.getByText('缺少发布证据 10', { exact: true }).waitFor()
        assert.equal(await page.getByText('历史检查 · 当时通过', { exact: true }).count(), 0)
        assert.equal(configWrites, 0)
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
        assert.equal(await sections.getByRole('tab', { name: /^发布交接/u }).getAttribute('aria-selected'), 'true')
        assert.equal(await page.getByText(/未登记客户配置包：unregistered-customer/u).count(), 0)
        await sections.getByRole('tab', { name: '配置字段', exact: true }).click()
        await chooseSelectOption(customerSelector, { label: '标准样例毛绒制造有限公司（工程参考）' })
        await page.waitForURL((url) => url.searchParams.get('customer') === 'reference-customer')
        const vendorField = fields.getByRole('row').filter({ hasText: 'supplier_type' })
        await vendorField.getByText('false', { exact: true }).waitFor()
        assert.match(await vendorField.innerText(), /suppliers.default/u)
        await page.getByRole('button', { name: '界面预览', exact: true }).click()
        await preview.getByRole('heading', { name: '标准样例毛绒制造有限公司（工程参考）', exact: true }).waitFor()
        await closeDialog(preview)
        await sections.getByRole('tab', { name: '流程与策略', exact: true }).click()
        await flows.getByRole('row').filter({ hasText: '销售订单受理' }).click()
        const referenceFlow = page.getByRole('dialog', { name: /销售订单受理/u })
        await referenceFlow.getByText('approval_pmc', { exact: true }).waitFor()
        await referenceFlow.getByRole('button', { name: '关闭详情' }).click()
        await referenceFlow.waitFor({ state: 'hidden' })
        assert.equal(await flows.locator('tbody tr').count(), 1)
        await showDrafts()
        await review.getByText('暂无流程策略草案', { exact: true }).waitFor()
        await page.reload()
        await sections.getByRole('tab', { name: '流程与策略', exact: true, selected: true }).waitFor()
        await nav.getByRole('tab', { name: '扩展与 SDK 边界', exact: true }).click()
        await page.getByRole('button', { name: '本包扩展登记', exact: true }).click()
        await page.getByText('暂无扩展登记', { exact: true }).waitFor()
        await nav.getByRole('tab', { name: '配置差异与影响', exact: true }).click()
        await sections.getByRole('tab', { name: '流程与策略', selected: true }).waitFor()
        await validationTab.click()
        await page.getByRole('button', { name: '样本试跑', exact: true }).click()
        await validationPanel.getByText('暂无样本试跑回执', { exact: true }).waitFor()
        assert.equal(await runButton.count(), 0)
        assert.equal(await validationPanel.getByRole('button', { name: /查看.*报告/u }).count(), 0)
        await sections.getByRole('tab', { name: '发布交接', exact: true }).click()
        assert.equal(await executor.count(), 0)
        assert.equal(await page.getByRole('button', { name: /检查发布条件/u }).count(), 0)
        await nav.getByRole('tab', { name: '扩展与 SDK 边界', exact: true }).click()
        await nav.getByRole('tab', { name: '扩展与 SDK 边界', exact: true, selected: true }).waitFor()
        await nav.getByRole('tab', { name: '配置差异与影响', exact: true }).click()
        await sections.getByRole('tab', { name: '发布交接', selected: true }).waitFor()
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
        await locationHelpAboveTable.getByText('配置字段键', { exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: locationHelpName, exact: true }).count(), 1)
        await locationHelpAboveTable.click()
        await locationPopup.getByText('moduleKey = production_orders', { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await locationPopup.waitFor({ state: 'hidden' })
        const compactLocation = fields.getByRole('row').filter({ hasText: 'supplier_type' }).locator(locationCellSelector)
        const compactLocationLayout = await compactLocation.evaluate((cell) => {
          const row = cell.closest('tr')
          const outer = row.getBoundingClientRect()
          const heading = row.querySelector('th').getBoundingClientRect()
          const key = cell.getBoundingClientRect()
          return {
            insets: [heading.left - outer.left, outer.right - heading.right, key.left - outer.left, outer.right - key.right],
            below: key.top >= heading.bottom,
            caption: getComputedStyle(cell, '::before').content,
          }
        })
        assert(compactLocationLayout.below, '窄屏配置字段键位于字段名称下方')
        assert(compactLocationLayout.insets.every((n) => Math.abs(n - 12) <= 1), '字段名称和字段键各占一行，两侧只留一层间距')
        assert.equal(compactLocationLayout.caption, '"配置字段键"')
        await assertNoHorizontalOverflow(page, '工程参考客户包 390px')
        await page.setViewportSize({ width: 1440, height: 900 })
        await fieldHelpInHeader.waitFor()
        assert.equal(await fieldHelp.count(), 1)
        assert.equal(await overrides.isChecked(), filterBeforeResize)
      },
    },
    {
      name: 'dev-database-migration-history-desktop',
      path: '/__dev/database-migration?view=history',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        const fixture = await installDatabaseMigrationFixture(page)
        fixture.operation.plan.execution = 'automatic'
        fixture.operation.status = 'passed'
        fixture.operation.confirmationPrompt = null
        fixture.operation.message = '数据库升级、读回和本地后端重启均已完成'
        fixture.summary.operations = [fixture.operation]
      },
      verify: async (page) => {
        const receipt = page.getByRole('dialog', { name: '数据库迁移操作记录', exact: true })
        const history = page.getByRole('tabpanel', { name: '操作记录', exact: true })
        const row = history.getByRole('table', { name: '数据库迁移操作记录' }).getByRole('row').filter({ hasText: '数据库升级' })
        await row.waitFor()
        await row.getByText(/自动升级 · .* → .*（计划 1 条）/u).waitFor()
        const historyTab = page.locator('[data-workbench-area="operations"]').getByRole('tab', { name: '操作记录', selected: true })
        assert.equal(await historyTab.getAttribute('aria-controls'), await history.getAttribute('id'))
        assert.equal(await historyTab.getAttribute('id'), await history.getAttribute('aria-labelledby'))
        assert.equal(await history.getByRole('radio').count(), 0)
        assert.equal(await history.locator('[aria-label="当前操作"]').count(), 0)
        assert.equal(await row.getAttribute('title'), '查看回执')
        assert.equal(await row.getByRole('button').count(), 0)
        for (const open of [() => row.press('Enter'), () => row.getByRole('cell').first().click()]) {
          await open()
          await receipt.getByText(OPERATION_ID, { exact: true }).waitFor()
          await page.keyboard.press('Escape')
          await receipt.waitFor({ state: 'hidden' })
          assert.equal(await history.isVisible(), true)
        }
        await assertNoHorizontalOverflow(page, 'dev-database-migration-history-desktop')
      },
    },
    {
      name: 'dev-database-migration-workspace-desktop',
path: '/__dev/database-migration',
viewport: { width: 1440, height: 900 },
      expectedConsoleErrorPatterns: [/Failed to load resource:.*503/u],
      beforeNavigate: async (page) => {
        migration = migrationFixture()
        migration.summary.tools.status = 'blocked'
        migration.summary.tools.checks[1] = { key: 'atlas', label: 'Atlas', status: 'blocked', message: '迁移工具暂不可用，请先修复工具' }
        await installMigrationRoutes(page, migration)
      },
      verify: async (page) => {
        await expectHeading(page, '交付核对')
        const header = page.locator('.erp-dev-page-header')
        await header.getByRole('tab', { name: '开发库迁移（本机）', selected: true, exact: true }).waitFor()
        const migrationTabs = page.getByRole('main').getByRole('tablist', { name: '数据库迁移视图' })
        await migrationTabs.waitFor()
        assert(await migrationTabs.evaluate((el) => el.classList.contains('erp-navigation-tabs--boxed')))
        const scope = page.getByRole('region', { name: '数据库迁移范围' })
        const copyActions = header.locator('button').filter({ hasText: /复制|Codex/u })
        await scope.getByText('共享开发库', { exact: true }).waitFor()
        assert.equal(await copyActions.count(), 0)
        await scope.getByText('只读', { exact: true }).waitFor()
        await scope.getByText('待执行 1 条', { exact: true }).waitFor()
        assert.deepEqual(await scope.locator('code').allTextContents(), [migration.summary.target.currentVersion, migration.summary.target.latestVersion])
        assert.equal(await page.locator('.erp-dev-static-guidance').count(), 0, '固定说明随图查看')
        assert.equal(await page.getByRole('button', { name: '查看运行检查' }).count(), 1, '仅阻断告警提供处理入口')
        const navigationBox = await header.getByRole('tablist', { name: '交付核对视图' }).boundingBox()
        const headerBox = await header.boundingBox()
        assert(navigationBox && headerBox && navigationBox.x >= headerBox.x && navigationBox.x + navigationBox.width <= headerBox.x + headerBox.width && Math.abs(navigationBox.y + navigationBox.height / 2 - headerBox.y - headerBox.height / 2) <= 1, '迁移页签在共享页头内垂直居中且不溢出')
        const prepare = page.getByRole('button', { name: '检查并升级', exact: true })
        await page.waitForFunction(() => document.querySelector('[data-workbench-area="operations"] [role=status]')?.textContent.includes('已核对'))
        assert.equal(await prepare.count(), 0)
        await page.addInitScript((key) => { window[key] = true }, DEV_DATABASE_MIGRATION_RECOVERY_GLOBAL)
        await page.reload()
        await page.getByText('当前处于数据库迁移恢复模式', { exact: true }).waitFor()
        await prepare.waitFor()
        assert.equal(await prepare.isDisabled(), true)
        const boundaries = page.getByRole('heading', { name: '事务与恢复', exact: true })
        const diagram = page.getByRole('region', { name: '数据库完整升级流程图画布', exact: true, includeHidden: true })
        const guide = page.getByRole('region', { name: '数据库升级步骤' })
        assert.equal(await guide.getByRole('listitem').count(), 6)
        assert.equal(await guide.locator('li[data-status="guide"]').count(), 6, '没有操作记录时，所有步骤只作示意')
        assert.equal(await boundaries.isVisible(), true)
        await diagram.waitFor({ state: 'visible' })
        const viewer = page.locator('[data-mermaid-status]').filter({ has: diagram })
        await diagram.locator('svg.flowchart .nodes g.node text').first().waitFor()
        assert.equal(await viewer.getAttribute('data-mermaid-detailed'), 'true')
        assert.equal(await viewer.getAttribute('data-mermaid-html-labels'), 'false')
        assert.equal(await diagram.locator('.edgeLabel rect.background').first().evaluate((node) => getComputedStyle(node).opacity), '1')
        await assertMermaidEdgeLabelContrast(viewer, assert)
        await verifySlidingMotion(page, assert, '.erp-dev-delivery-taskbar', 1)
        await page.getByRole('table', { name: '数据库迁移运行检查' }).getByText('迁移工具暂不可用，请先修复工具', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, 'dev-migration-tools-blocked')
        migration.summary.tools.status = 'ready'
        migration.summary.tools.checks[1] = { key: 'atlas', label: 'Atlas', status: 'passed', message: '已就绪' }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        assert.equal(await prepare.isVisible(), false, '运行检查不重复提供迁移准备动作')
        await verifySlidingMotion(page, assert, '.erp-dev-delivery-taskbar', 0, true)
        await prepare.waitFor({ state: 'visible' })
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === '检查并升级' && !button.disabled))
        await page.getByText('常规变更通过恢复演练后自动升级并重启。涉及数据风险时先审查计划。', { exact: true }).waitFor()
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
        await page.getByText('升级计划已准备，等待确认', { exact: true }).waitFor()
        await confirm.waitFor({ state: 'visible' })
        assert.equal(await page.getByRole('button', { name: '查看当前操作', exact: true }).count(), 0)
        const path = page.getByRole('region', { name: '数据库升级步骤' })
        assert.equal(await path.getByRole('listitem').count(), 6)
        await page.setViewportSize({ width: 1100, height: 900 })
        const alignment = await path.locator('li').evaluateAll((items) => items.map((item) => {
          const icon = item.firstElementChild.getBoundingClientRect()
          const title = item.lastElementChild.getBoundingClientRect()
          return { center: icon.y + icon.height / 2, offset: Math.abs(icon.y + icon.height / 2 - title.y - title.height / 2) }
        }))
        assert(alignment.every(({ center, offset }) => offset <= 1 && Math.abs(center - alignment[0].center) <= 1), '六步在一行，标记与标题中心对齐')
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
        assert.deepEqual(migration.actions.map((action) => action.action), ['upgrade'])
        migration.summary.readyPlan = { operationId: OPERATION_ID, status: 'unverified' }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText('计划状态待核对', { exact: true }).waitFor()
        assert.equal(await confirm.isVisible(), false)
        migration.summary.readyPlan.status = 'stale'
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText('候选或目标发生变化，旧计划已失效', { exact: true }).waitFor()
        assert.equal(await confirm.isVisible(), false)
        assert.equal(await page.getByRole('button', { name: '重新检查并升级', exact: true }).isEnabled(), true)
        migration.summary.readyPlan = null
        migration.operation = { ...readyReceipt, status: 'applying', confirmationPrompt: null }
        migration.summary.operations = [migration.operation]
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByText('执行已受理，正在升级', { exact: true }).waitFor()
        assert.equal(await confirm.isVisible(), false)
        migration.operation = {
          ...migration.operation,
          status: 'not_proven',
          issues: [{ code: 'migration_outcome_unknown', severity: 'blocked', message: '尚未读到执行结果' }],
        }
        migration.summary.operations = [migration.operation]
        migration.summary.target = { ...migration.summary.target, currentVersion: migration.summary.target.latestVersion, pendingFiles: 0 }
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        const readback = page.getByRole('button', { name: '只读核对本次执行', exact: true })
        await readback.waitFor()
        assert.equal(await copyActions.count(), 0)
        assert.equal(await confirm.isVisible(), false)
        await readback.click()
        const receipt = page.getByRole('dialog', { name: '数据库迁移操作记录', exact: true })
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
        await scope.getByText(/与工作区一致/u).waitFor()
        assert.deepEqual(await scope.locator('code').allTextContents(), [migration.summary.target.currentVersion])
        assert.equal(await scope.locator('li[data-status="finish"]').count(), 0, '只有完成标记，缺少各步证据时不得打勾')
        await scope.getByRole('button', { name: '查看回执' }).click()
        await receipt.getByText(readyReceipt.plan.hash, { exact: true }).waitFor()
        await page.keyboard.press('Escape')
        await receipt.waitFor({ state: 'hidden' })
        assert.equal(await page.getByRole('button', { name: '无需迁移', exact: true }).count(), 0)
        assert.equal(await prepare.count(), 0)
        await completedPath.waitFor({ state: 'visible' })
        assert.equal(await completedPath.locator('li').count(), 6)
        assert.equal(await completedPath.isVisible(), true, '升级记录与恢复流程同时展示')
        await diagram.locator('svg').waitFor({ state: 'visible' })
        await page.getByText(/仅限登记的共享开发库.*内网只读.*不接受自定义目标/u).waitFor()
        for (const [label, check] of [
          ['提交前失败', '本次事务回滚'],
          ['提交后验证失败', '已提交的事务无法回滚'],
          ['提交结果不明', '不能假定事务已回滚'],
        ]) {
          await diagram.getByRole('button', { name: label, exact: true }).click()
          await scope.locator('figure [aria-live="polite"]').filter({ hasText: check }).waitFor()
        }
        await page.setViewportSize({ width: 1100, height: 900 })
        await page.locator('[data-mermaid-direction="TB"] svg.flowchart').waitFor()
        await assertNoHorizontalOverflow(page, 'dev-migration-boundaries-narrow')
        await diagram.waitFor({ state: 'visible' })
        await page.setViewportSize({ width: 1440, height: 900 })
        await completedPath.waitFor({ state: 'visible' })
        assert.equal(await page.getByRole('button', { name: '查看运行检查' }).count(), 0)
        await page.getByRole('tab', { name: '运行检查', exact: true }).click()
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
        await page.getByText(/当前保留上次结果，写操作已停用/u).waitFor()
        assert.equal(await page.getByText(/internal-migration-details/u).count(), 0)
        assert.equal(await copyActions.count(), 0)
        assert.equal(await restart.isDisabled(), true)
        await assertNoHorizontalOverflow(page, 'dev-migration-failed-refresh')
        migration.failReads = false
        migration.summary.readOnly = true
        migration.summary.boundary.automaticApply = false
        await page.reload()
        await scope.getByText('只读', { exact: true }).waitFor()
        await scope.getByText(/迁移已完成，服务尚未恢复/u).waitFor()
        assert.equal(await page.getByRole('tab', { name: '数据库升级', exact: true }).getAttribute('aria-selected'), 'true')
        assert.equal(await restart.isVisible(), false)
        assert.deepEqual(migration.actions.map((action) => action.action), ['upgrade'])
      },
    },
  ]
}
