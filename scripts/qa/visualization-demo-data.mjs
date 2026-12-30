#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  MANUAL_ACCEPTANCE_DATASET_KEY,
  SCENARIO_DEMO_ORIGIN,
} from "./manual-acceptance-target-policy.mjs";
import { PERSISTENT_SCENARIO_DATASET_TARGET } from "./manual-acceptance-dataset.mjs";
import {
  resolveLocalScenarioDemoCredentials,
  runScenarioDemoCli,
} from "./scenario-demo-data.mjs";
import { manualAcceptanceFactRPCCall } from "./manual-acceptance-fact-rpc.mjs";

import { LOCAL_DEMO_ACCOUNT_SET } from "./manual-acceptance-account-identities.mjs";
import { manualAcceptanceBusinessNo } from "./manual-acceptance-source-driven-facts.mjs";
import { TASK_GROUP_BY_ROLE } from "./manual-acceptance-task-data.mjs";
import { assertSeedBusinessValues } from "./seed-business-values.mjs";
import { stableStringify } from "../lib/stable-json.mjs";

export const VISUALIZATION_DEMO_SCHEMA_VERSION =
  "plush.visualization-demo-data/v1";
export const VISUALIZATION_DEMO_RUN_ID_PATTERN = /^VIS-(\d{8})$/u;
export const VISUALIZATION_DEMO_RPC_METHODS = Object.freeze([
  "auth.admin_login",
  "masterdata.list_suppliers",
  "masterdata.list_processes",
  "masterdata.get_supplier",
  "masterdata.list_contacts_by_owner",
  "masterdata.save_supplier_with_contacts",
  "purchase.list_purchase_receipts",
  "purchase.get_purchase_invoice_check",
  "purchase.save_purchase_invoice_check",
  "production_order.get_production_cost_basis",
  "production_order.list_production_cost_reviews",
  "production_order.save_production_cost_review",
  "operational_fact.list_production_facts",
  "operational_fact.create_production_material_issue_from_order",
  "operational_fact.post_production_fact",
  "workflow.create_task",
  "workflow.block_task_action",
  "sales_order.list_sales_orders",
  "sales_order.list_sales_order_items",
  "sales_order.list_sales_order_summary",
  "sales_order.save_sales_order_with_items",
  "purchase_order.list_purchase_orders",
  "purchase_order.get_purchase_order",
  "purchase_order.list_purchase_order_items",
  "purchase_order.complete_purchase_order_terms",
  "purchase_order.save_purchase_order_with_items",
  "production_order.create_production_order",
  "production_order.get_production_order",
  "production_order.list_production_orders",
  "production_order.release_production_order",
  "production_wip.get_production_wip",
  "operational_fact.list_finance_facts",
  "inventory.list_inventory_balances",
  "workflow.list_tasks",
]);

const CUSTOMER_KEY = "yoyoosun";
const DEMO_PURCHASE_UNIT_PRICE = "3.2";
const APPLY_CONFIRM_PREFIX = "APPLY_VISUALIZATION_DEMO";

const DEFAULT_OUTPUT_ROOT = "output/qa/visualization-demo";
const DEFAULT_SOURCE_REPORT = path.join(
  "output",
  "qa",
  "manual-acceptance",
  "datasets",
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  PERSISTENT_SCENARIO_DATASET_TARGET,
  "source",
  "apply-report.json",
);

export class VisualizationDemoError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = "VisualizationDemoError";
    this.exitCode = exitCode;
  }
}

export function visualizationDemoDigest(value) {
  return createHash("sha256")
    .update(stableStringify(value))
    .digest("hex");
}

function assertDateKey(value, field = "date") {
  const text = String(value || "").trim();
  if (!/^20\d{2}-\d{2}-\d{2}$/u.test(text)) {
    throw new VisualizationDemoError(`${field} must use YYYY-MM-DD`, 2);
  }
  const parsed = new Date(`${text}T00:00:00Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== text
  ) {
    throw new VisualizationDemoError(`${field} is not a valid date`, 2);
  }
  return text;
}

function addDays(dateKey, days) {
  const value = new Date(`${assertDateKey(dateKey)}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function unixDate(dateKey) {
  return Math.floor(Date.parse(`${assertDateKey(dateKey)}T08:00:00Z`) / 1000);
}

function compact(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, nested]) => nested !== undefined),
  );
}

function requiredArray(value, field, minimum = 1) {
  if (!Array.isArray(value) || value.length < minimum) {
    throw new VisualizationDemoError(
      `${field} requires at least ${minimum} records`,
      2,
    );
  }
  return value;
}

function requiredPositiveInt(value, field) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) {
    throw new VisualizationDemoError(`${field} must be a positive integer`, 2);
  }
  return number;
}

function requiredText(value, field) {
  const text = String(value || "").trim();
  if (!text) throw new VisualizationDemoError(`${field} is required`, 2);
  return text;
}

function expectedRunID(anchorDate) {
  return `VIS-${anchorDate.replaceAll("-", "")}`;
}

function resolveRunIdentity({ anchorDate, runId }) {
  const date = assertDateKey(anchorDate, "anchorDate");
  const resolvedRunID = String(runId || expectedRunID(date)).trim();
  const match = VISUALIZATION_DEMO_RUN_ID_PATTERN.exec(resolvedRunID);
  if (!match || match[1] !== date.replaceAll("-", "")) {
    throw new VisualizationDemoError(
      "runId must be VIS-YYYYMMDD and match anchorDate",
      2,
    );
  }
  return {
    anchorDate: date,
    runId: resolvedRunID,
    visiblePrefix: `VIS-${date.slice(2).replaceAll("-", "")}`,
  };
}

function sourceIdentity(sourceReport) {
  if (
    sourceReport?.datasetKey !== MANUAL_ACCEPTANCE_DATASET_KEY ||
    sourceReport?.dataVersion !== CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION ||
    sourceReport?.runId !== CURRENT_MANUAL_ACCEPTANCE_RUN_ID ||
    sourceReport?.target !== PERSISTENT_SCENARIO_DATASET_TARGET ||
    sourceReport?.mode !== "apply"
  ) {
    throw new VisualizationDemoError(
      "visualization data requires the current scenario-demo source apply report",
      2,
    );
  }
  const refs = sourceReport.referenceRecords || {};
  const facts = refs.sourceDrivenFacts?.sourceCandidates || {};
  const suppliers = requiredArray(refs.suppliers, "referenceRecords.suppliers");
  const supplierById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  const materials = requiredArray(refs.materials, "referenceRecords.materials").filter(
    ({ supplierId }) => Number.isSafeInteger(supplierId) && supplierId > 0 && supplierById.has(supplierId),
  );
  verify(materials.length > 0, "缺少通过 supplierId 关联本批供应商的采购材料");
  return {
    customers: requiredArray(refs.customers, "referenceRecords.customers"),
    suppliers,
    supplierById,
    products: requiredArray(refs.products, "referenceRecords.products"),
    skus: requiredArray(refs.skus, "referenceRecords.skus"),
    materials,
    productionCandidates: requiredArray(
      facts.productionCandidates,
      "sourceDrivenFacts.productionCandidates",
      5,
    ),
  };
}

function salesScenario({ identity, prefix, index, label, deliveryOffset }) {
  const customer = identity.customers[(index - 1) % identity.customers.length];
  const product = identity.products[(index - 1) % identity.products.length];
  const sku =
    identity.skus.find(
      (item) => Number(item.productId) === Number(product.id),
    );
  const deliveryDate =
    deliveryOffset === null
      ? undefined
      : addDays(identity.anchorDate, deliveryOffset);
  const quantity = 200 + index * 40;
  return {
    key: label,
    expectedRisk: label,
    orderNo: `${prefix}-XS-${String(index).padStart(2, "0")}`,
    params: compact({
      order_no: `${prefix}-XS-${String(index).padStart(2, "0")}`,
      customer_id: requiredPositiveInt(customer.id, "customer.id"),
      customer_order_no: `${prefix.replaceAll("-", "")}${String(index).padStart(2, "0")}`,
      customer_snapshot: {
        code: customer.code,
        name: requiredText(customer.name, "customer.name"),
      },
      sales_owner: ["小陈", "小李", "小周", "小林", "小何"][index - 1],
      payment_method: "银行转账",
      payment_term_days: 30,
      currency: "CNY",
      tax_mode: "INCLUSIVE",
      tax_rate: "13",
      freight_terms: "EXCLUDED",
      quoted_freight_amount: "0",
      price_condition_note: "含税，运费另计",
      order_date: deliveryOffset < 0 ? addDays(identity.anchorDate, -10) : identity.anchorDate,
      planned_delivery_date: deliveryDate,
      note: deliveryDate ? "请在发货前确认装箱要求。" : "交期等客户确认。",
      items: [
        compact({
          line_no: 1,
          product_id: requiredPositiveInt(product.id, "product.id"),
          product_sku_id: requiredPositiveInt(sku.id, "sku.id"),
          unit_id: requiredPositiveInt(product.unitId, "product.unitId"),
          requested_product_name: product.name,
          customer_product_no: `${prefix}-KH-${String(index).padStart(2, "0")}`,
          order_category: "NEW",
          product_code_snapshot: product.code,
          product_name_snapshot: product.name,
          ordered_quantity: String(quantity),
          unit_price: "20",
          amount: String(quantity * 20),
          planned_delivery_date: deliveryDate,
          note: "按客户货号分箱。",
        }),
      ],
    }),
  };
}

