import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { recordAcceptanceReceipt, verifyAcceptanceReceipt } from "./acceptance-receipt.mjs";
import { SCHEMA_VERSION, sha256 } from "./policy.mjs";

const testSource = "scripts/candidate.mjs";
const otherSource = "scripts/other.mjs";
const original = "export const value = 1;\n";
const tap = (tests, pass, fail, skipped = 0) => `# tests ${tests}\n# pass ${pass}\n# fail ${fail}\n# cancelled 0\n# skipped ${skipped}\n# todo 0\n`;
const outputCommand = (text, status = 0) => ["/bin/sh", "-c", 'printf %s "$1"; exit "$2"', "probe", text, String(status)];

function fixture(context) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "plush-review-receipt-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const repo = path.join(root, "repo");
  const candidate = path.join(repo, testSource);
  const plan = path.join(root, "plan.json");
  const output = path.join(root, "receipt");
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  mkdirSync(path.dirname(candidate), { recursive: true });
  writeFileSync(candidate, original);
  writeFileSync(path.join(repo, otherSource), original);
  git("init", "--quiet");
  git("add", "--", testSource, otherSource);
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "synthetic fixture");
  const head = git("rev-parse", "HEAD");
  const writePlan = (command, options = {}) => {
    const { kind = "node", evidence = [{ path: testSource }], ...overrides } = options;
    writeFileSync(plan, JSON.stringify({ environment: "synthetic", checks: [{ id: "candidate", kind, command, evidence }], ...overrides }));
  };
  return { root, repo, candidate, plan, output, git, head, writePlan };
}

function frozenSnapshot({ root, head }, content = original) {
  const manifest = JSON.stringify({ schema: SCHEMA_VERSION, head, scanVersion: "0.0.0", files: [
    { path: testSource, source: { bytes: Buffer.byteLength(content), sha256: sha256(content) } },
    { path: otherSource, source: { bytes: Buffer.byteLength(original), sha256: sha256(original) } },
  ] });
  const snapshot = path.join(root, sha256(manifest));
  const sourceDir = path.join(snapshot, "source", "scripts");
  mkdirSync(sourceDir, { recursive: true });
  writeFileSync(path.join(snapshot, "manifest.json"), manifest, { mode: 0o400 });
  writeFileSync(path.join(sourceDir, "candidate.mjs"), content, { mode: 0o400 });
  writeFileSync(path.join(sourceDir, "other.mjs"), original, { mode: 0o400 });
  const dirs = [snapshot, path.join(snapshot, "source"), sourceDir];
  for (const dir of dirs) chmodSync(dir, 0o500);
  return { snapshot, unseal: () => dirs.forEach((dir) => chmodSync(dir, 0o700)) };
}

test("records snapshot source, native summary and exact logs, then verifies without running again", async (context) => {
  const lab = fixture(context);
  const { snapshot, unseal } = frozenSnapshot(lab);
  try {
    const calls = path.join(lab.root, "calls");
    const command = ["/bin/sh", "-c", 'printf x >> "$1"; printf %s "$2"; printf detail >&2', "probe", calls, tap(2, 2, 0)];
    lab.writePlan(command, { snapshot, evidence: [{ path: testSource, from: "snapshot", startLine: 1, endLine: 1 }] });
    const receipt = await recordAcceptanceReceipt(lab.repo, lab.plan, lab.output);
    assert.equal(receipt.status, "ready");
    assert.equal(receipt.candidate.snapshotId, path.basename(snapshot));
    assert.deepEqual(receipt.checks[0].counts, { tests: 2, passed: 2, failed: 0, skipped: 0, cancelled: 0, todo: 0 });
    assert.equal(receipt.checks[0].evidence[0].sha256, sha256(original));
    assert.equal(receipt.checks[0].logs[1].sha256, sha256("detail"));
    assert.equal(JSON.stringify(receipt).includes("/bin/sh"), false);
    assert.deepEqual(await verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), receipt);
    assert.equal(readFileSync(calls, "utf8"), "x");
    writeFileSync(path.join(lab.output, "candidate.stderr.log"), "altered");
    await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /日志或证据已变化/u);
  } finally { unseal(); }
});

test("an older snapshot with the same HEAD cannot identify changed working source", async (context) => {
  const lab = fixture(context);
  const { snapshot, unseal } = frozenSnapshot(lab, "export const value = 0;\n");
  try {
    lab.writePlan(outputCommand(tap(1, 1, 0)), { snapshot, evidence: [{ path: testSource, from: "snapshot" }] });
    await assert.rejects(recordAcceptanceReceipt(lab.repo, lab.plan, lab.output), /快照与本机原证不一致/u);
    assert.equal(existsSync(lab.output), false);
  } finally { unseal(); }
});

