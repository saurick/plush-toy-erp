import {
  DEV_BUSINESS_RULES_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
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

import { CUSTOMER_CONFIG_REVIEW_TABS, CUSTOMER_EXTENSION_VIEW, CUSTOMER_IMPACT_VIEW } from './devCustomerConfigRoute.mjs'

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

// 专题与原工具共用正式路由。保留带参数的报告、配置和规则链接，侧栏先进入专题。
export const BUSINESS_CASE_MAPPING = {
  ...subview('业务用例', 'rules', '规则与用例映射', '?review=mapping'),
  review: 'mapping',
  keywords: ['按节点映射'],
}

const reviewTabs = {
  coverage: [['matrix', '六类验证矩阵'], ['drift', '缺口与漂移']],
  'quality-gates': [['truth', '同源真源核对'], ['ci', 'CI 与原型门禁']],
}

function tool(key, areaKey, label, description, views, subviews = []) {
  const first = views[0]
  const reviews = reviewTabs[key]?.map(([review, title, shortLabel]) => {
    const params = new URLSearchParams(first.search)
    params.set('review', review)
    return { ...subview(first.label, first.sourceKey, title, `?${params}`), review, shortLabel }
  })
  const { route, search } = reviews?.[0] ?? first
  return { key, areaKey, label, description, route, search, views, subviews: reviews ? [...subviews, ...reviews] : subviews, reviews }
}

export const DEV_TASK_HANDLING_PANELS = {
  flow: { tabId: 'dev-task-handling-tab-flow', panelId: 'dev-task-handling-panel-flow' },
  list: { tabId: 'dev-task-handling-tab-list', panelId: 'dev-task-handling-panel-list' },
  rules: { tabId: 'dev-task-handling-tab-rules', panelId: 'dev-task-handling-panel-rules' },
}

export const DEV_PERMISSION_ACCESS_VIEWS = ['menu', 'mobile', 'access', 'review', 'graph']

export const DEV_UI_DESIGN_VIEWS = [
  { value: 'samples', ...view('ui-design', '组件样例') },
  { value: 'specification', ...view('ui-design', '设计规范', '?view=specification') },
  { value: 'preview', ...view('ui-design', '可交互设计', '?view=preview') },
]

export function resolveDevUIDesignView(params) {
  const requested = params.get('view')
  if (requested === 'specification' || requested === 'rationale') return requested
  const page = params.get('page')
  if (page === 'controls') return 'samples'
  return page || params.get('erp') || requested === 'preview' ? 'preview' : 'samples'
}

export const DEV_QUALITY_GAPS_VIEW = { ...view('quality-gates', '风险与缺口', '?view=gaps'), keywords: ['改动缺口'] }

export const DEV_WORKSPACE_TOOLS = [
  tool('product-core', areas.productEngineering, '需求变更', '登记需求、追溯决定版本和影响范围', [
    view('product-core', '需求变更'),
  ]),
  tool('flow-explorer', areas.productEngineering, '建模工作台', '查业务对象、标准动作、流程节点、链路交接与订单履约', [
    { ...view('flow-explorer', '业务地图'), keywords: ['流程探索'] },
  ], [
    subview('业务地图', 'status-flows', '订单履约'),
    { ...subview('业务地图', 'flow-explorer', '建模目录', '?library=all'),
      keywords: ['标准动作', '业务对象', '流程环节', '流程分组', '节点全貌'] },
  ]),
  tool('business-rules', areas.productEngineering, '规则与事实', '查办理条件、正式流程、状态变化、业务事实与财务口径', [
    view('business-rules', '状态流转'),
    view('business-rules', '审批流程', '?view=processes'),
    view('business-rules', '决策规则', '?view=decisions'),
    view('business-rules', '业务事实', '?view=facts'),
    view('business-rules', '财务口径', '?view=finance_rules'),
  ], [
    subview('财务口径', 'business-rules', '财务记录', '?view=finance_records'),
  ]),
  tool('task-handling', areas.productEngineering, '岗位与任务', '查谁负责、设备能做什么、实际可见菜单与权限', [
    { ...view('task-handling', '任务清单'), ...DEV_TASK_HANDLING_PANELS.list, shortLabel: '清单' },
    { ...view('task-handling', '任务流', '?view=flow'), ...DEV_TASK_HANDLING_PANELS.flow, shortLabel: '任务流' },
    { ...view('task-handling', '通用办理规则', '?view=rules'), ...DEV_TASK_HANDLING_PANELS.rules, shortLabel: '规则' },
    { ...view('permission-relationships', '岗位职责'), shortLabel: '职责' },
    { ...view('permission-relationships', '有效权限', '?tab=menu'), shortLabel: '权限' },
  ]),
  tool('integration', areas.developmentResources, DEV_INTEGRATION_TITLE, '查接口字段、权限、验证来源与项目关系', [
    view('integration', '接口目录'),
    view('integration', '架构与数据', '?view=architecture'),
    view('integration', '接入核对', '?view=evidence'),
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
  tool('ui-design', areas.developmentResources, '设计与组件', '查看组件样例、设计说明、设计依据和交互稿', DEV_UI_DESIGN_VIEWS, [
    subview('设计规范', 'ui-design', '设计依据', '?view=rationale'),
  ]),
  tool('docs', areas.developmentResources, '文档与规范', '查项目文档、Skill、Agent 分工和图例', [
    view('docs', '项目文档'),
    view('project-skills', '工程规范与 Skill'),
    view('visualization', '图例与专题图'),
  ]),
  tool('quality', areas.quality, '改动核对', '核对工作区改动、验证结果和缺失证据', [
    { ...view('quality', '本次验证'), keywords: ['验证概览', '最近验证', '质量验证'] },
    view('consistency', '规则一致性'),
    DEV_QUALITY_GAPS_VIEW,
    view('integration', '接口变更', '?view=changes'),
    view('quality-gates', '门禁证据', '?view=checks', ['closeout']),
    view('guide', '测试指引'),
  ]),
  tool('execution', areas.quality, '执行与证据', '按批次核对实测、回归与数据准备记录', [
    view('business-chain-audit', '链路实测'),
    view('full-acceptance', '完整回归'),
    view('pressure', '性能与对账'),
    { ...view('archive', '执行记录', '?view=archive&section=batches'), keywords: ['旧版归档', '历史目录', '查记录'] },
  ], [
    { ...subview('执行记录', 'quality-gates', '诊断记录', '?view=run'), keywords: ['本机诊断', '诊断回执'] },
    { ...subview('执行记录', 'data-records', '数据准备记录'), keywords: ['测试数据', '造数记录'] },
  ]),
  tool('coverage', areas.quality, '用例与覆盖', '按业务规则和链路定位未通过、缺证与验收要求', [
    view('rules', '业务用例'),
    view('coverage', '业务覆盖', '?view=coverage&coverage=business'),
    view('coverage', '代码覆盖'),
    view('coverage', '验收要求', '?view=coverage&coverage=acceptance'),
  ], [
    BUSINESS_CASE_MAPPING,
    { ...subview('业务用例', 'source-cases', '链路用例'), keywords: ['验收步骤', '具名用例', '业务规则'] },
    subview('验收要求', 'acceptance-matrix', '验收矩阵'),
    { ...subview('验收要求', 'data-coverage', '样本覆盖'), keywords: ['测试数据', '覆盖范围'] },
  ]),
  tool('quality-gates', areas.quality, '质量门禁', '查门禁定义、Hook 触发条件和执行流程', [
    view('quality-gates', '门禁规则', '?view=governance'),
  ]),
  tool('delivery', areas.delivery, '交付核对', '按环境核对配置、运行版本、发布和恢复证据', [
    { ...view('delivery', '交付概览'), keywords: ['交付实施'] },
    view('server', '环境核验', '?view=server&section=targets'),
    { ...view('database-migration', '数据库迁移'), keywords: ['开发库迁移'] },
  ]),
  tool('customer-config', areas.delivery, '客户配置', '核对配置差异、影响与外部接入边界', [
    { ...view('customer-config', CUSTOMER_IMPACT_VIEW.label, CUSTOMER_IMPACT_VIEW.search), shortLabel: '差异影响', keywords: ['影响分析', '固定领域规则', '联动检查'] },
    { ...view('customer-config', CUSTOMER_EXTENSION_VIEW.label, CUSTOMER_EXTENSION_VIEW.search), shortLabel: '扩展', keywords: ['扩展登记', '外部接入'] },
  ], CUSTOMER_CONFIG_REVIEW_TABS.slice(1).map(({ label, search }) =>
    subview(CUSTOMER_IMPACT_VIEW.label, 'customer-config', label, search)
  )),
  tool('version-center', areas.delivery, '版本与发布', '核对候选资格、部署条件和操作回执', [
    { ...view('version-center', '候选资格', '?view=overview'), keywords: ['候选版本资格', '发布核验'] },
    view('version-center', '版本与部署'),
    view('version-center', '部署拓扑', '?view=topology'),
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

const reviewParameters = new Set(['origin', 'scope', 'item', 'customer', 'config', 'result', 'query'])

function matchesReview(view, criteria, pathname, search) {
  if (view.route !== pathname) return false
  const input = new URLSearchParams(search)
  // 仅为裸专题补齐门禁范围，显式传入的 view 保留原值和重复项供校验。
  if (pathname === DEV_QUALITY_GATES_ROUTE && !input.has('view') && input.has('review')) {
    input.set('view', 'governance')
  }
  for (const key of input.keys()) {
    if (input.getAll(key).length !== 1 || (!criteria.has(key) && !reviewParameters.has(key))) return false
  }
  return [...criteria].every(([key, value]) => input.get(key) === value)
}

export function resolveDevWorkspaceTool(pathname, search = '', hash = '') {
  const params = new URLSearchParams(search)
  const requestedView = params.get('view')?.trim()
  let route = pathname.replace(/\/+$/u, '')
  if (route === DEV_PRODUCT_ENGINEERING_ROUTE && requestedView === 'relationships') route = DEV_DEVELOPMENT_RESOURCES_ROUTE
  if ([DEV_STATUS_FLOWS_ROUTE, DEV_BUSINESS_RULES_ROUTE].includes(route) && Object.hasOwn(DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS, requestedView)) {
    route = resolveDevFlowViewRoute(requestedView)
  }
  let sourceKey = routeEntries.get(route)
  if (route === DEV_QUALITY_GATES_ROUTE && !['run', 'checks', 'gaps'].includes(requestedView)) {
    params.set('view', 'governance')
  }
  if (route === DEV_QUALITY_ROUTE || route === DEV_TESTING_ROUTE) {
    const report = resolveDevTestingNavKey(route, search, hash)
    sourceKey = report === 'overview' ? 'quality' : report
    if (route === DEV_TESTING_ROUTE && params.has('review')) {
      // 三个专题均可单独打开。附带报告范围时，仍须完整、唯一地匹配业务用例的规则范围。
      const entry = viewOwners.get(BUSINESS_CASE_MAPPING.sourceKey).find(({ view }) => view.review === params.get('review'))
      if (entry) {
        const { tool, view, primaryView } = entry
        const criteria = new URLSearchParams(params.has('view') ? primaryView.search : '')
        criteria.set('review', view.review)
        if (matchesReview(view, criteria, route, params)) return { tool, view, primaryView }
      }
    }
    if (report === 'server') {
      params.set('view', 'server')
      params.set('section', resolveDevTestingServerSection(new URLSearchParams(search), hash))
    } else if (report === 'coverage' && params.get('coverage') === 'gates') {
      params.set('coverage', 'acceptance')
    }
  }
  if (sourceKey === 'customer-config' && !params.has('view') && !params.has('review')) {
    params.set('review', CUSTOMER_IMPACT_VIEW.value)
  }
  if (sourceKey === 'ui-design') params.set('view', resolveDevUIDesignView(params))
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
  const match = matches?.find(({ view, criteria }) => view.review
    ? matchesReview(view, criteria, route, search)
    : [...criteria].every(([key, value]) => params.get(key) === value)) || matches?.findLast(({ view }) => !view.review)
  return match ? { tool: match.tool, view: match.view, primaryView: match.primaryView } : null
}

export function modelReviewURL(review, options = {}) {
  const selected = DEV_WORKSPACE_TOOLS.flatMap((item) => item.subviews).find((item) => item.review && item.review === review)
  if (!selected) throw new Error('未登记的核对视图')
  const params = new URLSearchParams(selected.search)
  for (const [key, value] of Object.entries(options)) {
    if (value && reviewParameters.has(key)) params.set(key, value)
  }
  return `${selected.route}?${params}`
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
  if (view.route !== pathname || view.sourceKey === 'delivery' || view.sourceKey === 'customer-config') {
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
    const retained = !view.review && existingReport === nextReport && nextReport === 'coverage'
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
