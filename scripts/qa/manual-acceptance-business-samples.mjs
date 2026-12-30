import { assertCostCoverage } from "./manual-acceptance-fact-report-contract.mjs";
import assert from "node:assert/strict";
import { manualAcceptanceBusinessNo } from "./manual-acceptance-source-driven-facts.mjs";
import { multiplyNumeric20Scale6Values, numeric20Scale6TextFromUnits, numeric20Scale6Units } from "../../web/src/erp/utils/numeric20Scale6.mjs";

const number = (plan, code, sequence) => manualAcceptanceBusinessNo({ dataVersion: plan.dataVersion, code, sequence });
const plus = (value, units) => numeric20Scale6TextFromUnits(String(BigInt(numeric20Scale6Units(value)) + units));

// 仓库读回会隐藏金额。财务单独核对同一批入库行，避免把缺价带到领料与成本核对。
export async function verifyPostedReceiptPrices(rpc, receipt) {
  const { purchase_receipt: priced } = await rpc({
    actor: "finance", domain: "purchase", method: "get_purchase_receipt", params: { id: receipt.id },
  });
  assert.equal(priced.id, receipt.id);
  assert.equal(priced.receipt_no, receipt.receipt_no);
  assert.equal(priced.status, "POSTED");
  const lines = new Map(priced.items.map((row) => [row.id, row]));
  assert.ok(receipt.items.length && lines.size === receipt.items.length);
  for (const item of receipt.items) {
    const line = lines.get(item.id);
    const label = receipt.receipt_no + " 入库行 " + item.id;
    assert.ok(line?.posted && line.purchase_order_item_id === item.purchase_order_item_id, label);
    assert.equal(line.quantity, item.quantity, label);
    const price = numeric20Scale6Units(line.unit_price);
    assert.ok(price && BigInt(price) > 0n && !line.price_confirmed_later, label + " 缺少原始单价");
    const amount = multiplyNumeric20Scale6Values(line.quantity, line.unit_price, 6);
    assert.ok(amount && numeric20Scale6Units(line.amount) === numeric20Scale6Units(amount), label + " 金额不符");
  }
}

export async function deliveryChanges({ rpc, plan, apply }) {
  const changes = [];
  const used = new Set();
  for (const { salesOrder, item } of plan.productionCandidates) {
    if (used.has(item.id)) continue;
    used.add(item.id);
    const source = { sales_order_id: salesOrder.id, sales_order_item_id: item.id };
    const call = (actor, method, params = {}) => rpc({ actor, domain: "sales_order", method, params: { ...source, ...params } });
    const read = () => call("sales", "list_delivery_changes");
    const index = changes.length;
    const customer_evidence = salesOrder.orderNo + " 客户交期确认函 " + (index + 1);
    const new_delivery_date = new Date(Date.parse(plan.anchorDate) + (41 + index) * 86400000).toISOString().slice(0, 10);
    let { line, changes: rows } = await read();
    assert.equal(line.id, item.id);
    assert.equal(line.sales_order_id, salesOrder.id);
    let change = rows.find((row) => row.customer_evidence === customer_evidence);
    if (!change && apply) {
      assert.ok(line.delivery_change_can_request && !rows.length, "交期申请来源已变化");
      ({ change, line } = await call("sales", "request_delivery_change", {
        expected_current_date: line.current_delivery_date, expected_remaining_quantity: line.unshipped_quantity,
        new_delivery_date, customer_evidence, reason: "按客户要求调整余量交期",
        request_key: plan.runId + ":delivery:" + item.id,
      }));
    }
    assert.equal(change?.new_delivery_date, new_delivery_date);
    const target = index ? "confirmed" : "pending";
    if (apply && target === "confirmed" && change.status === "pending") {
      assert.equal(line.delivery_change_outcome, target);
      await call("boss", "confirm_delivery_change", {
        change_id: change.id, expected_remaining_quantity: line.unshipped_quantity, expected_outcome: target,
      });
    }
    const saved = (await read()).changes.find((row) => row.id === change.id);
    assert.equal(saved.status, target);
    if (index) assert.ok(saved.reviewed_by && saved.requested_by !== saved.reviewed_by);
    changes.push({ id: saved.id, ...source, status: target });
    if (changes.length === 3) break;
  }
  assert.equal(changes.length, 3);
  return changes;
}

