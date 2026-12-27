import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  applyConfirmation,
  automaticMigrationEligible,
  classifyDevelopmentTarget,
  classifyFailedApply,
  createMigrationTerminalReceipt,
  maintenanceConfirmation,
  migrationPlanID,
  normalizeSchemaDiffOutput,
  snapshotMigrations,
  redactMigrationDiagnostic,
  migrationAuditPaths,
  runPendingMigrationAudits,
  targetConfirmation,
  unsafeRehearsalReason,
} from "./local-migration.mjs";

const identity = Object.freeze({
  database: "plush_erp_simon_dev",
  user: "test_user",
  systemIdentifier: "7682605996671565865",
});
const cliPath = fileURLToPath(
  new URL("./local-migration.mjs", import.meta.url),
);

function migrationAuditFixture(t, entries) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plush-migration-audit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, "migrations");
  fs.mkdirSync(directory);
  fs.mkdirSync(path.join(root, "scripts/qa"), { recursive: true });
  fs.mkdirSync(path.join(root, "server"));
  for (const [name, audit] of entries) {
    fs.writeFileSync(
      path.join(directory, name),
      `-- preflight: ${audit}\nSELECT 1;\n`,
    );
    if (audit.endsWith(".sql") && !audit.includes("..")) {
      fs.writeFileSync(path.join(root, audit), "SELECT 1;\n");
    }
  }
  return { root, directory };
}

test("local migration: new declared SQL audits run once without registering migration versions in code", async (t) => {
  const options = migrationAuditFixture(t, [
    ["20990101000001_first.sql", "scripts/qa/new-rule.sql"],
    ["20990101000002_second.sql", "scripts/qa/new-rule.sql"],
    ["20990101000003_applied.sql", "scripts/qa/old-rule.sql"],
  ]);
  const status = {
    Available: ["20990101000001", "20990101000002", "20990101000003"].map(
      (Version) => ({ Version }),
    ),
    Applied: [{ Version: "20990101000003" }],
  };
  assert.deepEqual(migrationAuditPaths(options.directory), [
    "scripts/qa/new-rule.sql",
    "scripts/qa/old-rule.sql",
  ]);
  const calls = [];
  await runPendingMigrationAudits(
    "unused",
    status,
    async (...args) => calls.push(args),
    options,
  );
  assert.equal(calls.length, 1);
  assert.match(calls[0][3].failureMessage, /new-rule.sql/u);
  assert.match(calls[0][3].env.PGOPTIONS, /default_transaction_read_only=on/u);
});

test("local migration: missing or unsupported declared audits fail before any migration write", async (t) => {
  const options = migrationAuditFixture(t, [
    ["20990101000001_first.sql", "scripts/qa/not-connected.sh"],
  ]);
  const status = { Available: [{ Version: "20990101000001" }], Applied: [] };
  const execute = async () =>
    assert.fail("an undeclared runner must not execute");
  await assert.rejects(
    runPendingMigrationAudits("unused", status, execute, options),
    /尚未接入只读执行/u,
  );
  fs.writeFileSync(
    path.join(options.directory, "20990101000001_first.sql"),
    "-- preflight: scripts/qa/missing.sql\nSELECT 1;",
  );
  await assert.rejects(
    runPendingMigrationAudits("unused", status, execute, options),
    /ENOENT/u,
  );
  fs.writeFileSync(
    path.join(options.directory, "20990101000001_first.sql"),
    "-- preflight: scripts/qa/../../private.sql\nSELECT 1;",
  );
  assert.throws(
    () => migrationAuditPaths(options.directory),
    /迁移预检必须引用/u,
  );
});

