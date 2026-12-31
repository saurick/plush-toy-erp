import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";

import {
  ACTIVE_DATASET_VERSION_NOT_APPLICABLE,
  REMOTE_TARGET_PREFLIGHT_CONTRACT,
  REMOTE_TARGET_PREFLIGHT_SCRIPT,
  buildRemoteTargetPreflightScript,
  parseRemoteTargetPreflight,
  runTargetPreflight,
  runTargetPreflightAsync,
} from "./target-preflight.mjs";
import { getDeploymentTarget } from "./deployment-targets.mjs";

const SHA = "a".repeat(40);
const BACKUP_HASH = "b".repeat(64);
const LOCAL_IDENTITY = {
  platform: "linux",
  hostname: "r740xd",
  username: "root",
  addresses: ["192.168.0.133"],
};
const REMOTE_IDENTITY = {
  platform: "darwin",
  hostname: "developer-mac",
  username: "developer",
  addresses: ["192.168.0.20"],
};
const RETENTION_CANDIDATE_SHAS = Array.from({ length: 9 }, (_, index) =>
  (index + 1).toString(16).repeat(40),
);

function remoteReport(overrides = {}) {
  const values = {
    SCHEMA_VERSION: REMOTE_TARGET_PREFLIGHT_CONTRACT,
    STATUS: "passed",
    TARGET: "demo-133",
    HOSTNAME: "r740xd",
    USER: "root",
    SYSTEM_AVAILABLE_BYTES: String(20 * 1024 ** 3),
    DOCKER_AVAILABLE_BYTES: String(60 * 1024 ** 3),
    ROOT_AVAILABLE_BYTES: String(40 * 1024 ** 3),
    MINIMUM_AVAILABLE_BYTES: String(30 * 1024 ** 3),
    CAPACITY_STATUS: "passed",
    ENV_STATUS: "passed",
    RESOURCE_IDENTITY_STATUS: "passed",
    COMPOSE_STATUS: "passed",
    DATABASE_STATUS: "passed",
    DATABASE_NAME: "plush_erp_demo_v1",
    MIGRATION_VERSION: "20260728100514",
    ACTIVE_CONFIG_STATE: "active",
    ACTIVE_CONFIG_REVISION:
      "yoyoosun-customer-trial-133-package-v7.runtime-manifest-v1",
    ACTIVE_CONFIG_PRODUCT_VERSION: "customer-trial-133-test-2026.07.16-v5",
    ACTIVE_DATASET_VERSION: "2026.07.16-v5",
    DEBUG_ENV: "prod",
    DEBUG_SEED_ENABLED: "false",
    DEBUG_SEED_ALLOWED: "false",
    DEBUG_CLEANUP_ENABLED: "false",
    DEBUG_CLEANUP_ALLOWED: "false",
    DEBUG_BUSINESS_CLEAR_ENABLED: "false",
    DEBUG_BUSINESS_CLEAR_ALLOWED: "false",
    SERVER_SHA: SHA,
    WEB_SHA: SHA,
    SERVER_HEALTH: "passed",
    SERVER_READY: "passed",
    WEB_HEALTH: "passed",
    PUBLIC_ENTRY_STATUS: "passed",
    PUBLIC_CONTAINER: `plush-toy-erp-demo-web-public-${SHA.slice(0, 8)}`,
    PUBLIC_SHA: SHA,
    PUBLIC_HEALTH: "passed",
    PUBLIC_PROVIDER: "passed",
    MIGRATION_LOCK_STATUS: "free",
    BACKUP_TOOLING_STATUS: "passed",
    ARCHIVE_TOOLING_STATUS: "passed",
    LATEST_BACKUP_SHA256: BACKUP_HASH,
    LATEST_BACKUP_SIZE_BYTES: "612412",
    RELEASE_DIRECTORY_COUNT: "20",
    IDENTIFIED_RELEASE_COUNT: "13",
    PROTECTED_RELEASE_COUNT: "4",
    RETENTION_CANDIDATE_COUNT: String(RETENTION_CANDIDATE_SHAS.length),
    RETENTION_CANDIDATE_BYTES: "123456",
    RETENTION_CANDIDATE_SHAS: RETENTION_CANDIDATE_SHAS.join(","),
    MANUAL_REVIEW_RELEASE_COUNT: "7",
    FORMAL_CACHE_COUNT: "2",
    OPERATION_DIRECTORY_COUNT: "25",
    RETAINED_OPERATION_COUNT: "0",
    STOPPED_PUBLIC_CONTAINER_COUNT: "4",
    RETENTION_MODE: "preview_only",
    RETENTION_PROTECTION_STATUS: "complete",
    ROLLBACK_RELEASE_SHAS: `${"b".repeat(40)},${"c".repeat(40)}`,
    CACHE_CANDIDATE_COUNT: "1",
    CACHE_CANDIDATE_BYTES: "2048",
    STOPPED_PUBLIC_CONTAINER_CANDIDATE_COUNT: "2",
    BLOCKERS: "none",
    ...overrides,
  };
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n")}\n`;
}

