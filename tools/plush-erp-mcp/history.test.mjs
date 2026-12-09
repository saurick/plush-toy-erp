import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { sha256 } from "./policy.mjs";

const server = fileURLToPath(new URL("./server.mjs", import.meta.url));
const snapshotProgram = fileURLToPath(new URL("./snapshot.mjs", import.meta.url));
const fakeKey = "ghp_" + "Ab0cD1eF2gH3iJ4kL5mN6oP7qR8sT9uV0wX1";

function runSnapshot(...args) {
  return JSON.parse(execFileSync(process.execPath, [snapshotProgram, ...args], { encoding: "utf8" }));
}

function setup(context) {
  const temporary = realpathSync(mkdtempSync(path.join(os.tmpdir(), "plush-history-test-")));
  const repo = path.join(temporary, "checkout");
  const state = path.join(temporary, "state");
  mkdirSync(repo, { mode: 0o700 });
  const git = (...args) => execFileSync("git", [
    "-c", "diff.autoRefreshIndex=false", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c",
    "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args,
  ], { cwd: repo, env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: "0" }, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  const write = (file, bytes) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), bytes);
  };
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD").trim();
  };
  context.after(() => {
    const unseal = (directory) => {
      chmodSync(directory, 0o700);
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) unseal(path.join(directory, entry.name));
      }
    };
    unseal(temporary);
    rmSync(temporary, { recursive: true });
  });
  return { repo, state, git, write, commit };
}

async function connect(context, { repo, state }, captured) {
  const gitleaks = execFileSync("/usr/bin/which", ["gitleaks"], { encoding: "utf8" }).trim();
  if (!captured) {
    captured = runSnapshot("capture", repo, state);
    runSnapshot("activate", captured.snapshotPath);
  }
  writeFileSync(path.join(state, "history.json"), JSON.stringify({ repositoryRoot: repo, gitleaks }), { mode: 0o400 });
  const client = new Client({ name: "local-history-fixture", version: "1.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [server, "--active", path.join(state, "active")], stderr: "inherit",
  }));
  context.after(async () => client.close());
  const call = async (name, args = {}) => {
    const response = await client.callTool({ name, arguments: { snapshotId: captured.snapshotId, ...args } });
    return JSON.parse(response.content[0].text);
  };
  return { call, client, captured };
}

async function readAll(read, expectedDigest) {
  let cursor = {};
  let text = "";
  for (let page = 0; page < 20; page++) {
    const result = await read(cursor);
    assert.equal(result.error, undefined);
    assert.equal(result.sha256, expectedDigest);
    assert.ok(Buffer.byteLength(JSON.stringify(result.text)) - 2 <= 5500);
    text += result.text;
    if (!result.truncated) return text;
    cursor = { startLine: result.nextStartLine, startColumn: result.nextStartColumn };
  }
  assert.fail("Expected the bounded file ranges to reach the end.");
}

