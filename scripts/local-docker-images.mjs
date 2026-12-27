#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { statfsSync } from "node:fs";
import path from "node:path";
import { writeTerminalMessage } from "./terminal-log.mjs";

const label = "dev.plush.local-server";
const imageID = /^sha256:[a-f0-9]{64}$/u;
const buildTag = /^\d{14}-[a-f0-9]{7,40}(?:-local)?$/u;
const mib = (bytes) => (bytes / 1024 ** 2).toFixed(1) + " MiB";

function docker(args) {
  try {
    return execFileSync("docker", args, {
      encoding: "utf8", timeout: 30000, maxBuffer: 8 * 1024 ** 2,
      env: args[0] === "--host" ? { ...process.env, DOCKER_CONTEXT: undefined, DOCKER_HOST: undefined } : process.env,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    throw new Error(`Docker ${args[0] === "--host" ? args[2] : args[0]} 失败或超时，已停止。请重新预览并核对现场。`);
  }
}

const lines = (value) => value.split("\n").filter(Boolean);

// Only retrieve fields used by the plan. Container environments and raw
// inspect output can contain credentials.
function inventory(run, repository) {
  const ids = lines(run(["image", "ls", "--quiet", "--no-trunc",
    "--filter", `label=${label}=${repository}`]));
  const containers = lines(run(["ps", "-aq", "--no-trunc"])).sort();
  if (ids.some((id) => !imageID.test(id)) || containers.some((id) => !/^[a-f0-9]{64}$/u.test(id)))
    throw new Error("Docker 返回的对象标识无效。");
  const used = containers.length ? lines(run(["container", "inspect", "--format",
    "{{.Image}} {{.Config.Image}} {{.State.Status}}", ...containers])).sort() : [];
  if (used.length !== containers.length || used.some((line) => !/^sha256:[a-f0-9]{64} \S+ \S+$/u.test(line)))
    throw new Error("无法确认全部容器的镜像引用。");
  const unique = [...new Set(ids)].sort();
  const images = unique.length ? lines(run(["image", "inspect", "--format",
    '[{{json .Id}},{{json .Created}},{{json .Size}},{{json .RepoTags}},{{json .RepoDigests}},{{json (index .Config.Labels "dev.plush.local-server")}}]', ...unique]))
    .map((line) => {
      const [id, created, size, tags, digests, owner] = JSON.parse(line);
      if (!imageID.test(id) || owner !== repository || !Number.isFinite(Date.parse(created)) ||
          !Number.isSafeInteger(size) || size < 0 || !Array.isArray(tags ?? []) || !Array.isArray(digests ?? []))
        throw new Error("镜像身份或构建信息无法核对。");
      return { id, created, size, tags: (tags ?? []).sort(), digests: (digests ?? []).sort() };
    }) : [];
  if (images.map((entry) => entry.id).sort().join() !== unique.join())
    throw new Error("镜像清单有变化。");
  return { images, used, containers };
}

export function planImages({ action, repository, keep, images, used, containers, daemon }) {
  if (!["image_gc", "docker_prune"].includes(action) ||
      !/^(?:[a-z0-9][a-z0-9.\-_:]*\/)*plush-toy-erp-server$/u.test(repository) ||
      !Number.isSafeInteger(keep) || keep < 2 || !daemon)
    throw new Error("仅支持本项目后端镜像。KEEP_IMAGES 必须为至少 2 的整数。");
  const references = new Set(used.flatMap((line) => line.split(" ").slice(0, 2)));
  const sorted = [...images].sort((a, b) => Date.parse(b.created) - Date.parse(a.created) || b.id.localeCompare(a.id));
  const eligible = sorted.filter(({ id, tags, digests }, index) => {
    if (index < keep || Date.parse(sorted[keep - 1].created) === Date.parse(sorted[index].created) || references.has(id) || digests.length || tags.some((tag) => references.has(tag))) return false;
    if (action === "docker_prune") return tags.length === 0;
    return tags.length === 1 && tags[0].startsWith(repository + ":") &&
      buildTag.test(tags[0].slice(repository.length + 1));
  });
  const digest = createHash("sha256").update(JSON.stringify({
    action, repository, keep, daemon, containers, used, sorted,
  })).digest("hex");
  return { eligible, digest, retained: sorted.length - eligible.length };
}

export function manageImages(action, env = process.env, invoke = docker, write = writeTerminalMessage) {
  const repository = env.PLUSH_LOCAL_IMAGE_NAME;
  const keep = Number(env.PLUSH_KEEP_IMAGES);
  const confirm = env.PLUSH_IMAGE_CONFIRM;
  const endpoint = env.DOCKER_HOST || invoke(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  if (!endpoint.startsWith("unix:///")) throw new Error("仅可操作本机 Docker，拒绝远程目标。");
  const run = (args) => invoke(["--host", endpoint, ...args]);
  const daemon = run(["info", "--format", "{{.ID}}"]);
  const snapshot = () => {
    if (run(["info", "--format", "{{.ID}}"]) !== daemon)
      throw new Error("Docker 目标发生变化，请重新预览。");
    return { action, repository, keep, daemon, ...inventory(run, repository) };
  };
  const report = (phase) => {
    const disk = statfsSync(import.meta.dirname);
    write(`[${phase}] 本机可用 ${mib(disk.bavail * disk.bsize)}，容器状态如下`);
    const states = lines(run(["ps", "-a", "--format", "{{.State}}"]));
    const counts = Object.entries(Object.groupBy(states, (state) => state))
      .map(([state, entries]) => state + " " + entries.length);
    write(counts.join("，") || "无容器");
    write(run(["system", "df"]));
  };
  report("清理前");
  const expected = snapshot();
  const plan = planImages(expected);
  const total = plan.eligible.reduce((n, item) => n + item.size, 0);
  write(`[预览] ${repository} 保留 ${plan.retained} 个，候选 ${plan.eligible.length} 个，逻辑大小 ${mib(total)}（含共享层）。`);
  for (const image of plan.eligible)
    write(`${image.id}  ${image.tags[0] || "无标签"}  ${mib(image.size)}`);
  if (!confirm) {
    if (plan.eligible.length) write(`核对回滚版本后，如获准清理，请沿用原参数并追加 CONFIRM=${plan.digest}`, {tone:"warning"});
    return;
  }
  if (confirm !== plan.digest) throw new Error("清单已变化或确认摘要不匹配，请重新预览。");
  let removed = 0;
  try {
    for (const image of plan.eligible) {
      const current = planImages(snapshot());
      if (current.digest !== planImages(expected).digest || !current.eligible.some((item) => item.id === image.id))
        throw new Error("待清镜像的身份、标签或容器引用已变化，请重新预览。");
      // A full immutable id avoids following a retagged name. No force, no parent pruning.
      run(["image", "rm", "--no-prune", image.id]);
      expected.images = expected.images.filter((item) => item.id !== image.id);
      const rest = run(["image", "ls", "--all", "--quiet", "--no-trunc"]);
      if (lines(rest).includes(image.id) || planImages(snapshot()).digest !== planImages(expected).digest)
        throw new Error("镜像移除后仍可见，已停止。");
      removed++;
      write(`[已核对] 移除 ${image.id}`, {tone:"success"});
    }
  } finally {
    write(`[结果] 已核实移除 ${removed}/${plan.eligible.length} 个镜像。`);
    report("清理后");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    if (process.argv.length !== 3) throw new Error("请从 make image_gc 或 make docker_prune 进入。");
    manageImages(process.argv[2]);
  } catch (error) {
    writeTerminalMessage(`[镜像清理] ${error.message}`, {tone:"error",stream:process.stderr});
    process.exitCode = 1;
  }
}
