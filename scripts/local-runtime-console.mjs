import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { loadDevPorts } from "./dev-ports.mjs";
import {
  normalizeNodeRuntimeCommand,
  runProcessInspection,
} from "./dev-process-inspection.mjs";
import {
  bindLogViewer,
  formatTerminalMessage,
  highlightTerminalText,
  terminalColorEnabled,
  writeTerminalMessage,
  redactLogText as plainText,
  redactLogValue,
} from "./terminal-log.mjs";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const LOG_DIRECTORY = "output/dev-workbench/database-migration-runtime";
const ACTIVE_FILE = "output/dev-workbench/runtime-bundles/active.json";
const writeLine = (line) => process.stdout.write(`${line}\n`);

export function writeRuntimeProgress(
  message,
  write = writeLine,
  { color = terminalColorEnabled(), tone = "info" } = {},
) {
  write(
    formatTerminalMessage(
      `[local-runtime] ${new Date().toLocaleTimeString("zh-CN", { hour12: false })} ${message}`,
      { color, tone },
    ),
  );
}

const LEVEL_COLORS = { DEBUG: 90, INFO: 36, WARN: 33, ERROR: 31, FATAL: 31 };
const SERVICE_FIELDS = ["service.id", "service.name", "service.version"];
const TARGET_FIELDS = new Set([
  "address",
  "database",
  "tls_policy",
  "config_source",
  "customer_key",
  "endpoint",
  "bucket",
  "log_debug",
  "sql_debug",
  "mode",
]);
const LEVELS = Object.keys(LEVEL_COLORS);
const DEFAULT_LOG_OPTIONS = Object.freeze({
  level: "INFO",
  match: "",
  full: false,
});
const SUMMARY_CHARACTERS = 160;

export function parseRuntimeLogOptions(argv) {
  const logOptions = { ...DEFAULT_LOG_OPTIONS };
  const args = [];
  for (const arg of argv) {
    if (arg.startsWith("--log-level=")) {
      const level = arg.slice("--log-level=".length).toUpperCase();
      if (!LEVELS.includes(level))
        throw new Error("日志级别必须为 DEBUG、INFO、WARN、ERROR 或 FATAL");
      logOptions.level = level;
    } else if (arg.startsWith("--log-match=")) {
      const match = arg.slice("--log-match=".length);
      if (!match.trim() || /[\u0000-\u001f\u007f]/u.test(match))
        throw new Error("日志关键词不能为空或包含控制字符");
      logOptions.match = match;
    } else if (arg === "--log-full") {
      logOptions.full = true;
    } else {
      args.push(arg);
    }
  }
  return { args, logOptions };
}

function runtimeLogOptionArgs({ level, match, full } = DEFAULT_LOG_OPTIONS) {
  return [
    ...(level && level !== DEFAULT_LOG_OPTIONS.level
      ? [`--log-level=${level}`]
      : []),
    ...(match ? [`--log-match=${match}`] : []),
    ...(full ? ["--log-full"] : []),
  ];
}

function logEntry(line) {
  try {
    const entry = JSON.parse(line);
    return entry && Object.hasOwn(LEVEL_COLORS, entry.level) ? redactLogValue(entry) : null;
  } catch {
    return null;
  }
}

// A Go panic or bootstrap line can precede the JSON logger. Do not invent
// a timestamp or a request identifier for these legacy text records.
export function runtimeLogRecord(line) {
  const entry = logEntry(line);
  if (entry) return entry;
  const msg = redactLogValue(line);
  const level = /^(?:panic:|fatal error:|FATAL\b)/iu.test(msg) ? "FATAL"
    : /^ERROR\b/iu.test(msg) ? "ERROR"
    : /^WARN(?:ING)?\b/iu.test(msg) ? "WARN"
    : /^DEBUG\b/iu.test(msg) ? "DEBUG" : "INFO";
  return { ts: null, level, msg };
}

function summarizeLogValue(value) {
  const characters = Array.from(value.replace(/\s+/gu, " "));
  return characters.length > SUMMARY_CHARACTERS
    ? `${characters.slice(0, SUMMARY_CHARACTERS).join("")}…（省略 ${characters.length - SUMMARY_CHARACTERS} 字）`
    : characters.join("");
}

