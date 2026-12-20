import assert from 'node:assert/strict';
import { postTransactionInventoryCount, assignTransactionWarehouseScopes } from './transaction-real-backend-fixture.mjs';
import { advanceProductionWIPRoute, executeProductionWIPAction } from './manual-acceptance-source-driven-facts.mjs';
import { manualAcceptanceFactRole } from './manual-acceptance-fact-rpc.mjs';
import { PRODUCTION_WIP_ROUTE_CODE } from '../../web/src/erp/utils/productionWipModel.mjs';

const NOTE = '隔离批次核对业务来源、数量与库存影响';
const today = () => new Date().toISOString().slice(0, 10);
const id = (value) => {
  assert.ok(Number.isSafeInteger(value) && value > 0);
  return value;
};
const caseOf = (label, chainKey, steps) => ({ label, chainKey, steps });

export const FULFILLMENT_CATALOG_CASES = {
  inventory_approval: caseOf('库存实盘、独立复核与过账', 'inventory_adjustment', {
    submit: 'inventory_operation:starts_process:inventory_adjustment_process',
    task: 'inventory_adjustment_process:creates_task:inventory_adjustment_task',
    approval: 'inventory_adjustment_task:calls_domain_command:inventory_adjustment_process',
    post: 'inventory_adjustment_process:posts_fact:adjusted_inventory_lot',
  }),
  inventory_reject: caseOf('库存复核拒绝', 'inventory_adjustment', {
    reject: 'inventory_adjustment_task:returns:inventory_operation',
  }),
  transfer: caseOf('库存调拨与冲正', 'inventory_adjustment', {
    post: 'inventory_operation:posts_fact:adjusted_inventory_lot',
    reverse: 'adjusted_inventory_lot:reverses:inventory_operation',
  }),
  purchase_reject: caseOf('来料拒收退供应商', 'purchase_quality_disposition', {
    draft: 'rejected_purchase_quality:creates_fact_draft:purchase_disposition',
    vendor: 'purchase_disposition:returns:vendor_return_result',
  }),
  purchase_replace: caseOf('来料补换实点与新 IQC', 'purchase_quality_disposition', {
    counted: 'purchase_disposition:creates_fact_draft:replacement_receipt',
    inspection: 'replacement_receipt:creates_fact_draft:replacement_quality',
  }),
  outsourcing_reject: caseOf('委外不合格回货退加工方', 'outsourcing_quality_disposition', {
    draft: 'rejected_outsourcing_quality:creates_fact_draft:outsourcing_disposition',
    post: 'outsourcing_disposition:returns:outsourcing_correction',
    inventory: 'outsourcing_correction:posts_fact:outsourcing_quarantine_lot',
  }),
  purchase_posting: caseOf('采购入库退货、调整与应付差额', 'purchase_posting_corrections', {
    returnDraft: 'posted_purchase_receipt:returns:purchase_return_correction',
    adjustmentDraft: 'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction',
    returnPost: 'purchase_return_correction:posts_fact:corrected_purchase_inventory',
    adjustmentPost: 'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory',
    payable: 'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance',
    difference: 'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment',
    balance: 'purchase_finance_adjustment:derives:corrected_purchase_finance',
    reverseReturn: 'purchase_return_correction:reverses:posted_purchase_receipt',
    reverseAdjustment: 'purchase_adjustment_correction:reverses:posted_purchase_receipt',
  }),
  production_preparation: caseOf('生产物料齐套、改量与复查', 'production_to_inventory', {
    read: 'released_production_order:derives:production_preparation',
    adjust: 'production_preparation:creates_source:production_plan_adjustment',
    readAdjusted: 'production_plan_adjustment:returns:production_preparation',
    reviewSubmit: 'released_production_order:creates_source:production_plan_request',
    reviewReject: 'production_plan_request:returns:production_plan_unchanged',
    reviewApprove: 'production_plan_request:calls_domain_command:production_plan_adjustment',
  }),
  production_return: caseOf('普通领退料、冲正与按量返工', 'production_to_inventory', {
    issueDraft: 'production_preparation:creates_fact_draft:production_material_issue',
    issuePost: 'production_material_issue:posts_fact:issued_material',
    reworkDraft: 'finished_goods_lot:creates_fact_draft:production_rework',
    handover: 'production_rework:calls_domain_command:verified_production_rework',
    reworkPost: 'verified_production_rework:reworks:wip_batch',
    draft: 'wip_batch:creates_fact_draft:production_material_return',
    post: 'production_material_return:posts_fact:returned_material_stock',
    reverse: 'returned_material_stock:reverses:production_material_return',
  }),
};

export const FULFILLMENT_CATALOG_STEPS = Object.entries(FULFILLMENT_CATALOG_CASES).flatMap(
  ([caseKey, { chainKey, steps }]) => Object.values(steps).map((key) => ({ caseKey, chainKey, key })),
);

async function purchaseReceipt(c, suffix, reject = false) {
  const { client, fixture, actions, helpers } = c;
  const prefix = `${fixture.prefix}-${suffix}`;
  const order = await helpers.createPurchase(client, fixture, prefix);
  await helpers.submitDocument(client, 'purchase_order', order, prefix);
  await actions.completeTask(client, 'boss', 'purchase_order', order.id, `${prefix}:approval`);
  let receipt = (await client.rpc('warehouse', 'purchase', 'create_purchase_receipt_from_purchase_order', {
    purchase_order_id: order.id, all_remaining: true, receipt_no: `${prefix}-PR`,
    warehouse_id: fixture.warehouse.id, received_at: today(), idempotency_key: `${prefix}:receipt`,
  })).purchase_receipt;
  const { quality_inspections: inspections } = await client.rpc('quality', 'quality', 'list_quality_inspections', {
    purchase_receipt_id: receipt.id, limit: 100,
  });
  assert.equal(inspections.length, 1);
  const quality = await actions.decideQuality(client, inspections[0], reject);
  if (!reject) {
    receipt = (await client.rpc('warehouse', 'purchase', 'post_purchase_receipt', { id: receipt.id })).purchase_receipt;
    assert.equal(receipt.status, 'POSTED');
  }
  return { prefix, order, receipt, quality, item: receipt.items[0] };
}

