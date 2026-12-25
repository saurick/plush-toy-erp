import { DEV_WORKSPACE_TOOLS } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { CUSTOMER_CONFIG_REVIEW_TABS, REVIEW_FIELDS } from '../../src/dev-workbench/pages/customer-config/navigation.mjs'
import { readPageMetrics } from './pageLayoutMetrics.mjs'
import { installChangeList } from './devBusinessNavigationAcceptance.mjs'
import { checkDensitySample } from './pageLayoutDensity.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { installDeliverySummaryRoute } from './devVersionCenterScenarios.mjs'
import { installDatabaseMigrationFixture } from './devDeliveryWorkspaceScenarios.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'
import { selectAppearance } from './devWorkbenchThemeScenarios.mjs'
import { measureWorkbenchAreas, workbenchAreas as selectors } from './pageLayoutAreas.mjs'

export async function auditWorkbenchLayouts(page, density) {
  if (density) await installChangeList(page)
  await installDeliverySummaryRoute(page)
  await installDatabaseMigrationFixture(page)
  await installPermissionRelationshipMock(page)
  await installDataPreparationBrowserRoutes(page, createDataPreparationBrowserFixture())
  const evidence = []
  const origin = page.url()
  if (!new URL(origin).pathname.startsWith('/__dev/')) await page.goto(new URL('/__dev/product-core', origin).href)
  const root = page.locator('.erp-dev-workspace-page').first()
  for (const [mode, width] of [['light', 1440], ['dark', 1024]]) {
    await page.setViewportSize({ width, height: 900 })
    await selectAppearance(page, mode, 'blue')
    for (const tool of DEV_WORKSPACE_TOOLS) {
      const review = tool.key === 'customer-config' ? CUSTOMER_CONFIG_REVIEW_TABS
        .filter(({ value }) => value !== REVIEW_FIELDS)
        .map(({ value, label }) => ({ route: tool.route, search: `?view=preflight&section=${value}`, label, primaryLabel: tool.views[0].label })) : []
      for (const view of [...tool.views, ...tool.subviews, ...review]) {
        const route = view.route + view.search
        await page.goto(new URL(route, origin).href, { waitUntil: 'domcontentloaded' })
        const title = root.locator('.erp-dev-page-header h1').first()
        await title.waitFor()
        const actualTitle = (await title.innerText()).trim()
        if (actualTitle !== tool.label && !(view.primaryLabel && actualTitle === view.label)) {
          throw new Error(`${route} 未进入目标工作区，实际标题为 ${actualTitle}`)
        }
        if (review.includes(view)) {
          await root.getByRole('tab', { name: view.label, selected: true, exact: true }).waitFor()
        }
        if (view.headerAction) {
          const action = root.locator('.erp-dev-page-header').getByRole('link', { name: view.headerAction, exact: true })
          await action.waitFor({ state: 'detached', timeout: 10000 })
          await root.getByRole('heading', { name: view.label, exact: true }).waitFor({ timeout: 10000 })
        } else if (!view.primaryLabel && tool.views.length > 1) {
          await root.locator('.erp-dev-page-header').getByRole('tab', { name: view.label, exact: true, selected: true }).waitFor({ timeout: 10000 })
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
        evidence.push({ route, width, mode, ...result, metrics })
        if (density && !view.primaryLabel && mode === 'light') await checkDensitySample(page, route, density)
        console.info('[workbench-layout]', mode, route, result.gaps, result.errors)
      }
    }
  }
  return evidence
}
