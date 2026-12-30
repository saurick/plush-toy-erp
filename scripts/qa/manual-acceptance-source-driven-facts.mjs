#!/usr/bin/env node

import { MANUAL_ACCEPTANCE_CORE_CONTRACT } from "./manual-acceptance-core-contract.mjs";
import { assertSeedBusinessValues } from "./seed-business-values.mjs";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  MANUAL_ACCEPTANCE_DATASET_KEY,
  assertManualAcceptanceMutationTarget,
  assertManualAcceptanceTargetAttestation,
  parseManualAcceptanceTargetAttestation,
  resolveManualAcceptanceTarget,
} from "./manual-acceptance-target-policy.mjs";
import {
  financeInvoiceCategoryForKey,
  inspectFinanceFieldContract,
} from "./manual-acceptance-finance-field-contract.mjs";

export const SOURCE_DRIVEN_FACT_DATA_VERSION =
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION;
export const SOURCE_DRIVEN_FACT_RUN_ID = CURRENT_MANUAL_ACCEPTANCE_RUN_ID;

const CUSTOMER_KEY = "yoyoosun";
const SIMULATED_NOTE = "按订单办理。";
export const PRODUCTION_ROUTE_CODE = "PLUSH_SEW_HAND_V1";
const PRODUCTION_ROUTE_OPERATIONS = Object.freeze([
  "FABRIC_PROCESSING",
  "SEWING",
  "HANDWORK",
  "PACKAGING",
]);
const PRODUCTION_WIP_PLANNING_ACTIONS = new Set([
  "ASSIGN_EXECUTION",
  "SPLIT_BATCH",
  "CANCEL_BATCH",
]);
const PRODUCTION_WIP_ACTIONS = new Set([
  ...PRODUCTION_WIP_PLANNING_ACTIONS,
  "START_OPERATION",
  "COMPLETE_OPERATION",
  "RECEIVE_OUTSOURCING_RETURN",
  "TRANSFER_TO_NEXT_OPERATION",
  "CONFIRM_PACKAGING_MATERIAL",
]);
const DECIMAL_SCALE = 6;
const DECIMAL_FACTOR = 10n ** BigInt(DECIMAL_SCALE);
const POSITIVE_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/u;
const SOURCE_FACTS_KEY = "sourceDrivenFacts";
const CORE_PHASES = Object.freeze(["production", "outsourcing", "sales"]);
const PHASES = Object.freeze([...CORE_PHASES, "purchase"]);
const INSTANCE_KEY_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,47}$/u;
const BUSINESS_DATA_VERSION_PATTERN =
  /^(\d{4})\.(\d{2})\.(\d{2})-v([1-9]\d*)$/iu;
const BUSINESS_NO_CODES = new Set([
  "PR",
  "RM",
  "TH",
  "TZ",
  "CP",
  "ZJ",
  "SC",
  "SCYC",
  "XF",
  "LL",
  "WG",
  "FG",
  "WWFL",
  "WWHG",
  "WWCP",
  "WWZJ",
  "WWYF",
  "WWDZ",
  "BL",
  "CK",
  "CKZJ",
  "YS",
  "YSDZ",
  "FP",
  "FPDZ",
  "CGYF",
  "CGDZ",
  "SK",
  "FK",
  "KCTZ",
  "CGCZ",
  "WWCZ",
]);

export const FORMAL_RPC_PARAM_ALLOWLIST = Object.freeze({
  "attachment.list_product_image_references": Object.freeze(["product_ids"]),
  "sales_order.get_sales_order": Object.freeze(["id"]),
  "purchase_order.get_purchase_order": Object.freeze(["id"]),
  "outsourcing_order.get_outsourcing_order": Object.freeze(["id"]),
  "inventory.create_inventory_operation": Object.freeze([
    "operation_no",
    "operation_type",
    "reason",
    "idempotency_key",
    "items",
  ]),
  "inventory.get_inventory_operation": Object.freeze(["id"]),
  "inventory.list_inventory_operations": Object.freeze([
    "operation_type",
    "status",
    "created_by",
    "limit",
    "offset",
  ]),
  "inventory.cancel_inventory_operation": Object.freeze([
    "id",
    "expected_version",
    "reason",
  ]),
  "purchase.create_purchase_rejection_disposition": Object.freeze([
    "disposition_no",
    "quality_inspection_id",
    "disposition_type",
    "quantity",
    "reason",
    "idempotency_key",
  ]),
  "purchase.post_purchase_rejection_disposition": Object.freeze([
    "id",
    "expected_version",
    "counted_quantity",
  ]),
  "purchase.cancel_purchase_rejection_disposition": Object.freeze([
    "id",
    "expected_version",
    "reason",
  ]),
  "purchase.list_purchase_rejection_dispositions": Object.freeze([
    "quality_inspection_id",
    "purchase_receipt_id",
    "status",
    "limit",
    "offset",
  ]),
  "production_wip.prepare_production_outsourcing_order": Object.freeze([
    "production_wip_batch_id",
    "expected_version",
    "supplier_id",
    "requirement_ids",
    "expected_return_date",
  ]),
  "inventory.list_inventory_balances": Object.freeze([
    "subject_type",
    "subject_id",
    "product_sku_id",
    "warehouse_id",
    "lot_id",
    "limit",
    "offset",
  ]),
  "production_order.create_production_order": Object.freeze([
    "order_no",
    "planned_start_at",
    "note",
    "items",
    "idempotency_key",
  ]),
  "production_order.release_production_order": Object.freeze([
    "production_order_id",
    "expected_version",
    "idempotency_key",
  ]),
  "production_order.get_production_order": Object.freeze([
    "production_order_id",
  ]),
  "operational_fact.create_production_material_issue_from_order": Object.freeze(
    [
      "customer_key",
      "fact_no",
      "production_order_id",
      "production_order_item_id",
      "production_order_material_requirement_id",
      "warehouse_id",
      "lot_id",
      "quantity",
      "idempotency_key",
      "note",
    ],
  ),
  "operational_fact.create_production_completion_from_order": Object.freeze([
    "customer_key",
    "fact_no",
    "production_order_id",
    "production_order_item_id",
    "production_wip_batch_id",
    "warehouse_id",
    "new_lot_no",
    "quantity",
    "idempotency_key",
    "note",
  ]),
  "operational_fact.create_production_rework_from_completion": Object.freeze([
    "customer_key",
    "fact_no",
    "source_completion_fact_id",
    "quantity",
    "idempotency_key",
    "reason",
  ]),
  "operational_fact.confirm_production_rework_handover": Object.freeze([
    "customer_key", "id", "expected_version", "warehouse_id", "lot_id", "counted_quantity",
  ]),
  "operational_fact.post_production_fact": Object.freeze([
    "customer_key",
    "id",
    "expected_version",
  ]),
  "production_wip.get_production_wip": Object.freeze(["production_order_id"]),
  "production_wip.list_warehouse_production_work": Object.freeze(["kind", "stage", "keyword", "limit", "offset"]),
  "production_wip.execute_production_wip_action": Object.freeze([
    "action",
    "production_order_id",
    "production_order_item_id",
    "production_wip_batch_id",
    "target_operation_id",
    "finished_goods_receipt_id",
    "expected_version",
    "idempotency_key",
    "execution_mode",
    "outsourcing_allocations",
    "splits",
    "quantity",
    "packaging_version_snapshot",
    "note",
  ]),
  "operational_fact.list_production_order_material_requirements": Object.freeze(
    ["customer_key", "production_order_id"],
  ),
  "operational_fact.submit_production_exception": Object.freeze([
    "customer_key",
    "decision_no",
    "decision_type",
    "production_order_id",
    "production_order_item_id",
    "production_material_requirement_id",
    "production_wip_batch_id",
    "quality_inspection_id",
    "target_operation_id",
    "target_supplier_id",
    "requested_quantity",
    "reason",
    "idempotency_key",
  ]),
  "operational_fact.list_production_exceptions": Object.freeze([
    "customer_key",
    "status",
    "execution_status",
    "decision_type",
    "production_order_id",
    "limit",
    "offset",
  ]),
  "customer_config.start_production_exception_approval_process": Object.freeze([
    "customer_key",
    "production_exception_id",
    "idempotency_key",
  ]),
  "customer_config.get_production_exception_approval_process": Object.freeze([
    "customer_key",
    "production_exception_id",
  ]),
  "operational_fact.create_outsourcing_material_issue_from_order":
    Object.freeze([
      "customer_key",
      "fact_no",
      "outsourcing_order_id",
      "outsourcing_order_item_id",
      "warehouse_id",
      "lot_id",
      "quantity",
      "idempotency_key",
      "note",
    ]),
  "operational_fact.create_outsourcing_return_receipt_from_order":
    Object.freeze([
      "customer_key",
      "fact_no",
      "outsourcing_order_id",
      "outsourcing_order_item_id",
      "warehouse_id",
      "new_lot_no",
      "quantity",
      "idempotency_key",
      "note",
    ]),
  "operational_fact.post_outsourcing_fact": Object.freeze([
    "customer_key",
    "id",
    "expected_version",
  ]),
  "quality.list_outsourcing_return_quality_inspections": Object.freeze([
    "customer_key",
    "fact_id",
    "limit",
    "offset",
  ]),
  "quality.list_production_stage_quality_inspections": Object.freeze([
    "customer_key",
    "production_wip_batch_id",
    "limit",
    "offset",
  ]),
  "quality.create_quality_inspection_from_outsourcing_return": Object.freeze([
    "customer_key",
    "fact_id",
    "inspection_no",
    "note",
  ]),
  "quality.create_finished_goods_quality_inspection_draft": Object.freeze([
    "customer_key",
    "inspection_no",
    "shipment_id",
    "finished_goods_lot_id",
    "product_id",
    "warehouse_id",
    "decision_note",
  ]),
  "quality.list_finished_goods_quality_inspections": Object.freeze([
    "shipment_id", "keyword", "limit", "offset",
  ]),
  "quality.get_quality_inspection": Object.freeze(["id"]),
  "quality.submit_quality_inspection": Object.freeze(["customer_key", "id"]),
  "quality.pass_quality_inspection": Object.freeze([
    "customer_key",
    "id",
    "result",
    "check_items",
    "defect_rate_operator",
    "defect_rate_percent",
    "decision_note",
  ]),
  "operational_fact.create_stock_reservation_from_sales_order": Object.freeze([
    "customer_key",
    "reservation_no",
    "sales_order_id",
    "sales_order_item_id",
    "warehouse_id",
    "lot_id",
    "quantity",
    "idempotency_key",
    "note",
  ]),
  "operational_fact.create_shipment_with_items": Object.freeze([
    "customer_key",
    "shipment_no",
    "planned_ship_at",
    "sales_order_id",
    "customer_id",
    "customer_snapshot",
    "idempotency_key",
    "note",
    "items",
  ]),
  "customer_config.start_finished_goods_delivery_process": Object.freeze([
    "customer_key",
    "shipment_id",
    "idempotency_key",
  ]),
  "workflow.list_tasks": Object.freeze([
    "task_group",
    "source_type",
    "source_id",
    "limit",
    "offset",
  ]),
  "workflow.complete_task_action": Object.freeze([
    "task_id",
    "expected_version",
    "idempotency_key",
    "action_key",
    "reason",
    "payload",
  ]),
  "workflow.get_task_process_context": Object.freeze(["task_id"]),
  "operational_fact.ship_shipment": Object.freeze(["customer_key", "id"]),
  "operational_fact.get_shipment": Object.freeze(["id"]),
  "operational_fact.list_production_facts": Object.freeze(["keyword", "limit", "offset"]),
  "operational_fact.list_outsourcing_facts": Object.freeze(["keyword", "limit", "offset"]),
  "operational_fact.list_stock_reservations": Object.freeze(["keyword", "limit", "offset"]),
  "operational_fact.list_shipments": Object.freeze(["keyword", "limit", "offset"]),
  "operational_fact.create_receivable_from_shipment": Object.freeze([
    "customer_key",
    "fact_no",
    "shipment_id",
    "idempotency_key",
    "note",
  ]),
  "operational_fact.list_finance_facts": Object.freeze([
    "keyword",
    "fact_type",
    "limit",
    "offset",
  ]),
  "operational_fact.create_invoice_from_shipment": Object.freeze([
    "customer_key",
    "fact_no",
    "shipment_id",
    "idempotency_key",
    "note",
    "invoice_category",
  ]),
  "operational_fact.create_payable_from_outsourcing_return": Object.freeze([
    "customer_key",
    "fact_no",
    "outsourcing_fact_id",
    "idempotency_key",
    "note",
  ]),
  "operational_fact.create_payable_from_purchase_receipt": Object.freeze([
    "customer_key",
    "fact_no",
    "purchase_receipt_id",
    "idempotency_key",
    "note",
  ]),
  "operational_fact.create_reconciliation_from_finance_fact": Object.freeze([
    "customer_key",
    "fact_no",
    "finance_fact_id",
    "idempotency_key",
    "note",
  ]),
  "operational_fact.post_finance_fact": Object.freeze([
    "customer_key",
    "id",
    "expected_version",
  ]),
});

const RAW_RPC_ENDPOINTS = new Set([
  "purchase.get_purchase_invoice_check",
  "purchase.save_purchase_invoice_check",
  "purchase_order.list_purchase_order_items",
  "sales_order.list_delivery_changes",
  "sales_order.request_delivery_change",
  "sales_order.confirm_delivery_change",
  "inventory.post_inventory_operation",
  "purchase.list_purchase_returns",
  "purchase.list_purchase_receipt_adjustments",
  "operational_fact.cancel_finance_fact",
]);

export function manualAcceptanceRPCParams(domain, method, params = {}) {
  if (domain !== "auth" && !/^(?:get_|list_|check_|explain_)/u.test(method)) {
    assertSeedBusinessValues(params, `${domain}.${method}`);
  }
  const key = `${domain}.${method}`;
  const formalParams = FORMAL_RPC_PARAM_ALLOWLIST[key];
  if (
    domain === "auth" ||
    domain === "workflow" ||
    domain === "production_order" ||
    RAW_RPC_ENDPOINTS.has(key) ||
    (formalParams && !formalParams.includes("customer_key"))
  ) {
    return { ...params };
  }
  return { customer_key: CUSTOMER_KEY, ...params };
}

export class SourceDrivenFactError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = "SourceDrivenFactError";
    this.exitCode = exitCode;
  }
}

function requiredText(value, name, max = 255) {
  const normalized = String(value ?? "").trim();
  if (!normalized || normalized.length > max) {
    throw new SourceDrivenFactError(`${name} must be 1-${max} characters`);
  }
  return normalized;
}

function positiveID(value, name) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new SourceDrivenFactError(`${name} must be a positive safe integer`);
  }
  return parsed;
}

function nonNegativeInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new SourceDrivenFactError(
      `${name} must be a non-negative safe integer`,
    );
  }
  return parsed;
}

function quantityUnits(value, name, { allowZero = false } = {}) {
  if (typeof value !== "string" || !POSITIVE_DECIMAL.test(value)) {
    throw new SourceDrivenFactError(
      `${name} must be a decimal string with at most ${DECIMAL_SCALE} places`,
    );
  }
  const [integer, fraction = ""] = value.split(".");
  const units =
    BigInt(integer) * DECIMAL_FACTOR +
    BigInt(fraction.padEnd(DECIMAL_SCALE, "0"));
  if (allowZero ? units < 0n : units <= 0n) {
    throw new SourceDrivenFactError(`${name} must be positive`);
  }
  return units;
}

function quantity(value, name) {
  quantityUnits(value, name);
  return value;
}

function formatQuantity(units) {
  const integer = units / DECIMAL_FACTOR;
  const fraction = String(units % DECIMAL_FACTOR)
    .padStart(DECIMAL_SCALE, "0")
    .replace(/0+$/u, "");
  return fraction ? `${integer}.${fraction}` : String(integer);
}

function multiplyQuantities(left, right, name) {
  const product =
    quantityUnits(left, `${name}.left`) * quantityUnits(right, `${name}.right`);
  if (product % DECIMAL_FACTOR !== 0n) {
    throw new SourceDrivenFactError(
      `${name} must be exactly representable with at most ${DECIMAL_SCALE} places`,
    );
  }
  return formatQuantity(product / DECIMAL_FACTOR);
}

function exactStatus(value, expected, name) {
  const normalized = requiredText(value, name, 32).toUpperCase();
  if (normalized !== expected) {
    throw new SourceDrivenFactError(`${name} must be ${expected}`);
  }
  return normalized;
}

function optionalProductSkuID(value, name) {
  if (value == null) return undefined;
  return positiveID(value, name);
}

function normalizeSubject(item, name) {
  const subjectType = requiredText(
    item?.subjectType,
    `${name}.subjectType`,
    16,
  ).toUpperCase();
  if (!new Set(["MATERIAL", "PRODUCT"]).has(subjectType)) {
    throw new SourceDrivenFactError(
      `${name}.subjectType must be MATERIAL or PRODUCT`,
    );
  }
  const productSkuId = optionalProductSkuID(
    item?.productSkuId,
    `${name}.productSkuId`,
  );
  if (subjectType === "MATERIAL" && productSkuId != null) {
    throw new SourceDrivenFactError(
      `${name}.productSkuId is forbidden for MATERIAL`,
    );
  }
  return {
    subjectType,
    subjectId: positiveID(item?.subjectId, `${name}.subjectId`),
    ...(productSkuId == null ? {} : { productSkuId }),
    unitId: positiveID(item?.unitId, `${name}.unitId`),
  };
}

function normalizeProduction(source) {
  const salesOrder = {
    id: positiveID(source?.salesOrder?.id, "production.salesOrder.id"),
    status: exactStatus(
      source?.salesOrder?.status,
      "ACTIVE",
      "production.salesOrder.status",
    ),
  };
  const item = {
    id: positiveID(source?.item?.id, "production.item.id"),
    productId: positiveID(source?.item?.productId, "production.item.productId"),
    productSkuId: optionalProductSkuID(
      source?.item?.productSkuId,
      "production.item.productSkuId",
    ),
    unitId: positiveID(source?.item?.unitId, "production.item.unitId"),
  };
  const bom = {
    id: positiveID(source?.bom?.id, "production.bom.id"),
    status: exactStatus(source?.bom?.status, "ACTIVE", "production.bom.status"),
  };
  const plannedQuantity = quantity(
    source?.plannedQuantity,
    "production.plannedQuantity",
  );
  if (source?.route == null) {
    throw new SourceDrivenFactError(
      "production requires the registered WIP route",
    );
  }
  const code = requiredText(
    source.route.code,
    "production.route.code",
    64,
  ).toUpperCase();
  if (code !== PRODUCTION_ROUTE_CODE) {
    throw new SourceDrivenFactError(
      `production.route.code must be ${PRODUCTION_ROUTE_CODE}`,
    );
  }
  if (typeof source.route.customerInspectionRequired !== "boolean") {
    throw new SourceDrivenFactError(
      "production.route.customerInspectionRequired must be boolean",
    );
  }
  const route = {
    code,
    customerInspectionRequired: source.route.customerInspectionRequired,
    packagingVersionSnapshot: requiredText(
      source.route.packagingVersionSnapshot,
      "production.route.packagingVersionSnapshot",
      128,
    ),
  };
  const completion = {
    warehouseId: positiveID(
      source?.completion?.warehouseId,
      "production.completion.warehouseId",
    ),
    newLotNo: requiredText(
      source?.completion?.newLotNo,
      "production.completion.newLotNo",
      64,
    ),
    quantity: quantity(
      source?.completion?.quantity,
      "production.completion.quantity",
    ),
  };
  if (source.completion.checkpoint !== undefined) {
    const checkpoint = source.completion.checkpoint;
    if (!["pending-return", "draft-receipt", "pending-inspection", "pending-packaging"].includes(checkpoint) || source.rework) {
      throw new SourceDrivenFactError("production completion checkpoint is invalid for this route");
    }
    completion.checkpoint = checkpoint;
  }
  if (source.completion.handworkRemainder !== undefined) {
    const remainder = quantity(source.completion.handworkRemainder, "handwork remainder");
    if (source.rework || completion.checkpoint || remainder === completion.quantity ||
        quantityUnits(remainder, "remainder") + quantityUnits(completion.quantity, "output") !==
          quantityUnits(plannedQuantity, "plan")) {
      throw new SourceDrivenFactError("handwork split does not conserve the planned quantity");
    }
    completion.handworkRemainder = remainder;
  } else if (
    quantityUnits(completion.quantity, "production.completion.quantity") !==
    quantityUnits(plannedQuantity, "production.plannedQuantity")
  ) {
    throw new SourceDrivenFactError(
      "production completion quantity must equal planned quantity",
    );
  }
  if (
    !Array.isArray(source?.materialIssues) ||
    source.materialIssues.length < 1
  ) {
    throw new SourceDrivenFactError(
      "production.materialIssues must contain source BOM material budgets",
    );
  }
  const materialIssues = source.materialIssues.map((record, index) => {
    return {
      materialId: positiveID(
        record?.materialId,
        `production.materialIssues[${index}].materialId`,
      ),
      unitId: positiveID(
        record?.unitId,
        `production.materialIssues[${index}].unitId`,
      ),
      warehouseId: positiveID(
        record?.warehouseId,
        `production.materialIssues[${index}].warehouseId`,
      ),
      lotId: positiveID(
        record?.lotId,
        `production.materialIssues[${index}].lotId`,
      ),
      quantity: quantity(
        record?.quantity,
        `production.materialIssues[${index}].quantity`,
      ),
    };
  });
  const materialKeys = materialIssues.map(
    (record) => `${record.materialId}:${record.unitId}`,
  );
  if (new Set(materialKeys).size !== materialKeys.length) {
    throw new SourceDrivenFactError(
      "production.materialIssues must be unique by materialId and unitId",
    );
  }
  const fabricBudgets = materialIssues.filter(
    (record) =>
      record.materialId ===
        Number(source.fabricOutsourcing?.item?.materialId) &&
      record.unitId === Number(source.fabricOutsourcing?.item?.unitId),
  );
  if (fabricBudgets.length !== 1 || source?.fabricOutsourcing == null) {
    throw new SourceDrivenFactError(
      "routed production requires one explicitly selected fabric material outsourcing source",
    );
  }
  const fabricBudget = fabricBudgets[0];
  const fabricOutsourcing = {
    order: {
      id: positiveID(
        source.fabricOutsourcing?.order?.id,
        "production.fabricOutsourcing.order.id",
      ),
      status: exactStatus(
        source.fabricOutsourcing?.order?.status,
        "CONFIRMED",
        "production.fabricOutsourcing.order.status",
      ),
    },
    item: {
      id: positiveID(
        source.fabricOutsourcing?.item?.id,
        "production.fabricOutsourcing.item.id",
      ),
      materialId: positiveID(
        source.fabricOutsourcing?.item?.materialId,
        "production.fabricOutsourcing.item.materialId",
      ),
      unitId: positiveID(
        source.fabricOutsourcing?.item?.unitId,
        "production.fabricOutsourcing.item.unitId",
      ),
      quantity: quantity(
        source.fabricOutsourcing?.item?.quantity,
        "production.fabricOutsourcing.item.quantity",
      ),
    },
    warehouseId: positiveID(
      source.fabricOutsourcing?.warehouseId,
      "production.fabricOutsourcing.warehouseId",
    ),
    lotId: positiveID(
      source.fabricOutsourcing?.lotId,
      "production.fabricOutsourcing.lotId",
    ),
    quantity: quantity(
      source.fabricOutsourcing?.quantity,
      "production.fabricOutsourcing.quantity",
    ),
  };
  if (
    fabricOutsourcing.item.materialId !== fabricBudget.materialId ||
    fabricOutsourcing.item.unitId !== fabricBudget.unitId ||
    fabricOutsourcing.warehouseId !== fabricBudget.warehouseId ||
    fabricOutsourcing.lotId !== fabricBudget.lotId ||
    quantityUnits(
      fabricOutsourcing.item.quantity,
      "production.fabricOutsourcing.item.quantity",
    ) !== quantityUnits(fabricBudget.quantity, "production fabric budget") ||
    quantityUnits(
      fabricOutsourcing.quantity,
      "production.fabricOutsourcing.quantity",
    ) !== quantityUnits(fabricBudget.quantity, "production fabric budget")
  ) {
    throw new SourceDrivenFactError(
      "production fabric outsourcing source does not match its BOM material budget and stock grain",
    );
  }
  const directMaterialIssues = materialIssues.filter(
    (record) =>
      record.materialId !== fabricOutsourcing.item.materialId ||
      record.unitId !== fabricOutsourcing.item.unitId,
  );
  let rework;
  if (source?.rework != null) {
    rework = {
      quantity: quantity(source.rework.quantity, "production.rework.quantity"),
      reason: requiredText(
        source.rework.reason,
        "production.rework.reason",
        255,
      ),
    };
    if (
      quantityUnits(rework.quantity, "production.rework.quantity") >
      quantityUnits(completion.quantity, "production.completion.quantity")
    ) {
      throw new SourceDrivenFactError(
        "production rework quantity exceeds completion quantity",
      );
    }
  }
  return {
    salesOrder,
    item,
    bom,
    plannedQuantity,
    route,
    completion,
    materialIssues,
    directMaterialIssues,
    fabricOutsourcing,
    ...(rework ? { rework } : {}),
  };
}

function normalizeOutsourcing(source) {
  const normalizeLeg = (leg, name, expectedSubjectType) => {
    const item = {
      id: positiveID(leg?.item?.id, `outsourcing.${name}.item.id`),
      ...normalizeSubject(leg?.item, `outsourcing.${name}.item`),
    };
    if (item.subjectType !== expectedSubjectType) {
      throw new SourceDrivenFactError(
        `outsourcing.${name}.item.subjectType must be ${expectedSubjectType}`,
      );
    }
    return {
      order: {
        id: positiveID(leg?.order?.id, `outsourcing.${name}.order.id`),
        status: exactStatus(
          leg?.order?.status,
          "CONFIRMED",
          `outsourcing.${name}.order.status`,
        ),
      },
      item,
    };
  };
  const issue = normalizeLeg(source?.issue, "issue", "MATERIAL");
  const returned = normalizeLeg(source?.return, "return", "PRODUCT");
  if (issue.order.id !== returned.order.id) {
    throw new SourceDrivenFactError(
      "outsourcing issue and return must use different lines from the same confirmed order",
    );
  }
  return {
    issue: {
      ...issue,
      warehouseId: positiveID(
        source?.issue?.warehouseId,
        "outsourcing.issue.warehouseId",
      ),
      lotId: positiveID(source?.issue?.lotId, "outsourcing.issue.lotId"),
      quantity: quantity(source?.issue?.quantity, "outsourcing.issue.quantity"),
    },
    return: {
      ...returned,
      warehouseId: positiveID(
        source?.return?.warehouseId,
        "outsourcing.return.warehouseId",
      ),
      newLotNo: requiredText(
        source?.return?.newLotNo,
        "outsourcing.return.newLotNo",
        64,
      ),
      quantity: quantity(
        source?.return?.quantity,
        "outsourcing.return.quantity",
      ),
    },
  };
}

function normalizeSales(source) {
  const item = {
    id: positiveID(source?.item?.id, "sales.item.id"),
    productId: positiveID(source?.item?.productId, "sales.item.productId"),
    productSkuId: optionalProductSkuID(
      source?.item?.productSkuId,
      "sales.item.productSkuId",
    ),
    unitId: positiveID(source?.item?.unitId, "sales.item.unitId"),
    unitPrice: quantity(source?.item?.unitPrice, "sales.item.unitPrice"),
  };
  const inventory = {
    warehouseId: positiveID(
      source?.inventory?.warehouseId,
      "sales.inventory.warehouseId",
    ),
    lotId: positiveID(source?.inventory?.lotId, "sales.inventory.lotId"),
    quantity: quantity(source?.inventory?.quantity, "sales.inventory.quantity"),
  };
  return {
    order: {
      id: positiveID(source?.order?.id, "sales.order.id"),
      status: exactStatus(
        source?.order?.status,
        "ACTIVE",
        "sales.order.status",
      ),
      customerId: positiveID(
        source?.order?.customerId,
        "sales.order.customerId",
      ),
      customerSnapshot: requiredText(
        source?.order?.customerSnapshot,
        "sales.order.customerSnapshot",
        255,
      ),
      paymentTermDays: nonNegativeInteger(
        source?.order?.paymentTermDays,
        "sales.order.paymentTermDays",
      ),
    },
    item,
    inventory,
  };
}

function normalizePurchase(source) {
  return {
    receipt: {
      id: positiveID(source?.receipt?.id, "purchase.receipt.id"),
      status: exactStatus(
        source?.receipt?.status,
        "POSTED",
        "purchase.receipt.status",
      ),
    },
  };
}

function phase(source, normalize, missingReason, { optional = false } = {}) {
  if (source == null) {
    return {
      status: optional ? "unsupported" : "blocked",
      reason: missingReason,
    };
  }
  try {
    return { status: "planned", source: normalize(source) };
  } catch (error) {
    if (!(error instanceof SourceDrivenFactError)) throw error;
    return { status: "blocked", reason: error.message };
  }
}

function stableHash(...values) {
  return createHash("sha256")
    .update(values.map((value) => String(value)).join("\u001f"))
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
}

