import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { RpcInspection } from "../../web/src/dev-workbench/config/rpcInspection.generated.mjs";
import { MANUAL_ACCEPTANCE_CORE_CONTRACT } from "./manual-acceptance-core-contract.mjs";

import {
  VISUALIZATION_DEMO_RPC_METHODS,
  buildVisualizationDemoPlan,
  ensureVisualizationCoverage,
} from "./visualization-demo-data.mjs";

function sourceReport() {
  const contract = MANUAL_ACCEPTANCE_CORE_CONTRACT;
  const productNames = [
    "云朵抱枕熊",
    "围巾小狐狸",
    "水手小企鹅",
    "蝴蝶结猫咪",
    "铃铛梅花鹿",
  ];
  const materialNames = [
    "短毛绒面料",
    "高弹填充棉",
    "亮面安全眼",
    "涤纶绣花线",
    "双层瓦楞箱",
  ];
  const products = productNames.map((name, offset) => ({
    id: 100 + offset,
    code: `${contract.visiblePrefix}-CP-${offset + 1}`,
    name,
    unitId: 200 + offset,
  }));
  const skus = products.map((product, offset) => ({
    id: 300 + offset,
    code: `${contract.visiblePrefix}-GG-${offset + 1}`,
    name: `${product.name}常规款`,
    productId: product.id,
  }));
  const materials = materialNames.map((name, offset) => ({
    id: 400 + offset,
    supplierId: 2,
    code: `${contract.visiblePrefix}-WL-${offset + 1}`,
    name,
    unitId: 500 + offset,
  }));
  return {
    datasetKey: contract.datasetKey,
    dataVersion: contract.dataVersion,
    runId: contract.runId,
    target: "scenario-demo",
    mode: "apply",
    referenceRecords: {
      customers: [
        { id: 1, code: `${contract.visiblePrefix}-KH-1`, name: "美悦礼品贸易" },
      ],
      suppliers: [
        { id: 2, code: `${contract.visiblePrefix}-GYS-1`, name: "嘉顺纺织面料" },
        { id: 3, code: `${contract.visiblePrefix}-GYS-2`, name: "顺成车缝加工" },
        { id: 4, code: `${contract.visiblePrefix}-GYS-3`, name: "宏达绣花工坊" },
      ],
      products,
      skus,
      materials,
      sourceDrivenFacts: {
        sourceCandidates: {
          productionCandidates: products.map((product, offset) => ({
            item: {
              productId: product.id,
              productSkuId: skus[offset].id,
              unitId: product.unitId,
            },
            bom: { id: 600 + offset, status: "ACTIVE", items: [{}] },
          })),
        },
      },
    },
  };
}

test("visualization plan provides compact risk matrices, daily role tasks, and monthly cost targets", () => {
  const plan = buildVisualizationDemoPlan(sourceReport(), {
    anchorDate: "2026-12-29",
  });
  assert.equal(plan.runId, "VIS-20261229");
  assert.equal(plan.visiblePrefix, "VIS-261229");
  assert.deepEqual(plan.records.periods, ["2026-11", "2026-12"]);
  assert.equal(plan.records.tasks.length, 38);
  assert.equal(
    plan.records.tasks.filter((task) => task.reason).length,
    2,
  );
  assert.equal(plan.records.issues.length, 2);
  assert.deepEqual(plan.records.costPurchaseTerms, { currency: "CNY", unit_price: "3.2" });
  assert.deepEqual(plan.records.invoiceChecks, ["matched", "difference"]);
  assert.equal(plan.records.help, "retired");
  assert.equal(plan.records.salesOrders.length, 5);
  assert.equal(plan.records.purchaseOrders.length, 5);
  assert.equal(plan.records.productionOrders.length, 7);
  assert.deepEqual(
    plan.records.salesOrders.map((item) => item.key),
    ["overdue", "today", "dueSoon", "future", "unscheduled"],
  );
  assert.deepEqual(
    plan.records.purchaseOrders.map((item) => item.key),
    ["overdue", "today", "dueSoonConfirmed", "future", "unscheduled"],
  );
  const routed = plan.records.productionOrders.find((item) => item.routed);
  assert.equal(routed.params.items.length, 5);
  assert(
    routed.params.items.every(
      (item) => item.route_code === "PLUSH_SEW_HAND_V1",
    ),
  );
  assert(routed.params.items.every((item) => item.bom_header_id > 0));
  assert.equal(plan.directDatabaseWrite, false);
  assert.equal(plan.frontendFixture, false);
  assert.match(plan.planDigest, /^[0-9a-f]{64}$/u);
  assert.equal(
    plan.expectedConfirmation,
    `APPLY_VISUALIZATION_DEMO:scenario-demo:VIS-20261229:${plan.planDigest}`,
  );
});

