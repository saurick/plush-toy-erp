import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  DEV_HUB_ALL_GROUP,
  DEV_HUB_ITEMS,
  DEV_HUB_MAX_PINNED_ITEMS,
  DEV_HUB_PINNED_STORAGE_KEY,
  DEV_HUB_ROUTE,
  buildDevHubPinnedItems,
  buildDevHubSummary,
  filterDevHubItems,
  getDevHubGroupOptions,
  isDevHubEnabled,
  normalizeDevHubPinnedRoutes,
  toggleDevHubPinnedRoute,
} from './devHub.mjs'
import {
  DEV_SECONDARY_NAV_ITEMS,
  DEV_TESTING_NAV_ITEMS,
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_WORKBENCH_AREA_KEYS,
  DEV_WORKSPACE_NAV_ITEMS,
  resolveDevPageTitle,
  resolveDevWorkbenchAreaKey,
} from './devRoutes.mjs'
import { DEV_WORKSPACE_TOOLS, devWorkspaceViewSearch, getDevWorkspaceAreaTools, resolveDevWorkspaceTool } from './devWorkspaceTools.mjs'
import { DEV_WORKBENCH_JOURNEYS } from './devWorkbenchJourneys.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { resolveDevFlowExplorerEntry } from '../pages/devFlowExplorerNavigation.mjs'

test('采购拒收任务的处置详情和报告定位同一正式动作', () => {
  const [{ steps }] = DEV_WORKBENCH_JOURNEYS.filter(({ key }) => key === 'purchase-rejection')
  const detail = resolveDevFlowExplorerEntry(new URLSearchParams(steps[1].detail.to.search), DEV_FLOW_STATE_CATALOG)
  assert.equal(detail.error, undefined)
  assert.equal(detail.verification.action.key, new URLSearchParams(steps.at(-1).to.search).get('step'))
})

const devToolTableSource = readFileSync(
  new URL('../components/DevToolTable.jsx', import.meta.url),
  'utf8'
)
const devPageSources = [
  'DevHubPage.jsx',
  'DevProductCorePage.jsx',
  'DevPermissionRelationshipsPage.jsx',
  'DevIntegrationPage.jsx',
  'DevFlowStateObservatoryPage.jsx',
  'DevFlowExplorerPage.jsx',
  'DevTaskHandlingPage.jsx',
  'DevTestingPage.jsx',
  'DevQualityGatesPage.jsx',
  'DevDataPreparationPage.jsx',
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
const devHubPageSource = readFileSync(
  new URL('../pages/DevHubPage.jsx', import.meta.url),
  'utf8'
)
const devWorkbenchAreaPageSource = readFileSync(
  new URL('../pages/DevWorkbenchAreaPage.jsx', import.meta.url),
  'utf8'
)
test('devHub: route and dev gate stay dev-only', () => {
  assert.equal(DEV_HUB_ROUTE, '/__dev')
  assert.equal(DEV_HUB_PINNED_STORAGE_KEY, 'plush_erp_dev_hub_pinned_routes')
  assert.equal(DEV_HUB_ALL_GROUP, 'all')
  assert.equal(DEV_HUB_MAX_PINNED_ITEMS, 5)
  assert.equal(isDevHubEnabled({ DEV: true }), true)
  assert.equal(isDevHubEnabled({ DEV: false }), false)
  assert.equal(isDevHubEnabled({}), false)
})

test('devHub: every dev route exposes a distinct browser title', () => {
  assert.equal(
    resolveDevPageTitle('/__dev/product-core', 'Plush Toy ERP'),
    '产品能力 · Plush Toy ERP'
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
    resolveDevPageTitle('/__dev/status-flows', 'Plush Toy ERP'),
    '业务链路 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/business-usability', 'Plush Toy ERP'),
    '页面说明检查 · Plush Toy ERP'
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
    '手动与应急发布指引 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/drill-recovery', 'Plush Toy ERP'),
    '安全与恢复 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/data-preparation', 'Plush Toy ERP'),
    '测试数据 · Plush Toy ERP'
  )
  assert.equal(
    resolveDevPageTitle('/__dev/database-migration', 'Plush Toy ERP'),
    '数据库迁移 · Plush Toy ERP'
  )
})