export async function invoiceChecks({ rpc, purchase, apply }) {
  const checks = [];
  const kinds = ["matched", "quantity", "price", "amount"];
  // 保留前两张给独立可视化演练。后续退调使用另一组入库行。
  for (const [index, receipt] of purchase.purchaseReceipts.slice(2, 6).entries()) {
    assert.equal(receipt.status, "POSTED");
    const kind = kinds[index];
    const call = (method, params) => rpc({ actor: "finance", domain: "purchase", method, params: { receipt_id: receipt.id, ...params } });
    const read = () => call("get_purchase_invoice_check");
    const before = await read();
    assert.equal(before.receipt_no, receipt.receipt_no);
    assert.ok(before.lines.length);
    const invoice_no = "FP-" + receipt.receipt_no;
    const items = before.lines.map((line, i) => {
      assert.ok(line.receipt_price != null && Number(line.received) > 0);
      const quantity = !i && kind === "quantity" ? plus(line.received, 1000000n) : line.received;
      const unit_price = !i && kind === "price" ? plus(line.receipt_price, 100000n) : line.receipt_price;
      const amount = multiplyNumeric20Scale6Values(quantity, unit_price, 6);
      return { invoice_no, receipt_item_id: line.receipt_item_id, unit_price, quantity,
        amount: plus(amount, !i && kind === "amount" ? 10000n : 0n) };
    });
    if (before.revision === 0 && apply) {
      await call("save_purchase_invoice_check", {
        invoice_supplier: before.supplier_name, invoice_currency: before.currency, items,
        expected_revision: 0, idempotency_key: "invoice-check:" + receipt.receipt_no,
      });
    }
    const saved = await read();
    assert.equal(saved.revision, 1);
    const byLine = (a, b) => a.receipt_item_id - b.receipt_item_id;
    assert.deepEqual(saved.items.sort(byLine), items.sort(byLine));
    const differences = [...saved.differences, ...saved.lines.flatMap((row) => row.differences)];
    const expected = { quantity: "开票量与净入库量", price: "发票与入库单价", amount: "票面数量、单价与金额" };
    if (index) assert.ok(differences.some((text) => text.includes(expected[kind])), kind);
    else assert.equal(differences.length, 0);
    checks.push({ receiptId: receipt.id, kind, differences: differences.length });
  }
  assert.equal(checks.length, 4);
  return checks;
}

export async function costReviews({ rpc, plan, orders, apply }) {
  const reviews = [];
  for (const [index, order] of orders.entries()) {
    assert.ok(order.released_at > 0);
    const period = new Date((order.released_at + 8 * 3600) * 1000).toISOString().slice(0, 7);
    const query = { production_order_id: order.id, period };
    const call = async (method, params = {}) => {
      const data = await rpc({ actor: "finance", domain: "production_order", method, params: { ...query, ...params } });
      for (const row of data.reviews) {
        assert.equal(row.order_no, order.order_no);
        assert.equal(row.production_order_id, order.id);
        assert.equal(row.period, period);
      }
      return data.reviews;
    };
    const history = () => call("list_production_cost_reviews");
    const prior = await history();
    const [source] = await call("get_production_cost_basis", { input: {} });
    assert.equal(source.revision, prior[0]?.revision ?? 0);
    assert.ok(source.rows.length && source.products.length === 1);
    assert.ok(source.rows.every((row) => row.price != null), order.order_no + " 缺入库价");
    const partial = index === orders.length - 1;
    assert.equal(source.products[0].quantity, partial ? "2" : "3");
    const input = {
      labor: String(36 + index), labor_source: "车间计件工资核对表",
      overhead: index === 3 ? "" : "12", overhead_source: "车间工时分摊表",
      closing: partial ? "16" : "0", closing_source: "月末在制盘点表",
      plan: "50", plan_source: "工单计划成本表", allocation: {}, allocation_source: "", notes: {},
      materials: Object.fromEntries(source.rows.map((row) => [row.key, {
        remaining: "0", scrap: "", rework: "", reason: "", price: "", price_source: "", estimate: false,
      }])),
    };
    const [preview] = await call("get_production_cost_basis", { input });
    assert.equal(preview.basis, source.basis);
    if (!prior.length && apply) {
      await call("save_production_cost_review", {
        input, basis: preview.basis, expected_revision: 0, idempotency_key: plan.runId + ":cost:" + period + ":" + order.id,
      });
    }
    const saved = await history();
    assert.equal(saved.length, 1);
    const [row] = saved;
    assert.ok(row.revision === 1 && row.saved_at && row.actor && row.cursor);
    assert.deepEqual(row.input, input);
    for (const field of ["total", "finished", "material", "variance", "outsourced", "problems", "rows", "products"]) {
      assert.deepEqual(row[field], preview[field], order.order_no + "." + field);
    }
    reviews.push({ ...query, order_no: order.order_no, revision: row.revision, cursor: row.cursor,
      closing: input.closing, outsourced: row.outsourced, variance: row.variance, problems: row.problems.length });
  }
  assertCostCoverage(reviews);
  return reviews;
}