function purchaseScenario({
  identity,
  prefix,
  index,
  label,
  arrivalOffset,
  confirmed,
}) {
  const material = identity.materials[(index - 1) % identity.materials.length];
  const supplier = identity.supplierById.get(material.supplierId);
  const arrivalDate =
    arrivalOffset === null
      ? undefined
      : addDays(identity.anchorDate, arrivalOffset);
  const quantity = 500 + index * 50;
  return {
    key: label,
    expectedRisk: label,
    orderNo: `${prefix}-CG-${String(index).padStart(2, "0")}`,
    params: compact({
      purchase_order_no: `${prefix}-CG-${String(index).padStart(2, "0")}`,
      supplier_id: requiredPositiveInt(supplier.id, "supplier.id"),
      supplier_purchase_order_no: `${prefix.replaceAll("-", "")}CG${String(index).padStart(2, "0")}`,
      supplier_snapshot: {
        code: supplier.code,
        name: requiredText(supplier.name, "supplier.name"),
      },
      contract_party_snapshot: {
        buyerCompany: "永绅玩具工厂",
        buyerContact: "采购部",
      },
      currency: "CNY",
      payment_method: "银行转账",
      payment_term_days: 30,
      invoice_required: true,
      invoice_category: "VAT_SPECIAL_13",
      purchase_date: addDays(identity.anchorDate, -9 - index),
      expected_arrival_date: arrivalDate,
      supplier_confirmed_arrival_date: confirmed ? arrivalDate : undefined,
      delivery_address: "收货路 1 号",
      note: confirmed ? "供应商已确认送货日期。" : "送货前请联系仓库。",
      items: [
        compact({
          line_no: 1,
          material_id: requiredPositiveInt(material.id, "material.id"),
          unit_id: requiredPositiveInt(material.unitId, "material.unitId"),
          material_code_snapshot: material.code,
          material_name_snapshot: material.name,
          purchased_quantity: String(quantity),
          unit_price: DEMO_PURCHASE_UNIT_PRICE,
          amount: decimal(BigInt(quantity) * units(DEMO_PURCHASE_UNIT_PRICE)),
          expected_arrival_date: arrivalDate,
          note: "到货时按批次核对数量。",
        }),
      ],
    }),
  };
}

function productionItem(candidate, lineNo, { routed }) {
  const item = candidate.item || {};
  const bom = candidate.bom || {};
  return compact({
    line_no: lineNo,
    product_id: requiredPositiveInt(
      item.productId,
      "production item.productId",
    ),
    product_sku_id: requiredPositiveInt(
      item.productSkuId,
      "production item.productSkuId",
    ),
    unit_id: requiredPositiveInt(item.unitId, "production item.unitId"),
    planned_quantity: String(20 + lineNo * 10),
    bom_header_id: requiredPositiveInt(bom.id, "production item.bom.id"),
    route_code: "PLUSH_SEW_HAND_V1",
    customer_inspection_required: routed ? lineNo % 2 === 0 : false,
    note: routed ? "分批交接并核对工序数量。" : "按用料清单领料。",
  });
}

function productionScenario({
  identity,
  prefix,
  index,
  label,
  startOffset,
  endOffset,
  release,
  routed,
}) {
  const plannedStart =
    startOffset === null
      ? undefined
      : unixDate(addDays(identity.anchorDate, startOffset));
  const plannedEnd =
    endOffset === null
      ? undefined
      : unixDate(addDays(identity.anchorDate, endOffset));
  const candidates = routed
    ? identity.productionCandidates.slice(0, 5)
    : [
        identity.productionCandidates[
          (index - 1) % identity.productionCandidates.length
        ],
      ];
  const orderNo = `${prefix}-SC-${String(index).padStart(2, "0")}`;
  return {
    key: label,
    expectedStatus: release ? "RELEASED" : "DRAFT",
    orderNo,
    release,
    routed,
    params: compact({
      order_no: orderNo,
      planned_start_at: plannedStart,
      planned_end_at: plannedEnd,
      note: routed
        ? "五款分开排产，逐款交接。"
        : "开工前确认物料齐套。",
      items: candidates.map((candidate, offset) =>
        productionItem(candidate, offset + 1, { routed }),
      ),
      idempotency_key: `visualization-demo:${identity.runId}:production:${index}:create`,
    }),
    releaseIdempotencyKey: `visualization-demo:${identity.runId}:production:${index}:release`,
  };
}

export function buildVisualizationDemoPlan(sourceReport, options = {}) {
  const anchorDate =
    options.anchorDate || new Date().toISOString().slice(0, 10);
  const runIdentity = resolveRunIdentity({
    anchorDate,
    runId: options.runId,
  });
  const references = sourceIdentity(sourceReport);
  const identity = { ...runIdentity, ...references };
  const salesDefinitions = [
    ["overdue", -5],
    ["today", 0],
    ["dueSoon", 3],
    ["future", 14],
    ["unscheduled", null],
  ];
  const purchaseDefinitions = [
    ["overdue", -4, false],
    ["today", 0, false],
    ["dueSoonConfirmed", 4, true],
    ["future", 15, false],
    ["unscheduled", null, false],
  ];
  const productionDefinitions = [
    ["overdue", -10, -2, true, false],
    ["today", -5, 0, true, false],
    ["dueSoon", -2, 4, true, false],
    ["future", 2, 16, true, false],
    ["unscheduled", null, null, true, false],
    ["draft", 1, 6, false, false],
    ["processOverview", -1, 7, true, true],
  ];
  const base = {
    schemaVersion: VISUALIZATION_DEMO_SCHEMA_VERSION,
    datasetKey: "visualization-demo",
    sourceDataset: {
      datasetKey: sourceReport.datasetKey,
      dataVersion: sourceReport.dataVersion,
      runId: sourceReport.runId,
      target: sourceReport.target,
    },
    target: PERSISTENT_SCENARIO_DATASET_TARGET,
    backendURL: SCENARIO_DEMO_ORIGIN,
    ...runIdentity,
    simulatedOnly: true,
    directDatabaseWrite: false,
    frontendFixture: false,
    records: {
      supplierIds: references.suppliers.map(({ id }) => requiredPositiveInt(id, "supplier.id")),
      tasks: dailyTasks(runIdentity),
      periods: [addDays(anchorDate.slice(0, 7) + "-01", -1).slice(0, 7), anchorDate.slice(0, 7)],
      costPurchaseTerms: { currency: "CNY", unit_price: DEMO_PURCHASE_UNIT_PRICE },
      issues: ["01", "02"].map((suffix) => ({
        fact_no: `${runIdentity.visiblePrefix}-LL-${suffix}`,
        idempotency_key: `${runIdentity.runId}:issue:${suffix}`,
        occurred_at: unixDate(anchorDate),
        note: "按裁床备料单领料，月末清点在制品。",
      })),
      invoiceChecks: ["matched", "difference"],
      help: "retired",

      salesOrders: salesDefinitions.map(([label, offset], index) =>
        salesScenario({
          identity,
          prefix: runIdentity.visiblePrefix,
          index: index + 1,
          label,
          deliveryOffset: offset,
        }),
      ),
      purchaseOrders: purchaseDefinitions.map(
        ([label, offset, confirmed], index) =>
          purchaseScenario({
            identity,
            prefix: runIdentity.visiblePrefix,
            index: index + 1,
            label,
            arrivalOffset: offset,
            confirmed,
          }),
      ),
      productionOrders: productionDefinitions.map(
        ([label, start, end, release, routed], index) =>
          productionScenario({
            identity,
            prefix: runIdentity.visiblePrefix,
            index: index + 1,
            label,
            startOffset: start,
            endOffset: end,
            release,
            routed,
          }),
      ),
    },
    retainedServerCoverage: {
      financeFactsMinimum: 80,
      financeRequiredTypes: ["RECEIVABLE", "PAYABLE"],
      inventoryBalancesMinimum: 100,
      inventoryWarehousesMinimum: 2,
      workflowTasksMinimum: 180,
    },
  };
  for (const group of ["salesOrders", "purchaseOrders", "productionOrders"]) {
    for (const spec of base.records[group]) assertSeedBusinessValues(spec.params);
  }
  const planDigest = visualizationDemoDigest(base);
  return Object.freeze({
    ...base,
    planDigest,
    expectedConfirmation: [
      APPLY_CONFIRM_PREFIX,
      PERSISTENT_SCENARIO_DATASET_TARGET,
      runIdentity.runId,
      planDigest,
    ].join(":"),
  });
}

