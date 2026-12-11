import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { watch } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const server = fileURLToPath(new URL("./server.mjs", import.meta.url));
const snapshotProgram = fileURLToPath(new URL("./snapshot.mjs", import.meta.url));
const viewProgram = fileURLToPath(new URL("./visualization/export.mjs", import.meta.url));

function git(repo, ...args) {
  return execFileSync("git", [
    "-c", "diff.autoRefreshIndex=false", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Snapshot fixture", "-c", "user.email=fixture@example.invalid", ...args,
  ], { cwd: repo, env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: "0" }, stdio: ["ignore", "pipe", "pipe"] });
}

function fixture(context) {
  const temp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "plush-erp-fixture-")));
  const repo = path.join(temp, "plush-toy-erp");
  const state = path.join(temp, "state");
  mkdirSync(repo);
  mkdirSync(state, { mode: 0o700 });
  git(repo, "init", "-q", "-b", "main");
  const write = (relative, text) => {
    const file = path.join(repo, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  context.after(() => {
    const releaseDirectory = (directory) => {
      chmodSync(directory, 0o700);
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) releaseDirectory(path.join(directory, entry.name));
      }
    };
    releaseDirectory(temp);
    rmSync(temp, { recursive: true });
  });
  return { temp, repo, state, write };
}

function runSnapshot(...args) {
  return JSON.parse(execFileSync(process.execPath, [snapshotProgram, ...args], { encoding: "utf8" }));
}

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

async function connect(context, ...args) {
  const client = new Client({ name: "snapshot-check", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [server, ...args], stderr: "inherit" });
  await client.connect(transport);
  context.after(async () => client.close());
  const call = async (name, input) => {
    const result = await client.callTool({ name, arguments: input });
    return { ...JSON.parse(result.content[0].text), isError: result.isError ?? false };
  };
  return { client, call };
}

async function readPages(read) {
  const chunks = [];
  let startLine = 1;
  let startColumn = 1;
  for (let index = 0; index < 20; index++) {
    const page = await read({ startLine, startColumn });
    assert.equal(page.startLine, startLine);
    assert.equal(page.startColumn, startColumn);
    assert.ok(Buffer.byteLength(JSON.stringify(page.text)) - 2 <= 5500);
    chunks.push(page.text);
    if (!page.truncated) return chunks.join("");
    assert.ok(page.nextStartLine > startLine
      || (page.nextStartLine === startLine && page.nextStartColumn > startColumn));
    startLine = page.nextStartLine;
    startColumn = page.nextStartColumn;
  }
  assert.fail("Continuation did not reach the end of the text.");
}