function sourceStock(client, lot, warehouse) {
  return Number(client.query(`SELECT to_json(COALESCE(sum(quantity), 0)) FROM inventory_balances
    WHERE lot_id=${id(lot)} AND warehouse_id=${id(warehouse)}`));
}

function sourceTxns(client, type, source) {
  assert.match(type, /^[A-Z_]+$/u);
  return client.query(`SELECT COALESCE(json_agg(json_build_object('id',id,'direction',direction,'quantity',quantity,
    'warehouse',warehouse_id,'lot',lot_id,'reversal',reversal_of_txn_id) ORDER BY id), '[]'::json)
    FROM inventory_txns WHERE source_type='${type}' AND source_id=${id(source)}`);
}

function assertReversal(txns) {
  assert.ok(txns.length >= 2);
  const original = txns.filter((txn) => txn.reversal === null);
  const reversals = txns.filter((txn) => txn.reversal !== null);
  assert.equal(reversals.length, original.length);
  for (const txn of original) {
    const matches = reversals.filter((row) => row.reversal === txn.id);
    assert.equal(matches.length, 1);
    assert.deepEqual([matches[0].warehouse, matches[0].lot, matches[0].quantity, matches[0].direction],
      [txn.warehouse, txn.lot, txn.quantity, -txn.direction]);
  }
}

const materialGrain = (item) => ({
  line_no: '1', subject_type: 'MATERIAL', subject_id: item.material_id, unit_id: item.unit_id,
  from_lot_id: item.lot_id, from_warehouse_id: item.warehouse_id,
});

async function inventoryOperation(c, method, params) {
  return (await c.client.rpc('warehouse', 'inventory', method, params)).inventory_operation;
}

async function submitInventory(c, operation, prefix) {
  const source = { customer_key: 'yoyoosun', inventory_operation_id: operation.id };
  await c.client.rpc('warehouse', 'customer_config', 'start_inventory_adjustment_approval_process', {
    ...source, idempotency_key: `${prefix}:process`,
  });
  const { process_context: process } = await c.client.rpc('warehouse', 'customer_config', 'get_inventory_adjustment_approval_process', source);
  const node = process.nodes.find((row) => row.node_key === 'submit_inventory_adjustment');
  assert.equal(node?.status, 'active');
  await c.client.rpc('warehouse', 'customer_config', 'execute_inventory_adjustment_submit', {
    ...source, process_instance_id: process.process_instance.id, process_node_instance_id: node.id,
    expected_version: node.version, idempotency_key: `${prefix}:submit`,
  });
  const readback = await inventoryOperation(c, 'get_inventory_operation', { id: operation.id });
  assert.equal(readback.status, 'SUBMITTED');
  assert.deepEqual(sourceTxns(c.client, 'INVENTORY_OPERATION', operation.id), []);
  return { operationID: operation.id, status: readback.status, processID: process.process_instance.id };
}

async function inventoryApproval(c, verify) {
  const { client, actions } = c;
  const { prefix, item } = await purchaseReceipt(c, 'COUNT');
  const balance = () => sourceStock(client, item.lot_id, item.warehouse_id);
  assert.equal(balance(), 10);
  const counts = [];
  for (const [variant, expected] of [['DIFFERENCE', 9], ['NO-DIFFERENCE', 9]]) {
    const current = balance();
    const run = `${prefix}-${variant}`;
    const operation = await inventoryOperation(c, 'create_inventory_operation', {
      operation_no: run, operation_type: 'CYCLE_COUNT', reason: NOTE, idempotency_key: run,
      items: [{ ...materialGrain(item), expected_quantity: String(current), counted_quantity: String(expected) }],
    });
    const submit = () => submitInventory(c, operation, run);
    const submitted = variant === 'DIFFERENCE' ? await verify('submit', submit) : await submit();
    const checkTask = async () => {
      const { tasks } = await client.rpc('boss', 'workflow', 'list_tasks', {
        source_type: 'inventory_operation', source_id: operation.id, limit: 100,
      });
      const ready = tasks.filter((row) => row.task_status_key === 'ready' && row.owner_role_key === 'boss');
      assert.equal(ready.length, 1);
      assert.equal(ready[0].process_instance_id, submitted.processID);
      return { operationID: operation.id, taskID: ready[0].id, processID: ready[0].process_instance_id };
    };
    if (variant === 'DIFFERENCE') await verify('task', checkTask);
    const approve = async () => {
      const task = await actions.completeTask(client, 'boss', 'inventory_operation', operation.id, `${run}:approve`);
      const approved = await inventoryOperation(c, 'get_inventory_operation', { id: operation.id });
      assert.equal(approved.status, 'APPROVED');
      assert.equal(balance(), current);
      assert.deepEqual(sourceTxns(client, 'INVENTORY_OPERATION', operation.id), []);
      return { operationID: operation.id, status: approved.status, taskID: task.id, balance: current };
    };
    if (variant === 'DIFFERENCE') await verify('approval', approve);
    else await approve();
    counts.push({ operation, run, current, expected });
    if (variant === 'DIFFERENCE') {
      const recorded = await postTransactionInventoryCount(client, operation, run);
      assert.equal(recorded.status, 'POSTED');
      assert.equal(balance(), expected);
      counts[0].transactions = sourceTxns(client, 'INVENTORY_OPERATION', operation.id);
    }
  }
  await verify('post', async () => {
    const [{ operation, transactions }, exact] = counts;
    const posted = await postTransactionInventoryCount(client, exact.operation, exact.run);
    assert.equal(posted.status, 'POSTED');
    assert.equal(balance(), 9);
    assert.equal(transactions.length, 1);
    assert.deepEqual([transactions[0].lot, Number(transactions[0].quantity) * transactions[0].direction], [item.lot_id, -1]);
    assert.deepEqual(sourceTxns(client, 'INVENTORY_OPERATION', posted.id), []);
    return { countedOperationID: operation.id, exactOperationID: posted.id, balanceBefore: 10, balanceAfter: balance(), transactions, exactTransactions: [] };
  });
}

