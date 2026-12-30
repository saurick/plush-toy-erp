import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  readCompleteProductionPlan,
  reuseOrApplyManualAcceptanceFactPhase,
  sourceDrivenPhaseIdentitySpecs,
} from "./manual-acceptance-fact-data.mjs";
import { RpcInspection } from "../../web/src/dev-workbench/config/rpcInspection.generated.mjs";

import {
  FORMAL_RPC_PARAM_ALLOWLIST,
  SourceDrivenFactError,
  applySourceDrivenFactPlan,
  buildSourceDrivenFactPlan,
  executeProductionWIPAction,
  ensureSourceDrivenProductionRoute,
  manualAcceptanceBusinessNo,
  manualAcceptanceRPCParams,
  preflightSourceDrivenFactPlan,
  sourceDrivenFactConfirmation,
} from "./manual-acceptance-source-driven-facts.mjs";
import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  CUSTOMER_TRIAL_133_DATABASE,
  manualAcceptanceTargetConfirmation,
} from "./manual-acceptance-target-policy.mjs";

const LOCAL_ACCEPTANCE_DATABASE = "plush_erp_acceptance_local_fixture_dev";

test("source document request params share strict reads and retain explicit input", () => {
  for (const domain of ["sales_order", "purchase_order", "outsourcing_order"]) {
    const method = `get_${domain}`;
    assert.deepEqual(FORMAL_RPC_PARAM_ALLOWLIST[`${domain}.${method}`], ["id"]);
    assert.deepEqual(manualAcceptanceRPCParams(domain, method, { id: 7 }), {
      id: 7,
    });
    const unexpected = { id: 7, customer_key: "other", actor_id: 99 };
    assert.deepEqual(
      manualAcceptanceRPCParams(domain, method, unexpected),
      unexpected,
    );
    assert.deepEqual(
      manualAcceptanceRPCParams(domain, `save_${domain}_with_items`, {
        id: 7,
        actor_id: 99,
      }),
      { customer_key: "yoyoosun", id: 7, actor_id: 99 },
    );
    assert.deepEqual(unexpected, {
      id: 7,
      customer_key: "other",
      actor_id: 99,
    });
  }
});

function sourceReport({ includeFacts = true, includePurchase = true } = {}) {
  const report = {
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: "2026.07.15-v1",
    runId: "20260715-V1",
    target: "local-dev",
    backendURL: "http://127.0.0.1:8310",
    databaseName: LOCAL_ACCEPTANCE_DATABASE,
    referenceRecords: {},
  };
  if (!includeFacts) return report;
  report.referenceRecords.sourceDrivenFacts = {
    datasetKey: report.datasetKey,
    dataVersion: report.dataVersion,
    runId: report.runId,
    production: {
      salesOrder: { id: 101, status: "ACTIVE" },
      item: {
        id: 102,
        productId: 103,
        productSkuId: 104,
        unitId: 105,
      },
      bom: { id: 106, status: "ACTIVE" },
      plannedQuantity: "1",
      route: {
        code: "PLUSH_SEW_HAND_V1",
        customerInspectionRequired: false,
        packagingVersionSnapshot: "试用验收包装版",
      },
      materialIssues: [
        {
          materialId: 201,
          unitId: 105,
          warehouseId: 202,
          lotId: 203,
          quantity: "2",
        },
      ],
      fabricOutsourcing: {
        order: { id: 311, status: "CONFIRMED" },
        item: { id: 312, materialId: 201, unitId: 105, quantity: "2" },
        warehouseId: 202,
        lotId: 203,
        quantity: "2",
      },
      completion: {
        warehouseId: 204,
        newLotNo: "SIM-FG-20260715-V1",
        quantity: "1",
      },
      rework: { quantity: "0.25", reason: "模拟返工验证" },
    },
    outsourcing: {
      issue: {
        order: { id: 301, status: "confirmed" },
        item: {
          id: 302,
          subjectType: "MATERIAL",
          subjectId: 201,
          unitId: 105,
        },
        warehouseId: 202,
        lotId: 203,
        quantity: "1",
      },
      return: {
        order: { id: 301, status: "confirmed" },
        item: {
          id: 303,
          subjectType: "PRODUCT",
          subjectId: 103,
          productSkuId: 104,
          unitId: 105,
        },
        warehouseId: 204,
        newLotNo: "SIM-OUT-20260715-V1",
        quantity: "1",
      },
    },
    sales: {
      order: {
        id: 401,
        status: "ACTIVE",
        customerId: 402,
        customerSnapshot: "【试用】验收客户",
        paymentTermDays: 30,
      },
      item: {
        id: 403,
        productId: 103,
        productSkuId: 104,
        unitId: 105,
        unitPrice: "128.88",
      },
      inventory: {
        warehouseId: 204,
        lotId: 405,
        quantity: "1",
      },
    },
    ...(includePurchase
      ? { purchase: { receipt: { id: 501, status: "POSTED" } } }
      : {}),
  };
  return report;
}

function productionMaterialIssue(params, requirement) {
  return {
    fact_no: params.fact_no,
    idempotency_key: params.idempotency_key,
    fact_type: "MATERIAL_ISSUE",
    subject_type: "MATERIAL",
    subject_id: requirement.material_id,
    unit_id: requirement.unit_id,
    warehouse_id: params.warehouse_id,
    lot_id: params.lot_id,
    quantity: params.quantity,
    source_type: "PRODUCTION_ORDER",
    source_id: params.production_order_id,
    source_line_id: requirement.id,
    production_order_id: null,
    production_order_item_id: null,
  };
}

