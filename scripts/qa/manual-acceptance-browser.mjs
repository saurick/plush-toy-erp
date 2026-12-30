#!/usr/bin/env node

import { MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT } from "./manual-acceptance-task-board-data.mjs";
import { manualAcceptanceTaskInformationRoutes } from "./manual-acceptance-task-information.mjs";
import { renderTaskInformationIndex } from "./manual-acceptance-test-index.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import {
  MANUAL_ACCEPTANCE_SHIPMENT_FACT_COUNT,
  MANUAL_ACCEPTANCE_SHIPMENT_LONG_RECORD_COUNT,
  MANUAL_ACCEPTANCE_SHIPMENT_LONG_RECORD_LINE_COUNT,
  buildManualAcceptanceCatalog,
} from "./manual-acceptance-catalog.mjs";
import {
  MANUAL_ACCEPTANCE_PAGE_TARGET_COUNT,
  buildManualAcceptancePageDataContract,
} from "./manual-acceptance-page-data-contract.mjs";
import { inspectFinanceFieldContract } from "./manual-acceptance-finance-field-contract.mjs";
import { formatUnixDate } from "../../web/src/erp/utils/masterDataOrderView.mjs";
import { ENTRY_TARGET, ENTRY_TARGET_LABELS } from "../../web/src/erp/config/entryConfig.mjs";
import { formatWorkflowTaskSource } from "../../web/src/erp/utils/dashboardTaskDisplay.mjs";
import { BUSINESS_SEARCH_SCOPES } from "../../web/src/erp/utils/businessSearchScopes.mjs";
import {
  MANUAL_ACCEPTANCE_DATASET_APPLY_REPORT_CONTRACT,
  MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS,
  buildManualAcceptanceDatasetTargetPlan,
} from "./manual-acceptance-dataset.mjs";
import {
  MANUAL_ACCEPTANCE_DATABASE_REBUILD_PROOF_CONTRACT,
  MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT,
  MANUAL_ACCEPTANCE_DATASET_STAGE_LOGIC_FINGERPRINT_CONTRACT,
  MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES,
  PERSISTENT_BASELINE_REPORT_CONTRACT,
  assertManualAcceptanceDatasetReadinessBoundary,
  digestManualAcceptanceDatasetComponentReport,
  manualAcceptanceDatasetStageReportPath,
  resolveManualAcceptanceDatasetStageLogicFingerprints,
} from "./manual-acceptance-dataset-runner.mjs";
import { normalizeDatabaseRunID } from "./database-target.mjs";
import {
  MANUAL_ACCEPTANCE_SOURCE_SCALE_PROFILES,
  buildManualAcceptanceSourceDataPlan,
} from "./manual-acceptance-source-data.mjs";
import {
  CUSTOMER_TRIAL_133_ORIGIN,
  CUSTOMER_TRIAL_133_TARGET,
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE,
  SCENARIO_DEMO_TARGET,
  SCENARIO_DEMO_ORIGIN,
  assertManualAcceptanceRuntimeIdentityPrecondition,
  parseManualAcceptanceTargetAttestation,
  resolveManualAcceptanceTarget,
} from "./manual-acceptance-target-policy.mjs";
import {
  TASK_SOURCE_TYPE,
  TASK_VISIBLE_CODE_PREFIX_BY_ROLE,
  buildManualAcceptanceTaskSchedule,
  buildManualAcceptanceTaskDataPlan,
  getManualAcceptanceTaskProfileContract,
  manualAcceptanceTaskBatchIdentity,
} from "./manual-acceptance-task-data.mjs";
import { TASK_BOARD_QUICK_OPTIONS } from "../../web/src/erp/utils/workflowTaskBoard.mjs";
import {
  LOCAL_DEMO_ACCOUNT_SET,
  MANUAL_ACCEPTANCE_BUSINESS_ROLE_KEYS,
  manualAcceptanceAccountSetForTarget,
  resolveManualAcceptanceRoleCredential,
} from "./manual-acceptance-account-identities.mjs";
import {
  assertRepositoryIdentityEqual,
  readRepositoryIdentity,
} from "./lib/repository-identity.mjs";
import {
  readActiveRuntimeBundle,
  readRuntimeSource,
  runtimeServerVersion,
  verifyLocalRuntimeIdentity,
} from "../local-runtime-bundle.mjs";
import { writeReport, waitForLegalNoticeStatus } from "./lib/browser-run.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const DEFAULT_REPORT_PATH = path.resolve(
  REPO_ROOT,
  "output/qa/manual-acceptance/browser/report.json",
);
const REPORT_ROOT = path.resolve(
  REPO_ROOT,
  "output/qa/manual-acceptance/browser",
);
const DATASET_REPORT_ROOT = path.resolve(
  REPO_ROOT,
  "output/qa/manual-acceptance/datasets",
);
const INPUT_REPORT_ROOT = path.resolve(
  REPO_ROOT,
  "output/qa/manual-acceptance",
);
const DEFAULT_SOURCE_REPORT_PATH = path.resolve(
  REPO_ROOT,
  "output/qa/manual-acceptance/source-data/apply-report.json",
);
const DEFAULT_FACT_REPORT_PATH = path.resolve(
  REPO_ROOT,
  "output/qa/manual-acceptance/fact-data/apply-report.json",
);
const SOURCE_DRIVEN_FACT_REPORT_CONTRACT = "source-driven-operational-facts-v1";
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const COMPANY_NAME = "东莞市永绅玩具有限公司";
const SYSTEM_NAME = "业务管理";
const CUSTOMER_KEY = "yoyoosun";
const LOGIN_TIMEOUT_MS = 20_000;
const PAGE_TIMEOUT_MS = 25_000;
const AUTH_PACE_MS = 3_000;
const TARGET_PACE_MS = 3_000;
const TARGET_RATE_LIMIT_MAX_ATTEMPTS = 4;
const TARGET_RATE_LIMIT_RETRY_DELAY_MS = 10_000;
const SCENARIO_DEMO_BROWSER_CONFIG = Object.freeze({
  configRevision: LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
  configProductVersion: LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION,
  configApplyPurpose: LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE,
  configDatasetVersion: "",
  configTarget: "",
});

function assertScenarioDemoBrowserMode({
  scenarioDemoSharedLocal = false,
  target,
  backendURL,
  baseURL,
}) {
  if (typeof scenarioDemoSharedLocal !== "boolean") {
    throw new BrowserAcceptanceError(
      "scenarioDemoSharedLocal 必须为显式布尔值",
      2,
    );
  }
  if (target === SCENARIO_DEMO_TARGET && !scenarioDemoSharedLocal) {
    throw new BrowserAcceptanceError(
      "scenario-demo 浏览器验收必须显式启用 --scenario-demo-shared-local",
      2,
    );
  }
  if (!scenarioDemoSharedLocal) return;
  if (
    target !== SCENARIO_DEMO_TARGET ||
    backendURL !== SCENARIO_DEMO_ORIGIN ||
    (baseURL && !LOCAL_HOSTS.has(new URL(baseURL).hostname))
  ) {
    throw new BrowserAcceptanceError(
      "--scenario-demo-shared-local 只允许登记的 scenario-demo 本地入口",
      2,
    );
  }
}

function exceptionBrowserAccounts(accountSet) {
  const expectedByKey = {
    "disabled-account": "disabled_login_rejected",
    "multi-position-account": "sales_and_purchase_entries_visible",
    "no-business-entry-account": "no_business_entry_warning",
  };
  return accountSet.scenarios.map(({ key, username }) =>
    Object.freeze({ key, username, expected: expectedByKey[key] }),
  );
}

export const FORMAL_BROWSER_ACCOUNTS = LOCAL_DEMO_ACCOUNT_SET.browserProfiles;
export const EXCEPTION_BROWSER_ACCOUNTS = Object.freeze(
  exceptionBrowserAccounts(LOCAL_DEMO_ACCOUNT_SET),
);

export const MANUAL_ACCEPTANCE_BROWSER_BOUNDARY = Object.freeze({
  readOnly: false,
  writesDatabase: true,
  businessDataReadOnly: true,
  writesBusinessData: false,
  recordsLegalNoticeAcknowledgement: true,
  clicksBusinessWriteActions: false,
  callsBusinessMutationRPC: false,
  storesPasswordValue: false,
  storesAccessToken: false,
  storesAuthorizationHeader: false,
  allowedInteractions: Object.freeze([
    "login",
    "legal_notice_acknowledgement",
    "route_navigation",
    "read_only_tab_navigation",
    "read_only_filter_changes",
    "read_only_pagination",
  ]),
});

class BrowserAcceptanceError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = "BrowserAcceptanceError";
    this.exitCode = exitCode;
  }
}

function requiredText(value, label) {
  const text = String(value ?? "").trim();
  if (!text) throw new BrowserAcceptanceError(`${label} is required`, 2);
  return text;
}

export function normalizeManualAcceptanceBrowserURL(value, label = "URL") {
  let url;
  try {
    url = new URL(requiredText(value, label));
  } catch (error) {
    if (error instanceof BrowserAcceptanceError) throw error;
    throw new BrowserAcceptanceError(`${label} is invalid`, 2);
  }
  if (!new Set(["http:", "https:"]).has(url.protocol)) {
    throw new BrowserAcceptanceError(`${label} must use http or https`, 2);
  }
  if (url.username || url.password) {
    throw new BrowserAcceptanceError(
      `${label} must not contain credentials`,
      2,
    );
  }
  if (
    !LOCAL_HOSTS.has(url.hostname) &&
    url.origin !== CUSTOMER_TRIAL_133_ORIGIN
  ) {
    throw new BrowserAcceptanceError(
      `${label} must be local or the registered customer-trial TLS origin`,
      2,
    );
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new BrowserAcceptanceError(
      `${label} must be an origin without path/query/hash`,
      2,
    );
  }
  return url.origin;
}

export const normalizeLocalBrowserURL = normalizeManualAcceptanceBrowserURL;

export function resolveManualAcceptanceBrowserReportPath(value = "") {
  const target = value ? path.resolve(REPO_ROOT, value) : DEFAULT_REPORT_PATH;
  const allowed = [REPORT_ROOT, DATASET_REPORT_ROOT].some((root) => {
    const relative = path.relative(root, target);
    return !relative.startsWith("..") && !path.isAbsolute(relative);
  });
  if (!allowed) {
    throw new BrowserAcceptanceError(
      "--report must stay under output/qa/manual-acceptance/browser or output/qa/manual-acceptance/datasets",
      2,
    );
  }
  if (path.extname(target).toLowerCase() !== ".json") {
    throw new BrowserAcceptanceError("--report must point to a .json file", 2);
  }
  return target;
}

export function resolveManualAcceptanceBrowserInputReportPath(value, label) {
  const target = path.resolve(REPO_ROOT, requiredText(value, label));
  const relative = path.relative(INPUT_REPORT_ROOT, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new BrowserAcceptanceError(
      `${label} must stay under output/qa/manual-acceptance`,
      2,
    );
  }
  if (path.extname(target).toLowerCase() !== ".json") {
    throw new BrowserAcceptanceError(`${label} must point to a .json file`, 2);
  }
  return target;
}

function flattenCatalogTargets(catalog) {
  return [
    ["entries", catalog.technicalManifest.entries],
    ["desktop", catalog.technicalManifest.desktopPages],
    ["mobile", catalog.technicalManifest.mobileRolePages],
    ["print-preview", catalog.technicalManifest.printPreviewPages],
    ["print-workspace", catalog.technicalManifest.printWorkspacePages],
  ].flatMap(([group, items]) => items.map((item) => ({ group, ...item })));
}

function accountForTarget(target, formalAccounts) {
  if (target.key === "admin-login") return null;
  // The progress evidence reads the organization-wide order total.
  const roleKey = new Set(["global-dashboard", "business-dashboard", "task-board"]).has(target.key)
    ? "boss"
    : target.roleKeys[0];
  const account = formalAccounts.find((item) => item.roleKey === roleKey);
  if (!account) {
    throw new BrowserAcceptanceError(
      `页面 ${target.route} 没有可用的正式岗位试用账号`,
    );
  }
  return account;
}

const BUSINESS_DASHBOARD_PROJECTION_PROBE_ID = "business-progress";
const BUSINESS_DASHBOARD_PROJECTION_BATCH_EVIDENCE = new Set([
  "fresh_dataset_projection",
  "persistent_dataset_projection",
]);

function businessDashboardRequirements(catalog) {
  const sales = catalog.technicalManifest.desktopPages.find(
    (item) => item.key === "sales-orders",
  );
  if (!sales) throw new BrowserAcceptanceError("交付进度缺少销售订单数据合同");
  return [
    {
      key: "orders",
      label: "订单",
      minimumRecords: sales.minimumRecords,
      probeId: "sales-orders",
    },
  ];
}

export function buildManualAcceptanceBrowserPlan({
  baseURL,
  backendURL,
  target,
  scenarioDemoSharedLocal = false,
} = {}) {
  target ||= scenarioDemoSharedLocal
    ? SCENARIO_DEMO_TARGET
    : LOCAL_DEMO_ACCOUNT_SET.target;
  assertScenarioDemoBrowserMode({
    scenarioDemoSharedLocal,
    target,
    backendURL,
    baseURL,
  });
  const catalog = buildManualAcceptanceCatalog();
  const accountSet = manualAcceptanceAccountSetForTarget(target);
  const formalAccounts = accountSet.browserProfiles;
  const exceptionAccounts = exceptionBrowserAccounts(accountSet);
  const pageDataContract = buildManualAcceptancePageDataContract({ catalog });
  const pageDataTargetByRoute = new Map(
    pageDataContract.targets.map((target) => [target.route, target]),
  );
  const dashboardRequirements = businessDashboardRequirements(catalog);
  const targets = flattenCatalogTargets(catalog).map((target) => {
    const account = accountForTarget(target, formalAccounts);
    const pageDataTarget = pageDataTargetByRoute.get(target.route);
    if (!pageDataTarget || pageDataTarget.key !== target.key) {
      throw new BrowserAcceptanceError(
        `页面 ${target.route} 没有唯一的页面数据合同`,
      );
    }
    return {
      group: target.group,
      key: target.key,
      title: target.title,
      route: target.route,
      isList: target.isList,
      minimumRecords: target.minimumRecords,
      minimumRecordUnit: target.minimumRecordUnit,
      roleKey: account?.roleKey || "anonymous",
      username: account?.username || "",
      dataContractTargetId: pageDataTarget.id,
      readinessProbeIds: [...pageDataTarget.probeIds],
      requiresDataEvidence:
        target.isList ||
        ["print-preview", "print-workspace"].includes(target.group) ||
        ["global-dashboard", "business-dashboard"].includes(target.key),
      ...(target.key === "business-dashboard"
        ? { dataEvidenceRequirements: dashboardRequirements }
        : {}),
    };
  });
  assert.equal(
    targets.length,
    MANUAL_ACCEPTANCE_PAGE_TARGET_COUNT,
    `手工验收浏览器计划必须覆盖当前 ${MANUAL_ACCEPTANCE_PAGE_TARGET_COUNT} 个正式目标`,
  );
  return {
    scope: "manual-acceptance-browser-plan",
    customerKey: catalog.meta.customerKey,
    companyName: COMPANY_NAME,
    systemName: catalog.meta.systemName,
    baseURL: baseURL
      ? normalizeManualAcceptanceBrowserURL(baseURL, "--base-url")
      : "",
    backendURL: backendURL
      ? normalizeManualAcceptanceBrowserURL(backendURL, "--backend-url")
      : "",
    target: accountSet.target,
    scenarioDemoSharedLocal,
    accountKind: accountSet.accountKind,
    accountPrefix: accountSet.usernamePrefix,
    passwordEnvironmentVariable: accountSet.passwordEnvironmentVariable,
    ...MANUAL_ACCEPTANCE_BROWSER_BOUNDARY,
    formalAccounts: formalAccounts.map(({ username, roleKey }) => ({
      username,
      roleKey,
    })),
    exceptionAccounts: exceptionAccounts.map((item) => ({ ...item })),
    summary: {
      entryPages: catalog.summary.entryPages,
      desktopPages: catalog.summary.desktopPages,
      mobileRolePages: catalog.summary.mobileRolePages,
      printPreviewPages: catalog.summary.printPreviewPages,
      printWorkspacePages: catalog.summary.printWorkspacePages,
      totalTargets: targets.length,
    },
    targets,
  };
}

function currentBatchProbeEvidence(probe = {}) {
  return {
    id: String(probe.id || ""),
    status: String(probe.status || ""),
    actual: Number.isSafeInteger(Number(probe.actual))
      ? Number(probe.actual)
      : null,
    expectedMinimum: Number.isSafeInteger(Number(probe.expectedMinimum))
      ? Number(probe.expectedMinimum)
      : null,
    expectedExact: Number.isSafeInteger(Number(probe.expectedExact))
      ? Number(probe.expectedExact)
      : null,
    batchEvidence: String(probe.batchEvidence || "not_proven"),
    batchPrefix: String(probe.batchPrefix || "") || null,
    queryKeyword: String(probe.params?.keyword || "") || null,
    exactSourceType: String(probe.exactSourceType || "") || null,
    exactSourceID: Number.isSafeInteger(Number(probe.exactSourceID))
      ? Number(probe.exactSourceID)
      : null,
    exactTaskCodePrefix: String(probe.exactTaskCodePrefix || "") || null,
    ...(Array.isArray(probe.dailyTaskCodes) ? {
      dailyTaskCodes: [...probe.dailyTaskCodes],
      dailyOpenTaskCodes: [...(probe.dailyOpenTaskCodes || probe.dailyTaskCodes)],
    } : {}),
    exactOwnerRoleKey: String(probe.exactOwnerRoleKey || "") || null,
    exactTaskGroup: String(probe.exactTaskGroup || "") || null,
    progressCounts:
      probe.progressCounts && typeof probe.progressCounts === "object"
        ? Object.fromEntries(
            Object.entries(probe.progressCounts).map(([key, value]) => [
              key,
              Number(value),
            ]),
          )
        : null,
    sampleOrderIDs: Array.isArray(probe.sampleOrderIDs)
      ? probe.sampleOrderIDs.filter((id) => Number.isSafeInteger(id) && id > 0)
      : [],
    moduleTotals:
      probe.moduleTotals && typeof probe.moduleTotals === "object"
        ? Object.fromEntries(
            Object.entries(probe.moduleTotals).map(([key, value]) => [
              key,
              Number(value),
            ]),
          )
        : null,
  };
}

export function buildManualAcceptanceCurrentBatchReadiness(readiness) {
  const contract = buildManualAcceptancePageDataContract();
  const readinessTargetById = new Map(
    (Array.isArray(readiness?.targets) ? readiness.targets : []).map(
      (target) => [target?.id, target],
    ),
  );
  const readinessProbeById = new Map(
    (Array.isArray(readiness?.probes) ? readiness.probes : []).map((probe) => [
      probe?.id,
      probe,
    ]),
  );
  return Object.fromEntries(
    contract.targets.map((contractTarget) => {
      const readinessTarget = readinessTargetById.get(contractTarget.id);
      const supportingById = new Map(
        (Array.isArray(readinessTarget?.supporting)
          ? readinessTarget.supporting
          : []
        ).map((probe) => [probe?.id, probe]),
      );
      return [
        contractTarget.id,
        {
          targetId: contractTarget.id,
          key: contractTarget.key,
          dataStatus: String(readinessTarget?.dataStatus || "missing"),
          expectedMinimum: Number(contractTarget.expectedMinimum),
          actual: Number.isSafeInteger(Number(readinessTarget?.actual))
            ? Number(readinessTarget.actual)
            : null,
          probes: contractTarget.probeIds.map((probeId) =>
            currentBatchProbeEvidence(
              readinessProbeById.get(probeId) || supportingById.get(probeId),
            ),
          ),
        },
      ];
    }),
  );
}

export function parseManualAcceptanceBrowserArgs(argv = []) {
  const options = {
    baseURL: "",
    backendURL: "",
    reportPath: DEFAULT_REPORT_PATH,
    sourceReportPath: DEFAULT_SOURCE_REPORT_PATH,
    factReportPath: DEFAULT_FACT_REPORT_PATH,
    readinessReportPath: "",
    datasetReportPath: "",
    targetAttestation: "",
    headed: false,
    plan: false,
    help: false,
    scenarioDemoSharedLocal: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "-h" || token === "--help") {
      options.help = true;
      continue;
    }
    if (token === "--headed") {
      options.headed = true;
      continue;
    }
    if (token === "--plan") {
      options.plan = true;
      continue;
    }
    if (token === "--scenario-demo-shared-local") {
      options.scenarioDemoSharedLocal = true;
      continue;
    }
    const [key, inlineValue] = token.startsWith("--")
      ? token.slice(2).split(/=(.*)/su, 2)
      : ["", ""];
    if (!key) throw new BrowserAcceptanceError(`不支持的参数：${token}`, 2);
    const value = inlineValue || argv[index + 1];
    if (!inlineValue) index += 1;
    if (!value || String(value).startsWith("--")) {
      throw new BrowserAcceptanceError(`参数 --${key} 缺少值`, 2);
    }
    if (key === "base-url") {
      options.baseURL = normalizeLocalBrowserURL(value, "--base-url");
      continue;
    }
    if (key === "backend-url") {
      options.backendURL = normalizeLocalBrowserURL(value, "--backend-url");
      continue;
    }
    if (key === "report") {
      options.reportPath = resolveManualAcceptanceBrowserReportPath(value);
      continue;
    }
    if (key === "source-report") {
      options.sourceReportPath = resolveManualAcceptanceBrowserInputReportPath(
        value,
        "--source-report",
      );
      continue;
    }
    if (key === "fact-report") {
      options.factReportPath = resolveManualAcceptanceBrowserInputReportPath(
        value,
        "--fact-report",
      );
      continue;
    }
    if (key === "readiness-report") {
      options.readinessReportPath =
        resolveManualAcceptanceBrowserInputReportPath(
          value,
          "--readiness-report",
        );
      continue;
    }
    if (key === "dataset-report") {
      options.datasetReportPath = resolveManualAcceptanceBrowserInputReportPath(
        value,
        "--dataset-report",
      );
      continue;
    }
    if (key === "target-attestation-json") {
      options.targetAttestation = parseManualAcceptanceTargetAttestation(value);
      continue;
    }
    throw new BrowserAcceptanceError(`不支持的参数：--${key}`, 2);
  }
  if (!options.help) {
    options.baseURL = normalizeLocalBrowserURL(options.baseURL, "--base-url");
    options.backendURL = normalizeLocalBrowserURL(
      options.backendURL,
      "--backend-url",
    );
    if (options.scenarioDemoSharedLocal) {
      assertScenarioDemoBrowserMode({
        ...options,
        target: SCENARIO_DEMO_TARGET,
      });
    }
  }
  return options;
}

export function getManualAcceptanceBrowserHelp() {
  return `用法：
  MANUAL_ACCEPTANCE_PASSWORD='<本地试用密码>' node scripts/qa/manual-acceptance-browser.mjs \\
    --base-url http://127.0.0.1:15200 \\
    --backend-url http://127.0.0.1:8310 \\
    --source-report output/qa/manual-acceptance/datasets/${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}/local/source/apply-report.json \\
    --fact-report output/qa/manual-acceptance/datasets/${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}/local/facts/apply-report.json \\
    --readiness-report output/qa/manual-acceptance/datasets/${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}/local/readiness/verify-report.json \\
    --dataset-report output/qa/manual-acceptance/datasets/${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}/local/dataset/apply-report.json \\
    --report output/qa/manual-acceptance/datasets/${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}/local/browser/report.json
  node scripts/qa/manual-acceptance-browser.mjs --plan \\
    --base-url http://127.0.0.1:15200 \\
    --backend-url http://127.0.0.1:8310
  node scripts/qa/manual-acceptance-browser.mjs --plan --scenario-demo-shared-local \\
    --base-url http://127.0.0.1:15200 --backend-url ${SCENARIO_DEMO_ORIGIN}

说明：
  只允许 localhost / 127.0.0.1 / ::1 或精确 https://demo.yoyoosun.net，不接受带凭据、路径、查询参数或跳转的 URL。
  真实验收只登录、读页面和切换只读页签，不点击新增、编辑、提交、完成、取消或过账动作。
  非 plan 模式必须提供同一 runner 生成的 dataset、source、facts 和 readiness 规范报告；缺少附件或岗位场景也会失败。
  --scenario-demo-shared-local 显式读取当前登记共享开发库的 volume 批次，只接受 datasets/${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}/scenario-demo/ 下原位 canonical 报告。必须有正式长期基线、全部阶段与当前代码指纹；不接受 local alias、lifecycle 复制报告、任意数据库或旧 acceptance 档。
  共享模式要求 clean Git SHA、正式运行版本、当前后端源码指纹和 migration 一致；开始业务与打印读取前及结束时核对运行身份和登记客户配置。SHA 与 local runtime version 分别记录。登录和知悉确认会写行政记录，不调用业务 mutation。
  本地报告只登录 demo_* 并读取 MANUAL_ACCEPTANCE_PASSWORD；customer-trial-133 只登录 uat_* 并固定使用 12345678，MANUAL_ACCEPTANCE_UAT_PASSWORD 如提供不得漂移，并使用精确系统信任 TLS 入口、对应报告和 --target-attestation-json。
  报告默认写入 output/qa/manual-acceptance/browser/report.json，不保存密码或登录令牌。
`;
}

function sanitizeDiagnostic(value) {
  return String(value ?? "")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [redacted]")
    .replace(
      /([?&](?:token|access_token|authorization)=)[^&\s]+/giu,
      "$1[redacted]",
    )
    .replace(
      /\b(password|accessToken|authorizationHeader)\b\s*[:=]\s*[^,}\s]+/giu,
      "$1=[redacted]",
    )
    .slice(0, 800);
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function fetchRequired(fetchImpl, url, label) {
  let response;
  try {
    response = await fetchImpl(url, { redirect: "error" });
  } catch (error) {
    throw new BrowserAcceptanceError(
      `${label} 无法访问：${sanitizeDiagnostic(error?.message)}`,
    );
  }
  if (!response.ok) {
    throw new BrowserAcceptanceError(`${label} 返回 HTTP ${response.status}`);
  }
  return response;
}

async function verifyRuntimePreflight({ baseURL, backendURL, fetchImpl }) {
  const healthURL = new URL("/healthz", `${backendURL}/`).toString();
  const customerConfigURL = new URL(
    "/customer-config.js",
    `${baseURL}/`,
  ).toString();
  const customerAssetURL = new URL(
    "/customer-assets/yoyoosun/favicon-yoyoosun.svg",
    `${baseURL}/`,
  ).toString();
  const healthResponse = await fetchRequired(
    fetchImpl,
    healthURL,
    "本地后端健康检查",
  );
  const configResponse = await fetchRequired(
    fetchImpl,
    customerConfigURL,
    "甲方前端配置",
  );
  const configText = await configResponse.text();
  if (
    !/customerKey\s*:\s*["']yoyoosun["']/u.test(configText) ||
    !configText.includes(COMPANY_NAME) ||
    !configText.includes(SYSTEM_NAME)
  ) {
    throw new BrowserAcceptanceError("当前前端端口不是 yoyoosun 甲方验收入口");
  }
  const assetResponse = await fetchRequired(
    fetchImpl,
    customerAssetURL,
    "甲方品牌图标",
  );
  const assetType = assetResponse.headers.get("content-type") || "";
  if (!assetType.includes("image/svg+xml")) {
    throw new BrowserAcceptanceError("甲方品牌图标未返回 SVG 内容");
  }
  return {
    healthURL,
    healthStatus: healthResponse.status,
    customerConfigURL,
    customerConfigStatus: configResponse.status,
    customerAssetURL,
    customerAssetStatus: assetResponse.status,
    customerAssetContentType: assetType,
    customerKey: CUSTOMER_KEY,
    companyName: COMPANY_NAME,
    systemName: SYSTEM_NAME,
    verified: true,
  };
}

function runtimeResourceURL(value) {
  try {
    const url = new URL(String(value || ""));
    return url.username || url.password ? "" : url.origin + url.pathname;
  } catch {
    return "";
  }
}

function isOptionalInjectedTelemetryEvent(event) {
  if (!["request", "response", "console"].includes(event.type)) return false;
  if (
    event.type === "console" &&
    !/^Failed to load resource:/u.test(event.message || "")
  )
    return false;
  try {
    const url = new URL(event.sourceURL || "");
    if (url.username || url.password) return false;
    return (
      (url.origin === "https://static.cloudflareinsights.com" &&
        /^\/beacon\.min\.js(?:\/[a-zA-Z0-9_-]{8,128})?$/u.test(url.pathname)) ||
      (url.origin === "https://demo.yoyoosun.net" &&
        url.pathname === "/cdn-cgi/rum")
    );
  } catch {
    return false;
  }
}

function attachRuntimeCollectors(page) {
  const events = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      events.push({
        type: "console",
        sourceURL: runtimeResourceURL(message.location().url),
        message: sanitizeDiagnostic(message.text()),
      });
    }
  });
  page.on("pageerror", (error) => {
    events.push({ type: "page", message: sanitizeDiagnostic(error?.message) });
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText || "";
    if (failure && failure !== "net::ERR_ABORTED") {
      events.push({
        type: "request",
        sourceURL: runtimeResourceURL(request.url()),
        message: sanitizeDiagnostic(
          `${request.method()} ${request.url()} ${failure}`,
        ),
      });
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      events.push({
        type: "response",
        sourceURL: runtimeResourceURL(response.url()),
        message: sanitizeDiagnostic(`${response.status()} ${response.url()}`),
      });
    }
  });
  return events;
}

