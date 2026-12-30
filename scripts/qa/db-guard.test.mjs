import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  evaluateDatabaseProgrammabilityPolicy,
  evaluateDbGuard,
  requiresDatabaseScan,
  evaluateDbGuardWithMigrationRisk,
  evaluateMigrationRiskPolicy,
} from "./db-guard.mjs";

test("index scan is restricted to proven unrelated paths and considers both rename endpoints", () => {
  const files = new Set(["web/src/erp/pages/Orders.jsx", "docs/guide.md"]);
  assert.equal(requiresDatabaseScan(files, true), false);
  assert.equal(requiresDatabaseScan(files, false), true);
  assert.equal(requiresDatabaseScan(new Set(), true), true);
  for (const file of ["server/x.go", "scripts/x.sh", "foo/OLD.SQL", "db/migrations/a", "atlas.sum",
    ".githooks/pre-commit", "scripts/qa/db-guard.mjs", ".gitlab-ci.yml"]) {
    assert.equal(requiresDatabaseScan(new Set([...files, file]), true), true, file);
  }
});

function git(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function commitAll(root, message) {
  git(root, ["add", "."]);
  git(root, [
    "-c",
    "user.name=DB Guard Test",
    "-c",
    "user.email=db-guard@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    message,
  ]);
}

async function write(root, relativePath, content) {
  const target = path.join(root, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content, "utf8");
}

async function withRepository(callback) {
  const root = await mkdtemp(path.join(os.tmpdir(), "plush-db-guard-"));
  try {
    git(root, ["init", "-q"]);
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\n\nfunc (Item) Fields() []ent.Field { return nil }\n",
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260101000000_migrate.sql",
      "CREATE TABLE items (id bigint);\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:base\n");
    git(root, ["add", "."]);
    git(root, [
      "-c",
      "user.name=DB Guard Test",
      "-c",
      "user.email=db-guard@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "base",
    ]);
    await callback(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("db guard proves an edge on an existing column with a foreign key", async () => {
  for (const edge of [
    'edge.From("owner", Owner.Type).Ref("items").Field("owner_id").Required().Unique()',
    'edge.From("owner", Owner.Type).\n      Ref("items").\n      Field("owner_id").\n      Required().Unique()',
  ]) {
    await withRepository(async (root) => {
      const schemaPath = "server/internal/data/model/schema/item.go";
      const fields = 'package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.Int("owner_id")} }\n';
      await write(root, schemaPath, fields);
      commitAll(root, "existing owner column");
      await write(root, schemaPath, `${fields}func (Item) Edges() []ent.Edge { return []ent.Edge{${edge}} }\n`);
      const migrationPath = "server/internal/data/model/migrate/20260102000000_migrate.sql";
      await write(root, migrationPath, 'ALTER TABLE items ADD CONSTRAINT items_owners FOREIGN KEY (owner_id) REFERENCES owners(id);\n');
      await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");
      assert.equal(evaluateDbGuard({ root, range: "HEAD...HEAD" }).ok, true);

      await write(root, migrationPath, 'ALTER TABLE items ADD CONSTRAINT items_other FOREIGN KEY (unrelated) REFERENCES owners(id);\n');
      assert.equal(evaluateDbGuard({ root, range: "HEAD...HEAD" }).ok, false);

      await write(root, schemaPath, fields.replace('field.Int("owner_id")', 'field.Int("owner_id"), field.Int("new_column")') + `func (Item) Edges() []ent.Edge { return []ent.Edge{${edge}} }\n`);
      await write(root, migrationPath, 'ALTER TABLE items ADD CONSTRAINT items_owners FOREIGN KEY (owner_id) REFERENCES owners(id);\n');
      const missingColumn = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(missingColumn.ok, false);
      assert(missingColumn.proofs[0].missingTokens.includes("new_column"));
    });
  }
});

test("db guard ignores unchanged edge chains when adjacent relations are added", async () => {
  await withRepository(async (root) => {
    const schemaPath = "server/internal/data/model/schema/item.go";
    const fields = 'package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.Int("payment_id"), field.Int("owner_id")} }\n';
    const payment = 'edge.From("payment", Payment.Type).Ref("items").Field("payment_id").Required().Unique()';
    await write(root, schemaPath, `${fields}func (Item) Edges() []ent.Edge { return []ent.Edge{${payment}} }\n`);
    commitAll(root, "existing payment relation");
    await write(root, schemaPath, `${fields}func (Item) Edges() []ent.Edge {\n return []ent.Edge{\n  ${payment},\n  edge.From("owner", Owner.Type).Ref("items").Field("owner_id").Required().Unique(),\n }\n}\n`);
    await write(root, "server/internal/data/model/migrate/20260102000000_migrate.sql", 'ALTER TABLE items ADD CONSTRAINT items_owners FOREIGN KEY (owner_id) REFERENCES owners(id);\n');
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");
    assert.equal(evaluateDbGuard({ root, range: "HEAD...HEAD" }).ok, true);
  });
});

test("db guard fails closed for an invalid base range", async () => {
  await withRepository(async (root) => {
    assert.throws(
      () =>
        evaluateDbGuard({
          root,
          range: "refs/heads/definitely-missing...HEAD",
        }),
      /git rev-list failed/u,
    );
  });
});

test("db guard rejects new database Function, Procedure and Trigger definitions", async () => {
  for (const ddl of [
    "CREATE FUNCTION forbidden_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;",
    "CREATE PROCEDURE forbidden_proc() LANGUAGE SQL AS $$ SELECT 1 $$;",
    "CREATE TRIGGER forbidden_trigger BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION forbidden_fn();",
  ]) {
    await withRepository(async (root) => {
      await write(
        root,
        "server/internal/data/model/migrate/20260102000000_forbidden.sql",
        `${ddl}\n`,
      );
      await write(
        root,
        "server/internal/data/model/migrate/atlas.sum",
        "h1:next\n",
      );
      const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(result.ok, false, ddl);
      assert.equal(result.reason, "database-programmability-forbidden", ddl);
    });
  }
});

test("database programmability policy rejects executable Trigger SQL in tests", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/repository_test.go",
      "package data\nconst sql = `CREATE TRIGGER forbidden BEFORE INSERT ON items BEGIN SELECT 1; END`\n",
    );
    const result = evaluateDatabaseProgrammabilityPolicy(root);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "database-programmability-forbidden");
    assert.deepEqual(result.files, ["server/internal/data/repository_test.go"]);
  });
});