function createRPC({
  available = "50",
  conflictMethod,
  prepostedCreateMethods = new Set(),
  interruptBeforePackaging = false,
  interruptAfterShipping = false,
  inventoryAfterShip = available,
} = {}) {
  const calls = [];
  const records = new Map();
  let nextID = 1000;
  let packagingInterrupted = false;
  let outsourcingQualityInspection;
  let finishedGoodsQualityInspection;
  let shipmentFinanceApprovalTask;
  let deliveryProcess;
  let deliveryNodes;
  let productionOrderItem;
  let releasedProduction;
  const productionWIPOperations = [
    [701, "FABRIC_PROCESSING"],
    [702, "SEWING"],
    [703, "HANDWORK"],
    [704, "PACKAGING"],
  ].map(([id, operationCode], index) => ({
    id,
    production_order_id: 600,
    production_order_item_id: 601,
    route_code: "PLUSH_SEW_HAND_V1",
    route_version: 1,
    step_no: (index + 1) * 10,
    operation_code: operationCode,
  }));
  const qualityGatesByOperation = new Map([
    ["FABRIC_PROCESSING", ["CUT_PIECE"]],
    ["SEWING", ["SHELL"]],
    ["HANDWORK", ["FINISHED_GOODS", "SAMPLING"]],
    ["PACKAGING", []],
  ]);
  const productionWIPBatches = [];
  const productionWIPQualities = new Map();
  function assertReleasedHandwork(batchID) {
    const batch = productionWIPBatches.find((row) => row.id === batchID);
    assert.equal(batch?.production_order_operation_id, 703);
    assert.equal(batch.status, "ACCEPTED", "finished goods receipt requires released handwork");
  }
  const packagingConfirmation = {
    id: 720,
    production_order_id: 600,
    production_order_item_id: 601,
    status: "PENDING",
    version: 1,
  };

  const productionWIPAggregate = () => ({
    production_order: { id: 600, status: "RELEASED", version: 2 },
    production_order_items: productionOrderItem
      ? [structuredClone(productionOrderItem)]
      : [],
    production_order_operations: productionWIPOperations.map((operation) => ({
      ...structuredClone(operation),
      required_quality_gates: [
        ...qualityGatesByOperation.get(operation.operation_code),
      ],
    })),
    production_wip_batches: structuredClone(productionWIPBatches),
    packaging_confirmations: [structuredClone(packagingConfirmation)],
    quality_inspections: [...productionWIPQualities.values()].flatMap((items) =>
      structuredClone(items),
    ),
  });

  const createRecord = (key, extra = {}, method = "") => {
    const item = {
      id: nextID,
      status: prepostedCreateMethods.has(method) ? "POSTED" : "DRAFT",
      version: 1,
      ...extra,
    };
    nextID += 1;
    records.set(item.id, { key, item });
    return { [key]: item };
  };

  const rpc = async ({ actor, domain, method, params }) => {
    calls.push({ actor, domain, method, params: structuredClone(params) });
    if (method === conflictMethod) {
      return { code: 40901, message: "source conflict" };
    }
    switch (method) {
      case "list_inventory_balances":
        return {
          inventory_balances: [
            {
              subject_type: params.subject_type,
              subject_id: params.subject_id,
              product_sku_id: params.product_sku_id,
              warehouse_id: params.warehouse_id,
              lot_id: params.lot_id,
              unit_id: params.subject_type === "MATERIAL" ? 105 : 105,
              available_quantity: [...records.values()].some(
                ({ key, item }) => key === "shipment" && item.status === "SHIPPED",
              ) ? inventoryAfterShip : available,
            },
          ],
          total: 1,
        };
      case "list_production_facts":
      case "list_outsourcing_facts":
      case "list_stock_reservations":
      case "list_shipments": {
        const list = method.slice("list_".length);
        const [key, numberField] = {
          production_facts: ["production_fact", "fact_no"],
          outsourcing_facts: ["outsourcing_fact", "fact_no"],
          stock_reservations: ["stock_reservation", "reservation_no"],
          shipments: ["shipment", "shipment_no"],
        }[list];
        const rows = [...records.values()].filter(
          (record) => record.key === key && record.item[numberField] === params.keyword,
        ).map((record) => record.item);
        return { [list]: rows, total: rows.length };
      }
      case "create_production_order":
        qualityGatesByOperation.set("HANDWORK", [
          "FINISHED_GOODS",
          "SAMPLING",
          ...(params.items[0].customer_inspection_required
            ? ["CUSTOMER_ACCEPTANCE"]
            : []),
        ]);
        productionOrderItem = {
          id: 601,
          production_order_id: 600,
          ...structuredClone(params.items[0]),
        };
        if (
          productionOrderItem.route_code === "PLUSH_SEW_HAND_V1" &&
          productionWIPBatches.length === 0
        ) {
          productionWIPBatches.push({
            id: 711,
            production_order_id: 600,
            production_order_item_id: 601,
            production_order_operation_id: 701,
            batch_no: "WIP-600-601-10-001",
            flow_type: "NORMAL",
            execution_mode: null,
            status: "PLANNED",
            version: 1,
            quantity: params.items[0].planned_quantity,
          });
        }
        return {
          production_order: { id: 600, status: "DRAFT", version: 1 },
          production_order_items: [structuredClone(productionOrderItem)],
          production_material_requirements: [],
          material_requirements_state: "NOT_REQUIRED",
        };
      case "get_production_order":
        return releasedProduction ?? { production_order: { id: 600, status: "DRAFT", version: 1 } };
      case "release_production_order":
        releasedProduction = {
          production_order: { id: 600, status: "RELEASED", version: 2 },
          production_order_items: [structuredClone(productionOrderItem)],
          production_material_requirements: [
            {
              id: 602,
              production_order_id: 600,
              production_order_item_id: 601,
              material_id: 201,
              unit_id: 105,
              effective_limit_quantity: "2",
              issued_quantity: "0",
              remaining_quantity: "2",
            },
          ],
          material_requirements_state: "READY",
        };
        return releasedProduction;
      case "get_production_wip":
        assert.equal(domain, "production_wip");
        assert.equal(params.production_order_id, 600);
        return productionWIPAggregate();
      case "execute_production_wip_action": {
        assert.equal(domain, "production_wip");
        assert.equal(params.production_order_id, 600);
        if (params.action === "CONFIRM_PACKAGING_MATERIAL") {
          assert.equal(actor, "sales");
          assert.equal(params.production_order_item_id, 601);
          assert.equal(params.expected_version, packagingConfirmation.version);
          packagingConfirmation.status = "CONFIRMED";
          packagingConfirmation.version += 1;
          packagingConfirmation.packaging_version_snapshot =
            params.packaging_version_snapshot;
          return productionWIPAggregate();
        }
        const batch = productionWIPBatches.find(
          (item) => item.id === params.production_wip_batch_id,
        );
        assert.ok(batch, `missing WIP batch ${params.production_wip_batch_id}`);
        assert.equal(params.expected_version, batch.version);
        const operation = productionWIPOperations.find(
          (item) => item.id === batch.production_order_operation_id,
        );
        if (
          interruptBeforePackaging &&
          !packagingInterrupted &&
          operation.operation_code === "PACKAGING" &&
          params.action === "ASSIGN_EXECUTION"
        ) {
          packagingInterrupted = true;
          throw new Error("packaging interrupted after completion posted");
        }
        if (params.action === "SPLIT_BATCH") {
          assert.equal(operation.operation_code, "HANDWORK");
          assert.equal(batch.quantity, "3");
          batch.status = "SPLIT";
          for (const { quantity } of params.splits) {
            productionWIPBatches.push({ ...batch, id: 711 + productionWIPBatches.length,
              source_batch_id: batch.id, status: "PLANNED", quantity });
          }
        } else if (params.action === "ASSIGN_EXECUTION") {
          assert.equal(batch.status, "PLANNED");
          if (operation.operation_code === "FABRIC_PROCESSING") {
            assert.equal(params.execution_mode, "OUTSOURCED");
            assert.deepEqual(params.outsourcing_allocations, [
              {
                outsourcing_order_item_id: 312,
                production_order_material_requirement_id: 602,
              },
            ]);
          } else {
            assert.equal(params.execution_mode, "IN_HOUSE");
            assert.equal(params.outsourcing_allocations, undefined);
          }
          batch.execution_mode = params.execution_mode;
          batch.version += 1;
        } else if (params.action === "START_OPERATION") {
          assert.equal(batch.status, "PLANNED");
          assert.ok(
            new Set(["IN_HOUSE", "OUTSOURCED"]).has(batch.execution_mode),
          );
          batch.status =
            batch.execution_mode === "OUTSOURCED"
              ? "OUTSOURCED"
              : "IN_PROGRESS";
          batch.version += 1;
        } else if (params.action === "COMPLETE_OPERATION") {
          assert.equal(batch.status, "IN_PROGRESS");
          const gates = qualityGatesByOperation.get(operation.operation_code);
          batch.status = gates.length > 0 ? "WAITING_QUALITY" : "ACCEPTED";
          batch.version += 1;
          if (gates.length > 0) {
            productionWIPQualities.set(batch.id, [
              {
                id: nextID++,
                production_wip_batch_id: batch.id,
                gate_code: gates[0],
                status: "DRAFT",
              },
            ]);
          }
        } else if (params.action === "RECEIVE_OUTSOURCING_RETURN") {
          assert.equal(batch.status, "OUTSOURCED");
          assert.equal(operation.operation_code, "FABRIC_PROCESSING");
          batch.status = "WAITING_QUALITY";
          batch.version += 1;
          productionWIPQualities.set(batch.id, [
            {
              id: nextID++,
              production_wip_batch_id: batch.id,
              gate_code: qualityGatesByOperation.get(
                operation.operation_code,
              )[0],
              status: "DRAFT",
            },
          ]);
        } else if (params.action === "TRANSFER_TO_NEXT_OPERATION") {
          assert.equal(batch.status, "ACCEPTED");
          const target = productionWIPOperations.find(
            (item) => item.id === params.target_operation_id,
          );
          assert.ok(target);
          assert.equal(params.quantity, batch.quantity);
          if (target.operation_code === "PACKAGING") {
            const receipt = records.get(params.finished_goods_receipt_id)?.item;
            assert.equal(receipt?.status, "POSTED");
            assert.equal(receipt.production_wip_batch_id, batch.id);
            assert.equal(receipt.quantity, params.quantity);
          } else {
            assert.equal(params.finished_goods_receipt_id, undefined);
          }
          batch.version += 1;
          productionWIPBatches.push({
            id: 711 + productionWIPBatches.length,
            production_order_id: 600,
            production_order_item_id: 601,
            production_order_operation_id: target.id,
            batch_no: `WIP-600-601-${target.step_no}-001`,
            flow_type: "NORMAL",
            execution_mode: null,
            status: "PLANNED",
            version: 1,
            quantity: params.quantity,
          });
        } else {
          assert.fail(`unexpected production WIP action ${params.action}`);
        }
        return productionWIPAggregate();
      }
      case "create_production_material_issue_from_order": {
        const requirement = releasedProduction.production_material_requirements.find(
          (row) => row.id === params.production_order_material_requirement_id,
        );
        assert.ok(requirement);
        return createRecord("production_fact", productionMaterialIssue(params, requirement), method);
      }
      case "create_production_rework_from_completion":
        return createRecord("production_fact", { quantity: params.quantity, warehouse_id: 2, lot_id: 10 }, method);
      case "confirm_production_rework_handover": {
        const { item } = records.get(params.id);
        assert.equal(item.version, params.expected_version);
        assert.equal(item.quantity, params.counted_quantity);
        item.version++;
        item.handover_at = 1;
        return { production_fact: item };
      }
      case "create_production_completion_from_order": {
        assertReleasedHandwork(params.production_wip_batch_id);
        return createRecord(
          "production_fact",
          {
            fact_type: "FINISHED_GOODS_RECEIPT",
            source_id: params.production_order_id,
            production_order_item_id: params.production_order_item_id,
            production_wip_batch_id: params.production_wip_batch_id ?? null,
            quantity: params.quantity,
          },
          method,
        );
      }
      case "post_production_fact": {
        const record = records.get(params.id);
        assert.equal(record?.key, "production_fact");
        if (record.item.fact_type === "FINISHED_GOODS_RECEIPT") {
          assertReleasedHandwork(record.item.production_wip_batch_id);
        }
        assert.equal(params.expected_version, record.item.version);
        record.item.status = "POSTED";
        record.item.version += 1;
        return { production_fact: record.item };
      }
      case "create_outsourcing_material_issue_from_order":
      case "create_outsourcing_return_receipt_from_order":
        return createRecord("outsourcing_fact", {}, method);
      case "post_outsourcing_fact": {
        const record = records.get(params.id);
        assert.equal(record?.key, "outsourcing_fact");
        assert.equal(params.expected_version, record.item.version);
        record.item.status = "POSTED";
        record.item.version += 1;
        return { outsourcing_fact: record.item };
      }
      case "list_outsourcing_return_quality_inspections":
        return {
          quality_inspections: outsourcingQualityInspection
            ? [outsourcingQualityInspection]
            : [],
          total: outsourcingQualityInspection ? 1 : 0,
        };
      case "list_production_stage_quality_inspections": {
        const inspections =
          productionWIPQualities.get(params.production_wip_batch_id) || [];
        return {
          quality_inspections: structuredClone(inspections),
          total: inspections.length,
        };
      }
      case "create_quality_inspection_from_outsourcing_return":
        outsourcingQualityInspection = { id: nextID++, status: "DRAFT" };
        return { quality_inspection: outsourcingQualityInspection };
      case "submit_quality_inspection":
        for (const inspections of productionWIPQualities.values()) {
          const wipInspection = inspections.find(
            (item) => item.id === params.id,
          );
          if (wipInspection) {
            assert.equal(wipInspection.status, "DRAFT");
            wipInspection.status = "SUBMITTED";
            return { quality_inspection: structuredClone(wipInspection) };
          }
        }
        if (finishedGoodsQualityInspection?.id === params.id) {
          finishedGoodsQualityInspection.status = "SUBMITTED";
          return { quality_inspection: finishedGoodsQualityInspection };
        }
        outsourcingQualityInspection.status = "SUBMITTED";
        return { quality_inspection: outsourcingQualityInspection };
      case "pass_quality_inspection":
        assert.equal(params.defect_rate_operator, "APPROX");
        assert.equal(typeof params.defect_rate_percent, "string");
        for (const [batchID, inspections] of productionWIPQualities) {
          const wipInspection = inspections.find(
            (item) => item.id === params.id,
          );
          if (!wipInspection) continue;
          assert.equal(params.defect_rate_percent, "0");
          assert.equal(wipInspection.status, "SUBMITTED");
          wipInspection.status = "PASSED";
          wipInspection.result = "PASS";
          const batch = productionWIPBatches.find(
            (item) => item.id === batchID,
          );
          const operation = productionWIPOperations.find(
            (item) => item.id === batch.production_order_operation_id,
          );
          const gates = qualityGatesByOperation.get(operation.operation_code);
          if (operation.operation_code === "HANDWORK") {
            assert.ok(![...records.values()].some(({ item }) => item.production_wip_batch_id === batch.id));
          }
          const nextGate = gates[inspections.length];
          if (nextGate) {
            inspections.push({
              id: nextID++,
              production_wip_batch_id: batch.id,
              gate_code: nextGate,
              status: "DRAFT",
            });
          } else {
            batch.status = "ACCEPTED";
            batch.version += 1;
          }
          return { quality_inspection: structuredClone(wipInspection) };
        }
        assert.equal(params.defect_rate_percent, "5");
        if (finishedGoodsQualityInspection?.id === params.id) {
          finishedGoodsQualityInspection.status = "PASSED";
          finishedGoodsQualityInspection.result = "PASS";
          finishedGoodsQualityInspection.defect_rate_operator =
            params.defect_rate_operator;
          finishedGoodsQualityInspection.defect_rate_percent =
            params.defect_rate_percent;
          return { quality_inspection: finishedGoodsQualityInspection };
        }
        outsourcingQualityInspection.status = "PASSED";
        outsourcingQualityInspection.result = "PASS";
        outsourcingQualityInspection.defect_rate_operator =
          params.defect_rate_operator;
        outsourcingQualityInspection.defect_rate_percent =
          params.defect_rate_percent;
        return { quality_inspection: outsourcingQualityInspection };
      case "create_stock_reservation_from_sales_order": {
        const existing = [...records.values()].find(
          (record) => record.key === "stock_reservation" &&
            record.item.idempotency_key === params.idempotency_key,
        );
        if (existing) return { stock_reservation: existing.item };
        const fixtureSource = sourceReport().referenceRecords.sourceDrivenFacts.sales.item;
        return createRecord("stock_reservation", {
          ...params,
          product_id: fixtureSource.productId,
          product_sku_id: fixtureSource.productSkuId,
          unit_id: fixtureSource.unitId,
          status: "ACTIVE",
        });
      }
      case "create_shipment_with_items": {
        const created = createRecord("shipment", {
          ...params,
          finance_release_status: "PENDING",
        });
        return created;
      }
      case "create_finished_goods_quality_inspection_draft":
        assert.equal(records.get(params.shipment_id).item.status, "DRAFT");
        finishedGoodsQualityInspection ||= {
          id: nextID++,
          inspection_no: params.inspection_no,
          status: "DRAFT",
          source_type: "SHIPMENT",
          source_id: params.shipment_id,
          inspection_type: "FINISHED_GOODS",
          inventory_lot_id: params.finished_goods_lot_id,
          subject_type: "PRODUCT",
          subject_id: params.product_id,
          warehouse_id: params.warehouse_id,
        };
        return { quality_inspection: finishedGoodsQualityInspection };
      case "list_finished_goods_quality_inspections":
        return { quality_inspections: [finishedGoodsQualityInspection] };
      case "get_quality_inspection":
        assert.equal(params.id, finishedGoodsQualityInspection.id);
        return { quality_inspection: finishedGoodsQualityInspection };
      case "start_finished_goods_delivery_process": {
        const shipmentRecord = records.get(params.shipment_id);
        assert.equal(shipmentRecord?.key, "shipment");
        if (!deliveryProcess) {
          assert.equal(
            finishedGoodsQualityInspection?.status,
            "PASSED",
            "delivery process requires an independently passed inspection",
          );
          assert.equal(
            finishedGoodsQualityInspection?.result,
            "PASS",
            "delivery process requires an independently passed inspection result",
          );
          deliveryProcess = {
            id: nextID++,
            process_key: "finished_goods_delivery",
            business_ref_type: "shipment",
            business_ref_id: params.shipment_id,
            business_ref_no: shipmentRecord.item.shipment_no,
            status: "active",
          };
          deliveryNodes = [
            {
              id: nextID++,
              node_key: "shipment_finance_approval",
              node_type: "approval",
              status: "active",
              version: 1,
            },
            {
              id: nextID++,
              node_key: "shipment_finance_release",
              node_type: "domain_command",
              status: "waiting",
              version: 1,
            },
            {
              id: nextID++,
              node_key: "end",
              node_type: "end",
              status: "waiting",
              version: 1,
            },
            {
              id: nextID++,
              node_key: "shipment_finance_reject",
              node_type: "domain_command",
              status: "waiting",
              version: 1,
            },
            {
              id: nextID++,
              node_key: "shipment_finance_rejected_end",
              node_type: "end",
              status: "waiting",
              version: 1,
            },
          ];
          shipmentFinanceApprovalTask = {
            id: nextID++,
            task_group: "shipment_finance_approval",
            source_type: "shipment",
            source_id: deliveryProcess.business_ref_id,
            process_instance_id: deliveryProcess.id,
            process_node_instance_id: deliveryNodes[0].id,
            required_capability_key: "workflow.task.approve",
            version: 1,
            task_status_key: "ready",
          };
        }
        return {
          process_instance: structuredClone(deliveryProcess),
          started_node: structuredClone(deliveryNodes[0]),
          nodes: structuredClone(deliveryNodes),
        };
      }
      case "list_tasks":
        assert.equal(domain, "workflow");
        return {
          tasks: shipmentFinanceApprovalTask
            ? [structuredClone(shipmentFinanceApprovalTask)]
            : [],
          total: shipmentFinanceApprovalTask ? 1 : 0,
        };
      case "complete_task_action":
        assert.equal(domain, "workflow");
        assert.equal(params.task_id, shipmentFinanceApprovalTask.id);
        assert.equal(
          params.expected_version,
          shipmentFinanceApprovalTask.version,
        );
        assert.equal(params.action_key, "complete");
        shipmentFinanceApprovalTask = {
          ...shipmentFinanceApprovalTask,
          version: shipmentFinanceApprovalTask.version + 1,
          task_status_key: "done",
        };
        deliveryNodes[0] = {
          ...deliveryNodes[0],
          status: "completed",
          version: 2,
        };
        deliveryNodes[1] = {
          ...deliveryNodes[1],
          status: "completed",
          version: 2,
          outcome: "shipment.finance_released",
        };
        deliveryNodes[2] = {
          ...deliveryNodes[2],
          status: "completed",
          version: 2,
          outcome: "completed",
        };
        deliveryProcess.status = "completed";
        records.get(
          deliveryProcess.business_ref_id,
        ).item.finance_release_status = "APPROVED";
        return { task: shipmentFinanceApprovalTask };
      case "get_task_process_context":
        assert.equal(domain, "workflow");
        assert.equal(params.task_id, shipmentFinanceApprovalTask.id);
        return {
          process_context: {
            process_instance: structuredClone(deliveryProcess),
            nodes: structuredClone(deliveryNodes),
          },
        };
      case "get_shipment": {
        const record = records.get(params.id);
        assert.equal(record?.key, "shipment");
        return { shipment: record.item };
      }
      case "ship_shipment": {
        assert.equal(domain, "operational_fact");
        const record = records.get(params.id);
        assert.equal(record?.key, "shipment");
        assert.equal(record.item.status, "DRAFT");
        record.item.status = "SHIPPED";
        for (const reservation of records.values()) {
          if (reservation.key === "stock_reservation") reservation.item.status = "CONSUMED";
        }
        return { shipment: record.item };
      }
      case "create_receivable_from_shipment":
        assert.equal(domain, "operational_fact");
        if (interruptAfterShipping && !packagingInterrupted) {
          packagingInterrupted = true;
          throw new Error("interrupted after shipping");
        }
        return createRecord(
          "finance_fact",
          {
            fact_no: params.fact_no,
            fact_type: "RECEIVABLE",
            source_type: "SHIPMENT",
            source_id: params.shipment_id,
            idempotency_key: params.idempotency_key,
            amount: "128.88",
            collection_type: "ACCOUNTS_RECEIVABLE",
            payment_term: "EOM_DAYS",
            payment_term_days: 30,
            due_at: 1_791_705_600,
          },
          method,
        );
      case "list_finance_facts": {
        const financeFacts = [...records.values()]
          .filter(
            (record) =>
              record.key === "finance_fact" &&
              record.item.fact_no === params.keyword &&
              record.item.fact_type === params.fact_type,
          )
          .map((record) => record.item);
        return { finance_facts: financeFacts, total: financeFacts.length };
      }
      case "create_invoice_from_shipment":
        assert.match(params.invoice_category, /^[A-Z0-9_]+$/u);
        return createRecord(
          "finance_fact",
          {
            fact_no: params.fact_no,
            fact_type: "INVOICE",
            invoice_category: params.invoice_category,
          },
          method,
        );
      case "create_payable_from_outsourcing_return":
      case "create_payable_from_purchase_receipt":
        return createRecord(
          "finance_fact",
          {
            fact_no: params.fact_no,
            fact_type: "PAYABLE",
            payment_term: "EOM_DAYS",
            payment_term_days: 30,
            due_at: 1_791_705_600,
          },
          method,
        );
      case "create_reconciliation_from_finance_fact":
        return createRecord(
          "finance_fact",
          { fact_no: params.fact_no, fact_type: "RECONCILIATION" },
          method,
        );
      case "post_finance_fact": {
        const record = records.get(params.id);
        assert.equal(record?.key, "finance_fact");
        assert.equal(params.expected_version, record.item.version);
        record.item.status = "POSTED";
        record.item.version += 1;
        return { finance_fact: record.item };
      }
      default:
        throw new Error(`unexpected RPC ${domain}.${method}`);
    }
  };
  return {
    calls,
    rpc,
    getDeliveryNodes: () => structuredClone(deliveryNodes || []),
    getCompletion: () =>
      structuredClone(
        [...records.values()].find(
          (record) => record.item.fact_type === "FINISHED_GOODS_RECEIPT",
        )?.item,
      ),
  };
}

