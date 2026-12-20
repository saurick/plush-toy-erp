import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  readdirSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { watch } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { connect, fixture, git, runSnapshot, snapshotProgram, viewProgram } from "./snapshot-fixture.mjs";

test("exports the active snapshot with numbers from the existing review index", async (t) => {
  const { temp, repo, state, write } = fixture(t);
  write("README.md", "A baseline without private material.\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "Add baseline");
  write("README.md", "INTERNAL-FIXTURE-SOURCE-CONTENT\n");
  const captured = runSnapshot("refresh", repo, state);
  const output = path.join(temp, "snapshot.html");
  execFileSync(process.execPath, [viewProgram, "--active", path.join(state, "active"), output]);
  const html = readFileSync(output, "utf8");
  const parsed = JSON.parse(html.match(/<script id="snapshot-data" type="application\/json">([\s\S]*?)<\/script>/u)[1]);
  const { call } = await connect(t, "--active", path.join(state, "active"));
  const review = await call("review_change_index", { snapshotId: captured.snapshotId });
  assert.equal(parsed.snapshotId, review.snapshotId);
  assert.equal(parsed.head, review.head);
  assert.deepEqual(parsed.review.totals, review.totals);
  assert.equal(parsed.review.pageCount, review.pageCount);
  assert.equal(parsed.files[0].working, "modified");
  assert.equal(html.includes("INTERNAL-FIXTURE-SOURCE-CONTENT"), false);
  assert.equal(lstatSync(output).mode & 0o077, 0);
});

function withTestScanner(temp, scanBody) {
  const actual = execFileSync("/usr/bin/which", ["gitleaks"], { encoding: "utf8" }).trim();
  const bin = path.join(temp, "scanner-bin");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "gitleaks"), `#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "dir") { ${scanBody} }
process.exitCode = spawnSync(${JSON.stringify(actual)}, args, { stdio: "inherit" }).status ?? 5;
`, { mode: 0o700 });
  return { ...process.env, PATH: `${bin}:${process.env.PATH}` };
}

async function waitForMarker(marker) {
  const updates = watch(path.dirname(marker), { signal: AbortSignal.timeout(5_000) });
  for await (const update of updates) {
    if (update.filename === path.basename(marker) && existsSync(marker)) return;
  }
}