function customerTestRemoteReport(overrides = {}) {
  return remoteReport({
    TARGET: "customer-test-133",
    DATABASE_NAME: "plush_erp_customer_test_v1",
    ACTIVE_CONFIG_REVISION: "yoyoosun-customer-package-v7.runtime-manifest-v1",
    ACTIVE_CONFIG_PRODUCT_VERSION: "local-customer-package",
    ACTIVE_DATASET_VERSION: ACTIVE_DATASET_VERSION_NOT_APPLICABLE,
    PUBLIC_CONTAINER: `plush-toy-erp-test-web-public-${SHA.slice(0, 8)}`,
    ...overrides,
  });
}

test("target preflight parser returns bounded redacted evidence", () => {
  const report = parseRemoteTargetPreflight(remoteReport());
  assert.equal(report.status, "passed");
  assert.equal(report.runtime.resourceIdentity, "passed");
  assert.equal(report.runtime.serverSha, SHA);
  assert.equal(report.runtime.migrationVersion, "20260728100514");
  assert.equal(report.runtime.customerConfigState, "active");
  assert.deepEqual(report.runtime.activeCustomerConfig, {
    revision: "yoyoosun-customer-trial-133-package-v7.runtime-manifest-v1",
    productVersion: "customer-trial-133-test-2026.07.16-v5",
    datasetVersion: "2026.07.16-v5",
  });
  assert.deepEqual(report.runtime.debug, {
    environment: "prod",
    seedEnabled: false,
    seedAllowed: false,
    cleanupEnabled: false,
    cleanupAllowed: false,
    businessDataClearEnabled: false,
    businessDataClearAllowed: false,
  });
  assert.equal(report.publicEntry.gitSha, SHA);
  assert.equal(report.publicEntry.endpoint, "https://demo.yoyoosun.net");
  assert.equal(report.backup.freshBackupRequiredForPromotion, true);
  assert.deepEqual(report.archiveTooling, {
    status: "passed",
    zstdRequired: true,
  });
  assert.deepEqual(report.retention, {
    protectionStatus: "complete",
    rollbackReleaseShas: ["b".repeat(40), "c".repeat(40)],
    mode: "preview_only",
    releaseDirectoryCount: 20,
    identifiedReleaseCount: 13,
    protectedReleaseCount: 4,
    candidateCount: 9,
    candidateBytes: 123456,
    candidateShas: RETENTION_CANDIDATE_SHAS,
    manualReviewReleaseCount: 7,
    formalCacheCount: 2,
    cacheCandidateCount: 1,
    cacheCandidateBytes: 2048,
    stoppedPublicContainerCandidateCount: 2,
    operationDirectoryCount: 25,
    retainedOperationCount: 0,
    stoppedPublicContainerCount: 4,
    deletionPerformed: false,
    candidateStillRequiresManualReadback: true,
  });
  assert.equal("ssh" in report, false);
  assert.doesNotMatch(JSON.stringify(report), /192\.168|\/root\/deploy/u);
});

test("customer test preflight treats the trial dataset identity as not applicable", () => {
  const target = getDeploymentTarget("customer-test-133");
  const report = parseRemoteTargetPreflight(customerTestRemoteReport(), target);

  assert.equal(report.status, "passed");
  assert.equal(
    report.runtime.activeCustomerConfig.datasetVersion,
    ACTIVE_DATASET_VERSION_NOT_APPLICABLE,
  );

  const script = buildRemoteTargetPreflightScript(target);
  assert.match(script, /trial_target=none/u);
  assert.match(script, /active_dataset_version=not_applicable/u);
  assert.doesNotMatch(script, /__[A-Z0-9_]+__/u);
});

test("retention parser refuses ambiguous protection and contradictory candidate totals", () => {
  for (const overrides of [
    { RETENTION_PROTECTION_STATUS: "unknown" },
    { RETENTION_PROTECTION_STATUS: "manual_review" },
    { CACHE_CANDIDATE_COUNT: "3" },
    { STOPPED_PUBLIC_CONTAINER_CANDIDATE_COUNT: "5" },
    { ROLLBACK_RELEASE_SHAS: RETENTION_CANDIDATE_SHAS[0] },
    { ROLLBACK_RELEASE_SHAS: `${"b".repeat(40)},${"b".repeat(40)}` },
  ])
    assert.throws(
      () => parseRemoteTargetPreflight(remoteReport(overrides)),
      /retention|contradicts/u,
    );
});

test("target preflight rejects dataset identity drift between demo and customer test", () => {
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({
          ACTIVE_DATASET_VERSION: ACTIVE_DATASET_VERSION_NOT_APPLICABLE,
        }),
      ),
    /contradicts the fixed contract/u,
  );
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        customerTestRemoteReport({
          ACTIVE_DATASET_VERSION: "2026.07.16-v5",
        }),
        getDeploymentTarget("customer-test-133"),
      ),
    /contradicts the fixed contract/u,
  );
});