async function findOne(call, method, list, key, keyword) {
  const data = await call(method, { keyword, limit: 100, offset: 0 });
  assert.ok(data.total <= data[list].length, method + " truncated");
  const rows = data[list].filter((row) => row[key] === keyword);
  assert.ok(rows.length <= 1, keyword);
  return rows[0];
}

// 使用未参与采购退调和预付款分摊的收货单。先形成应付，再调减、调回，各自留存来源。
export async function sourceAdjustments({ rpc, plan, purchase, apply }) {
  const receipt = purchase.purchaseReceipts.filter((row) => row.status === "POSTED").at(-2);
  const line = receipt.items[0];
  assert.ok(line.lot_id);
  const finance = (method, params) => rpc({ actor: "finance", domain: "operational_fact", method, params });
  const stock = (method, params) => rpc({ actor: "admin", domain: "purchase", method, params });
  const fact_no = number(plan, "CGYF", 861);
  let payable = await findOne(finance, "list_finance_facts", "finance_facts", "fact_no", fact_no);
  if (!payable && apply) payable = (await finance("create_payable_from_purchase_receipt", {
    fact_no, purchase_receipt_id: receipt.id, note: "按收货单核对应付", idempotency_key: plan.runId + ":" + fact_no,
  })).finance_fact;
  assert.equal(payable?.source_id, receipt.id);
  assert.equal(payable.source_type, "PURCHASE_RECEIPT");
  if (apply && payable.status === "DRAFT") await finance("post_finance_fact", { id: payable.id, expected_version: payable.version });
  payable = (await finance("get_finance_fact", { id: payable.id })).finance_fact;
  assert.equal(payable.status, "POSTED");
  const notes = [];
  for (const [index, direction] of ["DECREASE", "INCREASE"].entries()) {
    const adjustment_no = number(plan, "TZ", 861 + index);
    const adjust_type = "QUANTITY_" + direction;
    const reason = index ? "复点找到暂存物料，补回一单位" : "首次复点少一单位";
    let adjustment = await findOne(stock, "list_purchase_receipt_adjustments", "purchase_receipt_adjustments", "adjustment_no", adjustment_no);
    if (!adjustment && apply) adjustment = (await stock("create_purchase_receipt_adjustment_from_receipt", {
      adjustment_no, purchase_receipt_id: receipt.id, adjusted_at: plan.anchorDate, reason,
      items: [{ purchase_receipt_item_id: line.id, adjust_type, quantity: "1" }],
      idempotency_key: plan.runId + ":" + adjustment_no,
    })).purchase_receipt_adjustment;
    assert.equal(adjustment?.purchase_receipt_id, receipt.id);
    assert.equal(adjustment.items.length, 1);
    assert.equal(adjustment.items[0].purchase_receipt_item_id, line.id);
    assert.equal(adjustment.items[0].adjust_type, adjust_type);
    assert.equal(adjustment.items[0].quantity, "1");
    if (apply && adjustment.status === "DRAFT") {
      adjustment = (await stock("post_purchase_receipt_adjustment", { id: adjustment.id })).purchase_receipt_adjustment;
    }
    assert.equal(adjustment.status, "POSTED");
    const credit_note_no = number(plan, "YS", 861 + index);
    const read = () => findOne(finance, "list_finance_credit_notes", "credit_notes", "credit_note_no", credit_note_no);
    let note = await read();
    if (!note && apply) {
      await finance("create_finance_source_adjustment", {
        credit_note_no, source_type: "PURCHASE_RECEIPT_ADJUSTMENT", source_id: adjustment.id,
        reason, idempotency_key: plan.runId + ":" + credit_note_no,
      });
      note = await read();
    }
    assert.equal(note?.finance_fact_id, payable.id);
    assert.equal(note.source_type, "PURCHASE_RECEIPT_ADJUSTMENT");
    assert.equal(note.source_id, adjustment.id);
    assert.equal(note.balance_direction, direction);
    assert.equal(note.status, "POSTED");
    notes.push(note);
  }
  return notes;
}

