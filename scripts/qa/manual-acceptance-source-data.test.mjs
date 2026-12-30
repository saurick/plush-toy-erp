import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  DEFAULT_SOURCE_DATA_SCALE,
  MANUAL_ACCEPTANCE_SOURCE_SCALE_PROFILES,
  MANUAL_ACCEPTANCE_PRODUCTION_RECIPE,
  MANUAL_ACCEPTANCE_CORE_UNIT_CODE,
  MANUAL_ACCEPTANCE_CORE_UNIT_CODES,
  MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES,
  advanceOutsourcingOrderLifecycle,
  advanceSalesOrderLifecycleThroughProcess,
  applyManualAcceptanceSourceData,
  applySourceOrderLifecycleAction,
  assertPersistedSourceRecord,
  buildOutsourcingOrderLineReferences,
  buildPurchaseOrderLineReferences,
  buildSalesOrderLineReferences,
  buildManualAcceptanceSourceDataPlan,
  buildSourceDrivenFactReferences,
  listAll,
  planBOMItemReconciliation,
  planManualAcceptanceFormCoverageSources,
  planManualAcceptanceShipmentCoverageSources,
  prepareManualAcceptancePaymentMethods,
  prepareManualAcceptanceSourceWrite,
  parseManualAcceptanceSourceDataArgs,
  requireLifecycleMutationStatus,
  reconcileRegisteredPreviousRouteProcesses,
  runManualAcceptanceSourceDataCli,
  resolveManualAcceptanceCoreReferences,
  sanitizeManualAcceptanceRunId,
  statusCounts,
  verifyManualAcceptanceSourceData,
} from "./manual-acceptance-source-data.mjs";
import { buildSourceDrivenFactPlan } from "./manual-acceptance-source-driven-facts.mjs";
import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
  CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
  CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
  CUSTOMER_TRIAL_133_CONFIG_REVISION,
  CUSTOMER_TRIAL_133_DATABASE,
  CUSTOMER_TRIAL_133_ORIGIN,
  CUSTOMER_TRIAL_133_TARGET,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION,
  LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
  MANUAL_ACCEPTANCE_DATASET_KEY,
  manualAcceptanceTargetConfirmation,
} from "./manual-acceptance-target-policy.mjs";
import { runtimeIdentityResponse } from "./test-fixtures/runtime-identity.mjs";

const LOCAL_ACCEPTANCE_BACKEND_URL = "http://127.0.0.1:8310";
const LOCAL_ACCEPTANCE_DATABASE = "plush_erp_acceptance_local_fixture_dev";
const forbiddenVisibleCopy =
  /\b(?:workflow|fact|json-rpc|rbac|usecase|schema|api|debugrunid|raw id)\b|甲方/iu;

test("fresh source data prepares the shared payment choices and reuses them on replay", async () => {
  const plan = buildLocalSourceMutationPlan();
  const catalogue = new Set();
  const created = [];
  const rpc = async (method, params) => {
    if (method === "list_payment_methods") {
      const exists = catalogue.has(params.keyword);
      return { methods: exists ? [params.keyword] : [], keyword_exists: exists, keyword_inactive: false };
    }
    assert.equal(method, "create_payment_method");
    assert.ok(!catalogue.has(params.method));
    catalogue.add(params.method);
    created.push(params.method);
  };
  const first = await prepareManualAcceptancePaymentMethods(plan, rpc);
  assert.deepEqual(new Set(created), new Set(["月结", "银行转账"]));
  assert.ok(first.every((row) => row.operation === "create"));
  const replay = await prepareManualAcceptancePaymentMethods(plan, rpc);
  assert.equal(created.length, 2);
  assert.ok(replay.every((row) => row.operation === "reuse"));
});

test("source data leaves an intentionally disabled payment choice unchanged", async () => {
  const plan = buildLocalSourceMutationPlan();
  await assert.rejects(
    () => prepareManualAcceptancePaymentMethods(plan, async (method, { keyword }) => {
      assert.equal(method, "list_payment_methods");
      return { methods: [], keyword_exists: keyword === "银行转账", keyword_inactive: keyword === "银行转账" };
    }),
    /银行转账 is disabled/u,
  );
});

function assertOutsourcingSourceOrder(order, plan) {
  const sourceOrder = plan.records.salesOrders.find(
    (candidate) => candidate.customer_order_no === order.source_order_no,
  );
  if (sourceOrder) return sourceOrder;
  assert.equal(order.source_order_no, undefined);
  assert.ok(
    order.items.every(
      (item) =>
        item.subject_type === "MATERIAL" &&
        Number.isInteger(item.acceptanceProductionCandidateOffset),
    ),
  );
  const products = new Set(
    plan.records.bomVersions
      .filter((bom) => bom.targetStatus === "ACTIVE")
      .map((bom) => bom.productRef),
  );
  const candidates = plan.records.salesOrders
    .filter((sales) => sales.targetStatus === "ACTIVE")
    .flatMap((sales) =>
      sales.items
        .filter((item) => products.has(item.productRef))
        .map(() => sales.customer_order_no),
    );
  const sources = new Set(
    order.items.map(
      (item) =>
        candidates[
          item.acceptanceProductionCandidateOffset % candidates.length
        ],
    ),
  );
  assert.ok(
    sources.size > 1,
    "only a mixed-source WIP contract may clear its source-order header",
  );
  return undefined;
}

