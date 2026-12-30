import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  PROFILE_REQUIRED_EXECUTABLES,
  PROFILE_REQUIRED_FILES,
} from "../qa/gate-profiles.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

function git(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function commit(root, message) {
  git(root, ["add", "-A"]);
  git(root, [
    "-c",
    "user.name=Hook Test",
    "-c",
    "user.email=hook@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    message,
  ]);
}

function installHookFixture(root) {
  const executables = new Set(PROFILE_REQUIRED_EXECUTABLES.fast);
  for (const file of PROFILE_REQUIRED_FILES.fast) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(
      target,
      file === "web/package.json"
        ? '{"scripts":{"test":"node --test"}}\n'
        : executables.has(file)
          ? "#!/usr/bin/env bash\nset -euo pipefail\nexit 0\n"
          : "fixture\n",
      "utf8",
    );
    if (executables.has(file)) chmodSync(target, 0o755);
  }
  mkdirSync(path.join(root, "scripts/git-hooks"), { recursive: true });
  mkdirSync(path.join(root, "scripts/qa"), { recursive: true });
  for (const file of [
    "scripts/git-hooks/pre-commit.sh",
    "scripts/qa/gate-profiles.mjs",
    "scripts/qa/lib/node-test-process.mjs",
    "scripts/qa/mobile-long-list-scenarios.mjs",
    "scripts/qa/lib/diagram-gate.mjs",
    "scripts/qa/lib/scene-mapping-gate.mjs",
    "scripts/qa/run-test-gate.mjs",
    "scripts/qa/verify-go-test-json.mjs",
    "scripts/qa/verify-node-test-summary.mjs",
    "scripts/qa/lib/business-rule-catalog.mjs",
    "scripts/qa/native/node-test-guard.c",
    "scripts/qa/native/node-test-bootstrap.cjs",
    "scripts/lib/rpc-contract-review.mjs",
  ]) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    copyFileSync(path.join(ROOT, file), path.join(root, file));
  }
  writeFileSync(path.join(root, 'scripts/gen-public-contracts.mjs'), `import fs from 'node:fs';
const source = 'server/internal/service/contract_fixture.go';
const generated = 'server/docs/contract_fixture.md';
if (fs.existsSync(source) && fs.readFileSync(source, 'utf8') !== fs.readFileSync(generated, 'utf8')) {
  console.error('fixture RPC contracts are not synchronized'); process.exitCode = 1;
}
`);
  writeFileSync(path.join(root, 'scripts/qa/public-contract-consumers.mjs'), 'process.exitCode = 0\n');
  mkdirSync(path.join(root, 'scripts/docs'), { recursive: true });
  writeFileSync(path.join(root, 'scripts/docs/check-document-sync.mjs'), `import fs from 'node:fs'
if (process.argv[2] !== '--index') process.exit(2)
if (fs.existsSync('guide.md') && fs.readFileSync('guide.md', 'utf8') === 'outdated') {
  console.error('fixture document drift')
  process.exit(1)
}
`);
  chmodSync(path.join(root, "scripts/git-hooks/pre-commit.sh"), 0o755);
  for (const name of ["error-code-sync.sh", "error-codes.sh"]) {
    const target = path.join(root, "scripts/qa", name);
    writeFileSync(
      target,
      "#!/usr/bin/env bash\nset -euo pipefail\nexit 0\n",
      "utf8",
    );
    chmodSync(target, 0o755);
  }
  const secrets = path.join(root, "scripts/qa/secrets.sh");
  writeFileSync(
    secrets,
    "#!/usr/bin/env bash\nset -euo pipefail\nif git show :payload.txt 2>/dev/null | grep -q FORBIDDEN_TEST_SECRET; then\n  echo '[fixture] staged secret detected'\n  exit 1\nfi\n",
    "utf8",
  );
  chmodSync(secrets, 0o755);
  for (const name of [
    "shfmt.sh",
    "go-vet.sh",
    "golangci-lint.sh",
    "yamllint.sh",
  ]) {
    const target = path.join(root, "scripts/qa", name);
    writeFileSync(
      target,
      "#!/usr/bin/env bash\nset -euo pipefail\nexit 0\n",
      "utf8",
    );
    chmodSync(target, 0o755);
  }
  const shellcheck = path.join(root, "scripts/qa/shellcheck.sh");
  writeFileSync(
    shellcheck,
    '#!/usr/bin/env bash\nset -euo pipefail\nfor file in "$@"; do bash -n "$file"; done\n',
    "utf8",
  );
  chmodSync(shellcheck, 0o755);
}

