#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { writeTerminalMessage } from "../terminal-log.mjs";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  readActiveRuntimeBundle,
  readRuntimeBundle,
  validActivationHistory,
} from "../local-runtime-bundle.mjs";
import {
  acquireDatabaseMigrationExecutionLock,
  readDatabaseMigrationExecutionLock,
  releaseDatabaseMigrationExecutionLock,
} from "./dev-database-migration-operation-store.mjs";

const DAY = 86400000;
const DEV = "output/dev-workbench";
const BUNDLES = DEV + "/runtime-bundles";
const UUID =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u;
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });
const hash = (value) => createHash("sha256").update(value).digest("hex");
const git = (cwd, ...args) =>
  execFileSync(
    "git",
    ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
    {
      cwd,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !key.startsWith("GIT_"),
          ),
        ),
        GIT_OPTIONAL_LOCKS: "0",
        GIT_NO_LAZY_FETCH: "1",
      },
      encoding: "utf8",
      timeout: args[0] === "ls-files" ? 1500 : 15000,
      maxBuffer: 32 * 1024 ** 2,
    },
  );

function plain(file) {
  return (
    Boolean(stat(file)) &&
    fs.realpathSync(file) === file &&
    !stat(file).isSymbolicLink()
  );
}

function children(dir) {
  if (!stat(dir)) return [];
  if (!plain(dir) || !stat(dir).isDirectory())
    throw new Error("目录路径异常，已停止轮转");
  return fs.readdirSync(dir).sort();
}

