import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { stripVTControlCharacters } from "node:util";
import { PassThrough } from "node:stream";
import {
  readRuntimeConsole,
  showRuntimeConsole,
  presentRuntimeConsole,
  takeOverRuntimeDesktopViewers,
  findRuntimeDesktopViewers,
  formatRuntimeLogLine,
  runtimeLogRecord,
  readRuntimeLogPlan,
  followRuntimeConsole,
  parseRuntimeLogOptions,
} from "./local-runtime-console.mjs";

test("default viewer hides DEBUG, explicit debug shows it, and startup header is not duplicated", async (t) => {
  const root = fixture(t);
  const raw =
    "DEBUG msg=config-debug-fixture\n" +
    JSON.stringify({ level: "DEBUG", msg: "private-debug-fixture" }) +
    "\n" +
    JSON.stringify({ level: "INFO", msg: "startup-visible" }) +
    "\n";
  activate(root, { text: raw });
  for (const level of ["INFO", "DEBUG"]) {
    const output = [];
    const controller = new AbortController();
    await presentRuntimeConsole(root, {
      interactive: true,
      env: {},
      logOptions: parseRuntimeLogOptions([`--log-level=${level}`]).logOptions,
      write: (line) => output.push(line),
      follow: (target, options) =>
        followRuntimeConsole(target, {
          ...options,
          signal: controller.signal,
          color: false,
          pause: async () => controller.abort(),
        }),
    });
    const text = output.join("\n");
    assert.equal(text.includes("private-debug-fixture"), level === "DEBUG");
    assert.equal(text.includes("config-debug-fixture"), level === "DEBUG");
    assert(text.includes("startup-visible"));
    assert.equal(
      output.filter((line) => line.includes("后端正在运行；")).length,
      1,
    );
    assert.equal(
      fs.readFileSync(readRuntimeConsole(root).logFile, "utf8"),
      raw,
    );
  }
});

test("connection target fields stand out without changing plain output", () => {
  const record = JSON.stringify({
    level: "INFO",
    msg: "postgres connecting",
    address: "db.example:5432",
    database: "erp",
    tls_policy: "required",
  });
  const colored = formatRuntimeLogLine(record, { color: true });
  assert(colored.includes("address=\u001b[1;36mdb.example:5432\u001b[0m"));
  assert.equal(stripVTControlCharacters(colored), formatRuntimeLogLine(record));
});

function fixture(t, name = "project") {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "plush-console-"));
  const root = path.join(temporary, name);
  fs.mkdirSync(path.join(root, "server"), { recursive: true });
  fs.mkdirSync(path.join(root, "config"));
  fs.writeFileSync(
    path.join(root, "config/dev-ports.env"),
    "DEV_PROJECT_ID=console-test\nDEV_HTTP_PORT=8300\nDEV_STYLE_PORT=6175\nDEV_AUX_PORT_START=15200\n",
  );
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  return root;
}

function activate(
  root,
  {
    id = randomUUID(),
    pid = process.pid,
    text = "console fixture\n",
    startupLogEndOffset = Buffer.byteLength(text),
  } = {},
) {
  const logFile = `output/dev-workbench/database-migration-runtime/${id}.log`;
  fs.mkdirSync(path.dirname(path.join(root, logFile)), { recursive: true });
  fs.writeFileSync(path.join(root, logFile), text, { mode: 0o600 });
  const active = {
    id,
    health: true,
    ready: true,
    business: true,
    migrationVersion: "20260927072615",
    runtime: {
      pid,
      logFile,
      startedAt: new Date().toISOString(),
      startupLogEndOffset,
    },
  };
  const file = path.join(
    root,
    "output/dev-workbench/runtime-bundles/active.json",
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(active));
  fs.renameSync(`${file}.tmp`, file);
  return active;
}

