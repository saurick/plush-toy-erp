import assert from "node:assert/strict";
import test from "node:test";
import { createGitlabDeliveryProvider, GITLAB_DELIVERY_PROJECT, GITLAB_PIPELINE_TIMINGS_CONTRACT } from "../deploy/gitlab-delivery-provider.mjs";
import { CI_STRICT_JOB_NAMES } from "./ci-quality-shard.mjs";
import { CI_BROWSER_QUALITY_LANES, CI_QUALITY_STAGE_LANE_SCHEMA } from "./ci-quality-stage-lane.mjs";
import { browserPerformance } from "./ci-browser-performance.mjs";

const jobName = CI_BROWSER_QUALITY_LANES.boundary_entry_print.job;
const success = { status: "completed", conclusion: "success" };
const sha = "a".repeat(40);
function run(id, durationMs = 100000) {
  return {
    id, attempt: id, gitSha: sha, workflow: "ci", event: "push", ...success,
    jobs: [...CI_STRICT_JOB_NAMES, jobName].map((name, i) => ({
      id: id * 100 + i, name, durationMs, ...success,
    })),
  };
}
function receipt(id) {
  const pipeline = Math.floor(id / 100);
  return {
    schemaVersion: CI_QUALITY_STAGE_LANE_SCHEMA, lane: "boundary_entry_print",
    gitSha: sha, repository: GITLAB_DELIVERY_PROJECT, protectedDefaultBranch: true,
    ref: "refs/heads/main", pipeline: { id: String(pipeline), iid: String(pipeline), source: "push" },
    job: { id: String(id), name: jobName }, status: "passed", shard: "browser", cleanupPassed: true,
    browser: { observation: { resources: { samples: 10, peakTreeCpuPercent: 200, peakTreeRssMiB: 400 + pipeline } } },
  };
}
const timings = (runs) => ({ schemaVersion: GITLAB_PIPELINE_TIMINGS_CONTRACT, runs });

test("取最近五次完整成功流水线，同次去重且只计算最后一轮通过的作业", async () => {
  const latest = run(6, 130000);
  latest.jobs.unshift({ id: 1, name: jobName, status: "completed", conclusion: "failure" });
  const partial = run(8);
  partial.jobs.pop();
  const docs = run(9);
  docs.jobs = docs.jobs.filter(({ name }) => ["plan", "CI Gate"].includes(name));
  const runs = [run(1), run(2), run(3), run(4, 121000), run(5, 122000), latest,
    latest, { ...run(7), conclusion: "failure" }, docs, { ...run(10), event: "merge_request_event" }];
  const result = await browserPerformance(timings(runs), receipt);
  assert.deepEqual(result.samples.map(({ pipeline }) => pipeline), [6, 5, 4, 3, 2]);
  assert.equal(result.samples[0].attempts, 2);
  assert.equal(result.over120, 3);
  assert.equal(result.medianMs, 121000);
  assert.equal(result.changes.durationMs, 19500);
  assert.equal(result.changes.peakTreeRssMiB, 2.5);
  assert.match(result.review, /拆分/u);
  const missing = await browserPerformance(timings([partial, ...runs]), receipt);
  assert.deepEqual(missing.unavailable, [8]);
  assert.deepEqual(missing.samples.map(({ pipeline }) => pipeline), [6, 5, 4, 3]);
  assert.equal(missing.review, "样本不足");
});

test("观察线严格大于阈值，缺少资源证据不补零，错误身份不能用于趋势", async () => {
  const history = (ms) => timings([1, 2, 3, 4, 5].map((id) => run(id, ms)));
  assert.equal((await browserPerformance(history(90000), receipt)).review, "观察线内");
  const result = await browserPerformance(history(120000), (id) => ({ ...receipt(id), browser: {} }));
  assert.equal(result.review, "复核耗时");
  assert.equal(result.over120, 0);
  assert.equal(result.changes.peakTreeCpuPercent, null);
  const partial = await browserPerformance(history(1), async () => { throw new Error("missing"); });
  assert.equal(partial.review, "样本不足");
  assert.equal(partial.medianMs, null);
  for (const key of ["samples", "peakTreeRssMiB", "peakTreeCpuPercent"]) {
    await assert.rejects(browserPerformance(history(1), (id) => {
      const invalid = receipt(id);
      invalid.browser.observation.resources[key] = -1;
      return invalid;
    }), /资源样本无效/u);
  }
  for (const change of [{ lane: "other" }, { schemaVersion: "other" }, { pipeline: { ...receipt(500).pipeline, iid: "1" } },
    { ref: "other" }, { protectedDefaultBranch: false }, { gitSha: "b".repeat(40) },
    { cleanupPassed: false }, { job: { name: jobName, id: "3" } }, { pipeline: { id: "42" } }]) {
    await assert.rejects(browserPerformance(history(100000), (id) => ({ ...receipt(id), ...change })), /身份或结果/u);
  }
});

test("只读读取固定项目内的浏览器作业回执，不允许调用方指定下载路径", async () => {
  const provider = createGitlabDeliveryProvider({
    env: { PLUSH_GITLAB_TOKEN: "test-token-never-returned" },
    request: async (url, options) => {
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      assert.equal(new URL(url).pathname, "/api/v4/projects/" + encodeURIComponent(GITLAB_DELIVERY_PROJECT) +
        "/jobs/113/artifacts/output/ci/browser-lanes/boundary_entry_print.json");
      return Response.json(receipt(113));
    },
  });
  await assert.rejects(provider.readBrowserLaneReceipt("../other"), /identity/u);
  assert.equal((await provider.readBrowserLaneReceipt(113)).job.id, "113");
});