test("handwork split keeps one unit pending and receipts only the two completed units", async () => {
  const report = sourceReport();
  const source = report.referenceRecords.sourceDrivenFacts.production;
  delete source.rework;
  source.plannedQuantity = "3";
  source.completion.quantity = "2";
  source.completion.handworkRemainder = "1";
  const plan = buildSourceDrivenFactPlan(report, { enabledPhases: ["production"] });
  const { rpc, calls } = createRPC();
  const result = await applySourceDrivenFactPlan(plan, {
    rpc, confirmation: sourceDrivenFactConfirmation(plan), targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });
  assert.equal(result.results.production.completion.quantity, "2");
  assert.equal(calls.filter(({ params }) => params?.action === "SPLIT_BATCH").length, 1);
  assert.equal(calls.find(({ method }) => method === "create_production_order").params.planned_start_at,
    Date.parse(plan.anchorDate + "T08:00:00+08:00") / 1000);
  for (const remainder of ["2", "3"]) {
    source.completion.handworkRemainder = remainder;
    const invalid = buildSourceDrivenFactPlan(report, { enabledPhases: ["production"] });
    assert.equal(invalid.phases.production.status, "blocked");
    assert.match(invalid.phases.production.reason, /handwork split does not conserve/u);
    assert.equal(invalid.readyForPreflight, false);
    const before = calls.length;
    await assert.rejects(applySourceDrivenFactPlan(invalid, {
      rpc, confirmation: sourceDrivenFactConfirmation(invalid), targetConfirmation: manualAcceptanceTargetConfirmation(invalid),
    }));
    assert.equal(calls.length, before);
  }
});

