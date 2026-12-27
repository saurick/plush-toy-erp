import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  findForbiddenFiles,
  validateDeploymentPackage,
} from "./deployment-package-lint.mjs";

function copyDeploymentFixture(root, targetPackage) {
  const source = path.join(process.cwd(), "deployments/yoyoosun");
  const forbidden = new Set(findForbiddenFiles(source));
  fs.cpSync(source, targetPackage, {
    recursive: true,
    filter: (file) => !forbidden.has(path.relative(source, file)),
  });
  for (const relativePath of [
    "server/deploy/compose/prod/compose.yml",
    "server/deploy/compose/prod/.env.example",
    "scripts/deploy/production-env-contract.json",
    ...[
      "production-preflight.sh",
      "collect-evidence.sh",
      "collect-evidence.mjs",
      "run-smoke.sh",
      "run-smoke-support.mjs",
      "run-backup-restore-rehearsal.sh",
      "verify-backup-restore.sh",
    ].map((name) => `scripts/deploy/${name}`),
  ]) {
    const destination = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(process.cwd(), relativePath), destination);
  }
}

function composeFixture(t, relativePath, content) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-compose-content-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);
  const file = path.join(targetPackage, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return () =>
    validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" });
}

test("yoyoosun deployment package passes lint", () => {
  const result = validateDeploymentPackage({ customer: "yoyoosun" });

  assert.equal(result.customer, "yoyoosun");
  assert(result.checkedFiles >= result.requiredFiles);
});

test("deployment package lint requires shared Compose and execution sources", async (t) => {
  for (const relativePath of [
    "server/deploy/compose/prod/compose.yml",
    "scripts/deploy/production-env-contract.json",
    "scripts/deploy/production-preflight.sh",
    "scripts/deploy/run-smoke-support.mjs",
    "scripts/deploy/collect-evidence.mjs",
    "scripts/deploy/run-backup-restore-rehearsal.sh",
  ]) {
    await t.test(relativePath, (t) => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "deploy-shared-source-"),
      );
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      copyDeploymentFixture(root, path.join(root, "deployments/yoyoosun"));
      fs.unlinkSync(path.join(root, relativePath));
      assert.throws(
        () =>
          validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
        {
          message: `deployment package lint failed:\n- Missing shared deployment source: ${relativePath}`,
        },
      );
    });
  }
});

test("deployment package lint rejects duplicated configuration and execution sources", async (t) => {
  for (const relativePath of [
    "env/server.config.example.yaml",
    "env/web.config.example.json",
    "scripts/run-smoke.sh",
    "scripts/collect-evidence.sh",
    "scripts/run-backup-restore-rehearsal.sh",
  ]) {
    await t.test(relativePath, (t) => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "deploy-duplicate-source-"),
      );
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      const targetPackage = path.join(root, "deployments/yoyoosun");
      copyDeploymentFixture(root, targetPackage);
      const duplicate = path.join(targetPackage, relativePath);
      fs.mkdirSync(path.dirname(duplicate), { recursive: true });
      fs.writeFileSync(duplicate, "# duplicate deployment source\n");
      assert.throws(
        () =>
          validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
        /must not duplicate shared deployment sources/,
      );
    });
  }
});

test("deployment package lint rejects complete Compose copies regardless of filename", async (t) => {
  const canonical = fs.readFileSync(
    "server/deploy/compose/prod/compose.yml",
    "utf8",
  );
  for (const relativePath of [
    "compose/docker-compose.example.yml",
    "compose/customer-stack.data",
    "env/renamed-stack.yaml",
    "env/customer-stack.conf",
    "env/customer-stack",
    "operations/nested/customer-stack.data",
    "customer-stack.txt",
  ]) {
    await t.test(relativePath, (t) => {
      const validate = composeFixture(t, relativePath, canonical);
      assert.throws(validate, /must not define image/);
    });
  }
  await t.test("JSON service definitions", (t) => {
    const validate = composeFixture(
      t,
      "compose/renamed-stack.json",
      JSON.stringify({
        services: {
          postgres: { image: "postgres:18.6" },
          jaeger: { image: "jaeger:fixed" },
          "app-server": { image: "server:fixed" },
          "web-desktop": { image: "web:fixed" },
        },
      }),
    );
    assert.throws(validate, /must not define image/);
  });
  await t.test("flow mapping with merged image anchor", (t) => {
    const validate = composeFixture(
      t,
      "compose/renamed-anchor.yml",
      `
x-runtime: &runtime {image: 'server:fixed'}
services: {app-server: {<<: *runtime, environment: {MODE: prod}}}
`,
    );
    assert.throws(validate, /app-server must not define image/);
  });
  await t.test("merged root mapping", (t) => {
    assert.throws(
      composeFixture(
        t,
        "operations/customer-stack",
        "x-root: &root {services: {app-server: {image: 'server:fixed'}}}\n<<: *root\n",
      ),
      /app-server must not define image/,
    );
  });
  await t.test("binary-tagged service and image keys", (t) => {
    assert.throws(
      composeFixture(
        t,
        "env/customer-stack.conf",
        "!!binary c2VydmljZXM=:\n  app-server:\n    !!binary aW1hZ2U=: server:fixed\n",
      ),
      /app-server must not define image/,
    );
  });
});