test("stdio history reads pinned commits and native first-parent diffs, independent of staged and working changes", { timeout: 45_000 }, async (context) => {
  const fixture = setup(context);
  const { repo, git, write, commit } = fixture;
  const file = "web/main.js";
  const long = "原文😀\t".repeat(2600) + "\r\nfinal line\n";
  write("README.md", "root readme\n");
  write(file, "root source\n");
  const root = commit("fixture root");

  git("switch", "-qc", "fixture-side");
  write("web/long.txt", long);
  write("web/second.txt", "second file on the merged side\n");
  const side = commit("fixture long text");
  git("switch", "-q", "main");
  write(file, "committed main source\n");
  const parent = commit("fixture main update");
  git("merge", "--no-ff", "-qm", "fixture merge", side);
  const head = git("rev-parse", "HEAD").trim();

  write(file, "staged source\n");
  git("add", file);
  write(file, "working source\n");
  const indexPath = path.join(repo, ".git/index");
  const index = readFileSync(indexPath);
  const { call, client, captured } = await connect(context, fixture);
  const tools = (await client.listTools()).tools;
  assert.equal(tools.filter((tool) => ["list_commits", "read_commit_diff", "read_commit_source"].includes(tool.name)).length, 3);
  assert.equal(captured.head, head);
  const first = await call("list_commits", { limit: 1 });
  assert.equal(first.source, "git_commit");
  assert.deepEqual(first.commits.map(({ sha, comparison, subject }) => ({ sha, comparison, subject })), [
    { sha: head, comparison: "first-parent", subject: "fixture merge" },
  ]);
  const next = await call("list_commits", { cursor: first.nextCursor });
  assert.ok(next.commits.some(({ sha }) => sha === side));
  assert.ok(!next.commits.some(({ sha }) => sha === head));

  const historical = await call("read_commit_source", { sha: head, path: file });
  assert.equal(historical.text, git("show", `${head}:${file}`));
  assert.equal(historical.sha256, sha256(historical.text));
  const working = await call("read_source", { files: [{ path: file }] });
  assert.equal(working.files[0].text, "working source\n");
  const staged = await call("read_diff", { path: file, layer: "staged" });
  assert.match(staged.text, /\+staged source/u);
  const committed = await call("read_commit_diff", { sha: parent, path: file });
  assert.equal(committed.text, git("diff", "--no-renames", "--no-color", `${parent}^`, parent, "--", file));
  assert.equal(committed.sha256, sha256(committed.text));
  const initial = await call("read_commit_diff", { sha: root, path: "README.md" });
  assert.equal(initial.comparison, "empty-tree");
  assert.match(initial.text, /--- \/dev\/null\n\+\+\+ b\/README.md/u);

  const listed = await call("read_commit_diff", { sha: head, limit: 1 });
  assert.deepEqual(listed.files, [{ path: "web/long.txt", status: "added" }]);
  assert.deepEqual((await call("read_commit_diff", { sha: head, cursor: listed.nextCursor })).files,
    [{ path: "web/second.txt", status: "added" }]);
  assert.equal((await call("list_commits", { cursor: listed.nextCursor })).error, "HISTORY_CURSOR_INVALID");
  assert.equal(await readAll((range) => call("read_commit_source", { sha: head, path: "web/long.txt", ...range }), sha256(long)), long);
  const nativeMerge = git("diff", "--no-renames", "--no-color", parent, head, "--", "web/long.txt");
  assert.equal(await readAll((range) => call("read_commit_diff", { sha: head, path: "web/long.txt", ...range }), sha256(nativeMerge)), nativeMerge);
  assert.deepEqual(readFileSync(indexPath), index);

  const ref = await client.callTool({ name: "read_commit_source", arguments: {
    snapshotId: captured.snapshotId, sha: "HEAD", path: file,
  } });
  assert.equal(ref.isError, true);
  const future = commit("new commit outside frozen history");
  assert.equal((await call("read_commit_source", { sha: future, path: file })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_diff", { sha: future })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_diff", { sha: "9".repeat(40) })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("list_commits", { snapshotId: "f".repeat(64) })).error, "SNAPSHOT_MISMATCH");
});

