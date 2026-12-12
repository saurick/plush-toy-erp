#!/usr/bin/env node

import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import {
  consumeDeliveryOperationStore,
  listDeliveryOperations,
  readDeliveryOperation,
  reconcileDeliveryOperationFromTerminalReceipt,
  persistDeliveryOperationReceipt,
  resolveDeliveryOperationStore,
  transitionDeliveryOperation,
} from "./delivery-operation-store.mjs";
import { getDeploymentTarget } from "./deployment-targets.mjs";
import {
  assertLocalRsync,
  buildFixedTargetRsyncTransfer,
} from "./fixed-target-rsync.mjs";
import { readPromotionPlan } from "./promotion-controller.mjs";
import {
  isInitialCustomerConfigActivationTransition,
  validatePromotionManifest,
} from "./promotion-manifest.mjs";
import { assertReleaseArtifactManifest } from "./release-artifact-bundle.mjs";
import {
  sha256File,
  validateReleaseArtifactBinding,
  validateReleaseManifest,
  validateReleaseRehearsalReceipt,
} from "./release-catalog.mjs";
import { runTargetPreflight } from "./target-preflight.mjs";
import {
  isTargetInitializationManifest,
  validateTargetInitializationManifest,
} from "./target-initialization-manifest.mjs";
import { runTargetInitializationPreflight } from "./target-initialization-preflight.mjs";
import { classifyGitAncestryRelation } from "./git-ancestry-relation.mjs";
import { readPromotionServiceScope } from "./promotion-service-scope.mjs";
import { validateRemoteStageTimings } from "./remote-stage-timings.mjs";
import {
  buildTargetReleaseCacheIdentity,
  cleanupPreparedTargetReleaseIncoming,
  estimateAvoidedTransferDuration,
  prepareTargetReleaseIncoming,
  probeTargetReleaseCache,
} from "./target-release-cache.mjs";
import {
  TARGET_RELEASE_FETCH_FILE,
  requireTargetReleaseFetchCredential,
  validateTargetReleaseFetch,
} from "./target-release-fetch.mjs";

export const REMOTE_PROMOTION_RECEIPT_CONTRACT =
  "plush.remote-promotion-receipt/v6";
export const REMOTE_TARGET_INITIALIZATION_RECEIPT_CONTRACT =
  "plush.remote-target-initialization-receipt/v3";
export const TARGET_INITIALIZATION_RECEIPT_FILE_SUFFIX =
  ".target-initialization.json";

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const SHA_PATTERN = /^[0-9a-f]{40}$/u;
const SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const IMAGE_ID_PATTERN = /^sha256:[0-9a-f]{64}$/u;
const ISSUE_PATTERN = /^(?:none|[a-z][a-z0-9_]{2,63})$/u;
const MAX_RECEIPT_BYTES = 256 * 1024;

export function consumeTargetReleaseFetchCredential(env = process.env) {
  const token = env.PLUSH_GITLAB_TARGET_FETCH_TOKEN;
  delete env.PLUSH_GITLAB_TOKEN;
  delete env.PLUSH_GITLAB_TARGET_FETCH_TOKEN;
  return token;
}

const PROMOTION_STAGE_IDS = Object.freeze([
  "artifact_fetch",
  "package_verification",
  "capacity_recheck",
  "release_materialization",
  "image_load_and_readback",
  "runtime_dependency_preflight",
  "maintenance_window",
  "fresh_backup_and_restore_check",
  "env_and_static_preflight",
  "migration_plan",
  "migration_apply_started",
  "migration_applied",
  "compose_start",
  "runtime_verified",
  "public_entry_switch",
  "current_source_switch",
]);
const TARGET_INITIALIZATION_STAGE_IDS = Object.freeze([
  "artifact_fetch",
  "package_verification",
  "release_materialization",
  "image_load_and_readback",
  "runtime_secret_materialization",
  "static_preflight",
  "database_start",
  "migration_apply_started",
  "administrator_bootstrap",
  "compose_start",
  "runtime_verified",
  "basic_smoke",
  "backup_restore_check",
  "public_entry_switch",
  "current_source_switch",
  "passed",
]);
const TRANSFER_FILES = Object.freeze([
  "checksums.sha256",
  "promotion-manifest.json",
  "release-artifact.json",
  "release-manifest.json",
  "release-rehearsal.json",
  "remote-promotion.sh",
  "remote-release-acquire.sh",
  "sbom.cdx.json",
  "server-image.tar",
  "source.tar",
  TARGET_RELEASE_FETCH_FILE,
  "web-image.tar",
]);
const CONTROL_TRANSFER_FILES = Object.freeze([
  "promotion-manifest.json",
  "remote-promotion.sh",
  "remote-release-acquire.sh",
  TARGET_RELEASE_FETCH_FILE,
  "transfer-checksums.sha256",
]);

function hasExactKeys(value, expected) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return (
    actual.length === wanted.length &&
    actual.every((key, index) => key === wanted[index])
  );
}

function runChecked(runCommand, command, args, options, label) {
  const result = runCommand(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  if (result.error) {
    throw new Error(`${label} could not start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit ${String(result.status)}`);
  }
  return result;
}

function targetAcquisitionMetrics(receipt) {
  if (
    receipt?.acquisition?.mode !== "gitlab_internal" ||
    !Number.isSafeInteger(receipt.acquisition.downloadedBytes) ||
    receipt.acquisition.downloadedBytes <= 0
  ) {
    return {};
  }
  const stageDuration = Array.isArray(receipt.timings)
    ? receipt.timings.find(
        (item) => item?.id === "artifact_fetch" && item?.status === "passed",
      )?.durationMs
    : undefined;
  const durationMs = Number.isSafeInteger(receipt.acquisition.durationMs)
    ? receipt.acquisition.durationMs
    : stageDuration;
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) {
    return {};
  }
  return {
    targetAcquisitionDurationMs: durationMs,
    targetAcquisitionBytesPerSecond: Math.round(
      (receipt.acquisition.downloadedBytes * 1000) / durationMs,
    ),
  };
}

function safeBundleFile(bundleDir, relativeFile) {
  const candidate = path.resolve(bundleDir, relativeFile);
  if (!candidate.startsWith(`${bundleDir}${path.sep}`)) {
    throw new Error("release artifact file escapes its bundle");
  }
  const stat = lstatSync(candidate);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("release artifact file is not a plain file");
  }
  return candidate;
}

function copyBoundedFile(source, destination, maximumBytes = 2 * 1024 ** 3) {
  const stat = lstatSync(source);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size <= 0 ||
    stat.size > maximumBytes
  ) {
    throw new Error("promotion transfer input is invalid or too large");
  }
  copyFileSync(source, destination);
}

function sourceFileAtCommit(repoRoot, gitSha, relativeFile, runCommand) {
  const result = runChecked(
    runCommand,
    "git",
    ["show", `${gitSha}:${relativeFile}`],
    { cwd: repoRoot },
    `read committed ${relativeFile}`,
  );
  return String(result.stdout || "");
}

