import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  DEV_HUB_ROUTE,
  DEV_VIEW_SOURCES,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_TESTING_NAV_ITEMS,
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
  resolveDevPageTitle,
  resolveDevWorkbenchAreaKey,
} from './devRoutes.mjs'
import { DEV_WORKSPACE_TOOLS, devWorkspaceRedirect, devWorkspaceViewSearch, getDevWorkspaceAreaTools, resolveDevWorkspaceTool, searchDevWorkspaceTools } from './devWorkspaceTools.mjs'

const devPageSources = [
  'DevProductCorePage.jsx',
  'DevProjectSkillsPage.jsx',
  'DevPermissionRelationshipsPage.jsx',
  'DevIntegrationPage.jsx',
  'DevFlowStateObservatoryPage.jsx',
  'DevFlowExplorerPage.jsx',
  'DevTaskHandlingPage.jsx',
  'DevTestingPage.jsx',
  'DevQualityGatesPage.jsx',
  'DevUIDesignPage.jsx',
  'DevCustomerConfigPage.jsx',
  'DevDatabaseMigrationPage.jsx',
  'DevVersionCenterPage.jsx',
  'DevDrillRecoveryPage.jsx',
].map((fileName) =>
  readFileSync(new URL(`../pages/${fileName}`, import.meta.url), 'utf8')
)
const devPageNavSource = readFileSync(
  new URL('../components/DevPageNav.jsx', import.meta.url),
  'utf8'
)
const devEnvironmentEvidencePanelSource = readFileSync(
  new URL('../components/DevEnvironmentEvidencePanel.jsx', import.meta.url),
  'utf8'
)
const devWorkbenchAreaPageSource = readFileSync(
  new URL('../pages/DevWorkbenchAreaPage.jsx', import.meta.url),
  'utf8'
)
function destinations(term) {
  return searchDevWorkspaceTools((...parts) => parts.join(' ').includes(term)).map(({ to }) => to)
}

test('控制台根入口直接进入建模工作台，文档默认打开阅读器', () => {
  const routes = readFileSync(new URL('../DevWorkbenchRoutes.jsx', import.meta.url), 'utf8')
  assert.match(routes, /<Route index element=\{<Navigate to=\{DEV_FLOW_EXPLORER_ROUTE\} replace \/>\}/u)
  assert.equal(DEV_HUB_ROUTE, '/__dev')
  assert.equal(resolveDevWorkspaceTool(DEV_HUB_ROUTE), null)
  assert.equal(DEV_WORKSPACE_TOOLS.find(({ key }) => key === 'docs').search, '')
})

test('Agent 规范与约束 独立归属研发资源，旧检索词直达对应主视图', () => {
  const route = '/__dev/project-skills'
  const { tool } = resolveDevWorkspaceTool(route)
  assert.equal(resolveDevPageTitle(route, 'ERP'), 'Agent 规范与约束 · ERP')
  assert.equal(tool.key, 'project-skills')
  assert.deepEqual(resolveDevWorkspaceTool('/__dev/docs').tool.views.map((view) => view.label), ['项目文档', '可视化'])
  assert.deepEqual(tool.views.map(({ label, search }) => [label, search]), [
    ['项目 Skill', ''], ['项目规则', '?view=rules'], ['Agent 分工', '?view=agent-roles'], ['CLI 与门禁映射', '?view=harness'],
  ])
  for (const [term, index] of [['Agent Harness', 0], ['AI 工程约束', 0], ['工程规范与 Skill', 0], ['项目 Skill', 0], ['项目规则', 1],
    ['AGENTS.md', 1], ['子代理', 2], ['CLI Harness', 3]]) {
    assert(destinations(term).includes(route + tool.views[index].search), term)
  }
})

test('every dev route exposes a distinct browser title', () => {
  assert.equal(resolveDevPageTitle('/__dev', 'Plush Toy ERP'), '研发控制台 · Plush Toy ERP')
  assert.equal(
    resolveDevPageTitle('/__dev/product-core', 'Plush Toy ERP'),
    '需求变更 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/permission-relationships', 'Plush Toy ERP'),
    '权限关系 · Plush Toy ERP'
  )
  assert.equal(resolveDevPageTitle('/__dev/integration', 'Plush Toy ERP'), '接口与数据 · Plush Toy ERP')
  assert.equal(
    resolveDevPageTitle('/__dev/testing', 'Plush Toy ERP'),
    '测试验证 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/erp/dashboard', 'Plush Toy ERP'),
    'Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/docs/', 'Plush Toy ERP'),
    '项目文档 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/flow-explorer', 'Plush Toy ERP'),
    '建模工作台 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/quality', 'Plush Toy ERP'),
    '质量验证 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/quality-gates', 'Plush Toy ERP'),
    '质量门禁 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/version-center', 'Plush Toy ERP'),
    '版本发布 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/version-center/guide', 'Plush Toy ERP'),
    '发布指引 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/drill-recovery', 'Plush Toy ERP'),
    '安全与恢复 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevWorkspaceTool('/__dev/data-preparation'), null
  )
  assert.equal(
    resolveDevPageTitle('/__dev/database-migration', 'Plush Toy ERP'),
    '数据库迁移 · Plush Toy ERP'
  )
})

