import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyCycleInventory } from "./lib/production-cycle-map.mjs";

function run(status, ...args) {
  const file = fileURLToPath(new URL("./business-map.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [file, ...args], { encoding: "utf8" });
  assert.equal(result.status, status, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.readOnly, true);
  assert.equal(data.allowsActionExecution, false);
  return data;
}

function inventoryRun() {
  const steps = [
    [16, "warehouse", "post_production_fact", 100, 1, { factID: 41, batchID: 50, qty: 100 }],
    [18, "production", "create_production_rework_from_completion", 100, 1, { factID: 42, sourceReceiptID: 41 }],
    [19, "warehouse", "confirm_production_rework_handover", 100, 1, { reworkID: 42, sourceReceiptID: 41, handoverBy: 7, handoverAt: 123, warehouseID: 4, lotID: 11, qty: 3 }],
    [19, "production", "post_production_fact", 97, 2, { reworkID: 42, batchID: 51 }],
    [22, "production", "execute_production_exception_process", 97, 2, { originReworkID: 42, batchID: 51, newBatchID: 52 }],
    [21, "warehouse", "post_production_fact", 100, 3, { batchID: 52, factID: 43, qty: 3 }],
  ].map(([row, role, method, balance, entries, data], i) => ({
    orderID: 9, role, rows: [row], fg: { balance, net: balance, entries },
    operations: [{ requestID: `request-${i}`, method, code: 0 }], ...data,
  }));
  const released = (receipt, balance, entries) => [
    ["quality", "pass_quality_inspection", { gate: "FINISHED_GOODS" }],
    ["quality", "pass_quality_inspection", { gate: "SAMPLING" }],
    ["warehouse", "create_production_completion_from_order", { draftID: receipt.factID }],
  ].map(([role, method, data], i) => ({
    role, orderID: 9, batchID: receipt.batchID, rows: [receipt.batchID === 50 ? 17 : 20],
    fg: { balance, net: balance, entries }, ...data,
    operations: [{ requestID: `release-${receipt.factID}-${i}`, method, code: 0 }],
  }));
  steps.splice(5, 0, ...released(steps[5], 97, 2));
  steps.unshift(...released(steps[0], 0, 0));
  const browserRPC = steps.map(({ role, operations }) => ({ ...operations[0], role, http: 200 }));
  steps.push({ orderID: 9, role: "warehouse", rows: [23], operations: [],
    lots: [{ receiptID: 41, lotID: 11, ready: 97 }, { receiptID: 43, lotID: 12, ready: 3 }] });
  steps.forEach((step, index) => { step.sequence = index + 1; });
  return { steps, browserRPC };
}

test("同一节点保留原批和补制批两次引用，预期不能代替实测", () => {
  const checks = verifyCycleInventory(inventoryRun(), 9);
  const result = run(0, "--node", checks[0].node);
  assert.deepEqual(result.inventoryExamples.map((item) => item.stage), ["receive", "rework"]);
  assert.equal(result.inventoryEvidence, undefined);
  assert.equal(checks[0].node, checks.at(-1).node);
  assert.deepEqual(checks.map(({ balance, entries }) => [balance, entries]),
    [[100, 1], [100, 1], [100, 1], [97, 2], [97, 2], [100, 3]]);
  assert.match(checks[2].expected, /仍为 100/u);
  assert.match(checks[3].expected, /扣回一次.*97/u);
  assert(run(1, "--node", checks[0].node, "--cycle", "missing-cycle-batch").error);
  assert(run(2, "--node", checks[0].node, "--cycle", "../bad").error);
  assert(run(2, "--scene", "purchase_to_inventory", "--cycle", "other").error);
});

test("整单库存核对拒绝串单、错批、错岗、跳步、重复扣账与无效请求", () => {
  for (const change of [
    (s) => { s[1].sourceReceiptID++; },
    (s) => { s[2].orderID++; },
    (s) => { s[2].role = "production"; },
    (s) => { s[2].qty = 4; },
    (s) => { s[2].handoverAt = null; },
    (s) => { s[2].fg.balance = 97; },
    (s) => { s[3].reworkID++; },
    (s) => { s[4].fg.entries++; },
    (s) => { s[5].batchID--; },
    (s) => { s[5].factID = s[0].factID; },
    (s) => { s[6].lots[0].lotID++; },
    (s) => { s[6].lots[1].receiptID = s[0].factID; },
    (s) => { s[6].lots[1].lotID = s[6].lots[0].lotID; },
    (s) => { s[6].lots[0].ready--; s[6].lots[1].ready++; },
    (s) => { s[5].rows = [16]; },
    (s) => { s[5].operations[0].requestID = s[0].operations[0].requestID; },
    (s) => { s[3].operations[0].code = 1; },
  ]) {
    const report = inventoryRun();
    change(report.steps.filter((step) => !step.gate && !step.draftID));
    assert.throws(() => verifyCycleInventory(report, 9), assert.AssertionError);
  }
});

test("两批放行各自早于登记，漏检、事后补检、跨批借用和草稿提前入账均失败", () => {
  for (const change of [
    (s) => { s.splice(5, 1); },
    (s) => { s.push(s[6]); },
    (s) => { s.splice(1, 1); },
    (s) => { [s[1], s[2]] = [s[2], s[1]]; },
    (s) => { s.findLast((step) => step.gate).batchID = 50; },
    (s) => { s.findLast((step) => step.draftID).fg.balance = 100; },
  ]) {
    const report = inventoryRun();
    change(report.steps);
    report.steps.forEach((step, index) => { step.sequence = index + 1; });
    assert.throws(() => verifyCycleInventory(report, 9), assert.AssertionError);
  }
});

test("按来源复用动作，读取节点、分支与具名用例。未知动作和跳步不能通过", () => {
  const rules = run(0, "--rules");
  const scene = run(0, "--scene", "production_to_inventory");
  const supply = scene.sections.find((item) => item.key === "short");
  assert.equal(supply.branch.next, "prepare");
  assert.equal(scene.structureHash, rules.structureHash);
  const publish = scene.sections.find((item) => item.key === "release").rows[1];
  assert.deepEqual(publish.mapping.interfaces.map(({ key }) => key), ["production_order.release_production_order"]);
  assert.ok(publish.mapping.rules.some(({ id, tests }) => id === "production-order-readiness" && tests.length));
  assert.deepEqual(supply.rows.at(-1).mapping, scene.sections.find((s) => s.key === "prepare").rows[0].mapping);
  assert.equal(publish.input, "生产订单为“草稿”");
  assert.equal(publish.result, "生产订单为“已发布”");
  assert.equal(rules.connectionRules.length, 9);
  assert(rules.connectionRules.some(({ label }) => label === "并行连接"));
  assert.equal(rules.nodeParadigm.formula, "Node_action = <In, Guard, Exec, Commit, Out>");
  assert.equal(rules.nodeParadigm.carrierInvariant, "V_carrier ∩ Write = ∅");
  assert.equal(run(0, "--find", "node:purchase_task").nodes[0].id, "node:purchase_task");
  assert.equal(rules.nodeParadigm.standardActions, 118);
  assert.deepEqual(rules.nodeParadigm.byKind, { object: 69, action: 87, flow: 129 });
  assert.deepEqual(rules.nodeParadigm.counts, { total: 285, action: 132, carrier: 153 });
  const id = "step:purchase_accepted:posts_fact:purchase_lot";
  assert(run(0, "--find", "材料收仓").nodes.some((row) => row.id === id));
  const detail = run(0, "--node", id).node;
  assert.equal(detail.id, id);
  assert.equal(detail.nodeRole, "action");
  assert.deepEqual(Object.keys(detail.fiveTuple), ["input", "guard", "execution", "commit", "output"]);
  assert.ok(detail.fiveTuple.execution.includes("purchase.post_purchase_receipt"));
  assert.deepEqual(detail.decisionKeys, ["fact.purchase_receipt", "quality.incoming"]);
  const outcome = run(0, "--node", "node:purchase_rejected").node;
  assert.equal(outcome.entryKind, "flow");
  assert.equal(outcome.fiveTuple, null);
  const carrier = run(0, "--node", "node:purchase_receipt").node;
  assert.equal(carrier.entryKind, "object");
  assert.equal(carrier.nodeRole, "carrier");
  assert.equal(carrier.fiveTuple, null);
  assert.deepEqual(carrier.decisionKeys, []);
  const from = "step:purchase_quality:posts_fact:purchase_accepted";
  const to = "step:purchase_lot:creates_fact_draft:purchase_payable_draft";
  const checked = run(0, "--check", from, id, to);
  assert.equal(checked.path.edges.length, 2);
  assert.equal(checked.path.matched, true);
  assert(checked.nodes[1].rules.some((rule) => rule.id === "purchase-inbound"));
  assert.equal(run(1, "--check", from, to).path.matched, false);
  assert.equal(run(1, "--check", id, "missing").path.matched, false);
  assert.equal(run(1, "--check", id, id).path.matched, false);
  assert(run(2, "--node", "missing").error);
  assert(run(2, "--scene", "missing").error);
  assert(run(2, "--run", id).error);
});

test("在会话中比较采购和生产登记参考，保留差异、规则及跳步反例", () => {
  const quality = "step:purchase_quality:posts_fact:purchase_accepted";
  const inbound = "step:purchase_accepted:posts_fact:purchase_lot";
  const payable = "step:purchase_lot:creates_fact_draft:purchase_payable_draft";
  const purchase = run(0, "--compare", "purchase_to_inventory", quality, inbound, payable);
  assert.equal(purchase.reference.stage, "happy_path");
  assert.equal(purchase.comparison.changes[0].after, quality);
  assert(purchase.nodes.find(({ id }) => id === inbound).rules.some(({ id }) => id === "purchase-inbound"));
  assert.equal(run(1, "--compare", "purchase_to_inventory", quality, payable).comparison.check.matched, false);

  const create = "action:wip_batch:posts_fact:production_completion:create";
  const post = "action:wip_batch:posts_fact:production_completion:post";
  const production = run(0, "--compare", "production_to_inventory", create, post);
  assert.equal(production.reference.stage, "receive");
  assert.deepEqual(production.comparison.changes, []);
  assert.match(run(2, "--compare", "production_to_inventory", "missing").comparison.error, /未登记/u);
});

test("动作审计覆盖全部场景，流程派发、系统联动、条件与结果不补造写接口", () => {
  const { audit } = run(0, "--audit");
  assert.deepEqual(audit.problems, []);
  assert.equal(audit.scenes, new Set(audit.rows.map((row) => row.scene)).size);
  assert.equal(audit.occurrences, audit.rows.length);
  assert.equal(audit.rows.length, new Set(audit.rows.map((row) => JSON.stringify([row.scene, row.stage, row.at]))).size);
  assert.equal(audit.withInterface, audit.rows.filter(({ interfaces }) => interfaces.length).length);
  for (const kind of ["流程派发", "系统联动", "条件核对", "结果读回"]) {
    assert.ok(audit.counts[kind] > 0);
    assert.ok(audit.rows.filter((row) => row.kind === kind).every((row) => !row.interfaces.length));
  }
  const root = audit.rows.find((row) => row.at === "step:released_production_order:posts_fact:wip_batch");
  assert.equal(root.kind, "系统联动");
  assert.deepEqual(root.interfaces, []);
  assert.equal(run(2, "--audit", "other").allowsActionExecution, false);
});

test("ERP 对应关系检验绑定方向、分发源码和存储", () => {
  const { parity } = run(0, "--erp-parity");
  assert.deepEqual(parity.problems, []);
  assert.equal(parity.formulasVerified, 35);
  assert.equal(parity.formulasTotal, 35);
  assert.equal(parity.forbiddenDerivations, 6);
  assert.equal(parity.nodes, 285);
  assert.equal(parity.actions, 132);
  assert.equal(parity.standardActionsMapped, 118);
  assert.equal(parity.rpcVerified, parity.rpcTotal);
  assert.equal(parity.permissionsVerified, parity.permissionsTotal);
  assert.ok(parity.reverse["purchase.post_purchase_receipt"].includes("step:purchase_accepted:posts_fact:purchase_lot"));
  assert.equal(parity.goSources["InventoryUsecase.PostPurchaseReceiptForAccess"], "server/internal/biz/purchase_receipt_access.go");
  run(2, "--erp-parity", "unknown");
});