test("database programmability policy allows an exact forward DROP-only migration", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_cleanup.sql",
      [
        "DROP TRIGGER retired_trigger ON items;",
        "DROP FUNCTION retired_function();",
        "",
      ].join("\n"),
    );
    const result = evaluateDatabaseProgrammabilityPolicy(root);
    assert.deepEqual(result, { ok: true });
  });
});

test("db guard sees a new ref schema change through empty-tree..HEAD", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/workflow_reconcile_job.go",
      [
        "package schema",
        "type WorkflowReconcileJob struct { ent.Schema }",
        "func (WorkflowReconcileJob) Fields() []ent.Field {",
        "  return []ent.Field{field.String(\"status\")}",
        "}",
        "",
      ].join("\n"),
    );
    commitAll(root, "new ref schema");
    const emptyTree = git(root, ["hash-object", "-t", "tree", "/dev/null"]);
    const changedFiles = git(root, ["diff", "--name-only", `${emptyTree}..HEAD`]).split("\n");
    assert(changedFiles.includes("server/internal/data/model/schema/workflow_reconcile_job.go"));
    const result = evaluateDbGuard({ root, range: `${emptyTree}..HEAD` });

    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    const proof = result.proofs.find((item) => item.file.endsWith("workflow_reconcile_job.go"));
    assert(proof);
    assert(proof.missingTokens.includes("workflow_reconcile_jobs"));
  });
});

test("db guard reads a deleted schema from the comparison baseline", async () => {
  await withRepository(async (root) => {
    await rm(path.join(root, "server/internal/data/model/schema/item.go"));
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_drop_items.sql",
      "DROP TABLE items;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");
    commitAll(root, "remove item schema");

    const result = evaluateDbGuard({ root, range: "HEAD^..HEAD" });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
  });
});

test("db guard requires a newly added migration for structural schema changes", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\n\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
    );
    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "missing-new-migration");
  });
});

test("db guard separates PostgreSQL string validation from physical schema changes", async () => {
  await withRepository(async (root) => {
    const schemaPath = "server/internal/data/model/schema/item.go";
    const before = 'package schema\nimport (\n "entgo.io/ent"\n)\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String("note").Optional().Nillable().MaxLen(255)} }\n';
    await write(root, schemaPath, before);
    commitAll(root, "string validation baseline");
    const after = before.replace(' "entgo.io/ent"', ' "entgo.io/ent"\n corevalue "server/internal/core/value"').replace("MaxLen(255)", "Validate(corevalue.ValidateBusinessNote)");
    await write(root, schemaPath, after);
    await write(root, "server/internal/data/model/schema/item_test.go", 'package schema\nfunc TestFields() { _ = field.String("test_fixture_only") }\n');
    assert.equal(evaluateDbGuard({ root, range: "HEAD...HEAD" }).ok, true);
    await write(root, schemaPath, before.replace("MaxLen(255)", "MaxRuneLen(255)"));
    assert.equal(evaluateDbGuard({ root, range: "HEAD...HEAD" }).ok, true);
    for (const source of [
      after.replace(".Optional()", ""),
      after.replace('field.String("note")', 'field.String("renamed_note")'),
      after.replace('field.String("note")', 'field.Text("note")'),
      after.replace(".Optional()", '.SchemaType(map[string]string{"postgres": "varchar(2000)"}).Optional()'),
      before.replace("MaxLen(255)", "MaxLen(10485761)"),
      before.replace("MaxLen(255)", "MaxRuneLen(10485761)"),
    ]) {
      await write(root, schemaPath, source);
      const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(result.ok, false, JSON.stringify(result));
      assert.equal(result.reason, "missing-new-migration");
    }
  });
});

