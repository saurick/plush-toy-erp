import { readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { projectGitlabCiEvidence } from "../deploy/gitlab-ci-evidence.mjs";
import {
  createGitlabDeliveryProvider, GITLAB_DELIVERY_PROJECT, GITLAB_PIPELINE_TIMINGS_CONTRACT, latestJobAttempts,
} from "../deploy/gitlab-delivery-provider.mjs";
import { validBrowserResources } from "./lib/browser-evidence.mjs";
import { CI_BROWSER_QUALITY_LANES, CI_QUALITY_STAGE_LANE_SCHEMA } from "./ci-quality-stage-lane.mjs";
import { readCiReceiptJson } from "./lib/ci-receipt-support.mjs";

const lane = CI_BROWSER_QUALITY_LANES.boundary_entry_print;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// 旧版成功记录仍能反映真实作业时间，缺少的分组或采样不能用零填充。
export async function browserPerformance(timings, readLane) {
  if (timings.schemaVersion !== GITLAB_PIPELINE_TIMINGS_CONTRACT || !Array.isArray(timings.runs)) {
    throw new Error("流水线时间数据无效");
  }
  const samples = [];
  const seen = new Set();
  const unavailable = [];
  for (const run of [...timings.runs].sort((a, b) => b.id - a.id)) {
    if (samples.length + unavailable.length === 5) break;
    if (!Number.isSafeInteger(run.id) || seen.has(run.id)) continue;
    seen.add(run.id);
    const proof = projectGitlabCiEvidence({ ...timings, runs: [run] }, { commit: run.gitSha, dirty: true });
    if (proof.status !== "passed") continue;
    const job = latestJobAttempts(run.jobs).find((item) => item.name === lane.job);
    if (!(job?.durationMs > 0) || !Number.isSafeInteger(job.durationMs)) {
      unavailable.push(run.id);
      continue;
    }
    let receipt;
    try {
      receipt = await readLane(job.id);
    } catch {
      unavailable.push(run.id);
      continue;
    }
    if (receipt?.schemaVersion !== CI_QUALITY_STAGE_LANE_SCHEMA || receipt.lane !== "boundary_entry_print" ||
        !Number.isSafeInteger(run.attempt) || run.attempt <= 0 || receipt.pipeline?.iid !== String(run.attempt) ||
        receipt.repository !== GITLAB_DELIVERY_PROJECT || receipt.ref !== "refs/heads/main" ||
        receipt.protectedDefaultBranch !== true || receipt.gitSha !== run.gitSha ||
        receipt.pipeline?.id !== String(run.id) || receipt.pipeline?.source !== run.event ||
        receipt.job?.id !== String(job.id) || receipt.job.name !== lane.job ||
        receipt.status !== "passed" || receipt.shard !== "browser" || receipt.cleanupPassed !== true) {
      throw new Error(`流水线 ${run.id} 的浏览器回执身份或结果不符`);
    }
    const observation = receipt.browser?.observation;
    if (observation !== undefined && !validBrowserResources(observation?.resources)) {
      throw new Error("浏览器资源样本无效");
    }
    samples.push({
      pipeline: run.id, sha: run.gitSha, job: job.id,
      attempts: run.jobs.filter(({ name }) => name === job.name).length,
      durationMs: job.durationMs, pipelineMs: run.durationMs,
      layouts: receipt.browser?.layout?.measurements?.length ?? 0,
      views: observation?.workbench?.checked ?? null,
      groups: observation?.groups?.map(({ id, startMs, endMs }) => ({ id, durationMs: endMs - startMs })) ?? null,
      peakTreeRssMiB: observation?.resources?.peakTreeRssMiB ?? null,
      peakTreeCpuPercent: observation?.resources?.peakTreeCpuPercent ?? null,
    });
  }
  const durations = samples.map(({ durationMs }) => durationMs);
  const sufficient = samples.length === 5 && !unavailable.length;
  const medianMs = sufficient ? median(durations) : null;
  const over120 = durations.filter((value) => value > 120000).length;
  const review = !sufficient ? "样本不足" : over120 >= 3 ? "评估拆分或记录不可拆原因"
    : medianMs > 90000 ? "复核耗时" : "观察线内";
  const changes = {};
  for (const field of ["durationMs", "peakTreeRssMiB", "peakTreeCpuPercent"]) {
    const values = samples.map((sample) => sample[field]);
    changes[field] = sufficient && values.every(Number.isFinite) ? values[0] - median(values.slice(1)) : null;
  }
  return { review, medianMs, over120, changes, unavailable, samples };
}

async function main(args) {
  let timings, readLane;
  if (args.length === 1 && args[0] === "--gitlab") {
    const { resolveDevGitlabCredential } = await import("../../web/scripts/startWebDev.mjs");
    const { token } = await resolveDevGitlabCredential({});
    if (!token) throw new Error("缺少 GitLab 只读凭据");
    const provider = createGitlabDeliveryProvider({
      env: { PLUSH_GITLAB_TOKEN: token },
      request: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(20000) }),
    });
    timings = await provider.listPipelineTimings({ limit: 20 });
    readLane = provider.readBrowserLaneReceipt;
  } else if (args.length === 2 && args[0] === "--dir") {
    const read = (file) => readCiReceiptJson(path.join(args[1], file), "browser performance input");
    const runs = readdirSync(args[1]).filter((file) => /^pipeline-\d+\.json$/u.test(file)).flatMap((file) => {
      const value = read(file);
      if (value.schemaVersion !== GITLAB_PIPELINE_TIMINGS_CONTRACT) throw new Error("流水线时间数据版本不符");
      return value.runs;
    });
    timings = { schemaVersion: GITLAB_PIPELINE_TIMINGS_CONTRACT, runs };
    readLane = (id) => read(id + "-artifact.json");
  } else {
    throw new Error("请传 --dir 本地回执目录 或 --gitlab");
  }
  const result = await browserPerformance(timings, readLane);
  console.error(`浏览器检查：${result.review}，有效记录 ${result.samples.length}/5，超过 120 秒 ${result.over120} 次。`);
  if (result.unavailable.length) console.error("缺少作业计时或回执的流水线", result.unavailable.join("、"));
  if (result.medianMs !== null) {
    const delta = (value, unit) => value === null ? "缺少采样" : (value > 0 ? "+" : "") + value + unit;
    const { durationMs, peakTreeCpuPercent, peakTreeRssMiB } = result.changes;
    console.error(`五次中位耗时 ${result.medianMs / 1000} 秒。最新一次相对前四次中位数，耗时 ${delta(durationMs, " ms")}，CPU 峰值 ${delta(peakTreeCpuPercent, " 个百分点")}，内存峰值 ${delta(peakTreeRssMiB, " MiB")}。`);
  }
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error) => {
    console.error("浏览器性能核对失败", error.message);
    process.exitCode = 1;
  });
}