async function inventoryReject(c, verify) {
  const { client, helpers } = c;
  const { prefix, item } = await purchaseReceipt(c, 'COUNT-REJECT');
  const operation = await inventoryOperation(c, 'create_inventory_operation', {
    operation_no: prefix, operation_type: 'MANUAL_ADJUSTMENT', reason: NOTE, idempotency_key: prefix,
    items: [{ ...materialGrain(item), adjustment_quantity: '-1' }],
  });
  const before = sourceStock(client, item.lot_id, item.warehouse_id);
  await submitInventory(c, operation, prefix);
  await verify('reject', async () => {
    const task = await helpers.rejectTask(client, 'boss', 'inventory_operation', operation.id, `${prefix}:reject`);
    const after = await inventoryOperation(c, 'get_inventory_operation', { id: operation.id });
    assert.equal(task.task_status_key, 'rejected');
    assert.equal(after.status, 'REJECTED');
    assert.equal(sourceStock(client, item.lot_id, item.warehouse_id), before);
    assert.deepEqual(sourceTxns(client, 'INVENTORY_OPERATION', operation.id), []);
    return { operationID: operation.id, taskID: task.id, status: after.status, balance: before };
  });
}

async function transfer(c, verify) {
  const { client, fixture } = c;
  const { prefix, item } = await purchaseReceipt(c, 'TRANSFER');
  const { warehouses } = await client.rpc('admin', 'masterdata', 'list_warehouses', { limit: 100 });
  const to = warehouses.find((row) => row.is_active && row.id !== item.warehouse_id && row.type === fixture.warehouse.type) ||
    (await client.rpc('admin', 'masterdata', 'create_warehouse', {
      code: `${prefix}-TO`, name: '隔离调拨目标仓', type: fixture.warehouse.type, is_active: true,
    })).warehouse;
  await assignTransactionWarehouseScopes(client, [item.warehouse_id, to.id, ...warehouses.filter((row) => row.type === 'FINISHED_GOODS').map((row) => row.id)], ['warehouse']);
  const stock = () => [sourceStock(client, item.lot_id, item.warehouse_id), sourceStock(client, item.lot_id, to.id)];
  const before = stock();
  const draft = await inventoryOperation(c, 'create_inventory_operation', {
    operation_no: prefix, operation_type: 'TRANSFER', reason: NOTE, idempotency_key: prefix,
    items: [{ ...materialGrain(item), to_warehouse_id: to.id, adjustment_quantity: '2' }],
  });
  let posted;
  await verify('post', async () => {
    posted = await inventoryOperation(c, 'post_inventory_operation', { id: draft.id, expected_version: draft.version });
    assert.equal(posted.status, 'POSTED');
    assert.deepEqual(stock(), [before[0] - 2, before[1] + 2]);
    const txns = sourceTxns(client, 'INVENTORY_OPERATION', draft.id);
    assert.equal(txns.length, 2);
    assert.deepEqual(txns.map((row) => [row.warehouse, row.direction, Number(row.quantity)]).sort(),
      [[item.warehouse_id, -1, 2], [to.id, 1, 2]].sort());
    return { operationID: draft.id, before, after: stock(), txns };
  });
  await verify('reverse', async () => {
    const cancelled = await inventoryOperation(c, 'cancel_inventory_operation', { id: posted.id, expected_version: posted.version, reason: NOTE });
    assert.equal(cancelled.status, 'CANCELLED');
    assert.deepEqual(stock(), before);
    const txns = sourceTxns(client, 'INVENTORY_OPERATION', draft.id);
    assertReversal(txns);
    return { operationID: draft.id, status: cancelled.status, after: stock(), txns };
  });
}

async function rejectionDraft(c, source, type) {
  const draft = (await c.client.rpc('purchase', 'purchase', 'create_purchase_rejection_disposition', {
    disposition_no: `${source.prefix}-DISPOSITION`, quality_inspection_id: source.quality.id,
    disposition_type: type, quantity: source.item.quantity, reason: NOTE, idempotency_key: `${source.prefix}:reject`,
  })).purchase_rejection_disposition;
  assert.equal(draft.status, 'DRAFT');
  assert.equal(draft.quality_inspection_id, source.quality.id);
  assert.equal(draft.purchase_receipt_item_id, source.item.id);
  return draft;
}

async function purchaseReject(c, verify) {
  const { client, actions } = c;
  const source = await purchaseReceipt(c, 'REJECT-VENDOR', true);
  let draft;
  const before = actions.inventory(client, source.item.lot_id);
  assert.equal(before.quantity, 0);
  await verify('draft', async () => {
    draft = await rejectionDraft(c, source, 'RETURN_TO_VENDOR');
    assert.deepEqual(actions.inventory(client, source.item.lot_id), before);
    return { dispositionID: draft.id, inspectionID: source.quality.id, receiptID: source.receipt.id, status: draft.status };
  });
  await verify('vendor', async () => {
    const disposition = (await client.rpc('purchase', 'purchase', 'post_purchase_rejection_disposition', {
      id: draft.id, expected_version: draft.version,
    })).purchase_rejection_disposition;
    const { purchase_receipt: receipt } = await client.rpc('warehouse', 'purchase', 'get_purchase_receipt', { id: source.receipt.id });
    assert.equal(disposition.status, 'POSTED');
    assert.equal(receipt.status, 'DRAFT');
    assert.deepEqual(actions.inventory(client, source.item.lot_id), before);
    return { dispositionID: draft.id, receiptID: receipt.id, dispositionStatus: disposition.status, receiptStatus: receipt.status, stock: before };
  });
}