async function rpcCall({
  backendURL,
  token,
  domain,
  method,
  params = {},
  fetchImpl,
}) {
  if (!VISUALIZATION_DEMO_RPC_METHODS.includes(`${domain}.${method}`)) {
    throw new VisualizationDemoError(`undeclared RPC ${domain}.${method}`);
  }
  const data = await manualAcceptanceFactRPCCall({
    backendURL,
    domain,
    method,
    params,
    token,
    fetchImpl,
  });
  return data;
}

async function loginAdmin(plan, { environment, fetchImpl }) {
  const { adminPassword } = resolveLocalScenarioDemoCredentials(environment);
  const data = await rpcCall({
    backendURL: plan.backendURL,
    domain: "auth",
    method: "admin_login",
    params: { username: "admin", password: adminPassword },
    fetchImpl,
  });
  if (data?.is_super_admin !== true || data?.disabled === true) {
    throw new VisualizationDemoError(
      "visualization data writer requires the enabled local super admin",
      2,
    );
  }
  const token = String(data.access_token || data.token || "").trim();
  if (!token) throw new VisualizationDemoError("admin login returned no token");
  return token;
}

function withCustomer(params = {}) {
  return { customer_key: CUSTOMER_KEY, ...params };
}

async function exactSourceOrder({
  plan,
  token,
  domain,
  listMethod,
  listKey,
  businessField,
  businessNo,
  fetchImpl,
}) {
  const data = await rpcCall({
    backendURL: plan.backendURL,
    token,
    domain,
    method: listMethod,
    params: withCustomer({ keyword: businessNo, lifecycle_scope: "all", limit: 50, offset: 0 }),
    fetchImpl,
  });
  const matches = (Array.isArray(data?.[listKey]) ? data[listKey] : []).filter(
    (item) => String(item?.[businessField] || "") === businessNo,
  );
  if (matches.length > 1) {
    throw new VisualizationDemoError(`${businessNo} has duplicate server rows`);
  }
  return matches[0] || null;
}

function comparablePlannedValue(value, key) {
  if (value == null || value === "") return "";
  if (key.endsWith("_date")) {
    if (typeof value === "number") {
      return new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(value * 1000));
    }
    return String(value).slice(0, 10);
  }
  if (/^(?:[0-9]+)(?:[.][0-9]+)?$/u.test(String(value))) {
    const [whole, fraction = ""] = String(value).split(".");
    const digits = fraction.replace(/0+$/u, "");
    return whole.replace(/^0+(?=[0-9])/u, "") + (digits ? `.${digits}` : "");
  }
  return value;
}

export function assertVisualizationOrderMatchesPlan(order, items, params) {
  const check = (actual, expected, label) => {
    for (const [key, value] of Object.entries(expected)) {
      if (["items", "idempotency_key", "customer_key"].includes(key)) continue;
      if (value && typeof value === "object") {
        check(actual?.[key], value, `${label}.${key}`);
      } else if (
        comparablePlannedValue(actual?.[key], key) !==
        comparablePlannedValue(value, key)
      ) {
        throw new VisualizationDemoError(
          `${label}.${key} conflicts with the current plan`,
        );
      }
    }
  };
  check(order, params, String(params.order_no || params.purchase_order_no));
  if (items.length !== params.items.length)
    throw new VisualizationDemoError(
      "order item count conflicts with the current plan",
    );
  for (const expected of params.items) {
    const matches = items.filter(
      (item) => Number(item.line_no) === Number(expected.line_no),
    );
    if (matches.length !== 1)
      throw new VisualizationDemoError(
        "order line identity conflicts with the current plan",
      );
    check(matches[0], expected, `line ${expected.line_no}`);
  }
}

async function ensureSourceOrders({ plan, token, domain, specs, fetchImpl }) {
  const sales = domain === "sales_order";
  const listMethod = sales ? "list_sales_orders" : "list_purchase_orders";
  const listKey = sales ? "sales_orders" : "purchase_orders";
  const businessField = sales ? "order_no" : "purchase_order_no";
  const saveMethod = sales
    ? "save_sales_order_with_items"
    : "save_purchase_order_with_items";
  const itemMethod = sales
    ? "list_sales_order_items"
    : "list_purchase_order_items";
  const itemKey = sales ? "sales_order_items" : "purchase_order_items";
  const foreignKey = sales ? "sales_order_id" : "purchase_order_id";
  const results = [];
  for (const spec of specs) {
    let order = await exactSourceOrder({
      plan,
      token,
      domain,
      listMethod,
      listKey,
      businessField,
      businessNo: spec.orderNo,
      fetchImpl,
    });
    let action = "reuse";
    if (!order) {
      const created = await rpcCall({
        backendURL: plan.backendURL,
        token,
        domain,
        method: saveMethod,
        params: withCustomer(spec.params),
        fetchImpl,
      });
      order = created?.[sales ? "sales_order" : "purchase_order"];
      action = "create";
    }
    const id = requiredPositiveInt(order?.id, `${spec.orderNo}.id`);
    if (action === "create") {
      order = await exactSourceOrder({
        plan, token, domain, listMethod, listKey, businessField, businessNo: spec.orderNo, fetchImpl,
      });
      if (order?.id !== id) throw new VisualizationDemoError(`${spec.orderNo} readback failed`);
    }
    const status = String(order.lifecycle_status || "").toUpperCase();
    if (status !== "DRAFT") {
      throw new VisualizationDemoError(
        `${spec.orderNo} expected DRAFT, got ${status || "missing"}`,
      );
    }
    const itemData = await rpcCall({
      backendURL: plan.backendURL,
      token,
      domain,
      method: itemMethod,
      params: withCustomer({ [foreignKey]: id, limit: 50, offset: 0 }),
      fetchImpl,
    });
    const items = Array.isArray(itemData?.[itemKey]) ? itemData[itemKey] : [];
    if (items.length !== spec.params.items.length) {
      throw new VisualizationDemoError(
        `${spec.orderNo} item count drifted: ${items.length}`,
      );
    }
    assertVisualizationOrderMatchesPlan(order, items, spec.params);
    results.push({ action, id, businessNo: spec.orderNo, status });
  }
  return results;
}

async function exactProductionOrder({ plan, token, orderNo, fetchImpl }) {
  const data = await rpcCall({
    backendURL: plan.backendURL,
    token,
    domain: "production_order",
    method: "list_production_orders",
    params: { keyword: orderNo, lifecycle_scope: "all", limit: 50, offset: 0 },
    fetchImpl,
  });
  const matches = (
    Array.isArray(data?.production_orders) ? data.production_orders : []
  ).filter((item) => String(item?.order_no || "") === orderNo);
  if (matches.length > 1) {
    throw new VisualizationDemoError(`${orderNo} has duplicate server rows`);
  }
  return matches[0] || null;
}

async function getProductionOrder({ plan, token, id, fetchImpl }) {
  return rpcCall({
    backendURL: plan.backendURL,
    token,
    domain: "production_order",
    method: "get_production_order",
    params: { production_order_id: id },
    fetchImpl,
  });
}

async function ensureProductionOrders({ plan, token, fetchImpl }) {
  const results = [];
  for (const spec of plan.records.productionOrders) {
    let order = await exactProductionOrder({
      plan,
      token,
      orderNo: spec.orderNo,
      fetchImpl,
    });
    let action = "reuse";
    if (!order) {
      const created = await rpcCall({
        backendURL: plan.backendURL,
        token,
        domain: "production_order",
        method: "create_production_order",
        params: spec.params,
        fetchImpl,
      });
      order = created?.production_order;
      action = "create";
    }
    let aggregate = await getProductionOrder({
      plan,
      token,
      id: requiredPositiveInt(order?.id, `${spec.orderNo}.id`),
      fetchImpl,
    });
    order = aggregate.production_order;
    assertVisualizationOrderMatchesPlan(
      order,
      aggregate.production_order_items || [],
      spec.params,
    );
    if (spec.release && String(order?.status || "").toUpperCase() === "DRAFT") {
      aggregate = await rpcCall({
        backendURL: plan.backendURL,
        token,
        domain: "production_order",
        method: "release_production_order",
        params: {
          production_order_id: order.id,
          expected_version: requiredPositiveInt(
            order.version,
            `${spec.orderNo}.version`,
          ),
          idempotency_key: spec.releaseIdempotencyKey,
        },
        fetchImpl,
      });
      aggregate = await getProductionOrder({ plan, token, id: order.id, fetchImpl });
      order = aggregate.production_order;
      assertVisualizationOrderMatchesPlan(order, aggregate.production_order_items, spec.params);
      action = action === "create" ? "create+release" : "release";
    }
    const status = String(order?.status || "").toUpperCase();
    if (status !== spec.expectedStatus) {
      throw new VisualizationDemoError(
        `${spec.orderNo} expected ${spec.expectedStatus}, got ${status || "missing"}`,
      );
    }
    const items = Array.isArray(aggregate?.production_order_items)
      ? aggregate.production_order_items
      : [];
    if (items.length !== spec.params.items.length) {
      throw new VisualizationDemoError(
        `${spec.orderNo} item count drifted: ${items.length}`,
      );
    }
    results.push({
      action,
      id: order.id,
      businessNo: spec.orderNo,
      status,
      routed: spec.routed,
    });
  }
  return results;
}

