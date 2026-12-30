import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import catalog from "./fixtures/plush-products/catalog.json" with { type: "json" };
import {
  ATTACHMENT_NOTE,
  SOURCE_DRIVEN_FACT_REPORT_CONTRACT,
  assertAttachmentFixtureIntegrity,
  attachmentWorkflowTaskCodeForReport,
  buildAttachmentFixtures,
  buildAttachmentTargets,
  normalizeLocalBackendURL,
  resolveAttachmentCredentials,
  selectAttachmentWorkflowTask,
  validateAttachmentReportBatch,
} from "./manual-acceptance-attachment-data.mjs";
import { manualAcceptanceTaskBatchIdentity } from "./manual-acceptance-task-data.mjs";
import {
  CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
  CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
  CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
  CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
  CUSTOMER_TRIAL_133_CONFIG_REVISION,
  CUSTOMER_TRIAL_133_DATABASE,
  CUSTOMER_TRIAL_133_TARGET,
  manualAcceptanceTargetConfirmation,
} from "./manual-acceptance-target-policy.mjs";

const LOCAL_BACKEND_URL = "http://127.0.0.1:8310";
const LOCAL_DATABASE_NAME = "plush_erp_acceptance_local_fixture_dev";

test("attachment task identity uses the registered batch without fabricating a business source", () => {
  const taskProfile = "long-lived-workbench";
  const report = {
    ...manualAcceptanceTaskBatchIdentity(CURRENT_MANUAL_ACCEPTANCE_RUN_ID, {
      taskProfile,
    }),
    taskProfile,
  };
  assert.equal(report.sourceType, "");
  assert.equal(attachmentWorkflowTaskCodeForReport(report), "YS-WB4-JH-01");
  for (const [key, value] of Object.entries({
    sourceType: "sales_order",
    sourceID: 0,
    prefix: "another-batch",
    copyRevision: "another-copy",
    batchRunId: "another-run",
  }))
    assert.throws(
      () => attachmentWorkflowTaskCodeForReport({ ...report, [key]: value }),
      /task report batch identity drifted/,
    );
});

test("attachment copy stays short, ordinary, and free of data-nature copy", () => {
  const fixtures = buildAttachmentFixtures();
  assert.deepEqual(
    fixtures.map((item) => item.file_name),
    [
      "订单要求.pdf",
      "产品正面图.png",
      "产品外观图.jpg",
      "数量交期表.xlsx",
      "补充说明-云朵小熊大号礼盒装数量与交期.xlsx",
    ],
  );
  assert.equal(ATTACHMENT_NOTE, "按对应单据核对附件。");
  assert.equal(
    [...fixtures.map((item) => item.file_name), ATTACHMENT_NOTE].some((text) =>
      /【试用】|甲方|手工验收|名称较长用于检查/u.test(text),
    ),
    false,
  );
});

test("attachment actors use an independent role password", () => {
  assert.deepEqual(
    resolveAttachmentCredentials({
      target: "local-dev",
      adminPassword: "admin-secret",
      rolePassword: "role-secret",
      env: {},
    }),
    {
      adminPassword: "admin-secret",
      rolePassword: "role-secret",
      rolePasswordSource: "explicit",
    },
  );
  assert.deepEqual(
    resolveAttachmentCredentials({
      target: "customer-trial-133",
      adminPassword: "adminadmin",
      rolePassword: "12345678",
      env: {},
    }),
    {
      adminPassword: "adminadmin",
      rolePassword: "12345678",
      rolePasswordSource: "credential.contract.json",
    },
  );
  assert.throws(
    () =>
      resolveAttachmentCredentials({
        target: "local-dev",
        adminPassword: "same-secret",
        rolePassword: "same-secret",
        env: {},
      }),
    /must be independent/u,
  );
  assert.throws(
    () =>
      resolveAttachmentCredentials({
        target: "local-dev",
        adminPassword: "admin",
        env: {},
      }),
    /MANUAL_ACCEPTANCE_PASSWORD/u,
  );
});

