import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { readYoyoosunCustomerConfigExample } from "./lib/customer-config-example.mjs";

import { customerPackageCatalog } from "../../config/catalog/customerPackageCatalog.mjs";
import { demoCustomerPackage } from "../../config/customers/demo/customerPackage.mjs";
import { listCustomerPackageKeys } from "../../config/customers/index.mjs";
import { referenceCustomerPackage } from "../../config/customers/reference-customer/customerPackage.mjs";
import { yoyoosunCustomerPackage } from "../../config/customers/yoyoosun/customerPackage.mjs";
import { yoyoosunReleasePackage } from "../../config/customers/yoyoosun/releasePackage.mjs";
import { yoyoosunMenuConfig } from "../../config/customers/yoyoosun/menuConfig.mjs";
import { customerPackageFieldGuide } from "../../config/schemas/customerPackageFieldGuide.mjs";
import { customerPackageFieldTrace, customerPackageObjectTrace } from "../../config/schemas/customerPackageFieldTrace.mjs";
import { getNavigationSections } from "../../web/src/erp/config/seedData.mjs";
import { progressBoardAccess, progressBoardViews } from "../../web/src/erp/utils/progressBoardAccess.mjs";
import { canReviewCosts } from "../../web/src/erp/utils/productionCost.mjs";
import {
  LOCAL_TEST_APPLY_PURPOSE,
  RUNTIME_PAGE_KEYS,
  buildLocalTestApplyRuntimeManifest,
  customerConfigRevision,
  buildRuntimeManifest as compileRuntimeManifest,
  buildRuntimePreviewManifest,
  runCustomerConfigRuntimeManifest,
  runCustomerConfigRuntimeManifestMany,
  validateRuntimeManifest,
} from "./customer-config-runtime-manifest.mjs";

const runtimeManifestSource = readFileSync(
  new URL("./customer-config-runtime-manifest.mjs", import.meta.url),
  "utf8",
);

test("configuration revisions follow content, not package counters or object key order", () => {
  for (const config of [yoyoosunReleasePackage, demoCustomerPackage, referenceCustomerPackage]) {
    const manifest = buildRuntimeManifest(config);
    const namespace = `${config.customerKey}-config`;
    assert.equal(buildRuntimeManifest(config).revision, manifest.revision);
    assert.equal(customerConfigRevision(manifest, namespace), manifest.revision);
    assert.ok(manifest.revision.length <= 64);
    const reordered = (value) => Array.isArray(value)
      ? value.map(reordered)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reordered(item)]))
        : value;
    assert.equal(customerConfigRevision(reordered(manifest), namespace), manifest.revision);
    assert.notEqual(customerConfigRevision(manifest, `${config.customerKey}-local-config`), manifest.revision);

    const changed = structuredClone(manifest);
    changed.module_states[0].reason = "reviewed configuration content";
    assert.notEqual(customerConfigRevision(changed, namespace), manifest.revision);
    assert.throws(() => validateRuntimeManifest(changed), /complete manifest content/u);
    changed.revision = customerConfigRevision(changed, namespace);
    validateRuntimeManifest(changed);
  }
});

function releaseReadyPackage(config) {
  return {
    ...config,
    status: "release_ready",
    runtimeEnabled: true,
    sourcePolicy: {
      ...config.sourcePolicy,
      previewOnly: false,
      publishEnabled: true,
    },
  };
}

function buildRuntimeManifest(config = yoyoosunReleasePackage) {
  return compileRuntimeManifest(
    config.status === "release_ready" ? config : releaseReadyPackage(config),
  );
}

function tracePathExists(object, tracePath) {
  const pathParts = tracePath.replace(/\[(?:\*)?\]/gu, ".*").split(".");
  let values = [object];
  for (const part of pathParts) {
    values = values.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      if (part === "*") return Object.values(value);
      return Object.hasOwn(value, part) ? [value[part]] : [];
    });
  }
  return values.length > 0;
}

test("field trace paths resolve against compiled JSON and the deployed frontend configuration", () => {
  const source = yoyoosunReleasePackage;
  const manifest = buildRuntimeManifest({
    ...source,
    fieldPolicyOverrides: [{ surfaceKey: "sales_orders.default", fieldKey: "source_no", visible: false, reason: "评审夹具" }],
    printTemplateDefaults: source.printTemplateDefaults.map((item) => ({
      ...item,
      partyDefaults: { ...item.partyDefaults, buyerPhone: "样本联系信息", buyerSigner: "样本签字方" },
    })),
    processPolicies: source.processPolicies.map((item, index) => index === 0 ? {
      ...item,
      rules: [{ ...item.rules[0], when: "样本条件", action: "样本预览动作", note: "样本评审说明" }],
    } : item),
    extensionPoints: [{ key: "review-fixture", label: "样本扩展", status: "preview_only", runtimeEnabled: false, guardrail: "仅用于验证清单路径" }],
  });
  const installed = readYoyoosunCustomerConfigExample();
  const overlay = { window: {} };
  overlay.window.__PLUSH_ERP_CUSTOMER_CONFIG__ = {
    ...installed,
    desktopMenu: { ...installed.desktopMenu, itemOverrides: { customers: { label: "样本客户档案" } } },
  };
  assert(getNavigationSections(overlay.window.__PLUSH_ERP_CUSTOMER_CONFIG__).flatMap((section) => section.items)
    .some((item) => item.label === "样本客户档案"));

  const guided = customerPackageFieldGuide.flatMap((group) => group.fields);
  assert.deepEqual(guided.map((field) => field.path).sort(), Object.keys(customerPackageFieldTrace).sort());
  for (const { path: sourcePath, trace } of guided) {
    if (trace.kind === "source") {
      assert.equal(trace.path, "");
    } else {
      assert(tracePathExists(trace.kind === "frontend" ? overlay : manifest, trace.path), `${sourcePath} -> ${trace.path}`);
    }
  }
  for (const trace of Object.values(customerPackageObjectTrace)) assert(tracePathExists(manifest, trace.path), trace.path);
  assert.deepEqual(manifest.compiled_snapshot.fieldPolicies["sales_orders.default"].source_no, { visible: false });
  assert.equal(manifest.compiled_snapshot.policyCatalog.runtime_enabled, false);
  assert.equal(manifest.compiled_snapshot.extensionPointCatalog.runtime_enabled, false);
});