test("source apply rejects a changed scale or source recipe before any RPC including login", async () => {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "plush-source-scale-report-"),
  );
  const sourceReportPath = path.join(directory, "apply-report.json");
  try {
    const acceptance = buildLocalSourceMutationPlan();
    await prepareManualAcceptanceSourceWrite({
      plan: acceptance,
      sourceReportPath,
      tokens: { seedAdmin: "read-only-token" },
      fetchImpl: async (_url, init) => {
        const { method } = JSON.parse(init.body);
        return ok({ [method.replace(/^list_/u, "")]: [], total: 0 });
      },
    });
    const original = await readFile(sourceReportPath, "utf8");
    const volume = buildLocalSourceMutationPlan({ sourceScaleProfile: "volume" });
    let rpcCalls = 0;
    await assert.rejects(() => applyManualAcceptanceSourceData(volume, {
      ...localSourceMutationOptions(volume),
      sourceReportPath,
      confirmPhrase: "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA",
      fetchImpl: async () => { rpcCalls += 1; throw new Error("RPC must not run"); },
    }), /source write identity report sourceScaleProfile does not match/u);
    assert.equal(rpcCalls, 0);
    assert.equal(await readFile(sourceReportPath, "utf8"), original);
    const previousRecipe = JSON.parse(original);
    previousRecipe.semanticDigest = "0".repeat(64);
    const previousRecipeText = JSON.stringify(previousRecipe);
    await writeFile(sourceReportPath, previousRecipeText);
    await assert.rejects(
      () =>
        applyManualAcceptanceSourceData(acceptance, {
          ...localSourceMutationOptions(acceptance),
          sourceReportPath,
          confirmPhrase: "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA",
          fetchImpl: async () => {
            rpcCalls += 1;
            throw new Error("RPC must not run");
          },
        }),
      /source write identity report semanticDigest does not match/u,
    );
    assert.equal(rpcCalls, 0);
    assert.equal(await readFile(sourceReportPath, "utf8"), previousRecipeText);
    const corrupted = JSON.parse(original);
    corrupted.scale.salesOrders = 450;
    await writeFile(sourceReportPath, JSON.stringify(corrupted));
    await assert.rejects(() => prepareManualAcceptanceSourceWrite({
      plan: acceptance,
      sourceReportPath,
      fetchImpl: async () => { throw new Error("RPC must not run"); },
    }), /source write identity report scale does not match/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("missing source report with existing batch records stops before any business mutation", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "plush-source-missing-report-"));
  const sourceReportPath = path.join(directory, "apply-report.json");
  try {
    const plan = buildLocalSourceMutationPlan({ sourceScaleProfile: "volume" });
    const methods = [];
    await assert.rejects(() => applyManualAcceptanceSourceData(plan, {
      ...localSourceMutationOptions(plan),
      sourceReportPath,
      password: "role-password",
      adminPassword: "admin-password",
      confirmPhrase: "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA",
      fetchImpl: async (_url, init) => {
        if (init.method === "GET") return {
          ok: true,
          status: 200,
          headers: { get: () => "matched-v1" },
          text: async () => "runtime identity matched",
        };
        const { method, params } = JSON.parse(init.body);
        methods.push(method);
        if (method === "admin_login") return ok({ access_token: "test-token", is_super_admin: params.username === "admin" });
        if (method === "capabilities") return ok(localCapabilities());
        if (method === "get_effective_session") return ok({ session: localSession({ modules: Object.fromEntries(["customers", "suppliers", "products", "materials", "processes", "sales_orders", "workflow_tasks", "purchase_orders", "outsourcing_orders", "material_bom"].map((key) => [key, "enabled"])) }) });
        if (method === "list_customers") return ok({ customers: [{ id: 1, code: `${plan.prefix}-KH-001` }], total: 1 });
        throw new Error(`unexpected RPC ${method}`);
      },
    }), /source write identity report is missing while current-prefix customers already exist/u);
    assert.ok(methods.includes("list_customers"));
    assert.equal(methods.some((method) => /^(?:save_|create_|submit_|approve_|confirm_|close_|cancel_|activate_|archive_|set_)/u.test(method)), false);
    await assert.rejects(() => readFile(sourceReportPath), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("fresh source writes persist their identity before mutation and same-plan partial retries keep it", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "plush-source-partial-report-"));
  const sourceReportPath = path.join(directory, "apply-report.json");
  try {
    const plan = buildLocalSourceMutationPlan({ sourceScaleProfile: "volume" });
    const probes = [];
    await prepareManualAcceptanceSourceWrite({
      plan,
      sourceReportPath,
      tokens: { seedAdmin: "read-only-token" },
      fetchImpl: async (_url, init) => {
        const { method } = JSON.parse(init.body);
        probes.push(method);
        return ok({ [method.replace(/^list_/u, "")]: [], total: 0 });
      },
    });
    const persisted = JSON.parse(await readFile(sourceReportPath, "utf8"));
    assert.equal(probes.length, 10);
    assert.ok(probes.includes("list_outsourcing_orders"));
    assert.ok(probes.includes("list_bom_versions"));
    assert.equal(persisted.mode, "prepare");
    assert.equal(persisted.writesBackend, false);
    assert.equal(persisted.sourceScaleProfile, "volume");
    assert.equal(persisted.semanticDigest, plan.semanticDigest);
    assert.deepEqual(persisted.scale, plan.scale);
    await prepareManualAcceptanceSourceWrite({
      plan,
      sourceReportPath,
      fetchImpl: async () => { throw new Error("same-plan partial retry must retain the existing identity"); },
    });
    assert.deepEqual(JSON.parse(await readFile(sourceReportPath, "utf8")), persisted);
    persisted.mode = "apply";
    await writeFile(sourceReportPath, JSON.stringify(persisted));
    await prepareManualAcceptanceSourceWrite({ plan, sourceReportPath });
    persisted.semanticDigest = "a".repeat(64);
    await writeFile(sourceReportPath, JSON.stringify(persisted));
    await assert.rejects(() => prepareManualAcceptanceSourceWrite({ plan, sourceReportPath }), /semanticDigest does not match/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("shipment coverage is additive and reserves the exact SKU, unit and quantity for the owner order", () => {
  for (const sourceScaleProfile of ["acceptance", "volume"]) {
    const baseline = buildManualAcceptanceSourceDataPlan({
      dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
      runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
      sourceScaleProfile,
    });
    const { plan, specs } = planManualAcceptanceShipmentCoverageSources(baseline);
    assert.equal(plan.semanticDigest, baseline.semanticDigest);
    assert.equal(plan.records.salesOrders.length, baseline.scale.salesOrders);
    const ready = specs.filter((order) => order.shipmentCoverage.kind === "ready");
    assert.deepEqual(ready.map((order) => order.items.length), [3, 3, 3, 3]);
    assert.deepEqual(specs.slice(4).map((order) => order.shipmentCoverage.kind), ["shortage", "frozen", "reserved-elsewhere"]);
    assert(specs.every((order) => order.targetStatus === "ACTIVE" && !baseline.records.salesOrders.some((row) => row.order_no === order.order_no)));
    const excluded = specs.find((order) => order.shipmentCoverage.kind === "reserved-elsewhere");
    const owner = ready.find((order) => order.order_no === excluded.shipmentCoverage.reservedFromOrderNo);
    const reserved = owner.items.find((item) => item.line_no === owner.shipmentCoverage.reserveLineNo);
    assert.deepEqual(
      [excluded.items[0].skuRef, excluded.items[0].unitKey, excluded.items[0].ordered_quantity],
      [reserved.skuRef, reserved.unitKey, reserved.ordered_quantity],
    );
  }
});

test("form samples keep actionable warehouse, planning and photo cases separate from the canonical source plan", () => {
  for (const sourceScaleProfile of ["acceptance", "volume"]) {
    const baseline = buildManualAcceptanceSourceDataPlan({
      dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
      runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
      sourceScaleProfile,
    });
    const { plan, specs } = planManualAcceptanceFormCoverageSources(baseline);
    const shippedSources = planManualAcceptanceShipmentCoverageSources(baseline).specs;
    assert.equal(plan.semanticDigest, baseline.semanticDigest);
    assert.equal(new Set([...plan.records.salesOrders, ...shippedSources, ...specs].map((row) => row.order_no)).size,
      plan.records.salesOrders.length + shippedSources.length + specs.length);
    const [delivery, pending, ...rest] = specs;
    const { alternateWarehouseLine } = delivery.formCoverage;
    assert.equal(delivery.items.find((line) => line.line_no === alternateWarehouseLine).skuRef, shippedSources[1].items[0].skuRef);
    assert.ok(delivery.delivery_snapshot.recipient && delivery.delivery_snapshot.address);
    assert.deepEqual(pending.formCoverage.checkpoints, ["pending-inspection", "pending-packaging"]);
    const plannable = rest.filter(({ formCoverage }) => !formCoverage.checkpoints.length && !formCoverage.mediaCase && !formCoverage.materialPreview);
    assert.deepEqual(plannable.map(({ currency }) => currency), ["USD", "HKD", "CNY"]);
    assert.ok(plannable.every((row) => row.targetStatus === "ACTIVE" && row.items.length >= 2));
    const photos = rest.filter(({ formCoverage }) => formCoverage.mediaCase);
    assert.equal(new Set(photos.map((row) => row.items[0].productRef)).size, 2);
    assert.ok(photos.every((row) => row.items.length === 1 && !plan.records.products.some(({ code }) => code === row.items[0].productRef)));
    assert.deepEqual(rest.filter(({ formCoverage }) => !formCoverage.postShipment).flatMap(({ formCoverage }) => formCoverage.checkpoints), ["draft-receipt", "pending-return"]);
    const completedSources = rest.filter(({ formCoverage }) => formCoverage.postShipment);
    assert.equal(completedSources.length, 2);
    assert.ok(completedSources.every((row) => row.items.length === 1 && row.tax_mode === "NONE" && row.freight_terms === "INCLUDED"));
    const materialRequests = rest.filter(({ formCoverage }) => formCoverage.materialPreview);
    assert.equal(materialRequests.length, 20);
    assert.ok(new Set(materialRequests.map((row) => row.customerRef)).size > 10);
    assert.ok(materialRequests.every(({ items, formCoverage }) => items.length >= 2 && formCoverage.checkpoints.length === 0));
  }
});

test("volume source profile produces linked multi-page records without changing the acceptance default", () => {
  const options = {
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  };
  const acceptance = buildManualAcceptanceSourceDataPlan(options);
  const volume = buildManualAcceptanceSourceDataPlan({ ...options, sourceScaleProfile: "volume" });
  for (const { records } of [acceptance, volume]) {
    assert.deepEqual(new Set(records.purchaseOrders.map((row) => row.purchase_purpose)),
      new Set(["regular", "supplement", "stock"]));
    assert.equal(records.products.filter((row) => !row.hs_code).length, Math.floor(records.products.length / 10));
    assert.ok(records.products.every((row) => !row.hs_code || row.hs_code === "9503002100"));
  }
  for (const { records, anchorDate } of [acceptance, volume]) {
    const month = anchorDate.slice(0, 7);
    for (const [orders, number, issued, planned, monthlyCount] of [
      [records.salesOrders, "order_no", "order_date", "planned_delivery_date", 28],
      [records.purchaseOrders, "purchase_order_no", "purchase_date", "expected_arrival_date", 30],
      [records.outsourcingOrders, "outsourcing_order_no", "order_date", "expected_return_date", 32],
    ]) {
      assert.equal(orders.filter((order) => order[issued].startsWith(month)).length, monthlyCount);
      for (const order of orders) {
        assert.match(order[number], /^[A-Z0-9-]{1,64}$/u);
        assert.ok(order[issued] <= anchorDate, order[number]);
        for (const row of [order, ...order.items]) {
          assert.ok(row[planned] >= order[issued], order[number]);
        }
        if (order.supplier_confirmed_arrival_date) {
          assert.ok(order.supplier_confirmed_arrival_date >= order[issued], order[number]);
        }
      }
    }
    assert.ok(records.bomVersions.every((bom) => bom.print_date <= anchorDate));
  }
  assert.equal(acceptance.sourceScaleProfile, "acceptance");
  assert.deepEqual(acceptance.scale, DEFAULT_SOURCE_DATA_SCALE);
  assert.equal(volume.sourceScaleProfile, "volume");
  assert.deepEqual(volume.scale, MANUAL_ACCEPTANCE_SOURCE_SCALE_PROFILES.volume);
  for (const [key, rows] of Object.entries(volume.records)) {
    assert.equal(rows.length, volume.scale[key], key);
  }
  assert.equal(volume.records.products.flatMap((record) => record.skus).length, 480);
  assert.equal(volume.records.bomVersions.length, 450);
  const routeOwners = (plan) => plan.records.processes
    .filter((record) => record.production_route_operation_code)
    .map((record) => [record.code, record.name, record.production_route_operation_code]);
  assert.deepEqual(routeOwners(volume), routeOwners(acceptance));
  assert.equal(routeOwners(volume).length, 4);
  assert.notEqual(volume.semanticDigest, acceptance.semanticDigest);
  assert.equal(volume.dataVersion, acceptance.dataVersion);
  assert.equal(volume.prefix, acceptance.prefix);
  assert.equal(volume.semanticDigest, buildManualAcceptanceSourceDataPlan({ ...options, sourceScaleProfile: "volume" }).semanticDigest);
  const refs = Object.fromEntries(Object.entries(volume.records).map(([key, rows]) => [key, new Set(rows.map((row) => row.code))]));
  const salesByNo = new Map(volume.records.salesOrders.map((row) => [row.customer_order_no, row]));
  for (const order of volume.records.salesOrders) {
    assert.ok(refs.customers.has(order.customerRef));
    for (const item of order.items) assert.ok(refs.products.has(item.productRef));
  }
  for (const order of volume.records.purchaseOrders) {
    assert.ok(refs.suppliers.has(order.supplierRef));
    for (const item of order.items) {
      assert.ok(refs.materials.has(item.materialRef));
      assert.equal(volume.records.materials.find((row) => row.code === item.materialRef).supplierRef, order.supplierRef);
      const source = salesByNo.get(item.product_order_no_snapshot);
      assert.ok(source?.items.some((line) => line.product_code_snapshot === item.product_no_snapshot && line.product_name_snapshot === item.product_name_snapshot));
    }
  }
  for (const order of volume.records.outsourcingOrders) {
    assert.ok(refs.suppliers.has(order.supplierRef));
    assertOutsourcingSourceOrder(order, volume);
    for (const item of order.items) {
      assert.ok(refs.processes.has(item.processRef));
      assert.ok(item.subject_type === "MATERIAL" ? refs.materials.has(item.materialRef) : refs.products.has(item.productRef));
    }
  }
  for (const bom of volume.records.bomVersions) {
    assert.ok(refs.products.has(bom.productRef));
    for (const item of bom.items) assert.ok(refs.materials.has(item.materialRef));
  }
  assert.throws(() => buildManualAcceptanceSourceDataPlan({ ...options, sourceScaleProfile: "unknown" }), /unknown source scale profile/u);
  assert.throws(() => parseManualAcceptanceSourceDataArgs(["--source-scale-profile", "unknown"]), /unknown source scale profile/u);
  assert.throws(() => buildManualAcceptanceSourceDataPlan({ ...options, scale: { salesOrders: 451 } }), /scale.salesOrders must be an integer/u);
});

function buildLocalSourceMutationPlan(overrides = {}) {
  return buildManualAcceptanceSourceDataPlan({
    backendURL: LOCAL_ACCEPTANCE_BACKEND_URL,
    databaseName: LOCAL_ACCEPTANCE_DATABASE,
    ...overrides,
  });
}

function localSourceMutationOptions(plan, overrides = {}) {
  return {
    targetConfirmation: manualAcceptanceTargetConfirmation(plan),
    ...overrides,
  };
}

function localCapabilities(overrides = {}) {
  return {
    environment: "local",
    databaseName: LOCAL_ACCEPTANCE_DATABASE,
    ...overrides,
  };
}

function localSession(overrides = {}) {
  return {
    customer: { key: "yoyoosun" },
    source: "active_customer_config_revision",
    configRevision: LOCAL_MANUAL_ACCEPTANCE_CONFIG_REVISION,
    configProductVersion: LOCAL_MANUAL_ACCEPTANCE_CONFIG_PRODUCT_VERSION,
    configApplyPurpose: LOCAL_MANUAL_ACCEPTANCE_CONFIG_APPLY_PURPOSE,
    ...overrides,
  };
}

function ok(data = {}) {
  return {
    ok: true,
    json: async () => ({ result: { code: 0, message: "ok", data } }),
  };
}

function customerTrial133Attestation(overrides = {}) {
  return {
    target: CUSTOMER_TRIAL_133_TARGET,
    origin: CUSTOMER_TRIAL_133_ORIGIN,
    customerKey: "yoyoosun",
    environment: "prod",
    release: "20c96d38a7b9e6d4f3c2b1a09876543210fedcba",
    migration: "20260927100348",
    debug: {
      seedEnabled: false,
      seedAllowed: false,
      cleanupEnabled: false,
      cleanupAllowed: false,
      businessDataClearEnabled: false,
      businessDataClearAllowed: false,
    },
    ...overrides,
  };
}

function visibleStrings(value, key = "") {
  if (value == null) return [];
  if (typeof value === "string") {
    return ["targetStatus", "subject_type"].includes(key) ? [] : [value];
  }
  if (Array.isArray(value))
    return value.flatMap((item) => visibleStrings(item, key));
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([childKey, item]) =>
      visibleStrings(item, childKey),
    );
  }
  return [];
}

test("core references use exact stable business codes instead of environment order", () => {
  const references = resolveManualAcceptanceCoreReferences({
    units: [
      { id: 99, code: "OTHER-UNIT" },
      ...Object.values(MANUAL_ACCEPTANCE_CORE_UNIT_CODES).map(
        (code, index) => ({ id: 11 + index, code }),
      ),
    ],
    warehouses: [
      { id: 99, code: "OTHER-WH" },
      { id: 14, code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.workInProcess },
      { id: 12, code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.product },
      { id: 13, code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.qualityHold },
      { id: 11, code: MANUAL_ACCEPTANCE_CORE_WAREHOUSE_CODES.material },
    ],
  });

  assert.equal(references.unit.id, 11);
  assert.equal(references.units.length, 8);
  assert.equal(references.warehouse.id, 11);
  assert.deepEqual(
    references.warehouses.map((item) => item.id),
    [11, 12, 13, 14],
  );
  assert.throws(
    () =>
      resolveManualAcceptanceCoreReferences({
        units: [{ id: 1, code: "OTHER-UNIT" }],
        warehouses: [],
      }),
    new RegExp(MANUAL_ACCEPTANCE_CORE_UNIT_CODE, "u"),
  );
});

test("manual acceptance source plan reaches every agreed pagination threshold", () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    runId: "LOCAL-UAT",
    backendURL: "http://127.0.0.1:8300",
  });

  assert.equal(plan.prefix, "YS-CS");
  assert.equal(plan.simulatedOnly, true);
  assert.equal(plan.realCustomerImport, false);
  assert.equal(plan.directSQL, false);
  assert.equal(plan.target, "local-dev");
  assert.equal(plan.datasetKey, MANUAL_ACCEPTANCE_DATASET_KEY);
  assert.equal(plan.dataVersion, "LOCAL-UAT");
  assert.equal(
    plan.records.customers.length,
    DEFAULT_SOURCE_DATA_SCALE.customers,
  );
  assert.equal(
    plan.records.suppliers.length,
    DEFAULT_SOURCE_DATA_SCALE.suppliers,
  );
  assert.equal(
    plan.records.materials.length,
    DEFAULT_SOURCE_DATA_SCALE.materials,
  );
  assert.equal(
    plan.records.products.length,
    DEFAULT_SOURCE_DATA_SCALE.products,
  );
  assert.equal(
    plan.records.products.flatMap((item) => item.skus).length,
    DEFAULT_SOURCE_DATA_SCALE.products *
      DEFAULT_SOURCE_DATA_SCALE.skusPerProduct,
  );
  assert.equal(
    plan.records.processes.length,
    DEFAULT_SOURCE_DATA_SCALE.processes,
  );
  assert.deepEqual(
    plan.records.processes
      .filter((item) => item.production_route_operation_code)
      .map((item) => [item.name, item.production_route_operation_code]),
    [
      ["裁片", "FABRIC_PROCESSING"],
      ["本体车缝", "SEWING"],
      ["手工收口", "HANDWORK"],
      ["包装", "PACKAGING"],
    ],
  );
  const routeProcesses = Object.fromEntries(
    plan.records.processes
      .filter((item) => item.production_route_operation_code)
      .map((item) => [item.production_route_operation_code, item]),
  );
  assert.ok(
    Object.values(routeProcesses).every((item) => item.isActive === true),
  );
  assert.equal(routeProcesses.FABRIC_PROCESSING.outsourcing_enabled, true);
  assert.equal(routeProcesses.SEWING.inhouse_enabled, true);
  assert.equal(routeProcesses.SEWING.outsourcing_enabled, true);
  assert.equal(routeProcesses.HANDWORK.inhouse_enabled, true);
  assert.equal(routeProcesses.HANDWORK.outsourcing_enabled, true);
  assert.equal(routeProcesses.PACKAGING.inhouse_enabled, true);
  assert.equal(
    plan.records.salesOrders.length,
    DEFAULT_SOURCE_DATA_SCALE.salesOrders,
  );
  assert.equal(
    plan.records.salesOrders.every(
      (order) =>
        order.currency === "CNY" &&
        order.tax_mode === "INCLUSIVE" &&
        order.tax_rate === "13" &&
        ["INCLUDED", "EXCLUDED"].includes(order.freight_terms) &&
        (order.freight_terms === "INCLUDED"
          ? order.quoted_freight_amount === null
          : order.quoted_freight_amount === "0") &&
        (order.freight_terms === "INCLUDED") ===
          (order.price_condition_note === "含税含运费"),
    ),
    true,
    "sales orders need complete, internally consistent commercial terms",
  );
  assert.equal(
    plan.records.purchaseOrders.length,
    DEFAULT_SOURCE_DATA_SCALE.purchaseOrders,
  );
  assert.equal(
    plan.records.outsourcingOrders.length,
    DEFAULT_SOURCE_DATA_SCALE.outsourcingOrders,
  );
  assert.equal(
    plan.records.bomVersions.length,
    DEFAULT_SOURCE_DATA_SCALE.bomVersions,
  );
  assert.ok(plan.records.customers.some((item) => item.contacts.length === 0));
  assert.ok(plan.records.customers.some((item) => item.contacts.length === 1));
  assert.ok(plan.records.customers.some((item) => item.contacts.length === 2));
  assert.ok(plan.records.suppliers.some((item) => item.contacts.length === 0));
  assert.ok(plan.records.suppliers.some((item) => item.contacts.length === 1));
  assert.ok(plan.records.suppliers.some((item) => item.contacts.length === 2));

  for (const key of ["salesOrders", "purchaseOrders", "outsourcingOrders"]) {
    assert.ok(
      plan.records[key].some((item) => item.items.length === 25),
      `${key} needs a 25-line boundary sample`,
    );
    assert.ok(
      plan.records[key].some((item) => item.items.length === 8),
      `${key} needs an 8-line boundary sample`,
    );
  }
  assert.ok(
    plan.records.salesOrders.some(
      (item) => item.targetStatus === "ACTIVE" && item.items.length === 25,
    ),
    "sales orders need an active 25-line source for linked shipment testing",
  );
  assert.ok(plan.records.bomVersions.some((item) => item.items.length === 25));
});

