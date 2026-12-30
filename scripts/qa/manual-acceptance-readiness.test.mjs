import { MANUAL_ACCEPTANCE_PAYMENT_SCENARIOS } from "./manual-acceptance-finance-scenarios.mjs";
import assert from "node:assert/strict";
import {
  cashPaymentReferences,
  wipExceptionReferences,
} from "./test-fixtures/manual-acceptance-state-samples.mjs";
import test from "node:test";
import { exceptionChainFixture } from "./test-fixtures/manual-acceptance-exception-chains.mjs";

import {
  progressFixtureRow,
  progressFixtureData,
} from "../../web/scripts/style-l1/businessProgressFixtures.mjs";
import { MANUAL_ACCEPTANCE_ROLE_TASK_SCENARIOS } from "./manual-acceptance-catalog.mjs";
import { evaluateManualAcceptanceOutsourcingInventoryCoverage } from "./manual-acceptance-fact-report-contract.mjs";
import { inspectFinanceFieldContract } from "./manual-acceptance-finance-field-contract.mjs";
import {
  buildManualAcceptanceReadinessPlan,
  dailyTaskExpectation,
  evaluateBusinessDashboardProjection,
  evaluateManualAcceptanceDataset,
  MANUAL_ACCEPTANCE_ACCOUNT_STATE_EXPECTATIONS,
  parseManualAcceptanceReadinessArgs,
  renderManualAcceptanceReadinessMarkdown,
  runManualAcceptanceReadinessCli,
  verifyManualAcceptanceReadiness,
} from "./manual-acceptance-readiness.mjs";
import {
  MANUAL_ACCEPTANCE_GENERATOR_STAGE_KEYS,
  assertManualAcceptancePageDataContract,
  buildManualAcceptancePageDataContract,
} from "./manual-acceptance-page-data-contract.mjs";
import {
  TASK_CATALOG_SCENARIO_DIGEST,
  TASK_GROUP_BY_ROLE,
  TASK_PROFILE_ACCEPTANCE_SNAPSHOT,
  TASK_PROFILE_LONG_LIVED_WORKBENCH,
  TASK_VISIBLE_CODE_PREFIX_BY_ROLE,
  LONG_LIVED_WORKBENCH_TASK_COPY_REVISION,
  LONG_LIVED_WORKBENCH_VISIBLE_CODE_PREFIX_BY_ROLE,
  buildManualAcceptanceTaskDataPlan,
  manualAcceptanceTaskBatchIdentity,
} from "./manual-acceptance-task-data.mjs";
import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
  CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
  CUSTOMER_TRIAL_133_CONFIG_REVISION,
  CUSTOMER_TRIAL_133_DATABASE,
  CUSTOMER_TRIAL_133_TARGET,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
  SCENARIO_DEMO_TARGET,
  manualAcceptanceTargetConfirmation,
} from "./manual-acceptance-target-policy.mjs";
import { runtimeIdentityResponse } from "./test-fixtures/runtime-identity.mjs";

const LOCAL_BACKEND_URL = "http://127.0.0.1:8310";
const LOCAL_DATABASE_NAME = "plush_erp_acceptance_local_fixture_dev";

function localTargetConfirmation() {
  return manualAcceptanceTargetConfirmation({
    target: "local-dev",
    backendURL: LOCAL_BACKEND_URL,
    databaseName: LOCAL_DATABASE_NAME,
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  });
}

function localVerificationOptions(overrides = {}) {
  return {
    backendURL: LOCAL_BACKEND_URL,
    databaseName: LOCAL_DATABASE_NAME,
    targetConfirmation: localTargetConfirmation(),
    ...overrides,
  };
}

function localVerifyArgs(...extra) {
  return [
    "--verify",
    "--backend-url",
    LOCAL_BACKEND_URL,
    "--database-name",
    LOCAL_DATABASE_NAME,
    ...extra,
  ];
}

function sourceReport(overrides = {}) {
  const target = overrides.target || "local-dev";
  const backendURL = overrides.backendURL || LOCAL_BACKEND_URL;
  const databaseName =
    overrides.databaseName ||
    (target === CUSTOMER_TRIAL_133_TARGET
      ? CUSTOMER_TRIAL_133_DATABASE
      : LOCAL_DATABASE_NAME);
  return {
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    target,
    backendURL,
    databaseName,
    semanticDigest: "source-semantic-digest-v1",
    prefix: "YS5",
    referenceRecords: {
      bomVersions: Array.from({ length: overrides.scale?.bomVersions || 45 }, (_, index) => ({
        id: 200_001 + index,
        productId: 300_001 + Math.floor(index / 3),
        version: `V${index % 3 + 1}`,
        status: ["DRAFT", "ACTIVE", "ARCHIVED"][index % 3],
      })),
      salesOrders: Array.from({ length: 11 }, (_, index) => ({
        id: index + 1,
        orderNo: `YS5-SO-${index + 1}`,
      })),
    },
    runtime: {
      environment: "local",
      customerKey: "yoyoosun",
      configRevision: LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
      configProductVersion: LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION,
      configApplyPurpose: LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE,
      source: "active_customer_config_revision",
    },
    scale: {
      customers: 60,
      suppliers: 60,
      materials: 80,
      products: 20,
      skusPerProduct: 3,
      processes: 30,
      salesOrders: 45,
      purchaseOrders: 45,
      outsourcingOrders: 45,
      bomVersions: 45,
      ...(overrides.scale || {}),
    },
    ...Object.fromEntries(
      Object.entries(overrides).filter(([key]) => key !== "scale"),
    ),
  };
}

function currentBatchProgressData() {
  const rows = Array.from({ length: 45 }, (_, index) => ({
    ...progressFixtureRow(index),
    order_no: `YS5-SO-${index + 1}`,
  }));
  return {
    ...progressFixtureData({ scope: "all", limit: 100 }),
    rows,
    total: 45,
    counts: {
      total: 45,
      overdue: 1,
      due_soon: 1,
      blocked: 1,
      undated: 1,
      unlinked: 0,
    },
  };
}

function referenceRecords(count, options) {
  const {
    idBase,
    numberKey,
    numberPrefix,
    statuses = [],
    secondaryKey,
    secondaryValues = [],
    sourceType,
  } = options;
  return Array.from({ length: count }, (_, index) => ({
    id: idBase + index,
    ...(numberKey
      ? { [numberKey]: `${numberPrefix}-${String(index + 1).padStart(3, "0")}` }
      : {}),
    ...(statuses.length > 0
      ? { status: statuses[index % statuses.length] }
      : {}),
    ...(secondaryKey
      ? { [secondaryKey]: secondaryValues[index % secondaryValues.length] }
      : {}),
    ...(sourceType ? { sourceType, sourceID: idBase + 10_000 + index } : {}),
  }));
}

