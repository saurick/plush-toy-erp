import {
  DEV_FLOW_DEFAULT_SCENE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_DELIVERY_ROUTE,
  DEV_DEVELOPMENT_RESOURCES_ROUTE,
  DEV_INTEGRATION_TITLE,
  DEV_PRODUCT_ENGINEERING_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_QUALITY_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_TESTING_NAV_ITEMS,
  DEV_TESTING_ROUTE,
  DEV_VERSION_GUIDE_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
} from './devRoutes.mjs'
import { PROJECT_SKILL_VIEWS } from './devWorkspaceDocumentViews.mjs'
import { DEV_DELIVERY_TARGETS } from './devDelivery.mjs'
import { DEV_CUSTOMER_SCOPE_REGISTRY } from './devCustomerScope.mjs'
import { integrationViewSearch, resolveIntegrationWorkspaceView } from './devIntegrationQuery.mjs'
import { resolveDevTestingNavKey } from './devTesting.mjs'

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

function tool(key, areaKey, label, description, views, subviews = []) {
  const { route, search } = views[0]
  return { key, areaKey, label, description, route, search, views, subviews }
}

function reviewView(source, label, review) {
  return { ...view(source, label, `?view=${review}`), review }
}

export const MODEL_VIEWS = [
  { ...view('flow-explorer', 'L0 订单履约全景'), value: 'atlas', keywords: ['流程探索', '业务地图', '17 环节履约总图', '订单全流程', '异常处理'] },
  { ...view('flow-explorer', 'L1 业务链与推演 (11 链)', `?scene=${DEV_FLOW_DEFAULT_SCENE}`), value: 'process' },
  {
    ...view('flow-explorer', 'L2 节点契约字典 (285)', '?library=all'),
    value: 'nodes',
    keywords: ['标准动作', '业务对象', '流程环节', '流程分组', '节点全貌', '契约全貌', '准入规则', '状态跃迁', '协同分工', '账本事实', '验证依据'],
  },
  { ...view('flow-explorer', '版本对比', '?workspace=versions'), value: 'versions' },
]

export const RECOVERY_VIEWS = [
  { ...view('drill-recovery', '安全核验'), value: 'security' },
  { ...view('drill-recovery', '恢复演练', '?view=drills'), value: 'drills' },
  { ...view('drill-recovery', '备份记录', '?view=backups'), value: 'backups' },
].map((item) => ({ ...item, tabId: `dev-recovery-tab-${item.value}`, panelId: `dev-recovery-panel-${item.value}` }))

export const DEV_TASK_HANDLING_PANELS = {
  flow: { tabId: 'dev-task-handling-tab-flow', panelId: 'dev-task-handling-panel-flow' },
  list: { tabId: 'dev-task-handling-tab-list', panelId: 'dev-task-handling-panel-list' },
  rules: { tabId: 'dev-task-handling-tab-rules', panelId: 'dev-task-handling-panel-rules' },
}

export const DEV_PERMISSION_ACCESS_VIEWS = ['menu', 'mobile', 'access', 'review', 'graph']