test("source readback paginates the complete long-lived prefix result", async () => {
  const records = Array.from({ length: 445 }, (_, index) => ({
    id: index + 1,
    purchase_order_no: `YS10-CG-${String(index + 1).padStart(3, "0")}`,
  }));
  const offsets = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.method, "list_purchase_orders");
    assert.equal(body.params.keyword, "YS10");
    assert.equal(body.params.limit, 200);
    offsets.push(body.params.offset);
    return ok({
      purchase_orders: records.slice(
        body.params.offset,
        body.params.offset + body.params.limit,
      ),
      total: records.length,
    });
  };

  const actual = await listAll({
    plan: { backendURL: LOCAL_ACCEPTANCE_BACKEND_URL, prefix: "YS10" },
    token: "purchase-token",
    domain: "purchase_order",
    method: "list_purchase_orders",
    listKey: "purchase_orders",
    fetchImpl,
  });

  assert.deepEqual(offsets, [0, 200, 400]);
  assert.deepEqual(actual, records);
});

test("current 当前批次 plans use short yoyoosun-style visible business numbers", () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  });
  assert.equal(plan.prefix, "YS10");
  assert.equal(plan.records.customers[0].code, "YS10-KH-001");
  assert.equal(plan.records.suppliers[0].code, "YS10-GYS-001");
  assert.equal(plan.records.materials[0].code, "YS10-WL-001");
  assert.equal(plan.records.products[0].code, "YS10-CP-001");
  assert.equal(plan.records.products[0].skus[0].sku_code, "YS10-GG-001-01");
  assert.equal(plan.records.processes[0].code, "YS10-GX-001");
  assert.equal(plan.records.salesOrders[0].order_no, "YS10-XD-001");
  assert.equal(plan.records.purchaseOrders[0].purchase_order_no, "YS10-CG-001");
  assert.equal(
    plan.records.outsourcingOrders[0].outsourcing_order_no,
    "YS10-WW-001",
  );
  assert.equal(plan.records.bomVersions[0].version, "V1");
});

test("当前批次 source apply retires and replaces only the exact registered previous route holders", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  });
  const expectedRoutes = plan.records.processes.filter(
    (item) => item.production_route_operation_code,
  );
  const previous = expectedRoutes.map((item, index) => ({
    ...item,
    id: index + 1,
    code: item.code.replace(/^YS10-/u, "YS9-"),
    is_active: true,
  }));
  const state = new Map(previous.map((item) => [item.code, { ...item }]));
  const writes = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.method === "list_processes") {
      const keyword = body.params.keyword;
      const processes =
        keyword === "YS9-GX-"
          ? [...state.values()].filter((item) => item.code.startsWith(keyword))
          : [...state.values()].filter(
              (item) => item.production_route_operation_code === keyword,
            );
      return ok({ processes, total: processes.length });
    }
    writes.push({ method: body.method, params: body.params });
    if (body.method === "update_process") {
      const current = state.get(body.params.code);
      const updated = {
        ...current,
        ...body.params,
        production_route_operation_code:
          body.params.production_route_operation_code ?? null,
      };
      state.set(updated.code, updated);
      return ok({ process: updated });
    }
    if (body.method === "set_process_active") {
      const current = [...state.values()].find(
        (item) => item.id === body.params.id,
      );
      current.is_active = body.params.active;
      return ok({ process: current });
    }
    if (body.method === "create_process") {
      const created = {
        ...body.params,
        id: state.size + 1,
        is_active: true,
      };
      state.set(created.code, created);
      return ok({ process: created });
    }
    throw new Error(`unexpected method ${body.method}`);
  };
  const report = { steps: [] };

  const migrated = await reconcileRegisteredPreviousRouteProcesses({
    plan,
    token: "token-admin",
    fetchImpl,
    report,
  });

  assert.equal(migrated.length, 4);
  assert.equal(
    writes.filter((item) => item.method === "update_process").length,
    4,
  );
  assert.equal(
    writes.filter((item) => item.method === "set_process_active").length,
    4,
  );
  assert.equal(
    writes.filter((item) => item.method === "create_process").length,
    4,
  );
  assert.ok(
    previous.every((item) => {
      const readback = state.get(item.code);
      return (
        readback.is_active === false &&
        readback.production_route_operation_code === null
      );
    }),
  );
  assert.deepEqual(
    expectedRoutes.map((item) => [
      item.code,
      state.get(item.code)?.production_route_operation_code,
    ]),
    expectedRoutes.map((item) => [
      item.code,
      item.production_route_operation_code,
    ]),
  );
  assert.equal(
    report.steps.filter((item) => item.target === "process_route_upgrade")
      .length,
    4,
  );
});

test("当前批次 route upgrade blocks every unregistered holder before mutations", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  });
  const writes = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.method !== "list_processes") {
      writes.push(body.method);
      throw new Error("mutation must not run");
    }
    if (body.params.keyword === "FABRIC_PROCESSING") {
      return ok({
        processes: [
          {
            id: 99,
            code: "FACTORY-PROC-CUT",
            production_route_operation_code: "FABRIC_PROCESSING",
          },
        ],
        total: 1,
      });
    }
    return ok({ processes: [], total: 0 });
  };

  await assert.rejects(
    () =>
      reconcileRegisteredPreviousRouteProcesses({
        plan,
        token: "token-admin",
        fetchImpl,
      }),
    /owned by unregistered process FACTORY-PROC-CUT/u,
  );
  assert.deepEqual(writes, []);
});

