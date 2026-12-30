import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildCIPlan,
  mainDatabaseRange,
  resolveMainLayoutRange,
  CI_FULL_CHANGE_PATTERNS,
  isDocumentationOnlyCIChange,
} from "./ci-plan.mjs";
import { CI_EVIDENCE_MANIFEST_SCHEMA } from "./ci-quality-aggregate.mjs";
import { validateGitlabEvidenceManifest } from "../deploy/gitlab-strict-terminal-reuse.mjs";
import {
  CONSERVATIVE_LAYOUT_ROUTES,
  LAYOUT_CONSERVATIVE_FULL_SENTINEL,
  LAYOUT_SAMPLES,
  layoutScenarios,
  resolvePlanLayout,
  selectLayoutPlan,
} from "./lib/page-layout-plan.mjs";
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

test("仅改测试源码守卫或自测时，MR 安装 Web 解析器，不引入浏览器和数据库", () => {
  const suite = "scripts/qa/test-code-governance.test.mjs";
  for (const file of ["scripts/qa/test-code-governance.mjs", suite]) {
    const plan = buildCIPlan({ files: [file], mode: "affected", root: ROOT });
    assert.equal(plan.effectiveMode, "affected");
    assert(plan.affected.commands.some(({ id, args }) => id.startsWith("node-tests:") && args.includes(suite)));
    assert.equal(plan.flags.needsWeb, true, file);
    assert.equal(plan.flags.needsChromium, false, file);
    assert.equal(plan.flags.needsPostgres, false, file);
    assert.equal(plan.flags.needsGo, false, file);
  }
  const pure = buildCIPlan({ files: ["scripts/qa/phase-label-boundaries.test.mjs"], mode: "affected", root: ROOT });
  assert.equal(pure.flags.needsWeb, false);
});