export function manualAcceptanceBusinessNo({ dataVersion, code, sequence }) {
  const version = requiredText(dataVersion, "dataVersion", 48);
  const match = version.match(BUSINESS_DATA_VERSION_PATTERN);
  if (!match) {
    throw new SourceDrivenFactError(
      "dataVersion must use YYYY.MM.DD-vN before a visible business number is generated",
    );
  }
  const normalizedCode = requiredText(
    code,
    "business number code",
    8,
  ).toUpperCase();
  if (!BUSINESS_NO_CODES.has(normalizedCode)) {
    throw new SourceDrivenFactError(
      `business number code ${normalizedCode} is not registered`,
    );
  }
  const normalizedSequence = String(sequence ?? "").trim();
  if (
    !/^\d{1,6}$/u.test(normalizedSequence) ||
    Number(normalizedSequence) <= 0
  ) {
    throw new SourceDrivenFactError(
      "business number sequence must be a positive 1-6 digit value",
    );
  }
  const [, year, month, day, revision] = match;
  const versionToken = `${year.slice(-2)}${month}${day}V${revision}`;
  return `TEST-YS-${versionToken}-${normalizedCode}${normalizedSequence.padStart(3, "0")}`;
}

function operationBusinessCode(label) {
  const materialIssue = label.match(/^production-issue-(\d{1,2})$/u);
  if (materialIssue) {
    return { code: "LL", line: materialIssue[1].padStart(2, "0") };
  }
  if (label === "production-fabric-outsourcing-issue") {
    return { code: "WWFL", line: "99" };
  }
  const codeByLabel = {
    "production-order": "SC",
    "production-release": "XF",
    "production-completion": "WG",
    "production-rework": "FG",
    "outsourcing-issue": "WWFL",
    "outsourcing-return": "WWHG",
    "outsourcing-quality": "WWZJ",
    "outsourcing-payable": "WWYF",
    "outsourcing-reconciliation": "WWDZ",
    "sales-reservation": "BL",
    "sales-shipment": "CK",
    "sales-quality": "CKZJ",
    "sales-receivable": "YS",
    "sales-receivable-reconciliation": "YSDZ",
    "sales-invoice": "FP",
    "sales-invoice-reconciliation": "FPDZ",
    "purchase-payable": "CGYF",
    "purchase-reconciliation": "CGDZ",
  };
  const code = codeByLabel[label];
  if (!code) {
    throw new SourceDrivenFactError(
      `operation label ${label} has no registered visible business number`,
    );
  }
  return { code, line: "" };
}

function operationInstanceSequence(instanceKey) {
  const normalized = requiredText(instanceKey || "PRIMARY", "instanceKey", 48);
  if (normalized === "PRIMARY") return "001";
  const trailing = normalized.match(/(?:^|-)(\d{1,3})$/u)?.[1];
  if (trailing && Number(trailing) > 0) return trailing.padStart(3, "0");
  const derived =
    (Number.parseInt(stableHash(normalized).slice(0, 8), 16) % 999) + 1;
  return String(derived).padStart(3, "0");
}

function operationIdentity(planIdentity, label, ...sourceIDs) {
  const hash = stableHash(
    planIdentity.datasetKey,
    planIdentity.dataVersion,
    planIdentity.runId,
    planIdentity.instanceKey || "PRIMARY",
    label,
    ...sourceIDs,
  );
  const { code, line } = operationBusinessCode(label);
  const sequence = `${operationInstanceSequence(planIdentity.instanceKey)}${line}`;
  return Object.freeze({
    businessNo: manualAcceptanceBusinessNo({
      dataVersion: planIdentity.dataVersion,
      code,
      sequence,
    }),
    idempotencyKey:
      `manual-acceptance:${planIdentity.dataVersion}:${label}:${hash}`.slice(
        0,
        128,
      ),
  });
}

function buildIdentities(identity, phases) {
  const result = {};
  if (phases.production.status === "planned") {
    const source = phases.production.source;
    result.production = {
      order: operationIdentity(identity, "production-order", source.item.id),
      release: operationIdentity(
        identity,
        "production-release",
        source.item.id,
      ),
      materialIssues: source.directMaterialIssues.map((record, index) =>
        operationIdentity(
          identity,
          `production-issue-${index + 1}`,
          source.item.id,
          record.materialId,
          record.lotId,
        ),
      ),
      ...(source.fabricOutsourcing
        ? {
            fabricIssue: operationIdentity(
              identity,
              "production-fabric-outsourcing-issue",
              source.item.id,
              source.fabricOutsourcing.item.id,
              source.fabricOutsourcing.lotId,
            ),
          }
        : {}),
      completion: operationIdentity(
        identity,
        "production-completion",
        source.item.id,
      ),
      ...(source.rework
        ? {
            rework: operationIdentity(
              identity,
              "production-rework",
              source.item.id,
            ),
          }
        : {}),
    };
  }
  if (phases.outsourcing.status === "planned") {
    const source = phases.outsourcing.source;
    const sourceLines = [source.issue.item.id, source.return.item.id];
    result.outsourcing = {
      issue: operationIdentity(identity, "outsourcing-issue", ...sourceLines),
      return: operationIdentity(identity, "outsourcing-return", ...sourceLines),
      quality: operationIdentity(
        identity,
        "outsourcing-quality",
        ...sourceLines,
      ),
      payable: operationIdentity(
        identity,
        "outsourcing-payable",
        ...sourceLines,
      ),
      reconciliation: operationIdentity(
        identity,
        "outsourcing-reconciliation",
        ...sourceLines,
      ),
    };
  }
  if (phases.sales.status === "planned") {
    const source = phases.sales.source;
    result.sales = {
      reservation: operationIdentity(
        identity,
        "sales-reservation",
        source.item.id,
      ),
      shipment: operationIdentity(identity, "sales-shipment", source.item.id),
      quality: operationIdentity(identity, "sales-quality", source.item.id),
      receivable: operationIdentity(
        identity,
        "sales-receivable",
        source.item.id,
      ),
      receivableReconciliation: operationIdentity(
        identity,
        "sales-receivable-reconciliation",
        source.item.id,
      ),
      invoice: operationIdentity(identity, "sales-invoice", source.item.id),
      invoiceReconciliation: operationIdentity(
        identity,
        "sales-invoice-reconciliation",
        source.item.id,
      ),
    };
  }
  if (phases.purchase.status === "planned") {
    const source = phases.purchase.source;
    result.purchase = {
      payable: operationIdentity(
        identity,
        "purchase-payable",
        source.receipt.id,
      ),
      reconciliation: operationIdentity(
        identity,
        "purchase-reconciliation",
        source.receipt.id,
      ),
    };
  }
  return Object.freeze(result);
}

function validateSourceReport(report) {
  if (!report || report.mode !== "apply") {
    throw new SourceDrivenFactError(
      "source report must be a successful source-data apply report",
    );
  }
  if (report.simulatedOnly !== true || report.realCustomerImport !== false) {
    throw new SourceDrivenFactError(
      "source report must remain simulatedOnly and realCustomerImport=false",
    );
  }
  if (report.datasetKey !== MANUAL_ACCEPTANCE_DATASET_KEY) {
    throw new SourceDrivenFactError(
      `source report datasetKey must be ${MANUAL_ACCEPTANCE_DATASET_KEY}`,
    );
  }
  requiredText(report.dataVersion, "source report dataVersion", 64);
  requiredText(report.runId, "source report runId", 64);
  const policy = resolveManualAcceptanceTarget({
    backendURL: report.backendURL,
    target: report.target,
    datasetKey: report.datasetKey,
    dataVersion: report.dataVersion,
    runId: report.runId,
    databaseName: report.databaseName,
  });
  return { report, policy };
}

function normalizeInstanceKey(value = "PRIMARY") {
  const instanceKey = requiredText(value, "instanceKey", 48).toUpperCase();
  if (!INSTANCE_KEY_PATTERN.test(instanceKey)) {
    throw new SourceDrivenFactError(
      "instanceKey must use 1-48 uppercase letters, digits, underscore, or hyphen",
    );
  }
  return instanceKey;
}

function normalizeEnabledPhases(value) {
  if (value == null) return [...PHASES];
  if (!Array.isArray(value) || value.length === 0) {
    throw new SourceDrivenFactError("enabledPhases must be a non-empty array");
  }
  const normalized = value.map((item) =>
    requiredText(item, "enabledPhases item", 32).toLowerCase(),
  );
  if (
    new Set(normalized).size !== normalized.length ||
    normalized.some((item) => !PHASES.includes(item))
  ) {
    throw new SourceDrivenFactError(
      `enabledPhases must contain unique values from ${PHASES.join(", ")}`,
    );
  }
  return normalized;
}

export function sourceDrivenFactConfirmation(plan) {
  if (!plan || plan.mode !== "plan") {
    throw new SourceDrivenFactError("a source-driven Fact plan is required");
  }
  return [
    "APPLY_SOURCE_DRIVEN_FACT_DATA",
    requiredText(plan.target, "plan.target", 64),
    requiredText(plan.dataVersion, "plan.dataVersion", 64),
    requiredText(plan.runId, "plan.runId", 64),
    normalizeInstanceKey(plan.instanceKey),
    [...(plan.enabledPhases || [])].join("+"),
  ].join(":");
}

export const SOURCE_DRIVEN_FACT_CONFIRMATION = `APPLY_SOURCE_DRIVEN_FACT_DATA:local-dev:${SOURCE_DRIVEN_FACT_DATA_VERSION}:${SOURCE_DRIVEN_FACT_RUN_ID}:PRIMARY:production+outsourcing+sales+purchase`;

export function buildSourceDrivenFactPlan(sourceReport, options = {}) {
  const { report, policy } = validateSourceReport(sourceReport);
  const sourceFacts = report.referenceRecords?.[SOURCE_FACTS_KEY];
  const instanceKey = normalizeInstanceKey(options.instanceKey);
  const enabledPhases = normalizeEnabledPhases(options.enabledPhases);
  const identityMismatch =
    sourceFacts != null &&
    (sourceFacts.datasetKey !== report.datasetKey ||
      sourceFacts.dataVersion !== report.dataVersion ||
      sourceFacts.runId !== report.runId);
  const facts = identityMismatch ? undefined : sourceFacts;
  const missingIdentityReason = identityMismatch
    ? "referenceRecords.sourceDrivenFacts identity does not match the source report"
    : "referenceRecords.sourceDrivenFacts is missing";
  const plannedSource = (name) =>
    options[name] === undefined ? facts?.[name] : options[name];
  const phaseReadiness = (name) => facts?.phaseReadiness?.[name];
  const sourceCandidate = (name) => facts?.sourceCandidates?.[name];
  const plannedPhase = (name, normalize, missingReason, phaseOptions) => {
    const readiness = Object.prototype.hasOwnProperty.call(options, name)
      ? undefined
      : phaseReadiness(name);
    if (
      readiness &&
      readiness.status !== "planned" &&
      readiness.status !== "ready"
    ) {
      const status =
        readiness.status === "unsupported" ? "unsupported" : "blocked";
      return {
        status,
        reason: requiredText(
          readiness.reason,
          `sourceDrivenFacts.phaseReadiness.${name}.reason`,
        ),
        ...(sourceCandidate(name)
          ? { sourceCandidate: structuredClone(sourceCandidate(name)) }
          : {}),
      };
    }
    return phase(plannedSource(name), normalize, missingReason, phaseOptions);
  };
  const phases = {
    production: plannedPhase(
      "production",
      normalizeProduction,
      facts ? "sourceDrivenFacts.production is missing" : missingIdentityReason,
    ),
    outsourcing: plannedPhase(
      "outsourcing",
      normalizeOutsourcing,
      facts
        ? "sourceDrivenFacts.outsourcing is missing"
        : missingIdentityReason,
    ),
    sales: plannedPhase(
      "sales",
      normalizeSales,
      facts ? "sourceDrivenFacts.sales is missing" : missingIdentityReason,
    ),
    purchase: plannedPhase(
      "purchase",
      normalizePurchase,
      "no posted purchase receipt source; outsourcing-return payable remains the required payable path",
      { optional: true },
    ),
  };
  for (const name of PHASES) {
    if (!enabledPhases.includes(name)) {
      phases[name] = {
        status: "disabled",
        reason: "phase is not enabled for this atomic apply",
      };
    }
  }
  const blocked = Object.entries(phases)
    .filter(
      ([name, value]) =>
        value.status === "blocked" && enabledPhases.includes(name),
    )
    .map(([name, value]) => ({ phase: name, reason: value.reason }));
  const identity = Object.freeze({
    datasetKey: report.datasetKey,
    dataVersion: report.dataVersion,
    runId: report.runId,
    instanceKey,
  });
  return Object.freeze({
    mode: "plan",
    writes: false,
    applySupported: true,
    simulatedOnly: true,
    realCustomerImport: false,
    directSQL: false,
    retiredGenericFactWriter: false,
    customerKey: CUSTOMER_KEY,
    ...identity,
    anchorDate: report.anchorDate || MANUAL_ACCEPTANCE_CORE_CONTRACT.anchorDateUtc.slice(0, 10),
    enabledPhases: Object.freeze([...enabledPhases]),
    lifecycleProfile:
      options.lifecycleProfile == null
        ? "posted"
        : requiredText(options.lifecycleProfile, "lifecycleProfile", 32),
    target: policy.target,
    backendURL: policy.backendURL,
    databaseName: policy.databaseName,
    phases,
    identities: buildIdentities(identity, phases),
    blocked,
    readyForPreflight:
      blocked.length === 0 &&
      enabledPhases.every(
        (name) =>
          phases[name].status === "planned" ||
          (name === "purchase" && phases[name].status === "unsupported"),
      ),
  });
}

function inventoryBudgetKey(record) {
  return [
    record.subjectType,
    record.subjectId,
    record.productSkuId || 0,
    record.warehouseId,
    record.lotId,
    record.unitId,
  ].join(":");
}

async function exactInventoryOperation(rpc, list, numberField, identity) {
  const { [list]: rows, total } = await invoke(rpc, "operational_fact", `list_${list}`, {
    keyword: identity.businessNo,
    limit: 100,
    offset: 0,
  });
  if (!Array.isArray(rows) || !Number.isSafeInteger(total) || total !== rows.length) {
    throw new SourceDrivenFactError(`${identity.businessNo} inventory readback is incomplete`);
  }
  const matches = rows.filter((row) => row[numberField] === identity.businessNo);
  if (matches.length > 1 || (matches.length === 1 &&
      (!Number.isSafeInteger(matches[0].id) || matches[0].id <= 0 ||
        matches[0].idempotency_key !== identity.idempotencyKey))) {
    throw new SourceDrivenFactError(`${identity.businessNo} inventory operation identity conflicts`);
  }
  return matches[0] ?? null;
}

