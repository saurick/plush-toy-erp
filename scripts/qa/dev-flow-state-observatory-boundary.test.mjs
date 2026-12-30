import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { buildBusinessFlowMermaid } from "../../web/src/common/components/diagram/mermaidGraph.mjs";
import { DEV_WORKSPACE_TOOLS } from "../../web/src/dev-workbench/config/devWorkspaceTools.mjs";

import {
  BUSINESS_CHAIN_GROUPS,
  DEV_FLOW_STATE_CATALOG,
  DEV_FLOW_STATE_ROUTE,
} from "../../web/src/dev-workbench/config/devFlowStateCatalog.mjs";
import {
  buildFactDefinitionSelectOptions,
  buildStateDefinitionSelectOptions,
} from "../../web/src/dev-workbench/pages/devFlowDefinitionSelectOptions.mjs";
import {
  DEV_FLOW_STATE_DEFAULT_VIEW,
  DEV_FLOW_STATE_QUERY_KEYS,
  canonicalizeDevFlowStateSearchParams,
} from "../../web/src/dev-workbench/pages/devFlowStateQuery.mjs";
import { validateFlowStateCatalog } from "../../web/src/dev-workbench/pages/devFlowStateCatalogValidation.mjs";
import { buildDevFlowStateRuleGraph } from "../../web/src/dev-workbench/pages/devFlowStateRulePresentation.mjs";

import { DEV_SECONDARY_NAV_ITEMS } from '../../web/src/dev-workbench/config/devRoutes.mjs'
import { resolveDevFlowViewContext } from '../../web/src/dev-workbench/pages/devFlowViewContext.mjs'
import { assertDevBridge, assertRoute, attr, calls, elements, hasWrite, imports, name, nodes, prop, syntax } from './lib/dev-source-ast.mjs'

const ROOT = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(ROOT, path), "utf8");

// Static guards cover the page and its owned views; browser scenarios verify their wiring.
function observatorySources() {
  const dir = "web/src/dev-workbench/components/flow-state";
  return [
    read("web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx"),
    read("web/src/dev-workbench/pages/devFlowViewContext.mjs"),
    ...readdirSync(resolve(ROOT, dir))
      .filter((name) => /\.(jsx|mjs)$/.test(name) && !name.endsWith(".test.mjs"))
      .sort()
      .map((name) => read(`${dir}/${name}`)),
  ]
}

const sources = observatorySources()
const readObservatorySource = () => sources.join('\n')
const root = syntax(sources[0])
const viewItems = nodes(syntax(read('web/src/dev-workbench/components/flow-state/FlowStateShared.jsx')), 'ArrayExpression')
  .find((array) => array.elements.some((item) => name(prop(item, 'value')) === 'facts')).elements
const hasLabel = (tree, label) => nodes(tree, 'ObjectExpression').some((item) => name(prop(item, 'label')) === label)

test("dev flow state observatory: boundary documentation derives coverage instead of freezing counts", () => {
  const doc = read("docs/architecture/业务链与运行轨迹边界.md");
  assert.match(doc, /覆盖从当前目录派生/u);
  assert.match(doc, /覆盖范围从当前目录派生/u);
  assert.doesNotMatch(
    doc,
    /\d+\s*个\s*(?:链路步骤|步骤|合法回归场景|业务状态对象|ProcessRuntime\s*variant|Fact\s*\/\s*Ledger\s*定义|定义)/u,
  );
});