function navigationPageKeys() {
  return getNavigationSections().flatMap((section) =>
    section.items.map((item) => item.key),
  );
}

function selectionByProcess(manifest, processKey) {
  return manifest.compiled_snapshot.runtimeProcessSelections.find(
    (selection) => selection.process_key === processKey,
  );
}

function assertSelectionOnlyManifest(manifest) {
  assert.equal(manifest.compiled_snapshot.processDefinitions, undefined);
  for (const selection of manifest.compiled_snapshot.runtimeProcessSelections) {
    assert.deepEqual(Object.keys(selection).sort(), [
      "business_ref_type",
      "process_key",
      "process_version",
      "variant_key",
    ]);
  }
}

test("customer-config-runtime-manifest: runtime page allowlist follows desktop navigation truth", () => {
  assert.deepEqual(RUNTIME_PAGE_KEYS, navigationPageKeys());
  assert(RUNTIME_PAGE_KEYS.includes("sales-orders"));
  assert(RUNTIME_PAGE_KEYS.includes("permission-center"));
  assert(RUNTIME_PAGE_KEYS.includes("system-audit-logs"));
  assert(!RUNTIME_PAGE_KEYS.includes("help-center"));
  assert(!RUNTIME_PAGE_KEYS.includes("operations-facts"));
});

test("engineering keeps reference reads without process management entitlements or pages", () => {
  const manifest = buildRuntimeManifest();
  const actions = manifest.access_entitlements.filter((entry) => entry.role_key === "engineering").map((entry) => entry.capability_key);
  for (const key of ["process.read", "customer.read", "supplier.read", "bom.update", "sales_order.engineering.update"]) {
    assert.ok(actions.includes(key), `engineering keeps ${key}`);
  }
  for (const key of ["process.create", "process.update", "process.disable"]) {
    assert.ok(!actions.includes(key), `engineering must not receive ${key}`);
  }
  const projection = manifest.compiled_snapshot.rolePageProjections.engineering;
  assert.ok(projection);
  for (const key of ["processes", "customers", "suppliers", "processing-contracts", "production-orders", "accessories-purchase"]) {
    assert.ok(!projection.includes(key), `engineering must not see ${key}`);
  }
});

test("PMC owns process maintenance while actual production assignment stays separate", () => {
  for (const manifest of [buildRuntimeManifest(), buildLocalTestApplyRuntimeManifest(yoyoosunCustomerPackage)]) {
    assert.ok(manifest.compiled_snapshot.rolePageProjections.pmc.includes("processes"));
    for (const capability of ["process.create", "process.update", "process.disable"]) {
      const roles = manifest.access_entitlements
        .filter((entry) => entry.enabled && entry.capability_key === capability)
        .map((entry) => entry.role_key);
      assert.deepEqual(roles, ["pmc"], `${capability} belongs to PMC`);
    }
    assert.ok(!manifest.access_entitlements.some((entry) => entry.enabled && entry.role_key === "pmc" && entry.capability_key === "production.wip.assign"));
  }
});

test("customer-config-runtime-manifest: boss and PMC progress visibility includes WIP reading without execution grants", () => {
  const manifest = buildRuntimeManifest();
  for (const roleKey of ["boss", "pmc"]) {
    const actions = manifest.access_entitlements
      .filter((entry) => entry.role_key === roleKey && entry.enabled)
      .map((entry) => entry.capability_key);
    for (const action of ["erp.business_dashboard.read", "sales_order.read", "sales_order_item.read", "pmc.plan.read", "production.wip.read", "workflow.task.read"]) {
      assert(actions.includes(action), `${roleKey} lacks ${action}`);
    }
    for (const action of ["production.wip.execute", "production.wip.rework", "production.fact.post"]) {
      assert(!actions.includes(action), `${roleKey} must not gain ${action}`);
    }
  }
});

test("customer-config-runtime-manifest: warehouse maintenance stays with the warehouse role", () => {
  const manifest = buildLocalTestApplyRuntimeManifest(yoyoosunCustomerPackage);
  const maintenanceRoles = manifest.access_entitlements
    .filter((entry) => entry.enabled && entry.capability_key === "warehouse.manage")
    .map((entry) => entry.role_key);
  assert.deepEqual(maintenanceRoles, ["warehouse"]);
  assert.ok(manifest.access_entitlements.some((entry) =>
    entry.enabled && entry.role_key === "boss" && entry.capability_key === "warehouse.inventory.read",
  ));
});

test("customer-config-runtime-manifest: formal compile rejects every tracked draft package", () => {
  for (const config of [
    demoCustomerPackage,
    referenceCustomerPackage,
    yoyoosunCustomerPackage,
  ]) {
    assert.equal(config.status, "draft");
    assert.equal(config.runtimeEnabled, false);
    assert.equal(config.sourcePolicy.previewOnly, true);
    assert.equal(config.sourcePolicy.publishEnabled, false);
    assert.throws(
      () => compileRuntimeManifest(config),
      /formal runtime compile requires a release-ready package with runtime and publish enabled/,
    );
  }
});