test("db guard separates mutation reads in Hooks from physical columns and foreign keys", async () => {
  await withRepository(async (root) => {
    const schema = "server/internal/data/model/schema/item.go";
    const dir = "server/internal/data/model/migrate";
    const migration = `${dir}/20260102000000_migrate.sql`;
    const check = () => evaluateDbGuard({ root, range: "HEAD...HEAD" });
    const hooks = [
      "func (Item) Hooks() []ent.Hook {",
      "  return []ent.Hook{func(next ent.Mutator) ent.Mutator {",
      "    return ent.MutateFunc(func(ctx context.Context, m ent.Mutation) (ent.Value, error) {",
      '      value, present := m.Field("status")',
      '      for _, field := range []string{"reviewed_at", "reviewed_by"} {',
      "        if _, ok := m.Field(field); !ok { return nil, errIncomplete }",
      "      }",
      "      return next.Mutate(ctx, m)",
      "    })",
      "  }}",
      "}",
    ].join("\n");
    const source = (field) =>
      `package schema\n\n${hooks}\nfunc (Item) Fields() []ent.Field { return ${field} }\n`;
    await write(root, schema, source("nil"));
    assert.equal(check().ok, true);

    const relation = [
      source('[]ent.Field{field.Int("owner_id")}'),
      "func (Item) Edges() []ent.Edge {",
      '  return []ent.Edge{edge.From("owner", Owner.Type).Ref("items").Field("owner_id").Unique()}',
      "}",
    ].join("\n");
    await write(root, schema, relation);
    assert.equal(check().reason, "missing-new-migration");
    const column = "ALTER TABLE items ADD COLUMN owner_id bigint;";
    await write(root, migration, column);
    await write(root, `${dir}/atlas.sum`, "h1:next\n");
    const missing = check();
    assert.equal(missing.reason, "schema-migration-proof-missing");
    assert.deepEqual(missing.proofs[0].missingRequirements.map(({ kind, tokens }) =>
      [kind, tokens]), [["edge", ["items", "owner_id"]]]);
    await write(root, migration, column + "\nALTER TABLE items ADD CONSTRAINT items_owner FOREIGN KEY (owner_id) REFERENCES owners(id);");
    assert.equal(check().ok, true);
  });
});

test("db guard keeps ambiguous and single-result Field calls fail-closed", async () => {
  await withRepository(async (root) => {
    for (const code of [
      "builder.Field(column)",
      "a, b := builder.Field(column), other",
      "a, b := builder.Field(column).Build()",
      'if _, ok := m.Field(field); !ok { builder.Field("owner_id") }',
    ]) {
      await write(root, "server/internal/data/model/schema/item.go",
        `package schema\n\nfunc (Item) Fields() []ent.Field { return nil }\nfunc bind() {\n  ${code}\n}\n`);
      assert.equal(evaluateDbGuard({ root, range: "HEAD...HEAD" }).reason,
        "missing-new-migration", code);
    }
  });
});

test("db guard accepts Ent runtime generator metadata without a migration", async () => {
  await withRepository(async (root) => {
    const runtimePath = "server/internal/data/model/ent/runtime/runtime.go";
    await write(
      root,
      runtimePath,
      [
        "package runtime",
        "const (",
        '  Version = "v0.14.5" // Version of ent codegen.',
        '  Sum = "h1:old" // Sum of ent codegen.',
        ")",
        "",
      ].join("\n"),
    );
    commitAll(root, "Ent runtime metadata baseline");

    await write(
      root,
      runtimePath,
      [
        "package runtime",
        "const (",
        '  Version = "v0.14.6" // Version of ent codegen.',
        '  Sum = "h1:new" // Sum of ent codegen.',
        ")",
        "",
      ].join("\n"),
    );

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
  });
});

test("db guard keeps requiring schema proof for other Ent runtime changes", async () => {
  await withRepository(async (root) => {
    const runtimePath = "server/internal/data/model/ent/runtime/runtime.go";
    await write(root, runtimePath, "package runtime\n\nvar hooks = 1\n");
    commitAll(root, "Ent runtime baseline");
    await write(root, runtimePath, "package runtime\n\nvar hooks = 2\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "missing-new-migration");
  });
});

test("db guard rejects editing an old migration as schema proof", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\n\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260101000000_migrate.sql",
      "-- unrelated comment\nCREATE TABLE items (id bigint);\n",
    );
    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "base-migration-modified");
  });
});

test("index transition allows editing a local unpublished migration", async () => {
  await withRepository(async (root) => {
    const migration =
      "server/internal/data/model/migrate/20260102000000_migrate.sql";
    await write(root, migration, "ALTER TABLE items ADD COLUMN name text;\n");
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:local\n");
    commitAll(root, "local unpublished migration");

    await write(
      root,
      migration,
      "ALTER TABLE items ADD COLUMN name text;\n-- local correction\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:corrected\n");

    const result = evaluateDbGuard({
      root,
      range: "HEAD^...HEAD",
      indexTransition: true,
    });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
    assert.deepEqual(result.newMigrations, [migration]);
  });
});

test("index transition still rejects editing a published migration", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/migrate/20260101000000_migrate.sql",
      "-- forbidden correction\nCREATE TABLE items (id bigint);\n",
    );

    const result = evaluateDbGuard({
      root,
      range: "HEAD...HEAD",
      indexTransition: true,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "base-migration-modified");
  });
});