test("当前批次 route upgrade resumes after an already released predecessor without rewriting it", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  });
  const expected = plan.records.processes.find(
    (item) => item.production_route_operation_code === "FABRIC_PROCESSING",
  );
  const previous = {
    ...expected,
    id: 1,
    code: expected.code.replace(/^YS10-/u, "YS9-"),
    production_route_operation_code: null,
    is_active: false,
  };
  const writes = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.method === "list_processes") {
      const processes = body.params.keyword === "YS9-GX-" ? [previous] : [];
      return ok({ processes, total: processes.length });
    }
    writes.push(body.method);
    if (body.method === "create_process") {
      return ok({ process: { ...body.params, id: 2, is_active: true } });
    }
    throw new Error(`unexpected method ${body.method}`);
  };

  const migrated = await reconcileRegisteredPreviousRouteProcesses({
    plan,
    token: "token-admin",
    fetchImpl,
  });
  assert.deepEqual(writes, ["create_process"]);
  assert.deepEqual(migrated, [
    {
      operationCode: "FABRIC_PROCESSING",
      previousCode: "YS9-GX-001",
      currentCode: "YS10-GX-001",
    },
  ]);
});

test("当前批次 route upgrade restores the previous binding when replacement creation fails", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  });
  const expected = plan.records.processes.find(
    (item) => item.production_route_operation_code === "FABRIC_PROCESSING",
  );
  const previous = {
    ...expected,
    id: 1,
    code: expected.code.replace(/^YS10-/u, "YS9-"),
    is_active: true,
  };
  const state = { ...previous };
  const writes = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.method === "list_processes") {
      const processes =
        body.params.keyword === "YS9-GX-" ||
        body.params.keyword === "FABRIC_PROCESSING"
          ? [{ ...state }]
          : [];
      return ok({ processes, total: processes.length });
    }
    writes.push(body.method);
    if (body.method === "update_process") {
      Object.assign(state, body.params, {
        production_route_operation_code:
          body.params.production_route_operation_code ?? null,
      });
      return ok({ process: { ...state } });
    }
    if (body.method === "set_process_active") {
      state.is_active = body.params.active;
      return ok({ process: { ...state } });
    }
    if (body.method === "create_process") {
      return {
        ok: true,
        redirected: false,
        json: async () => ({
          result: { code: 50000, message: "simulated create failure" },
        }),
      };
    }
    throw new Error(`unexpected method ${body.method}`);
  };

  await assert.rejects(
    () =>
      reconcileRegisteredPreviousRouteProcesses({
        plan,
        token: "token-admin",
        fetchImpl,
      }),
    /create_process code=50000/u,
  );
  assert.deepEqual(writes, [
    "update_process",
    "set_process_active",
    "create_process",
    "update_process",
    "set_process_active",
  ]);
  assert.equal(state.production_route_operation_code, "FABRIC_PROCESSING");
  assert.equal(state.is_active, true);
});

test("outsourcing source plans satisfy the current contract readiness boundary", () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  });

  for (const order of plan.records.outsourcingOrders) {
    assert.ok(order.expected_return_date);
    assert.ok(order.contract_party_snapshot.buyerCompany);
    assert.ok(order.contract_party_snapshot.buyerContact);
    assert.ok(order.contract_party_snapshot.buyerPhone);
    assert.ok(order.contract_party_snapshot.buyerAddress);
    assert.ok(
      order.supplier_snapshot.name || order.supplier_snapshot.short_name,
    );
    assert.ok(order.supplier_snapshot.contact_name);
    assert.ok(
      order.supplier_snapshot.contact_phone ||
        order.supplier_snapshot.contact_mobile,
    );
    assert.ok(order.supplier_snapshot.address);
    assert.ok(order.items.length > 0);
    assert.equal(
      order.items.every((item) => Boolean(item.processing_item?.trim())),
      true,
    );
  }
  const routedContracts = plan.records.outsourcingOrders
    .flatMap((order) => order.items.map((item) => ({ order, item })))
    .filter(({ item }) =>
      Number.isInteger(item.acceptanceProductionCandidateOffset),
    );
  assert.equal(
    routedContracts.length,
    MANUAL_ACCEPTANCE_PRODUCTION_RECIPE.runs,
  );
  assert.deepEqual(
    routedContracts
      .map(({ item }) => item.acceptanceProductionCandidateOffset)
      .sort((a, b) => a - b),
    Array.from(
      { length: MANUAL_ACCEPTANCE_PRODUCTION_RECIPE.runs },
      (_, offset) => offset,
    ),
  );
  assert.ok(
    routedContracts.every(
      ({ order, item }) =>
        order.targetStatus === "CONFIRMED" &&
        item.subject_type === "MATERIAL" &&
        item.processRef === "YS10-GX-001" &&
        Number(item.outsourcing_quantity) > 0,
    ),
  );
  assert.ok(
    routedContracts
      .filter(({ order }) => order.items.length > 1)
      .every(({ order }) => order.source_order_no === undefined),
  );
});

test("both source scales bind every production run to its exact BOM material grain and a unique confirmed contract line", () => {
  for (const sourceScaleProfile of ["acceptance", "volume"]) {
    const plan = buildManualAcceptanceSourceDataPlan({ sourceScaleProfile });
    const boms = new Map(
      plan.records.bomVersions
        .filter((bom) => bom.targetStatus === "ACTIVE")
        .map((bom) => [bom.productRef, bom]),
    );
    const candidates = plan.records.salesOrders
      .filter((order) => order.targetStatus === "ACTIVE")
      .flatMap((order) =>
        order.items
          .filter((item) => boms.has(item.productRef))
          .map((item) => ({ order, item, bom: boms.get(item.productRef) })),
      );
    const contracts = plan.records.outsourcingOrders
      .flatMap((order) => order.items.map((item) => ({ order, item })))
      .filter(({ item }) =>
        Number.isInteger(item.acceptanceProductionCandidateOffset),
      );
    assert.equal(contracts.length, MANUAL_ACCEPTANCE_PRODUCTION_RECIPE.runs);
    assert.equal(
      new Set(
        contracts.map(
          ({ order, item }) => `${order.outsourcing_order_no}:${item.line_no}`,
        ),
      ).size,
      MANUAL_ACCEPTANCE_PRODUCTION_RECIPE.runs,
    );
    const offsets = new Set();
    for (const { order, item } of contracts) {
      const offset = item.acceptanceProductionCandidateOffset;
      assert(!offsets.has(offset));
      offsets.add(offset);
      const candidate = candidates[offset % candidates.length];
      const grain = candidate.bom.items[0];
      assert.equal(item.materialRef, grain.materialRef);
      assert.equal(item.unitKey, grain.unitKey);
      assert.equal(order.targetStatus, "CONFIRMED");
      assert.equal(item.subject_type, "MATERIAL");
      assertOutsourcingSourceOrder(order, plan);
    }
    assert.deepEqual(
      [...offsets].sort((a, b) => a - b),
      Array.from(
        { length: MANUAL_ACCEPTANCE_PRODUCTION_RECIPE.runs },
        (_, offset) => offset,
      ),
    );
    assert.equal(
      plan.records.outsourcingOrders.length,
      MANUAL_ACCEPTANCE_SOURCE_SCALE_PROFILES[sourceScaleProfile]
        .outsourcingOrders,
    );
    assert.ok(
      plan.records.outsourcingOrders.some((order) => order.items.length === 25),
    );
  }
});

test("versioned source plans use a stable date anchor and semantic digest across targets", () => {
  const common = {
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  };
  const localPlan = buildManualAcceptanceSourceDataPlan(common);
  const remotePlan = buildManualAcceptanceSourceDataPlan({
    ...common,
    target: CUSTOMER_TRIAL_133_TARGET,
    backendURL: CUSTOMER_TRIAL_133_ORIGIN,
  });

  assert.equal(localPlan.anchorDate, "2026-12-29");
  assert.throws(
    () => buildManualAcceptanceSourceDataPlan({ ...common, anchorDate: "2026-12-30" }),
    /anchorDate must not exceed the batch date/u,
  );
  assert.equal(remotePlan.anchorDate, localPlan.anchorDate);
  assert.equal(remotePlan.semanticDigest, localPlan.semanticDigest);
  assert.equal(localPlan.roleUsers.sales, "demo_sales");
  assert.equal(remotePlan.roleUsers.sales, "uat_sales");
  assert.ok(
    Object.values(remotePlan.roleUsers)
      .filter((username) => username !== "admin")
      .every((username) => /^uat_/u.test(username)),
  );
  assert.equal(localPlan.semanticDigest.length, 64);
  assert.deepEqual(remotePlan.records, localPlan.records);
  assert.equal(
    localPlan.records.products.every(
      (product) =>
        product.customer_style_no === undefined &&
        product.skus.every((sku) => sku.barcode === undefined),
    ),
    true,
  );

  const nextVersion = buildManualAcceptanceSourceDataPlan({
    runId: "20260717-V7",
    dataVersion: "2026.07.17-v6",
  });
  assert.notEqual(nextVersion.semanticDigest, localPlan.semanticDigest);

  const changed = buildManualAcceptanceSourceDataPlan({
    ...common,
    anchorDate: "2026-07-18",
  });
  assert.notEqual(changed.semanticDigest, localPlan.semanticDigest);
});

test("manual acceptance source plan covers supported business lifecycle states", () => {
  const plan = buildManualAcceptanceSourceDataPlan({ runId: "STATE-MATRIX" });
  const states = (records) =>
    [...new Set(records.map((item) => item.targetStatus))].sort();

  assert.deepEqual(states(plan.records.salesOrders), [
    "ACTIVE",
    "CANCELED",
    "CLOSED",
    "DRAFT",
    "SUBMITTED",
  ]);
  assert.deepEqual(states(plan.records.purchaseOrders), [
    "APPROVED",
    "CANCELED",
    "CLOSED",
    "DRAFT",
    "SUBMITTED",
  ]);
  assert.deepEqual(states(plan.records.outsourcingOrders), [
    "CANCELED",
    "CLOSED",
    "CONFIRMED",
    "DRAFT",
    "SUBMITTED",
  ]);
  assert.deepEqual(states(plan.records.bomVersions), [
    "ACTIVE",
    "ARCHIVED",
    "DRAFT",
  ]);

  const inactiveCounts = {
    customers: plan.records.customers.filter((item) => item.isActive === false)
      .length,
    suppliers: plan.records.suppliers.filter((item) => item.isActive === false)
      .length,
    materials: plan.records.materials.filter((item) => item.isActive === false)
      .length,
    products: plan.records.products.filter((item) => item.isActive === false)
      .length,
    processes: plan.records.processes.filter((item) => item.isActive === false)
      .length,
  };
  assert.deepEqual(inactiveCounts, {
    customers: 5,
    suppliers: 5,
    materials: 6,
    products: 3,
    processes: 3,
  });
  for (const material of plan.records.materials) {
    assert.match(material.supplier_item_no, /^CL-\d+$/u);
    assert.ok(
      plan.records.suppliers.some(
        (supplier) =>
          supplier.code === material.supplierRef && supplier.isActive,
      ),
    );
    assert.equal(Object.hasOwn(material, "supplier_material_code"), false);
  }
  assert.deepEqual(
    [
      ...new Set(plan.records.suppliers.map((item) => item.supplier_type)),
    ].sort(),
    ["material", "mixed", "outsourcing"],
  );
  assert.equal(
    plan.records.suppliers.every(
      (item) =>
        Number.isInteger(item.default_payment_term_days) &&
        item.default_payment_term_days >= 0,
    ),
    true,
  );
  assert.deepEqual(
    [
      ...new Set(
        plan.records.suppliers.map((item) => item.default_payment_term_days),
      ),
    ].sort((left, right) => left - right),
    [0, 30, 45, 60],
  );
});