const COMPOSE_METADATA_TYPES = [
  ["binary", "!!binary SGVsbG8="],
  ["timestamp", "!!timestamp 2026-10-17T00:00:00Z"],
  ["set", "!!set {one: null}"],
  ["ordered mapping", "!!omap [{one: two}]"],
  ["pairs", "!!pairs [{one: two}]"],
  ["custom extension tag", "!customer resource-settings"],
];

test("deployment package lint does not skip complete Compose with typed metadata", async (t) => {
  const canonical = fs.readFileSync(
    "server/deploy/compose/prod/compose.yml",
    "utf8",
  );
  for (const [label, metadata] of COMPOSE_METADATA_TYPES) {
    await t.test(label, (t) => {
      assert.throws(
        composeFixture(
          t,
          "compose/customer-stack.data",
          `x-customer-metadata: ${metadata}\n${canonical}`,
        ),
        /must not define image/,
      );
    });
  }
});

test("deployment package lint accepts necessary overrides by content", async (t) => {
  await t.test(
    "existing logging template under the former override filename",
    (t) => {
      const logging = fs.readFileSync(
        "config/private-deployment-template/reference-customer.override.example.yml",
        "utf8",
      );
      const validate = composeFixture(
        t,
        "compose/docker-compose.override.example.yml",
        logging,
      );
      assert.doesNotThrow(validate);
    },
  );
  await t.test(
    "resource and environment changes with Compose reset and override tags",
    (t) => {
      const validate = composeFixture(
        t,
        "compose/customer-settings.yml",
        `
name: customer-instance
services:
  app-server:
    mem_limit: 3g
    environment: !override
      NOTE: 'image: documentation text, not a service definition'
    ports: !reset []
    volumes: !override ['./customer-config:/etc/customer:ro']
networks:
  default:
    ipam:
      config: [{subnet: '10.254.244.0/28'}]
`,
      );
      assert.doesNotThrow(validate);
    },
  );
  await t.test("JSON override", (t) => {
    const validate = composeFixture(
      t,
      "compose/customer-settings.json",
      JSON.stringify({
        services: {
          "app-server": {
            mem_limit: "3g",
            environment: { NOTE: "image and build are ordinary text here" },
          },
        },
      }),
    );
    assert.doesNotThrow(validate);
  });
  await t.test("ordinary Compose directory documentation", (t) => {
    const validate = composeFixture(
      t,
      "compose/README.md",
      "# Deployment notes\n\n```yaml\nservices: {app-server: {image: 'example:fixed'}}\n```\n",
    );
    assert.doesNotThrow(validate);
  });
  await t.test("override with binary environment data", (t) => {
    assert.doesNotThrow(
      composeFixture(
        t,
        "env/customer-settings.conf",
        "services:\n  app-server:\n    environment:\n      NOTE: !!binary SGVsbG8=\n",
      ),
    );
  });
  for (const [label, metadata] of COMPOSE_METADATA_TYPES) {
    await t.test(`override with ${label}`, (t) => {
      assert.doesNotThrow(
        composeFixture(
          t,
          "compose/customer-settings.yaml",
          `x-customer-metadata: ${metadata}\nservices: {app-server: {mem_limit: 3g}}\n`,
        ),
      );
    });
  }
  for (const relativePath of [
    "evidence/recorded-stack.yaml",
    "reports/recorded-stack.conf",
  ]) {
    await t.test(`recorded configuration in ${relativePath}`, (t) => {
      assert.doesNotThrow(
        composeFixture(
          t,
          relativePath,
          "services: {app-server: {image: 'recorded:fixed'}}\n",
        ),
      );
    });
  }
});