test("plan is no-write and missing source-driven references are explicitly blocked", () => {
  const plan = buildSourceDrivenFactPlan(sourceReport({ includeFacts: false }));

  assert.equal(plan.mode, "plan");
  assert.equal(plan.writes, false);
  assert.equal(plan.applySupported, true);
  assert.equal(plan.directSQL, false);
  assert.equal(plan.retiredGenericFactWriter, false);
  assert.equal(plan.readyForPreflight, false);
  assert.deepEqual(
    plan.blocked.map((item) => item.phase),
    ["production", "outsourcing", "sales"],
  );
  assert.match(plan.blocked[0].reason, /sourceDrivenFacts is missing/u);
});

test("readComplete refreshes posted stock after resuming the handwork to packaging transfer", async () => {
  const report = sourceReport();
  const base = buildSourceDrivenFactPlan(report, { enabledPhases: ["production"] });
  const { rework: _rework, ...production } = base.phases.production.source;
  const plan = buildSourceDrivenFactPlan(report, {
    enabledPhases: ["production"],
    production: { ...production, plannedQuantity: "15", completion: { ...production.completion, quantity: "15" } },
  });
  const fixture = createRPC();
  await assert.rejects(applySourceDrivenFactPlan(plan, {
    rpc: async (call) => {
      if (call.params.finished_goods_receipt_id) throw new Error("transfer interrupted");
      return fixture.rpc(call);
    },
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  }), /transfer interrupted/u);
  const completion = fixture.getCompletion();
  assert.equal(completion.status, "POSTED");
  assert.equal(completion.quantity, "15");
  const specs = sourceDrivenPhaseIdentitySpecs(plan, "production");
  const lotNo = production.completion.newLotNo;
  const snapshots = [];
  const rpc = async (call) => {
    const { method, params } = call;
    const spec = specs.find((row) => row.method === method && row.businessNo === params.keyword);
    if (spec) {
      const record = method === "list_production_orders" ? { id: 600, status: "RELEASED" }
        : spec.businessNo === plan.identities.production.completion.businessNo ? completion : { status: "POSTED" };
      return { [spec.listKey]: [{ ...record, [spec.businessField]: spec.businessNo }] };
    }
    if (method === "list_inventory_lots") return { inventory_lots: [{ id: 99, lot_no: lotNo }] };
    if (method === "list_inventory_txns") return { inventory_txns: [] };
    if (method === "list_inventory_balances") {
      const state = await fixture.rpc({ domain: "production_wip", method: "get_production_wip", params: { production_order_id: 600 } });
      const packed = state.production_wip_batches.some((batch) =>
        batch.production_order_operation_id === 704 && batch.status === "ACCEPTED");
      const balance = {
        pending_packaging_quantity: packed ? "0" : completion.quantity,
        ready_to_ship_quantity: packed ? completion.quantity : "0",
      };
      snapshots.push(balance);
      return { inventory_balances: [balance] };
    }
    return fixture.rpc(call);
  };
  const resume = () => reuseOrApplyManualAcceptanceFactPhase({
    phase: "posted stock", apply: true, rpc, specs,
    mutate: () => assert.fail("must not recreate posted facts"),
    readComplete: () => readCompleteProductionPlan(rpc, plan, lotNo, true),
  });
  const ready = { pending_packaging_quantity: "0", ready_to_ship_quantity: completion.quantity };
  assert.deepEqual((await resume()).balances, [ready]);
  assert.deepEqual(snapshots, [{ pending_packaging_quantity: completion.quantity, ready_to_ship_quantity: "0" }, ready]);
  const before = fixture.calls.length;
  assert.deepEqual((await resume()).balances, [ready]);
  assert.equal(snapshots.length, 3);
  assert.ok(fixture.calls.slice(before).every(({ method }) => method.startsWith("get_")));
});

test("posted completion resumes unfinished packaging without recreating ledger facts", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    enabledPhases: ["production"],
  });
  const fixture = createRPC({ interruptBeforePackaging: true });
  await assert.rejects(
    () =>
      applySourceDrivenFactPlan(plan, {
        rpc: fixture.rpc,
        confirmation: sourceDrivenFactConfirmation(plan),
        targetConfirmation: manualAcceptanceTargetConfirmation(plan),
      }),
    /packaging interrupted/u,
  );
  const args = {
    rpc: fixture.rpc,
    plan,
    order: { id: 600, status: "RELEASED" },
    completion: fixture.getCompletion(),
  };
  assert.equal(args.completion.status, "POSTED");
  const before = fixture.calls.length;
  await assert.rejects(
    () => ensureSourceDrivenProductionRoute({ ...args, apply: false }),
    /packaging is incomplete/u,
  );
  assert.ok(
    fixture.calls
      .slice(before)
      .every((call) => /^(?:get_|list_)/u.test(call.method)),
  );
  const recoveryStart = fixture.calls.length;
  await ensureSourceDrivenProductionRoute({ ...args, apply: true });
  assert.ok(
    fixture.calls
      .slice(recoveryStart)
      .filter((call) => call.method === "execute_production_wip_action")
      .every((call) => call.actor === "warehouse"),
  );
  assert.ok(
    !fixture.calls
      .slice(recoveryStart)
      .some((call) => /^(?:create_|post_)/u.test(call.method)),
  );
  const verifiedStart = fixture.calls.length;
  await ensureSourceDrivenProductionRoute({ ...args, apply: false });
  assert.ok(
    fixture.calls
      .slice(verifiedStart)
      .every((call) => /^(?:get_|list_)/u.test(call.method)),
  );
  await assert.rejects(
    () =>
      ensureSourceDrivenProductionRoute({
        ...args,
        completion: { ...args.completion, production_order_item_id: 999 },
        apply: true,
      }),
    /exact fixed route/u,
  );
});