test("snapshot binding also rejects drift outside the evidence list in either diff layer", async (context) => {
  for (const stage of [false, true]) {
    await context.test(stage ? "staged-only drift" : "worktree drift", async (child) => {
      const lab = fixture(child);
      const { snapshot, unseal } = frozenSnapshot(lab);
      try {
        const changed = path.join(lab.repo, otherSource);
        writeFileSync(changed, "export const value = 9;\n");
        if (stage) {
          lab.git("add", "--", otherSource);
          writeFileSync(changed, original);
        }
        lab.writePlan(outputCommand(tap(1, 1, 0)), { snapshot, evidence: [{ path: testSource, from: "snapshot" }] });
        await assert.rejects(recordAcceptanceReceipt(lab.repo, lab.plan, lab.output), /完整共享源码或暂存、工作区差异/u);
        assert.equal(existsSync(lab.output), false);
      } finally { unseal(); }
    });
  }
});

test("the effective Go version and selected environment inputs are checked before reuse", async (context) => {
  const lab = fixture(context);
  const go = path.join(lab.root, "go");
  const config = path.join(lab.root, "go-config");
  const persisted = path.join(lab.root, "go-env");
  const key = "PLUSH_RECEIPT_FIXTURE_PROFILE";
  const prior = process.env[key];
  context.after(() => {
    if (prior === undefined) delete process.env[key];
    else process.env[key] = prior;
  });
  const sample = [{ Action: "run", Package: "fixture", Test: "TestSample" },
    { Action: "pass", Package: "fixture", Test: "TestSample" }].map((event) => JSON.stringify(event)).join("\n");
  function installGo(version) {
    writeFileSync(go, `#!/bin/sh
case "$1" in
  version) printf '%s\\n' 'go version go${version} darwin/arm64';;
  env) cat "$(dirname "$0")/go-config";;
  *) cat <<'DATA'
${sample}
DATA
     ;;
esac
`, { mode: 0o700 });
  }
  installGo("1.26.4");
  const observedFlags = (GOFLAGS) => writeFileSync(config, JSON.stringify({ GOENV: persisted, GOFLAGS }));
  observedFlags("");
  writeFileSync(persisted, "GOPROXY=off\n");
  process.env[key] = "synthetic-original-value";
  lab.writePlan([go, "test", "-json"], { kind: "go", environmentKeys: [key] });
  const receipt = await recordAcceptanceReceipt(lab.repo, lab.plan, lab.output);
  assert.equal(receipt.status, "ready");
  assert.deepEqual(receipt.environment.goVersions, ["go version go1.26.4 darwin/arm64"]);
  assert.equal(JSON.stringify(receipt).includes(process.env[key]), false);
  await verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output);
  process.env[key] = "changed";
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /环境不一致/u);
  process.env[key] = "synthetic-original-value";
  observedFlags("-count=1");
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /环境不一致/u);
  observedFlags("");
  writeFileSync(persisted, "GOPROXY=direct\n");
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /环境不一致/u);
  writeFileSync(persisted, "GOPROXY=off\n");
  installGo("1.26.5");
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /环境不一致/u);
});

test("missing, empty, skipped and failing test results are ineligible for send-off", async (context) => {
  for (const expected of [
    { label: "missing summary", log: "no test report\n", code: 0, count: null },
    { label: "zero executed", log: tap(0, 0, 0), code: 0, count: 0 },
    { label: "unexpected skip", log: tap(1, 0, 0, 1), code: 0, count: 1 },
    { label: "failed child", log: tap(1, 0, 1), code: 1, count: 1 },
  ]) {
    await context.test(expected.label, async (child) => {
      const lab = fixture(child);
      lab.writePlan(outputCommand(expected.log, expected.code));
      const receipt = await recordAcceptanceReceipt(lab.repo, lab.plan, lab.output);
      assert.equal(receipt.status, "incomplete");
      assert.equal(receipt.checks[0].exitCode, expected.code);
      assert.equal(receipt.checks[0].counts?.tests ?? null, expected.count);
      assert.deepEqual(await verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), receipt);
    });
  }
});