test("deployment package lint rejects alternate service definitions and imports", async (t) => {
  for (const [label, source, message] of [
    [
      "local build",
      "services: {app-server: {build: .}}",
      /must not define build/,
    ],
    [
      "external service extension",
      "services: {app-server: {extends: {file: other.yml, service: app-server}}}",
      /must not define extends/,
    ],
    [
      "provider service",
      "services: {app-server: {provider: {type: review-synthetic-provider}}}",
      /must not define provider/,
    ],
    [
      "merged provider service",
      "x-provider: &provider {provider: {type: review-synthetic-provider}}\nservices: {app-server: {<<: *provider}}\n",
      /must not define provider/,
    ],
    [
      "complete provider deployment",
      "services:\n" +
        ["attachment-store", "postgres", "jaeger", "app-server", "web-desktop"]
          .map(
            (name) =>
              `  ${name}: {provider: {type: review-synthetic-provider}}\n`,
          )
          .join(""),
      /must not define provider/,
    ],
    [
      "included deployment",
      "include: [other.yml]",
      /must not include another deployment definition/,
    ],
    [
      "unknown service",
      "services: {alternate-server: {logging: {driver: local}}}",
      /must only override services declared/,
    ],
    [
      "invalid services shape",
      "services: [app-server]",
      /services must be an override mapping/,
    ],
  ]) {
    await t.test(label, (t) => {
      assert.throws(
        composeFixture(t, "compose/customer-settings.yml", source),
        message,
      );
    });
  }
});

test("deployment package lint rejects malformed overrides without exposing YAML values", async (t) => {
  for (const [relativePath, source] of [
    [
      "compose/customer-settings.yml",
      "services:\n  app-server:\n    environment: [DO_NOT_PRINT_THIS_VALUE\n",
    ],
    [
      "compose/customer-settings.yml",
      "services:\n  app-server: {}\n  app-server: {image: DO_NOT_PRINT_THIS_VALUE}\n",
    ],
    [
      "compose/customer-settings.data",
      "x-metadata: [DO_NOT_PRINT_THIS_VALUE\nservices: {app-server: {image: 'server:fixed'}}\n",
    ],
    [
      "env/customer-settings.conf",
      "x-metadata: *DO_NOT_PRINT_THIS_VALUE\nservices: {app-server: {image: 'server:fixed'}}\n",
    ],
    [
      "operations/customer-settings",
      "x-metadata: first\nx-metadata: DO_NOT_PRINT_THIS_VALUE\nservices: {app-server: {mem_limit: 3g}}\n",
    ],
  ]) {
    await t.test(`invalid YAML in ${relativePath}`, (t) => {
      assert.throws(composeFixture(t, relativePath, source), (error) => {
        assert.match(
          error.message,
          /must contain valid Compose YAML\/JSON at line/,
        );
        assert.doesNotMatch(error.message, /DO_NOT_PRINT_THIS_VALUE/);
        return true;
      });
    });
  }
});

test("deployment package lint retains rollback decisions, execution and data recovery coverage", async (t) => {
  for (const heading of ["## 回滚检查", "## 代码回滚", "## 数据库与附件恢复"]) {
    await t.test(heading, (t) => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "deploy-rollback-coverage-"),
      );
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      const targetPackage = path.join(root, "deployments/yoyoosun");
      copyDeploymentFixture(root, targetPackage);
      const runbook = path.join(targetPackage, "runbooks/03-rollback.md");
      fs.writeFileSync(
        runbook,
        fs.readFileSync(runbook, "utf8").replace(heading, "## 检查"),
      );
      assert.throws(
        () =>
          validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
        {
          message: `deployment package lint failed:\n- runbooks/03-rollback.md missing ${heading}`,
        },
      );
    });
  }
});

test("deployment package lint retains inspection coverage after checklist consolidation", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-inspection-lint-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);
  const runbook = path.join(targetPackage, "runbooks/08-daily-ops.md");
  fs.writeFileSync(
    runbook,
    fs.readFileSync(runbook, "utf8").replace("## 每周", "## 检查"),
  );
  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /runbooks\/08-daily-ops\.md missing ## 每周/,
  );
});

test("deployment package lint keeps the 200 MiB attachment upload envelope", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-attachment-limit-lint-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const configPath = path.join(targetPackage, "compose/nginx.example.conf");
  const config = fs
    .readFileSync(configPath, "utf8")
    .replace("client_max_body_size 300m;", "client_max_body_size 150m;");
  assert.notEqual(config, fs.readFileSync(configPath, "utf8"));
  fs.writeFileSync(configPath, config);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /must allow the 200 MiB attachment upload envelope/,
  );
});

