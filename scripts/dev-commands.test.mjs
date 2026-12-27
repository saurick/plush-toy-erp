import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readDevLogs } from "./read-dev-logs.mjs";
import { commands } from "./dev-commands.mjs";
import { manageImages, planImages } from "./local-docker-images.mjs";
import { parseSiteCommand, checkSite, readLogChunk, showLogs } from "./local-web-inspect.mjs";

const root = path.resolve(import.meta.dirname, "..");
const scripts = JSON.parse(fs.readFileSync(path.join(root, "web/package.json"))).scripts;
const makefile = fs.readFileSync(path.join(root, "server/Makefile"), "utf8");
const ports = { web: 15200, auxStart: 15200 };
const repository = "plush-toy-erp-server";
const env = { PLUSH_LOCAL_IMAGE_NAME: repository, PLUSH_KEEP_IMAGES: "2" };

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "plush-command-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("the help catalogue covers each Make and pnpm entry exactly once", () => {
  const targets = new Set([...makefile.matchAll(/^([a-zA-Z0-9_ -]+):(?!=)/gmu)]
    .flatMap((match) => match[1].trim().split(/\s+/u)));
  for (const [group, names] of [["server", [...targets]], ["web", Object.keys(scripts)]]) {
    const registered = commands[group].flatMap(([, entries]) =>
      entries.flatMap(([keys, risk, description]) => {
        assert.ok(risk && description);
        return keys.split(" ");
      }));
    assert.deepEqual(registered.sort(), names.sort());
  }
});

test("ordinary tests and builds cannot regenerate tracked error codes or authorize persistent writes", () => {
  for (const key of ["pretest", "prebuild"]) assert.equal(scripts[key], "node ../scripts/gen-error-codes.mjs --check");
  assert.match(scripts["build:all"], /gen-error-codes\.mjs --check && vite build/u);
  assert.equal(scripts["gen:error-codes"], "node ../scripts/gen-error-codes.mjs");
  assert.equal(scripts["smoke:purchase-receipt-real-write"], "node ./scripts/purchaseReceiptRealWriteBrowserE2E.mjs");
  for (const cmd of Object.values(scripts)) {
    assert.doesNotMatch(cmd, /--accept-persistent-test-data|ACCEPT_PERSISTENT_TEST_DATA=1|--seed-core-demo/u);
  }
});

test("pnpm hooks block stale generated content before test or build without rewriting it", (t) => {
  const dir = fixture(t);
  const web = path.join(dir, "web");
  const generated = path.join(web, "src/common/consts/errorCodes.generated.js");
  fs.mkdirSync(path.dirname(generated), { recursive: true });
  fs.writeFileSync(generated, "stale");
  for (const file of ["scripts/gen-error-codes.mjs", "scripts/gen-error-codes-ast.go", "server/internal/errcode/catalog.go"]) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  }
  fs.writeFileSync(path.join(web, "package.json"), JSON.stringify({
    scripts: { pretest: scripts.pretest, prebuild: scripts.prebuild,
      test: "echo SHOULD_NOT_RUN", build: "echo SHOULD_NOT_RUN" },
  }));
  for (const command of ["test", "build"]) {
    const result = spawnSync("pnpm", ["run", command], {
      cwd: web, encoding: "utf8", timeout: 30000, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    });
    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /错误码生成文件未同步/u);
    assert.doesNotMatch(result.stdout, /SHOULD_NOT_RUN/u);
    assert.equal(fs.readFileSync(generated, "utf8"), "stale");
  }
});

test("Make recipes separate dependency changes, image builds and cleanup", (t) => {
  const dir = fixture(t);
  for (const name of ["server", "config", "fake", "scripts"]) fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, "server/Makefile"), makefile);
  fs.writeFileSync(path.join(dir, "config/dev-ports.env"), "");
  for (const name of ["go", "docker", "node", "pnpm"]) {
    fs.writeFileSync(path.join(dir, "fake", name),
      '#!/bin/sh\nprintf "%s|%s|%s\\n" "$*" "$PLUSH_KEEP_IMAGES" "$PLUSH_IMAGE_CONFIRM" >> "$CAPTURE"\n',
      { mode: 0o700 });
  }
  const capture = path.join(dir, "commands");
  const run = (...args) => {
    fs.writeFileSync(capture, "");
    execFileSync("make", ["-s", ...args], {
      cwd: path.join(dir, "server"),
      env: { PATH: path.join(dir, "fake") + ":" + process.env.PATH, CAPTURE: capture,
        CONFIRM: "inherited", GIT_OPTIONAL_LOCKS: "0" },
      stdio: "pipe", timeout: 10000,
    });
    return fs.readFileSync(capture, "utf8");
  };
  assert.match(run("build_server"), /build --label dev\.plush\.local-server=plush-toy-erp-server /u);
  assert.doesNotMatch(run("build_server"), /prune|image_gc|local-docker-images|rmi/u);
  assert.doesNotMatch(run("generate"), /mod tidy|get .*wire/u);
  assert.match(run("deps_tidy"), /mod tidy/u);
  assert.match(run("workbench_status"), /status:workbench.*\n.*productChangeDbCli\.mjs status/u);
  assert.match(run("workbench_logs", "ARGS=--once"), /logs:workbench --once/u);
  const sentinel = path.join(dir, "keep");
  fs.writeFileSync(sentinel, "untouched");
  assert.throws(() => run("clean_dev", "DEV_BIN=../keep"));
  assert.equal(fs.readFileSync(sentinel, "utf8"), "untouched");
  assert.throws(() => run("wire_upgrade"));
  assert.match(run("wire_upgrade", "WIRE_VERSION=v0.7.0"), /get github.com\/google\/wire\/cmd\/wire@v0.7.0/u);
  assert.match(run("docker_prune"), /local-docker-images.mjs docker_prune\|4\|\n/u);
  assert.match(run("image_gc", "CONFIRM=reviewed"), /local-docker-images.mjs image_gc\|4\|reviewed/u);
});