test('devHub: shared workspace navigation exposes overview and four responsibility areas and keeps all deep links', () => {
  assert.deepEqual(
    DEV_WORKSPACE_NAV_ITEMS.map((item) => item.route),
    [
      '/__dev',
      '/__dev/product-engineering',
      '/__dev/development-resources',
      '/__dev/quality',
      '/__dev/delivery',
    ]
  )
  assert.deepEqual(
    DEV_WORKSPACE_NAV_ITEMS.map((item) => item.label),
    ['工作总览', '业务梳理', '研发资源', '质量验证', '交付实施']
  )
  assert.deepEqual(
    DEV_SECONDARY_NAV_ITEMS.map((item) => [item.areaKey, item.label]),
    [
      ['product-engineering', '产品能力'],
      ['product-engineering', '业务链路'],
      ['product-engineering', '流程探索'],
      ['product-engineering', '业务规则'],
      ['product-engineering', '任务办理'],
      ['product-engineering', '权限关系'],
      ['product-engineering', '交互设计'],
      ['development-resources', '接口与数据'],
      ['quality', '页面说明检查'],
      ['development-resources', '项目文档'],
      ['development-resources', '项目 Skill'],
      ['development-resources', '可视化规范'],
      ['quality', '测试验证'],
      ['quality', '链路实测报告'],
      ['quality', '测试数据'],
      ['quality', '质量门禁'],
      ['delivery', '客户配置'],
      ['delivery', '数据库迁移'],
      ['delivery', '版本发布'],
      ['delivery', '安全与恢复'],
    ]
  )
  const hubTitleByKey = new Map(
    DEV_HUB_ITEMS.map((item) => [item.key, item.title.split(' / ')[0]])
  )
  DEV_SECONDARY_NAV_ITEMS.forEach((item) => {
    assert.equal(hubTitleByKey.get(item.key), item.label)
  })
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
  assert.deepEqual(
    DEV_SECONDARY_NAV_ITEMS.map((item) => item.route).toSorted(),
    DEV_HUB_ITEMS.map((item) => item.route).toSorted()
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
    resolveDevWorkbenchAreaKey('/__dev/status-flows'),
    'product-engineering'
  )
  assert.equal(
    resolveDevWorkbenchAreaKey('/__dev/business-usability'),
    'quality'
  )
  assert.equal(
    getDevWorkspaceAreaTools('quality').some(
      (item) => item.route === '/__dev/business-usability'
    ),
    false,
    '页面说明检查保留登记和深链，可从全部开发工具进入'
  )
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/integration'), 'development-resources')
  assert.deepEqual(
    DEV_TESTING_NAV_ITEMS.map((item) => item.key),
    ['overview', 'business-chain-audit', 'coverage', 'full-acceptance', 'pressure', 'server', 'archive', 'rules', 'source-cases', 'acceptance-matrix', 'data-preparation', 'guide', 'quality-gates'],
    '测试工作区按原顺序提供独立路由和报告深链'
  )
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/business-chain-audit'), 'quality')
  assert.equal(resolveDevPageTitle('/__dev/business-chain-audit', 'ERP'), '链路实测报告 · ERP')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/testing'), 'quality')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/quality-gates'), 'quality')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/data-preparation'), 'quality')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/customer-config'), 'delivery')
  assert.equal(
    resolveDevWorkbenchAreaKey('/__dev/database-migration'),
    'delivery'
  )
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/version-center'), 'delivery')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/drill-recovery'), 'delivery')
  assert.equal(resolveDevWorkbenchAreaKey('/__dev/unknown'), '')
  assert.match(
    devPageNavSource,
    /getDevWorkspaceAreaTools\(area.key\)/u
  )
  assert.doesNotMatch(
    devPageNavSource,
    /currentWorkspaceItem\s*\?\s*\[\]/u,
    'area landing pages must keep their secondary navigation visible'
  )
})

