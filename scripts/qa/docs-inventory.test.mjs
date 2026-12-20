import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  extractMarkdownAnchorIds,
  findBrokenLocalMarkdownLinks,
  markdownLinkTargets,
  slugifyMarkdownHeading,
  stripFencedCode,
} from "./lib/markdown-links.mjs";
import { MARKDOWN_OVERVIEW_MARKER } from "../../web/src/common/components/markdown/anchors.mjs";
import { parseDevDocsDiagram } from "../../web/src/dev-workbench/components/devDocsDiagram.mjs";
import {
  DOCUMENT_INVENTORY_PATH,
  isCoreWorkbenchDocumentPath,
  isWorkbenchDocumentPath,
  listInventoryDocuments,
  listInventoryMarkdownPaths,
  readWorkbenchBookmarks,
} from "../docs/workbench-documents.mjs";

test("Markdown links ignore variable-length fences and preserve following prose", () => {
  const backtick = "`";
  const source = [
    "[before](before.md)",
    backtick.repeat(4) + "markdown",
    backtick.repeat(3),
    "[nested](nested.md)",
    backtick.repeat(3),
    "[still inside](inside.md)",
    backtick.repeat(5),
    "[after](after.md)",
  ].join("\n");
  assert.deepEqual(markdownLinkTargets(source), ["before.md", "after.md"]);
  assert.deepEqual(markdownLinkTargets([
    "~".repeat(5), "[example](hidden.md)", "~".repeat(6), "[after](after.md)",
  ].join("\r\n")), ["after.md"]);
});

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const INVENTORY_PATH = path.join(ROOT_DIR, DOCUMENT_INVENTORY_PATH);
const CURRENT_TRUTH_PATH = path.join(ROOT_DIR, "docs/当前真源与交接顺序.md");

const MAINTAINED_MARKDOWN_PREFIXES = [
  "AGENTS.md",
  "README.md",
  "progress.md",
  ".agents/skills/",
  "config/",
  "deployments/",
  "docs/",
  "scripts/",
  "server/",
  "tools/",
  "web/",
];

const IGNORED_MARKDOWN_PREFIXES = [
  "node_modules/",
  "output/",
  "tmp/",
  "server/bin/",
  "web/node_modules/",
];

function gitList(args) {
  const output = execFileSync("git", args, {
    cwd: ROOT_DIR,
    encoding: "utf8",
  });
  return output.split("\0").filter(Boolean);
}

function isMaintainedMarkdown(file) {
  return (
    MAINTAINED_MARKDOWN_PREFIXES.some(
      (prefix) => file === prefix || file.startsWith(prefix),
    ) &&
    !IGNORED_MARKDOWN_PREFIXES.some(
      (prefix) =>
        file === prefix ||
        file.startsWith(prefix) ||
        file.includes(`/${prefix}`),
    )
  );
}

function collectMarkdownFiles() {
  return [
    ...new Set([
      ...gitList(["ls-files", "-z", "--", "*.md"]),
      ...gitList([
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        "*.md",
      ]),
    ]),
  ]
    .filter(isMaintainedMarkdown)
    .filter((file) => fs.existsSync(path.join(ROOT_DIR, file)))
    .sort();
}

test("document inventory lists maintained Markdown files", () => {
  const inventory = new Set(listInventoryMarkdownPaths(fs.readFileSync(INVENTORY_PATH, "utf8")));
  const markdownFiles = collectMarkdownFiles();
  const missing = markdownFiles.filter((file) => !inventory.has(file));

  assert.deepEqual(
    missing,
    [],
    `docs/文档清单.md missing maintained Markdown paths:\n${missing.join("\n")}`,
  );
  console.log(`docs inventory ok: markdownFiles=${markdownFiles.length}`);
});

test("project Markdown is organized by seven documented responsibilities", () => {
  const topics = [
    "architecture", "business", "customers", "design", "engineering", "manuals", "product",
  ];
  const directories = new Set(
    collectMarkdownFiles()
      .map((file) => /^docs\/([^/]+)\/.+/u.exec(file)?.[1])
      .filter(Boolean),
  );
  assert.deepEqual([...directories].sort(), topics);
  const guide = fs.readFileSync(path.join(ROOT_DIR, "docs/README.md"), "utf8");
  for (const topic of topics.filter((topic) => topic !== "customers")) {
    assert(guide.includes(`(${topic}/README.md)`), `docs/README.md must link to ${topic}`);
  }
  assert(guide.includes("(engineering/新增甲方客户实施流程.md)"));
});