function image(n, tag = "20261211001100-" + n.toString().padStart(8, "0")) {
  return { id: "sha256:" + String(n).padStart(64, "0"),
    created: new Date(1700000000000 + n * 1000).toISOString(), size: n + 100,
    tags: tag ? [repository + ":" + tag] : [], digests: [] };
}

test("retention protects rollback versions, all containers, fixed tags and published images", () => {
  const images = [image(9), image(8), image(7), image(6), image(5, "dev"), image(4), image(3), image(2), image(1, "")];
  images[5].tags.push(repository + ":rollback");
  images[6].digests.push("published");
  const opts = { images, repository, keep: 2, daemon: "local", containers: ["one", "two"],
    used: [images[2].id + " arbitrary exited", "other " + images[3].tags[0] + " running"] };
  const normal = planImages({ ...opts, action: "image_gc" });
  assert.deepEqual(normal.eligible, [image(2)]);
  assert.deepEqual(planImages({ ...opts, action: "docker_prune" }).eligible, [image(1, "")]);
  assert.throws(() => planImages({ ...opts, keep: 0, action: "image_gc" }));
  assert.throws(() => planImages({ ...opts, repository: "foreign", action: "image_gc" }));
  assert.notEqual(normal.digest, planImages({ ...opts, daemon: "different", action: "image_gc" }).digest);
});

test("preview never deletes, consent binds the inventory and cleanup fails closed", () => {
  let images = [image(4), image(3), image(2), image(1)];
  const removed = [];
  const invoke = (args) => {
    if (args[0] === "context") return "unix:///test";
    const command = args.slice(2).join(" ");
    if (command.startsWith("info")) return "local";
    if (command.startsWith("ps") || command === "system df") return "";
    if (command.startsWith("image ls")) return images.map((item) => item.id).join("\n");
    if (command.startsWith("image inspect")) return images.map((item) =>
      JSON.stringify([item.id, item.created, item.size, item.tags, item.digests, repository])).join("\n");
    if (command.startsWith("image rm")) {
      assert.deepEqual(args.slice(2, 5), ["image", "rm", "--no-prune"]);
      if (removed.length) throw new Error("simulated failure");
      removed.push(args.at(-1));
      images = images.filter((item) => item.id !== args.at(-1));
      return "";
    }
    throw new Error("unexpected Docker call");
  };
  const output = [];
  const run = (overrides) => manageImages("image_gc", { ...env, ...overrides }, invoke, (line) => output.push(line));
  assert.throws(() => run({ DOCKER_HOST: "ssh://other" }), /远程/u);
  run();
  const digest = output.join("\n").match(/CONFIRM=([a-f0-9]{64})/u)[1];
  assert.deepEqual(removed, []);
  assert.throws(() => run({ PLUSH_IMAGE_CONFIRM: digest, PLUSH_KEEP_IMAGES: "3" }), /清单/u);
  assert.deepEqual(removed, []);
  assert.throws(() => run({ PLUSH_IMAGE_CONFIRM: digest }), /simulated failure/u);
  assert.deepEqual(removed, [image(2).id]);
  assert.ok(output.some((line) => line.includes("1/2")));
});

test("status requires a unique owned listener, matching site, validated entry and no recovery", async () => {
  const options = parseSiteCommand(["erp", "status"], ports);
  assert.equal(options.port, 15200);
  const mock = {
    inspect: async () => [{ pid: 32, owned: true }],
    read: async () => ({ kind: "plush-web-dev", pid: 32, signature: "sig" }),
    verify: async () => ({ url: "http://127.0.0.1:15200/erp", recovery: false }),
  };
  assert.equal((await checkSite(options, mock)).pid, 32);
  for (const overrides of [{ inspect: async () => [] }, { inspect: async () => [{ pid: 32, owned: false }] },
    { read: async () => ({ kind: "plush-workbench-dev", pid: 32, signature: "sig" }) },
    { verify: async () => ({ recovery: true }) }]) {
    await assert.rejects(checkSite(options, { ...mock, ...overrides }));
  }
});