export async function planAdjustment({ rpc, plan, sourceReport, purchase, order, apply }) {
  const production_order_id = order.id;
  const pmc = (method, params = {}) => rpc({ actor: "pmc", domain: "production_order", method, params: { production_order_id, ...params } });
  const read = () => pmc("get_production_order");
  let data = await read();
  const [item] = data.production_order_items;
  const adjust = (key, params) => pmc("adjust_production_order_plan", {
    production_order_item_id: item.id, expected_version: data.production_order.version,
    idempotency_key: plan.runId + ":plan:" + order.id + ":" + key, ...params,
  });
  const materials = sourceReport.referenceRecords.materials;
  const needs = data.production_material_requirements;
  const used = new Set(needs.map((row) => row.original_material_id || row.material_id));
  let replacement;
  const need = needs.find((row) => {
    const original = materials.find((entry) => entry.id === (row.original_material_id || row.material_id));
    replacement = materials.find((entry) => !used.has(entry.id) && entry.unitId === row.unit_id &&
      original?.stockCategory && entry.stockCategory === original.stockCategory);
    return Boolean(replacement);
  });
  assert.ok(need && replacement, "缺少同分类同单位替料");
  if (apply && item.planned_quantity === "1" && !need.original_material_id) {
    await adjust("replace", { planned_quantity: "4", material_requirement_id: need.id,
      replacement_material_id: replacement.id, reason: "增加备品，改用同规格备用材料" });
    data = await read();
  }
  assert.equal(data.production_order_items[0].planned_quantity, "4");
  const revised = data.production_material_requirements.find((row) => row.id === need.id);
  assert.ok(revised.original_material_id && data.production_material_requirements.some((row) => row.original_planned_quantity));
  assert.equal(revised.material_id, replacement.id);
  // 领用另一项原料，使后续改量进入正式在制复核。
  const issueLine = data.production_material_requirements.find((row) =>
    row.id !== need.id && purchase.materialStock.has(row.material_id + ":" + row.unit_id));
  assert.ok(issueLine, "缺少在制用料");
  const stock = purchase.materialStock.get(issueLine.material_id + ":" + issueLine.unit_id);
  const warehouse = (method, params) => rpc({ actor: "warehouse", domain: "operational_fact", method, params });
  const fact_no = number(plan, "LL", 861);
  let issue = await findOne(warehouse, "list_production_facts", "production_facts", "fact_no", fact_no);
  if (!issue && apply) issue = (await warehouse("create_production_material_issue_from_order", {
    production_order_id, production_order_item_id: item.id, production_order_material_requirement_id: issueLine.id,
    fact_no, warehouse_id: stock.warehouseId, lot_id: stock.lotId, quantity: issueLine.planned_quantity,
    idempotency_key: plan.runId + ":" + fact_no, note: "备品追加前首批领料",
  })).production_fact;
  assert.equal(issue?.source_id, production_order_id);
  assert.equal(issue.source_line_id, issueLine.id);
  assert.equal(issue.lot_id, stock.lotId);
  if (apply && issue.status === "DRAFT") {
    issue = (await warehouse("post_production_fact", { id: issue.id, expected_version: issue.version })).production_fact;
  }
  assert.equal(issue.status, "POSTED");
  data = await read();
  if (apply && !data.production_order.plan_review) {
    await adjust("submit", { review_action: "submit", planned_quantity: "5", reason: "领料后追加一件备品，申请复核余量" });
    data = await read();
  }
  const review = data.production_order.plan_review;
  assert.equal(review?.item_id, item.id);
  assert.equal(review.target_quantity, "5");
  assert.ok(!review.decision);
  return { production_order_id, material_requirement_id: need.id, replacement_material_id: replacement.id, issue_id: issue.id };
}
