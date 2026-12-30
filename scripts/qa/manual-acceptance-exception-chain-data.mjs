import assert from "node:assert/strict";
import {
  numeric20Scale6AggregateUnits,
  numeric20Scale6TextFromUnits,
  numeric20Scale6Units,
} from "../../web/src/erp/utils/numeric20Scale6.mjs";

import { manualAcceptanceBusinessNo } from "./manual-acceptance-source-driven-facts.mjs";

const NOTE = "按订单要求核对并处理。";

function businessNo(plan, code, sequence) {
  return manualAcceptanceBusinessNo({
    dataVersion: plan.dataVersion,
    code,
    sequence,
  });
}

function identity(plan, name) {
  return `manual-acceptance:${plan.dataVersion}:exception-chain:${name}`;
}

function requireRecord(record, label) {
  assert.ok(
    Number.isSafeInteger(record?.id) && record.id > 0,
    `${label} is missing`,
  );
  return record;
}

function match(record, expected, label) {
  requireRecord(record, label);
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(record[key], value, `${label}.${key} source or state drifted`);
  }
  return record;
}

async function call(rpc, actor, domain, method, params = {}) {
  return rpc({ actor, domain, method, params });
}

async function list(rpc, actor, domain, method, key, params = {}) {
  const rows = [];
  for (let offset = 0; ; offset += 100) {
    const data = await call(rpc, actor, domain, method, {
      ...params,
      limit: 100,
      offset,
    });
    assert.ok(Array.isArray(data[key]), `${method}.${key} is missing`);
    rows.push(...data[key]);
    if (rows.length >= Number(data.total ?? rows.length)) return rows;
    assert.ok(data[key].length > 0, `${method} returned a truncated page`);
  }
}

function exact(rows, field, value) {
  const matches = rows.filter((row) => row[field] === value);
  assert.ok(matches.length <= 1, `${field}=${value} is not unique`);
  return matches[0];
}

function processNode(data, key) {
  const node = exact(data?.process_context?.nodes || [], "node_key", key);
  requireRecord(node, `process node ${key}`);
  assert.equal(
    node.process_instance_id,
    data.process_context.process_instance.id,
  );
  return node;
}

async function readProcess(rpc, actor, kind, idKey, id) {
  const data = await call(
    rpc,
    actor,
    "customer_config",
    `get_${kind}_approval_process`,
    { [idKey]: id },
  );
  if (data.process_context) {
    assert.equal(data.process_context.process_instance.business_ref_id, id);
    assert.equal(data.source_readback.id, id);
  }
  return data;
}

async function ensureProcess(rpc, plan, actor, kind, idKey, id, apply) {
  let data = await readProcess(rpc, actor, kind, idKey, id);
  if (!data.process_context && apply) {
    await call(
      rpc,
      actor,
      "customer_config",
      `start_${kind}_approval_process`,
      {
        [idKey]: id,
        idempotency_key: identity(plan, `${kind}:${id}:process`),
      },
    );
    data = await readProcess(rpc, actor, kind, idKey, id);
  }
  requireRecord(data?.process_context?.process_instance, `${kind} process`);
  return data;
}

async function completeHuman(
  rpc,
  plan,
  data,
  {
    actor,
    sourceType,
    sourceID,
    nodeKey,
    decision,
    apply,
    action = "complete",
  },
) {
  const node = processNode(data, nodeKey);
  const tasks = await list(rpc, actor, "workflow", "list_tasks", "tasks", {
    source_type: sourceType,
    source_id: sourceID,
  });
  const matches = tasks.filter(
    (task) =>
      task.process_instance_id === node.process_instance_id &&
      task.process_node_instance_id === node.id,
  );
  assert.equal(
    matches.length,
    1,
    `${nodeKey} must have exactly one bound task`,
  );
  let task = matches[0];
  match(
    task,
    { source_type: sourceType, source_id: sourceID, owner_role_key: actor },
    nodeKey,
  );
  if (node.status === "active" && task.task_status_key === "ready" && apply) {
    task = (
      await call(
        rpc,
        actor,
        "workflow",
        action === "reject" ? "reject_task_action" : "complete_task_action",
        {
          task_id: task.id,
          expected_version: task.version,
          idempotency_key: identity(plan, `${nodeKey}:${task.id}:${action}`),
          action_key: action,
          reason: NOTE,
          payload: {
            surface_key: "workflow_business_module",
            ...(action === "complete"
              ? {
                  feedback: NOTE,
                  ...(decision
                    ? { process_decision: { reason: NOTE, ...decision } }
                    : {}),
                }
              : {}),
          },
        },
      )
    ).task;
  }
  assert.equal(
    task.task_status_key,
    action === "reject" ? "rejected" : "done",
    `${nodeKey} task outcome drifted`,
  );
  return task;
}

async function executeNode(rpc, plan, data, actor, method, nodeKey, idKey, id) {
  const node = processNode(data, nodeKey);
  assert.equal(node.status, "active", `${nodeKey} is not active`);
  return call(rpc, actor, "customer_config", method, {
    [idKey]: id,
    process_instance_id: node.process_instance_id,
    process_node_instance_id: node.id,
    expected_version: node.version,
    idempotency_key: identity(plan, `${nodeKey}:${id}:${node.id}`),
    ...(method === "execute_production_exception_process"
      ? { reason: NOTE }
      : {}),
  });
}

async function inventoryTransactions(rpc, lotID) {
  return list(
    rpc,
    "warehouse",
    "inventory",
    "list_inventory_txns",
    "inventory_txns",
    { lot_id: lotID },
  );
}

async function approveInventoryOperation(rpc, plan, operation, tasks, apply) {
  let data = await ensureProcess(
    rpc,
    plan,
    "warehouse",
    "inventory_adjustment",
    "inventory_operation_id",
    operation.id,
    apply,
  );
  if (operation.status === "DRAFT" && apply) {
    data = await executeNode(
      rpc,
      plan,
      data,
      "warehouse",
      "execute_inventory_adjustment_submit",
      "submit_inventory_adjustment",
      "inventory_operation_id",
      operation.id,
    );
    operation = data.source_readback;
  }
  tasks.push(
    await completeHuman(rpc, plan, data, {
      actor: "boss",
      sourceType: "inventory_operation",
      sourceID: operation.id,
      nodeKey: "inventory_adjustment_approval",
      decision: {},
      apply,
    }),
  );
  data = await readProcess(
    rpc,
    "warehouse",
    "inventory_adjustment",
    "inventory_operation_id",
    operation.id,
  );
  tasks.push(
    await completeHuman(rpc, plan, data, {
      actor: "warehouse",
      sourceType: "inventory_operation",
      sourceID: operation.id,
      nodeKey: "inventory_adjustment_execution",
      apply,
    }),
  );
  data = await readProcess(
    rpc,
    "warehouse",
    "inventory_adjustment",
    "inventory_operation_id",
    operation.id,
  );
  operation = data.source_readback;
  if (operation.status === "APPROVED" && apply) {
    data = await executeNode(
      rpc,
      plan,
      data,
      "warehouse",
      "execute_inventory_adjustment_post",
      "post_inventory_adjustment",
      "inventory_operation_id",
      operation.id,
    );
    operation = data.source_readback;
  }
  return { data, operation };
}