test("customer-config-runtime-manifest: formal CLI uses only the registered yoyoosun release input", () => {
  const result = runCustomerConfigRuntimeManifest({
    customer: "yoyoosun",
    mode: "validate",
    out: "",
  });
  assert.equal(result.manifest.publishable, true);
  assert.equal(result.manifest.revision, customerConfigRevision(result.manifest, "yoyoosun-config"));

  assert.throws(
    () =>
      runCustomerConfigRuntimeManifest({
        customer: "demo",
        mode: "validate",
        out: "",
      }),
    /no explicitly registered release-ready input/u,
  );
});

test("customer-config-runtime-manifest: preview stays explicitly non-publishable", () => {
  const manifest = buildRuntimePreviewManifest(yoyoosunCustomerPackage);

  assert.equal(manifest.publishable, false);
  assert.equal(manifest.runtime_enabled, false);
  assert.equal(manifest.manifest_status, "preview_only");
  assert.equal(manifest.compiled_snapshot.package.status, "draft");
  assert.equal(manifest.compiled_snapshot.package.runtimeEnabled, false);
  assert.equal(manifest.compiled_snapshot.package.previewOnly, true);
  assert.equal(manifest.compiled_snapshot.package.publishEnabled, false);
  assertSelectionOnlyManifest(manifest);
  validateRuntimeManifest(manifest, { publishable: false });
});

test("customer-config-runtime-manifest: local test apply is content-addressed and isolated from formal release", () => {
  const first = buildLocalTestApplyRuntimeManifest(yoyoosunCustomerPackage);
  const second = buildLocalTestApplyRuntimeManifest(yoyoosunCustomerPackage);

  assert.equal(first.manifest_status, "runtime_compile_ready");
  assert.equal(first.runtime_enabled, true);
  assert.equal(first.publishable, true);
  assert.equal(first.product_version, "local-customer-package-test-apply");
  assert.equal(first.compiled_snapshot.applyPurpose, LOCAL_TEST_APPLY_PURPOSE);
  assert.equal(first.compiled_snapshot.package.status, "draft");
  assert.equal(first.compiled_snapshot.package.runtimeEnabled, false);
  assert.equal(first.compiled_snapshot.package.previewOnly, true);
  assert.equal(first.compiled_snapshot.package.publishEnabled, false);
  assert.match(
    first.revision,
    /^yoyoosun-local-config\.[a-f0-9]{24}$/u,
  );
  assert.equal(second.revision, first.revision);
  assert(first.revision.length <= 64);
  assert.deepEqual(second, first);
  validateRuntimeManifest(first, {
    publishable: true,
    purpose: LOCAL_TEST_APPLY_PURPOSE,
  });
  assert.throws(
    () => validateRuntimeManifest(first),
    /revision must be namespaced|product_version must match|local test apply purpose/u,
  );

  const changedPackage = structuredClone(yoyoosunCustomerPackage);
  changedPackage.label = `${changedPackage.label} 本地变更`;
  const changed = buildLocalTestApplyRuntimeManifest(changedPackage);
  assert.notEqual(changed.revision, first.revision);
});

test("customer-config-runtime-manifest: local test apply requires tracked opt-in", () => {
  const disabled = structuredClone(yoyoosunCustomerPackage);
  disabled.sourcePolicy.localTestApplyEnabled = false;
  assert.throws(
    () => buildLocalTestApplyRuntimeManifest(disabled),
    /explicitly enabled tracked customer package/u,
  );
});

test("customer-config-runtime-manifest: formal payload publishes versions and selection identifiers only", () => {
  const manifest = buildRuntimeManifest();

  assert.equal(manifest.manifest_schema_version, "customer-config-manifest/v1");
  assert.equal(manifest.process_contract_version, "customer-process-contract/v1");
  assert.equal(manifest.publishable, true);
  assert.equal(manifest.runtime_enabled, true);
  assert.equal(manifest.manifest_status, "runtime_compile_ready");
  assert.equal(manifest.customer_key, "yoyoosun");
  assert.equal(
    manifest.revision,
    customerConfigRevision(manifest, "yoyoosun-config"),
  );
  assert.equal(manifest.product_version, "local-customer-package");
  assert.equal(manifest.compiled_snapshot.package.status, "release_ready");
  assert.equal(manifest.compiled_snapshot.package.runtimeEnabled, true);
  assert.equal(manifest.compiled_snapshot.package.previewOnly, false);
  assert.equal(manifest.compiled_snapshot.package.publishEnabled, true);
  assertSelectionOnlyManifest(manifest);
  assert.deepEqual(
    manifest.compiled_snapshot.runtimeProcessSelections.map(
      (selection) => selection.process_key,
    ),
    [
      "sales_order_acceptance",
      "material_supply",
      "finished_goods_delivery",
      "finance_payment_approval",
      "inventory_adjustment_approval",
      "production_exception_approval",
    ],
  );
  validateRuntimeManifest(manifest);
});

test("customer-config-runtime-manifest: customer package cannot publish runtime node graphs", () => {
  for (const forbiddenName of [
    "findWorkflow",
    "findWorkflowNode",
    "salesOrderAcceptanceProcessDefinitionFromPackage",
    "materialSupplyProcessDefinitionFromPackage",
    "finishedGoodsDeliveryProcessDefinitionFromPackage",
    "processDefinitionsFromPackage",
    "validateProcessDefinitions",
  ]) {
    assert.doesNotMatch(runtimeManifestSource, new RegExp(`function ${forbiddenName}\\b`, "u"));
  }

  const manifest = buildRuntimeManifest();
  const injectedGraph = structuredClone(manifest);
  injectedGraph.compiled_snapshot.processDefinitions = {
    sales_order_acceptance: { nodes: [] },
  };
  assert.throws(
    () => validateRuntimeManifest(injectedGraph),
    /must not publish customer-defined process node graphs/,
  );
});