async function purchaseReplace(c, verify) {
  const { client, actions } = c;
  const source = await purchaseReceipt(c, 'REJECT-REPLACE', true);
  const draft = await rejectionDraft(c, source, 'REPLACE');
  let replacement;
  await verify('counted', async () => {
    const disposition = (await client.rpc('warehouse', 'purchase', 'post_purchase_rejection_disposition', {
      id: draft.id, expected_version: draft.version, counted_quantity: source.item.quantity,
    })).purchase_rejection_disposition;
    assert.equal(disposition.status, 'POSTED');
    ({ purchase_receipt: replacement } = await client.rpc('warehouse', 'purchase', 'get_purchase_receipt', {
      id: id(disposition.replacement_receipt_id),
    }));
    assert.equal(replacement.status, 'DRAFT');
    assert.notEqual(replacement.id, source.receipt.id);
    assert.equal(replacement.items.length, 1);
    const line = replacement.items[0];
    for (const field of ['purchase_order_item_id', 'material_id', 'unit_id', 'warehouse_id', 'quantity'])
      assert.equal(line[field], source.item[field], field);
    assert.equal(actions.inventory(client, line.lot_id).quantity, 0);
    return { dispositionID: draft.id, originalReceiptID: source.receipt.id, replacementID: replacement.id, itemID: line.id, quantity: line.quantity, status: replacement.status };
  });
  await verify('inspection', async () => {
    const { quality_inspections: inspections } = await client.rpc('quality', 'quality', 'list_quality_inspections', {
      purchase_receipt_id: replacement.id, limit: 100,
    });
    assert.equal(inspections.length, 1);
    const [inspection] = inspections;
    assert.equal(inspection.purchase_receipt_item_id, replacement.items[0].id);
    assert.equal(inspection.inspection_type, 'INCOMING');
    assert.ok(['DRAFT', 'SUBMITTED'].includes(inspection.status));
    assert.notEqual(inspection.id, source.quality.id);
    assert.equal(actions.inventory(client, replacement.items[0].lot_id).quantity, 0);
    return { receiptID: replacement.id, inspectionID: inspection.id, itemID: inspection.purchase_receipt_item_id, status: inspection.status };
  });
}

async function outsourcingReject(c, verify) {
  const { client, fixture, actions, helpers } = c;
  const source = await purchaseReceipt(c, 'OUT-REJECT');
  c.stockSource ||= await helpers.openingStock(client, c.options, fixture, 'OUT-REJECT-PRODUCT');
  const { prefix } = source;
  const { order, issueItem, returnItem } = await helpers.returnContract(c, prefix);
  const warehouse = c.stockSource.warehouse.id;
  let issue = (await client.rpc('warehouse', 'operational_fact', 'create_outsourcing_material_issue_from_order', {
    fact_no: `${prefix}-ISSUE`, outsourcing_order_id: order.id, outsourcing_order_item_id: issueItem.id,
    warehouse_id: source.item.warehouse_id, lot_id: source.item.lot_id, quantity: '2', idempotency_key: `${prefix}:issue`,
  })).outsourcing_fact;
  issue = (await client.rpc('warehouse', 'operational_fact', 'post_outsourcing_fact', { id: issue.id, expected_version: issue.version })).outsourcing_fact;
  assert.equal(issue.status, 'POSTED');
  let returned = (await client.rpc('warehouse', 'operational_fact', 'create_outsourcing_return_receipt_from_order', {
    fact_no: `${prefix}-RETURN`, outsourcing_order_id: order.id, outsourcing_order_item_id: returnItem.id,
    warehouse_id: warehouse, new_lot_no: `${prefix}-LOT`, quantity: '2', idempotency_key: `${prefix}:return`,
  })).outsourcing_fact;
  returned = (await client.rpc('warehouse', 'operational_fact', 'post_outsourcing_fact', { id: returned.id, expected_version: returned.version })).outsourcing_fact;
  assert.equal(returned.status, 'POSTED');
  const { quality_inspection: inspection } = await client.rpc('quality', 'quality', 'create_quality_inspection_from_outsourcing_return', {
    fact_id: returned.id, inspection_no: `${prefix}-IQC`,
  });
  const rejected = await actions.decideQuality(client, inspection, true);
  assert.equal(rejected.status, 'REJECTED');
  const inventory = () => ({
    quantity: sourceStock(client, returned.lot_id, warehouse),
    lotStatus: client.query(`SELECT to_json(status) FROM inventory_lots WHERE id=${id(returned.lot_id)}`),
  });
  const before = inventory();
  assert.equal(before.quantity, 2);
  assert.equal(before.lotStatus, 'REJECTED');
  let disposition;
  await verify('draft', async () => {
    disposition = (await client.rpc('quality', 'operational_fact', 'create_outsourcing_return_disposition', {
      disposition_no: `${prefix}-DISPOSITION`, quality_inspection_id: rejected.id, disposition_type: 'RETURN_TO_VENDOR',
      quantity: '2', reason: NOTE, idempotency_key: `${prefix}:disposition`,
    })).outsourcing_return_disposition;
    assert.equal(disposition.status, 'DRAFT');
    assert.equal(disposition.outsourcing_return_fact_id, returned.id);
    assert.deepEqual(inventory(), before);
    return { issueID: issue.id, returnID: returned.id, inspectionID: rejected.id, dispositionID: disposition.id, stock: before };
  });
  let posted;
  const start = client.calls.length;
  await verify('post', async () => {
    posted = (await client.rpc('warehouse', 'operational_fact', 'post_outsourcing_return_disposition', {
      id: disposition.id, expected_version: disposition.version,
    })).outsourcing_return_disposition;
    assert.equal(posted.status, 'POSTED');
    assert.equal(posted.outsourcing_return_fact_id, returned.id);
    const retainedSource = client.query(`SELECT to_json(status) FROM outsourcing_facts WHERE id=${id(returned.id)}`);
    assert.equal(retainedSource, 'POSTED');
    return { returnID: returned.id, dispositionID: posted.id, dispositionStatus: posted.status, retainedSourceStatus: retainedSource };
  });
  await verify('inventory', async () => {
    const txns = sourceTxns(client, 'OUTSOURCING_RETURN_DISPOSITION', posted.id);
    const after = inventory();
    assert.equal(after.quantity, 0);
    assert.equal(txns.length, 1);
    assert.deepEqual([txns[0].warehouse, txns[0].lot, txns[0].direction, Number(txns[0].quantity)], [warehouse, returned.lot_id, -1, 2]);
    return { dispositionID: posted.id, before, after, txns };
  }, start);
}