// safeServerLogging records latency in seconds. This threshold affects only
// the local terminal, never server timeouts, metrics or the original log.
const SLOW_RPC_SECONDS = 1;

function successfulRpcPrefix(entry) {
  if (
    entry.level !== "INFO" || entry.msg !== "request completed" ||
    entry.kind !== "server" || entry.component !== "http" ||
    entry.operation !== "/jsonrpc.v1.Jsonrpc/PostJsonrpc" ||
    entry.outcome !== "success" || entry.code !== 0 || entry.rpc_result_code !== 0 ||
    !Number.isFinite(entry.latency) || entry.latency < 0 ||
    !entry["rpc.service"] || !entry["rpc.method"]
  ) return null;
  const service = entry["rpc.service"];
  const method = entry["rpc.method"];
  const prefix = `jsonrpc.post url=${service} method=${method} id=`;
  if (typeof entry.request !== "string" || !entry.request.startsWith(prefix)) return null;
  return prefix;
}

function compactRpc(entry, color) {
  const prefix = successfulRpcPrefix(entry);
  if (!prefix) return null;
  const operation = summarizeLogValue(plainText(`${entry["rpc.service"]}.${entry["rpc.method"]}`));
  const id = summarizeLogValue(plainText(entry.request.slice(prefix.length)));
  const duration = (entry.latency * 1000).toFixed(1);
  const slow = entry.latency >= SLOW_RPC_SECONDS;
  const result = highlightTerminalText(slow ? "慢请求（成功）" : "成功", slow ? "warning" : "success", { color });
  return `${highlightTerminalText(operation, "detail", { color })} ${result} ${duration} ms${id ? " id=" + id : ""}`;
}

const RPC_ENVELOPE = new Set([
  "kind", "component", "operation", "outcome", "code", "rpc_result_code",
  "latency", "rpc.service", "rpc.method", "request",
]);

export function formatRuntimeLogLine(
  line,
  { color = false, full = false } = {},
) {
  const entry = logEntry(line);
  if (!entry) {
    const text = plainText(line);
    if (/^(?:panic:|fatal error:|FATAL\b|ERROR\b)/iu.test(text))
      return highlightTerminalText(text, "error", { color });
    if (/^WARN(?:ING)?\b/u.test(text))
      return highlightTerminalText(text, "warning", { color });
    return text;
  }
  return formatLogEntry(entry, color, full);
}

function formatLogEntry(entry, color, full) {
  const expanded =
    full || LEVELS.indexOf(entry.level) >= LEVELS.indexOf("WARN");
  const timestamp = Date.parse(entry.ts);
  const time = Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleTimeString("zh-CN", { hour12: false })
    : plainText(entry.ts || "");
  const level = color
    ? `\u001b[${LEVEL_COLORS[entry.level]}m${entry.level.padEnd(5)}\u001b[0m`
    : entry.level.padEnd(5);
  const moduleKey = ["logger.name", "module", "component"].find(
    (key) => entry[key],
  );
  const module = moduleKey ? entry[moduleKey] : "";
  const location = module || entry.caller;
  const context = location ? ` [${plainText(location)}]` : "";
  const caller =
    expanded && module && entry.caller ? ` [${plainText(entry.caller)}]` : "";
  const text = plainText(entry.msg || "");
  const messageTone =
    entry.level === "WARN"
      ? "warning"
      : ["ERROR", "FATAL"].includes(entry.level)
        ? "error"
        : "";
  const rpc = expanded ? null : compactRpc(entry, color);
  const message = rpc || highlightTerminalText(
    expanded ? text.replaceAll("\n", "\n  ") : summarizeLogValue(text),
    messageTone,
    { color },
  );
  const details = Object.entries(entry)
    .filter(
      ([key, value]) =>
        !(rpc && RPC_ENVELOPE.has(key)) &&
        ![
          "ts",
          "level",
          "caller",
          "msg",
          moduleKey,
          ...SERVICE_FIELDS,
        ].includes(key) &&
        value !== "" &&
        value !== null &&
        value !== undefined &&
        (expanded ||
          !["span.id", "trace_link_id", "trace_sampled"].includes(key)) &&
        !(key === "trace_sampled" && value === false),
    )
    .map(([key, value]) => {
      const text = plainText(
        typeof value === "object" ? JSON.stringify(value) : value,
      );
      const displayValue = expanded
        ? text.replaceAll("\n", "\n    ")
        : summarizeLogValue(text);
      return `${plainText(key)}=${TARGET_FIELDS.has(key) ? highlightTerminalText(displayValue, "detail", { color }) : displayValue}`;
    });
  const separator = expanded ? "\n  " : " ";
  return `${time ? `${time} ` : ""}${level}${context}${caller} ${message}${details.length ? `${separator}${details.join(separator)}` : ""}`;
}

