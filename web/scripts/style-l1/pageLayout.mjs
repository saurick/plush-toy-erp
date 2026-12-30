import { writeFile } from 'node:fs/promises'
import { DARK_WORKBENCH_SCENARIO, layoutScenarios, DIAGNOSTIC_ROUTE, LAYOUT_SAMPLES, LAYOUT_SCENARIO, LAYOUT_WIDTHS, validDensityEvidence } from '../../../scripts/qa/lib/page-layout-plan.mjs'
import { getBusinessModule } from '../../src/erp/config/businessModules.mjs'
import { PRODUCT_CHANGE_API } from '../../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { installMissingCoverage } from './devTestingOverviewAssertions.mjs'
import { installDiagnosticPlan } from './devQualityGateLayoutScenarios.mjs'
import { createQualityGateStyleSummary } from './devQualityGateScenarios.mjs'
import { erpPreviewExpectedConsoleErrors } from './devERPDesignPreviewScenarios.mjs'
import { auditWorkbenchLayouts } from './pageLayoutWorkbench.mjs'
import { verifyAreaGuards } from './pageLayoutAreaGuards.mjs'
import { verifyTableSpacingGuards } from './pageLayoutTables.mjs'
import { verifyButtonSpacingGuards } from './buttonSpacingAssertions.mjs'
import { checkToolbarInsets, verifyToolbarInsetGuards } from './businessTableAssertions.mjs'
import { readPageMetrics } from './pageLayoutMetrics.mjs'
import { checkDensitySample } from './pageLayoutDensity.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export const businessContentSelector = '.erp-business-data-table-card, .erp-progress-list-panel, .erp-business-visual-frame, .erp-statistics-content, [data-page-area="content"]'

const business = [
  '.erp-business-page-header-card',
  '.erp-business-operation-panel, .erp-statistics-toolbar, [data-page-area="operations"]',
  businessContentSelector,
]

function layoutSelectors(route) {
  if (route === DIAGNOSTIC_ROUTE) {
    return ['.erp-dev-workspace-page', '.erp-dev-page-header', '[data-workbench-area="operations"]', '[data-workbench-area="content"]']
  }
  if (route.startsWith('/__dev/ui-design')) {
    return ['.erp-workbench-layout-example', ...['title', 'operations', 'content'].map((kind) => `[data-demo-workbench-area="${kind}"]`)]
  }
  if (route === '/__dev/flow-explorer') {
    return ['.erp-model-page', '.erp-dev-page-header', '[data-workbench-area="operations"]', '[data-workbench-area="content"]']
  }
  if (route.startsWith('/__dev/flow-explorer?library=')) {
    return ['.erp-dev-workspace-page', '.erp-dev-page-header', '.erp-dev-flow-node-catalog [data-workbench-area="operations"]', '.erp-dev-flow-node-catalog [data-workbench-area="content"]']
  }
  if (route.startsWith('/__dev/flow-explorer')) {
    return ['.erp-dev-flow-explorer-page', '.erp-dev-page-header', '[data-workbench-area="operations"]', '[data-workbench-area="content"]']
  }
  if (route === '/__dev/product-core') {
    return ['.erp-dev-workspace-page', '.erp-dev-page-header', ...business.slice(1)]
  }
  return ['.erp-admin-outlet', ...business]
}

