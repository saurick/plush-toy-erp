import { getDeploymentTarget } from "./deployment-targets.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const repoRoot = path.resolve(new URL("../..", import.meta.url).pathname);
const migrateScript = path.join(
  repoRoot,
  "server/deploy/compose/prod/migrate_online.sh",
);
const populatedUpgradePreflight = path.join(
  repoRoot,
  "scripts/qa/populated-upgrade-preflight.sh",
);
const systemFlock = findCommand("flock");
const perl = findCommand("perl");
const fixtureScratchRoot = path.join(repoRoot, "output", "qa-tmp");

function createFixtureRoot() {
  fs.mkdirSync(fixtureScratchRoot, { recursive: true, mode: 0o700 });
  fs.chmodSync(fixtureScratchRoot, 0o700);
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(fixtureScratchRoot, "migrate-online-")),
  );
  assert.doesNotMatch(
    root,
    /^\/(?:tmp|var\/tmp|dev\/shm)(?:\/|$)/u,
    "migration fixture root must not use a shared temporary directory",
  );
  return root;
}

function findCommand(command) {
  const result = spawnSync("sh", ["-c", `command -v ${command}`], {
    encoding: "utf8",
  });
  return result.status === 0 ? result.stdout.trim() : "";
}

function writeExecutable(filePath, source) {
  fs.writeFileSync(filePath, source, "utf8");
  fs.chmodSync(filePath, 0o755);
}

