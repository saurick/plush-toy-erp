import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  readDeliveryOperation,
  resolveDeliveryOperationStore,
} from "./delivery-operation-store.mjs";
import { releaseManifestFixture } from "./release-catalog-test-fixtures.mjs";
import { prepareRollback, readRollbackPlan } from "./rollback-controller.mjs";

const FROM_SHA = "a".repeat(40);
const TO_SHA = "b".repeat(40);
const HASH = "c".repeat(64);
const RECOVERY_DRILL_ID = "123e4567-e89b-42d3-a456-426614174009";

function classifyRelation({ currentGitSha, candidateGitSha }) {
  return {
    schemaVersion: "plush.git-ancestry-relation/v1",
    currentGitSha,
    candidateGitSha,
    relation: "behind",
    actionClass: "rollback",
    actionReason: "candidate_is_ancestor_of_current",
  };
}

function manifest(gitSha, migrationHash = HASH) {
  return releaseManifestFixture({
    gitSha,
    version: gitSha === FROM_SHA ? "2026.07.29-2" : "2026.07.29-1",
    migration: { latest: "20260729000000", sequenceSha256: migrationHash },
  });
}

function createFixture(t, migrationHash = HASH) {
  const root = mkdtempSync(
    path.join(os.tmpdir(), "plush-rollback-controller-"),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const currentManifest = path.join(root, "current.json");
  const targetManifest = path.join(root, "target.json");
  writeFileSync(currentManifest, JSON.stringify(manifest(FROM_SHA)));
  writeFileSync(
    targetManifest,
    JSON.stringify(manifest(TO_SHA, migrationHash)),
  );
  return {
    root,
    store: resolveDeliveryOperationStore(root),
    currentManifest,
    targetManifest,
  };
}

function preflight(blockers = []) {
  return {
    schemaVersion: "plush.target-preflight/v1",
    target: "demo-133",
    customer: "yoyoosun",
    blockers,
    remote: {
      runtime: {
        serverSha: FROM_SHA,
        migrationVersion: "20260729000000",
        serverHealth: "passed",
        serverReady: "passed",
        webHealth: "passed",
      },
      locks: { migration: "free" },
    },
  };
}

test("rollback controller awaits preflight and produces one idempotent ready operation", async (t) => {
  const fixture = createFixture(t);
  const input = {
    repoRoot: fixture.root,
    currentReleaseManifestPath: fixture.currentManifest,
    targetReleaseManifestPath: fixture.targetManifest,
    targetKey: "demo-133",
    idempotencyKey: `rollback-controller:fixed:${RECOVERY_DRILL_ID}`,
    operationStore: fixture.store,
  };
  const first = await prepareRollback(input, {
    classifyRelation,
    runPreflight: async () => preflight(),
  });
  const second = await prepareRollback(input, {
    runPreflight: () => {
      throw new Error("preflight must not rerun");
    },
  });
  assert.equal(first.operation.status, "ready");
  assert.equal(first.operation.metadata.recoveryDrillId, RECOVERY_DRILL_ID);
  assert.equal(first.plan.transport.mode, "gitlab_internal_or_target_cache");
  assert.equal(second.reused, true);
  assert.equal(second.operation.id, first.operation.id);
  assert.equal(
    readRollbackPlan(fixture.store, first.operation.id).status,
    "eligible",
  );
});

test("rollback controller rejects a symlinked release manifest before qualification", async (t) => {
  const fixture = createFixture(t);
  const currentLink = path.join(fixture.root, "current-link.json");
  symlinkSync(fixture.currentManifest, currentLink);
  await assert.rejects(
    prepareRollback({
      repoRoot: fixture.root,
      currentReleaseManifestPath: currentLink,
      targetReleaseManifestPath: fixture.targetManifest,
      targetKey: "demo-133",
      idempotencyKey: "rollback-controller:symlink:0001",
      operationStore: fixture.store,
    }),
    /bounded plain file/u,
  );
});

test("rollback controller persists incompatible schema as terminal blocked", async (t) => {
  const fixture = createFixture(t, "9".repeat(64));
  const report = await prepareRollback(
    {
      repoRoot: fixture.root,
      currentReleaseManifestPath: fixture.currentManifest,
      targetReleaseManifestPath: fixture.targetManifest,
      targetKey: "demo-133",
      idempotencyKey: "rollback-controller:blocked:0001",
      operationStore: fixture.store,
    },
    {
      classifyRelation,
      runPreflight: () => preflight(),
    },
  );
  assert.equal(report.operation.status, "blocked");
  assert.deepEqual(report.plan.blockers, ["rollback_migration_incompatible"]);
  assert.equal(
    readDeliveryOperation(fixture.store, report.operation.id).status,
    "blocked",
  );
  assert.doesNotMatch(
    readFileSync(
      path.join(fixture.store, "plans", `${report.operation.id}.rollback.json`),
      "utf8",
    ),
    /\/tmp\/|password|token/iu,
  );
});

test("rollback controller rejects a release without rehearsal before target preflight", async (t) => {
  const fixture = createFixture(t);
  const incomplete = manifest(TO_SHA);
  delete incomplete.rehearsal;
  writeFileSync(fixture.targetManifest, JSON.stringify(incomplete));
  let preflightCalls = 0;
  await assert.rejects(
    prepareRollback(
      {
        repoRoot: fixture.root,
        currentReleaseManifestPath: fixture.currentManifest,
        targetReleaseManifestPath: fixture.targetManifest,
        targetKey: "demo-133",
        idempotencyKey: "rollback-controller:missing-rehearsal",
        operationStore: fixture.store,
      },
      { runPreflight: () => { preflightCalls += 1; return preflight(); } },
    ),
    /rehearsal/u,
  );
  assert.equal(preflightCalls, 0);
});

test("retrying a blocked rollback keeps the parent drill and only creates one new attempt", async (t) => {
  for (const drill of [RECOVERY_DRILL_ID, null]) {
    const f = createFixture(t);
    const input = {
      repoRoot: f.root, operationStore: f.store, targetKey: "demo-133",
      currentReleaseManifestPath: f.currentManifest, targetReleaseManifestPath: f.targetManifest,
      idempotencyKey: "version-center:rollback:" + (drill || "no-drill"),
    };
    const previous = await prepareRollback(input, {
      classifyRelation, runPreflight: () => preflight(["target_disk_capacity_low"]),
    });
    assert.equal(previous.operation.status, "blocked");
    const retry = { ...input, retryOfOperationId: previous.operation.id,
      idempotencyKey: "version-center:retry:aaaa1111-2222-4333-8444-bbbbbbbbbbbb" };
    const next = await prepareRollback(retry, { classifyRelation, runPreflight: () => preflight() });
    assert.equal(next.operation.status, "ready");
    assert.equal(next.operation.metadata.recoveryDrillId ?? null, drill);
    assert.equal((await prepareRollback(retry)).operation.id, next.operation.id);
  }
});