test("changes to the test plan or staged bytes invalidate reuse even with identical working files", async (context) => {
  const lab = fixture(context);
  function stageThenRestore(value) {
    writeFileSync(lab.candidate, `export const value = ${value};\n`);
    lab.git("add", "--", testSource);
    writeFileSync(lab.candidate, original);
  }
  stageThenRestore(2);
  const command = outputCommand(tap(1, 1, 0));
  lab.writePlan(command);
  const receipt = await recordAcceptanceReceipt(lab.repo, lab.plan, lab.output);
  assert.equal(receipt.status, "ready");
  lab.writePlan(command, { environment: "other environment" });
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /环境不一致/u);
  lab.writePlan(command, { pending: ["需确认另一条路径"] });
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /计划或受测环境不一致/u);
  lab.writePlan(command);
  stageThenRestore(3);
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /受测工作区或快照已变化/u);
});

test("changing the candidate during testing keeps logs but never produces a ready receipt", async (context) => {
  const lab = fixture(context);
  const { snapshot, unseal } = frozenSnapshot(lab);
  try {
    const command = ["/bin/sh", "-c", 'printf %s "$1"; printf changed >> "$2"', "probe", tap(1, 1, 0), testSource];
    lab.writePlan(command, { snapshot, evidence: [{ path: testSource, from: "snapshot" }] });
    const receipt = await recordAcceptanceReceipt(lab.repo, lab.plan, lab.output);
    assert.equal(receipt.status, "stale");
    assert.equal(readFileSync(path.join(lab.output, "candidate.stdout.log"), "utf8"), tap(1, 1, 0));
    await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /按影响范围复验/u);
  } finally { unseal(); }
});

test("a mode-only change invalidates reuse and makes an in-flight check stale", async (t) => {
  const lab = fixture(t);
  const file = "scripts/probe.sh";
  const target = path.join(lab.repo, file);
  writeFileSync(target, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const options = { kind: "check", evidence: [{ path: file }] };
  lab.writePlan(["/bin/test", "-x", file], options);
  const receipt = await recordAcceptanceReceipt(lab.repo, lab.plan, lab.output);
  assert.equal(receipt.status, "ready");
  assert.deepEqual(await verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), receipt);
  chmodSync(target, 0o644);
  await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /受测工作区或快照已变化/u);
  lab.writePlan(["/bin/chmod", "755", file], options);
  const stale = await recordAcceptanceReceipt(lab.repo, lab.plan, path.join(lab.root, "during"));
  assert.equal(stale.status, "stale");
});

test("Go receipts replay the exact full gate output with its skip policy", async (t) => {
  const lab = fixture(t);
  const go = path.join(lab.root, "go");
  const gate = realpathSync(path.resolve(import.meta.dirname, "../../scripts/qa/run-test-gate.mjs"));
  const sample = [["run", "TestOne"], ["pass", "TestOne"], ["run", "TestExcluded"], ["skip", "TestExcluded"]]
    .map(([Action, Test]) => JSON.stringify({ Action, Test, Package: "sample" })).join("\n");
  const writeGo = (body) => writeFileSync(go, [
    "#!/bin/sh", 'case "$1" in',
    'version) echo "go version go1.26.4 darwin/arm64";;',
    "env) echo '{\"GOENV\":\"off\"}';;",
    "*) cat <<'DATA'", body, "DATA", ";;", "esac",
  ].join("\n"), { mode: 0o700 });
  const wrapped = [process.execPath, gate, "--kind", "go", "--label", "receipt", "--exclude-skip-pattern", "^TestExcluded$", "--", go, "test", "-json"];
  writeGo(sample);
  lab.writePlan(wrapped, { kind: "go" });
  const result = await recordAcceptanceReceipt(lab.repo, lab.plan, lab.output);
  assert.equal(result.status, "ready");
  assert.equal(result.checks[0].counts.passed, 1);
  assert.equal(result.checks[0].counts.excluded, 1);
  assert.match(readFileSync(path.join(lab.output, "candidate.stdout.log"), "utf8"), /status=complete.*excluded=1/u);
  assert.deepEqual(await verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), result);
  for (const [label, content] of [["bad", sample + "\nunknown output"], ["empty", ""], ["skip", sample.replaceAll("TestExcluded", "TestUnplanned")]]) {
    writeGo(content);
    await assert.rejects(verifyAcceptanceReceipt(lab.repo, lab.plan, lab.output), /环境不一致/u);
    const failed = await recordAcceptanceReceipt(lab.repo, lab.plan, path.join(lab.root, label));
    assert.equal(failed.status, "incomplete");
  }
  writeGo(sample + "\n[qa:test-gate] label=receipt status=complete run=1 pass=1 fail=0 skip=0 excluded=1");
  lab.writePlan([go, "test", "-json"], { kind: "go" });
  assert.equal((await recordAcceptanceReceipt(lab.repo, lab.plan, path.join(lab.root, "invalid"))).status, "incomplete");
});
