import {
  CI_STRICT_JOB_NAMES,
  CI_STRICT_PIPELINE_SOURCES,
} from "../qa/ci-quality-shard.mjs";
import { GITLAB_PIPELINE_TIMINGS_CONTRACT, latestJobAttempts } from "./gitlab-delivery-provider.mjs";

// 只判定 Provider 已归一化的同一提交证据。发布执行端仍须核验受保护主分支和正式证据包。
function pipelineResult(run) {
  if (run.status !== "completed") return "running";
  if (run.conclusion !== "success" || !Array.isArray(run.jobs)) return "failed";

  if (run.jobs.some((job) => !Number.isSafeInteger(job?.id) || !job.name)) return "failed";
  const jobs = latestJobAttempts(run.jobs);
  if (jobs.some((job) => job.status !== "completed" || job.conclusion !== "success")) return "failed";
  const names = new Set(jobs.map((job) => job.name));
  if (CI_STRICT_JOB_NAMES.every((name) => names.has(name))) return "passed";
  const docs = ["plan", "quality_docs", "CI Gate"];
  return names.size === docs.length && docs.every((name) => names.has(name))
    ? "docs_passed"
    : "failed";
}

export function projectGitlabCiEvidence(timings, repository) {
  if (
    timings?.schemaVersion !== GITLAB_PIPELINE_TIMINGS_CONTRACT ||
    !Array.isArray(timings.runs) ||
    !/^[0-9a-f]{40}$/u.test(repository?.commit) ||
    typeof repository?.dirty !== "boolean"
  ) {
    throw new Error("Invalid GitLab CI evidence");
  }
  const runs = timings.runs
    .filter((run) =>
      run?.gitSha === repository.commit &&
      run.workflow === "ci" &&
      CI_STRICT_PIPELINE_SOURCES.includes(run.event),
    )
    .sort((a, b) => b.id - a.id);

  // 同一 SHA 可能有手动完整验证和普通文档流水线，优先采用最近的完整通过记录。
  let selected = null;
  for (const run of runs) {
    const status = pipelineResult(run);
    if (!selected || status === "passed") {
      selected = { status, id: run.id, finishedAt: run.finishedAt || null };
    }
    if (status === "passed") break;
  }
  return {
    gitSha: repository.commit,
    status: selected?.status || "missing",
    current: Boolean(selected),
    coversWorkingTree: selected?.status === "passed" && !repository.dirty,
    pipeline: selected && { id: selected.id, finishedAt: selected.finishedAt },
  };
}

// 派发前重新核对同一提交的有效证据包，页面缓存不能授权发布。
export async function readCurrentReleaseCI(provider, repository, project = projectGitlabCiEvidence) {
  const timings = await provider.listPipelineTimings({ limit: 20, sha: repository.commit });
  const evidence = project(timings, repository);
  if (evidence?.status !== "passed" || evidence.current !== true ||
      evidence.coversWorkingTree !== true || evidence.gitSha !== repository.commit) return null;
  const pipeline = timings.runs.find((run) => run.id === evidence.pipeline?.id);
  if (!pipeline) return null;
  const proof = await provider.readCiEvidencePackage({ sha: evidence.gitSha, pipeline }).catch(() => null);
  if (!Number.isSafeInteger(proof?.validUntil) || proof.validUntil <= Date.now()) return null;
  return evidence;
}
