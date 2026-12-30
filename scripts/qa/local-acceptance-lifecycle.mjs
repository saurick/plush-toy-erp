#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { setImmediate as yieldToSignals, setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT, LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA } from "./lib/local-acceptance-receipt.mjs";

import { yoyoosunCustomerPackage } from "../../config/customers/yoyoosun/customerPackage.mjs";
import { findAvailableDevAuxPort, loadDevPorts } from "../dev-ports.mjs";
import { buildRuntimePreviewManifest } from "./customer-config-runtime-manifest.mjs";
import { MANUAL_ACCEPTANCE_CORE_CONTRACT } from "./manual-acceptance-core-contract.mjs";
import {
  databaseNameForRun,
  normalizeDatabaseRunID,
  parseDatabaseURL,
  replaceDatabaseName,
} from "./database-target.mjs";
import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  LOCAL_DEV_TARGET,
  MANUAL_ACCEPTANCE_DATASET_KEY,
  manualAcceptanceTargetConfirmation,
  resolveManualAcceptanceTarget,
} from "./manual-acceptance-target-policy.mjs";
import {
  manualAcceptanceDatasetApplyReportPath,
  runManualAcceptanceDatasetCli,
} from "./manual-acceptance-dataset.mjs";
import { manualAcceptanceDatasetStageReportPath } from "./manual-acceptance-dataset-runner.mjs";
import { normalizeManualAcceptanceSourceScaleProfile } from "./manual-acceptance-source-data.mjs";
import {
  bootstrapManualAcceptanceFormalAccounts,
  manualAcceptanceFormalAccountBootstrapConfirmation,
} from "./manual-acceptance-account-scenarios.mjs";
import { runManualAcceptanceCustomerConfig } from "./manual-acceptance-customer-config.mjs";
import { runManualAcceptanceBrowser } from "./manual-acceptance-browser.mjs";
import {
  exceptionFlowConfirmation,
  parseExceptionFlowArgs,
  runExceptionFlowRealWriteBrowser,
} from "./exception-flow-real-write-browser.mjs";

export { LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA };
export const LOCAL_ACCEPTANCE_DATABASE_BASE_URL_ENV =
  "LOCAL_ACCEPTANCE_DATABASE_BASE_URL";

export function parseManualAcceptanceCoreReferenceSeedReadback(output) {
  const text = String(output || "");
  const expected = MANUAL_ACCEPTANCE_CORE_CONTRACT;
  const completed = text.match(
    /core demo seed completed prefix=(\S+) units=(\d+) materials=(\d+) products=(\d+) warehouses=(\d+) processes=(\d+) bom_headers=(\d+)\b/u,
  );
  const counts = completed?.slice(2).map(Number) || [];
  if (
    completed?.[1] !== expected.visiblePrefix ||
    counts.length !== 6 ||
    counts[0] !== expected.units.length ||
    counts[1] !== 0 ||
    counts[2] !== 0 ||
    counts[3] !== expected.warehouses.length ||
    counts[4] !== 0 ||
    counts[5] !== 0 ||
    !/simulated_only=true real_customer_import=false no_direct_fact_posting=true/u.test(
      text,
    ) ||
    !/references_only=true scenario_references=false exact_allowlist=true materials=0 products=0 processes=0 bom_headers=0/u.test(
      text,
    )
  ) {
    throw new Error("manual acceptance core reference seed readback failed");
  }
  return {
    units: expected.units.length,
    warehouses: expected.warehouses.length,
  };
}

export function inspectLocalAcceptanceBackendLog(output) {
  const text = String(output || "");
  const rateLimitCount = (text.match(/"code"\s*:\s*429\b/gu) || []).length;
  const committedTransactionRollbackCount = (
    text.match(/rollback ent tx failed/gu) || []
  ).length;
  return Object.freeze({
    passed: rateLimitCount === 0 && committedTransactionRollbackCount === 0,
    rateLimitCount,
    committedTransactionRollbackCount,
  });
}