test("Kratos JSON becomes readable logs without losing diagnostics or trace fields", () => {
  const entry = {
    ts: "2026-10-01T10:00:00+08:00",
    level: "ERROR",
    caller: "data/data.go:209",
    msg: "连接失败\n请检查配置",
    query: 'SELECT "id" FROM "orders" WHERE "id" > $1',
    request_id: "req-42",
    "trace.id": "trace-42",
    "task.id": 42,
    trace_sampled: false,
    "span.id": "",
    recoverable: false,
    detail: { code: "db_unavailable" },
  };
  const formatted = formatRuntimeLogLine(JSON.stringify(entry));
  assert(
    formatted.startsWith(
      `${new Date(entry.ts).toLocaleTimeString("zh-CN", { hour12: false })} ERROR`,
    ),
  );
  for (const text of [
    "data/data.go:209",
    "连接失败\n  请检查配置",
    entry.query,
    "request_id=req-42",
    "trace.id=trace-42",
    "task.id=42",
    "recoverable=false",
    'detail={"code":"db_unavailable"}',
  ])
    assert(formatted.includes(text), text);
  assert(!formatted.includes('\\"'));
  assert(!formatted.includes("trace_sampled=false"));
  assert(!formatted.includes("span.id="));
  assert(!formatted.includes("\u001b"));
  assert(
    formatRuntimeLogLine(JSON.stringify(entry), { color: true }).includes(
      "\u001b[31mERROR",
    ),
  );
  const colored = formatRuntimeLogLine(JSON.stringify(entry), { color: true });
  assert(colored.includes("\u001b[1;31m连接失败\n  请检查配置\u001b[0m"));
  assert.equal(stripVTControlCharacters(colored), formatted);
  const warning = formatRuntimeLogLine(
    JSON.stringify({ level: "WARN", msg: "服务尚未就绪" }),
    { color: true },
  );
  assert(warning.includes("\u001b[1;33m服务尚未就绪\u001b[0m"));
  for (const line of [
    "panic: startup failed",
    "DEBUG msg=config loaded",
    '{"partial":',
    "null",
    '{"level":"custom","msg":"retained"}',
  ])
    assert.equal(formatRuntimeLogLine(line), line);
  const hostile = formatRuntimeLogLine(
    JSON.stringify({
      level: "ERROR",
      msg: "postgres://app:private-password@localhost/db\u001b]52;c;clipboard\u0007",
    }),
  );
  assert(!hostile.includes("private-password"));
  assert(!hostile.includes("\u001b"));
  assert(!hostile.includes("clipboard"));
});

test("routine logs stay compact while full views and warning/error stacks retain every field", () => {
  const detail = `${"字段🙂".repeat(100)}诊断末尾`;
  const entry = {
    level: "INFO",
    "logger.name": "data",
    caller: "data/data.go:209",
    msg: "数据库已连接",
    request_id: "req-42",
    "trace.id": "trace-42",
    "span.id": "span-42",
    trace_link_id: "trace-42",
    trace_sampled: true,
    detail,
  };
  const line = JSON.stringify(entry);
  const compact = formatRuntimeLogLine(line);
  assert(compact.includes("INFO  [data] 数据库已连接 request_id=req-42"));
  assert(!compact.includes("\n"));
  assert(!compact.includes("诊断末尾"));
  assert(!compact.includes("\ufffd"));
  assert(compact.includes("省略"));
  assert(!compact.includes("logger.name="));
  assert(compact.includes("trace.id=trace-42"));
  assert(!compact.includes("span.id="));
  assert(!compact.includes("trace_link_id="));
  assert(!compact.includes("trace_sampled="));
  const full = formatRuntimeLogLine(line, { full: true });
  assert(full.includes(detail));
  assert(full.includes(entry.caller));
  assert(full.includes("span.id=span-42"));
  assert(full.includes("trace_link_id=trace-42"));
  assert(full.includes("trace_sampled=true"));
  assert(
    formatRuntimeLogLine(
      JSON.stringify({
        level: "INFO",
        module: "service.jsonrpc",
        msg: "请求完成",
      }),
    ).includes("[service.jsonrpc] 请求完成"),
  );
  for (const level of ["WARN", "ERROR", "FATAL"]) {
    const diagnostic = formatRuntimeLogLine(
      JSON.stringify({
        ...entry,
        level,
        msg: `失败\n${detail}`,
        stack: `stack\n${detail}`,
      }),
    );
    assert(diagnostic.includes(`失败\n  ${detail}`));
    assert(diagnostic.includes(`stack\n    ${detail}`));
    assert(!diagnostic.includes("省略"));
  }
});

test("log options accept literal keywords and reject invalid input before starting a service", () => {
  assert.deepEqual(parseRuntimeLogOptions([]), {
    args: [],
    logOptions: { level: "INFO", match: "", full: false },
  });
  assert.deepEqual(
    parseRuntimeLogOptions([
      "--restart",
      "--log-level=warn",
      "--log-match=request_id=req-42",
      "--log-full",
    ]),
    {
      args: ["--restart"],
      logOptions: { level: "WARN", match: "request_id=req-42", full: true },
    },
  );
  for (const args of [
    ["--log-level=verbose"],
    ["--log-level="],
    ["--log-match= "],
    ["--log-match=bad\nkeyword"],
  ])
    assert.throws(() => parseRuntimeLogOptions(args), /日志/u);
});