function installDbModelFixture(root) {
  const schema = path.join(root, "server/internal/data/model/schema/item.go");
  const migration = path.join(
    root,
    "server/internal/data/model/migrate/20260101000000_migrate.sql",
  );
  const atlasSum = path.join(
    root,
    "server/internal/data/model/migrate/atlas.sum",
  );
  mkdirSync(path.dirname(schema), { recursive: true });
  mkdirSync(path.dirname(migration), { recursive: true });
  writeFileSync(
    schema,
    "package schema\n\nfunc (Item) Fields() []ent.Field { return nil }\n",
    "utf8",
  );
  writeFileSync(migration, "CREATE TABLE items (id bigint);\n", "utf8");
  writeFileSync(atlasSum, "h1:base\n", "utf8");
}

function installDbGuardFixture(root) {
  for (const file of [
    "scripts/qa/db-guard.sh",
    "scripts/qa/db-guard.mjs",
    "scripts/qa/lib/git-range.mjs",
  ]) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(ROOT, file), target);
  }
  chmodSync(path.join(root, "scripts/qa/db-guard.sh"), 0o755);
  installDbModelFixture(root);
}

test("pre-commit lints indexed Web tests and preserves both index and unstaged content", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-web-lint-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  installHookFixture(root);
  writeFileSync(path.join(root, ".gitignore"), "web/node_modules\n");
  writeFileSync(path.join(root, "web/package.json"), '{"type":"module","scripts":{"test":"node --test"}}\n');
  for (const file of [
    "web/eslint.config.js",
    "web/scripts/explicitNavigationRule.mjs",
    "web/src/common/components/diagram/diagramConnections.mjs",
  ]) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(ROOT, file), target);
  }
  symlinkSync(path.join(ROOT, "web/node_modules"), path.join(root, "web/node_modules"));
  mkdirSync(path.join(root, "web/src"), { recursive: true });
  const relative = "web/src/indexed.test.mjs";
  const file = path.join(root, relative);
  const valid = "export const value = 1\n";
  const invalid = "export const value = (\n";
  writeFileSync(file, valid);
  commit(root, "base");

  writeFileSync(file, invalid);
  git(root, ["add", relative]);
  writeFileSync(file, valid);
  const run = () => spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8" });
  const rejected = run();
  assert.notEqual(rejected.status, 0, rejected.stderr || rejected.stdout);
  assert.match(`${rejected.stdout}\n${rejected.stderr}`, /Parsing error/u);
  assert.equal(git(root, ["show", `:${relative}`]), invalid.trim());
  assert.equal(readFileSync(file, "utf8"), valid);

  writeFileSync(file, "export const value = 2\n");
  git(root, ["add", relative]);
  writeFileSync(file, invalid);
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr || passed.stdout);
  assert.equal(git(root, ["show", `:${relative}`]), "export const value = 2");
  assert.equal(readFileSync(file, "utf8"), invalid);
});

test("pre-commit runs the selected phone list scenarios against indexed content", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-phone-list-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  installHookFixture(root);
  writeFileSync(path.join(root, ".gitignore"), "web/node_modules\n");
  const phoneList = "web/src/erp/mobile/mobileProgress.css";
  const desktopList = "web/src/desktop/list.css";
  for (const file of [phoneList, desktopList, "web/node_modules/playwright/cli.js"]) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), "/* base */\n");
  }
  mkdirSync(path.join(root, "web/scripts"), { recursive: true });
  writeFileSync(path.join(root, "scripts/dev-ports.mjs"), 'console.log("19269")\n');
  writeFileSync(path.join(root, "web/scripts/styleL1.mjs"), `
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
assert.equal(process.env.STYLE_L1_BASE_URL, '')
assert.equal(process.env.STYLE_L1_START_AT, '')
assert.equal(process.env.STYLE_L1_BROWSER, 'chromium')
assert.equal(process.env.STYLE_L1_PORT, '19269')
assert.equal(process.env.STYLE_L1_SCENARIOS, 'mobile-progress-boss-continuation,mobile-progress-pmc-continuation,mobile-progress-top-search,mobile-management-progress-views,mobile-delivery-board,unified-role-progress-mobile')
const content = readFileSync('src/erp/mobile/mobileProgress.css', 'utf8')
console.log('fixture browser candidate: ' + content.trim())
if (content.includes('regression')) process.exitCode = 42
`);
  commit(root, "base");
  const run = () => spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, STYLE_L1_BASE_URL: "http://unrelated.invalid", STYLE_L1_START_AT: "unrelated" },
  });

  writeFileSync(path.join(root, desktopList), "/* desktop edit */\n");
  git(root, ["add", desktopList]);
  const desktop = run();
  assert.equal(desktop.status, 0, desktop.stderr || desktop.stdout);
  assert.doesNotMatch(desktop.stdout, /浏览器检查暂存手机长列表/u);

  writeFileSync(path.join(root, phoneList), "/* regression */\n");
  git(root, ["add", phoneList]);
  writeFileSync(path.join(root, phoneList), "/* fixed */\n");
  const rejected = run();
  assert.equal(rejected.status, 42, rejected.stderr || rejected.stdout);
  assert.match(rejected.stdout, /fixture browser candidate: \/\* regression \*\//u);
  assert.equal(git(root, ["show", `:${phoneList}`]), "/* regression */");

  git(root, ["add", phoneList]);
  writeFileSync(path.join(root, phoneList), "/* newer local edit */\n");
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr || passed.stdout);
  assert.match(passed.stdout, /fixture browser candidate: \/\* fixed \*\//u);
});

