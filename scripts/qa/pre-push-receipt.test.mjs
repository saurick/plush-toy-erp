import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { GITLAB_DELIVERY_PROJECT, GITLAB_DELIVERY_SSH_URL } from "../lib/gitlab-project.mjs";

import {
  PROFILE_REQUIRED_EXECUTABLES,
  PROFILE_REQUIRED_FILES,
} from "./gate-profiles.mjs";
import {
  PRE_PUSH_RECEIPT_TTL_MS,
  REMOTE_REF_QUERY_TIMEOUT_MS,
  environmentFingerprint,
  localNodeCheckDeadlineMs,
  matchesLivePushChecks,
  resolveReceiptState,
  runRemoteRefQueryWithRetry,
} from "./pre-push-receipt.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const ZERO_SHA = "0".repeat(40);

function git(root, args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
}

function commit(root, message, { allowEmpty = false } = {}) {
  git(root, ["add", "-A"]);
  const args = [
    "-c",
    "user.name=Receipt Test",
    "-c",
    "user.email=receipt@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    message,
  ];
  if (allowEmpty) args.push("--allow-empty");
  git(root, args);
  return git(root, ["rev-parse", "HEAD"]);
}

function materializeFullProfile(root) {
  const executables = new Set(PROFILE_REQUIRED_EXECUTABLES.full);
  for (const file of PROFILE_REQUIRED_FILES.full) {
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
}

function installRealReceiptFiles(root) {
  for (const file of [
    ".githooks/pre-push",
    "scripts/qa/dev-workbench-receipt.mjs",
    "scripts/qa/affected.mjs",
    "scripts/qa/gate-profiles.mjs",
    "scripts/qa/pre-push-receipt.mjs",
    "scripts/qa/secrets.mjs",
    "scripts/qa/prepare-push.sh",
    "scripts/qa/run-gate-with-receipt.mjs",
    "scripts/qa/run-test-gate.mjs",
    "scripts/qa/verify-go-test-json.mjs",
    "scripts/qa/verify-node-test-summary.mjs",
    "scripts/qa/lib/business-rule-catalog.mjs",
    "scripts/qa/lib/node-test-process.mjs",
    "scripts/qa/native/node-test-guard.c",
    "scripts/qa/native/node-test-bootstrap.cjs",
    "scripts/qa/lib/git-range.mjs",
    "scripts/qa/lib/repository-identity.mjs",
    "scripts/lib/gitlab-project.mjs",
    "scripts/lib/stable-json.mjs",
    "scripts/git-hooks/pre-push.sh",
  ]) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(ROOT, file), target);
  }
  chmodSync(path.join(root, ".githooks/pre-push"), 0o755);
  chmodSync(path.join(root, "scripts/qa/prepare-push.sh"), 0o755);
  chmodSync(path.join(root, "scripts/git-hooks/pre-push.sh"), 0o755);
}

function installGateStubs(root) {
  writeFileSync(path.join(root, "scripts/qa/db-guard.sh"), [
    "set -eu",
    'echo "$QA_BASE_RANGE" >> "$(git rev-parse --git-dir)/db-ranges.txt"',
    'git -c diff.autoRefreshIndex=false diff --quiet --diff-filter=MDR "$QA_BASE_RANGE" -- server/internal/data/model/migrate',
  ].join("\n"), { mode: 0o755 });
  writeFileSync(
    path.join(root, "scripts/qa/affected.mjs"),
    `#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function buildAffectedPlan(files) {
  const changedFiles = [...new Set(files)].sort();
  const focused = changedFiles.length > 0 && changedFiles.every((file) => file.endsWith(".md"));
  return {
    changedFiles,
    prePushNodeTests: changedFiles
      .flatMap((file) => file.endsWith(".test.mjs") ? [file] : file.startsWith("web/src/") && file.endsWith(".mjs") ? [file.replace(/\\.mjs$/u, ".test.mjs")] : [])
      .filter((file) => existsSync(file)),
    affectedScopes: focused ? ["T0", "T1"] : ["T0"],
    maxAffectedScope: focused ? "T1" : "T0",
    commands: focused
      ? [{ id: "docs", scope: "T1", cwd: ".", bin: "node", args: ["--version"], reasons: changedFiles }]
      : [{ id: "full", scope: "LOCAL_FULL", cwd: ".", bin: "bash", args: ["scripts/qa/full.sh"], reasons: changedFiles }],
    followUps: [],
    localGate: focused ? "focused" : "full",
    prePushGate: "bash scripts/qa/prepare-push.sh",
  };
}

export function selectPrePushProfile(plan, { forceFull = false } = {}) {
  const recommendedProfile = plan.localGate === "full" ? "full" : "affected";
  const profile = forceFull ? "full" : recommendedProfile;
  return {
    profile,
    recommendedProfile,
    requiresFullConfirmation: recommendedProfile === "full" && !forceFull,
    requiresManagedDatabase: profile === "full",
    reasons: recommendedProfile === "full" ? ["local_gate_full"] : forceFull ? ["explicit_full"] : [],
  };
}

function main() {
  const args = process.argv.slice(2);
  const range = args[args.indexOf("--base") + 1] || "default";
  const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], { encoding: "utf8" }).trim();
  appendFileSync(path.join(gitDir, "affected-ranges.txt"), range + "\\n");
  if (process.env.FAIL_AFFECTED === "1") process.exit(9);
  if (process.env.MUTATE_AFFECTED_DIRTY === "1") writeFileSync("affected-dirty.txt", "dirty\\n");
  console.log("[qa:affected] status=complete");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
`,
    "utf8",
  );
  writeFileSync(
    path.join(root, "scripts/qa/full.sh"),
    `#!/usr/bin/env bash
set -euo pipefail
git_dir="$(git rev-parse --git-dir)"
printf '%s\\n' "\${QA_BASE_RANGE:-default}" >> "$git_dir/full-ranges.txt"
printf '%s\\n' "\${QA_DB_GUARD_RANGE:-default}" >> "$git_dir/db-guard-ranges.txt"
if [[ "\${FAIL_FULL:-0}" == "1" ]]; then exit 9; fi
if [[ "\${MUTATE_FULL_DIRTY:-0}" == "1" ]]; then printf 'dirty\\n' >> tracked.txt; fi
if [[ "\${MUTATE_FULL_HEAD:-0}" == "1" ]]; then
  git -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false commit --allow-empty -qm moved-head
fi
if [[ "\${MUTATE_REMOTE:-0}" == "1" ]]; then git push --quiet origin HEAD:refs/heads/main; fi
for stage in environment_profile shared secrets web server resource_sensitive_node critical_postgres browser govulncheck; do
  printf '%s\\n' "[qa:stage] gate=full id=\$stage status=passed durationMs=1"
done
printf '%s\\n' '[qa:parallel] gate=full ids=shared,web,server status=passed durationMs=1'
printf '%s\\n' '[qa:test-gate] status=complete tests=1 pass=1 fail=0 skipped=0'
`,
    "utf8",
  );
  writeFileSync(
    path.join(root, "scripts/qa/secrets.sh"),
    `#!/usr/bin/env bash
set -euo pipefail
git_dir="$(git rev-parse --git-dir)"
printf '%s\\n' "\${QA_BASE_RANGE:-default}" >> "$git_dir/secret-ranges.txt"
if [[ "\${FAIL_RANGE:-}" == "\${QA_BASE_RANGE:-default}" ]]; then exit 8; fi
`,
    "utf8",
  );
  chmodSync(path.join(root, "scripts/qa/full.sh"), 0o755);
  chmodSync(path.join(root, "scripts/qa/secrets.sh"), 0o755);
}