test("startup replay and continuous output share filters without hiding ordinary text or panic", async (t) => {
  const startup =
    [
      { level: "DEBUG", msg: "startup-debug" },
      { level: "INFO", msg: "startup-info" },
      { level: "ERROR", msg: "startup-error", request_id: "req-42" },
    ]
      .map(JSON.stringify)
      .join("\n") + "\npanic: ordinary diagnostic\n";
  for (const argv of [
    [],
    ["--log-level=ERROR", "--log-match=request_id=req-42"],
    ["--log-level=DEBUG", "--log-full"],
  ]) {
    const root = fixture(t);
    activate(root, { text: startup });
    const controller = new AbortController();
    const output = [];
    let stopped = false;
    const tail = new EventEmitter();
    tail.stdout = new PassThrough();
    tail.stderr = new PassThrough();
    tail.kill = (signal) => {
      assert.equal(signal, "SIGTERM");
      stopped = true;
      tail.stdout.end();
      tail.stderr.end();
    };
    const { logOptions } = parseRuntimeLogOptions(argv);
    await followRuntimeConsole(root, {
      logOptions,
      signal: controller.signal,
      color: false,
      write: (line) => output.push(line),
      spawnTail: () => tail,
      pause: async () => {
        tail.stdout.write(
          [
            { level: "DEBUG", msg: "live-debug" },
            { level: "INFO", msg: "live-info" },
            { level: "ERROR", msg: "live-error", request_id: "req-42" },
            { level: "ERROR", msg: "unrelated-error", request_id: "req-other" },
          ]
            .map(JSON.stringify)
            .join("\n") + "\nraw stack continuation\n",
        );
        await new Promise((resolve) => setImmediate(resolve));
        controller.abort();
      },
    });
    const rendered = output.join("\n");
    assert(rendered.includes("startup-error"));
    assert(rendered.includes("live-error"));
    assert(rendered.includes("panic: ordinary diagnostic"));
    assert(rendered.includes("raw stack continuation"));
    assert.equal(
      rendered.includes("startup-debug"),
      logOptions.level === "DEBUG",
    );
    assert.equal(rendered.includes("live-debug"), logOptions.level === "DEBUG");
    assert.equal(
      rendered.includes("startup-info"),
      logOptions.level !== "ERROR",
    );
    assert.equal(rendered.includes("live-info"), logOptions.level !== "ERROR");
    assert.equal(rendered.includes("unrelated-error"), !logOptions.match);
    assert(stopped);
    assert.doesNotThrow(() => process.kill(process.pid, 0));
  }
});

test("keyword matching searches the full message before summary truncation", async (t) => {
  const root = fixture(t);
  activate(root, {
    text:
      JSON.stringify({
        level: "INFO",
        msg: "matched-log",
        detail: `${"前缀".repeat(200)}literal .* keyword`,
      }) + "\n",
  });
  const controller = new AbortController();
  const output = [];
  const tail = new EventEmitter();
  tail.stdout = new PassThrough();
  tail.stderr = new PassThrough();
  tail.kill = () => {
    tail.stdout.end();
    tail.stderr.end();
  };
  await followRuntimeConsole(root, {
    signal: controller.signal,
    color: false,
    logOptions: parseRuntimeLogOptions(["--log-match=literal .* keyword"])
      .logOptions,
    write: (line) => output.push(line),
    spawnTail: () => tail,
    pause: async () => controller.abort(),
  });
  assert(output.some((line) => line.includes("matched-log")));
});

test("opening a long-running service replays its full startup and recent output without repeating hours of SQL", (t) => {
  const root = fixture(t);
  const startup = Array.from(
    { length: 120 },
    (_, index) => `启动步骤-${index}\n`,
  ).join("");
  const history = Array.from(
    { length: 150 },
    (_, index) => `历史SQL-${index}-${"字段".repeat(1200)}\n`,
  ).join("");
  const recent = Array.from(
    { length: 60 },
    (_, index) => `最近日志-${index}-${"值".repeat(1200)}\n`,
  ).join("");
  const active = activate(root, {
    text: startup + history + recent,
    startupLogEndOffset: Buffer.byteLength(startup),
  });
  const runtime = readRuntimeConsole(root);
  const plan = readRuntimeLogPlan(runtime);
  assert.equal(plan.start, 0);
  assert.equal(plan.startupEnd, Buffer.byteLength(startup));
  const content = fs.readFileSync(path.join(root, active.runtime.logFile));
  const replay = content.subarray(plan.start, plan.startupEnd).toString("utf8");
  const tail = content.subarray(plan.followStart).toString("utf8");
  assert.equal(replay, startup);
  assert.equal(tail.split("\n").filter(Boolean).length, 50);
  assert(tail.startsWith("最近日志-10-"));
  assert(!tail.includes("历史SQL"));
  assert(plan.skippedBytes > Buffer.byteLength(history));
});

