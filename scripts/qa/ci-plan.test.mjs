import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildCIPlan, mainDatabaseRange, CI_FULL_CHANGE_PATTERNS, isDocumentationOnlyCIChange } from "./ci-plan.mjs";
import { CUSTOMER_ROLE_HANDBOOK_TEST } from "./lib/customer-role-handbook.mjs";
import { assertHistoryScanEvidence, resolveHistoryScan } from "./ci-history-scan.mjs";
import { collectGitChangedFiles } from "./lib/git-range.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");

function matchesGitLabChangePattern(file, pattern) {
  if (pattern === "server/docs/database/**/*") {
    return file.startsWith("server/docs/database/");
  }
  assert(pattern.startsWith("**/"));
  const basenamePattern = pattern.slice(3);
  const expression = basenamePattern.replaceAll("*", ".*");
  return new RegExp(`^${expression}$`, "u").test(path.posix.basename(file));
}

test("ordinary Markdown runs the document gate without installing Web dependencies", () => {
  const plan = buildCIPlan({
    files: ["progress.md", "docs/customers/yoyoosun/甲方反馈记录.md", "web/README.md", "scripts/qa/README.md"],
    mode: "docs", root: ROOT,
  });
  assert.equal(plan.effectiveMode, "docs");
  assert(Object.values(plan.flags).every((flag) => flag === false));
  assert(plan.affected.commands.some((command) => command.id === "docs-inventory"));
  assert(plan.affected.commands.some((command) => command.id === "skill-health"));
  assert(!plan.affected.commands.some((command) => command.args.includes(CUSTOMER_ROLE_HANDBOOK_TEST)));
});

test("含图文档与图形代码在文档和 MR 路径均强制几何检查", () => {
  for (const [file, mode] of [["server/README.md", "docs"], ["web/src/dev-workbench/styles/dev-infrastructure.css", "affected"]]) {
    const { flags } = buildCIPlan({ files: [file], mode, root: ROOT });
    assert(flags.diagram && flags.needsWeb && flags.needsChromium);
    assert(!flags.needsPostgres);
  }
});

test("a Skill guide with diagrams needs Chromium but no database", () => {
  const plan = buildCIPlan({ files: [".agents/skills/plush-test-governance/SKILL.md"], mode: "docs", root: ROOT });
  assert.equal(plan.effectiveMode, "docs");
  assert.equal(plan.flags.needsWeb, true);
  assert.equal(plan.flags.needsChromium, true);
  assert.equal(plan.flags.needsPostgres, false);
  assert(plan.affected.commands.some(({ args }) => args.includes("web/src/dev-workbench/config/devProjectSkills.test.mjs")));
});

test("customer role handbook inputs select its contract and locked Web dependencies", () => {
  for (const [file, mode] of [
    ["docs/customers/yoyoosun/客户交付矩阵.md", "docs"],
    ["config/customers/yoyoosun/roleFlowMatrix.mjs", "affected"],
    ["server/internal/biz/rbac.go", "affected"],
    ["web/pnpm-lock.yaml", "affected"],
  ]) {
    const plan = buildCIPlan({ files: [file], mode, root: ROOT });
    assert.equal(plan.effectiveMode, mode, file);
    assert.equal(plan.flags.needsWeb, true, file);
    assert.equal(plan.flags.needsChromium, false, file);
    assert.equal(plan.flags.needsPostgres, false, file);
    assert.equal(plan.affected.commands.filter((command) => command.args.includes(CUSTOMER_ROLE_HANDBOOK_TEST)).length, 1, file);
  }
});

test("API Markdown retains the ESLint dependency for public contract consumers", () => {
  const plan = buildCIPlan({ files: ["server/docs/api.md"], mode: "docs", root: ROOT });
  assert.equal(plan.effectiveMode, "docs");
  assert.equal(plan.flags.needsWeb, true);
  assert(plan.affected.commands.some(({ id }) => id === "public-contract-consumers"));
});

test("docs CI rejects mixed, unknown, executable skill and generated-schema changes", () => {
  for (const file of ["new-tool", ".gitlab-ci.yml", "web/src/app.ts", "docs/example.json", ".agents/skills/example/script.py", "server/docs/database/README.md"]) {
    assert.throws(() => buildCIPlan({ files: ["README.md", file], mode: "docs", root: ROOT }), /docs CI cannot cover/u, file);
  }
});