function cleanEnvironment(overrides = {}) {
  const env = { ...STABLE_RECEIPT_TOOLS.env, ...overrides };
  for (const key of [
    "QA_BASE_RANGE",
    "QA_DB_GUARD_RANGE",
    "QA_GATE_COVERAGE_RECEIPT",
    "QA_GATE_ORCHESTRATOR",
    "SKIP_PRE_PUSH",
    "SKIP_DB_GUARD",
    "SKIP_ERROR_CODE_SYNC",
    "SKIP_ERROR_CODE_GUARD",
    "ERROR_CODE_GUARD_STAGED_ONLY",
    "SKIP_SECRETS_SCAN",
    "SECRETS_STAGED_ONLY",
    "SKIP_GOVULNCHECK",
    "STRICT_SKIP_SHELLCHECK",
    "STRICT_SKIP_SHFMT",
    "STRICT_SKIP_GOVULNCHECK",
    "STYLE_L1_BASE_URL",
    "FAIL_FULL",
    "FAIL_AFFECTED",
    "MUTATE_AFFECTED_DIRTY",
    "MUTATE_FULL_DIRTY",
    "MUTATE_FULL_HEAD",
    "MUTATE_REMOTE",
    "FAIL_RANGE",
    "QA_BROWSER_SCENARIOS",
    "NODE_TEST_CONTEXT",
  ]) {
    if (!(key in overrides)) delete env[key];
  }
  if (!("DISPOSABLE_DATABASE_BASE_URL" in overrides)) {
    env.DISPOSABLE_DATABASE_BASE_URL =
      "postgres://postgres:fixture-password@127.0.0.1:55439/postgres?sslmode=disable";
  }
  return env;
}