test("customer-config-runtime-manifest: yoyoosun selects registered Product Core variants", () => {
  const manifest = buildRuntimeManifest();

  assert.deepEqual(selectionByProcess(manifest, "sales_order_acceptance"), {
    process_key: "sales_order_acceptance",
    process_version: "v1",
    variant_key: "approval_engineering_pmc",
    business_ref_type: "sales_order",
  });
  assert.deepEqual(selectionByProcess(manifest, "material_supply"), {
    process_key: "material_supply",
    process_version: "v1",
    variant_key: "purchase_order_approval",
    business_ref_type: "purchase_order",
  });
  assert.deepEqual(selectionByProcess(manifest, "finished_goods_delivery"), {
    process_key: "finished_goods_delivery",
    process_version: "v1",
    variant_key: "shipment_finance_approval",
    business_ref_type: "shipment",
  });
});

test("customer-config-runtime-manifest: demo and yoyoosun may select different registered variants", () => {
  const demoManifest = buildRuntimeManifest(demoCustomerPackage);
  const yoyoosunManifest = buildRuntimeManifest(yoyoosunCustomerPackage);

  assert.equal(
    selectionByProcess(demoManifest, "sales_order_acceptance").variant_key,
    "approval_pmc",
  );
  assert.equal(
    selectionByProcess(yoyoosunManifest, "sales_order_acceptance").variant_key,
    "approval_engineering_pmc",
  );
  assertSelectionOnlyManifest(demoManifest);
  assertSelectionOnlyManifest(yoyoosunManifest);
});

test("customer-config-runtime-manifest: reviewed reference clone compiles one bounded process selection", () => {
  const manifest = compileRuntimeManifest(
    releaseReadyPackage(referenceCustomerPackage),
  );

  assert.equal(referenceCustomerPackage.status, "draft");
  assert.equal(referenceCustomerPackage.runtimeEnabled, false);
  assert.equal(manifest.publishable, true);
  assert.deepEqual(
    manifest.compiled_snapshot.runtimeProcessSelections.map(
      (selection) => selection.process_key,
    ),
    ["sales_order_acceptance"],
  );
  assert.equal(
    manifest.work_pool_memberships.find(
      (membership) => membership.pool_key === "order_review",
    )?.role_key,
    "sales",
  );
  assert.equal(
    manifest.compiled_snapshot.fieldPolicies["suppliers.default"]
      .supplier_type.visible,
    false,
  );
});

test("customer-config-runtime-manifest: accepts registered subsets and rejects unknown or duplicate selections", () => {
  const manifest = buildRuntimeManifest();

  const unknownVariant = structuredClone(manifest);
  unknownVariant.compiled_snapshot.runtimeProcessSelections[0].variant_key =
    "customer_defined_graph";
  assert.throws(
    () => validateRuntimeManifest(unknownVariant),
    /variant_key is not registered/,
  );

  const duplicate = structuredClone(manifest);
  duplicate.compiled_snapshot.runtimeProcessSelections[1].process_key =
    "sales_order_acceptance";
  assert.throws(
    () => validateRuntimeManifest(duplicate),
    /process_key must not be duplicated/,
  );

  const missing = structuredClone(manifest);
  missing.compiled_snapshot.runtimeProcessSelections.pop();
  missing.revision = customerConfigRevision(missing, "yoyoosun-config");
  validateRuntimeManifest(missing);

  const selectionFree = structuredClone(manifest);
  selectionFree.compiled_snapshot.runtimeProcessSelections = [];
  selectionFree.revision = customerConfigRevision(selectionFree, "yoyoosun-config");
  validateRuntimeManifest(selectionFree);
});

