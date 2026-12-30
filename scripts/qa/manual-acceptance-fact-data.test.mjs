import { MANUAL_ACCEPTANCE_PAYMENT_SCENARIOS } from "./manual-acceptance-finance-scenarios.mjs";
import { prepareFormCoverageShipment, prepareFormCoverageTaskPhotos, verifyFormCoverageWarehouseWork } from "./manual-acceptance-form-coverage.mjs";
import { manualAcceptanceFollowupCode } from "./manual-acceptance-followup-identity.mjs";
import { MANUAL_ACCEPTANCE_CORE_CONTRACT } from "./manual-acceptance-core-contract.mjs";
import { costReviews, deliveryChanges, invoiceChecks, planAdjustment, sourceAdjustments, verifyPostedReceiptPrices } from "./manual-acceptance-business-samples.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  numeric20Scale6Units,
  numeric20Scale6TextFromUnits,
} from "../../web/src/erp/utils/numeric20Scale6.mjs";
import { exceptionChainFixture } from "./test-fixtures/manual-acceptance-exception-chains.mjs";
import {
  cashPaymentReferences,
  wipExceptionReferences,
} from "./test-fixtures/manual-acceptance-state-samples.mjs";

import { manualAcceptanceFactRole, manualAcceptanceFactRPCCall } from "./manual-acceptance-fact-rpc.mjs";

import {
  MANUAL_ACCEPTANCE_FACT_REQUIRED_MODULES,
  MANUAL_ACCEPTANCE_FACT_CONFIRM_PHRASE,
  SOURCE_DRIVEN_FACT_REPORT_CONTRACT,
  assertManualAcceptanceAdminProfile,
  applyManualAcceptanceFinanceLifecycle,
  transitionManualAcceptanceFinancePayment,
  applyManualAcceptanceFactPlan,
  buildManualAcceptanceFactPlan,
  receiptSourcePurchaseOrderParams,
  coverageProductionStockRPC,
  ensureManualAcceptanceProductionExceptionApproval,
  ensureReceiptQualities,
  ensureFinanceCreditNoteSpecimens,
  ensureManualAcceptanceQualityCorrections,
  assertReceiptMatchesPlan,
  manualAcceptanceFactRPCParams,
  mergeManualAcceptanceFactReferences,
  readFinalManualAcceptanceFinanceFacts,
  readManualAcceptanceFinalInventoryReferences,
  readManualAcceptanceFulfillmentHandoffs,
  parseManualAcceptanceFactArgs,
  readPurchaseReceiptQualities,
  readManualAcceptanceSalesPlan,
  reuseOrApplyManualAcceptanceFactPhase,
  sourceDrivenPhaseIdentitySpecs,
  validatePurchaseCorrectionRecord,
  validateProductionPhasePartialRecords,
  validateProductionPhaseRecords,
  validateSalesPhaseRecords,
  validateSalesPhasePartialRecords,
  verifyReceiptQualities,
  verifyManualAcceptanceFactPlan,
} from "./manual-acceptance-fact-data.mjs";
import { MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES } from "./manual-acceptance-source-data.mjs";
import { requireWorkflowTaskMutationParams } from "../../web/src/erp/utils/workflowTaskMutation.mjs";
import {
  buildSourceDrivenFactPlan,
  executeProductionWIPAction,
  manualAcceptanceBusinessNo,
} from "./manual-acceptance-source-driven-facts.mjs";
import { evaluateManualAcceptanceOutsourcingInventoryCoverage } from "./manual-acceptance-fact-report-contract.mjs";
import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  CUSTOMER_TRIAL_133_DATABASE,
  manualAcceptanceTargetConfirmation,
} from "./manual-acceptance-target-policy.mjs";
import { runtimeIdentityResponse } from "./test-fixtures/runtime-identity.mjs";

const DATA_VERSION = CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION;
const RUN_ID = CURRENT_MANUAL_ACCEPTANCE_RUN_ID;
const DATASET_KEY = "yoyoosun-manual-acceptance";
const LOCAL_BACKEND_URL = "http://127.0.0.1:8310";
const LOCAL_DATABASE_NAME = "plush_erp_acceptance_local_fixture_dev";

test("sales photo follow-ups check creator, stable task code and instructions before changing state", async () => {
  const runId = "20261229-V10";
  const orderNo = "YS10-FM-007";
  const actorIDs = { pmc: 5, sales: 6 };
  const roleUsers = { pmc: "demo_pmc", sales: "demo_sales" };
  const photoBytes = Buffer.from("synthetic image");
  const imageHash = createHash("sha256").update(photoBytes).digest("hex");
  const photo = { key: "primary", productId: 30, code: "YS10-FM-CP-2", image: { id: 71, sha256: imageHash },
    photos: [{ slotKey: "primary", attachmentId: 71, sha256: imageHash }], task: "核对主图" };
  const ownedCode = (key) => manualAcceptanceFollowupCode(actorIDs.pmc, `manual-acceptance:${runId}:${key}`);
  const task = {
    id: 21, task_no: "RW-021", source_type: "sales_order", source_id: 31, source_no: orderNo,
    created_by: actorIDs.pmc, task_group: "business_followup", version: 1, task_status_key: "ready",
    created_at: 100, due_at: 200,
    display_context: { available: true, items: [{ kind: "product", product_id: 30, image_attachment_id: 71, has_product_images: true }] },
  };
  const engineering = { ...task, task_name: photo.task, owner_role_key: "engineering", task_code: ownedCode("form-photo:primary"), payload: { description: "按订单上的产品资料办理。" } };
  const sales = {
    ...task, id: 22, owner_role_key: "sales", assignee_id: actorIDs.sales,
    task_name: "核对外箱唛头与产品图", task_code: ownedCode("form-task-information:ready"),
    payload: { description: "对照本单的产品照片、款号和装箱说明，确认外箱唛头可用于打样。" },
  };
  const blocked = {
    ...sales, id: 23, task_name: "确认包装文字与交货要求", task_code: ownedCode("form-task-information:blocked"),
    payload: { description: "现场重新定义的任务说明。" },
  };
  const methods = [];
  const rpc = async ({ actor, method, params }) => {
    methods.push(method);
    if (method === "me") return { id: actorIDs[actor], username: roleUsers[actor] };
    if (method === "download_attachment") return { attachment: { content_base64: photoBytes.toString("base64") } };
    if (method === "get_task_board") return { lanes: [{ tasks: [engineering, { ...engineering, id: 90, task_code: "MANUAL-ENG" }] }] };
    if (method === "list_tasks") {
      const owned = [sales, blocked].find((row) => row.task_code === params.keyword);
      return { tasks: [{ ...owned, id: 91, task_code: "MANUAL-SALES", created_by: 88 }, owned] };
    }
    if (method === "get_task") return { task: sales };
    if (method === "list_task_events") return { items: [{ to_status_key: "ready" }] };
    assert.fail(`unexpected ${method}`);
  };
  await assert.rejects(
    prepareFormCoverageTaskPhotos({
      plan: { runId, roleUsers, anchorDate: "2026-12-29" }, rpc, apply: true,
      sources: [{ mediaCase: "primary", salesOrder: { id: 31, orderNo }, lines: [{ productId: 30 }] }], media: [photo],
    }),
    /确认包装文字与交货要求 task instructions differ/u,
  );
  assert.ok(!methods.some((method) => /^(?:create|block|complete)_/u.test(method)));
});

test("finance rejection uses the formal reject payload and does not execute the payment", async () => {
  const payment = {
    id: 1,
    payment_no: "FK-REJECT",
    status: "DRAFT",
    version: 1,
  };
  const node = {
    id: 21,
    process_instance_id: 11,
    node_key: "finance_payment_approval",
    status: "active",
    version: 1,
  };
  const task = {
    id: 31,
    process_instance_id: 11,
    process_node_instance_id: 21,
    task_status_key: "ready",
    version: 1,
  };
  let writes = 0;
  const rpc = async ({ actor, method, params }) => {
    if (method === "get_finance_payment_approval_process")
      return structuredClone({
        source_readback: payment,
        process_context: { process_instance: { id: 11 }, nodes: [node] },
      });
    if (method === "list_tasks") return { tasks: [structuredClone(task)] };
    if (method === "reject_task_action") {
      assert.equal(actor, "boss");
      requireWorkflowTaskMutationParams("reject", params, {
        requireIdempotencyKey: true,
      });
      assert.equal(params.payload.process_decision, undefined);
      payment.status = "REJECTED";
      node.status = "completed";
      task.task_status_key = "rejected";
      task.version++;
      writes++;
      return { task: structuredClone(task) };
    }
    assert.fail(`rejection must not call payment execution: ${method}`);
  };
  assert.equal(
    (
      await transitionManualAcceptanceFinancePayment({
        rpc,
        payment: structuredClone(payment),
        desiredStatus: "REJECTED",
      })
    ).status,
    "REJECTED",
  );
  await transitionManualAcceptanceFinancePayment({
    rpc,
    payment: structuredClone(payment),
    desiredStatus: "REJECTED",
  });
  assert.equal(writes, 1);
});

test("advance and refund posting use the explicit cash-only command and no allocations", async () => {
  for (const kind of ["ADVANCE", "REFUND"]) {
    const payment = { id: 1, payment_no: `${kind}-1`, kind, status: "APPROVED", version: 2 };
    const execution = { id: 22, process_instance_id: 11, node_key: "finance_payment_execution", status: "completed", version: 2 };
    const post = { id: 23, process_instance_id: 11, node_key: "post_finance_payment", status: "active", version: 1 };
    let writes = 0;
    const rpc = async ({ actor, method, params }) => {
      if (method === "get_finance_payment_approval_process") return structuredClone({ source_readback: payment, process_context: { process_instance: { id: 11 }, nodes: [execution, post] } });
      if (method === "execute_finance_payment_post") {
        assert.equal(actor, "finance");
        assert.equal(params.cash_only, true);
        assert.deepEqual(params.allocations, []);
        payment.status = "POSTED"; post.status = "completed"; writes++;
        return { source_readback: structuredClone(payment) };
      }
      if (method === "get_finance_payment") return { payment: structuredClone(payment) };
      assert.fail(`cash posting must not write a finance fact or allocation: ${method}`);
    };
    assert.equal((await transitionManualAcceptanceFinancePayment({ rpc, payment: structuredClone(payment), desiredStatus: "POSTED" })).status, "POSTED");
    await transitionManualAcceptanceFinancePayment({ rpc, payment: structuredClone(payment), desiredStatus: "POSTED" });
    assert.equal(writes, 1);
  }
});

test("runtime admin guard consumes the formal top-level auth.me profile", () => {
  assert.deepEqual(
    assertManualAcceptanceAdminProfile({
      id: 1,
      username: "admin",
      is_super_admin: true,
      disabled: false,
    }),
    {
      id: 1,
      username: "admin",
      is_super_admin: true,
      disabled: false,
    },
  );
  for (const profile of [
    { username: "admin", is_super_admin: false, disabled: false },
    { username: "admin", is_super_admin: true, disabled: true },
    { admin: { username: "admin", is_super_admin: true, disabled: false } },
  ]) {
    assert.throws(
      () => assertManualAcceptanceAdminProfile(profile),
      /enabled local super admin/u,
    );
  }
});

test("alternateWarehouseLine uses admin only for warehouse stock work and keeps CK841 with sales", async () => {
  const plan = { productWarehouse: { id: 4 }, anchorDate: "2026-12-01", prefix: "YS10", runId: "form" };
  const scopedWarehouses = new Set([1, 2, 3, 4]);
  const alternateWarehouseLine = 1;
  const stock = [1, 2, 3].map((lineNo) => ({
    checkpoint: "ready", warehouseId: lineNo === alternateWarehouseLine ? 5 : plan.productWarehouse.id,
    salesOrderItemId: lineNo, productId: 10, productSkuId: 20 + lineNo, unitId: 1, lotId: 30 + lineNo, quantity: "1",
  }));
  const roles = [];
  const rpc = async ({ actor, domain, method, params }) => {
    const role = actor || manualAcceptanceFactRole(domain, method, params);
    if (role === "warehouse" && !scopedWarehouses.has(stock[0].warehouseId)) throw new Error("40304");
    roles.push(role);
    return {};
  };
  assert.equal(coverageProductionStockRPC(rpc, plan, stock[1].warehouseId), rpc);
  const cross = coverageProductionStockRPC(rpc, plan, stock[0].warehouseId);
  const transfer = { action: "TRANSFER_TO_NEXT_OPERATION", finished_goods_receipt_id: 11 };
  await assert.rejects(executeProductionWIPAction(rpc, transfer, "HANDWORK"), /40304/u);
  await executeProductionWIPAction(cross, transfer, "HANDWORK");
  await executeProductionWIPAction(cross, { action: "CONFIRM_PACKAGING_MATERIAL" }, "PACKAGING");
  for (const action of ["ASSIGN_EXECUTION", "START_OPERATION", "COMPLETE_OPERATION"]) {
    await executeProductionWIPAction(cross, { action }, "PACKAGING");
  }
  assert.deepEqual(roles, ["admin", "sales", "admin", "admin", "admin"]);
  roles.length = 0;
  for (const method of ["list_inventory_lots", "list_inventory_balances", "list_inventory_txns"]) {
    await cross({ domain: "inventory", method });
  }
  await cross({ actor: "warehouse", domain: "operational_fact", method: "confirm_production_rework_handover" });
  await cross({ domain: "quality", method: "pass_quality_inspection" });
  await executeProductionWIPAction(cross, { action: "ASSIGN_EXECUTION" }, "HANDWORK");
  assert.deepEqual(roles, ["admin", "admin", "admin", "admin", "quality", "production"]);

  const orders = [{ id: 7, orderNo: "SO", customerId: 8, deliverySnapshot: { address: "园区" }, stock }];
  assert.deepEqual(await verifyFormCoverageWarehouseWork({ orders, rpc }), []);
  let shipment;
  const draft = await prepareFormCoverageShipment({
    plan, orders, apply: true, businessNo: (_, code, sequence) => code + sequence,
    rpc: async ({ actor, method, params }) => {
      assert.equal(actor, "sales");
      if (method === "list_shipments") return { shipments: [] };
      if (method === "create_shipment_with_items") shipment = {
        ...params, id: 9, status: "DRAFT",
        items: params.items.map((item, index) => ({ ...item, id: index + 1 })),
      };
      else assert.equal(method, "get_shipment");
      return { shipment };
    },
  });
  assert.equal(draft.shipmentNo, "CK841");
  assert.deepEqual(draft.warehouseIds, [5, 4]);
});

test("routed WIP writes use production, warehouse and sales roles and keep customer_key out of the strict WIP contract", () => {
  assert.equal(
    manualAcceptanceFactRole("production_wip", "execute_production_wip_action"),
    "production",
  );
  assert.equal(
    manualAcceptanceFactRole(
      "production_wip",
      "execute_production_wip_action",
      { action: "RECEIVE_OUTSOURCING_RETURN" },
    ),
    "warehouse",
  );
  assert.equal(
    manualAcceptanceFactRole(
      "production_wip",
      "execute_production_wip_action",
      { action: "CONFIRM_PACKAGING_MATERIAL" },
    ),
    "sales",
  );
  assert.deepEqual(
    manualAcceptanceFactRPCParams(
      "production_wip",
      "execute_production_wip_action",
      {
        action: "START_OPERATION",
        production_order_id: 1,
        production_wip_batch_id: 2,
        expected_version: 3,
        idempotency_key: "wip-start",
      },
    ),
    {
      action: "START_OPERATION",
      production_order_id: 1,
      production_wip_batch_id: 2,
      expected_version: 3,
      idempotency_key: "wip-start",
    },
  );
});

test("RPC retries only bounded HTTP 429 responses and honors Retry-After", async () => {
  let calls = 0;
  const waits = [];
  const result = await manualAcceptanceFactRPCCall({
    backendURL: "http://127.0.0.1:8300",
    domain: "operational_fact",
    method: "list_production_facts",
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return {
          status: 429,
          ok: false,
          redirected: false,
          headers: { get: () => "0.1" },
        };
      }
      if (calls === 2) {
        return {
          status: 429,
          ok: false,
          redirected: false,
          headers: { get: () => null },
        };
      }
      return {
        status: 200,
        ok: true,
        redirected: false,
        headers: { get: () => null },
        json: async () => ({ result: { code: 0, data: { total: 0 } } }),
      };
    },
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
    },
  });
  assert.deepEqual(result, { total: 0 });
  assert.equal(calls, 3);
  assert.deepEqual(waits, [100, 500]);
});

test("RPC does not retry non-throttle HTTP failures", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      manualAcceptanceFactRPCCall({
        backendURL: "http://127.0.0.1:8300",
        domain: "operational_fact",
        method: "list_production_facts",
        fetchImpl: async () => {
          calls += 1;
          return {
            status: 500,
            ok: false,
            redirected: false,
            headers: { get: () => null },
          };
        },
        sleep: async () => {
          throw new Error("non-throttle failures must not sleep");
        },
      }),
    /HTTP 500/u,
  );
  assert.equal(calls, 1);
});

