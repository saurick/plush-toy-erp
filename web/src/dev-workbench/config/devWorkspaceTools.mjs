import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_QUALITY_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_TESTING_NAV_ITEMS,
  DEV_TESTING_ROUTE,
  DEV_VERSION_GUIDE_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
} from './devRoutes.mjs'
import { resolveDevTestingNavKey } from './devTesting.mjs'
import { DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS, resolveDevFlowViewRoute } from '../pages/devFlowStateQuery.mjs'

const areas = DEV_WORKBENCH_AREA_KEYS
const registeredEntries = [
  ...DEV_WORKSPACE_NAV_ITEMS,
  ...DEV_SECONDARY_NAV_ITEMS,
  ...DEV_TESTING_NAV_ITEMS.filter((entry) => entry.search).map((entry) => ({ ...entry, areaKey: areas.quality })),
  { key: 'version-guide', label: '发布操作指引', route: DEV_VERSION_GUIDE_ROUTE, areaKey: areas.delivery },
]
const entriesByKey = new Map(registeredEntries.map((entry) => [entry.key, entry]))
const routeEntries = new Map(registeredEntries.filter((entry) => !entry.search).map((entry) => [entry.route, entry]))

function view(sourceKey, label, search) {
  const source = entriesByKey.get(sourceKey)
  return {
    sourceKey,
    label: label || source.label,
    route: source.route,
    search: search ?? source.search ?? '',
  }
}

function tool(areaKey, label, description, views) {
  const first = views[0]
  return { key: first.sourceKey, areaKey, label, description, route: first.route, search: first.search, views }
}

export const DEV_WORKSPACE_TOOLS = [
  tool(areas.overview, '工作总览', '从业务地图与工具目录开始工作', [
    view('overview', '工作总览'),
  ]),
  tool(areas.productEngineering, '能力与变更', '查产品边界及需求变更', [
    view('product-core', '产品能力'),
  ]),
  tool(areas.productEngineering, '流程探索', '从链路查办理条件、上下游、实际轨迹和设计视图', [
    view('flow-explorer', '链路探索'),
    view('status-flows', '履约与关系'),
    view('status-flows', '实例跟踪', '?view=tracking'),
    view('flow-explorer', '设计草稿', '?view=design'),
  ]),
  tool(areas.productEngineering, '规则与事实', '查正式流程、状态变化、业务事实与财务口径', [
    view('business-rules', '业务规则'),
  ]),
  tool(areas.productEngineering, '岗位与任务', '查谁负责、设备能做什么、实际可见菜单与权限', [
    view('task-handling', '任务清单'),
    view('task-handling', '办理规则', '?view=rules'),
    view('permission-relationships', '岗位职责', '?panel=responsibilities'),
    view('permission-relationships', '菜单权限', '?tab=menu'),
  ]),
  tool(areas.developmentResources, '接口与数据', '查接口字段、权限、验证来源与项目关系', [
    view('integration', '接口与集成'),
    view('visualization', '采购表关系', '?type=relations&example=entities'),
    view('development-resources', '项目关系图', '?view=relationships'),
  ]),
  tool(areas.developmentResources, '设计与组件', '查看交互稿、组件样例、设计说明和设计依据', [
    view('ui-design', '交互设计'),
  ]),
  tool(areas.developmentResources, '文档与规范', '查项目文档、Skill、图例和页面说明', [
    view('docs', '项目文档'),
    view('project-skills', '项目 Skill'),
    view('visualization', '可视化规范'),
    view('business-usability', '页面说明检查'),
  ]),
  tool(areas.quality, '验证总览', '查链路覆盖、运行缺口和 CI 概况', [
    view('quality', '测试总览'),
    view('guide'),
  ]),
  tool(areas.quality, '用例与覆盖', '查代码覆盖、业务场景和具名用例', [
    view('coverage'),
    view('rules'),
  ]),
  tool(areas.quality, '执行与证据', '查链路实测、完整回归、压力测试和历史验证回执', [
    view('business-chain-audit', '链路实测'),
    view('full-acceptance'),
    view('pressure'),
    view('archive'),
  ]),
  tool(areas.quality, '测试数据', '准备和检查测试数据、前置条件与回执', [
    view('data-preparation'),
  ]),
  tool(areas.quality, 'CI 与门禁', '查 GitLab 作业、本地门禁和 Git 收口条件', [
    view('quality-gates'),
    view('server'),
    view('testing', 'Git 收口检查', '?view=closeout'),
  ]),
  tool(areas.delivery, '客户配置', '核对客户包、有效设置、草稿和发布条件', [
    view('customer-config'),
  ]),
  tool(areas.delivery, '交付准备', '核对交付任务、数据库迁移与手动发布指引', [
    view('delivery', '交付任务'),
    view('database-migration'),
    view('version-guide'),
  ]),
  tool(areas.delivery, '版本与环境', '查固定版本、发布记录与各目标环境的回执', [
    view('version-center', '版本发布'),
    view('delivery', '环境证据', '?view=environments'),
    view('server', '环境核验', '?view=server&section=targets'),
  ]),
  tool(areas.delivery, '安全与恢复', '核对目标安全、备份、恢复和演练回执', [
    view('drill-recovery'),
  ]),
]

