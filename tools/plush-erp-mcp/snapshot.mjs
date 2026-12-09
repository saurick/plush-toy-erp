import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readdirSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { checkExportIgnore, cleanEnv, git, gitSha, nullRecords, readGitBlobs, regularGitMode } from "./git-objects.mjs";
import {
  approvedPath, directory, fileStat, layers, loadSnapshot, MAX_FILE_BYTES, MAX_PATCH_BYTES,
  pathWithin, readFrozen, readRegular, SCHEMA_VERSION, sha256, textFile, unchanged,
} from "./policy.mjs";
import { scanDirectory } from "./secrets.mjs";
import { prepareReview, readActive, readReviewIds, recordPinnedReview, settleReview, writeActive } from "./snapshot-pointers.mjs";

const maxSnapshotBytes = 160 * 1024 * 1024;
const legacyScanPolicy = "gitleaks-default-atlas-checksum-v1";
// Revise this identity when the scanning rules or checksum exception change.
const scanPolicy = legacyScanPolicy;

function gitRows(bytes, kind) {
  const rows = new Map();
  for (const row of nullRecords(bytes)) {
    const tab = row.indexOf("\t");
    const fields = row.slice(0, tab).trim().split(/\s+/u);
    const name = row.slice(tab + 1);
    rows.set(name, kind === "index"
      ? { mode: fields[0], oid: fields[1], unmerged: fields[2] !== "0" }
      : { mode: fields[0], oid: fields[2], ...(kind === "head-sized" ? { size: Number(fields[3]) } : {}) });
  }
  return rows;
}