function sourceReport({ remote = false } = {}) {
  const material = {
    id: 101,
    code: "MAT-101",
    name: "米白短毛绒",
    supplierId: 201,
  };
  const productionCandidate = {
    salesOrder: {
      id: 501,
      orderNo: "SO-501",
      status: "ACTIVE",
      customerId: 601,
      customerSnapshot: "东莞美悦礼品",
      paymentTermDays: 30,
    },
    item: {
      id: 701,
      productId: 801,
      productSkuId: 901,
      unitId: 1001,
      orderedQuantity: "300",
      unitPrice: "128.88",
    },
    bom: {
      id: 1101,
      version: "BOM-01",
      status: "ACTIVE",
      items: [
        {
          id: 1201,
          materialId: material.id,
          unitId: 1001,
          quantity: "1",
          lossRate: "0",
        },
      ],
    },
  };
  const outsourcingMaterialCandidate = {
    order: { id: 1301, orderNo: "OS-1301", status: "CONFIRMED" },
    item: {
      outsourcingOrderItemId: 1401,
      subjectType: "MATERIAL",
      subjectId: material.id,
      materialId: material.id,
      unitId: 1001,
      quantity: "300",
    },
  };
  const outsourcingProductCandidate = {
    order: { id: 1301, orderNo: "OS-1301", status: "CONFIRMED" },
    item: {
      outsourcingOrderItemId: 1402,
      subjectType: "PRODUCT",
      subjectId: productionCandidate.item.productId,
      productId: productionCandidate.item.productId,
      productSkuId: productionCandidate.item.productSkuId,
      unitId: 1001,
      quantity: "300",
    },
  };
  return {
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    datasetKey: DATASET_KEY,
    dataVersion: DATA_VERSION,
    runId: RUN_ID,
    target: remote ? "customer-trial-133" : "local-dev",
    backendURL: remote ? "https://demo.yoyoosun.net" : LOCAL_BACKEND_URL,
    databaseName: remote ? CUSTOMER_TRIAL_133_DATABASE : LOCAL_DATABASE_NAME,
    semanticDigest: "digest-v2",
    prefix: "YS5",
    anchorDate: "2026-07-15",
    runtime: {
      target: remote ? "customer-trial-133" : "local-dev",
      environment: remote ? "prod" : "dev",
      customerKey: "yoyoosun",
      configRevision: "runtime-v2",
      ...(remote
        ? {
            targetAttestation: {
              source: "out-of-band",
              release: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              migration: "20260927100348",
            },
          }
        : {}),
    },
    referenceRecords: {
      units: [{ id: 1001, code: "EA", name: "个", precision: 0 }],
      materials: [material],
      suppliers: [{ id: 201, code: "SUP-201", name: "嘉顺布行" }],
      warehouses: [
        {
          id: 301,
          code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.material,
          name: "材料仓",
        },
        {
          id: 302,
          code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.product,
          name: "成品仓",
        },
      ],
      purchaseOrders: Array.from({ length: 9 }, (_, offset) => ({
        id: 400 + offset,
        orderNo: `PO-${offset + 1}`,
        status: "APPROVED",
        supplierId: 201,
        supplierName: "嘉顺布行",
        items: [
          {
            purchaseOrderItemId: 500 + offset,
            materialId: material.id,
            unitId: 1001,
            quantity: "100",
          },
        ],
      })),
      sourceDrivenFacts: {
        datasetKey: DATASET_KEY,
        dataVersion: DATA_VERSION,
        runId: RUN_ID,
        sourceCandidates: {
          productionCandidates: [productionCandidate],
          productionWIPOutsourcingCandidates: Array.from(
            { length: 45 },
            (_, offset) => ({
              productionCandidateOffset: offset,
              order: {
                id: 1310 + offset,
                orderNo: `OS-WIP-${offset}`,
                status: "CONFIRMED",
              },
              item: {
                outsourcingOrderItemId: 1410 + offset,
                subjectType: "MATERIAL",
                subjectId: material.id,
                materialId: material.id,
                processId: 1501,
                unitId: 1001,
                quantity: "3",
              },
            }),
          ),
          outsourcingCandidates: [
            outsourcingMaterialCandidate,
            outsourcingProductCandidate,
          ],
          salesCandidates: Array.from({ length: 25 }, (_, offset) => ({
            order: productionCandidate.salesOrder,
            item: {
              ...productionCandidate.item,
              id: productionCandidate.item.id + offset,
            },
          })),
          purchaseCandidates: [],
          warehouses: [
            {
              id: 301,
              code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.material,
              name: "材料仓",
            },
            {
              id: 302,
              code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.product,
              name: "成品仓",
            },
          ],
        },
        phaseReadiness: {
          production: {
            status: "blocked",
            reason: "awaiting posted material lot",
          },
          outsourcing: {
            status: "blocked",
            reason: "awaiting posted material lot",
          },
          sales: { status: "blocked", reason: "awaiting completion lot" },
          purchase: {
            status: "unsupported",
            reason: "awaiting posted receipt",
          },
        },
      },
    },
  };
}

function fakeRecords(count, start, fields = {}) {
  return Array.from({ length: count }, (_, offset) => ({
    id: start + offset,
    ...fields,
  }));
}

function purchaseStage() {
  const receiptStatuses = ["DRAFT", "POSTED", "CANCELLED"];
  const qualityStatuses = [
    "DRAFT",
    "SUBMITTED",
    "PASSED",
    "REJECTED",
    "CANCELLED",
  ];
  const correctionStatuses = ["DRAFT", "POSTED", "CANCELLED"];
  return {
    purchaseReceipts: fakeRecords(63, 1000).map((item, offset) => ({
      ...item,
      receipt_no: `PR-${offset}`,
      status: receiptStatuses[offset % receiptStatuses.length],
    })),
    purchaseReturns: fakeRecords(12, 2000).map((item, offset) => ({
      ...item,
      return_no: `RET-${offset}`,
      status: correctionStatuses[offset % correctionStatuses.length],
    })),
    purchaseReceiptAdjustments: fakeRecords(12, 3000).map((item, offset) => ({
      ...item,
      adjustment_no: `ADJ-${offset}`,
      status: correctionStatuses[offset % correctionStatuses.length],
      items: [
        {
          adjust_type:
            offset % 2 === 0 ? "QUANTITY_INCREASE" : "QUANTITY_DECREASE",
        },
      ],
    })),
    qualityInspections: fakeRecords(75, 4000).map((item, offset) => ({
      ...item,
      inspection_no: `QI-${offset}`,
      status: qualityStatuses[offset % qualityStatuses.length],
      source_type: "PURCHASE_RECEIPT",
      source_id: 1000 + (offset % 63),
    })),
    inventoryLots: fakeRecords(45, 5000).map((item, offset) => ({
      ...item,
      lot_no: `LOT-${offset}`,
      status: ["HOLD", "ACTIVE", "REJECTED"][offset % 3],
      subject_type: "MATERIAL",
      subject_id: 101,
    })),
    inventoryBalances: fakeRecords(45, 6000, {
      subject_type: "MATERIAL",
      subject_id: 101,
      warehouse_id: 301,
      unit_id: 1001,
      quantity: "500",
    }),
    inventoryTxns: fakeRecords(45, 7000).map((item, offset) => ({
      ...item,
      txn_type: ["IN", "OUT", "REVERSAL"][offset % 3],
      source_type: "PURCHASE_RECEIPT",
      source_id: 1000,
    })),
    materialStock: new Map([
      [
        "101:1001",
        { materialId: 101, unitId: 1001, warehouseId: 301, lotId: 5000 },
      ],
    ]),
  };
}

function factStage() {
  const productionOrderStatuses = ["DRAFT", "RELEASED", "CLOSED", "CANCELLED"];
  const productionStatuses = ["DRAFT", "POSTED", "CANCELLED"];
  const productionTypes = [
    "MATERIAL_ISSUE",
    "FINISHED_GOODS_RECEIPT",
    "REWORK",
  ];
  const shipmentStatuses = ["DRAFT", "SHIPPED", "CANCELLED"];
  const reservationStatuses = ["ACTIVE", "RELEASED"];
  const finance = [];
  const paymentTerms = [
    {
      payment_term: "DUE_ON_OCCURRENCE",
      payment_term_days: 0,
      due_at: 1_789_113_600,
    },
    { payment_term: "EOM_DAYS", payment_term_days: 30, due_at: 1_791_705_600 },
    { payment_term: "EOM_DAYS", payment_term_days: 45, due_at: 1_793_001_600 },
    { payment_term: "EOM_DAYS", payment_term_days: 60, due_at: 1_794_297_600 },
  ];
  const invoiceCategories = [
    "NONE",
    "EXPORT_GENERAL",
    "VAT_GENERAL_1",
    "VAT_SPECIAL_3",
    "VAT_SPECIAL_13",
  ];
  const cancellationAudit = (status, offset) =>
    status === "CANCELLED"
      ? {
          cancelled_at: 1784300000 + offset,
          cancelled_by_name: "demo_finance",
          cancel_reason: "本笔取消",
        }
      : {};
  let id = 20000;
  for (const type of ["PAYABLE", "RECEIVABLE", "RECONCILIATION"]) {
    for (let offset = 0; offset < 48; offset += 1) {
      const status = ["DRAFT", "POSTED", "SETTLED", "CANCELLED"][offset % 4];
      finance.push({
        id: id++,
        fact_no: `${type}-${offset}`,
        fact_type: type,
        status,
        source_type: type === "RECONCILIATION" ? "FINANCE_FACT" : "SHIPMENT",
        source_id: 9000 + offset,
        ...(["RECEIVABLE", "PAYABLE"].includes(type)
          ? {
              ...(type === "RECEIVABLE"
                ? { collection_type: "ACCOUNTS_RECEIVABLE" }
                : {}),
              ...paymentTerms[offset % paymentTerms.length],
            }
          : {}),
        ...cancellationAudit(status, offset),
      });
    }
  }
  for (let offset = 0; offset < 48; offset += 1) {
    const status = ["DRAFT", "POSTED", "CANCELLED"][offset % 3];
    finance.push({
      id: id++,
      fact_no: `INVOICE-${offset}`,
      fact_type: "INVOICE",
      status,
      source_type: "SHIPMENT",
      source_id: 10000 + offset,
      invoice_category: invoiceCategories[offset % invoiceCategories.length],
      ...cancellationAudit(status, offset),
    });
  }
  return {
    exceptionChains: exceptionChainFixture(),
    productionOrders: fakeRecords(48, 8000).map((item, offset) => ({
      ...item,
      order_no: `MO-${offset}`,
      status: productionOrderStatuses[offset % productionOrderStatuses.length],
    })),
    productionFacts: fakeRecords(90, 9000).map((item, offset) => ({
      ...item,
      fact_no: `PF-${offset}`,
      status: productionStatuses[offset % productionStatuses.length],
      fact_type: productionTypes[offset % productionTypes.length],
      source_type: "PRODUCTION_ORDER",
      source_id: 8000 + (offset % 48),
    })),
    productionExceptions: [
      {
        id: 10_500,
        decision_no: "SCYC-001",
        decision_type: "OVER_ISSUE",
        status: "APPROVED",
        execution_status: "PENDING",
        production_order_id: 8_001,
        production_order_item_id: 8_101,
        production_material_requirement_id: 8_201,
        requested_quantity: "1",
        approved_quantity: "1",
        production_order_no: "MO-1",
        process_instance_id: 410_001,
        approval_task_id: 420_001,
        approval_task_code: "PROC-410001-NODE-430001-A1",
        approval_process_node_id: 430_001,
        approved_remaining_quantity: "1",
      },
      ...["SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"].flatMap(
        (status, group) =>
          Array.from({ length: 3 }, (_, index) => ({
            id: 8_002 + group * 3 + index,
            decision_no: `SCYC-${1001 + group * 3 + index}`,
            decision_type: "OVER_ISSUE",
            status,
            execution_status: "PENDING",
            production_order_id: 8_010 + group * 3 + index,
            production_order_item_id: 8_110 + group * 3 + index,
            production_material_requirement_id: 8_210 + group * 3 + index,
            requested_quantity: "1",
            approved_quantity: status === "APPROVED" ? "1" : "0",
            approved_remaining_quantity: status === "APPROVED" ? "1" : "0",
            production_order_no: `MO-${index + 2}`,
            process_instance_id:
              status === "CANCELLED" ? null : 411_000 + group * 3 + index,
            approval_task_id:
              status === "CANCELLED" ? null : 421_000 + group * 3 + index,
            approval_process_node_id:
              status === "CANCELLED" ? null : 431_000 + group * 3 + index,
            approval_task_code:
              status === "CANCELLED"
                ? null
                : `PROC-${411_000 + group * 3 + index}-NODE-${431_000 + group * 3 + index}-A1`,
          })),
      ),
    ].concat(wipExceptionReferences()),
    outsourcingFacts: fakeRecords(90, 11000).map((item, offset) => ({
      ...item,
      fact_no: `OF-${offset + 1}`,
      status: "POSTED",
      fact_type: offset < 45 ? "MATERIAL_ISSUE" : "RETURN_RECEIPT",
      source_type: "OUTSOURCING_ORDER",
      source_id: 1301 + (offset % 45),
      ...(offset < 45 ? {} : { lot_id: 13045 + offset - 45 }),
    })),
    qualityInspections: fakeRecords(45, 12000, {
      inspection_no: "OQI",
      status: "PASSED",
      source_type: "OUTSOURCING_FACT",
      source_id: 11000,
    }),
    inventoryLots: fakeRecords(90, 13000).map((item, offset) => ({
      ...item,
      lot_no: `FG-${offset + 1}`,
      status: "ACTIVE",
      subject_type: "PRODUCT",
      subject_id: 801,
    })),
    inventoryBalances: fakeRecords(90, 14000).map((item, offset) => ({
      ...item,
      subject_type: "PRODUCT",
      subject_id: 801,
      product_sku_id: 901,
      warehouse_id: 302,
      lot_id: 13000 + offset,
      unit_id: 1001,
      quantity: "2",
    })),
    inventoryTxns: fakeRecords(90, 15000).map((item, offset) => ({
      ...item,
      txn_type: offset < 45 ? (offset % 2 === 0 ? "IN" : "OUT") : "IN",
      direction: offset < 45 && offset % 2 !== 0 ? -1 : 1,
      quantity: "1",
      source_type: offset < 45 ? "PRODUCTION_FACT" : "OUTSOURCING_FACT",
      source_id: offset < 45 ? 9000 + offset : 11000 + offset,
      ...(offset < 45 ? {} : { source_line_id: 11000 + offset }),
      lot_id: 13000 + offset,
    })),
    stockReservations: fakeRecords(47, 17000).map((item, offset) => ({
      ...item,
      reservation_no: `RSV-${offset}`,
      status: reservationStatuses[offset % reservationStatuses.length],
      source_type: "SALES_ORDER",
      source_id: 501,
    })),
    shipments: fakeRecords(51, 18000).map((item, offset) => ({
      ...item,
      shipment_no: `SHP-${offset}`,
      status: shipmentStatuses[offset % shipmentStatuses.length],
      items:
        offset === 0
          ? Array.from({ length: 25 }, (_, lineOffset) => ({
              id: 19000 + lineOffset,
              sales_order_item_id: 701 + lineOffset,
            }))
          : [{ id: 19000 + offset, sales_order_item_id: 701 }],
    })),
    financeFacts: finance,
    financePayments: [
      {
        id: 22_001,
        payment_no: "SK-902",
        status: "APPROVED",
        allocations: [],
      },
      {
        id: 22_002,
        payment_no: "SK-901",
        status: "POSTED",
        allocations: [
          {
            id: 23_001,
            status: "POSTED",
            reversal_of_allocation_id: null,
          },
        ],
      },
      {
        id: 22_003,
        payment_no: "FK-901",
        status: "POSTED",
        allocations: [
          {
            id: 23_002,
            status: "POSTED",
            reversal_of_allocation_id: null,
          },
        ],
      },
      {
        id: 22_004,
        payment_no: "SK-903",
        status: "REVERSED",
        allocations: [
          {
            id: 23_003,
            status: "POSTED",
            reversal_of_allocation_id: null,
          },
          {
            id: 23_004,
            status: "REVERSED",
            reversal_of_allocation_id: 23_003,
          },
        ],
      },
      ...MANUAL_ACCEPTANCE_PAYMENT_SCENARIOS.map((sample, index) => ({
        id: 22_005 + index,
        payment_no: `${sample.number.code}-${sample.number.sequence}`,
        status: sample.status,
        direction: sample.factType === "PAYABLE" ? "DISBURSEMENT" : "RECEIPT",
        allocations: ["POSTED", "REVERSED"].includes(sample.status)
          ? [
              {
                id: 30_000 + index * 2,
                status: "POSTED",
                reversal_of_allocation_id: null,
              },
              ...(sample.status === "REVERSED"
                ? [
                    {
                      id: 30_001 + index * 2,
                      status: "REVERSED",
                      reversal_of_allocation_id: 30_000 + index * 2,
                    },
                  ]
                : []),
            ]
          : [],
      })),
    ]
      .map((item) => ({ ...item, kind: "SETTLEMENT" }))
      .concat(cashPaymentReferences()),
    financeCreditNotes: [
      {
        id: 24_001,
        credit_note_no: "YS-951",
        status: "POSTED",
        reversal_of_credit_note_id: null,
      },
      {
        id: 24_002,
        credit_note_no: "YS-952",
        status: "POSTED",
        reversal_of_credit_note_id: null,
      },
      {
        id: 24_003,
        credit_note_no: "YS-953",
        status: "REVERSED",
        reversal_of_credit_note_id: 24_002,
      },
    ].flatMap((item, index) => Array.from({ length: 3 }, (_, copy) => ({
      ...item,
      id: item.id + copy * 3,
      credit_note_no: `YS-${951 + index + copy * 3}`,
      reversal_of_credit_note_id: item.reversal_of_credit_note_id == null
        ? null : item.reversal_of_credit_note_id + copy * 3,
    }))),
  };
}

const runtime = Object.freeze({
  target: "local-dev",
  environment: "dev",
  customerKey: "yoyoosun",
  configRevision: "runtime-v2",
  source: "active_customer_config_revision",
});

function localMutationGuards(report) {
  return {
    targetConfirmation: manualAcceptanceTargetConfirmation(report),
    fetchImpl: async () => runtimeIdentityResponse(),
  };
}

test("fact plan reserves unposted receipts for correction reinspection", () => {
  const plan = buildManualAcceptanceFactPlan(sourceReport());
  assert.equal(plan.receipts.length, 63);
  assert.deepEqual(
    plan.qualityCorrections.map((item) => item.status),
    Array.from({ length: 3 }, () => ["SUBMITTED", "PASSED", "REJECTED"]).flat(),
  );
  for (const [index, correction] of plan.qualityCorrections.entries()) {
    const source = plan.receipts[correction.receiptIndex];
    assert.equal(source.status, "DRAFT");
    assert.equal(source.qualityTarget, "PASSED");
    assert.equal(source.items.length, 1);
    assert.equal(
      correction.inspectionNo,
      manualAcceptanceBusinessNo({
        dataVersion: plan.dataVersion,
        code: "ZJ",
        sequence: 2001 + index,
      }),
    );
    assert.ok(correction.reason);
  }
  assert.equal(plan.expectedMinimums.purchaseReceipts, 63);
  assert.equal(plan.expectedMinimums.qualityInspections, 75);
});