test("pre-commit requires a browser scenario for a new continuation and rejects desktop paging in mobile source", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-new-phone-list-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  installHookFixture(root);
  commit(root, "base");
  const run = () => spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8" });
  const relative = "web/src/erp/mobile/components/NewPhoneList.jsx";
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "import More from '@/common/components/navigation/MobileListContinuation.jsx'\nexport default () => <More />\n");
  git(root, ["add", relative]);
  const unmapped = run();
  assert.notEqual(unmapped.status, 0);
  assert.match(unmapped.stderr, /请登记该列表的浏览器回归场景/u);

  writeFileSync(file, "export default () => <AppPagination />\n");
  git(root, ["add", relative]);
  const pager = run();
  assert.notEqual(pager.status, 0);
  assert.match(pager.stderr, /使用了桌面分页组件/u);
});

test("pre-commit 只按暂存的生成文档判定漂移，未暂存修正不能掩盖旧正文", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-docs-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  installHookFixture(root);
  const guide = path.join(root, "guide.md");
  writeFileSync(guide, "original");
  commit(root, "base");
  writeFileSync(guide, "outdated");
  git(root, ["add", "guide.md"]);
  writeFileSync(guide, "corrected");
  const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /fixture document drift/u);
  assert.equal(git(root, ["show", ":guide.md"]), "outdated");
  assert.equal(readFileSync(guide, "utf8"), "corrected");
});