test('route ownership retains four responsibility areas and keeps all deep links', () => {
  assert.deepEqual(
    DEV_WORKSPACE_NAV_ITEMS.map((item) => item.route),
    [
      '/__dev/product-engineering',
      '/__dev/development-resources',
      '/__dev/quality',
      '/__dev/delivery',
    ]
  )
  assert.deepEqual(
    DEV_WORKSPACE_NAV_ITEMS.map((item) => item.label),
    ['业务梳理', '研发资源', '质量验证', '交付实施']
  )
  assert.deepEqual(
    DEV_SECONDARY_NAV_ITEMS.map((item) => [item.areaKey, item.label]),
    [
      ['product-engineering', '需求变更'],
      ['product-engineering', '建模工作台'],
      ['product-engineering', '业务规则'],
      ['product-engineering', '任务办理'],
      ['product-engineering', '权限关系'],
      ['development-resources', '交互设计'],
      ['development-resources', '接口与数据'],
      ['development-resources', '网络与存储'],
      ['development-resources', '项目文档'],
      ['development-resources', 'Agent 规范与约束'],
      ['development-resources', '可视化规范'],
      ['quality', '测试验证'],
      ['quality', '链路实测报告'],
      ['quality', '质量门禁'],
      ['delivery', '客户配置'],
      ['delivery', '数据库迁移'],
      ['delivery', '版本发布'],
      ['delivery', '安全与恢复'],
    ]
  )
  assert.equal(
    new Set(DEV_WORKSPACE_NAV_ITEMS.map((item) => item.route)).size,
    DEV_WORKSPACE_NAV_ITEMS.length
  )
  assert(
    DEV_WORKSPACE_NAV_ITEMS.every(
      (item) =>
        item.label && item.description && item.route.startsWith('/__dev')
    )
  )
  assert.equal(
    resolveDevWorkbenchAreaKey('/__dev/product-core'),
    'product-engineering'
  )
  assert.equal(
    resolveDevWorkbenchAreaKey('/__dev/permission-relationships'),
    'product-engineering'
  )
  assert.equal(
    resolveDevWorkbenchAreaKey('/__dev/flow-explorer'),
    'product-engineering'
  )
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/integration'), 'development-resources')
  assert.deepEqual(
    DEV_TESTING_NAV_ITEMS.map((item) => item.key),
    ['overview', 'consistency', 'business-chain-audit', 'coverage', 'full-acceptance', 'pressure', 'server', 'archive', 'rules', 'source-cases', 'acceptance-matrix', 'data-coverage', 'data-records', 'guide', 'quality-gates'],
    '测试工作区按原顺序提供独立路由和报告深链'
  )
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/business-chain-audit'), 'quality')
  assert.equal(resolveDevPageTitle('/__dev/business-chain-audit', 'ERP'), '链路实测报告 · ERP')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/testing'), 'quality')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/quality-gates'), 'quality')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/customer-config'), 'delivery')
  assert.equal(
    resolveDevWorkbenchAreaKey('/__dev/database-migration'),
    'delivery'
  )
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/version-center'), 'delivery')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/drill-recovery'), 'delivery')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/unknown'), '')
  assert.match(devPageNavSource, /DEV_WORKSPACE_DOMAINS\.map/u)
  assert.match(devPageNavSource, /className="erp-dev-workspace-nav__secondary" role="group"/u)
})