test('devHub: quality area uses the registered tool directory without a duplicate header shortcut', () => {
  assert.doesNotMatch(devWorkbenchAreaPageSource, /<Navigate/u)
  assert.doesNotMatch(devWorkbenchAreaPageSource, /开始验证|href=\{DEV_TESTING_ROUTE\}/u)
  assert.match(devWorkbenchAreaPageSource, /<DevToolTable/u)
  assert.equal(getDevWorkspaceAreaTools(DEV_WORKBENCH_AREA_KEYS.quality).length, 5)
})

test('devHub: area tools follow navigation order and development resources own project graphs', () => {
  assert.match(
    devWorkbenchAreaPageSource,
    /getDevWorkspaceAreaTools\(areaKey\)/u
  )
  assert.match(devWorkbenchAreaPageSource, /<DevToolTable/u)
  assert.match(devWorkbenchAreaPageSource, /<DeliveryWorkspace/u)
  assert.match(devWorkbenchAreaPageSource, /<DevProjectRelationships/u)
  assert.match(devToolTableSource, /DEV_PAGE_TITLE_BY_ROUTE\[item.route\]/u)
  assert.match(devToolTableSource, /用来做什么/u)
})

test('workbench tools expose their primary views and resolve each registered deep link to its tool', () => {
  assert.deepEqual(DEV_WORKSPACE_NAV_ITEMS.map(({ key }) => getDevWorkspaceAreaTools(key).map(({ label }) => label)), [
    ['工作总览'],
    ['能力与变更', '流程探索', '规则与事实', '岗位与任务'],
    ['接口与数据', '设计与组件', '文档与规范'],
    ['验证总览', '用例与覆盖', '执行与证据', '测试数据', 'CI 与门禁'],
    ['客户配置', '交付准备', '版本与环境', '安全与恢复'],
  ])
  assert.equal(DEV_WORKSPACE_TOOLS.length, 17)
  assert.equal(DEV_WORKSPACE_TOOLS.filter(({ views }) => views.length > 1).reduce((count, { views }) => count + views.length, 0), 47)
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
    ['/__dev/testing', '?view=coverage', '#coverage-browser', 'CI 与门禁', '浏览器作业'],
    ['/__dev/testing', '?view=server&section=targets', '', '版本与环境', '环境核验'],
    ['/__dev/testing', '?view=guide', '', '验证总览', '测试指引'],
    ['/__dev/testing', '?view=archive&batch=sample', '', '执行与证据', '执行记录'],
    ['/__dev/business-chain-audit/', '?batch=sample', '', '执行与证据', '链路实测'],
    ['/__dev/status-flows', '?view=tracking&task=1', '', '流程探索', '实例跟踪'],
    ['/__dev/task-handling', '?role=warehouse&view=rules', '', '岗位与任务', '通用办理规则'],
    ['/__dev/docs', '?path=docs/design/可视化表达规范.md', '#visual-interaction', '文档与规范', '项目文档'],
    ['/__dev/visualization', '?figure=erp-layers', '', '文档与规范', '图例与专题图'],
  ]) {
    const selected = resolveDevWorkspaceTool(path, query, hash)
    assert.equal(selected.tool.label, owner)
    assert.equal(selected.view.label, view)
  }
  const rules = resolveDevWorkspaceTool('/__dev/task-handling', '?view=rules').view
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
  assert.equal(resolveDevWorkspaceTool('/__dev/status-flows', '?view=states', '#states')?.view.label, '状态流转')
  assert.equal(resolveDevWorkspaceTool('/__dev/product-engineering', '?view=relationships', '#project-graph')?.view.label, '架构与数据')
  const business = resolveDevWorkspaceTool('/__dev/testing', '?view=coverage&coverage=business').view
  assert.equal(devWorkspaceViewSearch(business, '/__dev/testing', '?view=coverage&reportSource=snapshot&coverageDomain=fact-purchase'), '?view=coverage&coverage=business&reportSource=snapshot&coverageDomain=fact-purchase')
})

