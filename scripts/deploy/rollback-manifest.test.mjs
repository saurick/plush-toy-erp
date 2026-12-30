import assert from "node:assert/strict";
import fs, { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildRollbackManifest,
  validateRollbackManifest,
  writeRollbackManifest,
} from "./rollback-manifest.mjs";
import { releaseManifestFixture } from "./release-catalog-test-fixtures.mjs";

const FROM_SHA = "a".repeat(40);
const TO_SHA = "b".repeat(40);
const HASH = "c".repeat(64);
const OPERATION_ID = "11111111-1111-4111-8111-111111111111";

function ancestry() {
  return {
    schemaVersion: "plush.git-ancestry-relation/v1",
    currentGitSha: FROM_SHA,
    candidateGitSha: TO_SHA,
    relation: "behind",
    actionClass: "rollback",
    actionReason: "candidate_is_ancestor_of_current",
  };
}

function release(gitSha, overrides = {}) {
  return releaseManifestFixture({
    gitSha,
    version: gitSha === FROM_SHA ? "2026.07.29-2" : "2026.07.29-1",
    migration: { latest: "20260729000000", sequenceSha256: HASH },
    customerConfig: { sourceSha256: HASH },
    ...overrides,
  });
}

function preflight(runtimeSha = FROM_SHA, blockers = []) {
  return {
    schemaVersion: "plush.target-preflight/v1",
    target: "demo-133",
    customer: "yoyoosun",
    blockers,
    remote: {
      runtime: {
        serverSha: runtimeSha,
        migrationVersion: "20260729000000",
        serverHealth: "passed",
        serverReady: "passed",
        webHealth: "passed",
      },
      locks: { migration: "free" },
    },
  };
}

function eligibleManifest() {
  return buildRollbackManifest({
    operationId: OPERATION_ID,
    currentReleaseManifest: release(FROM_SHA),
    currentReleaseManifestSha256: "5".repeat(64),
    targetReleaseManifest: release(TO_SHA),
    targetReleaseManifestSha256: "6".repeat(64),
    targetPreflight: preflight(),
    ancestry: ancestry(),
  });
}

test("复用回滚清单仍然要求文件不超过 512 KiB", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-rollback-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "rollback.json");
  const manifest = eligibleManifest();
  assert.equal(writeRollbackManifest(file, manifest).reused, false);
  assert.equal(writeRollbackManifest(file, manifest).reused, true);
  const tooLarge = JSON.stringify(manifest).padEnd(512 * 1024 + 1);
  writeFileSync(file, tooLarge);
  assert.throws(() => writeRollbackManifest(file, manifest), /bounded plain file/u);
  assert.equal(readFileSync(file, "utf8"), tooLarge);
});

test("复用回滚清单时，发布进程恰好移除临时链接仍能完整校验", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-rollback-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "rollback.json");
  const manifest = eligibleManifest();
  const temporary = file + ".tmp";
  writeFileSync(temporary, JSON.stringify(manifest));
  fs.linkSync(temporary, file);
  const open = fs.openSync;
  const barrier = t.mock.method(fs, "openSync", (...args) => {
    if (args[0] === file && fs.existsSync(temporary)) fs.unlinkSync(temporary);
    return open(...args);
  });
  syncBuiltinESMExports();
  try {
    assert.equal(writeRollbackManifest(file, manifest).reused, true);
    assert.equal(fs.existsSync(temporary), false);
  } finally {
    barrier.mock.restore();
    syncBuiltinESMExports();
  }
});

test("rollback qualification permits only equal migration and config identity", () => {
  const manifest = eligibleManifest();
  assert.equal(validateRollbackManifest(manifest).status, "eligible");
  assert.equal(manifest.rollback.mode, "code_and_images_only");
  assert.equal(manifest.rollback.automaticDatabaseDownMigration, false);
  assert.equal(Object.hasOwn(manifest.from, "schemaVersion"), false);
  assert.equal(Object.hasOwn(manifest.to, "schemaVersion"), false);
  assert.deepEqual(manifest.transport, {
    mode: "gitlab_internal_or_target_cache",
    targetManifestSha256: "6".repeat(64),
  });
  assert.deepEqual(manifest.blockers, []);
  const drifted = structuredClone(manifest);
  drifted.transport.targetManifestSha256 = "7".repeat(64);
  assert.throws(
    () => validateRollbackManifest(drifted),
    /transport identity/u,
  );
  const withoutTransport = structuredClone(manifest);
  delete withoutTransport.transport;
  assert.throws(
    () => validateRollbackManifest(withoutTransport),
    /transport identity/u,
  );
  const withoutReleaseVersion = structuredClone(manifest);
  delete withoutReleaseVersion.to.version;
  assert.throws(
    () => validateRollbackManifest(withoutReleaseVersion),
    /release identity/u,
  );
});

test("rollback qualification blocks schema, config and runtime mismatch", () => {
  const manifest = buildRollbackManifest({
    operationId: OPERATION_ID,
    currentReleaseManifest: release(FROM_SHA),
    currentReleaseManifestSha256: "5".repeat(64),
    targetReleaseManifest: release(TO_SHA, {
      migration: {
        latest: "20260729000001",
        sequenceSha256: "7".repeat(64),
      },
      customerConfig: { sourceSha256: "8".repeat(64) },
    }),
    targetReleaseManifestSha256: "6".repeat(64),
    targetPreflight: preflight("9".repeat(40)),
    ancestry: ancestry(),
  });
  assert.equal(manifest.status, "blocked");
  assert.deepEqual(manifest.blockers, [
    "rollback_current_release_mismatch",
    "rollback_customer_config_incompatible",
    "rollback_migration_incompatible",
  ]);
});

test("rollback qualification preserves target preflight blockers", () => {
  const manifest = buildRollbackManifest({
    operationId: OPERATION_ID,
    currentReleaseManifest: release(FROM_SHA),
    currentReleaseManifestSha256: "5".repeat(64),
    targetReleaseManifest: release(TO_SHA),
    targetReleaseManifestSha256: "6".repeat(64),
    targetPreflight: preflight(FROM_SHA, ["target_disk_capacity_low"]),
    ancestry: ancestry(),
  });
  assert.equal(manifest.status, "blocked");
  assert.deepEqual(manifest.blockers, ["target_disk_capacity_low"]);
});

test("rollback blocks a missing or drifted live migration even for identical manifests", () => {
  for (const value of [undefined, "unknown", "20260729000001"]) {
    const actual = preflight();
    actual.remote.runtime.migrationVersion = value;
    const plan = buildRollbackManifest({
      operationId: OPERATION_ID,
      currentReleaseManifest: release(FROM_SHA),
      currentReleaseManifestSha256: "5".repeat(64),
      targetReleaseManifest: release(TO_SHA),
      targetReleaseManifestSha256: "6".repeat(64),
      targetPreflight: actual, ancestry: ancestry(),
    });
    assert.equal(plan.status, "blocked");
    assert.deepEqual(plan.blockers, ["rollback_runtime_migration_mismatch"]);
  }
});
