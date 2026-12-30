// 仅在 Node 侧加载。宿主负责完整查阅，业务动作与授权仍由所属领域裁定。
import * as routes from '../../web/src/dev-workbench/config/devRoutes.mjs'
import { isWorkbenchDocumentPath } from './workbench-documents.mjs'

const roles = {
  'boundary-contract': '架构与边界契约',
  'host-supplement': '控制台专题补充',
  'generated-reference': '代码同源参考',
  'customer-record': '客户与交付档案',
}

const host = (label, to, truthSummary, docBoundary) => ({ label, to, truthSummary, docBoundary })
export const documentHosts = {
  rules: host('规则与事实', routes.DEV_BUSINESS_RULES_ROUTE, '查状态枚举、转换、审批条件、公式和事实来源。', '说明适用条件、异常恢复和不能从任务推断的事实。'),
  model: host('建模工作台', routes.DEV_FLOW_EXPLORER_ROUTE, '查已登记业务链、节点契约、上下游和实现落点。', '解释建模语义、责任分工与连接限制，实际进度查运行记录。'),
  tasks: host('岗位与任务', routes.DEV_TASK_HANDLING_ROUTE, '查任务类型、责任岗位、办理动作与设备分工。', '说明交接与异常处理，权限和可办性按当前账号核实。'),
  access: host('有效权限', routes.DEV_PERMISSION_RELATIONSHIPS_ROUTE + '?tab=menu', '查岗位、菜单和有效权限关系。', '说明授权边界与例外，岗位模板不能替代服务端裁定。'),
  api: host('接口与数据', routes.DEV_INTEGRATION_ROUTE, '查 RPC 方法、字段、权限、项目关系与数据结构。', '保留接口约束、数据归属与版本说明，实际表结构按环境核实。'),
  design: host('交互设计', routes.DEV_UI_DESIGN_ROUTE, '查页面规范、组件样例与设计预览。', '保留设计依据、适用范围和跨端行为要求。'),
  diagrams: host('可视化', routes.DEV_VISUALIZATION_ROUTE, '查图形目录、用途、引用和图例。', '说明图形语义、原文定位与可读性要求。'),
  customer: host('客户配置', routes.DEV_CUSTOMER_CONFIG_ROUTE, '查配置差异、模块、岗位与扩展影响。', '记录配置依据和确认范围，生效版本须单独核实。'),
  delivery: host('交付核对', routes.DEV_DELIVERY_ROUTE, '查目标环境、部署版本、迁移和交付依据。', '保留操作步骤、适用条件和验收边界，签收另查正式回执。'),
  gates: host('质量门禁', routes.DEV_QUALITY_GATES_ROUTE, '查验证规则、触发条件和执行流程。', '说明测试方法、反例和证据范围，结果按同版批次核实。'),
  release: host('版本与发布', routes.DEV_VERSION_CENTER_ROUTE, '查候选版本、发布记录与部署范围。', '保留发布条件、版本决策和回滚要求。'),
  recovery: host('安全与恢复', routes.DEV_DRILL_RECOVERY_ROUTE, '查安全检查、备份与恢复演练依据。', '说明操作边界、风险和恢复要求，不披露凭据。'),
  agents: host('Agent 规范与约束', routes.DEV_PROJECT_SKILLS_ROUTE, '查项目规则、Skill 流程、分工与门禁入口。', '保留指令原文、授权条件与停止规则，登记不代表执行。'),
}

