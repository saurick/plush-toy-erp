import { execFileSync } from "node:child_process";
import { collectChangedFiles, buildAffectedPlan } from "../../scripts/qa/affected.mjs";
import { buildQualityGateGapAnalysis } from "../../scripts/qa/quality-gate-catalog.mjs";
import { DEV_QUALITY_GATE_PROFILES, listDevQualityGateOperations, resolveDevQualityGateOperationStore } from "../../scripts/qa/dev-quality-gate-operation-store.mjs";
import { readFixedQualityGateReceipt } from "../../web/dev-server/devQualityGatePlugin.mjs";
import { readRepositoryIdentity, assertRepositoryIdentityEqual } from "../../scripts/qa/lib/repository-identity.mjs";
import { FIELD_LINKAGE_CASE_CATALOG, FIELD_LINKAGE_FIELD_CATALOG } from "../../web/src/erp/qa/fieldLinkageCatalog.mjs";
import { RpcInspection } from "../../web/src/dev-workbench/config/rpcInspection.generated.mjs";

function fieldMatches(root, field) {
  const normalize = name => name.replaceAll("_", "").toLowerCase();
  const key = normalize(field);
  const fields = FIELD_LINKAGE_FIELD_CATALOG.filter(item =>
    [item.fieldKey, item.fieldLabel, ...item.docLabels].some(name => normalize(name) === key));
  const cases = FIELD_LINKAGE_CASE_CATALOG.filter(item =>
    item.fieldKeys.some(name => normalize(name) === key || fields.some(f => f.fieldKey === name)));
  const matches = cases.map(({ title, testFile, scenarioKey }) => ({ type: "case", title, testFile, scenarioKey }));
  for (const [domain, methods] of Object.entries(RpcInspection)) {
    for (const [method, contract] of Object.entries(methods)) {
      for (const side of ["parameters", "response"]) {
        for (const { name, source } of contract[side]) {
          if (normalize(name.split(".").at(-1).replace(/\[\]$/u, "")) === key) {
            matches.push({ type: "rpc", rpc: domain + "." + method, side, name, source });
          }
        }
      }
    }
  }
  // 只返回版本控制内的引用文件名。文本匹配不能证明运行时依赖。
  const snake = field.replace(/([a-z\d])([A-Z])/gu, "$1_$2").toLowerCase();
  const variants = new Set([field, snake, snake.replace(/_([a-z])/gu, (_, c) => c.toUpperCase())]);
  for (const { fieldKey } of fields) {
    variants.add(fieldKey);
    variants.add(fieldKey.replace(/([a-z\d])([A-Z])/gu, "$1_$2").toLowerCase());
  }
  try {
    const paths = execFileSync("git", ["--no-optional-locks", "grep", "-IlziF", ...[...variants].flatMap(v => ["-e", v]),
      "--", "web/src/erp", "web/src/common", "server/internal/biz", "server/internal/service", "server/internal/data",
      ":(exclude)server/internal/data/model/ent/**"], { cwd: root, encoding: "utf8", timeout: 8000, maxBuffer: 4 * 1024 * 1024 });
    for (const file of paths.split("\0").filter(Boolean)) matches.push({ type: "reference", file });
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  return { fields, matches };
}

export async function impact(root, { range, field, offset }) {
  const repository = await readRepositoryIdentity(root);
  const changedFiles = collectChangedFiles({ root, staged: range === "staged" });
  const plan = buildAffectedPlan(changedFiles, { root });
  const receipts = {};
  const receiptStatus = {};
  for (const profile of DEV_QUALITY_GATE_PROFILES) {
    try {
      receipts[profile] = readFixedQualityGateReceipt(root, profile);
      receiptStatus[profile] = receipts[profile]?.status ?? "missing";
    } catch {
      receiptStatus[profile] = "invalid";
    }
  }
  const operations = listDevQualityGateOperations(resolveDevQualityGateOperationStore(root));
  const gaps = buildQualityGateGapAnalysis({ root, range, changedFiles, repository, receipts, operations });
  const { fields, matches } = field ? fieldMatches(root, field) : {
    matches: plan.commands.map(({ id, label, scope, reasons }) => ({ id, label, scope, matchedFiles: reasons.length })),
  };
  assertRepositoryIdentityEqual(repository, await readRepositoryIdentity(root));
  return {
    range, repository, changedCount: changedFiles.length, scopes: plan.affectedScopes, localGate: plan.localGate,
    gates: gaps.categories.map(({ key, label, gateResults }) => ({ key, label, gateResults })), receiptStatus,
    followUps: plan.followUps.map(({ id, scope }) => ({ id, scope })),
    field, fields, total: matches.length, rows: matches.slice(offset, offset + 30),
    nextOffset: matches.length > offset + 30 ? offset + 30 : null,
    scope: "选测未执行。门禁回执按当前工作区匹配，不能证明暂存版独立通过。字段按当前目录和已跟踪源码查引用，不能穷尽动态调用。",
  };
}
