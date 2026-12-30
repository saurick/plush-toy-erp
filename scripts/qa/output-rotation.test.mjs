import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import {
  marker,
  registerTemporary,
  runTemporary,
} from "./lib/temporary-output.mjs";
import { EventEmitter } from "node:events";
import {
  activateRuntimeBundle,
  readActiveRuntimeBundle,
} from "../local-runtime-bundle.mjs";
import {
  acquireDatabaseMigrationExecutionLock,
  releaseDatabaseMigrationExecutionLock,
  readDatabaseMigrationExecutionLock,
  resolveDatabaseMigrationOperationStore,
} from "./dev-database-migration-operation-store.mjs";
import { startWorkspaceRuntime } from "../local-runtime-start.mjs";
import { fixtureBundle } from "./test-fixtures/local-runtime-bundle.mjs";
import {
  executeRotation,
  failedDiagnostics,
  saveRotationReceipt,
  planRotation,
  rotationCandidates,
  rotateWebBatch,
  rotateBackendBatch,
  submitRotation,
  readRotationStatus,
} from "./output-rotation.mjs";

const day = 86400000;
const dev = "output/dev-workbench";
const inspect = () => ({ files: [], listeners: new Set() });
function fixture(t) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "plush-output-")),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !key.startsWith("GIT_"),
          ),
        ),
        GIT_OPTIONAL_LOCKS: "0",
      },
    });
  git("init", "-q");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--allow-empty",
    "-qm",
    "fixture",
  );
  function put(name, value = "log", age = 10) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value);
    const time = new Date(Date.now() - age * day);
    fs.utimesSync(file, time, time);
    return file;
  }
  function backend(age) {
    const bundle = fixtureBundle(root);
    const file = path.join(bundle.directory, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(
      file,
      JSON.stringify({
        ...manifest,
        scope: "backend",
        builtAt: new Date(Date.now() - age * day),
      }),
    );
    return bundle;
  }
  function activate(bundle, log = randomUUID()) {
    return activateRuntimeBundle(root, bundle.id, {
      migrationVersion: bundle.migrationVersion,
      artifactHash: bundle.artifactHash,
      health: true,
      ready: true,
      business: true,
      runtime: { logFile: log + ".log" },
    });
  }
  return { root, put, activate, backend, git };
}

test("activation rollback, fresh builds, operation references and active log survive rotation", (t) => {
  const { root, backend, activate, put } = fixture(t);
  const [old, previous, previous2, active, op, proof] = [
    15, 14, 13, 12, 11, 10,
  ].map(backend);
  const activeLog = randomUUID();
  activate(previous);
  activate(previous2);
  activate(active, activeLog);
  assert.deepEqual(activate(active, activeLog).previousIds, [previous2.id]);
  const stale = backend(2);
  backend(0.5);
  put(dev + "/database-migration-runtime/" + activeLog + ".log");
  put(
    dev + "/database-migration-operations/operations/op.json",
    JSON.stringify({ version: "local-" + op.id }),
  );
  put(
    dev + "/database-migration-backups/b/candidate-runtime-proof.json",
    JSON.stringify({ bundleId: proof.id }),
  );
  const trash = path.join(root, "trash");
  fs.mkdirSync(trash);
  const plan = planRotation(root, { inspect });
  assert.deepEqual(
    plan.map((x) => x.relative),
    [old, previous, stale].map((x) => path.relative(root, x.directory)),
  );
  assert.ok(fs.existsSync(old.directory));
  assert.equal(executeRotation(root, plan, trash), 3);
  const stored = path.join(trash, fs.readdirSync(trash)[0], plan[0].relative);
  assert.equal(fs.statSync(stored).ino, plan[0].ino);
  assert.equal(readActiveRuntimeBundle(root).id, active.id);
  fs.renameSync(stored, old.directory);
  assert.equal(rotationCandidates(root).length, 1);
  put(dev + "/database-migration-backups/b/backup-restore-report.json", "", 5);
  assert.deepEqual(rotationCandidates(root), []);
});