function qualityCorrectionFixture() {
  const plan = buildManualAcceptanceFactPlan(sourceReport());
  const receipts = plan.receipts.map((recipe, index) => ({
    id: 1000 + index,
    status: recipe.status,
    items: [{ id: 3000 + index }],
    quality_inspections: [],
  }));
  const rows = new Map();
  for (const [index, recipe] of plan.qualityCorrections.entries()) {
    const receipt = receipts[recipe.receiptIndex];
    const row = {
      id: 5000 + index,
      inspection_no: `IQC-PR-${receipt.id}-ITEM-${receipt.items[0].id}`,
      purchase_receipt_id: receipt.id,
      purchase_receipt_item_id: receipt.items[0].id,
      source_type: "PURCHASE_RECEIPT",
      source_id: receipt.id,
      inspection_type: "INCOMING",
      status: "PASSED",
      result: "PASS",
      decision_note: "原合格判定",
      check_items: [
        { name: "外观", result: "PASS", observation: "原检验记录" },
      ],
      defect_rate_operator: "APPROX",
      defect_rate_percent: "5",
      inspected_at: plan.anchorDate,
    };
    rows.set(row.id, row);
    receipt.quality_inspections.push(structuredClone(row));
  }
  const calls = [];
  const rpc = async ({ domain, method, params }) => {
    assert.equal(domain, "quality");
    calls.push({ method, params });
    if (method === "list_quality_inspections") {
      const list = [...rows.values()].filter(
        (row) =>
          !params.purchase_receipt_id ||
          row.purchase_receipt_id === params.purchase_receipt_id,
      );
      return { quality_inspections: structuredClone(list), total: list.length };
    }
    if (method === "get_quality_inspection")
      return { quality_inspection: structuredClone(rows.get(params.id)) };
    if (method === "correct_quality_inspection_result") {
      const original = rows.get(params.id);
      let child = [...rows.values()].find(
        (row) => row.correction_of_inspection_id === original.id,
      );
      if (child) {
        assert.equal(child.inspection_no, params.correction_inspection_no);
        assert.equal(original.superseded_reason, params.reason);
      } else {
        original.superseded_at = 1_800_000_000;
        original.superseded_by = 77;
        original.superseded_reason = params.reason;
        child = {
          id: 6000 + rows.size,
          inspection_no: params.correction_inspection_no,
          purchase_receipt_id: original.purchase_receipt_id,
          purchase_receipt_item_id: original.purchase_receipt_item_id,
          correction_of_inspection_id: original.id,
          status: "SUBMITTED",
          decision_note: params.reason,
        };
        rows.set(child.id, child);
      }
      return { quality_inspection: structuredClone(child) };
    }
    assert.ok(
      ["pass_quality_inspection", "reject_quality_inspection"].includes(method),
      method,
    );
    const row = rows.get(params.id);
    assert.equal(row.status, "SUBMITTED");
    Object.assign(row, params, {
      status: method === "pass_quality_inspection" ? "PASSED" : "REJECTED",
    });
    return { quality_inspection: structuredClone(row) };
  };
  return { plan, receipts, rows, calls, rpc };
}

test("quality correction seed creates independent pending, passed and rejected reinspections and preserves verdicts", async () => {
  const fixture = qualityCorrectionFixture();
  const { plan, receipts, rows, calls, rpc } = fixture;
  const created = await ensureManualAcceptanceQualityCorrections(
    rpc,
    plan,
    receipts,
  );
  assert.deepEqual(
    created.map((row) => row.status),
    Array.from({ length: 3 }, () => ["SUBMITTED", "PASSED", "REJECTED"]).flat(),
  );
  assert.equal(rows.size, 18);
  for (const child of created) {
    const original = rows.get(child.correction_of_inspection_id);
    assert.equal(original.status, "PASSED");
    assert.equal(original.result, "PASS");
    assert.equal(original.decision_note, "原合格判定");
    assert.deepEqual(original.check_items, [
      { name: "外观", result: "PASS", observation: "原检验记录" },
    ]);
    assert.ok(original.superseded_at > 0);
    assert.equal(original.superseded_by, 77);
    assert.equal(
      receipts.find((r) => r.id === child.purchase_receipt_id)
        .quality_inspections[0].superseded_at,
      original.superseded_at,
    );
  }
  assert.equal(
    calls.filter((call) => call.method === "correct_quality_inspection_result")
      .length,
    9,
  );
  const repeated = await ensureManualAcceptanceQualityCorrections(
    rpc,
    plan,
    receipts,
  );
  assert.deepEqual(repeated, created);
  assert.equal(rows.size, 18);
  const before = structuredClone([...rows.values()]);
  calls.length = 0;
  const verified = await ensureManualAcceptanceQualityCorrections(
    rpc,
    plan,
    receipts,
    { apply: false },
  );
  assert.deepEqual(verified, created);
  assert.deepEqual([...rows.values()], before);
  assert.ok(
    calls.every((call) =>
      ["get_quality_inspection", "list_quality_inspections"].includes(
        call.method,
      ),
    ),
  );
});

test("quality correction seed rejects conflicting child linkage before deciding another record", async () => {
  const f = qualityCorrectionFixture();
  const rpc = async (call) => {
    const result = await f.rpc(call);
    if (call.method === "correct_quality_inspection_result")
      result.quality_inspection.purchase_receipt_id += 1;
    return result;
  };
  await assert.rejects(
    ensureManualAcceptanceQualityCorrections(rpc, f.plan, f.receipts),
    /conflicting source/u,
  );
  assert.ok(
    !f.calls.some((c) =>
      ["pass_quality_inspection", "reject_quality_inspection"].includes(
        c.method,
      ),
    ),
  );
});

test("quality correction seed rejects changed original verdict and missing supersession evidence", async () => {
  for (const field of ["decision_note", "superseded_reason", "superseded_at"]) {
    const f = qualityCorrectionFixture();
    const rpc = async (call) => {
      const result = await f.rpc(call);
      if (
        call.method === "get_quality_inspection" &&
        result.quality_inspection?.superseded_at
      ) {
        result.quality_inspection[field] =
          field === "superseded_at" ? 0 : "已更改";
      }
      return result;
    };
    await assert.rejects(
      ensureManualAcceptanceQualityCorrections(rpc, f.plan, f.receipts),
      /preserve the original/u,
    );
  }
});

test("quality correction seed refuses posted sources and incomplete recipe coverage without a write", async () => {
  const f = qualityCorrectionFixture();
  f.receipts[f.plan.qualityCorrections[0].receiptIndex].status = "POSTED";
  await assert.rejects(
    ensureManualAcceptanceQualityCorrections(f.rpc, f.plan, f.receipts),
    /unposted/u,
  );
  assert.equal(f.calls.length, 0);
  await assert.rejects(
    ensureManualAcceptanceQualityCorrections(
      f.rpc,
      { ...f.plan, qualityCorrections: [] },
      f.receipts,
    ),
    /nine independent/u,
  );
  assert.equal(f.calls.length, 0);
});

test("plan is target-bound, source-driven, and prepares 63 receipts plus 45 fact runs", () => {
  const plan = buildManualAcceptanceFactPlan(sourceReport());
  assert.equal(plan.datasetKey, DATASET_KEY);
  assert.equal(plan.dataVersion, DATA_VERSION);
  assert.equal(plan.runId, RUN_ID);
  assert.equal(plan.target, "local-dev");
  assert.equal(plan.semanticDigest, "digest-v2");
  assert.equal(plan.directSQL, false);
  assert.equal(plan.retiredGenericFactWriter, false);
  assert.equal(plan.receipts.length, 63);
  assert.ok(
    plan.receipts.every(
      (receipt) =>
        receipt.supplierId > 0 && receipt.sourcePurchaseOrderNo?.length > 0,
    ),
  );
  assert.equal(plan.corrections.length, 12);
  assert.ok(
    plan.corrections.every((correction) => {
      const receipt = plan.receipts[correction.receiptIndex];
      return (
        receipt?.status === "POSTED" &&
        receipt.sourcePurchaseOrderNo?.length > 0
      );
    }),
  );
  assert.equal(plan.productionCandidates.length, 45);
  assert.deepEqual(
    plan.productionCandidates
      .map((candidate, offset) => (candidate.route ? offset : null))
      .filter((offset) => offset != null),
    Array.from({ length: 45 }, (_, offset) => offset),
  );
  assert.ok(
    plan.productionCandidates.every(
      (candidate, offset) =>
        candidate.route.code === "PLUSH_SEW_HAND_V1" &&
        candidate.route.customerInspectionRequired === (offset === 0) &&
        candidate.route.packagingVersionSnapshot === "试用验收包装版",
    ),
  );
  assert.deepEqual(
    plan.productionCandidates
      .map((candidate, offset) =>
        candidate.fabricOutsourcing
          ? [offset, candidate.fabricOutsourcing.item.quantity]
          : null,
      )
      .filter(Boolean),
    Array.from({ length: 45 }, (_, offset) => [offset, "3"]),
  );
  assert.equal(plan.outsourcingCandidates.length, 45);
  assert.equal(plan.expectedMinimums.shipments, 51);
  assert.equal(plan.expectedMinimums.financePayments, 148);
  assert.equal(plan.expectedMinimums.financeCreditNotes, 9);
  assert.equal(plan.shipmentLineSample.items.length, 25);
  assert.ok(
    plan.outsourcingCandidates.every(
      (candidate) =>
        candidate.issue.order.id === candidate.return.order.id &&
        candidate.issue.item.subjectType === "MATERIAL" &&
        candidate.return.item.subjectType === "PRODUCT",
    ),
  );
  assert.ok(
    MANUAL_ACCEPTANCE_FACT_REQUIRED_MODULES.includes("purchase_orders"),
  );
  assert.ok(
    MANUAL_ACCEPTANCE_FACT_REQUIRED_MODULES.includes("outsourcing_orders"),
  );
  assert.ok(
    MANUAL_ACCEPTANCE_FACT_REQUIRED_MODULES.includes("finance_payments"),
  );
  assert.deepEqual(
    [...new Set(plan.receipts.map((item) => item.status))].sort(),
    ["CANCELLED", "DRAFT", "POSTED"],
  );
  assert.equal(plan.receipts[9].items[0].materialName, "米白短毛绒");
  assert.doesNotMatch(
    JSON.stringify(plan),
    /【试用】|workflow|generic operational/iu,
  );
});

test("CLI supports mutually exclusive apply/verify and staged execution", () => {
  assert.deepEqual(
    parseManualAcceptanceFactArgs([
      "--apply",
      "--source-report",
      "source.json",
      "--phase",
      "facts",
    ]).phase,
    "facts",
  );
  assert.throws(
    () => parseManualAcceptanceFactArgs(["--apply", "--verify"]),
    /mutually exclusive/u,
  );
  assert.throws(
    () => parseManualAcceptanceFactArgs(["--phase", "unknown"]),
    /--phase must be/u,
  );
});

test("strict RPC params follow endpoint allowlists without broad customer injection", () => {
  assert.deepEqual(manualAcceptanceFactRPCParams("attachment", "list_product_image_references", { product_ids: [31] }), { product_ids: [31] });
  assert.deepEqual(
    manualAcceptanceFactRPCParams(
      "production_order",
      "create_production_order",
      { order_no: "MO-1" },
    ),
    { order_no: "MO-1" },
  );
  assert.deepEqual(
    manualAcceptanceFactRPCParams("operational_fact", "cancel_finance_fact", {
      id: 1,
      reason: "本笔取消",
    }),
    { id: 1, reason: "本笔取消" },
  );
  assert.deepEqual(
    manualAcceptanceFactRPCParams("operational_fact", "post_finance_fact", {
      id: 1,
    }),
    { customer_key: "yoyoosun", id: 1 },
  );
  assert.deepEqual(
    manualAcceptanceFactRPCParams("operational_fact", "get_shipment", {
      id: 1,
    }),
    { id: 1 },
  );
  assert.deepEqual(
    manualAcceptanceFactRPCParams("workflow", "list_tasks", {
      task_group: "production_scheduling",
    }),
    { task_group: "production_scheduling" },
  );
  for (const method of [
    "list_purchase_returns",
    "list_purchase_receipt_adjustments",
  ]) {
    assert.deepEqual(
      manualAcceptanceFactRPCParams("purchase", method, { keyword: "SIM" }),
      { keyword: "SIM" },
    );
  }
  for (const method of [
    "list_purchase_returns",
    "create_purchase_return_from_receipt",
    "post_purchase_return",
    "cancel_purchase_return",
    "list_purchase_receipt_adjustments",
    "create_purchase_receipt_adjustment_from_receipt",
    "post_purchase_receipt_adjustment",
    "cancel_purchase_receipt_adjustment",
  ]) {
    assert.equal(manualAcceptanceFactRole("purchase", method), "admin");
  }
  assert.equal(
    manualAcceptanceFactRole("purchase", "list_purchase_receipts"),
    "warehouse",
  );
  assert.equal(
    manualAcceptanceFactRole("production_order", "create_production_order"),
    "admin",
  );
  assert.equal(
    manualAcceptanceFactRole("operational_fact", "list_production_facts"),
    "admin",
  );
  assert.equal(
    manualAcceptanceFactRole(
      "operational_fact",
      "create_receivable_from_shipment",
    ),
    "admin",
  );
  assert.equal(
    manualAcceptanceFactRole("workflow", "list_tasks", {
      task_group: "production_scheduling",
    }),
    "pmc",
  );
  assert.equal(
    manualAcceptanceFactRole("workflow", "complete_task_action", {
      payload: { surface_key: "shipment-release" },
    }),
    "sales",
  );
  assert.equal(
    manualAcceptanceFactRole("workflow", "complete_task_action", {
      payload: { surface_key: "production-exception" },
    }),
    "production",
  );
  assert.equal(
    manualAcceptanceFactRole("workflow", "complete_task_action", {
      payload: { surface_key: "shipment-finance-approval" },
    }),
    "finance",
  );
  assert.equal(
    manualAcceptanceFactRole(
      "customer_config",
      "start_finished_goods_delivery_process",
    ),
    "sales",
  );
  for (const method of [
    "create_shipment_with_items",
    "get_shipment",
    "ship_shipment",
  ]) {
    assert.equal(manualAcceptanceFactRole("operational_fact", method), "sales");
  }
  assert.equal(
    manualAcceptanceFactRole("workflow", "get_task_process_context", {
      task_id: 42,
    }),
    "finance",
  );
});

function productionExceptionApprovalFixture({
  projectRequirement = (row) => row,
  plannedQuantity = "6.250001",
} = {}) {
  const order = { id: 41, order_no: "YS-V5-SC-02" };
  const requirement = {
    id: 51,
    production_order_id: order.id,
    production_order_item_id: 61,
    material_id: 81,
    unit_id: 91,
    bom_header_id: 121,
    bom_item_id: 131,
    planned_quantity: plannedQuantity,
    issued_quantity: plannedQuantity,
    effective_limit_quantity: plannedQuantity,
    approved_over_issue_quantity: "0",
    remaining_quantity: "0",
  };
  const outsourcedRequirement = {
    ...requirement,
    id: 50,
    material_id: 82,
    bom_item_id: 132,
    planned_quantity: "3.500001",
    issued_quantity: "0",
    effective_limit_quantity: "3.500001",
    remaining_quantity: "3.500001",
  };
  let decision = null;
  let instance = null;
  let nodes = [];
  let task = null;
  let mutations = 0;
  const processData = () => ({
    process_context: instance
      ? {
          process_instance: structuredClone(instance),
          nodes: structuredClone(nodes),
        }
      : null,
    source_readback: decision ? structuredClone(decision) : null,
  });
  const rpc = async ({ actor, domain, method, params }) => {
    const key = `${domain}.${method}`;
    if (key === "operational_fact.list_production_exceptions") {
      assert.equal(actor, "admin");
      assert.equal(params.production_order_id, order.id);
      return {
        production_exceptions: decision ? [structuredClone(decision)] : [],
      };
    }
    if (
      key === "operational_fact.list_production_order_material_requirements"
    ) {
      assert.equal(actor, "admin");
      return {
        material_requirements: [
          structuredClone(outsourcedRequirement),
          projectRequirement(structuredClone(requirement)),
        ],
      };
    }
    if (key === "operational_fact.submit_production_exception") {
      assert.equal(actor, "production");
      assert.equal(params.decision_type, "OVER_ISSUE");
      assert.equal(params.production_order_id, order.id);
      assert.equal(params.production_material_requirement_id, requirement.id);
      assert.equal(params.requested_quantity, "1");
      decision = {
        id: 71,
        decision_no: params.decision_no,
        decision_type: "OVER_ISSUE",
        status: "SUBMITTED",
        execution_status: "PENDING",
        production_order_id: order.id,
        production_order_item_id: requirement.production_order_item_id,
        production_material_requirement_id: requirement.id,
        requested_quantity: "1",
        approved_quantity: null,
        version: 1,
      };
      mutations += 1;
      return { production_exception: structuredClone(decision) };
    }
    if (key === "customer_config.get_production_exception_approval_process") {
      assert.equal(actor, "admin");
      assert.equal(params.production_exception_id, decision.id);
      return processData();
    }
    if (key === "customer_config.start_production_exception_approval_process") {
      assert.equal(actor, "production");
      instance = {
        id: 81,
        process_key: "production_exception_approval",
        business_ref_type: "production_exception_decision",
        business_ref_id: decision.id,
        business_ref_no: decision.decision_no,
        status: "active",
      };
      const nodeKeys = [
        "production_exception_decision_approval",
        "approve_production_exception",
        "production_exception_execution",
        "execute_production_exception",
        "end",
        "reject_production_exception",
        "rejected_end",
        "over_issue_end",
        "warehouse_exception_execution",
        "execute_warehouse_production_exception",
        "warehouse_exception_end",
      ];
      nodes = nodeKeys.map((nodeKey, index) => ({
        id: 91 + index,
        process_instance_id: instance.id,
        node_key: nodeKey,
        status: index === 0 ? "active" : "waiting",
        version: 1,
      }));
      task = {
        id: 111,
        version: 1,
        task_code: `PROC-${instance.id}-NODE-${nodes[0].id}-A1`,
        task_group: "production_exception_decision_approval",
        source_type: "production_exception_decision",
        source_id: decision.id,
        owner_role_key: "boss",
        task_status_key: "ready",
        process_instance_id: instance.id,
        process_node_instance_id: nodes[0].id,
      };
      mutations += 1;
      return {
        ...processData(),
        process_instance: structuredClone(instance),
        nodes: structuredClone(nodes),
      };
    }
    if (key === "workflow.list_tasks") {
      assert.equal(actor, "boss");
      assert.equal(params.task_group, "production_exception_decision_approval");
      return { tasks: task ? [structuredClone(task)] : [] };
    }
    if (key === "workflow.reject_task_action") {
      requireWorkflowTaskMutationParams("reject", params, {
        requireIdempotencyKey: true,
      });
      assert.equal(actor, "boss");
      task.task_status_key = "rejected";
      task.version++;
      nodes[0].status = "completed";
      nodes[5].status = "completed";
      nodes[6].status = "completed";
      instance.status = "completed";
      decision.status = "REJECTED";
      decision.version++;
      mutations++;
      return { task: structuredClone(task) };
    }
    if (key === "workflow.complete_task_action") {
      requireWorkflowTaskMutationParams("complete", params, {
        requireIdempotencyKey: true,
      });
      assert.equal(actor, "boss");
      assert.equal(params.task_id, task.id);
      assert.equal(params.reason, params.payload.process_decision.reason);
      assert.equal(params.payload.process_decision.approved_quantity, "1");
      task.task_status_key = "done";
      task.version += 1;
      nodes[0].status = "completed";
      nodes[0].version += 1;
      nodes[1].status = "completed";
      nodes[1].version += 1;
      nodes[7].status = "completed";
      nodes[7].version += 1;
      instance.status = "completed";
      decision.status = "APPROVED";
      decision.approved_quantity = "1";
      decision.version += 1;
      requirement.approved_over_issue_quantity = "1";
      requirement.remaining_quantity = "1";
      requirement.effective_limit_quantity = numeric20Scale6TextFromUnits(
        BigInt(numeric20Scale6Units(requirement.planned_quantity)) +
          BigInt(numeric20Scale6Units("1")),
      );
      mutations += 1;
      return { task: structuredClone(task) };
    }
    throw new Error(`unexpected ${key}`);
  };

  const facts = [
    {
      id: 151,
      fact_type: "MATERIAL_ISSUE",
      status: "POSTED",
      source_type: "PRODUCTION_ORDER",
      source_id: order.id,
      source_line_id: requirement.id,
      subject_type: "MATERIAL",
      subject_id: requirement.material_id,
      unit_id: requirement.unit_id,
      quantity: requirement.planned_quantity,
    },
  ];
  return {
    rpc,
    order,
    requirement,
    outsourcedRequirement,
    facts,
    mutations: () => mutations,
    nodes: () => nodes,
    decision: () => decision,
  };
}