test('quality navigation keeps each main view distinct and resolves existing evidence bookmarks', () => {
  const qualityTools = getDevWorkspaceAreaTools(DEV_WORKBENCH_AREA_KEYS.quality)
  assert.deepEqual(qualityTools.map(({ views }) => views.map(({ label }) => label)), [
    ['质量概览'],
    ['业务用例', '业务覆盖', '代码覆盖', '验收要求'],
    ['链路实测', '完整回归', '性能与对账', '执行记录'],
    ['准备数据', '执行记录'],
    ['流水线', '门禁检查'],
  ])
  const links = [
    ['/__dev/quality', '?section=ci', '流水线'],
    ['/__dev/testing', '?view=coverage&coverage=gates&reportSource=snapshot', '验收要求'],
    ['/__dev/testing', '?view=source-cases&section=steps', '源码用例'],
    ['/__dev/testing', '?view=acceptance-matrix&coverageChain=purchase_to_inventory', '验收矩阵'],
    ['/__dev/testing', '?view=closeout', '门禁检查'],
    ['/__dev/quality-gates', '', '门禁检查'],
    ['/__dev/quality-gates', '?view=server', '门禁检查'],
    ['/__dev/quality-gates', '?view=gaps&range=staged', '门禁检查'],
    ['/__dev/quality-gates', '?view=governance&guide=review', '门禁规则'],
  ]
  for (const [route, search, label] of links) {
    assert.equal(resolveDevWorkspaceTool(route, search)?.view.label, label, route + search)
  }
  assert.equal(qualityTools.find(({ key }) => key === 'quality-gates').views.find(({ label }) => label === '门禁检查').search, '?view=run')
})

test('integration workbench views share the content selection and preserve link context', () => {
  const route = '/__dev/integration'
  const { tool, view: inventory } = resolveDevWorkspaceTool(route)
  const [, architecture, access] = tool.views
  assert.deepEqual(tool.views.map(({ label }) => label), ['接口目录', '架构与数据', '接入核对'])
  for (const [search, view] of [
    ['?view=inventory&node=access', inventory],
    ['?view=architecture&architecture=lineage', architecture],
    ['?view=guide', access],
    ['?view=evidence&node=access', access],
    ['?node=access', access],
    ['?view=unknown&node=access', access],
    ['?view=evidence&view=guide', inventory],
    ['?view=changes&domain=purchase&page=2', inventory],
  ]) {
    assert.equal(resolveDevWorkspaceTool(route, search).view, view, search)
    assert.equal(devWorkspaceViewSearch(view, route, search), search, `active link: ${search}`)
  }
  const evidence = '?view=evidence&node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt'
  const inventorySearch = devWorkspaceViewSearch(inventory, route, evidence)
  assert.equal(inventorySearch, '?node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt&view=inventory&access=evidence')
  assert.equal(resolveDevWorkspaceTool(route, inventorySearch).view, inventory)
  const architectureSearch = devWorkspaceViewSearch(architecture, route, inventorySearch)
  assert.equal(architectureSearch, '?node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt&view=architecture&access=evidence')
  assert.equal(devWorkspaceViewSearch(access, route, architectureSearch), '?node=access&domain=purchase&page=2&rpc=purchase.post_purchase_receipt&view=evidence')
  assert.equal(devWorkspaceViewSearch(access, route, '?q=sku'), '?q=sku&view=guide')
  assert.equal(devWorkspaceViewSearch(inventory, route, '?view=guide&q=sku'), '?q=sku')
})