test("pre-commit is check-only and preserves partial staging", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-"));
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    writeFileSync(path.join(root, "partial.txt"), "base\n", "utf8");
    commit(root, "base");

    writeFileSync(path.join(root, "partial.txt"), "staged\n", "utf8");
    git(root, ["add", "partial.txt"]);
    writeFileSync(path.join(root, "partial.txt"), "staged\nunstaged\n", "utf8");
    const indexBefore = git(root, ["show", ":partial.txt"]);

    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(git(root, ["show", ":partial.txt"]), indexBefore);
    assert.equal(
      readFileSync(path.join(root, "partial.txt"), "utf8"),
      "staged\nunstaged\n",
    );
    assert.match(git(root, ["diff", "--name-only"]), /partial\.txt/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit keeps a relative commit index bound after entering its snapshot", () => {
  const root = mkdtempSync(
    path.join(os.tmpdir(), "plush-pre-commit-index-env-"),
  );
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    writeFileSync(path.join(root, "base.txt"), "base\n", "utf8");
    commit(root, "base");

    writeFileSync(path.join(root, "payload.txt"), "staged\n", "utf8");
    git(root, ["add", "payload.txt"]);
    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GIT_INDEX_FILE: ".git/index" },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(git(root, ["show", ":payload.txt"]), "staged");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit skips fully deleted Go packages but still checks surviving packages", () => {
  const root = mkdtempSync(
    path.join(os.tmpdir(), "plush-pre-commit-go-delete-"),
  );
  const capture = path.join(root, "go-vet-targets.txt");
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    mkdirSync(path.join(root, "server/retired"), { recursive: true });
    mkdirSync(path.join(root, "server/kept"), { recursive: true });
    writeFileSync(
      path.join(root, "server/retired/retired.go"),
      "package retired\n",
      "utf8",
    );
    writeFileSync(
      path.join(root, "server/kept/removed.go"),
      "package kept\n",
      "utf8",
    );
    writeFileSync(
      path.join(root, "server/kept/surviving.go"),
      "package kept\n",
      "utf8",
    );
    const goVet = path.join(root, "scripts/qa/go-vet.sh");
    writeFileSync(
      goVet,
      `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$@" > "$HOOK_GO_VET_CAPTURE"
for target in "$@"; do
  [[ -d "server/\${target#./}" ]] || exit 42
done
`,
      "utf8",
    );
    chmodSync(goVet, 0o755);
    commit(root, "base");

    rmSync(path.join(root, "server/retired"), { recursive: true });
    rmSync(path.join(root, "server/kept/removed.go"));
    git(root, ["add", "-A"]);

    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, HOOK_GO_VET_CAPTURE: capture },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(readFileSync(capture, "utf8"), "./kept\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit requires staged schema, migration, and atlas.sum as one change", () => {
  const root = mkdtempSync(
    path.join(os.tmpdir(), "plush-pre-commit-db-guard-"),
  );
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    installDbGuardFixture(root);
    commit(root, "base");
    const hookEnv = { ...process.env, QA_BASE_RANGE: "" };

    const schema = path.join(root, "server/internal/data/model/schema/item.go");
    writeFileSync(
      schema,
      'package schema\n\nfunc (Item) Fields() []ent.Field { return []ent.Field{field.String("name")} }\n',
      "utf8",
    );
    git(root, ["add", "server/internal/data/model/schema/item.go"]);

    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
      env: hookEnv,
    });
    assert.equal(result.status, 1, result.stderr || result.stdout);
    assert.match(result.stderr, /schema\/ent 结构变更但没有新增 migration/u);
    assert.match(
      git(root, ["diff", "--cached", "--name-only"]),
      /schema\/item\.go/u,
    );

    writeFileSync(
      path.join(
        root,
        "server/internal/data/model/migrate/20260102000000_migrate.sql",
      ),
      "ALTER TABLE items ADD COLUMN name text;\n",
      "utf8",
    );
    writeFileSync(
      path.join(root, "server/internal/data/model/migrate/atlas.sum"),
      "h1:next\n",
      "utf8",
    );
    git(root, ["add", "server/internal/data/model"]);

    const completeResult = spawnSync(
      "bash",
      ["scripts/git-hooks/pre-commit.sh"],
      {
        cwd: root,
        encoding: "utf8",
        env: hookEnv,
      },
    );
    assert.equal(
      completeResult.status,
      0,
      completeResult.stderr || completeResult.stdout,
    );
    assert.match(completeResult.stdout, /\[qa:db-guard\] 通过/u);
    assert.match(
      git(root, ["diff", "--cached", "--name-only"]),
      /20260102000000_migrate\.sql/u,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit checks staged script content instead of an unstaged fixup", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-content-"));
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    const target = path.join(root, "scripts/example.sh");
    writeFileSync(target, "#!/usr/bin/env bash\nexit 0\n", "utf8");
    commit(root, "base");

    writeFileSync(target, "#!/usr/bin/env bash\nif then\n", "utf8");
    git(root, ["add", "scripts/example.sh"]);
    writeFileSync(target, "#!/usr/bin/env bash\nexit 0\n", "utf8");

    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0, result.stderr || result.stdout);
    assert.doesNotMatch(result.stdout, /同时含暂存与未暂存改动/u);
    assert.equal(
      git(root, ["show", ":scripts/example.sh"]),
      "#!/usr/bin/env bash\nif then",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit blocks DEV page changes when the indexed governance contract fails", () => {
  const root = mkdtempSync(
    path.join(os.tmpdir(), "plush-pre-commit-dev-page-"),
  );
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    const governanceTest = path.join(
      root,
      "scripts/qa/dev-page-governance.test.mjs",
    );
    writeFileSync(
      governanceTest,
      'import test from "node:test";\n' +
        'test("fixture", () => { throw new Error("DEV_PAGE_GOVERNANCE_BLOCKED"); });\n',
      "utf8",
    );
    commit(root, "base");

    const page = path.join(
      root,
      "web/src/dev-workbench/pages/DevNewWorkbenchPage.jsx",
    );
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(
      page,
      "export default function Page() { return null; }\n",
      "utf8",
    );
    git(root, ["add", "web/src/dev-workbench/pages/DevNewWorkbenchPage.jsx"]);

    const hookEnvironment = { ...process.env };
    delete hookEnvironment.NODE_TEST_CONTEXT;
    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
      env: hookEnvironment,
    });
    assert.equal(result.status, 1, result.stderr || result.stdout);
    assert.match(result.stdout, /检查 DEV 菜单与页面治理合同/u);
    assert.match(
      `${result.stdout}\n${result.stderr}`,
      /DEV_PAGE_GOVERNANCE_BLOCKED/u,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit rejects a required hook deleted only from the index", () => {
  const root = mkdtempSync(
    path.join(os.tmpdir(), "plush-pre-commit-required-"),
  );
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    const target = path.join(root, ".githooks/pre-push");
    commit(root, "base");

    git(root, ["rm", "--cached", ".githooks/pre-push"]);
    const profileResult = spawnSync(
      "node",
      [
        "scripts/qa/gate-profiles.mjs",
        "--profile",
        "fast",
        "--source",
        "index-transition",
        "--baseline",
        "HEAD",
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(
      profileResult.status,
      1,
      profileResult.stderr || profileResult.stdout,
    );
    assert.match(profileResult.stderr, /缺少 required 文件/u);
    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 1, result.stderr || result.stdout);
    assert.match(result.stderr, /缺少 required 文件/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit rejects a type-only replacement of a required hook with a symlink", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-type-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  installHookFixture(root);
  commit(root, "base");
  const hook = ".githooks/commit-msg";
  rmSync(path.join(root, hook));
  symlinkSync("pre-commit", path.join(root, hook));
  git(root, ["add", "--", hook]);
  assert.equal(git(root, ["diff", "--cached", "--name-status"]), `T\t${hook}`);
  const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /不是普通文件/u);
});