const viewOwners = new Map()
for (const item of DEV_WORKSPACE_TOOLS) {
  for (const itemView of item.views) {
    const matches = viewOwners.get(itemView.sourceKey) || []
    matches.push({ tool: item, view: itemView })
    viewOwners.set(itemView.sourceKey, matches)
  }
}
for (const matches of viewOwners.values()) {
  matches.sort((left, right) => new URLSearchParams(right.view.search).size - new URLSearchParams(left.view.search).size)
}

function matchViewSearch(viewSearch, params) {
  const entries = [...new URLSearchParams(viewSearch)]
  return entries.length > 0 && entries.every(([key, value]) => params.get(key) === value)
}

export function resolveDevWorkspaceTool(pathname, search = '', hash = '') {
  const params = new URLSearchParams(search)
  const view = params.get('view')?.trim()
  let route = pathname.replace(/\/+$/u, '')
  if (route === DEV_PRODUCT_ENGINEERING_ROUTE && view === 'relationships') route = DEV_DEVELOPMENT_RESOURCES_ROUTE
  if ([DEV_STATUS_FLOWS_ROUTE, DEV_BUSINESS_RULES_ROUTE].includes(route) && Object.hasOwn(DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS, view)) {
    route = resolveDevFlowViewRoute(view)
  }
  let sourceKey = routeEntries.get(route)?.key
  if (route === DEV_QUALITY_ROUTE || route === DEV_TESTING_ROUTE) {
    const report = resolveDevTestingNavKey(route, search, hash)
    sourceKey = report === 'overview' ? 'quality' : report === 'closeout' ? 'testing' : report
  }
  const matches = viewOwners.get(sourceKey)
  if (!matches?.length) return null
  const source = entriesByKey.get(sourceKey)
  return matches.find((match) => matchViewSearch(match.view.search, params)) ||
    matches.find((match) => match.view.search === (source.search || '')) ||
    { tool: matches[0].tool, view: null }
}

export const DEV_LEGACY_WORKSPACE_ENTRIES = registeredEntries.map((entry) => {
  const current = resolveDevWorkspaceTool(entry.route, entry.search)?.tool
  const areaKey = current?.areaKey || entry.areaKey || entry.key
  const area = DEV_WORKSPACE_NAV_ITEMS.find((item) => item.key === areaKey)
  const label = entry.legacyLabel || entry.label
  return {
    key: entry.key,
    label,
    title: label,
    route: entry.route,
    search: entry.search || '',
    areaKey,
    description: current?.label || area?.label,
  }
})

export function resolveDevLegacyWorkspaceAddress(input) {
  const address = input.trim()
  if (!/^\/__dev(?:[/?#]|$)/u.test(address) || !/[?#]/u.test(address)) return null
  const { pathname, search, hash } = new URL(address, 'https://workbench.invalid')
  const registered = routeEntries.get(pathname.replace(/\/+$/u, ''))
  if (!registered) return null

  const resolved = resolveDevWorkspaceTool(pathname, search, hash)
  const sourceKey = resolved?.view?.sourceKey || registered.key
  const entry = DEV_LEGACY_WORKSPACE_ENTRIES.find((item) => item.key === sourceKey)
  return {
    ...entry,
    route: pathname,
    search,
    hash,
    areaKey: resolved?.tool.areaKey || entry.areaKey,
    description: resolved?.view?.label && resolved.tool.label !== resolved.view.label
      ? `${resolved.tool.label} → ${resolved.view.label}`
      : resolved?.tool.label || entry.description,
  }
}

export function getDevWorkspaceAreaTools(areaKey) {
  return DEV_WORKSPACE_TOOLS.filter((item) => item.areaKey === areaKey)
}

export function devWorkspaceViewSearch(view, pathname, search) {
  if (view.route !== pathname || !['task-handling', 'permission-relationships'].includes(view.sourceKey)) return view.search
  const params = new URLSearchParams(search)
  const selection = new URLSearchParams(view.search)
  if (view.sourceKey === 'task-handling') params.delete('view')
  if (selection.has('tab')) params.delete('panel')
  for (const [key, value] of selection) params.set(key, value)
  return params.size ? `?${params}` : ''
}