function defaultLogView({ level, full, match }) {
  return level === "INFO" && !full && !match;
}

const ROUTINE_STARTUP = new Set([
  "tracer provider initialized", "postgres dsn overridden from env", "runtime configuration",
  "postgres connecting", "postgres connected", "auth sms provider initialized",
  "attachment storage configured", "jsonrpcDispatcher created",
  "template pdf warmup started", "template pdf warmup success",
  "process runtime workflow reconciliation started",
  // Local Vite serves the UI, so the default container asset mount is optional.
  "http static dir not found or not dir: /app/public, skip static handler",
]);

const ROUTINE_RPC_FIELDS = new Set([
  ...RPC_ENVELOPE, ...SERVICE_FIELDS, "ts", "level", "caller", "logger.name", "msg",
  "actor_id", "request_id", "span.id", "trace.id", "task.id", "trace_link_id", "trace_sampled",
]);

function routineSuccess(entry, startup) {
  if (entry.level !== "INFO" || entry.error || entry.err || entry.reason ||
      entry.stack || entry.warning || entry.warn) return false;
  if (entry["logger.name"] === "server.http") {
    // Any non-empty extension can carry diagnostics that the viewer does
    // not understand yet. Leave those visible until the producer is known.
    return Boolean(successfulRpcPrefix(entry)) && entry.latency < SLOW_RPC_SECONDS &&
      Object.entries(entry).every(([key, value]) =>
        ROUTINE_RPC_FIELDS.has(key) || value === "" || value == null);
  }
  if (!startup) return false;
  // Suppress only known successful initialization messages. Unknown text,
  // rejected operations and partial records remain visible.
  return ROUTINE_STARTUP.has(entry.msg) ||
    /^(?:rbac seed completed permissions=\d+ roles=\d+|admin token generator init ok, expire=[\d.hms]+|admin_users admin already exists, skip create username=\S+|\[HTTP\] server listening on: \S+|Login admin success admin_id=\d+|\[auth\] user logout uid=\d+ id=runtime-upgrade-check)$/u.test(entry.msg);
}

function readableEntry(entry) {
  const operation = entry["rpc.service"] && entry["rpc.method"]
    ? `${entry["rpc.service"]}.${entry["rpc.method"]}` : "";
  const rpc = entry.msg === "request completed" && operation;
  const readiness = entry.operation === "server.http.readyz";
  const summary = [];
  if (readiness && entry.msg === "dependency not ready") {
    const component = entry.component === "postgres" ? "数据库"
      : entry.component === "template_pdf_warmup" ? "PDF 模板预热" : "依赖服务";
    summary.push(`${component}尚未就绪，后端暂不可用`);
  } else if (readiness && entry.msg === "dependencies ready") {
    summary.push("依赖已就绪，后端已恢复可用");
  } else if (rpc) {
    const failed = ["ERROR", "FATAL"].includes(entry.level) || entry.outcome === "error";
    const outcome = failed ? "请求失败"
      : entry.outcome === "canceled" ? "请求已取消"
      : entry.outcome === "rejected" ? "业务拒绝"
      : entry.error || entry.err || entry.warning || entry.warn || entry.reason || entry.degraded
        ? "请求带有诊断"
        : successfulRpcPrefix(entry) ? (entry.latency >= SLOW_RPC_SECONDS ? "慢请求（成功）" : "请求成功")
          : "请核对请求结果";
    summary.push(`${operation} ${outcome}`);
  } else {
    summary.push(typeof entry.msg === "string" && entry.msg.trim() ? entry.msg : "运行诊断");
  }
  if (Number.isFinite(entry.latency) && entry.latency >= 0)
    summary[0] += ` ${(entry.latency * 1000).toFixed(1)} ms`;
  const code = entry.rpc_result_code || entry.code || (entry.status >= 400 ? entry.status : null);
  if (code) summary.push(`返回码 ${code}`);
  for (const key of ["reason", "error", "err", "warning", "warn", "detail"]) {
    const value = entry[key];
    if (typeof value === "string" && value.trim() && !summary.includes(value))
      summary.push(value);
  }
  // Show a short literal search key; the full ID remains in the file.
  if (typeof entry.request_id === "string" && entry.request_id)
    summary.push(`请求 ${entry.request_id.length > 20 ? entry.request_id.slice(0, 12) : entry.request_id}`);
  const slow = rpc && entry.latency >= SLOW_RPC_SECONDS;
  const text = summary.map(part => summarizeLogValue(part.split("\n")[0])).join(" · ");
  const label = entry["logger.name"] || entry.module || entry.component;
  return {
    ts: entry.ts,
    level: entry.level,
    module: rpc || readiness ? undefined : label,
    msg: text,
    slow,
  };
}