test("commit history withholds secret old bytes and confers no visibility for a private-only commit", { timeout: 45_000 }, async (context) => {
  const fixture = setup(context);
  const { write, commit } = fixture;
  write(".gitattributes", "docs/restricted export-ignore\n");
  write("docs/restricted/info.md", "ordinary source before export was approved\n");
  write("docs/customers/raw.md", "private fixture\n");
  write("web/main.js", "first safe body\n");
  const initial = commit("fixture base");

  write("docs/customers/raw.md", "private fixture update\n");
  const privateOnly = commit("private metadata should stay private");
  write("web/clean.js", `const credential = "${fakeKey}";\n`);
  const secret = commit("historic sensitive source");
  write("web/clean.js", "now safe after removing the old string\n");
  const removed = commit("history patch still contains the original secret");
  write(".gitattributes", "");
  write("web/main.js", "next safe body\n");
  write("docs/customers/raw.md", "mixed private fixture\n");
  const mixed = commit("mixed message");
  write("web/main.js", "latest safe body\n");
  const secretTitle = commit(`unshareable title ${fakeKey}`);

  const { call } = await connect(context, fixture);
  const { commits: visible } = await call("list_commits", { limit: 16 });
  const bySha = new Map(visible.map((entry) => [entry.sha, entry]));
  assert.ok(!bySha.has(privateOnly) && !bySha.has(secret) && !bySha.has(removed));
  assert.ok(bySha.has(secretTitle) && !("subject" in bySha.get(secretTitle)));
  assert.ok(bySha.has(mixed) && !("subject" in bySha.get(mixed)));
  assert.ok(!JSON.stringify(visible).includes(fakeKey));
  assert.equal((await call("read_commit_source", { sha: privateOnly, path: "web/main.js" })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_source", { sha: secret, path: "web/clean.js" })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_diff", { sha: removed, path: "web/clean.js" })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_source", { sha: initial, path: "docs/restricted/info.md" })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_source", { sha: mixed, path: "docs/restricted/info.md" })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_source", { sha: secretTitle, path: "docs/restricted/info.md" })).text,
    "ordinary source before export was approved\n");
  assert.equal((await call("read_commit_diff", { sha: mixed, path: "docs/customers/raw.md" })).error, "COMMIT_UNAVAILABLE");
  assert.deepEqual((await call("read_commit_diff", { sha: mixed })).files, [{ path: "web/main.js", status: "modified" }]);
});

test("a history page can be empty with an opaque cursor to older approved history", { timeout: 45_000 }, async (context) => {
  const fixture = setup(context);
  const { write, commit } = fixture;
  write("README.md", "approved source\n");
  const visible = commit("approved history");
  for (let index = 0; index < 25; index++) {
    write("docs/customers/raw.md", `private fixture ${index}\n`);
    commit("private change");
  }
  const { call } = await connect(context, fixture);
  const first = await call("list_commits");
  assert.deepEqual(first.commits, []);
  assert.equal(first.truncated, true);
  assert.match(first.nextCursor, /^[a-f0-9-]{36}$/u);
  const second = await call("list_commits", { cursor: first.nextCursor });
  assert.deepEqual(second.commits.map(({ sha }) => sha), [visible]);
  assert.equal(second.truncated, false);
});