export async function ensureStockOperations({ rpc, plan, purchase, apply, warehouseID }) {
  const source = purchase.purchaseReceipts.filter((row) => row.status === "POSTED").at(-1).items[0];
  const grain = { line_no: "1", subject_type: "MATERIAL", subject_id: source.material_id,
    unit_id: source.unit_id, from_warehouse_id: source.warehouse_id, from_lot_id: source.lot_id };
  assert.ok(warehouseID && warehouseID !== grain.from_warehouse_id && grain.from_lot_id);
  const records = [];
  const stock = (method, params) => call(rpc, "warehouse", "inventory", method, params);
  for (const [index, operation_type] of ["TRANSFER", "CYCLE_COUNT"].entries()) {
    const operation_no = businessNo(plan, "KCTZ", 851 + index);
    const transfer = operation_type === "TRANSFER";
    const existing = await list(rpc, "warehouse", "inventory", "list_inventory_operations", "inventory_operations", { operation_type });
    let row = exact(existing, "operation_no", operation_no);
    if (!row && apply) {
      const item = { ...grain };
      if (transfer) {
        Object.assign(item, { to_warehouse_id: warehouseID, adjustment_quantity: "1" });
      } else {
        const balances = await stock("list_inventory_balances", { lot_id: source.lot_id, warehouse_id: source.warehouse_id, limit: 20 });
        const current = balances.inventory_balances.find((b) => b.subject_id === source.material_id && b.unit_id === source.unit_id &&
          b.warehouse_id === source.warehouse_id && b.lot_id === source.lot_id);
        const units = numeric20Scale6Units(current?.quantity);
        assert.ok(units !== null && BigInt(units) > 0n, "盘点来源缺少可核对的账面数");
        item.expected_quantity = current.quantity;
        item.counted_quantity = numeric20Scale6TextFromUnits(String(BigInt(units) + 1000000n));
      }
      row = (await stock("create_inventory_operation", { operation_no, operation_type, items: [item],
        reason: transfer ? "备料调入在制仓" : "盘点复核发现余料一单位", idempotency_key: identity(plan, operation_no) })).inventory_operation;
    }
    requireRecord(row, operation_no);
    const read = async () => (await stock("get_inventory_operation", { id: row.id })).inventory_operation;
    row = await read();
    match(row, { operation_no, operation_type }, operation_no);
    assert.equal(row.items.length, 1);
    match(row.items[0], { ...grain, adjustment_quantity: "1", ...(transfer ? { to_warehouse_id: warehouseID } : {}) }, operation_no);
    if (transfer && apply && row.status === "DRAFT") {
      await stock("post_inventory_operation", { id: row.id, expected_version: row.version });
    }
    if (!transfer) await approveInventoryOperation(rpc, plan, row, [], apply);
    row = await read();
    assert.equal(row.status, "POSTED");
    if (!transfer) assert.ok(row.approved_by && row.approved_by !== row.created_by);
    records.push({ id: row.id, operation_type, status: row.status });
  }
  return records;
}

export async function ensureInventoryAdjustmentChain({
  rpc,
  plan,
  purchase,
  apply,
}) {
  const receipt = purchase.purchaseReceipts.find(
    (row) => row.status === "POSTED" && row.items?.some((item) => item.lot_id),
  );
  requireRecord(receipt, "inventory adjustment source receipt");
  const source = receipt.items.find((item) => item.lot_id);
  const grain = {
    subject_type: "MATERIAL",
    subject_id: source.material_id,
    unit_id: source.unit_id,
    from_warehouse_id: source.warehouse_id,
    from_lot_id: source.lot_id,
  };
  const records = [];
  const processes = [];
  const tasks = [];
  for (const [index, finalStatus] of ["POSTED", "CANCELLED"].entries()) {
    const operationNo = businessNo(plan, "KCTZ", index + 1);
    let operation = exact(
      await list(
        rpc,
        "warehouse",
        "inventory",
        "list_inventory_operations",
        "inventory_operations",
        { operation_type: "MANUAL_ADJUSTMENT" },
      ),
      "operation_no",
      operationNo,
    );
    if (!operation && apply) {
      operation = (
        await call(
          rpc,
          "warehouse",
          "inventory",
          "create_inventory_operation",
          {
            operation_no: operationNo,
            operation_type: "MANUAL_ADJUSTMENT",
            reason: NOTE,
            idempotency_key: identity(plan, operationNo),
            items: [
              { line_no: "1", ...grain, adjustment_quantity: "1", note: NOTE },
            ],
          },
        )
      ).inventory_operation;
    }
    requireRecord(operation, operationNo);
    operation = (
      await call(rpc, "warehouse", "inventory", "get_inventory_operation", {
        id: operation.id,
      })
    ).inventory_operation;
    match(
      operation,
      { operation_no: operationNo, operation_type: "MANUAL_ADJUSTMENT" },
      operationNo,
    );
    assert.equal(operation.items.length, 1);
    match(
      operation.items[0],
      { ...grain, adjustment_quantity: "1" },
      operationNo,
    );
    let { data, operation: posted } = await approveInventoryOperation(rpc, plan, operation, tasks, apply);
    operation = posted;
    if (finalStatus === "CANCELLED" && operation.status === "POSTED" && apply) {
      operation = (
        await call(
          rpc,
          "warehouse",
          "inventory",
          "cancel_inventory_operation",
          {
            id: operation.id,
            expected_version: operation.version,
            reason: NOTE,
          },
        )
      ).inventory_operation;
    }
    assert.equal(operation.status, finalStatus, operationNo);
    data = await readProcess(
      rpc,
      "warehouse",
      "inventory_adjustment",
      "inventory_operation_id",
      operation.id,
    );
    assert.equal(
      processNode(data, "post_inventory_adjustment").status,
      "completed",
    );
    records.push(operation);
    processes.push(data.process_context);
  }
  const txns = (await inventoryTransactions(rpc, source.lot_id)).filter(
    (txn) =>
      txn.source_type === "INVENTORY_OPERATION" &&
      records.some((row) => row.id === txn.source_id),
  );
  const result = {
    records,
    processes,
    tasks,
    txns,
    sourceReceiptID: receipt.id,
  };
  assertInventoryAdjustmentCoverage(result);
  return result;
}

function assertInventoryAdjustmentCoverage(data) {
  assert.equal(
    data?.records?.length,
    2,
    "inventory adjustment specimens are missing",
  );
  for (const [index, status] of ["POSTED", "CANCELLED"].entries()) {
    const operation = match(
      data.records[index],
      { status, operation_type: "MANUAL_ADJUSTMENT" },
      "inventory adjustment",
    );
    assert.equal(operation.items?.length, 1);
    const grain = operation.items[0];
    const txns = data.txns.filter(
      (txn) =>
        txn.source_type === "INVENTORY_OPERATION" &&
        txn.source_id === operation.id,
    );
    assert.equal(
      txns.length,
      index === 0 ? 1 : 2,
      "inventory adjustment postings are incomplete",
    );
    for (const txn of txns)
      match(
        txn,
        {
          subject_type: grain.subject_type,
          subject_id: grain.subject_id,
          warehouse_id: grain.from_warehouse_id,
          lot_id: grain.from_lot_id,
          unit_id: grain.unit_id,
          quantity: "1",
        },
        "inventory adjustment grain",
      );
    assert.equal(
      txns.reduce((sum, txn) => sum + Number(txn.quantity) * txn.direction, 0),
      index === 0 ? 1 : 0,
    );
    if (index === 1) {
      const reversal = txns.find((txn) => txn.reversal_of_txn_id);
      assert.ok(
        reversal && txns.some((txn) => txn.id === reversal.reversal_of_txn_id),
        "inventory reversal source is missing",
      );
    }
    assertProcessCoverage(
      data,
      operation.id,
      "inventory_operation",
      "post_inventory_adjustment",
      ["boss", "warehouse"],
    );
  }
}

function assertProcessCoverage(data, sourceID, sourceType, commandKey, roles) {
  const processes = (data.processes || []).filter(
    (context) =>
      context.process_instance?.business_ref_id === sourceID &&
      context.process_instance?.business_ref_type === sourceType,
  );
  assert.equal(processes.length, 1, `${sourceType} process source is missing`);
  const context = processes[0];
  const command = processNode({ process_context: context }, commandKey);
  assert.equal(command.status, "completed", `${commandKey} did not complete`);
  for (const role of roles) {
    const tasks = (data.tasks || []).filter(
      (task) =>
        task.source_type === sourceType &&
        task.source_id === sourceID &&
        task.process_instance_id === context.process_instance.id &&
        task.owner_role_key === role,
    );
    assert.equal(tasks.length, 1, `${sourceType} ${role} task is missing`);
    assert.equal(tasks[0].task_status_key, "done");
    assert.ok(
      context.nodes.some(
        (node) =>
          node.id === tasks[0].process_node_instance_id &&
          node.status === "completed",
      ),
      "task and process node do not agree",
    );
  }
}

async function decideQuality(rpc, inspection, result, apply) {
  requireRecord(inspection, "quality inspection");
  if (inspection.status === "DRAFT" && apply) {
    inspection = (
      await call(rpc, "quality", "quality", "submit_quality_inspection", {
        id: inspection.id,
      })
    ).quality_inspection;
  }
  if (inspection.status === "SUBMITTED" && apply) {
    inspection = (
      await call(
        rpc,
        "quality",
        "quality",
        result === "PASS"
          ? "pass_quality_inspection"
          : "reject_quality_inspection",
        {
          id: inspection.id,
          result,
          defect_rate_operator: "APPROX",
          defect_rate_percent: result === "PASS" ? "0" : "100",
          decision_note: NOTE,
          check_items: [
            {
              name: "外观",
              requirement: "确认样",
              observation: result === "PASS" ? "符合" : "不符合",
              result: result === "PASS" ? "PASS" : "FAIL",
              scope: "FULL",
            },
          ],
        },
      )
    ).quality_inspection;
  }
  assert.equal(inspection.status, result === "PASS" ? "PASSED" : "REJECTED");
  return inspection;
}