test("index transition audits only risky migrations changed now", async () => {
  await withRepository(async (root) => {
    const migration =
      "server/internal/data/model/migrate/20260102000000_drop_items.sql";
    await write(root, migration, "DROP TABLE items;\n");
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:local\n");
    commitAll(root, "local risky migration");

    let result = evaluateDbGuardWithMigrationRisk({
      root,
      range: "HEAD^...HEAD",
      indexTransition: true,
    });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
    assert.equal(result.skipped, true);

    await write(root, migration, "DROP TABLE items;\n-- local correction\n");
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:corrected\n");
    result = evaluateDbGuardWithMigrationRisk({
      root,
      range: "HEAD^...HEAD",
      indexTransition: true,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "migration-risk-metadata-missing");
    assert.deepEqual(result.files, [migration]);
  });
});

test("index transition does not require DDL when schema returns to publication truth", async () => {
  await withRepository(async (root) => {
    const publishedSchema = [
      "package schema",
      "func (Item) Annotations() []schema.Annotation {",
      "  return []schema.Annotation{entsql.Annotation{Checks: map[string]string{",
      '    "items_status_allowed": "status IN (\'active\')",',
      "  }}}",
      "}",
      "",
    ].join("\n");
    await write(root, "server/internal/data/model/schema/item.go", publishedSchema);
    commitAll(root, "published check");

    await write(
      root,
      "server/internal/data/model/schema/item.go",
      publishedSchema.replace("active", "inactive"),
    );
    commitAll(root, "local unpublished narrowing");
    await write(root, "server/internal/data/model/schema/item.go", publishedSchema);

    const result = evaluateDbGuard({
      root,
      range: "HEAD^...HEAD",
      indexTransition: true,
    });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
    assert.deepEqual(result.newMigrations, []);
  });
});

test("index transition still requires DDL for real schema changes beside a publication restore", async () => {
  await withRepository(async (root) => {
    const publishedSchema = [
      "package schema",
      "func (Item) Annotations() []schema.Annotation {",
      "  return []schema.Annotation{entsql.Annotation{Checks: map[string]string{",
      '    "items_status_allowed": "status IN (\'active\')",',
      "  }}}",
      "}",
      "",
    ].join("\n");
    await write(root, "server/internal/data/model/schema/item.go", publishedSchema);
    commitAll(root, "published check");

    await write(
      root,
      "server/internal/data/model/schema/item.go",
      publishedSchema.replace("active", "inactive"),
    );
    commitAll(root, "local unpublished narrowing");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      publishedSchema.replace(
        "  }}}",
        '    "items_quantity_nonnegative": "quantity >= 0",\n  }}}',
      ),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD COLUMN unrelated text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({
      root,
      range: "HEAD^...HEAD",
      indexTransition: true,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert(result.proofs[0].missingTokens.includes("items_quantity_nonnegative"));
    assert(!result.proofs[0].missingTokens.includes("items_status_allowed"));
  });
});

test("db guard distinguishes Ent field immutability from adjacent PostgreSQL changes", async () => {
  await withRepository(async (root) => {
    const schemaPath = "server/internal/data/model/schema/item.go";
    const migration = "server/internal/data/model/migrate/20260102000000_migrate.sql";
    const before = [
      "package schema",
      "func (Item) Fields() []ent.Field {",
      "  return []ent.Field{",
      '    field.String("name").Default("original.Immutable()").Immutable(),',
      "  }",
      "}",
      "",
    ].join("\n");
    const editable = before.replace(".Immutable(),", ",");
    await write(root, schemaPath, before);
    commitAll(root, "immutable item name");
    const options = { root, range: "HEAD...HEAD", indexTransition: true };

    await write(root, schemaPath, editable);
    assert.equal(evaluateDbGuard(options).ok, true);

    const newColumn = editable.replace("  }\n", '    field.Bool("in_use").Default(false),\n  }\n');
    await write(root, schemaPath, newColumn);
    assert.equal(evaluateDbGuard(options).reason, "missing-new-migration");
    await write(root, migration, "ALTER TABLE items ADD COLUMN in_use boolean NOT NULL DEFAULT false;\n");
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");
    assert.equal(evaluateDbGuard(options).ok, true);

    await write(root, schemaPath, newColumn.replace("original.Immutable()", "original"));
    const result = evaluateDbGuard(options);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert(result.proofs[0].missingTokens.includes("name"));
  });
});

test("db guard accepts a new migration only when atlas.sum also changes", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\n\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD COLUMN name text;\n",
    );

    let result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "missing-atlas-sum");

    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");
    result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true);
  });
});

test("migration risk policy requires actionable metadata for destructive DDL", async () => {
  await withRepository(async (root) => {
    const migration =
      "server/internal/data/model/migrate/20260102000000_drop_items.sql";
    await write(root, migration, "DROP TABLE items;\n");

    const result = evaluateMigrationRiskPolicy({ root, files: [migration] });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "migration-risk-metadata-missing");
    assert.deepEqual(result.violations[0].reasons, ["drop-table"]);
    assert(result.violations[0].missing.includes("preflight"));
    assert(result.violations[0].missing.includes("recovery"));
  });
});