test("one review refresh makes a new Git commit visible, and later activation preserves each earlier review", { timeout: 45_000 }, async (context) => {
  const fixture = setup(context);
  const { repo, state, write, commit } = fixture;
  const file = "web/main.js";
  const reviewFile = path.join(state, "review-snapshot");
  const add = (text) => {
    write(file, `${text}\n`);
    return commit(text);
  };
  const legacySha = add("legacy approved commit");
  const legacy = runSnapshot("refresh", repo, state);
  writeFileSync(reviewFile, `${legacy.snapshotId}\n`, { mode: 0o400, flag: "wx" });
  const oldSha = add("original review commit");
  const old = runSnapshot("refresh", repo, state);
  const { call } = await connect(context, fixture, old);
  const newestSha = add("new local commit");
  assert.equal((await call("repo_snapshot", { snapshotId: undefined })).head, oldSha);
  assert.equal((await call("read_commit_source", { sha: newestSha, path: file })).error, "COMMIT_UNAVAILABLE");

  const review = runSnapshot("refresh", repo, state, "--for-review");
  assert.equal(review.status, "activated");
  assert.equal(review.head, newestSha);
  assert.equal(review.reviewSnapshotId, review.snapshotId);
  assert.equal(review.protectedSnapshotId, old.snapshotId);
  assert.equal(review.reviewBinding, "recorded");
  const pins = new Set([legacy.snapshotId, old.snapshotId, review.snapshotId]);
  const readPins = () => new Set(readFileSync(reviewFile, "utf8").trim().split("\n"));
  assert.deepEqual(readPins(), pins);
  assert.equal((await call("repo_snapshot", { snapshotId: undefined })).head, newestSha);
  assert.equal((await call("list_commits", { snapshotId: review.snapshotId, limit: 1 })).commits[0].sha, newestSha);
  assert.equal((await call("read_commit_source", {
    snapshotId: review.snapshotId, sha: newestSha, path: file,
  })).text, "new local commit\n");
  assert.equal((await call("read_commit_source", { sha: oldSha, path: file })).text, "original review commit\n");
  assert.equal((await call("read_commit_source", { sha: newestSha, path: file })).error, "COMMIT_UNAVAILABLE");
  assert.equal((await call("read_commit_source", {
    snapshotId: legacy.snapshotId, sha: legacySha, path: file,
  })).text, "legacy approved commit\n");

  const bareSha = add("candidate for unchanged review binding");
  const bare = runSnapshot("refresh", repo, state);
  assert.equal((await call("repo_snapshot", { snapshotId: undefined })).head, bareSha);
  assert.deepEqual(readPins(), pins);
  const unchanged = runSnapshot("refresh", repo, state, "--for-review");
  assert.equal(unchanged.status, "unchanged");
  assert.equal(unchanged.reviewSnapshotId, bare.snapshotId);
  assert.equal(unchanged.reviewBinding, "recorded");
  pins.add(bare.snapshotId);
  assert.deepEqual(readPins(), pins);

  const manualSha = add("later manually activated commit");
  const candidate = runSnapshot("capture", repo, state);
  assert.equal((await call("repo_snapshot", { snapshotId: candidate.snapshotId })).error, "SNAPSHOT_MISMATCH");
  runSnapshot("activate", candidate.snapshotPath);
  assert.equal((await call("repo_snapshot", { snapshotId: undefined })).head, manualSha);
  assert.equal((await call("repo_snapshot", { snapshotId: bare.snapshotId })).head, bareSha);
  assert.equal((await call("repo_snapshot", { snapshotId: review.snapshotId })).head, newestSha);
  assert.equal((await call("repo_snapshot", { snapshotId: old.snapshotId })).head, oldSha);
  assert.equal((await call("repo_snapshot", { snapshotId: legacy.snapshotId })).head, legacySha);
  assert.deepEqual(readPins(), pins);

  // A malformed local list may block a new review, but may not change the selected snapshot or any pin bytes.
  const invalid = `${readFileSync(reviewFile, "utf8")}not-a-snapshot-id\n`;
  writeFileSync(path.join(state, "invalid-review"), invalid, { mode: 0o400 });
  renameSync(path.join(state, "invalid-review"), reviewFile);
  add("commit blocked by malformed review list");
  assert.throws(() => runSnapshot("refresh", repo, state, "--for-review"),
    (error) => error.status === 1 && /Invalid review-snapshot snapshot ID/u.test(error.stderr));
  assert.equal(readFileSync(reviewFile, "utf8"), invalid);
  assert.equal((await call("repo_snapshot", { snapshotId: undefined })).snapshotId, candidate.snapshotId);
});