test('devHub: tools share one area registry without duplicate overview stage inventories', () => {
  const toolAreaKeys = [
    DEV_WORKBENCH_AREA_KEYS.productEngineering,
    DEV_WORKBENCH_AREA_KEYS.developmentResources,
    DEV_WORKBENCH_AREA_KEYS.quality,
    DEV_WORKBENCH_AREA_KEYS.delivery,
  ]

  assert.equal(
    new Set(DEV_HUB_ITEMS.map((item) => item.key)).size,
    DEV_HUB_ITEMS.length,
    'tool keys must stay unique'
  )
  assert.equal(
    new Set(DEV_HUB_ITEMS.map((item) => item.route)).size,
    DEV_HUB_ITEMS.length,
    'tool routes must stay unique'
  )
  assert(
    DEV_HUB_ITEMS.every((item) => toolAreaKeys.includes(item.areaKey)),
    'every tool must belong to a registered non-overview area'
  )
  assert(
    toolAreaKeys.every((areaKey) =>
      DEV_HUB_ITEMS.some((item) => item.areaKey === areaKey)
    ),
    'every task stage must keep at least one tool'
  )
  assert.deepEqual(
    DEV_HUB_ITEMS.map((item) => [item.key, item.areaKey, item.route]).toSorted(
      (left, right) => left[0].localeCompare(right[0])
    ),
    DEV_SECONDARY_NAV_ITEMS.map((item) => [
      item.key,
      item.areaKey,
      item.route,
    ]).toSorted((left, right) => left[0].localeCompare(right[0])),
    'tool inventory and secondary navigation must use the same assignment'
  )
  assert.doesNotMatch(
    devHubPageSource,
    /itemKeys/u,
    'overview stages must not maintain a second tool-key list'
  )
  assert.match(devHubPageSource, /filterDevHubItems\(source/u)
  assert.doesNotMatch(
    devHubPageSource,
    /stageItems|erp-dev-overview-stage__details|这一阶段包含什么/u
  )
})

test('devHub: dev pages share the backend-style workspace shell', () => {
  devPageSources.forEach((source) => {
    assert.match(source, /erp-dev-workspace-page/u)
    assert.match(source, /<DevPageNav/u)
  })
  const routes = readFileSync(new URL('../DevWorkbenchRoutes.jsx', import.meta.url), 'utf8')
  const documents = readFileSync(new URL('../components/DevWorkspaceDocuments.jsx', import.meta.url), 'utf8')
  const report = readFileSync(new URL('../pages/DevBusinessChainAuditPage.jsx', import.meta.url), 'utf8')
  const documentGroup = routes.match(/<Route element=\{<DevWorkspaceDocuments \/>\}>([\s\S]*?)<\/Route>/u)
  assert(documentGroup, '文档工作台由同一个父路由提供页面框架')
  const documentRoutes = [...documentGroup[1].matchAll(/path="([\w-]+)"/gu)].map(([, route]) => route)
  assert.deepEqual(documentRoutes.sort(), ['business-usability', 'docs', 'project-skills', 'visualization'])
  assert.match(documents, /erp-dev-workspace-page[\s\S]*?<DevPageNav[\s\S]*?<DevPageHeader[\s\S]*?<Outlet/u)
  assert.match(routes, /<Route element=\{<DevTestingPage \/>\}>\s*<Route path="quality" \/>\s*<Route path="testing" \/>\s*<Route path="business-chain-audit" element=\{<DevBusinessChainAuditPage \/>\} \/>\s*<\/Route>/u)
  assert.doesNotMatch(report, /erp-dev-workspace-page|<DevPageNav/u, '链路报告复用测试执行布局，不能嵌套侧栏或工作台根节点')
})

test('devHub: delivery overview owns the local, demo, test, and isolated evidence comparison', () => {
  assert.doesNotMatch(devPageNavSource, /DevEnvironmentEvidencePanel/u)
  assert.doesNotMatch(devPageNavSource, /页面工具|开发工具仅供维护使用/u)
  assert.match(
    devWorkbenchAreaPageSource,
    /import DevEnvironmentEvidencePanel from '..\/components\/DevEnvironmentEvidencePanel\.jsx'/u
  )
  assert.match(
    devWorkbenchAreaPageSource,
    /const isDelivery = areaKey === DEV_WORKBENCH_AREA_KEYS\.delivery/u
  )
  assert.match(
    devWorkbenchAreaPageSource,
    /activeView === 'environments' \? \([\s\S]*?<DevEnvironmentEvidencePanel \/>/u
  )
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

test('devHub: tool tables explain purpose without reference disclosures', () => {
  for (const pageSource of [devHubPageSource, devWorkbenchAreaPageSource]) {
    assert.match(pageSource, /<DevToolTable/u)
    assert.doesNotMatch(
      pageSource,
      /<Text className="erp-dev-hub-card__(?:route|source)">/u
    )
  }
  assert.match(devToolTableSource, /item\.description/u)
  assert.doesNotMatch(devToolTableSource, /DevToolInfo|item\.source|item\.truthSource|item\.guardrails/u)
})

test('devHub: lists existing dev-only entry routes without backend assumptions', () => {
  assert.deepEqual(
    DEV_HUB_ITEMS.map((item) => item.route),
    [
      '/__dev/product-core',
      '/__dev/status-flows',
      '/__dev/flow-explorer',
      '/__dev/business-rules',
      '/__dev/task-handling',
      '/__dev/permission-relationships',
      '/__dev/ui-design',
      '/__dev/integration',
      '/__dev/business-usability',
      '/__dev/docs',
      '/__dev/project-skills',
      '/__dev/visualization',
      '/__dev/testing',
      '/__dev/business-chain-audit',
      '/__dev/data-preparation',
      '/__dev/quality-gates',
      '/__dev/customer-config',
      '/__dev/database-migration',
      '/__dev/version-center',
      '/__dev/drill-recovery',
    ]
  )
  assert(
    DEV_HUB_ITEMS.every((item) => item.route.startsWith('/__dev/')),
    'all child entries must remain under /__dev'
  )
  assert(
    DEV_HUB_ITEMS.every(
      (item) =>
        item.truthSource &&
        Array.isArray(item.guardrails) &&
        item.guardrails.length > 0
    ),
    'all dev hub entries must expose truth source and guardrail metadata'
  )

  const docsItem = DEV_HUB_ITEMS.find((item) => item.key === 'docs')
  assert.match(docsItem?.truthSource || '', /当前工作区 Markdown/)
  assert.doesNotMatch(docsItem?.description || '', /tracked Markdown/)

  const productCoreItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'product-core'
  )
  assert.equal(productCoreItem?.title, '产品能力 / Product Capabilities')
  assert.equal(productCoreItem?.source, 'docs/product/产品能力进度台账.md')
  assert.match(productCoreItem?.truthSource || '', /唯一产品能力进度台账/u)
  assert.match(
    productCoreItem?.guardrails?.join(' ') || '',
    /不等于发布或验收/u
  )

  const permissionRelationshipsItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'permission-relationships'
  )
  assert.equal(
    permissionRelationshipsItem?.title,
    '权限关系 / Effective Access'
  )
  assert.equal(
    permissionRelationshipsItem?.source,
    'docs/architecture/配置与权限策略.md'
  )
  assert.match(
    permissionRelationshipsItem?.guardrails?.join(' ') || '',
    /不在本页写权限/u
  )
  assert.match(
    permissionRelationshipsItem?.guardrails?.join(' ') || '',
    /不汇入任务、单据、流程或业务事实/u
  )
  assert.match(permissionRelationshipsItem?.truthSource || '', /正式菜单投影/u)
  assert.match(permissionRelationshipsItem?.description || '', /实际侧栏/u)

  const businessUsabilityItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'business-usability'
  )
  assert.equal(
    businessUsabilityItem?.source,
    'web/src/erp/config/businessUsabilityCatalog.mjs'
  )
  assert.match(businessUsabilityItem?.truthSource || '', /岗位帮助内容/u)
  assert.match(
    businessUsabilityItem?.guardrails?.join(' ') || '',
    /不复制权限与岗位责任/u
  )
  assert.match(
    businessUsabilityItem?.guardrails?.join(' ') || '',
    /不代表实际权限/u
  )

  const testingItem = DEV_HUB_ITEMS.find((item) => item.key === 'testing')
  assert.equal(
    testingItem?.status,
    '只读证据 / Read-only evidence'
  )
  assert.match(testingItem?.guardrails?.join(' ') || '', /Codex 负责选测/)
  assert.doesNotMatch(
    testingItem?.guardrails?.join(' ') || '',
    /No shell execution/
  )

  const qualityGatesItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'quality-gates'
  )
  assert.equal(qualityGatesItem?.title, '质量门禁 / Quality Gates')
  assert.match(
    qualityGatesItem?.truthSource || '',
    /正式 full \/ strict runner/
  )
  assert.match(qualityGatesItem?.guardrails?.join(' ') || '', /唯一结果真源/)
  assert.match(
    qualityGatesItem?.guardrails?.join(' ') || '',
    /No arbitrary input/
  )

  const customerConfigItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'customer-config'
  )
  assert.match(customerConfigItem?.title || '', /客户配置/)
  assert.match(
    `${customerConfigItem?.status || ''} ${customerConfigItem?.description || ''}`,
    /预检.*发布/u
  )
  assert.match(customerConfigItem?.truthSource || '', /已登记客户配置包/)
  assert.doesNotMatch(customerConfigItem?.title || '', /导入/)

  const dataPreparationItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'data-preparation'
  )
  assert.match(dataPreparationItem?.title || '', /测试数据/)
  assert.equal(
    dataPreparationItem?.source,
    'docs/engineering/研发效能工作台设计.md#测试数据中心-__devdata-preparation'
  )
  assert.match(dataPreparationItem?.truthSource || '', /Source \/ Fact API/)
  const dataPreparationGuardrails = dataPreparationItem?.guardrails?.join(' ') || ''
  assert.match(dataPreparationGuardrails, /本地开发与服务器 Demo 分别按登记目标执行.*共用手测数据配方/u)
  assert.match(dataPreparationGuardrails, /只补齐缺项.*保留已有记录/u)
  assert.match(dataPreparationGuardrails, /禁止任意目标或命令/u)

  const databaseMigrationItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'database-migration'
  )
  assert.match(databaseMigrationItem?.title || '', /数据库迁移/)
  assert.match(databaseMigrationItem?.truthSource || '', /migration \/ schema/)
  assert.match(
    databaseMigrationItem?.guardrails?.join(' ') || '',
    /No retry when unknown/
  )
  assert.match(databaseMigrationItem?.guardrails?.join(' ') || '', /无关工作区变化/)

  const drillRecoveryItem = DEV_HUB_ITEMS.find(
    (item) => item.key === 'drill-recovery'
  )
  assert.match(drillRecoveryItem?.title || '', /安全与恢复/)
  assert.match(drillRecoveryItem?.truthSource || '', /operation 回执/)
  assert.match(drillRecoveryItem?.guardrails?.join(' ') || '', /Risk-tiered/)
  assert.match(
    drillRecoveryItem?.guardrails?.join(' ') || '',
    /Fault injection disabled/
  )
  assert.match(drillRecoveryItem?.guardrails?.join(' ') || '', /未核验/)
})