export async function ensurePurchaseDispositionChain({
  rpc,
  plan,
  purchase,
  apply,
}) {
  const rejected = purchase.qualityInspections
    .filter(
      (row) =>
        row.source_type === "PURCHASE_RECEIPT" && row.status === "REJECTED",
    )
    .sort((a, b) => a.id - b.id);
  assert.ok(
    rejected.length >= 3,
    "three rejected purchase inspections are required",
  );
  const records = [],
    sourceReceipts = [],
    replacementReceipts = [],
    replacementInspections = [];
  for (const [index, status] of ["POSTED", "CANCELLED", "POSTED"].entries()) {
    const inspection = rejected[index];
    const source = purchase.purchaseReceipts.find(
      (row) => row.id === inspection.purchase_receipt_id,
    );
    requireRecord(source, "rejected purchase source");
    const line = source.items.find(
      (row) => row.id === inspection.purchase_receipt_item_id,
    );
    requireRecord(line, "rejected purchase source line");
    const quantityUnits = numeric20Scale6Units(line.quantity);
    assert.ok(
      typeof line.quantity === "string" &&
        quantityUnits !== null &&
        numeric20Scale6AggregateUnits(line.quantity) === quantityUnits &&
        BigInt(quantityUnits) > 0n,
      "rejected purchase source quantity must be a positive exact decimal",
    );
    const dispositionNo = businessNo(plan, "CGCZ", index + 1);
    const type = index === 2 ? "REPLACE" : "RETURN_TO_VENDOR";
    let record = exact(
      await list(
        rpc,
        "purchase",
        "purchase",
        "list_purchase_rejection_dispositions",
        "purchase_rejection_dispositions",
        { quality_inspection_id: inspection.id },
      ),
      "disposition_no",
      dispositionNo,
    );
    if (!record && apply) {
      record = (
        await call(
          rpc,
          "purchase",
          "purchase",
          "create_purchase_rejection_disposition",
          {
            disposition_no: dispositionNo,
            quality_inspection_id: inspection.id,
            disposition_type: type,
            quantity: line.quantity,
            reason: NOTE,
            idempotency_key: identity(plan, dispositionNo),
          },
        )
      ).purchase_rejection_disposition;
    }
    match(
      record,
      {
        disposition_no: dispositionNo,
        quality_inspection_id: inspection.id,
        purchase_receipt_id: source.id,
        purchase_receipt_item_id: line.id,
        disposition_type: type,
        quantity: line.quantity,
      },
      dispositionNo,
    );
    if (record.status === "DRAFT" && apply) {
      record = (
        await call(
          rpc,
          type === "REPLACE" ? "warehouse" : "purchase",
          "purchase",
          "post_purchase_rejection_disposition",
          {
            id: record.id,
            expected_version: record.version,
            ...(type === "REPLACE" ? { counted_quantity: line.quantity } : {}),
          },
        )
      ).purchase_rejection_disposition;
    }
    if (status === "CANCELLED" && record.status === "POSTED" && apply) {
      record = (
        await call(
          rpc,
          "purchase",
          "purchase",
          "cancel_purchase_rejection_disposition",
          { id: record.id, expected_version: record.version, reason: NOTE },
        )
      ).purchase_rejection_disposition;
    }
    assert.equal(record.status, status);
    const current = (
      await call(rpc, "warehouse", "purchase", "get_purchase_receipt", {
        id: source.id,
      })
    ).purchase_receipt;
    assert.equal(current.status, "DRAFT", "rejected source must not be posted");
    sourceReceipts.push(current);
    records.push(record);
    if (type === "REPLACE") {
      assert.ok(record.replacement_receipt_id > 0);
      const readReplacement = async () => {
        const receipt = (
          await call(rpc, "warehouse", "purchase", "get_purchase_receipt", {
            id: record.replacement_receipt_id,
          })
        ).purchase_receipt;
        match(
          receipt,
          {
            id: record.replacement_receipt_id,
            supplier_id: source.supplier_id,
          },
          "replacement receipt",
        );
        assert.equal(
          receipt.items?.length,
          1,
          "replacement must retain one exact source line",
        );
        match(
          receipt.items[0],
          {
            purchase_order_item_id: line.purchase_order_item_id,
            material_id: line.material_id,
            unit_id: line.unit_id,
            warehouse_id: line.warehouse_id,
            quantity: record.quantity,
          },
          "replacement receipt line",
        );
        return receipt;
      };
      let replacement = await readReplacement();
      const qualities = await list(
        rpc,
        "quality",
        "quality",
        "list_quality_inspections",
        "quality_inspections",
        { purchase_receipt_id: record.replacement_receipt_id },
      );
      assert.ok(qualities.length > 0, "replacement IQC is missing");
      for (const quality of qualities) {
        match(
          quality,
          {
            source_type: "PURCHASE_RECEIPT",
            inspection_type: "INCOMING",
            purchase_receipt_id: replacement.id,
            purchase_receipt_item_id: replacement.items[0].id,
          },
          "replacement incoming inspection",
        );
        replacementInspections.push(
          await decideQuality(rpc, quality, "PASS", apply),
        );
      }
      if (replacement.status === "DRAFT" && apply) {
        replacement = (
          await call(rpc, "warehouse", "purchase", "post_purchase_receipt", {
            id: replacement.id,
          })
        ).purchase_receipt;
      }
      replacement = await readReplacement();
      assert.equal(replacement.status, "POSTED");
      replacementReceipts.push(replacement);
    }
  }
  return {
    records,
    sourceReceipts,
    replacementReceipts,
    replacementInspections,
  };
}

async function wipState(rpc, orderID) {
  return call(rpc, "production", "production_wip", "get_production_wip", {
    production_order_id: orderID,
  });
}

export function selectManualAcceptanceWIPExceptionInspection(state, batchID) {
  const active = state.quality_inspections.filter(
    (item) =>
      item.production_wip_batch_id === batchID && item.status !== "CANCELLED",
  );
  const rejected = active.filter((item) => item.status === "REJECTED");
  return requireRecord(
    exact(
      rejected.length ? rejected : active,
      "production_wip_batch_id",
      batchID,
    ),
    "WIP disposition inspection",
  );
}

export function assertManualAcceptanceConcessionResult(
  state,
  batch,
  inspection,
) {
  const operation = requireRecord(
    state.production_order_operations.find(
      (item) => item.id === batch.production_order_operation_id,
    ),
    "concession operation",
  );
  const gates = operation.required_quality_gates;
  assert.ok(
    Array.isArray(gates) && gates.length > 0,
    "concession route gates are missing",
  );
  const index = gates.indexOf(inspection.gate_code);
  assert.ok(
    index >= 0,
    "concession inspection gate is not in its frozen route",
  );
  const nextGate = gates[index + 1];
  assert.equal(
    state.production_wip_batches.find((item) => item.id === batch.id)?.status,
    nextGate ? "WAITING_QUALITY" : "ACCEPTED",
  );
  if (nextGate) {
    const next = requireRecord(
      exact(
        state.quality_inspections.filter(
          (item) =>
            item.production_wip_batch_id === batch.id &&
            item.status !== "CANCELLED",
        ),
        "gate_code",
        nextGate,
      ),
      "concession next inspection",
    );
    assert.equal(
      next.status,
      "DRAFT",
      "reversal specimen must preserve an untouched next quality gate",
    );
  }
}

async function wipAction(rpc, plan, batch, action, extra = {}) {
  await call(
    rpc,
    action === "RECEIVE_OUTSOURCING_RETURN" ? "warehouse" : "production",
    "production_wip",
    "execute_production_wip_action",
    {
      action,
      production_order_id: batch.production_order_id,
      production_wip_batch_id: batch.id,
      expected_version: batch.version,
      ...(action === "RECEIVE_OUTSOURCING_RETURN"
        ? { quantity: batch.quantity }
        : {}),
      idempotency_key: identity(plan, `wip:${batch.id}:${action}`),
      ...extra,
    },
  );
  const state = await wipState(rpc, batch.production_order_id);
  return requireRecord(
    state.production_wip_batches.find((row) => row.id === batch.id),
    "WIP action readback",
  );
}

