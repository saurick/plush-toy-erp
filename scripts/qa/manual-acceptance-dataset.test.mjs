import { MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT } from "./manual-acceptance-task-board-data.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { RpcInspection } from "../../web/src/dev-workbench/config/rpcInspection.generated.mjs";
import { buildManualAcceptanceBusinessChainContract } from "./manual-acceptance-business-chain-contract.mjs";

import {
  DEFAULT_MANUAL_ACCEPTANCE_DATA_VERSION,
  LOCAL_DATASET_TARGET,
  PERSISTENT_SCENARIO_DATASET_TARGET,
  MANUAL_ACCEPTANCE_DATASET_STAGE_CAPABILITIES,
  MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS,
  MANUAL_ACCEPTANCE_DATASET_APPLY_LOCK_CONTRACT,
  MANUAL_ACCEPTANCE_DATASET_APPLY_REPORT_CONTRACT,
  ManualAcceptanceDatasetError,
  applyManualAcceptanceDataset,
  buildManualAcceptanceDatabaseRebuildProof,
  buildManualAcceptanceDatasetBundle,
  buildManualAcceptanceDatasetTargetPlan,
  buildManualAcceptanceSemanticPlan,
  deriveManualAcceptanceDatasetIdentity,
  digestManualAcceptanceSemanticPlan,
  evaluateManualAcceptanceTargetCapabilities,
  normalizeManualAcceptanceDataVersion,
  normalizeManualAcceptanceRunId,
  normalizeManualAcceptanceStageResult,
  manualAcceptanceDatasetApplyLockPath,
  manualAcceptanceDatasetApplyReportPath,
  parseManualAcceptanceDatasetArgs,
  runManualAcceptanceDatasetCli,
} from "./manual-acceptance-dataset.mjs";
import {
  MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT,
  MANUAL_ACCEPTANCE_DATASET_STAGE_LOGIC_FINGERPRINT_CONTRACT,
  MANUAL_ACCEPTANCE_DATASET_STAGE_LOGIC_DEPENDENCY_FILES,
  resolveManualAcceptanceDatasetStageLogicFiles,
  MANUAL_ACCEPTANCE_DATABASE_REBUILD_PROOF_CONTRACT,
  MANUAL_ACCEPTANCE_DATASET_STAGE_REGISTRY,
  MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES,
  MANUAL_ACCEPTANCE_TARGET_ADAPTER_KEYS,
  assertManualAcceptanceDatasetReadinessBoundary,
  assertManualAcceptanceActiveCoreReferenceIntegrity,
  createManualAcceptanceDatasetStageRunner,
  digestManualAcceptanceDatasetComponentReport,
  verifyManualAcceptanceEmptyBaseline,
  verifyManualAcceptanceCoreReferences,
  manualAcceptanceDatasetStageReportPath,
  resolveManualAcceptanceDatasetStageLogicFingerprints,
  runDefaultManualAcceptanceTaskComponent,
  buildManualAcceptanceSourceComponentArgs,
} from "./manual-acceptance-dataset-runner.mjs";
import { buildManualAcceptanceSourceDataPlan, parseManualAcceptanceSourceDataArgs } from "./manual-acceptance-source-data.mjs";
import { evaluateManualAcceptanceOutsourcingInventoryCoverage, evaluateManualAcceptancePurchaseQualityCoverage } from "./manual-acceptance-fact-report-contract.mjs";
import {
  MANUAL_ACCEPTANCE_CORE_UNITS,
  MANUAL_ACCEPTANCE_CORE_WAREHOUSES,
} from "./manual-acceptance-core-contract.mjs";
import { manualAcceptanceAccountSetForTarget } from "./manual-acceptance-account-identities.mjs";
import {
  CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
  CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
  CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
  CUSTOMER_TRIAL_133_CONFIG_REVISION,
  CUSTOMER_TRIAL_133_ORIGIN,
  CUSTOMER_TRIAL_133_TARGET,
  SCENARIO_DEMO_ORIGIN,
} from "./manual-acceptance-target-policy.mjs";
import { MANUAL_ACCEPTANCE_PRODUCTION_RECIPE } from "./manual-acceptance-source-data.mjs";
import {
  TASK_COPY_REVISION,
  TASK_PROFILE_ACCEPTANCE_SNAPSHOT,
  TASK_PROFILE_LONG_LIVED_WORKBENCH,
  buildManualAcceptanceTaskSchedule,
} from "./manual-acceptance-task-data.mjs";
import { runtimeIdentityResponse } from "./test-fixtures/runtime-identity.mjs";

const GENERATED_AT = "2026-07-15T01:02:03.000Z";
const LOCAL_APPLY_BACKEND = "http://127.0.0.1:18376";
const LOCAL_APPLY_DATABASE = "plush_erp_acceptance_local_fixture_dev";
const LOCAL_PERSISTENT_DATABASE = "plush_erp";
const REGISTERED_DATASET_TARGETS = [
  LOCAL_DATASET_TARGET,
  PERSISTENT_SCENARIO_DATASET_TARGET,
  CUSTOMER_TRIAL_133_TARGET,
];
let runnerOutputSequence = 0;
const CORE_UNIT_CODES = MANUAL_ACCEPTANCE_CORE_UNITS.map((item) => item.code);

function stageLogicFingerprints(overrides = {}) {
  return new Map(
    MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.map((stageKey) => [
      stageKey,
      overrides[stageKey] ||
        createHash("sha256").update(`stage:${stageKey}`).digest("hex"),
    ]),
  );
}

test("dataset semantic identity includes the production recipe used by the source and fact planners", () => {
  const plan = buildManualAcceptanceSemanticPlan();
  assert.deepEqual(plan.productionRecipe, MANUAL_ACCEPTANCE_PRODUCTION_RECIPE);
  const prior = structuredClone(plan);
  delete prior.productionRecipe;
  assert.notEqual(
    digestManualAcceptanceSemanticPlan(prior),
    digestManualAcceptanceSemanticPlan(plan),
  );
  assert.equal(plan.productionRecipe.runs, 45);
  assert.equal(plan.productionRecipe.requiresWIP, true);
});

test("volume dataset keeps source plan, runner CLI and readback scales aligned across targets", async () => {
  const acceptance = buildManualAcceptanceDatasetBundle();
  const volume = buildManualAcceptanceDatasetBundle({ sourceScaleProfile: "volume" });
  assert.equal(acceptance.sourceScaleProfile, "acceptance");
  assert.equal(volume.sourceScaleProfile, "volume");
  assert.notEqual(volume.semanticDigest, acceptance.semanticDigest);
  assert.equal(volume.dataVersion, acceptance.dataVersion);
  assert.equal(volume.targets[0].semanticDigest, volume.targets[1].semanticDigest);
  for (const target of volume.targets) {
    const source = target.semanticPlan.stages.find((stage) => stage.key === "source");
    assert.equal(source.expected.scale.salesOrders, 450);
    assert.equal(source.commands[0].args[source.commands[0].args.indexOf("--source-scale-profile") + 1], "volume");
    const invocation = {
      businessInput: { ...target.semanticPlan, stage: source },
      targetAdapter: { policyTarget: "local-dev", backendURL: LOCAL_APPLY_BACKEND, databaseName: LOCAL_APPLY_DATABASE },
      reportDirectory: "/tmp/volume-source-readback",
    };
    const sourcePlan = buildManualAcceptanceSourceDataPlan(parseManualAcceptanceSourceDataArgs(buildManualAcceptanceSourceComponentArgs(invocation)));
    assert.equal(sourcePlan.sourceScaleProfile, "volume");
    assert.deepEqual(sourcePlan.scale, source.expected.scale);
    const drifted = structuredClone(invocation);
    drifted.businessInput.stage.expected.scale.salesOrders = 45;
    assert.throws(() => buildManualAcceptanceSourceComponentArgs(drifted), /source scale does not match/u);
    for (const stageKey of ["task", "facts", "purchase-quality", "attachments"]) {
      assert.deepEqual(target.semanticPlan.stages.find((stage) => stage.key === stageKey).expected, acceptance.targets[0].semanticPlan.stages.find((stage) => stage.key === stageKey).expected);
    }
  }
  const result = await runManualAcceptanceDatasetCli(["--source-scale-profile", "volume"]);
  assert.equal(result.plan.sourceScaleProfile, "volume");
  assert.equal(JSON.parse(result.text).targets[0].semanticPlan.stages.find((stage) => stage.key === "source").expected.scale.products, 160);
  assert.throws(() => buildManualAcceptanceDatasetBundle({ sourceScaleProfile: "unknown" }), /unknown source scale profile/u);
  assert.throws(() => parseManualAcceptanceDatasetArgs(["--source-scale-profile", "unknown"]), /unknown source scale profile/u);
});

test("stage logic fingerprints are deterministic and isolate declared component changes", () => {
  const projectRoot = "/virtual/plush-toy-erp";
  const readDependency = (filePath, changedFactData = false) => {
    const relativePath = path.relative(projectRoot, filePath);
    return Buffer.from(
      changedFactData &&
        relativePath === "scripts/qa/manual-acceptance-fact-data.mjs"
        ? `${relativePath}:changed`
        : `${relativePath}:current`,
      "utf8",
    );
  };
  const first = resolveManualAcceptanceDatasetStageLogicFingerprints({
    projectRoot,
    readFileImpl: (filePath) => readDependency(filePath),
  });
  const repeated = resolveManualAcceptanceDatasetStageLogicFingerprints({
    projectRoot,
    readFileImpl: (filePath) => readDependency(filePath),
  });
  const matrixChanged = resolveManualAcceptanceDatasetStageLogicFingerprints({
    projectRoot,
    readFileImpl: (filePath) => Buffer.from(path.relative(projectRoot, filePath) +
      (filePath.endsWith("roleFlowMatrix.mjs") ? ":changed" : ":current")),
  });
  assert.notEqual(matrixChanged.get("role"), first.get("role"));
  const sourceChanged = resolveManualAcceptanceDatasetStageLogicFingerprints({
    projectRoot,
    readFileImpl: (filePath) => Buffer.from(`${path.relative(projectRoot, filePath)}:${filePath.endsWith("manual-acceptance-source-data.mjs") ? "changed" : "current"}`),
  });
  assert.notEqual(sourceChanged.get("source"), first.get("source"));
  assert.equal(sourceChanged.get("task"), first.get("task"));
  assert.notEqual(sourceChanged.get("facts"), first.get("facts"));
  const sharedParamsChanged = resolveManualAcceptanceDatasetStageLogicFingerprints({
    projectRoot,
    readFileImpl: (filePath) => Buffer.from(`${path.relative(projectRoot, filePath)}:${filePath.endsWith("manual-acceptance-source-driven-facts.mjs") ? "changed" : "current"}`),
  });
  assert.notEqual(sharedParamsChanged.get("source"), first.get("source"));
  assert.notEqual(sharedParamsChanged.get("facts"), first.get("facts"));
  assert.equal(sharedParamsChanged.get("task"), first.get("task"));
  const quantityRulesChanged = resolveManualAcceptanceDatasetStageLogicFingerprints({
    projectRoot,
    readFileImpl: (filePath) => Buffer.from(`${path.relative(projectRoot, filePath)}:${filePath.endsWith("numeric20Scale6.mjs") ? "changed" : "current"}`),
  });
  for (const stageKey of MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS) {
    if (["facts", "readiness"].includes(stageKey)) {
      assert.notEqual(quantityRulesChanged.get(stageKey), first.get(stageKey));
    } else {
      assert.equal(quantityRulesChanged.get(stageKey), first.get(stageKey));
    }
  }
  for (const helper of ["manual-acceptance-engineering-data.mjs", "manual-acceptance-form-coverage.mjs", "manual-acceptance-business-samples.mjs"]) {
    const helperChanged = resolveManualAcceptanceDatasetStageLogicFingerprints({
      projectRoot,
      readFileImpl: (filePath) => Buffer.from(path.relative(projectRoot, filePath) +
        (filePath.endsWith(helper) ? ":changed" : ":current")),
    });
    assert.notEqual(helperChanged.get("facts"), first.get("facts"));
    for (const stageKey of MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.filter((key) => key !== "facts"))
      assert.equal(helperChanged.get(stageKey), first.get(stageKey));
  }
  const factDataChanged = resolveManualAcceptanceDatasetStageLogicFingerprints({
    projectRoot,
    readFileImpl: (filePath) => readDependency(filePath, true),
  });

  assert.deepEqual([...first.keys()], MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS);
  assert.deepEqual([...first], [...repeated]);
  assert.ok(
    [...first.values()].every((fingerprint) =>
      /^[0-9a-f]{64}$/u.test(fingerprint),
    ),
  );
  assert.notEqual(factDataChanged.get("facts"), first.get("facts"));
  for (const stageKey of MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS) {
    if (stageKey !== "facts") {
      assert.equal(factDataChanged.get(stageKey), first.get(stageKey));
    }
  }
});

