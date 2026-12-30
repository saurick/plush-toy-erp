import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DEFAULT_MAX_GIT_OUTPUT_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MAX_UNTRACKED_FILE_BYTES = 16 * 1024 * 1024;
export const DEFAULT_MAX_UNTRACKED_TOTAL_BYTES = 64 * 1024 * 1024;

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
const REPOSITORY_IDENTITY_KEYS = ["commit", "dirty", "fingerprint"];

export function normalizeRepositoryIdentity(identity) {
  if (!identity || typeof identity !== "object" || Array.isArray(identity)) {
    throw new Error("repository identity is invalid");
  }
  const keys = Object.keys(identity).sort();
  if (
    keys.length !== REPOSITORY_IDENTITY_KEYS.length ||
    keys.some((key, index) => key !== REPOSITORY_IDENTITY_KEYS[index])
  ) {
    throw new Error("repository identity is invalid");
  }
  if (
    typeof identity.commit !== "string" ||
    !/^[a-f0-9]{40,64}$/u.test(identity.commit) ||
    typeof identity.dirty !== "boolean" ||
    typeof identity.fingerprint !== "string" ||
    !/^[a-f0-9]{64}$/u.test(identity.fingerprint)
  ) {
    throw new Error("repository identity is invalid");
  }
  return {
    commit: identity.commit,
    dirty: identity.dirty,
    fingerprint: identity.fingerprint,
  };
}

export function repositoryIdentitiesEqual(left, right) {
  try {
    const normalizedLeft = normalizeRepositoryIdentity(left);
    const normalizedRight = normalizeRepositoryIdentity(right);
    return (
      normalizedLeft.commit === normalizedRight.commit &&
      normalizedLeft.dirty === normalizedRight.dirty &&
      normalizedLeft.fingerprint === normalizedRight.fingerprint
    );
  } catch {
    return false;
  }
}

export function assertRepositoryIdentityEqual(expected, actual) {
  const normalizedExpected = normalizeRepositoryIdentity(expected);
  if (!repositoryIdentitiesEqual(normalizedExpected, actual)) {
    throw new Error("repository identity changed during evidence collection");
  }
  return normalizedExpected;
}

// Consumers can report the failure category without exposing Git output or paths.
export class RepositoryIdentityError extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

function asBuffer(value) {
  return Buffer.isBuffer(value) ? value : Buffer.from(value || "");
}

function updateFrame(hash, label, value) {
  const bytes = asBuffer(value);
  const length = Buffer.alloc(8);
  length.writeBigUInt64BE(BigInt(bytes.length));
  hash.update(Buffer.from(label, "utf8"));
  hash.update(Buffer.from([0]));
  hash.update(length);
  hash.update(bytes);
}

function normalizeUntrackedEntry(entry) {
  const pathBytes = asBuffer(entry?.pathBytes ?? entry?.path);
  const type = String(entry?.type || "");
  const content = asBuffer(entry?.content);
  const mode = entry?.mode;
  if (pathBytes.length === 0 || type !== "file" || !Number.isInteger(mode) || mode < 0 || mode > 0o777) {
    throw new Error("repository identity has an unsupported untracked entry");
  }
  return { pathBytes, type, mode, content };
}

export function buildRepositoryFingerprint({
  commit,
  porcelainBytes = Buffer.alloc(0),
  trackedDiffBytes = Buffer.alloc(0),
  untrackedEntries = [],
}) {
  const normalizedCommit = String(commit || "").trim();
  if (!/^[a-f0-9]{40,64}$/u.test(normalizedCommit)) {
    throw new Error("repository commit must be a full Git object id");
  }
  const entries = untrackedEntries
    .map(normalizeUntrackedEntry)
    .sort((left, right) => Buffer.compare(left.pathBytes, right.pathBytes));
  const hash = createHash("sha256");
  updateFrame(hash, "algorithm", "plush-repository-identity/v3");
  updateFrame(hash, "commit", normalizedCommit);
  updateFrame(hash, "porcelain", porcelainBytes);
  updateFrame(hash, "tracked-head-diff", trackedDiffBytes);
  for (const entry of entries) {
    updateFrame(hash, "untracked-path", entry.pathBytes);
    updateFrame(hash, "untracked-type", entry.type);
    updateFrame(hash, "untracked-mode", String(entry.mode));
    updateFrame(hash, "untracked-content", entry.content);
  }
  return hash.digest("hex");
}

