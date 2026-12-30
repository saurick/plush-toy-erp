import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import {
  GITLAB_RELEASE_CANDIDATE_SCHEMA,
  atomicCopyPlainFile,
  validateGitlabReleaseCandidateManifest,
  validateReleaseRehearsalReceipt,
} from "./gitlab-release-candidate.mjs";
import { rehearsalReceiptFixture } from "./release-catalog-test-fixtures.mjs";

const sha = "a".repeat(40);
const digest = "b".repeat(64);

test("candidate recovery copies a verified file across workspace boundaries without moving the source", () => {
  const sourceRoot = mkdtempSync(path.join(os.tmpdir(), "plush-release-candidate-source-"));
  const destinationRoot = mkdtempSync(
    path.join(process.cwd(), ".plush-release-candidate-destination-"),
  );
  try {
    const source = path.join(sourceRoot, "server-image.tar");
    const destination = path.join(destinationRoot, "nested", "server-image.tar");
    writeFileSync(source, "verified candidate payload", { mode: 0o600, flag: "wx" });

    atomicCopyPlainFile(source, destination);

    assert.equal(readFileSync(source, "utf8"), "verified candidate payload");
    assert.equal(readFileSync(destination, "utf8"), "verified candidate payload");
    assert.equal(statSync(destination).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(path.dirname(destination)), ["server-image.tar"]);

    assert.throws(
      () => atomicCopyPlainFile(source, destination),
      /destination already exists/u,
    );
    assert.equal(readFileSync(destination, "utf8"), "verified candidate payload");
    assert.equal(existsSync(`${destination}.${process.pid}.tmp`), false);
  } finally {
    rmSync(sourceRoot, { recursive: true, force: true });
    rmSync(destinationRoot, { recursive: true, force: true });
  }
});

test("candidate manifest requires one build and exact five-file digest set", () => {
  const manifest = {
    schemaVersion: GITLAB_RELEASE_CANDIDATE_SCHEMA,
    status: "frozen",
    gitSha: sha,
    version: "2026.08.29",
    customer: "yoyoosun",
    platform: "linux/amd64",
    createdAt: "2026-08-29T00:00:00.000Z",
    build: { pipelineId: "1", jobId: "2", runnerId: "3", buildCount: 1 },
    artifact: {
      schemaVersion: "plush-release-artifact/v1",
      manifestSha256: digest,
      serverContentId: `sha256:${"c".repeat(64)}`,
      webContentId: `sha256:${"d".repeat(64)}`,
      migrationSequenceSha256: "e".repeat(64),
      sourceArchiveSha256: "f".repeat(64),
    },
    files: [
      "checksums.sha256",
      "release-artifact.json",
      "sbom.cdx.json",
      "server-image.tar",
      "web-image.tar",
    ].map((name) => ({ name, size: 1, sha256: digest })),
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsAbsoluteWorkspacePaths: false,
    },
  };
  assert.equal(validateGitlabReleaseCandidateManifest(manifest), manifest);
  assert.throws(
    () => validateGitlabReleaseCandidateManifest({ ...manifest, files: manifest.files.slice(1) }),
    /contract/u,
  );
  assert.throws(
    () =>
      validateGitlabReleaseCandidateManifest({
        ...manifest,
        files: [...manifest.files, manifest.files[0]],
      }),
    /contract/u,
  );
});

test("rehearsal receipt requires migration, two runtime reads, backup restore, restart and cleanup", () => {
  const artifact = {
    schemaVersion: "plush-release-artifact/v1",
    releaseVersion: "2026.08.29",
    migration: { latest: "20260829000000", sequenceSha256: digest },
    sbom: { sha256: "c".repeat(64) },
    images: [
      { kind: "server", contentId: `sha256:${"d".repeat(64)}` },
      { kind: "web", contentId: `sha256:${"e".repeat(64)}` },
    ],
  };
  const receipt = rehearsalReceiptFixture({
    artifact,
    gitSha: sha,
    generatedAt: "2026-08-29T00:00:00.000Z",
    finishedAt: "2026-08-29T00:05:00.000Z",
    backupSha256: "f".repeat(64),
    backupSizeBytes: 1,
  });
  assert.equal(
    validateReleaseRehearsalReceipt(receipt, artifact, {
      sha,
      version: "2026.08.29",
      customer: "yoyoosun",
    }),
    receipt,
  );
  assert.throws(
    () =>
      validateReleaseRehearsalReceipt(
        { ...receipt, cleanup: { ...receipt.cleanup, residualContainers: 1 } },
        artifact,
        { sha, version: "2026.08.29", customer: "yoyoosun" },
      ),
    /incomplete/u,
  );
});
