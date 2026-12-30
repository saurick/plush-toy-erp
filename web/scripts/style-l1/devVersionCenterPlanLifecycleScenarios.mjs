import { deliveryOperationRetryPolicy } from '../../src/dev-workbench/config/devDelivery.mjs'
import { installSummaryRoute, operationIdempotency, selectDeploymentEnvironment, waitForView } from './devVersionCenterScenarios.mjs'

export function createDevVersionCenterPlanLifecycleScenarios({ assert, assertNoHorizontalOverflow }) {
  let lifecycleSummary
  let lifecycleActionCount = 0
  return [
    {
      name: 'dev-version-center-plan-lifecycle-desktop',
      path: '/__dev/version-center?view=versions&target=demo-133&customer=yoyoosun',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      auth: 'admin',
      mockAdminRpc: true,
      beforeNavigate: async (page) => {
        lifecycleActionCount = 0
        lifecycleSummary = await installSummaryRoute(page)
        const ready = lifecycleSummary.operations.find((operation) => operation.status === 'ready')
        ready.target = 'demo-133'
        ready.promotionMode = 'upgrade'
        const image = (image, value) => ({ image, contentId: `sha256:${value.repeat(64)}` })
        const jaeger = (memoryLimit) => ({ ...image('jaegertracing/jaeger:2.21.0', 'c'), memoryLimit, memoryReservation: 96 * 1024 ** 2 })
        ready.serviceScope = {
          attachmentMode: 'external',
          services: [
            { key: 'postgres', current: image('postgres:18.5', 'a'), candidate: image('postgres:18.6', 'b') },
            { key: 'jaeger', current: jaeger(256 * 1024 ** 2), candidate: jaeger(192 * 1024 ** 2) },
          ],
          configurationChanges: ['jaegerConfig'],
        }
        await page.route(/\/__dev\/api\/delivery\/(session|actions)/u, async (route) => {
          lifecycleActionCount += 1
          await route.abort()
        })
        ready.confirmationRequired = `PROMOTE:demo-133:${ready.gitSha}:${ready.id}`
      },
      verify: async (page) => {
        const current = page.locator('.erp-dev-version-current-operation')
        await current.waitFor()
        assert.equal(await current.getByRole('button', { name: /放弃计划|确认部署/u }).count(), 0)
        const fullHeight = await current.evaluate((node) => node.getBoundingClientRect().height)
        const nav = page.getByRole('tablist').filter({ has: page.getByRole('tab', { name: '发布记录', exact: true }) })
        const navBefore = await nav.boundingBox()
        const switchVersionView = async (label) => {
          const tab = page.getByRole('tab', { name: label, exact: true })
          await tab.click()
        }
        for (const [label, view] of [['版本与部署', 'versions'], ['部署拓扑', 'topology'], ['发布记录', 'history']]) {
          await switchVersionView(label)
          await waitForView(page, view)
          assert.equal(await current.getByRole('button', { name: '确认部署', exact: true }).count(), 0)
          assert.equal(await current.locator('.ant-card-head').count(), 0)
          const compactHeight = await current.evaluate((node) => node.getBoundingClientRect().height)
          assert(compactHeight <= 76 && compactHeight === fullHeight, 'cross-tab operation progress must be a compact row')
          const navAfter = await nav.boundingBox()
          assert(Math.abs(navBefore.y - navAfter.y) <= 1 && Math.abs(navBefore.height - navAfter.height) <= 1, 'switching tabs must preserve navigation geometry')
          await assertNoHorizontalOverflow(page, `plan lifecycle ${view}`)
        }
        await current.getByRole('button', { name: '查看详情', exact: true }).click()
        const drawer = page.getByRole('dialog', { name: '版本部署详情', exact: true })
        await drawer.waitFor()
        assert.equal(await drawer.getByRole('button', { name: /确认部署|放弃计划|重新准备/u }).count(), 0)
        await drawer.locator('.app-panel-close').click()
        await drawer.waitFor({ state: 'hidden' })
        const ready = lifecycleSummary.operations.find((operation) => operation.status === 'ready')
        Object.assign(ready, { status: 'invalidated', terminal: true, confirmationRequired: '', issues: [{ code: 'delivery_plan_expired', level: 'warning', message: '待确认计划已超过 24 小时有效期，请重新准备' }] })
        ready.events.push({ at: ready.updatedAt, status: 'invalidated', message: '待确认计划已超过 24 小时有效期，请重新准备' })
        ready.retry = deliveryOperationRetryPolicy(ready)
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await page.getByRole('row').filter({ hasText: '已失效' }).waitFor()
        await page.getByLabel('当前筛选的操作统计').getByText('已失效 1', { exact: true }).waitFor()
        await page.locator('tr[data-row-action]').filter({ hasText: '已失效' }).click()
        await drawer.getByText('已失效', { exact: true }).first().waitFor()
        assert.equal(await drawer.getByRole('button', { name: '确认部署', exact: true }).count(), 0)
        await drawer.locator('.app-panel-close').click()
        await drawer.waitFor({ state: 'hidden' })
        await page.getByRole('row').filter({ hasText: '已失效' }).waitFor()
        assert.equal(await current.count(), 0)
        assert.equal(lifecycleActionCount, 0)
        await page.reload()
        await waitForView(page, 'history')
        await page.getByRole('row').filter({ hasText: '已失效' }).waitFor()
        assert.equal(await current.count(), 0)
        await page.getByRole('navigation', { name: '开发页面导航' }).getByRole('link', { name: '交付核对', exact: true }).click()
        await page.locator('[data-station="candidate"]').click()
        assert.equal(await page.getByRole('link', { name: '制品核验', exact: true }).count(), 0)
        await page.getByRole('navigation', { name: '开发页面导航' }).getByRole('link', { name: '版本与发布', exact: true }).click()
        await page.getByRole('tab', { name: '版本与部署', exact: true }).click()
        await waitForView(page, 'versions')
        const running = { ...ready, id: 'f0000003-0000-4000-8000-000000000003', status: 'running', terminal: false, issues: [], events: [{ at: ready.updatedAt, status: 'running', message: 'target write started with the fixed promotion contract' }], idempotency: operationIdempotency('f0000003-0000-4000-8000-000000000003', { attempt: 3, retryOfOperationId: ready.id }) }
        running.retry = deliveryOperationRetryPolicy(running)
        lifecycleSummary.operations.unshift(running)
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        await current.getByText('执行中', { exact: true }).waitFor()
        assert.equal(await current.getByRole('button', { name: '放弃计划', exact: true }).count(), 0)
        await selectDeploymentEnvironment(page, 'customer-test-133')
        await waitForView(page, 'versions')
        await current.waitFor({ state: 'detached' })
        assert.equal(await current.count(), 0)
        await selectDeploymentEnvironment(page, 'demo-133')
        await current.waitFor({ state: 'visible' })
        Object.assign(running, { status: 'not_proven', terminal: true })
        running.retry = deliveryOperationRetryPolicy(running)
        running.events.push({ at: running.updatedAt, status: 'not_proven', message: 'target outcome unknown' })
        await page.getByRole('button', { name: '刷新状态', exact: true }).click()
        const scope = page.getByRole('region', { name: '版本发布范围', exact: true })
        const pending = scope.getByRole('status', { name: '1 条操作结果待核对', exact: true })
        await pending.waitFor()
        assert.equal(await pending.innerText(), '1 条待核对')
        const review = scope.getByRole('button', { name: '核对结果', exact: true })
        const [targetBox, reviewBox] = await Promise.all([scope.locator('.erp-dev-version-target-select').boundingBox(), review.boundingBox()])
        assert(Math.abs(targetBox.y - reviewBox.y) <= 1, '待核对操作与部署环境同行')
        await review.click()
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await drawer.waitFor({ state: 'hidden' })
        await review.and(page.locator(':focus')).waitFor()
        assert.equal(await current.count(), 0)
        await switchVersionView('发布记录')
        const history = page.getByRole('region', { name: '操作记录', exact: true })
        const checkResult = history.getByRole('button', { name: '核对结果', exact: true })
        await checkResult.waitFor()
        const filters = page.locator('.erp-dev-version-context[data-workbench-area="operations"]').getByRole('search', { name: '筛选发布与部署记录' })
        const notice = history.getByText('1 条操作结果待核对', { exact: true })
        assert((await filters.boundingBox()).y < (await notice.boundingBox()).y, '核对结果提示显示在筛选下方')
        await checkResult.click()
        const historyDetail = page.getByRole('dialog', { name: '版本部署详情', exact: true })
        await historyDetail.waitFor()
        await historyDetail.getByRole('button', { name: '关闭', exact: true }).click()
        await historyDetail.waitFor({ state: 'hidden' })
        await checkResult.and(page.locator(':focus')).waitFor()
        assert.equal(lifecycleActionCount, 0)
        await assertNoHorizontalOverflow(page, 'plan lifecycle complete')
      },
    },
  ]
}