test("the stdio MCP reads only the frozen approved files and exact change layers", { timeout: 30_000 }, async (context) => {
  const { temp, repo, state, write } = fixture(context);
  const fakeKey = "ghp_" + "Ab0cD1eF2gH3iJ4kL5mN6oP7qR8sT9uV0wX1";
  const longLine = "字😀\t".repeat(3000);
  const longSource = `${longLine}\r\nnext line\nfinal line`;
  write("README.md", "unchanged literal [find]\nline two");
  write(".gitignore", "docs/ignored.md\n");
  write(".gitattributes", "docs/restricted export-ignore\n");
  write("docs/unchanged.md", "ordinary unchanged file\n");
  write("docs/visible.md", "before [find]\n");
  write("docs/deleted.md", "ordinary deletion\n");
  write("docs/staged-deleted.md", "ordinary staged deletion\n");
  write("docs/customers/private.md", "private test marker\n");
  write("docs/restricted/hidden.md", "private test marker\n");
  write("docs/legacy-key.md", `historical fake fixture ${fakeKey}\n`);
  write("docs/replaced-dir/hidden.md", "before a directory swap\n");
  write("server/file.local.yaml", "private test marker\n");
  write("server/data.js", Buffer.from([0x61, 0x00, 0x62]));
  write("web/.env.development", "private test marker\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "fixture");

  write("docs/visible.md", "staged [find]\n");
  write("docs/staged-new.md", "ordinary staged addition\n");
  git(repo, "add", "docs/visible.md", "docs/staged-new.md");
  git(repo, "rm", "-q", "docs/staged-deleted.md");
  write("docs/visible.md", "working [find]\n");
  write("docs/新文档.md", "新增文档 [find]\n");
  write("docs/legacy-key.md", "no key in current file\n");
  write("docs/ignored.md", "private test marker\n");
  write("docs/current-key.md", `new fake fixture ${fakeKey}\n`);
  write("web/long.js", longSource);
  rmSync(path.join(repo, "docs/deleted.md"));
  rmSync(path.join(repo, "docs/replaced-dir"), { recursive: true });
  const outside = path.join(temp, "outside");
  mkdirSync(outside);
  writeFileSync(path.join(outside, "hidden.md"), "private test marker\n");
  symlinkSync(outside, path.join(repo, "docs/replaced-dir"));
  symlinkSync(path.join(outside, "hidden.md"), path.join(repo, "docs/symlink.md"));

  const gitStatus = () => git(repo, "status", "--porcelain=v1", "-z");
  const before = gitStatus();
  const index = readFileSync(path.join(repo, ".git/index"));
  const report = runSnapshot("capture", repo, state);
  const { snapshotId } = report;
  assert.equal(report.excluded.exportIgnore, 1);
  assert.equal(report.excluded.nonRegular, 2);
  assert.equal(report.excluded.nonText, 1);
  assert.equal(report.excluded.secretScan, 2);
  assert.equal(lstatSync(report.snapshotPath).mode & 0o777, 0o500);
  assert.throws(() => lstatSync(path.join(state, "active")), { code: "ENOENT" });

  const { client, call } = await connect(context, report.snapshotPath);
  const tools = (await client.listTools()).tools;
  assert.deepEqual(tools.map((tool) => tool.name), [
    "repo_snapshot", "search_source", "read_source", "read_diff",
    "review_change_index", "read_review_evidence", "verify_change_coverage",
  ]);
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint && tool.annotations.openWorldHint === false));
  const first = await call("repo_snapshot", { pathPrefix: "docs", limit: 1 });
  assert.equal(first.snapshotId, snapshotId);
  assert.equal(first.view, "changes");
  assert.equal(first.nextChangeOffset, 1);
  const rest = await call("repo_snapshot", { pathPrefix: "docs", changeOffset: first.nextChangeOffset });
  const changed = [...first.changes, ...rest.changes];
  assert.ok(changed.some((row) => row.path === "docs/visible.md" && row.staged === "modified" && row.working === "modified"));
  assert.ok(changed.some((row) => row.path === "docs/新文档.md" && row.working === "untracked"));
  assert.ok(changed.some((row) => row.path === "docs/staged-new.md" && row.staged === "added"));
  assert.ok(changed.some((row) => row.path === "docs/deleted.md" && row.working === "deleted"));
  assert.ok(changed.some((row) => row.path === "docs/staged-deleted.md" && row.staged === "deleted"));
  assert.ok(changed.every((row) => !/private|ignored|(?:current|legacy)-key|replaced-dir/u.test(row.path)));
  assert.ok(!changed.some((row) => row.path === "docs/unchanged.md"));

  const sourcePage = await call("repo_snapshot", { snapshotId, view: "source", pathPrefix: "docs", limit: 1 });
  assert.equal(sourcePage.view, "source");
  assert.equal(sourcePage.nextSourceOffset, 1);
  assert.equal(sourcePage.sources.length, 1);
  assert.ok(!("changes" in sourcePage) && !("changedPaths" in sourcePage));
  const sourceRest = await call("repo_snapshot", {
    snapshotId, view: "source", pathPrefix: "docs", sourceOffset: sourcePage.nextSourceOffset,
  });
  const listedSources = [...sourcePage.sources, ...sourceRest.sources];
  assert.equal(listedSources.length, sourcePage.filteredSources);
  assert.equal(sourceRest.truncated, false);
  assert.deepEqual(listedSources, ["docs/staged-new.md", "docs/unchanged.md", "docs/visible.md", "docs/新文档.md"]);
  const unmodified = await call("read_source", { snapshotId, files: [{ path: "docs/unchanged.md" }] });
  assert.equal(unmodified.files[0].text, "ordinary unchanged file\n");

  write("docs/visible.md", "new live workspace bytes\n");
  const results = await call("search_source", { snapshotId, query: "[find]", limit: 2 });
  assert.equal(results.matches.length, 2);
  assert.equal(results.truncated, true);
  assert.ok(results.matches.every((match) => match.line === 1 && match.snippet.includes("[find]")));
  const literal = await call("search_source", { snapshotId, query: "private test marker" });
  assert.deepEqual(literal.matches, []);

  const batch = await call("read_source", { snapshotId, files: [
    { path: "README.md", startLine: 2, endLine: 2 },
    { path: "docs/visible.md" }, { path: "docs/customers/private.md" }, { path: "docs/legacy-key.md" },
  ] });
  assert.equal(batch.files[0].text, "line two");
  assert.equal(batch.files[1].text, "working [find]\n");
  assert.ok(batch.files.slice(2).every((file) => file.error === "SOURCE_PATH_UNAVAILABLE"));
  const invalid = await client.callTool({
    name: "read_source", arguments: { snapshotId, files: [{ path: "../outside/hidden.md" }] },
  });
  assert.equal(invalid.isError, true);
  const longInput = await call("read_source", { snapshotId, files: [{ path: "web/long.js" }] });
  assert.equal(longInput.files[0].clippedLine, 1);
  assert.equal(longInput.files[0].nextStartLine, 1);
  assert.ok(longInput.files[0].nextStartColumn > 1);
  assert.ok(Buffer.byteLength(longInput.files[0].text) <= 5500);
  const sourceText = await readPages(async (cursor) => {
    const result = await call("read_source", { snapshotId, files: [{ path: "web/long.js", ...cursor }] });
    return result.files[0];
  });
  assert.equal(sourceText, longSource);
  const newline = await call("read_source", {
    snapshotId, files: [{ path: "web/long.js", startLine: 1, startColumn: Array.from(longLine).length + 1, endLine: 1 }],
  });
  assert.equal(newline.files[0].text, "\r\n");
  const invalidColumn = await call("read_source", { snapshotId, files: [{ path: "README.md", startColumn: 1000 }] });
  assert.equal(invalidColumn.files[0].error, "START_COLUMN_OUT_OF_RANGE");

  const staged = await call("read_diff", { snapshotId, path: "docs/visible.md", layer: "staged" });
  assert.match(staged.text, /-before \[find\][\s\S]+\+staged \[find\]/u);
  const working = await call("read_diff", { snapshotId, path: "docs/visible.md", layer: "working", startLine: 5 });
  assert.equal(working.startLine, 5);
  assert.match(working.text, /-staged \[find\][\s\S]+\+working \[find\]/u);
  const deleted = await call("read_diff", { snapshotId, path: "docs/deleted.md", layer: "working" });
  assert.equal(deleted.status, "deleted");
  assert.match(deleted.text, /-ordinary deletion/u);
  const patchText = await readPages((cursor) => call("read_diff", {
    snapshotId, path: "web/long.js", layer: "working", ...cursor,
  }));
  assert.equal(patchText, readFileSync(path.join(report.snapshotPath, "patch/working/web/long.js"), "utf8"));
  assert.equal((await call("read_diff", { snapshotId, path: "docs/legacy-key.md", layer: "working" })).error,
    "DIFF_PATH_UNAVAILABLE");
  assert.equal((await call("read_source", { snapshotId: "1".repeat(64), files: [{ path: "README.md" }] })).error,
    "SNAPSHOT_MISMATCH");
  assert.deepEqual(gitStatus(), before);
  assert.deepEqual(readFileSync(path.join(repo, ".git/index")), index);
});

