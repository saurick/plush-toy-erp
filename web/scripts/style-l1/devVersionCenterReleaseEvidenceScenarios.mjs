import { installSummaryRoute, waitForView } from './devVersionCenterScenarios.mjs'
import { assertNoHorizontalOverflow } from './pageAssertions.mjs'

export function createDevVersionCenterReleaseEvidenceScenarios({ assert }) {
  return [
    {
      name: 'dev-version-center-release-evidence-desktop',
      path: '/__dev/version-center?view=versions&target=demo-133',
      viewport: { width: 1440, height: 900 },
      auth: 'admin',
      mockAdminRpc: true,
      beforeNavigate: async (page) => {
        const summary = await installSummaryRoute(page)
        summary.operations = summary.operations.filter((operation) => operation.terminal)
        const [missingSource, incomplete] = summary.versions
        const older = Array.from({ length: 43 }, (_, index) => {
          const gitSha = (1000 + index).toString(16).padStart(40, '0')
          return {
            ...summary.versions[8],
            version: `2026.08.07-${index + 1}`,
            tag: `artifact-${gitSha}`,
            gitSha,
            url: missingSource.url.replace(missingSource.gitSha, gitSha),
          }
        })
        summary.versions.splice(7, 0, ...older)
        const demo = summary.targets.find(({ key }) => key === 'demo-133')
        demo.preflight.remote.retention = { protectionStatus: 'complete', rollbackReleaseShas: [summary.versions[2].gitSha] }
        summary.retention = { versions: [
          { gitSha: older[0].gitSha, state: 'cleaned', cleanedAt: '2026-08-09T12:00:00Z' },
          { gitSha: summary.versions[2].gitSha, state: 'protected', reasons: ['必要回滚版本'] },
        ] }
        Object.assign(older[1], { assets: [], completeAssets: false, promotionEligible: false })
        missingSource.promotionEligible = false
        missingSource.promotionBlocker = 'source_package_missing'
        incomplete.assets = incomplete.assets.filter((name) => name !== 'release-rehearsal.json')
        incomplete.completeAssets = false
        incomplete.promotionEligible = false
        Object.assign(summary.versions[51], {
          promotionEligible: false,
          promotionBlocker: 'source_package_missing',
        })
      },
      verify: async (page) => {
        await waitForView(page, 'versions')
        const workspace = page.getByRole('region', { name: '版本与部署', exact: true })
        const candidate = workspace.getByRole('region', { name: '当前候选与目标', exact: true })
        const card = workspace.locator('.erp-dev-version-table-card')
        const table = card.locator('.ant-table')
        const topology = page.getByRole('region', { name: '部署拓扑', exact: true })
        const topologyTab = page.getByRole('tab', { name: '部署拓扑', exact: true })
        const search = card.getByRole('textbox', { name: '搜索版本或提交' })
        const filters = card.getByRole('group', { name: '制品范围' })
        const scope = page.getByRole('region', { name: '版本发布范围', exact: true })
        const row = (version) => table.getByRole('row').filter({ hasText: `2026.08.08-${version}` })
        const plan = row(12).getByRole('button', { name: '准备部署' })
        await row(12).waitFor()
        assert.equal(await plan.count(), 0)
        const viewport = page.viewportSize()
        for (const width of [1024, 1280]) {
          await page.setViewportSize({ width, height: 720 })
          const [scopeBox, candidateBox, cardBox, thirdRow] = await Promise.all(
            [scope, candidate, card, row(12)].map((locator) => locator.boundingBox())
          )
          assert(scopeBox && candidateBox && cardBox && thirdRow)
          assert(scopeBox.y + scopeBox.height <= candidateBox.y, '先显示客户与部署环境')
          assert(candidateBox.y + candidateBox.height <= cardBox.y, '环境摘要之后直接看版本清单')
          assert(thirdRow.y + thirdRow.height < 720 && thirdRow.height < 56, '桌面首屏可查前三个版本，常规行紧凑')
          assert.equal(await topology.count(), 0)
          assert.equal(await workspace.getByRole('table', { name: '准备条件清单' }).count(), 0)
          const body = table.locator('.ant-table-body')
          assert.equal(await body.evaluate((node) => getComputedStyle(node).overflowY), 'scroll')
          const pager = await card.locator('.app-pagination').boundingBox()
          assert(pager && pager.y <= 720 + 180, '翻页入口紧跟可滚动表体，不随版本数量下移')
          await assertNoHorizontalOverflow(page, `版本与部署 ${width}px`)
        }
        const initialUrl = page.url()
        assert.equal(await candidate.getByRole('button', { name: '准备部署', exact: true }).count(), 0)
        assert.equal(await row(12).locator('details').count(), 0)
        await row(12).getByText('回滚保留', { exact: true }).waitFor()
        await row(12).getByText('受保护', { exact: true }).waitFor()
        const missing = table.getByRole('row').filter({ has: page.getByText('2026.08.07-2', { exact: true }) })
        await missing.getByText(/缺少 7 项制品/u).waitFor()
        assert.doesNotMatch(await missing.innerText(), /release-manifest/u)
        assert.equal(await table.getByRole('radio').count(), 0)
        await row(12).click()
        const dialog = page.getByRole('dialog', { name: '版本与制品' })
        await dialog.getByText('必要回滚版本').waitFor()
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        assert.equal(await table.getByText('2026.08.07-1', { exact: true }).count(), 0)
        await filters.getByRole('button', { name: /已清理/u }).click()
        await table.getByText('2026.08.07-1', { exact: true }).click()
        await dialog.getByText(/清理于/u).waitFor()
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        await dialog.waitFor({ state: 'hidden' })
        await filters.getByRole('button', { name: /全部/u }).click()
        assert.equal(await table.locator('tr[aria-selected="true"]').count(), 0)
        assert.equal(await dialog.count(), 0)
        await search.fill('2026.08.08-12')
        await search.press('Enter')
        await card.getByText('第 1-1 条 / 共 1 条', { exact: true }).waitFor()
        await topologyTab.click()
        await waitForView(page, 'topology')
        assert.equal(new URL(page.url()).searchParams.get('target'), 'demo-133')
        const topologyHeading = await topology.getByRole('heading', { name: '部署拓扑', exact: true }).boundingBox()
        assert(topologyHeading && topologyHeading.y >= 0 && topologyHeading.y + topologyHeading.height <= 720, `部署拓扑标题应完整可见 ${JSON.stringify(topologyHeading)}`)
        assert(await topologyTab.evaluate((node) => node === document.activeElement), '键盘焦点保留在页签')
        const topologyGroups = topology.locator('.erp-markdown-mermaid__canvas .cluster-label')
        await topologyGroups.first().waitFor()
        assert.equal(await topology.locator('[data-diagram-notation="c4Deployment"]').innerText(), 'C4 部署图（参考）')
        assert.deepEqual((await topologyGroups.allTextContents()).map((title) => title.trim()).sort(),
          ['使用端', '应用目标边界', '持久层与恢复'].sort())
        await topology.getByRole('button', { name: '电脑 ERP', exact: true }).click()
        await topology.getByText('共用 Web 制品', { exact: true }).waitFor()
        await topology.getByRole('button', { name: '手机岗位端', exact: true }).click()
        await topology.getByText('手机端查看和办理本岗位任务。任务访问、动作权限与结果由同一业务后端确认。', { exact: true }).waitFor()
        await topology.getByRole('button', { name: 'PostgreSQL', exact: true }).click()
        await topology.getByText('结构版本读回', { exact: true }).waitFor()
        const destination = new URL(await topology.getByRole('link', { name: '核对所选环境', exact: true }).getAttribute('href'), page.url())
        assert.equal(destination.pathname, '/__dev/testing')
        assert.deepEqual(Object.fromEntries(destination.searchParams), { view: 'server', section: 'targets', customer: 'yoyoosun', target: 'demo-133' })
        await page.goBack()
        await page.waitForURL(initialUrl)
        await row(12).waitFor()
        assert.equal(await search.inputValue(), '2026.08.08-12')
        await search.fill('')
        await row(13).waitFor()
        await page.setViewportSize(viewport)
        async function verifyBlocked(version, reason) {
          await row(version).getByText(reason, { exact: true }).waitFor()
          assert.equal(await row(version).getByRole('button').count(), 0)
        }
        await verifyBlocked(13, '缺少发布制品：release-rehearsal.json')
        await verifyBlocked(14, '缺少同一提交的归档包')
        const artifactPanel = workspace.locator('.erp-dev-version-artifacts')
        await artifactPanel.evaluate((node) => {
          const scroll = node.scrollIntoView.bind(node)
          node.scrollIntoView = (options) => {
            node.dataset.testPageScroll = options.block
            scroll(options)
          }
        })
        await page.locator('.erp-dev-version-tab--versions .ant-pagination-item-2').click()
        await row(6).waitFor()
        await artifactPanel.and(page.locator('[data-test-page-scroll="start"]')).waitFor()
        const artifactHeading = await card.getByRole('heading', { name: '版本与制品', exact: true }).boundingBox()
        assert(artifactHeading && artifactHeading.y >= 0 && artifactHeading.y < viewport.height, '翻页后版本表标题保持可见')
        await verifyBlocked(6, '缺少同一提交的归档包')
        assert.equal(await row(5).getByRole('button', { name: '检查回滚' }).count(), 0)
      },
    },
  ]
}
