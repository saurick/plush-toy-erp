import assert from "node:assert/strict";
import path from "node:path";
import { RpcErrorCode as CODE } from "../../web/src/common/consts/errorCodes.generated.js";
import { captureFlowFieldPage } from "./transaction-flow-fields-browser.mjs";
import { createRequire } from "node:module";
import { prepareTransactionProductionSource, prepareTransactionProductOutsourcingContract } from "./transaction-real-backend-fixture.mjs";
import {
  businessURL,
  flowKey,
  openMobileTaskDetail,
  verifyMobileDesktopTask,
  openMobileSourceTask,
  openDesktopTaskRow,
  assertMobileLayout,
  selectOption,
  selectRow,
  pageAction,
  modal,
  businessFormPage,
  taskFormPage,
  taskFormAction,
  navigate,
  settleRPCPage,
  closePage,
  clickRPC,
  login,
  captureFailure,
  dropRealResponse,
  faultEvidence,
} from "./transaction-browser-ui.mjs";
import { BUSINESS_ROUTE_PATHS } from "../../web/src/erp/utils/masterDataOrderView.mjs";
import { operationalFactActionPresentation } from "../../web/src/erp/utils/businessFactActionPresentation.mjs";
import { getBusinessDocumentTitle } from "../../web/src/erp/config/businessModules.mjs";
import {
  PRODUCTION_WIP_ROUTE_CODE,
  PRODUCTION_WIP_ACTION as WIP,
} from "../../web/src/erp/utils/productionWipModel.mjs";

const require = createRequire(
  new URL("../../web/package.json", import.meta.url),
);
const { expect } = require("playwright/test");

const ACTION_LABEL = {
  [WIP.ASSIGN_EXECUTION]: "安排加工",
  [WIP.START_OPERATION]: "开始工序",
  [WIP.COMPLETE_OPERATION]: "登记本厂完工",
  [WIP.RECEIVE_OUTSOURCING_RETURN]: "登记外发回仓",
  [WIP.TRANSFER_TO_NEXT_OPERATION]: "移交下道工序",
  [WIP.CONFIRM_PACKAGING_MATERIAL]: "确认包材要求",
};

export const PRODUCTION_BROWSER_ACTIONS = Object.freeze([
  ["production", "FABRIC_PROCESSING", WIP.ASSIGN_EXECUTION],
  ["warehouse", "FABRIC_PROCESSING", WIP.START_OPERATION],
  ["warehouse", "FABRIC_PROCESSING", WIP.RECEIVE_OUTSOURCING_RETURN],
  ["production", "FABRIC_PROCESSING", WIP.TRANSFER_TO_NEXT_OPERATION],
  ["production", "SEWING", WIP.ASSIGN_EXECUTION],
  ["production", "SEWING", WIP.START_OPERATION],
  ["production", "SEWING", WIP.COMPLETE_OPERATION],
  ["production", "SEWING", WIP.TRANSFER_TO_NEXT_OPERATION],
  ["production", "HANDWORK", WIP.ASSIGN_EXECUTION],
  ["production", "HANDWORK", WIP.START_OPERATION],
  ["production", "HANDWORK", WIP.COMPLETE_OPERATION],
  ["warehouse", "HANDWORK", WIP.TRANSFER_TO_NEXT_OPERATION],
  ["sales", "PACKAGING", WIP.CONFIRM_PACKAGING_MATERIAL],
  ["warehouse", "PACKAGING", WIP.ASSIGN_EXECUTION],
  ["warehouse", "PACKAGING", WIP.START_OPERATION],
  ["warehouse", "PACKAGING", WIP.COMPLETE_OPERATION],
]);

export function assertProductionShipmentEvidence(report) {
  for (const prefix of ["", "mobile_"]) {
    const production = report.flows.find(
      ({ key }) => key === `${prefix}production`,
    );
    const shipment = report.flows.find(
      ({ key }) => key === `${prefix}shipment`,
    );
    assert.ok(
      production && shipment,
      "both production and shipment must execute on each surface",
    );
    assert.ok(
      Number.isSafeInteger(production.productionOrderID) &&
        production.productionOrderID > 0,
    );
    assert.ok(
      Number.isSafeInteger(production.receiptID) && production.receiptID > 0,
    );
    assert.equal(production.actions.length, 20);
    assert.equal(production.planningSurface, 'desktop');
    if (prefix) assert.equal(production.mobilePlanWriteUnavailable, true);
    assert.ok(production.actions.every(({ confirmed }) => confirmed === true));
    const processing = production.actions.filter(
      ({ action }) => action !== "PASS_QUALITY",
    );
    assert.deepEqual(
      processing.map(({ role, operation, action }) => [
        role,
        operation,
        action,
      ]),
      PRODUCTION_BROWSER_ACTIONS,
    );
    for (const { role, operation, action, surface, taskID } of processing) {
      const mobile = prefix && mobileWipEntry(role, operation, action);
      assert.equal(surface, mobile ? "mobile task" : "desktop browser");
      if (mobile) assert.ok(Number.isSafeInteger(taskID) && taskID > 0);
    }
    if (prefix) {
      assert.ok(Number.isSafeInteger(production.mobileAuthoringTaskID) && production.mobileAuthoringTaskID > 0);
      assert.ok(Number.isSafeInteger(production.mobileCompletionTaskID) && production.mobileCompletionTaskID > 0);
    }
    const quality = production.actions.filter(
      ({ action }) => action === "PASS_QUALITY",
    );
    assert.deepEqual(
      quality.map(({ gate }) => gate),
      ["CUT_PIECE", "SHELL", "FINISHED_GOODS", "SAMPLING"],
    );
    assert.ok(
      quality.every(
        ({ role, inspectionID }) =>
          role === "quality" &&
          Number.isSafeInteger(inspectionID) &&
          inspectionID > 0,
      ),
    );
    assert.equal(
      new Set(quality.map(({ inspectionID }) => inspectionID)).size,
      quality.length,
    );
    assert.ok(production.stock.quantity > 0);
    assert.deepEqual(production.stock, {
      quantity: production.stock.quantity,
      net: production.stock.quantity,
      txns: 1,
    });
    assert.deepEqual(
      production.fulfillment.map(({ stage }) => stage),
      [
        "handwork_completed",
        "finished_quality_passed",
        "finished_goods_inbound",
        "packaging_completed",
      ],
    );
    assert.deepEqual(
      production.fulfillment.map(({ stock }) => stock),
      [
        { quantity: 0, net: 0, txns: 0 },
        { quantity: 0, net: 0, txns: 0 },
        ...Array.from({ length: 2 }, () => ({
          quantity: production.stock.quantity,
          net: production.stock.quantity,
          txns: 1,
        })),
      ],
    );
    assert.deepEqual(
      production.fulfillment.slice(2).map(({ readiness }) => readiness),
      [
        {
          pendingInspection: 0,
          pendingPackaging: production.stock.quantity,
          ready: 0,
        },
        {
          pendingInspection: 0,
          pendingPackaging: 0,
          ready: production.stock.quantity,
        },
      ],
    );
    for (const stage of production.fulfillment.slice(0, 2)) {
      assert.equal(stage.inventoryRecordID, undefined);
      assert.equal(stage.readiness, undefined);
      assert.equal(stage.visibleReadiness, undefined);
    }
    for (const stage of production.fulfillment.slice(2)) {
      assert.deepEqual(stage.visibleReadiness, stage.readiness, 'the actual inventory surface must show the same fulfillment quantities');
      assert.ok(Number.isSafeInteger(stage.inventoryRecordID) && stage.inventoryRecordID > 0);
    }
    assert.equal(production.qualityBlockedTransfer, true);
    assert.equal(shipment.productionOrderID, production.productionOrderID);
    assert.ok(
      Number.isSafeInteger(shipment.shipmentID) && shipment.shipmentID > 0,
    );
    assert.ok(
      Number.isSafeInteger(shipment.approvalTaskID) &&
        shipment.approvalTaskID > 0,
    );
    assert.equal(shipment.approvalSurface, prefix ? "mobile" : "desktop");
    assert.equal(shipment.registrationSurface, 'desktop');
    assert.equal(shipment.submissionSurface, 'desktop');
    assert.equal(shipment.reversalSurface, 'desktop');
    if (prefix) assert.equal(shipment.mobileDraftUnavailable, true);
    if (prefix) assert.equal(shipment.completedTaskReadOnly, true);
    assert.deepEqual(shipment.restored, {
      quantity: production.stock.quantity,
      net: production.stock.quantity,
      txns: 3,
    });
  }
}

async function confirmPopup(page, method) {
  const popup = page.locator(".ant-popover:visible");
  await expect(popup).toHaveCount(1);
  return clickRPC(page, method, () =>
    popup.getByRole("button", { name: "确认", exact: true }).click(),
  );
}