export function preparePromotionTransfer(
  { repoRoot, bundleDir, releaseManifestPath, promotionPlan, destination },
  { runCommand = spawnSync, cachedPackage = false } = {},
) {
  const root = realpathSync(repoRoot);
  const bundle = realpathSync(bundleDir);
  const plan = isTargetInitializationManifest(promotionPlan)
    ? validateTargetInitializationManifest(promotionPlan)
    : validatePromotionManifest(promotionPlan);
  if (plan.status !== "eligible") {
    throw new Error("only an eligible promotion plan can be transferred");
  }
  const releaseManifestFile = realpathSync(releaseManifestPath);
  const releaseManifest = validateReleaseManifest(
    JSON.parse(readFileSync(releaseManifestFile, "utf8")),
  );
  if (
    releaseManifest.gitSha !== plan.release.gitSha ||
    releaseManifest.version !== plan.release.version ||
    sha256File(releaseManifestFile) !== plan.release.manifestSha256
  ) {
    throw new Error("release manifest does not match the promotion plan");
  }
  const artifactFile = safeBundleFile(bundle, "release-artifact.json");
  const artifact = assertReleaseArtifactManifest(
    JSON.parse(readFileSync(artifactFile, "utf8")),
  );
  validateReleaseArtifactBinding(
    releaseManifest,
    artifact,
    sha256File(artifactFile),
  );
  if (artifact?.git?.commit !== releaseManifest.gitSha) {
    throw new Error("release artifact does not match the immutable release");
  }
  const rehearsalFile = safeBundleFile(bundle, "release-rehearsal.json");
  const rehearsalReceipt = validateReleaseRehearsalReceipt(
    JSON.parse(readFileSync(rehearsalFile, "utf8")),
    artifact,
    {
      sha: releaseManifest.gitSha,
      version: releaseManifest.version,
      customer: "yoyoosun",
    },
  );
  if (
    sha256File(rehearsalFile) !== releaseManifest.rehearsal.receiptSha256 ||
    sha256File(rehearsalFile) !== plan.release.rehearsalReceiptSha256 ||
    plan.release.rehearsalReceiptFile !== "release-rehearsal.json" ||
    rehearsalReceipt.git.commit !== plan.release.gitSha
  ) {
    throw new Error(
      "release rehearsal receipt does not match the promotion plan",
    );
  }
  const checksumsFile = safeBundleFile(bundle, "checksums.sha256");
  const fetchFile = safeBundleFile(bundle, TARGET_RELEASE_FETCH_FILE);
  const fetch = validateTargetReleaseFetch(
    JSON.parse(readFileSync(fetchFile, "utf8")),
  );
  if (
    fetch.gitSha !== releaseManifest.gitSha ||
    fetch.version !== releaseManifest.version ||
    fetch.formal.files.find((file) => file.name === "release-artifact.json")
      ?.sha256 !== sha256File(artifactFile) ||
    fetch.formal.files.find((file) => file.name === "release-manifest.json")
      ?.sha256 !== sha256File(releaseManifestFile) ||
    fetch.formal.files.find((file) => file.name === "release-rehearsal.json")
      ?.sha256 !== sha256File(rehearsalFile) ||
    fetch.formal.files.find((file) => file.name === "checksums.sha256")
      ?.sha256 !== sha256File(checksumsFile)
  ) {
    throw new Error("target-direct release descriptor does not match the plan");
  }

  runChecked(
    runCommand,
    "git",
    ["cat-file", "-e", `${releaseManifest.gitSha}^{commit}`],
    { cwd: root },
    "verify release commit",
  );
  runChecked(
    runCommand,
    "git",
    ["merge-base", "--is-ancestor", releaseManifest.gitSha, "origin/main"],
    { cwd: root },
    "verify release is reachable from origin/main",
  );

  if (existsSync(destination)) {
    throw new Error("promotion transfer destination already exists");
  }
  mkdirSync(destination, { recursive: true, mode: 0o700 });
  try {
    copyBoundedFile(
      fetchFile,
      path.join(destination, TARGET_RELEASE_FETCH_FILE),
      512 * 1024,
    );
    writeFileSync(
      path.join(destination, "promotion-manifest.json"),
      `${JSON.stringify(plan, null, 2)}\n`,
      { mode: 0o600 },
    );
    const remoteScriptRelative = isTargetInitializationManifest(plan)
      ? "scripts/deploy/remote-target-initialization.sh"
      : "scripts/deploy/remote-promotion.sh";
    const remoteScript = sourceFileAtCommit(root, releaseManifest.gitSha, remoteScriptRelative, runCommand);
    // Earlier executors can issue a success receipt after a provider-only check.
    // Check the selected source before transferring any control or secret.
    if (!remoteScript.includes('EXPECTED_MIGRATION_VERSION="$migration_readback"') ||
        !sourceFileAtCommit(root, releaseManifest.gitSha,
          "deployments/yoyoosun/scripts/cutover-public-web.sh", runCommand)
          .includes('verify_release_runtime_identity "$endpoint"') ||
        !sourceFileAtCommit(root, releaseManifest.gitSha,
          "scripts/deploy/release-runtime-identity.sh", runCommand).includes("/readyz/runtime-identity")) {
      throw new Error("candidate does not support public runtime identity verification");
    }
    writeFileSync(path.join(destination, "remote-promotion.sh"), remoteScript, { mode: 0o600 });
    writeFileSync(
      path.join(destination, "remote-release-acquire.sh"),
      sourceFileAtCommit(
        root,
        releaseManifest.gitSha,
        "scripts/deploy/remote-release-acquire.sh",
        runCommand,
      ),
      { mode: 0o600 },
    );
    const immutableChecksums = {
      "checksums.sha256": sha256File(checksumsFile),
      "release-manifest.json": sha256File(releaseManifestFile),
      "release-rehearsal.json": sha256File(rehearsalFile),
      "release-artifact.json": sha256File(artifactFile),
      "sbom.cdx.json": artifact.sbom.sha256,
      "server-image.tar": artifact.images.find(
        (image) => image.kind === "server",
      ).archive.sha256,
      "source.tar": releaseManifest.artifact.sourceArchiveSha256,
      [TARGET_RELEASE_FETCH_FILE]: sha256File(fetchFile),
      "web-image.tar": artifact.images.find((image) => image.kind === "web")
        .archive.sha256,
    };
    const checksumLines = TRANSFER_FILES.map((file) => {
      const digest =
        immutableChecksums[file] || sha256File(path.join(destination, file));
      return `${digest}  ${file}`;
    });
    writeFileSync(
      path.join(destination, "transfer-checksums.sha256"),
      `${checksumLines.join("\n")}\n`,
      { mode: 0o600 },
    );
    const files = [...CONTROL_TRANSFER_FILES];
    return {
      schemaVersion: "plush.promotion-transfer/v1",
      gitSha: releaseManifest.gitSha,
      version: releaseManifest.version,
      operationId: plan.operationId,
      imageDigests: Object.fromEntries(
        releaseManifest.images.map((image) => [image.kind, image.digest]),
      ),
      imageArchiveBytes: Object.fromEntries(
        artifact.images.map((image) => [image.kind, image.archive.sizeBytes]),
      ),
      buildPerformance: artifact?.performance?.build || null,
      cachedPackage,
      acquisitionExpectedBytes: cachedPackage
        ? 0
        : fetch.formal.files.reduce((total, file) => total + file.size, 0) +
          fetch.source.file.size,
      files,
      totalBytes: files.reduce(
        (total, file) => total + statSync(path.join(destination, file)).size,
        0,
      ),
      redaction: {
        containsSecrets: false,
        containsCredentials: false,
        containsAbsolutePaths: false,
      },
    };
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}

const INITIALIZATION_SECRET_KEYS = Object.freeze([
  "POSTGRES_PASSWORD",
  "POSTGRES_APP_PASSWORD",
  "POSTGRES_MIGRATOR_PASSWORD",
  "POSTGRES_BACKUP_PASSWORD",
  "APP_JWT_SECRET",
  "APP_ADMIN_PASSWORD",
]);

function generateTargetInitializationSecrets() {
  return Object.freeze({
    POSTGRES_PASSWORD: randomBytes(32).toString("base64url"),
    POSTGRES_APP_PASSWORD: randomBytes(32).toString("base64url"),
    POSTGRES_MIGRATOR_PASSWORD: randomBytes(32).toString("base64url"),
    POSTGRES_BACKUP_PASSWORD: randomBytes(32).toString("base64url"),
    APP_JWT_SECRET: randomBytes(48).toString("base64url"),
    APP_ADMIN_PASSWORD: `A${randomBytes(8).toString("hex")}a9`,
  });
}

function validateTargetInitializationSecrets(value) {
  if (!hasExactKeys(value, INITIALIZATION_SECRET_KEYS)) {
    throw new Error("target initialization secret bundle is invalid");
  }
  for (const key of INITIALIZATION_SECRET_KEYS.slice(0, -1)) {
    if (!/^[A-Za-z0-9._~-]{20,128}$/u.test(String(value[key] || ""))) {
      throw new Error("target initialization runtime secret shape is invalid");
    }
  }
  if (!/^[A-Za-z0-9!._~-]{8,20}$/u.test(value.APP_ADMIN_PASSWORD)) {
    throw new Error(
      "target initialization administrator secret shape is invalid",
    );
  }
  return value;
}

function writeTargetInitializationSecrets(destination, value) {
  const secrets = validateTargetInitializationSecrets(value);
  const file = path.join(destination, "target-initialization.secret");
  writeFileSync(
    file,
    `${INITIALIZATION_SECRET_KEYS.map((key) => `${key}=${secrets[key]}`).join("\n")}\n`,
    { encoding: "utf8", flag: "wx", mode: 0o600 },
  );
  return file;
}

function persistTargetBootstrapAccess(store, targetKey, operationId, password) {
  const directory = path.join(store, "access");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = path.join(
    directory,
    `${targetKey}-${operationId}.initial-admin-password`,
  );
  writeFileSync(file, `${password}\n`, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600,
  });
  return file;
}

