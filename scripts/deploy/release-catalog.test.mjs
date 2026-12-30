import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs, { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildReleaseManifest,
  validateReleaseManifest,
  writeReleaseManifest,
} from "./release-catalog.mjs";
import { rehearsalReceiptFixture } from "./release-catalog-test-fixtures.mjs";

const SHA = "a".repeat(40);
const HASH = "b".repeat(64);

function fixtureManifest() {
  return {
    schemaVersion: "plush-release-artifact/v1",
    passed: true,
    releaseVersion: "2026.08.29-1",
    git: { commit: SHA },
    sourceArchive: { sha256: HASH },
    migration: { latest: "20260729000000", sequenceSha256: HASH },
    customerConfig: { sourceSha256: HASH },
    sbom: { file: "sbom.cdx.json", sha256: HASH },
    images: [
      {
        kind: "server",
        contentId: `sha256:${"c".repeat(64)}`,
        platform: "linux/amd64",
      },
      {
        kind: "web",
        contentId: `sha256:${"d".repeat(64)}`,
        platform: "linux/amd64",
      },
    ],
  };
}

function strictTerminal(status = "passed") {
  return {
    contract: "plush.exact-sha-strict/v2",
    profile: "strict",
    gitSha: SHA,
    fingerprint: "e".repeat(64),
    status,
    receipt: { sha256: "f".repeat(64) },
    provenance: {
      source: "github-actions",
      repository: "saurick/plush-toy-erp",
      workflowRef:
        "saurick/plush-toy-erp/.github/workflows/release.yml@refs/heads/main",
      runId: "123",
      runAttempt: "1",
      job: "strict",
    },
  };
}

function ciStrictTerminal() {
  const counts = { executed: 1, passed: 1, failed: 0, skipped: 0 };
  return {
    ...strictTerminal(),
    contract: "plush.exact-sha-strict/v3",
    exitCode: 0,
    identity: {
      repository: "saurick/plush-toy-erp",
      gitSha: SHA,
      sourceArchiveSha256: HASH,
      policyFingerprint: "e".repeat(64),
      workflowFingerprint: "1".repeat(64),
      toolchainFingerprint: "2".repeat(64),
      migrationSequenceSha256: HASH,
      dependencyLockFingerprint: "3".repeat(64),
      customerConfigFingerprint: HASH,
    },
    checks: Object.fromEntries(
      ["web", "server", "database", "browser", "security"].map((key) => [
        key,
        counts,
      ]),
    ),
    timeSensitiveChecks: {
      vulnerabilityDatabase: {
        status: "passed",
        checkedAt: "2026-08-09T00:00:00.000Z",
        validUntil: "2026-08-10T00:00:00.000Z",
      },
    },
    provenance: {
      source: "gitlab-ci",
      repository: "saurick/plush-toy-erp",
      workflowRef:
        "saurick/plush-toy-erp/.gitlab-ci.yml@refs/heads/main",
      runId: "456",
      runAttempt: "1",
      job: "quality_aggregate",
      eventName: "push",
      ref: "refs/heads/main",
      refName: "main",
      headRepository: "saurick/plush-toy-erp",
      conclusion: "success",
    },
  };
}

function registryImages() {
  return [
    {
      kind: "server",
      repository: "gitlab.saurick.me:5050/saurick/plush-toy-erp/server",
      digest: `sha256:${"1".repeat(64)}`,
    },
    {
      kind: "web",
      repository: "gitlab.saurick.me:5050/saurick/plush-toy-erp/web",
      digest: `sha256:${"2".repeat(64)}`,
    },
  ];
}

function releaseRehearsalReceipt() {
  return rehearsalReceiptFixture({
    artifact: fixtureManifest(),
    gitSha: SHA,
    generatedAt: "2026-08-29T00:00:00.000Z",
    finishedAt: "2026-08-29T00:05:00.000Z",
    backupSha256: "7".repeat(64),
    backupSizeBytes: 1024,
  });
}

function buildCurrentRelease(overrides = {}) {
  const version = overrides.version || "2026.08.29-1";
  const artifactManifest = fixtureManifest();
  artifactManifest.releaseVersion = version;
  return buildReleaseManifest({
    version,
    gitSha: SHA,
    strictTerminal: ciStrictTerminal(),
    artifactManifest,
    artifactManifestSha256: HASH,
    images: registryImages(),
    rehearsalReceipt: releaseRehearsalReceipt(),
    rehearsalReceiptSha256: "8".repeat(64),
    ...overrides,
  });
}

