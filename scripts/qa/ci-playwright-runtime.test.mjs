import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertPinnedPlaywrightMetadata,
  assertRuntimeAssetObservation,
  canBootstrapRuntimePackage,
  CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256,
  CI_PLAYWRIGHT_RUNTIME,
  CI_PLAYWRIGHT_RUNTIME_ASSETS,
  CI_PLAYWRIGHT_RUNTIME_FAILURE_REASONS,
  CI_PLAYWRIGHT_RUNTIME_LOCAL_SEED_DIRECTORY,
  CI_PLAYWRIGHT_RUNTIME_SCHEMA,
  classifyPlaywrightRuntimeError,
  expectedRuntimePaths,
  runtimePackageUrl,
} from "./ci-playwright-runtime.mjs";
import {
  applySandboxAndSeedOverSsh,
  buildRemoteSeedPlan,
  buildRemoteSwitchScript,
  classifyRunnerSeedError,
  exitCodeForRunnerSeedReason,
  parseArgs as parseSeedArgs,
  REMOTE_MAINTENANCE_LOCK_FILE,
  verifyLocalPlaywrightUpgradeContract,
  verifyLocalSeedDirectory,
} from "../../server/deploy/gitlab/runner-playwright-seed.mjs";

const source = readFileSync(
  new URL("./ci-playwright-runtime.mjs", import.meta.url),
  "utf8",
);
const webPackage = JSON.parse(
  readFileSync(new URL("../../web/package.json", import.meta.url), "utf8"),
);

const protectedPrepareEnv = Object.freeze({
  GITLAB_CI: "true",
  CI_PROJECT_PATH: "saurick/plush-toy-erp",
  CI_PIPELINE_SOURCE: "push",
  CI_COMMIT_BRANCH: "main",
  CI_DEFAULT_BRANCH: "main",
  CI_COMMIT_REF_PROTECTED: "true",
  CI_JOB_NAME: "prepare",
  CI_COMMIT_SHA: "a".repeat(40),
  CI_PROJECT_ID: "2",
  CI_JOB_ID: "31",
  CI_API_V4_URL: "https://gitlab.saurick.me/api/v4",
  CI_JOB_TOKEN: "held-in-memory-only",
});

test("Playwright runtime pins one exact Linux archive set", () => {
  assert.equal(CI_PLAYWRIGHT_RUNTIME_SCHEMA, "plush.ci-playwright-runtime/v1");
  assert.deepEqual(
    {
      playwrightVersion: CI_PLAYWRIGHT_RUNTIME.playwrightVersion,
      chromiumVersion: CI_PLAYWRIGHT_RUNTIME.chromiumVersion,
      chromiumRevision: CI_PLAYWRIGHT_RUNTIME.chromiumRevision,
      ffmpegRevision: CI_PLAYWRIGHT_RUNTIME.ffmpegRevision,
      platform: CI_PLAYWRIGHT_RUNTIME.platform,
      packageName: CI_PLAYWRIGHT_RUNTIME.packageName,
      packageVersion: CI_PLAYWRIGHT_RUNTIME.packageVersion,
      packageFile: CI_PLAYWRIGHT_RUNTIME.packageFile,
    },
    {
      playwrightVersion: "1.66.1",
      chromiumVersion: "161.0.8219.4",
      chromiumRevision: "1260",
      ffmpegRevision: "1013",
      platform: "ubuntu24.04-x64",
      packageName: "plush-ci-playwright-runtime",
      packageVersion: "playwright-1.66.1-linux-x64-r1260-v1",
      packageFile: "runtime.tar",
    },
  );
  assert.match(CI_PLAYWRIGHT_RUNTIME.archiveSetSha256, /^[0-9a-f]{64}$/u);
  assert.equal(
    CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256,
    "d6706039b430fce647b0e97acdac45db7889eefdfe2f83a655be945741ceed43",
  );
  assert.equal(
    CI_PLAYWRIGHT_RUNTIME_ASSETS[0].sandboxSha256,
    CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256,
  );
  assert.deepEqual(
    CI_PLAYWRIGHT_RUNTIME_ASSETS.map(({ name, size, sha256, url }) => ({
      name,
      size,
      sha256,
      url,
    })),
    [
      {
        name: "chrome-linux64.zip",
        size: 218_035_902,
        sha256:
          "bab3d35844e4db61a3393fef2347fb6c8f41d2e8a5eaafb2aa87e4696684d859",
        url: "https://cdn.playwright.dev/builds/cft/161.0.8219.4/linux64/chrome-linux64.zip",
      },
      {
        name: "chrome-headless-shell-linux64.zip",
        size: 138_014_538,
        sha256:
          "5a72bbd73f9031eaca95a604d8e0c2a88286bf35109f2036928ca28c0152a430",
        url: "https://cdn.playwright.dev/builds/cft/161.0.8219.4/linux64/chrome-headless-shell-linux64.zip",
      },
      {
        name: "ffmpeg-linux.zip",
        size: 2_302_701,
        sha256:
          "ee986434d158f74fb5d9c5ff1092026ceedb63f324fe90b5be89460926b7b679",
        url: "https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1013/ffmpeg-linux.zip",
      },
    ],
  );
  for (const asset of CI_PLAYWRIGHT_RUNTIME_ASSETS) {
    assert.equal(
      assertRuntimeAssetObservation(asset, {
        size: asset.size,
        sha256: asset.sha256,
      }),
      true,
    );
    assert.throws(
      () =>
        assertRuntimeAssetObservation(asset, {
          size: asset.size - 1,
          sha256: asset.sha256,
        }),
      /checksum mismatch/u,
    );
  }
});