function reports(overrides = {}) {
  const backendURL = overrides.backendURL || LOCAL_BACKEND_URL;
  const target = overrides.target || "local-dev";
  const databaseName =
    overrides.databaseName ||
    (target === CUSTOMER_TRIAL_133_TARGET
      ? CUSTOMER_TRIAL_133_DATABASE
      : LOCAL_DATABASE_NAME);
  const runtime = overrides.runtime || {
    environment: "local",
    customerKey: "yoyoosun",
    configRevision: "cfg-local-1",
    source: "active_customer_config_revision",
  };
  const identity = {
    datasetKey: "yoyoosun-manual-acceptance",
    dataVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    runId: CURRENT_MANUAL_ACCEPTANCE_RUN_ID,
    target,
    backendURL,
    databaseName,
  };
  const sourceReport = {
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    semanticDigest: "source-semantic-v1",
    ...identity,
    referenceRecords: {
      salesOrders: [{ id: 11, items: Array(25).fill({}) }],
    },
    steps: [
      { target: "purchase_order", id: 12 },
      { target: "outsourcing_order", id: 13 },
      { target: "bom_version", id: 14 },
    ],
  };
  const factReport = {
    reportContract: SOURCE_DRIVEN_FACT_REPORT_CONTRACT,
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    semanticDigest: "fact-semantic-v1",
    runtime,
    ...identity,
    referenceRecords: {
      productionOrders: [
        { id: 101, orderNo: "SIM-SDF-PO-001", status: "RELEASED" },
      ],
      productionFacts: [
        {
          id: 15,
          factNo: "SIM-SDF-PROD-001",
          factType: "MATERIAL_ISSUE",
          status: "POSTED",
          sourceType: "PRODUCTION_ORDER",
          sourceID: 101,
        },
      ],
      purchaseReceipts: [
        { id: 201, receiptNo: "SIM-SDF-PR-001", status: "POSTED" },
      ],
      purchaseReturns: [
        { id: 202, returnNo: "SIM-SDF-RET-001", status: "POSTED" },
      ],
      purchaseReceiptAdjustments: [
        {
          id: 203,
          adjustmentNo: "SIM-SDF-ADJ-001",
          status: "POSTED",
          adjustType: "INCREASE",
        },
      ],
      qualityInspections: [
        {
          id: 204,
          inspectionNo: "SIM-SDF-QI-001",
          status: "PASSED",
          sourceType: "PURCHASE_RECEIPT",
          sourceID: 201,
        },
      ],
      inventoryLots: [
        {
          id: 205,
          lotNo: "SIM-SDF-LOT-001",
          status: "ACTIVE",
          subjectType: "MATERIAL",
          subjectID: 301,
        },
      ],
      inventoryBalances: [
        {
          id: 206,
          subjectType: "MATERIAL",
          subjectID: 301,
          warehouseID: 401,
          lotID: 205,
          unitID: 501,
          quantity: "1",
        },
      ],
      inventoryTxns: [
        {
          id: 207,
          txnType: "IN",
          sourceType: "PURCHASE_RECEIPT",
          sourceID: 201,
        },
      ],
      stockReservations: [
        {
          id: 208,
          reservationNo: "SIM-SDF-RES-001",
          status: "ACTIVE",
          sourceType: "SALES_ORDER",
          sourceID: 11,
        },
      ],
      shipments: [
        { id: 209, shipmentNo: "SIM-SDF-SHIP-001", status: "SHIPPED" },
      ],
      financeFacts: [
        {
          id: 16,
          factNo: "SIM-SDF-AR-001",
          factType: "RECEIVABLE",
          status: "POSTED",
          sourceType: "SHIPMENT",
          sourceID: 209,
        },
      ],
      attachmentOwners: { productionFactId: 15, financeFactId: 16 },
    },
  };
  const taskReport = {
    mode: "apply",
    simulatedOnly: true,
    realCustomerImport: false,
    writesFacts: false,
    ...identity,
    sourceType: "",
    sourceID: 123456,
  };
  return { sourceReport, factReport, taskReport, backendURL };
}

