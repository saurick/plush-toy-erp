import { expect } from 'playwright/test'
import { DEV_WORKSPACE_DOMAINS } from '../../src/dev-workbench/config/devWorkspaceDomains.mjs'
import { DEV_WORKSPACE_TOOLS, resolveDevWorkspaceTool } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { readPageMetrics } from './pageLayoutMetrics.mjs'
import { installChangeList } from './devBusinessNavigationAcceptance.mjs'
import { installContractReviewFixture } from './devWorkbenchDirectoryScenarios.mjs'
import { checkDensitySample } from './pageLayoutDensity.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { installDeliverySummaryRoute } from './devVersionCenterScenarios.mjs'
import { installDatabaseMigrationFixture } from './devDeliveryWorkspaceScenarios.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'
import { selectAppearance } from './devWorkbenchThemeScenarios.mjs'
import { chooseNodeObject } from './modelWorkspaceMenu.mjs'
import { measureWorkbenchAreas, workbenchAreas as selectors } from './pageLayoutAreas.mjs'

export async function auditWorkbenchLayouts(page, density, theme) {
  if (density) await installChangeList(page)
  await installContractReviewFixture(page)
  await installDeliverySummaryRoute(page)
  await installDatabaseMigrationFixture(page)
  await installPermissionRelationshipMock(page)
  await installDataPreparationBrowserRoutes(page, createDataPreparationBrowserFixture())
  const evidence = []
  const origin = page.url()
  if (!new URL(origin).pathname.startsWith('/__dev/')) await page.goto(new URL('/__dev/product-core', origin).href)
  const root = page.locator('.erp-dev-workspace-page').first()
  for (const [mode, width] of [['light', 1440], ['dark', 1024]]) {
    if (theme && mode !== theme) continue
    await page.setViewportSize({ width, height: 900 })
    await selectAppearance(page, mode, 'blue')
    for (const tool of DEV_WORKSPACE_TOOLS) {
      for (const view of [...tool.views, ...tool.subviews]) {
        const entry = view === tool.views[0]
        const route = entry ? tool.route + tool.search : view.route + view.search
        await page.goto(new URL(route, origin).href, { waitUntil: 'domcontentloaded' })
        const title = root.locator('.erp-dev-page-header h1').first()
        await title.waitFor()
        const actualTitle = (await title.innerText()).trim()
        if (actualTitle !== (view.standaloneDocument ? view.label : tool.label)) {
          throw new Error(`${route} 未进入目标工作区，实际标题为 ${actualTitle}`)
        }
        const domain = DEV_WORKSPACE_DOMAINS.find((item) => item.tools.includes(tool))
        await expect(root.locator('.erp-dev-workspace-nav__secondary')).toHaveCount(5)
        await expect(root.locator('.erp-dev-workspace-nav__routes a')).toHaveCount(17)
        const group = root.getByRole('group', { name: `${domain.label}工作入口`, exact: true })
        await expect(group.locator('a[aria-current="page"]')).toHaveText(tool.label)
        if (tool.key === 'customer-config' && view.primaryLabel) {
          await root.getByRole('tab', { name: view.label, selected: true, exact: true }).waitFor()
        }
        if (entry) {
          const tabs = root.locator('.erp-dev-page-header [role="tab"]:visible')
          if (tool.views.length > 1 || await tabs.count()) {
            await expect(tabs).toHaveCount(tool.views.length)
            await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
            await expect(tabs.first()).toHaveAccessibleName(view.label)
          }
        }
        if (view.standaloneDocument || tool.views.length === 1) {
          await expect(root.locator('.erp-dev-page-header [role="tablist"]')).toHaveCount(0)
        } else {
          await expect(root.locator('.erp-dev-page-header [role="tablist"]')).toHaveCount(1)
          await root.locator('.erp-dev-page-header').getByRole('tab', { name: view.primaryLabel || view.label, exact: true, selected: true }).waitFor({ timeout: 10000 })
        }
        await root.locator(`:is(${selectors.content}):visible`).first().waitFor({ timeout: 10000 })
        if (tool.key === 'ui-design' && view.value === 'preview') {
          await page.frameLocator('iframe.erp-dev-erp-design-frame').locator('#root[data-erp-path]').waitFor({ state: 'attached' })
        }
        await root.locator('[aria-busy="true"]:visible').first().waitFor({ state: 'hidden', timeout: 12000 })
        await waitForFiniteAnimations(page)
        const result = await root.evaluate(measureWorkbenchAreas, { mode, selectors })
        const metrics = await readPageMetrics(root, Object.values(selectors), route)
        result.errors.push(...metrics.errors)
        const observed = await root.evaluate(() => ({
          url: location.href, mode: document.documentElement.dataset.erpTheme, width: innerWidth,
        }))
        const url = new URL(observed.url)
        if (url.origin !== new URL(origin).origin || resolveDevWorkspaceTool(url.pathname, url.search, url.hash)?.view !== view) {
          throw new Error(`${route} 巡检落点与登记视图不一致`)
        }
        const reader = root.locator('[data-selected-node]:visible').first()
        if (await reader.getByRole('tablist', { name: '节点内容' }).count()) {
          result.nodeViews = await inspectNodeViews(page, reader)
          for (const { name, errors } of result.nodeViews) {
            result.errors.push(...errors.map((error) => `${name} · ${error}`))
          }
        }
        evidence.push({ route, width: observed.width, mode: observed.mode, ...result, metrics })
        if (density && !view.primaryLabel && mode === 'light') await checkDensitySample(page, route, density)
        console.info('[workbench-layout]', mode, route, result.gaps, result.errors)
      }
    }
  }
  return evidence
}

// 图源是异步加载的。等待登记图形和工具真正就绪，避免把尚未渲染判成无图。
async function inspectNodeViews(page, reader) {
  const results = []
  const tabs = reader.getByRole('tablist', { name: '节点内容' })
  const area = reader.getByRole('tabpanel')
  const inspect = async (name) => {
    for (const graph of await area.locator('[data-business-flow]').all()) {
      await expect(graph).toHaveAttribute('data-graph-status', 'rendered')
      await expect(graph.locator('.erp-diagram-view-controls')).toBeVisible()
    }
    await waitForFiniteAnimations(page, { selector: '[data-selected-node]' })
    const report = await area.evaluate(measureWorkbenchAreas, { panesOnly: true })
    results.push({ name, ...report })
  }
  for (const tab of await tabs.getByRole('tab').all()) {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await area.waitFor()
    const views = await area.getByRole('group', { name: '节点查阅方式' }).getByRole('button').all()
    for (const view of views.length ? views : [null]) {
      if (view) {
        await view.click()
        await expect(view).toHaveAttribute('aria-pressed', 'true')
      }
      const name = [await tab.innerText(), view && await view.innerText()].filter(Boolean).join(' / ')
      const picker = area.getByRole('button', { name: /^(状态对象|审批流程|事实对象)：/u })
      if (!await picker.count()) {
        await inspect(name)
        continue
      }
      const label = (await picker.getAttribute('aria-label')).split('：')[0]
      await picker.click()
      const popup = page.getByRole('dialog', { name: `选择${label}`, exact: true })
      await popup.waitFor()
      const count = await popup.locator('button[aria-pressed]').count()
      expect(count).toBeGreaterThan(1)
      await popup.getByRole('button', { name: `关闭${label}面板` }).click()
      for (let i = 0; i < count; i++) {
        await chooseNodeObject(area, label, i, count)
        await inspect(`${name} / ${await picker.innerText()}`)
      }
    }
  }
  return results
}