function factReferenceRecords(countOverrides = {}) {
  const count = (key, fallback) => countOverrides[key] ?? fallback;
  const productionFacts = referenceRecords(count("productionFacts", 45), {
    idBase: 10_000,
    numberKey: "factNo",
    numberPrefix: "SIM-SDF-PROD",
    statuses: ["DRAFT", "POSTED", "CANCELLED"],
    secondaryKey: "factType",
    secondaryValues: ["MATERIAL_ISSUE", "FINISHED_GOODS_RECEIPT", "REWORK"],
    sourceType: "PRODUCTION_ORDER",
  });
  const paymentTerms = [
    {
      paymentTerm: "DUE_ON_OCCURRENCE",
      paymentTermDays: 0,
      dueAt: 1_789_113_600,
    },
    { paymentTerm: "EOM_DAYS", paymentTermDays: 30, dueAt: 1_791_705_600 },
    { paymentTerm: "EOM_DAYS", paymentTermDays: 45, dueAt: 1_793_001_600 },
    { paymentTerm: "EOM_DAYS", paymentTermDays: 60, dueAt: 1_794_297_600 },
  ];
  const invoiceCategories = [
    "NONE",
    "EXPORT_GENERAL",
    "VAT_GENERAL_1",
    "VAT_SPECIAL_3",
    "VAT_SPECIAL_13",
  ];
  const financeFacts = [
    ["PAYABLE", ["DRAFT", "POSTED", "SETTLED", "CANCELLED"]],
    ["RECEIVABLE", ["DRAFT", "POSTED", "SETTLED", "CANCELLED"]],
    ["RECONCILIATION", ["DRAFT", "POSTED", "SETTLED", "CANCELLED"]],
    ["INVOICE", ["DRAFT", "POSTED", "CANCELLED"]],
  ].flatMap(([factType, statuses], typeIndex) =>
    referenceRecords(count(`finance:${factType}`, 45), {
      idBase: 90_000 + typeIndex * 1_000,
      numberKey: "factNo",
      numberPrefix: `SIM-SDF-${factType}`,
      statuses,
      secondaryKey: "factType",
      secondaryValues: [factType],
      sourceType: factType === "PAYABLE" ? "OUTSOURCING_FACT" : "SHIPMENT",
    }).map((item, index) => ({
      ...item,
      ...(["RECEIVABLE", "PAYABLE"].includes(factType)
        ? {
            ...(factType === "RECEIVABLE"
              ? { collectionType: "ACCOUNTS_RECEIVABLE" }
              : {}),
            ...paymentTerms[index % paymentTerms.length],
          }
        : {}),
      ...(factType === "INVOICE"
        ? {
            invoiceCategory:
              invoiceCategories[index % invoiceCategories.length],
          }
        : {}),
      ...(item.status === "CANCELLED"
        ? {
            cancelledAt: 1784300000 + index,
            cancelledByName: "demo_finance",
            cancelReason: "本笔取消",
          }
        : {}),
    })),
  );
  const records = {
    productionOrders: referenceRecords(count("productionOrders", 45), {
      idBase: 1_000,
      numberKey: "orderNo",
      numberPrefix: "SIM-SDF-PO",
      statuses: ["DRAFT", "RELEASED", "CLOSED", "CANCELLED"],
    }),
    productionFacts,
    productionExceptions: [
      {
        id: 15_001,
        decisionNo: "SIM-SDF-SCYC-001",
        decisionType: "OVER_ISSUE",
        status: "APPROVED",
        executionStatus: "PENDING",
        productionOrderID: 1_001,
        productionOrderItemID: 1_101,
        productionMaterialRequirementID: 1_201,
        requestedQuantity: "1",
        approvedQuantity: "1",
        productionOrderNo: "SIM-SDF-PO-2",
        processInstanceID: 310_001,
        approvalTaskID: 320_001,
        approvalTaskCode: "PROC-310001-NODE-330001-A1",
        approvalProcessNodeID: 330_001,
        approvedRemainingQuantity: "1",
      },
      ...["SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"].flatMap(
        (status, group) =>
          Array.from({ length: 3 }, (_, index) => ({
            id: 15_002 + group * 3 + index,
            decisionNo: `SIM-SDF-SCYC-${1001 + group * 3 + index}`,
            decisionType: "OVER_ISSUE",
            status,
            executionStatus: "PENDING",
            productionOrderID: 1_010 + group * 3 + index,
            productionOrderItemID: 1_110 + group * 3 + index,
            productionMaterialRequirementID: 1_210 + group * 3 + index,
            requestedQuantity: "1",
            approvedQuantity: status === "APPROVED" ? "1" : "0",
            approvedRemainingQuantity: status === "APPROVED" ? "1" : "0",
            productionOrderNo: `SIM-SDF-PO-${index + 2}`,
            processInstanceID:
              status === "CANCELLED" ? null : 311_000 + group * 3 + index,
            approvalTaskID:
              status === "CANCELLED" ? null : 321_000 + group * 3 + index,
            approvalProcessNodeID:
              status === "CANCELLED" ? null : 331_000 + group * 3 + index,
            approvalTaskCode:
              status === "CANCELLED"
                ? null
                : `PROC-${311_000 + group * 3 + index}-NODE-${331_000 + group * 3 + index}-A1`,
          })),
      ),
    ].concat(wipExceptionReferences({ camel: true })),
    purchaseReceipts: referenceRecords(count("purchaseReceipts", 63), {
      idBase: 20_000,
      numberKey: "receiptNo",
      numberPrefix: "SIM-SDF-PR",
      statuses: ["DRAFT", "POSTED", "CANCELLED"],
    }),
    purchaseReturns: referenceRecords(count("purchaseReturns", 6), {
      idBase: 30_000,
      numberKey: "returnNo",
      numberPrefix: "SIM-SDF-RET",
      statuses: ["DRAFT", "POSTED", "CANCELLED"],
    }),
    purchaseReceiptAdjustments: referenceRecords(
      count("purchaseReceiptAdjustments", 6),
      {
        idBase: 40_000,
        numberKey: "adjustmentNo",
        numberPrefix: "SIM-SDF-ADJ",
        statuses: ["DRAFT", "POSTED", "CANCELLED"],
        secondaryKey: "adjustType",
        secondaryValues: ["QUANTITY_INCREASE", "QUANTITY_DECREASE"],
      },
    ),
    qualityInspections: referenceRecords(count("qualityInspections", 75), {
      idBase: 50_000,
      numberKey: "inspectionNo",
      numberPrefix: "SIM-SDF-QI",
      statuses: ["DRAFT", "SUBMITTED", "PASSED", "REJECTED", "CANCELLED"],
      sourceType: "PURCHASE_RECEIPT",
    }),
    inventoryLots: referenceRecords(count("inventoryLots", 45), {
      idBase: 60_000,
      numberKey: "lotNo",
      numberPrefix: "SIM-SDF-LOT",
      statuses: ["HOLD", "ACTIVE", "REJECTED"],
    }).map((item, index) => ({
      ...item,
      subjectType: index % 2 === 0 ? "MATERIAL" : "PRODUCT",
      subjectID: 200 + index,
      productSkuID: index % 2 === 0 ? undefined : 2_000 + index,
    })),
    inventoryBalances: referenceRecords(count("inventoryBalances", 45), {
      idBase: 70_000,
    }).map((item, index) => ({
      ...item,
      subjectType: index % 2 === 0 ? "MATERIAL" : "PRODUCT",
      subjectID: 200 + index,
      productSkuID: index % 2 === 0 ? undefined : 2_000 + index,
      warehouseID: 300 + (index % 4),
      lotID: 60_000 + index,
      unitID: 400 + (index % 2),
      quantity: "10",
    })),
    inventoryTxns: [
      ...Array.from({ length: count("inventoryTxns", 45) }, (_, index) => ({
        id: 80_000 + index,
        txnType: "IN",
        direction: 1,
        quantity: "1",
        sourceType: "OUTSOURCING_FACT",
        sourceID: 130_045 + index,
        sourceLineID: 130_045 + index,
        lotID: 60_000 + index,
      })),
      {
        id: 81_000,
        txnType: "OUT",
        direction: -1,
        quantity: "1",
        sourceType: "PRODUCTION_FACT",
        sourceID: 1,
        lotID: 60_000,
      },
      {
        id: 81_001,
        txnType: "REVERSAL",
        direction: 1,
        quantity: "1",
        sourceType: "PRODUCTION_FACT",
        sourceID: 2,
        lotID: 60_001,
      },
    ],
    outsourcingFacts: Array.from({ length: 90 }, (_, index) => ({
      id: 130_000 + index,
      factNo: `SIM-SDF-OUT-${index + 1}`,
      factType: index < 45 ? "MATERIAL_ISSUE" : "RETURN_RECEIPT",
      status: "POSTED",
      ...(index < 45 ? {} : { lotID: 60_000 + index - 45 }),
    })),
    stockReservations: referenceRecords(count("stockReservations", 45), {
      idBase: 110_000,
      numberKey: "reservationNo",
      numberPrefix: "SIM-SDF-RES",
      statuses: ["ACTIVE", "RELEASED"],
      sourceType: "SALES_ORDER",
    }),
    shipments: referenceRecords(count("shipments", 51), {
      idBase: 120_000,
      numberKey: "shipmentNo",
      numberPrefix: "SIM-SDF-SHIP",
      sourceType: "SALES_ORDER",
    }).map((shipment, index) => ({
      ...shipment,
      status:
        index < count("shipments", 51) - 6
          ? "SHIPPED"
          : index === count("shipments", 51) - 6
            ? "DRAFT"
            : "CANCELLED",
      financeReleaseStatus:
        index < count("shipments", 51) - 6 ? "APPROVED" : "PENDING",
      financeReleaseProcessInstanceID:
        index < count("shipments", 51) - 6 ? 210_000 + index : null,
      financeReleaseProcessNodeID:
        index < count("shipments", 51) - 6 ? 230_000 + index : null,
      financeApprovalTaskID:
        index < count("shipments", 51) - 6 ? 240_000 + index : null,
      financeApprovalProcessNodeID:
        index < count("shipments", 51) - 6 ? 220_000 + index : null,
      financeApprovalTaskCode:
        index < count("shipments", 51) - 6
          ? `PROC-${210_000 + index}-NODE-${220_000 + index}-A1`
          : null,
      items:
        index === 0
          ? Array.from({ length: 25 }, (_, itemIndex) => ({
              id: itemIndex + 1,
            }))
          : [],
    })),
    financeFacts,
    financePayments: [
      {
        id: 126_001,
        paymentNo: "SIM-SDF-SK-902",
        status: "APPROVED",
        direction: "RECEIPT",
        counterpartyType: "CUSTOMER",
        counterpartyID: 10_001,
        amount: "1",
        currency: "CNY",
      },
      {
        id: 126_002,
        paymentNo: "SIM-SDF-SK-901",
        status: "POSTED",
        direction: "RECEIPT",
        counterpartyType: "CUSTOMER",
        counterpartyID: 10_002,
        amount: "10",
        currency: "CNY",
      },
      {
        id: 126_003,
        paymentNo: "SIM-SDF-FK-901",
        status: "POSTED",
        direction: "DISBURSEMENT",
        counterpartyType: "SUPPLIER",
        counterpartyID: 20_001,
        amount: "10",
        currency: "CNY",
      },
      {
        id: 126_004,
        paymentNo: "SIM-SDF-SK-903",
        status: "REVERSED",
        direction: "RECEIPT",
        counterpartyType: "CUSTOMER",
        counterpartyID: 10_003,
        amount: "1",
        currency: "CNY",
      },
      ...MANUAL_ACCEPTANCE_PAYMENT_SCENARIOS.map((sample, index) => ({
        id: 126_005 + index,
        paymentNo: `SIM-SDF-${sample.number.code}-${sample.number.sequence}`,
        status: sample.status,
        direction: sample.factType === "PAYABLE" ? "DISBURSEMENT" : "RECEIPT",
        counterpartyType:
          sample.factType === "PAYABLE" ? "SUPPLIER" : "CUSTOMER",
        counterpartyID: 10_010 + index,
        amount: "1",
        currency: "CNY",
      })),
    ]
      .map((item) => ({ ...item, kind: "SETTLEMENT" }))
      .concat(cashPaymentReferences({ camel: true })),
    financeCreditNotes: [
      {
        id: 127_001,
        creditNoteNo: "SIM-SDF-YS-951",
        status: "POSTED",
        financeFactID: financeFacts[1].id,
        financeFactNo: financeFacts[1].factNo,
        financeFactType: financeFacts[1].factType,
        amount: "1",
        currency: "CNY",
        reversalOfCreditNoteID: null,
      },
      {
        id: 127_002,
        creditNoteNo: "SIM-SDF-YS-952",
        status: "POSTED",
        financeFactID: financeFacts[5].id,
        financeFactNo: financeFacts[5].factNo,
        financeFactType: financeFacts[5].factType,
        amount: "1",
        currency: "CNY",
        reversalOfCreditNoteID: null,
      },
      {
        id: 127_003,
        creditNoteNo: "SIM-SDF-YS-953",
        status: "REVERSED",
        financeFactID: financeFacts[5].id,
        financeFactNo: financeFacts[5].factNo,
        financeFactType: financeFacts[5].factType,
        amount: "1",
        currency: "CNY",
        reversalOfCreditNoteID: 127_002,
      },
    ].flatMap((item, index) => Array.from({ length: 3 }, (_, copy) => ({
      ...item,
      id: item.id + copy * 3,
      creditNoteNo: `SIM-SDF-YS-${951 + index + copy * 3}`,
      reversalOfCreditNoteID: item.reversalOfCreditNoteID == null
        ? null : item.reversalOfCreditNoteID + copy * 3,
    }))),
  };
  records.attachmentOwners = {
    productionFactId: productionFacts.find((item) => item.status === "POSTED")
      .id,
    financeFactId: financeFacts.find((item) => item.status === "POSTED").id,
  };
  return records;
}

function reviewSamples(records) {
  return records.productionOrders.filter((item) => ["RELEASED", "CLOSED"].includes(item.status)).slice(0, 6)
    .map((order, index) => ({
      cursor: 500 + index, period: "2026-12", production_order_id: order.id, order_no: order.orderNo,
      revision: 1, closing: index === 5 ? "16" : "0", outsourced: "12", variance: "3", problems: index === 3 ? 1 : 0,
    }));
}

test("daily readiness uses the verified counts by role, including the variable boss board", () => {
  const daily = { dailyTaskBoard: {}, summary: { byRole: { boss: 23, sales: 30 } } };
  const sales = { catalogGroup: "mobileRolePages", key: "sales" };
  assert.deepEqual(dailyTaskExpectation(sales, daily), { expectedMinimum: 30, expectedUnit: "岗位任务" });
  assert.equal(dailyTaskExpectation({ key: "task-board" }, daily).expectedMinimum, 23);
  assert.deepEqual(dailyTaskExpectation(sales, {}), {});
});

function factReport({ referenceCounts = {}, ...overrides } = {}) {
  const target = overrides.target || "local-dev";
  const backendURL = overrides.backendURL || LOCAL_BACKEND_URL;
  const databaseName =
    overrides.databaseName ||
    (target === CUSTOMER_TRIAL_133_TARGET
      ? CUSTOMER_TRIAL_133_DATABASE
      : LOCAL_DATABASE_NAME);
  const referenceRecords = factReferenceRecords(referenceCounts);
  const outsourcingReturnInventoryCoverage =
    evaluateManualAcceptanceOutsourcingInventoryCoverage(referenceRecords);
  const financeFieldContract = inspectFinanceFieldContract(
    referenceRecords.financeFacts,
  );
  return {
    reportContract: "source-driven-operational-facts-v1",
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    target,
    backendURL,
    databaseName,
    semanticDigest: "source-semantic-digest-v1",
    runtime: {
      environment: "local",
      customerKey: "yoyoosun",
      configRevision: LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
      configProductVersion: LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION,
      configApplyPurpose: LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE,
      source: "active_customer_config_revision",
    },
    summary: {
      businessDashboardInventoryTotal:
        referenceRecords.inventoryBalances.length,
      outsourcingReturnInventoryCoverage,
    },
    financeFieldContract,
    referenceRecords,
    exceptionChains: exceptionChainFixture(),
    businessSamples: { costReviews: reviewSamples(referenceRecords) },
    ...overrides,
  };
}

test("readiness binds facts to the source semantic identity before any RPC", async () => {
  const source = sourceReport();
  const facts = factReport();
  assert.doesNotThrow(() =>
    buildManualAcceptanceReadinessPlan({
      sourceReport: source,
      factReport: facts,
    }),
  );
  let fetchCalls = 0;
  await assert.rejects(
    runManualAcceptanceReadinessCli(localVerifyArgs(), {
      sourceReport: source,
      factReport: { ...facts, semanticDigest: "previous-source-recipe" },
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error("must reject mixed semantics before network access");
      },
    }),
    /源数据.*业务记录.*语义摘要/u,
  );
  assert.equal(fetchCalls, 0);
});

test("readiness rejects legacy generic operational fact reports", () => {
  const report = factReport();
  delete report.reportContract;
  assert.throws(
    () => buildManualAcceptanceReadinessPlan({ factReport: report }),
    /业务记录报告不是有效的模拟试用写入报告/u,
  );
});

test("readiness fact contract requires bound identity, runtime, exact references, and in-batch attachment owners", () => {
  for (const key of [
    "datasetKey",
    "dataVersion",
    "target",
    "backendURL",
    "semanticDigest",
    "runtime",
    "referenceRecords",
  ]) {
    const report = factReport();
    delete report[key];
    assert.throws(
      () => buildManualAcceptanceReadinessPlan({ factReport: report }),
      /业务记录报告不是有效|缺少/u,
      key,
    );
  }
  const missingDataset = factReport();
  delete missingDataset.referenceRecords.inventoryTxns;
  assert.throws(
    () => buildManualAcceptanceReadinessPlan({ factReport: missingDataset }),
    /referenceRecords\.inventoryTxns/u,
  );
  const missingInventoryProjection = factReport();
  delete missingInventoryProjection.summary.businessDashboardInventoryTotal;
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        factReport: missingInventoryProjection,
      }),
    /缺少完整的委外回货库存覆盖/u,
  );
  const staleOwner = factReport();
  staleOwner.referenceRecords.attachmentOwners.productionFactId = 999_999;
  assert.throws(
    () => buildManualAcceptanceReadinessPlan({ factReport: staleOwner }),
    /attachmentOwners\.productionFactId/u,
  );
  for (const shipmentCount of [45, 46, 48]) {
    assert.throws(
      () =>
        buildManualAcceptanceReadinessPlan({
          factReport: factReport({
            referenceCounts: { shipments: shipmentCount },
          }),
        }),
      /必须精确包含 51 张出货单/u,
    );
  }
  const duplicateLongShipment = factReport();
  duplicateLongShipment.referenceRecords.shipments[1].items = Array.from(
    { length: 25 },
    (_, index) => ({ id: 100 + index }),
  );
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({ factReport: duplicateLongShipment }),
    /必须恰好包含 1 张 25 行出货单/u,
  );
});