test("committed review pins new Git files without switching the worktree or trusting its ordinary dirty files", { timeout: 45_000 }, async (context) => {
  const fixture = setup(context);
  const { repo, state, git, write, commit } = fixture;
  const file = "web/main.js";
  const freshFile = "web/new-entry.js";
  const hidden = ["docs/base-hidden.md", "docs/index-hidden.md", "docs/worktree-hidden.md"];
  write(file, "previously approved commit\n");
  write(".gitattributes", `${hidden[0]} export-ignore\n`);
  hidden.forEach((name) => write(name, "ordinary file body filtered by its sharing rule\n"));
  const oldSha = commit("baseline for committed review");
  const old = runSnapshot("refresh", repo, state);
  writeFileSync(path.join(state, "review-snapshot"), `${old.snapshotId}\n`, { mode: 0o400 });
  const { call } = await connect(context, fixture, old);

  write(file, "fixed committed body\n");
  write(freshFile, "new file in the committed tree\n");
  write("web/past-credential.js", `const key = "${fakeKey}";\n`);
  const newSha = commit("new commit independent of the worktree");
  write(".gitattributes", `${hidden[1]} export-ignore\n`);
  git("add", ".gitattributes");
  write(".gitattributes", `${hidden[2]} export-ignore\n`);
  write(file, "an unrelated dirty file\n");
  write("web/untracked.js", "uncommitted source\n");
  // Manufacture an ordinary unmerged index entry in this disposable repository.
  const oid = git("rev-parse", `HEAD:${file}`).trim();
  execFileSync("git", ["-c", "diff.autoRefreshIndex=false", "update-index", "--index-info"], {
    cwd: repo, env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: "0" },
    input: `0 ${"0".repeat(oid.length)}\t${file}\n100644 ${oid} 1\t${file}\n100644 ${oid} 2\t${file}\n`,
  });
  assert.match(git("ls-files", "--unmerged"), /web\/main\.js/u);

  const beforeActive = readFileSync(path.join(state, "active"), "utf8");
  const review = runSnapshot("refresh", repo, state, "--for-review", "--committed");
  assert.equal(review.status, "pinned");
  assert.equal(review.snapshotKind, "committed");
  assert.equal(review.head, newSha);
  assert.equal(review.activeSnapshotId, old.snapshotId);
  assert.equal(review.scanReused, false);
  assert.equal(readFileSync(path.join(state, "active"), "utf8"), beforeActive);
  assert.equal((await call("repo_snapshot", { snapshotId: undefined })).head, oldSha);
  assert.equal((await call("read_commit_source", { sha: newSha, path: freshFile })).error, "COMMIT_UNAVAILABLE");
  const snapshotId = review.snapshotId;
  assert.equal((await call("list_commits", { snapshotId, limit: 1 })).commits[0].sha, newSha);
  assert.equal((await call("read_commit_source", { snapshotId, sha: newSha, path: file })).text, "fixed committed body\n");
  assert.equal((await call("read_commit_source", { snapshotId, sha: newSha, path: freshFile })).text, "new file in the committed tree\n");
  assert.equal((await call("read_commit_source", { snapshotId, sha: newSha, path: "web/past-credential.js" })).error, "COMMIT_UNAVAILABLE");
  for (const restricted of hidden) {
    assert.equal((await call("read_commit_source", { snapshotId, sha: newSha, path: restricted })).error, "COMMIT_UNAVAILABLE");
  }
  const source = await call("repo_snapshot", { snapshotId, view: "source" });
  assert.ok(!source.sources.includes("web/untracked.js"));
  assert.equal((await call("repo_snapshot", { snapshotId })).changedPaths, 0);
  const pinned = new Set(readFileSync(path.join(state, "review-snapshot"), "utf8").trim().split("\n"));
  assert.deepEqual(pinned, new Set([old.snapshotId, snapshotId]));
  assert.equal((await call("read_commit_source", { sha: oldSha, path: file })).text, "previously approved commit\n");

  write(file, "another unrelated worktree write\n");
  const reused = runSnapshot("refresh", repo, state, "--for-review", "--committed");
  assert.equal(reused.snapshotId, snapshotId);
  assert.equal(reused.scanReused, true);
  assert.throws(() => runSnapshot("activate", review.snapshotPath),
    (error) => error.status === 1 && /Select the committed review snapshot by its ID/u.test(error.stderr));
  assert.equal(readFileSync(path.join(state, "active"), "utf8"), beforeActive);
});