test("migration risk policy accepts complete bounded metadata", async () => {
  await withRepository(async (root) => {
    const migration =
      "server/internal/data/model/migrate/20260102000000_drop_items.sql";
    const preflight = "scripts/qa/drop-items-preflight.sql";
    await write(root, preflight, "SELECT count(*) FROM items;\n");
    await write(
      root,
      migration,
      [
        "-- migration-risk: maintenance",
        "-- affected-table: items",
        "-- expected-lock: ACCESS EXCLUSIVE",
        `-- preflight: ${preflight}`,
        "-- recovery: restore-backup-or-forward-fix",
        "-- maintenance-required: true",
        "DROP TABLE items;",
        "",
      ].join("\n"),
    );

    assert.deepEqual(evaluateMigrationRiskPolicy({ root, files: [migration] }), {
      ok: true,
    });
  });
});

test("migration risk policy rejects transaction-incompatible SQL even with metadata", async () => {
  await withRepository(async (root) => {
    const migration =
      "server/internal/data/model/migrate/20260102000000_online.sql";
    await write(
      root,
      migration,
      "CREATE INDEX CONCURRENTLY idx_items_id ON items (id);\n",
    );

    const result = evaluateMigrationRiskPolicy({ root, files: [migration] });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "transaction-incompatible-migration");
    assert.deepEqual(result.files, [migration]);
  });
});

test("migration risk policy leaves bounded data-only migrations alone", async () => {
  await withRepository(async (root) => {
    const migration =
      "server/internal/data/model/migrate/20260102000000_backfill.sql";
    await write(
      root,
      migration,
      "UPDATE roles SET version = version + 1 WHERE false;\n",
    );

    assert.deepEqual(evaluateMigrationRiskPolicy({ root, files: [migration] }), {
      ok: true,
    });
  });
});

test("composed db guard blocks a structurally valid risky migration without metadata", async () => {
  await withRepository(async (root) => {
    await rm(path.join(root, "server/internal/data/model/schema/item.go"));
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_drop_items.sql",
      "DROP TABLE items;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const structural = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(structural.ok, true, JSON.stringify(structural, null, 2));
    const composed = evaluateDbGuardWithMigrationRisk({
      root,
      range: "HEAD...HEAD",
    });
    assert.equal(composed.ok, false);
    assert.equal(composed.reason, "migration-risk-metadata-missing");
  });
});

test("db guard rejects an unrelated new migration for a changed schema", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\n\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE other_items ADD COLUMN unrelated text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert.deepEqual(result.proofs[0].missingTokens, ["items", "name"]);
  });
});

test("db guard requires DDL for every newly added schema table", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/workflow_reconcile_job.go",
      [
        "package schema",
        "type WorkflowReconcileJob struct { ent.Schema }",
        "func (WorkflowReconcileJob) Fields() []ent.Field {",
        "  return []ent.Field{field.String(\"status\")}",
        "}",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD COLUMN harmless text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    const proof = result.proofs.find(
      (item) => item.file.endsWith("workflow_reconcile_job.go"),
    );
    assert(proof);
    assert(proof.missingTokens.includes("workflow_reconcile_jobs"));
    assert(proof.missingTokens.includes("status"));
  });
});

test("db guard accepts PostgreSQL identifier truncation in generated DDL", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/production_order_material_requirement.go",
      [
        "package schema",
        "type ProductionOrderMaterialRequirement struct { ent.Schema }",
        "func (ProductionOrderMaterialRequirement) Annotations() []schema.Annotation {",
        "  return []schema.Annotation{entsql.Annotation{Checks: map[string]string{",
        '    "production_order_material_requirements_planned_quantity_positive": "planned_quantity > 0",',
        "  }}}",
        "}",
        "func (ProductionOrderMaterialRequirement) Fields() []ent.Field {",
        '  return []ent.Field{field.Int("planned_quantity")}',
        "}",
        "",
      ].join("\n"),
    );
    const generatedMigration = [
      'CREATE TABLE "production_order_material_requirements" (',
      '  "planned_quantity" bigint NOT NULL,',
      '  CONSTRAINT "production_order_material_requirements_planned_quantity_positiv" CHECK (planned_quantity > 0)',
      ");",
      "",
    ].join("\n");
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      generatedMigration,
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));

    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      generatedMigration.replace("quantity_positiv", "quantity_positix"),
    );
    const mismatch = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.reason, "schema-migration-proof-missing");
  });
});

test("db guard requires added named checks in the versioned DDL", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Annotations() []schema.Annotation {",
        "  return []schema.Annotation{entsql.Annotation{Checks: map[string]string{",
        "    \"items_status_allowed\": \"status IN ('active')\",",
        "  }}}",
        "}",
        "func (Item) Fields() []ent.Field { return nil }",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD COLUMN unrelated text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert(result.proofs[0].missingTokens.includes("items_status_allowed"));
  });
});

test("db guard ignores unchanged table and check formatting", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Annotations() []schema.Annotation {",
        "  return []schema.Annotation{entsql.Annotation{Table: \"items\", Checks: map[string]string{",
        "    \"items_status_allowed\": \"status IN ('active')\",",
        "  }}}",
        "}",
        "func (Item) Fields() []ent.Field { return nil }",
        "",
      ].join("\n"),
    );
    commitAll(root, "table and check baseline");

    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Annotations() []schema.Annotation {",
        "  return []schema.Annotation{entsql.Annotation{",
        "    Table: \"items\",",
        "    Checks: map[string]string{",
        "      \"items_status_allowed\": \"status IN ('active')\",",
        "      \"items_weight_positive\": \"weight > 0\",",
        "    },",
        "  }}",
        "}",
        "func (Item) Fields() []ent.Field { return nil }",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD CONSTRAINT items_weight_positive CHECK (weight > 0);\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true);
  });
});

