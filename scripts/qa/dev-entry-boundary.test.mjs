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
  assert.match(router, /const DevWorkbenchBridge = import\.meta\.env\.DEV\s*\?\s*lazyRoute\(\(\) => import\(['"]@\/dev-workbench\/DevWorkbenchBridge\.jsx['"]\)\)\s*:\s*null/u);
  assert.match(router, /DevWorkbenchBridge \? \(\s*<Route path="\/__dev\/\*" element=\{<DevWorkbenchBridge \/>/u);
  assert.equal(isDevTestingEnabled({ DEV: true }), true);
  assert.equal(isDevTestingEnabled({ DEV: false }), false);
  assert.equal(isDevCustomerConfigEnabled({ DEV: true }), true);
  assert.equal(isDevCustomerConfigEnabled({ DEV: false }), false);
  assert.match(
    appSource,
    /import\.meta\.env\.DEV\s*&&\s*\/\^\\\/__dev/u,
    "the product favicon owner must yield only for compile-time DEV workbench routes",
  );
  assert.match(
    appSource,
    /if \(isDevWorkbenchRoute\) return/u,
    "the product favicon effect must not overwrite the DEV workbench icon",
  );
  assert.match(
    appSource,
    /!isDevWorkbenchRoute\s*\?\s*\(/u,
    "the product title owner must yield to DEV workbench routes",
  );
  assertIncludes(
    devRoutesSource,
    "applyDevWorkbenchFavicon(document, DEV_WORKBENCH_FAVICON_HREF)",
    "dev workbench favicon owner",
  );
  const entries = new Map(DEV_SECONDARY_NAV_ITEMS.map((item) => [item.key, item]));
  assert.equal(entries.get("product-core").route, DEV_PRODUCT_CORE_ROUTE);
  assert.equal(entries.get("permission-relationships").route, DEV_PERMISSION_RELATIONSHIPS_ROUTE);
  assert.equal(entries.get("testing").route, DEV_TESTING_ROUTE);
  assert.equal(entries.get("customer-config").route, DEV_CUSTOMER_CONFIG_ROUTE);
  assert.equal(entries.get("database-migration").route, DEV_DATABASE_MIGRATION_ROUTE);
  assert.equal(entries.get("drill-recovery").route, DEV_DRILL_RECOVERY_ROUTE);
  assert.equal(entries.has("data-preparation"), false);
  assert.match(devProductCorePageSource, /<DevProductCoreChanges\b/u);
  assert.doesNotMatch(devProductCorePageSource, /import\.meta\.glob|能力目录|搜索产品能力/u);
  assert.match(
    devRoutesSource,
    /path="product-core"[\s\S]{0,100}?<DevProductCorePage/u,
    "the change ledger must remain under the DEV-only router",
  );
  assert.match(
    devRoutesSource,
    /path="permission-relationships"[\s\S]{0,120}?<DevPermissionRelationshipsPage/u,
    "permission relationships must remain under the DEV-only router",
  );
  assertIncludes(
    devPermissionRelationshipsPageSource,
    "本页只读。",
    "permission relationship page read-only boundary",
  );
  assertIncludes(
    devPermissionRelationshipsPageSource,
    "readPermissionRelationshipSnapshot",
    "permission relationship page uses the read-only snapshot",
  );
  assert.match(
    devPermissionRelationshipsPageSource,
    /navigate\(\s*`\/erp\/system\/permissions\?tab=roles&role=/u,
    "permission relationship configuration handoff retains the selected role",
  );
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
  assert.doesNotMatch(devRoutesSource, /path="data-preparation"|DevDataPreparationPage/u);
  assert.match(
    devRoutesSource,
    /path="database-migration"[\s\S]{0,100}?<DevDatabaseMigrationPage/u,
    "the fixed database migration page must remain under the DEV-only router",
  );
  assert.match(
    devRoutesSource,
    /path="drill-recovery"[\s\S]{0,100}?<DevDrillRecoveryPage/u,
    "the drill recovery page must remain under the DEV-only router",
  );
});

test("dev entry boundary: testing guide uses maintained documentation and the map stays read-only", () => {
  const page = read("web/src/dev-workbench/pages/DevTestingPage.jsx");
  const strategy = read(DEV_TESTING_STRATEGY_SOURCE_PATH);
  const qa = read("scripts/qa/README.md");
  assert.match(page, /headingId: '日常入口'/u);
  assert.match(page, /headingId: '验证层级-t0-t8'/u);
  assert.match(page, /path: 'scripts\/qa\/README\.md', headingId: '常用入口'/u);
  assert.match(strategy, /^## 验证层级 T0-T8$/mu);
  assert.match(strategy, /^## 日常入口$/mu);
  assert.match(qa, /^## 常用入口$/mu);
  assert.equal(resolveDevTestingView(new URLSearchParams("view=commands")), "guide");
  const overview = read("web/src/dev-workbench/components/DevTestingProcessMap.jsx");
  assert.doesNotMatch(page, /DEV_TESTING_COPY_PRESETS|child_process/u);
  assert.doesNotMatch(overview, /runTestingAction|createDev.*OperationClient|method:\s*['"]POST/u);
});

test("dev entry boundary: customer config console only reads reports and current configuration", () => {
  const pagePath = "web/src/dev-workbench/pages/DevCustomerConfigPage.jsx";
  const pageSource = read(pagePath);
  const moduleDir = "web/src/dev-workbench/pages/customer-config/";
  const sources = new Map([[pagePath, pageSource]]);
  // Follow page imports so unused files cannot satisfy the boundary checks.
  for (const [file, source] of sources) {
    for (const [, specifier] of source.matchAll(/\bfrom\s+["'](\.[^"']+)["']/gu)) {
      const target = path.posix.normalize(
        path.posix.join(path.posix.dirname(file), specifier),
      );
      if (
        target.startsWith(moduleDir) &&
        /\.(?:jsx|mjs)$/u.test(target) &&
        !sources.has(target)
      ) {
        sources.set(target, read(target));
      }
    }
  }
  const consoleSource = [...sources.values()].join("\n");
  assert.match(
    pageSource,
    /<Title\s+className="erp-dev-customer-title"\s+level=\{1\}>\s*客户配置\s*<\/Title>/u,
    "customer config console heading",
  );
  assert.match(pageSource, /<ValidationPanel\b/u);
  assert.match(pageSource, /<ReleasePanel\b/u);
  assert.doesNotMatch(
    consoleSource,
    /publishCustomerConfig|activateCustomerConfig|rollbackCustomerConfig|runtime-manifest|csrfToken|method:\s*['"]POST/u,
    "配置核对页不得签发写入会话或调用配置变更",
  );
  const extensionRegistry = sources.get(moduleDir + "CustomerExtensionRegistry.jsx");
  assert.match(extensionRegistry, /<StatusTag status=\{item\.status\}/u);
  assert.match(extensionRegistry, /\{item\.note\}/u);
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
  const reads = sources.get(moduleDir + "useCustomerConfigOperations.mjs");
  const releasePanel = sources.get(moduleDir + "ReleasePanel.jsx");
  assert.match(reads, /activeTask !== RELEASE_TASK \|\| !ready \|\| !api\.canCheckReleaseReadiness/u);
  assert.match(reads, /releaseBatchesState\.customerKey === customerKey[\s\S]*batches\.includes\(requestedReleaseBatch\)/u);
  assert.match(reads, /item\?\.customerKey === customerKey/u);
  assert.match(reads, /releaseTarget && historyState\.status === 'success' && releaseHistoryForBatch\(\s*historyState\.operations,\s*releaseBatch,\s*releaseTarget/u);
  assert.match(reads, /previousRelease \? \{ status: 'historical'/u);
  assert.match(releasePanel, /historical: '仅有历史记录'/u);
  assert.doesNotMatch(releasePanel, /<Button[^>]*onClick=\{.*(?:run|[cC]heck|[aA]pply|[cC]opy)/u);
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
  const target = makefile.match(
    /^dev_restart:\s*dev_ports_preflight\n(?<recipe>(?:\t.*\n)+)/mu,
  );
  assert(
    target?.groups?.recipe,
    "dev_restart 必须先核对端口再进入受控启动入口",
  );
  const recipe = target.groups.recipe;
  assert.match(recipe, /node \.\.\/scripts\/local-runtime-start\.mjs/u);
  const startup = read("scripts/local-runtime-start.mjs");
  const preflightAt = startup.indexOf("await preflight(");
  const buildAt = startup.indexOf("await build(");
  assert(preflightAt >= 0 && buildAt > preflightAt);
  assert(
    startup.indexOf("await build(") < startup.indexOf("await runtime.restart("),
  );

  const preflight = read("scripts/local-runtime-preflight.mjs");
  assert.doesNotMatch(preflight, /migrate\s+apply/u);
  assert.match(preflight, /\[\s*["']migrate["'],\s*["']status["']/u);
  assert.doesNotMatch(makefile, /^(?:run|dev_restart|dev_rebuild):\s+export ERP_CUSTOMER_KEY/mu);
  assert.match(makefile, /^run_yoyoosun: export ERP_CUSTOMER_KEY := yoyoosun$/mu);
  assert.match(makefile, /^dev_restart_yoyoosun: export ERP_CUSTOMER_KEY := yoyoosun$/mu);
  assert.match(
    makefile,
    /run:\s+export ERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG := 1/u,
  );
  assert.match(
    makefile,
    /dev_restart:\s+export ERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG := 1/u,
  );
  assert.match(
    makefile,
    /DEV_PDF_ALLOW_LOCAL_NO_SANDBOX := \$\(if \$\(and \$\(filter linux,\$\(GOHOSTOS\)\),\$\(filter 0,\$\(shell id -u 2>\/dev\/null\)\)\),1,0\)/u,
  );
  assert.match(
    makefile,
    /run:\s+export ERP_PDF_ALLOW_LOCAL_NO_SANDBOX := \$\(DEV_PDF_ALLOW_LOCAL_NO_SANDBOX\)/u,
  );
  assert.match(
    makefile,
    /dev_restart:\s+export ERP_PDF_ALLOW_LOCAL_NO_SANDBOX := \$\(DEV_PDF_ALLOW_LOCAL_NO_SANDBOX\)/u,
  );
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

  const sharedStart = read("web/scripts/startWebDev.mjs");
  assert.match(sharedStart, /runWebRuntimePreflight/u);
  assert.match(sharedStart, /resolveDevBrowserLaunchEnv/u);
  assert.match(sharedStart, /resolveWebRuntimeStartup/u);

  assert.equal(packageJSON.scripts.stop, packageJSON.scripts["stop:yoyoosun"]);
  assert.equal(packageJSON.scripts.restart, "node ./scripts/startWebDev.mjs --local --restart");
  assert.equal(packageJSON.scripts["start:restart"], undefined);
  assert.equal(packageJSON.scripts["restart:yoyoosun"], undefined);
  assert.match(sharedStart, /checkDevCustomerPackage/u);
  assert.match(sharedStart, /runManagedVite/u);
  assert.match(sharedStart, /ERP_DEV_CUSTOMER_KEY: options.customer/u);
  assert.match(sharedStart, /createViteChildEnvironment/u);
});