test('工作域与路由责任区分离，所有工具的一级页签、默认页和责任区一致', () => {
  assert.doesNotMatch(devPageNavSource, /\.reviews\b|reviewTabs|businessLanding|areaSelected|to=\{area\.route/u)
  assert.match(devPageNavSource, /domain\.tools\.map\(\(item\) =>[\s\S]*?<Link/u)
  const source = readFileSync(new URL('./devWorkspaceTools.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /reviewTabs|businessLanding/u)
  for (const { route, areaKey } of DEV_SECONDARY_NAV_ITEMS) {
    const owners = DEV_WORKSPACE_TOOLS.filter((tool) => [...tool.views, ...tool.subviews].some((view) => view.route === route))
    assert.ok(owners.length, route)
    for (const tool of owners) assert.equal(tool.areaKey, areaKey, route)
  }
  assert.deepEqual(DEV_WORKSPACE_TOOLS.flatMap((tool) => [...tool.views, ...tool.subviews])
    .filter((view) => view.standaloneDocument).map((view) => view.route), ['/__dev/version-center/guide'])
  for (const tool of DEV_WORKSPACE_TOOLS) {
    assert.equal(Object.hasOwn(tool, 'reviews'), false)
    assert.equal(tool.route + tool.search, tool.views[0].route + tool.views[0].search)
    assert.equal(resolveDevWorkspaceTool(tool.route, tool.search).primaryView, tool.views[0])
    assert.equal(new Set(tool.views.map((item) => item.label)).size, tool.views.length)
  }
})

test('旧入口只跳一次，保留链路、节点、范围和目标', () => {
  for (const [old, destination] of [
    ['/__dev/testing', '/__dev/testing?view=matrix'],
    ['/__dev/product-engineering', '/__dev/flow-explorer?workspace=handoffs'],
    ['/__dev/development-resources', '/__dev/integration?view=architecture&architectureTab=relationships'],
    ['/__dev/product-engineering?view=relationships&chain=purchase_to_inventory', '/__dev/flow-explorer?chain=purchase_to_inventory&workspace=handoffs'],
    ['/__dev/product-engineering?chain=purchase_to_inventory', '/__dev/flow-explorer?chain=purchase_to_inventory&workspace=handoffs'],
    ['/__dev/development-resources?view=relationships&example=tree&node=master', '/__dev/integration?view=architecture&example=tree&node=master&architectureTab=relationships'],
    ['/__dev/quality-gates?view=gaps&range=staged', '/__dev/quality?view=gaps&range=staged'],
    ['/__dev/quality-gates?view=checks', '/__dev/quality?view=checks'],
    ['/__dev/testing?view=server&section=targets&target=demo-133', '/__dev/delivery?view=environments&target=demo-133'],
  ]) {
    const url = new URL(old, 'http://localhost')
    const { pathname, search } = devWorkspaceRedirect(url.pathname, url.search)
    assert.equal(pathname + search, destination)
    assert.equal(devWorkspaceRedirect(pathname, search), null)
    assert.equal(resolveDevWorkspaceTool(url.pathname, url.search).view, resolveDevWorkspaceTool(pathname, search).view)
  }
  assert.equal(resolveDevWorkspaceTool('/__dev/testing').view.label, '六类验证矩阵')
  assert.equal(resolveDevWorkspaceTool('/__dev/testing', '?round=sample').view.label, '执行记录')
  const network = resolveDevWorkspaceTool('/__dev/infrastructure').tool
  assert.deepEqual(network.views.map(({ label }) => label), ['网络架构', '存储架构', '全景总览', '安全边界（推演）', '备份容灾（推演）'])
  assert.equal(resolveDevWorkspaceTool(network.route, '?view=network').view, network.views[0])
  assert.equal(resolveDevWorkspaceTool(network.route, '?view=recovery').view, network.views[4])
})

test('交付页与项目关系图各有一个挂载位置', () => {
  assert.doesNotMatch(devWorkbenchAreaPageSource, /DevToolTable|DevProjectRelationships|DevBusinessHandoffs/u)
  assert.match(devWorkbenchAreaPageSource, /<DeliveryWorkspace/u)
  assert.match(readFileSync(new URL('../components/DevIntegrationArchitecture.jsx', import.meta.url), 'utf8'), /<DevProjectRelationships active/u)
})

test('设计与组件只有三个一级页签，无效视图回到组件样例', () => {
  const { tool, view } = resolveDevWorkspaceTool('/__dev/ui-design', '?view=unknown')
  assert.deepEqual(tool.views.map(({ value }) => value), ['samples', 'specification', 'preview'])
  assert.equal(view.value, 'samples')
})

test('workbench tools expose their primary views and resolve each registered deep link to its tool', () => {
  assert.deepEqual(DEV_WORKSPACE_NAV_ITEMS.map(({ key }) => getDevWorkspaceAreaTools(key).map(({ label }) => label)), [
    ['需求变更', '建模工作台', '规则与事实', '岗位与任务'],
    ['接口与数据', '网络与存储', '设计与组件', '文档与规范', 'Agent 规范与约束'],
    ['改动核对', '执行与证据', '用例与覆盖', '质量门禁'],
    ['交付核对', '客户配置', '版本与发布', '安全与恢复'],
  ])
  assert.equal(DEV_WORKSPACE_TOOLS.length, 17)
  assert.equal(DEV_WORKSPACE_TOOLS.filter(({ views }) => views.length > 1).reduce((count, { views }) => count + views.length, 0), 63)
  assert.deepEqual(resolveDevWorkspaceTool('/__dev/business-rules').tool.views.map(({ label }) => label),
    ['状态流转', '审批流程', '决策规则', '业务事实', '财务口径', '公式体系'])
  assert.equal(resolveDevWorkspaceTool('/__dev/business-rules', '?view=formulas&formula=F08').view.label, '公式体系')
  assert.equal(resolveDevWorkspaceTool('/__dev/business-rules', '?view=decisions&decision=fact.purchase_receipt').view.label, '决策规则')
  for (const [search, label] of [['', 'L0 订单履约全景'], ['?scene=production_to_inventory', 'L1 业务链与推演 (11 链)'],
    ['?library=all', 'L2 节点契约字典 (285)'], ['?workspace=versions', '版本对比'], ['?workspace=guide', 'L0 订单履约全景']]) {
    assert.equal(resolveDevWorkspaceTool('/__dev/flow-explorer', search).view.label, label)
  }
  const finance = resolveDevWorkspaceTool('/__dev/business-rules', '?view=finance_rules&finance_topic=overview')
  assert.equal(finance.primaryView.label, '财务口径')
  assert.equal(finance.view.label, '财务关联概览')
  assert.equal(resolveDevWorkspaceTool('/__dev/flow-explorer', '?flow_stage=incoming_quality').view.label, 'L0 订单履约全景')
  assert.equal(resolveDevWorkspaceTool('/__dev/flow-explorer', '?workspace=directory').view.label, 'L2 节点契约字典 (285)')
  for (const search of ['?chain=all', '?scene=purchase_to_inventory', '?workspace=process', '?workspace=drawing']) {
    assert.equal(resolveDevWorkspaceTool('/__dev/flow-explorer', search).view.label, 'L1 业务链与推演 (11 链)')
  }
  const changeTool = resolveDevWorkspaceTool('/__dev/product-core').tool
  assert.deepEqual(changeTool.views.map(({ label }) => label), ['需求变更'])
  assert.equal(resolveDevWorkspaceTool('/__dev/product-core', '?view=changes').tool, changeTool)
  const registered = new Set(Object.keys(DEV_PAGE_TITLE_BY_ROUTE))
  for (const item of DEV_WORKSPACE_TOOLS) {
    for (const view of item.views) {
      assert(registered.has(view.route), view.route)
      assert.equal(resolveDevWorkspaceTool(view.route, view.search)?.view, view, view.label)
    }
    for (const view of item.subviews) {
      const resolved = resolveDevWorkspaceTool(view.route, view.search)
      assert.equal(resolved?.view, view, view.label)
      assert.equal(resolved?.primaryView.label, view.primaryLabel, view.label)
    }
  }
  for (const [path, query, hash, owner, view] of [
    ['/__dev/ui-design', '', '', '设计与组件', '组件样例'],
    ['/__dev/ui-design', '?control=attachment-upload', '', '设计与组件', '组件样例'],
    ['/__dev/ui-design', '?page=controls&control=navigation', '', '设计与组件', '组件样例'],
    ['/__dev/ui-design', '?view=specification&page=mobile-tasks', '', '设计与组件', '设计规范'],
    ['/__dev/ui-design', '?page=desktop', '', '设计与组件', '可交互设计'],
    ['/__dev/ui-design', '?page=mobile-tasks', '', '设计与组件', '可交互设计'],
    ['/__dev/ui-design', '?page=login', '', '设计与组件', '可交互设计'],
    ['/__dev/testing', '?view=coverage', '#coverage-browser', '用例与覆盖', '代码覆盖'],
    ['/__dev/testing', '?view=server&section=targets', '', '交付核对', '环境核验'],
    ['/__dev/testing', '?view=guide', '', '用例与覆盖', '测试指引'],
    ['/__dev/testing', '?view=archive&batch=sample', '', '执行与证据', '执行记录'],
    ['/__dev/business-chain-audit/', '?batch=sample', '', '执行与证据', '链路实测'],
    ['/__dev/business-rules', '?view=finance_records&finance_fact_id=9', '', '规则与事实', '财务记录'],
    ['/__dev/task-handling', '?view=flow', '', '岗位与任务', '任务流'],
    ['/__dev/task-handling', '?role=warehouse&view=rules', '', '岗位与任务', '通用办理规则'],
    ['/__dev/docs', '?path=docs/design/可视化表达规范.md', '#visual-interaction', '文档与规范', '项目文档'],
    ['/__dev/visualization', '?figure=erp-layers', '', '文档与规范', '可视化'],
  ]) {
    const selected = resolveDevWorkspaceTool(path, query, hash)
    assert.equal(selected.tool.label, owner)
    assert.equal(selected.view.label, view)
  }
  const rulePage = resolveDevWorkspaceTool('/__dev/task-handling', '?view=rules')
  const rules = rulePage.view
  assert.equal(rulePage.primaryView, rules)
  assert.equal(rules.panelId, 'dev-task-handling-panel-rules')
  assert.equal(devWorkspaceViewSearch(rules, '/__dev/task-handling', '?role=warehouse'), '?role=warehouse&view=rules')
  const permissionPath = '/__dev/permission-relationships'
  const duties = resolveDevWorkspaceTool(permissionPath, '?panel=responsibilities').view
  const menu = resolveDevWorkspaceTool(permissionPath, '?tab=menu').view
  const dutySearch = devWorkspaceViewSearch(duties, permissionPath, '?target=finance&module=sales&tab=details')
  assert.equal(dutySearch, '?target=finance&module=sales')
  assert.equal(devWorkspaceViewSearch(menu, permissionPath, dutySearch), '?target=finance&module=sales&tab=menu')
  assert.equal(resolveDevWorkspaceTool(permissionPath, '?target=finance&tab=details').view.label, '岗位职责')
  for (const tab of ['menu', 'mobile', 'access', 'graph']) {
    assert.equal(resolveDevWorkspaceTool(permissionPath, `?tab=${tab}`).view.label, '有效权限')
  }
  const accountView = '?mode=account&target=21&dutyRole=finance&tab=access'
  const accountDuties = devWorkspaceViewSearch(duties, permissionPath, accountView)
  assert.equal(new URLSearchParams(accountDuties).get('permissionTab'), 'access')
  assert.equal(devWorkspaceViewSearch(menu, permissionPath, accountDuties), accountView)
  assert.equal(resolveDevWorkspaceTool('/__dev/unregistered'), null)
  assert.equal(resolveDevWorkspaceTool('/__dev/business-rules', '?view=states', '#states')?.view.label, '状态流转')
  assert.equal(resolveDevWorkspaceTool('/__dev/product-engineering', '?view=relationships', '#project-graph')?.primaryView.label, '架构与数据')
  const business = resolveDevWorkspaceTool('/__dev/testing', '?view=coverage&coverage=business').view
  assert.equal(devWorkspaceViewSearch(business, '/__dev/testing', '?view=coverage&reportSource=snapshot&coverageDomain=fact-purchase'), '?view=coverage&coverage=business&reportSource=snapshot&coverageDomain=fact-purchase')
})

test('quality navigation keeps each main view distinct and resolves existing evidence bookmarks', () => {
  const qualityTools = DEV_WORKSPACE_TOOLS.filter((item) => item.areaKey === DEV_WORKBENCH_AREA_KEYS.quality)
  assert.deepEqual(qualityTools.map(({ views }) => views.map(({ label }) => label)), [
    ['本次验证', '规则一致性', '风险与缺口', '门禁证据'],
    ['链路实测', '完整回归', '性能与对账', '执行记录'],
    ['六类验证矩阵', '缺口与漂移', '业务用例', '业务覆盖', '代码覆盖', '验收要求', '测试指引'],
    ['门禁规则', '同源真源核对', 'CI 与原型门禁'],
  ])
  const links = [
    ['/__dev/quality', '?section=ci', '本次验证'],
    ['/__dev/quality', '?view=consistency', '规则一致性'],
    ['/__dev/testing', '?view=coverage&coverage=gates&reportSource=snapshot', '验收要求'],
    ['/__dev/testing', '?view=source-cases&section=steps', '链路用例'],
    ['/__dev/testing', '?view=acceptance-matrix&coverageChain=purchase_to_inventory', '验收矩阵'],
    ['/__dev/testing', '?view=closeout', '门禁证据'],
    ['/__dev/quality-gates', '', '门禁规则'],
    ['/__dev/quality-gates', '?view=server', '门禁规则'],
    ['/__dev/quality-gates', '?view=gaps&range=staged', '风险与缺口'],
    ['/__dev/quality-gates', '?view=governance&guide=flows', '门禁规则'],
  ]
  for (const [route, search, label] of links) {
    assert.equal(resolveDevWorkspaceTool(route, search)?.view.label, label, route + search)
  }
  assert.equal(resolveDevWorkspaceTool('/__dev/quality-gates', '?view=run').primaryView.label, '执行记录')
  assert.equal(resolveDevWorkspaceTool('/__dev/quality-gates', '?view=checks').tool.label, '改动核对')
  for (const [key, label] of [['matrix', '六类验证矩阵'], ['drift', '缺口与漂移']]) {
    const direct = resolveDevWorkspaceTool('/__dev/testing', `?review=${key}`)
    assert.equal(direct.tool.key, 'coverage')
    assert.equal(direct.view.label, label)
    assert.equal(direct.view.review, key)
    assert.equal(resolveDevWorkspaceTool('/__dev/testing', `?view=coverage&coverage=rules&review=${key}`).view, direct.view)
  }
  const mapping = resolveDevWorkspaceTool('/__dev/testing', '?review=mapping')
  assert.equal(mapping.primaryView.label, '业务用例')
  assert.equal(mapping.view.label, '规则与用例映射')
  assert.equal(mapping.view.review, 'mapping')
  for (const review of mapping.tool.views.filter((view) => view.review)) {
    const search = devWorkspaceViewSearch(review, review.route, '?view=coverage&coverage=rules&reportSource=snapshot&coverageDomain=warehouse')
    assert.equal(resolveDevWorkspaceTool(review.route, search).view, review)
  }
  const gates = qualityTools.find(({ key }) => key === 'quality-gates')
  assert.equal(gates.search, '?view=governance')
  assert.equal(gates.views[0].search, '?view=governance')
  assert.deepEqual(DEV_WORKSPACE_TOOLS.filter((t) => t.views.some((v) => v.review)).map((t) => [t.key, t.views.filter((v) => v.review).map((v) => v.label)]), [
    ['coverage', ['六类验证矩阵', '缺口与漂移']],
    ['quality-gates', ['同源真源核对', 'CI 与原型门禁']],
  ])
})

test('交付页签按任务归组，迁移、回执和发布记录各自保留定位', () => {
  const delivery = getDevWorkspaceAreaTools(DEV_WORKBENCH_AREA_KEYS.delivery)
  assert.deepEqual(delivery.map(({ views }) => views.map(({ label }) => label)), [
    ['交付概览', '环境核验', '开发库迁移（本机）'],
    ['配置差异与影响', '扩展与 SDK 边界'],
    ['候选资格', '版本与部署', '部署拓扑', '发布记录'],
    ['安全核验', '恢复演练', '备份记录'],
  ])
  for (const [url, owner, tab] of [
    ['/__dev/customer-config?review=extensions', '客户配置', '扩展与 SDK 边界'],
    ['/__dev/customer-config', '客户配置', '配置差异与影响'],
    ['/__dev/customer-config?view=import&action=release', '客户配置', '配置差异与影响'],
    ['/__dev/customer-config?view=preflight&section=fields', '客户配置', '配置差异与影响'],
    ['/__dev/database-migration?view=runtime', '交付核对', '开发库迁移（本机）'],
    ['/__dev/database-migration?view=history', '交付核对', '开发库迁移（本机）'],
    ['/__dev/testing?view=server&section=targets', '交付核对', '环境核验'],
    ['/__dev/testing?view=server&section=browser', '改动核对', '本次验证'],
    ['/__dev/version-center?view=topology', '版本与发布', '部署拓扑'],
    ['/__dev/version-center?view=history', '版本与发布', '发布记录'],
    ['/__dev/version-center?view=pipeline', '版本与发布', '版本与部署'],
    ['/__dev/testing?view=archive&section=receipts', '执行与证据', '执行记录'],
    ['/__dev/testing?view=data-records', '执行与证据', '执行记录'],
  ]) {
    const { pathname, search } = new URL(url, 'https://workbench.local')
    const { tool, primaryView } = resolveDevWorkspaceTool(pathname, search)
    assert.deepEqual([tool.label, primaryView.label], [owner, tab], url)
  }
})

test('工具入口唯一，归并后的页签和目标上下文可回查', () => {
  const entries = DEV_WORKSPACE_TOOLS.map(({ route, search }) => route + search)
  assert.equal(entries.length, new Set(entries).size)
  for (const path of ['/__dev/delivery', '/__dev/quality']) assert(entries.includes(path))
  const quality = getDevWorkspaceAreaTools('quality')
  const labels = quality.flatMap((item) =>
    [item, ...item.views, ...item.subviews].flatMap((entry) => [entry.label, entry.entryLabel, ...(entry.keywords || [])])
  )
  for (const label of ['改动缺口', '数据准备记录', '用例与覆盖', '质量门禁', '本机诊断']) {
    assert(labels.includes(label), label)
  }
  const delivery = resolveDevWorkspaceTool('/__dev/delivery')
  assert.equal(delivery.tool.key, 'delivery')
  assert.equal(delivery.tool.route, '/__dev/delivery')
  const [prepare, environment, migration] = delivery.tool.views
  const version = resolveDevWorkspaceTool('/__dev/version-center', '?view=history').view
  assert.equal(devWorkspaceViewSearch(migration, prepare.route, '?target=production-133'), '')
  assert.equal(resolveDevWorkspaceTool('/__dev/customer-config', '?view=import&action=release').tool.label, '客户配置')
  const scope = '?target=customer-test-133&customer=yoyoosun'
  assert.equal(devWorkspaceViewSearch(prepare, version.route, scope), scope)
  assert.equal(devWorkspaceViewSearch(prepare, prepare.route, `${scope}&view=environments`), scope)
  assert.equal(devWorkspaceViewSearch(version, prepare.route, scope), '?view=history&target=customer-test-133&customer=yoyoosun')
  assert.equal(devWorkspaceViewSearch(environment, prepare.route, scope), '?view=environments&target=customer-test-133&customer=yoyoosun')
  assert.equal(devWorkspaceViewSearch(prepare, version.route, '?target=finance&customer=unknown'), '')
  assert.equal(devWorkspaceViewSearch(prepare, version.route, '?target=demo-133&target=production-133'), '')
  for (const [url, search, label] of [
    ['/__dev/testing', '?view=archive', '执行记录'],
    ['/__dev/testing', '?view=data-records', '执行记录'],
    ['/__dev/quality-gates', '?view=gaps&range=staged', '风险与缺口'],
  ]) {
    const selected = resolveDevWorkspaceTool(url, search)
    assert.equal(selected.tool.key, label === '执行记录' ? 'execution' : 'quality')
    assert.equal(selected.primaryView.label, label)
  }
})

test('integration workbench views share the content selection and preserve link context', () => {
  const route = '/__dev/integration'
  const { tool, view: inventory } = resolveDevWorkspaceTool(route)
  const [, , architecture, access] = tool.views
  assert.deepEqual(tool.views.map(({ label }) => label), ['接口目录', '接口变更', '架构与数据', '接入核对'])
  for (const [search, view] of [
    ['?view=inventory&node=access', inventory],
    ['?view=architecture&architecture=lineage', architecture],
    ['?view=verification', access],
    ['?view=guide', access],
    ['?view=evidence&node=access', access],
    ['?node=access', access],
    ['?view=unknown&node=access', access],
    ['?view=evidence&view=guide', inventory],
  ]) {
    assert.equal(resolveDevWorkspaceTool(route, search).view, view, search)
    assert.equal(devWorkspaceViewSearch(view, route, search), search, `active link: ${search}`)
  }
  const changes = '?view=changes&domain=purchase&page=2&contractRange=staged&change=purchase.post_purchase_receipt'
  const review = resolveDevWorkspaceTool(route, changes)
  assert.equal(review.tool.key, 'integration')
  assert.equal(review.primaryView.label, '接口变更')
  assert.equal(devWorkspaceViewSearch(review.view, route, changes), changes)
  assert.equal(devWorkspaceViewSearch(review.view, '/__dev/quality', '?format=table'), '?view=changes')
  const evidence = '?view=evidence&node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt'
  const inventorySearch = devWorkspaceViewSearch(inventory, route, evidence)
  assert.equal(inventorySearch, '?node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt&view=inventory&access=evidence')
  assert.equal(resolveDevWorkspaceTool(route, inventorySearch).view, inventory)
  const architectureSearch = devWorkspaceViewSearch(architecture, route, inventorySearch)
  assert.equal(architectureSearch, '?node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt&view=architecture&access=evidence')
  assert.equal(devWorkspaceViewSearch(access, route, architectureSearch), '?node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt&view=verification')
  assert.equal(devWorkspaceViewSearch(access, route, '?q=sku'), '?q=sku&view=verification')
  const fromGuide = devWorkspaceViewSearch(inventory, route, '?view=guide&q=sku')
  assert.equal(fromGuide, '?q=sku&access=guide')
  assert.equal(devWorkspaceViewSearch(access, route, fromGuide), '?q=sku&view=guide')
  assert.equal(devWorkspaceViewSearch(access, route, '?q=sku&access=guide&access=evidence'), '?q=sku&view=verification')
  assert.equal(devWorkspaceViewSearch(access, route, '?view=architecture&access=guide&node=access'), '?node=access&view=guide')
})

test('dev pages share the backend-style workspace shell', () => {
  devPageSources.forEach((source) => {
    assert.match(source, /erp-dev-workspace-page/u)
    assert.match(source, /<DevPageNav/u)
  })
  const routes = readFileSync(new URL('../DevWorkbenchRoutes.jsx', import.meta.url), 'utf8')
  const documents = readFileSync(new URL('../components/DevWorkspaceDocuments.jsx', import.meta.url), 'utf8')
  const report = readFileSync(new URL('../pages/DevBusinessChainAuditPage.jsx', import.meta.url), 'utf8')
  const documentGroup = routes.match(/<Route element=\{<DevWorkspaceDocuments \/>\}>([\s\S]*?)<\/Route>/u)
  assert(documentGroup, '控制台项目文档由同一个父路由提供页面框架')
  const documentRoutes = [...documentGroup[1].matchAll(/path="([\w-]+)"/gu)].map(([, route]) => route)
  assert.deepEqual(documentRoutes.sort(), ['docs', 'visualization'])
  assert.match(documents, /erp-dev-workspace-page[\s\S]*?<DevPageNav[\s\S]*?<DevPageHeader[\s\S]*?<Outlet/u)
  assert.match(routes, /<Route element=\{<TestingEntry \/>\}>\s*<Route path="quality" element=\{null\} \/>\s*<Route path="testing" element=\{null\} \/>\s*<Route path="business-chain-audit" element=\{<DevBusinessChainAuditPage \/>\} \/>\s*<\/Route>/u)
  assert.doesNotMatch(report, /erp-dev-workspace-page|<DevPageNav/u, '链路报告复用测试执行布局，不能嵌套侧栏或控制台根节点')
})

test('delivery overview owns the local, demo, test, and isolated evidence comparison', () => {
  assert.doesNotMatch(devPageNavSource, /DevEnvironmentEvidencePanel/u)
  assert.doesNotMatch(devPageNavSource, /页面工具|开发工具仅供维护使用/u)
  assert.match(
    devWorkbenchAreaPageSource,
    /import DevEnvironmentEvidencePanel from '..\/components\/DevEnvironmentEvidencePanel\.jsx'/u
  )
  assert.match(devWorkbenchAreaPageSource, /facts \? <DevEnvironmentEvidencePanel \/> : <DevVerificationEvidence targetsOnly \/>/u)
  assert.match(devWorkbenchAreaPageSource, /版本与发布 → 部署拓扑/u)
  assert.match(devEnvironmentEvidencePanelSource, /环境与验收事实/u)
  assert.match(devEnvironmentEvidencePanelSource, /sharedSummaryResources/u)
  assert.match(devEnvironmentEvidencePanelSource, /readSharedSummary/u)
  assert.match(devEnvironmentEvidencePanelSource, /SUMMARY_TTL_MS = 120_000/u)
  assert.match(devEnvironmentEvidencePanelSource, /requestVersionRef/u)
  assert.doesNotMatch(
    devEnvironmentEvidencePanelSource,
    /Promise\.allSettled|new AbortController\(\)/u
  )
  assert.match(devEnvironmentEvidencePanelSource, /dataLoading/u)
  assert.match(devEnvironmentEvidencePanelSource, /deliveryLoading/u)
  assert.match(devEnvironmentEvidencePanelSource, /权威读回/u)
  assert.doesNotMatch(
    devEnvironmentEvidencePanelSource,
    /setInterval|setTimeout/u
  )
  assert.doesNotMatch(
    devEnvironmentEvidencePanelSource,
    /name=["'](?:host|port|target|path|command|dsn|password|token)["']/iu
  )
})

test('工具检索直接展示标题、用途与入口，不附带内部依据字段', () => {
  for (const tool of DEV_WORKSPACE_TOOLS) {
    const entries = searchDevWorkspaceTools((label) => label === tool.label)
    assert.ok(tool.description.trim())
    assert.deepEqual(entries.find((entry) => entry.key === tool.key), {
      key: tool.key,
      label: tool.label,
      detail: tool.description,
      to: tool.route + tool.search,
    })
  }
})

test('开发路由有唯一标识、页面标题和所属责任区', () => {
  assert.deepEqual(
    DEV_SECONDARY_NAV_ITEMS.map((item) => item.route),
    [
      '/__dev/product-core',
      '/__dev/flow-explorer',
      '/__dev/business-rules',
      '/__dev/task-handling',
      '/__dev/permission-relationships',
      '/__dev/ui-design',
      '/__dev/integration',
      '/__dev/infrastructure',
      '/__dev/docs',
      '/__dev/project-skills',
      '/__dev/visualization',
      '/__dev/testing',
      '/__dev/business-chain-audit',
      '/__dev/quality-gates',
      '/__dev/customer-config',
      '/__dev/database-migration',
      '/__dev/version-center',
      '/__dev/drill-recovery',
    ]
  )
  assert.equal(new Set(DEV_SECONDARY_NAV_ITEMS.map(({ key }) => key)).size, DEV_SECONDARY_NAV_ITEMS.length)
  for (const { route, label, areaKey } of DEV_SECONDARY_NAV_ITEMS) {
    assert.equal(DEV_PAGE_TITLE_BY_ROUTE[route], label)
    assert.equal(resolveDevWorkspaceTool(route).tool.areaKey, areaKey)
  }
  assert.deepEqual(getDevWorkspaceAreaTools('development-resources').map((item) => item.route), [
    '/__dev/integration', '/__dev/infrastructure', '/__dev/ui-design', '/__dev/docs', '/__dev/project-skills',
  ])
})

test('旧名称检索定位到现有工具和页签，主入口不重复', () => {
  for (const [term, path] of [
    ['需求记录', 'product-core'], ['异常处理', 'flow-explorer'], ['状态机', 'business-rules'],
    ['决策表', 'business-rules?view=decisions'], ['红冲', 'business-rules?view=facts'],
    ['VPN', 'infrastructure'], ['S3', 'infrastructure?view=storage'], ['隔离恢复', 'infrastructure?view=backup'],
    ['开发文档', 'docs'], ['BPMN', 'visualization'], ['UI 交互设计', 'ui-design'],
    ['测试执行', 'quality'], ['链路实测', 'business-chain-audit'],
  ]) {
    const hits = destinations(term)
    assert(hits.includes(`/__dev/${path}`), term)
    assert.equal(new Set(hits).size, hits.length, term)
  }
  assert.deepEqual(destinations('config/customers'), [])
})

test('每个专题与子视图都命中唯一登记路由，默认视图决定责任域', () => {
  const sources = new Map(DEV_VIEW_SOURCES.map((entry) => [entry.key, entry]))
  assert.equal(sources.size, DEV_VIEW_SOURCES.length)
  for (const tool of DEV_WORKSPACE_TOOLS) {
    assert.equal(tool.areaKey, resolveDevWorkbenchAreaKey(tool.views[0].route))
    for (const view of [...tool.views, ...tool.subviews]) {
      assert.equal(view.route, sources.get(view.sourceKey)?.route, view.sourceKey)
    }
  }
})