test("deployment package lint keeps the temporary root redirect", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-domain-lint-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const configPath = path.join(targetPackage, "compose/nginx.example.conf");
  const config = fs
    .readFileSync(configPath, "utf8")
    .replace(
      "return 302 https://erp.yoyoosun.net$request_uri;",
      "return 301 https://erp.yoyoosun.net$request_uri;",
    );
  fs.writeFileSync(configPath, config);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /root domain must temporarily redirect to erp with 302/,
  );
});

test("deployment package lint rejects restoring the retired admin route", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-admin-lint-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const configPath = path.join(targetPackage, "compose/nginx.example.conf");
  fs.appendFileSync(
    configPath,
    "\nserver { listen 80; server_name admin.yoyoosun.net; }\n",
  );

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /must not restore the retired admin route/,
  );
});

test("deployment package lint rejects enabled business data clear", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-debug-clear-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const envPath = path.join(targetPackage, "env/.env.example");
  const env = fs
    .readFileSync(envPath, "utf8")
    .replace(
      "ERP_DEBUG_BUSINESS_CLEAR_ENABLED=false",
      "ERP_DEBUG_BUSINESS_CLEAR_ENABLED=true",
    );
  fs.writeFileSync(envPath, env);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /env\/.env\.example must disable ERP_DEBUG_BUSINESS_CLEAR_ENABLED/,
  );
});

test("deployment package lint rejects runtime env files and raw customer files", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-package-lint-"));
  fs.mkdirSync(path.join(root, "deployments/yoyoosun"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "deployments/yoyoosun/.env"),
    "APP_JWT_SECRET=real-secret\n",
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "deployments/yoyoosun/customer.xlsx"), "");
  fs.writeFileSync(path.join(root, "deployments/yoyoosun/backup.env"), "");
  fs.symlinkSync(".env", path.join(root, "deployments/yoyoosun/linked.yaml"));

  const forbidden = findForbiddenFiles(
    path.join(root, "deployments/yoyoosun"),
  ).sort();

  assert.deepEqual(forbidden, [".env", "backup.env", "customer.xlsx", "linked.yaml"]);
});

test("deployment package lint rejects release evidence template missing backup id", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-template-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const templatePath = path.join(
    targetPackage,
    "evidence/releases/release-evidence-template.md",
  );
  const template = fs
    .readFileSync(templatePath, "utf8")
    .replace("| backupId |  |\n", "");
  fs.writeFileSync(templatePath, template);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /release evidence template basic info missing backupId/,
  );
});

test("deployment package lint rejects backup evidence template missing hash", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-backup-template-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const templatePath = path.join(
    targetPackage,
    "evidence/backups/backup-evidence-template.md",
  );
  const template = fs
    .readFileSync(templatePath, "utf8")
    .replace("| databaseBackupHash |  |\n", "");
  fs.writeFileSync(templatePath, template);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /backup evidence template missing databaseBackupHash/,
  );
});

test("deployment package lint rejects migration evidence template missing pending files", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-migration-template-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const templatePath = path.join(
    targetPackage,
    "evidence/migrations/migration-evidence-template.md",
  );
  const template = fs
    .readFileSync(templatePath, "utf8")
    .replace("| pendingFiles |  |\n", "")
    .replace("Pending Files: 待填写，发布后必须为 0\n", "");
  fs.writeFileSync(templatePath, template);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /migration evidence template missing pendingFiles/,
  );
});

test("deployment package lint rejects release signoff template missing conclusion", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-signoff-template-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const templatePath = path.join(
    targetPackage,
    "evidence/releases/release-signoff-checklist-template.md",
  );
  const template = fs
    .readFileSync(templatePath, "utf8")
    .replace(
      "| releaseConclusion | 待填写，可选 `customer-trial-approved` / `internal-only` / `rollback-or-forward-fix` |\n",
      "",
    );
  fs.writeFileSync(templatePath, template);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /release signoff template missing releaseConclusion/,
  );
});

test("deployment package lint rejects rollback forward-fix template missing runbook", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-rollback-template-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const templatePath = path.join(
    targetPackage,
    "evidence/releases/rollback-forward-fix-plan-template.md",
  );
  const template = fs
    .readFileSync(templatePath, "utf8")
    .replace(
      "| rollbackRunbook | `deployments/yoyoosun/runbooks/03-rollback.md` |\n",
      "",
    );
  fs.writeFileSync(templatePath, template);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /rollback forward-fix template missing rollbackRunbook/,
  );
});

test("deployment package lint rejects smoke report example summary mismatch", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-smoke-example-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const examplePath = path.join(
    targetPackage,
    "evidence/smoke/smoke-test-report.example.json",
  );
  const report = JSON.parse(fs.readFileSync(examplePath, "utf8"));
  report.summary.total = report.checks.length + 1;
  fs.writeFileSync(examplePath, `${JSON.stringify(report, null, 2)}\n`);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /smoke test report example summary\.total must match checks length/,
  );
});

