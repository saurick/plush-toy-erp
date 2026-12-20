import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";

import { CI_JOB_CATALOG } from "./ci-job-catalog.mjs";
import { CI_NODE_TEST_LANES } from "./ci-node-test-lane.mjs";
import {
  CI_BROWSER_QUALITY_LANES,
  CI_SERVER_QUALITY_LANES,
  CI_WEB_QUALITY_LANES,
} from "./ci-quality-stage-lane.mjs";
import { CI_QUALITY_SHARDS } from "./ci-quality-shard.mjs";
import {
  CI_JOB_GUIDES,
  CI_JOB_GUIDE_SCHEMA,
  projectCiJobGuides,
} from "./ci-job-guide.mjs";
import { CI_RESOURCE_TEST_LANES } from "./ci-resource-test-lane.mjs";

function jobNames(registry) {
  return Object.values(registry).map(({ job }) => job);
}

test("CI Job guide covers registered quality and PDF monitor jobs exactly once", () => {
  const expected = [
    "plan",
    "prepare",
    "quality_docs",
    "quality_affected",
    ...jobNames(CI_NODE_TEST_LANES),
    ...jobNames(CI_RESOURCE_TEST_LANES),
    ...jobNames(CI_WEB_QUALITY_LANES),
    ...jobNames(CI_SERVER_QUALITY_LANES),
    ...jobNames(CI_BROWSER_QUALITY_LANES),
    ...jobNames(CI_QUALITY_SHARDS),
    "quality_aggregate",
    "CI Gate",
    "pdf_runtime_monitor",
  ];

  assert.equal(CI_JOB_GUIDE_SCHEMA, "plush.ci-job-guide/v1");
  assert.equal(new Set(expected).size, expected.length);
  assert.deepEqual(
    CI_JOB_GUIDES.map(({ name }) => name).sort(),
    [...expected].sort(),
  );
  assert(
    CI_JOB_GUIDES.every(
      (guide) =>
        guide.registered === true &&
        guide.checks.length > 0 &&
        Object.isFrozen(guide) &&
        Object.isFrozen(guide.checks),
    ),
  );
  for (const guide of CI_JOB_GUIDES) {
    for (const runtimeField of [
      "needs",
      "status",
      "durationMs",
      "queueMs",
      "history",
    ]) {
      assert.equal(Object.hasOwn(guide, runtimeField), false);
    }
  }
});

test("diagnostic entries and artifact paths stay connected to the executable CI definitions", () => {
  const workflow = readFileSync(new URL("../../.gitlab-ci.yml", import.meta.url), "utf8");
  const artifactPaths = [...workflow.matchAll(/^      - ((?:output|web)\/[^\n]+)$/gmu)].map((match) => match[1]);
  for (const guide of CI_JOB_GUIDES) {
    const detail = guide.diagnostics;
    assert(detail, `${guide.name}: missing diagnostics`);
    if (detail.entry.startsWith("node ")) assert(workflow.includes(detail.entry), `${guide.name}: command drift`);
    for (const source of detail.sources) assert(existsSync(new URL(`../../${source}`, import.meta.url)), source);
    for (const artifact of detail.evidence.filter((item) => item.startsWith("output/") || item.startsWith("web/"))) {
      assert(artifactPaths.some((configured) => configured === artifact || (configured.endsWith("/") && artifact.startsWith(configured))), `${guide.name}: artifact drift: ${artifact}`);
    }
    assert(detail.steps.length > 0 && detail.triage.length > 0);
    assert(Object.isFrozen(detail) && Object.isFrozen(detail.steps));
  }
  assert.equal(projectCiJobGuides(["unregistered_job"])[0].diagnostics, null);
});

test("CI Job guide projection follows actual Job order and fails open only for copy", () => {
  const projected = projectCiJobGuides([
    "quality_node",
    "future_quality_lane",
    "CI Gate",
  ]);

  assert.deepEqual(
    projected.map(({ name }) => name),
    ["quality_node", "future_quality_lane", "CI Gate"],
  );
  assert.equal(projected[0].registered, true);
  assert.equal(projected[1].registered, false);
  assert.match(projected[1].summary, /尚未登记/u);
  assert.equal(projected[2].label, "CI 最终门禁");
  assert(Object.isFrozen(projected));
  assert.throws(
    () => projectCiJobGuides(["quality_node", "quality_node"]),
    /projection is invalid/u,
  );
  assert.throws(
    () => projectCiJobGuides(["bad\njob"]),
    /projection is invalid/u,
  );
  assert.throws(
    () =>
      projectCiJobGuides(
        Array.from({ length: 101 }, (_, index) => `job-${index}`),
      ),
    /projection is invalid/u,
  );
});

test("each check is explained once and registered CI steps cannot disappear from the reader", () => {
  for (const { name, checks } of CI_JOB_CATALOG) {
    const guide = CI_JOB_GUIDES.find((item) => item.name === name);
    assert.deepEqual(guide.checks, checks.map((item) => item.label), name);
    assert.equal(new Set(guide.checks).size, checks.length, name);
    for (const { criterion, pass, fail, illustration } of checks) {
      assert(criterion.trim() && pass.trim() && fail.trim() && pass !== fail, name);
      assert([undefined, "stylelint", "viewport"].includes(illustration), name);
    }
  }
  for (const registry of [
    CI_QUALITY_SHARDS, CI_WEB_QUALITY_LANES, CI_SERVER_QUALITY_LANES,
    CI_BROWSER_QUALITY_LANES, CI_NODE_TEST_LANES,
  ]) {
    for (const { job, stages, substeps, profiles } of Object.values(registry)) {
      const expected = substeps?.length ? substeps : profiles || stages;
      const { checks } = CI_JOB_CATALOG.find(({ name }) => name === job);
      const keys = checks.flatMap(({ step }) => step ? [step] : []);
      // Some fan-in jobs present evidence by lane, not in stage execution order.
      if (registry === CI_QUALITY_SHARDS) assert.deepEqual(keys.sort(), [...expected].sort(), job);
      else assert.deepEqual(keys, expected, job);
    }
  }
});