async function inspectLocalAcceptanceBackendLogFile(logPath) {
  if (!existsSync(logPath)) {
    throw new Error("acceptance backend log is missing");
  }
  let rateLimitCount = 0;
  let committedTransactionRollbackCount = 0;
  const lines = createInterface({
    input: createReadStream(logPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    const result = inspectLocalAcceptanceBackendLog(line);
    rateLimitCount += result.rateLimitCount;
    committedTransactionRollbackCount +=
      result.committedTransactionRollbackCount;
  }
  return Object.freeze({
    passed: rateLimitCount === 0 && committedTransactionRollbackCount === 0,
    rateLimitCount,
    committedTransactionRollbackCount,
  });
}

const COMMIT_PATTERN = /^[0-9a-f]{40}$/u;
const REGISTERED_DATABASE_HOST = "192.168.0.133";
const REGISTERED_DATABASE_PORT = 5432;
const HTTP_TIMEOUT_MS = 15_000;
const SERVICE_READY_TIMEOUT_MS = 180_000;

class LocalAcceptanceLifecycleError extends Error {
  constructor(stage, message) {
    super(message);
    this.name = "LocalAcceptanceLifecycleError";
    this.stage = stage;
  }
}

function redact(value) {
  return String(value || "")
    .replace(
      /postgres(?:ql)?:\/\/[^:\s/@]+:[^@\s]+@/giu,
      "postgres://<redacted>@",
    )
    .replace(/\b(password|token|secret)=([^\s&]+)/giu, "$1=<redacted>")
    .slice(0, 1200);
}

function safeError(error) {
  return redact(error?.message || error || "unknown failure");
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function randomSecret(bytes = 24) {
  return randomBytes(bytes).toString("base64url").slice(0, 20);
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: "utf8",
    env: options.env || process.env,
    maxBuffer: options.maxBuffer || 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error || result.status !== 0) {
    const detail = redact(
      result.stderr || result.stdout || result.error?.message || "",
    )
      .trim()
      .split("\n")[0];
    throw new LocalAcceptanceLifecycleError(
      options.label || command,
      `${options.label || command} failed${detail ? `: ${detail}` : ""}`,
    );
  }
  return String(result.stdout || "");
}

function writePrivateJSON(filePath, value) {
  const absolute = path.resolve(filePath);
  mkdirSync(path.dirname(absolute), { recursive: true, mode: 0o700 });
  const temporary = `${absolute}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
  });
  renameSync(temporary, absolute);
  chmodSync(absolute, 0o600);
  return absolute;
}

function databaseLifecycleConfirmation({
  acceptanceDatabase,
  browserActionsDatabase,
  commit,
}) {
  return [
    "RUN_LOCAL_ACCEPTANCE_LIFECYCLE",
    acceptanceDatabase,
    browserActionsDatabase || "task-information",
    commit,
  ].join(":");
}

export function buildLocalAcceptanceLifecycleIdentity({ commit, runID, taskInformationOnly = false }) {
  if (!COMMIT_PATTERN.test(String(commit || ""))) {
    throw new Error(
      "local acceptance lifecycle requires an exact 40-character commit",
    );
  }
  const normalizedRunID = normalizeDatabaseRunID(runID);
  const acceptanceDatabase = databaseNameForRun("acceptance", normalizedRunID);
  const browserActionsDatabase = taskInformationOnly ? null : databaseNameForRun(
    "browser-actions",
    normalizedRunID,
  );
  return Object.freeze({
    commit,
    runID: normalizedRunID,
    acceptanceDatabase,
    browserActionsDatabase,
    confirmation: databaseLifecycleConfirmation({
      acceptanceDatabase,
      browserActionsDatabase,
      commit,
    }),
  });
}

function assertAcceptanceScope(taskInformationOnly, sourceScaleProfile) {
  if (taskInformationOnly && sourceScaleProfile !== "volume")
    throw new Error("--task-information requires --source-scale-profile volume");
}

export function localAcceptanceExceptionReportPath(datasetOutputRoot) {
  return path.join(
    path.resolve(datasetOutputRoot),
    CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    "local",
    "browser-actions",
    "report.json",
  );
}

function recordStage(stages, stage, status, details = {}) {
  stages.push(Object.freeze({ stage, status, ...details }));
}

export async function runLocalAcceptanceLifecycle({
  commit,
  generatedAt = new Date(),
  runID,
  runtime,
  signal,
  sourceScaleProfile = "acceptance",
  taskInformationOnly = false,
}) {
  const identity = buildLocalAcceptanceLifecycleIdentity({ commit, runID, taskInformationOnly });
  const scaleProfile = normalizeManualAcceptanceSourceScaleProfile(sourceScaleProfile);
  assertAcceptanceScope(taskInformationOnly, scaleProfile);
  const databaseNames = [identity.acceptanceDatabase, identity.browserActionsDatabase].filter(Boolean);
  if (!runtime)
    throw new Error("local acceptance lifecycle runtime is required");
  const stages = [];
  const created = new Set();
  let backendStarted = false;
  let webStarted = false;
  let failure = "";
  let dataset = null;
  let manualBrowser = null;
  let exceptionBrowser = null;
  let acceptanceBackendLog = null;
  let browserActionsBackendLog = null;

  const stage = async (name, action, summarize = () => ({})) => {
    try {
      if (signal) {
        await yieldToSignals();
        signal.throwIfAborted();
      }
      const result = await action();
      recordStage(stages, name, "passed", summarize(result));
      return result;
    } catch (error) {
      if (error instanceof LocalAcceptanceLifecycleError) throw error;
      const failure = new LocalAcceptanceLifecycleError(name, safeError(error));
      if (error?.datasetEvidence)
        failure.datasetEvidence = error.datasetEvidence;
      throw failure;
    }
  };

  try {
    await stage(
      "preflight",
      () => runtime.preflight(identity),
      (result) => ({
        sourceClean: result?.sourceClean === true,
        commitVerified: result?.commitVerified === true,
        target: result?.target || "",
      }),
    );
    for (const databaseName of databaseNames) {
      if (await runtime.databaseExists(databaseName)) {
        throw new LocalAcceptanceLifecycleError(
          "preflight",
          `generated database already exists: ${databaseName}`,
        );
      }
    }
    recordStage(stages, "database-preflight", "passed", {
      databaseCount: databaseNames.length,
    });

    await stage("acceptance-create", async () => {
      created.add(identity.acceptanceDatabase);
      await runtime.createDatabase(identity.acceptanceDatabase);
    });
    await stage(
      "acceptance-migrate",
      () => runtime.migrateDatabase(identity.acceptanceDatabase),
      (result) => ({
        currentMigration: result?.currentMigration || "",
        pending: Number(result?.pending || 0),
      }),
    );
    await stage("backend-start-acceptance", async () => {
      await runtime.startBackend(identity.acceptanceDatabase);
      backendStarted = true;
    });
    await stage(
      "backend-verify-acceptance",
      () => runtime.verifyBackend(identity.acceptanceDatabase),
      (result) => ({
        runtimeIdentityProof: result?.runtimeIdentityProof || "",
      }),
    );
    await stage(
      "formal-account-bootstrap",
      () => runtime.bootstrapFormalAccounts(identity.acceptanceDatabase),
      (result) => ({
        created: Number(result?.created || 0),
        verified: Number(result?.verified || 0),
        accounts: Number(result?.accounts || 0),
        runtimeIdentityProof: result?.runtimeIdentityProof || "",
      }),
    );
    await stage(
      "customer-config-activate",
      () => runtime.activateCustomerConfig(identity.acceptanceDatabase),
      (result) => ({
        revision: result?.revision || "",
        protocolCount: Number(result?.protocolCount || 0),
      }),
    );
    await stage(
      "core-reference-seed",
      () => runtime.seedCoreReferences(identity.acceptanceDatabase),
      (result) => ({
        units: Number(result?.units || 0),
        warehouses: Number(result?.warehouses || 0),
      }),
    );
    try {
      dataset = await stage(
        "manual-dataset-apply",
        () => runtime.applyManualDataset(identity.acceptanceDatabase, scaleProfile),
        (result) => ({
          ok: result?.ok === true,
          completedStages: Number(result?.completedStages || 0),
          report: result?.report || "",
        }),
      );
    } catch (error) {
      dataset = error?.datasetEvidence || null;
      throw error;
    }
    await stage("web-start", async () => {
      await runtime.startWeb();
      webStarted = true;
    });
    await stage("web-verify", () => runtime.verifyWeb());
    manualBrowser = await stage(
      taskInformationOnly ? "manual-browser-task-information" : "manual-browser-readonly",
      async () => {
        const report = await runtime.runManualBrowser(dataset, { taskInformationOnly });
        if (taskInformationOnly && report?.passed !== true)
          throw new Error("task information and shipment browser report did not pass");
        return report;
      },
      (result) => ({
        passed: result?.passed === true,
        ...(taskInformationOnly ? {
          accounts: result.accounts,
          taskInformationChecks: result.taskInformationChecks,
          shipments: result.shipments,
        } : {
          formalAccounts: Number(result?.formalAccounts || 0),
          mobileAccounts: Number(result?.mobileAccounts || 0),
          pages: Number(result?.pages || 0),
        }),
        report: result?.report || "",
      }),
    );

    await stage(taskInformationOnly ? "backend-stop-acceptance" : "backend-stop-before-clone", async () => {
      await runtime.stopBackend();
      backendStarted = false;
    });
    acceptanceBackendLog = await stage(
      "backend-log-hygiene-acceptance",
      () => runtime.verifyBackendLogHygiene(identity.acceptanceDatabase),
      (result) => ({
        passed: result?.passed === true,
        rateLimitCount: Number(result?.rateLimitCount || 0),
        committedTransactionRollbackCount: Number(
          result?.committedTransactionRollbackCount || 0,
        ),
      }),
    );
    if (!taskInformationOnly) {
      await stage("browser-actions-clone", async () => {
        created.add(identity.browserActionsDatabase);
        await runtime.cloneDatabase(
          identity.acceptanceDatabase,
          identity.browserActionsDatabase,
        );
      });
      await stage("backend-start-browser-actions", async () => {
        await runtime.startBackend(identity.browserActionsDatabase);
        backendStarted = true;
      });
      await stage(
        "backend-verify-browser-actions",
        () => runtime.verifyBackend(identity.browserActionsDatabase),
        (result) => ({
          runtimeIdentityProof: result?.runtimeIdentityProof || "",
        }),
      );
      exceptionBrowser = await stage(
        "exception-browser-real-write",
        () => runtime.runExceptionBrowser(identity.browserActionsDatabase),
        (result) => ({
          passed: result?.passed === true,
          flows: Number(result?.flows || 0),
          report: result?.report || "",
        }),
      );
      await stage("backend-stop-after-browser-actions", async () => {
        await runtime.stopBackend();
        backendStarted = false;
      });
      browserActionsBackendLog = await stage(
        "backend-log-hygiene-browser-actions",
        () => runtime.verifyBackendLogHygiene(identity.browserActionsDatabase),
        (result) => ({
          passed: result?.passed === true,
          rateLimitCount: Number(result?.rateLimitCount || 0),
          committedTransactionRollbackCount: Number(
            result?.committedTransactionRollbackCount || 0,
          ),
        }),
      );
    }
  } catch (error) {
    failure = safeError(error);
    recordStage(stages, error?.stage || "workflow", "failed", {
      error: failure,
    });
  } finally {
    if (backendStarted) {
      try {
        await runtime.stopBackend();
        backendStarted = false;
        recordStage(stages, "cleanup-stop-backend", "passed");
      } catch (error) {
        const message = safeError(error);
        failure = failure ? `${failure}; cleanup: ${message}` : message;
        recordStage(stages, "cleanup-stop-backend", "failed", {
          error: message,
        });
      }
    }
    if (webStarted) {
      try {
        await runtime.stopWeb();
        webStarted = false;
        recordStage(stages, "cleanup-stop-web", "passed");
      } catch (error) {
        const message = safeError(error);
        failure = failure ? `${failure}; cleanup: ${message}` : message;
        recordStage(stages, "cleanup-stop-web", "failed", {
          error: message,
        });
      }
    }
    for (const databaseName of [...databaseNames].reverse()) {
      if (!created.has(databaseName)) continue;
      try {
        await runtime.dropDatabase(databaseName);
        created.delete(databaseName);
        recordStage(stages, `cleanup-drop-${databaseName}`, "passed");
      } catch (error) {
        const message = safeError(error);
        failure = failure ? `${failure}; cleanup: ${message}` : message;
        recordStage(stages, `cleanup-drop-${databaseName}`, "failed", {
          error: message,
          residualDatabase: databaseName,
        });
      }
    }
    for (const databaseName of databaseNames) {
      try {
        if (await runtime.databaseExists(databaseName)) {
          created.add(databaseName);
          const message = `residual database: ${databaseName}`;
          failure = failure ? `${failure}; ${message}` : message;
          recordStage(stages, `cleanup-readback-${databaseName}`, "failed", {
            residualDatabase: databaseName,
          });
        } else {
          created.delete(databaseName);
          recordStage(stages, `cleanup-readback-${databaseName}`, "passed");
        }
      } catch (error) {
        const message = safeError(error);
        failure = failure
          ? `${failure}; cleanup readback: ${message}`
          : `cleanup readback: ${message}`;
        recordStage(stages, `cleanup-readback-${databaseName}`, "failed", {
          error: message,
        });
      }
    }
  }

  if (signal?.aborted) {
    const interruption = safeError(signal.reason);
    failure ||= interruption;
    recordStage(stages, "interrupted", "failed", { error: interruption });
  }
  const residualDatabases = [...created].sort();
  const cleanupComplete = !backendStarted && !webStarted && residualDatabases.length === 0 &&
    !stages.some(({ stage, status }) => stage.startsWith("cleanup-") && status === "failed");
  const passed =
    !failure &&
    cleanupComplete &&
    stages.every((item) => item.status === "passed");
  return Object.freeze({
    schemaVersion: LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA,
    status: passed ? "passed" : "failed",
    scope: taskInformationOnly ? "task-information" : "full",
    sourceScaleProfile: scaleProfile,
    generatedAt: new Date(generatedAt).toISOString(),
    completedAt: new Date().toISOString(),
    commit: identity.commit,
    runID: identity.runID,
    databases: Object.freeze({
      acceptance: identity.acceptanceDatabase,
      browserActions: identity.browserActionsDatabase,
    }),
    stages,
    evidence: Object.freeze({
      dataset,
      manualBrowser,
      exceptionBrowser,
      backendLogs: Object.freeze({
        acceptance: acceptanceBackendLog,
        browserActions: browserActionsBackendLog,
      }),
    }),
    cleanup: Object.freeze({
      complete: cleanupComplete,
      residualDatabases,
    }),
    failure,
    boundary: Object.freeze({
      simulatedDataOnly: true,
      realLocalBackend: true,
      realBrowser: true,
      manualBrowserBusinessWrites: false,
      exceptionBrowserBusinessWrites: !taskInformationOnly,
      ...(!taskInformationOnly ? { sourceDatabaseClonedOnlyAfterBackendStop: true } : {}),
      databasesDroppedAfterEvidence: residualDatabases.length === 0,
      targetDeploymentEvidence: false,
      customerUAT: false,
      customerSignoff: false,
      secretsStored: false,
    }),
  });
}

function allocatePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => {
        if (error || !port) reject(error || new Error("missing TCP port"));
        else resolve(port);
      });
    });
  });
}

export async function allocateLocalAcceptancePorts(
  repoRoot,
  {
    allocateUnrestrictedPort = allocatePort,
    findAvailableAuxPort = findAvailableDevAuxPort,
    loadPorts = loadDevPorts,
  } = {},
) {
  const devPorts = loadPorts(repoRoot);
  const webPort = await findAvailableAuxPort(devPorts);
  const reserved = new Set([8300, webPort]);
  const allocateDistinctPort = async (label) => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const port = await allocateUnrestrictedPort();
      if (!reserved.has(port)) {
        reserved.add(port);
        return port;
      }
    }
    throw new Error(
      `local acceptance lifecycle could not allocate a distinct ${label} port`,
    );
  };
  const httpPort = await allocateDistinctPort("HTTP");
  return { httpPort, webPort };
}

export async function allocateLocalAcceptanceWebEndpoint(
  repoRoot,
  {
    findAvailableAuxPort = findAvailableDevAuxPort,
    loadPorts = loadDevPorts,
  } = {},
) {
  const webPort = await findAvailableAuxPort(loadPorts(repoRoot));
  return Object.freeze({
    webPort,
    webURL: `http://127.0.0.1:${webPort}`,
  });
}