async function listAll({
  plan,
  token,
  domain,
  method,
  listKey,
  params = {},
  customerScoped = true,
  fetchImpl,
}) {
  return readPages(`${domain}.${method}`, listKey, (page) => rpcCall({
    backendURL: plan.backendURL, token, domain, method, fetchImpl,
    params: customerScoped ? withCustomer({ ...params, ...page }) : { ...params, ...page },
  }));
}

async function readPages(name, listKey, read) {
  const rows = [];
  for (let page = 0; page < 100; page += 1) {
    const data = await read({ limit: 200, offset: rows.length });
    const pageRows = requiredArray(data?.[listKey], listKey, 0);
    if (!Number.isSafeInteger(data.total) || data.total < rows.length + pageRows.length) {
      throw new VisualizationDemoError(`${listKey} total is invalid`);
    }
    rows.push(...pageRows);
    if (rows.length === data.total) return rows;
    if (pageRows.length === 0) {
      throw new VisualizationDemoError(
        `${name} pagination stalled`,
      );
    }
  }
  throw new VisualizationDemoError(`${name} exceeded 100 pages`);
}

function dailyTasks({ runId, anchorDate }) {
  const roles = [
    ["boss", "sales", "核定重点订单的交付顺序"],
    ["sales", "sales", "向客户确认装箱与交货要求"],
    ["purchase", "purchase", "跟进供应商送货安排"],
    ["production", "production", "确认车缝班组与交接数量"],
    ["warehouse", "purchase", "预留卸货位置并核对到货清单"],
    ["finance", "purchase", "核对付款条件与开票信息"],
    ["pmc", "production", "核对开工日期与物料齐套情况"],
    ["quality", "production", "安排首件检查并核对确认样"],
    ["engineering", "sales", "复核样品尺寸和用料要求"],
  ];
  const windows = [[0, 18], [1, 10], [3, 15], [10, 15]];
  const reasons = {
    sales: "客户尚未确认外箱唛头，等回签后安排装箱。",
    purchase: "供应商尚未确认染色批次，等色卡核准后安排送货。",
  };
  return roles.flatMap(([role, source, title]) => {
    const schedule = reasons[role] ? [...windows, [3, 16]] : windows;
    return schedule.map(([offset, hour], index) => {
      const date = addDays(anchorDate, offset);
      const code = `${runId}-GJ-${role.toUpperCase()}-${index + 1}`;
      const reason = index === windows.length ? reasons[role] : null;
      const params = {
        task_code: code,
        task_group: TASK_GROUP_BY_ROLE[role],
        task_name: title,
        task_status_key: "ready",
        owner_role_key: role,
        owner_pool_key: role,
        priority: offset <= 1 ? 10 : 0,
        due_at: Date.parse(`${date}T${hour}:00:00+08:00`) / 1000,
        payload: { business_summary: title },
        idempotency_key: `${code}:create`,
      };
      assertSeedBusinessValues({ params, reason });
      return { source, index, params, reason };
    });
  });
}

function verify(condition, message) {
  if (!condition) throw new VisualizationDemoError(message);
}

function fields(record, names) {
  return Object.fromEntries(names.map((key) => {
    verify(record && Object.hasOwn(record, key), `读回缺少 ${key}`);
    return [key, record[key]];
  }));
}

function matchFields(record, expected, label) {
  for (const [key, value] of Object.entries(expected)) {
    verify(visualizationDemoDigest(record?.[key] ?? null) === visualizationDemoDigest(value),
      `${label} 的 ${key} 与计划不符`);
  }
}

function byId(a, b) {
  return a.id - b.id;
}

async function supplierCapabilities({ plan, call, list }) {
  const suppliers = await list("admin", "masterdata.list_suppliers", "suppliers");
  const processes = (await list("admin", "masterdata.list_processes", "processes"))
    .filter((row) => row.is_active && row.outsourcing_enabled).sort(byId);
  requiredArray(processes, "启用的委外工序");
  const selected = suppliers.filter((row) => plan.records.supplierIds.includes(row.id) &&
    row.is_active && ["outsourcing", "mixed"].includes(row.supplier_type)).sort(byId).slice(0, 2);
  verify(new Set(selected.map((row) => row.id)).size === 2, "本批委外供应商不足两家");
  const results = [];
  for (const { id, code, name, supplier_type } of selected) {
    const read = async () => {
      const { supplier } = await call("admin", "masterdata.get_supplier", { id });
      matchFields(supplier, { id, code, name, supplier_type, is_active: true }, code);
      verify(Number.isSafeInteger(supplier.default_payment_term_days) && supplier.default_payment_term_days >= 0,
        `${code} 缺少有效的默认付款周期`);
      const contacts = await list("admin", "masterdata.list_contacts_by_owner", "contacts",
        { owner_type: "SUPPLIER", owner_id: id, active_only: false });
      const rows = contacts.sort(byId).map((contact) => {
        matchFields(contact, { owner_type: "SUPPLIER", owner_id: id }, code);
        requiredPositiveInt(contact.id, "contact.id");
        verify(typeof contact.is_active === "boolean", "联系人启停状态不完整");
        return fields(contact, ["id", "name", "title", "phone", "mobile", "email", "note", "is_primary", "is_active"]);
      });
      verify(!supplier.primary_contact?.id || rows.some((row) =>
        row.id === supplier.primary_contact.id && row.is_active && row.is_primary), "缺少主联系人");
      return {
        ...fields(supplier, ["id", "code", "name", "short_name", "supplier_type", "address", "tax_no",
          "default_payment_term_days", "default_payment_method", "default_invoice_required", "default_invoice_category", "note"]),
        process_ids: requiredArray(supplier.process_ids, "process_ids", 0).sort((a, b) => a - b),
        contacts: rows,
      };
    };
    const before = await read();
    // 能力清单会限制后续加工合同。空清单首次填写时保留全部可委外工序，已有清单不扩权。
    const active = processes.map((row) => requiredPositiveInt(row.id, "process.id"));
    const update = before.process_ids.length === 0;
    const process_ids = update ? active : before.process_ids;
    verify(process_ids.some((key) => active.includes(key)), `${code} 已有能力均停用，请核对`);
    if (update) {
      // 聚合保存会重新启用传入的联系人。停用行只参加前后比对。
      const contacts = before.contacts.filter((row) => row.is_active)
        .map(({ is_active, ...contact }) => contact);
      await call("admin", "masterdata.save_supplier_with_contacts", { ...before, process_ids, contacts });
      matchFields(await read(), { ...before, process_ids }, code);
    }
    results.push({ id, code, processIds: process_ids, action: update ? "save" : "reuse" });
  }
  return results;
}

async function collaborationTasks({ plan, orders, call, list }) {
  const read = async () => {
    const tasks = await list("admin", "workflow.list_tasks", "tasks", { keyword: plan.runId + "-GJ-" });
    const indexed = new Map(tasks.map((task) => [task.task_code, task]));
    verify(indexed.size === tasks.length, "岗位任务编码重复");
    return indexed;
  };
  const existing = await read();
  const results = [];
  for (const { source, index, params, reason } of plan.records.tasks) {
    const order = orders[source][index];
    const { idempotency_key, task_status_key, payload, ...identity } = params;
    const expected = {
      ...identity, source_type: source + "_order",
      source_id: requiredPositiveInt(order.id, "任务来源"), source_no: order.businessNo,
    };
    const code = params.task_code;
    const prior = existing.get(code);
    const task = prior || (await call("admin", "workflow.create_task", {
      ...expected, idempotency_key, task_status_key, payload,
    })).task;
    matchFields(task, expected, code);
    matchFields(task.payload, payload, code);
    const id = requiredPositiveInt(task.id, code);
    if (reason && task.task_status_key === "ready") {
      verify(task.version === 1 && !task.assignee_id, `${code} 已被人工处理`);
      await call(params.owner_role_key, "workflow.block_task_action", {
        task_id: id, expected_version: task.version, action_key: "block",
        idempotency_key: code + ":block", reason, payload: {},
      });
    }
    results.push({ ...expected, id, task_status_key: reason ? "blocked" : "ready", blocked_reason: reason });
  }
  const actual = await read();
  return results.map((expected) => {
    const task = actual.get(expected.task_code);
    matchFields(task, expected, expected.task_code);
    matchFields(task.payload, { business_summary: expected.task_name }, expected.task_code);
    return fields(task, ["id", "task_code", "owner_role_key", "task_status_key", "due_at", "source_no"]);
  });
}

// 金额和数量在接口中是十进制字符串。发票按六位四舍五入，期末在制沿用服务端已舍入的材料金额。
const SCALE = 1000000n;

function units(text) {
  verify(typeof text === "string" && /^\d{1,14}(?:\.\d{1,6})?$/u.test(text), "金额或数量格式不正确");
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, "0"));
}

function decimal(value) {
  const fraction = String(value % SCALE).padStart(6, "0").replace(/0+$/u, "");
  return String(value / SCALE) + (fraction ? "." + fraction : "");
}

function batchPrefix(plan, code) {
  return manualAcceptanceBusinessNo({
    dataVersion: plan.sourceDataset.dataVersion, code, sequence: 1,
  }).slice(0, -3);
}