async function waitForReadablePage(page) {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForLoadState("networkidle", { timeout: 750 }).catch(() => {});
  await page.waitForFunction(
    () => {
      const root = document.querySelector("#root");
      const text = document.body?.innerText?.replace(/\s+/gu, " ").trim() || "";
      return Boolean(root?.childElementCount && text.length >= 12);
    },
    null,
    { timeout: PAGE_TIMEOUT_MS },
  );
  await page.waitForTimeout(250);
}

async function selectLoginEntry(page, entryTarget) {
  const label = entryTarget === "mobile" ? "手机版" : "电脑版";
  const entry = page
    .locator(".ant-segmented-item")
    .filter({ hasText: label })
    .first();
  if (await entry.isVisible().catch(() => false)) await entry.click();
}

async function fillLoginForm(
  page,
  { username, password, entryTarget = "desktop" },
) {
  await page
    .getByLabel("账号")
    .waitFor({ state: "visible", timeout: LOGIN_TIMEOUT_MS });
  await selectLoginEntry(page, entryTarget);
  await page.getByLabel("账号").fill(username);
  await page.locator('input[type="password"]').fill(password);
}

async function acknowledgeLegalNoticeIfRequired(page, statusResponse) {
  await statusResponse;
  const gate = page.getByTestId("legal-notice-gate");
  const acknowledge = page.getByTestId("legal-notice-acknowledge");
  const required = await acknowledge
    .waitFor({ state: "visible", timeout: 1_000 })
    .then(() => true)
    .catch(() => false);
  if (!required) return false;
  await acknowledge.click();
  await gate.waitFor({ state: "hidden", timeout: LOGIN_TIMEOUT_MS });
  return true;
}

export async function awaitLoginSubmission({
  navigation,
  submit,
  legalNoticeStatus,
}) {
  const [, , legalNoticeStatusResponse] = await Promise.all([
    navigation,
    submit,
    legalNoticeStatus,
  ]);
  return legalNoticeStatusResponse;
}

export async function requireDesktopEntry(page) {
  await page.getByRole("heading", { name: COMPANY_NAME, exact: true }).waitFor({ timeout: PAGE_TIMEOUT_MS });
  await page.getByRole("button", { name: ENTRY_TARGET_LABELS[ENTRY_TARGET.DESKTOP], exact: true }).waitFor({ timeout: PAGE_TIMEOUT_MS });
  await page.getByRole("button", { name: "退出登录", exact: true }).waitFor({ timeout: PAGE_TIMEOUT_MS });
}

async function loginFormalAccountAttempt(
  browser,
  {
    baseURL,
    account,
    password,
    entryTarget = "desktop",
    fromPath = "/admin-login",
  },
) {
  const context = await browser.newContext({
    viewport:
      entryTarget === "mobile"
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const events = attachRuntimeCollectors(page);
  try {
    await page.goto(new URL(fromPath, `${baseURL}/`).toString(), {
      waitUntil: "domcontentloaded",
    });
    if (new URL(page.url()).pathname !== "/admin-login") {
      await page.waitForURL((url) => url.pathname === "/admin-login", {
        timeout: LOGIN_TIMEOUT_MS,
      });
    }
    await fillLoginForm(page, {
      username: account.username,
      password,
      entryTarget,
    });
    const legalNoticeStatus = waitForLegalNoticeStatus(page, LOGIN_TIMEOUT_MS);
    const legalNoticeStatusResponse = await awaitLoginSubmission({
      navigation: page.waitForURL((url) => url.pathname !== "/admin-login", {
        timeout: LOGIN_TIMEOUT_MS,
      }),
      submit: page.locator('button[type="submit"]').first().click(),
      legalNoticeStatus,
    });
    const landingPath = new URL(page.url()).pathname;
    if (entryTarget === "desktop") {
      // 登录后的默认业务汇总会读取业务数据；验收账号建态只需入口页，
      // 立即转到轻量只读入口，避免连续十个账号把本地 BBR 保护器压满。
      await page.goto(new URL("/entry", `${baseURL}/`).toString(), {
        waitUntil: "domcontentloaded",
      });
    }
    const legalNoticeAcknowledged = await acknowledgeLegalNoticeIfRequired(
      page,
      legalNoticeStatusResponse,
    );
    await waitForReadablePage(page);
    const visibleText = await page.locator("body").innerText();
    if (entryTarget === "desktop") await requireDesktopEntry(page);
    if (entryTarget === "mobile") {
      const expectedPath = new URL(fromPath, `${baseURL}/`).pathname;
      if (new URL(page.url()).pathname !== expectedPath) {
        throw new BrowserAcceptanceError(
          `${account.username} 岗位任务端登录偏离：expected=${expectedPath} actual=${new URL(page.url()).pathname}`,
        );
      }
      await page.locator(".mobile-role-tasks-page").waitFor({
        state: "visible",
        timeout: PAGE_TIMEOUT_MS,
      });
    }
    const runtimeEvents = partitionTargetRuntimeEvents(
      { group: "auth" },
      events,
    );
    if (runtimeEvents.blocking.length > 0) {
      const error = new BrowserAcceptanceError(
        `${account.username} 登录出现浏览器错误：${runtimeEvents.blocking.map((item) => item.message).join("；")}`,
      );
      error.runtimeErrors = runtimeEvents.blocking.map((item) => ({ ...item }));
      throw error;
    }
    return {
      storageState: await context.storageState(),
      result: {
        username: account.username,
        roleKey: account.roleKey,
        entryTarget,
        passed: true,
        landingPath,
        verificationPath: new URL(page.url()).pathname,
        legalNoticeAcknowledged,
        expectedRuntimeWarnings: runtimeEvents.expected,
        customerBrandVisible:
          visibleText.includes(COMPANY_NAME) ||
          visibleText.includes(SYSTEM_NAME),
      },
    };
  } catch (error) {
    const runtimeEvents = partitionTargetRuntimeEvents(
      { group: "auth" },
      events,
    );
    error.runtimeErrors = runtimeEvents.blocking.map((item) => ({ ...item }));
    error.expectedRuntimeWarnings = runtimeEvents.expected;
    throw error;
  } finally {
    await context.close();
  }
}

export function isRetryableFormalLoginRateLimitFailure(error) {
  return isRetryableTargetRateLimitFailure({
    passed: false,
    runtimeErrors: Array.isArray(error?.runtimeErrors)
      ? error.runtimeErrors
      : [],
  });
}

export async function runFormalLoginWithRateLimitRetry(
  runAttempt,
  {
    waitImpl = wait,
    maxAttempts = TARGET_RATE_LIMIT_MAX_ATTEMPTS,
    retryDelayMs = TARGET_RATE_LIMIT_RETRY_DELAY_MS,
  } = {},
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await runAttempt(attempt);
    } catch (error) {
      if (
        !isRetryableFormalLoginRateLimitFailure(error) ||
        attempt === maxAttempts
      ) {
        throw error;
      }
      await waitImpl(retryDelayMs * attempt);
    }
  }
  throw new BrowserAcceptanceError("正式账号登录未执行");
}

async function loginFormalAccount(browser, options) {
  return runFormalLoginWithRateLimitRetry(() =>
    loginFormalAccountAttempt(browser, options),
  );
}

async function readTaskInformationBrowserAccount(page) {
  return page.evaluate(async () => {
    const token = localStorage.getItem("admin_access_token");
    if (!token) throw new Error("未找到当前浏览器会话");
    const response = await fetch("/rpc/auth", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: "manual-task-information-account", method: "me", params: {} }),
    });
    const payload = await response.json();
    if (!response.ok || payload?.result?.code !== 0) throw new Error("当前浏览器会话核对失败");
    const profile = payload.result.data;
    return {
      username: profile?.username,
      roles: (profile?.roles || []).map((role) => role.role_key || role.key),
    };
  });
}

export async function runManualAcceptanceTaskInformationBrowser(browser, {
  baseURL, password, taskInformation, desktopStorageStates = new Map(), mobileStorageStates = new Map(),
}) {
  const samples = taskInformation?.samples;
  assert.equal(samples?.length, 11, "task information requires the current 11 local account samples");
  const checks = [];
  for (const sample of samples) {
    for (const device of ["desktop", "mobile"]) {
      const account = { username: sample.username, roleKey: sample.role };
      const storage = device === "mobile" ? mobileStorageStates : desktopStorageStates;
      if (!storage.has(account.username)) {
        const login = await loginFormalAccount(browser, {
          baseURL, account, password, entryTarget: device,
          ...(device === "mobile" ? { fromPath: `/m/${sample.role}/tasks` } : {}),
        });
        storage.set(account.username, login.storageState);
        await wait(AUTH_PACE_MS);
      }
      const context = await browser.newContext({
        storageState: storage.get(account.username),
        viewport: device === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      });
      try {
        const page = await context.newPage();
        const runtimeEvents = attachRuntimeCollectors(page);
        const writes = [];
        page.on("request", (request) => {
          if (!new URL(request.url()).pathname.startsWith("/rpc/") || request.method() !== "POST") return;
          const method = request.postDataJSON()?.method;
          if (/^(create|save|update|delete|complete|reject|block|resume|approve|withdraw|cancel|execute|post|upload)_/u.test(method || "")) writes.push(method);
        });
        const route = manualAcceptanceTaskInformationRoutes(sample.taskID, sample.role)[device];
        assert.equal(sample.routes[device], route, "task information route differs from the current task");
        await page.goto(new URL(route, baseURL).toString(), { waitUntil: "domcontentloaded" });
        const info = page.locator(".workflow-task-information:visible");
        const pick = page.locator(`[data-task-code="${sample.taskCode}"]:visible`);
        const sharedChoice = page.locator(".workflow-business-chain__task:visible")
          .filter({ has: page.getByText("分享的任务", { exact: true }) }).getByRole("button").first();
        const infoTab = page.getByRole("tab", { name: /任务信息/u });
        await info.or(pick).or(sharedChoice).or(infoTab).first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        if (!(await info.count())) {
          if (await sharedChoice.count()) await sharedChoice.click();
          else if (await pick.count()) await pick.first().click();
          await info.or(infoTab).first().waitFor({ timeout: PAGE_TIMEOUT_MS });
          if (!(await info.count())) await infoTab.first().click();
        }
        await info.first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        const signedIn = await readTaskInformationBrowserAccount(page);
        assert.equal(signedIn.username, sample.username);
        assert.ok(signedIn.roles.includes(sample.role), `${signedIn.username} 未分配当前任务的岗位`);
        const overview = info.getByRole("region", { name: "任务信息", exact: true });
        const sourceLabel = formatWorkflowTaskSource({ source_type: sample.sourceType, source_no: sample.sourceNo });
        await overview.getByText(sourceLabel, { exact: true }).first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        const dataButton = overview.getByRole("button", { name: "任务资料", exact: true });
        const backToInfo = page.getByRole("button", { name: "返回任务信息", exact: true }).first();
        await dataButton.click();
        const taskNumber = overview.locator(".workflow-task-info-card__details");
        await taskNumber.getByText(sample.taskNo, { exact: true }).first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        const imageSelector = ".workflow-task-information .workflow-task-info-card__identity .erp-business-image-thumbnail img";
        await page.waitForFunction((selector) =>
          [...document.querySelectorAll(selector)].some((img) => img.getClientRects().length && img.complete && img.naturalWidth > 0), imageSelector, { timeout: PAGE_TIMEOUT_MS });
        const business = info.getByRole("region", { name: "业务资料", exact: true });
        const values = business.locator("dd:visible, td:visible, .ant-descriptions-item-content:visible")
          .filter({ hasText: /[\p{L}\p{N}]/u }).filter({ hasNotText: /^\s*(暂无.*|未记录|待确认)\s*$/u });
        await values.first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        const businessFields = await values.count();
        await backToInfo.click();
        await dataButton.and(page.locator(":focus")).waitFor({ timeout: PAGE_TIMEOUT_MS });

        const progress = info.getByRole("region", { name: "相关工作", exact: true });
        const current = progress.locator(`[data-task-row="${sample.taskID}"]`);
        const source = sample.document.sources.find((entry) => entry.key === sample.document.key);
        assert.ok(source?.no);
        if (sample.document.sources.length > 1) {
          await progress.getByRole("combobox", { name: "选择进度单据" }).click();
          await page.getByRole("option", { name: source.no, exact: true }).click();
        }
        const documentScope = sample.document.sources.length === 1 && source.no === sample.sourceNo
          ? overview : progress.locator(".workflow-task-progress-tree__scope");
        await documentScope.getByText(source.no, { exact: false }).first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        await progress.getByRole("status").first().waitFor({ state: "hidden", timeout: PAGE_TIMEOUT_MS });
        assert.equal((await progress.getByRole("alert").count()), 0);
        const expand = progress.getByRole("button", { name: "展开相关工作", exact: true });
        if (await expand.count()) await expand.click();
        const tabs = progress.getByRole("tablist", { name: "相关工作分类" }).getByRole("tab");
        await tabs.first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        assert.equal(await tabs.count(), 3);
        const relatedSelector = sample.relatedTaskIDs.map((id) => `[data-task-row="${id}"][data-related="true"]`).join(",");
        const related = progress.locator(relatedSelector);
        let relatedID, relatedTab;
        for (const tab of await tabs.all()) {
          await tab.click();
          assert.equal(await current.count(), 0, "相关工作不重复本任务");
          if (!relatedID && await related.count()) {
            relatedID = await related.first().getAttribute("data-task-row");
            relatedTab = tab;
          }
        }
        assert.ok(relatedID, "三个分类中没有找到当前样本的关联任务");
        const relatedScope = progress.locator(`[data-task-row="${relatedID}"]`);
        await relatedTab.click();
        await relatedScope.getByRole("button").click();
        const association = relatedScope.locator(".workflow-task-progress-tree__detail").filter({ hasText: /直接关联/u });
        await association.waitFor({ timeout: PAGE_TIMEOUT_MS });

        const records = info.getByTestId("workflow-task-event-trail");
        await records.getByRole("button", { name: "展开记录", exact: true }).click();
        const own = records.getByRole("button", { name: "只看本任务", exact: true });
        if (await own.count()) await own.click();
        await records.locator("ol li").first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        const visibleRecords = await records.locator("ol li").count();

        const flow = info.getByRole("region", { name: "本次流程", exact: true });
        const summary = flow.locator(".workflow-task-steps");
        await summary.waitFor({ timeout: PAGE_TIMEOUT_MS });
        const before = await summary.innerText();
        await flow.getByRole("button", { name: "查看流程详情", exact: true }).click();
        const stages = flow.getByRole("list", { name: "本次流程步骤", exact: true }).locator(":scope > li");
        await stages.first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        assert.equal(await stages.count(), sample.flow.steps);
        assert.equal(await summary.innerText(), before);
        await flow.getByRole("button", { name: "收起流程详情", exact: true }).click();
        await stages.first().waitFor({ state: "hidden", timeout: PAGE_TIMEOUT_MS });
        assert.equal(await summary.innerText(), before);
        assert.equal(await association.isVisible(), true);
        await documentScope.getByText(source.no, { exact: false }).first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        await progress.getByRole("button", { name: "收起相关工作", exact: true }).click();
        await expand.click();
        await relatedScope.waitFor({ timeout: PAGE_TIMEOUT_MS });
        await dataButton.click();
        await taskNumber.getByText(sample.taskNo, { exact: true }).first().waitFor({ timeout: PAGE_TIMEOUT_MS });
        await backToInfo.click();
        assert.equal(new URL(page.url()).pathname, new URL(route, baseURL).pathname);
        assert.deepEqual(writes, []);
        const errors = partitionTargetRuntimeEvents({ group: device }, runtimeEvents).blocking;
        assert.deepEqual(errors, []);
        checks.push({
          username: signedIn.username, role: sample.role, device, taskID: sample.taskID, taskNo: sample.taskNo,
          sourceNo: sample.sourceNo, businessFields, flowSteps: sample.flow.steps, document: source.no,
          relatedTaskID: Number(relatedID), visibleRecords, imageDecoded: true, continuedAfterReturn: true, identityVerified: true,
        });
      } catch (error) {
        throw new BrowserAcceptanceError(`${sample.username} ${device} 任务 ${sample.taskNo} 验收失败：${error.message}`);
      } finally {
        await context.close();
      }
    }
  }
  return { passed: true, checks };
}

async function readVisibleTextSummary(page) {
  return page.evaluate(() => {
    const text = document.body?.innerText?.replace(/\s+/gu, " ").trim() || "";
    const heading =
      [...document.querySelectorAll("h1,h2,h3,h4")]
        .map((item) => item.textContent?.replace(/\s+/gu, " ").trim() || "")
        .find(Boolean) || "";
    return {
      textLength: text.length,
      textSample: text.slice(0, 240),
      heading: heading.slice(0, 120),
      companyVisible: text.includes("东莞市永绅玩具有限公司"),
      systemNameVisible: text.includes("业务管理"),
    };
  });
}

function largestTotalFromTexts(texts) {
  const values = texts.flatMap((text) =>
    [...String(text || "").matchAll(/(?:共|总计)\s*(\d+)\s*条/gu)].map(
      (match) => Number(match[1]),
    ),
  );
  return values.length ? Math.max(...values) : 0;
}

export function evaluatePrintPreviewEvidence(
  { entryVisible, rendererVisible, rendererTextLength },
  minimumRecords,
) {
  const observedTotal =
    entryVisible && rendererVisible && Number(rendererTextLength) >= 40 ? 1 : 0;
  const minimumSatisfied = observedTotal >= Number(minimumRecords);
  return {
    status: minimumSatisfied ? "minimum_proven" : "not_proven",
    evidenceSource: "visible fixed print preview renderer DOM",
    observedTotal,
    minimumRecords,
    minimumSatisfied,
    entryVisible: Boolean(entryVisible),
    rendererVisible: Boolean(rendererVisible),
    rendererTextLength: Number(rendererTextLength) || 0,
  };
}

export function evaluatePrintSourceMinimumEvidence({
  sourcePrefix,
  visibleRows,
  matchingCurrentBatchRows,
  paginationTexts = [],
  filteredTotal = null,
  minimumRecords,
}) {
  const renderedRows = Number(visibleRows) || 0;
  const matchingRows = Number(matchingCurrentBatchRows) || 0;
  const currentBatchRowsOnly =
    renderedRows > 0 && matchingRows === renderedRows;
  const paginationTotal = largestTotalFromTexts(paginationTexts);
  const hasFilteredTotal =
    Number.isSafeInteger(filteredTotal) && filteredTotal >= 0;
  const totalsAgree =
    !hasFilteredTotal ||
    paginationTotal === 0 ||
    filteredTotal === paginationTotal;
  const observedTotal =
    currentBatchRowsOnly && totalsAgree
      ? Math.max(
          renderedRows,
          hasFilteredTotal ? filteredTotal : paginationTotal,
        )
      : 0;
  const minimumSatisfied =
    currentBatchRowsOnly && observedTotal >= Number(minimumRecords);
  return {
    status: minimumSatisfied
      ? "minimum_proven"
      : renderedRows > 0
        ? "page_has_data_minimum_not_proven"
        : "not_proven",
    evidenceSource:
      "current batch source-prefix search and visible table/filtered-total DOM",
    sourcePrefix,
    visibleRows: renderedRows,
    matchingCurrentBatchRows: matchingRows,
    currentBatchRowsOnly,
    paginationTotal,
    filteredTotal,
    totalsAgree,
    observedTotal,
    minimumRecords,
    minimumSatisfied,
  };
}

export function buildPrintWorkspaceDataEvidence(proof, minimumRecords) {
  const sourceEvidence = proof?.sourceDataEvidence || {};
  const observedTotal = Number(sourceEvidence.observedTotal) || 0;
  const minimumSatisfied =
    sourceEvidence.minimumSatisfied === true &&
    Number(sourceEvidence.minimumRecords) === Number(minimumRecords) &&
    observedTotal >= Number(minimumRecords);
  return {
    ...sourceEvidence,
    status: minimumSatisfied
      ? "minimum_proven"
      : observedTotal > 0
        ? "page_has_data_minimum_not_proven"
        : "not_proven",
    evidenceSource:
      sourceEvidence.evidenceSource ||
      "bound current-batch business source record proof",
    observedTotal,
    minimumRecords,
    minimumSatisfied,
  };
}

async function readPrintPreviewEvidence(page, target) {
  const entry = page.getByText("模板预览入口", { exact: true });
  const action = page.getByRole("button", {
    name: /打开可编辑打印窗口/u,
  });
  const renderer = page
    .locator(
      ".erp-material-contract-paper--preview, .erp-print-paper, .erp-engineering-print-paper",
    )
    .first();
  await entry.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  await action.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  await renderer.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  const rendererText = String(await renderer.innerText()).trim();
  const evidence = evaluatePrintPreviewEvidence(
    {
      entryVisible: await entry.isVisible(),
      rendererVisible: await renderer.isVisible(),
      rendererTextLength: rendererText.length,
    },
    target.minimumRecords,
  );
  if (!evidence.minimumSatisfied) {
    throw new BrowserAcceptanceError(
      `${target.title} 未证明至少 ${target.minimumRecords} 份固定样例`,
    );
  }
  return evidence;
}

export function readScopedPageTotal(texts = []) {
  const parsed = texts.flatMap((text) => {
    const value = String(text || "")
      .replaceAll(",", "")
      .trim();
    const match = value.match(
      /^(?:第\s*\d+\s*[-–]\s*\d+\s*(?:条|项|单)\s*[/，]\s*共|共|不限状态，\s*共|全部状态，\s*共)\s*(\d+)\s*(?:条|项|单|个员工账号)$/u,
    );
    const filteredAccounts = value.match(/^命中\s*(\d+)\/\d+\s*个员工账号$/u);
    const compactStatus = value.match(/^(?:不限状态|全部状态)\s+(\d+)$/u);
    return match || filteredAccounts || compactStatus
      ? [Number((match || filteredAccounts || compactStatus)[1])]
      : [];
  });
  return {
    total: parsed.length && new Set(parsed).size === 1 ? parsed[0] : null,
    consistent: parsed.length > 0 && new Set(parsed).size === 1,
    sources: texts,
  };
}

export function shipmentListReady(expectedCount) {
  const group = document.querySelector(
    '[role="group"][aria-label="出货单状态"][aria-busy="false"]',
  );
  const all = group?.querySelector(
    'button[aria-pressed="true"],.ant-select-selection-item',
  );
  const label =
    all?.getAttribute("aria-label") || all?.textContent?.trim() || "";
  const match = label.match(
    /^不限状态(?:，\s*共\s*([\d,]+)\s*条|\s+([\d,]+))$/u,
  );
  const total = match
    ? Number((match[1] || match[2]).replaceAll(",", ""))
    : null;
  return (
    total === Number(expectedCount) &&
    document.querySelectorAll(".ant-table-tbody > tr.ant-table-row").length > 0
  );
}

// Loading audit records clears the previous result before the delayed spinner is
// visible. The scoped total and real rows, rather than spinner absence, prove ready.
export function environmentAuditListReady(minimum) {
  const root = document.querySelector(".erp-audit-records-page");
  if (!root) return false;
  const visible = (node) => {
    const rect = node.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      window.getComputedStyle(node).visibility !== "hidden"
    );
  };
  if (
    [
      ...root.querySelectorAll(
        '.ant-spin-spinning,[aria-busy="true"],.ant-alert-error,.erp-audit-records-page__scope',
      ),
    ].some(visible)
  )
    return false;
  const texts = [...root.querySelectorAll(".ant-pagination-total-text")]
    .filter(visible)
    .map((node) => node.textContent?.trim() || "");
  const totals = texts
    .map((text) => text.match(/^共\s*([\d,]+)\s*条$/u))
    .map((match) => (match ? Number(match[1].replaceAll(",", "")) : null));
  return (
    totals.length > 0 &&
    totals.every(
      (total) =>
        Number.isSafeInteger(total) && total >= minimum && total === totals[0],
    ) &&
    [...root.querySelectorAll(".ant-table-tbody > tr.ant-table-row")].some(
      visible,
    )
  );
}

// This snapshot reads only the result table, its pagination and selected status
// scope. Other page numbers (amounts, IDs or navigation badges) are not totals.
export function readListDOMSnapshot() {
  const visible = (node) => {
    const rect = node.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      window.getComputedStyle(node).visibility !== "hidden"
    );
  };
  const rows = [
    ...document.querySelectorAll(".ant-table-tbody > tr.ant-table-row"),
  ]
    .filter(visible)
    .map((row) => ({
      key:
        row.getAttribute("data-row-key") ||
        row.getAttribute("data-task-id") ||
        "",
      taskCode:
        row.getAttribute("data-task-code") ||
        row
          .querySelector(
            '[data-copyable-column="task_code"] .erp-business-table-copyable-cell__content',
          )
          ?.getAttribute("title") ||
        "",
      shipmentNo: row
        .querySelector('[data-copyable-column="shipment_no"] .erp-business-table-copyable-cell__content')
        ?.getAttribute("title") || "",
      text: row.textContent?.replace(/\s+/gu, " ").trim() || "",
      cells: [...row.querySelectorAll("td")].map(
        (cell) => cell.textContent?.replace(/\s+/gu, " ").trim() || "",
      ),
    }));
  const totalTexts = [
    ...document.querySelectorAll(
      '.ant-pagination-total-text,.erp-task-pagination [role="status"]',
    ),
  ]
    .filter(visible)
    .map((node) => node.textContent || "");
  const selectedStatusLabels = [
    ...document.querySelectorAll(
      '.erp-business-status-filters[aria-busy="false"] button[aria-pressed="true"],.erp-business-status-filter-compact-wrap[aria-busy="false"] .ant-select-selection-item',
    ),
  ]
    .filter(visible)
    .map((node) => node.getAttribute("aria-label") || node.textContent || "");
  const headers = [...document.querySelectorAll(".ant-table-thead th")]
    .filter(visible)
    .map((node) => node.textContent?.replace(/\s+/gu, " ").trim() || "");
  return {
    rows,
    headers,
    totalTexts: [...totalTexts, ...selectedStatusLabels],
    busy: [
      ...document.querySelectorAll('.ant-spin-spinning,[aria-busy="true"]'),
    ].some(visible),
  };
}

export function readMobileTaskTotal(tabKey, ariaLabel = "") {
  const pattern =
    tabKey === "done"
      ? /^已办任务共\s*(\d+)\s*条，当前已加载\s*\d+\s*条$/u
      : /^全部，\s*共\s*(\d+)\s*条$/u;
  const match = String(ariaLabel).match(pattern);
  return match ? Number(match[1]) : null;
}

export function evaluateBusinessDashboardEvidence(metrics, requirements) {
  const actual =
    Number.isSafeInteger(metrics?.total) && metrics.total >= 0
      ? metrics.total
      : null;
  const ids = Array.isArray(metrics?.ids) ? metrics.ids : [];
  const sources = requirements.map((item) => ({
    ...item,
    actual,
    minimumSatisfied:
      actual !== null && actual >= item.minimumRecords && ids.length > 0,
  }));
  const minimumSatisfied =
    sources.length > 0 && sources.every((item) => item.minimumSatisfied);
  return {
    status: minimumSatisfied ? "minimum_proven" : "not_proven",
    evidenceSource: "progress table and filtered total",
    sources,
    observedTotal: actual ?? 0,
    sampleOrderIDs: ids,
    minimumRecords: requirements[0]?.minimumRecords ?? 0,
    minimumSatisfied,
  };
}