test("over-issue rejection follows the public reject contract and replays without writes", async () => {
  const f = productionExceptionApprovalFixture();
  const args = {
    rpc: f.rpc,
    plan: { dataVersion: DATA_VERSION },
    production: { order: f.order, facts: f.facts },
    targetStatus: "REJECTED",
  };
  const result = await ensureManualAcceptanceProductionExceptionApproval({
    ...args,
    apply: true,
  });
  assert.equal(result.status, "REJECTED");
  assert.equal(result.approved_quantity, null);
  assert.equal(f.mutations(), 3);
  assert.deepEqual(
    await ensureManualAcceptanceProductionExceptionApproval({
      ...args,
      apply: false,
    }),
    result,
  );
  assert.equal(f.mutations(), 3);
});

test("production exception fixture completes one formal over-issue approval on an exactly issued direct grain and replays read-only", async () => {
  const fixture = productionExceptionApprovalFixture();
  const { rpc, order } = fixture;
  const args = {
    rpc,
    plan: { dataVersion: DATA_VERSION },
    production: { order, facts: fixture.facts },
    apply: true,
  };
  const first = await ensureManualAcceptanceProductionExceptionApproval(args);
  assert.equal(first.status, "APPROVED");
  assert.equal(first.execution_status, "PENDING");
  assert.equal(first.approved_quantity, "1");
  assert.equal(first.approved_remaining_quantity, "1");
  assert.equal(
    first.approval_task_code,
    `PROC-${first.process_instance_id}-NODE-${first.approval_process_node_id}-A1`,
  );
  assert.equal(fixture.mutations(), 3);

  const second = await ensureManualAcceptanceProductionExceptionApproval({
    ...args,
    apply: false,
  });
  assert.deepEqual(second, first);
  assert.equal(fixture.mutations(), 3);
  const warehouseNode = fixture
    .nodes()
    .find((node) => node.node_key === "warehouse_exception_execution");
  warehouseNode.status = "active";
  await assert.rejects(
    () =>
      ensureManualAcceptanceProductionExceptionApproval({
        ...args,
        apply: false,
      }),
    /warehouse_exception_execution expected waiting/u,
  );
  warehouseNode.status = "waiting";
  fixture.nodes().splice(fixture.nodes().indexOf(warehouseNode), 1);
  await assert.rejects(
    () =>
      ensureManualAcceptanceProductionExceptionApproval({
        ...args,
        apply: false,
      }),
    /warehouse_exception_execution/u,
  );
  assert.equal(fixture.mutations(), 3);
});

test("over-issue preparation rejects unposted, foreign or incomplete direct source grains before approval writes", async () => {
  const mutations = [
    (fixture) => {
      fixture.facts.length = 0;
    },
    (fixture) => {
      fixture.facts[0].status = "DRAFT";
    },
    (fixture) => {
      fixture.facts[0].source_id = 999;
    },
    (fixture) => {
      fixture.facts[0].source_line_id = fixture.outsourcedRequirement.id;
    },
    (fixture) => {
      fixture.facts[0].subject_id = 999;
    },
    (fixture) => {
      fixture.facts[0].unit_id = 999;
    },
    (fixture) => {
      fixture.facts[0].quantity = "6.250000";
    },
    (fixture) => {
      fixture.facts.push({ ...fixture.facts[0] });
    },
    (fixture) => {
      fixture.requirement.issued_quantity = "5";
    },
    (fixture) => {
      fixture.requirement.remaining_quantity = "1";
    },
    (fixture) => {
      fixture.requirement.approved_over_issue_quantity = "1";
    },
  ];
  for (const mutate of mutations) {
    const fixture = productionExceptionApprovalFixture();
    mutate(fixture);
    await assert.rejects(
      ensureManualAcceptanceProductionExceptionApproval({
        rpc: fixture.rpc,
        plan: { dataVersion: DATA_VERSION },
        production: { order: fixture.order, facts: fixture.facts },
      }),
    );
    assert.equal(fixture.mutations(), 0);
  }
});

test("over-issue approval preserves frozen grain and exact decimal projection and refuses rebinding on resume", async () => {
  for (const projectRequirement of [
    (row) =>
      row.approved_over_issue_quantity === "1"
        ? { ...row, material_id: 999 }
        : row,
    (row) =>
      row.approved_over_issue_quantity === "1"
        ? { ...row, issued_quantity: "6.250000" }
        : row,
    (row) =>
      row.approved_over_issue_quantity === "1"
        ? { ...row, planned_quantity: "6.250000" }
        : row,
    (row) =>
      row.approved_over_issue_quantity === "1"
        ? { ...row, effective_limit_quantity: "7.250000" }
        : row,
    (row) =>
      row.approved_over_issue_quantity === "1"
        ? { ...row, remaining_quantity: "2" }
        : row,
  ]) {
    const fixture = productionExceptionApprovalFixture({ projectRequirement });
    await assert.rejects(
      ensureManualAcceptanceProductionExceptionApproval({
        rpc: fixture.rpc,
        plan: { dataVersion: DATA_VERSION },
        production: { order: fixture.order, facts: fixture.facts },
      }),
      /source grain drifted|allowance did not read back as one/u,
    );
  }
  const fixture = productionExceptionApprovalFixture({
    plannedQuantity: "99999999999997.999999",
  });
  const args = {
    rpc: fixture.rpc,
    plan: { dataVersion: DATA_VERSION },
    production: { order: fixture.order, facts: fixture.facts },
  };
  const approved =
    await ensureManualAcceptanceProductionExceptionApproval(args);
  assert.equal(approved.approved_remaining_quantity, "1");
  assert.equal(
    fixture.requirement.effective_limit_quantity,
    "99999999999998.999999",
  );
  fixture.decision().production_material_requirement_id =
    fixture.outsourcedRequirement.id;
  await assert.rejects(
    ensureManualAcceptanceProductionExceptionApproval({ ...args, apply: true }),
    /exact fully issued direct/u,
  );
  assert.equal(fixture.mutations(), 3);
});

test("receipt quality readback uses the formal quality list instead of an empty receipt embed", async () => {
  const receipt = { id: 41, items: [{ id: 51 }] };
  const inspection = {
    id: 61,
    inspection_no: "IQC-PR-41-ITEM-51",
    purchase_receipt_id: 41,
    purchase_receipt_item_id: 51,
    source_type: "PURCHASE_RECEIPT",
    inspection_type: "INCOMING",
    status: "SUBMITTED",
  };
  const result = await readPurchaseReceiptQualities(async (request) => {
    assert.deepEqual(request, {
      domain: "quality",
      method: "list_quality_inspections",
      params: {
        purchase_receipt_id: 41,
        source_type: "PURCHASE_RECEIPT",
        inspection_type: "INCOMING",
        include_superseded: true,
        limit: 200,
        offset: 0,
      },
    });
    return { quality_inspections: [inspection], total: 1 };
  }, receipt);
  assert.deepEqual(result.generated, [inspection]);
  assert.deepEqual(result.inspections, [inspection]);
});

test("DRAFT quality sample cancels the generated inspection and reuses one replacement", async () => {
  const receipt = { id: 41, items: [{ id: 51 }] };
  const generated = {
    id: 61,
    inspection_no: "IQC-PR-41-ITEM-51",
    purchase_receipt_id: 41,
    purchase_receipt_item_id: 51,
    source_type: "PURCHASE_RECEIPT",
    inspection_type: "INCOMING",
    status: "SUBMITTED",
  };
  const inspections = [generated];
  let mutations = 0;
  const rpc = async ({ domain, method, params }) => {
    assert.equal(domain, "quality");
    if (
      method === "list_quality_inspections" &&
      params.purchase_receipt_id === 41
    ) {
      return {
        quality_inspections: structuredClone(inspections),
        total: inspections.length,
      };
    }
    if (method === "list_quality_inspections") {
      return {
        quality_inspections: inspections.filter(
          (item) => item.inspection_no === params.keyword,
        ),
      };
    }
    if (method === "cancel_quality_inspection") {
      mutations += 1;
      generated.status = "CANCELLED";
      return { quality_inspection: structuredClone(generated) };
    }
    if (method === "create_quality_inspection_draft") {
      mutations += 1;
      inspections.push({
        id: 62,
        inspection_no: params.inspection_no,
        purchase_receipt_id: params.purchase_receipt_id,
        purchase_receipt_item_id: params.purchase_receipt_item_id,
        source_type: "PURCHASE_RECEIPT",
        inspection_type: "INCOMING",
        status: "DRAFT",
      });
      return { quality_inspection: structuredClone(inspections.at(-1)) };
    }
    throw new Error(`unexpected RPC ${domain}.${method}`);
  };
  const receiptPlan = {
    receiptNo: "PR-001",
    status: "DRAFT",
    qualityTarget: "DRAFT",
    qualityDraftNo: "TEST-YS-260715V3-ZJ901",
  };
  const first = await ensureReceiptQualities(rpc, receipt, receiptPlan, {
    anchorDate: "2026-07-15",
  });
  assert.deepEqual(first.map((item) => item.status).sort(), [
    "CANCELLED",
    "DRAFT",
  ]);
  assert.equal(mutations, 2);
  const second = await ensureReceiptQualities(rpc, receipt, receiptPlan, {
    anchorDate: "2026-07-15",
  });
  assert.deepEqual(second.map((item) => item.status).sort(), [
    "CANCELLED",
    "DRAFT",
  ]);
  assert.equal(mutations, 2);
});

test("quality decision fixtures send approximate percentages as required string pairs", async () => {
  const cases = [
    {
      target: "PASSED",
      method: "pass_quality_inspection",
      result: "PASS",
      operator: "APPROX",
      percent: "5",
    },
    {
      target: "REJECTED",
      method: "reject_quality_inspection",
      result: "REJECT",
      operator: "GT",
      percent: "50",
    },
  ];

  for (const scenario of cases) {
    const receipt = { id: 41, items: [{ id: 51 }] };
    const inspection = {
      id: 61,
      inspection_no: "IQC-PR-41-ITEM-51",
      purchase_receipt_id: 41,
      purchase_receipt_item_id: 51,
      source_type: "PURCHASE_RECEIPT",
      inspection_type: "INCOMING",
      status: "SUBMITTED",
    };
    let decision;
    const result = await ensureReceiptQualities(
      async ({ domain, method, params }) => {
        assert.equal(domain, "quality");
        if (method === "list_quality_inspections") {
          return {
            quality_inspections: [structuredClone(inspection)],
            total: 1,
          };
        }
        assert.equal(method, scenario.method);
        decision = structuredClone(params);
        return {
          quality_inspection: {
            ...inspection,
            status: scenario.target,
            result: scenario.result,
            defect_rate_operator: params.defect_rate_operator,
            defect_rate_percent: params.defect_rate_percent,
          },
        };
      },
      receipt,
      {
        receiptNo: "PR-001",
        status: "DRAFT",
        qualityTarget: scenario.target,
      },
      { anchorDate: "2026-07-15" },
    );

    assert.equal(result[0].status, scenario.target);
    assert.equal(decision.defect_rate_operator, scenario.operator);
    assert.equal(decision.defect_rate_percent, scenario.percent);
    assert.equal(typeof decision.defect_rate_percent, "string");
  }
});

test("receipt quality verification reads exact persisted states without mutation", async () => {
  const receipt = { id: 41, items: [{ id: 51 }] };
  const inspections = [
    {
      id: 61,
      inspection_no: "IQC-PR-41-ITEM-51",
      purchase_receipt_id: 41,
      purchase_receipt_item_id: 51,
      source_type: "PURCHASE_RECEIPT",
      inspection_type: "INCOMING",
      status: "CANCELLED",
    },
    {
      id: 62,
      inspection_no: "TEST-YS-260715V3-ZJ901",
      purchase_receipt_id: 41,
      purchase_receipt_item_id: 51,
      source_type: "PURCHASE_RECEIPT",
      inspection_type: "INCOMING",
      status: "DRAFT",
    },
  ];
  let calls = 0;
  const result = await verifyReceiptQualities(
    async ({ method, params }) => {
      calls += 1;
      assert.equal(method, "list_quality_inspections");
      assert.equal(params.purchase_receipt_id, 41);
      return {
        quality_inspections: structuredClone(inspections),
        total: inspections.length,
      };
    },
    receipt,
    {
      receiptNo: "PR-001",
      status: "DRAFT",
      qualityTarget: "DRAFT",
      qualityDraftNo: "TEST-YS-260715V3-ZJ901",
    },
  );
  assert.deepEqual(result, inspections);
  assert.equal(calls, 1);
});

test("authoritative lifecycle records win over stale source readback", () => {
  assert.deepEqual(
    mergeManualAcceptanceFactReferences(
      [{ id: 1, order_no: "MO-1", status: "RELEASED" }],
      [{ id: 1, order_no: "MO-1", status: "CLOSED" }],
    ),
    [{ id: 1, order_no: "MO-1", status: "CLOSED" }],
  );
});

test("final finance evidence reads the settled facts after payments and rejects identity drift", async () => {
  const plan = { dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION };
  const old = { id: 21, fact_no: "TEST-YS-261229V10-YS014", fact_type: "RECEIVABLE", status: "POSTED" };
  const settled = { ...old, status: "SETTLED", outstanding_amount: "0" };
  const read = async (request) => {
    assert.equal(request.method, "list_finance_facts");
    assert.equal(request.actor, "finance");
    assert.equal(request.params.keyword, "TEST-YS-261229V10-");
    return { finance_facts: [settled], total: 1 };
  };
  assert.deepEqual(await readFinalManualAcceptanceFinanceFacts(read, plan, [old]), [settled]);
  assert.equal(old.status, "POSTED");
  await assert.rejects(
    () => readFinalManualAcceptanceFinanceFacts(read, plan, [{ ...old, fact_type: "PAYABLE" }]),
    /lost identity/u,
  );
});

test("final inventory readback runs after all facts and rejects truncated pages", async () => {
  const calls = [];
  const rpc = async ({ method, params }) => {
    calls.push({ method, params });
    if (method === "list_inventory_lots") {
      const id = Number(params.keyword.split("-").at(-1));
      return {
        inventory_lots: [
          {
            id,
            lot_no: params.keyword,
            status: id === 1 ? "HOLD" : "REJECTED",
          },
        ],
        total: 1,
      };
    }
    if (method === "list_inventory_balances") {
      return {
        inventory_balances: [{ id: params.lot_id * 10, lot_id: params.lot_id }],
        total: 1,
      };
    }
    if (method === "list_inventory_txns") {
      return {
        inventory_txns: [{ id: params.lot_id * 100, lot_id: params.lot_id }],
        total: 1,
      };
    }
    throw new Error(`unexpected method ${method}`);
  };
  const result = await readManualAcceptanceFinalInventoryReferences(rpc, [
    { id: 2, lot_no: "LOT-2" },
    { id: 1, lot_no: "LOT-1" },
    { id: 2, lot_no: "LOT-2" },
  ]);
  assert.deepEqual(
    result.inventoryLots.map((item) => item.id),
    [2, 1],
  );
  assert.deepEqual(
    result.inventoryLots.map((item) => item.status),
    ["REJECTED", "HOLD"],
  );
  assert.deepEqual(
    result.inventoryBalances.map((item) => item.id),
    [20, 10],
  );
  assert.deepEqual(
    result.inventoryTxns.map((item) => item.id),
    [200, 100],
  );
  assert.equal(calls.length, 6);

  await assert.rejects(
    readManualAcceptanceFinalInventoryReferences(
      async ({ method }) => {
        if (method === "list_inventory_lots") {
          return { inventory_lots: [{ id: 1, lot_no: "LOT-1" }], total: 1 };
        }
        if (method === "list_inventory_balances") {
          return { inventory_balances: [{ id: 10 }], total: 2 };
        }
        return { inventory_txns: [], total: 0 };
      },
      [{ id: 1, lot_no: "LOT-1" }],
    ),
    /balance readback was truncated/u,
  );
});

test("partial source-driven phase fails before replay mutation", async () => {
  let mutations = 0;
  let reads = 0;
  const rows = new Map([["ONE", { id: 1, fact_no: "ONE", status: "POSTED" }]]);
  await assert.rejects(
    () =>
      reuseOrApplyManualAcceptanceFactPhase({
        phase: "production PROD-001",
        apply: true,
        rpc: async ({ params }) => ({
          records: rows.has(params.keyword) ? [rows.get(params.keyword)] : [],
        }),
        specs: ["ONE", "TWO"].map((businessNo) => ({
          domain: "test",
          method: "list",
          listKey: "records",
          businessField: "fact_no",
          businessNo,
          statuses: new Set(["POSTED"]),
        })),
        mutate: async () => {
          mutations += 1;
        },
        readComplete: async () => {
          reads += 1;
        },
      }),
    /phase is partial/u,
  );
  assert.equal(mutations, 0);
  assert.equal(reads, 0);
});