function createLogWriter(write, color, logOptions) {
  let previousService = "";
  return (line, startup = false) => {
    if (startup && defaultLogView(logOptions) &&
        /^(?:\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d maxprocs: Leaving GOMAXPROCS=\d+: CPU quota undefined|using conf path: \S+)$/u.test(line)) return;
    const entry = logEntry(line);
    // Kratos configuration messages use a plain DEBUG prefix before JSON
    // logging is configured. Other plain diagnostics remain unfiltered.
    if (
      /^DEBUG msg=/u.test(line) &&
      LEVELS.indexOf(logOptions.level) > LEVELS.indexOf("DEBUG")
    )
      return;
    if (entry) {
      if (defaultLogView(logOptions) && routineSuccess(entry, startup)) return;
      if (
        LEVELS.indexOf(entry.level) < LEVELS.indexOf(logOptions.level) ||
        (logOptions.match &&
          !plainText(line).includes(logOptions.match) &&
          !formatRuntimeLogLine(line).includes(logOptions.match) &&
          !formatRuntimeLogLine(line, { full: true }).includes(
            logOptions.match,
          ))
      )
        return;
      const service = (defaultLogView(logOptions) ? ["service.name"] : SERVICE_FIELDS)
        .filter((key) => entry[key])
        .map((key) => `${key}=${plainText(entry[key])}`)
        .join(" ");
      if (service && service !== previousService) {
        write(
          formatTerminalMessage(`[local-runtime] ${service}`, {
            tone: "detail",
            color,
          }),
        );
        previousService = service;
      }
    }
    if (entry && !logOptions.full && logOptions.level !== "DEBUG" && !logOptions.match) {
      const { slow, ...human } = readableEntry(entry);
      const emphasize = slow && entry.level === "INFO";
      const text = formatLogEntry(human, color && !emphasize, false);
      write(emphasize ? highlightTerminalText(text, "warning", { color }) : text);
      return;
    }
    write(entry ? formatLogEntry(entry, color, logOptions.full)
      : formatRuntimeLogLine(line, { color, full: logOptions.full }));
  };
}

// Read backwards in bounded chunks; opening logs must not load hours of SQL
// into memory. Byte offsets also keep multibyte messages intact.
function recentLogStart(descriptor, minimum, end, lines) {
  let cursor = end;
  let remaining = lines === 0 ? 1 : lines;
  const buffer = Buffer.alloc(64 * 1024);
  if (end > minimum) {
    fs.readSync(descriptor, buffer, 0, 1, end - 1);
    if (lines > 0 && buffer[0] === 10) remaining += 1;
  }
  while (cursor > minimum) {
    const start = Math.max(minimum, cursor - buffer.length);
    const count = fs.readSync(descriptor, buffer, 0, cursor - start, start);
    for (let index = count - 1; index >= 0; index -= 1) {
      if (buffer[index] === 10 && --remaining === 0) return start + index + 1;
    }
    cursor = start;
  }
  return minimum;
}