const PREPARE_TARGET_INITIALIZATION_ROOT = String.raw`set -Eeuo pipefail
umask 077
operation_id="$1"
target="$2"
case "$target" in
  demo-133) root=/root/deploy/plush-toy-erp-demo-v1 ;;
  customer-test-133) root=/root/deploy/plush-toy-erp-test-v1 ;;
  production-133) root=/root/deploy/plush-toy-erp-production ;;
  *) exit 64 ;;
esac
[[ "$operation_id" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$ ]]
[[ ! -e "$root" && ! -L "$root" ]]
created=0
cleanup() {
  local code=$?
  trap - ERR
  if [[ "$created" == 1 ]]; then
    rm -f -- "$root/.initialization-owner.json.next" "$root/.initialization-owner.json" 2>/dev/null || true
    rmdir "$root/incoming/$operation_id" "$root/incoming" "$root" 2>/dev/null || true
  fi
  exit "$code"
}
trap cleanup ERR
mkdir "$root"
created=1
chmod 700 "$root"
jq -n --arg schemaVersion "plush.target-initialization-owner/v1" --arg operationId "$operation_id" --arg target "$target" \
  '{schemaVersion:$schemaVersion,operationId:$operationId,target:$target}' >"$root/.initialization-owner.json.next"
chmod 600 "$root/.initialization-owner.json.next"
mv "$root/.initialization-owner.json.next" "$root/.initialization-owner.json"
mkdir -p "$root/incoming/$operation_id"
chmod 700 "$root/incoming" "$root/incoming/$operation_id"
trap - ERR
`;

const CLEANUP_TARGET_INITIALIZATION_ROOT = String.raw`set -euo pipefail
operation_id="$1"
target="$2"
case "$target" in
  demo-133) root=/root/deploy/plush-toy-erp-demo-v1 ;;
  customer-test-133) root=/root/deploy/plush-toy-erp-test-v1 ;;
  production-133) root=/root/deploy/plush-toy-erp-production ;;
  *) exit 64 ;;
esac
marker=$root/.initialization-owner.json
[[ "$operation_id" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$ ]]
[[ -e "$root" || -L "$root" ]] || exit 0
[[ -d "$root" && ! -L "$root" && -f "$marker" && ! -L "$marker" ]]
[[ "$(stat -c '%u' "$root")" == "$(id -u)" && "$(stat -c '%u' "$marker")" == "$(id -u)" ]]
jq -e --arg operationId "$operation_id" --arg target "$target" \
  '.schemaVersion == "plush.target-initialization-owner/v1" and .operationId == $operationId and .target == $target' \
  "$marker" >/dev/null
rm -rf -- "$root"
[[ ! -e "$root" && ! -L "$root" ]]
`;

export function validateRemoteTargetInitializationReceipt(receipt, expected) {
  const serverContentId = String(receipt?.images?.serverContentId || "");
  const webContentId = String(receipt?.images?.webContentId || "");
  const backupSha256 = String(receipt?.rollbackPoint?.backupSha256 || "");
  const backupSizeBytes = receipt?.rollbackPoint?.backupSizeBytes;
  const failedBackup =
    backupSha256 === "none" &&
    backupSizeBytes === 0 &&
    receipt?.rollbackPoint?.restoreChecked === false;
  const passedBackup =
    SHA256_PATTERN.test(backupSha256) &&
    Number.isSafeInteger(backupSizeBytes) &&
    backupSizeBytes > 0 &&
    receipt?.rollbackPoint?.restoreChecked === true;
  const acquisitionCompleted =
    receipt?.acquisition?.mode === "gitlab_internal" &&
    receipt?.acquisition?.expectedBytes === expected.acquisitionExpectedBytes &&
    receipt?.acquisition?.downloadedBytes ===
      expected.acquisitionExpectedBytes &&
    Number.isSafeInteger(receipt?.acquisition?.durationMs) &&
    receipt.acquisition.durationMs > 0 &&
    receipt?.acquisition?.catalogAndChecksumsVerified === true;
  const acquisitionFailedAtFetch =
    receipt?.stage === "artifact_fetch" &&
    receipt?.acquisition?.mode === "none" &&
    receipt?.acquisition?.downloadedBytes === 0 &&
    [0, expected.acquisitionExpectedBytes].includes(
      receipt?.acquisition?.expectedBytes,
    ) &&
    receipt?.acquisition?.catalogAndChecksumsVerified === false;
  if (
    !hasExactKeys(receipt, [
      "before",
      "acquisition",
      "bootstrap",
      "checks",
      "finishedAt",
      "gitSha",
      "images",
      "initializationFingerprint",
      "issueCode",
      "migration",
      "notProven",
      "operationId",
      "redaction",
      "releaseManifestSha256",
      "releaseRehearsalSha256",
      "rollback",
      "rollbackPoint",
      "schemaVersion",
      "stage",
      "status",
      "target",
      "version",
    ]) ||
    !hasExactKeys(receipt?.before, ["targetState"]) ||
    !hasExactKeys(receipt?.acquisition, [
      "catalogAndChecksumsVerified",
      "credentialCleanupProven",
      "downloadedBytes",
      "durationMs",
      "expectedBytes",
      "mode",
    ]) ||
    !hasExactKeys(receipt?.images, ["serverContentId", "webContentId"]) ||
    !hasExactKeys(receipt?.migration, [
      "applyStarted",
      "automaticDownMigration",
      "readback",
    ]) ||
    !hasExactKeys(receipt?.bootstrap, [
      "completed",
      "secretPersistedOnTarget",
      "started",
    ]) ||
    !hasExactKeys(receipt?.rollbackPoint, [
      "backupAlias",
      "backupSha256",
      "backupSizeBytes",
      "restoreChecked",
    ]) ||
    !hasExactKeys(receipt?.checks, [
      "backupRestore",
      "basicSmoke",
      "dataEnvironment",
      "health",
      "publicEntry",
      "ready",
      "releaseIdentity",
      "staticConfig",
    ]) ||
    !hasExactKeys(receipt?.rollback, [
      "complete",
      "preservesOtherTargets",
      "retainedTarget",
    ]) ||
    !hasExactKeys(receipt?.redaction, [
      "containsAbsolutePaths",
      "containsCredentials",
      "containsRawEnvironmentValues",
      "containsRawLogs",
      "containsSecrets",
    ]) ||
    receipt?.schemaVersion !== REMOTE_TARGET_INITIALIZATION_RECEIPT_CONTRACT ||
    !["passed", "failed", "not_proven"].includes(receipt?.status) ||
    receipt?.operationId !== expected.operationId ||
    receipt?.target !== expected.targetKey ||
    receipt?.gitSha !== expected.gitSha ||
    receipt?.version !== expected.version ||
    receipt?.releaseManifestSha256 !== expected.releaseManifestSha256 ||
    receipt?.releaseRehearsalSha256 !== expected.releaseRehearsalSha256 ||
    receipt?.initializationFingerprint !== expected.initializationFingerprint ||
    receipt?.before?.targetState !== "absent" ||
    !["none", "gitlab_internal"].includes(receipt?.acquisition?.mode) ||
    !Number.isSafeInteger(receipt?.acquisition?.downloadedBytes) ||
    receipt.acquisition.downloadedBytes < 0 ||
    !Number.isSafeInteger(receipt?.acquisition?.expectedBytes) ||
    receipt.acquisition.expectedBytes < 0 ||
    !Number.isSafeInteger(receipt?.acquisition?.durationMs) ||
    receipt.acquisition.durationMs < 0 ||
    typeof receipt?.acquisition?.catalogAndChecksumsVerified !== "boolean" ||
    typeof receipt?.acquisition?.credentialCleanupProven !== "boolean" ||
    (!acquisitionCompleted && !acquisitionFailedAtFetch) ||
    receipt?.rollbackPoint?.backupAlias !==
      `initial-${expected.gitSha.slice(0, 12)}-${expected.operationId}` ||
    receipt?.migration?.automaticDownMigration !== false ||
    typeof receipt?.bootstrap?.secretPersistedOnTarget !== "boolean" ||
    receipt?.rollback?.preservesOtherTargets !== true ||
    !ISSUE_PATTERN.test(String(receipt?.issueCode || "")) ||
    !TARGET_INITIALIZATION_STAGE_IDS.includes(receipt?.stage) ||
    typeof receipt?.migration?.applyStarted !== "boolean" ||
    typeof receipt?.bootstrap?.started !== "boolean" ||
    typeof receipt?.bootstrap?.completed !== "boolean" ||
    typeof receipt?.rollback?.complete !== "boolean" ||
    typeof receipt?.rollback?.retainedTarget !== "boolean" ||
    !Array.isArray(receipt?.notProven) ||
    receipt.notProven.length !== 2 ||
    receipt?.redaction?.containsSecrets !== false ||
    receipt?.redaction?.containsCredentials !== false ||
    receipt?.redaction?.containsAbsolutePaths !== false ||
    receipt?.redaction?.containsRawEnvironmentValues !== false ||
    receipt?.redaction?.containsRawLogs !== false ||
    typeof receipt?.finishedAt !== "string" ||
    Number.isNaN(Date.parse(receipt.finishedAt)) ||
    JSON.stringify(receipt).length > MAX_RECEIPT_BYTES ||
    !(failedBackup || passedBackup)
  ) {
    throw new Error("remote target initialization receipt contract is invalid");
  }
  const passed = receipt.status === "passed";
  const failedAtFetch = receipt.stage === "artifact_fetch";
  const fetchHasNoSideEffects =
    serverContentId === "unknown" &&
    webContentId === "unknown" &&
    receipt.migration.applyStarted === false &&
    receipt.migration.readback === "unknown" &&
    receipt.bootstrap.started === false &&
    receipt.bootstrap.completed === false &&
    Object.values(receipt.checks).every((value) => value === false) &&
    failedBackup;
  if (
    (passed &&
      (receipt.issueCode !== "none" ||
        !IMAGE_ID_PATTERN.test(serverContentId) ||
        !IMAGE_ID_PATTERN.test(webContentId) ||
        !passedBackup ||
        receipt.migration.readback !== expected.migration ||
        !receipt.migration.applyStarted ||
        !receipt.bootstrap.started ||
        !receipt.bootstrap.completed ||
        receipt.bootstrap.secretPersistedOnTarget ||
        !receipt.acquisition.credentialCleanupProven ||
        !acquisitionCompleted ||
        !receipt.rollback.complete ||
        !receipt.rollback.retainedTarget ||
        Object.values(receipt.checks).some((value) => value !== true))) ||
    (!passed &&
      (receipt.issueCode === "none" ||
        receipt.rollback.retainedTarget ||
        (receipt.status === "failed" &&
          (!receipt.rollback.complete ||
            !receipt.acquisition.credentialCleanupProven ||
            receipt.bootstrap.secretPersistedOnTarget)) ||
        (failedAtFetch && !fetchHasNoSideEffects)))
  ) {
    throw new Error(
      "remote target initialization receipt status is inconsistent",
    );
  }
  return receipt;
}