async function ensureReworkFact({ rpc, plan, completion, sequence, apply }) {
  const factNo = businessNo(plan, "FG", sequence);
  let rework = exact(
    await list(
      rpc,
      "production",
      "operational_fact",
      "list_production_facts",
      "production_facts",
      { keyword: factNo },
    ),
    "fact_no",
    factNo,
  );
  if (!rework && apply) {
    rework = (
      await call(
        rpc,
        "production",
        "operational_fact",
        "create_production_rework_from_completion",
        {
          fact_no: factNo,
          source_completion_fact_id: completion.id,
          quantity: "1",
          idempotency_key: identity(plan, factNo),
          reason: NOTE,
        },
      )
    ).production_fact;
  }
  match(
    rework,
    {
      fact_no: factNo,
      fact_type: "REWORK",
      source_type: "PRODUCTION_FACT",
      source_id: completion.id,
      quantity: "1",
    },
    factNo,
  );
  if (rework.status === "DRAFT" && apply) {
    if (!rework.handover_at) {
      rework = (await call(rpc, "warehouse", "operational_fact", "confirm_production_rework_handover", {
        id: rework.id, expected_version: rework.version, warehouse_id: rework.warehouse_id, lot_id: rework.lot_id, counted_quantity: rework.quantity,
      })).production_fact;
    }
    rework = (
      await call(
        rpc,
        "production",
        "operational_fact",
        "post_production_fact",
        { id: rework.id, expected_version: rework.version },
      )
    ).production_fact;
  }
  assert.equal(rework.status, "POSTED");
  return rework;
}

async function ensureProductionExceptionExecution({
  rpc,
  plan,
  decision,
  batch,
  apply,
}) {
  let data = await ensureProcess(
    rpc,
    plan,
    "sales",
    "production_exception",
    "production_exception_id",
    decision.id,
    apply,
  );
  const tasks = [];
  for (const [actor, nodeKey] of [
    ["boss", "production_exception_decision_approval"],
    ["production", "production_exception_execution"],
  ]) {
    tasks.push(
      await completeHuman(rpc, plan, data, {
        actor,
        sourceType: "production_exception_decision",
        sourceID: decision.id,
        nodeKey,
        ...(actor === "boss"
          ? { decision: { approved_quantity: batch.quantity } }
          : {}),
        apply,
      }),
    );
    data = await readProcess(
      rpc,
      "production",
      "production_exception",
      "production_exception_id",
      decision.id,
    );
  }
  decision = data.source_readback;
  if (decision.execution_status === "PENDING" && apply) {
    assert.equal(decision.status, "APPROVED");
    assert.equal(decision.approved_quantity, batch.quantity);
    const state = await wipState(rpc, batch.production_order_id);
    assert.equal(
      state.production_wip_batches.find((row) => row.id === batch.id)?.status,
      "REJECTED",
      "approval/task completion must not execute the disposition",
    );
    assert.equal(
      state.production_wip_batches.filter(
        (row) => row.origin_exception_decision_id === decision.id,
      ).length,
      0,
      "approval/task completion must not create a rework child",
    );
    data = await executeNode(
      rpc,
      plan,
      data,
      "production",
      "execute_production_exception_process",
      "execute_production_exception",
      "production_exception_id",
      decision.id,
    );
    decision = data.source_readback;
  }
  return { decision, data, tasks };
}

export async function ensureProductionExceptionChain({
  rpc,
  plan,
  production,
  apply,
}) {
  const completion = requireRecord(
    production[4]?.completion,
    "routed completion for WIP exceptions",
  );
  const rework = await ensureReworkFact({
    rpc,
    plan,
    completion,
    sequence: 981,
    apply,
  });
  const orderID = production[4].order.id;
  let state = await wipState(rpc, orderID);
  let batch = exact(
    state.production_wip_batches,
    "origin_rework_fact_id",
    rework.id,
  );
  requireRecord(batch, "rework WIP source");
  if (batch.status === "PLANNED" && !batch.execution_mode && apply)
    batch = await wipAction(rpc, plan, batch, "ASSIGN_EXECUTION", {
      execution_mode: "IN_HOUSE",
    });
  if (batch.status === "PLANNED" && apply)
    batch = await wipAction(rpc, plan, batch, "START_OPERATION");
  if (batch.status === "IN_PROGRESS" && apply)
    batch = await wipAction(rpc, plan, batch, "COMPLETE_OPERATION");
  state = await wipState(rpc, orderID);
  let inspection = selectManualAcceptanceWIPExceptionInspection(
    state,
    batch.id,
  );
  inspection = await decideQuality(rpc, inspection, "REJECT", apply);
  const records = [],
    processes = [],
    tasks = [];
  for (const [index, type] of ["WIP_CONCESSION", "SCRAP"].entries()) {
    const decisionNo = businessNo(plan, "SCYC", 981 + index);
    state = await wipState(rpc, orderID);
    batch = state.production_wip_batches.find((row) => row.id === batch.id);
    let decision = exact(
      await list(
        rpc,
        "production",
        "operational_fact",
        "list_production_exceptions",
        "production_exceptions",
        { production_order_id: orderID },
      ),
      "decision_no",
      decisionNo,
    );
    if (!decision && apply) {
      assert.equal(batch.status, "REJECTED");
      decision = (
        await call(
          rpc,
          "sales",
          "operational_fact",
          "submit_production_exception",
          {
            decision_no: decisionNo,
            decision_type: type,
            production_order_id: orderID,
            production_order_item_id: batch.production_order_item_id,
            production_wip_batch_id: batch.id,
            quality_inspection_id: inspection.id,
            requested_quantity: batch.quantity,
            reason: NOTE,
            idempotency_key: identity(plan, decisionNo),
          },
        )
      ).production_exception;
    }
    match(
      decision,
      {
        decision_no: decisionNo,
        decision_type: type,
        production_order_id: orderID,
        production_order_item_id: batch.production_order_item_id,
        production_wip_batch_id: batch.id,
        quality_inspection_id: inspection.id,
        requested_quantity: batch.quantity,
      },
      decisionNo,
    );
    const execution = await ensureProductionExceptionExecution({
      rpc,
      plan,
      decision,
      batch,
      apply,
    });
    let data = execution.data;
    decision = execution.decision;
    tasks.push(...execution.tasks);
    if (decision.execution_status === "APPLIED" && apply) {
      state = await wipState(rpc, orderID);
      if (type === "SCRAP")
        assert.equal(
          state.production_wip_batches.find((row) => row.id === batch.id)
            .status,
          "CANCELLED",
        );
      else assertManualAcceptanceConcessionResult(state, batch, inspection);
      decision = (
        await call(
          rpc,
          "production",
          "operational_fact",
          "reverse_production_exception",
          { id: decision.id, expected_version: decision.version, reason: NOTE },
        )
      ).production_exception;
    }
    assert.equal(decision.execution_status, "REVERSED");
    assert.ok(
      decision.executed_at > 0 && decision.reversed_at > 0,
      "exception execution/reversal audit is missing",
    );
    data = await readProcess(
      rpc,
      "production",
      "production_exception",
      "production_exception_id",
      decision.id,
    );
    assert.equal(
      processNode(data, "execute_production_exception").status,
      "completed",
    );
    records.push(decision);
    processes.push(data.process_context);
  }
  state = await wipState(rpc, orderID);
  batch = state.production_wip_batches.find((row) => row.id === batch.id);
  assert.equal(batch.status, "REJECTED", "reversal must restore rejected WIP");
  return { records, processes, tasks, rework, completion, batch, inspection };
}

function pick(record, keys) {
  return Object.fromEntries(
    keys.filter((key) => record[key] != null).map((key) => [key, record[key]]),
  );
}

export const MANUAL_ACCEPTANCE_WIP_EXCEPTION_TYPES = Object.freeze([
  "WIP_CONCESSION",
  "SCRAP",
  "REWORK_ORIGINAL",
  "REWORK_SWITCH",
  "REMAKE",
]);

export function buildManualAcceptanceWIPExceptionScenarios() {
  // 每个已完工批次留两件独立返工；避开关单、已有返工、预留和草稿返工来源。
  const occupied = new Set([0, 3, 4, 5, 10, 11, 16, 17, 20, 21]);
  const sources = Array.from({ length: 45 }, (_, i) => i)
    .filter((i) => !occupied.has(i))
    .slice(0, 30);
  return MANUAL_ACCEPTANCE_WIP_EXCEPTION_TYPES.flatMap((type, typeIndex) =>
    ["SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"].flatMap(
      (status, stateIndex) =>
        Array.from({ length: 3 }, (_, copy) => {
          const offset = typeIndex * 12 + stateIndex * 3 + copy;
          return {
            type,
            status,
            sourceIndex: sources[Math.floor(offset / 2)],
            sequence: 1201 + offset,
          };
        }),
    ),
  );
}

