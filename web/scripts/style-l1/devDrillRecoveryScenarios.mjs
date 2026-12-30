import { expect } from 'playwright/test'
import { domainTools } from './devWorkspaceNavigation.mjs'
import { assertTableTopCorners } from './businessTableAssertions.mjs'
import {
  installDataPreparationContractFailureRoute,
  installSummaryRoute,
} from './devVersionCenterScenarios.mjs'
import { verifyMobileNavigationMotion as verifySlidingMotion } from './slidingMotionAssertions.mjs'

export async function installDrillRecoveryRoutes(page) {
  await installDataPreparationContractFailureRoute(page)
  const summary = await installSummaryRoute(page)
  summary.retention = {
    status: 'passed',
    generatedAt: new Date().toISOString(),
    backups: ['demo', 'test', 'erp', 'gitlab'].flatMap((environment) =>
      Array.from({ length: 52 }, (_, index) => ({
        id: `${environment}-backup-${index + 1}`,
        environment,
        name: `${environment}-backup-${index + 1}.tar`,
        location: '数据库与附件',
        sizeBytes: 42,
        createdAt: new Date(Date.UTC(2026, 7, 9, 0, 0, -index)).toISOString(),
        state: index === 0 ? 'protected' : 'retained',
        reasons: index === 0 ? ['当前或回滚版本恢复点'] : [],
      }))
    ),
  }
  return summary
}