test("db guard rejects changing an old migration from a file to a symlink", async () => {
  await withRepository(async (root) => {
    const migration = path.join(
      root,
      "server/internal/data/model/migrate/20260101000000_migrate.sql",
    );
    await rm(migration);
    await symlink("atlas.sum", migration);

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "base-migration-modified");
  });
});

test("db guard requires proof when a CHECK is added inside an existing annotation", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Annotations() []schema.Annotation {",
        "  return []schema.Annotation{entsql.Annotation{Checks: map[string]string{}}}",
        "}",
        "func (Item) Fields() []ent.Field { return nil }",
        "",
      ].join("\n"),
    );
    commitAll(root, "annotation baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Annotations() []schema.Annotation {",
        "  return []schema.Annotation{entsql.Annotation{Checks: map[string]string{",
        "    \"items_status_allowed\": \"status IN ('active')\",",
        "  }}}",
        "}",
        "func (Item) Fields() []ent.Field { return nil }",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD COLUMN unrelated text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert(result.proofs[0].missingTokens.includes("items_status_allowed"));
  });
});

test("db guard associates detached field modifiers with their physical column", async () => {
  for (const modifier of ["Optional", "Unique", "Default(\"draft\")"]) {
    await withRepository(async (root) => {
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        [
          "package schema",
          "func (Item) Fields() []ent.Field {",
          "  return []ent.Field{field.String(\"name\").NotEmpty()}",
          "}",
          "",
        ].join("\n"),
      );
      commitAll(root, "field modifier baseline");
      const call = modifier.includes("(") ? modifier : `${modifier}()`;
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        [
          "package schema",
          "func (Item) Fields() []ent.Field {",
          "  return []ent.Field{",
          "    field.String(\"name\").",
          `      ${call},`,
          "  }",
          "}",
          "",
        ].join("\n"),
      );
      await write(
        root,
        "server/internal/data/model/migrate/20260102000000_migrate.sql",
        "ALTER TABLE items ADD COLUMN unrelated text;\n",
      );
      await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

      const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(result.ok, false, modifier);
      assert.equal(result.reason, "schema-migration-proof-missing", modifier);
      assert(result.proofs[0].missingTokens.includes("name"), modifier);
    });
  }
});

test("db guard associates detached index and edge modifiers with physical columns", async () => {
  for (const [baseline, changed, expectedToken] of [
    [
      [
        "package schema",
        "func (Item) Indexes() []ent.Index {",
        "  return []ent.Index{index.Fields(\"name\")}",
        "}",
        "",
      ],
      [
        "package schema",
        "func (Item) Indexes() []ent.Index {",
        "  return []ent.Index{",
        "    index.Fields(\"name\").",
        "      Unique(),",
        "  }",
        "}",
        "",
      ],
      "name",
    ],
    [
      [
        "package schema",
        "func (Item) Edges() []ent.Edge {",
        "  return []ent.Edge{edge.From(\"owner\", Owner.Type).Ref(\"items\").Field(\"owner_id\")}",
        "}",
        "",
      ],
      [
        "package schema",
        "func (Item) Edges() []ent.Edge {",
        "  return []ent.Edge{",
        "    edge.From(\"owner\", Owner.Type).",
        "      Ref(\"items\").",
        "      Unique().",
        "      Field(\"owner_id\"),",
        "  }",
        "}",
        "",
      ],
      "owner_id",
    ],
  ]) {
    await withRepository(async (root) => {
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        baseline.join("\n"),
      );
      commitAll(root, "builder modifier baseline");
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        changed.join("\n"),
      );
      await write(
        root,
        "server/internal/data/model/migrate/20260102000000_migrate.sql",
        "ALTER TABLE items ADD COLUMN unrelated text;\n",
      );
      await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

      const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(result.ok, false, expectedToken);
      assert.equal(result.reason, "schema-migration-proof-missing", expectedToken);
      assert(result.proofs[0].missingTokens.includes(expectedToken), expectedToken);
    });
  }
});

test("db guard requires DROP proof for removed fields", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
    );
    commitAll(root, "field removal baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\nfunc (Item) Fields() []ent.Field { return nil }\n",
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD COLUMN unrelated text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert(result.proofs[0].missingTokens.includes("name"));
  });
});

test("db guard accepts Atlas DROP COLUMN as proof for its single-column index", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }",
        "func (Item) Indexes() []ent.Index { return []ent.Index{index.Fields(\"name\")} }",
        "",
      ].join("\n"),
    );
    commitAll(root, "field and index removal baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field { return nil }",
        "func (Item) Indexes() []ent.Index { return nil }",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items DROP COLUMN name;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
  });
});