test("GitLab full-path patterns match the conservative documentation classifier", () => {
  const paths = ["README.md", ".md", "dir/.md", "docs/中文 空格.md", "d", "md", "amd", ".MD", "docs/a.md/script", "server/docs/database/README.md", "server/docs/database/domains/tables.md", "unknown/file.json"];
  // Enumerate suffix boundaries rather than sampling only familiar extensions.
  let names = [""];
  for (let length = 1; length <= 5; length += 1) {
    names = names.flatMap((prefix) => [...".mdax"].map((suffix) => prefix + suffix));
    paths.push(...names.flatMap((name) => [name, `nested/${name}`]));
  }
  for (const file of paths.filter((value) => ![".", "..", "nested/.", "nested/.."].includes(value))) {
    assert.equal(CI_FULL_CHANGE_PATTERNS.some((pattern) => matchesGitLabChangePattern(file, pattern)), !isDocumentationOnlyCIChange([file]), file);
  }
});

function historyFixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-ci-plan-history-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=CI Plan Fixture", "-c", "user.email=fixture@example.invalid", ...args], {
    cwd: root, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const put = (file, contents) => writeFileSync(path.join(root, file), contents);
  const commit = (message) => {
    git("add", ".");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-qb", "main");
  put(".gitleaks.toml", "[extend]\nuseDefault = true\n");
  put(".gitleaksignore", "");
  return { root, put, git, commit };
}

test("push and manual full both cover the same history, including commits missed by an earlier job", (t) => {
  const f = historyFixture(t);
  const checkpoint = f.commit("audited checkpoint");
  f.put("sample.txt", "earlier change\n");
  const earlier = f.commit("earlier unscanned push");
  f.git("rm", "-q", "sample.txt");
  f.put(".gitleaksignore", "untrusted candidate exclusion\n");
  const gitSha = f.commit("follow-up push with changed ignore policy");
  const push = resolveHistoryScan(f.root, { gitSha, source: "push", checkpoint });
  const web = resolveHistoryScan(f.root, { gitSha, source: "web", checkpoint });
  assert.deepEqual(web, push);
  assert.equal(push.range, `${checkpoint}..${gitSha}`);
  assert(f.git("rev-list", push.range).split("\n").includes(earlier));
  assert.equal(push.policyCommit, checkpoint);
  assert.equal(push.ignoreBlob, f.git("rev-parse", `${checkpoint}:.gitleaksignore`));
  assert.notEqual(push.ignoreBlob, f.git("rev-parse", `${gitSha}:.gitleaksignore`));
  const evidence = { ...push, gitleaksVersion: "8.30.1", status: "passed" };
  assert.doesNotThrow(() => assertHistoryScanEvidence(evidence, push));
  assert.throws(() => assertHistoryScanEvidence({ ...evidence, range: `${earlier}..${gitSha}` }, push), /does not cover/u);
  assert.throws(() => assertHistoryScanEvidence({ ...evidence, ignoreBlob: f.git("rev-parse", `${gitSha}:.gitleaksignore`) }, push), /does not cover/u);
  const mr = resolveHistoryScan(f.root, { gitSha, source: "merge_request_event", mrBaseSha: earlier });
  assert.equal(mr.range, `${earlier}..${gitSha}`);
  assert.equal(mr.policyCommit, earlier);
  assert.throws(() => resolveHistoryScan(f.root, { gitSha: earlier, source: "push", checkpoint: gitSha }), /does not contain/u);
});

test("a type-only source change reaches QA selection instead of looking like a docs-only change", (t) => {
  const f = historyFixture(t);
  mkdirSync(path.join(f.root, "web/src"), { recursive: true });
  f.put("web/src/fixture.mjs", "export const value = 1;\n");
  f.put("target.txt", "a fixture\n");
  const base = f.commit("base");
  rmSync(path.join(f.root, "web/src/fixture.mjs"));
  symlinkSync("../../target.txt", path.join(f.root, "web/src/fixture.mjs"));
  f.commit("change source file type");
  assert.equal(f.git("diff", "--name-status", `${base}..HEAD`), "T\tweb/src/fixture.mjs");
  const files = collectGitChangedFiles({ root: f.root, range: `${base}..HEAD` });
  assert.deepEqual(files, ["web/src/fixture.mjs"]);
  assert.throws(() => buildCIPlan({ files, mode: "docs", root: f.root }), /docs CI cannot cover/u);
});

test("CI plan keeps documentation with workbench consumers on focused checks", () => {
  const plan = buildCIPlan({
    files: ["docs/engineering/testing/自动化测试策略.md"],
    mode: "affected",
    root: ROOT,
  });
  assert.equal(plan.schemaVersion, "plush.ci-plan/v2");
  assert.equal(plan.effectiveMode, "affected");
  assert.deepEqual(plan.affectedScopes, ["T0", "T1", "T5"]);
  assert.equal(plan.maxAffectedScope, "T5");
  assert.equal(plan.localGate, "focused");
  assert.deepEqual(plan.flags, {
    full: false,
    makeData: false,
    needsAtlas: false,
    needsChromium: true,
    diagram: true,
    needsGo: false,
    needsPostgres: false,
    needsSystemTools: false,
    needsWeb: true,
    sourceArchive: false,
  });
  assert(plan.affected.commands.some(({ args }) => args.includes("web/dev-server/devIntegrationEvidence.test.mjs")));
});

