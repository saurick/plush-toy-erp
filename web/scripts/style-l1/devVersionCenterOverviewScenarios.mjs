import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { installDeliverySummaryRoute, selectDeploymentEnvironment, waitForView } from './devVersionCenterScenarios.mjs'

export function createDevVersionCenterOverviewScenarios({ assert, assertNoHorizontalOverflow }) {
  let overviewRead
  let releaseState

  return [
    {
      name: 'dev-version-center-overview-evidence-desktop',
      path: '/__dev/version-center?view=overview&target=production-133&customer=yoyoosun',
      viewport: { width: 1280, height: 720 },
      beforeNavigate: async (page) => {
        const summary = await installDeliverySummaryRoute(page)
        summary.repository.commit = 'e'.repeat(40)
        summary.operations = []
        releaseState = createQualityGateStyleSummary('passed')
        releaseState.repository = { ...releaseState.repository, ...summary.repository }
        Object.assign(releaseState.serverEvidence, {
          gitSha: summary.repository.commit,
          coversWorkingTree: true,
          reports: null,
        })
        await page.route('**/__dev/api/qa/quality-gates', (route) => route.fulfill({ json: releaseState }))
        await page.route('**/__dev/api/delivery/actions', (route) => route.abort())
        overviewRead = { summary, pending: Promise.withResolvers() }
        await page.route('**/__dev/api/delivery/summary', async (route) => {
          await overviewRead.pending.promise
          return route.fallback()
        })
      },
      verify: async (page) => {
        const overview = page.getByRole('region', { name: '发布检查', exact: true })
        const target = overview.locator('[data-kind="target"]')
        const publicEntry = overview.locator('[data-kind="public-entry"]')
        try {
          await waitForView(page, 'overview')
          await target.getByText('目标预检读取中', { exact: true }).waitFor()
          await publicEntry.getByText('公网入口读取中', { exact: true }).waitFor()
        } finally {
          overviewRead.pending.resolve()
        }
        await target.getByText('尚未取得目标预检证明', { exact: true }).waitFor()
        await publicEntry.getByText('尚未取得公网入口证明', { exact: true }).waitFor()
        assert.equal(await publicEntry.getByText(/未通过/u).count(), 0)

        await selectDeploymentEnvironment(page, 'demo-133')
        await target.getByText('运行态只读预检通过', { exact: true }).waitFor()
        await publicEntry.getByText(/入口与.*版本一致/u).waitFor()
        const demo = overviewRead.summary.targets.find(({ key }) => key === 'demo-133')
        const preflight = {
          ...demo.preflight,
          status: 'blocked',
          remote: {
            ...demo.preflight.remote,
            publicEntry: { ...demo.preflight.remote.publicEntry, status: 'blocked', health: 'failed' },
          },
        }
        demo.preflight = preflight
        overviewRead.summary.target = preflight
        overviewRead.pending = Promise.withResolvers()
        try {
          await page.getByRole('button', { name: '刷新状态', exact: true }).click()
          await overview.getByText(/上次读回于/u).waitFor()
          await overview.getByText(/正在重新核对/u).waitFor()
          await target.getByText('运行态只读预检通过', { exact: true }).waitFor()
        } finally {
          overviewRead.pending.resolve()
        }
        await target.getByText('目标预检阻断', { exact: true }).waitFor()
        await publicEntry.getByText('公网入口检查阻断', { exact: true }).waitFor()
        await publicEntry.getByText('页面健康 未通过 · 短信 Provider 通过', { exact: true }).waitFor()
        await overview.getByText(/上次读回于/u).waitFor({ state: 'hidden' })
        const publish = page.getByRole('button', { name: '生成发布制品', exact: true })
        await page.getByText('CI 已通过，发布证据待核实', { exact: true }).waitFor()
        assert.equal(await publish.isEnabled(), false)
        releaseState.serverEvidence.releaseValidUntil = Date.now() + 60000
        releaseState.proofs.strict.releaseEligible = true
        releaseState.status.releaseEligible = true
        const refresh = page.getByRole('button', { name: '刷新状态', exact: true })
        await refresh.click()
        await page.getByText('当前 SHA 已通过', { exact: true }).waitFor()
        assert.equal(await publish.isEnabled(), true)
        await publish.click()
        const dialog = page.getByRole('dialog', { name: '发布当前版本制品' })
        assert.equal(await dialog.getByRole('button', { name: /触发.*发布/u }).isEnabled(), true)
        await dialog.getByRole('button', { name: /取\s*消/u }).click()
        releaseState.serverEvidence.releaseValidUntil = Date.now() - 1
        await refresh.click()
        await page.getByText('发布证据已过期', { exact: true }).waitFor()
        assert.equal(await publish.isEnabled(), false)
        await assertNoHorizontalOverflow(page, '发布核验读回状态')
      },
    },
  ]
}