test("status counts preserve inactive false values", () => {
  assert.deepEqual(
    statusCounts(
      [{ is_active: true }, { is_active: false }, { is_active: false }],
      "is_active",
    ),
    { TRUE: 1, FALSE: 2 },
  );
});

test("persisted source content comparison normalizes dates and decimals but rejects drift", () => {
  const expected = {
    order_no: "SIM-ORDER-001",
    order_date: "2026-07-15",
    ordered_quantity: "12.000",
    snapshot: { name: "美悦礼品" },
    optional_note: undefined,
  };
  const actual = {
    order_no: "SIM-ORDER-001",
    order_date: Date.parse("2026-07-15T00:00:00.000Z") / 1000,
    ordered_quantity: "12",
    snapshot: { name: "美悦礼品" },
    optional_note: null,
  };
  assert.doesNotThrow(() =>
    assertPersistedSourceRecord({
      label: "sales_order SIM-ORDER-001",
      expected,
      actual,
      fields: [
        "order_no",
        "order_date",
        "ordered_quantity",
        "snapshot",
        "optional_note",
      ],
      dateFields: ["order_date"],
      decimalFields: ["ordered_quantity"],
    }),
  );
  assert.throws(
    () =>
      assertPersistedSourceRecord({
        label: "sales_order SIM-ORDER-001",
        expected,
        actual: { ...actual, snapshot: { name: "被人工改动" } },
        fields: ["snapshot"],
      }),
    /snapshot differs from dataVersion planned content/u,
  );

  const supplier = buildManualAcceptanceSourceDataPlan({
    runId: "SUPPLIER-TERM-DRIFT",
  }).records.suppliers[0];
  assert.throws(
    () =>
      assertPersistedSourceRecord({
        label: `supplier ${supplier.code}`,
        expected: supplier,
        actual: {
          ...supplier,
          default_payment_term_days: supplier.default_payment_term_days + 1,
        },
        fields: ["default_payment_term_days"],
      }),
    /default_payment_term_days differs from dataVersion planned content/u,
  );
});

test("business-visible fixture copy uses trial-user wording without developer jargon", () => {
  const plan = buildManualAcceptanceSourceDataPlan({ runId: "COPY-CHECK" });
  for (const text of visibleStrings(plan.records)) {
    assert.doesNotMatch(text, forbiddenVisibleCopy);
  }
  assert.equal(plan.records.customers[0].name, "东莞美悦礼品");
  assert.equal(plan.records.suppliers[0].name, "嘉顺布行");
  assert.equal(plan.records.materials[0].name, "米白短毛绒");
  assert.equal(plan.records.products[0].name, "云朵小熊");
  assert.equal(plan.records.products[0].style_no, "27001#");
  assert.equal(plan.records.products[0].skus[0].sku_name, "米白·小号");
  assert.equal(
    plan.records.products[0].skus[0].customer_sku,
    "27001#-米白-小号",
  );
  assert.equal(plan.records.products[0].skus[0].packaging_version, "单只装");
  assert.equal(plan.records.processes[0].name, "裁片");
  assert.equal(plan.records.salesOrders[0].note, "分两批交货");
  assert.deepEqual(Object.keys(plan.records.salesOrders[0].contact_snapshot), [
    "name",
  ]);
  assert.equal(
    [...plan.records.customers, ...plan.records.suppliers].every(
      (party) =>
        party.tax_no === undefined &&
        party.contacts.every(
          (contact) =>
            contact.mobile === undefined &&
            contact.phone === undefined &&
            contact.email === undefined,
        ),
    ),
    true,
  );
  assert.equal(
    plan.records.products.every(
      (product) =>
        product.customer_style_no === undefined &&
        product.skus.every(
          (sku) =>
            sku.barcode === undefined &&
            !/\bV\d+\b/iu.test(sku.packaging_version),
        ),
    ),
    true,
  );

  const productByRef = new Map(
    plan.records.products.map((product) => [product.code, product]),
  );
  for (const order of plan.records.salesOrders) {
    for (const item of order.items) {
      const product = productByRef.get(item.productRef);
      assert.equal(item.product_code_snapshot, product.style_no);
      assert.equal(item.product_name_snapshot, product.name);
      assert.doesNotMatch(item.product_code_snapshot, /^(?:SIM|TEST)-/u);
    }
  }
  for (const order of plan.records.purchaseOrders) {
    for (const item of order.items) {
      const sourceOrder = plan.records.salesOrders.find(
        (candidate) =>
          candidate.customer_order_no === item.product_order_no_snapshot,
      );
      assert.ok(sourceOrder);
      assert.equal(
        sourceOrder.items.some(
          (sourceItem) =>
            sourceItem.product_code_snapshot === item.product_no_snapshot &&
            sourceItem.product_name_snapshot === item.product_name_snapshot,
        ),
        true,
      );
      assert.doesNotMatch(item.product_no_snapshot, /^(?:SIM|TEST)-/u);
    }
  }
  for (const order of plan.records.outsourcingOrders) {
    const sourceOrder = assertOutsourcingSourceOrder(order, plan);
    for (const item of order.items.filter(
      (candidate) => candidate.subject_type === "PRODUCT",
    )) {
      assert.ok(sourceOrder);
      const product = productByRef.get(item.productRef);
      assert.equal(item.product_no_snapshot, product.style_no);
      assert.equal(item.product_name_snapshot, product.name);
      assert.equal(
        item.product_order_no_snapshot,
        sourceOrder.customer_order_no,
      );
      assert.doesNotMatch(item.product_no_snapshot, /^(?:SIM|TEST)-/u);
    }
  }
  assert.ok(
    !visibleStrings(plan.records).some((text) => text.includes("【试用】")),
  );
});

test("CLI remains report-only by default and refuses implicit external targets", async () => {
  const parsed = parseManualAcceptanceSourceDataArgs([
    "--run-id",
    "LOCAL-UAT",
    "--json",
  ]);
  assert.equal(parsed.apply, false);
  assert.equal(parsed.verify, false);

  const reportOnly = await runManualAcceptanceSourceDataCli([
    "--run-id",
    "LOCAL-UAT",
    "--json",
  ]);
  assert.equal(reportOnly.exitCode, 0);
  assert.equal(reportOnly.plan.simulatedOnly, true);

  await assert.rejects(
    () =>
      runManualAcceptanceSourceDataCli([
        "--backend-url",
        "https://example.invalid",
        "--run-id",
        "EXTERNAL",
      ]),
    /refuse external backend/u,
  );
});

test("CLI help points only to the dedicated current local acceptance database", async () => {
  const help = await runManualAcceptanceSourceDataCli(["--help"]);
  assert.equal(help.exitCode, 0);
  assert.match(help.text, /http:\/\/127\.0\.0\.1:8310/u);
  assert.match(
    help.text,
    /--database-name plush_erp_acceptance_20260728_delivery_dev/u,
  );
  assert.match(help.text, /--data-version 2026\.12\.29-v10/u);
  assert.match(help.text, /--run-id 20261229-V10/u);
  assert.doesNotMatch(help.text, /127\.0\.0\.1:8300/u);
});

test("apply requires the exact simulation confirmation before any backend call", async () => {
  const plan = buildLocalSourceMutationPlan({ runId: "CONFIRM-CHECK" });
  const previous = process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
  delete process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
  let fetchCalls = 0;
  try {
    await assert.rejects(
      () =>
        applyManualAcceptanceSourceData(
          plan,
          localSourceMutationOptions(plan, {
            password: "local-demo-password",
            fetchImpl: async () => {
              fetchCalls += 1;
              throw new Error("fetch should not run");
            },
          }),
        ),
      /apply requires MANUAL_ACCEPTANCE_SIM_CONFIRM/u,
    );
    assert.equal(fetchCalls, 0);
  } finally {
    if (previous === undefined)
      delete process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
    else process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM = previous;
  }
});

test("local source mutation fails closed without the dedicated database identity", async () => {
  const missingDatabasePlan = buildManualAcceptanceSourceDataPlan({
    runId: "MISSING-DATABASE",
    backendURL: LOCAL_ACCEPTANCE_BACKEND_URL,
  });
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      applyManualAcceptanceSourceData(missingDatabasePlan, {
        confirmPhrase: "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA",
        password: "must-not-be-used",
        adminPassword: "must-not-be-used",
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error("fetch must not run");
        },
      }),
    /explicit dedicated databaseName/u,
  );
  assert.equal(fetchCalls, 0);

  assert.throws(
    () =>
      buildManualAcceptanceSourceDataPlan({
        runId: "WRONG-DATABASE",
        backendURL: LOCAL_ACCEPTANCE_BACKEND_URL,
        databaseName: "plush_erp",
      }),
    /requires databaseName=plush_erp_acceptance_<run-id>_dev/u,
  );
});

test("customer-trial-133 source apply accepts only the registered attested runtime before the first data mutation", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    target: CUSTOMER_TRIAL_133_TARGET,
    backendURL: CUSTOMER_TRIAL_133_ORIGIN,
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  });
  const methods = [];
  const fetchImpl = async (_url, init) => {
    if (!init.body) {
      methods.push("runtime_identity");
      return runtimeIdentityResponse();
    }
    const body = JSON.parse(init.body);
    methods.push(body.method);
    if (body.method === "admin_login") {
      return ok({
        access_token: `token-${body.params.username}`,
        is_super_admin: body.params.username === "admin",
      });
    }
    if (body.method === "get_effective_session") {
      return ok({
        session: {
          customer: { key: "yoyoosun" },
          source: "active_customer_config_revision",
          configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
          configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
          configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
          configDatasetVersion: CUSTOMER_TRIAL_133_CONFIG_DATA_VERSION,
          configTarget: CUSTOMER_TRIAL_133_TARGET,
          modules: Object.fromEntries(
            [
              "customers",
              "suppliers",
              "products",
              "materials",
              "processes",
              "sales_orders",
              "workflow_tasks",
              "purchase_orders",
              "outsourcing_orders",
              "material_bom",
            ].map((key) => [key, "enabled"]),
          ),
        },
      });
    }
    if (body.method === "capabilities") {
      return ok({
        environment: "remote",
        databaseName: CUSTOMER_TRIAL_133_DATABASE,
        seedEnabled: false,
        seedAllowed: false,
        cleanupEnabled: false,
        cleanupAllowed: false,
        businessDataClearEnabled: false,
        businessDataClearAllowed: false,
      });
    }
    if (body.method === "list_customers") {
      throw new Error("stop after remote preflight");
    }
    throw new Error(`unexpected method ${body.method}`);
  };

  await assert.rejects(
    () =>
      applyManualAcceptanceSourceData(plan, {
        password: "12345678",
        adminPassword: "adminadmin",
        confirmPhrase: "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA",
        targetConfirmation: manualAcceptanceTargetConfirmation(plan),
        targetAttestation: customerTrial133Attestation(),
        fetchImpl,
      }),
    /stop after remote preflight/u,
  );
  assert.equal(methods[0], "runtime_identity");
  assert.equal(methods.includes("capabilities"), true);
  assert.equal(methods.includes("get_effective_session"), true);
  assert.equal(
    methods.some((method) =>
      /^(?:save_|create_|submit_|approve_|confirm_|close_|cancel_|activate_|archive_|set_)/u.test(
        method,
      ),
    ),
    false,
  );
});

