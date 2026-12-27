import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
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

test("activation rollback history, references, two newest candidates and active log survive rotation", (t) => {
  const { root, backend, activate, put } = fixture(t);
  const [old, previous, previous2, active, op, proof] = [
    15, 14, 13, 12, 11, 10,
  ].map(backend);
  const activeLog = randomUUID();
  activate(previous);
  activate(previous2);
  activate(active, activeLog);
  assert.deepEqual(activate(active, activeLog).previousIds, [
    previous2.id,
    previous.id,
  ]);
  backend(2);
  backend(1);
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
    [path.relative(root, old.directory)],
  );
  assert.ok(fs.existsSync(old.directory));
  assert.equal(executeRotation(root, plan, trash), 1);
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
    ["tmp-short", 8, 1],
    ["debug-old", 31, 1],
    ["tmp-interrupted", 45, 2],
    ["official", 45, 1],
    ["tmp-new", 1, 1],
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
    cache(15204, 2),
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