function taskReport(overrides = {}) {
  const runId = overrides.runId || CURRENT_MANUAL_ACCEPTANCE_RUN_ID;
  const taskProfile = overrides.taskProfile || TASK_PROFILE_ACCEPTANCE_SNAPSHOT;
  const target = overrides.target || "local-dev";
  const backendURL = overrides.backendURL || LOCAL_BACKEND_URL;
  const databaseName =
    overrides.databaseName ||
    (target === CUSTOMER_TRIAL_133_TARGET
      ? CUSTOMER_TRIAL_133_DATABASE
      : LOCAL_DATABASE_NAME);
  const batchIdentity = manualAcceptanceTaskBatchIdentity(runId, {
    taskProfile,
  });
  const taskPlan = buildManualAcceptanceTaskDataPlan({
    target,
    backendURL,
    databaseName,
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId,
    taskProfile,
  });
  const coverage = taskPlan.coverage;
  const runtimeEvidence = [
    {
      caseKey: "started_only",
      source: { id: 1, orderNo: "SO-RUNTIME-1" },
      processInstance: { status: "active" },
      evidenceClass: "formal_process_runtime",
    },
    {
      caseKey: "active_ready",
      source: { id: 2, orderNo: "SO-RUNTIME-2" },
      processContext: { process_instance: { status: "active" } },
      evidenceClass: "formal_process_runtime",
    },
    {
      caseKey: "task_blocked",
      source: { id: 3, orderNo: "SO-RUNTIME-3" },
      task: { task_status_key: "blocked" },
      processContext: { process_instance: { status: "active" } },
      evidenceClass: "formal_process_runtime",
    },
    {
      caseKey: "rejected",
      source: { id: 4, orderNo: "SO-RUNTIME-4" },
      task: { task_status_key: "rejected" },
      processContext: {
        process_instance: { status: "completed" },
        completed_nodes: [
          {
            node_key: "sales_order_rejected_end",
            status: "completed",
          },
        ],
      },
      evidenceClass: "formal_process_runtime",
    },
    {
      caseKey: "completed",
      source: { id: 5, orderNo: "SO-RUNTIME-5" },
      processContext: { process_instance: { status: "completed" } },
      evidenceClass: "formal_process_runtime",
    },
  ];
  return {
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    writesFacts: false,
    evidenceClass: "mixed_formal_runtime_and_simulated_display_only",
    provesProcessRuntime: true,
    runtimeEvidence,
    displayOnlyTasks: {
      evidenceClass: "simulated_display_only",
      provesProcessRuntime: false,
      total: 810,
    },
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId,
    target,
    backendURL,
    databaseName,
    taskProfile,
    copyRevision: taskPlan.copyRevision,
    prefix: batchIdentity.prefix,
    sourceType: batchIdentity.sourceType,
    sourceID: batchIdentity.sourceID,
    coverage,
    summary: {
      total: 810,
      persisted: 810,
      byRole: { ...taskPlan.summary.byRole },
      byStatus: { ...taskPlan.summary.byStatus },
      byTaskGroup: { ...taskPlan.summary.byTaskGroup },
    },
    ...overrides,
  };
}

function records(count, field, values, identityField, identityPrefix) {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    ...(field ? { [field]: values[index % values.length] } : {}),
    ...(identityField
      ? {
          [identityField]: `${identityPrefix}-${String(index + 1).padStart(3, "0")}`,
        }
      : {}),
  }));
}

function taskStatusesForRole(roleKey) {
  const canReject = ["boss", "warehouse", "finance", "quality"].includes(
    roleKey,
  );
  return Object.freeze([
    ...Array(roleKey === "boss" ? 15 : canReject ? 12 : 14).fill("ready"),
    ...Array(3).fill("blocked"),
    ...Array(roleKey === "boss" ? 0 : 3).fill("done"),
    ...Array(canReject ? 2 : 0).fill("rejected"),
  ]);
}

const TASK_STATUSES = taskStatusesForRole("sales");

function okResponse(data) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      jsonrpc: "2.0",
      id: "test",
      result: { code: 0, message: "ok", data },
    }),
  };
}

