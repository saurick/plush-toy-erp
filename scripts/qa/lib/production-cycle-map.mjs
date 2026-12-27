import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import path from "node:path";
import { readBoundedPlainFile } from "../../lib/file-digest.mjs";
import { readRepositoryIdentity, repositoryIdentitiesEqual } from "./repository-identity.mjs";
import { DEV_FLOW_STATE_CATALOG as catalog } from "../../../web/src/dev-workbench/config/devFlowStateCatalog.mjs";
import { buildBusinessChainDesignLibrary } from "../../../web/src/dev-workbench/config/devBusinessChainDesign.mjs";
import { buildBusinessScenes, PRODUCTION_SCENE } from "../../../web/src/dev-workbench/config/devBusinessScenes.mjs";
import { CHAIN_AUDIT_BATCH_PATTERN } from "../../../web/src/dev-workbench/config/devBusinessChainAudit.mjs";
import { cycleEvidence } from "../../../web/src/dev-workbench/config/devFlowProposal.mjs";
import { bindCycleStep, productionCycleExamples } from "../../../web/src/dev-workbench/config/devProductionCycleEvidence.mjs";

export function inventoryExamples(scene, library) {
  return productionCycleExamples(scene)
    .filter(({ balance }) => balance !== undefined)
    .map(({ section, row, expected, balance, entries }) => ({
      stage: section.key, node: row.id, roles: library.byId.get(row.id).roles,
      expected, balance, entries,
    }));
}

// Keep the browser's independent ledger assertions. Match the actual requests
// back to the workbench by stage AND action, including the two receipt postings.
export function verifyCycleInventory(report, orderID) {
  const library = buildBusinessChainDesignLibrary(catalog);
  const scenes = buildBusinessScenes(catalog, library);
  const scene = scenes.find(({ key }) => key === PRODUCTION_SCENE);
  const examples = inventoryExamples(scene, library);
  assert.equal(examples.length, 6, "成品库存检查点数量变化，请核对各次收仓和返工");
  const requests = new Map(report.browserRPC.map((call) => [call.requestID, call]));
  assert.equal(requests.size, report.browserRPC.length, "重复的浏览器请求编号");
  const seen = new Set();
  assert.ok(Number.isSafeInteger(orderID) && orderID > 0);
  function requireRequest(step, call) {
    const { requestID, method, code } = call;
    const rpc = requests.get(requestID);
    assert.ok(requestID && !seen.has(requestID) && rpc?.role === step.role &&
      rpc.method === method && rpc.http === 200 && rpc.code === 0 && code === 0, `第 ${step.sequence} 步请求不符`);
    assert.equal(step.orderID, orderID);
    assert.equal(report.steps[step.sequence - 1], step);
    seen.add(requestID);
  }
  const matched = examples.map((example) => {
    const { stage, node, roles, balance, entries } = example;
    const section = scene.sections.find((item) => item.key === stage);
    const candidates = cycleEvidence(report.steps, stage).filter(
      (step) => bindCycleStep(section, step).row?.id === node,
    );
    assert.equal(candidates.length, 1, `${stage} / ${node} 实测动作应恰好一次`);
    const [step] = candidates;
    assert.ok(roles.includes(step.role) && !step.blocked, `${node} 岗位或办理结果不符`);
    const calls = step.operations.filter((call) =>
      bindCycleStep(section, { ...step, operations: [call] }).row?.id === node);
    assert.equal(calls.length, 1, `${node} 需要唯一的办理请求`);
    requireRequest(step, calls[0]);
    const [{ requestID, method }] = calls;
    assert.deepEqual(step.fg, { balance, net: balance, entries }, `${node} 成品结存或流水不符`);
    return { step, check: { ...example, sequence: step.sequence, role: step.role,
      requestID, method, observed: step.fg } };
  });
  const [original, draft, handover, posted, replacement, received] = matched.map(({ step }) => step);
  assert.ok(matched.every(({ step }, i) => step.sequence > (matched[i - 1]?.step.sequence ?? 0)),
    "成品收仓和返工顺序不符");
  const facts = [original.factID, draft.factID, received.factID];
  assert.ok(facts.every((id) => Number.isSafeInteger(id) && id > 0) && new Set(facts).size === 3);
  assert.ok(posted.batchID > 0 && replacement.newBatchID > 0 && replacement.newBatchID !== posted.batchID);
  assert.deepEqual([original.qty, Number(handover.qty), received.qty], [100, 3, 3]);
  assert.ok(handover.handoverBy > 0 && handover.handoverAt > 0);
  assert.equal(draft.sourceReceiptID, original.factID);
  assert.equal(handover.sourceReceiptID, original.factID);
  assert.equal(handover.reworkID, draft.factID);
  assert.equal(posted.reworkID, draft.factID);
  assert.equal(replacement.originReworkID, posted.reworkID);
  assert.equal(replacement.batchID, posted.batchID);
  assert.equal(received.batchID, replacement.newBatchID);
  // 原批与补制批都必须在本批放行后才能登记草稿。不能用事后补检证明入库时已放行。
  for (const receipt of [original, received]) {
    assert.ok(receipt.batchID > 0);
    const batch = report.steps.filter((step) => step.batchID === receipt.batchID);
    const inspections = batch.filter((step) => step.gate);
    assert.deepEqual(inspections.map((step) => step.gate), ["FINISHED_GOODS", "SAMPLING"]);
    const drafts = batch.filter((step) => step.draftID === receipt.factID);
    assert.equal(drafts.length, 1);
    const [creation] = drafts;
    assert.ok(inspections[1].sequence < creation.sequence && creation.sequence < receipt.sequence);
    for (const step of [...inspections, creation]) {
      assert.equal(step.role, step === creation ? "warehouse" : "quality");
      const method = step === creation ? "create_production_completion_from_order" : "pass_quality_inspection";
      const calls = step.operations.filter((call) => call.method === method);
      assert.equal(calls.length, 1);
      requireRequest(step, calls[0]);
      assert.deepEqual(step.fg, receipt === original ? { balance: 0, net: 0, entries: 0 } : posted.fg);
    }
  }
  // 两批数量相加正确仍可能串批。用最终可发量反查各自的收仓记录和原仓交接。
  const { lots, orderID: finalOrder } = report.steps.at(-1);
  assert.equal(finalOrder, orderID);
  assert.ok(handover.warehouseID > 0 && handover.lotID > 0);
  assert.equal(lots.length, 2);
  assert.deepEqual(lots[0], { receiptID: original.factID, lotID: handover.lotID, ready: 97 });
  assert.ok(lots[1].lotID > 0 && lots[1].lotID !== handover.lotID);
  assert.equal(lots[1].receiptID, received.factID);
  assert.equal(lots[1].ready, 3);
  return matched.map(({ check }) => check);
}