function createStableReceiptEnvironment(baseEnvironment) {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-tools-"));
  const bin = path.join(root, "bin");
  mkdirSync(bin, { recursive: true });
  const gitExecutable = execFileSync(
    "/bin/sh",
    ["-c", "command -v git"],
    {
      encoding: "utf8",
      env: baseEnvironment,
    },
  ).trim();
  assert.equal(path.isAbsolute(gitExecutable), true);
  symlinkSync(gitExecutable, path.join(bin, "git"));
  for (const command of [
    "atlas",
    "gitleaks",
    "go",
    "govulncheck",
    "pnpm",
    "psql",
  ]) {
    const executable = path.join(bin, command);
    writeFileSync(
      executable,
      `#!/bin/sh\nprintf '%s\\n' '${command} stable-test-version'\n`,
      "utf8",
    );
    chmodSync(executable, 0o755);
  }
  return {
    env: {
      ...baseEnvironment,
      PATH: `${bin}${path.delimiter}${baseEnvironment.PATH}`,
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

const STABLE_RECEIPT_TOOLS = createStableReceiptEnvironment(process.env);
after(() => STABLE_RECEIPT_TOOLS.cleanup());

function createFixture({
  changePath = "tracked.txt",
  baseContent = "base\n",
  headContent = "head\n",
  canonical = false,
} = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-repo-"));
  const remote = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-remote-"));
  git(root, ["init", "-q", "-b", "main"]);
  git(remote, ["init", "--bare", "-q"]);
  git(root, ["remote", "add", "origin", remote]);
  materializeFullProfile(root);
  installRealReceiptFiles(root);
  installGateStubs(root);
  mkdirSync(path.dirname(path.join(root, changePath)), { recursive: true });
  writeFileSync(path.join(root, changePath), baseContent, "utf8");
  const remoteSha = commit(root, "base");
  git(root, [
    "-c",
    "core.hooksPath=/dev/null",
    "push",
    "--quiet",
    "origin",
    `${remoteSha}:refs/heads/main`,
  ]);
  writeFileSync(path.join(root, changePath), headContent, "utf8");
  const localSha = commit(root, "head");
  let location = remote;
  if (canonical) {
    location = `${GITLAB_DELIVERY_SSH_URL}/${GITLAB_DELIVERY_PROJECT}.git`;
    // Preserve the real push URL seen by Git and its hook; only the fixture's
    // SSH transport is redirected to its disposable bare repository.
    const transport = path.join(root, ".git", "fixture-ssh");
    writeFileSync(transport, String.raw`#!/bin/sh
for argument do last="$argument"; done
case "$last" in
  git-upload-pack\ *) exec git-upload-pack "${remote}" ;;
  git-receive-pack\ *) exec git-receive-pack "${remote}" ;;
  *) exit 91 ;;
esac
`, { mode: 0o755 });
    git(root, ["config", "core.sshCommand", `"${transport}"`]);
    git(root, ["config", "ssh.variant", "ssh"]);
    git(root, ["remote", "set-url", "origin", location]);
  }
  return {
    root,
    remote,
    location,
    remoteSha,
    localSha,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
      rmSync(remote, { recursive: true, force: true });
    },
  };
}

function runPrepare(root, args = ["--full"], env = cleanEnvironment()) {
  return spawnSync("bash", ["scripts/qa/prepare-push.sh", ...args], {
    cwd: root,
    env,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}

function runHook(
  fixture,
  {
    input = `refs/heads/main ${fixture.localSha} refs/heads/main ${fixture.remoteSha}\n`,
    env = cleanEnvironment(),
    remoteName = "origin",
    remoteLocation = fixture.location,
  } = {},
) {
  return spawnSync(
    "bash",
    ["scripts/git-hooks/pre-push.sh", remoteName, remoteLocation],
    {
      cwd: fixture.root,
      input,
      env,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  );
}

function runRealGitPush(fixture, { env = cleanEnvironment() } = {}) {
  git(fixture.root, [
    "config",
    "core.hooksPath",
    path.join(fixture.root, ".githooks"),
  ]);
  return spawnSync("git", ["push", "--porcelain", "origin", "main"], {
    cwd: fixture.root,
    env,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}

function gitStateFile(root, name) {
  return path.join(root, ".git", name);
}

function readLines(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, stableValue(nested)]),
    );
  }
  return value;
}

function resignReceipt(state, mutate) {
  const receipt = JSON.parse(readFileSync(state.receiptPath, "utf8"));
  mutate(receipt);
  const { signature: _signature, ...payload } = receipt;
  const key = readFileSync(state.keyPath);
  receipt.signature = {
    contract: "hmac-sha256/v1",
    keyId: receipt.signature.keyId,
    value: createHmac("sha256", key)
      .update(JSON.stringify(stableValue(payload)))
      .digest("hex"),
  };
  writeFileSync(state.receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, {
    mode: 0o600,
  });
}

test("remote ref query retries only bounded transient transport failures", () => {
  const attempts = [];
  const delays = [];
  const result = runRemoteRefQueryWithRetry(
    "/repo",
    ["ls-remote", "--refs", "origin", "refs/heads/main"],
    {
      runner(_root, args, options) {
        attempts.push({ args, options });
        if (attempts.length < 3) {
          throw Object.assign(new Error("transient"), {
            detail:
              attempts.length === 1
                ? "git ls-remote failed: Connection to host port 443 timed out"
                : "git ls-remote failed: spawnSync git ETIMEDOUT",
            reason: "remote_ref_query_failed",
          });
        }
        return `${"a".repeat(40)}\trefs/heads/main\n`;
      },
      wait: (delayMs) => delays.push(delayMs),
    },
  );
  assert.equal(result, `${"a".repeat(40)}\trefs/heads/main\n`);
  assert.equal(attempts.length, 3);
  assert.deepEqual(delays, [250, 750]);
  assert.deepEqual(attempts[0].options, {
    reason: "remote_ref_query_failed",
    timeout: REMOTE_REF_QUERY_TIMEOUT_MS,
  });

  let authorizationAttempts = 0;
  assert.throws(
    () =>
      runRemoteRefQueryWithRetry("/repo", ["ls-remote", "origin"], {
        runner() {
          authorizationAttempts += 1;
          throw Object.assign(new Error("denied"), {
            detail: "git ls-remote failed: Permission denied (publickey)",
            reason: "remote_ref_query_failed",
          });
        },
        wait: () => assert.fail("authorization failures must not retry"),
      }),
    /denied/u,
  );
  assert.equal(authorizationAttempts, 1);
});

test("prepare wrapper exposes help without running full or creating receipt state", () => {
  const fixture = createFixture();
  try {
    const result = runPrepare(fixture.root, ["--help"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /prepare-push\.sh/u);
    assert.match(
      result.stdout,
      /origin refs\/heads\/main -> refs\/heads\/main/u,
    );
    assert.match(result.stdout, /server-ci/u);
    assert.match(result.stdout, /GitLab exact-SHA CI/u);
    assert.match(result.stdout, /回执只授权普通非强制 push/u);
    assert.match(result.stdout, /terminal-success CI Gate/u);
    assert.doesNotMatch(result.stdout, /--review|review\/gpt/u);
    assert.doesNotMatch(result.stdout, /计划可自动闭合时执行 affected/u);
    assert.equal(
      existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
      false,
    );
    assert.equal(
      existsSync(path.join(fixture.root, ".git", "plush-qa")),
      false,
    );
  } finally {
    fixture.cleanup();
  }
});

test("removed review-only option fails closed", () => {
  const fixture = createFixture();
  try {
    const result = runPrepare(fixture.root, ["--review"]);
    assert.equal(result.status, 2, result.stderr || result.stdout);
    assert.match(result.stderr, /reason=unknown_option --review/u);
    assert.equal(
      existsSync(path.join(fixture.root, ".git", "plush-qa")),
      false,
    );
  } finally {
    fixture.cleanup();
  }
});

test("signed range evidence requires both live checks on identical inputs", () => {
  const inputs = "b".repeat(64);
  const proof = { inputs, gitLog: "passed", secrets: "passed" };
  const matches = (livePushChecks, profile = "server-ci") =>
    matchesLivePushChecks({ gate: { profile, livePushChecks } }, inputs);
  assert(matches(proof));
  assert(!matches(undefined));
  assert(!matches({ ...proof, gitLog: "failed" }));
  assert(!matches({ ...proof, secrets: "pending" }));
  assert(!matches({ ...proof, inputs: "c".repeat(64) }));
  assert(!matches(proof, "full"));
});

test("canonical main signs a server-CI receipt without local affected or full", () => {
  const fixture = createFixture({ changePath: "docs/guide.md", canonical: true });
  try {
    const env = cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" });
    const first = runPrepare(fixture.root, [], env);
    assert.equal(first.status, 0, first.stderr || first.stdout);
    assert.match(first.stdout, /status=complete profile=server-ci/u);
    const state = resolveReceiptState(fixture.root);
    const receipt = JSON.parse(readFileSync(state.receiptPath, "utf8"));
    assert.equal(receipt.gate.profile, "server-ci");
    assert.equal(receipt.gate.recommendedProfile, "affected");
    assert.deepEqual(receipt.gate.serverCiRequired, {
      contract: "plush.server-ci-required/v1",
      provider: "gitlab",
      remoteName: "origin",
      localRef: "refs/heads/main",
      remoteRef: "refs/heads/main",
      exactSha: fixture.localSha,
      requiredPipeline: "ordinary",
      requiredTerminalJob: "CI Gate",
      requiredBeforeRelease: true,
    });
    assert.equal(
      existsSync(gitStateFile(fixture.root, "affected-ranges.txt")),
      false,
    );
    assert.equal(
      existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
      false,
    );
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "secret-ranges.txt")),
      [`${fixture.remoteSha}..${fixture.localSha}`],
    );

    const second = runPrepare(fixture.root, [], env);
    assert.equal(second.status, 0, second.stderr || second.stdout);
    assert.match(second.stdout, /status=reused profile=server-ci/u);
    assert.equal(
      existsSync(gitStateFile(fixture.root, "affected-ranges.txt")),
      false,
    );

    const pushed = runHook(fixture, { env });
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
    assert.match(pushed.stdout, /coverage=receipt\+signed-range-secrets/u);
    assert.equal(readLines(gitStateFile(fixture.root, "secret-ranges.txt")).length, 1);
    // Ignored inputs are outside the clean-tree check.
    writeFileSync(gitStateFile(fixture.root, "info/exclude"), ".npmrc.local\n", { flag: "a" });
    writeFileSync(path.join(fixture.root, ".npmrc.local"), "prefer-offline=true\n");
    const changed = runHook(fixture, { env });
    assert.equal(changed.status, 0, changed.stderr);
    assert.match(changed.stdout, /coverage=receipt\+live-range-secrets/u);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "secret-ranges.txt")),
      [
        `${fixture.remoteSha}..${fixture.localSha}`,
        `${fixture.remoteSha}..${fixture.localSha}`,
      ],
    );
  } finally {
    fixture.cleanup();
  }
});

test("canonical high-risk changes keep the full recommendation but run on server CI", () => {
  const fixture = createFixture({ canonical: true });
  try {
    const result = runPrepare(
      fixture.root,
      [],
      cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" }),
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /status=complete profile=server-ci/u);
    const receipt = JSON.parse(
      readFileSync(resolveReceiptState(fixture.root).receiptPath, "utf8"),
    );
    assert.equal(receipt.gate.recommendedProfile, "full");
    assert.equal(
      existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
      false,
    );
    assert.equal(
      existsSync(gitStateFile(fixture.root, "affected-ranges.txt")),
      false,
    );
  } finally {
    fixture.cleanup();
  }
});

