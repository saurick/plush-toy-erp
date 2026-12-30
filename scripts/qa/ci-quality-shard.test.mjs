import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  CI_QUALITY_SHARDS,
  CI_QUALITY_SHARD_SCHEMA,
  hasCompleteSourceArchiveLightEvidence,
  sourceArchiveFailureMessage,
} from "./ci-quality-shard.mjs";

const source = readFileSync(
  new URL("./ci-quality-shard.mjs", import.meta.url),
  "utf8",
);

test("quality shard catalog covers the strict stage set exactly once", () => {
  assert.equal(CI_QUALITY_SHARD_SCHEMA, "plush.ci-quality-shard/v1");
  assert.deepEqual(Object.keys(CI_QUALITY_SHARDS), [
    "static",
    "node",
    "web",
    "server",
    "resource",
    "browser",
    "security",
  ]);
  const stages = Object.values(CI_QUALITY_SHARDS).flatMap(
    (value) => value.stages,
  );
  assert.equal(new Set(stages).size, stages.length);
  assert.deepEqual(
    new Set(stages),
    new Set([
      "strict_profile",
      "shellcheck",
      "shfmt",
      "yamllint",
      "environment_profile",
      "shared",
      "secrets",
      "web",
      "server",
      "resource_sensitive_node",
      "critical_postgres",
      "browser",
      "govulncheck",
    ]),
  );
  for (const [shard, value] of Object.entries(CI_QUALITY_SHARDS)) {
    assert.equal(
      value.job,
      shard === "browser" ? "quality_browser 2/2" : `quality_${shard}`,
    );
    assert.ok(Object.isFrozen(value));
    assert.ok(Object.isFrozen(value.command));
    assert.ok(Object.isFrozen(value.stages));
  }
});

test("Browser canonical shard only fans in isolated lane receipts", () => {
  assert.match(source, /formatCiQualityStageLaneAggregate/u);
  assert.match(source, /browserLanes: shard === "browser"/u);
  assert.match(source, /browserRuntimeCleanup/u);
  assert.match(source, /browserLaneLockCleanup/u);
  assert.match(source, /browserPortCleanup/u);
  assert.match(source, /browserWebBuildReadOnly/u);
  assert.doesNotMatch(source, /materializePlaywrightRuntime/u);
  assert.doesNotMatch(source, /cleanupPlaywrightRuntime/u);
  assert.doesNotMatch(source, /plush-chromium-sandbox/u);
  assert.doesNotMatch(source, /"playwright", "install", "chromium"/u);
});