export function evaluateBusinessDashboardCurrentBatchEvidence({
  evidence,
  currentBatch,
  baselineProven = false,
}) {
  const probes = new Map(
    (currentBatch?.probes || []).map((probe) => [probe.id, probe]),
  );
  const projection = probes.get(BUSINESS_DASHBOARD_PROJECTION_PROBE_ID);
  const projectionProven =
    baselineProven &&
    projection?.status === "pass" &&
    BUSINESS_DASHBOARD_PROJECTION_BATCH_EVIDENCE.has(projection?.batchEvidence);
  const projectionCountSatisfied =
    projectionProven &&
    projection.progressCounts?.total === evidence.observedTotal;
  const idsBound =
    evidence.sampleOrderIDs.length > 0 &&
    evidence.sampleOrderIDs.every((id) =>
      projection?.sampleOrderIDs?.includes(id),
    );
  const sources = evidence.sources.map((source) => ({
    ...source,
    batchProven:
      probes.get(source.probeId)?.status === "pass" &&
      probes.get(source.probeId)?.batchEvidence !== "not_proven",
    projectionCountSatisfied,
  }));
  const currentBatchBound =
    currentBatch?.dataStatus === "pass" &&
    projectionCountSatisfied &&
    idsBound &&
    sources.every((source) => source.batchProven);
  const minimumSatisfied = evidence.minimumSatisfied && currentBatchBound;
  return {
    ...evidence,
    sources,
    projectionProven,
    currentBatchBound,
    minimumSatisfied,
    status: minimumSatisfied ? "minimum_proven" : "not_proven",
  };
}

export function browserProjectionBaselineProven(binding) {
  const baseline = binding?.dataset?.baseline;
  if (baseline?.exactEmptyBusinessBaseline === true) return true;
  return (
    binding?.target === SCENARIO_DEMO_TARGET &&
    binding?.dataset?.targetAlias === SCENARIO_DEMO_TARGET &&
    baseline?.lifecycle === "long-lived" &&
    baseline.currentStageLogicVerified === true &&
    baseline.legacyDataPreserved === true &&
    baseline.exactEmptyBusinessBaseline === false &&
    baseline.databaseName === binding?.runtimeIdentity?.databaseName &&
    binding?.runtimeIdentity?.proof === "matched-v1"
  );
}

function dailyBrowserTaskProbe(currentBatch, roleKey) {
  return currentBatch?.probes?.find((probe) =>
    probe.exactOwnerRoleKey === roleKey && probe.batchEvidence === "exact_references" &&
    probe.status === "pass" && probe.dailyOpenTaskCodes?.length > 0);
}

async function readDailyTaskPageEvidence(page, target, currentBatch, probe, { mobile = false } = {}) {
  if (currentBatch.dataStatus !== "pass" || currentBatch.actual <= 0) {
    throw new BrowserAcceptanceError(`${target.title} 未绑定本批来源任务读回`);
  }
  const rowSelector = mobile ? ".erp-mobile-list-item[data-task-code]" : ".erp-task-table-row[data-task-code]";
  const found = await page.waitForFunction((selector) => {
    const rows = [...document.querySelectorAll(selector)].filter((node) => {
      const { width, height } = node.getBoundingClientRect();
      return width > 0 && height > 0;
    });
    const withImages = rows.filter((node) =>
      [...node.querySelectorAll(".erp-business-image-thumbnail img")].some((img) => img.complete && img.naturalWidth > 1));
    return withImages.length ? {
      rowCount: rows.length,
      withImage: withImages.length,
      codes: withImages.map((node) => node.getAttribute("data-task-code")),
    } : false;
  }, rowSelector, { timeout: PAGE_TIMEOUT_MS });
  const defaults = await found.jsonValue();
  let matched = defaults.codes.find((code) => probe.dailyOpenTaskCodes.includes(code));
  if (!matched) {
    matched = probe.dailyOpenTaskCodes[0];
    const input = mobile
      ? page.getByPlaceholder("搜任务或单号", { exact: true })
      : page.locator('input[aria-label^="可搜索：任务编号"],input[placeholder*="搜单号"]').filter({ visible: true }).first();
    await input.fill(matched);
    await input.press("Enter");
    await page.waitForFunction(({ selector, code }) => [...document.querySelectorAll(selector)].some((row) =>
      row.getAttribute("data-task-code") === code && [...row.querySelectorAll(".erp-business-image-thumbnail img")]
        .some((img) => img.complete && img.naturalWidth > 1)), { selector: rowSelector, code: matched },
      { timeout: PAGE_TIMEOUT_MS });
    await input.fill("");
    await input.press("Enter");
  }
  if (!matched) throw new BrowserAcceptanceError(`${target.title} 默认任务中没有匹配的同批图样任务`);
  return {
    status: "minimum_proven",
    minimumSatisfied: true,
    currentBatchBound: true,
    currentBatchActual: currentBatch.actual,
    evidenceSource: "default task list decoded a product image and matched a current source task",
    defaultRows: defaults.rowCount,
    visibleDefaultImages: defaults.withImage,
    matchedTaskCode: matched,
  };
}

async function readDashboardEvidence(page, target, datasetBinding) {
  const currentBatch = requireCurrentBatchTargetEvidence(
    target,
    datasetBinding,
  );
  if (target.key === "global-dashboard") {
    const probe = currentBatch.probes.find((item) => item.id === "sales-orders");
    const prefix = probe?.batchPrefix;
    if (!prefix || probe.batchEvidence !== "prefix_filtered" || probe.queryKeyword !== prefix) {
      throw new BrowserAcceptanceError("业务汇总缺少已核对的本批销售订单前缀");
    }
    const summary = page.getByRole("region", { name: "业务汇总明细", exact: true });
    const search = summary.getByPlaceholder("订单号、产品或款号");
    await search.fill(prefix);
    await search.press("Enter");
    const orderNumbers = new Set();
    let previousFirstRow = "";
    while (orderNumbers.size < target.minimumRecords) {
      const result = await page.waitForFunction(({ prefix, previousFirstRow }) => {
        const area = document.querySelector(".erp-workbench-summaries");
        if (!area || area.querySelector(".ant-spin-spinning")) return false;
        const rows = [...area.querySelectorAll("tbody tr[data-row-key]")];
        const first = rows[0]?.dataset.rowKey;
        if (!first || first === previousFirstRow) return false;
        const numbers = rows.map((row) => row.querySelector("button.ant-btn-link")?.textContent.trim());
        return numbers.every((number) => number?.startsWith(prefix)) ? { first, numbers } : false;
      }, { prefix, previousFirstRow }, { timeout: PAGE_TIMEOUT_MS });
      const { first, numbers } = await result.jsonValue();
      previousFirstRow = first;
      for (const number of numbers) orderNumbers.add(number);
      const next = summary.locator(".ant-pagination-next:not(.ant-pagination-disabled) button");
      if (orderNumbers.size >= target.minimumRecords || !(await next.count())) break;
      await next.click();
    }
    const minimumSatisfied = currentBatch.actual >= target.minimumRecords && orderNumbers.size >= target.minimumRecords;
    return {
      status: minimumSatisfied ? "minimum_proven" : "page_has_data_minimum_not_proven",
      minimumRecords: target.minimumRecords, minimumSatisfied, observedTotal: orderNumbers.size,
      currentBatchBound: true, currentBatchActual: currentBatch.actual,
      evidenceSource: "distinct current-batch sales order numbers visible in workbench summary rows",
    };
  }
  if (target.key === "business-dashboard") {
    await page.getByRole("tab", { name: "订单交付", exact: true }).click();
    await page.getByRole("button", { name: /^筛选进度/u }).click();
    const filters = page.getByRole("dialog", { name: "筛选进度", exact: true });
    const clear = filters.getByRole("button", { name: "清空筛选", exact: true });
    if (await clear.isEnabled()) await clear.click();
    await filters
      .getByRole("group", { name: "记录范围", exact: true })
      .getByRole("button", { name: "全部记录", exact: true })
      .click();
    await filters.getByRole("button", { name: "收起", exact: true }).click();
    const search = page.getByRole("textbox", {
      name: "搜索订单、客户或产品",
      exact: true,
    });
    await search.fill("");
    await search.press("Enter");
    await page.waitForURL((url) => url.searchParams.get("scope") === "all", {
      timeout: PAGE_TIMEOUT_MS,
    });
    await page
      .locator("tr.erp-progress-row[data-progress-order-id]")
      .first()
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
    const pagination = page
      .getByRole("navigation", { name: "进度分页", exact: true })
      .getByRole("status");
    const expectedTotal = currentBatch.probes.find(
      (probe) => probe.id === BUSINESS_DASHBOARD_PROJECTION_PROBE_ID,
    )?.progressCounts?.total;
    await pagination
      .filter({ hasText: new RegExp(`共 ${expectedTotal} 条$`, "u") })
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
    const totals = await pagination.allTextContents();
    const scopedTotal = readScopedPageTotal(totals);
    if (!scopedTotal.consistent)
      throw new BrowserAcceptanceError("交付进度缺少明确的全部订单分页总数");
    const metrics = {
      total: scopedTotal.total,
      ids: await page
        .locator("tr.erp-progress-row[data-progress-order-id]")
        .evaluateAll((rows) =>
          rows.map((row) => Number(row.dataset.progressOrderId)),
        ),
    };
    const evidence = evaluateBusinessDashboardCurrentBatchEvidence({
      evidence: evaluateBusinessDashboardEvidence(
        metrics,
        target.dataEvidenceRequirements,
      ),
      currentBatch,
      baselineProven: browserProjectionBaselineProven(datasetBinding),
    });
    await page.locator("tr.erp-progress-row").first().getByRole("radio").check();
    await page.getByRole("button", { name: "查看交付详情", exact: true }).click();
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("tabpanel", { name: "业务追溯", exact: true }).waitFor();
    const expectedPath = "/erp/business-dashboard";
    const selected = "orders:" + metrics.ids[0];
    await page.waitForURL((url) =>
      url.pathname === expectedPath && url.searchParams.get("selected") === selected,
      { timeout: PAGE_TIMEOUT_MS },
    );
    return {
      ...evidence,
      quantityScope: {
        mode: "current_batch_projection",
        unit: "sales-orders",
        total: metrics.total,
        scope: { view: "orders", lifecycle: "all", search: "" },
        totalSources: totals,
      },
      currentBatchProof: {
        applicable: true,
        sampleOrderIDs: metrics.ids,
        projectionBound: evidence.currentBatchBound,
      },
      navigationProof: {
        expectedPath,
        actualPath: new URL(page.url()).pathname,
        selected,
        passed: new URL(page.url()).pathname === expectedPath,
      },
    };
  }
  throw new BrowserAcceptanceError(`${target.title} 缺少页面数据证据读取器`);
}

function requireCurrentBatchTargetEvidence(target, datasetBinding) {
  const currentBatch =
    datasetBinding?.readiness?.currentBatchTargets?.[
      target.dataContractTargetId
    ];
  if (
    !currentBatch ||
    currentBatch.dataStatus !== "pass" ||
    !Number.isSafeInteger(currentBatch.actual) ||
    !Array.isArray(currentBatch.probes) ||
    currentBatch.probes.length !== target.readinessProbeIds.length ||
    currentBatch.probes.some(
      (probe, index) =>
        probe.id !== target.readinessProbeIds[index] || probe.status !== "pass",
    )
  ) {
    throw new BrowserAcceptanceError(
      `${target.title} 缺少当前 ${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION} 批次 readiness 证据`,
    );
  }
  return currentBatch;
}

export function evaluateMobileCurrentBatchEvidence({
  roleKey,
  todoCount,
  doneCount,
  visibleCurrentBatchTaskCount = 0,
  minimumRecords,
  currentBatch,
  taskCodePrefix = TASK_VISIBLE_CODE_PREFIX_BY_ROLE[roleKey],
}) {
  const observedTotal = Number(todoCount) + Number(doneCount);
  const taskProbe = currentBatch?.probes?.find(
    (probe) => probe.id === `mobile-tasks:${roleKey}`,
  );
  const currentBatchBound =
    currentBatch?.dataStatus === "pass" &&
    currentBatch?.actual === minimumRecords &&
    taskProbe?.status === "pass" &&
    taskProbe?.batchEvidence === "exact_task_codes" &&
    taskProbe?.exactTaskCodePrefix === taskCodePrefix &&
    taskProbe?.exactOwnerRoleKey === roleKey;
  const minimumSatisfied =
    currentBatchBound &&
    observedTotal >= currentBatch.actual &&
    Number(visibleCurrentBatchTaskCount) > 0;
  return {
    status: minimumSatisfied
      ? "minimum_proven"
      : observedTotal > 0
        ? "page_has_data_minimum_not_proven"
        : "not_proven",
    evidenceSource:
      "mobile DOM totals bound to exact-source readiness probe for the current batch",
    todoCount: Number(todoCount) || 0,
    doneCount: Number(doneCount) || 0,
    observedTotal,
    minimumRecords,
    currentBatchActual: currentBatch?.actual ?? null,
    currentBatchBound,
    visibleCurrentBatchTaskCount: Number(visibleCurrentBatchTaskCount) || 0,
    minimumSatisfied,
  };
}

async function readMobileTaskEvidence(page, target, datasetBinding) {
  const currentBatch = requireCurrentBatchTargetEvidence(
    target,
    datasetBinding,
  );
  const daily = dailyBrowserTaskProbe(currentBatch, target.roleKey);
  if (daily) {
    await page.getByTestId("mobile-role-nav-tasks").click();
    return readDailyTaskPageEvidence(page, target, currentBatch, daily, { mobile: true });
  }
  const minimumRecords = target.minimumRecords;
  const taskCodePrefix = String(
    datasetBinding?.readiness?.taskVisibleCodePrefixes?.[target.roleKey] || "",
  ).trim();
  if (!taskCodePrefix) {
    throw new BrowserAcceptanceError(
      `${target.title} 缺少当前任务批次的岗位编码前缀`,
    );
  }
  await page.getByTestId("mobile-role-bottom-nav").waitFor({
    state: "visible",
    timeout: PAGE_TIMEOUT_MS,
  });
  await page.getByTestId("mobile-role-nav-tasks").click();
  await page
    .getByLabel("任务状态", { exact: true })
    .getByText("待办", { exact: true })
    .click();
  const waitForActiveViewLoaded = () =>
    page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="mobile-role-scroll"]')
          ?.getAttribute("aria-busy") === "false",
      null,
      { timeout: PAGE_TIMEOUT_MS },
    );
  await waitForActiveViewLoaded();
  const taskSearch = page.getByLabel("搜索订单、产品、物料或款号", {
    exact: true,
  });
  await taskSearch.fill(taskCodePrefix);
  await taskSearch.press("Enter");
  await page.waitForFunction(
    (prefix) => {
      const root = document.querySelector('[data-testid="mobile-role-scroll"]');
      return (
        root?.getAttribute("data-refreshing") === "false" &&
        [
          ...root.querySelectorAll(".erp-mobile-list-item[data-task-code]"),
        ].some((node) =>
          (node.getAttribute("data-task-code") || "").startsWith(`${prefix}-`),
        )
      );
    },
    taskCodePrefix,
    { timeout: PAGE_TIMEOUT_MS },
  );
  const visibleCurrentBatchTaskCount = async () =>
    page
      .locator(`.erp-mobile-list-item[data-task-code^="${taskCodePrefix}-"]`)
      .count();
  const readCurrentTotal = async (tabKey) => {
    const countLabel = await page
      .getByTestId(
        tabKey === "done" ? "mobile-role-done-count" : "mobile-role-filter-all",
      )
      .getAttribute("aria-label")
      .catch(() => null);
    const currentTotal = readMobileTaskTotal(tabKey, countLabel);
    if (currentTotal !== null) return currentTotal;
    const bodyText = await page.locator("body").innerText();
    const toggle = page
      .locator('[data-testid^="mobile-role-list-toggle-"]')
      .first();
    const attributeTotal = await toggle
      .getAttribute("data-total-item-count")
      .then((value) => Number(value || 0))
      .catch(() => 0);
    if (attributeTotal > 0) return attributeTotal;
    return largestTotalFromTexts([bodyText]);
  };
  const todoCount = await readCurrentTotal("todo");
  const visibleTodoCurrentBatchTaskCount = await visibleCurrentBatchTaskCount();
  await page
    .getByLabel("任务状态", { exact: true })
    .getByText("已办", { exact: true })
    .click();
  await page
    .getByTestId("mobile-role-done-count")
    .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  await waitForActiveViewLoaded();
  await page.waitForFunction(
    ({ todoTotal, requiredMinimum }) => {
      const doneTotalMatch = (
        document
          .querySelector('[data-testid="mobile-role-done-count"]')
          ?.getAttribute("aria-label") || ""
      ).match(/^已办任务共\s*(\d+)\s*条，当前已加载\s*\d+\s*条$/u);
      return (
        doneTotalMatch &&
        todoTotal + Number(doneTotalMatch[1] || 0) >= requiredMinimum
      );
    },
    { todoTotal: todoCount, requiredMinimum: minimumRecords },
    { timeout: PAGE_TIMEOUT_MS },
  );
  const doneCount = await readCurrentTotal("done");
  const visibleDoneCurrentBatchTaskCount = await visibleCurrentBatchTaskCount();
  await page
    .getByLabel("任务状态", { exact: true })
    .getByText("待办", { exact: true })
    .click();
  return evaluateMobileCurrentBatchEvidence({
    roleKey: target.roleKey,
    todoCount,
    doneCount,
    visibleCurrentBatchTaskCount:
      visibleTodoCurrentBatchTaskCount + visibleDoneCurrentBatchTaskCount,
    minimumRecords,
    currentBatch,
    taskCodePrefix,
  });
}

export function sourceDocumentSearchPrefix(sourcePrefix, recordQuery) {
  const prefix = requiredText(sourcePrefix, "当前批次来源前缀");
  const record = requiredText(recordQuery, "当前批次来源单号");
  if (!record.startsWith(`${prefix}-`)) {
    throw new BrowserAcceptanceError("来源单号不属于当前批次");
  }
  const category = record.slice(prefix.length + 1).match(/^([A-Z]+)-/u)?.[1];
  if (!category) throw new BrowserAcceptanceError("来源单号缺少业务类别");
  return `${prefix}-${category}-`;
}

export function resolveCurrentBatchListFilter(
  target,
  currentBatch,
  datasetBinding,
) {
  if (target.key === "print-center") {
    return { mode: "bound_catalog", identifier: null };
  }
  if (target.key === "shipments") {
    return {
      mode: "exact_business_number",
      identifier: requiredText(
        datasetBinding?.dataset?.shipments?.longShipmentNo,
        "当前批次 25 行出货单号",
      ),
    };
  }
  if (["permission-center", "system-audit-logs"].includes(target.key)) {
    const identifier = String(target.username || "").match(
      /^(?:demo|uat)_/u,
    )?.[0];
    if (!identifier) {
      throw new BrowserAcceptanceError("验收账号缺少稳定的当前批次搜索前缀");
    }
    return { mode: "account_prefix", identifier };
  }
  const taskProbe = currentBatch.probes.find(
    (probe) =>
      probe.batchEvidence === "exact_task_codes" && probe.exactTaskCodePrefix,
  );
  if (taskProbe) {
    return {
      mode: "exact_task_prefix",
      identifier: taskProbe.exactTaskCodePrefix,
    };
  }
  const sourceProbe = currentBatch.probes.find(
    (probe) => probe.batchEvidence === "prefix_filtered" && probe.batchPrefix,
  );
  if (sourceProbe) {
    const printRecordKey = {
      "accessories-purchase": "purchaseOrder",
      "processing-contracts": "outsourcingOrder",
      "material-bom": "bomVersion",
    }[target.key];
    const identifier = printRecordKey
      ? sourceDocumentSearchPrefix(
          sourceProbe.batchPrefix,
          datasetBinding?.printRecords?.[printRecordKey]?.recordQuery,
        )
      : sourceProbe.batchPrefix;
    return { mode: "source_prefix", identifier };
  }
  const factIdentifier = String(
    datasetBinding?.dataset?.currentBatchIdentifiers?.[target.key] || "",
  ).trim();
  if (factIdentifier) {
    return {
      mode: "exact_business_number",
      identifier: factIdentifier,
    };
  }
  throw new BrowserAcceptanceError(
    `${target.title} 没有可在页面核对的当前批次标识`,
  );
}

async function filterVisibleListToCurrentBatch(page, target, filter) {
  let search = null;
  if (["task-board", "scheduling-tasks"].includes(target.key)) {
    search = page.getByPlaceholder("搜单号、产品、物料", {
      exact: true,
    });
    await search.waitFor({
      state: "visible",
      timeout: PAGE_TIMEOUT_MS,
    });
  } else {
    search = page
      .locator(
        'input[aria-label^="可搜索："],input[placeholder*="搜"],input[placeholder^="操作人"]',
      )
      .filter({ visible: true })
      .first();
    await search.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  }
  if (!search) {
    throw new BrowserAcceptanceError(
      `${target.title} 没有可用于当前批次核对的搜索框`,
    );
  }
  await search.fill(filter.identifier);
  await page.keyboard.press("Enter");
  const itemSelector = [
    ".ant-table-tbody > tr:not(.ant-table-placeholder)",
    ".erp-task-table-row",
    ".erp-audit-event",
  ].join(",");
  await page.waitForFunction(
    ({ selector, identifier }) => {
      const marker = identifier.toLowerCase();
      return [...document.querySelectorAll(selector)].some((node) => {
        const rect = node.getBoundingClientRect();
        const style = window.getComputedStyle(node);
        const searchable = `${node.getAttribute("data-task-code") || ""} ${node.textContent || ""}`;
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.visibility !== "hidden" &&
          searchable.toLowerCase().includes(marker)
        );
      });
    },
    { selector: itemSelector, identifier: filter.identifier },
    { timeout: PAGE_TIMEOUT_MS },
  );
  if (["task-board", "scheduling-tasks"].includes(target.key)) {
    await page.waitForURL(
      (url) => url.searchParams.get("q") === filter.identifier,
      { timeout: PAGE_TIMEOUT_MS },
    );
    await page.evaluate(() => {
      delete window.__manualAcceptanceTaskBoardStable;
    });
    await page.waitForFunction(
      ({ selector, identifier }) => {
        const marker = identifier.toLowerCase();
        const signature = [...document.querySelectorAll(selector)]
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            const style = window.getComputedStyle(node);
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              style.visibility !== "hidden" &&
              `${node.getAttribute("data-task-code") || ""} ${node.textContent || ""}`
                .toLowerCase()
                .includes(marker)
            );
          })
          .map((node) => node.getAttribute("data-task-code") || "")
          .sort()
          .join("|");
        const now = performance.now();
        const previous = window.__manualAcceptanceTaskBoardStable;
        if (!signature || previous?.signature !== signature) {
          window.__manualAcceptanceTaskBoardStable = {
            signature,
            since: now,
          };
          return false;
        }
        return now - previous.since >= 300;
      },
      { selector: itemSelector, identifier: filter.identifier },
      { timeout: PAGE_TIMEOUT_MS, polling: 50 },
    );
  }
  const snapshot = await page.evaluate(
    ({ selector, identifier }) => {
      const marker = identifier.toLowerCase();
      const visible = (node) => {
        const rect = node.getBoundingClientRect();
        const style = window.getComputedStyle(node);
        return (
          rect.width > 0 && rect.height > 0 && style.visibility !== "hidden"
        );
      };
      const items = [...document.querySelectorAll(selector)].filter(visible);
      return {
        visibleItems: items.length,
        matchingCurrentBatchItems: items.filter((node) =>
          `${node.getAttribute("data-task-code") || ""} ${node.textContent || ""}`
            .toLowerCase()
            .includes(marker),
        ).length,
      };
    },
    { selector: itemSelector, identifier: filter.identifier },
  );
  return {
    ...filter,
    ...snapshot,
    currentBatchVisible: snapshot.matchingCurrentBatchItems > 0,
  };
}

const SOURCE_QUANTITY_PROBE_IDS = Object.freeze({
  "material-bom": "bom-versions",
});

const CANONICAL_SOURCE_ORDER_FIELDS = Object.freeze({
  "accessories-purchase": [
    "purchase_order",
    "purchaseOrders",
    "purchase_order_no",
  ],
  "processing-contracts": [
    "outsourcing_order",
    "outsourcingOrders",
    "outsourcing_order_no",
  ],
});

function sourceQuantityProbe(currentBatch, unit) {
  return currentBatch?.probes?.find(
    (probe) => probe.id === (SOURCE_QUANTITY_PROBE_IDS[unit] || unit),
  );
}

function formShipmentRecords(facts) {
  const form = facts?.formCoverage;
  return [form?.shipment, ...(form?.shipments || [])].filter(Boolean);
}

export function buildManualAcceptanceShipmentEvidence(facts) {
  const reference = facts?.referenceRecords?.shipments;
  const forms = formShipmentRecords(facts);
  const shipmentNo = (shipment) => shipment.shipment_no || shipment.shipmentNo;
  if (!Array.isArray(reference) || reference.length !== MANUAL_ACCEPTANCE_SHIPMENT_FACT_COUNT)
    throw new BrowserAcceptanceError(`dataset facts 必须精确包含 ${MANUAL_ACCEPTANCE_SHIPMENT_FACT_COUNT} 张出货链记录`);
  const known = [...reference, ...forms];
  if (forms.length !== 9 ||
    known.some((shipment) => !Number.isSafeInteger(shipment?.id) || shipment.id <= 0 || !shipmentNo(shipment)) ||
    new Set(known.map((shipment) => shipment.id)).size !== known.length ||
    new Set(known.map(shipmentNo)).size !== known.length) {
    throw new BrowserAcceptanceError("dataset facts 出货链与表单样本的单号和 ID 不完整或重复");
  }
  const knownNumbers = new Set(known.map(shipmentNo));
  const coverage = new Map();
  if (!Array.isArray(facts.shipmentCoverage) || !facts.shipmentCoverage.length)
    throw new BrowserAcceptanceError("dataset facts 缺少现货与冻结出货样本的回执");
  for (const order of facts.shipmentCoverage) {
    if (!Number.isSafeInteger(order?.salesOrderId) || order.salesOrderId <= 0 || !Array.isArray(order.lines))
      throw new BrowserAcceptanceError("dataset facts 的出货覆盖回执缺少精确来源订单");
    for (const line of order.lines) {
      if (line?.shipmentNo == null) continue;
      const identifier = requiredText(line.shipmentNo, "出货覆盖单号");
      if (knownNumbers.has(identifier)) continue;
      const previous = coverage.get(identifier);
      if (previous && previous.salesOrderID !== order.salesOrderId)
        throw new BrowserAcceptanceError(`出货覆盖单号 ${identifier} 关联多个来源订单`);
      coverage.set(identifier, { identifier, salesOrderID: order.salesOrderId });
    }
  }
  const long = known.filter((shipment) =>
    (shipment.items?.length ?? shipment.lineCount) === MANUAL_ACCEPTANCE_SHIPMENT_LONG_RECORD_LINE_COUNT);
  if (long.length !== MANUAL_ACCEPTANCE_SHIPMENT_LONG_RECORD_COUNT)
    throw new BrowserAcceptanceError(`dataset facts 必须恰好包含 ${MANUAL_ACCEPTANCE_SHIPMENT_LONG_RECORD_COUNT} 张 ${MANUAL_ACCEPTANCE_SHIPMENT_LONG_RECORD_LINE_COUNT} 行出货单`);
  return {
    records: known.map((shipment) => ({ key: String(shipment.id), identifier: shipmentNo(shipment) })),
    coverageRecords: [...coverage.values()],
    referenceCount: reference.length,
    formCount: forms.length,
    coverageCount: coverage.size,
    registeredCount: known.length + coverage.size,
    longShipmentID: long[0].id,
    longShipmentNo: shipmentNo(long[0]),
    longLineCount: MANUAL_ACCEPTANCE_SHIPMENT_LONG_RECORD_LINE_COUNT,
  };
}

