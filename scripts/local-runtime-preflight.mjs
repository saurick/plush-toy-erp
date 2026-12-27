#!/usr/bin/env node
import { execFile as execFileCallback } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  readActiveRuntimeBundle,
  verifyBundleDatabase,
  verifyLocalRuntimeIdentity,
} from "./local-runtime-bundle.mjs";
import {
  configuredDatabaseURL,
  readLocalDatabaseRoles,
  verifyAuditRole,
} from "./local-database-roles.mjs";

import {
  defaultAPIOrigin,
  evaluateMigrationStatus,
  isLoopbackAPIOrigin,
  normalizeAPIOrigin,
} from "./local-runtime-preflight-core.mjs";

export {
  evaluateMigrationStatus,
  isLoopbackAPIOrigin,
  normalizeAPIOrigin,
} from "./local-runtime-preflight-core.mjs";

const execFileAsync = promisify(execFileCallback);
const repoRoot = path.resolve(import.meta.dirname, "..");
const serverRoot = path.join(repoRoot, "server");
const expectedHealthBodies = Object.freeze({
  healthz: "ok",
  readyz: "ready",
});

export const LOCAL_RUNTIME_RECOVERY_MODE = "database-migration";
export const LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS = 15_000;
const RECOVERABLE_WEB_PREFLIGHT_CODES = new Set([
  "database_migration_pending",
  "local_backend_unavailable",
  "local_backend_start_failed",
  "workspace_migration_invalid",
  "database_config_unavailable",
  "database_status_unavailable",
  "database_programmability_blocked",
  "local_runtime_preflight_timeout",
  "local_runtime_preflight_failed",
]);

export class LocalRuntimePreflightError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "LocalRuntimePreflightError";
    this.code = code;
    this.recoveryMode = LOCAL_RUNTIME_RECOVERY_MODE;
  }
}

export function isRecoverableWebRuntimePreflightError(error) {
  return (
    error instanceof LocalRuntimePreflightError &&
    error.recoveryMode === LOCAL_RUNTIME_RECOVERY_MODE &&
    RECOVERABLE_WEB_PREFLIGHT_CODES.has(error.code)
  );
}

function writeLine(runtime, message) {
  const writer =
    runtime.writeLine || ((line) => process.stdout.write(`${line}\n`));
  writer(message);
}

function commandFailureDetails(error) {
  const streams = [error?.stdout, error?.stderr]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join("\n");
  const output = streams || String(error?.diagnostic || "").trim();
  return output.length > 4000 ? `${output.slice(0, 4000)}\n...` : output;
}

function migrationStatusFailureMessage(error) {
  // execFile exposes stderr directly; the restart executor wraps it in diagnostic.
  // Atlas errors can include the login name, connection string and command line.
  const evidence = String(error?.stderr || error?.diagnostic || "");
  const exitCode = error?.exitCode ?? error?.code;
  let reason;
  if (exitCode === "ENOENT")
    reason = "当前启动环境找不到 atlas 命令，请检查安装位置和 PATH";
  else if (/no route to host|network is unreachable|connect: operation not permitted/iu.test(evidence))
    reason = "当前启动进程无法连到数据库网络，请检查网络连通性；macOS 还需核对发起应用的本地网络权限";
  else if (/connection refused/iu.test(evidence))
    reason = "数据库端口拒绝连接，请核对数据库地址、端口和服务状态";
  else if (/no such host|could not translate host name/iu.test(evidence))
    reason = "无法解析数据库主机名，请核对数据库地址和域名解析";
  else if (/password authentication failed|SQLSTATE 28P01/iu.test(evidence))
    reason = "数据库身份验证失败，请核对本地开发库的连接凭据";
  else if (/permission denied|SQLSTATE 42501/iu.test(evidence))
    reason = "读取迁移状态时权限不足，请核对报错环境的读取权限";
  else if (/i\/o timeout|connection timed out|context deadline exceeded/iu.test(evidence))
    reason = "连接数据库或读取状态超时，请核对网络和服务状态";
  else
    reason = Number.isInteger(exitCode) ? `Atlas 退出码 ${exitCode}` : "Atlas 状态命令执行失败";
  return `无法读取开发数据库迁移状态：${reason}。可在 server 目录执行 make migrate_status 只读复查`;
}

async function runCommand(
  command,
  args,
  options,
  runtime,
  failureMessage,
  {
    includeOutput = false,
    code = "local_runtime_preflight_failed",
    stage = "本地运行预检",
  } = {},
) {
  const execFile = runtime.execFile || execFileAsync;
  runtime.onStage?.(stage);
  try {
    return await execFile(command, args, {
      ...options,
      timeout: LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS,
      signal: runtime.signal,
    });
  } catch (error) {
    const deadlineReached =
      runtime.signal?.aborted && runtime.signal.reason?.name === "TimeoutError";
    if (runtime.signal?.aborted && !deadlineReached)
      runtime.signal.throwIfAborted();
    // The runtime executor and Node execFile report timeouts differently.
    const timedOut =
      deadlineReached ||
      error?.code === "migration_command_timeout" ||
      error?.code === "ETIMEDOUT" ||
      (error?.killed === true && error?.signal === "SIGTERM" && error?.code == null);
    const details = includeOutput ? commandFailureDetails(error) : "";
    const failure = new LocalRuntimePreflightError(
      timedOut ? "local_runtime_preflight_timeout" : code,
      timedOut
        ? `${stage}超时（预检限时 ${LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS / 1000} 秒）；检查未完成，本次启动已停止，可在恢复页重新检查`
        : typeof failureMessage === "function" ? failureMessage(error) : failureMessage,
    );
    failure.diagnostic = details;
    throw failure;
  }
}