function createReadinessFetch(runtimeOptions = {}) {
  const calls = [];
  const factRefs = runtimeOptions.referenceRecords || factReferenceRecords();
  const backendFactLists = {
    list_production_orders: [
      "production_orders",
      factRefs.productionOrders.map((item) => ({
        id: item.id,
        order_no: item.orderNo,
        status: item.status,
      })),
    ],
    list_production_facts: [
      "production_facts",
      factRefs.productionFacts.map((item) => ({
        id: item.id,
        fact_no: item.factNo,
        status: item.status,
        fact_type: item.factType,
        source_type: item.sourceType,
        source_id: item.sourceID,
      })),
    ],
    list_production_exceptions: [
      "production_exceptions",
      factRefs.productionExceptions.map((item) => ({
        id: item.id,
        decision_no: item.decisionNo,
        decision_type: item.decisionType,
        status: item.status,
        execution_status: item.executionStatus,
        production_order_id: item.productionOrderID,
        production_order_item_id: item.productionOrderItemID,
        production_material_requirement_id:
          item.productionMaterialRequirementID,
        production_wip_batch_id: item.productionWIPBatchID ?? null,
        quality_inspection_id: item.qualityInspectionID ?? null,
        target_operation_id: item.targetOperationID ?? null,
        target_supplier_id: item.targetSupplierID ?? null,
        requested_quantity: item.requestedQuantity,
        approved_quantity: item.approvedQuantity,
      })),
    ],
    list_purchase_receipts: [
      "purchase_receipts",
      factRefs.purchaseReceipts.map((item) => ({
        id: item.id,
        receipt_no: item.receiptNo,
        status: item.status,
      })),
    ],
    list_purchase_returns: [
      "purchase_returns",
      factRefs.purchaseReturns.map((item) => ({
        id: item.id,
        return_no: item.returnNo,
        status: item.status,
      })),
    ],
    list_purchase_receipt_adjustments: [
      "purchase_receipt_adjustments",
      factRefs.purchaseReceiptAdjustments.map((item) => ({
        id: item.id,
        adjustment_no: item.adjustmentNo,
        status: item.status,
        items: [{ adjust_type: item.adjustType }],
      })),
    ],
    list_quality_inspections: [
      "quality_inspections",
      factRefs.qualityInspections.map((item) => ({
        id: item.id,
        inspection_no: item.inspectionNo,
        status: item.status,
        source_type: item.sourceType,
        source_id: item.sourceID,
      })),
    ],
    list_outsourcing_return_quality_inspections: [
      "quality_inspections",
      factRefs.qualityInspections.map((item) => ({
        id: item.id,
        inspection_no: item.inspectionNo,
        status: item.status,
        source_type: item.sourceType,
        source_id: item.sourceID,
      })),
    ],
    list_inventory_lots: [
      "inventory_lots",
      factRefs.inventoryLots.map((item) => ({
        id: item.id,
        lot_no: item.lotNo,
        status: item.status,
        subject_type: item.subjectType,
        subject_id: item.subjectID,
        product_sku_id: item.productSkuID,
      })),
    ],
    list_inventory_balances: [
      "inventory_balances",
      factRefs.inventoryBalances.map((item) => ({
        id: item.id,
        subject_type: item.subjectType,
        subject_id: item.subjectID,
        product_sku_id: item.productSkuID,
        warehouse_id: item.warehouseID,
        lot_id: item.lotID,
        unit_id: item.unitID,
        quantity: item.quantity,
      })),
    ],
    list_inventory_txns: [
      "inventory_txns",
      factRefs.inventoryTxns.map((item) => ({
        id: item.id,
        txn_type: item.txnType,
        source_type: item.sourceType,
        source_id: item.sourceID,
      })),
    ],
    list_stock_reservations: [
      "stock_reservations",
      factRefs.stockReservations.map((item) => ({
        id: item.id,
        reservation_no: item.reservationNo,
        status: item.status,
        sales_order_id: item.sourceID,
      })),
    ],
    list_shipments: [
      "shipments",
      factRefs.shipments.map((item) => ({
        id: item.id,
        shipment_no: item.shipmentNo,
        status: item.status,
        finance_release_status: item.financeReleaseStatus,
        finance_release_process_instance_id:
          item.financeReleaseProcessInstanceID,
        finance_release_process_node_id: item.financeReleaseProcessNodeID,
      })),
    ],
    list_finance_facts: [
      "finance_facts",
      factRefs.financeFacts.map((item) => ({
        id: item.id,
        fact_no: item.factNo,
        status: item.status,
        fact_type: item.factType,
        source_type: item.sourceType,
        source_id: item.sourceID,
        collection_type: item.collectionType,
        payment_term: item.paymentTerm,
        payment_term_days: item.paymentTermDays,
        due_at: item.dueAt,
        invoice_category: item.invoiceCategory,
        cancelled_at: item.cancelledAt,
        cancelled_by_name: item.cancelledByName,
        cancel_reason: item.cancelReason,
      })),
    ],
    list_finance_payments: [
      "payments",
      factRefs.financePayments.map((item) => ({
        id: item.id,
        payment_no: item.paymentNo,
        kind: item.kind,
        source_type: item.sourceType ?? null,
        source_id: item.sourceID ?? null,
        refund_of_payment_id: item.refundOfPaymentID ?? null,
        status: item.status,
        direction: item.direction,
        counterparty_type: item.counterpartyType,
        counterparty_id: item.counterpartyID,
        amount: item.amount,
        currency: item.currency,
      })),
    ],
    list_finance_credit_notes: [
      "credit_notes",
      factRefs.financeCreditNotes.map((item) => ({
        id: item.id,
        credit_note_no: item.creditNoteNo,
        status: item.status,
        finance_fact_id: item.financeFactID,
        finance_fact_no: item.financeFactNo,
        finance_fact_type: item.financeFactType,
        amount: item.amount,
        currency: item.currency,
        reversal_of_credit_note_id: item.reversalOfCreditNoteID,
      })),
    ],
  };
  const qualityRecords = backendFactLists.list_quality_inspections[1];
  backendFactLists.list_production_stage_quality_inspections = [
    "quality_inspections",
    qualityRecords.filter((item) => item.source_type === "PRODUCTION_WIP"),
  ];
  backendFactLists.list_quality_inspections[1] = qualityRecords.filter(
    (item) => item.source_type !== "PRODUCTION_WIP",
  );
  const listSpecs = {
    list_customers: ["customers", 60, "is_active", [true, false], "code"],
    list_suppliers: ["suppliers", 60, "is_active", [true, false], "code"],
    list_products: ["products", 20, "is_active", [true, false], "code"],
    list_product_skus: [
      "product_skus",
      60,
      "is_active",
      [true, false],
      "sku_code",
    ],
    list_materials: ["materials", 80, "is_active", [true, false], "code"],
    list_sales_orders: [
      "sales_orders",
      54,
      "lifecycle_status",
      ["DRAFT", "SUBMITTED", "ACTIVE", "CLOSED", "CANCELED"],
      "order_no",
    ],
    list_bom_versions: [
      "bom_versions",
      45,
      "status",
      ["DRAFT", "ACTIVE", "ARCHIVED"],
      "version",
    ],
    list_processes: ["processes", 30, "is_active", [true, false], "code"],
    list_purchase_orders: [
      "purchase_orders",
      45,
      "lifecycle_status",
      ["DRAFT", "SUBMITTED", "APPROVED", "CLOSED", "CANCELED"],
      "purchase_order_no",
    ],
    list_outsourcing_orders: [
      "outsourcing_orders",
      45,
      "lifecycle_status",
      ["DRAFT", "SUBMITTED", "CONFIRMED", "CLOSED", "CANCELED"],
      "outsourcing_order_no",
    ],
  };
  const fetchImpl = async (url, requestOptions) => {
    if (!requestOptions.body) {
      calls.push({
        url: String(url),
        method: "runtime_identity",
        params: {},
        redirect: requestOptions.redirect,
        authorization: requestOptions.headers.Authorization,
      });
      return runtimeIdentityResponse();
    }
    const body = JSON.parse(requestOptions.body);
    calls.push({
      url: String(url),
      method: body.method,
      params: body.params,
      redirect: requestOptions.redirect,
      authorization: requestOptions.headers.Authorization,
    });
    if (requestOptions.redirect !== "error") {
      throw new Error("readiness requests must reject redirects");
    }
    if (body.method === "admin_login") {
      return okResponse({ access_token: `token-${body.params.username}` });
    }
    if (body.method === "capabilities") {
      return okResponse({
        environment: runtimeOptions.runtimeEnvironment || "local",
        databaseName:
          runtimeOptions.databaseName ||
          (runtimeOptions.runtimeEnvironment === "remote"
            ? CUSTOMER_TRIAL_133_DATABASE
            : LOCAL_DATABASE_NAME),
        seedEnabled: false,
        seedAllowed: false,
        cleanupEnabled: false,
        cleanupAllowed: false,
        businessDataClearEnabled: false,
        businessDataClearAllowed: false,
      });
    }
    if (body.method === "get_effective_session") {
      return okResponse({
        session: {
          customer: { key: runtimeOptions.customerKey || "yoyoosun" },
          source:
            runtimeOptions.sessionSource || "active_customer_config_revision",
          config_revision:
            runtimeOptions.configRevision === undefined
              ? runtimeOptions.runtimeEnvironment === "remote"
                ? CUSTOMER_TRIAL_133_CONFIG_REVISION
                : LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION
              : runtimeOptions.configRevision,
          config_product_version:
            runtimeOptions.configProductVersion === undefined
              ? runtimeOptions.runtimeEnvironment === "remote"
                ? CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION
                : LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION
              : runtimeOptions.configProductVersion,
          config_apply_purpose:
            runtimeOptions.configApplyPurpose === undefined
              ? runtimeOptions.runtimeEnvironment === "remote"
                ? CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE
                : LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE
              : runtimeOptions.configApplyPurpose,
          config_dataset_version:
            runtimeOptions.configDatasetVersion === undefined &&
            runtimeOptions.runtimeEnvironment === "remote"
              ? CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION
              : runtimeOptions.configDatasetVersion,
          config_target:
            runtimeOptions.configTarget === undefined &&
            runtimeOptions.runtimeEnvironment === "remote"
              ? CUSTOMER_TRIAL_133_TARGET
              : runtimeOptions.configTarget,
          modules: Object.fromEntries(
            [
              "production_orders",
              "production",
              "inventory",
              "shipments",
              "finance",
              "purchase_receipts",
              "quality_inspections",
            ].map((key) => [key, "enabled"]),
          ),
        },
      });
    }
    if (body.method === "list") {
      return okResponse({
        admins: [
          ...MANUAL_ACCEPTANCE_ACCOUNT_STATE_EXPECTATIONS.map(
            (item, index) => ({
              id: index + 1,
              username: item.username,
              account_status: item.accountStatus,
              roles: item.roleKeys.map((roleKey) => ({ role_key: roleKey })),
            }),
          ),
          {
            id: 10_000,
            username: "admin",
            account_status: "active",
            roles: [],
          },
        ],
      });
    }
    if (body.method === "rbac_options") {
      return okResponse({ roles: records(10, null, []) });
    }
    if (body.method === "audit_logs") {
      return okResponse({
        events: records(30, "source", ["AUTH", "BUSINESS"]),
        total: 30,
      });
    }
    if (body.method === "list_production_cost_reviews") {
      const reviews = reviewSamples(factRefs).filter((row) => row.production_order_id === body.params.production_order_id &&
        row.period === body.params.period).map((row) => ({
          ...row, input: { closing: row.closing }, problems: Array(row.problems).fill("待核"),
        }));
      return okResponse({ reviews: runtimeOptions.missingCosts ? [] : reviews });
    }
    if (body.method === "list_progress") {
      return okResponse(currentBatchProgressData());
    }
    if (body.method === "list_tasks") {
      if (
        [
          "production_scheduling",
          "production_exception",
          "production_exception_decision_approval",
          "shipment_finance_approval",
        ].includes(body.params.task_group)
      ) {
        const taskGroup = body.params.task_group;
        const sourceID = Number(body.params.source_id);
        const sourceRecord =
          taskGroup === "production_scheduling"
            ? factRefs.productionOrders.find((item) => item.id === sourceID)
            : taskGroup === "production_exception"
              ? factRefs.productionFacts.find((item) => item.id === sourceID)
              : taskGroup === "production_exception_decision_approval"
                ? factRefs.productionExceptions.find(
                    (item) => item.id === sourceID,
                  )
                : factRefs.shipments.find((item) => item.id === sourceID);
        const status =
          taskGroup === "production_scheduling" &&
          sourceRecord?.status === "RELEASED"
            ? "ready"
            : taskGroup === "production_exception_decision_approval"
              ? { SUBMITTED: "ready", APPROVED: "done", REJECTED: "rejected" }[
                  sourceRecord.status
                ]
              : "done";
        const taskCode =
          taskGroup === "shipment_finance_approval"
            ? sourceRecord?.financeApprovalTaskCode
            : taskGroup === "production_exception_decision_approval"
              ? sourceRecord?.approvalTaskCode
              : `source-${taskGroup.replaceAll("_", "-")}-${sourceID}`;
        return okResponse({
          tasks: sourceRecord
            ? [
                {
                  id: 500_000 + sourceID,
                  task_code: taskCode,
                  task_group: taskGroup,
                  source_type: body.params.source_type,
                  source_id: sourceID,
                  owner_role_key:
                    taskGroup === "production_scheduling"
                      ? "pmc"
                      : taskGroup === "production_exception"
                        ? "production"
                        : taskGroup === "production_exception_decision_approval"
                          ? "boss"
                          : "finance",
                  task_status_key: status,
                  ...([
                    "shipment_finance_approval",
                    "production_exception_decision_approval",
                  ].includes(taskGroup)
                    ? {
                        process_instance_id:
                          taskGroup === "shipment_finance_approval"
                            ? sourceRecord.financeReleaseProcessInstanceID
                            : sourceRecord.processInstanceID,
                        process_node_instance_id:
                          taskGroup === "shipment_finance_approval"
                            ? sourceRecord.financeApprovalProcessNodeID
                            : sourceRecord.approvalProcessNodeID,
                      }
                    : {}),
                  payload: {},
                },
              ]
            : [],
          total: sourceRecord ? 1 : 0,
        });
      }
      const roleKey =
        runtimeOptions.taskOwnerRoleKey || body.params.owner_role_key;
      const taskPlan = buildManualAcceptanceTaskDataPlan({
        runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
        nowSec: 1_800_000_000,
      });
      let plannedTasks = taskPlan.tasks.filter(
        (task) => task.roleKey === body.params.owner_role_key,
      );
      if (body.params.task_group) {
        plannedTasks = plannedTasks.filter(
          (task) => task.createParams.task_group === body.params.task_group,
        );
      }
      const count = runtimeOptions.taskCount ?? plannedTasks.length;
      return okResponse({
        tasks: plannedTasks.slice(0, count).map((task, index) => ({
          id: index + 1,
          task_status_key:
            runtimeOptions.taskStatuses?.[index] || task.targetStatus,
          task_code: runtimeOptions.taskCodePrefix
            ? `${runtimeOptions.taskCodePrefix}-${String(task.index).padStart(2, "0")}`
            : task.createParams.task_code,
          owner_role_key: roleKey,
          source_type: runtimeOptions.taskSourceType || body.params.source_type,
          source_id: runtimeOptions.taskSourceID || body.params.source_id,
          task_group: runtimeOptions.taskGroup || task.createParams.task_group,
          payload: {
            acceptance_scenario_key:
              runtimeOptions.taskScenarioKey || task.scenarioKey,
          },
        })),
        total: runtimeOptions.taskResponseTotal ?? count,
      });
    }
    if (body.method === "get_bom_version") {
      const record = sourceReport().referenceRecords.bomVersions.find((item) => item.id === body.params.id);
      return okResponse({ bom_version: record ? { id: record.id, product_id: record.productId, version: record.version, status: record.status } : undefined });
    }
    if (body.method === "get_finance_fact") {
      const record = backendFactLists.list_finance_facts[1].find(
        (item) => item.id === body.params.id,
      );
      return okResponse({ finance_fact: record });
    }
    if (backendFactLists[body.method]) {
      const [listKey, allItems] = backendFactLists[body.method];
      const keyword = String(body.params.keyword || "");
      const filtered = allItems.filter((item) => {
        if (
          keyword &&
          !Object.values(item).some((value) => String(value ?? "") === keyword)
        ) {
          return false;
        }
        for (const key of [
          "subject_type",
          "subject_id",
          "product_sku_id",
          "warehouse_id",
          "lot_id",
          "source_type",
          "source_id",
          "fact_type",
          "status",
          "execution_status",
          "decision_type",
          "production_order_id",
          "shipment_id",
          "direction",
          "counterparty_type",
          "counterparty_id",
          "finance_fact_id",
        ]) {
          if (
            body.params[key] != null &&
            String(item[key] ?? "") !== String(body.params[key])
          ) {
            return false;
          }
        }
        return true;
      });
      return okResponse({ [listKey]: filtered, total: filtered.length });
    }
    if (
      body.method === "list_purchase_orders" &&
      Array.isArray(runtimeOptions.purchaseOrderRecords)
    ) {
      const offset = Number(body.params.offset || 0);
      const limit = Number(body.params.limit || 50);
      return okResponse({
        purchase_orders: runtimeOptions.purchaseOrderRecords.slice(
          offset,
          offset + limit,
        ),
        total: runtimeOptions.purchaseOrderRecords.length,
        limit,
        offset,
      });
    }
    const spec = listSpecs[body.method];
    assert(spec, `unexpected read method ${body.method}`);
    const [
      listKey,
      count,
      field,
      values,
      identityField,
      secondaryField,
      secondaryValues,
    ] = spec;
    assert(body.params.keyword, `${body.method} must be batch filtered`);
    const items = records(
      count,
      field,
      values,
      identityField,
      body.params.keyword,
    ).map((item, index) => ({
      ...item,
      ...(secondaryField
        ? {
            [secondaryField]: secondaryValues[index % secondaryValues.length],
          }
        : {}),
    }));
    return okResponse({
      [listKey]: items,
      total: count,
    });
  };
  return { fetchImpl, calls };
}

test("all 51 formal targets are owned by shared generator stages", () => {
  const contract = buildManualAcceptancePageDataContract();
  const plan = buildManualAcceptanceReadinessPlan();
  const ownershipByID = new Map(
    contract.targets.map((target) => [
      target.id,
      {
        probeIds: target.probeIds,
        generatorStageKeys: target.generatorStageKeys,
      },
    ]),
  );

  assert.equal(contract.targets.length, 51);
  assert.deepEqual(
    Object.keys(contract.generatorStages).sort(),
    [...MANUAL_ACCEPTANCE_GENERATOR_STAGE_KEYS].sort(),
  );
  assert(
    contract.targets.every(
      (target) =>
        target.probeIds.length > 0 && target.generatorStageKeys.length >= 1,
    ),
  );
  assert(
    contract.targets.every((target) =>
      Object.keys(target).every(
        (key) => !/(?:builder|command|entrypoint|scriptPath)/iu.test(key),
      ),
    ),
  );
  assert.deepEqual(
    plan.targets.map((target) => [
      target.id,
      {
        probeIds: target.probeIds,
        generatorStageKeys: target.generatorStageKeys,
      },
    ]),
    [...ownershipByID.entries()],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "entries:admin-login")
      .generatorStageKeys,
    ["role"],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "desktopPages:customers")
      .generatorStageKeys,
    ["source"],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "desktopPages:global-dashboard")
      .generatorStageKeys,
    ["source"],
  );
  assert.deepEqual(
    plan.targets.find(
      (target) => target.id === "desktopPages:business-dashboard",
    ).generatorStageKeys,
    ["facts", "source", "task"],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "desktopPages:inventory")
      .generatorStageKeys,
    ["facts"],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "desktopPages:finance-payments")
      .probeIds,
    ["finance-payments"],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "desktopPages:customer-checks").probeIds,
    ["finance-reconciliation", "finance-invoices"],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "desktopPages:payables").probeIds,
    ["finance-payables", "finance-credit-notes"],
  );
  assert.deepEqual(
    plan.targets.find((target) => target.id === "desktopPages:print-center")
      .generatorStageKeys,
    ["catalog"],
  );
});

test("page data ownership fails closed for missing pages, unknown probes, and page builders", () => {
  const contract = buildManualAcceptancePageDataContract();
  const missingPage = structuredClone(contract);
  missingPage.targets.pop();
  assert.throws(
    () => assertManualAcceptancePageDataContract(missingPage),
    /必须恰好覆盖 51 个正式目标/u,
  );

  const unknownProbe = structuredClone(contract);
  unknownProbe.targets[0].probeIds = ["page-local-mock-data"];
  assert.throws(
    () => assertManualAcceptancePageDataContract(unknownProbe),
    /没有共享生成阶段/u,
  );

  const pageBuilder = structuredClone(contract);
  pageBuilder.targets[0].entrypoint = "web/src/pages/admin-login/mock.mjs";
  assert.throws(
    () => assertManualAcceptancePageDataContract(pageBuilder),
    /不得声明自有数据生成入口/u,
  );

  const stageFork = structuredClone(contract);
  stageFork.generatorStages.source.entrypoints = [
    "web/src/pages/customers/mock.mjs",
  ];
  assert.throws(
    () => assertManualAcceptancePageDataContract(stageFork),
    /偏离了唯一登记入口/u,
  );
});