function initializationTerminalIssue(status) {
  if (status === "passed") return [];
  return [
    {
      code:
        status === "failed"
          ? "target_initialization_failed"
          : "target_initialization_outcome_unknown",
      level: "error",
      message:
        status === "failed"
          ? "目标初始化失败且已完成精确回滚，未自动重试"
          : "目标初始化结果或回滚状态未知，必须先读回",
    },
  ];
}

function executeTargetInitialization(
  {
    root,
    store,
    operation,
    plan,
    bundleDir,
    releaseManifestPath,
    confirmation,
  },
  {
    runCommand,
    runInitializationPreflight,
    now,
    createInitializationSecrets,
    fetchToken,
  },
) {
  const immediate = runInitializationPreflight(plan.target.key);
  if (
    immediate.status !== "eligible" ||
    immediate.target !== plan.target.key ||
    immediate.remote?.rootState !== "absent" ||
    immediate.blockers?.length !== 0 ||
    immediate.remote?.capacity?.availableBytes <
      immediate.remote?.capacity?.minimumAvailableBytes
  ) {
    operation = transitionDeliveryOperation(store, operation.id, {
      status: "blocked",
      message:
        "target initialization was blocked by the immediate pristine-target preflight",
      issues: (immediate.blockers?.length
        ? immediate.blockers
        : ["target_initialization_precondition_changed"]
      ).map((code) => ({
        code,
        level: "error",
        message: `目标初始化即时预检阻断：${code}`,
      })),
      now: now(),
    });
    return {
      schemaVersion: "plush.promotion-execution/v1",
      operation,
      targetWriteStarted: false,
      receipt: null,
    };
  }

  const transferRoot = path.join(
    store,
    "transfers",
    `${operation.id}-${operation.requestFingerprint.slice(0, 12)}-initialize`,
  );
  const target = getDeploymentTarget(plan.target.key);
  const sshArgs = fixedSshArgs(target);
  let accessFile = null;
  let remoteRootPreparationAttempted = false;
  let remoteExecutionInvoked = false;
  let validatedReceipt = null;
  let controlTransferDurationMs = 0;
  let controlTransferBytesPerSecond = 0;
  const targetFetchToken = requireTargetReleaseFetchCredential(fetchToken);
  try {
    const transfer = preparePromotionTransfer(
      {
        repoRoot: root,
        bundleDir,
        releaseManifestPath,
        promotionPlan: plan,
        destination: transferRoot,
      },
      { runCommand },
    );
    const secrets = validateTargetInitializationSecrets(
      createInitializationSecrets(),
    );
    const secretFile = writeTargetInitializationSecrets(transferRoot, secrets);
    transfer.files.push(path.basename(secretFile));
    transfer.totalBytes += statSync(secretFile).size;
    accessFile = persistTargetBootstrapAccess(
      store,
      plan.target.key,
      operation.id,
      secrets.APP_ADMIN_PASSWORD,
    );
    assertLocalRsync(runCommand);
    const rsyncTransfer = buildFixedTargetRsyncTransfer({
      target,
      operationId: operation.id,
      sourceFiles: transfer.files.map((file) => path.join(transferRoot, file)),
    });
    operation = transitionDeliveryOperation(store, operation.id, {
      status: "running",
      message:
        "pristine target initialization started with the fixed release contract",
      metadata: {
        ...operation.metadata,
        promotionMode: "initialize",
        controlTransferBytes: transfer.totalBytes,
        targetAcquisitionExpectedBytes: transfer.acquisitionExpectedBytes,
        bootstrapAccessStored: true,
      },
      now: now(),
    });
    remoteRootPreparationAttempted = true;
    runChecked(
      runCommand,
      "ssh",
      [...sshArgs, "bash", "-s", "--", operation.id, target.key],
      { input: PREPARE_TARGET_INITIALIZATION_ROOT, timeout: 30_000 },
      "prepare pristine target initialization root",
    );
    const controlTransferStartedAt = Date.now();
    try {
      runChecked(
        runCommand,
        rsyncTransfer.command,
        rsyncTransfer.args,
        { timeout: 10 * 60_000 },
        "transfer target initialization control package",
      );
    } finally {
      controlTransferDurationMs = Math.max(
        1,
        Date.now() - controlTransferStartedAt,
      );
      controlTransferBytesPerSecond = Math.round(
        (transfer.totalBytes * 1000) / controlTransferDurationMs,
      );
    }
    const remoteScript = `${target.filesystem.root}/incoming/${operation.id}/remote-promotion.sh`;
    remoteExecutionInvoked = true;
    const result = runCommand(
      "ssh",
      [
        ...sshArgs,
        "bash",
        remoteScript,
        "initialize",
        target.key,
        operation.id,
        operation.gitSha,
        operation.version,
        plan.release.manifestSha256,
        plan.release.rehearsalReceiptSha256,
        plan.fingerprint,
        confirmation,
      ],
      {
        encoding: "utf8",
        input: `${targetFetchToken}\n`,
        maxBuffer: 1024 * 1024,
        timeout: 60 * 60_000,
      },
    );
    try {
      validatedReceipt = validateRemoteTargetInitializationReceipt(
        JSON.parse(String(result.stdout || "").trim()),
        {
          operationId: operation.id,
          targetKey: target.key,
          gitSha: operation.gitSha,
          version: operation.version,
          migration: plan.release.migration.latest,
          releaseManifestSha256: plan.release.manifestSha256,
          releaseRehearsalSha256: plan.release.rehearsalReceiptSha256,
          initializationFingerprint: plan.fingerprint,
          acquisitionExpectedBytes: transfer.acquisitionExpectedBytes,
        },
      );
    } catch (error) {
      throw new Error(
        `remote initialization receipt is unavailable or invalid: ${error.message}`,
      );
    }
    if (result.error) {
      throw new Error(
        `remote target initialization SSH failed: ${result.error.message}`,
      );
    }
    if (
      (result.status === 0) !== (validatedReceipt.status === "passed") &&
      !(result.status !== 0 && validatedReceipt.status !== "passed")
    ) {
      throw new Error(
        "remote target initialization exit status contradicts its receipt",
      );
    }
    const receiptFile = persistDeliveryOperationReceipt(
      store,
      validatedReceipt,
    );
    if (
      validatedReceipt.status === "failed" &&
      validatedReceipt.rollback.complete &&
      accessFile &&
      existsSync(accessFile)
    ) {
      rmSync(accessFile);
    }
    operation = transitionDeliveryOperation(store, operation.id, {
      status: validatedReceipt.status,
      message:
        validatedReceipt.status === "passed"
          ? "pristine target initialization and public readback passed"
          : validatedReceipt.status === "failed"
            ? "target initialization failed and exact rollback passed"
            : "target initialization outcome requires readback",
      issues: initializationTerminalIssue(validatedReceipt.status),
      metadata: {
        ...operation.metadata,
        remoteStage: validatedReceipt.stage,
        backupSha256: validatedReceipt.rollbackPoint.backupSha256,
        backupSizeBytes: validatedReceipt.rollbackPoint.backupSizeBytes,
        migrationReadback: validatedReceipt.migration.readback,
        targetAcquisitionMode: validatedReceipt.acquisition.mode,
        targetAcquisitionBytes: validatedReceipt.acquisition.downloadedBytes,
        targetAcquisitionExpectedBytes:
          validatedReceipt.acquisition.expectedBytes,
        targetAcquisitionVerified:
          validatedReceipt.acquisition.catalogAndChecksumsVerified,
        ...targetAcquisitionMetrics(validatedReceipt),
        serverContentId: validatedReceipt.images.serverContentId,
        webContentId: validatedReceipt.images.webContentId,
        initializationReceiptFile: path.relative(store, receiptFile),
        initializationReceiptSha256: sha256File(receiptFile),
        controlTransferDurationMs,
        controlTransferBytesPerSecond,
        bootstrapAccessStored: Boolean(accessFile && existsSync(accessFile)),
      },
      now: now(),
    });
    return {
      schemaVersion: "plush.promotion-execution/v1",
      operation,
      targetWriteStarted: true,
      receipt: validatedReceipt,
    };
  } catch (error) {
    let cleanupProven = !remoteRootPreparationAttempted;
    if (remoteRootPreparationAttempted && !remoteExecutionInvoked) {
      try {
        runChecked(
          runCommand,
          "ssh",
          [...sshArgs, "bash", "-s", "--", operation.id, target.key],
          { input: CLEANUP_TARGET_INITIALIZATION_ROOT, timeout: 60_000 },
          "clean pristine target initialization root",
        );
        cleanupProven = true;
      } catch {
        cleanupProven = false;
      }
    }
    const terminalReceipt = validatedReceipt;
    const knownRolledBack =
      terminalReceipt?.status === "failed" && terminalReceipt.rollback.complete;
    const effectiveCleanupProven = cleanupProven || knownRolledBack;
    if (effectiveCleanupProven && accessFile && existsSync(accessFile)) {
      rmSync(accessFile);
    }
    const current = readDeliveryOperation(store, operation.id);
    if (["ready", "launching", "running"].includes(current.status)) {
      const outcomeUnknown = remoteExecutionInvoked && !knownRolledBack;
      operation = transitionDeliveryOperation(store, operation.id, {
        status:
          outcomeUnknown || !effectiveCleanupProven ? "not_proven" : "failed",
        message:
          outcomeUnknown || !effectiveCleanupProven
            ? "target initialization result or cleanup is unproven; automatic retry is disabled"
            : remoteExecutionInvoked
              ? "target initialization failed and exact rollback passed"
              : "target initialization preparation or transfer failed before remote execution",
        issues: initializationTerminalIssue(
          outcomeUnknown || !effectiveCleanupProven ? "not_proven" : "failed",
        ),
        metadata: {
          ...operation.metadata,
          ...(controlTransferDurationMs > 0
            ? {
                controlTransferDurationMs,
                controlTransferBytesPerSecond,
              }
            : {}),
          bootstrapAccessStored: Boolean(accessFile && existsSync(accessFile)),
        },
        now: now(),
      });
    }
    if (!effectiveCleanupProven && !remoteExecutionInvoked) {
      throw new Error(
        `${error.message}; target initialization cleanup is unproven`,
      );
    }
    throw error;
  } finally {
    rmSync(transferRoot, { recursive: true, force: true });
  }
}