test("temporary browser diagnostics age separately and incomplete or formal reports stay", (t) => {
  const { root, put } = fixture(t);
  const file = "scenario-results.json";
  for (const [name, age, count] of [
    ["tmp-short", 2, 1],
    ["debug-old", 4, 1],
    ["tmp-interrupted", 45, 2],
    ["official", 45, 1],
    ["tmp-new", 0.5, 1],
  ]) {
    const base = "output/playwright/" + name + "/";
    put(
      base + file,
      JSON.stringify([
        { name: "image", status: "passed", selectedCount: count },
      ]),
      age,
    );
    put(base + "image.png", "screenshot", age);
  }
  const plan = planRotation(root, { inspect });
  assert.deepEqual(
    plan.map((x) => x.relative),
    [
      "output/playwright/debug-old/image.png",
      "output/playwright/debug-old/" + file,
      "output/playwright/tmp-short/image.png",
    ],
  );
  const trash = path.join(root, "trash");
  fs.mkdirSync(trash);
  fs.appendFileSync(path.join(root, plan[0].relative), "changed");
  assert.throws(() => executeRotation(root, plan, trash), /变化/u);
  assert.deepEqual(fs.readdirSync(trash), []);
});

test("open files, listener ports, symbolic links and unknown copies fail closed", (t) => {
  const { root, put, activate, backend } = fixture(t);
  activate(backend(1));
  const log = put(dev + "/database-migration-runtime/" + randomUUID() + ".log");
  for (const port of ["15200", "15290"]) {
    const meta = put(
      "web/.vite-cache/desktop/" + port + "/deps/_metadata.json",
      JSON.stringify({ optimized: {}, chunks: {} }),
    );
    fs.utimesSync(path.dirname(meta), new Date(1), new Date(1));
  }
  fs.symlinkSync(
    path.join(root, "web/.vite-cache/desktop/15290"),
    path.join(root, "web/.vite-cache/desktop/15300"),
  );
  const plan = planRotation(root, {
    inspect: () => ({ files: ["n" + log], listeners: new Set(["15200"]) }),
  });
  assert.deepEqual(
    plan.map((item) => item.relative),
    ["web/.vite-cache/desktop/15290"],
  );
  assert.throws(
    () => planRotation(root, { inspect, copies: ["output/../.git"] }),
    /路径/u,
  );
  put(dev + "/database-migration-operations/operations/invalid.json", "{");
  assert.throws(() => rotationCandidates(root), SyntaxError);
});

test("only a verified new backend submits rotation after releasing the restart lock", async (t) => {
  const { root } = fixture(t);
  let rotations = 0;
  for (const reusedBundle of [true, false]) {
    await startWorkspaceRuntime(root, {
      preflight: async () => {},
      ports: () => ({ http: 8300 }),
      build: async () => ({
        id: randomUUID(),
        sourceFingerprint: "stable",
        reusedBundle,
      }),
      createRuntime: () => ({ restart: async () => ({}) }),
      source: async () => ({ fingerprint: "stable" }),
      progress: () => {},
      rotate: (directory, _, bundleId) => {
        assert.equal(directory, root);
        assert.ok(bundleId);
        assert.equal(
          readDatabaseMigrationExecutionLock(
            resolveDatabaseMigrationOperationStore(root),
          ),
          null,
        );
        rotations++;
      },
    });
  }
  assert.equal(rotations, 1);
});