async function waitFor(check, label, timeoutMs = SERVICE_READY_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new LocalAcceptanceLifecycleError(
    label,
    `${label} timed out${lastError ? `: ${safeError(lastError)}` : ""}`,
  );
}

export function assertLoggedServiceAlive(handle, label) {
  if (
    !handle?.child ||
    handle.child.exitCode !== null ||
    (handle.child.signalCode !== null && handle.child.signalCode !== undefined)
  ) {
    throw new Error(`${label} exited before readiness`);
  }
  return true;
}

async function waitForLoggedService(handle, check, label) {
  assertLoggedServiceAlive(handle, label);
  let rejectExit;
  const exited = new Promise((_, reject) => {
    rejectExit = (code, signal) =>
      reject(
        new Error(
          `${label} exited before readiness code=${String(code)} signal=${String(signal)}`,
        ),
      );
    handle.child.once("exit", rejectExit);
  });
  try {
    await Promise.race([
      waitFor(async () => {
        assertLoggedServiceAlive(handle, label);
        return check();
      }, `${label} readiness`),
      exited,
    ]);
  } finally {
    handle.child.off("exit", rejectExit);
  }
  await new Promise((resolve) => setTimeout(resolve, 750));
  assertLoggedServiceAlive(handle, label);
  await check();
  assertLoggedServiceAlive(handle, label);
}