test("db guard accepts Atlas DROP COLUMN as proof for a dependent composite index", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{field.String(\"purpose\"), field.String(\"status\")}",
        "}",
        "func (Item) Indexes() []ent.Index {",
        "  return []ent.Index{index.Fields(\"purpose\", \"status\")}",
        "}",
        "",
      ].join("\n"),
    );
    commitAll(root, "composite index removal baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{field.String(\"status\")}",
        "}",
        "func (Item) Indexes() []ent.Index { return nil }",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items DROP COLUMN purpose;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
  });
});

test("db guard still requires DDL for an unrelated composite index removal", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{",
        "    field.String(\"purpose\"),",
        "    field.String(\"status\"),",
        "    field.String(\"warehouse\"),",
        "  }",
        "}",
        "func (Item) Indexes() []ent.Index {",
        "  return []ent.Index{",
        "    index.Fields(\"purpose\", \"status\"),",
        "    index.Fields(\"status\", \"warehouse\"),",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    commitAll(root, "multiple composite indexes baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{field.String(\"status\"), field.String(\"warehouse\")}",
        "}",
        "func (Item) Indexes() []ent.Index { return nil }",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items DROP COLUMN purpose;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert(result.proofs[0].missingTokens.includes("warehouse"));
  });
});

test("db guard requires statement-local and operation-aware field proof", async () => {
  for (const migration of [
    "ALTER TABLE items ADD COLUMN unrelated text; ALTER TABLE other_items ADD COLUMN name text;\n",
    "ALTER TABLE items DROP COLUMN name;\n",
  ]) {
    await withRepository(async (root) => {
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        "package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
      );
      await write(
        root,
        "server/internal/data/model/migrate/20260102000000_migrate.sql",
        migration,
      );
      await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

      const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(result.ok, false, migration);
      assert.equal(result.reason, "schema-migration-proof-missing", migration);
    });
  }
});

test("db guard rejects DDL for the wrong schema object kind", async () => {
  const cases = [
    {
      name: "column addition cannot be proved by an index name",
      baseline:
        "package schema\nfunc (Item) Fields() []ent.Field { return nil }\n",
      changed:
        "package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
      migration: "CREATE INDEX name ON items (id);\n",
      expectedKind: "column",
    },
    {
      name: "column removal cannot be proved by a constraint name",
      baseline:
        "package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
      changed:
        "package schema\nfunc (Item) Fields() []ent.Field { return nil }\n",
      migration: "ALTER TABLE items DROP CONSTRAINT name;\n",
      expectedKind: "column",
    },
    {
      name: "named check cannot be proved by a column with the same name",
      baseline:
        "package schema\nfunc (Item) Annotations() []schema.Annotation { return nil }\n",
      changed:
        "package schema\nfunc (Item) Annotations() []schema.Annotation { return []schema.Annotation{entsql.Annotation{Checks: map[string]string{\"items_status_allowed\": \"status IN ('active')\"}}} }\n",
      migration:
        "ALTER TABLE items ADD COLUMN items_status_allowed boolean;\n",
      expectedKind: "check",
    },
  ];

  for (const fixture of cases) {
    await withRepository(async (root) => {
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        fixture.baseline,
      );
      commitAll(root, "object kind baseline");
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        fixture.changed,
      );
      await write(
        root,
        "server/internal/data/model/migrate/20260102000000_migrate.sql",
        fixture.migration,
      );
      await write(
        root,
        "server/internal/data/model/migrate/atlas.sum",
        "h1:next\n",
      );

      const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(result.ok, false, fixture.name);
      assert.equal(
        result.reason,
        "schema-migration-proof-missing",
        fixture.name,
      );
      assert.equal(
        result.proofs[0].missingRequirements[0].kind,
        fixture.expectedKind,
        fixture.name,
      );
    });
  }
});

test("db guard ignores identifiers in inline comments and SQL strings", async () => {
  for (const suffix of [
    "-- name",
    "SELECT 'name'",
    "DO $$ BEGIN RAISE NOTICE 'name'; END $$",
  ]) {
    await withRepository(async (root) => {
      await write(
        root,
        "server/internal/data/model/schema/item.go",
        "package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"name\")} }\n",
      );
      await write(
        root,
        "server/internal/data/model/migrate/20260102000000_migrate.sql",
        `ALTER TABLE items ADD COLUMN unrelated text; ${suffix};\n`,
      );
      await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

      const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(result.ok, false, suffix);
      assert.equal(result.reason, "schema-migration-proof-missing", suffix);
      assert(result.proofs[0].missingTokens.includes("name"), suffix);
    });
  }
});

test("db guard requires an actual table rename for Table annotation changes", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\nfunc (Item) Annotations() []schema.Annotation { return []schema.Annotation{entsql.Annotation{Table: \"legacy_items\"}} }\n",
    );
    commitAll(root, "table annotation baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\nfunc (Item) Annotations() []schema.Annotation { return []schema.Annotation{entsql.Annotation{Table: \"items\"}} }\n",
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE legacy_items ADD COLUMN items text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert.equal(result.proofs[0].missingRequirements[0].operation, "rename-table");
  });
});

test("db guard accepts a modifier proof without requiring adjacent fields", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{",
        "    field.String(\"name\").",
        "      NotEmpty(),",
        "    field.String(\"description\"),",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    commitAll(root, "adjacent field baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{",
        "    field.String(\"name\").",
        "      NotEmpty().",
        "      Optional(),",
        "    field.String(\"description\"),",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ALTER COLUMN name DROP NOT NULL;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true);
  });
});

