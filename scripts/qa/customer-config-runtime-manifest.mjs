#!/usr/bin/env node
import { parseCustomerPackageArgs } from "../lib/customer-package-args.mjs";

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { customerPackageCatalog, SALES_ORDER_ACCEPTANCE_RUNTIME_OWNER_POOLS } from "../../config/catalog/customerPackageCatalog.mjs";
import { customerPackageSchema } from "../../config/schemas/customerPackageSchema.mjs";
import {
  getCustomerPackage,
  getCustomerReleasePackage,
  listCustomerPackageKeys,
} from "../../config/customers/index.mjs";
import {
  buildPreview,
  validateCatalog,
  validatePackage,
} from "./customer-package-lint.mjs";
import { getNavigationSections } from "../../web/src/erp/config/seedData.mjs";
import {
  customerProcessDraftCheckArgs,
  customerProcessDraftCheckInput,
} from "./lib/customer-process-draft-contract.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

const ALLOWED_MODES = Object.freeze(["validate", "compile", "preview"]);
const MANIFEST_SCHEMA_VERSION = "customer-config-manifest/v1";
const PROCESS_CONTRACT_VERSION = "customer-process-contract/v1";
const FORMAL_PRODUCT_VERSION = "local-customer-package";
const LOCAL_TEST_PRODUCT_VERSION = "local-customer-package-test-apply";
const LOCAL_TEST_APPLY_PURPOSE = "local_test_apply";

