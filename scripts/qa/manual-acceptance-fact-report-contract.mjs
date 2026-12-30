import assert from "node:assert/strict";
export const MANUAL_ACCEPTANCE_OUTSOURCING_RETURN_COUNT = 45;
export const MANUAL_ACCEPTANCE_QUALITY_CORRECTION_STATUSES = Object.freeze(
  Array.from({ length: 3 }, () => ["SUBMITTED", "PASSED", "REJECTED"]).flat(),
);

export function evaluateManualAcceptancePurchaseQualityCoverage(referenceRecords) {
  const receipts = array(referenceRecords?.purchaseReceipts);
  const byReceipt = new Map(receipts.map((row) => [row.id, row]));
  const incoming = array(referenceRecords?.qualityInspections).filter(
    (row) => row.inspection_type === "INCOMING" && row.source_type === "PURCHASE_RECEIPT",
  );
  const linked = incoming.filter((row) => {
    const receipt = byReceipt.get(row.source_id);
    return receipt && row.purchase_receipt_id === receipt.id && row.source_no === receipt.receipt_no &&
      receipt.items?.some((item) => item.id === row.purchase_receipt_item_id);
  });
  const byInspection = new Map(linked.map((row) => [row.id, row]));
  const children = linked.filter((row) => row.correction_of_inspection_id > 0);
  const paired = children.filter((row) => {
    const original = byInspection.get(row.correction_of_inspection_id);
    return original?.corrected_inspection_id === row.id && original.superseded_at > 0 &&
      original.status === "PASSED" && original.result === "PASS" && !row.superseded_at &&
      original.purchase_receipt_id === row.purchase_receipt_id &&
      original.purchase_receipt_item_id === row.purchase_receipt_item_id;
  });
  const actualStatuses = paired.map((row) => row.status).sort();
  const expectedStatuses = [...MANUAL_ACCEPTANCE_QUALITY_CORRECTION_STATUSES].sort();
  return {
    purchaseReceipts: byReceipt.size,
    qualityInspections: byInspection.size,
    qualityCorrections: paired.length,
    sourcesMatch: receipts.length === byReceipt.size && incoming.length === linked.length && linked.length === byInspection.size,
    lifecycleCovered: ["DRAFT", "POSTED", "CANCELLED"].every((state) => receipts.some((row) => row.status === state)) &&
      ["DRAFT", "SUBMITTED", "PASSED", "REJECTED", "CANCELLED"].every((state) => linked.some((row) => row.status === state)),
    correctionsCovered: children.length === paired.length &&
      linked.filter((row) => row.corrected_inspection_id > 0 || row.superseded_at > 0).length === paired.length &&
      new Set(paired.map((row) => row.purchase_receipt_id)).size === expectedStatuses.length &&
      JSON.stringify(actualStatuses) === JSON.stringify(expectedStatuses),
  };
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function numberField(record, ...keys) {
  for (const key of keys) {
    if (record?.[key] != null) return Number(record[key]);
  }
  return Number.NaN;
}

function textField(record, ...keys) {
  for (const key of keys) {
    if (record?.[key] != null) return String(record[key]).trim();
  }
  return "";
}

export function evaluateManualAcceptanceOutsourcingInventoryCoverage(
  referenceRecords,
) {
  const outsourcingReturns = array(referenceRecords?.outsourcingFacts).filter(
    (item) =>
      textField(item, "fact_type", "factType").toUpperCase() ===
      "RETURN_RECEIPT",
  );
  const returnFactIDs = outsourcingReturns.map((item) => Number(item?.id));
  const returnFactNos = outsourcingReturns.map((item) =>
    textField(item, "fact_no", "factNo"),
  );
  const returnLotIDs = outsourcingReturns.map((item) =>
    numberField(item, "lot_id", "lotID", "lotId"),
  );
  const lotIDs = new Set(
    array(referenceRecords?.inventoryLots).map((item) => Number(item?.id)),
  );
  const balanceCountByLot = new Map();
  for (const balance of array(referenceRecords?.inventoryBalances)) {
    const lotID = numberField(balance, "lot_id", "lotID", "lotId");
    if (Number(balance?.quantity) > 0) {
      balanceCountByLot.set(lotID, (balanceCountByLot.get(lotID) || 0) + 1);
    }
  }
  const inventoryTxns = array(referenceRecords?.inventoryTxns);
  const validReturnLotIDs = returnLotIDs.filter(
    (lotID) => Number.isSafeInteger(lotID) && lotID > 0,
  );
  const uniqueReturnLotIDs = new Set(validReturnLotIDs);
  const coveredLotCount = [...uniqueReturnLotIDs].filter((lotID) =>
    lotIDs.has(lotID),
  ).length;
  const exactlyOneBalanceCount = [...uniqueReturnLotIDs].filter(
    (lotID) => balanceCountByLot.get(lotID) === 1,
  ).length;
  const matchedInboundTxnLots = outsourcingReturns.filter((returnFact) => {
    const factID = Number(returnFact?.id);
    const lotID = numberField(returnFact, "lot_id", "lotID", "lotId");
    const matches = inventoryTxns.filter(
      (txn) =>
        numberField(txn, "lot_id", "lotID", "lotId") === lotID &&
        textField(txn, "source_type", "sourceType").toUpperCase() ===
          "OUTSOURCING_FACT" &&
        numberField(txn, "source_id", "sourceID", "sourceId") === factID &&
        numberField(
          txn,
          "source_line_id",
          "sourceLineID",
          "sourceLineId",
        ) === factID &&
        textField(txn, "txn_type", "txnType").toUpperCase() === "IN" &&
        Number(txn?.direction) === 1 &&
        Number(txn?.quantity) > 0,
    );
    return matches.length === 1;
  }).length;
  const exactReturnFacts =
    outsourcingReturns.length ===
      MANUAL_ACCEPTANCE_OUTSOURCING_RETURN_COUNT &&
    returnFactIDs.every(
      (id) => Number.isSafeInteger(id) && id > 0,
    ) &&
    new Set(returnFactIDs).size === outsourcingReturns.length &&
    returnFactNos.every(Boolean) &&
    new Set(returnFactNos).size === outsourcingReturns.length &&
    outsourcingReturns.every(
      (item) => textField(item, "status").toUpperCase() === "POSTED",
    );
  const exactReturnLots =
    validReturnLotIDs.length === outsourcingReturns.length &&
    uniqueReturnLotIDs.size === MANUAL_ACCEPTANCE_OUTSOURCING_RETURN_COUNT;
  const complete =
    exactReturnFacts &&
    exactReturnLots &&
    coveredLotCount === MANUAL_ACCEPTANCE_OUTSOURCING_RETURN_COUNT &&
    exactlyOneBalanceCount === MANUAL_ACCEPTANCE_OUTSOURCING_RETURN_COUNT &&
    matchedInboundTxnLots === MANUAL_ACCEPTANCE_OUTSOURCING_RETURN_COUNT;
  return {
    expectedReturnFacts: MANUAL_ACCEPTANCE_OUTSOURCING_RETURN_COUNT,
    returnFacts: outsourcingReturns.length,
    uniqueReturnLots: uniqueReturnLotIDs.size,
    coveredLots: coveredLotCount,
    exactlyOneBalanceLots: exactlyOneBalanceCount,
    matchedInboundTxnLots,
    complete,
  };
}

export function manualAcceptanceOutsourcingInventoryCoverageIsComplete(
  report,
) {
  const coverage = evaluateManualAcceptanceOutsourcingInventoryCoverage(
    report?.referenceRecords,
  );
  const declared = report?.summary?.outsourcingReturnInventoryCoverage;
  const coverageMatches =
    declared != null &&
    typeof declared === "object" &&
    !Array.isArray(declared) &&
    Object.keys(declared).length === Object.keys(coverage).length &&
    Object.entries(coverage).every(
      ([key, value]) => declared[key] === value,
    );
  return (
    coverage.complete === true &&
    coverageMatches &&
    Number(report?.summary?.businessDashboardInventoryTotal) ===
      array(report?.referenceRecords?.inventoryBalances).length
  );
}

export const COST_REVIEW_RUN_OFFSETS = Object.freeze([0, 10, 11, 42, 43, 44]);

export function assertCostCoverage(reviews) {
  assert.ok(Array.isArray(reviews) && reviews.length === COST_REVIEW_RUN_OFFSETS.length && new Set(reviews.map((r) => r.production_order_id)).size === reviews.length);
  assert.ok(reviews.every((r) => r.production_order_id > 0 && r.cursor > 0 && r.revision === 1 && /^\d{4}-\d{2}$/u.test(r.period)));
  assert.ok(reviews.some((r) => r.problems === 0 && Number(r.closing) > 0));
  assert.ok(reviews.some((r) => r.problems === 0 && r.closing === "0" && r.variance != null && Number(r.outsourced) > 0));
  assert.ok(reviews.some((r) => r.problems > 0));
}