export function evaluateCurrentBatchListEvidence({
  currentBatch,
  currentBatchDOM,
  renderedItems,
  pageReportedTotal,
  minimumRecords,
  exactEvidencePassed = true,
  quantityScope = null,
  expectedUnit = "records",
}) {
  const currentBatchBound =
    currentBatch?.dataStatus === "pass" &&
    Number.isSafeInteger(currentBatch?.actual) &&
    currentBatch.actual >= minimumRecords;
  const totalValid =
    Number.isSafeInteger(quantityScope?.total) &&
    quantityScope.total >= minimumRecords &&
    quantityScope.total === Number(pageReportedTotal) &&
    quantityScope.totalConsistent === true;
  const sameUnit = quantityScope?.unit === expectedUnit;
  const probe = sourceQuantityProbe(currentBatch, expectedUnit);
  const quantityDOM = quantityScope?.currentBatchDOM;
  const prefixProven =
    quantityScope?.mode === "filtered_prefix" &&
    !Object.hasOwn(CANONICAL_SOURCE_ORDER_FIELDS, expectedUnit) &&
    probe?.status === "pass" &&
    probe.batchEvidence === "prefix_filtered" &&
    Boolean(probe.batchPrefix) &&
    probe.queryKeyword === probe.batchPrefix &&
    quantityScope.sourceProbeId === probe.id &&
    quantityScope.sourceBatchPrefix === probe.batchPrefix &&
    quantityScope.scope?.search === probe.queryKeyword &&
    quantityScope.scope?.lifecycle === "all" &&
    quantityScope.total === probe.actual &&
    quantityScope.total === quantityScope.expectedTotal &&
    quantityDOM?.mode === "source_prefix" &&
    quantityDOM.identifier === probe.queryKeyword &&
    quantityDOM.currentBatchVisible === true &&
    quantityDOM.visibleItems === quantityScope.renderedRows &&
    quantityDOM.matchingCurrentBatchItems === quantityScope.matchingRows &&
    currentBatchDOM?.mode === "source_prefix" &&
    (currentBatchDOM.identifier === probe.batchPrefix ||
      currentBatchDOM.identifier?.startsWith(`${probe.batchPrefix}-`)) &&
    currentBatchDOM.currentBatchVisible === true &&
    currentBatchDOM.matchingCurrentBatchItems > 0 &&
    quantityScope.renderedRows > 0 &&
    quantityScope.matchingRows === quantityScope.renderedRows &&
    quantityScope.renderedRows <= quantityScope.total;
  const exactRecordsProven =
    quantityScope?.mode === "canonical_records" &&
    Array.isArray(quantityScope.matchedIdentifiers) &&
    new Set(quantityScope.matchedIdentifiers).size ===
      quantityScope.matchedIdentifiers.length &&
    quantityScope.matchedIdentifiers.length >= minimumRecords &&
    Array.isArray(quantityScope.canonicalIdentifiers) &&
    quantityScope.matchedIdentifiers.every((id) =>
      quantityScope.canonicalIdentifiers.includes(id),
    ) &&
    quantityScope.canonicalMembershipVerified === true;
  const environmentAuditProven =
    expectedUnit === "system-audit-logs" &&
    quantityScope?.mode === "environment_audit_records" &&
    quantityScope.currentBatchApplicable === false &&
    quantityScope.scope?.filters === "cleared" &&
    quantityScope.scope?.search === "" &&
    currentBatch?.probes?.some(
      (probe) =>
        probe.id === "audit-events" &&
        probe.status === "pass" &&
        probe.batchEvidence === "not_applicable",
    );
  const catalogProven =
    currentBatchDOM?.mode === "bound_catalog" &&
    Number(renderedItems) >= minimumRecords;
  const quantityProven =
    catalogProven ||
    (sameUnit &&
      totalValid &&
      quantityScope?.scopeVerified === true &&
      (prefixProven || exactRecordsProven || environmentAuditProven));
  const minimumSatisfied =
    currentBatchBound && quantityProven && exactEvidencePassed;
  return {
    status: minimumSatisfied
      ? "minimum_proven"
      : Number(renderedItems) > 0
        ? "page_has_data_minimum_not_proven"
        : "not_proven",
    evidenceSource:
      "explicit UI quantity scope and independently bound current-batch DOM records",
    renderedItems: Number(renderedItems) || 0,
    observedTotal:
      quantityScope?.mode === "canonical_records"
        ? quantityScope.matchedIdentifiers.length
        : (quantityScope?.total ?? (catalogProven ? Number(renderedItems) : 0)),
    boundSourceActual: currentBatch?.actual ?? 0,
    pageReportedTotal: Number(pageReportedTotal) || 0,
    minimumRecords,
    currentBatchBound,
    currentBatchDOM,
    quantityScope,
    minimumSatisfied,
  };
}

const FINANCE_BROWSER_PAGE_CONTRACT = Object.freeze({
  receivables: Object.freeze({
    factType: "RECEIVABLE",
    requiredHeaders: Object.freeze([
      "收款分类",
      "账期",
      "到期日期",
      "取消记录",
    ]),
    forbiddenHeaders: Object.freeze(["发票类别"]),
  }),
  payables: Object.freeze({
    factType: "PAYABLE",
    requiredHeaders: Object.freeze(["账期", "到期日期", "取消记录"]),
    forbiddenHeaders: Object.freeze(["收款分类", "发票类别"]),
  }),
  "customer-checks": Object.freeze({
    factType: "RECONCILIATION",
    requiredHeaders: Object.freeze(["取消记录"]),
    forbiddenHeaders: Object.freeze(["收款分类", "账期", "到期日期", "发票类别"]),
  }),
  "supplier-checks": Object.freeze({
    factType: "RECONCILIATION",
    requiredHeaders: Object.freeze(["取消记录"]),
    forbiddenHeaders: Object.freeze([
      "收款分类",
      "账期",
      "到期日期",
      "发票类别",
    ]),
  }),
});

export function evaluateFinanceFieldBrowserEvidence({
  targetKey,
  headers = [],
  rows = [],
  representatives = {},
}) {
  const contract = FINANCE_BROWSER_PAGE_CONTRACT[targetKey];
  if (!contract) return { passed: true, applicable: false };
  const normalizedHeaders = headers.map((item) => String(item || "").trim());
  const missingHeaders = contract.requiredHeaders.filter(
    (header) => !normalizedHeaders.includes(header),
  );
  const forbiddenHeaders = contract.forbiddenHeaders.filter((header) =>
    normalizedHeaders.includes(header),
  );
  const representative =
    representatives[targetKey] ||
    representatives?.[contract.factType]?.active ||
    representatives?.[contract.factType]?.value;
  const factNo = String(representative?.factNo || "").trim();
  const row = rows.find((cells) =>
    cells.some((cell) => String(cell || "").includes(factNo)),
  );
  const cellAt = (header) => {
    const index = normalizedHeaders.indexOf(header);
    return index < 0 || !row ? "" : String(row[index] || "").trim();
  };
  const valueMismatches = [];
  if (!factNo || !row) valueMismatches.push("代表单号未显示");
  if (row && cellAt("取消记录") !== "-") {
    valueMismatches.push("非取消代表行的取消记录必须为 -");
  }
  if (row && ["RECEIVABLE", "PAYABLE"].includes(contract.factType)) {
    if (contract.factType === "RECEIVABLE" && cellAt("收款分类") !== "应收款") {
      valueMismatches.push("应收收款分类未显示为应收款");
    }
    const expectedTerm =
      representative.paymentTerm === "DUE_ON_OCCURRENCE" &&
      representative.paymentTermDays === 0
        ? "发生即到期"
        : representative.paymentTerm === "EOM_DAYS" &&
            Number.isSafeInteger(representative.paymentTermDays) &&
            representative.paymentTermDays > 0
          ? `月结 ${representative.paymentTermDays} 天`
          : "待核对";
    if (cellAt("账期") !== expectedTerm) {
      valueMismatches.push(
        `${contract.factType === "RECEIVABLE" ? "应收" : "应付"}账期未显示为 ${expectedTerm}`,
      );
    }
    const expectedDueAt = formatUnixDate(representative.dueAt);
    if (expectedDueAt === "-" || cellAt("到期日期") !== expectedDueAt) {
      valueMismatches.push(
        `${contract.factType === "RECEIVABLE" ? "应收" : "应付"}到期日期未显示为 ${expectedDueAt}`,
      );
    }
  }
  const passed =
    missingHeaders.length === 0 &&
    forbiddenHeaders.length === 0 &&
    valueMismatches.length === 0;
  return {
    passed,
    applicable: true,
    factType: contract.factType,
    factNo: factNo || null,
    missingHeaders,
    forbiddenHeaders,
    valueMismatches,
  };
}

export function matchCanonicalDOMRows(rows, records) {
  const matched = new Set();
  for (const record of records) {
    if (
      rows.some((row) => {
        const idMatches = !record.key || String(row.key) === String(record.key);
        const tokens = [row.taskCode, ...(row.cells || [])];
        const escaped = record.identifier.replace(
          /[.*+?^${}()|[\]\\]/gu,
          "\\$&",
        );
        const wholeIdentifier = new RegExp(
          `(?:^|[^A-Za-z0-9_-])${escaped}(?=$|[^A-Za-z0-9_-])`,
          "u",
        );
        return (
          idMatches &&
          tokens.some((value) => wholeIdentifier.test(String(value || "")))
        );
      })
    )
      matched.add(record.identifier);
  }
  return [...matched];
}

function canonicalSourceOrderRecords(source) {
  if (
    !Object.hasOwn(
      MANUAL_ACCEPTANCE_SOURCE_SCALE_PROFILES,
      source.sourceScaleProfile,
    )
  )
    throw new BrowserAcceptanceError("源单 canonical 集合缺少正式来源规模");
  const plan = buildManualAcceptanceSourceDataPlan({
    runId: source.runId,
    dataVersion: source.dataVersion,
    target: source.target,
    backendURL: source.backendURL,
    databaseName: source.databaseName,
    sourceScaleProfile: source.sourceScaleProfile,
    anchorDate: source.anchorDate,
  });
  if (
    source.semanticDigest !== plan.semanticDigest ||
    source.prefix !== plan.prefix ||
    source.anchorDate !== plan.anchorDate ||
    Object.keys(source.scale || {}).length !== Object.keys(plan.scale).length ||
    Object.entries(plan.scale).some(
      ([key, value]) => source.scale?.[key] !== value,
    )
  )
    throw new BrowserAcceptanceError(
      "源单 canonical 集合与当前来源计划身份不一致",
    );
  return Object.fromEntries(
    Object.entries(CANONICAL_SOURCE_ORDER_FIELDS).map(
      ([unit, [target, recordsKey, numberField]]) => {
        const expected = new Set(
          plan.records[recordsKey].map((row) => row[numberField]),
        );
        const rows = (source.steps || []).filter(
          (row) =>
            row.target === target && ["create", "reuse"].includes(row.action),
        );
        if (
          rows.length !== expected.size ||
          new Set(rows.map((row) => row.id)).size !== rows.length ||
          new Set(rows.map((row) => row.key)).size !== rows.length ||
          rows.some(
            (row) =>
              !Number.isSafeInteger(row.id) ||
              row.id <= 0 ||
              !expected.has(row.key),
          )
        )
          throw new BrowserAcceptanceError(
            `${unit} 缺少完整且唯一的当前源单 ID / 单号集合`,
          );
        return [
          unit,
          rows.map((row) => ({ key: String(row.id), identifier: row.key })),
        ];
      },
    ),
  );
}

export function buildCurrentBatchDOMRecords({
  source,
  facts,
  role,
  task,
} = {}) {
  const refs = facts?.referenceRecords || {};
  const entries = (items, fields, withID = true) =>
    (items || []).flatMap((item) => {
      const identifier = fields
        .map((field) => String(item?.[field] || "").trim())
        .find(Boolean);
      return identifier
        ? [{ key: withID ? String(item.id) : "", identifier }]
        : [];
    });
  const finance = (type) =>
    entries(
      (refs.financeFacts || []).filter(
        (row) => String(row.fact_type || row.factType).toUpperCase() === type,
      ),
      ["fact_no", "factNo"],
    );
  const formalNames = new Set(
    manualAcceptanceAccountSetForTarget(
      role?.target || "local-dev",
    ).browserProfiles.map((account) => account.username),
  );
  let taskCodes = [];
  if (task?.dailyTaskBoard?.contract === MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT) {
    taskCodes = task.dailyTaskBoard.samples.filter((row) => row.role === "boss")
      .map((row) => ({ key: "", identifier: row.taskCode }));
  } else if (task) {
    const plan = buildManualAcceptanceTaskDataPlan({
      runId: task.runId,
      taskProfile: task.taskProfile,
      target: task.target,
      backendURL: task.backendURL,
      databaseName: task.databaseName,
      dataVersion: task.dataVersion,
      nowSec: task.schedule?.anchorUnix,
    });
    if (
      [
        "sourceID",
        "sourceType",
        "prefix",
        "batchRunId",
        "copyRevision",
        "taskProfile",
      ].some((key) => task[key] !== plan[key]) ||
      task.summary?.persisted !== plan.tasks.length
    )
      throw new BrowserAcceptanceError(
        "task canonical 报告与当前正式任务码计划不一致",
      );
    taskCodes = plan.tasks
      .filter((item) => item.createParams.owner_role_key === "boss")
      .map((item) => ({ key: "", identifier: item.createParams.task_code }));
  }
  return {
    ...(source ? canonicalSourceOrderRecords(source) : {}),
    "task-board": [...taskCodes, ...(refs.shipments || []).flatMap((row) => {
      const identifier = String(
        row.finance_approval_task_code || row.financeApprovalTaskCode || "",
      ).trim();
      if (!identifier) return [];
      const taskID = Number(
        row.finance_approval_task_id || row.financeApprovalTaskID,
      );
      if (!Number.isSafeInteger(taskID) || taskID <= 0)
        throw new BrowserAcceptanceError("出货报告缺少财务审批任务 ID");
      return [{ key: String(taskID), identifier }];
    })],
    "production-orders": entries(refs.productionOrders, [
      "order_no",
      "orderNo",
    ]),
    "production-progress": entries(refs.productionFacts, ["fact_no", "factNo"]),
    inbound: entries(refs.purchaseReceipts, ["receipt_no", "receiptNo"]),
    inventory: entries(refs.inventoryLots, ["lot_no", "lotNo"]).map(
      (record) => ({ ...record, key: `lots-${record.key}` }),
    ),
    "quality-inspections": entries(refs.qualityInspections, [
      "inspection_no",
      "inspectionNo",
    ]),
    outbound: entries((refs.productionFacts || []).filter(isProductionIssue), ["fact_no", "factNo"]),
    "inventory-reservations": entries(refs.stockReservations, [
      "reservation_no",
      "reservationNo",
    ]),
    shipments: entries([...(refs.shipments || []), ...formShipmentRecords(facts)], ["shipment_no", "shipmentNo"]),
    "exception-decisions": entries(refs.productionExceptions, [
      "decision_no",
      "decisionNo",
    ]),
    "scheduling-tasks": (refs.productionOrders || [])
      .filter((row) =>
        ["RELEASED", "CLOSED"].includes(String(row.status).toUpperCase()),
      )
      .map((row) => ({
        key: "",
        identifier: `source-production-scheduling-${row.id}`,
      })),
    receivables: finance("RECEIVABLE"),
    payables: finance("PAYABLE"),
    "customer-checks": entries(accountChecksFor(refs.financeFacts, "CUSTOMER"), ["fact_no", "factNo"]),
    "supplier-checks": entries(accountChecksFor(refs.financeFacts, "SUPPLIER"), ["fact_no", "factNo"]),
    "finance-payments": entries(refs.financePayments, [
      "payment_no",
      "paymentNo",
    ]),
    "permission-center": entries(
      (role?.formalAccountBootstrap?.accounts || []).filter((row) =>
        formalNames.has(row.username),
      ),
      ["username"],
    ),
  };
}

export async function prepareListQuantityScope(page, target) {
  const quickScope = [
    "customers",
    "suppliers",
    "products",
    "materials",
    "processes",
  ].includes(target.key);
  const panelScope = [
    "sales-orders",
    "material-bom",
    "accessories-purchase",
    "processing-contracts",
    "production-orders",
  ].includes(target.key);
  if (panelScope || ["suppliers", "materials", "system-audit-logs"].includes(target.key)) {
    const trigger = page
      .getByRole("button", { name: /^筛选(?:，已应用 \d+ 项)?$/u })
      .filter({ visible: true })
      .first();
    await trigger.click();
    const panel = page.getByRole("dialog", { name: "筛选条件", exact: true });
    const clear = panel.getByRole("button", { name: "清空筛选", exact: true });
    if ((await clear.count()) && (await clear.isEnabled())) await clear.click();
    if (panelScope)
      await panel
        .getByRole("group", { name: "记录范围", exact: true })
        .getByRole("button", { name: "不限", exact: true })
        .click();
    if (target.key === "system-audit-logs")
      await page.waitForFunction(
        () =>
          document.querySelector(
            '[role="dialog"][aria-label="筛选条件"] button[aria-label="清空筛选"]',
          )?.disabled === true,
        null,
        { timeout: PAGE_TIMEOUT_MS },
      );
    await panel.getByRole("button", { name: "收起", exact: true }).click();
  }
  if (quickScope)
    await page
      .getByRole("group", { name: "记录范围", exact: true })
      .getByRole("button", { name: "全部", exact: true })
      .click();
  if (quickScope || panelScope)
    await page.waitForURL((url) => url.searchParams.get("scope") === "all", {
      timeout: PAGE_TIMEOUT_MS,
    });
  const search = page
    .locator(
      'input[aria-label^="可搜索："],input[placeholder*="搜"],input[placeholder^="操作人"]',
    )
    .filter({ visible: true })
    .first();
  if ((await search.count()) && (await search.inputValue()) !== "") {
    await search.fill("");
    await search.press("Enter");
  }
  const compactStatus = page
    .locator(".erp-business-status-filter-compact-wrap")
    .filter({ visible: true })
    .first();
  const hasCompactStatus = (await compactStatus.count()) > 0;
  if (hasCompactStatus) {
    const unrestricted = /^(?:不限状态|全部状态)\s+[\d,]+$/u;
    const selected = compactStatus.locator(".ant-select-selection-item");
    if (!unrestricted.test((await selected.textContent())?.trim() || "")) {
      await compactStatus.locator(".ant-select-selector").click();
      await page
        .locator(".ant-select-dropdown:visible .ant-select-item-option-content")
        .filter({ hasText: unrestricted })
        .click();
    }
    await selected.filter({ hasText: unrestricted }).waitFor({
      state: "visible",
      timeout: PAGE_TIMEOUT_MS,
    });
  }
  const status = page
    .locator(
      '.erp-business-status-filters button[aria-label^="不限状态，"],.erp-business-status-filters button[aria-label^="全部状态，"]',
    )
    .filter({ visible: true })
    .first();
  const hasButtonStatus = (await status.count()) > 0;
  if (hasButtonStatus && (await status.getAttribute("aria-pressed")) !== "true")
    await status.click();
  return {
    lifecycle: quickScope || panelScope ? "all" : "not_applicable",
    status:
      hasCompactStatus || hasButtonStatus ? "unrestricted" : "page_default",
    search: "",
    ...(target.key === "system-audit-logs" ? { filters: "cleared" } : {}),
  };
}

async function readStableListSnapshot(page) {
  await page.waitForFunction(
    () =>
      ![
        ...document.querySelectorAll('.erp-task-pagination [role="status"]'),
      ].some((node) => (node.textContent || "").includes("正在加载")) &&
      ![
        ...document.querySelectorAll('.ant-spin-spinning,[aria-busy="true"]'),
      ].some(
        (node) =>
          node.getBoundingClientRect().width > 0 &&
          node.getBoundingClientRect().height > 0,
      ),
    null,
    { timeout: PAGE_TIMEOUT_MS },
  );
  return page.evaluate(readListDOMSnapshot);
}

export async function collectCanonicalQuantity(page, target, records, scope) {
  if (
    !Array.isArray(records) ||
    new Set(records.map((row) => row.identifier)).size < target.minimumRecords
  ) {
    throw new BrowserAcceptanceError(
      `${target.title} 缺少达到门槛的 canonical 同单位记录集合`,
    );
  }
  await page.waitForFunction(
    (minimum) => {
      const texts = [
        ...document.querySelectorAll(".ant-pagination-total-text"),
      ].map((node) => node.textContent || "");
      return (
        !document.querySelector(".ant-spin-spinning") &&
        texts.some((text) => {
          const match = text.replaceAll(",", "").match(/共\s*(\d+)\s*条/u);
          return match && Number(match[1]) >= minimum;
        })
      );
    },
    target.minimumRecords,
    { timeout: PAGE_TIMEOUT_MS },
  );
  const matched = new Set();
  const shipmentNumbers = target.key === "shipments"
    ? new Map(records.map((record) => [record.key, record.identifier]))
    : null;
  const pages = [];
  let snapshot;
  for (;;) {
    snapshot = await readStableListSnapshot(page);
    const total = readScopedPageTotal(snapshot.totalTexts);
    if (
      !total.consistent ||
      total.total < target.minimumRecords ||
      (pages.length > 0 && total.total !== pages[0].total)
    )
      throw new BrowserAcceptanceError(
        `${target.title} 缺少明确、同范围且一致的页面总数`,
      );
    const pageMatches = shipmentNumbers
      ? snapshot.rows.filter((row) => row.shipmentNo && shipmentNumbers.get(row.key) === row.shipmentNo)
          .map((row) => row.shipmentNo)
      : matchCanonicalDOMRows(snapshot.rows, records);
    pageMatches.forEach((identifier) => matched.add(identifier));
    const signature = snapshot.rows
      .map((row) => `${row.key}:${row.text}`)
      .join("|");
    pages.push({
      total: total.total,
      renderedRows: snapshot.rows.length,
      matchedSoFar: matched.size,
      rowKeys: snapshot.rows.map((row) => row.key),
    });
    if (matched.size >= target.minimumRecords) break;
    const next = page
      .locator(".ant-pagination-next:not(.ant-pagination-disabled)")
      .filter({ visible: true })
      .last();
    if (!(await next.count())) break;
    await next.click();
    await page.waitForFunction(
      (previous) => {
        const rows = [
          ...document.querySelectorAll(".ant-table-tbody > tr.ant-table-row"),
        ];
        return (
          !document.querySelector(".ant-spin-spinning") &&
          rows
            .map(
              (row) =>
                `${row.getAttribute("data-row-key") || ""}:${row.textContent?.replace(/\s+/gu, " ").trim() || ""}`,
            )
            .join("|") !== previous
        );
      },
      signature,
      { timeout: PAGE_TIMEOUT_MS },
    );
    if (pages.length > 100)
      throw new BrowserAcceptanceError(
        "页面分页没有在有界 canonical 采证内结束",
      );
  }
  const total = readScopedPageTotal(snapshot.totalTexts);
  return {
    mode: "canonical_records",
    unit: target.key === "inventory" ? "inventory-lots" : target.key,
    scopeVerified: true,
    total: total.total,
    totalConsistent: total.consistent,
    canonicalMembershipVerified: true,
    canonicalIdentifiers: records.map((record) => record.identifier),
    matchedIdentifiers: [...matched],
    canonicalRecords: records.length,
    scope,
    pages,
    renderedRows: snapshot.rows.length,
    snapshot,
  };
}

async function readPrefixQuantity(
  page,
  target,
  currentBatch,
  filter,
  unit = target.key,
  minimum = target.minimumRecords,
) {
  const probe = sourceQuantityProbe(currentBatch, unit);
  if (
    probe?.status !== "pass" ||
    probe.batchEvidence !== "prefix_filtered" ||
    !probe.batchPrefix ||
    probe.queryKeyword !== probe.batchPrefix ||
    !Number.isSafeInteger(probe.actual) ||
    probe.actual < minimum ||
    !(
      filter.identifier === probe.batchPrefix ||
      filter.identifier.startsWith(`${probe.batchPrefix}-`)
    )
  )
    throw new BrowserAcceptanceError(
      `${target.title} 缺少同单位、本批前缀的绑定查询证据`,
    );
  const expectedTotal = probe.actual;
  const quantityFilter = {
    mode: "source_prefix",
    identifier: probe.queryKeyword,
  };
  await filterVisibleListToCurrentBatch(page, target, quantityFilter);
  await page.waitForFunction(
    ({ expected }) => {
      const texts = [
        ...document.querySelectorAll(".ant-pagination-total-text"),
      ].map((node) => node.textContent || "");
      return (
        !document.querySelector(".ant-spin-spinning") &&
        texts.some((text) =>
          new RegExp(`共\\s*${expected}\\s*条`, "u").test(text),
        )
      );
    },
    { expected: expectedTotal },
    { timeout: PAGE_TIMEOUT_MS },
  );
  const snapshot = await readStableListSnapshot(page);
  const total = readScopedPageTotal(snapshot.totalTexts);
  const marker = quantityFilter.identifier.toLowerCase();
  const matchingRows = snapshot.rows.filter((row) =>
    `${row.taskCode} ${row.text}`.toLowerCase().includes(marker),
  ).length;
  const currentBatchDOM = {
    ...quantityFilter,
    visibleItems: snapshot.rows.length,
    matchingCurrentBatchItems: matchingRows,
    currentBatchVisible: matchingRows > 0,
  };
  return {
    mode: "filtered_prefix",
    unit,
    scopeVerified: true,
    total: total.total,
    totalConsistent: total.consistent,
    expectedTotal,
    sourceProbeId: probe.id,
    sourceBatchPrefix: probe.batchPrefix,
    minimumRecords: minimum,
    renderedRows: snapshot.rows.length,
    matchingRows,
    scope: { lifecycle: "all", search: quantityFilter.identifier },
    currentBatchDOM,
    snapshot,
  };
}

async function readTaskBoardQuantity(
  page,
  target,
  currentBatch,
  filter,
  records,
) {
  if (!Array.isArray(records) || records.length < target.minimumRecords)
    throw new BrowserAcceptanceError("任务页面缺少当前正式任务码集合");
  await page.getByRole("tab", { name: "任务查询", exact: true }).click();
  const list = page.getByLabel("待办显示方式", { exact: true });
  if (await list.count()) await list.getByText("列表", { exact: true }).click();
  await filterVisibleListToCurrentBatch(page, target, filter);
  const groups = [];
  const matched = new Set();
  const rail = page.getByRole("group", { name: "任务分类", exact: true });
  const all = rail.locator('button[data-lane="all"]');
  const totalCount = Number((await all.getAttribute("aria-label")).match(/，共\s*(\d+) 项$/u)?.[1]);
  if (!Number.isSafeInteger(totalCount)) throw new BrowserAcceptanceError("任务总数尚不可用");
  for (const { label: title, value: key } of TASK_BOARD_QUICK_OPTIONS.all.filter(({ value }) => value !== "all")) {
    const button = rail.locator(`button[data-lane="${key}"]`);
    await button
      .filter({ hasText: /\d/u })
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
    const count = Number(
      (await button.getAttribute("aria-label")).match(/，共\s*(\d+) 项$/u)?.[1],
    );
    if (!Number.isSafeInteger(count))
      throw new BrowserAcceptanceError("任务分类数量尚不可用");
    if (!count) {
      groups.push({ lane: key, total: 0, pages: [] });
      continue;
    }
    if ((await button.getAttribute("aria-pressed")) !== "true") {
      await button.click();
      await page.waitForURL((url) => key === "finished"
        ? url.searchParams.get("lane") === "finished"
        : url.searchParams.get("range") === "open", { timeout: PAGE_TIMEOUT_MS });
    }
    const navigation = page.getByRole("navigation", {
      name: "任务分页",
      exact: true,
    });
    await navigation
      .getByRole("status")
      .filter({ hasText: new RegExp(`共 ${count} 条$`, "u") })
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
    const laneCodes = new Set();
    const pages = [];
    for (;;) {
      const snapshot = await readStableListSnapshot(page);
      const total = readScopedPageTotal(snapshot.totalTexts);
      const codes = matchCanonicalDOMRows(snapshot.rows, records);
      if (
        total.total !== count ||
        !total.consistent ||
        !snapshot.rows.length ||
        codes.length !== snapshot.rows.length
      )
        throw new BrowserAcceptanceError(
          `${title}分类数量、分页或正式任务码不一致`,
        );
      codes.forEach((code) => laneCodes.add(code));
      pages.push({ total: count, taskCodes: codes });
      const next = navigation.locator(
        ".ant-pagination-next:not(.ant-pagination-disabled)",
      );
      if (!(await next.count())) break;
      await next.click();
      await page.waitForFunction(
        (previous) => {
          const codes = [
            ...document.querySelectorAll(".erp-task-table-row[data-task-code]"),
          ].map((row) => row.getAttribute("data-task-code"));
          return (
            !document.querySelector(".ant-spin-spinning") &&
            codes.join("|") !== previous
          );
        },
        snapshot.rows.map((row) => row.taskCode).join("|"),
        { timeout: PAGE_TIMEOUT_MS },
      );
      if (pages.length > records.length)
        throw new BrowserAcceptanceError(
          "任务分类分页重复，无法证明当前任务码",
        );
    }
    if (
      laneCodes.size !== count ||
      [...laneCodes].some((code) => matched.has(code))
    )
      throw new BrowserAcceptanceError(
        "任务分类数量与去重后的当前批次任务码不一致",
      );
    laneCodes.forEach((code) => matched.add(code));
    groups.push({ lane: key, total: count, pages });
  }
  if (matched.size !== totalCount)
    throw new BrowserAcceptanceError("任务查询的进行中与已结束数量和全部可见任务不一致");
  await all.click();
  const snapshot = await readStableListSnapshot(page);
  return {
    mode: "canonical_records",
    unit: target.key,
    scopeVerified: true,
    total: groups.reduce((sum, group) => sum + group.total, 0),
    totalConsistent: true,
    canonicalMembershipVerified: true,
    canonicalIdentifiers: records.map((record) => record.identifier),
    matchedIdentifiers: [...matched],
    canonicalRecords: records.length,
    renderedRows: snapshot.rows.length,
    scope: {
      mode: "all",
      search: filter.identifier,
      categories: groups,
      restoredTo: "all",
    },
    snapshot,
  };
}