test('devHub: summary records dev-only boundary', () => {
  const summary = buildDevHubSummary()

  assert.equal(summary.entryCount, DEV_SECONDARY_NAV_ITEMS.length)
  assert.equal(summary.groupCount, 8)
  assert(summary.guardrailCount >= 9)
  assert.equal(summary.devOnly, true)
  assert.match(summary.boundary, /no formal menu/)
  assert.match(summary.boundary, /not ERP RBAC/)
  assert.match(summary.boundary, /no formal menu, production build/)
  assert.match(summary.boundary, /arbitrary target/)
  assert.doesNotMatch(summary.boundary, /no backend business/)
})

test('devHub: filters by title, group, source and route', () => {
  assert.deepEqual(
    filterDevHubItems(DEV_HUB_ITEMS, '测试执行').map((item) => item.key),
    ['testing']
  )
  assert.deepEqual(
    filterDevHubItems(DEV_HUB_ITEMS, 'config/customers').map(
      (item) => item.key
    ),
    ['customer-config']
  )
  assert.deepEqual(
    filterDevHubItems(DEV_HUB_ITEMS, '历史证据绑定原源码').map((item) => item.key),
    ['testing']
  )
  assert.deepEqual(
    filterDevHubItems(DEV_HUB_ITEMS, '原始回执').map(
      (item) => item.key
    ),
    ['testing']
  )
  assert.equal(filterDevHubItems(DEV_HUB_ITEMS, 'missing').length, 0)
})