test("deployment package lint rejects smoke report example URL target without httpCode", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-smoke-example-http-code-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const examplePath = path.join(
    targetPackage,
    "evidence/smoke/smoke-test-report.example.json",
  );
  const report = JSON.parse(fs.readFileSync(examplePath, "utf8"));
  delete report.checks[0].httpCode;
  fs.writeFileSync(examplePath, `${JSON.stringify(report, null, 2)}\n`);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /smoke test report example checks\[0\]\.httpCode must be a 100-599 HTTP status for URL targets/,
  );
});

test("deployment package lint rejects smoke report example without endpoint alias", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-smoke-example-endpoint-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const examplePath = path.join(
    targetPackage,
    "evidence/smoke/smoke-test-report.example.json",
  );
  const report = JSON.parse(fs.readFileSync(examplePath, "utf8"));
  delete report.endpointAlias;
  fs.writeFileSync(examplePath, `${JSON.stringify(report, null, 2)}\n`);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /smoke test report example missing endpointAlias/,
  );
});

test("deployment package lint rejects smoke report example credentialed URL", () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "deploy-package-smoke-example-credential-lint-"),
  );
  const targetPackage = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, targetPackage);

  const examplePath = path.join(
    targetPackage,
    "evidence/smoke/smoke-test-report.example.json",
  );
  const report = JSON.parse(fs.readFileSync(examplePath, "utf8"));
  report.endpointAlias = "https://deploy:secret@erp.example.invalid";
  report.checks[0].target = "https://deploy:secret@erp.example.invalid/healthz";
  fs.writeFileSync(examplePath, `${JSON.stringify(report, null, 2)}\n`);

  assert.throws(
    () => validateDeploymentPackage({ repoRoot: root, customer: "yoyoosun" }),
    /smoke test report example endpointAlias must not contain URL credentials|smoke test report example checks\[0\]\.target must not contain URL credentials/,
  );
});

test("both env examples enforce base, managed storage and SMS requirements", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-env-contract-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const customer = path.join(root, "deployments/yoyoosun");
  copyDeploymentFixture(root, customer);
  const validate = () => validateDeploymentPackage({ repoRoot: root });
  const env = path.join(customer, "env/.env.example");
  const original = fs.readFileSync(env, "utf8");
  for (const key of ["POSTGRES_IMAGE", "ATTACHMENT_STORAGE_MODE", "ATTACHMENT_S3_ENDPOINT", "ATTACHMENT_RAID_MOUNT", "APP_AUTH_SMS_ALIYUN_TEMPLATE_CODE"]) {
    fs.writeFileSync(env, original.replace("\n" + key + "=", "\n# " + key + "="));
    assert.throws(validate, new RegExp("missing " + key, "u"));
  }
  fs.writeFileSync(env, original + "\nTRACE_RATIO=1\n");
  assert.throws(validate, /duplicate TRACE_RATIO/u);
  const external = original.replace("ATTACHMENT_STORAGE_MODE=managed", "ATTACHMENT_STORAGE_MODE=external");
  fs.writeFileSync(env, external);
  assert.throws(validate, /inconsistent COMPOSE_PROFILES/u);
  fs.writeFileSync(env, external
    .replace("COMPOSE_PROFILES=attachment-local", "COMPOSE_PROFILES=")
    .replace(/^ATTACHMENT_RAID_MOUNT=.*$/mu, "")
    .replace("APP_AUTH_SMS_MODE=provider", "APP_AUTH_SMS_MODE=disabled")
    .replace(/^APP_AUTH_SMS_ALIYUN_TEMPLATE_CODE=.*$/mu, ""));
  assert.doesNotThrow(validate);
  const common = path.join(root, "server/deploy/compose/prod/.env.example");
  for (const file of [common, env]) {
    const source = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, source.replace(/^ATTACHMENT_ADMIN_PASSWORD=.*$/mu, "ATTACHMENT_ADMIN_PASSWORD=fixture-private"));
    assert.throws(validate, (error) =>
      /placeholder for ATTACHMENT_ADMIN_PASSWORD/u.test(error.message) &&
      !error.message.includes("fixture-private"));
    fs.writeFileSync(file, source);
  }
  fs.writeFileSync(common, fs.readFileSync(common, "utf8").replace(/^JAEGER_BIND_ADDR=.*$/mu, ""));
  assert.throws(validate, /missing JAEGER_BIND_ADDR/u);
});