test("tracked Playwright dependency matches the controlled runtime", () => {
  assert.equal(
    webPackage.devDependencies?.playwright,
    CI_PLAYWRIGHT_RUNTIME.playwrightVersion,
  );
});

test("installed Playwright metadata must match the pinned runtime", () => {
  const browsers = [
    {
      name: "chromium",
      revision: "1260",
      browserVersion: "161.0.8219.4",
      installByDefault: true,
    },
    {
      name: "chromium-headless-shell",
      revision: "1260",
      browserVersion: "161.0.8219.4",
      installByDefault: true,
    },
    { name: "ffmpeg", revision: "1013", installByDefault: true },
  ];
  assert.equal(
    assertPinnedPlaywrightMetadata({ version: "1.66.1", browsers }),
    true,
  );
  assert.throws(
    () => assertPinnedPlaywrightMetadata({ version: "1.62.0", browsers }),
    /pinned runtime/u,
  );
  assert.throws(
    () =>
      assertPinnedPlaywrightMetadata({
        version: "1.66.1",
        browsers: browsers.map((browser) =>
          browser.name === "chromium-headless-shell"
            ? { ...browser, revision: "1242" }
            : browser,
        ),
      }),
    /pinned runtime/u,
  );
});

test("only protected main full CI prepare jobs may seed an absent package", () => {
  assert.equal(canBootstrapRuntimePackage(protectedPrepareEnv), true);
  assert.equal(canBootstrapRuntimePackage({ ...protectedPrepareEnv, CI_PIPELINE_SOURCE: "web", QA_MODE: "full" }), true);
  for (const [key, value] of [
    ["CI_PIPELINE_SOURCE", "web"],
    ["CI_COMMIT_BRANCH", "feature"],
    ["CI_COMMIT_REF_PROTECTED", "false"],
    ["CI_JOB_NAME", "quality_browser 1/2"],
    ["RELEASE_SHA", "a".repeat(40)],
  ]) {
    assert.equal(
      canBootstrapRuntimePackage({ ...protectedPrepareEnv, [key]: value }),
      false,
      key,
    );
  }
  assert.equal(
    runtimePackageUrl(protectedPrepareEnv),
    "https://gitlab.saurick.me/api/v4/projects/2/packages/generic/plush-ci-playwright-runtime/playwright-1.66.1-linux-x64-r1260-v1/runtime.tar",
  );
  assert.throws(
    () =>
      runtimePackageUrl({
        ...protectedPrepareEnv,
        CI_API_V4_URL: "https://example.invalid/api/v4",
      }),
    /endpoint is untrusted/u,
  );
});

test("runtime paths separate verified archives from each job extraction", () => {
  const root = path.resolve("/private/tmp/plush-ci-runtime-contract");
  const env = {
    ...protectedPrepareEnv,
    PLAYWRIGHT_RUNTIME_ARCHIVE_DIR: path.join(
      root,
      "output/cache/gitlab/playwright-runtime",
    ),
    PLAYWRIGHT_BROWSERS_PATH: path.join(
      root,
      "output/runtime/gitlab/playwright-31",
    ),
  };
  assert.deepEqual(expectedRuntimePaths(root, env), {
    archiveDirectory: env.PLAYWRIGHT_RUNTIME_ARCHIVE_DIR,
    browserDirectory: env.PLAYWRIGHT_BROWSERS_PATH,
  });
  assert.throws(
    () => expectedRuntimePaths(root, { ...env, CI_JOB_ID: "../31" }),
    /job identity is invalid/u,
  );
  assert.throws(
    () =>
      expectedRuntimePaths(root, {
        ...env,
        PLAYWRIGHT_BROWSERS_PATH: path.join(root, "output/runtime/shared"),
      }),
    /paths do not match/u,
  );
});