export function validateRemotePromotionReceipt(receipt, expected) {
  const beforeSha = String(receipt?.before?.runtimeSha || "");
  const serverContentId = String(receipt?.images?.serverContentId || "");
  const webContentId = String(receipt?.images?.webContentId || "");
  const backupSha256 = String(receipt?.rollbackPoint?.backupSha256 || "");
  const backupSizeBytes = receipt?.rollbackPoint?.backupSizeBytes;
  const optionalSha = (value) => value === "unknown" || SHA_PATTERN.test(value);
  const optionalImageId = (value) =>
    value === "unknown" || IMAGE_ID_PATTERN.test(value);
  const optionalBackup =
    (backupSha256 === "none" &&
      backupSizeBytes === 0 &&
      receipt?.rollbackPoint?.restoreChecked === false) ||
    (SHA256_PATTERN.test(backupSha256) &&
      Number.isSafeInteger(backupSizeBytes) &&
      backupSizeBytes > 0 &&
      receipt?.rollbackPoint?.restoreChecked === true);
  validateRemoteStageTimings({
    timings: receipt?.timings,
    status: receipt?.status,
    stage: receipt?.stage,
    durationMs: receipt?.durationMs,
    startedAt: receipt?.startedAt,
    finishedAt: receipt?.finishedAt,
    requiredStages: PROMOTION_STAGE_IDS,
  });
  if (
    !hasExactKeys(receipt, [
      "before",
      "acquisition",
      "cache",
      "checks",
      "durationMs",
      "finishedAt",
      "gitSha",
      "images",
      "issueCode",
      "migration",
      "notProven",
      "operationId",
      "promotionFingerprint",
      "redaction",
      "releaseManifestSha256",
      "releaseRehearsalSha256",
      "rollbackPoint",
      "schemaVersion",
      "stage",
      "startedAt",
      "status",
      "target",
      "timings",
      "version",
    ]) ||
    !hasExactKeys(receipt?.before, ["runtimeSha"]) ||
    !hasExactKeys(receipt?.acquisition, [
      "catalogAndChecksumsVerified",
      "credentialCleanupProven",
      "downloadedBytes",
      "expectedBytes",
      "mode",
    ]) ||
    !hasExactKeys(receipt?.cache, [
      "avoidedBytes",
      "basis",
      "cacheSource",
      "dockerLoadSkipped",
      "imageHit",
      "packageHit",
      "stillExecuted",
    ]) ||
    !hasExactKeys(receipt?.images, ["serverContentId", "webContentId"]) ||
    !hasExactKeys(receipt?.rollbackPoint, [
      "backupAlias",
      "backupSha256",
      "backupSizeBytes",
      "restoreChecked",
    ]) ||
    !hasExactKeys(receipt?.migration, [
      "applyStarted",
      "automaticDownMigration",
      "required",
      "readback",
    ]) ||
    !hasExactKeys(receipt?.checks, [
      "basicSmoke",
      "health",
      "publicEntry",
      "ready",
      "releaseIdentity",
    ]) ||
    !hasExactKeys(receipt?.redaction, [
      "containsAbsolutePaths",
      "containsCredentials",
      "containsRawEnvironmentValues",
      "containsRawLogs",
      "containsSecrets",
    ]) ||
    receipt?.schemaVersion !== REMOTE_PROMOTION_RECEIPT_CONTRACT ||
    !["passed", "failed", "not_proven"].includes(receipt?.status) ||
    receipt?.operationId !== expected.operationId ||
    receipt?.target !== expected.targetKey ||
    receipt?.gitSha !== expected.gitSha ||
    receipt?.version !== expected.version ||
    receipt?.releaseManifestSha256 !== expected.releaseManifestSha256 ||
    receipt?.releaseRehearsalSha256 !== expected.releaseRehearsalSha256 ||
    receipt?.promotionFingerprint !== expected.promotionFingerprint ||
    !/^[a-z][a-z0-9_]{2,63}$/u.test(String(receipt?.stage || "")) ||
    !ISSUE_PATTERN.test(String(receipt?.issueCode || "")) ||
    receipt?.rollbackPoint?.backupAlias !==
      `pre-migration-${expected.gitSha.slice(0, 12)}-${expected.operationId}` ||
    typeof receipt?.migration?.applyStarted !== "boolean" ||
    ![receipt?.migration?.required, receipt?.migration?.readback].every(
      (value) => value === "unknown" || /^20[0-9]{12}$/u.test(String(value || "")),
    ) ||
    !Array.isArray(receipt?.notProven) ||
    receipt.notProven.length !== 2 ||
    receipt.notProven.some(
      (item) => typeof item !== "string" || item.length > 100,
    ) ||
    typeof receipt?.finishedAt !== "string" ||
    Number.isNaN(Date.parse(receipt.finishedAt)) ||
    typeof receipt?.startedAt !== "string" ||
    Number.isNaN(Date.parse(receipt.startedAt)) ||
    Date.parse(receipt.finishedAt) < Date.parse(receipt.startedAt) ||
    !optionalSha(beforeSha) ||
    !optionalImageId(serverContentId) ||
    !optionalImageId(webContentId) ||
    !optionalBackup ||
    !["none", "target_cache", "gitlab_internal"].includes(
      receipt?.acquisition?.mode,
    ) ||
    !Number.isSafeInteger(receipt?.acquisition?.downloadedBytes) ||
    receipt.acquisition.downloadedBytes < 0 ||
    !Number.isSafeInteger(receipt?.acquisition?.expectedBytes) ||
    receipt.acquisition.expectedBytes < 0 ||
    typeof receipt?.acquisition?.catalogAndChecksumsVerified !== "boolean" ||
    typeof receipt?.acquisition?.credentialCleanupProven !== "boolean" ||
    typeof receipt?.cache?.packageHit !== "boolean" ||
    typeof receipt?.cache?.imageHit !== "boolean" ||
    typeof receipt?.cache?.dockerLoadSkipped !== "boolean" ||
    receipt.cache.dockerLoadSkipped !== receipt.cache.imageHit ||
    !["none", "formal", "retained_operation"].includes(
      receipt?.cache?.cacheSource,
    ) ||
    !Number.isSafeInteger(receipt?.cache?.avoidedBytes) ||
    receipt.cache.avoidedBytes < 0 ||
    !Array.isArray(receipt?.cache?.basis) ||
    !Array.isArray(receipt?.cache?.stillExecuted) ||
    receipt.cache.stillExecuted.join(",") !==
      "migration,health,ready,public_entry" ||
    (receipt.cache.packageHit
      ? receipt.cache.avoidedBytes <= 0 ||
        receipt.cache.cacheSource === "none" ||
        receipt.cache.basis.join(",") !==
          "release_manifest_sha256,archive_sha256,registry_digest,docker_content_id,embedded_git_sha"
      : receipt.cache.imageHit ||
        receipt.cache.avoidedBytes !== 0 ||
        receipt.cache.basis.length !== 0 ||
        receipt.cache.cacheSource !== "none") ||
    receipt?.migration?.automaticDownMigration !== false ||
    receipt?.redaction?.containsSecrets !== false ||
    receipt?.redaction?.containsCredentials !== false ||
    receipt?.redaction?.containsAbsolutePaths !== false ||
    receipt?.redaction?.containsRawEnvironmentValues !== false ||
    receipt?.redaction?.containsRawLogs !== false ||
    JSON.stringify(receipt).length > MAX_RECEIPT_BYTES
  ) {
    throw new Error("remote promotion receipt contract is invalid");
  }
  if (
    (receipt.status !== "not_proven" &&
      receipt.acquisition.credentialCleanupProven !== true) ||
    (receipt.status === "passed" &&
      (receipt.issueCode !== "none" ||
        !SHA_PATTERN.test(beforeSha) ||
        !IMAGE_ID_PATTERN.test(serverContentId) ||
        !IMAGE_ID_PATTERN.test(webContentId) ||
        !SHA256_PATTERN.test(backupSha256) ||
        backupSizeBytes <= 0 ||
        receipt.rollbackPoint.restoreChecked !== true ||
        receipt.migration.required !== expected.migration ||
        receipt.migration.readback !== expected.migration ||
        receipt.checks?.releaseIdentity !== true ||
        receipt.checks?.health !== true ||
        receipt.checks?.ready !== true ||
        receipt.checks?.basicSmoke !== true ||
        receipt.checks?.publicEntry !== true ||
        receipt.acquisition.catalogAndChecksumsVerified !== true ||
        receipt.acquisition.mode === "none" ||
        receipt.acquisition.expectedBytes !==
          expected.acquisitionExpectedBytes ||
        (receipt.acquisition.mode === "gitlab_internal" &&
          (receipt.acquisition.expectedBytes <= 0 ||
            receipt.acquisition.downloadedBytes !==
              receipt.acquisition.expectedBytes)) ||
        (receipt.acquisition.mode === "target_cache" &&
          (receipt.acquisition.downloadedBytes !== 0 ||
            receipt.acquisition.expectedBytes !== 0)))) ||
    (receipt.status !== "passed" && receipt.issueCode === "none")
  ) {
    throw new Error("remote promotion receipt status is inconsistent");
  }
  return receipt;
}