test("manual checkout review rejects local changes, builds with release evidence and unmatched dependency locks", (t) => {
  const { root, put, git } = fixture(t);
  const relative = "output/qa/example/workbench-source";
  const dir = path.join(root, relative);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  git("clone", "--quiet", "--no-local", root, dir);
  const review = () => planRotation(root, { inspect, copies: [relative] });
  assert.equal(review().length, 1);
  const receipt = put(
    "output/qa/example/artifact.json",
    JSON.stringify({ source: dir }),
  );
  assert.throws(review, /仍引用/u);
  fs.unlinkSync(receipt);
  const added = put(relative + "/pending.txt", "uncommitted");
  assert.throws(review, /额外文件/u);
  fs.unlinkSync(added);
  put(relative + "/web/build-workbench/workbench-build.json", "{}");
  assert.throws(review, /构建证据/u);
  const modules = relative + "/web/node_modules";
  put(modules + "/.pnpm/lock.yaml", "unmatched");
  assert.throws(
    () => planRotation(root, { inspect, copies: [modules] }),
    /不可追溯/u,
  );
});

test("only the worker move holds a fresh lock and a busy or stale worker never rotates", (t) => {
  const { root, backend, activate } = fixture(t);
  const active = backend(0);
  activate(active);
  backend(1);
  backend(2);
  const old = backend(3);
  const store = resolveDatabaseMigrationOperationStore(root);
  const trash = path.join(root, "trash");
  fs.mkdirSync(trash);
  const op = randomUUID();
  const run = (probe = inspect, report) =>
    rotateBackendBatch(root, active.id, { inspect: probe, trash, report });
  acquireDatabaseMigrationExecutionLock(store, op, {
    purpose: "workspace-runtime-restart",
  });
  assert.equal(run(), null);
  assert.equal(readDatabaseMigrationExecutionLock(store).operationId, op);
  releaseDatabaseMigrationExecutionLock(store, op);
  assert.equal(
    rotateBackendBatch(root, randomUUID(), { inspect, trash }),
    null,
  );
  assert.equal(
    run(() => {
      assert.equal(readDatabaseMigrationExecutionLock(store), null);
      acquireDatabaseMigrationExecutionLock(store, op);
      return inspect();
    }),
    null,
  );
  assert.ok(fs.existsSync(old.directory));
  releaseDatabaseMigrationExecutionLock(store, op);
  let observed;
  assert.equal(
    run(inspect, () => {
      observed = readDatabaseMigrationExecutionLock(store);
    }),
    1,
  );
  assert.equal(observed.purpose, "workspace-runtime-rotation");
  assert.equal(observed.pid, process.pid);
  assert.notEqual(observed.operationId, op);
  assert.equal(readDatabaseMigrationExecutionLock(store), null);
});

test("worker drops planned moves when a nested artifact or activation changes during inspection", (t) => {
  for (const change of ["file", "activation", "reference"]) {
    const { root, backend, activate, put } = fixture(t);
    const active = backend(0);
    activate(active);
    backend(1);
    backend(2);
    const expired = backend(3);
    const trash = path.join(root, "trash");
    fs.mkdirSync(trash);
    resolveDatabaseMigrationOperationStore(root);
    const result = rotateBackendBatch(root, active.id, {
      trash,
      inspect: () => {
        if (change === "file")
          fs.appendFileSync(
            path.join(expired.directory, "runtime/server"),
            "unexpected",
          );
        if (change === "activation") activate(expired);
        if (change === "reference")
          put(
            dev + "/database-migration-operations/operations/added.json",
            JSON.stringify({ bundleId: expired.id }),
          );
        return inspect();
      },
    });
    assert.equal(result, null);
    if (change === "file")
      assert.throws(() => rotationCandidates(root), /校验/u);
    assert.ok(fs.existsSync(expired.directory));
    assert.deepEqual(fs.readdirSync(trash), []);
  }
});