test("dev flow state observatory: route and all catalogs stay DEV-only and read-only", () => {
  const catalog = DEV_FLOW_STATE_CATALOG;

  const workbenchRoutes = read("web/src/dev-workbench/DevWorkbenchRoutes.jsx");
  const router = read("web/src/erp/router.jsx");
  const formalMenus = [
    read("web/src/erp/config/menuPermissions.mjs"),
    read("web/src/erp/config/seedData.mjs"),
  ].join("\n");

  assert.equal(DEV_FLOW_STATE_ROUTE, "/__dev/business-rules");
  assert.equal(DEV_SECONDARY_NAV_ITEMS.find((item) => item.route === DEV_FLOW_STATE_ROUTE)?.label, '业务规则')
  const routes = syntax(workbenchRoutes)
  assert(imports(routes).includes('./pages/DevFlowStateObservatoryPage.jsx'))
  assertRoute(routes, 'business-rules', 'DevFlowStateObservatoryPage')
  assertDevBridge(syntax(router))
  assert.doesNotMatch(formalMenus, /\/__dev\/business-rules/u);

  assert.equal(catalog.readOnly, true);
  assert.equal(catalog.allowsActionExecution, false);
  assert.equal(catalog.allowsGenericStatusWrite, false);
  assert.deepEqual(catalog.writeApis, []);
  assert.equal(catalog.businessChainCoverage.complete, true);
  assert.equal(catalog.businessChainCoverage.overviewComplete, true);
  assert.equal(catalog.factLedgerCoverage.complete, true);
  assert.equal(catalog.factRuntimeQuery.availability, "unavailable");
  assert.equal(catalog.businessChainOverview.key, "all");
  assert.equal(catalog.businessChainOverview.readOnly, true);
  assert.equal(catalog.businessChainOverview.relations.length, catalog.businessChainCoverage.overviewRelationCount);
  assert.equal(catalog.businessChains.length, 11);
  assert.equal(
    catalog.businessChains.some((chain) => chain.key === "all"),
    false,
    "the read-only overview must not become a fake twelfth business chain",
  );
  assert(catalog.businessChains.every((chain) => chain.readOnly));
  assert(catalog.factDefinitions.every((fact) => fact.readOnly));
});

test("规则页实际校验同版目录，拒绝错误总图、缺失链路和可写投影", () => {
  const catalog = DEV_FLOW_STATE_CATALOG;
  const overview = catalog.businessChainOverview;
  assert.equal(validateFlowStateCatalog(catalog) === catalog, true);
  const verify = (patch) => validateFlowStateCatalog({ ...catalog, businessChainOverview: { ...overview, ...patch } });
  assert.throws(() => verify({ key: "unregistered" }), /业务总图标识与登记目录不一致/u);
  assert.throws(() => verify({ allowsActionExecution: true }), /目录包含可执行能力或伪造的运行凭证查询/u);
  assert.throws(() => verify({ lanes: overview.lanes.slice(1) }), /业务总图没有精确覆盖全部业务链/u);
});

