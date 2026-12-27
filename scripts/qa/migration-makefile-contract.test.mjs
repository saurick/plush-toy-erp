import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const makefileURL = new URL("../../server/Makefile", import.meta.url);
const migrationScriptURL = new URL("../local-migration.mjs", import.meta.url);

function targetBody(source, target, nextTarget) {
  const start = source.indexOf(`\n${target}:\n`);
  const end = source.indexOf(`\n${nextTarget}\n`, start + 1);
  assert.ok(start >= 0 && end > start, `${target} target is missing`);
  return source.slice(start, end);
}

test("migration workspace check is an independent read-only entry before Git commit", async () => {
  const source = await readFile(makefileURL, "utf8");
  const check = targetBody(source, "migrate_check", "migrate:");
  assert.match(check, /node \.\.\/scripts\/qa\/migration-contracts\.mjs/u);
  assert.doesNotMatch(check, /local-migration-workflow|dev_stop|migrate_apply|git status/u);
});

test("migration make targets keep the guarded low-level plan and apply wrapper", async () => {
  const source = await readFile(makefileURL, "utf8");
  const workflow = targetBody(source, "migrate", "migrate_prepare:");
  const prepare = targetBody(source, "migrate_prepare", "migrate_execute:");
  const execute = targetBody(source, "migrate_execute", "migrate_status:");
  const status = targetBody(source, "migrate_status", "migrate_audit:");
  const plan = targetBody(source, "migrate_plan", "migrate_apply:");
  const apply = targetBody(source, "migrate_apply", ".PHONY: print_db_url");
  assert.match(workflow, /local-migration-workflow\.mjs/u);
  assert.match(workflow, /LOCAL_MIGRATION_WORKFLOW_MODE=run/u);
  assert.match(prepare, /LOCAL_MIGRATION_WORKFLOW_MODE=prepare/u);
  assert.match(execute, /LOCAL_MIGRATION_WORKFLOW_MODE=execute/u);
  assert.match(execute, /MIGRATE_OPERATION_ID_FROM_COMMAND_ENV/u);
  assert.match(execute, /MIGRATE_OPERATION_CONFIRM_FROM_COMMAND_ENV/u);
  assert.match(status, /local-migration\.mjs status/u);
  assert.match(plan, /LOCAL_MIGRATION_WORKFLOW_MODE=prepare/u);
  assert.match(apply, /LOCAL_MIGRATION_WORKFLOW_MODE=resume/u);
  assert.match(plan, /local-migration\.mjs plan/u);
  assert.match(apply, /local-migration\.mjs apply/u);
  assert.match(plan, /MIGRATE_TARGET_CONFIRM_FROM_COMMAND_ENV/u);
  assert.match(apply, /MIGRATE_CONFIRM_FROM_COMMAND_ENV/u);
  assert.match(apply, /MIGRATE_MAINTENANCE_CONFIRM_FROM_COMMAND_ENV/u);
  for (const body of [plan, apply]) {
    assert.match(body, /git rev-parse --git-path plush-local-migration\.lock/u);
    assert.match(body, /\$\(LOCAL_MIGRATION_LOCK\)/u);
  }
  assert.match(source, /LOCAL_MIGRATION_LOCK :=.*command -v lockf.*lockf -t 0.*flock -n/u);
  assert.doesNotMatch(source, /^\s*(?:-?include\s+|export\s*$)/mu);
  for (const key of [
    "MIGRATE_TARGET_CONFIRM",
    "MIGRATE_CONFIRM",
    "MIGRATE_MAINTENANCE_CONFIRM",
    "MIGRATE_OPERATION_ID",
    "MIGRATE_OPERATION_CONFIRM",
  ]) {
    assert(source.includes(key + "_FROM_COMMAND_ENV := $(" + key + ")"));
  }
  assert.doesNotMatch(source, /echo\s+"using DB_URL=\$\$URL"/u);
  assert.match(
    targetBody(source, "print_db_url", ".PHONY: seed_role_demo_admins"),
    /-safe-target/u,
  );
});

