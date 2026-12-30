#!/usr/bin/env node

import crypto from "node:crypto";
import fs from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseEvidenceArgs, requireOption, repoRelativePath } from "./release-evidence-args.mjs";
import { validateRuntimeManifest } from "../qa/customer-config-runtime-manifest.mjs";
import { CommandError, runEvidenceCli } from "../lib/cli.mjs";

const DEFAULT_CUSTOMER = "yoyoosun";
const EVIDENCE_FILE = "customer-config-manifest-evidence.json";
const DEFAULT_REVIEW_STATUS = "draft";
const VALID_REVIEW_STATUSES = new Set(["draft", "approved"]);

const USAGE = `Customer config manifest evidence generator

Usage:
  node scripts/deploy/customer-config-manifest-evidence.mjs \\
    --manifest output/customers/yoyoosun/customer-config-runtime-manifest.json \\
    --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD> \\
    --review-status draft|approved \\
    --reviewer <reviewer-name>

With release executor report cross-check:
  node scripts/deploy/customer-config-manifest-evidence.mjs \\
    --manifest output/customers/yoyoosun/customer-config-runtime-manifest.json \\
    --release-report output/customers/yoyoosun/customer-config-release/customer-config-release-report.json \\
    --evidence-dir deployments/yoyoosun/evidence/releases/<YYYY-MM-DD> \\
    --review-status draft|approved \\
    --reviewer <reviewer-name>

This writes customer-config-manifest-evidence.json into an existing release
evidence directory. It validates the manifest shape, computes its sha256, and
records a sanitized review record. The default review status is draft; pass
--review-status approved only after the manifest review has actually passed.
It does not call the backend, upload raw customer files, run migration, import
business data, or write Workflow / Fact runtime state.`;

class CliError extends CommandError {}

export function parseCliArgs(argv) {
  return parseEvidenceArgs(argv, CliError, {
    defaults: {
      customer: DEFAULT_CUSTOMER,
      help: false,
      reviewStatus: DEFAULT_REVIEW_STATUS,
    },
    values: {
      manifest: "manifest",
      "evidence-dir": "evidenceDir",
      "release-report": "releaseReport",
      reviewer: "reviewer",
      "review-status": "reviewStatus",
      customer: "customer",
    },
  });
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function writeJson(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(filePath))
    .digest("hex");
}

function assertMeaningful(value, message) {
  if (!String(value || "").trim()) {
    throw new CliError(message, 2);
  }
}

function normalizeReviewStatus(value) {
  const reviewStatus = String(value || DEFAULT_REVIEW_STATUS).trim();
  if (!VALID_REVIEW_STATUSES.has(reviewStatus)) {
    throw new CliError("--review-status must be draft or approved", 2);
  }
  return reviewStatus;
}

function validateReleaseReport(report, manifest, manifestSha256) {
  if (report.customerKey !== manifest.customer_key) {
    throw new CliError("release report customerKey does not match manifest");
  }
  if (report.revision !== manifest.revision) {
    throw new CliError("release report revision does not match manifest");
  }
  if (report.manifestSha256 !== manifestSha256) {
    throw new CliError("release report manifestSha256 does not match manifest");
  }
}

export async function buildCustomerConfigManifestEvidence(options, runtime = {}) {
  const repoRoot = runtime.repoRoot || process.cwd();
  requireOption(CliError, options, "manifest");
  requireOption(CliError, options, "evidenceDir");
  requireOption(CliError, options, "reviewer");
  assertMeaningful(options.reviewer, "--reviewer must not be empty");
  const reviewStatus = normalizeReviewStatus(options.reviewStatus);
  if ((options.customer || DEFAULT_CUSTOMER) !== DEFAULT_CUSTOMER) {
    throw new CliError(`Only ${DEFAULT_CUSTOMER} is supported by this evidence generator today`);
  }

  const evidenceDir = path.resolve(repoRoot, options.evidenceDir);
  if (!fs.existsSync(evidenceDir) || !fs.statSync(evidenceDir).isDirectory()) {
    throw new CliError(`evidence dir must already exist: ${options.evidenceDir}`);
  }

  const manifestPath = path.resolve(repoRoot, options.manifest);
  if (!fs.existsSync(manifestPath)) {
    throw new CliError(`manifest not found: ${options.manifest}`);
  }
  const manifest = await readJson(manifestPath);
  // Review evidence binds the original bytes, including a frozen rollback
  // manifest. New publication still enforces content identity in the executor.
  validateRuntimeManifest(manifest, { publishedRevision: true });
  const manifestSha256 = `sha256:${sha256File(manifestPath)}`;

  let releaseReportPath = "";
  if (options.releaseReport) {
    releaseReportPath = path.resolve(repoRoot, options.releaseReport);
    if (!fs.existsSync(releaseReportPath)) {
      throw new CliError(`release report not found: ${options.releaseReport}`);
    }
    validateReleaseReport(await readJson(releaseReportPath), manifest, manifestSha256);
  }

  return {
    customerKey: manifest.customer_key,
    revision: manifest.revision,
    productVersion: manifest.product_version,
    manifestSha256,
    manifestPath: repoRelativePath(CliError, repoRoot, manifestPath, "manifest"),
    releaseReport: releaseReportPath
      ? repoRelativePath(CliError, repoRoot, releaseReportPath, "release report")
      : "",
    reviewStatus,
    reviewer: String(options.reviewer).trim(),
    generatedAt: new Date().toISOString(),
    redaction: {
      containsSecrets: false,
      containsRawCustomerRows: false,
      containsRawCustomerFiles: false,
    },
    noRawFileUpload: true,
    noDirectDatabaseWrite: true,
    noBusinessDataImport: true,
    noWorkflowFactRuntimeWrite: true,
  };
}

export async function writeCustomerConfigManifestEvidence(options, runtime = {}) {
  const repoRoot = runtime.repoRoot || process.cwd();
  const evidence = await buildCustomerConfigManifestEvidence(options, runtime);
  const evidencePath = path.join(
    path.resolve(repoRoot, options.evidenceDir),
    EVIDENCE_FILE,
  );
  await writeJson(evidencePath, evidence);
  return {
    evidence,
    evidencePath,
  };
}

async function runCli() {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const result = await writeCustomerConfigManifestEvidence(options);
  console.log(`customer config manifest evidence: ${result.evidencePath}`);
  console.log(`revision: ${result.evidence.revision}`);
  console.log(`manifestSha256: ${result.evidence.manifestSha256}`);
  return 0;
}

runEvidenceCli(import.meta.url, runCli, CliError);

export { CliError, DEFAULT_REVIEW_STATUS, EVIDENCE_FILE, USAGE };