test("one-shot dispatch never waits for completion, passes no credentials and skips a busy guard", () => {
  let probeDone,
    launches = 0;
  const messages = [];
  const notify = (message, tone) => messages.push({ message, tone });
  const probe = (_cmd, _args, _options, done) => {
    probeDone = done;
  };
  let options,
    payload,
    unref = false;
  const child = Object.assign(new EventEmitter(), {
    pid: 10,
    unref() {
      unref = true;
    },
    stdio: [
      null,
      null,
      null,
      Object.assign(new EventEmitter(), {
        end(data, cb) {
          payload = JSON.parse(data);
          cb();
        },
        destroy() {},
      }),
    ],
  });
  const launch = (_cmd, _args, opts) => {
    options = opts;
    launches++;
    return child;
  };
  const send = () =>
    submitRotation("/fixture", { kind: "web", port: 15270 }, notify, {
      probe,
      launch,
    });
  const status = (jobOwner) =>
    JSON.stringify({ schema: "plush.node-kernel-guard/v1", jobOwner });
  send();
  assert.equal(launches, 0);
  probeDone(null, status(17));
  assert.equal(launches, 0);
  send();
  probeDone(null, status(0));
  assert.equal(launches, 1);
  assert.deepEqual(options.stdio, ["ignore", "ignore", "ignore", "pipe"]);
  assert.ok(unref && options.detached);
  assert.ok(
    !Object.keys(options.env).some((key) =>
      /TOKEN|DSN|PASSWORD|SECRET/u.test(key),
    ),
  );
  assert.equal(payload.kind, "web");
  assert.match(messages.at(-1).message, /已提交/u);
  assert.ok(messages.every(({ tone }) => tone !== "success"));
  child.emit("error", new Error("fixture"));
  assert.equal(messages.at(-1).tone, "warning");
});

test("status distinguishes missing, incomplete, expired and complete rotation evidence", (t) => {
  const { root, put } = fixture(t);
  assert.deepEqual(readRotationStatus(root), []);
  put(
    dev + "/retention/backend-latest.json",
    JSON.stringify({ status: "incomplete", finishedAt: Date.now(), count: 1 }),
  );
  put(
    dev + "/retention/web-latest.json",
    JSON.stringify({ status: "expired", finishedAt: Date.now(), count: 0 }),
  );
  assert.deepEqual(
    readRotationStatus(root).map((item) => item.tone),
    ["warning", "warning"],
  );
  put(
    dev + "/retention/backend-latest.json",
    JSON.stringify({ status: "complete", finishedAt: Date.now(), count: 2 }),
  );
  assert.match(readRotationStatus(root)[0].text, /完成，移入废纸篓 2 项/u);
});

function webFixture(t) {
  const { root, put, git } = fixture(t);
  const trash = path.join(root, "trash");
  fs.mkdirSync(trash);
  function cache(port, age = 9) {
    const relative = "web/.vite-cache/desktop/" + port;
    const target = put(relative + "/deps/bundle.js", "generated", age);
    put(
      relative + "/deps/_metadata.json",
      JSON.stringify({
        optimized: { business: { file: "bundle.js" } },
        chunks: {},
      }),
      age,
    );
    const date = new Date(Date.now() - age * day);
    fs.utimesSync(path.dirname(target), date, date);
    return target;
  }
  function batch(name, age = 10) {
    const dir = "output/style-l1/" + name;
    put(
      dir + "/scenario-results.json",
      JSON.stringify([{ name: "case", selectedCount: 1, status: "passed" }]),
      age,
    );
    return put(dir + "/case.png", "png", age);
  }
  const run = (event, probe = inspect) =>
    rotateWebBatch(root, event, { trash, inspect: probe });
  return { root, put, cache, batch, run, trash, git };
}

