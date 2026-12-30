#!/usr/bin/env node
import fs from "node:fs";
import {
  marker,
  registeredBatch,
  runTemporary,
} from "./lib/temporary-output.mjs";
import {
  RETENTION_DAYS,
  buildOutputRetentionPreview,
} from "./output-retention-preview.mjs";
import { outputFileDigest } from "./lib/output-file-digest.mjs";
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

import {
  LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA,
  LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT,
} from "./lib/local-acceptance-receipt.mjs";

const DAY = 86400000;
const TEMP_BROWSER = /^(?:tmp|scratch|debug)-[a-zA-Z0-9_-]+$/u;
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
    // 新建但尚未激活的候选可能正在等待启动。旧指针中仍登记的版本继续受保护。
    .filter(
      ({ id, time }) =>
        !keep.has(id) && time > incompleteUntil && time < now - DAY,
    )
    .reverse()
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
      stat(file).mtimeMs < now - RETENTION_DAYS.log * DAY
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
  for (const base of ["output/playwright", "output/style-l1", "output/qa"]) {
    for (const run of children(path.join(root, base))) {
      if (!TEMP_BROWSER.test(run)) continue;
      remaining(deadline);
      const dir = path.join(root, base, run);
      if (!stat(dir)?.isDirectory() || (current && intersects(dir, current)))
        continue;
      if (base === "output/qa" && !stat(path.join(dir, marker))) continue;
      const names = children(dir);
      if (names.includes(marker)) {
        const batch = registeredBatch(root, dir, now);
        if (batch) {
          const group = path.join(base, run);
          const registration = hash(JSON.stringify(batch.data));
          for (const name of batch.due)
            items.push({
              relative: path.join(group, name),
              group,
              registration,
            });
        }
        continue;
      }
      if (base === "output/qa" || run.startsWith("tmp-ai-")) continue;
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
      const browserProof = hash(JSON.stringify(records));
      // 同批次先移动截图，最后才移动判定依据，中断后仍能复核余项。
      for (const name of [...names.filter((entry) => entry !== report), report])
        if (
          age >
          (name === report
            ? RETENTION_DAYS.report
            : RETENTION_DAYS.screenshot) *
            DAY
        )
          items.push({
            relative: path.join(base, run, name),
            group: path.join(base, run),
            browserProof,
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
      if (
        !stat(deps)?.isDirectory() ||
        stat(deps).mtimeMs >= now - RETENTION_DAYS.vite * DAY
      )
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
            info.mtimeMs >= now - RETENTION_DAYS.vite * DAY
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
// 顶层时间戳无法反映已有子文件的原地改写。只在显式 --copy 时遍历，不跟随链接。
function copyIdentity(directory) {
  const digest = createHash("sha256");
  function walk(dir) {
    for (const name of children(dir)) {
      const file = path.join(dir, name);
      const info = fs.lstatSync(file);
      digest.update(
        JSON.stringify([
          path.relative(directory, file),
          info.dev,
          info.ino,
          info.size,
          info.ctimeMs,
        ]),
      );
      if (info.isDirectory()) walk(file);
    }
  }
  walk(directory);
  return digest.digest("hex");
}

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
    return { relative, proof: oid, copyIdentity: copyIdentity(dir) };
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
  return { relative, proof: sha, copyIdentity: copyIdentity(dir) };
}

// 自定义验收目录只轮转可验证的临时程序，原始日志、截图和回执始终留在原处。
function acceptanceProof(root, run, now) {
  if (
    !/^output\/qa\/[\w-]+\/local-lifecycle(?:-[\w-]+)?$/u.test(run) ||
    run.startsWith(LOCAL_ACCEPTANCE_LIFECYCLE_OUTPUT + "/")
  )
    throw new Error("仅支持独立的本机验收批次");
  const dir = path.join(root, run);
  const binary = path.join(dir, "plush-acceptance-server");
  const records = [
    "receipt.json",
    "execution-result.json",
    "cleanup-independent-readback.json",
  ].map((name) => path.join(dir, name));
  const files = [binary, ...records];
  const identity = () =>
    files.map((file) => {
      const info = stat(file);
      if (
        !plain(file) ||
        !info.isFile() ||
        info.nlink !== 1 ||
        info.uid !== process.getuid() ||
        info.mtimeMs >= now - RETENTION_DAYS.acceptance * DAY
      )
        throw new Error("验收文件身份或保留期不符");
      return [info.dev, info.ino, info.size, info.ctimeMs];
    });
  const before = identity();
  const [receipt, execution, cleanup] = records.map((file) => metadata(file));
  const { commit, runID, boundary, stages } = receipt;
  if (
    receipt.schemaVersion !== LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA ||
    typeof commit !== "string" ||
    !/^[0-9a-f]{40}$/u.test(commit) ||
    typeof runID !== "string" ||
    !/^[a-z0-9_]+$/u.test(runID) ||
    ![receipt, execution, cleanup].every((r) => r.status === "passed") ||
    receipt.failure ||
    receipt.cleanup?.complete !== true ||
    !Array.isArray(receipt.cleanup.residualDatabases) ||
    receipt.cleanup.residualDatabases.length ||
    boundary?.simulatedDataOnly !== true ||
    boundary.targetDeploymentEvidence !== false ||
    boundary.customerUAT !== false ||
    !Array.isArray(stages) ||
    stages[0]?.stage !== "preflight" ||
    stages[0].sourceClean !== true ||
    stages[0].commitVerified !== true ||
    !stages.every((s) => s.status === "passed") ||
    execution.sourceCommit !== commit ||
    execution.runID !== runID ||
    execution.exitCode !== 0 ||
    execution.signal !== null ||
    execution.processSpawnError !== false ||
    cleanup.sourceCommit !== commit ||
    cleanup.residualDatabaseCount !== 0 ||
    !Array.isArray(cleanup.isolatedPortsFree) ||
    !cleanup.isolatedPortsFree.length ||
    !cleanup.isolatedPortsFree.every(
      (port) =>
        /^[1-9][0-9]{0,4}$/u.test(String(port)) && Number(port) <= 65535,
    ) ||
    JSON.stringify([receipt, execution, cleanup]).includes(
      "plush-acceptance-server",
    )
  )
    throw new Error("验收未通过、清理未完成或回执不一致");
  const times = [
    execution.startedAt,
    receipt.generatedAt,
    receipt.completedAt,
    execution.finishedAt,
    cleanup.checkedAt,
  ].map((t) => Date.parse(t));
  if (
    !times.every(
      (t, i) =>
        Number.isFinite(t) &&
        t < now - RETENTION_DAYS.acceptance * DAY &&
        (!i || t >= times[i - 1]),
    ) ||
    stat(binary).mtimeMs < times[0] ||
    stat(binary).mtimeMs > times[2]
  )
    throw new Error("验收时间与程序不匹配");
  git(root, "merge-base", "--is-ancestor", commit, "HEAD");
  // 读取嵌入的构建信息，不启动历史服务。
  const fields = execFileSync("go", ["version", "-m", binary], {
    cwd: root,
    encoding: "utf8",
    timeout: 10000,
    env: { ...process.env, GOTOOLCHAIN: "local", GOENV: "off" },
  })
    .split("\n")
    .map((s) => s.trim());
  if (
    !fields.includes("path\tserver/cmd/server") ||
    !fields.includes("build\tvcs.revision=" + commit) ||
    !fields.includes("build\tvcs.modified=false") ||
    !fields.includes('build\t-ldflags="-X main.Version=' + commit + '"')
  )
    throw new Error("验收程序来源未核实");
  const info = stat(binary);
  const sha = outputFileDigest(binary, info);
  const parent = path.dirname(dir);
  const peer = children(parent)
    .filter(
      (name) =>
        name.startsWith("shared-fresh-") &&
        UUID.test(name.slice("shared-fresh-".length)),
    )
    .map((name) => path.join(parent, name, "candidate-server"))
    .find((file) => {
      const copy = stat(file);
      return (
        copy?.isFile() &&
        copy.nlink === 1 &&
        copy.uid === process.getuid() &&
        copy.size === info.size &&
        copy.dev === info.dev &&
        copy.ino !== info.ino &&
        plain(file) &&
        outputFileDigest(file, copy) === sha
      );
    });
  if (!peer) throw new Error("缺少同批次独立且内容相同的验收程序");
  const proof = hash(
    JSON.stringify([
      before,
      receipt,
      execution,
      cleanup,
      sha,
      path.relative(root, peer),
      stat(peer).ino,
      stat(peer).ctimeMs,
    ]),
  );
  if (JSON.stringify(before) !== JSON.stringify(identity()))
    throw new Error("验收目录已变化");
  return proof;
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

export function inspectOpenFiles(ports, deadline = Infinity) {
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
    acceptance,
    now = Date.now(),
    inspect = inspectOpenFiles,
    deadline = Infinity,
  } = {},
) {
  if (acceptance !== undefined && (automatic || webEvent || copies.length))
    throw new Error("验收程序须单独复核");
  const candidates =
    acceptance !== undefined
      ? [
          {
            relative: acceptance + "/plush-acceptance-server",
            group: acceptance,
            acceptanceProof: acceptanceProof(root, acceptance, now),
          },
        ]
      : webEvent
        ? []
        : rotationCandidates(root, { automatic, now });
  if (!automatic && acceptance === undefined) {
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
    if (item.acceptanceProof && busy.has(group))
      throw new Error("验收目录仍被占用");
    if (busy.has(group) || !plain(file)) continue;
    if (webEvent && !selected.has(group) && selected.size >= 8) break;
    selected.add(group);
    const { dev, ino, mtimeMs, ctimeMs, size } = stat(file);
    plan.push({ ...item, dev, ino, mtimeMs, ctimeMs, size });
  }
  return plan;
}

export function executeRotation(
  root,
  plan,
  trash = path.join(os.homedir(), ".Trash"),
  report = () => {},
) {
  // 移动整批之前复核通过回执，不能在已变为失败时按旧计划移走截图。
  const reviewed = new Map();
  for (const item of plan) {
    if (item.copyIdentity) {
      const copy = checkedCopy(root, item.relative);
      if (copy.copyIdentity !== item.copyIdentity || copy.proof !== item.proof)
        throw new Error("历史副本已变化");
    }
    if (item.registration) {
      if (!reviewed.has(item.group)) {
        const batch = registeredBatch(
          root,
          path.join(root, item.group),
          Date.now(),
        );
        if (!batch || !batch.due.includes(path.basename(item.relative)))
          throw new Error("临时批次已变化");
        reviewed.set(item.group, hash(JSON.stringify(batch.data)));
      }
      if (reviewed.get(item.group) !== item.registration)
        throw new Error("临时批次登记已变化");
    }
    if (item.browserProof) {
      if (!reviewed.has(item.group)) {
        const report = path.join(root, item.group, "scenario-results.json");
        reviewed.set(item.group, hash(JSON.stringify(metadata(report))));
      }
      if (reviewed.get(item.group) !== item.browserProof)
        throw new Error("浏览器回执已变化");
    }
  }
  let batch;
  for (const item of plan) {
    const file = path.join(root, item.relative);
    const current = stat(file);
    if (
      path.relative(root, file) !== item.relative ||
      !plain(file) ||
      ["dev", "ino", "size", "mtimeMs", "ctimeMs"].some(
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
    if (
      item.acceptanceProof &&
      (item.relative !== item.group + "/plush-acceptance-server" ||
        item.acceptanceProof !== acceptanceProof(root, item.group, Date.now()))
    )
      throw new Error("验收程序或回执已变化");
    batch ??= fs.mkdtempSync(path.join(trash, "plush-output-"));
    const destination = path.join(batch, item.relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    if (stat(destination)) throw new Error("废纸篓目标已存在");
    fs.renameSync(file, destination);
    if (stat(destination).ino !== current.ino)
      throw new Error("废纸篓读回失败");
    if (stat(file)) throw new Error("轮转后原路径仍存在");
    if (item.registration && path.basename(file) === marker)
      fs.rmdirSync(path.dirname(file));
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
  saveRotationReceipt(root, result);
}

// 失败批次只出现在复核摘要中，永不因到期进入移动计划。
export function failedDiagnostics(root, now = Date.now()) {
  const result = { batches: 0, bytes: 0, unreadable: 0 };
  function review(dir, report, browser) {
    const file = path.join(dir, report);
    if (!stat(file)) return;
    try {
      const value = metadata(file);
      const failed = browser
        ? Array.isArray(value) && value.some((row) => row?.status === "failed")
        : value?.schemaVersion === LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA &&
          value.status === "failed";
      if (!failed) return;
      const files = children(dir).filter(
        (name) =>
          name === report ||
          (browser ? name.endsWith(".png") : name.endsWith(".log")),
      );
      let bytes = 0;
      for (const name of files) {
        const info = fs.lstatSync(path.join(dir, name));
        if (!info.isFile()) throw new Error("诊断文件类型异常");
        if (info.mtimeMs >= now - RETENTION_DAYS.failure * DAY) return;
        bytes += info.size;
      }
      result.batches++;
      result.bytes += bytes;
    } catch {
      result.unreadable++;
    }
  }
  for (const base of ["output/style-l1", "output/playwright"]) {
    const parent = path.join(root, base);
    for (const name of children(parent)) {
      const dir = path.join(parent, name);
      if (TEMP_BROWSER.test(name) && stat(dir)?.isDirectory())
        review(dir, "scenario-results.json", true);
    }
  }
  const qa = path.join(root, "output/qa");
  for (const name of children(qa)) {
    const parent = path.join(qa, name);
    if (!stat(parent)?.isDirectory()) continue;
    for (const run of children(parent)) {
      if (
        name !== "local-acceptance-lifecycle" &&
        !/^local-lifecycle(?:-[\w-]+)?$/u.test(run)
      )
        continue;
      const dir = path.join(parent, run);
      if (stat(dir)?.isDirectory()) review(dir, "receipt.json", false);
    }
  }
  return result;
}

// 最新检查可能一项也没移动。独立保存实际移动时间，不把零项检查当成清理。
export function saveRotationReceipt(root, result, finishedAt = Date.now()) {
  const dir = path.join(root, DEV, "retention");
  if (!plain(path.join(root, DEV))) throw new Error("无法确认轮转回执目录");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (
    !plain(dir) ||
    !["backend", "web", "manual", "review"].includes(result.kind)
  )
    throw new Error("轮转回执路径异常");
  const target = path.join(dir, result.kind + "-latest.json");
  const prior = stat(target) ? metadata(target) : null;
  if (prior?.issuedAt > result.issuedAt) return;
  const summary = { ...result, finishedAt };
  const lastMove =
    prior?.lastMovedAt ?? (prior?.count > 0 ? prior.finishedAt : null);
  if (result.count > 0) summary.lastMovedAt = finishedAt;
  else if (
    Number.isSafeInteger(lastMove) &&
    lastMove > 0 &&
    lastMove <= finishedAt
  )
    summary.lastMovedAt = lastMove;
  const tmp = path.join(dir, randomUUID() + ".tmp");
  try {
    fs.writeFileSync(tmp, JSON.stringify(summary) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(tmp, target);
  } finally {
    if (stat(tmp)) fs.unlinkSync(tmp);
  }
}

function reviewRotation(root) {
  const issuedAt = Date.now();
  const plan = planRotation(root, { now: issuedAt });
  const failures = failedDiagnostics(root, issuedAt);
  const { summary, policy } = buildOutputRetentionPreview(root, {
    protectedShas: [git(root, "rev-parse", "HEAD").trim()],
  });
  const sample = {
    kind: "review",
    issuedAt,
    status: "complete",
    count: 0,
    pendingCount: plan.length,
    pendingBytes: plan.reduce(
      (sum, item) => sum + rotationBytes(root, item.relative),
      0,
    ),
    failedBatches: failures.batches,
    failedBytes: failures.bytes,
    unreadable: failures.unreadable,
    managedBytes: summary.managedBytes,
    budgetBytes: policy.managedBudgetBytes,
    reviewBytes: summary.reviewDeleteBytes,
  };
  saveRotationReceipt(root, sample);
  console.log(JSON.stringify(sample));
}

function rotationBytes(root, relative) {
  const file = path.join(root, relative);
  const info = fs.lstatSync(file);
  if (!plain(file)) throw new Error("候选路径已变化");
  if (info.isFile()) return info.size;
  if (!info.isDirectory()) throw new Error("候选文件类型异常");
  return children(file).reduce(
    (total, name) => total + rotationBytes(root, path.join(relative, name)),
    0,
  );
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
  if (args.length === 1 && args[0] === "--review") return reviewRotation(root);
  if (args[0] === "--temporary") {
    const result = runTemporary(root, args.slice(1));
    process.exitCode = result.status;
    if (!result.status) rotateWebOutputs(root, { outputDir: result.outputDir });
    return;
  }
  const copies = [];
  let apply, acceptance;
  while (args.length) {
    const option = args.shift();
    if (option === "--copy" && args[0]) copies.push(args.shift());
    else if (option === "--acceptance" && args[0] && !acceptance)
      acceptance = args.shift();
    else if (option === "--apply" && !apply && /^[a-f0-9]{64}$/u.test(args[0]))
      apply = args.shift();
    else
      throw new Error(
        "用法：node scripts/qa/output-rotation.mjs --review 或 node scripts/qa/output-rotation.mjs [--copy <相对目录> ... | --acceptance <验收目录>] [--apply <预览摘要>]",
      );
  }
  const id = randomUUID();
  const storePath = path.join(root, DEV, "database-migration-operations");
  if (!plain(storePath)) throw new Error("无法确认本机运行锁目录");
  if (apply) acquireDatabaseMigrationExecutionLock(storePath, id);
  try {
    const plan = planRotation(root, { copies, acceptance });
    const digest = hash(JSON.stringify(plan));
    if (!apply) {
      console.log(
        JSON.stringify({ plan, count: plan.length, digest }, null, 2),
      );
      return;
    }
    if (digest !== apply) throw new Error("预览已变化，未执行，请重新核对");
    const receipt = {
      kind: "manual",
      issuedAt: Date.now(),
      status: "incomplete",
      count: 0,
    };
    try {
      executeRotation(root, plan, undefined, (name, batch) => {
        receipt.batch = batch;
        receipt.count++;
        console.log(batch, name);
      });
      receipt.status = "complete";
    } finally {
      saveRotationReceipt(root, receipt);
    }
    console.log("轮转完成", receipt.count);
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