function assertStockGrain(row, expected, label) {
  for (const [field, value] of Object.entries(expected)) {
    const actual = row?.[field];
    const matches = field === "quantity"
      ? quantityUnits(actual, `${label}.quantity`) === quantityUnits(value, `${label}.quantity`)
      : (actual ?? null) === (value ?? null);
    if (!matches) throw new SourceDrivenFactError(`${label} inventory readback conflicts on ${field}`);
  }
}

function salesInventoryGrain(source) {
  return {
    sales_order_item_id: source.item.id,
    product_id: source.item.productId,
    product_sku_id: source.item.productSkuId ?? null,
    warehouse_id: source.inventory.warehouseId,
    unit_id: source.item.unitId,
    lot_id: source.inventory.lotId,
    quantity: source.inventory.quantity,
  };
}

function verifySalesInventory(source, reservation, shipment) {
  const grain = salesInventoryGrain(source);
  assertStockGrain(reservation, { sales_order_id: source.order.id, ...grain }, "reservation");
  if (shipment) {
    assertStockGrain(shipment, {
      sales_order_id: source.order.id,
      customer_id: source.order.customerId,
    }, "shipment");
    if (shipment.items?.length !== 1) {
      throw new SourceDrivenFactError("shipment must contain one exact source line");
    }
    assertStockGrain(shipment.items[0], grain, "shipment line");
  }
  if (reservation.status === "ACTIVE" && (!shipment || shipment.status === "DRAFT")) return;
  if (reservation.status === "CONSUMED" && shipment?.status === "SHIPPED") return;
  throw new SourceDrivenFactError("reservation and shipment lifecycle readbacks conflict");
}

async function hasPostedMaterialIssue(rpc, identity, list, grain, verifySource) {
  const issue = await exactInventoryOperation(rpc, list, "fact_no", identity);
  if (!issue) return false;
  assertStockGrain(issue, { fact_type: "MATERIAL_ISSUE", ...grain }, identity.businessNo);
  await verifySource?.(issue);
  if (!["DRAFT", "POSTED"].includes(issue.status)) {
    throw new SourceDrivenFactError(`${identity.businessNo} has an incompatible inventory status`);
  }
  return issue.status === "POSTED";
}

async function aggregateInventoryBudgets(plan, rpc) {
  const budgets = [];
  if (plan.phases.production.status === "planned") {
    const { source } = plan.phases.production;
    const identity = plan.identities.production;
    let production;
    for (const record of source.materialIssues) {
      const budget = {
        phase: "production",
        subjectType: "MATERIAL",
        subjectId: record.materialId,
        warehouseId: record.warehouseId,
        lotId: record.lotId,
        unitId: record.unitId,
        quantity: record.quantity,
      };
      const grain = {
        subject_type: "MATERIAL",
        subject_id: budget.subjectId,
        warehouse_id: budget.warehouseId,
        lot_id: budget.lotId,
        unit_id: budget.unitId,
        quantity: budget.quantity,
      };
      const index = source.directMaterialIssues.indexOf(record);
      const posted = index < 0
        ? await hasPostedMaterialIssue(rpc, identity.fabricIssue, "outsourcing_facts", {
          ...grain,
          source_type: "OUTSOURCING_ORDER",
          source_id: source.fabricOutsourcing.order.id,
          source_line_id: source.fabricOutsourcing.item.id,
        })
        : await hasPostedMaterialIssue(rpc, identity.materialIssues[index], "production_facts", {
          ...grain,
          source_type: "PRODUCTION_ORDER",
        }, async (issue) => {
          const orderID = positiveID(issue.source_id, "production issue source_id");
          production ??= await invoke(rpc, "production_order", "get_production_order", { production_order_id: orderID });
          assertStockGrain(production.production_order, {
            id: orderID, order_no: identity.order.businessNo, status: "RELEASED",
          }, identity.order.businessNo);
          const { item, requirements } = matchProductionRequirements(production, source);
          const link = requirements.find((entry) =>
            entry.budget.materialId === budget.subjectId && entry.budget.unitId === budget.unitId);
          assertStockGrain(issue, {
            source_id: orderID,
            source_line_id: link.requirement.id,
            production_order_id: null,
            production_order_item_id: null,
          }, identity.materialIssues[index].businessNo);
          assertStockGrain(link.requirement, {
            production_order_id: orderID,
            production_order_item_id: item.id,
          }, identity.materialIssues[index].businessNo);
        });
      if (!posted) budgets.push(budget);
    }
  }
  if (plan.phases.outsourcing.status === "planned") {
    const source = plan.phases.outsourcing.source;
    const posted = await hasPostedMaterialIssue(rpc, plan.identities.outsourcing.issue, "outsourcing_facts", {
      subject_type: source.issue.item.subjectType,
      subject_id: source.issue.item.subjectId,
      product_sku_id: source.issue.item.productSkuId ?? null,
      warehouse_id: source.issue.warehouseId,
      lot_id: source.issue.lotId,
      unit_id: source.issue.item.unitId,
      quantity: source.issue.quantity,
      source_type: "OUTSOURCING_ORDER",
      source_id: source.issue.order.id,
      source_line_id: source.issue.item.id,
    });
    if (!posted) budgets.push({
      phase: "outsourcing",
      subjectType: source.issue.item.subjectType,
      subjectId: source.issue.item.subjectId,
      ...(source.issue.item.productSkuId == null
        ? {}
        : { productSkuId: source.issue.item.productSkuId }),
      warehouseId: source.issue.warehouseId,
      lotId: source.issue.lotId,
      unitId: source.issue.item.unitId,
      quantity: source.issue.quantity,
    });
  }
  if (plan.phases.sales.status === "planned") {
    const source = plan.phases.sales.source;
    const identity = plan.identities.sales;
    const reservation = await exactInventoryOperation(rpc, "stock_reservations", "reservation_no", identity.reservation);
    if (reservation) {
      const shipment = reservation.status === "CONSUMED"
        ? await exactInventoryOperation(rpc, "shipments", "shipment_no", identity.shipment)
        : null;
      verifySalesInventory(source, reservation, shipment);
    } else budgets.push({
      phase: "sales",
      subjectType: "PRODUCT",
      subjectId: source.item.productId,
      ...(source.item.productSkuId == null
        ? {}
        : { productSkuId: source.item.productSkuId }),
      warehouseId: source.inventory.warehouseId,
      lotId: source.inventory.lotId,
      unitId: source.item.unitId,
      quantity: source.inventory.quantity,
    });
  }
  const aggregated = new Map();
  for (const budget of budgets) {
    const key = inventoryBudgetKey(budget);
    const current = aggregated.get(key);
    const requiredUnits =
      (current?.requiredUnits || 0n) +
      quantityUnits(budget.quantity, `${budget.phase}.inventory.quantity`);
    aggregated.set(key, {
      ...budget,
      phases: [...(current?.phases || []), budget.phase],
      requiredUnits,
    });
  }
  return [...aggregated.values()].map(({ requiredUnits, ...budget }) => ({
    ...budget,
    requiredQuantity: formatQuantity(requiredUnits),
  }));
}

function assertAllowedParams(domain, method, params) {
  const key = `${domain}.${method}`;
  const allowed = FORMAL_RPC_PARAM_ALLOWLIST[key];
  if (!allowed) {
    throw new SourceDrivenFactError(
      `method is not formally allowlisted: ${key}`,
    );
  }
  const unexpected = Object.keys(params).filter(
    (param) => !allowed.includes(param),
  );
  if (unexpected.length > 0) {
    throw new SourceDrivenFactError(
      `${key} received non-allowlisted params: ${unexpected.join(", ")}`,
    );
  }
}

async function invoke(rpc, domain, method, params, actor) {
  if (typeof rpc !== "function") {
    throw new SourceDrivenFactError("rpc dependency is required");
  }
  assertAllowedParams(domain, method, params);
  const raw = await rpc({
    domain,
    method,
    params,
    ...(actor ? { actor } : {}),
  });
  const envelope = raw?.result ?? raw;
  if (
    envelope &&
    Object.hasOwn(envelope, "code") &&
    Number(envelope.code) !== 0
  ) {
    throw new SourceDrivenFactError(
      `${domain}.${method} code=${envelope.code} message=${envelope.message || "unknown"}`,
    );
  }
  return envelope?.data ?? envelope ?? {};
}

function exactInventoryRows(data, budget) {
  const rows = Array.isArray(data?.inventory_balances)
    ? data.inventory_balances
    : [];
  return rows.filter(
    (row) =>
      row?.subject_type === budget.subjectType &&
      Number(row?.subject_id) === budget.subjectId &&
      Number(row?.product_sku_id || 0) === (budget.productSkuId || 0) &&
      Number(row?.warehouse_id) === budget.warehouseId &&
      Number(row?.lot_id || 0) === budget.lotId &&
      Number(row?.unit_id) === budget.unitId,
  );
}

export async function preflightSourceDrivenFactPlan(plan, { rpc } = {}) {
  if (!plan?.readyForPreflight) {
    return {
      ok: false,
      writes: false,
      blocked: plan?.blocked || [
        { phase: "plan", reason: "plan is not ready for preflight" },
      ],
      inventory: [],
    };
  }
  const inventory = [];
  for (const budget of await aggregateInventoryBudgets(plan, rpc)) {
    const params = {
      subject_type: budget.subjectType,
      subject_id: budget.subjectId,
      ...(budget.productSkuId == null
        ? {}
        : { product_sku_id: budget.productSkuId }),
      warehouse_id: budget.warehouseId,
      lot_id: budget.lotId,
      limit: 2,
      offset: 0,
    };
    const data = await invoke(
      rpc,
      "inventory",
      "list_inventory_balances",
      params,
    );
    const matches = exactInventoryRows(data, budget);
    if (matches.length !== 1) {
      inventory.push({
        ...budget,
        ok: false,
        reason: `expected one exact inventory balance, got ${matches.length}`,
      });
      continue;
    }
    const availableUnits = quantityUnits(
      String(matches[0].available_quantity ?? ""),
      "inventory.available_quantity",
      { allowZero: true },
    );
    const requiredUnits = quantityUnits(
      budget.requiredQuantity,
      "inventory.required_quantity",
    );
    inventory.push({
      ...budget,
      availableQuantity: formatQuantity(availableUnits),
      ok: availableUnits >= requiredUnits,
      ...(availableUnits >= requiredUnits
        ? {}
        : {
            reason: "available inventory is below the aggregated write budget",
          }),
    });
  }
  return {
    ok: inventory.every((item) => item.ok),
    writes: false,
    blocked: inventory
      .filter((item) => !item.ok)
      .map((item) => ({ phase: item.phases.join("+"), reason: item.reason })),
    inventory,
  };
}

function customerParams(params = {}) {
  return { customer_key: CUSTOMER_KEY, ...params };
}

function requireResult(data, key, status, operation) {
  const item = data?.[key];
  if (!item || positiveID(item.id, `${operation}.${key}.id`) <= 0) {
    throw new SourceDrivenFactError(`${operation} response missing ${key}`);
  }
  if (status && String(item.status || "").toUpperCase() !== status) {
    throw new SourceDrivenFactError(
      `${operation} expected ${status}, got ${item.status || "missing"}`,
    );
  }
  return item;
}

function processNodes(data, operation) {
  if (!Array.isArray(data?.nodes) || data.nodes.length === 0) {
    throw new SourceDrivenFactError(
      `${operation} response missing process nodes`,
    );
  }
  return data.nodes;
}

function requireProcessNode(nodes, nodeKey, statuses, operation) {
  const matches = nodes.filter(
    (node) => String(node?.node_key || "") === nodeKey,
  );
  if (matches.length !== 1) {
    throw new SourceDrivenFactError(
      `${operation} expected one ${nodeKey} node, got ${matches.length}`,
    );
  }
  const node = matches[0];
  positiveID(node.id, `${operation}.${nodeKey}.id`);
  positiveID(node.version, `${operation}.${nodeKey}.version`);
  const status = String(node.status || "").toLowerCase();
  if (!statuses.includes(status)) {
    throw new SourceDrivenFactError(
      `${operation}.${nodeKey} expected ${statuses.join(" or ")}, got ${status || "missing"}`,
    );
  }
  return node;
}

export async function exactProcessApprovalTask(
  rpc,
  { processInstanceID, shipmentID },
) {
  const data = await invoke(rpc, "workflow", "list_tasks", {
    task_group: "shipment_finance_approval",
    source_type: "shipment",
    source_id: shipmentID,
    limit: 20,
    offset: 0,
  });
  const tasks = Array.isArray(data?.tasks)
    ? data.tasks.filter(
        (task) =>
          String(task?.task_group || "") === "shipment_finance_approval" &&
          String(task?.source_type || "") === "shipment" &&
          Number(task?.source_id) === shipmentID &&
          Number(task?.process_instance_id) === processInstanceID,
      )
    : [];
  if (tasks.length !== 1) {
    throw new SourceDrivenFactError(
      `shipment finance approval expected one process task, got ${tasks.length}`,
    );
  }
  return tasks[0];
}

async function exactReceivableLead(rpc, { factNo, shipmentID }) {
  const data = await invoke(
    rpc,
    "operational_fact",
    "list_finance_facts",
    { keyword: factNo, fact_type: "RECEIVABLE", limit: 20, offset: 0 },
  );
  const facts = Array.isArray(data?.finance_facts)
    ? data.finance_facts.filter(
        (fact) =>
          String(fact?.fact_no || "") === factNo &&
          String(fact?.fact_type || "").toUpperCase() === "RECEIVABLE" &&
          String(fact?.source_type || "").toUpperCase() === "SHIPMENT" &&
          Number(fact?.source_id) === shipmentID,
      )
    : [];
  if (facts.length !== 1) {
    throw new SourceDrivenFactError(
      `${factNo} expected one shipment receivable lead, got ${facts.length}`,
    );
  }
  return facts[0];
}