// These fixed read-only commands need no caller-provided Node preload or
// module search path. Preserve the native guard's job and budget context.
function startupCheckEnv() {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;
  return env;
}

export async function checkLocalDatabaseMigrations(runtime = {}) {
  try {
    const active = runtime.useFixedRuntime
      ? await (runtime.readActiveBundle || readActiveRuntimeBundle)(repoRoot)
      : null;
    if (active) {
      if (runtime.verifyActiveBundle) await runtime.verifyActiveBundle(active);
      else {
        const configured = await configuredDatabaseURL(repoRoot);
        const roles = readLocalDatabaseRoles(repoRoot, configured);
        await verifyAuditRole(roles.audit);
        await verifyBundleDatabase(repoRoot, active, roles.audit);
      }
      writeLine(
        runtime,
        `[local-preflight] 固定运行版本 ${active.id} 与数据库 ${active.migrationVersion} 已核对；候选工作区单独验证`,
      );
      return {
        ok: true,
        currentVersion: active.migrationVersion,
        pendingFiles: 0,
        bundleId: active.id,
      };
    }
  } catch {
    throw new LocalRuntimePreflightError(
      "database_status_unavailable",
      "固定运行版本与数据库未能通过核对；业务启动已停止，可在恢复页检查状态",
    );
  }
  await runCommand(
    "bash",
    [path.join(repoRoot, "scripts/qa/db-guard.sh"), "--runtime-preflight"],
    {
      cwd: repoRoot,
      env: { ...startupCheckEnv(), SKIP_DB_GUARD: "" },
      maxBuffer: 4 * 1024 * 1024,
    },
    runtime,
    "工作区数据库规则检查未通过；请按 db-guard 诊断处理后重试",
    {
      includeOutput: true,
      code: "workspace_migration_invalid",
      stage: "工作区数据库规则检查",
    },
  );
  writeLine(runtime, "[local-preflight] 工作区数据库规则检查通过");

  const dbURLResult = await runCommand(
    "go",
    ["run", "./cmd/dburl", "-conf", "./configs/dev/config.yaml"],
    {
      cwd: serverRoot,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      maxBuffer: 1024 * 1024,
    },
    runtime,
    "无法解析本地开发数据库配置；请检查 config.local.yaml 或 POSTGRES_DSN",
    { code: "database_config_unavailable", stage: "开发数据库配置读取" },
  );
  const databaseURL = String(dbURLResult.stdout || "").trim();
  if (!databaseURL) {
    throw new LocalRuntimePreflightError(
      "database_config_unavailable",
      "本地开发数据库地址为空；请检查本地数据库配置",
    );
  }

  const atlasResult = await runCommand(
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
      cwd: serverRoot,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      maxBuffer: 4 * 1024 * 1024,
    },
    runtime,
    migrationStatusFailureMessage,
    { code: "database_status_unavailable", stage: "开发数据库迁移状态读取" },
  );

  let status;
  try {
    status = JSON.parse(String(atlasResult.stdout || ""));
  } catch {
    throw new LocalRuntimePreflightError(
      "database_status_unavailable",
      "Atlas migration 状态输出无法识别；请检查 Atlas 与数据库连接，未执行任何 migration",
    );
  }

  const result = evaluateMigrationStatus(status);
  if (!result.ok) {
    throw new LocalRuntimePreflightError(
      "database_migration_pending",
      `开发数据库 migration 未到最新版本（applied=${result.appliedFiles}/${result.availableFiles}, pending=${result.pendingFiles}）；请在 server 目录运行 make migrate，常规变更通过备份恢复验证后自动执行，超出自动范围时先审查计划；启动预检本身不会自动 apply`,
    );
  }

  await runCommand(
    "node",
    [
      path.join(repoRoot, "scripts/qa/database-programmability.mjs"),
      "--database-url-env",
      "PLUSH_DATABASE_PROGRAMMABILITY_URL",
      "--runtime-preflight",
    ],
    {
      cwd: repoRoot,
      env: {
        ...startupCheckEnv(),
        PLUSH_DATABASE_PROGRAMMABILITY_URL: databaseURL,
      },
      maxBuffer: 4 * 1024 * 1024,
    },
    runtime,
    "开发数据库仍含自定义 Function、Procedure 或非内部 Trigger；请先完成受控 migration 清理",
    {
      includeOutput: true,
      code: "database_programmability_blocked",
      stage: "开发数据库自定义对象检查",
    },
  );

  writeLine(
    runtime,
    `[local-preflight] 开发数据库 migration 已是最新版本（${result.currentVersion}，${result.appliedFiles}/${result.availableFiles}）`,
  );
  writeLine(
    runtime,
    "[local-preflight] non-system-schema function=0 procedure=0 non-internal-trigger=0",
  );
  return result;
}