test("local migration: pending unit normalization audits read-only before any write rehearsal", async () => {
  const version = "20260927100348";
  const status = { Applied: [], Available: [{ Version: version }] };
  const calls = [];
  await runPendingMigrationAudits(
    "postgres://test/test",
    status,
    async (...args) => {
      calls.push(args);
    },
  );
  assert.equal(calls.length, 1);
  const [command, args, sql, options] = calls[0];
  assert.equal(command, "psql");
  assert.equal(args.at(-1), "postgres://test/test");
  assert.match(sql, /BEGIN TRANSACTION READ ONLY;/u);
  assert.match(options.env.PGOPTIONS, /default_transaction_read_only=on/u);
  assert.match(options.env.PGOPTIONS, /statement_timeout=30000/u);
  await runPendingMigrationAudits(
    "unused",
    {
      ...status,
      Applied: [{ Version: version }],
    },
    async () =>
      assert.fail("an applied migration must not re-audit historical data"),
  );
  await runPendingMigrationAudits(
    "unused",
    {
      Applied: [],
      Available: [],
    },
    async () =>
      assert.fail("unrelated pending migrations must not run the unit audit"),
  );
});

test("local migration: long unit conflicts keep a bounded typed cause and no row IDs or credentials", async () => {
  await assert.rejects(
    runPendingMigrationAudits(
      "unused",
      {
        Applied: [],
        Available: [{ Version: "20260927100348" }],
      },
      async () => {
        const rows = Array.from(
          { length: 1500 },
          (_, i) => `production_facts.quantity#${i + 1}`,
        );
        throw new Error(
          `ERROR: unit normalization blocked: ${rows.join(", ")}, engineering_material_requests.pending_unit_change#8 postgres://secret:password@host/db`,
        );
      },
    ),
    (error) => {
      assert.equal(error.receipt.errorCode, "unit_normalization_blocked");
      assert.equal(error.receipt.writes, "0");
      assert.equal(error.receipt.apply, "not_started");
      assert.match(error.message, /production_facts.quantity=1500/u);
      assert.match(error.message, /pending_unit_change=1/u);
      assert.ok(error.message.length < 300);
      assert.doesNotMatch(error.message, /#|secret|password/u);
      return true;
    },
  );
});

test("local migration: a failed unit audit connection is not mislabeled as a data conflict", async () => {
  const cause = new Error("connection refused");
  await assert.rejects(
    runPendingMigrationAudits(
      "unused",
      {
        Applied: [],
        Available: [{ Version: "20260927100348" }],
      },
      async () => {
        throw cause;
      },
    ),
    (error) => error === cause,
  );
});

function outputBuffer() {
  let value = "";
  return {
    output: { write: (chunk) => (value += String(chunk)) },
    read: () => value,
  };
}

test("local migration: only the exact application-config 106 development family is shared-dev", () => {
  const registered = classifyDevelopmentTarget(
    "postgres://user:secret@192.168.0.133:5432/plush_erp_simon_dev?sslmode=disable",
    "application-config",
  );
  assert.equal(registered.scope, "shared-dev");
  assert.equal(
    registered.safeTarget,
    "host=192.168.0.133 port=5432 database=plush_erp_simon_dev",
  );
  assert.doesNotMatch(registered.safeTarget, /user|secret/u);

  for (const [url, source] of [
    [
      "postgres://user:secret@192.168.0.133:5432/plush_erp_simon_dev",
      "environment",
    ],
    [
      "postgres://user:secret@192.168.0.133:5432/plush_erp_dev",
      "application-config",
    ],
    [
      "postgres://user:secret@192.168.0.133:5435/plush_erp_simon_dev",
      "application-config",
    ],
    [
      "postgres://user:secret@192.168.0.133:5432/unrelated_dev",
      "application-config",
    ],
  ]) {
    assert.equal(classifyDevelopmentTarget(url, source).scope, "untrusted");
  }
  assert.throws(
    () =>
      classifyDevelopmentTarget(
        "postgres://user:secret@127.0.0.1:5432/plush_erp_simon_dev?host=192.168.0.133",
        "environment",
      ),
    /不允许通过 query 参数覆盖 host/u,
  );
});

test("local migration: loopback isolated plush databases remain available", () => {
  for (const url of [
    "postgres://user:secret@127.0.0.1:55432/plush_erp_migration_test",
    "postgres://user:secret@localhost:5432/plush_erp",
    "postgres://user:secret@[::1]:5432/plush_erp_acceptance_dev",
  ]) {
    assert.equal(classifyDevelopmentTarget(url, "environment").scope, "local");
  }
});

test("local migration: confirmations bind target, migration hash, revision and pending set", () => {
  const target = classifyDevelopmentTarget(
    "postgres://user:secret@192.168.0.133:5432/plush_erp_simon_dev",
    "application-config",
  );
  const confirmation = targetConfirmation(target, identity);
  assert.match(confirmation.value, /^TRUST_SHARED_DEV_DATABASE:[a-f0-9]{20}$/u);

  const planID = migrationPlanID({
    targetID: confirmation.targetID,
    migrationHash: "a".repeat(64),
    currentVersion: "20260726173924",
    pendingVersions: ["20260726173943", "20260726174057"],
  });
  assert.match(
    applyConfirmation(planID),
    /^APPLY_DEV_MIGRATIONS:[a-f0-9]{24}$/u,
  );
  assert.match(
    maintenanceConfirmation(planID),
    /^SHARED_DEV_MAINTENANCE_READY:[a-f0-9]{24}$/u,
  );
  assert.notEqual(
    planID,
    migrationPlanID({
      targetID: confirmation.targetID,
      migrationHash: "b".repeat(64),
      currentVersion: "20260726173924",
      pendingVersions: ["20260726173943", "20260726174057"],
    }),
  );
});

test("local migration: rollback rehearsal allows PL/pgSQL blocks but rejects durable side effects", () => {
  assert.equal(unsafeRehearsalReason("DO $$ BEGIN PERFORM 1; END $$;"), "");
  assert.equal(
    unsafeRehearsalReason("-- COMMIT is only documentation\nSELECT 1;"),
    "",
  );
  assert.equal(unsafeRehearsalReason("COMMIT;"), "transaction control");
  for (const control of [
    "COMMIT",
    "ROLLBACK",
    "END",
    "ABORT",
    "START TRANSACTION",
    "PREPARE TRANSACTION 'example'",
  ]) {
    assert.equal(
      unsafeRehearsalReason(
        `ALTER TABLE example ADD COLUMN value int; /* boundary */ ${control};`,
      ),
      "transaction control",
    );
  }
  assert.equal(
    unsafeRehearsalReason("SELECT '; COMMIT;', 'it''s; ROLLBACK';"),
    "",
  );
  assert.equal(
    unsafeRehearsalReason(
      "/* outer /* COMMIT; */ still a comment */ SELECT 1;",
    ),
    "",
  );
  assert.equal(
    unsafeRehearsalReason("SELECT 'COMMIT'\n\\gexec"),
    "psql command",
  );
  assert.equal(
    unsafeRehearsalReason("SELECT nextval('business_number_seq');"),
    "sequence mutation",
  );
  assert.equal(
    unsafeRehearsalReason(
      "CREATE INDEX CONCURRENTLY example_idx ON example(id);",
    ),
    "concurrent index",
  );
});

test("local migration: failed apply distinguishes no revision advance from unknown commit", () => {
  const before = {
    Status: "PENDING",
    Current: "20260726173924",
    Next: "20260726173943",
    Available: [{ Version: "20260726173924" }, { Version: "20260726173943" }],
    Applied: [{ Version: "20260726173924" }],
  };
  assert.equal(
    classifyFailedApply(before, structuredClone(before)),
    "apply_failed_no_revision_advance",
  );
  assert.equal(classifyFailedApply(before, null), "committed_unverified");
  assert.equal(
    classifyFailedApply(before, {
      ...before,
      Status: "OK",
      Current: "20260726173943",
      Next: "Already at latest version",
      Applied: before.Available,
    }),
    "committed_unverified",
  );
});

test("local migration: terminal receipt always emits a complete safe outcome exactly once", () => {
  const buffer = outputBuffer();
  const receipt = createMigrationTerminalReceipt({
    command: "migrate_apply",
    mode: "apply",
    output: buffer.output,
  });
  receipt.update({
    phase: "schema_readback",
    target: {
      scope: "shared-dev",
      safeTarget: "host=192.168.0.133 port=5432 database=plush_erp",
      currentVersion: "20260729043852",
      latestVersion: "20260731124000",
      appliedFiles: 105,
      availableFiles: 107,
      pendingFiles: 2,
    },
    status: {
      currentVersion: "20260731124000",
      latestVersion: "20260731124000",
      appliedFiles: 107,
      availableFiles: 107,
      pendingFiles: 0,
    },
    runtime: {
      health: { status: "passed" },
      ready: { status: "passed" },
    },
  });
  receipt.finish({
    result: "passed",
    writes: "committed",
    apply: "executed_once",
    nextAction: "none",
  });
  receipt.finish({ result: "failed" });

  const output = buffer.read();
  assert.equal(output.match(/^\[migration-summary\]/gmu)?.length, 7);
  assert.match(
    output,
    /command=migrate_apply mode=apply phase=schema_readback/u,
  );
  assert.match(
    output,
    /target=shared-dev host=192\.168\.0\.133 port=5432 database=plush_erp/u,
  );
  assert.match(
    output,
    /current=20260731124000 latest=20260731124000 applied=107\/107 pending=0/u,
  );
  assert.match(
    output,
    /result=passed writes=committed apply=executed_once auto_retry=false/u,
  );
  assert.match(output, /error_code=none next_action=none/u);
});

test("local migration: unsafe receipt target falls back to unavailable", () => {
  const buffer = outputBuffer();
  const receipt = createMigrationTerminalReceipt({ output: buffer.output });
  receipt.update({
    target: {
      key: "shared-dev",
      safeTarget:
        "host=192.168.0.133 port=5432 database=plush_erp\npassword=sentinel",
    },
  });
  receipt.finish({
    result: "failed",
    errorCode: "target_resolution_failed",
    nextAction: "fix_database_configuration",
  });
  assert.match(buffer.read(), /^\[migration-summary\] target=unavailable$/mu);
  assert.match(
    buffer.read(),
    /current=unknown latest=unknown applied=unknown\/unknown pending=unknown/u,
  );
  assert.doesNotMatch(buffer.read(), /sentinel|password/iu);
});

test("local migration: diagnostics redact database credentials and confirmation values", () => {
  const secrets = [
    "postgres://admin:dsn-secret@192.168.0.133:5432/plush_erp",
    "postgresql://admin:dsn-secret@localhost:5432/plush_erp",
    "DB_URL='postgres://admin:db-url-secret@localhost/plush_erp'",
    "POSTGRES_DSN=postgres://admin:postgres-dsn-secret@localhost/plush_erp",
    "password=password-secret",
    "MIGRATE_TARGET_CONFIRM=TRUST_SHARED_DEV_DATABASE:target-secret",
    "MIGRATE_CONFIRM=APPLY_DEV_MIGRATIONS:apply-secret",
    "MIGRATE_MAINTENANCE_CONFIRM=SHARED_DEV_MAINTENANCE_READY:maintenance-secret",
    "MIGRATE_OPERATION_CONFIRM=升级共享开发库:20260731124000:operation-secret",
    "LOCAL_MIGRATION_OPERATION_CONFIRM=升级共享开发库:20260731124000:local-operation-secret",
  ];
  const redacted = redactMigrationDiagnostic(secrets.join("\n"));
  for (const sentinel of [
    "dsn-secret",
    "db-url-secret",
    "postgres-dsn-secret",
    "password-secret",
    "target-secret",
    "apply-secret",
    "maintenance-secret",
    "operation-secret",
    "local-operation-secret",
  ]) {
    assert.doesNotMatch(redacted, new RegExp(sentinel, "u"));
  }
  assert.match(redacted, /<database-url-redacted>/u);
  assert.match(redacted, /<confirmation-redacted>/u);
});

test("local migration: a direct CLI failure still emits a safe unavailable-target receipt", () => {
  const secret = "cli-dsn-secret";
  const result = spawnSync(
    process.execPath,
    [cliPath, `postgres://admin:${secret}@localhost:5432/plush_erp`],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.equal(result.stdout.match(/^\[migration-summary\]/gmu)?.length, 7);
  assert.match(result.stdout, /target=unavailable/u);
  assert.match(
    result.stdout,
    /result=failed writes=0 apply=not_started auto_retry=false/u,
  );
  assert.match(result.stdout, /error_code=migration_command_failed/u);
  assert.match(result.stderr, /<database-url-redacted>/u);
  assert.doesNotMatch(
    `${result.stdout}\n${result.stderr}`,
    new RegExp(secret, "u"),
  );
});

test("local migration: Atlas schema readback pins PostgreSQL 18.6", () => {
  const source = fs.readFileSync(cliPath, "utf8");
  assert.match(source, /docker:\/\/postgres\/18\.6\/dev\?search_path=public/u);
  assert.doesNotMatch(
    source,
    /docker:\/\/postgres\/18\/dev\?search_path=public/u,
  );
});

test("local migration: Atlas zero-diff success text is not treated as schema drift", () => {
  assert.equal(normalizeSchemaDiffOutput(""), "");
  assert.equal(
    normalizeSchemaDiffOutput("Schemas are synced, no changes to be made.\n"),
    "",
  );
  assert.equal(
    normalizeSchemaDiffOutput('ALTER TABLE "example" ADD COLUMN "name" text;'),
    'ALTER TABLE "example" ADD COLUMN "name" text;',
  );
});

test("local migration: operational lifecycle audit is read-only and reports every blocker together", () => {
  const source = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "qa/operational-fact-lifecycle-20260726173943.sql",
    ),
    "utf8",
  );
  for (const required of [
    "BEGIN TRANSACTION READ ONLY",
    "finance_facts",
    "production_facts",
    "outsourcing_facts",
    "posted_by",
    "settled_by",
    "cancelled_by",
    "finance=%, production=%, outsourcing=%",
    "authoritative source",
    "ROLLBACK",
  ]) {
    assert(
      source.includes(required),
      `missing lifecycle audit boundary: ${required}`,
    );
  }
  assert.doesNotMatch(
    source,
    /\b(?:INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|TRUNCATE|COPY)\b/iu,
  );
});

