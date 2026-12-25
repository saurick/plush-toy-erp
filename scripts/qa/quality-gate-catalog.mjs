import { buildAffectedPlan } from "./affected.mjs";

import { QUALITY_GATE_CATALOG } from "./lib/quality-gate-definitions.mjs";

export { QUALITY_GATE_CATALOG };

const RISK_RULES = Object.freeze([
  Object.freeze({
    key: "database",
    label: "数据库与迁移",
    risk: "Schema 与 migration 不一致会让目标环境无法安全升级。",
    highRisk: true,
    gates: Object.freeze(["migration-integrity", "test-data-isolation"]),
    evidence: Object.freeze([
      "Ent 生成物",
      "Atlas migration",
      "atlas.sum",
      "db-guard",
      "migration sequence",
    ]),
    patterns: Object.freeze([
      /^server\/internal\/data\/model\/schema\//u,
      /^server\/internal\/data\/model\/migrate\//u,
      /^server\/atlas\.sum$/u,
      /migration|database|db-guard/iu,
    ]),
  }),
  Object.freeze({
    key: "security",
    label: "权限与安全",
    risk: "权限绕过或敏感信息泄漏会直接破坏岗位边界。",
    highRisk: true,
    gates: Object.freeze(["authorization-boundary", "strict"]),
    evidence: Object.freeze([
      "未登录与 disabled",
      "无权限与角色",
      "owner / assignee / status",
      "super_admin",
      "敏感信息扫描",
    ]),
    patterns: Object.freeze([
      /permission|rbac|auth|login|session|secret|credential/iu,
      /^server\/internal\/service\/.*jsonrpc/iu,
    ]),
  }),
  Object.freeze({
    key: "workflow-fact",
    label: "Workflow 与业务事实",
    risk: "流程状态和事实过账混淆会形成错误库存、出货或财务结果。",
    highRisk: true,
    gates: Object.freeze(["workflow-fact-boundary", "full"]),
    evidence: Object.freeze([
      "done 不等于 Fact posted",
      "blocked / rejected",
      "幂等与非法状态",
      "恢复路径",
      "事务失败",
    ]),
    patterns: Object.freeze([
      /workflow|process_runtime|inventory|shipment|finance|invoice|receipt/iu,
      /^server\/internal\/(?:biz|data|service)\//u,
    ]),
  }),
  Object.freeze({
    key: "frontend",
    label: "前端页面",
    risk: "静态检查通过仍可能遗漏真实交互、错误态和移动端布局问题。",
    highRisk: false,
    gates: Object.freeze(["browser-experience", "full"]),
    evidence: Object.freeze([
      "页面合同测试",
      "错误边界",
      "真实浏览器",
      "浅色与深色",
      "移动端、长文本和失败态",
    ]),
    patterns: Object.freeze([/^web\/src\//u, /^web\/scripts\//u]),
  }),
  Object.freeze({
    key: "pdf-chromium",
    label: "PDF 与 Chromium",
    risk: "打印与 PDF 必须由真实 Chromium 渲染证明，不能只看 DOM。",
    highRisk: false,
    gates: Object.freeze(["browser-experience", "full"]),
    evidence: Object.freeze([
      "Chromium / PDF 测试",
      "稳定依赖层",
      "真实渲染",
      "生产镜像边界",
    ]),
    patterns: Object.freeze([/pdf|print|chromium|playwright/iu]),
  }),
  Object.freeze({
    key: "release",
    label: "CI、镜像与发布",
    risk: "构建绿色不能自动证明制品身份、checksum、SBOM 或回滚能力。",
    highRisk: true,
    gates: Object.freeze(["release-identity", "strict"]),
    evidence: Object.freeze([
      "Workflow 合同",
      "source archive",
      "Exact-SHA",
      "image identity 与 checksum",
      "SBOM 与 rollback",
    ]),
    patterns: Object.freeze([
      /^\.gitlab-ci\.yml$/u,
      /^\.github\/workflows\//u,
      /^scripts\/deploy\//u,
      /Dockerfile|compose|release|deploy/iu,
    ]),
  }),
  Object.freeze({
    key: "test-data",
    label: "测试数据",
    risk: "fixture、seed 或导入数据若不隔离，可能污染长期数据库。",
    highRisk: true,
    gates: Object.freeze(["test-data-isolation", "full"]),
    evidence: Object.freeze([
      "固定 profile",
      "一次性数据库",
      "run identity 与 TTL",
      "成功和失败清理",
      "cleanup readback",
    ]),
    patterns: Object.freeze([
      /fixture|seed|testdata|demo-data|data-preparation|import/iu,
    ]),
  }),
]);

function unique(values) {
  return [...new Set(values)];
}

function percentile(values, ratio) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[
    Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)
  ];
}