export function createDevDrillRecoveryScenarios({
  assert,
  assertNoHorizontalOverflow,
  expectHeading,
}) {
  let initialRead
  let recoverySummary
  let backupSummary
  return [
    {
      name: 'dev-drill-recovery-backup-evidence-desktop',
      path: '/__dev/drill-recovery?view=backups&customer=yoyoosun',
      viewport: { width: 1280, height: 850 },
      beforeNavigate: async (page) => {
        const summary = await installDrillRecoveryRoutes(page)
        backupSummary = summary
        summary.recovery = {
          backupRestore: {
            schemaVersion: 'plush.backup-restore-evidence/v1',
            status: 'passed',
            target: summary.target.target,
            customer: summary.target.customer,
            environment: summary.target.trialTarget,
            releaseVersion: summary.target.remote.runtime.serverSha,
            verifiedAt: new Date().toISOString(),
            backupId: 'demo-backup-1.tar',
            reportSha256: 'c'.repeat(64),
            backupSha256: 'd'.repeat(64),
            coverage: 'database-and-attachments',
            attachmentCount: 3,
            attachmentBytes: 18,
            publicTableCount: 5,
            businessSmoke: 'passed',
            pendingFiles: 0,
            disposableCleanup: 'passed',
          },
        }
      },
      verify: async (page) => {
        assert.equal(await page.getByRole('button', { name: '核对恢复演练' }).count(), 0)
        const detail = page.getByRole('dialog')
        const evidence = page.getByRole('table', { name: '成套恢复证据' })
        const choices = page.locator('.erp-workbench-records tr[data-row-action]')
        await choices.first().click()
        await evidence.getByText(/三项核验通过/u).waitFor()
        assert.deepEqual(await evidence.locator('code').allTextContents(), Array(3).fill('demo-backup-1.tar'))
        await detail.getByRole('button', { name: '关闭' }).click()
        await detail.waitFor({ state: 'hidden' })
        await choices.nth(1).press('Enter')
        await evidence.getByText('证据不全，暂停切回').waitFor()
        await detail.getByText('该份备份没有匹配的恢复回执。').waitFor()
        assert.equal(await detail.getByText('最近证据可用').count(), 0)
        assert.equal(await evidence.locator('code').count(), 0)
        await detail.getByRole('button', { name: '关闭' }).click()
        await detail.waitFor({ state: 'hidden' })
        const original = { ...backupSummary }
        Object.assign(backupSummary, {
          status: 'partial',
          recovery: { backupRestore: null },
          issues: [{ code: 'recovery_evidence_unavailable', level: 'warning', message: '隔离恢复回执暂不可用' }],
        })
        await page.reload()
        await choices.first().click()
        await detail.getByText('隔离恢复回执暂不可用', { exact: true }).waitFor()
        assert.equal(await detail.getByText('该份备份没有匹配的恢复回执。').count(), 0)
        Object.assign(backupSummary, original)
        const receiptPath = '/__dev/drill-recovery?view=drills&drill=backup-restore-isolated&customer=yoyoosun&target='
        await page.goto(new URL(`${receiptPath}demo-133`, page.url()).href)
        await evidence.getByText(/三项核验通过/u).waitFor()
        const failRead = (route) => route.fulfill({ json: { status: 'failed' } })
        await page.route('**/__dev/api/delivery/summary', failRead)
        await page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '核验目标', exact: true }).click()
        await page.getByText('最新状态核对失败', { exact: true }).waitFor()
        await evidence.getByText('当前状态待核对，暂停切回').waitFor()
        assert.equal(await evidence.getByText(/上次读回/u).count(), 3)
        assert.equal(await evidence.locator('.ant-tag-success').count(), 0)
        await page.unroute('**/__dev/api/delivery/summary', failRead)
        await page.goto(new URL(`${receiptPath}customer-test-133`, page.url()).href)
        await evidence.getByText('证据不全，暂停切回').waitFor()
        assert.equal(await evidence.locator('code').count(), 0)
      },
    },
    {
      name: 'dev-drill-recovery-desktop-light',
      deviceScaleFactor: 2,
      path: '/__dev/drill-recovery',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        recoverySummary = await installDrillRecoveryRoutes(page)
        initialRead = Promise.withResolvers()
        await page.route('**/__dev/api/delivery/summary', async (route) => {
          await initialRead.promise
          return route.fallback()
        })
      },
      expectedConsoleErrorPatterns: [/Failed to load resource:.*409/u],
      verify: async (page) => {
        const format = async (label) => {
          const switcher = page.locator('[aria-label="安全检查视图"]')
          await switcher.getByText(label, { exact: true }).click()
          await expect(switcher.getByRole('radio', { name: label, exact: true })).toBeChecked()
        }
        const paths = page.getByRole('table', { name: '恢复路径与适用范围' })
        const recoveryEvidence = page.getByRole('region', { name: '恢复证据核对', exact: true })
        const rollbackLink = paths.getByRole('link', { name: '核对可回滚版本', exact: true })
        const identityLink = recoveryEvidence.getByRole('link', { name: /^查看目标身份/u })
        const targetLinks = [
          { link: rollbackLink, pathname: '/__dev/version-center' },
          { link: identityLink, pathname: '/__dev/delivery' },
        ]
        try {
          await expectHeading(page, '安全与恢复')
          const initialDrills = page.getByRole('table', { name: '演练清单' })
          await page.getByRole('tab', { name: '恢复演练', exact: true }).click()
          await expect(initialDrills.getByText('正在核验', { exact: true })).toHaveCount(6)
          await expect(initialDrills).not.toContainText(/当前建议|条件不足|预检未通过|证据未取得/u)
          await expect(page.getByRole('button', { name: '查看步骤与条件' })).toHaveCount(0)
          await initialDrills.getByRole('row').filter({ hasText: '相同 SHA' }).press('Enter')
          const loadingDrawer = page.getByRole('dialog')
          await expect(loadingDrawer).toContainText('核验完成后显示证据')
          await expect(loadingDrawer).not.toContainText(/当前条件不足|预检未通过|尚无回执/u)
          await loadingDrawer.getByRole('button', { name: '关闭' }).click()
          await loadingDrawer.waitFor({ state: 'hidden' })
          await page.getByRole('tab', { name: '安全核验', exact: true }).click()
          const graph = page.getByRole('group', { name: '成套备份与隔离恢复核验闭环', exact: true })
          await expect(graph.locator('[data-station]')).toHaveCount(5)
          await expect(graph.locator('svg g[data-graph-edge]')).toHaveCount(5)
          await expect(graph.locator('[data-tone="success"]')).toHaveCount(0)
          const chart = page.locator('.erp-workbench-check-graph')
          await expect(chart).toContainText('核验闭环')
          await expect(chart).toContainText('待补证或阻断')
          await expect(chart).not.toContainText('主流程连接')
          await graph.locator('[data-station="backup"]').click()
          await expect(chart.locator('[aria-live="polite"]').filter({ hasText: 'PostgreSQL' })).toContainText('SeaweedFS')
          await graph.locator('[data-station="reconcile"]').press('Enter')
          await expect(graph.locator('[data-station="reconcile"]')).toHaveAttribute('aria-pressed', 'true')
          await expect(chart.locator('strong').filter({ hasText: '对账 · 待核对' })).toBeVisible()
          const checks = page.getByRole('table', { name: '安全检查' })
          await expect(checks).toHaveCount(0)
          await expect(paths).toHaveCount(0)
          await format('核验状态')
          await expect(graph).toHaveCount(0)
          assert.deepEqual(await checks.getByRole('columnheader').allTextContents(), ['核验对象', '状态'])
          assert.equal(await recoveryEvidence.count(), 0)
          await expect(paths).toHaveCount(0)
          for (const table of [checks, paths]) {
            if (table === paths) {
              await format('恢复路径')
              await expect(checks).toHaveCount(0)
              await expect(paths.getByRole('rowheader')).toHaveCount(3)
            }
            await assertTableTopCorners(table)
            await expect(table).toHaveCSS('border-collapse', 'separate')
            await expect(table).toHaveCSS('border-radius', '10px')
            await expect(table.locator('tbody td').first()).toHaveCSS('vertical-align', 'middle')
            const lastRow = table.locator('tbody tr').last()
            const before = await lastRow.boundingBox()
            await lastRow.hover()
            await expect(lastRow).toBeVisible()
            const after = await lastRow.boundingBox()
            assert(Math.abs(after.width - before.width) <= 1 && Math.abs(after.height - before.height) <= 1, '悬停不改变末行尺寸')
            await assertTableTopCorners(table)
          }
          await format('核验流程')
          await expect(graph.locator('[data-station="reconcile"]')).toHaveAttribute('aria-pressed', 'true')
          await format('核验状态')
          await page.mouse.move(1, 1)
          const desktop = page.viewportSize()
          await page.setViewportSize({ width: 620, height: 820 })
          const scroll = checks.locator('..')
          // 在独立状态视图检验窄屏横向滚动。
          await scroll.scrollIntoViewIfNeeded()
          await expect(checks.getByRole('columnheader').first()).toBeInViewport()
          await expect(scroll).toHaveCSS('border-radius', '10px')
          const distance = await scroll.evaluate((el) => {
            el.scrollLeft = el.scrollWidth
            return el.scrollLeft
          })
          assert(distance > 0, '安全检查窄栏应能横向查阅末列')
          await expect(checks.getByRole('columnheader').last()).toBeInViewport()
          await scroll.evaluate((el) => { el.scrollLeft = 0 })
          await page.setViewportSize(desktop)
          await page.evaluate(() => window.scrollTo(0, 0))
          await format('恢复路径')
          await recoveryEvidence.getByText('运行版本尚未读回', { exact: true }).waitFor()
          for (const { link } of targetLinks) assert.equal(await link.count(), 0, '目标未读回时不提供无定位的工具入口')
        } finally {
          initialRead.resolve()
        }
        assert.equal(
          (await domainTools(page)).find((item) => item.current)?.label,
          '安全与恢复',
          '交付运维菜单必须明确标记当前安全与恢复入口'
        )
        await page.getByRole('region', { name: '当前恢复准备度', exact: true }).getByText('项目方演练造数环境', { exact: true }).waitFor()
        const taskNav = page.getByRole('tablist', { name: '安全与恢复视图', exact: true })
        assert.deepEqual(await taskNav.getByRole('tab').allTextContents(), ['安全核验', '恢复演练', '备份记录'])
        const serverEvidence = page.getByRole('region', { name: '服务器测试与交付证据', exact: true })
        assert.equal(await serverEvidence.count(), 0, '安全核验不重复展示环境核验表')
        let viewReadCount = 0
        const countViewReads = (request) => {
          if (/\/__dev\/api\/(?:delivery|qa)\//u.test(request.url())) viewReadCount += 1
        }
        await format('核验明细')
        const security = page.getByRole('table', { name: '安全检查' })
        await expect(security.locator('tbody tr')).toHaveCount(4)
        const command = page.locator('.erp-dev-security-checks [data-workbench-area="operations"]')
        const second = security.getByRole('rowheader').nth(1)
        await second.click()
        await command.getByText(await second.innerText(), { exact: true }).waitFor()
        assert.equal(await command.getByRole('link').count(), 1, '当前核验对象的下一步集中在操作区')
        assert.deepEqual(await security.getByRole('columnheader').allTextContents(), ['核验对象', '核验要求', '现有证明'])
        await format('恢复路径')
        await expect(security).toHaveCount(0)
        assert.deepEqual(await paths.getByRole('columnheader').allTextContents(), ['恢复路径', '适用范围', '不自动恢复的内容', '查看入口'])
        assert.equal(await paths.getByRole('rowheader').count(), 3)
        for (const [index, boundary] of [/数据库结构.*已过账/u, /冻结的在途流程/u, /恢复点之后新增的业务事实/u].entries()) {
          assert.match(await paths.locator('tbody tr').nth(index).getByRole('cell').nth(1)
            .innerText(), boundary)
        }
        assert.deepEqual(await recoveryEvidence.locator('dt').allTextContents(), ['目标身份', '制品完整性', '备份可恢复', '业务对账', '入口隔离', '演练记录'])
        assert.equal(await recoveryEvidence.getByRole('link', { name: /^查看(备份可恢复|制品完整性|演练记录)/u }).count(), 0)
        assert.equal(await paths.getByRole('link').count(), 2)
        await paths.getByText('备份记录页签', { exact: true }).waitFor()
        assert.equal(await recoveryEvidence.getByRole('link', { name: '查业务对账依据', exact: true }).count(), 1)
        await recoveryEvidence.getByRole('link', { name: /^查看目标身份 · 项目方演练造数环境 · [a-f0-9]{12}$/u }).waitFor()
        for (const { link, pathname } of targetLinks) {
          const url = new URL(await link.getAttribute('href'), page.url())
          assert.equal(url.pathname, pathname)
          if (link === identityLink) assert.equal(url.searchParams.get('view'), 'environments')
          assert.equal(url.searchParams.get('target'), 'demo-133', '读回登记目标后保留有效深链')
          assert.equal(await link.getAttribute('aria-haspopup'), null)
        }
        const viewport = page.viewportSize()
        await page.setViewportSize({ width: 1920, height: 818 })
        const [pathsBox, evidenceBox] = await Promise.all([paths.boundingBox(), recoveryEvidence.boundingBox()])
        assert(pathsBox && evidenceBox && pathsBox.y >= 0 && pathsBox.y + pathsBox.height <= 818, '三条恢复边界在桌面首屏可读')
        assert(pathsBox.y + pathsBox.height <= evidenceBox.y, '恢复边界先于补充证据入口')
        console.info(`[style:l1] recovery paths y=${Math.round(pathsBox.y)}–${Math.round(pathsBox.y + pathsBox.height)} evidence y=${Math.round(evidenceBox.y)} at 1920×818`)
        await page.setViewportSize(viewport)
        await assertTableTopCorners(paths)
        await format('核验明细')
        await expect(security.locator('tbody tr').nth(1)).toHaveAttribute('aria-selected', 'true')
        await assertTableTopCorners(security)
        const firstCheck = security.locator('tbody tr').first()
        const evidence = firstCheck.getByText('本页尚未接入与当前运行版本绑定的安全审计回执。', { exact: true })
        assert.equal(await evidence.isVisible(), true)
        await firstCheck.getByText('核对应用审计、秘密检查和依赖检查的范围及未完成项。', { exact: true }).waitFor()
        assert.equal(
          await security.getByText('未核验', { exact: true }).count(),
          4,
          '交付证据不能替代专门的安全核验'
        )
        assert.equal(await page.getByRole('link', { name: '防入侵与防勒索指引', exact: true }).count(), 0)
        assert.equal(
          await page.locator('.erp-dev-environment-evidence').count(),
          0,
          '双环境事实只在交付运维总览展示，演练子页不应重复常驻'
        )
        assert.equal(await page.getByRole('table', { name: '演练清单' }).isVisible(), false)
        await page.getByRole('region', { name: '当前恢复准备度', exact: true }).waitFor()
        page.on('request', countViewReads)
        await verifySlidingMotion(page, assert, '.erp-dev-recovery-page .erp-dev-workspace-tool-views', 1)
        await page.waitForURL((url) => url.searchParams.get('view') === 'drills')
        await page
          .getByText('新服务器或正式环境切换', { exact: true })
          .waitFor()
        assert.equal(
          await page
            .getByRole('table', { name: '演练清单' })
            .locator('tbody tr')
            .count(),
          6,
          '演练清单应完整显示六项演练并将详情按需打开'
        )
        await assertNoHorizontalOverflow(
          page,
          'dev-drill-recovery-desktop-light'
        )

        const recommendations = page.getByRole('table', { name: '演练清单' })
        await expect(recommendations.getByText('当前建议', { exact: true })).toHaveCount(1)
        await expect(recommendations.getByRole('row').filter({ hasText: '当前建议' })).toContainText('相同 SHA')
        await expect(page.getByText('推荐原因', { exact: true })).toBeVisible()
        await expect(page.getByText(/尚无回执证明重复部署/u)).toBeVisible()
        await expect(page.getByText(/获授权后重复请求部署同一版本/u)).toBeVisible()
        await expect(page.getByText('操作风险', { exact: true })).toBeVisible()
        await page.getByRole('button', { name: '查看步骤与条件' }).click()
        const suggestion = page.getByRole('dialog', { name: '相同 SHA 幂等与缓存核验' })
        await expect(suggestion).toContainText('受控目标操作')
        await suggestion.getByRole('button', { name: '关闭' }).click()
        await suggestion.waitFor({ state: 'hidden' })
        assert.equal(await page.getByRole('table', { name: '演练清单' }).getByRole('columnheader').count(), 3)
        assert.equal(await page.getByText('验证服务、网络或依赖故障发生时的告警、降级和恢复证据。', { exact: true }).isVisible(), false)
        const trigger = page.getByRole('table', { name: '演练清单' }).getByRole('row').filter({ hasText: '故障注入与恢复' })
        assert.equal(await trigger.getByRole('button').count(), 0)
        await trigger.press('Enter')
        const detail = page.getByRole('dialog')
        await detail.waitFor({ state: 'visible' })
        await detail.getByText('验证服务、网络或依赖故障发生时的告警、降级和恢复证据。', { exact: true }).waitFor()
        await detail.getByText('建议频率', { exact: true }).waitFor()
        await detail.getByText('暂不在页面执行', { exact: true }).waitFor()
        assert.equal(await detail.getByRole('button', { name: '暂不在页面执行' }).count(), 0)
        assert.equal(await page.locator('.erp-dev-recovery-recommendation').count(), 0)
        await detail.getByRole('button', { name: '关闭' }).click()
        await detail.waitFor({ state: 'hidden' })
        await expect(trigger).toBeFocused()
        await verifySlidingMotion(page, assert, '.erp-dev-recovery-page .erp-dev-workspace-tool-views', 2)
        const backups = page.getByRole('tabpanel', { name: '备份记录', exact: true })
        await backups.waitFor({ state: 'visible' })
        assert.equal(await page.getByRole('table', { name: '演练清单' }).isVisible(), false)
        assert.equal(await backups.getByRole('table').locator('tbody tr[data-row-key]').count(), 50)
        await backups.getByText('test', { exact: true }).click()
        await backups.getByRole('button', { name: '下一页', exact: true }).click()
        const backup = backups.getByRole('table').getByText('test-backup-51.tar', { exact: true })
        await backup.click()
        await detail.getByText('test-backup-51.tar', { exact: true }).waitFor()
        await detail.getByRole('button', { name: '关闭' }).click()
        await detail.waitFor({ state: 'hidden' })
        await page.getByRole('tab', { name: '恢复演练', exact: true }).click()
        await page.getByRole('table', { name: '演练清单' }).waitFor({ state: 'visible' })
        await page.getByRole('tab', { name: '备份记录', exact: true }).click()
        await backup.waitFor({ state: 'visible' })
        assert.equal(await backups.getByRole('radio', { name: 'test', exact: true }).isChecked(), true, '切换任务保留备份环境和分页')
        assert.equal(viewReadCount, 0, '页签切换复用现有读取，不新增服务器请求')
        page.off('request', countViewReads)
        await page.reload()
        await backups.waitFor({ state: 'visible' })
        assert.equal(await taskNav.getByRole('tab', { name: '备份记录', exact: true }).getAttribute('aria-selected'), 'true', '刷新恢复备份记录页签')
        await taskNav.getByRole('tab', { name: '安全核验', exact: true }).click()
        assert.equal(await taskNav.getByRole('tab').count(), 3)
        assert.equal(await page.getByRole('button', { name: '故障处置' }).count(), 0)
        await page.reload()
        await taskNav.getByRole('tab', { name: '安全核验', exact: true }).click()
        await security.waitFor({ state: 'visible' })
        assert.equal(await security.getByText('未核验', { exact: true }).count(), 4)
        await page.setViewportSize({ width: 1100, height: 900 })
        await assertNoHorizontalOverflow(page, 'dev-recovery-narrow-desktop')
        await page.setViewportSize({ width: 1440, height: 900 })
        const currentReadiness = page.getByRole('region', { name: '当前恢复准备度', exact: true })
        const previousReadiness = page.getByRole('region', { name: '上次读取的恢复准备度', exact: true })
        const target = await currentReadiness.locator('code').allTextContents()
        await currentReadiness.getByText('验证通过', { exact: true }).waitFor()
        let releaseRead
        const delayedFailure = new Promise((resolve) => { releaseRead = resolve })
        const summaryEndpoint = '**/__dev/api/delivery/summary'
        const failRead = async (route) => {
          await delayedFailure
          await route.fulfill({ status: 409, json: { status: 'failed', message: '操作未完成；请刷新版本中心查看已记录状态' } })
        }
        await page.route(summaryEndpoint, failRead)
        const refresh = page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '核验目标', exact: true })
        try {
          await refresh.click()
          await previousReadiness.getByText('当前状态待核对', { exact: true }).waitFor()
          assert.equal(await previousReadiness.locator('.ant-tag-success').count(), 0)
        } finally {
          releaseRead()
        }
        await page.getByText('最新状态核对失败', { exact: true }).waitFor()
        await page.getByText(/读取恢复证据失败/u).waitFor()
        assert.deepEqual(await previousReadiness.locator('code').allTextContents(), target, '保留上次目标和运行版本')
        await page.getByRole('tab', { name: '恢复演练', exact: true }).click()
        const drills = page.getByRole('table', { name: '演练清单' })
        await expect(page.getByText('暂不提供演练建议', { exact: true })).toBeVisible()
        await drills.getByText('上次：最近证据可用', { exact: true }).waitFor()
        assert.equal(await drills.getByText('当前建议', { exact: true }).count(), 0)
        await page.getByRole('tab', { name: '备份记录', exact: true }).click()
        await backups.getByRole('columnheader', { name: '上次记录的保留状态' }).waitFor()
        await backups.getByText('最新轮换状态暂未确认，以下为已有记录', { exact: true }).waitFor()
        await assertNoHorizontalOverflow(page, 'dev-recovery-read-failure')
        await page.unroute(summaryEndpoint, failRead)
        await refresh.click()
        await backups.getByRole('columnheader', { name: '保留状态', exact: true }).waitFor()
        await taskNav.getByRole('tab', { name: '安全核验', exact: true }).click()
        await currentReadiness.getByText('验证通过', { exact: true }).waitFor()
        assert.equal(await previousReadiness.count(), 0, '成功重读后恢复当前判定')
        Object.assign(recoverySummary, {
          status: 'partial',
          repository: null,
          issues: [
            { code: 'repository_identity_unavailable', level: 'error', message: '无法创建新发布' },
            { code: 'target_preflight_unavailable_production_133', level: 'error', message: '正式环境预检超时' },
            { code: 'recovery_evidence_unavailable', level: 'warning', message: '隔离恢复回执暂不可用' },
          ],
        })
        await refresh.click()
        const receiptWarning = page.getByText('隔离恢复回执暂不可用', { exact: true })
        await receiptWarning.waitFor()
        await taskNav.getByRole('tab', { name: '恢复演练', exact: true }).click()
        await drills.waitFor()
        await receiptWarning.waitFor()
        assert.equal(await page.getByText(/无法创建新发布|正式环境预检超时/u).count(), 0)
        await taskNav.getByRole('tab', { name: '备份记录', exact: true }).click()
        await backups.waitFor()
        await receiptWarning.waitFor({ state: 'detached' })
        await backups.getByRole('columnheader', { name: '保留状态', exact: true }).waitFor()
        recoverySummary.issues = recoverySummary.issues.slice(0, 1)
        await taskNav.getByRole('tab', { name: '恢复演练', exact: true }).click()
        await refresh.click()
        await page.getByText('部分核验证据未能取得', { exact: true }).waitFor({ state: 'detached' })
        await drills.getByText('当前建议', { exact: true }).waitFor()
        assert.equal(await page.getByText(/无法创建新发布/u).count(), 0)
      },
    },
  ]
}
