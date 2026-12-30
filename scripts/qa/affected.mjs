#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { SCENE_MAPPING_TESTS, isSceneMappingInput } from "./lib/scene-mapping-gate.mjs";
import { DIAGRAM_TEST, isDiagramInput } from "./lib/diagram-gate.mjs";
import { collectGitChangedFiles } from "./lib/git-range.mjs";
import {
  CUSTOMER_ROLE_HANDBOOK_INPUTS,
  CUSTOMER_ROLE_HANDBOOK_TEST,
} from "./lib/customer-role-handbook.mjs";
import { NODE_TEST_GROUPS } from "./node-test-groups.mjs";
import { MIGRATION_CONTRACT_TESTS } from "./migration-contracts.mjs";
import { discoverWebUnitTests } from "../../web/scripts/runUnitTests.mjs";
import { usesControlLayout } from "../../web/scripts/stylelint/controlLayoutSyntax.mjs";
import { BUSINESS_RULES, businessRuleTests } from "./lib/business-rule-catalog.mjs";
import { requiresRPCContractCheck } from "../lib/rpc-contract-review.mjs";
import { RECEIPT_DOCUMENT_TESTS, isReceiptDocumentInput } from "../docs/workbench-documents.mjs";
import { isSourceProbeInput } from "../docs/document-contracts.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, "../..");
const MIGRATION_CONTRACT_PATHS = new Set([
  ...MIGRATION_CONTRACT_TESTS,
  ...MIGRATION_CONTRACT_TESTS.map((file) =>
    file.replace(/\.test\.mjs$/u, ".mjs"),
  ),
  "scripts/qa/populated-upgrade-preflight.sh",
]);
const AFFECTED_SCOPE_ORDER = [
  "T0",
  "T1",
  "T2",
  "T3",
  "T4",
  "T5",
  "T6",
  "T7",
  "T8",
];
const LOCAL_FULL_SCOPE = "LOCAL_FULL";
const CRITICAL_POSTGRES_COMMAND = "critical-pg-test";
const CUSTOMER_SOURCE_BOUNDARY_TEST =
  "scripts/qa/customer-source-repository-boundary.test.mjs";
const DEV_PAGE_GOVERNANCE_TEST = "scripts/qa/dev-page-governance.test.mjs";
const DEV_ENTRY_BOUNDARY_TEST = "scripts/qa/dev-entry-boundary.test.mjs";
const DEV_SERVER_SECURITY_TEST = "web/dev-server/devServerSecurity.test.mjs";
const DEV_WORKBENCH_PLUGINS_TEST =
  "web/dev-server/devWorkbenchPlugins.test.mjs";
const DEV_QUALITY_GATE_PROVIDER_BOUNDARY_TEST =
  "scripts/qa/dev-quality-gate-provider-boundary.test.mjs";