function createFixture({ useSystemFlock = false } = {}) {
  const root = createFixtureRoot();
  const binDir = path.join(root, "bin");
  const migrateDir = path.join(root, "migrations");
  const fixtureMigrateScript = path.join(root, "migrate_online.sh");
  const composeFile = path.join(root, "compose.yml");
  const composeOverrideFile = path.join(root, "compose.demo-133.yml");
  const composeEnvFile = path.join(root, "runtime", ".env.demo-133");
  const targetRoot = path.join(root, "plush-toy-erp-demo-v1");
  const targetPostgresDataDir = path.join(targetRoot, "data/postgres");
  const targetMigrationLockFile = path.join(targetRoot, "run/atlas-migrate.lock");
  const atlasLog = path.join(root, "atlas.log");
  const atlasState = path.join(root, "atlas.state");
  const psqlLog = path.join(root, "psql.log");
  const eventLog = path.join(root, "events.log");
  const flockLog = path.join(root, "flock.log");
  const composeLog = path.join(root, "compose.log");
  const lockDir = path.join(root, "private-lock");
  const lockFile = path.join(lockDir, "migration.lock");
  const atlasBin = path.join(binDir, "atlas");
  fs.copyFileSync(
    path.join(repoRoot, "server/deploy/compose/prod/validate_target_compose_override.sh"),
    path.join(root, "validate_target_compose_override.sh"),
  );
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(migrateDir, { recursive: true });
  fs.writeFileSync(
    path.join(migrateDir, "20260101000000_initial.sql"),
    "CREATE TABLE initial_fixture (id bigint PRIMARY KEY);\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(migrateDir, "20260102000000_pending.sql"),
    "ALTER TABLE initial_fixture ADD COLUMN note text;\n",
    "utf8",
  );
  fs.writeFileSync(path.join(migrateDir, "atlas.sum"), "h1:test\n", "utf8");
  fs.mkdirSync(path.dirname(composeEnvFile), { recursive: true });
  const productionRootContract =
    "TARGET_ROOT=/root/deploy/plush-toy-erp-demo-v1";
  const productionEnvContract =
    "TARGET_COMPOSE_ENV_FILE=$TARGET_ROOT/runtime/.env.demo-133";
  const productionMigrateDirContract =
    "TARGET_MIG_DIR=$SERVER_ROOT/internal/data/model/migrate";
  const productionAtlasContract =
    "TARGET_ATLAS_BIN=$TARGET_ROOT/tools/atlas/v1.3.0/atlas";
  const productionPreflightContract =
    "TARGET_POPULATED_UPGRADE_PREFLIGHT=$SERVER_ROOT/../scripts/qa/populated-upgrade-preflight.sh";
  let fixtureMigrateSource = fs.readFileSync(migrateScript, "utf8");
  assert.match(
    fixtureMigrateSource,
    /ATLAS_BIN="\$\{ATLAS_BIN:-\/usr\/local\/bin\/atlas\}"/u,
  );
  assert.match(fixtureMigrateSource, new RegExp(productionRootContract, "u"));
  fixtureMigrateSource = fixtureMigrateSource
    .replace(
      productionRootContract,
      `TARGET_ROOT=${targetRoot}`,
    )
    .replace(productionEnvContract, `TARGET_COMPOSE_ENV_FILE=${composeEnvFile}`)
    .replace(productionMigrateDirContract, `TARGET_MIG_DIR=${migrateDir}`)
    .replace(productionAtlasContract, `TARGET_ATLAS_BIN=${atlasBin}`)
    .replace(
      productionPreflightContract,
      `TARGET_POPULATED_UPGRADE_PREFLIGHT=${populatedUpgradePreflight}`,
    );
  fs.writeFileSync(fixtureMigrateScript, fixtureMigrateSource, "utf8");
  fs.chmodSync(fixtureMigrateScript, 0o755);
  fs.writeFileSync(
    composeFile,
    "services:\n  postgres:\n    image: postgres:18.6\n",
    "utf8",
  );

  writeExecutable(
    path.join(binDir, "docker"),
    `#!/bin/sh
if [ "$1" = "compose" ] && [ "$2" = "version" ]; then
  exit 0
fi
if [ "$1" = "compose" ]; then
  printf '%s\n' "$*" >> "$COMPOSE_LOG"
fi
case " $* " in
  *" ps -q app-server "*)
    if [ -n "\${APP_SERVER_CID:-}" ]; then
      printf '%s\n' "$APP_SERVER_CID"
    fi
    exit 0
    ;;
  *" ps -q "*)
    printf '%s\n' "\${POSTGRES_CID_OUTPUT-postgres-test-cid}"
    exit 0
    ;;
esac
if [ "$1" = "inspect" ] && [ "$2" = "--format" ]; then
  template=$3
  container_id=$4
  case "$template" in
    *com.docker.compose.project*)
      if [ "$container_id" = "\${APP_SERVER_CID:-}" ]; then
        printf '%s\n' "\${FAKE_APP_PROJECT:-plush-toy-erp-demo-v1}"
      else
        printf '%s\n' "\${FAKE_POSTGRES_PROJECT:-plush-toy-erp-demo-v1}"
      fi
      ;;
    '{{.Name}}')
      if [ "$container_id" = "\${APP_SERVER_CID:-}" ]; then
        printf '/%s\n' "\${FAKE_APP_NAME:-plush-toy-erp-demo-v1-server}"
      else
        printf '/%s\n' "\${FAKE_POSTGRES_NAME:-plush-toy-erp-demo-v1-postgres}"
      fi
      ;;
    *NetworkSettings.Ports*)
      printf '%s\n' "\${FAKE_POSTGRES_BINDING:-127.0.0.1|55436}"
      ;;
    *Mounts*)
      printf 'bind|%s\n' "$FAKE_POSTGRES_DATA_DIR"
      ;;
    *) exit 1 ;;
  esac
  exit 0
fi
if [ "$1" = "exec" ]; then
  if [ "$3" = "/usr/local/bin/plush-database-roles" ]; then
    printf '%s\n' 'database_permissions=verified'
    exit 0
  fi
  case "$*" in
    *pg_control_system*) printf '%s' '7777777777777777777' ;;
    *POSTGRES_DB*) printf '%s' "\${FAKE_POSTGRES_DB:-plush_erp}" ;;
    *POSTGRES_PASSWORD*) printf '%s' "\${FAKE_POSTGRES_PASSWORD:-test-postgres-password}" ;;
    *POSTGRES_MIGRATOR_PASSWORD*) printf '%s' "\${FAKE_POSTGRES_MIGRATOR_PASSWORD:-test-migrator-password-123}" ;;
    *POSTGRES_USER*) printf '%s' "\${FAKE_POSTGRES_USER:-postgres}" ;;
    *) exit 1 ;;
  esac
  exit 0
fi
exit 1
`,
  );

  writeExecutable(
    atlasBin,
    `#!/bin/sh
if [ "$1" = "version" ]; then
  printf '%s\n' 'atlas version v1.3.0'
  exit 0
fi
case "$*" in
  "migrate validate "*) phase='validate' ;;
  "migrate status "*) phase='status' ;;
  "migrate apply --dry-run "*) phase='dry-run' ;;
  "migrate apply "*) phase='apply' ;;
  "schema inspect "*) phase='schema-readback' ;;
  *) phase='unknown' ;;
esac
printf '%s\n' "$*" >> "$ATLAS_LOG"
printf '%s start %s\n' "\${RUN_LABEL:-run}" "$phase" >> "$EVENT_LOG"
if [ "\${ATLAS_SLEEP_PHASE:-}" = "$phase" ]; then
  sleep "\${ATLAS_SLEEP_SECONDS:-1}"
fi
if [ "\${ATLAS_FAIL_PHASE:-}" = "$phase" ]; then
  exit "\${ATLAS_FAIL_CODE:-42}"
fi
case "$phase" in
  status)
    if [ "\${ATLAS_FRESH_STATUS:-}" = "1" ]; then
      printf '%s\n' '{"Status":"PENDING","Current":"No migration applied yet","Next":"20260101000000","Available":[{"Version":"20260101000000"},{"Version":"20260102000000"}],"Applied":null}'
    elif [ -f "$ATLAS_STATE" ]; then
      printf '%s\n' '{"Status":"OK","Current":"20260102000000","Next":"Already at latest version","Available":[{"Version":"20260101000000"},{"Version":"20260102000000"}],"Applied":[{"Version":"20260101000000"},{"Version":"20260102000000"}]}'
    else
      printf '%s\n' '{"Status":"PENDING","Current":"20260101000000","Next":"20260102000000","Available":[{"Version":"20260101000000"},{"Version":"20260102000000"}],"Applied":[{"Version":"20260101000000"}]}'
    fi
    ;;
  dry-run)
    printf '%s\n' 'ALTER TABLE initial_fixture ADD COLUMN note text;'
    ;;
  apply)
    : > "$ATLAS_STATE"
    ;;
  schema-readback)
    printf '%s\n' 'CREATE TABLE initial_fixture (id bigint PRIMARY KEY, note text);'
    ;;
esac
printf '%s end %s\n' "\${RUN_LABEL:-run}" "$phase" >> "$EVENT_LOG"
`,
  );

  const psqlBin = path.join(binDir, "psql");
  writeExecutable(
    psqlBin,
    `#!/bin/sh
if [ -n "\${PGPASSWORD:-}" ]; then
  password_present=1
else
  password_present=0
fi
printf '%s\n' "host=\${PGHOST:-}|port=\${PGPORT:-}|database=\${PGDATABASE:-}|user=\${PGUSER:-}|password_present=$password_present|sslmode=\${PGSSLMODE:-}" >> "$PSQL_LOG"
case "$*" in
  *"FROM pg_roles AS role"*)
    printf '%s|erp_migrator|127.0.0.1|5435|180001|f|f|f|f\n' "\${FAKE_POSTGRES_DB:-plush_erp}"
    exit 0
    ;;
  *"forbidden_object"*)
    printf '%s\n' '0|0|0'
    exit 0
    ;;
esac
payload=''
previous=''
for argument in "$@"; do
  if [ "$previous" = "--file" ]; then
    payload=$(cat "$argument")
    break
  fi
  previous=$argument
done
if [ -z "$payload" ]; then
  payload=$(cat)
fi
if printf '%s' "$payload" | grep -q 'ROLLBACK;'; then
  printf '%s start rollback-rehearsal\n' "\${RUN_LABEL:-run}" >> "$EVENT_LOG"
  printf '%s\n' 'database_programmability=0|0|0' 'ROLLBACK'
  printf '%s end rollback-rehearsal\n' "\${RUN_LABEL:-run}" >> "$EVENT_LOG"
  exit 0
fi
case "$payload" in
  *plush_populated_upgrade*) audit='populated-upgrade' ;;
  *plush_customer_config_cutover*) audit='customer-config-cutover' ;;
  *plush_database_constraint_preflight*) audit='database-constraints' ;;
  *) audit='unknown-audit' ;;
esac
printf '%s start %s\n' "\${RUN_LABEL:-run}" "$audit" >> "$EVENT_LOG"
if [ -n "\${PREFLIGHT_FAIL_CODE:-}" ] && { [ -z "\${PREFLIGHT_FAIL_AUDIT:-}" ] || [ "$PREFLIGHT_FAIL_AUDIT" = "$audit" ]; }; then
  printf '%s fail %s\n' "\${RUN_LABEL:-run}" "$audit" >> "$EVENT_LOG"
  exit "$PREFLIGHT_FAIL_CODE"
fi
printf '%s end %s\n' "\${RUN_LABEL:-run}" "$audit" >> "$EVENT_LOG"
`,
  );

  if (!useSystemFlock) {
    writeExecutable(
      path.join(binDir, "flock"),
      `#!/bin/sh
printf '%s\n' "$*" >> "$FLOCK_LOG"
exit 0
`,
    );
  } else if (!systemFlock) {
    assert(
      perl,
      "the portable flock fixture requires Perl when flock is unavailable",
    );
    writeExecutable(
      path.join(binDir, "flock"),
      `#!${perl}
use strict;
use warnings;
use Fcntl qw(LOCK_EX);
my $fd = shift @ARGV;
die "missing file descriptor\\n" unless defined $fd && $fd =~ /^\\d+$/;
open(my $lock_handle, ">&=$fd") or die "dup fd $fd failed: $!\\n";
flock($lock_handle, LOCK_EX) or die "flock fd $fd failed: $!\\n";
`,
    );
  }

  return {
    root,
    migrateScript: fixtureMigrateScript,
    composeFile,
    composeOverrideFile,
    composeEnvFile,
    targetPostgresDataDir,
    targetMigrationLockFile,
    lockDir,
    lockFile,
    atlasLog,
    psqlLog,
    eventLog,
    flockLog,
    composeLog,
    env: {
      ...process.env,
      PATH: `${binDir}${path.delimiter}${process.env.PATH || ""}`,
      COMPOSE_OVERRIDE_FILE: "",
      COMPOSE_ENV_FILE: "",
      MIG_DIR: migrateDir,
      ATLAS_BIN: atlasBin,
      PSQL_BIN: psqlBin,
      POPULATED_UPGRADE_PREFLIGHT: populatedUpgradePreflight,
      DB_URL: "postgres://test:test@127.0.0.1:5435/test?sslmode=disable",
      MIGRATION_LOCK_FILE: lockFile,
      ATLAS_LOG: atlasLog,
      ATLAS_STATE: atlasState,
      PSQL_LOG: psqlLog,
      EVENT_LOG: eventLog,
      FLOCK_LOG: flockLog,
      COMPOSE_LOG: composeLog,
    },
  };
}