function absent(action) {
  try {
    return action();
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

function gitView(repo) {
  const lock = git(repo, ["rev-parse", "--path-format=absolute", "--git-path", "index.lock"]).toString().trim();
  if (absent(() => lstatSync(lock))) throw new Error("The Git index is currently locked. Retry after the writer exits.");
  const head = git(repo, ["rev-parse", "--verify", "HEAD"]).toString().trim();
  const headTree = git(repo, ["ls-tree", "-rz", head]);
  const indexTree = git(repo, ["ls-files", "--stage", "-z"]);
  const unstagedAdditions = git(repo, ["ls-files", "--others", "--exclude-standard", "-z"]);
  const stagedChanges = git(repo, [
    "diff", "--cached", "--name-only", "--no-ext-diff", "--no-textconv", "--no-renames", "-z", head, "--",
  ]);
  const committed = gitRows(headTree, "head");
  const indexed = gitRows(indexTree, "index");
  const untracked = new Set(nullRecords(unstagedAdditions));
  const changedInIndex = new Set(nullRecords(stagedChanges));
  const names = [...new Set([...committed.keys(), ...indexed.keys(), ...untracked])].sort();
  const { excluded: archivedOut, records: attrViews } = checkExportIgnore(repo, names, [[`--source=${head}`], ["--cached"], []]);
  return {
    head, committed, indexed, untracked, changedInIndex, names, archivedOut,
    indexHash: sha256(Buffer.concat([indexTree, stagedChanges])),
    untrackedHash: sha256(unstagedAdditions),
    attributesHash: sha256(Buffer.concat(attrViews)),
  };
}

function verifyCheckout(repo, view, observed) {
  const current = gitView(repo);
  if (current.head !== view.head) throw new Error("HEAD changed during capture. Retry the snapshot.");
  if (current.indexHash !== view.indexHash) throw new Error("The Git index changed during capture. Retry the snapshot.");
  if (current.untrackedHash !== view.untrackedHash) throw new Error("Nonignored untracked paths changed during capture. Retry the snapshot.");
  if (current.attributesHash !== view.attributesHash) throw new Error("Export attributes changed during capture. Retry the snapshot.");
  for (const [file, before] of observed) {
    const found = absent(() => fileStat(repo, file));
    if (before ? !found || !unchanged(before, found.stat) : found !== undefined) {
      throw new Error(`Source changed during capture in ${file}. Retry the snapshot.`);
    }
  }
}

function committedShareScope(repo, head, names) {
  const unmerged = nullRecords(git(repo, ["ls-files", "--unmerged", "-z"]));
  const allowedNames = names.filter(approvedPath);
  for (const record of unmerged) {
    const file = record.slice(record.indexOf("\t") + 1);
    if (file === ".gitattributes" || (file.endsWith("/.gitattributes")
      && allowedNames.some((name) => pathWithin(name, path.posix.dirname(file))))) {
      throw new Error("A Gitattributes sharing rule has an unresolved Git conflict.");
    }
  }
  const { excluded: archivedOut, records } = checkExportIgnore(repo, allowedNames, [[`--source=${head}`], ["--cached"], []]);
  return { archivedOut, attributesHash: sha256(Buffer.concat(records)) };
}

function committedView(repo) {
  const head = git(repo, ["rev-parse", "--verify", "HEAD"]).toString().trim();
  const committed = gitRows(git(repo, ["ls-tree", "-rlz", head]), "head-sized");
  const names = [...committed.keys()].sort();
  return { head, committed, names, ...committedShareScope(repo, head, names) };
}

function verifyCommitted(repo, view) {
  if (git(repo, ["rev-parse", "--verify", "HEAD"]).toString().trim() !== view.head) {
    throw new Error("HEAD changed during committed capture. Retry the snapshot.");
  }
  if (committedShareScope(repo, view.head, view.names).attributesHash !== view.attributesHash) {
    throw new Error("Export attributes changed during committed capture. Retry the snapshot.");
  }
}

function* unexcludedPaths(view, excluded) {
  for (const file of view.names) {
    if (!approvedPath(file)) excluded.scope++;
    else if ([...view.archivedOut].some((prefix) => pathWithin(file, prefix))) excluded.exportIgnore++;
    else yield file;
  }
}

function* admittedBlobs(view, excluded) {
  for (const file of unexcludedPaths(view, excluded)) {
    const entry = view.committed.get(file);
    if (!regularGitMode.test(entry.mode)) {
      excluded.nonRegular++;
      continue;
    }
    if (!gitSha.test(entry.oid) || !Number.isSafeInteger(entry.size) || entry.size < 0) {
      throw new Error("Invalid committed file metadata.");
    }
    if (entry.size > MAX_FILE_BYTES) excluded.overSize++;
    else yield { file, ...entry };
  }
}

function writeEntry(stage, relative, bytes) {
  const target = path.join(stage, relative);
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  writeFileSync(target, bytes, { flag: "wx", mode: 0o600 });
  return { bytes: bytes.length, sha256: sha256(bytes) };
}

function makePatch(scratch, file, before, after) {
  const oldFile = path.join(scratch, "before");
  const newFile = path.join(scratch, "after");
  writeFileSync(oldFile, before?.bytes ?? "", { mode: 0o600 });
  writeFileSync(newFile, after?.bytes ?? "", { mode: 0o600 });
  const beforeLabel = before ? `a/${file}` : "/dev/null";
  const afterLabel = after ? `b/${file}` : "/dev/null";
  const diff = spawnSync("/usr/bin/diff", ["-u", "-L", beforeLabel, "-L", afterLabel, oldFile, newFile],
    { env: cleanEnv, maxBuffer: MAX_PATCH_BYTES, timeout: 15_000 });
  if (diff.status !== 0 && diff.status !== 1) throw new Error("Unified diff failed within its resource limits.");
  let header = `diff --git a/${file} b/${file}\n`;
  if (!before) header += `new file mode ${after.mode}\n`;
  else if (!after) header += `deleted file mode ${before.mode}\n`;
  else if (before.mode !== after.mode) header += `old mode ${before.mode}\nnew mode ${after.mode}\n`;
  const patch = Buffer.concat([Buffer.from(header), diff.stdout]);
  if (patch.length > MAX_PATCH_BYTES) throw new Error("Unified diff exceeds the snapshot size limit.");
  return patch;
}

function blobIdentity(bytes, head) {
  return createHash(head.length === 64 ? "sha256" : "sha1")
    .update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

function changed(old, next) {
  return old?.oid !== next?.oid || old?.mode !== next?.mode;
}

function reasonForText(bytes) {
  if (bytes === null || bytes.length > MAX_FILE_BYTES) return "overSize";
  try {
    textFile(bytes);
    return null;
  } catch {
    return "nonText";
  }
}

function capturePath(repo, file, view, stage, scratch, observed) {
  const head = view.committed.get(file);
  // Intent-to-add appears in ls-files but is not a staged addition.
  const index = head || view.changedInIndex.has(file) ? view.indexed.get(file) : undefined;
  const unmerged = view.indexed.get(file)?.unmerged;
  if (unmerged) throw new Error("An approved path has an unresolved Git conflict.");
  if ([head, index].some((entry) => entry && !regularGitMode.test(entry.mode))) return "nonRegular";

  let working;
  if (view.indexed.has(file) || view.untracked.has(file)) {
    const found = absent(() => fileStat(repo, file));
    if (found === null) return "nonRegular";
    observed.set(file, found?.stat);
    if (found) {
      if (found.stat.size > BigInt(MAX_FILE_BYTES)) return "overSize";
      let bytes;
      try {
        bytes = readRegular(found, MAX_FILE_BYTES);
      } catch (error) {
        if (error.code !== "ENOENT" && error.message !== "File changed during read.") throw error;
        throw new Error(`Source changed during capture in ${file}. Retry the snapshot.`, { cause: error });
      }
      const reason = reasonForText(bytes);
      if (reason) return reason;
      working = {
        bytes, oid: blobIdentity(bytes, view.head),
        mode: found.stat.mode & 0o100n ? "100755" : "100644",
      };
    }
  }

  const stagedChanged = changed(head, index);
  const workingChanged = changed(index, working);
  const historic = new Map();
  if (working) historic.set(working.oid, working.bytes);
  for (const entry of [...(stagedChanged ? [head, index] : []), ...(workingChanged ? [index] : [])]) {
    if (!entry || historic.has(entry.oid)) continue;
    const bytes = git(repo, ["cat-file", "blob", entry.oid], { maxBuffer: MAX_FILE_BYTES + 1 });
    const reason = reasonForText(bytes);
    if (reason) return reason;
    historic.set(entry.oid, bytes);
  }

  const result = { path: file };
  if (working) result.source = writeEntry(stage, `source/${file}`, working.bytes);
  const changes = [
    ["staged", head, index, stagedChanged],
    ["working", index, working, workingChanged],
  ];
  for (const [layer, old, next, differs] of changes) {
    if (!differs) continue;
    const before = old && { ...old, bytes: historic.get(old.oid) };
    const after = next && { ...next, bytes: historic.get(next.oid) };
    const status = !after ? "deleted" : before ? "modified" : layer === "staged" ? "added" : "untracked";
    result[layer] = { status, ...writeEntry(stage, `patch/${layer}/${file}`, makePatch(scratch, file, before, after)) };
  }
  return result;
}

function removeFindings(stage, rows, findings) {
  const withheld = new Map();
  for (const finding of findings) {
    const relative = path.relative(stage, path.resolve(stage, finding.File));
    const match = /^(?:source\/|patch\/(?:staged|working)\/)(.+)$/u.exec(relative);
    const file = match?.[1];
    if (!file || !rows.has(file)) throw new Error("Scanner returned a path outside the snapshot manifest.");
    if (!withheld.has(file)) withheld.set(file, new Set());
    withheld.get(file).add(finding.RuleID);
  }
  for (const file of withheld.keys()) {
    rmSync(path.join(stage, "source", file), { force: true });
    for (const layer of layers) rmSync(path.join(stage, "patch", layer, file), { force: true });
    rows.delete(file);
  }
  return [...withheld.entries()].map(([file, rules]) => ({ path: file, rules: [...rules].sort() }));
}

function seal(root) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) seal(target);
    else if (entry.isFile()) chmodSync(target, 0o400);
    else throw new Error("Unexpected entry in snapshot.");
  }
  chmodSync(root, 0o500);
}

