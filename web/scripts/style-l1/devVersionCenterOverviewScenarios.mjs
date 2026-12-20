import { installSummaryRoute, selectDeploymentEnvironment, waitForView } from './devVersionCenterScenarios.mjs'

export function createDevVersionCenterOverviewScenarios({ assert, assertNoHorizontalOverflow }) {
  let overviewRead

  return [
    {
      name: 'dev-version-center-overview-evidence-desktop',
      path: '/__dev/version-center?view=overview&target=production-133&customer=yoyoosun',
      viewport: { width: 1280, height: 720 },
      beforeNavigate: async (page) => {
        overviewRead = { summary: await installSummaryRoute(page), pending: Promise.withResolvers() }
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
        const decision = overview.locator('.erp-dev-version-next')
        const fits = await decision.evaluate((panel) => {
          const style = getComputedStyle(panel)
          const available = panel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          const command = panel.querySelector('.erp-workbench-object__bar')
          return command && Math.abs(command.getBoundingClientRect().width - available) <= 1 && command.scrollWidth <= command.clientWidth + 1
        })
        assert(fits, '当前发布结论和操作区应占满可用行，避免标题被挤成单字竖列')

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
        await assertNoHorizontalOverflow(page, '发布核验读回状态')
      },
    },
  ]
}