test("target preflight distinguishes a pristine active-config absence from an invalid readback", () => {
  const report = parseRemoteTargetPreflight(
    remoteReport({
      STATUS: "blocked",
      DATABASE_STATUS: "blocked",
      ACTIVE_CONFIG_STATE: "absent",
      ACTIVE_CONFIG_REVISION: "unknown",
      ACTIVE_CONFIG_PRODUCT_VERSION: "unknown",
      ACTIVE_DATASET_VERSION: "unknown",
      BLOCKERS: "target_customer_config_readback_failed",
    }),
  );

  assert.equal(report.status, "blocked");
  assert.equal(report.runtime.customerConfigState, "absent");
  assert.deepEqual(report.runtime.activeCustomerConfig, {
    revision: "unknown",
    productVersion: "unknown",
    datasetVersion: "unknown",
  });
  assert.deepEqual(report.blockers, ["target_customer_config_readback_failed"]);

  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({
          STATUS: "blocked",
          DATABASE_STATUS: "blocked",
          ACTIVE_CONFIG_STATE: "invalid",
          ACTIVE_CONFIG_REVISION: "unknown",
          ACTIVE_CONFIG_PRODUCT_VERSION: "unknown",
          ACTIVE_DATASET_VERSION: "unknown",
          BLOCKERS: "target_migration_readback_failed",
        }),
      ),
    /contradicts the fixed contract/u,
  );
});

test("target preflight parser fails closed on identity and blocker drift", () => {
  assert.throws(
    () => parseRemoteTargetPreflight(remoteReport({ HOSTNAME: "other" })),
    /identity/u,
  );
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({ DEBUG_CLEANUP_ALLOWED: "true" }),
      ),
    /debug cleanup allowed must be false/u,
  );
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({
          STATUS: "blocked",
          CAPACITY_STATUS: "blocked",
          BLOCKERS: "none",
        }),
      ),
    /blocker\/status/u,
  );
  assert.throws(
    () =>
      parseRemoteTargetPreflight(`${remoteReport()}UNEXPECTED=/private/path\n`),
    /key is invalid/u,
  );
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({ RETENTION_CANDIDATE_COUNT: "8" }),
      ),
    /retention candidate identity/u,
  );
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({ MANUAL_REVIEW_RELEASE_COUNT: "6" }),
      ),
    /contradicts the fixed contract/u,
  );
  const partial = parseRemoteTargetPreflight(
    remoteReport({
      STATUS: "blocked",
      WEB_SHA: "unknown",
      PUBLIC_ENTRY_STATUS: "blocked",
      PUBLIC_SHA: "unknown",
      PUBLIC_HEALTH: "failed",
      PUBLIC_PROVIDER: "failed",
      BLOCKERS:
        "target_public_entry_container_invalid,target_runtime_sha_mismatch,target_web_container_invalid",
    }),
  );
  assert.equal(partial.status, "blocked");
  assert.equal(partial.runtime.webSha, "unknown");
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({ MIGRATION_VERSION: "2026-07-28" }),
      ),
    /migration version/u,
  );
  assert.throws(
    () =>
      parseRemoteTargetPreflight(
        remoteReport({ ACTIVE_CONFIG_REVISION: "secret/value" }),
      ),
    /customer config revision/u,
  );
});

test("target preflight preserves a safe blocked report before runtime env exists", () => {
  const report = parseRemoteTargetPreflight(
    remoteReport({
      STATUS: "blocked",
      ENV_STATUS: "blocked",
      RESOURCE_IDENTITY_STATUS: "blocked",
      COMPOSE_STATUS: "blocked",
      DATABASE_STATUS: "blocked",
      MIGRATION_VERSION: "unknown",
      ACTIVE_CONFIG_STATE: "unknown",
      ACTIVE_CONFIG_REVISION: "unknown",
      ACTIVE_CONFIG_PRODUCT_VERSION: "unknown",
      ACTIVE_DATASET_VERSION: "unknown",
      DEBUG_ENV: "unknown",
      DEBUG_SEED_ENABLED: "unknown",
      DEBUG_SEED_ALLOWED: "unknown",
      DEBUG_CLEANUP_ENABLED: "unknown",
      DEBUG_CLEANUP_ALLOWED: "unknown",
      DEBUG_BUSINESS_CLEAR_ENABLED: "unknown",
      DEBUG_BUSINESS_CLEAR_ALLOWED: "unknown",
      SERVER_SHA: "unknown",
      WEB_SHA: "unknown",
      SERVER_HEALTH: "failed",
      SERVER_READY: "failed",
      WEB_HEALTH: "failed",
      PUBLIC_ENTRY_STATUS: "blocked",
      PUBLIC_CONTAINER: "unknown",
      PUBLIC_SHA: "unknown",
      PUBLIC_HEALTH: "failed",
      PUBLIC_PROVIDER: "failed",
      BACKUP_TOOLING_STATUS: "blocked",
      LATEST_BACKUP_SHA256: "none",
      LATEST_BACKUP_SIZE_BYTES: "0",
      BLOCKERS: "target_directory_invalid,target_file_invalid",
    }),
  );

  assert.equal(report.status, "blocked");
  assert.equal(report.runtime.env, "blocked");
  assert.deepEqual(report.runtime.debug, {
    environment: "unknown",
    seedEnabled: "unknown",
    seedAllowed: "unknown",
    cleanupEnabled: "unknown",
    cleanupAllowed: "unknown",
    businessDataClearEnabled: "unknown",
    businessDataClearAllowed: "unknown",
  });
  assert.deepEqual(report.blockers, [
    "target_directory_invalid",
    "target_file_invalid",
  ]);
});