function sameMaterial(left, right) {
  return left.schema === right.schema && left.head === right.head && left.scanVersion === right.scanVersion
    && (left.scanPolicy ?? legacyScanPolicy) === (right.scanPolicy ?? legacyScanPolicy)
    && JSON.stringify(left.files) === JSON.stringify(right.files);
}

function capture(repo, state, { refresh = false, forReview = false, committed = false } = {}) {
  if (git(repo, ["rev-parse", "--show-toplevel"]).toString().trim() !== repo) {
    throw new Error("Select the Git checkout root.");
  }
  if (pathWithin(state, repo)) throw new Error("Use a private state directory outside the checkout.");
  mkdirSync(state, { recursive: true, mode: 0o700 });
  directory(state);
  const snapshots = path.join(state, "snapshots");
  mkdirSync(snapshots, { recursive: true, mode: 0o700 });
  directory(snapshots);
  const expected = refresh && !committed ? readActive(state) : undefined;
  const previous = expected ? loadSnapshot(path.join(snapshots, expected.snapshotId)) : undefined;
  const scanner = spawnSync("gitleaks", ["version"], { env: cleanEnv, encoding: "utf8" });
  const scanVersion = scanner.stdout?.trim();
  if (scanner.status !== 0 || !/^\d+\.\d+\.\d+$/u.test(scanVersion ?? "")) {
    throw new Error("Install Gitleaks before preparing a snapshot.");
  }

  const view = committed ? committedView(repo) : gitView(repo);
  const identity = {
    schema: SCHEMA_VERSION, head: view.head, scanVersion, scanPolicy,
    ...(committed ? { snapshotKind: "committed", exportScope: view.attributesHash } : {}),
  };
  if (committed) {
    const reused = findCommittedReview(state, snapshots, identity);
    if (reused) {
      verifyPayload(reused.root, reused.manifest.files);
      const pin = pinCommitted(repo, state, snapshots, view, reused.snapshotId);
      if (pin.status === "conflict") return pin;
      return {
        ...pin, snapshotPath: reused.root, head: view.head, snapshotKind: "committed",
        sourceFiles: reused.manifest.files.length, capturedAt: reused.manifest.capturedAt,
        checkedAt: new Date().toISOString(), scanReused: true, excluded: reused.manifest.excluded,
      };
    }
  }
  const stage = mkdtempSync(path.join(snapshots, ".draft-"));
  const scratch = committed ? undefined : mkdtempSync(path.join(state, ".diff-"));
  let published = false;
  try {
    const rows = new Map();
    const excluded = { scope: 0, exportIgnore: 0, nonRegular: 0, nonText: 0, overSize: 0, secretScan: 0 };
    const observed = new Map();
    let bytes = 0;
    if (committed) {
      for (const blob of readGitBlobs(repo, admittedBlobs(view, excluded))) {
        if (blobIdentity(blob.bytes, view.head) !== blob.oid) throw new Error("Committed Git blob failed identity verification.");
        const reason = reasonForText(blob.bytes);
        if (reason) {
          excluded[reason]++;
          continue;
        }
        bytes += blob.size;
        if (bytes > maxSnapshotBytes) throw new Error("Snapshot exceeds its total text size limit.");
        rows.set(blob.file, { path: blob.file, source: writeEntry(stage, `source/${blob.file}`, blob.bytes) });
      }
      verifyCommitted(repo, view);
    } else {
      for (const file of unexcludedPaths(view, excluded)) {
        const result = capturePath(repo, file, view, stage, scratch, observed);
        if (typeof result === "string") {
          excluded[result]++;
        } else if (result.source || result.staged || result.working) {
          rows.set(file, result);
          bytes += (result.source?.bytes ?? 0) + (result.staged?.bytes ?? 0) + (result.working?.bytes ?? 0);
          if (bytes > maxSnapshotBytes) throw new Error("Snapshot exceeds its total text size limit.");
        }
      }
      verifyCheckout(repo, view, observed);
    }
    const capturedAt = new Date().toISOString();

    const prior = previous?.manifest;
    const scanReused = prior?.scanPolicy === scanPolicy && prior.excluded?.secretScan === 0
      && sameMaterial({ ...identity, files: [...rows.values()] }, prior);
    let withheld = [];
    let atlasChecksumMatches;
    if (scanReused) {
      atlasChecksumMatches = prior.atlasChecksumMatches;
    } else {
      const firstScan = scanDirectory(stage);
      withheld = removeFindings(stage, rows, firstScan.findings);
      excluded.secretScan = withheld.length;
      const finalScan = withheld.length ? scanDirectory(stage) : firstScan;
      if (finalScan.findings.length) throw new Error("The filtered candidate did not pass its final secrets scan.");
      atlasChecksumMatches = finalScan.atlasChecksumMatches;
    }
    const files = [...rows.values()];
    if (!files.some((row) => row.source)) throw new Error("The candidate has no approved source files.");
    const report = {
      head: view.head, capturedAt,
      ...(committed ? { snapshotKind: "committed" } : {}),
      sourceFiles: files.filter((row) => row.source).length,
      changedPaths: files.filter((row) => row.staged || row.working).length,
      stagedPaths: files.filter((row) => row.staged).length,
      workingPaths: files.filter((row) => row.working).length,
      untrackedPaths: files.filter((row) => row.working?.status === "untracked").length,
      deletedPaths: files.filter((row) => row.staged?.status === "deleted" || row.working?.status === "deleted").length,
      scanVersion, scanPolicy, atlasChecksumMatches, excluded, withheld,
    };
    const manifest = { ...identity, capturedAt, atlasChecksumMatches, excluded, files };
    if (prior && sameMaterial(manifest, prior)) {
      verifyPayload(previous.root, prior.files);
      verifyCheckout(repo, view, observed);
      const active = switchActive(state, previous.snapshotId, { expected, forReview });
      if (active.status === "conflict") return active;
      return {
        ...report, ...active, snapshotPath: previous.root, capturedAt: prior.capturedAt,
        checkedAt: new Date().toISOString(), scanReused,
      };
    }

    const manifestBytes = Buffer.from(JSON.stringify(manifest));
    const snapshotId = sha256(manifestBytes);
    const result = path.join(snapshots, snapshotId);
    const manifestEntry = writeEntry(stage, "manifest.json", manifestBytes);
    seal(stage);
    const publish = () => {
      renameSync(stage, result);
      published = true;
    };
    if (!refresh) {
      publish();
      return { ...report, snapshotId, snapshotPath: result };
    }

    readFrozen(stage, "manifest.json", 16 * 1024 * 1024, manifestEntry);
    verifyPayload(stage, files);
    if (committed) {
      const pin = pinCommitted(repo, state, snapshots, view, snapshotId, publish);
      if (pin.status === "conflict") return pin;
      return { ...report, ...pin, snapshotPath: result, checkedAt: new Date().toISOString(), scanReused };
    }
    verifyCheckout(repo, view, observed);
    const active = switchActive(state, snapshotId, { expected, publish, forReview });
    if (active.status === "conflict") return active;
    return { ...report, ...active, snapshotPath: result, checkedAt: new Date().toISOString(), scanReused };
  } finally {
    if (!published) {
      const unseal = (root) => {
        chmodSync(root, 0o700);
        for (const item of readdirSync(root, { withFileTypes: true })) {
          if (item.isDirectory()) unseal(path.join(root, item.name));
        }
      };
      unseal(stage);
      rmSync(stage, { recursive: true });
    }
    if (scratch) rmSync(scratch, { recursive: true });
  }
}