test("Vite event only rotates idle caches outside active ports, mounts and unknown files", (t) => {
  const { root, cache, batch, put, run } = webFixture(t);
  const keep = [
    cache(15200),
    cache(15201),
    cache(15202),
    cache(15203),
    cache(15204, 1),
    batch("tmp-old", 40),
  ];
  const unknown = cache(15206);
  put("web/.vite-cache/desktop/15206/deps/custom.json", "{}");
  fs.utimesSync(path.dirname(unknown), new Date(1), new Date(1));
  keep.push(unknown);
  const expired = cache(15205);
  assert.equal(
    run({ port: 15200 }, () => ({
      files: ["n" + keep[2]],
      listeners: new Set(["15201"]),
      mounts: [path.join(root, "web/.vite-cache/desktop/15203")],
    })),
    1,
  );
  assert.ok(!fs.existsSync(expired));
  for (const name of keep) assert.ok(fs.existsSync(name));
});

test("concurrent port acquisition, child-file drift or lost inspection leaves the batch untouched", (t) => {
  const { cache, run, trash } = webFixture(t);
  const file = cache(15210);
  for (const mode of ["port", "file", "failed"]) {
    let probes = 0;
    assert.throws(
      () =>
        run({ port: 15211 }, () => {
          if (++probes === 2) {
            if (mode === "port")
              return { files: [], listeners: new Set(["15210"]) };
            if (mode === "failed") throw new Error("fixture inspection failed");
            fs.appendFileSync(file, "new");
          }
          return inspect();
        }),
      /变化|failed/u,
    );
    assert.ok(fs.existsSync(file));
    fs.utimesSync(file, new Date(1), new Date(1));
  }
  assert.deepEqual(fs.readdirSync(trash), []);
});

test("external Style L1 leaves Vite, active runs, failures and unrelated PNGs alone", (t) => {
  const { batch, put, cache, run } = webFixture(t);
  const current = batch("tmp-active", 36);
  const keep = [
    current,
    cache(15206),
    batch("debug-mixed", 38),
    batch("tmp-retry", 35),
    batch("scratch-open", 35),
  ];
  put("output/style-l1/debug-mixed/other.png");
  put("output/style-l1/tmp-retry/case-failure.png");
  const old = batch("tmp-old", 31);
  assert.equal(
    run({ outputDir: path.dirname(current) }, () => ({
      files: ["n" + keep[4]],
      listeners: new Set(),
    })),
    2,
  );
  assert.ok(!fs.existsSync(old));
  for (const file of keep) assert.ok(fs.existsSync(file));
});

test("automatic event limits each pass and refuses tracked artifacts", (t) => {
  const { cache, run, git } = webFixture(t);
  for (let port = 15220; port < 15230; port++) cache(port);
  const event = { port: 15200 };
  assert.equal(run(event), 8);
  assert.equal(run(event), 2);
  assert.equal(run(event), 0);
  const file = cache(15233);
  git("add", "--force", "--", file);
  assert.throws(() => run(event), /版本控制/u);
  assert.ok(fs.existsSync(file));
});

test("invalid activation history is preserved and blocks rotation without undoing a verified cutover", (t) => {
  const { root, backend, activate } = fixture(t);
  const first = backend(3),
    second = backend(1);
  activate(first);
  const dir = path.dirname(first.directory);
  const pointer = path.join(dir, "active.json");
  for (const broken of [
    "{",
    JSON.stringify({ id: first.id, previousIds: "invalid" }),
  ]) {
    fs.writeFileSync(pointer, broken);
    activate(second);
    assert.equal(readActiveRuntimeBundle(root).id, second.id);
    assert.ok(
      fs
        .readdirSync(dir)
        .some(
          (name) =>
            name.startsWith("unreadable-active-") &&
            fs.readFileSync(path.join(dir, name), "utf8") === broken,
        ),
    );
    assert.throws(() => rotationCandidates(root), /暂停运行包轮转/u);
    assert.ok(fs.existsSync(first.directory));
  }
});

test("CI rejects even a correctly shaped manual apply argument before opening the live lock", () => {
  const result = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, "output-rotation.mjs"),
      "--apply",
      "a".repeat(64),
    ],
    {
      env: { ...process.env, GITLAB_CI: "true" },
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /仅用于本机/u);
});