export async function checkPageLayout(page, route, assert) {
  const [scope, ...selectors] = layoutSelectors(route)
  const root = page.locator(scope).first()
  if (scope === '.erp-workbench-layout-example') {
    await root.waitFor()
    assert.equal(await root.locator('[data-workbench-area]').count(), 0, '布局示意不注册页面分区')
  }
  await root.locator(`:is(${selectors[2]}):visible`).first().waitFor({ timeout: 12000 })
  if (route === DIAGNOSTIC_ROUTE) {
    const areas = await root.locator('[data-workbench-area]:visible').evaluateAll((nodes) => nodes.map((node) => node.dataset.workbenchArea))
    assert.deepEqual(areas, ['title', 'operations', 'content'], '本机诊断只保留页头、操作区和一个正文区')
    const content = root.locator(selectors[2])
    assert.equal(await content.getByRole('region', { name: '当前质量门禁上下文' }).count(), 1)
    assert.equal(await root.getByRole('link', { name: 'GitLab 流水线' }).count(), 1)
    await content.locator('.erp-dev-quality-history table').waitFor({ state: 'visible' })
    assert.equal(await content.locator('details').count(), 0)
  }
  await page.evaluate(() => document.fonts.ready)
  await waitForFiniteAnimations(page)
  const result = await root.evaluate((element, areas) => {
    const nodes = areas.map((selector) => [...element.querySelectorAll(selector)].find((node) =>
      node.getBoundingClientRect().height > 0 && getComputedStyle(node).visibility !== 'hidden'
    ))
    if (nodes.some((node) => !node)) return null
    const [title, controls, content] = nodes
    // 分栏的手柄和栏间留白不属于内容底色。逐栏读取，任何一栏缺少底色都不能通过。
    const panes = content.matches('.app-split-layout[data-workbench-area="content"]')
      ? [...content.children].filter((node) => !node.matches('[role="slider"]') && node.getClientRects().length)
      : []
    const colors = panes.map((pane) => getComputedStyle(pane).backgroundColor)
    const fills = nodes.map((node) => getComputedStyle(node).backgroundColor)
    const [firstPane] = colors
    if (colors.length >= 2 && colors.every((color) => color === firstPane)) fills[2] = firstPane
    const gaps = [controls.getBoundingClientRect().top - title.getBoundingClientRect().bottom,
      content.getBoundingClientRect().top - controls.getBoundingClientRect().bottom]
    const probe = document.createElement('span')
    probe.style.cssText = 'position:absolute;visibility:hidden;background:var(--erp-surface-bg)'
    element.append(probe)
    const background = getComputedStyle(probe).backgroundColor
    probe.remove()
    const sharedSurface = [controls, content].some((node, index) => {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if (parent.contains(nodes[index]) && getComputedStyle(parent).backgroundColor === background) return true
        if (parent === element) break
      }
      return false
    })
    return {
      expected: parseFloat(getComputedStyle(element).getPropertyValue('--erp-page-gap')),
      gaps,
      sharedSurface,
      background,
      fills,
      paneFills: colors,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }
  }, selectors)
  const label = `${route} ${page.viewportSize().width}px`
  const actual = new URL(page.url())
  const target = new URL(route.startsWith('/') ? route : '/erp/' + route, actual)
  assert.equal(actual.pathname, target.pathname, `${label} 未到达目标页`)
  for (const [key, value] of target.searchParams) {
    assert.equal(actual.searchParams.get(key), value, `${label} 未到达指定视图 ${key}`)
  }
  assert(result && result.expected > 0, `${label} 缺少独立页头、操作区或内容区`)
  assert.equal(result.sharedSurface, false, `${label} 不能共用外层内容底色`)
  assert(result.gaps.every((gap) => Math.abs(gap - result.expected) <= 1),
    `${label} 操作区上下各保留一层页面间距 ${JSON.stringify(result)}`)
  assert(result.paneFills.every((fill) => fill === result.background), `${label} 每个可见内容栏都须使用主题底色 ${JSON.stringify(result)}`)
  assert(result.fills.every((fill) => fill === result.background) && result.background !== 'rgba(0, 0, 0, 0)',
    `${label} 三个区域须独立使用主题底色 ${JSON.stringify(result)}`)
  assert(result.overflow <= 1, `${label} 页面存在横向溢出`)
  if (scope === '.erp-admin-outlet') {
    result.metrics = await readPageMetrics(root, selectors, route)
    assert.deepEqual(result.metrics.errors, [], label)
  } else {
    await checkToolbarInsets(root, label)
  }
  return result
}