function configureRegisteredDemoFixture(fixture, replacements = {}) {
  const postgresDataDir = fixture.targetPostgresDataDir;
  const migrationLockFile = fixture.targetMigrationLockFile;
  const values = new Map([
    ["PROJECT_SLUG", "plush-toy-erp-demo-v1"],
    ["ERP_CUSTOMER_KEY", "yoyoosun"],
    ["POSTGRES_DB", "plush_erp_demo_v1"],
    ["POSTGRES_USER", "postgres"],
    ["POSTGRES_PASSWORD", "test-postgres-password"],
    ["POSTGRES_APP_PASSWORD", "test-app-password-12345"],
    ["POSTGRES_MIGRATOR_PASSWORD", "test-migrator-password-123"],
    ["POSTGRES_BACKUP_PASSWORD", "test-backup-password-123"],
    ["POSTGRES_DATA_DIR", postgresDataDir],
    ["MIGRATION_LOCK_FILE", migrationLockFile],
    ["POSTGRES_BIND_ADDR", "127.0.0.1"],
    ["APP_HTTP_BIND_ADDR", "127.0.0.1"],
    ["WEB_DESKTOP_BIND_ADDR", "127.0.0.1"],
    ["POSTGRES_PORT", "55436"],
    ["APP_HTTP_PORT", "8325"],
    ["WEB_DESKTOP_PORT", "5195"],
    ["JAEGER_6831_PORT", "61002"],
    ["JAEGER_6832_PORT", "61003"],
    ["JAEGER_UI_PORT", "61005"],
    ["JAEGER_14268_PORT", "61006"],
    ["JAEGER_14250_PORT", "61007"],
    ["JAEGER_9411_PORT", "61008"],
    ["JAEGER_OTLP_GRPC_PORT", "61009"],
    ["JAEGER_OTLP_HTTP_PORT", "61010"],
    ["ERP_ALLOW_CUSTOMER_TRIAL_CONFIG", "1"],
    ["ERP_CUSTOMER_TRIAL_TARGET", "customer-trial-133"],
  ]);
  for (const [key, value] of Object.entries(replacements)) {
    values.set(key, value);
  }

  fs.writeFileSync(
    fixture.composeOverrideFile,
    "# registered demo compose project\nname: plush-toy-erp-demo-v1\n",
    "utf8",
  );
  fs.writeFileSync(
    fixture.composeEnvFile,
    `${[...values].map(([key, value]) => `${key}=${value}`).join("\n")}\n`,
    "utf8",
  );
  fs.chmodSync(fixture.composeEnvFile, 0o600);

  delete fixture.env.DB_URL;
  delete fixture.env.MIGRATION_LOCK_FILE;
  delete fixture.env.POSTGRES_HOST;
  delete fixture.env.POSTGRES_HOST_PORT;
  delete fixture.env.POSTGRES_SERVICE;
  delete fixture.env.APP_SERVICE;
  delete fixture.env.COMPOSE_FILE;
  delete fixture.env.MIG_DIR;
  delete fixture.env.ATLAS_BIN;
  delete fixture.env.PSQL_BIN;
  delete fixture.env.POPULATED_UPGRADE_PREFLIGHT;
  for (const key of values.keys()) delete fixture.env[key];
  for (const key of [
    "COMPOSE_PROJECT_NAME",
    "COMPOSE_PROFILES",
    "COMPOSE_ENV_FILES",
    "COMPOSE_PATH_SEPARATOR",
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
  ]) {
    delete fixture.env[key];
  }

  fixture.env.COMPOSE_OVERRIDE_FILE = fixture.composeOverrideFile;
  fixture.env.COMPOSE_ENV_FILE = fixture.composeEnvFile;
  fixture.env.DEPLOYMENT_TARGET_KEY = "demo-133";
  fixture.env.FAKE_POSTGRES_DATA_DIR = values.get("POSTGRES_DATA_DIR");
  fixture.env.FAKE_POSTGRES_DB = values.get("POSTGRES_DB");
  return { values, postgresDataDir, migrationLockFile };
}

const configureCustomerTrialFixture = configureRegisteredDemoFixture;