async function purchasePosting(c, verify) {
  const { client, actions } = c;
  const { prefix, receipt, item } = await purchaseReceipt(c, 'POSTED-CORRECT');
  const stock = () => actions.inventory(client, item.lot_id);
  const purchase = async (method, params, key) => (await client.rpc('warehouse', 'purchase', method, params))[key];
  const finance = async (method, params, key = 'finance_fact') => (await client.rpc('finance', 'operational_fact', method, params))[key];
  const payableParams = (phase) => ({
    purchase_receipt_id: receipt.id, fact_no: `${prefix}-AP-${phase}`, idempotency_key: `${prefix}:ap:${phase}`,
  });
  const status = (record, expected) => assert.equal(record.status, expected);
  let returned;
  await verify('returnDraft', async () => {
    const before = stock();
    returned = await purchase('create_purchase_return_from_receipt', {
      purchase_receipt_id: receipt.id, return_no: `${prefix}-RET`, returned_at: today(), idempotency_key: `${prefix}:return`,
      items: [{ purchase_receipt_item_id: item.id, quantity: '1' }],
    }, 'purchase_return');
    status(returned, 'DRAFT');
    assert.equal(returned.items[0].purchase_receipt_item_id, item.id);
    assert.deepEqual(stock(), before);
    return { receiptID: receipt.id, receiptItemID: item.id, returnID: returned.id, stock: before };
  });
  await verify('returnPost', async () => {
    returned = await purchase('post_purchase_return', { id: returned.id }, 'purchase_return');
    status(returned, 'POSTED');
    const txns = sourceTxns(client, 'PURCHASE_RETURN', returned.id);
    assert.equal(stock().quantity, 9);
    assert.deepEqual(txns.map((row) => [row.lot, row.direction, Number(row.quantity)]), [[item.lot_id, -1, 1]]);
    return { returnID: returned.id, balance: stock().quantity, txns };
  });
  let netPayable;
  await verify('payable', async () => {
    netPayable = await finance('create_payable_from_purchase_receipt', payableParams('NET'));
    status(netPayable, 'DRAFT');
    assert.equal(netPayable.source_id, receipt.id);
    assert.equal(actions.exactMoneyCents(netPayable.amount), 3150);
    return { payableID: netPayable.id, receiptID: receipt.id, amountCents: 3150, netQuantity: 9 };
  });
  await verify('reverseReturn', async () => {
    const cancelledDraft = await finance('cancel_finance_fact', { id: netPayable.id, expected_version: netPayable.version, reason: NOTE });
    status(cancelledDraft, 'CANCELLED');
    const cancelled = await purchase('cancel_purchase_return', { id: returned.id }, 'purchase_return');
    status(cancelled, 'CANCELLED');
    const txns = sourceTxns(client, 'PURCHASE_RETURN', returned.id);
    assertReversal(txns);
    assert.equal(stock().quantity, 10);
    return { cancelledDraftID: netPayable.id, returnID: returned.id, status: cancelled.status, balance: stock().quantity, txns };
  });
  const fullDraft = await finance('create_payable_from_purchase_receipt', payableParams('ORIGINAL'));
  const payable = await finance('post_finance_fact', { id: fullDraft.id, expected_version: fullDraft.version });
  status(payable, 'POSTED');
  assert.equal(actions.exactMoneyCents(payable.amount), 3500);
  const readPayable = () => finance('get_finance_fact', { id: payable.id });
  let adjustment;
  await verify('adjustmentDraft', async () => {
    const before = stock();
    adjustment = await purchase('create_purchase_receipt_adjustment_from_receipt', {
      purchase_receipt_id: receipt.id, adjustment_no: `${prefix}-ADJ`, adjusted_at: today(), reason: NOTE, idempotency_key: `${prefix}:adjustment`,
      items: [{ purchase_receipt_item_id: item.id, adjust_type: 'QUANTITY_DECREASE', quantity: '2' }],
    }, 'purchase_receipt_adjustment');
    status(adjustment, 'DRAFT');
    assert.equal(adjustment.items[0].purchase_receipt_item_id, item.id);
    assert.deepEqual(stock(), before);
    return { receiptID: receipt.id, receiptItemID: item.id, adjustmentID: adjustment.id, stock: before };
  });
  await verify('adjustmentPost', async () => {
    adjustment = await purchase('post_purchase_receipt_adjustment', { id: adjustment.id }, 'purchase_receipt_adjustment');
    status(adjustment, 'POSTED');
    const txns = sourceTxns(client, 'PURCHASE_RECEIPT_ADJUSTMENT', adjustment.id);
    assert.equal(stock().quantity, 8);
    assert.deepEqual(txns.map((row) => [row.lot, row.direction, Number(row.quantity)]), [[item.lot_id, -1, 2]]);
    assert.equal(actions.exactMoneyCents((await readPayable()).outstanding_amount), 3500);
    return { adjustmentID: adjustment.id, balance: stock().quantity, txns, payableBeforeFinanceCents: 3500 };
  });
  let credit;
  await verify('difference', async () => {
    credit = await finance('create_finance_source_adjustment', {
      source_type: 'PURCHASE_RECEIPT_ADJUSTMENT', source_id: adjustment.id, credit_note_no: `${prefix}-CREDIT`,
      reason: NOTE, idempotency_key: `${prefix}:credit`,
    }, 'credit_note');
    assert.equal(credit.source_id, adjustment.id);
    assert.equal(credit.finance_fact_id, payable.id);
    assert.equal(credit.balance_direction, 'DECREASE');
    assert.equal(actions.exactMoneyCents(credit.amount), 700);
    return { creditID: credit.id, adjustmentID: adjustment.id, payableID: payable.id, amountCents: 700 };
  });
  await verify('balance', async () => {
    const after = await readPayable();
    assert.equal(actions.exactMoneyCents(after.amount), 3500);
    assert.equal(actions.exactMoneyCents(after.outstanding_amount), 2800);
    return { payableID: after.id, originalCents: 3500, outstandingCents: 2800 };
  });
  await verify('reverseAdjustment', async () => {
    const reversed = await finance('reverse_finance_credit_note', {
      credit_note_id: credit.id, credit_note_no: `${prefix}-CREDIT-REV`, reason: NOTE, idempotency_key: `${prefix}:credit-reverse`,
    }, 'credit_note');
    assert.equal(reversed.reversal_of_credit_note_id, credit.id);
    const cancelled = await purchase('cancel_purchase_receipt_adjustment', { id: adjustment.id }, 'purchase_receipt_adjustment');
    status(cancelled, 'CANCELLED');
    const txns = sourceTxns(client, 'PURCHASE_RECEIPT_ADJUSTMENT', adjustment.id);
    assertReversal(txns);
    assert.equal(stock().quantity, 10);
    const recovered = await readPayable();
    assert.equal(actions.exactMoneyCents(recovered.outstanding_amount), 3500);
    return { adjustmentID: adjustment.id, reversalID: reversed.id, stock: stock(), outstandingCents: 3500, txns };
  });
}

