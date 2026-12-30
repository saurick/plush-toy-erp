import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement as h } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'
import { resolveDevWorkspaceTool, devWorkspaceViewSearch } from './devWorkspaceTools.mjs'
import * as routes from './devRoutes.mjs'
import { DEV_PAGE_TITLE_BY_ROUTE } from './devRoutes.mjs'
import { createDevLazyRoute, loadDevRouteModule } from './devRouteModules.mjs'

const devPageNavSource = readFileSync(
  new URL('../components/DevPageNav.jsx', import.meta.url),
  'utf8'
)
const devRoutesSource = readFileSync(
  new URL('../DevWorkbenchRoutes.jsx', import.meta.url),
  'utf8'
)
const devRouteModulesSource = readFileSync(
  new URL('./devRouteModules.mjs', import.meta.url),
  'utf8'
)
const devNavigationStyles = readFileSync(
  new URL('../styles/dev-navigation.css', import.meta.url),
  'utf8'
)

test('项目 Skill 旧书签仍选择默认主视图，各页签初次进入不串用查询', () => {
  const path = routes.DEV_PROJECT_SKILLS_ROUTE
  const { tool, view } = resolveDevWorkspaceTool(path)
  for (const search of ['', '?q=git', '?topic=verify', '?skill=plush-test-governance', '?skill=a&topic=b&step=c&conditions=d&q=e']) {
    assert.equal(resolveDevWorkspaceTool(path, search).primaryView, view)
    for (const target of tool.views.slice(1)) {
      assert.equal(devWorkspaceViewSearch(target, path, search), target.search)
      assert.equal(resolveDevWorkspaceTool(path, `${target.search}&q=test`).primaryView, target)
      assert.equal(devWorkspaceViewSearch(view, path, `${target.search}&q=test`), '')
    }
  }
})