async function resolveShipmentCoverageDOMRecords(page, coverageRecords) {
  const records = await page.evaluate(async (planned) => {
    const token = localStorage.getItem("admin_access_token");
    if (!token) throw new Error("出货覆盖读回缺少当前浏览器会话");
    const accepted = [];
    for (const { identifier, salesOrderID } of planned) {
      const exact = [];
      for (let offset = 0; ; ) {
        const response = await fetch("/rpc/operational_fact", {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            jsonrpc: "2.0", id: "manual-shipment-coverage", method: "list_shipments",
            params: { keyword: identifier, source_id: salesOrderID, limit: 100, offset },
          }),
        });
        const payload = await response.json();
        const data = payload?.result?.data;
        if (!response.ok || payload?.result?.code !== 0 || !Array.isArray(data?.shipments) || !Number.isSafeInteger(data.total))
          throw new Error(`出货覆盖单 ${identifier} 读取失败`);
        exact.push(...data.shipments.filter((row) => row.shipment_no === identifier));
        offset += data.shipments.length;
        if (offset >= data.total) break;
        if (!data.shipments.length || offset >= 10_000) throw new Error(`出货覆盖单 ${identifier} 分页不完整`);
      }
      if (exact.length !== 1 || exact[0].sales_order_id !== salesOrderID ||
        !Number.isSafeInteger(exact[0].id) || exact[0].id <= 0 || !Array.isArray(exact[0].items)) {
        throw new Error(`出货覆盖单 ${identifier} 的单号、来源或 ID 不一致`);
      }
      accepted.push({ key: String(exact[0].id), identifier, salesOrderID, lineCount: exact[0].items.length });
    }
    return accepted;
  }, coverageRecords);
  return records;
}

export async function readManualAcceptanceShipmentEvidence(page, expected) {
  const coverageRecords = expected.coverageRecords.length
    ? await resolveShipmentCoverageDOMRecords(page, expected.coverageRecords)
    : [];
  const records = [...expected.records, ...coverageRecords];
  if (new Set(records.map((record) => record.key)).size !== expected.registeredCount)
    throw new BrowserAcceptanceError("出货覆盖单的实际 ID 与本批其他出货单重复");
  if (coverageRecords.some((record) => record.lineCount === expected.longLineCount))
    throw new BrowserAcceptanceError(`出货覆盖样本含有新增的 ${expected.longLineCount} 行出货单`);

  const target = { key: "shipments", title: "出货单", minimumRecords: expected.registeredCount };
  const scope = await prepareListQuantityScope(page, target);
  let prefix = records[0].identifier;
  for (const { identifier } of records)
    while (!identifier.startsWith(prefix)) prefix = prefix.slice(0, -1);
  if (prefix.length < 12)
    throw new BrowserAcceptanceError("出货报告缺少共同的业务编号前缀");
  const search = page.getByPlaceholder(BUSINESS_SEARCH_SCOPES.shipment.placeholder, { exact: true });
  const [candidate] = await Promise.all([
    page.waitForResponse((response) => {
      if (new URL(response.url()).pathname !== "/rpc/operational_fact" || response.request().method() !== "POST") return false;
      const request = response.request().postDataJSON();
      return request?.method === "list_shipments" && request.params?.keyword === prefix && (request.params.offset || 0) === 0;
    }, { timeout: PAGE_TIMEOUT_MS }),
    search.fill(prefix).then(() => search.press("Enter")),
  ]);
  const payload = await candidate.json();
  const candidateTotal = payload?.result?.data?.total;
  if (!candidate.ok() || payload?.result?.code !== 0 || !Number.isSafeInteger(candidateTotal) || candidateTotal <= 0)
    throw new BrowserAcceptanceError("出货列表未返回候选数量");
  await page.waitForFunction(shipmentListReady, candidateTotal, { timeout: PAGE_TIMEOUT_MS });
  scope.search = prefix;
  const quantityScope = await collectCanonicalQuantity(page, target, records, scope);
  if (quantityScope.total !== candidateTotal || quantityScope.matchedIdentifiers.length !== expected.registeredCount) {
    throw new BrowserAcceptanceError(
      `出货页面登记 ${expected.registeredCount} 张，搜索候选 ${quantityScope.total} 张，精确匹配 ${quantityScope.matchedIdentifiers.length} 张`,
    );
  }

  await search.fill(expected.longShipmentNo);
  await search.press("Enter");
  const long = page.locator(`.ant-table-tbody > tr[data-row-key="${expected.longShipmentID}"]`)
    .filter({ has: page.getByText(expected.longShipmentNo, { exact: true }) });
  await long.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  await long.click();
  await page.getByRole("button", { name: /查看明细/u }).click();
  const modal = page.getByRole("region", { name: "查看出货明细", exact: true });
  await modal.getByText(`${expected.longLineCount} 行`, { exact: true }).waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  await modal.getByRole("button", { name: "返回列表", exact: true }).click();
  return {
    quantityScope,
    specializedEvidence: {
      passed: true,
      registeredCount: expected.registeredCount,
      matchedCount: quantityScope.matchedIdentifiers.length,
      pageCandidateTotal: candidateTotal,
      referenceCount: expected.referenceCount,
      formCount: expected.formCount,
      coverageCount: expected.coverageCount,
      coverageRecords,
      longShipmentNo: expected.longShipmentNo,
      longShipmentID: expected.longShipmentID,
      longLineCount: expected.longLineCount,
    },
    currentBatchDOM: {
      mode: "exact_business_number",
      identifier: expected.longShipmentNo,
      visibleItems: 1,
      matchingCurrentBatchItems: 1,
      currentBatchVisible: true,
    },
  };
}

async function readListEvidence(page, target, datasetBinding) {
  const scopedTab = {
    "scheduling-tasks": "任务查询",
    outbound: "生产领料",
    "production-progress": "生产记录",
    "exception-decisions": "异常处理",
    "inventory-reservations": "库存预留",
    "customer-checks": "单笔核对",
    "supplier-checks": "单笔核对",
  }[target.key];
  if (scopedTab) {
    await page.getByRole("tab", { name: scopedTab, exact: true })
      .and(page.locator('[aria-selected="true"]')).waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  }
  if (target.key === "quality-inspections") {
    await page.getByRole("combobox", { name: "记录范围", exact: true }).click();
    await page.getByRole("option", { name: "含已替代记录", exact: true }).click();
  }
  let specializedEvidence = null;
  let currentBatchDOM = null;
  const expectedShipments =
    target.key === "shipments" ? datasetBinding?.dataset?.shipments : null;
  if (target.group === "mobile")
    return readMobileTaskEvidence(page, target, datasetBinding);
  const currentBatch = requireCurrentBatchTargetEvidence(
    target,
    datasetBinding,
  );
  if (target.key === "permission-center") {
    await page.getByRole("tab", { name: /员工账号/u }).click();
    await page
      .locator("#permission-admins-panel .erp-business-data-table-card .ant-table-tbody")
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  }
  if (target.key === "inventory") {
    await page.getByRole("tab", { name: "库存批次", exact: true }).click();
    await page
      .getByPlaceholder(BUSINESS_SEARCH_SCOPES.lots.placeholder, {
        exact: true,
      })
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  }
  if (target.key === "task-board") {
    const daily = dailyBrowserTaskProbe(currentBatch, "boss");
    if (daily) {
      await page.getByRole("tab", { name: "待我处理", exact: true }).click();
      return readDailyTaskPageEvidence(page, target, currentBatch, daily);
    }
  }
  const scope = target.key === "shipments" ? null
    : target.key === "scheduling-tasks" ? { search: new URL(page.url()).searchParams.get("q") }
    : await prepareListQuantityScope(page, target);
  let quantityScope;
  const filter = target.key === "shipments" ? null : resolveCurrentBatchListFilter(
    target,
    currentBatch,
    datasetBinding,
  );
  if (target.key === "shipments") {
    if (!expectedShipments) throw new BrowserAcceptanceError("出货报告缺少登记的出货单");
    ({ quantityScope, specializedEvidence, currentBatchDOM } = await readManualAcceptanceShipmentEvidence(page, expectedShipments));
  } else if (target.key === "print-center") {
    currentBatchDOM = filter;
  } else if (target.key === "system-audit-logs") {
    await page.waitForFunction(
      environmentAuditListReady,
      target.minimumRecords,
      {
        timeout: PAGE_TIMEOUT_MS,
      },
    );
    const snapshot = await readStableListSnapshot(page);
    const total = readScopedPageTotal(snapshot.totalTexts);
    quantityScope = {
      mode: "environment_audit_records",
      unit: target.key,
      scopeVerified: true,
      currentBatchApplicable: false,
      reason: "registered_not_applicable",
      total: total.total,
      totalConsistent: total.consistent,
      scope,
      snapshot,
    };
  } else if (target.key === "task-board") {
    quantityScope = await readTaskBoardQuantity(
      page,
      target,
      currentBatch,
      filter,
      datasetBinding?.dataset?.currentBatchDOMRecords?.[target.key],
    );
  } else if (
    filter.mode === "source_prefix" &&
    !Object.hasOwn(CANONICAL_SOURCE_ORDER_FIELDS, target.key)
  ) {
    quantityScope = await readPrefixQuantity(
      page,
      target,
      currentBatch,
      filter,
    );
  } else {
    quantityScope = await collectCanonicalQuantity(
      page,
      target,
      datasetBinding?.dataset?.currentBatchDOMRecords?.[target.key],
      scope,
    );
  }
  let snapshot =
    quantityScope?.snapshot || (await readStableListSnapshot(page));
  if (target.key === "products") {
    quantityScope.supportingSourceUnits = [
      {
        unit: "sku",
        actual:
          currentBatch.probes.find((probe) => probe.id === "product-skus")
            ?.actual ?? null,
        evidenceSource: "bound readiness probe",
        uiQuantityProven: false,
      },
    ];
  }
  // Representative lookup verifies fields and navigation after quantity has been
  // measured. Its one-row result never supplies a batch minimum.
  if (
    target.key !== "shipments" &&
    target.key !== "system-audit-logs" &&
    target.key !== "print-center"
  ) {
    currentBatchDOM = await filterVisibleListToCurrentBatch(
      page,
      target,
      filter,
    );
    snapshot = await readStableListSnapshot(page);
  }
  const metrics = {
    tableHeaders: snapshot.headers,
    tableRowCells: snapshot.rows.map((row) => row.cells),
  };
  const renderedItems =
    target.key === "print-center"
      ? await page.locator(".erp-print-center-template-btn").count()
      : snapshot.rows.length;
  const pageReportedTotal = quantityScope?.total || 0;
  if (FINANCE_BROWSER_PAGE_CONTRACT[target.key]) {
    specializedEvidence = evaluateFinanceFieldBrowserEvidence({
      targetKey: target.key,
      headers: metrics.tableHeaders,
      rows: metrics.tableRowCells,
      representatives: {
        ...datasetBinding?.readiness?.financeRepresentatives,
        ...(["customer-checks", "supplier-checks"].includes(target.key)
          ? { [target.key]: { factNo: filter.identifier } } : {}),
      },
    });
    if (!specializedEvidence.passed) {
      throw new BrowserAcceptanceError(
        `财务页面字段证据不完整：${[
          ...specializedEvidence.missingHeaders,
          ...specializedEvidence.forbiddenHeaders,
          ...specializedEvidence.valueMismatches,
        ].join("；")}`,
      );
    }
  }

  const specializedTarget = [
    "shipments",
    ...Object.keys(FINANCE_BROWSER_PAGE_CONTRACT),
  ].includes(target.key);
  if (quantityScope) delete quantityScope.snapshot;
  const evidence = evaluateCurrentBatchListEvidence({
    currentBatch,
    currentBatchDOM,
    renderedItems,
    pageReportedTotal,
    minimumRecords: target.minimumRecords,
    quantityScope,
    expectedUnit: target.key === "inventory" ? "inventory-lots" : target.key,
    exactEvidencePassed:
      !specializedTarget || specializedEvidence?.passed === true,
  });
  return {
    ...evidence,
    specializedEvidence,
    currentBatchProof:
      target.key === "system-audit-logs"
        ? { applicable: false, reason: "registered_not_applicable" }
        : { applicable: true, representative: currentBatchDOM },
    finalScope: {
      url: page.url(),
      quantitySearch: quantityScope?.scope?.search || "",
      representativeSearch: currentBatchDOM?.identifier || null,
    },
  };
}

export function evaluateShipmentReleaseEvidence(rows, schedule, nowMs) {
  let expectedSchedule;
  try {
    expectedSchedule = buildManualAcceptanceTaskSchedule(schedule?.anchorUnix);
  } catch (error) {
    return {
      passed: false,
      reason: `任务时间锚点无效：${error?.message || error}`,
    };
  }
  if (JSON.stringify(schedule) !== JSON.stringify(expectedSchedule)) {
    return { passed: false, reason: "任务时间锚点结构不一致" };
  }
  const observedAt = Number(nowMs);
  if (
    !Number.isFinite(observedAt) ||
    observedAt < schedule.anchorUnix * 1000 ||
    observedAt > schedule.dueSoonValidUntilUnix * 1000
  ) {
    return { passed: false, reason: "即将到期样例已超出本批有效时间窗口" };
  }
  const requirements = [
    [`${TASK_VISIBLE_CODE_PREFIX_BY_ROLE.warehouse}-02`, "可执行", "即将到期"],
    [`${TASK_VISIBLE_CODE_PREFIX_BY_ROLE.warehouse}-13`, "阻塞", "已超时"],
    [`${TASK_VISIBLE_CODE_PREFIX_BY_ROLE.warehouse}-16`, "已完成", null],
    [`${TASK_VISIBLE_CODE_PREFIX_BY_ROLE.warehouse}-19`, "退回", null],
  ];
  const expectedCodes = requirements.map(([code]) => code);
  const visibleCodes = (rows || []).map((item) => String(item?.code || ""));
  if (
    visibleCodes.length !== expectedCodes.length ||
    new Set(visibleCodes).size !== visibleCodes.length ||
    JSON.stringify([...visibleCodes].sort()) !==
      JSON.stringify([...expectedCodes].sort())
  ) {
    return {
      passed: false,
      reason: `当前批次必须精确显示 ${expectedCodes.join(", ")}`,
      observedCodes: visibleCodes,
      requiredCodes: expectedCodes,
    };
  }
  const missing = requirements.filter(([code, status, dueLabel]) => {
    const row = (rows || []).find((item) => item.code === code);
    return (
      !row ||
      !String(row.text || "").includes(status) ||
      (dueLabel && !String(row.text || "").includes(dueLabel))
    );
  });
  return {
    passed: missing.length === 0,
    reason: missing.length
      ? `缺少 ${missing.map(([code]) => code).join(", ")}`
      : null,
    observedAtUtc: new Date(observedAt).toISOString(),
    validUntilUtc: schedule.dueSoonValidUntilUtc,
    observedCodes: visibleCodes,
    requiredCodes: expectedCodes,
  };
}

export function assertBoundSimulatedPrintReports(source, fact) {
  const sourceRunId = requiredText(source?.runId, "source report runId");
  const target = requiredText(source?.target, "source report target");
  const identityFields = [
    "datasetKey",
    "dataVersion",
    "runId",
    "target",
    "backendURL",
    "databaseName",
    "semanticDigest",
  ];
  const identityMatches = identityFields.every(
    (field) =>
      requiredText(source?.[field], `source report ${field}`) ===
      requiredText(fact?.[field], `fact report ${field}`),
  );
  const runtimeMatches =
    requiredText(
      source?.runtime?.configRevision,
      "source report configRevision",
    ) ===
    requiredText(fact?.runtime?.configRevision, "fact report configRevision");
  const sourceAttestation = source?.runtime?.targetAttestation;
  const factAttestation = fact?.runtime?.targetAttestation;
  const runtimeAttestationMatches =
    target === CUSTOMER_TRIAL_133_TARGET
      ? sourceAttestation?.source === "out-of-band" &&
        factAttestation?.source === "out-of-band" &&
        ["release", "migration"].every(
          (field) =>
            requiredText(
              sourceAttestation?.[field],
              `source report ${field}`,
            ) ===
            requiredText(factAttestation?.[field], `fact report ${field}`),
        )
      : !sourceAttestation && !factAttestation;
  const financeFieldContract = inspectFinanceFieldContract(
    fact?.referenceRecords?.financeFacts || [],
  );
  const financeFieldContractMatches =
    financeFieldContract.complete &&
    financeFieldContract.coveragePercent === 100 &&
    fact?.financeFieldContract?.complete === true &&
    fact?.financeFieldContract?.coveragePercent === 100 &&
    fact?.financeFieldContract?.digest === financeFieldContract.digest;
  if (
    source?.mode !== "apply" ||
    fact?.mode !== "apply" ||
    source?.simulatedOnly !== true ||
    fact?.simulatedOnly !== true ||
    source?.realCustomerImport !== false ||
    fact?.realCustomerImport !== false ||
    fact?.reportContract !== SOURCE_DRIVEN_FACT_REPORT_CONTRACT ||
    !identityMatches ||
    !runtimeMatches ||
    !runtimeAttestationMatches ||
    !financeFieldContractMatches
  ) {
    throw new BrowserAcceptanceError(
      "打印验收只接受同一批次、同一运行配置的本机模拟业务记录",
    );
  }
  const exactLongRecord = (
    records,
    identityField,
    label,
    { preferredStatuses = [] } = {},
  ) => {
    const matches = (Array.isArray(records) ? records : []).filter(
      (item) =>
        Array.isArray(item?.items) &&
        item.items.length === 25 &&
        String(item?.[identityField] || "").trim(),
    );
    if (matches.length === 0) {
      throw new BrowserAcceptanceError(`同批源数据缺少 25 行${label}打印样本`);
    }
    const statusPriority = new Map(
      preferredStatuses.map((status, index) => [status, index]),
    );
    const selected = matches.slice().sort((left, right) => {
      const leftPriority =
        statusPriority.get(String(left?.status || "").toUpperCase()) ??
        preferredStatuses.length;
      const rightPriority =
        statusPriority.get(String(right?.status || "").toUpperCase()) ??
        preferredStatuses.length;
      return (
        leftPriority - rightPriority ||
        String(left[identityField]).localeCompare(
          String(right[identityField]),
          "zh-CN",
        )
      );
    })[0];
    return {
      recordQuery: requiredText(
        selected[identityField],
        `${label}打印样本编号`,
      ),
      lineCount: selected.items.length,
    };
  };
  const printRecords = {
    purchaseOrder: exactLongRecord(
      source?.referenceRecords?.purchaseOrders,
      "orderNo",
      "采购订单",
    ),
    outsourcingOrder: exactLongRecord(
      source?.referenceRecords?.outsourcingOrders,
      "orderNo",
      "委外订单",
    ),
    bomVersion: exactLongRecord(
      [
        ...(Array.isArray(source?.referenceRecords?.bomVersions)
          ? source.referenceRecords.bomVersions
          : []),
        ...(Array.isArray(source?.steps)
          ? source.steps
              .filter(
                (item) =>
                  item?.target === "bom_version" &&
                  ["create", "reuse"].includes(item?.action) &&
                  Number.isSafeInteger(item?.id) &&
                  item.id > 0 &&
                  Number.isSafeInteger(item?.items) &&
                  item.items > 0,
              )
              .map((item) => ({
                version: item.key,
                items: Array.from({ length: item.items }, () => null),
              }))
          : []),
      ],
      "version",
      "产品结构版本",
      { preferredStatuses: ["ACTIVE", "DRAFT"] },
    ),
  };
  return {
    datasetKey: requiredText(source?.datasetKey, "source report datasetKey"),
    dataVersion: requiredText(source?.dataVersion, "source report dataVersion"),
    runId: sourceRunId,
    sourceRunId,
    factRunId: requiredText(fact?.runId, "fact report runId"),
    target,
    backendURL: requiredText(source?.backendURL, "source report backendURL"),
    databaseName: requiredText(
      source?.databaseName,
      "source report databaseName",
    ),
    semanticDigest: requiredText(
      source?.semanticDigest,
      "source report semanticDigest",
    ),
    sourcePrefix: requiredText(source?.prefix, "source report prefix"),
    configRevision: requiredText(
      source?.runtime?.configRevision,
      "source report configRevision",
    ),
    financeFieldDigest: financeFieldContract.digest,
    financeRepresentatives: financeFieldContract.representatives,
    printRecords,
    runtimeAttestation:
      target === CUSTOMER_TRIAL_133_TARGET
        ? {
            source: "out-of-band",
            release: sourceAttestation.release,
            migration: sourceAttestation.migration,
          }
        : null,
  };
}

async function loadBoundSimulatedPrintInput({
  sourceReportPath,
  factReportPath,
  backendURL,
}) {
  const [sourceRaw, factRaw] = await Promise.all([
    fs.readFile(sourceReportPath, "utf8"),
    fs.readFile(factReportPath, "utf8"),
  ]);
  const source = JSON.parse(sourceRaw);
  const fact = JSON.parse(factRaw);
  const identity = assertBoundSimulatedPrintReports(source, fact);
  if (identity.backendURL !== backendURL) {
    throw new BrowserAcceptanceError(
      "浏览器后端与同批模拟数据报告的 backendURL 不一致",
    );
  }
  return {
    ...identity,
    sourceReportPath: path.relative(REPO_ROOT, sourceReportPath),
    factReportPath: path.relative(REPO_ROOT, factReportPath),
    sourceReportSHA256: createHash("sha256").update(sourceRaw).digest("hex"),
    factReportSHA256: createHash("sha256").update(factRaw).digest("hex"),
  };
}

export function assertManualAcceptanceTaskGroupCoverage(
  readiness,
  taskReportCoverage = null,
) {
  const taskInput = readiness?.reportInputs?.taskReport;
  const coverage = readiness?.summary?.taskGroupCoverage;
  const digest = String(taskInput?.taskGroupCoverageDigest || "");
  const expectedRoles = [...MANUAL_ACCEPTANCE_BUSINESS_ROLE_KEYS].sort();
  const actualRoles = Object.keys(coverage?.byRole || {}).sort();
  const relevantProbes = (
    Array.isArray(readiness?.probes) ? readiness.probes : []
  ).filter((probe) => /^mobile-tasks:/u.test(probe?.id || ""));
  if (taskInput?.dailyTaskBoardContract === MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT) {
    const byRole = new Map(relevantProbes.map((probe) => [probe.exactOwnerRoleKey, probe]));
    const valid = coverage?.contract === MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT &&
      coverage.complete === true && byRole.size === expectedRoles.length &&
      expectedRoles.every((role) => {
        const probe = byRole.get(role);
        const codes = probe?.dailyTaskCodes;
        const expected = taskReportCoverage?.samples?.filter((row) => row.role === role).map((row) => row.taskCode);
        return probe?.status === "pass" && probe.batchEvidence === "exact_references" &&
          Array.isArray(codes) && codes.length > 0 && codes.length === probe.actual &&
          new Set(codes).size === codes.length && coverage.byRole?.[role]?.actual === probe.actual &&
          (!taskReportCoverage || (taskReportCoverage.contract === MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT &&
            JSON.stringify(expected?.slice().sort()) === JSON.stringify(codes.slice().sort())));
      });
    if (!valid) throw new BrowserAcceptanceError("长期手测的九岗位没有精确关联任务读回");
    return coverage;
  }
  const validProbeCoverage =
    relevantProbes.length >= expectedRoles.length &&
    relevantProbes.every(
      (probe) =>
        Array.isArray(probe.requiredScenarios) &&
        probe.requiredScenarios.length > 0 &&
        Array.isArray(probe.requiredTaskGroups) &&
        probe.requiredTaskGroups.length > 0 &&
        probe.taskGroupCounts &&
        typeof probe.taskGroupCounts === "object" &&
        !Array.isArray(probe.taskGroupCounts) &&
        probe.requiredTaskGroups.every(
          (taskGroup) => Number(probe.taskGroupCounts[taskGroup] || 0) > 0,
        ) &&
        Array.isArray(probe.missingTaskGroups) &&
        probe.missingTaskGroups.length === 0 &&
        Array.isArray(probe.unknownTaskGroups) &&
        probe.unknownTaskGroups.length === 0 &&
        probe.enoughTaskGroups === true &&
        probe.scenarioCounts &&
        typeof probe.scenarioCounts === "object" &&
        !Array.isArray(probe.scenarioCounts) &&
        probe.requiredScenarios.every(
          (scenarioKey) => Number(probe.scenarioCounts[scenarioKey] || 0) > 0,
        ) &&
        Array.isArray(probe.missingScenarios) &&
        probe.missingScenarios.length === 0 &&
        Array.isArray(probe.unknownScenarios) &&
        probe.unknownScenarios.length === 0 &&
        probe.enoughScenarios === true,
    );
  const validSummaryCoverage = expectedRoles.every((roleKey) => {
    const role = coverage?.byRole?.[roleKey];
    if (
      !Array.isArray(role?.taskGroups) ||
      role.taskGroups.length === 0 ||
      !role.groups ||
      typeof role.groups !== "object" ||
      Array.isArray(role.groups)
    ) {
      return false;
    }
    const groupKeys = Object.keys(role.groups).sort();
    if (
      JSON.stringify([...role.taskGroups].sort()) !== JSON.stringify(groupKeys)
    ) {
      return false;
    }
    return groupKeys.every((taskGroup) => {
      const group = role.groups[taskGroup];
      return (
        Array.isArray(group?.requiredScenarios) &&
        group.requiredScenarios.length > 0 &&
        group.scenarioCounts &&
        typeof group.scenarioCounts === "object" &&
        !Array.isArray(group.scenarioCounts) &&
        group.requiredScenarios.every(
          (scenarioKey) => Number(group.scenarioCounts[scenarioKey] || 0) > 0,
        ) &&
        Array.isArray(group.missingScenarios) &&
        group.missingScenarios.length === 0 &&
        Array.isArray(group.unknownScenarios) &&
        group.unknownScenarios.length === 0 &&
        group.enoughScenarios === true
      );
    });
  });
  const taskReportCoverageMatches = taskReportCoverage
    ? taskReportCoverage.catalogScenarioDigest === digest &&
      expectedRoles.every((roleKey) => {
        const taskGroups = [
          ...(taskReportCoverage.taskGroupsByRole?.[roleKey] || []),
        ].sort();
        const summaryRole = coverage?.byRole?.[roleKey];
        if (
          JSON.stringify(taskGroups) !==
          JSON.stringify([...(summaryRole?.taskGroups || [])].sort())
        ) {
          return false;
        }
        return taskGroups.every(
          (taskGroup) =>
            JSON.stringify(
              Object.entries(
                taskReportCoverage.scenariosByRoleTaskGroup?.[roleKey]?.[
                  taskGroup
                ] || {},
              ).sort(([left], [right]) => left.localeCompare(right)),
            ) ===
            JSON.stringify(
              Object.entries(
                summaryRole?.groups?.[taskGroup]?.scenarioCounts || {},
              ).sort(([left], [right]) => left.localeCompare(right)),
            ),
        );
      })
    : true;
  if (
    !/^[0-9a-f]{64}$/u.test(digest) ||
    coverage?.catalogScenarioDigest !== digest ||
    coverage?.complete !== true ||
    JSON.stringify(actualRoles) !== JSON.stringify(expectedRoles) ||
    !validSummaryCoverage ||
    !validProbeCoverage ||
    !taskReportCoverageMatches
  ) {
    throw new BrowserAcceptanceError(
      "readiness 未完整证明九个岗位的 taskGroup 与场景覆盖",
    );
  }
  return {
    catalogScenarioDigest: digest,
    roleCount: actualRoles.length,
    relevantProbeCount: relevantProbes.length,
    complete: true,
  };
}