test("a local review pointer permits only its exact snapshot ID while default reads follow active", { timeout: 30_000 }, async (context) => {
  const { repo, state, write } = fixture(context);
  write("docs/review.md", "base\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "fixture");
  write("docs/review.md", "previous review\n");
  const old = runSnapshot("refresh", repo, state);
  write("docs/review.md", "current draft\n");
  const current = runSnapshot("refresh", repo, state);
  const { call } = await connect(context, "--active", path.join(state, "active"));
  const pinnedRequest = { snapshotId: old.snapshotId };
  const reviewPointer = path.join(state, "review-snapshot");
  assert.equal((await call("review_change_index", pinnedRequest)).error, "SNAPSHOT_MISMATCH");
  writeFileSync(reviewPointer, `${old.snapshotId}\n`, { mode: 0o400, flag: "wx" });
  assert.equal((await call("repo_snapshot", {})).snapshotId, current.snapshotId);
  assert.equal((await call("review_change_index", pinnedRequest)).snapshotId, old.snapshotId);
  const { items } = await call("read_review_evidence", { ...pinnedRequest, items: [
    { kind: "source", path: "docs/review.md" },
  ] });
  assert.equal(items[0].text, "previous review\n");
  rmSync(reviewPointer);
  assert.equal((await call("review_change_index", pinnedRequest)).error, "SNAPSHOT_MISMATCH");
});

test("an interrupted review preparation has no read permission until its selected snapshot becomes active", { timeout: 30_000 }, async (context) => {
  const { repo, state, write } = fixture(context);
  write("README.md", "previously active\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "fixture");
  const previous = runSnapshot("refresh", repo, state);
  write("README.md", "current review\n");
  const current = runSnapshot("refresh", repo, state);
  write("README.md", "unactivated candidate\n");
  const candidate = runSnapshot("capture", repo, state);
  const { call } = await connect(context, "--active", path.join(state, "active"));
  const prepared = path.join(state, ".review-snapshot-pending");
  writeFileSync(prepared, `${candidate.snapshotId}\n${previous.snapshotId}\n`, { mode: 0o400 });
  assert.equal((await call("repo_snapshot", { snapshotId: candidate.snapshotId })).error, "SNAPSHOT_MISMATCH");
  assert.equal((await call("repo_snapshot", { snapshotId: previous.snapshotId })).error, "SNAPSHOT_MISMATCH");
  rmSync(prepared);

  // Emulate interruption after the active replacement and before merging into the permanent list.
  writeFileSync(prepared, `${current.snapshotId}\n${previous.snapshotId}\n`, { mode: 0o400 });
  assert.equal((await call("repo_snapshot", { snapshotId: previous.snapshotId })).snapshotId, previous.snapshotId);
  runSnapshot("activate", candidate.snapshotPath);
  assert.throws(() => lstatSync(prepared), { code: "ENOENT" });
  assert.equal((await call("repo_snapshot", {})).snapshotId, candidate.snapshotId);
  assert.equal((await call("repo_snapshot", { snapshotId: previous.snapshotId })).snapshotId, previous.snapshotId);
  assert.equal((await call("repo_snapshot", { snapshotId: current.snapshotId })).snapshotId, current.snapshotId);
});

test("committed capture ignores an ordinary mid-scan edit and rejects a sharing rule change", { timeout: 45_000 }, async (context) => {
  const { temp, repo, state, write } = fixture(context);
  const file = path.join(repo, "README.md");
  const activePointer = path.join(state, "active");
  const reviewPointer = path.join(state, "review-snapshot");
  write("README.md", "original worktree snapshot\n");
  git(repo, "add", "README.md");
  git(repo, "commit", "-qm", "fixture");
  const active = runSnapshot("refresh", repo, state);

  write("README.md", "new committed version\n");
  git(repo, "add", "README.md");
  git(repo, "commit", "-qm", "new commit");
  const ordinaryWriter = withTestScanner(mkdtempSync(path.join(temp, "ordinary-")), `
    writeFileSync(${JSON.stringify(file)}, ${JSON.stringify("parallel edit while scanner runs\n")});
  `);
  const args = [snapshotProgram, "refresh", repo, state, "--for-review", "--committed"];
  const review = JSON.parse(execFileSync(process.execPath, args, { env: ordinaryWriter, encoding: "utf8" }));
  assert.equal(review.status, "pinned");
  assert.equal(readFileSync(file, "utf8"), "parallel edit while scanner runs\n");
  const { call } = await connect(context, "--active", activePointer);
  const source = await call("read_source", { snapshotId: review.snapshotId, files: [{ path: "README.md" }] });
  assert.equal(source.files[0].text, "new committed version\n");
  assert.equal(readFileSync(activePointer, "utf8"), `${active.snapshotId}\n`);

  write("README.md", "candidate for a changed share scope\n");
  git(repo, "add", "README.md");
  git(repo, "commit", "-qm", "another commit");
  const oldPins = readFileSync(reviewPointer, "utf8");
  const ruleWriter = withTestScanner(mkdtempSync(path.join(temp, "rule-")), `
    writeFileSync(${JSON.stringify(path.join(repo, ".gitattributes"))}, ${JSON.stringify("README.md export-ignore\n")});
  `);
  const failed = spawnSync(process.execPath, args, { env: ruleWriter, encoding: "utf8" });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /Export attributes changed during committed capture/u);
  assert.equal(readFileSync(activePointer, "utf8"), `${active.snapshotId}\n`);
  assert.equal(readFileSync(reviewPointer, "utf8"), oldPins);
  assert.equal((await call("repo_snapshot", { snapshotId: review.snapshotId })).snapshotId, review.snapshotId);
});

test("a connected stdio server picks up an atomically activated snapshot and rejects stale IDs", { timeout: 30_000 }, async (context) => {
  const { repo, state, write } = fixture(context);
  write("README.md", "first snapshot\n");
  git(repo, "add", "README.md");
  git(repo, "commit", "-qm", "fixture");
  const first = runSnapshot("capture", repo, state);
  const activePointer = path.join(state, "active");
  const hosted = await connect(context, "--active", activePointer);
  assert.equal((await hosted.call("repo_snapshot", {})).error, "SNAPSHOT_UNAVAILABLE");
  runSnapshot("activate", first.snapshotPath);
  assert.equal((await hosted.call("repo_snapshot", {})).snapshotId, first.snapshotId);
  write("README.md", "second snapshot\n");
  const second = runSnapshot("capture", repo, state);
  assert.equal((await hosted.call("repo_snapshot", {})).snapshotId, first.snapshotId);
  runSnapshot("activate", second.snapshotPath);
  assert.equal((await hosted.call("repo_snapshot", {})).snapshotId, second.snapshotId);
  assert.equal((await hosted.call("read_source", { snapshotId: first.snapshotId, files: [{ path: "README.md" }] })).error,
    "SNAPSHOT_MISMATCH");
  const result = await hosted.call("read_source", { snapshotId: second.snapshotId, files: [{ path: "README.md" }] });
  assert.equal(result.files[0].text, "second snapshot\n");

  const pinned = await connect(context, first.snapshotPath);
  assert.equal((await pinned.call("repo_snapshot", {})).snapshotId, first.snapshotId);
  const inserted = path.join(state, "not-approved.md");
  writeFileSync(inserted, "outside recorded source\n");
  const source = path.join(second.snapshotPath, "source");
  chmodSync(source, 0o700);
  rmSync(path.join(source, "README.md"));
  symlinkSync(inserted, path.join(source, "README.md"));
  chmodSync(source, 0o500);
  assert.equal((await hosted.call("read_source", { snapshotId: second.snapshotId, files: [{ path: "README.md" }] })).error,
    "SNAPSHOT_READ_FAILED");
  assert.equal((await hosted.call("search_source", { snapshotId: second.snapshotId, query: "outside" })).error,
    "SNAPSHOT_READ_FAILED");
});

test("refresh checks source and both diff layers at the same HEAD, reuses verified content and preserves the last active ID on failure", { timeout: 30_000 }, async (context) => {
  const { temp, repo, state, write } = fixture(context);
  const activePath = path.join(state, "active");
  const finalized = () => readdirSync(path.join(state, "snapshots")).sort();
  const file = "web/current.js";
  write(file, "initial content\n");
  git(repo, "add", file);
  git(repo, "commit", "-qm", "fixture");
  const initial = runSnapshot("refresh", repo, state);
  assert.equal(initial.status, "activated");
  const { call } = await connect(context, "--active", activePath);

  write(file, "staged content\n");
  git(repo, "add", file);
  write(file, "working content\n");
  const index = readFileSync(path.join(repo, ".git/index"));
  const next = runSnapshot("refresh", repo, state);
  assert.equal(next.status, "activated");
  assert.equal(next.head, initial.head);
  assert.notEqual(next.snapshotId, initial.snapshotId);
  assert.deepEqual(readFileSync(path.join(repo, ".git/index")), index);
  assert.equal((await call("repo_snapshot", {})).snapshotId, next.snapshotId);
  const source = await call("read_source", { snapshotId: next.snapshotId, files: [{ path: file }] });
  assert.equal(source.files[0].text, "working content\n");
  const staged = await call("read_diff", { snapshotId: next.snapshotId, path: file, layer: "staged" });
  const working = await call("read_diff", { snapshotId: next.snapshotId, path: file, layer: "working" });
  assert.match(staged.text, /-initial content\n\+staged content/u);
  assert.match(working.text, /-staged content\n\+working content/u);

  write(file, "new staged content\n");
  git(repo, "add", file);
  write(file, "working content\n");
  const patchOnly = runSnapshot("refresh", repo, state);
  assert.equal(patchOnly.status, "activated");
  assert.notEqual(patchOnly.snapshotId, next.snapshotId);
  const latest = await call("read_diff", { snapshotId: patchOnly.snapshotId, path: file, layer: "working" });
  assert.match(latest.text, /-new staged content\n\+working content/u);

  const env = withTestScanner(temp, "process.exit(3);");
  const before = finalized();
  const pointerBefore = lstatSync(activePath, { bigint: true });
  const checked = JSON.parse(execFileSync(process.execPath, [snapshotProgram, "refresh", repo, state], {
    env, encoding: "utf8",
  }));
  assert.equal(checked.status, "unchanged");
  assert.equal(checked.scanReused, true);
  assert.equal(checked.snapshotId, patchOnly.snapshotId);
  assert.equal(checked.capturedAt, patchOnly.capturedAt);
  assert.deepEqual(finalized(), before);
  assert.equal(lstatSync(activePath, { bigint: true }).ino, pointerBefore.ino);

  write(file, "changed after verification\n");
  const failed = spawnSync(process.execPath, [snapshotProgram, "refresh", repo, state], { env, encoding: "utf8" });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /Gitleaks scan did not finish/u);
  assert.equal((await call("repo_snapshot", {})).snapshotId, patchOnly.snapshotId);
  assert.deepEqual(finalized(), before);
});