test("warehouse specimens stop at actionable points without prematurely writing stock or packaging", async () => {
  const checkpoints = [
    { checkpoint: "pending-return", receiptStatus: undefined, returnAction: false, packTransfer: false },
    { checkpoint: "draft-receipt", receiptStatus: "DRAFT", returnAction: true, packTransfer: false },
    { checkpoint: "pending-inspection", receiptStatus: undefined, returnAction: true, packTransfer: false },
    { checkpoint: "pending-packaging", receiptStatus: "POSTED", returnAction: true, packTransfer: true },
  ];
  for (const { checkpoint, receiptStatus, returnAction, packTransfer } of checkpoints) {
    const report = sourceReport();
    const base = buildSourceDrivenFactPlan(report, { enabledPhases: ["production"] });
    const { rework: _rework, ...production } = base.phases.production.source;
    const plan = buildSourceDrivenFactPlan(report, {
      enabledPhases: ["production"],
      production: { ...production, completion: { ...production.completion, checkpoint } },
    });
    const fixture = createRPC();
    const run = await applySourceDrivenFactPlan(plan, {
      rpc: fixture.rpc, confirmation: sourceDrivenFactConfirmation(plan), targetConfirmation: manualAcceptanceTargetConfirmation(plan),
    });
    assert.equal(run.results.production.completion?.status, receiptStatus, checkpoint);
    assert.equal(fixture.calls.some(({ method }) => method === "create_production_completion_from_order"), Boolean(receiptStatus), checkpoint);
    const route = await fixture.rpc({ domain: "production_wip", method: "get_production_wip", params: { production_order_id: 600 } });
    const handwork = route.production_wip_batches.find((batch) => batch.production_order_operation_id === 703);
    const packaging = route.production_wip_batches.find((batch) => batch.production_order_operation_id === 704);
    assert.equal(packaging?.status, packTransfer ? "PLANNED" : undefined, checkpoint);
    if (checkpoint === "pending-inspection") {
      assert.equal(handwork.status, "WAITING_QUALITY");
      assert.deepEqual(route.quality_inspections.filter((row) => row.production_wip_batch_id === handwork.id)
        .map((row) => [row.gate_code, row.status]), [["FINISHED_GOODS", "DRAFT"]]);
    } else if (receiptStatus) {
      assert.equal(handwork.status, "ACCEPTED");
      assert.equal(run.results.production.completion.production_wip_batch_id, handwork.id);
    }
    assert.equal(fixture.calls.some(({ params }) => params?.action === "RECEIVE_OUTSOURCING_RETURN"), returnAction, checkpoint);
    assert.equal(fixture.calls.some(({ params }) => Boolean(params?.finished_goods_receipt_id)), packTransfer, checkpoint);
    assert.ok(!fixture.calls.some(({ params }) => params?.action === "CONFIRM_PACKAGING_MATERIAL"), checkpoint);
    const before = fixture.calls.length;
    const args = { rpc: fixture.rpc, plan, order: run.results.production.order, completion: run.results.production.completion };
    await ensureSourceDrivenProductionRoute(args);
    if (receiptStatus) {
      handwork.status = "WAITING_QUALITY";
      route.production_wip_batches = route.production_wip_batches.filter((batch) => batch !== packaging);
      await assert.rejects(ensureSourceDrivenProductionRoute({
        ...args, apply: true, rpc: (request) => request.method === "get_production_wip" ? route : fixture.rpc(request),
      }), /expected HANDWORK in ACCEPTED/u);
    }
    assert.ok(fixture.calls.slice(before).every(({ method }) => /^(?:get_|list_)/u.test(method)), checkpoint);
  }
});

test("released orders resume only to the pending inspection or packaging checkpoint", async () => {
  for (const checkpoint of ["pending-inspection", "pending-packaging"]) {
    const report = sourceReport();
    const production = report.referenceRecords.sourceDrivenFacts.production;
    delete production.rework;
    production.completion.checkpoint = checkpoint;
    const plan = buildSourceDrivenFactPlan(report, { enabledPhases: ["production"] });
    const fixture = createRPC();
    const target = checkpoint === "pending-inspection" ? 703 : 704;
    await assert.rejects(applySourceDrivenFactPlan(plan, {
      rpc: (request) => {
        if (request.params.target_operation_id === target) throw new Error("transfer interrupted");
        return fixture.rpc(request);
      },
      confirmation: sourceDrivenFactConfirmation(plan), targetConfirmation: manualAcceptanceTargetConfirmation(plan),
    }), /transfer interrupted/u);
    const args = { rpc: fixture.rpc, plan, order: { id: 600, status: "RELEASED" }, completion: fixture.getCompletion() };
    const start = fixture.calls.length;
    await assert.rejects(ensureSourceDrivenProductionRoute(args), /expected HANDWORK|packaging is incomplete/u);
    await assert.rejects(ensureSourceDrivenProductionRoute({ ...args, apply: true, order: { id: 600, status: "CLOSED" } }));
    assert.ok(fixture.calls.slice(start).every(({ method }) => /^(?:get_|list_)/u.test(method)));
    await ensureSourceDrivenProductionRoute({ ...args, apply: true });
    await ensureSourceDrivenProductionRoute(args);
    assert.ok(!fixture.calls.slice(start).some(({ method }) => /^(?:create_|post_|pass_)/u.test(method)));
    if (checkpoint === "pending-inspection") {
      await assert.rejects(ensureSourceDrivenProductionRoute({ ...args, completion: { id: 42 } }), /already has a finished goods receipt/u);
    }
  }
});

test("source candidates retain exact blocked readiness without becoming writable facts", () => {
  const report = sourceReport({ includeFacts: false });
  report.referenceRecords.sourceDrivenFacts = {
    datasetKey: report.datasetKey,
    dataVersion: report.dataVersion,
    runId: report.runId,
    sourceCandidates: {
      production: { salesOrder: { id: 101, status: "ACTIVE" } },
    },
    phaseReadiness: {
      production: {
        status: "blocked",
        reason: "no posted inventory lot was read back",
      },
      outsourcing: { status: "blocked", reason: "no posted lot" },
      sales: { status: "blocked", reason: "no posted lot" },
      purchase: { status: "unsupported", reason: "no posted receipt" },
    },
  };

  const plan = buildSourceDrivenFactPlan(report);
  assert.equal(plan.phases.production.status, "blocked");
  assert.equal(
    plan.phases.production.reason,
    "no posted inventory lot was read back",
  );
  assert.equal(plan.phases.production.sourceCandidate.salesOrder.id, 101);
  assert.equal(plan.phases.purchase.status, "unsupported");
  assert.equal(plan.writes, false);
  assert.equal(plan.applySupported, true);
});

test("source report and nested source references must use the exact dataset identity", () => {
  const mismatchedRefs = sourceReport();
  mismatchedRefs.referenceRecords.sourceDrivenFacts.runId = "OTHER-RUN";
  const plan = buildSourceDrivenFactPlan(mismatchedRefs);
  assert.equal(plan.readyForPreflight, false);
  assert.ok(
    plan.blocked.every((item) => /identity does not match/u.test(item.reason)),
  );
});

test("every allowlisted method is present in the current formal JSON-RPC dispatchers", async () => {
  const files = await Promise.all(
    [
      "../../server/internal/service/jsonrpc_attachment.go",
      "../../server/internal/service/jsonrpc_sales_order_document.go",
      "../../server/internal/service/jsonrpc_purchase_order_document.go",
      "../../server/internal/service/jsonrpc_outsourcing_order_document.go",
      "../../server/internal/service/jsonrpc_inventory.go",
      "../../server/internal/service/jsonrpc_inventory_operation.go",
      "../../server/internal/service/jsonrpc_purchase_rejection_disposition.go",
      "../../server/internal/service/jsonrpc_production_order.go",
      "../../server/internal/service/jsonrpc_production_wip.go",
      "../../server/internal/service/jsonrpc_operational_fact_production.go",
      "../../server/internal/service/jsonrpc_operational_fact_exception.go",
      "../../server/internal/service/jsonrpc_operational_fact_outsourcing.go",
      "../../server/internal/service/jsonrpc_operational_fact_reservation.go",
      "../../server/internal/service/jsonrpc_operational_fact_shipment.go",
      "../../server/internal/service/jsonrpc_operational_fact_finance.go",
      "../../server/internal/service/jsonrpc_quality.go",
      "../../server/internal/service/jsonrpc_workflow_task.go",
      "../../server/internal/service/jsonrpc_customer_config.go",
      "../../server/internal/service/jsonrpc_customer_config_lifecycle.go",
      "../../server/internal/service/jsonrpc_customer_config_runtime_access.go",
      "../../server/internal/service/jsonrpc_customer_config_exception_process.go",
    ].map((relative) => readFile(new URL(relative, import.meta.url), "utf8")),
  );
  const dispatchers = files.join("\n");
  const exceptionProcessDispatcher = files.at(-1);
  assert.match(exceptionProcessDispatcher, /case contract\.startMethod:/u);
  assert.match(exceptionProcessDispatcher, /case contract\.getMethod:/u);
  const examples = JSON.parse(await readFile(
    new URL("../../server/cmd/public-contracts/testdata/rpc_examples.json", import.meta.url), "utf8",
  ));
  for (const key of Object.keys(FORMAL_RPC_PARAM_ALLOWLIST)) {
    assert.ok(Object.hasOwn(examples, key), `${key} must have a public RPC contract`);
    const [domain, method] = key.split(".");
    const parameters = RpcInspection[domain][method].parameters;
    const names = new Set(parameters.map(({ name }) => name.split(/[.\[]/u)[0]));
    for (const field of FORMAL_RPC_PARAM_ALLOWLIST[key]) {
      assert.ok(names.has(field), `${key} does not declare ${field}`);
    }
    const contractField = method.startsWith("start_")
      ? "startMethod"
      : method.startsWith("get_")
        ? "getMethod"
        : "";
    const declaredByExceptionProcessContract =
      contractField !== "" &&
      new RegExp(`${contractField}:\\s+"${method}"`, "u").test(
        exceptionProcessDispatcher,
      );
    assert.ok(
      dispatchers.includes(`case "${method}"`) ||
        declaredByExceptionProcessContract,
      `${key} must remain a formal dispatcher method`,
    );
  }
});

test("inventory preflight aggregates shared stock grains before any write", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport());
  const { calls, rpc } = createRPC();
  const result = await preflightSourceDrivenFactPlan(plan, { rpc });

  assert.equal(result.ok, true);
  assert.equal(result.writes, false);
  assert.equal(calls.filter((call) => call.method === "list_inventory_balances").length, 2);
  assert.ok(calls.every((call) => call.method.startsWith("list_")));
  const sharedMaterial = result.inventory.find(
    (item) => item.subjectType === "MATERIAL",
  );
  assert.equal(sharedMaterial.requiredQuantity, "3");
  assert.deepEqual(sharedMaterial.phases, ["production", "outsourcing"]);
});

