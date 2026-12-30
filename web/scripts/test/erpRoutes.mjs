import { Children } from 'react'
import { createRoutesFromElements, matchRoutes, Routes } from 'react-router-dom'
import { registerJSXTestLoader } from './reactRuntime.mjs'

function routeChildren(element) {
  if (!element?.props) return []
  if (element.type === Routes) return createRoutesFromElements(element.props.children)
  return Children.toArray(element.props.children).flatMap(routeChildren)
}

export async function desktopRoutes() {
  registerJSXTestLoader()
  const router = await import('../../src/erp/router.jsx')
  return routeChildren(router.default())
}

export async function verifyDesktopRoutes(pages, routes) {
  routes ??= await desktopRoutes()
  const { DesktopShellRoute, DashboardPage, WarehouseHandlingPage, WorkflowBusinessModulePage, ProductionExceptionsPage } =
    await import('../../src/erp/router.jsx')
  const { sharedPageByPath, factModuleByPath } = await import('../../src/erp/businessPageComponents.mjs')
  const { BUSINESS_ROUTE_PATHS: paths } = await import('../../src/common/consts/businessRoutePaths.mjs')
  const { navigationItemRegistry } = await import('../../src/erp/config/seedData.mjs')
  const entries = new Map([
    [navigationItemRegistry['task-board'].path, [DashboardPage, {}]],
    [paths.purchaseReceipts, [WarehouseHandlingPage, { direction: 'inbound' }]],
    [paths.outbound, [WarehouseHandlingPage, { direction: 'outbound' }]],
    [paths.productionScheduling, [WorkflowBusinessModulePage, { moduleKey: 'production-scheduling' }]],
    [paths.productionExceptions, [ProductionExceptionsPage, {}]],
  ])
  for (const [path, component] of sharedPageByPath) {
    const moduleKey = factModuleByPath.get(path)
    entries.set(path, [component, moduleKey ? { moduleKey } : {}])
  }
  const problems = []
  for (const path of new Set([...pages, ...entries.keys()])) {
    const matches = path && matchRoutes(routes, path)
    const leaf = matches?.at(-1)?.route
    if (!leaf?.element || leaf.path === '*' || !matches.some(({ route }) => route.element?.type === DesktopShellRoute)) {
      problems.push(`未挂载 ERP 页面：${path}`)
      continue
    }
    if (!entries.has(path)) {
      problems.push(`ERP 页面缺少办理入口依据：${path}`)
      continue
    }
    const [component, props] = entries.get(path)
    if (leaf.element.type !== component || Object.entries(props).some(([key, value]) => leaf.element.props[key] !== value)) {
      problems.push(`ERP 页面办理入口不符：${path}`)
    }
  }
  return problems
}