test("a review refresh discards its candidate and leaves existing pins alone on an independent activation", { timeout: 30_000 }, async (context) => {
  const { temp, repo, state, write } = fixture(context);
  write("README.md", "initial snapshot\n");
  git(repo, "add", "README.md");
  git(repo, "commit", "-qm", "fixture");
  const initial = runSnapshot("refresh", repo, state);
  const pin = `${initial.snapshotId}\n`;
  const reviewPointer = path.join(state, "review-snapshot");
  writeFileSync(reviewPointer, pin, { mode: 0o400 });
  write("README.md", "independently selected snapshot\n");
  const other = runSnapshot("capture", repo, state);

  const gate = path.join(temp, "scan-gate");
  const marker = path.join(temp, "scan-started");
  const env = withTestScanner(temp, `
    writeFileSync(${JSON.stringify(marker)}, "");
    const locked = spawnSync("/usr/bin/lockf",
      ["-s", "-k", "-t", "8", ${JSON.stringify(gate)}, "/usr/bin/true"]);
    if (locked.status !== 0) process.exit(4);
  `);
  let descriptor = openSync(gate, "wx+", 0o600);
  try {
    assert.equal(spawnSync("/usr/bin/lockf", ["-s", "-t", "0", "3"], {
      stdio: ["ignore", "ignore", "ignore", descriptor],
    }).status, 0);
    write("README.md", "candidate being refreshed\n");
    const started = waitForMarker(marker);
    const running = promisify(execFile)(process.execPath, [snapshotProgram, "refresh", repo, state, "--for-review"], {
      env, encoding: "utf8", timeout: 15_000,
    }).then(({ stdout }) => ({ code: 0, stdout }), (error) => error);
    await started;
    const selected = runSnapshot("activate", other.snapshotPath);
    assert.equal(selected.status, "activated");
    closeSync(descriptor);
    descriptor = undefined;
    const result = await running;
    assert.equal(result.code, 2, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      status: "conflict", reason: "ACTIVE_SNAPSHOT_CHANGED",
      expectedSnapshotId: initial.snapshotId, activeSnapshotId: other.snapshotId,
    });
    assert.equal(readFileSync(path.join(state, "active"), "utf8").trim(), other.snapshotId);
    assert.equal(readFileSync(reviewPointer, "utf8"), pin);
    assert.deepEqual(readdirSync(path.join(state, "snapshots")).sort(), [initial.snapshotId, other.snapshotId].sort());
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
});

