import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  buildManualAcceptanceDailyTaskBoard,
  reconcileManualAcceptanceDailyTaskBoard,
} from "./manual-acceptance-task-board-data.mjs";

const identity = {
  target: "scenario-demo",
  backendURL: "http://127.0.0.1:8300",
  databaseName: "plush_erp",
  datasetKey: "yoyoosun-manual-acceptance",
  dataVersion: "2026.12.29-v10",
  runId: "20261229-V10",
};

function input() {
  const roles = [
    "admin",
    "boss",
    "engineering",
    "sales",
    "purchase",
    "pmc",
    "production",
    "warehouse",
    "quality",
    "finance",
  ];
  const actorIDs = Object.fromEntries(roles.map((role, i) => [role, i + 1]));
  const plan = {
    ...identity,
    batchRunId: identity.runId,
    tasks: roles
      .filter((role) => role !== "admin")
      .map((role) => ({
        roleKey: role,
        targetStatus: "ready",
        assignmentMode: "owner_pool",
        createParams: {
          task_code: `OLD-${role}-01`,
          task_name: "核对样例",
          task_group: "trial",
          owner_pool_key: role,
          required_capability_key: "workflow.task.complete",
        },
      })),
  };
  const sourceReport = {
    ...identity,
    simulatedOnly: true,
    realCustomerImport: false,
    prefix: "YS10",
    anchorDate: "2026-12-29",
    productImages: {
      records: Array.from({ length: 6 }, (_, i) => ({
        productId: i + 1,
        styleKey: `style-${i}`,
        productCode: `YS10-CP-${i + 1}`,
        attachmentId: i + 20,
      })),
    },
    referenceRecords: {
      salesOrders: Array.from({ length: 6 }, (_, i) => ({
        id: i + 10,
        orderNo: `YS10-XD-00${i + 1}`,
        items: [{ productId: i + 1 }],
      })),
      outsourcingOrders: Array.from({ length: 6 }, (_, i) => ({
        id: i + 40,
        orderNo: `YS10-WW-00${i + 1}`,
        items: [{ subjectId: i + 1, subjectType: "PRODUCT" }],
      })),
    },
  };
  return { plan, sourceReport, actorIDs };
}

test("daily samples distribute real product sources and allowed statuses without granting the boss a new action", () => {
  const args = input();
  const nowSec = Date.UTC(2026, 11, 1, 9) / 1000;
  const { tasks } = buildManualAcceptanceDailyTaskBoard({ ...args, nowSec });
  assert.equal(tasks.length, 240);
  assert.ok(
    tasks.every(
      (task) => task.due_at > nowSec && task.source.productIDs.length > 0,
    ),
  );
  assert.ok(!tasks.some((task) => task.role === "boss"));
  const engineering = tasks.filter((task) => task.role === "engineering");
  assert.equal(engineering.length, 30);
  assert.ok(engineering.every((task) => task.type === "sales_order"));
  assert.equal(new Set(engineering.map((task) => task.source.id)).size, 6);
  assert.ok(!engineering.some((task) => task.status === "rejected"));
  assert.equal(
    tasks.filter(
      (task) => task.role === "quality" && task.status === "rejected",
    ).length,
    3,
  );
  assert.throws(
    () =>
      buildManualAcceptanceDailyTaskBoard({
        ...args,
        sourceReport: { ...args.sourceReport, databaseName: "wrong" },
      }),
    /databaseName differs/u,
  );
  delete args.sourceReport.productImages.records[0].attachmentId;
  assert.throws(() => buildManualAcceptanceDailyTaskBoard(args), /no verified primary image/u);
});

test("a removed source image prevents all task writes before creation", async () => {
  const args = input();
  const first = args.sourceReport.productImages.records[0];
  await assert.rejects(
    reconcileManualAcceptanceDailyTaskBoard({
      ...args,
      apply: true,
      call: async (actor, domain, method, { product_ids }) => {
        assert.deepEqual([actor, domain, method], ["admin", "attachment", "list_product_image_references"]);
        return {
          images: product_ids.map((id) => ({
            product_id: id,
            image_attachment_id: id === first.productId ? null : args.sourceReport.productImages.records.find((item) => item.productId === id).attachmentId,
          })),
        };
      },
    }),
    /primary image changed before task creation/u,
  );
});