async function openOutsourcingHandling(page, order) {
  await pageAction(page, "办理明细");
  return businessFormPage(page, `办理明细 · ${order.outsourcing_order_no}`);
}

export async function openDesktopOutsourcingIssue(page, order) {
  const handling = await openOutsourcingHandling(page, order);
  const material = handling.locator(".erp-business-row-item-card").filter({
    has: page.getByRole("button", { name: "委外发料", exact: true }),
  });
  await expect(material).toHaveCount(1);
  await material.getByRole("button", { name: "委外发料", exact: true }).click();
  return businessFormPage(page, "委外发料");
}

function mobileWipEntry(role, operation, action) {
  if (action === WIP.CONFIRM_PACKAGING_MATERIAL) return ["handoff_production_packaging", "确认包材要求"];
  if (action === WIP.RECEIVE_OUTSOURCING_RETURN) return ["handoff_production_return", "登记外发回仓"];
  if (action === WIP.TRANSFER_TO_NEXT_OPERATION) {
    return operation === "HANDWORK"
      ? ["handoff_production_packaging_transfer", "安排查货包装"]
      : ["handoff_production_transfer", "转入下道工序"];
  }
  if (role === "warehouse" && action === WIP.START_OPERATION) {
    if (operation === "FABRIC_PROCESSING") return ["handoff_production_cutting_issue", "开始当前工序"];
    if (operation === "PACKAGING") return ["handoff_production_packaging_execute", "查货完成，开始包装"];
  }
  if (role === "warehouse" && operation === "PACKAGING" && action === WIP.ASSIGN_EXECUTION) {
    return ["handoff_production_packaging_execute", "安排查货包装"];
  }
  if (role === "warehouse" && operation === "PACKAGING" && action === WIP.COMPLETE_OPERATION) {
    return ["handoff_production_packaging_execute", "确认包装完成"];
  }
  return null;
}

async function searchReference(page, control, keyword, referenceType) {
  await settleRPCPage(page);
  await control.locator("xpath=ancestor::div[contains(@class,'ant-select-selector')][1]").click();
  await settleRPCPage(page);
  const searched = page.waitForResponse((response) => {
    if (!response.url().includes("/rpc/")) return false;
    const request = response.request().postDataJSON();
    return request.method === "list_production_order_reference_options" &&
      request.params.reference_type === referenceType &&
      request.params.keyword === keyword && request.params.offset === 0;
  });
  await control.fill(keyword);
  const response = await searched;
  assert.equal(response.status(), 200);
  const { result } = await response.json();
  assert.equal(result.code, 0);
  const matches = result.data.options.filter((option) => option.selectable !== false && option.label.includes(keyword));
  assert.equal(matches.length, 1, "reference search must resolve one actual backend option");
  await settleRPCPage(page);
  const listboxID = await control.getAttribute("aria-controls");
  assert.ok(listboxID);
  const option = page.locator(`[id=${JSON.stringify(listboxID)}]`)
    .locator("xpath=ancestor::div[contains(@class,'ant-select-dropdown')][1]")
    .getByText(matches[0].label, { exact: true });
  await expect(option).toHaveCount(1);
  await option.click();
  await settleRPCPage(page);
}

export async function selectProductionReferences(page, form, source) {
  await searchReference(page, form.getByLabel("销售订单行（可选）", { exact: true }), source.salesOrder.order_no, "sales_order_item");
  await searchReference(page, form.getByLabel("物料清单（BOM）版本（可选）", { exact: true }), source.bom.version, "active_bom");
}

// 列表入口固定，具体库存动作只在选中草稿后的确认层办理。
export async function openProductionPostReview(page, fact, expectedAction) {
  assert.equal(fact.status, "DRAFT");
  assert.equal(operationalFactActionPresentation("production", fact).label, expectedAction);
  const row = page.locator(`tr.ant-table-row[data-row-key="${fact.id}"]:visible`);
  await expect(row.getByRole("radio")).toBeChecked();
  await expect(row).toContainText(fact.fact_no);
  const entry = page.locator('button[data-business-action-key="operational-fact-post"]:visible');
  await expect(entry).toHaveText("确认生产记录");
  await entry.click();
  const product = ["FINISHED_GOODS_RECEIPT", "REWORK"].includes(fact.fact_type);
  const review = product
    ? page.getByRole("dialog", { name: "核对本次生产记录", exact: true })
    : page.locator(".ant-popover:visible");
  if (product) await expect(review).toContainText(fact.fact_no);
  await expect(review.getByRole("button", { name: expectedAction, exact: true })).toBeEnabled();
  return review;
}

