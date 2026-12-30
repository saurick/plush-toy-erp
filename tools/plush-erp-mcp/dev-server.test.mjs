import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { readERP } from "./dev-erp.mjs";
import { diagnosis } from "./dev-query.mjs";
import { RpcErrorCode } from "../../web/src/common/consts/errorCodes.js";

const nodeId = "step:purchase_accepted:posts_fact:purchase_lot";
test("独立研发入口仅提供七种查询，拒绝额外参数和未授权业务访问", async t => {
  const client = new Client({ name: "plush-dev-check", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL("./dev-server.mjs", import.meta.url))],
    env: { PLUSH_DEV_ERP_TOKEN: "" },
  }));
  t.after(() => client.close());
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), [
    "business_chain", "change_impact", "delivery_trace", "purchase_inbound", "runtime_diagnosis", "task_access", "test_evidence",
  ]);
  assert.ok(tools.every(tool => tool.annotations.readOnlyHint && !tool.annotations.destructiveHint));
  const call = (name, args) => client.callTool({ name, arguments: args });
  for (const [tool, args] of [
    ["business_chain", { query: "入库", nodeId }], ["purchase_inbound", { receiptId: -1 }],
    ["task_access", { taskId: 2, token: "untrusted" }], ["change_impact", { field: "../secret" }],
    ["runtime_diagnosis", { requestId: ".*" }], ["test_evidence", { nodeId, path: "/tmp" }],
    ["delivery_trace", { id: 1, action: "accept" }], ["execute", {}],
  ]) assert.equal((await call(tool, args)).isError, true, tool);
  const [receipt, access] = await Promise.all([call("purchase_inbound", { receiptId: 1 }), call("task_access", { taskId: 2 })]);
  for (const response of [receipt, access]) assert.match(response.structuredContent.error, /岗位会话/u);
  const result = (await call("business_chain", { nodeId })).structuredContent;
  assert.ok(result.binding.rpc.includes("purchase.post_purchase_receipt"));
  assert.ok(result.binding.rbac.some(row => row.code === "warehouse.inbound.confirm"));
});

test("请求按完整标识定位，未知和缺失不匹配，不暴露原文", () => {
  const records = [
    { request_id: "r1", msg: "private", request: "private", actor_id: 9, code: 7, "trace.id": "a" },
    { request_id: "r10", trace_id: "a" }, { origin_request_id: "r1" }, {},
  ];
  const result = diagnosis(records, { requestId: "r1", offset: 0 });
  assert.deepEqual(result.rows, [{ request_id: "r1", "trace.id": "a", code: 7 }, { origin_request_id: "r1" }]);
  assert.equal(diagnosis(records, { traceId: "a", offset: 0 }).total, 2);
  assert.ok(diagnosis(records, {}).error);
});

const proof = () => new Response("runtime identity matched", { headers: { "X-ERP-Runtime-Identity-Proof": "matched-v1" } });
const ok = data => Response.json({ result: { code: RpcErrorCode.OK, data } });
const auth = "sample-only";
function fixture(handlers) {
  const calls = [];
  return {
    calls,
    async request(url, options) {
      const target = new URL(url);
      assert.equal(target.hostname, "127.0.0.1");
      assert.equal(options.redirect, "error");
      if (target.pathname === "/readyz/runtime-identity") {
        assert.equal(options.headers.Authorization, undefined);
        return proof();
      }
      const { method, params } = JSON.parse(options.body);
      calls.push([target.pathname, method, params]);
      assert.equal(options.headers.Authorization, "Bearer " + auth);
      return handlers[method](params);
    },
  };
}

test("目标不符停止在身份检查，岗位拒绝不泄露服务端报错", async () => {
  let calls = 0;
  const rejected = await readERP({ taskId: 3 }, auth, async () => {
    calls++;
    return new Response("mismatch");
  });
  assert.match(rejected.error, /未发送/u);
  assert.equal(calls, 1);
  const mock = fixture({ explain_action_access: () => Response.json({ result: { code: RpcErrorCode.PERMISSION_DENIED, message: "private" } }) });
  const result = await readERP({ taskId: 3 }, auth, mock.request);
  assert.match(result.error, /无权/u);
  assert.doesNotMatch(JSON.stringify(result), /private/u);
  assert.equal(mock.calls.length, 1);
});

test("任务归属与动作独立读回，限制为同一任务", async () => {
  const data = { task_id: 3, actions: [{ task_id: 3, allowed: false, reason_code: "terminal_task", secret: "private" }] };
  const mock = fixture({
    explain_action_access: () => ok(data),
    explain_task_assignment: () => ok({ assignment: { task_id: 3, can_handle: false, assignee_id: "private" } }),
  });
  const result = await readERP({ taskId: 3 }, auth, mock.request);
  assert.equal(result.actions[0].allowed, false);
  assert.equal(result.assignment.can_handle, false);
  assert.doesNotMatch(JSON.stringify(result), /private/u);
  assert.deepEqual(mock.calls.map(([route, method]) => [route, method]), [
    ["/rpc/workflow", "explain_action_access"], ["/rpc/workflow", "explain_task_assignment"],
  ]);
  assert.ok((await readERP({ taskId: 4 }, auth, mock.request)).error);
});

test("逐行入库、冲正、分页与越权缺证分开，不输出单价和备注", async () => {
  const receipt = { id: 4, items: [{ id: 2, receipt_id: 4, posted: true, unit_price: "private" }], quality_inspections: [] };
  const row = { id: 7, source_line_id: 2, source_id: 4, source_type: "PURCHASE_RECEIPT", reversal_of_txn_id: 6, note: "private" };
  const handlers = {
    get_purchase_receipt: () => ok({ purchase_receipt: receipt }),
    list_inventory_txns: () => ok({ total: 2, inventory_txns: [row] }),
  };
  const mock = fixture(handlers);
  const read = () => readERP({ receiptId: 4 }, auth, mock.request);
  const result = await read();
  assert.equal(result.lines[0].posted, true);
  assert.equal(result.inventory.nextOffset, 1);
  assert.equal(result.inventory.rows[0].reversal_of_txn_id, 6);
  assert.doesNotMatch(JSON.stringify(result), /private/u);
  assert.deepEqual(mock.calls[1], ["/rpc/inventory", "list_inventory_txns", { source_type: "PURCHASE_RECEIPT", source_id: 4, limit: 50, offset: 0 }]);
  row.source_id = 5;
  assert.ok((await read()).error);
  handlers.list_inventory_txns = () => new Response("private", { status: 403 });
  assert.equal((await read()).inventory.status, "unverified");
  handlers.list_inventory_txns = () => ok({ inventory_txns: [], total: 0 });
  assert.equal((await read()).inventory.total, 0);
});