test("浏览器预览后回执变为失败，截图与报告全部保留", (t) => {
  const { root, put } = fixture(t);
  const folder = "output/style-l1/tmp-accepted/";
  const report = put(
    folder + "scenario-results.json",
    JSON.stringify([{ name: "page", status: "passed", selectedCount: 1 }]),
    32,
  );
  const image = put(folder + "page.png", "same", 32);
  const plan = planRotation(root, { inspect });
  assert.equal(plan.length, 2);
  fs.writeFileSync(
    report,
    JSON.stringify([{ name: "page", status: "failed", selectedCount: 1 }]),
  );
  const trash = path.join(root, "trash");
  fs.mkdirSync(trash);
  assert.throws(() => executeRotation(root, plan, trash), /回执已变化/u);
  assert.equal(fs.readFileSync(image, "utf8"), "same");
  assert.deepEqual(fs.readdirSync(trash), []);
});

test("手工副本预览后出现嵌套变更时不移动", (t) => {
  const { root, git } = fixture(t);
  const relative = "output/qa/case/workbench-source";
  const dir = path.join(root, relative);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  git("clone", "--quiet", "--no-local", root, dir);
  const plan = planRotation(root, { inspect, copies: [relative] });
  assert.equal(plan.length, 1);
  fs.writeFileSync(path.join(dir, ".git", "info", "extra"), "changed");
  const trash = path.join(root, "trash");
  fs.mkdirSync(trash);
  assert.throws(() => executeRotation(root, plan, trash), /副本已变化/u);
  assert.equal(fs.existsSync(dir), true);
});

test("历史验收程序只允许单独指定，并拒绝失败、硬链接和默认保留组", (t) => {
  const { root, put } = fixture(t);
  const run = "output/qa/batch/local-lifecycle-case";
  const plan = (acceptance, opts = {}) =>
    planRotation(root, { inspect, acceptance, ...opts });
  assert.throws(() => plan("output/qa/../local-lifecycle"), /独立/u);
  assert.throws(
    () => plan("output/qa/local-acceptance-lifecycle/local-lifecycle"),
    /独立/u,
  );
  assert.throws(() => plan(run, { automatic: true }), /单独/u);
  assert.throws(() => plan(run, { copies: ["output/qa/foo"] }), /单独/u);
  const binary = put(run + "/plush-acceptance-server", "archive", 40);
  for (const name of [
    "receipt.json",
    "execution-result.json",
    "cleanup-independent-readback.json",
  ])
    put(run + "/" + name, '{"status":"failed"}', 40);
  assert.throws(() => plan(run), /未通过/u);
  fs.linkSync(binary, binary + ".keep");
  assert.throws(() => plan(run), /身份/u);
  assert.deepEqual(planRotation(root, { inspect }), []);
});

test("短周期按整天边界执行，未通过的诊断满七天只复核", (t) => {
  const { root, put, activate, backend } = fixture(t);
  activate(backend(0));
  const now = Date.now();
  const create = (rel, days, data = "f") => {
    const file = put(rel, data);
    const date = new Date(now - days * day);
    fs.utimesSync(file, date, date);
    return file;
  };
  const log = dev + "/database-migration-runtime/" + randomUUID() + ".log";
  create(log, 3);
  const report = "output/style-l1/tmp-cycle/scenario-results.json";
  const image = "output/style-l1/tmp-cycle/scene.png";
  create(
    report,
    1,
    JSON.stringify([{ name: "scene", status: "passed", selectedCount: 1 }]),
  );
  create(image, 1);
  const deps = "web/.vite-cache/desktop/15800/deps";
  const file = create(
    deps + "/_metadata.json",
    2,
    JSON.stringify({ optimized: {}, chunks: {} }),
  );
  const two = new Date(now - 2 * day);
  fs.utimesSync(path.dirname(file), two, two);
  const failed = "output/playwright/tmp-unresolved/scenario-results.json";
  create(
    failed,
    7,
    JSON.stringify([{ name: "a", status: "failed", selectedCount: 1 }]),
  );
  const at = (offset) =>
    planRotation(root, { inspect, now: now + offset }).map((x) => x.relative);
  assert.deepEqual(at(0), []);
  assert.deepEqual(at(5), [log, path.dirname(deps), image]);
  assert.deepEqual(at(2 * day + 5), [log, path.dirname(deps), image, report]);
  assert.equal(failedDiagnostics(root, now).batches, 0);
  const reviews = failedDiagnostics(root, now + 5);
  assert.equal(reviews.batches, 1);
  assert.equal(reviews.bytes, fs.statSync(path.join(root, failed)).size);
  assert.ok(fs.existsSync(path.join(root, failed)));
});