test("canonical pushes check previously pushed SQL against the remote tip before signing", () => {
  const fixture = createFixture({
    canonical: true,
    changePath: "server/internal/data/model/migrate/20261201000000_example.sql",
    baseContent: "SELECT 1;\n", headContent: "SELECT 2;\n",
  });
  try {
    const result = runPrepare(fixture.root, [], cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" }));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /database_guard_failed/u);
    assert.deepEqual(readLines(gitStateFile(fixture.root, "db-ranges.txt")),
      [`${fixture.remoteSha}..${fixture.localSha}`]);
    assert.equal(existsSync(resolveReceiptState(fixture.root).receiptPath), false);
  } finally {
    fixture.cleanup();
  }
});

const LOCAL_TEST_PATH = "web/src/local-check.test.mjs";
const LOCAL_TEST_SOURCE = `import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import test from "node:test";

test("local push candidate", { skip: process.env.LOCAL_SKIP === "1" }, () => {
  appendFileSync(".git/local-node-runs.txt", "executed\\n");
  if (process.env.LOCAL_DIRTY === "1") writeFileSync("local-dirty.txt", "dirty\\n");
  assert.notEqual(process.env.LOCAL_FAIL, "1", "candidate failed");
});
`;

test("local Node check deadline preserves the small batch budget and bounds large batches", () => {
  assert.equal(localNodeCheckDeadlineMs(1), 120_000);
  assert.equal(localNodeCheckDeadlineMs(149), 298_000);
  assert.equal(localNodeCheckDeadlineMs(500), 300_000);
});

test("canonical prepare runs real local tests once and signs their selection", () => {
  const fixture = createFixture({
    canonical: true,
    changePath: LOCAL_TEST_PATH,
    baseContent: LOCAL_TEST_SOURCE,
    headContent: `${LOCAL_TEST_SOURCE}\n// candidate\n`,
  });
  try {
    const env = cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" });
    const prepared = runPrepare(fixture.root, [], env);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    assert.match(prepared.stdout, /label=pre-push-local status=complete tests=1 pass=1 fail=0 skipped=0/u);
    const receipt = JSON.parse(readFileSync(resolveReceiptState(fixture.root).receiptPath, "utf8"));
    assert.deepEqual(receipt.gate.localNodeChecks, {
      contract: "plush.pre-push-local-node-checks/v2",
      tests: [LOCAL_TEST_PATH],
      batchSize: 50,
      concurrency: 4,
      timeoutMs: 120_000,
    });
    assert.equal(receipt.gate.recommendedProfile, "full");
    assert.equal(existsSync(gitStateFile(fixture.root, "full-ranges.txt")), false);
    assert.equal(existsSync(gitStateFile(fixture.root, "affected-ranges.txt")), false);

    const reused = runPrepare(fixture.root, [], env);
    assert.equal(reused.status, 0, reused.stderr || reused.stdout);
    assert.match(reused.stdout, /status=reused/u);
    const pushed = runHook(fixture, { env });
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
    assert.deepEqual(readLines(gitStateFile(fixture.root, "local-node-runs.txt")), ["executed"]);
  } finally {
    fixture.cleanup();
  }
});

test("a failing last batch prevents signing and the next preparation reruns every file exactly once", () => {
  const fixture = createFixture({ canonical: true });
  try {
    const files = Array.from({ length: 51 }, (_, i) => `web/src/local-${String(i).padStart(2, "0")}.test.mjs`);
    mkdirSync(path.join(fixture.root, "web/src"), { recursive: true });
    for (const file of files) {
      const source = LOCAL_TEST_SOURCE.replace("executed", file)
        .replace("process.env.LOCAL_FAIL", file === files.at(-1) ? "process.env.LOCAL_FAIL" : "undefined");
      writeFileSync(path.join(fixture.root, file), source);
    }
    fixture.localSha = commit(fixture.root, "batch boundary");
    const state = resolveReceiptState(fixture.root);
    const runs = gitStateFile(fixture.root, "local-node-runs.txt");
    const env = cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" });
    const failed = runPrepare(fixture.root, [], { ...env, LOCAL_FAIL: "1" });
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /reason=local_node_checks_failed/u);
    assert.match(failed.stdout, /batch=1\/2 files=50[\s\S]*tests=50 pass=50[\s\S]*batch=2\/2 files=1\b/u);
    assert.deepEqual(readLines(runs).sort(), files);
    assert.equal(existsSync(state.receiptPath), false);

    const passed = runPrepare(fixture.root, [], env);
    assert.equal(passed.status, 0, passed.stderr || passed.stdout);
    assert.deepEqual(readLines(runs).slice(files.length).sort(), files);
    const receipt = JSON.parse(readFileSync(state.receiptPath, "utf8"));
    assert.deepEqual(receipt.gate.localNodeChecks.tests, files);
    assert.equal(receipt.gate.localNodeChecks.batchSize, 50);
    const pushed = runHook(fixture, { env });
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
    assert.equal(readLines(runs).length, 2 * files.length);
  } finally {
    fixture.cleanup();
  }
});

test("local failure, skip, zero execution and source drift never sign a receipt", () => {
  for (const [source, overrides, reason, diagnostic] of [
    [LOCAL_TEST_SOURCE, { LOCAL_FAIL: "1" }, "local_node_checks_failed", /failedTests=\["local push candidate"\]/u],
    [LOCAL_TEST_SOURCE, { LOCAL_SKIP: "1" }, "local_node_checks_failed", /skipped=1/u],
    ["import { describe } from 'node:test'; describe('empty suite', () => {});\n", {}, "local_node_checks_failed", /tests=0/u],
    [LOCAL_TEST_SOURCE, { LOCAL_DIRTY: "1" }, "worktree_changed_during_gate", /tests=1 pass=1/u],
  ]) {
    const fixture = createFixture({
      canonical: true,
      changePath: LOCAL_TEST_PATH,
      baseContent: source,
      headContent: `${source}\n// candidate\n`,
    });
    try {
      const result = runPrepare(fixture.root, [], cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "", ...overrides }));
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, new RegExp(`reason=${reason}`, "u"));
      assert.match(`${result.stdout}\n${result.stderr}`, diagnostic);
      assert.equal(existsSync(resolveReceiptState(fixture.root).receiptPath), false);
    } finally {
      fixture.cleanup();
    }
  }
});

test("the hook refuses modified local coverage and the previous gate contract", () => {
  const fixture = createFixture({
    canonical: true,
    changePath: LOCAL_TEST_PATH,
    baseContent: LOCAL_TEST_SOURCE,
    headContent: `${LOCAL_TEST_SOURCE}\n// candidate\n`,
  });
  try {
    const env = cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" });
    const prepared = runPrepare(fixture.root, [], env);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const state = resolveReceiptState(fixture.root);
    const validReceipt = readFileSync(state.receiptPath, "utf8");
    for (const [mutate, reason] of [
      [(receipt) => { receipt.gate.localNodeChecks.tests = []; }, "receipt_profile_mismatch"],
      [(receipt) => { receipt.gate.localNodeChecks.batchSize = 51; }, "receipt_profile_mismatch"],
      [(receipt) => { receipt.gate.localNodeChecks.contract = "plush.pre-push-local-node-checks/v1"; }, "receipt_profile_mismatch"],
      [(receipt) => { receipt.gate.localNodeChecks.timeoutMs = 0; }, "receipt_profile_mismatch"],
      [(receipt) => { delete receipt.gate.localNodeChecks; }, "receipt_profile_mismatch"],
      [(receipt) => { receipt.gate.contract = "plush.pre-push-gate-tree/v6"; }, "receipt_gate_contract_mismatch"],
    ]) {
      writeFileSync(state.receiptPath, validReceipt);
      resignReceipt(state, mutate);
      const pushed = runHook(fixture, { env });
      assert.equal(pushed.status, 2, pushed.stderr || pushed.stdout);
      assert.match(pushed.stderr, new RegExp(`reason=${reason}`, "u"));
    }
    assert.deepEqual(readLines(gitStateFile(fixture.root, "local-node-runs.txt")), ["executed"]);
  } finally {
    fixture.cleanup();
  }
});