async function gitBytes(projectRoot, args, maxBuffer) {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-c", "diff.autoRefreshIndex=false", ...args],
      {
        cwd: projectRoot,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        encoding: null,
        maxBuffer,
      },
    );
    return asBuffer(stdout);
  } catch (error) {
    const reason = error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "size_limit" : "git_read";
    throw new RepositoryIdentityError(reason, "repository Git snapshot is unavailable");
  }
}

async function readGitSnapshot(projectRoot, maxBuffer) {
  const commitBytes = await gitBytes(
    projectRoot,
    ["rev-parse", "HEAD"],
    maxBuffer,
  );
  const commit = commitBytes.toString("utf8").trim();
  if (!/^[a-f0-9]{40,64}$/u.test(commit)) {
    throw new RepositoryIdentityError("git_read", "repository commit is unavailable");
  }
  const porcelainBytes = await gitBytes(
    projectRoot,
    ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    maxBuffer,
  );
  const trackedDiffBytes = await gitBytes(
    projectRoot,
    ["diff", "--binary", "--no-ext-diff", "HEAD", "--"],
    maxBuffer,
  );
  const untrackedListBytes = await gitBytes(
    projectRoot,
    ["ls-files", "--others", "--exclude-standard", "-z"],
    maxBuffer,
  );
  return { commit, porcelainBytes, trackedDiffBytes, untrackedListBytes };
}

function splitNullTerminated(buffer) {
  const entries = [];
  let start = 0;
  for (let index = 0; index < buffer.length; index += 1) {
    if (buffer[index] !== 0) continue;
    if (index > start) entries.push(buffer.subarray(start, index));
    start = index + 1;
  }
  if (start < buffer.length) entries.push(buffer.subarray(start));
  return entries.sort(Buffer.compare);
}

function decodeRepositoryPath(pathBytes) {
  let relativePath;
  try {
    relativePath = utf8Decoder.decode(pathBytes);
  } catch {
    throw new RepositoryIdentityError("unsupported_entry", "repository identity found a non-UTF-8 untracked path");
  }
  const segments = relativePath.split("/");
  if (
    !relativePath ||
    path.posix.isAbsolute(relativePath) ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new RepositoryIdentityError("unsupported_entry", "repository identity found an unsafe untracked path");
  }
  return relativePath;
}

function statIdentity(stats) {
  return {
    dev: stats.dev,
    ino: stats.ino,
    mode: stats.mode,
    size: stats.size,
    mtimeNs: stats.mtimeNs,
  };
}

function sameStat(left, right) {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.mode === right.mode &&
    left.size === right.size &&
    left.mtimeNs === right.mtimeNs
  );
}

function snapshotChanged() {
  return new RepositoryIdentityError("changed", "repository changed while identity was collected");
}

// Git already listed this path. A missing entry during collection is a
// different snapshot, while access failures cannot be treated as drift.
function untrackedReadFailure(error) {
  if (error instanceof RepositoryIdentityError) throw error;
  if (error.code === "ENOENT" || error.code === "ENOTDIR") throw snapshotChanged();
  throw new RepositoryIdentityError("file_read", "repository untracked file is unavailable");
}

async function readUntrackedFile(projectRoot, pathBytes, maxFileBytes) {
  const relativePath = decodeRepositoryPath(pathBytes);
  const absolutePath = path.join(projectRoot, ...relativePath.split("/"));
  const before = await lstat(absolutePath, { bigint: true });
  if (before.isSymbolicLink()) {
    throw new RepositoryIdentityError("unsupported_entry", "repository identity refuses untracked symbolic links");
  }
  if (!before.isFile()) {
    throw new RepositoryIdentityError(
      "unsupported_entry", "repository identity refuses non-regular untracked entries",
    );
  }
  if (before.size > BigInt(maxFileBytes)) {
    throw new RepositoryIdentityError("size_limit", "repository identity refuses an oversized untracked file");
  }

  const noFollow = constants.O_NOFOLLOW || 0;
  const handle = await open(absolutePath, constants.O_RDONLY | noFollow);
  try {
    const opened = await handle.stat({ bigint: true });
    if (
      !opened.isFile() ||
      !sameStat(statIdentity(before), statIdentity(opened))
    ) {
      throw snapshotChanged();
    }
    const content = await handle.readFile();
    const after = await handle.stat({ bigint: true });
    if (!sameStat(statIdentity(opened), statIdentity(after))) {
      throw snapshotChanged();
    }
    return {
      pathBytes: Buffer.from(pathBytes),
      type: "file",
      mode: Number(after.mode & 0o777n),
      content,
      absolutePath,
      stat: statIdentity(after),
    };
  } finally {
    await handle.close();
  }
}

