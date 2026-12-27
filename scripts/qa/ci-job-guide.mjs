import { CI_JOB_CATALOG } from "./ci-job-catalog.mjs";
import { CI_NODE_TEST_LANES } from "./ci-node-test-lane.mjs";
import { CI_RESOURCE_TEST_LANES } from "./ci-resource-test-lane.mjs";
import {
  CI_BROWSER_QUALITY_LANES,
  CI_SERVER_QUALITY_LANES,
  CI_WEB_QUALITY_LANES,
} from "./ci-quality-stage-lane.mjs";
import { CI_QUALITY_SHARDS } from "./ci-quality-shard.mjs";

export const CI_JOB_GUIDE_SCHEMA = "plush.ci-job-guide/v1";

const QUALITY_LANE_REGISTRIES = {
  web: CI_WEB_QUALITY_LANES,
  server: CI_SERVER_QUALITY_LANES,
  browser: CI_BROWSER_QUALITY_LANES,
};

function diagnosticsFor(guide) {
  const identityStep =
    "核对当前 Job 的 protected main、exact SHA、plan / range 与输入制品身份。";
  const resultStep =
    "保存本 lane 回执；成功或失败均读回本次资源清理，缺结果或零执行不能算通过。";
  const defaultTriage = [
    "从 Job 完整日志定位第一个失败子步骤、退出码和错误上下文；下游 skipped 不代表新的失败。",
    "核对本机与 CI 的 SHA、工具版本、文件范围和环境；本机复现用正式同名测试或 affected，不伪造 GitLab 身份。",
    "修复后补相关反例与选测关系，再核对新候选证据；保留原 attempt，重试通过不证明根因已修复。",
  ];
  const make = (
    entry,
    environment,
    steps,
    evidence,
    source,
    triage = defaultTriage,
  ) =>
    Object.freeze({
      entry,
      environment,
      steps: Object.freeze(steps),
      evidence: Object.freeze(evidence),
      sources: Object.freeze([".gitlab-ci.yml", source]),
      triage: Object.freeze(triage),
    });
  for (const [lane, definition] of Object.entries(CI_NODE_TEST_LANES)) {
    if (guide.name !== definition.job) continue;
    return make(
      `node scripts/qa/ci-node-test-lane.mjs --lane ${lane}`,
      "每个 Runner 账号最多同时执行两次离线安装，安装结束后即可并行测试。分组名 database / browser 在这里指 Node 合同测试，不等于真实数据库或浏览器验收。",
      [
        identityStep,
        `按正式目录选择 ${definition.profiles.join(" / ")} 分组${definition.testPartition ? `的 ${definition.testPartition} 分区` : ""}，运行测试并解析 TAP，要求实际执行、零失败与零 skip。`,
        "检查本任务的 QA、运维和浏览器产物目录，残留源码副本或 node_modules 会阻断通过。",
        "核对前后源码与环境身份，输出该 lane 的摘要和指纹。",
      ],
      [`output/ci/node-lanes/${lane}.json`],
      "scripts/qa/ci-node-test-lane.mjs",
    );
  }
  for (const [lane, definition] of Object.entries(CI_RESOURCE_TEST_LANES)) {
    if (guide.name !== definition.job) continue;
    return make(
      `node scripts/qa/ci-resource-test-lane.mjs --lane ${lane}`,
      "CI 专用入口；等待 Web / Server 汇总，使用精确分区的资源敏感合同与模拟运行场景。",
      [
        identityStep,
        `执行登记测试 ${definition.testFile}，核对 case 清单、实际执行数与 TAP。`,
        "比较运行前后受管临时资源清单，核对进程 / 端口 / 文件清理与零残留。",
      ],
      [`output/ci/resource-lanes/${lane}.json`],
      "scripts/qa/ci-resource-test-lane.mjs",
    );
  }
  for (const [shard, registry] of Object.entries(QUALITY_LANE_REGISTRIES)) {
    for (const [lane, definition] of Object.entries(registry)) {
      if (guide.name !== definition.job) continue;
      const requirements = [
        definition.pnpm ? "使用共享安装名额离线安装锁定的 pnpm 依赖" : "无需恢复 pnpm 缓存",
        definition.postgres
          ? "本 Job 独立 PostgreSQL、随机端口与正式迁移"
          : "不持有 PostgreSQL",
        definition.chromium
          ? "校验运行包后解压本 Job 的 Chromium 与 sandbox"
          : "不解压 Chromium",
      ];
      return make(
        `node scripts/qa/ci-quality-stage-lane.mjs --shard ${shard} --lane ${lane}`,
        `CI 专用入口；${requirements.join("；")}。`,
        [
          identityStep,
          `正式子入口：${definition.command.join(" ")}`,
          `检查内容：${guide.checks.join("；")}。${definition.substeps?.length ? `子步骤：${definition.substeps.join(" → ")}。` : ""}`,
          resultStep,
        ],
        [
          `output/ci/${shard}-lanes/${lane}.json`,
          ...(definition.webBuild ? ["web/build/"] : []),
          ...(lane === "critical_postgres" ? ["output/ci/critical-postgres.json"] : []),
        ],
        "scripts/qa/ci-quality-stage-lane.mjs",
        [
          shard === "web"
            ? "lint 先查文件与行号、使用的配置及测试文件是否也在范围内；构建失败看首个编译错误和 DEV 残留。"
            : shard === "server"
              ? "区分生成漂移、迁移 blocker、事务断言和 PDF 初始化失败；先查相应子步骤，不把容器启动成功当成验证完成。"
              : "先查同 SHA 的 Web 制品、Chromium 初始化和端口就绪，再查页面断言；日志缺失先补证据。",
          ...defaultTriage.slice(1),
        ],
      );
    }
  }
  for (const [shard, definition] of Object.entries(CI_QUALITY_SHARDS)) {
    if (guide.name !== definition.job) continue;
    return make(
      `node scripts/qa/ci-quality-shard.mjs --shard ${shard}`,
      "CI 专用入口；依赖以对应 SHA 的真实 needs 为准。汇总读取上游回执，静态、安全及 Node shared 收口仍有自身检查。Node 汇总先使用共享名额离线安装依赖。",
      [
        identityStep,
        `领域职责：${guide.summary}`,
        `核对 ${guide.checks.join("；")}，确认同 SHA、plan、执行数量与必要清理证据。`,
      ],
      [`output/ci/shards/${shard}.json`],
      "scripts/qa/ci-quality-shard.mjs",
      [
        "先判断失败来自自身命令还是上游回执校验；缺失、旧 SHA、摘要不完整和清理失败分别定位，不能手工补绿色 JSON。",
        ...defaultTriage.slice(1),
      ],
    );
  }
  const special = {
    plan: {
      entry: ".gitlab-ci.yml → plan.script → node scripts/qa/ci-plan.mjs",
      environment:
        "Node / gitleaks 版本与仓库身份正确，before/base SHA 可读；main 按实际路径选择 docs/full，MR 使用 affected。",
      steps: [
        "按推送或合并请求的基线选测。主干完整检查另从已核验的数据库检查点覆盖之前未通过的迁移。",
        "main 从已审计检查点扫描到本次 SHA，MR 使用可信 diff base；只读取 Git 对象和基线规则。",
        "检查 diff/log，生成计划和信任回执；完整汇总重新核对历史范围、规则对象和 digest。",
      ],
      evidence: [
        "output/ci/plan.json",
        "output/ci/range.txt",
        "output/ci/trust.json",
      ],
      source: "scripts/qa/ci-plan.mjs",
    },
    prepare: {
      entry: ".gitlab-ci.yml → prepare.script",
      environment:
        "唯一 cache writer；Runner 容量、root-owned sandbox helper、精确 sudo policy、包源与受校验 Playwright Package。",
      steps: [
        "读取容量证据并执行 sandbox preflight，失败则停止准备。",
        "按 CI 的 PNPM_MAX_WORKERS 上限安装锁定的 pnpm 依赖，准备校验过的 Playwright ZIP，再执行 go mod download。",
        "验证缓存目录存在，运行时解压目录尚未创建；输出 cache=prepared。",
      ],
      evidence: ["output/ci/runner-capacity-observation.json"],
      source: "scripts/qa/ci-playwright-runtime.mjs",
    },
    quality_affected: {
      entry: ".gitlab-ci.yml → quality_affected.script",
      environment: "合并请求流水线使用本次 plan 与 range。",
      steps: ["核对计划、范围与环境标志。", "按选定模式验证，向 CI Gate 交接结果。"],
      evidence: ["output/ci/plan.json", "GitLab quality_affected Job 日志"],
      source: "scripts/qa/affected.mjs",
    },
    quality_docs: {
      entry: ".gitlab-ci.yml → quality_docs.script → affected.sh",
      environment: "同 SHA 的 docs 计划与 Node。按选中的检查准备锁定的 Web 依赖。",
      steps: [
        "确认计划只包含普通 Markdown；数据库生成文档和任何非 Markdown 改动走 full。",
        "检查文档登记、链接、命名和相关边界。计划命中岗位手册、接口消费者或控制台测试时，安装锁定的 Web 依赖并运行对应检查。",
        "核对工作区零漂移；通过只表示文档检查成功，不产生 strict 证据。",
      ],
      evidence: ["output/ci/plan.json", "output/ci/checks/quality_docs", "GitLab quality_docs Job 日志"],
      source: "scripts/qa/affected.mjs",
    },
    quality_aggregate: {
      entry: "node scripts/qa/ci-quality-aggregate.mjs",
      environment:
        "同 Pipeline / SHA 的七领域回执、source archive、构建 digest、清理与零 skip 证据齐全。",
      steps: [
        "逐领域校验身份、计划、回执完整性与执行数量。",
        "校验 schema 生成、构建及数据库 / 浏览器清理，不重跑上游测试。",
        "形成 terminal、receipt、evidence manifest，交给 CI Gate 固化。",
      ],
      evidence: [
        "output/ci/evidence/terminal.json",
        "output/ci/evidence/receipt.json",
        "output/ci/evidence/evidence-manifest.json",
      ],
      source: "scripts/qa/ci-quality-aggregate.mjs",
    },
    "CI Gate": {
      entry: ".gitlab-ci.yml → CI Gate.script",
      environment:
        "full 依赖 protected main 的 aggregate，docs 依赖 quality_docs，MR 依赖 quality_affected；对应的成功证据必须存在。",
      steps: [
        "docs 和 MR 核对作业回执的流水线、SHA 和计划摘要；完整 main 核对三个证据文件及当前分支保护身份。",
        "上传到 plush-ci-evidence 的 pipeline-<id>-job-<id>-<sha> 版本，失败仍阻断。",
        "清理临时凭据文件；发布链另行读回同 SHA 的不可变证据。",
      ],
      evidence: [
        "output/ci/evidence/",
        "GitLab Generic Package：plush-ci-evidence",
      ],
      source: "scripts/qa/ci-quality-aggregate.mjs",
    },
    pdf_runtime_monitor: {
      entry: ".gitlab-ci.yml → pdf_runtime_monitor.script",
      environment:
        "仅受保护默认分支的指定 schedule；不属于普通 main push 质量检查。",
      steps: [
        "核对固定打印镜像、实际 Chromium 与系统包。",
        "检查上游稳定版本、可修复漏洞及体积预算。",
        "报告升级候选；真实 PDF 验证与镜像更新另走正式流程。",
      ],
      evidence: ["GitLab pdf_runtime_monitor Job 日志与 artifacts"],
      source: "scripts/qa/README.md",
    },
  }[guide.name];
  return special
    ? make(
        special.entry,
        special.environment,
        special.steps,
        special.evidence,
        special.source,
      )
    : null;
}