test("package absence only consumes one exact Runner-local cold seed", () => {
  assert.match(source, /if \(response[.]status === 404\)/u);
  assert.match(source, /if \(!canBootstrapRuntimePackage\(env\)\)/u);
  assert.match(
    source,
    /candidate = await bootstrapPackageFromRunnerLocalSeed\(/u,
  );
  assert.equal(
    CI_PLAYWRIGHT_RUNTIME_LOCAL_SEED_DIRECTORY,
    "/home/gitlab-runner/.plush-ci-playwright-runtime-seed-playwright-1.66.1-linux-x64-r1260-v1",
  );
  assert.match(
    source,
    /if \(!existsSync\(CI_PLAYWRIGHT_RUNTIME_LOCAL_SEED_DIRECTORY\)\)/u,
  );
  assert.match(source, /process[.]platform !== "linux"/u);
  assert.match(source, /observedDirectory[.]uid !== uid/u);
  assert.match(source, /\(observedDirectory[.]mode & 0o777\) !== 0o700/u);
  assert.match(source, /observedFile[.]uid !== uid/u);
  assert.match(source, /\(observedFile[.]mode & 0o777\) !== 0o600/u);
  assert.match(source, /assertExactEntries\(directory, ASSET_NAMES\)/u);
  assert.match(
    source,
    /copyFileSync\(\n\s+path[.]join\(seedDirectory, asset[.]name\),\n\s+destination,\n\s+fsConstants[.]COPYFILE_EXCL/u,
  );
  assert.match(source, /chmodSync\(destination, 0o600\)/u);
  assert.match(source, /await verifyRuntimeArchiveSet\(candidate\)/u);
  assert.match(source, /await verifyRunnerLocalSeed\(seedDirectory\)/u);
  assert.match(source, /removeExactDirectory\(seedDirectory\)/u);
  assert.match(source, /phase=runner-local-seed status=started/u);
  assert.match(source, /phase=runner-local-seed status=complete/u);
  assert.match(source, /phase=runner-local-seed status=failed/u);
  assert.doesNotMatch(source, /downloadUpstreamAsset|UPSTREAM_CURL/u);
  assert.match(source, /method: "PUT"/u);
  assert.match(source, /"JOB-TOKEN": env[.]CI_JOB_TOKEN/u);
  assert.match(
    source,
    /const readbackBundle = path[.]join\(staging, "readback[.]tar"\)/u,
  );
  assert.match(source, /await verifyRuntimeArchiveSet\(readback\)/u);
  assert.match(source, /--format=ustar/u);
  assert.match(source, /--sort=name/u);
  assert.doesNotMatch(source, /playwright["', ]+,?[ ]*"install"/u);
  assert.doesNotMatch(source, /wget/u);
  assert.doesNotMatch(
    source,
    /error[.](?:message|cause|stack)|String\(error\)/u,
  );
});

test("Playwright runtime classifies failures into closed redacted reason codes", () => {
  assert(CI_PLAYWRIGHT_RUNTIME_FAILURE_REASONS.includes("runner_local_seed_absent"));
  assert(CI_PLAYWRIGHT_RUNTIME_FAILURE_REASONS.includes("inventory_not_exact"));
  assert.equal(classifyPlaywrightRuntimeError(new Error("raw /Users/secret/token")), "unexpected_error");
  try {
    assertPinnedPlaywrightMetadata({ version: "0.0.0", browsers: [] });
    assert.fail("expected mismatch");
  } catch (error) {
    assert.equal(classifyPlaywrightRuntimeError(error), "playwright_metadata_mismatch");
  }
  try {
    assertRuntimeAssetObservation(CI_PLAYWRIGHT_RUNTIME_ASSETS[0], { size: 1, sha256: "0".repeat(64) });
    assert.fail("expected checksum mismatch");
  } catch (error) {
    assert.equal(classifyPlaywrightRuntimeError(error), "asset_checksum_mismatch");
  }
  try {
    runtimePackageUrl({ CI_API_V4_URL: "https://example.invalid/api/v4", CI_PROJECT_ID: "2" });
    assert.fail("expected untrusted endpoint");
  } catch (error) {
    assert.equal(classifyPlaywrightRuntimeError(error), "untrusted_package_endpoint");
  }
});

test("runner-playwright-seed validates manifest, protects seed dir, isolates SSH transport and handles failures", async (t) => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const contract = verifyLocalPlaywrightUpgradeContract(repoRoot);
  assert.equal(contract.playwrightVersion, CI_PLAYWRIGHT_RUNTIME.playwrightVersion);
  assert.equal(contract.chromiumRevision, CI_PLAYWRIGHT_RUNTIME.chromiumRevision);
  assert.equal(contract.expectedSandboxSha256, CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256);
  assert.equal(contract.seedDirectory, CI_PLAYWRIGHT_RUNTIME_LOCAL_SEED_DIRECTORY);

  const plan = buildRemoteSeedPlan({ host: "runner46", contract });
  assert.deepEqual(
    plan.expectedEntries,
    CI_PLAYWRIGHT_RUNTIME_ASSETS.map((asset) => asset.name),
  );
  assert.equal(parseSeedArgs([]).mode, "preflight");
  assert.throws(() => parseSeedArgs(["--mode", "apply"]), (err) => classifyRunnerSeedError(err) === "invalid_arguments");
  assert.throws(
    () =>
      parseSeedArgs([
        "--mode",
        "apply",
        "--host",
        "runner46",
        "--seed-dir",
        "/tmp/seed",
        "--execute",
        "--confirm",
        "wrong-confirm",
      ]),
    (err) => classifyRunnerSeedError(err) === "invalid_confirm",
  );
  assert.throws(
    () => buildRemoteSeedPlan({ host: "-oProxyCommand=evil", contract }),
    (err) => classifyRunnerSeedError(err) === "invalid_ssh_host",
  );

  // 本地目录出现多余隐藏文件时必须 fail-closed 且不得擅自删除用户文件。
  const tempSeed = mkdtempSync(path.join(os.tmpdir(), "plush-seed-guard-"));
  t.after(() => rmSync(tempSeed, { recursive: true, force: true }));
  const hiddenFile = path.join(tempSeed, "._chrome-linux64.zip");
  writeFileSync(hiddenFile, "keep-me", "utf8");
  await assert.rejects(
    () => verifyLocalSeedDirectory(tempSeed),
    (err) => classifyRunnerSeedError(err) === "unexpected_seed_entries",
  );
  assert.equal(existsSync(hiddenFile), true, "未知文件必须原样保留");

  // 核对全局维护锁与 runner-capacity.sh 完全同源，且 CLI 退出码区分回滚失败/忙碌/探测失败/超时。
  const runnerCapacitySource = readFileSync(
    path.join(repoRoot, "server/deploy/gitlab/runner-capacity.sh"),
    "utf8",
  );
  assert(
    runnerCapacitySource.includes(`LOCK_FILE=${REMOTE_MAINTENANCE_LOCK_FILE}`),
    "runner-playwright-seed 必须与 runner-capacity.sh 共用同一维护锁文件",
  );
  assert.equal(exitCodeForRunnerSeedReason("rollback_incomplete"), 70);
  assert.equal(exitCodeForRunnerSeedReason("runner_busy"), 73);
  assert.equal(exitCodeForRunnerSeedReason("idle_probe_failed"), 74);
  assert.equal(exitCodeForRunnerSeedReason("ssh_timeout"), 75);
  assert.equal(exitCodeForRunnerSeedReason("post_commit_cleanup_incomplete"), 76);
  assert.equal(exitCodeForRunnerSeedReason("remote_apply_failed"), 1);

  // 校验远端维护窗口脚本包含同源互斥锁、调度冻结、严格探测、状态机回滚与完整读回。
  const switchScript = buildRemoteSwitchScript({
    contract,
    plan,
    sandboxBase64: Buffer.from("#!/usr/bin/env bash\n").toString("base64"),
  });
  assert.match(switchScript, /LOCK_FILE="\/run\/plush-runner\/capacity\.lock"/u);
  assert.match(switchScript, /flock -n 9/u);
  assert.match(switchScript, /kill -STOP "\$RUNNER_MAIN_PID"/u);
  assert.match(switchScript, /SANDBOX_SWITCHED=false/u);
  assert.match(switchScript, /SEED_SWITCHED=false/u);
  assert.match(switchScript, /PREV_SEED_BACKUP/u);
  assert.match(switchScript, /rollback_incomplete/u);
  assert.match(switchScript, /verify_seed_dir "\$REMOTE_SEED_DIR"/u);

  // 校验 SSH 调用参数边界：绝无多行 -c 命令拼接、按 runId 隔离载荷路径、均带 BatchMode/ConnectTimeout 与 COPYFILE_DISABLE=1。
  const calls = [];
  const applied = applySandboxAndSeedOverSsh(
    { host: "runner46", seedDir: tempSeed, contract, plan },
    {
      runId: "abcdef123456",
      spawnImpl: (cmd, args, opts) => {
        calls.push({ cmd, args, opts });
        if (cmd === "tar") return { status: 0, stdout: Buffer.from("tar-stream"), stderr: Buffer.alloc(0) };
        if (args.at(-1) === "sudo bash -s") {
          return { status: 0, stdout: "applied_ok backup=/root/plush-rollback/x.bak\n", stderr: "" };
        }
        return { status: 0, stdout: "", stderr: "" };
      },
    },
  );
  assert.equal(applied.rollbackBackup, "/root/plush-rollback/x.bak");
  assert.equal(calls.length, 4);
  assert.equal(calls[0].cmd, "tar");
  assert.equal(calls[0].opts.env.COPYFILE_DISABLE, "1");
  assert(calls[1].args.at(-1).includes("/run-abcdef123456"));
  assert(calls[2].args.at(-1).includes("/run-abcdef123456/payload.tar"));
  for (const sshCall of calls.slice(1)) {
    assert.equal(sshCall.cmd, "ssh");
    assert(sshCall.args.includes("BatchMode=yes"));
    assert(sshCall.args.includes("ConnectTimeout=15"));
    assert.equal(sshCall.args.some((arg) => arg.includes("\n")), false, "SSH 参数禁止多行脚本");
    assert(sshCall.opts.timeout > 0, "SSH 必须设置硬超时");
  }
  assert.equal(calls[3].args.at(-1), "sudo bash -s");
  assert(String(calls[3].opts.input).includes("check_runner_idle"));

  // 模拟 Runner 忙碌、探测失败、普通 exit 2（绝不误判为 busy）、提交后清理不完整、回滚不完整与超时：返回精确脱敏原因码并携带 runId。
  for (const [mockResult, expectedReason] of [
    [{ status: 73, stdout: "", stderr: "runner_busy\n" }, "runner_busy"],
    [{ status: 74, stdout: "", stderr: "idle_probe_failed\n" }, "idle_probe_failed"],
    [{ status: 76, stdout: "", stderr: "post_commit_cleanup_incomplete\n" }, "post_commit_cleanup_incomplete"],
    [{ status: 2, stdout: "", stderr: "syntax or generic error\n" }, "remote_apply_failed"],
    [{ status: 70, stdout: "", stderr: "rollback_incomplete\n" }, "rollback_incomplete"],
    [{ error: { code: "ETIMEDOUT" }, status: null, stdout: "", stderr: "" }, "ssh_timeout"],
  ]) {
    assert.throws(
      () =>
        applySandboxAndSeedOverSsh(
          { host: "runner46", seedDir: tempSeed, contract, plan },
          {
            runId: "123456abcdef",
            spawnImpl: (cmd, args) => {
              if (cmd === "tar") return { status: 0, stdout: Buffer.from("tar"), stderr: Buffer.alloc(0) };
              if (args.at(-1) === "sudo bash -s") return mockResult;
              return { status: 0, stdout: "", stderr: "" };
            },
          },
        ),
      (err) => classifyRunnerSeedError(err) === expectedReason && err.runId === "123456abcdef",
      expectedReason,
    );
  }
  assert.throws(
    () =>
      applySandboxAndSeedOverSsh(
        { host: "runner46", seedDir: tempSeed, contract, plan },
        {
          runId: "fedcba654321",
          spawnImpl: (cmd, args) => {
            if (cmd === "tar") return { status: 0, stdout: Buffer.from("tar"), stderr: Buffer.alloc(0) };
            if (args.at(-1)?.startsWith("sudo dd ")) return { status: 1, stdout: "", stderr: "broken pipe" };
            return { status: 0, stdout: "", stderr: "" };
          },
        },
      ),
    (err) => classifyRunnerSeedError(err) === "ssh_upload_failed" && err.runId === "fedcba654321",
  );
});

test("runner-playwright-seed remote switch script enforces real bash rollback state machine under isolated fault injection", (t) => {
  const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
  const newSandboxBytes = Buffer.from("#!/usr/bin/env bash\necho new-sandbox\n", "utf8");
  const origSandboxBytes = Buffer.from("#!/usr/bin/env bash\necho orig-sandbox\n", "utf8");
  const innerSandboxBytes = Buffer.from("mock-inner-chrome-sandbox-binary", "utf8");
  const assetPayload = new Map(
    CI_PLAYWRIGHT_RUNTIME_ASSETS.map((asset, idx) => [
      asset.name,
      Buffer.from(`mock-archive-${idx}-${asset.name}\n`, "utf8"),
    ]),
  );
  const contract = {
    sandboxScriptSha256: sha256Hex(newSandboxBytes),
    expectedSandboxSha256: sha256Hex(innerSandboxBytes),
  };
  const plan = {
    expectedEntries: CI_PLAYWRIGHT_RUNTIME_ASSETS.map((asset) => asset.name),
    assetChecksumLines: [...assetPayload.entries()]
      .map(([name, buf]) => `${sha256Hex(buf)}  ${name}`)
      .join("\n"),
    sandboxTarget: "/usr/local/sbin/plush-chromium-sandbox",
    remoteSeedDir: "/home/gitlab-runner/playwright-seed",
  };

  function runIsolatedSwitchScenario({
    hasOrigSandbox = true,
    hasOrigSeed = true,
    serviceInitialState = "active",
    envOverrides = {},
  }) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "plush-runner-fault-"));
    t.after(() => rmSync(tmp, { recursive: true, force: true }));

    const binDir = path.join(tmp, "bin");
    const lockDir = path.join(tmp, "run-plush-runner");
    const lockFile = path.join(lockDir, "capacity.lock");
    const rollbackDir = path.join(tmp, "rollback");
    const sbinDir = path.join(tmp, "sbin");
    const homeDir = path.join(tmp, "home-runner");
    const procRoot = path.join(tmp, "proc");
    const payloadRunDir = path.join(tmp, "payload-run");
    const payloadSrcDir = path.join(tmp, "payload-src");
    const stateFile = path.join(tmp, "owners.json");
    const svcStateFile = path.join(tmp, "svc.state");
    const svcStartLog = path.join(tmp, "svc-start.log");
    const preflightMarker = path.join(tmp, "preflight.called");
    const bashEnvFile = path.join(tmp, "bash_env.sh");
    const sandboxTarget = path.join(sbinDir, "plush-chromium-sandbox");
    const remoteSeedDir = path.join(homeDir, "playwright-seed");
    for (const dir of [binDir, sbinDir, homeDir, path.join(procRoot, "4242"), payloadRunDir, payloadSrcDir]) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(bashEnvFile, "enable -n kill\n", "utf8");
    writeFileSync(path.join(procRoot, "4242/status"), "State:\tS (sleeping)\n", "utf8");
    writeFileSync(svcStateFile, `${serviceInitialState}\n`, "utf8");
    const initialOwners = {};
    if (hasOrigSandbox) {
      writeFileSync(sandboxTarget, origSandboxBytes);
      chmodSync(sandboxTarget, 0o755);
      initialOwners[sandboxTarget] = "root:root";
    }
    if (hasOrigSeed) {
      mkdirSync(remoteSeedDir, { recursive: true });
      chmodSync(remoteSeedDir, 0o700);
      writeFileSync(path.join(remoteSeedDir, "orig-marker.txt"), "keep-orig-seed\n", "utf8");
      initialOwners[remoteSeedDir] = "gitlab-runner:gitlab-runner";
    }
    writeFileSync(stateFile, JSON.stringify(initialOwners), "utf8");

    for (const [name, buf] of assetPayload.entries()) {
      writeFileSync(path.join(payloadSrcDir, name), buf);
    }
    const payloadTarPath = path.join(payloadRunDir, "payload.tar");
    const tarRes = spawnSync("tar", ["-C", payloadSrcDir, "-cf", payloadTarPath, ...plan.expectedEntries], {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    });
    assert.equal(tarRes.status, 0);
    const payloadSha256 = sha256Hex(readFileSync(payloadTarPath));

    const writeStub = (name, content) => {
      const target = path.join(binDir, name);
      writeFileSync(target, content, "utf8");
      chmodSync(target, 0o755);
    };

    const nodeBin = process.execPath;
    writeStub(
      "stat",
      `#!${nodeBin}
const fs = require("node:fs");
const path = require("node:path");
const fmt = process.argv[2] === "-c" ? process.argv[3] : "";
const target = path.resolve(process.argv[4]);
const st = fs.lstatSync(target);
const owners = JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, "utf8"));
const owner = owners[target] || "root:root";
const mode = (st.mode & 0o777).toString(8);
const [u, g] = owner.split(":");
if (fmt === "%U:%G:%a") console.log(\`\${u}:\${g}:\${mode}\`);
else if (fmt === "%U:%G:%a:%h") console.log(\`\${u}:\${g}:\${mode}:\${st.nlink}\`);
else process.exit(2);
`,
    );
    writeStub(
      "chown",
      `#!${nodeBin}
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
let recursive = false;
if (args[0] === "-R") { recursive = true; args.shift(); }
const owner = args[0];
const target = path.resolve(args[1]);
const owners = JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, "utf8"));
const mark = (p) => {
  owners[p] = owner;
  if (recursive && fs.lstatSync(p).isDirectory()) {
    for (const entry of fs.readdirSync(p)) mark(path.join(p, entry));
  }
};
mark(target);
fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(owners), "utf8");
`,
    );
    writeStub(
      "install",
      `#!${nodeBin}
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
let isDir = false, owner = "root", group = "root", mode = "0755";
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "-d") isDir = true;
  else if (args[i] === "-o") owner = args[++i];
  else if (args[i] === "-g") group = args[++i];
  else if (args[i] === "-m") mode = args[++i];
  else pos.push(args[i]);
}
if (process.env.INJECT_FAIL_RESTORE === "1" && !isDir && pos[1] === ${JSON.stringify(sandboxTarget)}) {
  process.exit(1);
}
const owners = JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, "utf8"));
if (isDir) {
  for (const p of pos) {
    const abs = path.resolve(p);
    fs.mkdirSync(abs, { recursive: true });
    fs.chmodSync(abs, parseInt(mode, 8));
    owners[abs] = \`\${owner}:\${group}\`;
  }
} else {
  const src = path.resolve(pos[0]);
  const dst = path.resolve(pos[1]);
  fs.copyFileSync(src, dst);
  fs.chmodSync(dst, parseInt(mode, 8));
  owners[dst] = \`\${owner}:\${group}\`;
}
fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(owners), "utf8");
`,
    );
    writeStub(
      "sha256sum",
      `#!${nodeBin}
const fs = require("node:fs");
const crypto = require("node:crypto");
const args = process.argv.slice(2);
const hashFile = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
if (args[0] === "-c") {
  const text = fs.readFileSync(0, "utf8").trim().split(/\\r?\\n/);
  for (const line of text) {
    if (!line) continue;
    const m = /^([0-9a-f]{64})\\s+(.+)$/.exec(line);
    if (!m || hashFile(m[2]) !== m[1]) process.exit(1);
  }
  process.exit(0);
}
if (args.length === 0) {
  const h = crypto.createHash("sha256").update(fs.readFileSync(0)).digest("hex");
  console.log(\`\${h}  -\`);
  process.exit(0);
}
for (const file of args) {
  console.log(\`\${hashFile(file)}  \${file}\`);
}
`,
    );
    writeStub(
      "mv",
      `#!${nodeBin}
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const res = spawnSync("/bin/mv", args, { stdio: "inherit" });
if (res.status !== 0) process.exit(res.status ?? 1);
const pos = [];
let afterSep = false;
for (const a of args) {
  if (!afterSep && a === "--") { afterSep = true; continue; }
  if (!afterSep && a.startsWith("-")) continue;
  pos.push(a);
}
if (pos.length === 2) {
  const src = path.resolve(pos[0]);
  const dst = path.resolve(pos[1]);
  const owners = JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, "utf8"));
  for (const key of Object.keys(owners)) {
    if (key === src || key.startsWith(src + "/")) {
      const next = dst + key.slice(src.length);
      owners[next] = owners[key];
      delete owners[key];
    }
  }
  fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(owners), "utf8");
  const mode = process.env.INJECT_ABORT_AFTER_MV || "";
  if (mode === "seed-backup" && src === ${JSON.stringify(remoteSeedDir)} && dst.includes(".plush-seed-prev-")) {
    process.exit(143);
  }
  if (mode === "sandbox-switch" && dst === ${JSON.stringify(sandboxTarget)}) {
    process.exit(143);
  }
  if (mode === "seed-switch" && dst === ${JSON.stringify(remoteSeedDir)} && src.includes(".plush-seed-staging.")) {
    process.exit(143);
  }
  if (mode === "deferred-sigterm" && dst === ${JSON.stringify(sandboxTarget)}) {
    process.kill(process.ppid, "SIGTERM");
  }
}
`,
    );
    writeStub(
      "rm",
      `#!${nodeBin}
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
if (process.env.INJECT_FAIL_POST_CLEANUP === "1" && args.includes(${JSON.stringify(payloadRunDir)})) {
  process.exit(1);
}
const res = spawnSync("/bin/rm", args, { stdio: "inherit" });
process.exit(res.status ?? 1);
`,
    );
    writeStub(
      "flock",
      `#!/usr/bin/env bash
if [[ "\${INJECT_LOCK_HELD:-0}" == "1" ]]; then exit 1; fi
exit 0
`,
    );
    writeStub(
      "docker",
      `#!/usr/bin/env bash
if [[ "\${INJECT_DOCKER_FAIL:-0}" == "1" ]]; then exit 1; fi
if [[ "\${INJECT_DOCKER_BUSY:-0}" == "1" ]]; then echo "deadbeef1234"; fi
exit 0
`,
    );
    writeStub(
      "pgrep",
      `#!/usr/bin/env bash
if [[ "\${INJECT_PGREP_FAIL:-0}" == "1" ]]; then exit 2; fi
if [[ "\${INJECT_PGREP_BUSY:-0}" == "1" ]]; then exit 0; fi
exit 1
`,
    );
    writeStub(
      "systemctl",
      `#!/usr/bin/env bash
state_file=${JSON.stringify(svcStateFile)}
start_log=${JSON.stringify(svcStartLog)}
case "$1" in
  is-active)
    if [[ "\${INJECT_POST_START_STATUS_FAIL:-0}" == "1" && -f "$start_log" ]]; then
      echo "unknown"
      exit 4
    fi
    cur="$(cat "$state_file")"
    echo "$cur"
    [[ "$cur" == "active" ]] && exit 0 || exit 3
    ;;
  show)
    echo "4242"
    exit 0
    ;;
  stop)
    echo "inactive" > "$state_file"
    exit 0
    ;;
  start)
    echo "started" >> "$start_log"
    echo "active" > "$state_file"
    exit 0
    ;;
esac
exit 1
`,
    );
    writeStub(
      "kill",
      `#!/usr/bin/env bash
if [[ "$1" == "-STOP" ]]; then
  printf 'State:\\tT (stopped)\\n' > "${procRoot}/$2/status"
elif [[ "$1" == "-CONT" ]]; then
  printf 'State:\\tS (sleeping)\\n' > "${procRoot}/$2/status"
fi
exit 0
`,
    );
    writeStub(
      "sudo",
      `#!/usr/bin/env bash
touch ${JSON.stringify(preflightMarker)}
if [[ "\${INJECT_PREFLIGHT_FAIL:-0}" == "1" ]]; then exit 1; fi
exit 0
`,
    );
    writeStub(
      "unzip",
      `#!/usr/bin/env bash
printf '%s' ${JSON.stringify(innerSandboxBytes.toString("utf8"))}
`,
    );

    const runId = "aabbccddeeff";
    const script = buildRemoteSwitchScript({
      contract,
      plan,
      sandboxBase64: newSandboxBytes.toString("base64"),
      runId,
      payloadRunDir,
      payloadSha256,
      harness: {
        lockDir,
        lockFile,
        rollbackDir,
        activeSandboxGlob: path.join(sbinDir, "chrome-devel-sandbox-*"),
        sandboxTarget,
        remoteSeedDir,
        procRoot,
        pathEnv: `${binDir}:/usr/bin:/bin:/usr/sbin:/sbin`,
        skipRootCheck: true,
      },
    });
    const res = spawnSync("bash", ["-s"], {
      input: script,
      encoding: "utf8",
      env: { ...process.env, BASH_ENV: bashEnvFile, ...envOverrides },
    });
    const prevSeedBackupPath = path.join(homeDir, `.plush-seed-prev-${runId}`);
    return { res, sandboxTarget, remoteSeedDir, svcStateFile, svcStartLog, payloadRunDir, preflightMarker, prevSeedBackupPath };
  }

  // 场景 1（修复 B1）：原沙箱与原种子存在，首次空闲检查忙碌 -> 退出 73 且绝不触碰原在线沙箱和种子！
  {
    const { res, sandboxTarget, remoteSeedDir, svcStateFile, preflightMarker } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
      envOverrides: { INJECT_DOCKER_BUSY: "1" },
    });
    assert.equal(res.status, 73, res.stderr);
    assert(res.stderr.includes("runner_busy"));
    assert.equal(existsSync(preflightMarker), false);
    assert.deepEqual(readFileSync(sandboxTarget), origSandboxBytes, "忙碌拒切绝不能删除原有沙箱");
    assert.equal(readFileSync(path.join(remoteSeedDir, "orig-marker.txt"), "utf8"), "keep-orig-seed\n");
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "active");
  }

  // 场景 2（修复 H1）：docker ps 探测失败 -> 退出 74 (idle_probe_failed)，绝不误判为空闲，且不触碰在线文件！
  {
    const { res, sandboxTarget, remoteSeedDir, preflightMarker } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
      envOverrides: { INJECT_DOCKER_FAIL: "1" },
    });
    assert.equal(res.status, 74, res.stderr);
    assert(res.stderr.includes("idle_probe_failed"));
    assert.equal(existsSync(preflightMarker), false);
    assert.deepEqual(readFileSync(sandboxTarget), origSandboxBytes);
    assert.equal(readFileSync(path.join(remoteSeedDir, "orig-marker.txt"), "utf8"), "keep-orig-seed\n");
  }

  // 场景 3（修复 B1 首次投放）：原沙箱与原种子均不存在，真实进入切换后 preflight 失败 -> 回滚彻底撤销新沙箱与新种子！
  {
    const { res, sandboxTarget, remoteSeedDir, svcStateFile, preflightMarker } = runIsolatedSwitchScenario({
      hasOrigSandbox: false,
      hasOrigSeed: false,
      envOverrides: { INJECT_PREFLIGHT_FAIL: "1" },
    });
    assert.equal(existsSync(preflightMarker), true, `必须真实到达切换后 preflight 阶段: ${res.stderr}`);
    assert.notEqual(res.status, 0);
    assert.notEqual(res.status, 70, `首次投放回滚应完整确认: ${res.stderr}`);
    assert.equal(existsSync(sandboxTarget), false, "首次投放失败后必须移除新沙箱");
    assert.equal(existsSync(remoteSeedDir), false, "首次投放失败后必须移除新种子目录");
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "active");
  }

  // 场景 4（覆盖已有在线状态后读回失败）：真实切换后 preflight 失败 -> 回滚完整恢复原沙箱（精确字节一致）、原种子目录并重启服务！
  {
    const { res, sandboxTarget, remoteSeedDir, svcStateFile, preflightMarker } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
      envOverrides: { INJECT_PREFLIGHT_FAIL: "1" },
    });
    assert.equal(existsSync(preflightMarker), true, `必须真实到达切换后 preflight 阶段: ${res.stderr}`);
    assert.notEqual(res.status, 0);
    assert.notEqual(res.status, 70, `回滚恢复应完整确认: ${res.stderr}`);
    assert.deepEqual(readFileSync(sandboxTarget), origSandboxBytes, "回滚必须精确恢复原沙箱");
    assert.equal(readFileSync(path.join(remoteSeedDir, "orig-marker.txt"), "utf8"), "keep-orig-seed\n");
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "active");
  }

  // 场景 5（修复 H1：回滚受损时绝不重启 Runner）：真实切换后 preflight 失败且恢复失败 -> 退出 70，服务保持停止且从未调用 start！
  {
    const { res, preflightMarker, svcStateFile, svcStartLog } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
      envOverrides: { INJECT_PREFLIGHT_FAIL: "1", INJECT_FAIL_RESTORE: "1" },
    });
    assert.equal(existsSync(preflightMarker), true, `必须真实到达切换后 preflight 阶段: ${res.stderr}`);
    assert.equal(res.status, 70, res.stderr);
    assert(res.stderr.includes("rollback_incomplete"));
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "inactive", "回滚失败时 Runner 必须保持停止");
    assert.equal(existsSync(svcStartLog), false, "回滚失败时严禁重新启动 Runner");
  }

  // 场景 5b（修复 H1 启动后读回失败）：新版本全部验证通过且已执行 systemctl start，但随后 is-active 读回失败 ->
  // 退出 70 (rollback_incomplete)，且严禁在服务已 active 时回滚或改写在线文件，保留按 runId 定位的旧种子备份。
  {
    const { res, sandboxTarget, remoteSeedDir, svcStateFile, prevSeedBackupPath } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
      envOverrides: { INJECT_POST_START_STATUS_FAIL: "1" },
    });
    assert.equal(res.status, 70, res.stderr);
    assert(res.stderr.includes("rollback_incomplete"));
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "active", "服务已启动，不得在 active 状态改写在线文件");
    assert.deepEqual(readFileSync(sandboxTarget), newSandboxBytes, "服务可能运行中严禁回滚在线沙箱");
    assert.equal(existsSync(path.join(remoteSeedDir, "orig-marker.txt")), false, "服务可能运行中严禁回滚在线种子");
    assert.equal(existsSync(prevSeedBackupPath), true, "旧种子备份应保留并可通过 runId 精确定位");
  }

  // 场景 6（修复 H2：三个关键 mv 边界在文件变更完成但 *_DONE/*_SWITCHED 尚未赋值前中断，以及临界区延迟 SIGTERM）：
  // 全部必须精确恢复原沙箱与原种子目录并正常恢复服务。
  for (const abortPoint of ["seed-backup", "sandbox-switch", "seed-switch", "deferred-sigterm"]) {
    const { res, sandboxTarget, remoteSeedDir, svcStateFile } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
      envOverrides: { INJECT_ABORT_AFTER_MV: abortPoint },
    });
    assert.notEqual(res.status, 0, `${abortPoint} 应非零退出`);
    assert.notEqual(res.status, 70, `${abortPoint} 回滚应完整确认: ${res.stderr}`);
    assert.deepEqual(readFileSync(sandboxTarget), origSandboxBytes, `${abortPoint} 必须精确恢复原沙箱`);
    assert.equal(
      readFileSync(path.join(remoteSeedDir, "orig-marker.txt"), "utf8"),
      "keep-orig-seed\n",
      `${abortPoint} 必须精确恢复原种子目录`,
    );
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "active", `${abortPoint} 回滚确认后应恢复服务`);
  }

  // 场景 7（修复 M1：提交后清理失败单独归类）：已提交生效但清理失败 -> 退出 76 + post_commit_cleanup_incomplete，且在线保持新版本不误回滚。
  {
    const { res, sandboxTarget, remoteSeedDir, svcStateFile } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
      envOverrides: { INJECT_FAIL_POST_CLEANUP: "1" },
    });
    assert.equal(res.status, 76, res.stderr);
    assert(res.stderr.includes("post_commit_cleanup_incomplete"));
    assert.deepEqual(readFileSync(sandboxTarget), newSandboxBytes, "提交后清理失败不应回滚已生效沙箱");
    assert.equal(existsSync(path.join(remoteSeedDir, "orig-marker.txt")), false);
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "active");
  }

  // 场景 8（正常切换闭环）：完整切换沙箱与三件套种子、读回通过、重启服务并清理临时载荷。
  {
    const { res, sandboxTarget, remoteSeedDir, svcStateFile, payloadRunDir, preflightMarker } = runIsolatedSwitchScenario({
      hasOrigSandbox: true,
      hasOrigSeed: true,
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(existsSync(preflightMarker), true);
    assert.match(res.stdout, /^applied_ok backup=/mu);
    assert.deepEqual(readFileSync(sandboxTarget), newSandboxBytes);
    assert.equal(existsSync(path.join(remoteSeedDir, "orig-marker.txt")), false);
    for (const [name, buf] of assetPayload.entries()) {
      assert.deepEqual(readFileSync(path.join(remoteSeedDir, name)), buf);
    }
    assert.equal(existsSync(payloadRunDir), false, "成功后必须清理本次独立载荷目录");
    assert.equal(readFileSync(svcStateFile, "utf8").trim(), "active");
  }
});