test("CI plan installs only Web dependencies for focused Web changes", () => {
  const plan = buildCIPlan({
    files: ["web/src/erp/utils/dateRange.mjs"],
    mode: "affected",
    root: ROOT,
  });
  assert.equal(plan.flags.needsWeb, true);
  assert.equal(plan.flags.needsGo, false);
  assert.equal(plan.flags.needsChromium, false);
});

test("CI plan runs make data for schema changes and prepares Go and Atlas", () => {
  const plan = buildCIPlan({
    files: ["server/internal/data/model/schema/product_sku.go"],
    mode: "affected",
    root: ROOT,
  });
  assert.equal(plan.flags.makeData, true);
  assert.equal(plan.flags.needsWeb, true);
  const migration = buildCIPlan({ files: ["server/internal/data/model/migrate/atlas.sum"], mode: "affected" });
  assert.equal(migration.flags.needsWeb, true);
  assert.equal(plan.flags.needsGo, true);
  assert.equal(plan.flags.needsAtlas, true);
});

test("CI plan treats main full as the complete environment", () => {
  const plan = buildCIPlan({ files: ["README.md"], mode: "full", root: ROOT });
  assert.equal(plan.effectiveMode, "full");
  assert(Object.values(plan.flags).every(Boolean));
});

test("GitHub workflow boundary stays focused and does not require Go", () => {
  const plan = buildCIPlan({
    files: [".github/workflows/release.yml"],
    mode: "affected",
    root: ROOT,
  });
  assert.equal(plan.flags.needsGo, false);
  assert.equal(plan.flags.full, false);
});

test("CI plan keeps local full independent from the T8 release scope", () => {
  const plan = buildCIPlan({
    files: ["unknown/new-tool.txt"],
    mode: "affected",
    root: ROOT,
  });
  assert.equal(plan.effectiveMode, "full");
  assert.equal(plan.localGate, "full");
  assert.deepEqual(plan.affectedScopes, ["T0"]);
  assert.equal(plan.maxAffectedScope, "T0");
  assert.equal(plan.affected.commands.at(-1)?.scope, "LOCAL_FULL");
});

test("MCP CI prepares the viewer only when the viewer or its dependency changes", () => {
  for (const [file, browser] of [["package-lock.json", true], ["visualization/check-browser.mjs", true], ["server.mjs", false]]) {
    const plan = buildCIPlan({ files: ["tools/plush-erp-mcp/" + file], mode: "affected", root: ROOT });
    assert.equal(plan.effectiveMode, "affected");
    assert.equal(plan.flags.needsChromium, browser);
    assert.equal(plan.flags.needsWeb, browser);
    assert.equal(plan.flags.needsSystemTools, true);
    assert.equal(plan.flags.needsPostgres, false);
  }
});

test("manual full includes earlier migrations even if the last commit only changes docs", (t) => {
  const f = historyFixture(t);
  const base = f.commit("verified");
  const sql = "server/internal/data/model/migrate/20261129000100_test.sql";
  mkdirSync(path.dirname(path.join(f.root, sql)), { recursive: true });
  f.put(sql, "select 1;\n");
  const earlier = f.commit("previous pipeline did not complete");
  f.put("README.md", "doc\n");
  const head = f.commit("documentation");
  assert.deepEqual(collectGitChangedFiles({ root: f.root, range: mainDatabaseRange(f.root, base) }).sort(),
    ["README.md", sql]);
  f.git("checkout", "--detach", "-q", earlier);
  assert.throws(() => mainDatabaseRange(f.root, head), /ancestor/u);
  assert.throws(() => mainDatabaseRange(f.root, "0".repeat(40)));
});

test("focused MR prepares the real dependencies of cross-layer and database checks", () => {
  for (const [file, web] of [["shipment_commercial_snapshot", true], ["inventory_operation_repo", false]]) {
    const plan = buildCIPlan({ files: ["server/internal/data/" + file + ".go"], mode: "affected" });
    assert.equal(plan.effectiveMode, "affected");
    assert.equal(plan.flags.needsWeb, web);
    assert.equal(plan.flags.needsPostgres, true);
    assert.equal(plan.flags.needsAtlas, true);
    assert.deepEqual(plan.affected.commands.find(({ id }) => id === "critical-pg-test").args,
      ["scripts/qa/disposable-database-runner.mjs", "--profile", "ci", "--workflow", "critical-postgres"]);
  }
});