function receiptCurrent(receipt, repository, operations) {
  if (!receipt || receipt.status !== "passed") return false;
  if (receipt.gitCommit !== repository.commit) return false;
  if (!repository.dirty) return receipt.treeState === "clean";
  return operations.some(
    (operation) =>
      operation.repository.fingerprint === repository.fingerprint &&
      operation.profile === receipt.profile &&
      operation.status === "passed" &&
      operation.receipt?.finishedAt === receipt.finishedAt,
  );
}

export function buildQualityGateStatistics(
  operations,
  { profile, repository },
) {
  const candidates = operations
    .filter(
      (operation) =>
        operation.profile === profile &&
        operation.status === "passed" &&
        operation.repository.dirty === repository.dirty &&
        operation.receipt?.status === "passed",
    )
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const environmentFingerprint =
    candidates[0]?.receipt?.environmentFingerprint || "";
  const comparable = candidates.filter(
    (operation) =>
      operation.receipt.environmentFingerprint === environmentFingerprint,
  );
  const durations = comparable.map((operation) => operation.receipt.durationMs);
  return Object.freeze({
    sampleCount: durations.length,
    medianDurationMs: percentile(durations, 0.5),
    slowerDurationMs: percentile(durations, 0.9),
    enoughSamples: durations.length >= 3,
    environmentFingerprint,
    treeState: repository.dirty ? "dirty" : "clean",
  });
}

export function deriveQualityGateRisks(changedFiles) {
  return RISK_RULES.map((rule) => {
    const matchedCount = changedFiles.filter((file) =>
      rule.patterns.some((pattern) => pattern.test(file)),
    ).length;
    return {
      key: rule.key,
      label: rule.label,
      risk: rule.risk,
      highRisk: rule.highRisk,
      gates: [...rule.gates],
      evidence: [...rule.evidence],
      matchedCount,
    };
  }).filter((rule) => rule.matchedCount > 0);
}

export function buildQualityGateGapAnalysis({
  changedFiles,
  repository,
  receipts = {},
  operations = [],
  range = "current",
  risk = "all",
  root,
}) {
  const affected = buildAffectedPlan(changedFiles, { root });
  let categories = deriveQualityGateRisks(changedFiles).map((category) => {
    const gateResults = category.gates.map((gateKey) => {
      const gate = QUALITY_GATE_CATALOG.find((item) => item.key === gateKey);
      if (!gate) {
        throw new Error(`quality gate catalog entry missing: ${gateKey}`);
      }
      const profile =
        gateKey === "strict" || gateKey === "release-identity"
          ? "strict"
          : "full";
      const receipt = receipts[profile] || null;
      return {
        gateKey,
        label: gate.label,
        status: receiptCurrent(receipt, repository, operations)
          ? "current"
          : receipt
            ? "stale"
            : "missing",
      };
    });
    const missing = gateResults.filter((item) => item.status !== "current");
    return {
      ...category,
      gateResults,
      status: missing.length === 0 ? "covered" : "missing",
      missing: missing.map((item) => item.gateKey),
    };
  });
  if (risk === "high") {
    categories = categories.filter((category) => category.highRisk);
  }
  return Object.freeze({
    kind: "plush.quality-gate-gap-analysis",
    range,
    risk,
    changedCount: changedFiles.length,
    affectedScopes: affected.affectedScopes,
    maxAffectedScope: affected.maxAffectedScope,
    localGate: affected.localGate,
    matched: categories.length > 0,
    categories,
    boundaries: Object.freeze([
      "本地门禁结果不证明目标环境发布",
      "部署 smoke 与回滚证据需要固定目标读回",
      "自动化通过不替代客户 UAT 与签收",
    ]),
  });
}