test("direct source apply rejects an external plan before login", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    runId: "DIRECT-EXTERNAL",
  });
  plan.backendURL = "https://example.invalid";
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      applyManualAcceptanceSourceData(plan, {
        password: "local-demo-password",
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error("fetch must not run for an external plan");
        },
      }),
    /registered external origin|refuse external backend/u,
  );
  assert.equal(fetchCalls, 0);
});

test("direct source verification rejects an external plan before login", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    runId: "VERIFY-EXTERNAL",
  });
  plan.backendURL = "https://example.invalid";
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      verifyManualAcceptanceSourceData(plan, {
        password: "local-demo-password",
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error("fetch must not run for external verification");
        },
      }),
    /registered external origin|refuse external backend/u,
  );
  assert.equal(fetchCalls, 0);
});

test("source verification requires a separate local super-admin credential before login", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({ runId: "VERIFY-ADMIN" });
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      verifyManualAcceptanceSourceData(plan, {
        password: "local-demo-password",
        fetchImpl: async () => {
          fetchCalls += 1;
          throw new Error("fetch must not run without the admin credential");
        },
      }),
    /MANUAL_ACCEPTANCE_ADMIN_PASSWORD is required/u,
  );
  assert.equal(fetchCalls, 0);
});

test("source apply rejects redirected login responses before runtime reads", async () => {
  const plan = buildLocalSourceMutationPlan({ runId: "REDIRECT" });
  const previous = process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
  process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM =
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA";
  let fetchCalls = 0;
  try {
    await assert.rejects(
      () =>
        applyManualAcceptanceSourceData(
          plan,
          localSourceMutationOptions(plan, {
            password: "local-demo-password",
            adminPassword: "local-admin-password",
            fetchImpl: async (_url, init) => {
              fetchCalls += 1;
              if (!init.body) return runtimeIdentityResponse();
              return {
                ok: true,
                status: 200,
                redirected: true,
                json: async () => ({ result: { code: 0, data: {} } }),
              };
            },
          }),
        ),
      /redirected response/u,
    );
    assert.equal(fetchCalls, 2);
  } finally {
    if (previous === undefined) {
      delete process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
    } else {
      process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM = previous;
    }
  }
});

test("source apply requires a non-empty active yoyoosun revision before data writes", async () => {
  const plan = buildLocalSourceMutationPlan({ runId: "EMPTY-REVISION" });
  const previous = process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
  process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM =
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA";
  const methods = [];
  const loginPasswords = new Map();
  try {
    await assert.rejects(
      () =>
        applyManualAcceptanceSourceData(
          plan,
          localSourceMutationOptions(plan, {
            password: "local-demo-password",
            adminPassword: "local-admin-password",
            fetchImpl: async (_url, init) => {
              if (!init.body) {
                methods.push("runtime_identity");
                return runtimeIdentityResponse();
              }
              const body = JSON.parse(init.body);
              methods.push(body.method);
              if (body.method === "admin_login") {
                loginPasswords.set(body.params.username, body.params.password);
                return ok({
                  access_token: `token-${body.params.username}`,
                  is_super_admin: body.params.username === "admin",
                });
              }
              if (body.method === "capabilities") {
                return ok(localCapabilities());
              }
              if (body.method === "get_effective_session") {
                return ok({
                  session: localSession({
                    configRevision: "",
                  }),
                });
              }
              throw new Error(`unexpected method ${body.method}`);
            },
          }),
        ),
      /active customer configuration is not the current runtime source/u,
    );
    assert(!methods.includes("list_customers"));
    assert(!methods.includes("save_customer_with_contacts"));
    assert.equal(loginPasswords.get("admin"), "local-admin-password");
    assert.equal(loginPasswords.get("demo_sales"), "local-demo-password");
  } finally {
    if (previous === undefined) {
      delete process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
    } else {
      process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM = previous;
    }
  }
});

test("source apply rejects a disabled required module before data reads or writes", async () => {
  const plan = buildLocalSourceMutationPlan({ runId: "MODULE-OFF" });
  const previous = process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
  process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM =
    "APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA";
  const methods = [];
  try {
    await assert.rejects(
      () =>
        applyManualAcceptanceSourceData(
          plan,
          localSourceMutationOptions(plan, {
            password: "local-demo-password",
            adminPassword: "local-admin-password",
            fetchImpl: async (_url, init) => {
              if (!init.body) {
                methods.push("runtime_identity");
                return runtimeIdentityResponse();
              }
              const body = JSON.parse(init.body);
              methods.push(body.method);
              if (body.method === "admin_login") {
                return ok({
                  access_token: `token-${body.params.username}`,
                  is_super_admin: body.params.username === "admin",
                });
              }
              if (body.method === "capabilities") {
                return ok(localCapabilities());
              }
              if (body.method === "get_effective_session") {
                return ok({
                  session: localSession({
                    modules: {
                      customers: "enabled",
                      suppliers: "enabled",
                      products: "enabled",
                      materials: "enabled",
                      processes: "enabled",
                      sales_orders: "enabled",
                      workflow_tasks: "enabled",
                      purchase_orders: "enabled",
                      outsourcing_orders: "enabled",
                      material_bom: "disabled",
                    },
                  }),
                });
              }
              throw new Error(`unexpected method ${body.method}`);
            },
          }),
        ),
      /required modules are not enabled: material_bom/u,
    );
    assert(!methods.includes("list_customers"));
    assert(!methods.includes("save_customer_with_contacts"));
  } finally {
    if (previous === undefined) {
      delete process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM;
    } else {
      process.env.MANUAL_ACCEPTANCE_SIM_CONFIRM = previous;
    }
  }
});

test("run id and scale guards reject unsafe or incomplete datasets", () => {
  assert.equal(sanitizeManualAcceptanceRunId(" local uat "), "LOCAL-UAT");
  assert.throws(() => sanitizeManualAcceptanceRunId("x".repeat(25)), /1-24/u);
  assert.throws(
    () =>
      buildManualAcceptanceSourceDataPlan({
        runId: "SMALL",
        scale: { ...DEFAULT_SOURCE_DATA_SCALE, customers: 5 },
      }),
    /scale\.customers must be at least 6/u,
  );
  assert.throws(
    () =>
      buildManualAcceptanceSourceDataPlan({
        runId: "BAD-BOM",
        scale: { ...DEFAULT_SOURCE_DATA_SCALE, bomVersions: 44 },
      }),
    /divisible by 3/u,
  );
});

test("lifecycle mutations reject malformed or stale success payloads", () => {
  const input = {
    resultKey: "sales_order",
    domain: "sales_order",
    id: 42,
    method: "submit_sales_order",
    expectedStatus: "SUBMITTED",
  };

  assert.throws(
    () => requireLifecycleMutationStatus({ ...input, data: {} }),
    /response missing sales_order/u,
  );
  assert.throws(
    () =>
      requireLifecycleMutationStatus({
        ...input,
        data: { sales_order: { id: 42 } },
      }),
    /response missing lifecycle status/u,
  );
  assert.throws(
    () =>
      requireLifecycleMutationStatus({
        ...input,
        data: {
          sales_order: { id: 42, lifecycle_status: "DRAFT" },
        },
      }),
    /expected SUBMITTED, got DRAFT/u,
  );
  assert.equal(
    requireLifecycleMutationStatus({
      ...input,
      data: {
        sales_order: { id: 42, lifecycle_status: "submitted" },
      },
    }),
    "SUBMITTED",
  );
});

test("source-order actions reread the current version and send the exact formal envelope", async () => {
  const plan = buildLocalSourceMutationPlan({
    runId: "SOURCE-ACTION",
    dataVersion: "SOURCE-ACTION",
  });
  const cases = [
    ["sales_order", "close_sales_order", "ACTIVE", "CLOSED"],
    ["sales_order", "cancel_sales_order", "DRAFT", "CANCELED"],
    ["purchase_order", "close_purchase_order", "APPROVED", "CLOSED"],
    ["purchase_order", "cancel_purchase_order", "DRAFT", "CANCELED"],
    ["outsourcing_order", "submit_outsourcing_order", "DRAFT", "SUBMITTED"],
    [
      "outsourcing_order",
      "confirm_outsourcing_order",
      "SUBMITTED",
      "CONFIRMED",
    ],
    ["outsourcing_order", "close_outsourcing_order", "CONFIRMED", "CLOSED"],
    ["outsourcing_order", "cancel_outsourcing_order", "DRAFT", "CANCELED"],
  ];

  for (const [
    offset,
    [domain, method, currentStatus, expectedStatus],
  ] of cases.entries()) {
    const id = 401 + offset;
    const version = 7 + offset;
    const methods = [];
    const fetchImpl = async (_url, init) => {
      const body = JSON.parse(init.body);
      methods.push(body.method);
      if (body.method === `get_${domain}`) {
        assert.deepEqual(body.params, { id });
        return ok({
          [domain]: {
            id,
            lifecycle_status: currentStatus,
            version,
          },
        });
      }
      assert.equal(body.method, method);
      assert.equal(body.params.customer_key, "yoyoosun");
      assert.equal(body.params.id, id);
      assert.equal(body.params.expected_version, version);
      assert.equal(
        body.params.idempotency_key,
        [
          "manual-acceptance-source",
          plan.runId,
          domain,
          id,
          method,
          `v${version}`,
        ].join(":"),
      );
      if (method.startsWith("close_")) {
        assert.equal(body.params.close_mode, "short");
        assert.doesNotMatch(body.params.reason, /模拟|演示|样例/u);
      } else if (method.startsWith("cancel_")) {
        assert.equal(Object.hasOwn(body.params, "close_mode"), false);
        assert.doesNotMatch(body.params.reason, /模拟|演示|样例/u);
      } else {
        assert.equal(Object.hasOwn(body.params, "close_mode"), false);
        assert.equal(Object.hasOwn(body.params, "reason"), false);
      }
      return ok({
        [domain]: {
          id,
          lifecycle_status: expectedStatus,
          version: version + 1,
        },
      });
    };

    const updated = await applySourceOrderLifecycleAction({
      plan,
      token: "token-source",
      fetchImpl,
      domain,
      id,
      method,
      currentStatus,
      expectedStatus,
    });
    assert.equal(updated.lifecycle_status, expectedStatus);
    assert.equal(updated.version, version + 1);
    assert.deepEqual(methods, [`get_${domain}`, method]);
  }
});