test("customer-config-runtime-manifest: visible menu pages and module states compile from bounded catalogs", () => {
  const manifest = buildRuntimeManifest();
  assert.equal(yoyoosunMenuConfig.desktopMenu.presentation, "sectioned");
  const hidden = new Set(yoyoosunMenuConfig.desktopMenu.hiddenItemKeys);
  const visibleMenuKeys = yoyoosunMenuConfig.desktopMenu.sections
    .flatMap((section) => section.items)
    .filter((key) => !hidden.has(key));
  const financeMenu = yoyoosunMenuConfig.desktopMenu.sections.find(
    (section) => section.title === "财务管理",
  );
  assert.deepEqual(financeMenu?.items, [
    "receivables",
    "payables",
    "finance-payments",
  ]);
  const renderedMenu = getNavigationSections(yoyoosunMenuConfig);
  assert.deepEqual(renderedMenu.map(({ title, items }) => ({
    title, items: items.map(({ key }) => key),
  })), yoyoosunMenuConfig.desktopMenu.sections);

  for (const key of visibleMenuKeys) {
    assert(
      manifest.compiled_snapshot.pages.includes(key),
      `visible yoyoosun menu page must be published: ${key}`,
    );
  }
  assert.deepEqual(yoyoosunMenuConfig.desktopMenu.hiddenItemKeys, ["production-monthly-cost", "invoices"]);
  assert.deepEqual(yoyoosunMenuConfig.desktopMenu.routeOnlyItemKeys, []);
  const productionMenu = yoyoosunMenuConfig.desktopMenu.sections.find(
    (section) => section.title === "生产管理",
  );
  assert.deepEqual(productionMenu?.items, [
    "production-orders",
    "production-progress",
  ]);
  for (const candidate of [manifest, buildLocalTestApplyRuntimeManifest(yoyoosunCustomerPackage)]) {
    const pages = candidate.compiled_snapshot.rolePageProjections;
    const owners = (key) => Object.keys(pages).filter((role) => pages[role].includes(key)).sort();
    for (const key of hidden) {
      assert(candidate.compiled_snapshot.pages.includes(key));
      assert.deepEqual(owners(key), [], key);
    }
    for (const key of ["global-dashboard", "task-board"]) {
      assert.deepEqual(owners(key), Object.keys(pages).sort(), key);
    }
    assert.deepEqual(owners("business-dashboard"), ["boss", "pmc", "sales"]);
    assert(pages.production.includes("processing-contracts"));
    assert(!pages.production.includes("accessories-purchase"));
    assert(pages.warehouse.includes("production-progress"));
    const enabled = candidate.access_entitlements.filter((entry) => entry.enabled);
    for (const role of ["finance", "boss", "warehouse"]) {
      const actions = enabled.filter((e) => e.role_key === role).map((e) => e.capability_key);
      assert.equal(canReviewCosts({ permissions: actions, effective_session: { actions } }), role !== "warehouse", role);
      assert.equal(actions.includes("bom.read"), role === "boss", role);
      assert.equal(actions.includes("finance.cost.confirm"), role === "finance", role);
    }
    assert(enabled.some((entry) => entry.role_key === "finance" && entry.capability_key === "production.fact.read"));
    assert.deepEqual(
      enabled.filter((entry) => entry.capability_key === "finance.cost.confirm").map((entry) => entry.role_key),
      ["finance"],
    );
    assert(!enabled.some((entry) => entry.role_key === "finance" && entry.capability_key === "production.fact.post"));
  }
  const progressOwners = Object.entries(manifest.compiled_snapshot.rolePageProjections)
    .filter(([roleKey, pageKeys]) => {
      const permissions = manifest.access_entitlements
        .filter((entry) => entry.enabled && entry.role_key === roleKey)
        .map((entry) => entry.capability_key);
      const access = progressBoardAccess({
        roles: [{ role_key: roleKey }],
        permissions,
        effective_session: { roles: [roleKey], actions: permissions },
      });
      return pageKeys.includes("business-dashboard") && progressBoardViews(access).length > 0;
    })
    .map(([roleKey]) => roleKey)
    .sort();
  assert.deepEqual(progressOwners, ["boss", "pmc", "sales"]);
  const globalProgressOwners = manifest.access_entitlements
    .filter((item) => item.capability_key === "erp.business_dashboard.read" && item.enabled)
    .map((item) => item.role_key)
    .sort();
  assert.deepEqual(globalProgressOwners, ["boss", "pmc"]);
  assert.equal(manifest.module_states.length, customerPackageCatalog.modules.length);
  assert.equal(
    new Set(manifest.module_states.map((item) => item.module_key)).size,
    manifest.module_states.length,
  );
});

test("customer-config-runtime-manifest: finance purchase read survives customer compilation without purchase mutations", () => {
  for (const config of [yoyoosunReleasePackage, demoCustomerPackage]) {
    const manifest = buildRuntimeManifest(config);
    const finance = new Set(
      manifest.access_entitlements
        .filter((item) => item.role_key === "finance")
        .map((item) => item.capability_key),
    );
    assert(finance.has("purchase.order.read"));
    assert(finance.has("erp.print_template.read"));
    assert(
      manifest.compiled_snapshot.rolePageProjections.finance.includes("accessories-purchase"),
    );
    for (const action of ["create", "update", "submit", "close", "cancel"]) {
      assert(!finance.has(`purchase.order.${action}`));
    }
  }
});

test("customer-config-runtime-manifest: finance and quality can reach outsourcing source actions without cross-domain mutations", () => {
  const manifest = buildRuntimeManifest();
  const pages = manifest.compiled_snapshot.rolePageProjections;
  const entitlementsFor = (roleKey) =>
    new Set(
      manifest.access_entitlements
        .filter((item) => item.role_key === roleKey)
        .map((item) => item.capability_key),
    );

  assert(pages.finance.includes("processing-contracts"));
  assert(pages.quality.includes("processing-contracts"));
  assert(pages.quality.includes("shipments"));

  const finance = entitlementsFor("finance");
  for (const key of [
    "outsourcing.order.read",
    "outsourcing.fact.read",
    "quality.inspection.read",
    "finance.invoice.read",
    "finance.invoice.confirm",
    "finance.reconciliation.read",
    "finance.reconciliation.confirm",
  ]) {
    assert(finance.has(key), `finance must receive ${key}`);
  }
  assert(!finance.has("outsourcing.order.update"));
  assert(!finance.has("quality.inspection.create"));

  const quality = entitlementsFor("quality");
  for (const key of [
    "outsourcing.order.read",
    "outsourcing.fact.read",
    "shipment.read",
    "quality.inspection.create",
  ]) {
    assert(quality.has(key), `quality must receive ${key}`);
  }
  assert(!quality.has("outsourcing.order.update"));
  assert(!quality.has("shipment.ship"));
  assert(!quality.has("shipment.cancel"));
  assert(!quality.has("finance.payable.confirm"));
});

