import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { writeSnapshotView } from "codex-collaboration-mcp/viewer";

// The CLI stays standalone. This optional browser check uses the checkout's Web test tools.
const { chromium } = createRequire(new URL("../../../web/package.json", import.meta.url))("playwright");
const snapshotId = "a".repeat(64);
const directory = "src/" + "long-directory-".repeat(6);
const files = Array.from({ length: 12 }, (_, i) => ({
  path: directory + "/entry-" + i + ".js", source: { bytes: 42, sha256: "c".repeat(64) },
  staged: { status: "added" }, working: { status: "modified" },
}));
files.push({ path: "old.js", working: { status: "deleted" } });
const snapshot = { snapshotId, manifest: { head: "b".repeat(40), capturedAt: "2026-01-01T00:00:00Z", files } };
const group = { directory, files: 12, patches: 24, hunks: 24, newFiles: 12 };
const review = { totals: { groups: 2, files: 13, patches: 25, hunks: 25 }, groups: [group], groupsTruncated: true, pageCount: 2 };
const browser = await chromium.launch({ headless: true, chromiumSandbox: process.platform === "linux" });
const root = mkdtempSync(path.join(tmpdir(), "mcp-browser-"));
const output = path.join(root, "fixture.html");
try {
  writeSnapshotView(snapshot, output, { title: "MCP", review });
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
  page.setDefaultTimeout(4_000);
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined }));
  await page.goto(pathToFileURL(output).href);
  const folder = page.locator("#directory-mobile");
  await folder.selectOption("src");
  await folder.selectOption(directory);
  assert.ok(await folder.evaluate((select) => {
    const group = select.parentElement;
    return select.getBoundingClientRect().right <= group.getBoundingClientRect().right -
      parseFloat(getComputedStyle(group).paddingRight) + 1;
  }));
  await page.click("#page-next");
  await page.selectOption(".quick-layer", "working");
  await page.reload();
  await page.click("#quick-evidence button");
  const query = { name: "read_diff", arguments: { snapshotId, path: files[10].path, layer: "working" } };
  assert.deepEqual(JSON.parse(await page.evaluate(() => getSelection().toString())), query);
  const hint = page.locator("#evidence-content .feedback");
  assert.match(await hint.innerText(), /手动复制/u);
  assert.ok(await hint.evaluate((el) => el.getBoundingClientRect().top >= 0
    && el.nextElementSibling.getBoundingClientRect().top < innerHeight));
  await page.fill("#path-search", "nothing-matches");
  assert.equal(await page.locator("#quick-evidence button, #evidence-content pre").count(), 0);
  await page.fill("#path-search", "entry-11");
  await page.click('[data-view="source"]');
  assert.deepEqual(JSON.parse(await page.locator("#evidence pre").innerText()),
    { name: "read_source", arguments: { snapshotId, files: [{ path: files[11].path }] } });
  await page.click('[data-view="review"]');
  await page.selectOption("#review-page", "2");
  await page.reload();
  assert.match(await page.locator("#review").innerText(), /目录组概览（1 \/ 2）/u);
  assert.deepEqual(JSON.parse(await page.locator("#review pre").innerText()),
    { name: "review_change_index", arguments: { snapshotId, page: 2 } });
  assert.equal(await page.locator(".review-cards article").count(), 1);
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await page.locator(".review-table tbody tr").count(), 1);
  await page.click('[data-view="changes"]');
  assert.equal(await page.locator("#files-body [aria-pressed=true]").getAttribute("data-path"), files[11].path);
  // A late permission denial must not select the query of another file.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: () => new Promise((_, reject) => { window.denyCopy = reject; }),
    } });
  });
  await page.click("#evidence .primary");
  await page.fill("#path-search", "entry-10");
  await page.evaluate(() => window.denyCopy(new Error("denied")));
  assert.equal(await page.locator("#evidence .feedback").innerText(), "");
  assert.equal(await page.evaluate(() => getSelection().toString()), "");
  console.log("快照查看器窄屏与桌面检查通过");
} finally {
  await browser.close();
  rmSync(root, { recursive: true, force: true });
}