test("startup checkpoints do not split records or include an earlier failed process during recovery", (t) => {
  const root = fixture(t);
  const previous = "原候选失败\n";
  const startup = "恢复版本启动\n";
  const text = `${previous}${startup}尚未写完的记录`;
  const active = activate(root, {
    text,
    startupLogEndOffset: Buffer.byteLength(previous + startup) + 3,
  });
  const runtime = {
    ...readRuntimeConsole(root),
    logStartOffset: Buffer.byteLength(previous),
  };
  const plan = readRuntimeLogPlan(runtime);
  const content = fs.readFileSync(path.join(root, active.runtime.logFile));
  assert.equal(
    content.subarray(plan.start, plan.startupEnd).toString("utf8"),
    startup,
  );
  assert.equal(
    content.subarray(plan.followStart).toString("utf8"),
    "尚未写完的记录",
  );
  assert.equal(plan.skippedBytes, 0);
});

test("log viewing requires a verified runtime and rejects outside or symbolic-link logs", (t) => {
  const root = fixture(t);
  const active = activate(root);
  const activeFile = path.join(
    root,
    "output/dev-workbench/runtime-bundles/active.json",
  );
  assert.equal(readRuntimeConsole(root).pid, process.pid);
  for (const changed of [
    { ...active, ready: false },
    { ...active, runtime: { ...active.runtime, logFile: "../../private.log" } },
    { ...active, runtime: { ...active.runtime, pid: 1 } },
  ]) {
    fs.writeFileSync(activeFile, JSON.stringify(changed));
    assert.throws(() => readRuntimeConsole(root), /日志运行信息/u);
  }
  fs.writeFileSync(activeFile, JSON.stringify(active));
  const logFile = path.join(root, active.runtime.logFile);
  fs.unlinkSync(logFile);
  fs.symlinkSync(activeFile, logFile);
  assert.throws(() => readRuntimeConsole(root), /普通文件/u);
});

test("desktop opens once, safely quotes paths and returns to a shell after log viewing", async (t) => {
  const root = fixture(t, "项目 ' $(false) `false`");
  const calls = [];
  const result = await showRuntimeConsole(root, {
    platform: "darwin",
    env: {},
    executable: "/bin/echo",
    write: () => {},
    exists: () => true,
    inspect: async (command, args) => {
      calls.push([command, args]);
      return {
        stdout:
          calls.length > 2
            ? `321 node ${path.join(root, "scripts/local-runtime-console.mjs")} --follow --desktop\n`
            : "",
      };
    },
  });
  assert.equal(result.opened, true);
  assert.equal(calls[1][0], "/usr/bin/open");
  assert.deepEqual(calls[1][1].slice(0, 2), ["-a", "/Applications/iTerm.app"]);
  const commandFile = calls[1][1][2];
  assert.equal(fs.statSync(commandFile).mode & 0o777, 0o700);
  const stdout = execFileSync("/bin/sh", [commandFile], {
    env: { SHELL: "/usr/bin/true" },
    encoding: "utf8",
  });
  assert.equal(
    stdout.trim(),
    `${path.join(root, "scripts/local-runtime-console.mjs")} --follow --desktop`,
  );
  calls.length = 0;
  const reused = await showRuntimeConsole(root, {
    platform: "darwin",
    env: {},
    write: () => {},
    inspect: async (command, args) => {
      calls.push([command, args]);
      return {
        stdout: ` 321 /usr/local/bin/node ${path.join(root, "scripts/local-runtime-console.mjs")} --follow --desktop\n`,
      };
    },
  });
  assert.equal(reused.reused, true);
  assert.equal(calls.length, 1);
});

test("CI and SSH never open a desktop terminal; explicit background never follows logs", async (t) => {
  const root = fixture(t);
  activate(root);
  for (const env of [{ CI: "true" }, { SSH_CONNECTION: "fixture" }]) {
    await showRuntimeConsole(root, {
      platform: "darwin",
      env,
      write: () => {},
      inspect: () => assert.fail("headless launch"),
    });
  }
  await presentRuntimeConsole(root, {
    interactive: true,
    background: true,
    write: () => {},
    follow: () => assert.fail("background must return"),
    show: () => assert.fail("background must not open a terminal"),
  });
});

test("desktop launch safely preserves log keywords and replaces a viewer with different filters", async (t) => {
  const root = fixture(t);
  const script = path.join(root, "scripts/local-runtime-console.mjs");
  const logOptions = {
    level: "WARN",
    match: "literal $(false) `false` ' keyword",
    full: true,
  };
  const args = [
    "--log-level=WARN",
    `--log-match=${logOptions.match}`,
    "--log-full",
  ];
  let commandFile;
  let retired = 0;
  await showRuntimeConsole(root, {
    platform: "darwin",
    env: {},
    logOptions,
    executable: "/bin/echo",
    exists: () => true,
    write: () => {},
    takeOver: async (receivedRoot) => {
      assert.equal(receivedRoot, root);
      retired++;
    },
    inspect: async (command, receivedArgs) => {
      if (command === "/usr/bin/open") {
        commandFile = receivedArgs[2];
        return { stdout: "" };
      }
      return {
        stdout: `321 node ${script}${commandFile ? ` ${args.join(" ")}` : ""} --follow --desktop\n`,
      };
    },
  });
  assert.equal(retired, 1);
  const stdout = execFileSync("/bin/sh", [commandFile], {
    env: { SHELL: "/usr/bin/true" },
    encoding: "utf8",
  });
  assert.equal(stdout.trim(), `${script} ${args.join(" ")} --follow --desktop`);
});