test("bare legacy plan and apply targets route into the safe high-level workflow", async () => {
  const source = await readFile(makefileURL, "utf8");
  const plan = targetBody(source, "migrate_plan", "migrate_apply:");
  const apply = targetBody(source, "migrate_apply", ".PHONY: print_db_url");
  assert.match(
    plan,
    /if \[ -z "\$\(MIGRATE_TARGET_CONFIRM_FROM_COMMAND_ENV\)" \]/u,
  );
  assert.match(plan, /LOCAL_MIGRATION_WORKFLOW_MODE=prepare/u);
  assert.match(
    apply,
    /if \[ -z "\$\(MIGRATE_CONFIRM_FROM_COMMAND_ENV\)" \] \|\| \[ -z "\$\(MIGRATE_MAINTENANCE_CONFIRM_FROM_COMMAND_ENV\)" \]/u,
  );
  assert.match(apply, /LOCAL_MIGRATION_WORKFLOW_MODE=resume/u);
  for (const body of [plan, apply]) {
    assert.match(body, /LOCAL_MIGRATION_OPERATION_ID=""/u);
    assert.match(body, /LOCAL_MIGRATION_OPERATION_CONFIRM=""/u);
    assert.ok(
      body.indexOf("local-migration-workflow.mjs") <
        body.indexOf("local-migration.mjs"),
      "the bare compatibility branch must precede the tokenized low-level branch",
    );
  }
});

test("migration data audit is a read-only entry without stopping the backend or applying migrations", async () => {
  const source = await readFile(makefileURL, "utf8");
  const audit = targetBody(source, "migrate_audit", "migrate_plan:");
  assert.match(audit, /node \.\.\/scripts\/local-migration\.mjs audit/u);
  assert.doesNotMatch(
    audit,
    /local-migration-workflow|dev_stop|migrate_apply|MIGRATE_CONFIRM|--tx-mode/u,
  );
});

test("migration makefile separates interactive run from explicit non-interactive phases", async () => {
  const source = await readFile(makefileURL, "utf8");
  const workflow = targetBody(source, "migrate", "migrate_prepare:");
  const prepare = targetBody(source, "migrate_prepare", "migrate_execute:");
  const execute = targetBody(source, "migrate_execute", "migrate_status:");
  assert.doesNotMatch(workflow, /MIGRATE_OPERATION_.*FROM_COMMAND_ENV/u);
  assert.doesNotMatch(prepare, /MIGRATE_OPERATION_.*FROM_COMMAND_ENV/u);
  assert.match(workflow, /LOCAL_MIGRATION_OPERATION_ID=""/u);
  assert.match(prepare, /LOCAL_MIGRATION_OPERATION_ID=""/u);
  assert.match(execute, /LOCAL_MIGRATION_OPERATION_ID/u);
  assert.match(execute, /LOCAL_MIGRATION_OPERATION_CONFIRM/u);
  for (const body of [workflow, prepare, execute]) {
    assert.match(body, /local-migration-workflow\.mjs/u);
    assert.doesNotMatch(body, /local-migration\.mjs (?:plan|apply)/u);
    assert.doesNotMatch(body, /MIGRATE_MAINTENANCE_CONFIRM/u);
  }
});

test("migration generation pins Atlas and closes checksum/revision escape hatches", async () => {
  const source = await readFile(makefileURL, "utf8");
  assert.match(source, /ATLAS_VERSION \?= v1\.3\.0/u);
  assert.match(source, /atlas_check:/u);
  assert.match(source, /Atlas 版本必须是 \$\(ATLAS_VERSION\)/u);
  assert.match(source, /ent_migrate: atlas_check/u);
  assert.match(
    source,
    /--dev-url "docker:\/\/postgres\/18\.6\/dev\?search_path=public"/u,
  );
  assert.doesNotMatch(
    source,
    /--dev-url "docker:\/\/postgres\/18\/dev\?search_path=public"/u,
  );
  assert.match(source, /migrate_hash: atlas_check/u);
  assert.match(source, /git --no-optional-locks -c diff\.autoRefreshIndex=false diff --exit-code --name-only -- internal\/data\/model\/migrate/u);
  assert.match(source, /git --no-optional-locks -c diff\.autoRefreshIndex=false diff --cached --name-only -- internal\/data\/model\/migrate/u);
  assert.match(source, /migrate_hash 只用于新增 custom migration/u);
  assert.doesNotMatch(source, /curl\s+-sSf\s+https:\/\/atlasgo\.sh/u);

  const migrateSet = targetBody(source, "migrate_set", ".PHONY: ent_generate");
  assert.match(migrateSet, /make migrate_set 已封闭/u);
  assert.doesNotMatch(migrateSet, /atlas migrate set/u);
  assert.doesNotMatch(migrateSet, /\$\$DB_URL/u);
});