async function invoiceChecks({ plan, call, list }) {
  const prefix = batchPrefix(plan, "PR");
  const receipts = await list("finance", "purchase.list_purchase_receipts", "purchase_receipts",
    { status: "POSTED", keyword: prefix });
  const results = [];
  for (const receipt of receipts.sort(byId)) {
    if (receipt.status !== "POSTED" || !receipt.receipt_no.startsWith(prefix) ||
      !receipt.purchase_order_id || !receipt.supplier_id || !receipt.posted_lines) continue;
    const receipt_id = requiredPositiveInt(receipt.id, "receipt.id");
    const read = () => call("finance", "purchase.get_purchase_invoice_check", { receipt_id });
    const before = await read();
    matchFields(before, { receipt_no: receipt.receipt_no }, receipt.receipt_no);
    const lines = requiredArray(before.lines, "收货明细");
    const kind = plan.records.invoiceChecks[results.length];
    const invoice_no = "FP" + String(receipt_id).padStart(10, "0");
    const own = before.items.some((item) => item.invoice_no === invoice_no);
    if (before.revision > 0 && !own) continue;
    if (!own && lines.some((line) => line.receipt_price == null || units(line.received) === 0n ||
        (kind === "matched" && line.differences.length))) continue;
    const items = lines.map((line, index) => {
      const price = units(line.receipt_price) + (kind === "difference" && index === 0 ? 100000n : 0n);
      return {
        receipt_item_id: requiredPositiveInt(line.receipt_item_id, "receipt_item_id"),
        invoice_no, quantity: line.received, unit_price: decimal(price),
        amount: decimal((units(line.received) * price + SCALE / 2n) / SCALE),
      };
    });
    const expected = {
      invoice_supplier: requiredText(before.supplier_name, "销方"),
      invoice_currency: requiredText(before.currency, "币种"), items,
    };
    if (!own) {
      verify(before.revision === 0 && !before.items.length, "收货核对版本异常");
      await call("finance", "purchase.save_purchase_invoice_check", {
        ...expected, receipt_id, expected_revision: 0, idempotency_key: "invoice:" + receipt.receipt_no,
      });
    }
    const check = await read();
    matchFields(check, { ...expected, revision: 1, receipt_no: receipt.receipt_no }, receipt.receipt_no);
    const differences = [...check.differences, ...requiredArray(check.lines, "核对行").flatMap((line) => line.differences)];
    verify(check.lines.length === lines.length && (kind === "matched" ? differences.length === 0 :
      differences.some((message) => message.includes("发票与入库单价不符"))), "三单核对差异不符");
    results.push({ receipt_id, receiptNo: receipt.receipt_no, kind, revision: check.revision, differences: differences.length });
    if (results.length === plan.records.invoiceChecks.length) break;
  }
  verify(new Set(results.map((row) => row.receipt_id)).size === 2, "本批可核对的已入库收货单不足两张");
  return results;
}

function monthOf(seconds) {
  return comparablePlannedValue(requiredPositiveInt(seconds, "业务时间"), "business_date").slice(0, 7);
}

async function issueMaterials({ plan, orders, call, list }) {
  const period = plan.records.periods[1];
  const candidates = [];
  const issueOrders = plan.records.issues.map((_, index) => plan.records.productionOrders[index].orderNo);
  for (const order of orders.production.filter((row) => row.status === "RELEASED" && issueOrders.includes(row.businessNo))) {
    const data = await call("warehouse", "production_order.get_production_order", { production_order_id: order.id });
    matchFields(data.production_order, { id: order.id, order_no: order.businessNo, status: "RELEASED" }, order.businessNo);
    if (data.material_requirements_state !== "READY" || monthOf(data.production_order.released_at) !== period) continue;
    for (const line of requiredArray(data.production_material_requirements, "冻结用料").sort(byId)) {
      verify(line.production_order_id === order.id, "领料来源工单不符");
      candidates.push({ order, line });
    }
  }
  const issued = [];
  const read = async (fact_no) => {
    const facts = await list("warehouse", "operational_fact.list_production_facts", "production_facts", { keyword: fact_no });
    const matches = facts.filter((row) => row.fact_no === fact_no);
    verify(matches.length <= 1, `${fact_no} 领料单重复`);
    return matches[0];
  };
  for (const [index, spec] of plan.records.issues.entries()) {
    let fact = await read(spec.fact_no);
    // 先认领既有事实，库存已经扣减时也不能改选另一批次或工单。
    const available = candidates.filter(({ order }) => order.businessNo === issueOrders[index]);
    let selected = fact && available.find(({ order, line }) =>
      order.id === fact.source_id && line.id === fact.source_line_id);
    let stock = fact;
    if (!fact) {
      const balances = (await list("warehouse", "inventory.list_inventory_balances", "inventory_balances",
        { subject_type: "MATERIAL" })).sort(byId);
      for (const candidate of available) {
        const { line } = candidate;
        if (units(line.planned_quantity) === 0n || units(line.remaining_quantity) < units(line.planned_quantity)) continue;
        const quantity = units(line.planned_quantity);
        stock = balances.find((row) => row.subject_type === "MATERIAL" && row.subject_id === line.material_id &&
          row.unit_id === line.unit_id && Number.isSafeInteger(row.warehouse_id) && row.warehouse_id > 0 &&
          Number.isSafeInteger(row.lot_id) && row.lot_id > 0 && row.lot_status === "ACTIVE" &&
          units(row.pending_inspection_quantity) === 0n && units(row.available_quantity) >= quantity &&
          units(row.issuable_quantity) >= quantity);
        if (stock) {
          selected = candidate;
          break;
        }
      }
    }
    verify(selected, `${spec.fact_no} 缺少同月下达、用料匹配且库存充足的工单，或既有来源冲突`);
    const { order, line } = selected;
    const allocation = {
      quantity: line.planned_quantity,
      warehouse_id: requiredPositiveInt(stock.warehouse_id, "warehouse_id"),
      lot_id: requiredPositiveInt(stock.lot_id, "lot_id"),
    };
    const expected = {
      ...spec, ...allocation, fact_type: "MATERIAL_ISSUE", subject_type: "MATERIAL",
      subject_id: line.material_id, unit_id: line.unit_id, source_type: "PRODUCTION_ORDER",
      source_id: order.id, source_line_id: line.id,
    };
    if (!fact) {
      const created = await call("warehouse", "operational_fact.create_production_material_issue_from_order", {
        ...spec, ...allocation, production_order_id: order.id,
        production_order_item_id: requiredPositiveInt(line.production_order_item_id, "工单行"),
        production_order_material_requirement_id: requiredPositiveInt(line.id, "用料行"),
      });
      fact = await read(spec.fact_no);
      verify(fact?.id === created.production_fact.id, "领料草稿读回失败");
    }
    matchFields(fact, expected, spec.fact_no);
    const id = requiredPositiveInt(fact.id, "领料单");
    if (fact.status === "DRAFT") {
      verify(fact.version === 1, "领料草稿已被修改");
      await call("warehouse", "operational_fact.post_production_fact", { id, expected_version: fact.version });
      fact = await read(spec.fact_no);
    }
    matchFields(fact, { ...expected, id, status: "POSTED" }, spec.fact_no);
    verify(monthOf(fact.occurred_at) === period && monthOf(fact.posted_at) === period, "领料发生月或过账月不符");
    issued.push(fields(fact, ["id", "fact_no", "source_id", "source_line_id", "lot_id", "quantity", "posted_at"]));
  }
  return issued;
}

// 只给本批 facts 为备料创建的单行采购单补价。成本行键按用料行、批次、渠道组成。
// 先核完工单所需的全部来源，再逐单提交，避免给无法核对的候选工单零散补价。
async function costPriceCommands({ plan, call, list }, period, missing) {
  const prefix = batchPrefix(plan, "PR");
  const commands = new Map();
  for (const row of missing) {
    const lotID = Number(/^[1-9]\d*:([1-9]\d*):.+$/u.exec(row.key)?.[1]);
    if (!Number.isSafeInteger(lotID) || lotID <= 0) return null;
    const receipts = await list("finance", "purchase.list_purchase_receipts", "purchase_receipts",
      { status: "POSTED", lot_id: lotID });
    if (receipts.length !== 1) return null;
    const [receipt] = receipts;
    if (receipt.status !== "POSTED" || monthOf(receipt.posted_at) > period ||
        receipt.items.length !== 1 || !receipt.receipt_no.startsWith(prefix)) return null;
    const [line] = receipt.items;
    const sequence = receipt.receipt_no.slice(prefix.length);
    if (!/^\d{3}$/u.test(sequence) || Number(sequence) < 10 ||
        receipt.purchase_order_no !== prefix + (1000 + Number(sequence)) ||
        !plan.records.supplierIds.includes(receipt.supplier_id) ||
        !line.posted || line.lot_id !== lotID || line.lot_no !== row.lot ||
        line.unit_price !== null || line.amount !== null || line.price_confirmed_later !== false) return null;
    const id = requiredPositiveInt(receipt.purchase_order_id, "采购来源");
    const { purchase_order: source } = await call("purchase", "purchase_order.get_purchase_order", { id });
    const { currency, unit_price } = plan.records.costPurchaseTerms;
    if (source.currency !== currency || !["approved", "closed"].includes(source.lifecycle_status)) return null;
    matchFields(source, { id, purchase_order_no: receipt.purchase_order_no, supplier_id: receipt.supplier_id }, row.lot);
    const items = await list("purchase", "purchase_order.list_purchase_order_items", "purchase_order_items",
      { purchase_order_id: id });
    if (items.length !== 1) return null;
    const [item] = items;
    matchFields(item, { id: requiredPositiveInt(line.purchase_order_item_id, "采购行"), purchase_order_id: id,
      material_id: line.material_id, unit_id: line.unit_id, purchased_quantity: line.quantity }, row.lot);
    if (!["open", "closed"].includes(item.line_status) || item.unit_price !== null || item.amount !== null) return null;
    commands.set(id, {
      id, expected_version: requiredPositiveInt(source.version, "采购单版本"),
      idempotency_key: `${plan.runId}:cost-terms:${id}`,
      ...fields(source, ["expected_arrival_date", "supplier_confirmed_arrival_date"]),
      items: [{ id: item.id, unit_price, ...fields(item, ["expected_arrival_date"]) }],
    });
  }
  return commands.values();
}

