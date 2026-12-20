import { DEV_WORKSPACE_TOOLS } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { measurePageMetrics } from './pageLayoutMetrics.mjs'
import { installChangeList } from './devBusinessNavigationAcceptance.mjs'
import { checkDensitySample } from './pageLayoutDensity.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { installDeliverySummaryRoute } from './devVersionCenterScenarios.mjs'
import { installDatabaseMigrationFixture } from './devDeliveryWorkspaceScenarios.mjs'
import { installPermissionRelationshipMock } from './permissionRelationshipScenarios.mjs'
import { createDataPreparationBrowserFixture, installDataPreparationBrowserRoutes } from './devDataPreparationScenarios.mjs'
import { selectAppearance } from './devWorkbenchThemeScenarios.mjs'

// 只测页面层。目录与阅读栏共同构成正文，图内控件、嵌入表格不另计一块。
const selectors = {
  title: '.erp-dev-page-header',
  operations: '[data-workbench-area="operations"], .erp-business-operation-panel',
  content: '[data-workbench-area="content"], .erp-business-data-table-card, .erp-dev-docs-shell, .erp-dev-skills__workspace, .erp-design-reader-pane',
}

function measure(root, { mode, selectors }) {
  const visible = (node) => node.getClientRects().length && node.offsetHeight && getComputedStyle(node).visibility === 'visible'
  const nodes = [...root.querySelectorAll(Object.values(selectors).join(','))]
    .filter((node) => visible(node) && !node.closest('[role="dialog"]'))
  const panels = nodes.filter((node) => !nodes.some((other) => other !== node && other.contains(node)))
  const kinds = panels.map((node) => Object.keys(selectors).find((key) => node.matches(selectors[key])))
  const reading = panels.some((node) => node.matches('.erp-design-reader-pane'))
  const errors = []
  if (kinds.join('/') !== (reading ? 'title/content' : 'title/operations/content')) errors.push('分区数量或顺序')
  if (document.documentElement.dataset.erpTheme !== mode) errors.push('主题未生效')
  if (document.documentElement.scrollWidth > innerWidth + 1) errors.push('页面横向溢出')
  const expected = parseFloat(getComputedStyle(root).getPropertyValue('--erp-page-gap'))
  const gaps = panels.slice(1).map((node, i) => node.getBoundingClientRect().top - panels[i].getBoundingClientRect().bottom)
  if (!expected || gaps.some((gap) => Math.abs(gap - expected) > 1)) errors.push('间距不一致')
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;background:var(--erp-surface-bg)'
  root.append(probe)
  const surface = getComputedStyle(probe).backgroundColor
  probe.remove()
  const content = panels.find((node) => node.matches(selectors.content))
  for (const panel of panels) {
    if (panel.matches('.erp-dev-docs-shell, .erp-dev-skills__workspace')) continue
    if (getComputedStyle(panel).backgroundColor !== surface) errors.push('分区底色')
    if (!panel.matches(selectors.operations)) continue
    if (panel.querySelectorAll('a, button, input, [role="tab"]').length === 1 && panel.querySelector('a')) errors.push('链接独占操作区')
    for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
      if (content && parent.contains(content) && getComputedStyle(parent).backgroundColor === surface) {
        errors.push('操作和正文共用外框')
        break
      }
      if (parent === root) break
    }
  }
  return { kinds, gaps, errors }
}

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
      for (const view of tool.views) {
        const route = view.route + view.search
        await page.goto(new URL(route, origin).href, { waitUntil: 'domcontentloaded' })
        await root.getByRole('heading', { name: tool.label, level: 1, exact: true }).waitFor()
        if (tool.views.length > 1) {
          await root.locator('.erp-dev-page-header').getByRole('tab', { name: view.label, exact: true, selected: true }).waitFor({ timeout: 10000 })
        }
        await root.locator(`:is(${selectors.content}):visible`).first().waitFor({ timeout: 10000 })
        if (route === '/__dev/ui-design') {
          await page.frameLocator('iframe.erp-dev-erp-design-frame').locator('#root[data-erp-path]').waitFor({ state: 'attached' })
        }
        await waitForFiniteAnimations(page)
        const result = await root.evaluate(measure, { mode, selectors })
        const metrics = await root.evaluate(measurePageMetrics, Object.values(selectors))
        result.errors.push(...metrics.errors)
        evidence.push({ route, width, mode, ...result, metrics })
        if (density && mode === 'light') await checkDensitySample(page, route, density)
        console.info('[workbench-layout]', mode, route, result.gaps, result.errors)
      }
    }
  }
  return evidence
}