export async function ensureManualAcceptanceWIPExceptionScenario({
  rpc,
  plan,
  production,
  scenario,
  apply,
}) {
  const { type, status, sourceIndex, sequence } = scenario;
  assert.ok(MANUAL_ACCEPTANCE_WIP_EXCEPTION_TYPES.includes(type));
  assert.ok(
    ["SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"].includes(status),
  );
  const source = production[sourceIndex];
  const order = requireRecord(source?.order, "WIP exception source order");
  const rework = await ensureReworkFact({
    rpc,
    plan,
    completion: requireRecord(
      source.completion,
      "WIP exception source completion",
    ),
    sequence,
    apply,
  });
  let state = await wipState(rpc, order.id);
  let batch = requireRecord(
    exact(state.production_wip_batches, "origin_rework_fact_id", rework.id),
    "independent rejected WIP",
  );
  if (batch.status === "PLANNED" && !batch.execution_mode && apply)
    batch = await wipAction(rpc, plan, batch, "ASSIGN_EXECUTION", {
      execution_mode: "IN_HOUSE",
    });
  if (batch.status === "PLANNED" && apply)
    batch = await wipAction(rpc, plan, batch, "START_OPERATION");
  if (batch.status === "IN_PROGRESS" && apply)
    batch = await wipAction(rpc, plan, batch, "COMPLETE_OPERATION");
  state = await wipState(rpc, order.id);
  const quality = selectManualAcceptanceWIPExceptionInspection(state, batch.id);
  let inspection = match(
    (
      await call(rpc, "quality", "quality", "get_quality_inspection", {
        id: quality.id,
      })
    ).quality_inspection,
    {
      production_wip_batch_id: batch.id,
      source_type: "PRODUCTION_WIP",
      source_id: batch.id,
    },
    "WIP exception inspection source",
  );
  inspection = await decideQuality(rpc, inspection, "REJECT", apply);
  state = await wipState(rpc, order.id);
  batch = match(
    state.production_wip_batches.find((item) => item.id === batch.id),
    { status: "REJECTED", quantity: "1" },
    "WIP exception batch",
  );
  const createsBatch = ["REWORK_ORIGINAL", "REWORK_SWITCH", "REMAKE"].includes(
    type,
  );
  const operation = createsBatch
    ? requireRecord(
        state.production_order_operations.find((item) =>
          type === "REMAKE"
            ? item.production_order_item_id ===
                batch.production_order_item_id &&
              item.operation_code === "FABRIC_PROCESSING"
            : item.id === batch.production_order_operation_id,
        ),
        "WIP exception target operation",
      )
    : undefined;
  let supplierID;
  if (["REWORK_SWITCH", "REMAKE"].includes(type)) {
    const contract = (
      await call(
        rpc,
        "production",
        "outsourcing_order",
        "get_outsourcing_order",
        {
          id: plan.productionCandidates[sourceIndex].fabricOutsourcing.order.id,
        },
      )
    ).outsourcing_order;
    supplierID = requireRecord(
      contract,
      "WIP exception target contract",
    ).supplier_id;
    assert.ok(Number.isSafeInteger(supplierID) && supplierID > 0);
  }
  const decisionNo = businessNo(plan, "SCYC", sequence);
  const expected = {
    decision_no: decisionNo,
    decision_type: type,
    production_order_id: order.id,
    production_order_item_id: batch.production_order_item_id,
    production_wip_batch_id: batch.id,
    quality_inspection_id: inspection.id,
    requested_quantity: batch.quantity,
    ...(operation ? { target_operation_id: operation.id } : {}),
    ...(supplierID ? { target_supplier_id: supplierID } : {}),
  };
  let decision = exact(
    await list(
      rpc,
      "sales",
      "operational_fact",
      "list_production_exceptions",
      "production_exceptions",
      { production_order_id: order.id },
    ),
    "decision_no",
    decisionNo,
  );
  if (!decision && apply)
    decision = (
      await call(
        rpc,
        "sales",
        "operational_fact",
        "submit_production_exception",
        {
          ...expected,
          reason: NOTE,
          idempotency_key: identity(plan, decisionNo),
        },
      )
    ).production_exception;
  match(decision, expected, decisionNo);
  assert.equal(
    decision.production_material_requirement_id ?? null,
    null,
    "WIP request must not retain a material requirement",
  );
  assert.equal(
    decision.target_operation_id ?? null,
    operation?.id ?? null,
    "WIP target operation drifted",
  );
  assert.equal(
    decision.target_supplier_id ?? null,
    supplierID ?? null,
    "WIP target supplier drifted",
  );
  if (status === "CANCELLED") {
    if (decision.status === "SUBMITTED" && apply)
      decision = (
        await call(
          rpc,
          "sales",
          "operational_fact",
          "cancel_production_exception",
          { id: decision.id, expected_version: decision.version, reason: NOTE },
        )
      ).production_exception;
    assert.equal(decision.status, status);
    const process = await readProcess(
      rpc,
      "sales",
      "production_exception",
      "production_exception_id",
      decision.id,
    );
    assert.ok(
      !process.process_context,
      "withdrawn request must not have a fabricated process",
    );
    return {
      rework,
      inspection,
      decision: {
        ...decision,
        production_order_no: order.order_no,
        process_instance_id: null,
        approval_task_id: null,
        approval_task_code: null,
        approval_process_node_id: null,
      },
    };
  }
  let data = await ensureProcess(
    rpc,
    plan,
    "sales",
    "production_exception",
    "production_exception_id",
    decision.id,
    apply,
  );
  if (["APPROVED", "REJECTED"].includes(status)) {
    await completeHuman(rpc, plan, data, {
      actor: "boss",
      sourceType: "production_exception_decision",
      sourceID: decision.id,
      nodeKey: "production_exception_decision_approval",
      decision:
        status === "APPROVED" ? { approved_quantity: batch.quantity } : {},
      action: status === "REJECTED" ? "reject" : "complete",
      apply,
    });
    data = await readProcess(
      rpc,
      "sales",
      "production_exception",
      "production_exception_id",
      decision.id,
    );
  }
  decision = match(
    data.source_readback,
    { ...expected, status, execution_status: "PENDING" },
    decisionNo,
  );
  const node = processNode(data, "production_exception_decision_approval");
  const tasks = await list(rpc, "boss", "workflow", "list_tasks", "tasks", {
    source_type: "production_exception_decision",
    source_id: decision.id,
  });
  const task = requireRecord(
    exact(
      tasks.filter(
        (item) => item.process_instance_id === node.process_instance_id,
      ),
      "process_node_instance_id",
      node.id,
    ),
    "WIP exception approval task",
  );
  assert.equal(
    task.task_code,
    `PROC-${node.process_instance_id}-NODE-${node.id}-A1`,
  );
  assert.equal(
    task.task_status_key,
    { SUBMITTED: "ready", APPROVED: "done", REJECTED: "rejected" }[status],
  );
  state = await wipState(rpc, order.id);
  assert.equal(
    state.production_wip_batches.find((item) => item.id === batch.id)?.status,
    "REJECTED",
    "approval must leave disposition unapplied",
  );
  assert.equal(
    state.production_wip_batches.filter(
      (item) => item.origin_exception_decision_id === decision.id,
    ).length,
    0,
  );
  return {
    rework,
    inspection,
    decision: {
      ...decision,
      production_order_no: order.order_no,
      process_instance_id: node.process_instance_id,
      approval_task_id: task.id,
      approval_task_code: task.task_code,
      approval_process_node_id: node.id,
    },
  };
}