test("阶段指纹文件精确覆盖各自的本地静态依赖和登记资源", () => {
  const { parse } = createRequire(new URL("../../web/package.json", import.meta.url))("@babel/parser");
  const root = path.resolve(import.meta.dirname, "../..");
  const actual = resolveManualAcceptanceDatasetStageLogicFiles();
  const modules = new Map();
  for (const key of MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS) {
    const expected = new Set();
    function visit(file) {
      if (expected.has(file)) return;
      expected.add(file);
      if (!/\.m?js$/u.test(file)) return;
      if (!modules.has(file)) {
        const code = readFileSync(path.resolve(root, file), "utf8");
        const { program } = parse(code, { sourceType: "module" });
        modules.set(file, program.body
          .filter(({ type }) => ["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(type))
          .map((node) => node.source?.value)
          .filter((specifier) => specifier?.startsWith(".")));
      }
      for (const specifier of modules.get(file)) {
        const target = path.resolve(root, path.dirname(file), specifier.split(/[?#]/u)[0]);
        const relative = path.relative(root, target).split(path.sep).join("/");
        if (!relative.startsWith("../") && /\.(?:mjs|js|json)$/u.test(relative)) visit(relative);
      }
    }
    MANUAL_ACCEPTANCE_DATASET_STAGE_LOGIC_DEPENDENCY_FILES[key].forEach(visit);
    assert.deepEqual(actual.get(key).map((file) => file.path), [...expected].sort(), key);
  }
  const readiness = actual.get("readiness").map((file) => file.path);
  for (const file of [
    "server/internal/manualacceptance/contract.json",
    "web/src/common/consts/permissions.generated.mjs",
    "web/src/common/consts/statuses.generated.mjs",
    "web/src/common/consts/errorCodes.generated.js",
  ]) assert.ok(readiness.includes(file), file);

  const before = resolveManualAcceptanceDatasetStageLogicFingerprints();
  for (const helper of ["scripts/qa/lib/unit-quantity.mjs", "scripts/qa/purchase-order-approval-process.mjs"]) {
    const after = resolveManualAcceptanceDatasetStageLogicFingerprints({
      readFileImpl(file) {
        const bytes = readFileSync(file);
        return file === path.resolve(root, helper) ? Buffer.concat([bytes, Buffer.from("\n")]) : bytes;
      },
    });
    assert.notEqual(after.get("source"), before.get("source"));
    assert.equal(after.get("baseline"), before.get("baseline"));
    for (const [stage, files] of actual) {
      assert.equal(after.get(stage) !== before.get(stage), files.some(({ path }) => path === helper), stage);
    }
  }
});

test("阶段依赖支持循环、转导出和 JSON，不读取动态、注释、包或仓库外路径", () => {
  const projectRoot = "/virtual/plush-toy-erp";
  const entry = "scripts/qa/manual-acceptance-fact-data.mjs";
  const files = {
    [entry]: `import "./sub/a.js"; export * from "./sub/../sub/a.js";
      import "node:fs"; import("./unused.mjs"); // import "./comment.mjs"
      export * from "../../../outside.js";`,
    "scripts/qa/sub/a.js": 'export { x } from "./b.mjs";',
    "scripts/qa/sub/b.mjs": 'import "../manual-acceptance-fact-data.mjs"; import json from "./data.json" with { type: "json" }; export const x = json;',
    "scripts/qa/sub/data.json": "{}",
  };
  const stages = resolveManualAcceptanceDatasetStageLogicFiles({
    projectRoot,
    readFileImpl: (file) => files[path.relative(projectRoot, file)] ?? "",
  });
  const expected = new Set([...MANUAL_ACCEPTANCE_DATASET_STAGE_LOGIC_DEPENDENCY_FILES.facts, ...Object.keys(files)]);
  assert.deepEqual(stages.get("facts").map(({ path }) => path), [...expected].sort());
  assert.ok(!stages.get("task").some(({ path }) => path.includes("/sub/")));
  assert.throws(() => resolveManualAcceptanceDatasetStageLogicFiles({
    projectRoot,
    readFileImpl(file) {
      if (file.endsWith("/sub/data.json")) throw new Error("missing");
      return files[path.relative(projectRoot, file)] ?? "";
    },
  }), (error) => error.code === "stage_logic_dependency_unreadable" &&
    error.details.stageKey === "facts" && error.details.relativePath === "scripts/qa/sub/data.json");
});

test("component report digest treats undefined object fields as omitted JSON fields", () => {
  assert.equal(
    digestManualAcceptanceDatasetComponentReport({ ready: true }),
    digestManualAcceptanceDatasetComponentReport({
      ready: true,
      remoteOnly: undefined,
    }),
  );
  assert.throws(
    () =>
      digestManualAcceptanceDatasetComponentReport({
        items: [undefined],
      }),
    /unsupported JSON value undefined/u,
  );
});

test("default task runner binds the exact same-run source report", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-task-source-binding-"),
  );
  const reportPath = path.join(outputRoot, "task-report.json");
  const sourceReport = {
    mode: "apply",
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: "2026.12.29-v10",
    runId: "20261229-V10",
  };
  const sourceReportPath = path.join(outputRoot, "source-report.json");
  const invocation = {
    businessInput: {
      dataVersion: "2026.12.29-v10",
      runId: "20261229-V10",
      taskScheduleAnchorUtc: GENERATED_AT,
    },
    targetAdapter: {
      policyTarget: "local-dev",
      backendURL: LOCAL_APPLY_BACKEND,
      databaseName: LOCAL_APPLY_DATABASE,
      confirmation: "target-confirmation",
      attestation: null,
      credentials: {
        rolePassword: "role-password",
        adminPassword: "admin-password",
      },
    },
    reportPath,
  };
  let receivedSourceReport = null;
  let receivedTaskProfile = null;
  try {
    await assert.rejects(
      () =>
        runDefaultManualAcceptanceTaskComponent(invocation, {
          state: { componentReports: new Map() },
          applyTaskData: async () => {
            throw new Error(
              "task apply must not run without the source report",
            );
          },
        }),
      (error) => error?.code === "task_source_report_missing",
    );
    await runDefaultManualAcceptanceTaskComponent(invocation, {
      state: {
        componentReports: new Map([
          [
            "source",
            {
              report: sourceReport,
              reportPath: sourceReportPath,
            },
          ],
        ]),
      },
      fetchImpl: async () => {
        throw new Error("fetch must not run through the injected task apply");
      },
      applyTaskData: async (plan, options) => {
        receivedSourceReport = options.sourceReport;
        receivedTaskProfile = plan.taskProfile;
        return {
          mode: "apply",
          datasetKey: "yoyoosun-manual-acceptance",
          dataVersion: "2026.12.29-v10",
          runId: "20261229-V10",
          summary: { persisted: 180 },
        };
      },
    });
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
  assert.equal(receivedSourceReport, sourceReport);
  assert.equal(receivedTaskProfile, TASK_PROFILE_ACCEPTANCE_SNAPSHOT);
});

test("persistent task runner requires real source task proof instead of independent snapshots", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-persistent-task-profile-"),
  );
  const reportPath = path.join(outputRoot, "task-report.json");
  const sourceReport = {
    mode: "apply",
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: "2026.12.29-v10",
    runId: "20261229-V10",
  };
  const sourceReportPath = path.join(outputRoot, "source-report.json");
  const invocation = {
    businessInput: {
      dataVersion: "2026.12.29-v10",
      runId: "20261229-V10",
      taskScheduleAnchorUtc: GENERATED_AT,
    },
    targetAdapter: {
      alias: PERSISTENT_SCENARIO_DATASET_TARGET,
      policyTarget: PERSISTENT_SCENARIO_DATASET_TARGET,
      backendURL: SCENARIO_DEMO_ORIGIN,
      databaseName: LOCAL_PERSISTENT_DATABASE,
      confirmation: "target-confirmation",
      attestation: null,
      credentials: {
        rolePassword: "role-password",
        adminPassword: "admin-password",
      },
    },
    reportPath,
  };
  const state = {
    componentReports: new Map([
      ["source", { report: sourceReport, reportPath: sourceReportPath }],
    ]),
  };
  const write = (dailyTaskBoard) => runDefaultManualAcceptanceTaskComponent(invocation, {
    state,
    applyTaskData: async (plan, options) => {
      assert.equal(plan.taskProfile, TASK_PROFILE_LONG_LIVED_WORKBENCH);
      assert.equal(options.sourceReport, sourceReport);
      return { mode: "apply", taskProfile: plan.taskProfile, dailyTaskBoard };
    },
  });
  try {
    await assert.rejects(() => write(undefined), (error) => error.code === "task_board_source_evidence_missing");
    const evidence = { contract: MANUAL_ACCEPTANCE_DAILY_TASK_CONTRACT, samples: [] };
    const result = await write(evidence);
    assert.equal(result.report.dailyTaskBoard, evidence);
    assert.deepEqual(JSON.parse(await fs.readFile(reportPath, "utf8")).dailyTaskBoard, evidence);
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

function localApplyPlan(overrides = {}) {
  return buildManualAcceptanceDatasetTargetPlan({
    targetAlias: "local",
    backendURL: LOCAL_APPLY_BACKEND,
    databaseName: LOCAL_APPLY_DATABASE,
    generatedAt: GENERATED_AT,
    ...overrides,
  });
}

function localApplyBinding(plan) {
  return { confirmation: plan.target.expectedConfirmation };
}

function localApplyArgs() {
  const plan = localApplyPlan();
  return [
    "--apply",
    "--target",
    "local",
    "--backend-url",
    LOCAL_APPLY_BACKEND,
    "--database-name",
    LOCAL_APPLY_DATABASE,
    "--run-id",
    "20261229-V10",
    "--confirm",
    plan.target.expectedConfirmation,
  ];
}

function trialAttestation(
  release = "20c96d38a7b9e6d4f3c2b1a09876543210fedcba",
  migration = "20260927100348",
) {
  return {
    target: CUSTOMER_TRIAL_133_TARGET,
    origin: CUSTOMER_TRIAL_133_ORIGIN,
    customerKey: "yoyoosun",
    environment: "prod",
    release,
    migration,
    debug: {
      seedEnabled: false,
      seedAllowed: false,
      cleanupEnabled: false,
      cleanupAllowed: false,
      businessDataClearEnabled: false,
      businessDataClearAllowed: false,
    },
  };
}

function trialDatabaseRebuildReceipt(
  attestation = trialAttestation(),
  overrides = {},
) {
  const operationId = "123e4567-e89b-42d3-a456-426614174000";
  const base = {
    schemaVersion: "plush.remote-database-rebuild-receipt/v1",
    status: "passed",
    operationId,
    target: "demo-133",
    gitSha: attestation.release,
    version: "2026.08.20-1",
    releaseManifestSha256: "a".repeat(64),
    databaseRebuildFingerprint: "b".repeat(64),
    stage: "passed",
    issueCode: "none",
    database: {
      logicalName: "plush_erp_demo_v1",
      previousDataAlias: `rollback-${attestation.release.slice(0, 12)}-${operationId.slice(0, 8)}`,
      dataSwitchStarted: true,
      predecessorRecovered: false,
      predecessorPreserved: true,
      freshDirectoryActive: true,
      automaticDeletion: false,
      systemIdentifierBefore: "7673878211904323625",
      systemIdentifierAfter: "7675963039852556329",
    },
    rollbackPoint: {
      backupAlias: `pre-rebuild-${attestation.release.slice(0, 12)}-${operationId}`,
      backupSha256: "c".repeat(64),
      backupSizeBytes: 838981,
      restoreChecked: true,
    },
    migration: {
      automaticDownMigration: false,
      applyStarted: true,
      readback: attestation.migration,
    },
    bootstrap: {
      started: true,
      completed: true,
      secretPersistedOnTarget: false,
    },
    checks: {
      releaseIdentity: true,
      freshDatabase: true,
      emptyBusinessBaseline: true,
      health: true,
      ready: true,
      webHealth: true,
    },
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsAbsolutePaths: false,
      containsRawEnvironmentValues: false,
      containsRawLogs: false,
    },
    notProven: [
      "customer configuration activation and effective-session readback",
      "nine-stage acceptance dataset and 52-page browser/PDF regression",
      "credential rotation and 11-account role smoke",
      "customer UAT and sign-off",
    ],
    finishedAt: "2026-08-20T04:18:01Z",
  };
  return { ...base, ...overrides };
}

function trialCoreComponentReport({ businessInput, targetAdapter }) {
  return {
    mode: "verify",
    scope: "manual-acceptance-core-data",
    simulatedOnly: true,
    datasetKey: businessInput.datasetKey,
    dataVersion: businessInput.dataVersion,
    runId: businessInput.runId,
    target: targetAdapter.policyTarget,
    backendURL: targetAdapter.backendURL,
    databaseName: targetAdapter.databaseName,
    configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
    configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
    configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
    configDatasetVersion: CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
    configTarget: CUSTOMER_TRIAL_133_TARGET,
    runtimeIdentity: {
      scope: "release-v1",
      proof: "matched-v1",
      databaseName: targetAdapter.databaseName,
      release: targetAdapter.attestation.release,
      migration: targetAdapter.attestation.migration,
    },
    prefix: "YS10",
    businessCodes: {
      units: CORE_UNIT_CODES,
      warehouses: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"],
    },
    summary: { units: 8, warehouses: 4, seedExecuted: false },
  };
}

function trialBaselineFetch(nonEmptyKey = "") {
  const requests = [];
  const fetchImpl = async (_url, init) => {
    if (!init.body) {
      requests.push("runtime_identity");
      return runtimeIdentityResponse();
    }
    const request = JSON.parse(init.body);
    requests.push(request.method);
    let data;
    if (request.method === "admin_login") {
      data = { access_token: "temporary-test-token" };
    } else if (request.method === "capabilities") {
      data = {
        environment: "remote",
        databaseName: "plush_erp_demo_v1",
        seedEnabled: false,
        seedAllowed: false,
        cleanupEnabled: false,
        cleanupAllowed: false,
        businessDataClearEnabled: false,
        businessDataClearAllowed: false,
      };
    } else if (request.method === "get_effective_session") {
      data = {
        session: {
          customer: { key: "yoyoosun" },
          source: "active_customer_config_revision",
          configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
          configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
          configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
          configDatasetVersion: CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
          configTarget: CUSTOMER_TRIAL_133_TARGET,
          modules: {},
        },
      };
    } else if (request.method === "list_units") {
      data = {
        units: CORE_UNIT_CODES.map((code) => ({ code })),
        total: CORE_UNIT_CODES.length,
      };
    } else if (request.method === "list_warehouses") {
      data = {
        warehouses: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"].map(
          (code) => ({ code }),
        ),
        total: 4,
      };
    } else {
      const probe = MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.find(
        (item) => item.method === request.method,
      );
      assert.ok(probe, `unexpected baseline method ${request.method}`);
      const nonEmpty = probe.key === nonEmptyKey;
      data = {
        [probe.listKey]: nonEmpty ? [{ id: 1 }] : [],
        total: nonEmpty ? 1 : 0,
      };
    }
    return {
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return { result: { code: 0, data } };
      },
    };
  };
  return { fetchImpl, requests };
}

function completedStageResult(
  context,
  { operation = "completed", summary = {}, references = {} } = {},
) {
  return {
    ok: true,
    status: "completed",
    stageKey: context.stage.key,
    dataVersion: context.dataVersion,
    semanticDigest: context.semanticDigest,
    operation,
    summary,
    references: {
      ...references,
      runner: {
        revision: MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT,
        handlerId: `${MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT}:${context.stage.key}`,
        logicFingerprintContract:
          MANUAL_ACCEPTANCE_DATASET_STAGE_LOGIC_FINGERPRINT_CONTRACT,
        logicFingerprint: "b".repeat(64),
        componentEntrypoint: `fake/${context.stage.key}`,
        componentDigest: "a".repeat(64),
        reportPath: `/tmp/${context.stage.key}-report.json`,
      },
    },
  };
}

function fakeComponentReport({ stageKey, businessInput, targetAdapter }) {
  const purchaseReceipts = Array.from({ length: 54 }, (_, index) => ({
    id: index + 1,
    receipt_no: `RC-${index + 1}`,
    status: index < 9 ? "DRAFT" : ["DRAFT", "POSTED", "CANCELLED"][index % 3],
    items: [{ id: 1000 + index }],
  }));
  const qualityInspections = purchaseReceipts.flatMap((receipt, index) => {
    const original = {
      id: 2000 + index, inspection_type: "INCOMING", source_type: "PURCHASE_RECEIPT",
      source_id: receipt.id, source_no: receipt.receipt_no,
      purchase_receipt_id: receipt.id, purchase_receipt_item_id: receipt.items[0].id,
    };
    if (index >= 9)
      return [{ ...original, status: ["DRAFT", "SUBMITTED", "PASSED", "REJECTED", "CANCELLED"][index % 5] }];
    const child = {
      ...original, id: 3000 + index, correction_of_inspection_id: original.id,
      status: ["SUBMITTED", "PASSED", "REJECTED"][index % 3],
    };
    return [{ ...original, status: "PASSED", result: "PASS", superseded_at: 1, corrected_inspection_id: child.id }, child];
  });
  const factReferenceRecords =
    stageKey === "facts"
      ? {
          purchaseReceipts,
          qualityInspections,
          outsourcingFacts: Array.from({ length: 90 }, (_, index) => ({
            id: 10_000 + index,
            fact_no: `OUT-${index + 1}`,
            fact_type: index < 45 ? "MATERIAL_ISSUE" : "RETURN_RECEIPT",
            status: "POSTED",
            ...(index < 45 ? {} : { lot_id: 20_000 + index - 45 }),
          })),
          inventoryLots: Array.from({ length: 45 }, (_, index) => ({
            id: 20_000 + index,
          })),
          inventoryBalances: Array.from({ length: 45 }, (_, index) => ({
            id: 30_000 + index,
            lot_id: 20_000 + index,
            quantity: "1",
          })),
          inventoryTxns: Array.from({ length: 45 }, (_, index) => ({
            id: 40_000 + index,
            lot_id: 20_000 + index,
            txn_type: "IN",
            direction: 1,
            quantity: "1",
            source_type: "OUTSOURCING_FACT",
            source_id: 10_045 + index,
            source_line_id: 10_045 + index,
          })),
        }
      : null;
  const factCoverage = factReferenceRecords
    ? evaluateManualAcceptanceOutsourcingInventoryCoverage(factReferenceRecords)
    : null;
  return {
    mode: stageKey === "readiness" ? "verify" : "apply",
    scope: `fake-${stageKey}`,
    simulatedOnly: true,
    datasetKey: businessInput.datasetKey,
    dataVersion: businessInput.dataVersion,
    runId: businessInput.runId,
    target: targetAdapter.policyTarget,
    backendURL: targetAdapter.backendURL,
    databaseName: targetAdapter.databaseName,
    semanticDigest: `${stageKey}-component-digest`,
    ...(stageKey === "role"
      ? {
          formalAccountBootstrap: {
            accounts: manualAcceptanceAccountSetForTarget(
              targetAdapter.policyTarget,
            ).formalProfiles.map((profile) => ({
              username: profile.username,
              roleKeys: profile.roleKeys || [profile.roleKey],
              accountStatus: "active",
              isSuperAdmin: false,
            })),
          },
        }
      : {}),
    ...(stageKey === "task"
      ? {
          schedule: buildManualAcceptanceTaskSchedule(
            Math.floor(Date.parse(businessInput.taskScheduleAnchorUtc) / 1000),
          ),
        }
      : {}),
    ...(factReferenceRecords ? { referenceRecords: factReferenceRecords } : {}),
    summary:
      stageKey === "facts"
        ? {
            purchaseReceipts: purchaseReceipts.length,
            qualityInspections: qualityInspections.length,
            businessDashboardInventoryTotal:
              factReferenceRecords.inventoryBalances.length,
            outsourcingReturnInventoryCoverage: factCoverage,
            records: 108,
          }
        : stageKey === "readiness"
          ? { queryEvidenceComplete: true, records: 50 }
          : { records: 1 },
  };
}

test("purchase-quality evidence counts only exact incoming receipts and verifies correction pairs", () => {
  const { referenceRecords } = fakeComponentReport({
    stageKey: "facts",
    businessInput: {},
    targetAdapter: {},
  });
  const foreign = { ...referenceRecords.qualityInspections[0], id: 9000, inspection_type: "PRODUCTION_STAGE", source_type: "PRODUCTION_WIP" };
  referenceRecords.qualityInspections.push(foreign);
  const coverage = evaluateManualAcceptancePurchaseQualityCoverage(referenceRecords);
  assert.equal(coverage.qualityInspections, 63);
  assert.equal(coverage.qualityCorrections, 9);
  assert.equal(coverage.sourcesMatch, true);
  assert.equal(coverage.correctionsCovered, true);
  referenceRecords.qualityInspections[1].purchase_receipt_item_id = 99999;
  const missing = evaluateManualAcceptancePurchaseQualityCoverage(referenceRecords);
  assert.equal(missing.qualityInspections, 62);
  assert.equal(missing.sourcesMatch, false);
  assert.equal(missing.correctionsCovered, false);
});

function fakeComponents({ onCall, override } = {}) {
  return Object.fromEntries(
    MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.filter(
      (stageKey) => stageKey !== "purchase-quality",
    ).map((stageKey) => [
      stageKey,
      async (invocation) => {
        onCall?.(stageKey, invocation);
        if (override?.[stageKey]) {
          return override[stageKey](invocation);
        }
        const report = fakeComponentReport({ stageKey, ...invocation });
        return {
          report,
          operation: ["core", "baseline", "readiness"].includes(stageKey)
            ? "verified"
            : "applied",
        };
      },
    ]),
  );
}

function runnerDeps(options = {}) {
  return {
    now: options.now || (() => new Date(GENERATED_AT)),
    ...(options.monotonicNow ? { monotonicNow: options.monotonicNow } : {}),
    outputRoot:
      options.outputRoot ||
      path.join(
        os.tmpdir(),
        "plush-manual-acceptance-dataset-tests",
        `${process.pid}-${(runnerOutputSequence += 1)}`,
      ),
    credentials: {
      rolePassword: "12345678",
      adminPassword: "admin-password",
    },
    ...(options.readDatabaseRebuildReceipt
      ? {
          readDatabaseRebuildReceipt: options.readDatabaseRebuildReceipt,
        }
      : {}),
    ...(options.stageLogicFingerprints
      ? { stageLogicFingerprints: options.stageLogicFingerprints }
      : {}),
    components: fakeComponents(options),
  };
}

function durableComponentReport({
  stageKey,
  businessInput,
  targetAdapter,
  configRevision = "local-config-v5",
}) {
  const report = fakeComponentReport({
    stageKey,
    businessInput,
    targetAdapter,
  });
  if (stageKey === "core") {
    Object.assign(report, {
      mode: "verify",
      configRevision,
      configProductVersion: "customer-trial-v5",
      configApplyPurpose: "customer_trial_apply",
      configDatasetVersion: businessInput.dataVersion,
      configTarget: targetAdapter.policyTarget,
      businessCodes: {
        units: CORE_UNIT_CODES,
        warehouses: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"],
      },
    });
  }
  if (stageKey === "baseline") {
    const zeroCounts = Object.fromEntries(
      MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.map(({ key }) => [key, 0]),
    );
    Object.assign(report, {
      contract: "manual-acceptance-empty-baseline-report-v1",
      mode: "verify",
      runtimeIdentity: {
        scope: "database-v1",
        proof: "matched-v1",
        databaseName: targetAdapter.databaseName,
        release: null,
        migration: null,
      },
      customerConfig: {
        configRevision,
        configProductVersion: "customer-trial-v5",
        configApplyPurpose: "customer_trial_apply",
        configDatasetVersion: businessInput.dataVersion,
        configTarget: targetAdapter.policyTarget,
      },
      core: {
        units: CORE_UNIT_CODES.length,
        warehouses: 4,
        unitCodes: [...CORE_UNIT_CODES].sort(),
        warehouseCodes: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"],
      },
      zeroCounts,
      summary: {
        exactEmptyBusinessBaseline: true,
        checkedBusinessObjectKinds:
          MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.length,
        allTrackedCountsZero: true,
        units: CORE_UNIT_CODES.length,
        warehouses: 4,
      },
    });
  }
  return report;
}

function trialPersistentBaselineComponentReport({
  businessInput,
  targetAdapter,
}) {
  return {
    ...fakeComponentReport({
      stageKey: "baseline",
      businessInput,
      targetAdapter,
    }),
    contract: "manual-acceptance-persistent-baseline-report-v1",
    mode: "verify",
    databaseName: targetAdapter.databaseName,
    runtimeIdentity: {
      scope: "release-v1",
      proof: "matched-v1",
      databaseName: targetAdapter.databaseName,
      release: targetAdapter.attestation.release,
      migration: targetAdapter.attestation.migration,
    },
    customerConfig: {
      configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
      configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
      configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
      configDatasetVersion: CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
      configTarget: CUSTOMER_TRIAL_133_TARGET,
    },
    core: {
      units: CORE_UNIT_CODES.length,
      warehouses: 4,
      unitCodes: [...CORE_UNIT_CODES].sort(),
      warehouseCodes: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"],
    },
    summary: {
      exactEmptyBusinessBaseline: false,
      legacyDataPreserved: true,
      currentBatchGuard: "component-exact-create-or-readback",
      units: CORE_UNIT_CODES.length,
      warehouses: 4,
    },
  };
}

function durableRunnerDeps({
  outputRoot,
  onCall,
  override = {},
  configRevision = "local-config-v5",
  now = GENERATED_AT,
  stageLogicFingerprints: fingerprints,
} = {}) {
  return {
    now: () => new Date(now),
    outputRoot,
    credentials: {
      rolePassword: "role-password",
      adminPassword: "admin-password",
    },
    ...(fingerprints ? { stageLogicFingerprints: fingerprints } : {}),
    components: Object.fromEntries(
      MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.filter(
        (stageKey) => stageKey !== "purchase-quality",
      ).map((stageKey) => [
        stageKey,
        async (invocation) => {
          onCall?.(stageKey, invocation);
          if (override[stageKey]) return override[stageKey](invocation);
          return {
            operation: ["core", "baseline", "readiness"].includes(stageKey)
              ? "verified"
              : "applied",
            report: durableComponentReport({
              stageKey,
              configRevision,
              ...invocation,
            }),
          };
        },
      ]),
    ),
  };
}

test("changing an existing batch from acceptance to volume stops before any stage executes", async () => {
  const outputRoot = await fs.mkdtemp(path.join(os.tmpdir(), "plush-dataset-source-scale-"));
  try {
    const acceptance = localApplyPlan();
    const first = await applyManualAcceptanceDataset(acceptance, localApplyBinding(acceptance), durableRunnerDeps({ outputRoot }));
    assert.equal(first.ok, true);
    assert.equal(first.sourceScaleProfile, "acceptance");
    const volume = localApplyPlan({ sourceScaleProfile: "volume" });
    let calls = 0;
    await assert.rejects(
      () => applyManualAcceptanceDataset(volume, {
        ...localApplyBinding(volume),
        resumeReportPath: first.applyReportPath,
      }, durableRunnerDeps({ outputRoot, onCall() { calls += 1; } })),
      /resume report sourceScaleProfile does not match/u,
    );
    assert.equal(calls, 0);
    assert.equal(
      JSON.parse(await fs.readFile(first.applyReportPath, "utf8"))
        .sourceScaleProfile,
      "acceptance",
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("a report without the current production recipe stops resume before any stage executes", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-production-recipe-"),
  );
  try {
    const plan = localApplyPlan();
    const first = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({ outputRoot }),
    );
    assert.equal(first.ok, true);
    const prior = JSON.parse(await fs.readFile(first.applyReportPath, "utf8"));
    const oldSemanticPlan = structuredClone(plan.semanticPlan);
    delete oldSemanticPlan.productionRecipe;
    prior.semanticDigest = digestManualAcceptanceSemanticPlan(oldSemanticPlan);
    await fs.writeFile(first.applyReportPath, JSON.stringify(prior));
    let calls = 0;
    await assert.rejects(
      () =>
        applyManualAcceptanceDataset(
          plan,
          {
            ...localApplyBinding(plan),
            resumeReportPath: first.applyReportPath,
          },
          durableRunnerDeps({
            outputRoot,
            onCall() {
              calls += 1;
            },
          }),
        ),
      /semanticDigest does not match/u,
    );
    assert.equal(calls, 0);
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("dataset identity separates report version from safe script runId", () => {
  assert.equal(DEFAULT_MANUAL_ACCEPTANCE_DATA_VERSION, "2026.12.29-v10");
  assert.equal(
    normalizeManualAcceptanceDataVersion("2026.12.29-V10"),
    "2026.12.29-v10",
  );
  const identity = deriveManualAcceptanceDatasetIdentity();
  assert.deepEqual(identity, {
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: "2026.12.29-v10",
    runId: "20261229-V10",
    dateAnchorUtc: "2026-12-29T12:00:00.000Z",
    dateAnchorUnix: Date.parse("2026-12-29T12:00:00.000Z") / 1000,
    prefixes: {
      core: "YS10",
      source: "YS10",
      task: "SIM-YOYOOSUN-UAT-TASK-20261229-V10",
      purchaseQuality: "SIM-YOYOOSUN-PQ-20261229-V10",
      facts: "SIM-YOYOOSUN-UAT-FACT-20261229-V10",
      attachments: "SIM-YOYOOSUN-UAT-ATT-20261229-V10",
    },
  });

  assert.throws(
    () => normalizeManualAcceptanceDataVersion("2026.07.15-v1"),
    /unsupported dataVersion 2026\.07\.15-v1.*current.*2026\.12\.29-v10/u,
  );

  assert.throws(
    () => normalizeManualAcceptanceDataVersion("UAT-20260715-V1"),
    /YYYY\.MM\.DD-vN/u,
  );
  assert.throws(
    () => normalizeManualAcceptanceDataVersion("2026.02.31-v1"),
    /invalid calendar date/u,
  );
  assert.throws(
    () => normalizeManualAcceptanceDataVersion("2026.07.15-v2"),
    /unsupported dataVersion/u,
  );
  assert.throws(
    () => normalizeManualAcceptanceDataVersion("2026.07.15-v0"),
    /YYYY\.MM\.DD-vN/u,
  );
  assert.equal(
    normalizeManualAcceptanceRunId("2026.12.29-v10", "20261229-V10"),
    "20261229-V10",
  );
  assert.throws(
    () => normalizeManualAcceptanceRunId("2026.12.29-v10", "20260716-V4"),
    /runId must be 20261229-V10/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceSemanticPlan({
        dataVersion: "2026.12.29-v10",
        runId: "20260716-V4",
      }),
    /runId must be 20261229-V10/u,
  );
});

test("bundle emits persistent local and 133 plans with identical target-free semantics", () => {
  const bundle = buildManualAcceptanceDatasetBundle({
    generatedAt: GENERATED_AT,
    targetOverrides: {
      [PERSISTENT_SCENARIO_DATASET_TARGET]: {
        backendURL: SCENARIO_DEMO_ORIGIN,
        databaseName: LOCAL_PERSISTENT_DATABASE,
      },
      [CUSTOMER_TRIAL_133_TARGET]: {
        targetAttestation: trialAttestation(),
      },
    },
  });

  assert.equal(bundle.mode, "plan");
  assert.equal(bundle.dryRun, true);
  assert.equal(bundle.writesBackend, false);
  assert.equal(bundle.datasetKey, "yoyoosun-manual-acceptance");
  assert.equal(bundle.dataVersion, "2026.12.29-v10");
  assert.equal(bundle.runId, "20261229-V10");
  assert.match(bundle.semanticDigest, /^[0-9a-f]{64}$/u);
  assert.equal(bundle.cleanup, "retire/forward-only");
  assert.deepEqual(
    bundle.targets.map((item) => item.target.alias),
    [PERSISTENT_SCENARIO_DATASET_TARGET, CUSTOMER_TRIAL_133_TARGET],
  );
  assert.equal(bundle.targets[0].target.backendURL, SCENARIO_DEMO_ORIGIN);
  assert.equal(bundle.targets[0].runId, "20261229-V10");
  assert.equal(
    bundle.targets[0].target.databaseName,
    LOCAL_PERSISTENT_DATABASE,
  );
  assert.equal(bundle.targets[1].target.backendURL, CUSTOMER_TRIAL_133_ORIGIN);
  assert.equal(bundle.targets[0].target.accountIdentity.usernamePrefix, "demo");
  assert.equal(bundle.targets[1].target.accountIdentity.usernamePrefix, "uat");
  assert.equal(
    bundle.targets[1].target.accountIdentity.credentialEnvironmentVariable,
    "MANUAL_ACCEPTANCE_UAT_PASSWORD",
  );
  assert.ok(
    bundle.targets[1].target.accountIdentity.formalAccounts.every((username) =>
      /^uat_/u.test(username),
    ),
  );
  assert.equal(bundle.targets[0].semanticDigest, bundle.semanticDigest);
  assert.equal(bundle.targets[1].semanticDigest, bundle.semanticDigest);
  assert.match(bundle.chainDataDigest, /^[0-9a-f]{64}$/u);
  assert.match(bundle.chainVerificationDigest, /^[0-9a-f]{64}$/u);
  assert.equal(
    bundle.targets[0].chainDataDigest,
    bundle.targets[1].chainDataDigest,
  );
  assert.equal(
    bundle.targets[0].chainVerificationDigest,
    bundle.targets[1].chainVerificationDigest,
  );
  assert.deepEqual(
    bundle.targets[0].semanticPlan,
    bundle.targets[1].semanticPlan,
  );
  assert.equal(bundle.parity.databaseIdsShared, false);
  assert.equal(bundle.targets[0].target.bindingReady, true);
  assert.equal(bundle.targets[0].target.applyReady, true);
  assert.deepEqual(
    bundle.targets[0].target.stageCapabilities.blockedStages,
    [],
  );
  assert.equal(bundle.targets[1].target.bindingReady, true);
  assert.equal(bundle.targets[1].target.applyReady, true);
  assert.deepEqual(
    bundle.targets[1].target.stageCapabilities.blockedStages,
    [],
  );

  const serializedSemanticPlan = JSON.stringify(bundle.targets[0].semanticPlan);
  for (const forbidden of [
    "http://",
    "https://",
    "generatedAt",
    "expectedConfigRevision",
    "releaseCommit",
    "databaseIds",
  ]) {
    assert.equal(
      serializedSemanticPlan.includes(forbidden),
      false,
      `semantic plan must exclude ${forbidden}`,
    );
  }
});

test("semantic digest is stable across targets and clocks and legacy versions fail closed", () => {
  const first = buildManualAcceptanceDatasetBundle({
    dataVersion: "2026.12.29-v10",
    generatedAt: "2026-07-15T00:00:00.000Z",
    targetOverrides: {
      [PERSISTENT_SCENARIO_DATASET_TARGET]: {
        backendURL: SCENARIO_DEMO_ORIGIN,
        databaseName: "plush_erp",
      },
      [CUSTOMER_TRIAL_133_TARGET]: {
        targetAttestation: trialAttestation(
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "20260927100348",
        ),
      },
    },
  });
  const second = buildManualAcceptanceDatasetBundle({
    dataVersion: "2026.12.29-V10",
    generatedAt: "2030-01-01T00:00:00.000Z",
    targetOverrides: {
      [PERSISTENT_SCENARIO_DATASET_TARGET]: {
        backendURL: SCENARIO_DEMO_ORIGIN,
        databaseName: "plush_erp",
      },
      [CUSTOMER_TRIAL_133_TARGET]: {
        targetAttestation: trialAttestation(
          "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          "20260927100348",
        ),
      },
    },
  });
  assert.equal(first.semanticDigest, second.semanticDigest);
  assert.deepEqual(
    first.targets[0].semanticPlan,
    second.targets[0].semanticPlan,
  );
  assert.equal(first.targets[0].semanticPlan.runId, "20261229-V10");
  assert.throws(
    () =>
      buildManualAcceptanceDatasetBundle({
        dataVersion: "2026.07.15-v1",
        generatedAt: GENERATED_AT,
      }),
    /unsupported dataVersion/u,
  );

  const reordered = {
    ...first.targets[0].semanticPlan,
    customerKey: first.targets[0].semanticPlan.customerKey,
  };
  assert.equal(
    digestManualAcceptanceSemanticPlan(reordered),
    first.semanticDigest,
  );
});

test("semantic plan locks the nine narrow stage contracts", () => {
  const plan = buildManualAcceptanceSemanticPlan();
  const registered = buildManualAcceptanceBusinessChainContract();
  assert.equal(plan.businessChain.chainCount, registered.chainCount);
  assert.equal(plan.businessChain.stepCount, registered.stepCount);
  assert.equal(plan.businessChain.scenarioCount, registered.scenarioCount);
  assert.deepEqual(plan.businessChain.dataPlan, registered.dataPlan);
  assert.deepEqual(
    plan.businessChain.stageScenarioKeys,
    registered.stageScenarioKeys,
  );
  assert.equal(plan.businessChain.chainDataDigest, registered.chainDataDigest);
  const steps = plan.businessChain.dataPlan.chains.flatMap((chain) => chain.steps);
  const receiptDraft = steps.find(
    (step) => step.key === "purchase_order:creates_fact_draft:purchase_receipt",
  );
  assert.ok(receiptDraft);
  assert.deepEqual(receiptDraft.preconditionStateRefs, [
    { machineKey: "source.purchase_order", stateKey: "approved", phase: "precondition" },
  ]);
  assert.deepEqual(receiptDraft.resultStateRefs, [
    { machineKey: "fact.purchase_receipt", stateKey: "DRAFT", phase: "result" },
  ]);
  assert.equal(receiptDraft.factBoundary, "purchase_receipt_draft");
  assert.deepEqual(receiptDraft.responsibility.capabilityKeys, ["purchase.receipt.create"]);
  assert.deepEqual(receiptDraft.processNodeRefs, []);
  const scrappedBatch = steps.find(
    (step) => step.key === "production_exception_execution:reworks:scrapped_wip",
  );
  assert.ok(scrappedBatch);
  assert.deepEqual(scrappedBatch.preconditionStateRefs, [
    { machineKey: "source.production_exception_execution", stateKey: "APPLIED", phase: "precondition" },
  ]);
  assert.deepEqual(scrappedBatch.resultStateRefs, [
    { machineKey: "fact.production_wip_batch", stateKey: "CANCELLED", phase: "result" },
  ]);
  assert.equal(scrappedBatch.toNodeKey, "scrapped_wip");
  assert.equal(scrappedBatch.factBoundary, "production_wip_batch_and_event");
  assert.deepEqual(scrappedBatch.responsibility.capabilityKeys, ["production.exception.execute"]);
  assert(!steps.some((step) => step.fromNodeKey === "scrapped_wip"));
  assert.match(plan.businessChain.chainDataDigest, /^[0-9a-f]{64}$/u);
  assert.deepEqual(plan.stageOrder, [...MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS]);
  assert.deepEqual(
    plan.stages.map((stage) => stage.key),
    [...MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS],
  );
  assert.equal(plan.cleanup, "retire/forward-only");
  assert.deepEqual(
    Object.fromEntries(
      plan.stages.map((stage) => [
        stage.key,
        {
          mode: stage.applyCapability.mode,
          supportedTargets: stage.applyCapability.supportedTargets,
        },
      ]),
    ),
    {
      core: {
        mode: "registered-targets-read-only",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      baseline: {
        mode: "registered-targets-read-only",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      role: {
        mode: "registered-targets",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      source: {
        mode: "registered-targets",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      task: {
        mode: "registered-targets",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      "purchase-quality": {
        mode: "facts-integrated",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      facts: {
        mode: "registered-targets",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      attachments: {
        mode: "registered-targets",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
      readiness: {
        mode: "registered-targets-read-only",
        supportedTargets: REGISTERED_DATASET_TARGETS,
      },
    },
  );
  assert.deepEqual(Object.keys(MANUAL_ACCEPTANCE_DATASET_STAGE_CAPABILITIES), [
    ...MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS,
  ]);
  for (const stage of plan.stages) {
    assert.deepEqual(
      stage.businessChainScenarioKeys,
      plan.businessChain.stageScenarioKeys[stage.key] || [],
      stage.key,
    );
  }
  assert.deepEqual(plan.runnerContract, {
    serial: true,
    failClosed: true,
    revision: MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT,
    handlerRegistry: "scripts/qa/manual-acceptance-dataset-runner.mjs",
    placeholders: {
      "${TARGET_POLICY_TARGET}": "target.policyTarget",
      "${TARGET_BACKEND_URL}": "target.backendURL",
      "${TARGET_CONFIRMATION}": "targetConfirmation",
      "${TARGET_ATTESTATION_JSON}": "targetAttestation",
    },
  });
  const core = plan.stages.find((stage) => stage.key === "core");
  assert.deepEqual(core.expected, { units: 8, warehouses: 4 });
  assert.equal(core.commands[0].entrypoint, "scripts/seed-core-demo-data.sh");
  assert.equal(core.commands[0].execution, "out-of-band-explicit-only");
  assert.equal(core.commands[0].defaultRunner, false);
  assert.deepEqual(core.commands[0].args, [
    "--references-only",
    "--expected-database",
    "plush_erp_acceptance_20260728_delivery_dev",
    "--confirm",
    "SEED_MANUAL_ACCEPTANCE_CORE_REFERENCES:local-dev:plush_erp_acceptance_20260728_delivery_dev:2026.12.29-v10:20261229-V10",
  ]);
  assert.equal(
    core.targetExecution[CUSTOMER_TRIAL_133_TARGET].seedAllowed,
    false,
  );
  assert.deepEqual(
    core.targetExecution[CUSTOMER_TRIAL_133_TARGET].allowedOperations,
    ["verified", "reused"],
  );
  assert.equal(core.commands[0].remoteSeedAllowed, false);
  assert.equal(core.commands[1].kind, "registered-read-only-verification");
  assert.deepEqual(core.commands[1].supportedTargets, [
    ...REGISTERED_DATASET_TARGETS,
  ]);

  const baseline = plan.stages.find((stage) => stage.key === "baseline");
  assert.equal(baseline.writesBusinessData, false);
  assert.equal(
    baseline.expected.disposableLocal.exactEmptyBusinessBaseline,
    true,
  );
  assert.equal(
    baseline.expected.disposableLocal.exactCountPerBusinessObject,
    0,
  );
  assert.deepEqual(baseline.expected.persistentTargets, {
    exactEmptyBusinessBaseline: false,
    legacyDataPreserved: true,
    currentBatchGuard: "component-exact-create-or-readback",
  });
  assert.deepEqual(baseline.expected.freshRebuiltCustomerTrial133, {
    exactEmptyBusinessBaseline: true,
    databaseRebuildReceiptRequired: true,
    liveZeroCountReadbackRequired: true,
  });
  assert.equal(baseline.expected.units, 8);
  assert.equal(baseline.expected.warehouses, 4);
  assert.deepEqual(
    baseline.expected.businessObjectKinds,
    MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.map(({ key }) => key),
  );
  assert.equal(baseline.commands[0].adminQueriesReadOnly, true);
  assert.deepEqual(Object.fromEntries(MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.filter((p) => p.parent)
    .map((p) => [p.table, p.parent])), {
    production_cost_reviews: "productionOrders", purchase_invoice_checks: "purchaseReceipts",
    sales_order_delivery_changes: "salesOrders", production_packaging_confirmations: "productionOrders",
  });

  const role = plan.stages.find((stage) => stage.key === "role");
  assert.equal(role.expected.formalAccounts.length, 10);
  assert.equal(role.expected.scenarioAccounts.length, 3);
  assert.equal(
    role.targetExecution[CUSTOMER_TRIAL_133_TARGET].seedAllowed,
    false,
  );
  assert.equal(
    role.commands.at(-1).entrypoint,
    "scripts/qa/manual-acceptance-account-scenarios.mjs",
  );
  assert.deepEqual(role.commands.at(-1).supportedTargets, [
    ...REGISTERED_DATASET_TARGETS,
  ]);
  assert.equal(
    role.commands[0].environment.MANUAL_ACCEPTANCE_ACCOUNT_CONFIRM,
    "APPLY_SIMULATED_ACCOUNT_SCENARIOS",
  );
  assert.equal(role.commands.length, 1);
  assert.equal(
    role.commands[0].entrypoint,
    "scripts/qa/manual-acceptance-account-scenarios.mjs",
  );
  assert.doesNotMatch(
    JSON.stringify(role),
    /seed-role-demo-admins|reset-password/u,
  );
  assert.deepEqual(role.commands[0].args, [
    "--apply",
    "--target",
    "${TARGET_POLICY_TARGET}",
    "--data-version",
    "2026.12.29-v10",
    "--run-id",
    "20261229-V10",
    "--backend-url",
    "${TARGET_BACKEND_URL}",
    "--audit-minimum",
    "30",
  ]);

  const source = plan.stages.find((stage) => stage.key === "source");
  assert.equal(source.expected.scale.customers, 60);
  assert.equal(source.expected.scale.products, 20);
  assert.equal(source.expected.scale.salesOrders, 45);
  assert.ok(source.commands[0].args.includes("20261229-V10"));
  assert.equal(
    source.commands[0].args[source.commands[0].args.indexOf("--target") + 1],
    "${TARGET_POLICY_TARGET}",
  );
  assert.equal(
    source.commands[0].args[
      source.commands[0].args.indexOf("--data-version") + 1
    ],
    "2026.12.29-v10",
  );
  assert.equal(source.commands[0].args.includes("--source-report"), false);

  const taskStage = plan.stages.find((stage) => stage.key === "task");
  assert.equal(taskStage.expected.tasks, 810);
  assert.equal(
    taskStage.expected.schedulePolicy.anchorSource,
    "fresh-dataset-apply-reused-on-resume",
  );
  assert.equal(
    taskStage.expected.schedulePolicy.dueSoonOffsetSeconds,
    23 * 60 * 60,
  );
  assert.equal(
    taskStage.commands[0].execution,
    MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT,
  );
  assert.equal(
    taskStage.commands[0].args[
      taskStage.commands[0].args.indexOf("--data-version") + 1
    ],
    "2026.12.29-v10",
  );
  assert.equal(
    taskStage.commands[0].args[
      taskStage.commands[0].args.indexOf("--source-report") + 1
    ],
    "output/qa/manual-acceptance/datasets/${DATA_VERSION}/${TARGET_ALIAS}/source/apply-report.json",
  );
  assert.equal(
    source.commands[0].environment.MANUAL_ACCEPTANCE_SIM_CONFIRM,
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA",
  );
  assert.equal(
    taskStage.commands[0].environment.MANUAL_ACCEPTANCE_TASK_CONFIRM,
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_TASKS",
  );
  assert.equal(
    taskStage.commands[0].environment.MANUAL_ACCEPTANCE_TARGET_CONFIRM,
    source.commands[0].environment.MANUAL_ACCEPTANCE_TARGET_CONFIRM,
  );
  assert.equal(
    taskStage.commands[0].environment.MANUAL_ACCEPTANCE_TARGET_ATTESTATION_JSON,
    source.commands[0].environment.MANUAL_ACCEPTANCE_TARGET_ATTESTATION_JSON,
  );

  const purchaseQuality = plan.stages.find(
    (stage) => stage.key === "purchase-quality",
  );
  assert.equal(purchaseQuality.writesBusinessData, false);
  assert.equal(purchaseQuality.commands[0].delegatedTo, "facts");
  assert.equal(purchaseQuality.commands[0].genericWriterAllowed, false);
  assert.deepEqual(
    purchaseQuality.targetExecution[CUSTOMER_TRIAL_133_TARGET]
      .allowedOperations,
    ["verified", "reused"],
  );
  assert.equal(
    purchaseQuality.commands[0].entrypoint,
    "scripts/qa/manual-acceptance-fact-data.mjs",
  );

  const facts = plan.stages.find((stage) => stage.key === "facts");
  assert.equal(
    facts.commands[0].entrypoint,
    "scripts/qa/manual-acceptance-fact-data.mjs",
  );
  assert.ok(facts.commands[0].args.includes("--apply"));
  assert.ok(facts.commands[0].args.includes("2026.12.29-v10"));
  assert.match(
    facts.commands[0].args[facts.commands[0].args.indexOf("--out") + 1],
    /\/facts$/u,
  );
  assert.equal(facts.commands[0].formalBusinessAPIsOnly, true);
  assert.equal(
    facts.commands[0].environment.MANUAL_ACCEPTANCE_SIM_CONFIRM,
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA",
  );
  assert.equal(facts.commands[1].kind, "source-driven-fact-contract");
  assert.equal(
    facts.commands[1].contract,
    "source-driven-operational-facts-v1",
  );
  assert.equal(facts.commands[1].genericApplyAllowed, false);
  assert.deepEqual(
    new Set(facts.commands[1].requiredChains),
    new Set(plan.businessChain.dataPlan.chains.map((chain) => chain.chainKey)),
  );
  assert(
    facts.commands[1].requiredChains.every(
      (chainKey) => !chainKey.includes("-to-"),
    ),
    "facts stage must consume canonical business chain keys",
  );
  assert.equal(facts.expected.inventoryBudgetRequired, true);

  const attachments = plan.stages.find((stage) => stage.key === "attachments");
  assert.equal(attachments.expected.owners, 7);
  assert.equal(attachments.expected.baseAttachments, 27);
  assert.equal(attachments.expected.imageAttachments, 7);
  assert.equal(attachments.expected.attachments, 34);
  assert.equal(attachments.expected.fixtures.length, 5);
  assert.equal(
    attachments.commands[0].environment.MANUAL_ACCEPTANCE_ATTACHMENT_CONFIRM,
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_ATTACHMENTS",
  );

  const readiness = plan.stages.find((stage) => stage.key === "readiness");
  assert.equal(readiness.writesBusinessData, false);
  assert.deepEqual(readiness.expected, {
    componentDataVersion: "2026.12.29-v10",
    componentSemanticDigest: "${SEMANTIC_DIGEST}",
    queryChecksPassed: true,
    queryEvidenceComplete: false,
    datasetSubstrateVerified: true,
    browserEvidencePending: true,
    browserOnlyNotProvenTargets: 10,
  });
});

test("dataset runner accepts only the exact ten browser-only print gaps", () => {
  const targets = [
    ...Array.from({ length: 41 }, (_, index) => ({
      id: `desktopPages:query-${index + 1}`,
      catalogGroup: "desktopPages",
      dataStatus: "pass",
      browserRequired: true,
    })),
    ...Array.from({ length: 5 }, (_, index) => ({
      id: `printPreviewPages:print-${index + 1}`,
      catalogGroup: "printPreviewPages",
      dataStatus: "not_proven",
      browserRequired: true,
      quantityNotProven: true,
    })),
    ...Array.from({ length: 5 }, (_, index) => ({
      id: `printWorkspacePages:print-${index + 1}`,
      catalogGroup: "printWorkspacePages",
      dataStatus: "not_proven",
      browserRequired: true,
      quantityNotProven: true,
    })),
  ];
  const report = {
    summary: {
      totalTargets: 51,
      passedTargetData: 41,
      failedTargetData: 0,
      notProvenTargetData: 10,
      queryChecksPassed: true,
      queryEvidenceComplete: false,
      manualAcceptanceCompleted: false,
    },
    targets,
  };
  assert.deepEqual(assertManualAcceptanceDatasetReadinessBoundary(report, 1), {
    datasetSubstrateVerified: true,
    browserEvidencePending: true,
    browserOnlyNotProvenTargets: 10,
  });

  const wrongGap = structuredClone(report);
  wrongGap.targets[41].catalogGroup = "desktopPages";
  assert.throws(
    () => assertManualAcceptanceDatasetReadinessBoundary(wrongGap, 1),
    (error) => error?.code === "readiness_component_failed",
  );
  const failedQuery = structuredClone(report);
  failedQuery.summary.failedTargetData = 1;
  assert.throws(
    () => assertManualAcceptanceDatasetReadinessBoundary(failedQuery, 1),
    (error) => error?.code === "readiness_component_failed",
  );
});

test("target capability evaluation accepts both exact targets without broadening target policy", () => {
  const semanticPlan = buildManualAcceptanceSemanticPlan();
  const local = evaluateManualAcceptanceTargetCapabilities(
    semanticPlan,
    LOCAL_DATASET_TARGET,
  );
  assert.equal(local.ready, true);
  assert.deepEqual(local.supportedStages, [
    ...MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS,
  ]);
  assert.deepEqual(local.blockedStages, []);

  const trial = evaluateManualAcceptanceTargetCapabilities(
    semanticPlan,
    CUSTOMER_TRIAL_133_TARGET,
  );
  assert.equal(trial.ready, true);
  assert.deepEqual(trial.supportedStages, [
    ...MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS,
  ]);
  assert.deepEqual(trial.blockedStages, []);
});

test("customer-trial database rebuild proof is exact, redacted, and runtime-bound", () => {
  const attestation = trialAttestation();
  const plan = buildManualAcceptanceDatasetTargetPlan({
    targetAlias: CUSTOMER_TRIAL_133_TARGET,
    targetAttestation: attestation,
    generatedAt: GENERATED_AT,
  });
  const receipt = trialDatabaseRebuildReceipt(attestation);
  const proof = buildManualAcceptanceDatabaseRebuildProof({
    receiptRaw: `${JSON.stringify(receipt, null, 2)}\n`,
    target: plan.target,
    targetAttestation: attestation,
  });
  assert.equal(
    proof.contract,
    MANUAL_ACCEPTANCE_DATABASE_REBUILD_PROOF_CONTRACT,
  );
  assert.equal(proof.databaseName, plan.target.databaseName);
  assert.equal(proof.release, attestation.release);
  assert.equal(proof.migration, attestation.migration);
  assert.notEqual(proof.systemIdentifierBefore, proof.systemIdentifierAfter);
  assert.match(proof.receiptSha256, /^[0-9a-f]{64}$/u);
  assert.equal(JSON.stringify(proof).includes("backupAlias"), false);

  assert.throws(
    () =>
      buildManualAcceptanceDatabaseRebuildProof({
        receiptRaw: JSON.stringify(
          trialDatabaseRebuildReceipt(attestation, {
            gitSha: "f".repeat(40),
          }),
        ),
        target: plan.target,
        targetAttestation: attestation,
      }),
    /database rebuild receipt is invalid/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceDatabaseRebuildProof({
        receiptRaw: JSON.stringify(
          trialDatabaseRebuildReceipt(attestation, {
            database: {
              ...receipt.database,
              systemIdentifierAfter: receipt.database.systemIdentifierBefore,
            },
          }),
        ),
        target: plan.target,
        targetAttestation: attestation,
      }),
    /database rebuild receipt is invalid/u,
  );
});

test("customer-trial fresh baseline requires both rebuild proof and live zero readback", async () => {
  const attestation = trialAttestation();
  const plan = buildManualAcceptanceDatasetTargetPlan({
    targetAlias: CUSTOMER_TRIAL_133_TARGET,
    targetAttestation: attestation,
    generatedAt: GENERATED_AT,
  });
  const proof = buildManualAcceptanceDatabaseRebuildProof({
    receiptRaw: JSON.stringify(trialDatabaseRebuildReceipt(attestation)),
    target: plan.target,
    targetAttestation: attestation,
  });
  const context = (stage, databaseRebuildProof) => ({
    mode: "apply",
    target: structuredClone(plan.target),
    dataVersion: plan.dataVersion,
    dateAnchorUtc: plan.semanticPlan.dateAnchorUtc,
    taskScheduleAnchorUtc: GENERATED_AT,
    semanticDigest: plan.semanticDigest,
    semanticPlan: structuredClone(plan.semanticPlan),
    stage: structuredClone(stage),
    targetConfirmation: plan.target.expectedConfirmation,
    targetAttestation: structuredClone(attestation),
    databaseRebuildProof: databaseRebuildProof
      ? structuredClone(databaseRebuildProof)
      : null,
    completedStages: [],
  });
  const runBaseline = async ({
    databaseRebuildProof,
    fetchImpl,
    outputRoot,
  }) => {
    const runner = createManualAcceptanceDatasetStageRunner({
      outputRoot,
      fetchImpl,
      credentials: {
        adminPassword: "admin-password",
        rolePassword: "12345678",
      },
      components: {
        core: async (invocation) => ({
          operation: "verified",
          report: trialCoreComponentReport(invocation),
        }),
      },
    });
    await runner(context(plan.semanticPlan.stages[0], databaseRebuildProof));
    return runner(context(plan.semanticPlan.stages[1], databaseRebuildProof));
  };

  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-trial-fresh-baseline-"),
  );
  const persistentRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-trial-persistent-baseline-"),
  );
  const dirtyRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-trial-dirty-baseline-"),
  );
  try {
    const live = trialBaselineFetch();
    const result = await runBaseline({
      databaseRebuildProof: proof,
      fetchImpl: live.fetchImpl,
      outputRoot,
    });
    const freshReport = JSON.parse(
      await fs.readFile(result.references.runner.reportPath, "utf8"),
    );
    assert.equal(
      freshReport.contract,
      "manual-acceptance-empty-baseline-report-v1",
    );
    assert.deepEqual(freshReport.databaseRebuildProof, proof);
    assert.equal(freshReport.summary.exactEmptyBusinessBaseline, true);
    assert.equal(
      live.requests.filter((method) => method === "list_shipments").length,
      1,
    );

    const persistent = await runBaseline({
      databaseRebuildProof: null,
      fetchImpl: async () => {
        throw new Error("persistent target baseline must not probe for zero");
      },
      outputRoot: persistentRoot,
    });
    const persistentReport = JSON.parse(
      await fs.readFile(persistent.references.runner.reportPath, "utf8"),
    );
    assert.equal(
      persistentReport.contract,
      "manual-acceptance-persistent-baseline-report-v1",
    );
    assert.equal(persistentReport.summary.exactEmptyBusinessBaseline, false);

    const dirty = trialBaselineFetch("shipments");
    await assert.rejects(
      () =>
        runBaseline({
          databaseRebuildProof: proof,
          fetchImpl: dirty.fetchImpl,
          outputRoot: dirtyRoot,
        }),
      (error) =>
        error?.code === "empty_baseline_not_empty" &&
        error?.details?.objectKey === "shipments",
    );
  } finally {
    await Promise.all(
      [outputRoot, persistentRoot, dirtyRoot].map((directory) =>
        fs.rm(directory, { recursive: true, force: true }),
      ),
    );
  }
});

test("customer-trial resume rejects a different database generation before any stage", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-trial-rebuild-proof-resume-"),
  );
  const attestation = trialAttestation();
  const plan = buildManualAcceptanceDatasetTargetPlan({
    targetAlias: CUSTOMER_TRIAL_133_TARGET,
    targetAttestation: attestation,
    generatedAt: GENERATED_AT,
  });
  const binding = {
    confirmation: plan.target.expectedConfirmation,
    targetAttestation: attestation,
    databaseRebuildReceiptPath: "/test/database-rebuild-receipt.json",
  };
  const firstReceiptRaw = JSON.stringify(
    trialDatabaseRebuildReceipt(attestation),
  );
  try {
    const first = await applyManualAcceptanceDataset(
      plan,
      binding,
      runnerDeps({
        outputRoot,
        readDatabaseRebuildReceipt: async () => firstReceiptRaw,
      }),
    );
    assert.equal(first.ok, true);
    const secondOperationId = "223e4567-e89b-42d3-a456-426614174000";
    const secondReceipt = trialDatabaseRebuildReceipt(attestation, {
      operationId: secondOperationId,
      database: {
        ...trialDatabaseRebuildReceipt(attestation).database,
        previousDataAlias: `rollback-${attestation.release.slice(0, 12)}-${secondOperationId.slice(0, 8)}`,
        systemIdentifierBefore: "7675963039852556329",
        systemIdentifierAfter: "7675963039852556330",
      },
    });
    let stageCalls = 0;
    await assert.rejects(
      () =>
        applyManualAcceptanceDataset(
          plan,
          {
            ...binding,
            resumeReportPath: first.applyReportPath,
          },
          runnerDeps({
            outputRoot,
            readDatabaseRebuildReceipt: async () =>
              JSON.stringify(secondReceipt),
            onCall() {
              stageCalls += 1;
            },
          }),
        ),
      /database rebuild proof does not match/u,
    );
    assert.equal(stageCalls, 0);
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("CLI defaults to a two-target dry-run and rejects implicit or production apply", async () => {
  assert.deepEqual(parseManualAcceptanceDatasetArgs([]), {
    apply: false,
    help: false,
    dataVersion: "2026.12.29-v10",
    runId: "20261229-V10",
    target: "",
    backendURL: "",
    databaseName: "",
    confirmation: "",
    targetAttestation: "",
    databaseRebuildReceiptPath: "",
    resumeReportPath: "",
    chainKey: "",
    sourceScaleProfile: "acceptance",
  });
  assert.equal(
    parseManualAcceptanceDatasetArgs(["--chain", "delivery_to_settlement"])
      .chainKey,
    "delivery_to_settlement",
  );
  assert.throws(
    () =>
      parseManualAcceptanceDatasetArgs([
        "--apply",
        "--chain",
        "delivery_to_settlement",
      ]),
    /read-only plan filter/u,
  );
  assert.throws(
    () => parseManualAcceptanceDatasetArgs(["--apply"]),
    /requires explicit --target/u,
  );
  assert.throws(
    () =>
      parseManualAcceptanceDatasetArgs(["--apply", "--target", "production"]),
    /unsupported target production/u,
  );
  assert.throws(
    () => parseManualAcceptanceDatasetArgs(["--target", "local"]),
    /only valid with --apply/u,
  );
  assert.throws(
    () =>
      parseManualAcceptanceDatasetArgs([
        ...localApplyArgs(),
        "--database-rebuild-receipt",
        "/tmp/rebuild.json",
      ]),
    /only valid for customer-trial-133/u,
  );
  assert.equal(
    parseManualAcceptanceDatasetArgs([
      "--apply",
      "--target",
      CUSTOMER_TRIAL_133_TARGET,
      "--database-rebuild-receipt",
      "/tmp/rebuild.json",
    ]).databaseRebuildReceiptPath,
    "/tmp/rebuild.json",
  );
  assert.equal(
    parseManualAcceptanceDatasetArgs([
      "--data-version",
      "2026.12.29-v10",
      "--run-id",
      "20261229-V10",
    ]).runId,
    "20261229-V10",
  );
  assert.throws(
    () =>
      parseManualAcceptanceDatasetArgs([
        "--data-version",
        "2026.12.29-v10",
        "--run-id",
        "20260716-V4",
      ]),
    /runId must be 20261229-V10/u,
  );
  assert.throws(
    () => parseManualAcceptanceDatasetArgs(["--apply", "--target", "local"]),
    /requires explicit --backend-url and --database-name/u,
  );
  assert.throws(
    () =>
      parseManualAcceptanceDatasetArgs([
        "--apply",
        "--target",
        "local",
        "--backend-url",
        "http://127.0.0.1:8300",
        "--database-name",
        LOCAL_APPLY_DATABASE,
        "--confirm",
        "not-used",
      ]),
    /refuses port 8300/u,
  );

  let runnerCalls = 0;
  const result = await runManualAcceptanceDatasetCli([], {
    now: () => new Date(GENERATED_AT),
    runStage: async () => {
      runnerCalls += 1;
    },
  });
  assert.equal(result.exitCode, 0);
  assert.equal(result.plan.targets.length, 2);
  assert.equal(result.plan.writesBackend, false);
  assert.equal(runnerCalls, 0);
  assert.equal(
    JSON.parse(result.text).semanticDigest,
    result.plan.semanticDigest,
  );

  const selected = await runManualAcceptanceDatasetCli([
    "--chain",
    "delivery_to_settlement",
  ]);
  assert.equal(
    selected.plan.selectedBusinessChain.chain.chainKey,
    "delivery_to_settlement",
  );
  assert.equal(selected.plan.selectedBusinessChain.chain.scenarios.length, 6);
});

test("an executable plan records strict stage receipts serially", async () => {
  const plan = localApplyPlan();
  const calls = [];
  let elapsed = -10;
  const report = await applyManualAcceptanceDataset(
    plan,
    localApplyBinding(plan),
    runnerDeps({
      now: () => new Date("2026-07-15T03:04:05.000Z"),
      monotonicNow: () => {
        elapsed += 10;
        return elapsed;
      },
      onCall(stageKey, invocation) {
        assert.equal(invocation.targetAdapter.alias, "local");
        assert.equal(invocation.businessInput.dataVersion, "2026.12.29-v10");
        assert.equal(
          invocation.businessInput.dateAnchorUtc,
          "2026-12-29T12:00:00.000Z",
        );
        calls.push(stageKey);
      },
    }),
  );

  assert.equal(report.ok, true);
  assert.equal(report.failedStage, null);
  assert.equal(report.generatedAt, "2026-07-15T03:04:05.000Z");
  assert.equal(report.startedAt, report.generatedAt);
  assert.equal(report.completedAt, report.generatedAt);
  assert.equal(report.durationMs, 190);
  assert.equal(report.cleanup, "retire/forward-only");
  assert.equal(report.chainDataDigest, plan.chainDataDigest);
  assert.equal(report.chainVerificationDigest, plan.chainVerificationDigest);
  assert.deepEqual(
    report.definitionSnapshot,
    plan.businessChainContract.definitionSnapshot,
  );
  assert.notEqual(
    report.definitionSnapshot,
    plan.businessChainContract.definitionSnapshot,
  );
  assert.equal(
    report.businessChainContract,
    plan.businessChainContract.contract,
  );
  assert.equal(report.freshEmptyBaseline.status, "completed");
  assert.equal(report.freshEmptyBaseline.operation, "verified");
  assert.equal(report.freshEmptyBaseline.summary.records, 1);
  assert.match(report.freshEmptyBaseline.componentDigest, /^[0-9a-f]{64}$/u);
  assert.deepEqual(
    calls,
    MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.filter(
      (stageKey) => stageKey !== "purchase-quality",
    ),
  );
  assert.ok(report.stages.every((stage) => stage.status === "completed"));
  assert.ok(
    report.stages.every(
      (stage) =>
        stage.startedAt === report.generatedAt &&
        stage.completedAt === report.generatedAt &&
        stage.durationMs === 10,
    ),
  );
  assert.ok(
    report.stages.every((stage) =>
      Array.isArray(stage.businessChainScenarioKeys),
    ),
  );
  assert.ok(
    report.stages.every(
      (stage) =>
        stage.stageKey === stage.key &&
        stage.dataVersion === plan.dataVersion &&
        stage.semanticDigest === plan.semanticDigest,
    ),
  );
  assert.equal(report.stages.at(-1).operation, "verified");
  assert.ok(
    report.stages.every(
      (stage) =>
        stage.references.runner.revision ===
          MANUAL_ACCEPTANCE_DATASET_RUNNER_CONTRACT &&
        /^[0-9a-f]{64}$/u.test(stage.references.runner.componentDigest) &&
        Boolean(stage.references.runner.reportPath),
    ),
  );
  assert.equal(
    report.stages.findIndex((stage) => stage.key === "purchase-quality"),
    report.stages.findIndex((stage) => stage.key === "facts") + 1,
  );
  assert.equal(
    report.stages.find((stage) => stage.key === "purchase-quality").summary
      .purchaseReceipts,
    54,
  );
  assert.equal(
    report.semanticDigest,
    digestManualAcceptanceSemanticPlan(plan.semanticPlan),
  );
});

test("same target apply is atomically serialized before any runner and resumes after the owner releases", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-apply-lock-concurrency-"),
  );
  let signalFirstRunner;
  const firstRunnerStarted = new Promise((resolve) => {
    signalFirstRunner = resolve;
  });
  let releaseFirstRunner;
  const firstRunnerRelease = new Promise((resolve) => {
    releaseFirstRunner = resolve;
  });
  let firstApply;
  try {
    const plan = localApplyPlan();
    firstApply = applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({
        outputRoot,
        override: {
          async core(invocation) {
            signalFirstRunner();
            await firstRunnerRelease;
            return {
              operation: "verified",
              report: durableComponentReport({
                stageKey: "core",
                ...invocation,
              }),
            };
          },
        },
      }),
    );
    await firstRunnerStarted;

    const lockPath = manualAcceptanceDatasetApplyLockPath({
      outputRoot,
      dataVersion: plan.dataVersion,
      targetAlias: plan.target.alias,
    });
    assert.equal(path.basename(lockPath), ".apply.lock");
    const lockOwner = JSON.parse(await fs.readFile(lockPath, "utf8"));
    assert.deepEqual(Object.keys(lockOwner).sort(), [
      "acquiredAt",
      "contract",
      "dataVersion",
      "datasetKey",
      "lockId",
      "operation",
      "pid",
      "policyTarget",
      "runId",
      "targetAlias",
    ]);
    assert.equal(
      lockOwner.contract,
      MANUAL_ACCEPTANCE_DATASET_APPLY_LOCK_CONTRACT,
    );
    assert.equal(lockOwner.operation, "fresh");
    assert.equal(lockOwner.targetAlias, plan.target.alias);
    assert.equal(lockOwner.dataVersion, plan.dataVersion);
    assert.equal(lockOwner.runId, plan.runId);
    assert.equal((await fs.stat(lockPath)).mode & 0o777, 0o600);
    const serializedLock = JSON.stringify(lockOwner);
    for (const forbidden of [
      "role-password",
      "admin-password",
      "Authorization",
      "token",
      plan.target.backendURL,
      plan.target.databaseName,
    ]) {
      assert.equal(serializedLock.includes(forbidden), false);
    }

    let competingRunnerCalls = 0;
    await assert.rejects(
      () =>
        applyManualAcceptanceDataset(
          plan,
          localApplyBinding(plan),
          durableRunnerDeps({
            outputRoot,
            onCall() {
              competingRunnerCalls += 1;
            },
          }),
        ),
      (error) =>
        error?.code === "dataset_apply_lock_held" &&
        error?.details?.lockPath === lockPath &&
        error?.details?.owner?.lockId === lockOwner.lockId &&
        /no runner or RPC was started.*Do not delete.*renaming/su.test(
          error.message,
        ),
    );
    assert.equal(competingRunnerCalls, 0);

    releaseFirstRunner();
    const completed = await firstApply;
    assert.equal(completed.ok, true);
    await assert.rejects(() => fs.readFile(lockPath, "utf8"), {
      code: "ENOENT",
    });

    let resumedRunnerCalls = 0;
    const resumed = await applyManualAcceptanceDataset(
      plan,
      {
        ...localApplyBinding(plan),
        resumeReportPath: completed.applyReportPath,
      },
      durableRunnerDeps({
        outputRoot,
        onCall() {
          resumedRunnerCalls += 1;
        },
      }),
    );
    assert.equal(resumed.ok, true);
    assert.ok(resumedRunnerCalls > 0);
    await assert.rejects(() => fs.readFile(lockPath, "utf8"), {
      code: "ENOENT",
    });
  } finally {
    releaseFirstRunner?.();
    await firstApply?.catch(() => {});
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("a crash-stale lock stays fail-closed until an operator archives the exact lock", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-apply-lock-stale-"),
  );
  try {
    const plan = localApplyPlan();
    const lockPath = manualAcceptanceDatasetApplyLockPath({
      outputRoot,
      dataVersion: plan.dataVersion,
      targetAlias: plan.target.alias,
    });
    const staleOwner = {
      contract: MANUAL_ACCEPTANCE_DATASET_APPLY_LOCK_CONTRACT,
      lockId: "11111111-1111-4111-8111-111111111111",
      pid: 999999,
      acquiredAt: "2026-07-16T01:02:03.000Z",
      datasetKey: plan.datasetKey,
      dataVersion: plan.dataVersion,
      runId: plan.runId,
      targetAlias: plan.target.alias,
      policyTarget: plan.target.policyTarget,
      operation: "fresh",
    };
    await fs.mkdir(path.dirname(lockPath), { recursive: true });
    await fs.writeFile(lockPath, `${JSON.stringify(staleOwner, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    const original = await fs.readFile(lockPath, "utf8");
    let runnerCalls = 0;
    let recoveryPath = "";
    await assert.rejects(
      () =>
        applyManualAcceptanceDataset(
          plan,
          localApplyBinding(plan),
          durableRunnerDeps({
            outputRoot,
            onCall() {
              runnerCalls += 1;
            },
          }),
        ),
      (error) => {
        recoveryPath = error?.details?.recoveryArchivePath || "";
        return (
          error?.code === "dataset_apply_lock_held" &&
          error?.details?.owner?.lockId === staleOwner.lockId &&
          recoveryPath === `${lockPath}.stale-${staleOwner.lockId}`
        );
      },
    );
    assert.equal(runnerCalls, 0);
    assert.equal(await fs.readFile(lockPath, "utf8"), original);

    await fs.rename(lockPath, recoveryPath);
    const recovered = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({ outputRoot }),
    );
    assert.equal(recovered.ok, true);
    assert.equal(await fs.readFile(recoveryPath, "utf8"), original);
    await assert.rejects(() => fs.readFile(lockPath, "utf8"), {
      code: "ENOENT",
    });
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("finally never removes a lock whose owner token was replaced", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-apply-lock-owner-"),
  );
  try {
    const plan = localApplyPlan();
    const lockPath = manualAcceptanceDatasetApplyLockPath({
      outputRoot,
      dataVersion: plan.dataVersion,
      targetAlias: plan.target.alias,
    });
    const replacementOwner = {
      contract: MANUAL_ACCEPTANCE_DATASET_APPLY_LOCK_CONTRACT,
      lockId: "22222222-2222-4222-8222-222222222222",
      pid: process.pid,
      acquiredAt: "2026-07-16T02:03:04.000Z",
      datasetKey: plan.datasetKey,
      dataVersion: plan.dataVersion,
      runId: plan.runId,
      targetAlias: plan.target.alias,
      policyTarget: plan.target.policyTarget,
      operation: "resume",
    };
    const report = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({
        outputRoot,
        override: {
          async readiness(invocation) {
            await fs.writeFile(
              lockPath,
              `${JSON.stringify(replacementOwner, null, 2)}\n`,
              "utf8",
            );
            return {
              operation: "verified",
              report: durableComponentReport({
                stageKey: "readiness",
                ...invocation,
              }),
            };
          },
        },
      }),
    );
    assert.equal(report.ok, true);
    assert.deepEqual(
      JSON.parse(await fs.readFile(lockPath, "utf8")),
      replacementOwner,
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("canonical apply report refreshes a legacy receipt once, then safely reuses unchanged mutations", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-resume-success-"),
  );
  try {
    const plan = localApplyPlan();
    const firstCalls = [];
    const first = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({
        outputRoot,
        onCall(stageKey) {
          firstCalls.push(stageKey);
        },
      }),
    );
    const expectedApplyReportPath = manualAcceptanceDatasetApplyReportPath({
      outputRoot,
      dataVersion: plan.dataVersion,
      targetAlias: plan.target.alias,
    });
    assert.equal(
      first.contract,
      MANUAL_ACCEPTANCE_DATASET_APPLY_REPORT_CONTRACT,
    );
    assert.equal(first.applyReportPath, expectedApplyReportPath);
    assert.equal(first.resume.requested, false);
    assert.equal(first.taskSchedule.anchorUtc, GENERATED_AT);
    assert.equal(first.freshEmptyBaseline.origin, "fresh_empty_baseline");
    assert.deepEqual(
      JSON.parse(await fs.readFile(expectedApplyReportPath, "utf8")),
      first,
    );
    assert.deepEqual(
      firstCalls,
      MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.filter(
        (stageKey) => stageKey !== "purchase-quality",
      ),
    );

    const legacyV10 = structuredClone(first);
    for (const stage of legacyV10.stages) {
      delete stage.references.runner.logicFingerprintContract;
      delete stage.references.runner.logicFingerprint;
    }
    await fs.writeFile(
      expectedApplyReportPath,
      `${JSON.stringify(legacyV10, null, 2)}\n`,
      "utf8",
    );

    const replayCalls = [];
    const replay = await applyManualAcceptanceDataset(
      plan,
      {
        ...localApplyBinding(plan),
        resumeReportPath: expectedApplyReportPath,
      },
      durableRunnerDeps({
        outputRoot,
        now: "2026-07-20T01:02:03.000Z",
        onCall(stageKey) {
          replayCalls.push(stageKey);
        },
      }),
    );
    assert.equal(replay.ok, true);
    assert.equal(replay.generatedAt, "2026-07-20T01:02:03.000Z");
    assert.deepEqual(replay.taskSchedule, first.taskSchedule);
    assert.equal(replay.resume.requested, true);
    assert.equal(replay.resume.priorSucceeded, true);
    assert.deepEqual(
      replay.resume.legacyFingerprintRefreshedStages,
      MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.filter(
        (stageKey) => stageKey !== "readiness",
      ),
    );
    assert.deepEqual(replayCalls, firstCalls);
    assert.equal(
      replay.stages.find((stage) => stage.key === "core").operation,
      "verified",
    );
    assert.ok(
      replay.stages
        .filter((stage) => !["core", "readiness"].includes(stage.key))
        .every((stage) => stage.operation !== "reused"),
    );
    assert.equal(replay.stages.at(-1).operation, "verified");

    const stableReplayCalls = [];
    const stableReplay = await applyManualAcceptanceDataset(
      plan,
      {
        ...localApplyBinding(plan),
        resumeReportPath: expectedApplyReportPath,
      },
      durableRunnerDeps({
        outputRoot,
        now: "2026-07-20T02:03:04.000Z",
        onCall(stageKey) {
          stableReplayCalls.push(stageKey);
        },
      }),
    );
    assert.deepEqual(stableReplay.resume.legacyFingerprintRefreshedStages, []);
    assert.deepEqual(stableReplayCalls, ["core", "readiness"]);
    assert.ok(
      stableReplay.stages
        .filter((stage) => !["core", "readiness"].includes(stage.key))
        .every((stage) => stage.operation === "reused"),
    );
    assert.equal(
      stableReplay.freshEmptyBaseline.origin,
      "validated_resume_receipt",
    );
    assert.equal(stableReplay.freshEmptyBaseline.operation, "reused");

    const tampered = structuredClone(stableReplay);
    tampered.taskSchedule.anchorUnix += 1;
    await fs.writeFile(
      expectedApplyReportPath,
      `${JSON.stringify(tampered, null, 2)}\n`,
      "utf8",
    );
    let tamperCalls = 0;
    await assert.rejects(
      () =>
        applyManualAcceptanceDataset(
          plan,
          {
            ...localApplyBinding(plan),
            resumeReportPath: expectedApplyReportPath,
          },
          durableRunnerDeps({
            outputRoot,
            onCall() {
              tamperCalls += 1;
            },
          }),
        ),
      /task schedule does not match its controlled anchor/u,
    );
    assert.equal(tamperCalls, 0);
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("resume reruns only a changed stage and its registered dependents", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-stage-logic-refresh-"),
  );
  try {
    const plan = localApplyPlan();
    const currentFingerprints = stageLogicFingerprints();
    const first = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({
        outputRoot,
        stageLogicFingerprints: currentFingerprints,
      }),
    );
    const changedFingerprints = stageLogicFingerprints({
      facts: "f".repeat(64),
    });
    const calls = [];
    const resumed = await applyManualAcceptanceDataset(
      plan,
      {
        ...localApplyBinding(plan),
        resumeReportPath: first.applyReportPath,
      },
      durableRunnerDeps({
        outputRoot,
        stageLogicFingerprints: changedFingerprints,
        onCall: (stageKey) => calls.push(stageKey),
      }),
    );

    assert.equal(resumed.ok, true);
    assert.deepEqual(resumed.resume.logicChangedStages, ["facts"]);
    assert.deepEqual(resumed.resume.dependencyRefreshedStages, [
      "purchase-quality",
      "attachments",
    ]);
    assert.deepEqual(resumed.resume.refreshedStages, [
      "facts",
      "purchase-quality",
      "attachments",
      "readiness",
    ]);
    assert.deepEqual(resumed.resume.reusedStages, [
      "baseline",
      "role",
      "source",
      "task",
    ]);
    assert.deepEqual(calls, ["core", "facts", "attachments", "readiness"]);
    assert.equal(
      resumed.stages.find((stage) => stage.key === "facts").operation,
      "applied",
    );
    assert.ok(
      resumed.stages
        .filter((stage) =>
          ["baseline", "role", "source", "task"].includes(stage.key),
        )
        .every((stage) => stage.operation === "reused"),
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("release-only changes reuse data stages while migration changes refresh them", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-release-aware-resume-"),
  );
  const fingerprints = stageLogicFingerprints();
  const overrides = {
    core: async (invocation) => ({
      operation: "verified",
      report: trialCoreComponentReport(invocation),
    }),
    baseline: async (invocation) => ({
      operation: "verified",
      report: trialPersistentBaselineComponentReport(invocation),
    }),
  };
  try {
    const firstAttestation = trialAttestation("1".repeat(40));
    const firstPlan = buildManualAcceptanceDatasetTargetPlan({
      targetAlias: CUSTOMER_TRIAL_133_TARGET,
      targetAttestation: firstAttestation,
      generatedAt: GENERATED_AT,
    });
    const first = await applyManualAcceptanceDataset(
      firstPlan,
      {
        confirmation: firstPlan.target.expectedConfirmation,
        targetAttestation: firstAttestation,
      },
      runnerDeps({
        outputRoot,
        override: overrides,
        stageLogicFingerprints: fingerprints,
      }),
    );
    assert.equal(
      first.ok,
      true,
      JSON.stringify({ failedStage: first.failedStage, stages: first.stages }),
    );

    const releaseAttestation = trialAttestation("2".repeat(40));
    const releasePlan = buildManualAcceptanceDatasetTargetPlan({
      targetAlias: CUSTOMER_TRIAL_133_TARGET,
      targetAttestation: releaseAttestation,
      generatedAt: GENERATED_AT,
    });
    const releaseCalls = [];
    const releaseReplay = await applyManualAcceptanceDataset(
      releasePlan,
      {
        confirmation: releasePlan.target.expectedConfirmation,
        targetAttestation: releaseAttestation,
        resumeReportPath: first.applyReportPath,
      },
      runnerDeps({
        outputRoot,
        override: overrides,
        stageLogicFingerprints: fingerprints,
        onCall: (stageKey) => releaseCalls.push(stageKey),
      }),
    );
    assert.equal(releaseReplay.ok, true);
    assert.deepEqual(releaseReplay.resume.targetAttestationChange, {
      releaseChanged: true,
      migrationChanged: false,
    });
    assert.deepEqual(releaseCalls, ["core", "readiness"]);
    assert.deepEqual(releaseReplay.resume.refreshedStages, ["readiness"]);
    assert.ok(
      releaseReplay.stages
        .filter((stage) => !["core", "readiness"].includes(stage.key))
        .every((stage) => stage.operation === "reused"),
    );

    const migrationAttestation = trialAttestation(
      "3".repeat(40),
      "20260928112233",
    );
    const migrationPlan = buildManualAcceptanceDatasetTargetPlan({
      targetAlias: CUSTOMER_TRIAL_133_TARGET,
      targetAttestation: migrationAttestation,
      generatedAt: GENERATED_AT,
    });
    const migrationCalls = [];
    const migrationReplay = await applyManualAcceptanceDataset(
      migrationPlan,
      {
        confirmation: migrationPlan.target.expectedConfirmation,
        targetAttestation: migrationAttestation,
        resumeReportPath: releaseReplay.applyReportPath,
      },
      runnerDeps({
        outputRoot,
        override: overrides,
        stageLogicFingerprints: fingerprints,
        onCall: (stageKey) => migrationCalls.push(stageKey),
      }),
    );
    assert.equal(migrationReplay.ok, true);
    assert.deepEqual(migrationReplay.resume.targetAttestationChange, {
      releaseChanged: true,
      migrationChanged: true,
    });
    assert.deepEqual(migrationReplay.resume.reusedStages, []);
    assert.deepEqual(
      migrationReplay.resume.refreshedStages,
      MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.slice(1),
    );
    assert.deepEqual(
      migrationCalls,
      MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.filter(
        (stageKey) => stageKey !== "purchase-quality",
      ),
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("dataset adopts a task schedule recovered from the persisted exact batch", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-task-schedule-recovery-"),
  );
  try {
    const plan = localApplyPlan();
    const requestedSchedule = buildManualAcceptanceTaskSchedule(
      Math.floor(Date.parse(GENERATED_AT) / 1000),
    );
    const persistedSchedule = buildManualAcceptanceTaskSchedule(
      requestedSchedule.anchorUnix - 29 * 60,
    );
    const observedAnchors = new Map();
    const report = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({
        outputRoot,
        onCall(stageKey, invocation) {
          observedAnchors.set(
            stageKey,
            invocation.businessInput.taskScheduleAnchorUtc,
          );
        },
        override: {
          async task(invocation) {
            const component = durableComponentReport({
              stageKey: "task",
              ...invocation,
            });
            component.schedule = persistedSchedule;
            component.scheduleBinding = {
              contract: "manual-acceptance-task-schedule-binding-v1",
              source: "persisted_batch_readback",
              requestedAnchorUtc: requestedSchedule.anchorUtc,
              effectiveAnchorUtc: persistedSchedule.anchorUtc,
              persistedTaskCount: 180,
            };
            return { operation: "applied", report: component };
          },
        },
      }),
    );

    assert.equal(report.ok, true);
    assert.deepEqual(report.taskSchedule, persistedSchedule);
    assert.equal(observedAnchors.get("task"), requestedSchedule.anchorUtc);
    for (const stageKey of [
      "facts",
      "purchase-quality",
      "attachments",
      "readiness",
    ]) {
      if (observedAnchors.has(stageKey)) {
        assert.equal(
          observedAnchors.get(stageKey),
          persistedSchedule.anchorUtc,
        );
      }
    }
    assert.deepEqual(
      report.stages.find((stage) => stage.key === "task").references.component
        .taskSchedule,
      persistedSchedule,
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("failed apply report resumes only after its completed contiguous prefix", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-resume-failed-"),
  );
  try {
    const plan = localApplyPlan();
    const failed = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({
        outputRoot,
        override: {
          task() {
            throw new Error("simulated task interruption");
          },
        },
      }),
    );
    assert.equal(failed.ok, false);
    assert.equal(failed.failedStage, "task");
    const applyReportPath = failed.applyReportPath;
    assert.deepEqual(
      JSON.parse(await fs.readFile(applyReportPath, "utf8")),
      failed,
    );

    const resumedCalls = [];
    const resumed = await applyManualAcceptanceDataset(
      plan,
      { ...localApplyBinding(plan), resumeReportPath: applyReportPath },
      durableRunnerDeps({
        outputRoot,
        onCall(stageKey) {
          resumedCalls.push(stageKey);
        },
      }),
    );
    assert.equal(resumed.ok, true);
    assert.equal(resumed.resume.priorFailedStage, "task");
    assert.deepEqual(resumed.resume.reusedStages, [
      "baseline",
      "role",
      "source",
    ]);
    assert.deepEqual(resumedCalls, [
      "core",
      "task",
      "facts",
      "attachments",
      "readiness",
    ]);
    assert.deepEqual(
      resumed.stages.slice(1, 4).map((stage) => stage.operation),
      ["reused", "reused", "reused"],
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("interrupted refresh keeps an atomic running checkpoint and resumes its verified prefix", async () => {
  const outputRoot = await fs.mkdtemp(path.join(os.tmpdir(), "plush-dataset-running-checkpoint-"));
  try {
    const plan = localApplyPlan();
    const first = await applyManualAcceptanceDataset(plan, localApplyBinding(plan), durableRunnerDeps({ outputRoot }));
    const fingerprints = resolveManualAcceptanceDatasetStageLogicFingerprints();
    fingerprints.set("facts", "f".repeat(64));
    let interruptedCheckpoint;
    const failed = await applyManualAcceptanceDataset(
      plan,
      { ...localApplyBinding(plan), resumeReportPath: first.applyReportPath },
      durableRunnerDeps({
        outputRoot, stageLogicFingerprints: fingerprints,
        override: {
          facts(invocation) {
            return { operation: "applied", report: {
              ...durableComponentReport({ stageKey: "facts", configRevision: "local-config-v5", ...invocation }),
              refreshedEvidence: true,
            } };
          },
          async readiness() {
            interruptedCheckpoint = await fs.readFile(first.applyReportPath, "utf8");
            throw new Error("interrupt after a refreshed component replaced its receipt");
          },
        },
      }),
    );
    assert.equal(failed.failedStage, "readiness");
    const checkpoint = JSON.parse(interruptedCheckpoint);
    assert.equal(checkpoint.ok, false);
    assert.equal(checkpoint.failedStage, null);
    assert.equal(checkpoint.stages.at(-1).status, "running");
    assert(checkpoint.stages.slice(0, -1).every((stage) => stage.status === "completed"));
    await fs.writeFile(first.applyReportPath, interruptedCheckpoint);
    const calls = [];
    const resumed = await applyManualAcceptanceDataset(
      plan,
      { ...localApplyBinding(plan), resumeReportPath: first.applyReportPath },
      durableRunnerDeps({ outputRoot, stageLogicFingerprints: fingerprints, onCall: (key) => calls.push(key) }),
    );
    assert.equal(resumed.ok, true);
    assert.equal(resumed.resume.priorInterruptedStage, "readiness");
    assert.equal(resumed.resume.priorFailedStage, null);
    assert.deepEqual(calls, ["core", "readiness"]);
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("resume reconciles a valid role receipt missing the current contract operator", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-role-profile-"),
  );
  try {
    const plan = localApplyPlan();
    const failed = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({
        outputRoot,
        override: {
          role(invocation) {
            const report = fakeComponentReport({
              stageKey: "role",
              ...invocation,
            });
            report.formalAccountBootstrap.accounts =
              report.formalAccountBootstrap.accounts.filter(
                (account) => !account.username.endsWith("_finance_purchase"),
              );
            return { report, operation: "applied" };
          },
          source() {
            throw new Error("source interrupted");
          },
        },
      }),
    );
    assert.equal(failed.failedStage, "source");
    const calls = [];
    const resumed = await applyManualAcceptanceDataset(
      plan,
      { ...localApplyBinding(plan), resumeReportPath: failed.applyReportPath },
      durableRunnerDeps({ outputRoot, onCall: (key) => calls.push(key) }),
    );
    assert.equal(resumed.ok, true);
    assert.ok(calls.includes("role"));
    assert.ok(!resumed.resume.reusedStages.includes("role"));
    assert.equal(
      resumed.stages.find((stage) => stage.key === "role").operation,
      "applied",
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("resume fails closed for tampered component digests and current config drift", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-resume-tamper-"),
  );
  try {
    const plan = localApplyPlan();
    const first = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({ outputRoot }),
    );
    const attachmentPath = manualAcceptanceDatasetStageReportPath({
      outputRoot,
      dataVersion: plan.dataVersion,
      targetAlias: plan.target.alias,
      stageKey: "attachments",
    });
    const attachment = JSON.parse(await fs.readFile(attachmentPath, "utf8"));
    attachment.summary.records += 1;
    await fs.writeFile(
      attachmentPath,
      `${JSON.stringify(attachment, null, 2)}\n`,
      "utf8",
    );
    let calls = 0;
    await assert.rejects(
      () =>
        applyManualAcceptanceDataset(
          plan,
          {
            ...localApplyBinding(plan),
            resumeReportPath: first.applyReportPath,
          },
          durableRunnerDeps({
            outputRoot,
            onCall() {
              calls += 1;
            },
          }),
        ),
      /attachments component digest mismatch/u,
    );
    assert.equal(calls, 0);

    await assert.rejects(
      () =>
        applyManualAcceptanceDataset(
          plan,
          localApplyBinding(plan),
          durableRunnerDeps({ outputRoot }),
        ),
      /already exists.*--resume-report/u,
    );

    await fs.rm(outputRoot, { recursive: true, force: true });
    await fs.mkdir(outputRoot, { recursive: true });
    const clean = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({ outputRoot }),
    );
    const drifted = await applyManualAcceptanceDataset(
      plan,
      {
        ...localApplyBinding(plan),
        resumeReportPath: clean.applyReportPath,
      },
      durableRunnerDeps({ outputRoot, configRevision: "other-config-v5" }),
    );
    assert.equal(drifted.ok, false);
    assert.equal(drifted.failedStage, "baseline");
    assert.equal(
      drifted.stages[1].blockedReason.code,
      "resume_baseline_config_mismatch",
    );
    assert.ok(
      drifted.stages.slice(2).every((stage) => stage.status === "not_started"),
    );
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("resume regenerates the read-only readiness snapshot after verifier changes", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-resume-readiness-refresh-"),
  );
  try {
    const plan = localApplyPlan();
    const first = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({ outputRoot }),
    );
    const readinessPath = manualAcceptanceDatasetStageReportPath({
      outputRoot,
      dataVersion: plan.dataVersion,
      targetAlias: plan.target.alias,
      stageKey: "readiness",
    });
    const staleReadiness = JSON.parse(await fs.readFile(readinessPath, "utf8"));
    staleReadiness.verifierRevision = "new-read-only-contract";
    await fs.writeFile(
      readinessPath,
      `${JSON.stringify(staleReadiness, null, 2)}\n`,
      "utf8",
    );

    const calls = [];
    const resumed = await applyManualAcceptanceDataset(
      plan,
      {
        ...localApplyBinding(plan),
        resumeReportPath: first.applyReportPath,
      },
      durableRunnerDeps({
        outputRoot,
        onCall(stageKey) {
          calls.push(stageKey);
        },
      }),
    );
    assert.equal(resumed.ok, true);
    assert.deepEqual(calls, ["core", "readiness"]);
    assert.equal(resumed.resume.reusedStages.includes("readiness"), false);
    const refreshedReadiness = JSON.parse(
      await fs.readFile(readinessPath, "utf8"),
    );
    assert.equal("verifierRevision" in refreshedReadiness, false);
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("resume refreshes legacy fact evidence without weakening digest checks", async () => {
  const outputRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "plush-dataset-resume-fact-refresh-"),
  );
  try {
    const plan = localApplyPlan();
    const first = await applyManualAcceptanceDataset(
      plan,
      localApplyBinding(plan),
      durableRunnerDeps({ outputRoot }),
    );
    const factsPath = manualAcceptanceDatasetStageReportPath({
      outputRoot,
      dataVersion: plan.dataVersion,
      targetAlias: plan.target.alias,
      stageKey: "facts",
    });
    const legacyFacts = JSON.parse(await fs.readFile(factsPath, "utf8"));
    legacyFacts.summary.businessDashboardInventoryTotal = 148;
    await fs.writeFile(
      factsPath,
      `${JSON.stringify(legacyFacts, null, 2)}\n`,
      "utf8",
    );
    const prior = structuredClone(first);
    prior.stages.find(
      (stage) => stage.key === "facts",
    ).references.runner.componentDigest =
      digestManualAcceptanceDatasetComponentReport(legacyFacts);
    await fs.writeFile(
      first.applyReportPath,
      `${JSON.stringify(prior, null, 2)}\n`,
      "utf8",
    );

    const calls = [];
    const resumed = await applyManualAcceptanceDataset(
      plan,
      {
        ...localApplyBinding(plan),
        resumeReportPath: first.applyReportPath,
      },
      durableRunnerDeps({
        outputRoot,
        onCall(stageKey) {
          calls.push(stageKey);
        },
      }),
    );
    assert.equal(resumed.ok, true);
    assert.deepEqual(resumed.resume.reusedStages, [
      "baseline",
      "role",
      "source",
      "task",
    ]);
    assert.deepEqual(resumed.resume.refreshedStages, [
      "facts",
      "purchase-quality",
      "attachments",
      "readiness",
    ]);
    assert.deepEqual(calls, ["core", "facts", "attachments", "readiness"]);
    const refreshedFacts = JSON.parse(await fs.readFile(factsPath, "utf8"));
    assert.equal(refreshedFacts.summary.businessDashboardInventoryTotal, 45);
  } finally {
    await fs.rm(outputRoot, { recursive: true, force: true });
  }
});

test("apply stops at the first failed stage and leaves later stages not started", async () => {
  const plan = localApplyPlan();
  const calls = [];
  const report = await applyManualAcceptanceDataset(
    plan,
    localApplyBinding(plan),
    runnerDeps({
      onCall(stageKey) {
        calls.push(stageKey);
      },
      override: {
        facts(invocation) {
          const report = fakeComponentReport({
            stageKey: "facts",
            ...invocation,
          });
          report.referenceRecords.purchaseReceipts.pop();
          return {
            operation: "applied",
            report,
          };
        },
      },
    }),
  );

  assert.equal(report.ok, false);
  assert.equal(report.failedStage, "purchase-quality");
  assert.deepEqual(calls, [
    "core",
    "baseline",
    "role",
    "source",
    "task",
    "facts",
  ]);
  assert.deepEqual(
    report.stages.map((stage) => stage.status),
    [
      "completed",
      "completed",
      "completed",
      "completed",
      "completed",
      "completed",
      "failed",
      "not_started",
      "not_started",
    ],
  );
  assert.match(report.stages[6].error, /does not meet.*minimums/u);
  assert.equal(
    report.stages[6].blockedReason.code,
    "delegated_fact_evidence_incomplete",
  );
  assert(Number.isFinite(report.durationMs));
  assert(report.durationMs >= 0);
  assert.ok(
    report.stages
      .slice(0, 7)
      .every(
        (stage) =>
          stage.startedAt &&
          stage.completedAt &&
          Number.isFinite(stage.durationMs),
      ),
  );
  assert.ok(
    report.stages
      .slice(7)
      .every(
        (stage) =>
          stage.startedAt === null &&
          stage.completedAt === null &&
          stage.durationMs === null,
      ),
  );
});

test("empty baseline failure stops before every mutating dataset stage", async () => {
  const plan = localApplyPlan();
  const calls = [];
  const report = await applyManualAcceptanceDataset(
    plan,
    localApplyBinding(plan),
    runnerDeps({
      onCall(stageKey) {
        calls.push(stageKey);
      },
      override: {
        baseline(invocation) {
          const report = fakeComponentReport({
            stageKey: "baseline",
            ...invocation,
          });
          delete report.summary;
          return report;
        },
      },
    }),
  );
  assert.equal(report.ok, false);
  assert.equal(report.failedStage, "baseline");
  assert.deepEqual(calls, ["core", "baseline"]);
  assert.equal(report.freshEmptyBaseline, null);
  assert.equal(report.stages[0].status, "completed");
  assert.equal(report.stages[1].status, "failed");
  assert.ok(
    report.stages.slice(2).every((stage) => stage.status === "not_started"),
  );
});

test("component database identity mismatches fail closed before the next stage", async () => {
  const plan = localApplyPlan();
  let calls = 0;
  const report = await applyManualAcceptanceDataset(
    plan,
    localApplyBinding(plan),
    runnerDeps({
      onCall() {
        calls += 1;
      },
      override: {
        role(invocation) {
          const component = fakeComponentReport({
            stageKey: "role",
            ...invocation,
          });
          component.databaseName = "plush_erp_acceptance_20260716_other_dev";
          return component;
        },
      },
    }),
  );

  assert.equal(calls, 3);
  assert.equal(report.failedStage, "role");
  assert.match(report.stages[2].error, /databaseName does not match/u);
  assert.equal(
    report.stages[2].blockedReason.code,
    "component_identity_mismatch",
  );
  assert.ok(
    report.stages.slice(3).every((stage) => stage.status === "not_started"),
  );
});

test("runner cannot turn a component without explicit evidence into completion", async () => {
  const plan = localApplyPlan();
  const unverifiable = await applyManualAcceptanceDataset(
    plan,
    localApplyBinding(plan),
    runnerDeps({
      override: {
        role(invocation) {
          const report = fakeComponentReport({
            stageKey: "role",
            ...invocation,
          });
          delete report.summary;
          return report;
        },
      },
    }),
  );
  assert.equal(unverifiable.failedStage, "role");
  assert.match(unverifiable.stages[2].error, /explicit summary/u);
  assert.equal(
    unverifiable.stages[2].blockedReason.code,
    "component_summary_missing",
  );
});

test("stage receipt requires exact identity and explicit report objects", () => {
  const plan = localApplyPlan();
  const stage = plan.semanticPlan.stages.find((item) => item.key === "core");
  const context = {
    stage,
    dataVersion: plan.dataVersion,
    semanticDigest: plan.semanticDigest,
  };
  const valid = completedStageResult(context, {
    operation: "reused",
    summary: { records: 4 },
    references: { unitId: 10 },
  });
  assert.deepEqual(normalizeManualAcceptanceStageResult(valid, stage, plan), {
    status: "completed",
    stageKey: "core",
    dataVersion: plan.dataVersion,
    semanticDigest: plan.semanticDigest,
    operation: "reused",
    summary: { records: 4 },
    references: valid.references,
  });

  for (const field of [
    "status",
    "stageKey",
    "dataVersion",
    "semanticDigest",
    "summary",
    "references",
  ]) {
    const incomplete = { ...valid };
    delete incomplete[field];
    assert.throws(
      () => normalizeManualAcceptanceStageResult(incomplete, stage, plan),
      new RegExp(
        field === "status"
          ? "non-complete status"
          : field === "stageKey"
            ? "returned stageKey"
            : field === "dataVersion"
              ? "different dataVersion"
              : field === "semanticDigest"
                ? "different semanticDigest"
                : `${field} must be an explicit object`,
        "u",
      ),
    );
  }
  assert.throws(
    () =>
      normalizeManualAcceptanceStageResult(
        { ...valid, summary: [] },
        stage,
        plan,
      ),
    /summary must be an explicit object/u,
  );
  assert.throws(
    () =>
      normalizeManualAcceptanceStageResult(
        { ...valid, references: null },
        stage,
        plan,
      ),
    /references must be an explicit object/u,
  );
  assert.throws(
    () =>
      normalizeManualAcceptanceStageResult(
        {
          ...valid,
          references: {
            ...valid.references,
            runner: {
              ...valid.references.runner,
              componentDigest: "not-a-digest",
            },
          },
        },
        stage,
        plan,
      ),
    /invalid componentDigest/u,
  );
  assert.throws(
    () =>
      normalizeManualAcceptanceStageResult(
        {
          ...valid,
          references: {
            ...valid.references,
            runner: {
              ...valid.references.runner,
              logicFingerprint: "not-a-fingerprint",
            },
          },
        },
        stage,
        plan,
      ),
    /invalid logicFingerprint/u,
  );
});

test("apply requires exact target binding and forbids remote core or role seed", async () => {
  const implicitSharedLocal = buildManualAcceptanceDatasetTargetPlan({
    targetAlias: "local",
    generatedAt: GENERATED_AT,
  });
  assert.equal(implicitSharedLocal.target.applyReady, false);
  await assert.rejects(
    () => applyManualAcceptanceDataset(implicitSharedLocal, {}, runnerDeps()),
    /dedicated acceptance backend and databaseName/u,
  );

  const localPlan = localApplyPlan();
  assert.equal(localPlan.target.applyReady, true);
  const local = await applyManualAcceptanceDataset(
    localPlan,
    localApplyBinding(localPlan),
    runnerDeps(),
  );
  assert.equal(local.ok, true);

  const unboundTrial = buildManualAcceptanceDatasetTargetPlan({
    targetAlias: CUSTOMER_TRIAL_133_TARGET,
    generatedAt: GENERATED_AT,
  });
  await assert.rejects(
    () =>
      applyManualAcceptanceDataset(
        unboundTrial,
        { confirmation: unboundTrial.target.expectedConfirmation },
        runnerDeps(),
      ),
    /target attestation is required/u,
  );

  const trialPlan = buildManualAcceptanceDatasetTargetPlan({
    targetAlias: CUSTOMER_TRIAL_133_TARGET,
    targetAttestation: trialAttestation(),
    generatedAt: GENERATED_AT,
  });
  assert.equal(trialPlan.target.bindingReady, true);
  assert.equal(trialPlan.target.applyReady, true);
  assert.equal(
    trialPlan.target.expectedConfirmation,
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA:customer-trial-133:2026.12.29-v10:20261229-V10",
  );
  await assert.rejects(
    () =>
      applyManualAcceptanceDataset(
        trialPlan,
        { confirmation: "wrong" },
        runnerDeps(),
      ),
    /apply requires/u,
  );
});

test("core RPC verifier uses one admin read-only preflight and returns only stable business codes", async () => {
  const requests = [];
  const makeFetch =
    (omitWarehouse = "", includeLegacyUnit = false) =>
    async (url, init) => {
      if (!init.body) {
        requests.push({
          method: "readyz",
          headers: init.headers,
          url,
          hasAuthorization: Boolean(init.headers.Authorization),
        });
        return {
          ok: true,
          status: 200,
          redirected: false,
          headers: {
            get(name) {
              return name === "X-ERP-Runtime-Identity-Proof"
                ? "matched-v1"
                : null;
            },
          },
          async text() {
            return "runtime identity matched";
          },
        };
      }
      const request = JSON.parse(init.body);
      requests.push({
        method: request.method,
        params: request.params,
        hasAuthorization: Boolean(init.headers.Authorization),
      });
      const data =
        request.method === "admin_login"
          ? { access_token: "secret-token" }
          : request.method === "capabilities"
            ? {
                environment: "remote",
                databaseName: "plush_erp_demo_v1",
                seedEnabled: false,
                seedAllowed: false,
                cleanupEnabled: false,
                cleanupAllowed: false,
                businessDataClearEnabled: false,
                businessDataClearAllowed: false,
              }
            : request.method === "get_effective_session"
              ? {
                  session: {
                    customer: { key: "yoyoosun" },
                    source: "active_customer_config_revision",
                    configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
                    configProductVersion:
                      CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
                    configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
                    configDatasetVersion:
                      CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
                    configTarget: CUSTOMER_TRIAL_133_TARGET,
                    modules: {},
                  },
                }
              : request.method === "list_units"
                ? (() => {
                    const units = MANUAL_ACCEPTANCE_CORE_UNITS.map(
                      (definition, index) => ({
                        id: index + 11,
                        code: definition.code,
                        name: definition.name,
                        precision: definition.precision,
                        is_active: true,
                      }),
                    );
                    if (includeLegacyUnit) {
                      units.push({
                        id: 1,
                        code: "YS5-DW-01",
                        name: "个",
                        precision: 0,
                        is_active: true,
                      });
                    }
                    return { units, total: units.length };
                  })()
                : {
                    warehouses: MANUAL_ACCEPTANCE_CORE_WAREHOUSES.filter(
                      ({ code }) => code !== omitWarehouse,
                    ).map((definition, index) => ({
                      id: index + 20,
                      code: definition.code,
                      name: definition.name,
                      type: definition.type,
                      is_active: true,
                    })),
                    total: MANUAL_ACCEPTANCE_CORE_WAREHOUSES.filter(
                      ({ code }) => code !== omitWarehouse,
                    ).length,
                  };
      return {
        ok: true,
        status: 200,
        redirected: false,
        async json() {
          return { result: { code: 0, data } };
        },
      };
    };
  const binding = {
    backendURL: CUSTOMER_TRIAL_133_ORIGIN,
    policyTarget: CUSTOMER_TRIAL_133_TARGET,
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: "2026.12.29-v10",
    runId: "20261229-V10",
    targetAttestation: trialAttestation(),
    adminPassword: "admin-password",
  };
  const verified = await verifyManualAcceptanceCoreReferences({
    ...binding,
    fetchImpl: makeFetch(),
  });
  assert.deepEqual(verified, {
    databaseName: "plush_erp_demo_v1",
    configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
    configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
    configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
    configDatasetVersion: CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
    configTarget: CUSTOMER_TRIAL_133_TARGET,
    runtimeIdentity: {
      scope: "release-v1",
      proof: "matched-v1",
      databaseName: "plush_erp_demo_v1",
      release: binding.targetAttestation.release,
      migration: binding.targetAttestation.migration,
    },
    unitCodes: CORE_UNIT_CODES,
    warehouseCodes: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"],
    summary: { units: 8, warehouses: 4 },
  });
  assert.deepEqual(
    requests.map((item) => item.method),
    [
      "readyz",
      "admin_login",
      "capabilities",
      "get_effective_session",
      "list_units",
      "list_warehouses",
    ],
  );
  assert.equal(
    requests[0].headers["X-ERP-Runtime-Identity-Scope"],
    "release-v1",
  );
  const expectedIdentityDigest = createHash("sha256")
    .update(
      [
        "release-v1",
        "plush_erp_demo_v1",
        binding.targetAttestation.release,
        binding.targetAttestation.migration,
      ].join("\n"),
    )
    .digest("hex");
  assert.equal(
    requests[0].headers["X-ERP-Expected-Runtime-Identity-SHA256"],
    expectedIdentityDigest,
  );
  assert.deepEqual(requests[1].params, {
    username: "admin",
    password: "admin-password",
  });
  assert.equal(requests[0].hasAuthorization, false);
  assert.equal(requests[1].hasAuthorization, false);
  assert.equal(requests[2].hasAuthorization, true);
  assert.equal(requests[3].hasAuthorization, true);
  assert.equal(requests[4].hasAuthorization, true);
  assert.equal(JSON.stringify(verified).includes("secret-token"), false);
  assert.equal(JSON.stringify(verified).includes('"id"'), false);

  await assert.rejects(
    () =>
      verifyManualAcceptanceCoreReferences({
        ...binding,
        fetchImpl: makeFetch("YS10-CK-04"),
      }),
    /YS10-CK-04/u,
  );
  await assert.rejects(
    () =>
      verifyManualAcceptanceCoreReferences({
        ...binding,
        fetchImpl: makeFetch("", true),
      }),
    (error) =>
      error?.code === "core_managed_reference_name_conflict" &&
      error?.details?.conflictingCodes?.includes("YS5-DW-01"),
  );
});

test("persistent core readback preserves earlier names but rejects current identity drift and incomplete pages", () => {
  const units = MANUAL_ACCEPTANCE_CORE_UNITS.map((item, index) => ({
    ...item,
    id: index + 10,
    is_active: true,
  }));
  const warehouses = MANUAL_ACCEPTANCE_CORE_WAREHOUSES.map((item, index) => ({
    ...item,
    id: index + 30,
    is_active: true,
  }));
  units.push({ ...units[0], id: 1, code: "YS6-DW-01" });
  warehouses.push({ ...warehouses[0], id: 2, code: "YS6-CK-01" });
  const input = {
    target: PERSISTENT_SCENARIO_DATASET_TARGET,
    units,
    unitTotal: units.length,
    warehouses,
    warehouseTotal: warehouses.length,
  };
  assert.equal(assertManualAcceptanceActiveCoreReferenceIntegrity(input), true);
  for (const target of ["local-dev", CUSTOMER_TRIAL_133_TARGET, undefined]) {
    assert.throws(
      () =>
        assertManualAcceptanceActiveCoreReferenceIntegrity({
          ...input,
          target,
        }),
      /active legacy or duplicate names/u,
    );
  }
  assert.throws(
    () =>
      assertManualAcceptanceActiveCoreReferenceIntegrity({
        ...input,
        unitTotal: units.length + 1,
      }),
    /one complete bounded page/u,
  );
  for (const patch of [
    { name: "已改名" },
    { precision: 8 },
    { is_active: false },
  ]) {
    assert.throws(
      () =>
        assertManualAcceptanceActiveCoreReferenceIntegrity({
          ...input,
          units: units.map((item, index) =>
            index === 0 ? { ...item, ...patch } : item,
          ),
        }),
      /must contain one exact active/u,
    );
  }
  assert.throws(
    () =>
      assertManualAcceptanceActiveCoreReferenceIntegrity({
        ...input,
        warehouses: warehouses.map((item, index) =>
          index === 0 ? { ...item, type: "FINISHED_GOODS" } : item,
        ),
      }),
    /must contain one exact active/u,
  );
});

test("empty baseline verifier binds runtime and config, proves exact core, and rejects any pre-existing tracked domain row", async () => {
  const binding = {
    backendURL: CUSTOMER_TRIAL_133_ORIGIN,
    policyTarget: CUSTOMER_TRIAL_133_TARGET,
    databaseName: "plush_erp_demo_v1",
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: "2026.12.29-v10",
    runId: "20261229-V10",
    targetAttestation: trialAttestation(),
    adminPassword: "admin-password",
    coreReport: {
      databaseName: "plush_erp_demo_v1",
      configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
      configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
      configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
      configDatasetVersion: CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
      configTarget: CUSTOMER_TRIAL_133_TARGET,
    },
  };
  const makeFetch = ({ nonEmptyKey = "", omitTotalKey = "" } = {}) => {
    const requests = [];
    const fetchImpl = async (_url, init) => {
      if (!init.body) {
        requests.push({ method: "runtime_identity", params: null });
        return runtimeIdentityResponse();
      }
      const request = JSON.parse(init.body);
      requests.push({ method: request.method, params: request.params });
      let data;
      if (request.method === "admin_login") {
        data = { access_token: "baseline-secret-token" };
      } else if (request.method === "capabilities") {
        data = {
          environment: "remote",
          databaseName: "plush_erp_demo_v1",
          seedEnabled: false,
          seedAllowed: false,
          cleanupEnabled: false,
          cleanupAllowed: false,
          businessDataClearEnabled: false,
          businessDataClearAllowed: false,
        };
      } else if (request.method === "get_effective_session") {
        data = {
          session: {
            customer: { key: "yoyoosun" },
            source: "active_customer_config_revision",
            configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
            configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
            configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
            configDatasetVersion: CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
            configTarget: CUSTOMER_TRIAL_133_TARGET,
            modules: {},
          },
        };
      } else if (request.method === "list_units") {
        data = {
          units: CORE_UNIT_CODES.map((code) => ({ code })),
          total: CORE_UNIT_CODES.length,
        };
      } else if (request.method === "list_warehouses") {
        data = {
          warehouses: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"].map(
            (code) => ({ code }),
          ),
          total: 4,
        };
      } else {
        const probe = MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.find(
          (item) => item.method === request.method,
        );
        assert.ok(probe, `unexpected baseline method ${request.method}`);
        const nonEmpty = probe.key === nonEmptyKey;
        data = {
          [probe.listKey]: nonEmpty ? [{ id: 1 }] : [],
          ...(probe.key === omitTotalKey ? {} : { total: nonEmpty ? 1 : 0 }),
        };
      }
      return {
        ok: true,
        status: 200,
        redirected: false,
        async json() {
          return { result: { code: 0, data } };
        },
      };
    };
    return { fetchImpl, requests };
  };

  const passing = makeFetch();
  const verified = await verifyManualAcceptanceEmptyBaseline({
    ...binding,
    fetchImpl: passing.fetchImpl,
  });
  assert.equal(verified.databaseName, binding.databaseName);
  assert.deepEqual(verified.core, {
    units: 8,
    warehouses: 4,
    unitCodes: [...CORE_UNIT_CODES].sort(),
    warehouseCodes: ["YS10-CK-01", "YS10-CK-02", "YS10-CK-03", "YS10-CK-04"],
  });
  assert.equal(
    Object.keys(verified.zeroCounts).length,
    MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES.length,
  );
  assert.ok(Object.values(verified.zeroCounts).every((count) => count === 0));
  assert.deepEqual(verified.runtimeIdentity, {
    scope: "release-v1",
    proof: "matched-v1",
    databaseName: binding.databaseName,
    release: binding.targetAttestation.release,
    migration: binding.targetAttestation.migration,
  });
  assert.equal(
    passing.requests.filter(({ method }) => method === "list_products").length,
    1,
  );
  assert.equal(
    passing.requests.filter(({ method }) => method === "list_outsourcing_facts")
      .length,
    1,
  );
  assert.equal(JSON.stringify(verified).includes("admin-password"), false);
  assert.equal(
    JSON.stringify(verified).includes("baseline-secret-token"),
    false,
  );

  const dirty = makeFetch({ nonEmptyKey: "shipments" });
  await assert.rejects(
    () =>
      verifyManualAcceptanceEmptyBaseline({
        ...binding,
        fetchImpl: dirty.fetchImpl,
      }),
    (error) =>
      error?.code === "empty_baseline_not_empty" &&
      error?.details?.objectKey === "shipments",
  );
  const missingTotal = makeFetch({ omitTotalKey: "products" });
  await assert.rejects(
    () =>
      verifyManualAcceptanceEmptyBaseline({
        ...binding,
        fetchImpl: missingTotal.fetchImpl,
      }),
    (error) =>
      error?.code === "empty_baseline_total_missing" &&
      error?.details?.objectKey === "products",
  );
  const examples = JSON.parse(await fs.readFile(
    new URL("../../server/cmd/public-contracts/testdata/rpc_examples.json", import.meta.url), "utf8",
  ));
  for (const probe of MANUAL_ACCEPTANCE_EMPTY_BASELINE_PROBES) {
    if (probe.parent) {
      assert.equal(verified.zeroCounts[probe.parent], 0);
      assert.equal(verified.zeroCounts[probe.key], 0);
      continue;
    }
    const rpc = `${probe.domain}.${probe.method}`;
    assert.ok(Array.isArray(examples[rpc]?.data?.[probe.listKey]), rpc);
    assert.ok(Number.isInteger(examples[rpc].data.total), rpc);
    const parameters = RpcInspection[probe.domain][probe.method].parameters.map(({ name }) => name);
    const request = passing.requests.find(({ method }) => method === probe.method);
    assert.deepEqual(request.params, {
      ...(parameters.includes("customer_key") ? { customer_key: "yoyoosun" } : {}),
      limit: 1,
      ...(probe.allLifecycles ? { lifecycle_scope: "all" } : {}),
      ...(parameters.includes("page") ? { page: 1 } : { offset: 0 }),
    }, rpc);
  }
  for (const objectKey of [
    "productionOrders", "purchaseReceipts", "salesOrders",
    "financePayments", "financeCreditNotes", "engineeringMaterialRequests",
    "purchaseRejectionDispositions", "inventoryOperations", "productionExceptions",
    "outsourcingReturnDispositions", "financeSourceAdjustments", "workflowBusinessStates",
    "purchaseFollowups", "workflowTracking", "workflowExceptions",
    "finishedGoodsQualityInspections", "productionStageQualityInspections",
    "outsourcingReturnQualityInspections",
  ]) {
    const existing = makeFetch({ nonEmptyKey: objectKey });
    await assert.rejects(
      () =>
        verifyManualAcceptanceEmptyBaseline({
          ...binding,
          fetchImpl: existing.fetchImpl,
        }),
      (error) =>
        error?.code === "empty_baseline_not_empty" &&
        error?.details?.objectKey === objectKey,
    );
    const withoutTotal = makeFetch({ omitTotalKey: objectKey });
    await assert.rejects(
      () =>
        verifyManualAcceptanceEmptyBaseline({
          ...binding,
          fetchImpl: withoutTotal.fetchImpl,
        }),
      (error) =>
        error?.code === "empty_baseline_total_missing" &&
        error?.details?.objectKey === objectKey,
    );
  }
  const configMismatch = makeFetch();
  await assert.rejects(
    () =>
      verifyManualAcceptanceEmptyBaseline({
        ...binding,
        coreReport: { ...binding.coreReport, configRevision: "wrong" },
        fetchImpl: configMismatch.fetchImpl,
      }),
    (error) => error?.code === "empty_baseline_customer_config_mismatch",
  );
  assert.equal(
    configMismatch.requests.some(({ method }) => method === "list_customers"),
    false,
  );
});

test("core preflight rejects a shared local database before authentication", async () => {
  const methods = [];
  const fetchImpl = async (_url, init) => {
    if (!init.body) {
      methods.push("readyz");
      return {
        ok: false,
        status: 412,
        redirected: false,
        async text() {
          return "runtime identity mismatch";
        },
      };
    }
    const request = JSON.parse(init.body);
    methods.push(request.method);
    const data =
      request.method === "admin_login"
        ? { access_token: "admin-token" }
        : { databaseName: "plush_erp_simon_dev" };
    return {
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return { result: { code: 0, data } };
      },
    };
  };
  await assert.rejects(
    () =>
      verifyManualAcceptanceCoreReferences({
        backendURL: LOCAL_APPLY_BACKEND,
        policyTarget: "local-dev",
        databaseName: LOCAL_APPLY_DATABASE,
        datasetKey: "yoyoosun-manual-acceptance",
        dataVersion: "2026.12.29-v10",
        runId: "20261229-V10",
        adminPassword: "admin-password",
        fetchImpl,
      }),
    /identity precondition failed before authentication/u,
  );
  assert.deepEqual(methods, ["readyz"]);
});

test("core preflight rejects an old readyz-style 200 without the identity proof marker", async () => {
  const requests = [];
  await assert.rejects(
    () =>
      verifyManualAcceptanceCoreReferences({
        backendURL: CUSTOMER_TRIAL_133_ORIGIN,
        policyTarget: CUSTOMER_TRIAL_133_TARGET,
        datasetKey: "yoyoosun-manual-acceptance",
        dataVersion: "2026.12.29-v10",
        runId: "20261229-V10",
        targetAttestation: trialAttestation(),
        adminPassword: "admin-password",
        fetchImpl: async (_url, init) => {
          requests.push(init.body ? "rpc" : "runtime_identity");
          return {
            ok: true,
            status: 200,
            redirected: false,
            headers: { get: () => null },
            async text() {
              return "ready";
            },
          };
        },
      }),
    /identity precondition failed before authentication/u,
  );
  assert.deepEqual(requests, ["runtime_identity"]);
});

test("core preflight uses live debug capabilities and stops before business-code reads", async () => {
  const methods = [];
  const fetchImpl = async (_url, init) => {
    if (!init.body) {
      methods.push("runtime_identity");
      return runtimeIdentityResponse();
    }
    const request = JSON.parse(init.body);
    methods.push(request.method);
    const data =
      request.method === "admin_login"
        ? { access_token: "admin-token" }
        : {
            environment: "remote",
            databaseName: "plush_erp_demo_v1",
            seedEnabled: false,
            seedAllowed: false,
            cleanupEnabled: false,
            cleanupAllowed: true,
            businessDataClearEnabled: false,
            businessDataClearAllowed: false,
          };
    return {
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return { result: { code: 0, data } };
      },
    };
  };
  await assert.rejects(
    () =>
      verifyManualAcceptanceCoreReferences({
        backendURL: CUSTOMER_TRIAL_133_ORIGIN,
        policyTarget: CUSTOMER_TRIAL_133_TARGET,
        datasetKey: "yoyoosun-manual-acceptance",
        dataVersion: "2026.12.29-v10",
        runId: "20261229-V10",
        targetAttestation: trialAttestation(),
        adminPassword: "admin-password",
        fetchImpl,
      }),
    /unsafe fields: cleanupAllowed/u,
  );
  assert.deepEqual(methods, [
    "runtime_identity",
    "admin_login",
    "capabilities",
  ]);
});

test("CLI apply uses one registry and target-free business inputs for both targets", async () => {
  let localCalls = 0;
  const localInputs = [];
  const localAdapters = [];
  const local = await runManualAcceptanceDatasetCli(
    localApplyArgs(),
    runnerDeps({
      onCall(_stageKey, invocation) {
        localCalls += 1;
        localInputs.push(invocation.businessInput);
        localAdapters.push(invocation.targetAdapter);
      },
    }),
  );
  assert.equal(local.exitCode, 0);
  assert.equal(local.report.ok, true);
  assert.equal(localCalls, MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.length - 1);

  const trialPlan = buildManualAcceptanceDatasetTargetPlan({
    targetAlias: CUSTOMER_TRIAL_133_TARGET,
    targetAttestation: trialAttestation(),
    generatedAt: GENERATED_AT,
  });
  let trialCalls = 0;
  const trialInputs = [];
  const trialAdapters = [];
  const trial = await runManualAcceptanceDatasetCli(
    [
      "--apply",
      "--target",
      CUSTOMER_TRIAL_133_TARGET,
      "--backend-url",
      CUSTOMER_TRIAL_133_ORIGIN,
      "--data-version",
      "2026.12.29-v10",
      "--confirm",
      trialPlan.target.expectedConfirmation,
      "--target-attestation-json",
      JSON.stringify(trialAttestation()),
    ],
    runnerDeps({
      onCall(_stageKey, invocation) {
        trialCalls += 1;
        trialInputs.push(invocation.businessInput);
        trialAdapters.push(invocation.targetAdapter);
      },
    }),
  );
  assert.equal(trial.exitCode, 0);
  assert.equal(trial.report.ok, true);
  assert.equal(trialCalls, MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS.length - 1);
  assert.deepEqual(trialInputs, localInputs);
  assert.ok(
    localAdapters.every(
      (adapter) =>
        JSON.stringify(Object.keys(adapter)) ===
        JSON.stringify(MANUAL_ACCEPTANCE_TARGET_ADAPTER_KEYS),
    ),
  );
  assert.ok(
    trialAdapters.every(
      (adapter) =>
        JSON.stringify(Object.keys(adapter)) ===
        JSON.stringify(MANUAL_ACCEPTANCE_TARGET_ADAPTER_KEYS),
    ),
  );
  assert.ok(localAdapters.every((adapter) => adapter.alias === "local"));
  assert.ok(
    trialAdapters.every(
      (adapter) => adapter.alias === CUSTOMER_TRIAL_133_TARGET,
    ),
  );
  assert.deepEqual(Object.keys(MANUAL_ACCEPTANCE_DATASET_STAGE_REGISTRY), [
    ...MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS,
  ]);
  for (const stageKey of MANUAL_ACCEPTANCE_DATASET_STAGE_KEYS) {
    assert.equal(
      local.report.stages.find((stage) => stage.key === stageKey).references
        .runner.handlerId,
      trial.report.stages.find((stage) => stage.key === stageKey).references
        .runner.handlerId,
    );
  }
  assert.deepEqual(
    trial.report.stages.slice(0, 3).map((stage) => stage.operation),
    ["verified", "verified", "applied"],
  );
});

test("help is read-only and describes the explicit apply boundary", async () => {
  const result = await runManualAcceptanceDatasetCli(["--help"]);
  assert.equal(result.exitCode, 0);
  assert.equal(result.plan, null);
  assert.match(result.text, /默认只生成/u);
  assert.match(result.text, /正式生产目标不在允许列表/u);
  assert.match(result.text, /fail-closed/u);
  assert.match(result.text, /8 个审定模拟单位、4 个仓库/u);
  assert.match(result.text, /--resume-report/u);
  assert.match(result.text, /不得删除回执/u);
  assert.match(result.text, /\.apply\.lock.*runner\/RPC 前阻断/u);
  assert.match(result.text, /不会自动删除.*重命名归档/u);
});