test("新激活仅保留一个不同的回滚版本，旧指针登记继续保护", (t) => {
  const { root, backend, activate } = fixture(t);
  const first = backend(5),
    second = backend(4),
    third = backend(3);
  const log = randomUUID();
  activate(first);
  activate(second, log);
  const live = activate(third);
  const file = path.join(root, dev, "runtime-bundles/active.json");
  fs.writeFileSync(
    file,
    JSON.stringify({ ...live, previousIds: [second.id, first.id] }),
  );
  assert.deepEqual(rotationCandidates(root), []);
  const next = activate(third);
  assert.deepEqual(next.previousIds, [second.id]);
  assert.deepEqual(next.previousLogs, [log + ".log"]);
  assert.deepEqual(
    rotationCandidates(root).map((x) => x.relative),
    [path.relative(root, first.directory)],
  );
  assert.deepEqual(activate(second).previousIds, [third.id]);
});

test("空检查沿用最后一次实际移动时间，旧事件不能覆盖新回执", (t) => {
  const { root, put } = fixture(t);
  const target = put(
    dev + "/retention/web-latest.json",
    JSON.stringify({
      kind: "web",
      issuedAt: 10,
      finishedAt: 12,
      status: "complete",
      count: 1,
    }),
  );
  const read = () => JSON.parse(fs.readFileSync(target));
  saveRotationReceipt(
    root,
    { kind: "web", issuedAt: 20, status: "complete", count: 0 },
    24,
  );
  assert.equal(read().lastMovedAt, 12);
  saveRotationReceipt(
    root,
    { kind: "web", issuedAt: 13, status: "complete", count: 1 },
    26,
  );
  assert.equal(read().finishedAt, 24);
  saveRotationReceipt(
    root,
    { kind: "web", issuedAt: 30, status: "incomplete", count: 1 },
    32,
  );
  assert.equal(read().lastMovedAt, 32);
  assert.throws(() => saveRotationReceipt(root, { kind: "../other" }), /路径/u);
});

test("登记批次按完成时间分两阶段轮转，保留活动目录", (t) => {
  const { root } = fixture(t);
  const dir = path.join(root, "output/qa/tmp-ai-short");
  const trash = path.join(root, "trash");
  fs.mkdirSync(trash);
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  t.mock.method(Date, "now", () => now - 2 * day);
  const finish = registerTemporary(root, dir);
  fs.writeFileSync(path.join(dir, "a.png"), "screenshot");
  fs.writeFileSync(path.join(dir, "run.log"), "ok");
  const plan = (probe = inspect) =>
    planRotation(root, {
      webEvent: { outputDir: root + "/other" },
      inspect: probe,
    });
  assert.deepEqual(plan(), []);
  finish(true);
  Date.now.mock.mockImplementation(() => now);
  assert.deepEqual(
    plan(() => ({ files: ["n" + dir + "/run.log"], listeners: new Set() })),
    [],
  );
  assert.deepEqual(
    plan().map((x) => path.basename(x.relative)),
    ["a.png"],
  );
  assert.equal(executeRotation(root, plan(), trash), 1);
  Date.now.mock.mockImplementation(() => now + 2 * day);
  assert.deepEqual(
    plan().map((x) => path.basename(x.relative)),
    ["run.log", marker],
  );
  assert.equal(executeRotation(root, plan(), trash), 2);
  assert.equal(fs.existsSync(dir), false);
});