test('dev route module registry covers every titled workbench route', () => {
  const lazyRouteRegistrations = [
    ...devRoutesSource.matchAll(
      /createDevLazyRoute\(\s*(DEV_[A-Z_]+_ROUTE),\s*\(\) => import\('[^']+'\)(?:,\s*(DEV_[A-Z_]+_ROUTE))?\s*\)/gu
    ),
  ].flatMap(([, route, alias]) => alias ? [route, alias] : [route])
  for (const path of ['product-engineering', 'development-resources']) {
    assert.ok(devRoutesSource.includes(`path="${path}" element={<WorkspaceRedirect />}`))
  }

  assert.match(devRoutesSource, /<Route index element=\{<Navigate to=\{DEV_FLOW_EXPLORER_ROUTE\} replace \/>\} \/>/u)
  assert.deepEqual(
    [routes.DEV_HUB_ROUTE, routes.DEV_PRODUCT_ENGINEERING_ROUTE, routes.DEV_DEVELOPMENT_RESOURCES_ROUTE, ...lazyRouteRegistrations.map((key) => routes[key])].sort(),
    Object.keys(DEV_PAGE_TITLE_BY_ROUTE).sort()
  )
  assert.equal(
    new Set(lazyRouteRegistrations).size,
    lazyRouteRegistrations.length
  )
  assert.match(devRoutesSource, /createDevLazyRoute/u)
  assert.doesNotMatch(devRoutesSource, /lazyWithDynamicImportRetry/u)
  assert.match(devRouteModulesSource, /const routeImporters = new Map\(\)/u)
  assert.match(devRouteModulesSource, /const modulePromises = new Map\(\)/u)
  assert.match(
    devRouteModulesSource,
    /routeImporters\.get\(routePathname\)[\s\S]*modulePromises\.get\(importer\)[\s\S]*loadWithDynamicImportRetry\(importer\)/u
  )
})

test('lazy route aliases share the same registered import', async () => {
  const module = { default: () => null }
  createDevLazyRoute('/preview/a', async () => module, '/preview/b')
  const primary = loadDevRouteModule('/preview/a')
  assert.equal(loadDevRouteModule('/preview/b'), primary)
  assert.equal(await primary, module)
})

test('dev navigation shows the latest route intent while a lazy route is pending', () => {
  assert.match(
    devPageNavSource,
    /const \[navigationIntent, setNavigationIntent\] = useState/u
  )
  assert.match(
    devPageNavSource,
    /navigationIntent\.sourcePathname === routedPathname[\s\S]*navigationIntent\.targetPathname !== routedPathname/u
  )
  assert.match(
    devPageNavSource,
    /const currentPathname = routePending[\s\S]*navigationIntent\.targetPathname[\s\S]*routedPathname/u
  )
  assert.match(devPageNavSource, /aria-busy=\{routePending \|\| undefined\}/u)
  assert.match(devPageNavSource, /onClick=\{\(event\) => selectTool\(event, \{ route: item\.route, search \}/u)
  assert.match(devPageNavSource, /aria-current=\{active \? 'page' : undefined\}/u)
  assert.match(
    devPageNavSource,
    /if \(isPlainRouteClick\(event\) && sameRoute && onViewChange\?\.\(view, active\)\) \{[\s\S]*?return[\s\S]*?workspace\.selectTool\(event,/u
  )
})

test('诊断记录回点执行记录，保留报告来源和原记录查询', async (t) => {
  const ui = await createReactTestHarness(t)
  const { DevWorkspaceNavigation, DevPageHeaderNavigation } = await import('../components/DevPageNav.jsx')
  let current
  function Navigation() {
    current = useLocation()
    return h(DevWorkspaceNavigation, null, h(DevPageHeaderNavigation))
  }
  const state = { reportReturn: '/__dev/testing?view=pressure', recordsReturn: '?view=archive&section=batches&batch=sample' }
  const initialEntries = [{ pathname: '/__dev/quality-gates', search: '?view=run', state }]
  await ui.render(h(MemoryRouter, { initialEntries }, h(Navigation)))
  const archive = ui.container.querySelector('[role="tab"][aria-selected="true"]')
  assert.equal(archive.textContent, '执行记录')
  await ui.act(() => archive.click())
  assert.equal(current.pathname + current.search, '/__dev/testing?view=archive&section=batches')
  assert.deepEqual(current.state, state)
})

test('dev navigation ignores active re-clicks and preserves modified-link behavior', () => {
  assert.match(
    devPageNavSource,
    /function isPlainRouteClick\(event\)[\s\S]*!event\.metaKey[\s\S]*!event\.altKey[\s\S]*!event\.ctrlKey[\s\S]*!event\.shiftKey/u
  )
  assert.match(
    devPageNavSource,
    /if \(targetPathname === currentPathname && targetSearch === currentSearch && \(routePending \|\| !location\.hash\)\) \{[\s\S]*event\.preventDefault\(\)[\s\S]*return/u
  )
  assert.match(
    devPageNavSource,
    /event\.preventDefault\(\)\s*if \(targetPathname === routedPathname\) onActiveRouteClick\?\.\(\)\s*return/u
  )
  assert.match(
    devPageNavSource,
    /setNavigationIntent\(\{[\s\S]*sourcePathname: routedPathname,[\s\S]*targetPathname,[\s\S]*\}\)/u
  )
})

test('dev navigation clears settled intent before browser history revisits its source', () => {
  assert.match(
    devPageNavSource,
    /const EMPTY_NAVIGATION_INTENT = Object\.freeze\(\{[\s\S]*sourcePathname: '',[\s\S]*targetPathname: '',[\s\S]*\}\)/u
  )
  assert.match(devPageNavSource, /if \(reading \|\| source\) return undefined/u)
  assert.match(
    devPageNavSource,
    /useEffect\(\(\) => \{[\s\S]*setNavigationIntent\(\(currentIntent\) => \{[\s\S]*const stillPending =[\s\S]*currentIntent\.sourcePathname === routedPathname[\s\S]*currentIntent\.targetPathname !== routedPathname[\s\S]*return stillPending \? currentIntent : EMPTY_NAVIGATION_INTENT[\s\S]*\}\)[\s\S]*\}, \[routedPathname, reading, source\]\)/u
  )
})

test('browser Back clears a pending target while Forward projects its new target', () => {
  assert.match(
    devPageNavSource,
    /const handleHistoryNavigation = \(\) => \{[\s\S]*const targetPathname = normalizePathname\(window\.location\.pathname\)[\s\S]*targetPathname === routedPathname[\s\S]*EMPTY_NAVIGATION_INTENT[\s\S]*sourcePathname: routedPathname,[\s\S]*targetPathname,/u
  )
  assert.match(
    devPageNavSource,
    /window\.addEventListener\('popstate', handleHistoryNavigation\)[\s\S]*window\.removeEventListener\('popstate', handleHistoryNavigation\)/u
  )
})

test('dev navigation preloads routes on pointer and keyboard intent', () => {
  for (const entry of ['item', 'view']) {
    for (const event of ['onPointerEnter', 'onFocus']) {
      assert.ok(devPageNavSource.includes(`${event}={() => preloadDevRoute(${entry}.route)}`))
    }
  }
})

test('pending route hides stale content behind a target-specific loading surface', () => {
  assert.match(
    devPageNavSource,
    /DEV_PAGE_TITLE_BY_ROUTE\[currentPathname\] \|\| '目标页面'/u
  )
  assert.match(devPageNavSource, /className="erp-dev-route-transition"/u)
  assert.match(devPageNavSource, /title=\{`正在打开\$\{pendingRouteLabel\}`\}/u)
  assert.match(devPageNavSource, /description="菜单仍可继续切换"/u)
  assert.match(
    devNavigationStyles,
    /\.erp-dev-workspace-nav\[aria-busy='true'\][\s\S]*~ :not\(\.erp-dev-route-transition\)[\s\S]*visibility: hidden/u
  )
  assert.match(
    devNavigationStyles,
    /\.erp-dev-route-transition \{[\s\S]*position: fixed;[\s\S]*z-index: 20;/u
  )
})

test('路由外壳按需加载模型导航、文档布局和查阅面板', () => {
  for (const name of ['BusinessMapViewSwitch', 'DevWorkspaceDocuments', 'DevReadingPanel']) {
    const folder = name === 'BusinessMapViewSwitch' ? 'flow-state/' : ''
    assert.ok(devRoutesSource.includes(`import('./components/${folder}${name}.jsx')`))
  }
  assert.doesNotMatch(devRoutesSource, /^import .*from .*?(?:BusinessMapViewSwitch|DevWorkspaceDocuments|DevReadingNavigation|DevReadingPanel)/mu)
  for (const page of ['DevIntegrationPage.jsx', 'model-review/useReviewEvidence.mjs']) {
    const source = readFileSync(new URL(`../pages/${page}`, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /api\.md\?raw|rpcInspection\.generated/u)
    assert.match(source, /devIntegrationSource\.mjs/u)
  }
})