function sameGitSnapshot(left, right) {
  return (
    left.commit === right.commit &&
    left.porcelainBytes.equals(right.porcelainBytes) &&
    left.trackedDiffBytes.equals(right.trackedDiffBytes) &&
    left.untrackedListBytes.equals(right.untrackedListBytes)
  );
}

// 只有只读展示可以选择短期复用。构建和写入前后的身份检查必须取得独立双快照。
const identityReads = new Map();

export function clearRepositoryIdentityCache(projectRoot) {
  if (projectRoot === undefined) identityReads.clear();
  else identityReads.delete(path.resolve(projectRoot));
}

export function readRepositoryIdentity(projectRoot, options = {}) {
  const { cacheTtlMs = 0 } = options;
  if (!(Number.isSafeInteger(cacheTtlMs) && cacheTtlMs > 0)) {
    return collectRepositoryIdentity(projectRoot, options);
  }
  const root = path.resolve(projectRoot);
  const limits = [
    options.maxGitOutputBytes ?? DEFAULT_MAX_GIT_OUTPUT_BYTES,
    options.maxUntrackedFileBytes ?? DEFAULT_MAX_UNTRACKED_FILE_BYTES,
    options.maxUntrackedTotalBytes ?? DEFAULT_MAX_UNTRACKED_TOTAL_BYTES,
  ];
  if (!limits.every(Number.isSafeInteger)) return collectRepositoryIdentity(root, options);
  const key = limits.join("/");
  const previous = identityReads.get(root);
  if (previous?.key === key &&
      (previous.pending || performance.now() - previous.at < Math.min(cacheTtlMs, previous.ttl))) {
    return previous.promise;
  }
  const entry = { key, pending: true, ttl: cacheTtlMs };
  entry.promise = collectRepositoryIdentity(root, options).then(
    (value) => {
      entry.at = performance.now();
      entry.pending = false;
      return Object.freeze(value);
    },
    (error) => {
      if (identityReads.get(root) === entry) identityReads.delete(root);
      throw error;
    },
  );
  identityReads.set(root, entry);
  return entry.promise;
}

async function collectRepositoryIdentity(
  projectRoot,
  {
    maxGitOutputBytes = DEFAULT_MAX_GIT_OUTPUT_BYTES,
    maxUntrackedFileBytes = DEFAULT_MAX_UNTRACKED_FILE_BYTES,
    maxUntrackedTotalBytes = DEFAULT_MAX_UNTRACKED_TOTAL_BYTES,
  } = {},
) {
  const root = path.resolve(projectRoot);
  const first = await readGitSnapshot(root, maxGitOutputBytes);
  const untrackedEntries = [];
  let untrackedTotalBytes = 0;
  for (const pathBytes of splitNullTerminated(first.untrackedListBytes)) {
    const entry = await readUntrackedFile(
      root,
      pathBytes,
      maxUntrackedFileBytes,
    ).catch(untrackedReadFailure);
    untrackedTotalBytes += entry.pathBytes.length + entry.content.length;
    if (untrackedTotalBytes > maxUntrackedTotalBytes) {
      throw new RepositoryIdentityError(
        "size_limit", "repository identity refuses oversized untracked content",
      );
    }
    untrackedEntries.push(entry);
  }

  const second = await readGitSnapshot(root, maxGitOutputBytes);
  if (!sameGitSnapshot(first, second)) {
    throw snapshotChanged();
  }
  for (const entry of untrackedEntries) {
    const after = await lstat(entry.absolutePath, { bigint: true }).catch(untrackedReadFailure);
    if (!after.isFile() || !sameStat(entry.stat, statIdentity(after))) {
      throw snapshotChanged();
    }
  }

  return {
    commit: first.commit,
    dirty: first.porcelainBytes.length > 0,
    fingerprint: buildRepositoryFingerprint({
      commit: first.commit,
      porcelainBytes: first.porcelainBytes,
      trackedDiffBytes: first.trackedDiffBytes,
      untrackedEntries,
    }),
  };
}
