import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

function read(relativePath) {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function invokeTargetHelper(args) {
  const publicArgs = [...args];
  const [input] = publicArgs.splice(args[0] === "base" ? 2 : 1, 1);
  return spawnSync(process.execPath, [path.join(repoRoot, "scripts/qa/postgres-target-contract.mjs"), ...publicArgs], {
    input,
    encoding: "utf8",
  });
}

test("quality and deployment tools keep Python scoped to Git closeout, native guards and local Codex policy", () => {
  const nativeGuardTools = new Set([
    "scripts/qa/native/install-node-test-guard.py",
    "scripts/qa/native/install-node-tool-guard.py",
    "scripts/qa/native/verify_installed_guard.py",
    "scripts/qa/native/verify_node_tool_guard.py",
    "scripts/qa/native/test_node_test_guard.py",
    "scripts/qa/native/test_node_tool_guard.py",
  ]);
  const nativeStandardLibrary = new Set([
    "argparse", "contextlib", "copy", "fcntl", "hashlib", "importlib", "json",
    "os", "pathlib", "platform", "re", "selectors", "shutil", "signal",
    "subprocess", "sys", "tempfile", "time", "tomllib", "unittest", "uuid",
  ]);
  const sources = ["server/Makefile"];
  for (const directory of [
    "scripts",
    "deployments/yoyoosun/scripts",
    "web/dev-server",
  ]) {
    sources.push(
      ...readdirSync(path.join(repoRoot, directory), { recursive: true })
        .filter(
          (file) => /\.(?:mjs|sh|py)$/u.test(file) && !file.includes(".test"),
        )
        .map((file) => path.join(directory, file)),
    );
  }
  for (const file of sources) {
    if (file === "web/dev-server/gemini-delegation.py") {
      const imports = [...read(file).matchAll(/^\s*(?:from|import) ([a-z_]+)/gmu)];
      assert.deepEqual(imports.map((match) => match[1]).sort(), [
        "datetime", "fcntl", "json", "os", "pathlib", "re", "stat", "sys", "uuid",
      ]);
      continue;
    }
    if (file === "web/dev-server/codex-subagents.py") {
      const imports = [...read(file).matchAll(/^\s*(?:from|import) ([a-z_]+)/gmu)];
      assert.deepEqual(imports.map((match) => match[1]).sort(), [
        "contextlib", "datetime", "fcntl", "hashlib", "json", "os",
        "pathlib", "re", "stat", "subprocess", "sys", "uuid",
      ]);
      continue;
    }
    if (file === "web/dev-server/devSubagentPolicyPlugin.mjs") {
      const source = read(file);
      const invocation = "execFile('python3', ['-I', script, intent ? 'apply' : 'status'],";
      assert(source.includes("runInstalledPolicy(join(home, '.codex', 'subagents.py'), './codex-subagents.py', intent)"));
      assert(source.includes("runInstalledPolicy(join(home, '.codex', 'gemini-delegation.py'), './gemini-delegation.py', intent)"));
      const versionCheck = source.indexOf("if (!installed.equals(source)) throw");
      assert(versionCheck >= 0 && source.indexOf(invocation) > versionCheck);
      assert.doesNotMatch(source.replace(invocation, ""), /\bpython(?:[23](?:\.\d+)*)?\b/iu);
      continue;
    }
    if (nativeGuardTools.has(file)) {
      assert.match(read(file), /^#!\/usr\/bin\/env python3\n/u);
      const imports = [...read(file).matchAll(/^(?:from ([a-z_]+)(?:\.[\w.]+)? import [\w ,*]+|import ([a-z_]+)(?:\.[\w.]+)?(?: as \w+)?)$/gmu)];
      assert(imports.length > 0, `${file} must retain its reviewed imports`);
      for (const match of imports) {
        const name = match[1] || match[2];
        assert(nativeStandardLibrary.has(name), `Native guard tooling must use only its reviewed standard-library dependencies: ${name}`);
      }
      continue;
    }
    if (file === "scripts/git-hooks/commit-scope.py") {
      assert.match(read(file), /^#!\/usr\/bin\/env python3\n/u);
      const standardLibrary = new Set([
        "argparse", "fcntl", "hashlib", "json", "os", "pathlib", "re",
        "signal", "stat", "subprocess", "sys", "tempfile", "time",
      ]);
      const source = read(file);
      // 提交耗时只读单调时钟，不能用休眠改变锁等待或重试行为。
      assert.match(source, /^import time$/mu);
      assert.match(source, /\btime\.monotonic\(\)/u);
      assert.doesNotMatch(source, /\bfrom time import|\bimport time as|\btime\.(?!monotonic\(\))/u);
      for (const match of source.matchAll(/^(?:from|import) ([a-z_]+)/gmu)) {
        assert(standardLibrary.has(match[1]), `Git closeout must use only its reviewed standard-library dependencies: ${match[1]}`);
      }
      continue;
    }
    assert.ok(!file.endsWith(".py"), `${file} requires an extra interpreter`);
    assert.doesNotMatch(
      read(file),
      /\bpython(?:[23](?:\.\d+)*)?\b/iu,
      `${file} must use the existing toolchain`,
    );
  }
});

test("PostgreSQL target helper rejects connection overrides before any command", () => {
  const url = "postgres://postgres:unused@127.0.0.1/plush_erp_ci_target";
  const invoke = invokeTargetHelper;
  for (const profile of [
    "inventory",
    "bom-lot",
    "purchase-return",
    "purchase-receipt",
  ]) {
    assert.equal(
      invoke([
        "base",
        profile,
        `${url}?sslmode=disable&connect_timeout=5`,
        "apply",
      ]).status,
      0,
    );
    for (const query of [
      "hostaddr=192.0.2.10",
      "host=remote",
      "dbname=production",
      "service=production",
      "options=-c+search_path=other",
      "password=secret",
      "sslmode=disable&sslmode=require",
      "%68ost=remote",
    ]) {
      const result = invoke(["base", profile, `${url}?${query}`, "apply"]);
      assert.notEqual(result.status, 0, `${profile}: ${query}`);
      assert.equal(result.stdout, "");
    }
  }
  for (const args of [
    ["critical", `${url}?dbname=production`, "123"],
    [
      "populated",
      `${url}?hostaddr=192.0.2.10`,
      "plush_erp_ci_target",
      "123",
      "456",
    ],
  ]) {
    assert.notEqual(invoke(args).status, 0);
  }
});

test("PostgreSQL target helper preserves safe targets, credentials and disposable ownership", () => {
  const invoke = (...args) => invokeTargetHelper(args);
  const fields = (result) => {
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.endsWith("\0"));
    return result.stdout.slice(0, -1).split("\0");
  };
  for (const host of ["127.0.0.1", "[::1]", "inventory-postgres"]) {
    const source = `postgresql://fixture:encoded%40secret@${host}:55432/plush_erp_ci_fixture?sslmode=require`;
    const [actualHost, database, safeURL, adminURL, ok] = fields(
      invoke("base", "inventory", source, "apply"),
    );
    assert.equal(actualHost, host.replace(/^\[|\]$/gu, ""));
    assert.equal(database, "plush_erp_ci_fixture");
    assert.equal(ok, "ok");
    assert.equal(new URL(safeURL).password, "");
    assert.doesNotMatch(safeURL, /secret/u);
    assert.equal(new URL(adminURL).password, "encoded%40secret");
    assert.equal(new URL(adminURL).pathname, "/postgres");
    assert.equal(new URL(adminURL).host, new URL(source).host);
  }
  const base =
    "postgres://fixture:private-password@127.0.0.1/plush_erp_ci_fixture";
  for (const source of [
    base.replace("127.0.0.1", "192.0.2.1"),
    base.replace("plush_erp_ci_fixture", "plush_erp"),
    `${base}#private-fragment`,
    `${base}?connect_timeout=0`,
    `${base}?application_name=invalid%0Avalue`,
    base.replace("plush_erp_ci_fixture", "production/../plush_erp_ci_fixture"),
    base.replace(
      "plush_erp_ci_fixture",
      "production/%2e%2e/plush_erp_ci_fixture",
    ),
    ` ${base.replace("plush_erp_ci_fixture", "production/../plush_erp_ci_fixture")}`,
    `${base} `,
  ]) {
    const result = invoke("base", "inventory", source, "apply");
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.stderr, /private-password|private-fragment/u);
  }
  const admin = base.replace("plush_erp_ci_fixture", "postgres");
  assert.notEqual(invoke("base", "inventory", admin, "apply").status, 0);
  fields(invoke("base", "purchase-receipt", admin, "test-critical-disposable"));
  const longBase = base.replace(
    "plush_erp_ci_fixture",
    `plush_erp_ci_${"a".repeat(50)}`,
  );
  const first = fields(invoke("critical", longBase, "123"));
  const second = fields(invoke("critical", longBase, "123"));
  assert.notEqual(first[0], second[0]);
  assert.equal(first[0].length, 63);
  assert.match(first[0], /^plush_erp_ci_.*_critical_123_[a-f0-9]{8}$/u);
  assert.equal(new URL(first[1]).pathname, `/${first[0]}`);
  assert.equal(new URL(first[1]).password, "private-password");
  const populated = fields(
    invoke("populated", admin, "postgres", "123", "456"),
  );
  assert.equal(populated[0], "plush_erp_ci_populated_123_456");
  assert.equal(populated[2], "ok");
});

test("PostgreSQL script callers pass helper connection input through stdin", () => {
  const root = mkdtempSync(path.join(tmpdir(), "plush-target-input-"));
  const bin = path.join(root, "bin");
  const log = path.join(root, "helper-arguments.log");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "node"), '#!/bin/sh\nprintf "%s\\n" "$@" >"$TARGET_ARGUMENT_LOG"\nexec "$REAL_TEST_NODE" "$@"\n', { mode: 0o755 });
  writeFileSync(path.join(bin, "atlas"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(path.join(bin, "psql"), "#!/bin/sh\nexit 98\n", { mode: 0o755 });
  const source = "postgres://fixture:private-password@127.0.0.1/plush_erp_ci_transport";
  try {
    for (const [profile, variable] of [
      ["inventory", "INVENTORY_PG_DB_URL"],
      ["bom-lot", "BOM_LOT_PG_DB_URL"],
      ["purchase-return", "PURCHASE_RETURN_PG_DB_URL"],
      ["purchase-receipt", "PURCHASE_RECEIPT_PG_DB_URL"],
    ]) {
      writeFileSync(log, "");
      const result = spawnSync("bash", [path.join(repoRoot, `scripts/${profile}-pg.sh`), "status"], {
        cwd: path.join(repoRoot, "server"),
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH || ""}`,
          REAL_TEST_NODE: process.execPath,
          TARGET_ARGUMENT_LOG: log,
          GIT_OPTIONAL_LOCKS: "0",
          [variable]: source,
        },
      });
      assert.equal(result.status, 0, `${profile}: ${result.stderr}`);
      const argumentsSeen = readFileSync(log, "utf8");
      assert.match(argumentsSeen, /postgres-target-contract\.mjs/u);
      assert(argumentsSeen.split("\n").includes(profile));
      assert.doesNotMatch(argumentsSeen, /private-password|postgres(?:ql)?:/u);
      assert.doesNotMatch(result.stdout + result.stderr, /private-password/u);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("backup source parser uses private environment input and rejects unsafe connection values", () => {
  const helper = path.join(repoRoot, "scripts/lib/postgres-url.mjs");
  const invoke = (source) =>
    spawnSync(process.execPath, [helper, "backup-source"], {
      encoding: "utf8",
      env: { ...process.env, BACKUP_SOURCE_POSTGRES_DSN: source },
    });
  const source =
    "postgresql://backup%2Duser:private%40secret%3A%2F%25@[::1]:55432/fixture%2Ddb?sslmode=verify-full";
  const result = invoke(source);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.split("\0"), [
    "::1",
    "55432",
    "fixture-db",
    "backup-user",
    "private@secret:/%",
    "verify-full",
    "",
  ]);
  for (const invalid of [
    source.replace("verify-full", "unexpected"),
    `${source}&sslmode=disable`,
    `${source}&host=production`,
    `${source}#fragment`,
    source.replace("private%40secret%3A%2F%25", "private%00secret"),
    source.replace("private%40secret%3A%2F%25", "private%GGsecret"),
    source.replace("55432", "65536"),
    source.replace("private%40secret%3A%2F%25", ""),
    source.replace("fixture%2Ddb", "production/../fixture-db"),
  ]) {
    const rejected = invoke(invalid);
    assert.notEqual(rejected.status, 0);
    assert.equal(rejected.stdout, "");
    assert.doesNotMatch(rejected.stderr, /private|postgresql:\/\//u);
  }
  const missing = invoke("");
  assert.notEqual(missing.status, 0);
  assert.equal(missing.stdout, "");
});

test("database creation parser preserves the administrator target and rejects unsafe names", () => {
  const helper = path.join(repoRoot, "scripts/lib/postgres-url.mjs");
  const invoke = (source) =>
    spawnSync(process.execPath, [helper, "create"], {
      encoding: "utf8",
      env: { ...process.env, DB_URL: source },
    });
  const source =
    "postgres://fixture:private%40secret@[::1]:55432/plush_erp_ci_fixture?sslmode=require";
  const result = invoke(source);
  assert.equal(result.status, 0, result.stderr);
  const [database, adminURL] = result.stdout.trim().split("\n");
  assert.equal(database, "plush_erp_ci_fixture");
  assert.equal(new URL(adminURL).pathname, "/postgres");
  assert.equal(new URL(adminURL).password, "private%40secret");
  assert.equal(new URL(adminURL).host, "[::1]:55432");
  for (const invalid of [
    source.replace("plush_erp_ci_fixture", "invalid%27name"),
    `${source}&dbname=production`,
  ]) {
    const rejected = invoke(invalid);
    assert.notEqual(rejected.status, 0);
    assert.equal(rejected.stdout, "");
    assert.doesNotMatch(rejected.stderr, /private/u);
  }
});

test("database creation stops before psql when its URL parser fails", () => {
  const root = mkdtempSync(path.join(tmpdir(), "plush-db-create-parser-"));
  const bin = path.join(root, "bin");
  const log = path.join(root, "psql.log");
  mkdirSync(bin);
  writeFileSync(
    path.join(bin, "psql"),
    '#!/bin/sh\nprintf "called\\n" >>"$FAKE_CREATE_LOG"\n',
    { mode: 0o755 },
  );
  try {
    const source =
      "postgres://fixture:private-secret@127.0.0.1/plush_erp_ci_create";
    for (const [url, valid] of [
      [source, true],
      [`${source}?dbname=production`, false],
      [` ${source.replace("plush_erp_ci_create", "production/../plush_erp_ci_create")}`, false],
      [source.replace("plush_erp_ci_create", "bad%27name"), false],
    ]) {
      writeFileSync(log, "");
      const result = spawnSync("make", ["--no-print-directory", "db_create"], {
        cwd: path.join(repoRoot, "server"),
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: "0",
          DB_URL: url,
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          FAKE_CREATE_LOG: log,
        },
      });
      assert.equal(result.status === 0, valid, result.stderr);
      assert.equal(readFileSync(log, "utf8").includes("called"), valid);
      assert.doesNotMatch(
        `${result.stdout}\n${result.stderr}`,
        /private-secret/u,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function helperBackedPostgresTests() {
  const dataDirectory = path.join(repoRoot, "server/internal/data");
  return readdirSync(dataDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith("_test.go"))
    .flatMap((entry) => {
      const source = readFileSync(path.join(dataDirectory, entry.name), "utf8");
      const functions = [...source.matchAll(/^func (?:\([^\n]+\) )?\w+\(/gmu)];
      return functions.flatMap((match, index) => {
        const testName = match[0].match(/^func (Test\w+)\(/u)?.[1];
        if (!testName) return [];
        const end = functions[index + 1]?.index ?? source.length;
        const body = source.slice(match.index, end);
        return /open(?:PurchaseReceipt|PurchaseReturn|Inventory|BOMLot)PostgresTestData\(t\)/u.test(
          body,
        )
          ? [testName]
          : [];
      });
    })
    .sort();
}

test("critical PostgreSQL registry covers every database helper-backed test", () => {
  const criticalTestConfig = read("scripts/qa/critical-postgres-tests.sh");
  const patternSource = criticalTestConfig.match(
    /CRITICAL_POSTGRES_TEST_PATTERN='([^']+)'/u,
  )?.[1];
  assert.ok(
    patternSource,
    "critical PostgreSQL shared pattern must be declared",
  );
  const criticalPattern = new RegExp(patternSource, "u");
  const requiredPrefixSource = criticalTestConfig.match(
    /CRITICAL_POSTGRES_REQUIRED_PREFIXES=\(([\s\S]*?)\)/u,
  )?.[1];
  assert.ok(
    requiredPrefixSource,
    "critical PostgreSQL required result families must be declared",
  );
  const requiredPrefixes = requiredPrefixSource.trim().split(/\s+/u);
  assert.equal(new Set(requiredPrefixes).size, requiredPrefixes.length);
  const helperBackedTests = helperBackedPostgresTests();
  const newlyCoveredTests = [
    "TestFinanceMonthReviewConcurrentPostgres",
    "TestBusinessDocumentSearchPostgres",
    "TestDatabaseGovernancePostgresInventoryConstraints",
    "TestDatabaseGovernancePostgresPurchaseStatusConstraints",
    "TestDatabaseGovernancePostgresQualityAndAttachmentConstraints",
    "TestDatabaseGovernanceWorkflowTaskEventHookRejectsMutation",
    "TestInventoryLotStatusPostgresQualityDecisionWritesNamedEvidence",
    "TestOutsourcingNormalClosePostgresCountsOnlyReturnReceipts",
    "TestSourceOrderLifecyclePostgresCancellationResolvesActiveProcessAndKeepsLineEvidence",
    "TestSourceOrderLifecyclePostgresNormalAndShortCloseContracts",
  ];

  for (const testName of newlyCoveredTests) {
    assert(
      helperBackedTests.includes(testName),
      `${testName} must remain helper-backed`,
    );
    assert.equal(criticalPattern.test(testName), true, testName);
  }
  assert.deepEqual(
    helperBackedTests.filter((testName) => !criticalPattern.test(testName)),
    [],
    "every helper-backed PostgreSQL test must be owned by the critical gate",
  );
  assert.deepEqual(
    helperBackedTests.filter(
      (testName) => !requiredPrefixes.some((prefix) => testName.startsWith(prefix)),
    ),
    [],
    "every helper-backed PostgreSQL test must belong to a required evidence family",
  );
});

test("full and strict require the isolated PostgreSQL critical transaction gate", () => {
  const full = read("scripts/qa/full.sh");
  const fast = read("scripts/qa/fast.sh");
  const strict = read("scripts/qa/strict.sh");
  const makefile = read("server/Makefile");
  const pgScript = read("scripts/purchase-receipt-pg.sh");
  const disposableRunner = read("scripts/qa/disposable-database-runner.mjs");
  const criticalTestConfig = read("scripts/qa/critical-postgres-tests.sh");
  const workflowConcurrency = read(
    "server/internal/data/workflow_repo_postgres_concurrency_test.go",
  );
  const customerConfigConcurrency = read(
    "server/internal/data/customer_config_repo_postgres_concurrency_test.go",
  );
  const productionOrderSchema = read(
    "server/internal/data/production_order_schema_postgres_test.go",
  );
  const masterDataSchema = read(
    "server/internal/data/masterdata_schema_postgres_test.go",
  );
  const productionOrderFactConcurrency = read(
    "server/internal/data/production_order_fact_postgres_concurrency_test.go",
  );
  const productionOrderConcurrency = read(
    "server/internal/data/production_order_postgres_concurrency_test.go",
  );
  const productionWIPQualityConcurrency = read(
    "server/internal/data/production_wip_quality_inspection_repo_test.go",
  );

  assert.match(
    full,
    /PURCHASE_RECEIPT_PG_DB_URL="\$DISPOSABLE_DATABASE_BASE_URL"[\s\S]*make populated_upgrade_pg_test[\s\S]*disposable-database-runner\.mjs"[\s\S]*--profile ci[\s\S]*--workflow critical-postgres/u,
    "full must create, migrate, test, and clean a per-run PostgreSQL database",
  );
  const serverBody =
    full.match(/qa_full_server\(\) \{([\s\S]*?)\n\}/u)?.[1] || "";
  const criticalBody =
    full.match(/qa_full_critical_postgres\(\) \{([\s\S]*?)\n\}/u)?.[1] || "";
  assert.doesNotMatch(serverBody, /--workflow critical-postgres/u);
  assert.match(criticalBody, /--workflow critical-postgres/u);
  assert.doesNotMatch(full, /test-critical-disposable/u);
  assert.doesNotMatch(
    full,
    /make purchase_receipt_(?:pg_createdb|migrate_apply)|make critical_transactions_pg_test/u,
    "full must not reuse the fixed manual PostgreSQL database",
  );
  assert.doesNotMatch(
    full,
    /make purchase_return_(?:pg_createdb|migrate_apply|pg_test)/u,
    "full must not duplicate purchase return tests outside the complete critical PostgreSQL matrix",
  );
  const fullVulnerabilityScanIndex = full.lastIndexOf(
    "scripts/qa/govulncheck.sh",
  );
  for (const gate of [
    "--workflow critical-postgres",
    "--kind go --label server-all",
    "make build",
  ]) {
    assert(
      full.lastIndexOf(gate) < fullVulnerabilityScanIndex,
      `full must finish ${gate} before the external-network vulnerability scan`,
    );
  }
  assert.match(
    strict,
    /bash "\$ROOT_DIR\/scripts\/qa\/full\.sh"/u,
    "strict must delegate to the complete full profile",
  );
  assert.match(
    full,
    /GOVULNCHECK_STRICT=1/u,
    "the shared full execution must include one blocking vulnerability scan",
  );
  assert.doesNotMatch(
    strict,
    /scripts\/qa\/govulncheck\.sh/u,
    "strict must not repeat the full vulnerability scan",
  );

  for (const name of [
    "INVENTORY",
    "BOM_LOT",
    "PURCHASE_RECEIPT",
    "PURCHASE_RETURN",
  ]) {
    assert.equal(
      makefile.split(/\r?\n/u).includes(`${name}_PG_DB_URL ?=`),
      true,
      `${name}_PG_DB_URL must not retain a fixed database default`,
    );
    const helper = {
      INVENTORY: "scripts/inventory-pg.sh",
      BOM_LOT: "scripts/bom-lot-pg.sh",
      PURCHASE_RECEIPT: "scripts/purchase-receipt-pg.sh",
      PURCHASE_RETURN: "scripts/purchase-return-pg.sh",
    }[name];
    assert.match(
      read(helper),
      new RegExp(
        `${name}_PG_DB_URL is required and must point to a generated plush_erp_ci_<run-id> database`,
        "u",
      ),
      `${helper} must require an explicit generated database DSN`,
    );
    assert.match(read(helper), /postgres-target-contract\.mjs/u);
  }
  const returnHelper = read("scripts/purchase-return-pg.sh");
  assert.match(returnHelper, /file:\/\/internal\/data\/model\/migrate/u);
  assert.doesNotMatch(returnHelper, /MAX_MIGRATION_VERSION|max_version/u);

  assert.match(makefile, /^critical_transactions_pg_test:/mu);
  assert.match(pgScript, /test-critical\)/u);
  assert.match(pgScript, /test-critical-disposable\)/u);
  assert.match(disposableRunner, /buildDisposableDatabaseTarget/u);
  assert.match(
    disposableRunner,
    /DROP DATABASE "\$\{databaseName\}" WITH \(FORCE\)/u,
  );
  assert.match(disposableRunner, /cleanup-readback/u);
  assert.match(pgScript, /CREATE DATABASE \\"\$\{CRITICAL_DATABASE_NAME\}\\"/u);
  assert.match(
    pgScript,
    /DROP DATABASE IF EXISTS \\"\$\{CRITICAL_DATABASE_NAME\}\\" WITH \(FORCE\)/u,
  );
  assert.match(pgScript, /trap cleanup_disposable_critical_gate EXIT/u);
  assert.match(pgScript, /trap 'exit 129' HUP/u);
  assert.match(pgScript, /trap 'exit 130' INT/u);
  assert.match(pgScript, /trap 'exit 143' TERM/u);
  assert.match(
    pgScript,
    /PURCHASE_RECEIPT_PG_DB_URL="\$CRITICAL_DATABASE_URL" "\$0" apply/u,
  );
  assert.match(
    pgScript,
    /PURCHASE_RECEIPT_PG_DB_URL="\$CRITICAL_DATABASE_URL" "\$0" test-critical/u,
  );
  assert.match(pgScript, /PURCHASE_RECEIPT_PG_TEST=1/u);
  assert.match(pgScript, /INVENTORY_PG_TEST=1/u);
  assert.match(pgScript, /BOM_LOT_PG_TEST=1/u);
  assert.match(pgScript, /PURCHASE_RETURN_PG_TEST=1/u);
  assert.match(pgScript, /go test -json/u);
  assert.match(pgScript, /verify-go-test-json\.mjs/u);
  for (const gateSource of [full, fast, pgScript]) {
    assert.match(gateSource, /critical-postgres-tests\.sh/u);
    assert.match(gateSource, /CRITICAL_POSTGRES_TEST_PATTERN/u);
  }
  assert.doesNotMatch(full, /\^Test\.\*Postgres\.\*\$/u);
  assert.doesNotMatch(fast, /Test\.\*Postgres/u);
  const patternSource = criticalTestConfig.match(
    /CRITICAL_POSTGRES_TEST_PATTERN='([^']+)'/u,
  )?.[1];
  assert.ok(
    patternSource,
    "critical PostgreSQL shared pattern must be declared",
  );
  const criticalPattern = new RegExp(patternSource, "u");
  for (const testName of [
    "TestAdminManagePostgresConcurrentRoleSettingsKeepsOneCompleteAggregate",
    "TestSourceDocumentPostgresShipmentCreateVsSalesCancelUsesOneSourceLock",
    "TestProcessRuntimePostgresSourceTransitionRace",
  ]) {
    assert.equal(criticalPattern.test(testName), true, testName);
  }
  for (const ordinaryTestName of [
    "TestSafePostgresIdentifier",
    "TestPostgresSQLSpanRedaction",
  ]) {
    assert.equal(
      criticalPattern.test(ordinaryTestName),
      false,
      `${ordinaryTestName} is a normal unit test and must remain in fast/full`,
    );
  }
  assert.match(
    pgScript,
    /INVENTORY_PG_TEST_DB_URL="\$PURCHASE_RECEIPT_PG_DB_URL"/u,
    "critical PostgreSQL gate must reuse the same guarded, migrated test database",
  );
  for (const testPrefix of [
    "TestAdminManagePostgres",
    "TestPurchaseReceiptPostgres",
    "TestPurchaseReceiptAdjustmentPostgres",
    "TestPurchaseReturnPostgres",
    "TestPurchaseReturnFromQualityInspectionPostgres",
    "TestQualityInspectionPostgres",
    "TestQualityInspectionFromOutsourcingReturnPostgres",
    "TestProductionWIPQualityInspectionPostgres",
    "TestSourceFinanceSnapshotBackfillMigrationPostgres",
    "TestWorkflowPostgres",
    "TestCustomerConfigPostgres",
    "TestMasterDataSchemaPostgres",
    "TestProductionOrderSchemaPostgres",
    "TestProductionOrderPostgres",
    "TestProductionMaterialIssuePostgres",
    "TestProductionReworkPostgres",
    "TestSourceDocumentPostgres",
    "TestInventoryPostgres",
    "TestInventoryLotPostgres",
    "TestBOMPostgres",
    "TestOperationalFactPostgres",
    "TestOutsourcingFactFromOrderPostgres",
    "TestProcessRuntimePostgres",
    "TestFinanceBusinessSourcesPostgres",
    "TestOperationalFactRepoFinance",
    "TestFinanceFactCancelAuditPostgres",
    "TestFinanceProcessCommandPostgres",
    "TestSalesProcessCommandPostgres",
  ]) {
    assert(
      criticalTestConfig.includes(testPrefix),
      `critical PostgreSQL gate must include ${testPrefix}`,
    );
  }

  for (const testName of [
    "TestWorkflowPostgresConflictingTerminalUpdatesApplySideEffectsOnce",
    "TestWorkflowPostgresConcurrentSameApprovalRetryIsIdempotentWithoutDomainSideEffects",
    "TestWorkflowPostgresConcurrentDifferentIntentSameKeyConflicts",
    "TestWorkflowPostgresConcurrentSameUrgeKeyIncrementsOnce",
    "TestWorkflowPostgresMigrationShape",
    "TestWorkflowPostgresBusinessStateRejectsRemovedShipmentReleasePendingStatus",
    "TestWorkflowPostgresConcurrentBlockedCommandsAllowOneWinner",
    "TestWorkflowPostgresConcurrentBlockedAndDoneAllowOneWinner",
    "TestWorkflowPostgresConcurrentUrgesDoNotLoseCount",
    "TestWorkflowPostgresUrgeAndTerminalAllowOneWinner",
    "TestWorkflowPostgresRejectsStaleVersionWithoutSideEffects",
  ]) {
    assert.match(
      workflowConcurrency,
      new RegExp(`func ${testName}\\(`, "u"),
      `critical Workflow PostgreSQL contract must keep ${testName}`,
    );
  }

  for (const testName of [
    "TestCustomerConfigPostgresSingleActiveIndexRejectsDuplicate",
    "TestCustomerConfigPostgresConcurrentActivationKeepsOneActive",
    "TestCustomerConfigPostgresPublishRevisionIsImmutableAndIdempotent",
    "TestCustomerConfigPostgresConcurrentPublishHasOneImmutableContent",
  ]) {
    assert.match(
      customerConfigConcurrency,
      new RegExp(`func ${testName}\\(`, "u"),
      `critical Customer Config PostgreSQL contract must keep ${testName}`,
    );
  }

  assert.match(
    masterDataSchema,
    /func TestMasterDataSchemaPostgresProductUnitNetWeightConstraint\(/u,
    "critical PostgreSQL contract must keep product unit net weight schema and bad-row evidence",
  );
  assert.match(
    productionOrderSchema,
    /func TestProductionOrderSchemaPostgresConstraintsAndReceiptIndexes\(/u,
    "critical PostgreSQL contract must keep production order schema shape and bad-row evidence",
  );
  for (const testName of [
    "TestProductionOrderPostgresConcurrentFactReplayAndQuantityWinner",
    "TestProductionOrderPostgresCancellationAndFactPostingOneWinner",
    "TestProductionOrderPostgresCloseRequiresCompletionOrReasonAndReplaysExactly",
    "TestProductionOrderPostgresCloseChecksEveryLineIndependently",
    "TestProductionOrderPostgresCloseFailsClosedForCorruptOrExcessFacts",
    "TestProductionOrderPostgresCloseSerializesWithFactPostAndReversal",
    "TestProductionOrderPostgresGetAndListReadContract",
    "TestProductionOrderPostgresSalesEligibilityLocksAndRollsBack",
    "TestProductionMaterialIssuePostgresConcurrentOverIssueAllowanceHasOneWinnerAndExactReadback",
  ]) {
    assert.match(
      productionOrderFactConcurrency + productionOrderConcurrency,
      new RegExp(`func ${testName}\\(`, "u"),
      `critical PostgreSQL contract must keep ${testName}`,
    );
  }

  assert.match(
    productionWIPQualityConcurrency,
    /func TestProductionWIPQualityInspectionPostgresConcurrentDecision\(/u,
    "critical PostgreSQL contract must keep the WIP quality decision concurrency winner",
  );
});

test("full and strict require the fail-closed populated upgrade PostgreSQL gate", () => {
  const full = read("scripts/qa/full.sh");
  const strict = read("scripts/qa/strict.sh");
  const makefile = read("server/Makefile");
  const pgScript = read("scripts/purchase-receipt-pg.sh");
  const populatedContract = read(
    "scripts/qa/fixtures/populated-upgrade-contract.sql",
  );
  const fixture = read(
    "scripts/qa/fixtures/populated-upgrade-20260710150001.sql",
  );
  const netWeightFixture = read(
    "scripts/qa/fixtures/net-weight-kg-to-g-20260714165115.sql",
  );
  const cutoverPreflight = read(
    "scripts/qa/customer-config-cutover-20260714055825.sql",
  );
  const profiles = read("scripts/qa/gate-profiles.mjs");

  const populatedIndex = full.indexOf("make populated_upgrade_pg_test");
  const criticalIndex = full.indexOf("--workflow critical-postgres");
  assert(
    populatedIndex >= 0,
    "full must run the populated upgrade PostgreSQL gate",
  );
  assert(
    populatedIndex < criticalIndex,
    "full must finish the historical populated upgrade before current-schema PostgreSQL gates",
  );
  const serverStageIndex = full.lastIndexOf("server qa_full_server");
  const resourceSensitiveStageIndex = full.lastIndexOf(
    "resource_sensitive_node",
  );
  const criticalStageIndex = full.lastIndexOf(
    'qa_run_stage "$full_profile" critical_postgres',
  );
  const browserStageIndex = full.lastIndexOf("browser qa_full_browser");
  assert(
    serverStageIndex < resourceSensitiveStageIndex &&
      resourceSensitiveStageIndex < criticalStageIndex &&
      criticalStageIndex < browserStageIndex,
    "full must run the critical PostgreSQL stage after the parallel join and before browser evidence",
  );
  assert.match(
    strict,
    /bash "\$ROOT_DIR\/scripts\/qa\/full\.sh"/u,
    "strict must inherit the populated upgrade gate through full",
  );

  assert.match(makefile, /^populated_upgrade_pg_test:/mu);
  assert.match(makefile, /purchase-receipt-pg\.sh test-populated-upgrade/u);
  assert.match(pgScript, /test-populated-upgrade\)/u);
  assert(pgScript.includes("CREATE DATABASE"));
  assert(pgScript.includes("DROP DATABASE IF EXISTS"));
  assert(pgScript.includes("WITH (FORCE)"));
  assert.match(pgScript, /populated_database_created=1/u);
  assert.match(pgScript, /trap cleanup_populated_upgrade EXIT/u);
  assert.match(pgScript, /--to-version "\$version"/u);
  for (const checkpoint of [
    "20260710150001",
    "20260711063237",
    "20260713095327",
    "20260714055504",
    "20260714055825",
    "20260714165115",
  ]) {
    assert(
      pgScript.includes(checkpoint),
      `populated upgrade gate must apply checkpoint ${checkpoint}`,
    );
  }
  assert.match(pgScript, /fixtures\/populated-upgrade-20260710150001\.sql/u);
  assert.match(pgScript, /fixtures\/net-weight-kg-to-g-20260714165115\.sql/u);
  assert.match(pgScript, /customer-config-cutover-20260714055825\.sql/u);
  assert.match(pgScript, /--audit populated-upgrade/u);
  assert.match(pgScript, /--audit customer-config-cutover/u);
  assert.match(
    pgScript,
    /assert_populated_preflight_green checkpoint-20260710150001/u,
  );
  assert.match(
    pgScript,
    /assert_populated_preflight_green checkpoint-20260714055504/u,
  );
  assert.match(pgScript, /assert_populated_preflight_green latest/u);
  assert.match(pgScript, /before_hash" != "\$after_hash/u);
  assert.match(pgScript, /restored_hash" != "\$POPULATED_LEGAL_HASH/u);
  assert.match(
    pgScript,
    /--format '\{\{ len \.Pending \}\}\|\{\{ len \.OutOfOrder \}\}'/u,
  );
  assert.doesNotMatch(pgScript, /\{\{ add /u);
  assert.match(pgScript, /migration_status_counts" != '0\|0'/u);
  assert.match(pgScript, /shipment_pending\|shipment_pending\|1/u);
  assert.match(pgScript, /assert_net_weight_kg_fixture/u);
  assert.match(pgScript, /assert_net_weight_gram_upgrade/u);
  assert.match(
    pgScript,
    /0\.425000\|0\.123456\|12\.345600\|11\.111111\|0\.425000\|5/u,
  );
  assert.match(
    pgScript,
    /425\.000000\|123\.456000\|12345\.600000\|11111\.111000\|425\.000000\|5/u,
  );
  assert.match(pgScript, /column_readback" != '5\|5\|0'/u);
  assert.match(pgScript, /constraint_readback" != '6\|0'/u);
  assert.match(populatedContract, /rejection_count <> 6/u);

  for (const blocker of [
    "bom",
    "finance",
    "process-lifecycle",
    "workflow-state",
    "node-lifecycle",
    "workflow-task-status",
    "workflow-task-paired-anchor",
    "cross-process-anchor",
    "legacy-timestamp",
    "workflow-task-version",
    "finance-target-audit",
  ]) {
    assert(
      pgScript.includes(blocker),
      `populated upgrade gate must exercise ${blocker}`,
    );
  }
  for (const message of [
    "bom_headers has 1 rows incompatible with the target checks",
    "finance_facts has 1 legacy CANCELLED rows without a durable cancellation audit",
    "finance_facts has 1 rows incompatible with the target cancellation audit bundle",
    "process_instances has 1 incompatible lifecycle rows",
    "workflow_business_states has 1 unsupported rows",
    "process_node_instances has 1 incompatible rows",
    "workflow_tasks has 1 incompatible status or anchor rows",
    "workflow_tasks has 1 invalid process anchors incompatible with target foreign keys or process ownership",
    "workflow_tasks has 1 rows with legacy timestamps that the target migration drops",
    "workflow_tasks has 1 non-positive versions",
  ]) {
    assert(
      pgScript.includes(message),
      `populated upgrade gate must require blocker message: ${message}`,
    );
  }

  for (const table of [
    "units",
    "products",
    "bom_headers",
    "finance_facts",
    "roles",
    "process_instances",
    "process_node_instances",
    "workflow_business_states",
    "workflow_tasks",
  ]) {
    assert.match(fixture, new RegExp(`INSERT INTO ${table} \\(`, "u"));
  }
  assert.match(
    fixture,
    /910002/u,
    "fixture must contain a second process and node",
  );
  assert.match(
    fixture,
    /'shipment_release_pending'/u,
    "fixture must prove the pending shipment status normalization migration",
  );
  assert.match(fixture, /'DRAFT'/u);
  assert.match(fixture, /'active'/u);
  assert.match(fixture, /'waiting'/u);
  assert.match(fixture, /'ready'/u);
  for (const table of [
    "products",
    "warehouses",
    "product_skus",
    "shipments",
    "shipment_items",
  ]) {
    assert.match(
      netWeightFixture,
      new RegExp(`(?:INSERT INTO|UPDATE) ${table}\\b`, "u"),
    );
  }
  assert.match(netWeightFixture, /unit_net_weight_kg/u);
  assert.match(netWeightFixture, /unit_net_weight_kg_snapshot/u);
  assert.match(netWeightFixture, /total_net_weight_kg/u);
  assert.match(netWeightFixture, /requested_total_net_weight_kg/u);
  assert.match(netWeightFixture, /NULL/u);
  assert.match(pgScript, /POPULATED_EXPECTED_ROW_COUNT=13/u);
  assert.match(pgScript, /POPULATED_EXPECTED_ROW_COUNT=9/u);
  assert.match(
    populatedContract,
    /UPDATE workflow_tasks\s+SET process_instance_id = NULL,/u,
  );
  assert.match(
    populatedContract,
    /DELETE FROM process_node_instances WHERE id IN \(910001, 910002\)/u,
  );
  assert.match(
    populatedContract,
    /DELETE FROM process_instances WHERE id IN \(910001, 910002\)/u,
  );
  assert.match(pgScript, /cutover_readback" != '1\|0\|0\|0'/u);
  assert.match(
    pgScript,
    /admin:system:1\|qa_business_default:business_default:1\|qa_custom:custom:1/u,
  );
  assert.match(pgScript, /'process_runtime\.recover'/u);
  assert.match(pgScript, /p\.permission_key = 'workflow\.task\.assign'/u);
  assert.match(pgScript, /p\.permission_key = 'process_runtime\.recover'/u);
  assert.match(
    pgScript,
    /admin:1,boss:9,pmc:7,qa_business_default:2,qa_custom:3/u,
  );
  assert.match(pgScript, /p\.permission_key = 'sales_order\.delivery_change\.confirm'/u);
  assert.match(pgScript, /delivery_confirm_roles" != 'boss'/u);
  assert.match(pgScript, /warehouse_inbound_readback" != '7\|2\|0'/u);
  assert.match(pgScript, /'production\.replan\.submit', 'production\.replan\.approve', 'production\.rework\.handover'/u);
  assert.match(pgScript, /production_review_grants" != 'pmc:production\.replan\.submit,warehouse:production\.rework\.handover'/u);
  assert.match(cutoverPreflight, /BEGIN TRANSACTION READ ONLY/u);
  assert.match(cutoverPreflight, /version = '20260714055825'/u);
  assert.match(
    pgScript,
    /process_instances has 2 rows that must be explicitly governed before customer config hash cutover/u,
  );
  assert.match(
    pgScript,
    /workflow_tasks has 1 config revision anchors that must be explicitly governed before customer config hash cutover/u,
  );
  assert.match(pgScript, /SET config_revision = 'synthetic-cutover-revision'/u);
  assert.match(pgScript, /SET config_revision = NULL/u);
  const processCutoverBlockerIndex = pgScript.lastIndexOf("process-runtime");
  const cutoverCleanupIndex = pgScript.lastIndexOf("cutover_before_hash=");
  const configRevisionBlockerIndex = pgScript.lastIndexOf(
    "workflow-config-revision",
  );
  const cutoverGreenIndex = pgScript.lastIndexOf(
    "assert_customer_config_cutover_preflight_green cutover-ready-20260714055825",
  );
  const cutoverApplyIndex = pgScript.lastIndexOf(
    "apply_populated_upgrade_to 20260714055825",
  );
  assert(
    processCutoverBlockerIndex < cutoverCleanupIndex &&
      cutoverCleanupIndex < configRevisionBlockerIndex &&
      configRevisionBlockerIndex < cutoverGreenIndex &&
      cutoverGreenIndex < cutoverApplyIndex,
    "populated gate must prove both 055825 blockers around explicit test-only cleanup and green before apply",
  );

  const fastGates = profiles.slice(
    profiles.indexOf("const FAST_GATES"),
    profiles.indexOf("const FULL_GATES"),
  );
  const fullGates = profiles.slice(
    profiles.indexOf("const FULL_GATES"),
    profiles.indexOf("const STRICT_GATES"),
  );
  const fullRequiredFiles = profiles.slice(
    profiles.indexOf("const FULL_REQUIRED_FILES"),
    profiles.indexOf("const STRICT_REQUIRED_FILES"),
  );
  assert.doesNotMatch(fastGates, /populated-upgrade-postgres/u);
  assert.match(fullGates, /populated-upgrade-postgres/u);
  assert.match(fullRequiredFiles, /scripts\/qa\/full\.sh/u);
  assert.match(fullRequiredFiles, /scripts\/purchase-receipt-pg\.sh/u);
  assert.doesNotMatch(
    fullRequiredFiles,
    /fixtures\/|customer-config-cutover|postgres-target-contract/u,
    "gate profiles only list direct entrypoints; the executable gate above proves its transitive inputs",
  );
});

test("PostgreSQL entrypoints avoid Bash heredoc preprocessing deadlocks", () => {
  const heredocOperator = /(?<!<)<<(?!<)/u;
  for (const example of ["cat <<EOF", "cat <<-EOF", "cat <<'EOF'"]) {
    assert.match(example, heredocOperator);
  }
  assert.doesNotMatch('node helper.mjs <<<"$DATABASE_URL"', heredocOperator);
  const pgScript = read("scripts/purchase-receipt-pg.sh");
  const sqlContract = read(
    "scripts/qa/fixtures/populated-upgrade-contract.sql",
  );

  for (const entrypoint of [
    "scripts/purchase-receipt-pg.sh",
    "scripts/purchase-return-pg.sh",
    "scripts/inventory-pg.sh",
    "scripts/bom-lot-pg.sh",
  ]) {
    const source = read(entrypoint);
    assert.doesNotMatch(
      source,
      heredocOperator,
      `${entrypoint} must not preprocess heredocs before its selected command`,
    );
    assert.match(source, /postgres-target-contract\.mjs/u);
    assert.doesNotMatch(
      source,
      /mapfile\s+-[^\n]*\bd\b/u,
      `${entrypoint} must remain compatible with the declared Bash 4 minimum`,
    );
    assert.match(source, /read -r -d '' target_field/u);
  }
  assert.match(pgScript, /populated-upgrade-contract\.sql/u);
  for (const action of [
    "plush_snapshot",
    "plush_net_weight_kg",
    "plush_net_weight_g",
    "plush_net_weight_g_columns",
    "plush_net_weight_g_constraints",
    "plush_net_weight_g_rejections",
    "plush_customer_config_cutover_cleanup",
    "plush_legacy_dashboard_seed",
  ]) {
    assert.match(sqlContract, new RegExp(`\\\\if :\\{\\?${action}\\}`, "u"));
    assert.match(pgScript, new RegExp(`-v ${action}=1`, "u"));
  }
});

test("populated upgrade entrypoint cleans only a database it created", () => {
  const fixtureRoot = mkdtempSync(
    path.join(tmpdir(), "plush-populated-upgrade-cleanup-"),
  );
  const fakeBin = path.join(fixtureRoot, "bin");
  const fakePsql = path.join(fakeBin, "psql");
  const fakeAtlas = path.join(fakeBin, "atlas");
  const logFile = path.join(fixtureRoot, "commands.log");
  mkdirSync(fakeBin);
  writeFileSync(
    fakePsql,
    `#!/usr/bin/env bash
set -euo pipefail
printf 'psql:%s\\n' "$*" >> "\${FAKE_PG_LOG:?}"
if [[ "$*" == *'CREATE DATABASE '* && "\${FAKE_CREATE_FAIL:-0}" == '1' ]]; then
  exit 19
fi
`,
  );
  writeFileSync(
    fakeAtlas,
    `#!/usr/bin/env bash
set -euo pipefail
printf 'atlas:%s\\n' "$*" >> "\${FAKE_PG_LOG:?}"
exit 42
`,
  );
  chmodSync(fakePsql, 0o755);
  chmodSync(fakeAtlas, 0o755);

  const run = (createFails) => {
    writeFileSync(logFile, "");
    const result = spawnSync(
      "bash",
      [
        path.join(repoRoot, "scripts/purchase-receipt-pg.sh"),
        "test-populated-upgrade",
      ],
      {
        cwd: path.join(repoRoot, "server"),
        encoding: "utf8",
        timeout: 5_000,
        env: {
          ...process.env,
          FAKE_CREATE_FAIL: createFails ? "1" : "0",
          FAKE_PG_LOG: logFile,
          PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
          PURCHASE_RECEIPT_PG_DB_URL:
            "postgres://postgres:local-test-password@127.0.0.1:55432/plush_erp_ci_purchase_receipt_fixture?sslmode=disable",
        },
      },
    );
    assert.notEqual(
      result.error?.code,
      "ETIMEDOUT",
      "populated-upgrade wrapper must not hang before its disposable database lifecycle",
    );
    return { result, log: readFileSync(logFile, "utf8") };
  };

  try {
    const failedApply = run(false);
    assert.equal(failedApply.result.status, 42);
    const createdDatabase = failedApply.log.match(
      /CREATE DATABASE "([A-Za-z0-9_]+)"/u,
    )?.[1];
    const droppedDatabase = failedApply.log.match(
      /DROP DATABASE IF EXISTS "([A-Za-z0-9_]+)" WITH \(FORCE\)/u,
    )?.[1];
    assert.ok(
      createdDatabase,
      "entrypoint must create a disposable database before Atlas",
    );
    assert.match(createdDatabase, /_populated_[0-9]+_[0-9]+$/u);
    assert.notEqual(createdDatabase, "plush_erp_ci_purchase_receipt_fixture");
    assert.equal(
      droppedDatabase,
      createdDatabase,
      "Atlas failure must clean the exact created database",
    );

    const failedCreate = run(true);
    assert.equal(failedCreate.result.status, 19);
    assert.match(failedCreate.log, /CREATE DATABASE/u);
    assert.doesNotMatch(
      failedCreate.log,
      /DROP DATABASE/u,
      "a create collision/failure must never drop a database the entrypoint did not create",
    );
    assert.doesNotMatch(failedCreate.log, /^atlas:/mu);
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("critical PostgreSQL batch owns a unique database and cleans it fail-closed", () => {
  const fixtureRoot = mkdtempSync(
    path.join(tmpdir(), "plush-critical-postgres-disposable-"),
  );
  const fakeBin = path.join(fixtureRoot, "bin");
  const logFile = path.join(fixtureRoot, "commands.log");
  mkdirSync(fakeBin);

  const executables = {
    psql: `#!/usr/bin/env bash
set -euo pipefail
printf 'psql:%s\n' "$*" >> "\${FAKE_PG_LOG:?}"
if [[ "$*" == *'CREATE DATABASE '* && "\${FAKE_CREATE_FAIL:-0}" == '1' ]]; then exit 19; fi
if [[ "$*" == *'DROP DATABASE '* && "\${FAKE_DROP_FAIL:-0}" == '1' ]]; then exit 44; fi
`,
    atlas: `#!/usr/bin/env bash
set -euo pipefail
printf 'atlas:%s\n' "$*" >> "\${FAKE_PG_LOG:?}"
if [[ "$*" == 'migrate apply '* && "\${FAKE_ATLAS_FAIL:-0}" == '1' ]]; then exit 42; fi
`,
    go: `#!/usr/bin/env bash
set -euo pipefail
printf 'go:%s\n' "$*" >> "\${FAKE_PG_LOG:?}"
if [[ "\${FAKE_GO_FAIL:-0}" == '1' ]]; then exit 43; fi
printf '{"Action":"pass","Test":"TestPurchaseReceiptPostgresSynthetic"}\n'
`,
    node: `#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == */postgres-target-contract.mjs ]]; then
  exec "${process.execPath}" "$@"
fi
printf 'node:%s\n' "$*" >> "\${FAKE_PG_LOG:?}"
`,
  };
  for (const [name, source] of Object.entries(executables)) {
    const file = path.join(fakeBin, name);
    writeFileSync(file, source);
    chmodSync(file, 0o755);
  }

  const run = (extraEnv = {}) => {
    writeFileSync(logFile, "");
    const result = spawnSync(
      "bash",
      [
        path.join(repoRoot, "scripts/purchase-receipt-pg.sh"),
        "test-critical-disposable",
      ],
      {
        cwd: path.join(repoRoot, "server"),
        encoding: "utf8",
        env: {
          ...process.env,
          FAKE_PG_LOG: logFile,
          PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
          PURCHASE_RECEIPT_PG_DB_URL:
            "postgres://postgres:critical-secret@127.0.0.1:55432/plush_erp_ci_purchase_receipt_fixture?sslmode=disable",
          ...extraEnv,
        },
      },
    );
    return { result, log: readFileSync(logFile, "utf8") };
  };

  const identities = (log) => ({
    created: log.match(/CREATE DATABASE "([A-Za-z0-9_]+)"/u)?.[1],
    dropped: log.match(
      /DROP DATABASE IF EXISTS "([A-Za-z0-9_]+)" WITH \(FORCE\)/u,
    )?.[1],
  });

  try {
    const first = run();
    const firstIdentity = identities(first.log);
    assert.equal(
      first.result.status,
      0,
      `${first.result.stdout}\n${first.result.stderr}`,
    );
    assert.match(firstIdentity.created, /_critical_[0-9]+_[0-9a-f]{8}$/u);
    assert.notEqual(
      firstIdentity.created,
      "plush_erp_ci_purchase_receipt_fixture",
    );
    assert.equal(firstIdentity.dropped, firstIdentity.created);
    assert.match(
      first.log,
      new RegExp(`/${firstIdentity.created}\\?sslmode=disable`, "u"),
    );
    assert.doesNotMatch(
      `${first.result.stdout}\n${first.result.stderr}`,
      /critical-secret/u,
    );

    const second = run();
    const secondIdentity = identities(second.log);
    assert.equal(
      second.result.status,
      0,
      `${second.result.stdout}\n${second.result.stderr}`,
    );
    assert.notEqual(secondIdentity.created, firstIdentity.created);
    assert.equal(secondIdentity.dropped, secondIdentity.created);

    const failedCreate = run({ FAKE_CREATE_FAIL: "1" });
    assert.equal(failedCreate.result.status, 19);
    assert.doesNotMatch(failedCreate.log, /DROP DATABASE|^atlas:|^go:/mu);

    const failedAtlas = run({ FAKE_ATLAS_FAIL: "1" });
    assert.equal(failedAtlas.result.status, 42);
    assert.equal(
      identities(failedAtlas.log).dropped,
      identities(failedAtlas.log).created,
    );
    assert.doesNotMatch(failedAtlas.log, /^go:/mu);

    const failedGo = run({ FAKE_GO_FAIL: "1" });
    assert.equal(failedGo.result.status, 43);
    assert.equal(
      identities(failedGo.log).dropped,
      identities(failedGo.log).created,
    );

    const failedDrop = run({ FAKE_DROP_FAIL: "1" });
    assert.equal(failedDrop.result.status, 44);
    assert.equal(
      identities(failedDrop.log).dropped,
      identities(failedDrop.log).created,
    );
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("direct purchase PostgreSQL entrypoints reject zero tests and skips", () => {
  const fixtureRoot = mkdtempSync(
    path.join(tmpdir(), "plush-pg-go-test-json-"),
  );
  const fakeBin = path.join(fixtureRoot, "bin");
  const fakeGo = path.join(fakeBin, "go");
  mkdirSync(fakeBin);
  writeFileSync(
    fakeGo,
    `#!/usr/bin/env bash
set -euo pipefail
case "\${FAKE_GO_RESULT:?}" in
pass)
  printf '{"Action":"run","Test":"%s"}\\n' "$FAKE_GO_TEST_NAME"
  printf '{"Action":"pass","Test":"%s"}\\n' "$FAKE_GO_TEST_NAME"
  ;;
skip)
  printf '{"Action":"run","Test":"%s"}\\n' "$FAKE_GO_TEST_NAME"
  printf '{"Action":"skip","Test":"%s"}\\n' "$FAKE_GO_TEST_NAME"
  ;;
zero) ;;
*) exit 2 ;;
esac
`,
  );
  chmodSync(fakeGo, 0o755);

  const entrypoints = [
    {
      label: "purchase receipt",
      script: "scripts/purchase-receipt-pg.sh",
      command: "test",
      testName: "TestPurchaseReceiptPostgresFlow",
    },
    {
      label: "workflow",
      script: "scripts/purchase-receipt-pg.sh",
      command: "test-workflow",
      testName: "TestWorkflowPostgresFlow",
    },
    {
      label: "purchase return",
      script: "scripts/purchase-return-pg.sh",
      command: "test",
      testName: "TestPurchaseReturnPostgresFlow",
    },
  ];

  try {
    for (const entrypoint of entrypoints) {
      for (const resultMode of ["pass", "zero", "skip"]) {
        const result = spawnSync(
          "bash",
          [path.join(repoRoot, entrypoint.script), entrypoint.command],
          {
            cwd: path.join(repoRoot, "server"),
            encoding: "utf8",
            env: {
              ...process.env,
              FAKE_GO_RESULT: resultMode,
              FAKE_GO_TEST_NAME: entrypoint.testName,
              PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
              PURCHASE_RECEIPT_PG_DB_URL:
                "postgres://postgres:fixture-password@127.0.0.1:55432/plush_erp_ci_direct_entry_fixture?sslmode=disable",
              PURCHASE_RETURN_PG_DB_URL:
                "postgres://postgres:fixture-password@127.0.0.1:55432/plush_erp_ci_direct_entry_fixture?sslmode=disable",
            },
          },
        );
        const output = `${result.stdout}\n${result.stderr}`;
        if (resultMode === "pass") {
          assert.equal(
            result.status,
            0,
            `${entrypoint.label} must accept an executed passing test: ${output}`,
          );
          assert.match(
            output,
            /\[qa:go-test-json\] run=1 pass=1 skip=0 fail=0/u,
          );
        } else {
          assert.notEqual(
            result.status,
            0,
            `${entrypoint.label} must reject ${resultMode}: ${output}`,
          );
        }
        if (resultMode === "zero") {
          assert.match(output, /required suite did not run/u);
        }
        if (resultMode === "skip") {
          assert.match(output, /skip=1/u);
          assert.match(output, /skipped: /u);
        }
      }
    }
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});