test("manual restart carries filters into both desktop and SSH log viewers", async (t) => {
  const root = fixture(t);
  activate(root);
  const logOptions = { level: "DEBUG", match: "req-42", full: true };
  await presentRuntimeConsole(root, {
    interactive: true,
    env: { TERM_PROGRAM: "Apple_Terminal" },
    logOptions,
    write: () => {},
    takeOver: async () => ({ stopped: 0 }),
    spawnConsole: (_command, args) => {
      assert.deepEqual(args, [
        path.join(root, "scripts/local-runtime-console.mjs"),
        "--log-level=DEBUG",
        "--log-match=req-42",
        "--log-full",
        "--follow",
        "--desktop",
      ]);
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0, null));
      return child;
    },
  });
  await presentRuntimeConsole(root, {
    interactive: true,
    env: {},
    logOptions,
    write: () => {},
    follow: async (_root, options) =>
      assert.deepEqual(options.logOptions, logOptions),
  });
  await presentRuntimeConsole(root, {
    interactive: false,
    logOptions,
    write: () => {},
    show: async (_root, options) =>
      assert.deepEqual(options.logOptions, logOptions),
  });
});

test("a manual restart in a desktop terminal remains discoverable for later Codex startups", async (t) => {
  const root = fixture(t);
  activate(root);
  let spawned;
  await presentRuntimeConsole(root, {
    interactive: true,
    env: { ITERM_SESSION_ID: "local-terminal" },
    write: () => {},
    takeOver: async () => ({ stopped: 0 }),
    follow: () => assert.fail("the desktop child owns the log view"),
    spawnConsole: (command, args, options) => {
      spawned = { command, args, options };
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0, null));
      return child;
    },
  });
  assert.equal(spawned.command, process.execPath);
  assert.deepEqual(spawned.args, [
    path.join(root, "scripts/local-runtime-console.mjs"),
    "--follow",
    "--desktop",
  ]);
  assert.deepEqual(spawned.options, { stdio: "inherit" });
  let follows = 0;
  await presentRuntimeConsole(root, {
    interactive: true,
    desktop: true,
    env: { ITERM_SESSION_ID: "local-terminal" },
    write: () => {},
    spawnConsole: () =>
      assert.fail("desktop viewers must not recursively spawn"),
    follow: async () => {
      follows++;
    },
  });
  assert.equal(follows, 1);
});

test("manual restarts take over logs in the requested terminal even when a resident viewer exists", async (t) => {
  const root = fixture(t);
  activate(root);
  const lines = [];
  const calls = [];
  await presentRuntimeConsole(root, {
    interactive: true,
    env: { ITERM_SESSION_ID: "local-terminal" },
    write: (line) => lines.push(line),
    takeOver: async (receivedRoot) => {
      assert.equal(receivedRoot, root);
      calls.push("take-over");
      return { stopped: 1 };
    },
    follow: () => assert.fail("the current terminal child owns the log view"),
    spawnConsole: (command, args, options) => {
      calls.push("follow-here");
      assert.equal(command, process.execPath);
      assert.deepEqual(args, [
        path.join(root, "scripts/local-runtime-console.mjs"),
        "--follow",
        "--desktop",
      ]);
      assert.deepEqual(options, { stdio: "inherit" });
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0, null));
      return child;
    },
  });
  assert.deepEqual(calls, ["take-over", "follow-here"]);
  assert(lines.some((line) => line.includes("当前终端已接管")));
});

test("failed log takeover still follows in the current terminal without touching the backend", async (t) => {
  const root = fixture(t);
  activate(root);
  const lines = [];
  let spawned = false;
  await presentRuntimeConsole(root, {
    interactive: true,
    env: { TERM_PROGRAM: "Apple_Terminal" },
    write: (line) => lines.push(line),
    takeOver: async () => {
      throw new Error("identity changed");
    },
    spawnConsole: () => {
      spawned = true;
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0, null));
      return child;
    },
  });
  assert.equal(spawned, true);
  assert(lines.some((line) => line.includes("当前终端继续显示日志")));
  assert.doesNotThrow(() => process.kill(process.pid, 0));
});