test("attachment apply URL fails closed outside loopback", () => {
  assert.equal(
    normalizeLocalBackendURL("http://localhost:8300"),
    "http://localhost:8300",
  );
  for (const value of [
    "https://example.com",
    "http://192.168.0.133:8300",
    "http://user:pass@localhost:8300",
  ])
    assert.throws(() => normalizeLocalBackendURL(value));
});

test("手测附件使用带标识的固定参考图，PDF 内嵌同一张产品图", () => {
  const fixtures = buildAttachmentFixtures();
  const bytes = (type) => fixtures.find((item) => item.mime_type === type).content;
  const digest = (type) => createHash("sha256").update(bytes(type)).digest("hex");
  assert.equal(catalog.referenceMark, "参考图");
  assert.equal(digest("image/png"), catalog.samplePngSha256);
  const bear = catalog.products.find((style) => style.key === "cloud_bear");
  assert.equal(digest("image/jpeg"), bear.sha256);
  assert(bytes("application/pdf").includes(bytes("image/jpeg")));
});

test("attachment fixtures include multiple formats and one near-limit sample", () => {
  const fixtures = buildAttachmentFixtures();
  assert.equal(fixtures.length, 5);
  assert(new Set(fixtures.map((item) => item.mime_type)).size >= 4);
  const png = fixtures.find((item) => item.mime_type === "image/png").content;
  assert.equal(
    png.readUInt32BE(16),
    1254,
    "PNG sample must contain the concrete product image",
  );
  assert.equal(png.readUInt32BE(20), 1254);
  const jpeg = fixtures.find((item) => item.mime_type === "image/jpeg").content;
  assert(
    jpeg.length > 1000,
    "JPEG sample must include image content, not only headers",
  );
  assert.equal(jpeg.readUInt16BE(0), 0xffd8);
  assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9);
  assert(
    fixtures.some(
      (item) =>
        item.sizeClass === "near-limit" && item.content.length > 4_000_000,
    ),
  );
});

test("same-name attachment reuse requires exact metadata and downloaded content", () => {
  const item = buildAttachmentFixtures({ includeNearLimit: false })[0];
  const sha256 = createHash("sha256").update(item.content).digest("hex");
  const metadata = {
    file_name: item.file_name,
    mime_type: item.mime_type,
    file_size: item.content.length,
    sha256,
    note: ATTACHMENT_NOTE,
  };
  const downloadedAttachment = {
    ...metadata,
    content_base64: item.content.toString("base64"),
  };

  assert.deepEqual(
    assertAttachmentFixtureIntegrity({
      fixture: item,
      attachment: metadata,
      downloadedAttachment,
    }),
    { sha256, fileSize: item.content.length },
  );

  const conflicts = {
    file_name: `${item.file_name}.old`,
    mime_type: "application/octet-stream",
    file_size: item.content.length + 1,
    sha256: "0".repeat(64),
    note: "旧样例",
  };
  for (const location of ["attachment", "downloadedAttachment"]) {
    for (const [field, value] of Object.entries(conflicts)) {
      const options = {
        fixture: item,
        attachment: { ...metadata },
        downloadedAttachment: { ...downloadedAttachment },
      };
      options[location][field] = value;
      assert.throws(
        () => assertAttachmentFixtureIntegrity(options),
        /conflicts with the current fixture/u,
        `${location}.${field}`,
      );
    }
  }

  assert.throws(
    () =>
      assertAttachmentFixtureIntegrity({
        fixture: item,
        attachment: metadata,
        downloadedAttachment: {
          ...downloadedAttachment,
          content_base64: "",
        },
      }),
    /downloaded content is empty/u,
  );
  assert.throws(
    () =>
      assertAttachmentFixtureIntegrity({
        fixture: item,
        attachment: metadata,
        downloadedAttachment: {
          ...downloadedAttachment,
          content_base64: Buffer.from("wrong content").toString("base64"),
        },
      }),
    /downloaded content conflicts with the current fixture/u,
  );
});