test("default plan covers all 51 targets and never connects to a backend", async () => {
  let fetchCalls = 0;
  const result = await runManualAcceptanceReadinessCli([], {
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error("unexpected backend call");
    },
  });

  assert.equal(result.exitCode, 0);
  assert.equal(fetchCalls, 0);
  assert.equal(result.plan.callsBackend, false);
  assert.equal(result.plan.writesBackend, false);
  assert.equal(result.plan.directSQL, false);
  assert.equal(result.plan.accountTarget, "local-dev");
  assert.ok(
    result.plan.accountProjections.every((item) =>
      /^demo_/u.test(item.username),
    ),
  );
  assert.equal(result.plan.targets.length, 51);
  assert.equal(
    result.plan.targets.filter(
      (item) => item.catalogGroup === "mobileRolePages",
    ).length,
    9,
  );
  assert(
    result.plan.targets
      .filter((item) => item.catalogGroup === "mobileRolePages")
      .every((item) => item.expectedMinimum === 90),
  );
  assert.deepEqual(
    result.plan.targets.find(
      (item) => item.id === "desktopPages:scheduling-tasks",
    ).probeIds,
    ["workflow-tasks:production_scheduling"],
  );

  const uatPlan = buildManualAcceptanceReadinessPlan({
    target: CUSTOMER_TRIAL_133_TARGET,
  });
  assert.equal(uatPlan.accountTarget, CUSTOMER_TRIAL_133_TARGET);
  assert.ok(
    uatPlan.accountProjections.every((item) => /^uat_/u.test(item.username)),
  );
  assert.ok(
    uatPlan.probes
      .filter((probe) => probe.username)
      .every((probe) => /^uat_/u.test(probe.username)),
  );
  assert.deepEqual(
    result.plan.targets.find(
      (item) => item.id === "desktopPages:exception-decisions",
    ).probeIds,
    [
      "production-exceptions",
      "workflow-tasks:production_exception_decision_approval",
    ],
  );
  assert.equal(
    result.plan.targets.some(
      (item) => item.id === "desktopPages:shipping-release",
    ),
    false,
  );
  assert.ok(
    uatPlan.probes.some(
      (probe) => probe.id === "workflow-tasks:shipment_finance_approval",
    ),
  );
  const productionOrders = result.plan.targets.find(
    (item) => item.id === "desktopPages:production-orders",
  );
  assert.deepEqual(productionOrders.roleKeys, [
    "sales",
    "boss",
    "pmc",
    "warehouse",
    "quality",
    "production",
  ]);
  assert.equal(productionOrders.expectedMinimum, 45);
  assert.deepEqual(productionOrders.probeIds, ["production-orders", "production-cost-reviews"]);
  assert.equal(productionOrders.quantityNotProven, undefined);
  const businessDashboard = result.plan.targets.find(
    (item) => item.id === "desktopPages:business-dashboard",
  );
  assert.ok(businessDashboard.probeIds.includes("sales-orders"));
  assert.ok(businessDashboard.probeIds.includes("business-progress"));
  assert.equal(businessDashboard.probeIds.includes("product-skus"), false);
  assert.equal(result.plan.expected.targets, 51);
  assert.equal(result.plan.expected.mobileTaskTotal, 810);
  const probesByID = new Map(
    result.plan.probes.map((probe) => [probe.id, probe]),
  );
  assert.equal(probesByID.get("purchase-returns").includeCustomerKey, false);
  assert.equal(
    probesByID.get("purchase-receipt-adjustments").includeCustomerKey,
    false,
  );
});

test("readiness binds the explicit long-lived workbench batch identity and prefixes", () => {
  const report = taskReport({
    taskProfile: TASK_PROFILE_LONG_LIVED_WORKBENCH,
  });
  assert.equal(report.copyRevision, LONG_LIVED_WORKBENCH_TASK_COPY_REVISION);
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: report,
  });
  const byID = new Map(plan.probes.map((probe) => [probe.id, probe]));

  assert.equal(
    plan.reportInputs.taskReport.taskProfile,
    TASK_PROFILE_LONG_LIVED_WORKBENCH,
  );
  assert.equal(
    plan.reportInputs.taskReport.copyRevision,
    LONG_LIVED_WORKBENCH_TASK_COPY_REVISION,
  );

  assert.equal(
    byID.get("boss-dashboard-tasks").exactTaskCodePrefix,
    LONG_LIVED_WORKBENCH_VISIBLE_CODE_PREFIX_BY_ROLE.boss,
  );
  assert.equal(
    byID.get("mobile-tasks:production").exactTaskCodePrefix,
    LONG_LIVED_WORKBENCH_VISIBLE_CODE_PREFIX_BY_ROLE.production,
  );
  assert.equal(byID.get("mobile-tasks:production").exactSourceID, null);
});

test("progress projection requires complete records, source access and current-batch evidence", () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  const probe = plan.probes.find((item) => item.id === "business-progress");
  assert.equal(probe.method, "list_progress");
  assert.equal(probe.params.scope, "all");
  assert.equal(probe.includeCustomerKey, false);
  const data = currentBatchProgressData();
  assert.equal(evaluateBusinessDashboardProjection(probe, data).status, "pass");
  assert.equal(
    evaluateBusinessDashboardProjection(probe, {
      ...data,
      rows: data.rows.map((row) => ({
        ...row,
        id: row.id + 1000,
        order_no: `OLD-${row.id}`,
      })),
    }).status,
    "fail",
  );
  assert.equal(
    evaluateBusinessDashboardProjection(probe, {
      ...data,
      access: { ...data.access, sales: false },
    }).status,
    "fail",
  );
  assert.equal(
    evaluateBusinessDashboardProjection(probe, { ...data, rows: [{}] }).status,
    "error",
  );
  assert.equal(
    evaluateBusinessDashboardProjection(
      { ...probe, batchEvidence: "not_proven" },
      data,
    ).status,
    "not_proven",
  );
  assert.equal(
    evaluateBusinessDashboardProjection(probe, {
      ...data,
      total: 0,
      rows: [],
      counts: { ...data.counts, total: 0 },
    }).status,
    "fail",
  );
});

test("apply reports may raise minimums while the shipment dataset stays exact", () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport({ scale: { customers: 75, salesOrders: 20 } }),
    factReport: factReport({
      referenceCounts: { shipments: 51, "finance:PAYABLE": 55 },
    }),
    taskReport: taskReport(),
  });
  const byId = new Map(plan.probes.map((probe) => [probe.id, probe]));

  assert.equal(byId.get("customers").expectedMinimum, 75);
  assert.equal(byId.get("sales-orders").expectedMinimum, 45);
  assert.equal(byId.get("shipments").expectedMinimum, 51);
  assert.equal(byId.get("shipments").expectedExact, 51);
  assert.equal(byId.get("finance-payables").expectedMinimum, 55);
  assert.equal(byId.get("customers").params.keyword, "YS5");
  assert.equal(byId.get("shipments").params.keyword, undefined);
  assert.equal(byId.get("shipments").batchEvidence, "exact_references");
  assert.equal(byId.get("shipments").referenceQueries.length, 51);
  assert.equal(
    Object.hasOwn(
      byId.get("shipments").expectedReferences[0].expectedFields,
      "finance_approval_task_id",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      byId.get("shipments").expectedReferences[0].expectedFields,
      "finance_approval_task_code",
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(
      byId.get("shipments").expectedReferences[0].expectedFields,
      "finance_approval_process_node_id",
    ),
    false,
  );
  assert.deepEqual(
    byId.get("workflow-tasks:shipment_finance_approval").expectedReferences[0]
      .expectedFields,
    {
      task_group: "shipment_finance_approval",
      source_type: "shipment",
      source_id: 120_000,
      owner_role_key: "finance",
      task_status_key: "done",
      process_instance_id: 210_000,
      process_node_instance_id: 220_000,
    },
  );
  assert.equal(byId.get("purchase-receipts").batchEvidence, "exact_references");
  assert.equal(
    byId.get("quality-inspections").batchEvidence,
    "exact_references",
  );
  assert.equal(
    byId.get("inventory-balances").batchEvidence,
    "exact_references",
  );
  assert.equal(byId.get("inventory-lots").batchEvidence, "exact_references");
  assert.equal(byId.get("inventory-txns").batchEvidence, "exact_references");
  assert.equal(byId.get("production-orders").batchEvidence, "exact_references");
  assert(
    plan.probes
      .filter((probe) => probe.batchEvidence === "prefix_filtered")
      .every(
        (probe) =>
          probe.params.keyword === probe.batchPrefix &&
          Boolean(probe.batchMatchField),
      ),
  );
  assert.deepEqual(
    new Set(plan.inputWarnings.map((item) => item.datasetId)),
    new Set(["sales-orders"]),
  );
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        sourceReport: { mode: "verify", simulatedOnly: true },
      }),
    /不是有效的模拟试用写入报告/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        sourceReport: sourceReport(),
        factReport: { ...factReport(), runId: "STALE-SOURCE" },
        taskReport: taskReport(),
      }),
    /不是同一批次/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        sourceReport: sourceReport(),
        taskReport: taskReport({ runId: "STALE-TASK" }),
      }),
    /不是同一批次/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        factReport: factReport(),
        taskReport: taskReport({ runId: "STALE-TASK" }),
      }),
    /不是同一批次/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        taskReport: taskReport({
          summary: {
            ...taskReport().summary,
            byRole: { ...taskReport().summary.byRole, sales: 19 },
          },
        }),
      }),
    /岗位任务报告不是有效/u,
  );
  const staleCoverage = structuredClone(taskReport());
  staleCoverage.coverage.catalogScenarioDigest = "stale";
  assert.throws(
    () => buildManualAcceptanceReadinessPlan({ taskReport: staleCoverage }),
    /岗位任务报告不是有效/u,
  );
  const missingScenario = structuredClone(taskReport());
  missingScenario.coverage.scenariosByRoleTaskGroup.production.trial_production_work.outsourcing_return = 0;
  assert.throws(
    () => buildManualAcceptanceReadinessPlan({ taskReport: missingScenario }),
    /岗位任务报告不是有效/u,
  );
  const retiredRejectedBlocked = structuredClone(taskReport());
  retiredRejectedBlocked.runtimeEvidence.find(
    (item) => item.caseKey === "rejected",
  ).processContext.process_instance.status = "blocked";
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        taskReport: retiredRejectedBlocked,
      }),
    /岗位任务报告不是有效/u,
  );
  const missingRejectedEnd = structuredClone(taskReport());
  missingRejectedEnd.runtimeEvidence.find(
    (item) => item.caseKey === "rejected",
  ).processContext.completed_nodes = [];
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({ taskReport: missingRejectedEnd }),
    /岗位任务报告不是有效/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceReadinessPlan({
        taskReport: taskReport({ sourceType: "another-task-source" }),
      }),
    /岗位任务报告不是有效/u,
  );
});

test("dataset evaluation requires the named state set and only counts this batch prefix", () => {
  const probe = {
    id: "sales-orders",
    listKey: "sales_orders",
    statusField: "lifecycle_status",
    expectedMinimum: 45,
    requiredStatuses: ["DRAFT", "SUBMITTED", "ACTIVE"],
    batchEvidence: "prefix_filtered",
    batchPrefix: "SIM-BATCH",
    batchMatchField: "order_no",
  };
  const insufficientStates = evaluateManualAcceptanceDataset(probe, {
    sales_orders: records(
      45,
      "lifecycle_status",
      ["DRAFT", "SUBMITTED", "CLOSED"],
      "order_no",
      "SIM-BATCH",
    ),
    total: 145,
  });
  const enough = evaluateManualAcceptanceDataset(probe, {
    sales_orders: [
      ...records(
        45,
        "lifecycle_status",
        ["DRAFT", "SUBMITTED", "ACTIVE"],
        "order_no",
        "SIM-BATCH",
      ),
      ...records(
        20,
        "lifecycle_status",
        ["DRAFT", "SUBMITTED", "ACTIVE"],
        "order_no",
        "OLD-BATCH",
      ),
    ],
    total: 145,
  });

  assert.equal(insufficientStates.status, "fail");
  assert.equal(insufficientStates.enoughRecords, true);
  assert.equal(insufficientStates.enoughStatuses, false);
  assert.deepEqual(insufficientStates.missingStatuses, ["ACTIVE"]);
  assert.equal(enough.status, "pass");
  assert.equal(enough.statusKinds, 3);
  assert.equal(enough.actual, 45);
  assert.equal(enough.responseTotal, 145);

  const wrongSecondaryKinds = evaluateManualAcceptanceDataset(
    {
      id: "production-facts",
      listKey: "production_facts",
      statusField: "status",
      requiredStatuses: ["DRAFT", "POSTED", "CANCELLED"],
      secondaryField: "fact_type",
      requiredSecondaryKinds: [
        "MATERIAL_ISSUE",
        "FINISHED_GOODS_RECEIPT",
        "REWORK",
      ],
      expectedMinimum: 45,
      batchEvidence: "prefix_filtered",
      batchPrefix: "SIM-FACT",
      batchMatchField: "fact_no",
    },
    {
      production_facts: records(
        45,
        "status",
        ["DRAFT", "POSTED", "CANCELLED"],
        "fact_no",
        "SIM-FACT",
      ).map((item, index) => ({
        ...item,
        fact_type: ["MATERIAL_ISSUE", "FINISHED_GOODS_RECEIPT", "OTHER"][
          index % 3
        ],
      })),
      total: 45,
    },
  );
  assert.equal(wrongSecondaryKinds.status, "fail");
  assert.deepEqual(wrongSecondaryKinds.missingSecondaryKinds, ["REWORK"]);
});