export function readRuntimeLogPlan(runtime, recentLines = 50) {
  const descriptor = fs.openSync(runtime.logFile, "r");
  try {
    const size = fs.fstatSync(descriptor).size;
    const start = runtime.logStartOffset ?? 0;
    if (!Number.isSafeInteger(start) || start < 0 || start > size)
      throw new Error("启动日志位置与当前文件不一致；请检查日志文件");
    let startupEnd = runtime.startupLogEndOffset;
    if (startupEnd === undefined) {
      // A process already running when the viewer is updated has no startup
      // checkpoint yet. Show its beginning as well as the recent output.
      const buffer = Buffer.alloc(Math.min(size - start, 64 * 1024));
      fs.readSync(descriptor, buffer, 0, buffer.length, start);
      startupEnd = start + Math.max(0, buffer.lastIndexOf(10) + 1);
    }
    if (
      !Number.isSafeInteger(startupEnd) ||
      startupEnd < start ||
      startupEnd > size
    )
      throw new Error("启动日志范围与当前文件不一致；请检查日志文件");
    // The process may have been writing a record when readiness completed.
    startupEnd = recentLogStart(descriptor, start, startupEnd, 0);
    const followStart = recentLogStart(
      descriptor,
      startupEnd,
      size,
      recentLines,
    );
    return {
      start,
      startupEnd,
      followStart,
      skippedBytes: followStart - startupEnd,
    };
  } finally {
    fs.closeSync(descriptor);
  }
}

async function replayStartupLogs(runtime, plan, write, signal, concise) {
  if (plan.startupEnd <= plan.start) return;
  if (!concise) write(
    `[local-runtime] 本次启动日志${runtime.startupLogEndOffset === undefined ? "（已运行进程的开头记录）" : "（从进程启动到 health / ready / business 验证完成）"}：`,
  );
  const input = fs.createReadStream(runtime.logFile, {
    start: plan.start,
    end: plan.startupEnd - 1,
    signal,
  });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) write(line, true);
  } finally {
    lines.close();
    input.destroy();
  }
}

export function readRuntimeConsole(root) {
  const active = JSON.parse(
    fs.readFileSync(path.join(root, ACTIVE_FILE), "utf8"),
  );
  const runtime = active.runtime;
  if (
    !UUID.test(active.id) ||
    active.health !== true ||
    active.ready !== true ||
    active.business !== true ||
    !Number.isSafeInteger(runtime?.pid) ||
    runtime.pid <= 1 ||
    !Number.isFinite(Date.parse(runtime.startedAt)) ||
    typeof runtime.logFile !== "string" ||
    path.posix.dirname(runtime.logFile) !== LOG_DIRECTORY ||
    !UUID.test(path.posix.basename(runtime.logFile, ".log")) ||
    !runtime.logFile.endsWith(".log")
  ) {
    throw new Error(
      "当前服务缺少已验证的日志运行信息；请执行 make dev_restart",
    );
  }
  const logFile = path.join(root, runtime.logFile);
  const stat = fs.lstatSync(logFile);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("当前服务日志不是普通文件；未读取其他文件或停止服务");
  }
  return {
    ...runtime,
    logFile,
    bundleId: active.id,
    migrationVersion: active.migrationVersion,
  };
}

function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

function reportRuntime(
  root,
  runtime,
  write,
  running,
  { color = terminalColorEnabled(), concise = false } = {},
) {
  if (concise) {
    const version = (runtime.version || `local-${runtime.bundleId}`).replace(
      /^local-([0-9a-f]{8})-[a-f0-9-]+$/u, "local-$1",
    );
    write(formatTerminalMessage(
      `[local-runtime] 后端${running ? "正在运行" : "已停止"}；端口=${loadDevPorts(root).http} PID=${runtime.pid} 运行版本=${version}`,
      { tone: running ? "success" : "warning", color },
    ));
    return;
  }
  write(
    formatTerminalMessage(
      `[local-runtime] 后端${running ? "正在运行" : "已停止"}；端口=${loadDevPorts(root).http} PID=${runtime.pid} 启动时间=${new Date(runtime.startedAt).toLocaleString("zh-CN", { hour12: false })}`,
      { tone: running ? "success" : "warning", color },
    ),
  );
  write(
    formatTerminalMessage(
      `[local-runtime] 运行版本=${runtime.version || `local-${runtime.bundleId}`} 制品=${runtime.bundleId} 启动来源=${runtime.startSource || "未记录"} migration=${runtime.migrationVersion}`,
      { tone: "detail", color },
    ),
  );
  write(
    formatTerminalMessage(`[local-runtime] 日志：${runtime.logFile}`, {
      tone: "detail",
      color,
    }),
  );
  if (Number.isFinite(runtime.startupDurationMs))
    write(
      `[local-runtime] 本次启动验证耗时 ${(runtime.startupDurationMs / 1000).toFixed(1)} 秒`,
    );
}