test("purchase headers follow material ownership despite unrelated suppliers and missing references", () => {
  const report = sourceReport();
  const { materials, suppliers } = report.referenceRecords;
  suppliers.unshift({ id: 5, code: "YS10-GYS-4", name: "华新包装" });
  materials[3].supplierId = 5;
  materials.unshift({ id: 998 }, { id: 999, supplierId: 999 });
  const { purchaseOrders } = buildVisualizationDemoPlan(report, { anchorDate: "2026-12-29" }).records;
  assert.deepEqual(purchaseOrders.map(({ params }) => params.supplier_id), [2, 2, 2, 5, 2]);
  for (const { params } of purchaseOrders) {
    const supplier = suppliers.find(({ id }) => id === params.supplier_id);
    assert.deepEqual(params.supplier_snapshot, { code: supplier.code, name: supplier.name });
    for (const line of params.items) {
      assert.equal(materials.find(({ id }) => id === line.material_id).supplierId, params.supplier_id);
    }
  }
  report.referenceRecords.materials = materials.slice(0, 2);
  assert.throws(() => buildVisualizationDemoPlan(report), /supplierId/u);
});

test("visualization plan rejects a stale source dataset identity", () => {
  for (const key of ["dataVersion", "runId"]) {
    const report = sourceReport();
    report[key] = "stale-dataset";
    assert.throws(
      () => buildVisualizationDemoPlan(report),
      /source|dataset|来源/iu,
    );
  }
});

