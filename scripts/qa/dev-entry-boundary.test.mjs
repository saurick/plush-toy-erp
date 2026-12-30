import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DEV_CUSTOMER_CONFIG_ROUTE,
  buildCustomerConfigDevOverviewFromSearch,
  buildImportToolingSummary,
  isDevCustomerConfigEnabled,
} from "../../web/src/dev-workbench/config/devCustomerConfig.mjs";
import {
  DEV_HUB_ROUTE,
  DEV_SECONDARY_NAV_ITEMS,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
} from "../../web/src/dev-workbench/config/devRoutes.mjs";
import {
  DEV_TESTING_ROUTE,
  DEV_TESTING_STRATEGY_SOURCE_PATH,
  isDevTestingEnabled,
  resolveDevTestingView,
} from "../../web/src/dev-workbench/config/devTesting.mjs";

import {
  assertDevBridge, assertRoute, attr, calls, elements, hasWrite, imports, member, name, nodes, prop, syntax,
} from './lib/dev-source-ast.mjs'

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

function read(relativePath) {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function assertIncludes(source, token, context) {
  assert(source.includes(token), `${context} must include ${token}`);
}

test("dev entry boundary: dev routes stay under /__dev and disabled outside DEV", () => {
  const appSource = read("web/src/App.jsx");
  const devRoutesSource = read("web/src/dev-workbench/DevWorkbenchRoutes.jsx");
  const devDocsPageSource = read("web/src/dev-workbench/pages/DevDocsPage.jsx");
  const devProductCorePageSource = read(
    "web/src/dev-workbench/pages/DevProductCorePage.jsx",
  );
  const devPermissionRelationshipsPageSource = read(
    "web/src/dev-workbench/pages/DevPermissionRelationshipsPage.jsx",
  );
  const dashboardPageSource = read("web/src/erp/pages/DashboardPage.jsx");
  assert.equal(DEV_HUB_ROUTE, "/__dev");
  assert.equal(DEV_PRODUCT_CORE_ROUTE, "/__dev/product-core");
  assert.equal(
    DEV_PERMISSION_RELATIONSHIPS_ROUTE,
    "/__dev/permission-relationships",
  );
  assert.equal(DEV_FLOW_EXPLORER_ROUTE, "/__dev/flow-explorer");
  assert.equal(DEV_TESTING_ROUTE, "/__dev/testing");
  assert.equal(DEV_DATABASE_MIGRATION_ROUTE, "/__dev/database-migration");
  assert.equal(DEV_DRILL_RECOVERY_ROUTE, "/__dev/drill-recovery");
  assert.equal(DEV_CUSTOMER_CONFIG_ROUTE, "/__dev/customer-config");
  const router = read("web/src/erp/router.jsx");
  assertDevBridge(syntax(router))
  assert.equal(isDevTestingEnabled({ DEV: true }), true);
  assert.equal(isDevTestingEnabled({ DEV: false }), false);
  assert.equal(isDevCustomerConfigEnabled({ DEV: true }), true);
  assert.equal(isDevCustomerConfigEnabled({ DEV: false }), false);
  const app = syntax(appSource)
  const guards = nodes(app, 'VariableDeclarator').filter(({ init }) => {
    if (init?.operator !== '&&' || member(init.left) !== 'import.meta.env.DEV') return false
    const pattern = init.right.callee?.object
    if (pattern?.type !== 'RegExpLiteral' || name(init.right.callee.property) !== 'test') return false
    const route = new RegExp(pattern.pattern, pattern.flags)
    return route.test('/__dev') && route.test('/__dev/docs') && !route.test('/erp') && !route.test('/__dev-other')
  }).map(({ id }) => id.name)
  assert(guards.length)
  assert(calls(app, 'useEffect').some(({ arguments: [callback] }) => {
    const icon = calls(callback, 'applyERPFavicon')[0]
    return icon && nodes(callback, 'IfStatement').some((item) =>
      guards.includes(name(item.test)) && item.start < icon.start && nodes(item.consequent, 'ReturnStatement').length)
  }))
  assert(nodes(app, 'ConditionalExpression').some(({ test, consequent }) =>
    test.operator === '!' && guards.includes(name(test.argument)) && elements(consequent, 'Helmet').length))
  const routes = syntax(devRoutesSource)
  assert(calls(routes, 'applyDevWorkbenchFavicon').some((call) =>
    call.arguments.map(name).join(',') === 'document,DEV_WORKBENCH_FAVICON_HREF'))
  const entries = new Map(DEV_SECONDARY_NAV_ITEMS.map((item) => [item.key, item]));
  assert.equal(entries.get("product-core").route, DEV_PRODUCT_CORE_ROUTE);
  assert.equal(entries.get("permission-relationships").route, DEV_PERMISSION_RELATIONSHIPS_ROUTE);
  assert.equal(entries.get("testing").route, DEV_TESTING_ROUTE);
  assert.equal(entries.get("customer-config").route, DEV_CUSTOMER_CONFIG_ROUTE);
  assert.equal(entries.get("database-migration").route, DEV_DATABASE_MIGRATION_ROUTE);
  assert.equal(entries.get("drill-recovery").route, DEV_DRILL_RECOVERY_ROUTE);
  assert.equal(entries.has("data-preparation"), false);
  assert(elements(syntax(devProductCorePageSource), 'DevProductCoreChanges').length)
  assert.equal(calls(syntax(devProductCorePageSource), 'import.meta.glob').length, 0)
  assert.doesNotMatch(devProductCorePageSource, /能力目录|搜索产品能力/u)
  for (const [route, page] of [
    [DEV_PRODUCT_CORE_ROUTE, 'DevProductCorePage'],
    [DEV_PERMISSION_RELATIONSHIPS_ROUTE, 'DevPermissionRelationshipsPage'],
    [DEV_DATABASE_MIGRATION_ROUTE, 'DevDatabaseMigrationPage'],
    [DEV_DRILL_RECOVERY_ROUTE, 'DevDrillRecoveryPage'],
  ]) assertRoute(routes, route.slice(DEV_HUB_ROUTE.length + 1), page)
  assertIncludes(
    devPermissionRelationshipsPageSource,
    "本页只读。",
    "permission relationship page read-only boundary",
  );
  const permissions = syntax(devPermissionRelationshipsPageSource)
  assert(calls(permissions, 'readPermissionRelationshipSnapshot').length)
  assert(calls(permissions, 'navigate').some(({ arguments: [url] }) =>
    url.quasis?.[0].value.cooked === '/erp/system/permissions?tab=roles&role=' && url.expressions.length === 1))
  assert.doesNotMatch(
    dashboardPageSource,
    /PermissionRelationship|权限关系图/u,
    "the formal ERP dashboard must not retain the dev-only permission graph",
  );
  assertIncludes(
    devDocsPageSource,
    "搜索覆盖所有获准文档",
    "dev docs workspace source copy",
  );
  assert(
    !devDocsPageSource.includes("浏览全量 Markdown"),
    "dev docs page must not claim completeness beyond the current Vite glob",
  );
  assert(!elements(routes, 'Route').some((item) => attr(item, 'path')?.value === 'data-preparation'))
  assert(!elements(routes, 'DevDataPreparationPage').length)
  assert(!imports(routes).some((entry) => entry.includes('DevDataPreparationPage')))
});

test("dev entry boundary: testing guide uses maintained documentation and the map stays read-only", () => {
  const page = read("web/src/dev-workbench/pages/DevTestingPage.jsx");
  const strategy = read(DEV_TESTING_STRATEGY_SOURCE_PATH);
  const qa = read("scripts/qa/README.md");
  const links = nodes(syntax(page), 'ObjectExpression')
  for (const anchor of ['日常入口', '验证层级-t0-t8', '常用入口']) {
    const expected = anchor === '常用入口' ? 'scripts/qa/README.md' : 'DEV_TESTING_STRATEGY_SOURCE_PATH'
    assert(links.some((link) => name(prop(link, 'headingId')) === anchor && name(prop(link, 'path')) === expected))
  }
  assert.match(strategy, /^## 验证层级 T0-T8$/mu);
  assert.match(strategy, /^## 日常入口$/mu);
  assert.match(qa, /^## 常用入口$/mu);
  assert.equal(resolveDevTestingView(new URLSearchParams("view=commands")), "guide");
  const overview = read("web/src/dev-workbench/components/DevTestingProcessMap.jsx");
  assert.doesNotMatch(page, /DEV_TESTING_COPY_PRESETS|child_process/u);
  assert.doesNotMatch(overview, /runTestingAction|createDev.*OperationClient/u)
  assert(!hasWrite(syntax(overview)))
});

test("dev entry boundary: customer config console only reads reports and current configuration", () => {
  const pagePath = "web/src/dev-workbench/pages/DevCustomerConfigPage.jsx";
  const pageSource = read(pagePath);
  const moduleDir = "web/src/dev-workbench/pages/customer-config/";
  const sources = new Map([[pagePath, pageSource]]);
  // Follow page imports so unused files cannot satisfy the boundary checks.
  for (const [file, source] of sources) {
    const tree = syntax(source)
    for (const specifier of imports(tree)) {
      if (!specifier.startsWith('.') && !specifier.startsWith('@/')) continue
      const base = specifier.startsWith('@/') ? `web/src/${specifier.slice(2)}` :
        path.posix.join(path.posix.dirname(file), specifier)
      if (!base.startsWith(moduleDir)) continue
      const target = ['', '.jsx', '.mjs', '.js', '/index.jsx', '/index.mjs', '/index.js']
        .map((suffix) => base + suffix)
        .find((entry) => /\.(?:jsx?|mjs)$/u.test(entry) && existsSync(path.join(repoRoot, entry)))
      if (target && !sources.has(target)) sources.set(target, read(target))
    }
    assert(!hasWrite(tree), file)
  }
  const consoleSource = [...sources.values()].join("\n");
  const page = syntax(pageSource)
  assert(elements(page, 'Title').some((title) => attr(title, 'className')?.value === 'erp-dev-customer-title' &&
    attr(title, 'level')?.value === 1 && nodes(title, 'JSXText').some(({ value }) => value.trim() === '客户配置')))
  assert(elements(page, 'ValidationPanel').length)
  assert(elements(page, 'ReleasePanel').length)
  assert.doesNotMatch(
    consoleSource,
    /publishCustomerConfig|activateCustomerConfig|rollbackCustomerConfig|runtime-manifest|csrfToken/u,
    "配置核对页不得签发写入会话或调用配置变更",
  );
  const extensionRegistry = sources.get(`${moduleDir}CustomerExtensionRegistry.jsx`);
  const registry = syntax(extensionRegistry)
  assert(elements(registry, 'StatusTag').some((tag) => name(attr(tag, 'status')?.property) === 'status'))
  assert(nodes(registry, 'JSXExpressionContainer').some(({ expression }) => name(expression.property) === 'note'))
  assert.doesNotMatch(extensionRegistry, /\b(?:fetch|XMLHttpRequest|WebSocket)\b|\/api\//u);
  assert(
    !consoleSource.includes("客户配置包导入控制台"),
    "customer config console must not imply an arbitrary package upload/import surface",
  );
  const missingOverview = buildCustomerConfigDevOverviewFromSearch(
    "?customer=unknown-customer",
  );
  assert.equal(missingOverview.status, "missing");
  assert.equal(missingOverview.customerKey, "unknown-customer");
  assert.equal(missingOverview.menuSummary, undefined);
  assert.match(
    missingOverview.blockedPieces[0].boundary,
    /不会自动改用其他客户包/,
  );

  const overview =
    buildCustomerConfigDevOverviewFromSearch("?customer=yoyoosun");
  assert.equal(overview.printTemplateSummary.templateCount, 5);
  assert.equal(overview.printTemplateSummary.sourceGroundedCount, 5);
  assert.deepEqual(
    overview.printTemplateSummary.templates.map((item) => item.title),
    ["采购合同", "加工合同", "物料分析明细表", "色卡", "作业指导书"],
  );
  assert.match(
    overview.printTemplateSummary.boundary,
    /销售订单受理未接打印模板/,
  );
  assert(
    overview.packageConsoleSummary.validationChecks.some(
      (item) => item.key === "print-template-boundary",
    ),
    "customer config console must surface print template field boundary",
  );

  const defaultSummary = buildImportToolingSummary();
  assert.equal(defaultSummary.canRunUiDryRun, false);
  assert.equal(defaultSummary.canCheckReleaseReadiness, false);

  const summary = buildImportToolingSummary("yoyoosun");
  assert.equal(summary.canRunUiDryRun, true);
  assert.equal(summary.canExecuteRealImport, false);
  assert.equal(summary.writesBusinessData, false);
  assert.equal(summary.writesConfigControl, false);
  assert.equal(summary.writesDatabase, false);
  assert.equal(summary.releaseApply.noBusinessDataImport, true);
  assert.equal(
    summary.uiReleaseBatchesApiPath,
    "/__dev/api/customer-config/release-batches",
  );
  assert.match(summary.releaseApply.evidenceDir, /<release-batch>$/);
  assert.equal(
    summary.releaseApply.command,
    "node scripts/deploy/customer-config-release-execute.mjs --print-input-template",
  );
  assert(
    summary.importFlow.some((item) =>
      String(item.outcome).includes("模块状态"),
    ),
    "customer config import flow must surface module state projection input",
  );
  assert.deepEqual(
    summary.importFlow.map((item) => item.status),
    [
      "passed",
      "passed",
      "preview_only",
      "preview_only",
      "release_gate_required",
    ],
  );
  assert(
    summary.formalGates.some(
      (item) =>
        item.key === "business-import" &&
        item.status === "separate_task_required",
    ),
    "business import must remain a separate gated task",
  );
  assert(
    summary.databaseTargets.some(
      (item) =>
        item.key === "business-data-import" &&
        item.status === "separate_task_required",
    ),
    "business data import must not be folded into customer config apply",
  );
  const devConsoleCommands = summary.tools
    .map((item) => item.command)
    .join("\n");
  assert(
    !devConsoleCommands.includes("CUSTOMER_CONFIG_ADMIN_TOKEN"),
    "dev customer config console must not render admin token placeholders",
  );
  assert(
    !devConsoleCommands.includes("--execute"),
    "dev customer config console fallback commands must stay no-write",
  );
  assert(
    !devConsoleCommands.includes("<release-batch>"),
    "dev customer config console must not expose non-executable batch placeholders",
  );
  assert(
    summary.tools.some(
      (item) =>
        item.key === "release-rollback-execute" &&
        item.command ===
          "node scripts/deploy/customer-config-release-execute.mjs --print-input-template",
    ),
    "customer config rollback fallback must be an input template, not an executable rollback command",
  );
  assert(
    !consoleSource.includes("requestApplyReleaseConfig") &&
      !consoleSource.includes("handleApplyReleaseConfig"),
    "formal release must stay delegated to the audited release executor",
  );
  const reads = sources.get(`${moduleDir}useCustomerConfigOperations.mjs`);
  const releasePanel = sources.get(`${moduleDir}ReleasePanel.jsx`);
  const operations = syntax(reads)
  assert(nodes(operations, 'IfStatement').some(({ test, consequent }) =>
    nodes(test, 'BinaryExpression').some((expr) => expr.operator === '!==' && name(expr.right) === 'RELEASE_TASK') &&
    nodes(test, 'UnaryExpression').some((expr) => expr.operator === '!' && name(expr.argument) === 'ready') &&
    nodes(test, 'UnaryExpression').some((expr) => expr.operator === '!' && name(expr.argument.property) === 'canCheckReleaseReadiness') &&
    nodes(consequent, 'ReturnStatement').length))
  const matchesCustomer = (node) => nodes(node, 'BinaryExpression').some(({ left, operator, right }) =>
    operator === '===' && name(left.property) === 'customerKey' && name(right) === 'customerKey')
  assert(nodes(operations, 'ConditionalExpression').some(({ test }) =>
    matchesCustomer(test) && calls(test, 'includes').some((call) =>
      name(call.callee.object?.property) === 'batches' && name(call.arguments[0]) === 'requestedReleaseBatch')))
  assert(calls(operations, 'filter').some(matchesCustomer))
  assert(nodes(operations, 'LogicalExpression').some((condition) =>
    condition.operator === '&&' && nodes(condition.left, 'Identifier').some((id) => id.name === 'releaseTarget') &&
    nodes(condition.left, 'BinaryExpression').some((expr) => expr.operator === '===' && name(expr.left.property) === 'status' && name(expr.right) === 'success') &&
    calls(condition.right, 'releaseHistoryForBatch').some((call) => call.arguments.map(member).join(',') === 'historyState.operations,releaseBatch,releaseTarget')))
  assert(nodes(operations, 'ConditionalExpression').some(({ test, consequent }) =>
    name(prop(consequent, 'status')) === 'historical' && name(test) === name(prop(consequent, 'operation'))))
  const panel = syntax(releasePanel)
  assert(nodes(panel, 'ObjectExpression').some((item) => name(prop(item, 'historical')) === '仅有历史记录'))
  for (const button of elements(panel, 'Button')) {
    assert(!nodes(attr(button, 'onClick'), 'Identifier').some((id) => /run|check|apply|copy/iu.test(id.name)))
  }
  assert.doesNotMatch(
    consoleSource,
    /customer-config-release-execute\.mjs|handleCheckReleaseReadiness|handleRunDryRun|uiReleaseReadinessApiPath|uiDraftsApiPath|copyText\(plan\)/u,
    "浏览器只核对已登记的历史证据，不发起检查或拼装发布命令",
  );
  assertIncludes(
    consoleSource,
    "releaseBatch",
    "release readiness must bind an explicit evidence batch",
  );
  assert(
    !consoleSource.includes("publishCustomerConfig(readiness.manifest)"),
    "release readiness result must not be published directly by the browser page",
  );
});

test("dev entry boundary: make dev_restart 先预检再停服并且不自动执行 migration", () => {
  const makefile = read("server/Makefile");
  const normalized = makefile.replace(/\\\r?\n[ \t]*/gu, ' ')
  const recipe = normalized.match(/^dev_restart:\s*dev_ports_preflight[ \t]*(?:#.*)?\n((?:\t.*\n)+)/mu)?.[1]
  assert.match(recipe, /\bnode\s+\.\.\/scripts\/local-runtime-start\.mjs\b/u)
  assert.doesNotMatch(recipe, /\bmigrate\b/u)
  const awaited = nodes(syntax(read('scripts/local-runtime-start.mjs')), 'AwaitExpression')
    .map(({ argument }) => member(argument.callee))
  assert(awaited.indexOf('preflight') >= 0 && awaited.indexOf('preflight') < awaited.indexOf('build') &&
    awaited.indexOf('build') < awaited.indexOf('runtime.restart'))
  const preflight = syntax(read('scripts/local-runtime-preflight.mjs'))
  const commands = nodes(preflight, 'ArrayExpression').map((node) => node.elements.map(name).join(' '))
  assert(commands.some((command) => command.startsWith('migrate status')))
  assert(!commands.some((command) => /\bmigrate\s+apply\b/u.test(command)))
  assert(!nodes(preflight, 'StringLiteral').some((node) => /\bmigrate\s+apply\b/u.test(node.value)))
  const settings = normalized.split('\n').filter((line) => !line.startsWith('\t'))
    .map((line) => line.replace(/\s+/gu, ''))
  for (const target of ['run', 'dev_restart', 'dev_rebuild']) {
    assert(!settings.some((line) => line.startsWith(`${target}:exportERP_CUSTOMER_KEY`)))
    if (target === 'dev_rebuild') continue
    for (const setting of ['_yoyoosun:exportERP_CUSTOMER_KEY:=yoyoosun',
      ':exportERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG:=1', ':exportERP_PDF_ALLOW_LOCAL_NO_SANDBOX:=$(DEV_PDF_ALLOW_LOCAL_NO_SANDBOX)']) {
      assert(settings.includes(target + setting))
    }
  }
  assert(settings.includes('DEV_PDF_ALLOW_LOCAL_NO_SANDBOX:=$(if$(and$(filterlinux,$(GOHOSTOS)),$(filter0,$(shellid-u2>/dev/null))),1,0)'))
});

test("dev entry boundary: 日常 ERP 与客户命令复用同一启动器和 web preflight", () => {
  const packageJSON = JSON.parse(read("web/package.json"));
  assert.equal(packageJSON.scripts.start, "node ./scripts/startWebDev.mjs");
  assert.equal(
    packageJSON.scripts["start:frontend-only"],
    "node ./scripts/startWebDev.mjs --frontend-only",
  );
  assert.equal(
    packageJSON.scripts["start:yoyoosun"],
    "node ./scripts/startWebDev.mjs --local",
  );

  const sharedStart = syntax(read('web/scripts/startWebDev.mjs'))
  for (const runner of ['runWebRuntimePreflight', 'runManagedVite']) {
    const binding = nodes(sharedStart, 'AssignmentPattern').find(({ right }) => name(right) === runner)
    assert(binding && calls(sharedStart, name(binding.left)).length, runner)
  }
  assert(calls(sharedStart, 'resolveDevBrowserLaunchEnv').length)
  assert(calls(sharedStart, 'resolveWebRuntimeStartup').length)

  assert.equal(packageJSON.scripts.stop, packageJSON.scripts["stop:yoyoosun"]);
  assert.equal(packageJSON.scripts.restart, "node ./scripts/startWebDev.mjs --local --restart");
  assert.equal(packageJSON.scripts["start:restart"], undefined);
  assert.equal(packageJSON.scripts["restart:yoyoosun"], undefined);
  assert(calls(sharedStart, 'checkDevCustomerPackage').length)
  assert(nodes(sharedStart, 'ObjectExpression').some((item) => name(prop(item, 'ERP_DEV_CUSTOMER_KEY')?.property) === 'customer'))
  assert(calls(sharedStart, 'createViteChildEnvironment').length)
});

test('语法守卫识别属性换序、别名与动态依赖，并拒绝跨界写入', () => {
  const reordered = syntax('<Route element={<Screen />} path="sample" />')
  assertRoute(reordered, 'sample', 'Screen')
  assert.throws(() => assertRoute(reordered, 'other', 'Screen'))
  assert.deepEqual(imports(syntax("export { a as b } from './a.mjs'; import('./b.mjs')")), ['./a.mjs', './b.mjs'])
  assert.equal(hasWrite(syntax("fetch(url, { method: 'GET' })")), false)
  for (const source of [
    "fetch(url, { ['method']: 'POST' })",
    "const method = 'PATCH'; fetch(url, { method })",
    "options.method = ready ? 'DELETE' : 'GET'",
    "xhr.open('PUT', url)",
  ]) assert(hasWrite(syntax(source)), source)
})
