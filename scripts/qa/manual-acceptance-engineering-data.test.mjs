import test from "node:test";
import assert from "node:assert/strict";
import { prepareManualAcceptanceEngineering } from "./manual-acceptance-engineering-data.mjs";

function fixture({
  complete = false,
  requestStatus = "PREVIEW",
  missingBOM = false,
} = {}) {
  const calls = [];
  const line = {
    id: 11,
    product_id: 1,
    product_sku_id: 2,
    line_status: "OPEN",
    bom_id: complete ? 3 : null,
  };
  const order = {
    id: 4,
    order_no: "YS10-XD-003",
    lifecycle_status: "ACTIVE",
    version: 1,
  };
  let bom = {
    id: 3,
    product_id: 1,
    version: "YS10-BOM-001-2",
    status: "ACTIVE",
    edit_version: 123,
    items: [{ material_id: 9, unit_id: 8, quantity: "0.2", loss_rate: "0" }],
  };
  let request = {
    id: 5,
    sales_order_id: 4,
    version: 1,
    status: requestStatus,
    issues: [],
    items: [{}],
    source_order_version: 1,
    source_hash: "a".repeat(64),
  };
  const plan = {
    prefix: "YS10",
    productionCandidates: [{ salesOrder: { id: 4, orderNo: order.order_no } }],
  };
  const sourceReport = {
    referenceRecords: {
      products: [{ id: 1, code: "YS10-CP-001" }],
      materials: [{ id: 9, unitId: 8 }],
      bomVersions: missingBOM
        ? []
        : [{ id: 3, productId: 1, version: bom.version, status: "ACTIVE" }],
    },
  };
  let rejected;
  const prices = new Map();
  const rpc = async (call) => {
    calls.push(call);
    const { method, params } = call;
    if (method === "list_engineering_material_requests") return { items: rejected ? [rejected] : [] };
    if (method === "boss_review_engineering_material_request" && params.action === "REJECT") {
      assert.equal(call.actor, "boss");
      rejected = { ...request, status: "REJECTED", rejected_by: 71 };
      request = { ...rejected, id: request.id + 1 };
      return rejected;
    }
    if (method === "get_engineering_material_request" && params.request_id) return rejected;
    if (method === "get_purchase_order") return { purchase_order: { id: params.id, purchase_order_no: "PO-MR-" + params.id,
      lifecycle_status: "approved", version: 1, purchase_date: Date.parse("2026-12-29T00:00:00Z") / 1000 } };
    if (method === "list_purchase_order_items") return { total: 1, purchase_order_items: [{
      id: params.purchase_order_id + 10, purchase_order_id: params.purchase_order_id, ...prices.get(params.purchase_order_id),
    }] };
    if (method === "complete_purchase_order_terms") {
      assert.equal(call.actor, "purchase");
      assert.equal(params.expected_version, 1);
      assert.equal(params.expected_arrival_date, "2027-01-05");
      assert.equal(params.supplier_confirmed_arrival_date, params.expected_arrival_date);
      assert.ok(params.items.every((line) => line.expected_arrival_date === params.expected_arrival_date));
      prices.set(params.id, { ...params.items[0], amount: params.items[0].unit_price });
      return {};
    }
    if (method === "get_sales_order")
      return structuredClone({ sales_order: order });
    if (method === "list_sales_order_items")
      return structuredClone({ total: 1, sales_order_items: [line] });
    if (method === "get_bom_version") return { bom_version: bom };
    if (method === "list_bom_versions") return { total: 0, bom_versions: [] };
    if (method === "save_bom_with_items") {
      bom = { ...bom, ...params, version: "V1", status: "DRAFT" };
      return { bom_version: bom };
    }
    if (method === "activate_bom_version") {
      bom.status = "ACTIVE";
      return { bom_version: bom };
    }
    if (method === "save_sales_order_engineering") {
      assert.equal(params.expected_version, order.version);
      assert.equal(params.complete, true);
      Object.assign(line, params.items[0]);
      request.status = "SUBMITTED";
      order.version += 1;
      return {};
    }
    if (method === "get_engineering_material_request")
      return structuredClone(request);
    const statusByMethod = {
      submit_engineering_material_request: "SUBMITTED",
      boss_review_engineering_material_request: "BOSS_APPROVED",
      finance_review_engineering_material_request: "APPROVED",
    };
    if (statusByMethod[method]) {
      request = {
        ...request,
        status: statusByMethod[method],
        purchase_orders: [1, 2, 3, 4, 5].map((id) => ({ id, purchase_order_no: "PO-MR-" + id })),
        version: request.version + 1,
      };
      return structuredClone(request);
    }
    throw new Error(`unexpected ${method}`);
  };
  return { plan, sourceReport, rpc, calls };
}

test("engineering preparation completes engineering before role-owned material approvals and reuses the result", async () => {
  const f = fixture();
  const result = await prepareManualAcceptanceEngineering(f);
  assert.equal(result.materialRequests[0].completedLineCount, 1);
  assert.deepEqual(
    f.calls
      .filter((x) => x.method === "save_sales_order_engineering")
      .map((x) => [x.actor, x.params.complete]),
    [
      ["engineering", true],
    ],
  );
  assert.deepEqual(
    f.calls
      .filter((x) =>
        /^(submit|boss_review|finance_review)_engineering/.test(x.method),
      )
      .map((x) => x.actor),
    ["boss", "finance"],
  );
  f.calls.length = 0;
  await prepareManualAcceptanceEngineering({ ...f, apply: false });
  assert.equal(
    f.calls.some((x) => /save|upload|review|submit|activate/.test(x.method)),
    false,
  );
});

test("each uncovered ordered product gets its own engineering BOM without modifying another product", async () => {
  const f = fixture({ missingBOM: true });
  const result = await prepareManualAcceptanceEngineering(f);
  assert.equal(result.supplementalBOMs[0].productId, 1);
  assert.equal(
    f.calls.find((x) => x.method === "save_bom_with_items").params.version,
    undefined,
  );
});

test("an unapproved read-only run cannot complete engineering", async () => {
  const f = fixture();
  await assert.rejects(prepareManualAcceptanceEngineering({ ...f, apply: false }), /engineering is not complete/);
  assert.equal(f.calls.some((x) => /save|upload|review|submit|activate/.test(x.method)), false);
});

test("pressure preparation completes engineering and stops before material review", async () => {
  const f = fixture();
  const result = await prepareManualAcceptanceEngineering({ ...f, materialMode: "preview" });
  assert.equal(result.materialRequests[0].status, "SUBMITTED");
  assert.equal(result.materialRequests[0].completedLineCount, 1);
  assert.equal(f.calls.filter((call) => /submit_|review_/u.test(call.method)).length, 0);
  await assert.rejects(prepareManualAcceptanceEngineering({ ...f, materialMode: "skip" }), /unsupported/u);
});

test("engineering rejection survives resubmission and four of five approved orders get prices", async () => {
  const f = fixture();
  const result = await prepareManualAcceptanceEngineering({ ...f, reviewSamples: true });
  assert.deepEqual(result.rejected, [5]);
  assert.equal(result.materialRequests[0].id, 6);
  assert.deepEqual(result.terms.map((row) => row.priced), [true, true, true, true, false]);
  f.calls.length = 0;
  assert.deepEqual(await prepareManualAcceptanceEngineering({ ...f, reviewSamples: true, apply: false }), result);
  assert.ok(f.calls.every(({ method }) => /^(get|list)_/u.test(method)));
});