test("document inventory does not retain missing Markdown paths", () => {
  const inventory = fs.readFileSync(INVENTORY_PATH, "utf8");
  const missing = listInventoryMarkdownPaths(inventory).filter(
    (file) => !fs.existsSync(path.join(ROOT_DIR, file)),
  );

  assert.deepEqual(
    missing,
    [],
    `docs/文档清单.md contains missing Markdown paths:\n${missing.join("\n")}`,
  );
});

test("workbench Markdown matches the maintained inventory and keeps controlled material separate", () => {
  const listed = listInventoryMarkdownPaths(fs.readFileSync(INVENTORY_PATH, "utf8"));
  assert.equal(new Set(listed).size, listed.length, "inventory rows must be unique");
  const expected = collectMarkdownFiles().filter(isWorkbenchDocumentPath);
  const admitted = listed.filter(isWorkbenchDocumentPath).sort();
  assert.deepEqual(admitted, expected);
  for (const file of [
    "config/README.md",
    "progress.md",
    "web/src/erp/components/README.md",
    "server/internal/biz/README.md",
    "scripts/qa/native/README.md",
    "tools/plush-erp-mcp/README.md",
    "deployments/yoyoosun/evidence/releases/release-evidence-template.md",
  ]) assert(admitted.includes(file), file);
  for (const file of [
    "docs/customers/example/甲方反馈记录.md",
    "docs/customers/example/raw-source-files/asset.md",
    "deployments/example/env/secrets.required.md",
    "deployments/example/evidence/releases/2026-06-29/report.md",
    "tools/plush-erp-mcp/runtime/README.md",
    "output/qa/run.md",
    "docs/../local.md",
  ]) assert(!isWorkbenchDocumentPath(file), file);
  console.log(`workbench documents ok: admitted=${admitted.length} withheld=${listed.length - admitted.length}`);
});