export async function applyFinishedGoodsDeliveryProcess({
  rpc,
  shipment,
  productId,
  finishedGoodsLotId,
  warehouseId,
  inspectionNo,
  expectedAmount,
  receivableSourceNo,
  processIdempotencyKey,
  approvalIdempotencyKey,
  receivableIdempotencyKey,
}) {
  const shipmentID = positiveID(shipment?.id, "shipment.id");
  const shipmentNo = requiredText(
    shipment?.shipment_no,
    "shipment.shipment_no",
    64,
  );
  const normalizedProductID = positiveID(productId, "productId");
  const normalizedLotID = positiveID(finishedGoodsLotId, "finishedGoodsLotId");
  const normalizedWarehouseID = positiveID(warehouseId, "warehouseId");
  const normalizedInspectionNo = requiredText(inspectionNo, "inspectionNo", 64);
  const normalizedExpectedAmount = quantity(expectedAmount, "expectedAmount");
  const normalizedReceivableNo = requiredText(
    receivableSourceNo,
    "receivableSourceNo",
    64,
  );
  const idempotency = Object.fromEntries(
    Object.entries({
      process: processIdempotencyKey,
      approval: approvalIdempotencyKey,
      receivable: receivableIdempotencyKey,
    }).map(([key, value]) => [
      key,
      requiredText(value, `${key}IdempotencyKey`, 128),
    ]),
  );

  const shippedAlready = shipment.status === "SHIPPED";
  let inspection;
  if (shippedAlready) {
    const data = await invoke(rpc, "quality", "list_finished_goods_quality_inspections", {
      shipment_id: shipmentID,
      keyword: normalizedInspectionNo,
      limit: 20,
      offset: 0,
    });
    const matches = (data.quality_inspections || []).filter(
      (item) => item.inspection_no === normalizedInspectionNo,
    );
    if (matches.length !== 1 || matches[0].status !== "PASSED") {
      throw new SourceDrivenFactError("shipped source has no matching passed inspection");
    }
    inspection = matches[0];
    assertStockGrain(inspection, {
      source_type: "SHIPMENT",
      source_id: shipmentID,
      inspection_type: "FINISHED_GOODS",
      inventory_lot_id: normalizedLotID,
      subject_type: "PRODUCT",
      subject_id: normalizedProductID,
      warehouse_id: normalizedWarehouseID,
    }, normalizedInspectionNo);
  } else {
    inspection = requireResult(
    await invoke(
      rpc,
      "quality",
      "create_finished_goods_quality_inspection_draft",
      customerParams({
        inspection_no: normalizedInspectionNo,
        shipment_id: shipmentID,
        finished_goods_lot_id: normalizedLotID,
        product_id: normalizedProductID,
        warehouse_id: normalizedWarehouseID,
        decision_note: SIMULATED_NOTE,
      }),
    ),
    "quality_inspection",
    null,
    "create_finished_goods_quality_inspection_draft",
    );
  }
  let inspectionStatus = String(inspection.status || "").toUpperCase();
  if (inspectionStatus === "DRAFT") {
    inspection = requireResult(
      await invoke(
        rpc,
        "quality",
        "submit_quality_inspection",
        customerParams({ id: inspection.id }),
      ),
      "quality_inspection",
      "SUBMITTED",
      "submit_quality_inspection",
    );
    inspectionStatus = "SUBMITTED";
  }
  if (!new Set(["SUBMITTED", "PASSED"]).has(inspectionStatus)) {
    throw new SourceDrivenFactError(
      `finished goods quality expected SUBMITTED or PASSED, got ${inspectionStatus || "missing"}`,
    );
  }
  if (inspectionStatus === "SUBMITTED") {
    inspection = requireResult(
      await invoke(
        rpc,
        "quality",
        "pass_quality_inspection",
        customerParams({
          id: inspection.id,
          result: "PASS",
          check_items: simulatedQualityChecks(),
          defect_rate_operator: "APPROX",
          defect_rate_percent: "5",
          decision_note: SIMULATED_NOTE,
        }),
      ),
      "quality_inspection",
      "PASSED",
      "pass_quality_inspection",
    );
  }
  inspection = requireResult(
    await invoke(
      rpc,
      "quality",
      "get_quality_inspection",
      { id: inspection.id },
    ),
    "quality_inspection",
    "PASSED",
    "get_quality_inspection",
  );
  if (String(inspection.result || "").toUpperCase() !== "PASS") {
    throw new SourceDrivenFactError(
      `finished goods quality expected PASS, got ${inspection.result || "missing"}`,
    );
  }

  const startParams = customerParams({
    shipment_id: shipmentID,
    idempotency_key: idempotency.process,
  });
  const processData = await invoke(
    rpc,
    "customer_config",
    "start_finished_goods_delivery_process",
    startParams,
  );
  const processInstance = requireResult(
    processData,
    "process_instance",
    null,
    "start_finished_goods_delivery_process",
  );
  if (
    String(processInstance.process_key || "") !== "finished_goods_delivery" ||
    String(processInstance.business_ref_type || "") !== "shipment" ||
    Number(processInstance.business_ref_id) !== shipmentID ||
    String(processInstance.business_ref_no || "") !== shipmentNo
  ) {
    throw new SourceDrivenFactError(
      "finished goods delivery process does not match the shipment source",
    );
  }
  let nodes = processNodes(
    processData,
    "start_finished_goods_delivery_process",
  );
  requireProcessNode(
    nodes,
    "shipment_finance_approval",
    ["active", "completed"],
    "finished goods delivery",
  );
  requireProcessNode(
    nodes,
    "shipment_finance_release",
    ["waiting", "completed"],
    "finished goods delivery",
  );
  requireProcessNode(
    nodes,
    "end",
    ["waiting", "completed"],
    "finished goods delivery",
  );
  requireProcessNode(
    nodes,
    "shipment_finance_reject",
    ["waiting"],
    "finished goods delivery",
  );
  requireProcessNode(
    nodes,
    "shipment_finance_rejected_end",
    ["waiting"],
    "finished goods delivery",
  );
  if (nodes.length !== 5) {
    throw new SourceDrivenFactError(
      `finished goods delivery expected the current 5-node contract, got ${nodes.length}`,
    );
  }

  let approvalTask = await exactProcessApprovalTask(rpc, {
    processInstanceID: processInstance.id,
    shipmentID,
  });
  const approvalStatus = String(
    approvalTask.task_status_key || "",
  ).toLowerCase();
  if (approvalStatus === "ready") {
    approvalTask = requireResult(
      await invoke(rpc, "workflow", "complete_task_action", {
        task_id: approvalTask.id,
        expected_version: positiveID(
          approvalTask.version,
          "shipment_finance_approval.version",
        ),
        idempotency_key: idempotency.approval,
        action_key: "complete",
        payload: {
          surface_key: "shipment-finance-approval",
          feedback: "已核对本批出货财务放行条件。",
        },
      }),
      "task",
      null,
      "complete_task_action",
    );
  }
  if (String(approvalTask.task_status_key || "").toLowerCase() !== "done") {
    throw new SourceDrivenFactError(
      `shipment finance approval expected done, got ${approvalTask.task_status_key || "missing"}`,
    );
  }

  const contextData = await invoke(
    rpc,
    "workflow",
    "get_task_process_context",
    {
      task_id: approvalTask.id,
    },
  );
  const processContext = contextData?.process_context;
  if (!processContext || typeof processContext !== "object") {
    throw new SourceDrivenFactError(
      "get_task_process_context response missing process_context",
    );
  }
  const completedProcessInstance = requireResult(
    processContext,
    "process_instance",
    "COMPLETED",
    "get_task_process_context",
  );
  if (
    Number(completedProcessInstance.id) !== Number(processInstance.id) ||
    String(completedProcessInstance.process_key || "") !==
      "finished_goods_delivery"
  ) {
    throw new SourceDrivenFactError(
      "finished goods delivery process completion readback drifted",
    );
  }
  nodes = processNodes(
    processContext,
    "finished goods delivery approval readback",
  );
  requireProcessNode(
    nodes,
    "shipment_finance_approval",
    ["completed"],
    "finished goods delivery",
  );
  requireProcessNode(
    nodes,
    "shipment_finance_release",
    ["completed"],
    "finished goods delivery",
  );
  requireProcessNode(nodes, "end", ["completed"], "finished goods delivery");
  requireProcessNode(
    nodes,
    "shipment_finance_reject",
    ["waiting"],
    "finished goods delivery",
  );
  requireProcessNode(
    nodes,
    "shipment_finance_rejected_end",
    ["waiting"],
    "finished goods delivery",
  );
  const releasedShipment = requireResult(
    await invoke(rpc, "operational_fact", "get_shipment", { id: shipmentID }),
    "shipment",
    null,
    "get_shipment",
  );
  if (
    !["DRAFT", "SHIPPED"].includes(releasedShipment.status) ||
    releasedShipment.id !== shipmentID ||
    releasedShipment.shipment_no !== shipmentNo ||
    String(releasedShipment.finance_release_status || "").toUpperCase() !==
    "APPROVED"
  ) {
    throw new SourceDrivenFactError(
      `shipment finance release expected APPROVED, got ${releasedShipment.finance_release_status || "missing"}`,
    );
  }

  const shipped = releasedShipment.status === "SHIPPED" ? releasedShipment : requireResult(
    await invoke(
      rpc,
      "operational_fact",
      "ship_shipment",
      customerParams({ id: shipmentID }),
    ),
    "shipment",
    "SHIPPED",
    "ship_shipment",
  );
  const createdReceivable = requireResult(
    await invoke(
      rpc,
      "operational_fact",
      "create_receivable_from_shipment",
      customerParams({
        fact_no: normalizedReceivableNo,
        shipment_id: shipmentID,
        idempotency_key: idempotency.receivable,
        note: SIMULATED_NOTE,
      }),
    ),
    "finance_fact",
    null,
    "create_receivable_from_shipment",
  );
  const receivable = await exactReceivableLead(rpc, {
    factNo: normalizedReceivableNo,
    shipmentID,
  });
  if (Number(receivable.id) !== Number(createdReceivable.id)) {
    throw new SourceDrivenFactError(
      `${normalizedReceivableNo} creation and readback identities differ`,
    );
  }
  if (
    !new Set(["DRAFT", "POSTED"]).has(
      String(receivable.status || "").toUpperCase(),
    )
  ) {
    throw new SourceDrivenFactError(
      `${normalizedReceivableNo} expected DRAFT or POSTED, got ${receivable.status || "missing"}`,
    );
  }
  if (
    quantityUnits(receivable.amount, `${normalizedReceivableNo}.amount`) !==
    quantityUnits(normalizedExpectedAmount, "expectedAmount")
  ) {
    throw new SourceDrivenFactError(
      `${normalizedReceivableNo} amount does not match the shipment source`,
    );
  }
  return {
    processInstance: completedProcessInstance,
    qualityInspection: inspection,
    approvalTask,
    shipment: shipped,
    receivable,
    nodes,
  };
}

async function createPostFact({
  rpc,
  createMethod,
  createParams,
  resultKey,
  postMethod,
}) {
  const created = requireResult(
    await invoke(rpc, "operational_fact", createMethod, createParams),
    resultKey,
    null,
    createMethod,
  );
  const createdStatus = String(created.status || "").toUpperCase();
  if (createdStatus === "POSTED" && postMethod) return created;
  if (createdStatus !== "DRAFT") {
    throw new SourceDrivenFactError(
      `${createMethod} expected DRAFT or POSTED, got ${created.status || "missing"}`,
    );
  }
  let confirmed = created;
  if (postMethod && createMethod === "create_production_rework_from_completion" && !created.handover_at) {
    confirmed = requireResult(await invoke(rpc, "operational_fact", "confirm_production_rework_handover", customerParams({
      id: created.id, expected_version: created.version, warehouse_id: created.warehouse_id,
      lot_id: created.lot_id, counted_quantity: created.quantity,
    }), "warehouse"), resultKey, "DRAFT", "confirm_production_rework_handover");
  }
  if (!postMethod) return created;
  const posted = requireResult(
    await invoke(
      rpc,
      "operational_fact",
      postMethod,
      customerParams({
        id: created.id,
        expected_version: positiveID(
          confirmed.version,
          `${createMethod}.version`,
        ),
      }),
    ),
    resultKey,
    "POSTED",
    postMethod,
  );
  return posted;
}

function matchProductionRequirements(data, source) {
  const items = Array.isArray(data?.production_order_items)
    ? data.production_order_items
    : [];
  if (items.length !== 1 || !items[0]?.id) {
    throw new SourceDrivenFactError(
      "released production order must return exactly one persisted item",
    );
  }
  const requirements = Array.isArray(data?.production_material_requirements)
    ? data.production_material_requirements
    : [];
  if (
    data?.material_requirements_state !== "READY" ||
    requirements.length !== source.materialIssues.length
  ) {
    throw new SourceDrivenFactError(
      "released production order material requirements do not match the source budget",
    );
  }
  const byKey = new Map();
  for (const requirement of requirements) {
    const key = `${requirement.material_id}:${requirement.unit_id}`;
    if (byKey.has(key)) {
      throw new SourceDrivenFactError(
        `duplicate production material requirement ${key}`,
      );
    }
    byKey.set(key, requirement);
  }
  const matched = source.materialIssues.map((budget) => {
    const key = `${budget.materialId}:${budget.unitId}`;
    const requirement = byKey.get(key);
    if (!requirement?.id) {
      throw new SourceDrivenFactError(
        `production material requirement ${key} is missing`,
      );
    }
    if (
      quantityUnits(
        String(requirement.effective_limit_quantity ?? ""),
        `production requirement ${key}`,
      ) !== quantityUnits(budget.quantity, `production budget ${key}`)
    ) {
      throw new SourceDrivenFactError(
        `production material requirement ${key} quantity conflicts with source budget`,
      );
    }
    return { budget, requirement };
  });
  const routeCode = String(items[0]?.route_code || "").trim();
  const customerInspectionRequired =
    items[0]?.customer_inspection_required === true;
  if (
    routeCode !== source.route.code ||
    customerInspectionRequired !== source.route.customerInspectionRequired
  ) {
    throw new SourceDrivenFactError(
      "released production order route does not match the source plan",
    );
  }
  return { item: items[0], requirements: matched };
}

function productionWIPIdempotencyKey(identity, label) {
  return `manual-acceptance:wip:${stableHash(
    identity.order.idempotencyKey,
    label,
  )}`;
}

