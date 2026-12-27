import assert from "node:assert/strict";
import test from "node:test";
import { assertSourceOrderEvidence, SOURCE_ORDER_FLOW_KEYS } from "./transaction-source-orders-browser.mjs";
import { RpcErrorCode as CODE } from "../../web/src/common/consts/errorCodes.generated.js";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runIsolatedTransactionBrowser, verifyTransactionRequestLogs } from "./transaction-browser-isolated.mjs";

function completed() {
  const flows = SOURCE_ORDER_FLOW_KEYS.map((key, index) => ({
    key, sourceID: index + 1, authoringSurface: "desktop", ...(key.startsWith("mobile_") ? { mobileAuthoringUnavailable: true } : {}),
    passed: true, draftCAS: true, conflictMessageShownOnce: true, forbiddenUnchanged: true, invalidQuantityUnchanged: true,
    saveRecovered: true, saveKeptBusinessValues: true, submitRecovered: true, replayExact: true, changedIntentRejected: true,
    factsUnchanged: true, frozenAfterSubmit: true, terminalGuard: true, blockResume: true,
    rejectionSettled: true, approvalPermissionDenied: true, reasonRequired: true,
    incompleteCloseBlocked: true, confirmed: true,
    saveFault: { injected: true, backendCode: 0, requestID: `save-${index}` },
    submitFault: { injected: true, backendCode: 0, requestID: `submit-${index}` },
  }));
  const expectedFailures = flows.map((flow, index) => ({ actor: `actor-${index}`, method: `save-${index}`, browser: true, code: CODE.RESOURCE_VERSION_CONFLICT }));
  const browserRPC = expectedFailures.map(entry => ({ role: entry.actor, method: entry.method, code: entry.code, http: 200 }));
  const engineering = ["desktop", "mobile"].map(surface => ({
    surface,
    intake: { orderID: 5, lineID: 8, productID: 9, bomID: 10, approvedBOM: 11, productionID: 12, unlinked: true, engineeringDone: true, planned: { lineID: 8, productID: 9, bomID: 11, quantity: 2 } },
    revision: { orderID: 5, taskID: 33, previous: 1, current: 2, taskStatus: "done" },
    approvalTasks: [
      { actor: "boss", group: "engineering_material_boss_review", taskID: 32, requestID: 1, status: "ready" },
      { actor: "boss", group: "engineering_material_boss_review", taskID: 34, requestID: 2, status: "ready" },
      { actor: "finance", group: "engineering_material_finance_review", taskID: 35, requestID: 2, status: "ready" },
      { actor: "finance", group: "engineering_material_finance_review", taskID: 35, requestID: 2, status: "done" },
    ],
    preparationSurface: "desktop", passed: true, staleSourceRejected: true, permissionDenied: true, rejectReasonRequired: true, rejectedResubmitted: true, revisionFromTask: true, originalPreserved: true, approvalOrdered: true, financeRecovered: true, replayExact: true, changedReviewRejected: true, purchaseSourceVerified: true, factsUnchanged: true, purchaseOrders: 1, financeFault: { injected: true, backendCode: 0, requestID: `finance-${surface}` } }));
  const tables = ["inventory_txns", "inventory_balances", "inventory_lots", "inventory_operations", "inventory_operation_items", "stock_reservations", "purchase_receipts", "purchase_receipt_items", "purchase_returns", "purchase_return_items", "purchase_receipt_adjustments", "purchase_receipt_adjustment_items", "outsourcing_facts", "quality_inspections", "finance_facts", "finance_payments", "finance_allocations", "finance_credit_notes", "production_facts", "production_wip_batches", "production_wip_events", "production_order_operations", "production_packaging_confirmations", "shipments", "shipment_items"];
  const factsBefore = Object.fromEntries(tables.map(table => [table, "frozen"]));
  return { flows, engineering, audit: { singleCancellation: true, exactOrderEvents: 3, orderApprovalReadback: true, unauthorizedReadDenied: true, businessReader: true, historyDetail: true }, pageErrors: [], expectedFailures, browserRPC, unexpectedRPC: [], factsBefore, factsAfter: structuredClone(factsBefore) };
}

test("source-order evidence requires all six real permission, recovery and lifecycle paths", () => {
  assertSourceOrderEvidence(completed());
  for (const flow of completed().flows) {
    for (const field of Object.keys(flow).filter(key => typeof flow[key] === "boolean")) {
      if (flow.key.endsWith("outsourcing") && ["blockResume", "rejectionSettled", "approvalPermissionDenied", "reasonRequired"].includes(field)) continue;
      if (!flow.key.endsWith("outsourcing") && ["incompleteCloseBlocked", "confirmed"].includes(field)) continue;
      const report = completed();
      report.flows.find(entry => entry.key === flow.key)[field] = false;
      assert.throws(() => assertSourceOrderEvidence(report), /true/);
    }
  }
});

