import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_QUALITY_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  DEV_WORKSPACE_NAV_ITEMS,
} from '../../src/dev-workbench/config/devRoutes.mjs'
import { getDevWorkspaceAreaTools } from '../../src/dev-workbench/config/devWorkspaceTools.mjs'
import { createDevWorkbenchDesktopScenarios } from './devWorkbenchDesktopScenarios.mjs'

const SPECIALIZED_ROUTES = new Set([
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
])

test('ordinary DEV routes each expose one generated desktop smoke', () => {
  const scenarios = createDevWorkbenchDesktopScenarios({
    assert,
    assertNoHorizontalOverflow: async () => {},
    expectHeading: async () => {},
  })
  const expectedRoutes = [
    ...DEV_WORKSPACE_NAV_ITEMS,
    ...DEV_SECONDARY_NAV_ITEMS,
  ]
    .map((item) => item.route)
    .filter((route) => !SPECIALIZED_ROUTES.has(route))
    .sort()

  const ordinaryScenarios = scenarios.filter(({ name }) => name.startsWith('dev-page-'))
  assert.deepEqual(ordinaryScenarios.map(({ path }) => path).sort(), expectedRoutes)
  assert.equal(scenarios.find(({ name }) => name === 'dev-workbench-tool-views-desktop')?.path, '/__dev/flow-explorer')
  const reportScenarios = scenarios.filter(({ path }) => path === '/__dev/testing?view=coverage')
  assert.equal(reportScenarios.length, 1)
  assert.equal(reportScenarios[0].name, 'dev-testing-report-layout-desktop-light')
  assert.deepEqual(reportScenarios[0].viewport, { width: 1280, height: 720 })
  assert.equal(typeof reportScenarios[0].beforeNavigate, 'function')
  assert.equal(typeof reportScenarios[0].verify, 'function')
  assert.equal(
    new Set(scenarios.map((scenario) => scenario.name)).size,
    scenarios.length
  )
  assert(
    ordinaryScenarios.every(
      (scenario) =>
        scenario.name.endsWith('-desktop-light') &&
        scenario.viewport.width === 1440 &&
        scenario.viewport.height === 900 &&
        typeof scenario.verify === 'function' &&
        !Object.hasOwn(scenario, 'themeMode') &&
        !Object.hasOwn(scenario, 'isMobile') &&
        !Object.hasOwn(scenario, 'hasTouch')
    )
  )
})

test('GitLab external navigation has one targeted desktop scenario', () => {
  const scenarios = createDevWorkbenchDesktopScenarios({ assert })
  const readback = scenarios.filter(({ path }) => path === `${DEV_TESTING_ROUTE}?view=overview`)
  assert.equal(readback.length, 1)
  assert.equal(readback[0].name, 'dev-testing-gitlab-entry-desktop-light')
  assert.equal(typeof readback[0].verify, 'function')
})

