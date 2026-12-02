import { SALES_ORDER_ACCEPTANCE_RUNTIME_OWNER_POOLS } from "./customerPackageCatalog.mjs";

export const ROLE_KEY_BY_POOL = Object.freeze({
  boss: "boss",
  sales: "sales",
  purchase: "purchase",
  warehouse: "warehouse",
  quality: "quality",
  finance: "finance",
  pmc: "pmc",
  engineering: "engineering",
  production: "production",
});

const SALES_ORDER_ACCEPTANCE_PROCESS_KEY = "sales_order_acceptance";
const MATERIAL_SUPPLY_PROCESS_KEY = "material_supply";
const FINISHED_GOODS_DELIVERY_PROCESS_KEY = "finished_goods_delivery";

export const APPROVAL_SETTING_POOLS = Object.freeze({
  sales_order: Object.freeze({
    pool_key: "approval.sales_order",
    source_pool_key: "boss",
    module_key: "sales_orders",
    display_name: "销售订单审批责任池",
    description: "fixed approval setting for sales order acceptance",
  }),
  purchase_order: Object.freeze({
    pool_key: "approval.purchase_order",
    source_pool_key: "boss",
    module_key: "purchase_orders",
    display_name: "采购订单审批责任池",
    description: "fixed approval setting for purchase order approval",
  }),
  shipment_finance: Object.freeze({
    pool_key: "approval.shipment_finance",
    source_pool_key: "finance",
    module_key: "shipments",
    display_name: "出货财务放行审批责任池",
    description: "fixed approval setting for shipment finance release",
  }),
});

const MATERIAL_SUPPLY_EVIDENCE_OWNER_POOLS = Object.freeze([
  Object.freeze({
    pool_key: "purchase_receipt_source",
    source_pool_key: "purchase",
    module_key: "purchase_receipts",
    display_name: "采购收货来源责任池",
    description: "material supply runtime node; no automatic task fact posting",
  }),
  Object.freeze({
    pool_key: "incoming_qc",
    source_pool_key: "quality",
    module_key: "quality_inspections",
    display_name: "来料质检责任池",
    description: "material supply runtime node; no automatic task fact posting",
  }),
  Object.freeze({
    pool_key: "warehouse_inbound",
    source_pool_key: "warehouse",
    module_key: "inventory",
    display_name: "仓库入库责任池",
    description: "material supply runtime node; no automatic task fact posting",
  }),
]);

const FINISHED_GOODS_DELIVERY_EVIDENCE_OWNER_POOLS = Object.freeze([
  Object.freeze({
    pool_key: "finished_goods_quality",
    source_pool_key: "quality",
    module_key: "quality_inspections",
    display_name: "成品质检责任池",
    description: "finished goods delivery contract node; runtime loader start-only",
  }),
  Object.freeze({
    pool_key: "shipment_finance_release",
    source_pool_key: "finance",
    module_key: "finance",
    display_name: "出货财务放行责任池",
    description: "finished goods delivery contract node; runtime loader start-only",
  }),
  Object.freeze({
    pool_key: "shipment_execution",
    source_pool_key: "warehouse",
    module_key: "shipments",
    display_name: "仓库出货执行责任池",
    description: "finished goods delivery contract node; runtime loader start-only",
  }),
  Object.freeze({
    pool_key: "receivable_lead",
    source_pool_key: "finance",
    module_key: "finance",
    display_name: "应收线索责任池",
    description: "finished goods delivery contract node; runtime loader start-only",
  }),
]);

export const RUNTIME_PROCESS_POOL_KEYS = Object.freeze([
  ...Object.values(APPROVAL_SETTING_POOLS).map((pool) => pool.pool_key),
  ...SALES_ORDER_ACCEPTANCE_RUNTIME_OWNER_POOLS.map((pool) => pool.pool_key),
  ...MATERIAL_SUPPLY_EVIDENCE_OWNER_POOLS.map((pool) => pool.pool_key),
  ...FINISHED_GOODS_DELIVERY_EVIDENCE_OWNER_POOLS.map((pool) => pool.pool_key),
]);

export function selectedProcessPoolDefinitions(runtimeProcessSelections = []) {
  const processPools = [];
  const salesSelection = runtimeProcessSelections.find(
    (selection) => selection.process_key === SALES_ORDER_ACCEPTANCE_PROCESS_KEY,
  );
  if (salesSelection) {
    const runtimePoolKeys = new Set([
      "order_review",
      ...(salesSelection.variant_key === "approval_engineering_pmc"
        ? ["engineering_data"]
        : []),
    ]);
    processPools.push(
      APPROVAL_SETTING_POOLS.sales_order,
      ...SALES_ORDER_ACCEPTANCE_RUNTIME_OWNER_POOLS.filter((pool) =>
        runtimePoolKeys.has(pool.pool_key),
      ),
    );
  }
  if (
    runtimeProcessSelections.some(
      (selection) => selection.process_key === MATERIAL_SUPPLY_PROCESS_KEY,
    )
  ) {
    processPools.push(
      APPROVAL_SETTING_POOLS.purchase_order,
      ...MATERIAL_SUPPLY_EVIDENCE_OWNER_POOLS,
    );
  }
  if (
    runtimeProcessSelections.some(
      (selection) => selection.process_key === FINISHED_GOODS_DELIVERY_PROCESS_KEY,
    )
  ) {
    processPools.push(
      APPROVAL_SETTING_POOLS.shipment_finance,
      ...FINISHED_GOODS_DELIVERY_EVIDENCE_OWNER_POOLS,
    );
  }
  return processPools;
}

export function roleKeyForPool(poolKey, overrides = {}) {
  return overrides[poolKey] || ROLE_KEY_BY_POOL[poolKey];
}

export function workPoolRoleOverrideIssues(overrides, catalog) {
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) return [];
  const poolKeys = new Set([...catalog.workPools.map((pool) => pool.key), ...RUNTIME_PROCESS_POOL_KEYS]);
  const roleKeys = new Set(Object.values(ROLE_KEY_BY_POOL));
  return Object.entries(overrides).flatMap(([poolKey, roleKey]) => {
    if (!poolKeys.has(poolKey)) {
      return [{ poolKey, message: `workPoolRoleOverrides.${poolKey} must reference a registered work pool` }];
    }
    if (!roleKeys.has(roleKey)) {
      return [{ poolKey, message: `workPoolRoleOverrides.${poolKey} must map to a registered role key` }];
    }
    return [];
  });
}