test("inventory preflight counts only outstanding writes and rejects a conflicting replay", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    enabledPhases: ["production", "outsourcing"],
  });
  const source = plan.phases.production.source.fabricOutsourcing;
  const identity = plan.identities.production.fabricIssue;
  const persisted = {
    id: 991, fact_no: identity.businessNo, idempotency_key: identity.idempotencyKey,
    status: "POSTED", fact_type: "MATERIAL_ISSUE", subject_type: "MATERIAL",
    subject_id: source.item.materialId, warehouse_id: source.warehouseId,
    lot_id: source.lotId, unit_id: source.item.unitId, quantity: source.quantity,
    source_type: "OUTSOURCING_ORDER", source_id: source.order.id, source_line_id: source.item.id,
  };
  const { rpc } = createRPC({ available: "1" });
  const read = (request) => request.params.keyword === identity.businessNo
    ? { outsourcing_facts: [persisted], total: 1 }
    : rpc(request);
  const result = await preflightSourceDrivenFactPlan(plan, { rpc: read });
  assert.equal(result.ok, true);
  assert.equal(result.inventory[0].requiredQuantity, "1");
  persisted.source_line_id += 1;
  await assert.rejects(
    preflightSourceDrivenFactPlan(plan, { rpc: read }),
    /conflicts on source_line_id/u,
  );
});

test("production replay excludes only posted direct issues and checks requirement ownership", async () => {
  const report = sourceReport();
  const production = report.referenceRecords.sourceDrivenFacts.production;
  production.materialIssues.push({ ...production.materialIssues[0], materialId: 205, lotId: 206 });
  const plan = buildSourceDrivenFactPlan(report, { enabledPhases: ["production"] });
  const identity = plan.identities.production;
  const requirements = production.materialIssues.map((row, index) => ({
    id: 602 + index, production_order_id: 600, production_order_item_id: 601,
    material_id: row.materialId, unit_id: row.unitId, effective_limit_quantity: row.quantity,
  }));
  const issue = {
    id: 991, status: "POSTED",
    ...productionMaterialIssue({
      fact_no: identity.materialIssues[0].businessNo,
      idempotency_key: identity.materialIssues[0].idempotencyKey,
      production_order_id: 600, warehouse_id: 202, lot_id: 206, quantity: "2",
    }, requirements[1]),
  };
  const { rpc } = createRPC();
  const read = (request) => {
    if (request.method === "list_production_facts") return { production_facts: [issue], total: 1 };
    if (request.method === "get_production_order") return {
      production_order: { id: 600, order_no: identity.order.businessNo, status: "RELEASED" },
      production_order_items: [{ id: 601, route_code: production.route.code }],
      production_material_requirements: requirements,
      material_requirements_state: "READY",
    };
    return rpc(request);
  };
  const preflight = () => preflightSourceDrivenFactPlan(plan, { rpc: read });
  const posted = await preflight();
  assert.equal(posted.ok, true);
  assert.deepEqual(posted.inventory.map((row) => row.subjectId), [201]);
  issue.status = "DRAFT";
  assert.deepEqual((await preflight()).inventory.map((row) => row.subjectId).sort(), [201, 205]);
  issue.status = "POSTED";
  for (const [row, field, conflict] of [
    [issue, "source_line_id", 602],
    [issue, "production_order_id", 600],
    [issue, "production_order_item_id", 601],
    [requirements[1], "production_order_id", 999],
    [requirements[1], "production_order_item_id", 999],
  ]) {
    const original = row[field];
    row[field] = conflict;
    await assert.rejects(preflight(), new RegExp(`conflicts on ${field}$`, "u"));
    row[field] = original;
  }
});

test("sales resumes from the exact consumed reservation and shipped order with no stock left", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), { enabledPhases: ["sales"] });
  const { rpc, calls } = createRPC({ inventoryAfterShip: "0", interruptAfterShipping: true });
  const apply = () => applySourceDrivenFactPlan(plan, {
    rpc,
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });
  await assert.rejects(apply, /interrupted after shipping/u);
  assert.equal(calls.find(({ method }) => method === "create_shipment_with_items").params.planned_ship_at, plan.anchorDate);
  const previous = calls.length;
  const report = await apply();
  assert.equal(report.preflight.inventory.length, 0);
  assert.equal(report.results.sales.reservation.status, "CONSUMED");
  assert.equal(report.results.sales.shipment.status, "SHIPPED");
  assert.equal(report.results.sales.invoice.finance.status, "POSTED");
  for (const method of ["ship_shipment", "create_shipment_with_items", "create_finished_goods_quality_inspection_draft"]) {
    assert.ok(!calls.slice(previous).some((call) => call.method === method), method);
  }
});

test("apply requires a target-bound confirmation before preflight", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport());
  const { calls, rpc } = createRPC();

  await assert.rejects(
    applySourceDrivenFactPlan(plan, {
      rpc,
      confirmation: "APPLY_SOURCE_DRIVEN_FACT_DATA:wrong",
    }),
    (error) =>
      error instanceof SourceDrivenFactError &&
      error.exitCode === 2 &&
      /confirmation/u.test(error.message),
  );
  assert.equal(calls.length, 0);
});

test("phase-scoped apply executes the formal production chain and returns exact objects", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    instanceKey: "ROW-01",
    enabledPhases: ["production"],
  });
  const { calls, rpc } = createRPC();
  const report = await applySourceDrivenFactPlan(plan, {
    rpc,
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });

  assert.equal(report.ok, true);
  assert.equal(report.instanceKey, "ROW-01");
  assert.deepEqual(report.enabledPhases, ["production"]);
  assert.equal(report.results.production.order.status, "RELEASED");
  assert.equal(report.results.production.materialIssues.length, 0);
  assert.equal(
    report.results.production.fabricOutsourcingIssue.status,
    "POSTED",
  );
  assert.equal(
    calls.some(
      (call) => call.method === "create_production_material_issue_from_order",
    ),
    false,
  );
  assert.equal(report.results.production.completion.status, "POSTED");
  assert.ok(report.results.production.completion.production_wip_batch_id > 0);
  assert.equal(report.results.production.rework.status, "POSTED");
  assert.ok(calls.some((call) => call.method === "create_production_order"));
  assert.equal(
    calls.some((call) => call.method === "create_shipment_with_items"),
    false,
  );
  assert.deepEqual(
    calls
      .filter((call) => call.method === "execute_production_wip_action")
      .map((call) => call.params.action),
    [
      "ASSIGN_EXECUTION",
      "START_OPERATION",
      "RECEIVE_OUTSOURCING_RETURN",
      "TRANSFER_TO_NEXT_OPERATION",
      "ASSIGN_EXECUTION",
      "START_OPERATION",
      "COMPLETE_OPERATION",
      "TRANSFER_TO_NEXT_OPERATION",
      "ASSIGN_EXECUTION",
      "START_OPERATION",
      "COMPLETE_OPERATION",
      "TRANSFER_TO_NEXT_OPERATION",
      "CONFIRM_PACKAGING_MATERIAL",
      "ASSIGN_EXECUTION",
      "START_OPERATION",
      "COMPLETE_OPERATION",
    ],
  );
  assert.deepEqual(
    calls
      .filter((call) => call.method === "execute_production_wip_action")
      .map((call) => call.actor),
    [
      "production",
      "warehouse",
      "warehouse",
      "production",
      "production",
      "production",
      "production",
      "production",
      "production",
      "production",
      "production",
      "warehouse",
      "sales",
      "warehouse",
      "warehouse",
      "warehouse",
    ],
  );
  const receiptIndex = calls.findIndex(
    (call) => call.method === "create_production_completion_from_order",
  );
  const packagingIndex = calls.findIndex(
    (call) => call.params.finished_goods_receipt_id != null,
  );
  assert.ok(receiptIndex > 0 && receiptIndex < packagingIndex);
  assert.equal(
    calls.filter(
      (call) =>
        call.method === "pass_quality_inspection" &&
        call.params.defect_rate_percent === "0",
    ).length,
    4,
  );
});