export async function followRuntimeConsole(
  root,
  {
    signal,
    logOptions = DEFAULT_LOG_OPTIONS,
    read = readRuntimeConsole,
    running = processExists,
    color = terminalColorEnabled(),
    spawnTail = (file, start) =>
      spawn("tail", ["-c", `+${start + 1}`, "-F", file], {
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      }),
    write = writeLine,
    pause = () => delay(1000, undefined, { signal }),
  } = {},
) {
  let tail;
  let previous = "";
  let tailError;
  let lines;
  const logWrite = createLogWriter(write, color, logOptions);
  const notice = (message, tone = "info") =>
    write(formatTerminalMessage(message, { tone, color }));
  const stopTail = () => {
    const previousTail = tail;
    tail = null;
    previousTail?.kill("SIGTERM");
    lines?.close();
    lines = null;
  };
  if (color && process.stdout.isTTY)
    write(`\u001b]0;${path.basename(root)} · 后端日志\u0007`);
  const concise = defaultLogView(logOptions);
  notice("[local-runtime] 持续显示当前后端日志，Ctrl+C 仅退出查看。");
  if (!concise) notice(
    `[local-runtime] 日志视图：${logOptions.level} 及以上${logOptions.match ? `；关键词=${plainText(logOptions.match)}` : ""}；${logOptions.full ? "完整字段" : "长内容显示摘要，--log-full 查看完整字段"}；普通文本和 panic 始终显示。`,
  );
  try {
    while (!signal?.aborted) {
      if (tailError) throw tailError;
      const runtime = read(root);
      const alive = running(runtime.pid);
      const key = `${runtime.bundleId}:${runtime.pid}:${runtime.logFile}:${alive}`;
      if (key !== previous) {
        stopTail();
        reportRuntime(root, runtime, write, alive, { color, concise });
        if (alive) {
          const plan = readRuntimeLogPlan(runtime);
          await replayStartupLogs(runtime, plan, logWrite, signal, concise);
          if (!concise && plan.skippedBytes)
            write(
              `[local-runtime] 已省略启动与最近日志之间的 ${plan.skippedBytes} 字节历史输出；完整日志保存在上方文件。`,
            );
          if (!concise) notice("[local-runtime] 最近运行日志及后续实时输出：", "detail");
          tail = spawnTail(runtime.logFile, plan.followStart);
          lines = createInterface({ input: tail.stdout, crlfDelay: Infinity });
          lines.on("line", logWrite);
          createInterface({ input: tail.stderr, crlfDelay: Infinity }).on(
            "line",
            (line) => notice(line, "warning"),
          );
          const currentTail = tail;
          tail.once("error", (error) => {
            if (currentTail === tail) tailError = error;
          });
          tail.once("exit", (code, exitSignal) => {
            // A retired tail can exit after the next bundle has taken over.
            if (currentTail === tail)
              tailError = new Error(
                `日志查看进程退出（${exitSignal || code}），请重新执行 make dev_logs`,
              );
          });
        } else {
          notice(
            "[local-runtime] 服务已停止，此终端等待下一次启动；不会自动启动或迁移数据库。",
            "warning",
          );
        }
        previous = key;
      }
      await pause();
    }
  } catch (error) {
    if (!signal?.aborted) throw error;
  } finally {
    stopTail();
    notice("[local-runtime] 已退出日志查看；未停止后端服务。", "muted");
  }
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

export async function findRuntimeDesktopViewers(
  root,
  inspect = runProcessInspection,
  runtime = {},
) {
  const script = path.join(root, "scripts/local-runtime-console.mjs");
  const marker = ` ${script} `;
  const suffix = " --follow --desktop";
  const { stdout } = await inspect("ps", ["-axo", "pid=,command="]);
  const candidates = stdout.split("\n").flatMap((line) => {
    const match = line.match(/^\s*(\d+)\s+(.+)$/u);
    if (!match || !match[2].endsWith(suffix)) return [];
    const command = normalizeNodeRuntimeCommand(match[2], runtime);
    const scriptOffset = command.indexOf(marker);
    if (scriptOffset < 1) return [];
    const executable = command.slice(0, scriptOffset);
    const pid = Number(match[1]);
    return pid > 1 && /^(?:\S*\/)?node$/u.test(executable)
      ? [{
          pid,
          command: match[2],
          invocation: command.slice(scriptOffset),
          guarded: command !== match[2],
        }]
      : [];
  });
  const guarded = new Map(
    candidates.filter((entry) => entry.guarded).map((entry) => [entry.pid, entry]),
  );
  const guardians = new Set();
  if (guarded.size && candidates.some((entry) => !entry.guarded)) {
    const parents = await inspect("ps", [
      "-p", candidates.map((entry) => entry.pid).join(","), "-o", "pid=,ppid=",
    ]);
    for (const line of parents.stdout.trim().split("\n")) {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s*$/u);
      if (!match) throw new Error("无法确认日志查看进程的父子关系，未结束任何进程");
      const candidate = candidates.find((entry) => entry.pid === Number(match[1]));
      const parent = guarded.get(Number(match[2]));
      // The native guard forks a watcher before exec. It retains the launch
      // command but exits by itself when its verified Node parent terminates.
      if (candidate && !candidate.guarded && parent?.invocation === candidate.invocation)
        guardians.add(candidate.pid);
    }
  }
  return candidates
    .filter((entry) => !guardians.has(entry.pid))
    .map(({ pid, command }) => ({ pid, command }));
}