test("customer-config-runtime-manifest: source action projections stay within Product Core role boundaries", () => {
  const manifest = buildRuntimeManifest();
  const pages = manifest.compiled_snapshot.rolePageProjections;
  const entitlementsFor = (roleKey) =>
    new Set(
      manifest.access_entitlements
        .filter((item) => item.role_key === roleKey)
        .map((item) => item.capability_key),
    );

  const productionMenu = yoyoosunMenuConfig.desktopMenu.sections.find(
    (section) => section.title === "生产管理",
  );
  assert(productionMenu?.items.includes("production-orders"));

  assert(pages.sales.includes("sales-orders"));
  assert(pages.sales.includes("production-orders"));
  assert(entitlementsFor("sales").has("stock.reservation.create"));
  assert(entitlementsFor("sales").has("sales_order.cancel"));
  assert(entitlementsFor("sales").has("sales_order.close"));
  assert(entitlementsFor("sales").has("contact.disable"));
  assert(entitlementsFor("sales").has("contact.set_primary"));
  assert(entitlementsFor("sales").has("production.wip.read"));
  assert(
    entitlementsFor("sales").has("production.packaging_material.confirm"),
  );
  assert(!entitlementsFor("sales").has("pmc.plan.read"));
  assert(!entitlementsFor("sales").has("production.wip.assign"));

  assert(pages.quality.includes("inbound"));
  const quality = entitlementsFor("quality");
  assert(quality.has("purchase.return.read"));
  assert(quality.has("purchase.return.create"));
  assert(quality.has("production.wip.read"));

  assert(pages.pmc.includes("production-progress"));
  assert(entitlementsFor("pmc").has("production.fact.read"));
  assert(entitlementsFor("pmc").has("production.wip.read"));

  assert(pages.warehouse.includes("inbound"));
  assert(pages.warehouse.includes("production-progress"));
  const warehouse = entitlementsFor("warehouse");
  assert(warehouse.has("production.material_issue.create"));
  assert(warehouse.has("pmc.plan.read"));
  for (const key of [
    "purchase.receipt.create",
    "outsourcing.material_issue.create",
    "outsourcing.return_receipt.create",
    "outsourcing.fact.post",
    "outsourcing.fact.cancel",
    "purchase.return.read",
    "purchase.return.create",
    "purchase.return.post",
    "purchase.return.cancel",
    "purchase.receipt.adjustment.read",
    "purchase.receipt.adjustment.create",
    "purchase.receipt.adjustment.post",
    "purchase.receipt.adjustment.cancel",
    "production.fact.read",
    "production.wip.read",
    "warehouse.inbound.confirm",
  ]) {
    assert(warehouse.has(key), `warehouse must receive ${key}`);
  }

  const purchase = entitlementsFor("purchase");
  assert(purchase.has("contact.disable"));
  assert(purchase.has("contact.set_primary"));
  for (const key of [
    "purchase.return.read",
    "purchase.return.create",
    "purchase.return.post",
    "purchase.return.cancel",
    "purchase.receipt.adjustment.read",
    "purchase.receipt.adjustment.create",
    "purchase.receipt.adjustment.post",
    "purchase.receipt.adjustment.cancel",
  ]) {
    assert(purchase.has(key), `purchase must receive ${key}`);
  }

  assert(pages.production.includes("production-orders"));
  assert(pages.production.includes("processing-contracts"));
  const production = entitlementsFor("production");
  for (const key of [
    "production.fact.read",
    "production.wip.read",
    "production.wip.assign",
    "production.wip.execute",
    "production.exception.execute",
    "production.over_issue.submit",
    "production.rework.create",
    "production.fact.post",
    "production.fact.cancel",
    "outsourcing.fact.read",
  ]) {
    assert(production.has(key), `production must receive ${key}`);
  }
  for (const key of [
    "production.material_issue.create",
    "production.exception.submit",
    "outsourcing.material_issue.create",
    "outsourcing.return_receipt.create",
    "outsourcing.fact.post",
    "outsourcing.fact.cancel",
  ]) {
    assert(!production.has(key), `production must not receive warehouse action ${key}`);
  }

  const finance = entitlementsFor("finance");
  assert(pages.finance.includes("inbound"));
  assert(finance.has("purchase.receipt.read"));
  assert(!finance.has("purchase.receipt.create"));
  assert(finance.has("purchase.receipt.adjustment.read"));
  assert(!finance.has("purchase.receipt.adjustment.create"));
  assert(!finance.has("warehouse.inbound.read"));
  assert(!finance.has("warehouse.inbound.confirm"));
  assert(finance.has("purchase.return.read"));
  assert(!finance.has("purchase.return.create"));
});

test("customer-config-runtime-manifest: finance can derive purchase payables without changing purchase facts", () => {
  for (const config of [demoCustomerPackage, referenceCustomerPackage, yoyoosunCustomerPackage, yoyoosunReleasePackage]) {
    const finance = new Set(buildRuntimeManifest(config).access_entitlements
      .filter((entry) => entry.role_key === "finance" && entry.enabled)
      .map((entry) => entry.capability_key));
    for (const family of ["purchase.receipt", "purchase.return", "purchase.receipt.adjustment"]) {
      assert(finance.has(`${family}.read`), `${config.customerKey}: finance must read ${family}`);
      for (const action of ["create", "post", "cancel"]) {
        assert(!finance.has(`${family}.${action}`), `${config.customerKey}: finance must not ${action} ${family}`);
      }
    }
    assert(finance.has("finance.payable.confirm"));
  }
});

test("customer-config-runtime-manifest: production orders use PMC-read or WIP-read page access", () => {
  const page = customerPackageCatalog.pages.find(
    (item) => item.key === "production-orders",
  );
  assert.deepEqual(page.requiredCapabilityKeys, []);
  assert.deepEqual(page.requiredAnyCapabilityKeys, [
    "pmc.plan.read",
    "production.wip.read",
  ]);

  const withoutEither = structuredClone(yoyoosunCustomerPackage);
  const sales = withoutEither.roleProfiles.find(
    (profile) => profile.roleKey === "sales",
  );
  sales.capabilityKeys = sales.capabilityKeys.filter(
    (key) => key !== "production.wip.read",
  );
  assert.throws(
    () => buildRuntimeManifest(withoutEither),
    /sales page production-orders does not satisfy its required capability contract/u,
  );
});