async function readProductionWIP(
  rpc,
  productionOrderID,
  productionItemID,
  source,
) {
  const aggregate = await invoke(rpc, "production_wip", "get_production_wip", {
    production_order_id: productionOrderID,
  });
  const operations = Array.isArray(aggregate?.production_order_operations)
    ? aggregate.production_order_operations
    : [];
  const batches = Array.isArray(aggregate?.production_wip_batches)
    ? aggregate.production_wip_batches
    : [];
  const confirmations = Array.isArray(aggregate?.packaging_confirmations)
    ? aggregate.packaging_confirmations
    : [];
  const expectedGates = [
    ["CUT_PIECE"],
    ["SHELL"],
    [
      "FINISHED_GOODS",
      "SAMPLING",
      ...(source.route.customerInspectionRequired
        ? ["CUSTOMER_ACCEPTANCE"]
        : []),
    ],
    [],
  ];
  const items = aggregate?.production_order_items;
  if (
    Number(aggregate?.production_order?.id) !== productionOrderID ||
    !Array.isArray(items) ||
    items.length !== 1 ||
    Number(items[0]?.id) !== productionItemID ||
    Number(items[0]?.production_order_id) !== productionOrderID ||
    operations.length !== PRODUCTION_ROUTE_OPERATIONS.length ||
    new Set(operations.map((operation) => operation.id)).size !==
      operations.length ||
    operations.some(
      (operation, index) =>
        String(operation?.operation_code || "") !==
          PRODUCTION_ROUTE_OPERATIONS[index] ||
        Number(operation?.production_order_id) !== productionOrderID ||
        Number(operation?.production_order_item_id) !== productionItemID ||
        operation?.route_code !== source.route.code ||
        operation?.route_version !== 1 ||
        JSON.stringify(operation?.required_quality_gates) !==
          JSON.stringify(expectedGates[index]),
    )
  ) {
    throw new SourceDrivenFactError(
      "production WIP readback does not contain the exact fixed route",
    );
  }
  if (
    batches.some(
      (batch) =>
        Number(batch?.production_order_id) !== productionOrderID ||
        Number(batch?.production_order_item_id) !== productionItemID ||
        !operations.some(
          (operation) =>
            Number(operation.id) ===
            Number(batch.production_order_operation_id),
        ),
    )
  ) {
    throw new SourceDrivenFactError(
      "production WIP readback contains a batch from another source",
    );
  }
  if (
    confirmations.length !== 1 ||
    Number(confirmations[0]?.production_order_id) !== productionOrderID ||
    Number(confirmations[0]?.production_order_item_id) !== productionItemID ||
    (String(confirmations[0]?.status).toUpperCase() === "CONFIRMED" &&
      confirmations[0]?.packaging_version_snapshot !==
        source.route.packagingVersionSnapshot)
  ) {
    throw new SourceDrivenFactError(
      "production WIP packaging snapshot does not match its source plan",
    );
  }
  // 只有明确登记的手工分批允许两个有效子批。余量须留在未分派状态。
  const remainder = source.completion.handworkRemainder;
  if (remainder) {
    const handwork = operations.find((row) => row.operation_code === "HANDWORK");
    const rows = batches.filter((row) => row.production_order_operation_id === handwork.id && row.flow_type === "NORMAL");
    const parent = rows.find((row) => row.status === "SPLIT");
    if (parent) {
      const pending = rows.find((row) => row.source_batch_id === parent.id && row.quantity === remainder);
      const active = rows.find((row) => row.source_batch_id === parent.id && row.quantity === source.completion.quantity);
      if (rows.length !== 3 || pending?.status !== "PLANNED" || pending.execution_mode || !active ||
          parent.quantity !== source.plannedQuantity) {
        throw new SourceDrivenFactError("handwork split readback differs from the production plan");
      }
      return { aggregate, operations, batches: batches.filter((row) => row !== parent && row !== pending), confirmations };
    }
  }
  return { aggregate, operations, batches, confirmations };
}

function exactNormalProductionWIPBatch(
  state,
  operationID,
  { optional = false } = {},
) {
  const matches = state.batches.filter(
    (batch) =>
      Number(batch?.production_order_operation_id) === Number(operationID) &&
      String(batch?.flow_type || "").toUpperCase() === "NORMAL" &&
      String(batch?.status || "").toUpperCase() !== "CANCELLED",
  );
  if (matches.length === 0 && optional) return undefined;
  if (matches.length !== 1) {
    throw new SourceDrivenFactError(
      `production operation ${operationID} expected one active normal WIP batch, got ${matches.length}`,
    );
  }
  return matches[0];
}

export async function executeProductionWIPAction(rpc, params, operationCode) {
  if (
    !PRODUCTION_WIP_ACTIONS.has(params?.action) ||
    !PRODUCTION_ROUTE_OPERATIONS.includes(operationCode)
  ) {
    throw new SourceDrivenFactError(
      "unsupported production WIP action or operation",
    );
  }
  const warehouseAction =
    params.action === "RECEIVE_OUTSOURCING_RETURN" ||
    operationCode === "PACKAGING" ||
    (operationCode === "HANDWORK" &&
      params.action === "TRANSFER_TO_NEXT_OPERATION") ||
    (operationCode === "FABRIC_PROCESSING" &&
      params.action === "START_OPERATION");
  const productionPlanning =
    PRODUCTION_WIP_PLANNING_ACTIONS.has(params.action) &&
    !(operationCode === "PACKAGING" && params.action === "ASSIGN_EXECUTION");
  const actor = productionPlanning
    ? "production"
    : params.action === "CONFIRM_PACKAGING_MATERIAL"
      ? "sales"
      : warehouseAction
        ? "warehouse"
        : "production";
  return invoke(
    rpc,
    "production_wip",
    "execute_production_wip_action",
    params,
    actor,
  );
}

async function passCurrentProductionWIPQualityGate(rpc, batchID) {
  const data = await invoke(
    rpc,
    "quality",
    "list_production_stage_quality_inspections",
    customerParams({
      production_wip_batch_id: batchID,
      limit: 20,
      offset: 0,
    }),
  );
  const inspections = Array.isArray(data?.quality_inspections)
    ? data.quality_inspections
    : [];
  const total = Number(data?.total ?? inspections.length);
  if (!Number.isSafeInteger(total) || total !== inspections.length) {
    throw new SourceDrivenFactError(
      `production WIP batch ${batchID} quality readback is incomplete`,
    );
  }
  const actionable = inspections.filter((inspection) =>
    new Set(["DRAFT", "SUBMITTED"]).has(
      String(inspection?.status || "").toUpperCase(),
    ),
  );
  if (actionable.length !== 1) {
    throw new SourceDrivenFactError(
      `production WIP batch ${batchID} expected one current quality gate, got ${actionable.length}`,
    );
  }
  let inspection = actionable[0];
  if (String(inspection.status || "").toUpperCase() === "DRAFT") {
    inspection = requireResult(
      await invoke(
        rpc,
        "quality",
        "submit_quality_inspection",
        customerParams({ id: inspection.id }),
      ),
      "quality_inspection",
      "SUBMITTED",
      "submit_quality_inspection",
    );
  }
  return requireResult(
    await invoke(
      rpc,
      "quality",
      "pass_quality_inspection",
      customerParams({
        id: inspection.id,
        result: "PASS",
        check_items: simulatedQualityChecks(),
        defect_rate_operator: "APPROX",
        defect_rate_percent: "0",
        decision_note: SIMULATED_NOTE,
      }),
    ),
    "quality_inspection",
    "PASSED",
    "pass_quality_inspection",
  );
}

export function productionReceiptStatusAtCheckpoint(checkpoint) {
  if (["pending-return", "pending-inspection"].includes(checkpoint)) return undefined;
  return checkpoint === "draft-receipt" ? "DRAFT" : "POSTED";
}

export async function advanceProductionWIPRoute({
  rpc,
  order,
  item,
  source,
  identity,
  fabricAllocation,
  finishedGoodsReceipt,
}) {
  const checkpoint = source.completion.checkpoint;
  const orderID = positiveID(order?.id, "production WIP order.id");
  const itemID = positiveID(item?.id, "production WIP item.id");
  let state = await readProductionWIP(rpc, orderID, itemID, source);
  for (let index = 0; index < state.operations.length; index += 1) {
    const operation = state.operations[index];
    let batch = exactNormalProductionWIPBatch(state, operation.id, {
      optional: index > 0,
    });
    if (!batch) {
      const previous = state.operations[index - 1];
      const sourceBatch = exactNormalProductionWIPBatch(state, previous.id);
      if (String(sourceBatch.status || "").toUpperCase() !== "ACCEPTED") {
        throw new SourceDrivenFactError(
          `production WIP ${previous.operation_code} must be accepted before transfer`,
        );
      }
      await executeProductionWIPAction(
        rpc,
        {
          action: "TRANSFER_TO_NEXT_OPERATION",
          production_order_id: orderID,
          production_wip_batch_id: sourceBatch.id,
          target_operation_id: operation.id,
          ...(operation.operation_code === "PACKAGING"
            ? {
                finished_goods_receipt_id: positiveID(
                  finishedGoodsReceipt?.id,
                  "packaging finished goods receipt",
                ),
              }
            : {}),
          quantity: sourceBatch.quantity,
          expected_version: positiveID(
            sourceBatch.version,
            "production WIP transfer version",
          ),
          idempotency_key: productionWIPIdempotencyKey(
            identity,
            `${previous.operation_code}:${operation.operation_code}:transfer`,
          ),
        },
        previous.operation_code,
      );
      state = await readProductionWIP(rpc, orderID, itemID, source);
      batch = exactNormalProductionWIPBatch(state, operation.id);
    }

    if (operation.operation_code === "HANDWORK" && source.completion.handworkRemainder &&
        batch.quantity === source.plannedQuantity && batch.status === "PLANNED") {
      await executeProductionWIPAction(rpc, {
        action: "SPLIT_BATCH", production_order_id: orderID, production_wip_batch_id: batch.id,
        expected_version: batch.version, idempotency_key: productionWIPIdempotencyKey(identity, "handwork:split"),
        splits: [source.completion.quantity, source.completion.handworkRemainder].map((quantity) => ({ quantity })),
      }, operation.operation_code);
      state = await readProductionWIP(rpc, orderID, itemID, source);
      batch = exactNormalProductionWIPBatch(state, operation.id);
    }
    if (operation.operation_code === "HANDWORK" && source.completion.handworkRemainder &&
        batch.quantity !== source.completion.quantity) throw new SourceDrivenFactError("handwork split is missing");

    if (String(operation.operation_code) === "PACKAGING") {
      if (checkpoint === "pending-packaging") {
        if (batch.status !== "PLANNED") throw new SourceDrivenFactError("packaging sample is not awaiting handling");
        return batch;
      }
      const confirmations = state.confirmations.filter(
        (confirmation) =>
          Number(confirmation?.production_order_item_id) === itemID,
      );
      if (confirmations.length !== 1) {
        throw new SourceDrivenFactError(
          "routed production item expected one packaging confirmation",
        );
      }
      const confirmation = confirmations[0];
      const confirmationStatus = String(
        confirmation?.status || "",
      ).toUpperCase();
      if (confirmationStatus === "PENDING") {
        await executeProductionWIPAction(
          rpc,
          {
            action: "CONFIRM_PACKAGING_MATERIAL",
            production_order_id: orderID,
            production_order_item_id: itemID,
            expected_version: positiveID(
              confirmation.version,
              "packaging confirmation version",
            ),
            idempotency_key: productionWIPIdempotencyKey(
              identity,
              "packaging:confirm",
            ),
            packaging_version_snapshot: source.route.packagingVersionSnapshot,
            note: SIMULATED_NOTE,
          },
          operation.operation_code,
        );
        state = await readProductionWIP(rpc, orderID, itemID, source);
        batch = exactNormalProductionWIPBatch(state, operation.id);
      } else if (confirmationStatus !== "CONFIRMED") {
        throw new SourceDrivenFactError(
          `packaging confirmation has unsupported status ${confirmationStatus || "missing"}`,
        );
      }
    }

    let accepted = false;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const status = String(batch?.status || "").toUpperCase();
      if (operation.operation_code === "FABRIC_PROCESSING" && checkpoint === "pending-return" && status === "OUTSOURCED") {
        return batch;
      }
      if (operation.operation_code === "HANDWORK" && !finishedGoodsReceipt) {
        if (checkpoint === "pending-inspection" && status === "WAITING_QUALITY") return batch;
        if (status === "ACCEPTED") {
          if (checkpoint === "pending-inspection") throw new SourceDrivenFactError("handwork sample already passed inspection");
          return batch;
        }
      }
      if (status === "ACCEPTED") {
        accepted = true;
        break;
      }
      if (status === "PLANNED" && !batch.execution_mode) {
        const fabricOperation =
          String(operation.operation_code) === "FABRIC_PROCESSING";
        if (fabricOperation && !fabricAllocation) {
          throw new SourceDrivenFactError(
            "FABRIC_PROCESSING is missing its registered outsourcing allocation",
          );
        }
        await executeProductionWIPAction(
          rpc,
          {
            action: "ASSIGN_EXECUTION",
            production_order_id: orderID,
            production_wip_batch_id: batch.id,
            execution_mode: fabricOperation ? "OUTSOURCED" : "IN_HOUSE",
            ...(fabricOperation
              ? {
                  outsourcing_allocations: [
                    {
                      outsourcing_order_item_id:
                        fabricAllocation.outsourcingOrderItemId,
                      production_order_material_requirement_id:
                        fabricAllocation.productionMaterialRequirementId,
                    },
                  ],
                }
              : {}),
            expected_version: positiveID(
              batch.version,
              "production WIP assignment version",
            ),
            idempotency_key: productionWIPIdempotencyKey(
              identity,
              `${operation.operation_code}:assign`,
            ),
          },
          operation.operation_code,
        );
      } else if (
        status === "PLANNED" &&
        new Set(["IN_HOUSE", "OUTSOURCED"]).has(
          String(batch.execution_mode || "").toUpperCase(),
        )
      ) {
        await executeProductionWIPAction(
          rpc,
          {
            action: "START_OPERATION",
            production_order_id: orderID,
            production_wip_batch_id: batch.id,
            expected_version: positiveID(
              batch.version,
              "production WIP start version",
            ),
            idempotency_key: productionWIPIdempotencyKey(
              identity,
              `${operation.operation_code}:start`,
            ),
          },
          operation.operation_code,
        );
      } else if (status === "IN_PROGRESS") {
        await executeProductionWIPAction(
          rpc,
          {
            action: "COMPLETE_OPERATION",
            production_order_id: orderID,
            production_wip_batch_id: batch.id,
            expected_version: positiveID(
              batch.version,
              "production WIP completion version",
            ),
            idempotency_key: productionWIPIdempotencyKey(
              identity,
              `${operation.operation_code}:complete`,
            ),
          },
          operation.operation_code,
        );
      } else if (status === "OUTSOURCED") {
        await executeProductionWIPAction(
          rpc,
          {
            action: "RECEIVE_OUTSOURCING_RETURN",
            quantity: batch.quantity,
            production_order_id: orderID,
            production_wip_batch_id: batch.id,
            expected_version: positiveID(
              batch.version,
              "production WIP outsourcing return version",
            ),
            idempotency_key: productionWIPIdempotencyKey(
              identity,
              `${operation.operation_code}:return`,
            ),
          },
          operation.operation_code,
        );
      } else if (status === "WAITING_QUALITY") {
        await passCurrentProductionWIPQualityGate(rpc, batch.id);
      } else {
        throw new SourceDrivenFactError(
          `production WIP ${operation.operation_code} cannot advance from ${status || "missing"}`,
        );
      }
      state = await readProductionWIP(rpc, orderID, itemID, source);
      batch = exactNormalProductionWIPBatch(state, operation.id);
    }
    if (!accepted) {
      throw new SourceDrivenFactError(
        `production WIP ${operation.operation_code} did not reach ACCEPTED`,
      );
    }
  }
  const packaging = state.operations.at(-1);
  return exactNormalProductionWIPBatch(state, packaging.id);
}