test("a missed backend fault, unexpected rejection or duplicate failure cannot be a pass", () => {
  for (const mutate of [
    report => report.flows.pop(),
    report => { report.audit.exactOrderEvents = 4; },
    report => { report.audit.businessReader = false; },
    report => { report.audit.historyDetail = false; },
    report => { report.audit.unauthorizedReadDenied = false; },
    report => { report.flows[0].sourceID = 0; },
    report => { report.flows[0].saveFault.backendCode = CODE.INVALID_PARAM; },
    report => { report.flows[0].submitFault.injected = false; },
    report => { report.flows[0].saveFault.requestID = ""; },
    report => report.pageErrors.push({ message: "unhandled error" }),
    report => report.unexpectedRPC.push({ code: CODE.PERMISSION_DENIED }),
    report => report.expectedFailures.pop(),
    report => report.browserRPC.push({ ...report.browserRPC[0] }),
    report => { report.browserRPC = []; },
    report => { delete report.factsBefore.inventory_txns; },
    report => { report.factsAfter.inventory_balances = "changed"; },
    report => report.engineering.pop(),
    report => { report.flows[1].authoringSurface = 'mobile'; },
    report => { report.flows[1].mobileAuthoringUnavailable = false; },
    report => { report.engineering[1].preparationSurface = 'mobile'; },
    report => { report.engineering[0].rejectedResubmitted = false; },
    report => { report.engineering[1].revisionFromTask = false; },
    report => { report.engineering[1].originalPreserved = false; },
    report => { report.engineering[1].revision.current = 1; },
    report => { report.engineering[0].revision.taskStatus = "ready"; },
    report => { report.engineering[0].intake.unlinked = false; },
    report => { report.engineering[0].intake.planned.bomID = 10; },
    report => { report.engineering[0].intake.planned.lineID = 7; },
    report => { report.engineering[1].approvalTasks[1].requestID = 1; },
    report => { report.engineering[1].approvalTasks[3].taskID = 36; },
    report => { for (const row of report.engineering[1].approvalTasks.slice(2)) delete row.taskID; },
    report => { report.engineering[1].approvalTasks[0].taskID = 0; },
    report => { report.engineering[1].approvalTasks[2].group = "engineering_material_boss_review"; },
    report => { report.engineering[1].purchaseOrders = 2; },
    report => { report.engineering[1].financeFault.backendCode = CODE.INVALID_PARAM; },
  ]) {
    const report = completed();
    mutate(report);
    assert.throws(() => assertSourceOrderEvidence(report));
  }
});

test("source-only scope rejects non-booleans and ambiguous CLI switches before creating resources", async () => {
  await assert.rejects(runIsolatedTransactionBrowser({ sourceOrdersOnly: "false" }), /boolean/);
  const entry = fileURLToPath(new URL("./transaction-browser-isolated.mjs", import.meta.url));
  for (const args of [["--run", "--source-orders", "--source-orders"], ["--run", "--source-orders", "--skip-postgres"], ["--source-orders"]]) {
    assert.throws(() => execFileSync(process.execPath, [entry, ...args], { stdio: "pipe", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }), error => error.status === 1 && /unknown arguments/.test(String(error.stderr)));
  }
});

test("lost source-save, submission and finance responses require their own correlated completion logs", () => {
  const faults = ["save", "submit", "finance"].map(method => ({ method, backendCode: 0, requestID: `${method}-request` }));
  const report = { browserRPC: [], fixtureRPC: [], flows: [{ saveFault: faults[0], submitFault: faults[1] }], engineering: [{ financeFault: faults[2] }] };
  const records = faults.map(fault => ({ msg: "request completed", request_id: fault.requestID, "rpc.method": fault.method, code: 0, rpc_result_code: 0, "trace.id": "a".repeat(32), "span.id": "b".repeat(16), outcome: "success" }));
  const logs = entries => entries.map(entry => JSON.stringify(entry)).join("\n");
  assert.equal(verifyTransactionRequestLogs(report, logs(records)).matched, 3);
  for (const fault of faults) {
    assert.throws(() => verifyTransactionRequestLogs(report, logs(records.filter(record => record.request_id !== fault.requestID))), /one completion log/);
  }
  assert.throws(() => verifyTransactionRequestLogs(report, logs(records.map(record => ({ ...record, outcome: "rejected" })))), /success/);
});