test("noncanonical high-risk changes still require explicit full", () => {
  const fixture = createFixture();
  try {
    const result = runPrepare(
      fixture.root,
      ["--ref", "refs/heads/main:refs/heads/topic"],
      cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" }),
    );
    assert.equal(result.status, 2, result.stderr || result.stdout);
    assert.match(result.stderr, /reason=full_confirmation_required/u);
    assert.match(result.stderr, /prepare-push\.sh --full/u);
    assert.equal(
      existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
      false,
    );
  } finally {
    fixture.cleanup();
  }
});

test("server-CI metadata is signed and recomputed by the hook", () => {
  const fixture = createFixture({ changePath: "docs/guide.md", canonical: true });
  try {
    const env = cleanEnvironment({ DISPOSABLE_DATABASE_BASE_URL: "" });
    const prepared = runPrepare(fixture.root, [], env);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const state = resolveReceiptState(fixture.root);
    resignReceipt(state, (receipt) => {
      receipt.gate.serverCiRequired.exactSha = fixture.remoteSha;
    });
    const pushed = runHook(fixture, { env });
    assert.equal(pushed.status, 2, pushed.stderr || pushed.stdout);
    assert.match(pushed.stderr, /reason=receipt_profile_mismatch/u);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "secret-ranges.txt")),
      [`${fixture.remoteSha}..${fixture.localSha}`],
    );
  } finally {
    fixture.cleanup();
  }
});

test("origin/main on a bare repository does not delegate QA to GitLab", (t) => {
  const fixture = createFixture({ changePath: "docs/guide.md" });
  t.after(fixture.cleanup);
  const result = runPrepare(fixture.root, []);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /status=complete profile=affected/u);
  const receipt = JSON.parse(readFileSync(resolveReceiptState(fixture.root).receiptPath, "utf8"));
  assert.equal(receipt.push.canonicalGitlab, false);
  assert.equal(receipt.gate.serverCiRequired, null);
});

test("prepare reads the push URL ref and refuses a different hook destination or multiple push URLs", (t) => {
  const fixture = createFixture({ changePath: "docs/guide.md" });
  t.after(fixture.cleanup);
  const target = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-push-url-"));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  git(fixture.root, ["clone", "--quiet", "--bare", fixture.root, target]);
  const pushBase = fixture.localSha;
  writeFileSync(path.join(fixture.root, "docs/guide.md"), "push candidate\n");
  const head = commit(fixture.root, "push URL candidate");
  git(fixture.root, ["remote", "set-url", "--push", "origin", target]);
  const result = runPrepare(fixture.root, []);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const receipt = JSON.parse(readFileSync(resolveReceiptState(fixture.root).receiptPath, "utf8"));
  assert.equal(receipt.push.aggregateRange, `${pushBase}..${head}`);
  const input = `refs/heads/main ${head} refs/heads/main ${pushBase}\n`;
  const wrong = runHook(fixture, { input });
  assert.match(wrong.stderr, /reason=push_location_mismatch/u);
  const verified = runHook(fixture, { input, remoteLocation: target });
  assert.equal(verified.status, 0, verified.stderr || verified.stdout);
  git(fixture.root, ["remote", "set-url", "--add", "--push", "origin", fixture.remote]);
  const multi = runPrepare(fixture.root, []);
  assert.match(multi.stderr, /reason=single_push_url_required/u);
});

test("affected failures and repository drift never produce a push receipt", () => {
  for (const [name, overrides, reason] of [
    ["failure", { FAIL_AFFECTED: "1" }, "affected_gate_failed"],
    [
      "dirty drift",
      { MUTATE_AFFECTED_DIRTY: "1" },
      "worktree_changed_during_gate",
    ],
  ]) {
    const fixture = createFixture({ changePath: "docs/guide.md" });
    try {
      git(fixture.root, ["remote", "add", "mirror", fixture.remote]);
      const result = runPrepare(
        fixture.root,
        ["--remote", "mirror", "--ref", "refs/heads/main:refs/heads/main"],
        cleanEnvironment({
          DISPOSABLE_DATABASE_BASE_URL: "",
          ...overrides,
        }),
      );
      assert.notEqual(result.status, 0, name);
      assert.match(result.stderr, new RegExp(`reason=${reason}`, "u"), name);
      assert.equal(
        existsSync(resolveReceiptState(fixture.root).receiptPath),
        false,
        name,
      );
    } finally {
      fixture.cleanup();
    }
  }
});

test("prepare runs full once before push and hook only runs live range gates", () => {
  const fixture = createFixture();
  try {
    const prepared = runPrepare(fixture.root);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const state = resolveReceiptState(fixture.root);
    assert.equal(existsSync(state.receiptPath), true);
    assert.equal(existsSync(state.keyPath), true);
    assert.equal(statSync(state.receiptPath).mode & 0o777, 0o600);
    assert.equal(statSync(state.keyPath).mode & 0o777, 0o600);
    assert.equal(
      path.relative(state.commonDir, state.receiptPath).startsWith(".."),
      false,
    );
    assert.equal(
      readLines(gitStateFile(fixture.root, "full-ranges.txt")).length,
      1,
    );

    const pushed = runHook(fixture);
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
    assert.match(pushed.stdout, /coverage=receipt\+live-range-secrets/u);
    assert.deepEqual(readLines(gitStateFile(fixture.root, "full-ranges.txt")), [
      `${fixture.remoteSha}..${fixture.localSha}`,
    ]);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "db-guard-ranges.txt")),
      [`${fixture.remoteSha}..${fixture.localSha}`],
    );
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "secret-ranges.txt")),
      [`${fixture.remoteSha}..${fixture.localSha}`],
    );
    assert.equal(
      readdirSync(state.stateDir).some((file) => file.endsWith(".tmp")),
      false,
    );
  } finally {
    fixture.cleanup();
  }
});

test("a second prepare with the same fingerprint reuses the valid full receipt", () => {
  const fixture = createFixture();
  try {
    const first = runPrepare(fixture.root);
    assert.equal(first.status, 0, first.stderr || first.stdout);
    assert.match(first.stdout, /status=complete profile=full/u);

    const second = runPrepare(fixture.root);
    assert.equal(second.status, 0, second.stderr || second.stdout);
    assert.match(second.stdout, /status=reused profile=full/u);
    assert.deepEqual(readLines(gitStateFile(fixture.root, "full-ranges.txt")), [
      `${fixture.remoteSha}..${fixture.localSha}`,
    ]);

    const pushed = runHook(fixture);
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
  } finally {
    fixture.cleanup();
  }
});

test("a real Git push PATH prefix preserves the prepared environment", () => {
  const fixture = createFixture();
  try {
    const env = cleanEnvironment();
    const gitExecPath = git(fixture.root, ["--exec-path"]);
    const baseline = environmentFingerprint(fixture.root, env);
    assert.equal(
      environmentFingerprint(fixture.root, {
        ...env,
        PATH: `${gitExecPath}${path.delimiter}${env.PATH}`,
      }),
      baseline,
    );
    assert.notEqual(
      environmentFingerprint(fixture.root, {
        ...env,
        PATH: `${fixture.root}${path.delimiter}${env.PATH}`,
      }),
      baseline,
    );

    const prepared = runPrepare(fixture.root, ["--full"], env);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const pushed = runRealGitPush(fixture, { env });
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
    assert.deepEqual(readLines(gitStateFile(fixture.root, "full-ranges.txt")), [
      `${fixture.remoteSha}..${fixture.localSha}`,
    ]);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "secret-ranges.txt")),
      [`${fixture.remoteSha}..${fixture.localSha}`],
    );
    assert.equal(
      git(fixture.remote, ["rev-parse", "refs/heads/main"]),
      fixture.localSha,
    );
  } finally {
    fixture.cleanup();
  }
});