export async function hasRuntimeDesktopViewer(
  root,
  inspect = runProcessInspection,
) {
  return (await findRuntimeDesktopViewers(root, inspect)).length > 0;
}

export async function takeOverRuntimeDesktopViewers(
  root,
  {
    inspect = runProcessInspection,
    alive = processExists,
    kill = (pid) => process.kill(pid, "SIGTERM"),
    pause = delay,
  } = {},
) {
  const viewers = (await findRuntimeDesktopViewers(root, inspect)).filter(
    ({ pid }) => pid !== process.pid,
  );
  const selected = [];
  for (const viewer of viewers) {
    if (!alive(viewer.pid)) continue;
    const args = ["-p", String(viewer.pid), "-o", "lstart=,command="];
    const first = (await inspect("ps", args)).stdout.trim();
    const second = (await inspect("ps", args)).stdout.trim();
    if (!first.endsWith(` ${viewer.command}`) || second !== first) {
      throw new Error("原日志查看进程的归属或启动时间已变化，未结束该进程");
    }
    selected.push(viewer.pid);
  }
  // Only retire verified log viewers; the backend and its operation lock remain independent.
  for (const pid of selected) kill(pid);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (selected.every((pid) => !alive(pid)))
      return { stopped: selected.length };
    await pause(100);
  }
  throw new Error("原日志查看进程尚未退出，未强制结束；当前终端继续显示日志");
}

export async function showRuntimeConsole(
  root,
  {
    platform = process.platform,
    env = process.env,
    inspect = runProcessInspection,
    exists = fs.existsSync,
    executable = process.execPath,
    write = writeLine,
    logOptions = DEFAULT_LOG_OPTIONS,
    takeOver = takeOverRuntimeDesktopViewers,
  } = {},
) {
  if (platform !== "darwin" || env.CI || env.SSH_CONNECTION || env.SSH_TTY) {
    write(
      `[local-runtime] 查看实时日志：在本项目 server 目录执行 make dev_logs${runtimeLogOptionArgs(logOptions).length ? ` ARGS=${shellQuote(runtimeLogOptionArgs(logOptions).map(shellQuote).join(" "))}` : ""}`,
    );
    return { opened: false };
  }
  const script = path.join(root, "scripts/local-runtime-console.mjs");
  const optionArgs = runtimeLogOptionArgs(logOptions);
  const suffix = ` ${script}${optionArgs.length ? ` ${optionArgs.join(" ")}` : ""} --follow --desktop`;
  const viewers = await findRuntimeDesktopViewers(root, inspect);
  const viewerExists = async () =>
    (await findRuntimeDesktopViewers(root, inspect)).some(({ command }) =>
      command.endsWith(suffix),
    );
  if (viewers.some(({ command }) => command.endsWith(suffix))) {
    write("[local-runtime] 已有常驻日志终端，后续输出与重启会在同一终端显示");
    return { opened: false, reused: true };
  }
  if (viewers.length) await takeOver(root, { inspect });
  const app = exists("/Applications/iTerm.app")
    ? "/Applications/iTerm.app"
    : "/System/Applications/Utilities/Terminal.app";
  const commandFile = path.join(
    root,
    LOG_DIRECTORY,
    `后端日志-${randomUUID()}.command`,
  );
  const errorFile = `${commandFile}.log`;
  const command = [
    "#!/bin/sh",
    "trap ':' INT",
    `cd ${shellQuote(path.join(root, "server"))} || exit 1`,
    `${[executable, script, ...optionArgs].map(shellQuote).join(" ")} --follow --desktop 2>>${shellQuote(errorFile)}`,
    'exec "${SHELL:-/bin/zsh}" -l',
    "",
  ].join("\n");
  fs.mkdirSync(path.dirname(commandFile), { recursive: true, mode: 0o700 });
  fs.closeSync(fs.openSync(errorFile, "a", 0o600));
  fs.writeFileSync(commandFile, command, { mode: 0o700 });
  fs.chmodSync(commandFile, 0o700);
  await inspect("/usr/bin/open", ["-a", app, commandFile], { timeoutMs: 5000 });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await viewerExists()) {
      write("[local-runtime] 常驻日志终端已启动；可在该终端查看输出并重启服务");
      return { opened: true };
    }
    await delay(100);
  }
  throw new Error(
    "日志终端未在 5 秒内启动；后端继续运行，请在终端执行 make dev_logs",
  );
}

