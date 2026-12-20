import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_FLOW_MODEL_DEFAULT_CHAIN,
  DEV_INTEGRATION_TITLE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_QUALITY_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_STATUS_FLOWS_ROUTE,
  DEV_TESTING_NAV_ITEMS,
  DEV_TESTING_ROUTE,
  DEV_VERSION_GUIDE_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
} from './devRoutes.mjs'
import { DEV_DELIVERY_TARGETS } from './devDelivery.mjs'
import { DEV_CUSTOMER_SCOPE_REGISTRY } from './devCustomerScope.mjs'
import { integrationViewSearch, resolveIntegrationWorkspaceView } from './devIntegrationQuery.mjs'
import { resolveDevTestingNavKey, resolveDevTestingServerSection } from './devTesting.mjs'
import { DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS, resolveDevFlowViewRoute } from '../pages/devFlowStateQuery.mjs'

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

function subview(primaryLabel, sourceKey, label, search) {
  return { ...view(sourceKey, label, search), primaryLabel }
}

function tool(key, areaKey, label, description, views, subviews = []) {
  const { route, search } = views[0]
  return { key, areaKey, label, description, route, search, views, subviews }
}

export const DEV_TASK_HANDLING_PANELS = {
  list: { tabId: 'dev-task-handling-tab-list', panelId: 'dev-task-handling-panel-list' },
}

export const DEV_PERMISSION_ACCESS_VIEWS = ['menu', 'mobile', 'access', 'graph']

export const DEV_QUALITY_GAPS_VIEW = { ...view('quality-gates', '风险与缺口', '?view=gaps'), keywords: ['改动缺口'] }

export const DEV_WORKSPACE_TOOLS = [
  tool('product-core', areas.productEngineering, '需求变更', '登记需求、追溯决定版本和影响范围', [
    view('product-core', '需求变更'),
  ]),
  tool('flow-explorer', areas.productEngineering, '建模工作台', '查找和复用已登记节点，组合路径并核对规则、配置与测试', [
    { ...view('flow-explorer', '业务地图'), keywords: ['流程探索'] },
  ], [
    subview('业务地图', 'status-flows', '按单核对', '?view=tracking'),
    subview('业务地图', 'status-flows', '订单履约'),
    subview('业务地图', 'flow-explorer', '标准节点库', '?library=all'),
    subview('业务地图', 'flow-explorer', '组合与核验', `?model=${DEV_FLOW_MODEL_DEFAULT_CHAIN}`),
  ]),
  tool('business-rules', areas.productEngineering, '规则与事实', '查正式流程、状态变化、业务事实与财务口径', [
    view('business-rules', '状态流转'),
    view('business-rules', '审批流程', '?view=processes'),
    view('business-rules', '业务事实', '?view=facts'),
    view('business-rules', '财务口径', '?view=finance_rules'),
  ], [
    subview('财务口径', 'business-rules', '财务记录', '?view=finance_records'),
  ]),
  tool('task-handling', areas.productEngineering, '岗位与任务', '查谁负责、设备能做什么、实际可见菜单与权限', [
    { ...view('task-handling', '任务清单'), ...DEV_TASK_HANDLING_PANELS.list },
    view('permission-relationships', '岗位职责'),
    view('permission-relationships', '有效权限', '?tab=menu'),
  ], [
    subview('任务清单', 'task-handling', '通用办理规则', '?view=rules'),
  ]),
  tool('integration', areas.developmentResources, DEV_INTEGRATION_TITLE, '查接口字段、权限、验证来源与项目关系', [
    view('integration', '接口目录'),
    view('integration', '架构与数据', '?view=architecture'),
    view('integration', '接入核对', '?view=guide'),
  ]),
  {
    ...tool('infrastructure', areas.developmentResources, '网络与存储', '查访问路径、故障影响、附件存储与成套恢复', [
      view('infrastructure', '总览', '?view=overview'),
      view('infrastructure', '网络架构'),
      view('infrastructure', '存储架构', '?view=storage'),
      view('infrastructure', '安全边界', '?view=security'),
      view('infrastructure', '备份与容灾', '?view=recovery'),
    ]),
    search: '',
  },
  tool('ui-design', areas.developmentResources, '设计与组件', '查看交互稿、组件样例、设计说明和设计依据', [
    view('ui-design', '可交互设计'),
    view('ui-design', '组件样例', '?page=controls'),
    view('ui-design', '设计规范', '?view=specification'),
  ], [
    subview('设计规范', 'ui-design', '设计依据', '?view=rationale'),
  ]),
  tool('docs', areas.developmentResources, '文档与规范', '查项目文档、Skill、Agent 分工和图例', [
    view('docs', '项目文档'),
    view('project-skills', '工程规范与 Skill'),
    view('visualization', '图例与专题图'),
  ]),
  tool('quality', areas.quality, '改动核对', '核对工作区改动、验证结果和缺失证据', [
    { ...view('quality', '本次验证'), keywords: ['验证概览', '最近验证', '质量验证'] },
    DEV_QUALITY_GAPS_VIEW,
    view('guide', '测试指引'),
  ]),
  tool('execution', areas.quality, '执行与证据', '按批次核对实测、回归与数据准备记录', [
    view('business-chain-audit', '链路实测'),
    view('full-acceptance', '完整回归'),
    view('pressure', '性能与对账'),
    view('archive', '执行记录'),
  ], [
    { ...subview('执行记录', 'data-records', '数据准备记录'), keywords: ['测试数据', '造数记录'] },
  ]),
  tool('coverage', areas.quality, '用例与覆盖', '按业务规则和链路定位未通过、缺证与验收要求', [
    view('rules', '业务用例'),
    view('coverage', '业务覆盖', '?view=coverage&coverage=business'),
    view('coverage', '代码覆盖'),
    view('coverage', '验收要求', '?view=coverage&coverage=acceptance'),
  ], [
    { ...subview('业务用例', 'source-cases', '链路用例'), keywords: ['验收步骤', '具名用例', '业务规则'] },
    subview('验收要求', 'acceptance-matrix', '验收矩阵'),
    { ...subview('验收要求', 'data-coverage', '样本覆盖'), keywords: ['测试数据', '覆盖范围'] },
  ]),
  tool('quality-gates', areas.quality, '质量门禁', '查本机诊断、门禁规则和 Git 收口条件', [
    { ...view('quality-gates', '本机诊断', '?view=run', ['closeout']), keywords: ['门禁检查'] },
    view('quality-gates', '门禁规则', '?view=governance'),
  ]),
  tool('delivery', areas.delivery, '交付核对', '按环境核对配置、运行版本、发布和恢复证据', [
    { ...view('delivery', '交付概览'), keywords: ['交付实施'] },
    view('server', '环境核验', '?view=server&section=targets'),
    { ...view('database-migration', '数据库迁移'), keywords: ['开发库迁移'] },
  ]),
  tool('customer-config', areas.delivery, '客户配置', '核对配置差异、校验影响与发布交接', [
    view('customer-config', '配置与差异'),
    view('customer-config', '校验与影响', '?view=import'),
    view('customer-config', '发布交接', '?view=import&action=release'),
  ]),
  tool('version-center', areas.delivery, '版本与发布', '核对候选资格、部署条件和操作回执', [
    { ...view('version-center', '候选资格', '?view=overview'), keywords: ['候选版本资格', '发布核验'] },
    view('version-center', '版本与部署'),
    view('version-center', '发布记录', '?view=history'),
  ], [
    subview('候选资格', 'version-guide', '发布指引'),
  ]),
  tool('drill-recovery', areas.delivery, '安全与恢复', '查安全核验、恢复演练与备份证据', [
    view('drill-recovery', '安全核验'),
    view('drill-recovery', '恢复演练', '?view=drills'),
    view('drill-recovery', '备份记录', '?view=backups'),
  ]),
]