test("DEV 语法门禁在 MR 使用锁定的 Web 解析依赖", () => {
  for (const name of ['entry-boundary', 'page-governance', 'flow-state-observatory-boundary', 'quality-gate-provider-boundary']) {
    const file = `scripts/qa/dev-${name}.test.mjs`
    const plan = buildCIPlan({ files: [file], mode: 'affected', root: ROOT })
    assert.equal(plan.flags.needsWeb, true, file)
  }
})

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
  for (const [file, mode, needsDiagram = false] of [
    ["docs/customers/yoyoosun/README.md", "docs", true],
    ["config/customers/yoyoosun/roleFlowMatrix.mjs", "affected"],
    ["server/internal/biz/rbac.go", "affected"],
    ["web/pnpm-lock.yaml", "affected"],
  ]) {
    const plan = buildCIPlan({ files: [file], mode, root: ROOT });
    assert.equal(plan.effectiveMode, mode, file);
    assert.equal(plan.flags.needsWeb, true, file);
    assert.equal(plan.flags.diagram, needsDiagram, file);
    assert.equal(plan.flags.needsChromium, needsDiagram, file);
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

test("CI plan splits both themes on cumulative and conservative workbench coverage", () => {
  const base = { changedFiles: ["README.md"], layoutMode: "cumulative", layoutRange: "HEAD^..HEAD" };
  const scenarios = (plan) => layoutScenarios(resolvePlanLayout(plan).layoutRoutes);
  assert.deepEqual(scenarios({ ...base, layoutChangedFiles: base.changedFiles }), []);
  const split = ["page-layout-boundaries", "page-layout-workbench-dark"];
  assert.deepEqual(scenarios({ ...base, layoutMode: "conservative-full", layoutRange: null }), split);
  assert.deepEqual(scenarios({ ...base, layoutChangedFiles: [
    ...base.changedFiles, "web/src/dev-workbench/pages/DevProductCoreChanges.jsx",
  ] }), split);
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

function createEvidenceBundleFixture({
  sha,
  pipelineId = "537",
  pipelineIid = "12",
  gateJobId = "9292",
  aggregateJobId = "9291",
  source = "push",
  gateStatus = "success",
  aggregateStatus = "success",
  pipelineStatus = "success",
  incompleteFiles = false,
}) {
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const aggregateSha256 = "a".repeat(64);
  const receiptBuf = Buffer.from(JSON.stringify({
    schemaVersion: "dev-workbench-receipt/v1",
    gate: "strict",
    profile: "strict",
    status: "passed",
    gitCommit: sha,
    artifactDigests: { "output/ci/quality-aggregate.json": `sha256:${aggregateSha256}` },
  }));
  const receiptSha = hash(receiptBuf);
  const terminalFingerprint = "b".repeat(64);
  const fp = "c".repeat(64);
  const passCount = { executed: 10, passed: 10, failed: 0, skipped: 0 };
  const terminalBuf = Buffer.from(JSON.stringify({
    contract: "plush.exact-sha-strict/v3",
    profile: "strict",
    status: "passed",
    exitCode: 0,
    gitSha: sha,
    fingerprint: terminalFingerprint,
    identity: {
      gitSha: sha,
      repository: "saurick/plush-toy-erp",
      sourceArchiveSha256: fp,
      policyFingerprint: fp,
      workflowFingerprint: fp,
      toolchainFingerprint: fp,
      migrationSequenceSha256: fp,
      dependencyLockFingerprint: fp,
      customerConfigFingerprint: fp,
    },
    checks: {
      web: passCount,
      server: passCount,
      database: passCount,
      browser: passCount,
      security: passCount,
    },
    receipt: { sha256: receiptSha },
    provenance: {
      source: "gitlab-ci",
      repository: "saurick/plush-toy-erp",
      runId: String(pipelineId),
      runAttempt: String(pipelineIid),
      job: "quality_aggregate",
      eventName: source,
      ref: "refs/heads/main",
      refName: "main",
      headRepository: "saurick/plush-toy-erp",
      conclusion: "success",
    },
    timeSensitiveChecks: {
      vulnerabilityDatabase: {
        status: "passed",
        checkedAt: "2026-12-25T00:00:00.000Z",
        validUntil: "2099-01-01T00:00:00.000Z",
      },
    },
  }));
  const terminalSha = hash(terminalBuf);
  const manifestObj = {
    schemaVersion: CI_EVIDENCE_MANIFEST_SCHEMA,
    repository: "saurick/plush-toy-erp",
    gitSha: sha,
    ref: "refs/heads/main",
    protectedDefaultBranch: true,
    pipeline: { id: String(pipelineId), iid: String(pipelineIid), source },
    aggregateJob: { id: String(aggregateJobId), name: "quality_aggregate" },
    terminalFingerprint,
    aggregateSha256,
    files: [
      { name: "terminal.json", sha256: terminalSha },
      { name: "receipt.json", sha256: receiptSha },
    ],
    createdAt: "2026-12-25T00:00:00.000Z",
    redaction: {
      containsSecrets: false,
      containsCredentials: false,
      containsRawLogs: false,
    },
  };
  const manifestBuf = Buffer.from(JSON.stringify(manifestObj));
  const manifestSha = hash(manifestBuf);
  const version = `pipeline-${pipelineId}-job-${gateJobId}-${sha}`;
  const files = new Map([
    ["evidence-manifest.json", { buffer: manifestBuf, sha256: manifestSha }],
    ["receipt.json", { buffer: receiptBuf, sha256: receiptSha }],
    ...(incompleteFiles ? [] : [["terminal.json", { buffer: terminalBuf, sha256: terminalSha }]]),
  ]);
  return {
    version,
    manifest: manifestObj,
    pipeline: {
      id: Number(pipelineId),
      iid: Number(pipelineIid),
      sha,
      ref: "main",
      tag: false,
      status: pipelineStatus,
      source,
    },
    gateJob: {
      id: Number(gateJobId),
      name: "CI Gate",
      ref: "main",
      tag: false,
      status: gateStatus,
      pipeline: { id: Number(pipelineId), sha },
    },
    aggregateJob: {
      id: Number(aggregateJobId),
      name: "quality_aggregate",
      ref: "main",
      tag: false,
      status: aggregateStatus,
      pipeline: { id: Number(pipelineId), sha },
    },
    files,
  };
}

test("follow-up push after failed or canceled CI verifies evidence integrity and never silently narrows layout coverage", async (t) => {
  const f = historyFixture(t);
  const verifiedBase = f.commit("last full green main");
  mkdirSync(path.join(f.root, "web/src/erp/pages"), { recursive: true });
  f.put("web/src/erp/pages/SalesOrdersPage.jsx", "export default function SalesOrdersPage() {}\n");
  const failedPush = f.commit("failed pipeline change touching sales orders");
  f.put("web/src/erp/pages/PurchaseOrdersPage.jsx", "export default function PurchaseOrdersPage() {}\n");
  f.commit("fixup push touching purchase orders only");

  const apiEnv = {
    CI_API_V4_URL: "https://gitlab.saurick.me/api/v4",
    CI_PROJECT_ID: "2",
    CI_JOB_TOKEN: "held-in-memory-token",
  };
  const makeFetch = ({ pages, bundlesByPkgId, denyStatus = 0 }) => {
    let requestCount = 0;
    const fn = async (url) => {
      requestCount += 1;
      const parsed = new URL(url);
      const respondJson = (data, status = 200, headers = {}) => ({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (k) => headers[k.toLowerCase()] ?? null },
        json: async () => data,
        body: { cancel: async () => {} },
      });
      if (denyStatus && (parsed.pathname.includes("/pipelines/") || parsed.pathname.includes("/jobs/"))) {
        return respondJson({}, denyStatus);
      }
      if (parsed.pathname.endsWith("/packages")) {
        const page = Number(parsed.searchParams.get("page") || "1");
        const items = pages[page - 1] || [];
        const next = page < pages.length ? String(page + 1) : "";
        return respondJson(items, 200, { "x-next-page": next });
      }
      const pkgFilesMatch = parsed.pathname.match(/\/packages\/(\d+)\/package_files$/u);
      if (pkgFilesMatch) {
        const bundle = bundlesByPkgId.get(Number(pkgFilesMatch[1]));
        return respondJson(
          [...bundle.files.entries()].map(([file_name, info], idx) => ({
            id: idx + 1,
            file_name,
            size: info.buffer.length,
            file_sha256: info.sha256,
          })),
        );
      }
      const pipelineMatch = parsed.pathname.match(/\/pipelines\/(\d+)$/u);
      if (pipelineMatch) {
        const bundle = [...bundlesByPkgId.values()].find((b) => String(b.pipeline.id) === pipelineMatch[1]);
        return bundle ? respondJson(bundle.pipeline) : respondJson({}, 404);
      }
      const jobMatch = parsed.pathname.match(/\/jobs\/(\d+)$/u);
      if (jobMatch) {
        for (const bundle of bundlesByPkgId.values()) {
          if (String(bundle.gateJob.id) === jobMatch[1]) return respondJson(bundle.gateJob);
          if (String(bundle.aggregateJob.id) === jobMatch[1]) return respondJson(bundle.aggregateJob);
        }
        return respondJson({}, 404);
      }
      const assetMatch = parsed.pathname.match(/\/packages\/generic\/plush-ci-evidence\/([^/]+)\/([^/]+)$/u);
      if (assetMatch) {
        const ver = decodeURIComponent(assetMatch[1]);
        const name = assetMatch[2];
        const bundle = [...bundlesByPkgId.values()].find((b) => b.version === ver);
        const file = bundle?.files.get(name);
        if (!file) return respondJson({}, 404);
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => file.buffer,
          body: { cancel: async () => {} },
        };
      }
      return respondJson({}, 404);
    };
    fn.getCount = () => requestCount;
    return fn;
  };

  // 1. 半成品包（缺 terminal.json）、重复版本、失败 CI Gate 必须被拒绝，跳过并继续翻页找到第 2 页真正通过的祖先；
  //    同时核对正向样例与正式 validateGitlabEvidenceManifest 完全互操作。
  const incompleteBefore = createEvidenceBundleFixture({ sha: failedPush, pipelineId: "535", pipelineIid: "10", gateJobId: "9234", aggregateJobId: "9233", incompleteFiles: true });
  const failedGateBefore = createEvidenceBundleFixture({ sha: failedPush, pipelineId: "536", pipelineIid: "11", gateJobId: "9264", aggregateJobId: "9263", gateStatus: "failed" });
  const dupBefore = createEvidenceBundleFixture({ sha: failedPush, pipelineId: "538", pipelineIid: "13", gateJobId: "9299", aggregateJobId: "9298" });
  const goodBase = createEvidenceBundleFixture({ sha: verifiedBase, pipelineId: "534", pipelineIid: "9", gateJobId: "9100", aggregateJobId: "9099" });
  assert.doesNotThrow(() =>
    validateGitlabEvidenceManifest(goodBase.manifest, {
      sha: verifiedBase,
      pipeline: goodBase.pipeline,
      aggregateJob: goodBase.aggregateJob,
      gateJob: goodBase.gateJob,
    }),
  );

  const bundles = new Map([
    [101, incompleteBefore],
    [102, failedGateBefore],
    [103, dupBefore],
    [104, dupBefore],
    [105, goodBase],
  ]);
  const pagedResult = await resolveMainLayoutRange({
    root: f.root,
    range: `${failedPush}..HEAD`,
    env: apiEnv,
    checkpoint: verifiedBase,
    fetchImpl: makeFetch({
      pages: [
        [
          { id: 101, name: "plush-ci-evidence", package_type: "generic", version: incompleteBefore.version, status: "default" },
          { id: 102, name: "plush-ci-evidence", package_type: "generic", version: failedGateBefore.version, status: "default" },
          { id: 103, name: "plush-ci-evidence", package_type: "generic", version: dupBefore.version, status: "default" },
          { id: 104, name: "plush-ci-evidence", package_type: "generic", version: dupBefore.version, status: "default" },
        ],
        [
          { id: 105, name: "plush-ci-evidence", package_type: "generic", version: goodBase.version, status: "default" },
        ],
      ],
      bundlesByPkgId: bundles,
    }),
  });
  assert.deepEqual(pagedResult, {
    layoutMode: "cumulative",
    layoutRange: `${verifiedBase}..HEAD`,
    baselineSource: "verified-evidence-ancestor",
  });

  // 2. 控制面持续返回 403 且存在 5 页共 100 个祖先候选时，首次 403 立即短路回退可信 checkpoint，不放大请求量。
  const manyPages = [];
  const manyBundles = new Map();
  let pkgSeq = 200;
  for (let p = 0; p < 5; p += 1) {
    const pageItems = [];
    for (let i = 0; i < 20; i += 1) {
      pkgSeq += 1;
      const b = createEvidenceBundleFixture({
        sha: verifiedBase,
        pipelineId: String(1000 + pkgSeq),
        pipelineIid: String(pkgSeq),
        gateJobId: String(20000 + pkgSeq),
        aggregateJobId: String(30000 + pkgSeq),
      });
      manyBundles.set(pkgSeq, b);
      pageItems.push({
        id: pkgSeq,
        name: "plush-ci-evidence",
        package_type: "generic",
        version: b.version,
        status: "default",
      });
    }
    manyPages.push(pageItems);
  }
  const deniedFetch = makeFetch({
    pages: manyPages,
    bundlesByPkgId: manyBundles,
    denyStatus: 403,
  });
  const denied403 = await resolveMainLayoutRange({
    root: f.root,
    range: `${failedPush}..HEAD`,
    env: apiEnv,
    checkpoint: verifiedBase,
    fetchImpl: deniedFetch,
  });
  assert.deepEqual(denied403, {
    layoutMode: "cumulative",
    layoutRange: `${verifiedBase}..HEAD`,
    baselineSource: "layout-checkpoint-fallback",
  });
  assert(
    deniedFetch.getCount() <= 10,
    `403 必须立即短路，实际发起了 ${deniedFetch.getCount()} 次请求`,
  );

  // 2b. 100 个全部失败的候选包也必须受总验证上限与请求预算约束，不产生数百次请求。
  const allBadBundles = new Map();
  const allBadPages = manyPages.map((items) =>
    items.map((item) => {
      const bad = createEvidenceBundleFixture({
        sha: verifiedBase,
        pipelineId: String(5000 + item.id),
        pipelineIid: String(item.id),
        gateJobId: String(60000 + item.id),
        aggregateJobId: String(70000 + item.id),
        gateStatus: "failed",
      });
      allBadBundles.set(item.id, bad);
      return { ...item, version: bad.version };
    }),
  );
  const cappedFetch = makeFetch({ pages: allBadPages, bundlesByPkgId: allBadBundles });
  const cappedResult = await resolveMainLayoutRange({
    root: f.root,
    range: `${failedPush}..HEAD`,
    env: apiEnv,
    checkpoint: verifiedBase,
    fetchImpl: cappedFetch,
  });
  assert.equal(cappedResult.baselineSource, "layout-checkpoint-fallback");
  assert(
    cappedFetch.getCount() <= 30,
    `失败候选校验必须受请求总预算封顶，实际发起了 ${cappedFetch.getCount()} 次请求`,
  );

  // 3. 异常历史（非法的 range、历史分叉或 checkpoint 不可达）绝不静默降级为单次 push，而是切保守全量布局。
  const invalidRange = await resolveMainLayoutRange({
    root: f.root,
    range: "not-a-range",
    env: apiEnv,
    checkpoint: verifiedBase,
    fetchImpl: makeFetch({ pages: [[]], bundlesByPkgId: new Map() }),
  });
  assert.equal(invalidRange.layoutMode, "conservative-full");

  const unreachableCheckpoint = await resolveMainLayoutRange({
    root: f.root,
    range: `${failedPush}..HEAD`,
    env: apiEnv,
    checkpoint: "f".repeat(40),
    fetchImpl: makeFetch({ pages: [[]], bundlesByPkgId: new Map() }),
  });
  assert.equal(unreachableCheckpoint.layoutMode, "conservative-full");

  // 4. 核对 plan.json 消费合同：累计模式覆盖历史路由，保守模式输出全部 owners+代表页超集且密度强制开启，
  //    缺失、篡改或非法 layoutRange / 重复路径立即阻断。
  const pushFiles = collectGitChangedFiles({ root: f.root, range: `${failedPush}..HEAD` });
  const cumulativeFiles = collectGitChangedFiles({ root: f.root, range: pagedResult.layoutRange });
  const plan = buildCIPlan({
    files: pushFiles,
    mode: "full",
    root: ROOT,
    layoutFiles: cumulativeFiles,
    layoutRange: pagedResult.layoutRange,
  });
  assert.deepEqual(plan.changedFiles, ["web/src/erp/pages/PurchaseOrdersPage.jsx"]);
  assert.equal(plan.layoutMode, "cumulative");
  const layout = resolvePlanLayout(plan);
  assert(layout.layoutRoutes.includes("/erp/sales/project-orders/sales-orders"));
  assert(layout.layoutRoutes.includes("/erp/purchase/accessories"));

  const fullFallbackPlan = buildCIPlan({
    files: pushFiles,
    mode: "full",
    root: ROOT,
    layoutRange: LAYOUT_CONSERVATIVE_FULL_SENTINEL,
  });
  assert.equal(fullFallbackPlan.layoutMode, "conservative-full");
  const conservativeLayout = resolvePlanLayout(fullFallbackPlan);
  assert.deepEqual(conservativeLayout, {
    layoutRoutes: [...CONSERVATIVE_LAYOUT_ROUTES],
    layoutDensity: true,
  });
  // 保守模式必须是任意已知业务页面选页结果的严格超集（例如 SalesOrdersPage 不能被漏掉）。
  const sampleBusinessFiles = [
    "web/src/erp/pages/SalesOrdersPage.jsx",
    "web/src/erp/pages/ProductionOrderPage.jsx",
    "web/src/erp/pages/InventoryPage.jsx",
    "web/src/erp/pages/FinancePaymentPage.jsx",
    "web/src/erp/pages/AuditLogPage.jsx",
    "web/src/dev-workbench/pages/DevFlowExplorer.jsx",
  ];
  const normalBusinessRoutes = selectLayoutPlan(sampleBusinessFiles).layoutRoutes;
  for (const route of [...LAYOUT_SAMPLES, ...normalBusinessRoutes]) {
    assert(
      conservativeLayout.layoutRoutes.includes(route),
      `conservative-full 遗漏已登记业务路由: ${route}`,
    );
  }

  assert.throws(
    () => resolvePlanLayout({ changedFiles: ["web/src/erp/pages/PurchaseOrdersPage.jsx"] }),
    /layoutMode/u,
  );
  assert.throws(
    () =>
      resolvePlanLayout({
        changedFiles: ["web/src/erp/pages/PurchaseOrdersPage.jsx"],
        layoutMode: "cumulative",
        layoutRange: "nonsense",
        layoutChangedFiles: ["web/src/erp/pages/PurchaseOrdersPage.jsx"],
      }),
    /layoutRange/u,
  );
  assert.throws(
    () =>
      resolvePlanLayout({
        changedFiles: ["web/src/erp/pages/PurchaseOrdersPage.jsx"],
        layoutMode: "conservative-full",
        layoutRange: "nonsense",
        layoutChangedFiles: ["web/src/erp/pages/PurchaseOrdersPage.jsx"],
      }),
    /layoutRange/u,
  );
  assert.throws(
    () =>
      resolvePlanLayout({
        changedFiles: ["web/src/erp/pages/PurchaseOrdersPage.jsx"],
        layoutMode: "cumulative",
        layoutRange: `${verifiedBase}..HEAD`,
        layoutChangedFiles: [
          "web/src/erp/pages/PurchaseOrdersPage.jsx",
          "web/src/erp/pages/PurchaseOrdersPage.jsx",
        ],
      }),
    /重复路径/u,
  );
  assert.throws(
    () =>
      resolvePlanLayout({
        changedFiles: ["web/src/erp/pages/PurchaseOrdersPage.jsx"],
        layoutMode: "cumulative",
        layoutRange: `${verifiedBase}..HEAD`,
        layoutChangedFiles: [],
      }),
    /未完整覆盖本次推送变更/u,
  );
});
