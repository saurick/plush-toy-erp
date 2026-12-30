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

const ROOT = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(ROOT, path), "utf8");

// Static guards cover the page and its owned views; browser scenarios verify their wiring.
function readObservatorySource() {
  const dir = "web/src/dev-workbench/components/flow-state";
  return [
    read("web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx"),
    read("web/src/dev-workbench/pages/devFlowViewContext.mjs"),
    ...readdirSync(resolve(ROOT, dir))
      .filter((name) => /\.(jsx|mjs)$/.test(name) && !name.endsWith(".test.mjs"))
      .sort()
      .map((name) => read(`${dir}/${name}`)),
  ].join("\n");
}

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
  const devRoutes = read("web/src/dev-workbench/config/devRoutes.mjs");
  const workbenchRoutes = read("web/src/dev-workbench/DevWorkbenchRoutes.jsx");
  const router = read("web/src/erp/router.jsx");
  const formalMenus = [
    read("web/src/erp/config/menuPermissions.mjs"),
    read("web/src/erp/config/seedData.mjs"),
  ].join("\n");

  assert.equal(DEV_FLOW_STATE_ROUTE, "/__dev/business-rules");
  assert.match(devRoutes, /\/__dev\/business-rules/u);
  assert.match(
    workbenchRoutes,
    /import\(['"]\.\/pages\/DevFlowStateObservatoryPage\.jsx['"]\)/u,
  );
  assert.match(
    workbenchRoutes,
    /path="business-rules"[\s\S]{0,120}?<DevFlowStateObservatoryPage/u,
  );
  assert.match(
    router,
    /import\.meta\.env\.DEV[\s\S]{0,220}?DevWorkbenchBridge/u,
  );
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
  const shared = read("web/src/dev-workbench/components/flow-state/FlowStateShared.jsx");
  const guide = read("web/src/dev-workbench/components/flow-state/TaskFulfillmentGuide.jsx");
  const chain = read("web/src/dev-workbench/components/flow-state/FulfillmentChainCanvas.jsx");
  const chainModel = read("web/src/dev-workbench/config/devFulfillmentChain.mjs");
  assert.match(page, /import\.meta\.glob\(['"]\.\.\/config\/devFlowStateCatalog\.mjs['"]\)/u);
  assert.match(page, /validateFlowStateCatalog\(moduleValue\.DEV_FLOW_STATE_CATALOG\)/u);
  assert.deepEqual(
    [...shared.matchAll(/value:\s*'([^']+)'[\s\S]{0,100}?label:/gu)].map((match) => match[1]),
    ["processes", "decisions", "facts", "states", "formulas", "finance_records", "finance_rules"],
  );
  assert.doesNotMatch(read('web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx'), /view === 'chain'/u);
  assert.match(read('web/src/dev-workbench/config/devRoutes.mjs'), /route: DEV_BUSINESS_RULES_ROUTE,\s+label: '业务规则'/u);
  assert.match(shared, /label: '状态流转'/u);
  assert.match(page, /devFlowExplorerChainURL\(chain, node\)/u);
  const explorer = DEV_WORKSPACE_TOOLS.find(({ key }) => key === "flow-explorer");
  assert.deepEqual(explorer.views.map(({ value }) => value), ["atlas", "process", "nodes", "versions"]);
  assert.deepEqual(explorer.subviews.map(({ label }) => label), ["11 链跨链交接"]);
  assert(!explorer.subviews.some(({ label }) => label === "按单核对"));
  const records = DEV_WORKSPACE_TOOLS.find(({ key }) => key === "business-rules").subviews.find(({ label }) => label === "财务记录");
  assert.equal(records.primaryLabel, "财务口径");
  assert.equal(records.route + records.search, "/__dev/business-rules?view=finance_records");
  assert.match(page, /<DevPageHeader\s+[\s\S]+?onWorkspaceViewChange=/u);
  assert.equal(DEV_FLOW_STATE_DEFAULT_VIEW, "states");
  assert.equal(DEV_FLOW_STATE_CATALOG.businessChainOverview.label, "订单全流程（销售到出货）");
  assert.doesNotMatch(guide, /<FinanceRelationshipsView/u);
  assert.match(page, /<FinanceRelationshipsView/u);
  assert.match(page, /label: '财务关联概览'/u);
  assert.match(guide, /<DevReferenceLink\s+to=\{sceneURL\(current\.business_chain\)\}[^>]*aria-label="下钻 L1 所属业务链"/u);
  assert.match(guide, /relatedChain\.summary/u);
  assert.doesNotMatch(guide, /devFlowExplorerChainURL|<DevReadingLink/u);
  assert.doesNotMatch(guide, /按业务查阅|返回完整流程|topic-nodes/u);
  assert.doesNotMatch(guide, /aria-label="履约流程视图"/u);
  assert.match(guide, /aria-label="流程详情"/u);
  assert.match(guide, /label="异常类型"/u);
  assert.doesNotMatch(guide, /完整交接与审批说明|按文字选择子步骤/u);
  assert.match(guide, /<BusinessChainRoleFilter\s+catalog=\{businessCatalog\}/u);
  assert.match(chain, /fulfillmentStepMatchesRole/u);
  assert.match(guide, /fulfillmentTaskLinks/u);
  assert.match(guide, /公式依据/u);
  assert.match(chain, /data-stage-exception=\{step.stage\}/u);
  assert.match(guide, /<FulfillmentChainCanvas/u, "the main chain remains present while an exception is open");
  assert.match(chainModel, /buildFulfillmentOverview\(flow\)/u, "the total flow groups the canonical source stages");
  assert.match(chain, /data-fulfillment-stage=\{step.stage\}/u, "each overview entry retains its canonical identity");
  assert.doesNotMatch(guide, /\bfunction\s+ExceptionGuide\s*\(|exception-position/u, "the separate exception main view is removed");
  assert.doesNotMatch(page, /(?:aria-label|title)="搜索定义"|概念与数据边界|data-memory-layer/u);
});

test("dev flow state observatory: business chains, facts, and states retain their registered groups", () => {
  const catalog = DEV_FLOW_STATE_CATALOG;
  const page = readObservatorySource();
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
  assert.match(page, /buildFactDefinitionSelectOptions\(scopedCatalog\)/u);
  assert.match(page, /buildStateDefinitionSelectOptions\(scopedCatalog\)/u);
  assert.match(page, /buildProcessDefinitionSelectOptions\(scopedCatalog\)/u);
  const selector = read("web/src/dev-workbench/components/flow-state/DefinitionSelect.jsx");
  assert.match(selector, /<ChoicePopover\s+kind="definition"/u);
  assert.match(selector, /<FilterChipGroup\s+key=\{group\.key\}\s+label=\{group\.label\}/u);
  assert.match(selector, /options=\{group\.options\.map\(\(\{ value, businessLabel \}\) => \(\{ value, label: businessLabel \}\)\)\}/u);
  assert.match(page, /groups=\{definitionOptions\}/u);
  assert.match(page, /filterDefinitionSelectOptions\(groups, keyword, scopeKey\)/u);
});

test("dev flow state observatory: English anchors stay paired with the concept layers", () => {
  const page = readObservatorySource();
  const taskNav = read("web/src/dev-workbench/components/DevTaskNav.jsx");

  for (const [label, englishLabel] of [
    ["事实规则", "Fact / Ledger"],
    ["状态流转", "State Machine"],
  ]) {
    assert(
      page.includes(`label: '${label}',\n    englishLabel: '${englishLabel}',`),
      `missing English anchor for ${label}`,
    );
  }
  assert.match(taskNav, /item\.englishLabel/u);
  assert.match(taskNav, /erp-dev-task-nav__english-label/u);
  assert.match(taskNav, /lang="en"/u);
});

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
  assert.doesNotMatch(page, /search: 'q'/u);
  assert.match(page, /canonicalizeDevFlowStateSearchParams/u);
  assert.match(page, /function invalidQueryMessages/u);
  assert.match(page, /VIEW_SELECTION_QUERY_KEYS/u);
  assert.match(page, /SELECTION_QUERY_KEYS/u);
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
  assert.match(page, /SELECTION_QUERY_KEYS\.map\(\(key\) => \[key, null\]\)/u);
  assert.match(page, /buildDevBusinessChainProjection/u);
  assert.match(page, /nodeKey: chainNode\?\.key \|\| ''/u);
  assert.match(
    page,
    /const readingContext = useMemo/u,
  );
  assert.match(page, /projectChainRelations\(catalog, readingContext\.chainKey, readingContext\.nodeKey/u);
  assert.match(page, /data-chain-projection-context/u);
  assert.match(page, /查看全部定义/u);
  const guide = read("web/src/dev-workbench/components/flow-state/TaskFulfillmentGuide.jsx");
  assert.match(guide, /selection\?\.invalid \? \(\s*<div role="alert">[\s\S]*?未登记组合不生成数据/u);
  assert.match(page, /返回状态流转/u);
  assert.match(page, /onWorkspaceViewChange=[\s\S]*financialRecords && active && previous\?\.pathname === DEV_BUSINESS_RULES_ROUTE &&\s*new URLSearchParams\(previous\.search\)\.get\(QUERY_KEYS\.view\) === 'finance_rules'\) backToReading\(\)/u);
  assert.match(page, /flowReturnFrames: returnFrames\.slice\(0, -1\)/u);
  assert.match(page, /flowRestoreFrame: previous/u);
});

test("履约和规则页面不再提供整页打印，画布保留 SVG 下载", () => {
  const page = readObservatorySource();
  assert.doesNotMatch(page, /window\.print\(|data-flow-print-current|data-business-chain-overview|data-selected-chain-node/u);
  assert.doesNotMatch(read("web/src/dev-workbench/styles/dev-flow-state-observatory.css"), /@media print/u);
  assert.match(read("web/src/dev-workbench/components/WorkbenchDiagramCanvas.jsx"), /downloadDiagramCanvas/u);
});

test("业务地图和规则页面不接受任务查询，也不发起任务读取", () => {
  const root = read("web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx");
  assert.doesNotMatch(root, /workflowReadApi|TaskFinder|taskId|taskScoped|按单核对/u);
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
  assert.match(page, /label: '结果凭证'/u);
  assert.doesNotMatch(
    page,
    /(?:get|list|search)(?:Fact|Ledger)(?:Proof|Voucher|Receipt)/u,
  );
});

test("dev flow state observatory: state rules explain exceptional paths without becoming a state writer", () => {
  const view = read("web/src/dev-workbench/components/flow-state/StateRulesView.jsx");
  assert.match(view, /buildDevFlowStateRuleGraph\(flow\)/u);
  assert.match(view, /<BusinessFlowDiagram[^>]*\bflow=\{recordRelationship \|\| graph\}/u);
  const diagramProps = view.match(/<BusinessFlowDiagram\b([\s\S]*?)\/>/u)?.[1];
  assert.match(diagramProps, /onSelect=\{\(key\) => \{\s*setTab\('states'\)\s*selectState\(key\)\s*\}\}/u);
  assert.match(diagramProps, /selectedEdgeKey=\{transition\?\.key\}/u);
  assert.match(diagramProps, /onSelectEdge=\{hasTransitions \? \(key\) => \{\s*setTab\('conditions'\)\s*selectTransition\(key\)\s*\} : undefined\}/u);
  assert.match(view, /<StateTransitionConditions[^>]*\btransition=\{transition\}/u);
  assert.match(view, /flow\.transitions\.filter/u);
  assert.match(view, /<FlowActionRules\b/u);
  assert.match(view, /buildDevFlowStateRelatedViews\(catalog, flow\)/u);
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
  const page = readObservatorySource();
  const businessChains = read(
    "web/src/dev-workbench/config/devBusinessChainCatalog.mjs",
  );
  const facts = read("web/src/dev-workbench/config/devFactLedgerCatalog.mjs");

  const forbiddenMutationBinding =
    /\b(?:create|update|delete|complete|approve|reject|post|reverse|cancel)(?:WorkflowTask|Fact|Ledger|Payment|Inventory|Shipment|Process)\b/u;
  const directWriteRequest = /method\s*:\s*['"](?:POST|PUT|PATCH|DELETE)['"]/iu;
  const directDatabase =
    /\b(?:INSERT\s+INTO|UPDATE\s+[a-z_][\w.]*\s+SET|DELETE\s+FROM)\b/iu;
  for (const [name, source] of [
    ["page", page],
    ["business chain catalog", businessChains],
    ["fact catalog", facts],
  ]) {
    for (const importMatch of source.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*['"][^'"]+['"]/gu,
    )) {
      assert.doesNotMatch(
        importMatch[1],
        forbiddenMutationBinding,
        `${name} imports a risky write binding`,
      );
    }
    assert.doesNotMatch(source, directWriteRequest, `${name} writes over HTTP`);
    assert.doesNotMatch(source, directDatabase, `${name} contains direct SQL`);
  }
});
