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
import { resolveDevTestingNavKey, resolveDevTestingServerSection } from './devTesting.mjs'
import { DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS, resolveDevFlowViewRoute } from '../pages/devFlowStateQuery.mjs'
import { VISUALIZATION_DOCUMENT } from './devWorkspaceDocumentViews.mjs'

const areas = DEV_WORKBENCH_AREA_KEYS
const registeredEntries = [
  ...DEV_WORKSPACE_NAV_ITEMS,
  ...DEV_SECONDARY_NAV_ITEMS,
  ...DEV_TESTING_NAV_ITEMS.filter((entry) => entry.search),
  { key: 'version-guide', label: '发布操作指引', route: DEV_VERSION_GUIDE_ROUTE },
]
const entriesByKey = new Map(registeredEntries.map((entry) => [entry.key, entry]))
const routeEntries = new Map(registeredEntries.filter((entry) => !entry.search).map((entry) => [entry.route, entry.key]))

function view(sourceKey, label, search, related = []) {
  const source = entriesByKey.get(sourceKey)
  return { sourceKey, label, route: source.route, search: search ?? source.search ?? '', related }
}

function tool(key, areaKey, label, description, views) {
  const { route, search } = views[0]
  return { key, areaKey, label, description, route, search, views }
}

export const DEV_TASK_HANDLING_PANELS = {
  list: { tabId: 'dev-task-handling-tab-list', panelId: 'dev-task-handling-panel-list' },
  rules: { tabId: 'dev-task-handling-tab-rules', panelId: 'dev-task-handling-panel-rules' },
}