async function productionPreparation(c, verify) {
  const { client, helpers } = c;
  const { item } = await purchaseReceipt(c, 'PREP-STOCK');
  const source = await helpers.releasedSource(c, 'PREP');
  const read = () => client.rpc('warehouse', 'production_order', 'get_production_order_preparation', {
    production_order_id: source.production.id,
  });
  const material = (preparation) => {
    assert.equal(preparation.items.length, 1);
    const [line] = preparation.items;
    assert.equal(line.material_id, item.material_id);
    assert.equal(line.unit_id, item.unit_id);
    return line;
  };
  const stock = () => c.actions.inventory(client, item.lot_id);
  const beforeStock = stock();
  const available = () => Number(client.query(`SELECT to_json(COALESCE(sum(b.quantity), 0)) FROM inventory_balances b
    JOIN inventory_lots l ON l.id=b.lot_id JOIN warehouses w ON w.id=b.warehouse_id
    WHERE b.subject_type='MATERIAL' AND b.subject_id=${id(item.material_id)} AND b.unit_id=${id(item.unit_id)}
      AND l.status='ACTIVE' AND w.is_active`));
  let before;
  await verify('read', async () => {
    before = await read();
    assert.equal(before.production_order_id, source.production.id);
    const line = material(before);
    assert.deepEqual([line.planned_quantity, line.issued_quantity, line.remaining_quantity, line.shortage_quantity], ['2', '0', '2', '0']);
    assert.equal(Number(line.issuable_quantity), available());
    assert.ok(Number(line.issuable_quantity) >= 2);
    return { orderID: source.production.id, version: before.order_version, inventoryScope: before.inventory_scope, material: line, stock: beforeStock };
  });
  await verify('adjust', async () => {
    await client.rpc('pmc', 'production_order', 'adjust_production_order_plan', {
      production_order_id: source.production.id, production_order_item_id: source.productionItem.id,
      expected_version: before.order_version, planned_quantity: '1', reason: NOTE, idempotency_key: `${source.prefix}:plan-adjust`,
    });
    const item = client.query(`SELECT json_build_object('quantity',planned_quantity,'id',id) FROM production_order_items WHERE id=${id(source.productionItem.id)}`);
    assert.equal(Number(item.quantity), 1);
    assert.deepEqual(stock(), beforeStock);
    return { orderID: source.production.id, itemID: item.id, plannedQuantity: Number(item.quantity), stock: beforeStock };
  });
  await verify('readAdjusted', async () => {
    const after = await read();
    assert.equal(after.order_version, before.order_version + 1);
    const line = material(after);
    assert.deepEqual([line.planned_quantity, line.issued_quantity, line.remaining_quantity, line.shortage_quantity], ['1', '0', '1', '0']);
    assert.equal(Number(line.issuable_quantity), available());
    assert.equal(line.issuable_quantity, material(before).issuable_quantity);
    assert.deepEqual(stock(), beforeStock);
    return { orderID: after.production_order_id, version: after.order_version, material: line, stock: beforeStock };
  });
  const issue = await helpers.draftNormalIssue({ ...c, materialLotID: item.lot_id }, source, 'REVIEW-ISSUE', 1)
  await client.rpc('warehouse', 'operational_fact', 'post_production_fact', { id: issue.id, expected_version: issue.version })
  const stockAfterIssue = stock()
  let version = before.order_version + 1
  const review = async (role, review_action, key) => {
    const result = await client.rpc(role, 'production_order', 'adjust_production_order_plan', {
      production_order_id: source.production.id, production_order_item_id: source.productionItem.id,
      review_action, expected_version: version, ...(review_action === 'submit' ? { planned_quantity: '2' } : {}),
      reason: NOTE, idempotency_key: source.prefix + ':review:' + key,
    })
    assert.equal(result.production_order.version, ++version)
    assert.equal(result.production_order.plan_review.decision, review_action === 'submit' ? '' : review_action)
    assert.deepEqual(stock(), stockAfterIssue)
    return { orderID: source.production.id, version, review: result.production_order.plan_review }
  }
  await verify('reviewSubmit', () => review('pmc', 'submit', 'initial'))
  await verify('reviewReject', () => review('production', 'reject', 'stop'))
  await review('pmc', 'submit', 'again')
  await verify('reviewApprove', async () => {
    const result = await review('production', 'approve', 'apply')
    const changed = await read()
    assert.equal(changed.order_version, version)
    assert.equal(material(changed).remaining_quantity, '1')
    return result
  })
}

