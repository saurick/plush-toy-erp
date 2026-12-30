import { spawnSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";

import { sha256File } from "../../lib/file-digest.mjs";
import { resolvePlanLayout } from "./page-layout-plan.mjs";

const RANGE_PATTERN = /^(?:[0-9a-f]{40}|HEAD\^)\.\.\.?HEAD$/u;

export function readCiPlan(root, planFile, rangeFile, label, shard) {
  const absolutePlan = path.resolve(root, planFile);
  const absoluteRange = path.resolve(root, rangeFile);
  const plan = JSON.parse(readFileSync(absolutePlan, "utf8"));
  const range = readFileSync(absoluteRange, "utf8").trim();
  if (
    plan?.schemaVersion !== "plush.ci-plan/v2" ||
    plan?.effectiveMode !== "full" ||
    !RANGE_PATTERN.test(range)
  ) {
    throw new Error(`${label} CI plan is invalid`);
  }
  return Object.freeze({
    range,
    ...(shard === "browser" ? resolvePlanLayout(plan) : {}),
    planSha256: sha256File(absolutePlan),
    rangeSha256: sha256File(absoluteRange),
  });
}

export function writeCiReceiptJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      mode: 0o600,
      flag: "wx",
    });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function readCiReceiptJson(file, label) {
  const stat = lstatSync(file);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size < 2 ||
    stat.size > 4 * 1024 * 1024
  ) {
    throw new Error(`${label} is not a bounded plain file`);
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

export function runCiReceiptGit(root, args) {
  const result = spawnSync("git", args, {
    cwd: root,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error || result.status !== 0) {
    throw new Error(`git ${args[0] || "command"} failed`);
  }
  return String(result.stdout || "").trim();
}

export function expectedCiLaneIdentity(env, plan) {
  return Object.freeze({
    repository: env.CI_PROJECT_PATH,
    gitSha: env.CI_COMMIT_SHA,
    pipelineId: String(env.CI_PIPELINE_ID),
    pipelineIid: String(env.CI_PIPELINE_IID),
    pipelineSource: env.CI_PIPELINE_SOURCE,
    planSha256: plan.planSha256,
    rangeSha256: plan.rangeSha256,
    range: plan.range,
  });
}

export function safeLaneFailure(error, label) {
  return String(error?.message || error || `${label} test lane failed`)
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s]+/giu, "<redacted-url>")
    .replace(/\/(?:Users|home|builds|private|tmp)\/[^\s]+/gu, "<redacted-path>")
    .slice(0, 500);
}

export function assertBaseGitLabIdentity(root, env, label) {
  if (
    env.GITLAB_CI !== "true" ||
    env.CI_PROJECT_PATH !== "saurick/plush-toy-erp" ||
    env.CI_DEFAULT_BRANCH !== "main" ||
    env.CI_COMMIT_BRANCH !== "main" ||
    env.CI_COMMIT_REF_PROTECTED !== "true" ||
    !["push", "web"].includes(env.CI_PIPELINE_SOURCE) ||
    !/^[0-9a-f]{40}$/u.test(String(env.CI_COMMIT_SHA || "")) ||
    !/^\d+$/u.test(String(env.CI_PIPELINE_ID || "")) ||
    !/^\d+$/u.test(String(env.CI_PIPELINE_IID || "")) ||
    !/^\d+$/u.test(String(env.CI_JOB_ID || "")) ||
    env.RELEASE_SHA
  ) {
    throw new Error(`${label} test lane GitLab identity is untrusted`);
  }
  if (
    runCiReceiptGit(root, ["rev-parse", "HEAD"]) !== env.CI_COMMIT_SHA ||
    runCiReceiptGit(root, ["rev-parse", "origin/main"]) !== env.CI_COMMIT_SHA ||
    runCiReceiptGit(root, ["status", "--porcelain=v1", "--untracked-files=all"])
  ) {
    throw new Error(`${label} test lane requires clean exact protected main`);
  }
}

export function parseLaneArgs(argv, label, definitions) {
  const options = {
    aggregate: false,
    lane: "",
    directory: `output/ci/${label.toLowerCase()}-lanes`,
    out: "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--aggregate") {
      options.aggregate = true;
      continue;
    }
    if (["--lane", "--dir", "--out"].includes(arg)) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value`);
      }
      if (arg === "--lane") options.lane = value;
      if (arg === "--dir") options.directory = value;
      if (arg === "--out") options.out = value;
      index += 1;
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  if (options.aggregate === Boolean(options.lane)) {
    throw new Error(`choose exactly one ${label} lane or fan-in mode`);
  }
  if (options.lane && !Object.hasOwn(definitions, options.lane)) {
    throw new Error("--lane is invalid");
  }
  return options;
}

const MAX_CAPTURE_BYTES = 512 * 1024 * 1024;

export function captureCiOutput(child, stream) {
  const stdout = [];
  const stderr = [];
  const output = [];
  let capturedBytes = 0;
  let overflow = false;
  const consume = (chunk, values, target) => {
    if (stream) target.write(chunk);
    if (overflow) return;
    capturedBytes += chunk.length;
    if (capturedBytes > MAX_CAPTURE_BYTES) {
      overflow = true;
      return;
    }
    values.push(chunk);
    output.push(chunk);
  };
  child.stdout.on("data", (chunk) => consume(chunk, stdout, process.stdout));
  child.stderr.on("data", (chunk) => consume(chunk, stderr, process.stderr));
  return () => ({
    overflow,
    stdout: Buffer.concat(stdout).toString("utf8"),
    stderr: Buffer.concat(stderr).toString("utf8"),
    output: Buffer.concat(output).toString("utf8"),
  });
}