export const DEV_WORKSPACE_TOOLS = [
  tool('overview', areas.overview, '工作总览', '从当前任务开始，按用途查找工具', [
    view('overview', '任务入口'),
    view('overview', '工具目录', '?view=tools', ['product-engineering', 'development-resources']),
    view('overview', '最近活动', '?view=recent'),
  ]),
  tool('product-core', areas.productEngineering, '能力与变更', '查产品边界及需求变更', [
    view('product-core', '能力目录'),
    view('product-core', '需求变更', '?view=changes'),
  ]),
  tool('flow-explorer', areas.productEngineering, '流程探索', '查节点输入、输出、办理条件、实际轨迹和设计视图', [
    view('flow-explorer', '链路探索'),
    view('status-flows', '履约与关系'),
    view('status-flows', '实例跟踪', '?view=tracking'),
    view('flow-explorer', '设计草稿', '?view=design'),
  ]),
  tool('business-rules', areas.productEngineering, '规则与事实', '查正式流程、状态变化、业务事实与财务口径', [
    view('business-rules', '状态流转'),
    view('business-rules', '审批流程', '?view=processes'),
    view('business-rules', '业务事实', '?view=facts'),
    view('business-rules', '财务口径', '?view=finance_rules'),
  ]),
  tool('task-handling', areas.productEngineering, '岗位与任务', '查谁负责、设备能做什么、实际可见菜单与权限', [
    { ...view('task-handling', '任务清单'), ...DEV_TASK_HANDLING_PANELS.list },
    { ...view('task-handling', '办理规则', '?view=rules'), ...DEV_TASK_HANDLING_PANELS.rules },
    view('permission-relationships', '岗位职责'),
    view('permission-relationships', '菜单权限', '?tab=menu'),
  ]),
  tool('integration', areas.developmentResources, '接口与数据', '查接口字段、权限、验证来源与项目关系', [
    view('integration', '接口目录'),
    view('integration', '架构与数据', '?view=architecture'),
    view('integration', '接入核对', '?view=guide'),
    view('integration', '本轮变更', '?view=changes'),
  ]),
  tool('ui-design', areas.developmentResources, '设计与组件', '查看交互稿、组件样例、设计说明和设计依据', [
    view('ui-design', '交互原稿'),
    view('ui-design', '组件样例', '?page=controls'),
    view('ui-design', '设计说明', '?view=specification'),
    view('ui-design', '设计依据', '?view=rationale'),
  ]),
  tool('docs', areas.developmentResources, '文档与规范', '查项目文档、Skill、图例和页面说明', [
    view('docs', '项目文档'),
    view('project-skills', '工程规范', '', ['business-usability']),
    view('visualization', '可视化'),
  ]),
  tool('quality', areas.quality, '验证总览', '查链路覆盖、运行缺口和测试方法', [
    view('quality', '质量概览'),
    view('guide', '测试指引'),
  ]),
  tool('coverage', areas.quality, '用例与覆盖', '查代码覆盖、业务场景和具名用例', [
    view('rules', '用例规则'),
    view('coverage', '业务覆盖', '?view=coverage&coverage=business'),
    view('coverage', '代码覆盖'),
    view('coverage', '验收要求', '?view=coverage&coverage=acceptance'),
  ]),
  tool('business-chain-audit', areas.quality, '执行与证据', '查链路实测、完整回归、压力测试和历史验证回执', [
    view('business-chain-audit', '链路实测'),
    view('full-acceptance', '完整回归'),
    view('pressure', '性能与对账'),
    view('archive', '历史记录'),
  ]),
  tool('data-preparation', areas.quality, '测试数据', '准备和检查测试数据、前置条件与回执', [
    view('data-preparation', '准备数据'),
    view('data-preparation', '执行记录', '?view=receipts'),
  ]),
  tool('quality-gates', areas.quality, 'CI 与门禁', '查 GitLab 作业、本地门禁和 Git 收口条件', [
    view('server', '流水线'),
    view('server', '浏览器作业', '?view=server&section=browser'),
    view('quality-gates', '门禁检查', '', ['closeout']),
    view('quality-gates', '门禁规则', '?view=governance'),
  ]),
  tool('customer-config', areas.delivery, '客户配置', '核对客户包、有效设置、草稿和发布条件', [
    view('customer-config', '配置与差异'),
    view('customer-config', '校验与影响', '?view=import'),
    view('customer-config', '发布交接', '?view=import&action=release'),
  ]),
  tool('delivery', areas.delivery, '交付准备', '核对交付证据、数据库迁移与手动发布指引', [
    view('delivery', '准备清单'),
    view('database-migration', '数据迁移'),
    view('version-guide', '发布指引'),
  ]),
  tool('version-center', areas.delivery, '版本与环境', '查固定版本、发布记录与各目标环境的回执', [
    view('version-center', '版本与部署'),
    view('version-center', '发布核验', '?view=overview'),
    view('server', '环境核验', '?view=server&section=targets'),
    view('version-center', '耗时与记录', '?view=pipeline'),
  ]),
  tool('drill-recovery', areas.delivery, '安全与恢复', '核对目标安全、备份、恢复和演练回执', [
    view('drill-recovery', '安全核验'),
    view('drill-recovery', '恢复演练', '?view=drills'),
    view('drill-recovery', '备份记录', '?view=backups'),
    view('drill-recovery', '应急指引', '?view=emergency'),
  ]),
]

export const DEV_WORKSPACE_START_TOOLS = ['flow-explorer', 'customer-config', 'coverage', 'business-chain-audit', 'delivery', 'version-center']
  .map((key) => DEV_WORKSPACE_TOOLS.find((item) => item.key === key))

const viewOwners = new Map()
for (const item of DEV_WORKSPACE_TOOLS) {
  for (const itemView of item.views) {
    for (const sourceKey of [itemView.sourceKey, ...itemView.related]) {
      const matches = viewOwners.get(sourceKey) || []
      matches.push({ tool: item, view: itemView, criteria: new URLSearchParams(sourceKey === itemView.sourceKey ? itemView.search : '') })
      viewOwners.set(sourceKey, matches)
    }
  }
}
for (const matches of viewOwners.values()) {
  matches.sort((left, right) => right.criteria.size - left.criteria.size)
}

