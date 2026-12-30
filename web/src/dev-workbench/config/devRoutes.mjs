export const DEV_WORKBENCH_FAVICON_HREF = new URL('../assets/favicon-dev.svg?no-inline', import.meta.url).href

export const DEV_HUB_ROUTE = '/__dev'
export const DEV_PRODUCT_ENGINEERING_ROUTE = '/__dev/product-engineering'
export const DEV_DEVELOPMENT_RESOURCES_ROUTE = '/__dev/development-resources'
export const DEV_PRODUCT_CORE_ROUTE = '/__dev/product-core'
export const DEV_INTEGRATION_ROUTE = '/__dev/integration'
export const DEV_INFRASTRUCTURE_ROUTE = '/__dev/infrastructure'
export const DEV_INTEGRATION_TITLE = '接口与数据'
export const DEV_PERMISSION_RELATIONSHIPS_ROUTE =
  '/__dev/permission-relationships'
export const DEV_QUALITY_ROUTE = '/__dev/quality'
export const DEV_DELIVERY_ROUTE = '/__dev/delivery'

export const DEV_DOCS_ROUTE = '/__dev/docs'
export const DEV_PROJECT_SKILLS_ROUTE = '/__dev/project-skills'
export const DEV_VISUALIZATION_ROUTE = '/__dev/visualization'
export const DEV_FLOW_EXPLORER_ROUTE = '/__dev/flow-explorer'
export const DEV_FLOW_DEFAULT_SCENE = 'production_to_inventory'
export const DEV_BUSINESS_RULES_ROUTE = '/__dev/business-rules'
export const DEV_TASK_HANDLING_ROUTE = '/__dev/task-handling'
export const DEV_UI_DESIGN_ROUTE = '/__dev/ui-design'
export const DEV_CUSTOMER_CONFIG_ROUTE = '/__dev/customer-config'
export const DEV_DATABASE_MIGRATION_ROUTE = '/__dev/database-migration'
export const DEV_TESTING_ROUTE = '/__dev/testing'
export const DEV_BUSINESS_CHAIN_AUDIT_ROUTE = '/__dev/business-chain-audit'
export const DEV_QUALITY_GATES_ROUTE = '/__dev/quality-gates'
export const DEV_VERSION_CENTER_ROUTE = '/__dev/version-center'
export const DEV_VERSION_GUIDE_ROUTE = '/__dev/version-center/guide'
export const DEV_DRILL_RECOVERY_ROUTE = '/__dev/drill-recovery'

export const DEV_ERP_PERMISSION_ROUTE = '/erp/system/permissions'

// 只有具备独立正文的资料可并排查阅。完整工具和报告使用主区。
export function isDevReadingDetail({ pathname, search }) {
  const params = new URLSearchParams(search)
  const hasOne = (key) => params.getAll(key).length === 1 && Boolean(params.get(key)?.trim())
  if (pathname === DEV_DOCS_ROUTE) return hasOne('path')
  if (!hasOne('view')) return false
  const view = params.get('view')
  if (pathname === DEV_QUALITY_GATES_ROUTE) return view === 'run' && hasOne('operation')
  if (pathname !== DEV_TESTING_ROUTE) return false
  return (view === 'data-records' && hasOne('dataReceipt')) || (view === 'full-acceptance' && hasOne('receiptRun'))
}

export function devERPFrontendURL(requestURL, port) {
  const url = new URL(requestURL)
  url.protocol = 'http:'
  url.port = String(port)
  return url.href
}

// 独立控制台仅在本地配置了 ERP 端口时提供业务入口。
export function resolveErpPageHref(path, env = import.meta.env, origin = typeof window !== 'undefined' ? window.location.origin : '') {
  if (!path?.startsWith('/erp/')) return null
  const url = new URL(path, origin || 'http://localhost')
  if (!url.pathname.startsWith('/erp/')) return null
  const port = env?.PLUSH_LOCAL_ERP_WEB_PORT
  if (port && origin) return devERPFrontendURL(url, port)
  return env?.PLUSH_STANDALONE_WORKBENCH ? null : path
}

export function devFlowExplorerChainURL(chainKey, nodeKey, mode) {
  const params = new URLSearchParams({ chain: chainKey })
  if (nodeKey) params.set('node', nodeKey)
  if (mode) params.set('mode', mode)
  return `${DEV_FLOW_EXPLORER_ROUTE}?${params}`
}

