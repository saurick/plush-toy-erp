import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  coldPlan,
  packCold,
  extractCold,
  verifyCold,
} from "./output-cold-archive.mjs";
import { executeRotation } from "./output-rotation.mjs";

const name = "output/qa/旧验证 1";
const idle = { files: [], mounts: [] };
function fixture(t) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "plush-cold-")),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, name);
  const [batch, stage, trash] = ["batch", "stage", "trash"].map((n) =>
    path.join(root, n),
  );
  for (const d of [dir, batch, stage, trash])
    fs.mkdirSync(d, { recursive: true });
  const file = path.join(dir, "a.png");
  fs.writeFileSync(file, "sample");
  fs.utimesSync(file, 1, 1);
  return { root, file, dir, batch, stage, trash };
}

test("冷归档逐项拒绝保留组、路径逃逸、在用目录及新文件", (t) => {
  const { root, file } = fixture(t);
  for (const value of [
    "output/qa",
    "output/dev-workbench",
    "output/releases",
    "output/qa/local-acceptance-lifecycle",
    "output/qa/../dev-workbench",
    "output/qa/backup-x",
    "output/qa/.",
    "output/ops/run",
  ]) {
    assert.throws(() => coldPlan(root, [value], idle), /非历史验证路径/);
  }
  assert.throws(() => coldPlan(root, [name, name], idle), /不重复/);
  for (const state of [
    { files: ["n" + file], mounts: [] },
    { files: [], mounts: [path.dirname(file)] },
    { files: [], mounts: [root] },
  ]) {
    assert.throws(() => coldPlan(root, [name], state), /占用/);
  }
  fs.writeFileSync(file, "new");
  assert.throws(() => coldPlan(root, [name], idle), /未满/);
});

test("冷归档拒绝软链接、跨目录硬链接、登记批次和改写后的清单", (t) => {
  const { root, file, dir, batch } = fixture(t);
  const copy = path.join(dir, "link");
  fs.symlinkSync(file, copy);
  assert.throws(() => coldPlan(root, [name], idle), /链接/);
  fs.unlinkSync(copy);
  const outside = path.join(root, "other");
  fs.linkSync(file, outside);
  assert.throws(() => coldPlan(root, [name], idle), /硬链接/);
  fs.unlinkSync(outside);
  for (const n of [".plush-temp.json", "a.dump", ".env"]) {
    const f = path.join(dir, n);
    fs.writeFileSync(f, "");
    assert.throws(() => coldPlan(root, [name], idle), /受保护/);
    fs.unlinkSync(f);
  }
  const plan = coldPlan(root, [name], idle);
  fs.writeFileSync(file, "edited");
  fs.utimesSync(file, 1, 1);
  assert.throws(() => packCold(root, batch, plan), /已变化/);
  assert.ok(fs.existsSync(file));
});

test("CI 下拒绝冷归档操作", () => {
  const run = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, "output-cold-archive.mjs"),
      "--extract",
      "batch-abcdef",
    ],
    { encoding: "utf8", env: { ...process.env, CI: "1" } },
  );
  assert.equal(run.status, 1);
  assert.match(run.stderr, /仅限 Mac 本机仓库根目录/);
});

if (process.platform === "darwin")
  test("Mac 冷归档完整解包、同组硬链接、原件轮转和损坏拒绝", (t) => {
    const { root, file, dir, batch, stage, trash } = fixture(t);
    fs.linkSync(file, path.join(dir, "second"));
    const plan = coldPlan(root, [name], idle);
    const manifest = packCold(root, batch, plan);
    assert.equal(manifest.items[0].bytes, 6);
    assert.throws(
      () => verifyCold(root, batch, plan, { ...manifest, items: [] }),
      /不对应/,
    );
    verifyCold(root, batch, plan, manifest);
    assert.equal(
      fs.readdirSync(batch).some((n) => n.startsWith("verify-")),
      false,
    );
    assert.ok(fs.existsSync(file));
    assert.equal(executeRotation(root, plan, trash), 1);
    assert.ok(!fs.existsSync(dir));
    extractCold(batch, manifest, stage);
    const out = path.join(stage, name, "a.png");
    assert.equal(fs.readFileSync(out, "utf8"), "sample");
    assert.equal(fs.statSync(out).nlink, 2);
    assert.throws(() => extractCold(batch, manifest, stage), /须为空/);
    fs.appendFileSync(path.join(batch, "evidence.tar.zst"), "bad");
    assert.throws(() => extractCold(batch, manifest, stage), /校验失败/);
  });