const viewOwners = new Map()
// 领域标题直达交接图，二级菜单仍只列实际工具。
const businessLanding = tool(areas.productEngineering, areas.productEngineering, '业务梳理', '按交接条件查上下游', [
  view(areas.productEngineering, '业务交接图'),
])
for (const item of [...DEV_WORKSPACE_TOOLS, businessLanding]) {
  for (const itemView of [...item.views, ...item.subviews]) {
    const primaryView = itemView.primaryLabel ? item.views.find(({ label }) => label === itemView.primaryLabel) : itemView
    for (const sourceKey of [itemView.sourceKey, ...itemView.related]) {
      const matches = viewOwners.get(sourceKey) || []
      matches.push({ tool: item, view: itemView, primaryView, criteria: new URLSearchParams(sourceKey === itemView.sourceKey ? itemView.search : '') })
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
  let route = pathname.replace(/\/+$/u, '')
  if (route === DEV_PRODUCT_ENGINEERING_ROUTE && requestedView === 'relationships') route = DEV_DEVELOPMENT_RESOURCES_ROUTE
  if ([DEV_STATUS_FLOWS_ROUTE, DEV_BUSINESS_RULES_ROUTE].includes(route) && Object.hasOwn(DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS, requestedView)) {
    route = resolveDevFlowViewRoute(requestedView)
    if (['workflow', 'runtime'].includes(requestedView)) params.set('view', 'tracking')
  }
  let sourceKey = routeEntries.get(route)
  if (route === DEV_QUALITY_GATES_ROUTE && !['governance', 'gaps'].includes(requestedView)) {
    params.set('view', 'run')
  }
  if (route === DEV_QUALITY_ROUTE || route === DEV_TESTING_ROUTE) {
    const report = resolveDevTestingNavKey(route, search, hash)
    sourceKey = report === 'overview' ? 'quality' : report
    if (report === 'server') {
      params.set('view', 'server')
      params.set('section', resolveDevTestingServerSection(new URLSearchParams(search), hash))
    } else if (report === 'coverage' && params.get('coverage') === 'gates') {
      params.set('coverage', 'acceptance')
    }
  }
  if (sourceKey === 'ui-design' && ['specification', 'rationale'].includes(requestedView)) params.delete('page')
  if (sourceKey === 'development-resources' && requestedView === 'relationships') {
    sourceKey = 'integration'
    params.set('view', 'architecture')
  }
  if (sourceKey === 'integration') params.set('view', resolveIntegrationWorkspaceView(params))
  if (sourceKey === 'permission-relationships' && DEV_PERMISSION_ACCESS_VIEWS.includes(params.get('tab'))) {
    params.set('tab', 'menu')
  }
  if (sourceKey === 'delivery' && requestedView === 'environments') {
    sourceKey = 'server'
    params.set('view', 'server')
    params.set('section', 'targets')
  }
  const matches = viewOwners.get(sourceKey)
  const match = matches?.find(({ criteria }) => [...criteria].every(([key, value]) => params.get(key) === value)) || matches?.at(-1)
  return match ? { tool: match.tool, view: match.view, primaryView: match.primaryView } : null
}

export function getDevWorkspaceAreaTools(areaKey) {
  return DEV_WORKSPACE_TOOLS.filter((item) => item.areaKey === areaKey)
}

export function workbenchTarget(params) {
  const targets = params.getAll('target')
  return targets.length === 1 ? DEV_DELIVERY_TARGETS.find(({ key }) => key === targets[0]) : undefined
}

export function deliveryScopeSearch(search, { target = true } = {}) {
  const params = new URLSearchParams(search)
  const result = new URLSearchParams()
  const registered = workbenchTarget(params)
  if (target && registered) result.set('target', registered.key)
  const customer = params.get('customer')
  if (params.getAll('customer').length === 1 && Object.hasOwn(DEV_CUSTOMER_SCOPE_REGISTRY, customer)) result.set('customer', customer)
  return result.size ? `?${result}` : ''
}

export function devWorkspaceViewSearch(view, pathname, search) {
  const params = new URLSearchParams(search)
  const selection = new URLSearchParams(view.search)
  const scopedTarget = ['version-center', 'delivery'].includes(view.sourceKey) || view.sourceKey === 'server' && selection.get('section') === 'targets'
  if (scopedTarget || ['customer-config', 'drill-recovery'].includes(view.sourceKey)) {
    const scope = new URLSearchParams(deliveryScopeSearch(params, { target: scopedTarget }))
    for (const [key, value] of scope) selection.set(key, value)
  }
  if (view.route !== pathname || view.sourceKey === 'delivery') {
    return selection.size ? `?${selection}` : ''
  }
  if (view.sourceKey === 'infrastructure') {
    if (params.get('view') === selection.get('view')) return search
    if (params.has('case')) selection.set('case', params.get('case'))
    return selection.size ? `?${selection}` : ''
  }
  if (view.sourceKey === 'integration') {
    const targetView = selection.get('view') || 'inventory'
    return targetView === resolveIntegrationWorkspaceView(params) ? search : integrationViewSearch(params, targetView)
  }
  if (pathname === DEV_TESTING_ROUTE) {
    const existingReport = params.get('view')
    const nextReport = selection.get('view')
    const retained = existingReport === nextReport && nextReport === 'coverage'
      ? ['reportSource', 'coverageDomain']
      : []
    for (const key of retained) {
      if (params.has(key)) selection.set(key, params.get(key))
    }
    return selection.size ? `?${selection}` : ''
  }
  if (view.sourceKey === 'permission-relationships') {
    const currentTab = params.get('tab')
    const savedTab = params.get('permissionTab')
    if (selection.get('tab') === 'menu') {
      if (DEV_PERMISSION_ACCESS_VIEWS.includes(savedTab)) selection.set('tab', savedTab)
      params.delete('permissionTab')
    } else if (DEV_PERMISSION_ACCESS_VIEWS.includes(currentTab) && currentTab !== 'menu') {
      params.set('permissionTab', currentTab)
    }
    params.delete('tab')
    params.delete('panel')
  } else if (['business-rules', 'status-flows', 'task-handling', 'development-resources', 'drill-recovery', 'version-center'].includes(view.sourceKey)) {
    params.delete('view')
  } else {
    return view.search
  }
  for (const [key, value] of selection) params.set(key, value)
  return params.size ? `?${params}` : ''
}