test("revocation settles interrupted approvals and cannot restore a retired ID", async (t) => {
  const { repo, state, write } = fixture(t);
  write("README.md", "first\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "initial");
  const first = runSnapshot("refresh", repo, state, "--for-review");
  write("README.md", "second\n");
  const second = runSnapshot("refresh", repo, state, "--for-review");
  write("README.md", "third\n");
  const active = runSnapshot("refresh", repo, state);
  const pins = path.join(state, "review-snapshot");
  const preparation = path.join(state, ".review-snapshot-pending");
  const pointer = path.join(state, "active");
  const { call } = await connect(t, "--active", pointer);
  const retired = { snapshotId: first.snapshotId };
  assert.equal((await call("repo_snapshot", retired)).snapshotId, first.snapshotId);
  writeFileSync(preparation, [active.snapshotId, second.snapshotId, first.snapshotId, ""].join("\n"), { mode: 0o400 });
  assert.equal(runSnapshot("revoke", state, first.snapshotId).status, "revoked");
  assert.equal(existsSync(preparation), false);
  assert.equal(readFileSync(pins, "utf8").includes(first.snapshotId), false);
  assert.equal((await call("repo_snapshot", retired)).error, "SNAPSHOT_MISMATCH");
  assert.equal(runSnapshot("revoke", state, first.snapshotId).status, "not-pinned");
  assert.throws(() => runSnapshot("revoke", state, active.snapshotId), /Activate another worktree/u);
  assert.equal((await call("repo_snapshot", {})).snapshotId, active.snapshotId);
  assert.equal((await call("repo_snapshot", { snapshotId: second.snapshotId })).snapshotId, second.snapshotId);
  // An old format preparation carries surplus IDs that must not be merged back.
  writeFileSync(preparation, [active.snapshotId, second.snapshotId, first.snapshotId, ""].join("\n"), { mode: 0o400 });
  assert.equal((await call("repo_snapshot", retired)).error, "SNAPSHOT_MISMATCH");
  write("README.md", "fourth\n");
  runSnapshot("refresh", repo, state, "--for-review");
  const fresh = await connect(t, "--active", pointer);
  assert.equal((await fresh.call("repo_snapshot", retired)).error, "SNAPSHOT_MISMATCH");
  assert.equal((await fresh.call("repo_snapshot", { snapshotId: second.snapshotId })).snapshotId, second.snapshotId);
  assert.ok(existsSync(first.snapshotPath));
});

test("committed snapshots can prove source, never a zero-change worktree review", async (t) => {
  const { repo, state, write, temp } = fixture(t);
  write("README.md", "first\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "initial");
  const clean = runSnapshot("refresh", repo, state, "--for-review");
  write("README.md", "second\n");
  const dirty = runSnapshot("refresh", repo, state, "--for-review");
  const commit = runSnapshot("refresh", repo, state, "--for-review", "--committed");
  const { call } = await connect(t, "--active", path.join(state, "active"));
  const check = ({ snapshotId }) => call("verify_change_coverage", { snapshotId, pages: [], summaries: [] });
  const ok = await check(clean);
  assert.equal(ok.complete, true);
  assert.equal(ok.coverageScope, "change_index");
  assert.equal((await check(dirty)).complete, false);
  const meta = await call("repo_snapshot", { snapshotId: commit.snapshotId, expectedHead: dirty.head });
  assert.equal(meta.snapshotKind, "committed");
  assert.equal(meta.headMatches, true);
  assert.equal((await call("review_change_index", { snapshotId: commit.snapshotId })).error, "WORKTREE_SNAPSHOT_REQUIRED");
  const denied = await check(commit);
  assert.equal(denied.complete, false);
  assert.equal(denied.isError, true);
  const output = path.join(temp, "committed.html");
  execFileSync(process.execPath, [viewProgram, commit.snapshotPath, output]);
  const data = JSON.parse(readFileSync(output, "utf8").match(/<script id="snapshot-data" type="application\/json">([\s\S]*?)<\/script>/u)[1]);
  assert.equal(data.kind, "committed");
  assert.equal(data.review, undefined);
});

test("exclusion counts stay aligned with the CLI when only withheld files change", async (t) => {
  const { repo, state, write } = fixture(t);
  write("README.md", "ordinary\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "initial");
  let prior = runSnapshot("refresh", repo, state);
  const { call } = await connect(t, "--active", path.join(state, "active"));
  for (const [pathName, content, reason] of [
    ["web/binary.js", Buffer.from([0, 1]), "nonText"],
    ["web/hold.js", "const value = 'ghp_" + "Ab0cD1eF2gH3iJ4kL5mN6oP7qR8sT9uV0wX1';\n", "secretScan"],
  ]) {
    for (const n of [1, 0]) {
      if (n) write(pathName, content);
      else rmSync(path.join(repo, pathName));
      const result = runSnapshot("refresh", repo, state);
      assert.notEqual(result.snapshotId, prior.snapshotId);
      assert.equal(result.excluded[reason], n);
      for (const name of ["repo_snapshot", "review_change_index"]) {
        const response = await call(name, { snapshotId: result.snapshotId });
        assert.deepEqual(response.excluded, result.excluded);
        assert.ok(!JSON.stringify(response).includes(pathName));
      }
      prior = result;
    }
  }
});