async function fetchEndpoint(url, expectedBody, runtime) {
  const fetchImpl = runtime.fetch || globalThis.fetch;
  const timeoutMs = runtime.endpointTimeoutMs || 10_000;
  const retryIntervalMs = runtime.retryIntervalMs || 250;
  const sleep =
    runtime.sleep ||
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + timeoutMs;
  let lastStatus = "unreachable";

  while (Date.now() <= deadline) {
    runtime.signal?.throwIfAborted();
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      Math.min(2_000, timeoutMs),
    );
    try {
      const response = await fetchImpl(url, {
        signal: runtime.signal
          ? AbortSignal.any([runtime.signal, controller.signal])
          : controller.signal,
        redirect: "manual",
        headers: { Accept: "text/plain" },
      });
      const body = String(await response.text()).trim();
      if (response.ok && body === expectedBody) {
        return { status: response.status, body };
      }
      lastStatus = `HTTP ${response.status}`;
    } catch {
      lastStatus = "unreachable";
    } finally {
      clearTimeout(timeout);
    }

    runtime.signal?.throwIfAborted();

    if (Date.now() <= deadline) {
      await sleep(retryIntervalMs);
    }
  }

  throw new Error(`${url} 未就绪（${lastStatus}）`);
}

export async function checkBackendReadiness(apiOrigin, runtime = {}) {
  const normalizedOrigin = normalizeAPIOrigin(apiOrigin);
  for (const [endpoint, expectedBody] of Object.entries(expectedHealthBodies)) {
    const url = new URL(`/${endpoint}`, `${normalizedOrigin}/`).toString();
    await fetchEndpoint(url, expectedBody, runtime);
    writeLine(runtime, `[local-preflight] 后端 ${endpoint} 通过：${url}`);
  }
  if (isLoopbackAPIOrigin(normalizedOrigin)) {
    const active = await (runtime.readActiveBundle || readActiveRuntimeBundle)(
      repoRoot,
    );
    if (active)
      await verifyLocalRuntimeIdentity(
        active,
        normalizedOrigin,
        "plush_erp",
        runtime.fetch || fetch,
      );
  }
  return { apiOrigin: normalizedOrigin, ready: true };
}

export async function runWebRuntimePreflight(
  { apiOrigin = defaultAPIOrigin, frontendOnly = false } = {},
  runtime = {},
) {
  const normalizedOrigin = normalizeAPIOrigin(apiOrigin);
  if (frontendOnly) {
    writeLine(
      runtime,
      "[local-preflight] 前端降级模式：已显式跳过数据库与后端检查；登录/RPC 不可作为有效验证证据",
    );
    return { complete: false, frontendOnly: true, apiOrigin: normalizedOrigin };
  }

  const checkDatabase = runtime.checkDatabase || checkLocalDatabaseMigrations;
  const checkBackend = runtime.checkBackend || checkBackendReadiness;
  if (isLoopbackAPIOrigin(normalizedOrigin)) {
    await checkDatabase(runtime);
  } else {
    writeLine(
      runtime,
      `[local-preflight] 使用外部后端 ${normalizedOrigin}；本地不读取其数据库，migration 由目标环境发布门禁证明`,
    );
  }
  try {
    await checkBackend(normalizedOrigin, runtime);
  } catch (error) {
    if (!isLoopbackAPIOrigin(normalizedOrigin)) throw error;
    throw new LocalRuntimePreflightError(
      "local_backend_unavailable",
      "本地后端 health / ready 未就绪；普通业务运行保持阻断，可进入数据库迁移恢复页检查 migration 或重启后端",
    );
  }
  return { complete: true, frontendOnly: false, apiOrigin: normalizedOrigin };
}

function parseArgs(argv) {
  const options = {
    mode: "database",
    apiOrigin: process.env.API_ORIGIN || defaultAPIOrigin,
    frontendOnly: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--mode") {
      options.mode = next || "";
      index += 1;
    } else if (arg === "--api-origin") {
      options.apiOrigin = next || "";
      index += 1;
    } else if (arg === "--frontend-only") {
      options.frontendOnly = true;
    } else if (arg !== "--") {
      throw new Error(`未知参数：${arg}`);
    }
  }
  if (!["database", "web"].includes(options.mode)) {
    throw new Error(`未知 preflight mode：${options.mode}`);
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.mode === "database") {
    await checkLocalDatabaseMigrations();
    return;
  }
  await runWebRuntimePreflight(options);
}

const isDirectRun =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main().catch((error) => {
    process.stderr.write(`[local-preflight] ${error.message}\n`);
    if (error.diagnostic) process.stderr.write(`${error.diagnostic}\n`);
    process.exit(1);
  });
}