test("logs honor port boundaries, complete lines, rotation and cancellation without touching a service", async (t) => {
  const project = fixture(t);
  const options = parseSiteCommand(["workbench", "logs", "--lines", "1", "--once"], ports);
  assert.equal(options.port, 15202);
  assert.equal(parseSiteCommand(["erp", "logs", "--log-full"], ports).full, true);
  assert.equal(options.full, false);
  assert.throws(() => parseSiteCommand(["erp", "status", "--log-full"], ports));
  for (const args of [["erp", "logs", "--port=15202"], ["workbench", "status", "--port=15200"],
    ["erp", "logs", "--lines=-1"], ["erp", "status", "--once"]]) assert.throws(() => parseSiteCommand(args, ports));
  const dir = path.join(project, "output/dev-workbench/web-logs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "vite-15202.log");
  fs.writeFileSync(file, "first\nsecond\npart");
  const first = readLogChunk(file, options);
  assert.deepEqual(first.records, ["second"]);
  fs.appendFileSync(file, "ial\n");
  const next = readLogChunk(file, { cursor: first.cursor });
  assert.deepEqual(next.records, ["partial"]);
  fs.renameSync(file, file + ".1");
  fs.writeFileSync(file, "rotated\n");
  assert.deepEqual(readLogChunk(file, { cursor: next.cursor }).records, ["rotated"]);
  const output = [];
  const controller = new AbortController();
  const watch = showLogs({ ...options, once: false }, { project, signal: controller.signal, write: (text) => output.push(text) });
  controller.abort();
  await watch;
  assert.ok(output.includes("rotated"));
  fs.rmSync(file);
  fs.symlinkSync(file + ".1", file);
  assert.throws(() => readLogChunk(file), /链接/u);
});

test("只读日志入口按端口兼读旧文本和 JSON，保留隐藏记录和非空来源，不修改文件", async (t) => {
  const project = fixture(t);
  const dir = path.join(project, "output/dev-workbench/web-logs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "vite-15202.log");
  const current = JSON.stringify({
    event: "vite.refresh_failed", ts: "2026-12-26T12:10:00Z", source: "workbench",
    level: "WARN", stream: "stdout", msg: "refresh failed", port: 15202, pid: 804,
  });
  fs.writeFileSync(file + ".1", "[stderr] Error: old Bearer private-token\n");
  fs.writeFileSync(file, current + "\n" + current + "\n");
  const input = { project, ports };
  const rows = await readDevLogs(["workbench"], input);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].ts, null);
  assert.equal(rows[0].level, "ERROR");
  assert.equal(rows[1].pid, 804);
  assert.equal(rows[2].source, "workbench");
  assert.doesNotMatch(JSON.stringify(rows), /private-token/u);
  assert.equal((await readDevLogs(["workbench", "--lines=1"], input)).length, 1);
  assert.equal((await readDevLogs(["workbench", "--log-level=ERROR"], input)).length, 1);
  assert.equal((await readDevLogs(["workbench", "--log-match=refresh failed"], input)).length, 2);
  assert.equal(fs.readFileSync(file, "utf8"), current + "\n" + current + "\n");
  for (const args of [["erp", "--port=15202"], ["server", "--port=15200"], ["workbench", "--lines=0"], ["workbench-db", "--lines=1001"], ["unknown"]])
    await assert.rejects(readDevLogs(args, input));
});

test("后端只读取当前进程日志区间，保留请求与追踪，不混入旧启动或未写完的行", async (t) => {
  const project = fixture(t);
  const id = "0b86217d-6713-47d7-a00d-e38af68fdf77";
  const logFile = `output/dev-workbench/database-migration-runtime/${id}.log`;
  const header = "previous process\n";
  const active = { id, health: true, ready: true, business: true,
    runtime: { logFile, logStartOffset: Buffer.byteLength(header), pid: 450, startedAt: new Date().toISOString() } };
  const file = path.join(project, logFile);
  const manifest = path.join(project, "output/dev-workbench/runtime-bundles/active.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  fs.writeFileSync(manifest, JSON.stringify(active));
  fs.writeFileSync(file, header + 'DEBUG msg=init\n{"level":"INFO","request_id":"req-450","trace.id":"tr-450","msg":"ready"}\n{"partial"');
  const rows = await readDevLogs(["server"], { project, ports: { ...ports, http: 8300 } });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].level, "DEBUG");
  assert.equal(rows[1].request_id, "req-450");
  assert.equal(rows[1]["trace.id"], "tr-450");
  assert.equal(rows[1].port, 8300);
  assert.equal(rows[1].pid, 450);
});