test("dev flow state observatory: the complete role flow is primary and technical views remain secondary", () => {
  const page = readObservatorySource();

  const guide = read("web/src/dev-workbench/components/flow-state/TaskFulfillmentGuide.jsx");
  const chain = read("web/src/dev-workbench/components/flow-state/FulfillmentChainCanvas.jsx");
  const chainModel = read("web/src/dev-workbench/config/devFulfillmentChain.mjs");
  assert(calls(root, 'import.meta.glob').some((call) => name(call.arguments[0]) === '../config/devFlowStateCatalog.mjs'))
  assert(calls(root, 'validateFlowStateCatalog').some((call) => name(call.arguments[0]?.property) === 'DEV_FLOW_STATE_CATALOG'))
  assert(viewItems.every((item) => prop(item, 'label')?.value))
  assert.deepEqual(viewItems.map((item) => name(prop(item, 'value'))),
    ['processes', 'decisions', 'facts', 'states', 'formulas', 'finance_records', 'finance_rules'])
  assert(!nodes(root, 'BinaryExpression').some((item) => item.operator === '===' && name(item.right) === 'chain' && name(item.left) === 'view'))
  assert(calls(root, 'devFlowExplorerChainURL').some((call) => call.arguments.length === 2))
  const explorer = DEV_WORKSPACE_TOOLS.find(({ key }) => key === "flow-explorer");
  assert.deepEqual(explorer.views.map(({ value }) => value), ["atlas", "process", "nodes", "versions"]);
  assert.deepEqual(explorer.subviews.map(({ label }) => label), ["11 链跨链交接"]);
  assert(!explorer.subviews.some(({ label }) => label === "按单核对"));
  const records = DEV_WORKSPACE_TOOLS.find(({ key }) => key === "business-rules").subviews.find(({ label }) => label === "财务记录");
  assert.equal(records.primaryLabel, "财务口径");
  assert.equal(records.route + records.search, "/__dev/business-rules?view=finance_records");
  assert(elements(root, 'DevPageHeader').some((tag) => attr(tag, 'onWorkspaceViewChange')))
  assert.equal(DEV_FLOW_STATE_DEFAULT_VIEW, "states");
  assert.equal(DEV_FLOW_STATE_CATALOG.businessChainOverview.label, "订单全流程（销售到出货）");
  const guideTree = syntax(guide)
  assert(!elements(guideTree, 'FinanceRelationshipsView').length)
  assert(elements(root, 'FinanceRelationshipsView').length)
  assert(hasLabel(root, '财务关联概览'))
  assert(elements(guideTree, 'DevReferenceLink').some((link) =>
    name(attr(link, 'aria-label')) === '下钻 L1 所属业务链' &&
    name(attr(link, 'to')?.arguments?.[0]?.property) === 'business_chain'))
  assert(nodes(guideTree, 'MemberExpression').some((item) => name(item.property) === 'summary'))
  assert(!calls(guideTree, 'devFlowExplorerChainURL').length && !elements(guideTree, 'DevReadingLink').length)
  assert.doesNotMatch(guide, /按业务查阅|返回完整流程|topic-nodes/u);
  const hasAttribute = (key, value) => elements(guideTree).some((item) => name(attr(item, key)) === value)
  assert(!hasAttribute('aria-label', '履约流程视图'))
  assert(hasAttribute('aria-label', '流程详情'))
  assert(hasAttribute('label', '异常类型'))
  assert.doesNotMatch(guide, /完整交接与审批说明|按文字选择子步骤/u);
  assert(elements(guideTree, 'BusinessChainRoleFilter').some((item) => attr(item, 'catalog')))
  assert.match(chain, /fulfillmentStepMatchesRole/u);
  assert.match(guide, /fulfillmentTaskLinks/u);
  assert.match(guide, /公式依据/u);
  const canvas = syntax(chain)
  for (const key of ['data-stage-exception', 'data-fulfillment-stage']) {
    assert(elements(canvas).some((item) => name(attr(item, key)?.property) === 'stage'))
  }
  assert(elements(guideTree, 'FulfillmentChainCanvas').length)
  assert(calls(syntax(chainModel), 'buildFulfillmentOverview').some((call) => call.arguments.length === 1))
  assert.doesNotMatch(guide, /\bfunction\s+ExceptionGuide\s*\(|exception-position/u, "the separate exception main view is removed");
  assert.doesNotMatch(page, /(?:aria-label|title)="搜索定义"|概念与数据边界|data-memory-layer/u);
});

test("dev flow state observatory: business chains, facts, and states retain their registered groups", () => {
  const catalog = DEV_FLOW_STATE_CATALOG;
  const factOptions = buildFactDefinitionSelectOptions(catalog);
  const stateOptions = buildStateDefinitionSelectOptions(catalog);

  assert.deepEqual(
    BUSINESS_CHAIN_GROUPS.map((group) => ({
      key: group.key,
      label: group.label,
      chainKeys: group.options.map((option) => option.value),
    })),
    catalog.businessChainOverview.lanes.map(({ key, label, chainKeys }) => ({ key, label, chainKeys })),
  );
  assert.deepEqual(
    factOptions.map((group) => group.label),
    ["采购与质量 · 5", "生产与库存 · 6", "委外与返工 · 2", "出货与财务 · 6"],
  );
  assert.equal(factOptions.flatMap((group) => group.options).length, 19);
  assert.equal(
    stateOptions.flatMap((group) => group.options).length,
    catalog.flows.length,
  );
  for (const [file, build] of [['FactsView', 'buildFactDefinitionSelectOptions'],
    ['StateRulesView', 'buildStateDefinitionSelectOptions'], ['RuntimeView', 'buildProcessDefinitionSelectOptions']]) {
    const tree = syntax(read(`web/src/dev-workbench/components/flow-state/${file}.jsx`))
    const options = nodes(tree, 'VariableDeclarator').find((item) => calls(item.init, build).some((call) => call.arguments.length === 1))
    assert(options && elements(tree, 'DefinitionSelect').some((item) => name(attr(item, 'groups')) === options.id.name))
  }
  const selector = syntax(read('web/src/dev-workbench/components/flow-state/DefinitionSelect.jsx'))
  assert(elements(selector, 'ChoicePopover').some((tag) => name(attr(tag, 'kind')) === 'definition'))
  assert(elements(selector, 'FilterChipGroup').some((group) =>
    name(attr(group, 'key')?.property) === 'key' && name(attr(group, 'label')?.property) === 'label' &&
    calls(attr(group, 'options'), 'map').some((call) => name(call.callee.object?.property) === 'options' &&
      nodes(call, 'ObjectExpression').some((item) => name(prop(item, 'label')) === 'businessLabel' && prop(item, 'value')))))
  assert(calls(selector, 'filterDefinitionSelectOptions').some((call) => call.arguments.length === 3))
})

test("dev flow state observatory: English anchors stay paired with the concept layers", () => {
  const taskNav = syntax(read('web/src/dev-workbench/components/DevTaskNav.jsx'))
  for (const [value, label, english] of [['facts', '事实规则', 'Fact / Ledger'], ['states', '状态流转', 'State Machine']]) {
    const item = viewItems.find((entry) => name(prop(entry, 'value')) === value)
    assert.equal(name(prop(item, 'label')), label)
    assert.equal(name(prop(item, 'englishLabel')), english)
  }
  assert(elements(taskNav).some((tag) => name(attr(tag, 'lang')) === 'en' &&
    name(attr(tag, 'className')) === 'erp-dev-task-nav__english-label' &&
    nodes(tag, 'MemberExpression').some((item) => name(item.property) === 'englishLabel')))
})

test("dev flow state observatory: deep links clear stale selections, fail closed for invalid values, and keep chain return context", () => {
  const page = readObservatorySource();

  assert.deepEqual(Object.values(DEV_FLOW_STATE_QUERY_KEYS), [
    "view",
    "chain",
    "node",
    "flow",
    "state",
    "transition",
    "rule_action",
    "process",
    "process_node",
    "formula", "formula_domain", "formula_layer", "formula_q",
    "decision",
    "decision_domain",
    "decision_search",
    "fact",
    "finance_fact_id",
    "finance_rule",
    "finance_topic",
    "finance_step",
    "finance_stage",
    "finance_change",
    "finance_balance",
    "flow_role",
    "flow_object",
    "flow_permission",
    "flow_action",
    "flow_stage",
    "flow_handling",
    "flow_substep",
    "flow_exception",
    "flow_decision",
    "flow_exception_step",
    "flow_exception_origin",
  ]);
  const canonical = canonicalizeDevFlowStateSearchParams(
    new URLSearchParams(
      "view=states&chain=all&process=production_exception_approval%2Fexception_decision_approval",
    ),
  );
  assert.equal(canonical.changed, true);
  assert.equal(canonical.searchParams.toString(), "view=states&chain=all");
  assert(!nodes(root, 'ObjectExpression').some((item) => name(prop(item, 'search')) === 'q'))
  assert(calls(root, 'canonicalizeDevFlowStateSearchParams').length)
  const imported = nodes(root, 'ImportSpecifier')
  const selection = (key) => imported.find((item) => name(item.imported) === key)?.local.name
  const keys = selection('DEV_FLOW_STATE_SELECTION_QUERY_KEYS')
  assert(keys && selection('DEV_FLOW_STATE_VIEW_SELECTION_QUERY_KEYS'))
  assert(calls(root, 'map').some((call) => name(call.callee.object) === keys &&
    call.arguments[0]?.body?.elements?.[1]?.type === 'NullLiteral'))
  assert(elements(root, 'Alert').some((alert) => name(attr(alert, 'type')) === 'warning' &&
    name(attr(alert, 'message'))?.includes('无效或过期深链接') && calls(attr(alert, 'description'), 'map').length))
  assert.match(page, /未知 query 参数/u);
  assert.match(page, /query 参数重复/u);
  assert.match(page, /未知或过期业务链/u);
  assert.match(page, /未知 Fact Key/u);
  assert.match(page, /状态对象不属于所选业务链/u);
  assert.match(page, /流程定义不属于所选业务链/u);
  assert.match(page, /Fact 不属于所选业务链/u);
  assert.match(page, /无效或过期深链接，已按 fail closed 停止加载/u);
  assert.match(page, /业务总图不接受单链节点参数/u);
  assert.match(page, /视图不接受参数/u);
  const catalog = DEV_FLOW_STATE_CATALOG
  const chain = catalog.businessChains.find((entry) => entry.nodes.length)
  const context = (node) => resolveDevFlowViewContext({ catalog, searchParams: new URLSearchParams({ chain: chain.key, node }) })
  assert.deepEqual(context(chain.nodes[0].key), { chainKey: chain.key, nodeKey: chain.nodes[0].key })
  assert.equal(context('unknown-node'), null)
  assert(calls(root, 'buildDevBusinessChainProjection').some((call) => prop(call.arguments[0], 'nodeKey')?.operator === '||'))
  const scope = nodes(root, 'VariableDeclarator').find((item) => calls(item.init, 'resolveDevFlowViewContext').length)
  assert(scope && calls(root, 'projectChainRelations').some(({ arguments: [, chainArg, nodeArg] }) =>
    name(chainArg?.object) === scope.id.name && name(nodeArg?.object) === scope.id.name &&
    name(chainArg.property) === 'chainKey' && name(nodeArg.property) === 'nodeKey'))
  assert.match(page, /data-chain-projection-context/u);
  assert.match(page, /查看全部定义/u);
  const guide = read("web/src/dev-workbench/components/flow-state/TaskFulfillmentGuide.jsx");
  assert(nodes(syntax(guide), 'ConditionalExpression').some(({ test, consequent }) =>
    name(test.property) === 'invalid' && elements(consequent).some((tag) => name(attr(tag, 'role')) === 'alert' &&
      nodes(tag, 'JSXText').some((text) => text.value.includes('未登记组合不生成数据')))))
  assert.match(page, /返回状态流转/u)
  const change = elements(root, 'DevPageHeader').map((item) => attr(item, 'onWorkspaceViewChange')).find(Boolean)
  const back = nodes(change, 'IfStatement').find((item) =>
    nodes(item.test, 'BinaryExpression').some((expr) => name(expr.right) === 'finance_rules' && name(expr.left.callee?.property) === 'get'))
  assert(back && nodes(back.test, 'BinaryExpression').some((item) =>
    name(item.left.property) === 'pathname' && name(item.right) === 'DEV_BUSINESS_RULES_ROUTE'))
  const financeMode = nodes(root, 'VariableDeclarator').find(({ init }) =>
    init?.operator === '===' && name(init.right) === 'finance_records')
  const conditions = nodes(back.test, 'Identifier').map(name)
  assert(financeMode && conditions.includes(name(financeMode.id)) && conditions.includes(name(change.params[1])))
  const handler = name(nodes(back.consequent, 'CallExpression')[0]?.callee)
  const restore = nodes(root, 'VariableDeclarator').find((item) => name(item.id) === handler)?.init ??
    nodes(root, 'FunctionDeclaration').find((item) => name(item.id) === handler)
  assert(restore && nodes(restore, 'ObjectExpression').some((item) => {
    const frames = prop(item, 'flowReturnFrames')
    return prop(item, 'flowRestoreFrame')?.type === 'Identifier' && name(frames?.callee?.property) === 'slice' &&
      name(frames.arguments[0]) === 0 && frames.arguments[1]?.operator === '-' && name(frames.arguments[1].argument) === 1
  }))
})

test("履约和规则页面不再提供整页打印，画布保留 SVG 下载", () => {
  const page = readObservatorySource();
  assert.doesNotMatch(page, /window\.print\(|data-flow-print-current|data-business-chain-overview|data-selected-chain-node/u);
  assert.doesNotMatch(read("web/src/dev-workbench/styles/dev-flow-state-observatory.css"), /@media print/u);
  assert.match(read("web/src/dev-workbench/components/WorkbenchDiagramCanvas.jsx"), /downloadDiagramCanvas/u);
});

test("业务地图和规则页面不接受任务查询，也不发起任务读取", () => {
  const pageRoot = read("web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx");
  assert.doesNotMatch(pageRoot, /workflowReadApi|TaskFinder|taskId|taskScoped|按单核对/u);
  assert.doesNotMatch(readObservatorySource(), /按单核对|搜单号或任务|继续上次核对/u);
  for (const key of ["task_id", "task_filter", "task_stage"]) {
    assert(!Object.values(DEV_FLOW_STATE_QUERY_KEYS).includes(key));
  }
});

test("dev flow state observatory: Runtime completion never promotes Workflow or Fact completion", () => {
  const page = readObservatorySource();
  const runtime = read("web/src/dev-workbench/components/flow-state/RuntimeView.jsx");
  assert.match(runtime, /流程走完不代表业务事实已经生效，过账结果见所属领域的业务事实/u);
  assert.ok(DEV_FLOW_STATE_CATALOG.factDefinitions.every((fact) => fact.readOnly && fact.runtimeProofQuery === "unavailable"));
  assert.match(read("docs/architecture/业务链与运行轨迹边界.md"), /Workflow task done 不等于 Fact posted/u);
  assert.match(page, /data-selected-fact/u);
  assert(hasLabel(syntax(read('web/src/dev-workbench/components/flow-state/FactsView.jsx')), '结果凭证'))
  assert.doesNotMatch(
    page,
    /(?:get|list|search)(?:Fact|Ledger)(?:Proof|Voucher|Receipt)/u,
  );
});

test("dev flow state observatory: state rules explain exceptional paths without becoming a state writer", () => {
  const view = read("web/src/dev-workbench/components/flow-state/StateRulesView.jsx");
  const tree = syntax(view)
  assert(calls(tree, 'buildDevFlowStateRuleGraph').length)
  const diagramView = elements(tree, 'BusinessFlowDiagram').find((tag) => attr(tag, 'flow')?.operator === '||')
  assert(diagramView)
  const edge = attr(diagramView, 'onSelectEdge')
  assert.equal(edge.type, 'ConditionalExpression')
  assert.equal(name(edge.alternate), 'undefined')
  for (const [handler, tab] of [[attr(diagramView, 'onSelect'), 'states'], [edge.consequent, 'conditions']]) {
    const actions = nodes(handler.body, 'CallExpression')
    assert.equal(name(actions[0]?.arguments[0]), tab)
    assert.equal(name(actions[1]?.arguments[0]), name(handler.params[0]))
  }
  const selected = attr(diagramView, 'selectedEdgeKey')
  assert.equal(name(selected.property), 'key')
  assert(elements(tree, 'StateTransitionConditions').some((tag) => name(attr(tag, 'transition')) === name(selected.object)))
  assert(calls(tree, 'filter').some((call) => name(call.callee.object?.property) === 'transitions'))
  assert(elements(tree, 'FlowActionRules').length)
  assert(calls(tree, 'buildDevFlowStateRelatedViews').some((call) => call.arguments.length === 2))
  assert.doesNotMatch(view, /状态转换筛选|聚焦状态|定位状态|transitionFilter|data-all-transitions|生命周期转换/u);

  const flow = DEV_FLOW_STATE_CATALOG.flows.find(({ key }) => key === "fact.shipment_finance_release");
  assert(flow);
  const graph = buildDevFlowStateRuleGraph(flow);
  const diagram = buildBusinessFlowMermaid(graph);
  assert.deepEqual(graph.nodes.map(({ key }) => key), flow.states.map(({ key }) => key));
  assert.deepEqual(
    diagram.edges.map(({ key, from, to, description }) => ({ key, from, to, guard: description })),
    flow.transitions.map(({ key, from, to, guard }) => ({ key, from, to, guard })),
  );

  const approved = diagram.edges.find(({ key }) => key === "PENDING->APPROVED");
  const rejected = diagram.edges.find(({ key }) => key === "PENDING->REJECTED");
  assert.equal(approved?.branch, false);
  assert.equal(rejected?.branch, true);
  assert.equal(rejected?.connectionKind, "exception");
  assert(diagram.chart.includes(` ${approved.id}@-->`));
  assert(diagram.chart.includes(` ${rejected.id}@-->`));
  assert(diagram.chart.includes(`  class ${rejected.id} diagramWarningWire`));
});

test("dev flow state observatory: evidence is directly readable and no risky business write is imported", () => {
  const businessChains = read(
    "web/src/dev-workbench/config/devBusinessChainCatalog.mjs",
  );
  const facts = read("web/src/dev-workbench/config/devFactLedgerCatalog.mjs");

  const forbiddenMutationBinding =
    /\b(?:create|update|delete|complete|approve|reject|post|reverse|cancel)(?:WorkflowTask|Fact|Ledger|Payment|Inventory|Shipment|Process)\b/u;
  const directDatabase = /\b(?:INSERT\s+INTO|UPDATE\s+[a-z_][\w.]*\s+SET|DELETE\s+FROM)\b/iu
  for (const source of [...sources, businessChains, facts]) {
    const tree = syntax(source)
    for (const item of nodes(tree, 'ImportDeclaration')) {
      for (const spec of item.specifiers) {
        assert.doesNotMatch(name(spec.imported) || '', forbiddenMutationBinding)
        assert.doesNotMatch(name(spec.local), forbiddenMutationBinding)
      }
    }
    assert(!nodes(tree, 'Identifier').some((item) => forbiddenMutationBinding.test(item.name)))
    assert(!hasWrite(tree), 'observatory writes over HTTP')
    assert.doesNotMatch(source, directDatabase)
  }
})