test("each admitted document opens with a Chinese title, lead and one real overview block", () => {
  const inventory = fs.readFileSync(INVENTORY_PATH, "utf8");
  const admitted = listInventoryDocuments(inventory).filter(({ path, bookmark }) => !bookmark && isWorkbenchDocumentPath(path)).map(({ path }) => path);
  const problems = [];
  for (const file of admitted) {
    const source = fs.readFileSync(path.join(ROOT_DIR, file), "utf8").replaceAll("\r\n", "\n");
    const lines = source.split("\n");
    const prose = stripFencedCode(source).split("\n");
    const titles = prose.flatMap((line, index) => /^#\s+\S/u.test(line) ? [index] : []);
    const markers = prose.flatMap((line, index) => line === MARKDOWN_OVERVIEW_MARKER ? [index] : []);
    const title = titles[0];
    const marker = markers[0];
    if (titles.length !== 1 || !/\p{Script=Han}/u.test(prose[title] ?? "")) problems.push(`${file}: Chinese H1`);
    if (markers.length !== 1 || !(marker > title && marker - title <= 24)) {
      problems.push(`${file}: one overview within the opening 24 lines`);
      continue;
    }
    const intro = prose.slice(title + 1, marker).some((line) =>
      /\p{Script=Han}/u.test(line) && !/^(?:#{1,6}\s|[-+*]\s|\d+\.\s|[<|])/u.test(line.trim())
    );
    if (!intro) problems.push(`${file}: missing reader lead`);

    let first = marker + 1;
    while (first < lines.length && !lines[first].trim()) first += 1;
    const began = lines[first] ?? "";
    const diagram = /^(`{3,}|~{3,})(mermaid|erp-diagram)\s*$/u.exec(began);
    let supported = false;
    if (diagram) {
      const closing = new RegExp(`^${diagram[1][0]}{${diagram[1].length},}\\s*$`, "u");
      const end = lines.findIndex((line, index) => index > first && closing.test(line));
      supported = end > first + 1;
      if (supported && diagram[2] === "erp-diagram") {
        try {
          parseDevDocsDiagram(lines.slice(first + 1, end).join("\n"));
        } catch {
          supported = false;
        }
      }
    }
    if (/^\|.+\|\s*$/u.test(began)) {
      const end = lines.findIndex((line, index) => index > first + 1 && !line.startsWith("|"));
      const rows = lines.slice(first + 2, end === -1 ? lines.length : end);
      supported = /^\|(?:\s*:?-+:?\s*\|)+\s*$/u.test(lines[first + 1] ?? "") &&
        rows.some((row) => row.split(/(?<!\\)\|/u).slice(2, -1).some((cell) =>
          /\p{L}|\p{N}/u.test(cell.trim()) && !/^\[.+\]$/u.test(cell.trim())
        ));
    } else if (/^1\.\s+\S/u.test(began)) {
      supported = prose.slice(first + 1, first + 45).some((line) => /^2\.\s+\S/u.test(line));
    } else if (began === "<!-- dev-docs:cards -->") {
      const cards = lines.slice(first + 2).join("\n").split(/\n\n(?=[^-\s])/u)[0];
      supported = [...cards.matchAll(/^-\s+(?:\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)[ \t]+\S.+/gmu)].length >= 2;
    }
    if (!supported) problems.push(`${file}: overview needs a diagram, useful table, ordered steps or cards`);
  }
  assert.deepEqual(problems, [], `workbench overview contract:\n${problems.join("\n")}`);
  console.log(`workbench document overviews ok: admitted=${admitted.length}`);
});

test("old document bookmarks map to admitted canonical Markdown and preserve source anchors", () => {
  const registered = listInventoryDocuments(fs.readFileSync(INVENTORY_PATH, "utf8")).filter(({ path }) => isWorkbenchDocumentPath(path));
  const destinations = new Set(registered.filter(({ bookmark }) => !bookmark).map(({ path }) => path));
  const core = registered.filter(({ path, bookmark }) => !bookmark && isCoreWorkbenchDocumentPath(path));
  const bookmarks = registered.filter(({ bookmark }) => bookmark);
  assert(core.some(({ path }) => path === "docs/README.md"));
  assert(!core.some(({ path }) => path === "server/docs/api.md"));
  assert(bookmarks.length > 0);
  for (const { path: sourcePath } of bookmarks) {
    const source = fs.readFileSync(path.join(ROOT_DIR, sourcePath), "utf8");
    const anchors = extractMarkdownAnchorIds(source);
    for (const [anchor, href] of Object.entries(readWorkbenchBookmarks(source))) {
      if (anchor) assert(anchors.has(anchor), `${sourcePath}#${anchor}`);
      const [relative, fragment] = href.split("#");
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), relative));
      assert(destinations.has(target), `${sourcePath} points outside the canonical catalog: ${href}`);
      if (fragment) {
        const targetSource = fs.readFileSync(path.join(ROOT_DIR, target), "utf8");
        assert(extractMarkdownAnchorIds(targetSource).has(decodeURIComponent(fragment)), href);
      }
    }
  }
});

test("repository does not retain external reference source documents", () => {
  const maintainedReferenceFiles = [
    ...new Set([
      ...gitList(["ls-files", "-z", "--", "docs/reference/**"]),
      ...gitList([
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        "docs/reference/**",
      ]),
    ]),
  ]
    .filter((file) => fs.existsSync(path.join(ROOT_DIR, file)))
    .sort();

  assert.deepEqual(
    maintainedReferenceFiles,
    [],
    `external reference source documents must stay outside the repository:\n${maintainedReferenceFiles.join("\n")}`,
  );
});

test("active Markdown does not name retired adjacent projects", () => {
  const retiredProjectPattern = /trade[-_ ]erp/iu;
  const matches = [];

  for (const sourceFile of collectMarkdownFiles()) {
    if (sourceFile === "progress.md") {
      continue;
    }
    const lines = fs
      .readFileSync(path.join(ROOT_DIR, sourceFile), "utf8")
      .split(/\r?\n/u);
    lines.forEach((line, index) => {
      if (retiredProjectPattern.test(line)) {
        matches.push(`${sourceFile}:${index + 1}: ${line.trim()}`);
      }
    });
  }

  assert.deepEqual(
    matches,
    [],
    `active Markdown names retired adjacent projects:\n${matches.join("\n")}`,
  );
});

test("maintained Markdown resolves local links", () => {
  const broken = findBrokenLocalMarkdownLinks({
    rootDir: ROOT_DIR,
    sourceFiles: collectMarkdownFiles(),
  });

  assert.deepEqual(
    broken,
    [],
    `maintained Markdown contains broken local links:\n${broken.join("\n")}`,
  );
});

