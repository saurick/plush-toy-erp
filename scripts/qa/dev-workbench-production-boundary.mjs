#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const requireFromWeb = createRequire(
  path.resolve(import.meta.dirname, "../../web/package.json"),
);
let cachedBabelParser = null;
let cachedPostcss = null;

function loadBabelParser() {
  if (!cachedBabelParser) cachedBabelParser = requireFromWeb("@babel/parser");
  return cachedBabelParser;
}

function loadPostcss() {
  if (!cachedPostcss) cachedPostcss = requireFromWeb("postcss");
  return cachedPostcss;
}

const textExtensions = new Set([
  ".css",
  ".html",
  ".js",
  ".json",
  ".map",
  ".svg",
  ".txt",
]);

export const productionArtifactForbiddenMarkers = Object.freeze([
  "/__dev",
  "/__dev/quality-gates",
  "__PLUSH_DEV_DATABASE_MIGRATION_RECOVERY_ACTIVE__",
  "plush:dev-runtime-recovery",
  "plush.dev-runtime-status",
  "erp-dev-runtime-recovery",
  "x-plush-dev-recovery-route",
  "dev_runtime_recovery_active",
  "dev-workbench",
  "研发效能工作台",
  "研发控制台",
  "Engineering Delivery Workbench",
  "erp-dev-docs",
  "virtual:plush-workbench-documents",
  "erp-dev-capability",
  "erp-dev-ui-design",
  "erp-design-preview.html",
  "plush-erp-design-preview",
  "erp-dev-erp-design-frame",
  "erp-dev-hub",
  "erp-dev-flow-state",
  "erp-dev-workspace-nav",
  "erp-dev-permission-relationships",
  "erp-dev-quality-gates",
  "erp-dev-ci-guide",
  "erp-dev-ci-timeline",
  "CI/CD 流程与原理",
  "质量门禁",
  "权限关系 / Effective Access",
  "favicon-dev.svg",
  "plush_erp_dev_hub",
  "customer-yoyoosun-private",
  "/Users/",
]);

function listArtifactFiles(rootDir) {
  return readdirSync(rootDir, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(rootDir, entry.name);
    return entry.isDirectory()
      ? listArtifactFiles(absolutePath)
      : [absolutePath];
  });
}

export function scanProductionArtifact(buildDir) {
  const absoluteBuildDir = path.resolve(buildDir);
  const indexPath = path.join(absoluteBuildDir, "index.html");
  if (!existsSync(indexPath) || !statSync(indexPath).isFile()) {
    throw new Error(`production artifact index is missing: ${indexPath}`);
  }

  const textFiles = listArtifactFiles(absoluteBuildDir).filter((file) =>
    textExtensions.has(path.extname(file).toLowerCase()),
  );
  const violations = [];
  for (const file of textFiles) {
    const source = readFileSync(file, "utf8");
    for (const marker of productionArtifactForbiddenMarkers) {
      if (source.includes(marker)) {
        violations.push({
          file: path.relative(absoluteBuildDir, file),
          marker,
        });
      }
    }
  }
  if (violations.length > 0) {
    const detail = violations
      .map(({ file, marker }) => `${file}: ${JSON.stringify(marker)}`)
      .join("\n");
    throw new Error(
      `production artifact contains DEV/private markers:\n${detail}`,
    );
  }

  return Object.freeze({
    buildDir: absoluteBuildDir,
    filesScanned: textFiles.length,
    status: "passed",
  });
}

// 使用真实语法解析器（@babel/parser / postcss）剥离 JS/JSX/CSS 注释，
// 避免手写词法扫描在正则、JSX 文本、模板表达式或 CSS URL 上产生误报与漏报。
export function stripCommentsPreservingStrings(
  source,
  { isCss = false, filename = "" } = {},
) {
  if (isCss) {
    const postcss = loadPostcss();
    const root = postcss.parse(source, filename ? { from: filename } : undefined);
    root.walkComments((comment) => comment.remove());
    return root.toString();
  }

  const babelParser = loadBabelParser();
  const ast = babelParser.parse(source, {
    sourceType: "unambiguous",
    plugins: ["jsx", "importAttributes"],
    ...(filename ? { sourceFilename: filename } : {}),
  });
  const comments = Array.isArray(ast.comments) ? ast.comments : [];
  if (comments.length === 0) return source;

  // 注释起止索引按 UTF-16 code unit 计算，直接按切片拼接保证多字节字符偏移精确。
  const sorted = [...comments].sort((a, b) => a.start - b.start);
  let output = "";
  let cursor = 0;
  for (const comment of sorted) {
    if (comment.start < cursor) continue;
    output += source.slice(cursor, comment.start);
    output += source.slice(comment.start, comment.end).replace(/[^\r\n]/gu, " ");
    cursor = comment.end;
  }
  output += source.slice(cursor);
  return output;
}

export function scanProductionSourceMarkers(
  rootDir,
  { files, allowedMarkersByFile = new Map() } = {},
) {
  const absoluteRoot = path.resolve(rootDir);
  const violations = [];
  for (const relativeFile of files || []) {
    const absoluteFile = path.join(absoluteRoot, relativeFile);
    const source = readFileSync(absoluteFile, "utf8");
    const stripped = stripCommentsPreservingStrings(source, {
      isCss: relativeFile.endsWith(".css"),
      filename: relativeFile,
    });
    const allowed = allowedMarkersByFile.get(relativeFile) || new Set();
    for (const marker of productionArtifactForbiddenMarkers) {
      if (allowed.has(marker)) continue;
      if (stripped.includes(marker)) {
        violations.push({ file: relativeFile, marker });
      }
    }
  }
  return Object.freeze({
    filesScanned: (files || []).length,
    violations: Object.freeze(violations),
  });
}

function parseArgs(argv) {
  let buildDir = path.resolve(import.meta.dirname, "../../web/build");
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] !== "--build-dir") {
      throw new Error(`unknown argument: ${argv[index]}`);
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error("--build-dir requires a path");
    }
    buildDir = path.resolve(value);
    index += 1;
  }
  return { buildDir };
}

const isDirectRun =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  try {
    const result = scanProductionArtifact(
      parseArgs(process.argv.slice(2)).buildDir,
    );
    process.stdout.write(
      `[dev-workbench-production-boundary] status=${result.status} files=${result.filesScanned} build=${result.buildDir}\n`,
    );
  } catch (error) {
    process.stderr.write(
      `[dev-workbench-production-boundary] ${error.message}\n`,
    );
    process.exit(1);
  }
}