test("shared development apply rejects a low-level confirmation without the verified operation", async () => {
  const { requireSharedDevOperationEvidence } =
    await import("./local-migration.mjs");
  await assert.rejects(
    requireSharedDevOperationEvidence(
      "/not-used",
      "",
      "APPLY_DEV_MIGRATIONS:guessed",
    ),
    /operation/u,
  );
});

test("apply evidence requires the confirmed operation, owned lock, matching content and verified backup", async (t) => {
  const { randomUUID } = await import("node:crypto");
  const { fixtureBundle } =
    await import("./qa/test-fixtures/local-runtime-bundle.mjs");
  const { requireSharedDevOperationEvidence } =
    await import("./local-migration.mjs");
  const {
    createOrReuseDatabaseMigrationOperation,
    transitionDatabaseMigrationOperation,
    resolveDatabaseMigrationOperationStore,
    acquireDatabaseMigrationExecutionLock,
    releaseDatabaseMigrationExecutionLock,
  } = await import("./qa/dev-database-migration-operation-store.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plush-apply-proof-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bundle = fixtureBundle(root),
    id = randomUUID(),
    store = resolveDatabaseMigrationOperationStore(root);
  createOrReuseDatabaseMigrationOperation(store, {
    operationId: id,
    idempotencyKey: `database-migration:prepare:${id}`,
    kind: "migration",
    status: "preparing",
    message: "fixture",
  });
  transitionDatabaseMigrationOperation(store, id, {
    status: "ready",
    message: "ready",
    confirmationPrompt: "confirm",
    backup: { bundleId: bundle.id },
    internal: { applyConfirmation: "exact" },
  });
  acquireDatabaseMigrationExecutionLock(store, id);
  const checks = {
    source: async () => ({
      fingerprint: "independent-vite-edit",
      backendFingerprint: bundle.backendSourceFingerprint,
    }),
    verify: async () => true,
  };
  await assert.rejects(
    requireSharedDevOperationEvidence(root, id, "exact", checks),
  );
  transitionDatabaseMigrationOperation(store, id, {
    status: "applying",
    message: "confirmed",
    confirmationPrompt: null,
  });
  assert.equal(
    (await requireSharedDevOperationEvidence(root, id, "exact", checks)).id,
    id,
  );
  await assert.rejects(
    requireSharedDevOperationEvidence(root, id, "wrong", checks),
  );
  await assert.rejects(
    requireSharedDevOperationEvidence(root, id, "exact", {
      ...checks,
      verify: async () => false,
    }),
  );
  await assert.rejects(
    requireSharedDevOperationEvidence(root, id, "exact", {
      ...checks,
      source: async () => ({
        fingerprint: bundle.sourceFingerprint,
        backendFingerprint: "changed",
      }),
    }),
  );
  await assert.rejects(
    requireSharedDevOperationEvidence(root, id, "exact", {
      ...checks,
      source: async () => ({ fingerprint: bundle.sourceFingerprint }),
    }),
  );
  releaseDatabaseMigrationExecutionLock(store, id);
  await assert.rejects(
    requireSharedDevOperationEvidence(root, id, "exact", checks),
  );
});

test("automatic migration is limited to recognized structure changes across the entire snapshot", () => {
  const add = 'ALTER TABLE "quality_inspections" ADD COLUMN "result_note" text NULL;';
  const gate = `ALTER TABLE "quality_inspections" DROP CONSTRAINT "old_check", ADD CONSTRAINT "new_check" CHECK ("status" IN ('PASSED', 'REJECTED'));`;
  assert.equal(automaticMigrationEligible([add, gate, 'CREATE TABLE "items" ("id" bigint GENERATED BY DEFAULT AS IDENTITY); CREATE UNIQUE INDEX "idx" ON "items" ("id");']), true);
  assert.equal(automaticMigrationEligible([]), false);
  assert.equal(automaticMigrationEligible([add, '-- no statements']), false);
  assert.equal(automaticMigrationEligible([add + '-- trailing comment']), true);
  for (const unsafe of [
    'DROP TABLE "items";', 'ALTER TABLE "items" DROP COLUMN "id";',
    'ALTER TABLE "items" ADD COLUMN extra int, DROP /* comment */ "id";',
    'ALTER TABLE "items" ALTER COLUMN "id" TYPE text;', 'TRUNCATE "items";',
    'DO $$ BEGIN DELETE FROM items; END $$;', 'UPDATE items SET amount = 0;',
    'CREATE TABLE t AS SELECT * FROM items;', 'SELECT 1;',
  ]) {
    assert.equal(automaticMigrationEligible([add, unsafe]), false, unsafe);
    assert.equal(automaticMigrationEligible([add + unsafe]), false, unsafe);
  }
});

test("migration snapshot releases partial copies before ownership transfers", (t) => {
  const { root, directory } = migrationAuditFixture(t, []);
  const before = fs.readdirSync(root);
  assert.throws(() => snapshotMigrations(path.join(root, "missing"), root), { code: "ENOENT" });
  fs.writeFileSync(path.join(directory, "atlas.sum"), "original");
  const read = fs.readFileSync;
  const hook = t.mock.method(fs, "readFileSync", (file, ...args) => {
    if (String(file).startsWith(path.join(root, "plush-local-migration-")))
      throw new Error("fixture hash input failure");
    return read(file, ...args);
  });
  assert.throws(() => snapshotMigrations(directory, root), /fixture hash input failure/u);
  hook.mock.restore();
  assert.deepEqual(fs.readdirSync(root), before);
  assert.equal(fs.readFileSync(path.join(directory, "atlas.sum"), "utf8"), "original");
});