test("visualization writer stays on formal public RPC contracts and excludes retired help mutations", async () => {
  const examples = JSON.parse(
    await readFile(
      new URL(
        "../../server/cmd/public-contracts/testdata/rpc_examples.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  for (const rpc of VISUALIZATION_DEMO_RPC_METHODS) {
    assert.ok(Object.hasOwn(examples, rpc), `${rpc} must exist in rpc_examples`);
    const [domain, method] = rpc.split(".");
    assert.ok(RpcInspection[domain]?.[method], `${rpc} must exist in RpcInspection`);
    assert.doesNotMatch(method, /^help_(?:supplement|feedback)_/u);
  }
  const source = await readFile(
    new URL("./visualization-demo-data.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /\b(?:SELECT|INSERT|UPDATE|DELETE)\s+(?:FROM|INTO|[a-z_])/iu,
  );
  assert.doesNotMatch(source, /web\/src|frontendFixture:\s*true/u);
});

function coverageFixture({ fresh = false, missingPrice = false, noOutput = false } = {}) {
  const plan = buildVisualizationDemoPlan(sourceReport(), {
    anchorDate: "2026-12-29",
  });
  const orders = {
    sales: plan.records.salesOrders.map((spec, idx) => ({
      id: 1001 + idx,
      businessNo: spec.orderNo,
      status: "DRAFT",
    })),
    purchase: plan.records.purchaseOrders.map((spec, idx) => ({
      id: 2001 + idx,
      businessNo: spec.orderNo,
      status: "DRAFT",
    })),
    production: plan.records.productionOrders.map((spec, idx) => ({
      id: 3001 + idx,
      businessNo: spec.orderNo,
      status: spec.expectedStatus,
      routed: spec.routed,
    })),
  };

  const supplierState = new Map([
    [
      3,
      {
        id: 3,
        code: "YS10-GYS-2",
        name: "顺成车缝加工",
        short_name: "顺成",
        supplier_type: "outsourcing",
        is_active: true,
        address: "工业区二路",
        tax_no: "914400000000000003",
        default_payment_term_days: 30,
        default_payment_method: "银行转账",
        default_invoice_required: true,
        default_invoice_category: "VAT_SPECIAL_13",
        note: "车缝合作商",
        process_ids: [],
        primary_contact: { id: 31 },
        contacts: [
          {
            id: 31,
            owner_type: "SUPPLIER",
            owner_id: 3,
            name: "吴主管",
            title: "厂长",
            phone: "13900000031",
            mobile: "13900000031",
            email: "",
            note: "",
            is_primary: true,
            is_active: true,
          },
          {
            id: 32,
            owner_type: "SUPPLIER",
            owner_id: 3,
            name: "旧联络人",
            title: "文员",
            phone: "13900000032",
            mobile: "",
            email: "",
            note: "",
            is_primary: false,
            is_active: false,
          },
        ],
      },
    ],
    [
      4,
      {
        id: 4,
        code: "YS10-GYS-3",
        name: "宏达绣花工坊",
        short_name: "宏达",
        supplier_type: "mixed",
        is_active: true,
        address: "工业区三路",
        tax_no: "914400000000000004",
        default_payment_term_days: 30,
        default_payment_method: "银行转账",
        default_invoice_required: true,
        default_invoice_category: "VAT_SPECIAL_13",
        note: "手工合作商",
        process_ids: [701],
        primary_contact: null,
        contacts: [],
      },
    ],
  ]);
  const taskState = new Map();
  const invoiceState = new Map([
    [501, { revision: 0, items: [] }],
    [502, { revision: 0, items: [] }],
  ]);
  const factState = new Map();
  const costState = new Map();
  const basisHash = "a".repeat(64);
  const releasedDecUnix = Math.floor(Date.parse("2026-12-20T08:00:00Z") / 1000);
  const releasedNovUnix = Math.floor(Date.parse("2026-11-15T08:00:00Z") / 1000);
  const batch = [
    { id: 801, order_no: "TEST-YS-261229V10-SC001", status: "CLOSED", released_at: fresh ? releasedDecUnix : releasedNovUnix },
    { id: 802, order_no: "TEST-YS-261229V10-SC002", status: "RELEASED", released_at: releasedDecUnix },
  ];
  const orderNo = (id) => batch.find((row) => row.id === id)?.order_no ??
    orders.production.find((row) => row.id === id).businessNo;
  let nextId = 9000;

  const call = async (role, rpc, params = {}) => {
    if (rpc.startsWith("purchase.") || rpc.includes("production_cost")) assert.equal(role, "finance");
    if (rpc.startsWith("operational_fact.") || rpc.startsWith("inventory.")) assert.equal(role, "warehouse");
    switch (rpc) {
      case "production_order.list_production_orders":
        return { total: batch.length, production_orders: structuredClone(batch) };
      case "production_order.get_production_cost_basis": {
        const key = `${params.period}:${params.production_order_id}`;
        const saved = costState.get(key) || [];
        const input = params.input || {};
        const completed = !noOutput && params.production_order_id === 802;
        const lineId = completed ? 8101 : params.production_order_id * 10 + 1;
        const lotId = completed ? 9101 : 9201;
        const rowKey = `${lineId}:${lotId}:本厂`;
        return {
          reviews: [
            {
              period: params.period,
              production_order_id: params.production_order_id,
              order_no: orderNo(params.production_order_id),
              revision: saved[0]?.revision ?? 0,
              basis: basisHash,
              opening: "0",
              material: "32",
              outsourced: "0",
              total: completed || input.closing === "80" ? "80" : null,
              finished: completed ? "80" : input.closing ? "0" : null,
              estimated: false,
              problems: [],
              products: [{ quantity: completed ? "10" : "0" }],
              rows: [
                {
                  key: rowKey,
                  issued: "10",
                  returned: "0",
                  price: missingPrice && params.production_order_id === 801 ? null : "3.2",
                },
              ],
            },
          ],
        };
      }
      case "production_order.list_production_cost_reviews": {
        const key = `${params.period}:${params.production_order_id}`;
        return { reviews: costState.get(key) || [] };
      }
      case "production_order.save_production_cost_review": {
        assert.equal(params.expected_revision, 0);
        assert.equal(params.basis, basisHash);
        assert.equal(params.input.closing, params.production_order_id === 802 ? "0" : "80");
        assert.equal(params.period, params.production_order_id === 801 ? "2026-11" : "2026-12");
        const key = `${params.period}:${params.production_order_id}`;
        const completed = !noOutput && params.production_order_id === 802;
        const lineId = completed ? 8101 : params.production_order_id * 10 + 1;
        const lotId = completed ? 9101 : 9201;
        const record = {
          period: params.period,
          production_order_id: params.production_order_id,
          order_no: orderNo(params.production_order_id),
          revision: 1,
          basis: params.basis,
          input: params.input,
          problems: [],
          estimated: false,
          material: "32",
          total: "80",
          finished: completed ? "80" : "0",
          saved_at: releasedDecUnix,
          actor: "财务演示",
          rows: [
            {
              key: `${lineId}:${lotId}:本厂`,
              issued: "10",
              returned: "0",
              price: "3.2",
            },
          ],
        };
        assert.equal(costState.has(key), false, "replay must not save a second revision");
        costState.set(key, [record]);
        return { reviews: [record] };
      }
      case "purchase.list_purchase_receipts":
        return {
          total: 2,
          purchase_receipts: [
            {
              id: 501,
              receipt_no: "TEST-YS-261229V10-PR001",
              status: "POSTED",
              purchase_order_id: 11,
              supplier_id: 2,
              posted_lines: 1,
            },
            {
              id: 502,
              receipt_no: "TEST-YS-261229V10-PR002",
              status: "POSTED",
              purchase_order_id: 12,
              supplier_id: 2,
              posted_lines: 1,
            },
          ],
        };
      case "purchase.get_purchase_invoice_check": {
        const current = invoiceState.get(params.receipt_id);
        const receiptNo =
          params.receipt_id === 501
            ? "TEST-YS-261229V10-PR001"
            : "TEST-YS-261229V10-PR002";
        const diff =
          current.items[0] && current.items[0].unit_price !== "3.2"
            ? ["发票与入库单价不符"]
            : [];
        return {
          receipt_id: params.receipt_id,
          receipt_no: receiptNo,
          supplier_name: "嘉顺纺织面料",
          currency: "CNY",
          revision: current.revision,
          invoice_supplier: current.invoice_supplier || "",
          invoice_currency: current.invoice_currency || "CNY",
          items: current.items,
          differences: [],
          lines: [
            {
              receipt_item_id: params.receipt_id * 10 + 1,
              received: "10",
              receipt_price: "3.2",
              differences: diff,
            },
          ],
        };
      }
      case "purchase.save_purchase_invoice_check": {
        assert.equal(params.expected_revision, 0);
        assert.equal(Object.hasOwn(params, "match_status"), false);
        assert.equal(params.items[0].amount, params.items[0].unit_price === "3.2" ? "32" : "33");
        invoiceState.set(params.receipt_id, {
          revision: params.expected_revision + 1,
          invoice_supplier: params.invoice_supplier,
          invoice_currency: params.invoice_currency,
          items: params.items,
        });
        return {};
      }
      case "masterdata.list_suppliers":
        return {
          total: 2,
          suppliers: [...supplierState.values()].map((s) => ({
            id: s.id,
            code: s.code,
            name: s.name,
            supplier_type: s.supplier_type,
            is_active: s.is_active,
          })),
        };
      case "masterdata.list_processes":
        return {
          total: 2,
          processes: [
            { id: 701, is_active: true, outsourcing_enabled: true },
            { id: 702, is_active: true, outsourcing_enabled: true },
          ],
        };
      case "masterdata.get_supplier": {
        const s = supplierState.get(params.id);
        return { supplier: structuredClone(s) };
      }
      case "masterdata.list_contacts_by_owner": {
        const s = supplierState.get(params.owner_id);
        return {
          total: s.contacts.length,
          contacts: structuredClone(s.contacts),
        };
      }
      case "masterdata.save_supplier_with_contacts": {
        const s = supplierState.get(params.id);
        assert.equal(
          params.contacts.length,
          1,
          "inactive contacts must not be re-enabled during save",
        );
        s.process_ids = [...params.process_ids];
        return { supplier: structuredClone(s) };
      }
      case "workflow.list_tasks": {
        const rows = [...taskState.values()];
        return { total: rows.length, tasks: structuredClone(rows) };
      }
      case "workflow.create_task": {
        assert.equal(role, "admin");
        assert.ok(Number.isSafeInteger(params.due_at) && params.due_at > 0 && params.due_at < 1e10);
        const created = {
          id: (nextId += 1),
          version: 1,
          assignee_id: null,
          blocked_reason: null,
          ...params,
        };
        taskState.set(params.task_code, created);
        return { task: structuredClone(created) };
      }
      case "workflow.block_task_action": {
        const found = [...taskState.values()].find((t) => t.id === params.task_id);
        assert.equal(role, found.owner_role_key);
        assert.equal(params.action_key, "block");
        assert.equal(params.expected_version, found.version);
        found.task_status_key = "blocked";
        found.blocked_reason = params.reason;
        found.version += 1;
        return { task: structuredClone(found) };
      }
      case "production_order.get_production_order": {
        const match = orders.production.find(
          (o) => o.id === params.production_order_id,
        );
        return {
          production_order: {
            id: match.id,
            order_no: match.businessNo,
            status: "RELEASED",
            released_at: releasedDecUnix,
          },
          material_requirements_state: "READY",
          production_material_requirements: [
            {
              id: match.id * 10 + 1,
              production_order_id: match.id,
              production_order_item_id: match.id * 100 + 1,
              material_id: 400,
              unit_id: 500,
              planned_quantity: "10",
              remaining_quantity: "10",
            },
          ],
        };
      }
      case "operational_fact.list_production_facts": {
        const rows = params.keyword
          ? [...factState.values()].filter((f) => f.fact_no === params.keyword)
          : [...factState.values()];
        return { total: rows.length, production_facts: structuredClone(rows) };
      }
      case "inventory.list_inventory_balances": {
        const inventory_balances = [
          { lot_status: "FROZEN" }, { pending_inspection_quantity: "1" },
          { warehouse_id: 0 }, { unit_id: 501 }, { available_quantity: "9" },
          { issuable_quantity: "9" }, { lot_id: null }, { lot_id: 9201 },
        ].map((override, index) => ({
          id: index + 1, subject_type: "MATERIAL", subject_id: 400, unit_id: 500,
          warehouse_id: 61, lot_id: 8000 + index, lot_status: "ACTIVE",
          pending_inspection_quantity: "0", available_quantity: "500", issuable_quantity: "500",
          ...override,
        }));
        return { total: inventory_balances.length, inventory_balances };
      }
      case "operational_fact.create_production_material_issue_from_order": {
        assert.equal(params.lot_id, 9201);
        assert.equal(params.warehouse_id, 61);
        const created = {
          id: (nextId += 1),
          version: 1,
          status: "DRAFT",
          fact_no: params.fact_no,
          idempotency_key: params.idempotency_key,
          occurred_at: params.occurred_at,
          note: params.note,
          fact_type: "MATERIAL_ISSUE",
          subject_type: "MATERIAL",
          subject_id: 400,
          unit_id: 500,
          warehouse_id: params.warehouse_id,
          lot_id: params.lot_id,
          quantity: params.quantity,
          source_type: "PRODUCTION_ORDER",
          source_id: params.production_order_id,
          source_line_id: params.production_order_material_requirement_id,
          posted_at: null,
        };
        factState.set(created.fact_no, created);
        return { production_fact: structuredClone(created) };
      }
      case "operational_fact.post_production_fact": {
        const found = [...factState.values()].find((f) => f.id === params.id);
        found.status = "POSTED";
        found.version += 1;
        found.posted_at = releasedDecUnix;
        return { production_fact: structuredClone(found) };
      }
      default:
        throw new Error(`unexpected RPC ${rpc}`);
    }
  };

  return { plan, orders, call, costState, factState, taskState };
}

function assertCurrentCosts(reviews) {
  assert.deepEqual(reviews.slice(1).map(({ period, production_order_id, revision, finished, closing }) =>
    [period, production_order_id, revision, finished, closing]), [
    ["2026-12", 802, 1, "80", "0"],
    ["2026-12", 3001, 1, "0", "80"],
    ["2026-12", 3002, 0, undefined, undefined],
  ]);
}

test("visualization skips an existing batch review without changing its input", async () => {
  const { plan, orders, call, costState } = coverageFixture({ fresh: true });
  const prior = { production_order_id: 801, order_no: "TEST-YS-261229V10-SC001",
    period: "2026-12", basis: "a".repeat(64), revision: 1, input: { labor_source: "车间计件工资核对表" } };
  costState.set("2026-12:801", [prior]);
  const result = await ensureVisualizationCoverage(plan, orders, call);
  assertCurrentCosts(result.reviews);
  assert.deepEqual(costState.get("2026-12:801"), [prior]);
});

test("fresh December rebuild skips only November and replays both saved costs without consuming the manual slot", async () => {
  const { plan, orders, call, costState, factState } = coverageFixture({ fresh: true });
  const first = await ensureVisualizationCoverage(plan, orders, call);
  const skipped = first.reviews[0];
  assert.equal(skipped.period, "2026-11");
  assert.equal(skipped.status, "skipped_no_prior_month_release");
  assert.equal(skipped.revision, 0);
  assert.equal(skipped.orderNo, null);
  assert.match(skipped.reason, /上月/u);
  assertCurrentCosts(first.reviews);
  const replayed = await ensureVisualizationCoverage(plan, orders, call);
  assert.deepEqual(replayed.reviews, first.reviews);
  assert.deepEqual([...costState.keys()].sort(), ["2026-12:3001", "2026-12:802"]);
  assert.equal(factState.size, 2);
});

async function postedUnpricedFixture() {
  const { plan, orders, call, factState, costState } = coverageFixture({ fresh: true });
  await assert.rejects(ensureVisualizationCoverage(plan, orders, (role, rpc, params) => {
    if (rpc === "production_order.list_production_cost_reviews") throw new Error("stop after issue");
    return call(role, rpc, params);
  }), /stop after issue/u);
  assert.deepEqual([...factState.values()].map((row) => row.status), ["POSTED", "POSTED"]);
  const posted = structuredClone([...factState.values()]);
  const prices = new Map();
  const purchaseNo = (id) => `TEST-YS-261229V10-PR${1000 + id}`;
  const read = async (role, rpc, params) => {
    assert.ok(VISUALIZATION_DEMO_RPC_METHODS.includes(rpc), rpc);
    if (rpc === "purchase.list_purchase_receipts" && params.lot_id) {
      const id = params.lot_id === 9201 ? 10 : 11;
      return { total: 1, purchase_receipts: [{
        id: id + 366, status: "POSTED", posted_at: plan.records.issues[0].occurred_at,
        receipt_no: `TEST-YS-261229V10-PR0${id}`, supplier_id: 2,
        purchase_order_id: id, purchase_order_no: purchaseNo(id),
        items: [{ posted: true, material_id: 400, unit_id: 500, quantity: "500",
          lot_id: params.lot_id, lot_no: `PR-${id + 366}-LINE-1`, purchase_order_item_id: id + 100,
          price_confirmed_later: false, unit_price: null, amount: null }],
      }] };
    }
    if (rpc.startsWith("purchase_order.")) {
      assert.equal(role, "purchase");
      const id = params.id ?? params.purchase_order_id;
      const header = {
        id, supplier_id: 2, purchase_order_no: purchaseNo(id), currency: "CNY",
        lifecycle_status: id === 10 ? "closed" : "approved", version: 3,
        expected_arrival_date: 1794009600, supplier_confirmed_arrival_date: null,
      };
      if (rpc === "purchase_order.get_purchase_order") return { purchase_order: header };
      if (rpc === "purchase_order.list_purchase_order_items") {
        return { total: 1, purchase_order_items: [{
          purchase_order_id: id, id: id + 100, material_id: 400, unit_id: 500, purchased_quantity: "500",
          expected_arrival_date: 1794096000, unit_price: null, amount: null, line_status: id === 10 ? "closed" : "open",
        }] };
      }
      assert.equal(rpc, "purchase_order.complete_purchase_order_terms");
      assert.deepEqual(params, {
        id, expected_version: 3, idempotency_key: `VIS-20261229:cost-terms:${id}`,
        expected_arrival_date: 1794009600, supplier_confirmed_arrival_date: null,
        items: [{ id: id + 100, expected_arrival_date: 1794096000, unit_price: "3.2" }],
      });
      assert.ok(!prices.has(id));
      prices.set(id, params.items[0].unit_price);
      return { purchase_order: { ...header, version: 4 } };
    }
    if (rpc === "production_order.save_production_cost_review") {
      assert.ok(prices.has(params.production_order_id === 802 ? 11 : 10));
      assert.ok(Object.values(params.input.materials).every((row) => row.price === "" && !row.estimate));
    } else {
      assert.match(rpc, /\.(?:get|list)_/u, "posted stock and existing tasks must be reused");
    }
    const result = await call(role, rpc, params);
    if (rpc === "production_order.get_production_cost_basis" && params.production_order_id !== 801) {
      const id = params.production_order_id === 802 ? 11 : 10;
      const review = result.reviews[0];
      if (!prices.has(id)) {
        review.basis = "b".repeat(64);
        Object.assign(review.rows[0], { lot: `PR-${id + 366}-LINE-1`, price: null });
        if (params.input.materials) {
          const trial = params.input.materials[review.rows[0].key];
          assert.equal(trial.estimate, true);
          assert.equal(trial.price, "3.2");
          review.estimated = true;
        }
      } else if (!params.input.materials) {
        review.rows[0].price_source = "CNY 入库原价";
      }
    }
    return result;
  };
  return { plan, orders, read, posted, prices, factState, costState };
}

test("posted issues and finished lots receive formal terms once, then all writes replay as reads", async () => {
  const { plan, orders, read, posted, prices, factState, costState } = await postedUnpricedFixture();
  const first = await ensureVisualizationCoverage(plan, orders, read);
  assert.deepEqual(first.pricedOrders, ["TEST-YS-261229V10-PR1010", "TEST-YS-261229V10-PR1011"]);
  assertCurrentCosts(first.reviews);
  assert.ok(first.reviews.filter((row) => row.revision).every((row) => row.estimated === false));
  const replay = await ensureVisualizationCoverage(plan, orders, async (role, rpc, params) => {
    assert.match(rpc, /\.(?:get|list)_/u);
    return read(role, rpc, params);
  });
  assert.deepEqual(replay.reviews, first.reviews);
  assert.deepEqual(replay.pricedOrders, []);
  assert.equal(prices.size, 2);
  assert.equal(costState.size, 2);
  assert.deepEqual([...factState.values()], posted);
});

test("lost terms response resumes from the confirmed price instead of repeating the purchase mutation", async () => {
  const { plan, orders, read, prices, costState } = await postedUnpricedFixture();
  await assert.rejects(ensureVisualizationCoverage(plan, orders, async (role, rpc, params) => {
    const result = await read(role, rpc, params);
    if (rpc === "purchase_order.complete_purchase_order_terms") throw new Error("lost reply");
    return result;
  }), /lost reply/u);
  assert.equal(costState.size, 0);
  assert.deepEqual([...prices.keys()], [10]);
  const resumed = await ensureVisualizationCoverage(plan, orders, read);
  assertCurrentCosts(resumed.reviews);
  assert.deepEqual(resumed.pricedOrders, ["TEST-YS-261229V10-PR1011"]);
});

test("foreign currency, ambiguous lots and previously priced orders cannot receive demo terms", async () => {
  for (const conflict of ["currency", "duplicate", "priced"]) {
    const { plan, orders, read, prices, costState } = await postedUnpricedFixture();
    await assert.rejects(ensureVisualizationCoverage(plan, orders, async (role, rpc, params) => {
      const result = await read(role, rpc, params);
      if (conflict === "currency" && result.purchase_order) result.purchase_order.currency = "USD";
      if (conflict === "duplicate" && params.lot_id && result.purchase_receipts) {
        result.purchase_receipts.push(structuredClone(result.purchase_receipts[0]));
        result.total++;
      }
      if (conflict === "priced" && result.purchase_order_items) result.purchase_order_items[0].unit_price = "4";
      return result;
    }), /入库价/u);
    assert.equal(prices.size, 0);
    assert.equal(costState.size, 0);
  }
});

test("a prior release without cost evidence and a month without finished output both fail", async () => {
  for (const [options, error, expectedKeys] of [
    [{ missingPrice: true }, /2026-11.*已有下达工单/u, ["2026-12:3001", "2026-12:802"]],
    [{ fresh: true, noOutput: true }, /2026-12.*完工结转/u, ["2026-12:3001"]],
  ]) {
    const { plan, orders, call, costState } = coverageFixture(options);
    await assert.rejects(ensureVisualizationCoverage(plan, orders, call), error);
    assert.deepEqual([...costState.keys()], expectedKeys);
  }
});

test("ensureVisualizationCoverage reconciles capabilities, role tasks, invoice checks, material issues, and cost reviews idempotently", async () => {
  const { plan, orders, call, costState, factState, taskState } = coverageFixture();
  const first = await ensureVisualizationCoverage(plan, orders, call);
  assert.equal(first.suppliers.length, 2);
  assert.equal(first.suppliers[0].action, "save");
  assert.equal(first.suppliers[1].action, "reuse");
  assert.equal(first.tasks.length, 38);
  assert.equal(
    first.tasks.filter((t) => t.task_status_key === "blocked").length,
    2,
  );
  assert.equal(first.invoices.length, 2);
  assert.equal(first.issues.length, 2);
  assert.equal(first.reviews[0].period, "2026-11");
  assert.equal(first.reviews[0].revision, 1);
  assert.equal(first.reviews[0].production_order_id, 801);
  assertCurrentCosts(first.reviews);
  assert.equal(costState.size, 3);
  assert.equal(first.help, "retired");

  const replayed = await ensureVisualizationCoverage(plan, orders, call);
  assert.equal(replayed.suppliers[0].action, "reuse");
  assert.deepEqual(replayed.reviews, first.reviews);
  assert.equal(taskState.size, 38);
  assert.equal(factState.size, 2);
});