export async function ensureOutsourcingDispositionChain({
  rpc,
  plan,
  production,
  apply,
}) {
  const completion = requireRecord(
    production[3]?.completion,
    "outsourcing rework source completion",
  );
  const rework = await ensureReworkFact({
    rpc,
    plan,
    completion,
    sequence: 982,
    apply,
  });
  const source = await call(
    rpc,
    "admin",
    "production_order",
    "get_production_order",
    {
      production_order_id: production[3].order.id,
    },
  );
  const order = requireRecord(
    source.production_order,
    "outsourcing production order",
  );
  const orderNo = order.order_no;
  assert.equal(order.status, "RELEASED");
  let state = await wipState(rpc, order.id);
  const roots = state.production_wip_batches.filter(
    (row) => row.origin_rework_fact_id === rework.id && !row.source_batch_id,
  );
  assert.equal(
    roots.length,
    1,
    "outsourcing rework must have one exact WIP root",
  );
  let batch = requireRecord(roots[0], "outsourcing rework WIP root");
  match(
    batch,
    {
      production_order_id: order.id,
      flow_type: "REWORK",
      quantity: rework.quantity,
    },
    "outsourcing WIP root",
  );
  const operation = requireRecord(
    exact(
      state.production_order_operations,
      "id",
      batch.production_order_operation_id,
    ),
    "outsourcing HANDWORK operation",
  );
  match(
    operation,
    {
      production_order_id: order.id,
      production_order_item_id: batch.production_order_item_id,
      operation_code: "HANDWORK",
      outsourcing_allowed: true,
    },
    "outsourcing HANDWORK operation",
  );
  const sourceItem = requireRecord(
    source.production_order_items.find(
      (row) => row.id === batch.production_order_item_id,
    ),
    "outsourcing production item",
  );
  const preparedOrderNo = `OS-WIP-${batch.id}-1`;
  const contractReference = requireRecord(
    plan.productionCandidates?.[3]?.fabricOutsourcing?.order,
    "registered production outsourcing source contract",
  );
  const contractSource = match(
    (
      await call(rpc, "admin", "outsourcing_order", "get_outsourcing_order", {
        id: contractReference.id,
      })
    ).outsourcing_order,
    {
      id: contractReference.id,
      outsourcing_order_no: contractReference.orderNo,
      lifecycle_status: "confirmed",
    },
    "registered production outsourcing source contract",
  );
  const supplier = match(
    (
      await call(rpc, "admin", "masterdata", "get_supplier", {
        id: contractSource.supplier_id,
      })
    ).supplier,
    { id: contractSource.supplier_id, is_active: true },
    "outsourcing supplier",
  );
  assert.ok(
    ["outsourcing", "mixed"].includes(supplier.supplier_type),
    "registered production outsourcing supplier must be outsourcing or mixed",
  );
  assert.ok(
    contractSource.contract_party_snapshot && contractSource.supplier_snapshot,
    "registered production outsourcing contract snapshots are missing",
  );
  let outsourcingOrder = exact(
    await list(
      rpc,
      "admin",
      "outsourcing_order",
      "list_outsourcing_orders",
      "outsourcing_orders",
      { keyword: preparedOrderNo },
    ),
    "outsourcing_order_no",
    preparedOrderNo,
  );
  if (!outsourcingOrder && apply) {
    assert.equal(
      batch.status,
      "PLANNED",
      "preparing outsourcing requires the unassigned rework root",
    );
    assert.ok(
      !batch.execution_mode,
      "preparing outsourcing requires an unassigned rework root",
    );
    const prepared = await call(
      rpc,
      "production",
      "production_wip",
      "prepare_production_outsourcing_order",
      {
        production_wip_batch_id: batch.id,
        expected_version: batch.version,
        supplier_id: contractSource.supplier_id,
        requirement_ids: [],
        expected_return_date: plan.anchorDate.slice(0, 10),
      },
    );
    outsourcingOrder = (
      await call(rpc, "admin", "outsourcing_order", "get_outsourcing_order", {
        id: prepared.outsourcing_order_id,
      })
    ).outsourcing_order;
  }
  match(
    outsourcingOrder,
    {
      outsourcing_order_no: preparedOrderNo,
      source_order_no: orderNo,
      source_wip_batch_id: batch.id,
      supplier_id: contractSource.supplier_id,
    },
    "outsourcing source order",
  );
  let lines = await list(
    rpc,
    "admin",
    "outsourcing_order",
    "list_outsourcing_order_items",
    "outsourcing_order_items",
    { outsourcing_order_id: outsourcingOrder.id },
  );
  assert.equal(lines.length, 1);
  let line = lines[0];
  match(
    line,
    {
      subject_type: "PRODUCT",
      product_id: sourceItem.product_id,
      product_sku_id: sourceItem.product_sku_id,
      unit_id: sourceItem.unit_id,
      process_id: operation.process_id,
      outsourcing_quantity: batch.quantity,
    },
    "outsourcing line",
  );
  if (outsourcingOrder.lifecycle_status === "draft" && apply) {
    const saved = await call(
      rpc,
      "admin",
      "outsourcing_order",
      "save_outsourcing_order_with_items",
      {
        ...pick(outsourcingOrder, [
          "id",
          "outsourcing_order_no",
          "supplier_id",
          "currency",
          "payment_term_days",
          "order_date",
          "expected_return_date",
          "source_order_no",
          "note",
        ]),
        order_date: plan.anchorDate.slice(0, 10),
        expected_version: outsourcingOrder.version,
        contract_party_snapshot: contractSource.contract_party_snapshot,
        supplier_snapshot: contractSource.supplier_snapshot,
        items: [
          {
            ...pick(line, [
              "id",
              "line_no",
              "subject_type",
              "material_id",
              "product_id",
              "product_sku_id",
              "process_id",
              "unit_id",
              "outsourcing_quantity",
              "expected_return_date",
            ]),
            processing_item: "手工返修加工",
            unit_price: "1",
            amount: line.outsourcing_quantity,
          },
        ],
      },
    );
    outsourcingOrder = saved.outsourcing_order;
    lines = saved.items || lines;
    line = lines[0];
    outsourcingOrder = (
      await call(
        rpc,
        "admin",
        "outsourcing_order",
        "submit_outsourcing_order",
        {
          id: outsourcingOrder.id,
          expected_version: outsourcingOrder.version,
          idempotency_key: identity(plan, `${orderNo}:submit`),
        },
      )
    ).outsourcing_order;
  }
  if (outsourcingOrder.lifecycle_status === "submitted" && apply)
    outsourcingOrder = (
      await call(
        rpc,
        "admin",
        "outsourcing_order",
        "confirm_outsourcing_order",
        {
          id: outsourcingOrder.id,
          expected_version: outsourcingOrder.version,
          idempotency_key: identity(plan, `${orderNo}:confirm`),
        },
      )
    ).outsourcing_order;
  assert.equal(outsourcingOrder.lifecycle_status, "confirmed");
  assert.deepEqual(
    outsourcingOrder.contract_party_snapshot,
    contractSource.contract_party_snapshot,
    "outsourcing contract party snapshot drifted",
  );
  assert.deepEqual(
    outsourcingOrder.supplier_snapshot,
    contractSource.supplier_snapshot,
    "outsourcing supplier snapshot drifted",
  );
  if (batch.status === "PLANNED" && !batch.execution_mode && apply)
    batch = await wipAction(rpc, plan, batch, "ASSIGN_EXECUTION", {
      execution_mode: "OUTSOURCED",
      outsourcing_allocations: [{ outsourcing_order_item_id: line.id }],
    });
  if (batch.status === "PLANNED" && apply)
    batch = await wipAction(rpc, plan, batch, "START_OPERATION");
  if (batch.status === "OUTSOURCED" && apply)
    batch = await wipAction(rpc, plan, batch, "RECEIVE_OUTSOURCING_RETURN");
  // 工序回货只推进 WIP；库存退货使用独立的产品委外来源，不伪造工序库存回货。
  const stockSource = plan.outsourcingCandidates[0]?.return;
  const stockContract = requireRecord(
    (
      await call(rpc, "admin", "outsourcing_order", "get_outsourcing_order", {
        id: requireRecord(
          stockSource?.order,
          "product outsourcing return source",
        ).id,
      })
    ).outsourcing_order,
    "product outsourcing contract",
  );
  assert.ok(
    !stockContract.source_wip_batch_id,
    "stock return must not use a WIP contract",
  );
  const stockLines = await list(
    rpc,
    "admin",
    "outsourcing_order",
    "list_outsourcing_order_items",
    "outsourcing_order_items",
    { outsourcing_order_id: stockContract.id },
  );
  const stockLine = match(
    stockLines.find(
      (item) => item.id === stockSource.item.outsourcingOrderItemId,
    ),
    {
      subject_type: "PRODUCT",
      product_id: stockSource.item.subjectId,
      unit_id: stockSource.item.unitId,
    },
    "product outsourcing return line",
  );
  const factNo = businessNo(plan, "WWHG", 981);
  let returned = exact(
    await list(
      rpc,
      "admin",
      "operational_fact",
      "list_outsourcing_facts",
      "outsourcing_facts",
      { keyword: factNo },
    ),
    "fact_no",
    factNo,
  );
  if (!returned && apply) {
    returned = (
      await call(
        rpc,
        "admin",
        "operational_fact",
        "create_outsourcing_return_receipt_from_order",
        {
          fact_no: factNo,
          outsourcing_order_id: stockContract.id,
          outsourcing_order_item_id: stockLine.id,
          warehouse_id: plan.productWarehouse.id,
          quantity: batch.quantity,
          new_lot_no: businessNo(plan, "WWCP", 981),
          idempotency_key: identity(plan, factNo),
          note: NOTE,
        },
      )
    ).outsourcing_fact;
  }
  match(
    returned,
    {
      fact_no: factNo,
      fact_type: "RETURN_RECEIPT",
      subject_type: "PRODUCT",
      subject_id: stockLine.product_id,
      product_sku_id: stockLine.product_sku_id ?? null,
      unit_id: stockLine.unit_id,
      warehouse_id: plan.productWarehouse.id,
      source_type: "OUTSOURCING_ORDER",
      source_id: stockContract.id,
      source_line_id: stockLine.id,
      quantity: batch.quantity,
    },
    factNo,
  );
  if (returned.status === "DRAFT" && apply)
    returned = (
      await call(rpc, "admin", "operational_fact", "post_outsourcing_fact", {
        id: returned.id,
        expected_version: returned.version,
      })
    ).outsourcing_fact;
  assert.equal(returned.status, "POSTED");
  const inspectionNo = businessNo(plan, "WWZJ", 981);
  let inspection = exact(
    await list(
      rpc,
      "quality",
      "quality",
      "list_outsourcing_return_quality_inspections",
      "quality_inspections",
      { fact_id: returned.id },
    ),
    "inspection_no",
    inspectionNo,
  );
  if (!inspection && apply)
    inspection = (
      await call(
        rpc,
        "quality",
        "quality",
        "create_quality_inspection_from_outsourcing_return",
        { fact_id: returned.id, inspection_no: inspectionNo, note: NOTE },
      )
    ).quality_inspection;
  match(
    inspection,
    { source_type: "OUTSOURCING_FACT", source_id: returned.id },
    "outsourcing receipt inspection",
  );
  inspection = await decideQuality(rpc, inspection, "REJECT", apply);
  state = await wipState(rpc, order.id);
  const wipQuality = requireRecord(
    exact(state.quality_inspections, "production_wip_batch_id", batch.id),
    "outsourcing WIP inspection",
  );
  const wipInspection = await decideQuality(
    rpc,
    match(
      (
        await call(rpc, "quality", "quality", "get_quality_inspection", {
          id: wipQuality.id,
        })
      ).quality_inspection,
      {
        id: wipQuality.id,
        production_wip_batch_id: batch.id,
        source_type: "PRODUCTION_WIP",
        source_id: batch.id,
      },
      "outsourcing WIP inspection",
    ),
    "REJECT",
    apply,
  );
  // 冲正释放同一拒收行的可退数量，重新办理的返厂保留有效出库。
  const records = [];
  for (const [index, target] of ["CANCELLED", "POSTED"].entries()) {
    const dispositionNo = businessNo(plan, "WWCZ", index + 1);
    let disposition = exact(
      await list(
        rpc,
        "admin",
        "operational_fact",
        "list_outsourcing_return_dispositions",
        "outsourcing_return_dispositions",
        { quality_inspection_id: inspection.id },
      ),
      "disposition_no",
      dispositionNo,
    );
    if (!disposition && apply) {
      disposition = (
        await call(
          rpc,
          "admin",
          "operational_fact",
          "create_outsourcing_return_disposition",
          {
            disposition_no: dispositionNo,
            quality_inspection_id: inspection.id,
            disposition_type: "RETURN_TO_VENDOR",
            quantity: batch.quantity,
            reason: NOTE,
            idempotency_key: identity(plan, dispositionNo),
          },
        )
      ).outsourcing_return_disposition;
    }
    match(
      disposition,
      {
        disposition_no: dispositionNo,
        quality_inspection_id: inspection.id,
        outsourcing_return_fact_id: returned.id,
        disposition_type: "RETURN_TO_VENDOR",
        production_wip_batch_id: null,
        quantity: batch.quantity,
      },
      dispositionNo,
    );
    if (disposition.status === "DRAFT" && apply) {
      disposition = (
        await call(
          rpc,
          "admin",
          "operational_fact",
          "post_outsourcing_return_disposition",
          {
            id: disposition.id,
            expected_version: disposition.version,
          },
        )
      ).outsourcing_return_disposition;
    }
    if (target === "CANCELLED" && disposition.status === "POSTED" && apply) {
      disposition = (
        await call(
          rpc,
          "admin",
          "operational_fact",
          "cancel_outsourcing_return_disposition",
          {
            id: disposition.id,
            expected_version: disposition.version,
            reason: NOTE,
          },
        )
      ).outsourcing_return_disposition;
    }
    assert.equal(disposition.status, target);
    records.push(disposition);
  }
  const decisionNo = businessNo(plan, "SCYC", 983);
  const expectedDecision = {
    decision_no: decisionNo,
    decision_type: "REWORK_ORIGINAL",
    production_order_id: order.id,
    production_order_item_id: batch.production_order_item_id,
    production_wip_batch_id: batch.id,
    quality_inspection_id: wipInspection.id,
    target_operation_id: operation.id,
    target_supplier_id: outsourcingOrder.supplier_id,
    requested_quantity: batch.quantity,
  };
  let decision = exact(
    await list(
      rpc,
      "production",
      "operational_fact",
      "list_production_exceptions",
      "production_exceptions",
      { production_order_id: order.id },
    ),
    "decision_no",
    decisionNo,
  );
  if (!decision && apply) {
    state = await wipState(rpc, order.id);
    assert.equal(
      state.production_wip_batches.find((row) => row.id === batch.id)?.status,
      "REJECTED",
    );
    decision = (
      await call(
        rpc,
        "sales",
        "operational_fact",
        "submit_production_exception",
        {
          ...expectedDecision,
          reason: NOTE,
          idempotency_key: identity(plan, decisionNo),
        },
      )
    ).production_exception;
  }
  match(decision, expectedDecision, decisionNo);
  const execution = await ensureProductionExceptionExecution({
    rpc,
    plan,
    decision,
    batch,
    apply,
  });
  decision = match(
    execution.decision,
    {
      ...expectedDecision,
      status: "APPROVED",
      execution_status: "APPLIED",
      approved_quantity: batch.quantity,
    },
    decisionNo,
  );
  assert.ok(
    decision.executed_at > 0,
    "outsourcing rework execution audit is missing",
  );
  assert.equal(
    processNode(execution.data, "execute_production_exception").status,
    "completed",
  );
  state = await wipState(rpc, order.id);
  batch = match(
    state.production_wip_batches.find((row) => row.id === batch.id),
    {
      status: "CANCELLED",
    },
    "executed outsourcing WIP source",
  );
  const reworkBatch = match(
    exact(
      state.production_wip_batches,
      "origin_exception_decision_id",
      decision.id,
    ),
    {
      production_order_id: order.id,
      production_order_item_id: batch.production_order_item_id,
      production_order_operation_id: operation.id,
      origin_rework_fact_id: rework.id,
      origin_exception_decision_id: decision.id,
      flow_type: "REWORK",
      source_batch_id: batch.id,
      status: "PLANNED",
      quantity: batch.quantity,
    },
    "outsourcing rework child",
  );
  assert.ok(
    !reworkBatch.execution_mode,
    "outsourcing rework child must remain unassigned",
  );
  const txns = await inventoryTransactions(rpc, returned.lot_id);
  return {
    records,
    reworkDecision: decision,
    processes: [execution.data.process_context],
    tasks: execution.tasks,
    sourceContract: contractSource,
    supplier,
    productionOrder: order,
    outsourcingOrder,
    wipOutsourcingLine: line,
    stockSourceContract: stockContract,
    stockSourceLine: stockLine,
    rework,
    batch,
    allocation: state.outsourcing_allocations.find(
      (row) => row.outsourcing_order_item_id === line.id,
    ),
    returnFact: returned,
    inspection,
    wipInspection,
    reworkBatch,
    txns,
  };
}

