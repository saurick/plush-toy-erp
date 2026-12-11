import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DEV_HUB_ITEMS,
  DEV_HUB_ROUTE,
  isDevHubEnabled,
} from "../../web/src/dev-workbench/config/devHub.mjs";
import {
  DEV_CUSTOMER_CONFIG_ROUTE,
  buildCustomerConfigDevOverviewFromSearch,
  buildImportToolingSummary,
  isDevCustomerConfigEnabled,
} from "../../web/src/dev-workbench/config/devCustomerConfig.mjs";
import {
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DATA_PREPARATION_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
  DEV_PERMISSION_RELATIONSHIPS_ROUTE,
  DEV_STATUS_FLOWS_ROUTE,
} from "../../web/src/dev-workbench/config/devRoutes.mjs";
import {
  DEV_PRODUCT_CORE_ROUTE,
  DEV_PRODUCT_CORE_SOURCE_PATH,
  isDevProductCoreEnabled,
} from "../../web/src/dev-workbench/config/devProductCore.mjs";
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
  assert.equal(
    DEV_PRODUCT_CORE_SOURCE_PATH,
    "docs/product/产品能力进度台账.md",
  );
  assert.equal(DEV_STATUS_FLOWS_ROUTE, "/__dev/status-flows");
  assert.equal(DEV_TESTING_ROUTE, "/__dev/testing");
  assert.equal(DEV_DATA_PREPARATION_ROUTE, "/__dev/data-preparation");
  assert.equal(DEV_DATABASE_MIGRATION_ROUTE, "/__dev/database-migration");
  assert.equal(DEV_DRILL_RECOVERY_ROUTE, "/__dev/drill-recovery");
  assert.equal(DEV_CUSTOMER_CONFIG_ROUTE, "/__dev/customer-config");
  assert.equal(isDevHubEnabled({ DEV: true }), true);
  assert.equal(isDevHubEnabled({ DEV: false }), false);
  assert.equal(isDevProductCoreEnabled({ DEV: true }), true);
  assert.equal(isDevProductCoreEnabled({ DEV: false }), false);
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
  assert(
    DEV_HUB_ITEMS.every((item) =>
      String(item.route || "").startsWith("/__dev"),
    ),
    "all dev hub child entries must stay under /__dev",
  );
  const testingItem = DEV_HUB_ITEMS.find((item) => item.key === "testing");
  const productCoreItem = DEV_HUB_ITEMS.find(
    (item) => item.key === "product-core",
  );
  const permissionRelationshipsItem = DEV_HUB_ITEMS.find(
    (item) => item.key === "permission-relationships",
  );
  const docsItem = DEV_HUB_ITEMS.find((item) => item.key === "docs");
  const customerConfigItem = DEV_HUB_ITEMS.find(
    (item) => item.key === "customer-config",
  );
  const dataPreparationItem = DEV_HUB_ITEMS.find(
    (item) => item.key === "data-preparation",
  );
  const databaseMigrationItem = DEV_HUB_ITEMS.find(
    (item) => item.key === "database-migration",
  );
  const drillRecoveryItem = DEV_HUB_ITEMS.find(
    (item) => item.key === "drill-recovery",
  );
  assert(
    (productCoreItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("only status truth"),
    ),
    "Product Core dev entry must keep the capability ledger as its only status truth",
  );
  assert.match(productCoreItem?.title || "", /产品能力/);
  assert.equal(productCoreItem?.source, DEV_PRODUCT_CORE_SOURCE_PATH);
  assert.match(devProductCorePageSource, /<DevProductCoreRelations\b/u);
  assertIncludes(
    read("web/src/dev-workbench/components/DevProductCoreRelations.jsx"),
    "关联入口不证明已发布或客户已验收",
    "Product Core evidence boundary",
  );
  assert.match(
    devRoutesSource,
    /path="product-core"[\s\S]{0,100}?<DevProductCorePage/u,
    "the Product Core inventory must remain under the DEV-only router",
  );
  assert.match(permissionRelationshipsItem?.title || "", /权限关系/);
  assert(
    (permissionRelationshipsItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("No permission writes"),
    ),
    "permission relationships must remain a read-only projection",
  );
  assert(
    (permissionRelationshipsItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("No prod build"),
    ),
    "permission relationships must keep the production build boundary",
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
  );  assert.doesNotMatch(
    dashboardPageSource,
    /PermissionRelationship|权限关系图/u,
    "the formal ERP dashboard must not retain the dev-only permission graph",
  );
  assert(
    (testingItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("No reference commands"),
    ),
    "testing dev entry must reject reference commands",
  );
  assert.match(
    docsItem?.truthSource || "",
    /当前工作区 Markdown/,
    "dev docs entry must describe the Vite workspace glob instead of Git tracked state",
  );
  assert.doesNotMatch(docsItem?.description || "", /tracked Markdown/);
  assertIncludes(
    devDocsPageSource,
    "搜索覆盖所有获准文档",
    "dev docs workspace source copy",
  );
  assert(
    !devDocsPageSource.includes("浏览全量 Markdown"),
    "dev docs page must not claim completeness beyond the current Vite glob",
  );
  assert(
    (customerConfigItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("No real import"),
    ),
    "customer config dev entry must reject real import",
  );
  assert.match(customerConfigItem?.title || "", /客户配置/);
  assert.match(
    `${customerConfigItem?.status || ""} ${customerConfigItem?.description || ""}`,
    /预检.*发布/u,
  );
  assert.match(customerConfigItem?.truthSource || "", /已登记客户配置包/);
  assert.doesNotMatch(customerConfigItem?.title || "", /导入/);
  assert.match(dataPreparationItem?.title || "", /测试数据/);
  assert.match(
    dataPreparationItem?.status || "",
    /按目标受控写入/,
    "data preparation must describe target-scoped controlled writes",
  );
  assert(
    (dataPreparationItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("No arbitrary target or shell"),
    ),
    "data preparation entry must reject arbitrary targets and shell input",
  );
  assert.match(
    devRoutesSource,
    /path="data-preparation"[\s\S]{0,100}?<DevDataPreparationPage/u,
    "the fixed data preparation page must remain under the DEV-only router",
  );
  assert.match(databaseMigrationItem?.title || "", /数据库迁移/);
  assert(
    (databaseMigrationItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("No arbitrary target or shell"),
    ),
    "database migration entry must reject arbitrary targets and shell input",
  );
  assert.match(
    devRoutesSource,
    /path="database-migration"[\s\S]{0,100}?<DevDatabaseMigrationPage/u,
    "the fixed database migration page must remain under the DEV-only router",
  );
  assert.match(drillRecoveryItem?.title || "", /安全与恢复/u);
  assert(
    (drillRecoveryItem?.guardrails || []).some((guardrail) =>
      String(guardrail).includes("No arbitrary target or shell"),
    ),
    "drill recovery entry must reject arbitrary targets and shell input",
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

test("dev entry boundary: customer config console stays preview or gated apply only", () => {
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
  assertIncludes(
    consoleSource,
    "不会修改测试服或正式服，也不导入客户业务数据",
    "test configuration must describe its limited write scope",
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
  assert.equal(defaultSummary.canApplyTestConfig, false);
  assert.equal(defaultSummary.canCheckReleaseReadiness, false);
  assert.equal(defaultSummary.testApply.status, "blocked");

  const summary = buildImportToolingSummary("yoyoosun");
  assert.equal(summary.canRunUiDryRun, true);
  assert.equal(summary.canExecuteRealImport, false);
  assert.equal(summary.writesBusinessData, false);
  assert.equal(summary.testApply.noBusinessDataImport, true);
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
      "test_apply_ready",
      "release_gate_required",
    ],
  );
  assert.equal(summary.canApplyTestConfig, true);
  assert.equal(summary.testApply.status, "test_apply_ready");
  assert.deepEqual(summary.testApply.blockedReasons, []);
  assert.match(summary.testApply.note, /loopback/);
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
  assert.match(
    consoleSource,
    /const requestApplyTestConfig = \(\) => \{[\s\S]*modal\.confirm\([\s\S]*确认应用测试配置[\s\S]*已登记的本地开发库[\s\S]*不(?:会)?导入客户业务数据[\s\S]*onOk: handleApplyTestConfig/su,
  );
  assert.match(
    pageSource,
    /onApplyTestConfig=\{(?:\w+\.)?requestApplyTestConfig\}/u,
    "test config apply must use the composed confirmation entry point",
  );
  assertIncludes(
    consoleSource,
    "await assertLocalBackendCustomerContext(manifest.customer_key)",
    "test apply authenticated backend customer scope",
  );
  assertIncludes(
    consoleSource,
    "assertEffectiveCustomerConfigIdentity(",
    "test apply authenticated identity readback",
  );
  assert(
    !consoleSource.includes("requestApplyReleaseConfig") &&
      !consoleSource.includes("handleApplyReleaseConfig"),
    "formal release must stay delegated to the audited release executor",
  );
  assert.match(
    consoleSource,
    /!importSummary\.canCheckReleaseReadiness\s*\|\|\s*!releaseBatch/u,
    "formal release check must require readiness capability and an explicit evidence batch",
  );
  const releasePanel = sources.get(moduleDir + "ReleasePanel.jsx");
  const plan = releasePanel.match(
    /const plan = passed && checked\?\.manifestPath && checked\.deploymentTarget === deploymentTarget &&\s*`([^`]+)`/u,
  )?.[1];
  assert.equal(
    plan,
    "node scripts/deploy/customer-config-release-execute.mjs --customer ${checked.customerKey} --deployment-target ${checked.deploymentTarget} --manifest ${checked.manifestPath} --evidence-dir ${checked.evidenceDir} --out ${planOutputPath}",
    "formal release handoff must copy the checked manifest's plan command",
  );
  assert.match(releasePanel, /action:\s*plan\s*\?\s*\(\s*<Button[\s\S]*?onClick=\{\(\) => copyText\(plan\)\}/u);
  assertIncludes(
    consoleSource,
    "releaseBatch",
    "release readiness must bind an explicit evidence batch",
  );
  assert.doesNotMatch(
    consoleSource,
    /on(?:ApplyTestConfig|Click)=\{(?:operations\.)?handleApplyTestConfig\}/u,
    "test config control-plane write must be mediated by confirmation",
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
  assert.match(
    makefile,
    /dev_restart:\s+export ERP_CUSTOMER_KEY \?= yoyoosun/u,
  );
  assert.match(makefile, /run:\s+export ERP_CUSTOMER_KEY \?= yoyoosun/u);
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

test("dev entry boundary: Product Core 与客户开发入口共用同一 web preflight", () => {
  const packageJSON = JSON.parse(read("web/package.json"));
  assert.equal(packageJSON.scripts.start, "node ./scripts/startWebDev.mjs");
  assert.equal(
    packageJSON.scripts["start:frontend-only"],
    "node ./scripts/startWebDev.mjs --frontend-only",
  );
  assert.equal(
    packageJSON.scripts["start:yoyoosun"],
    "node ./scripts/startYoyoosunDev.mjs",
  );

  const sharedStart = read("web/scripts/startWebDev.mjs");
  assert.match(sharedStart, /runWebRuntimePreflight/u);
  assert.match(sharedStart, /resolveDevBrowserLaunchEnv/u);
  assert.match(sharedStart, /resolveWebRuntimeStartup/u);

  const customerStart = read("web/scripts/startYoyoosunDev.mjs");
  assert.match(customerStart, /resolveWebRuntimeStartup/u);
  assert.match(customerStart, /runManagedVite/u);
  assert.match(sharedStart, /createViteChildEnvironment/u);
});