export function resolveDevWorkspaceTool(pathname, search = '', hash = '') {
  const params = new URLSearchParams(search)
  const requestedView = params.get('view')?.trim()
  if (pathname === '/__dev/flow-explorer' && params.get('new') === 'blank') params.set('view', 'design')
  let route = pathname.replace(/\/+$/u, '')
  if (route === DEV_PRODUCT_ENGINEERING_ROUTE && requestedView === 'relationships') route = DEV_DEVELOPMENT_RESOURCES_ROUTE
  if ([DEV_STATUS_FLOWS_ROUTE, DEV_BUSINESS_RULES_ROUTE].includes(route) && Object.hasOwn(DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS, requestedView)) {
    route = resolveDevFlowViewRoute(requestedView)
    if (['workflow', 'runtime', 'finance_records'].includes(requestedView)) params.set('view', 'tracking')
  }
  let sourceKey = routeEntries.get(route)
  if (route === DEV_QUALITY_ROUTE || route === DEV_TESTING_ROUTE) {
    const report = resolveDevTestingNavKey(route, search, hash)
    sourceKey = report === 'overview' ? 'quality' : report
    if (report === 'server') {
      params.set('view', 'server')
      params.set('section', resolveDevTestingServerSection(new URLSearchParams(search), hash))
    } else if (report === 'overview' && params.get('section') === 'ci') {
      sourceKey = 'server'
      params.set('view', 'server')
    } else if (report === 'coverage' && params.get('coverage') === 'gates') {
      params.set('coverage', 'acceptance')
    }
  }
  if (sourceKey === 'overview' && (!requestedView && (params.has('q') || params.has('group')) || ['map', 'pinned', 'path'].includes(requestedView))) {
    params.set('view', 'tools')
  }
  if (sourceKey === 'ui-design' && ['specification', 'rationale'].includes(requestedView)) params.delete('page')
  if (sourceKey === 'version-center' && requestedView === 'history') params.set('view', 'pipeline')
  if (sourceKey === 'docs' && params.get('path') === VISUALIZATION_DOCUMENT) sourceKey = 'visualization'
  if (sourceKey === 'development-resources' && requestedView === 'relationships' ||
      sourceKey === 'visualization' && params.get('example') === 'entities') {
    sourceKey = 'integration'
    params.set('view', 'architecture')
  }
  if (sourceKey === 'delivery' && requestedView === 'environments') {
    sourceKey = 'server'
    params.set('view', 'server')
    params.set('section', 'targets')
  }
  const matches = viewOwners.get(sourceKey)
  const match = matches?.find(({ criteria }) => [...criteria].every(([key, value]) => params.get(key) === value)) || matches?.at(-1)
  return match ? { tool: match.tool, view: match.view } : null
}

export function getDevWorkspaceAreaTools(areaKey) {
  return DEV_WORKSPACE_TOOLS.filter((item) => item.areaKey === areaKey)
}

export function devWorkspaceViewSearch(view, pathname, search) {
  if (view.route !== pathname) {
    if (!['customer-config', 'delivery', 'version-center', 'drill-recovery'].includes(view.sourceKey)) return view.search
    const customer = new URLSearchParams(search).get('customer')
    if (!customer) return view.search
    const next = new URLSearchParams(view.search)
    next.set('customer', customer)
    return `?${next}`
  }
  const params = new URLSearchParams(search)
  const selection = new URLSearchParams(view.search)
  if (pathname === DEV_TESTING_ROUTE) {
    const existingReport = params.get('view')
    const nextReport = selection.get('view')
    const retained = existingReport === nextReport && nextReport === 'coverage'
      ? ['reportSource', 'coverageDomain']
      : existingReport === nextReport && nextReport === 'server' ? ['ciGroup', 'ciQuery'] : []
    for (const key of retained) {
      if (params.has(key)) selection.set(key, params.get(key))
    }
    return selection.size ? `?${selection}` : ''
  }
  if (view.sourceKey === 'permission-relationships') {
    params.delete('tab')
    params.delete('panel')
  } else if (['business-rules', 'status-flows', 'task-handling', 'development-resources'].includes(view.sourceKey)) {
    params.delete('view')
  } else {
    return view.search
  }
  for (const [key, value] of selection) params.set(key, value)
  return params.size ? `?${params}` : ''
}