const ROLE_KEY_BY_POOL = Object.freeze({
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

const MODULE_KEY_BY_POOL = Object.freeze({
  boss: "workflow_tasks",
  sales: "sales_orders",
  purchase: "purchase_orders",
  warehouse: "inventory",
  quality: "quality_inspections",
  finance: "finance",
  pmc: "workflow_tasks",
  engineering: "products",
  production: "workflow_tasks",
});

const ROLE_CAPABILITY_KEYS_BY_POOL = Object.freeze({
  boss: Object.freeze([
    "erp.workbench.read",
    "erp.business_dashboard.read",
    "erp.print_template.read",
    "supplier.read",
    "contact.read",
    "material.read",
    "warehouse.inventory.read",
    "purchase.order.read",
    "workflow.task.read",
    "workflow.task.assign",
    "workflow.task.update",
    "workflow.task.approve",
    "workflow.task.reject",
    "mobile.boss.access",
  ]),
  sales: Object.freeze([
    "erp.workbench.read",
    "erp.print_template.read",
    "customer.read",
    "customer.create",
    "customer.update",
    "contact.read",
    "contact.create",
    "contact.update",
    "material.read",
    "product.read",
    "product_sku.read",
    "sales_order.read",
    "sales_order.create",
    "sales_order.update",
    "sales_order.submit",
    "sales_order.activate",
    "sales_order.close",
    "sales_order.cancel",
    "sales_order_item.read",
    "warehouse.inventory.read",
    "stock.reservation.create",
    "shipment.read",
    "shipment.create",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "mobile.sales.access",
  ]),
  purchase: Object.freeze([
    "erp.workbench.read",
    "erp.print_template.read",
    "supplier.read",
    "supplier.create",
    "supplier.update",
    "material.read",
    "purchase.order.read",
    "purchase.order.create",
    "purchase.order.update",
    "purchase.receipt.read",
    "purchase.receipt.create",
    "warehouse.inventory.read",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "mobile.purchase.access",
  ]),
  warehouse: Object.freeze([
    "erp.workbench.read",
    "customer.read",
    "supplier.read",
    "material.read",
    "product.read",
    "product_sku.read",
    "sales_order.read",
    "sales_order_item.read",
    "purchase.receipt.read",
    "warehouse.inventory.read",
    "warehouse.inbound.read",
    "warehouse.inbound.confirm",
    "warehouse.outbound.read",
    "warehouse.outbound.confirm",
    "shipment.read",
    "shipment.create",
    "shipment.ship",
    "shipment.cancel",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "workflow.task.reject",
    "mobile.warehouse.access",
  ]),
  quality: Object.freeze([
    "erp.workbench.read",
    "supplier.read",
    "contact.read",
    "material.read",
    "process.read",
    "product.read",
    "product_sku.read",
    "outsourcing.order.read",
    "outsourcing.fact.read",
    "purchase.receipt.read",
    "purchase.return.read",
    "purchase.return.create",
    "warehouse.inventory.read",
    "quality.inspection.read",
    "quality.inspection.create",
    "quality.inspection.update",
    "quality.exception.handle",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "workflow.task.reject",
    "mobile.quality.access",
  ]),
  finance: Object.freeze([
    "erp.workbench.read",
    "erp.print_template.read",
    "customer.read",
    "supplier.read",
    "contact.read",
    "material.read",
    "product.read",
    "product_sku.read",
    "process.read",
    "purchase.order.read",
    "outsourcing.order.read",
    "outsourcing.fact.read",
    "purchase.receipt.read",
    "purchase.return.read",
    "purchase.receipt.adjustment.read",
    "quality.inspection.read",
    "sales_order.read",
    "sales_order_item.read",
    "warehouse.inventory.read",
    "shipment.read",
    "finance.payable.read",
    "finance.payable.confirm",
    "finance.receivable.read",
    "finance.receivable.confirm",
    "finance.invoice.read",
    "finance.invoice.confirm",
    "finance.reconciliation.read",
    "finance.reconciliation.confirm",
    "finance.report.read",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "workflow.task.reject",
    "mobile.finance.access",
  ]),
  pmc: Object.freeze([
    "erp.workbench.read",
    "erp.business_dashboard.read",
    "material.read",
    "product.read",
    "product.create",
    "product.update",
    "product_sku.read",
    "product_sku.create",
    "product_sku.update",
    "bom.read",
    "bom.create",
    "bom.update",
    "bom.activate",
    "pmc.plan.read",
    "pmc.plan.create",
    "pmc.plan.update",
    "pmc.risk.read",
    "pmc.risk.handle",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "mobile.pmc.access",
  ]),
  engineering: Object.freeze([
    "erp.workbench.read",
    "erp.print_template.read",
    "material.read",
    "process.read",
    "product.read",
    "product.create",
    "product.update",
    "product_sku.read",
    "product_sku.create",
    "product_sku.update",
    "bom.read",
    "bom.create",
    "bom.update",
    "bom.activate",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "mobile.engineering.access",
  ]),
  production: Object.freeze([
    "erp.workbench.read",
    "erp.print_template.read",
    "supplier.read",
    "outsourcing.order.read",
    "outsourcing.order.create",
    "outsourcing.order.update",
    "outsourcing.order.confirm",
    "contact.read",
    "material.read",
    "process.read",
    "product.read",
    "product_sku.read",
    "outsourcing.fact.read",
    "outsourcing.material_issue.create",
    "outsourcing.return_receipt.create",
    "outsourcing.fact.post",
    "outsourcing.fact.cancel",
    "warehouse.inventory.read",
    "production.fact.read",
    "production.completion.create",
    "production.material_issue.create",
    "production.rework.create",
    "production.fact.post",
    "production.fact.cancel",
    "pmc.plan.read",
    "pmc.plan.update",
    "pmc.risk.read",
    "pmc.risk.handle",
    "workflow.task.read",
    "workflow.task.update",
    "workflow.task.complete",
    "mobile.production.access",
  ]),
});

const FORBIDDEN_RUNTIME_KEYS = Object.freeze([
  "secret",
  "secrets",
  "token",
  "password",
  "sql",
  "go",
  "js",
  "rows",
  "rawRows",
  "rawValues",
  "records",
]);

function collectRuntimePageKeys() {
  return getNavigationSections().flatMap((section) =>
    (Array.isArray(section?.items) ? section.items : [])
      .map((item) => String(item?.key || "").trim())
      .filter(Boolean),
  );
}

const RUNTIME_PAGE_KEYS = Object.freeze(collectRuntimePageKeys());

const RUNTIME_DOMAIN_COMMAND_KEYS = Object.freeze([
  "sales_order.submit",
  "purchase_receipt.create",
  "quality_inspection.aggregate_gate",
  "inventory.post_inbound",
  "finance.receivable_lead",
]);

const REVIEWED_CONTRACT_COMMAND_KEYS = Object.freeze([
  ...RUNTIME_DOMAIN_COMMAND_KEYS,
  "finished_goods_quality.decide",
  "shipment.finance_release",
  "shipment.ship",
]);

const PROCESS_DEFINITION_NODE_TYPES = Object.freeze([
  "domain_command",
  "approval",
  "human_task",
  "end",
]);

const SALES_ORDER_ACCEPTANCE_PROCESS_KEY = "sales_order_acceptance";
const MATERIAL_SUPPLY_PROCESS_KEY = "material_supply";
const FINISHED_GOODS_DELIVERY_PROCESS_KEY = "finished_goods_delivery";

const APPROVAL_SETTINGS_SCHEMA_VERSION = "approval-settings/v1";
const APPROVAL_SETTING_POOLS = Object.freeze({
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

const RUNTIME_PROCESS_POOL_KEYS = Object.freeze([
  ...Object.values(APPROVAL_SETTING_POOLS).map((pool) => pool.pool_key),
  ...SALES_ORDER_ACCEPTANCE_RUNTIME_OWNER_POOLS.map((pool) => pool.pool_key),
  ...MATERIAL_SUPPLY_EVIDENCE_OWNER_POOLS.map((pool) => pool.pool_key),
  ...FINISHED_GOODS_DELIVERY_EVIDENCE_OWNER_POOLS.map((pool) => pool.pool_key),
]);

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function printHelp() {
  console.log(`Usage:
  node scripts/qa/customer-config-runtime-manifest.mjs --customer demo --mode preview
  node scripts/qa/customer-config-runtime-manifest.mjs --customer demo --customer yoyoosun --mode preview
  node scripts/qa/customer-config-runtime-manifest.mjs --all --mode preview
  node scripts/qa/customer-config-runtime-manifest.mjs --customer yoyoosun --mode compile --out output/customers/yoyoosun/customer-config-runtime-manifest.json

Modes:
  validate  validate the compiled runtime manifest without writing files
  compile   validate and optionally write a formal release manifest under output/
  preview   validate and optionally write JSON under output/
  --process-candidate FILE applies a workbench selection candidate to the current
    source package for preview or to the current registered release package for
    compile. Both check the recorded base revision and the Go process contract.

Tracked draft packages must use preview mode. Formal validate / compile reads
only an explicitly registered release-ready input. This tool does not upload
files, call the backend, activate a revision, import business data, or write
Workflow / Fact runtime state.`);
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

// Revision identifies immutable content. Object key order is not configuration;
// array order is retained because projections and work-pool ordering can matter.
export function customerConfigRevision(manifest, namespace) {
  const stable = (value) => Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]))
      : value;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(stable({ ...manifest, revision: "" })))
    .digest("hex")
    .slice(0, 24);
  return `${namespace}.${fingerprint}`;
}

function moduleStateOverridesFromPackage(config, catalog) {
  const moduleKeys = new Set(catalog.modules.map((item) => item.key));
  const overrides = new Map();
  if (config.moduleStates == null) {
    return overrides;
  }
  assert(Array.isArray(config.moduleStates), "moduleStates must be an array");
  for (const [index, item] of config.moduleStates.entries()) {
    const path = `moduleStates[${index}]`;
    assert(item && typeof item === "object" && !Array.isArray(item), `${path} must be an object`);
    assert(typeof item.moduleKey === "string" && item.moduleKey.trim() !== "", `${path}.moduleKey must be set`);
    const moduleKey = item.moduleKey.trim();
    assert(moduleKeys.has(moduleKey), `${path}.moduleKey contains unknown module ${moduleKey}`);
    assert(!overrides.has(moduleKey), `${path}.moduleKey must not be duplicated`);
    assert(typeof item.state === "string" && item.state.trim() !== "", `${path}.state must be set`);
    const state = item.state.trim();
    assert(Object.hasOwn(customerPackageSchema.moduleStates, state), `${path}.state must be enabled, read_only or disabled`);
    const reason = typeof item.reason === "string" ? item.reason.trim() : "";
    if (state !== customerPackageSchema.defaultModuleState) {
      assert(reason !== "", `${path}.reason must be set for read_only or disabled module`);
    }
    overrides.set(moduleKey, { state, reason });
  }
  return overrides;
}

function moduleStatesFromCatalog(catalog, config = {}) {
  const overrides = moduleStateOverridesFromPackage(config, catalog);
  return catalog.modules.map((item) => ({
    module_key: item.key,
    contract_version: catalog.catalogKey,
    state: overrides.get(item.key)?.state || customerPackageSchema.defaultModuleState,
    reason:
      overrides.get(item.key)?.reason ||
      "compiled from tracked customer package catalog",
  }));
}

function knownRoleKeys() {
  return new Set(Object.values(ROLE_KEY_BY_POOL));
}

function knownWorkPoolKeys(catalog) {
  return new Set([
    ...catalog.workPools.map((pool) => pool.key),
    ...RUNTIME_PROCESS_POOL_KEYS,
  ]);
}

function customerWorkPoolRoleOverrides(config, catalog) {
  const overrides = config.workPoolRoleOverrides;
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) {
    return {};
  }
  const roleKeys = knownRoleKeys();
  const poolKeys = knownWorkPoolKeys(catalog);
  return Object.fromEntries(
    Object.entries(overrides).map(([poolKey, roleKey]) => {
      assert(poolKeys.has(poolKey), `workPoolRoleOverrides.${poolKey} must reference a registered work pool`);
      assert(roleKeys.has(roleKey), `workPoolRoleOverrides.${poolKey} must map to a registered role key`);
      return [poolKey, roleKey];
    }),
  );
}

function roleKeyForPool(poolKey, overrides = {}) {
  return overrides[poolKey] || ROLE_KEY_BY_POOL[poolKey];
}

function configuredRoleProfiles(config) {
  if (!Array.isArray(config.roleProfiles)) {
    return new Map();
  }
  return new Map(config.roleProfiles.map((profile) => [profile.roleKey, profile]));
}