test("WIP planning follows packaging assignment ownership and rejects unknown commands without RPC", async () => {
  const requests = [];
  const rpc = async (request) => {
    requests.push(request);
    return {};
  };
  for (const action of ["ASSIGN_EXECUTION", "SPLIT_BATCH", "CANCEL_BATCH"]) {
    for (const operation of [
      "FABRIC_PROCESSING",
      "SEWING",
      "HANDWORK",
      "PACKAGING",
    ]) {
      const params = {
        action,
        production_order_id: 1,
        production_wip_batch_id: 2,
        expected_version: 3,
        idempotency_key: "record-actor",
      };
      await executeProductionWIPAction(rpc, params, operation);
      assert.deepEqual(requests.at(-1), {
        domain: "production_wip",
        method: "execute_production_wip_action",
        params,
        actor:
          operation === "PACKAGING" && action === "ASSIGN_EXECUTION"
            ? "warehouse"
            : "production",
      });
    }
  }
  const count = requests.length;
  await assert.rejects(
    () => executeProductionWIPAction(rpc, { action: "UNKNOWN" }, "PACKAGING"),
    /unsupported production WIP/u,
  );
  await assert.rejects(
    () =>
      executeProductionWIPAction(rpc, { action: "START_OPERATION" }, "UNKNOWN"),
    /unsupported production WIP/u,
  );
  assert.equal(requests.length, count);
});

test("the full WIP walker records production planning before warehouse packaging execution", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    enabledPhases: ["production"],
  });
  const { calls, rpc } = createRPC();
  await applySourceDrivenFactPlan(plan, {
    rpc,
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });
  const aggregate = await rpc({
    domain: "production_wip",
    method: "get_production_wip",
    params: { production_order_id: 600 },
  });
  assert.equal(aggregate.production_wip_batches.find((batch) => batch.production_order_operation_id === 704).status, "ACCEPTED");
  const operations = new Map(
    aggregate.production_order_operations.map((operation) => [
      operation.id,
      operation.operation_code,
    ]),
  );
  const batches = new Map(
    aggregate.production_wip_batches.map((batch) => [
      batch.id,
      operations.get(batch.production_order_operation_id),
    ]),
  );
  const actions = calls
    .filter((call) => call.method === "execute_production_wip_action")
    .map((call) => [
      call.params.action === "CONFIRM_PACKAGING_MATERIAL"
        ? "PACKAGING"
        : batches.get(call.params.production_wip_batch_id),
      call.params.action,
      call.actor,
    ]);
  assert.deepEqual(actions, [
    ["FABRIC_PROCESSING", "ASSIGN_EXECUTION", "production"],
    ["FABRIC_PROCESSING", "START_OPERATION", "warehouse"],
    ["FABRIC_PROCESSING", "RECEIVE_OUTSOURCING_RETURN", "warehouse"],
    ["FABRIC_PROCESSING", "TRANSFER_TO_NEXT_OPERATION", "production"],
    ["SEWING", "ASSIGN_EXECUTION", "production"],
    ["SEWING", "START_OPERATION", "production"],
    ["SEWING", "COMPLETE_OPERATION", "production"],
    ["SEWING", "TRANSFER_TO_NEXT_OPERATION", "production"],
    ["HANDWORK", "ASSIGN_EXECUTION", "production"],
    ["HANDWORK", "START_OPERATION", "production"],
    ["HANDWORK", "COMPLETE_OPERATION", "production"],
    ["HANDWORK", "TRANSFER_TO_NEXT_OPERATION", "warehouse"],
    ["PACKAGING", "CONFIRM_PACKAGING_MATERIAL", "sales"],
    ["PACKAGING", "ASSIGN_EXECUTION", "warehouse"],
    ["PACKAGING", "START_OPERATION", "warehouse"],
    ["PACKAGING", "COMPLETE_OPERATION", "warehouse"],
  ]);
});

test("the customer-inspection route executes its frozen third gate and preserves the completion and packaging sequence", async () => {
  const report = sourceReport();
  report.referenceRecords.sourceDrivenFacts.production.route.customerInspectionRequired = true;
  const plan = buildSourceDrivenFactPlan(report, {
    enabledPhases: ["production"],
  });
  const { rpc } = createRPC();
  const passedGates = [];
  const result = await applySourceDrivenFactPlan(plan, {
    rpc: async (request) => {
      const data = await rpc(request);
      if (request.method === "pass_quality_inspection")
        passedGates.push(data.quality_inspection.gate_code);
      return data;
    },
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });
  assert.equal(result.results.production.completion.status, "POSTED");
  assert.deepEqual(passedGates, [
    "CUT_PIECE",
    "SHELL",
    "FINISHED_GOODS",
    "SAMPLING",
    "CUSTOMER_ACCEPTANCE",
  ]);
});

test("WIP readback rejects foreign sources, route or gate drift and a conflicting confirmed packaging snapshot", async () => {
  const mutations = [
    (data) => {
      data.production_order.id = 999;
    },
    (data) => {
      data.production_order_operations[0].production_order_item_id = 999;
    },
    (data) => {
      data.production_order_operations[0].route_version = 2;
    },
    (data) => {
      data.production_order_operations[2].required_quality_gates.push(
        "CUSTOMER_ACCEPTANCE",
      );
    },
    (data) => {
      data.production_wip_batches[0].production_order_id = 999;
    },
    (data) => {
      data.packaging_confirmations[0].status = "CONFIRMED";
      data.packaging_confirmations[0].packaging_version_snapshot =
        "other packaging";
    },
  ];
  for (const mutate of mutations) {
    const plan = buildSourceDrivenFactPlan(sourceReport(), {
      enabledPhases: ["production"],
    });
    const { rpc } = createRPC();
    await assert.rejects(
      () =>
        applySourceDrivenFactPlan(plan, {
          rpc: async (request) => {
            const data = await rpc(request);
            if (request.method === "get_production_wip") mutate(data);
            return data;
          },
          confirmation: sourceDrivenFactConfirmation(plan),
          targetConfirmation: manualAcceptanceTargetConfirmation(plan),
        }),
      /production WIP/u,
    );
  }
});

test("a posted completion must retain the exact handwork WIP batch", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    enabledPhases: ["production"],
  });
  const { rpc } = createRPC();
  await assert.rejects(
    () =>
      applySourceDrivenFactPlan(plan, {
        rpc: async (request) => {
          const data = await rpc(request);
          if (
            request.method === "post_production_fact" &&
            data.production_fact?.production_wip_batch_id != null
          ) {
            return {
              ...data,
              production_fact: {
                ...data.production_fact,
                production_wip_batch_id: 999,
              },
            };
          }
          return data;
        },
        confirmation: sourceDrivenFactConfirmation(plan),
        targetConfirmation: manualAcceptanceTargetConfirmation(plan),
      }),
    /exact|handwork WIP batch/u,
  );
});

test("production without the mandatory WIP route is blocked before any RPC", async () => {
  const report = sourceReport();
  delete report.referenceRecords.sourceDrivenFacts.production.route;
  delete report.referenceRecords.sourceDrivenFacts.production.rework;
  delete report.referenceRecords.sourceDrivenFacts.production.fabricOutsourcing;
  const plan = buildSourceDrivenFactPlan(report, {
    instanceKey: "ROW-MISSING-ROUTE",
    enabledPhases: ["production"],
  });
  assert.equal(plan.phases.production.status, "blocked");
  assert.match(plan.phases.production.reason, /registered WIP route/u);
  const { calls, rpc } = createRPC();
  await assert.rejects(() =>
    applySourceDrivenFactPlan(plan, {
      rpc,
      confirmation: sourceDrivenFactConfirmation(plan),
      targetConfirmation: manualAcceptanceTargetConfirmation(plan),
    }),
  );
  assert.equal(calls.length, 0);
});

test("outsourcing quality apply sends the required approximate defect-rate pair", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    instanceKey: "ROW-OUT-QUALITY",
    enabledPhases: ["outsourcing"],
  });
  const { calls, rpc } = createRPC();

  const report = await applySourceDrivenFactPlan(plan, {
    rpc,
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });

  assert.equal(report.results.outsourcing.qualityInspection.status, "PASSED");
  const decision = calls.find(
    (call) => call.method === "pass_quality_inspection",
  );
  assert.deepEqual(decision?.params, {
    customer_key: "yoyoosun",
    id: report.results.outsourcing.qualityInspection.id,
    result: "PASS",
    check_items: [
      {
        name: "外观与约定要求",
        requirement: "符合来源订单及确认样",
        observation: "逐项检查符合约定",
        result: "PASS",
        scope: "FULL",
      },
    ],
    defect_rate_operator: "APPROX",
    defect_rate_percent: "5",
    decision_note: "按订单办理。",
  });
  assert.equal(typeof decision.params.defect_rate_percent, "string");
  assert.deepEqual(
    FORMAL_RPC_PARAM_ALLOWLIST["quality.pass_quality_inspection"],
    [
      "customer_key",
      "id",
      "result",
      "check_items",
      "defect_rate_operator",
      "defect_rate_percent",
      "decision_note",
    ],
  );
});

