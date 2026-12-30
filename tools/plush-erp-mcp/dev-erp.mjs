import { RpcDomain, RpcMethod } from "../../web/src/common/consts/rpcMethods.generated.mjs";
import { RpcErrorCode, isReadAccessDenied } from "../../web/src/common/consts/errorCodes.js";
import { SCENARIO_DEMO_ORIGIN } from "../../scripts/qa/manual-acceptance-target-policy.mjs";
import { LONG_LIVED_DATABASE_NAMES } from "../../scripts/qa/database-target.mjs";
import { verifyDatabaseRuntimeIdentity } from "../../scripts/qa/browser-write-target.mjs";
import { rpcURL } from "../../scripts/qa/lib/manual-acceptance-rpc.mjs";

const pick = (row, keys) => Object.fromEntries(keys.split(" ").map(key => [key, row[key]]));
const invalid = { error: "返回的对象或字段不匹配，无法核对。" };
const denied = { error: "当前岗位会话失效或无权查看，请核对登录和数据范围。" };

export async function readERP({ receiptId, taskId, offset = 0 }, token, request = fetch) {
  if (!token) return { error: "未提供开发环境岗位会话。请在本机通过 PLUSH_DEV_ERP_TOKEN 注入有效会话，不要在聊天中发送。" };
  const backendURL = SCENARIO_DEMO_ORIGIN;
  try {
    await verifyDatabaseRuntimeIdentity({ backendURL, databaseName: LONG_LIVED_DATABASE_NAMES[0] }, request);
  } catch {
    return { error: "无法核实本机开发库，未发送岗位凭据。" };
  }
  async function rpc(domain, method, params) {
    try {
      const response = await request(rpcURL(backendURL, domain), {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: "plush-dev-" + method, method, params }),
      });
      if (response.redirected) return invalid;
      if (!response.ok && isReadAccessDenied({ httpStatus: response.status })) return denied;
      if (!response.ok) return { error: "开发服务请求失败，请核对服务状态。" };
      const { result } = await response.json();
      if (isReadAccessDenied(result)) return denied;
      if (result?.code !== RpcErrorCode.OK) return { error: "业务查询未成功，请核对对象和岗位。", code: Number(result?.code) };
      return { data: result.data };
    } catch {
      return { error: "无法读取开发服务响应，请核对连接与超时。" };
    }
  }

  if (taskId) {
    const params = { task_id: taskId };
    const access = await rpc(RpcDomain.WORKFLOW, RpcMethod.workflow.EXPLAIN_ACTION_ACCESS, params);
    if (access.error) return access;
    const { actions, task_id } = access.data ?? {};
    if (task_id !== taskId || !Array.isArray(actions) || actions.some(a => a.task_id !== taskId || typeof a.allowed !== "boolean")) return invalid;
    const info = await rpc(RpcDomain.WORKFLOW, RpcMethod.workflow.EXPLAIN_TASK_ASSIGNMENT, params);
    if (info.error) return info;
    const assignment = info.data?.assignment;
    if (assignment?.task_id !== taskId || typeof assignment.can_handle !== "boolean") return invalid;
    return {
      taskId, assignment: pick(assignment, "owner_role_key assigned_to_current_admin owner_role_matched work_pool_entitlement_scope_matched can_handle can_urge reason_code reason"),
      actions: actions.map(a => pick(a, "action_key allowed required_permission reason_code reason")),
    };
  }

  const purchase = await rpc(RpcDomain.PURCHASE, RpcMethod.purchase.GET_PURCHASE_RECEIPT, { id: receiptId });
  if (purchase.error) return purchase;
  const receipt = purchase.data?.purchase_receipt;
  if (receipt?.id !== receiptId || !Array.isArray(receipt.items) || !Array.isArray(receipt.quality_inspections) ||
      receipt.items.some(item => item.receipt_id !== receiptId || typeof item.posted !== "boolean") ||
      receipt.quality_inspections.some(item => item.purchase_receipt_id !== receiptId)) return invalid;
  const summary = {
    receipt: pick(receipt, "id status posted_lines pending_inbound_lines can_post"),
    lines: receipt.items.map(item => pick(item, "id posted rejection_disposed quantity declared_quantity unit_id lot_id")),
    inspections: receipt.quality_inspections.map(item => pick(item, "id purchase_receipt_item_id status result superseded_at")),
  };
  const source = { source_type: "PURCHASE_RECEIPT", source_id: receiptId };
  const inventory = await rpc(RpcDomain.INVENTORY, RpcMethod.inventory.LIST_INVENTORY_TXNS, { ...source, limit: 50, offset });
  if (inventory.error) return { ...summary, inventory: { status: "unverified", ...inventory } };
  const { inventory_txns: rows, total } = inventory.data ?? {};
  if (!Array.isArray(rows) || !Number.isSafeInteger(total) || total < offset + rows.length ||
      (!rows.length && total > offset) || rows.some(row => row.source_type !== source.source_type || row.source_id !== receiptId)) return invalid;
  return {
    ...summary, inventory: {
      status: offset || total > rows.length ? "partial" : "visible", total, offset,
      nextOffset: offset + rows.length < total ? offset + rows.length : null,
      rows: rows.map(row => pick(row, "id source_line_id txn_type direction quantity unit_id lot_id reversal_of_txn_id")),
      scope: "仅当前岗位可见的原收货单流水。需核对冲正和后续变动，不能据此推算当前余额。",
    },
  };
}