test("customer-config-runtime-manifest: finance pages use exact family read capabilities", () => {
  const pages = new Map(customerPackageCatalog.pages.map((page) => [page.key, page]));
  assert.deepEqual(pages.get("invoices").requiredCapabilityKeys, ["finance.invoice.read"]);
  for (const [key, read] of [["receivables", "finance.receivable.read"], ["payables", "finance.payable.read"]]) {
    const page = pages.get(key);
    assert.deepEqual(page.requiredCapabilityKeys || [], []);
    assert.deepEqual(page.requiredAnyCapabilityKeys, [read, "finance.reconciliation.read"]);
  }
});

test("customer-config-runtime-manifest: responsibility pools map through roles and entitlements, not graph ownership", () => {
  const demoManifest = buildRuntimeManifest(demoCustomerPackage);
  const yoyoosunManifest = buildRuntimeManifest(yoyoosunCustomerPackage);
  const demoOrderReview = demoManifest.work_pool_memberships.find(
    (membership) => membership.pool_key === "order_review",
  );
  const yoyoosunOrderReview = yoyoosunManifest.work_pool_memberships.find(
    (membership) => membership.pool_key === "order_review",
  );
  const salesApprovalMembers = yoyoosunManifest.work_pool_memberships.filter(
    (membership) => membership.pool_key === "approval.sales_order",
  );

  assert.equal(
    demoManifest.compiled_snapshot.workPoolRoleOverrides.order_review,
    "sales",
  );
  assert.equal(demoOrderReview?.role_key, "sales");
  assert.equal(yoyoosunOrderReview?.role_key, "pmc");
  assert.deepEqual(
    salesApprovalMembers.map(({ role_key, strategy, priority }) => ({ role_key, strategy, priority })),
    [{ role_key: "boss", strategy: "primary", priority: 100 }],
  );
  for (const manifest of [demoManifest, yoyoosunManifest]) {
    for (const [pool, role] of [["approval.sales_order", "boss"], ["approval.purchase_order", "boss"], ["approval.shipment_finance", "finance"]]) {
      const members = manifest.work_pool_memberships.filter((item) => item.pool_key === pool);
      assert.ok(members.length > 0, `${manifest.customer_key}: missing ${pool}`);
      assert.equal(members.find((item) => item.strategy === "primary")?.role_key, role);
    }
  }
  assert(
    demoManifest.access_entitlements.some(
      (item) =>
        item.role_key === "sales" &&
        item.capability_key === "workflow.task.complete" &&
        item.scope_value === "demo",
    ),
  );
  assert(
    yoyoosunManifest.access_entitlements.some(
      (item) =>
        item.role_key === "pmc" &&
        item.capability_key === "workflow.task.complete" &&
        item.scope_value === "yoyoosun",
    ),
  );
});

test("customer-config-runtime-manifest: only current field-policy surfaces are published", () => {
  const manifest = buildRuntimeManifest();
  const fieldPolicies = manifest.compiled_snapshot.fieldPolicies;

  assert.deepEqual(Object.keys(fieldPolicies).sort(), [
    "customers.default",
    "sales_orders.default",
    "suppliers.default",
  ]);
  assert.deepEqual(Object.keys(fieldPolicies["customers.default"]).sort(), [
    "customer_code",
    "display_name",
  ]);
  assert.deepEqual(Object.keys(fieldPolicies["suppliers.default"]).sort(), [
    "supplier_code",
    "supplier_type",
  ]);
  assert.deepEqual(Object.keys(fieldPolicies["sales_orders.default"]).sort(), [
    "expected_ship_date",
    "order_no",
    "source_no",
  ]);
});

test("customer-config-runtime-manifest: flow, policy and extension catalogs stay preview-only", () => {
  const manifest = buildRuntimeManifest();
  const { flowCatalog, policyCatalog, extensionPointCatalog } =
    manifest.compiled_snapshot;

  assert.equal(flowCatalog.runtime_enabled, false);
  assert.equal(flowCatalog.catalog_status, "preview_only");
  assert(flowCatalog.business_flows.every((item) => item.status === "preview_only"));
  assert(flowCatalog.state_machines.every((item) => item.status === "preview_only"));
  assert.equal(policyCatalog.runtime_enabled, false);
  assert.equal(policyCatalog.catalog_status, "preview_only");
  assert(policyCatalog.process_policies.every((item) => item.runtime_enabled === false));
  assert.equal(extensionPointCatalog.runtime_enabled, false);
  assert.equal(extensionPointCatalog.implementation_source, "not_implemented");
  assert.equal(extensionPointCatalog.handler_allowed, false);
  assert.equal(extensionPointCatalog.customer_package_handler_allowed, false);
  validateRuntimeManifest(manifest);

  const executablePolicy = structuredClone(manifest);
  executablePolicy.compiled_snapshot.policyCatalog.runtime_enabled = true;
  assert.throws(
    () => validateRuntimeManifest(executablePolicy),
    /policyCatalog must not enable arbitrary policy execution/,
  );

  const executableExtension = structuredClone(manifest);
  executableExtension.compiled_snapshot.extensionPointCatalog.handler_allowed = true;
  assert.throws(
    () => validateRuntimeManifest(executableExtension),
    /extensionPointCatalog must not allow executable handlers/,
  );
});

