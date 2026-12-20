import assert from "node:assert/strict";
import { lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { sha256 } from "./policy.mjs";
import { isAtlasChecksum } from "./secrets.mjs";
import { connect, fixture, git, runSnapshot } from "./snapshot-fixture.mjs";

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
  assert.equal(first.snapshotKind, "worktree");
  assert.deepEqual(first.tools, tools.map((tool) => tool.name));
  assert.equal((await call("repo_snapshot", { expectedHead: report.head })).headMatches, true);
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
  assert.equal(batch.files[1].sha256, sha256("working [find]\n"));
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
  assert.equal(working.sha256, sha256(readFileSync(path.join(report.snapshotPath, "patch/working/docs/visible.md"))));
  assert.match(working.text, /-staged \[find\][\s\S]+\+working \[find\]/u);
  const deleted = await call("read_diff", { snapshotId, path: "docs/deleted.md", layer: "working" });
  assert.equal(deleted.status, "deleted");
  assert.match(deleted.text, /-ordinary deletion/u);
  const patchText = await readPages((cursor) => call("read_diff", {
    snapshotId, path: "web/long.js", layer: "working", ...cursor,
  }));
  assert.equal(patchText, readFileSync(path.join(report.snapshotPath, "patch/working/web/long.js"), "utf8"));
  const denied = await call("read_diff", { snapshotId, path: "docs/legacy-key.md", layer: "working" });
  assert.equal(denied.error, "DIFF_PATH_UNAVAILABLE");
  assert.equal(denied.isError, true);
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

test("the checksum exception only covers the cited manifest lines and recognized patch layers", (t) => {
  const { repo, write } = fixture(t);
  const file = "server/internal/data/model/migrate/atlas.sum";
  const checksum = "h1:" + "a".repeat(43) + "=";
  const finding = { File: "source/" + file, RuleID: "generic-api-key", StartLine: 1, EndLine: 1 };
  write(finding.File, checksum + "\nnot a checksum");
  write("patch/commit/" + file, "+20261210120000_example.sql " + checksum);
  assert.equal(isAtlasChecksum(repo, finding), true);
  assert.equal(isAtlasChecksum(repo, { ...finding, File: "patch/commit/" + file }), true);
  assert.equal(isAtlasChecksum(repo, { ...finding, File: "patch/other/" + file }), false);
  assert.equal(isAtlasChecksum(repo, { ...finding, File: "source/unrelated.sum" }), false);
  assert.equal(isAtlasChecksum(repo, { ...finding, RuleID: "other" }), false);
  assert.equal(isAtlasChecksum(repo, { ...finding, EndLine: 2 }), false);
  assert.equal(isAtlasChecksum(repo, { ...finding, StartLine: 0 }), false);
  assert.equal(isAtlasChecksum(repo, { ...finding, EndLine: 3 }), false);
});

test("the review index sees both patches when a tracked file becomes a directory", async (t) => {
  const { repo, state, write } = fixture(t);
  write("web/example.js", "old entry\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "initial");
  rmSync(path.join(repo, "web/example.js"));
  write("web/example.js/main.js", "new entry\n");
  git(repo, "add", "--", "web");
  const { snapshotPath, snapshotId } = runSnapshot("capture", repo, state);
  const { call } = await connect(t, snapshotPath);
  const index = await call("review_change_index", { snapshotId });
  assert.equal(index.totals.patches, 2);
  const { items } = await call("read_review_evidence", { snapshotId,
    items: ["web/example.js", "web/example.js/main.js"].map((path) => ({ kind: "diff", layer: "staged", path })),
  });
  assert.match(items[0].text, /-old entry/u);
  assert.match(items[1].text, /\+new entry/u);
});