test("shared-development migration targets preserve terminal receipts without tracing confirmations", async () => {
  const source = await readFile(makefileURL, "utf8");
  const bodies = [
    targetBody(source, "migrate", "migrate_prepare:"),
    targetBody(source, "migrate_prepare", "migrate_execute:"),
    targetBody(source, "migrate_execute", "migrate_status:"),
    targetBody(source, "migrate_status", "migrate_audit:"),
    targetBody(source, "migrate_audit", "migrate_plan:"),
    targetBody(source, "migrate_plan", "migrate_apply:"),
    targetBody(source, "migrate_apply", ".PHONY: print_db_url"),
  ];
  for (const body of bodies) {
    assert.doesNotMatch(body, /(?:^|\s)(?:1?>|2>|&>)\s*\/dev\/null/u);
    assert.doesNotMatch(body, /(?:^|[;&]\s*)set\s+-x\b/u);
    assert.doesNotMatch(
      body,
      /(?:echo|printf)[^\n]*(?:MIGRATE_(?:TARGET_)?CONFIRM|MIGRATE_MAINTENANCE_CONFIRM|MIGRATE_OPERATION_CONFIRM)/u,
    );
  }
});

test("migration wrapper audits, rehearses, applies one transaction, and reads status back", async () => {
  const source = await readFile(migrationScriptURL, "utf8");
  const auditIndex = source.indexOf("runExistingUpgradeAudits");
  const lifecycleIndex = source.indexOf("runLifecycleAudit");
  const rehearsalIndex = source.indexOf("runRollbackRehearsal");
  const applyIndex = source.lastIndexOf('"migrate",');
  const postStatusIndex = source.indexOf("const postStatus");
  assert.ok(auditIndex >= 0);
  assert.ok(lifecycleIndex > auditIndex);
  assert.ok(rehearsalIndex > lifecycleIndex);
  assert.ok(applyIndex > rehearsalIndex);
  assert.ok(postStatusIndex > applyIndex);
  assert.match(source, /"--tx-mode",\s*"all"/u);
  assert.match(source, /ROLLBACK/u);
  assert.match(source, /other_client_sessions/u);
  assert.match(source, /pending migration 事务回滚预演失败/u);
  assert.match(source, /apply_failed_no_revision_advance/u);
  assert.match(source, /committed_unverified/u);
  assert.match(source, /"schema",\s*"diff"/u);
  assert.match(source, /applied_verified/u);
});

test("migration wrapper ignores passive idle clients and blocks dangerous session states", async () => {
  const source = await readFile(migrationScriptURL, "utf8");
  assert.match(source, /plush\.local-migration-clients\/v2/u);
  assert.match(source, /activity\.xact_start IS NOT NULL/u);
  assert.match(source, /activity\.backend_xmin IS NOT NULL/u);
  assert.match(source, /held_lock\.locktype = 'advisory'/u);
  assert.match(source, /state !== "idle"/u);
  assert.match(source, /waitEventType !== "Client"/u);
  assert.match(source, /const blocksMigration = blockerReason !== "none"/u);
  assert.match(source, /passiveIdleCount/u);
  assert.match(source, /blockingCount/u);
  assert.doesNotMatch(source, /^\s+passiveIdle,$/mu);
  assert.match(source, /enforceDatabaseClientBoundary\(context, "final"\)/u);
  assert.match(source, /"--lock-timeout",\s*"10s"/u);
  assert.match(source, /"-c lock_timeout=5s"/u);
  assert.match(source, /"-c statement_timeout=120s"/u);
  assert.doesNotMatch(source, /pg_terminate_backend/u);
  assert.doesNotMatch(source, /DISCONNECT_LOCAL_IDLE_DBGATE/u);
});

test("Make never evaluates private files or overrides pinned image defaults implicitly", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const { mkdir, mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "server-make-config-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, "server");
  for (const dir of ["server/internal", "server/api", "config"]) {
    await mkdir(join(root, dir), { recursive: true });
  }
  await writeFile(join(cwd, "Makefile"), await readFile(makefileURL));
  for (const file of ["server/.env", "config/dev-ports.env", "config/dev-ports.local.env"]) {
    await writeFile(join(root, file), "$(error interpreted private configuration)\n");
  }
  const print = (...args) => execFileSync("make", ["-n", ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: root, GIT_OPTIONAL_LOCKS: "0" },
  });
  assert.doesNotMatch(print("build_server"), /(?:NODE_BUILDER|GO_BUILDER|RUNTIME_BASE)_IMAGE=/u);
  assert.match(print("build_server", "GO_BUILDER_IMAGE=fixture:local"), /GO_BUILDER_IMAGE=fixture:local/u);
  assert.match(print("reset_local_admin_password"), /local-admin-command\.mjs reset-local-admin-password/u);
  assert.match(print("seed_role_demo_admins"), /local-admin-command\.mjs seed-role-demo-admins/u);
  assert.doesNotMatch(print("migrate_execute"), /interpreted private/u);
});