test("account status projection maps suspended to the user-facing disabled evidence", () => {
  const result = evaluateManualAcceptanceDataset(
    {
      id: "permission-accounts",
      listKey: "admins",
      statusField: "account_status",
      expectedMinimum: 3,
      requiredStatuses: ["ACTIVE", "DISABLED"],
    },
    {
      admins: [
        { id: 1, account_status: "active" },
        { id: 2, account_status: "suspended" },
        { id: 3, account_status: "revoked" },
      ],
    },
  );
  assert.equal(result.status, "pass");
  assert.deepEqual(result.statusCounts, {
    ACTIVE: 1,
    DISABLED: 1,
    REVOKED: 1,
  });
});

test("permission account evidence requires the exact thirteen acceptance account states", () => {
  const probe = buildManualAcceptanceReadinessPlan().probes.find(
    (item) => item.id === "permission-accounts",
  );
  const admins = MANUAL_ACCEPTANCE_ACCOUNT_STATE_EXPECTATIONS.map(
    (item, index) => ({
      id: index + 1,
      username: item.username,
      account_status: item.accountStatus,
      roles: item.roleKeys.map((roleKey) => ({ role_key: roleKey })),
    }),
  );
  assert.equal(
    evaluateManualAcceptanceDataset(probe, { admins }).status,
    "pass",
  );

  const revokedExpected = structuredClone(admins);
  revokedExpected.find(
    (item) => item.username === "demo_disabled",
  ).account_status = "revoked";
  const revokedResult = evaluateManualAcceptanceDataset(probe, {
    admins: revokedExpected,
  });
  assert.equal(revokedResult.status, "fail");
  assert.equal(revokedResult.accountStateMismatches.length, 1);

  const unknownUnrelated = [
    ...admins,
    {
      id: 99,
      username: "historical_bad_state",
      account_status: "unknown",
      roles: [],
    },
  ];
  const unknownResult = evaluateManualAcceptanceDataset(probe, {
    admins: unknownUnrelated,
  });
  assert.equal(unknownResult.status, "fail");
  assert.equal(unknownResult.statusCounts.INVALID, 1);

  const unrelatedRevoked = [
    ...admins,
    {
      id: 100,
      username: "historical_revoked",
      account_status: "revoked",
      roles: [],
    },
  ];
  const unrelatedResult = evaluateManualAcceptanceDataset(probe, {
    admins: unrelatedRevoked,
  });
  assert.equal(unrelatedResult.status, "pass");
  assert.equal(unrelatedResult.statusCounts.REVOKED, 1);
});

test("fact dataset evaluation proves only exact report references", () => {
  const expectedReferences = [
    {
      key: "101:SIM-SDF-SHIP-001",
      id: 101,
      businessField: "shipment_no",
      businessNo: "SIM-SDF-SHIP-001",
      expectedFields: { status: "SHIPPED" },
    },
    {
      key: "102:SIM-SDF-SHIP-002",
      id: 102,
      businessField: "shipment_no",
      businessNo: "SIM-SDF-SHIP-002",
      expectedFields: { status: "CANCELLED" },
    },
  ];
  const probe = {
    id: "shipments",
    listKey: "shipments",
    statusField: "status",
    requiredStatuses: ["SHIPPED", "CANCELLED"],
    expectedMinimum: 2,
    batchEvidence: "exact_references",
    expectedReferences,
  };
  const pass = evaluateManualAcceptanceDataset(probe, {
    shipments: [
      { id: 101, shipment_no: "SIM-SDF-SHIP-001", status: "SHIPPED" },
      { id: 102, shipment_no: "SIM-SDF-SHIP-002", status: "CANCELLED" },
      { id: 999, shipment_no: "OLD-SHIPMENT", status: "SHIPPED" },
    ],
    total: 300,
  });
  assert.equal(pass.status, "pass");
  assert.equal(pass.actual, 2);
  assert.deepEqual(pass.missingReferences, []);
  assert.deepEqual(pass.referenceMismatches, []);

  const stale = evaluateManualAcceptanceDataset(probe, {
    shipments: [
      { id: 101, shipment_no: "SIM-SDF-SHIP-001", status: "DRAFT" },
      { id: 102, shipment_no: "OTHER-NUMBER", status: "CANCELLED" },
    ],
    total: 300,
  });
  assert.equal(stale.status, "fail");
  assert.deepEqual(stale.missingReferences, ["102:SIM-SDF-SHIP-002"]);
  assert.deepEqual(stale.referenceMismatches, [
    {
      key: "101:SIM-SDF-SHIP-001",
      fields: { status: { expected: "SHIPPED", actual: "DRAFT" } },
    },
  ]);
});

test("task evidence requires exact source, role, prefix, count, and canonical status distribution", () => {
  const probe = {
    id: "mobile-tasks:sales",
    listKey: "tasks",
    statusField: "task_status_key",
    requiredStatuses: ["READY", "BLOCKED", "DONE"],
    requiredStatusCounts: {
      READY: 14,
      BLOCKED: 3,
      DONE: 3,
    },
    expectedMinimum: 20,
    expectedExact: 20,
    batchEvidence: "exact_task_codes",
    exactSourceType: null,
    exactSourceID: 123456,
    exactTaskCodePrefix: "YS-V5-XS",
    exactOwnerRoleKey: "sales",
    exactTaskGroup: null,
    requiredTaskGroups: ["trial_sales_work"],
    requiredScenarios: [...MANUAL_ACCEPTANCE_ROLE_TASK_SCENARIOS.sales],
  };
  const batchTasks = TASK_STATUSES.map((status, index) => ({
    id: index + 1,
    task_code: `YS-V5-XS-${String(index + 1).padStart(2, "0")}`,
    source_type: null,
    source_id: null,
    owner_role_key: "sales",
    task_group: "trial_sales_work",
    task_status_key: status,
    payload: {
      acceptance_scenario_key:
        MANUAL_ACCEPTANCE_ROLE_TASK_SCENARIOS.sales[
          index % MANUAL_ACCEPTANCE_ROLE_TASK_SCENARIOS.sales.length
        ],
    },
  }));
  const ignoredOldTasks = [
    {
      ...batchTasks[0],
      id: 100,
      task_code: "SIM-YOYOOSUN-UAT-TASK-OLD-SALES-01",
    },
    {
      ...batchTasks[1],
      id: 101,
      owner_role_key: "purchase",
    },
    {
      ...batchTasks[2],
      id: 102,
      source_id: 999999,
    },
  ];
  const pass = evaluateManualAcceptanceDataset(probe, {
    tasks: [...batchTasks, ...ignoredOldTasks],
    total: 203,
  });
  assert.equal(pass.status, "pass");
  assert.equal(pass.actual, 20);
  assert.equal(pass.responseTotal, 203);
  assert.deepEqual(pass.mismatchedStatusCounts, {});
  assert.equal(pass.enoughTaskGroups, true);
  assert.equal(pass.enoughScenarios, true);
  assert.deepEqual(pass.missingScenarios, []);
  assert.deepEqual(pass.unknownScenarios, []);

  const missingScenario = batchTasks.map((item) => ({
    ...item,
    task_code:
      item.payload.acceptance_scenario_key === "delivery_date_reply"
        ? "YS-V5-XS-01"
        : item.task_code,
  }));
  const missingScenarioFailure = evaluateManualAcceptanceDataset(probe, {
    tasks: missingScenario,
    total: 20,
  });
  assert.equal(missingScenarioFailure.status, "fail");
  assert.deepEqual(missingScenarioFailure.missingScenarios, [
    "delivery_date_reply",
  ]);
  assert.deepEqual(missingScenarioFailure.unknownScenarios, []);
  assert.equal(missingScenarioFailure.enoughScenarios, false);

  const unknownScenario = structuredClone(batchTasks);
  unknownScenario[0].task_code = "YS-V5-XS-99";
  const unknownScenarioFailure = evaluateManualAcceptanceDataset(probe, {
    tasks: unknownScenario,
    total: 20,
  });
  assert.equal(unknownScenarioFailure.status, "fail");
  assert.deepEqual(unknownScenarioFailure.unknownScenarios, ["unknown_task"]);

  const unknownTaskGroup = structuredClone(batchTasks);
  unknownTaskGroup[0].task_group = "unknown_group";
  const unknownTaskGroupFailure = evaluateManualAcceptanceDataset(probe, {
    tasks: unknownTaskGroup,
    total: 20,
  });
  assert.equal(unknownTaskGroupFailure.status, "fail");
  assert.deepEqual(unknownTaskGroupFailure.unknownTaskGroups, [
    "unknown_group",
  ]);

  const wrongDistribution = batchTasks.map((item, index) => ({
    ...item,
    task_status_key: index === 14 ? "ready" : item.task_status_key,
  }));
  const distributionFailure = evaluateManualAcceptanceDataset(probe, {
    tasks: wrongDistribution,
    total: 20,
  });
  assert.equal(distributionFailure.status, "fail");
  assert.deepEqual(distributionFailure.missingStatuses, []);
  assert.deepEqual(distributionFailure.mismatchedStatusCounts, {
    READY: { expected: 14, actual: 15 },
    BLOCKED: { expected: 3, actual: 2 },
  });

  const countFailure = evaluateManualAcceptanceDataset(probe, {
    tasks: [...batchTasks, { ...batchTasks[0], id: 200 }],
    total: 21,
  });
  assert.equal(countFailure.status, "fail");
  assert.equal(countFailure.actual, 21);
  assert.equal(countFailure.enoughRecords, false);
});

test("readiness binds unprefixed BOM versions to products and reads WIP quality through its formal list", async () => {
  const source = sourceReport();
  const facts = factReport();
  facts.referenceRecords.qualityInspections.push({
    id: 999_001, inspectionNo: "WIP-777-FINISHED_GOODS", status: "REJECTED",
    sourceType: "PRODUCTION_WIP", sourceID: 777,
  });
  const plan = buildManualAcceptanceReadinessPlan({ sourceReport: source, factReport: facts, taskReport: taskReport() });
  const bom = plan.probes.find((probe) => probe.id === "bom-versions");
  assert.equal(bom.batchEvidence, "exact_references");
  assert.equal(bom.referenceQueries[0].method, "get_bom_version");
  assert.equal(bom.expectedReferences[0].businessNo, "V1");
  const normal = createReadinessFetch({ referenceRecords: facts.referenceRecords });
  const options = localVerificationOptions({ password: "local-demo-password", adminPassword: "local-admin-password", fetchImpl: normal.fetchImpl });
  const report = await verifyManualAcceptanceReadiness(plan, options);
  assert.equal(report.summary.queryChecksPassed, true);
  assert(normal.calls.some((call) => call.method === "list_production_stage_quality_inspections" && call.params.keyword === "WIP-777-FINISHED_GOODS"));
  const wrong = await verifyManualAcceptanceReadiness(plan, {
    ...options,
    fetchImpl: async (url, options) => {
      const response = await normal.fetchImpl(url, options);
      if (options.body && JSON.parse(options.body).method === "get_bom_version") {
        const body = await response.json();
        return okResponse({ bom_version: { ...body.result.data.bom_version, product_id: 999_999 } });
      }
      return response;
    },
  });
  assert.equal(wrong.summary.queryChecksPassed, false);
  assert.equal(wrong.targets.find((target) => target.id === "desktopPages:material-bom").dataStatus, "fail");
});

