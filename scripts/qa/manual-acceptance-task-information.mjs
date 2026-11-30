import assert from "node:assert/strict";
import { manualAcceptanceLocalBusinessAccounts } from "./manual-acceptance-account-identities.mjs";

export function manualAcceptanceTaskInformationRoutes(taskID, role) {
  assert.ok(Number.isSafeInteger(taskID) && taskID > 0);
  return {
    desktop: `/erp/task-board?mode=all&task_id=${taskID}`,
    mobile: `/m/${role}/tasks?link_task=${taskID}`,
  };
}

async function readSample({ account, candidate, call, download, images }) {
  const read = (method, params) => call(account.account, "workflow", method, params);
  const params = { task_id: candidate.id };
  const { task } = await read("get_task", params);
  assert.equal(task.id, candidate.id);
  assert.equal(task.task_code, candidate.taskCode);
  assert.ok(task.task_no && task.source_id > 0 && task.source_no);
  assert.ok(account.roles.includes(task.owner_role_key));
  if (candidate.assigneeID) assert.equal(task.assignee_id, candidate.assigneeID);
  const pictures = (task.display_context?.items || []).filter((row) => row.kind === "product");
  if (!pictures.length) return null;

  const progress = await read("get_task_handling_chain", params);
  const related = progress.items.filter((row) => row.id !== task.id);
  if (!related.length) return null;
  const linked = Boolean(task.process_instance_id);
  const context = await read("get_task_process_context", { ...params, ...(!linked && { scope: "source" }) });
  const flow = linked ? context.process_context : context.source_process;
  if (!flow) return null;
  assert.deepEqual(
    [flow.source?.type, flow.source?.id, flow.source?.no],
    [task.source_type, task.source_id, task.source_no],
  );
  if (linked) assert.equal(flow.process_instance?.id, task.process_instance_id);
  const kind = linked ? "task_process" : task.source_type === "sales_order" ? "source_sales_process" : "source_material_review";
  let flowSteps;
  if (kind === "source_material_review") {
    const review = flow.material_review;
    assert.equal(review?.status, "APPROVED");
    assert.deepEqual(Object.keys(review).sort(), ["boss_reviewed_at", "finance_reviewed_at", "status", "submitted_at"]);
    assert.ok(review.submitted_at > 0 && review.boss_reviewed_at >= review.submitted_at && review.finance_reviewed_at >= review.boss_reviewed_at);
    flowSteps = 3;
  } else {
    if (!linked) assert.equal(flow.process_instance?.process_key, "sales_order_acceptance");
    if (!flow.nodes?.some((node) => node.status === "completed")) return null;
    flowSteps = flow.nodes.filter((node) => node.status !== "waiting").length;
  }
  let document = await read("get_task_handling_chain", { ...params, view: "order" });
  if (!document.source_key) {
    assert.ok(document.sources?.length > 1, `${task.task_no} has no document progress`);
    document = await read("get_task_handling_chain", { ...params, view: "order", source_key: document.sources[0].key });
  }
  assert.ok(document.items.some((item) => item.id === task.id), `${task.task_no} is missing from its document progress`);
  const { items: events } = await read("list_task_events", { ...params, limit: 20 });
  assert.ok(events.some((row) => row.to_status_key === task.task_status_key), `${task.task_no} has no current-task history`);
  for (const picture of pictures) {
    const image = images.get(picture.product_id);
    assert.equal(picture.image_attachment_id, image?.attachmentId, `${task.task_no} main image differs`);
    await download(account.account, image.attachmentId, {
      owner_type: "product", owner_id: image.productId, slot_key: "primary", sha256: image.sha256,
    });
  }

  return {
    username: account.username, displayName: account.displayName, role: task.owner_role_key,
    taskID: task.id, taskNo: task.task_no, taskCode: task.task_code, title: task.task_name, status: task.task_status_key,
    sourceType: task.source_type, sourceNo: task.source_no,
    flow: { kind, steps: flowSteps },
    pictures: pictures.length,
    relatedTaskIDs: related.map((row) => row.id),
    document: { key: document.source_key, taskCount: document.items.length, sources: document.sources },
    events: events.length,
    routes: manualAcceptanceTaskInformationRoutes(task.id, task.owner_role_key),
  };
}

export async function verifyManualAcceptanceTaskInformation({ sourceReport, factReport, taskReport, call, download, images }) {
  const accounts = manualAcceptanceLocalBusinessAccounts(sourceReport);
  if (!accounts.length) return null;
  assert.ok(taskReport?.dailyTaskBoard || taskReport?.sourceTaskBoard, "task information requires the current source-backed task board");
  const single = (taskReport.dailyTaskBoard || taskReport.sourceTaskBoard).samples;
  const dual = taskReport.assignedTaskBoard?.samples || [];
  const purchase = factReport.formCoverage?.purchases?.followups;
  assert.equal(purchase?.length, 2, "purchase needs two parallel source follow-ups");
  const completedOrder = taskReport.runtimeEvidence.find((row) => row.caseKey === "completed")?.source?.orderNo;
  const boss = single.filter((row) => row.role === "boss" && row.sourceType === "sales_order")
    .sort((a, b) => Number(b.sourceNo === completedOrder) - Number(a.sourceNo === completedOrder));
  const production = (factReport.exceptionChains?.productionException?.tasks || [])
    .filter((task) => task.owner_role_key === "production" && task.task_group === "production_exception_execution")
    .map((task) => ({ id: task.id, taskCode: task.task_code }));
  const selected = [];
  for (const account of accounts) {
    const assigned = dual.filter((row) => row.account === account.account);
    if (account.roles.length > 1) {
      assert.equal(assigned.length, 30, `${account.username} is missing assigned tasks`);
      assert.ok(assigned.every((row) => row.assigneeID > 0 && account.roles.includes(row.role)));
    }
    let rows = { boss, purchase, production }[account.account];
    if (!rows) {
      rows = (assigned.length ? assigned : single.filter((row) => row.role === account.account))
        .filter((row) => row.sourceType === "sales_order")
        .sort((a, b) => Number(b.status === "done") - Number(a.status === "done"));
    }
    let sample = null;
    for (const candidate of rows) {
      sample = await readSample({ account, candidate, call, download, images });
      if (sample) break;
    }
    assert.ok(sample, `${account.username} has no task with source, image, process, related and document progress, and history`);
    selected.push(sample);
  }
  assert.equal(new Set(selected.map((sample) => sample.taskID)).size, selected.length, "each account needs its own sample task");
  return { samples: selected, assignedDualTasks: dual.length };
}
