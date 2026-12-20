import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { buildBusinessFlowMermaid } from "../../web/src/common/components/diagram/mermaidGraph.mjs";
import { DEV_WORKSPACE_TOOLS } from "../../web/src/dev-workbench/config/devWorkspaceTools.mjs";

import {
  DEV_FLOW_STATE_CATALOG,
  DEV_FLOW_STATE_ROUTE,
} from "../../web/src/dev-workbench/config/devFlowStateCatalog.mjs";
import {
  buildBusinessChainSelectOptions,
  buildFactDefinitionSelectOptions,
  buildStateDefinitionSelectOptions,
} from "../../web/src/dev-workbench/pages/devFlowDefinitionSelectOptions.mjs";
import {
  DEV_FLOW_STATE_DEFAULT_VIEW,
  DEV_FLOW_STATE_QUERY_KEYS,
  canonicalizeDevFlowStateSearchParams,
} from "../../web/src/dev-workbench/pages/devFlowStateQuery.mjs";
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

function readFunctionSource(file, name) {
  const source = read(file);
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `missing function ${name} in ${file}`);
  const rest = source.slice(start);
  const end = rest.search(/\n(?:export|function|const) /u);
  return end < 0 ? rest : rest.slice(0, end);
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

  assert.equal(DEV_FLOW_STATE_ROUTE, "/__dev/status-flows");
  assert.match(devRoutes, /\/__dev\/status-flows/u);
  assert.match(
    workbenchRoutes,
    /import\(['"]\.\/pages\/DevFlowStateObservatoryPage\.jsx['"]\)/u,
  );
  assert.match(
    workbenchRoutes,
    /path="status-flows"[\s\S]{0,120}?<DevFlowStateObservatoryPage/u,
  );
  assert.match(
    router,
    /import\.meta\.env\.DEV[\s\S]{0,220}?DevWorkbenchBridge/u,
  );
  assert.doesNotMatch(formalMenus, /\/__dev\/status-flows/u);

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

test("dev flow state observatory: the complete role flow is primary and technical views remain secondary", () => {
  const page = readObservatorySource();
  const shared = read("web/src/dev-workbench/components/flow-state/FlowStateShared.jsx");
  const guide = read("web/src/dev-workbench/components/flow-state/TaskFulfillmentGuide.jsx");
  const chain = read("web/src/dev-workbench/components/flow-state/FulfillmentChainCanvas.jsx");
  const chainModel = read("web/src/dev-workbench/config/devFulfillmentChain.mjs");
  assert.match(page, /import\.meta\.glob\(['"]\.\.\/config\/devFlowStateCatalog\.mjs['"]\)/u);
  assert.match(page, /moduleValue\?\.DEV_FLOW_STATE_CATALOG/u);
  assert.deepEqual(
    [...shared.matchAll(/value:\s*'([^']+)'[\s\S]{0,100}?label:/gu)].map((match) => match[1]),
    ["chain", "tracking", "workflow", "runtime", "processes", "facts", "states", "finance_records", "finance_rules"],
  );
  assert.doesNotMatch(read('web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx'), /value: 'rules', label:/u);
  assert.match(read('web/src/dev-workbench/config/devRoutes.mjs'), /route: DEV_BUSINESS_RULES_ROUTE,\s+label: '业务规则'/u);
  assert.match(shared, /label: '状态流转'/u);
  assert.match(page, /!needsERP && taskId \? \(\s*<DevTaskNav[^>]*items=\{TRACKING_VIEWS\}/u);
  assert.match(page, /const TRACKING_VIEWS = \['runtime', 'tracking', 'workflow'\]/u);
  assert.match(page, /<WorkflowTaskEventEntries items=\{model.items\}/u);
  assert.match(page, /resolveDevFlowViewRoute/u);
  const explorer = DEV_WORKSPACE_TOOLS.find(({ key }) => key === "flow-explorer");
  assert.deepEqual(explorer.views.map(({ route, search }) => route + search), [
    "/__dev/flow-explorer",
  ]);
  const lookup = explorer.subviews.find(({ label }) => label === "按单核对");
  assert.equal(lookup.route + lookup.search, "/__dev/status-flows?view=tracking");
  const records = DEV_WORKSPACE_TOOLS.find(({ key }) => key === "business-rules").subviews.find(({ label }) => label === "财务记录");
  assert.equal(records.primaryLabel, "财务口径");
  assert.equal(records.route + records.search, "/__dev/business-rules?view=finance_records");
  assert.match(page, /<DevPageHeader\s+[\s\S]+?onWorkspaceViewChange=/u);
  assert.equal(DEV_FLOW_STATE_DEFAULT_VIEW, "chain");
  assert.equal(DEV_FLOW_STATE_CATALOG.businessChainOverview.label, "订单全流程（销售到出货）");
  assert.match(guide, /<FinanceRelationshipsView/u);
  assert.match(guide, /label: '财务关联概览'/u);
  assert.match(guide, /aria-label="流程视图"/u);
  assert.match(guide, /devFlowExplorerChainURL\(relatedChainKey\)/u);
  assert.doesNotMatch(guide, /按业务查阅|返回完整流程|topic-nodes/u);
  assert.doesNotMatch(guide, /aria-label="履约流程视图"/u);
  assert.match(guide, /aria-label="流程详情"/u);
  assert.match(guide, /label="异常类型"/u);
  assert.doesNotMatch(guide, /完整交接与审批说明|按文字选择子步骤/u);
  assert.match(guide, /<BusinessChainRoleFilter\s+catalog=\{businessCatalog\}/u);
  assert.match(guide, /fulfillmentStepMatchesRole/u);
  assert.match(guide, /fulfillmentTaskLinks/u);
  assert.match(guide, /订单全流程/u);
  assert.match(chain, /data-stage-exception=\{step.stage\}/u);
  assert.match(guide, /<FulfillmentChainCanvas/u, "the main chain remains present while an exception is open");
  assert.match(chainModel, /buildFulfillmentOverview\(flow\)/u, "the total flow groups the canonical source stages");
  assert.match(chain, /data-fulfillment-stage=\{step.stage\}/u, "each overview entry retains its canonical identity");
  assert.doesNotMatch(guide, /\bfunction\s+ExceptionGuide\s*\(|exception-position/u, "the separate exception main view is removed");
  for (const copy of [
    "Workflow 管“人”", "ProcessRuntime 管“路”", "Fact / Ledger 管“账”",
    "状态机管“规则”", "业务链负责串起来", "基础资料提供标准",
    "来源单据记录承诺", "但不代表库存、出货或财务结果已经发生",
    "受控业务动作负责真正执行", "计算结果由正式来源和事实派生",
    "权限、客户配置与审计贯穿全部视图", "不单独构成业务链",
  ]) assert(page.includes(copy), `missing domain boundary: ${copy}`);
  assert.match(page, /buildBusinessChainSelectOptions\(catalog\)/u);
  assert.match(page, /data-selected-chain-node/u);
  assert.match(page, /data-business-chain-overview/u);
  assert.match(page, /<h3>查询边界与开发者信息<\/h3>/u);
});

test("dev flow state observatory: business chains, facts, and states retain their registered groups", () => {
  const catalog = DEV_FLOW_STATE_CATALOG;
  const page = readObservatorySource();
  const chainOptions = buildBusinessChainSelectOptions(catalog);
  const factOptions = buildFactDefinitionSelectOptions(catalog);
  const stateOptions = buildStateDefinitionSelectOptions(catalog);

  assert.equal(chainOptions[0].value, catalog.businessChainOverview.key);
  assert.deepEqual(
    chainOptions.slice(1).map((group) => ({
      key: group.key,
      label: group.businessGroupLabel,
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
  assert.match(page, /optionRender=\{renderDefinitionSelectOption\}/u);
  assert.match(page, /groups=\{definitionOptions\}/u);
  assert.match(page, /filterDefinitionSelectOptions\(groups, keyword, scopeKey\)/u);
});

test("dev flow state observatory: English anchors stay paired with the concept layers", () => {
  const page = readObservatorySource();
  const taskNav = read("web/src/dev-workbench/components/DevTaskNav.jsx");

  for (const [label, englishLabel] of [
    ["业务结构", "Business Chain"],
    ["协同记录", "Workflow / Task"],
    ["流程轨迹", "ProcessRuntime"],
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

test("dev flow state observatory: pasted business text search is local, grouped, and IME-safe", () => {
  const page = readObservatorySource();
  const helper = read(
    "web/src/dev-workbench/pages/devFlowDefinitionSearch.mjs",
  );
  const rootPage = read(
    "web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx",
  );
  const search = readFunctionSource(
    "web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx",
    "DefinitionSearch",
  );
  assert.match(rootPage, /useState\(false\)/u);
  assert.match(
    rootPage,
    /<Button\s+aria-label="搜索定义"[\s\S]{0,220}?onClick=\{\(\) => setDefinitionSearchOpen\(true\)\}\s*>\s*\{compactMapTools \? null : '搜索定义'\}/u,
  );
  assert.match(rootPage, /icon=\{compactMapTools \? <FileSearchOutlined \/> : undefined\}/u);
  assert.match(rootPage, /<Drawer\s+title="搜索定义"[^>]*open=\{definitionSearchOpen\}/u);

  for (const group of [
    "label: '业务链'",
    "label: 'Workflow'",
    "label: 'ProcessRuntime'",
    "label: '状态与流转规则'",
    "label: 'Fact / Ledger'",
  ]) {
    assert(helper.includes(group), `missing grouped result: ${group}`);
  }
  assert.match(
    search,
    /<strong>\{item\.label\}<\/strong>[\s\S]{0,220}?<code>\{item\.key\}<\/code>/u,
  );
  assert.match(search, /跨视图查定义/u);



  assert.match(search, /placeholder="搜业务定义"/u);
  assert.match(
    search,
    /这个框查目录定义，不查具体任务、运行实例或真实业务记录/u,
  );
  assert.match(search, /点击示例会直接带入并搜索/u);
  assert.match(search, /去查真实任务/u);
  assert.match(search, /const keyword = searchKeyword/u);
  assert.match(
    search,
    /clearSearch\(\)[\s\S]{0,100}?onOpenTaskLookup\(keyword\)/u,
  );
  assert.match(search, /没有匹配定义/u);
  assert.match(search, /onSearch=\{\(value\) => setSearchKeyword\(value\)\}/u);
  assert.doesNotMatch(search, /onCompositionStart|onCompositionEnd|onChange=/u);
  assert.match(search, /erp-dev-flow-search-results/u);
  assert.doesNotMatch(search, /setSearchParams|QUERY_KEYS\.search/u);
  assert.match(helper, /normalizedValue\.includes\(normalizedTerm\)/u);
  assert.match(
    helper,
    /allowEmbedded[\s\S]{0,120}?normalizedTerm\.includes\(normalizedValue\)/u,
  );
  assert.match(helper, /processDefinitionKeys/u);
  assert.match(helper, /flow\.states/u);
  assert.match(helper, /definition\.sourceDocument/u);
  assert.match(page, /onOpenTaskLookup=\{\(keyword\) => \{\s*setDefinitionSearchOpen\(false\)[\s\S]{0,180}clearTask\(cleanText\(keyword\)\)[\s\S]{0,100}setTaskDraft\(cleanText\(keyword\)\)\s*openView\('tracking'\)/u);
  assert.match(
    page,
    /const openGlobalDefinitionView = \(nextView, patch = \{\}\) =>[\s\S]{0,180}?\[QUERY_KEYS\.chain\]: null,[\s\S]{0,80}?\[QUERY_KEYS\.node\]: null/u,
  );
  assert.match(page, /openGlobalDefinitionView\('processes'/u);
  assert.match(page, /openGlobalDefinitionView\('facts'/u);
  assert.match(page, /openGlobalDefinitionView\('states'/u);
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
    "fact",
    "finance_fact_id",
    "finance_rule",
    "finance_topic",
    "finance_step",
    "finance_stage",
    "finance_change",
    "task_id",
    "task_filter",
    "task_stage",
    "flow_role",
    "flow_object",
    "flow_permission",
    "flow_action",
    "flow_stage",
    "flow_substep",
    "flow_tab",
    "flow_port_node",
    "flow_exception",
    "flow_decision",
    "flow_exception_step",
    "flow_exception_origin",
  ]);
  const canonical = canonicalizeDevFlowStateSearchParams(
    new URLSearchParams(
      "view=chain&chain=all&process=production_exception_approval%2Fexception_decision_approval",
    ),
  );
  assert.equal(canonical.changed, true);
  assert.equal(canonical.searchParams.toString(), "view=chain&chain=all");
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
  assert.match(page, /task_id 必须是大于 0 的整数/u);
  assert.match(page, /无效或过期深链接，已按 fail closed 停止加载/u);
  assert.match(page, /业务总图不接受单链节点参数/u);
  assert.match(page, /视图不接受参数/u);
  assert.match(page, /SELECTION_QUERY_KEYS\.map\(\(key\) => \[key, null\]\)/u);
  assert.match(page, /chainReturnRef\.current/u);
  assert.match(page, /buildDevBusinessChainProjection/u);
  assert.match(page, /nodeKey: chainNode\?\.key \|\| ''/u);
  assert.match(
    page,
    /const readingContext = useMemo/u,
  );
  assert.match(page, /projectChainRelations\(catalog, readingContext\.chainKey, readingContext\.nodeKey/u);
  assert.match(page, /data-chain-projection-context/u);
  assert.match(page, /查看全部定义/u);
  assert.match(page, /未登记组合不生成数据/u);
  assert.match(page, /恢复到业务总图/u);
  assert.match(page, /chain: catalog\.businessChainOverview\.key/u);
  assert.match(page, /onWorkspaceViewChange=[\s\S]*financialRecords && active && previous\?\.pathname === DEV_BUSINESS_RULES_ROUTE &&\s*new URLSearchParams\(previous\.search\)\.get\(QUERY_KEYS\.view\) === 'finance_rules'\) backToReading\(\)/u);
  assert.match(page, /flowReturnFrames: returnFrames\.slice\(0, -1\)/u);
  assert.match(page, /flowRestoreFrame: previous/u);
  assert.match(page, /erp-dev-flow-context-path/u);
  assert.match(page, /data-selected-chain-node/u);
  assert.match(page, /data-business-chain-overview/u);
});

test("dev flow state observatory: customer review print is generated from the shared catalog and contains no second flow catalog", () => {
  const page = readObservatorySource();
  const model = read(
    "web/src/dev-workbench/config/devBusinessChainCustomerReview.mjs",
  );
  const printView = read(
    "web/src/dev-workbench/pages/DevBusinessChainCustomerReviewPrint.jsx",
  );
  const styles = read(
    "web/src/dev-workbench/styles/dev-flow-state-observatory.css",
  );
  assert.match(page, /buildDevBusinessChainCustomerReview/u);
  assert.match(page, /DevBusinessChainCustomerReviewPrint/u);
  assert.match(page, /客户校对稿/u);
  assert.match(page, /window\.print\(\)/u);
  assert.match(page, /data-flow-state-view=\{view\}/u);
  assert.match(model, /catalog\.businessChains/u);
  assert.match(model, /catalog\.businessChainOverview/u);
  assert.match(model, /buildDevBusinessChainProjection/u);
  assert.match(model, /WorkflowTaskDiscoveryCatalog as taskCatalog/u);
  assert.match(model, /exceptionGuides: taskCatalog\.exception_guides/u);
  assert.doesNotMatch(model, /EXCEPTION_PATTERN|EXCEPTION_GROUPS/u);
  assert.doesNotMatch(model, /const BUSINESS_CHAIN_DEFINITIONS/u);
  assert.match(printView, /data-customer-review-print-root/u);
  for (const copy of ["订单主流程", "按约定办理", "关键条件", "关键异常分支"]) {
    assert(printView.includes(copy), `missing core flow copy: ${copy}`);
  }
  for (const copy of ["按问题查阅", "图册阅读顺序", "适用范围", "完成边界", "正常办理与岗位交接"]) {
    assert(!printView.includes(copy), `redundant export copy: ${copy}`);
  }
  assert.match(model, /steps\[index\]\.responsibleRole/u, "流程图节点保留负责岗位");
  for (const field of ["actionOutcomes"]) {
    assert(printView.includes(`step.${field}`), `customer review must retain step ${field}`);
  }
  for (const field of ["entry.step.role", "entry.step.result", "plan.continuation.original_terminal", "plan.continuation.reentry?.label", "plan.continuation.label", "action.condition"]) {
    assert(printView.includes(field), `customer review must retain core condition ${field}`);
  }
  assert.match(styles, /@media print/u);
  assert.match(styles, /size: A4 portrait/u);
  assert.match(styles, /break-inside: avoid-page/u);
  assert.match(styles, /color-scheme: light/u);
  assert.doesNotMatch(`${model}\n${printView}`, /yoyoosun|永绅/iu);
});

test("dev flow state observatory: task selection stays in the URL and uses one shared finder", () => {
  const page = read("web/src/dev-workbench/pages/DevFlowStateObservatoryPage.jsx");
  const workflow = readFunctionSource("web/src/dev-workbench/components/flow-state/WorkflowView.jsx", "WorkflowView");
  const runtime = readFunctionSource("web/src/dev-workbench/components/flow-state/RuntimeView.jsx", "RuntimeView");
  assert.match(page, /const taskId = cleanText\(activeSearchParams\.get\(QUERY_KEYS\.taskId\)\)/u);
  assert.match(page, /updateParams\(\{\s*\[QUERY_KEYS\.taskId\]: String\(nextTaskId\)/u);
  assert.match(page, /const clearTask =[\s\S]+?\[QUERY_KEYS\.taskId\]: null,\s*\[QUERY_KEYS\.taskFilter\]: null,\s*\[QUERY_KEYS\.taskGroup\]: null/u);
  assert.equal((page.match(/<TaskFinder\b/gu) || []).length, 1);
  assert.match(page, /selectTask\(id, task, 'runtime'\)/u);
  assert.match(page, /<BusinessChainInstanceView\s+taskId=\{taskId\}/u);
  assert.doesNotMatch(workflow, /<TaskFinder/u);
  assert.doesNotMatch(runtime, /<TaskFinder/u);
});

test("dev flow state observatory: task-name lookup and unlinked runtime boundary remain exact", () => {
  const page = readObservatorySource();
  const helper = read("web/src/dev-workbench/pages/devFlowStateTaskLookup.mjs");
  const taskFinder = readFunctionSource(
    "web/src/dev-workbench/components/flow-state/FlowTaskContext.jsx",
    "TaskFinder",
  );
  assert.match(taskFinder, /placeholder="搜单号或任务"/u);

  for (const copy of [
    "定位业务",
    "查询当前账号可见任务；数字任务 ID 可用于开发排障",
    "名称可能重复",
    "已找到任务，但它没有正式流程轨迹",
    "未关联正式 ProcessRuntime",
  ]) {
    assert(page.includes(copy), `missing task lookup copy: ${copy}`);
  }
  assert.match(page, /结果不完整时不会自动选择/u);
  assert.match(
    page,
    /listWorkflowTasks\(query,\s*\{ signal: controller\.signal \}\)/u,
  );
  assert.match(page, /listWorkflowTaskEvents\(Number\(taskId\)/u);
  assert(
    page.includes(
      "getWorkflowTaskProcessContext(Number(taskId), { signal: controller.signal })",
    ),
  );
  assert.match(
    page,
    /association ===[\s\n]*DEV_FLOW_STATE_TASK_RUNTIME_ASSOCIATION\.UNLINKED[\s\S]{0,260}?return undefined/u,
  );
  assert.match(
    page,
    /isDevFlowStateTaskUnlinkedRuntimeError\(error\)[\s\S]{0,220}?status: 'unlinked'/u,
  );
  assert.match(page, /function RuntimeUnlinkedTaskBoundary/u);
  assert.match(
    page,
    /data-task-runtime-boundary="unlinked"/u,
  );
  assert.match(
    helper,
    /DEV_FLOW_STATE_TASK_RUNTIME_ASSOCIATION[\s\S]{0,340}?UNKNOWN:[\s\S]{0,120}?LINKED:[\s\S]{0,120}?UNLINKED:[\s\S]{0,120}?INVALID:/u,
  );
  assert.match(
    helper,
    /\[task\.task_name, task\.task_code, task\.source_no\]/u,
  );
  assert.match(
    helper,
    /cleanText\(error\?\.message\) === '当前任务未关联正式流程'/u,
  );
  assert.doesNotMatch(
    page,
    /尚未查询运行数据。可按任务名称、任务编号、来源单号或 task_id/u,
  );
});

test("dev flow state observatory: Runtime completion never promotes Workflow or Fact completion", () => {
  const page = readObservatorySource();
  const chain = readFunctionSource(
    "web/src/dev-workbench/components/flow-state/BusinessChainViews.jsx",
    "BusinessChainView",
  );
  const overview = readFunctionSource(
    "web/src/dev-workbench/components/flow-state/BusinessChainViews.jsx",
    "BusinessChainOverviewView",
  );

  assert.match(chain, /item\.processKeys\.includes\(runtimeProcessKey\)/u);
  assert.match(chain, /runtimeKey=\{currentRuntimeNode\?\.key\}/u);
  assert(read('web/src/common/components/diagram/mermaidGraph.mjs').includes("'runtime-current': node.key === runtimeKey"), 'Mermaid runtime highlight is limited to the exact current node');
  assert.match(overview, /当前实例所属链：\{matchingChain\.label\}/u);
  assert.match(overview, /总图最多只高亮这笔任务所属的一条业务链/u);
  assert.match(overview, /只证明定位到所属链；尚未证明上下游完成/u);
  assert.doesNotMatch(
    chain,
    /node\.machineKeys\.includes\(runtimeProcessKey\)/u,
  );
  assert.match(page, /流程节点完成不代表库存、出货或财务结果已生效/u);
  assert.match(page, /尚未证明业务事实已落账/u);
  assert.match(page, /流程走完不代表业务事实已经生效/u);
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
  assert.match(view, /<BusinessFlowDiagram[^>]*\bonSelectEdge=\{hasTransitions \? selectTransition : undefined\}/u);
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
  assert(diagram.chart.includes(` ${approved.id}@-->`));
  assert(diagram.chart.includes(` ${rejected.id}@-.->`));
});

test("dev flow state observatory: evidence is directly readable and no risky business write is imported", () => {
  const page = readObservatorySource();
  const helper = read("web/src/dev-workbench/pages/devFlowStateTaskLookup.mjs");
  const businessChains = read(
    "web/src/dev-workbench/config/devBusinessChainCatalog.mjs",
  );
  const facts = read("web/src/dev-workbench/config/devFactLedgerCatalog.mjs");

  assert.match(page, /function FlowEvidence/u);
  assert.match(page, /<section[^>]*data-flow-evidence/u);
  const flowEvidence = readFunctionSource(
    "web/src/dev-workbench/components/flow-state/FlowStateShared.jsx",
    "FlowEvidence",
  );
  assert.doesNotMatch(flowEvidence, /<(?:details|summary)\b/u);

  const forbiddenMutationBinding =
    /\b(?:create|update|delete|complete|approve|reject|post|reverse|cancel)(?:WorkflowTask|Fact|Ledger|Payment|Inventory|Shipment|Process)\b/u;
  const directWriteRequest = /method\s*:\s*['"](?:POST|PUT|PATCH|DELETE)['"]/iu;
  const directDatabase =
    /\b(?:INSERT\s+INTO|UPDATE\s+[a-z_][\w.]*\s+SET|DELETE\s+FROM)\b/iu;
  for (const [name, source] of [
    ["page", page],
    ["task helper", helper],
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