test("target preflight uses only fixed SSH destination and streamed script", () => {
  let invocation;
  const report = runTargetPreflight("demo-133", {
    now: "2026-07-29T02:00:00.000Z",
    localIdentity: REMOTE_IDENTITY,
    runCommand: (command, args, options) => {
      invocation = { command, args, options };
      return { status: 0, stdout: remoteReport(), stderr: "" };
    },
  });
  assert.equal(report.status, "passed");
  assert.equal(invocation.command, "ssh");
  assert.deepEqual(invocation.args.slice(-3), [
    "root@192.168.0.133",
    "bash",
    "-s",
  ]);
  assert.equal(invocation.options.input, REMOTE_TARGET_PREFLIGHT_SCRIPT);
  assert.doesNotMatch(
    invocation.args.join(" "),
    /docker|compose|\/root\/deploy|plush_erp/u,
  );
  assert.equal(
    Object.keys(invocation.options).some((key) =>
      /password|secret|token/iu.test(key),
    ),
    false,
  );
  assert.doesNotMatch(REMOTE_TARGET_PREFLIGHT_SCRIPT, /curl\s+-k/u);
});

test("async target preflight keeps the dev server event loop non-blocking and bounded", async () => {
  let streamedInput = "";
  let killed = false;
  let invocation;
  const spawnCommand = (command, args) => {
    invocation = { command, args };
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new EventEmitter();
    child.stdin.end = (input) => {
      streamedInput = input;
      queueMicrotask(() => {
        child.stdout.write(remoteReport());
        child.emit("close", 0);
      });
    };
    child.kill = () => {
      killed = true;
    };
    return child;
  };
  const report = await runTargetPreflightAsync("demo-133", {
    spawnCommand,
    localIdentity: LOCAL_IDENTITY,
    now: "2026-08-08T03:00:00.000Z",
    timeoutMs: 100,
  });
  assert.equal(report.status, "passed");
  assert.equal(invocation.command, "bash");
  assert.deepEqual(invocation.args, ["-s"]);
  assert.equal(streamedInput, REMOTE_TARGET_PREFLIGHT_SCRIPT);
  assert.equal(killed, false);

  await assert.rejects(
    runTargetPreflightAsync("demo-133", {
      timeoutMs: 5,
      localIdentity: REMOTE_IDENTITY,
      spawnCommand: () => {
        const child = new EventEmitter();
        child.stdout = new PassThrough();
        child.stderr = new PassThrough();
        child.stdin = new EventEmitter();
        child.stdin.end = () => {};
        child.kill = () => {};
        return child;
      },
    }),
    /timed out/u,
  );
});