export function pageLayoutScenarios({ assert, customerRuntimeEffectiveSession, outputDir, path }, parallel) {
  const routes = process.env.STYLE_L1_LAYOUT_ROUTES
    ? JSON.parse(process.env.STYLE_L1_LAYOUT_ROUTES)
    : LAYOUT_SAMPLES
  assert(Array.isArray(routes) && routes.length && routes.every((route) => /^\/(?:erp|__dev)\/[a-z0-9/?=&_-]+$/iu.test(route)))
  const runDensity = process.env.STYLE_L1_LAYOUT_DENSITY === '1' ||
    (process.env.STYLE_L1_LAYOUT_DENSITY == null && !process.env.STYLE_L1_LAYOUT_ROUTES)
  const workbench = layoutScenarios(routes).includes(DARK_WORKBENCH_SCENARIO)
  const split = parallel && workbench
  async function auditTheme(page, density, theme) {
    const catalogue = await auditWorkbenchLayouts(page, density, theme)
    const file = theme ? 'workbench-layouts-' + theme + '.json' : 'workbench-layouts.json'
    await writeFile(path.join(outputDir, file), JSON.stringify(catalogue, null, 2))
    assert.deepEqual(catalogue.filter(({ errors }) => errors.length), [], '控制台页头、操作区与内容区须顺序一致且各自独立')
  }
  // 月度成本是产品页，客户岗位菜单默认隐藏。只在布局巡检命中该页时补入模拟会话。
  const cost = getBusinessModule('production-monthly-cost')
  const session = routes.includes(cost.path) && !customerRuntimeEffectiveSession.pages.includes(cost.key)
    ? { ...customerRuntimeEffectiveSession, pages: [...customerRuntimeEffectiveSession.pages, cost.key] }
    : customerRuntimeEffectiveSession
  const layout = {
    name: LAYOUT_SCENARIO,
    expectedConsoleErrorPatterns: workbench ? erpPreviewExpectedConsoleErrors : [],
    path: routes[0],
    visitsDevWorkbench: true,
    auth: 'admin',
    effectiveSession: session,
    viewport: { width: 1440, height: 900 },
    beforeNavigate: async (page) => {
      await page.route(`**${PRODUCT_CHANGE_API}`, (route) => route.fulfill({ json: { records: [] } }))
      // 菜单巡检还会打开测试和诊断页，布局不能依赖本机生成的覆盖率报告。
      if (workbench) {
        await installMissingCoverage(page)
        await installDiagnosticPlan(page, { localGate: 'focused', writes: 0 })
        const summary = createQualityGateStyleSummary('history')
        await page.route('**/__dev/api/qa/quality-gates', (route) => route.fulfill({ json: summary }))
      }
    },
    verify: async (page) => {
      const areas = await verifyAreaGuards(page, assert)
      await writeFile(path.join(outputDir, 'layout-area-guards.json'), JSON.stringify(areas, null, 2))
      const guards = await verifyTableSpacingGuards(page, assert)
      guards.toolbars = await verifyToolbarInsetGuards(page)
      await writeFile(path.join(outputDir, 'table-spacing-guards.json'), JSON.stringify(guards, null, 2))
      const buttons = await verifyButtonSpacingGuards(page)
      await writeFile(path.join(outputDir, 'button-spacing-guards.json'), JSON.stringify(buttons, null, 2))
      const report = []
      const density = runDensity ? { durationMs: 0 } : null
      for (const route of routes) {
        if (route !== routes[0]) await page.goto(new URL(route, page.url()).href, { waitUntil: 'domcontentloaded' })
        if (route === DIAGNOSTIC_ROUTE) await page.getByText(/当前工作区没有匹配的诊断记录/u).waitFor()
        for (const width of LAYOUT_WIDTHS) {
          await page.setViewportSize({ width, height: 900 })
          const result = await checkPageLayout(page, route, assert)
          report.push({ route, width, ...result })
          if (density && width === LAYOUT_WIDTHS[0] && route.startsWith('/erp/')) {
            await checkDensitySample(page, route, density)
          }
          console.info('[layout]', route, width, result.gaps)
        }
      }
      if (workbench) {
        await auditTheme(page, density, split ? 'light' : undefined)
      }
      if (density) {
        await writeFile(path.join(outputDir, 'layout-density.json'), JSON.stringify(density, null, 2))
        assert(validDensityEvidence(density), `密度、弹层或分栏实测不符 ${JSON.stringify(density)}`)
        console.info('[layout-density]', density.durationMs, 'ms')
      }
      await writeFile(path.join(outputDir, `${LAYOUT_SCENARIO}.json`), JSON.stringify(report, null, 2))
    },
  }
  if (!split) return [layout]
  // 独立上下文保留相同登录、请求夹具、控制台异常与清理检查。
  return [layout, {
    ...layout,
    name: DARK_WORKBENCH_SCENARIO,
    verify: (page) => auditTheme(page, runDensity ? { durationMs: 0 } : null, 'dark'),
  }]
}