test("finance detail verification rejects missing, foreign, and changed records", async () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  for (const tamper of [
    () => undefined,
    (record) => ({ ...record, id: record.id + 1_000_000 }),
    (record) => ({ ...record, fact_no: "ANOTHER-BATCH" }),
    (record) => ({ ...record, status: "CANCELLED" }),
  ]) {
    const normal = createReadinessFetch();
    const report = await verifyManualAcceptanceReadiness(
      plan,
      localVerificationOptions({
        password: "local-demo-password",
        adminPassword: "local-admin-password",
        fetchImpl: async (url, options) => {
          const response = await normal.fetchImpl(url, options);
          if (options.body && JSON.parse(options.body).method === "get_finance_fact") {
            const body = await response.json();
            return okResponse({ finance_fact: tamper(body.result.data.finance_fact) });
          }
          return response;
        },
      }),
    );
    assert.equal(report.summary.queryChecksPassed, false);
    assert(report.summary.failedTargetData > 0);
  }
});

test("missing finance review history blocks readiness despite matching production orders", async () => {
  const facts = factReport();
  const plan = buildManualAcceptanceReadinessPlan({ sourceReport: sourceReport(), factReport: facts, taskReport: taskReport() });
  const { fetchImpl } = createReadinessFetch({ missingCosts: true });
  const result = await verifyManualAcceptanceReadiness(plan, localVerificationOptions({
    password: "local-demo-password", adminPassword: "local-admin-password", fetchImpl,
  }));
  assert.equal(result.summary.queryChecksPassed, false);
  assert.equal(result.targets.find((target) => target.id === "desktopPages:production-orders").dataStatus, "fail");
  facts.businessSamples.costReviews[0].production_order_id = 999999;
  assert.throws(() => buildManualAcceptanceReadinessPlan({ factReport: facts }), /不属于本批/u);
});

test("explicit verification reports page data, nine role totals, and honest manual gaps", async () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  const { fetchImpl, calls } = createReadinessFetch();
  const report = await verifyManualAcceptanceReadiness(
    plan,
    localVerificationOptions({
      password: "local-demo-password",
      adminPassword: "local-admin-password",
      fetchImpl,
      now: () => new Date("2026-07-11T10:00:00.000Z"),
    }),
  );

  assert.equal(report.summary.totalTargets, 51);
  assert.equal(
    report.summary.passedTargetData,
    41,
    JSON.stringify(
      report.targets
        .filter((item) => item.dataStatus !== "pass")
        .map((item) => ({
          id: item.id,
          status: item.dataStatus,
          supporting: item.supporting,
        })),
    ),
  );
  assert.equal(report.summary.failedTargetData, 0);
  assert.equal(report.summary.notProvenTargetData, 10);
  assert.equal(report.summary.queryChecksPassed, true);
  assert.equal(report.summary.queryEvidenceComplete, false);
  assert.equal(report.summary.financeFieldEvidenceComplete, true);
  assert.equal(report.financeFieldContract.complete, true);
  assert.equal(report.financeFieldContract.coveragePercent, 100);
  assert.equal(report.summary.browserChecksCompleted, 0);
  assert.equal(report.summary.manualAcceptanceCompleted, false);
  assert.equal(report.summary.mobileRolePages, 9);
  assert.equal(report.summary.mobileTaskTotalActual, 810);
  assert.equal(
    report.reportInputs.taskReport.taskGroupCoverageDigest,
    TASK_CATALOG_SCENARIO_DIGEST,
  );
  assert.equal(report.summary.taskGroupCoverage.complete, true);
  assert.equal(
    report.summary.taskGroupCoverage.catalogScenarioDigest,
    TASK_CATALOG_SCENARIO_DIGEST,
  );
  assert.deepEqual(
    report.summary.taskGroupCoverage.byRole.production.groups
      .trial_production_work.requiredScenarios,
    ["outsourcing_return", "rework", "production_exception"],
  );
  assert.deepEqual(
    new Set(
      Object.values(
        report.summary.taskGroupCoverage.byRole.production.groups,
      ).flatMap((group) => group.requiredScenarios),
    ),
    new Set(MANUAL_ACCEPTANCE_ROLE_TASK_SCENARIOS.production),
  );
  assert.deepEqual(
    report.summary.taskGroupCoverage.byRole.warehouse.groups
      .trial_warehouse_work.missingScenarios,
    [],
  );
  assert.deepEqual(
    new Set(Object.values(report.summary.mobileActualByRole)),
    new Set([90]),
  );
  assert.equal(report.targets.length, 51);
  assert.equal(report.runtimePreflight.environment, "local");
  assert.equal(report.runtimePreflight.customerKey, "yoyoosun");
  assert.equal(
    report.runtimePreflight.configRevision,
    LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
  );
  assert.equal(
    report.targets.find((item) => item.id === "entries:admin-login").actual,
    15,
  );
  assert.equal(
    report.targets.find((item) => item.id === "desktopPages:supplier-checks")
      .supporting[0].statusCounts.POSTED > 0,
    true,
  );
  const productionProbe = report.probes.find(
    (item) => item.id === "production-facts",
  );
  assert.equal(productionProbe.secondaryKinds, 3);
  assert.equal(productionProbe.enoughSecondaryKinds, true);
  assert.deepEqual(productionProbe.missingSecondaryKinds, []);
  const mobileProbes = report.probes.filter((item) =>
    item.id.startsWith("mobile-tasks:"),
  );
  const workflowPageProbes = report.probes.filter((item) =>
    item.id.startsWith("workflow-tasks:"),
  );
  assert.equal(workflowPageProbes.length, 4);
  assert(
    workflowPageProbes.every(
      (item) =>
        item.status === "pass" &&
        item.actual === item.expectedExact &&
        item.batchEvidence === "exact_references" &&
        item.exactTaskGroup &&
        item.params.task_group === item.exactTaskGroup,
    ),
    JSON.stringify(workflowPageProbes, null, 2),
  );
  assert.equal(mobileProbes.length, 9);
  assert(
    mobileProbes.every(
      (item) =>
        item.status === "pass" &&
        item.actual === 90 &&
        item.statusKinds ===
          (item.id === "mobile-tasks:boss" ||
          [
            "mobile-tasks:sales",
            "mobile-tasks:purchase",
            "mobile-tasks:production",
            "mobile-tasks:pmc",
            "mobile-tasks:engineering",
          ].includes(item.id)
            ? 3
            : 4) &&
        Object.keys(item.mismatchedStatusCounts).length === 0,
    ),
  );
  assert.equal(
    report.targets.find((item) => item.id === "desktopPages:global-dashboard")
      .actual,
    report.targets.find((item) => item.id === "desktopPages:sales-orders").actual,
  );
  assert.equal(
    report.targets.find((item) => item.id === "desktopPages:inventory")
      .dataStatus,
    "pass",
  );
  assert.equal(
    report.targets.find(
      (item) => item.id === "desktopPages:quality-inspections",
    ).dataStatus,
    "pass",
  );
  assert.equal(
    report.targets.find((item) => item.id === "desktopPages:production-orders")
      .dataStatus,
    "pass",
  );
  assert(
    report.targets
      .filter((item) => item.catalogGroup === "printWorkspacePages")
      .every((item) => item.dataStatus === "not_proven"),
  );
  assert.equal(report.readyForManualAcceptance, false);
  assert.deepEqual(report, JSON.parse(JSON.stringify(report)));
  assert(!JSON.stringify(report).includes("local-demo-password"));
  assert(!JSON.stringify(report).includes("local-admin-password"));
  assert.deepEqual(
    calls.slice(0, 5).map((item) => item.method),
    [
      "runtime_identity",
      "admin_login",
      "capabilities",
      "get_effective_session",
      "admin_login",
    ],
  );
  assert.equal(calls[1].params.username, "admin");
  assert.equal(calls[1].params.password, "local-admin-password");
  assert(
    calls.some(
      (item) =>
        item.method === "admin_login" &&
        item.params.username === "demo_admin" &&
        item.params.password === "local-demo-password",
    ),
  );
  assert(calls.every((item) => item.redirect === "error"));
  assert(calls.some((item) => item.method === "list_quality_inspections"));
  assert(calls.some((item) => item.method === "list_inventory_balances"));
  assert(calls.some((item) => item.method === "list_inventory_txns"));
  assert(calls.some((item) => item.method === "list_production_orders"));
  const histories = calls.filter((item) => item.method === "list_production_cost_reviews");
  assert.equal(histories.length, 6);
  assert.ok(histories.every(({ params }) => params.period === "2026-12" && params.production_order_id && !("customer_key" in params)));
  assert(calls.some((item) => item.method === "get_finance_fact"));
  assert(
    calls
      .filter((item) => item.method === "get_finance_fact")
      .every((item) => Number.isSafeInteger(item.params.id) && item.params.id > 0),
  );
  assert(!calls.some((item) => item.method === "list_finance_facts"));
  assert(
    calls
      .filter((item) => item.method === "list_production_orders")
      .every((item) => !("customer_key" in item.params)),
  );
  assert(
    calls
      .filter((item) => item.method === "list_stock_reservations")
      .every((item) => item.params.customer_key === "yoyoosun"),
  );
  assert(
    calls
      .filter((item) =>
        [
          "list_quality_inspections",
          "list_inventory_balances",
          "list_inventory_txns",
          "list_production_orders",
          "list_production_facts",
          "list_production_exceptions",
          "list_stock_reservations",
          "list_shipments",
          "list_finance_facts",
        ].includes(item.method),
      )
      .every(
        (item) =>
          !String(item.params.keyword || "").startsWith(
            "SIM-YOYOOSUN-OPFACT-",
          ) &&
          !String(item.params.keyword || "").startsWith("SIM-YOYOOSUN-PQ-"),
      ),
  );
  assert(
    calls
      .filter((item) => item.method === "list_tasks")
      .every((item) => {
        if (item.params.task_group) {
          return (
            [
              "production_scheduling",
              "production_exception",
              "production_exception_decision_approval",
              "shipment_finance_approval",
            ].includes(item.params.task_group) &&
            Boolean(item.params.source_type) &&
            Number(item.params.source_id) > 0 &&
            !("customer_key" in item.params)
          );
        }
        return (
          String(item.params.keyword || "").startsWith("YS-") &&
          !("source_type" in item.params) &&
          !("source_id" in item.params) &&
          Boolean(item.params.owner_role_key) &&
          !("customer_key" in item.params)
        );
      }),
  );
  assert(
    calls.every(({ method }) =>
      /^(?:runtime_identity|admin_login|capabilities|get_effective_session|get_finance_fact|get_bom_version|list_progress|list|list_|rbac_options|audit_logs)/u.test(
        method,
      ),
    ),
  );
});

test("prefix-filtered readiness reads every API page before counting the current batch", async () => {
  const source = sourceReport();
  const currentBatch = records(
    45,
    "lifecycle_status",
    ["DRAFT", "SUBMITTED", "APPROVED", "CLOSED", "CANCELED"],
    "purchase_order_no",
    source.prefix,
  );
  const deferred = currentBatch
    .filter((item) => item.lifecycle_status !== "CANCELED")
    .slice(0, 4);
  const deferredIDs = new Set(deferred.map((item) => item.id));
  const firstPageBatch = currentBatch.filter(
    (item) => !deferredIDs.has(item.id),
  );
  const historical = records(
    159,
    "lifecycle_status",
    ["DRAFT"],
    "purchase_order_no",
    "OLD",
  ).map((item, index) => ({ ...item, id: 10_000 + index }));
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: source,
    factReport: factReport(),
    taskReport: taskReport(),
  });
  const { fetchImpl, calls } = createReadinessFetch({
    purchaseOrderRecords: [...firstPageBatch, ...historical, ...deferred],
  });

  const report = await verifyManualAcceptanceReadiness(
    plan,
    localVerificationOptions({
      password: "local-demo-password",
      adminPassword: "local-admin-password",
      fetchImpl,
      now: () => new Date("2026-07-11T10:00:00.000Z"),
    }),
  );

  const probe = report.probes.find((item) => item.id === "purchase-orders");
  assert.equal(probe.status, "pass", JSON.stringify(probe));
  assert.equal(probe.actual, 45);
  assert.equal(probe.responseReturned, 204);
  assert.deepEqual(
    calls
      .filter((call) => call.method === "list_purchase_orders")
      .map((call) => call.params.offset),
    [0, 200],
  );
});

test("CLI requires an explicit backend for verification and stays read-only", async () => {
  assert.deepEqual(parseManualAcceptanceReadinessArgs([]), {
    verify: false,
    backendURL: "",
    databaseName: "",
    sourceReport: "",
    factReport: "",
    taskReport: "",
    out: "",
    format: "json",
    help: false,
  });
  assert.throws(
    () => parseManualAcceptanceReadinessArgs(["--verify"]),
    /必须同时提供 --backend-url/u,
  );
  const parsed = parseManualAcceptanceReadinessArgs([
    ...localVerifyArgs(),
    "--task-report",
    "output/task-report.json",
    "--format",
    "markdown",
  ]);
  assert.equal(parsed.verify, true);
  assert.equal(parsed.taskReport, "output/task-report.json");
  assert.equal(parsed.format, "markdown");
  const help = await runManualAcceptanceReadinessCli(["--help"]);
  assert.match(help.text, /MANUAL_ACCEPTANCE_ADMIN_PASSWORD/u);
  assert.match(help.text, /超级管理员 admin/u);
  assert.match(help.text, /本地使用 demo_admin，133 使用 uat_admin/u);
});