test("verified contiguous partial phase resumes and reaches an exact complete readback", async () => {
  let mutations = 0;
  let reads = 0;
  let partialValidations = 0;
  const rows = new Map([["ONE", { id: 1, fact_no: "ONE", status: "POSTED" }]]);
  const specs = ["ONE", "TWO"].map((businessNo) => ({
    domain: "test",
    method: "list",
    listKey: "records",
    businessField: "fact_no",
    businessNo,
    statuses: new Set(["POSTED"]),
  }));
  const result = await reuseOrApplyManualAcceptanceFactPhase({
    phase: "outsourcing OUT-RECOVER",
    apply: true,
    rpc: async ({ params }) => ({
      records: rows.has(params.keyword) ? [rows.get(params.keyword)] : [],
    }),
    specs,
    allowVerifiedPartialResume: true,
    validatePartialRecords: async (records) => {
      partialValidations += 1;
      assert.deepEqual(
        records.map((record) => record.fact_no),
        ["ONE"],
      );
    },
    mutate: async () => {
      mutations += 1;
      rows.set("TWO", { id: 2, fact_no: "TWO", status: "POSTED" });
    },
    readComplete: async () => {
      reads += 1;
      return { complete: true };
    },
  });
  assert.deepEqual(result, { complete: true });
  assert.equal(partialValidations, 1);
  assert.equal(mutations, 1);
  assert.equal(reads, 1);
});

function productionResumeFixture(checkpoint) {
  const report = sourceReport();
  const candidate =
    buildManualAcceptanceFactPlan(report).productionCandidates[0];
  const sourcePlan = buildSourceDrivenFactPlan(report, {
    instanceKey: "PROD-RESUME",
    enabledPhases: ["production"],
    production: {
      salesOrder: candidate.salesOrder,
      item: candidate.item,
      bom: { id: candidate.bom.id, status: candidate.bom.status },
      plannedQuantity: "3",
      route: candidate.route,
      fabricOutsourcing: {
        order: candidate.fabricOutsourcing.order,
        item: {
          ...candidate.fabricOutsourcing.item,
          id: candidate.fabricOutsourcing.item.outsourcingOrderItemId,
        },
        warehouseId: 301,
        lotId: 5000,
        quantity: "3",
      },
      materialIssues: candidate.bom.items.map((item) => ({
        materialId: item.materialId,
        unitId: item.unitId,
        warehouseId: 301,
        lotId: 5000,
        quantity: "3",
      })),
      completion: {
        warehouseId: 302,
        newLotNo: "YS-V5-CP-RESUME",
        quantity: "3",
        checkpoint,
      },
    },
  });
  const specs = sourceDrivenPhaseIdentitySpecs(sourcePlan, "production");
  const identity = sourcePlan.identities.production;
  const source = sourcePlan.phases.production.source;
  const order = {
    id: 10_001,
    order_no: specs[0].businessNo,
    status: "RELEASED",
  };
  const orderItem = {
    id: 11_001,
    production_order_id: order.id,
    line_no: 1,
    product_id: source.item.productId,
    product_sku_id: source.item.productSkuId ?? null,
    unit_id: source.item.unitId,
    planned_quantity: source.plannedQuantity,
    sales_order_item_id: source.item.id,
    bom_header_id: source.bom.id,
    route_code: source.route.code,
    customer_inspection_required: source.route.customerInspectionRequired,
  };
  const requirements = source.materialIssues.map((item, index) => ({
    id: 12_001 + index,
    material_id: item.materialId,
    unit_id: item.unitId,
  }));
  const records = [
    order,
    ...source.directMaterialIssues.map((item, index) => ({
      id: 13_001 + index,
      fact_no: identity.materialIssues[index].businessNo,
      status: "POSTED",
      fact_type: "MATERIAL_ISSUE",
      subject_type: "MATERIAL",
      subject_id: item.materialId,
      warehouse_id: item.warehouseId,
      unit_id: item.unitId,
      lot_id: item.lotId,
      quantity: item.quantity,
      source_type: "PRODUCTION_ORDER",
      source_id: order.id,
      source_line_id: requirements[index].id,
      idempotency_key: identity.materialIssues[index].idempotencyKey,
    })),
    {
      id: 13_999,
      fact_no: identity.fabricIssue.businessNo,
      status: "POSTED",
      fact_type: "MATERIAL_ISSUE",
      subject_type: "MATERIAL",
      subject_id: source.fabricOutsourcing.item.materialId,
      warehouse_id: source.fabricOutsourcing.warehouseId,
      unit_id: source.fabricOutsourcing.item.unitId,
      lot_id: source.fabricOutsourcing.lotId,
      quantity: source.fabricOutsourcing.quantity,
      source_type: "OUTSOURCING_ORDER",
      source_id: source.fabricOutsourcing.order.id,
      source_line_id: source.fabricOutsourcing.item.id,
      idempotency_key: identity.fabricIssue.idempotencyKey,
    },
    {
      id: 14_001,
      production_wip_batch_id: 15_001,
      fact_no: identity.completion.businessNo,
      status: "POSTED",
      fact_type: "FINISHED_GOODS_RECEIPT",
      subject_type: "PRODUCT",
      subject_id: source.item.productId,
      product_sku_id: source.item.productSkuId ?? null,
      warehouse_id: source.completion.warehouseId,
      unit_id: source.item.unitId,
      quantity: source.completion.quantity,
      source_type: "PRODUCTION_ORDER",
      source_id: order.id,
      source_line_id: orderItem.id,
      idempotency_key: identity.completion.idempotencyKey,
    },
  ];
  return {
    sourcePlan,
    specs,
    records,
    detail: {
      production_order_items: [orderItem],
      production_material_requirements: requirements,
    },
  };
}

test("production phase identities and counts exclude receipts before handwork release", async () => {
  for (const checkpoint of ["pending-return", "pending-inspection", "draft-receipt", "pending-packaging", undefined]) {
    const { sourcePlan, records, specs, detail } = productionResumeFixture(checkpoint);
    const receipt = records.at(-1);
    const beforeRelease = ["pending-return", "pending-inspection"].includes(checkpoint);
    const expected = beforeRelease ? records.slice(0, -1) : records;
    assert.deepEqual(specs.map((spec) => spec.businessNo), expected.map((row) => row.order_no || row.fact_no));
    if (beforeRelease) {
      await assert.rejects(validateProductionPhasePartialRecords(async () => detail, sourcePlan, records), /record prefix/u);
    } else {
      receipt.status = checkpoint === "draft-receipt" ? "DRAFT" : "POSTED";
      assert.deepEqual([...specs.at(-1).statuses], [receipt.status]);
    }
    await validateProductionPhaseRecords(async () => detail, sourcePlan, expected);
  }
});

test("SC844 verifies the pending handwork gate and quality task photo without warehouse stock", async () => {
  const line = { checkpoint: "pending-inspection", productionOrderId: 10, productionOrderNo: "SC844",
    salesOrderItemId: 21, productId: 31, productSkuId: 32, unitId: 33, quantity: "18", receiptId: null };
  const sourceReport = { referenceRecords: { products: [{ id: 31, code: "P" }], skus: [{ id: 32, code: "S" }] } };
  const gate = { id: 51, production_wip_batch_id: 43, gate_code: "FINISHED_GOODS", status: "DRAFT" };
  const route = {
    production_order: { id: 10, order_no: "SC844" },
    production_order_items: [{ id: 41, sales_order_item_id: 21, product_id: 31, product_sku_id: 32, unit_id: 33 }],
    production_order_operations: [{ id: 42, production_order_item_id: 41, operation_code: "HANDWORK" }],
    production_wip_batches: [{ id: 43, production_order_item_id: 41, production_order_operation_id: 42,
      flow_type: "NORMAL", status: "WAITING_QUALITY", quantity: "18" }],
    finished_goods_receipts: [], quality_inspections: [gate],
  };
  const photo = { kind: "product", product_id: 31, image_attachment_id: 61 };
  const scope = { source_type: "quality_inspection", source_id: 51, task_group: "handoff_production_quality" };
  const rpc = async ({ actor, domain, method, params }) => {
    assert.equal(actor, domain === "production_wip" ? "production" : "quality");
    switch (`${domain}.${method}`) {
      case "production_wip.get_production_wip":
        assert.deepEqual(params, { production_order_id: 10 });
        return route;
      case "quality.get_quality_inspection":
        assert.deepEqual(params, { id: 51 });
        return { quality_inspection: { ...gate, inspection_no: "WIP-43-FINISHED_GOODS",
          source_type: "PRODUCTION_WIP", source_id: 43, subject_type: "WIP", subject_id: 43 } };
      case "attachment.list_product_image_references":
        assert.deepEqual(params, { product_ids: [31] });
        return { images: [{ product_id: 31, image_attachment_id: 61 }] };
      case "workflow.list_tasks":
        assert.deepEqual(params, { ...scope, limit: 20 });
        return { tasks: [{ ...scope, id: 71, task_code: "Q71", owner_role_key: "quality", task_status_key: "ready",
          display_context: { available: true, items: [photo] } }] };
      default:
        assert.fail(`unexpected call ${domain}.${method}`);
    }
  };
  const verify = () => verifyFormCoverageWarehouseWork({ rpc, orders: [{ stock: [line] }], sourceReport });
  const [work] = await verify();
  assert.deepEqual([work.kind, work.stage, work.orderNo, work.receiptNo, work.workId, work.taskCode, work.imageId],
    ["QUALITY", "AWAITING_QUALITY", "SC844", null, 51, "Q71", 61]);
  gate.gate_code = "SAMPLING";
  await assert.rejects(verify, /gate_code differs/u);
  gate.gate_code = "FINISHED_GOODS";
  gate.status = "PASSED";
  await assert.rejects(verify, /SC844 is missing/u);
  gate.status = "SUBMITTED";
  await verify();
  photo.image_attachment_id = 62;
  await assert.rejects(verify, /no ready task with its product photo/u);
});

test("fact plans ceil fractional BOM demand by persisted unit precision before writes", () => {
  for (const [precision, expected] of [
    [0, "1"],
    [3, "0.613"],
    [6, "0.6126"],
  ]) {
    const report = sourceReport();
    report.referenceRecords.units[0].precision = precision;
    const item =
      report.referenceRecords.sourceDrivenFacts.sourceCandidates
        .productionCandidates[0].bom.items[0];
    item.quantity = "0.2";
    item.lossRate = "0.021";
    const plan = buildManualAcceptanceFactPlan(report);
    assert(
      plan.productionCandidates.every(
        (candidate) => candidate.bom.items[0].requiredQuantity === expected,
      ),
    );
  }
  const report = sourceReport();
  report.referenceRecords.units = [];
  assert.throws(() => buildManualAcceptanceFactPlan(report), /unit precision/u);
});

function salesResumeFixture() {
  const report = sourceReport();
  const candidate =
    buildManualAcceptanceFactPlan(report).productionCandidates[0];
  const sourcePlan = buildSourceDrivenFactPlan(report, {
    instanceKey: "SALE-RESUME",
    enabledPhases: ["sales"],
    sales: {
      order: candidate.salesOrder,
      item: candidate.item,
      inventory: { warehouseId: 302, lotId: 13_000, quantity: "1" },
    },
  });
  const specs = sourceDrivenPhaseIdentitySpecs(sourcePlan, "sales");
  const identity = sourcePlan.identities.sales;
  const source = sourcePlan.phases.sales.source;
  const reservation = {
    id: 20_001,
    reservation_no: identity.reservation.businessNo,
    status: "ACTIVE",
    sales_order_id: source.order.id,
    sales_order_item_id: source.item.id,
    product_id: source.item.productId,
    product_sku_id: source.item.productSkuId ?? null,
    warehouse_id: source.inventory.warehouseId,
    unit_id: source.item.unitId,
    lot_id: source.inventory.lotId,
    quantity: source.inventory.quantity,
    idempotency_key: identity.reservation.idempotencyKey,
  };
  const shipment = {
    id: 20_002,
    shipment_no: identity.shipment.businessNo,
    status: "SHIPPED",
    sales_order_id: source.order.id,
    customer_id: source.order.customerId,
    customer_snapshot: source.order.customerSnapshot,
    idempotency_key: identity.shipment.idempotencyKey,
    items: [
      {
        sales_order_item_id: source.item.id,
        product_id: source.item.productId,
        product_sku_id: source.item.productSkuId ?? null,
        warehouse_id: source.inventory.warehouseId,
        unit_id: source.item.unitId,
        lot_id: source.inventory.lotId,
        quantity: source.inventory.quantity,
      },
    ],
  };
  const receivable = {
    id: 20_003,
    fact_no: identity.receivable.businessNo,
    status: "POSTED",
    fact_type: "RECEIVABLE",
    source_type: "SHIPMENT",
    source_id: shipment.id,
    idempotency_key: identity.receivable.idempotencyKey,
  };
  const receivableReconciliation = {
    id: 20_004,
    fact_no: identity.receivableReconciliation.businessNo,
    status: "POSTED",
    fact_type: "RECONCILIATION",
    source_type: "FINANCE_FACT",
    source_id: receivable.id,
    idempotency_key: identity.receivableReconciliation.idempotencyKey,
  };
  const invoice = {
    id: 20_005,
    fact_no: identity.invoice.businessNo,
    status: "POSTED",
    fact_type: "INVOICE",
    source_type: "SHIPMENT",
    source_id: shipment.id,
    idempotency_key: identity.invoice.idempotencyKey,
  };
  const invoiceReconciliation = {
    id: 20_006,
    fact_no: identity.invoiceReconciliation.businessNo,
    status: "POSTED",
    fact_type: "RECONCILIATION",
    source_type: "FINANCE_FACT",
    source_id: invoice.id,
    idempotency_key: identity.invoiceReconciliation.idempotencyKey,
  };
  return {
    sourcePlan,
    specs,
    records: [
      reservation,
      shipment,
      receivable,
      receivableReconciliation,
      invoice,
      invoiceReconciliation,
    ],
  };
}

function phaseLookupRPC(specs, rows, productionDetail) {
  return async ({ method, params }) => {
    if (method === "get_production_order") return productionDetail;
    const spec = specs.find((item) => item.businessNo === params.keyword);
    if (!spec) throw new Error(`unexpected phase lookup ${method}`);
    const record = rows.get(spec.businessNo);
    return { [spec.listKey]: record ? [structuredClone(record)] : [] };
  };
}

test("a sole exact production draft can resume but a draft with material requirements cannot", async () => {
  const f = productionResumeFixture();
  const draft = { ...f.records[0], status: "DRAFT" };
  const detail = { ...f.detail, production_material_requirements: [] };
  assert.equal(f.specs[0].statuses.has("DRAFT"), false);
  assert.equal(f.specs[0].partialStatuses.has("DRAFT"), true);
  await validateProductionPhasePartialRecords(
    async () => detail,
    f.sourcePlan,
    [draft],
  );
  await assert.rejects(
    validateProductionPhasePartialRecords(async () => f.detail, f.sourcePlan, [
      draft,
    ]),
    /conflicting production lines/,
  );
});

test("sales readback preserves the exact completed finance approval task anchor", async () => {
  const sales = salesResumeFixture();
  const [
    reservation,
    rawShipment,
    receivable,
    receivableReconciliation,
    invoice,
    invoiceReconciliation,
  ] = sales.records;
  const shipment = {
    ...rawShipment,
    finance_release_status: "APPROVED",
    finance_release_process_instance_id: 30_000,
    finance_release_process_node_id: 30_002,
  };
  const approvalTask = {
    id: 30_003,
    task_code: "PROC-30000-NODE-30001-A1",
    task_group: "shipment_finance_approval",
    source_type: "shipment",
    source_id: shipment.id,
    task_status_key: "done",
    owner_role_key: "finance",
    process_instance_id: 30_000,
    process_node_instance_id: 30_001,
    version: 2,
  };
  const rows = new Map(
    [
      reservation,
      shipment,
      receivable,
      receivableReconciliation,
      invoice,
      invoiceReconciliation,
    ].map((record, index) => [sales.specs[index].businessNo, record]),
  );
  const calls = [];
  const rpc = async ({ domain, method, params }) => {
    calls.push({ domain, method, params });
    if (domain === "workflow" && method === "list_tasks") {
      return { tasks: [structuredClone(approvalTask)], total: 1 };
    }
    const spec = sales.specs.find(
      (candidate) => candidate.businessNo === params.keyword,
    );
    if (!spec) throw new Error(`unexpected sales readback ${domain}.${method}`);
    const record = rows.get(spec.businessNo);
    return { [spec.listKey]: record ? [structuredClone(record)] : [] };
  };

  const result = await readManualAcceptanceSalesPlan(rpc, sales.sourcePlan);

  assert.deepEqual(result, {
    reservation,
    shipment,
    finance: [
      receivable,
      receivableReconciliation,
      invoice,
      invoiceReconciliation,
    ],
    approvalTask,
  });
  assert.deepEqual(
    calls.find(
      (call) => call.domain === "workflow" && call.method === "list_tasks",
    )?.params,
    {
      task_group: "shipment_finance_approval",
      source_type: "shipment",
      source_id: shipment.id,
      limit: 20,
      offset: 0,
    },
  );
});

test("verified production and sales prefixes resume and reach exact complete readback", async () => {
  const production = productionResumeFixture();
  const productionRows = new Map(
    production.records
      .slice(0, 2)
      .map((record, index) => [production.specs[index].businessNo, record]),
  );
  let productionMutations = 0;
  const productionResult = await reuseOrApplyManualAcceptanceFactPhase({
    phase: "production PROD-RESUME",
    apply: true,
    specs: production.specs,
    rpc: phaseLookupRPC(production.specs, productionRows, production.detail),
    allowVerifiedPartialResume: true,
    validatePartialRecords: (records) =>
      validateProductionPhasePartialRecords(
        phaseLookupRPC(production.specs, productionRows, production.detail),
        production.sourcePlan,
        records,
      ),
    validateRecords: (records) =>
      validateProductionPhasePartialRecords(
        phaseLookupRPC(production.specs, productionRows, production.detail),
        production.sourcePlan,
        records,
      ),
    mutate: async () => {
      productionMutations += 1;
      production.records.slice(2).forEach((record, index) => {
        productionRows.set(production.specs[index + 2].businessNo, record);
      });
    },
    readComplete: async () => ({ phase: "production", complete: true }),
  });
  assert.deepEqual(productionResult, {
    phase: "production",
    complete: true,
  });
  assert.equal(productionMutations, 1);

  const sales = salesResumeFixture();
  const salesRows = new Map(
    sales.records
      .slice(0, 3)
      .map((record, index) => [sales.specs[index].businessNo, record]),
  );
  let salesMutations = 0;
  const salesResult = await reuseOrApplyManualAcceptanceFactPhase({
    phase: "sales SALE-RESUME",
    apply: true,
    specs: sales.specs,
    rpc: phaseLookupRPC(sales.specs, salesRows),
    allowVerifiedPartialResume: true,
    validatePartialRecords: (records) =>
      validateSalesPhasePartialRecords(sales.sourcePlan, records),
    validateRecords: (records) =>
      validateSalesPhaseRecords(sales.sourcePlan, records),
    mutate: async () => {
      salesMutations += 1;
      sales.records.slice(3).forEach((record, index) => {
        salesRows.set(sales.specs[index + 3].businessNo, record);
      });
    },
    readComplete: async () => ({ phase: "sales", complete: true }),
  });
  assert.deepEqual(salesResult, { phase: "sales", complete: true });
  assert.equal(salesMutations, 1);
});