const GITLAB_CI_TEST = "scripts/qa/gitlab-ci.test.mjs";
const SALES_EXPORT_GROWTH_SOURCES = new Set([
  "server/internal/biz/sales_order.go",
  "server/internal/biz/sales_order_export.go",
  "server/internal/data/sales_order_export.go",
  "server/internal/data/sales_order_repo.go",
  "server/internal/service/jsonrpc_sales_order_export.go",
  "scripts/qa/engineering-pressure.mjs",
  "scripts/qa/pressure-engineering-data.mjs",
  "scripts/qa/pressure-engineering-scenario.mjs",
  "scripts/qa/pressure-isolated-lifecycle.mjs",
  "scripts/qa/pressure-runtime.mjs",
  "web/src/common/consts/policies.generated.mjs",
  "web/src/dev-workbench/config/devPressureData.mjs",
]);
const GROWTH_VALIDATION_EVIDENCE_SOURCES = new Set([
  "docs/engineering/testing/自动化测试策略.md",
  "scripts/qa/lib/business-rule-catalog.mjs",
  "web/dev-server/devIntegrationEvidence.mjs",
  "web/src/dev-workbench/pages/DevTestingPage.jsx",
  "web/src/dev-workbench/components/DevTestingStrategyGuide.jsx",
  "web/src/dev-workbench/components/DevBusinessRulesPanel.jsx",
  "web/src/dev-workbench/config/devTesting.mjs",
  "web/src/dev-workbench/config/devBusinessRules.mjs",
  "web/scripts/style-l1/growthValidationScenarios.mjs",
]);
const GROWTH_VALIDATION_SCENARIO = "dev-growth-correctness-evidence";
const WORK_CENTER_SAMPLE_SOURCES = new Set([
  "web/src/dev-workbench/components/DevWorkCenterDesign.jsx",
  "web/src/dev-workbench/components/DevWorkCenterDesign.test.mjs",
  "web/src/dev-workbench/config/devWorkCenterDesign.mjs",
  "web/src/dev-workbench/config/devWorkCenterDesign.test.mjs",
  "web/src/dev-workbench/styles/dev-work-center-design.css",
  "web/scripts/style-l1/devWorkCenterDesignScenarios.mjs",
  "web/src/erp/components/business-visualizations/ProgressCompactContent.jsx",
  "web/src/erp/components/master-data/ProductIdentity.jsx",
  "web/src/erp/components/workflow/WorkflowTaskIdentity.jsx",
  "web/src/erp/components/media/ProductAttachmentThumbnail.jsx",
  "web/src/erp/components/workflow/WorkflowTaskCopy.jsx",
  "web/src/erp/components/workflow/WorkflowTaskTiming.jsx",
  "web/src/erp/utils/workflowTaskIdentity.mjs",
  "web/src/erp/utils/workflowTaskTiming.mjs",
  "web/src/erp/utils/businessProgress.mjs",
]);
const DEV_DESKTOP_SCENARIOS = Object.freeze([
  "dev-workbench-action-placement-desktop-light",
  "dev-drill-recovery-desktop-light",
  "dev-flow-state-observatory-desktop-light",
  "dev-flow-explorer-navigation-desktop",
  "dev-flow-explorer-reading-desktop",
  "dev-flow-explorer-overview-lanes-desktop",
  "dev-flow-explorer-production-routing",
  "dev-diagram-geometry",
  "dev-flow-explorer-dense-fit",
  "dev-flow-explorer-export-desktop",
  "dev-business-chain-navigation-desktop",
  "dev-page-task-handling-desktop-light",
  "dev-quality-gates-desktop-light",
  "dev-version-center-tabs-pagination-desktop",
  "dev-page-product-engineering-desktop-light",
  "dev-page-development-resources-desktop-light",
  "dev-page-integration-desktop-light",
  "dev-page-quality-desktop-light",
  "dev-page-delivery-desktop-light",
  "dev-page-product-core-desktop-light",
  "dev-page-permission-relationships-desktop-light",
  "dev-page-docs-desktop-light",
  "dev-page-ui-design-desktop-light",
  "dev-page-testing-desktop-light",
  "dev-pressure-desktop",
  GROWTH_VALIDATION_SCENARIO,
  "dev-page-customer-config-desktop-light",
  "dev-page-database-migration-desktop-light",
]);
const SCHEMA_DOCS_TEST = "scripts/qa/schema-docs.test.mjs";
const PUBLIC_CONTRACTS_TEST = "scripts/gen-public-contracts.test.mjs";
const PUBLIC_STATUS_COVERAGE_TEST = "web/src/erp/utils/businessStatusCoverage.test.mjs";
const PUBLIC_CONTRACT_SOURCE = /^server\/(?:cmd\/public-contracts\/|internal\/(?:core\/(?:status\/|value\/numeric\.go$)|biz\/(?:rbac|workflow_metadata|workflow_task_catalog|business_attachment|finance_payment|process_runtime|inventory_operation|purchase_rejection_disposition|engineering_material_request|production_wip|production_exception_decision|operational_fact|outsourcing_order|production_order|admin_password)\.(?:go|json)$|server\/template_pdf(?:_security)?\.go$))/u;
const RPC_TRANSPORT_SOURCE = /^server\/api\/jsonrpc\/v1\/jsonrpc(?:\.proto|\.pb\.go|_http\.pb\.go|\.swagger\.json)$/u;
const PRIVATE_SOURCE_EXTENSIONS = new Set([
  ".doc",
  ".docx",
  ".jpeg",
  ".jpg",
  ".pdf",
  ".png",
  ".xls",
  ".xlsx",
]);
const PHASE_LABEL_TEXT_EXTENSIONS = new Set([
  "",
  ".css",
  ".go",
  ".html",
  ".js",
  ".json",
  ".jsx",
  ".md",
  ".mjs",
  ".sh",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);

const CONSISTENCY_SOURCES = new Set([
  ...BUSINESS_RULES.filter((entry) => entry.category === "consistency").flatMap(
    (entry) =>
      entry.tests.flatMap((target) => [
        target.file,
        target.file.replace(
          /(?:_test\.go|\.test\.mjs)$/u,
          target.file.endsWith(".go") ? ".go" : ".mjs",
        ),
      ]),
  ),
  "web/src/erp/utils/xlsxWorkbook.mjs",
  "web/src/erp/utils/sourceOrderParams.mjs",
  "web/src/erp/utils/materialPurchaseContractEditor.mjs",
  "web/src/erp/data/processingContractTemplate.mjs",
  "web/src/erp/components/print/MaterialPurchaseContractPaper.jsx",
  "web/src/erp/components/print/ProcessingContractPaper.jsx",
  "web/src/erp/components/shipments/ShipmentEditor.jsx",
  "server/internal/data/purchase_receipt_repo.go",
  "server/internal/data/purchase_return_repo.go",
  "server/internal/data/operational_fact_shipment_repo.go",
  "server/internal/data/engineering_material_request_repo.go",
  "server/internal/biz/operational_fact.go",
  "server/internal/biz/operational_fact_finance.go",
  "server/internal/biz/operational_fact_normalize.go",
  "server/internal/biz/operational_fact_outsourcing.go",
  "server/internal/biz/operational_fact_production.go",
  "server/internal/biz/operational_fact_reservation.go",
  "server/internal/biz/operational_fact_shipment.go",
  "server/internal/biz/purchase_return.go",
  "server/internal/data/model/schema/purchase_order_item.go",
  "server/internal/data/model/schema/shipment.go",
  "scripts/qa/lib/business-consistency-evidence.mjs",
]);
const FIXED_COMMANDS = {
  consistency: command(
    "business-consistency",
    "T4",
    "业务数据一致性专项",
    "node",
    ["scripts/qa/business-data-consistency.mjs"],
  ),
  diff: command("diff-check", "T0", "检查当前 diff 格式", "git", [
    "--no-optional-locks",
    "-c",
    "diff.autoRefreshIndex=false",
    "diff",
    "--check",
  ]),
  docs: command(
    "docs-inventory",
    "T1",
    "检查长期文档登记、链接与阅读入口",
    "node",
    [
      "scripts/qa/run-test-gate.mjs",
      "--kind",
      "node",
      "--label",
      "docs-affected",
      "--",
      "node",
      "--test",
      "scripts/qa/docs-inventory.test.mjs",
    ],
  ),
  skillHealth: command(
    "skill-health",
    "T1",
    "检查项目 skill 结构、metadata、索引和引用",
    "node",
    ["scripts/qa/skill-health.mjs"],
  ),
  dbGuard: command("db-guard", "T2", "检查 schema 与 migration 同步", "bash", [
    "scripts/qa/db-guard.sh",
  ]),
  publicContracts: command(
    "public-contracts-sync", "T3", "只读检查公共契约生成同步", "node",
    ["scripts/gen-public-contracts.mjs", "--check"],
  ),
  publicContractConsumers: command(
    "public-contract-consumers", "T3", "检查公共契约消费者引用", "node",
    ["scripts/qa/public-contract-consumers.mjs"],
  ),
  publicContractExamples: command(
    "public-contract-examples", "T3", "核对已登记接口文档样例的实际执行结果", "node",
    ["scripts/gen-public-contracts.mjs", "--verify-examples"],
  ),
  serverUnitPolicy: command(
    "server-unit-policy", "T3", "检查共享标准单位目录", "go",
    ["test", "-count=1", "./internal/unitpolicy"], "server",
  ),
  migrationContracts: command(
    "migration-contracts",
    "T2",
    "检查当前工作区的迁移链路合同",
    "make",
    ["migrate_check"],
    "server",
  ),
  serverData: command(
    "server-data",
    "T2",
    "运行数据层测试",
    "go",
    ["test", "-count=1", "./internal/data/..."],
    "server",
  ),
  serverDomain: command(
    "server-domain",
    "T3",
    "运行领域、usecase 与 repo 测试",
    "go",
    [
      "test",
      "-count=1",
      "./internal/core/...",
      "./internal/biz",
      "./internal/data",
    ],
    "server",
  ),
  serverApi: command(
    "server-api",
    "T4",
    "运行领域、repo、JSON-RPC 与服务端合同测试",
    "go",
    [
      "test",
      "-count=1",
      "./internal/core/...",
      "./internal/biz",
      "./internal/data",
      "./internal/service",
      "./internal/server",
    ],
    "server",
  ),
  serverAll: command(
    "server-all",
    "T4",
    "运行全部服务端测试",
    "go",
    ["test", "-count=1", "./..."],
    "server",
  ),
  webLint: command("web-lint", "T5", "运行前端 lint", "pnpm", [
    "--dir",
    "web",
    "lint",
  ]),
  webCss: command("web-css", "T5", "运行前端 CSS 检查", "pnpm", [
    "--dir",
    "web",
    "css",
  ]),
  webTest: command("web-test", "T5", "运行前端单元与合同测试", "pnpm", [
    "--dir",
    "web",
    "test",
  ]),
  webBuild: command("web-build", "T5", "运行前端生产构建", "pnpm", [
    "--dir",
    "web",
    "build",
  ]),
  webProductionBoundary: command(
    "web-production-boundary",
    "T5",
    "检查生产构建产物不含 DEV 或私密标记",
    "node",
    ["scripts/qa/dev-workbench-production-boundary.mjs"],
  ),
  webDependencyAudit: command(
    "web-dependency-audit",
    "T5",
    "检查前端生产依赖高危与严重漏洞",
    "node",
    ["scripts/qa/pnpm-audit-retry.mjs"],
  ),
  pgTest: command(
    CRITICAL_POSTGRES_COMMAND,
    "T7",
    "在一次性数据库中执行迁移、关键事务和并发检查并核对清理",
    "node",
    ["scripts/qa/disposable-database-runner.mjs", "--profile", "ci", "--workflow", "critical-postgres"],
  ),
  full: command(
    "full",
    LOCAL_FULL_SCOPE,
    "运行推送前全量质量门禁并生成脱敏回执",
    "node",
    ["scripts/qa/run-gate-with-receipt.mjs", "--gate", "full"],
  ),
};

function command(id, scope, label, bin, args, cwd = ".") {
  return { id, scope, label, bin, args, cwd };
}

function normalizeFile(file) {
  const normalized = path.posix.normalize(
    String(file || "")
      .trim()
      .replaceAll("\\", "/")
      .replace(/^\.\//u, ""),
  );
  if (
    normalized === ".." ||
    normalized.startsWith("../") ||
    path.posix.isAbsolute(normalized) ||
    /^[A-Za-z]:\//u.test(normalized)
  ) {
    throw new Error(`path must stay inside the repository: ${file}`);
  }
  return normalized === "." ? "" : normalized;
}

function uniqueSorted(values) {
  return [...new Set([...values].map(normalizeFile).filter(Boolean))].sort();
}

function isAffectedScope(scope) {
  return AFFECTED_SCOPE_ORDER.includes(scope);
}

function commandScopeOrder(scope) {
  return scope === LOCAL_FULL_SCOPE
    ? AFFECTED_SCOPE_ORDER.length
    : AFFECTED_SCOPE_ORDER.indexOf(scope);
}

function scopeLabel(scope) {
  return scope === LOCAL_FULL_SCOPE ? "本地完整门禁" : scope;
}

function addReason(state, id, reason) {
  if (!state.reasons.has(id)) {
    state.reasons.set(id, new Set());
  }
  state.reasons.get(id).add(reason);
}

function addFixed(state, key, reason) {
  const selected = FIXED_COMMANDS[key];
  state.commands.set(selected.id, selected);
  addReason(state, selected.id, reason);
  if (isAffectedScope(selected.scope)) {
    state.affectedScopes.add(selected.scope);
  }
}

// Keep the short pre-push selection for suites split by responsibility.
// Do not expand it to every transitive importer or source reader.
const SPLIT_ERP_TESTS = new Map([
  ["web/src/erp/utils/masterDataOrderView.mjs", [
    "utils/masterDataParams", "utils/orderFieldBindings", "utils/outsourcingOrderSubject",
    "utils/purchaseOrderPrintSnapshots", "utils/purchaseOrderSources", "utils/salesOrderCustomer",
    "utils/salesOrderProduct", "utils/sourceOrderParams",
  ]],
  ["web/src/erp/api/workflowApi.mjs", ["api/workflowTrackingApi", "api/workflowWorkbenchApi", "api/workflowMutationApi", "qa/workflowActionBoundary"]],
  ["web/src/erp/api/customerConfigApi.mjs", ["api/customerConfigExceptions"]],
  ["web/src/erp/api/masterDataOrderApi.mjs", ["utils/sourceDocumentPagination", "qa/sourceDocumentBoundary"]],
  ["web/src/erp/api/operationalFactApi.mjs", ["qa/sourceDocumentBoundary"]],
  ["web/src/erp/api/purchaseApi.mjs", ["qa/sourceDocumentBoundary"]],
  ["web/src/erp/api/inventoryApi.mjs", ["qa/sourceDocumentBoundary"]],
  ["web/src/erp/utils/adminProfileSync.mjs", ["utils/adminProfileProjection", "utils/adminProfileRuntime", "utils/adminProfileAccess", "utils/adminProfileNavigation", "utils/adminProfileLayoutContract"]],
  ["web/src/erp/utils/workflowTaskMutation.mjs", ["utils/workflowTaskMutationContract", "qa/workflowActionBoundary"]],
  ["web/src/erp/mobile/hooks/useMobileRoleTaskActions.js", ["mobile/hooks/useMobileRoleTaskRetry", "mobile/hooks/useMobileRoleTaskScope", "mobile/hooks/mobileTaskPageContract"]],
  ["web/src/erp/pages/ProductionOrdersPage.jsx", ["pages/ProductionOrdersPage.behavior"]],
]);

// Only these focused fixtures follow their consumers in the short check.
// Global loaders and unrelated source readers stay in the development plan.
const ERP_TEST_FIXTURES = new Set([
  "web/scripts/test/workflowApiFixture.mjs",
  "web/scripts/test/mobileTaskActionHarness.mjs",
  "web/scripts/test/rpcPageContract.mjs",
  "web/scripts/test/workflowHookHarness.mjs",
  "web/scripts/test/rpcApiTestHarness.mjs",
]);

function siblingTestCandidates(file) {
  if (!/\.(?:js|jsx|mjs)$/u.test(file) || file.endsWith(".test.mjs")) {
    return [];
  }
  const designer = "web/src/dev-workbench/components/flow-state/BusinessChainDesigner";
  if (file === `${designer}.jsx` || file === "web/scripts/test/businessChainDesignerRuntime.mjs") {
    return [`${designer}.test.mjs`, `${designer}Routes.test.mjs`];
  }
  const suites = SPLIT_ERP_TESTS.get(file);
  return [
    file.replace(/\.(?:js|jsx|mjs)$/u, ".test.mjs"),
    ...(suites || []).map((name) => `web/src/erp/${name}.test.mjs`),
  ];
}

function listTests(root, relativeDirectory) {
  const absoluteDirectory = path.join(root, relativeDirectory);
  if (!fs.existsSync(absoluteDirectory)) {
    return [];
  }
  return fs
    .readdirSync(absoluteDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".test.mjs"))
    .map((entry) => `${relativeDirectory}/${entry.name}`)
    .sort();
}

function createWebTestSelector(root) {
  const sources = new Map();
  const importers = new Map();
  const opaqueReaders = new Set();
  const extensions = [
    "",
    ".mjs",
    ".js",
    ".jsx",
    ".css",
    "/index.mjs",
    "/index.js",
    "/index.jsx",
  ];

  function readDirectory(directory) {
    if (!fs.existsSync(path.join(root, directory))) return;
    for (const entry of fs.readdirSync(path.join(root, directory), {
      withFileTypes: true,
    })) {
      if (
        entry.isSymbolicLink() ||
        entry.name.startsWith(".") ||
        entry.name === "node_modules" ||
        entry.name === "output"
      )
        continue;
      const file = `${directory}/${entry.name}`;
      if (entry.isDirectory()) readDirectory(file);
      else if (/\.(?:mjs|js|jsx|css)$/u.test(file)) {
        sources.set(file, fs.readFileSync(path.join(root, file), "utf8"));
      }
    }
  }

  for (const directory of ["web/src", "web/scripts", "web/dev-server"])
    readDirectory(directory);
  for (const [file, source] of sources) {
    // Include literal source reads as well as imports. Extra matches only widen
    // the plan; filesystem readers and dynamic imports remain conservative.
    for (const match of source.matchAll(
      /(["'`])((?:\.\.?\/|@\/|web\/|src\/)[^"'`\r\n]+)\1/gu,
    )) {
      const reference = match[2].split(/[?#]/u)[0];
      if (reference.includes("${")) continue;
      const base = reference.startsWith("@/")
        ? `web/src/${reference.slice(2)}`
        : reference.startsWith("web/")
          ? reference
          : reference.startsWith("src/")
            ? `web/${reference}`
            : path.posix.join(path.posix.dirname(file), reference);
      for (const extension of extensions) {
        const dependency = path.posix.normalize(`${base}${extension}`);
        // 保留仍然指向已删除夹具的引用，避免删除时恰好漏选其消费者。
        if (!sources.has(dependency) && !ERP_TEST_FIXTURES.has(dependency)) continue;
        if (!importers.has(dependency)) importers.set(dependency, new Set());
        importers.get(dependency).add(file);
      }
    }
    if (
      /["'](?:node:)?fs(?:\/promises)?["']/u.test(source) ||
      /\bimport\s*\(\s*(?!["'])[^\s)]/u.test(source) ||
      /import\.meta\.glob/u.test(source)
    )
      opaqueReaders.add(file);
  }

  function relatedTests(seeds) {
    const seen = new Set(seeds);
    const queue = [...seen];
    for (const file of queue) {
      for (const importer of importers.get(file) || []) {
        if (seen.has(importer)) continue;
        seen.add(importer);
        queue.push(importer);
      }
    }
    return [...seen].filter(
      (file) => file.endsWith(".test.mjs") && sources.has(file),
    );
  }

  const readerTests = relatedTests(opaqueReaders);
  return (file, { includeOpaqueReaders = true } = {}) => {
    const related = relatedTests([
      file,
      ...siblingTestCandidates(file).filter((candidate) =>
        sources.has(candidate),
      ),
    ]);
    // A global source scanner alone cannot establish coverage of a new page.
    return related.length > 0
      ? uniqueSorted([...related, ...(includeOpaqueReaders ? readerTests : [])])
      : [];
  };
}

function addNodeTests(state, files, reason, scope) {
  const normalized = uniqueSorted(files);
  if (normalized.length === 0) {
    return;
  }
  const rawId = `node-tests:${normalized.join(",")}`;
  const id =
    rawId.length <= 100
      ? rawId
      : `node-tests:sha256:${createHash("sha256")
          .update(normalized.join("\0"), "utf8")
          .digest("hex")
          .slice(0, 24)}`;
  const commandScope =
    scope || (normalized.some((file) => file.startsWith("web/")) ? "T5" : "T1");
  state.commands.set(
    id,
    command(id, commandScope, "运行直接关联的 Node 测试", "node", [
      "scripts/qa/run-test-gate.mjs",
      "--kind",
      "node",
      "--label",
      "affected-direct",
      "--",
      "node",
      "--test",
      ...(normalized.some((file) => file.startsWith("scripts/deploy/"))
        ? ["--test-concurrency=1"]
        : []),
      ...normalized,
    ]),
  );
  addReason(state, id, reason);
  state.affectedScopes.add(commandScope);
  return id;
}

function selectPrePushNodeTests(changedFiles, commands, directTests, fixtureTests, root) {
  const fastTests = new Set(NODE_TEST_GROUPS.fast);
  const namedTests = new Set(
    changedFiles.flatMap((file) => [file, ...siblingTestCandidates(file)]),
  );
  const candidates = new Set([
    ...directTests,
    ...[...commands.values()]
      .filter((selected) => selected.id.startsWith("node-tests:"))
      .flatMap((selected) =>
        selected.args.filter((arg) => arg.endsWith(".test.mjs")),
      ),
  ]);
  // The GitLab contract only reads repository files, despite its release group.
  const selected = new Set(
    [...candidates].filter(
      (file) =>
        fastTests.has(file) ||
        file === GITLAB_CI_TEST ||
        fixtureTests.has(file) ||
        ((file.startsWith("web/src/") || file.startsWith("web/scripts/test/")) && namedTests.has(file)),
    ),
  );
  if (changedFiles.some(isSceneMappingInput)) {
    for (const suite of SCENE_MAPPING_TESTS) selected.add(suite);
  }
  if (changedFiles.some((file) =>
    /^web\/scripts\/styleL1(?:\.test)?\.mjs$/u.test(file) ||
    /^web\/scripts\/style-l1\/(?:previewColdStart|browserResources|adminRpcMocks|taskCalendarScenarios)\.mjs$/u.test(file) ||
    file === "scripts/qa/ci-quality-stage-lane.mjs" || file === "scripts/qa/lib/browser-evidence.mjs"
  )) {
    selected.add("web/scripts/styleL1.test.mjs");
  }
  if (changedFiles.some((file) => /^(?:scripts\/qa\/lib\/browser-evidence|web\/scripts\/style-l1\/pageLayoutWorkbench)\.mjs$/u.test(file))) {
    selected.add("scripts/qa/ci-quality-stage-lane.test.mjs");
    selected.add("scripts/qa/ci-quality-aggregate.test.mjs");
  }
  if (changedFiles.some((file) => isDiagramInput(file, root))) selected.add(DIAGRAM_TEST);
  if (changedFiles.some(isReceiptDocumentInput)) {
    for (const suite of RECEIPT_DOCUMENT_TESTS) selected.add(suite);
  }
  if (changedFiles.some(isSourceProbeInput)) selected.add("scripts/qa/source-probes.test.mjs");
  if (changedFiles.some((file) => file.endsWith(".md") || WORKBENCH_DOCUMENT_SOURCES.has(file))) {
    selected.add("scripts/qa/docs-inventory.test.mjs");
  }
  if (changedFiles.some((file) =>
    /^web\/src\/erp\/(?:config\/(?:businessHandbook|businessUsabilityCatalog|businessModules|engineeringMaterialHelp|roleHelpContent)|utils\/businessHandbookExport)/u.test(file) ||
    file.startsWith("docs/manuals/") ||
    file === "web/src/common/components/navigation/directory.css" ||
    file.startsWith("scripts/docs/project-manuals")
  )) {
    selected.add("scripts/docs/project-manuals.test.mjs");
  }
  if (
    changedFiles.some(
      (file) =>
        /^web\/src\/.*\.(?:js|jsx|mjs|css)$/u.test(file) ||
        /^web\/vite.*\.mjs$/u.test(file),
    )
  ) {
    selected.add("scripts/qa/dev-workbench-boundary.test.mjs");
  }
  if (changedFiles.includes("scripts/qa/ci-pnpm-install.sh")) {
    selected.add("scripts/qa/ci-quality-shard.test.mjs");
  }
  if (
    changedFiles.some(
      (file) =>
        file === ".gitlab-ci.yml" ||
        file === "scripts/qa/ci-pnpm-install.sh" ||
        /^scripts\/qa\/ci-.*\.mjs$/u.test(file) ||
        /^scripts\/qa\/(?:node-test-groups|gate-profiles)\.mjs$/u.test(file) ||
        /^scripts\/qa\/(?:fast|full|strict)\.sh$/u.test(file) ||
        (file.startsWith("server/deploy/gitlab/") && !file.endsWith(".md")),
    )
  ) {
    selected.add(GITLAB_CI_TEST);
    selected.add("scripts/qa/ci-job-guide.test.mjs");
    selected.add("web/dev-server/devCiTopology.test.mjs");
    selected.add("web/src/dev-workbench/config/devCiJobs.test.mjs");
  }
  if (changedFiles.some((file) => [
    "web/.stylelintrc",
    "web/scripts/stylelint/styleBoundaries.mjs",
    "web/scripts/stylelint/controlLayoutSyntax.mjs",
    "web/scripts/style-l1/pageAssertions.mjs",
    "web/scripts/style-l1/viewportWidth.mjs",
    "web/src/dev-workbench/config/devCiStyleExamples.mjs",
    "web/dev-server/devCiTopology.mjs",
  ].includes(file))) {
    selected.add("web/src/dev-workbench/config/devCiJobs.test.mjs");
  }
  return uniqueSorted([...selected]);
}

// 仅 Git 确认的删除可跳过。改名后重建的旧路径、拼错或不可读的目标仍须检查。
function removedScript(state, file) {
  if (fs.lstatSync(path.join(state.root, file), { throwIfNoEntry: false })) return false;
  if (!fs.existsSync(path.join(state.root, ".git"))) return false;
  state.deleted ??= new Set(collectChangedFiles({ root: state.root, base: state.base, diffFilter: "D" }));
  return state.deleted.has(file);
}

function addSyntaxCheck(state, file) {
  if (removedScript(state, file)) return;
  const id = `node-check:${file}`;
  state.commands.set(
    id,
    command(id, "T0", `检查 ${file} 语法`, "node", ["--check", file]),
  );
  addReason(state, id, file);
}

function addShellCheck(state, file) {
  if (removedScript(state, file)) return;
  const id = `bash-n:${file}`;
  state.commands.set(
    id,
    command(id, "T0", `检查 ${file} shell 语法`, "bash", ["-n", file]),
  );
  addReason(state, id, file);
}

function addAffectedPhaseLabelCheck(state, files) {
  if (files.length === 0) return;
  const id = "phase-labels:affected";
  state.commands.set(
    id,
    command(id, "T0", "检查本次变更文件的阶段与模块版本命名", "node", [
      "scripts/qa/phase-label-boundaries.mjs",
      ...files,
    ]),
  );
  for (const file of files) addReason(state, id, file);
}

function addFollowUp(state, id, scope, text, reason) {
  if (!state.followUps.has(id)) {
    state.followUps.set(id, {
      id,
      scope,
      texts: new Set(),
      reasons: new Set(),
    });
  }
  const followUp = state.followUps.get(id);
  followUp.texts.add(text);
  followUp.reasons.add(reason);
  state.affectedScopes.add(scope);
}

function isDocumentation(file) {
  return (
    file.endsWith(".md") ||
    file === "AGENTS.md" ||
    file === "progress.md" ||
    file.startsWith(".agents/skills/")
  );
}

const WORKBENCH_DOCUMENT_SOURCES = new Set([
  "web/src/dev-workbench/config/devBusinessChainStepContracts.mjs",
  "web/src/dev-workbench/config/devBusinessChainCatalog.mjs",
  "web/src/erp/config/businessUsabilityCatalog.mjs",
  "web/src/erp/config/engineeringMaterialHelp.mjs",
  "scripts/qa/lib/business-rule-catalog.mjs",
  "scripts/docs/workbench-documents.mjs",
  "scripts/docs/document-sync.mjs",
  "scripts/docs/document-contracts.mjs",
  "scripts/docs/check-document-sync.mjs",
  "scripts/docs/document-baselines.json",
  "web/vite.docs.mjs",
]);

function isPhaseLabelGovernedPath(file) {
  if (
    file === ".gitleaksignore" ||
    file === "progress.md" ||
    file === "docs/文档清单.md" ||
    file === "scripts/qa/phase-label-boundaries.mjs" ||
    file.startsWith("docs/customers/yoyoosun/raw-source-files/") ||
    file.startsWith("output/") ||
    file.startsWith("server/internal/data/model/ent/")
  ) {
    return false;
  }
  return PHASE_LABEL_TEXT_EXTENSIONS.has(path.posix.extname(file));
}

const SPLIT_LAYOUT_SOURCE = /^web\/src\/common\/components\/layout\/(?:SplitLayout\.jsx|splitLayout\.css)$/u;
const DIRECTORY_COMPONENT_SOURCE = /^web\/src\/common\/components\/navigation\/(?:Directory\.jsx|directory\.css|useDirectoryExpansion\.js)$/u;

function touchesConnectionDiagrams(file) {
  return file === "docs/architecture/业务节点驱动规范.md" ||
    file === "docs/design/可视化表达规范.md" ||
    /^web\/src\/dev-workbench\/(?:config\/devBusinessConnectionRule(?:s|Source)\.mjs|components\/flow-state\/(?:BusinessConnection(?:Diagram|Rules)\.jsx|businessConnectionRules\.css|BusinessChainLegend\.jsx))$/u.test(file);
}

function isDevPageGovernancePath(file) {
  return (
    touchesConnectionDiagrams(file) ||
    SPLIT_LAYOUT_SOURCE.test(file) ||
    DIRECTORY_COMPONENT_SOURCE.test(file) ||
    /^web\/src\/dev-workbench\/(?:config\/dev(?:CiWorkflow|QualityGateGuide)\.mjs|components\/DevCiWorkflowGuide\.jsx)$/u.test(file) ||
    /^web\/src\/dev-workbench\/(?:components\/(?:DevControlStandards|DevProductImagePreviewExample|DevUIDirectoryExample)\.jsx|hooks\/useDirectoryReading\.js)$/u.test(file) ||
    /^web\/src\/dev-workbench\/config\/devBusiness(?:Composition|Modeling|Chain(?:Design|Exploration|Granularity|NodeCatalog|Map|Projection|Reading))[^/]*\.mjs$/u.test(file) ||
    (file.startsWith("web/") && GROWTH_VALIDATION_EVIDENCE_SOURCES.has(file)) ||
    /^web\/src\/dev-workbench\/(?:DevWorkbenchRoutes\.jsx|pages\/|styles\/)/u.test(
      file,
    ) ||
    /^web\/src\/dev-workbench\/(?:components\/Dev(?:EnvironmentEvidencePanel|PageHeader|PageNav|PipelineTimingPanel|PressurePanel|PressureDataset|ProductCoreRelations|ReadingNavigation|TaskNav)\.jsx|components\/flow-state\/FlowRuleTables\.jsx|config\/dev(?:BusinessUsability|ControlUsageLocations|CustomerConfig|DataPreparation|Delivery|Docs|FactLedgerCatalog|FinanceWorkbench|FlowActionRules|FlowState|Hub|Integration|Pressure|ProductCore|Prototypes|QualityGates|Routes|RuntimeRecovery|Testing|VersionCenter)[^/]*\.mjs)$/u.test(
      file,
    ) ||
    /^web\/scripts\/style-l1\/(?:scenarios|dev[A-Z][^/]*)\.mjs$/u.test(file)
  );
}

function isAgentPolicyHelper(file) {
  return file === "web/dev-server/codex-subagents.py" || file === "web/dev-server/gemini-delegation.py";
}

function isPrivilegedDevServerPath(file) {
  if (isAgentPolicyHelper(file)) return true;
  return /^web\/dev-server\/dev(?:CustomerImportDryRun|DataPreparation|DatabaseMigration|DeliveryBridge|QaTesting|QaPressureReports|QualityGate|ServerSecurity|SubagentPolicyPlugin)/u.test(
    file,
  );
}

function isDevQualityGateProviderBoundaryPath(file) {
  return [
    "scripts/deploy/gitlab-ci-evidence.mjs",
    "scripts/deploy/gitlab-release-cli.mjs",
    "web/dev-server/productChangeTrace.mjs",
    "web/dev-server/devQualityGatePlugin.mjs",
    "web/src/dev-workbench/config/devQualityGates.mjs",
    "web/src/dev-workbench/pages/DevQualityGatesPage.jsx",
  ].includes(file);
}

function devBrowserScenarioNames(file) {
  const growth = GROWTH_VALIDATION_EVIDENCE_SOURCES.has(file)
    ? [GROWTH_VALIDATION_SCENARIO]
    : [];
  const testingGuide = /(?:DevTesting(?:Page|ProcessMap|ProcessRoute|StrategyGuide|Walkthrough|BusinessChains)\.jsx|devTesting(?:BusinessChains|GuideScenarios)?\.mjs|devQualityGateGuide\.mjs|dev-testing-(?:strategy-guide|process-map|overview)\.css|自动化测试策略\.md)$/u.test(file)
    ? ["dev-testing-guide-minimal-desktop-light", "dev-page-testing-desktop-light"]
    : [];
  const relations = /devFulfillmentRelations|BusinessRelationFilters|BusinessActionRelations|businessRelations|devFlowViewContext|devFlowStateQuery|DevFlowStateObservatoryPage|FulfillmentSubflow|TaskFulfillmentGuide/u.test(file)
    ? ["dev-business-relations-desktop", "dev-finished-quality-responsibility"]
    : [];
  const chainNavigation = /DevFlowExplorer|devFlowExplorer|devBusinessChainNavigationScenarios|TaskFulfillmentGuide|devFlowViewContext|devFlowStateQuery|DevFlowStateObservatoryPage/u.test(file)
    ? ["dev-business-chain-navigation-desktop"]
    : [];
  const nodeLookup = /DevFlowNodeDirectory|BusinessNodeFlow|devFlowExplorerNavigation|BusinessChainDesignDetails|[Tt]askFulfillmentGuide|devBusinessChainNodeCatalog|devBusinessChainNavigationScenarios|devFlow(?:ViewContext|StateQuery)|DevFlowStateObservatoryPage/u.test(file)
    ? ["dev-business-node-lookup-desktop"]
    : [];
  const rules = /BusinessRules|business-rules|stateRules\.css|StateRulesView|FlowRuleTables|devFlowViewContext|devFlowState(?:Query|RulePresentation)|DevFlowStateObservatoryPage|devRoutes|devWorkspaceTools|DevWorkbenchRoutes|devRelationshipPerspectives|BusinessActionRelations|TaskFulfillmentGuide|FulfillmentChainCanvas/u.test(file)
    ? ["dev-business-rules-navigation-desktop", "dev-business-rules-context-return-desktop", "dev-business-rules-selection-recovery-desktop"]
    : [];
  const directory = [
    [/dev-workbench-shared\.css|DevUIDesignDocument|dev-ui-design\.css|devUIDesignDetailScenarios/u, "dev-ui-design-directory"],
    [/WorkbenchReadingViews/u, ["dev-node-archive-sections", "dev-model-review-configuration", "dev-flow-state-details-desktop-light"]],
    [/dev-workbench-(?:shared|pattern)\.css|WorkbenchPattern|DevProjectRelationships|DevRelationshipCatalog|DevPermissionRelationshipsPage|dev-(?:project-relationships|permission-relationships)\.css/u, "dev-workbench-reading-directory-states"],
    [/WorkbenchPattern|dev-workbench-pattern\.css/u, ["dev-data-preparation-workflow-desktop", "dev-data-preparation-4k", "dev-data-preparation-recheck"]],
    [/dev-workbench-shared\.css|DevFlowStateObservatoryPage|DevRPCContractReview|dev-(?:flow-state-observatory|rpc-contract-review)\.css/u, "dev-workbench-flow-and-contract-menus"],
    [/ManualGuidePage|useDirectoryReading|DevDocs(?:Page|Mindmap)|DevWorkspaceDocuments|DevWorkspaceDocumentNav|dev-docs\.css/u, "dev-workbench-document-and-guide-menus"],
    [/DevDocumentFigure\.jsx$|DevDocsPage\.jsx$|DevReadingNavigation\.jsx$|devWorkbenchDirectoryScenarios\.mjs$/u, "dev-document-reading-roundtrip"],
    [/DevIntegration(?:Architecture|Diagram|Page)\.jsx$|devIntegration(?:ArchitectureSvg|ChainDiagrams|ChainEvidence)|dev-integration-architecture\.css$|DevPageHeader\.jsx$|DevReadingNavigation\.jsx$|DataPreparationReport\.jsx$|DevQualityGatesPage\.jsx$|QualityGateRulesView\.jsx$|devWorkbenchDirectoryScenarios\.mjs$/u, "dev-workbench-contextual-reading-desktop"],
    [/DevDocs(?:Page|Mindmap)|devDocs\.mjs|dev-docs\.css|useDevDocumentReading|devWorkbenchDirectoryScenarios/u, "dev-document-directory-structure"],
    [/DevControlStandards|devControlUsageLocations|devSharedComponentScenarios|PageTabHierarchy/u, "dev-ui-erp-detail-tabs"],
    [/DevControlStandards|DevUIDirectoryExample|devControlUsageLocations|useDirectoryReading/u, "dev-ui-shared-component-catalog"],
    [/DevControlStandards|DevProductImagePreviewExample|devControlUsageLocations/u, "dev-ui-product-image-preview-example"],
    [/DevControlStandards|DevProductImagePreviewExample|devControlUsageLocations/u, "dev-ui-media-thumbnail-samples"],
    [/DevControlStandards|BusinessChainDesignPicker|DevUISingleControlExamples/u, "dev-ui-shared-control-ownership"],
    [/DevControlStandards|DevSharedComponentGuide|devSharedComponentScenarios|dev-ui-controls\.css/u, "dev-ui-component-directory-search"],
    [/StateRulesView|stateRules\.css/u, ["dev-mermaid-business-interaction", "dev-mermaid-state-rule-coverage", "dev-flow-action-rules-desktop-light"]],
    [/DevControlStandards|DevUIFeedbackGuide|devControlUsageLocations|devSharedComponentScenarios|dev-ui-(?:controls|feedback)\.css/u, "dev-ui-split-divider"],
    [/DevControlStandards|DevControlUsageTable|DevUI(?:Input|Feedback)Examples|DevSelectValueExample|devControlUsageLocations|dev-ui-controls\.css|devSample(?:Outline|Usage)Assertions/u, "dev-ui-component-usage-catalog"],
    [/DevControlStandards|DevControlUsageTable|devControlUsageLocations|dev-ui-controls\.css|devSample(?:Outline|Usage)Assertions/u, "dev-ui-sample-outline-rendering"],
    [/DevControlStandards|DevControlUsageTable|DevUI(?:Input|Feedback)Examples|devControlUsageLocations|dev-ui-controls\.css|devSample(?:Outline|Usage)Assertions|MobileBackToTop|SupplementalHelp/u, "dev-ui-sample-outline-narrow"],
    [/DevControlStandards|DevUISourceExamples|DevUISingleControlExamples|DevSharedComponentGuide|DevSelectValueExample|devControlUsageLocations|dev-ui-controls\.css|devSample(?:Outline|Usage)Assertions/u, "dev-ui-component-usage-variants"],
    [/DevUISourceExamples|DevUISingleControlExamples|DevUIInputExamples|RemoteReference(?:Select|Picker)Control|ClipboardCopyButton/u, "dev-ui-business-field-examples"],
    [/DevUIDesignDocument|DevUIDesignPage|devUIDesignReading|devUIDesignDetailScenarios/u, "dev-ui-design-formal-reading-search"],
    [/DevUIDesign(?:Document|Chapter|TaskFilterDemo|Page)|devUIDesign(?:Reading|DetailScenarios)|dev-ui-design\.css/u, "dev-ui-design-question-reading"],
    [/DevUIFeedbackGuide|DevUIDesignIllustrations|DevUIPageLayoutGuide|DevUIDesignCallouts|dev-ui-design(?:-callouts)?\.css|DevUISourceExamples|devUIDesignDetailScenarios/u, "dev-ui-design-reading-details"],
    [/DevUIPageLayoutGuide|DevUIDesignIllustrations|DevUIDesignCallouts|dev-ui-design(?:-callouts)?\.css|devUIDesignReading|devUIDesignDetailScenarios/u, "dev-ui-design-page-layout-map"],
    [/DevUIDesignPage|devWorkCenterDesignScenarios|slidingMotionAssertions/u, "dev-ui-design-work-center-reading"],
    [/revealChildInScrollContainer\.mjs/u, "dev-ui-design-directory"],
    [/revealChildInScrollContainer\.mjs/u, "dev-workbench-document-and-guide-menus"],
    [/revealChildInScrollContainer\.mjs/u, "dev-ui-shared-control-ownership"],
  ].flatMap(([pattern, scenario]) => pattern.test(file) ? [scenario] : []);
  if (SPLIT_LAYOUT_SOURCE.test(file)) directory.push(
    "dev-flow-explorer-scenes", "dev-ui-split-divider", "dev-workbench-reading-directory-states", "dev-infrastructure-desktop",
    "dev-ui-component-directory-search", "dev-page-development-resources-desktop-light",
    "dev-project-skills-guidance-desktop-light", "dev-workbench-contextual-reading-desktop",
    "dev-flow-explorer-navigation-desktop", "dev-ui-design-directory",
    "dev-testing-guide-minimal-desktop-light", "dev-delivery-workspace-views-desktop",
  );
  if (DIRECTORY_COMPONENT_SOURCE.test(file)) directory.push(
    "dev-ui-design-directory", "dev-workbench-reading-directory-states", "dev-workbench-flow-and-contract-menus",
    "dev-workbench-document-and-guide-menus", "dev-ui-shared-component-catalog", "dev-business-chain-design-mainline-desktop",
    "dev-quality-gates-desktop-light",
  );
  const qualityMenu = /devWorkspaceTools|devRoutes|DevTestingPage|DevTestingSourceCases|dev-business-rules\.css|DevChainScenarioMatrix|DevBusinessChainAuditPage|DataPreparationReport|DevQualityGatesPage|QualityGateRulesView|devQualityGateGuide/u.test(file)
    ? ["dev-quality-menu-navigation-desktop-light"]
    : [];
  if (/DevChainScenarioMatrix|dev-testing-overview\.css|dev-quality-workflow\.css/u.test(file)) {
    qualityMenu.push("dev-testing-report-layout-desktop-light");
  }
  if (/DevTestingSourceCases|devTestingOverview\.mjs|dev-business-rules\.css/u.test(file)) {
    qualityMenu.push("dev-testing-source-cases");
  }
  const staticGuidance = /[dD]evStaticGuidance|styles\/dev-workbench-density\.css$/u.test(file)
    ? ["dev-customer-config-workspace-desktop", "dev-database-migration-workspace-desktop"]
    : [];
  const flowScenes = /[Ss]ceneActionMapping|devBusinessCommandBindings|[Bb]usinessScenarioMap|devBusinessScenes|[Bb]usinessFlowProposal|BusinessFlowReceipt|ProductionCycleCase|PurchaseFlowReceipt|devFlowProposal|devProductionCycleEvidence|BusinessMapViewSwitch|DevFlowExplorerPage|devFlowExplorerScenarios/u.test(file)
    ? ["dev-flow-explorer-scenes"] : [];
  const stepLocation = /[Ss]ceneActionMapping|devBusinessCommandBindings|[Bb]usinessScenarioMap|devBusinessScenes|DevFlowExplorerPage|devFlowExplorerScenarios/u.test(file)
    ? ["dev-flow-explorer-step-location"] : [];
  const flowLinks = /devFlowStateQuery|DevFlowStateObservatoryPage|devBusinessChainScenarios|DevPageNav|devWorkspaceTools/u.test(file)
    ? ["dev-flow-state-invalid-links"] : [];
  const composition = /[Bb]usinessPathCheck|[Bb]usinessNodeFlow|devBusinessComposition|DevFlowNodeDirectory|devFlowExplorerScenarios|devBusinessChain(?:Design|Projection|Reading|Map)\.mjs/u.test(file)
    ? ["dev-flow-explorer-composition"] : [];
  const modeling = /BusinessMapVersions|BusinessMapViewSwitch|DevFlowNodeDirectory|BusinessNodeFlow|BusinessScenarioMap|[Dd]evFlowExplorer(?:Page|Navigation|Scenarios)/u.test(file)
    ? ["dev-business-modeling"] : [];
  const packagingContract = /devBusiness(?:Chain(?:Catalog|Granularity|NodeCatalog|StepContracts)|Scenes)|devFulfillmentRelations|devFlowExplorerScenarios/u.test(file)
    ? ["dev-production-packaging-contract"] : [];
  const related = [...growth, ...testingGuide, ...composition, ...modeling, ...packagingContract, ...flowScenes, ...stepLocation, ...flowLinks, ...relations, ...chainNavigation, ...nodeLookup, ...rules, ...directory, ...qualityMenu, ...staticGuidance];
  if (/DevIntegration(?:Architecture|Diagram|Sequence|ERD|SystemArchitecture)|devIntegration(?:Architecture|Chain|System|Legend|Diagram|Operations)|dev-integration-architecture|devDatabaseDictionary|devVisualizationScenarios/u.test(file)) {
    related.push("dev-specialist-diagram-legends");
  }
  if (touchesConnectionDiagrams(file)) {
    related.push("dev-visualization-standards-desktop", "dev-visualization-interactions", "dev-business-modeling", "dev-flow-explorer-single-chain-layer-focus");
  }
  if (/[Dd]evReceiptConsistency|dev-receipt-consistency|DevTestingPage|devTestingGuideScenarios|TaskSwimlanes|DecisionRulesView|devModeling/u.test(file)) {
    related.push("dev-receipt-consistency");
  }
  if (/devDecision(?:Catalog|Definitions|Requirements)|DecisionRulesView|DecisionRequirements|devModeling|devFlowActionRules|devFlowStateCatalog|devFinanceWorkbench|dev-modeling\.css/u.test(file)) {
    related.push("dev-business-rules-navigation-desktop", "dev-page-task-handling-desktop-light", "dev-visualization-interactions");
  }
  const mappings = [
    [/dev-workbench-shared\.css/u, ["dev-workbench-all-page-menus", "dev-workbench-document-and-guide-menus", "dev-ui-shared-component-catalog"]],
    [/BusinessChain(?:Design|Exploration|Granularity|NodeCatalog|NodeLibrary|Map|Reading|Employee|Export|EdgeLabel)|businessChain(?:Design|Export)|DevFlowExplorer|devFlowExplorer/u, ["dev-flow-explorer-export-desktop", "dev-flow-explorer-overview-lanes-desktop", "dev-flow-explorer-dense-fit", "dev-flow-explorer-production-routing", "dev-flow-explorer-approval-outlets", "dev-flow-explorer-reading-desktop", "dev-flow-explorer-navigation-desktop", "dev-business-chain-design-desktop", "dev-business-chain-design-fullscreen-desktop", "dev-business-chain-design-viewport-desktop", "dev-business-chain-design-mainline-desktop", "dev-business-chain-map-desktop", "dev-business-chain-map-fit-width-desktop"]],
    [/ProductCoreRelations|ReadingNavigation|dev-reading-navigation/u, ["dev-business-navigation-v42-desktop", "dev-page-product-core-desktop-light", "dev-business-chain-navigation-desktop", "dev-page-business-chain-audit-desktop-light", "dev-version-center-tabs-pagination-desktop"]],
    [/DevProductCoreCatalogReader|DevIntegrationArchitecture|DevWorkspaceDocumentNav|DevWorkspaceSearch|devWorkspaceDocumentViews/u, ["dev-workbench-catalog-reading-desktop"]],
    [/DeliveryWorkspace|devDeliveryWorkspaceScenarios/u, ["dev-delivery-task-navigation-desktop"]],
    [/DevPageNav|devDeliveryWorkspaceScenarios/u, ["dev-recovery-menu-navigation-desktop"]],
    [/BusinessMapViewSwitch/u, ["dev-workbench-tool-views-desktop", "dev-flow-explorer-navigation-desktop"]],
    [/CustomerChainReview|devCustomerChainReview|customerConfigAdminApi/u, ["dev-customer-chain-review"]],
    [/DevPageHeader|styles\/dev-workbench-(?:density|layout)\.css/u, ["dev-workbench-action-placement-desktop-light", "dev-workbench-density-desktop-light", "dev-workbench-all-page-menus", "dev-version-center-tabs-pagination-desktop", "dev-version-center-plan-lifecycle-desktop"]],
    [/components\/WorkbenchRecordList\.jsx$/u, ["dev-page-task-handling-desktop-light", "dev-page-integration-desktop-light", "dev-version-center-tabs-pagination-desktop"]],
    [/components\/WorkbenchObject\.jsx$/u, ["dev-infrastructure-desktop", "dev-testing-gitlab-entry-desktop-light", "dev-flow-state-details-desktop-light"]],
    [/TaskHandling|taskHandlingMatrix|devTaskHandling/u, ["dev-page-task-handling-desktop-light"]],
    [/FinanceRelationshipsView|FinanceRulesView|devFinanceWorkbench|financeWorkbench\.css/u, ["dev-finance-prototype-alignment", "dev-finance-rules-reading-desktop"]],
    [/DevFlowExplorerPage|BusinessChainDesignCanvas|devFlowExplorerNavigation|TaskFulfillmentGuide|devBusinessChain(?:Catalog|StepContracts|Verification|Audit)|DevBusinessChainAuditPage|devFlowStateQuery/u, ["dev-purchase-chain-verification"]],
    [/BusinessChainDesignDetails|DevFlowExplorerPage|BusinessChainDesignCanvas|PurchaseChainReceiptReadback|devPurchaseChainContracts/u, ["dev-purchase-receipt-readback"]],
    [
      /TaskFulfillmentGuide|FulfillmentChainCanvas|FulfillmentExceptionDetails|FulfillmentSubflow|devBusinessChainScenarios|fulfillmentChainAssertions/u,
      ["dev-business-chain-reading", "dev-order-role-flow-desktop", "dev-business-chain-navigation-desktop"],
    ],
    [
      /pages\/DevFlowStateObservatoryPage\.jsx$|styles\/dev-flow-state-observatory\.css$/u,
      ["dev-business-rules-navigation-desktop", "dev-flow-state-observatory-desktop-light"],
    ],
    [/DrillRecovery|drill-recovery/u, ["dev-drill-recovery-desktop-light"]],
    [
      /FlowState|BusinessChain|FactLedger|flow-state-observatory/u,
      ["dev-flow-state-observatory-desktop-light"],
    ],
    [/DevVerificationEvidence|devVerificationEvidence|dev-verification-evidence/u, ["dev-server-verification-layout-desktop-light"]],
    [/QualityGateContextStrip|QualityGateExecutionFlow|dev-quality-gates\.css/u, ["dev-quality-gates-local-diagnostics-desktop-light", "dev-quality-gates-desktop-light"]],
    [/DevCiWorkflowGuide|devCiWorkflow|devQualityGateGuide/u, ["dev-quality-gates-desktop-light", "dev-quality-gates-rules-desktop-light", "dev-version-center-tabs-pagination-desktop"]],
    [/QualityGateRules|dev-quality-guide/u, ["dev-quality-gates-rules-desktop-light"]],
    [/devQualityGateLayoutScenarios/u, ["dev-quality-gates-layout-desktop-light", "dev-quality-gates-local-diagnostics-desktop-light"]],
    [/QualityGateGovernanceViews|QualityGateEvidenceCharts|QualityGateRunView|DevQualityGatesPage/u, ["dev-quality-gates-layout-desktop-light", "dev-quality-gates-desktop-light", "dev-quality-gates-local-diagnostics-desktop-light", "dev-quality-gates-rules-desktop-light"]],
    [/devWorkspaceTools|DevWorkspaceSearch|devWorkbenchRecent|DeliveryWorkspace|DevWorkbenchRoutes|DevPageNav/u, ["dev-workbench-tool-views-desktop", "dev-page-product-engineering-desktop-light", "dev-page-product-core-desktop-light"]],
    [/DevProjectSkills|devProjectSkills|dev-project-skills/u, ["dev-project-skills-guidance-desktop-light"]],
    [/DevVisualization|devVisualization|dev-visualization|DevFigure|devFigureUsage|DevInteractionExamples|devWorkspaceDocumentViews/u, ["dev-visualization-standards-desktop", "dev-visualization-interactions"]],
    [/DataPreparationReport|devDataPreparation|data-preparation(?:\/|\.css)/u, ["dev-data-preparation-workflow-desktop", "dev-data-preparation-4k", "dev-data-preparation-recheck", "dev-quality-menu-navigation-desktop-light", "dev-workbench-contextual-reading-desktop"]],
    [/flow-state\/(?:FactsView|RuntimeView|StateRulesView)/u, ["dev-flow-state-details-desktop-light", "dev-flow-state-invalid-links", "dev-flow-rules-complete"]],
    [/devFlowActionRules|flow-state\/FlowRuleTables/u, ["dev-flow-rules-complete", "dev-flow-action-rules-desktop-light", "dev-material-lifecycle-bom-references-desktop", "dev-business-rules-selection-recovery-desktop"]],
    [/QualityGate|quality-gates/u, ["dev-quality-gates-desktop-light"]],
    [
      /VersionCenter|version-center|pages\/delivery\/version|devDelivery(?:\.mjs|BridgePlugin|PlanLifecycle)|delivery-plan-lifecycle/u,
      ["dev-version-center-overview-evidence-desktop", "dev-version-center-release-evidence-desktop", "dev-version-center-tabs-pagination-desktop", "dev-version-center-plan-lifecycle-desktop"],
    ],
    [/DevProductCoreTrace|DevProductCoreChanges|devProductCoreChangeRecords|productChangeTrace|devProductChangeRecordsPlugin/u, ["dev-business-navigation-v42-desktop"]],
    [/ProductCore(?:Changes|ChangeRecords|ChangeApi|DecisionDiff|DraftScenarios)|product-core-changes/u, ["dev-product-core-change-drafts"]],
    [/ProductCore|product-core/u, ["dev-page-product-core-desktop-light"]],
    [/DevIntegration|devIntegration|dev-integration/u, ["dev-page-integration-desktop-light"]],
    [/[dD]evSystemArchitecture|DevProjectRelationships|DevRelationship(?:Canvas|Catalog|Reading)|DevWorkbenchAreaPage|devProjectGraphLayout|dev-project-relationships\.css|useDiagramPan/u, ["dev-page-development-resources-desktop-light"]],
    [/DevProjectGraphView|devProjectGraph(?:\.test)?\.mjs|devRelationshipPerspectives/u, ["dev-page-development-resources-desktop-light", "dev-page-integration-desktop-light"]],
    [
      /PermissionRelationship|permissionRelationship|DevPermissionNavigation|permission-relationships/u,
      ["dev-page-permission-relationships-desktop-light", "permission-relationship-empty-module-desktop", "permission-relationship-consistency-desktop", "permission-relationship-mermaid-tools-desktop", "permission-relationship-responsibilities-desktop", "permission-role-entrypoints-desktop", "permission-account-role-choice-desktop", "permission-duty-entrypoints-desktop"],
    ],
    [/DevRoleResponsibilityGraph|devRoleResponsibilities/u, ["permission-relationship-responsibilities-desktop", "permission-duty-entrypoints-desktop"]],
    [/RoleResponsibilit|roleResponsibilit|RolePermissionPolicy|rolePermissionPolicy|role-permission-policy|usePermissionRoleSettings|usePermissionFullscreen/u,
      ["role-responsibilities-desktop", "role-responsibilities-mobile-dark", "role-policy-desktop", "role-policy-mobile-dark", "role-policy-explicit-repair", "permission-center-fullscreen-short-dark"]],
    [/DevDocs|devDocs|dev-docs/u, ["dev-page-docs-desktop-light"]],
    [/DevERPDesignPreview|devERPDesignPreview|erpDesignPreviewPage|erp-preview\/|devUIDesignNavigation/u, ["dev-erp-design-preview-desktop", "dev-erp-design-preview-mobile", "dev-erp-design-preview-login", "dev-erp-design-preview-links"]],
    [/DevUIDesignPage|dev-ui-design\.css|devUIDesignDetailScenarios/u, ["dev-page-ui-design-desktop-light", "dev-control-standards", "dev-ui-design-lazy-views", "dev-erp-design-preview-desktop", "dev-erp-design-preview-links"]],
    [/UIDesign|ui-design/u, ["dev-page-ui-design-desktop-light"]],
    [/DevPressure|devPressure|dev-pressure/u, ["dev-pressure-desktop"]],
    [
      /DevTesting|devTesting/u,
      ["dev-page-testing-desktop-light", "dev-pressure-desktop"],
    ],
    [
      /DataPreparation|data-preparation/u,
      ["dev-page-testing-desktop-light"],
    ],
    [
      /CustomerConfig|customer-config/u,
      ["dev-page-customer-config-desktop-light"],
    ],
    [
      /DatabaseMigration|RuntimeRecovery|database-migration|runtime-recovery/u,
      ["dev-page-database-migration-desktop-light"],
    ],
    [
      /DevWorkbenchArea|dev-product-engineering-workflow/u,
      [
        "dev-page-product-engineering-desktop-light",
        "dev-page-development-resources-desktop-light",
        "dev-page-quality-desktop-light",
        "dev-page-delivery-desktop-light",
      ],
    ],
    [
      /dev-quality-workflow/u,
      ["dev-page-quality-desktop-light", "dev-page-testing-desktop-light"],
    ],
    [/dev-delivery-workflow/u, ["dev-page-delivery-desktop-light"]],
  ];
  const match = mappings.find(([pattern]) => pattern.test(file));
  if (match) return uniqueSorted([...match[1], ...related]);
  if (
    /(?:DevWorkbenchRoutes|DevPageNav|DevTaskNav|devRoutes|dev-navigation|dev-workbench-density|styles\/index\.css|style-l1\/scenarios\.mjs)/u.test(
      file,
    )
  ) {
    return uniqueSorted([...DEV_DESKTOP_SCENARIOS, ...related]);
  }
  return uniqueSorted(related);
}

function devBrowserFollowUpText(file) {
  const scenarios = devBrowserScenarioNames(file);
  if (scenarios.length > 0) {
    return `运行 STYLE_L1_SCENARIOS=${scenarios.join(",")} pnpm --dir web style:l1，核对受影响 DEV 桌面页面可打开及 document-level 横向溢出；不要求 DEV 移动端、暗色、截图、固定密度或通用键盘合同。`;
  }
  return "选择受影响的 DEV 桌面 STYLE_L1_SCENARIOS 运行浏览器 smoke；共享布局或无法可靠映射场景时扩大到 DEV 桌面场景，不要求 DEV 移动端、暗色、截图、固定密度或通用键盘合同。";
}

function isCustomerPrivateSourcePath(file) {
  const segments = file.split("/");
  const extension = path.posix.extname(file).toLowerCase();
  const isPublicAsset = segments.includes("public-assets");
  if (/^docs\/customers\/[^/]+\/raw-source-files(?:\/|$)/u.test(file)) {
    return true;
  }
  if (file.startsWith("docs/customers/")) {
    return (
      extension === ".json" ||
      (!isPublicAsset && PRIVATE_SOURCE_EXTENSIONS.has(extension))
    );
  }
  if (file.startsWith("config/customers/")) {
    return !isPublicAsset && PRIVATE_SOURCE_EXTENSIONS.has(extension);
  }
  return (
    file.startsWith("deployments/") && PRIVATE_SOURCE_EXTENSIONS.has(extension)
  );
}

const postgresPaths = new Set(businessRuleTests("postgres").flatMap(
  ({ file, implementation }) => implementation ? [file, implementation] : [file],
));

function isBusinessFactPath(file) {
  return (
    /^server\/internal\/(?:biz|data)\//u.test(file) &&
    /(?:inventory|purchase|quality|shipment|finance|operational_fact|process_runtime|process_domain_command|sales_order|engineering_material|unit_quantity|stock_reservation|production|outsourcing|finished_goods|workflow|customer_config|source_document)/u.test(
      file,
    )
  );
}

function isWorkflowRoleTaskConservationPath(file) {
  return [
    /^web\/scripts\/test\/(?:workflowApiFixture|mobileTaskActionHarness)\.mjs$/u,
    /^web\/src\/erp\/api\/workflow(?:Workbench|Tracking|Mutation)Api\.test\.mjs$/u,
    /^web\/src\/erp\/qa\/workflowActionBoundary\.test\.mjs$/u,
    /^web\/src\/erp\/mobile\/hooks\/(?:useMobileRoleTaskRetry|useMobileRoleTaskScope|mobileTaskPageContract)\.test\.mjs$/u,
    /^server\/internal\/(?:biz\/workflow_role_task_view|data\/workflow_role_task_view_repo)(?:_test)?\.go$/u,
    /^server\/internal\/data\/workflow_repo_postgres_concurrency_test\.go$/u,
    /^server\/internal\/service\/jsonrpc_workflow_task(?:_(?:board|role_view|action|access|revision_visibility))?(?:_test)?\.go$/u,
    /^web\/src\/erp\/api\/workflowApi(?:\.test)?\.mjs$/u,
    /^web\/src\/erp\/utils\/mobileTaskQueries(?:\.test)?\.mjs$/u,
    /^web\/src\/erp\/mobile\/(?:pages\/MobileRoleTasksPage\.jsx|components\/MobileTaskListScreen(?:\.jsx|\.test\.mjs)|hooks\/useMobileRoleTaskActions(?:\.js|\.test\.mjs))$/u,
    /^web\/src\/mocks\/(?:workflowRoleTaskMock|jsonRpcMockServer)(?:\.test)?\.(?:mjs|js)$/u,
    /^web\/scripts\/(?:mobileAuthLoginRouteSmoke|style-l1\/(?:factRpcMocks(?:\.test)?|mobileTaskAssertions|mobileTaskScenarios|scenarios))\.mjs$/u,
  ].some((pattern) => pattern.test(file));
}

export function buildAffectedPlan(files, { root = DEFAULT_ROOT, base } = {}) {
  const changedFiles = uniqueSorted(files);
  const state = {
    root, base,
    commands: new Map(),
    followUps: new Map(),
    affectedScopes: new Set(["T0"]),
    reasons: new Map(),
    localGate: "focused",
    webNeedsAllTests: false,
  };
  const directTests = new Set();
  const fixtureTests = new Set();
  let selectWebTests;
  const mcpFiles = changedFiles.filter((file) =>
    (file.startsWith("tools/plush-erp-mcp/") && !isDocumentation(file)) ||
    file === "scripts/qa/plush-erp-mcp.mjs",
  );

  addFixed(state, "diff", "所有改动");
  addAffectedPhaseLabelCheck(
    state,
    changedFiles.filter(isPhaseLabelGovernedPath),
  );

  for (const file of changedFiles) {
    if (isSourceProbeInput(file)) directTests.add("scripts/qa/source-probes.test.mjs");
    if (file === "docs/design/可视化表达规范.md" ||
        /^web\/(?:src\/dev-workbench\/(?:config\/dev(?:FigureUsage|Visualization|DocumentFigures)|components\/DevFigure(?:Library|Sample)|pages\/DevVisualizationPage)|scripts\/(?:style-l1\/diagramGeometrySources|componentUsage)|vite\.component-usage)\.(?:jsx|mjs)$/u.test(file)) {
      directTests.add("web/scripts/test/figureUsage.test.mjs");
    }
    if (/^web\/src\/(?:common|erp|dev-workbench)\/.*\.(?:jsx?|tsx?|mjs)$/u.test(file) && !/\.(?:test|spec|d)\./u.test(file)) {
      directTests.add("web/src/common/components/contentVisibility.test.mjs");
    }
    if (/^web\/src\/common\/components\/diagram\/(?:[Dd]iagramNotation(?:Help)?|DiagramViewer|DiagramViewControls|[Dd]iagramConnections|MermaidRenderer|mermaidGraph|mermaidSemantics)\.(?:mjs|jsx)$/u.test(file)) {
      directTests.add("web/src/common/components/diagram/diagramNotation.test.mjs");
    }
    if (isSceneMappingInput(file)) {
      for (const suite of SCENE_MAPPING_TESTS) directTests.add(suite);
    }
    if (isDiagramInput(file, root)) directTests.add(DIAGRAM_TEST);
    if (isReceiptDocumentInput(file)) {
      for (const suite of RECEIPT_DOCUMENT_TESTS) directTests.add(suite);
    }
    if (/devDecision(?:Catalog|Definitions|Requirements)|DecisionRulesView|DecisionRequirements|devFlowActionRules|devFlowStateCatalog|devBusinessChainCatalog|devFinanceWorkbench|devFlowStateRulePresentation/u.test(file)) {
      directTests.add("web/src/dev-workbench/config/devDecisionCatalog.test.mjs");
    }
    if (/^web\/src\/common\/components\/diagram\//u.test(file) ||
        /^web\/src\/dev-workbench\/.*(?:diagram|infra|flow|chain|relation).*\.css$/iu.test(file) ||
        /\/(?:devWorkbenchTopology|WorkbenchTopology|DevCheckOverview|DevTestingOverview|DeliveryWorkspace|DevInfrastructurePage|devInfrastructure|devBusinessChainDesignView|devIntegrationArchitectureSvg|devIntegrationDiagramLayout|devProjectGraphLayout|devBusinessScenes|businessScenarioMapLayout|BusinessScenarioMap|BusinessChain(?:EdgeLabel|DesignCanvas|DesignViewport|HandoffMap)|BusinessConnectionDiagram|BusinessSceneLanes|DevRelationshipCanvas|devDiagramRouting\.test|diagram(?:Geometry\w*|Native\w+|Inventory|FitMeasurements|Measurements|RoutingAssertions)|mermaidGraphAssertions|devBusinessChainScenarios)\.(?:mjs|jsx)$/u.test(file)) {
      addNodeTests(state, [
        "web/src/common/components/diagram/mermaidFlowLayout.test.mjs",
        "web/src/dev-workbench/config/devDiagramRouting.test.mjs",
        "web/src/dev-workbench/config/devBusinessChainDesignView.test.mjs",
        "web/src/dev-workbench/config/devBusinessChainProductionDetail.test.mjs",
      ], file, "T5");
      addFollowUp(state, "diagram-routing-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-diagram-geometry,dev-ui-component-directory-search,dev-flow-explorer-scenes,dev-flow-explorer-production-routing,permission-relationship-mermaid-tools-desktop,dev-mermaid-state-rule-coverage,dev-mermaid-definition-coverage,dev-mermaid-business-interaction pnpm --dir web style:l1，检查适应全图时可见内容居中、横竖直连、往返分轨、避障、端口及标签两侧留白。", file);
    }
    if (/^web\/src\/common\/components\/diagram\/(?:DiagramConnections\.jsx|diagramConnections\.(?:css|mjs)|useDiagramLegend\.mjs|DiagramViewer\.jsx|MermaidRenderer\.jsx)$/u.test(file)) {
      directTests.add("web/src/common/components/diagram/diagramConnections.test.mjs");
      directTests.add("web/src/common/components/layout/SplitLayout.test.mjs");
      addFollowUp(state, "diagram-legend-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-page-development-resources-desktop-light,dev-specialist-diagram-legends,permission-relationship-mermaid-tools-desktop pnpm --dir web style:l1，核对图例唯一性、按图计数、调宽、选线和显隐恢复。", file);
    }
    if (touchesConnectionDiagrams(file)) {
      directTests.add("web/src/dev-workbench/config/devBusinessConnectionRules.test.mjs");
      if (isDocumentation(file)) {
        addFollowUp(state, "browser-regression", "T5", devBrowserFollowUpText(file), file);
      }
    }
    if (/^web\/src\/common\/components\/navigation\/(?:MainSidebarShell\.jsx|main-sidebar-shell\.css)$/u.test(file)) {
      addFollowUp(state, "main-sidebar-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-workbench-sidebar-selection-desktop-light,desktop-sidebar-collapse,sidebar-account-mobile-dark,dev-ui-component-directory-search pnpm --dir web style:l1，核对控制台与 ERP 的菜单切换、折叠、窄屏抽屉、滚动和组件指南入口。", file);
    }
    if (/^web\/src\/common\/(?:components\/(?:diagram\/(?:diagramSemantics|DiagramNodeIcon|DiagramTypeLegend|[Dd]iagramViewControls|DiagramViewer|MermaidRenderer|mermaid|useDiagramPan)|markdown\/index\.jsx)|theme\/erpThemePalette)/u.test(file)) {
      addNodeTests(state, [
        "web/src/common/components/diagram/mermaid.test.mjs",
        "web/src/common/components/diagram/mermaidSemantics.test.mjs",
        "web/src/common/components/diagram/mermaidTheme.test.mjs",
        "web/src/common/components/diagram/mermaidNodeActions.test.mjs",
        "web/src/common/components/markdown/markdown.test.mjs",
        "web/src/common/theme/erpThemePalette.test.mjs",
        "web/src/dev-workbench/config/devBusinessFlowGraph.test.mjs",
      ], file, "T5");
      addFollowUp(state, "shared-visual-semantics-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-page-docs-desktop-light,dev-flow-explorer-overview-lanes-desktop,dev-business-chain-design-viewport-desktop,dev-visualization-standards-desktop,dev-workbench-mermaid-accent,dev-business-chain-reading,unified-sales-interactions,finance-visual-status-semantics pnpm --dir web style:l1。核对工具栏悬停和聚焦提示、布局切换、图标尺寸、语义色、明暗主题、手机操作和画布 SVG 下载。", file);
    }
    if (/components\/(?:purchase-receipts\/PurchaseReceiptExceptionModal|inventory\/InventoryOperationModal|outsourcing-orders\/OutsourcingOrderSourceFactModal)\.jsx|warehouseDraftPageScenarios\.mjs/u.test(file)) {
      addNodeTests(state, ["web/src/erp/components/inventory/InventoryOperationModal.behavior.test.mjs", "web/src/erp/components/inventory/InventoryOperationRecordsModal.test.mjs", "web/src/erp/components/purchase-receipts/PurchaseReceiptExceptionModal.test.mjs", "web/src/erp/components/outsourcing-orders/OutsourcingOrderSourceFactModal.test.mjs"], file, "T5");
      addFollowUp(state, "warehouse-draft-form-pages-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=purchase-receipt-return-rapid-add,purchase-receipt-adjustment-rapid-add,inventory-operation-create-recovery,exception-inventory-operation-dark-desktop,warehouse-draft-page-cycle_count,warehouse-draft-page-transfer,warehouse-draft-page-manual_adjustment,outsourcing-material-draft-form-page,outsourcing-return-draft-form-page pnpm --dir web style:l1，分别用 Chromium 与 WebKit 核对整页、明细增长、来源锁定、失败保留与重试、离开保护、列表恢复和草稿保存不代替过账。", file);
    }
    if (/DevSimulationControls|Dev(?:UI(?:State|BusinessToolbar|Input|Feedback|Empty|PageState|Pagination|SingleControl|MobileListContinuation|Directory)|ProductImagePreview|AttachmentUpload|SupplementalHelp)Example|devControlSimulation|dev-control-simulation|devControlUsageLocations|DevControlStandards|devSharedComponentScenarios/u.test(file)) {
      addNodeTests(state, ["web/src/dev-workbench/config/devControlSimulation.test.mjs"], file, "T5");
      addFollowUp(state, "workbench-state-simulation", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-ui-control-simulation,dev-ui-simulation-modes pnpm --dir web style:l1，核对统一模式入口、切换、播放、恢复、重置及零业务请求。", file);
    }
    if (/DevAttachmentUploadExample|BusinessAttachment(?:Panel|Thumbnail)|DevSharedComponentGuide|devControlSearch|controlSearchLabels|componentUsage\.mjs|DevControlStandards|devSharedComponentScenarios/u.test(file)) {
      addNodeTests(state, ["web/scripts/test/componentConsumers.test.mjs", "web/src/dev-workbench/config/devControlSearch.test.mjs"], file, "T5");
      addFollowUp(state, "workbench-upload-example", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-ui-attachment-upload pnpm --dir web style:l1，核对检索、选择文件、排队、重试及演示零业务请求。", file);
    }
    if (/dev-workbench-boundary\.test|DevUIBusinessExamples|DevSharedComponentGuide|BusinessLineTable|BusinessLineItemActionButton|BusinessLineItemDetails|ContactFormList|contactFormRows|useLineItemAppendScroll|devSharedComponentScenarios|devBusinessComponentScenarios/u.test(file)) {
      addNodeTests(state, ["scripts/qa/dev-workbench-boundary.test.mjs", "web/src/dev-workbench/config/devUIDesign.test.mjs"], file, "T5");
      addFollowUp(state, "workbench-component-contracts-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-ui-shared-component-catalog,dev-ui-shared-business-form,dev-ui-shared-source-picker,dev-ui-shared-consumer-entry pnpm --dir web style:l1，分别用 Chromium 与 WebKit 核对展示依赖、目录样例与消费者名称、文档返回恢复和从正式路由独立进入的业务消费者；控制台保持浅色桌面与零业务写入。独立制品另运行 build:workbench 和 test:workbench。", file);
    }
    if (/^web\/src\/erp\/(?:components\/media\/|utils\/productImageLoader\.mjs$)/u.test(file)) {
      addFollowUp(state, "browser-regression", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-ui-media-thumbnail-samples,dev-ui-product-image-preview-example,product-gallery-sales,business-split-image-preview,product-gallery-single-desktop pnpm --dir web style:l1，核对样例搜索、原图翻页、权限内图集和分栏焦点。", file);
    }
    if (/^web\/src\/erp\/(?:utils\/workCenterPagination\.mjs|components\/business-visualizations\/BusinessVisualizationFrame\.jsx)$/u.test(file)) {
      addFollowUp(state, "browser-regression", "T5",
        "运行 STYLE_L1_SCENARIOS=delivery-board-pagination-and-recovery,erp-business-statistics-desktop,work-center-pagination-tasks pnpm --dir web style:l1，核对进度、经营统计和待办各自的页码、条数及恢复行为。", file);
    }
    const sharedToolbar = /^web\/src\/common\/components\/layout\/(?:ToolbarGroups\.jsx|toolbarGroups\.css)$/u.test(file);
    const toolbarLayout = sharedToolbar || /\/(?:BusinessListLayout\.jsx|OutsourcingOrdersPage\.jsx|OutsourcingOrderSummaryPanel\.jsx|business-tables\.css|styleBoundaries\.mjs|controlLayoutSyntax\.mjs)$/u.test(file);
    if (/^web\/src\/(?:erp|dev-workbench)\/(?:pages|components)\/.*\.jsx$/u.test(file)) {
      addNodeTests(state, ["web/scripts/style-l1/pageLayout.test.mjs"], file, "T5");
    }
    if (/\/(?:BusinessDashboardPage\.jsx|progress-board\.css|workCenterTableScenarios\.mjs|pageLayoutTables\.mjs|BusinessListLayout\.jsx)$/u.test(file)) {
      addFollowUp(state, "table-surface-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=work-center-table-progress,page-layout-boundaries pnpm --dir web style:l1，检查主表从表头起排，选中、逐款与生产进度操作只在操作区。", file);
    }
    if (toolbarLayout) {
      addNodeTests(state, ["web/scripts/style-l1/pageLayout.test.mjs", "web/scripts/stylelint/styleBoundaries.test.mjs", "web/src/erp/components/business-list/BusinessToolbarWorkspace.test.mjs"], file, "T5");
    }
    if (sharedToolbar) {
      addNodeTests(state, ["web/src/common/components/layout/ToolbarGroups.test.mjs", "web/scripts/style-l1/businessTableAssertions.test.mjs"], file, "T5");
    }
    if (sharedToolbar || /DevUIBusinessToolbarExample|DevUIBusinessTabComparison|devToolbarExample|dev-ui-toolbar-example\.css|DevControlStandards\.jsx|dev-ui-controls\.css|business-list\/(?:BusinessListLayout|BusinessListToolbarActions|BusinessStatusFilter|ColumnOrderModal|BusinessDetailsModal)\.jsx|BusinessVisualizationFrame\.jsx|common\/components\/SearchInput\.jsx/u.test(file)) {
      addNodeTests(state, [
        "scripts/qa/dev-workbench-boundary.test.mjs",
        "web/src/dev-workbench/config/devToolbarExample.test.mjs",
        "web/src/dev-workbench/components/DevUIBusinessToolbarExample.test.mjs",
      ], file, "T5");
      addFollowUp(state, "dev-toolbar-composition-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-ui-purchase-production-tabs,dev-ui-toolbar-composition,dev-ui-toolbar-category-growth,dev-ui-toolbar-data-growth pnpm --dir web style:l1，分别使用 Chromium 与 WebKit 核对采购与生产页签位置、职责与搜索恢复、四业务组合、职责标注、分类增长与 30 项名单、真实详情与列设置、本地导出及零业务请求；控制台样例采用浅色桌面轻量验收。", file);
    }
    if (/(?:PurchaseOrdersPage\.jsx|usePurchaseFollowups\.js|purchaseFollowupScenarios\.mjs|businessPaginationMutationContract\.test\.mjs)$/u.test(file)) {
      addFollowUp(state, "purchase-followup-refresh", "T5",
        "运行 STYLE_L1_SCENARIOS=purchase-followup-server-pagination pnpm --dir web style:l1，核对跟进刷新保留查询、失败不误报和重试恢复。", file);
    }
    if (sharedToolbar || /BusinessListLayout\.jsx|BusinessFormPage\.jsx|business-form-page\.css|BusinessToolbarWorkspace\.test\.mjs|useBusinessListStickyHeader\.js|BusinessVisualizationFrame\.jsx|(?:WarehouseHandling|PurchaseOrders|SalesOrders|InventoryLedger)Page\.jsx|businessToolbarCompositionScenarios\.mjs/u.test(file)) {
      addNodeTests(state, ["web/src/erp/components/business-list/BusinessToolbarWorkspace.test.mjs", "web/src/erp/components/business-list/BusinessSelectionActionBar.test.mjs", "web/src/erp/utils/businessModuleGroups.test.mjs"], file, "T5");
      addFollowUp(state, "business-toolbar-composition-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=business-toolbar-composition-purchase,business-toolbar-composition-sales,business-toolbar-dynamic-options-growth,business-toolbar-form-entry,warehouse-layout-all-views,warehouse-layout-dark-split,warehouse-workbench-control-parity,warehouse-outbound-cold-entry-stability,inventory-visible-copy-desktop pnpm --dir web style:l1，并分别验证 WebKit 与 Chromium；核对职责分组、稳定挂载、查询恢复、动态名单增长、窄屏、工具菜单、分栏与表头吸顶，设计标注不得进入业务页面。", file);
    }
    if (/BusinessDetails(?:Modal|Reading)\.jsx|BusinessFormBody\.jsx|BusinessAttachmentPanel(?:View)?\.jsx|components\/navigation\/Directory\.jsx|business-(?:modals|attachments)\.css|OutsourcingOrdersPage\.jsx|OutsourcingReturnProgress\.jsx|IncomingCheckItems\.jsx|QualityInspectionsPage\.jsx|OperationalFactsPage\.jsx|(?:businessDetails|outsourcingReturnProgress)Scenarios\.mjs/u.test(file)) {
      addNodeTests(state, ["web/src/erp/components/business-list/BusinessDetailsModal.behavior.test.mjs", "web/src/erp/components/business-list/BusinessFormBody.test.mjs"], file, "T5");
      addFollowUp(state, "business-details-directory-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=business-details-wide-light,business-details-receivable,business-document-history-quality,outsourcing-return-progress-desktop,outsourcing-return-progress-limited-warehouse,outsourcing-details-order-only,business-details-permission-hidden-desktop,dev-workbench-document-and-guide-menus pnpm --dir web style:l1，核对单区直读、多区宽窄布局、状态记录返回、滚动高亮、可见权限和共用目录标题。", file);
    }
    if (/BusinessDetails(?:Modal|Reading)\.jsx|WarehouseProductionWorkPage\.jsx|InventoryOperationDetails\.jsx|InventoryLedgerPage\.jsx|(?:warehouseProductionWork|warehouseDraftPage)Scenarios\.mjs/u.test(file)) {
      addFollowUp(state, "warehouse-details-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=warehouse-finished-goods-receipt-desktop,warehouse-finished-goods-receipt-narrow,warehouse-production-return-and-packing-desktop,warehouse-draft-page-cycle_count,warehouse-draft-page-transfer,warehouse-draft-page-manual_adjustment pnpm --dir web style:l1，核对仓库进度弹窗的关闭与焦点恢复，以及库存作业明细和状态记录。", file);
    }
    if (toolbarLayout || /BusinessSwitchContent\.jsx|businessSwitchContent\.css|BusinessVisualizationFrame\.jsx|business-visualizations\.css|businessTableAssertions\.mjs|businessToolbarCompositionScenarios\.mjs/u.test(file)) {
      addFollowUp(state, "business-list-surface-spacing-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=business-list-surface-spacing-light,business-list-surface-spacing-dark-narrow,business-list-surface-spacing-phone-width,business-list-surface-spacing-recovery,page-header-business-spacing-desktop,page-header-business-spacing-narrow-dark,business-toolbar-form-entry,warehouse-outbound-cold-entry-stability pnpm --dir web style:l1，分别使用 Chromium 与 WebKit；核对共享容器统一间距、委外和仓库全部分类、相邻采购与销售视图、选择／加载／空结果／恢复、整页编辑返回与吸顶，避免漏距和双倍留白。", file);
    }
    if (/(?:MasterData|OutsourcingOrders|OperationalFacts)Page\.jsx|OutsourcingOrderSummaryPanel\.jsx|business-tables\.css|pageHeaderScenarios\.mjs/u.test(file)) {
      addFollowUp(state, "business-tab-levels-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=page-tabs-content-products,page-tabs-content-outsourcing,page-tabs-content-receivables,page-tabs-content-payables,page-tabs-independent-entries,page-header-business-spacing-desktop,page-header-business-spacing-narrow-dark pnpm --dir web style:l1，并分别使用 Chromium 与 WebKit；核对页内分类位于查询区、独立办理入口位于标题区、分类条持续挂载、查询恢复、统一上下间距和窄屏溢出。委外另跑 outsourcing-summary-desktop,outsourcing-summary-readonly-tablet 验证完整导出、权限与失败恢复。", file);
    }
    if (/(?:PageTabHierarchy|BusinessModuleTabs|BusinessVisualizationFrame|BusinessListLayout|BusinessSplitWorkspace|ERPLayout|OutsourcingOrdersPage|SlidingTabList)\.jsx$|(?:useOutsourcingOrderQuery|businessTableAssertions|styleL1)\.mjs$|\/erp\/pages\/.*\.jsx$/u.test(file)) {
      addNodeTests(state, ["web/src/erp/components/tabHierarchyContract.test.mjs", "web/scripts/style-l1/businessTableAssertions.test.mjs"], file, "T5");
    }
    if (/BusinessModuleTabs\.jsx|businessModuleTabs\.css|common\/components\/navigation\/(?:SlidingTabList\.jsx|useSlidingIndicator\.js)|styles\/app\/control-affordance\.css|warehouseNavigationActions\.mjs/u.test(file)) {
      addFollowUp(state, "warehouse-navigation-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=warehouse-category-navigation,warehouse-workbench-control-parity,warehouse-outbound-cold-entry-stability,warehouse-layout-all-views,warehouse-layout-dark-split,inventory-visible-copy-desktop pnpm --dir web style:l1，并分别验证 WebKit 与 Chromium，核对分类展开、键盘与动效、窄屏滚动、默认控制台隔离、首次加载和历史刷新。", file);
    }
    if (/common\/components\/table\/(?:AppTable\.jsx|app-table\.css|tableColumns\.mjs)|BusinessListLayout\.jsx|InventoryLedgerPage\.jsx|productIdentity\.css|(?:masterData|shipment|qualityInspection)Columns\.jsx|inventoryLedgerPresentation\.jsx|businessColumnWidthScenarios\.mjs/u.test(file)) {
      addNodeTests(state, ["web/src/common/components/table/tableColumns.test.mjs", "web/src/erp/utils/businessDefaultColumns.test.mjs", "web/src/erp/components/inventory/inventoryLedgerPresentation.behavior.test.mjs"], file, "T5");
      addFollowUp(state, "business-column-width-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=business-column-width-product-fit,business-column-width-empty-recovery,business-column-width-shipment-defaults,business-column-width-inventory-defaults pnpm --dir web style:l1，核对按用途分配、窄屏滚动、列设置、加载与空结果恢复、默认列与完整导出、详情和暗色。", file);
    }
    if (/common\/components\/table\/(?:AppTable\.jsx|app-table\.css|tableColumns\.mjs)|PermissionAccessOverview\.jsx|InventoryLedgerPage\.jsx|masterDataColumns\.jsx|desktopListStickyScenarios\.mjs/u.test(file)) {
      addFollowUp(state, "desktop-table-fit-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=desktop-list-sticky-customers,desktop-list-sticky-processes,desktop-list-sticky-permission-role-impact pnpm --dir web style:l1，并分别使用 Chromium 与 WebKit；核对宽屏余宽、短列、窄窗表内滚动和岗位影响重新展开。", file);
    }
    if (/common\/components\/empty\/|DevUIEmptyExamples|devUIEmptyExamples|emptyFeedbackScenarios|RemoteReference(?:Picker|Select)\.jsx$/u.test(file)) {
      addFollowUp(
        state,
        "empty-feedback-browser",
        "T5",
        "运行 STYLE_L1_SCENARIOS=empty-feedback-standards-desktop,empty-feedback-business-forms,empty-feedback-reference-picker,empty-feedback-reference-dropdown,empty-states-mobile-light,empty-states-mobile-dark,empty-states-desktop pnpm --dir web style:l1，核对三种空提示规格、加载与失败分离、权限反馈、搜索清空、草稿保留及真实消费者。",
        file,
      );
    }
    if (file === "scripts/qa/lib/business-chain-rule-contract.mjs") {
      addNodeTests(state, [
        "scripts/qa/business-chain-rule-check.test.mjs",
        "scripts/qa/dev-testing-operation-store.test.mjs",
        "scripts/qa/dev-qa-execution-lock.test.mjs",
        "web/dev-server/devQaTestingPlugin.test.mjs",
        "web/src/dev-workbench/config/devBusinessChainVerification.test.mjs",
        "web/src/dev-workbench/config/devTestingOperation.test.mjs",
      ], file, "T3");
    }
    if (["web/src/erp/pages/AuditLogsPage.jsx", "web/src/erp/utils/auditLogChanges.mjs"].includes(file)) {
      directTests.add("scripts/qa/frontend-error-message-boundary.test.mjs");
    }
    if (/(?:AuditLogsPage|auditActionFilters|auditLogParams|auditLogScenarios)/u.test(file)) {
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        "运行 STYLE_L1_SCENARIOS=system-audit-logs-desktop,system-audit-logs-phone-390,system-audit-logs-tablet-820,system-audit-logs-desktop-dark pnpm --dir web style:l1，核对来源与操作类型按钮、分页和筛选恢复。",
        file,
      );
    }
    if (/(?:DevControlStandards|DevUIInputExamples|common\/components\/select\/AppSelect|control-foundation\.css|groupedSelect(?:Assertions|Scenarios))/u.test(file)) {
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        "运行 STYLE_L1_SCENARIOS=shared-grouped-select-light-desktop,shared-grouped-select-dark-desktop,shared-grouped-select-light-mobile,shared-grouped-select-dark-mobile,grouped-select-business-rules,grouped-select-workbench-catalogs,workflow-assignment-selector-classification-readonly pnpm --dir web style:l1，核对分类标题、组内缩进、选中勾选、直接点选、清空、禁用与键盘、浅深主题以及普通选项隔离。",
        file,
      );
    }
    if (/(?:DevControlStandards|ERPThemeScope|erpAntdTheme|erpThemePalette|controlThemeAssertions)/u.test(file)) {
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        "运行 STYLE_L1_SCENARIOS=dev-ui-local-theme-isolation pnpm --dir web style:l1，并验证 build:workbench 与 test:workbench；核对内外明暗组合、按钮对比度、样例输入与浮层、主题往返恢复及全局偏好隔离。",
        file,
      );
    }
    if (
      /^web\/src\/common\/components\/select\//u.test(file) ||
      /(?:DevSelectValueExample|devSelectValueExample|DevControlStandards|selectOverflowScenarios|Business(?:LineItems|CompactField)Table|referenceSelectOptions|ShipmentEditor\.jsx|shipmentBatchDropdownScenarios)/u.test(file)
    ) {
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        "运行 STYLE_L1_SCENARIOS=shipment-batch-dropdown-stability,dev-ui-select-overflow,business-select-values-sales,business-select-values-purchase,business-select-values-outsourcing,business-select-values-bom,business-select-values-shipment,business-select-values-arrival pnpm --dir web style:l1，核对候选首帧、慢响应与文字适宽，以及完整值读取、清空替换、窄列与多列滚动。",
        file,
      );
    }
    if (
      CONSISTENCY_SOURCES.has(file) ||
      file === "scripts/qa/business-data-consistency.mjs" ||
      file === "scripts/qa/lib/business-rule-catalog.mjs" ||
      /server\/internal\/(?:biz\/line_amount|data\/(?:shipment_commercial_snapshot|operational_fact_finance.*_repo|purchase_order_repo))\.go$/u.test(
        file,
      )
    ) {
      addFixed(state, "consistency", file);
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        "运行 STYLE_L1_SCENARIOS=dev-business-consistency-evidence,business-consistency-print-purchase,business-consistency-print-processing pnpm --dir web style:l1，核对专项证据与打印币种、快照。",
        file,
      );
      addNodeTests(
        state,
        ["scripts/qa/business-data-consistency.test.mjs"],
        file,
        "T4",
      );
    }
    if ([
      "web/src/dev-workbench/components/DevPageHeader.jsx",
      "web/src/dev-workbench/styles/dev-workbench-density.css",
      "web/src/dev-workbench/styles/dev-workbench-layout.css",
    ].includes(file)) {
      addNodeTests(state, ["web/src/dev-workbench/components/DevPageHeader.test.mjs", "web/src/dev-workbench/config/devUIDesign.test.mjs"], file, "T5");
      addFollowUp(state, "browser-regression", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-workbench-action-placement-desktop-light,dev-workbench-density-desktop-light,dev-workbench-all-page-menus,dev-version-center-tabs-pagination-desktop,dev-version-center-plan-lifecycle-desktop pnpm --dir web style:l1，核对全部注册入口的三种桌面宽度、一级页签往返、工具入口，以及版本视图状态和焦点恢复。",
        file);
    }
    if (sharedToolbar || [
      "web/src/dev-workbench/components/WorkbenchPattern.jsx",
      "web/src/dev-workbench/components/WorkbenchRecordList.jsx",
      "web/src/dev-workbench/components/WorkbenchObject.jsx",
      "web/src/dev-workbench/styles/dev-workbench-pattern.css",
    ].includes(file)) {
      addNodeTests(state, [
        "web/src/dev-workbench/components/DevPageHeader.test.mjs",
        "web/src/dev-workbench/components/WorkbenchPattern.test.mjs",
        "web/src/dev-workbench/config/devUIDesign.test.mjs",
        "web/src/dev-workbench/styles/dev-quality-gates.test.mjs",
      ], file, "T5");
      addFollowUp(state, "browser-regression", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-workbench-action-placement-desktop-light,dev-page-product-core-desktop-light,dev-page-integration-desktop-light,dev-page-testing-desktop-light,dev-page-business-chain-audit-desktop-light,dev-pressure-desktop,dev-testing-gitlab-entry-desktop-light,dev-testing-report-layout-desktop-light,dev-quality-gates-layout-desktop-light,dev-server-verification-layout-desktop-light,dev-data-preparation-workflow-desktop,dev-data-preparation-4k,dev-flow-state-details-desktop-light,dev-flow-state-invalid-links,dev-flow-rules-complete,dev-project-skills-guidance-desktop-light pnpm --dir web style:l1，核对实际页面的搜索恢复、回执轨迹、失败重试、证据时效及桌面布局。",
        file);
    }
    if (/DevTesting(?:ProcessMap|ProcessRoute|Walkthrough|BusinessChains)\.jsx|devTestingGuideScenarios\.mjs/u.test(file)) {
      addNodeTests(state, [
        "web/dev-server/devQaTestingProjectMap.test.mjs",
        "web/src/dev-workbench/config/devTestingStrategy.test.mjs",
        "web/src/dev-workbench/config/devTestingBusinessChains.test.mjs",
      ], file, "T5");
    }
    if (/QualityGateRules|devQualityGateGuide|DevCiWorkflowGuide|devCiWorkflow/u.test(file)) {
      addNodeTests(state, [
        "web/src/dev-workbench/config/devQualityGateGuide.test.mjs",
        "web/src/dev-workbench/config/devCiWorkflow.test.mjs",
      ], file, "T5");
    }
    if (/[Dd]evTestingOverview|devWorkspaceTools|devRoutes|DevWorkspaceSearch|DevEvidenceNavigation|devWorkbenchRecent|useLocalDiagnostics/u.test(file)) {
      addNodeTests(state, [
        "web/src/dev-workbench/config/devTestingOverview.test.mjs",
        "web/src/dev-workbench/config/devWorkspaceTools.test.mjs",
      ], file, "T5");
    }
    if (/devWorkbenchRequest|devQualityGates|DevQualityGatesPage|DevVerificationEvidence|devVerificationEvidence/u.test(file)) {
      addNodeTests(state, [
        "web/src/dev-workbench/config/devWorkbenchRequest.test.mjs",
        "web/src/dev-workbench/config/devQualityGates.test.mjs",
        "web/src/dev-workbench/config/devVerificationEvidence.test.mjs",
      ], file, "T5");
    }
    if (/\/(?:DevPurchaseInboundChecks\.jsx|devPurchaseInboundChecks\.mjs|dev-purchase-inbound-checks\.css)$/u.test(file)) {
      addNodeTests(state, [
        "web/src/dev-workbench/config/devPurchaseInboundChecks.test.mjs",
        "web/src/dev-workbench/config/devTesting.test.mjs",
      ], file, "T5");
    }
    if (/\/(?:DevPageHeader\.jsx|DevTestingPage\.jsx|dev-quality-workflow\.css|devTestingOverviewAssertions\.mjs)$/u.test(file)) {
      addFollowUp(state, "browser-regression", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-testing-gitlab-entry-desktop-light pnpm --dir web style:l1，核对统一 GitLab 跳转与验证概览。",
        file);
    }
    if (/\/(?:DevTestingPage\.jsx|DevTestingOverview\.jsx|DevVerificationArchive\.jsx|devTesting(?:Overview)?\.mjs)$/u.test(file)) {
      addFollowUp(state, "browser-regression", "T5",
        "运行 STYLE_L1_SCENARIOS=dev-testing-gitlab-entry-desktop-light,dev-testing-report-layout-desktop-light pnpm --dir web style:l1，核对统一入口、原位返回和已有专项报告。",
        file);
    }
    if (/standaloneWorkbench|standalone\.jsx|vite\.workbench|workbench\.html|DevTestingPage|DevQualityGatesPage|DevVerificationEvidence|DevUIBusinessToolbarExample|DevUIBusinessTabComparison|devToolbarExample|dev-ui-toolbar-example\.css/u.test(file)) {
      addFollowUp(state, "workbench-artifact-browser", "T5",
        "在固定候选目录先运行 pnpm --dir web build:workbench，再运行 pnpm --dir web test:workbench；用独立制品核对登录、深链接、服务器验证、诊断历史与禁用动作。测试仅使用回环服务和隔离夹具，不连接目标环境。", file);
    }
    if (WORK_CENTER_SAMPLE_SOURCES.has(file)) {
      addNodeTests(
        state,
        [
          "scripts/qa/dev-workbench-boundary.test.mjs",
          "web/src/dev-workbench/config/devWorkCenterDesign.test.mjs",
          "web/src/dev-workbench/components/DevWorkCenterDesign.test.mjs",
        ],
        file,
        "T5",
      );
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        "运行 STYLE_L1_SCENARIOS=dev-ui-design-work-center-explanations,dev-ui-design-work-center-reading pnpm --dir web style:l1，核对工作中心样例的首次加载、两端切换、关联清单、示例复制与返回恢复均不请求业务数据。",
        file,
      );
    }
    if (GROWTH_VALIDATION_EVIDENCE_SOURCES.has(file)) {
      addNodeTests(
        state,
        [
          "scripts/qa/business-rule-catalog.test.mjs",
          "web/src/dev-workbench/config/devTestingStrategy.test.mjs",
          "web/src/dev-workbench/config/devBusinessRules.test.mjs",
          "web/dev-server/devIntegrationEvidence.test.mjs",
        ],
        file,
        "T5",
      );
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        devBrowserFollowUpText(file),
        file,
      );
    }
    if (DIRECTORY_COMPONENT_SOURCE.test(file) || file.startsWith("docs/manuals/")) {
      addFollowUp(
        state,
        "project-handbook-browser",
        "T5",
        "运行 STYLE_L1_SCENARIOS=dev-project-handbooks pnpm --dir web style:l1，核对三册目录、搜索和章节书签。",
        file,
      );
    }
    if (/^web\/src\/erp\/(?:components\/help\/BusinessContextHelp\.jsx|styles\/app\/business-help\.css)$/u.test(file)) {
      addFollowUp(
        state,
        "business-page-help-browser",
        "T5",
        "运行 STYLE_L1_SCENARIOS=business-page-help-all-pages-desktop-light,business-page-help-mobile-dark pnpm --dir web style:l1，核对业务页内说明、字段提示、窄屏与焦点恢复。",
        file,
      );
    }
    if (SALES_EXPORT_GROWTH_SOURCES.has(file)) {
      addNodeTests(
        state,
        [
          "scripts/qa/engineering-pressure.test.mjs",
          "scripts/qa/pressure-engineering-scenario.test.mjs",
          "scripts/qa/business-rule-catalog.test.mjs",
        ],
        file,
        "T7",
      );
      addFollowUp(
        state,
        "growth-capacity-validation",
        "T7",
        "核对销售导出的总数据量、单次完整范围、准入与超时；真实数据库规则通过后，按资源预算运行 pressure-isolated-lifecycle.mjs --profile quick --data-scale baseline --run。比较增长规模时保持负载和资源一致，未运行的容量范围保留未验证；10 分钟容量档不自动执行。",
        file,
      );
    }
    if (
      PUBLIC_CONTRACT_SOURCE.test(file) ||
      requiresRPCContractCheck([file]) ||
      RPC_TRANSPORT_SOURCE.test(file) ||
      /^server\/internal\/(?:biz|service|buildinfo|core\/qualitycheck)\/[^/]+\.go$/u.test(file) && !file.endsWith("_test.go") ||
      /^web\/src\/common\/consts\/[^/]+\.generated\.mjs$/u.test(file) ||
      file === "scripts/gen-public-contracts.mjs" ||
      file === "server/docs/api.md" ||
      file === "scripts/qa/public-contract-consumers.mjs"
    ) {
      addFixed(state, "publicContracts", file);
      addFixed(state, "publicContractConsumers", file);
      addFixed(state, "publicContractExamples", file);
      directTests.add(PUBLIC_CONTRACTS_TEST);
      directTests.add("scripts/lib/rpc-contract-review.test.mjs");
      directTests.add("scripts/lib/rpc-contract-review-node.test.mjs");
      directTests.add(PUBLIC_STATUS_COVERAGE_TEST);
    }
    if (RPC_TRANSPORT_SOURCE.test(file)) {
      addFixed(state, "serverApi", file);
      continue;
    }
    if (file === "server/internal/biz/admin_erp_appearance.json") {
      directTests.add("web/src/common/theme/erpAppearance.test.mjs");
    }
    if (file === "server/internal/unitpolicy/units.json") {
      directTests.add("web/src/erp/utils/unitQuantity.test.mjs");
      addFixed(state, "serverUnitPolicy", file);
      continue;
    }
    if (file === "scripts/gen-public-contracts.mjs" || file.startsWith("scripts/lib/rpc-contract-review") || file === "scripts/qa/public-contract-consumers.mjs" || file.startsWith("server/cmd/public-contracts/testdata/")) {
      continue;
    }
    if (MIGRATION_CONTRACT_PATHS.has(file)) {
      addFixed(state, "migrationContracts", file);
    }
    if (/^web\/src\/common\/components\/layout\/(?:AppPanel\.jsx|appPanel\.css|SidePanelLayout\.jsx|sidePanelLayout\.css)$/u.test(file) || SPLIT_LAYOUT_SOURCE.test(file)) {
      directTests.add("web/src/common/components/layout/SidePanelLayout.test.mjs");
      addFollowUp(state, "side-panel-browser", "T5",
        "运行 STYLE_L1_SCENARIOS=task-side-panel,dev-side-panel,business-split-task-drawer-recovery-light,business-split-overlays-light pnpm --dir web style:l1，核对实时调宽、窄屏恢复、任务草稿与双工作区隔离。", file);
      directTests.add("web/src/common/components/layout/SplitLayout.test.mjs");
      directTests.add("web/src/dev-workbench/components/WorkbenchPattern.test.mjs");
    }
    if (isDevPageGovernancePath(file)) {
      directTests.add(DEV_PAGE_GOVERNANCE_TEST);
    }
    if (isDevQualityGateProviderBoundaryPath(file)) {
      directTests.add(DEV_QUALITY_GATE_PROVIDER_BOUNDARY_TEST);
    }
    if (isCustomerPrivateSourcePath(file)) {
      addNodeTests(state, [CUSTOMER_SOURCE_BOUNDARY_TEST], file, "T6");
    }
    if (CUSTOMER_ROLE_HANDBOOK_INPUTS.includes(file)) {
      directTests.add(CUSTOMER_ROLE_HANDBOOK_TEST);
    }
    if (file === "server/docs/database/table-catalog.json") {
      addFixed(state, "docs", file);
      directTests.add(SCHEMA_DOCS_TEST);
      continue;
    }
    if (file === "docs/architecture/生产订单源单边界评审.md") {
      directTests.add("scripts/qa/production-wip-contract.test.mjs");
    }
    if (WORKBENCH_DOCUMENT_SOURCES.has(file)) {
      addFixed(state, "docs", file);
      directTests.add("web/src/dev-workbench/config/devDocs.test.mjs");
      if (file.startsWith("scripts/docs/document-") || file === "scripts/docs/check-document-sync.mjs") {
        directTests.add("scripts/docs/project-manuals.test.mjs");
        continue;
      }
    }
    if (isDocumentation(file)) {
      addFixed(state, "docs", file);
      addFixed(state, "skillHealth", file);
      if (/^\.agents\/skills\/[^/]+\/SKILL\.md$/u.test(file)) {
        directTests.add("web/src/dev-workbench/config/devProjectSkills.test.mjs");
      }
      if (file.startsWith("server/docs/database/")) {
        directTests.add(SCHEMA_DOCS_TEST);
      }
      continue;
    }

    if (mcpFiles.includes(file)) {
      directTests.add("scripts/qa/plush-erp-mcp.test.mjs");
      continue;
    }

    if (postgresPaths.has(file)) addFixed(state, "pgTest", file);
    if (isWorkflowRoleTaskConservationPath(file)) {
      addFixed(state, "pgTest", file);
      addFollowUp(
        state,
        "browser-regression",
        "T5",
        "运行 mobile-tasks-dark 与 mobile-yoyo-role-task-projection 场景，核对岗位状态分区、跨岗风险和超时数量守恒。",
        file,
      );
    }

    if (
      file === "Makefile" ||
      file.startsWith(".githooks/") ||
      file.startsWith("scripts/git-hooks/") ||
      file.startsWith("scripts/lib/") ||
      /^scripts\/qa\/(?:fast|full|strict)\.sh$/u.test(file)
    ) {
      state.localGate = "full";
      addReason(state, "full", file);
      continue;
    }

    if (file === ".gitlab-ci.yml") {
      directTests.add(GITLAB_CI_TEST);
      addFollowUp(
        state,
        "remote-ci-enforcement",
        "T8",
        "确认 GitLab main pipeline 的 CI Gate 成功，并独立核对 protected branch、protected variables 与 Runner 隔离配置。仓库 YAML 不能替代远端设置读回。",
        file,
      );
      continue;
    }

    if (file.startsWith(".github/workflows/")) {
      directTests.add("scripts/qa/github-write-boundary.test.mjs");
      addFollowUp(
        state,
        "remote-ci-enforcement",
        "T8",
        "确认 GitHub main 仍只接收 GitLab protected-main 的单向镜像，仓库不含 GitHub Actions workflow，也不存在 GitHub 发布写路径。仓库边界不能替代远端镜像规则读回。",
        file,
      );
      continue;
    }

    if (
      file.startsWith("scripts/deploy/") &&
      file.endsWith(".test.mjs") &&
      NODE_TEST_GROUPS.release.includes(file) &&
      fs.existsSync(path.join(root, file))
    ) {
      directTests.add(file);
      continue;
    }

    if (
      file.startsWith("server/deploy/") ||
      file.startsWith("deployments/") ||
      file.startsWith("scripts/deploy/") ||
      /(?:^|\/)Dockerfile$/u.test(file) ||
      /(?:^|\/)compose[^/]*\.ya?ml$/u.test(file)
    ) {
      state.localGate = "full";
      addReason(state, "full", file);
      addFollowUp(
        state,
        "release-validation",
        "T8",
        "发版前继续运行 strict、production preflight、目标 health/smoke、备份恢复和回滚 evidence；affected/full 不能替代目标环境证据。",
        file,
      );
      continue;
    }

    if (file === "server/go.mod" || file === "server/go.sum") {
      addFixed(state, "serverAll", file);
      continue;
    }

    if (
      file.startsWith("server/internal/data/model/schema/") ||
      file.startsWith("server/internal/data/model/migrate/") ||
      file.startsWith("server/internal/data/model/ent/")
    ) {
      addFixed(state, "dbGuard", file);
      addFixed(state, "migrationContracts", file);
      addFixed(state, "serverData", file);
      directTests.add(SCHEMA_DOCS_TEST);
      addFollowUp(
        state,
        "schema-generation",
        "T2",
        "在 server/ 运行 make data，并检查生成代码、Atlas migration 与目标库 apply 状态；affected 不自动执行会改写文件或连接目标库的步骤。",
        file,
      );
      continue;
    }

    if (file.startsWith("server/cmd/schema-doc/") && file.endsWith(".go")) {
      addFixed(state, "serverAll", file);
      directTests.add(SCHEMA_DOCS_TEST);
      continue;
    }

    if (
      file.startsWith("server/internal/service/") ||
      file.startsWith("server/internal/server/")
    ) {
      addFixed(state, "serverApi", file);
      continue;
    }

    if (
      file.startsWith("server/internal/core/") ||
      file.startsWith("server/internal/biz/") ||
      file.startsWith("server/internal/data/")
    ) {
      addFixed(state, "serverDomain", file);
      if (isBusinessFactPath(file)) {
        addFixed(state, "pgTest", file);
      }
      continue;
    }

    if (file.startsWith("server/") && file.endsWith(".go")) {
      addFixed(state, "serverAll", file);
      continue;
    }

    if (file.startsWith("config/") || file.startsWith("scripts/import/")) {
      const suite = file.startsWith("scripts/import/")
        ? listTests(root, "scripts/import")
        : [
            "config/customers/index.test.mjs",
            "scripts/build/apply-customer-web-config.test.mjs",
            "scripts/qa/private-deployment-boundaries.test.mjs",
            "scripts/qa/private-deployment-package-closure.test.mjs",
            "scripts/qa/customer-package-lint.test.mjs",
            "scripts/qa/customer-package-preview-boundary.test.mjs",
            "scripts/qa/customer-config-runtime-manifest.test.mjs",
            "scripts/qa/test-data-isolation-boundary.test.mjs",
          ];
      addNodeTests(state, suite, file, "T6");
      continue;
    }

    if (
      file === "web/eslint.config.js" ||
      file === "web/.stylelintrc" ||
      /^web\/scripts\/stylelint\/(?:styleBoundaries|styleDeclarationOwnership|controlLayoutSyntax)(?:\.test)?\.mjs$/u.test(file)
    ) {
      const eslint = file === "web/eslint.config.js";
      addFixed(state, eslint ? "webLint" : "webCss", file);
      addNodeTests(state, eslint ? [
        "web/scripts/navigationControls.test.mjs",
        "web/src/common/components/sharedComponentBoundaries.test.mjs",
        "web/src/erp/utils/selectControlContract.test.mjs",
      ] : [
        "web/scripts/stylelint/styleBoundaries.test.mjs",
        "web/scripts/stylelint/styleDeclarationOwnership.test.mjs",
      ], file, "T5");
      continue;
    }

    if (
      file === "web/package.json" ||
      file === "web/pnpm-lock.yaml" ||
      /^web\/vite.*\.mjs$/u.test(file)
    ) {
      addFixed(state, "webLint", file);
      addFixed(state, "webCss", file);
      addFixed(state, "webTest", file);
      addFixed(state, "webBuild", file);
      addFixed(state, "webProductionBoundary", file);
      if (file === "web/package.json" || file === "web/pnpm-lock.yaml") {
        addFixed(state, "webDependencyAudit", file);
      }
      state.webNeedsAllTests = true;
      continue;
    }

    if (/^web\/(?:dev-server\/(?:devProductChange(?:Database|RecordsPlugin)|productChange(?:Cli|Trace))|src\/dev-workbench\/(?:config\/devProductCoreChangeRecords|components\/DevProductCoreTrace|pages\/DevProductCoreChanges))\.(?:mjs|jsx)$/u.test(file)) {
      directTests.add("web/dev-server/productChangeTrace.test.mjs");
      directTests.add("web/dev-server/productChangeCli.test.mjs");
    }
    if (file.startsWith("web/src/")) {
      const isDevWorkbenchSource = file.startsWith("web/src/dev-workbench/");
      if (file.endsWith(".test.mjs")) {
        if (fs.existsSync(path.join(root, file))) {
          directTests.add(file);
        } else if (isDevWorkbenchSource) {
          directTests.add(DEV_ENTRY_BOUNDARY_TEST);
          directTests.add(DEV_PAGE_GOVERNANCE_TEST);
        } else {
          addFixed(state, "webTest", file);
          state.webNeedsAllTests = true;
        }
      } else {
        if (isDevWorkbenchSource && /\.(?:jsx|mjs)$/u.test(file)) {
          directTests.add("scripts/qa/visualization.test.mjs");
        }
        let relatedTests = siblingTestCandidates(file).filter((candidate) =>
          fs.existsSync(path.join(root, candidate)),
        );
        if (
          !isDevWorkbenchSource &&
          /\.(?:js|jsx|mjs)$/u.test(file) &&
          !/^web\/src\/(?:index\.|erp\/router\.)/u.test(file) &&
          fs.existsSync(path.join(root, file))
        ) {
          selectWebTests ||= createWebTestSelector(root);
          relatedTests = selectWebTests(file);
        } else if (!isDevWorkbenchSource) {
          relatedTests = [];
        }
        relatedTests.forEach((candidate) => directTests.add(candidate));
        if (relatedTests.length === 0 && /\.(?:js|jsx|mjs|css)$/u.test(file)) {
          if (isDevWorkbenchSource) {
            directTests.add(DEV_ENTRY_BOUNDARY_TEST);
            directTests.add(DEV_PAGE_GOVERNANCE_TEST);
          } else {
            addFixed(state, "webTest", file);
            state.webNeedsAllTests = true;
          }
        }
      }
      if (!file.endsWith(".test.mjs") && /\.(?:js|jsx|mjs)$/u.test(file)) {
        addFixed(state, "webLint", file);
      }
      // JSX 可将已有窄样式绑定到搜索框或页签，单独更改调用方也要检查关联样式。
      const layoutCaller = file.endsWith(".jsx") && fs.existsSync(path.join(root, file)) &&
        usesControlLayout(fs.readFileSync(path.join(root, file), "utf8"));
      if (layoutCaller) {
        addNodeTests(state, ["web/scripts/stylelint/styleBoundaries.test.mjs"], file, "T5");
      }
      if (file.endsWith(".css") || layoutCaller) {
        addFixed(state, "webCss", file);
      }
      if (
        !file.endsWith(".test.mjs") &&
        (isDevPageGovernancePath(file) ||
          file.endsWith(".css") ||
          /\/(?:pages|components|mobile)\//u.test(file) ||
          /\/router(?:\.[^/]+)?$/u.test(file))
      ) {
        addFollowUp(
          state,
          "browser-regression",
          "T5",
          isDevWorkbenchSource || SPLIT_LAYOUT_SOURCE.test(file)
            ? devBrowserFollowUpText(file)
            : "选择受影响的 STYLE_L1_SCENARIOS 运行浏览器回归；共享布局、全局样式或无法可靠映射场景时扩大到完整 style:l1。",
          file,
        );
      }
      continue;
    }

    if (file.startsWith("web/dev-server/")) {
      if (isAgentPolicyHelper(file)) {
        directTests.add("web/dev-server/devSubagentPolicyPlugin.test.mjs");
      } else if (file.endsWith(".test.mjs")) {
        if (fs.existsSync(path.join(root, file))) {
          directTests.add(file);
        } else {
          directTests.add(DEV_SERVER_SECURITY_TEST);
          directTests.add(DEV_WORKBENCH_PLUGINS_TEST);
        }
      } else if (file.endsWith(".mjs")) {
        const siblingTests = siblingTestCandidates(file).filter((candidate) =>
          fs.existsSync(path.join(root, candidate)),
        );
        siblingTests.forEach((candidate) => directTests.add(candidate));
        if (siblingTests.length === 0) {
          directTests.add(DEV_SERVER_SECURITY_TEST);
          directTests.add(DEV_WORKBENCH_PLUGINS_TEST);
        }
        addSyntaxCheck(state, file);
      }
      if (isPrivilegedDevServerPath(file)) {
        directTests.add(DEV_SERVER_SECURITY_TEST);
        addFollowUp(
          state,
          "dev-operation-boundary",
          "T8",
          "复核 loopback、same-origin、CSRF、幂等、命令 allowlist、exact-SHA 与脱敏边界；若真实执行 migration、发布或部署，再运行对应正式目标流程。",
          file,
        );
      }
      continue;
    }

    if (file.startsWith("web/scripts/")) {
      if (file.endsWith(".test.mjs")) {
        if (fs.existsSync(path.join(root, file))) {
          directTests.add(file);
        } else {
          state.localGate = "full";
          addReason(state, "full", file);
        }
      } else {
        let relatedTests = siblingTestCandidates(file).filter((candidate) =>
          fs.existsSync(path.join(root, candidate)),
        );
        const exists = fs.existsSync(path.join(root, file));
        if (file.endsWith(".mjs") && (exists || ERP_TEST_FIXTURES.has(file))) {
          selectWebTests ||= createWebTestSelector(root);
          relatedTests = uniqueSorted([
            ...relatedTests,
            ...selectWebTests(file, { includeOpaqueReaders: false }),
          ]);
        }
        for (const candidate of relatedTests) {
          directTests.add(candidate);
          if (ERP_TEST_FIXTURES.has(file)) fixtureTests.add(candidate);
        }
        if (exists && file.endsWith(".mjs")) {
          addSyntaxCheck(state, file);
        }
      }
      if (/style(?:-l1|L1)/u.test(file)) {
        addFollowUp(
          state,
          "browser-regression",
          "T5",
          isDevPageGovernancePath(file)
            ? devBrowserFollowUpText(file)
            : "选择受影响的 STYLE_L1_SCENARIOS 运行浏览器回归；共享布局、全局样式或无法可靠映射场景时扩大到完整 style:l1。",
          file,
        );
      }
      continue;
    }

    if (file.startsWith("scripts/qa/experimental/")) {
      if (file.endsWith(".mjs")) addSyntaxCheck(state, file);
      addFollowUp(
        state,
        "experimental-canonical-audit",
        "T1",
        "可显式运行 canonical runtime experimental audit；其 broad keyword 命中只作只读审查线索，不阻断 affected/fast，也不代表产品缺陷。",
        file,
      );
      continue;
    }

    if (
      file === "scripts/qa/populated-upgrade-20260714055504.sql" ||
      file === "scripts/qa/customer-config-cutover-20260714055825.sql"
    ) {
      addFixed(state, "migrationContracts", file);
      continue;
    }

    if (
      file === "scripts/qa/fixtures/populated-upgrade-20260710150001.sql" ||
      file === "scripts/qa/fixtures/net-weight-kg-to-g-20260714165115.sql"
    ) {
      directTests.add("scripts/qa/critical-postgres-gate.test.mjs");
      continue;
    }

    if (file === "scripts/qa/lib/source-probes.mjs" || file === "scripts/qa/check-source-probes.mjs") {
      addSyntaxCheck(state, file);
      directTests.add("scripts/qa/source-probes.test.mjs");
      continue;
    }
    if (file.startsWith("scripts/qa/lib/") && isSceneMappingInput(file) &&
        /\/(?:business-test-symbols\.go|model-(?:erp-parity|go-sources)\.mjs)$/u.test(file)) {
      if (file.endsWith(".mjs")) addSyntaxCheck(state, file);
      SCENE_MAPPING_TESTS.forEach((suite) => directTests.add(suite));
      continue;
    }
    if (file === "scripts/qa/lib/scene-mapping-gate.mjs") {
      addSyntaxCheck(state, file);
      directTests.add("scripts/qa/affected.test.mjs");
      directTests.add("scripts/git-hooks/pre-commit.test.mjs");
      continue;
    }
    if (file === "scripts/qa/lib/coverage-report-contract.mjs") {
      addSyntaxCheck(state, file);
      directTests.add("scripts/qa/test-coverage-report.test.mjs");
      directTests.add("web/dev-server/devQaCoveragePlugin.test.mjs");
      continue;
    }

    if (file.startsWith("scripts/qa/")) {
      if (file.endsWith(".test.mjs")) {
        if (fs.existsSync(path.join(root, file))) {
          directTests.add(file);
        } else {
          state.localGate = "full";
          addReason(state, "full", file);
        }
      } else if (file.endsWith(".mjs")) {
        const siblingTests = siblingTestCandidates(file).filter((candidate) =>
          fs.existsSync(path.join(root, candidate)),
        );
        if (siblingTests.length === 0) {
          state.localGate = "full";
          addReason(state, "full", file);
        } else {
          siblingTests.forEach((candidate) => directTests.add(candidate));
          addSyntaxCheck(state, file);
        }
      } else if (file.endsWith(".sh")) {
        addShellCheck(state, file);
        const sibling = file.replace(/\.sh$/u, ".test.mjs");
        if (fs.existsSync(path.join(root, sibling))) {
          directTests.add(sibling);
        } else {
          state.localGate = "full";
          addReason(state, "full", file);
        }
      } else {
        state.localGate = "full";
        addReason(state, "full", file);
      }
      continue;
    }

    if (file.endsWith(".test.mjs")) {
      if (fs.existsSync(path.join(root, file))) {
        directTests.add(file);
      } else {
        state.localGate = "full";
        addReason(state, "full", file);
      }
      continue;
    }

    state.localGate = "full";
    addReason(state, "full", file);
  }

  // Keep the short selection before full subsumes the development commands.
  const prePushNodeTests = selectPrePushNodeTests(
    changedFiles,
    state.commands,
    directTests,
    fixtureTests,
    root,
  );

  if (state.localGate === "full") {
    const fullReasons = [...(state.reasons.get("full") || [])];
    // 本地 full.sh 不包含在线依赖审计；保留依赖安全专项，防止混合变更把 audit 清掉。
    const retainedCommands = [...state.commands].filter(
      ([id, selected]) =>
        selected.scope === "T0" || id === "web-dependency-audit",
    );
    const retainedReasons = new Map(
      retainedCommands.map(([id]) => [
        id,
        new Set(state.reasons.get(id) || []),
      ]),
    );
    state.commands = new Map(retainedCommands);
    state.reasons = retainedReasons;
    addFixed(
      state,
      "full",
      "全局入口、部署、无独立测试的 QA 脚本或未知路径采用保守全量门禁",
    );
    fullReasons.forEach((reason) => addReason(state, "full", reason));
  } else {
    if (state.commands.has("migration-contracts")) {
      for (const file of MIGRATION_CONTRACT_TESTS) directTests.delete(file);
    }
    // 三组共用 server 目录和 go test -count=1，按包的包含关系合并。
    for (const [owner, subset] of [
      ["server-api", "server-domain"],
      ["server-all", "server-api"],
      ["server-all", "server-domain"],
      ["server-all", "server-data"],
    ]) {
      if (state.commands.has(owner) && state.commands.delete(subset)) {
        for (const reason of state.reasons.get(subset)) addReason(state, owner, reason);
      }
    }
    const covered = new Map();
    if (state.webNeedsAllTests && fs.existsSync(path.join(root, "web"))) {
      for (const file of discoverWebUnitTests(path.join(root, "web"))) {
        const target = "web/" + file.split(path.sep).join("/");
        covered.set(target, "web-test");
        // 在拼装部署串行组之前，剔除已由完整 Web 套件覆盖的直接测试。
        if (directTests.delete(target)) addReason(state, "web-test", target);
      }
    }
    addNodeTests(state, directTests, "改动文件或同名实现的直接测试");
    const groups = [...state.commands.values()].filter(({ id, args }) =>
      id.startsWith("node-tests:") && !args.includes("--test-concurrency=1"),
    );
    for (const { id } of groups) state.commands.delete(id);
    for (const { id, args, scope } of groups) {
      const tests = args.slice(args.indexOf("--test") + 1);
      const remaining = tests.filter((file) => !covered.has(file));
      const reasons = [...state.reasons.get(id)];
      for (const file of tests) {
        if (covered.has(file)) {
          for (const reason of reasons) addReason(state, covered.get(file), reason);
        }
      }
      if (!remaining.length) continue;
      const owner = addNodeTests(state, remaining, reasons[0], scope);
      for (const reason of reasons.slice(1)) addReason(state, owner, reason);
      for (const file of remaining) covered.set(file, owner);
    }
  }

  // The normal full gate runs the portable lock contract, not the isolated adapter suite.
  if (mcpFiles.length) {
    const viewer = mcpFiles.some((file) => file.includes("/visualization/") ||
      /\/(?:package(?:-lock)?\.json|plush-erp-mcp\.mjs)$/u.test(file));
    const scope = viewer ? "T5" : "T2";
    const check = command("mcp-integration", scope,
      viewer ? "隔离安装 MCP 并验证服务和查看器" : "隔离安装 MCP 并验证服务",
      "node", ["scripts/qa/plush-erp-mcp.mjs", ...(viewer ? ["--viewer"] : [])]);
    state.affectedScopes.add(scope);
    state.commands.set(check.id, check);
    for (const file of mcpFiles) addReason(state, check.id, file);
  }

  const commandPriority = new Map([
    ["web-dependency-audit", 1],
    ["web-lint", 2],
    ["web-css", 3],
    ["web-test", 4],
    ["web-build", 5],
    ["web-production-boundary", 6],
  ]);
  const commands = [...state.commands.values()]
    .map((selected) => ({
      ...selected,
      reasons: [...(state.reasons.get(selected.id) || [])].sort(),
    }))
    .sort((left, right) => {
      const scopeDifference =
        commandScopeOrder(left.scope) - commandScopeOrder(right.scope);
      if (scopeDifference) return scopeDifference;
      const leftOrder = commandPriority.get(left.id) ?? 50;
      const rightOrder = commandPriority.get(right.id) ?? 50;
      return leftOrder - rightOrder || left.id.localeCompare(right.id);
    });
  const followUps = [...state.followUps.values()]
    .map(({ texts, ...item }) => ({
      ...item,
      text: [...texts].sort().join("\n"),
      reasons: [...item.reasons].sort(),
    }))
    .sort(
      (left, right) =>
        AFFECTED_SCOPE_ORDER.indexOf(left.scope) -
        AFFECTED_SCOPE_ORDER.indexOf(right.scope),
    );
  const affectedScopes = [...state.affectedScopes].sort(
    (left, right) =>
      AFFECTED_SCOPE_ORDER.indexOf(left) - AFFECTED_SCOPE_ORDER.indexOf(right),
  );

  return {
    changedFiles,
    prePushNodeTests,
    affectedScopes,
    maxAffectedScope: affectedScopes.at(-1) || "T0",
    commands,
    followUps,
    localGate: state.localGate,
    prePushGate: "bash scripts/qa/prepare-push.sh",
  };
}

export function collectChangedFiles({
  root = DEFAULT_ROOT,
  base,
  staged = false,
  diffFilter,
} = {}) {
  const range = base ? (base.includes("..") ? base : `${base}...HEAD`) : "";
  return uniqueSorted(
    collectGitChangedFiles({
      root,
      range,
      includeWorktree: !staged,
      includeStaged: true,
      includeUntracked: !staged && !diffFilter,
      diffFilter,
    }).map(normalizeFile),
  );
}

function shellQuote(value) {
  return /^[A-Za-z0-9_./:=@+-]+$/u.test(value)
    ? value
    : `'${value.replaceAll("'", `'"'"'`)}'`;
}

export function formatCommand(selected, root = DEFAULT_ROOT) {
  const bin =
    selected.bin === "pnpm" ? process.env.PNPM_BIN || "pnpm" : selected.bin;
  const body = [bin, ...selected.args].map(shellQuote).join(" ");
  if (selected.cwd === ".") {
    return body;
  }
  return `(cd ${shellQuote(path.join(root, selected.cwd))} && ${body})`;
}

export function formatPlan(plan, { root = DEFAULT_ROOT } = {}) {
  const prePush = selectPrePushProfile(plan);
  const lines = [
    `[qa:affected] files=${plan.changedFiles.length} scopes=${plan.affectedScopes.join(",")} max_scope=${plan.maxAffectedScope} local_gate=${plan.localGate}`,
  ];
  if (plan.changedFiles.length === 0) {
    lines.push("[qa:affected] 未检测到改动；仅保留静态 diff 检查。");
  } else {
    lines.push("[qa:affected] changed files:");
    plan.changedFiles.forEach((file) => lines.push(`  - ${file}`));
  }
  lines.push("[qa:affected] commands:");
  plan.commands.forEach((selected, index) => {
    lines.push(
      `  ${index + 1}. [${scopeLabel(selected.scope)}] ${selected.label}`,
    );
    lines.push(`     ${formatCommand(selected, root)}`);
  });
  if (plan.followUps.length > 0) {
    lines.push("[qa:affected] required follow-ups:");
    plan.followUps.forEach((item) =>
      lines.push(`  - [${item.scope}] ${item.text}`),
    );
  }
  lines.push(
    `[qa:affected] origin/main 推送前定向 Node 检查：${plan.prePushNodeTests.length} 个文件；数据库、浏览器和构建证据仍由 GitLab exact-SHA CI 提供。`,
  );
  lines.push(
    prePush.recommendedProfile === "affected"
      ? `[qa:affected] 本计划用于开发期快速反馈；非 origin/main 可由 ${plan.prePushGate} 签发 affected 回执，正式 origin/main 默认签发 server-ci 回执并由 GitLab exact-SHA CI 执行高成本门禁。`
      : `[qa:affected] 本地独立诊断需要 full（${prePush.reasons.join(",")}），须逐次显式使用 --full；正式 origin/main 默认签发 server-ci 回执并由 GitLab exact-SHA CI 执行高成本门禁。`,
  );
  lines.push(
    "[qa:affected] server-ci 回执只授权普通非强制 push；发布、制品提升或受保护部署仍须 exact-SHA CI Gate 终态成功，且不替代目标 migration、smoke 或客户验收。",
  );
  return lines.join("\n");
}

export function selectPrePushProfile(plan, { forceFull = false } = {}) {
  if (
    !plan ||
    !Array.isArray(plan.commands) ||
    !Array.isArray(plan.followUps) ||
    !["focused", "full"].includes(plan.localGate)
  ) {
    throw new Error("affected plan is invalid");
  }
  const reasons = [];
  if (plan.localGate === "full") reasons.push("local_gate_full");
  for (const followUp of plan.followUps) {
    const id = String(followUp?.id || "unknown");
    reasons.push(`required_follow_up:${id}`);
  }
  const recommendedProfile = reasons.length > 0 ? "full" : "affected";
  const profile = forceFull ? "full" : recommendedProfile;
  if (forceFull && recommendedProfile === "affected") {
    reasons.push("explicit_full");
  }
  return Object.freeze({
    profile,
    recommendedProfile,
    requiresFullConfirmation:
      recommendedProfile === "full" && forceFull !== true,
    requiresManagedDatabase:
      profile === "full" ||
      plan.commands.some(({ id }) => id === CRITICAL_POSTGRES_COMMAND),
    reasons: Object.freeze([...reasons]),
  });
}

export function resolveProjectPnpm(root) {
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(root, "web/package.json"), "utf8"),
  );
  const expected = String(packageJson.packageManager || "").match(
    /^pnpm@(.+)$/u,
  )?.[1];
  if (!expected) {
    throw new Error("web/package.json packageManager must pin pnpm@x.y.z");
  }
  const pathCandidates = String(process.env.PATH || "")
    .split(path.delimiter)
    .filter(Boolean)
    .map((directory) => path.join(directory, "pnpm"));
  const candidates = [
    ...new Set(
      [
        process.env.PNPM_BIN || "",
        ...pathCandidates,
        "/usr/local/bin/pnpm",
        "/opt/homebrew/bin/pnpm",
      ].filter(Boolean),
    ),
  ];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      const version = execFileSync(candidate, ["-v"], {
        encoding: "utf8",
      }).trim();
      if (version === expected) {
        return candidate;
      }
    } catch {
      // Continue until a project-compatible pnpm is found.
    }
  }
  throw new Error(
    `project pnpm ${expected} not found; run scripts/doctor.sh and fix PATH`,
  );
}

export function runPlan(plan, { root = DEFAULT_ROOT } = {}) {
  let pnpmBin = "";
  for (const selected of plan.commands) {
    if (selected.bin === "pnpm" && !pnpmBin) {
      pnpmBin = resolveProjectPnpm(root);
    }
    const bin = selected.bin === "pnpm" ? pnpmBin : selected.bin;
    const cwd = path.resolve(root, selected.cwd);
    const startedAt = Date.now();
    console.log(
      `[qa:affected] start ${selected.id}: ${formatCommand(selected, root)}`,
    );
    const result = spawnSync(bin, selected.args, {
      cwd,
      env: process.env,
      stdio: "inherit",
    });
    const durationMs = Date.now() - startedAt;
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(
        `${selected.id} failed with exit code ${result.status} after ${durationMs}ms`,
      );
    }
    console.log(`[qa:affected] pass ${selected.id} durationMs=${durationMs}`);
  }
}