export async function ensureSourceDrivenProductionRoute({
  rpc,
  plan,
  order,
  completion,
  apply = false,
}) {
  const source = plan.phases.production.source;
  const identity = plan.identities.production;
  const checkpoint = source.completion.checkpoint;
  const orderID = positiveID(order.id, "production route order");
  const receiptStatus = productionReceiptStatusAtCheckpoint(checkpoint);
  let advanced = false;
  let matched;
  if (!receiptStatus) {
    if (completion) throw new SourceDrivenFactError(`${checkpoint} sample already has a finished goods receipt`);
    const detail = await invoke(rpc, "production_order", "get_production_order", { production_order_id: orderID });
    matched = matchProductionRequirements(detail, source);
  } else if (
    completion?.status !== receiptStatus ||
    Number(completion.source_id) !== orderID
  ) {
    throw new SourceDrivenFactError(
      "production route requires its exact completion at the expected status",
    );
  }
  const itemID = positiveID(
    receiptStatus ? completion.production_order_item_id : matched.item.id,
    "production route item",
  );
  let state = await readProductionWIP(rpc, orderID, itemID, source);
  const pendingReturn = checkpoint === "pending-return";
  const targetCode = pendingReturn ? "FABRIC_PROCESSING" : "HANDWORK";
  const targetStatus = pendingReturn ? "OUTSOURCED" : receiptStatus ? "ACCEPTED" : "WAITING_QUALITY";
  if (!receiptStatus && apply && order.status === "RELEASED") {
    const target = state.operations.find((row) => row.operation_code === targetCode);
    const batch = exactNormalProductionWIPBatch(state, target.id, { optional: !pendingReturn });
    const canAdvance = pendingReturn ? batch.status === "PLANNED"
      : !batch || ["PLANNED", "IN_PROGRESS", "OUTSOURCED"].includes(batch.status);
    if (canAdvance && !exactNormalProductionWIPBatch(state, state.operations.at(-1).id, { optional: true })) {
      await advanceProductionWIPRoute({
        rpc, order, item: matched.item, source, identity, fabricAllocation: productionFabricAllocation(source, matched),
      });
      advanced = true;
      state = await readProductionWIP(rpc, orderID, itemID, source);
    }
  }
  const packaging = exactNormalProductionWIPBatch(state, state.operations.at(-1).id, { optional: true });
  for (const operation of state.operations.slice(0, pendingReturn ? 1 : -1)) {
    const expected = operation.operation_code === targetCode ? targetStatus : "ACCEPTED";
    const batch = exactNormalProductionWIPBatch(state, operation.id, { optional: true });
    if (batch?.status !== expected) {
      throw new SourceDrivenFactError(`production route expected ${operation.operation_code} in ${expected}`);
    }
    if (operation.operation_code === "HANDWORK" && completion && Number(completion.production_wip_batch_id) !== Number(batch.id)) {
      throw new SourceDrivenFactError("production completion does not match its accepted handwork WIP batch");
    }
  }
  if (receiptStatus !== "POSTED") {
    if (packaging) throw new SourceDrivenFactError(`${checkpoint} sample already entered packaging`);
    return advanced;
  }
  if (checkpoint === "pending-packaging" && packaging) {
    if (packaging?.status !== "PLANNED") throw new SourceDrivenFactError("packaging sample is not awaiting handling");
    return false;
  }
  if (packaging?.status === "ACCEPTED") return false;
  if (!apply)
    throw new SourceDrivenFactError(
      "production packaging is incomplete after ledger posting",
    );
  if (
    order.status !== "RELEASED" ||
    (packaging && !["PLANNED", "IN_PROGRESS"].includes(packaging.status))
  )
    throw new SourceDrivenFactError(
      "production packaging cannot safely resume from its current state",
    );
  await advanceProductionWIPRoute({
    rpc,
    order,
    item: { id: itemID },
    source,
    identity,
    finishedGoodsReceipt: completion,
  });
  return true;
}

function productionFabricAllocation(source, matched) {
  const { item } = source.fabricOutsourcing;
  const requirement = matched.requirements.find(({ budget }) => budget.materialId === item.materialId && budget.unitId === item.unitId)?.requirement;
  if (!requirement) throw new SourceDrivenFactError("fabric production material requirement is missing");
  return { outsourcingOrderItemId: item.id, productionMaterialRequirementId: requirement.id };
}

async function applyProduction(plan, rpc) {
  const source = plan.phases.production.source;
  const identity = plan.identities.production;
  const create = await invoke(
    rpc,
    "production_order",
    "create_production_order",
    {
      order_no: identity.order.businessNo,
      planned_start_at: Date.parse(plan.anchorDate + "T08:00:00+08:00") / 1000,
      note: SIMULATED_NOTE,
      items: [
        {
          line_no: 1,
          product_id: source.item.productId,
          ...(source.item.productSkuId == null
            ? {}
            : { product_sku_id: source.item.productSkuId }),
          unit_id: source.item.unitId,
          planned_quantity: source.plannedQuantity,
          sales_order_item_id: source.item.id,
          bom_header_id: source.bom.id,
          route_code: source.route.code,
          customer_inspection_required: source.route.customerInspectionRequired,
          note: SIMULATED_NOTE,
        },
      ],
      idempotency_key: identity.order.idempotencyKey,
    },
  );
  const order = requireResult(
    create,
    "production_order",
    null,
    "create_production_order",
  );
  const current = await invoke(
    rpc,
    "production_order",
    "get_production_order",
    { production_order_id: order.id },
  );
  const currentOrder = current.production_order;
  if (
    Number(currentOrder?.id) !== Number(order.id) ||
    !["DRAFT", "RELEASED"].includes(currentOrder.status)
  ) {
    throw new SourceDrivenFactError("production order changed before release");
  }
  const release =
    currentOrder.status === "RELEASED"
      ? current
      : await invoke(rpc, "production_order", "release_production_order", {
          production_order_id: order.id,
          expected_version: positiveID(
            currentOrder.version,
            "get_production_order.production_order.version",
          ),
          idempotency_key: identity.release.idempotencyKey,
        });
  requireResult(
    release,
    "production_order",
    "RELEASED",
    "release_production_order",
  );
  const matched = matchProductionRequirements(release, source);
  const materialIssues = [];
  for (let index = 0; index < source.directMaterialIssues.length; index += 1) {
    const budget = source.directMaterialIssues[index];
    const requirement = matched.requirements.find(
      (entry) =>
        entry.budget.materialId === budget.materialId &&
        entry.budget.unitId === budget.unitId,
    )?.requirement;
    if (!requirement) {
      throw new SourceDrivenFactError(
        `direct production material requirement ${budget.materialId}:${budget.unitId} is missing`,
      );
    }
    const operation = identity.materialIssues[index];
    materialIssues.push(
      await createPostFact({
        rpc,
        createMethod: "create_production_material_issue_from_order",
        createParams: customerParams({
          fact_no: operation.businessNo,
          production_order_id: order.id,
          production_order_item_id: matched.item.id,
          production_order_material_requirement_id: requirement.id,
          warehouse_id: budget.warehouseId,
          lot_id: budget.lotId,
          quantity: budget.quantity,
          idempotency_key: operation.idempotencyKey,
          note: SIMULATED_NOTE,
        }),
        resultKey: "production_fact",
        postMethod: "post_production_fact",
      }),
    );
  }
  let fabricOutsourcingIssue;
  let fabricAllocation;
  if (source.fabricOutsourcing) {
    fabricAllocation = productionFabricAllocation(source, matched);
    fabricOutsourcingIssue = await createPostFact({
      rpc,
      createMethod: "create_outsourcing_material_issue_from_order",
      createParams: customerParams({
        fact_no: identity.fabricIssue.businessNo,
        outsourcing_order_id: source.fabricOutsourcing.order.id,
        outsourcing_order_item_id: source.fabricOutsourcing.item.id,
        warehouse_id: source.fabricOutsourcing.warehouseId,
        lot_id: source.fabricOutsourcing.lotId,
        quantity: source.fabricOutsourcing.quantity,
        idempotency_key: identity.fabricIssue.idempotencyKey,
        note: SIMULATED_NOTE,
      }),
      resultKey: "outsourcing_fact",
      postMethod: "post_outsourcing_fact",
    });
  }
  const completionWIPBatch = await advanceProductionWIPRoute({
    rpc,
    order,
    item: matched.item,
    source,
    identity,
    fabricAllocation,
  });
  const receiptStatus = productionReceiptStatusAtCheckpoint(source.completion.checkpoint);
  const completion = !receiptStatus ? undefined : await createPostFact({
    rpc,
    createMethod: "create_production_completion_from_order",
    createParams: customerParams({
      fact_no: identity.completion.businessNo,
      production_order_id: order.id,
      production_order_item_id: matched.item.id,
      production_wip_batch_id: positiveID(
        completionWIPBatch?.id,
        "completion WIP batch.id",
      ),
      warehouse_id: source.completion.warehouseId,
      new_lot_no: source.completion.newLotNo,
      quantity: source.completion.quantity,
      idempotency_key: identity.completion.idempotencyKey,
      note: SIMULATED_NOTE,
    }),
    resultKey: "production_fact",
    postMethod: receiptStatus === "DRAFT" ? null : "post_production_fact",
  });
  if (
    completion && Number(completion.production_wip_batch_id) !== Number(completionWIPBatch.id)
  ) {
    throw new SourceDrivenFactError(
      "production completion does not match its accepted handwork WIP batch",
    );
  }
  if (completion?.status === "POSTED") {
    await advanceProductionWIPRoute({
      rpc,
      order,
      item: matched.item,
      source,
      identity,
      fabricAllocation,
      finishedGoodsReceipt: completion,
    });
  }
  let rework;
  if (source.rework) {
    rework = await createPostFact({
      rpc,
      createMethod: "create_production_rework_from_completion",
      createParams: customerParams({
        fact_no: identity.rework.businessNo,
        source_completion_fact_id: completion.id,
        quantity: source.rework.quantity,
        idempotency_key: identity.rework.idempotencyKey,
        reason: source.rework.reason,
      }),
      resultKey: "production_fact",
      postMethod: "post_production_fact",
    });
  }
  return {
    order: requireResult(
      release,
      "production_order",
      "RELEASED",
      "release_production_order",
    ),
    item: matched.item,
    materialIssues,
    ...(fabricOutsourcingIssue ? { fabricOutsourcingIssue } : {}),
    completion,
    ...(rework ? { rework } : {}),
  };
}

async function ensureOutsourcingQuality(plan, rpc, returnFactID) {
  const identity = plan.identities.outsourcing.quality;
  const existing = await invoke(
    rpc,
    "quality",
    "list_outsourcing_return_quality_inspections",
    customerParams({
      fact_id: returnFactID,
      limit: 2,
      offset: 0,
    }),
  );
  const inspections = Array.isArray(existing?.quality_inspections)
    ? existing.quality_inspections
    : [];
  if (inspections.length > 1) {
    throw new SourceDrivenFactError(
      "outsourcing return has conflicting active quality inspections",
    );
  }
  let inspection = inspections[0];
  if (!inspection) {
    inspection = requireResult(
      await invoke(
        rpc,
        "quality",
        "create_quality_inspection_from_outsourcing_return",
        customerParams({
          fact_id: returnFactID,
          inspection_no: identity.businessNo,
          note: SIMULATED_NOTE,
        }),
      ),
      "quality_inspection",
      "DRAFT",
      "create_quality_inspection_from_outsourcing_return",
    );
  }
  let status = String(inspection.status || "").toUpperCase();
  if (status === "DRAFT") {
    inspection = requireResult(
      await invoke(
        rpc,
        "quality",
        "submit_quality_inspection",
        customerParams({ id: inspection.id }),
      ),
      "quality_inspection",
      "SUBMITTED",
      "submit_quality_inspection",
    );
    status = "SUBMITTED";
  }
  if (status === "SUBMITTED") {
    inspection = requireResult(
      await invoke(
        rpc,
        "quality",
        "pass_quality_inspection",
        customerParams({
          id: inspection.id,
          result: "PASS",
          check_items: simulatedQualityChecks(),
          defect_rate_operator: "APPROX",
          defect_rate_percent: "5",
          decision_note: SIMULATED_NOTE,
        }),
      ),
      "quality_inspection",
      "PASSED",
      "pass_quality_inspection",
    );
    status = "PASSED";
  }
  if (
    status !== "PASSED" ||
    !new Set(["PASS", "CONCESSION"]).has(
      String(inspection.result || "").toUpperCase(),
    )
  ) {
    throw new SourceDrivenFactError(
      `outsourcing quality is not accepted: status=${status || "missing"}`,
    );
  }
  return inspection;
}

async function createPostedFinanceWithReconciliation({
  plan,
  rpc,
  createMethod,
  sourceParam,
  sourceID,
  identity,
  createFields = {},
  existingFinance,
}) {
  let finance;
  if (existingFinance) {
    const status = String(existingFinance.status || "").toUpperCase();
    if (status === "POSTED") {
      finance = existingFinance;
    } else if (status === "DRAFT") {
      finance = requireResult(
        await invoke(
          rpc,
          "operational_fact",
          "post_finance_fact",
          customerParams({
            id: existingFinance.id,
            expected_version: positiveID(
              existingFinance.version,
              "existing finance fact version",
            ),
          }),
        ),
        "finance_fact",
        "POSTED",
        "post_finance_fact",
      );
    } else {
      throw new SourceDrivenFactError(
        `existing finance fact expected DRAFT or POSTED, got ${existingFinance.status || "missing"}`,
      );
    }
  } else {
    finance = await createPostFact({
      rpc,
      createMethod,
      createParams: customerParams({
        fact_no: identity.businessNo,
        [sourceParam]: sourceID,
        idempotency_key: identity.idempotencyKey,
        note: SIMULATED_NOTE,
        ...createFields,
      }),
      resultKey: "finance_fact",
      postMethod: "post_finance_fact",
    });
  }
  const reconciliationIdentity =
    identity.reconciliation ||
    operationIdentity(
      plan,
      `${createMethod || "existing-finance"}-reconciliation`,
      sourceID,
      finance.id,
    );
  const reconciliation = await createPostFact({
    rpc,
    createMethod: "create_reconciliation_from_finance_fact",
    createParams: customerParams({
      fact_no: reconciliationIdentity.businessNo,
      finance_fact_id: finance.id,
      idempotency_key: reconciliationIdentity.idempotencyKey,
      note: SIMULATED_NOTE,
    }),
    resultKey: "finance_fact",
    postMethod: "post_finance_fact",
  });
  return { finance, reconciliation };
}