const VIS_LABOR_SOURCE = "按车间计件汇总表核定";

async function costReview(ctx, period, order, { issue, save = true, requireFinished = false } = {}) {
  const { call, plan } = ctx;
  const query = { period, production_order_id: order.id };
  const read = async (method, extra = {}) => {
    const { reviews } = await call("finance", "production_order." + method, { ...query, ...extra });
    requiredArray(reviews, method, 0);
    for (const row of reviews) {
      matchFields(row, { ...query, order_no: order.order_no }, method);
      verify(/^[a-f0-9]{64}$/u.test(row.basis), "成本来源摘要无效");
    }
    return reviews;
  };
  const preview = async (input) => {
    const rows = await read("get_production_cost_basis", { input });
    verify(rows.length === 1, "工单成本来源不唯一");
    return rows[0];
  };
  const history = () => read("list_production_cost_reviews");
  const prior = await history();
  // 整批核对与人工版本均有独立归属，增量演练改选下一张工单。
  if (!issue && prior.length && (prior.length !== 1 || prior[0].input?.labor_source !== VIS_LABOR_SOURCE)) return null;
  let basis = await preview({});
  verify(basis.revision === (prior[0]?.revision ?? 0), "成本核对版本不一致");
  if (basis.products.length !== 1) return null;
  const hasOutput = units(basis.products[0].quantity) > 0n;
  if (requireFinished && !hasOutput) return null;
  if (issue) {
    verify(!hasOutput, `${order.order_no} 已有完工入库，不能作为未完工领料样本`);
    const key = `${issue.source_line_id}:${issue.lot_id}:本厂`;
    verify(basis.rows.some((row) => row.key === key && row.issued === issue.quantity),
      "月度成本缺少本次领料明细");
  }
  if (!save) verify(prior.length === 0, "留给手工核对的工单已有记录");
  if (!basis.rows.some((row) => units(row.issued) > units(row.returned)) ||
      basis.rows.some((row) => units(row.issued) < units(row.returned))) return null;
  const input = {
    labor: "36", labor_source: VIS_LABOR_SOURCE,
    overhead: "12", overhead_source: "按当月机台工时分摊",
    closing: "0", closing_source: "按月末车间在制品盘点表核定",
    materials: Object.fromEntries(basis.rows.map((row) => [row.key, {
      remaining: "0", scrap: "", rework: "", reason: "", price: "", price_source: "", estimate: false,
    }])),
    notes: {}, plan: "", plan_source: "", allocation: {}, allocation_source: "",
  };
  const missing = basis.rows.filter((row) => row.price == null);
  if (missing.length) {
    if (prior.length || period !== plan.records.periods[1]) return null;
    if (issue && (missing.length !== 1 || missing[0].key !== `${issue.source_line_id}:${issue.lot_id}:本厂`)) return null;
    if (requireFinished) {
      // 只读试算先排除委外费用等其他缺口，避免为不能结转的工单逐批补价。
      const trial = structuredClone(input);
      for (const { key } of missing) Object.assign(trial.materials[key], {
        price: plan.records.costPurchaseTerms.unit_price, price_source: `${period} 人民币含税采购报价试算`, estimate: true,
      });
      const check = await preview(trial);
      if (check.problems.length || check.finished == null || !units(check.finished)) return null;
    }
    const commands = await costPriceCommands(ctx, period, missing);
    if (!commands) return null;
    for (const params of commands) {
      const { purchase_order: updated } = await call("purchase", "purchase_order.complete_purchase_order_terms", params);
      matchFields(updated, { id: params.id, version: params.expected_version + 1 }, "采购补价");
      ctx.pricedOrders.push(updated.purchase_order_no);
    }
    // 补价改变成本摘要，必须重新从服务端取价，不能把计划价直接填入成本核对。
    const refreshed = await preview({});
    verify(refreshed.revision === 0 && refreshed.basis !== basis.basis && !refreshed.estimated &&
      refreshed.rows.length === basis.rows.length &&
      refreshed.rows.every((row) => Object.hasOwn(input.materials, row.key) && row.price != null) &&
      missing.every(({ key }) => refreshed.rows.some((row) => row.key === key &&
        row.price === plan.records.costPurchaseTerms.unit_price && !row.estimated && row.price_source)),
      `${order.order_no} 补价后未读到正式入库价`);
    basis = refreshed;
  }
  if (!save) return { ...query, orderNo: order.order_no, revision: 0 };
  let record = await preview(input);
  if (record.material == null) return null;
  if (!hasOutput) {
    // 没有完工入库时，归集金额全部留在期末在制，不产生完工产量。
    input.closing = decimal([record.opening, record.material, record.outsourced, input.labor, input.overhead]
      .reduce((sum, value) => sum + units(value), 0n));
    record = await preview(input);
  }
  if (record.problems.length || record.estimated || record.total == null || record.finished == null) return null;
  const finished = units(record.finished);
  const closing = units(input.closing);
  if (hasOutput && (finished === 0n || closing !== 0n)) return null;
  if (!hasOutput && (finished !== 0n || closing === 0n || closing !== units(record.total))) return null;
  verify(record.basis === basis.basis && record.revision === basis.revision, "成本来源或版本已变动");
  if (!prior.length) {
    await read("save_production_cost_review", {
      input, basis: record.basis, expected_revision: record.revision,
      idempotency_key: `cost:${period}:${order.order_no}`,
    });
  }
  // 保存后版本号参与下一次来源摘要，历史快照只与当次保存前的摘要比较。
  const saved = await history();
  verify(saved.length === 1 && saved[0].saved_at > 0 && saved[0].actor, "成本核对历史不完整或已有人工修订");
  matchFields(saved[0], {
    revision: 1, input, problems: [], estimated: false, total: record.total,
    material: record.material, finished: record.finished, rows: record.rows,
    basis: prior[0]?.basis ?? record.basis,
  }, order.order_no);
  return { ...query, orderNo: order.order_no, revision: saved[0].revision, total: saved[0].total,
    finished: saved[0].finished, closing: saved[0].input.closing, estimated: saved[0].estimated };
}

async function batchCost(ctx, orders, period) {
  const current = period === ctx.plan.records.periods[1];
  const released = orders.filter((order) => monthOf(order.released_at) === period);
  if (!current && !released.length) {
    return { period, orderNo: null, revision: 0, status: "skipped_no_prior_month_release",
      reason: "本批没有上月下达的工单，按实际下达时间跳过上月核对。" };
  }
  for (const order of released) {
    if (!["CLOSED", "RELEASED"].includes(order.status)) continue;
    const review = await costReview(ctx, period, order, { requireFinished: current });
    if (review) return review;
  }
  throw new VisualizationDemoError(current
    ? `${period} 缺少可核对完工结转的本批单品工单`
    : `${period} 本批已有下达工单，但没有可保存的成本核对，请检查实耗和入库价`);
}

// 传入的调用器只负责账号和传输，离线测试与正式执行共用选单、恢复和读回逻辑。
export async function ensureVisualizationCoverage(plan, orders, call) {
  const list = (role, method, listKey, params = {}) =>
    readPages(method, listKey, (page) => call(role, method, { ...params, ...page }));
  const ctx = { plan, orders, call, list, pricedOrders: [] };
  const invoices = await invoiceChecks(ctx);
  const suppliers = await supplierCapabilities(ctx);
  const tasks = await collaborationTasks(ctx);
  const issues = await issueMaterials(ctx);
  const reviews = [];
  for (const [index, issue] of issues.entries()) {
    const order = orders.production.find((row) => row.id === issue.source_id);
    const review = await costReview(ctx, plan.records.periods[1],
      { id: order.id, order_no: order.businessNo }, { issue, save: index === 0 });
    verify(review, `${order.businessNo} 月度实耗、入库价或成本核对未就绪`);
    reviews.push(review);
  }
  const prefix = batchPrefix(plan, "SC");
  const batch = (await list("finance", "production_order.list_production_orders", "production_orders",
    { keyword: prefix, lifecycle_scope: "all" }))
    .filter((order) => order.order_no.startsWith(prefix) &&
      (order.released_at != null || ["CLOSED", "RELEASED"].includes(order.status))).sort(byId);
  const [previous, current] = plan.records.periods;
  const finished = await batchCost(ctx, batch, current);
  reviews.unshift(await batchCost(ctx, batch, previous), finished);
  return { suppliers, tasks, issues, reviews, pricedOrders: ctx.pricedOrders, invoices, help: plan.records.help };
}

