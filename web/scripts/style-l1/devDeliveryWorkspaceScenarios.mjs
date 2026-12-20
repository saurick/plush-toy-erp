import { verifyReadingDivider } from './splitDividerAssertions.mjs'
import { yoyoosunMenuConfig } from '../../../config/customers/yoyoosun/menuConfig.mjs'
import { customerPackageFieldGuide } from '../../../config/schemas/customerPackageFieldGuide.mjs'
import { customerPackageTraceForItem } from '../../../config/schemas/customerPackageFieldTrace.mjs'
import { validateDatabaseMigrationSummary } from '../../src/dev-workbench/config/devDatabaseMigration.mjs'
import { DEV_DATABASE_MIGRATION_RECOVERY_GLOBAL } from '../../src/dev-workbench/config/devRuntimeRecovery.mjs'
import { installDataPreparationContractFailureRoute, installDeliverySummaryRoute } from './devVersionCenterScenarios.mjs'
import { erpPreviewExpectedConsoleErrors } from './devERPDesignPreviewScenarios.mjs'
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
          ['客户配置', '/__dev/customer-config', '对照与证据'],
          ['客户配置', '/__dev/customer-config?view=import', '配置预检与本地验证'],
          ['客户配置', '/__dev/customer-config?view=import&action=release', '发布交接清单'],
          ['交付实施', '/__dev/delivery', '交付状态'],
          ['版本与环境', '/__dev/database-migration', '共享开发库'],
          ['版本与环境', '/__dev/version-center/guide', '章节目录'],
          ['版本与环境', '/__dev/version-center', '当前候选与目标'],
          ['版本与环境', '/__dev/version-center?view=overview', '发布状态摘要', 'table'],
          ['版本与环境', '/__dev/testing?view=server&section=targets', '环境读回'],
          ['安全与恢复', '/__dev/drill-recovery', '安全检查'],
          ['安全与恢复', '/__dev/drill-recovery?view=drills', '当前演练建议'],
          ['安全与恢复', '/__dev/drill-recovery?view=backups', '备份保留记录'],
        ]
        const measured = []
        const navigate = (path) => page.goto(new URL(path, origin).href)
        for (const [menu, path, task, role = 'heading'] of views) {
          await page.setViewportSize({ width: 1920, height: 818 })
          await navigate(path)
          const entry = page.getByRole(role, { name: task, exact: true })
          await entry.waitFor()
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
        assert.equal(measured.length, 13)
        console.info(`[style:l1] delivery primary view y=${JSON.stringify(measured)}`)

        await page.setViewportSize({ width: 1440, height: 900 })
        await navigate('/__dev/customer-config?view=import&action=test-apply')
        await page.waitForURL((url) => !url.searchParams.has('action'))
        const effective = page.getByRole('region', { name: '配置生效核对', exact: true })
        await effective.getByText(/在流程与策略查看当前登录环境的配置版本/u).waitFor()
        assert.equal(await effective.locator('details,button').count(), 0)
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

        await navigate('/__dev/delivery?target=production-133&customer=yoyoosun')
        const deliveryViews = page.getByRole('tablist', { name: '交付核对视图', exact: true })
        await deliveryViews.getByRole('tab', { name: '数据库迁移', exact: true }).click()
        assert.equal(new URL(page.url()).search, '', '迁移工具不接收交付目标或客户范围')
        const migrationViews = page.getByRole('tablist', { name: '数据库迁移视图' })
        await migrationViews.getByRole('tab', { name: '运行检查', exact: true }).click()
        await page.locator('#dev-migration-panel-runtime').waitFor()
        await deliveryViews.getByRole('tab', { name: '数据库迁移', selected: true }).waitFor()
        await page.reload()
        await migrationViews.getByRole('tab', { name: '运行检查', selected: true }).waitFor()
        await deliveryViews.getByRole('tab', { name: '数据库迁移', selected: true }).waitFor()
        await migrationViews.getByRole('tab', { name: '操作记录', exact: true }).click()
        await page.locator('#dev-migration-panel-history').waitFor()
        await migrationViews.getByRole('tab', { name: '数据库升级', exact: true }).click()
        await page.getByRole('button', { name: '事务与恢复', exact: true }).click()
        await page.getByRole('region', { name: '数据库完整升级流程图画布', exact: true }).locator('svg.flowchart').waitFor()

        await navigate('/__dev/version-center/guide')
        const guide = page.getByRole('navigation', { name: '发布指引章节目录', exact: true })
        await verifyReadingDivider(page, '调整发布指引目录宽度')
        await guide.locator('a[href="#dev-version-guide-ci"]').click()
        await page.waitForURL((url) => url.hash.startsWith('#dev-version-guide-ci'))
        await page.getByRole('heading', { name: '交付核验入口', exact: true }).waitFor()
        const manualLinks = page.getByRole('navigation', { name: '发布顺序相关入口', exact: true })
        assert.deepEqual(await manualLinks.getByRole('link').allTextContents(), ['版本与部署', '候选资格', '数据库迁移', '环境核验', '安全与恢复'])
        assert.match(await manualLinks.getByRole('link', { name: '环境核验', exact: true }).getAttribute('href'), /^\/__dev\/testing\?view=server&section=targets&customer=yoyoosun$/u)

        await navigate('/__dev/version-center/guide?target=customer-test-133&customer=yoyoosun#dev-version-guide-conditions-title')
        await page.getByRole('group', { name: '发布判断分支' }).waitFor()
        assert.equal(await manualLinks.getByRole('link', { name: '环境核验', exact: true }).getAttribute('href'), '/__dev/testing?view=server&section=targets&target=customer-test-133&customer=yoyoosun')

        await navigate('/__dev/version-center?view=history')
        await page.getByRole('tab', { name: '发布记录', selected: true }).waitFor()
        assert.equal(await page.getByRole('tablist', { name: '耗时与记录内容' }).count(), 0)
        await page.getByRole('search', { name: '筛选发布与部署记录', exact: true }).waitFor()

        await navigate('/__dev/testing?view=server&section=targets')
        assert.equal(await page.getByRole('link', { name: '查看网络架构与故障推演' }).getAttribute('href'), '/__dev/infrastructure')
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
        await page.goBack()
        await page.waitForURL(versionUrl)
        await topology.locator('.erp-workbench-object__name').filter({ hasText: /^手机岗位端$/u }).waitFor()
        await topology.getByRole('button', { name: '分栏', exact: true }).click()
        await topology.locator('.erp-workbench-facts').getByText('手机岗位端', { exact: true }).waitFor()
      },
    },
    {
      name: 'dev-recovery-menu-navigation-desktop',
      expectedConsoleErrorPatterns: erpPreviewExpectedConsoleErrors,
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
          if (pathname === '/__dev/ui-design') await page.frameLocator('iframe.erp-dev-erp-design-frame').locator('#root[data-erp-path]').waitFor({ state: 'attached' })
          await assertNoHorizontalOverflow(page, `recovery-${label}`)
          await nav.getByRole('link', { name: label, exact: true }).click()
          assert.equal(new URL(page.url()).pathname, pathname)
          assert.equal(await nav.getAttribute('aria-busy'), null)
        }
        await page.goBack()
        await expectHeading(page, '设计与组件')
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
        checklistEvidence = { refresh: null, fail: false, qualityReads: 0 }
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
        assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['交付概览', '环境核验', '数据库迁移'])
        const sidebar = page.getByRole('navigation', { name: '开发页面导航' })
        assert.deepEqual(await sidebar.getByRole('group', { name: '交付实施工作入口' }).getByRole('link').allTextContents(), ['交付核对', '客户配置', '版本与发布', '安全与恢复'])
        assert.equal(await page.getByRole('button', { name: /生成发布制品|清空并重建|新建草稿/ }).count(), 0)
        const graph = checklistRegion.getByRole('group', { name: '交付状态', exact: true })
        await graph.getByRole('button').first().waitFor()
        assert.equal(await graph.getByRole('button').count(), 7)
        assert.equal(await checklist.count(), 0)
        await graph.locator('[data-station="recovery"]').click()
        const drill = checklistRegion.getByRole('link', { name: '恢复演练', exact: true })
        await drill.waitFor()
        assert.match(await drill.getAttribute('href'), /target=demo-133/u)
        await page.getByText('明细表', { exact: true }).click()
        const checklistRow = (name) => checklist.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
        const settled = () => checklistRegion.and(page.locator('[aria-busy="false"]')).waitFor()
        const candidate = checklistRow('固定版本与制品')
        await candidate.getByText('已核验', { exact: true }).waitFor()
        await settled()
        const checklistUrl = page.url()
        assert.equal(checklistEvidence.qualityReads, 0)
        assert.equal(await checklistRow('质量门禁').count(), 0)
        await checklistRow('数据结构与迁移').getByRole('link', { name: '目标库回执', exact: true }).click()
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
        assert.equal(checklistEvidence.qualityReads, 0)
        assert.deepEqual(await checklist.getByRole('columnheader').allTextContents(), ['核对项', '状态', '现有证据', '详情'])
        assert.deepEqual(await checklist.getByRole('rowheader').allTextContents(), [
          '客户配置', '固定版本与制品', '数据结构与迁移', '目标环境', '备份与恢复', '发布回执',
        ])
        const versions = checklistRegion.getByLabel('目标与版本', { exact: true })
        assert.match(await checklistRegion.getByRole('table', { name: '交付状态' }).innerText(), /固定候选\s*2026\.08\.08-14/u)
        assert.match(await versions.innerText(), /独立签收\s*需另行核对/u)
        assert.equal(await checklistRegion.getByRole('link', { name: '安全与恢复', exact: true }).getAttribute('href'), '/__dev/drill-recovery?target=demo-133&customer=yoyoosun')
        const candidateCells = candidate.getByRole('cell')
        assert.equal(await candidateCells.nth(0).innerText(), '已核验')
        assert.match(await candidateCells.nth(1).innerText(), /^固定候选 2026\.08\.08-14 · 七项制品/u)
        assert.equal(await candidateCells.nth(2).getByRole('link').getAttribute('href'), '/__dev/version-center?view=overview&target=demo-133&customer=yoyoosun')
        for (const [label, href] of [
          ['配置与差异', '/__dev/customer-config?target=demo-133&customer=yoyoosun'],
          ['环境核验', '/__dev/testing?view=server&section=targets&target=demo-133&customer=yoyoosun'],
          ['网络架构', '/__dev/infrastructure'],
          ['恢复核验示例', '/__dev/infrastructure?view=recovery'],
          ['发布判断', '/__dev/version-center/guide?target=demo-133&customer=yoyoosun#dev-version-guide-conditions-title'],
          ['恢复演练', '/__dev/drill-recovery?view=drills&drill=backup-restore-isolated&target=demo-133&customer=yoyoosun'],
          ['操作记录', '/__dev/version-center?view=history&target=demo-133&customer=yoyoosun'],
        ]) {
          assert.equal(await checklist.getByRole('link', { name: label, exact: true }).getAttribute('href'), href)
        }
        await page.setViewportSize({ width: 1024, height: 768 })
        await assertNoHorizontalOverflow(page, 'dev-delivery-narrow-desktop')
        await page.setViewportSize({ width: 1280, height: 720 })
        const configReads = []
        page.on('request', (request) => {
          if (/\/api\/customer-config\/(operations|release-batches)/u.test(request.url())) configReads.push(request.url())
        })
        await checklist.getByRole('link', { name: '配置与差异', exact: true }).click()
        await expectHeading(page, '客户配置')
        assert.equal(await page.getByRole('button', { name: '从模板新建草稿' }).count(), 0)
        await page.getByRole('region', { name: '对照与证据', exact: true }).waitFor()
        assert.deepEqual(configReads, [], '只查配置与差异时不读取操作历史或发布批次')
        await sidebar.getByRole('link', { name: '交付实施', exact: true }).click()
        await page.getByText('明细表', { exact: true }).click()
        await checklist.waitFor()
        await sidebar.getByRole('link', { name: '版本与发布', exact: true }).click()
        await page.getByRole('tab', { name: '候选资格', selected: true }).waitFor()
        await page.getByRole('tab', { name: '发布记录', exact: true }).click()
        await page.getByRole('search', { name: '筛选发布与部署记录', exact: true }).waitFor()
        assert.equal(await page.getByRole('button', { name: '生成发布制品' }).count(), 0)
        await sidebar.getByRole('link', { name: '交付核对', exact: true }).click()
        await page.getByText('明细表', { exact: true }).click()
        await checklist.waitFor()
        await checklistRegion.getByRole('link', { name: '安全与恢复', exact: true }).click()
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
      name: 'dev-customer-config-declarations',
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
        const table = panel.getByRole('table', { name: '客户包声明', exact: true })
        const search = panel.getByRole('textbox', { name: '搜索配置声明', exact: true })
        const sourceFilter = panel.getByRole('combobox', { name: '配置来源', exact: true })
        const filter = page.getByRole('checkbox', { name: '只看客户单独设置', exact: true })
        await filter.click()
        await page.waitForURL((url) => url.searchParams.get('fieldScope') === 'all')
        await trigger.click()
        await table.waitFor()
        assert.equal(new URL(page.url()).searchParams.get('detail'), 'export')
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['配置字段', '记录条件', '声明值', '字段含义'])
        assert.equal(await panel.locator('pre').count(), 0)
        assert.equal(await panel.getByRole('button', { name: /下载 JSON|定位 JSONC/u }).count(), 0)
        await panel.getByRole('button', { name: '下一页', exact: true }).click()
        await search.fill('buyerCompany')
        await search.press('Enter')
        const processingBuyer = table.getByRole('row').filter({ hasText: 'templateKey = processing-contract' })
        await processingBuyer.getByText('"永绅"', { exact: true }).waitFor()
        await processingBuyer.getByText('加工合同 · 买方 / 委托方名称', { exact: true }).waitFor()
        await chooseSelectOption(sourceFilter, { label: '客户菜单配置' })
        await panel.getByText('没有匹配的配置字段', { exact: true }).waitFor()
        await panel.getByRole('button', { name: '清除筛选', exact: true }).click()
        await page.waitForFunction(() => document.querySelector('input[aria-label="搜索配置声明"]')?.value === '')
        await table.waitFor()
        assert.equal(await search.inputValue(), '')
        assert.doesNotMatch(await table.innerText(), /config\/customers|customerPackage\.mjs|menuConfig\.mjs/u)

        await page.goBack()
        await trigger.waitFor()
        await page.waitForFunction((button) => button === document.activeElement, await trigger.elementHandle())
        assert.equal(await filter.isChecked(), false)
        await trigger.click()
        const customer = page.getByRole('combobox', { name: '客户包选择' })
        await chooseSelectOption(customer, { label: '标准样例毛绒制造有限公司（工程参考）' })
        await panel.getByText('标准样例毛绒制造有限公司（工程参考）', { exact: true }).waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        assert.equal(await sourceFilter.count(), 0)
        await search.fill('supplier_type false')
        await search.press('Enter')
        await table.getByText('false', { exact: true }).waitFor()
        assert.equal(await panel.locator('pre, [aria-label^="定位 JSONC"]').count(), 0)
        await assertNoHorizontalOverflow(page, '配置声明表格 390px')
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
        const check = review.getByRole('button', { name: '重新读取生效配置', exact: true })
        const evidence = review.getByRole('link', { name: '查看本动作的校验依据', exact: true })
        assert.equal(await page.getByRole('button', { name: '生成客户包流程候选', exact: true }).count(), 0)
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
        await page.goBack()
        await evidence.waitFor()
        await page.waitForFunction(() => document.activeElement?.textContent === '查看本动作的校验依据')
        assert.equal(new URL(page.url()).searchParams.get('reviewStep'), selectedStep)
        await review.getByText('workbench-isolated-config-revision', { exact: true }).waitFor()
        await Promise.all([
          page.waitForResponse((response) => response.url().endsWith('/rpc/customer_config') &&
            response.request().postDataJSON()?.method === 'get_effective_session'),
          check.click({ timeout: 6000 }),
        ])
        await review.getByText('workbench-isolated-config-revision', { exact: true }).waitFor()
        assert.equal(await review.getByText('同版本流程', { exact: true }).count(), 0)

        await chooseSelectOption(chain, { label: '生产异常决策与执行' })
        await review.getByText('拒绝或取消后结束，不进入执行', { exact: true }).waitFor()
        await review.getByText('已生效走法与所选流程相同', { exact: true }).waitFor()
        await chooseSelectOption(branch, { label: '报废已执行，原批终止' })
        await review.getByText(/生产在制批次为“已取消”/u).waitFor()
        assert.equal(await review.getByRole('button', { name: '核对本链候选', exact: true }).count(), 0)
        await review.getByText(/已登记候选，按目标读回核对/u).first().waitFor()
        await review.getByText('已生效走法与所选流程相同', { exact: true }).waitFor()

        await chooseSelectOption(chain, { label: '采购入库的退货、调整与冲正' })
        await review.getByText(/^固定领域规则/u).waitFor()
        assert.equal(await review.getByText('候选校验', { exact: true }).count(), 0)
        await chooseSelectOption(branch, { label: '采购入库调整 · 正式冲正恢复原影响' })
        await review.getByText(/原事实引用 · 已过账采购入库/u).waitFor()
        await review.getByText(/采购入库调整为“已过账”/u).waitFor()
        assert.equal(await review.getByRole('button', { name: '核对本链候选', exact: true }).count(), 0)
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
              action: 'dry-run', status: 'passed', customerKey,
              result: {
                generatedAt, outputPath: 'output/customer-import/browser-fixture',
                reportPath: 'output/customer-import/browser-fixture/report.json',
                summary: { totalSources: 3, normalizedRows: 3, forbiddenCount: 0, blockerCount: 1, candidateCountsByAction: { create: 2 }, unresolvedCountsBySeverity: { block: 1, defer: 0, review: 0 }, canExecuteRealImport: false },
              },
            },
            ...['review-a', LONG_RELEASE_BATCH].map((releaseBatch, index) => ({
              action: 'release-readiness', status: index ? 'blocked' : 'passed', customerKey,
              result: {
                releaseBatch, deploymentTarget: 'demo-133', generatedAt, status: index ? 'blocked' : 'ready',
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
        await verifySlidingMotion(page, assert, '[aria-label="配置核对内容"]', 1)
        const review = page.getByRole('region', { name: '本包的流程与策略', exact: true })
        const flows = review.getByRole('table', { name: '发布候选流程', exact: true })
        const drafts = review.getByRole('table', { name: '流程策略草案', exact: true })
        await flows.waitFor()
        await drafts.waitFor()
        assert.equal(await flows.locator('tbody tr').count(), 6)
        assert.equal(await drafts.locator('tbody tr').count(), 3)
        await drafts.getByText('preview_only', { exact: true }).first().waitFor()
        const sales = flows.getByRole('button', { name: '查看销售订单受理（审批 + 工程 + PMC）', exact: true })
        await sales.click()
        const flowDialog = page.getByRole('dialog', { name: '销售订单受理（审批 + 工程 + PMC）', exact: true })
        const reviewGraph = flowDialog.locator('[data-mermaid-status="rendered"] .erp-markdown-mermaid__canvas > svg')
        await reviewGraph.waitFor()
        assert.doesNotMatch(await reviewGraph.textContent(), /engineering_data|order_review/u)
        const selectionTrace = customerPackageTraceForItem('runtimeProcessSelections', 0)
        assert.equal(selectionTrace.path, 'compiled_snapshot.runtimeProcessSelections[0]')
        await flowDialog.getByText(selectionTrace.use, { exact: true }).waitFor()
        await flowDialog.getByText('发布 JSON', { exact: true }).waitFor()
        assert.match(await sales.locator('xpath=ancestor::tr').innerText(), /approval_engineering_pmc/u)
        assert.equal(await flowDialog.locator('pre').count(), 0, '配置用途直接查阅，避免显示原始配置')
        await closeDialog(flowDialog)
        await page.waitForFunction((trigger) => document.activeElement === trigger, await sales.elementHandle())
        await drafts.getByRole('button', { name: '查看关闭策略', exact: true }).click()
        const policyDialog = page.getByRole('dialog', { name: '关闭策略', exact: true })
        await policyDialog.getByText('仅预览 · 不执行', { exact: true }).waitFor()
        await policyDialog.getByRole('button', { name: '条件：必需节点完成后', exact: true }).waitFor()
        await policyDialog.getByRole('button', { name: '结果：需要业务规则评审', exact: true }).waitFor()
        const policyTrace = customerPackageTraceForItem('processPolicies', 2)
        assert.equal(policyTrace.path, 'compiled_snapshot.policyCatalog.process_policies[2]')
        await policyDialog.getByText(policyTrace.use, { exact: true }).waitFor()
        await policyDialog.getByText('发布 JSON · 仅评审', { exact: true }).waitFor()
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
        await chooseSelectOption(guide.getByRole('combobox', { name: '配置字段分类' }), { label: '列表与导出字段' })
        const reason = guide.getByRole('table', { name: '列表与导出字段', exact: true }).getByRole('row')
          .filter({ has: page.getByRole('rowheader', { name: /^原因/u }) })
        await reason.getByRole('region', { name: '配置用途与去向' }).getByText('不进入发布清单', { exact: true }).waitFor()
        await closeDialog(validation)
        await previewButton.click()
        const preview = page.getByRole('dialog', { name: '界面预览', exact: true })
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
        assert.equal(await runButton.count(), 0)
        await page.getByText('操作历史暂不可读', { exact: true }).waitFor()
        assert.equal(operationReads, 1, '读取失败后等待主动重读')
        await page.getByRole('button', { name: '重试读取', exact: true }).click()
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
        assert.equal(await report.locator('dt').filter({ hasText: '禁止自动导入' }).locator('..').locator('dd').innerText(), '0')
        assert.equal(await report.locator('dt').filter({ hasText: '阻塞项' }).locator('..').locator('dd').innerText(), '1')
        assert.equal(await report.locator('.ant-typography-copy').count(), 0)
        await closeDialog(report)
        assert.equal(configWrites, 0, '查阅报告不重复试跑')
        await verifySlidingMotion(page, assert, '[aria-label="客户配置视图"]', 0, true)
        await fields.waitFor()
        assert.equal(await overrides.isChecked(), false)
        await validationTab.click()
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
        await nav.getByRole('tab', { name: '发布交接', exact: true }).click()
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
        await validationPanel.getByText('暂无样本试跑回执', { exact: true }).waitFor()
        assert.equal(await runButton.count(), 0)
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
        await locationHelpAboveTable.getByText('配置字段键', { exact: true }).waitFor()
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
        assert(compactLocationLayout.widthGap <= 1, '窄屏配置字段键独占一行')
        assert.equal(compactLocationLayout.caption, '"配置字段键"')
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
        migration.summary.tools.status = 'blocked'
        migration.summary.tools.checks[1] = { key: 'atlas', label: 'Atlas', status: 'blocked', message: '迁移工具暂不可用，请先修复工具' }
        await installMigrationRoutes(page, migration)
      },
      verify: async (page) => {
        await expectHeading(page, '交付核对')
        const header = page.locator('.erp-dev-page-header')
        await header.getByRole('tab', { name: '数据库迁移', selected: true, exact: true }).waitFor()
        await page.getByRole('main').getByRole('tablist', { name: '数据库迁移视图' }).waitFor()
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
        const prepare = page.getByRole('button', { name: '检查并准备', exact: true })
        await page.waitForFunction(() => document.querySelector('header [role=status]')?.textContent.includes('已核对'))
        assert.equal(await prepare.count(), 0)
        await page.addInitScript((key) => { window[key] = true }, DEV_DATABASE_MIGRATION_RECOVERY_GLOBAL)
        await page.reload()
        await page.getByText('当前处于数据库迁移恢复模式', { exact: true }).waitFor()
        await prepare.waitFor()
        assert.equal(await prepare.isDisabled(), true)
        const boundaries = page.getByRole('button', { name: '事务与恢复', exact: true })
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
        await page.getByText('先在隔离库验证候选版本，原库执行前确认有效计划。', { exact: true }).waitFor()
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
        await lastUpgrade.click()
        assert.equal(await completedPath.isVisible(), false, '默认展开后仍可手动收起')
        await boundaries.click()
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
        await boundaries.press('Enter')
        await diagram.waitFor({ state: 'detached' })
        await page.setViewportSize({ width: 1440, height: 900 })
        await lastUpgrade.click()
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
        assert.equal(await copyActions.count(), 0)
        assert.equal(await restart.isDisabled(), true)
        await assertNoHorizontalOverflow(page, 'dev-migration-failed-refresh')
        migration.failReads = false
        migration.summary.readOnly = true
        await page.reload()
        await scope.getByText('只读', { exact: true }).waitFor()
        await scope.getByText(/迁移已完成，服务尚未恢复/u).waitFor()
        assert.equal(await page.getByRole('tab', { name: '数据库升级', exact: true }).getAttribute('aria-selected'), 'true')
        assert.equal(await restart.isVisible(), false)
        assert.deepEqual(migration.actions.map((action) => action.action), ['prepare'])
      },
    },
  ]
}