test("pre-commit uses the indexed checker when its worktree copy is weakened", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-checker-"));
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    writeFileSync(path.join(root, "base.txt"), "base\n", "utf8");
    commit(root, "base");

    writeFileSync(
      path.join(root, "payload.txt"),
      "FORBIDDEN_TEST_SECRET\n",
      "utf8",
    );
    git(root, ["add", "payload.txt"]);
    writeFileSync(
      path.join(root, "scripts/qa/secrets.sh"),
      "#!/usr/bin/env bash\nexit 0\n",
      "utf8",
    );

    const result = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 1, result.stderr || result.stdout);
    assert.match(result.stdout, /staged secret detected/u);
    assert.match(
      git(root, ["diff", "--name-only"]),
      /scripts\/qa\/secrets\.sh/u,
    );
    assert.equal(git(root, ["show", ":payload.txt"]), "FORBIDDEN_TEST_SECRET");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("pre-commit rejects a staged RPC change even when the worktree generated document is fixed", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-pre-commit-rpc-"));
  try {
    git(root, ["init", "-q"]);
    installHookFixture(root);
    const source = "server/internal/service/contract_fixture.go";
    const generated = "server/docs/contract_fixture.md";
    mkdirSync(path.dirname(path.join(root, source)), { recursive: true });
    mkdirSync(path.dirname(path.join(root, generated)), { recursive: true });
    writeFileSync(path.join(root, source), "base\n");
    writeFileSync(path.join(root, generated), "base\n");
    commit(root, "base");
    writeFileSync(path.join(root, source), "changed\n");
    git(root, ["add", source]);
    writeFileSync(path.join(root, generated), "changed\n");
    const before = git(root, ["diff", "--cached"]);
    const rejected = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8" });
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /fixture RPC contracts are not synchronized/u);
    assert.equal(git(root, ["diff", "--cached"]), before);
    assert.equal(readFileSync(path.join(root, generated), "utf8"), "changed\n");
    git(root, ["add", generated]);
    const accepted = spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8" });
    assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("pre-commit source contains no mutating formatter or git add", () => {
  const source = readFileSync(
    path.join(ROOT, "scripts/git-hooks/pre-commit.sh"),
    "utf8",
  );
  assert.doesNotMatch(source, /\bgit add\b/u);
  assert.doesNotMatch(source, /--write|--fix|shfmt -w/u);
  assert.doesNotMatch(
    source,
    /\bnode[^\n]*gen-error-codes\.mjs(?![^\n]*--check)/u,
  );
  assert.match(source, /git --no-optional-locks -c diff\.autoRefreshIndex=false diff --cached --check/u);
  assert.match(source, /git -c checkout\.workers=4 checkout-index --all --prefix="\$INDEX_ROOT\/"/u);
  assert.doesNotMatch(source, /INDEX_ROOT="\$ROOT_DIR"|cp -[a-z]*l\b/u);
  assert.match(source, /GIT_WORK_TREE="\$INDEX_ROOT"/u);
  assert.match(source, /SHFMT_CHECK=1/u);
  assert.match(source, /SKIP_DB_GUARD=0/u);
  assert.doesNotMatch(source, /\bQA_BASE_RANGE=/u);
  assert.match(source, /scripts\/qa\/db-guard\.sh" --index-transition/u);
  assert.match(source, /scripts\/qa\/dev-page-governance\.test\.mjs/u);
  assert.doesNotMatch(source, /\bmake data\b|\bmigrate_apply\b/u);
});

test("pre-commit 强制检查暂存的图形样式，工作区修正不能掩盖暂存错误", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-diagram-index-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  installHookFixture(root);
  const css = "web/src/common/components/diagram/diagramConnections.css";
  const suite = "web/scripts/style-l1/diagramGeometry.test.mjs";
  for (const file of [css, suite]) mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, css), "base");
  writeFileSync(path.join(root, suite), `
    import test from "node:test";
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    test("diagram index", () => assert.equal(readFileSync("${css}", "utf8"), "valid", "wire crossing"));
  `);
  commit(root, "base");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = () => spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8", env });
  writeFileSync(path.join(root, css), "crossing");
  git(root, ["add", css]);
  writeFileSync(path.join(root, css), "valid");
  const rejected = run();
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stdout + rejected.stderr, /wire crossing/u);
  assert.match(rejected.stdout, /\[pre-commit:timing\] stage=diagram status=failed exit_code=\d+ duration_s=\d+ count=1/u);
  assert.match(rejected.stdout, /\[pre-commit:timing\] stage=total status=failed exit_code=\d+ duration_s=\d+ count=1/u);
  const timingLines = rejected.stdout.split("\n").filter((line) => line.startsWith("[pre-commit:timing]"));
  assert.equal(timingLines.some((line) => line.includes(css) || line.includes("crossing")), false);
  git(root, ["add", css]);
  writeFileSync(path.join(root, css), "crossing");
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr || passed.stdout);
  assert.match(passed.stdout + passed.stderr, /status=complete tests=1/u);
  assert.match(passed.stdout, /\[pre-commit:timing\] stage=snapshot status=ok duration_s=\d+ count=1/u);
  assert.match(passed.stdout, /\[pre-commit:timing\] stage=secrets status=ok duration_s=\d+ count=1/u);
  assert.match(passed.stdout, /\[pre-commit:timing\] stage=total status=ok exit_code=0 duration_s=\d+ count=1/u);
});