export async function productionShipmentFlow(
  browser,
  options,
  client,
  fixture,
  report,
  scenario = {},
) {
  const source = await prepareTransactionProductionSource(
    client,
    options,
    scenario.key ? { ...fixture, prefix: `${fixture.prefix}-${scenario.key}` } : fixture,
  );
  const outsourced = new Map();
  for (const code of scenario.outsourcingOperations || []) outsourced.set(code, await prepareTransactionProductOutsourcingContract(client, source, code));
  const sessions = new Map();
  let activePage;
  const closeSessions = async () => {
    for (const [key, { page, context }] of sessions) {
      await closePage(page, context);
      sessions.delete(key);
    }
    activePage = null;
  };
  const getPage = async (role, mobile = options.mobile) => {
    const key = `${role}:${Boolean(mobile)}`;
    if (!sessions.has(key))
      sessions.set(
        key,
        await login(
          browser,
          { ...options, mobile, fourK: !mobile },
          role,
          report,
        ),
      );
    activePage = sessions.get(key).page;
    return activePage;
  };
  const open = async (role, canonicalPath, desktop = false) => {
    const url = new URL(canonicalPath, options.baseURL);
    const desktopPlan = role === 'pmc' && url.pathname === BUSINESS_ROUTE_PATHS.productionOrders;
    const mobile = options.mobile && !desktopPlan && !desktop;
    const page = await getPage(role, mobile);
    if (mobile) {
      const sourceTask = async (type, id, groups) => {
        await openMobileSourceTask(page, options, client, role, type, id, groups);
        return page;
      };
      if (url.pathname === BUSINESS_ROUTE_PATHS.processingContracts) return sourceTask('outsourcing_order', source.contract.id, ['handoff_outsourcing_issue']);
      if (url.pathname === BUSINESS_ROUTE_PATHS.qualityInspections) return sourceTask('quality_inspection', Number(url.searchParams.get('quality_inspection_id')), ['handoff_production_quality']);
      if (url.pathname === BUSINESS_ROUTE_PATHS.productionProgress) return sourceTask('production_fact', receipt.id, ['handoff_production_inbound']);
      if (url.pathname === BUSINESS_ROUTE_PATHS.inventory) {
        await sourceTask('production_fact', receipt.id, ['handoff_production_inbound']);
        await page.getByRole('button', { name: '核对已入库批次', exact: true }).click();
        await expect(page.getByTestId('mobile-task-fact-form')).toHaveAttribute('data-handler-mode', 'inventory');
        return page;
      }
      if (url.pathname === BUSINESS_ROUTE_PATHS.shipments && shipment?.finance_release_status === 'APPROVED') {
        return sourceTask('shipment', shipment.id, ['handoff_shipment_execute']);
      }
      throw new Error(`no mobile source task configured for ${role}: ${url.pathname}`);
    }
    await navigate(
      page,
      businessURL({ ...options, mobile }, role, canonicalPath.replace(/^\/erp\//u, "")),
    );
    await assertMobileLayout(page, { ...options, mobile });
    return page;
  };
  const inventory = () =>
    client.query(
      `SELECT json_build_object('quantity',COALESCE((SELECT sum(quantity) FROM inventory_balances WHERE subject_type='PRODUCT' AND product_sku_id=${source.salesItem.product_sku_id}),0),'net',COALESCE((SELECT sum(quantity*direction) FROM inventory_txns WHERE subject_type='PRODUCT' AND product_sku_id=${source.salesItem.product_sku_id}),0),'txns',(SELECT count(*) FROM inventory_txns WHERE subject_type='PRODUCT' AND product_sku_id=${source.salesItem.product_sku_id}))`,
    );
  const readWip = () =>
    client.rpc("production", "production_wip", "get_production_wip", {
      production_order_id: production.id,
    });
  const batchFor = (state, code) => {
    const operation = state.production_order_operations.find(
      (item) => item.operation_code === code,
    );
    assert.ok(operation, `missing ${code} operation`);
    const rows = state.production_wip_batches.filter(
      (item) =>
        item.production_order_operation_id === operation.id &&
        item.flow_type === "NORMAL" &&
        item.status !== "CANCELLED",
    );
    assert.equal(
      rows.length,
      1,
      `${code} must have exactly one active normal batch`,
    );
    assert.equal(Number(rows[0].quantity), source.quantity);
    return { operation, batch: rows[0] };
  };
  let production, receipt, shipment;
  const actions = [];
  const returnFaults = [];
  const fulfillment = [];
  const progress = {
    surface: options.mobile ? "mobile" : "desktop",
    prefix: source.prefix,
    actions,
  };
  (report.productionProgress ??= []).push(progress);
  const materialBalance = () =>
    client.query(
      `SELECT to_json(COALESCE(sum(quantity),0)) FROM inventory_balances WHERE lot_id=${fixture.receipt.items[0].lot_id}`,
    );
  const initialMaterial = materialBalance();
  const materialTxnCount = () =>
    client.query(
      `SELECT to_json(count(*)) FROM inventory_txns WHERE lot_id=${fixture.receipt.items[0].lot_id}`,
    );
  const initialMaterialTxns = materialTxnCount();
  assert.ok(initialMaterial >= source.quantity);
  try {
    let page = await open("pmc", BUSINESS_ROUTE_PATHS.productionOrders);
    await pageAction(page, /^新建生产订单$/u);
    const form = page.getByRole("region", {
      name: "新建生产订单",
      exact: true,
    });
    await expect(form).toBeVisible();
    const createDraft = form.getByRole("button", { name: "创建草稿", exact: true });
    await form
      .getByLabel("生产单号", { exact: true })
      .fill(`${source.prefix}-MO`);
    await selectProductionReferences(page, form, source);
    await form.getByLabel("计划数量", { exact: true }).fill("0");
    const beforeInvalid = client.query(
      `SELECT to_json(count(*)) FROM production_orders WHERE order_no='${source.prefix}-MO'`,
    );
    await createDraft.click();
    await expect(
      form.getByText("计划数量必须大于 0", { exact: true }),
    ).toBeVisible();
    assert.equal(
      client.query(
        `SELECT to_json(count(*)) FROM production_orders WHERE order_no='${source.prefix}-MO'`,
      ),
      beforeInvalid,
    );
    await form
      .getByLabel("计划数量", { exact: true })
      .fill(String(source.quantity));
    let aggregate = await clickRPC(page, "create_production_order", () =>
      createDraft.click(),
    );
    production = aggregate.production_order;
    assert.equal(production.status, "DRAFT");
    assert.equal(aggregate.production_order_items.length, 1);
    assert.equal(aggregate.production_order_items[0].sales_order_item_id, source.salesItem.id);
    assert.equal(
      aggregate.production_order_items[0].route_code,
      PRODUCTION_WIP_ROUTE_CODE,
    );
    await expect(form).toBeHidden();
    await selectRow(page, production.id);
    await pageAction(page, /^发布$/u);
    const release = await modal(page, "确认发布生产订单？");
    aggregate = await clickRPC(page, "release_production_order", () =>
      release.getByRole("button", { name: "确认发布", exact: true }).click(),
    );
    production = aggregate.production_order;
    assert.equal(production.status, "RELEASED");
    progress.productionOrderID = production.id;
    assert.deepEqual(inventory(), { quantity: 0, net: 0, txns: 0 });
    if (options.mobile) {
      const { tasks } = await client.rpc("pmc", "workflow", "list_tasks", {
        source_type: "production-orders", source_id: production.id, task_group: "production_scheduling", limit: 100,
      });
      assert.equal(tasks.length, 1);
      await verifyMobileDesktopTask(await getPage("pmc"), options, client, tasks[0], [
        "办理关联生产计划", "新建生产订单", "确认生产安排",
      ]);
      progress.mobilePlanWriteUnavailable = true;
    }
    const requirements = await client.rpc(
      "production",
      "operational_fact",
      "list_production_order_material_requirements",
      { production_order_id: production.id },
    );
    assert.equal(requirements.material_requirements.length, 1);
    const requirement = requirements.material_requirements[0];
    assert.equal(Number(requirement.planned_quantity), source.quantity);
    assert.equal(requirement.bom_header_id, source.bom.id);
    const releasedWip = await readWip();
    const firstBatch = batchFor(releasedWip, "FABRIC_PROCESSING").batch;
    assert.equal(
      (
        await client.raw(
          "finance",
          "production_wip",
          "execute_production_wip_action",
          {
            action: WIP.START_OPERATION,
            production_order_id: production.id,
            production_wip_batch_id: firstBatch.id,
            expected_version: firstBatch.version,
            idempotency_key: `${source.prefix}:forbidden-start`,
          },
        )
      ).code,
      40304,
    );
    assert.deepEqual(await readWip(), releasedWip);

    // The confirmed upstream processing contract is a fixture; its issue and every WIP transition use product UI.
    page = await open("warehouse", BUSINESS_ROUTE_PATHS.processingContracts);
    await selectRow(page, source.contract.id);
    if (options.mobile) {
      const actions = page.getByTestId("mobile-outsourcing-task-actions");
      await expect(actions).toBeVisible();
      await expect(page.getByRole("button", { name: "查看完整单据", exact: true })).toHaveCount(0);
      await actions.getByRole("button", { name: "委外发料", exact: true }).click();
    }
    const issueDialog = options.mobile
      ? await taskFormPage(page, "委外发料")
      : await openDesktopOutsourcingIssue(page, source.contract);
    const warehouseProfile = await client.rpc("warehouse", "auth", "me");
    const { session: warehouseSession } = await client.rpc(
      "warehouse",
      "customer_config",
      "get_effective_session",
      { customer_key: "yoyoosun" },
    );
    progress.materialIssueAccess = {
      customerKey: warehouseSession.customer.key,
      module: warehouseSession.modules.outsourcing_orders,
      capability: warehouseProfile.permissions.includes(
        "outsourcing.material_issue.create",
      ),
      entitlement: warehouseSession.actions.includes(
        "outsourcing.material_issue.create",
      ),
      pricePermission: warehouseProfile.permissions.includes(
        "field.procurement_commercial.read",
      ),
    };
    assert.equal(progress.materialIssueAccess.customerKey, "yoyoosun");
    assert.equal(progress.materialIssueAccess.module, "enabled");
    assert.equal(progress.materialIssueAccess.capability, true);
    assert.equal(progress.materialIssueAccess.entitlement, true);
    assert.equal(progress.materialIssueAccess.pricePermission, false);
    await expect(
      issueDialog.getByLabel("发生时间", { exact: true }),
    ).not.toHaveValue("");
    await selectOption(
      page,
      issueDialog.getByLabel("仓库", { exact: true }),
      new RegExp(source.warehouse.name, "u"),
    );
    const materialLotNo = client.query(
      `SELECT to_json(lot_no) FROM inventory_lots WHERE id=${fixture.receipt.items[0].lot_id}`,
    );
    await selectOption(
      page,
      issueDialog.getByLabel("材料批次", { exact: true }),
      new RegExp(materialLotNo, "u"),
    );
    await issueDialog
      .getByLabel("本次办理数量", { exact: true })
      .fill(String(source.quantity));
    const issueMethod = "create_outsourcing_material_issue_from_order";
    const [issueRequest, { outsourcing_fact: issued }] = await Promise.all([
      page.waitForRequest((request) =>
        request.url().includes("/rpc/operational_fact") &&
        request.postDataJSON()?.method === issueMethod),
      clickRPC(
        page,
        issueMethod,
        async () => {
          const confirmIssue = options.mobile
            ? taskFormAction(page, "确认委外发料")
            : issueDialog.getByRole("button", { name: "确认委外发料", exact: true });
          await confirmIssue.click();
          const rejected = page.locator(".ant-message-error");
          await Promise.race([
            expect(issueDialog).toBeHidden({ timeout: 30000 }),
            rejected
              .waitFor({ state: "visible", timeout: 30000 })
              .then(async () => {
                throw new Error(
                  `委外发料页面拒绝提交: ${await rejected.innerText()}`,
                );
              }),
          ]);
        },
      )
    ]);
    const { customer_key, warehouse_id, lot_id } = issueRequest.postDataJSON().params;
    progress.materialIssueRequest = { customerKey: customer_key, warehouseID: warehouse_id, lotID: lot_id };
    assert.deepEqual(progress.materialIssueRequest, {
      customerKey: "yoyoosun", warehouseID: source.warehouse.id, lotID: fixture.receipt.items[0].lot_id,
    });
    assert.equal(issued.status, "DRAFT");
    assert.equal(
      materialBalance(),
      initialMaterial,
      "an issue draft must not consume material",
    );
    await expect(issueDialog).toBeHidden();
    page = await open("warehouse", BUSINESS_ROUTE_PATHS.processingContracts);
    await selectRow(page, source.contract.id);
    await pageAction(page, getBusinessDocumentTitle("outsourcing_fact"));
    const recordsTitle = `委外记录 · ${source.contract.outsourcing_order_no}`;
    const records = options.mobile ? await taskFormPage(page, recordsTitle) : await modal(page, recordsTitle);
    if (options.mobile) {
      const issueRecord = records.getByRole("button", { name: issued.fact_no, exact: true });
      await issueRecord.click();
      await expect(issueRecord).toHaveAttribute("aria-pressed", "true");
    } else await records.locator(`tr[data-row-key="${issued.id}"]`).getByRole("radio").check();
    const recordAction = (name) => options.mobile ? taskFormAction(page, name) : records.getByRole("button", { name, exact: true });
    assert.equal(
      (
        await clickRPC(page, "post_outsourcing_fact", () =>
          recordAction("确认委外发料").click(),
        )
      ).outsourcing_fact.status,
      "POSTED",
    );
    assert.equal(materialBalance(), initialMaterial - source.quantity);
    assert.equal(materialTxnCount(), initialMaterialTxns + 1);
    if (options.mobile) {
      const task = page.getByTestId("mobile-task-action-screen");
      await expect(task.getByRole("button", { name: "查看办理结果", exact: true })).toBeVisible();
    } else await recordAction("关闭").click();
    await expect(records).toBeHidden();

    const openDesktopWip = async (role, batchID) => {
      const p = await open(
        role,
        `${BUSINESS_ROUTE_PATHS.productionOrders}?production_order_id=${production.id}`,
        true,
      );
      await selectRow(p, production.id);
      await pageAction(p, /^工序办理$/u);
      const dialog = await modal(p, "生产工序办理");
      const row = dialog.locator(`tr[data-row-key="${batchID}"]`);
      await row.getByRole("radio").check();
      await expect(row.getByRole("radio")).toBeChecked();
      return { page: p, dialog };
    };
    const openMobileWip = async (role, [group, title], state, batch) => {
      const p = await getPage(role);
      const packaging = group === "handoff_production_packaging";
      let sourceID = batch.id;
      if (packaging) {
        const confirmations = state.packaging_confirmations.filter((item) => item.production_order_item_id === batch.production_order_item_id);
        assert.equal(confirmations.length, 1);
        sourceID = confirmations[0].id;
      }
      const task = await openMobileSourceTask(p, options, client, role,
        packaging ? "production_packaging_confirmation" : "production_wip_batch", sourceID, [group]);
      assert.equal(task.task_status_key, "ready");
      const dialog = await taskFormPage(p, title);
      if (packaging) {
        const item = state.production_order_items.find(({ id }) => id === batch.production_order_item_id);
        assert.ok(item?.product_name_snapshot && item.product_code_snapshot && Number.isSafeInteger(item.line_no) && item.line_no > 0);
        const workspace = p.getByTestId("mobile-task-fact-form").filter({ visible: true });
        const identity = workspace.locator(".erp-product-identity__text");
        await expect(workspace.getByText(production.order_no, { exact: true })).toBeVisible();
        await expect(identity).toBeVisible();
        await expect.poll(() => identity.evaluate((node) => [...node.childNodes]
          .filter((child) => child.nodeName !== "SMALL")
          .map((child) => child.textContent).join("").trim())).toBe(item.product_name_snapshot);
        await expect(identity.locator("small")).toHaveText(item.product_code_snapshot);
        await expect(workspace.getByText(`第 ${item.line_no} 行`, { exact: true })).toBeVisible();
        await expect(workspace.getByText("待业务确认", { exact: true })).toBeVisible();
        for (const name of ["当前在制批次", "成品入库单", "当前批次工序"]) {
          await expect(workspace.getByText(name, { exact: true })).toHaveCount(0);
        }
        await expect(workspace.getByRole("combobox", { name: "在制批次", exact: true })).toHaveCount(0);
      } else await expect(dialog).toContainText(batch.batch_no);
      return { page: p, dialog, task };
    };
    const actWip = async (role, code, action, configure) => {
      const state = await readWip();
      const { batch } = batchFor(state, code);
      const mobileEntry = options.mobile ? mobileWipEntry(role, code, action) : null;
      const current = mobileEntry
        ? await openMobileWip(role, mobileEntry, state, batch)
        : await openDesktopWip(role, batch.id);
      let label = ACTION_LABEL[action];
      if (action === WIP.START_OPERATION && code === "FABRIC_PROCESSING")
        label = "确认外发裁片";
      if (action === WIP.START_OPERATION && code === "PACKAGING")
        label = "查货完成，开始包装";
      if (action === WIP.ASSIGN_EXECUTION && code === "PACKAGING")
        label = "安排查货包装";
      if (action === WIP.COMPLETE_OPERATION && code === "PACKAGING")
        label = "完成包装";
      if (action === WIP.TRANSFER_TO_NEXT_OPERATION && code === "HANDWORK")
        label = "安排查货包装";
      if (action === WIP.CONFIRM_PACKAGING_MATERIAL) {
        await expect(
          current.dialog.getByRole("button", {
            name: "查货完成，开始包装",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          current.dialog.getByRole("button", { name: "安排加工", exact: true }),
        ).toHaveCount(0);
      }
      if (!mobileEntry) await current.dialog.getByRole("button", { name: label, exact: true }).click();
      const submit = mobileEntry
        ? taskFormAction(current.page, "确认办理")
        : current.dialog.getByRole("button", { name: "确认办理", exact: true });
      await configure?.({ ...current, submit });
      let params;
      const observer = (request) => {
        if (
          request.url().includes("/rpc/production_wip") &&
          request.postDataJSON()?.method === "execute_production_wip_action"
        )
          params = request.postDataJSON().params;
      };
      current.page.on("request", observer);
      let next;
      try {
        if (scenario.dropReturnResponse && outsourced.has(code) && action === WIP.RECEIVE_OUTSOURCING_RETURN) {
          const lost = await dropRealResponse(current.page, options, "production_wip", "execute_production_wip_action");
          await submit.click();
          await expect.poll(() => lost.state.injected).toBe(true);
          assert.equal(lost.state.backendCode, 0);
          await expect(current.page.locator('.ant-message-error')).toBeVisible();
          await lost.remove();
          await expect(submit).toBeEnabled();
          const beforeRetry = await readWip();
          next = await clickRPC(current.page, "execute_production_wip_action", () => submit.click());
          assert.deepEqual(params, lost.state.params, "unknown-result retry must keep the exact request");
          assert.deepEqual(next, beforeRetry, "retry must replay the stored WIP receipt");
          returnFaults.push(faultEvidence(lost.state));
        } else next = await clickRPC(current.page, "execute_production_wip_action", () => submit.click());
      } finally {
        current.page.off("request", observer);
      }
      assert.equal(params.action, action);
      if (action === WIP.CONFIRM_PACKAGING_MATERIAL) {
        assert.equal(
          params.production_order_item_id,
          batch.production_order_item_id,
        );
        assert.equal(Object.hasOwn(params, "production_wip_batch_id"), false);
        const before = state.packaging_confirmations.find((row) => row.production_order_item_id === batch.production_order_item_id);
        const confirmed = next.packaging_confirmations.find((row) => row.id === before?.id);
        assert.ok(confirmed);
        assert.equal(confirmed.status, "CONFIRMED");
        assert.equal(confirmed.packaging_version_snapshot, `${source.prefix}-PACK`);
        if (mobileEntry) assert.equal(confirmed.id, current.task.source_id);
      } else assert.equal(params.production_wip_batch_id, batch.id);
      const beforeReplay = inventory();
      if (outsourced.has(code)) {
        assert.equal((await client.raw("finance", "production_wip", "execute_production_wip_action", params)).code, 40304);
        assert.deepEqual(await readWip(), next);
      }
      await client.rpc(
        role,
        "production_wip",
        "execute_production_wip_action",
        params,
      );
      assert.deepEqual(
        inventory(),
        beforeReplay,
        "replaying WIP must not add inventory",
      );
      assert.deepEqual(
        await readWip(),
        next,
        "WIP replay must retain the exact aggregate",
      );
      actions.push({
        role,
        operation: code,
        action,
        batchID: batch.id,
        surface: mobileEntry ? "mobile task" : "desktop browser",
        ...(mobileEntry ? { taskID: current.task.id } : {}),
        confirmed: true,
      });
      if (!mobileEntry) await current.dialog.getByRole("button", { name: "关闭", exact: true }).click();
      await expect(current.dialog).toBeHidden();
      return next;
    };
    const passStage = async (batchID) => {
      const { quality_inspections: rows, total } = await client.rpc(
        "quality",
        "quality",
        "list_production_stage_quality_inspections",
        { production_wip_batch_id: batchID, limit: 100 },
      );
      assert.equal(total, rows.length);
      const active = rows.filter((row) =>
        ["DRAFT", "SUBMITTED"].includes(row.status),
      );
      assert.equal(active.length, 1);
      const inspection = active[0];
      assert.equal(inspection.inspection_type, "PRODUCTION_STAGE");
      assert.equal(inspection.production_wip_batch_id, batchID);
      const p = await open(
        "quality",
        `${BUSINESS_ROUTE_PATHS.qualityInspections}?quality_inspection_id=${inspection.id}`,
      );
      await selectRow(p, inspection.id);
      if (options.mobile) await taskFormPage(p, "办理本次质检");
      if (inspection.status === "DRAFT") {
        const submitted = options.mobile
          ? await clickRPC(p, "submit_quality_inspection", () => taskFormAction(p, "提交质检").click())
          : (await pageAction(p, "提交质检"), await confirmPopup(p, "submit_quality_inspection"));
        assert.equal(
          submitted.quality_inspection.status,
          "SUBMITTED",
        );
      }
      const before = inventory();
      if (options.mobile) await taskFormAction(p, "判定合格").click();
      else await pageAction(p, "判定合格");
      const decision = options.mobile ? await taskFormPage(p, "判定合格") : await modal(p, "判定合格");
      await expect(decision.getByLabel("检查结果", { exact: true })).toHaveCount(1);
      await selectOption(p, decision.getByLabel("检查结果", { exact: true }), "符合");
      await selectOption(p, decision.getByLabel("检查范围", { exact: true }), "全检");
      await decision.getByLabel("实际情况", { exact: true }).fill(`模拟 ${inspection.gate_code} 实检符合约定`);
      const qualified = decision.getByRole("group", { name: "判定结果", exact: true }).getByRole("button", { name: "合格", exact: true });
      await qualified.click();
      await expect(qualified).toHaveAttribute("aria-pressed", "true");
      const inspectionDate = new Date().toISOString().slice(0, 10);
      await decision.getByLabel("检验日期", { exact: true }).click();
      await p
        .locator(`.ant-picker-dropdown:visible td[title="${inspectionDate}"]`)
        .click();
      const decisionNote = `模拟 ${inspection.gate_code} 实检符合本批来源约定`;
      await decision.getByLabel("判定备注", { exact: true }).fill(decisionNote);
      await decision
        .getByRole("radio", { name: "0%（未发现不良）", exact: true })
        .check();
      const confirmDecision = options.mobile ? taskFormAction(p, "确认合格") : decision.getByRole("button", { name: "确认合格", exact: true });
      const passed = (
        await clickRPC(p, "pass_quality_inspection", () => confirmDecision.click())
      ).quality_inspection;
      assert.equal(passed.status, "PASSED");
      assert.equal(passed.result, "PASS");
      assert.equal(passed.decision_note, decisionNote);
      assert.equal(passed.gate_code, inspection.gate_code);
      assert.equal(passed.production_wip_batch_id, batchID);
      assert.ok(passed.inspected_at > 0);
      assert.equal(Number(passed.defect_rate_percent), 0);
      assert.deepEqual(
        inventory(),
        before,
        "quality decisions do not write the inventory ledger",
      );
      actions.push({
        role: "quality",
        action: "PASS_QUALITY",
        gate: inspection.gate_code,
        inspectionID: inspection.id,
        confirmed: true,
      });
      await expect(decision).toBeHidden();
    };
    let state = await readWip();
    let current = batchFor(state, "FABRIC_PROCESSING");
    assert.equal(current.operation.inhouse_allowed, false);
    if (options.mobile) {
      const { tasks } = await client.rpc("production", "workflow", "list_tasks", {
        source_type: "production_wip_batch", source_id: current.batch.id,
        task_group: "handoff_production_execute", limit: 100,
      });
      assert.equal(tasks.length, 1);
      await verifyMobileDesktopTask(await getPage("production"), options, client, tasks[0], [
        "安排加工", "开始工序", "确认办理",
      ]);
      progress.mobileAuthoringTaskID = tasks[0].id;
    }
    await actWip(
      "production",
      "FABRIC_PROCESSING",
      WIP.ASSIGN_EXECUTION,
      async ({ page: p, dialog }) => {
        await dialog
          .getByRole("radio", { name: "外发加工", exact: true })
          .check();
        const material = dialog.getByLabel("本次外发的材料", { exact: true });
        await selectOption(p, material, new RegExp(source.material.name, "u"));
        await selectOption(
          p,
          dialog.getByLabel("布料加工合同", { exact: true }),
          new RegExp(source.contract.outsourcing_order_no, "u"),
        );
        await selectOption(
          p,
          dialog.getByLabel(`${source.material.code} ${source.material.name}`, { exact: true }),
          new RegExp(source.material.name, "u"),
        );
      },
    );
    await actWip("warehouse", "FABRIC_PROCESSING", WIP.START_OPERATION);
    await actWip(
      "warehouse",
      "FABRIC_PROCESSING",
      WIP.RECEIVE_OUTSOURCING_RETURN,
      async ({ dialog, submit }) => {
        await submit.click();
        await expect(
          dialog.getByText("请填写仓库实点数量", { exact: true }),
        ).toBeVisible();
        await dialog.getByLabel("仓库实点数量", { exact: true }).fill("1");
        await submit.click();
        await expect(
          dialog.getByText("实点数量与本批次不一致，请先核对，暂不能整批送检", {
            exact: true,
          }),
        ).toBeVisible();
        await dialog
          .getByLabel("仓库实点数量", { exact: true })
          .fill(String(source.quantity));
      },
    );
    for (const code of ["FABRIC_PROCESSING", "SEWING", "HANDWORK"]) {
      if (code !== "FABRIC_PROCESSING") {
        const external = outsourced.get(code);
        await actWip(
          "production",
          code,
          WIP.ASSIGN_EXECUTION,
          async ({ page: p, dialog }) => {
            await dialog.getByRole("radio", { name: external ? "外发加工" : "本厂生产", exact: true }).check();
            if (external) await selectOption(p, dialog.getByLabel("关联加工合同明细", { exact: true }), new RegExp(external.contract.outsourcing_order_no, "u"));
          },
        );
        await actWip("production", code, WIP.START_OPERATION);
        if (external) {
          const beforeReturn = await readWip();
          const expectedBatch = batchFor(beforeReturn, code).batch;
          assert.equal(expectedBatch.status, "OUTSOURCED");
          const checkEntry = ["desktop_wip_outsourcing", "wip_outsourcing"].includes(scenario.key);
          if (checkEntry && !options.mobile) {
            const entryPage = await open("warehouse", `${BUSINESS_ROUTE_PATHS.processingContracts}?outsourcing_order_id=${external.contract.id}`);
            await selectRow(entryPage, external.contract.id);
            const handling = await openOutsourcingHandling(entryPage, external.contract);
            await expect(handling.getByRole("button", { name: "登记回货", exact: true })).toHaveCount(0);
            await handling.getByRole("button", { name: "办理工序回货", exact: true }).click();
            await expect.poll(() => new URL(entryPage.url()).searchParams.get("wip_batch_id")).toBe(String(expectedBatch.id));
            const returnDialog = await modal(entryPage, "登记外发回仓");
            await expect(returnDialog).toContainText(expectedBatch.batch_no);
          }
          await actWip("warehouse", code, WIP.RECEIVE_OUTSOURCING_RETURN, async ({ page: p, dialog, submit }) => {
            if (checkEntry && options.mobile) {
              await expect(p.getByTestId("mobile-task-business-source")).toHaveAttribute("data-record-id", String(production.id));
              await expect(p.getByRole("button", { name: "登记回货", exact: true })).toHaveCount(0);
            }
            const beforeInvalid = await readWip();
            await dialog.getByLabel("仓库实点数量", { exact: true }).fill("1");
            await submit.click();
            await expect(dialog.getByText("实点数量与本批次不一致，请先核对，暂不能整批送检", { exact: true })).toBeVisible();
            assert.deepEqual(await readWip(), beforeInvalid);
            await dialog.getByLabel("仓库实点数量", { exact: true }).fill(String(source.quantity));
          });
          if (checkEntry) (progress.outsourcingEntryChecks ??= []).push({ operation: code, batchID: expectedBatch.id, surface: options.mobile ? "mobile" : "desktop", passed: true });
        } else await actWip("production", code, WIP.COMPLETE_OPERATION);
      }
      state = await readWip();
      current = batchFor(state, code);
      assert.equal(current.batch.status, "WAITING_QUALITY");
      const gateCount = current.operation.required_quality_gates.length;
      assert.equal(gateCount, code === "HANDWORK" ? 2 : 1);
      // 待检时没有成品收仓单，仓库也不能把手工批移交包装。
      {
        const beforeGate = await readWip();
        const target = beforeGate.production_order_operations.find(
          (operation) => operation.step_no > current.operation.step_no,
        );
        assert.ok(target);
        assert.equal(
          (
            await client.raw(
              code === "HANDWORK" ? "warehouse" : "production",
              "production_wip",
              "execute_production_wip_action",
              {
                action: WIP.TRANSFER_TO_NEXT_OPERATION,
                production_order_id: production.id,
                production_wip_batch_id: current.batch.id,
                target_operation_id: target.id,
                quantity: String(source.quantity),
                expected_version: current.batch.version,
                idempotency_key: `${source.prefix}:${code}:blocked-transfer`,
              },
            )
          ).code,
          CODE.BUSINESS_RULE_VIOLATION,
        );
        assert.deepEqual(
          await readWip(),
          beforeGate,
          "a pending quality gate must preserve all WIP state",
        );
      }
      assert.deepEqual(inventory(), { quantity: 0, net: 0, txns: 0 });
      if (code === "SEWING" && scenario.onShellRejected) {
        await scenario.onShellRejected({ browser, options, client, report, open, readWip, batch: current.batch, source, production, inventory });
        return;
      }
      if (code === "HANDWORK") fulfillment.push({ stage: "handwork_completed", stock: inventory() });
      for (let gate = 0; gate < gateCount; gate++) {
        await passStage(current.batch.id);
        assert.deepEqual(inventory(), { quantity: 0, net: 0, txns: 0 });
      }
      current = batchFor(await readWip(), code);
      assert.equal(current.batch.status, "ACCEPTED");
      if (code !== "HANDWORK") {
        await actWip("production", code, WIP.TRANSFER_TO_NEXT_OPERATION);
      }
    }
    fulfillment.push({ stage: "finished_quality_passed", stock: inventory() });

    if (options.mobile) {
      page = await getPage("warehouse");
      const handworkBatch = batchFor(await readWip(), "HANDWORK").batch;
      const task = await openMobileSourceTask(page, options, client, "warehouse", "production_wip_batch", handworkBatch.id, ["handoff_production_completion"]);
      assert.equal(task.task_status_key, "ready");
      progress.mobileCompletionTaskID = task.id;
    } else {
      page = await open("warehouse", `${BUSINESS_ROUTE_PATHS.productionOrders}?production_order_id=${production.id}`);
      await selectRow(page, production.id);
      await pageAction(page, "登记成品收仓");
    }
    const completion = options.mobile ? await taskFormPage(page, "登记成品收仓") : await modal(page, "登记成品收仓");
    const complete = options.mobile ? taskFormAction(page, "生成待入库草稿") : completion.getByRole("button", { name: "生成待入库草稿", exact: true });
    await expect(
      completion.getByLabel("完工时间", { exact: true }),
    ).not.toHaveValue("");
    await expect(
      completion.getByLabel("本次完工数量", { exact: true }),
    ).toHaveValue(String(source.quantity));
    await selectOption(
      page,
      completion.getByLabel("拟入库仓库", { exact: true }),
      new RegExp(source.finishedWarehouse.name, "u"),
    );
    await completion
      .getByRole("radio", { name: "填写新批次号", exact: true })
      .check();
    await completion
      .getByLabel("新批次号", { exact: true })
      .fill(`${source.prefix}-FG`);
    await completion.getByLabel("本次完工数量", { exact: true }).fill("3");
    const beforeInvalidCompletion = client.query(
      `SELECT to_json(count(*)) FROM production_facts WHERE source_type='PRODUCTION_ORDER' AND source_id=${production.id} AND fact_type='FINISHED_GOODS_RECEIPT'`,
    );
    await complete.click();
    await expect(
      completion.getByText(
        "本次数量不能超过所选手工成品批次扣减已入库和待入库后的剩余数量",
        { exact: true },
      ),
    ).toBeVisible();
    assert.equal(
      client.query(
        `SELECT to_json(count(*)) FROM production_facts WHERE source_type='PRODUCTION_ORDER' AND source_id=${production.id} AND fact_type='FINISHED_GOODS_RECEIPT'`,
      ),
      beforeInvalidCompletion,
    );
    const inboundQuantity = scenario.inboundQuantity ?? source.quantity;
    assert.ok(inboundQuantity > 0 && inboundQuantity <= source.quantity);
    await completion
      .getByLabel("本次完工数量", { exact: true })
      .fill(String(inboundQuantity));
    const lostCompletion = await dropRealResponse(
      page,
      options,
      "operational_fact",
      "create_production_completion_from_order",
    );
    await complete.click();
    await expect(completion).toBeHidden();
    await lostCompletion.remove();
    assert.equal(lostCompletion.state.backendCode, 0);
    await expect(
      page.getByText("已重新读取并确认成品收仓草稿，请核对并确认成品入库", {
        exact: true,
      }),
    ).toBeVisible();
    receipt = (
      await client.rpc(
        "warehouse",
        "operational_fact",
        "list_production_facts",
        {
          source_id: production.id,
          source_type: "PRODUCTION_ORDER",
          fact_type: "FINISHED_GOODS_RECEIPT",
          limit: 100,
        },
      )
    ).production_facts[0];
    assert.ok(receipt);
    assert.equal(receipt.status, "DRAFT");
    assert.deepEqual(inventory(), { quantity: 0, net: 0, txns: 0 });
    const completionRows = () =>
      client.query(
        `SELECT to_json(count(*)) FROM production_facts WHERE source_type='PRODUCTION_ORDER' AND source_id=${production.id} AND fact_type='FINISHED_GOODS_RECEIPT'`,
      );
    assert.equal(completionRows(), 1);
    await client.rpc(
      "warehouse",
      "operational_fact",
      "create_production_completion_from_order",
      lostCompletion.state.params,
    );
    assert.equal(completionRows(), 1);
    assert.equal(
      (
        await client.raw(
          "production",
          "operational_fact",
          "post_production_fact",
          { id: receipt.id, expected_version: receipt.version },
        )
      ).code,
      40304,
    );
    page = await open("warehouse", BUSINESS_ROUTE_PATHS.productionProgress);
    await selectRow(page, receipt.id);
    const taskReview = options.mobile
      ? await taskFormPage(page, "核对本次生产记录")
      : await openProductionPostReview(page, receipt, "确认成品入库");
    await expect(taskReview).toContainText(receipt.fact_no);
    const confirmInbound = options.mobile ? taskFormAction(page, "确认成品入库") : taskReview.getByRole("button", { name: "确认成品入库", exact: true });
    receipt = (await clickRPC(page, "post_production_fact", () => confirmInbound.click())).production_fact;
    await expect(taskReview).toBeHidden();
    assert.equal(receipt.status, "POSTED");
    assert.deepEqual(inventory(), {
      quantity: inboundQuantity,
      net: inboundQuantity,
      txns: 1,
    });
    if (scenario.afterInbound) {
      return await scenario.afterInbound({ source, production, receipt, actions, open, readWip, batchFor, transportFault: faultEvidence(lostCompletion.state) });
    }
    const assertReadiness = async (
      pendingInspection,
      pendingPackaging,
      ready,
    ) => {
      const { inventory_balances: balances, total } = await client.rpc(
        "warehouse",
        "inventory",
        "list_inventory_balances",
        {
          subject_type: "PRODUCT",
          subject_id: source.salesItem.product_id,
          product_sku_id: source.salesItem.product_sku_id,
          warehouse_id: source.finishedWarehouse.id,
          limit: 100,
        },
      );
      assert.equal(total, 1);
      assert.equal(balances.length, 1);
      assert.equal(balances[0].lot_id, receipt.lot_id);
      assert.equal(Number(balances[0].quantity), source.quantity);
      assert.equal(
        Number(balances[0].pending_inspection_quantity),
        pendingInspection,
      );
      assert.equal(
        Number(balances[0].pending_packaging_quantity),
        pendingPackaging,
      );
      assert.equal(Number(balances[0].ready_to_ship_quantity), ready);
      return { readiness: { pendingInspection, pendingPackaging, ready }, inventoryRecordID: balances[0].id };
    };
    const recordFulfillment = async (
      stage,
      pendingInspection,
      pendingPackaging,
      ready,
    ) => {
      const { readiness, inventoryRecordID } = await assertReadiness(
        pendingInspection,
        pendingPackaging,
        ready,
      );
      const p = await open("warehouse", BUSINESS_ROUTE_PATHS.inventory);
      const visibleReadiness = {};
      const quantities = [
        ['pendingInspection', '待成品检验', pendingInspection],
        ['pendingPackaging', '待查货包装', pendingPackaging],
        ['ready', '可发货数量', ready],
      ];
      if (options.mobile) {
        const workspace = p.getByTestId('mobile-task-fact-form').filter({ visible: true });
        await expect(workspace).toHaveAttribute('data-readonly', 'true');
        const sourceCard = workspace.getByTestId('mobile-task-business-source');
        await expect(sourceCard).toHaveCount(1);
        await expect(sourceCard).toBeVisible();
        await expect(sourceCard).toHaveAttribute('data-record-id', String(inventoryRecordID));
        await expect(sourceCard).toContainText(`${source.prefix}-FG`);
        for (const [key, label, expected] of quantities) {
          const field = sourceCard.locator('.mobile-task-facts__field').filter({ has: p.locator('dt').getByText(label, { exact: true }) });
          await expect(field).toHaveCount(1);
          await field.scrollIntoViewIfNeeded();
          await expect(field.locator('dd')).toHaveText(String(expected));
          visibleReadiness[key] = Number((await field.locator('dd').textContent()).trim());
        }
        await settleRPCPage(p);
      } else {
        const row = p
          .locator("tr.ant-table-row")
          .filter({ hasText: `${source.prefix}-FG` });
        await expect(row).toHaveCount(1);
        const headers = (
          await p.locator(".ant-table-thead:visible th").allTextContents()
        ).map((text) => text.trim());
        const cells = await row.locator("td").allTextContents();
        for (const [key, label, expected] of quantities) {
          const index = headers.indexOf(label);
          assert.ok(index >= 0, `missing readiness column: ${label}`);
          assert.equal(
            Number(cells[index].trim()),
            expected,
            `${stage}: ${label}`,
          );
          visibleReadiness[key] = Number(cells[index].trim());
        }
      }
      const key = `${flowKey(options, "production")}-${stage}`;
      const screenshot = options.mobile
        ? path.join(options.outputDir, `${key}.png`)
        : (await captureFlowFieldPage(p, options.outputDir, key)).screenshot;
      if (options.mobile)
        await p.screenshot({ path: screenshot, fullPage: false });
      fulfillment.push({ stage, stock: inventory(), readiness, visibleReadiness, inventoryRecordID, screenshot });
      return p;
    };
    await recordFulfillment("finished_goods_inbound", 0, source.quantity, 0);
    await closeSessions();
    await actWip(
      "warehouse",
      "HANDWORK",
      WIP.TRANSFER_TO_NEXT_OPERATION,
      async ({ page: p, dialog }) => {
        await selectOption(
          p,
          dialog.getByLabel("成品入库单", { exact: true }),
          new RegExp(receipt.fact_no, "u"),
        );
        await dialog
          .getByLabel("本次移交数量", { exact: true })
          .fill(String(source.quantity));
      },
    );
    await actWip(
      "sales",
      "PACKAGING",
      WIP.CONFIRM_PACKAGING_MATERIAL,
      async ({ dialog }) => {
        await dialog
          .getByLabel("包装版本", { exact: true })
          .fill(`${source.prefix}-PACK`);
      },
    );
    const packingBeforeAssignment = await readWip();
    const packingBatch = batchFor(packingBeforeAssignment, "PACKAGING").batch;
    const productionPacking = await openDesktopWip("production", packingBatch.id);
    await expect(productionPacking.dialog.getByRole("button", { name: "安排查货包装", exact: true })).toHaveCount(0);
    assert.equal(
      (
        await client.raw(
          "production",
          "production_wip",
          "execute_production_wip_action",
          {
            action: WIP.ASSIGN_EXECUTION,
            production_order_id: production.id,
            production_wip_batch_id: packingBatch.id,
            expected_version: packingBatch.version,
            execution_mode: "IN_HOUSE",
            idempotency_key: `${source.prefix}:forbidden-packing-assignment`,
          },
        )
      ).code,
      40304,
    );
    assert.deepEqual(await readWip(), packingBeforeAssignment);
    await productionPacking.dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(productionPacking.dialog).toBeHidden();
    await actWip(
      "warehouse",
      "PACKAGING",
      WIP.ASSIGN_EXECUTION,
      async ({ page: packingPage, dialog }) => {
        const packing = options.mobile ? packingPage.getByTestId("mobile-task-action-screen") : dialog;
        for (const name of ["拆分批次", "取消批次"]) {
          await expect(packing.getByRole("button", { name, exact: true })).toHaveCount(0);
        }
        await dialog
          .getByRole("radio", { name: "本厂生产", exact: true })
          .check();
      },
    );
    await actWip("warehouse", "PACKAGING", WIP.START_OPERATION);
    await actWip("warehouse", "PACKAGING", WIP.COMPLETE_OPERATION);
    assert.equal(
      batchFor(await readWip(), "PACKAGING").batch.status,
      "ACCEPTED",
    );
    page = await recordFulfillment("packaging_completed", 0, 0, source.quantity);
    assert.deepEqual(
      inventory(),
      { quantity: source.quantity, net: source.quantity, txns: 1 },
      "packing completion must not receive the same stock twice",
    );
    assert.equal(
      materialBalance(),
      initialMaterial - source.quantity,
      "WIP replay and packing must not consume material twice",
    );
    assert.equal(materialTxnCount(), initialMaterialTxns + 1);
    const stagePayables = [];
    if (scenario.key === "desktop_wip_outsourcing") {
      for (const { contract } of outsourced.values()) {
        page = await open("purchase", BUSINESS_ROUTE_PATHS.processingContracts);
        await selectRow(page, contract.id);
        await pageAction(page, "正常关闭");
        const closeDialog = await modal(page, "确认正常关闭加工合同");
        const closed = await clickRPC(page, "close_outsourcing_order", () => closeDialog.getByRole("button", { name: "确认正常关闭", exact: true }).click());
        assert.equal(closed.outsourcing_order.lifecycle_status, "closed");
        page = await open("finance", `${BUSINESS_ROUTE_PATHS.processingContracts}?outsourcing_order_id=${contract.id}`);
        await selectRow(page, contract.id);
        const handling = await openOutsourcingHandling(page, contract);
        await expect(handling.getByRole("button", { name: "登记回货", exact: true })).toHaveCount(0);
        await handling.getByRole("button", { name: "生成合同应付", exact: true }).click();
        const payableDialog = await modal(page, "从工序委外合同生成应付");
        const result = await clickRPC(page, "create_payable_from_outsourcing_order", () => payableDialog.getByRole("button", { name: "生成应付草稿", exact: true }).click());
        const payable = result.finance_fact;
        assert.equal(payable.source_type, "OUTSOURCING_ORDER");
        assert.equal(payable.source_id, contract.id);
        assert.equal(Number(payable.amount), source.quantity);
        assert.equal(payable.status, "DRAFT");
        assert.equal(client.query(`SELECT to_json(count(*)) FROM outsourcing_facts WHERE source_type='OUTSOURCING_ORDER' AND source_id=${contract.id}`), 0);
        await expect(payableDialog).toBeHidden();
        stagePayables.push({ contractID: contract.id, payableID: payable.id, amount: Number(payable.amount), status: payable.status });
      }
    }
    report.flows.push({
      key: flowKey(options, scenario.key || "production"),
      stagePayables,
      passed: true,
      outsourcingOperations: [...outsourced.keys()],
      outsourcingEntryChecks: progress.outsourcingEntryChecks || [],
      transportFaults: returnFaults,
      outsourcingContracts: [...outsourced.values()].map(({ contract, item }) => ({ id: contract.id, itemID: item.id })),
      productionOrderID: production.id,
      receiptID: receipt.id,
      planningSurface: 'desktop',
      mobilePlanWriteUnavailable: options.mobile ? progress.mobilePlanWriteUnavailable : undefined,
      mobileAuthoringTaskID: progress.mobileAuthoringTaskID,
      mobileCompletionTaskID: progress.mobileCompletionTaskID,
      stock: inventory(),
      actions,
      fulfillment,
      qualityBlockedTransfer: true,
      transportFault: faultEvidence(lostCompletion.state),
    });
    await page.screenshot({
      path: path.join(
        options.outputDir,
        `${flowKey(options, scenario.key || "production")}.png`,
      ),
      fullPage: true,
    });

    if (scenario.skipShipment) return { source, production, receipt, actions };
    await closeSessions();
    assert.equal(client.query(`SELECT to_json(count(*)) FROM shipments WHERE sales_order_id=${source.salesOrder.id}`), 0);
    page = await open("sales", BUSINESS_ROUTE_PATHS.shipments, true);
    await pageAction(page, /^新建出货单$/u);
    const shipping = page.getByRole("region", {
      name: "新建出货单",
      exact: true,
    });
    await expect(shipping).toBeVisible();
    await expect(
      shipping.getByLabel("销售订单", { exact: true }),
    ).toBeDisabled();
    await shipping
      .getByRole("button", { name: "从销售订单导入", exact: true })
      .click();
    const picker = await modal(page, "从销售订单导入出货明细");
    const sourceSearch = picker.getByPlaceholder("搜索订单", { exact: true });
    await sourceSearch.fill(source.salesOrder.order_no);
    await sourceSearch.press("Enter");
    await picker
      .locator(`tr[data-row-key="${source.salesItem.id}"]`)
      .getByRole("checkbox")
      .check();
    await picker.getByRole("button", { name: "导入", exact: true }).click();
    await expect(picker).toBeHidden();
    await expect(
      shipping
        .getByLabel("销售订单", { exact: true })
        .locator(
          "xpath=ancestor::div[contains(@class,'ant-select')][contains(@class,'ant-select-single')][1]",
        ),
    ).toContainText(source.salesOrder.order_no);
    await selectOption(
      page,
      shipping.getByRole("combobox", { name: "第 1 行成品仓", exact: true }),
      new RegExp(source.finishedWarehouse.name, "u"),
    );
    await selectOption(
      page,
      shipping.getByRole("combobox", { name: "第 1 行批次", exact: true }),
      `${source.prefix}-FG 可用 · 可发 ${source.quantity}`,
    );
    await shipping
      .getByLabel("数量", { exact: true })
      .fill(String(source.quantity));
    shipment = (
      await clickRPC(page, "create_shipment_with_items", () =>
        shipping.getByRole("button", { name: "保存", exact: true }).click(),
      )
    ).shipment;
    assert.equal(shipment.status, "DRAFT");
    assert.equal(shipment.sales_order_id, source.salesOrder.id);
    assert.equal(shipment.items.length, 1);
    assert.equal(shipment.items[0].sales_order_item_id, source.salesItem.id);
    assert.equal(
      shipment.items[0].product_sku_id,
      source.salesItem.product_sku_id,
    );
    assert.equal(shipment.items[0].warehouse_id, source.finishedWarehouse.id);
    assert.equal(shipment.items[0].lot_id, receipt.lot_id);
    assert.equal(Number(shipment.items[0].quantity), source.quantity);
    await expect(shipping).toBeHidden();
    assert.deepEqual(inventory(), {
      quantity: source.quantity,
      net: source.quantity,
      txns: 1,
    });
    await selectRow(page, shipment.id);
    const shipAction = page.locator('[data-business-action-key="shipment-ship"]');
    await expect(shipAction).toBeDisabled();
    await pageAction(page, "提交出货审批");
    const releasePopup = page.locator(".ant-popover:visible");
    await clickRPC(page, "start_finished_goods_delivery_process", () =>
      releasePopup.getByRole("button", { name: "提交放行", exact: true }).click(),
    );
    const { tasks } = await client.rpc("finance", "workflow", "list_tasks", {
      source_type: "shipment",
      source_id: shipment.id,
      task_group: "shipment_finance_approval",
      limit: 100,
    });
    assert.equal(tasks.length, 1);
    const approval = tasks[0];
    assert.equal(approval.task_status_key, "ready");
    const finance = await getPage("finance");
    if (options.mobile) {
      const detail = await openMobileTaskDetail(finance, options, approval);
      await detail
        .getByRole("button", { name: "选择处理方式", exact: true })
        .click();
      const action = finance.getByTestId("mobile-task-action-screen");
      await action
        .getByRole("radio", { name: "审批通过", exact: true })
        .check();
      await action
        .getByRole("textbox", { name: "审批意见（选填）", exact: true })
        .fill("模拟核对出货来源、数量与收款条件");
      await clickRPC(finance, "complete_task_action", () =>
        action
          .getByRole("button", { name: "确认审批通过", exact: true })
          .click(),
      );
      await expect(
        finance.getByTestId("mobile-task-receipt-screen"),
      ).toBeVisible();
    } else {
      await navigate(finance, `${options.baseURL}/erp/task-board`);
      const search = finance.getByPlaceholder("搜单号、产品、物料", {
        exact: true,
      });
      await search.fill(shipment.shipment_no);
      await search.press("Enter");
      await openDesktopTaskRow(finance, approval, shipment.shipment_no);
      const drawer = finance.locator(".erp-task-action-drawer:visible");
      await drawer
        .getByRole("button", { name: "任务办理", exact: true })
        .click();
      await drawer.getByRole("radio").filter({ hasText: "审批通过" }).click();
      await drawer.getByRole("textbox", { name: "审批意见（选填）", exact: true }).fill("模拟核对出货来源、数量与收款条件");
      await drawer
        .getByRole("button", { name: "核对并确认", exact: true })
        .click();
      await clickRPC(finance, "complete_task_action", () =>
        drawer
          .locator("button:visible")
          .filter({ hasText: /^确认通过$/u })
          .click(),
      );
    }
    const approvedTask = (
      await client.rpc("finance", "workflow", "get_task", {
        task_id: approval.id,
      })
    ).task;
    assert.equal(approvedTask.task_status_key, "done");
    assert.equal(approvedTask.version, approval.version + 1);
    shipment = (
      await client.rpc("sales", "operational_fact", "get_shipment", {
        id: shipment.id,
      })
    ).shipment;
    assert.equal(shipment.status, "DRAFT");
    assert.equal(shipment.finance_release_status, "APPROVED");
    assert.deepEqual(inventory(), {
      quantity: source.quantity,
      net: source.quantity,
      txns: 1,
    });
    assert.equal(
      (
        await client.raw(
          "finance",
          "operational_fact",
          "create_receivable_from_shipment",
          {
            shipment_id: shipment.id,
            fact_no: `${source.prefix}-EARLY`,
            idempotency_key: `${source.prefix}:early-ar`,
          },
        )
      ).code,
      40010,
    );
    page = await open("sales", BUSINESS_ROUTE_PATHS.shipments);
    await selectRow(page, shipment.id);
    if (options.mobile) {
      await expect(page.getByRole("button", { name: /^(办理关联出货|新建出货单|保存并提交审批)$/u })).toHaveCount(0);
      progress.mobileShipmentDraftUnavailable = true;
    }
    const lostShipment = await dropRealResponse(
      page,
      options,
      "operational_fact",
      "ship_shipment",
    );
    await pageAction(page, "确认出货");
    const confirm = page.locator(".ant-popover:visible");
    await confirm.getByRole("button", { name: "确认", exact: true }).click();
    await expect
      .poll(() => inventory())
      .toEqual({ quantity: 0, net: 0, txns: 2 });
    await lostShipment.remove();
    assert.equal(lostShipment.state.backendCode, 0);
    shipment = (
      await client.rpc("sales", "operational_fact", "get_shipment", {
        id: shipment.id,
      })
    ).shipment;
    assert.equal(shipment.status, "SHIPPED");
    await client.rpc(
      "sales",
      "operational_fact",
      "ship_shipment",
      lostShipment.state.params,
    );
    assert.deepEqual(inventory(), { quantity: 0, net: 0, txns: 2 });
    await open("sales", BUSINESS_ROUTE_PATHS.shipments);
    await selectRow(page, shipment.id);
    if (options.mobile) {
      const workspace = page.getByTestId('mobile-task-fact-form').filter({ visible: true });
      await expect(workspace.locator('[data-business-action-key="shipment-cancel"], [data-business-action-key="shipment-ship"]')).toHaveCount(0);
      const reversal = await login(browser, { ...options, mobile: false, fourK: true }, 'sales', report);
      sessions.set('shipment-reversal', reversal);
      page = activePage = reversal.page;
      await navigate(page, `${options.baseURL}${BUSINESS_ROUTE_PATHS.shipments}`);
      await selectRow(page, shipment.id);
    }
    await pageAction(page, "撤销已出货");
    shipment = (await confirmPopup(page, "cancel_shipment")).shipment;
    assert.equal(shipment.status, "CANCELLED");
    assert.deepEqual(inventory(), {
      quantity: source.quantity,
      net: source.quantity,
      txns: 3,
    });
    report.flows.push({
      key: flowKey(options, "shipment"),
      passed: true,
      shipmentID: shipment.id,
      productionOrderID: production.id,
      approvalTaskID: approval.id,
      approvalSurface: options.mobile ? "mobile" : "desktop",
      registrationSurface: 'desktop',
      submissionSurface: 'desktop',
      mobileDraftUnavailable: options.mobile ? progress.mobileShipmentDraftUnavailable : undefined,
      reversalSurface: 'desktop',
      ...(options.mobile ? { completedTaskReadOnly: true } : {}),
      restored: inventory(),
      transportFault: faultEvidence(lostShipment.state),
    });
    await page.screenshot({
      path: path.join(options.outputDir, `${flowKey(options, "shipment")}.png`),
      fullPage: true,
    });
  } catch (error) {
    if (activePage) await captureFailure(activePage, options, report, error);
    throw error;
  } finally {
    await closeSessions();
  }
}
