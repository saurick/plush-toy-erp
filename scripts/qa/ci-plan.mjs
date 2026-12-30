#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import {
  GITLAB_CI_EVIDENCE_PACKAGE,
  validateGitlabEvidenceManifest,
} from "../deploy/gitlab-strict-terminal-reuse.mjs";
import { buildAffectedPlan, collectChangedFiles } from "./affected.mjs";
import { CI_STRICT_PIPELINE_SOURCES } from "./ci-quality-shard.mjs";
import { DIAGRAM_TEST } from "./lib/diagram-gate.mjs";
import { runGit } from "./lib/git-range.mjs";
import { CUSTOMER_ROLE_HANDBOOK_TEST } from "./lib/customer-role-handbook.mjs";
import {
  LAYOUT_CONSERVATIVE_FULL_SENTINEL,
  LAYOUT_RANGE_PATTERN,
} from "./lib/page-layout-plan.mjs";
import { validateStrictReceiptEvidence } from "./strict-receipt-identity.mjs";

const MODES = new Set(["affected", "docs", "full"]);
// GitLab rules:changes uses Ruby fnmatch: these five cases cover every basename
// without the lowercase .md suffix, including dotfiles and one/two-letter names.
// gitlab-ci.test.mjs guards the matching workflow list against drift.
export const CI_FULL_CHANGE_PATTERNS = Object.freeze([
  "**/*[^d]",
  "**/*[^m]d",
  "**/*[^.]md",
  "**/md",
  "**/d",
  "server/docs/database/**/*",
]);

export function isDocumentationOnlyCIChange(files) {
  return files.every(
    (file) => file.endsWith(".md") && !file.startsWith("server/docs/database/"),
  );
}
const SCHEMA_OR_MIGRATION_PATH =
  /^(?:server\/internal\/data\/model\/(?:schema|ent|migrate)\/|server\/atlas\.hcl$)/u;

// Last independently verified complete main gate. Advancing this baseline
// requires a green protected-main database gate and the reviewed SQL range.
const MAIN_DATABASE_CHECKPOINT = "ceda561cc4349208665c8fd07f646e7045bb1e64";
// 最近一次已通过完整 protected-main CI 的可信布局基线；仅在无法读取
// plush-ci-evidence 历史包时作为保守兜底，防止失败/取消后小修漏检布局。
const MAIN_LAYOUT_CHECKPOINT = "a0652847f8cc10287452ccdb6f7ce4f8b8385b87";
const EXPECTED_GITLAB_API_URL = "https://gitlab.saurick.me/api/v4";
const EXPECTED_REPOSITORY = "saurick/plush-toy-erp";
const CI_EVIDENCE_FILES = Object.freeze([
  "evidence-manifest.json",
  "receipt.json",
  "terminal.json",
]);
const CI_EVIDENCE_VERSION_PATTERN = /^pipeline-(\d+)-job-(\d+)-([0-9a-f]{40})$/u;
const SHA_PATTERN = /^[0-9a-f]{40}$/u;
const SHA256_PATTERN = /^[0-9a-f]{64}$/u;
const EMPTY_TREE_SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MAX_EVIDENCE_PAGES = 5;
const MAX_VERIFIED_CANDIDATES = 5;
const MAX_GIT_ANCESTOR_CHECKS = 30;
const MAX_TOTAL_GITLAB_REQUESTS = 30;
const TOTAL_EVIDENCE_BUDGET_MS = 20_000;
const EVIDENCE_FILE_MAX_BYTES = 5 * 1024 * 1024;

export function mainDatabaseRange(root, checkpoint = MAIN_DATABASE_CHECKPOINT) {
  if (!/^[a-f0-9]{40}$/u.test(checkpoint) ||
      runGit(root, ["merge-base", checkpoint, "HEAD"]).trim() !== checkpoint) {
    throw new Error("CI database checkpoint is not an ancestor of HEAD");
  }
  return checkpoint + "..HEAD";
}