test('ordinary DEV desktop smokes have no visual-shape or mobile contract', () => {
  const source = readFileSync(
    new URL('./devWorkbenchDesktopScenarios.mjs', import.meta.url),
    'utf8'
  )

  assert.doesNotMatch(source, /themeMode|\.screenshot\s*\(/u)
  assert.doesNotMatch(
    source,
    /keyboard\.press|cardCount|documentHeight|scrollHeight/u
  )
  assert.match(source, /assertNoHorizontalOverflow/u)
})

test('ordinary DEV desktop smokes honor route-specific landing contracts', async () => {
  const contracts = [
    {
      route: DEV_QUALITY_ROUTE,
      finalRoute: DEV_QUALITY_ROUTE,
      heading: '改动核对',
    },
    {
      route: '/__dev/delivery',
      finalRoute: '/__dev/delivery',
      heading: '交付核对',
    },
  ]
  const observedHeadings = new Map()
  const overflowRoutes = new Set()
  const scenarios = createDevWorkbenchDesktopScenarios({
    assert,
    assertNoHorizontalOverflow: async (_page, route) => {
      overflowRoutes.add(route)
    },
    expectHeading: async (page, heading) => {
      observedHeadings.set(new URL(page.url()).pathname, heading)
    },
  })

  for (const contract of contracts) {
    const scenario = scenarios.find(({ path }) => path === contract.route)
    const browserOnly = new Error('landing checks finished before browser fixture')
    const page = {
      route: async () => { throw browserOnly },
      locator: (selector) => ({
        count: async () => {
          if (selector === '.erp-dev-tool-table tbody tr') return DEV_SECONDARY_NAV_ITEMS.filter((entry) => entry.areaKey === 'quality' && entry.showInNavigation !== false).length
          if (
            selector ===
            '[data-tool-key="quality-gates"] a[href="/__dev/quality-gates"]'
          ) {
            return 1
          }
          if (selector === '.erp-dev-product-task__index') return 0
          return 1
        },
        waitFor: async () => {},
      }),
      url: () => `http://127.0.0.1${contract.finalRoute}?view=server`,
    }

    assert(scenario)
    if (contract.route === DEV_QUALITY_ROUTE) {
      await assert.rejects(scenario.verify(page), (error) => error === browserOnly)
    } else {
      await scenario.verify(page)
      assert(overflowRoutes.has(contract.route))
    }
    assert.equal(observedHeadings.get(contract.finalRoute), contract.heading)
  }
})

test('product, resources and quality area smokes enforce their complete landing contracts', async () => {
  const counts = new Map([
    ['.erp-dev-workspace-page', 1],
    ['.erp-dev-product-task__index', 0],
    ['.erp-dev-tool-table tbody tr', DEV_SECONDARY_NAV_ITEMS.filter((entry) => entry.areaKey === 'quality' && entry.showInNavigation !== false).length],
    ['[data-tool-key="quality-gates"] a[href="/__dev/quality-gates"]', 1],
  ])
  const scenarios = createDevWorkbenchDesktopScenarios({
    assert,
    assertNoHorizontalOverflow: async () => {},
    expectHeading: async () => {},
  })

  for (const route of [DEV_PRODUCT_ENGINEERING_ROUTE, DEV_DEVELOPMENT_RESOURCES_ROUTE, DEV_QUALITY_ROUTE]) {
    const areaKey = DEV_WORKSPACE_NAV_ITEMS.find((area) => area.route === route).key
    const tools = getDevWorkspaceAreaTools(areaKey)
    const scenario = scenarios.find(({ path }) => path === route)
    assert(scenario)
    const browserMotion = new Error('real browser interaction follows the landing checks')
    const verification = scenario.verify({
      emulateMedia: async () => { throw browserMotion },
      route: async () => { throw browserMotion },
      getByRole: (role, options) => {
        if (route === DEV_PRODUCT_ENGINEERING_ROUTE && role === 'region') {
          assert.deepEqual(options, { name: '业务交接图', exact: true })
          throw browserMotion
        }
        if (role === 'table') {
          assert.deepEqual(options, { name: '研发资源工具清单' })
          return { locator: (selector) => {
            assert.equal(selector, 'tbody tr')
            return { count: async () => tools.length }
          } }
        }
        assert.equal(role, 'tablist')
        assert.deepEqual(options, { name: '研发资源查看方式' })
        return { count: async () => route === DEV_DEVELOPMENT_RESOURCES_ROUTE ? 1 : 0 }
      },
      locator: (selector) => ({
        evaluateAll: async (read) => {
          assert.equal(selector, '.erp-dev-tool-table tbody th a')
          const links = tools.map((entry) => ({ getAttribute: (name) => {
              assert.equal(name, 'href')
              return entry.route + entry.search
            } }))
          return read(links)
        },
        count: async () =>
          selector === '.erp-dev-tool-table tbody tr' &&
          route !== DEV_QUALITY_ROUTE
            ? tools.length
            : (counts.get(selector) ?? 0),
        waitFor: async () => {},
      }),
      url: () => `http://127.0.0.1${route}`,
    })
    if (route === DEV_PRODUCT_ENGINEERING_ROUTE) {
      await verification
      assert.equal(tools.length, 4)
    } else {
      await assert.rejects(verification, (error) => error === browserMotion)
    }
  }
})
