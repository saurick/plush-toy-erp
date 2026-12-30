import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  collectGitChangedFiles,
  gitDiffFiles,
  normalizeHistoryRange,
  resolveDefaultRange,
  runGit,
  validateGitRange,
} from "./lib/git-range.mjs";

const NPM_CONFIG_FILES = [
  ".npmrc",
  ".npmrc.local",
  ".yarnrc.yml",
  "web/.npmrc",
  "web/.npmrc.local",
  "web/.yarnrc.yml",
];
const GITLEAKS_CONFIG_FILE = ".gitleaks.toml";

const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "build",
  "dist",
  "output",
  "tmp",
  "coverage",
  "bin",
]);

function commandExists(command) {
  const result = spawnSync(command, ["version"], {
    encoding: "utf8",
    stdio: "ignore",
  });
  return !result.error && result.status === 0;
}

function isRepositoryRoot(root) {
  try {
    return (
      realpathSync(runGit(root, ["rev-parse", "--show-toplevel"]).trim()) ===
      realpathSync(root)
    );
  } catch {
    return false;
  }
}

function assertSafeRelativePath(file) {
  if (!file || path.isAbsolute(file) || file.split(/[\\/]/u).includes("..")) {
    throw new Error(`[qa:secrets] unsafe candidate path: ${file}`);
  }
}

function walkPackageFiles(root) {
  const files = [];
  const visit = (current, relativeBase = "") => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const relativePath = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRECTORIES.has(entry.name)) continue;
        visit(path.join(current, entry.name), relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  };
  visit(root);
  return files;
}

const INDEX_LIST_CHUNK_SIZE = 400;
const CAT_FILE_BATCH_MAX_BYTES = 32 * 1024 * 1024;
const STAGED_BLOB_MODES = new Set(["100644", "100755", "120000"]);