test("Markdown anchor extraction matches the repository viewer contract", () => {
  const anchors = extractMarkdownAnchorIds(`# Title

## 阅读与同步维护 / Reading and Maintenance
## 重复标题
## 重复标题

<a id="stable-explicit-anchor"></a>

## Stable Target

\`\`\`
## fenced heading is not rendered
\`\`\`

~~~
## tilde fenced heading is not rendered
~~~
`);

  assert.equal(
    slugifyMarkdownHeading("销售订单 Excel 辅助录入 / Sales Order Excel Entry"),
    "销售订单-excel-辅助录入--sales-order-excel-entry",
  );
  assert.equal(
    slugifyMarkdownHeading("角色、能力和责任池"),
    "角色能力和责任池",
  );
  assert.deepEqual(
    [...anchors].sort(),
    [
      "stable-explicit-anchor",
      "stable-target",
      "title",
      "重复标题",
      "重复标题-1",
      "阅读与同步维护--reading-and-maintenance",
    ].sort(),
  );
});

test("local Markdown link audit reports a missing section anchor", () => {
  const fixtureRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "plush-doc-links-"),
  );
  try {
    fs.writeFileSync(
      path.join(fixtureRoot, "source.md"),
      "[valid](target.md#existing-section)\n[invalid](target.md#missing-section)\n",
    );
    fs.writeFileSync(
      path.join(fixtureRoot, "target.md"),
      "## Existing Section\n",
    );

    assert.deepEqual(
      findBrokenLocalMarkdownLinks({
        rootDir: fixtureRoot,
        sourceFiles: ["source.md", "target.md"],
      }),
      [
        "source.md -> target.md#missing-section (missing anchor #missing-section)",
      ],
    );
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("current truth stays a compact routing document", () => {
  const source = fs.readFileSync(CURRENT_TRUTH_PATH, "utf8");
  const lineCount = source.split(/\r?\n/u).length;
  const byteCount = Buffer.byteLength(source, "utf8");

  assert(
    lineCount <= 120,
    `docs/当前真源与交接顺序.md must stay at or below 120 lines, got ${lineCount}`,
  );
  assert(
    byteCount <= 20 * 1024,
    `docs/当前真源与交接顺序.md must stay at or below 20 KiB, got ${byteCount} bytes`,
  );

  for (const required of [
    "## 阅读顺序",
    "## 真源层级",
    "## 当前业务边界",
    "## Workflow 与 Fact",
    "## 前端入口",
    "## 测试与发布",
    "产品能力进度台账.md",
    "自动化测试策略.md",
    "server/deploy/README.md",
  ]) {
    assert(
      source.includes(required),
      `current truth missing routing anchor: ${required}`,
    );
  }

  for (const volatileDetail of [
    /customer-trial-133/u,
    /workflow\.task-mutation-result\/v\d+/u,
    /domain_command_compensated_by/u,
    /2026\d{10}_migrate\.sql/u,
    /\d+ 项只读浏览器/u,
  ]) {
    assert.doesNotMatch(
      source,
      volatileDetail,
      `current truth must route to implementation evidence instead of copying ${volatileDetail}`,
    );
  }
});

test("ERP 页面与岗位手册保持同源，每个章节都能从文档定位", async () => {
  const { BUSINESS_HANDBOOK_PAGES } = await import("../../web/src/erp/config/businessUsabilityCatalog.mjs");
  const { businessModuleDefinitions } = await import("../../web/src/erp/config/businessModules.mjs");
  const { extractMarkdownHeadings } = await import("../../web/src/common/components/markdown/anchors.mjs");
  const manual = "docs/manuals/业务使用手册.md";
  assert(isWorkbenchDocumentPath(manual));
  assert(listInventoryMarkdownPaths(fs.readFileSync(INVENTORY_PATH, "utf8")).includes(manual));
  const chapters = extractMarkdownHeadings(fs.readFileSync(path.join(ROOT_DIR, manual), "utf8"), [2]);
  const pages = new Map(BUSINESS_HANDBOOK_PAGES.map((page) => [page.key, page]));
  assert.equal(pages.size, BUSINESS_HANDBOOK_PAGES.length);
  for (const { key, path: route } of businessModuleDefinitions) {
    const page = pages.get(key);
    assert.equal(page?.path, route, key);
    for (const peer of [...page.upstreamPageKeys, ...page.downstreamPageKeys]) assert(pages.has(peer), peer);
  }
  for (const page of pages.values()) {
    assert(page.flowSteps.length, page.key);
    const matches = chapters.filter(({ id, aliases }) => id === page.key || aliases.includes(page.key));
    assert.deepEqual(matches.map((entry) => entry.title), [page.title], page.key);
  }
});