function configureRegisteredCustomerTestFixture(fixture, targetKey = "customer-test-133") {
  const target = getDeploymentTarget(targetKey);
  const targetRoot = path.join(fixture.root, target.compose.projectName);
  const postgresDataDir = path.join(targetRoot, "data/postgres");
  const migrationLockFile = path.join(targetRoot, "run/atlas-migrate.lock");
  const composeOverrideFile = path.join(
    fixture.root,
    target.compose.overrideFile,
  );
  const composeEnvFile = path.join(
    fixture.root,
    "runtime",
    `.env.${target.key}`,
  );
  const productionRootContract =
    `TARGET_ROOT=${target.filesystem.root}`;
  const productionEnvContract =
    `TARGET_COMPOSE_ENV_FILE=$TARGET_ROOT/runtime/.env.${target.key}`;
  const source = fs
    .readFileSync(fixture.migrateScript, "utf8")
    .replace(productionRootContract, `TARGET_ROOT=${targetRoot}`)
    .replace(
      productionEnvContract,
      `TARGET_COMPOSE_ENV_FILE=${composeEnvFile}`,
    );
  assert.notEqual(source, fs.readFileSync(fixture.migrateScript, "utf8"));
  fs.writeFileSync(fixture.migrateScript, source, "utf8");

  fixture.composeOverrideFile = composeOverrideFile;
  fixture.composeEnvFile = composeEnvFile;
  const values = new Map([
    ["PROJECT_SLUG", target.compose.projectName],
    ["ERP_CUSTOMER_KEY", "yoyoosun"],
    ["POSTGRES_DB", target.database.name],
    ["POSTGRES_USER", "postgres"],
    ["POSTGRES_PASSWORD", "test-postgres-password"],
    ["POSTGRES_APP_PASSWORD", "test-app-password-12345"],
    ["POSTGRES_MIGRATOR_PASSWORD", "test-migrator-password-123"],
    ["POSTGRES_BACKUP_PASSWORD", "test-backup-password-123"],
    ["POSTGRES_DATA_DIR", postgresDataDir],
    ["MIGRATION_LOCK_FILE", migrationLockFile],
    ["POSTGRES_BIND_ADDR", "127.0.0.1"],
    ["APP_HTTP_BIND_ADDR", "127.0.0.1"],
    ["WEB_DESKTOP_BIND_ADDR", "127.0.0.1"],
    ["POSTGRES_PORT", String(target.runtime.postgres.hostPort)],
    ["APP_HTTP_PORT", String(target.runtime.app.hostPort)],
    ["WEB_DESKTOP_PORT", String(target.runtime.web.hostPort)],
    ["JAEGER_6831_PORT", String(target.runtime.jaeger.ports.agentThriftCompact)],
    ["JAEGER_6832_PORT", String(target.runtime.jaeger.ports.agentThriftBinary)],
    ["JAEGER_UI_PORT", String(target.runtime.jaeger.ports.ui)],
    ["JAEGER_14268_PORT", String(target.runtime.jaeger.ports.collectorHttp)],
    ["JAEGER_14250_PORT", String(target.runtime.jaeger.ports.collectorGrpc)],
    ["JAEGER_9411_PORT", String(target.runtime.jaeger.ports.zipkin)],
    ["JAEGER_OTLP_GRPC_PORT", String(target.runtime.jaeger.ports.otlpGrpc)],
    ["JAEGER_OTLP_HTTP_PORT", String(target.runtime.jaeger.ports.otlpHttp)],
    ["ERP_ALLOW_CUSTOMER_TRIAL_CONFIG", "0"],
    ["ERP_CUSTOMER_TRIAL_TARGET", ""],
  ]);

  fs.copyFileSync(
    path.join(repoRoot, "server/deploy/compose/prod", target.compose.overrideFile),
    composeOverrideFile,
  );
  fs.writeFileSync(
    composeEnvFile,
    `${[...values].map(([key, value]) => `${key}=${value}`).join("\n")}\n`,
    "utf8",
  );
  fs.chmodSync(composeEnvFile, 0o600);

  for (const key of [
    "DB_URL",
    "MIGRATION_LOCK_FILE",
    "POSTGRES_HOST",
    "POSTGRES_HOST_PORT",
    "POSTGRES_SERVICE",
    "APP_SERVICE",
    "COMPOSE_FILE",
    "MIG_DIR",
    "ATLAS_BIN",
    "PSQL_BIN",
    "POPULATED_UPGRADE_PREFLIGHT",
    ...values.keys(),
    "COMPOSE_PROJECT_NAME",
    "COMPOSE_PROFILES",
    "COMPOSE_ENV_FILES",
    "COMPOSE_PATH_SEPARATOR",
    "DOCKER_HOST",
    "DOCKER_CONTEXT",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
  ]) {
    delete fixture.env[key];
  }

  Object.assign(fixture.env, {
    COMPOSE_OVERRIDE_FILE: composeOverrideFile,
    COMPOSE_ENV_FILE: composeEnvFile,
    DEPLOYMENT_TARGET_KEY: target.key,
    FAKE_POSTGRES_DATA_DIR: postgresDataDir,
    FAKE_POSTGRES_DB: target.database.name,
    FAKE_POSTGRES_PROJECT: target.compose.projectName,
    FAKE_POSTGRES_NAME: `${target.compose.projectName}-postgres`,
    FAKE_POSTGRES_BINDING: `127.0.0.1|${target.runtime.postgres.hostPort}`,
  });
  return { values, postgresDataDir, migrationLockFile };
}

function readLines(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function atlasPhases(filePath) {
  return readLines(filePath).map((line) => {
    if (line.startsWith("migrate validate ")) return "validate";
    if (line.startsWith("migrate status ")) return "status";
    if (line.startsWith("migrate apply --dry-run ")) return "dry-run";
    if (line.startsWith("migrate apply ")) return "apply";
    if (line.startsWith("schema inspect ")) return "schema-readback";
    return "unknown";
  });
}

function expectedEvents(phases, label = "run") {
  return phases.flatMap((phase) => [
    `${label} start ${phase}`,
    `${label} end ${phase}`,
  ]);
}

function runMigration(fixture, args = [], extraEnv = {}) {
  return spawnSync("sh", [fixture.migrateScript, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe", "pipe"],
    env: {
      ...fixture.env,
      ...(args.includes("--apply")
        ? { MIGRATION_MAINTENANCE_CONFIRMED: "1" }
        : {}),
      ...extraEnv,
    },
  });
}

function spawnMigration(fixture, args = [], extraEnv = {}) {
  const child = spawn("sh", [fixture.migrateScript, ...args], {
    cwd: repoRoot,
    env: {
      ...fixture.env,
      ...(args.includes("--apply")
        ? { MIGRATION_MAINTENANCE_CONFIRMED: "1" }
        : {}),
      ...extraEnv,
    },
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (status) => resolve({ status, stdout, stderr }));
  });
}

