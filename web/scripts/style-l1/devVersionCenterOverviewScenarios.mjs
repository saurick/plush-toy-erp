import { expect } from 'playwright/test'
import { assertInViewport } from './pageLayoutViewport.mjs'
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
        const demo = overviewRead.summary.targets.find(({ key }) => key === 'demo-133')
        overviewRead.summary.documentSync = { ...overviewRead.summary.documentSync, review: 2, ready: false }
        Object.assign(demo.preflight.remote.capacity.system, { status: 'warning', availableBytes: 12 * 1024 ** 3 })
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
        const table = overview.getByRole('table', { name: '发布状态摘要' })
        await expect(overview.getByRole('table')).toHaveCount(1)
        await expect(table.getByRole('rowgroup', { name: '发布状态' }).locator('tr[data-kind]')).toHaveCount(4)
        await expect(table.getByRole('rowgroup', { name: '准备条件' }).locator('tr[data-kind]')).toHaveCount(3)
        await expect(overview.getByText('文档待复核 2 篇，正式发版前请先核对清零', { exact: true })).toBeVisible()
        await expect(overview.getByRole('link', { name: '查看待复核文档' })).toHaveAttribute('href', '/__dev/docs?sync=review')
        const recoveryLink = overview.getByRole('link', { name: '查看恢复回执' })
        await assertInViewport(recoveryLink, '恢复回执入口', { initial: true })
        await expect(recoveryLink).toHaveAttribute('href', /target=production-133/u)
        const filter = overview.getByRole('button', { name: /只看待核对/u })
        await filter.click()
        await expect(overview.getByRole('button', { name: /显示全部核对项/u })).toBeVisible()
        await expect(table.getByText('岗位验收与签收')).toBeVisible()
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
        await expect(filter).toBeVisible()
        await expect(recoveryLink).toHaveAttribute('href', /target=demo-133/u)
        await expect(table.locator('tr[data-kind]')).toHaveCount(7)
        await filter.click()
        await expect(publicEntry).toHaveCount(0)
        await expect(target).toBeVisible()
        await overview.getByRole('button', { name: /显示全部核对项/u }).click()
        await publicEntry.getByText('入口与 demo 环境版本一致', { exact: true }).waitFor()
        await overview.getByRole('rowheader', { name: 'GitLab 不可变版本', exact: true }).waitFor()
        const demo = overviewRead.summary.targets.find(({ key }) => key === 'demo-133')
        await target.getByText(/系统盘可用 12.0 GiB，低于 15.0 GiB 提醒线/u).waitFor()
        const { capacity } = demo.preflight.remote
        const preflight = {
          ...demo.preflight,
          status: 'blocked',
          remote: {
            ...demo.preflight.remote,
            capacity: {
              ...capacity,
              status: 'blocked',
              system: { ...capacity.system, availableBytes: 16 * 1024 ** 3, status: 'passed' },
              docker: { ...capacity.docker, availableBytes: 29 * 1024 ** 3, status: 'blocked' },
            },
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
        await target.getByText(/Docker 数据盘 · 可用 29.0 GiB .*最低 30.0 GiB · 空间不足/u).waitFor()
        assert.equal(await target.getByText(/提醒线/u).count(), 0)
        await publicEntry.getByText('公网入口检查阻断', { exact: true }).waitFor()
        await publicEntry.getByText('页面健康 未通过 · 短信 Provider 通过', { exact: true }).waitFor()
        await overview.getByText(/上次读回于/u).waitFor({ state: 'hidden' })
        await assertNoHorizontalOverflow(page, '发布核验读回状态')
        Object.assign(overviewRead.summary, {
          status: 'partial',
          repository: null,
          operations: overviewRead.summary.operations.filter(({ terminal }) => terminal),
          issues: [
            { code: 'repository_identity_unavailable', level: 'error', message: '无法创建新发布。请检查本机工作区后刷新状态。' },
            { code: 'target_preflight_unavailable_production_133', level: 'error', message: '正式环境预检超时' },
          ],
        })
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await overview.getByText(/无法创建新发布/u).waitFor()
        await decision.getByText('先解除当前发布阻断').waitFor()
        assert.equal(await overview.getByText(/正式环境预检超时/u).count(), 0)
        await selectDeploymentEnvironment(page, 'production-133')
        await overview.getByText(/正式环境预检超时/u).waitFor()
        await assertNoHorizontalOverflow(page, '发布检查按目标显示警告')
        Object.assign(overviewRead.summary, {
          versions: [],
          releaseVersionPolicy: null,
          issues: [{ code: 'gitlab_provider_unavailable', level: 'error', message: 'GitLab 版本读取失败' }],
        })
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await overview.getByText('版本目录未读回，制品待核对', { exact: true }).waitFor()
        assert.equal(await overview.getByText(/尚无可用版本|尚无发布制品/u).count(), 0)
      },
    },
  ]
}