export const DEV_UI_DESIGN_VIEWS = [
  { value: 'samples', ...view('ui-design', '组件样例'), keywords: ['UI 交互设计'] },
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

export const DEV_QUALITY_GAPS_VIEW = { ...view('quality', '风险与缺口', '?view=gaps'), keywords: ['改动缺口'] }

export const DEV_WORKSPACE_TOOLS = [
  tool('product-core', areas.productEngineering, '需求变更', '登记需求、追溯决定版本和影响范围', [
    { ...view('product-core', '需求变更'), keywords: ['需求记录'] },
  ]),
  tool('flow-explorer', areas.productEngineering, '建模工作台', '从 L0 订单履约全景下钻 L1 业务链与推演，查 L2 节点契约、ERP 落点和版本差异', MODEL_VIEWS, [
    { ...subview('L0 订单履约全景', 'flow-explorer', '11 链跨链交接', '?workspace=handoffs'), keywords: ['业务交接图'] },
  ]),
  tool('business-rules', areas.productEngineering, '规则与事实', '查办理条件、正式流程、状态变化、业务事实、财务口径与公式体系', [
    { ...view('business-rules', '状态流转'), keywords: ['状态机', '生命周期'] },
    view('business-rules', '审批流程', '?view=processes'),
    { ...view('business-rules', '决策规则', '?view=decisions'), keywords: ['决策表', 'DMN'] },
    { ...view('business-rules', '业务事实', '?view=facts'), keywords: ['红冲'] },
    view('business-rules', '财务口径', '?view=finance_rules'),
    { ...view('business-rules', '公式体系', '?view=formulas'), keywords: ['计算公式', '五问切分律', '名动分离', '五元组', '业务公式', 'F01', '守恒', 'Round6', '未结金额', '可用库存'] },
  ], [
    subview('财务口径', 'business-rules', '财务关联概览', '?view=finance_rules&finance_topic=overview'),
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
    view('integration', '接口变更', '?view=changes'),
    view('integration', '架构与数据', '?view=architecture'),
    view('integration', '接入核对', '?view=verification'),
  ], [
    { ...subview('架构与数据', 'integration', '项目关系', '?view=architecture&architectureTab=relationships'), keywords: ['项目关系图', '研发资源'] },
  ]),
  tool('infrastructure', areas.developmentResources, '网络与存储', '查访问路径、故障影响、附件存储与成套恢复', [
    { ...view('infrastructure', '网络架构'), keywords: ['VPN', 'Tunnel', '短信'] },
    { ...view('infrastructure', '存储架构', '?view=storage'), keywords: ['S3'] },
    view('infrastructure', '全景总览', '?view=overview'),
    view('infrastructure', '安全边界（推演）', '?view=security'),
    { ...view('infrastructure', '备份容灾（推演）', '?view=backup'), keywords: ['隔离恢复'] },
  ]),
  tool('ui-design', areas.developmentResources, '设计与组件', '查看组件样例、设计规范与可交互设计', DEV_UI_DESIGN_VIEWS, [
    subview('设计规范', 'ui-design', '设计依据', '?view=rationale'),
  ]),
  tool('docs', areas.developmentResources, '文档与规范', '查项目文档、图例与专题图', [
    { ...view('docs', '项目文档'), keywords: ['开发文档'] },
    { ...view('visualization', '图例与专题图'), keywords: ['图解', '可视化表达', '建模规范', 'BPMN', 'DMN'] },
  ]),
  tool(
    'project-skills',
    areas.developmentResources,
    'Agent 规范与约束',
    '查项目规则、Skill、Agent 运行分工与 CLI 门禁闭环',
    PROJECT_SKILL_VIEWS.map(({ label, search, ...options }) => ({ ...view('project-skills', label, search), ...options }))
  ),
  tool('quality', areas.quality, '改动核对', '核对工作区改动、验证结果和缺失证据', [
    { ...view('quality', '本次验证'), keywords: ['验证概览', '最近验证', '质量验证', '改动验证', '测试执行'] },
    view('consistency', '规则一致性'),
    DEV_QUALITY_GAPS_VIEW,
    view('quality', '门禁证据', '?view=checks', ['closeout']),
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
    reviewView('testing', '六类验证矩阵', 'matrix'),
    reviewView('testing', '缺口与漂移', 'drift'),
    view('rules', '业务用例'),
    view('coverage', '业务覆盖', '?view=coverage&coverage=business'),
    view('coverage', '代码覆盖'),
    view('coverage', '验收要求', '?view=coverage&coverage=acceptance'),
    view('guide', '测试指引'),
  ], [
    BUSINESS_CASE_MAPPING,
    { ...subview('业务用例', 'source-cases', '链路用例'), keywords: ['验收步骤', '具名用例', '业务规则'] },
    subview('验收要求', 'acceptance-matrix', '验收矩阵'),
    { ...subview('验收要求', 'data-coverage', '样本覆盖'), keywords: ['测试数据', '覆盖范围'] },
  ]),
  tool('quality-gates', areas.quality, '质量门禁', '查门禁定义、Hook 触发条件和执行流程', [
    view('quality-gates', '门禁规则', '?view=governance'),
    reviewView('quality-gates', '同源真源核对', 'truth'),
    reviewView('quality-gates', 'CI 与原型门禁', 'ci'),
  ]),
  tool('delivery', areas.delivery, '交付核对', '按环境核对配置、运行版本、发布和恢复证据', [
    { ...view('delivery', '交付概览'), keywords: ['交付实施'] },
    view('delivery', '环境核验', '?view=environments'),
    { ...view('database-migration', '开发库迁移（本机）'), keywords: ['数据库迁移'] },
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
    { ...subview('候选资格', 'version-guide', '发布指引'), standaloneDocument: true },
  ]),
  tool('drill-recovery', areas.delivery, '安全与恢复', '查安全核验、恢复演练与备份证据', RECOVERY_VIEWS),
]

export function searchDevWorkspaceTools(matches) {
  return DEV_WORKSPACE_TOOLS.flatMap((tool) => {
    const results = []
    const entry = tool.route + tool.search
    if (matches(tool.label, tool.description)) {
      results.push({ key: tool.key, label: tool.label, detail: tool.description, to: entry })
    }
    for (const view of [...tool.views, ...tool.subviews]) {
      const to = view.route + view.search
      if (results.some((item) => item.to === to)) continue
      if (!matches(view.label, view.entryLabel, ...(view.keywords || []))) continue
      const label = view.entryLabel ? `${view.label} · ${view.entryLabel}` : view.label
      results.push({ key: to, label, detail: tool.label, to })
    }
    return results
  })
}

const viewOwners = new Map()
for (const item of DEV_WORKSPACE_TOOLS) {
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
  for (const key of input.keys()) {
    if (input.getAll(key).length !== 1 || (!criteria.has(key) && !reviewParameters.has(key))) return false
  }
  return [...criteria].every(([key, value]) => input.get(key) === value)
}

// 历史书签和导航高亮共享同一落点。只替换归属字段，保留选择、回执和过滤范围。
export function devWorkspaceRedirect(pathname, search) {
  const params = new URLSearchParams(search)
  const view = params.get('view')
  const oldProjectGraph = pathname === DEV_PRODUCT_ENGINEERING_ROUTE && view === 'relationships' && !params.has('chain')
  if (pathname === DEV_DEVELOPMENT_RESOURCES_ROUTE || oldProjectGraph) {
    pathname = DEV_INTEGRATION_ROUTE
    params.set('view', 'architecture')
    params.set('architectureTab', 'relationships')
  } else if (pathname === DEV_PRODUCT_ENGINEERING_ROUTE) {
    pathname = DEV_FLOW_EXPLORER_ROUTE
    params.set('workspace', 'handoffs')
    params.delete('view')
  } else if (pathname === DEV_QUALITY_GATES_ROUTE && ['gaps', 'checks'].includes(view)) {
    pathname = DEV_QUALITY_ROUTE
  } else if (pathname === DEV_TESTING_ROUTE && !params.size) {
    // 先写入首签查询，后续只更新筛选时仍留在矩阵。
    const coverage = DEV_WORKSPACE_TOOLS.find((item) => item.key === 'coverage')
    return { pathname: coverage.route, search: coverage.search }
  } else if (pathname === DEV_TESTING_ROUTE && view === 'server' && params.get('section') === 'targets') {
    pathname = DEV_DELIVERY_ROUTE
    params.set('view', 'environments')
    params.delete('section')
  } else {
    return null
  }
  return { pathname, search: `?${params}` }
}

export function resolveDevWorkspaceTool(pathname, search = '', hash = '') {
  const params = new URLSearchParams(search)
  const route = pathname.replace(/\/+$/u, '')
  const redirect = devWorkspaceRedirect(route, params)
  if (redirect) return resolveDevWorkspaceTool(redirect.pathname, redirect.search, hash)
  const requestedView = params.get('view')?.trim()
  let sourceKey = routeEntries.get(route)
  if (sourceKey === 'flow-explorer') {
    const workspace = params.get('workspace')
    // 这里只决定工作台目录里的层级名称，页面继续校验原始查询和书签。
    if (workspace === 'directory') params.set('library', 'all')
    else if (params.has('scene') || (!workspace && !params.has('library') && (params.has('chain') || params.has('focus'))) ||
      ['process', 'connections', 'checks', 'drawing', 'compose', 'receipt', 'batch', 'cycle'].includes(workspace)) {
      params.set('scene', DEV_FLOW_DEFAULT_SCENE)
    }
  }
  if (route === DEV_QUALITY_GATES_ROUTE || route === DEV_TESTING_ROUTE) {
    // 旧专题仅接受完整、唯一的原范围，不能用额外筛选绕过原参数校验。
    const legacy = params.get('review')
    const review = legacy || requestedView
    const entry = viewOwners.get(legacy === 'mapping' ? 'rules' : sourceKey)?.find(({ view }) => view.review && view.review === review)
    if (entry) {
      const { tool, view, primaryView } = entry
      const scope = route === DEV_TESTING_ROUTE ? '?view=coverage&coverage=rules' : '?view=governance'
      const criteria = new URLSearchParams(legacy ? (params.has('view') ? scope : '') : view.search)
      if (legacy) criteria.set('review', legacy)
      if (matchesReview(view, criteria, route, params)) return { tool, view, primaryView }
    }
    if (route === DEV_QUALITY_GATES_ROUTE && requestedView !== 'run') params.set('view', 'governance')
  }
  if (route === DEV_TESTING_ROUTE || (route === DEV_QUALITY_ROUTE && !['gaps', 'checks'].includes(requestedView))) {
    const report = resolveDevTestingNavKey(route, search, hash)
    sourceKey = report === 'overview' ? 'quality' : report
    if (report === 'coverage' && params.get('coverage') === 'gates') params.set('coverage', 'acceptance')
  }
  if (sourceKey === 'infrastructure' && requestedView === 'recovery') params.set('view', 'backup')
  if (sourceKey === 'drill-recovery' && params.getAll('view').length !== 1) params.delete('view')
  if (sourceKey === 'customer-config' && !params.has('view') && !params.has('review')) {
    params.set('review', CUSTOMER_IMPACT_VIEW.value)
  }
  if (sourceKey === 'ui-design') params.set('view', resolveDevUIDesignView(params))
  if (sourceKey === 'integration') params.set('view', resolveIntegrationWorkspaceView(params))
  if (sourceKey === 'permission-relationships' && DEV_PERMISSION_ACCESS_VIEWS.includes(params.get('tab'))) {
    params.set('tab', 'menu')
  }
  const matches = viewOwners.get(sourceKey)
  const match = matches?.find(({ view, criteria }) => !view.review &&
    [...criteria].every(([key, value]) => params.get(key) === value)) || matches?.findLast(({ view }) => !view.review)
  return match ? { tool: match.tool, view: match.view, primaryView: match.primaryView } : null
}

export function modelReviewURL(review, options = {}) {
  const selected = DEV_WORKSPACE_TOOLS.flatMap((item) => [...item.views, ...item.subviews]).find((item) => item.review && item.review === review)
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
  const scopedTarget = ['version-center', 'delivery'].includes(view.sourceKey)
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
  } else if (['business-rules', 'task-handling', 'development-resources', 'drill-recovery', 'version-center'].includes(view.sourceKey)) {
    if (view.sourceKey === 'drill-recovery' && params.has('drill')) {
      params.delete('drill')
      params.delete('target')
    }
    params.delete('view')
  } else {
    return view.search
  }
  for (const [key, value] of selection) params.set(key, value)
  return params.size ? `?${params}` : ''
}