test("partial replay rejects gaps, status or source drift, and records beyond the plan", async () => {
  const sales = salesResumeFixture();
  let mutations = 0;
  const gapRows = new Map([
    [sales.specs[0].businessNo, sales.records[0]],
    [sales.specs[2].businessNo, sales.records[2]],
  ]);
  await assert.rejects(
    () =>
      reuseOrApplyManualAcceptanceFactPhase({
        phase: "sales SALE-GAP",
        apply: true,
        specs: sales.specs,
        rpc: phaseLookupRPC(sales.specs, gapRows),
        allowVerifiedPartialResume: true,
        validatePartialRecords: (records) =>
          validateSalesPhasePartialRecords(sales.sourcePlan, records),
        mutate: async () => {
          mutations += 1;
        },
        readComplete: async () => ({ complete: true }),
      }),
    /non-contiguous/u,
  );

  const statusRows = new Map([
    [sales.specs[0].businessNo, { ...sales.records[0], status: "CANCELLED" }],
  ]);
  await assert.rejects(
    () =>
      reuseOrApplyManualAcceptanceFactPhase({
        phase: "sales SALE-STATUS",
        apply: true,
        specs: sales.specs,
        rpc: phaseLookupRPC(sales.specs, statusRows),
        allowVerifiedPartialResume: true,
        validatePartialRecords: (records) =>
          validateSalesPhasePartialRecords(sales.sourcePlan, records),
        mutate: async () => {
          mutations += 1;
        },
        readComplete: async () => ({ complete: true }),
      }),
    /conflicting status CANCELLED/u,
  );

  const sourceRows = new Map([
    [
      sales.specs[0].businessNo,
      {
        ...sales.records[0],
        sales_order_id: sales.records[0].sales_order_id + 1,
      },
    ],
  ]);
  await assert.rejects(
    () =>
      reuseOrApplyManualAcceptanceFactPhase({
        phase: "sales SALE-SOURCE",
        apply: true,
        specs: sales.specs,
        rpc: phaseLookupRPC(sales.specs, sourceRows),
        allowVerifiedPartialResume: true,
        validatePartialRecords: (records) =>
          validateSalesPhasePartialRecords(sales.sourcePlan, records),
        mutate: async () => {
          mutations += 1;
        },
        readComplete: async () => ({ complete: true }),
      }),
    /conflicting sales_order_id/u,
  );
  assert.throws(
    () =>
      validateSalesPhasePartialRecords(sales.sourcePlan, [
        ...sales.records,
        { id: 99_999 },
      ]),
    /1-6 record prefix/u,
  );

  const production = productionResumeFixture();
  const productionRows = new Map([
    [production.specs[0].businessNo, production.records[0]],
    [
      production.specs[1].businessNo,
      {
        ...production.records[1],
        source_id: production.records[1].source_id + 1,
      },
    ],
  ]);
  await assert.rejects(
    () =>
      validateProductionPhasePartialRecords(
        phaseLookupRPC(production.specs, productionRows, production.detail),
        production.sourcePlan,
        [...productionRows.values()],
      ),
    /conflicting source_id/u,
  );
  await assert.rejects(
    () =>
      validateProductionPhasePartialRecords(
        phaseLookupRPC(production.specs, productionRows, production.detail),
        production.sourcePlan,
        [...production.records, { id: 99_998 }],
      ),
    /record prefix/u,
  );
  assert.equal(mutations, 0);
});

test("verified partial resume still rejects semantic drift before mutation", async () => {
  let mutations = 0;
  await assert.rejects(
    () =>
      reuseOrApplyManualAcceptanceFactPhase({
        phase: "outsourcing OUT-CONFLICT",
        apply: true,
        rpc: async ({ params }) => ({
          records:
            params.keyword === "ONE"
              ? [{ id: 1, fact_no: "ONE", status: "POSTED" }]
              : [],
        }),
        specs: ["ONE", "TWO"].map((businessNo) => ({
          domain: "test",
          method: "list",
          listKey: "records",
          businessField: "fact_no",
          businessNo,
          statuses: new Set(["POSTED"]),
        })),
        allowVerifiedPartialResume: true,
        validatePartialRecords: async () => {
          throw new Error("partial source grain conflicts");
        },
        mutate: async () => {
          mutations += 1;
        },
        readComplete: async () => ({ complete: true }),
      }),
    /partial source grain conflicts/u,
  );
  assert.equal(mutations, 0);
});

test("same-number semantic collision fails before replay mutation", async () => {
  let mutations = 0;
  let reads = 0;
  await assert.rejects(
    () =>
      reuseOrApplyManualAcceptanceFactPhase({
        phase: "sales SALE-SEMANTIC",
        apply: true,
        specs: [
          {
            domain: "operational_fact",
            method: "list_stock_reservations",
            listKey: "stock_reservations",
            businessField: "reservation_no",
            businessNo: "RSV-SAME",
            statuses: new Set(["ACTIVE"]),
          },
        ],
        rpc: async () => ({
          stock_reservations: [
            { id: 1, reservation_no: "RSV-SAME", status: "ACTIVE" },
          ],
        }),
        mutate: async () => {
          mutations += 1;
        },
        validateRecords: async () => {
          throw new Error("reservation source grain conflicts");
        },
        readComplete: async () => {
          reads += 1;
        },
      }),
    /source grain conflicts/u,
  );
  assert.equal(mutations, 0);
  assert.equal(reads, 0);
});

test("sales phase semantic validator rejects an exact number bound to the wrong source", () => {
  const report = sourceReport();
  const candidate =
    buildManualAcceptanceFactPlan(report).productionCandidates[0];
  const sourcePlan = buildSourceDrivenFactPlan(report, {
    instanceKey: "SALE-SEMANTIC",
    enabledPhases: ["sales"],
    sales: {
      order: candidate.salesOrder,
      item: candidate.item,
      inventory: { warehouseId: 302, lotId: 13000, quantity: "1" },
    },
  });
  const identity = sourcePlan.identities.sales;
  const reservation = {
    id: 1,
    status: "ACTIVE",
    sales_order_id: candidate.salesOrder.id,
    sales_order_item_id: candidate.item.id,
    product_id: candidate.item.productId,
    product_sku_id: candidate.item.productSkuId ?? null,
    warehouse_id: 302,
    unit_id: candidate.item.unitId,
    lot_id: 13000,
    quantity: "1",
    idempotency_key: identity.reservation.idempotencyKey,
  };
  const shipment = {
    id: 2,
    status: "SHIPPED",
    sales_order_id: candidate.salesOrder.id,
    customer_id: candidate.salesOrder.customerId,
    customer_snapshot: candidate.salesOrder.customerSnapshot,
    idempotency_key: identity.shipment.idempotencyKey,
    items: [
      {
        sales_order_item_id: candidate.item.id,
        product_id: candidate.item.productId,
        product_sku_id: candidate.item.productSkuId ?? null,
        warehouse_id: 302,
        unit_id: candidate.item.unitId,
        lot_id: 13000,
        quantity: "1",
      },
    ],
  };
  const receivable = {
    id: 3,
    fact_type: "RECEIVABLE",
    source_type: "SHIPMENT",
    source_id: shipment.id,
    idempotency_key: identity.receivable.idempotencyKey,
  };
  const receivableReconciliation = {
    id: 4,
    fact_type: "RECONCILIATION",
    source_type: "FINANCE_FACT",
    source_id: receivable.id,
    idempotency_key: identity.receivableReconciliation.idempotencyKey,
  };
  const invoice = {
    id: 5,
    fact_type: "INVOICE",
    source_type: "SHIPMENT",
    source_id: shipment.id,
    idempotency_key: identity.invoice.idempotencyKey,
  };
  const invoiceReconciliation = {
    id: 6,
    fact_type: "RECONCILIATION",
    source_type: "FINANCE_FACT",
    source_id: invoice.id,
    idempotency_key: identity.invoiceReconciliation.idempotencyKey,
  };
  validateSalesPhaseRecords(sourcePlan, [
    reservation,
    shipment,
    receivable,
    receivableReconciliation,
    invoice,
    invoiceReconciliation,
  ]);
  assert.throws(
    () =>
      validateSalesPhaseRecords(sourcePlan, [
        { ...reservation, sales_order_id: candidate.salesOrder.id + 1 },
        shipment,
        receivable,
        receivableReconciliation,
        invoice,
        invoiceReconciliation,
      ]),
    /conflicting sales_order_id/u,
  );
});

test("purchase correction validator rejects an existing number linked to another receipt", () => {
  assert.throws(
    () =>
      validatePurchaseCorrectionRecord(
        "adjustment",
        {
          id: 9,
          purchase_receipt_id: 100,
          items: [
            {
              purchase_receipt_item_id: 201,
              adjust_type: "QUANTITY_INCREASE",
              quantity: "1",
            },
          ],
        },
        { id: 101 },
        { id: 201 },
        { adjustType: "QUANTITY_INCREASE" },
      ),
    /conflicting purchase_receipt_id/u,
  );
});

test("complete sales phase with a consumed reservation replays without mutation", async () => {
  const report = sourceReport();
  const plan = buildManualAcceptanceFactPlan(report);
  const candidate = plan.productionCandidates[0];
  const sourcePlan = buildSourceDrivenFactPlan(report, {
    instanceKey: "SALE-REPLAY",
    enabledPhases: ["sales"],
    sales: {
      order: candidate.salesOrder,
      item: candidate.item,
      inventory: { warehouseId: 302, lotId: 13000, quantity: "1" },
    },
  });
  const specs = sourceDrivenPhaseIdentitySpecs(sourcePlan, "sales");
  const stored = new Map(
    specs.map((spec, index) => [
      spec.businessNo,
      {
        spec,
        record: {
          id: 60000 + index,
          [spec.businessField]: spec.businessNo,
          status:
            spec.listKey === "stock_reservations"
              ? "CONSUMED"
              : spec.listKey === "shipments"
                ? "SHIPPED"
                : "POSTED",
        },
      },
    ]),
  );
  let mutations = 0;
  let reads = 0;
  const replay = () =>
    reuseOrApplyManualAcceptanceFactPhase({
      phase: "sales SALE-REPLAY",
      apply: true,
      specs,
      rpc: async ({ params }) => {
        const value = stored.get(params.keyword);
        return { [value.spec.listKey]: [value.record] };
      },
      mutate: async () => {
        mutations += 1;
      },
      readComplete: async () => {
        reads += 1;
        return { complete: true };
      },
    });
  await replay();
  await replay();
  assert.equal(mutations, 0);
  assert.equal(reads, 2);
});

test("finance lifecycle uses stable business numbers and second apply is a no-op", async () => {
  const records = new Map();
  const payments = new Map();
  const paymentProcesses = new Map();
  const tasks = new Map();
  const baseIDs = new Set();
  let nextID = 50000;
  let nextProcessID = 60000;
  let nextNodeID = 70000;
  let nextTaskID = 80000;
  let mutations = 0;
  let creations = 0;
  const add = (record, base = true) => {
    const item = { id: nextID++, version: 1, ...record };
    records.set(item.id, item);
    if (base) baseIDs.add(item.id);
    return item;
  };
  for (const type of ["PAYABLE", "RECEIVABLE", "INVOICE"]) {
    for (const suffix of [
      "04",
      "01",
      "03",
      "02",
      "06",
      "05",
      "07",
      "08",
      "09",
      "10",
    ]) {
      const source = add({
        fact_no: `${type}-${suffix}`,
        fact_type: type,
        status: "POSTED",
        counterparty_type: type === "PAYABLE" ? "SUPPLIER" : "CUSTOMER",
        counterparty_id: type === "PAYABLE" ? 901 : 902,
        amount: "100",
        currency: "CNY",
        source_type: type === "PAYABLE" ? "OUTSOURCING_FACT" : "SHIPMENT",
        source_id: 70000 + nextID,
        source_no: `SOURCE-${type}-${suffix}`,
      });
      add({
        fact_no:
          type === "PAYABLE" && suffix === "01"
            ? "RECON-00-POSTED-PARENT"
            : type === "PAYABLE" && suffix === "02"
              ? "RECON-01-SETTLED-PARENT"
              : `RECON-${type}-${suffix}`,
        fact_type: "RECONCILIATION",
        status: "POSTED",
        counterparty_type: source.counterparty_type,
        counterparty_id: source.counterparty_id,
        amount: source.amount,
        currency: source.currency,
        source_type: "FINANCE_FACT",
        source_id: source.id,
        source_no: source.fact_no,
      });
    }
  }
  const processData = (state) => ({
    process_context: {
      process_instance: structuredClone(state.instance),
      nodes: structuredClone(state.nodes),
    },
    source_readback: structuredClone(payments.get(state.paymentID)),
  });
  const addTask = (state, node, ownerRoleKey, capability) => {
    const task = {
      id: nextTaskID++,
      version: 1,
      task_status_key: "ready",
      source_type: "finance_payment",
      source_id: state.paymentID,
      process_instance_id: state.instance.id,
      process_node_instance_id: node.id,
      owner_role_key: ownerRoleKey,
      required_capability_key: capability,
    };
    tasks.set(task.id, task);
    return task;
  };
  const rpc = async ({ actor, method, params }) => {
    if (method === "list_finance_facts") {
      return {
        finance_facts: [...records.values()].filter(
          (item) => item.fact_no === params.keyword,
        ),
      };
    }
    if (method === "create_finance_payment") {
      const existing = [...payments.values()].find(
        (item) => item.idempotency_key === params.idempotency_key,
      );
      if (existing) return { payment: structuredClone(existing) };
      assert.equal(actor, "finance");
      const created = {
        id: nextID++,
        version: 1,
        status: "DRAFT",
        payment_no: params.payment_no,
        kind: "SETTLEMENT",
        direction: params.direction,
        counterparty_type: params.counterparty_type,
        counterparty_id: params.counterparty_id,
        amount: params.amount,
        currency: params.currency,
        idempotency_key: params.idempotency_key,
        allocations: [],
      };
      payments.set(created.id, created);
      creations += 1;
      mutations += 1;
      return { payment: structuredClone(created) };
    }
    if (method === "get_finance_payment") {
      return { payment: structuredClone(payments.get(params.id)) };
    }
    if (method === "get_finance_payment_approval_process") {
      const state = paymentProcesses.get(params.finance_payment_id);
      return state
        ? processData(state)
        : {
            process_context: null,
            source_readback: structuredClone(
              payments.get(params.finance_payment_id),
            ),
          };
    }
    if (method === "start_finance_payment_approval_process") {
      assert.equal(actor, "finance");
      let state = paymentProcesses.get(params.finance_payment_id);
      if (!state) {
        const processInstanceID = nextProcessID++;
        const node = (nodeKey, nodeType, status = "pending") => ({
          id: nextNodeID++,
          process_instance_id: processInstanceID,
          node_key: nodeKey,
          node_type: nodeType,
          status,
          version: 1,
        });
        state = {
          paymentID: params.finance_payment_id,
          instance: {
            id: processInstanceID,
            process_key: "finance_payment_approval",
            status: "running",
          },
          nodes: [
            node("finance_payment_approval", "approval", "active"),
            node("approve_finance_payment", "domain_command"),
            node("finance_payment_execution", "human_task"),
            node("post_finance_payment", "domain_command"),
            node("end", "end"),
            node("reject_finance_payment", "domain_command"),
            node("rejected_end", "end"),
          ],
        };
        paymentProcesses.set(state.paymentID, state);
        addTask(state, state.nodes[0], "boss", "finance.payment.approve");
        mutations += 1;
      }
      return {
        ...processData(state),
        process_instance: structuredClone(state.instance),
        started_node: structuredClone(state.nodes[0]),
        nodes: structuredClone(state.nodes),
      };
    }
    if (method === "list_tasks") {
      return {
        tasks: [...tasks.values()]
          .filter(
            (item) =>
              item.source_type === params.source_type &&
              Number(item.source_id) === Number(params.source_id),
          )
          .map((item) => structuredClone(item)),
        total: tasks.size,
      };
    }
    if (method === "complete_task_action") {
      const task = tasks.get(params.task_id);
      assert.equal(task.task_status_key, "ready");
      assert.equal(params.expected_version, task.version);
      const state = [...paymentProcesses.values()].find(
        (item) => item.instance.id === task.process_instance_id,
      );
      const node = state.nodes.find(
        (item) => item.id === task.process_node_instance_id,
      );
      task.task_status_key = "done";
      task.version += 1;
      node.status = "completed";
      node.version += 1;
      if (node.node_key === "finance_payment_approval") {
        assert.equal(actor, "boss");
        assert.ok(params.payload.process_decision.reason);
        state.nodes[1].status = "completed";
        state.nodes[1].version += 1;
        state.nodes[2].status = "active";
        const payment = payments.get(state.paymentID);
        payment.status = "APPROVED";
        payment.version += 1;
        addTask(state, state.nodes[2], "finance", "workflow.task.complete");
      } else {
        assert.equal(node.node_key, "finance_payment_execution");
        assert.equal(actor, "finance");
        assert.equal(params.payload.process_decision, undefined);
        state.nodes[3].status = "active";
      }
      mutations += 1;
      return { task: structuredClone(task) };
    }
    if (method === "execute_finance_payment_post") {
      assert.equal(actor, "finance");
      const state = [...paymentProcesses.values()].find(
        (item) => item.instance.id === params.process_instance_id,
      );
      const node = state.nodes.find(
        (item) => item.id === params.process_node_instance_id,
      );
      assert.equal(node.node_key, "post_finance_payment");
      assert.equal(node.status, "active");
      assert.equal(params.expected_version, node.version);
      const payment = payments.get(params.finance_payment_id);
      assert.equal(payment.status, "APPROVED");
      assert.equal(
        params.allocations.reduce((sum, item) => sum + Number(item.amount), 0),
        Number(payment.amount),
      );
      payment.allocations = params.allocations.map((item, index) => {
        const fact = records.get(item.finance_fact_id);
        assert.equal(fact.status, "POSTED");
        fact.status = "SETTLED";
        fact.version += 1;
        return {
          id: nextID + index,
          finance_fact_id: item.finance_fact_id,
          amount: item.amount,
          status: "POSTED",
        };
      });
      nextID += payment.allocations.length;
      payment.status = "POSTED";
      payment.version += 1;
      node.status = "completed";
      node.version += 1;
      state.nodes[4].status = "completed";
      state.nodes[4].version += 1;
      state.instance.status = "completed";
      mutations += 1;
      return {
        ...processData(state),
        completed_node: structuredClone(node),
      };
    }
    if (method === "settle_finance_fact" || method === "cancel_finance_fact") {
      const current = records.get(params.id);
      assert.equal(current.status, "POSTED");
      assert.equal(params.expected_version, current.version);
      if (method === "settle_finance_fact") {
        assert.equal(current.fact_type, "RECONCILIATION");
      }
      const updated = {
        ...current,
        status: method === "settle_finance_fact" ? "SETTLED" : "CANCELLED",
        version: current.version + 1,
      };
      records.set(updated.id, updated);
      mutations += 1;
      const response = { ...updated };
      delete response.source_no;
      return { finance_fact: response };
    }
    const typeByMethod = {
      create_payable_from_outsourcing_return: "PAYABLE",
      create_receivable_from_shipment: "RECEIVABLE",
      create_invoice_from_shipment: "INVOICE",
      create_reconciliation_from_finance_fact: "RECONCILIATION",
    };
    const factType = typeByMethod[method];
    assert.ok(factType, `unexpected method ${method}`);
    if (factType === "RECONCILIATION") {
      assert.equal(records.get(params.finance_fact_id)?.status, "POSTED");
    }
    const created = add(
      {
        fact_no: params.fact_no,
        fact_type: factType,
        status: "DRAFT",
        source_type:
          factType === "RECONCILIATION"
            ? "FINANCE_FACT"
            : params.outsourcing_fact_id
              ? "OUTSOURCING_FACT"
              : "SHIPMENT",
        source_id:
          params.finance_fact_id ||
          params.outsourcing_fact_id ||
          params.shipment_id,
        source_no: `SOURCE-${params.fact_no}`,
        idempotency_key: params.idempotency_key,
      },
      false,
    );
    creations += 1;
    const response = { ...created };
    delete response.source_no;
    return { finance_fact: response };
  };
  const plan = { prefix: "SIM-YOYOOSUN-UAT-REPLAY", dataVersion: DATA_VERSION };
  const currentBase = () => [...baseIDs].map((id) => ({ ...records.get(id) }));
  const first = await applyManualAcceptanceFinanceLifecycle({
    rpc,
    plan,
    financeFacts: currentBase(),
    apply: true,
  });
  assert.ok(first.every((item) => item.source_no));
  const firstMutationCount = mutations;
  const firstCreationCount = creations;
  const firstStates = [...records.values()].map(({ id, fact_no, status }) => ({
    id,
    fact_no,
    status,
  }));
  const second = await applyManualAcceptanceFinanceLifecycle({
    rpc,
    plan,
    financeFacts: currentBase(),
    apply: true,
  });
  assert.equal(mutations, firstMutationCount);
  assert.equal(creations, firstCreationCount);
  assert.deepEqual(
    [...records.values()].map(({ id, fact_no, status }) => ({
      id,
      fact_no,
      status,
    })),
    firstStates,
  );
  assert.deepEqual(
    second.map(({ id, status }) => ({ id, status })),
    first.map(({ id, status }) => ({ id, status })),
  );
  const verified = await applyManualAcceptanceFinanceLifecycle({
    rpc,
    plan,
    financeFacts: currentBase(),
    apply: false,
  });
  assert.equal(mutations, firstMutationCount);
  assert.equal(creations, firstCreationCount);
  assert.deepEqual(
    verified.map(({ id, status }) => ({ id, status })),
    first.map(({ id, status }) => ({ id, status })),
  );
});