async function fetchOK(url, expectedText = "") {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  const body = String(await response.text()).trim();
  if (
    response.redirected ||
    !response.ok ||
    (expectedText && body !== expectedText)
  ) {
    throw new Error(`HTTP ${response.status}`);
  }
  return { response, body };
}

function startLoggedService({ command, args, cwd, env, logPath, label }) {
  mkdirSync(path.dirname(logPath), { recursive: true, mode: 0o700 });
  const descriptor = openSync(logPath, "a", 0o600);
  const child = spawn(command, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", descriptor, descriptor],
  });
  child.once("error", () => {
    try {
      closeSync(descriptor);
    } catch {
      // The descriptor may already be closed by the exit handler.
    }
  });
  child.once("exit", () => {
    try {
      closeSync(descriptor);
    } catch {
      // The descriptor may already be closed by the error handler.
    }
  });
  return { child, label, logPath };
}

async function stopLoggedService(handle) {
  if (!handle?.child?.pid) return;
  const child = handle.child;
  const group = -child.pid;
  const send = (signal) => {
    try {
      process.kill(group, signal);
      return true;
    } catch (error) {
      if (error.code === "ESRCH") return false;
      throw error;
    }
  };
  if (!send("SIGTERM")) return;
  for (const [timeout, signal] of [[15_000, "SIGKILL"], [10_000, null]]) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (!send(0)) return;
      await delay(100);
    }
    if (signal && !send(signal)) return;
  }
  throw new LocalAcceptanceLifecycleError(handle.label, `${handle.label} did not stop`);
}