export function resolveRemotePromotionReceipt(result, expected, readSavedReceipt) {
  if (!result.error && Number.isInteger(result.status)) {
    try {
      const receipt = validateRemotePromotionReceipt(
        JSON.parse(String(result.stdout || "").trim()),
        expected,
      );
      if ((result.status === 0) === (receipt.status === "passed")) {
        return { receipt, readBack: false };
      }
    } catch {
      // A lost or incomplete response requires the same target's atomic receipt.
    }
  }
  const saved = readSavedReceipt();
  if (saved.error || saved.status !== 0) {
    throw new Error("remote promotion terminal receipt could not be read back");
  }
  return {
    receipt: validateRemotePromotionReceipt(
      JSON.parse(String(saved.stdout || "").trim()),
      expected,
    ),
    readBack: true,
  };
}

export function persistPromotionReceiptOutcome(
  store,
  { receipt, expected, metadata, now = new Date().toISOString() },
) {
  const current = readDeliveryOperation(store, expected.operationId);
  if (
    current.action !== "promote" ||
    current.target !== expected.targetKey ||
    current.gitSha !== expected.gitSha ||
    current.version !== expected.version
  ) {
    throw new Error("promotion outcome does not match its operation");
  }
  validateRemotePromotionReceipt(receipt, expected);
  const file = persistDeliveryOperationReceipt(store, receipt);
  if (["passed", "failed"].includes(current.status)) return current;
  if (current.status === "not_proven" && receipt.status === "not_proven") {
    return current;
  }
  const transition = {
    status: receipt.status,
    message: receipt.status === "passed"
      ? "target promotion and basic runtime verification passed"
      : receipt.status === "failed"
        ? "target promotion failed before migration apply"
        : "target promotion outcome requires readback",
    issues: terminalIssue(receipt.status),
    metadata: { ...current.metadata, ...metadata },
    now,
  };
  if (current.status === "not_proven") {
    return reconcileDeliveryOperationFromTerminalReceipt(store, current.id, {
      ...transition,
      message:
        "verified promotion terminal receipt reconciled after coordinator interruption",
      receiptIdentity: {
        operationId: receipt.operationId,
        action: current.action,
        target: receipt.target,
        gitSha: receipt.gitSha,
        version: receipt.version,
        status: receipt.status,
        receiptSha256: sha256File(file),
      },
    });
  }
  return transitionDeliveryOperation(store, current.id, transition);
}

function fixedSshArgs(target) {
  return [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=8",
    "-o",
    "StrictHostKeyChecking=yes",
    "-p",
    String(target.ssh.port),
    `${target.ssh.user}@${target.ssh.host}`,
  ];
}