function hasControlCharacter(value) {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint <= 31 || codePoint === 127;
  });
}

function freezeGuide(guide) {
  if (
    !guide ||
    typeof guide !== "object" ||
    typeof guide.name !== "string" ||
    guide.name.length < 1 ||
    guide.name.length > 120 ||
    hasControlCharacter(guide.name) ||
    typeof guide.label !== "string" ||
    guide.label.length < 1 ||
    guide.label.length > 80 ||
    typeof guide.summary !== "string" ||
    guide.summary.length < 1 ||
    guide.summary.length > 240 ||
    !Array.isArray(guide.checks) ||
    guide.checks.length < 1 ||
    guide.checks.length > 8 ||
    guide.checks.some(
      (item) =>
        typeof item !== "string" ||
        item.length < 1 ||
        item.length > 120 ||
        hasControlCharacter(item),
    ) ||
    typeof guide.outcome !== "string" ||
    guide.outcome.length < 1 ||
    guide.outcome.length > 240
  ) {
    throw new Error("CI Job guide is invalid");
  }
  return Object.freeze({
    ...guide,
    checks: Object.freeze([...guide.checks]),
    diagnostics: diagnosticsFor(guide),
    registered: true,
  });
}

export const CI_JOB_GUIDES = Object.freeze(CI_JOB_CATALOG.map((job) =>
  freezeGuide({ ...job, checks: job.checks.map(({ label }) => label) }),
));

const guideByName = new Map(CI_JOB_GUIDES.map((guide) => [guide.name, guide]));
if (guideByName.size !== CI_JOB_GUIDES.length) {
  throw new Error("CI Job guides are not unique");
}

function fallbackGuide(name) {
  return Object.freeze({
    name,
    label: name,
    summary: "当前流水线包含该 Job，但仓库尚未登记用途说明。",
    checks: Object.freeze(["当前检查清单尚未登记"]),
    outcome: "页面继续展示实际状态；执行细节以 GitLab Job 日志为准。",
    diagnostics: null,
    registered: false,
  });
}

export function projectCiJobGuides(jobNames) {
  if (!Array.isArray(jobNames) || jobNames.length > 100) {
    throw new Error("CI Job guide projection is invalid");
  }
  const names = jobNames.map((value) => String(value || ""));
  if (
    names.some(
      (name) =>
        name.length < 1 || name.length > 120 || hasControlCharacter(name),
    ) ||
    new Set(names).size !== names.length
  ) {
    throw new Error("CI Job guide projection is invalid");
  }
  return Object.freeze(
    names.map((name) => guideByName.get(name) || fallbackGuide(name)),
  );
}