test("a fresh round creates a separate role or dual-role group per account", () => {
  const args = input();
  const round = {
    id: "20261127-A",
    anchorUnix: Date.parse("2026-11-27T00:00:00+08:00") / 1000,
    accounts: [
      { account: "purchase", roles: ["purchase"] },
      { account: "finance_purchase", roles: ["finance", "purchase"] },
    ],
  };
  const fresh = buildManualAcceptanceDailyTaskBoard({ ...args, round, nowSec: 1 }).tasks;
  assert.equal(fresh.length, 60);
  assert.ok(fresh.every((task) => task.assigned && task.idempotency_key.includes(round.id)));
  assert.ok(fresh.every((task) => task.due_at > round.anchorUnix));
  assert.equal(new Set(fresh.map((task) => task.idempotency_key)).size, 60);
  const dual = fresh.filter((task) => task.account === "finance_purchase");
  assert.equal(dual.length, 30);
  assert.deepEqual(new Set(dual.map((task) => task.role)), new Set(["finance", "purchase"]));
  assert.ok(dual.filter((task) => task.status === "rejected").every((task) => task.role === "finance"));
});

test("a dual-role account finds its existing tasks through both owner roles", async () => {
  const args = input();
  const account = "finance_purchase";
  args.actorIDs[account] = 100;
  const bytes = Buffer.from("product image fixture");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const images = args.sourceReport.productImages.records;
  for (const image of images) image.sha256 = sha256;
  const round = {
    id: "20261127-A",
    anchorUnix: Date.parse("2026-11-27T00:00:00+08:00") / 1000,
    accounts: [{ account, roles: ["finance", "purchase"] }],
  };
  const { tasks } = buildManualAcceptanceDailyTaskBoard({ ...args, round });
  const queriedRoles = [];
  const result = await reconcileManualAcceptanceDailyTaskBoard({
    ...args,
    round,
    call: async (actor, domain, method, params) => {
      if (method === "list_product_image_references") {
        return { images: images.map((image) => ({ product_id: image.productId, image_attachment_id: image.attachmentId })) };
      }
      if (method === "download_attachment") {
        const image = images.find((candidate) => candidate.attachmentId === params.id);
        return { attachment: {
          id: image.attachmentId, owner_id: image.productId, owner_type: "product", attachment_type: "product_image",
          slot_key: "primary", content_base64: bytes.toString("base64"),
        } };
      }
      assert.deepEqual([actor, domain, method], [account, "workflow", "list_tasks"]);
      queriedRoles.push(params.owner_role_key);
      const existing = tasks.filter((task) => task.role === params.owner_role_key).map((task) => ({
        task_code: `FOLLOWUP-${createHash("sha256").update(`${args.actorIDs.admin}:${task.idempotency_key}`).digest("hex").slice(0, 40)}`,
        task_name: task.task_name, owner_role_key: task.role, source_type: task.type,
        source_id: task.source.id, source_no: task.source.orderNo, assignee_id: args.actorIDs[account],
        created_by: args.actorIDs.admin, task_group: "business_followup", due_at: task.due_at,
        payload: { description: `核对 ${task.source.orderNo} 的产品图、款号和单据明细，记录「${task.task_name}」的结论与待补资料。` },
      }));
      return { tasks: existing, total: existing.length };
    },
  });
  assert.deepEqual(queriedRoles, ["finance", "purchase"]);
  assert.equal(result.planned, 30);
  assert.equal(result.create, 0);
});