test("CLI verification uses strict non-green exit codes for not-proven and wrong-batch evidence", async () => {
  const normalRuntime = createReadinessFetch();
  const normal = await runManualAcceptanceReadinessCli(localVerifyArgs(), {
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
    password: "local-demo-password",
    adminPassword: "local-admin-password",
    targetConfirmation: localTargetConfirmation(),
    fetchImpl: normalRuntime.fetchImpl,
  });
  assert.equal(normal.report.summary.failedTargetData, 0);
  assert(normal.report.summary.notProvenTargetData > 0);
  assert.equal(normal.report.summary.queryEvidenceComplete, false);
  assert.equal(normal.exitCode, 1);

  const wrongBatchRuntime = createReadinessFetch({ taskSourceID: 999999 });
  const wrongBatch = await runManualAcceptanceReadinessCli(localVerifyArgs(), {
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
    password: "local-demo-password",
    adminPassword: "local-admin-password",
    targetConfirmation: localTargetConfirmation(),
    fetchImpl: wrongBatchRuntime.fetchImpl,
  });
  assert(wrongBatch.report.summary.failedTargetData > 0);
  assert.equal(wrongBatch.exitCode, 1);

  const noTaskRuntime = createReadinessFetch();
  const noTask = await runManualAcceptanceReadinessCli(localVerifyArgs(), {
    sourceReport: sourceReport(),
    factReport: factReport(),
    password: "local-demo-password",
    adminPassword: "local-admin-password",
    targetConfirmation: localTargetConfirmation(),
    fetchImpl: noTaskRuntime.fetchImpl,
  });
  assert.equal(noTask.exitCode, 1);
  assert.equal(noTask.report.summary.mobileTaskTotalActual, null);
  assert(
    noTaskRuntime.calls
      .filter((item) => item.method === "list_tasks")
      .every((item) => Boolean(item.params.task_group)),
  );
});

test("CLI and exported verification reject external backends before the first fetch", async () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    throw new Error("external backend must not be called");
  };

  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(plan, {
        backendURL: "https://example.com",
        databaseName: LOCAL_DATABASE_NAME,
        targetConfirmation: localTargetConfirmation(),
        password: "local-demo-password",
        adminPassword: "local-admin-password",
        fetchImpl,
      }),
    /registered system-trusted TLS origin|完全一致/u,
  );
  await assert.rejects(
    () =>
      runManualAcceptanceReadinessCli(
        [
          "--verify",
          "--backend-url",
          "http://127.0.0.1.example.com:8310",
          "--database-name",
          LOCAL_DATABASE_NAME,
        ],
        {
          sourceReport: sourceReport(),
          factReport: factReport(),
          taskReport: taskReport(),
          password: "local-demo-password",
          adminPassword: "local-admin-password",
          targetConfirmation: localTargetConfirmation(),
          fetchImpl,
        },
      ),
    /registered system-trusted TLS origin|完全一致/u,
  );
  assert.equal(fetchCalls, 0);
});

test("registered customer-trial-133 verification requires explicit confirmation and attestation", async () => {
  const backendURL = "https://demo.yoyoosun.net";
  const target = "customer-trial-133";
  const remoteRuntime = {
    environment: "remote",
    customerKey: "yoyoosun",
    configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
    configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
    configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
    configDatasetVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    configTarget: CUSTOMER_TRIAL_133_TARGET,
    source: "active_customer_config_revision",
    targetAttestation: {
      source: "out-of-band",
      release: "929ec0b3a563bec0796274d033a97277519bcb51",
      migration: "20260927100348",
    },
  };
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport({
      target,
      backendURL,
      runtime: remoteRuntime,
      dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
      runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
      prefix: "YS5",
    }),
    factReport: factReport({
      target,
      backendURL,
      runtime: remoteRuntime,
      dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
      runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    }),
    taskReport: taskReport({
      target,
      backendURL,
      dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
      runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    }),
  });
  const targetConfirmation = `APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA:${CUSTOMER_TRIAL_133_TARGET}:${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}:${CURRENT_MANUAL_ACCEPTANCE_RUN_ID}`;
  const targetAttestation = {
    target,
    origin: backendURL,
    customerKey: "yoyoosun",
    environment: "prod",
    release: "929ec0b3a563bec0796274d033a97277519bcb51",
    migration: "20260927100348",
    debug: {
      seedEnabled: false,
      seedAllowed: false,
      cleanupEnabled: false,
      cleanupAllowed: false,
      businessDataClearEnabled: false,
      businessDataClearAllowed: false,
    },
  };
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(plan, {
        backendURL,
        databaseName: CUSTOMER_TRIAL_133_DATABASE,
        password: "12345678",
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error("missing target confirmation must fail before fetch");
        },
      }),
    /MANUAL_ACCEPTANCE_TARGET_CONFIRM/u,
  );
  assert.equal(fetchCalls, 0);

  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(plan, {
        backendURL,
        databaseName: CUSTOMER_TRIAL_133_DATABASE,
        password: "12345678",
        targetConfirmation,
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error("missing attestation must fail before fetch");
        },
      }),
    /attestation is required/u,
  );
  assert.equal(fetchCalls, 0);

  const remote = createReadinessFetch({
    runtimeEnvironment: "remote",
    configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
    configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
    configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
    configDatasetVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    configTarget: CUSTOMER_TRIAL_133_TARGET,
  });
  const report = await verifyManualAcceptanceReadiness(plan, {
    backendURL,
    databaseName: CUSTOMER_TRIAL_133_DATABASE,
    password: "12345678",
    targetConfirmation,
    targetAttestation,
    fetchImpl: remote.fetchImpl,
  });
  assert.equal(report.runtimePreflight.target, target);
  assert.equal(report.runtimePreflight.environment, "remote");
  assert.equal(
    report.runtimePreflight.configRevision,
    CUSTOMER_TRIAL_133_CONFIG_REVISION,
  );
  assert.equal(
    remote.calls.some((item) => item.method === "capabilities"),
    false,
  );
  assert.equal(
    remote.calls.some(
      (item) =>
        item.method === "admin_login" && item.params.username === "admin",
    ),
    false,
  );
});

test("local and 133 database mismatches stop before the first network request", async () => {
  const localPlan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  let fetchCalls = 0;
  const failIfFetched = async () => {
    fetchCalls += 1;
    throw new Error("database mismatch must stop before fetch");
  };
  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(localPlan, {
        backendURL: LOCAL_BACKEND_URL,
        databaseName: "plush_erp_acceptance_20260716_other_dev",
        targetConfirmation: localTargetConfirmation(),
        password: "local-demo-password",
        adminPassword: "local-admin-password",
        fetchImpl: failIfFetched,
      }),
    /--backend-url 和 --database-name 必须与业务记录报告完全一致/u,
  );

  const backendURL = "https://demo.yoyoosun.net";
  const remoteRuntime = {
    environment: "remote",
    customerKey: "yoyoosun",
    configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
    configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
    configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
    configDatasetVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    configTarget: CUSTOMER_TRIAL_133_TARGET,
    source: "active_customer_config_revision",
    targetAttestation: {
      source: "out-of-band",
      release: "929ec0b3a563bec0796274d033a97277519bcb51",
      migration: "20260927100348",
    },
  };
  const remotePlan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport({
      target: CUSTOMER_TRIAL_133_TARGET,
      backendURL,
      runtime: remoteRuntime,
    }),
    factReport: factReport({
      target: CUSTOMER_TRIAL_133_TARGET,
      backendURL,
      runtime: remoteRuntime,
    }),
    taskReport: taskReport({
      target: CUSTOMER_TRIAL_133_TARGET,
      backendURL,
    }),
  });
  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(remotePlan, {
        backendURL,
        databaseName: "plush_erp_uat_wrong",
        password: "trial-demo-password",
        fetchImpl: failIfFetched,
      }),
    /requires databaseName=/u,
  );
  assert.equal(fetchCalls, 0);
});

test("verification requires the local super-admin credential before authentication or business requests", async () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  const previous = process.env.MANUAL_ACCEPTANCE_ADMIN_PASSWORD;
  delete process.env.MANUAL_ACCEPTANCE_ADMIN_PASSWORD;
  let fetchCalls = 0;
  try {
    await assert.rejects(
      () =>
        verifyManualAcceptanceReadiness(
          plan,
          localVerificationOptions({
            password: "local-demo-password",
            fetchImpl: async (_url, options) => {
              fetchCalls += 1;
              if (options.body) {
                throw new Error(
                  "missing admin credential must fail before authentication",
                );
              }
              return {
                ok: true,
                status: 200,
                redirected: false,
                headers: {
                  get: (name) =>
                    name === "X-ERP-Runtime-Identity-Proof"
                      ? "matched-v1"
                      : null,
                },
                async text() {
                  return "runtime identity matched";
                },
              };
            },
          }),
        ),
      /MANUAL_ACCEPTANCE_ADMIN_PASSWORD/u,
    );
  } finally {
    if (previous === undefined) {
      delete process.env.MANUAL_ACCEPTANCE_ADMIN_PASSWORD;
    } else {
      process.env.MANUAL_ACCEPTANCE_ADMIN_PASSWORD = previous;
    }
  }
  assert.equal(fetchCalls, 1);
});

test("runtime preflight rejects unsafe environment or missing active revision before other account logins", async () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  const production = createReadinessFetch({ runtimeEnvironment: "production" });
  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(
        plan,
        localVerificationOptions({
          password: "local-demo-password",
          adminPassword: "local-admin-password",
          fetchImpl: production.fetchImpl,
        }),
      ),
    /environment=production/u,
  );
  assert.deepEqual(
    production.calls.map((item) => item.method),
    ["runtime_identity", "admin_login", "capabilities"],
  );

  const missingRevision = createReadinessFetch({ configRevision: "" });
  const localhostBackendURL = "http://localhost:8310";
  const localhostPlan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport({ backendURL: localhostBackendURL }),
    factReport: factReport({ backendURL: localhostBackendURL }),
    taskReport: taskReport({ backendURL: localhostBackendURL }),
  });
  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(localhostPlan, {
        backendURL: localhostBackendURL,
        databaseName: LOCAL_DATABASE_NAME,
        targetConfirmation: localTargetConfirmation(),
        password: "local-demo-password",
        adminPassword: "local-admin-password",
        fetchImpl: missingRevision.fetchImpl,
      }),
    /active customer configuration|已激活配置版本/u,
  );
  assert.deepEqual(
    missingRevision.calls.map((item) => item.method),
    [
      "runtime_identity",
      "admin_login",
      "capabilities",
      "get_effective_session",
    ],
  );
});

test("verification rejects a redirected response even with a custom fetch", async () => {
  const backendURL = "http://[::1]:8310";
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport({ backendURL }),
    factReport: factReport({ backendURL }),
    taskReport: taskReport({ backendURL }),
  });
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      verifyManualAcceptanceReadiness(plan, {
        backendURL,
        databaseName: LOCAL_DATABASE_NAME,
        targetConfirmation: localTargetConfirmation(),
        password: "local-demo-password",
        adminPassword: "local-admin-password",
        fetchImpl: async (_url, options) => {
          fetchCalls += 1;
          if (!options.body) {
            return runtimeIdentityResponse();
          }
          return {
            ...okResponse({ access_token: "token-admin" }),
            redirected: true,
          };
        },
      }),
    /拒绝重定向响应/u,
  );
  assert.equal(fetchCalls, 2);
});

test("customer-facing report uses ordinary business wording", async () => {
  const plan = buildManualAcceptanceReadinessPlan({
    sourceReport: sourceReport(),
    factReport: factReport(),
    taskReport: taskReport(),
  });
  const { fetchImpl } = createReadinessFetch();
  const report = await verifyManualAcceptanceReadiness(
    plan,
    localVerificationOptions({
      password: "local-demo-password",
      adminPassword: "local-admin-password",
      fetchImpl,
    }),
  );
  const markdown = renderManualAcceptanceReadinessMarkdown(report);

  assert.match(markdown, /# 全页面手动验收就绪核验/u);
  assert.match(markdown, /九个岗位任务合计：810 \/ 810/u);
  assert.match(markdown, /尚未证明/u);
  assert.match(markdown, /人工验收：未完成/u);
  assert.match(markdown, /页面操作已完成：0 \/ 51/u);
  assert.doesNotMatch(
    markdown,
    /Workflow|Fact|JSON-RPC|RBAC|schema|raw\s*id|甲方/iu,
  );
});