export function assertManualAcceptanceBrowserReadinessBinding(
  readiness,
  printInput,
) {
  const summary = readiness?.summary || {};
  const substrate = assertManualAcceptanceDatasetReadinessBoundary(
    readiness,
    summary.queryEvidenceComplete === true ? 0 : 1,
  );
  const factInput = readiness?.reportInputs?.factReport;
  const sourceInput = readiness?.reportInputs?.sourceReport;
  const taskInput = readiness?.reportInputs?.taskReport;
  const identityFields = [
    "datasetKey",
    "dataVersion",
    "runId",
    "target",
    "backendURL",
    "databaseName",
    "semanticDigest",
  ];
  const factMatches = identityFields.every(
    (field) => String(factInput?.[field] || "") === String(printInput[field]),
  );
  const sourceMatches =
    ["datasetKey", "dataVersion", "target", "backendURL", "databaseName"].every(
      (field) =>
        String(sourceInput?.[field] || "") === String(printInput[field] || ""),
    ) &&
    String(sourceInput?.runId || "") === printInput.sourceRunId &&
    String(sourceInput?.prefix || "") === printInput.sourcePrefix;
  const taskProfile = String(taskInput?.taskProfile || "").trim();
  let taskProfileContract = null;
  let expectedTaskIdentity = null;
  try {
    taskProfileContract = taskProfile
      ? getManualAcceptanceTaskProfileContract(taskProfile)
      : null;
    expectedTaskIdentity = taskProfileContract
      ? manualAcceptanceTaskBatchIdentity(printInput.sourceRunId, {
          taskProfile,
        })
      : null;
  } catch {
    taskProfileContract = null;
    expectedTaskIdentity = null;
  }
  const taskMatches =
    expectedTaskIdentity !== null &&
    ["datasetKey", "dataVersion", "target", "backendURL", "databaseName"].every(
      (field) =>
        String(taskInput?.[field] || "") === String(printInput[field] || ""),
    ) &&
    String(taskInput?.runId || "") === printInput.sourceRunId &&
    String(taskInput?.copyRevision || "") ===
      expectedTaskIdentity.copyRevision &&
    String(taskInput?.prefix || "") === expectedTaskIdentity.prefix &&
    String(taskInput?.sourceType || "") === TASK_SOURCE_TYPE &&
    Number(taskInput?.sourceID) === expectedTaskIdentity.sourceID;
  const taskGroupCoverage = assertManualAcceptanceTaskGroupCoverage(readiness);
  const runtimeMatches =
    readiness?.datasetKey === printInput.datasetKey &&
    readiness?.dataVersion === printInput.dataVersion &&
    readiness?.runId === printInput.sourceRunId &&
    readiness?.target === printInput.target &&
    readiness?.backendURL === printInput.backendURL &&
    readiness?.databaseName === printInput.databaseName &&
    readiness?.customerKey === CUSTOMER_KEY &&
    readiness?.runtimePreflight?.target === printInput.target &&
    readiness?.runtimePreflight?.customerKey === CUSTOMER_KEY &&
    readiness?.runtimePreflight?.configRevision === printInput.configRevision &&
    factInput?.runtime?.configRevision === printInput.configRevision;
  const financeFieldMatches =
    summary.financeFieldEvidenceComplete === true &&
    readiness?.financeFieldContract?.complete === true &&
    readiness?.financeFieldContract?.coveragePercent === 100 &&
    readiness?.financeFieldContract?.digest === printInput.financeFieldDigest &&
    factInput?.financeFieldContract?.digest === printInput.financeFieldDigest;
  const reportedAttestation = factInput?.runtime?.targetAttestation;
  const remoteAttestationMatches =
    printInput.target === CUSTOMER_TRIAL_133_TARGET
      ? reportedAttestation?.source === "out-of-band" &&
        ["release", "migration"].every(
          (field) =>
            String(reportedAttestation?.[field] || "") ===
            String(printInput.runtimeAttestation?.[field] || ""),
        )
      : !reportedAttestation && !printInput.runtimeAttestation;
  if (
    !factMatches ||
    !sourceMatches ||
    !taskMatches ||
    !runtimeMatches ||
    !financeFieldMatches ||
    !remoteAttestationMatches
  ) {
    throw new BrowserAcceptanceError(
      "readiness 报告与当前模拟数据批次或运行态身份不一致",
    );
  }
  return {
    ...substrate,
    datasetRunnerRevision: MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT,
    sourcePrefix: printInput.sourcePrefix,
    taskRunId: taskInput.runId,
    taskPrefix: taskInput.prefix,
    taskProfile,
    taskCopyRevision: expectedTaskIdentity.copyRevision,
    taskSourceType: taskInput.sourceType,
    taskSourceID: Number(taskInput.sourceID),
    taskVisibleCodePrefixes: {
      ...taskProfileContract.visibleCodePrefixByRole,
    },
    taskGroupCoverage,
    financeFieldDigest: printInput.financeFieldDigest,
    financeRepresentatives: printInput.financeRepresentatives,
    currentBatchTargets: buildManualAcceptanceCurrentBatchReadiness(readiness),
  };
}

async function loadBoundReadinessInput({ readinessReportPath, printInput }) {
  const raw = await fs.readFile(readinessReportPath, "utf8");
  const report = JSON.parse(raw);
  const binding = assertManualAcceptanceBrowserReadinessBinding(
    report,
    printInput,
  );
  return {
    ...binding,
    ...(report.taskInformation ? { taskInformation: report.taskInformation } : {}),
    readinessReportPath: path.relative(REPO_ROOT, readinessReportPath),
    readinessReportSHA256: createHash("sha256").update(raw).digest("hex"),
  };
}

async function readJSONEvidence(reportPath, label) {
  let raw;
  let report;
  try {
    raw = await fs.readFile(reportPath, "utf8");
    report = JSON.parse(raw);
  } catch (error) {
    throw new BrowserAcceptanceError(
      `${label} 无法读取：${error?.message || error}`,
      2,
    );
  }
  return { raw, report };
}

function expectedDatasetTargetAlias(policyTarget) {
  if (policyTarget === SCENARIO_DEMO_TARGET) return SCENARIO_DEMO_TARGET;
  return policyTarget === CUSTOMER_TRIAL_133_TARGET ? policyTarget : "local";
}

function assertCurrentBrowserDatasetPlan({ dataset, source, printInput }) {
  const sourceScaleProfile = dataset?.sourceScaleProfile;
  if (
    typeof sourceScaleProfile !== "string" ||
    !Object.hasOwn(MANUAL_ACCEPTANCE_SOURCE_SCALE_PROFILES, sourceScaleProfile)
  ) {
    throw new BrowserAcceptanceError(
      "dataset apply 报告缺少登记的 sourceScaleProfile",
    );
  }
  const targetAlias = expectedDatasetTargetAlias(printInput.target);
  const expected = buildManualAcceptanceDatasetTargetPlan({
    targetAlias,
    sourceScaleProfile,
    backendURL: printInput.backendURL,
    databaseName: printInput.databaseName,
    dataVersion: printInput.dataVersion,
    runId: printInput.sourceRunId,
  });
  const scale = expected.semanticPlan.stages.find(
    (stage) => stage.key === "source",
  ).expected.scale;
  const fingerprints = resolveManualAcceptanceDatasetStageLogicFingerprints();
  if (
    ["alias", "policyTarget", "backendURL", "databaseName"].some(
      (field) => dataset.target?.[field] !== expected.target[field],
    ) ||
    source?.sourceScaleProfile !== sourceScaleProfile ||
    dataset.semanticDigest !== expected.semanticDigest ||
    dataset.chainDataDigest !== expected.chainDataDigest ||
    dataset.chainVerificationDigest !== expected.chainVerificationDigest ||
    Object.keys(source?.scale || {}).length !== Object.keys(scale).length ||
    Object.entries(scale).some(
      ([key, value]) => source.scale?.[key] !== value,
    ) ||
    !Array.isArray(dataset.stages) ||
    dataset.stages.length !== MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.length ||
    dataset.stages.some(
      (stage, index) =>
        stage.key !== MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS[index] ||
        stage.semanticDigest !== expected.semanticDigest ||
        stage.references?.runner?.logicFingerprint !==
          fingerprints.get(stage.key),
    )
  ) {
    throw new BrowserAcceptanceError(
      "dataset apply 报告必须绑定当前登记配方与全部阶段逻辑",
    );
  }
}

export function assertScenarioDemoBrowserDataset({
  dataset,
  components,
  componentDigests,
  printInput,
}) {
  assertScenarioDemoBrowserMode({
    scenarioDemoSharedLocal: true,
    target: printInput.target,
    backendURL: printInput.backendURL,
  });
  const source = components.source.report;
  const baseline = components.baseline.report;
  const core = components.core.report;
  const proof = dataset.freshEmptyBaseline;
  assertCurrentBrowserDatasetPlan({ dataset, source, printInput });
  if (
    dataset.sourceScaleProfile !== "volume" ||
    dataset.target?.alias !== SCENARIO_DEMO_TARGET ||
    dataset.target?.policyTarget !== SCENARIO_DEMO_TARGET ||
    source.sourceScaleProfile !== "volume"
  ) {
    throw new BrowserAcceptanceError(
      "scenario-demo 报告必须绑定当前 volume 配方与全部阶段逻辑",
    );
  }
  if (
    proof?.status !== "completed" ||
    proof?.lifecycle !== "long-lived" ||
    !["persistent_target_baseline", "validated_resume_receipt"].includes(
      proof.origin,
    ) ||
    !["verified", "reused"].includes(proof.operation) ||
    path.resolve(proof.reportPath || "") !== components.baseline.path ||
    proof.componentDigest !== componentDigests.baseline ||
    baseline.contract !== PERSISTENT_BASELINE_REPORT_CONTRACT ||
    baseline.mode !== "verify" ||
    baseline.scope !== "manual-acceptance-persistent-target-baseline" ||
    baseline.simulatedOnly !== true ||
    baseline.summary?.exactEmptyBusinessBaseline !== false ||
    baseline.summary?.legacyDataPreserved !== true ||
    baseline.summary?.currentBatchGuard !==
      "component-exact-create-or-readback" ||
    baseline.runtimeIdentity?.databaseName !== printInput.databaseName ||
    baseline.runtimeIdentity?.proof !== "matched-v1" ||
    baseline.runtimeIdentity?.release != null ||
    baseline.runtimeIdentity?.migration != null ||
    baseline.databaseRebuildProof != null ||
    dataset.databaseRebuildProof != null ||
    core.configRevision !== printInput.configRevision ||
    Object.entries(SCENARIO_DEMO_BROWSER_CONFIG).some(
      ([field, value]) =>
        String(core[field] ?? "") !== value ||
        String(baseline.customerConfig?.[field] ?? "") !== value,
    )
  ) {
    throw new BrowserAcceptanceError(
      "scenario-demo 必须绑定正式长期基线与当前登记配置，不能冒充 fresh empty baseline",
    );
  }
  return {
    origin: proof.origin,
    operation: proof.operation,
    lifecycle: "long-lived",
    reportPath: path.relative(REPO_ROOT, components.baseline.path),
    componentDigest: componentDigests.baseline,
    exactEmptyBusinessBaseline: false,
    legacyDataPreserved: true,
    currentStageLogicVerified: true,
    databaseName: printInput.databaseName,
    sourceScaleProfile: "volume",
  };
}

export async function verifyScenarioDemoBrowserRuntimeIdentity(
  printInput,
  {
    fetchImpl = fetch,
    readRepository = readRepositoryIdentity,
    readBundle = readActiveRuntimeBundle,
    readSource = readRuntimeSource,
  } = {},
) {
  assertScenarioDemoBrowserMode({
    scenarioDemoSharedLocal: true,
    target: printInput.target,
    backendURL: printInput.backendURL,
  });
  resolveManualAcceptanceTarget({
    target: SCENARIO_DEMO_TARGET,
    backendURL: printInput.backendURL,
    datasetKey: printInput.datasetKey,
    databaseName: printInput.databaseName,
    dataVersion: printInput.dataVersion,
    runId: printInput.sourceRunId,
  });
  const repository = await readRepository(REPO_ROOT);
  const bundle = await readBundle(REPO_ROOT);
  const source = await readSource(REPO_ROOT);
  assertRepositoryIdentityEqual(repository, await readRepository(REPO_ROOT));
  const migrationFiles = (
    await fs.readdir(path.join(REPO_ROOT, "server/internal/data/model/migrate"))
  )
    .filter((file) => /^\d{14}_.+\.sql$/u.test(file))
    .sort();
  if (
    repository.dirty !== false ||
    !/^[0-9a-f]{40}$/u.test(repository.commit || "") ||
    !/^[0-9a-f]{64}$/u.test(repository.fingerprint || "") ||
    !/^[0-9a-f]{64}$/u.test(source.fingerprint || "") ||
    !/^[0-9a-f]{64}$/u.test(source.backendFingerprint || "") ||
    !bundle ||
    bundle.backendSourceFingerprint !== source.backendFingerprint ||
    bundle.migrationVersion !== migrationFiles.at(-1)?.slice(0, 14)
  ) {
    throw new BrowserAcceptanceError(
      "scenario-demo 浏览器验收要求 clean SHA 与当前源码、正式运行版本和 migration 一致",
    );
  }
  await verifyLocalRuntimeIdentity(
    bundle,
    printInput.backendURL,
    printInput.databaseName,
    fetchImpl,
  );
  return {
    databaseName: printInput.databaseName,
    release: runtimeServerVersion(bundle),
    migration: bundle.migrationVersion,
    proof: "matched-v1",
    repository: { ...repository },
    sourceFingerprint: source.fingerprint,
    backendSourceFingerprint: source.backendFingerprint,
    bundleId: bundle.id,
    bundleSourceFingerprint: bundle.sourceFingerprint,
    bundleArtifactHash: bundle.artifactHash,
  };
}

export async function verifyScenarioDemoBrowserSession({
  storageState,
  baseURL,
  printInput,
  fetchImpl = fetch,
}) {
  assertScenarioDemoBrowserMode({
    scenarioDemoSharedLocal: true,
    target: printInput.target,
    backendURL: printInput.backendURL,
    baseURL,
  });
  const token = storageState?.origins
    ?.find((entry) => entry.origin === baseURL)
    ?.localStorage?.find((entry) => entry.name === "admin_access_token")?.value;
  if (!token) throw new BrowserAcceptanceError("缺少当前正式账号的内存会话");
  const response = await fetchImpl(
    `${printInput.backendURL}/rpc/customer_config`,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "browser-preflight-get_effective_session",
        method: "get_effective_session",
        params: { customer_key: CUSTOMER_KEY },
      }),
    },
  );
  const payload = await response.json();
  if (!response.ok || response.redirected || payload?.result?.code !== 0) {
    throw new BrowserAcceptanceError(
      "scenario-demo get_effective_session 只读身份检查失败",
    );
  }
  const session = payload.result.data?.session;
  if (
    session?.source !== "active_customer_config_revision" ||
    session?.customer?.key !== CUSTOMER_KEY ||
    session.configRevision !== printInput.configRevision ||
    Object.entries(SCENARIO_DEMO_BROWSER_CONFIG).some(
      ([field, value]) => String(session[field] ?? "") !== value,
    )
  ) {
    throw new BrowserAcceptanceError(
      "scenario-demo 当前 active 配置与登记配置或 canonical 报告不一致",
    );
  }
  return {
    customerKey: session.customer.key,
    source: session.source,
    ...SCENARIO_DEMO_BROWSER_CONFIG,
  };
}

function firstCurrentBatchBusinessNo(records, fields, predicate = () => true) {
  const record = (Array.isArray(records) ? records : []).find(predicate);
  if (!record) return null;
  for (const field of fields) {
    const value = String(record?.[field] || "").trim();
    if (value) return value;
  }
  return null;
}

function isProductionIssue(row) {
  return (row.fact_type || row.factType) === "MATERIAL_ISSUE";
}

function accountChecksFor(records = [], party) {
  const sourceTypes = new Map(records.map((row) => [Number(row.id), row.fact_type || row.factType]));
  return records.filter((row) => {
    if ((row.fact_type || row.factType) !== "RECONCILIATION") return false;
    const source = sourceTypes.get(Number(row.source_id ?? row.sourceID ?? row.sourceId));
    return party === "CUSTOMER" ? ["RECEIVABLE", "INVOICE"].includes(source) : source === "PAYABLE";
  });
}

function activeCheckNo(records, party) {
  return firstCurrentBatchBusinessNo(
    accountChecksFor(records, party), ["fact_no", "factNo"],
    (row) => ["POSTED", "SETTLED"].includes(row.status),
  );
}

export function currentBatchFactIdentifiers(factReport) {
  const records = factReport?.referenceRecords || {};
  const sourceTaskCode = (prefix, items, predicate) => {
    const item = (Array.isArray(items) ? items : []).find(predicate);
    const id = Number(item?.id || 0);
    return Number.isSafeInteger(id) && id > 0 ? `${prefix}-${id}` : "";
  };
  const financeNo = (factType) => {
    const representative =
      factReport?.financeFieldContract?.representatives?.[factType]?.active ||
      factReport?.financeFieldContract?.representatives?.[factType]?.value;
    const representativeNo = String(representative?.factNo || "").trim();
    if (representativeNo) return representativeNo;
    return firstCurrentBatchBusinessNo(
      records.financeFacts,
      ["fact_no", "factNo"],
      (item) =>
        String(item?.fact_type || item?.factType || "").toUpperCase() ===
        factType,
    );
  };
  const currentProductionOrderNo =
    firstCurrentBatchBusinessNo(
      records.productionOrders,
      ["order_no", "orderNo"],
      (item) => String(item?.status || "").toUpperCase() === "RELEASED",
    ) ||
    firstCurrentBatchBusinessNo(
      records.productionOrders,
      ["order_no", "orderNo"],
      (item) => String(item?.status || "").toUpperCase() === "DRAFT",
    );
  return {
    "quality-inspections": firstCurrentBatchBusinessNo(
      records.qualityInspections,
      ["inspection_no", "inspectionNo"],
    ),
    inbound: firstCurrentBatchBusinessNo(records.purchaseReceipts, [
      "receipt_no",
      "receiptNo",
    ]),
    inventory: firstCurrentBatchBusinessNo(records.inventoryLots, [
      "lot_no",
      "lotNo",
    ]),
    "production-orders": currentProductionOrderNo,
    "production-progress": firstCurrentBatchBusinessNo(
      records.productionFacts,
      ["fact_no", "factNo"],
    ),
    "scheduling-tasks": sourceTaskCode(
      "source-production-scheduling",
      records.productionOrders,
      (item) =>
        ["RELEASED", "CLOSED"].includes(
          String(item?.status || "").toUpperCase(),
        ),
    ),
    "exception-decisions": (() => {
      const decision = (records.productionExceptions || []).find(
        (item) =>
          String(
            item?.decision_type || item?.decisionType || "",
          ).toUpperCase() === "OVER_ISSUE" &&
          String(item?.status || "").toUpperCase() === "APPROVED" &&
          String(
            item?.approval_task_code || item?.approvalTaskCode || "",
          ).startsWith("PROC-"),
      );
      return String(decision?.decision_no || decision?.decisionNo || "");
    })(),
    outbound: firstCurrentBatchBusinessNo(records.productionFacts, ["fact_no", "factNo"], isProductionIssue),
    "inventory-reservations": firstCurrentBatchBusinessNo(records.stockReservations, [
      "reservation_no",
      "reservationNo",
    ]),
    shipments: firstCurrentBatchBusinessNo(records.shipments, [
      "shipment_no",
      "shipmentNo",
    ]),
    "customer-checks": activeCheckNo(records.financeFacts, "CUSTOMER"),
    "supplier-checks": activeCheckNo(records.financeFacts, "SUPPLIER"),
    payables: financeNo("PAYABLE"),
    receivables: financeNo("RECEIVABLE"),
    "finance-payments": firstCurrentBatchBusinessNo(records.financePayments, [
      "payment_no",
      "paymentNo",
    ]),
  };
}

export function resolveManualAcceptanceDatasetReportRoot({
  datasetReportPath,
  dataVersion,
  targetAlias,
}) {
  const absoluteReportPath = path.resolve(
    requiredText(datasetReportPath, "--dataset-report"),
  );
  const relativeReportPath = path.relative(
    DATASET_REPORT_ROOT,
    absoluteReportPath,
  );
  if (
    !relativeReportPath ||
    relativeReportPath.startsWith("..") ||
    path.isAbsolute(relativeReportPath)
  ) {
    throw new BrowserAcceptanceError(
      "dataset apply 报告必须位于受控 dataset 目录",
      2,
    );
  }

  const reportSegments = relativeReportPath.split(path.sep);
  const canonicalTail = [
    requiredText(dataVersion, "dataset dataVersion"),
    requiredText(targetAlias, "dataset targetAlias"),
    "dataset",
    "apply-report.json",
  ];
  if (
    reportSegments.length === canonicalTail.length &&
    reportSegments.every((segment, index) => segment === canonicalTail[index])
  ) {
    return DATASET_REPORT_ROOT;
  }

  const lifecycleRunID = reportSegments[1] || "";
  let normalizedLifecycleRunID = "";
  try {
    normalizedLifecycleRunID = normalizeDatabaseRunID(lifecycleRunID);
  } catch {
    normalizedLifecycleRunID = "";
  }
  const lifecycleSegments = ["lifecycle", lifecycleRunID, ...canonicalTail];
  if (
    targetAlias !== SCENARIO_DEMO_TARGET &&
    lifecycleRunID &&
    normalizedLifecycleRunID === lifecycleRunID &&
    reportSegments.length === lifecycleSegments.length &&
    reportSegments.every(
      (segment, index) => segment === lifecycleSegments[index],
    )
  ) {
    return path.join(DATASET_REPORT_ROOT, "lifecycle", lifecycleRunID);
  }

  throw new BrowserAcceptanceError(
    "dataset apply 报告不在当前批次与目标的 canonical 或 lifecycle path",
    2,
  );
}

async function assertManualAcceptanceDatasetEvidenceRealPath(
  evidencePath,
  label,
) {
  let reportRootRealPath;
  let evidenceRealPath;
  try {
    [reportRootRealPath, evidenceRealPath] = await Promise.all([
      fs.realpath(DATASET_REPORT_ROOT),
      fs.realpath(evidencePath),
    ]);
  } catch {
    throw new BrowserAcceptanceError(`${label}不存在或无法读取`, 2);
  }
  const relativeEvidencePath = path.relative(
    DATASET_REPORT_ROOT,
    path.resolve(evidencePath),
  );
  const expectedRealPath = path.resolve(
    reportRootRealPath,
    relativeEvidencePath,
  );
  if (evidenceRealPath !== expectedRealPath) {
    throw new BrowserAcceptanceError(
      `${label}真实路径不是受控 canonical path`,
      2,
    );
  }
}