async function roleCaller(plan, admin, environment, fetchImpl) {
  const tokens = { admin };
  const { rolePassword } = resolveLocalScenarioDemoCredentials(environment);
  for (const role of ["finance", "warehouse", "sales", "purchase"]) {
    const username = LOCAL_DEMO_ACCOUNT_SET.roleUsernames[role];
    const profile = await rpcCall({
      backendURL: plan.backendURL, domain: "auth", method: "admin_login",
      params: { username, password: rolePassword }, fetchImpl,
    });
    verify(profile.username === username && profile.disabled === false && profile.is_super_admin === false &&
      profile.roles?.some((item) => item.role_key === role), `${username} 岗位身份不符`);
    tokens[role] = requiredText(profile.access_token, "登录凭据");
  }
  return (role, name, params) => {
    const [domain, method] = name.split(".");
    return rpcCall({ backendURL: plan.backendURL, token: requiredText(tokens[role], role),
      domain, method, params, fetchImpl });
  };
}

function dateKeyFromUnix(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function dayDistance(from, to) {
  if (!from || !to) return null;
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}

function riskKey(dateValue, anchorDate) {
  const dateKey =
    typeof dateValue === "number" ? dateKeyFromUnix(dateValue) : dateValue;
  if (!dateKey) return "unscheduled";
  const days = dayDistance(anchorDate, dateKey);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= 7) return "dueSoon";
  return "future";
}

function countBy(items, field) {
  return Object.fromEntries(
    [...new Set(items.map((item) => String(item?.[field] || "").toUpperCase()))]
      .filter(Boolean)
      .sort()
      .map((key) => [
        key,
        items.filter(
          (item) => String(item?.[field] || "").toUpperCase() === key,
        ).length,
      ]),
  );
}

async function buildReadback({ plan, token, applyResults, fetchImpl }) {
  const salesRows = await listAll({
    plan,
    token,
    domain: "sales_order",
    method: "list_sales_order_summary",
    listKey: "items",
    params: { keyword: plan.visiblePrefix },
    fetchImpl,
  });
  const purchaseRows = await listAll({
    plan,
    token,
    domain: "purchase_order",
    method: "list_purchase_orders",
    listKey: "purchase_orders",
    params: { keyword: plan.visiblePrefix, lifecycle_scope: "all" },
    fetchImpl,
  });
  const productionRows = await listAll({
    plan,
    token,
    domain: "production_order",
    method: "list_production_orders",
    listKey: "production_orders",
    params: { keyword: plan.visiblePrefix, lifecycle_scope: "all" },
    customerScoped: false,
    fetchImpl,
  });
  const financeFacts = await listAll({
    plan,
    token,
    domain: "operational_fact",
    method: "list_finance_facts",
    listKey: "finance_facts",
    customerScoped: false,
    fetchImpl,
  });
  const inventoryBalances = await listAll({
    plan,
    token,
    domain: "inventory",
    method: "list_inventory_balances",
    listKey: "inventory_balances",
    customerScoped: false,
    fetchImpl,
  });
  const workflowTasks = await listAll({
    plan,
    token,
    domain: "workflow",
    method: "list_tasks",
    listKey: "tasks",
    customerScoped: false,
    fetchImpl,
  });
  const processResult = applyResults.production.find((item) => item.routed);
  if (!processResult) {
    throw new VisualizationDemoError(
      "process overview production order is missing",
    );
  }
  const wip = await rpcCall({
    backendURL: plan.backendURL,
    token,
    domain: "production_wip",
    method: "get_production_wip",
    params: { production_order_id: processResult.id },
    fetchImpl,
  });
  const exactSales = salesRows.filter((row) =>
    String(row?.order_no || "").startsWith(`${plan.visiblePrefix}-XS-`),
  );
  const exactPurchase = purchaseRows.filter((row) =>
    String(row?.purchase_order_no || "").startsWith(
      `${plan.visiblePrefix}-CG-`,
    ),
  );
  const exactProduction = productionRows.filter((row) =>
    String(row?.order_no || "").startsWith(`${plan.visiblePrefix}-SC-`),
  );
  const salesRisk = countBy(
    exactSales.map((row) => ({
      risk: riskKey(
        dateKeyFromUnix(row.planned_delivery_date),
        plan.anchorDate,
      ),
    })),
    "risk",
  );
  const purchaseRisk = countBy(
    exactPurchase.map((row) => ({
      risk: riskKey(
        dateKeyFromUnix(
          row.supplier_confirmed_arrival_date || row.expected_arrival_date,
        ),
        plan.anchorDate,
      ),
    })),
    "risk",
  );
  const releasedProduction = exactProduction.filter(
    (row) => String(row?.status || "").toUpperCase() === "RELEASED",
  );
  const productionRisk = countBy(
    releasedProduction.map((row) => ({
      risk: riskKey(row.planned_end_at, plan.anchorDate),
    })),
    "risk",
  );
  const wipItems = Array.isArray(wip?.production_order_items)
    ? wip.production_order_items
    : [];
  const wipOperations = Array.isArray(wip?.production_order_operations)
    ? wip.production_order_operations
    : [];
  const wipBatches = Array.isArray(wip?.production_wip_batches)
    ? wip.production_wip_batches
    : [];
  const warehouses = new Set(
    inventoryBalances
      .map((row) => Number(row?.warehouse_id || 0))
      .filter(Boolean),
  );
  const financeRelevant = financeFacts.filter((row) =>
    ["RECEIVABLE", "PAYABLE"].includes(
      String(row?.fact_type || "").toUpperCase(),
    ),
  );
  const schedulingTasks = workflowTasks.filter(
    (task) =>
      String(task?.source_type || "") === "production-orders" &&
      applyResults.production.some(
        (order) => Number(order.id) === Number(task?.source_id),
      ),
  );
  const report = {
    schemaVersion: VISUALIZATION_DEMO_SCHEMA_VERSION,
    mode: "apply+verify",
    generatedAt: new Date().toISOString(),
    target: plan.target,
    backendURL: plan.backendURL,
    anchorDate: plan.anchorDate,
    runId: plan.runId,
    visiblePrefix: plan.visiblePrefix,
    planDigest: plan.planDigest,
    simulatedOnly: true,
    directDatabaseWrite: false,
    frontendFixture: false,
    applyResults,
    coverage: {
      salesDelivery: {
        currentMonth: exactSales.filter((row) =>
          comparablePlannedValue(row.order_date, "order_date").startsWith(plan.anchorDate.slice(0, 7)),
        ).length,
        rows: exactSales.length,
        riskCounts: salesRisk,
      },
      purchaseArrival: {
        rows: exactPurchase.length,
        riskCounts: purchaseRisk,
        confirmedDates: exactPurchase.filter(
          (row) => Number(row?.supplier_confirmed_arrival_date || 0) > 0,
        ).length,
      },
      productionOverview: {
        rows: exactProduction.length,
        statusCounts: countBy(exactProduction, "status"),
        riskCounts: productionRisk,
      },
      productionProcess: {
        productionOrderId: processResult.id,
        productRows: wipItems.length,
        operations: wipOperations.length,
        batches: wipBatches.length,
        batchStatusCounts: countBy(wipBatches, "status"),
      },
      financeDue: {
        rows: financeRelevant.length,
        factTypeCounts: countBy(financeRelevant, "fact_type"),
        statusCounts: countBy(financeRelevant, "status"),
        withDueDate: financeRelevant.filter(
          (row) => Number(row?.due_at || 0) > 0,
        ).length,
        withoutDueDate: financeRelevant.filter(
          (row) => Number(row?.due_at || 0) <= 0,
        ).length,
      },
      inventoryDistribution: {
        rows: inventoryBalances.length,
        warehouses: warehouses.size,
        available: inventoryBalances.filter(
          (row) => Number(row?.available_quantity || 0) > 0,
        ).length,
        unavailable: inventoryBalances.filter(
          (row) => Number(row?.available_quantity || 0) <= 0,
        ).length,
      },
      supplierCapabilities: applyResults.suppliers.length,
      monthlyCost: applyResults.reviews,
      materialIssues: applyResults.issues.length,
      invoiceChecks: countBy(applyResults.invoices, "kind"),
      help: applyResults.help,
      taskProgress: {
        dailyByRole: countBy(applyResults.tasks, "owner_role_key"),
        dailyByStatus: countBy(applyResults.tasks, "task_status_key"),
        totalTasks: workflowTasks.length,
        createdSchedulingTasks: schedulingTasks.length,
        schedulingStatusCounts: countBy(schedulingTasks, "task_status_key"),
      },
    },
  };
  assertReadback(plan, report);
  return report;
}