test("credit-note samples keep three reversal chains and replay without posting twice", async () => {
  const records = new Map();
  let writes = 0;
  const rpc = async ({ actor, domain, method, params }) => {
    assert.equal(actor, "finance");
    assert.equal(domain, "operational_fact");
    if (method === "list_finance_credit_notes")
      return { credit_notes: [...records.values()], total: records.size };
    const original = records.get(params.credit_note_id);
    if (method === "reverse_finance_credit_note") assert(original);
    else assert.equal(method, "create_finance_credit_note");
    const record = {
      id: records.size + 1,
      credit_note_no: params.credit_note_no,
      finance_fact_id: original?.finance_fact_id ?? params.finance_fact_id,
      status: original ? "REVERSED" : "POSTED",
      amount: "1",
      currency: "CNY",
      reversal_of_credit_note_id: original?.id ?? null,
    };
    records.set(record.id, record);
    writes += 1;
    return { credit_note: record };
  };
  const options = {
    activeSource: { id: 101 }, reversalSource: { id: 102 },
    plan: { dataVersion: DATA_VERSION }, rpc,
  };
  await assert.rejects(() => ensureFinanceCreditNoteSpecimens({ ...options, apply: false }), /readback/);
  assert.equal(writes, 0);
  const first = await ensureFinanceCreditNoteSpecimens({ ...options, apply: true });
  assert.equal(first.filter((item) => item.status === "POSTED").length, 6);
  assert.equal(new Set(first.filter((item) => item.status === "REVERSED").map((item) => item.reversal_of_credit_note_id)).size, 3);
  assert.equal(writes, 9);
  assert.deepEqual(await ensureFinanceCreditNoteSpecimens({ ...options, apply: true }), first);
  assert.deepEqual(await ensureFinanceCreditNoteSpecimens({ ...options, apply: false }), first);
  assert.equal(writes, 9);
  first.find((item) => item.status === "REVERSED").reversal_of_credit_note_id = 999;
  await assert.rejects(() => ensureFinanceCreditNoteSpecimens({ ...options, apply: true }), /reversal linkage/);
  assert.equal(writes, 9);
});

test("apply emits the exact readiness contract and complete lifecycle matrices", async () => {
  const report = sourceReport();
  const plan = buildManualAcceptanceFactPlan(report);
  const result = await applyManualAcceptanceFactPlan(plan, report, {
    ...localMutationGuards(report),
    confirmPhrase: MANUAL_ACCEPTANCE_FACT_CONFIRM_PHRASE,
    executionContext: { rpc: async () => ({}), runtime },
    purchaseStage: async () => purchaseStage(),
    factStage: async () => factStage(),
  });
  assert.equal(result.reportContract, SOURCE_DRIVEN_FACT_REPORT_CONTRACT);
  assert.equal(result.mode, "apply");
  assert.equal(result.semanticDigest, report.semanticDigest);
  assert.equal(result.referenceRecords.purchaseReceipts.length, 63);
  assert.ok(
    result.referenceRecords.purchaseReceiptAdjustments.every(
      (item) =>
        item.adjust_type === "QUANTITY_INCREASE" ||
        item.adjust_type === "QUANTITY_DECREASE",
    ),
  );
  assert.ok(result.referenceRecords.productionFacts.length >= 45);
  assert.ok(
    result.referenceRecords.stockReservations.every(
      (item) => item.source_type === "SALES_ORDER" && item.source_id > 0,
    ),
  );
  assert.ok(result.referenceRecords.financeFacts.length >= 180);
  assert.equal(result.referenceRecords.financePayments.length, 148);
  assert.equal(result.referenceRecords.financeCreditNotes.length, 9);
  assert.equal(result.financeFieldContract.complete, true);
  assert.equal(result.financeFieldContract.coveragePercent, 100);
  assert.equal(result.summary.financeFieldCoverage, 100);
  assert.equal(
    result.summary.outsourcingReturnInventoryCoverage.complete,
    true,
  );
  assert.equal(
    result.summary.businessDashboardInventoryTotal,
    result.referenceRecords.inventoryBalances.length,
  );
  assert.ok(result.referenceRecords.attachmentOwners.productionFactId > 0);
  assert.ok(result.referenceRecords.attachmentOwners.financeFactId > 0);
  assert.deepEqual(Object.keys(result.statusCounts.productionOrders).sort(), [
    "CANCELLED",
    "CLOSED",
    "DRAFT",
    "RELEASED",
  ]);
});

test("outsourcing return inventory coverage rejects incomplete or unrelated evidence", () => {
  const records = factStage();
  assert.equal(
    evaluateManualAcceptanceOutsourcingInventoryCoverage(records).complete,
    true,
  );
  const missingBalance = {
    ...records,
    inventoryBalances: records.inventoryBalances.slice(0, -1),
  };
  assert.equal(
    evaluateManualAcceptanceOutsourcingInventoryCoverage(missingBalance)
      .complete,
    false,
  );
  const matchingTxnIndex = records.inventoryTxns.findIndex(
    (item) => item.source_type === "OUTSOURCING_FACT",
  );
  assert.ok(matchingTxnIndex >= 0);
  for (const patch of [
    { source_type: "PRODUCTION_FACT" },
    { source_id: records.inventoryTxns[matchingTxnIndex].source_id + 1 },
    {
      source_line_id:
        records.inventoryTxns[matchingTxnIndex].source_line_id + 1,
    },
    { txn_type: "OUT" },
    { direction: -1 },
    { quantity: "0" },
  ]) {
    const invalid = structuredClone(records);
    Object.assign(invalid.inventoryTxns[matchingTxnIndex], patch);
    assert.equal(
      evaluateManualAcceptanceOutsourcingInventoryCoverage(invalid).complete,
      false,
      JSON.stringify(patch),
    );
  }
  const missingTxn = structuredClone(records);
  missingTxn.inventoryTxns.splice(matchingTxnIndex, 1);
  assert.equal(
    evaluateManualAcceptanceOutsourcingInventoryCoverage(missingTxn).complete,
    false,
  );
});

test("runtime revision drift fails before purchase or fact mutation", async () => {
  const report = sourceReport();
  const plan = buildManualAcceptanceFactPlan(report);
  let stageCalls = 0;
  await assert.rejects(
    () =>
      applyManualAcceptanceFactPlan(plan, report, {
        ...localMutationGuards(report),
        confirmPhrase: MANUAL_ACCEPTANCE_FACT_CONFIRM_PHRASE,
        executionContext: {
          rpc: async () => ({}),
          runtime: { ...runtime, configRevision: "runtime-other" },
        },
        purchaseStage: async () => {
          stageCalls += 1;
          return purchaseStage();
        },
      }),
    /configRevision does not match/u,
  );
  assert.equal(stageCalls, 0);
});

test("verify is read-only and uses the same exact report contract", async () => {
  const report = sourceReport();
  const plan = buildManualAcceptanceFactPlan(report);
  let writes = 0;
  const result = await verifyManualAcceptanceFactPlan(plan, report, {
    executionContext: {
      rpc: async () => {
        writes += 1;
        throw new Error("unexpected rpc");
      },
      runtime,
    },
    verifyPurchaseStage: async () => purchaseStage(),
    factStage: async (_plan, _source, _purchase, options) => {
      assert.equal(options.apply, false);
      return factStage();
    },
  });
  assert.equal(writes, 0);
  assert.equal(result.mode, "verify");
  assert.equal(result.reportContract, SOURCE_DRIVEN_FACT_REPORT_CONTRACT);
});

test("facts-only apply verifies the purchase prerequisite without rewriting it", async () => {
  const report = sourceReport();
  const plan = buildManualAcceptanceFactPlan(report);
  let purchaseWrites = 0;
  let purchaseVerifies = 0;
  await applyManualAcceptanceFactPlan(plan, report, {
    ...localMutationGuards(report),
    phase: "facts",
    confirmPhrase: MANUAL_ACCEPTANCE_FACT_CONFIRM_PHRASE,
    executionContext: { rpc: async () => ({}), runtime },
    purchaseStage: async () => {
      purchaseWrites += 1;
      return purchaseStage();
    },
    verifyPurchaseStage: async () => {
      purchaseVerifies += 1;
      return purchaseStage();
    },
    factStage: async () => factStage(),
  });
  assert.equal(purchaseWrites, 0);
  assert.equal(purchaseVerifies, 1);
});