function atlasStatus(repoRoot, databaseURL) {
  const output = runCommand(
    "atlas",
    [
      "migrate",
      "status",
      "--dir",
      "file://internal/data/model/migrate",
      "--url",
      databaseURL,
      "--format",
      "{{ json . }}",
    ],
    {
      cwd: path.join(repoRoot, "server"),
      label: "Atlas migration status",
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new LocalAcceptanceLifecycleError(
      "Atlas migration status",
      "Atlas migration status returned invalid JSON",
    );
  }
  const pending = Array.isArray(parsed?.Pending)
    ? parsed.Pending.length
    : Number(parsed?.Pending || 0);
  return {
    currentMigration: String(parsed?.Current || ""),
    pending,
  };
}

function exactDatabaseSQLName(databaseName) {
  if (!/^[a-z][a-z0-9_]{0,62}$/u.test(databaseName)) {
    throw new Error("database name is not a safe SQL identifier");
  }
  return `"${databaseName}"`;
}

function relativeRepoPath(repoRoot, filePath) {
  const relative = path.relative(repoRoot, filePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("evidence path left the repository");
  }
  return relative.split(path.sep).join("/");
}

// 验收程序属于本次构建。只在成功回执持久化后移除该文件，失败现场仍能复核。
export function buildAcceptanceProgram(outputDir, build) {
  if (realpathSync(outputDir) !== outputDir) throw new Error("验收输出路径不明确");
  const dir = mkdtempSync(path.join(outputDir, ".acceptance-build-"));
  const binary = path.join(dir, "plush-acceptance-server");
  const owner = lstatSync(dir);
  try {
    build(binary);
  } catch (error) {
    // 编译中断时只收走我们新建的空目录，保留诊断文件。
    if (realpathSync(dir) === dir && lstatSync(dir).ino === owner.ino && !readdirSync(dir).length) {
      rmdirSync(dir);
    }
    throw error;
  }
  const built = lstatSync(binary);
  if (!built.isFile() || built.nlink !== 1) throw new Error("验收程序身份异常");
  return {
    binary,
    finish(report) {
      if (report.status !== "passed" || report.cleanup?.complete !== true) return false;
      const current = lstatSync(binary);
      const parent = lstatSync(dir);
      if (
        realpathSync(dir) !== dir || owner.dev !== parent.dev || owner.ino !== parent.ino ||
        readdirSync(dir).length !== 1 || !current.isFile() || current.nlink !== 1 ||
        ["dev", "ino", "size", "ctimeMs"].some((key) => current[key] !== built[key])
      ) throw new Error("验收程序或目录发生变化，保留现场");
      unlinkSync(binary);
      rmdirSync(dir);
      if (existsSync(dir)) throw new Error("验收构建目录仍然存在");
      return true;
    },
  };
}

export function createDirectRuntime(context) {
  let program;
  let backend = null;
  let web = null;
  let activeDatabase = "";
  let webPort = context.webPort;
  let webURL = context.webURL;

  const databaseURL = (databaseName) =>
    replaceDatabaseName(context.baseDatabaseURL, databaseName, {
      allowRegisteredDevelopment: true,
    });
  const backendLogPath = (databaseName) =>
    path.join(context.outputDir, `backend-${databaseName}.log`);
  const psql = (databaseName, sql, label) =>
    runCommand(
      "psql",
      [
        databaseURL(databaseName),
        "-X",
        "--no-psqlrc",
        "-Atq",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        sql,
      ],
      { label },
    ).trim();

  return {
    finishProgram(report) { return program?.finish(report) ?? false; },
    async preflight(identity) {
      const head = runCommand("git", ["rev-parse", "HEAD"], {
        cwd: context.repoRoot,
        label: "Git HEAD readback",
      }).trim();
      const status = runCommand("git", ["status", "--porcelain"], {
        cwd: context.repoRoot,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        label: "Git source cleanliness",
      }).trim();
      if (head !== identity.commit || status) {
        throw new LocalAcceptanceLifecycleError(
          "preflight",
          "local acceptance lifecycle requires the exact clean requested commit",
        );
      }
      for (const command of ["atlas", "go", "pnpm", "psql"]) {
        runCommand("sh", ["-c", `command -v ${command}`], {
          label: `${command} availability`,
        });
      }
      program = buildAcceptanceProgram(context.outputDir, (binary) => runCommand(
        "go",
        [
          "build",
          "-ldflags",
          `-X main.Version=${identity.commit}`,
          "-o",
          binary,
          "./cmd/server",
        ],
        {
          cwd: path.join(context.repoRoot, "server"),
          label: "acceptance backend build",
        },
      ));
      writePrivateJSON(
        context.previewManifest,
        buildRuntimePreviewManifest(yoyoosunCustomerPackage),
      );
      return {
        sourceClean: true,
        commitVerified: true,
        target: `${REGISTERED_DATABASE_HOST}:${REGISTERED_DATABASE_PORT}`,
      };
    },
    async databaseExists(databaseName) {
      return (
        psql(
          "postgres",
          `SELECT count(*) FROM pg_database WHERE datname = '${databaseName}'`,
          "database existence check",
        ) === "1"
      );
    },
    async createDatabase(databaseName) {
      psql(
        "postgres",
        `CREATE DATABASE ${exactDatabaseSQLName(databaseName)}`,
        "acceptance database create",
      );
    },
    async migrateDatabase(databaseName) {
      const url = databaseURL(databaseName);
      atlasStatus(context.repoRoot, url);
      runCommand(
        "atlas",
        [
          "migrate",
          "apply",
          "--tx-mode",
          "all",
          "--dir",
          "file://internal/data/model/migrate",
          "--url",
          url,
        ],
        {
          cwd: path.join(context.repoRoot, "server"),
          label: "acceptance migration apply",
          maxBuffer: 64 * 1024 * 1024,
        },
      );
      const after = atlasStatus(context.repoRoot, url);
      if (!after.currentMigration || after.pending !== 0) {
        throw new LocalAcceptanceLifecycleError(
          "acceptance migration readback",
          "acceptance database migrations are incomplete",
        );
      }
      return after;
    },
    async startBackend(databaseName) {
      if (backend) throw new Error("acceptance backend is already running");
      activeDatabase = databaseName;
      backend = startLoggedService({
        command: program.binary,
        args: ["-conf", "./configs/dev/config.yaml"],
        cwd: path.join(context.repoRoot, "server"),
        env: {
          ...process.env,
          POSTGRES_DSN: databaseURL(databaseName),
          APP_JWT_SECRET: context.jwtSecret,
          APP_ADMIN_USERNAME: "admin",
          APP_ADMIN_PASSWORD: context.adminPassword,
          APP_AUTH_SMS_MODE: "mock",
          ERP_CUSTOMER_KEY: "yoyoosun",
          ERP_ALLOW_LOCAL_TEST_CUSTOMER_CONFIG: "1",
          ERP_DEBUG_ENV: "dev",
          ERP_DEBUG_SEED_ENABLED: "false",
          ERP_DEBUG_CLEANUP_ENABLED: "false",
          ERP_DEBUG_BUSINESS_CLEAR_ENABLED: "false",
          DEV_HTTP_PORT: String(context.httpPort),
        },
        logPath: backendLogPath(databaseName),
        label: "acceptance backend",
      });
      try {
        await waitForLoggedService(
          backend,
          async () => {
            await fetchOK(`${context.backendURL}/healthz`, "ok");
            await fetchOK(`${context.backendURL}/readyz`, "ready");
            return true;
          },
          "acceptance backend",
        );
      } catch (error) {
        await stopLoggedService(backend).catch(() => {});
        backend = null;
        activeDatabase = "";
        throw error;
      }
    },
    async verifyBackend(databaseName) {
      if (activeDatabase !== databaseName) {
        throw new Error("acceptance backend database binding drifted");
      }
      const digest = sha256(["database-v1", databaseName].join("\n"));
      const response = await fetch(
        `${context.backendURL}/readyz/runtime-identity`,
        {
          redirect: "error",
          headers: {
            Accept: "text/plain",
            "X-ERP-Runtime-Identity-Scope": "database-v1",
            "X-ERP-Expected-Runtime-Identity-SHA256": digest,
          },
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        },
      );
      const body = String(await response.text()).trim();
      if (
        response.redirected ||
        !response.ok ||
        body !== "runtime identity matched" ||
        response.headers.get("X-ERP-Runtime-Identity-Proof") !== "matched-v1"
      ) {
        throw new Error("acceptance backend runtime identity did not match");
      }
      return { runtimeIdentityProof: "matched-v1" };
    },
    async bootstrapFormalAccounts(databaseName) {
      const policy = resolveManualAcceptanceTarget({
        backendURL: context.backendURL,
        target: LOCAL_DEV_TARGET,
        datasetKey: MANUAL_ACCEPTANCE_DATASET_KEY,
        dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
        runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
        databaseName,
      });
      const result = await bootstrapManualAcceptanceFormalAccounts(policy, {
        password: context.rolePassword,
        adminPassword: context.adminPassword,
        targetConfirmation: manualAcceptanceTargetConfirmation(policy),
        formalAccountConfirmation:
          manualAcceptanceFormalAccountBootstrapConfirmation(policy),
      });
      return {
        created: result.created,
        verified: result.verified,
        accounts: result.accounts.length,
        runtimeIdentityProof: result.runtimeIdentityProof,
      };
    },
    async activateCustomerConfig(databaseName) {
      const policy = resolveManualAcceptanceTarget({
        backendURL: context.backendURL,
        target: LOCAL_DEV_TARGET,
        datasetKey: MANUAL_ACCEPTANCE_DATASET_KEY,
        dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
        runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
        databaseName,
      });
      const confirmation = manualAcceptanceTargetConfirmation(policy);
      const result = await runManualAcceptanceCustomerConfig({
        argv: [
          "--apply",
          "--preview-manifest",
          relativeRepoPath(context.repoRoot, context.previewManifest),
          "--out",
          relativeRepoPath(
            context.repoRoot,
            path.join(context.outputDir, "customer-config"),
          ),
          "--backend-url",
          context.backendURL,
          "--target",
          LOCAL_DEV_TARGET,
          "--database-name",
          databaseName,
          "--data-version",
          CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
          "--run-id",
          CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
        ],
        env: {
          MANUAL_ACCEPTANCE_TARGET_CONFIRM: confirmation,
          MANUAL_ACCEPTANCE_ADMIN_USERNAME: "admin",
          MANUAL_ACCEPTANCE_ADMIN_PASSWORD: context.adminPassword,
          MANUAL_ACCEPTANCE_PASSWORD: context.rolePassword,
        },
        repoRoot: context.repoRoot,
      });
      if (result.report?.status !== "completed") {
        throw new Error(
          "local customer configuration activation did not complete",
        );
      }
      return {
        revision: result.report.identity?.revision || result.manifest.revision,
        protocolCount: result.report.operations.length,
      };
    },
    async seedCoreReferences(databaseName) {
      const confirmation = [
        "SEED_MANUAL_ACCEPTANCE_CORE_REFERENCES",
        LOCAL_DEV_TARGET,
        databaseName,
        CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
        CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
      ].join(":");
      const output = runCommand(
        "bash",
        [
          "scripts/seed-core-demo-data.sh",
          "--references-only",
          "--expected-database",
          databaseName,
          "--confirm",
          confirmation,
        ],
        {
          cwd: context.repoRoot,
          env: {
            ...process.env,
            POSTGRES_DSN: databaseURL(databaseName),
          },
          label: "manual acceptance core reference seed",
          maxBuffer: 64 * 1024 * 1024,
        },
      );
      return parseManualAcceptanceCoreReferenceSeedReadback(output);
    },
    async applyManualDataset(databaseName, sourceScaleProfile) {
      const policy = resolveManualAcceptanceTarget({
        backendURL: context.backendURL,
        target: LOCAL_DEV_TARGET,
        datasetKey: MANUAL_ACCEPTANCE_DATASET_KEY,
        dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
        runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
        databaseName,
      });
      const confirmation = manualAcceptanceTargetConfirmation(policy);
      const result = await runManualAcceptanceDatasetCli(
        [
          "--apply",
          "--target",
          "local",
          "--data-version",
          CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
          "--run-id",
          CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
          "--source-scale-profile",
          sourceScaleProfile,
          "--backend-url",
          context.backendURL,
          "--database-name",
          databaseName,
          "--confirm",
          confirmation,
        ],
        {
          outputRoot: context.datasetOutputRoot,
          credentials: {
            rolePassword: context.rolePassword,
            adminPassword: context.adminPassword,
          },
        },
      );
      const report = result.report;
      const datasetEvidence = {
        ok: report?.ok === true,
        completedStages: result.report.stages.filter(
          (item) => item.status === "completed",
        ).length,
        report: relativeRepoPath(context.repoRoot, report.applyReportPath),
        dataVersion: report.dataVersion,
        chainDataDigest: report.chainDataDigest,
        chainVerificationDigest: report.chainVerificationDigest,
        startedAt: report.startedAt,
        completedAt: report.completedAt,
        durationMs: report.durationMs,
        stageTimings: report.stages.map(
          ({ key, status, startedAt, completedAt, durationMs }) => ({
            key,
            status,
            startedAt,
            completedAt,
            durationMs,
          }),
        ),
      };
      if (result.exitCode !== 0 || report?.ok !== true) {
        const error = new Error(
          `manual acceptance dataset failed at ${report?.failedStage || "unknown stage"}`,
        );
        error.datasetEvidence = datasetEvidence;
        throw error;
      }
      return datasetEvidence;
    },
    async startWeb() {
      if (web) throw new Error("acceptance web is already running");
      ({ webPort, webURL } = await allocateLocalAcceptanceWebEndpoint(
        context.repoRoot,
      ));
      web = startLoggedService({
        command: "pnpm",
        args: ["exec", "vite", "--config", "vite.config.mjs"],
        cwd: path.join(context.repoRoot, "web"),
        env: {
          ...process.env,
          ERP_DEV_CUSTOMER_KEY: "yoyoosun",
          ERP_VITE_PORT: String(webPort),
          ERP_VITE_HMR_CLIENT_PORT: String(webPort),
          API_ORIGIN: context.backendURL,
        },
        logPath: path.join(context.outputDir, "web.log"),
        label: "acceptance web",
      });
      try {
        await waitForLoggedService(
          web,
          () => fetchOK(`${webURL}/erp`),
          "acceptance web",
        );
      } catch (error) {
        await stopLoggedService(web).catch(() => {});
        web = null;
        throw error;
      }
    },
    async verifyWeb() {
      await fetchOK(`${webURL}/customer-config.js`);
      await fetchOK(`${webURL}/customer-assets/yoyoosun/favicon-yoyoosun.svg`);
      return { customerAssets: "passed", webPort };
    },
    async runManualBrowser(_dataset, { taskInformationOnly = false } = {}) {
      const targetRoot = path.join(
        context.datasetOutputRoot,
        CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
        "local",
      );
      const reportPath = path.join(targetRoot, "browser", taskInformationOnly ? "task-information-report.json" : "report.json");
      const report = await runManualAcceptanceBrowser({
        baseURL: webURL,
        backendURL: context.backendURL,
        password: context.rolePassword,
        reportPath,
        taskInformationOnly,
        sourceReportPath: manualAcceptanceDatasetStageReportPath({
          outputRoot: context.datasetOutputRoot,
          dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
          targetAlias: "local",
          stageKey: "source",
        }),
        factReportPath: manualAcceptanceDatasetStageReportPath({
          outputRoot: context.datasetOutputRoot,
          dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
          targetAlias: "local",
          stageKey: "facts",
        }),
        readinessReportPath: manualAcceptanceDatasetStageReportPath({
          outputRoot: context.datasetOutputRoot,
          dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
          targetAlias: "local",
          stageKey: "readiness",
        }),
        datasetReportPath: manualAcceptanceDatasetApplyReportPath({
          outputRoot: context.datasetOutputRoot,
          dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
          targetAlias: "local",
        }),
      });
      if (taskInformationOnly) {
        return {
          scope: "task-information",
          passed: report.summary.passed,
          accounts: report.summary.accounts,
          taskInformationChecks: report.summary.taskInformationChecks,
          shipments: report.summary.shipments,
          report: relativeRepoPath(context.repoRoot, reportPath),
        };
      }
      return {
        passed: report.summary?.passed === true,
        formalAccounts: report.summary?.formalAccountPassedCount || 0,
        mobileAccounts: report.summary?.formalMobileAccountPassedCount || 0,
        pages: report.summary?.targetPassedCount || 0,
        report: relativeRepoPath(context.repoRoot, reportPath),
      };
    },
    async stopBackend() {
      await stopLoggedService(backend);
      backend = null;
      activeDatabase = "";
    },
    async verifyBackendLogHygiene(databaseName) {
      const result = await inspectLocalAcceptanceBackendLogFile(
        backendLogPath(databaseName),
      );
      if (!result.passed) {
        throw new Error(
          `acceptance backend log hygiene failed: rate_limit=${result.rateLimitCount} committed_transaction_rollback=${result.committedTransactionRollbackCount}`,
        );
      }
      return result;
    },
    async cloneDatabase(sourceDatabase, targetDatabase) {
      psql(
        "postgres",
        `CREATE DATABASE ${exactDatabaseSQLName(targetDatabase)} TEMPLATE ${exactDatabaseSQLName(sourceDatabase)}`,
        "browser actions database clone",
      );
    },
    async runExceptionBrowser(databaseName) {
      const reportPath = localAcceptanceExceptionReportPath(
        context.datasetOutputRoot,
      );
      const env = {
        MANUAL_ACCEPTANCE_DEMO_PASSWORD: context.rolePassword,
        EXCEPTION_FLOW_BROWSER_CONFIRM: exceptionFlowConfirmation({
          backendURL: context.backendURL,
          databaseName,
        }),
      };
      const options = parseExceptionFlowArgs(
        [
          "--base-url",
          webURL,
          "--backend-url",
          context.backendURL,
          "--database-name",
          databaseName,
          "--report",
          relativeRepoPath(context.repoRoot, reportPath),
        ],
        env,
      );
      const report = await runExceptionFlowRealWriteBrowser(options);
      if (report.summary?.passed !== true) {
        throw new Error("exception flow browser report did not pass");
      }
      return {
        passed: true,
        flows: report.summary.passedFlowCount,
        report: relativeRepoPath(context.repoRoot, reportPath),
      };
    },
    async stopWeb() {
      await stopLoggedService(web);
      web = null;
    },
    async dropDatabase(databaseName) {
      psql(
        "postgres",
        `DROP DATABASE ${exactDatabaseSQLName(databaseName)} WITH (FORCE)`,
        "acceptance database cleanup",
      );
    },
  };
}

async function buildDirectContext({
  baseDatabaseURL,
  commit,
  out,
  repoRoot,
  runID,
}) {
  const parsed = parseDatabaseURL(baseDatabaseURL, {
    allowRegisteredDevelopment: true,
  });
  if (
    parsed.host !== REGISTERED_DATABASE_HOST ||
    parsed.port !== REGISTERED_DATABASE_PORT
  ) {
    throw new Error(
      `local acceptance lifecycle requires registered development PostgreSQL ${REGISTERED_DATABASE_HOST}:${REGISTERED_DATABASE_PORT}`,
    );
  }
  const identity = buildLocalAcceptanceLifecycleIdentity({ commit, runID });
  const outputDir = path.resolve(
    repoRoot,
    out ||
      path.join(LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT, identity.runID),
  );
  const relativeOutput = path.relative(repoRoot, outputDir);
  if (
    !relativeOutput ||
    relativeOutput.startsWith("..") ||
    path.isAbsolute(relativeOutput)
  ) {
    throw new Error(
      "local acceptance lifecycle output must stay in the repository",
    );
  }
  const { httpPort, webPort } = await allocateLocalAcceptancePorts(repoRoot);
  mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  return Object.freeze({
    repoRoot,
    baseDatabaseURL: replaceDatabaseName(baseDatabaseURL, "postgres", {
      allowRegisteredDevelopment: true,
    }),
    outputDir,
    datasetOutputRoot: path.join(
      repoRoot,
      "output",
      "qa",
      "manual-acceptance",
      "datasets",
      "lifecycle",
      identity.runID,
    ),
    previewManifest: path.join(outputDir, "customer-config-preview.json"),
    backendURL: `http://127.0.0.1:${httpPort}`,
    webURL: `http://127.0.0.1:${webPort}`,
    httpPort,
    webPort,
    adminPassword: randomSecret(),
    rolePassword: randomSecret(),
    jwtSecret: randomBytes(48).toString("base64url"),
  });
}

function parseArgs(argv) {
  const options = {
    commit: "",
    confirm: "",
    execute: false,
    out: "",
    runID: "",
    sourceScaleProfile: "acceptance",
    taskInformationOnly: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--execute") {
      options.execute = true;
      continue;
    }
    if (arg === "--task-information") {
      options.taskInformationOnly = true;
      continue;
    }
    if (["--commit", "--confirm", "--out", "--run-id", "--source-scale-profile"].includes(arg)) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value`);
      }
      options[
        {
          "--commit": "commit",
          "--confirm": "confirm",
          "--out": "out",
          "--run-id": "runID",
          "--source-scale-profile": "sourceScaleProfile",
        }[arg]
      ] = value;
      index += 1;
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  if (!options.commit) throw new Error("--commit is required");
  if (!options.runID) throw new Error("--run-id is required");
  options.sourceScaleProfile = normalizeManualAcceptanceSourceScaleProfile(options.sourceScaleProfile);
  assertAcceptanceScope(options.taskInformationOnly, options.sourceScaleProfile);
  return options;
}

const isDirectRun =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  const controller = new AbortController();
  const interrupt = (signal) => controller.abort(new Error(`interrupted by ${signal}`));
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  try {
    const options = parseArgs(process.argv.slice(2));
    const identity = buildLocalAcceptanceLifecycleIdentity(options);
    if (!options.execute) {
      process.stdout.write(
        `${JSON.stringify(
          {
            mode: "plan",
            writesDatabase: false,
            startsServices: false,
            ...identity,
            scope: options.taskInformationOnly ? "task-information" : "full",
            sourceScaleProfile: options.sourceScaleProfile,
            boundary: {
              registeredDevelopmentPostgresOnly: true,
              isolatedPorts: true,
              automaticCleanup: true,
              customerUAT: false,
            },
          },
          null,
          2,
        )}\n`,
      );
    } else {
      if (options.confirm !== identity.confirmation) {
        throw new Error(`--confirm must equal ${identity.confirmation}`);
      }
      const baseDatabaseURL = String(
        process.env[LOCAL_ACCEPTANCE_DATABASE_BASE_URL_ENV] || "",
      );
      if (!baseDatabaseURL) {
        throw new Error(
          `${LOCAL_ACCEPTANCE_DATABASE_BASE_URL_ENV} is required`,
        );
      }
      const repoRoot = path.resolve(import.meta.dirname, "../..");
      const context = await buildDirectContext({
        baseDatabaseURL,
        commit: options.commit,
        out: options.out,
        repoRoot,
        runID: options.runID,
      });
      const runtime = createDirectRuntime(context);
      const report = await runLocalAcceptanceLifecycle({
        commit: options.commit,
        runID: options.runID,
        runtime,
        signal: controller.signal,
        sourceScaleProfile: options.sourceScaleProfile,
        taskInformationOnly: options.taskInformationOnly,
      });
      const reportPath = writePrivateJSON(
        path.join(context.outputDir, "receipt.json"),
        report,
      );
      const programRemoved = runtime.finishProgram(report);
      const scopeLabel = options.taskInformationOnly ? " scope=task-information" : "";
      process.stdout.write(
        `[local-acceptance-lifecycle] status=${report.status} run=${report.runID} cleanup=${report.cleanup.complete ? "complete" : "failed"} report=${relativeRepoPath(repoRoot, reportPath)}${scopeLabel} binaryRemoved=${programRemoved}\n`,
      );
      if (report.status !== "passed") process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`[local-acceptance-lifecycle] ${safeError(error)}\n`);
    process.exitCode = 1;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}