function verifyPayload(snapshotRoot, files) {
  for (const row of files) {
    if (row.source) readFrozen(snapshotRoot, `source/${row.path}`, MAX_FILE_BYTES, row.source);
    for (const layer of layers) {
      if (row[layer]) readFrozen(snapshotRoot, `patch/${layer}/${row.path}`, MAX_PATCH_BYTES, row[layer]);
    }
  }
}

function findCommittedReview(state, snapshots, identity) {
  const active = readActive(state);
  if (!active) throw new Error("Activate a worktree snapshot before pinning a committed review.");
  const ids = [...readReviewIds(state, active.snapshotId)].reverse();
  for (const id of ids) {
    const snapshot = absent(() => loadSnapshot(path.join(snapshots, id)));
    const prior = snapshot?.manifest;
    if (prior?.snapshotKind === "committed" && prior.head === identity.head && prior.exportScope === identity.exportScope
      && prior.scanVersion === identity.scanVersion && prior.scanPolicy === identity.scanPolicy) return snapshot;
  }
  return undefined;
}

function pinCommitted(repo, state, snapshots, view, snapshotId, publish) {
  return withActivationLock(state, () => {
    verifyCommitted(repo, view);
    const active = readActive(state);
    if (!active) throw new Error("Activate a worktree snapshot before pinning a committed review.");
    const current = loadSnapshot(path.join(snapshots, active.snapshotId));
    if (current.manifest.snapshotKind === "committed") throw new Error("The active snapshot must cover the worktree.");
    if (!publish && !readReviewIds(state, active.snapshotId).has(snapshotId)) {
      return { status: "conflict", reason: "REVIEW_SNAPSHOT_APPROVAL_CHANGED", activeSnapshotId: active.snapshotId };
    }
    settleReview(state, active.snapshotId);
    const receipt = recordPinnedReview(state, snapshotId, active.snapshotId, publish);
    return { status: "pinned", snapshotId, activeSnapshotId: active.snapshotId, ...receipt };
  });
}