function terminalIssue(status) {
  if (status === "passed") return [];
  return [
    {
      code:
        status === "failed"
          ? "target_promotion_failed"
          : "target_promotion_outcome_unknown",
      level: "error",
      message:
        status === "failed"
          ? "目标发布在 migration 前失败，未自动重试"
          : "目标发布结果未知或已进入 migration，必须先读回",
    },
  ];
}

export function classifyImmediatePromotionPreflight({
  targetPreflight,
  gitRelation,
  customerConfigActivationRequiredAfterPromotion,
}) {
  const blockerSet = new Set(targetPreflight?.blockers || []);
  const customerConfigActivationDeferred =
    customerConfigActivationRequiredAfterPromotion === true &&
    isInitialCustomerConfigActivationTransition(targetPreflight, gitRelation);
  if (customerConfigActivationDeferred) {
    blockerSet.delete("target_customer_config_readback_failed");
  }
  return {
    status: customerConfigActivationDeferred
      ? "passed"
      : targetPreflight?.status,
    blockers: [...blockerSet].sort(),
    customerConfigActivationDeferred,
  };
}

export function executePromotion(
  {
    repoRoot,
    operationId,
    bundleDir,
    releaseManifestPath,
    confirmation,
    operationStore,
  },
  {
    runCommand = spawnSync,
    runPreflight = runTargetPreflight,
    runInitializationPreflight = runTargetInitializationPreflight,
    classifyRelation = classifyGitAncestryRelation,
    readServiceScope = readPromotionServiceScope,
    buildCacheIdentity = buildTargetReleaseCacheIdentity,
    cleanupCache = cleanupPreparedTargetReleaseIncoming,
    probeCache = probeTargetReleaseCache,
    prepareCache = prepareTargetReleaseIncoming,
    createInitializationSecrets = generateTargetInitializationSecrets,
    fetchToken = consumeTargetReleaseFetchCredential(),
    now = () => new Date().toISOString(),
  } = {},
) {
  if (!UUID_V4_PATTERN.test(String(operationId || ""))) {
    throw new Error("operation id is invalid");
  }
  const root = realpathSync(repoRoot || process.cwd());
  const store = operationStore || resolveDeliveryOperationStore(root);
  let operation = readDeliveryOperation(store, operationId);
  const plan = readPromotionPlan(store, operationId);
  if (
    !["ready", "launching"].includes(operation.status) ||
    !plan ||
    plan.status !== "eligible" ||
    operation.requestFingerprint === "" ||
    operation.gitSha !== plan.release.gitSha ||
    operation.version !== plan.release.version
  ) {
    throw new Error("promotion operation is not in the eligible ready state");
  }
  const targetKey = plan.target.key;
  if (operation.target !== targetKey) {
    throw new Error("promotion operation target does not match its plan");
  }
  const expectedConfirmation = `PROMOTE:${targetKey}:${operation.gitSha}:${operation.id}`;
  if (confirmation !== expectedConfirmation) {
    throw new Error(
      `explicit confirmation is required: ${expectedConfirmation}`,
    );
  }
  if (isTargetInitializationManifest(plan)) {
    return executeTargetInitialization(
      {
        root,
        store,
        operation,
        plan,
        bundleDir,
        releaseManifestPath,
        confirmation,
      },
      {
        runCommand,
        runInitializationPreflight,
        now,
        createInitializationSecrets,
        fetchToken,
      },
    );
  }
  const immediatePreflight = runPreflight(targetKey);
  const immediateRuntime = immediatePreflight.remote?.runtime;
  let immediateAncestry;
  try {
    immediateAncestry = classifyRelation({
      repoRoot: root,
      currentGitSha: immediateRuntime?.serverSha,
      candidateGitSha: plan.release.gitSha,
    });
  } catch {
    immediateAncestry = null;
  }
  const immediateGate = classifyImmediatePromotionPreflight({
    targetPreflight: immediatePreflight,
    gitRelation: immediateAncestry,
    customerConfigActivationRequiredAfterPromotion:
      plan.before.customerConfigActivationRequiredAfterPromotion,
  });
  const immediateBlockers = new Set(immediateGate.blockers);
  if (
    immediateRuntime?.serverSha !== plan.ancestry.currentGitSha ||
    immediateRuntime?.webSha !== plan.ancestry.currentGitSha
  ) {
    immediateBlockers.add("promotion_target_changed_since_plan");
  }
  if (
    immediateAncestry?.actionClass !== "promote" ||
    JSON.stringify(immediateAncestry) !== JSON.stringify(plan.ancestry)
  ) {
    immediateBlockers.add("promotion_git_relation_not_ahead");
  }
  const serviceScopeMessages = {
    promotion_service_scope_not_prepared: "当前计划未核对基础服务差异，请放弃并重新准备。",
    promotion_service_scope_changed: "确认后基础服务范围发生变化，请重新准备并确认。",
    promotion_service_scope_unavailable: "执行前无法核实基础服务差异，请核对目标后重新准备。",
  };
  if (!plan.serviceScope || operation.metadata.promotionFingerprint !== plan.fingerprint) {
    immediateBlockers.add("promotion_service_scope_not_prepared");
  } else if (immediateBlockers.size === 0 && immediateGate.status === "passed") {
    try {
      const serviceScope = readServiceScope({
        repoRoot: root,
        targetKey,
        currentGitSha: immediateRuntime.serverSha,
        candidateGitSha: plan.release.gitSha,
      });
      if (!isDeepStrictEqual(serviceScope, plan.serviceScope)) {
        immediateBlockers.add("promotion_service_scope_changed");
      }
    } catch {
      immediateBlockers.add("promotion_service_scope_unavailable");
    }
  }
  if (immediateGate.status !== "passed" || immediateBlockers.size > 0) {
    operation = transitionDeliveryOperation(store, operation.id, {
      status: "blocked",
      message: "promotion was blocked by the immediate target preflight",
      issues: [...immediateBlockers].sort().map((code) => ({
        code,
        level: "error",
        message: serviceScopeMessages[code] || `目标即时预检阻断：${code}`,
      })),
      now: now(),
    });
    return {
      schemaVersion: "plush.promotion-execution/v1",
      operation,
      targetWriteStarted: false,
      receipt: null,
    };
  }

  const transferRoot = path.join(
    store,
    "transfers",
    `${operation.id}-${operation.requestFingerprint.slice(0, 12)}`,
  );
  const cacheIdentity = buildCacheIdentity({
    bundleDir,
    releaseManifestPath,
  });
  const cacheProbe = probeCache(cacheIdentity, { runCommand, targetKey });
  const avoidedTransfer = estimateAvoidedTransferDuration(
    cacheProbe.avoidedBytes,
    listDeliveryOperations(store, { limit: 200 }),
  );
  const targetFetchToken = cacheProbe.packageHit
    ? null
    : requireTargetReleaseFetchCredential(fetchToken);
  const target = getDeploymentTarget(targetKey);
  const sshArgs = fixedSshArgs(target);
  let transfer;
  let rsyncTransfer;
  let remoteStarted = false;
  let targetPrepared = false;
  let controlTransferDurationMs = 0;
  let controlTransferBytesPerSecond = 0;
  try {
    transfer = preparePromotionTransfer(
      {
        repoRoot: root,
        bundleDir,
        releaseManifestPath,
        promotionPlan: plan,
        destination: transferRoot,
      },
      { runCommand, cachedPackage: cacheProbe.packageHit },
    );
    assertLocalRsync(runCommand);
    rsyncTransfer = buildFixedTargetRsyncTransfer({
      target,
      operationId: operation.id,
      sourceFiles: transfer.files.map((file) => path.join(transferRoot, file)),
    });
    operation = transitionDeliveryOperation(store, operation.id, {
      status: "running",
      message: "target write started with the fixed promotion contract",
      metadata: {
        ...operation.metadata,
        controlTransferBytes: transfer.totalBytes,
        targetAcquisitionExpectedBytes: transfer.acquisitionExpectedBytes,
        targetCacheHit: cacheProbe.packageHit,
        targetImageCacheHit: cacheProbe.imageHit,
        targetCacheSource: cacheProbe.cacheSource,
        avoidedTransferBytes: cacheProbe.avoidedBytes,
        avoidedTransferDurationMs: avoidedTransfer.durationMs,
        avoidedTransferBaselineOperationId: avoidedTransfer.baselineOperationId,
        dockerLoadSkipped: cacheProbe.imageHit,
        cacheBasis: cacheProbe.basis,
        stillExecutedChecks: ["migration", "health", "ready", "public_entry"],
      },
      now: now(),
    });
    targetPrepared = true;
    prepareCache(
      { operationId: operation.id, identity: cacheIdentity, probe: cacheProbe },
      { runCommand, targetKey },
    );
    const controlTransferStartedAt = Date.now();
    try {
      runChecked(
        runCommand,
        rsyncTransfer.command,
        rsyncTransfer.args,
        { timeout: 10 * 60_000 },
        "transfer promotion control package",
      );
    } finally {
      controlTransferDurationMs = Math.max(
        1,
        Date.now() - controlTransferStartedAt,
      );
      controlTransferBytesPerSecond = Math.round(
        (transfer.totalBytes * 1000) / controlTransferDurationMs,
      );
    }
    remoteStarted = true;
    const remoteScript = `${target.filesystem.root}/incoming/${operation.id}/remote-promotion.sh`;
    const result = runCommand(
      "ssh",
      [
        ...sshArgs,
        "bash",
        remoteScript,
        "promote",
        targetKey,
        operation.id,
        operation.gitSha,
        operation.version,
        plan.release.manifestSha256,
        plan.release.rehearsalReceiptSha256,
        plan.fingerprint,
        confirmation,
      ],
      {
        encoding: "utf8",
        input: targetFetchToken ? `${targetFetchToken}\n` : "",
        maxBuffer: 1024 * 1024,
        timeout: 60 * 60_000,
      },
    );
    const expectedReceipt = {
      targetKey,
      operationId: operation.id,
      gitSha: operation.gitSha,
      version: operation.version,
      releaseManifestSha256: plan.release.manifestSha256,
      releaseRehearsalSha256: plan.release.rehearsalReceiptSha256,
      promotionFingerprint: plan.fingerprint,
      migration: plan.release.migration.latest,
      acquisitionExpectedBytes: transfer.acquisitionExpectedBytes,
    };
    const { receipt, readBack } = resolveRemotePromotionReceipt(
      result,
      expectedReceipt,
      () => runCommand("ssh", [
        ...sshArgs,
        "cat",
        `${target.filesystem.root}/operations/${operation.id}/receipt.json`,
      ], { encoding: "utf8", maxBuffer: 1024 * 1024, timeout: 30_000 }),
    );
    if (
      !readBack &&
      (result.status === 0) !== (receipt.status === "passed") &&
      !(result.status !== 0 && receipt.status !== "passed")
    ) {
      throw new Error("remote promotion exit status contradicts its receipt");
    }
    operation = persistPromotionReceiptOutcome(store, {
      receipt,
      expected: expectedReceipt,
      metadata: {
        ...operation.metadata,
        remoteStage: receipt.stage,
        terminalReceiptReadBack: readBack,
        backupSha256: receipt.rollbackPoint.backupSha256,
        releaseRehearsalSha256: receipt.releaseRehearsalSha256,
        backupSizeBytes: receipt.rollbackPoint.backupSizeBytes,
        serverContentId: receipt.images.serverContentId,
        webContentId: receipt.images.webContentId,
        remoteStageTimings: receipt.timings,
        controlTransferDurationMs,
        controlTransferBytesPerSecond,
        targetAcquisitionMode: receipt.acquisition.mode,
        targetAcquisitionBytes: receipt.acquisition.downloadedBytes,
        targetAcquisitionExpectedBytes: receipt.acquisition.expectedBytes,
        targetAcquisitionVerified:
          receipt.acquisition.catalogAndChecksumsVerified,
        ...targetAcquisitionMetrics(receipt),
        serverArchiveBytes: transfer.imageArchiveBytes.server,
        webArchiveBytes: transfer.imageArchiveBytes.web,
        serverDigest: transfer.imageDigests.server,
        webDigest: transfer.imageDigests.web,
        buildPerformance: transfer.buildPerformance,
        targetCacheHit: receipt.cache.packageHit,
        targetImageCacheHit: receipt.cache.imageHit,
        targetCacheSource: receipt.cache.cacheSource,
        avoidedTransferBytes: receipt.cache.avoidedBytes,
        dockerLoadSkipped: receipt.cache.dockerLoadSkipped,
        cacheBasis: receipt.cache.basis,
        stillExecutedChecks: receipt.cache.stillExecuted,
      },
      now: now(),
    });
    return {
      schemaVersion: "plush.promotion-execution/v1",
      operation,
      targetWriteStarted: true,
      receipt,
    };
  } catch (error) {
    let executionError = error;
    let targetCleanupProven = true;
    if (!remoteStarted && targetPrepared) {
      try {
        cleanupCache(operation.id, { runCommand, targetKey });
      } catch (cleanupError) {
        targetCleanupProven = false;
        executionError = new Error(
          `${error.message}; target incoming cleanup failed: ${cleanupError.message}`,
          { cause: error },
        );
      }
    }
    const current = readDeliveryOperation(store, operation.id);
    if (["ready", "launching", "running"].includes(current.status)) {
      const outcomeUnknown = remoteStarted || !targetCleanupProven;
      operation = transitionDeliveryOperation(store, operation.id, {
        status: outcomeUnknown ? "not_proven" : "failed",
        message: remoteStarted
          ? "remote promotion result could not be proven; automatic retry is disabled"
          : !targetCleanupProven
            ? "promotion control transfer cleanup could not be proven; automatic retry is disabled"
            : "promotion package preparation or control transfer failed before remote execution",
        issues: terminalIssue(outcomeUnknown ? "not_proven" : "failed"),
        metadata: {
          ...current.metadata,
          ...(controlTransferDurationMs > 0
            ? {
                controlTransferDurationMs,
                controlTransferBytesPerSecond,
              }
            : {}),
        },
        now: now(),
      });
    }
    throw executionError;
  } finally {
    rmSync(transferRoot, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const options = {
    operationId: "",
    bundleDir: "",
    releaseManifest: "",
    confirmation: "",
    json: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--json") {
      options.json = true;
      continue;
    }
    if (token === "--help" || token === "-h") {
      options.help = true;
      continue;
    }
    if (
      [
        "--operation-id",
        "--bundle-dir",
        "--release-manifest",
        "--confirmation",
      ].includes(token)
    ) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${token} requires a value`);
      }
      const key = token
        .slice(2)
        .replace(/-([a-z])/gu, (_match, letter) => letter.toUpperCase());
      options[key] = value;
      index += 1;
      continue;
    }
    throw new Error(`unsupported argument: ${token}`);
  }
  if (
    !options.help &&
    (!options.operationId ||
      !options.bundleDir ||
      !options.releaseManifest ||
      !options.confirmation)
  ) {
    throw new Error(
      "--operation-id, --bundle-dir, --release-manifest and --confirmation are required",
    );
  }
  return options;
}

function isMainModule() {
  try {
    return (
      realpathSync(fileURLToPath(import.meta.url)) ===
      realpathSync(process.argv[1])
    );
  } catch {
    return false;
  }
}

if (isMainModule()) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(`Usage:
  node scripts/deploy/promotion-executor.mjs \\
    --operation-id <uuid-v4> \\
    --bundle-dir <immutable-release-directory> \\
    --release-manifest <release-manifest.json> \\
    --confirmation PROMOTE:<target>:<sha>:<operation-id> [--json]

The operation must already be ready. A terminal or unknown operation is never
automatically retried. The browser-facing Bridge chooses all local paths.`);
      process.exit(0);
    }
    const fetchToken = process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN;
    delete process.env.PLUSH_GITLAB_TARGET_FETCH_TOKEN;
    const { runRecordedDeployment } = await import("./gitlab-deployment-records.mjs");
    const operationStore = consumeDeliveryOperationStore(process.cwd());
    const report = await runRecordedDeployment({
      store: operationStore,
      operationId: options.operationId,
      confirmation: options.confirmation,
      execute: () => executePromotion({
        repoRoot: process.cwd(),
        operationStore,
        operationId: options.operationId,
        bundleDir: options.bundleDir,
        releaseManifestPath: options.releaseManifest,
        confirmation: options.confirmation,
      }, { fetchToken }),
    });
    console.log(
      options.json
        ? JSON.stringify(report, null, 2)
        : `promotion ${report.operation.status}: ${report.operation.id}`,
    );
    process.exit(report.operation.status === "passed" ? 0 : 2);
  } catch (error) {
    console.error(`[promotion-executor] ${error.message}`);
    process.exit(1);
  }
}