test("customer-config-runtime-manifest: entitlement and pool references fail closed", () => {
  const manifest = buildRuntimeManifest();

  const missingRole = structuredClone(manifest);
  missingRole.work_pool_memberships[0].role_key = "customer_unknown_role";
  assert.throws(
    () => validateRuntimeManifest(missingRole),
    /work pool membership references unknown role/,
  );

  const missingPool = structuredClone(manifest);
  missingPool.work_pool_memberships.push({
    ...missingPool.work_pool_memberships[0],
    pool_key: "customer_unknown_pool",
  });
  assert.throws(
    () => validateRuntimeManifest(missingPool),
    /work pool membership references unknown pool/,
  );

  const wrongScope = structuredClone(manifest);
  wrongScope.access_entitlements[0].scope_value = "other-customer";
  assert.throws(
    () => validateRuntimeManifest(wrongScope),
    /scope_value must match customer_key/,
  );
});

test("customer-config-runtime-manifest: forbidden payloads are rejected", () => {
  const manifest = buildRuntimeManifest();
  manifest.compiled_snapshot.secret = "bad";

  assert.throws(
    () => validateRuntimeManifest(manifest),
    /must not embed raw rows, secrets, SQL or executable code payloads/,
  );
});

test("customer-config-runtime-manifest: repeated flags and --all inspect drafts in preview mode", () => {
  const requested = runCustomerConfigRuntimeManifestMany({
    customers: ["yoyoosun", "demo"],
    mode: "preview",
    out: "",
  });
  assert.deepEqual(
    requested.map((result) => result.manifest.customer_key),
    ["yoyoosun", "demo"],
  );
  assert(requested.every((result) => result.manifest.publishable === false));

  const all = runCustomerConfigRuntimeManifestMany({
    all: true,
    customers: [],
    mode: "preview",
    out: "",
  });
  assert.deepEqual(
    all.map((result) => result.manifest.customer_key),
    listCustomerPackageKeys(),
  );
});

test("customer-config-runtime-manifest: reference package stays preview-only with one registered responsibility projection", () => {
  const manifest = buildRuntimePreviewManifest(referenceCustomerPackage);

  assert.equal(manifest.publishable, false);
  assert.equal(manifest.runtime_enabled, false);
  assert.deepEqual(manifest.compiled_snapshot.runtimeProcessSelections, [
    {
      process_key: "sales_order_acceptance",
      process_version: "v1",
      variant_key: "approval_pmc",
      business_ref_type: "sales_order",
    },
  ]);
  assert.equal(
    manifest.work_pool_memberships.find(
      (membership) => membership.pool_key === "order_review",
    )?.role_key,
    "sales",
  );
  assert.equal(manifest.compiled_snapshot.processDefinitions, undefined);
  validateRuntimeManifest(manifest, { publishable: false });
});

test("customer-config-runtime-manifest: reference preview compile is byte deterministic", () => {
  const first = JSON.stringify(
    buildRuntimePreviewManifest(referenceCustomerPackage),
  );
  const second = JSON.stringify(
    buildRuntimePreviewManifest(referenceCustomerPackage),
  );

  assert.equal(second, first);
});

test("customer-config-runtime-manifest: preview output is bounded to output directory", async () => {
  const outPath =
    "output/customers/yoyoosun/customer-config-runtime-manifest.test.json";
  rmSync(path.resolve(outPath), { force: true });

  const result = runCustomerConfigRuntimeManifest({
    customer: "yoyoosun",
    mode: "preview",
    out: outPath,
  });
  const payload = JSON.parse(await readFile(path.resolve(outPath), "utf8"));
  assert.equal(result.manifest.revision, payload.revision);
  assert.equal(payload.customer_key, "yoyoosun");
  assert.equal(payload.publishable, false);
  rmSync(path.resolve(outPath), { force: true });

  assert.throws(
    () =>
      runCustomerConfigRuntimeManifest({
        customer: "yoyoosun",
        mode: "preview",
        out: "tmp/customer-config-runtime-manifest.json",
      }),
    /--out must write under output\//,
  );
});

test("customer-config-runtime-manifest: formal compile writes the registered release input", async () => {
  const outPath =
    "output/customers/yoyoosun/customer-config-runtime-manifest.release.test.json";
  rmSync(path.resolve(outPath), { force: true });

  const result = runCustomerConfigRuntimeManifest({
    customer: "yoyoosun",
    mode: "compile",
    out: outPath,
  });
  const payload = JSON.parse(await readFile(path.resolve(outPath), "utf8"));
  assert.equal(result.manifest.revision, payload.revision);
  assert.equal(payload.customer_key, "yoyoosun");
  assert.equal(payload.publishable, true);
  assert.equal(payload.compiled_snapshot.package.status, "release_ready");
  rmSync(path.resolve(outPath), { force: true });
});

test("customer-config-runtime-manifest: multi-customer preview output is rejected", () => {
  assert.throws(
    () =>
      runCustomerConfigRuntimeManifestMany({
        customers: ["yoyoosun", "demo"],
        mode: "preview",
        out: "output/customers/yoyoosun/customer-config-runtime-manifest.json",
      }),
    /--out only supports one customer runtime manifest/,
  );
});


test("published transitions preserve frozen revision without weakening new publications or shape checks", () => {
  const frozen = {...buildRuntimeManifest(), revision: "yoyoosun-customer-package-v7.runtime-manifest-v1"};
  const original = JSON.stringify(frozen);
  validateRuntimeManifest(frozen, {publishedRevision: true});
  assert.equal(JSON.stringify(frozen), original);
  assert.throws(() => validateRuntimeManifest(frozen), /complete manifest content/u);
  assert.throws(() => validateRuntimeManifest({...frozen, revision: "other-customer"}, {publishedRevision: true}), /revision/u);
  assert.throws(() => validateRuntimeManifest({...frozen, module_states: []}, {publishedRevision: true}));
});