test("sales CLOSED fixtures finish their ProcessRuntime before the formal short close", async () => {
  const plan = buildLocalSourceMutationPlan({
    runId: "SALES-CLOSE",
    dataVersion: "SALES-CLOSE",
  });
  const methods = [];
  const task = {
    id: 77,
    version: 3,
    task_code: "source-order-end-77",
    task_group: "order_approval",
    source_type: "sales_order",
    source_id: 42,
    task_status_key: "done",
    owner_role_key: "boss",
    process_instance_id: 101,
    process_node_instance_id: 202,
  };
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    methods.push(body.method);
    if (body.method === "list_tasks") {
      return ok({ tasks: [task], total: 1 });
    }
    if (body.method === "get_task_process_context") {
      return ok({
        process_context: {
          source: { type: "sales_order", id: 42 },
          process_instance: {
            id: 101,
            process_key: "sales_order_acceptance",
            status: "completed",
          },
          nodes: [],
          current_nodes: [],
          completed_nodes: [],
        },
      });
    }
    if (body.method === "get_sales_order") {
      return ok({
        sales_order: {
          id: 42,
          lifecycle_status: "ACTIVE",
          version: 9,
        },
      });
    }
    if (body.method === "close_sales_order") {
      assert.equal(init.headers.Authorization, "Bearer token-sales");
      assert.equal(body.params.expected_version, 9);
      assert.equal(body.params.close_mode, "short");
      assert.doesNotMatch(body.params.reason, /模拟|演示|样例/u);
      return ok({
        sales_order: {
          id: 42,
          lifecycle_status: "CLOSED",
          version: 10,
        },
      });
    }
    throw new Error(`unexpected method ${body.method}`);
  };

  assert.equal(
    await advanceSalesOrderLifecycleThroughProcess({
      plan,
      record: { order_no: "SO-CLOSE-42", targetStatus: "CLOSED" },
      item: { id: 42, lifecycle_status: "ACTIVE", version: 8 },
      token: "token-admin",
      roleTokens: { sales: "token-sales" },
      fetchImpl,
      report: { steps: [] },
    }),
    "CLOSED",
  );
  assert.deepEqual(methods, [
    "list_tasks",
    "list_tasks",
    "get_task_process_context",
    "get_sales_order",
    "close_sales_order",
  ]);
});

test("outsourcing actions consume a fresh version at every registered step", async () => {
  const plan = buildLocalSourceMutationPlan({
    runId: "OUTSOURCE-STEPS",
    dataVersion: "OUTSOURCE-STEPS",
  });
  const lifecycleActions = {
    CLOSED: [
      { method: "submit_outsourcing_order", resultStatus: "SUBMITTED" },
      { method: "confirm_outsourcing_order", resultStatus: "CONFIRMED" },
      { method: "close_outsourcing_order", resultStatus: "CLOSED" },
    ],
  };
  const states = [
    { lifecycle_status: "DRAFT", version: 2 },
    { lifecycle_status: "SUBMITTED", version: 3 },
    { lifecycle_status: "CONFIRMED", version: 4 },
  ];
  const expectedVersions = [];
  let readIndex = 0;
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.method === "get_outsourcing_order") {
      const state = states[readIndex];
      readIndex += 1;
      return ok({ outsourcing_order: { id: 61, ...state } });
    }
    const step = lifecycleActions.CLOSED[expectedVersions.length];
    assert.equal(body.method, step.method);
    expectedVersions.push(body.params.expected_version);
    return ok({
      outsourcing_order: {
        id: 61,
        lifecycle_status: step.resultStatus,
        version: body.params.expected_version + 1,
      },
    });
  };

  assert.equal(
    await advanceOutsourcingOrderLifecycle({
      plan,
      token: "token-production",
      fetchImpl,
      item: { id: 61, lifecycle_status: "DRAFT", version: 2 },
      current: "DRAFT",
      target: "CLOSED",
      lifecycleActions,
    }),
    "CLOSED",
  );
  assert.deepEqual(expectedVersions, [2, 3, 4]);
  assert.equal(readIndex, 3);
});