test('devHub: filters by governance group and keyword together', () => {
  assert.deepEqual(
    getDevHubGroupOptions(DEV_HUB_ITEMS).map((item) => item.value),
    [
      'all',
      '产品治理 / Product Governance',
      '业务链治理 / Business Chain Governance',
      '权限治理 / Access Governance',
      '产品设计 / Product Design',
      '验证治理 / QA',
      '文档治理 / Docs',
      '客户治理 / Customer Governance',
      '交付治理 / Delivery',
    ]
  )
  assert.deepEqual(
    filterDevHubItems(DEV_HUB_ITEMS, {
      group: '客户治理 / Customer Governance',
    }).map((item) => item.key),
    ['customer-config']
  )
  assert.deepEqual(
    filterDevHubItems(DEV_HUB_ITEMS, {
      group: '客户治理 / Customer Governance',
      keyword: '测试',
    }).map((item) => item.key),
    ['customer-config']
  )
  assert.equal(filterDevHubItems(DEV_HUB_ITEMS, { group: 'unknown' }).length, 0)
})

test('devHub: pinned routes keep valid unique dev entries up to the pin limit', () => {
  assert.deepEqual(
    normalizeDevHubPinnedRoutes([
      '/__dev/testing',
      '/__dev/product-core',
      '/__dev/docs',
      '/__dev/customer-config',
      '/__dev/ui-design',
      '/erp/dashboard',
      '/__dev/docs',
    ]),
    [
      '/__dev/testing',
      '/__dev/product-core',
      '/__dev/docs',
      '/__dev/customer-config',
      '/__dev/ui-design',
    ]
  )
  assert.deepEqual(normalizeDevHubPinnedRoutes('invalid'), [])
})