function printHelp() {
  console.log(`用法:
  bash scripts/qa/affected.sh [--plan] [--json]
  bash scripts/qa/affected.sh --run
  bash scripts/qa/affected.sh --staged [--run]
  bash scripts/qa/affected.sh --base origin/main [--run]
  bash scripts/qa/affected.sh --file <repo-relative-path> [--file <path> ...] [--run]

作用:
  根据当前改动选择足够但不过度的本地测试。默认只打印计划，--run 才执行。
  未识别路径、全局入口和发布路径会保守升级为 full.sh。
  页面浏览器回归、make data、目标环境 smoke/evidence 会作为 required follow-up 明示。

边界:
  最终 clean HEAD 仍由 prepare-push 复算同一 affected 计划。默认 origin
  refs/heads/main -> refs/heads/main 运行本地 git-log、strict-secrets、source-integrity
  和定向 Node 检查，通过后签发回执；高成本门禁交由 GitLab exact-SHA CI。回执只授权普通
  非强制 push，同一 exact SHA 的 terminal-success CI Gate 是 release、package
  promotion 与 protected deploy 的前置条件。显式 --full 与任何非规范目标
  仍保守处理；本地回执也不替代目标环境 migration、smoke 或发布证据。`);
}

function parseArgs(argv) {
  const options = {
    files: [],
    planOnly: true,
    json: false,
    staged: false,
    base: "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--plan") {
      options.planOnly = true;
    } else if (arg === "--run") {
      options.planOnly = false;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--staged") {
      options.staged = true;
    } else if (arg === "--base") {
      options.base = argv[++index] || "";
      if (!options.base) throw new Error("--base requires a git ref or range");
    } else if (arg === "--file") {
      const file = argv[++index] || "";
      if (!file) throw new Error("--file requires a repo-relative path");
      options.files.push(file);
    } else {
      throw new Error(`unsupported argument: ${arg}`);
    }
  }
  if (options.staged && options.base) {
    throw new Error("--staged and --base cannot be used together");
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  const files =
    options.files.length > 0
      ? options.files
      : collectChangedFiles({
          root: DEFAULT_ROOT,
          base: options.base,
          staged: options.staged,
        });
  const plan = buildAffectedPlan(files, { root: DEFAULT_ROOT, base: options.base });
  if (options.json) {
    console.log(JSON.stringify(plan, null, 2));
  } else {
    console.log(formatPlan(plan, { root: DEFAULT_ROOT }));
  }
  if (!options.planOnly) {
    runPlan(plan, { root: DEFAULT_ROOT });
    if (plan.followUps.length > 0) {
      console.log(
        "[qa:affected] 自动命令已通过；required follow-ups 仍需按计划完成并单独记录。",
      );
    }
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(`[qa:affected] ${error.message}`);
    process.exitCode = 1;
  });
}