function attestation() {
  return {
    target: "customer-trial-133",
    origin: "https://demo.yoyoosun.net",
    customerKey: "yoyoosun",
    environment: "prod",
    release: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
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
}

test("remote apply rejects missing target confirmation and attestation before execution", async () => {
  const report = sourceReport({ remote: true });
  const plan = buildManualAcceptanceFactPlan(report);
  let executionCalls = 0;
  const options = {
    confirmPhrase: MANUAL_ACCEPTANCE_FACT_CONFIRM_PHRASE,
    executionContext: {
      rpc: async () => ({}),
      runtime: {
        ...runtime,
        target: "customer-trial-133",
        targetAttestation: {
          source: "out-of-band",
          release: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          migration: "20260927100348",
        },
      },
    },
    purchaseStage: async () => {
      executionCalls += 1;
      return purchaseStage();
    },
    factStage: async () => factStage(),
    fetchImpl: async () => runtimeIdentityResponse(),
  };
  await assert.rejects(
    () => applyManualAcceptanceFactPlan(plan, report, options),
    /external apply requires MANUAL_ACCEPTANCE_TARGET_CONFIRM/u,
  );
  assert.equal(executionCalls, 0);
  const targetConfirmation = `APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA:customer-trial-133:${DATA_VERSION}:${RUN_ID}`;
  await assert.rejects(
    () =>
      applyManualAcceptanceFactPlan(plan, report, {
        ...options,
        targetConfirmation,
      }),
    /attestation is required/u,
  );
  assert.equal(executionCalls, 0);
  const result = await applyManualAcceptanceFactPlan(plan, report, {
    ...options,
    targetConfirmation,
    targetAttestation: attestation(),
  });
  assert.equal(result.target, "customer-trial-133");
  assert.equal(executionCalls, 1);
});

test("remote runtime release drift fails before any fact stage", async () => {
  const report = sourceReport({ remote: true });
  const plan = buildManualAcceptanceFactPlan(report);
  let stageCalls = 0;
  await assert.rejects(
    () =>
      applyManualAcceptanceFactPlan(plan, report, {
        confirmPhrase: MANUAL_ACCEPTANCE_FACT_CONFIRM_PHRASE,
        targetConfirmation: `APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA:customer-trial-133:${DATA_VERSION}:${RUN_ID}`,
        targetAttestation: attestation(),
        executionContext: {
          rpc: async () => ({}),
          runtime: {
            ...runtime,
            target: "customer-trial-133",
            targetAttestation: {
              source: "out-of-band",
              release: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
              migration: "20260927100348",
            },
          },
        },
        purchaseStage: async () => {
          stageCalls += 1;
          return purchaseStage();
        },
        fetchImpl: async () => runtimeIdentityResponse(),
      }),
    /attestation release does not match/u,
  );
  assert.equal(stageCalls, 0);
});

test("remote runtime rejects missing attestation before login or any network request", async () => {
  const report = sourceReport({ remote: true });
  const plan = buildManualAcceptanceFactPlan(report);
  let networkCalls = 0;
  await assert.rejects(
    () =>
      verifyManualAcceptanceFactPlan(plan, report, {
        fetchImpl: async () => {
          networkCalls += 1;
          throw new Error("network must not run");
        },
      }),
    /attestation is required/u,
  );
  assert.equal(networkCalls, 0);
});

test("local apply forbids remote attestation before any stage runs", async () => {
  const report = sourceReport();
  const plan = buildManualAcceptanceFactPlan(report);
  let stageCalls = 0;
  await assert.rejects(
    () =>
      applyManualAcceptanceFactPlan(plan, report, {
        ...localMutationGuards(report),
        confirmPhrase: MANUAL_ACCEPTANCE_FACT_CONFIRM_PHRASE,
        targetAttestation: attestation(),
        executionContext: { rpc: async () => ({}), runtime },
        purchaseStage: async () => {
          stageCalls += 1;
          return purchaseStage();
        },
      }),
    /attestation is forbidden for local/u,
  );
  assert.equal(stageCalls, 0);
});

test("source contains no direct SQL or retired generic writer import", async () => {
  const source = await readFile(
    new URL("./manual-acceptance-fact-data.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /operational-fact-simulated-closure|purchase-quality-simulated-matrix/u,
  );
  assert.doesNotMatch(
    source,
    /\b(?:SELECT|INSERT|UPDATE|DELETE)\s+(?:FROM|INTO|SET)\b/iu,
  );
  assert.match(source, /applySourceDrivenFactPlan/u);
  assert.match(source, /assertManualAcceptanceTargetAttestation/u);
});

test("fulfillment readback binds warehouse tasks to posted sources and rejects wrong roles or statuses", async () => {
  const purchase = { purchaseReceipts: [{ id: 11, status: "POSTED" }] };
  const facts = {
    productionFacts: [
      { id: 22, fact_type: "FINISHED_GOODS_RECEIPT", status: "POSTED" },
      { id: 23, fact_type: "FINISHED_GOODS_RECEIPT", status: "DRAFT" },
      { id: 24, fact_type: "FINISHED_GOODS_RECEIPT", status: "CANCELLED" },
    ],
  };
  const rpc = async ({ actor, domain, method, params }) => {
    assert.equal(actor, "warehouse");
    assert.equal(domain, "workflow");
    assert.equal(method, "list_tasks");
    return {
      total: 1,
      tasks: [
        {
          id: params.source_id + 100,
          ...params,
          owner_role_key: "warehouse",
          task_status_key:
            params.source_id === 23
              ? "ready"
              : params.source_id === 24
                ? "withdrawn"
                : "done",
          payload: {
            source_task_producer: "fulfillment.source",
            entry_path: "/erp/warehouse/inbound",
          },
        },
      ],
    };
  };
  const result = await readManualAcceptanceFulfillmentHandoffs(
    rpc,
    purchase,
    facts,
  );
  assert.equal(result.verified, true);
  assert.equal(result.count, 4);
  for (const patch of [
    { owner_role_key: "purchase" },
    { task_status_key: "blocked" },
    { source_id: 999 },
  ]) {
    await assert.rejects(
      () =>
        readManualAcceptanceFulfillmentHandoffs(
          async (request) => {
            const data = await rpc(request);
            Object.assign(data.tasks[0], patch);
            return data;
          },
          purchase,
          facts,
        ),
      /does not match its source and responsible role/u,
    );
  }
  await assert.rejects(
    () => readManualAcceptanceFulfillmentHandoffs(rpc, {}, {}),
    /requires both/u,
  );
});

test("linked receipt grains consume canonical persisted source references exactly once", () => {
  const source = sourceReport();
  source.referenceRecords.purchaseOrders[0].items.push({
    purchaseOrderItemId: 7001,
    materialId: 101,
    unitId: 1001,
    quantity: "100",
  });
  const plan = buildManualAcceptanceFactPlan(source).receipts[0];
  const receipt = {
    receipt_no: plan.receiptNo,
    purchase_order_id: 400,
    purchase_order_no: "PO-1",
    supplier_id: 201,
    items: [7001, 500].map((purchaseOrderItemID) => ({
      purchase_order_item_id: purchaseOrderItemID,
      material_id: 101,
      unit_id: 1001,
      quantity: "100.000000",
      warehouse_id: 301,
    })),
  };
  assert.doesNotThrow(() =>
    assertReceiptMatchesPlan(receipt, plan, plan.linkedPurchaseOrder),
  );
  for (const field of [
    "purchase_order_item_id",
    "material_id",
    "unit_id",
    "quantity",
    "warehouse_id",
  ]) {
    assert.throws(
      () =>
        assertReceiptMatchesPlan(
          {
            ...receipt,
            items: [{ ...receipt.items[0], [field]: 999 }, receipt.items[1]],
          },
          plan,
          plan.linkedPurchaseOrder,
        ),
      /source item grain conflicts with plan/u,
    );
  }
  assert.throws(
    () =>
      assertReceiptMatchesPlan(
        { ...receipt, items: [receipt.items[0], receipt.items[0]] },
        plan,
        plan.linkedPurchaseOrder,
      ),
    /source item grain conflicts with plan/u,
  );
  for (const items of [
    [],
    receipt.items.slice(0, 1),
    [...receipt.items, receipt.items[0]],
  ]) {
    assert.throws(
      () =>
        assertReceiptMatchesPlan(
          { ...receipt, items },
          plan,
          plan.linkedPurchaseOrder,
        ),
      /source item count conflicts with plan/u,
    );
  }
  for (const field of ["purchaseOrderItemId", "materialId", "unitId"]) {
    for (const value of [undefined, 0, -1, 1.5]) {
      const invalidPlan = {
        ...plan,
        linkedPurchaseOrder: {
          ...plan.linkedPurchaseOrder,
          items: plan.linkedPurchaseOrder.items.map((item, index) =>
            index === 0 ? { ...item, [field]: value } : item,
          ),
        },
      };
      assert.throws(
        () =>
          assertReceiptMatchesPlan(
            receipt,
            invalidPlan,
            plan.linkedPurchaseOrder,
          ),
        /must be a positive safe integer/u,
      );
    }
  }
});

test("receipt number collisions cannot cross source, supplier, warehouse or item grains", () => {
  const plan = {
    receiptNo: "SIM-R1",
    sourcePurchaseOrderNo: "SIM-P1",
    supplierId: 2,
    warehouseId: 3,
    items: [{ materialId: 4, unitId: 5, quantity: "10" }],
  };
  const receipt = {
    receipt_no: "SIM-R1",
    purchase_order_id: 1,
    purchase_order_no: "SIM-P1",
    supplier_id: 2,
    items: [
      { material_id: 4, unit_id: 5, quantity: "10.000000", warehouse_id: 3 },
    ],
  };
  assert.doesNotThrow(() => assertReceiptMatchesPlan(receipt, plan, { id: 1 }));
  for (const field of ["purchase_order_id", "supplier_id"])
    assert.throws(() =>
      assertReceiptMatchesPlan({ ...receipt, [field]: 999 }, plan, { id: 1 }),
    );
  for (const field of ["material_id", "unit_id", "quantity", "warehouse_id"])
    assert.throws(() =>
      assertReceiptMatchesPlan(
        { ...receipt, items: [{ ...receipt.items[0], [field]: 999 }] },
        plan,
        { id: 1 },
      ),
    );
});

test("receipt budgets preserve material ownership and grow beyond fifteen supplier groups", () => {
  const source = sourceReport();
  const candidate =
    source.referenceRecords.sourceDrivenFacts.sourceCandidates
      .productionCandidates[0];
  for (let index = 0; index < 16; index += 1) {
    const materialID = 102 + index;
    const supplierID = 202 + index;
    source.referenceRecords.materials.push({
      id: materialID,
      code: `MAT-${materialID}`,
      name: `面料${index + 1}`,
      supplierId: supplierID,
    });
    source.referenceRecords.suppliers.push({
      id: supplierID,
      code: `SUP-${supplierID}`,
      name: `布行${index + 1}`,
    });
    candidate.bom.items.push({
      id: 1200 + index,
      materialId: materialID,
      unitId: 1001,
      quantity: "1",
      lossRate: "0",
    });
  }
  const plan = buildManualAcceptanceFactPlan(source);
  const suppliers = new Map(
    source.referenceRecords.materials.map((item) => [item.id, item.supplierId]),
  );
  assert.equal(plan.receipts.length, 65);
  for (const receipt of plan.receipts.filter(
    (item) => !item.linkedPurchaseOrder,
  )) {
    assert.ok(receipt.items.length > 0);
    for (const item of receipt.items)
      assert.equal(suppliers.get(item.materialId), receipt.supplierId);
  }
  delete source.referenceRecords.materials[0].supplierId;
  assert.throws(
    () => buildManualAcceptanceFactPlan(source),
    /material.supplierId/u,
  );
});

test("incoming quality replay reads superseded originals without losing the corrected verdict", async () => {
  const original = {
    id: 101,
    inspection_no: "IQC-PR-17-ITEM-31",
    purchase_receipt_id: 17,
    purchase_receipt_item_id: 31,
    source_type: "PURCHASE_RECEIPT",
    inspection_type: "INCOMING",
    status: "PASSED",
    superseded_at: 1780000000,
  };
  const corrected = {
    ...original,
    id: 102,
    inspection_no: "YS10-ZJ-2001",
    status: "REJECTED",
    superseded_at: null,
    correction_of_inspection_id: 101,
  };
  const result = await readPurchaseReceiptQualities(
    async ({ method, params }) => {
      assert.equal(method, "list_quality_inspections");
      assert.equal(params.include_superseded, true);
      return { quality_inspections: [original, corrected], total: 2 };
    },
    { id: 17, items: [{ id: 31 }] },
  );
  assert.deepEqual(
    result.generated.map((row) => row.id),
    [101],
  );
  assert.equal(
    result.inspections.find((row) => row.id === 102).status,
    "REJECTED",
  );
});

test("receipt sources carry stable CNY prices, totals and dated terms from the contract", () => {
  const report = sourceReport();
  delete report.anchorDate;
  const plan = buildManualAcceptanceFactPlan(report);
  assert.equal(plan.anchorDate, MANUAL_ACCEPTANCE_CORE_CONTRACT.anchorDateUtc.slice(0, 10));
  for (const receipt of plan.receipts.filter((row) => !row.linkedPurchaseOrder)) {
    const params = receiptSourcePurchaseOrderParams(receipt, plan);
    assert.deepEqual(receiptSourcePurchaseOrderParams(receipt, plan), params);
    assert.equal(params.currency, "CNY");
    assert.equal(params.purchase_purpose, "stock");
    assert.equal(params.purchase_date, "2026-12-22");
    assert.equal(params.expected_arrival_date, plan.anchorDate);
    assert.ok(params.purchase_date < params.expected_arrival_date);
    for (const item of params.items) {
      assert.equal(item.expected_arrival_date, plan.anchorDate);
      assert.ok(Number(item.unit_price) > 0);
      assert.equal(Number(item.amount), Number(item.purchased_quantity) * Number(item.unit_price));
    }
  }
});

test("cost checks use Shanghai release month, finance identity, fresh basis and read-only replay", async () => {
  const orders = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1, order_no: "SC" + i, released_at: Date.parse("2026-11-30T16:01:00Z") / 1000,
  }));
  const saved = new Map();
  let writes = 0;
  const rpc = async ({ actor, method, params }) => {
    assert.equal(actor, "finance");
    assert.equal(params.period, "2026-12");
    const id = params.production_order_id;
    const previous = saved.get(id);
    if (method === "list_production_cost_reviews") return { reviews: previous ? [previous] : [] };
    const entry = {
      order_no: orders[id - 1].order_no, period: params.period, production_order_id: id,
      input: params.input, basis: "a".repeat(64), revision: previous?.revision ?? 0,
      outsourced: "2", variance: "7", problems: params.input.overhead === "" ? ["待核"] : [],
      rows: [{ key: "a", price: "8" }], products: [{ quantity: id === 6 ? "2" : "3" }],
    };
    if (method === "save_production_cost_review") {
      assert.equal(params.expected_revision, 0);
      assert.equal(params.basis, entry.basis);
      writes++;
      saved.set(id, { ...entry, saved_at: 1, cursor: id, revision: 1, actor });
    } else assert.equal(method, "get_production_cost_basis");
    return { reviews: [entry] };
  };
  const args = { rpc, plan: { runId: "test" }, orders };
  const result = await costReviews({ ...args, apply: true });
  assert.equal(result[5].closing, "16");
  assert.deepEqual(await costReviews({ ...args, apply: false }), result);
  assert.deepEqual(await costReviews({ ...args, apply: true }), result);
  assert.equal(writes, 6);
  saved.get(1).input.labor = "999";
  await assert.rejects(costReviews({ ...args, apply: true }));
  assert.equal(writes, 6);
});

test("delivery change uses the current line remainder and a second actor", async () => {
  const plan = { anchorDate: "2026-12-29", runId: "test", productionCandidates: [1, 2, 3].map((id) =>
    ({ salesOrder: { id, orderNo: "XD" + id }, item: { id: 10 + id } })) };
  const changes = new Map();
  const rpc = async ({ actor, method, params }) => {
    const id = params.sales_order_item_id;
    const line = { id, sales_order_id: params.sales_order_id, current_delivery_date: "2027-01-04",
      delivery_change_can_request: true, delivery_change_outcome: "confirmed", unshipped_quantity: "7" };
    if (method === "list_delivery_changes") return { line, changes: changes.has(id) ? [changes.get(id)] : [] };
    assert.equal(params.expected_remaining_quantity, "7");
    if (method === "request_delivery_change") {
      assert.equal(actor, "sales");
      changes.set(id, { ...params, id, requested_by: 1, status: "pending" });
    } else {
      assert.equal(method, "confirm_delivery_change");
      assert.equal(actor, "boss");
      Object.assign(changes.get(id), { reviewed_by: 2, status: "confirmed" });
    }
    return { line, change: changes.get(id) };
  };
  const result = await deliveryChanges({ plan, rpc, apply: true });
  assert.deepEqual(result.map((row) => row.status), ["pending", "confirmed", "confirmed"]);
  changes.get(12).reviewed_by = 1;
  await assert.rejects(deliveryChanges({ plan, rpc, apply: false }));
});

test("invoice checks isolate four distinct outcomes and reject a missing receipt price", async () => {
  const purchase = { purchaseReceipts: Array.from({ length: 6 }, (_, id) => ({ id, receipt_no: "PR" + id, status: "POSTED" })) };
  const saved = new Map();
  const rpc = async ({ actor, method, params }) => {
    const id = params.receipt_id;
    assert.equal(actor, "finance");
    if (method === "save_purchase_invoice_check") {
      assert.equal(params.expected_revision, 0);
      assert.ok(!saved.has(id));
      saved.set(id, params.items);
    }
    return { receipt_no: "PR" + id, revision: saved.has(id) ? 1 : 0, items: saved.get(id) || [],
      supplier_name: "布行", currency: "CNY", differences: [],
      lines: [{ receipt_item_id: id, receipt_price: "2", received: "3",
        differences: [[], ["开票量与净入库量"], ["发票与入库单价"], ["票面数量、单价与金额"]][id - 2] }] };
  };
  const rows = await invoiceChecks({ purchase, rpc, apply: true });
  assert.deepEqual(rows.map((row) => row.kind), ["matched", "quantity", "price", "amount"]);
  assert.deepEqual([...saved.values()].map(([row]) => row.amount), ["6", "8", "6.3", "6.01"]);
  assert.deepEqual(await invoiceChecks({ purchase, rpc, apply: false }), rows);
  await assert.rejects(invoiceChecks({ purchase, apply: true, rpc: async (req) => {
    const data = await rpc(req);
    data.lines[0].receipt_price = null;
    return data;
  } }));
});

test("finance verifies every posted receipt price without leaking it to the warehouse readback", async () => {
  const receipt = { id: 1, receipt_no: "PR1", status: "POSTED", items: [2, 3].map((id) =>
    ({ id, posted: true, purchase_order_item_id: id + 10, quantity: "3.25" })) };
  const items = receipt.items.map((item) => ({ ...item, unit_price: "2.1", amount: "6.825" })).reverse();
  const rpc = async ({ actor, method, params }) => {
    assert.equal(actor, "finance");
    assert.equal(method, "get_purchase_receipt");
    assert.equal(params.id, receipt.id);
    return { purchase_receipt: { ...receipt, items } };
  };
  await verifyPostedReceiptPrices(rpc, receipt);
  assert.ok(receipt.items.every((row) => !("unit_price" in row)));
  items[1].amount = "6.82";
  await assert.rejects(verifyPostedReceiptPrices(rpc, receipt), /金额不符/u);
  items[1].unit_price = null;
  await assert.rejects(verifyPostedReceiptPrices(rpc, receipt), /缺少原始单价/u);
});

test("source adjustments are posted after payable and decrease before increase", async () => {
  const plan = buildManualAcceptanceFactPlan(sourceReport());
  const receipt = { id: 92, receipt_no: "PR92", status: "POSTED", items: [{ id: 17, lot_id: 4, unit_price: "6" }] };
  const purchase = { purchaseReceipts: [receipt, { status: "POSTED" }] };
  const rows = { finance_facts: [], purchase_receipt_adjustments: [], credit_notes: [] };
  const rpc = async ({ method, params }) => {
    if (method.startsWith("list_")) {
      const key = method === "list_finance_credit_notes" ? "credit_notes" : method.slice(5);
      return { [key]: rows[key], total: rows[key].length };
    }
    if (method === "create_payable_from_purchase_receipt") {
      rows.finance_facts.push({ ...params, id: 1, version: 1, source_id: receipt.id, source_type: "PURCHASE_RECEIPT", status: "DRAFT" });
      return { finance_fact: rows.finance_facts[0] };
    }
    if (method === "post_finance_fact") rows.finance_facts[0].status = "POSTED";
    if (method.endsWith("_finance_fact")) return { finance_fact: rows.finance_facts[0] };
    assert.equal(rows.finance_facts[0].status, "POSTED");
    if (method === "create_purchase_receipt_adjustment_from_receipt") {
      const item = { ...params, id: 20 + rows.purchase_receipt_adjustments.length, status: "DRAFT" };
      rows.purchase_receipt_adjustments.push(item);
      return { purchase_receipt_adjustment: item };
    }
    if (method === "post_purchase_receipt_adjustment") {
      const item = rows.purchase_receipt_adjustments.at(-1);
      item.status = "POSTED";
      return { purchase_receipt_adjustment: item };
    }
    assert.equal(method, "create_finance_source_adjustment");
    assert.equal(params.source_id, rows.purchase_receipt_adjustments.at(-1).id);
    assert.equal(params.amount, undefined);
    rows.credit_notes.push({ ...params, finance_fact_id: 1, status: "POSTED",
      balance_direction: rows.purchase_receipt_adjustments.at(-1).items[0].adjust_type.slice(9) });
    return {};
  };
  const notes = await sourceAdjustments({ plan, rpc, purchase, apply: true });
  assert.deepEqual(notes.map((row) => row.balance_direction), ["DECREASE", "INCREASE"]);
  assert.deepEqual(await sourceAdjustments({ plan, rpc, purchase, apply: false }), notes);
});

test("plan change replaces only a compatible material before issue and submits the next change for review", async () => {
  const plan = buildManualAcceptanceFactPlan(sourceReport());
  const data = {
    production_order: { id: 51, version: 1 }, production_order_items: [{ id: 61, planned_quantity: "1" }],
    production_material_requirements: [{ id: 71, material_id: 1, unit_id: 8 }, { id: 72, material_id: 2, unit_id: 9, planned_quantity: "2" }],
  };
  const materials = [1, 2, 3, 4].map((id) => ({ id, unitId: id === 2 ? 9 : 8, stockCategory: id === 3 ? "PACKAGING" : "MAIN" }));
  let issue;
  const writes = [];
  const rpc = async ({ actor, method, params }) => {
    if (method === "get_production_order") return structuredClone(data);
    if (method === "list_production_facts") return { production_facts: issue ? [issue] : [], total: issue ? 1 : 0 };
    writes.push(method);
    if (method === "adjust_production_order_plan") {
      assert.equal(actor, "pmc");
      assert.equal(params.expected_version, data.production_order.version++);
      if (params.review_action) {
        assert.equal(params.review_action, "submit");
        assert.equal(issue.status, "POSTED");
        data.production_order.plan_review = { item_id: 61, target_quantity: params.planned_quantity };
      } else {
        assert.equal(params.replacement_material_id, 4);
        data.production_order_items[0].planned_quantity = params.planned_quantity;
        Object.assign(data.production_material_requirements[0], { material_id: 4, original_material_id: 1, original_planned_quantity: "1" });
      }
      return data;
    }
    assert.equal(actor, "warehouse");
    if (method === "create_production_material_issue_from_order") {
      issue = { id: 81, version: 1, fact_no: params.fact_no, status: "DRAFT", source_id: params.production_order_id,
        source_line_id: params.production_order_material_requirement_id, lot_id: params.lot_id };
    } else {
      assert.equal(method, "post_production_fact");
      issue.status = "POSTED";
    }
    return { production_fact: issue };
  };
  const args = { plan, rpc, sourceReport: { referenceRecords: { materials } }, order: { id: 51 },
    purchase: { materialStock: new Map([["2:9", { warehouseId: 3, lotId: 11 }]]) } };
  const example = await planAdjustment({ ...args, apply: true });
  assert.deepEqual(await planAdjustment({ ...args, apply: false }), example);
  assert.equal(writes.length, 4);
});