test("release catalog binds strict, artifact, registry digests and rollback boundary", () => {
  const manifest = buildCurrentRelease({ version: "2026.07.29-1" });
  assert.equal(validateReleaseManifest(manifest), manifest);
  assert.deepEqual(
    manifest.images.map(({ kind, ref }) => ({ kind, ref })),
    [
      {
        kind: "server",
        ref: `gitlab.saurick.me:5050/saurick/plush-toy-erp/server@sha256:${"1".repeat(64)}`,
      },
      {
        kind: "web",
        ref: `gitlab.saurick.me:5050/saurick/plush-toy-erp/web@sha256:${"2".repeat(64)}`,
      },
    ],
  );
  assert.equal(manifest.rollback.databaseDownMigrationAutomatic, false);
});

test("release catalog requires strict CI identity to match the release inputs", () => {
  const manifest = buildCurrentRelease({ version: "2026.08.09-1" });
  assert.equal(manifest.strict.contract, "plush.exact-sha-strict/v3");
  assert.equal(manifest.strict.provenance.job, "quality_aggregate");
  assert.equal(validateReleaseManifest(manifest), manifest);
  const drifted = structuredClone(manifest);
  drifted.strict.identity.policyFingerprint = "9".repeat(64);
  assert.throws(() => validateReleaseManifest(drifted), /identity/u);
  const sourceDrifted = structuredClone(manifest);
  sourceDrifted.strict.identity.sourceArchiveSha256 = "8".repeat(64);
  assert.throws(() => validateReleaseManifest(sourceDrifted), /identity/u);
});

test("release catalog binds canonical GitLab push CI to one rehearsal receipt", () => {
  const terminal = ciStrictTerminal();
  terminal.provenance = {
    source: "gitlab-ci",
    repository: "saurick/plush-toy-erp",
    workflowRef:
      "saurick/plush-toy-erp/.gitlab-ci.yml@refs/heads/main",
    runId: "9002",
    runAttempt: "28",
    job: "quality_aggregate",
    eventName: "push",
    ref: "refs/heads/main",
    refName: "main",
    headRepository: "saurick/plush-toy-erp",
    conclusion: "success",
  };
  const manifest = buildCurrentRelease({ strictTerminal: terminal });
  assert.equal(Object.hasOwn(manifest, "schemaVersion"), false);
  assert.equal(manifest.rehearsal.status, "passed");
  assert.equal(manifest.rehearsal.receiptSha256, "8".repeat(64));
  assert.equal(validateReleaseManifest(manifest), manifest);
  const { contract, fingerprint, receipt, provenance } = strictTerminal();
  const legacyStrict = {
    contract,
    fingerprint,
    receiptSha256: receipt.sha256,
    status: "passed",
    provenance,
  };
  assert.throws(
    () => validateReleaseManifest({ ...manifest, strict: legacyStrict }),
    /canonical GitLab push CI evidence/u,
  );
  const manualPipeline = structuredClone(manifest);
  manualPipeline.strict.provenance.eventName = "web";
  manualPipeline.strict.provenance.job = "strict";
  assert.throws(() => validateReleaseManifest(manualPipeline), /canonical GitLab push CI evidence/u);
  const drifted = structuredClone(manifest);
  drifted.rehearsal.cleanup.residualContainers = 1;
  assert.throws(() => validateReleaseManifest(drifted), /rehearsal/u);
});

test("only historical reads can use paired project GHCR digests", () => {
  const previous = buildCurrentRelease();
  for (const image of previous.images) {
    image.repository = `ghcr.io/saurick/plush-toy-erp-${image.kind}`;
    image.ref = `${image.repository}@${image.digest}`;
  }
  assert.equal(validateReleaseManifest(previous), previous);
  assert.throws(
    () => buildCurrentRelease({ images: previous.images }),
    /must use the GitLab project registry/u,
  );
  for (const repository of [
    "gitlab.saurick.me:5050/saurick/plush-toy-erp/server",
    "ghcr.io/saurick/plush-toy-erp-web",
    "ghcr.io/other/plush-toy-erp-server",
  ]) {
    const mixed = structuredClone(previous);
    const server = mixed.images.find((image) => image.kind === "server");
    server.repository = repository;
    server.ref = `${repository}@${server.digest}`;
    assert.throws(() => validateReleaseManifest(mixed), /image is invalid/u);
  }
});

test("release catalog rejects failed strict and mutable image refs", () => {
  const artifactManifest = fixtureManifest();
  artifactManifest.releaseVersion = "2026.07.29-1";
  assert.throws(
    () =>
      buildReleaseManifest({
        version: "2026.07.29-1",
        gitSha: SHA,
        strictTerminal: strictTerminal("failed"),
        artifactManifest,
        artifactManifestSha256: HASH,
        images: registryImages(),
        rehearsalReceipt: releaseRehearsalReceipt(),
        rehearsalReceiptSha256: "8".repeat(64),
      }),
    /passed exact-SHA/u,
  );
  const manifest = buildCurrentRelease({ version: "2026.07.29-1" });
  manifest.images[0].ref = `${manifest.images[0].repository}:latest`;
  assert.throws(() => validateReleaseManifest(manifest), /image is invalid/u);
});