function withActivationLock(state, action) {
  const lock = path.join(state, ".activation.lock");
  const descriptor = openSync(lock, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0) {
      throw new Error("Invalid snapshot activation lock.");
    }
    // macOS lockf locks the passed file description. Closing our descriptor releases the lock.
    const locked = spawnSync("/usr/bin/lockf", ["-s", "-t", "0", "3"], {
      stdio: ["ignore", "ignore", "ignore", descriptor], timeout: 5_000,
    });
    if (locked.status === 75) return { status: "conflict", reason: "ACTIVATION_LOCK_BUSY" };
    if (locked.status !== 0) throw new Error("Could not acquire the native snapshot activation lock.");
    return action();
  } finally {
    closeSync(descriptor);
  }
}

function switchActive(state, snapshotId, { expected, publish, forReview = false } = {}) {
  return withActivationLock(state, () => {
    const current = readActive(state);
    if (expected !== undefined && current?.stamp !== expected?.stamp) {
      return {
        status: "conflict", reason: "ACTIVE_SNAPSHOT_CHANGED",
        expectedSnapshotId: expected?.snapshotId ?? null, activeSnapshotId: current?.snapshotId ?? null,
      };
    }
    const activePointer = path.join(state, "active");
    const previousId = current?.snapshotId;
    settleReview(state, previousId);
    const review = forReview ? prepareReview(state, snapshotId, previousId) : undefined;
    if (previousId === snapshotId) return { status: "unchanged", snapshotId, activePointer, ...review };
    publish?.();
    writeActive(state, snapshotId);
    if (review) {
      try {
        settleReview(state, snapshotId);
      } catch {
        // The active replacement already committed the durable review binding.
        review.reviewBinding = "pending";
      }
    }
    return { status: "activated", snapshotId, activePointer, ...review };
  });
}