function runGitBatch(root, args, { input = null, maxBuffer = 64 * 1024 * 1024 } = {}) {
  const result = spawnSync(
    "git",
    [
      "--literal-pathspecs",
      "--no-optional-locks",
      "-c",
      "diff.autoRefreshIndex=false",
      ...args,
    ],
    {
      cwd: root,
      input,
      encoding: null,
      maxBuffer,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  if (result.error) {
    throw new Error(`[qa:secrets] git ${args[0]} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = result.stderr.toString("utf8").trim().split("\n")[0] || `exit ${result.status}`;
    throw new Error(`[qa:secrets] git ${args[0]} failed: ${detail}`);
  }
  return result.stdout;
}

function assertNoUnmergedStagedEntries(root) {
  const stdout = runGitBatch(root, ["ls-files", "--unmerged", "-z"]);
  if (stdout.length === 0) return;
  const end = stdout.indexOf(0);
  const firstRecord = (end === -1 ? stdout : stdout.subarray(0, end)).toString("utf8");
  const tabIndex = firstRecord.indexOf("\t");
  const filePath = tabIndex === -1 ? firstRecord : firstRecord.slice(tabIndex + 1);
  throw new Error(`[qa:secrets] unmerged staged entry is not allowed: ${filePath || "unknown"}`);
}

function listStagedBlobEntries(root, files, { allowMissing = false } = {}) {
  const uniqueFiles = [...new Set(files)];
  const entries = new Map();
  for (let start = 0; start < uniqueFiles.length; start += INDEX_LIST_CHUNK_SIZE) {
    const chunk = uniqueFiles.slice(start, start + INDEX_LIST_CHUNK_SIZE);
    const stdout = runGitBatch(root, ["ls-files", "--stage", "-z", "--", ...chunk]);
    let offset = 0;
    while (offset < stdout.length) {
      const end = stdout.indexOf(0, offset);
      const recordEnd = end === -1 ? stdout.length : end;
      if (recordEnd > offset) {
        const record = stdout.subarray(offset, recordEnd).toString("utf8");
        const tabIndex = record.indexOf("\t");
        if (tabIndex === -1) {
          throw new Error("[qa:secrets] malformed ls-files --stage record");
        }
        const [mode, sha, stage] = record.slice(0, tabIndex).split(" ");
        const filePath = record.slice(tabIndex + 1);
        if (stage !== "0") {
          throw new Error(`[qa:secrets] unmerged staged entry is not allowed: ${filePath}`);
        }
        if (!STAGED_BLOB_MODES.has(mode)) {
          throw new Error(`[qa:secrets] unsupported staged entry mode (${mode}): ${filePath}`);
        }
        if (!/^[0-9a-f]{40,64}$/u.test(sha)) {
          throw new Error(`[qa:secrets] invalid staged object sha: ${filePath}`);
        }
        if (entries.has(filePath)) {
          throw new Error(`[qa:secrets] duplicate staged index entry: ${filePath}`);
        }
        entries.set(filePath, { mode, sha });
      }
      if (end === -1) break;
      offset = end + 1;
    }
  }
  if (!allowMissing) {
    for (const file of uniqueFiles) {
      if (!entries.has(file)) {
        throw new Error(`[qa:secrets] missing staged index entry: ${file}`);
      }
    }
  }
  return entries;
}

function readStagedBlobSizes(root, shas) {
  const sizes = new Map();
  if (shas.length === 0) return sizes;
  const stdout = runGitBatch(
    root,
    ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
    { input: `${shas.join("\n")}\n` },
  ).toString("utf8");
  for (const line of stdout.split("\n")) {
    if (!line) continue;
    const parts = line.split(" ");
    if (parts.length !== 3 || parts[1] !== "blob") {
      throw new Error(`[qa:secrets] unexpected staged object metadata: ${parts[0] || "unknown"}`);
    }
    const size = Number(parts[2]);
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new Error(`[qa:secrets] invalid staged object size for ${parts[0]}`);
    }
    sizes.set(parts[0], size);
  }
  for (const sha of shas) {
    if (!sizes.has(sha)) {
      throw new Error(`[qa:secrets] missing staged blob metadata: ${sha}`);
    }
  }
  return sizes;
}

function streamStagedBlobToFiles(root, tempRoot, sha, expectedSize, files, materializedSet) {
  const [firstFile, ...duplicateFiles] = files;
  const firstTarget = path.join(tempRoot, firstFile);
  mkdirSync(path.dirname(firstTarget), { recursive: true });
  const fd = openSync(firstTarget, "w");
  let result;
  try {
    result = spawnSync(
      "git",
      [
        "--literal-pathspecs",
        "--no-optional-locks",
        "-c",
        "diff.autoRefreshIndex=false",
        "cat-file",
        "blob",
        sha,
      ],
      {
        cwd: root,
        stdio: ["ignore", fd, "pipe"],
      },
    );
  } finally {
    closeSync(fd);
  }
  if (result.error) {
    throw new Error(`[qa:secrets] git cat-file blob failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = result.stderr?.toString("utf8").trim().split("\n")[0] || `exit ${result.status}`;
    throw new Error(`[qa:secrets] git cat-file blob failed: ${detail}`);
  }
  if (statSync(firstTarget).size !== expectedSize) {
    throw new Error(`[qa:secrets] streamed staged blob size mismatch for ${sha}`);
  }
  materializedSet.add(firstFile);
  for (const file of duplicateFiles) {
    const target = path.join(tempRoot, file);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(firstTarget, target);
    materializedSet.add(file);
  }
}

export function writeStagedBlobsInBatches(
  root,
  tempRoot,
  stagedEntries,
  files,
  { batchMaxBytes = CAT_FILE_BATCH_MAX_BYTES } = {},
) {
  const filesBySha = new Map();
  for (const file of files) {
    const entry = stagedEntries.get(file);
    if (!entry) {
      throw new Error(`[qa:secrets] missing staged index entry: ${file}`);
    }
    const group = filesBySha.get(entry.sha);
    if (group) group.push(file);
    else filesBySha.set(entry.sha, [file]);
  }
  const uniqueShas = [...filesBySha.keys()];
  if (uniqueShas.length === 0) return [];

  const sizes = readStagedBlobSizes(root, uniqueShas);
  const batches = [];
  const oversizedShas = [];
  let currentBatch = [];
  let currentBytes = 0;

  for (const sha of uniqueShas) {
    const size = sizes.get(sha);
    const framedBytes = size + 128;
    // 超过单批上限的大对象直接流式落盘，避免在内存中一次性缓冲超大 blob。
    if (framedBytes > batchMaxBytes) {
      oversizedShas.push(sha);
      continue;
    }
    if (currentBatch.length > 0 && currentBytes + framedBytes > batchMaxBytes) {
      batches.push({ shas: currentBatch, bytes: currentBytes });
      currentBatch = [];
      currentBytes = 0;
    }
    currentBatch.push(sha);
    currentBytes += framedBytes;
  }
  if (currentBatch.length > 0) {
    batches.push({ shas: currentBatch, bytes: currentBytes });
  }

  const materializedSet = new Set();
  for (const sha of oversizedShas) {
    streamStagedBlobToFiles(
      root,
      tempRoot,
      sha,
      sizes.get(sha),
      filesBySha.get(sha),
      materializedSet,
    );
  }

  for (const batch of batches) {
    const stdout = runGitBatch(root, ["cat-file", "--batch"], {
      input: `${batch.shas.join("\n")}\n`,
      maxBuffer: batchMaxBytes + 4 * 1024 * 1024,
    });
    let offset = 0;
    for (const expectedSha of batch.shas) {
      const headerEnd = stdout.indexOf(0x0a, offset);
      if (headerEnd === -1) {
        throw new Error(`[qa:secrets] truncated cat-file header for ${expectedSha}`);
      }
      const header = stdout.subarray(offset, headerEnd).toString("utf8");
      const [sha, type, sizeText] = header.split(" ");
      const size = Number(sizeText);
      if (sha !== expectedSha || type !== "blob" || !Number.isSafeInteger(size) || size < 0) {
        throw new Error(`[qa:secrets] unexpected cat-file batch header for ${expectedSha}`);
      }
      const contentStart = headerEnd + 1;
      const contentEnd = contentStart + size;
      if (contentEnd >= stdout.length || stdout[contentEnd] !== 0x0a) {
        throw new Error(`[qa:secrets] truncated cat-file payload for ${expectedSha}`);
      }
      const content = stdout.subarray(contentStart, contentEnd);
      for (const file of filesBySha.get(expectedSha)) {
        const target = path.join(tempRoot, file);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, content);
        materializedSet.add(file);
      }
      offset = contentEnd + 1;
    }
    if (offset !== stdout.length) {
      throw new Error("[qa:secrets] unexpected trailing bytes in cat-file batch stream");
    }
  }

  if (materializedSet.size !== files.length) {
    throw new Error(
      `[qa:secrets] staged candidate count mismatch: expected=${files.length} materialized=${materializedSet.size}`,
    );
  }
  return files.filter((file) => materializedSet.has(file));
}

function collectCandidateFiles({ root, mode, range }) {
  if (mode === "package") return walkPackageFiles(root);
  if (mode === "staged") {
    assertNoUnmergedStagedEntries(root);
    const files = gitDiffFiles(root, ["--cached", "--diff-filter=ACMTU"]);
    const alwaysChecked = listStagedBlobEntries(
      root,
      [...NPM_CONFIG_FILES, GITLEAKS_CONFIG_FILE],
      { allowMissing: true },
    );
    for (const file of alwaysChecked.keys()) {
      files.push(file);
    }
    return [...new Set(files)].sort();
  }

  const files = collectGitChangedFiles({
    root,
    range,
    includeWorktree: true,
    includeStaged: true,
    diffFilter: "ACMT",
  });
  for (const file of NPM_CONFIG_FILES) {
    if (existsSync(path.join(root, file))) files.push(file);
  }
  if (existsSync(path.join(root, GITLEAKS_CONFIG_FILE))) {
    files.push(GITLEAKS_CONFIG_FILE);
  }
  return [...new Set(files)].sort();
}

function readWorktreeCandidate(root, file) {
  const target = path.join(root, file);
  if (!existsSync(target) || !statSync(target).isFile()) return null;
  return readFileSync(target);
}

// Ignored local package-manager settings can change even at a clean HEAD.
export function rangeSecretsInputDigest(root, range) {
  const files = collectCandidateFiles({ root, mode: "range", range });
  const hash = createHash("sha256");
  for (const file of new Set([...files, ".gitleaksignore"])) {
    assertSafeRelativePath(file);
    const content = readWorktreeCandidate(root, file);
    const digest = content === null ? null : createHash("sha256").update(content).digest("hex");
    hash.update(JSON.stringify([file, digest]));
  }
  return hash.digest("hex");
}

function materializeCandidates(root, mode, files) {
  for (const file of files) {
    assertSafeRelativePath(file);
  }
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "plush-secrets-"));
  const materialized = [];
  try {
    if (mode === "staged") {
      if (files.length === 0) return { tempRoot, files: [] };
      const stagedEntries = listStagedBlobEntries(root, files, { allowMissing: false });
      const written = writeStagedBlobsInBatches(root, tempRoot, stagedEntries, files);
      return { tempRoot, files: written };
    }

    for (const file of files) {
      const content = readWorktreeCandidate(root, file);
      if (content === null) continue;
      const target = path.join(tempRoot, file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
      materialized.push(file);
    }
    return { tempRoot, files: materialized };
  } catch (error) {
    rmSync(tempRoot, { recursive: true, force: true });
    throw error;
  }
}

function extractConfiguredToken(line) {
  const match = line.match(/(?:_authToken\s*=|npmAuthToken\s*:)(.*)$/u);
  if (!match) return "";
  return match[1].trim().replace(/^["'`]|["'`]$/gu, "");
}

function isTokenPlaceholder(value) {
  return (
    !value ||
    /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/u.test(value) ||
    /^<[^>]+>$/u.test(value)
  );
}

function findNpmTokenHits(tempRoot, files) {
  const hits = [];
  for (const file of files.filter((candidate) => NPM_CONFIG_FILES.some((name) => candidate.endsWith(name)))) {
    const content = readFileSync(path.join(tempRoot, file), "utf8");
    content.split("\n").forEach((line, index) => {
      const value = extractConfiguredToken(line);
      if (value && !isTokenPlaceholder(value)) hits.push(`${file}:${index + 1}`);
    });
  }
  return hits;
}

function runGitleaks(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: "ignore",
    timeout: 120_000,
  });
  if (result.error) {
    throw new Error(`[qa:secrets] gitleaks execution failed: ${result.error.message}`);
  }
  return result.status === 0;
}

export function scanSecrets({
  root,
  mode = "range",
  range = "",
  strict = false,
  gitleaksCommand = "gitleaks",
} = {}) {
  if (!root) throw new Error("[qa:secrets] root is required");
  if (!new Set(["staged", "range", "package"]).has(mode)) {
    throw new Error(`[qa:secrets] unsupported mode: ${mode}`);
  }

  const inGitRepository = isRepositoryRoot(root);
  if (mode !== "package" && !inGitRepository) {
    throw new Error(`[qa:secrets] ${mode} mode requires the project Git repository`);
  }
  if (mode === "package" && range) {
    throw new Error("[qa:secrets] package mode does not accept a Git range");
  }

  let effectiveRange = range;
  let historyRange = "";
  if (mode === "range") {
    effectiveRange ||= resolveDefaultRange(root);
    if (effectiveRange) {
      validateGitRange(root, effectiveRange);
      historyRange = normalizeHistoryRange(root, effectiveRange);
    }
  }

  const hasGitleaks = commandExists(gitleaksCommand);
  if (!hasGitleaks && strict) {
    return { ok: false, reason: "missing-gitleaks", mode, range: effectiveRange };
  }

  if (hasGitleaks && historyRange) {
    const configPath = path.join(root, GITLEAKS_CONFIG_FILE);
    const clean = runGitleaks(
      gitleaksCommand,
      [
        "git",
        ...(existsSync(configPath) ? ["--config", configPath] : []),
        "--log-opts",
        historyRange,
        "--no-banner",
        "--redact",
        root,
      ],
      root,
    );
    if (!clean) return { ok: false, reason: "history-leak", mode, range: effectiveRange };
  }

  const candidates = collectCandidateFiles({ root, mode, range: effectiveRange });
  const materialized = materializeCandidates(root, mode, candidates);
  try {
    const npmTokenHits = findNpmTokenHits(materialized.tempRoot, materialized.files);
    if (npmTokenHits.length > 0) {
      return { ok: false, reason: "npm-token", files: npmTokenHits, mode, range: effectiveRange };
    }

    if (hasGitleaks && materialized.files.length > 0) {
      const materializedConfig = path.join(
        materialized.tempRoot,
        GITLEAKS_CONFIG_FILE,
      );
      const clean = runGitleaks(
        gitleaksCommand,
        [
          "detect",
          ...(existsSync(materializedConfig)
            ? ["--config", materializedConfig]
            : []),
          "--no-git",
          "--source",
          materialized.tempRoot,
          "--no-banner",
          "--redact",
        ],
        root,
      );
      if (!clean) return { ok: false, reason: "content-leak", mode, range: effectiveRange };
    }

    return {
      ok: true,
      mode,
      range: effectiveRange,
      scannedFiles: materialized.files.length,
      gitleaks: hasGitleaks,
    };
  } finally {
    rmSync(materialized.tempRoot, { recursive: true, force: true });
  }
}

function printHelp() {
  console.log(`用法:
  bash scripts/qa/secrets.sh

模式:
  staged   扫描 index 内容（SECRETS_STAGED_ONLY=1）
  range    扫描 revision range 的 commits/blobs 与当前变更（默认）
  package  非 Git 源码包内容扫描

环境变量:
  SKIP_SECRETS_SCAN=1
  SECRETS_STRICT=1
  SECRETS_STAGED_ONLY=1
  QA_BASE_RANGE=origin/main...HEAD
`);
}

function main() {
  if (process.argv.slice(2).some((arg) => arg === "-h" || arg === "--help")) {
    printHelp();
    return;
  }
  if (process.argv.length > 2) {
    throw new Error(`[qa:secrets] unsupported arguments: ${process.argv.slice(2).join(" ")}`);
  }
  if (process.env.SKIP_SECRETS_SCAN === "1") {
    console.log("[qa:secrets] SKIP_SECRETS_SCAN=1，跳过");
    return;
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const inGitRepository = isRepositoryRoot(root);
  const mode = !inGitRepository
    ? "package"
    : process.env.SECRETS_STAGED_ONLY === "1"
      ? "staged"
      : "range";
  if (!inGitRepository && process.env.QA_BASE_RANGE) {
    throw new Error("[qa:secrets] 非 Git 源码包不支持 QA_BASE_RANGE");
  }
  const result = scanSecrets({
    root,
    mode,
    range: process.env.QA_BASE_RANGE || "",
    strict: process.env.SECRETS_STRICT === "1",
  });

  if (!result.ok) {
    const messages = {
      "missing-gitleaks": "SECRETS_STRICT=1 且缺少 gitleaks",
      "history-leak": "提交历史中检测到疑似密钥泄露",
      "content-leak": "待提交或待外发内容中检测到疑似密钥泄露",
      "npm-token": "检测到 npm registry token 明文配置",
    };
    console.error(`[qa:secrets] ${messages[result.reason] || result.reason}`);
    for (const file of result.files || []) console.error(`  - ${file}`);
    process.exitCode = 1;
    return;
  }
  if (!result.gitleaks) {
    console.log(`[qa:secrets] npm token 检查通过；跳过 gitleaks（mode=${result.mode}）`);
  } else {
    console.log(`[qa:secrets] 通过（mode=${result.mode}, files=${result.scannedFiles}）`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