function roleCapabilitiesSatisfyPage(page, capabilityKeys) {
  const requiredAll = uniqueSorted(page.requiredCapabilityKeys || []);
  const requiredAny = uniqueSorted(page.requiredAnyCapabilityKeys || []);
  return (
    requiredAll.every((capabilityKey) => capabilityKeys.has(capabilityKey)) &&
    (requiredAny.length === 0 ||
      requiredAny.some((capabilityKey) => capabilityKeys.has(capabilityKey)))
  );
}

function rolePageProjectionsFromPackage(config, catalog) {
  const pagesByKey = new Map(catalog.pages.map((page) => [page.key, page]));
  const configuredProfiles = configuredRoleProfiles(config);
  const projections = {};
  for (const pool of catalog.workPools) {
    const roleKey = ROLE_KEY_BY_POOL[pool.key];
    assert(roleKey, `work pool ${pool.key} does not have a role key mapping`);
    const profile = configuredProfiles.get(roleKey);
    const capabilityKeys = new Set(
      uniqueSorted(profile?.capabilityKeys || ROLE_CAPABILITY_KEYS_BY_POOL[roleKey] || []),
    );
    const pageKeys = profile
      ? uniqueSorted(profile.menuSurfaces || [])
      : uniqueSorted(
        catalog.pages
          .filter((page) => roleCapabilitiesSatisfyPage(page, capabilityKeys))
          .map((page) => page.key),
      );
    assert(pageKeys.length > 0, `${roleKey} role profile must resolve at least one runtime page`);
    for (const pageKey of pageKeys) {
      const page = pagesByKey.get(pageKey);
      assert(page, `${roleKey}.menuSurfaces contains unknown runtime page: ${pageKey}`);
      assert(
        roleCapabilitiesSatisfyPage(page, capabilityKeys),
        `${roleKey} page ${pageKey} does not satisfy its required capability contract`,
      );
    }
    projections[roleKey] = pageKeys;
  }
  return projections;
}

function roleProfilesFromPackage(config, catalog) {
  const configuredProfiles = configuredRoleProfiles(config);
  return catalog.workPools.map((pool) => {
    const roleKey = ROLE_KEY_BY_POOL[pool.key];
    assert(roleKey, `work pool ${pool.key} does not have a role key mapping`);
    const configured = configuredProfiles.get(roleKey);
    return {
      role_key: roleKey,
      display_name: configured?.displayName || pool.label,
      disabled: configured?.disabled === true,
      bundle_keys: uniqueSorted(configured?.ownerPools || [pool.key]),
      revokes: uniqueSorted(configured?.revokes || []),
    };
  });
}