function metadata(file, limit = 2 ** 20) {
  if (!plain(file) || !stat(file).isFile() || stat(file).size > limit)
    throw new Error("无法核对轮转元数据");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function references(root) {
  const store = path.join(
    root,
    DEV,
    "database-migration-operations/operations",
  );
  const backups = path.join(root, DEV, "database-migration-backups");
  const ids = new Set();
  let incompleteUntil = 0;
  function collect(file) {
    for (const id of JSON.stringify(metadata(file)).match(
      /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/gu,
    ) || [])
      ids.add(id);
  }
  collect(path.join(root, BUNDLES, "active.json"));
  for (const name of children(store))
    if (name.endsWith(".json")) collect(path.join(store, name));
  for (const dir of children(backups)) {
    for (const name of [
      "backup-restore-report.json",
      "candidate-runtime-proof.json",
    ]) {
      const file = path.join(backups, dir, name);
      const info = stat(file);
      if (!info) continue;
      // An interrupted rehearsal may leave an empty report. Preserve all
      // bundles and logs that could have existed at the time of that report.
      if (
        name === "backup-restore-report.json" &&
        info.isFile() &&
        info.size === 0 &&
        plain(file)
      ) {
        incompleteUntil = Math.max(incompleteUntil, info.mtimeMs);
      } else collect(file);
    }
  }
  return { ids, incompleteUntil };
}

// A bundle can contain the only copy of uncommitted source. Never infer
// reproducibility from the version number, timestamp or component fingerprint.
function bundleIdentity(directory, files) {
  const digest = createHash("sha256");
  for (const name of ["manifest.json", ...files]) {
    const info = fs.lstatSync(path.join(directory, name));
    if (!info.isFile()) throw new Error("运行包文件已变化");
    digest.update(
      JSON.stringify([name, info.dev, info.ino, info.size, info.ctimeMs]),
    );
  }
  return digest.digest("hex");
}

function hasSourceCopies(bundle, active, objects) {
  for (const file of bundle.files) {
    if (file === "runtime/server") continue;
    const data = fs.readFileSync(path.join(bundle.directory, file));
    const current = path.join(active.directory, file);
    if (stat(current)?.isFile() && fs.readFileSync(current).equals(data))
      continue;
    if (!file.startsWith("source/")) return false;
    const oid = createHash("sha1")
      .update("blob " + data.length + "\0")
      .update(data)
      .digest("hex");
    if (!objects.has(oid + " " + file.slice(7))) return false;
  }
  return true;
}

function requireRotationLock(root, operationId) {
  const lock = readDatabaseMigrationExecutionLock(
    path.join(root, DEV, "database-migration-operations"),
  );
  if (
    !operationId ||
    lock?.operationId !== operationId ||
    lock.pid !== process.pid ||
    lock.purpose !== "workspace-runtime-rotation"
  )
    throw new Error("缺少运行锁或锁归属已变化");
}

export function rotationCandidates(
  root,
  { automatic = false, now = Date.now() } = {},
) {
  const dir = path.join(root, BUNDLES);
  const entries = children(dir);
  if (!entries.includes("active.json")) return [];
  if (entries.some((name) => name.startsWith("unreadable-active-")))
    throw new Error("有尚未复核的旧激活记录，已暂停运行包轮转");
  const pointer = metadata(path.join(dir, "active.json"));
  if (!validActivationHistory(pointer)) throw new Error("运行包指针无效");
  const { ids: keep, incompleteUntil } = references(root);
  if (!plain(path.join(dir, pointer.id))) throw new Error("无法确认当前运行包");

  const backend = [];
  for (const id of entries) {
    const base = path.join(dir, id);
    if (!UUID.test(id) || !stat(base).isDirectory() || id === pointer.id)
      continue;
    const file = path.join(base, "manifest.json");
    if (!stat(file)) continue;
    const item = metadata(file);
    if (
      item.scope !== "backend" ||
      item.id !== id ||
      !Number.isFinite(Date.parse(item.builtAt))
    )
      continue;
    backend.push({ id, time: Date.parse(item.builtAt) });
  }
  backend.sort((a, b) => b.time - a.time);
  // The one-shot worker validates one old candidate outside the restart lock.
  const expired = backend
    .slice(2)
    .filter(({ id, time }) => !keep.has(id) && time > incompleteUntil)
    .slice(0, automatic ? 1 : Infinity);
  const candidates = [];
  if (expired.length) {
    const active = readActiveRuntimeBundle(root);
    const objects = new Set(
      git(
        root,
        "rev-list",
        "--objects",
        "HEAD",
        "--",
        "server",
        "config",
      ).split("\n"),
    );
    for (const { id } of expired) {
      const bundle = readRuntimeBundle(root, id);
      if (
        bundle.scope === "backend" &&
        hasSourceCopies(bundle, active, objects)
      ) {
        candidates.push({
          relative: BUNDLES + "/" + id,
          proof: bundle.artifactHash,
          identity: bundleIdentity(bundle.directory, bundle.files),
        });
      }
    }
  }
  const logs = DEV + "/database-migration-runtime";
  for (const name of children(path.join(root, logs))) {
    if (!name.endsWith(".log")) continue;
    const id = name.slice(0, -4);
    const file = path.join(root, logs, name);
    if (
      UUID.test(id) &&
      !keep.has(id) &&
      !entries.includes(id) &&
      stat(file).isFile() &&
      stat(file).mtimeMs > incompleteUntil &&
      stat(file).mtimeMs < now - 7 * DAY
    ) {
      candidates.push({ relative: logs + "/" + name });
    }
  }
  return automatic ? candidates.slice(0, 9) : candidates;
}

// Only explicitly temporary custom browser runs. Default diagnostics, partial
// results and directories with other evidence stay at their original paths.
function browserFiles(root, now, current, deadline = Infinity) {
  const items = [];
  for (const base of ["output/playwright", "output/style-l1"]) {
    for (const run of children(path.join(root, base))) {
      if (!/^(?:tmp|scratch|debug)-[a-zA-Z0-9_-]+$/u.test(run)) continue;
      remaining(deadline);
      const dir = path.join(root, base, run);
      if (!stat(dir).isDirectory() || (current && intersects(dir, current)))
        continue;
      const names = children(dir);
      const report = "scenario-results.json";
      if (
        !names.includes(report) ||
        !names.every(
          (name) =>
            (name === report || name.endsWith(".png")) &&
            stat(path.join(dir, name)).isFile(),
        )
      )
        continue;
      const records = metadata(path.join(dir, report));
      if (
        !Array.isArray(records) ||
        !records.length ||
        !records.every(
          (row) =>
            row?.status === "passed" && row.selectedCount === records.length,
        )
      )
        continue;
      const screenshots = new Set(records.map((row) => row.name + ".png"));
      if (
        screenshots.size !== records.length ||
        !records.every(
          (row) =>
            typeof row.name === "string" &&
            row.name &&
            !row.name.endsWith("-failure"),
        ) ||
        names.some((name) => name !== report && !screenshots.has(name))
      )
        continue;
      const age =
        now -
        names.reduce(
          (latest, name) =>
            Math.max(latest, stat(path.join(dir, name)).mtimeMs),
          0,
        );
      for (const name of names)
        if (age > (name === report ? 30 : 7) * DAY)
          items.push({
            relative: path.join(base, run, name),
            group: path.join(base, run),
          });
    }
  }
  return items;
}

function intersects(left, right) {
  return (
    left === right ||
    left.startsWith(right + path.sep) ||
    right.startsWith(left + path.sep)
  );
}

// Only complete Vite prebundles. An optimizer staging folder, unlisted file or
// symlink is enough to keep the entire port, including the original metadata.
function viteCaches(root, now, currentPort, deadline = Infinity) {
  const items = [];
  for (const app of ["desktop", "workbench"]) {
    const base = "web/.vite-cache/" + app;
    for (const port of children(path.join(root, base))) {
      if (!/^\d{4,5}$/u.test(port) || port === String(currentPort)) continue;
      remaining(deadline);
      const relative = base + "/" + port;
      const dir = path.join(root, relative);
      if (!stat(dir).isDirectory() || children(dir).join() !== "deps") continue;
      const deps = path.join(dir, "deps");
      if (!stat(deps)?.isDirectory() || stat(deps).mtimeMs >= now - 7 * DAY)
        continue;
      const file = path.join(deps, "_metadata.json");
      if (!stat(file)?.isFile()) continue;
      const meta = metadata(file);
      if (!meta?.optimized || !meta.chunks) continue;
      const allowed = new Set(["package.json", "_metadata.json"]);
      for (const entry of [
        ...Object.values(meta.optimized),
        ...Object.values(meta.chunks),
      ]) {
        if (
          typeof entry?.file === "string" &&
          /^[^/]+\.js$/u.test(entry.file)
        ) {
          allowed.add(entry.file);
          allowed.add(entry.file + ".map");
        }
      }
      const snapshot = [];
      if (
        children(deps).every((name) => {
          const info = stat(path.join(deps, name));
          if (
            !allowed.has(name) ||
            !info.isFile() ||
            info.mtimeMs >= now - 7 * DAY
          )
            return false;
          snapshot.push([name, info.ino, info.size, info.ctimeMs]);
          return true;
        })
      )
        items.push({ relative, port, proof: hash(JSON.stringify(snapshot)) });
    }
  }
  return items;
}

// Historical validation checkouts are opt-in. A path alone never proves ownership.
function checkedCopy(root, relative) {
  const dir = path.join(root, relative);
  if (
    !relative.startsWith("output/") ||
    path.relative(root, dir) !== relative ||
    !plain(dir) ||
    !stat(dir).isDirectory()
  )
    throw new Error("副本路径异常");
  if (
    /^output\/(?:qa|ops)\/[\w.-]+\/(?:[\w.-]+\/){1,2}web\/node_modules$/u.test(
      relative,
    )
  ) {
    const lock = path.join(dir, ".pnpm/lock.yaml");
    if (!plain(lock) || !stat(lock).isFile()) throw new Error("缺少依赖锁");
    const oid = git(root, "hash-object", "--", lock).trim();
    if (
      !git(root, "rev-list", "--objects", "HEAD", "--", "web/pnpm-lock.yaml")
        .split("\n")
        .includes(oid + " web/pnpm-lock.yaml")
    )
      throw new Error("依赖版本不可追溯");
    return { relative, proof: oid };
  }
  if (
    !/^output\/qa\/[\w.-]+\/(?:workbench-source(?:-[\w-]+)?|checkpoint-build-source)$/u.test(
      relative,
    )
  )
    throw new Error("未登记的副本");
  if (
    !stat(path.join(dir, ".git"))?.isDirectory() ||
    [
      ".git/index.lock",
      ".git/commondir",
      ".git/worktrees",
      ".git/objects/info/alternates",
      "web/build-workbench/workbench-build.json",
      "web/build-workbench/.workbench-artifact.json",
    ].some((name) => stat(path.join(dir, name)))
  )
    throw new Error("副本有锁、外部引用或构建证据");
  for (const record of git(dir, "ls-files", "-v", "-z").split("\0")) {
    if (
      record &&
      !record.startsWith("H ") &&
      !(record.startsWith("S ") && !stat(path.join(dir, record.slice(2))))
    )
      throw new Error("副本存在未核对的索引标志");
  }
  const parent = path.dirname(dir);
  for (const name of children(parent)) {
    if (!/^(?:artifact|workbench-source)(?:-[\w-]+)?\.json$/u.test(name))
      continue;
    // Legacy artifact manifests also embed the complete build inventory.
    const receipt = metadata(path.join(parent, name), 16 * 1024 ** 2);
    if (
      typeof receipt?.source === "string" &&
      path.basename(receipt.source) === path.basename(dir)
    )
      throw new Error("制品回执仍引用此副本");
  }
  const sha = git(dir, "rev-parse", "HEAD").trim();
  git(root, "merge-base", "--is-ancestor", sha, "HEAD");
  for (const ref of git(dir, "for-each-ref", "--format=%(objectname)")
    .trim()
    .split("\n")
    .filter(Boolean))
    git(root, "cat-file", "-e", ref);
  const status = git(
    dir,
    "status",
    "--porcelain",
    "-z",
    "--untracked-files=all",
    "--ignored",
  )
    .split("\0")
    .filter(Boolean);
  if (
    status.some(
      (line) =>
        line !== "!! toolchain/bin/dev-permission-relationships" &&
        !/^!! web\/build-workbench\/[^\n]+\.(?:js|css|svg|html|txt|png)$/u.test(
          line,
        ),
    )
  )
    throw new Error("副本包含额外文件或变更");
  return { relative, proof: sha };
}

function remaining(deadline) {
  const budget = Math.floor(deadline - performance.now());
  if (budget < 1) throw new Error("轮转检查超时");
  return Math.min(2000, budget);
}

function localMounts(deadline) {
  const read = (...args) =>
    execFileSync("docker", args, {
      timeout: remaining(deadline),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 4 * 1024 ** 2,
    }).trim();
  const endpoint =
    process.env.DOCKER_HOST ||
    read("context", "inspect", "--format", "{{.Endpoints.docker.Host}}");
  if (!endpoint.startsWith("unix:///")) throw new Error("无法确认本机容器挂载");
  const ids = read("--host", endpoint, "ps", "-aq");
  if (!ids) return [];
  return read(
    "--host",
    endpoint,
    "inspect",
    "--format",
    '{{range .Mounts}}{{if eq .Type "bind"}}{{println .Source}}{{end}}{{end}}',
    ...ids.split("\n"),
  )
    .split("\n")
    .filter(Boolean)
    .map((name) => name.replace(/^\/host_mnt\//u, "/"));
}

function inspectOpenFiles(ports, deadline = Infinity) {
  const query = (...args) =>
    execFileSync("/usr/sbin/lsof", ["-nP", "-Fn", ...args], {
      encoding: "utf8",
      timeout: remaining(deadline),
      maxBuffer: 32 * 1024 ** 2,
      stdio: ["ignore", "pipe", "pipe"],
    });
  const mounts = localMounts(deadline);
  const files = query("-u", String(process.getuid())).split("\n");
  const listeners = ports
    ? new Set(
        [...query("-iTCP", "-sTCP:LISTEN").matchAll(/:(\d+)$/gmu)].map(
          (match) => match[1],
        ),
      )
    : new Set();
  return { files, listeners, mounts };
}

export function planRotation(
  root,
  {
    automatic = false,
    webEvent,
    copies = [],
    now = Date.now(),
    inspect = inspectOpenFiles,
    deadline = Infinity,
  } = {},
) {
  const candidates = webEvent
    ? []
    : rotationCandidates(root, { automatic, now });
  if (!automatic) {
    if (!webEvent || webEvent.port)
      candidates.push(...viteCaches(root, now, webEvent?.port, deadline));
    if (!webEvent || webEvent.outputDir)
      candidates.push(
        ...browserFiles(root, now, webEvent?.outputDir, deadline),
      );
    if (!webEvent)
      for (const name of new Set(copies))
        candidates.push(checkedCopy(root, name));
  }
  if (!candidates.length) return [];
  remaining(deadline);
  if (git(root, "ls-files", "--", "output", "web/.vite-cache"))
    throw new Error("存在受版本控制的产物");
  const {
    files,
    listeners,
    mounts = [],
  } = inspect(
    candidates.some((item) => item.port),
    deadline,
  );
  const busy = new Set();
  const checked = new Set();
  const plan = [];
  const selected = new Set();
  for (const item of candidates) {
    const group = item.group || item.relative;
    if (!checked.has(group)) {
      const target = path.join(root, group);
      if (
        listeners.has(item.port) ||
        mounts.some((name) => intersects(target, name)) ||
        files.some(
          (line) =>
            line === "n" + target || line.startsWith("n" + target + "/"),
        )
      )
        busy.add(group);
      checked.add(group);
    }
    const file = path.join(root, item.relative);
    if (busy.has(group) || !plain(file)) continue;
    if (webEvent && !selected.has(group) && selected.size >= 8) break;
    selected.add(group);
    const { dev, ino, mtimeMs, size } = stat(file);
    plan.push({ ...item, dev, ino, mtimeMs, size });
  }
  return plan;
}

export function executeRotation(
  root,
  plan,
  trash = path.join(os.homedir(), ".Trash"),
  report = () => {},
) {
  let batch;
  for (const item of plan) {
    const file = path.join(root, item.relative);
    const current = stat(file);
    if (
      path.relative(root, file) !== item.relative ||
      !plain(file) ||
      ["dev", "ino", "size", "mtimeMs"].some(
        (key) => item[key] !== current[key],
      )
    )
      throw new Error("轮转对象已变化");
    if (!/^(?:output|web\/\.vite-cache)\//u.test(item.relative))
      throw new Error("轮转路径越界");
    if (
      !plain(trash) ||
      stat(trash).uid !== process.getuid() ||
      stat(trash).dev !== current.dev
    )
      throw new Error("当前用户同卷废纸篓不可用");
    batch ??= fs.mkdtempSync(path.join(trash, "plush-output-"));
    const destination = path.join(batch, item.relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    if (stat(destination)) throw new Error("废纸篓目标已存在");
    fs.renameSync(file, destination);
    if (stat(destination).ino !== current.ino)
      throw new Error("废纸篓读回失败");
    if (stat(file)) throw new Error("轮转后原路径仍存在");
    report(item.relative, path.basename(batch));
  }
  return plan.length;
}

const projectRoot = path.resolve(import.meta.dirname, "../..");
const isLocal = () =>
  process.platform === "darwin" && !process.env.CI && !process.env.GITLAB_CI;
const workerFlag = "--from-local-launcher";

// The guard owns admission. Do not enqueue housekeeping behind a live QA job.
// fd 3 carries a single event. Neither inherited environment nor bare CLI
// invocation can turn a manual preview into a write.
export function submitRotation(
  root,
  event,
  notify,
  { probe = execFile, launch = spawn } = {},
) {
  const env = Object.fromEntries(
    ["HOME", "PATH", "TMPDIR", "USER", "LANG", "DOCKER_HOST", "DOCKER_CONTEXT"]
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  );
  env.GIT_OPTIONAL_LOCKS = "0";
  const failed = () => notify("[异步] 未能提交轮转，保留原文件", "warning");
  probe(
    process.execPath,
    ["--plush-guard-status"],
    { env, timeout: 1000, maxBuffer: 8192 },
    (error, stdout) => {
      try {
        if (error) return failed();
        const guard = JSON.parse(stdout);
        if (
          guard.schema !== "plush.node-kernel-guard/v1" ||
          !Number.isInteger(guard.jobOwner)
        )
          return failed();
        if (guard.jobOwner !== 0)
          return notify("[异步] QA 作业正在运行，本次跳过轮转", "muted");
        const child = launch(
          process.execPath,
          [import.meta.filename, workerFlag],
          {
            cwd: root,
            env,
            detached: true,
            stdio: ["ignore", "ignore", "ignore", "pipe"],
          },
        );
        const pipe = child.stdio[3];
        child.once("error", failed);
        pipe.once("error", failed);
        child.unref();
        pipe.end(JSON.stringify({ ...event, issuedAt: Date.now() }), () => {
          if (child.pid) notify("[异步] 已提交轮转，不等待清理结果", "muted");
          pipe.destroy();
        });
      } catch {
        failed();
      }
    },
  );
}

function dispatchRotation(
  root,
  event,
  notify = (text, tone) =>
    writeTerminalMessage(text, { tone, stream: process.stderr }),
) {
  if (
    !isLocal() ||
    root !== projectRoot ||
    process.env.NODE_TEST_CONTEXT ||
    process.env.PLUSH_NODE_GUARD_JOB
  )
    return;
  try {
    if (!plain(root) || !stat(path.join(root, ".git"))?.isDirectory()) return;
    if (
      process.env.DOCKER_HOST &&
      !process.env.DOCKER_HOST.startsWith("unix:///")
    )
      return notify("[异步] Docker 目标不是本机，跳过轮转", "warning");
    const disk = fs.statfsSync(root);
    if (disk.bavail * disk.bsize < 15 * 1024 ** 3)
      notify("本机可用空间不足 15 GiB，请检查大文件和废纸篓", "warning");
    submitRotation(root, event, notify);
  } catch {
    notify("[异步] 未能提交轮转，保留原文件", "warning");
  }
}

export function rotateAfterRestart(root, progress, bundleId) {
  dispatchRotation(root, { kind: "backend", bundleId }, progress);
}

// Keep all hashing, Git, Docker and process inspection outside the lock.
// Once acquired, recheck activation and references before the first rename.
export function rotateBackendBatch(
  root,
  bundleId,
  { inspect, trash, report, deadline = performance.now() + 15000 } = {},
) {
  const store = path.join(root, DEV, "database-migration-operations");
  if (!plain(store) || readDatabaseMigrationExecutionLock(store)) return null;
  const pointer = path.join(root, BUNDLES, "active.json");
  const active = metadata(pointer);
  if (!UUID.test(bundleId) || active.id !== bundleId) return null;
  const plan = planRotation(root, { automatic: true, inspect, deadline });
  if (!plan.length) return 0;
  remaining(deadline);
  const operationId = randomUUID();
  try {
    acquireDatabaseMigrationExecutionLock(store, operationId, {
      purpose: "workspace-runtime-rotation",
    });
  } catch (error) {
    if (error.code === "DATABASE_MIGRATION_LOCKED") return null;
    throw error;
  }
  try {
    requireRotationLock(root, operationId);
    if (JSON.stringify(metadata(pointer)) !== JSON.stringify(active))
      return null;
    const { ids, incompleteUntil } = references(root);
    for (const item of plan) {
      const id = path.basename(item.relative, ".log");
      if (ids.has(id) || item.mtimeMs <= incompleteUntil) return null;
      if (item.proof) {
        const manifest = metadata(
          path.join(root, item.relative, "manifest.json"),
        );
        if (
          manifest.id !== id ||
          manifest.artifactHash !== item.proof ||
          Date.parse(manifest.builtAt) <= incompleteUntil ||
          !Array.isArray(manifest.files) ||
          manifest.files.some(
            (name) =>
              typeof name !== "string" ||
              name.split("/").includes("..") ||
              path.isAbsolute(name),
          ) ||
          bundleIdentity(path.join(root, item.relative), manifest.files) !==
            item.identity
        )
          return null;
      } else if (stat(path.join(root, BUNDLES, id))) return null;
    }
    remaining(deadline);
    return executeRotation(root, plan, trash, report);
  } finally {
    if (!releaseDatabaseMigrationExecutionLock(store, operationId))
      throw new Error("轮转锁已变化");
  }
}

// A second independent read catches a listener appearing or a cache being
// rewritten while the first scan was running. Never extend the first plan.
export function rotateWebBatch(
  root,
  webEvent,
  { inspect, trash, report, now = Date.now() } = {},
) {
  if (!webEvent?.port && !webEvent?.outputDir)
    throw new Error("缺少前端运行位置");
  const deadline = performance.now() + 3000;
  const first = planRotation(root, { webEvent, inspect, now, deadline });
  if (!first.length) return 0;
  // Recheck ownership first, then read the file identities immediately before moving.
  const live = (inspect || inspectOpenFiles)(Boolean(webEvent.port), deadline);
  const second = planRotation(root, {
    webEvent,
    inspect: () => live,
    now,
    deadline,
  });
  remaining(deadline);
  if (JSON.stringify(first) !== JSON.stringify(second))
    throw new Error("前端临时产物或占用状态已变化");
  return executeRotation(root, second, trash, report);
}

export function rotateWebOutputs(root, webEvent, progress) {
  dispatchRotation(root, { kind: "web", ...webEvent }, progress);
}

function runEvent(root, event) {
  const { kind, issuedAt, port, outputDir, bundleId } = event;
  if (
    !["web", "backend"].includes(kind) ||
    !Number.isSafeInteger(issuedAt) ||
    !plain(root) ||
    !stat(path.join(root, ".git"))?.isDirectory()
  )
    return;
  const dir = path.join(root, DEV, "retention");
  if (!plain(path.join(root, DEV))) return;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!plain(dir)) return;
  const target = path.join(dir, kind + "-latest.json");
  if (stat(target) && metadata(target).issuedAt >= issuedAt) return;
  const result = { kind, issuedAt, status: "skipped", count: 0 };
  const report = (_relative, batch) => {
    result.count++;
    result.batch = batch;
  };
  try {
    // A guarded QA job can wait for admission. Never consume a stale request.
    const age = Date.now() - issuedAt;
    if (age < 0 || age > 30000) result.status = "expired";
    else {
      if (
        kind === "web" &&
        ((port !== undefined && !/^\d{4,5}$/u.test(String(port))) ||
          (outputDir !== undefined &&
            (typeof outputDir !== "string" ||
              !path.resolve(outputDir).startsWith(root + path.sep))))
      )
        throw new Error("前端事件无效");
      const count =
        kind === "backend"
          ? rotateBackendBatch(root, bundleId, { report })
          : rotateWebBatch(root, { port, outputDir }, { report });
      if (count !== null) {
        result.count = count;
        result.status = "complete";
      }
    }
  } catch {
    result.status = "incomplete";
  }
  const tmp = path.join(dir, randomUUID() + ".tmp");
  try {
    fs.writeFileSync(
      tmp,
      JSON.stringify({ ...result, finishedAt: Date.now() }) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    fs.renameSync(tmp, target);
  } finally {
    if (stat(tmp)) fs.unlinkSync(tmp);
  }
}

export function readRotationStatus(root) {
  const messages = [];
  for (const [kind, label] of [
    ["backend", "后端"],
    ["web", "前端"],
  ]) {
    const file = path.join(root, DEV, "retention", kind + "-latest.json");
    try {
      if (!stat(file)) continue;
      const { status, count, finishedAt } = metadata(file);
      const when = new Date(finishedAt);
      if (
        !Number.isSafeInteger(count) ||
        count < 0 ||
        !Number.isFinite(when.getTime())
      )
        throw new Error();
      const title = {
        complete: "完成",
        incomplete: "未完成",
        skipped: "已跳过",
        expired: "已过期",
      }[status];
      if (typeof title !== "string") throw new Error();
      messages.push({
        text: `[local-runtime] [异步] ${label}最近一次轮转${title}，移入废纸篓 ${count} 项（${when.toLocaleString("zh-CN", { hour12: false })}）`,
        tone: status === "complete" ? "muted" : "warning",
      });
    } catch {
      messages.push({
        text: `[local-runtime] [提示] ${label}轮转记录不可用`,
        tone: "warning",
      });
    }
  }
  return messages;
}

function main(args) {
  if (process.platform !== "darwin" || process.env.CI || process.env.GITLAB_CI)
    throw new Error("此入口仅用于本机 macOS");
  const root = fs.realpathSync(projectRoot);
  if (args.length === 1 && args[0] === workerFlag) {
    const pipe = fs.fstatSync(3);
    if (!pipe.isSocket() && !pipe.isFIFO()) throw new Error("缺少本机启动事件");
    const bytes = fs.readFileSync(3);
    if (!bytes.length || bytes.length > 8192)
      throw new Error("本机启动事件长度无效");
    runEvent(root, JSON.parse(bytes.toString("utf8")));
    return;
  }
  const copies = [];
  let apply;
  while (args.length) {
    const option = args.shift();
    if (option === "--copy" && args[0]) copies.push(args.shift());
    else if (option === "--apply" && !apply && /^[a-f0-9]{64}$/u.test(args[0]))
      apply = args.shift();
    else
      throw new Error(
        "用法：node scripts/qa/output-rotation.mjs [--copy <相对目录>]... [--apply <预览摘要>]",
      );
  }
  const id = randomUUID();
  const storePath = path.join(root, DEV, "database-migration-operations");
  if (!plain(storePath)) throw new Error("无法确认本机运行锁目录");
  if (apply) acquireDatabaseMigrationExecutionLock(storePath, id);
  try {
    const plan = planRotation(root, { copies });
    const digest = hash(JSON.stringify(plan));
    if (!apply) {
      console.log(
        JSON.stringify({ plan, count: plan.length, digest }, null, 2),
      );
      return;
    }
    if (digest !== apply) throw new Error("预览已变化，未执行，请重新核对");
    const total = executeRotation(root, plan, undefined, (name, result) =>
      console.log(result, name),
    );
    console.log("轮转完成", total);
  } finally {
    if (apply && !releaseDatabaseMigrationExecutionLock(storePath, id))
      throw new Error("轮转锁读回失败");
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