test("a partially applied round can resume after its planned deadlines without rewriting completed tasks", async () => {
  const args = input();
  const role = "sales";
  const round = { id: "20261127-LATE", anchorUnix: Date.UTC(2026, 10, 27) / 1000, accounts: [{ account: role, roles: [role] }] };
  const nowSec = Date.UTC(2027, 0, 20) / 1000;
  const bytes = Buffer.from("test product image");
  const images = args.sourceReport.productImages.records;
  for (const image of images) image.sha256 = createHash("sha256").update(bytes).digest("hex");
  const { tasks } = buildManualAcceptanceDailyTaskBoard({ ...args, round });
  assert.ok(tasks.every((task) => task.due_at < nowSec));
  const existing = new Map();
  const toTask = (task, id, due = task.due_at) => ({
    id,
    version: task.status === "ready" ? 1 : 2,
    task_code: `FOLLOWUP-${createHash("sha256").update(`${args.actorIDs.admin}:${task.idempotency_key}`).digest("hex").slice(0, 40)}`,
    task_group: "business_followup",
    task_no: `TASK-${id}`,
    task_name: task.task_name,
    due_at: due,
    created_by: args.actorIDs.admin,
    owner_role_key: role,
    assignee_id: args.actorIDs[role],
    source_type: task.type,
    source_id: task.source.id,
    source_no: task.source.orderNo,
    task_status_key: task.status,
    payload: { description: `核对 ${task.source.orderNo} 的产品图、款号和单据明细，记录「${task.task_name}」的结论与待补资料。` },
    display_context: { items: task.source.productIDs.map((id) => ({
      kind: "product", product_id: id, image_attachment_id: images.find((image) => image.productId === id).attachmentId,
    })) },
  });
  for (const [index, task] of tasks.slice(1).entries()) existing.set(index + 2, toTask(task, index + 2));
  const writes = [];
  const call = async (_actor, _domain, method, params) => {
    const image = images.find((item) => item.attachmentId === params.id);
    switch (method) {
      case "list_product_image_references":
        return { images: images.map((row) => ({ product_id: row.productId, image_attachment_id: row.attachmentId })) };
      case "download_attachment":
        return { attachment: {
          id: image.attachmentId, owner_id: image.productId, owner_type: "product", attachment_type: "product_image",
          slot_key: "primary", content_base64: bytes.toString("base64"),
        } };
      case "list_tasks":
        return { tasks: [...existing.values()], total: existing.size };
      case "get_task_create_options":
        return { source_no: tasks[0].source.orderNo, can_create: true, roles: [{ role_key: role, assignees: [{ admin_id: args.actorIDs[role] }] }] };
      case "get_task":
        return { task: existing.get(params.task_id) };
      case "list_task_events":
        return { items: [{ to_status_key: existing.get(params.task_id).task_status_key }] };
      case "create_followup_task":
        writes.push(params);
        assert.ok(params.due_at > nowSec);
        assert.equal(params.idempotency_key, tasks[0].idempotency_key);
        existing.set(1, toTask(tasks[0], 1, params.due_at));
        return { task: existing.get(1) };
      default:
        assert.fail(`unexpected ${method}`);
    }
  };
  const dryRun = await reconcileManualAcceptanceDailyTaskBoard({ ...args, round, nowSec, call });
  assert.equal(dryRun.create, 1);
  assert.equal(writes.length, 0);
  const result = await reconcileManualAcceptanceDailyTaskBoard({ ...args, round, nowSec, call, apply: true, expectedBinding: dryRun.binding });
  const replay = await reconcileManualAcceptanceDailyTaskBoard({ ...args, round, nowSec: nowSec + 3 * 86400, call, apply: true, expectedBinding: dryRun.binding });
  assert.equal(writes.length, 1);
  assert.equal(replay.create, 0);
  assert.deepEqual(replay.samples, result.samples);
  assert.equal(existing.get(30).due_at, tasks[29].due_at);
  assert.equal(existing.get(30).task_status_key, "done");
});

test("a missing product image in a new task prevents every old-task retirement", async () => {
  const args = input();
  const { actorIDs } = args;
  const calls = [];
  const old = {
    id: 90,
    version: 1,
    task_code: "OLD-engineering-01",
    task_name: "核对样例",
    task_group: "trial",
    owner_role_key: "engineering",
    owner_pool_key: "engineering",
    required_capability_key: "workflow.task.complete",
    task_status_key: "ready",
  };
  let created;
  const call = async (role, domain, method, params) => {
    calls.push(method);
    if (method === "list_product_image_references") {
      return {
        images: args.sourceReport.productImages.records.map((item) => ({
          product_id: item.productId, image_attachment_id: item.attachmentId,
        })),
      };
    }
    if (method === "list_tasks") {
      const tasks = role === "engineering" && params.keyword ? [old] : [];
      return { tasks, total: tasks.length };
    }
    if (method === "get_task_create_options") {
      return {
        source_no: [
          ...args.sourceReport.referenceRecords.salesOrders,
          ...args.sourceReport.referenceRecords.outsourcingOrders,
        ].find((row) => row.id === params.source_id).orderNo,
        can_create: true,
        roles: Object.entries(actorIDs).map(([role_key, admin_id]) => ({
          role_key,
          assignees: [{ admin_id }],
        })),
      };
    }
    if (method === "create_followup_task") {
      created = {
        id: 91,
        version: 1,
        task_code:
          "FOLLOWUP-" +
          createHash("sha256")
            .update(`${actorIDs.admin}:${params.idempotency_key}`)
            .digest("hex")
            .slice(0, 40),
        task_name: params.task_name,
        task_group: "business_followup",
        owner_role_key: params.owner_role_key,
        created_by: actorIDs.admin,
        payload: { description: params.description },
        source_type: params.source_type,
        source_id: params.source_id,
        source_no: "YS10-XD-001",
        task_status_key: "ready",
      };
      return { task: created };
    }
    if (method === "get_task") return { task: created };
    throw new Error(`unexpected call ${method}`);
  };
  await assert.rejects(
    () =>
      reconcileManualAcceptanceDailyTaskBoard({ ...args, call, apply: true }),
    /has no product source/u,
  );
  assert.equal(
    calls.filter((method) => method === "create_followup_task").length,
    1,
  );
  assert.ok(
    !calls.some((method) =>
      /(?:resume|complete|reject)_task_action/u.test(method),
    ),
  );
});