export async function presentRuntimeConsole(
  root,
  {
    interactive = Boolean(process.stdout.isTTY),
    background = false,
    write = writeLine,
    follow = followRuntimeConsole,
    show = showRuntimeConsole,
    running = processExists,
    env = process.env,
    desktop = false,
    takeOver = takeOverRuntimeDesktopViewers,
    spawnConsole = spawn,
    logOptions = DEFAULT_LOG_OPTIONS,
  } = {},
) {
  const runtime = readRuntimeConsole(root);
  if (env.CI) interactive = false;
  if (background || !interactive)
    reportRuntime(root, runtime, write, running(runtime.pid));
  if (background) return;
  if (!interactive) return show(root, { write, logOptions, env });
  // Keep a visible manual restart discoverable after leaving the original
  // desktop viewer, so a later Codex startup reuses this terminal too.
  if (
    !desktop &&
    (env.ITERM_SESSION_ID || env.TERM_PROGRAM === "Apple_Terminal")
  ) {
    try {
      const retired = await takeOver(root);
      if (retired.stopped) {
        write(
          "[local-runtime] 当前终端已接管后端日志；原日志终端返回命令行，后端继续运行。",
        );
      }
    } catch (error) {
      write(
        formatTerminalMessage(
          `[local-runtime] 日志接管提示：${error.message}；当前终端继续显示日志，后端运行不受影响。`,
          { tone: "warning", color: terminalColorEnabled({ env }) },
        ),
      );
    }
    const child = spawnConsole(
      process.execPath,
      [
        path.join(root, "scripts/local-runtime-console.mjs"),
        ...runtimeLogOptionArgs(logOptions),
        "--follow",
        "--desktop",
      ],
      { stdio: "inherit" },
    );
    return new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) =>
        code === 0 || signal === "SIGINT"
          ? resolve()
          : reject(new Error("日志查看进程退出；后端继续运行")),
      );
    });
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  const release = bindLogViewer(stop);
  try {
    return await follow(root, { signal: controller.signal, write, logOptions });
  } finally {
    release();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  const root = path.resolve(import.meta.dirname, "..");
  Promise.resolve()
    .then(() => {
      const { args, logOptions } = parseRuntimeLogOptions(
        process.argv.slice(2),
      );
      for (const arg of args)
        if (!["--follow", "--desktop"].includes(arg))
          throw new Error(`不支持的参数：${arg}`);
      return presentRuntimeConsole(root, {
        interactive: args.includes("--follow") || Boolean(process.stdout.isTTY),
        desktop: args.includes("--desktop"),
        logOptions,
      });
    })
    .catch((error) => {
      writeTerminalMessage(
        `[local-runtime] 日志查看失败：${error.message}；未停止后端服务`,
        { tone: "error", stream: process.stderr },
      );
      process.exitCode = 1;
    });
}