for (const same of [true, false]) {
  test(`两个进程首次写入同一路径，${same ? "相同清单复用" : "不同清单拒绝覆盖"}`, (t) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "plush-release-race-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, "release-manifest.json");
    const first = buildCurrentRelease({ version: "2026.07.29-1" });
    const second = same ? first : buildCurrentRelease({ version: "2026.07.29-2" });
    // 让第二个进程在第一个进程刷完临时文件、尚未发布时抢先写入。
    const sync = fs.fsyncSync;
    const barrier = t.mock.method(fs, "fsyncSync", (fd) => {
      sync(fd);
      barrier.mock.restore();
      syncBuiltinESMExports();
      const result = execFileSync(process.execPath, ["--input-type=module", "-e", `
        import { readFileSync } from "node:fs";
        import { writeReleaseManifest } from "./release-catalog.mjs";
        const receipt = writeReleaseManifest(process.argv[1], JSON.parse(readFileSync(0, "utf8")));
        console.log(JSON.stringify(receipt));
      `, file], { cwd: import.meta.dirname, input: JSON.stringify(second), timeout: 10000 });
      assert.equal(JSON.parse(result).reused, false);
    });
    syncBuiltinESMExports();
    try {
      const publish = () => writeReleaseManifest(file, first);
      if (same) assert.equal(publish().reused, true);
      else assert.throws(publish, /different content/u);
      assert.equal(barrier.mock.callCount(), 1);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), second);
      assert.deepEqual(fs.readdirSync(root), ["release-manifest.json"]);
    } finally {
      barrier.mock.restore();
      syncBuiltinESMExports();
    }
  });
}

test("文件系统不支持硬链接时停止发布并清理临时文件", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-release-unsupported-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "manifest.json");
  const link = t.mock.method(fs, "linkSync", () => {
    throw Object.assign(new Error("unsupported"), { code: "ENOTSUP" });
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => writeReleaseManifest(file, buildCurrentRelease()), { code: "ENOTSUP" });
    assert.deepEqual(fs.readdirSync(root), []);
  } finally {
    link.mock.restore();
    syncBuiltinESMExports();
  }
});

test("release catalog write is idempotent but never overwrites another identity", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-release-catalog-"));
  try {
    const file = path.join(root, "release-manifest.json");
    const manifest = buildCurrentRelease({ version: "2026.07.29-1" });
    assert.equal(writeReleaseManifest(file, manifest).reused, false);
    assert.equal(writeReleaseManifest(file, manifest).reused, true);
    const written = JSON.parse(readFileSync(file, "utf8"));
    const reversed = JSON.stringify(Object.fromEntries(Object.entries(written).reverse()));
    writeFileSync(file, reversed);
    assert.equal(writeReleaseManifest(file, manifest).reused, true);
    assert.equal(readFileSync(file, "utf8"), reversed);
    assert.equal(Object.hasOwn(written, "schemaVersion"), false);
    const withoutRehearsal = structuredClone(manifest);
    delete withoutRehearsal.rehearsal;
    assert.throws(
      () => writeReleaseManifest(path.join(root, "invalid.json"), withoutRehearsal),
      /rehearsal/u,
    );
    const changed = JSON.parse(readFileSync(file, "utf8"));
    changed.version = "2026.07.29-2";
    assert.throws(
      () => writeReleaseManifest(file, changed),
      /different content/u,
    );
    writeFileSync(file, "not-json\n", "utf8");
    assert.throws(() => writeReleaseManifest(file, manifest));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("发布清单拒绝普通和悬空符号链接，不替换目录或写入链接目标", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-release-link-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, "target");
  const link = path.join(root, "manifest");
  const manifest = buildCurrentRelease();
  fs.symlinkSync(target, link);
  assert.throws(() => writeReleaseManifest(link, manifest), /not a plain file/u);
  assert.equal(fs.existsSync(target), false);
  writeFileSync(target, JSON.stringify(manifest));
  assert.throws(() => writeReleaseManifest(link, manifest), /not a plain file/u);
  assert.equal(fs.readlinkSync(link), target);
  assert.throws(() => writeReleaseManifest(root, manifest), /not a plain file/u);
  assert.equal(readFileSync(target, "utf8"), JSON.stringify(manifest));
});