export async function runManualAcceptanceExceptionChains(options) {
  const inventoryAdjustment = await ensureInventoryAdjustmentChain(options);
  const purchaseDisposition = await ensurePurchaseDispositionChain(options);
  const productionException = await ensureProductionExceptionChain(options);
  const outsourcingDisposition =
    await ensureOutsourcingDispositionChain(options);
  const result = {
    inventoryAdjustment,
    purchaseDisposition,
    productionException,
    outsourcingDisposition,
  };
  assertManualAcceptanceExceptionChainCoverage(result);
  return result;
}

export function assertManualAcceptanceExceptionChainCoverage(data) {
  assertInventoryAdjustmentCoverage(data?.inventoryAdjustment);
  const purchase = data.purchaseDisposition;
  assert.equal(
    purchase?.records?.length,
    3,
    "purchase disposition specimens are missing",
  );
  for (const [index, status] of ["POSTED", "CANCELLED", "POSTED"].entries()) {
    const record = match(
      purchase.records[index],
      {
        status,
        disposition_type: index === 2 ? "REPLACE" : "RETURN_TO_VENDOR",
      },
      "purchase disposition",
    );
    assert.ok(
      purchase.sourceReceipts.some(
        (source) =>
          source.id === record.purchase_receipt_id && source.status === "DRAFT",
      ),
      "rejected receipt source drifted",
    );
  }
  const replacementID = purchase.records[2].replacement_receipt_id;
  assert.ok(
    replacementID > 0 &&
      purchase.replacementReceipts.some(
        (receipt) =>
          receipt.id === replacementID && receipt.status === "POSTED",
      ),
  );
  assert.ok(
    purchase.replacementInspections.some(
      (inspection) =>
        inspection.purchase_receipt_id === replacementID &&
        inspection.status === "PASSED",
    ),
  );
  const production = data.productionException;
  assert.equal(
    production?.records?.length,
    2,
    "WIP exception specimens are missing",
  );
  match(
    production.batch,
    {
      status: "REJECTED",
      flow_type: "REWORK",
      origin_rework_fact_id: production.rework.id,
    },
    "exception WIP source",
  );
  for (const [index, type] of ["WIP_CONCESSION", "SCRAP"].entries()) {
    const decision = match(
      production.records[index],
      {
        decision_type: type,
        status: "APPROVED",
        execution_status: "REVERSED",
        production_wip_batch_id: production.batch.id,
        quality_inspection_id: production.inspection.id,
      },
      "WIP exception",
    );
    assert.ok(decision.executed_at > 0 && decision.reversed_at > 0);
    assertProcessCoverage(
      production,
      decision.id,
      "production_exception_decision",
      "execute_production_exception",
      ["boss", "production"],
    );
  }
  const outsourcing = data.outsourcingDisposition;
  match(
    outsourcing.rework,
    { fact_type: "REWORK", status: "POSTED" },
    "outsourcing rework source",
  );
  match(
    outsourcing.batch,
    {
      status: "CANCELLED",
      flow_type: "REWORK",
      origin_rework_fact_id: outsourcing.rework.id,
    },
    "outsourcing WIP source",
  );
  assert.equal(outsourcing.returnFact.subject_type, "PRODUCT");
  assert.equal(
    outsourcing?.records?.length,
    2,
    "outsourcing disposition specimens are missing",
  );
  match(
    outsourcing.records[0],
    {
      disposition_type: "RETURN_TO_VENDOR",
      status: "CANCELLED",
      outsourcing_return_fact_id: outsourcing.returnFact.id,
    },
    "outsourcing return",
  );
  match(
    outsourcing.reworkDecision,
    {
      decision_type: "REWORK_ORIGINAL",
      status: "APPROVED",
      execution_status: "APPLIED",
      production_order_id: outsourcing.batch.production_order_id,
      production_order_item_id: outsourcing.batch.production_order_item_id,
      production_wip_batch_id: outsourcing.batch.id,
      quality_inspection_id: outsourcing.wipInspection.id,
      target_operation_id: outsourcing.batch.production_order_operation_id,
      target_supplier_id: outsourcing.outsourcingOrder.supplier_id,
      requested_quantity: outsourcing.batch.quantity,
      approved_quantity: outsourcing.batch.quantity,
    },
    "outsourcing rework",
  );
  match(
    outsourcing.reworkBatch,
    {
      production_order_id: outsourcing.batch.production_order_id,
      production_order_item_id: outsourcing.batch.production_order_item_id,
      production_order_operation_id:
        outsourcing.batch.production_order_operation_id,
      origin_rework_fact_id: outsourcing.rework.id,
      origin_exception_decision_id: outsourcing.reworkDecision.id,
      flow_type: "REWORK",
      source_batch_id: outsourcing.batch.id,
      status: "PLANNED",
      quantity: outsourcing.batch.quantity,
    },
    "outsourcing rework child",
  );
  assert.ok(!outsourcing.reworkBatch.execution_mode);
  assert.ok(outsourcing.reworkDecision.executed_at > 0);
  assertProcessCoverage(
    outsourcing,
    outsourcing.reworkDecision.id,
    "production_exception_decision",
    "execute_production_exception",
    ["boss", "production"],
  );
  match(
    outsourcing.supplier,
    { id: outsourcing.sourceContract.supplier_id, is_active: true },
    "outsourcing supplier",
  );
  assert.ok(
    ["outsourcing", "mixed"].includes(outsourcing.supplier.supplier_type),
  );
  assert.equal(
    outsourcing.outsourcingOrder.supplier_id,
    outsourcing.supplier.id,
  );
  assert.deepEqual(
    outsourcing.outsourcingOrder.contract_party_snapshot,
    outsourcing.sourceContract.contract_party_snapshot,
  );
  assert.deepEqual(
    outsourcing.outsourcingOrder.supplier_snapshot,
    outsourcing.sourceContract.supplier_snapshot,
  );
  requireRecord(outsourcing.allocation, "production outsourcing allocation");
  assert.equal(
    outsourcing.allocation.production_wip_batch_id,
    outsourcing.batch.id,
  );
  assert.equal(
    outsourcing.allocation.outsourcing_order_item_id,
    outsourcing.wipOutsourcingLine.id,
  );
  assert.equal(
    outsourcing.returnFact.source_id,
    outsourcing.stockSourceContract.id,
  );
  assert.equal(
    outsourcing.returnFact.source_line_id,
    outsourcing.stockSourceLine.id,
  );
  assert.ok(!outsourcing.stockSourceContract.source_wip_batch_id);
  assert.ok(!outsourcing.records[0].production_wip_batch_id);
  assert.equal(outsourcing.returnFact.status, "POSTED");
  assert.equal(outsourcing.inspection.source_id, outsourcing.returnFact.id);
  assert.equal(outsourcing.inspection.source_type, "OUTSOURCING_FACT");
  assert.equal(outsourcing.inspection.status, "REJECTED");
  assert.equal(outsourcing.wipInspection.status, "REJECTED");
  assert.equal(outsourcing.wipInspection.source_type, "PRODUCTION_WIP");
  assert.equal(outsourcing.wipInspection.source_id, outsourcing.batch.id);
  assert.equal(
    outsourcing.wipInspection.production_wip_batch_id,
    outsourcing.batch.id,
  );
  const active = match(outsourcing.records[1], {
    disposition_type: "RETURN_TO_VENDOR", status: "POSTED",
    outsourcing_return_fact_id: outsourcing.returnFact.id,
    quality_inspection_id: outsourcing.inspection.id,
  }, "effective outsourcing return");
  assert.notEqual(active.id, outsourcing.records[0].id);
  const out = outsourcing.txns.filter((txn) =>
    txn.source_type === "OUTSOURCING_RETURN_DISPOSITION" && txn.source_id === active.id);
  assert.equal(out.length, 1, "effective outsourcing return ledger is missing");
  match(out[0], { lot_id: outsourcing.returnFact.lot_id, direction: -1, quantity: active.quantity }, "return posting");
  const postings = outsourcing.txns.filter(
    (txn) =>
      txn.source_type === "OUTSOURCING_RETURN_DISPOSITION" &&
      txn.source_id === outsourcing.records[0].id,
  );
  assert.equal(
    postings.length,
    2,
    "outsourcing return/reversal ledger is missing",
  );
  assert.equal(
    postings.reduce(
      (sum, txn) => sum + Number(txn.quantity) * txn.direction,
      0,
    ),
    0,
  );
  const reversal = postings.find((txn) => txn.reversal_of_txn_id);
  assert.ok(
    reversal && postings.some((txn) => txn.id === reversal.reversal_of_txn_id),
  );
  assert.ok(
    postings.every((txn) => txn.lot_id === outsourcing.returnFact.lot_id),
  );
  return true;
}