test("only the Node canonical shard installs cached Web dependencies", () => {
  assert.match(
    source,
    /if \(shard === "node"\) \{\s*await runProcess\(\s*"bash",\s*\["scripts\/qa\/ci-pnpm-install\.sh"\]/u,
  );
  for (const file of ["ci-node-test-lane", "ci-quality-stage-lane"]) {
    const lane = readFileSync(new URL(`./${file}.mjs`, import.meta.url), "utf8");
    assert.match(lane, /"bash",\s*\["scripts\/qa\/ci-pnpm-install\.sh"\]/u);
    assert.doesNotMatch(lane, /"install", "--frozen-lockfile"/u);
  }
});

test("offline installs wait only on busy slots and preserve failures", (t) => {
  const home = mkdtempSync(join(tmpdir(), "ci-pnpm-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const script = join(import.meta.dirname, "ci-pnpm-install.sh");
  const helper = readFileSync(script, "utf8");
  assert.match(helper, /for slot in 1 2; do/u);
  assert.match(helper, /while \(\(SECONDS < 300\)\); do/u);
  // Simulate util-linux on development hosts without flock.
  writeFileSync(join(home, "flock"), [
    "#!/bin/sh",
    'test "$*" = "-w 0.2 -E 75 9" || exit 91',
    'test -e /dev/fd/9 || exit 92',
    'if mkdir "$HOME/first" 2>/dev/null; then exit 75; fi',
    'exit "$LOCK_STATUS"',
  ].join("\n"), { mode: 0o700 });
  writeFileSync(join(home, "pnpm"), [
    "#!/bin/sh",
    'test -e /dev/fd/9 || exit 93',
    'echo "install args=$*"',
    'exit "$INSTALL_STATUS"',
  ].join("\n"), { mode: 0o700 });
  const run = (lock, install, extra = {}) => spawnSync("bash", [script], {
    env: {
      ...process.env,
      HOME: home,
      PATH: `${home}:${process.env.PATH}`,
      LOCK_STATUS: String(lock),
      INSTALL_STATUS: String(install),
      PLUSH_PNPM_STORE_MODE: "",
      ...extra,
    },
    encoding: "utf8",
    timeout: 5000,
  });
  const success = run(0, 0);
  assert.equal(success.status, 0, success.stderr);
  assert.match(success.stdout, /slot=2 waitSeconds=\d+/u);
  assert.match(success.stdout, /install args=--dir web install --frozen-lockfile --offline\n$/u);
  const failure = run(70, 0);
  assert.equal(failure.status, 70);
  assert.doesNotMatch(failure.stdout, /install args/u);
  assert.equal(run(0, 75).status, 75);
  const untrusted = run(0, 0, { PLUSH_PNPM_STORE_MODE: "host", CI_COMMIT_REF_PROTECTED: "false" });
  assert.equal(untrusted.status, 2);
  assert.doesNotMatch(untrusted.stdout, /install args/u);
  assert.match(helper, /--store-dir "\$store" --verify-store-integrity --package-import-method=copy/u);
});

test("host store is seeded only by prepare and its readiness is bound to the lockfile", (t) => {
  // The Shell Runner uses GNU stat and mv. Exercise the same path via small command fixtures on macOS.
  const home = realpathSync(mkdtempSync(join(tmpdir(), "ci-store-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const source = join(home, "output/cache/gitlab/pnpm-store");
  mkdirSync(join(source, "v10"), { recursive: true });
  mkdirSync(join(home, "web"));
  writeFileSync(join(home, "web/pnpm-lock.yaml"), "fixture");
  for (const [command, body] of Object.entries({
    flock: "exit 0",
    pnpm: 'echo "$*"',
    ...(process.platform === "darwin" ? {
      stat: 'exec /usr/bin/stat -f "%u:%Lp" "$3"',
      mv: 'exec /bin/mv "$3" "$4"',
      sha256sum: 'exec shasum -a 256 "$@"',
    } : {}),
  })) writeFileSync(join(home, command), "#!/bin/sh\n" + body + "\n", { mode: 0o700 });
  const run = (job, ...args) => spawnSync("bash", [join(import.meta.dirname, "ci-pnpm-install.sh"), ...args], {
    cwd: home, encoding: "utf8", timeout: 5000,
    env: {
      ...process.env, HOME: home, PATH: home + ":" + process.env.PATH,
      CI_PROJECT_PATH: "saurick/plush-toy-erp", CI_COMMIT_REF_PROTECTED: "true", CI_COMMIT_BRANCH: "main",
      CI_PIPELINE_SOURCE: "push", CI_PROJECT_DIR: home, CI_JOB_NAME: job,
      PLUSH_PNPM_STORE_MODE: "host", PNPM_STORE_PATH: source,
    },
  });
  assert.notEqual(run("quality_web_build", "--seed").status, 0);
  const seeded = run("prepare", "--seed");
  assert.equal(seeded.status, 0, seeded.stderr);
  const installed = run("quality_web_build");
  assert.equal(installed.status, 0, installed.stderr);
  assert.match(installed.stdout, /--offline --store-dir .*\/[a-f0-9]{64} --verify-store-integrity --package-import-method=copy/u);
  writeFileSync(join(home, "web/pnpm-lock.yaml"), "other");
  assert.notEqual(run("quality_web_build").status, 0);
});

test("Security uses the bounded audit-only retry wrapper", () => {
  assert.match(source, /"node",\s*\["scripts\/qa\/pnpm-audit-retry[.]mjs"\]/u);
  assert.doesNotMatch(source, /\[\s*"--dir",\s*"web",\s*"audit",\s*"--prod"/u);
});

test("Web, Server and Browser canonical shards fan in internal lanes without rerunning resources", () => {
  assert.match(source, /loadCiQualityStageLaneSet/u);
  assert.match(source, /QA_CI_WEB_LANES = "verified"/u);
  assert.match(source, /QA_CI_SERVER_LANES = "verified"/u);
  assert.match(source, /directory: `output\/ci\/\$\{shard\}-lanes`/u);
  assert.match(source, /webLanes: shard === "web"/u);
  assert.match(source, /serverLanes: shard === "server"/u);
  assert.match(source, /browserLanes: shard === "browser"/u);
  assert.doesNotMatch(source, /plush-ci-postgres-/u);
});

test("Browser propagates only the verified shared Web build digest", () => {
  assert.match(source, /invariants[.]webBuildSha256 = lanes[.]webBuildSha256/u);
  assert.match(source, /invariants[.]browserWebBuildReadOnly = "passed"/u);
  assert.doesNotMatch(source, /output[\/]ci[\/]shards[\/]web[.]json/u);
});

test("Node shard fans in internal lanes while preserving one external shard", () => {
  assert.match(source, /loadCiNodeTestLaneSet/u);
  assert.match(source, /QA_CI_NODE_LANES = "verified"/u);
  assert.match(source, /directory: "output\/ci\/node-lanes"/u);
  assert.match(source, /nodeLanes: shard === "node"/u);
  assert.match(source, /laneCount: lanes\.laneCount/u);
  assert.match(source, /testFileCount: lanes\.testFileCount/u);
  assert.match(source, /jobs: lanes\.jobs/u);
  assert.equal(Object.hasOwn(CI_QUALITY_SHARDS, "node_core"), false);
  assert.equal(Object.hasOwn(CI_QUALITY_SHARDS, "node_release"), false);
});

test("resource shard fans in two serial lanes while preserving one external shard", () => {
  assert.match(source, /loadCiResourceTestLaneSet/u);
  assert.match(source, /QA_CI_RESOURCE_LANES = "verified"/u);
  assert.match(source, /directory: "output\/ci\/resource-lanes"/u);
  assert.match(source, /resourceLanes: shard === "resource"/u);
  assert.match(source, /caseCount: lanes\.caseCount/u);
  assert.match(source, /scenarioCount: lanes\.scenarioCount/u);
  assert.match(source, /jobs: lanes\.jobs/u);
  assert.equal(Object.hasOwn(CI_QUALITY_SHARDS, "resource_contract"), false);
  assert.equal(Object.hasOwn(CI_QUALITY_SHARDS, "resource_runtime"), false);
});

test("Node shard accepts only the tagged source-archive SHA-256 contract", () => {
  const gitSha = "a".repeat(40);
  const evidence = {
    lightCheckPassed: true,
    repositoryBoundary: { passed: true },
    commit: gitSha,
    head: gitSha,
    refIsHead: true,
    customer: "yoyoosun",
    archiveSha256: `sha256:${"b".repeat(64)}`,
  };
  assert.equal(
    hasCompleteSourceArchiveLightEvidence(evidence, {
      gitSha,
      customer: "yoyoosun",
    }),
    true,
  );
  assert.equal(
    hasCompleteSourceArchiveLightEvidence(
      { ...evidence, archiveSha256: "b".repeat(64) },
      { gitSha, customer: "yoyoosun" },
    ),
    false,
  );
});

test("Node source inventory failure identifies the broken exported navigation", () => {
  const brokenLink =
    "server/deploy/compose/prod/README.md -> ../../../../docs/customers/yoyoosun/试用环境执行手册.md";
  const error = new Error("node exited with status 1");
  error.result = {
    stderr: `[source-archive-release-check] source archive inventory check failed ${JSON.stringify({
      missingPaths: [],
      forbiddenPaths: [],
      symlinks: [],
      brokenMarkdownLinks: [brokenLink],
      environment: { password: "not-diagnostic" },
    })}\n`,
    stdout: "sensitive stdout must stay private",
  };
  const message = sourceArchiveFailureMessage(error);
  assert.match(message, /source archive inventory check failed/u);
  assert.ok(message.includes(brokenLink));
  assert.doesNotMatch(message, /not-diagnostic|environment|sensitive stdout/u);
});

test("Node source inventory failure keeps existing redaction and length limits", () => {
  const error = new Error("node exited with status 1");
  error.result = {
    stderr: `[source-archive-release-check] source archive inventory check failed ${JSON.stringify({
      missingPaths: ["https://user:private-password@example.invalid/path"],
      symlinks: ["/home/runner/private-workspace/source"],
      brokenMarkdownLinks: ["x".repeat(2000)],
    })}\n`,
  };
  const message = sourceArchiveFailureMessage(error);
  assert.ok(message.length <= 500);
  assert.match(message, /<redacted-url>/u);
  assert.match(message, /<redacted-path>/u);
  assert.doesNotMatch(message, /private-password|private-workspace/u);
});

test("Node source failure never substitutes arbitrary child logs for diagnostics", () => {
  for (const stderr of [
    "raw secret environment output",
    "[source-archive-release-check] source archive inventory check failed {invalid}",
  ]) {
    const error = new Error("node exited with status 1");
    error.result = { stderr, stdout: "raw private stdout" };
    assert.equal(sourceArchiveFailureMessage(error), "node exited with status 1");
  }
});
