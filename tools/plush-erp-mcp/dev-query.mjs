import path from "node:path";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "../..");
const page = (rows, offset) => ({
  total: rows.length, rows: rows.slice(offset, offset + 25), nextOffset: rows.length > offset + 25 ? offset + 25 : null,
});

async function chain({ query, nodeId, offset }) {
  if (Boolean(query) === Boolean(nodeId)) return { error: "请选择关键词或节点 ID 其中一项。" };
  const { runBusinessMap } = await import("../../scripts/qa/business-map.mjs");
  const { result, exitCode } = await runBusinessMap(query ? ["--find", query] : ["--node", nodeId]);
  if (exitCode) return { error: "未找到对应节点，请核对关键词或编号。" };
  if (query) return page(result.nodes, offset);
  const { id, label, chain, roles, fiveTuple, relatedSteps, decisionKeys } = result.node;
  return {
    id, label, chain, roles, fiveTuple, decisionKeys, structureHash: result.structureHash,
    steps: relatedSteps.map(({ key, condition, ports }) => ({ key, condition, ports })),
    binding: result.erpBinding, scope: "静态登记，未执行业务动作，不代表当前账号获准或事实已经发生。",
  };
}

async function evidence({ nodeId }) {
  const { createDevBusinessChainAuditService } = await import("../../web/dev-server/devBusinessChainAuditPlugin.mjs");
  const service = createDevBusinessChainAuditService({ projectRoot: root });
  const { batch, commit, head, nodes, warning, message, sourceDiffAvailable } = await service.nodeEvidence(true, undefined, undefined, true);
  const node = nodes?.find(item => item.id === nodeId);
  if (!node) return { error: message || "该节点没有对应的证据登记，请检查节点 ID。" };
  const { levels, changes, definition, nodeFreshness, executionStatus, testCount, directImplementationRefs, verificationRefs } = node;
  return {
    nodeId, batch, commit, head, warning, message, sourceDiffAvailable, levels, changes, definition,
    nodeFreshness, executionStatus, testCount, directImplementationRefs, verificationRefs,
    scope: "L4 为最近可核验批次的实跑判断；L2 未运行编译器核验符号。登记用例数不等于已执行数。",
  };
}

async function delivery({ query, id, version, sha, offset }) {
  if (Boolean(query) === Boolean(id) || (query && (version || sha))) return { error: "按关键词检索，或按记录 ID 查询决定与交付。" };
  const { createProductChangeStore } = await import("../../web/dev-server/devProductChangeDatabase.mjs");
  const { createChangeTraceReader } = await import("../../web/dev-server/productChangeTrace.mjs");
  const { productChangeHistory, filterProductChangeRecords } = await import("../../web/src/dev-workbench/config/devProductCoreChangeRecords.mjs");
  const store = createProductChangeStore();
  try {
    if (query) {
      const rows = filterProductChangeRecords(await store.list(), { query });
      return page(rows.map(({ id, title, status }) => ({ id, title, status })), offset);
    }
    const record = await store.get(id);
    if (!record) return { error: "需求记录不存在。" };
    const history = productChangeHistory(record);
    const current = history.find(event => event.type === "decided")?.decisionVersion;
    const selected = version ?? current;
    const result = { id, title: record.title, status: record.status, latestVersion: current };
    if (!selected) return { ...result, message: "尚无已确认决定。" };
    if (!current || selected > current) return { error: "找不到该决定版本。" };
    const trace = await createChangeTraceReader({ projectRoot: root, localOnly: true })(record, selected, sha);
    const events = history.filter(e => e.version === selected);
    return {
      ...result, ...trace,
      verified: events.filter(e => e.type === "verified").map(({ at, passed, tests, sha, dirty, fingerprint }) =>
        ({ at, passed, tests, sha, dirty, fingerprint })),
      acceptance: events.filter(e => e.type === "acceptance").map(e => ({
        at: e.at, result: e.result, operation: e.operation,
        matched: Boolean(e.implementation === trace.sha && trace.deployments?.items.some(d => d.id === e.operation && d.sha === e.sha)),
      })),
      scope: "按决定关联的本地提交及最近 50 条部署与回滚回执。exact=false 仅表示包含该提交，不证明当前环境或签收。",
    };
  } finally {
    await store.close();
  }
}

export function diagnosis(records, { requestId, traceId, offset }) {
  if (Boolean(requestId) === Boolean(traceId)) return { error: "请指定一个请求号或一个链路 ID。" };
  const rows = records.filter(r => requestId ? r.request_id === requestId || r.origin_request_id === requestId :
    r.trace_id === traceId || r["trace.id"] === traceId);
  const keys = ["ts", "level", "request_id", "origin_request_id", "trace.id", "trace_id", "rpc.service", "rpc.method",
    "outcome", "status", "code", "rpc_result_code", "latency", "duration"];
  return {
    ...page(rows.map(r => Object.fromEntries(keys.filter(k => ["number", "string"].includes(typeof r[k])).map(k => [k, r[k]]))), offset),
    scanned: records.length, scope: "本次运行的最近 1000 行以内。无匹配不代表没有发生，不返回请求内容、堆栈或原始报错。",
  };
}

export async function queryTool(name, args) {
  switch (name) {
    case "business_chain": return chain(args);
    case "test_evidence": return evidence(args);
    case "change_impact": return (await import("./dev-impact.mjs")).impact(root, args);
    case "delivery_trace": return delivery(args);
    case "runtime_diagnosis": {
      const { readDevLogs } = await import("../../scripts/read-dev-logs.mjs");
      return diagnosis(await readDevLogs(["server", "--lines", "1000"], { project: root }), args);
    }
    case "purchase_inbound":
    case "task_access":
      return (await import("./dev-erp.mjs")).readERP(args, process.env.PLUSH_DEV_ERP_TOKEN);
    default: return { error: "未登记的工具。" };
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const name = process.argv[2];
  try {
    process.stdout.write(JSON.stringify(await queryTool(name, JSON.parse(readFileSync(0, "utf8")))));
  } catch {
    const errors = {
      runtime_diagnosis: "无法读取运行日志，请检查本机后端与日志权限。",
      delivery_trace: "无法核验需求，请检查专用库、决定版本及关联提交。",
    };
    process.stdout.write(JSON.stringify({ error: errors[name] ?? "未能核对证据，请检查工作区版本、依赖和本地回执。" }));
  }
}