test("desktop viewer discovery excludes native guardians but keeps independent Node viewers", async (t) => {
  const root = fixture(t);
  const invocation = `${path.join(root, "scripts/local-runtime-console.mjs")} --follow --desktop`;
  const executable = "/runtime/bin/node";
  const bootstrap = "/Library/Application Support/Plush/node-test-bootstrap.cjs";
  const guarded = `${executable} --require ${bootstrap} ${invocation}`;
  const plain = `node ${invocation}`;
  const viewers = await findRuntimeDesktopViewers(root, async (_, args) => ({
    stdout: args.includes("-axo")
      ? `321 ${guarded}\n322 ${plain}\n323 ${plain}\n324 ${executable} --require /unknown.cjs ${invocation}\n`
      : "321 100\n322 321\n323 100\n",
  }), { executable, execArgv: ["--require", bootstrap] });
  assert.deepEqual(viewers, [{ pid: 321, command: guarded }, { pid: 323, command: plain }]);
});

test("log takeover verifies exact project command and start time before SIGTERM", async (t) => {
  const root = fixture(t);
  const command = `node ${path.join(root, "scripts/local-runtime-console.mjs")} --log-level=WARN --log-match=process runtime --follow --desktop`;
  const killed = [];
  await takeOverRuntimeDesktopViewers(root, {
    inspect: async (_, args) => ({
      stdout: args.includes("-axo")
        ? `321 ${command}\n322 node /foreign/scripts/local-runtime-console.mjs --follow --desktop\n323 echo ${path.join(root, "scripts/local-runtime-console.mjs")} --follow --desktop\n`
        : `Thu Oct 1 17:00:00 2026 ${command}\n`,
    }),
    alive: (pid) => !killed.includes(pid),
    kill: (pid) => killed.push(pid),
    pause: () => assert.fail("the stopped viewer is already gone"),
  });
  assert.deepEqual(killed, [321]);
  let identities = 0;
  await assert.rejects(
    takeOverRuntimeDesktopViewers(root, {
      inspect: async (_, args) => ({
        stdout: args.includes("-axo")
          ? `321 ${command}\n`
          : `Thu Oct 1 17:00:0${identities++} 2026 ${command}\n`,
      }),
      alive: () => true,
      kill: () => assert.fail("a reused PID must be preserved"),
    }),
    /启动时间已变化/u,
  );
});