export async function verifyManualAcceptanceDatasetApplyReportBinding({
  datasetReportPath,
  sourceReportPath,
  factReportPath,
  readinessReportPath,
  printInput,
  scenarioDemoSharedLocal = false,
}) {
  assertScenarioDemoBrowserMode({
    scenarioDemoSharedLocal,
    target: printInput.target,
    backendURL: printInput.backendURL,
  });
  if (!datasetReportPath) {
    throw new BrowserAcceptanceError(
      "浏览器验收必须提供同批 --dataset-report",
      2,
    );
  }
  const targetAlias = expectedDatasetTargetAlias(printInput.target);
  const datasetReportRoot = resolveManualAcceptanceDatasetReportRoot({
    datasetReportPath,
    dataVersion: printInput.dataVersion,
    targetAlias,
  });
  const expectedDatasetPath = path.resolve(
    datasetReportRoot,
    printInput.dataVersion,
    targetAlias,
    "dataset/apply-report.json",
  );
  if (path.resolve(datasetReportPath) !== expectedDatasetPath) {
    throw new BrowserAcceptanceError(
      "dataset apply 报告不在当前批次与目标的 canonical path",
      2,
    );
  }
  await assertManualAcceptanceDatasetEvidenceRealPath(
    expectedDatasetPath,
    "dataset apply 报告",
  );
  const datasetEvidence = await readJSONEvidence(
    expectedDatasetPath,
    "dataset apply 报告",
  );
  const dataset = datasetEvidence.report;
  const datasetSemanticDigest =
    typeof dataset?.semanticDigest === "string" &&
    /^[0-9a-f]{64}$/u.test(dataset.semanticDigest)
      ? dataset.semanticDigest
      : "";
  const identityMatches =
    dataset?.contract === MANUAL_ACCEPTANCE_DATASET_APPLY_REPORT_CONTRACT &&
    dataset?.mode === "apply" &&
    dataset?.scope === "manual-acceptance-dataset" &&
    dataset?.ok === true &&
    dataset?.failedStage == null &&
    dataset?.datasetKey === printInput.datasetKey &&
    dataset?.dataVersion === printInput.dataVersion &&
    dataset?.runId === printInput.sourceRunId &&
    Boolean(datasetSemanticDigest) &&
    dataset?.target?.alias === targetAlias &&
    dataset?.target?.policyTarget === printInput.target &&
    dataset?.target?.backendURL === printInput.backendURL &&
    dataset?.target?.databaseName === printInput.databaseName;
  if (!identityMatches) {
    throw new BrowserAcceptanceError(
      "dataset apply 报告与当前模拟数据批次或目标身份不一致",
    );
  }
  if (
    !Array.isArray(dataset.stages) ||
    dataset.stages.length !== MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.length ||
    dataset.stages.some(
      (stage, index) =>
        stage?.key !== MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS[index] ||
        stage?.stageKey !== stage.key ||
        stage?.status !== "completed" ||
        stage?.dataVersion !== printInput.dataVersion ||
        stage?.semanticDigest !== datasetSemanticDigest ||
        stage?.references?.runner?.revision !==
          MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT ||
        stage?.references?.runner?.logicFingerprintContract !==
          MANUAL_ACCEPTANCE_DATASET_STAGE_LOGIC_FINGERPRINT_CONTRACT ||
        !/^[0-9a-f]{64}$/u.test(
          String(stage?.references?.runner?.logicFingerprint || ""),
        ),
    )
  ) {
    throw new BrowserAcceptanceError(
      "dataset apply 报告没有完整完成全部 canonical stages",
    );
  }

  const components = {};
  const componentDigests = {};
  for (const stage of dataset.stages) {
    const expectedPath = path.resolve(
      REPO_ROOT,
      manualAcceptanceDatasetStageReportPath({
        outputRoot: datasetReportRoot,
        dataVersion: printInput.dataVersion,
        targetAlias,
        stageKey: stage.key,
      }),
    );
    if (path.resolve(stage.references.runner.reportPath) !== expectedPath) {
      throw new BrowserAcceptanceError(
        `dataset ${stage.key} stage 报告路径不是 canonical path`,
      );
    }
    await assertManualAcceptanceDatasetEvidenceRealPath(
      expectedPath,
      `dataset ${stage.key} stage 报告`,
    );
    const evidence = await readJSONEvidence(
      expectedPath,
      `dataset ${stage.key} stage 报告`,
    );
    const digest = digestManualAcceptanceDatasetComponentReport(
      evidence.report,
    );
    if (digest !== stage.references.runner.componentDigest) {
      throw new BrowserAcceptanceError(
        `dataset ${stage.key} stage component digest 不一致`,
      );
    }
    for (const [field, expected] of Object.entries({
      datasetKey: printInput.datasetKey,
      dataVersion: printInput.dataVersion,
      runId: printInput.sourceRunId,
      target: printInput.target,
      backendURL: printInput.backendURL,
      databaseName: printInput.databaseName,
    })) {
      if (String(evidence.report?.[field] ?? "") !== String(expected)) {
        throw new BrowserAcceptanceError(
          `dataset ${stage.key} stage ${field} 与当前批次不一致`,
        );
      }
    }
    components[stage.key] = {
      path: expectedPath,
      raw: evidence.raw,
      report: evidence.report,
    };
    componentDigests[stage.key] = digest;
  }

  for (const [stageKey, providedPath] of Object.entries({
    source: sourceReportPath,
    facts: factReportPath,
    readiness: readinessReportPath,
  })) {
    if (path.resolve(providedPath || "") !== components[stageKey].path) {
      throw new BrowserAcceptanceError(
        `--${stageKey === "facts" ? "fact" : stageKey}-report 必须使用 dataset runner 同批 stage 报告`,
        2,
      );
    }
  }

  const core = components.core.report;
  const baseline = components.baseline.report;
  const freshBaseline = dataset.freshEmptyBaseline;
  const baselineConfigMatches = [
    "configRevision",
    "configProductVersion",
    "configApplyPurpose",
    "configDatasetVersion",
    "configTarget",
  ].every(
    (field) =>
      String(baseline.customerConfig?.[field] ?? "") ===
      String(core?.[field] ?? ""),
  );
  const emptyBaselineProven =
    freshBaseline?.status === "completed" &&
    ["fresh_empty_baseline", "validated_resume_receipt"].includes(
      freshBaseline?.origin,
    ) &&
    ["verified", "reused"].includes(freshBaseline?.operation) &&
    path.resolve(freshBaseline?.reportPath || "") ===
      components.baseline.path &&
    freshBaseline?.componentDigest === componentDigests.baseline &&
    baseline?.contract === "manual-acceptance-empty-baseline-report-v1" &&
    baseline?.summary?.exactEmptyBusinessBaseline === true &&
    baseline?.summary?.allTrackedCountsZero === true &&
    baseline?.summary?.checkedBusinessObjectKinds ===
      MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.length &&
    Object.keys(baseline?.zeroCounts || {}).length ===
      MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.length &&
    MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.every(
      ({ key }) => baseline.zeroCounts?.[key] === 0,
    ) &&
    baseline?.databaseName === printInput.databaseName &&
    baseline?.runtimeIdentity?.databaseName === printInput.databaseName &&
    core?.configRevision === printInput.configRevision &&
    baselineConfigMatches;
  const runtimeBaselineMatches =
    printInput.target === CUSTOMER_TRIAL_133_TARGET
      ? baseline?.runtimeIdentity?.release ===
          printInput.runtimeAttestation?.release &&
        baseline?.runtimeIdentity?.migration ===
          printInput.runtimeAttestation?.migration &&
        baseline?.databaseRebuildProof?.contract ===
          MANUAL_ACCEPTANCE_DATABASE_REBUILD_PROOF_CONTRACT &&
        baseline.databaseRebuildProof.status === "passed" &&
        baseline.databaseRebuildProof.databaseName ===
          printInput.databaseName &&
        baseline.databaseRebuildProof.release ===
          printInput.runtimeAttestation?.release &&
        baseline.databaseRebuildProof.migration ===
          printInput.runtimeAttestation?.migration &&
        baseline.databaseRebuildProof.systemIdentifierBefore !==
          baseline.databaseRebuildProof.systemIdentifierAfter &&
        digestManualAcceptanceDatasetComponentReport(
          baseline.databaseRebuildProof,
        ) ===
          digestManualAcceptanceDatasetComponentReport(
            dataset.databaseRebuildProof,
          )
      : baseline?.runtimeIdentity?.release == null &&
        baseline?.runtimeIdentity?.migration == null &&
        baseline?.databaseRebuildProof == null &&
        dataset?.databaseRebuildProof == null;
  const persistentBaseline = scenarioDemoSharedLocal
    ? assertScenarioDemoBrowserDataset({
        dataset,
        components,
        componentDigests,
        printInput,
      })
    : null;
  if (!scenarioDemoSharedLocal) {
    assertCurrentBrowserDatasetPlan({
      dataset,
      source: components.source.report,
      printInput,
    });
  }
  if (
    !persistentBaseline &&
    (!emptyBaselineProven || !runtimeBaselineMatches)
  ) {
    throw new BrowserAcceptanceError(
      "dataset apply 报告没有绑定当前运行态的 fresh empty baseline",
    );
  }

  const daily = components.task.report?.dailyTaskBoard;
  if (!daily) {
    const taskCoverageDigest = requiredText(
      components.task.report?.coverage?.catalogScenarioDigest,
      "task report coverage.catalogScenarioDigest",
    );
    if (components.readiness.report?.reportInputs?.taskReport?.taskGroupCoverageDigest !== taskCoverageDigest) {
      throw new BrowserAcceptanceError("task 与 readiness 的 taskGroup coverage digest 不一致");
    }
  } else if (components.readiness.report?.reportInputs?.taskReport?.dailyTaskBoardContract !== MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT) {
    throw new BrowserAcceptanceError("task 与 readiness 没有绑定同一长期手测任务合同");
  }
  const taskGroupCoverage = assertManualAcceptanceTaskGroupCoverage(
    components.readiness.report, daily || components.task.report.coverage,
  );
  let expectedTaskSchedule;
  try {
    expectedTaskSchedule = buildManualAcceptanceTaskSchedule(
      dataset?.taskSchedule?.anchorUnix,
    );
  } catch (error) {
    throw new BrowserAcceptanceError(
      `dataset 任务时间锚点无效：${error?.message || error}`,
    );
  }
  if (
    JSON.stringify(dataset.taskSchedule) !==
      JSON.stringify(expectedTaskSchedule) ||
    JSON.stringify(components.task.report?.schedule) !==
      JSON.stringify(expectedTaskSchedule)
  ) {
    throw new BrowserAcceptanceError(
      "dataset 与 task component 没有绑定同一个任务时间锚点",
    );
  }
  const shipments = buildManualAcceptanceShipmentEvidence(components.facts.report);
  return {
    applyReportPath: path.relative(REPO_ROOT, expectedDatasetPath),
    applyReportSHA256: createHash("sha256")
      .update(datasetEvidence.raw)
      .digest("hex"),
    datasetSemanticDigest,
    targetAlias,
    sourceScaleProfile: dataset.sourceScaleProfile,
    baseline: persistentBaseline || {
      origin: freshBaseline.origin,
      operation: freshBaseline.operation,
      reportPath: path.relative(REPO_ROOT, components.baseline.path),
      componentDigest: componentDigests.baseline,
      exactEmptyBusinessBaseline: true,
    },
    componentDigests,
    taskSchedule: expectedTaskSchedule,
    shipments,
    currentBatchIdentifiers: currentBatchFactIdentifiers(
      components.facts.report,
    ),
    currentBatchDOMRecords: buildCurrentBatchDOMRecords({
      source: components.source.report,
      facts: components.facts.report,
      role: components.role.report,
      task: components.task.report,
    }),
    attachments: {
      reportPath: path.relative(REPO_ROOT, components.attachments.path),
      componentDigest: componentDigests.attachments,
      summary: components.attachments.report.summary,
    },
    taskGroupCoverage,
  };
}

export function assertManualAcceptanceBrowserReportPathBinding(
  reportPath,
  printInput,
) {
  if (
    ![CUSTOMER_TRIAL_133_TARGET, SCENARIO_DEMO_TARGET].includes(
      printInput.target,
    )
  )
    return reportPath;
  const expected = path.resolve(
    DATASET_REPORT_ROOT,
    printInput.dataVersion,
    printInput.target,
    "browser/report.json",
  );
  if (reportPath !== expected) {
    throw new BrowserAcceptanceError(
      `${printInput.target} browser report must use ${path.relative(REPO_ROOT, expected)}`,
      2,
    );
  }
  return reportPath;
}

export async function verifyManualAcceptanceBrowserDatasetBinding({
  backendURL,
  printInput,
  datasetReportPath,
  sourceReportPath,
  factReportPath,
  readinessReportPath,
  targetAttestation,
  fetchImpl,
  scenarioDemoSharedLocal = false,
  runtime = {},
}) {
  if (printInput.backendURL !== backendURL) {
    throw new BrowserAcceptanceError("浏览器后端与当前模拟数据批次不一致");
  }
  if (!datasetReportPath) {
    throw new BrowserAcceptanceError(
      "浏览器验收必须提供同批 --dataset-report",
      2,
    );
  }
  if (!readinessReportPath) {
    throw new BrowserAcceptanceError(
      "浏览器验收必须提供同批 --readiness-report",
      2,
    );
  }
  const dataset = await verifyManualAcceptanceDatasetApplyReportBinding({
    datasetReportPath,
    sourceReportPath,
    factReportPath,
    readinessReportPath,
    printInput,
    scenarioDemoSharedLocal,
  });
  const readiness = await loadBoundReadinessInput({
    readinessReportPath,
    printInput,
  });
  if (printInput.target !== CUSTOMER_TRIAL_133_TARGET && targetAttestation) {
    throw new BrowserAcceptanceError(
      "本地浏览器验收不得提供 customer-trial-133 attestation",
      2,
    );
  }
  const policy = resolveManualAcceptanceTarget({
    target: printInput.target,
    backendURL,
    datasetKey: printInput.datasetKey,
    dataVersion: printInput.dataVersion,
    runId: printInput.sourceRunId,
    databaseName: printInput.databaseName,
  });
  const parsedAttestation =
    parseManualAcceptanceTargetAttestation(targetAttestation);
  const runtimeIdentity = scenarioDemoSharedLocal
    ? await verifyScenarioDemoBrowserRuntimeIdentity(printInput, {
        ...runtime,
        fetchImpl,
      })
    : await assertManualAcceptanceRuntimeIdentityPrecondition({
        policy,
        attestation: parsedAttestation,
        fetchImpl,
      });
  if (runtimeIdentity.databaseName !== printInput.databaseName) {
    throw new BrowserAcceptanceError(
      "当前运行时数据库与同批模拟数据报告不一致",
    );
  }
  if (
    printInput.target === CUSTOMER_TRIAL_133_TARGET &&
    (runtimeIdentity.release !== printInput.runtimeAttestation?.release ||
      runtimeIdentity.migration !== printInput.runtimeAttestation?.migration)
  ) {
    throw new BrowserAcceptanceError(
      "当前运行时 release/migration 与同批模拟数据报告不一致",
    );
  }
  return {
    datasetKey: printInput.datasetKey,
    dataVersion: printInput.dataVersion,
    runId: printInput.sourceRunId,
    target: printInput.target,
    semanticDigest: printInput.semanticDigest,
    configRevision: printInput.configRevision,
    dataset,
    readiness,
    printRecords: printInput.printRecords,
    runtimeIdentity: {
      databaseName: runtimeIdentity.databaseName,
      release: runtimeIdentity.release ?? null,
      migration: runtimeIdentity.migration ?? null,
      proof: runtimeIdentity.proof,
      ...(scenarioDemoSharedLocal
        ? { sharedScenarioDemo: runtimeIdentity }
        : {}),
    },
  };
}

async function readPDFPreviewEvidence(workspace, preview) {
  if (!preview) throw new BrowserAcceptanceError("PDF 预览窗口未打开");
  const deadline = Date.now() + PAGE_TIMEOUT_MS;
  let blobURL = "";
  while (Date.now() < deadline) {
    const popupURL = preview.url();
    if (popupURL.startsWith("blob:")) {
      blobURL = popupURL;
      break;
    }
    blobURL = await preview
      .locator("iframe.pdf-preview-frame")
      .first()
      .getAttribute("src")
      .then((value) => String(value || ""))
      .catch(() => "");
    if (blobURL.startsWith("blob:")) break;
    await preview.waitForTimeout(100);
  }
  if (!blobURL) throw new BrowserAcceptanceError("PDF 预览未生成 blob 文件");
  return workspace.evaluate(async (url) => {
    const response = await fetch(url);
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    return {
      byteLength: bytes.byteLength,
      magic: String.fromCharCode(...bytes.slice(0, 4)),
    };
  }, blobURL);
}

export async function assertPDFRenderResponse(response, templateKey) {
  const headers = response.headers();
  const status = response.status();
  const contentType = String(headers["content-type"] || "").toLowerCase();
  if (!response.ok()) {
    let reason = "";
    try {
      const payload = await response.json();
      reason = sanitizeDiagnostic(payload?.message || payload?.error?.message);
    } catch {
      // HTTP status remains the authoritative failure evidence when the body
      // is absent or not JSON.
    }
    throw new BrowserAcceptanceError(
      `${templateKey} PDF HTTP ${status}${reason ? `：${reason}` : ""}`,
    );
  }
  const requestID = requiredText(headers["x-request-id"], "PDF request_id");
  if (!/application\/pdf/u.test(contentType)) {
    throw new BrowserAcceptanceError(
      `${templateKey} PDF Content-Type 非 application/pdf`,
    );
  }
  return { status, contentType, requestID };
}

async function readPrintSourceMinimumEvidence(
  page,
  {
    search,
    searchPlaceholder,
    sourcePrefix,
    minimumSourceRecords,
    templateKey,
  },
) {
  await search.fill(sourcePrefix);
  await page.waitForFunction(
    ({ placeholder, prefix }) => {
      const input = [...document.querySelectorAll("input")].find(
        (candidate) => candidate.getAttribute("placeholder") === placeholder,
      );
      const visibleRows = [
        ...document.querySelectorAll(".ant-table-tbody > tr.ant-table-row"),
      ].filter((row) => {
        const style = window.getComputedStyle(row);
        const rect = row.getBoundingClientRect();
        return (
          rect.width > 0 && rect.height > 0 && style.visibility !== "hidden"
        );
      });
      return (
        input?.value === prefix &&
        visibleRows.length > 0 &&
        visibleRows.every((row) => row.innerText.includes(prefix))
      );
    },
    { placeholder: searchPlaceholder, prefix: sourcePrefix },
    { timeout: PAGE_TIMEOUT_MS },
  );
  const metrics = await page.evaluate((prefix) => {
    const visibleRows = [
      ...document.querySelectorAll(".ant-table-tbody > tr.ant-table-row"),
    ].filter((row) => {
      const style = window.getComputedStyle(row);
      const rect = row.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
    });
    return {
      visibleRows: visibleRows.length,
      matchingCurrentBatchRows: visibleRows.filter((row) =>
        row.innerText.includes(prefix),
      ).length,
      paginationTexts: [
        ...document.querySelectorAll(
          ".ant-pagination-total-text,.ant-pagination",
        ),
      ].map((node) => node.textContent || ""),
      filteredTotal: (() => {
        const label =
          document
            .querySelector(
              '.erp-business-page-header-card__stat[aria-label^="符合条件 "],.erp-business-page-header-card__stat[aria-label^="物料清单总数 "]',
            )
            ?.getAttribute("aria-label") || "";
        const match = label.match(
          /^(?:符合条件|物料清单总数) (\d+)，只读摘要$/u,
        );
        return match ? Number(match[1]) : null;
      })(),
    };
  }, sourcePrefix);
  const evidence = evaluatePrintSourceMinimumEvidence({
    sourcePrefix,
    ...metrics,
    minimumRecords: minimumSourceRecords,
  });
  if (!evidence.minimumSatisfied) {
    throw new BrowserAcceptanceError(
      `${templateKey} 当前批次来源记录不足：expected>=${minimumSourceRecords} actual=${evidence.observedTotal}`,
    );
  }
  return evidence;
}

async function verifyBusinessPrintTemplate(browser, options) {
  const {
    baseURL,
    storageState,
    sourcePrefix,
    sourceRoute,
    actionLabel,
    templateKey,
    searchPlaceholder,
    recordQuery,
    expectedLineCount,
    minimumSourceRecords,
  } = options;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState,
  });
  const pdfResponses = [];
  context.on("response", (response) => {
    if (response.url().includes("/templates/render-pdf")) {
      pdfResponses.push(response);
    }
  });
  const page = await context.newPage();
  let workspace;
  let preview;
  try {
    const sourceURL = new URL(sourceRoute, `${baseURL}/`);
    sourceURL.searchParams.set("scope", "all");
    await page.goto(sourceURL.toString(), {
      waitUntil: "domcontentloaded",
      timeout: PAGE_TIMEOUT_MS,
    });
    await waitForReadablePage(page);
    assert.equal(
      new URL(page.url()).pathname,
      sourceRoute,
      `${templateKey} 应停留在绑定的业务来源页`,
    );
    await page
      .getByText(COMPANY_NAME, { exact: true })
      .first()
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
    const search = page.getByPlaceholder(searchPlaceholder, { exact: true });
    const sourceDataEvidence = await readPrintSourceMinimumEvidence(page, {
      search,
      searchPlaceholder,
      sourcePrefix,
      minimumSourceRecords,
      templateKey,
    });
    const row = page.getByRole("row").filter({ hasText: recordQuery }).first();
    const recordCell = row.getByText(recordQuery, { exact: true }).first();
    const selectionControl = row
      .locator(
        ".ant-table-selection-column .ant-radio-wrapper, .ant-table-selection-column .ant-checkbox-wrapper",
      )
      .first();
    const selectionInput = row
      .locator(
        ".ant-table-selection-column input[type=radio], .ant-table-selection-column input[type=checkbox]",
      )
      .first();
    const action = page
      .locator("button:visible")
      .filter({ has: page.getByText(actionLabel, { exact: true }) })
      .first();
    let selectionStable = false;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await search.fill(recordQuery);
      const filteredRowsReady = await page
        .waitForFunction(
          (query) => {
            const rows = [
              ...document.querySelectorAll(
                ".ant-table-tbody > tr.ant-table-row",
              ),
            ].filter((candidate) => {
              const style = window.getComputedStyle(candidate);
              const rect = candidate.getBoundingClientRect();
              return (
                rect.width > 0 &&
                rect.height > 0 &&
                style.visibility !== "hidden"
              );
            });
            return (
              rows.length > 0 &&
              rows.every((candidate) => candidate.innerText.includes(query))
            );
          },
          recordQuery,
          { timeout: 5_000 },
        )
        .then(() => true)
        .catch(() => false);
      if (!filteredRowsReady) {
        await page.waitForTimeout(500);
        continue;
      }
      await row.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
      await recordCell.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
      await selectionControl.waitFor({
        state: "visible",
        timeout: PAGE_TIMEOUT_MS,
      });
      await selectionInput.waitFor({
        state: "attached",
        timeout: PAGE_TIMEOUT_MS,
      });
      if (!(await selectionInput.isChecked())) {
        await selectionControl.click();
      }
      if (!(await action.isVisible())) {
        await page.getByRole("button", { name: /^更多操作，共/u }).click();
      }
      await action.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
      const actionReady = await page
        .waitForFunction(
          ({ label, query }) => {
            const selected = [
              ...document.querySelectorAll(".ant-table-row-selected"),
            ].some((selectedRow) => selectedRow.innerText.includes(query));
            const enabledAction = [...document.querySelectorAll("button")].some(
              (button) =>
                button.innerText.replace(/\s+/gu, " ").trim() === label &&
                button.getBoundingClientRect().width > 0 &&
                window.getComputedStyle(button).visibility !== "hidden" &&
                !button.disabled,
            );
            return selected && enabledAction;
          },
          { label: actionLabel, query: recordQuery },
          { timeout: 3_000 },
        )
        .then(() => true)
        .catch(() => false);
      if (!actionReady) {
        continue;
      }
      await page.waitForTimeout(750);
      selectionStable = await Promise.all([
        search.inputValue().then((value) => value === recordQuery),
        selectionInput.isChecked(),
        row.evaluate((selectedRow) =>
          selectedRow.classList.contains("ant-table-row-selected"),
        ),
        action.isDisabled().then((disabled) => !disabled),
      ])
        .then((checks) => checks.every(Boolean))
        .catch(() => false);
      if (selectionStable) {
        break;
      }
      await page.waitForTimeout(250);
    }
    assert.equal(
      selectionStable,
      true,
      `${recordQuery} 的搜索、选中与打印动作应保持稳定`,
    );
    assert.equal(
      await action.isDisabled(),
      false,
      `${actionLabel} 应在选择业务记录后可用`,
    );
    [workspace] = await Promise.all([
      page.waitForEvent("popup", { timeout: PAGE_TIMEOUT_MS }),
      action.click(),
    ]);
    await workspace.waitForLoadState("domcontentloaded");
    const workspaceSourceLabel =
      templateKey === "processing-contract" ? "来自业务页面" : "业务记录带值";
    await workspace
      .getByText(workspaceSourceLabel, { exact: true })
      .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
    assert.equal(expectedLineCount, 25, `${templateKey} 必须绑定 25 行源记录`);
    const counterPattern = {
      "material-purchase-contract": /采购明细行:\s*25\//u,
      "processing-contract": /加工明细行:\s*25\//u,
      "engineering-material-detail": /物料行:\s*25\//u,
      "engineering-color-card": /色卡块:\s*25\//u,
      "engineering-work-instruction": /正文行:\s*25\b/u,
    }[templateKey];
    if (counterPattern) {
      await page.waitForTimeout(100);
      const workspaceText = await workspace.locator("body").innerText();
      assert.match(
        workspaceText,
        counterPattern,
        `${templateKey} 工作台未读回 25 行明细`,
      );
    }
    assert.equal(
      new URL(workspace.url()).searchParams.get("source"),
      "business",
    );
    await workspace.waitForFunction(
      () => !document.fonts || document.fonts.status === "loaded",
      null,
      { timeout: 60_000 },
    );
    const responsePromise = pdfResponses.length
      ? Promise.resolve(pdfResponses.at(-1))
      : workspace.waitForResponse(
          (response) => response.url().includes("/templates/render-pdf"),
          { timeout: PAGE_TIMEOUT_MS },
        );
    const popupPromise = workspace
      .waitForEvent("popup", { timeout: PAGE_TIMEOUT_MS })
      .catch(() => null);
    await workspace
      .getByRole("button", { name: "在线预览 PDF", exact: true })
      .click();
    const response = await responsePromise;
    preview = await popupPromise;
    const responseEvidence = await assertPDFRenderResponse(
      response,
      templateKey,
    );
    const pdf = await readPDFPreviewEvidence(workspace, preview);
    assert.ok(pdf.byteLength > 100, `${templateKey} PDF 内容为空`);
    assert.equal(pdf.magic, "%PDF");
    return {
      templateKey,
      sourceRoute,
      actionLabel,
      sourcePrefix,
      recordQuery,
      expectedLineCount,
      sourceDataEvidence,
      workspaceSource: "business",
      workspacePath: new URL(workspace.url()).pathname,
      status: responseEvidence.status,
      contentType: responseEvidence.contentType,
      byteLength: pdf.byteLength,
      requestID: responseEvidence.requestID,
      passed: true,
    };
  } catch (error) {
    const diagnostics = await page
      .evaluate(
        ({ label, query, searchPlaceholder: placeholder }) => {
          const normalize = (value) =>
            String(value || "")
              .replace(/\s+/gu, " ")
              .trim();
          const matchingButtons = [...document.querySelectorAll("button")]
            .filter((button) => normalize(button.innerText) === label)
            .map((button) => {
              const style = window.getComputedStyle(button);
              const rect = button.getBoundingClientRect();
              return {
                disabled: button.disabled,
                display: style.display,
                visibility: style.visibility,
                opacity: style.opacity,
                width: Math.round(rect.width),
                height: Math.round(rect.height),
                inSelectionBar: Boolean(
                  button.closest(".erp-business-selection-action-bar"),
                ),
              };
            });
          return {
            matchingButtons,
            searchValue:
              document.querySelector(
                `input[placeholder="${CSS.escape(placeholder)}"]`,
              )?.value || "",
            visibleRows: [
              ...document.querySelectorAll(
                ".ant-table-tbody > tr.ant-table-row",
              ),
            ].filter((row) => {
              const style = window.getComputedStyle(row);
              const rect = row.getBoundingClientRect();
              return (
                rect.width > 0 &&
                rect.height > 0 &&
                style.visibility !== "hidden"
              );
            }).length,
            matchingRows: [
              ...document.querySelectorAll(
                ".ant-table-tbody > tr.ant-table-row",
              ),
            ].filter((row) => row.innerText.includes(query)).length,
            selectedRows: document.querySelectorAll(".ant-table-row-selected")
              .length,
            selectionBarActive: Boolean(
              document.querySelector(
                ".erp-business-selection-action-bar--active",
              ),
            ),
          };
        },
        {
          label: actionLabel,
          query: recordQuery,
          searchPlaceholder,
        },
      )
      .catch(() => null);
    const screenshotPath = path.resolve(
      REPORT_ROOT,
      `print-source-${templateKey}-failed.png`,
    );
    await page
      .screenshot({ path: screenshotPath, fullPage: true })
      .catch(() => {});
    if (diagnostics && error instanceof Error) {
      error.message = `${error.message}\nselection diagnostics: ${JSON.stringify(
        diagnostics,
      )}`;
    }
    throw error;
  } finally {
    if (preview && !preview.isClosed()) await preview.close().catch(() => {});
    if (workspace && !workspace.isClosed())
      await workspace.close().catch(() => {});
    await context.close();
  }
}

async function verifyBusinessPrintEvidence(
  browser,
  { baseURL, password, printInput, formalAccounts },
) {
  const workspaceMinimumByTemplate = new Map(
    buildManualAcceptanceCatalog().technicalManifest.printWorkspacePages.map(
      (target) => [target.key, target.minimumRecords],
    ),
  );
  const cases = [
    [
      "purchase",
      "/erp/purchase/accessories",
      "打印合同",
      "material-purchase-contract",
      BUSINESS_SEARCH_SCOPES.purchase.placeholder,
      printInput.printRecords.purchaseOrder.recordQuery,
      printInput.printRecords.purchaseOrder.lineCount,
    ],
    [
      "production",
      "/erp/purchase/processing-contracts",
      "加工合同打印",
      "processing-contract",
      BUSINESS_SEARCH_SCOPES.outsourcing.placeholder,
      printInput.printRecords.outsourcingOrder.recordQuery,
      printInput.printRecords.outsourcingOrder.lineCount,
    ],
    [
      "engineering",
      "/erp/purchase/material-bom",
      "打印物料明细",
      "engineering-material-detail",
      BUSINESS_SEARCH_SCOPES.bom.placeholder,
      printInput.printRecords.bomVersion.recordQuery,
      printInput.printRecords.bomVersion.lineCount,
    ],
    [
      "engineering",
      "/erp/purchase/material-bom",
      "打印色卡",
      "engineering-color-card",
      BUSINESS_SEARCH_SCOPES.bom.placeholder,
      printInput.printRecords.bomVersion.recordQuery,
      printInput.printRecords.bomVersion.lineCount,
    ],
    [
      "engineering",
      "/erp/purchase/material-bom",
      "打印作业指导书",
      "engineering-work-instruction",
      BUSINESS_SEARCH_SCOPES.bom.placeholder,
      printInput.printRecords.bomVersion.recordQuery,
      printInput.printRecords.bomVersion.lineCount,
    ],
  ];
  const templates = [];
  for (const [
    roleKey,
    sourceRoute,
    actionLabel,
    templateKey,
    searchPlaceholder,
    recordQuery,
    expectedLineCount,
  ] of cases) {
    const minimumSourceRecords = workspaceMinimumByTemplate.get(templateKey);
    try {
      assert.ok(
        Number.isSafeInteger(minimumSourceRecords) && minimumSourceRecords > 0,
        `${templateKey} 缺少打印工作台最少来源记录合同`,
      );
      const account = formalAccounts.find(
        (candidate) => candidate.roleKey === roleKey,
      );
      assert.ok(account, `${roleKey} 必须有正式岗位验收账号`);
      const login = await loginFormalAccount(browser, {
        baseURL,
        account,
        password,
      });
      await wait(AUTH_PACE_MS);
      templates.push(
        await verifyBusinessPrintTemplate(browser, {
          baseURL,
          storageState: login.storageState,
          sourcePrefix: sourceDocumentSearchPrefix(
            printInput.sourcePrefix,
            recordQuery,
          ),
          sourceRoute,
          actionLabel,
          templateKey,
          searchPlaceholder,
          recordQuery,
          expectedLineCount,
          minimumSourceRecords,
        }),
      );
    } catch (error) {
      templates.push({
        templateKey,
        sourceRoute,
        actionLabel,
        sourcePrefix: printInput.sourcePrefix,
        recordQuery,
        expectedLineCount,
        minimumSourceRecords,
        passed: false,
        error: sanitizeDiagnostic(error?.message || error),
      });
    }
  }
  return {
    ...printInput,
    templates,
    passed: templates.length === 5 && templates.every((item) => item.passed),
  };
}

export function partitionTargetRuntimeEvents(target, events) {
  void target;
  return {
    blocking: events.filter(
      (event) => !isOptionalInjectedTelemetryEvent(event),
    ),
    expected: events.filter(isOptionalInjectedTelemetryEvent),
  };
}

export function isRetryableTargetRateLimitFailure(result) {
  const events = Array.isArray(result?.runtimeErrors)
    ? result.runtimeErrors
    : [];
  if (result?.passed !== false || events.length === 0) return false;
  return events.every((event) => {
    const message = String(event?.message || "");
    if (event?.type === "response") return /^429\s/u.test(message);
    if (event?.type === "console") {
      return /\bstatus of 429\b.*\bToo Many Requests\b/iu.test(message);
    }
    return false;
  });
}