export function buildQualityGateComplexityCandidates({
  changedFiles,
  operations,
  receipts,
  repository,
  localGate,
}) {
  const candidates = [];
  for (const profile of ["full", "strict"]) {
    const stats = buildQualityGateStatistics(operations, {
      profile,
      repository,
    });
    if (!stats.enoughSamples) {
      candidates.push({
        key: `${profile}-sample-shortage`,
        gateKeys: [profile],
        signal: "暂无足够样本",
        detail: `${profile === "strict" ? "严格" : "完整"}门禁的同环境、同工作区状态样本少于 3 次，暂不判断趋势。`,
        recommendation: "需要人工确认，不能自动删除",
        severity: "info",
      });
    }
  }
  if (localGate === "full" && changedFiles.length > 0 && changedFiles.length <= 3) {
    candidates.push({
      key: "narrow-change-full",
      gateKeys: ["full"],
      signal: "窄改动触发完整门禁",
      detail:
        "当前改动文件较少，但 affected 合同因全局入口或未知路径保守升级为 full。",
      recommendation: "建议评估映射是否过宽",
      severity: "warning",
    });
  }
  for (const profile of ["full", "strict"]) {
    const receipt = receipts[profile];
    const stages = receipt?.stageTimings || [];
    const preparationMs = stages
      .filter((stage) =>
        ["strict_profile", "environment_profile"].includes(stage.id),
      )
      .reduce((total, stage) => total + stage.durationMs, 0);
    if (receipt?.durationMs > 0 && preparationMs / receipt.durationMs >= 0.3) {
      candidates.push({
        key: `${profile}-preparation-cost`,
        gateKeys: [profile],
        signal: "准备阶段耗时偏高",
        detail: "最近一次可见记录中，配置与工具链准备占总耗时至少 30%。",
        recommendation: "建议评估共享依赖准备",
        severity: "warning",
      });
    }
  }
  const fingerprints = new Map();
  for (const operation of operations) {
    const key = `${operation.profile}:${operation.repository.fingerprint}`;
    if (!fingerprints.has(key)) fingerprints.set(key, new Set());
    fingerprints.get(key).add(operation.status);
  }
  if (
    [...fingerprints.values()].some(
      (statuses) => statuses.has("failed") && statuses.has("passed"),
    )
  ) {
    candidates.push({
      key: "recent-result-variance",
      gateKeys: ["full", "strict"],
      signal: "近期结果波动较大",
      detail: "相同仓库指纹曾同时出现失败和通过，需要核对是否为偶发环境问题。",
      recommendation: "需要人工确认，不能自动删除",
      severity: "warning",
    });
  }
  candidates.push({
    key: "strict-full-layering",
    gateKeys: ["full", "strict"],
    signal: "共享同一 full 主路径",
    detail: "strict 通过正式脚本复用 full，而不是复制第二份测试列表。",
    recommendation: "有独立高风险价值，建议保留",
    severity: "success",
  });
  return candidates;
}

export function buildQualityGateGovernance({
  changedFiles,
  operations,
  receipts,
  repository,
  filter = "relevant",
  q = "",
  root,
}) {
  const affected = buildAffectedPlan(changedFiles, { root });
  const risks = deriveQualityGateRisks(changedFiles);
  const relevantGateKeys = new Set([
    ...(affected.localGate === "full" ? ["full"] : []),
    ...risks.flatMap((risk) => risk.gates),
  ]);
  const complexity = buildQualityGateComplexityCandidates({
    changedFiles,
    operations,
    receipts,
    repository,
    localGate: affected.localGate,
  });
  const attentionKeys = new Set(complexity.flatMap((item) => item.gateKeys));
  const keyword = String(q || "")
    .trim()
    .toLowerCase();
  const rows = QUALITY_GATE_CATALOG.filter((gate) => {
    if (filter === "relevant" && !relevantGateKeys.has(gate.key)) return false;
    if (filter === "attention" && !attentionKeys.has(gate.key)) return false;
    if (!keyword) return true;
    return [gate.label, gate.prevents, gate.trigger, gate.key]
      .join(" ")
      .toLowerCase()
      .includes(keyword);
  }).map((gate) => {
    const profile = gate.profiles.find((profile) =>
      receiptCurrent(receipts[profile], repository, operations),
    ) || gate.profiles.find((profile) => receipts[profile]) || gate.profiles[0];
    const stats = buildQualityGateStatistics(operations, {
      profile,
      repository,
    });
    const receipt = receipts[profile] || null;
    return {
      ...gate,
      current: receiptCurrent(receipt, repository, operations),
      recentResult: receipt?.status || "missing",
      statistics: stats,
      advice:
        complexity.find((item) => item.gateKeys.includes(gate.key))
          ?.recommendation || "当前未发现客观复杂度信号",
    };
  });
  return Object.freeze({
    kind: "plush.quality-gate-governance",

    filter,
    q: String(q || ""),
    changedCount: changedFiles.length,
    rows,
    complexity,
  });
}

export function qualityGateCatalogSourceKeys() {
  return unique(QUALITY_GATE_CATALOG.flatMap((gate) => gate.sources));
}