test('devHub: toggling pinned routes adds, removes and ignores invalid routes', () => {
  assert.deepEqual(toggleDevHubPinnedRoute('/__dev/testing', ['/__dev/docs']), [
    '/__dev/testing',
    '/__dev/docs',
  ])
  assert.deepEqual(
    toggleDevHubPinnedRoute('/__dev/testing', [
      '/__dev/testing',
      '/__dev/docs',
    ]),
    ['/__dev/docs']
  )
  assert.deepEqual(toggleDevHubPinnedRoute('/erp/dashboard', ['/__dev/docs']), [
    '/__dev/docs',
  ])
})

test('devHub: builds pinned items in stored route order', () => {
  assert.deepEqual(
    buildDevHubPinnedItems(DEV_HUB_ITEMS, [
      '/__dev/ui-design',
      '/__dev/docs',
    ]).map((item) => item.key),
    ['ui-design', 'docs']
  )
})

test('devHub: every tool has a unique owner and old name searches retain their destination', () => {
  assert.equal(new Set(DEV_SECONDARY_NAV_ITEMS.map((item) => item.route)).size, DEV_SECONDARY_NAV_ITEMS.length)
  for (const navigation of DEV_SECONDARY_NAV_ITEMS) {
    const item = DEV_HUB_ITEMS.find((entry) => entry.key === navigation.key)
    assert.equal(item.route, navigation.route)
    assert.equal(item.areaKey, navigation.areaKey)
    assert.equal(item.title.split(' / ')[0], navigation.label)
    assert.equal(DEV_PAGE_TITLE_BY_ROUTE[item.route], navigation.label)
    for (const keyword of item.searchKeywords || []) {
      assert(filterDevHubItems(DEV_HUB_ITEMS, keyword).some((entry) => entry.route === item.route))
    }
  }
  assert.deepEqual(getDevWorkspaceAreaTools('development-resources').map((item) => item.route), [
    '/__dev/integration', '/__dev/ui-design', '/__dev/docs',
  ])
})
