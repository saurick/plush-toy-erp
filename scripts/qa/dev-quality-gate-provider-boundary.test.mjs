import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { projectGitlabCiEvidence } from "../deploy/gitlab-ci-evidence.mjs";
import { CI_STRICT_JOB_NAMES } from "./ci-quality-shard.mjs";
import { CI_JOB_GUIDES, projectCiJobGuides } from "./ci-job-guide.mjs";
import { calls, name, nodes, syntax } from "./lib/dev-source-ast.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const SHA = "a".repeat(40);

function read(relativePath) {
  return readFileSync(path.join(ROOT, relativePath), "utf8");
}

function providerTiming(jobNames) {
  return {
    schemaVersion: "plush.delivery-pipeline-timings/v1",
    runs: [
      {
        id: 501,
        attempt: 1,
        workflow: "ci",
        event: "push",
        status: "completed",
        conclusion: "success",
        gitSha: SHA,
        createdAt: "2026-09-02T00:00:00.000Z",
        finishedAt: "2026-09-02T00:05:00.000Z",
        queueMs: 1_000,
        durationMs: 300_000,
        url: "https://gitlab.example.test/pipelines/501",
        jobs: jobNames.map((name, index) => ({
          id: index + 1,
          name,
          status: "completed",
          conclusion: "success",
          durationMs: (index + 1) * 1_000,
        })),
      },
    ],
  };
}

test("only a complete exact-SHA run with the latest successful attempts proves a clean tree", () => {
  const repo = { commit: SHA, dirty: false };
  const check = (timings) => projectGitlabCiEvidence(timings, repo);
  const incomplete = providerTiming(["setup-renamed", "quality_new_lane", "CI Gate"]);
  assert.equal(check(incomplete).status, "failed");
  const timing = providerTiming(CI_STRICT_JOB_NAMES);
  const run = timing.runs[0];
  assert.equal(check(timing).coversWorkingTree, true);
  assert.equal(projectGitlabCiEvidence(timing, { ...repo, dirty: true }).coversWorkingTree, false);
  const docs = providerTiming(["plan", "quality_docs", "CI Gate"]);
  assert.equal(check(docs).status, "docs_passed");
  assert.equal(check(docs).coversWorkingTree, false);
  assert.equal(check({ ...timing, runs: [{ ...run, event: "schedule" }] }).status, "missing");
  assert.equal(check({ ...timing, runs: [{ ...run, gitSha: "b".repeat(40) }] }).status, "missing");
  run.event = "web";
  timing.runs.unshift({ ...docs.runs[0], id: 502 });
  assert.equal(check(timing).pipeline.id, 501);
  const gate = run.jobs.find((job) => job.name === "CI Gate");
  run.jobs.unshift({ ...gate, id: 990, conclusion: "failure" });
  assert.equal(check(timing).coversWorkingTree, false);
  run.jobs.push({ ...gate, id: 991 });
  assert.equal(check(timing).coversWorkingTree, true);
  run.jobs = run.jobs.filter((job) => job.name !== "CI Gate");
  assert.equal(check(timing).coversWorkingTree, false);
});

test("DEV quality gate has no second CI job topology source", () => {
  assert.equal(
    existsSync(
      path.join(
        ROOT,
        "web/src/dev-workbench/config/devQualityGateServerPipeline.mjs",
      ),
    ),
    false,
  );

  const plugin = read("web/dev-server/devQualityGatePlugin.mjs");
  const provider = read("scripts/deploy/gitlab-delivery-provider.mjs");
  const config = read("web/src/dev-workbench/config/devQualityGates.mjs");
  const page = read("web/src/dev-workbench/pages/DevQualityGatesPage.jsx");
  const references = (source) => nodes(syntax(source)).flatMap((node) => {
    if (node.type === 'Identifier' || node.type === 'JSXIdentifier') return [node.name]
    if (node.type === 'StringLiteral' || node.type === 'JSXText') return [node.value]
    if (node.type === 'TemplateElement') return [node.value.raw]
    return []
  }).join('\n')
  for (const source of [plugin, config, page, read('web/dev-server/devDeliveryBridgePlugin.mjs')]) {
    assert.doesNotMatch(references(source), /listPipelineTimings|listPipelineHistory|readPipelineReports|readCiTopology|serverEvidence|SERVER_CI_JOB_NAMES|SERVER_CI_JOB_CATALOG|localStageIds|devQualityGateServerPipeline|CI 7 分片|七个固定分片/u)
  }
  const cli = syntax(read('scripts/deploy/gitlab-release-cli.mjs'))
  const trace = syntax(read('web/dev-server/productChangeTrace.mjs'))
  const projectionName = (root) => nodes(root, 'ImportDeclaration')
    .find((item) => item.source.value.endsWith('/gitlab-ci-evidence.mjs'))
    ?.specifiers.find((item) => name(item.imported) === 'projectGitlabCiEvidence')?.local.name
  assert(projectionName(cli) && projectionName(trace))
  const projection = nodes(cli, 'AssignmentPattern').find((node) => name(node.right) === projectionName(cli))
  assert(projection && calls(cli, 'readCurrentReleaseCI').some(({ arguments: args }) => name(args[2]) === name(projection.left)))
  assert(calls(trace, projectionName(trace)).length)
  assert.doesNotMatch(references(provider), /readPipelineTopology|\/ci\/lint/u)
  assert.equal(typeof projectCiJobGuides, 'function')
  assert(!nodes(syntax(plugin), 'ImportDeclaration').some((item) =>
    item.source.value.endsWith('child_process') || item.specifiers.some((spec) =>
      /^(?:createOrReuse|transition|cancel|acquire|release)Dev/u.test(name(spec.imported)))))
  const assertNoRuntimeFields = (value) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      assert(!["needs", "status", "durationMs", "queueMs", "history"].includes(key), `static guide contains runtime field: ${key}`);
      assertNoRuntimeFields(child);
    }
  };
  assertNoRuntimeFields(CI_JOB_GUIDES);
});