test("a wrapped Git exec-path prefix is normalized through the base PATH", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-git-path-"));
  const wrapperBin = path.join(root, "wrapper-bin");
  const execPath = path.join(root, "git-exec-path");
  mkdirSync(wrapperBin, { recursive: true });
  mkdirSync(execPath, { recursive: true });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    path.join(wrapperBin, "git"),
    '#!/bin/sh\n[ "$1" = --exec-path ] || exit 9\nprintf \'%s\\n\' "$FAKE_GIT_EXEC_PATH"\n',
    "utf8",
  );
  writeFileSync(
    path.join(execPath, "git"),
    "#!/bin/sh\n[ \"$1\" = --exec-path ] || exit 9\nprintf '%s\\n' /broken/git-core\n",
    "utf8",
  );
  chmodSync(path.join(wrapperBin, "git"), 0o755);
  chmodSync(path.join(execPath, "git"), 0o755);

  const baseEnvironment = cleanEnvironment({
    FAKE_GIT_EXEC_PATH: execPath,
    PATH: `${wrapperBin}${path.delimiter}${STABLE_RECEIPT_TOOLS.env.PATH}`,
  });
  const baseline = environmentFingerprint(root, baseEnvironment);
  assert.equal(
    environmentFingerprint(root, {
      ...baseEnvironment,
      PATH: `${execPath}${path.delimiter}${baseEnvironment.PATH}`,
    }),
    baseline,
  );
});

test("environment fingerprint reads tool versions from the supplied PATH", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-tool-env-"));
  const bin = path.join(root, "bin");
  const executable = path.join(bin, "gitleaks");
  mkdirSync(bin, { recursive: true });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    executable,
    "#!/bin/sh\nprintf '%s\\n' 'gitleaks supplied-path-v1'\n",
    "utf8",
  );
  chmodSync(executable, 0o755);
  const environment = cleanEnvironment({
    PATH: `${bin}${path.delimiter}${STABLE_RECEIPT_TOOLS.env.PATH}`,
  });
  const first = environmentFingerprint(root, environment);
  writeFileSync(
    executable,
    "#!/bin/sh\nprintf '%s\\n' 'gitleaks supplied-path-v2'\n",
    "utf8",
  );
  const second = environmentFingerprint(root, environment);
  assert.notEqual(second, first);
});

test(
  "an unchanged govulncheck version survives one slow version probe",
  { timeout: 30_000 },
  (t) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-env-"));
    const bin = path.join(root, "bin");
    const executable = path.join(bin, "govulncheck");
    mkdirSync(bin, { recursive: true });
    t.after(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(
      executable,
      "#!/bin/sh\nsleep 6\nprintf '%s\\n' 'Go: stable-test-version'\n",
      "utf8",
    );
    chmodSync(executable, 0o755);
    const environment = cleanEnvironment({
      PATH: `${bin}${path.delimiter}${STABLE_RECEIPT_TOOLS.env.PATH}`,
    });
    const slow = environmentFingerprint(root, environment);
    writeFileSync(
      executable,
      "#!/bin/sh\nprintf '%s\\n' 'Go: stable-test-version'\n",
      "utf8",
    );
    const fast = environmentFingerprint(root, environment);
    assert.equal(slow, fast);
  },
);

test("hook without a receipt fails fast and never opens the full fallback", () => {
  const fixture = createFixture();
  try {
    const pushed = runHook(fixture);
    assert.equal(pushed.status, 2, pushed.stderr || pushed.stdout);
    assert.match(pushed.stderr, /reason=receipt_missing/u);
    assert.equal(
      existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
      false,
    );
    assert.equal(
      existsSync(gitStateFile(fixture.root, "secret-ranges.txt")),
      false,
    );
  } finally {
    fixture.cleanup();
  }
});

test("detached HEAD requires an explicit ref plan before full can run", () => {
  const fixture = createFixture();
  try {
    git(fixture.root, ["checkout", "--detach", "-q", fixture.localSha]);
    const prepared = runPrepare(fixture.root);
    assert.equal(prepared.status, 2, prepared.stderr || prepared.stdout);
    assert.match(prepared.stderr, /reason=detached_head_requires_refspec/u);
    assert.equal(
      existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
      false,
    );
  } finally {
    fixture.cleanup();
  }
});

test("receipt state cannot escape the Git common directory through a symlink", () => {
  const fixture = createFixture();
  const outside = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-outside-"));
  try {
    symlinkSync(outside, path.join(fixture.root, ".git", "plush-qa"), "dir");
    const prepared = runPrepare(fixture.root);
    assert.equal(prepared.status, 2, prepared.stderr || prepared.stdout);
    assert.match(prepared.stderr, /reason=unsafe_receipt_state_path/u);
    assert.equal(
      existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
      false,
    );
    assert.deepEqual(readdirSync(outside), []);
  } finally {
    fixture.cleanup();
    rmSync(outside, { recursive: true, force: true });
  }
});

test("a first same-name mirror keeps full-history secrets while live hygiene uses the distinct tracked upstream", () => {
  const fixture = createFixture({ baseContent: "historical whitespace  \n" });
  const mirror = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-mirror-"));
  try {
    git(mirror, ["init", "--bare", "-q"]);
    git(fixture.root, ["remote", "add", "mirror", mirror]);
    git(fixture.root, ["config", "branch.main.remote", "origin"]);
    git(fixture.root, ["config", "branch.main.merge", "refs/heads/main"]);
    git(fixture.root, [
      "update-ref",
      "refs/remotes/origin/main",
      fixture.remoteSha,
    ]);

    const prepared = runPrepare(fixture.root, [
      "--full",
      "--remote",
      "mirror",
      "--ref",
      "refs/heads/main:refs/heads/main",
    ]);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const emptyTree = git(fixture.root, [
      "hash-object",
      "-t",
      "tree",
      "/dev/null",
    ]);
    const aggregateRange = `${emptyTree}..${fixture.localSha}`;
    const databaseRange = `${fixture.remoteSha}..${fixture.localSha}`;
    assert.deepEqual(readLines(gitStateFile(fixture.root, "full-ranges.txt")), [
      aggregateRange,
    ]);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "db-guard-ranges.txt")),
      [databaseRange],
    );

    const state = resolveReceiptState(fixture.root);
    const receipt = JSON.parse(readFileSync(state.receiptPath, "utf8"));
    assert.deepEqual(receipt.gate.databaseGuard, {
      mode: "tracked-upstream",
      range: databaseRange,
      baseRef: "refs/remotes/origin/main",
      baseSha: fixture.remoteSha,
      sourceRemote: "origin",
      sourceRemoteUrlSha256: receipt.gate.databaseGuard.sourceRemoteUrlSha256,
    });
    assert.match(
      receipt.gate.databaseGuard.sourceRemoteUrlSha256,
      /^[0-9a-f]{64}$/u,
    );
    assert.deepEqual(receipt.gate.liveChecks, {
      contract: "plush.live-push-checks/v1",
      refs: [
        {
          localRef: "refs/heads/main",
          remoteRef: "refs/heads/main",
          gitLogMode: "tracked-upstream",
          gitLogRange: databaseRange,
          gitLogBaseRef: "refs/remotes/origin/main",
          gitLogBaseSha: fixture.remoteSha,
          secretsRange: fixture.localSha,
        },
      ],
    });

    const pushed = runHook(fixture, {
      input: `refs/heads/main ${fixture.localSha} refs/heads/main ${ZERO_SHA}\n`,
      remoteName: "mirror",
      remoteLocation: mirror,
    });
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "secret-ranges.txt")),
      [fixture.localSha],
    );
  } finally {
    fixture.cleanup();
    rmSync(mirror, { recursive: true, force: true });
  }
});