async function productionReturn(c, verify) {
  const { client, actions, helpers } = c;
  const { item } = await purchaseReceipt(c, 'MRETURN-STOCK');
  const source = await helpers.releasedSource(c, 'MRETURN');
  let original;
  const stock = () => sourceStock(client, item.lot_id, item.warehouse_id);
  const initial = stock();
  await verify('issueDraft', async () => {
    original = await helpers.draftNormalIssue({ ...c, materialLotID: item.lot_id }, source, 'DIRECT-ISSUE', 1);
    assert.equal(original.lot_id, item.lot_id);
    assert.equal(stock(), initial);
    return { orderID: source.production.id, factID: original.id, lotID: original.lot_id, initial };
  });
  await verify('issuePost', async () => {
    ({ production_fact: original } = await client.rpc('warehouse', 'operational_fact', 'post_production_fact', { id: original.id, expected_version: original.version }));
    assert.equal(original.status, 'POSTED');
    assert.equal(stock(), initial - 1);
    return { factID: original.id, lotID: original.lot_id, stock: stock() };
  });
  const productionOrderID = source.production.id;
  const productionItemID = source.productionItem.id;
  const customer = { customer_key: 'yoyoosun' };
  const { production_exception: decision } = await client.rpc('production', 'operational_fact', 'submit_production_exception', {
    decision_no: `${source.prefix}-OVER`, decision_type: 'OVER_ISSUE', production_order_id: productionOrderID,
    production_order_item_id: productionItemID, production_material_requirement_id: source.requirement.id,
    requested_quantity: '1', reason: '隔离模拟：保留一件普通领料用于手工完工后的退仓检查',
    idempotency_key: `${source.prefix}:quota`,
  });
  await client.rpc('production', 'customer_config', 'start_production_exception_approval_process', {
    ...customer, production_exception_id: decision.id, idempotency_key: `${source.prefix}:approval`,
  });
  await actions.completeTask(client, 'boss', 'production_exception_decision', decision.id, `${source.prefix}:approve`, { approvedQuantity: '1' });
  const { material_requirements: requirements } = await client.rpc('warehouse', 'operational_fact', 'list_production_order_material_requirements', {
    production_order_id: productionOrderID,
  });
  assert.equal(Number(requirements[0].remaining_quantity), 2);
  const rpc = ({ actor, domain, method, params }) => client.rpc(actor || manualAcceptanceFactRole(domain, method, params), domain, method,
    domain === 'quality' && /^(pass|reject)_quality_inspection$/u.test(method) ? { ...params, inspected_at: today() } : params);
  const wip = await client.rpc('production', 'production_wip', 'get_production_wip', { production_order_id: productionOrderID });
  const fabric = wip.production_order_operations.find((row) => row.operation_code === 'FABRIC_PROCESSING');
  const batch = wip.production_wip_batches.find((row) => row.production_order_operation_id === fabric.id);
  await executeProductionWIPAction(rpc, {
    action: 'ASSIGN_EXECUTION', production_order_id: productionOrderID, production_wip_batch_id: batch.id,
    expected_version: batch.version, idempotency_key: `${source.prefix}:fabric-assign`, execution_mode: 'OUTSOURCED',
    outsourcing_allocations: [{ outsourcing_order_item_id: source.contractItem.id, production_order_material_requirement_id: source.requirement.id }],
  }, fabric.operation_code);
  const { outsourcing_fact: issue } = await client.rpc('warehouse', 'operational_fact', 'create_outsourcing_material_issue_from_order', {
    fact_no: `${source.prefix}-OUT-ISSUE`, outsourcing_order_id: source.contract.id,
    outsourcing_order_item_id: source.contractItem.id, warehouse_id: item.warehouse_id, lot_id: item.lot_id, quantity: '2',
    idempotency_key: `${source.prefix}:fabric-issue`,
  });
  const postedIssue = await client.rpc('warehouse', 'operational_fact', 'post_outsourcing_fact', { id: issue.id, expected_version: issue.version });
  assert.equal(postedIssue.outsourcing_fact.status, 'POSTED');
  const finished = await advanceProductionWIPRoute({
    rpc, order: source.production, item: source.productionItem,
    source: { route: { code: PRODUCTION_WIP_ROUTE_CODE, customerInspectionRequired: false }, completion: {} },
    identity: { order: { idempotencyKey: source.prefix } },
    fabricAllocation: { outsourcingOrderItemId: source.contractItem.id, productionMaterialRequirementId: source.requirement.id },
  });
  assert.ok(['WAITING_QUALITY', 'ACCEPTED'].includes(finished.status), '手工步骤应已全量完成');
  const before = stock();
  assert.equal(before, 7);
  const post = (method, params) => client.rpc('warehouse', 'operational_fact', method, params);
  let returned;
  await verify('draft', async () => {
    ({ production_fact: returned } = await post('create_production_material_return', {
      source_issue_id: original.id, fact_no: `${source.prefix}-MRETURN`, quantity: '1', reason: NOTE, idempotency_key: `${source.prefix}:return`,
    }));
    assert.equal(returned.status, 'DRAFT');
    assert.equal(returned.fact_type, 'MATERIAL_RETURN');
    assert.equal(returned.warehouse_id, original.warehouse_id);
    assert.equal(returned.lot_id, original.lot_id);
    assert.equal(stock(), before);
    assert.deepEqual(sourceTxns(client, 'PRODUCTION_FACT', returned.id), []);
    return { orderID: productionOrderID, handworkBatchID: finished.id, originalIssueID: original.id, returnID: returned.id, stock: before };
  });
  await verify('post', async () => {
    ({ production_fact: returned } = await post('post_production_fact', { id: returned.id, expected_version: returned.version }));
    assert.equal(returned.status, 'POSTED');
    assert.equal(stock(), before + 1);
    const txns = sourceTxns(client, 'PRODUCTION_FACT', returned.id);
    assert.deepEqual(txns.map((row) => [row.warehouse, row.lot, row.direction, Number(row.quantity)]), [[item.warehouse_id, item.lot_id, 1, 1]]);
    return { returnID: returned.id, postedStock: stock(), txns };
  });
  await verify('reverse', async () => {
    const { production_fact: cancelled } = await post('cancel_production_fact', { id: returned.id, expected_version: returned.version, reason: NOTE });
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(stock(), before);
    const txns = sourceTxns(client, 'PRODUCTION_FACT', returned.id);
    assertReversal(txns);
    return { returnID: returned.id, status: cancelled.status, restoredStock: stock(), txns };
  });

  const inspect = async () => (await client.rpc('quality', 'quality', 'list_production_stage_quality_inspections', {
    production_wip_batch_id: finished.id, limit: 100,
  })).quality_inspections;
  for (const gate of ['FINISHED_GOODS', 'NEEDLE', 'SAMPLING']) {
    const inspection = (await inspect()).find(row => row.gate_code === gate);
    assert.ok(inspection);
    if (inspection.status !== 'PASSED') await actions.decideQuality(client, inspection);
  }
  const { production_fact: draft } = await post('create_production_completion_from_order', {
    fact_no: `${source.prefix}-FG`, production_order_id: productionOrderID, production_order_item_id: productionItemID,
    production_wip_batch_id: finished.id, warehouse_id: source.finishedWarehouse.id,
    new_lot_no: `${source.prefix}-FG-LOT`, quantity: '2', idempotency_key: `${source.prefix}:finished`,
  });
  const { production_fact: received } = await post('post_production_fact', { id: draft.id, expected_version: draft.version });
  const balance = () => sourceStock(client, received.lot_id, received.warehouse_id);
  let rework;
  await verify('reworkDraft', async () => {
    ({ production_fact: rework } = await client.rpc('production', 'operational_fact', 'create_production_rework_from_completion', {
      fact_no: `${source.prefix}-RW`, source_completion_fact_id: received.id, reason: NOTE, quantity: '1', idempotency_key: `${source.prefix}:rework`,
    }));
    assert.equal(rework.status, 'DRAFT');
    assert.equal(rework.source_id, received.id);
    assert.equal(balance(), 2);
    return { receiptID: received.id, factID: rework.id, stock: balance() };
  });
  await verify('handover', async () => {
    const before = balance()
    const { production_fact: checked } = await client.rpc('warehouse', 'operational_fact', 'confirm_production_rework_handover', {
      id: rework.id, expected_version: rework.version, warehouse_id: rework.warehouse_id, lot_id: rework.lot_id, counted_quantity: rework.quantity,
    })
    assert.equal(checked.id, rework.id)
    assert.equal(checked.status, 'DRAFT')
    assert.ok(checked.handover_at && checked.handover_by)
    assert.deepEqual(balance(), before)
    rework = checked
    return { factID: rework.id, warehouseID: checked.warehouse_id, lotID: checked.lot_id, stock: before }
  })
  await verify('reworkPost', async () => {
    const { production_fact: posted } = await client.rpc('production', 'operational_fact', 'post_production_fact', { id: rework.id, expected_version: rework.version });
    assert.equal(posted.status, 'POSTED');
    assert.equal(balance(), 1);
    const { production_wip_batches: batches } = await client.rpc('production', 'production_wip', 'get_production_wip', { production_order_id: productionOrderID });
    const replacements = batches.filter(row => row.origin_rework_fact_id === posted.id);
    assert.deepEqual(replacements.map(row => [row.status, Number(row.quantity)]), [['PLANNED', 1]]);
    return { factID: posted.id, lotID: received.lot_id, stock: balance(), replacementID: replacements[0].id };
  });
}