async function waitForLine(filePath, expected, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (readLines(filePath).includes(expected)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${expected}`);
}

test("migrate_online canonical 模式保持单 compose 文件且不注入登记目标 project", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--status-only"]);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(readLines(fixture.composeLog), [
      `compose -f ${fixture.composeFile} ps -q postgres`,
    ]);
    assert.doesNotMatch(result.stdout, /plush-toy-erp-demo-v1/u);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 接受 Atlas v1.3.0 的全新数据库 Applied null 状态", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--status-only"], {
      ATLAS_FRESH_STATUS: "1",
    });

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /Current Version: No migration applied yet/u);
    assert.match(result.stdout, /Pending Files:\s+2/u);
    assert.deepEqual(atlasPhases(fixture.atlasLog), [
      "validate",
      "status",
      "schema-readback",
    ]);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online canonical 模式继续允许既有 COMPOSE_FILE 覆盖", () => {
  const fixture = createFixture();
  try {
    const alternateComposeFile = path.join(
      fixture.root,
      "compose.canonical.yml",
    );
    fs.copyFileSync(fixture.composeFile, alternateComposeFile);
    const result = runMigration(fixture, ["--status-only"], {
      COMPOSE_FILE: alternateComposeFile,
    });

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(readLines(fixture.composeLog), [
      `compose -f ${alternateComposeFile} ps -q postgres`,
    ]);
    assert.doesNotMatch(result.stdout, /plush-toy-erp-demo-v1/u);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online demo 使用精确 env、project 与双 compose 文件并读回容器身份", () => {
  const fixture = createFixture();
  try {
    configureCustomerTrialFixture(fixture);
    const result = runMigration(fixture, ["--status-only"], {
      APP_SERVER_CID: "app-test-cid",
    });

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const composePrefix = `compose --env-file ${fixture.composeEnvFile} -p plush-toy-erp-demo-v1 -f ${fixture.composeFile} -f ${fixture.composeOverrideFile}`;
    assert.deepEqual(readLines(fixture.composeLog), [
      `${composePrefix} ps -q app-server`,
      `${composePrefix} ps -q postgres`,
    ]);
    assert.deepEqual(atlasPhases(fixture.atlasLog), [
      "validate",
      "status",
      "schema-readback",
    ]);
    assert.deepEqual(readLines(fixture.psqlLog), [
      "host=127.0.0.1|port=55436|database=plush_erp_demo_v1|user=erp_migrator|password_present=1|sslmode=disable",
      "host=127.0.0.1|port=55436|database=plush_erp_demo_v1|user=erp_migrator|password_present=1|sslmode=disable",
    ]);
    assert.match(result.stdout, /compose project: plush-toy-erp-demo-v1/u);
    assert.doesNotMatch(result.stdout, /test-postgres-password/u);
    assert.doesNotMatch(result.stderr, /test-postgres-password/u);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online customer-test 使用独立 env、project、端口和数据库", () => {
  const fixture = createFixture();
  try {
    configureRegisteredCustomerTestFixture(fixture);
    const result = runMigration(fixture, ["--status-only"]);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const composePrefix = `compose --env-file ${fixture.composeEnvFile} -p plush-toy-erp-test-v1 -f ${fixture.composeFile} -f ${fixture.composeOverrideFile}`;
    assert.deepEqual(readLines(fixture.composeLog), [
      `${composePrefix} ps -q app-server`,
      `${composePrefix} ps -q postgres`,
    ]);
    assert.deepEqual(atlasPhases(fixture.atlasLog), [
      "validate",
      "status",
      "schema-readback",
    ]);
    assert.deepEqual(readLines(fixture.psqlLog), [
      "host=127.0.0.1|port=55437|database=plush_erp_customer_test_v1|user=erp_migrator|password_present=1|sslmode=disable",
      "host=127.0.0.1|port=55437|database=plush_erp_customer_test_v1|user=erp_migrator|password_present=1|sslmode=disable",
    ]);
    assert.match(result.stdout, /deployment target: customer-test-133/u);
    assert.match(result.stdout, /compose project: plush-toy-erp-test-v1/u);
    assert.doesNotMatch(result.stdout, /test-postgres-password/u);
    assert.doesNotMatch(result.stderr, /test-postgres-password/u);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online production 使用独立 env、project、端口和数据库", () => {
  const fixture = createFixture();
  try {
    configureRegisteredCustomerTestFixture(fixture, "production-133");
    const result = runMigration(fixture, ["--status-only"]);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const composePrefix = `compose --env-file ${fixture.composeEnvFile} -p plush-toy-erp-production -f ${fixture.composeFile} -f ${fixture.composeOverrideFile}`;
    assert.deepEqual(readLines(fixture.composeLog), [
      `${composePrefix} ps -q app-server`,
      `${composePrefix} ps -q postgres`,
    ]);
    assert.deepEqual(atlasPhases(fixture.atlasLog), [
      "validate",
      "status",
      "schema-readback",
    ]);
    assert.deepEqual(readLines(fixture.psqlLog), [
      "host=127.0.0.1|port=55438|database=plush_erp_production|user=erp_migrator|password_present=1|sslmode=disable",
      "host=127.0.0.1|port=55438|database=plush_erp_production|user=erp_migrator|password_present=1|sslmode=disable",
    ]);
    assert.match(result.stdout, /deployment target: production-133/u);
    assert.match(result.stdout, /compose project: plush-toy-erp-production/u);
    assert.doesNotMatch(result.stdout, /test-postgres-password/u);
    assert.doesNotMatch(result.stderr, /test-postgres-password/u);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 在任何 Compose、Atlas 或数据库动作前排除 admin 和未启用环境", async (t) => {
  for (const targetKey of ["admin", "admin-133", "erp", "test-133"]) {
    await t.test(targetKey, () => {
      const fixture = createFixture();
      try {
        const result = runMigration(fixture, ["--status-only"], {
          DEPLOYMENT_TARGET_KEY: targetKey,
        });

        assert.notEqual(result.status, 0);
        assert.match(
          result.stderr,
          /只允许 demo-133、customer-test-133 或 production-133；admin 不是部署环境/u,
        );
        assert.deepEqual(readLines(fixture.composeLog), []);
        assert.deepEqual(atlasPhases(fixture.atlasLog), []);
        assert.deepEqual(readLines(fixture.psqlLog), []);
      } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
      }
    });
  }
});

test("migrate_online 登记目标 override 合同对缺失、漂移和额外服务 fail closed", async (t) => {
  const cases = [
    {
      name: "override 缺失",
      mutate(fixture) {
        fs.rmSync(fixture.composeOverrideFile);
      },
      expected: /Compose override 不存在/u,
    },
    {
      name: "project name 漂移",
      mutate(fixture) {
        fs.writeFileSync(
          fixture.composeOverrideFile,
          "name: plush-toy-erp-prod\n",
          "utf8",
        );
      },
      expected: /Compose override 只能声明登记 project/u,
    },
    {
      name: "额外服务",
      mutate(fixture) {
        fs.writeFileSync(
          fixture.composeOverrideFile,
          "name: plush-toy-erp-demo-v1\nservices:\n  postgres: {}\n",
          "utf8",
        );
      },
      expected: /Compose override 只能声明登记 project/u,
    },
    {
      name: "override 不在 base 同目录",
      mutate(fixture) {
        const otherDir = path.join(fixture.root, "other");
        fs.mkdirSync(otherDir);
        const otherOverride = path.join(
          otherDir,
          "compose.demo-133.yml",
        );
        fs.renameSync(fixture.composeOverrideFile, otherOverride);
        fixture.env.COMPOSE_OVERRIDE_FILE = otherOverride;
      },
      expected: /override 必须与 base Compose 同目录/u,
    },
  ];

  for (const item of cases) {
    await t.test(item.name, () => {
      const fixture = createFixture();
      try {
        configureCustomerTrialFixture(fixture);
        item.mutate(fixture);
        const result = runMigration(fixture, ["--status-only"]);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, item.expected);
        assert.deepEqual(atlasPhases(fixture.atlasLog), []);
        assert.deepEqual(readLines(fixture.composeLog), []);
      } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
      }
    });
  }
});

test("migrate_online 登记目标拒绝 override 或 env 符号链接", async (t) => {
  for (const kind of ["override", "env"]) {
    await t.test(kind, () => {
      const fixture = createFixture();
      try {
        configureCustomerTrialFixture(fixture);
        const linkedPath =
          kind === "override"
            ? fixture.composeOverrideFile
            : fixture.composeEnvFile;
        const realPath = `${linkedPath}.real`;
        fs.renameSync(linkedPath, realPath);
        fs.symlinkSync(realPath, linkedPath);

        const result = runMigration(fixture, ["--status-only"]);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /符号链接/u);
        assert.deepEqual(atlasPhases(fixture.atlasLog), []);
      } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
      }
    });
  }
});

test("migrate_online 登记目标强制精确 runtime env 文件与端口合同", async (t) => {
  await t.test("env 文件缺失", () => {
    const fixture = createFixture();
    try {
      configureCustomerTrialFixture(fixture);
      fixture.env.COMPOSE_ENV_FILE = "";
      const result = runMigration(fixture, ["--status-only"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /必须显式设置 COMPOSE_ENV_FILE/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  await t.test("env 文件名漂移", () => {
    const fixture = createFixture();
    try {
      configureCustomerTrialFixture(fixture);
      const wrongEnvFile = path.join(fixture.root, ".env.customer-trial-copy");
      fs.renameSync(fixture.composeEnvFile, wrongEnvFile);
      fixture.env.COMPOSE_ENV_FILE = wrongEnvFile;
      const result = runMigration(fixture, ["--status-only"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /只能使用登记的运行 env/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  await t.test("env 文件权限过宽", () => {
    const fixture = createFixture();
    try {
      configureCustomerTrialFixture(fixture);
      fs.chmodSync(fixture.composeEnvFile, 0o644);
      const result = runMigration(fixture, ["--status-only"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /权限必须为 0600/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
      assert.deepEqual(readLines(fixture.composeLog), []);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  await t.test("demo 端口漂移", () => {
    const fixture = createFixture();
    try {
      configureCustomerTrialFixture(fixture, { JAEGER_UI_PORT: "26687" });
      const result = runMigration(fixture, ["--status-only"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /JAEGER_UI_PORT=61005/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  await t.test("demo 前端宿主绑定漂移", () => {
    const fixture = createFixture();
    try {
      configureCustomerTrialFixture(fixture, {
        WEB_DESKTOP_BIND_ADDR: "0.0.0.0",
      });
      const result = runMigration(fixture, ["--status-only"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /WEB_DESKTOP_BIND_ADDR=127\.0\.0\.1/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  await t.test("Postgres 数据目录漂移", () => {
    const fixture = createFixture();
    try {
      configureCustomerTrialFixture(fixture, {
        POSTGRES_DATA_DIR: path.join(
          fixture.root,
          "other/plush-toy-erp-demo-v1/data/postgres",
        ),
      });
      const result = runMigration(fixture, ["--status-only"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /POSTGRES_DATA_DIR=/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  await t.test("migration 锁路径漂移", () => {
    const fixture = createFixture();
    try {
      configureCustomerTrialFixture(fixture, {
        MIGRATION_LOCK_FILE: path.join(
          fixture.root,
          "other/plush-toy-erp-demo-v1/run/atlas-migrate.lock",
        ),
      });
      const result = runMigration(fixture, ["--status-only"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /MIGRATION_LOCK_FILE=/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});

test("migrate_online 登记目标拒绝 ambient Compose、Docker 与 env-file 同名覆盖", async (t) => {
  const cases = [
    ["COMPOSE_FILE", null, /覆盖 COMPOSE_FILE/u],
    ["COMPOSE_PROJECT_NAME", "plush-toy-erp-prod", /COMPOSE_PROJECT_NAME/u],
    ["DOCKER_CONTEXT", "wrong-context", /DOCKER_CONTEXT/u],
    ["DB_URL", "postgres://wrong", /DB_URL/u],
    ["MIG_DIR", "/tmp/wrong-migrations", /MIG_DIR/u],
    ["ATLAS_BIN", "/tmp/wrong-atlas", /ATLAS_BIN/u],
    ["PSQL_BIN", "/tmp/wrong-psql", /PSQL_BIN/u],
    [
      "POPULATED_UPGRADE_PREFLIGHT",
      "/tmp/wrong-preflight.sh",
      /POPULATED_UPGRADE_PREFLIGHT/u,
    ],
    ["PROJECT_SLUG", "plush-toy-erp-prod", /宿主环境不得覆盖/u],
  ];

  for (const [key, value, expected] of cases) {
    await t.test(key, () => {
      const fixture = createFixture();
      try {
        configureCustomerTrialFixture(fixture);
        const result = runMigration(fixture, ["--status-only"], {
          [key]: value ?? fixture.composeFile,
        });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, expected);
        assert.deepEqual(atlasPhases(fixture.atlasLog), []);
        assert.deepEqual(readLines(fixture.composeLog), []);
      } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
      }
    });
  }
});

test("migrate_online 登记目标拒绝 env 文件覆盖受信任迁移工具链", async (t) => {
  for (const key of [
    "MIG_DIR",
    "ATLAS_BIN",
    "PSQL_BIN",
    "POPULATED_UPGRADE_PREFLIGHT",
  ]) {
    await t.test(key, () => {
      const fixture = createFixture();
      try {
        configureCustomerTrialFixture(fixture);
        fs.appendFileSync(fixture.composeEnvFile, `${key}=/tmp/untrusted\n`);
        const result = runMigration(fixture, ["--status-only"]);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /env 不得声明目标覆盖变量/u);
        assert.match(result.stderr, new RegExp(key, "u"));
        assert.deepEqual(atlasPhases(fixture.atlasLog), []);
        assert.deepEqual(readLines(fixture.composeLog), []);
      } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
      }
    });
  }
});

test("migrate_online 登记目标对错误 CID、project、name、port、mount 与 DB fail closed", async (t) => {
  const cases = [
    {
      name: "Postgres CID 缺失",
      env: { POSTGRES_CID_OUTPUT: "" },
      expected: /必须精确存在一个容器/u,
    },
    {
      name: "Postgres CID 不唯一",
      env: { POSTGRES_CID_OUTPUT: "postgres-a\npostgres-b" },
      expected: /必须精确存在一个容器/u,
    },
    {
      name: "Postgres project 错误",
      env: { FAKE_POSTGRES_PROJECT: "plush-toy-erp-prod" },
      expected: /不属于 Compose project plush-toy-erp-demo-v1/u,
    },
    {
      name: "Postgres container name 错误",
      env: { FAKE_POSTGRES_NAME: "plush-toy-erp-postgres" },
      expected: /容器名必须是 plush-toy-erp-demo-v1-postgres/u,
    },
    {
      name: "Postgres host port 错误",
      env: { FAKE_POSTGRES_BINDING: "127.0.0.1|5435" },
      expected: /必须唯一绑定登记的 loopback 端口/u,
    },
    {
      name: "Postgres mount 错误",
      env: { FAKE_POSTGRES_DATA_DIR: "/data/plush-toy-erp/postgres" },
      expected: /数据挂载与受控 env 不一致/u,
    },
    {
      name: "Postgres DB 错误",
      env: { FAKE_POSTGRES_DB: "plush_erp" },
      expected: /POSTGRES_DB 不符合登记合同/u,
    },
    {
      name: "app-server project 错误",
      env: {
        APP_SERVER_CID: "app-test-cid",
        FAKE_APP_PROJECT: "plush-toy-erp-prod",
      },
      expected: /app-server 容器不属于 Compose project plush-toy-erp-demo-v1/u,
    },
  ];

  for (const item of cases) {
    await t.test(item.name, () => {
      const fixture = createFixture();
      try {
        configureCustomerTrialFixture(fixture);
        const result = runMigration(fixture, ["--status-only"], item.env);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, item.expected);
        assert.deepEqual(atlasPhases(fixture.atlasLog), []);
      } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
      }
    });
  }
});

test("migrate_online 在一次锁内按 status、三项只读审计、dry-run、apply 顺序执行", async (t) => {
  const cases = [
    {
      name: "status-only 不运行审计",
      args: ["--status-only"],
      atlas: ["validate", "status", "schema-readback"],
      sequence: ["validate", "status", "schema-readback"],
      psqlRuns: 2,
    },
    {
      name: "dry-run",
      args: [],
      atlas: ["validate", "status", "dry-run", "schema-readback"],
      sequence: [
        "validate",
        "status",
        "populated-upgrade",
        "customer-config-cutover",
        "database-constraints",
        "dry-run",
        "rollback-rehearsal",
        "schema-readback",
      ],
      psqlRuns: 6,
    },
    {
      name: "apply",
      args: ["--apply"],
      atlas: [
        "validate",
        "status",
        "dry-run",
        "apply",
        "status",
        "schema-readback",
      ],
      sequence: [
        "validate",
        "status",
        "populated-upgrade",
        "customer-config-cutover",
        "database-constraints",
        "dry-run",
        "rollback-rehearsal",
        "apply",
        "status",
        "schema-readback",
      ],
      psqlRuns: 6,
    },
  ];

  for (const item of cases) {
    await t.test(item.name, () => {
      const fixture = createFixture();
      try {
        const result = runMigration(fixture, item.args);
        assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
        assert.deepEqual(atlasPhases(fixture.atlasLog), item.atlas);
        assert.deepEqual(
          readLines(fixture.eventLog),
          expectedEvents(item.sequence),
        );
        assert.equal(readLines(fixture.psqlLog).length, item.psqlRuns);
        assert.deepEqual(readLines(fixture.flockLog), ["9"]);
      } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
      }
    });
  }
});

test("migrate_online 在任何外部动作前拒绝同时使用 apply 与 status-only", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--apply", "--status-only"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--apply 与 --status-only 不能同时使用/u);
    for (const logPath of [
      fixture.atlasLog,
      fixture.composeLog,
      fixture.psqlLog,
      fixture.flockLog,
      fixture.eventLog,
    ]) {
      assert.deepEqual(readLines(logPath), []);
    }
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("promotion emits a decision after preflight and rejects stale status readback", (t) => {
  const fixture = createFixture();
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }));
  const env = { PROMOTION_MIGRATION_REQUIRED: "20260102000000", MIGRATION_MAINTENANCE_CONFIRMED: "1" };
  const plan = () => runMigration(fixture, ["--reconcile-permissions"], env);
  const pending = plan();
  assert.equal(pending.status, 0, pending.stderr);
  assert.equal(pending.output[3], "pending\n");
  assert.notEqual(runMigration(fixture, ["--status-only"], env).status, 0);
  fs.writeFileSync(path.join(fixture.root, "atlas.state"), "");
  const current = plan();
  assert.equal(current.status, 0, current.stderr);
  assert.equal(current.output[3], "current:20260102000000\n");
  assert.equal(runMigration(fixture, ["--status-only"], env).status, 0);
  env.PROMOTION_MIGRATION_REQUIRED = "20260103000000";
  assert.notEqual(plan().status, 0);
  assert.notEqual(runMigration(fixture, ["--status-only"], env).status, 0);
  assert(!atlasPhases(fixture.atlasLog).includes("apply"));
});

test("migrate_online apply 在无待执行迁移时报告 not_applied", () => {
  const fixture = createFixture();
  try {
    fs.writeFileSync(path.join(fixture.root, "atlas.state"), "", "utf8");
    const result = runMigration(fixture, ["--apply"]);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /migration not_applied current=.* pending=0/u);
    assert.doesNotMatch(result.stdout, /migration committed_verified/u);
    assert.deepEqual(atlasPhases(fixture.atlasLog), [
      "validate",
      "status",
      "dry-run",
      "status",
      "schema-readback",
    ]);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online populated upgrade 审计失败时不执行后续审计、dry-run 或 apply", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--apply"], {
      PREFLIGHT_FAIL_CODE: "43",
      PREFLIGHT_FAIL_AUDIT: "populated-upgrade",
    });
    assert.equal(result.status, 43, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(atlasPhases(fixture.atlasLog), ["validate", "status"]);
    assert.equal(readLines(fixture.psqlLog).length, 2);
    assert.deepEqual(readLines(fixture.eventLog), [
      ...expectedEvents(["validate", "status"]),
      "run start populated-upgrade",
      "run fail populated-upgrade",
    ]);
    assert.doesNotMatch(
      result.stdout,
      /\[4\/8\]|\[5\/8\]|\[6\/8\]|\[7\/8\]|\[8\/8\]/u,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online customer config cutover 审计失败时不执行 dry-run 或 apply", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--apply"], {
      PREFLIGHT_FAIL_CODE: "44",
      PREFLIGHT_FAIL_AUDIT: "customer-config-cutover",
    });
    assert.equal(result.status, 44, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(atlasPhases(fixture.atlasLog), ["validate", "status"]);
    assert.equal(readLines(fixture.psqlLog).length, 3);
    assert.deepEqual(readLines(fixture.eventLog), [
      ...expectedEvents(["validate", "status", "populated-upgrade"]),
      "run start customer-config-cutover",
      "run fail customer-config-cutover",
    ]);
    assert.doesNotMatch(
      result.stdout,
      /\[5\/8\]|\[6\/8\]|\[7\/8\]|\[8\/8\]/u,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online database constraints 审计失败时不执行 dry-run 或 apply", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--apply"], {
      PREFLIGHT_FAIL_CODE: "45",
      PREFLIGHT_FAIL_AUDIT: "database-constraints",
    });
    assert.equal(result.status, 45, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(atlasPhases(fixture.atlasLog), ["validate", "status"]);
    assert.equal(readLines(fixture.psqlLog).length, 4);
    assert.deepEqual(readLines(fixture.eventLog), [
      ...expectedEvents([
        "validate",
        "status",
        "populated-upgrade",
        "customer-config-cutover",
      ]),
      "run start database-constraints",
      "run fail database-constraints",
    ]);
    assert.doesNotMatch(
      result.stdout,
      /\[6\/8\]|\[7\/8\]|\[8\/8\]/u,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online dry-run 失败时不执行 apply", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--apply"], {
      ATLAS_FAIL_PHASE: "dry-run",
      ATLAS_FAIL_CODE: "42",
    });
    assert.equal(result.status, 42, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(atlasPhases(fixture.atlasLog), [
      "validate",
      "status",
      "dry-run",
    ]);
    assert.deepEqual(readLines(fixture.flockLog), ["9"]);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 正式 apply 必须显式确认停写维护窗口", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--apply"], {
      MIGRATION_MAINTENANCE_CONFIRMED: "",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /MIGRATION_MAINTENANCE_CONFIRMED=1/);
    assert.deepEqual(atlasPhases(fixture.atlasLog), []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 正式 apply 在 app-server 运行时 fail closed", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--apply"], {
      APP_SERVER_CID: "running-app-server",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /后端服务仍在运行/);
    assert.deepEqual(atlasPhases(fixture.atlasLog), []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 不截断已有锁文件并收紧文件权限", () => {
  const fixture = createFixture();
  try {
    fs.mkdirSync(fixture.lockDir, { mode: 0o700 });
    fs.writeFileSync(fixture.lockFile, "lock-evidence\n", { mode: 0o644 });

    const result = runMigration(fixture, ["--status-only"]);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(fs.readFileSync(fixture.lockFile, "utf8"), "lock-evidence\n");
    assert.equal(fs.statSync(fixture.lockDir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(fixture.lockFile).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 创建 0700 私有锁目录和 0600 锁文件", () => {
  const fixture = createFixture();
  try {
    assert.equal(fs.existsSync(fixture.lockDir), false);

    const result = runMigration(fixture, ["--status-only"]);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(fs.statSync(fixture.lockDir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(fixture.lockFile).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 拒绝使用非私有的已有锁目录", () => {
  const fixture = createFixture();
  try {
    fs.mkdirSync(fixture.lockDir, { mode: 0o755 });
    fs.chmodSync(fixture.lockDir, 0o755);

    const result = runMigration(fixture, ["--status-only"]);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /migration lock 目录权限必须是 0700/);
    assert.equal(fs.statSync(fixture.lockDir).mode & 0o777, 0o755);
    assert.deepEqual(atlasPhases(fixture.atlasLog), []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 拒绝相对锁路径", () => {
  const fixture = createFixture();
  try {
    const result = runMigration(fixture, ["--status-only"], {
      MIGRATION_LOCK_FILE: "relative/migration.lock",
    });

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /MIGRATION_LOCK_FILE 必须是绝对路径/);
    assert.deepEqual(atlasPhases(fixture.atlasLog), []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 拒绝共享临时目录锁", () => {
  const fixture = createFixture();
  try {
    for (const migrationLockFile of [
      "/tmp/plush-migrate/atlas-migrate.lock",
      "/var/tmp/plush-migrate/atlas-migrate.lock",
      "/dev/shm/plush-migrate/atlas-migrate.lock",
    ]) {
      const result = runMigration(fixture, ["--status-only"], {
        MIGRATION_LOCK_FILE: migrationLockFile,
      });

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /MIGRATION_LOCK_FILE 不得位于共享临时目录/u);
      assert.deepEqual(atlasPhases(fixture.atlasLog), []);
    }
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 拒绝符号链接锁文件", () => {
  const fixture = createFixture();
  try {
    fs.mkdirSync(fixture.lockDir, { mode: 0o700 });
    const symlinkTarget = path.join(fixture.root, "outside.lock");
    fs.writeFileSync(symlinkTarget, "outside\n", "utf8");
    fs.symlinkSync(symlinkTarget, fixture.lockFile);

    const result = runMigration(fixture, ["--status-only"]);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /MIGRATION_LOCK_FILE 不得是符号链接/);
    assert.equal(fs.readFileSync(symlinkTarget, "utf8"), "outside\n");
    assert.deepEqual(atlasPhases(fixture.atlasLog), []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 拒绝符号链接锁目录", () => {
  const fixture = createFixture();
  try {
    const outsideDir = path.join(fixture.root, "outside-lock-dir");
    const symlinkDir = path.join(fixture.root, "linked-lock-dir");
    fs.mkdirSync(outsideDir, { mode: 0o700 });
    fs.symlinkSync(outsideDir, symlinkDir);

    const result = runMigration(fixture, ["--status-only"], {
      MIGRATION_LOCK_FILE: path.join(symlinkDir, "migration.lock"),
    });

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /migration lock 路径不得包含符号链接/);
    assert.equal(fs.existsSync(path.join(outsideDir, "migration.lock")), false);
    assert.deepEqual(atlasPhases(fixture.atlasLog), []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("migrate_online 并发运行时串行化整段 migration", async () => {
  const fixture = createFixture({ useSystemFlock: true });
  try {
    const first = spawnMigration(fixture, ["--apply"], {
      RUN_LABEL: "first",
      ATLAS_SLEEP_PHASE: "status",
      ATLAS_SLEEP_SECONDS: "1",
    });
    await waitForLine(fixture.eventLog, "first start status");
    const second = spawnMigration(fixture, ["--status-only"], {
      RUN_LABEL: "second",
    });
    const [firstResult, secondResult] = await Promise.all([first, second]);
    assert.equal(
      firstResult.status,
      0,
      `${firstResult.stdout}\n${firstResult.stderr}`,
    );
    assert.equal(
      secondResult.status,
      0,
      `${secondResult.stdout}\n${secondResult.stderr}`,
    );

    const events = readLines(fixture.eventLog);
    const firstApplyEnd = events.indexOf("first end apply");
    const secondStatusStart = events.indexOf("second start status");
    assert.notEqual(firstApplyEnd, -1, events.join("\n"));
    assert.notEqual(secondStatusStart, -1, events.join("\n"));
    assert.ok(
      secondStatusStart > firstApplyEnd,
      `second run entered Atlas before first sequence completed:\n${events.join("\n")}`,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});