export function devFlowExplorerLibraryURL({ chain, node, q, page, type } = {}) {
  const params = new URLSearchParams({ library: 'all' })
  if (chain && chain !== 'all') params.set('chain', chain)
  if (node) params.set('node', node)
  if (q) params.set('q', q)
  if (type) params.set('type', type)
  if (page > 1) params.set('page', page)
  return `${DEV_FLOW_EXPLORER_ROUTE}?${params}`
}

export function devFlowExplorerFocusURL(nodeId) {
  return `${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ focus: nodeId })}`
}

export const DEV_WORKBENCH_AREA_KEYS = Object.freeze({
  productEngineering: 'product-engineering',
  developmentResources: 'development-resources',
  quality: 'quality',
  delivery: 'delivery',
})

function testingReport(key, label, view = key, query = {}) {
  return { key, label, route: DEV_TESTING_ROUTE, search: `?${new URLSearchParams({ view, ...query })}` }
}

export const DEV_TESTING_NAV_ITEMS = Object.freeze([
  { key: 'overview', label: '验证概览', route: DEV_QUALITY_ROUTE },
  { key: 'consistency', label: '规则一致性', route: DEV_QUALITY_ROUTE, search: '?view=consistency' },
  { key: 'business-chain-audit', label: '链路实测', route: DEV_BUSINESS_CHAIN_AUDIT_ROUTE },
  testingReport('coverage', '本地覆盖报告'),
  testingReport('full-acceptance', '完整回归'),
  testingReport('pressure', '压力报告'),
  testingReport('server', '环境核验', 'server', { section: 'targets' }),
  testingReport('archive', '历史验证记录'),
  testingReport('rules', '关键测试用例', 'coverage', { coverage: 'rules' }),
  testingReport('source-cases', '链路用例'),
  testingReport('acceptance-matrix', '验收矩阵'),
  testingReport('data-coverage', '样本覆盖'),
  testingReport('data-records', '数据准备记录'),
  testingReport('guide', '测试指引'),
  { key: 'quality-gates', label: '质量门禁', route: DEV_QUALITY_GATES_ROUTE },
])

// 一级菜单使用稳定责任域；二级菜单使用开发者要完成的任务或查看的对象。
// 路由和内部 key 不随可见名称调整，避免文案治理扩大为深链迁移。
export const DEV_WORKSPACE_NAV_ITEMS = Object.freeze([
  Object.freeze({
    key: DEV_WORKBENCH_AREA_KEYS.productEngineering,
    route: DEV_PRODUCT_ENGINEERING_ROUTE,
    label: '业务梳理',
    description: '需求变更、业务建模、规则与岗位权限',
  }),
  Object.freeze({
    key: DEV_WORKBENCH_AREA_KEYS.developmentResources,
    route: DEV_DEVELOPMENT_RESOURCES_ROUTE,
    label: '研发资源',
    description: '接口、文档、Skill、图例与项目关系图',
  }),
  Object.freeze({
    key: DEV_WORKBENCH_AREA_KEYS.quality,
    route: DEV_QUALITY_ROUTE,
    label: '质量验证',
    description: '改动核对、执行与证据、用例与覆盖、质量门禁',
  }),
  Object.freeze({
    key: DEV_WORKBENCH_AREA_KEYS.delivery,
    route: DEV_DELIVERY_ROUTE,
    label: '交付实施',
    description: '交付核对、客户配置、版本与发布、安全与恢复',
  }),
])