test("db guard ignores an unchanged field chain displaced by adjacent removals", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{",
        "    field.Time(\"due_at\").Optional().Nillable(),",
        "    field.Time(\"started_at\").Optional().Nillable(),",
        "    field.Time(\"completed_at\").",
        "      Optional().",
        "      Nillable(),",
        "    field.Time(\"closed_at\").Optional().Nillable(),",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    commitAll(root, "workflow timestamp baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      [
        "package schema",
        "func (Item) Fields() []ent.Field {",
        "  return []ent.Field{",
        "    field.Time(\"due_at\").Optional().Nillable(),",
        "    field.Time(\"completed_at\").",
        "      Optional().",
        "      Nillable(),",
        "    field.Bool(\"critical_path\").Default(false),",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      [
        "ALTER TABLE items DROP COLUMN started_at;",
        "ALTER TABLE items DROP COLUMN closed_at;",
        "ALTER TABLE items ADD COLUMN critical_path boolean NOT NULL DEFAULT false;",
        "",
      ].join("\n"),
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
  });
});

test("db guard keeps proof requirements when an add-drop field chain changed", async () => {
  await withRepository(async (root) => {
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.Time(\"completed_at\").Optional()} }\n",
    );
    commitAll(root, "field chain baseline");
    await write(
      root,
      "server/internal/data/model/schema/item.go",
      "package schema\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String(\"completed_at\").Optional()} }\n",
    );
    await write(
      root,
      "server/internal/data/model/migrate/20260102000000_migrate.sql",
      "ALTER TABLE items ADD COLUMN unrelated text;\n",
    );
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");

    const result = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "schema-migration-proof-missing");
    assert(result.proofs[0].missingTokens.includes("completed_at"));
  });
});

test("db guard retains new composite index proof without treating adjacent unchanged indexes as modified", async () => {
  await withRepository(async (root) => {
    const schema = "server/internal/data/model/schema/item.go";
    await write(root, schema, 'package schema\nfunc (Item) Indexes() []ent.Index { return []ent.Index{index.Fields("name").Unique(), index.Fields("state", "owner")} }\n');
    commitAll(root, "index baseline");
    await write(root, schema, 'package schema\nfunc (Item) Indexes() []ent.Index { return []ent.Index{index.Fields("name").Unique(), index.Fields("state", "owner"), index.Fields("source_type", "source_id")} }\n');
    const migration = "server/internal/data/model/migrate/20260102000000_migrate.sql";
    await write(root, migration, "CREATE INDEX item_source ON items (source_type, source_id);\n");
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");
    assert.equal(evaluateDbGuard({root,range:"HEAD...HEAD"}).ok, true);
    await write(root, schema, 'package schema\nfunc (Item) Indexes() []ent.Index { return []ent.Index{index.Fields("name"), index.Fields("state", "owner"), index.Fields("source_type", "source_id")} }\n');
    const changed = evaluateDbGuard({root,range:"HEAD...HEAD"});
    assert.equal(changed.ok,false);
    assert(changed.proofs[0].missingTokens.includes("name"), "a real uniqueness change still requires DDL");
  });
});

test("db guard proves an uncommitted new schema across CREATE and additive migrations without accepting missing DDL", async () => {
  await withRepository(async (root) => {
    await write(root, "server/internal/data/model/schema/payment_choice.go", [
      "package schema",
      "type PaymentChoice struct { ent.Schema }",
      'func (PaymentChoice) Fields() []ent.Field { return []ent.Field{field.String("name"),field.String("label")} }',
      "",
    ].join("\n"));
    const createPath = "server/internal/data/model/migrate/20260102000000_choices.sql";
    const alterPath = "server/internal/data/model/migrate/20260103000000_choice_label.sql";
    await write(root, createPath, "CREATE TABLE payment_choices (id bigint, name text);\n");
    await write(root, alterPath, "ALTER TABLE payment_choices ADD COLUMN label text;\n");
    await write(root, "server/internal/data/model/migrate/atlas.sum", "h1:next\n");
    const valid = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(valid.ok, true, JSON.stringify(valid));
    for (const sql of [
      "UPDATE payment_choices SET label = name;\n",
      "ALTER TABLE other_choices ADD COLUMN label text;\n",
      "-- ALTER TABLE payment_choices ADD COLUMN label text;\n",
    ]) {
      await write(root, alterPath, sql);
      const invalid = evaluateDbGuard({ root, range: "HEAD...HEAD" });
      assert.equal(invalid.ok, false, sql);
      assert.equal(invalid.reason, "schema-migration-proof-missing");
      assert.equal(invalid.proofs.some((proof) => proof.missingTokens.includes("label")), true);
    }
    await write(root, createPath, "ALTER TABLE payment_choices ADD COLUMN name text;\n");
    await write(root, alterPath, "ALTER TABLE payment_choices ADD COLUMN label text;\n");
    const missingCreate = evaluateDbGuard({ root, range: "HEAD...HEAD" });
    assert.equal(missingCreate.ok, false);
    assert.equal(missingCreate.reason, "schema-migration-proof-missing");
  });
});
