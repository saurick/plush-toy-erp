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
import { inspectLibrary } from "../docs/check-document-sync.mjs";
import {
  checkReview,
  createDocumentInspector,
  generatorFingerprint,
  publicDocumentStatus,
  readVerification,
  SYNC_RECEIPT,
} from "../docs/document-sync.mjs";
import {
  DOCUMENT_INVENTORY_PATH,
  isCoreWorkbenchDocumentPath,
  isWorkbenchDocumentPath,
  listInventoryDocuments,
  listInventoryMarkdownPaths,
  mergedDocumentTargets,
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

test("project Markdown is organized by six documented responsibilities", () => {
  const topics = [
    "architecture", "business", "customers", "design", "engineering", "manuals",
  ];
  const directories = new Set(
    collectMarkdownFiles()
      .map((file) => /^docs\/([^/]+)\/.+/u.exec(file)?.[1])
      .filter(Boolean),
  );
  assert.deepEqual([...directories].sort(), topics);
  const guide = fs.readFileSync(path.join(ROOT_DIR, "docs/README.md"), "utf8");
  const entries = [
    "architecture/README.md", "business/页面来源生成入口规则.md", "customers/README.md",
    "design/ui-design/交互设计说明.md", "engineering/模块实施治理.md",
    "manuals/业务使用手册.md",
  ];
  assert.deepEqual(entries.map((file) => file.split("/")[0]), topics);
  const links = new Set(markdownLinkTargets(guide));
  // 客户资料只在完整仓库可读，公开源码包必须能独立打开实施流程。
  assert(guide.includes("`docs/customers/README.md`"));
  assert(![...links].some((target) => target.startsWith("customers/")));
  for (const entry of entries.map((file) =>
    file === "customers/README.md" ? "engineering/部署约定.md#customer-onboarding" : file
  )) {
    assert(links.has(entry), "docs/README.md must link to " + entry);
  }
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

test("文档核对覆盖全部准入正文，确定失效阻断，关联变化单列复核", () => {
  const entries = inspectLibrary(ROOT_DIR);
  const docs = listInventoryDocuments(fs.readFileSync(INVENTORY_PATH, "utf8"));
  assert.deepEqual(entries.map((e) => e.file), docs.filter((e) => !e.bookmark && isWorkbenchDocumentPath(e.path)).map((e) => e.path));
  assert.deepEqual(entries.filter((e) => e.state === "blocked"), []);
  assert.equal(entries.find((e) => e.file === "server/docs/api.md").kind, "mixed");
  assert.equal(entries.find((e) => e.file === "docs/manuals/业务使用手册.md").kind, "generated");
  assert.equal(entries.find((e) => e.file === "server/docs/database/README.md").state, "unverified");
  assert.ok(entries.some((e) => e.kind === "authored" && e.state === "unbound"));
  for (const row of entries.filter((e) => e.state === "review")) {
    console.log("人工复核", row.file, row.heading || row.reason);
  }
});

function syncFixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "plush-doc-sync-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (file, source) => {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, source);
    return dest;
  };
  return { root, put };
}

test("章节内容和关联实现按内容核对，改时间或无关章节不能替代复核", (t) => {
  const { root, put } = syncFixture(t);
  const key = "server/internal/biz/item.go";
  const file = put(key, "package biz");
  const source = '# 说明\n<a id="intro"></a>\n## 正文\n需要审批\n## 附记\n无';
  const contract = { anchor: "intro", sources: [key] };
  const inspect = (text = source) => checkReview(root, text, contract);
  assert.equal(inspect().state, "review");
  contract.reviewed = inspect().fingerprint;
  assert.equal(inspect().state, "unchanged");
  const second = "server/internal/biz/another.go";
  put(second, "package biz");
  const forSources = (sources) => checkReview(root, source, { ...contract, sources }).fingerprint;
  assert.equal(forSources([key, second, key]), forSources([second, key]));
  assert.equal(inspect(source.replace("审批", "核对")).state, "review");
  assert.equal(inspect(source.replace("附记", "参考")).state, "unchanged");
  assert.equal(inspect(source.replace("intro", "other")).state, "blocked");
  const time = fs.statSync(file).mtime;
  put(key, "package dev");
  fs.utimesSync(file, time, time);
  assert.equal(inspect().state, "review");
  fs.unlinkSync(file);
  assert.equal(inspect().state, "blocked");
  fs.symlinkSync(put("private/stub.go", "package biz"), file);
  assert.equal(inspect().state, "blocked");
  fs.unlinkSync(file);
  put(key, "package biz");
  assert.equal(inspect().state, "unchanged");
  assert.equal(JSON.stringify(publicDocumentStatus(inspect())).includes("item.go"), false);
});

test("文档只读准入正文与真实代码链接，忽略示例，缺章、删文件或链接替身不得报一致", (t) => {
  const { root, put } = syncFixture(t);
  const doc = "docs/guide.md";
  const next = "docs/next.md";
  const approved = new Set([doc, next]);
  const inspect = (src) => {
    put(doc, src);
    return createDocumentInspector({ root, approved })(doc, src);
  };
  const src = "# 使用\n[去向](next.md#入口)";
  const target = put(next, "# 入口");
  assert.equal(inspect(src).state, "unbound");
  assert.equal(inspect(src + "\n~~~\n[示例](missing.md)\n~~~").state, "unbound");
  const linked = src + "\n[实现](../web/src/demo.jsx)";
  assert.equal(inspect(linked).state, "blocked");
  put("web/src/demo.jsx", "export default 1");
  assert.equal(inspect(linked).state, "review");
  put(next, "# 替换");
  assert.equal(inspect(src).state, "blocked");
  fs.unlinkSync(target);
  assert.equal(inspect(src).state, "blocked");
  fs.symlinkSync(put("private/source.md", "# 入口"), target);
  assert.equal(inspect(src).state, "blocked");
  assert.throws(() => createDocumentInspector({ root, approved })("docs/private/x.md", "# 内容"));
});

test("混合文档只按同版生成区判断，过期和失败回执不能沿用，缺证、篡改及恢复分开处理", (t) => {
  const { root, put } = syncFixture(t);
  const file = "server/docs/api.md";
  const src = "# 接口\n人工解释\n<!-- BEGIN GENERATED RPC FIELD CONTRACTS -->\n字段\n<!-- END GENERATED RPC FIELD CONTRACTS -->";
  put(file, src);
  const go = "server/internal/conf/shape.go";
  put(go, "package conf");
  const verified = { status: "passed", ...generatorFingerprint(root, "api") };
  function inspect(source, proof) {
    put(file, source);
    return createDocumentInspector({ root, approved: new Set([file]), verification: { api: proof } })(file, source);
  }
  assert.equal(inspect(src).state, "unverified");
  assert.equal(inspect(src, verified).state, "verified");
  assert.equal(inspect(src, { ...verified, status: "failed" }).state, "blocked");
  assert.equal(inspect(src.replace("人工解释", "使用条件"), verified).state, "review");
  assert.equal(inspect(src.replace("字段", "旧字段"), verified).state, "blocked");
  assert.equal(inspect(src.replace("BEGIN", "MISSING"), verified).state, "blocked");
  put(go, "package edited");
  assert.equal(inspect(src, verified).state, "review");
  put(go, "package conf");
  assert.equal(inspect(src, verified).state, "verified");
  put(SYNC_RECEIPT, "invalid");
  assert.equal(readVerification(root), null);
  const reader = createDocumentInspector({ root, approved: new Set([file]), verification: { api: verified } });
  assert.equal(reader(file, src + "异版").state, "unverified");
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
  const expectedCore = [...destinations].filter((file) =>
    file === "docs/README.md" ||
    (/^docs\/(?:architecture|business|design|engineering)\//u.test(file) &&
      file !== "docs/engineering/security/个人信息委托处理协议模板.md"),
  );
  assert.deepEqual(core.map(({ path }) => path), expectedCore);
  for (const manual of ["业务使用手册", "管理员与实施手册", "技术维护与运维手册"]) {
    const file = "docs/manuals/" + manual + ".md";
    assert(destinations.has(file) && !isCoreWorkbenchDocumentPath(file), file);
  }
  assert(!isCoreWorkbenchDocumentPath("docs/engineering/security/个人信息委托处理协议模板.md"));
  for (const [oldPath, destination] of Object.entries(mergedDocumentTargets)) {
    const [file, anchor] = destination.split("#");
    assert(!destinations.has(oldPath) && destinations.has(file), oldPath);
    if (anchor) assert(extractMarkdownAnchorIds(fs.readFileSync(path.join(ROOT_DIR, file), "utf8")).has(anchor), destination);
  }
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
    "README.md#capability-evidence",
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
