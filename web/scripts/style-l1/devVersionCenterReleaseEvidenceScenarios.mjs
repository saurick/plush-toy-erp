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
        summary.operations = summary.operations.filter(operation => operation.terminal)
        const [missingSource, incomplete] = summary.versions
        missingSource.promotionEligible = false
        missingSource.promotionBlocker = 'source_package_missing'
        incomplete.assets = incomplete.assets.filter(name => name !== 'release-rehearsal.json')
        incomplete.completeAssets = false
        incomplete.promotionEligible = false
        Object.assign(summary.versions[8], {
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
        const topology = workspace.getByRole('region', { name: '部署拓扑', exact: true })
        const topologyLink = card.getByRole('link', { name: '查看部署拓扑', exact: true })
        const artifactsLink = candidate.getByRole('link', { name: '查看版本与制品', exact: true })
        const scope = page.getByRole('region', { name: '版本发布范围', exact: true })
        const row = version => table.getByRole('row').filter({ hasText: `2026.08.08-${version}` })
        const plan = row(12).getByRole('button', { name: '准备部署' })
        await row(12).waitFor()
        assert.equal(await plan.count(), 0)
        const viewport = page.viewportSize()
        for (const width of [1024, 1280]) {
          await page.setViewportSize({ width, height: 720 })
          const [scopeBox, candidateBox, controlBox, topologyBox, cardBox] = await Promise.all(
            [scope, candidate, artifactsLink, topology, card].map((locator) => locator.boundingBox())
          )
          assert(scopeBox && candidateBox && controlBox && topologyBox && cardBox)
          assert(scopeBox.y + scopeBox.height <= candidateBox.y, '先显示客户与部署环境')
          assert(candidateBox.y + candidateBox.height <= topologyBox.y && topologyBox.y + topologyBox.height <= cardBox.y, '候选、拓扑及完整版本表按任务顺序呈现')
          assert(controlBox.y >= 0 && controlBox.y + controlBox.height < 720, '版本查阅入口在桌面首屏可见')
          await assertNoHorizontalOverflow(page, `版本与部署 ${width}px`)
          console.info(`[style:l1] version-topology width=${width} scope=${Math.round(scopeBox.y)} candidate=${Math.round(candidateBox.y)} entry=${Math.round(controlBox.y)} topology=${Math.round(topologyBox.y)} card=${Math.round(cardBox.y)}`)
        }
        const initialUrl = page.url()
        const artifactAnchor = await artifactsLink.getAttribute('href')
        await artifactsLink.click()
        await page.waitForURL((url) => url.hash === artifactAnchor)
        await page.locator(artifactAnchor).and(page.locator(':focus')).waitFor()
        const availablePlan = await row(12).boundingBox()
        assert(availablePlan && availablePlan.y >= 0 && availablePlan.y + availablePlan.height <= 720, '跳转后可直接查阅版本')
        assert.equal(await candidate.getByRole('button', { name: '准备部署', exact: true }).count(), 0)
        const retention = row(12).getByText('保留与可用性说明', { exact: true })
        assert.equal(await row(12).locator('details[open]').count(), 0)
        await retention.click()
        await row(12).getByText('七项制品、演练回执和同一提交的归档包已核验', { exact: true }).waitFor()
        await retention.click()
        const topologyAnchor = await topologyLink.getAttribute('href')
        await topologyLink.click()
        await page.waitForURL((url) => url.hash === topologyAnchor)
        assert.equal(new URL(page.url()).search, new URL(initialUrl).search)
        await topology.and(page.locator(':focus')).waitFor()
        const topologyHeading = await topology.getByRole('heading', { name: '部署拓扑', exact: true }).boundingBox()
        assert(topologyHeading && topologyHeading.y >= 0 && topologyHeading.y + topologyHeading.height <= 720, `部署拓扑标题应完整可见 ${JSON.stringify(topologyHeading)}`)
        assert(await topology.evaluate((node) => node === document.activeElement), '跳到拓扑时焦点跟随正文')
        const topologyGroups = topology.locator('.erp-markdown-mermaid__canvas .cluster-label')
        await topologyGroups.first().waitFor()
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
        await page.waitForURL((url) => url.hash === artifactAnchor)
        await page.goBack()
        await page.waitForURL(initialUrl)
        await page.setViewportSize(viewport)
        async function verifyBlocked(version, reason) {
          const details = row(version).locator('details')
          await details.locator('summary').click()
          await details.getByText(reason, { exact: true }).waitFor()
          await details.locator('summary').click()
          assert.equal(await row(version).getByRole('button').count(), 0)
        }
        await verifyBlocked(13, '缺少发布制品：release-rehearsal.json')
        await verifyBlocked(14, '缺少同一提交的归档包')
        const artifactPanel = page.locator(artifactAnchor)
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
