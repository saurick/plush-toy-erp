import assert from "node:assert/strict";
import test from "node:test";

import {
  CAPACITY_DATASET_SCHEMA,
  CAPACITY_DATASET_TARGETS,
  CAPACITY_DATASET_VERSION,
  buildCapacityDatasetSQL,
  capacityDatasetConfirmation,
  capacityDatasetTargets,
  runCapacityDataset,
} from "./capacity-dataset.mjs";

const databaseName = "plush_erp_capacity_20260728_fixture";
const databaseURL =
  `postgres://postgres:secret@127.0.0.1:55432/${databaseName}?sslmode=disable`;

test("capacity SQL stays simulated, fixed-size, and leaves Fact rows draft", () => {
  const sql = buildCapacityDatasetSQL({
    taskSourceID: 77,
    taskSourceType: "capacity_fixture",
  });
  assert.match(sql, /SIM-CAP-V1-/u);
  assert.doesNotMatch(sql, /'OTHER'/u);
  assert.match(sql, /'CUSTOMER'/u);
  assert.match(sql, /SELECT p\.id, sku\.id, u\.id\s+INTO production_product_id, production_sku_id, production_unit_id/u);
  assert.match(sql, /JOIN product_skus sku ON sku\.product_id = p\.id AND sku\.is_active/u);
  assert.match(sql, /IF production_sku_id IS NULL THEN\s+RAISE EXCEPTION/u);
  assert.match(sql, /'PRODUCT',\s+production_product_id,\s+production_sku_id,/u);
  assert.match(sql, /SELECT id INTO finance_customer_id\s+FROM customers\s+WHERE is_active\s+ORDER BY id\s+LIMIT 1/u);
  assert.match(sql, /'CUSTOMER',\s+finance_customer_id,/u);
  assert.doesNotMatch(sql, /'POSTED'|INSERT INTO customers/u);
  assert.match(sql, /'DUE_ON_OCCURRENCE'/u);
  assert.match(sql, /due_at/u);
  assert.doesNotMatch(sql, /simulated_only|real_customer_data|trial_task/u);
  assert.match(sql, /'DRAFT'/u);
  assert.match(sql, /'production_ready'/u);
  assert.deepEqual([...sql.matchAll(/\bUPDATE\s+([^\n;]+)/gu)].map((match) => match[1]), [
    'SET last_value = workflow_task_number_counters.last_value + EXCLUDED.last_value',
  ]);
  assert.doesNotMatch(sql, /\bDELETE\b|INSERT INTO business_attachments/u);
  assert.match(sql, /INSERT INTO workflow_tasks \(\s*task_no,/u);
  assert.match(sql, /RETURNING last_value - task_number_count INTO task_number_base/u);
  for (const minimum of Object.values(CAPACITY_DATASET_TARGETS).filter((value) => value !== CAPACITY_DATASET_TARGETS.attachments)) {
    assert.match(sql, new RegExp(String(minimum), "u"));
  }
});

test("capacity dataset binds confirmation, database identity, and post-load counts", () => {
  let executed = "";
  let reads = 0;
  const report = runCapacityDataset({
    confirmation: capacityDatasetConfirmation(databaseName),
    databaseName,
    databaseURL,
    generatedAt: new Date("2026-07-28T00:00:00Z"),
    taskSourceID: 77,
    runtime: {
      attachments: () => {},
      execute: (sql) => {
        executed = sql;
      },
      counts: () => {
        reads += 1;
        return reads === 1
          ? {
              workflowTasks: 100,
              productionFacts: 100,
              financeFacts: 100,
              attachments: 10,
            }
          : {
              ...CAPACITY_DATASET_TARGETS,
              capacityTasks: 4900,
              capacityAttachmentOwnerID: 77,
              postedCapacityProductionFacts: 0,
              postedCapacityFinanceFacts: 0,
            };
      },
    },
  });
  assert.equal(report.schemaVersion, CAPACITY_DATASET_SCHEMA);
  assert.equal(report.status, "passed");
  assert.equal(report.datasetVersion, CAPACITY_DATASET_VERSION);
  assert.match(report.datasetHash, /^[0-9a-f]{64}$/u);
  assert.equal(report.databaseRunIdentity, "capacity:20260728_fixture");
  assert.equal(report.factBoundary.capacityFactsRemainDraft, true);
  assert.equal(report.factBoundary.postsInventoryOrLedger, false);
  assert.equal(report.containsSecrets, false);
  assert.match(executed, /BEGIN;/u);
});

test("capacity dataset rejects long-lived, remote, unconfirmed, and invalid source identities", () => {
  const runtime = {
    execute: () => {},
    counts: () => ({
      ...CAPACITY_DATASET_TARGETS,
      capacityTasks: 1,
      capacityAttachmentOwnerID: 1,
      postedCapacityProductionFacts: 0,
      postedCapacityFinanceFacts: 0,
    }),
  };
  assert.throws(
    () =>
      runCapacityDataset({
        confirmation: "yes",
        databaseName,
        databaseURL,
        runtime,
      }),
    /confirmation/u,
  );
  assert.throws(
    () =>
      runCapacityDataset({
        confirmation: capacityDatasetConfirmation(databaseName),
        databaseName,
        databaseURL: databaseURL.replace("127.0.0.1", "192.168.0.133"),
        runtime,
      }),
    /loopback/u,
  );
  assert.throws(
    () =>
      capacityDatasetConfirmation("plush_erp"),
    /exact capacity database/u,
  );
  assert.throws(
    () => buildCapacityDatasetSQL({ taskSourceID: 0 }),
    /positive integer/u,
  );
});

test("data volume is allowlisted independently of load and verifies the selected scale", () => {
  assert.equal(capacityDatasetTargets("growth").workflowTasks, 15000);
  assert.match(buildCapacityDatasetSQL({ taskSourceID: 1, dataScale: "volume" }), /50000/u);
  assert.throws(() => buildCapacityDatasetSQL({ taskSourceID: 1, dataScale: "unbounded" }));
  assert.throws(() => runCapacityDataset({ confirmation: capacityDatasetConfirmation(databaseName), databaseName, databaseURL,
    dataScale: "growth", runtime: { execute: () => {}, attachments: () => {}, counts: () => ({ ...CAPACITY_DATASET_TARGETS }) } }), /15000/u);
});