export async function runTargetWithRateLimitRetry(
  runAttempt,
  {
    waitImpl = wait,
    maxAttempts = TARGET_RATE_LIMIT_MAX_ATTEMPTS,
    retryDelayMs = TARGET_RATE_LIMIT_RETRY_DELAY_MS,
  } = {},
) {
  const retryEvidence = [];
  let result;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    result = await runAttempt(attempt);
    if (!isRetryableTargetRateLimitFailure(result)) break;
    retryEvidence.push({
      attempt,
      runtimeErrors: result.runtimeErrors,
      failureScreenshot: result.failureScreenshot || "",
    });
    if (attempt === maxAttempts) break;
    await waitImpl(retryDelayMs * attempt);
  }
  if (retryEvidence.length === 0) return result;
  return {
    ...result,
    rateLimitRetryEvidence: retryEvidence,
  };
}

export function summarizeManualAcceptance({
  targets,
  formalAccounts,
  exceptionAccounts,
  printEvidence,
}) {
  const failedTargets = targets.filter((item) => !item.passed);
  const failedAccounts = formalAccounts.filter((item) => !item.passed);
  const failedExceptions = exceptionAccounts.filter((item) => !item.passed);
  const listTargets = targets.filter((item) => item.isList);
  const dataEvidenceTargets = targets.filter(
    (item) => item.requiresDataEvidence ?? item.isList,
  );
  const failedDataMinimums = dataEvidenceTargets.filter(
    (item) => item.dataEvidence?.minimumSatisfied !== true,
  );
  const pageRuntimePassed =
    failedTargets.length + failedAccounts.length + failedExceptions.length ===
    0;
  const printEvidencePassed = printEvidence?.passed === true;
  const acceptancePassed =
    pageRuntimePassed && failedDataMinimums.length === 0 && printEvidencePassed;
  return {
    pageRuntimePassed,
    acceptancePassed,
    passed: acceptancePassed,
    failedTargets,
    failedAccounts,
    failedExceptions,
    listTargets,
    dataEvidenceTargets,
    failedDataMinimums,
    printEvidencePassed,
  };
}

async function verifyTarget(
  browser,
  {
    baseURL,
    target,
    desktopStorageStates,
    mobileStorageStates,
    preflight,
    reportPath,
    datasetBinding,
  },
) {
  const storageState = target.username
    ? target.group === "mobile"
      ? mobileStorageStates.get(target.username)
      : desktopStorageStates.get(target.username)
    : undefined;
  const context = await browser.newContext({
    viewport:
      target.group === "mobile"
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
    ...(storageState ? { storageState } : {}),
  });
  const page = await context.newPage();
  const events = attachRuntimeCollectors(page);
  try {
    await page.goto(new URL(target.route, `${baseURL}/`).toString(), {
      waitUntil: "domcontentloaded",
      timeout: PAGE_TIMEOUT_MS,
    });
    await waitForReadablePage(page);
    const actualURL = new URL(page.url());
    const expectedURL = new URL(target.route, `${baseURL}/`);
    if (actualURL.pathname !== expectedURL.pathname) {
      throw new BrowserAcceptanceError(
        `${target.title} 路由偏离：expected=${expectedURL.pathname} actual=${actualURL.pathname}`,
      );
    }
    if (target.key !== "admin-login" && actualURL.pathname === "/admin-login") {
      throw new BrowserAcceptanceError(`${target.title} 被退回登录页`);
    }
    const dataEvidence = target.requiresDataEvidence
      ? target.isList
        ? await readListEvidence(page, target, datasetBinding)
        : target.group === "print-preview"
          ? await readPrintPreviewEvidence(page, target)
          : await readDashboardEvidence(page, target, datasetBinding)
      : {
          status: "not_applicable",
          evidenceSource: "covered by account or print-specific evidence",
          minimumRecords: target.minimumRecords,
          minimumSatisfied: null,
        };
    // 数据页先等待当前批次的真实可见 DOM 证明，再读取通用页面摘要。
    // 页面 shell 会早于业务请求完成；若先按 shell 文本判定，会把仍在加载的
    // 正常页面误报为“缺少内容”，也无法证明列表中的当前批次数据已经可见。
    if (target.key === "entry") await requireDesktopEntry(page);
    const visible = await readVisibleTextSummary(page);
    if (target.key !== "entry" && !visible.heading && visible.textLength < 40) {
      throw new BrowserAcceptanceError(`${target.title} 缺少可识别的页面内容`);
    }
    if (target.key === "admin-login" && !visible.companyVisible) {
      throw new BrowserAcceptanceError(
        `${target.title} 未显示当前入口所需的客户品牌`,
      );
    }
    await page.waitForTimeout(150);
    const runtimeEvents = partitionTargetRuntimeEvents(target, events);
    if (runtimeEvents.blocking.length > 0) {
      throw new BrowserAcceptanceError(
        `${target.title} 出现浏览器运行时或请求错误：${events
          .filter((item) => runtimeEvents.blocking.includes(item))
          .map((item) => `${item.type}:${item.message}`)
          .join("；")}`,
      );
    }
    return {
      ...target,
      passed: true,
      actualPath: actualURL.pathname,
      customerBrandVerified: preflight.verified,
      customerBrandVisibleOnPage:
        visible.companyVisible || visible.systemNameVisible,
      visibleContent: visible,
      dataEvidence,
      runtimeErrors: [],
      expectedRuntimeWarnings: runtimeEvents.expected,
    };
  } catch (error) {
    const screenshotName = `${target.group}-${target.key}-failed.png`.replace(
      /[^a-z0-9._-]/giu,
      "-",
    );
    const screenshotPath = path.resolve(
      path.dirname(reportPath),
      screenshotName,
    );
    await page
      .screenshot({ path: screenshotPath, fullPage: true })
      .catch(() => {});
    return {
      ...target,
      passed: false,
      actualPath: new URL(page.url()).pathname,
      customerBrandVerified: preflight.verified,
      error: sanitizeDiagnostic(error?.message || error),
      runtimeErrors: events,
      failureScreenshot: path.relative(REPO_ROOT, screenshotPath),
      dataEvidence: { status: "not_proven", minimumSatisfied: false },
    };
  } finally {
    await context.close();
  }
}

async function attemptRejectedLogin(
  browser,
  { baseURL, username, password, expectedText },
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const events = attachRuntimeCollectors(page);
  try {
    await page.goto(new URL("/admin-login", `${baseURL}/`).toString(), {
      waitUntil: "domcontentloaded",
    });
    await fillLoginForm(page, { username, password, entryTarget: "desktop" });
    await page.locator('button[type="submit"]').first().click();
    const alert = page.locator(".ant-alert-error").first();
    await Promise.race([
      alert.waitFor({ state: "visible", timeout: 10_000 }).catch(() => {}),
      page
        .waitForURL((url) => url.pathname !== "/admin-login", {
          timeout: 10_000,
        })
        .catch(() => {}),
      page.waitForTimeout(10_000),
    ]);
    const actualMessage = (await alert.isVisible().catch(() => false))
      ? (await alert.innerText()).replace(/\s+/gu, " ").trim()
      : "未显示拒绝提示";
    const stayedOnLogin = new URL(page.url()).pathname === "/admin-login";
    return {
      username,
      passed:
        stayedOnLogin &&
        actualMessage.includes(expectedText) &&
        events.length === 0,
      expectedResult: expectedText,
      actualMessage,
      actualPath: new URL(page.url()).pathname,
      runtimeErrors: events,
    };
  } finally {
    await context.close();
  }
}

async function loginForScenario(
  browser,
  {
    baseURL,
    username,
    password,
    entryTarget = "desktop",
    fromPath = "/admin-login",
  },
) {
  const account = { username, roleKey: "scenario" };
  return loginFormalAccount(browser, {
    baseURL,
    account,
    password,
    entryTarget,
    fromPath,
  });
}

async function verifyScenarioRoute(
  browser,
  { baseURL, storageState, route, text, absentTexts = [] },
) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState,
  });
  const page = await context.newPage();
  const events = attachRuntimeCollectors(page);
  try {
    await page.goto(new URL(route, `${baseURL}/`).toString(), {
      waitUntil: "domcontentloaded",
    });
    await waitForReadablePage(page);
    assert.equal(
      new URL(page.url()).pathname,
      new URL(route, `${baseURL}/`).pathname,
    );
    await page.getByText(text, { exact: false }).first().waitFor({
      state: "visible",
      timeout: PAGE_TIMEOUT_MS,
    });
    for (const absentText of absentTexts) {
      assert.equal(
        await page.getByText(absentText, { exact: true }).count(),
        0,
        `${route} 不应显示 ${absentText}`,
      );
    }
    assert.deepEqual(events, []);
    return { route, visibleText: text, absentTexts, passed: true };
  } finally {
    await context.close();
  }
}

async function verifyExceptionAccounts(
  browser,
  { baseURL, password, exceptionAccounts },
) {
  const byKey = new Map(exceptionAccounts.map((item) => [item.key, item]));
  const disabledAccount = byKey.get("disabled-account");
  const multiPositionAccount = byKey.get("multi-position-account");
  const noEntryAccount = byKey.get("no-business-entry-account");
  await wait(AUTH_PACE_MS);
  const disabled = await attemptRejectedLogin(browser, {
    baseURL,
    username: disabledAccount.username,
    password,
    expectedText: "账号已停用",
  });

  await wait(AUTH_PACE_MS);
  let multiPosition;
  try {
    const multiLogin = await loginForScenario(browser, {
      baseURL,
      username: multiPositionAccount.username,
      password,
      entryTarget: "mobile",
      fromPath: "/m/sales/tasks",
    });
    const verifiedEntries = [];
    for (const [route, text] of [
      ["/entry", "电脑版"],
      ["/entry", "手机版"],
      ["/m/sales/tasks", "业务"],
      ["/m/purchase/tasks", "采购"],
    ]) {
      verifiedEntries.push(
        await verifyScenarioRoute(browser, {
          baseURL,
          storageState: multiLogin.storageState,
          route,
          text,
        }),
      );
    }
    multiPosition = {
      key: "multi-position-account",
      username: multiPositionAccount.username,
      passed: verifiedEntries.every((item) => item.passed),
      verifiedEntries,
      storesPasswordValue: false,
      storesAccessToken: false,
    };
  } catch (error) {
    multiPosition = {
      key: "multi-position-account",
      username: multiPositionAccount.username,
      passed: false,
      error: sanitizeDiagnostic(error?.message || error),
      verifiedEntries: [],
      storesPasswordValue: false,
      storesAccessToken: false,
    };
  }

  await wait(AUTH_PACE_MS);
  let noEntry;
  try {
    const login = await loginForScenario(browser, {
      baseURL,
      username: noEntryAccount.username,
      password,
      entryTarget: "desktop",
      fromPath: "/entry",
    });
    const verifiedEntry = await verifyScenarioRoute(browser, {
      baseURL,
      storageState: login.storageState,
      route: "/entry",
      text: "当前账号暂无可用入口",
      absentTexts: ["电脑版", "手机版"],
    });
    noEntry = {
      key: "no-business-entry-account",
      username: noEntryAccount.username,
      passed: verifiedEntry.passed,
      verifiedEntry,
      expectedResult: "登录后只显示无可用入口提示",
    };
  } catch (error) {
    noEntry = {
      key: "no-business-entry-account",
      username: noEntryAccount.username,
      passed: false,
      expectedResult: "登录后只显示无可用入口提示",
      error: sanitizeDiagnostic(error?.message || error),
    };
  }

  return [{ key: "disabled-account", ...disabled }, multiPosition, noEntry];
}

async function loadChromium() {
  const requireFromWeb = createRequire(
    path.resolve(REPO_ROOT, "web/package.json"),
  );
  return requireFromWeb("playwright").chromium;
}

async function runTaskInformationAcceptance(browser, { plan, password, preflight, reportPath, datasetBinding }) {
  const desktopStorageStates = new Map();
  const mobileStorageStates = new Map();
  let taskInformation = null;
  let shipment = null;
  let failure = "";
  try {
    taskInformation = await runManualAcceptanceTaskInformationBrowser(browser, {
      baseURL: plan.baseURL, password, taskInformation: datasetBinding.readiness.taskInformation,
      desktopStorageStates, mobileStorageStates,
    });
    const target = plan.targets.find((entry) => entry.key === "shipments");
    if (!target || !desktopStorageStates.has(target.username))
      throw new BrowserAcceptanceError("出货页缺少已经登录的正式岗位");
    shipment = await runTargetWithRateLimitRetry(() => verifyTarget(browser, {
      baseURL: plan.baseURL, target, desktopStorageStates, mobileStorageStates,
      preflight, reportPath, datasetBinding,
    }));
    if (!shipment.passed || shipment.dataEvidence?.minimumSatisfied !== true)
      throw new BrowserAcceptanceError(shipment.error || "出货页数据未通过本批精确核对");
  } catch (error) {
    failure = sanitizeDiagnostic(error?.message || error);
  } finally {
    desktopStorageStates.clear();
    mobileStorageStates.clear();
    await browser.close();
  }
  const checks = taskInformation?.checks || [];
  const report = {
    scope: "manual-acceptance-task-information-browser-report",
    generatedAt: new Date().toISOString(),
    customerKey: CUSTOMER_KEY,
    target: plan.target,
    baseURL: plan.baseURL,
    backendURL: plan.backendURL,
    ...MANUAL_ACCEPTANCE_BROWSER_BOUNDARY,
    callsAuthLogin: true,
    callsReadOnlyPageQueries: true,
    datasetBinding,
    preflight,
    taskInformation,
    shipment,
    failure,
    summary: {
      passed: !failure,
      accounts: new Set(checks.map(({ username }) => username)).size,
      taskInformationChecks: checks.length,
      shipments: shipment?.dataEvidence?.specializedEvidence?.matchedCount || 0,
    },
  };
  await writeReport(reportPath, report);
  if (failure) throw new BrowserAcceptanceError(`任务信息与出货浏览器验收失败：${failure}；报告 ${path.relative(REPO_ROOT, reportPath)}`);
  return report;
}

export async function runManualAcceptanceBrowser(
  {
    baseURL,
    backendURL,
    password = "",
    reportPath = DEFAULT_REPORT_PATH,
    sourceReportPath = DEFAULT_SOURCE_REPORT_PATH,
    factReportPath = DEFAULT_FACT_REPORT_PATH,
    readinessReportPath = "",
    datasetReportPath = "",
    targetAttestation = "",
    headed = false,
    scenarioDemoSharedLocal = false,
    taskInformationOnly = false,
  } = {},
  runtime = {},
) {
  const normalizedBaseURL = normalizeManualAcceptanceBrowserURL(
    baseURL,
    "--base-url",
  );
  const normalizedBackendURL = normalizeManualAcceptanceBrowserURL(
    backendURL,
    "--backend-url",
  );
  if (scenarioDemoSharedLocal) {
    assertScenarioDemoBrowserMode({
      scenarioDemoSharedLocal,
      target: SCENARIO_DEMO_TARGET,
      backendURL: normalizedBackendURL,
      baseURL: normalizedBaseURL,
    });
  }
  const normalizedReportPath = resolveManualAcceptanceBrowserReportPath(
    path.relative(REPO_ROOT, reportPath),
  );
  const normalizedSourceReportPath =
    resolveManualAcceptanceBrowserInputReportPath(
      path.relative(REPO_ROOT, sourceReportPath),
      "--source-report",
    );
  const normalizedFactReportPath =
    resolveManualAcceptanceBrowserInputReportPath(
      path.relative(REPO_ROOT, factReportPath),
      "--fact-report",
    );
  const normalizedReadinessReportPath = readinessReportPath
    ? resolveManualAcceptanceBrowserInputReportPath(
        path.relative(REPO_ROOT, readinessReportPath),
        "--readiness-report",
      )
    : "";
  const normalizedDatasetReportPath = datasetReportPath
    ? resolveManualAcceptanceBrowserInputReportPath(
        path.relative(REPO_ROOT, datasetReportPath),
        "--dataset-report",
      )
    : "";
  if (
    normalizedBackendURL !== CUSTOMER_TRIAL_133_ORIGIN &&
    !String(password || "").trim() &&
    !String(process.env.MANUAL_ACCEPTANCE_PASSWORD || "").trim()
  ) {
    throw new BrowserAcceptanceError(
      "缺少目标验收账号密码：请设置 MANUAL_ACCEPTANCE_PASSWORD",
      2,
    );
  }
  const fetchImpl = runtime.fetchImpl || globalThis.fetch;
  const printInput = await loadBoundSimulatedPrintInput({
    sourceReportPath: normalizedSourceReportPath,
    factReportPath: normalizedFactReportPath,
    backendURL: normalizedBackendURL,
  });
  assertScenarioDemoBrowserMode({
    scenarioDemoSharedLocal,
    target: printInput.target,
    backendURL: normalizedBackendURL,
    baseURL: normalizedBaseURL,
  });
  const roleCredential = resolveManualAcceptanceRoleCredential({
    target: printInput.target,
    password,
  });
  const secret = String(roleCredential.value || "").trim();
  const accountSet = manualAcceptanceAccountSetForTarget(printInput.target);
  if (!secret) {
    throw new BrowserAcceptanceError(
      `缺少目标验收账号密码：请设置 ${accountSet.passwordEnvironmentVariable}`,
      2,
    );
  }
  const plan = buildManualAcceptanceBrowserPlan({
    baseURL: normalizedBaseURL,
    backendURL: normalizedBackendURL,
    target: printInput.target,
    scenarioDemoSharedLocal,
  });
  assertManualAcceptanceBrowserReportPathBinding(
    normalizedReportPath,
    printInput,
  );
  const datasetBinding = await verifyManualAcceptanceBrowserDatasetBinding({
    backendURL: normalizedBackendURL,
    printInput,
    datasetReportPath: normalizedDatasetReportPath,
    sourceReportPath: normalizedSourceReportPath,
    factReportPath: normalizedFactReportPath,
    readinessReportPath: normalizedReadinessReportPath,
    targetAttestation,
    fetchImpl,
    scenarioDemoSharedLocal,
    runtime,
  });
  if (taskInformationOnly &&
    (datasetBinding.dataset.targetAlias !== "local" || datasetBinding.dataset.sourceScaleProfile !== "volume"))
    throw new BrowserAcceptanceError("任务信息浏览器验收要求本地隔离 volume 批次");
  const preflight = await verifyRuntimePreflight({
    baseURL: normalizedBaseURL,
    backendURL: normalizedBackendURL,
    fetchImpl,
  });
  const chromium =
    runtime.chromium || (await (runtime.loadChromium || loadChromium)());
  const browser = await chromium.launch({ headless: !headed });
  if (taskInformationOnly)
    return runTaskInformationAcceptance(browser, {
      plan, password: secret, preflight, reportPath: normalizedReportPath, datasetBinding,
    });
  const formalAccounts = [];
  const formalMobileAccounts = [];
  const desktopStorageStates = new Map();
  const mobileStorageStates = new Map();
  const targets = [];
  let exceptionAccounts = [];
  let printEvidence = { ...printInput, templates: [], passed: false };
  let taskInformation = null;
  try {
    if (scenarioDemoSharedLocal) {
      const account = plan.formalAccounts.find(
        (entry) => entry.roleKey === "system_admin",
      );
      const login = await loginFormalAccount(browser, {
        baseURL: normalizedBaseURL,
        account,
        password: secret,
      });
      desktopStorageStates.set(account.username, login.storageState);
      formalAccounts.push(login.result);
      datasetBinding.runtimeIdentity.sharedScenarioDemo.session =
        await verifyScenarioDemoBrowserSession({
          storageState: login.storageState,
          baseURL: normalizedBaseURL,
          printInput,
          fetchImpl,
        });
      await wait(AUTH_PACE_MS);
    }
    printEvidence = await verifyBusinessPrintEvidence(browser, {
      baseURL: normalizedBaseURL,
      password: secret,
      printInput,
      formalAccounts: plan.formalAccounts,
    });
    for (const account of plan.formalAccounts) {
      if (desktopStorageStates.has(account.username)) continue;
      const login = await loginFormalAccount(browser, {
        baseURL: normalizedBaseURL,
        account,
        password: secret,
      });
      desktopStorageStates.set(account.username, login.storageState);
      formalAccounts.push(login.result);
      await wait(AUTH_PACE_MS);
    }
    for (const account of plan.formalAccounts.filter(
      (item) => item.roleKey !== "system_admin",
    )) {
      const login = await loginFormalAccount(browser, {
        baseURL: normalizedBaseURL,
        account,
        password: secret,
        entryTarget: "mobile",
        fromPath: `/m/${account.roleKey}/tasks`,
      });
      mobileStorageStates.set(account.username, login.storageState);
      formalMobileAccounts.push(login.result);
      await wait(AUTH_PACE_MS);
    }
    if (datasetBinding.readiness.taskInformation) {
      taskInformation = await runManualAcceptanceTaskInformationBrowser(browser, {
        baseURL: normalizedBaseURL, password: secret, taskInformation: datasetBinding.readiness.taskInformation,
        desktopStorageStates, mobileStorageStates,
      });
    }
    for (const target of plan.targets) {
      if (target.group === "print-workspace") continue;
      targets.push(
        await runTargetWithRateLimitRetry(() =>
          verifyTarget(browser, {
            baseURL: normalizedBaseURL,
            target,
            desktopStorageStates,
            mobileStorageStates,
            preflight,
            reportPath: normalizedReportPath,
            datasetBinding,
          }),
        ),
      );
      await wait(TARGET_PACE_MS);
    }
    for (const target of plan.targets.filter(
      (item) => item.group === "print-workspace",
    )) {
      const proof = printEvidence.templates.find(
        (item) => item.templateKey === target.key,
      );
      const dataEvidence = buildPrintWorkspaceDataEvidence(
        proof,
        target.minimumRecords,
      );
      targets.push({
        ...target,
        passed: proof?.passed === true && dataEvidence.minimumSatisfied,
        actualPath: proof?.workspacePath || "",
        customerBrandVerified: preflight.verified,
        customerBrandVisibleOnPage: true,
        visibleContent: {
          heading: target.title,
          textSample: proof?.passed
            ? "业务记录带值；PDF 已生成"
            : "打印证据未通过",
        },
        dataEvidence,
        runtimeErrors: proof?.passed
          ? []
          : [{ type: "print-evidence", message: proof?.error || "PDF 未通过" }],
        businessPrintEvidence: proof || null,
      });
    }
    exceptionAccounts = await verifyExceptionAccounts(browser, {
      baseURL: normalizedBaseURL,
      password: secret,
      exceptionAccounts: plan.exceptionAccounts,
    });
    if (scenarioDemoSharedLocal) {
      const before = datasetBinding.runtimeIdentity.sharedScenarioDemo;
      const datasetAfter =
        await verifyManualAcceptanceDatasetApplyReportBinding({
          datasetReportPath: normalizedDatasetReportPath,
          sourceReportPath: normalizedSourceReportPath,
          factReportPath: normalizedFactReportPath,
          readinessReportPath: normalizedReadinessReportPath,
          printInput,
          scenarioDemoSharedLocal,
        });
      assert.deepEqual(
        datasetAfter,
        datasetBinding.dataset,
        "scenario-demo 验收期间 canonical 回执发生变化",
      );
      const after = await verifyScenarioDemoBrowserRuntimeIdentity(printInput, {
        ...runtime,
        fetchImpl,
      });
      const account = plan.formalAccounts.find(
        (entry) => entry.roleKey === "system_admin",
      );
      const session = await verifyScenarioDemoBrowserSession({
        storageState: desktopStorageStates.get(account.username),
        baseURL: normalizedBaseURL,
        printInput,
        fetchImpl,
      });
      assert.deepEqual(
        after,
        Object.fromEntries(
          Object.entries(before).filter(([key]) => key !== "session"),
        ),
        "scenario-demo 验收期间源码或正式运行身份发生变化",
      );
      assert.deepEqual(
        session,
        before.session,
        "scenario-demo 验收期间客户配置发生变化",
      );
      before.recheckedAfterBrowser = true;
    }
  } finally {
    desktopStorageStates.clear();
    mobileStorageStates.clear();
    await browser.close();
  }

  const acceptance = summarizeManualAcceptance({
    targets,
    formalAccounts,
    exceptionAccounts,
    printEvidence,
  });
  const {
    failedTargets,
    failedAccounts,
    failedExceptions,
    listTargets,
    dataEvidenceTargets,
    failedDataMinimums,
  } = acceptance;
  const report = {
    scope: "manual-acceptance-browser-report",
    generatedAt: new Date().toISOString(),
    customerKey: CUSTOMER_KEY,
    target: plan.target,
    scenarioDemoSharedLocal,
    accountKind: plan.accountKind,
    accountPrefix: plan.accountPrefix,
    rolePasswordSource: roleCredential.source,
    baseURL: normalizedBaseURL,
    backendURL: normalizedBackendURL,
    ...MANUAL_ACCEPTANCE_BROWSER_BOUNDARY,
    callsAuthLogin: true,
    callsReadOnlyPageQueries: true,
    datasetBinding,
    preflight,
    catalogSummary: plan.summary,
    formalAccounts,
    formalMobileAccounts,
    exceptionAccounts,
    printEvidence,
    ...(taskInformation ? { taskInformation } : {}),
    targets,
    summary: {
      passed: acceptance.passed,
      pageRuntimePassed: acceptance.pageRuntimePassed,
      acceptancePassed: acceptance.acceptancePassed,
      printEvidencePassed: acceptance.printEvidencePassed,
      formalAccountPassedCount: formalAccounts.length - failedAccounts.length,
      formalAccountCount: plan.formalAccounts.length,
      formalMobileAccountPassedCount: formalMobileAccounts.filter(
        (item) => item.passed,
      ).length,
      formalMobileAccountCount: plan.formalAccounts.length - 1,
      exceptionAccountPassedCount:
        exceptionAccounts.length - failedExceptions.length,
      exceptionAccountCount: plan.exceptionAccounts.length,
      targetPassedCount: targets.length - failedTargets.length,
      targetFailedCount: failedTargets.length,
      targetCount: targets.length,
      listTargetCount: listTargets.length,
      dataEvidenceTargetCount: dataEvidenceTargets.length,
      dataMinimumProvenCount: dataEvidenceTargets.filter(
        (item) => item.dataEvidence?.status === "minimum_proven",
      ).length,
      dataPresentMinimumNotProvenCount: dataEvidenceTargets.filter(
        (item) =>
          item.dataEvidence?.status === "page_has_data_minimum_not_proven",
      ).length,
      dataNotProvenCount: dataEvidenceTargets.filter(
        (item) => item.dataEvidence?.status === "not_proven",
      ).length,
      dataMinimumFailedCount: failedDataMinimums.length,
    },
  };
  await writeReport(normalizedReportPath, report);
  if (report.summary.passed && scenarioDemoSharedLocal && taskInformation?.passed) {
    const indexPath = path.join(path.dirname(normalizedReportPath), "任务信息手测入口.md");
    await fs.writeFile(indexPath, `# 本地任务信息手测入口\n\n${renderTaskInformationIndex(datasetBinding.readiness.taskInformation.samples, { webURL: normalizedBaseURL })}\n`);
  }
  if (!report.summary.passed) {
    throw new BrowserAcceptanceError(
      `浏览器验收未通过：页面 ${failedTargets.length}，正式账号 ${failedAccounts.length}，异常账号 ${failedExceptions.length}，列表最低数量 ${failedDataMinimums.length}；报告 ${path.relative(REPO_ROOT, normalizedReportPath)}`,
    );
  }
  return report;
}

async function main() {
  const options = parseManualAcceptanceBrowserArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(getManualAcceptanceBrowserHelp());
    return;
  }
  if (options.plan) {
    process.stdout.write(
      `${JSON.stringify(
        buildManualAcceptanceBrowserPlan({
          baseURL: options.baseURL,
          backendURL: options.backendURL,
          scenarioDemoSharedLocal: options.scenarioDemoSharedLocal,
        }),
        null,
        2,
      )}\n`,
    );
    return;
  }
  const report = await runManualAcceptanceBrowser({
    ...options,
    targetAttestation:
      options.targetAttestation ||
      process.env.MANUAL_ACCEPTANCE_TARGET_ATTESTATION_JSON,
  });
  process.stdout.write(
    `[manual-acceptance-browser] 通过：正式账号 ${report.summary.formalAccountPassedCount}/${report.summary.formalAccountCount}，异常账号 ${report.summary.exceptionAccountPassedCount}/${report.summary.exceptionAccountCount}，页面 ${report.summary.targetPassedCount}/${report.summary.targetCount}；数据量已由页面证明 ${report.summary.dataMinimumProvenCount}/${report.summary.listTargetCount}。报告 ${path.relative(REPO_ROOT, options.reportPath)}\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(
      `[manual-acceptance-browser][fatal] ${sanitizeDiagnostic(error?.message || error)}\n`,
    );
    process.exitCode = Number(error?.exitCode || 1);
  });
}