function selectedProcessPoolDefinitions(runtimeProcessSelections = []) {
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

function processWorkPoolsFromSelections(runtimeProcessSelections = []) {
  const processPools = selectedProcessPoolDefinitions(runtimeProcessSelections);
  return processPools.map((pool) => ({
    pool_key: pool.pool_key,
    module_key: pool.module_key,
    display_name: pool.display_name,
    description: pool.description,
    source_pool_key: pool.source_pool_key,
  }));
}

function workPoolsFromCatalog(catalog, runtimeProcessSelections = []) {
  const catalogPools = catalog.workPools.map((pool) => {
    const moduleKey = MODULE_KEY_BY_POOL[pool.key];
    assert(moduleKey, `work pool ${pool.key} does not have a module key mapping`);
    return {
      pool_key: pool.key,
      module_key: moduleKey,
      display_name: pool.label,
      description: "compiled responsibility pool from tracked customer package catalog",
    };
  });
  return [
    ...catalogPools,
    ...processWorkPoolsFromSelections(runtimeProcessSelections),
  ];
}

function processWorkPoolMembershipsFromSelections(
  runtimeProcessSelections = [],
  priorityOffset = 0,
  overrides = {},
) {
  const processPools = selectedProcessPoolDefinitions(runtimeProcessSelections);
  return processPools.flatMap((pool, index) => {
    const roleKey = roleKeyForPool(pool.pool_key, overrides) || roleKeyForPool(pool.source_pool_key, overrides);
    assert(
      roleKey,
      `process owner pool ${pool.pool_key} source pool ${pool.source_pool_key} does not map to a role key`,
    );
    const primary = {
      pool_key: pool.pool_key,
      role_key: roleKey,
      user_id: 0,
      strategy: pool.pool_key.startsWith("approval.")
        ? "primary"
        : "process_role_pool",
      priority: pool.pool_key.startsWith("approval.")
        ? 100
        : priorityOffset + index + 1,
      enabled: true,
    };
    if (!pool.pool_key.startsWith("approval.") || roleKey === "boss") {
      return [primary];
    }
    return [
      primary,
      {
        pool_key: pool.pool_key,
        role_key: "boss",
        user_id: 0,
        strategy: "escalation",
        priority: 300,
        enabled: true,
      },
    ];
  });
}

function approvalSettingsFromSelections(runtimeProcessSelections = []) {
  const selected = new Set(
    runtimeProcessSelections.map((selection) => selection.process_key),
  );
  return {
    schema_version: APPROVAL_SETTINGS_SCHEMA_VERSION,
    items: [
      {
        approval_key: "sales_order",
        enabled: selected.has(SALES_ORDER_ACCEPTANCE_PROCESS_KEY),
      },
      {
        approval_key: "purchase_order",
        enabled: selected.has(MATERIAL_SUPPLY_PROCESS_KEY),
      },
      {
        approval_key: "shipment_finance",
        enabled: selected.has(FINISHED_GOODS_DELIVERY_PROCESS_KEY),
      },
    ],
  };
}

function workPoolMembershipsFromCatalog(
  catalog,
  runtimeProcessSelections = [],
  overrides = {},
) {
  const catalogMemberships = catalog.workPools.map((pool, index) => ({
    pool_key: pool.key,
    role_key: roleKeyForPool(pool.key, overrides),
    user_id: 0,
    strategy: "role_pool",
    priority: index + 1,
    enabled: true,
  }));
  return [
    ...catalogMemberships,
    ...processWorkPoolMembershipsFromSelections(
      runtimeProcessSelections,
      catalogMemberships.length,
      overrides,
    ),
  ];
}

function accessEntitlementsFromPackage(config, catalog, customerKey) {
  const configuredProfiles = configuredRoleProfiles(config);
  return catalog.workPools.flatMap((pool) => {
    const roleKey = ROLE_KEY_BY_POOL[pool.key];
    const configured = configuredProfiles.get(roleKey);
    const capabilityKeys = uniqueSorted(configured?.capabilityKeys || ROLE_CAPABILITY_KEYS_BY_POOL[pool.key] || []);
    return capabilityKeys.map((capabilityKey) => ({
      role_key: roleKey,
      capability_key: capabilityKey,
      scope_type: "customer",
      scope_value: customerKey,
      constraints: {
        source: "compiled_customer_package",
        runtime_enforced: true,
      },
      enabled: true,
    }));
  });
}

function fieldPoliciesFromCatalog(catalog, config = {}) {
  const overrides = new Map(
    (Array.isArray(config.fieldPolicyOverrides)
      ? config.fieldPolicyOverrides
      : []
    ).map((override) => [
      `${override.surfaceKey}.${override.fieldKey}`,
      override,
    ]),
  );
  const policies = {};
  for (const surface of [...catalog.fieldPolicySurfaces].sort((left, right) =>
    left.key.localeCompare(right.key),
  )) {
    const fieldPolicies = {};
    for (const fieldKey of [...surface.fieldKeys].sort()) {
      const override = overrides.get(`${surface.key}.${fieldKey}`);
      fieldPolicies[fieldKey] = {
        visible: override?.visible ?? customerPackageSchema.defaultFieldVisible,
      };
    }
    policies[surface.key] = fieldPolicies;
  }
  return policies;
}

function runtimePagesFromCatalog(catalog) {
  return catalog.pages.map((item) => item.key);
}

function runtimeProcessSelectionsFromPackage(config) {
  return (config.runtimeProcessSelections || []).map((selection) => ({
    process_key: selection.processKey,
    process_version: selection.processVersion,
    variant_key: selection.variantKey,
    business_ref_type: selection.businessRefType,
  }));
}

function flowCatalogFromPackage(config) {
  return {
    runtime_enabled: false,
    catalog_status: "preview_only",
    business_flows: config.businessFlows.map((flow) => ({
      key: flow.key,
      label: flow.label,
      status: flow.status,
      modules: [...flow.modules],
      guardrail: flow.guardrail,
    })),
    state_machines: config.stateMachines.map((stateMachine) => ({
      key: stateMachine.key,
      label: stateMachine.label,
      status: stateMachine.status,
      states: [...stateMachine.states],
      transitions: stateMachine.transitions.map((transition) => [...transition]),
      guardrail: stateMachine.guardrail,
    })),
  };
}

function normalizeProcessPolicyRule(rule) {
  const normalized = {};
  for (const key of customerPackageSchema.allowedProcessPolicyRuleKeys) {
    if (rule[key] != null) {
      normalized[key] = String(rule[key]).trim();
    }
  }
  return normalized;
}

function policyCatalogFromPackage(config) {
  return {
    runtime_enabled: false,
    catalog_status: "preview_only",
    process_policies: config.processPolicies.map((policy) => ({
      key: policy.key,
      kind: policy.kind,
      label: policy.label,
      status: policy.status,
      runtime_enabled: false,
      rule_count: policy.rules.length,
      rules: policy.rules.map((rule) => normalizeProcessPolicyRule(rule)),
      guardrail: policy.guardrail,
    })),
  };
}

function extensionPointCatalogFromPackage(config) {
  const extensionRuntimeBlockers = [
    "no_reviewed_extension_contract",
    "customer_package_handler_forbidden",
  ];

  return {
    runtime_enabled: false,
    catalog_status:
      config.extensionPoints.length > 0 ? "contract_preview_only" : "controlled_empty",
    implementation_source: "not_implemented",
    handler_allowed: false,
    customer_package_handler_allowed: false,
    blocked_reasons: [...extensionRuntimeBlockers],
    extension_points: config.extensionPoints.map((extensionPoint) => ({
      key: extensionPoint.key,
      label: extensionPoint.label,
      status: extensionPoint.status,
      runtime_enabled: extensionPoint.runtimeEnabled,
      implementation_source: "not_implemented",
      handler_allowed: false,
      customer_package_handler_allowed: false,
      blocked_reasons: [...extensionRuntimeBlockers],
      guardrail: extensionPoint.guardrail,
    })),
  };
}

function printTemplateDefaultsFromPackage(config) {
  const templates = (Array.isArray(config.printTemplateDefaults)
    ? config.printTemplateDefaults
    : []
  ).map((item) => ({
    template_key: item.templateKey,
    status: "effective_session_projected",
    runtime_consumed: true,
    party_defaults: Object.fromEntries(
      Object.entries(item.partyDefaults || {}).filter(
        ([, value]) => typeof value === "string" && value.trim() !== "",
      ),
    ),
    supplier_defaults_allowed: false,
    guardrail: item.guardrail,
  }));

  return {
    runtime_enabled: templates.length > 0,
    catalog_status:
      templates.length > 0
        ? "effective_session_projected"
        : "controlled_empty",
    source: "customer_package_print_template_defaults",
    formal_runtime_consumed: templates.length > 0,
    sales_order_print_template_enabled: false,
    templates,
    guardrail:
      "Customer package print defaults provide customer-specific buyer party display defaults through the reviewed customer_config effective session projection; supplier snapshots still come from source documents.",
  };
}

function compiledSnapshotFromPackage(
  config,
  catalog,
  runtimeProcessSelections = [],
  { applyPurpose = "" } = {},
) {
  const snapshot = {
    customer: {
      key: config.customerKey,
      name: config.label,
      packageKey: config.packageKey,
    },
    package: {
      key: config.packageKey,
      status: config.status,
      runtimeEnabled: config.runtimeEnabled,
      previewOnly: config.sourcePolicy.previewOnly,
      publishEnabled: config.sourcePolicy.publishEnabled,
    },
    pages: runtimePagesFromCatalog(catalog),
    rolePageProjections: rolePageProjectionsFromPackage(config, catalog),
    modules: catalog.modules.map((item) => ({
      key: item.key,
      label: item.label,
      layer: item.layer,
    })),
    fieldPolicies: fieldPoliciesFromCatalog(catalog, config),
    workPoolRoleOverrides: customerWorkPoolRoleOverrides(config, catalog),
    approval_settings: approvalSettingsFromSelections(runtimeProcessSelections),
    runtimeProcessSelections,
    flowCatalog: flowCatalogFromPackage(config),
    policyCatalog: policyCatalogFromPackage(config),
    extensionPointCatalog: extensionPointCatalogFromPackage(config),
    printTemplateDefaults: printTemplateDefaultsFromPackage(config),
    preview: buildPreview(config),
  };
  if (applyPurpose) {
    snapshot.applyPurpose = applyPurpose;
  }
  return snapshot;
}

function createManifestProjection(
  config,
  catalog,
  {
    publishable,
    productVersion = FORMAL_PRODUCT_VERSION,
    applyPurpose = "",
  },
) {
  const runtimeProcessSelections = runtimeProcessSelectionsFromPackage(config);
  const workPoolRoleOverrides = customerWorkPoolRoleOverrides(config, catalog);
  return {
    manifest_schema_version: MANIFEST_SCHEMA_VERSION,
    process_contract_version: PROCESS_CONTRACT_VERSION,
    manifest_status: publishable ? "runtime_compile_ready" : "preview_only",
    runtime_enabled: publishable,
    publishable,
    customer_key: config.customerKey,
    revision: "",
    product_version: productVersion,
    compiled_snapshot: compiledSnapshotFromPackage(
      config,
      catalog,
      runtimeProcessSelections,
      { applyPurpose },
    ),
    module_states: moduleStatesFromCatalog(catalog, config),
    role_profiles: roleProfilesFromPackage(config, catalog),
    access_entitlements: accessEntitlementsFromPackage(config, catalog, config.customerKey),
    work_pools: workPoolsFromCatalog(catalog, runtimeProcessSelections),
    work_pool_memberships: workPoolMembershipsFromCatalog(
      catalog,
      runtimeProcessSelections,
      workPoolRoleOverrides,
    ),
  };
}

function buildManifestProjection(config, catalog, { publishable }) {
  const manifest = createManifestProjection(config, catalog, { publishable });
  manifest.revision = customerConfigRevision(manifest, `${config.customerKey}-config`);
  validateRuntimeManifest(manifest, { publishable, purpose: "formal" });
  return manifest;
}

function buildRuntimeManifest(config, catalog = customerPackageCatalog) {
  validateCatalog(catalog);
  validatePackage(config, catalog, customerPackageSchema, {
    allowReleaseReady: true,
  });
  assert(
    config.status === "release_ready" &&
      config.runtimeEnabled === true &&
      config.sourcePolicy.previewOnly === false &&
      config.sourcePolicy.publishEnabled === true,
    "formal runtime compile requires a release-ready package with runtime and publish enabled",
  );
  return buildManifestProjection(config, catalog, { publishable: true });
}

function buildRuntimePreviewManifest(
  config,
  catalog = customerPackageCatalog,
) {
  validateCatalog(catalog);
  validatePackage(config, catalog);
  return buildManifestProjection(config, catalog, { publishable: false });
}

export function buildProcessCandidatePreview(config, candidate) {
  const base = buildRuntimePreviewManifest(config);
  assert(candidate?.schema === "plush.customer-process-candidate/v1" &&
    candidate.customerKey === config.customerKey &&
    candidate.basePreviewRevision === base.revision &&
    Array.isArray(candidate.runtimeProcessSelections),
  "process candidate does not match the current source package");
  const preview = buildRuntimePreviewManifest({ ...config, runtimeProcessSelections: candidate.runtimeProcessSelections });
  assert(!candidate.previewRevision || candidate.previewRevision === preview.revision,
    "process candidate preview identity does not match the recalculated manifest");
  return preview;
}

export function buildProcessCandidateRelease(sourcePackage, releasePackage, candidate) {
  buildProcessCandidatePreview(sourcePackage, candidate);
  const base = buildRuntimeManifest(releasePackage);
  assert(candidate.baseReleaseRevision && candidate.baseReleaseRevision === base.revision,
    "process candidate does not match the registered release package; build a new candidate");
  return buildRuntimeManifest({ ...releasePackage, runtimeProcessSelections: candidate.runtimeProcessSelections });
}

function checkProcessCandidateRuntimeContract(manifest) {
  const input = customerProcessDraftCheckInput(manifest);
  if (!input.runtimeProcessSelections.length) return;
  const result = JSON.parse(execFileSync("go", customerProcessDraftCheckArgs, {
    cwd: path.join(repoRoot, "server"),
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    input: JSON.stringify(input),
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 128 * 1024,
  }));
  assert(result.code === "", `process candidate rejected by the runtime contract: ${result.code}`);
}

function buildLocalTestApplyRuntimeManifest(
  config,
  catalog = customerPackageCatalog,
) {
  validateCatalog(catalog);
  validatePackage(config, catalog);
  assert(
    config.sourcePolicy?.localTestApplyEnabled === true,
    "local test apply requires an explicitly enabled tracked customer package",
  );
  const manifest = createManifestProjection(config, catalog, {
    publishable: true,
    productVersion: LOCAL_TEST_PRODUCT_VERSION,
    applyPurpose: LOCAL_TEST_APPLY_PURPOSE,
  });
  manifest.revision = customerConfigRevision(manifest, `${config.customerKey}-local-config`);
  validateRuntimeManifest(manifest, {
    publishable: true,
    purpose: LOCAL_TEST_APPLY_PURPOSE,
  });
  return manifest;
}

function assertNoForbiddenKeys(value, currentPath = "runtimeManifest") {
  if (!value || typeof value !== "object") {
    return;
  }
  for (const [key, nestedValue] of Object.entries(value)) {
    assert(
      !FORBIDDEN_RUNTIME_KEYS.includes(key),
      `${currentPath}.${key} must not embed raw rows, secrets, SQL or executable code payloads`,
    );
    assertNoForbiddenKeys(nestedValue, `${currentPath}.${key}`);
  }
}

function validateFlowAndPolicyCatalogs(manifest) {
  const flowCatalog = manifest.compiled_snapshot.flowCatalog;
  assert(flowCatalog && typeof flowCatalog === "object", "compiled_snapshot.flowCatalog must exist");
  assert(flowCatalog.runtime_enabled === false, "flowCatalog must not enable runtime flow execution");
  assert(flowCatalog.catalog_status === "preview_only", "flowCatalog must stay preview_only");
  assert(Array.isArray(flowCatalog.business_flows), "flowCatalog.business_flows must be an array");
  assert(Array.isArray(flowCatalog.state_machines), "flowCatalog.state_machines must be an array");
  for (const stateMachine of flowCatalog.state_machines) {
    assert(stateMachine.status === "preview_only", `${stateMachine.key}.status must stay preview_only`);
    assert(Array.isArray(stateMachine.states) && stateMachine.states.length > 0, `${stateMachine.key}.states must not be empty`);
    assert(Array.isArray(stateMachine.transitions), `${stateMachine.key}.transitions must be an array`);
  }

  const policyCatalog = manifest.compiled_snapshot.policyCatalog;
  assert(policyCatalog && typeof policyCatalog === "object", "compiled_snapshot.policyCatalog must exist");
  assert(policyCatalog.runtime_enabled === false, "policyCatalog must not enable arbitrary policy execution");
  assert(policyCatalog.catalog_status === "preview_only", "policyCatalog must stay preview_only");
  assert(Array.isArray(policyCatalog.process_policies), "policyCatalog.process_policies must be an array");
  const allowedPolicyKeys = new Set(customerPackageCatalog.policies.map((policy) => policy.key));
  for (const policy of policyCatalog.process_policies) {
    assert(allowedPolicyKeys.has(policy.key), `policyCatalog references unknown policy: ${policy.key}`);
    assert(policy.status === "preview_only", `${policy.key}.status must stay preview_only`);
    assert(policy.runtime_enabled === false, `${policy.key}.runtime_enabled must stay false`);
    assert(policy.rule_count > 0, `${policy.key}.rule_count must be positive`);
    assert(Array.isArray(policy.rules), `${policy.key}.rules must be an array`);
    assert(policy.rules.length === policy.rule_count, `${policy.key}.rules must match rule_count`);
    for (const [ruleIndex, rule] of policy.rules.entries()) {
      const rulePath = `${policy.key}.rules[${ruleIndex}]`;
      assert(rule && typeof rule === "object" && !Array.isArray(rule), `${rulePath} must be a rule object`);
      assert(
        customerPackageSchema.requiredProcessPolicyRuleTriggerKeys.some(
          (key) => typeof rule[key] === "string" && rule[key].trim() !== "",
        ),
        `${rulePath} must declare key or when`,
      );
      assert(
        customerPackageSchema.requiredProcessPolicyRuleResultKeys.some(
          (key) => typeof rule[key] === "string" && rule[key].trim() !== "",
        ),
        `${rulePath} must declare decision or action`,
      );
      for (const [key, value] of Object.entries(rule)) {
        assert(
          customerPackageSchema.allowedProcessPolicyRuleKeys.includes(key),
          `${rulePath}.${key} is not an allowed policy rule field`,
        );
        assert(typeof value === "string" && value.trim() !== "", `${rulePath}.${key} must be a non-empty string`);
      }
    }
  }

  const extensionPointCatalog = manifest.compiled_snapshot.extensionPointCatalog;
  assert(
    extensionPointCatalog && typeof extensionPointCatalog === "object",
    "compiled_snapshot.extensionPointCatalog must exist",
  );
  assert(
    extensionPointCatalog.runtime_enabled === false,
    "extensionPointCatalog must not enable customer code execution",
  );
  assert(
    ["controlled_empty", "contract_preview_only"].includes(extensionPointCatalog.catalog_status),
    "extensionPointCatalog must declare controlled_empty or contract_preview_only until reviewed extension contracts exist",
  );
  assert(Array.isArray(extensionPointCatalog.extension_points), "extensionPointCatalog.extension_points must be an array");
  assert(
    extensionPointCatalog.extension_points.length > 0 ||
      extensionPointCatalog.catalog_status === "controlled_empty",
    "extensionPointCatalog must declare controlled_empty when no extension points are bound",
  );
  assert(
    extensionPointCatalog.extension_points.length === 0 ||
      extensionPointCatalog.catalog_status === "contract_preview_only",
    "extensionPointCatalog must declare contract_preview_only when extension points are bound",
  );
  assert(
    extensionPointCatalog.implementation_source === "not_implemented",
    "extensionPointCatalog must declare runtime extensions as not implemented",
  );
  assert(
    extensionPointCatalog.handler_allowed === false,
    "extensionPointCatalog must not allow executable handlers",
  );
  assert(
    extensionPointCatalog.customer_package_handler_allowed === false,
    "extensionPointCatalog must not allow handlers from customer packages",
  );
  assert(
    Array.isArray(extensionPointCatalog.blocked_reasons) &&
      extensionPointCatalog.blocked_reasons.includes("no_reviewed_extension_contract") &&
      extensionPointCatalog.blocked_reasons.includes("customer_package_handler_forbidden"),
    "extensionPointCatalog.blocked_reasons must explain why runtime extensions stay blocked",
  );
  for (const extensionPoint of extensionPointCatalog.extension_points) {
    assert(extensionPoint.runtime_enabled === false, `${extensionPoint.key}.runtime_enabled must stay false`);
    assert(extensionPoint.handler == null, `${extensionPoint.key} must not publish executable handlers`);
    assert(extensionPoint.module == null, `${extensionPoint.key} must not publish executable modules`);
    assert(
      extensionPoint.implementation_source === "not_implemented",
      `${extensionPoint.key}.implementation_source must declare runtime extensions as not implemented`,
    );
    assert(extensionPoint.handler_allowed === false, `${extensionPoint.key}.handler_allowed must stay false`);
    assert(
      extensionPoint.customer_package_handler_allowed === false,
      `${extensionPoint.key}.customer_package_handler_allowed must stay false`,
    );
    assert(
      Array.isArray(extensionPoint.blocked_reasons) &&
        extensionPoint.blocked_reasons.includes("no_reviewed_extension_contract") &&
        extensionPoint.blocked_reasons.includes("customer_package_handler_forbidden"),
      `${extensionPoint.key}.blocked_reasons must explain why runtime extension stays blocked`,
    );
  }
}

function validateRuntimeProcessSelections(manifest) {
  assert(
    manifest.compiled_snapshot.processDefinitions == null,
    "compiled_snapshot must not publish customer-defined process node graphs",
  );
  const selections = manifest.compiled_snapshot.runtimeProcessSelections;
  assert(
    Array.isArray(selections),
    "compiled_snapshot.runtimeProcessSelections must be an array",
  );
  const allowedContracts = new Map(
    customerPackageSchema.allowedRuntimeProcessSelections.map((selection) => [
      `${selection.processKey}/${selection.processVersion}`,
      selection,
    ]),
  );
  const selectedProcessKeys = new Set();
  for (const [index, selection] of selections.entries()) {
    const selectionPath = `compiled_snapshot.runtimeProcessSelections[${index}]`;
    assert(
      selection && typeof selection === "object" && !Array.isArray(selection),
      `${selectionPath} must be an object`,
    );
    assert(
      JSON.stringify(Object.keys(selection).sort()) ===
        JSON.stringify([
          "business_ref_type",
          "process_key",
          "process_version",
          "variant_key",
        ]),
      `${selectionPath} must contain selection identifiers only`,
    );
    assert(
      !selectedProcessKeys.has(selection.process_key),
      `${selectionPath}.process_key must not be duplicated`,
    );
    selectedProcessKeys.add(selection.process_key);
    const contract = allowedContracts.get(
      `${selection.process_key}/${selection.process_version}`,
    );
    assert(
      contract,
      `${selectionPath} must select a registered process/version`,
    );
    assert(
      contract.variantKeys.includes(selection.variant_key),
      `${selectionPath}.variant_key is not registered`,
    );
    assert(
      selection.business_ref_type === contract.businessRefType,
      `${selectionPath}.business_ref_type must be ${contract.businessRefType}`,
    );
  }
}

function assertNoLegacyRuntimeGraphMetadata(
  value,
  currentPath = "runtimeManifest",
) {
  if (!value || typeof value !== "object") {
    return;
  }
  for (const [key, nestedValue] of Object.entries(value)) {
    assert(
      key !== "processDefinitions" && !key.startsWith("runtime_loader"),
      `${currentPath}.${key} must not publish customer-defined runtime graph metadata`,
    );
    assert(
      nestedValue !== "runtime_loader_ready" &&
        nestedValue !== "runtime_loader_start_ready",
      `${currentPath}.${key} must not claim runtime loader readiness`,
    );
    assertNoLegacyRuntimeGraphMetadata(nestedValue, `${currentPath}.${key}`);
  }
}

function validateRuntimeManifest(
  manifest,
  { publishable = true, purpose = "formal", publishedRevision = false } = {},
) {
  assert(typeof publishedRevision === "boolean", "publishedRevision must be a boolean");
  assert(
    purpose === "formal" || purpose === LOCAL_TEST_APPLY_PURPOSE,
    "runtime manifest validation purpose is unsupported",
  );
  assert(
    manifest.manifest_schema_version === MANIFEST_SCHEMA_VERSION,
    `manifest_schema_version must be ${MANIFEST_SCHEMA_VERSION}`,
  );
  assert(
    manifest.process_contract_version === PROCESS_CONTRACT_VERSION,
    `process_contract_version must be ${PROCESS_CONTRACT_VERSION}`,
  );
  assert(manifest.publishable === publishable, "publishable must match compile mode");
  assert(manifest.runtime_enabled === publishable, "runtime_enabled must match compile mode");
  assert(
    manifest.manifest_status ===
      (publishable ? "runtime_compile_ready" : "preview_only"),
    "manifest_status must match compile mode",
  );
  assert(typeof manifest.customer_key === "string" && manifest.customer_key.trim() !== "", "customer_key must be set");
  assert(typeof manifest.revision === "string" && manifest.revision.trim() !== "", "revision must be set");
  const revisionNamespace = `${manifest.customer_key}-${purpose === LOCAL_TEST_APPLY_PURPOSE ? "local-config" : "config"}`;
  assert(
    manifest.revision.length <= 64,
    "revision must fit the customer_config_revisions schema limit",
  );

  assert(
    manifest.product_version ===
      (purpose === LOCAL_TEST_APPLY_PURPOSE
        ? LOCAL_TEST_PRODUCT_VERSION
        : FORMAL_PRODUCT_VERSION),
    "product_version must match the runtime manifest purpose",
  );
  assert(manifest.compiled_snapshot && typeof manifest.compiled_snapshot === "object", "compiled_snapshot must exist");
  assert(
    manifest.compiled_snapshot.customer?.key === manifest.customer_key,
    "compiled_snapshot.customer.key must match customer_key",
  );
  const packageSnapshot = manifest.compiled_snapshot.package;
  assert(
    packageSnapshot && typeof packageSnapshot === "object",
    "compiled_snapshot.package must exist",
  );
  if (purpose === LOCAL_TEST_APPLY_PURPOSE) {
    assert(
      manifest.compiled_snapshot.applyPurpose === LOCAL_TEST_APPLY_PURPOSE,
      "local test manifest must declare its apply purpose",
    );
    assert(
      packageSnapshot.status !== "release_ready" &&
        packageSnapshot.runtimeEnabled === false &&
        packageSnapshot.previewOnly === true &&
        packageSnapshot.publishEnabled === false,
      "local test manifest must preserve the tracked draft package boundary",
    );
  } else {
    assert(
      manifest.compiled_snapshot.applyPurpose == null,
      "formal runtime manifest must not carry a local test apply purpose",
    );
    if (publishable) {
      assert(
        packageSnapshot.status === "release_ready" &&
          packageSnapshot.runtimeEnabled === true &&
          packageSnapshot.previewOnly === false &&
          packageSnapshot.publishEnabled === true,
        "formal publishable manifest requires a release-ready package snapshot",
      );
    }
  }
  assert(Array.isArray(manifest.compiled_snapshot.pages), "compiled_snapshot.pages must be an array");
  const pageKeys = uniqueSorted(manifest.compiled_snapshot.pages);
  assert(pageKeys.length > 0, "compiled_snapshot.pages must not be empty");
  const allowedPageKeys = new Set(RUNTIME_PAGE_KEYS);
  for (const pageKey of pageKeys) {
    assert(allowedPageKeys.has(pageKey), `compiled_snapshot.pages contains unsupported page key: ${pageKey}`);
  }
  assert(pageKeys.includes("sales-orders"), "compiled_snapshot.pages must include formal ERP page keys");
  assert(Array.isArray(manifest.module_states) && manifest.module_states.length > 0, "module_states must not be empty");
  assert(Array.isArray(manifest.role_profiles) && manifest.role_profiles.length > 0, "role_profiles must not be empty");
  assert(Array.isArray(manifest.access_entitlements) && manifest.access_entitlements.length > 0, "access_entitlements must not be empty");
  assert(Array.isArray(manifest.work_pools) && manifest.work_pools.length > 0, "work_pools must not be empty");
  assert(
    Array.isArray(manifest.work_pool_memberships) && manifest.work_pool_memberships.length > 0,
    "work_pool_memberships must not be empty",
  );
  const roleKeys = new Set(manifest.role_profiles.map((item) => item.role_key));
  for (const profile of manifest.role_profiles) {
    assert(profile.grants == null, `${profile.role_key} role profile must not duplicate entitlement grants`);
    assert(Array.isArray(profile.bundle_keys), `${profile.role_key} role profile bundle_keys must be an array`);
    assert(Array.isArray(profile.revokes), `${profile.role_key} role profile revokes must be an array`);
  }
  const rolePageProjections = manifest.compiled_snapshot.rolePageProjections;
  assert(
    rolePageProjections && typeof rolePageProjections === "object" && !Array.isArray(rolePageProjections),
    "compiled_snapshot.rolePageProjections must be an object",
  );
  for (const [roleKey, projectedPages] of Object.entries(rolePageProjections)) {
    assert(roleKeys.has(roleKey), `rolePageProjections contains unknown role: ${roleKey}`);
    assert(Array.isArray(projectedPages) && projectedPages.length > 0, `${roleKey} page projection must not be empty`);
    for (const pageKey of projectedPages) {
      assert(allowedPageKeys.has(pageKey), `${roleKey} page projection contains unsupported page: ${pageKey}`);
    }
  }
  assert(roleKeys.has("purchase"), "purchase work pool must map to backend purchase role key");
  assert(roleKeys.has("engineering"), "engineering work pool must map to backend engineering role key");
  assert(!roleKeys.has("purchasing"), "runtime manifest must not publish frontend-only purchasing app key");
  const workPoolKeys = new Set(manifest.work_pools.map((item) => item.pool_key));
  const membershipPoolKeys = new Set(manifest.work_pool_memberships.map((item) => item.pool_key));
  const entitlementRoleKeys = new Set(manifest.access_entitlements.map((item) => item.role_key));
  for (const pool of manifest.work_pools) {
    assert(
      membershipPoolKeys.has(pool.pool_key),
      `work pool ${pool.pool_key} must have at least one membership`,
    );
  }
  for (const membership of manifest.work_pool_memberships) {
    assert(workPoolKeys.has(membership.pool_key), `work pool membership references unknown pool: ${membership.pool_key}`);
    assert(roleKeys.has(membership.role_key), `work pool membership references unknown role: ${membership.role_key}`);
    assert(membership.enabled === true, `work pool membership ${membership.pool_key}/${membership.role_key} must stay enabled`);
  }
  for (const roleKey of roleKeys) {
    assert(entitlementRoleKeys.has(roleKey), `role profile ${roleKey} must have access entitlements`);
  }
  for (const entitlement of manifest.access_entitlements) {
    assert(roleKeys.has(entitlement.role_key), `access entitlement references unknown role: ${entitlement.role_key}`);
    assert(entitlement.scope_type === "customer", "access entitlement scope_type must be customer");
    assert(entitlement.enabled === true, `access entitlement ${entitlement.role_key}/${entitlement.capability_key} must stay enabled`);
  }
  const engineeringEntitlements = manifest.access_entitlements.filter((item) => item.role_key === "engineering");
  assert(
    manifest.access_entitlements.every((item) => item.scope_value === manifest.customer_key),
    "access entitlement scope_value must match customer_key",
  );
  for (const membership of manifest.work_pool_memberships) {
    const capabilities = manifest.access_entitlements
      .filter((item) => item.role_key === membership.role_key)
      .map((item) => item.capability_key);
    assert(
      capabilities.includes("workflow.task.read"),
      `work pool role ${membership.role_key} must have workflow.task.read`,
    );
    assert(
      capabilities.includes("workflow.task.update"),
      `work pool role ${membership.role_key} must have workflow.task.update`,
    );
  }
  assert(
    engineeringEntitlements.some((item) => item.capability_key === "mobile.engineering.access"),
    "engineering role must receive mobile engineering access entitlement",
  );
  const fieldPolicies = manifest.compiled_snapshot.fieldPolicies;
  assert(
    fieldPolicies && typeof fieldPolicies === "object" && !Array.isArray(fieldPolicies),
    "compiled_snapshot.fieldPolicies must be an object",
  );
  assert(
    fieldPolicies["customers.default"],
    "fieldPolicies must include the current customers runtime surface",
  );
  assert(
    fieldPolicies["suppliers.default"],
    "fieldPolicies must include the current suppliers runtime surface",
  );
  assert(
    fieldPolicies["sales_orders.default"],
    "fieldPolicies must include the current sales orders runtime surface",
  );
  assert(
    !fieldPolicies["sales_order_items.default"],
    "fieldPolicies must not publish sales order item draft fields before a runtime surface consumes them",
  );
  validateFlowAndPolicyCatalogs(manifest);
  validateRuntimeProcessSelections(manifest);
  const printTemplateDefaults = manifest.compiled_snapshot.printTemplateDefaults;
  assert(
    printTemplateDefaults && typeof printTemplateDefaults === "object" && !Array.isArray(printTemplateDefaults),
    "compiled_snapshot.printTemplateDefaults must exist",
  );
  const hasPrintTemplates = printTemplateDefaults.templates.length > 0;
  assert(
    printTemplateDefaults.runtime_enabled === hasPrintTemplates,
    "printTemplateDefaults runtime_enabled must match template presence",
  );
  assert(
    printTemplateDefaults.formal_runtime_consumed === hasPrintTemplates,
    "printTemplateDefaults formal runtime consumption must match effective session projection readiness",
  );
  assert(
    printTemplateDefaults.sales_order_print_template_enabled === false,
    "printTemplateDefaults must not enable sales order print templates",
  );
  assert(Array.isArray(printTemplateDefaults.templates), "printTemplateDefaults.templates must be an array");
  for (const item of printTemplateDefaults.templates) {
    assert(typeof item.template_key === "string" && item.template_key.trim() !== "", "print template default must include template_key");
    assert(
      item.status === "effective_session_projected",
      `${item.template_key} print template default must be projected through effective session`,
    );
    assert(item.runtime_consumed === true, `${item.template_key} print template default must be marked runtime consumed`);
    assert(item.supplier_defaults_allowed === false, `${item.template_key} must not override supplier business snapshots`);
    assert(item.party_defaults && typeof item.party_defaults === "object", `${item.template_key} party_defaults must be an object`);
    assert(Object.keys(item.party_defaults).length > 0, `${item.template_key} party_defaults must not be empty`);
    assert(
      Object.values(item.party_defaults).every(
        (value) => typeof value === "string" && value.trim() !== "",
      ),
      `${item.template_key} party_defaults must omit unconfirmed empty values`,
    );
    assert(typeof item.guardrail === "string" && item.guardrail.trim() !== "", `${item.template_key} guardrail must be set`);
  }
  assertNoForbiddenKeys(manifest);
  assertNoLegacyRuntimeGraphMetadata(manifest);
  // A transition must retain the frozen identity. Its saved manifest digest and
  // the backend's stored hash/status/CAS checks prove the already-published record.
  assert(
    publishedRevision
      ? isCustomerConfigRevision(manifest.revision) && manifest.revision.startsWith(`${manifest.customer_key}-`)
      : manifest.revision === customerConfigRevision(manifest, revisionNamespace),
    "revision must be namespaced by customer_key and derive from the complete manifest content",
  );
}

export function isCustomerConfigRevision(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u.test(value);
}

function writeManifest(outPath, manifest) {
  const absoluteOutPath = path.resolve(repoRoot, outPath);
  assert(
    absoluteOutPath.startsWith(path.join(repoRoot, "output") + path.sep),
    "--out must write under output/",
  );
  mkdirSync(path.dirname(absoluteOutPath), { recursive: true });
  writeFileSync(absoluteOutPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

function runCustomerConfigRuntimeManifest(args) {
  const mode = args.mode || (args.out ? "preview" : "validate");
  const processCandidatePath = args["process-candidate"];
  assert(ALLOWED_MODES.includes(mode), `unsupported mode: ${mode}`);
  assert(!processCandidatePath || mode === "preview" || mode === "compile",
    "--process-candidate requires --mode preview or --mode compile");
  assert(
    !args.out || mode === "preview" || mode === "compile",
    "--out requires --mode preview or --mode compile",
  );
  const config =
    mode === "preview"
      ? getCustomerPackage(args.customer)
      : getCustomerReleasePackage(args.customer);
  assert(
    config,
    mode === "preview"
      ? `unknown customer package: ${args.customer}`
      : `customer package has no explicitly registered release-ready input: ${args.customer}`,
  );
  assert(existsSync(path.join(repoRoot, "server/internal/biz/customer_config.go")), "customer_config usecase must exist");
  let manifest;
  if (processCandidatePath) {
    const candidate = JSON.parse(readFileSync(processCandidatePath, "utf8"));
    manifest = mode === "preview"
      ? buildProcessCandidatePreview(config, candidate)
      : buildProcessCandidateRelease(getCustomerPackage(args.customer), config, candidate);
    checkProcessCandidateRuntimeContract(manifest);
  } else {
    manifest = mode === "preview" ? buildRuntimePreviewManifest(config) : buildRuntimeManifest(config);
  }
  if (args.out) {
    writeManifest(args.out, manifest);
  }
  return {
    mode,
    manifest,
  };
}

function normalizeCustomerKeys(args) {
  if (args.all === true) {
    assert(
      !Array.isArray(args.customers) || args.customers.length === 0,
      "--all and --customer are mutually exclusive",
    );
    return listCustomerPackageKeys();
  }
  const requestedCustomers =
    Array.isArray(args.customers) && args.customers.length > 0
      ? args.customers
      : [args.customer || "yoyoosun"];
  const customerKeys = requestedCustomers.map((customerKey) =>
    String(customerKey || "").trim(),
  );
  assert(
    customerKeys.every((customerKey) => customerKey !== ""),
    "--customer must be a non-empty customer key",
  );
  assert(
    new Set(customerKeys).size === customerKeys.length,
    "--customer entries must not be duplicated",
  );
  return customerKeys;
}

function runCustomerConfigRuntimeManifestMany(args) {
  const customerKeys = normalizeCustomerKeys(args);
  assert(
    (!args.out && !args["process-candidate"]) || customerKeys.length === 1,
    "--out only supports one customer runtime manifest; run once per customer",
  );
  return customerKeys.map((customerKey) =>
    runCustomerConfigRuntimeManifest({
      ...args,
      customer: customerKey,
    }),
  );
}

function main() {
  const args = parseCustomerPackageArgs(process.argv.slice(2), { allowProcessCandidate: true });
  if (args.help) {
    printHelp();
    return;
  }
  const results = runCustomerConfigRuntimeManifestMany(args);
  for (const result of results) {
    console.log(
      `customer config runtime manifest ${result.mode} ok: ${result.manifest.customer_key}, revision=${result.manifest.revision}, modules=${result.manifest.module_states.length}, roles=${result.manifest.role_profiles.length}, entitlements=${result.manifest.access_entitlements.length}`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

export {
  LOCAL_TEST_APPLY_PURPOSE,
  RUNTIME_PAGE_KEYS,
  buildLocalTestApplyRuntimeManifest,
  buildRuntimeManifest,
  buildRuntimePreviewManifest,
  runCustomerConfigRuntimeManifest,
  runCustomerConfigRuntimeManifestMany,
  validateRuntimeManifest,
};