export const DEV_SECONDARY_NAV_ITEMS = Object.freeze([
  Object.freeze({
    key: 'product-core',
    areaKey: DEV_WORKBENCH_AREA_KEYS.productEngineering,
    route: DEV_PRODUCT_CORE_ROUTE,
    label: '需求变更',
  }),
  Object.freeze({
    key: 'flow-explorer',
    areaKey: DEV_WORKBENCH_AREA_KEYS.productEngineering,
    route: DEV_FLOW_EXPLORER_ROUTE,
    label: '建模工作台',
  }),
  Object.freeze({
    key: 'business-rules',
    areaKey: DEV_WORKBENCH_AREA_KEYS.productEngineering,
    route: DEV_BUSINESS_RULES_ROUTE,
    label: '业务规则',
  }),
  Object.freeze({
    key: 'task-handling',
    areaKey: DEV_WORKBENCH_AREA_KEYS.productEngineering,
    route: DEV_TASK_HANDLING_ROUTE,
    label: '任务办理',
  }),
  Object.freeze({
    key: 'permission-relationships',
    areaKey: DEV_WORKBENCH_AREA_KEYS.productEngineering,
    route: DEV_PERMISSION_RELATIONSHIPS_ROUTE,
    label: '权限关系',
  }),
  Object.freeze({
    key: 'ui-design',
    areaKey: DEV_WORKBENCH_AREA_KEYS.developmentResources,
    route: DEV_UI_DESIGN_ROUTE,
    label: '交互设计',
  }),
  Object.freeze({
    key: 'integration',
    areaKey: DEV_WORKBENCH_AREA_KEYS.developmentResources,
    route: DEV_INTEGRATION_ROUTE,
    label: DEV_INTEGRATION_TITLE,
  }),
  Object.freeze({
    key: 'infrastructure',
    areaKey: DEV_WORKBENCH_AREA_KEYS.developmentResources,
    route: DEV_INFRASTRUCTURE_ROUTE,
    label: '网络与存储',
  }),
  Object.freeze({
    key: 'docs',
    areaKey: DEV_WORKBENCH_AREA_KEYS.developmentResources,
    route: DEV_DOCS_ROUTE,
    label: '项目文档',
  }),
  Object.freeze({
    key: 'project-skills',
    areaKey: DEV_WORKBENCH_AREA_KEYS.developmentResources,
    route: DEV_PROJECT_SKILLS_ROUTE,
    label: 'Agent 规范与约束',
  }),
  Object.freeze({
    key: 'visualization',
    areaKey: DEV_WORKBENCH_AREA_KEYS.developmentResources,
    route: DEV_VISUALIZATION_ROUTE,
    label: '可视化规范',
  }),
  Object.freeze({
    key: 'testing',
    areaKey: DEV_WORKBENCH_AREA_KEYS.quality,
    route: DEV_TESTING_ROUTE,
    label: '测试验证',
    showInNavigation: false,
  }),
  Object.freeze({
    key: 'business-chain-audit',
    areaKey: DEV_WORKBENCH_AREA_KEYS.quality,
    route: DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
    label: '链路实测报告',
    showInNavigation: false,
  }),
  Object.freeze({
    key: 'quality-gates',
    areaKey: DEV_WORKBENCH_AREA_KEYS.quality,
    route: DEV_QUALITY_GATES_ROUTE,
    label: '质量门禁',
  }),
  Object.freeze({
    key: 'customer-config',
    areaKey: DEV_WORKBENCH_AREA_KEYS.delivery,
    route: DEV_CUSTOMER_CONFIG_ROUTE,
    label: '客户配置',
  }),
  Object.freeze({
    key: 'database-migration',
    areaKey: DEV_WORKBENCH_AREA_KEYS.delivery,
    route: DEV_DATABASE_MIGRATION_ROUTE,
    label: '数据库迁移',
  }),
  Object.freeze({
    key: 'version-center',
    areaKey: DEV_WORKBENCH_AREA_KEYS.delivery,
    route: DEV_VERSION_CENTER_ROUTE,
    label: '版本发布',
  }),
  Object.freeze({
    key: 'drill-recovery',
    areaKey: DEV_WORKBENCH_AREA_KEYS.delivery,
    route: DEV_DRILL_RECOVERY_ROUTE,
    label: '安全与恢复',
  }),
])

// 工作区视图只引用路由登记键。带查询参数的测试报告复用同一条测试路由。
export const DEV_VIEW_SOURCES = Object.freeze([
  ...DEV_WORKSPACE_NAV_ITEMS,
  ...DEV_SECONDARY_NAV_ITEMS,
  ...DEV_TESTING_NAV_ITEMS.filter((entry) => entry.search),
  { key: 'version-guide', label: '发布指引', route: DEV_VERSION_GUIDE_ROUTE },
])

export const DEV_PAGE_TITLE_BY_ROUTE = Object.freeze({
  [DEV_HUB_ROUTE]: '研发控制台',
  ...Object.fromEntries(DEV_VIEW_SOURCES.filter((item) => !item.search).map((item) => [item.route, item.label])),
})

function normalizeDevPathname(pathname = '') {
  const rawPath = String(pathname || '')
  if (rawPath === '/') return rawPath
  return rawPath.replace(/\/+$/, '')
}

export function resolveDevWorkbenchAreaKey(pathname = '') {
  const normalizedPath = normalizeDevPathname(pathname)
  const primaryItem = DEV_WORKSPACE_NAV_ITEMS.find(
    (item) => item.route === normalizedPath
  )
  if (primaryItem) return primaryItem.key

  return (
    DEV_SECONDARY_NAV_ITEMS.find((item) => item.route === normalizedPath)
      ?.areaKey || ''
  )
}

export function resolveDevPageTitle(pathname, appTitle) {
  const devTitle = DEV_PAGE_TITLE_BY_ROUTE[normalizeDevPathname(pathname)]
  return devTitle ? `${devTitle} · ${appTitle}` : appTitle
}