test("a first same-name mirror still blocks whitespace introduced after the tracked upstream", () => {
  const fixture = createFixture({ headContent: "new whitespace  \n" });
  const mirror = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-mirror-"));
  try {
    git(mirror, ["init", "--bare", "-q"]);
    git(fixture.root, ["remote", "add", "mirror", mirror]);
    git(fixture.root, ["config", "branch.main.remote", "origin"]);
    git(fixture.root, ["config", "branch.main.merge", "refs/heads/main"]);
    git(fixture.root, [
      "update-ref",
      "refs/remotes/origin/main",
      fixture.remoteSha,
    ]);

    const prepared = runPrepare(fixture.root, [
      "--full",
      "--remote",
      "mirror",
      "--ref",
      "refs/heads/main:refs/heads/main",
    ]);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const pushed = runHook(fixture, {
      input: `refs/heads/main ${fixture.localSha} refs/heads/main ${ZERO_SHA}\n`,
      remoteName: "mirror",
      remoteLocation: mirror,
    });
    assert.equal(pushed.status, 2, pushed.stderr || pushed.stdout);
    assert.match(pushed.stderr, /reason=git_log_check_failed/u);
    assert.equal(
      existsSync(gitStateFile(fixture.root, "secret-ranges.txt")),
      false,
    );
  } finally {
    fixture.cleanup();
    rmSync(mirror, { recursive: true, force: true });
  }
});

test("a first mirror push fails closed when its distinct tracked upstream is missing or divergent", () => {
  for (const scenario of ["missing", "divergent"]) {
    const fixture = createFixture();
    const mirror = mkdtempSync(path.join(os.tmpdir(), "plush-receipt-mirror-"));
    try {
      git(mirror, ["init", "--bare", "-q"]);
      git(fixture.root, ["remote", "add", "mirror", mirror]);
      git(fixture.root, ["config", "branch.main.remote", "origin"]);
      git(fixture.root, ["config", "branch.main.merge", "refs/heads/main"]);
      if (scenario === "missing") {
        git(fixture.root, ["update-ref", "-d", "refs/remotes/origin/main"]);
      } else {
        const tree = git(fixture.root, ["rev-parse", `${fixture.remoteSha}^{tree}`]);
        const divergentSha = git(fixture.root, [
          "-c",
          "user.name=Receipt Test",
          "-c",
          "user.email=receipt@example.invalid",
          "commit-tree",
          tree,
          "-m",
          "divergent upstream",
        ]);
        git(fixture.root, [
          "update-ref",
          "refs/remotes/origin/main",
          divergentSha,
        ]);
      }

      const prepared = runPrepare(fixture.root, [
        "--full",
        "--remote",
        "mirror",
        "--ref",
        "refs/heads/main:refs/heads/main",
      ]);
      assert.equal(prepared.status, 2, prepared.stderr || prepared.stdout);
      assert.match(
        prepared.stderr,
        new RegExp(
          `reason=database_guard_upstream_${scenario === "missing" ? "missing" : "not_ancestor"}`,
          "u",
        ),
      );
      assert.equal(
        existsSync(gitStateFile(fixture.root, "full-ranges.txt")),
        false,
      );
    } finally {
      fixture.cleanup();
      rmSync(mirror, { recursive: true, force: true });
    }
  }
});

test("new and existing refs bind one exact aggregate receipt and scan every live range", () => {
  const fixture = createFixture();
  try {
    const refspecs = [
      "--ref",
      "refs/heads/main:refs/heads/main",
      "--ref",
      "refs/heads/main:refs/heads/new",
    ];
    const prepared = runPrepare(fixture.root, ["--full", ...refspecs]);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const emptyTree = git(fixture.root, [
      "hash-object",
      "-t",
      "tree",
      "/dev/null",
    ]);
    assert.deepEqual(readLines(gitStateFile(fixture.root, "full-ranges.txt")), [
      `${emptyTree}..${fixture.localSha}`,
    ]);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "db-guard-ranges.txt")),
      [`${emptyTree}..${fixture.localSha}`],
    );

    const input = [
      `refs/heads/main ${fixture.localSha} refs/heads/main ${fixture.remoteSha}`,
      `refs/heads/main ${fixture.localSha} refs/heads/new ${ZERO_SHA}`,
      "",
    ].join("\n");
    const pushed = runHook(fixture, { input });
    assert.equal(pushed.status, 0, pushed.stderr || pushed.stdout);
    assert.deepEqual(
      readLines(gitStateFile(fixture.root, "secret-ranges.txt")),
      [`${fixture.remoteSha}..${fixture.localSha}`, fixture.localSha],
    );
  } finally {
    fixture.cleanup();
  }
});

test("failed or moving full never leaves a green receipt", () => {
  for (const [name, overrides, reason, identityChanged = false] of [
    ["full failure", { FAIL_FULL: "1" }, "full_gate_failed"],
    ["dirty after full", { MUTATE_FULL_DIRTY: "1" }, "full_gate_failed", true],
    [
      "HEAD changed after full",
      { MUTATE_FULL_HEAD: "1" },
      "full_gate_failed",
      true,
    ],
    [
      "remote changed after full",
      { MUTATE_REMOTE: "1" },
      "remote_changed_during_gate",
    ],
  ]) {
    const fixture = createFixture();
    try {
      const result = runPrepare(
        fixture.root,
        ["--full"],
        cleanEnvironment(overrides),
      );
      assert.notEqual(result.status, 0, name);
      assert.match(result.stderr, new RegExp(`reason=${reason}`, "u"), name);
      const state = resolveReceiptState(fixture.root);
      if (identityChanged) {
        const fullReceipt = JSON.parse(
          readFileSync(
            path.join(state.stateDir, `${state.worktreeKey}.full-receipt.json`),
            "utf8",
          ),
        );
        assert.equal(fullReceipt.status, "failed", name);
        assert.ok(
          fullReceipt.notProven.includes(
            "repository identity changed during gate",
          ),
          name,
        );
      }
      assert.equal(existsSync(state.receiptPath), false, name);
    } finally {
      fixture.cleanup();
    }
  }
});