function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function isCommitAncestor(root, candidate, target) {
  try {
    return runGit(root, ["merge-base", candidate, target]).trim() === candidate;
  } catch {
    return false;
  }
}

function commitDistance(root, ancestor, target) {
  const count = Number(runGit(root, ["rev-list", "--count", `${ancestor}..${target}`, "--"]).trim());
  return Number.isSafeInteger(count) && count >= 0 ? count : Number.MAX_SAFE_INTEGER;
}

function createGitlabQueryBudget({
  maxRequests = MAX_TOTAL_GITLAB_REQUESTS,
  budgetMs = TOTAL_EVIDENCE_BUDGET_MS,
  nowMs = Date.now(),
} = {}) {
  return {
    requests: 0,
    maxRequests,
    deadlineMs: nowMs + budgetMs,
    authDenied: false,
    exhausted: false,
  };
}

function consumeBudgetSlot(budget) {
  if (budget.authDenied || budget.exhausted) return false;
  if (budget.requests >= budget.maxRequests || Date.now() >= budget.deadlineMs) {
    budget.exhausted = true;
    return false;
  }
  budget.requests += 1;
  return true;
}

function remainingRequestTimeoutMs(budget) {
  return Math.max(100, Math.min(15_000, budget.deadlineMs - Date.now()));
}

async function fetchGitlabJson(url, token, fetchImpl, budget) {
  if (!consumeBudgetSlot(budget)) return { ok: false, aborted: true };
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { "JOB-TOKEN": token },
    redirect: "error",
    signal: AbortSignal.timeout(remainingRequestTimeoutMs(budget)),
  });
  if (!response.ok) {
    await response.body?.cancel?.();
    if (response.status === 401 || response.status === 403) {
      budget.authDenied = true;
      return { ok: false, authDenied: true, status: response.status };
    }
    return { ok: false, status: response.status };
  }
  const nextPage = Number(response.headers?.get?.("x-next-page") || "0");
  const data = await response.json();
  return {
    ok: true,
    data,
    nextPage: Number.isSafeInteger(nextPage) && nextPage > 0 ? nextPage : 0,
  };
}

async function fetchGitlabBytes(url, token, expectedSize, fetchImpl, budget) {
  if (!Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > EVIDENCE_FILE_MAX_BYTES) {
    return null;
  }
  if (!consumeBudgetSlot(budget)) return null;
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { "JOB-TOKEN": token },
    redirect: "error",
    signal: AbortSignal.timeout(remainingRequestTimeoutMs(budget)),
  });
  if (!response.ok) {
    await response.body?.cancel?.();
    if (response.status === 401 || response.status === 403) {
      budget.authDenied = true;
    }
    return null;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length !== expectedSize) return null;
  return buffer;
}

async function listEvidencePackages({ env, fetchImpl, budget }) {
  if (
    env.CI_API_V4_URL !== EXPECTED_GITLAB_API_URL ||
    !/^\d+$/u.test(String(env.CI_PROJECT_ID || "")) ||
    !String(env.CI_JOB_TOKEN || "")
  ) {
    return null;
  }
  const packages = [];
  const versionCounts = new Map();
  let page = 1;
  while (page > 0 && page <= MAX_EVIDENCE_PAGES) {
    if (budget.authDenied || budget.exhausted) break;
    const url = `${env.CI_API_V4_URL}/projects/${env.CI_PROJECT_ID}/packages?package_name=${GITLAB_CI_EVIDENCE_PACKAGE}&package_type=generic&order_by=created_at&sort=desc&per_page=20&page=${page}`;
    let result;
    try {
      result = await fetchGitlabJson(url, env.CI_JOB_TOKEN, fetchImpl, budget);
    } catch {
      return null;
    }
    if (!result?.ok || !Array.isArray(result.data)) return null;
    for (const item of result.data) {
      if (item?.name !== GITLAB_CI_EVIDENCE_PACKAGE || item?.package_type !== "generic" || item?.status === "error") {
        continue;
      }
      const version = String(item?.version || "");
      const match = CI_EVIDENCE_VERSION_PATTERN.exec(version);
      if (!match || !Number.isSafeInteger(item?.id) || item.id < 1) continue;
      versionCounts.set(version, (versionCounts.get(version) || 0) + 1);
      packages.push({
        id: item.id,
        version,
        pipelineId: match[1],
        gateJobId: match[2],
        sha: match[3],
      });
    }
    if (result.nextPage > page) {
      page = result.nextPage;
    } else if (result.data.length === 20) {
      page += 1;
    } else {
      break;
    }
  }
  return { packages, versionCounts };
}