// 精确专题优先于目录职责。归属仅用于导航，不决定文档准入。
const owners = [
  [/^(?:AGENTS\.md|\.agents\/skills\/|docs\/engineering\/模块实施治理\.md)/, 'agents'],
  [/^docs\/design\/可视化表达规范\.md$/, 'diagrams'],
  [/^docs\/(?:design\/|engineering\/前端实现与交互约定)/, 'design'],
  [/^(?:docs\/engineering\/security\/|deployments\/[^/]+\/.*(?:backup|restore|incident|security))/, 'recovery'],
  [/^server\/deploy\/gitlab\//, 'release'],
  [/^(?:docs\/engineering\/testing\/|scripts\/qa\/)/, 'gates'],
  [/^(?:docs\/customers\/[^/]+\/.*(?:交付|验收|试用环境)|docs\/engineering\/部署约定|deployments\/|server\/deploy\/|scripts\/deploy\/|docs\/manuals\/(?!业务使用手册))/, 'delivery'],
  [/^(?:config\/|docs\/customers\/|web\/src\/dev-workbench\/pages\/customer-config\/)/, 'customer'],
  [/^docs\/(?:business\/roles\/角色权限矩阵|architecture\/配置与权限策略)/, 'access'],
  [/^docs\/(?:business\/roles\/|manuals\/业务使用手册)/, 'tasks'],
  [/^docs\/(?:business\/页面来源|architecture\/(?:业务节点|业务链))/, 'model'],
  [/^docs\/(?:business\/|architecture\/状态工作流)/, 'rules'],
  [/^web\/src\/dev-workbench\/pages\/delivery\//, 'delivery'],
  [/^(?:server\/|docs\/architecture\/|docs\/engineering\/(?:跨层公共|observability\/)|tools\/)/, 'api'],
  [/^(?:scripts\/docs\/|docs\/engineering\/文档阅读)/, 'diagrams'],
  [/^(?:scripts\/|web\/scripts\/)/, 'gates'],
  [/^web\//, 'design'],
]

export const probeLabels = {
  file: '文件', 'markdown.anchor': '章节锚点', 'go.symbol': 'Go 符号',
  'rpc.method': 'RPC 方法', 'ent.table': '数据表', permission: '权限码',
  'js.export': '模块导出', route: '前端路由', 'skill.step': 'Skill 步骤',
}

const biz = 'server/internal/biz/'
const service = 'server/internal/service/'
const workbench = 'web/src/dev-workbench/config/'
const anchor = name => ({ kind: 'markdown.anchor', name })
const route = name => ({ kind: 'route', name })
const symbol = (file, name, value) => ({ kind: 'go.symbol', file, name, value })
const js = (file, name) => ({ kind: 'js.export', file, name })
const permission = (name, value) => ({ kind: 'permission', file: biz + 'rbac.go', name, value })
const table = (model, value) => ({ kind: 'ent.table', file: 'server/internal/data/model/ent/' + model + '/' + model + '.go', name: 'Table', value })
const workflow = symbol(biz + 'workflow_metadata.go', 'WorkflowStatusActionPermission')
const moduleKey = symbol(service + 'jsonrpc_production_order.go', 'productionOrderModuleKey', 'production_orders')
const cost = table('productioncostreview', 'production_cost_reviews')

export const productionDocument = 'docs/architecture/生产订单源单边界评审.md'
export const productionAnchor = 'production-order-methods'
const productionMethods = [
  'create_production_order', 'save_production_order', 'release_production_order',
  'close_production_order', 'cancel_production_order', 'get_production_order',
  'list_production_orders', 'list_production_order_reference_options',
  'get_production_order_preparation', 'adjust_production_order_plan',
  'get_production_bom_impact', 'get_production_cost_basis',
  'list_production_cost_reviews', 'save_production_cost_review',
].map(name => ({ kind: 'rpc.method', file: moduleKey.file, handler: 'handleProductionOrder', domain: 'production_order', name }))

const skillSteps = {
  'chat-collaboration': ['chat-handoff', 'request'],
  'docs-governance': ['maintain', 'scope'],
  'domain-boundary-governance': ['domain', 'outcome'],
  'git-conflict-coordination': ['coordinate', 'authority'],
  'manual-acceptance-governance': ['plan', 'scope'],
  'operations-governance': ['diagnose', 'scope'],
  'page-design-governance': ['understand', 'task'],
  'print-template-source-governance': ['source', 'identity'],
  'seed-import-governance': ['module', 'scope'],
  'test-governance': ['select', 'scope'],
  'workbench-visualization': ['visual-review', 'locate'],
}

export const documentProbes = {
  'AGENTS.md': [anchor('项目-skills'), anchor('个人开发方式与工作区'), route(routes.DEV_PROJECT_SKILLS_ROUTE),
    js(workbench + 'devProjectSkillsRules.mjs', 'buildProjectRules')],
  ...Object.fromEntries(Object.entries(skillSteps).map(([skill, [topic, name]]) => [
    '.agents/skills/plush-' + skill + '/SKILL.md',
    [{ kind: 'skill.step', topic, name }, { kind: 'file', file: '.agents/skills/plush-' + skill + '/agents/openai.yaml' }],
  ])),
  'docs/architecture/README.md': [
    anchor('six-layers'),
    anchor('system-extension'),
    route(routes.DEV_INTEGRATION_ROUTE),
    js(workbench + 'devDocumentFigures.mjs', 'DOCUMENT_FIGURES'),
  ],
  'docs/当前真源与交接顺序.md': [
    anchor('workbench-maintenance-and-acceptance'),
    route(routes.DEV_FLOW_EXPLORER_ROUTE),
    route(routes.DEV_BUSINESS_RULES_ROUTE),
    route(routes.DEV_DELIVERY_ROUTE),
  ],
  'docs/architecture/架构决策.md': [anchor('layered-extension'), route(routes.DEV_INTEGRATION_ROUTE)],
  'docs/architecture/业务节点驱动规范.md': [anchor('node-input-execution-output'), anchor('node-connections'), anchor('modeling-responsibilities'), anchor('bpmn-scope'), js(workbench + 'devBusinessConnectionRules.mjs', 'readBusinessConnectionRules')],
  'docs/architecture/业务链与运行轨迹边界.md': [anchor('flow-rule-sync'), route(routes.DEV_FLOW_EXPLORER_ROUTE)],
  'docs/architecture/状态工作流事实边界.md': [workflow, symbol(biz + 'workflow_metadata.go', 'CanTransitionWorkflowTaskStatus')],
  'docs/architecture/配置与权限策略.md': [anchor('integration-config-boundary'), route(routes.DEV_PERMISSION_RELATIONSHIPS_ROUTE)],
  [productionDocument]: [anchor(productionAnchor), moduleKey, table('productionorder', 'production_orders'), symbol(biz + 'production_order.go', 'ProductionOrderUsecase.CreateDraft'),
    permission('PermissionPMCPlanRead', 'pmc.plan.read'), permission('PermissionProductionWIPRead', 'production.wip.read'),
    permission('PermissionFinanceReportRead', 'finance.report.read'), ...productionMethods],
  'docs/business/roles/角色权限矩阵.md': [anchor('权限与菜单真源'), workflow, permission('PermissionWorkflowTaskApprove', 'workflow.task.approve'),
    permission('PermissionFinancePaymentApprove', 'finance.payment.approve'), route(routes.DEV_TASK_HANDLING_ROUTE)],
  'docs/business/页面来源生成入口规则.md': [
    anchor('精确合同索引--canonical-contract-index'), js('web/src/common/consts/statuses.generated.mjs', 'WorkflowTaskStatus'), route(routes.DEV_BUSINESS_RULES_ROUTE),
    anchor('purchase-inbound-source'), moduleKey, cost, js('web/src/erp/config/businessPageLineage.mjs', 'getBusinessPageLineage')],
  'docs/business/finance/财务业务与核销.md': [cost, permission('PermissionFinanceCostConfirm', 'finance.cost.confirm'), route(routes.DEV_BUSINESS_RULES_ROUTE)],
  'docs/engineering/跨层公共契约与生成规范.md': [anchor('接口目录与字段提取'), js('scripts/gen-public-contracts.mjs', 'renderRPCDocumentation'), route(routes.DEV_INTEGRATION_ROUTE)],
  'docs/business/warehouse/仓库与品质业务.md': [anchor('receipt-decision'), anchor('purchase-receipt-node')],
  'docs/README.md': [anchor('capability-evidence'), anchor('product-direction')],
  'docs/customers/yoyoosun/README.md': [anchor('role-verification'), anchor('customer-decisions'), anchor('delivery-evidence')],
  'docs/engineering/部署约定.md': [anchor('github-单向镜像与-gpt-review'), anchor('分层门禁')],
  'docs/engineering/模块实施治理.md': [anchor('project-skills'), js(workbench + 'devWorkspaceTools.mjs', 'resolveDevWorkspaceTool'), route(routes.DEV_FLOW_EXPLORER_ROUTE)],
  'docs/design/可视化表达规范.md': [anchor('notation-policy'), anchor('workbench-visualization-entries'), anchor('rendering-sources'), js('web/vite.docs.mjs', 'createDevDocsMetadataPlugin')],
  'server/docs/api.md': [js('scripts/gen-public-contracts.mjs', 'syncRPCDocumentation')],
}

export const routesFile = workbench + 'devRoutes.mjs'
export const dispatcher = service + 'jsonrpc_dispatch.go'
const inputs = new Set([
  routesFile, dispatcher, workbench + 'devProjectSkills.mjs', 'web/src/common/components/markdown/anchors.mjs',
  'scripts/docs/document-contracts.mjs', 'scripts/docs/workbench-documents.mjs', 'docs/文档清单.md',
  'scripts/qa/lib/markdown-links.mjs', 'scripts/qa/lib/source-probes.mjs', 'scripts/qa/check-source-probes.mjs',
  ...Object.keys(documentProbes),
  ...Object.values(documentProbes).flat().map(p => p.file).filter(Boolean),
])

export function isSourceProbeInput(file) {
  return inputs.has(file) || /^docs\/business\/.+\.md$/u.test(file) || /^\.agents\/skills\/[^/]+\/SKILL\.md$/u.test(file)
}

export function documentContract(file) {
  if (!isWorkbenchDocumentPath(file)) throw new Error('文档不在可披露范围')
  const owner = owners.find(([pattern]) => pattern.test(file))?.[1] ?? 'model'
  let contractRole = 'host-supplement'
  if (file.startsWith('server/docs/database/') || file === 'docs/manuals/业务使用手册.md') contractRole = 'generated-reference'
  else if (/^(docs\/customers|deployments|config\/customers)\//.test(file)) contractRole = 'customer-record'
  else if (/^(AGENTS\.md|\.agents\/skills\/|docs\/architecture\/|docs\/engineering\/(?:跨层公共|文档阅读|模块实施|前端实现))/.test(file)) contractRole = 'boundary-contract'
  const probes = documentProbes[file] ?? []
  // 公开投影严格选字段，检查来源、诊断与运行回执只留在本机。
  return {
    contractRole, roleLabel: roles[contractRole], ssotHost: documentHosts[owner],
    probeCount: probes.length, probeGroup: [...new Set(probes.map(p => probeLabels[p.kind]))],
  }
}
