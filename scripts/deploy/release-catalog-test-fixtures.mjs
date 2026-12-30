export function releaseManifestFixture({
  gitSha,
  version,
  artifactSha256 = "c".repeat(64),
  receiptSha256 = "e".repeat(64),
  migration = { latest: "20260729000000", sequenceSha256: "f".repeat(64) },
  customerConfig = { sourceSha256: "1".repeat(64) },
}) {
  const fingerprint = "d".repeat(64);
  const counts = { executed: 1, passed: 1, failed: 0, skipped: 0 };
  const runtime = {
    serverHealth: "passed",
    serverReady: "passed",
    webHealth: "passed",
    webRoot: "passed",
    runtimeIdentity: "passed",
    authenticatedAdmin: "passed",
    embeddedGitSha: gitSha,
  };
  return {
    passed: true,
    version,
    gitSha,
    strict: {
      contract: "plush.exact-sha-strict/v3",
      profile: "strict",
      status: "passed",
      fingerprint,
      receiptSha256: "e".repeat(64),
      identity: {
        repository: "saurick/plush-toy-erp",
        gitSha,
        sourceArchiveSha256: "e".repeat(64),
        policyFingerprint: fingerprint,
        workflowFingerprint: "8".repeat(64),
        toolchainFingerprint: "9".repeat(64),
        migrationSequenceSha256: migration.sequenceSha256,
        dependencyLockFingerprint: "a".repeat(64),
        customerConfigFingerprint: customerConfig.sourceSha256,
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
          checkedAt: "2026-08-29T00:00:00.000Z",
          validUntil: "2026-08-30T00:00:00.000Z",
        },
      },
      provenance: {
        source: "gitlab-ci",
        repository: "saurick/plush-toy-erp",
        workflowRef: "saurick/plush-toy-erp/.gitlab-ci.yml@refs/heads/main",
        runId: "123",
        runAttempt: "1",
        job: "quality_aggregate",
        eventName: "push",
        ref: "refs/heads/main",
        refName: "main",
        headRepository: "saurick/plush-toy-erp",
        conclusion: "success",
      },
    },
    artifact: {
      schemaVersion: "plush-release-artifact/v1",
      manifestSha256: artifactSha256,
      sourceArchiveSha256: "e".repeat(64),
    },
    migration,
    customerConfig,
    sbom: { sha256: "7".repeat(64) },
    images: [
      {
        kind: "server",
        repository: "gitlab.saurick.me:5050/saurick/plush-toy-erp/server",
        digest: `sha256:${"2".repeat(64)}`,
        ref: `gitlab.saurick.me:5050/saurick/plush-toy-erp/server@sha256:${"2".repeat(64)}`,
        sourceContentId: `sha256:${"3".repeat(64)}`,
        platform: "linux/amd64",
      },
      {
        kind: "web",
        repository: "gitlab.saurick.me:5050/saurick/plush-toy-erp/web",
        digest: `sha256:${"4".repeat(64)}`,
        ref: `gitlab.saurick.me:5050/saurick/plush-toy-erp/web@sha256:${"4".repeat(64)}`,
        sourceContentId: `sha256:${"5".repeat(64)}`,
        platform: "linux/amd64",
      },
    ],
    rehearsal: {
      contract: "plush-local-release-rehearsal/v1",
      status: "passed",
      receiptSha256,
      generatedAt: "2026-08-29T01:00:00.000Z",
      finishedAt: "2026-08-29T01:05:00.000Z",
      gitSha,
      artifact: {
        manifestSchema: "plush-release-artifact/v1",
        serverContentId: `sha256:${"3".repeat(64)}`,
        webContentId: `sha256:${"5".repeat(64)}`,
        migrationSequenceSha256: migration.sequenceSha256,
        sbomSha256: "7".repeat(64),
      },
      environment: {
        kind: "local-isolated-release-compose",
        composeSource: "server/deploy/compose/prod/compose.yml",
        databaseIdentityBound: true,
      },
      migration: {
        ...migration,
        directoryValidation: "passed",
        dryRun: "passed",
        apply: "passed",
        readback: "passed",
      },
      runtime: { initial: runtime, steadyStateRestart: runtime },
      backupRestore: {
        status: "passed",
        backupSha256: "b".repeat(64),
        backupSizeBytes: 1024,
        dumpRetained: false,
      },
      recoveryRestart: {
        status: "passed",
        bootstrapSecretRemoved: true,
        sameServerContentId: true,
        sameWebContentId: true,
        healthReadyAndLoginRecovered: true,
        customerConfigRecovered: true,
      },
      cleanup: {
        attempted: true,
        passed: true,
        residualContainers: 0,
        temporaryDatabaseRetained: false,
      },
      redaction: {
        containsSecrets: false,
        containsCredentials: false,
        containsFullDsn: false,
        containsAbsoluteWorkspacePaths: false,
        containsRawCustomerRows: false,
      },
    },
    rollback: {
      targetRollbackPointRequiredBeforePromotion: true,
      databaseDownMigrationAutomatic: false,
    },
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsAbsoluteWorkspacePaths: false,
    },
  };
}

export function rehearsalReceiptFixture({
  artifact, gitSha, generatedAt, finishedAt, backupSha256, backupSizeBytes,
}) {
  const runtime = {
    serverHealth: "passed",
    serverReady: "passed",
    webHealth: "passed",
    webRoot: "passed",
    runtimeIdentity: "passed",
    authenticatedAdmin: "passed",
    embeddedGitSha: gitSha,
  };
  return {
    schemaVersion: "plush-local-release-rehearsal/v1",
    passed: true,
    customer: "yoyoosun",
    generatedAt,
    finishedAt,
    git: { commit: gitSha, head: gitSha, worktreeClean: true },
    artifact: {
      manifestSchema: artifact.schemaVersion,
      server: artifact.images[0].contentId,
      web: artifact.images[1].contentId,
      migrationSequenceSha256: artifact.migration.sequenceSha256,
      sbomSha256: artifact.sbom.sha256,
    },
    environment: {
      kind: "local-isolated-release-compose",
      composeSource: "server/deploy/compose/prod/compose.yml",
      databaseIdentityBound: true,
    },
    migration: {
      ...artifact.migration,
      directoryValidation: "passed",
      dryRun: "passed",
      apply: "passed",
      readback: "passed",
    },
    runtime: { initial: runtime, steadyStateRestart: runtime },
    backupRestore: {
      status: "passed",
      backupSha256,
      backupSizeBytes,
      dumpRetained: false,
    },
    recoveryRestart: {
      status: "passed",
      bootstrapSecretRemoved: true,
      sameServerContentId: true,
      sameWebContentId: true,
      healthReadyAndLoginRecovered: true,
      customerConfigRecovered: true,
    },
    cleanup: {
      attempted: true,
      passed: true,
      residualContainers: 0,
      temporaryDatabaseRetained: false,
    },
    failure: null,
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsFullDsn: false,
      containsAbsoluteWorkspacePaths: false,
      containsRawCustomerRows: false,
    },
  };
}

export function classifyRelation({ currentGitSha, candidateGitSha }) {
  const current = currentGitSha === candidateGitSha;
  return {
    schemaVersion: "plush.git-ancestry-relation/v1",
    currentGitSha,
    candidateGitSha,
    relation: current ? "current" : "diverged",
    actionClass: current ? "current" : "blocked",
    actionReason: current ? "exact_sha_current" : "git_histories_diverged",
  };
}