test("attachment targets require seven business owners and workflow version", () => {
  const { sourceReport, factReport } = reports();
  const targets = buildAttachmentTargets({
    sourceReport,
    factReport,
    workflowTask: { id: 17, version: 3 },
  });
  assert.equal(targets.length, 7);
  assert.equal(
    targets.reduce((sum, item) => sum + item.files, 0),
    27,
  );
  assert.equal(
    targets.find((item) => item.owner_type === "workflow_task")
      ?.expected_version,
    3,
  );
});

test("attachment owners must be exact posted references from this fact report", () => {
  const { sourceReport, factReport } = reports();
  factReport.referenceRecords.attachmentOwners.productionFactId = 999;
  assert.throws(
    () =>
      buildAttachmentTargets({
        sourceReport,
        factReport,
        workflowTask: { id: 17, version: 3 },
      }),
    /attachmentOwners\.productionFactId/u,
  );
  factReport.referenceRecords.attachmentOwners.productionFactId = 15;
  factReport.referenceRecords.financeFacts[0].status = "DRAFT";
  assert.throws(
    () =>
      buildAttachmentTargets({
        sourceReport,
        factReport,
        workflowTask: { id: 17, version: 3 },
      }),
    /attachmentOwners\.financeFactId/u,
  );
});

test("attachment report batch binds exact dataset identity and registered target policy", () => {
  const local = reports();
  const resolvedLocal = validateAttachmentReportBatch({
    ...local,
    targetConfirmation: manualAcceptanceTargetConfirmation(local.factReport),
    targetAttestation: undefined,
  });
  assert.equal(resolvedLocal.policy.target, "local-dev");

  const target = CUSTOMER_TRIAL_133_TARGET;
  const backendURL = "https://demo.yoyoosun.net";
  const remoteRuntime = {
    environment: "remote",
    customerKey: "yoyoosun",
    configRevision: CUSTOMER_TRIAL_133_CONFIG_REVISION,
    configProductVersion: CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
    configApplyPurpose: CUSTOMER_TRIAL_133_CONFIG_APPLY_PURPOSE,
    configDatasetVersion: CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION,
    configTarget: CUSTOMER_TRIAL_133_TARGET,
    source: "active_customer_config_revision",
    targetAttestation: {
      source: "out-of-band",
      release: "929ec0b3a563bec0796274d033a97277519bcb51",
      migration: "20260927100348",
    },
  };
  const remote = reports({ target, backendURL, runtime: remoteRuntime });
  assert.throws(
    () => validateAttachmentReportBatch(remote),
    /MANUAL_ACCEPTANCE_TARGET_CONFIRM/u,
  );
  const targetConfirmation = `APPLY_SIMULATED_MANUAL_ACCEPTANCE_DATA:${CUSTOMER_TRIAL_133_TARGET}:${CURRENT_MANUAL_ACCEPTANCE_DATA_VERSION}:${CURRENT_MANUAL_ACCEPTANCE_RUN_ID}`;
  assert.throws(
    () => validateAttachmentReportBatch({ ...remote, targetConfirmation }),
    /attestation is required/u,
  );
  const targetAttestation = {
    target,
    origin: backendURL,
    customerKey: "yoyoosun",
    environment: "prod",
    release: "929ec0b3a563bec0796274d033a97277519bcb51",
    migration: "20260927100348",
    debug: {
      seedEnabled: false,
      seedAllowed: false,
      cleanupEnabled: false,
      cleanupAllowed: false,
      businessDataClearEnabled: false,
      businessDataClearAllowed: false,
    },
  };
  const resolvedRemote = validateAttachmentReportBatch({
    ...remote,
    targetConfirmation,
    targetAttestation,
  });
  assert.equal(resolvedRemote.policy.target, target);
  assert.equal(
    resolvedRemote.attestation.release,
    "929ec0b3a563bec0796274d033a97277519bcb51",
  );

  const wrongBatch = reports();
  wrongBatch.taskReport.runId = "OTHER-RUN";
  assert.throws(
    () => validateAttachmentReportBatch(wrongBatch),
    /same dataset batch/u,
  );
});