function activate(snapshotRoot) {
  const snapshots = path.dirname(snapshotRoot);
  const state = path.dirname(snapshots);
  if (path.basename(snapshots) !== "snapshots") throw new Error("Select a snapshot inside the state directory.");
  directory(state);
  directory(snapshots);
  const snapshot = loadSnapshot(snapshotRoot);
  if (snapshot.manifest.snapshotKind === "committed") throw new Error("Select the committed review snapshot by its ID.");
  verifyPayload(snapshotRoot, snapshot.manifest.files);
  return switchActive(state, snapshot.snapshotId);
}

try {
  const [operation, first, second, ...rest] = process.argv.slice(2);
  let report;
  const committed = operation === "refresh" && rest.length === 2
    && rest.includes("--for-review") && rest.includes("--committed");
  const forReview = operation === "refresh" && ((rest.length === 1 && rest[0] === "--for-review") || committed);
  if ((operation === "capture" || operation === "refresh") && first && second && (!rest.length || forReview)) {
    report = capture(realpathSync(first), path.resolve(second), { refresh: operation === "refresh", forReview, committed });
  } else if (operation === "activate" && first && !second) {
    report = activate(path.resolve(first));
  } else {
    throw new Error("Usage: node snapshot.mjs capture <checkout> <state-dir> | refresh <checkout> <state-dir> [--for-review [--committed]] | activate <snapshot-dir>");
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.status === "conflict") process.exitCode = 2;
} catch (error) {
  if (error.code) {
    process.stderr.write(`Snapshot operation failed (${error.code}). Check local files and permissions.\n`);
  } else {
    process.stderr.write(`Snapshot operation failed. ${error.message}\n`);
  }
  process.exitCode = 1;
}