test("the review index covers every patch layer and hunk, and rejects gaps or an unreported entry", { timeout: 30_000 }, async (context) => {
  const { repo, state, write } = fixture(context);
  const largeFile = "web/many-hunks.js";
  const largeContent = (value) => Array.from({ length: 1400 }, (_, index) => [
    `${value} ${index}`, ...Array.from({ length: 8 }, (_, line) => `context ${index} ${line}`),
  ].join("\n")).join("\n") + "\n";
  write(largeFile, largeContent("before"));
  write("web/layered.js", "base\n");
  write("docs/deleted.md", "removed\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "fixture");

  const empty = runSnapshot("capture", repo, state);
  const { call: callEmpty } = await connect(context, empty.snapshotPath);
  assert.deepEqual((await callEmpty("review_change_index", {})).totals, { files: 0, patches: 0, hunks: 0, groups: 0 });
  assert.equal((await callEmpty("verify_change_coverage", {
    snapshotId: empty.snapshotId, pages: [], summaries: [],
  })).complete, true);

  write("web/layered.js", "staged\n");
  git(repo, "add", "web/layered.js");
  write("web/layered.js", "working\n");
  write(largeFile, largeContent("after"));
  write("web/preview.html", "<script src=\"./preview.js\"></script>\n");
  rmSync(path.join(repo, "docs/deleted.md"));

  const { snapshotId, snapshotPath } = runSnapshot("capture", repo, state);
  const { call } = await connect(context, snapshotPath);
  const overview = await call("review_change_index", { snapshotId });
  assert.deepEqual(overview.totals, { files: 4, patches: 5, hunks: 1404, groups: 1 });
  assert(overview.pageCount > 1);
  assert.equal((await call("review_change_index", { page: 1 })).error, "SNAPSHOT_ID_REQUIRED");
  const pages = [];
  for (let page = 1; page <= overview.pageCount; page++) {
    pages.push(await call("review_change_index", { snapshotId, page }));
  }
  const records = pages.flatMap((page) => page.sections.flatMap(({ directory, records }) => records.map((entry) => {
    const [file, layer, status, hunkOffset, hunks, cue, entryCandidate] = entry;
    return { path: directory === "." ? file : `${directory}/${file}`, layer, status, hunkOffset, hunks, cue, entryCandidate };
  })));
  assert.equal(records.filter((record) => record.path === largeFile).flatMap((record) => record.hunks).length, 1400);
  assert.deepEqual(records.filter((record) => record.path === "web/layered.js").map((record) => record.layer), ["staged", "working"]);
  assert(records.some((record) => record.path === "web/preview.html" && record.entryCandidate));
  const receipts = pages.map(({ page, receipt }) => ({ page, receipt }));
  const report = { snapshotId, pages: receipts, summaries: [{
    directory: ".", summary: "修改两层文件和分段补丁，添加预览入口，删除旧文档。", evidencePaths: ["web/preview.html"],
  }] };
  const verified = await call("verify_change_coverage", report);
  assert.equal(verified.complete, true);
  assert.deepEqual(verified.indexedCoverage, overview.totals);

  const missing = await call("verify_change_coverage", { ...report, pages: receipts.slice(1) });
  assert.equal(missing.complete, false);
  assert.deepEqual(missing.missingPages, [1]);
  assert(missing.indexedCoverage.hunks < overview.totals.hunks);
  const forged = await call("verify_change_coverage", { ...report, pages: [
    { page: 1, receipt: "0".repeat(64) }, ...receipts.slice(1),
  ] });
  assert.deepEqual(forged.invalidPages, [1]);
  const noSummary = await call("verify_change_coverage", { ...report, summaries: [] });
  assert.equal(noSummary.complete, false);
  assert.deepEqual(noSummary.missingGroups, ["."]);
  const noEntry = await call("verify_change_coverage", { ...report, summaries: [{
    ...report.summaries[0], evidencePaths: ["web/layered.js"],
  }] });
  assert.equal(noEntry.complete, false);
  assert.deepEqual(noEntry.missingEntryCandidates, ["web/preview.html"]);
  const batch = await call("read_review_evidence", { snapshotId, items: [
    { kind: "diff", path: "web/layered.js", layer: "staged" },
    { kind: "diff", path: "web/layered.js", layer: "working" },
    { kind: "source", path: "web/preview.html" },
  ] });
  assert.match(batch.items[0].text, /\+staged/);
  assert.match(batch.items[1].text, /\+working/);
  assert.match(batch.items[2].text, /preview\.js/);
});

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