async function applyOutsourcing(plan, rpc) {
  const source = plan.phases.outsourcing.source;
  const identity = plan.identities.outsourcing;
  const issue = await createPostFact({
    rpc,
    createMethod: "create_outsourcing_material_issue_from_order",
    createParams: customerParams({
      fact_no: identity.issue.businessNo,
      outsourcing_order_id: source.issue.order.id,
      outsourcing_order_item_id: source.issue.item.id,
      warehouse_id: source.issue.warehouseId,
      lot_id: source.issue.lotId,
      quantity: source.issue.quantity,
      idempotency_key: identity.issue.idempotencyKey,
      note: SIMULATED_NOTE,
    }),
    resultKey: "outsourcing_fact",
    postMethod: "post_outsourcing_fact",
  });
  const returned = await createPostFact({
    rpc,
    createMethod: "create_outsourcing_return_receipt_from_order",
    createParams: customerParams({
      fact_no: identity.return.businessNo,
      outsourcing_order_id: source.return.order.id,
      outsourcing_order_item_id: source.return.item.id,
      warehouse_id: source.return.warehouseId,
      new_lot_no: source.return.newLotNo,
      quantity: source.return.quantity,
      idempotency_key: identity.return.idempotencyKey,
      note: SIMULATED_NOTE,
    }),
    resultKey: "outsourcing_fact",
    postMethod: "post_outsourcing_fact",
  });
  const inspection = await ensureOutsourcingQuality(plan, rpc, returned.id);
  const payable = await createPostedFinanceWithReconciliation({
    plan,
    rpc,
    createMethod: "create_payable_from_outsourcing_return",
    sourceParam: "outsourcing_fact_id",
    sourceID: returned.id,
    identity: {
      ...identity.payable,
      reconciliation: identity.reconciliation,
    },
  });
  return {
    issue,
    return: returned,
    qualityInspection: inspection,
    ...payable,
  };
}

async function applySales(plan, rpc) {
  const source = plan.phases.sales.source;
  const identity = plan.identities.sales;
  const reservation = requireResult(
    await invoke(
      rpc,
      "operational_fact",
      "create_stock_reservation_from_sales_order",
      customerParams({
        reservation_no: identity.reservation.businessNo,
        sales_order_id: source.order.id,
        sales_order_item_id: source.item.id,
        warehouse_id: source.inventory.warehouseId,
        lot_id: source.inventory.lotId,
        quantity: source.inventory.quantity,
        idempotency_key: identity.reservation.idempotencyKey,
        note: SIMULATED_NOTE,
      }),
    ),
    "stock_reservation",
    null,
    "create_stock_reservation_from_sales_order",
  );
  assertStockGrain(reservation, {
    reservation_no: identity.reservation.businessNo,
    idempotency_key: identity.reservation.idempotencyKey,
  }, "reservation");
  const existingShipment = reservation.status === "CONSUMED"
    ? await exactInventoryOperation(rpc, "shipments", "shipment_no", identity.shipment)
    : null;
  if (reservation.status !== "ACTIVE" && !existingShipment) {
    throw new SourceDrivenFactError("progressed sales reservation has no matching shipment");
  }
  const shipmentDraft = existingShipment ?? requireResult(
    await invoke(
      rpc,
      "operational_fact",
      "create_shipment_with_items",
      customerParams({
        shipment_no: identity.shipment.businessNo,
        planned_ship_at: plan.anchorDate,
        sales_order_id: source.order.id,
        customer_id: source.order.customerId,
        customer_snapshot: source.order.customerSnapshot,
        idempotency_key: identity.shipment.idempotencyKey,
        note: SIMULATED_NOTE,
        items: [
          {
            sales_order_item_id: source.item.id,
            product_id: source.item.productId,
            ...(source.item.productSkuId == null
              ? {}
              : { product_sku_id: source.item.productSkuId }),
            warehouse_id: source.inventory.warehouseId,
            unit_id: source.item.unitId,
            lot_id: source.inventory.lotId,
            quantity: source.inventory.quantity,
            note: SIMULATED_NOTE,
          },
        ],
      }),
    ),
    "shipment",
    null,
    "create_shipment_with_items",
  );
  assertStockGrain(shipmentDraft, {
    shipment_no: identity.shipment.businessNo,
    idempotency_key: identity.shipment.idempotencyKey,
  }, "shipment");
  verifySalesInventory(source, reservation, shipmentDraft);
  const delivery = await applyFinishedGoodsDeliveryProcess({
    rpc,
    shipment: shipmentDraft,
    productId: source.item.productId,
    finishedGoodsLotId: source.inventory.lotId,
    warehouseId: source.inventory.warehouseId,
    inspectionNo: identity.quality.businessNo,
    expectedAmount: multiplyQuantities(
      source.item.unitPrice,
      source.inventory.quantity,
      "sales.receivableAmount",
    ),
    receivableSourceNo: identity.receivable.businessNo,
    processIdempotencyKey: `${identity.shipment.idempotencyKey}:process`,
    approvalIdempotencyKey: `${identity.shipment.idempotencyKey}:approval`,
    receivableIdempotencyKey: identity.receivable.idempotencyKey,
  });
  const shipment = delivery.shipment;
  const receivable = await createPostedFinanceWithReconciliation({
    plan,
    rpc,
    sourceID: shipment.id,
    identity: {
      ...identity.receivable,
      reconciliation: identity.receivableReconciliation,
    },
    existingFinance: delivery.receivable,
  });
  const invoice = await createPostedFinanceWithReconciliation({
    plan,
    rpc,
    createMethod: "create_invoice_from_shipment",
    sourceParam: "shipment_id",
    sourceID: shipment.id,
    identity: {
      ...identity.invoice,
      reconciliation: identity.invoiceReconciliation,
    },
    createFields: {
      invoice_category: financeInvoiceCategoryForKey(plan.instanceKey),
    },
  });
  return {
    reservation,
    shipment,
    qualityInspection: delivery.qualityInspection,
    approvalTask: delivery.approvalTask,
    processInstance: delivery.processInstance,
    receivable,
    invoice,
  };
}

async function applyPurchase(plan, rpc) {
  if (plan.phases.purchase.status !== "planned") {
    return { status: "unsupported", reason: plan.phases.purchase.reason };
  }
  const identity = plan.identities.purchase;
  return createPostedFinanceWithReconciliation({
    plan,
    rpc,
    createMethod: "create_payable_from_purchase_receipt",
    sourceParam: "purchase_receipt_id",
    sourceID: plan.phases.purchase.source.receipt.id,
    identity: {
      ...identity.payable,
      reconciliation: identity.reconciliation,
    },
  });
}

function financeFactsFromApplyResults(value, target = [], seen = new Set()) {
  if (!value || typeof value !== "object" || seen.has(value)) return target;
  seen.add(value);
  if (
    ["RECEIVABLE", "PAYABLE", "INVOICE", "RECONCILIATION"].includes(
      String(value.fact_type || "").toUpperCase(),
    )
  ) {
    target.push(value);
    return target;
  }
  for (const nested of Object.values(value)) {
    financeFactsFromApplyResults(nested, target, seen);
  }
  return target;
}

export async function applySourceDrivenFactPlan(
  plan,
  { rpc, confirmation, targetConfirmation, targetAttestation } = {},
) {
  if (!plan || plan.mode !== "plan" || plan.applySupported !== true) {
    throw new SourceDrivenFactError(
      "an executable source-driven Fact plan is required",
      2,
    );
  }
  if (confirmation !== sourceDrivenFactConfirmation(plan)) {
    throw new SourceDrivenFactError(
      "source-driven Fact confirmation does not match target, dataset, run, instance, and phases",
      2,
    );
  }
  const policy = {
    backendURL: plan.backendURL,
    target: plan.target,
    datasetKey: plan.datasetKey,
    dataVersion: plan.dataVersion,
    runId: plan.runId,
    databaseName: plan.databaseName,
  };
  const mutationTarget = assertManualAcceptanceMutationTarget(policy, {
    confirmation: targetConfirmation,
  });
  let attestation;
  if (mutationTarget.external) {
    attestation = assertManualAcceptanceTargetAttestation({
      policy: mutationTarget,
      attestation: targetAttestation,
    });
  } else if (targetAttestation != null && targetAttestation !== "") {
    throw new SourceDrivenFactError(
      "out-of-band target attestation is forbidden for local source-driven Fact apply",
      2,
    );
  }
  const preflight = await preflightSourceDrivenFactPlan(plan, { rpc });
  if (!preflight.ok) {
    throw new SourceDrivenFactError(
      `source-driven Fact preflight failed: ${preflight.blocked
        .map((item) => `${item.phase}=${item.reason}`)
        .join("; ")}`,
    );
  }
  const results = {};
  for (const phaseName of plan.enabledPhases) {
    if (phaseName === "purchase") {
      results.purchase = await applyPurchase(plan, rpc);
    } else if (phaseName === "production") {
      results.production = await applyProduction(plan, rpc);
    } else if (phaseName === "outsourcing") {
      results.outsourcing = await applyOutsourcing(plan, rpc);
    } else if (phaseName === "sales") {
      results.sales = await applySales(plan, rpc);
    }
  }
  const financeFieldContract = inspectFinanceFieldContract(
    financeFactsFromApplyResults(results),
  );
  const financePhasesEnabled = plan.enabledPhases.some((phaseName) =>
    ["outsourcing", "sales", "purchase"].includes(phaseName),
  );
  if (financePhasesEnabled && !financeFieldContract.complete) {
    throw new SourceDrivenFactError(
      `source-driven finance field contract failed: ${financeFieldContract.violations
        .slice(0, 8)
        .map((item) => `${item.factNo}.${item.field}=${item.message}`)
        .join("; ")}`,
    );
  }
  return {
    ok: true,
    mode: "apply",
    writes: true,
    simulatedOnly: true,
    realCustomerImport: false,
    directSQL: false,
    customerKey: plan.customerKey,
    datasetKey: plan.datasetKey,
    dataVersion: plan.dataVersion,
    runId: plan.runId,
    instanceKey: plan.instanceKey,
    target: plan.target,
    backendURL: plan.backendURL,
    targetAttestation: attestation,
    enabledPhases: [...plan.enabledPhases],
    lifecycleProfile: plan.lifecycleProfile,
    preflight,
    financeFieldContract,
    results,
  };
}

export function createSourceDrivenFactRPC(
  plan,
  { token, fetchImpl = fetch } = {},
) {
  const accessToken = requiredText(
    token || process.env.MANUAL_ACCEPTANCE_SOURCE_FACT_TOKEN,
    "MANUAL_ACCEPTANCE_SOURCE_FACT_TOKEN",
    8192,
  );
  let sequence = 0;
  return async ({ domain, method, params }) => {
    sequence += 1;
    const response = await fetchImpl(
      new URL(`/rpc/${domain}`, `${plan.backendURL}/`).toString(),
      {
        method: "POST",
        redirect: "error",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: `source-driven-facts-${sequence}`,
          method,
          params,
        }),
      },
    );
    if (!response.ok || response.redirected === true) {
      throw new SourceDrivenFactError(
        `${domain}.${method} HTTP ${response.status}`,
      );
    }
    return response.json();
  };
}

function parseArgs(argv) {
  const options = { apply: false, json: false, instanceKey: "PRIMARY" };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--apply") {
      options.apply = true;
      continue;
    }
    if (token === "--json") {
      options.json = true;
      continue;
    }
    if (token === "--help" || token === "-h") {
      options.help = true;
      continue;
    }
    if (token === "--instance-key") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new SourceDrivenFactError("--instance-key requires a value", 2);
      }
      options.instanceKey = normalizeInstanceKey(value);
      index += 1;
      continue;
    }
    if (token !== "--source-report") {
      throw new SourceDrivenFactError(`unknown option ${token}`, 2);
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new SourceDrivenFactError("--source-report requires a path", 2);
    }
    options.sourceReport = value;
    index += 1;
  }
  return options;
}

function usage() {
  return `Usage:
  node scripts/qa/manual-acceptance-source-driven-facts.mjs --source-report <source-apply-report.json> [--instance-key <key>] [--apply] [--json]

Without --apply this command is read-only. Apply requires the exact
MANUAL_ACCEPTANCE_SOURCE_FACT_CONFIRM value printed by sourceDrivenFactConfirmation,
plus MANUAL_ACCEPTANCE_SOURCE_FACT_TOKEN for the already-guarded target runtime.

The source report must bind datasetKey=${MANUAL_ACCEPTANCE_DATASET_KEY} and an exact
matching referenceRecords.${SOURCE_FACTS_KEY} identity. Current dataset example:
dataVersion=${SOURCE_DRIVEN_FACT_DATA_VERSION}, runId=${SOURCE_DRIVEN_FACT_RUN_ID}.`;
}

export async function runSourceDrivenFactCli(argv) {
  const options = parseArgs(argv);
  if (options.help) return { exitCode: 0, text: `${usage()}\n` };
  if (!options.sourceReport) {
    throw new SourceDrivenFactError("--source-report is required", 2);
  }
  const sourceReport = JSON.parse(
    await readFile(path.resolve(options.sourceReport), "utf8"),
  );
  const plan = buildSourceDrivenFactPlan(sourceReport, {
    instanceKey: options.instanceKey,
  });
  if (options.apply) {
    const report = await applySourceDrivenFactPlan(plan, {
      rpc: createSourceDrivenFactRPC(plan),
      confirmation: process.env.MANUAL_ACCEPTANCE_SOURCE_FACT_CONFIRM,
      targetConfirmation: process.env.MANUAL_ACCEPTANCE_TARGET_CONFIRM,
      targetAttestation: parseManualAcceptanceTargetAttestation(
        process.env.MANUAL_ACCEPTANCE_TARGET_ATTESTATION_JSON,
      ),
    });
    return {
      exitCode: 0,
      text: `${JSON.stringify(report, null, options.json ? 2 : 0)}\n`,
      plan,
      report,
    };
  }
  return {
    exitCode: plan.readyForPreflight ? 0 : 1,
    text: `${JSON.stringify(plan, null, options.json ? 2 : 0)}\n`,
    plan,
  };
}

const currentFile = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(currentFile)
) {
  runSourceDrivenFactCli(process.argv.slice(2))
    .then((result) => {
      process.stdout.write(result.text);
      process.exitCode = result.exitCode;
    })
    .catch((error) => {
      process.stderr.write(`${error?.stack || error?.message || error}\n`);
      process.exitCode =
        error instanceof SourceDrivenFactError ? error.exitCode : 1;
    });
}

function simulatedQualityChecks() {
  return [
    {
      name: "外观与约定要求",
      requirement: "符合来源订单及确认样",
      observation: "逐项检查符合约定",
      result: "PASS",
      scope: "FULL",
    },
  ];
}