test("receipt rejects tampering, profile downgrade, expiry, environment drift, and range drift", () => {
  for (const scenario of [
    "tamper",
    "profile",
    "expired",
    "environment",
    "range",
  ]) {
    const fixture = createFixture();
    try {
      const prepared = runPrepare(fixture.root);
      assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
      const state = resolveReceiptState(fixture.root);
      let input;
      let env = cleanEnvironment();
      if (scenario === "tamper") {
        const receipt = JSON.parse(readFileSync(state.receiptPath, "utf8"));
        receipt.push.aggregateRange = fixture.localSha;
        writeFileSync(
          state.receiptPath,
          `${JSON.stringify(receipt, null, 2)}\n`,
          {
            mode: 0o600,
          },
        );
      } else if (scenario === "profile") {
        resignReceipt(state, (receipt) => {
          receipt.gate.profile = "affected";
          receipt.gate.recommendedProfile = "affected";
        });
      } else if (scenario === "expired") {
        resignReceipt(state, (receipt) => {
          receipt.issuedAtMs = Date.now() - PRE_PUSH_RECEIPT_TTL_MS - 1_000;
          receipt.expiresAtMs = receipt.issuedAtMs + PRE_PUSH_RECEIPT_TTL_MS;
        });
      } else if (scenario === "environment") {
        env = cleanEnvironment({ QA_BROWSER_SCENARIOS: "changed-after-full" });
      } else {
        input = `refs/heads/main ${fixture.localSha} refs/heads/main ${ZERO_SHA}\n`;
      }
      const pushed = runHook(fixture, { input, env });
      assert.equal(
        pushed.status,
        2,
        `${scenario}: ${pushed.stderr || pushed.stdout}`,
      );
      assert.match(
        pushed.stderr,
        /reason=receipt_(?:signature_invalid|profile_mismatch|expired|environment_mismatch|push_range_mismatch)/u,
        scenario,
      );
      assert.equal(
        existsSync(gitStateFile(fixture.root, "secret-ranges.txt")),
        false,
        scenario,
      );
    } finally {
      fixture.cleanup();
    }
  }
});

test("HEAD changes, dirty worktrees, and a held lock invalidate reuse", () => {
  for (const scenario of ["head", "dirty", "lock"]) {
    const fixture = createFixture();
    try {
      const prepared = runPrepare(fixture.root);
      assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
      const state = resolveReceiptState(fixture.root);
      let input;
      if (scenario === "head") {
        const newHead = commit(fixture.root, "new HEAD", { allowEmpty: true });
        input = `refs/heads/main ${newHead} refs/heads/main ${fixture.remoteSha}\n`;
      } else if (scenario === "dirty") {
        writeFileSync(
          path.join(fixture.root, "untracked.txt"),
          "dirty\n",
          "utf8",
        );
      } else {
        mkdirSync(state.lockPath, { mode: 0o700 });
        writeFileSync(
          path.join(state.lockPath, "owner.json"),
          `${JSON.stringify({ pid: process.pid, purpose: "fixture", token: "live-owner" })}\n`,
          "utf8",
        );
      }
      const pushed = runHook(fixture, { input });
      assert.equal(
        pushed.status,
        2,
        `${scenario}: ${pushed.stderr || pushed.stdout}`,
      );
      assert.match(
        pushed.stderr,
        /reason=(?:receipt_(?:repository|profile)_mismatch|dirty_worktree|receipt_lock_held)/u,
        scenario,
      );
    } finally {
      fixture.cleanup();
    }
  }
});

test("a lock owned by a confirmed dead PID is recovered before full", () => {
  const fixture = createFixture();
  try {
    const state = resolveReceiptState(fixture.root);
    mkdirSync(state.lockPath, { mode: 0o700 });
    writeFileSync(
      path.join(state.lockPath, "owner.json"),
      '{"pid":2147483647,"purpose":"interrupted-full","token":"stale-owner"}\n',
      "utf8",
    );
    const prepared = runPrepare(fixture.root);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    assert.equal(existsSync(state.lockPath), false);
    assert.deepEqual(readLines(gitStateFile(fixture.root, "full-ranges.txt")), [
      `${fixture.remoteSha}..${fixture.localSha}`,
    ]);
  } finally {
    fixture.cleanup();
  }
});

test("live log and strict secret failures still block a valid receipt", () => {
  for (const scenario of ["log", "secrets"]) {
    const fixture = createFixture();
    try {
      if (scenario === "log") {
        writeFileSync(
          path.join(fixture.root, "bad.txt"),
          "trailing whitespace  \n",
        );
        fixture.localSha = commit(fixture.root, "bad whitespace");
      }
      const prepared = runPrepare(fixture.root);
      assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
      const exactRange = `${fixture.remoteSha}..${fixture.localSha}`;
      const env =
        scenario === "secrets"
          ? cleanEnvironment({ FAIL_RANGE: exactRange })
          : cleanEnvironment();
      const pushed = runHook(fixture, { env });
      assert.notEqual(pushed.status, 0, scenario);
      assert.doesNotMatch(pushed.stdout, /status=complete/u);
      if (scenario === "secrets") {
        assert.match(pushed.stderr, /reason=push_range_secrets_failed/u);
      } else {
        assert.match(pushed.stderr, /reason=git_log_check_failed/u);
      }
    } finally {
      fixture.cleanup();
    }
  }
});

test("delete-only and empty stdin are cheap no-ops while mixed updates fail closed", () => {
  const fixture = createFixture();
  try {
    const empty = runHook(fixture, { input: "" });
    assert.equal(empty.status, 0, empty.stderr || empty.stdout);
    assert.match(empty.stdout, /coverage=no-op-stdin/u);

    const deletion = runHook(fixture, {
      input: `(delete) ${ZERO_SHA} refs/heads/old ${fixture.remoteSha}\n`,
    });
    assert.equal(deletion.status, 0, deletion.stderr || deletion.stdout);
    assert.match(deletion.stdout, /coverage=delete-only/u);

    const mixed = runHook(fixture, {
      input: [
        `refs/heads/main ${fixture.localSha} refs/heads/main ${fixture.remoteSha}`,
        `(delete) ${ZERO_SHA} refs/heads/old ${fixture.remoteSha}`,
        "",
      ].join("\n"),
    });
    assert.equal(mixed.status, 2, mixed.stderr || mixed.stdout);
    assert.match(mixed.stderr, /reason=mixed_delete_update_unsupported/u);
  } finally {
    fixture.cleanup();
  }
});

test("caller skip and synthetic receipt environments are rejected, not treated as cache", () => {
  const fixture = createFixture();
  try {
    const prepared = runPrepare(fixture.root);
    assert.equal(prepared.status, 0, prepared.stderr || prepared.stdout);
    const state = resolveReceiptState(fixture.root);
    assert.equal(existsSync(state.receiptPath), true);

    for (const [index, variable] of [
      "SKIP_PRE_PUSH",
      "SKIP_FUTURE_GATE",
      "QA_GATE_COVERAGE_RECEIPT",
      "QA_GATE_ORCHESTRATOR",
      "QA_BASE_RANGE",
      "QA_DB_GUARD_RANGE",
      "PRE_PUSH_RECEIPT_PATH",
    ].entries()) {
      if (index > 0) {
        const refreshed = runPrepare(fixture.root);
        assert.equal(refreshed.status, 0, refreshed.stderr || refreshed.stdout);
      }
      const result = runPrepare(
        fixture.root,
        ["--full"],
        cleanEnvironment({ [variable]: "forged" }),
      );
      assert.equal(result.status, 2, variable);
      assert.match(result.stderr, /reason=forbidden_environment/u, variable);
      assert.match(
        result.stderr,
        new RegExp(`variable=${variable}`, "u"),
        variable,
      );
      assert.equal(existsSync(state.receiptPath), false, variable);
    }
    const source = readFileSync(
      path.join(ROOT, "scripts/qa/pre-push-receipt.mjs"),
      "utf8",
    );
    assert.doesNotMatch(source, /--receipt(?:-path)?\b/u);
    assert.doesNotMatch(source, /process\.env\.PRE_PUSH_RECEIPT_/u);
  } finally {
    fixture.cleanup();
  }
});