const executors = {
  inventory_approval: inventoryApproval, inventory_reject: inventoryReject, transfer,
  purchase_reject: purchaseReject, purchase_replace: purchaseReplace, outsourcing_reject: outsourcingReject,
  purchase_posting: purchasePosting, production_preparation: productionPreparation, production_return: productionReturn,
};

export async function runFulfillmentCatalog(c) {
  const { client, report, helpers } = c;
  report.catalogFlows = [];
  for (const [caseKey, execute] of Object.entries(executors)) {
    const definition = FULFILLMENT_CATALOG_CASES[caseKey];
    const flow = { key: caseKey, passed: false, browserReadback: [] };
    report.catalogFlows.push(flow);
    const caseStart = client.calls.length;
    const verify = async (name, work, start = client.calls.length) => {
      const key = definition.steps[name];
      assert.ok(key);
      const createProof = () => ({ caseKey, chainKey: definition.chainKey, key, requestIDs: client.calls.slice(start).map((row) => row.requestID) });
      try {
        const readback = await work();
        const proof = createProof();
        assert.ok(proof.requestIDs.length > 0, `${name} has no real request`);
        report.steps.push({ ...proof, passed: true, readback });
        return readback;
      } catch (error) {
        const proof = createProof();
        if (proof.requestIDs.length > 0) {
          report.failedSteps.push({ ...proof, error: helpers.formatError(error) });
        }
        throw error;
      }
    };
    try {
      await execute(c, verify);
      flow.passed = true;
    } catch (error) {
      flow.error = helpers.formatError(error);
      flow.requestIDs = client.calls.slice(caseStart).map((row) => row.requestID);
    }
    process.stdout.write(`[catalog] ${caseKey} ${flow.passed ? 'passed' : 'failed'}\n`);
  }
}