// Never reinterpret an old receipt against today's action bindings.
export async function readCycleInventory(root, batch) {
  assert.match(batch, CHAIN_AUDIT_BATCH_PATTERN);
  const dir = path.join(root, "output/qa/production-cycle", batch);
  function read(file, maximumBytes) {
    const full = path.join(dir, file);
    assert.equal(realpathSync(full), full);
    return readBoundedPlainFile(full, { maximumBytes });
  }
  const manifest = JSON.parse(read("lifecycle.json", 1024 * 1024).content);
  assert.ok(manifest.outputDir === dir && manifest.scope === "production-cycle" &&
    manifest.simulatedOnly === true && manifest.status === "passed" && manifest.cleanup?.passed === true &&
    manifest.postgres?.ok === true && manifest.postgres.pass > 0 && manifest.observability?.ok === true &&
    manifest.requestLogs?.credentialsAbsent === true);
  const raw = read("browser/production-cycle/report.json", 4 * 1024 * 1024);
  assert.equal(raw.sha256, manifest.cycleDigest);
  const report = JSON.parse(raw.content);
  const [flow] = report.flows;
  assert.ok(report.runID && report.runID === manifest.runID && report.simulatedOnly === true &&
    report.status === "passed" && report.flows.length === 1 && flow.key === "production_cycle" && flow.passed === true);
  const meta = { batch, runID: report.runID, digest: raw.sha256 };
  if (manifest.currentSourceMatches !== true ||
      !repositoryIdentitiesEqual(manifest.source, manifest.currentSource) ||
      !repositoryIdentitiesEqual(manifest.source, await readRepositoryIdentity(root))) {
    return { ...meta, current: false, checks: [] };
  }
  if (manifest.proposalId) {
    const { readDevTestingOperation, resolveDevTestingOperationStore } = await import("../dev-testing-operation-store.mjs");
    const { readModel, verifyCycle } = await import("../../../web/dev-server/devFlowTrials.mjs");
    const op = readDevTestingOperation(resolveDevTestingOperationStore(root), batch);
    assert.ok(op.id === batch && op.status === "completed" && op.exitCode === 0 &&
      op.proposalId === manifest.proposalId && (await readModel(root, op.proposalId)).current &&
      (await verifyCycle(root, op)).current);
  }
  const checks = verifyCycleInventory(report, flow.productionOrderID);
  assert.deepEqual(report.inventoryChecks, checks);
  return { ...meta, current: true, checks };
}