test("outsourcing uses its bounded walker while BOM keeps the generic lifecycle path", () => {
  const source = readFileSync(
    new URL("./manual-acceptance-source-data.mjs", import.meta.url),
    "utf8",
  );
  const sourceDocuments = source.slice(
    source.indexOf("async function createSourceDocuments"),
    source.indexOf("async function createBOMVersions"),
  );
  const salesLifecycle = source.slice(
    source.indexOf(
      "export async function advanceSalesOrderLifecycleThroughProcess",
    ),
    source.indexOf(
      "export async function advancePurchaseOrderLifecycleThroughProcess",
    ),
  );
  const purchaseLifecycle = source.slice(
    source.indexOf(
      "export async function advancePurchaseOrderLifecycleThroughProcess",
    ),
    source.indexOf("export function requireLifecycleMutationStatus"),
  );
  const bomVersions = source.slice(
    source.indexOf("async function createBOMVersions"),
    source.indexOf("function sortedReferenceWarehouses"),
  );
  assert.equal(
    [...salesLifecycle.matchAll(/await applySourceOrderLifecycleAction\(\{/gu)]
      .length,
    2,
  );
  assert.equal(
    [
      ...purchaseLifecycle.matchAll(
        /await applySourceOrderLifecycleAction\(\{/gu,
      ),
    ].length,
    2,
  );
  assert.match(
    sourceDocuments,
    /advanceLifecycleFn: \(input\) =>\s+advanceOutsourcingOrderLifecycle/u,
  );
  assert.match(bomVersions, /await advanceLifecycle\(\{/u);
  assert.doesNotMatch(bomVersions, /applySourceOrderLifecycleAction/u);
});

test("sales source lifecycle uses the formal acceptance process instead of removed direct methods", async () => {
  const plan = buildLocalSourceMutationPlan({
    runId: "FORMAL-SALES",
    dataVersion: "FORMAL-SALES",
  });
  const methods = [];
  let statusReads = 0;
  const report = { steps: [] };
  const task = {
    id: 77,
    version: 1,
    task_code: "source-order-approval-77",
    task_group: "order_approval",
    source_type: "sales_order",
    source_id: 42,
    task_status_key: "ready",
    owner_role_key: "boss",
    process_instance_id: 101,
    process_node_instance_id: 202,
  };
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    methods.push(body.method);
    if (body.method === "start_sales_order_acceptance_process") {
      return ok({
        process_instance: {
          id: 101,
          process_key: "sales_order_acceptance",
          business_ref_type: "sales_order",
          business_ref_id: 42,
          status: "active",
        },
        started_node: {
          id: 201,
          process_instance_id: 101,
          node_key: "submit_sales_order",
          node_type: "domain_command",
          version: 1,
          status: "active",
        },
        nodes: [
          {
            id: 201,
            process_instance_id: 101,
            node_key: "submit_sales_order",
            node_type: "domain_command",
            version: 1,
            status: "active",
          },
        ],
      });
    }
    if (body.method === "execute_sales_order_acceptance_submit") {
      return ok({
        completed_node: {
          id: 201,
          process_instance_id: 101,
          node_key: "submit_sales_order",
          node_type: "domain_command",
          version: 2,
          status: "completed",
          outcome: "sales_order.submitted",
        },
        nodes: [
          {
            id: 201,
            process_instance_id: 101,
            node_key: "submit_sales_order",
            node_type: "domain_command",
            version: 2,
            status: "completed",
            outcome: "sales_order.submitted",
          },
        ],
      });
    }
    if (body.method === "get_sales_order") {
      statusReads += 1;
      return ok({
        sales_order: {
          id: 42,
          lifecycle_status: statusReads === 1 ? "SUBMITTED" : "ACTIVE",
          version: statusReads + 1,
        },
      });
    }
    if (body.method === "list_tasks") {
      assert.equal(Object.hasOwn(body.params, "customer_key"), false);
      return ok({ tasks: [task], total: 1 });
    }
    if (body.method === "complete_task_action") {
      assert.equal(init.headers.Authorization, "Bearer token-boss");
      assert.equal(Object.hasOwn(body.params, "customer_key"), false);
      return ok({
        task: {
          ...task,
          version: 2,
          task_status_key: "done",
        },
      });
    }
    throw new Error(`unexpected method ${body.method}`);
  };

  const status = await advanceSalesOrderLifecycleThroughProcess({
    plan,
    record: { order_no: "SO-FORMAL-42", targetStatus: "ACTIVE" },
    item: { id: 42, lifecycle_status: "DRAFT" },
    token: "token-admin",
    roleTokens: {
      sales: "token-sales",
      boss: "token-boss",
      engineering: "token-engineering",
      pmc: "token-pmc",
    },
    fetchImpl,
    report,
  });

  assert.equal(status, "ACTIVE");
  assert.equal(methods.includes("submit_sales_order"), false);
  assert.equal(methods.includes("activate_sales_order"), false);
  assert.deepEqual(methods, [
    "start_sales_order_acceptance_process",
    "execute_sales_order_acceptance_submit",
    "get_sales_order",
    "list_tasks",
    "complete_task_action",
    "get_sales_order",
  ]);
  assert.deepEqual(
    report.steps.map((step) => step.action),
    ["submit", "complete"],
  );
});

test("sales source replay accepts only the exact downstream ProcessRuntime lifecycle states", async () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    target: "scenario-demo",
    backendURL: "http://127.0.0.1:8300",
    databaseName: "plush_erp",
    dataVersion: "2026.12.29-v10",
    runId: "20261229-V10",
  });
  const candidates = plan.records.salesOrders
    .filter((record) => record.targetStatus === "DRAFT")
    .slice(0, 6);
  const report = { steps: [] };
  const fetchImpl = async () => {
    throw new Error(
      "exact replay readback must not issue a lifecycle mutation",
    );
  };

  assert.equal(
    await advanceSalesOrderLifecycleThroughProcess({
      plan,
      record: candidates[1],
      item: { id: 6, lifecycle_status: "SUBMITTED" },
      token: "unused",
      roleTokens: {},
      fetchImpl,
      report,
    }),
    "SUBMITTED",
  );
  assert.equal(
    await advanceSalesOrderLifecycleThroughProcess({
      plan,
      record: candidates[3],
      item: { id: 16, lifecycle_status: "CANCELED" },
      token: "unused",
      roleTokens: {},
      fetchImpl,
      report,
    }),
    "CANCELED",
  );
  assert.equal(
    await advanceSalesOrderLifecycleThroughProcess({
      plan,
      record: candidates[4],
      item: { id: 21, lifecycle_status: "ACTIVE" },
      token: "unused",
      roleTokens: {},
      fetchImpl,
      report,
    }),
    "ACTIVE",
  );
  await assert.rejects(
    () =>
      advanceSalesOrderLifecycleThroughProcess({
        plan,
        record: candidates[5],
        item: { id: 26, lifecycle_status: "SUBMITTED" },
        token: "unused",
        roleTokens: {},
        fetchImpl,
        report,
      }),
    /unsupported sales order target status DRAFT/u,
  );
});

test("persisted sales order lines retain exact IDs for linked reservations and shipments", () => {
  const input = {
    orderNo: "SIM-SO-001",
    plannedItems: [
      {
        line_no: 1,
        productRef: "P-1",
        skuRef: "SKU-1",
        unitKey: "piece",
        product_name_snapshot: "【试用】产品 1",
        color_snapshot: "米白",
        ordered_quantity: "120",
        unit_price: "12.50",
        amount: "1500.00",
      },
    ],
    actualItems: [
      {
        id: 901,
        line_no: 1,
        product_id: 101,
        product_sku_id: 201,
        unit_id: 301,
        product_name_snapshot: "【试用】产品 1",
        color_snapshot: "米白",
        ordered_quantity: "120",
        unit_price: "12.50",
        amount: "1500.00",
      },
    ],
    productIds: new Map([["P-1", 101]]),
    skuIds: new Map([["SKU-1", 201]]),
    unitIdsByKey: { piece: 301 },
  };

  assert.deepEqual(buildSalesOrderLineReferences(input), [
    {
      salesOrderItemId: 901,
      lineNo: 1,
      productId: 101,
      productSkuId: 201,
      unitId: 301,
      productName: "【试用】产品 1",
      color: "米白",
      quantity: "120",
      unitPrice: "12.50",
      amount: "1500.00",
    },
  ]);
  assert.throws(
    () =>
      buildSalesOrderLineReferences({
        ...input,
        actualItems: [{ ...input.actualItems[0], product_sku_id: 999 }],
      }),
    /does not match its persisted product, SKU, or unit reference/u,
  );
});

test("persisted outsourcing lines retain exact formal source references", () => {
  const input = {
    orderNo: "SIM-OS-001",
    plannedItems: [
      {
        line_no: 1,
        subject_type: "PRODUCT",
        productRef: "P-1",
        processRef: "PROC-1",
        unitKey: "piece",
        acceptanceProductionCandidateOffset: 3,
      },
    ],
    actualItems: [
      {
        id: 902,
        line_no: 1,
        subject_type: "PRODUCT",
        product_id: 101,
        product_sku_id: 201,
        material_id: null,
        process_id: 401,
        unit_id: 301,
        outsourcing_quantity: "112",
        line_status: "open",
      },
    ],
    productIds: new Map([["P-1", 101]]),
    materialIds: new Map(),
    processIds: new Map([["PROC-1", 401]]),
    unitIdsByKey: { piece: 301 },
  };

  assert.deepEqual(buildOutsourcingOrderLineReferences(input), [
    {
      outsourcingOrderItemId: 902,
      lineNo: 1,
      subjectType: "PRODUCT",
      subjectId: 101,
      productId: 101,
      productSkuId: 201,
      processId: 401,
      unitId: 301,
      quantity: "112",
      acceptanceProductionCandidateOffset: 3,
    },
  ]);
  assert.throws(
    () =>
      buildOutsourcingOrderLineReferences({
        ...input,
        actualItems: [{ ...input.actualItems[0], line_status: "closed" }],
      }),
    /open-line reference/u,
  );
});

test("persisted purchase lines retain exact formal source references", () => {
  const input = {
    orderNo: "SIM-PO-001",
    plannedItems: [
      {
        line_no: 1,
        materialRef: "M-1",
        unitKey: "piece",
      },
    ],
    actualItems: [
      {
        id: 903,
        line_no: 1,
        material_id: 501,
        unit_id: 301,
        purchased_quantity: "500",
        unit_price: "12.5",
        amount: "6250",
        line_status: "open",
      },
    ],
    materialIds: new Map([["M-1", 501]]),
    unitIdsByKey: { piece: 301 },
  };

  assert.deepEqual(buildPurchaseOrderLineReferences(input), [
    {
      purchaseOrderItemId: 903,
      lineNo: 1,
      materialId: 501,
      unitId: 301,
      quantity: "500",
      unitPrice: "12.5",
      amount: "6250",
    },
  ]);
  assert.throws(
    () =>
      buildPurchaseOrderLineReferences({
        ...input,
        actualItems: [{ ...input.actualItems[0], line_status: "closed" }],
      }),
    /open-line reference/u,
  );
});

test("source report exposes read-back candidates but blocks every Fact phase missing a formal lot or receipt", () => {
  const plan = buildManualAcceptanceSourceDataPlan({
    runId: "20260715-V1",
    dataVersion: "2026.07.15-v1",
  });
  const activeBOMPlans = new Map(
    plan.records.bomVersions
      .filter((record) => record.targetStatus === "ACTIVE")
      .map((record) => [record.productRef, record]),
  );
  const salesPlan = plan.records.salesOrders.find(
    (record) =>
      record.targetStatus === "ACTIVE" &&
      record.items.some((item) => activeBOMPlans.has(item.productRef)),
  );
  const salesLinePlan = salesPlan.items.find((item) =>
    activeBOMPlans.has(item.productRef),
  );
  const bomPlan = activeBOMPlans.get(salesLinePlan.productRef);
  const outsourcingPlan = plan.records.outsourcingOrders.find(
    (record) => record.targetStatus === "CONFIRMED",
  );
  const purchasePlan = plan.records.purchaseOrders.find(
    (record) => record.targetStatus === "APPROVED",
  );
  const salesOrder = {
    id: 1001,
    lifecycle_status: "ACTIVE",
    payment_term_days: salesPlan.payment_term_days,
  };
  const outsourcingOrder = { id: 2001, lifecycle_status: "CONFIRMED" };
  const purchaseOrder = { id: 2501, lifecycle_status: "APPROVED" };
  const sourceDocuments = {
    sales: new Map([[salesPlan.order_no, salesOrder]]),
    salesOrderItems: new Map([
      [
        salesOrder.id,
        [
          {
            salesOrderItemId: 1002,
            lineNo: salesLinePlan.line_no,
            productId: 1003,
            productSkuId: 1004,
            unitId: 1005,
            quantity: "129",
            unitPrice: "12.50",
            amount: "1612.50",
          },
        ],
      ],
    ]),
    outsourcing: new Map([
      [outsourcingPlan.outsourcing_order_no, outsourcingOrder],
    ]),
    outsourcingOrderItems: new Map([
      [
        outsourcingOrder.id,
        [
          {
            outsourcingOrderItemId: 2002,
            lineNo: 1,
            subjectType: "PRODUCT",
            subjectId: 1003,
            productId: 1003,
            processId: 2003,
            unitId: 1005,
            quantity: "112",
          },
        ],
      ],
    ]),
    purchase: new Map([[purchasePlan.purchase_order_no, purchaseOrder]]),
    purchaseOrderItems: new Map([
      [
        purchaseOrder.id,
        [
          {
            purchaseOrderItemId: 2502,
            lineNo: 1,
            materialId: 3003,
            unitId: 1005,
            quantity: "500",
            unitPrice: "12.5",
            amount: "6250",
          },
        ],
      ],
    ]),
  };
  const bomVersions = new Map([
    [
      `${bomPlan.productRef}:${bomPlan.version}`,
      {
        id: 3001,
        status: "ACTIVE",
        items: [
          {
            id: 3002,
            material_id: 3003,
            unit_id: 1005,
            quantity: "0.2",
            loss_rate: "0",
          },
        ],
      },
    ],
  ]);
  const refs = {
    customers: new Map([
      [
        salesPlan.customerRef,
        { id: 5001, code: salesPlan.customerRef, name: "【试用】验收客户" },
      ],
    ]),
    suppliers: new Map([
      [
        purchasePlan.supplierRef,
        { id: 5002, code: purchasePlan.supplierRef, name: "嘉顺布行" },
      ],
    ]),
    warehouses: [
      { id: 4002, code: "WH-B", name: "试用仓库 B" },
      { id: 4001, code: "WH-A", name: "试用仓库 A" },
    ],
  };

  const sourceDrivenFacts = buildSourceDrivenFactReferences({
    plan,
    refs,
    sourceDocuments,
    bomVersions,
  });
  assert.deepEqual(
    {
      datasetKey: sourceDrivenFacts.datasetKey,
      dataVersion: sourceDrivenFacts.dataVersion,
      runId: sourceDrivenFacts.runId,
    },
    {
      datasetKey: plan.datasetKey,
      dataVersion: plan.dataVersion,
      runId: plan.runId,
    },
  );
  assert.equal(sourceDrivenFacts.sourceCandidates.production.item.id, 1002);
  assert.equal(
    sourceDrivenFacts.sourceCandidates.production.item.orderedQuantity,
    "129",
  );
  assert.equal(
    sourceDrivenFacts.sourceCandidates.production.item.unitPrice,
    "12.50",
  );
  assert.equal(sourceDrivenFacts.sourceCandidates.sales.order.customerId, 5001);
  assert.equal(
    sourceDrivenFacts.sourceCandidates.sales.order.paymentTermDays,
    salesPlan.payment_term_days,
  );
  assert.equal(
    sourceDrivenFacts.sourceCandidates.outsourcing.item.quantity,
    "112",
  );
  assert.deepEqual(
    sourceDrivenFacts.sourceCandidates.warehouses.map((item) => item.code),
    ["WH-A", "WH-B"],
  );
  assert.equal(Object.hasOwn(sourceDrivenFacts, "production"), false);
  assert.match(sourceDrivenFacts.phaseReadiness.production.reason, /lot/u);
  assert.match(sourceDrivenFacts.phaseReadiness.purchase.reason, /receipt/u);

  const factPlan = buildSourceDrivenFactPlan({
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    datasetKey: plan.datasetKey,
    dataVersion: plan.dataVersion,
    runId: plan.runId,
    target: plan.target,
    backendURL: plan.backendURL,
    referenceRecords: { sourceDrivenFacts },
  });
  assert.equal(factPlan.readyForPreflight, false);
  assert.deepEqual(
    factPlan.blocked.map((item) => item.phase),
    ["production", "outsourcing", "sales"],
  );
  assert.equal(factPlan.phases.purchase.status, "unsupported");
});

test("partial draft BOMs resume missing lines while settled BOMs fail closed", () => {
  const input = {
    version: "BOM-TRIAL-V1",
    status: "DRAFT",
    plannedItems: [
      {
        materialRef: "M-1",
        unitKey: "piece",
        quantity: "1.2",
        loss_rate: "0.03",
        position: "面料",
      },
      {
        materialRef: "M-2",
        unitKey: "piece",
        quantity: "2",
        loss_rate: "0",
        position: "填充",
      },
    ],
    actualItems: [
      {
        id: 11,
        material_id: 101,
        unit_id: 301,
        quantity: "1.20",
        loss_rate: "0.030",
        position: "面料",
      },
    ],
    materialIds: new Map([
      ["M-1", 101],
      ["M-2", 102],
    ]),
    unitIdsByKey: { piece: 301 },
  };

  const result = planBOMItemReconciliation(input);
  assert.equal(result.actualCount, 1);
  assert.deepEqual(result.missing, [input.plannedItems[1]]);
  assert.throws(
    () => planBOMItemReconciliation({ ...input, status: "ACTIVE" }),
    /ACTIVE but is missing 1 BOM lines/u,
  );
  assert.throws(
    () =>
      planBOMItemReconciliation({
        ...input,
        actualItems: [{ ...input.actualItems[0], quantity: "9" }],
      }),
    /persisted BOM line differs/u,
  );
  assert.throws(
    () =>
      planBOMItemReconciliation({
        ...input,
        actualItems: [{ ...input.actualItems[0], unit_id: 999 }],
      }),
    /persisted BOM line differs/u,
  );
});

test("source master references retain the canonical unit map for every downstream document", () => {
  const source = readFileSync(
    new URL("./manual-acceptance-source-data.mjs", import.meta.url),
    "utf8",
  );
  const masterDataBlock = source.slice(
    source.indexOf("async function createMissingMasterRecords"),
    source.indexOf("async function advanceLifecycle"),
  );
  assert.match(masterDataBlock, /const \{ unit, unitsByKey, warehouse \}/u);
  assert.match(
    masterDataBlock,
    /return \{[\s\S]*?unit,[\s\S]*?unitsByKey,[\s\S]*?warehouse,/u,
  );
});