async function verifyEvidencePackage({ pkg, versionCounts, env, fetchImpl, budget }) {
  if (versionCounts.get(pkg.version) !== 1) return false;
  if (budget.authDenied || budget.exhausted) return false;
  const baseUrl = `${env.CI_API_V4_URL}/projects/${env.CI_PROJECT_ID}`;
  try {
    // 1. 核对控制面流水线（含 IID）与 CI Gate 作业均已成功且身份匹配
    const [pipelineRes, gateJobRes, filesRes] = await Promise.all([
      fetchGitlabJson(`${baseUrl}/pipelines/${pkg.pipelineId}`, env.CI_JOB_TOKEN, fetchImpl, budget),
      fetchGitlabJson(`${baseUrl}/jobs/${pkg.gateJobId}`, env.CI_JOB_TOKEN, fetchImpl, budget),
      fetchGitlabJson(`${baseUrl}/packages/${pkg.id}/package_files?per_page=20`, env.CI_JOB_TOKEN, fetchImpl, budget),
    ]);
    if (budget.authDenied || budget.exhausted) return false;
    const pipeline = pipelineRes?.ok ? pipelineRes.data : null;
    const gateJob = gateJobRes?.ok ? gateJobRes.data : null;
    const packageFiles = filesRes?.ok ? filesRes.data : null;
    if (
      !pipeline ||
      !Number.isSafeInteger(pipeline.id) ||
      String(pipeline.id) !== pkg.pipelineId ||
      !Number.isSafeInteger(pipeline.iid) ||
      pipeline.iid < 1 ||
      pipeline.sha !== pkg.sha ||
      pipeline.ref !== "main" ||
      pipeline.tag === true ||
      pipeline.status !== "success" ||
      !CI_STRICT_PIPELINE_SOURCES.includes(pipeline.source)
    ) {
      return false;
    }
    if (
      !gateJob ||
      !Number.isSafeInteger(gateJob.id) ||
      String(gateJob.id) !== pkg.gateJobId ||
      gateJob.name !== "CI Gate" ||
      gateJob.status !== "success" ||
      gateJob.ref !== "main" ||
      gateJob.tag === true ||
      String(gateJob.pipeline?.id ?? "") !== pkg.pipelineId ||
      gateJob.pipeline?.sha !== pkg.sha
    ) {
      return false;
    }

    // 2. 核对精确三件套文件清单与摘要（防止半成品上传被误判为成功）
    if (!Array.isArray(packageFiles) || packageFiles.length !== CI_EVIDENCE_FILES.length) {
      return false;
    }
    const metaByName = new Map();
    for (const file of packageFiles) {
      if (
        !CI_EVIDENCE_FILES.includes(file?.file_name) ||
        metaByName.has(file.file_name) ||
        !Number.isSafeInteger(file?.size) ||
        file.size <= 0 ||
        !SHA256_PATTERN.test(String(file?.file_sha256 || ""))
      ) {
        return false;
      }
      metaByName.set(file.file_name, file);
    }
    if (metaByName.size !== CI_EVIDENCE_FILES.length) return false;

    const downloaded = new Map();
    for (const name of CI_EVIDENCE_FILES) {
      if (budget.authDenied || budget.exhausted) return false;
      const meta = metaByName.get(name);
      const buffer = await fetchGitlabBytes(
        `${baseUrl}/packages/generic/${GITLAB_CI_EVIDENCE_PACKAGE}/${encodeURIComponent(pkg.version)}/${name}`,
        env.CI_JOB_TOKEN,
        meta.size,
        fetchImpl,
        budget,
      );
      if (!buffer || sha256Buffer(buffer) !== meta.file_sha256) return false;
      downloaded.set(name, buffer);
    }

    const manifest = JSON.parse(downloaded.get("evidence-manifest.json").toString("utf8"));
    const terminalJson = JSON.parse(downloaded.get("terminal.json").toString("utf8"));
    const receipt = JSON.parse(downloaded.get("receipt.json").toString("utf8"));

    // 3. 核对 quality_aggregate 作业身份并直接复用正式证据合同验证器
    const aggregateJobId = String(manifest?.aggregateJob?.id || "");
    if (!/^\d+$/u.test(aggregateJobId)) return false;
    const aggregateJobRes = await fetchGitlabJson(
      `${baseUrl}/jobs/${aggregateJobId}`,
      env.CI_JOB_TOKEN,
      fetchImpl,
      budget,
    );
    if (budget.authDenied || budget.exhausted || !aggregateJobRes?.ok) return false;
    const aggregateJob = aggregateJobRes.data;
    if (
      !aggregateJob ||
      !Number.isSafeInteger(aggregateJob.id) ||
      String(aggregateJob.id) !== aggregateJobId ||
      aggregateJob.name !== "quality_aggregate" ||
      aggregateJob.status !== "success" ||
      aggregateJob.ref !== "main" ||
      aggregateJob.tag === true ||
      String(aggregateJob.pipeline?.id ?? "") !== pkg.pipelineId ||
      aggregateJob.pipeline?.sha !== pkg.sha
    ) {
      return false;
    }

    validateGitlabEvidenceManifest(manifest, {
      sha: pkg.sha,
      pipeline,
      aggregateJob,
      gateJob,
      repository: EXPECTED_REPOSITORY,
    });

    const manifestFiles = new Map(manifest.files.map((item) => [item?.name, item?.sha256]));
    for (const name of ["terminal.json", "receipt.json"]) {
      if (sha256Buffer(downloaded.get(name)) !== manifestFiles.get(name)) return false;
    }
    if (
      terminalJson?.provenance?.source !== "gitlab-ci" ||
      terminalJson?.provenance?.repository !== EXPECTED_REPOSITORY ||
      terminalJson?.provenance?.runId !== String(pipeline.id) ||
      terminalJson?.provenance?.runAttempt !== String(pipeline.iid) ||
      terminalJson?.provenance?.job !== "quality_aggregate" ||
      terminalJson?.provenance?.eventName !== pipeline.source ||
      terminalJson?.provenance?.ref !== "refs/heads/main" ||
      terminalJson?.provenance?.refName !== "main" ||
      terminalJson?.provenance?.headRepository !== EXPECTED_REPOSITORY ||
      terminalJson?.provenance?.conclusion !== "success" ||
      terminalJson?.gitSha !== pkg.sha ||
      terminalJson?.identity?.gitSha !== pkg.sha ||
      terminalJson?.identity?.repository !== EXPECTED_REPOSITORY ||
      terminalJson?.fingerprint !== manifest.terminalFingerprint ||
      terminalJson?.receipt?.sha256 !== manifestFiles.get("receipt.json")
    ) {
      return false;
    }
    validateStrictReceiptEvidence(terminalJson);
    if (
      receipt?.schemaVersion !== "dev-workbench-receipt/v1" ||
      receipt.gate !== "strict" ||
      receipt.profile !== "strict" ||
      receipt.status !== "passed" ||
      receipt.gitCommit !== pkg.sha ||
      receipt.artifactDigests?.["output/ci/quality-aggregate.json"] !==
        `sha256:${manifest.aggregateSha256}`
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// 失败或取消后的小修推送仅看单次 push range 会丢失上一次未验路由。
// 仅在完整核验控制面流水线/Gate 状态及三件套证据后才信任该祖先基线；
// 遇历史分叉、Git 查询异常或无法核验时绝不静默缩窄，保守切到已验 checkpoint 或完整布局覆盖。
export async function resolveMainLayoutRange({
  root = process.cwd(),
  range,
  env = process.env,
  checkpoint = MAIN_LAYOUT_CHECKPOINT,
  fetchImpl = fetch,
} = {}) {
  const normalizedRange = String(range || "").trim();
  const match = /^([0-9a-f]{40})\.\.HEAD$/u.exec(normalizedRange);
  if (!match) {
    return Object.freeze({
      layoutMode: "conservative-full",
      layoutRange: null,
      baselineSource: "conservative-full-invalid-range",
    });
  }
  const beforeSha = match[1];
  if (beforeSha === EMPTY_TREE_SHA) {
    return Object.freeze({
      layoutMode: "cumulative",
      layoutRange: normalizedRange,
      baselineSource: "initial-push-full-tree",
    });
  }

  let headSha;
  try {
    headSha = runGit(root, ["rev-parse", "HEAD"]).trim();
  } catch {
    return Object.freeze({
      layoutMode: "conservative-full",
      layoutRange: null,
      baselineSource: "conservative-full-git-error",
    });
  }
  if (!SHA_PATTERN.test(headSha) || !isCommitAncestor(root, beforeSha, headSha)) {
    return Object.freeze({
      layoutMode: "conservative-full",
      layoutRange: null,
      baselineSource: "conservative-full-diverged-history",
    });
  }

  const budget = createGitlabQueryBudget();
  const listed = await listEvidencePackages({ env, fetchImpl, budget });
  if (listed && !budget.authDenied && !budget.exhausted) {
    // 按 SHA 去重缓存祖先与提交距离，并将本地 Git 探测纳入同一耗时与次数预算。
    const ancestorBySha = new Map();
    const distanceBySha = new Map();
    let uniqueGitChecks = 0;
    const ancestorCandidates = [];
    for (const pkg of listed.packages) {
      if (pkg.sha === headSha) continue;
      let isAnc = ancestorBySha.get(pkg.sha);
      if (isAnc === undefined) {
        if (uniqueGitChecks >= MAX_GIT_ANCESTOR_CHECKS || Date.now() >= budget.deadlineMs) {
          break;
        }
        uniqueGitChecks += 1;
        isAnc = isCommitAncestor(root, pkg.sha, beforeSha);
        ancestorBySha.set(pkg.sha, isAnc);
        if (isAnc) {
          distanceBySha.set(pkg.sha, commitDistance(root, pkg.sha, beforeSha));
        }
      }
      if (!isAnc) continue;
      ancestorCandidates.push({
        pkg,
        distance: distanceBySha.get(pkg.sha),
      });
    }
    ancestorCandidates.sort((a, b) => a.distance - b.distance);
    let verifiedAttempts = 0;
    for (const { pkg, distance } of ancestorCandidates) {
      if (
        budget.authDenied ||
        budget.exhausted ||
        verifiedAttempts >= MAX_VERIFIED_CANDIDATES
      ) {
        break;
      }
      verifiedAttempts += 1;
      const ok = await verifyEvidencePackage({
        pkg,
        versionCounts: listed.versionCounts,
        env,
        fetchImpl,
        budget,
      });
      if (!ok) continue;
      return Object.freeze({
        layoutMode: "cumulative",
        layoutRange: distance === 0 ? normalizedRange : `${pkg.sha}..HEAD`,
        baselineSource:
          distance === 0 ? "verified-before-sha" : "verified-evidence-ancestor",
      });
    }
  }

  if (SHA_PATTERN.test(checkpoint) && isCommitAncestor(root, checkpoint, headSha)) {
    if (isCommitAncestor(root, beforeSha, checkpoint)) {
      return Object.freeze({
        layoutMode: "cumulative",
        layoutRange: normalizedRange,
        baselineSource: "push-range",
      });
    }
    return Object.freeze({
      layoutMode: "cumulative",
      layoutRange: `${checkpoint}..HEAD`,
      baselineSource: "layout-checkpoint-fallback",
    });
  }

  return Object.freeze({
    layoutMode: "conservative-full",
    layoutRange: null,
    baselineSource: "conservative-full-checkpoint-unavailable",
  });
}

export function buildCIPlan({
  files,
  mode,
  root = process.cwd(),
  layoutFiles = null,
  layoutRange = null,
  layoutMode = null,
}) {
  if (!MODES.has(mode)) throw new Error("mode must be affected, docs or full");
  const affected = buildAffectedPlan(files, { root });
  if (
    mode === "docs" &&
    (!isDocumentationOnlyCIChange(affected.changedFiles) || affected.localGate === "full")
  ) {
    throw new Error(
      "docs CI cannot cover code, configuration or generated database documentation",
    );
  }
  const full = mode === "full" || affected.localGate === "full";
  const changedWeb =
    mode !== "docs" && affected.changedFiles.some((file) => file.startsWith("web/"));
  const changedServer =
    mode !== "docs" && affected.changedFiles.some((file) => file.startsWith("server/"));
  const needsGo =
    full ||
    changedServer ||
    affected.commands.some(({ bin, id }) => ["go", "make"].includes(bin) ||
      ["business-consistency", "critical-pg-test", "public-contracts-sync", "public-contract-examples"].includes(id));
  const mcp = affected.commands.find(({ id }) => id === "mcp-integration");
  const mcpViewer = mcp?.args.includes("--viewer") === true;
  const diagram = full || affected.prePushNodeTests.includes(DIAGRAM_TEST);
  const needsWeb =
    diagram ||
    mcpViewer ||
    full ||
    changedWeb ||
    affected.commands.some(({ id, bin, args }) =>
      bin === "pnpm" ||
      ["public-contract-consumers", "business-consistency", "migration-contracts"].includes(id) ||
      args.some((arg) =>
        arg === CUSTOMER_ROLE_HANDBOOK_TEST ||
        arg === "scripts/qa/test-code-governance.test.mjs" ||
        /^scripts\/qa\/dev-(?:entry-boundary|page-governance|flow-state-observatory-boundary|quality-gate-provider-boundary)\.test\.mjs$/u.test(arg) ||
        /^web\/.*\.test\.(?:cjs|js|mjs)$/u.test(arg),
      ),
    );
  const makeData =
    full || affected.changedFiles.some((file) => SCHEMA_OR_MIGRATION_PATH.test(file));
  const needsAtlas =
    full ||
    makeData ||
    affected.commands.some(({ id }) => ["db-guard", "critical-pg-test"].includes(id));
  const needsPostgres =
    full ||
    affected.commands.some((command) =>
      /(?:critical-pg|postgres|populated-upgrade)/u.test(command.id),
    );
  const effectiveLayoutMode =
    layoutMode ||
    (layoutRange === LAYOUT_CONSERVATIVE_FULL_SENTINEL
      ? "conservative-full"
      : "cumulative");
  if (
    effectiveLayoutMode === "cumulative" &&
    layoutRange !== null &&
    (typeof layoutRange !== "string" || !LAYOUT_RANGE_PATTERN.test(layoutRange))
  ) {
    throw new Error("累计布局范围（layoutRange）格式不合法");
  }
  const normalizedLayoutFiles = Array.isArray(layoutFiles)
    ? [...new Set([...affected.changedFiles, ...layoutFiles])].sort((a, b) => a.localeCompare(b))
    : affected.changedFiles;
  return Object.freeze({
    schemaVersion: "plush.ci-plan/v2",
    requestedMode: mode,
    effectiveMode: full ? "full" : mode,
    changedFiles: affected.changedFiles,
    layoutMode: effectiveLayoutMode,
    layoutRange:
      effectiveLayoutMode === "conservative-full" ? null : layoutRange || null,
    layoutChangedFiles: Object.freeze(normalizedLayoutFiles),
    affectedScopes: affected.affectedScopes,
    maxAffectedScope: affected.maxAffectedScope,
    localGate: affected.localGate,
    flags: Object.freeze({
      full,
      makeData,
      needsAtlas,
      needsChromium: full || mcpViewer || diagram,
      diagram,
      needsGo,
      needsPostgres,
      needsSystemTools: full || Boolean(mcp),
      needsWeb,
      sourceArchive: full,
    }),
    affected,
  });
}

function parseArgs(argv) {
  const options = {
    mode: "",
    range: "",
    layoutRange: "",
    resolveLayoutRange: false,
    githubOutput: "",
    out: "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--resolve-layout-range") {
      options.resolveLayoutRange = true;
      continue;
    }
    const mapping = {
      "--mode": "mode",
      "--range": "range",
      "--layout-range": "layoutRange",
      "--github-output": "githubOutput",
      "--out": "out",
    };
    if (mapping[arg]) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      options[mapping[arg]] = value;
      index += 1;
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }
  if (!options.range) throw new Error("--range is required");
  if (!options.resolveLayoutRange && !MODES.has(options.mode)) {
    throw new Error("--mode must be affected, docs or full");
  }
  return options;
}

function writeGitHubOutputs(file, plan) {
  const entries = {
    effective_mode: plan.effectiveMode,
    ...Object.fromEntries(
      Object.entries(plan.flags).map(([key, value]) => [
        key.replace(/[A-Z]/gu, (match) => `_${match.toLowerCase()}`),
        String(value),
      ]),
    ),
  };
  writeFileSync(
    file,
    `${Object.entries(entries)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n")}\n`,
    { flag: "a" },
  );
}

async function main() {
  const root = path.resolve(import.meta.dirname, "../..");
  if (process.argv.length === 3 && process.argv[2] === "--main-database-range") {
    console.log(mainDatabaseRange(root));
    return;
  }
  const options = parseArgs(process.argv.slice(2));
  if (options.resolveLayoutRange) {
    const resolved = await resolveMainLayoutRange({ root, range: options.range });
    process.stderr.write(`[ci-plan:layout-range] source=${resolved.baselineSource} mode=${resolved.layoutMode}\n`);
    console.log(
      resolved.layoutMode === "conservative-full"
        ? LAYOUT_CONSERVATIVE_FULL_SENTINEL
        : resolved.layoutRange,
    );
    return;
  }
  const files = collectChangedFiles({ root, base: options.range });
  const layoutRangeArg = options.layoutRange || options.range;
  const isConservativeFull = layoutRangeArg === LAYOUT_CONSERVATIVE_FULL_SENTINEL;
  const layoutFiles =
    !isConservativeFull && layoutRangeArg !== options.range
      ? collectChangedFiles({ root, base: layoutRangeArg })
      : null;
  const plan = buildCIPlan({
    files,
    mode: options.mode,
    root,
    layoutFiles,
    layoutRange: isConservativeFull ? null : layoutRangeArg,
    layoutMode: isConservativeFull ? "conservative-full" : "cumulative",
  });
  if (options.out) {
    const output = path.resolve(root, options.out);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(plan, null, 2)}\n`);
  }
  if (options.githubOutput) writeGitHubOutputs(options.githubOutput, plan);
  console.log(JSON.stringify(plan, null, 2));
}

const isDirectRun =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main().catch((error) => {
    console.error(`[ci-plan] status=blocked reason=${error.message}`);
    process.exitCode = 2;
  });
}