export function assertReadback(plan, report) {
  const coverage = report?.coverage || {};
  if (!(coverage.salesDelivery?.currentMonth > 0)) {
    throw new VisualizationDemoError("当月销售订单读回为空");
  }
  for (const key of ["overdue", "today", "duesoon", "future", "unscheduled"]) {
    if (
      Number(coverage.salesDelivery?.riskCounts?.[key.toUpperCase()] || 0) < 1
    ) {
      throw new VisualizationDemoError(`sales delivery is missing ${key}`);
    }
    if (
      Number(coverage.purchaseArrival?.riskCounts?.[key.toUpperCase()] || 0) < 1
    ) {
      throw new VisualizationDemoError(`purchase arrival is missing ${key}`);
    }
  }
  for (const key of ["OVERDUE", "TODAY", "DUESOON", "FUTURE", "UNSCHEDULED"]) {
    if (Number(coverage.productionOverview?.riskCounts?.[key] || 0) < 1) {
      throw new VisualizationDemoError(`production overview is missing ${key}`);
    }
  }
  if (
    Number(coverage.productionOverview?.statusCounts?.RELEASED || 0) < 6 ||
    Number(coverage.productionOverview?.statusCounts?.DRAFT || 0) < 1
  ) {
    throw new VisualizationDemoError("production status matrix is incomplete");
  }
  if (
    coverage.productionProcess?.productRows !== 5 ||
    coverage.productionProcess?.operations !== 20 ||
    coverage.productionProcess?.batches !== 5 ||
    Number(coverage.productionProcess?.batchStatusCounts?.PLANNED || 0) !== 5
  ) {
    throw new VisualizationDemoError(
      "production process readback is incomplete",
    );
  }
  if (
    Number(coverage.financeDue?.rows || 0) <
      plan.retainedServerCoverage.financeFactsMinimum ||
    plan.retainedServerCoverage.financeRequiredTypes.some(
      (type) => Number(coverage.financeDue?.factTypeCounts?.[type] || 0) < 1,
    ) ||
    Number(coverage.financeDue?.withDueDate || 0) < 1
  ) {
    throw new VisualizationDemoError(
      "finance due source coverage is incomplete",
    );
  }
  if (
    Number(coverage.inventoryDistribution?.rows || 0) <
      plan.retainedServerCoverage.inventoryBalancesMinimum ||
    Number(coverage.inventoryDistribution?.warehouses || 0) <
      plan.retainedServerCoverage.inventoryWarehousesMinimum ||
    Number(coverage.inventoryDistribution?.available || 0) < 1 ||
    Number(coverage.inventoryDistribution?.unavailable || 0) < 1
  ) {
    throw new VisualizationDemoError(
      "inventory distribution source coverage is incomplete",
    );
  }
  if (
    Number(coverage.taskProgress?.totalTasks || 0) <
      plan.retainedServerCoverage.workflowTasksMinimum ||
    Number(coverage.taskProgress?.createdSchedulingTasks || 0) < 6
  ) {
    throw new VisualizationDemoError(
      "task progress source coverage is incomplete",
    );
  }
  return true;
}

async function assertScenarioRuntime({ environment, fetchImpl }) {
  const resolved = await runScenarioDemoCli([], { environment, fetchImpl });
  if (
    resolved?.plan?.targetAlias !== PERSISTENT_SCENARIO_DATASET_TARGET ||
    resolved?.plan?.backendURL !== SCENARIO_DEMO_ORIGIN ||
    resolved?.plan?.dataVersion !== CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION ||
    resolved?.plan?.runId !== CURRENT_MANUAL_ACCEPTANCE_RUN_ID
  ) {
    throw new VisualizationDemoError(
      "scenario-demo runtime identity is not the current canonical local dataset",
      2,
    );
  }
  return resolved.plan;
}

async function applyVisualizationDemoData(
  plan,
  { environment = process.env, fetchImpl = fetch } = {},
) {
  const runtime = await assertScenarioRuntime({ environment, fetchImpl });
  if (environment.VISUALIZATION_DEMO_CONFIRM !== plan.expectedConfirmation) {
    throw new VisualizationDemoError(
      "apply requires the exact VISUALIZATION_DEMO_CONFIRM printed by plan mode",
      2,
    );
  }
  const token = await loginAdmin(plan, { environment, fetchImpl });
  const call = await roleCaller(plan, token, environment, fetchImpl);
  const sales = await ensureSourceOrders({
    plan,
    token,
    domain: "sales_order",
    specs: plan.records.salesOrders,
    fetchImpl,
  });
  const purchase = await ensureSourceOrders({
    plan,
    token,
    domain: "purchase_order",
    specs: plan.records.purchaseOrders,
    fetchImpl,
  });
  const production = await ensureProductionOrders({
    plan,
    token,
    fetchImpl,
  });
  const orders = { sales, purchase, production };
  const extra = await ensureVisualizationCoverage(plan, orders, call);
  return buildReadback({
    plan,
    token,
    applyResults: { ...orders, ...extra },
    runtime,
    fetchImpl,
  });
}

export function parseVisualizationDemoArgs(argv = []) {
  const today = new Date().toISOString().slice(0, 10);
  const options = {
    apply: false,
    anchorDate: today,
    runId: "",
    sourceReport: DEFAULT_SOURCE_REPORT,
    outputRoot: DEFAULT_OUTPUT_ROOT,
    expectedPlanDigest: "",
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--apply") options.apply = true;
    else if (token === "--help" || token === "-h") options.help = true;
    else if (token === "--anchor-date")
      options.anchorDate = argv[++index] || "";
    else if (token === "--run-id") options.runId = argv[++index] || "";
    else if (token === "--source-report")
      options.sourceReport = argv[++index] || "";
    else if (token === "--output-root")
      options.outputRoot = argv[++index] || "";
    else if (token === "--expected-plan-digest")
      options.expectedPlanDigest = argv[++index] || "";
    else throw new VisualizationDemoError(`unknown option ${token}`, 2);
  }
  if (options.apply && !/^[0-9a-f]{64}$/u.test(options.expectedPlanDigest)) {
    throw new VisualizationDemoError(
      "--apply requires --expected-plan-digest <64 hex>",
      2,
    );
  }
  return options;
}

function usage() {
  return `Usage:
  node scripts/qa/visualization-demo-data.mjs [--anchor-date YYYY-MM-DD] [--run-id VIS-YYYYMMDD]
  VISUALIZATION_DEMO_CONFIRM='<printed confirmation>' \\
    node scripts/qa/visualization-demo-data.mjs --apply --anchor-date YYYY-MM-DD \\
      --run-id VIS-YYYYMMDD --expected-plan-digest <64-hex>

Plan mode is read-only. Apply is restricted to the registered local scenario-demo
runtime and writes simulated records through official JSON-RPC usecases only.`;
}

async function writeReport(root, runId, report) {
  const directory = path.resolve(root, runId);
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, "apply-report.json");
  await writeFile(target, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return target;
}

export async function runVisualizationDemoCli(
  argv = [],
  {
    projectRoot = path.resolve(import.meta.dirname, "..", ".."),
    environment = process.env,
    fetchImpl = fetch,
  } = {},
) {
  const options = parseVisualizationDemoArgs(argv);
  if (options.help) return { exitCode: 0, text: `${usage()}\n` };
  const sourcePath = path.resolve(projectRoot, options.sourceReport);
  const sourceReport = JSON.parse(await readFile(sourcePath, "utf8"));
  const plan = buildVisualizationDemoPlan(sourceReport, {
    anchorDate: options.anchorDate,
    runId: options.runId,
  });
  if (!options.apply) {
    await assertScenarioRuntime({ environment, fetchImpl });
    return { exitCode: 0, text: `${JSON.stringify(plan, null, 2)}\n`, plan };
  }
  if (options.expectedPlanDigest !== plan.planDigest) {
    throw new VisualizationDemoError(
      "expected plan digest does not match the current visualization plan",
      2,
    );
  }
  const report = await applyVisualizationDemoData(plan, {
    environment,
    fetchImpl,
  });
  const reportPath = await writeReport(
    path.resolve(projectRoot, options.outputRoot),
    plan.runId,
    report,
  );
  return {
    exitCode: 0,
    text: `${JSON.stringify({ ...report, reportPath }, null, 2)}\n`,
    plan,
    report,
    reportPath,
  };
}

const currentFile = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(currentFile)
) {
  runVisualizationDemoCli(process.argv.slice(2))
    .then((result) => {
      process.stdout.write(result.text);
      process.exitCode = result.exitCode;
    })
    .catch((error) => {
      process.stderr.write(
        `[qa:visualization-demo-data] ${String(error?.message || error)}\n`,
      );
      process.exitCode =
        error instanceof VisualizationDemoError ? error.exitCode : 1;
    });
}