test(
  "a real desktop log viewer exits on takeover while the backend remains alive",
  { timeout: 15_000 },
  async (t) => {
    const root = fixture(t);
    activate(root, { text: "takeover-service-log\n" });
    const entry = path.join(root, "scripts/local-runtime-console.mjs");
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    const module = new URL("./local-runtime-console.mjs", import.meta.url).href;
    fs.writeFileSync(
      entry,
      `import {presentRuntimeConsole} from ${JSON.stringify(module)}; await presentRuntimeConsole(${JSON.stringify(root)}, {interactive:true,desktop:true,env:{}});\n`,
    );
    const child = spawn(process.execPath, [entry, "--follow", "--desktop"], {
      cwd: path.join(root, "server"),
      stdio: ["ignore", "pipe", "pipe"],
    });
    t.after(() => {
      if (child.exitCode === null && !child.signalCode) child.kill("SIGTERM");
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    const deadline = Date.now() + 5000;
    while (!output.includes("takeover-service-log")) {
      if (Date.now() > deadline)
        assert.fail("the original viewer did not start");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const closed = once(child, "exit");
    const result = await takeOverRuntimeDesktopViewers(root);
    assert.equal(result.stopped, 1);
    assert.deepEqual(await closed, [0, null]);
    assert(output.includes("未停止后端服务"));
    assert.doesNotThrow(() => process.kill(process.pid, 0));
  },
);

test(
  "a real log follower reads appended logs, switches after restart and leaves the service alive on Ctrl+C",
  { timeout: 15_000 },
  async (t) => {
    const root = fixture(t);
    const startup = `first-service-log\n${Array.from({ length: 80 }, (_, index) => `boot-progress-${index}\n`).join("")}`;
    const first = activate(root, { text: startup });
    const module = new URL("./local-runtime-console.mjs", import.meta.url).href;
    const script = `import { presentRuntimeConsole } from ${JSON.stringify(module)}; await presentRuntimeConsole(${JSON.stringify(root)}, { interactive: true, env: {} });`;
    const child = spawn(
      process.execPath,
      ["--input-type=module", "-e", script],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    t.after(() => {
      if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    const waitFor = async (text) => {
      const deadline = Date.now() + 5000;
      while (!output.includes(text)) {
        if (Date.now() >= deadline) assert.fail(`Missing ${text}: ${output}`);
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    };
    await waitFor("first-service-log");
    await waitFor("boot-progress-79");
    assert.equal(output.split("运行版本=").length - 1, 1);
    assert.equal(output.split("first-service-log").length - 1, 1);
    fs.appendFileSync(
      path.join(root, first.runtime.logFile),
      "first-appended-log\n",
    );
    await waitFor("first-appended-log");
    activate(root, {
      text: `second-service-log\n${JSON.stringify({ level: "INFO", msg: "HTTP 已监听", "service.name": "plush-test", "service.version": "local-test" })}\n`,
    });
    await waitFor("second-service-log");
    await waitFor("INFO  HTTP 已监听");
    assert(output.includes("service.name=plush-test"));
    assert(!output.includes('"level":"INFO"'));
    const afterRestart = output.length;
    fs.appendFileSync(
      path.join(root, first.runtime.logFile),
      "old-log-must-not-follow\n",
    );
    const closed = once(child, "exit");
    child.kill("SIGINT");
    const [code, signal] = await closed;
    assert.equal(code, 0);
    assert.equal(signal, null);
    assert(!output.slice(afterRestart).includes("old-log-must-not-follow"));
    assert(output.includes("未停止后端服务"));
    assert.doesNotThrow(() => process.kill(process.pid, 0));
  },
);

test("plain panic, fatal and warnings are highlighted without leaking credentials or controls", () => {
  for (const [label, tone] of [
    ["panic:", "1;31"],
    ["fatal error:", "1;31"],
    ["WARN", "1;33"],
  ]) {
    const raw = label + " \u001b[32mpostgres://user:secret@host/db\u001b[0m";
    const colored = formatRuntimeLogLine(raw, { color: true });
    assert.ok(colored.startsWith("\u001b[" + tone + "m"));
    assert.ok(!colored.includes("secret"));
    assert.equal(stripVTControlCharacters(colored), formatRuntimeLogLine(raw));
  }
});

test("successful RPCs retain correlation and collapse only the matching transport envelope", () => {
  const entry = {
    level: "INFO", msg: "request completed", kind: "server", component: "http",
    "logger.name": "server.http", operation: "/jsonrpc.v1.Jsonrpc/PostJsonrpc",
    "rpc.service": "workflow", "rpc.method": "get_task_board", latency: 0.0639,
    request: "jsonrpc.post url=workflow method=get_task_board id=196",
    outcome: "success", code: 0, rpc_result_code: 0, actor_id: 7,
    request_id: "req", "trace.id": "trace", "task.id": "task",
  };
  const line = JSON.stringify(entry);
  const summary = formatRuntimeLogLine(line);
  assert.match(summary, /workflow\.get_task_board 成功 63\.9 ms id=196/u);
  assert.equal(summary.split("get_task_board").length, 2);
  for (const value of ["actor_id=7", "request_id=req", "trace.id=trace", "task.id=task"])
    assert.ok(summary.includes(value));
  const colored = formatRuntimeLogLine(line, {color:true});
  assert.equal(stripVTControlCharacters(colored), summary);
  assert.ok(colored.includes("\u001b[1;32m成功"));
  assert.ok(formatRuntimeLogLine(line, {full:true}).includes(entry.request));
  for (const change of [{level:"WARN"}, {outcome:"canceled"}, {rpc_result_code:1}, {request:"different"}]) {
    const diagnostic = formatRuntimeLogLine(JSON.stringify({...entry,...change}));
    assert.ok(diagnostic.includes("request completed"));
    assert.ok(!diagnostic.includes("成功"));
  }
});

test("CI with a TTY reports the backend without entering a terminal viewer", async (t) => {
  const root = fixture(t);
  activate(root);
  const lines = [];
  await presentRuntimeConsole(root, {
    interactive: true,
    env: { CI: "true", ITERM_SESSION_ID: "fixture" },
    write: (line) => lines.push(line),
    follow: () => assert.fail("CI must return"),
    takeOver: () => assert.fail("CI must not replace any viewer"),
    show: async (_, { env }) => assert.equal(env.CI, "true"),
  });
  assert.ok(lines.some((line) => line.includes("后端正在运行")));
});

test("an unexpected tail exit cannot leave a silent viewer, even on code zero", async (t) => {
  const root = fixture(t);
  activate(root);
  for (const [code, signal] of [[0, null], [null, "SIGKILL"]]) {
    const tail = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill() { this.stdout.end(); this.stderr.end(); },
    });
    let turns = 0;
    await assert.rejects(followRuntimeConsole(root, {
      running: () => true,
      spawnTail: () => tail,
      write: () => {},
      pause: async () => {
        assert.equal(++turns, 1);
        tail.emit("exit", code, signal);
      },
    }), /日志查看进程退出.*make dev_logs/u);
  }
});

test("日常视图只隐藏快速成功请求，启动与实时流都保留慢请求、拒绝、取消和诊断", async (t) => {
  const entry = {
    level: "INFO", msg: "request completed", kind: "server", component: "http",
    "logger.name": "server.http", operation: "/jsonrpc.v1.Jsonrpc/PostJsonrpc",
    "rpc.service": "admin", "rpc.method": "me", request: "jsonrpc.post url=admin method=me id=7",
    latency: 0.999, outcome: "success", reason: "", code: 0, rpc_result_code: 0,
  };
  const changes = [
    ["fast", {}], ["slow", { latency: 1 }], ["canceled", { outcome: "canceled" }],
    ["rejected", { level: "WARN", rpc_result_code: 4 }], ["failure", { level: "ERROR", code: 500 }],
    ["partial", { latency: null }], ["reason", { reason: "retry" }], ["other", { "logger.name": "another" }],
    ["err", { err: "timeout" }], ["warning", { warning: "retry" }], ["extra", { degraded: true }],
  ];
  const records = (phase) => changes.map(([name, change]) =>
    JSON.stringify({ ...entry, ...change, request_id: `${phase}-${name}` })).join("\n") + "\n";
  for (const args of [[], ["--log-match=admin"], ["--log-level=DEBUG"], ["--log-full"]]) {
    const root = fixture(t);
    activate(root, { text: records("boot") });
    const controller = new AbortController();
    const output = [];
    const tail = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(), stderr: new PassThrough(),
      kill() { this.stdout.end(); this.stderr.end(); },
    });
    await followRuntimeConsole(root, {
      signal: controller.signal,
      logOptions: parseRuntimeLogOptions(args).logOptions,
      spawnTail: () => tail,
      write: (line) => output.push(line),
      color: true,
      pause: async () => { tail.stdout.write(records("live")); controller.abort(); },
    });
    const text = stripVTControlCharacters(output.join("\n"));
    for (const phase of ["boot", "live"]) {
      for (const [name] of changes) assert.equal(text.includes(`${phase}-${name}`), name !== "fast" || args.length > 0);
    }
    if (!args.length) assert.match(text, /慢请求（成功） 1000\.0 ms/u);
    assert.equal(fs.readFileSync(readRuntimeConsole(root).logFile, "utf8"), records("boot"));
  }
});

test("同一条失败记录可用短编号查到完整追踪，默认只显示排障摘要", async (t) => {
  const root = fixture(t);
  const entry = {
    ts: "2026-12-26T16:23:05+08:00", level: "ERROR", msg: "request completed",
    "logger.name": "server.http", "rpc.service": "sales_order", "rpc.method": "save",
    request_id: "423e48fc6db7464082c69c5c82a6925c", "trace.id": "trace-technical",
    "span.id": "span-technical", "task.id": 678, reason: "数据库连接超时",
    code: 500, outcome: "error", latency: 5.2, stack: "database.driver frame",
    detail: { user: { apiKey: "private-key" } },
  };
  const raw = JSON.stringify(entry);
  activate(root, { text: raw + "\n" });
  const record = runtimeLogRecord(raw);
  assert.equal(record.request_id, entry.request_id);
  assert.equal(record["trace.id"], entry["trace.id"]);
  assert.equal(record.stack, entry.stack);
  assert.doesNotMatch(JSON.stringify(record), /private-key/u);
  for (const full of [false, true]) {
    const stop = new AbortController();
    const output = [];
    await followRuntimeConsole(root, {
      signal: stop.signal, write: (line) => output.push(line), color: false,
      pause: async () => stop.abort(), logOptions: { level: "INFO", match: "", full },
    });
    const text = output.join("\n");
    assert.ok(text.includes(entry.request_id.slice(0, 12)));
    assert.ok(text.includes("数据库连接超时"));
    assert.doesNotMatch(text, /private-key/u);
    for (const value of [entry.request_id, entry.stack, entry["trace.id"], entry["span.id"]])
      assert.equal(text.includes(value), full);
    if (!full) assert.match(text, /sales_order\.save 请求失败 5200\.0 ms/u);
  }
  assert.equal(fs.readFileSync(readRuntimeConsole(root).logFile, "utf8"), raw + "\n");
});

test("就绪状态说明具体依赖、返回码和恢复结果，原始机器字段不混进摘要", async (t) => {
  const root = fixture(t);
  const records = [
    { msg: "dependency not ready", level: "WARN", component: "template_pdf_warmup", status: 503 },
    { msg: "dependency not ready", level: "WARN", component: "postgres", status: 503 },
    { msg: "dependencies ready", level: "INFO" },
  ].map((item) => JSON.stringify({ ...item, operation: "server.http.readyz", "trace.id": "technical-trace" }));
  activate(root, { text: records.join("\n") + "\n" });
  const stop = new AbortController();
  const lines = [];
  await followRuntimeConsole(root, {
    signal: stop.signal, color: false,
    write: (line) => lines.push(line), pause: async () => stop.abort(),
  });
  const text = lines.join("\n");
  assert.match(text, /PDF 模板预热尚未就绪.*503/u);
  assert.match(text, /数据库尚未就绪.*503/u);
  assert.match(text, /依赖已就绪，后端已恢复可用/u);
  assert.doesNotMatch(text, /server.http.readyz|technical-trace/u);
  assert.equal(runtimeLogRecord(records[0]).component, "template_pdf_warmup");
});