test("sales apply keeps quality, finance release, shipping, and receivable on their formal owners", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    instanceKey: "ROW-SALES-RELEASE",
    enabledPhases: ["sales"],
  });
  const { calls, rpc, getDeliveryNodes } = createRPC();

  const report = await applySourceDrivenFactPlan(plan, {
    rpc,
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });

  assert.equal(report.results.sales.shipment.status, "SHIPPED");
  assert.equal(
    report.results.sales.shipment.finance_release_status,
    "APPROVED",
  );
  assert.equal(report.results.sales.qualityInspection.status, "PASSED");
  assert.deepEqual(
    getDeliveryNodes().map((node) => [node.node_key, node.status]),
    [
      ["shipment_finance_approval", "completed"],
      ["shipment_finance_release", "completed"],
      ["end", "completed"],
      ["shipment_finance_reject", "waiting"],
      ["shipment_finance_rejected_end", "waiting"],
    ],
  );
  assert.equal(
    report.results.sales.approvalTask.required_capability_key,
    "workflow.task.approve",
  );
  const orderedMethods = calls.map((call) => call.method);
  const startIndex = orderedMethods.indexOf(
    "start_finished_goods_delivery_process",
  );
  const createQualityIndex = orderedMethods.indexOf(
    "create_finished_goods_quality_inspection_draft",
  );
  const submitQualityIndex = orderedMethods.indexOf(
    "submit_quality_inspection",
  );
  const qualityIndex = orderedMethods.indexOf("pass_quality_inspection");
  const completeIndex = orderedMethods.indexOf("complete_task_action");
  const contextIndex = orderedMethods.indexOf("get_task_process_context");
  const getShipmentIndex = orderedMethods.indexOf("get_shipment");
  const shipIndex = orderedMethods.indexOf("ship_shipment");
  const receivableIndex = orderedMethods.indexOf(
    "create_receivable_from_shipment",
  );
  assert.ok(startIndex >= 0);
  assert.ok(createQualityIndex >= 0);
  assert.ok(submitQualityIndex > createQualityIndex);
  assert.ok(qualityIndex > submitQualityIndex);
  assert.ok(startIndex > qualityIndex);
  assert.ok(completeIndex > startIndex);
  assert.ok(contextIndex > completeIndex);
  assert.ok(getShipmentIndex > contextIndex);
  assert.ok(shipIndex > getShipmentIndex);
  assert.ok(receivableIndex > shipIndex);
  assert.equal(orderedMethods.includes("submit_shipment_release"), false);
  assert.equal(
    orderedMethods.includes("execute_finished_goods_delivery_quality_decide"),
    false,
  );
  assert.equal(
    orderedMethods.includes("execute_finished_goods_delivery_shipment_ship"),
    false,
  );
  assert.equal(
    orderedMethods.includes("execute_finished_goods_delivery_receivable_lead"),
    false,
  );
  const completion = calls[completeIndex];
  assert.equal(completion.domain, "workflow");
  assert.equal(
    completion.params.payload.surface_key,
    "shipment-finance-approval",
  );
  assert.deepEqual(Object.keys(completion.params).sort(), [
    "action_key",
    "expected_version",
    "idempotency_key",
    "payload",
    "task_id",
  ]);
  assert.equal(calls[contextIndex].domain, "workflow");
  assert.deepEqual(calls[contextIndex].params, {
    task_id: report.results.sales.approvalTask.id,
  });
  assert.equal(calls[getShipmentIndex].domain, "operational_fact");
  assert.deepEqual(calls[getShipmentIndex].params, {
    id: report.results.sales.shipment.id,
  });
  assert.equal(calls[shipIndex].domain, "operational_fact");
  assert.equal(calls[receivableIndex].domain, "operational_fact");
  assert.deepEqual(
    FORMAL_RPC_PARAM_ALLOWLIST["workflow.get_task_process_context"],
    ["task_id"],
  );
  assert.deepEqual(
    FORMAL_RPC_PARAM_ALLOWLIST["operational_fact.get_shipment"],
    ["id"],
  );
  assert.deepEqual(
    FORMAL_RPC_PARAM_ALLOWLIST["operational_fact.ship_shipment"],
    ["customer_key", "id"],
  );
});

test("sales replay reuses an already posted source receivable without reposting it", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    instanceKey: "ROW-SALES-POSTED",
    enabledPhases: ["sales"],
  });
  const { calls, rpc } = createRPC({
    prepostedCreateMethods: new Set(["create_receivable_from_shipment"]),
  });

  const report = await applySourceDrivenFactPlan(plan, {
    rpc,
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });

  assert.equal(report.results.sales.receivable.finance.status, "POSTED");
  assert.equal(
    calls.some(
      (call) =>
        call.method === "post_finance_fact" &&
        call.params.id === report.results.sales.receivable.finance.id,
    ),
    false,
  );
});

test("idempotent create responses already POSTED are reused without a second post", async () => {
  const plan = buildSourceDrivenFactPlan(sourceReport(), {
    instanceKey: "ROW-POSTED",
    enabledPhases: ["production"],
  });
  const prepostedCreateMethods = new Set([
    "create_outsourcing_material_issue_from_order",
    "create_production_completion_from_order",
    "create_production_rework_from_completion",
  ]);
  const { calls, rpc } = createRPC({ prepostedCreateMethods });

  const report = await applySourceDrivenFactPlan(plan, {
    rpc,
    confirmation: sourceDrivenFactConfirmation(plan),
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
  });

  assert.equal(
    report.results.production.fabricOutsourcingIssue.status,
    "POSTED",
  );
  assert.equal(report.results.production.completion.status, "POSTED");
  assert.equal(report.results.production.rework.status, "POSTED");
  assert.equal(
    calls.some((call) => call.method === "post_production_fact"),
    false,
  );
  assert.equal(
    calls.some((call) => call.method === "post_outsourcing_fact"),
    false,
  );
});

test("instance keys and enabled phases participate in deterministic identities", () => {
  const report = sourceReport();
  const first = buildSourceDrivenFactPlan(report, {
    instanceKey: "ROW-01",
    enabledPhases: ["sales"],
  });
  const second = buildSourceDrivenFactPlan(report, {
    instanceKey: "ROW-02",
    enabledPhases: ["sales"],
  });
  assert.notEqual(
    first.identities.sales.shipment.businessNo,
    second.identities.sales.shipment.businessNo,
  );
  assert.equal(first.phases.production.status, "disabled");
  assert.equal(first.readyForPreflight, true);
  assert.notEqual(
    sourceDrivenFactConfirmation(first),
    sourceDrivenFactConfirmation(second),
  );
});

test("visible fact numbers are short, deterministic, unique, and versioned", () => {
  const longest = manualAcceptanceBusinessNo({
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION, code: "WWHG", sequence: 999999,
  });
  assert.equal(longest, "TEST-YS-261229V10-WWHG999999");
  assert.equal(longest.length, 28);
  const report = sourceReport();
  const first = buildSourceDrivenFactPlan(report, {
    instanceKey: "ROW-01",
  });
  const replay = buildSourceDrivenFactPlan(structuredClone(report), {
    instanceKey: "ROW-01",
  });
  const collectIdentities = (value) => {
    if (!value || typeof value !== "object") return [];
    if (typeof value.businessNo === "string") return [value];
    return Object.values(value).flatMap(collectIdentities);
  };
  const identities = collectIdentities(first.identities);
  assert.ok(identities.length > 0);
  assert.equal(
    new Set(identities.map((identity) => identity.businessNo)).size,
    identities.length,
  );
  assert.equal(
    identities.every(
      (identity) =>
        identity.businessNo.length <= 28 &&
        /^TEST-YS-\d{6}V\d+-[A-Z]{2,5}\d{3,6}$/u.test(identity.businessNo) &&
        !/SIM-SDF|PRODUCTION|OUTSOURCING|RECONCILIATION|[A-F0-9]{12,}/u.test(
          identity.businessNo,
        ),
    ),
    true,
  );
  assert.deepEqual(replay.identities, first.identities);

  const nextReport = structuredClone(report);
  nextReport.dataVersion = "2026.07.15-v3";
  nextReport.referenceRecords.sourceDrivenFacts.dataVersion =
    nextReport.dataVersion;
  const next = buildSourceDrivenFactPlan(nextReport, {
    instanceKey: "ROW-01",
  });
  assert.notEqual(
    next.identities.sales.shipment.businessNo,
    first.identities.sales.shipment.businessNo,
  );
  assert.notEqual(
    next.identities.sales.shipment.idempotencyKey,
    first.identities.sales.shipment.idempotencyKey,
  );

  assert.throws(
    () =>
      manualAcceptanceBusinessNo({
        dataVersion: "2026.07.15-v3",
        code: "UNKNOWN",
        sequence: 1,
      }),
    /not registered/u,
  );
});

test("explicit phase sources replace the source report's pre-inventory blocked readiness", () => {
  const report = sourceReport();
  const production = structuredClone(
    report.referenceRecords.sourceDrivenFacts.production,
  );
  report.referenceRecords.sourceDrivenFacts.phaseReadiness = {
    production: {
      status: "blocked",
      reason: "source apply ran before inventory was posted",
    },
  };
  delete report.referenceRecords.sourceDrivenFacts.production;

  const plan = buildSourceDrivenFactPlan(report, {
    instanceKey: "ROW-03",
    enabledPhases: ["production"],
    production,
  });
  assert.equal(plan.phases.production.status, "planned");
  assert.equal(plan.readyForPreflight, true);
});

test("registered 133 apply rejects missing target confirmation before RPC", async () => {
  const report = sourceReport();
  report.dataVersion = CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION;
  report.runId = CURRENT_MANUAL_ACCEPTANCE_RUN_ID;
  report.target = "customer-trial-133";
  report.backendURL = "https://demo.yoyoosun.net";
  report.databaseName = CUSTOMER_TRIAL_133_DATABASE;
  report.referenceRecords.sourceDrivenFacts.dataVersion = report.dataVersion;
  report.referenceRecords.sourceDrivenFacts.runId = report.runId;
  const plan = buildSourceDrivenFactPlan(report, {
    instanceKey: "ROW-REMOTE",
    enabledPhases: ["production"],
  });
  const { calls, rpc } = createRPC();

  await assert.rejects(
    applySourceDrivenFactPlan(plan, {
      rpc,
      confirmation: sourceDrivenFactConfirmation(plan),
    }),
    /MANUAL_ACCEPTANCE_TARGET_CONFIRM/u,
  );
  assert.equal(calls.length, 0);
});