test("attachment batch rejects local and 133 database drift before report acceptance", () => {
  const local = reports();
  const localDrift = structuredClone(local);
  localDrift.sourceReport.databaseName =
    "plush_erp_acceptance_20260716_other_dev";
  assert.throws(
    () =>
      validateAttachmentReportBatch({
        ...localDrift,
        targetConfirmation: manualAcceptanceTargetConfirmation(
          local.factReport,
        ),
      }),
    /same dataset batch/u,
  );

  const remote = reports({
    target: CUSTOMER_TRIAL_133_TARGET,
    backendURL: "https://demo.yoyoosun.net",
  });
  remote.factReport.databaseName = "plush_erp_uat_wrong";
  assert.throws(
    () => validateAttachmentReportBatch(remote),
    /same dataset batch|databaseName/u,
  );
});

test("attachment targets reject legacy generic-method fact reports", () => {
  const sourceReport = {
    referenceRecords: { salesOrders: [{ id: 11, items: Array(25).fill({}) }] },
    steps: [
      { target: "purchase_order", id: 12 },
      { target: "outsourcing_order", id: 13 },
      { target: "bom_version", id: 14 },
    ],
  };
  assert.throws(
    () =>
      buildAttachmentTargets({
        sourceReport,
        factReport: {
          operationalSteps: [
            {
              steps: [
                { method: "create_production_fact", id: 15 },
                { method: "create_finance_fact", id: 16 },
              ],
            },
          ],
        },
        workflowTask: { id: 17, version: 3 },
      }),
    /source-driven-operational-facts-v1/u,
  );
});

test("attachment workflow target uses only the same-batch ready trial PMC task", () => {
  const batch = { taskCode: "YS-V10-JH-01" };
  const payload = {};
  const tasks = [
    ...[
      "production_scheduling",
      "production_exception",
      "shipment_finance_approval",
      "shipment_release",
    ].map((task_group, index) => ({
      id: index + 1,
      task_group,
      task_status_key: "ready",
      owner_role_key: "pmc",
      task_code: batch.taskCode,
      source_type: null,
      source_id: null,
      payload,
    })),
    {
      id: 4,
      task_group: "trial_pmc_work",
      task_status_key: "blocked",
      owner_role_key: "pmc",
      task_code: batch.taskCode,
      source_type: null,
      source_id: null,
      payload,
    },
    {
      id: 5,
      task_group: "trial_pmc_work",
      task_status_key: "ready",
      owner_role_key: "pmc",
      task_code: batch.taskCode,
      source_type: null,
      source_id: 999999,
      payload,
    },
    {
      id: 6,
      task_group: "trial_pmc_work",
      task_status_key: "ready",
      owner_role_key: "pmc",
      task_code: batch.taskCode,
      source_type: null,
      source_id: null,
      payload,
    },
  ];
  assert.equal(selectAttachmentWorkflowTask(tasks, batch)?.id, 6);
  assert.equal(
    selectAttachmentWorkflowTask(tasks.slice(0, 5), batch),
    undefined,
  );
  assert.equal(
    selectAttachmentWorkflowTask(
      [{ ...tasks.at(-1), task_code: "OTHER-TASK" }],
      batch,
    ),
    undefined,
  );
});