test("未知、失败、中断、混杂及完成后被替换的临时批次保留", (t) => {
  const { root } = fixture(t);
  for (const mode of [
    "failed",
    "mixed",
    "changed",
    "running",
    "unknown",
    "linked",
    "partial",
    "extra",
  ]) {
    const dir = path.join(root, "output/playwright/tmp-ai-" + mode);
    fs.mkdirSync(dir, { recursive: true });
    const finish = mode !== "unknown" && registerTemporary(root, dir);
    const file = path.join(dir, "a.png");
    fs.writeFileSync(file, "one");
    if (mode === "mixed")
      fs.writeFileSync(path.join(dir, "unique.zip"), "keep");
    if (mode === "linked") fs.symlinkSync(file, path.join(dir, "b.png"));
    if (mode === "partial")
      fs.writeFileSync(
        path.join(dir, "scenario-results.json"),
        '[{"status":"passed","selectedCount":2,"name":"a"}]',
      );
    if (mode === "extra") {
      fs.writeFileSync(
        path.join(dir, "scenario-results.json"),
        '[{"status":"passed","selectedCount":1,"name":"a"}]',
      );
      fs.writeFileSync(path.join(dir, "other.png"), "extra");
    }
    if (finish && mode !== "running") finish(mode !== "failed");
    if (["partial", "extra"].includes(mode))
      assert.equal(
        JSON.parse(fs.readFileSync(path.join(dir, marker))).status,
        "review",
      );
    if (mode === "changed") fs.writeFileSync(file, "changed");
  }
  assert.deepEqual(
    planRotation(root, {
      webEvent: { outputDir: root + "/other" },
      now: Date.now() + 10 * day,
      inspect,
    }),
    [],
  );
});

test("临时命令透传状态，仅清理本次成功的空目录，拒绝越界短名", (t) => {
  const { root } = fixture(t);
  assert.throws(() =>
    runTemporary(root, ["qa", "../escape", "--", "/usr/bin/true"]),
  );
  const pass = runTemporary(root, ["qa", "sample", "--", "/usr/bin/true"]);
  assert.equal(pass.status, 0);
  assert.equal(fs.existsSync(pass.outputDir), false);
  const fail = runTemporary(root, [
    "playwright",
    "sample",
    "--",
    "/usr/bin/false",
  ]);
  assert.equal(fail.status, 1);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(fail.outputDir, marker))).status,
    "failed",
  );
});

test("登记的 Style L1 完整通过才轮转，预览后换回执则整批保留", (t) => {
  const { root } = fixture(t);
  const dir = path.join(root, "output/style-l1/tmp-fresh");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  t.mock.method(Date, "now", () => now - 4 * day);
  const finish = registerTemporary(root, dir);
  const report = path.join(dir, "scenario-results.json");
  fs.writeFileSync(
    report,
    '[{"status":"passed","selectedCount":1,"name":"sample"}]',
  );
  fs.writeFileSync(path.join(dir, "sample.png"), "image");
  finish(true);
  assert.equal(registerTemporary(root, dir), undefined);
  Date.now.mock.mockImplementation(() => now);
  const plan = planRotation(root, {
    webEvent: { outputDir: root + "/other" },
    inspect,
  });
  assert.equal(plan.length, 3);
  fs.writeFileSync(
    report,
    '[{"status":"failed","selectedCount":1,"name":"sample"}]',
  );
  assert.throws(
    () => executeRotation(root, plan, path.join(root, "trash")),
    /临时批次已变化/,
  );
  assert.equal(fs.existsSync(path.join(dir, "sample.png")), true);
});