test("动作入口只核对暂存快照，未暂存的正确映射不能掩盖错配", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-scene-index-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "-q"]);
  installHookFixture(root);
  const file = "scripts/qa/business-map.mjs";
  writeFileSync(path.join(root, file), "original");
  for (const suite of [
    "scripts/qa/lib/business-test-symbols.test.mjs",
    "scripts/qa/business-map.test.mjs",
    "scripts/qa/business-rule-catalog.test.mjs",
    "web/src/dev-workbench/config/devBusinessScenes.test.mjs",
  ]) {
    mkdirSync(path.dirname(path.join(root, suite)), { recursive: true });
    writeFileSync(path.join(root, suite), `
      import { readFileSync } from 'node:fs';
      import test from 'node:test';
      import assert from 'node:assert/strict';
      test('scene', () => assert.equal(readFileSync('${file}', 'utf8'), 'correct', 'wrong action'));
    `);
  }
  commit(root, "base");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = () => spawnSync("bash", ["scripts/git-hooks/pre-commit.sh"], { cwd: root, encoding: "utf8", env });
  writeFileSync(path.join(root, file), "unrelated-rpc");
  git(root, ["add", file]);
  writeFileSync(path.join(root, file), "correct");
  const rejected = run();
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stdout + rejected.stderr, /wrong action/u);
  assert.match(rejected.stdout, /stage=scene_mapping status=failed/u);
  git(root, ["add", file]);
  writeFileSync(path.join(root, file), "unrelated-rpc");
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr || passed.stdout);
  assert.match(passed.stdout, /stage=scene_mapping status=ok/u);
});