test("target preflight CLI reports current disk blocker without mutation", () => {
  const fixtureRoot = mkdtempSync(
    path.join(tmpdir(), "plush-target-preflight-cli-"),
  );
  const fakeSSH = path.join(fixtureRoot, "ssh");
  const marker = path.join(fixtureRoot, "ssh-invoked");
  const blockedRemoteReport = remoteReport({
    STATUS: "blocked",
    ROOT_AVAILABLE_BYTES: String(14 * 1024 ** 3),
    CAPACITY_STATUS: "blocked",
    BLOCKERS: "target_disk_capacity_low",
  });
  const fakeTransportScript = `#!/bin/sh
set -eu
cat >/dev/null
: > "$TARGET_PREFLIGHT_FAKE_SSH_MARKER"
printf '%s' "$TARGET_PREFLIGHT_FAKE_SSH_REPORT"
`;
  for (const command of [fakeSSH, path.join(fixtureRoot, "bash")]) {
    writeFileSync(command, fakeTransportScript);
    chmodSync(command, 0o755);
  }
  try {
    const result = spawnSync(
      process.execPath,
      [
        path.join(import.meta.dirname, "target-preflight.mjs"),
        "--target",
        "demo-133",
        "--json",
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${fixtureRoot}${path.delimiter}${process.env.PATH || ""}`,
          TARGET_PREFLIGHT_FAKE_SSH_MARKER: marker,
          TARGET_PREFLIGHT_FAKE_SSH_REPORT: blockedRemoteReport,
        },
        timeout: 30_000,
      },
    );
    assert.equal(result.status, 2, result.stderr);
    assert.equal(
      existsSync(marker),
      true,
      "CLI must use the hermetic fake SSH",
    );
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "blocked");
    assert(report.blockers.includes("target_disk_capacity_low"));
    assert(report.remote.capacity.availableBytes < 30 * 1024 ** 3);
    assert.equal(
      report.notProven.includes("new release promotion and smoke"),
      true,
    );
  } finally {
    rmSync(fixtureRoot, { force: true, recursive: true });
  }
});

test("Atlas version check consumes delayed output and preserves CLI failures", () => {
  const fixtureRoot = mkdtempSync(path.join(tmpdir(), "plush-atlas-version-"));
  const atlasPath = path.join(fixtureRoot, "atlas");
  const versionCheck = REMOTE_TARGET_PREFLIGHT_SCRIPT.match(
    /if ! plain_file "\$trial_atlas_bin"[\s\S]*?\nfi\n/u,
  )?.[0];
  assert(versionCheck, "execute the version guard shipped to the target");
  try {
    writeFileSync(
      atlasPath,
      '#!/usr/bin/env bash\nprintf "atlas version %s\\n" "$TEST_ATLAS_VERSION"\nsleep 0.05\nprintf "update notice %050000d\\n" 0\nexit "$TEST_ATLAS_EXIT"\n',
    );
    chmodSync(atlasPath, 0o700);
    for (const [version, exitCode, expectedBlocker] of [
      ["v1.3.0", "0", ""],
      ["v1.2.0", "0", "target_atlas_tooling_invalid"],
      ["v1.3.0", "42", "target_atlas_tooling_invalid"],
    ]) {
      const result = spawnSync("bash", ["-s", "--", atlasPath], {
        input: [
          "set -euo pipefail",
          'trial_atlas_bin="$1"',
          "trial_atlas_required_version=v1.3.0",
          'plain_file() { [[ -f "$1" && ! -L "$1" ]]; }',
          "stat() { id -u; }",
          'block() { printf "%s" "$1"; }',
          versionCheck,
        ].join("\n"),
        env: {
          ...process.env,
          TEST_ATLAS_VERSION: version,
          TEST_ATLAS_EXIT: exitCode,
        },
        encoding: "utf8",
        timeout: 10_000,
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(
        result.stdout,
        expectedBlocker,
        `${version}, exit ${exitCode}`,
      );
    }
  } finally {
    rmSync(fixtureRoot, { force: true, recursive: true });
  }
});

test("remote target preflight script is read-only and contains no build command", () => {
  assert.doesNotMatch(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /\b(?:docker\s+build|pnpm|go\s+build|make\s+build|git\s+clone|git\s+checkout)\b/u,
  );
  assert.doesNotMatch(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /\b(?:rm|mv|cp|mkdir|touch|truncate|docker\s+load|docker\s+compose.+up|atlas\s+migrate\s+apply)\b/u,
  );
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /minimum_available_bytes=32212254720/u,
  );
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /\/usr\/bin\/rsync --version/u);
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /target_rsync_unavailable/u);
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /trial_atlas_bin=\/root\/deploy\/plush-toy-erp-demo-v1\/tools\/atlas\/v1[.]3[.]0\/atlas/u,
  );
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /trial_atlas_required_version=v1[.]3[.]0/u,
  );
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /stat -c '%u'/u);
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /target_atlas_tooling_invalid/u);
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /target_archive_tooling_unavailable/u,
  );
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /tar --help 2>\/dev\/null \| grep -F -- '--zstd' >\/dev\/null/u,
  );
  assert.doesNotMatch(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /tar --help 2>\/dev\/null \| grep -Fq -- '--zstd'/u,
  );
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /retention_mode=preview_only/u);
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /default_transaction_read_only=on -c statement_timeout=10000/u);
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /PGCONNECT_TIMEOUT=5/u);
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /if plain_directory "\$root\/backups"; then\n\s+latest_backup=/u,
  );
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /cache_roots=\([^\n]*\/release-cache [^\n]*\/release-cache-v2\)/u,
  );
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /for cache_root in "\$\{cache_roots\[@\]\}"; do/u,
  );
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /PUBLIC_ENTRY_STATUS/u);
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /target_public_entry_sha_mismatch/u,
  );
  assert.match(REMOTE_TARGET_PREFLIGHT_SCRIPT, /fresh pre-migration/u);
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /SELECT version FROM atlas_schema_revisions[.]atlas_schema_revisions/u,
  );
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /COUNT\(\*\), COALESCE\(MAX\(revision\), [\s\S]+FROM customer_config_revisions/u,
  );
  assert.match(
    REMOTE_TARGET_PREFLIGHT_SCRIPT,
    /jsonb_extract_path_text\(compiled_snapshot, 'datasetVersion'\)/u,
  );
});

test("production runtime readback uses the non-trial config and exact public identity", () => {
  const target = getDeploymentTarget("production-133");
  const report = parseRemoteTargetPreflight(
    customerTestRemoteReport({
      TARGET: target.key,
      DATABASE_NAME: target.database.name,
      ACTIVE_CONFIG_REVISION: "yoyoosun-production.runtime-manifest",
      ACTIVE_CONFIG_PRODUCT_VERSION: "production-candidate",
      PUBLIC_CONTAINER: `${target.publicEntry.containerPrefix}${SHA.slice(0, 8)}`,
    }),
    target,
  );
  assert.equal(report.status, "passed");
  assert.equal(
    report.runtime.activeCustomerConfig.datasetVersion,
    ACTIVE_DATASET_VERSION_NOT_APPLICABLE,
  );
  assert.equal(report.publicEntry.gitSha, SHA);
});

test("async preflight preserves a bounded stage and failure reason without stderr contents", async () => {
  for (const mode of ["timeout", "exit", "invalid", "stderr-limit"]) {
    let killed = false;
    const promise = runTargetPreflightAsync("customer-test-133", {
      timeoutMs: 20,
      localIdentity: LOCAL_IDENTITY,
      spawnCommand: () => {
        const child = new EventEmitter();
        child.stdout = new PassThrough();
        child.stderr = new PassThrough();
        child.stdin = new EventEmitter();
        child.kill = () => { killed = true; };
        child.stdin.end = () => queueMicrotask(() => {
          child.stderr.write("PLUSH_PREFLIGHT_STA");
          child.stderr.write("GE=retention\nsecret=do-not-log\nPLUSH_PREFLIGHT_STAGE=secret_value\n");
          if (mode === "stderr-limit") child.stderr.write("x".repeat(1024 * 1024));
          if (mode === "exit") child.emit("close", 141);
          if (mode === "invalid") { child.stdout.write("private invalid report"); child.emit("close", 0); }
        });
        return child;
      },
    });
    await assert.rejects(promise, (error) => {
      assert.equal(error.preflightDiagnostic.stage, "retention");
      assert.equal(error.preflightDiagnostic.transport, "local");
      assert(error.preflightDiagnostic.elapsedMs >= 0);
      const codes = { timeout: "timeout", exit: "process_failed", invalid: "invalid_report", "stderr-limit": "output_limit" };
      assert.equal(error.preflightDiagnostic.code, `target_preflight_${codes[mode]}`);
      assert.doesNotMatch(JSON.stringify(error) + error.message, /secret|do-not-log|private/u);
      return true;
    });
    assert.equal(killed, ["timeout", "stderr-limit"].includes(mode));
  }
});


test("timed-out local preflight terminates its child process group", async (t) => {
  if (process.platform === "win32") return;
  const root = mkdtempSync(path.join(tmpdir(), "plush-preflight-children-"));
  const heartbeat = path.join(root, "heartbeat");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let closed;
  const leaf = `const fs=require('node:fs');setInterval(()=>fs.appendFileSync(${JSON.stringify(heartbeat)},'.'),10)`;
  await assert.rejects(runTargetPreflightAsync("demo-133", {
    localIdentity: LOCAL_IDENTITY,
    timeoutMs: 500,
    spawnCommand: (_command, _args, options) => {
      const child = spawn(process.execPath, ["-e", `
        process.stdin.resume();
        process.stderr.write('PLUSH_PREFLIGHT_STAGE=database\\n');
        require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(leaf)}],{stdio:'ignore'});
        setInterval(()=>{},1000);
      `], options);
      closed = new Promise((resolve) => child.once("close", resolve));
      return child;
    },
  }), /timed out/u);
  await closed;
  const stopped = readFileSync(heartbeat, "utf8");
  assert(stopped.length > 0);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(readFileSync(heartbeat, "utf8"), stopped);
});

test("database preflight reads one consistent snapshot and rejects incomplete results", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "plush-preflight-snapshot-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queryLog = path.join(root, "queries");
  const script = buildRemoteTargetPreflightScript(getDeploymentTarget("customer-test-133"));
  const database = script.slice(script.indexOf("preflight_stage database"), script.indexOf("preflight_stage backup"));
  const valid = "20261021142304|1|revision-1|release-1|";
  const cases = [
    { snapshot: valid, state: "active", database: "passed" },
    { snapshot: "|1|revision-1|release-1|", state: "active", database: "blocked" },
    { snapshot: "20261021142304|0|||", state: "absent", database: "blocked" },
    { snapshot: "20261021142304|2|revision-1|release-1|", state: "invalid", database: "blocked" },
    { snapshot: valid + "|unexpected", state: "invalid", database: "blocked" },
    { snapshot: valid + "\n" + valid, state: "invalid", database: "blocked" },
    { snapshot: valid, fail: true, state: "invalid", database: "blocked" },
  ];
  for (const item of cases) {
    writeFileSync(queryLog, "");
    const result = spawnSync("bash", ["-s"], {
      encoding: "utf8",
      env: { ...process.env, QUERY_LOG: queryLog, DB_SNAPSHOT: item.snapshot, DB_FAIL: item.fail ? "1" : "0" },
      input: `set -euo pipefail
migration_lock=/nonexistent/plush-retention-preflight-test
project=fixture
trial_target=none
migration_version=unknown
active_config_state=unknown
active_config_revision=unknown
active_config_product_version=unknown
active_dataset_version=unknown
database_status=passed
backup_tooling_status=passed
block() { :; }
preflight_stage() { :; }
docker() {
  if [[ "$1" == ps ]]; then printf '%s\\n' postgres; return; fi
  if [[ "$*" == *'command -v pg_dump'* ]]; then return; fi
  printf 'query\\n' >>"$QUERY_LOG"
  [[ "$DB_FAIL" == 0 ]] || return 1
  printf '%s\\n' "$DB_SNAPSHOT"
}
${database}
printf '%s\\n' "$database_status|$active_config_state|$migration_version|$active_config_revision|$active_dataset_version"
`,
      timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(queryLog, "utf8"), "query\n");
    const [databaseStatus, state, migration, revision, dataset] = result.stdout.trim().split("|");
    assert.equal(databaseStatus, item.database, JSON.stringify(item));
    assert.equal(state, item.state, JSON.stringify(item));
    if (item.database === "passed") {
      assert.equal(migration, "20261021142304");
      assert.equal(revision, "revision-1");
      assert.equal(dataset, ACTIVE_DATASET_VERSION_NOT_APPLICABLE);
    }
  }
});

test("public identity is checked after the real migration readback even when providers match", () => {
  const script = REMOTE_TARGET_PREFLIGHT_SCRIPT;
  const start = script.indexOf('if [[ "$public_entry_status" == pending ]]');
  assert(start > script.indexOf("preflight_stage database"));
  const check = script.slice(start, script.indexOf("preflight_stage report"));
  for (const database of ["plush_erp_demo_v1", "plush_erp_customer_test_v1"]) {
    const result = spawnSync("bash", ["-s"], { encoding: "utf8", input: `set -euo pipefail
public_entry_status=pending
database=${database}
public_endpoint=https://demo.yoyoosun.net
server_sha=${SHA}
migration_version=20260728100514
block() { echo "$1"; }
verify_release_runtime_identity() {
  [[ "$1" == "$public_endpoint" && "$2" == plush_erp_demo_v1 && "$3" == "$server_sha" && "$4" == 20260728100514 ]]
}
${check}
echo "$public_entry_status"` });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), database === "plush_erp_demo_v1" ? "passed" : "target_public_entry_runtime_mismatch\nblocked");
  }
});

test("system warning is non-blocking and both data disks must independently meet the minimum", () => {
  const GiB = 1024 ** 3;
  const data = { ROOT_AVAILABLE_BYTES: 30 * GiB, DOCKER_AVAILABLE_BYTES: 30 * GiB };
  for (const [available, status] of [
    [10 * GiB, "warning"], [15 * GiB - 1, "warning"], [15 * GiB, "passed"],
  ]) {
    const report = parseRemoteTargetPreflight(remoteReport({ ...data, SYSTEM_AVAILABLE_BYTES: available }));
    assert.equal(report.status, "passed");
    assert.deepEqual(report.blockers, []);
    assert.equal(report.capacity.system.status, status);
    assert.equal(report.capacity.docker.status, "passed");
    assert.equal(report.capacity.deploymentStatus, "passed");
  }
  for (const [key, value, code] of [
    ["SYSTEM_AVAILABLE_BYTES", 10 * GiB - 1, "target_system_disk_capacity_low"],
    ["DOCKER_AVAILABLE_BYTES", 30 * GiB - 1, "target_docker_disk_capacity_low"],
    ["ROOT_AVAILABLE_BYTES", 30 * GiB - 1, "target_disk_capacity_low"],
    ["SYSTEM_AVAILABLE_BYTES", "unknown", "target_system_disk_capacity_unknown"],
    ["DOCKER_AVAILABLE_BYTES", "unknown", "target_docker_disk_capacity_unknown"],
    ["ROOT_AVAILABLE_BYTES", "unknown", "target_capacity_unknown"],
  ]) {
    const input = { [key]: value };
    assert.throws(() => parseRemoteTargetPreflight(remoteReport(input)), /capacity evidence/u);
    const report = parseRemoteTargetPreflight(remoteReport({
      ...input, STATUS: "blocked", CAPACITY_STATUS: "blocked", BLOCKERS: code,
    }));
    assert.equal(report.capacity.status, "blocked");
    assert.deepEqual(report.blockers, [code]);
  }
  for (const bad of ["", "-1", "1 GiB", "9007199254740992"]) {
    assert.throws(() => parseRemoteTargetPreflight(remoteReport({ DOCKER_AVAILABLE_BYTES: bad })), /measurement/u);
  }
});

test("release writers use the same read-only disk probe and reject a missing or mismatched Docker mount", () => {
  const helper = readFileSync(new URL("./release-runtime-identity.sh", import.meta.url), "utf8");
  const { capacity } = getDeploymentTarget("demo-133");
  assert.ok(REMOTE_TARGET_PREFLIGHT_SCRIPT.includes(helper));
  assert.ok(REMOTE_TARGET_PREFLIGHT_SCRIPT.includes("system_minimum_available_bytes=" + capacity.systemMinimumAvailableBytes));
  for (const name of ["promotion", "code-rollback", "target-initialization", "database-rebuild"]) {
    const script = readFileSync(new URL("./remote-" + name + ".sh", import.meta.url), "utf8");
    assert.ok(script.includes("minimum_available_bytes=" + capacity.minimumAvailableBytes));
    const check = script.indexOf('verify_release_capacity "$root" "$minimum_available_bytes" || fail');
    assert.ok(check > script.indexOf('source "$identity_helper"') && script.includes('source "$identity_helper"'), name);
    assert.ok(check < script.indexOf(name === "database-rebuild" ? "pg_dump -Fc" : "docker load --input"), name);
  }
  const fixture = mkdtempSync(path.join(tmpdir(), "capacity-"));
  try {
    const probe = [
      "set -euo pipefail",
      helper,
      'docker() { [[ "$*" == "info --format {{.DockerRootDir}}" && "$CASE" != unavailable ]] && echo "$FIXTURE"; }',
      'mountpoint() { [[ "$*" == "-q /srv/nvme-data" && "$CASE" != unmounted ]]; }',
      'stat() { if [[ "$3" == /srv/nvme-data && "$CASE" == mismatch ]]; then echo 2; else echo 1; fi; }',
      'df() { local dest="${!#}"; printf "Available\\n"; case "$dest" in',
      '  /) echo "$SYSTEM" ;; "$FIXTURE") echo "$DOCKER" ;; "$FIXTURE/deploy") echo "$DEPLOY" ;; *) return 1 ;; esac; }',
      'verify_release_capacity "$FIXTURE/deploy/missing" "$DEPLOY_MIN"',
    ].join("\n");
    const GiB = 1024 ** 3;
    mkdirSync(path.join(fixture, "deploy"));
    for (const [overrides, failure] of [
      [{}, ""],
      [{ SYSTEM: 10 * GiB - 1 }, "system_disk_capacity_low"],
      [{ DEPLOY: 30 * GiB - 1 }, "disk_capacity_low"],
      [{ DOCKER: 30 * GiB - 1 }, "docker_disk_capacity_low"],
      [{ DOCKER: "bad" }, "docker_disk_capacity_unknown"],
      ...["unavailable", "unmounted", "mismatch"].map((CASE) => [{ CASE }, "docker_disk_capacity_unknown"]),
    ]) {
      const result = spawnSync("bash", ["-s"], {
        input: probe, encoding: "utf8", timeout: 5000,
        env: {
          ...process.env, FIXTURE: fixture, CASE: "ready", SYSTEM: capacity.systemMinimumAvailableBytes,
          DEPLOY_MIN: capacity.minimumAvailableBytes, DEPLOY: 30 * GiB, DOCKER: 30 * GiB, ...overrides,
        },
      });
      assert.equal(result.status, failure ? 1 : 0, result.stderr);
      assert.equal(result.stderr.trim(), failure ? "capacity check failed: " + failure : "");
    }
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test("即时升级预检区分发布锁占用、检查失败和只读轮换，不创建锁文件", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "promotion-preflight-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "run"));
  const lock = path.join(root, "run/promotion.lock");
  function check(checkPromotionLock, code) {
    const source = buildRemoteTargetPreflightScript(getDeploymentTarget("demo-133"), { checkPromotionLock });
    const probe = source.slice(source.indexOf("preflight_stage report"), source.indexOf("blockers_csv=none"));
    const result = spawnSync("bash", ["-c", [
      "set -euo pipefail",
      "preflight_stage() { :; }",
      'plain_file() { [[ -f "$1" && ! -L "$1" ]]; }',
      'block() { echo "$1"; }',
      'flock() { [[ "$*" == "-s -n -E 75 9" ]] || exit 2; return "$code"; }',
      probe,
    ].join("\n")], { encoding: "utf8", env: { ...process.env, root, code: String(code) } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  assert.equal(check(true, 75), "");
  assert.equal(existsSync(lock), false);
  writeFileSync(lock, "preserved");
  assert.equal(check(false, 75), "");
  assert.equal(check(true, 0), "");
  assert.equal(check(true, 75), "target_promotion_lock_held");
  assert.equal(check(true, 1), "target_promotion_lock_unavailable");
  assert.equal(readFileSync(lock, "utf8"), "preserved");
});
