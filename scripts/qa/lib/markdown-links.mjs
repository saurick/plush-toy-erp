import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import {
  extractMarkdownAnchorIds,
  slugifyMarkdownHeading,
} from "../../../web/src/common/components/markdown/anchors.mjs";

export { extractMarkdownAnchorIds, slugifyMarkdownHeading };

const EXTERNAL_LINK_SCHEMES = new Set([
  "app:",
  "chatgpt-conversation:",
  "data:",
  "http:",
  "https:",
  "mailto:",
  "sandbox:",
  "tel:",
]);

export function stripFencedCode(markdown) {
  let fence = null;
  return markdown.split(/\r?\n/u).map((line) => {
    if (fence) {
      const closing = line.match(/^[\t ]*(`+|~+)[\t ]*$/u);
      if (closing && closing[1][0] === fence[0] && closing[1].length >= fence.length) {
        fence = null;
      }
      return "";
    }
    const opening = line.match(/^[\t ]*(`{3,}|~{3,})(.*)$/u);
    if (opening && (opening[1][0] !== "`" || !opening[2].includes("`"))) {
      fence = opening[1];
      return "";
    }
    return line;
  }).join("\n");
}

export function markdownLinkTargets(markdown) {
  const targets = [];
  const source = stripFencedCode(markdown);
  const linkPattern =
    /!?\[[^\]]*\]\((<[^>]+>|[^\s)]+)(?:\s+["'][^)]*["'])?\)/gu;
  for (const match of source.matchAll(linkPattern)) {
    targets.push(match[1].replace(/^<|>$/gu, ""));
  }
  return targets;
}

export function resolveLocalMarkdownLink({ rootDir, sourceFile, rawTarget }) {
  const target = rawTarget.trim();
  if (!target || target.startsWith("/")) {
    return null;
  }
  try {
    const url = new URL(target);
    if (EXTERNAL_LINK_SCHEMES.has(url.protocol)) {
      return null;
    }
  } catch {
    // Relative repository links are not absolute URLs and are handled below.
  }
  const pathOnly = target.split(/[?#]/u, 1)[0];
  if (!pathOnly) {
    return target.startsWith("#") ? path.resolve(rootDir, sourceFile) : null;
  }
  let decodedPath = pathOnly;
  try {
    decodedPath = decodeURIComponent(pathOnly);
  } catch {
    // Keep the original path so a malformed target is reported as broken.
  }
  return path.resolve(rootDir, path.dirname(sourceFile), decodedPath);
}

function decodedFragment(rawTarget) {
  const hashIndex = rawTarget.indexOf("#");
  if (hashIndex < 0 || hashIndex === rawTarget.length - 1) {
    return "";
  }
  const fragment = rawTarget.slice(hashIndex + 1);
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

function sourceIsIgnored(sourceFile, ignoredPrefixes) {
  return ignoredPrefixes.some(
    (prefix) => sourceFile === prefix || sourceFile.startsWith(prefix),
  );
}

export function findBrokenLocalMarkdownLinks({
  rootDir,
  sourceFiles,
  ignoredPrefixes = [],
  inspectTarget,
  anchorIdsByFile = new Map(),
}) {
  const resolvedRoot = realpathSync(rootDir);
  const broken = [];

  for (const sourceFile of sourceFiles) {
    if (sourceIsIgnored(sourceFile, ignoredPrefixes)) {
      continue;
    }
    const source = path.resolve(resolvedRoot, sourceFile);
    if (!source.startsWith(resolvedRoot + path.sep) || !existsSync(source) || realpathSync(source) !== source) {
      broken.push(`${sourceFile} (invalid source)`);
      continue;
    }
    const markdown = readFileSync(source, "utf8");
    for (const rawTarget of markdownLinkTargets(markdown)) {
      const resolved = resolveLocalMarkdownLink({
        rootDir: resolvedRoot,
        sourceFile,
        rawTarget,
      });
      if (!resolved) {
        continue;
      }
      const relative = path.relative(resolvedRoot, resolved);
      const escapesRoot =
        relative === ".." || relative.startsWith(`..${path.sep}`);
      // The reader may only follow targets admitted to the same document library.
      if (!escapesRoot && inspectTarget && !inspectTarget(relative)) continue;
      if (escapesRoot || !existsSync(resolved) || realpathSync(resolved) !== resolved) {
        broken.push(`${sourceFile} -> ${rawTarget}`);
        continue;
      }

      const fragment = decodedFragment(rawTarget);
      if (fragment && path.extname(resolved).toLowerCase() === ".md") {
        let anchorIds = anchorIdsByFile.get(resolved);
        if (!anchorIds) {
          anchorIds = extractMarkdownAnchorIds(readFileSync(resolved, "utf8"));
          anchorIdsByFile.set(resolved, anchorIds);
        }
        if (!anchorIds.has(fragment)) {
          broken.push(
            `${sourceFile} -> ${rawTarget} (missing anchor #${fragment})`,
          );
        }
      }
    }
  }

  return broken.sort();
}
