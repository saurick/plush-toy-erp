import { realpathSync } from "node:fs";
import path from "node:path";
import { createSnapshotManager } from "codex-collaboration-mcp/lifecycle";
import { approvedPath, loadSnapshot } from "./policy.mjs";
import { isAtlasChecksum } from "./secrets.mjs";

const { capture, activate, revoke } = createSnapshotManager({
  allows: approvedPath, loadSnapshot, requireSource: true, diffCommand: "/usr/bin/diff",
  // Revise this identity when the scanning rules or checksum exception change.
  scanPolicy: "gitleaks-default-atlas-checksum-v2",
  isExempt: isAtlasChecksum, exemptField: "atlasChecksumMatches",
});

try {
  const [operation, first, second, ...rest] = process.argv.slice(2);
  let report;
  const committed = operation === "refresh" && rest.length === 2
    && rest.includes("--for-review") && rest.includes("--committed");
  const forReview = operation === "refresh" && ((rest.length === 1 && rest[0] === "--for-review") || committed);
  if ((operation === "capture" || operation === "refresh") && first && second && (!rest.length || forReview)) {
    report = capture(realpathSync(first), path.resolve(second), { refresh: operation === "refresh", forReview, committed });
  } else if (operation === "revoke" && first && second && !rest.length) {
    const state = path.resolve(first);
    report = revoke(state, second);
  } else if (operation === "activate" && first && !second) {
    report = activate(path.resolve(first));
  } else {
    throw new Error("Usage: node snapshot.mjs capture <checkout> <state-dir> | refresh <checkout> <state-dir> [--for-review [--committed]] | activate <snapshot-dir> | revoke <state-dir> <snapshot-id>");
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
