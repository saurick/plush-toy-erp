import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import test from "node:test";

import {
  exceptionFlowConfirmation,
  parseExceptionFlowArgs,
  resolveExceptionFlowReportPath,
} from "./exception-flow-real-write-browser.mjs";
import {
  LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA,
  allocateLocalAcceptanceWebEndpoint,
  allocateLocalAcceptancePorts,
  assertLoggedServiceAlive,
  buildLocalAcceptanceLifecycleIdentity,
  buildAcceptanceProgram,
  inspectLocalAcceptanceBackendLog,
  localAcceptanceExceptionReportPath,
  parseManualAcceptanceCoreReferenceSeedReadback,
  runLocalAcceptanceLifecycle,
} from "./local-acceptance-lifecycle.mjs";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

test("local acceptance lifecycle reads the exact V7 core reference contract", () => {
  const output = [
    "core demo seed completed prefix=YS10 units=8 materials=0 products=0 warehouses=4 processes=0 bom_headers=0",
    "simulated_only=true real_customer_import=false no_direct_fact_posting=true",
    "references_only=true scenario_references=false exact_allowlist=true materials=0 products=0 processes=0 bom_headers=0",
  ].join("\n");
  assert.deepEqual(parseManualAcceptanceCoreReferenceSeedReadback(output), {
    units: 8,
    warehouses: 4,
  });
  assert.throws(
    () =>
      parseManualAcceptanceCoreReferenceSeedReadback(
        output.replace("units=8", "units=1"),
      ),
    /core reference seed readback failed/u,
  );
  assert.throws(
    () =>
      parseManualAcceptanceCoreReferenceSeedReadback(
        output.replace("references_only=true", "references_only=false"),
      ),
    /core reference seed readback failed/u,
  );
});

test("local acceptance lifecycle rejects rate limits and committed transaction rollbacks in backend logs", () => {
  assert.deepEqual(inspectLocalAcceptanceBackendLog("clean backend log\n"), {
    passed: true,
    rateLimitCount: 0,
    committedTransactionRollbackCount: 0,
  });
  assert.deepEqual(
    inspectLocalAcceptanceBackendLog(
      [
        '{"code":429,"message":"too many requests"}',
        "rollback ent tx failed err=sql: transaction has already been committed or rolled back",
        "rollback ent tx failed err=sql: transaction has already been committed or rolled back",
      ].join("\n"),
    ),
    {
      passed: false,
      rateLimitCount: 1,
      committedTransactionRollbackCount: 2,
    },
  );
});

test("local acceptance lifecycle keeps the cloned-write report inside the exception-flow evidence root", () => {
  const identity = buildLocalAcceptanceLifecycleIdentity({
    commit: COMMIT,
    runID: "final-run",
  });
  const datasetOutputRoot = path.resolve(
    "output/qa/manual-acceptance/datasets/lifecycle/final-run",
  );
  const reportPath = localAcceptanceExceptionReportPath(datasetOutputRoot);
  const backendURL = "http://127.0.0.1:18323";
  const options = parseExceptionFlowArgs(
    [
      "--base-url",
      "http://127.0.0.1:15210",
      "--backend-url",
      backendURL,
      "--database-name",
      identity.browserActionsDatabase,
      "--report",
      reportPath,
    ],
    {
      MANUAL_ACCEPTANCE_DEMO_PASSWORD: "unit-test-only-password",
      EXCEPTION_FLOW_BROWSER_CONFIRM: exceptionFlowConfirmation({
        backendURL,
        databaseName: identity.browserActionsDatabase,
      }),
    },
  );

  assert.equal(resolveExceptionFlowReportPath(reportPath), reportPath);
  assert.equal(options.databaseName, identity.browserActionsDatabase);
  assert.equal(
    path.relative(datasetOutputRoot, reportPath),
    "2026.12.29-v10/local/browser-actions/report.json",
  );
});

test("local acceptance lifecycle reserves the web port from the canonical auxiliary range", async () => {
  const candidates = [8300, 15_210, 44_001];
  const roots = [];
  const result = await allocateLocalAcceptancePorts("/repo", {
    loadPorts(repoRoot) {
      roots.push(repoRoot);
      return { auxStart: 15_200 };
    },
    findAvailableAuxPort: async (ports) => ports.auxStart + 10,
    allocateUnrestrictedPort: async () => candidates.shift(),
  });

  assert.deepEqual(roots, ["/repo"]);
  assert.deepEqual(result, {
    httpPort: 44_001,
    webPort: 15_210,
  });
  assert.deepEqual(candidates, []);
});

test("local acceptance lifecycle refreshes the web endpoint and requires its own live child", async () => {
  const endpoint = await allocateLocalAcceptanceWebEndpoint("/repo", {
    loadPorts: () => ({ auxStart: 15_200 }),
    findAvailableAuxPort: async () => 15_207,
  });
  assert.deepEqual(endpoint, {
    webPort: 15_207,
    webURL: "http://127.0.0.1:15207",
  });
  assert.equal(
    assertLoggedServiceAlive({ child: { exitCode: null } }, "acceptance web"),
    true,
  );
  assert.throws(
    () =>
      assertLoggedServiceAlive({ child: { exitCode: 1 } }, "acceptance web"),
    /acceptance web exited before readiness/u,
  );
  assert.throws(
    () =>
      assertLoggedServiceAlive(
        { child: { exitCode: null, signalCode: "SIGTERM" } },
        "acceptance web",
      ),
    /acceptance web exited before readiness/u,
  );
});

function fakeRuntime({ failAt = "", residual = "" } = {}) {
  const events = [];
  const existing = new Set();
  let backend = false;
  let web = false;
  const invoke = async (name, result = undefined) => {
    events.push(name);
    if (failAt === name) throw new Error(`${name} failed`);
    return result;
  };
  return {
    events,
    async preflight() {
      return invoke("preflight", {
        sourceClean: true,
        commitVerified: true,
        target: "registered-dev",
      });
    },
    async databaseExists(name) {
      events.push(`exists:${name}`);
      return existing.has(name);
    },
    async createDatabase(name) {
      await invoke(`create:${name}`);
      existing.add(name);
    },
    async migrateDatabase(name) {
      return invoke(`migrate:${name}`, {
        currentMigration: "20260726174057",
        pending: 0,
      });
    },
    async startBackend(name) {
      await invoke(`backend:start:${name}`);
      backend = true;
    },
    async verifyBackend(name) {
      return invoke(`backend:verify:${name}`, {
        runtimeIdentityProof: "matched-v1",
      });
    },
    async bootstrapFormalAccounts(name) {
      return invoke(`accounts:bootstrap:${name}`, {
        created: 10,
        verified: 0,
        accounts: 10,
        runtimeIdentityProof: "matched-v1",
      });
    },
    async activateCustomerConfig(name) {
      return invoke(`config:${name}`, {
        revision: "local-config-v1",
        protocolCount: 5,
      });
    },
    async seedCoreReferences(name) {
      return invoke(`seed:${name}`, { units: 1, warehouses: 4 });
    },
    async applyManualDataset(name) {
      return invoke(`dataset:${name}`, {
        ok: true,
        completedStages: 9,
        report: "output/dataset.json",
        dataVersion: "2026.12.29-v10",
        chainDataDigest: "a".repeat(64),
        chainVerificationDigest: "b".repeat(64),
        startedAt: "2026-07-28T00:01:00.000Z",
        completedAt: "2026-07-28T00:02:00.000Z",
        durationMs: 60_000,
        stageTimings: [
          {
            key: "core",
            status: "completed",
            startedAt: "2026-07-28T00:01:00.000Z",
            completedAt: "2026-07-28T00:01:01.000Z",
            durationMs: 1_000,
          },
        ],
      });
    },
    async startWeb() {
      await invoke("web:start");
      web = true;
    },
    async verifyWeb() {
      return invoke("web:verify");
    },
    async runManualBrowser() {
      return invoke("browser:manual", {
        passed: true,
        formalAccounts: 10,
        mobileAccounts: 9,
        pages: 51,
        report: "output/manual-browser.json",
      });
    },
    async stopBackend() {
      await invoke("backend:stop");
      backend = false;
    },
    async verifyBackendLogHygiene(name) {
      assert.equal(
        backend,
        false,
        "backend log must be closed before hygiene verification",
      );
      return invoke(`backend:logs:${name}`, {
        passed: true,
        rateLimitCount: 0,
        committedTransactionRollbackCount: 0,
      });
    },
    async cloneDatabase(source, target) {
      await invoke(`clone:${source}:${target}`);
      assert.equal(backend, false, "backend must stop before database clone");
      assert.equal(existing.has(source), true);
      existing.add(target);
    },
    async runExceptionBrowser(name) {
      return invoke(`browser:exception:${name}`, {
        passed: true,
        flows: 3,
        report: "output/exception-browser.json",
      });
    },
    async stopWeb() {
      await invoke("web:stop");
      web = false;
    },
    async dropDatabase(name) {
      await invoke(`drop:${name}`);
      if (residual === name) throw new Error("drop failed");
      existing.delete(name);
    },
    state() {
      return { backend, web, existing: [...existing] };
    },
  };
}

test("local acceptance lifecycle runs read-only evidence before cloned real writes and cleans both databases", async () => {
  const runtime = fakeRuntime();
  const report = await runLocalAcceptanceLifecycle({
    commit: COMMIT,
    generatedAt: new Date("2026-07-28T00:00:00Z"),
    runID: "20260728-delivery",
    runtime,
  });
  assert.equal(report.schemaVersion, LOCAL_ACCEPTANCE_LIFECYCLE_SCHEMA);
  assert.equal(report.status, "passed");
  assert.deepEqual(report.cleanup.residualDatabases, []);
  const accountBootstrapIndex = runtime.events.findIndex((item) =>
    item.startsWith("accounts:bootstrap:"),
  );
  const configIndex = runtime.events.findIndex((item) =>
    item.startsWith("config:"),
  );
  assert(accountBootstrapIndex < configIndex);
  const manualIndex = runtime.events.indexOf("browser:manual");
  const stopIndex = runtime.events.indexOf("backend:stop");
  const cloneIndex = runtime.events.findIndex((item) =>
    item.startsWith("clone:"),
  );
  const exceptionIndex = runtime.events.findIndex((item) =>
    item.startsWith("browser:exception:"),
  );
  const acceptanceLogIndex = runtime.events.findIndex((item) =>
    item.startsWith("backend:logs:plush_erp_acceptance_"),
  );
  const browserActionsLogIndex = runtime.events.findIndex(
    (item) =>
      item.startsWith("backend:logs:plush_erp_acceptance_") &&
      item.includes("browser_actions"),
  );
  assert(manualIndex < stopIndex);
  assert(stopIndex < acceptanceLogIndex);
  assert(acceptanceLogIndex < cloneIndex);
  assert(stopIndex < cloneIndex);
  assert(cloneIndex < exceptionIndex);
  assert(exceptionIndex < browserActionsLogIndex);
  assert.deepEqual(runtime.state(), {
    backend: false,
    web: false,
    existing: [],
  });
  assert.equal(report.boundary.customerUAT, false);
  assert.equal(report.evidence.dataset.durationMs, 60_000);
  assert.equal(report.evidence.dataset.stageTimings[0].key, "core");
  assert.deepEqual(report.evidence.backendLogs, {
    acceptance: {
      passed: true,
      rateLimitCount: 0,
      committedTransactionRollbackCount: 0,
    },
    browserActions: {
      passed: true,
      rateLimitCount: 0,
      committedTransactionRollbackCount: 0,
    },
  });
  assert.doesNotMatch(JSON.stringify(report), /password|postgres:\/\//iu);
});

test("task information scope runs all dataset stages and only its browser proof in one isolated database", async () => {
  const runtime = fakeRuntime();
  const runID = "task-information-volume";
  const identity = buildLocalAcceptanceLifecycleIdentity({ commit: COMMIT, runID, taskInformationOnly: true });
  assert.equal(identity.browserActionsDatabase, null);
  assert.equal(identity.confirmation, `RUN_LOCAL_ACCEPTANCE_LIFECYCLE:${identity.acceptanceDatabase}:task-information:${COMMIT}`);
  const apply = runtime.applyManualDataset;
  runtime.applyManualDataset = (name, profile) => {
    assert.equal(name, identity.acceptanceDatabase);
    assert.equal(profile, "volume");
    return apply(name);
  };
  runtime.runManualBrowser = async (dataset, options) => {
    assert.equal(dataset.completedStages, 9);
    assert.equal(options.taskInformationOnly, true);
    runtime.events.push("browser:task-information");
    return {
      scope: "task-information", passed: true, accounts: 11,
      taskInformationChecks: 22, shipments: 61, report: "output/task-information-report.json",
    };
  };
  const report = await runLocalAcceptanceLifecycle({
    commit: COMMIT, runID, runtime, sourceScaleProfile: "volume", taskInformationOnly: true,
  });
  assert.equal(report.status, "passed");
  assert.equal(report.scope, "task-information");
  assert.equal(report.sourceScaleProfile, "volume");
  assert.equal(report.databases.browserActions, null);
  assert.equal(report.boundary.exceptionBrowserBusinessWrites, false);
  assert.deepEqual(report.stages.find(({ stage }) => stage === "manual-browser-task-information"), {
    stage: "manual-browser-task-information", status: "passed", passed: true, accounts: 11,
    taskInformationChecks: 22, shipments: 61, report: "output/task-information-report.json",
  });
  assert.equal(runtime.events.some((event) => /clone:|browser_actions|browser:exception:/u.test(event)), false);
  assert.ok(runtime.events.indexOf("browser:task-information") < runtime.events.indexOf("backend:stop"));
  assert.equal(report.evidence.exceptionBrowser, null);
  assert.equal(report.cleanup.complete, true);
  assert.deepEqual(runtime.state(), { backend: false, web: false, existing: [] });
});

test("task information scope requires volume before starting any runtime operation", async () => {
  const runtime = fakeRuntime();
  await assert.rejects(
    runLocalAcceptanceLifecycle({ commit: COMMIT, runID: "task-information-light", runtime, taskInformationOnly: true }),
    /--task-information requires --source-scale-profile volume/u,
  );
  assert.deepEqual(runtime.events, []);
});

test("local acceptance lifecycle stops before the next stage and cleans children and databases after interruption", async () => {
  const controller = new AbortController();
  const runtime = fakeRuntime();
  runtime.runManualBrowser = async () => {
    controller.abort(new Error("interrupted by SIGTERM"));
    return { passed: true };
  };
  const report = await runLocalAcceptanceLifecycle({
    commit: COMMIT,
    runID: "interrupted",
    runtime,
    signal: controller.signal,
  });
  assert.equal(report.status, "failed");
  assert.match(report.failure, /interrupted by SIGTERM/u);
  assert.ok(report.stages.some(({ stage }) => stage === "interrupted"));
  assert.equal(report.cleanup.complete, true);
  assert.deepEqual(runtime.state(), { backend: false, web: false, existing: [] });
  assert.ok(!runtime.events.some((event) => event.startsWith("clone:")));
});

test("local acceptance lifecycle fails closed on backend log hygiene and still cleans the database", async () => {
  const identity = buildLocalAcceptanceLifecycleIdentity({
    commit: COMMIT,
    runID: "20260728-log-hygiene",
  });
  const runtime = fakeRuntime({
    failAt: `backend:logs:${identity.acceptanceDatabase}`,
  });
  const report = await runLocalAcceptanceLifecycle({
    commit: COMMIT,
    runID: "20260728-log-hygiene",
    runtime,
  });
  assert.equal(report.status, "failed");
  assert.deepEqual(report.cleanup.residualDatabases, []);
  assert.equal(runtime.state().backend, false);
  assert.equal(runtime.state().web, false);
  assert.equal(
    report.stages.some(
      (item) =>
        item.stage === "backend-log-hygiene-acceptance" &&
        item.status === "failed",
    ),
    true,
  );
  assert.equal(
    runtime.events.some((item) => item.startsWith("clone:")),
    false,
  );
});

test("local acceptance lifecycle cleans the acceptance database after a workflow failure", async () => {
  const identity = buildLocalAcceptanceLifecycleIdentity({
    commit: COMMIT,
    runID: "20260728-failure",
  });
  const runtime = fakeRuntime({
    failAt: `dataset:${identity.acceptanceDatabase}`,
  });
  const report = await runLocalAcceptanceLifecycle({
    commit: COMMIT,
    runID: "20260728-failure",
    runtime,
  });
  assert.equal(report.status, "failed");
  assert.deepEqual(report.cleanup.residualDatabases, []);
  assert.equal(runtime.state().backend, false);
  assert.equal(runtime.state().web, false);
  assert.equal(
    runtime.events.includes(`drop:${identity.acceptanceDatabase}`),
    true,
  );
});

test("local acceptance lifecycle retains failed dataset evidence through stage wrapping and cleanup", async () => {
  const runtime = fakeRuntime();
  const datasetEvidence = { ok: false, completedStages: 5, report: "output/dataset/apply-report.json" };
  runtime.applyManualDataset = async () => {
    const failure = new Error("manual acceptance dataset failed at facts");
    failure.datasetEvidence = datasetEvidence;
    throw failure;
  };
  const report = await runLocalAcceptanceLifecycle({ commit: COMMIT, runID: "dataset-failure", runtime });
  assert.equal(report.status, "failed");
  assert.deepEqual(report.evidence.dataset, datasetEvidence);
  assert.equal(report.cleanup.complete, true);
  assert.ok(report.stages.some((item) => item.stage === "manual-dataset-apply" && item.status === "failed"));
  assert.equal(runtime.events.includes("browser:manual"), false);
});

test("local acceptance lifecycle reports one exact residual database and fails closed", async () => {
  const identity = buildLocalAcceptanceLifecycleIdentity({
    commit: COMMIT,
    runID: "20260728-residual",
  });
  const runtime = fakeRuntime({
    residual: identity.browserActionsDatabase,
  });
  const report = await runLocalAcceptanceLifecycle({
    commit: COMMIT,
    runID: "20260728-residual",
    runtime,
  });
  assert.equal(report.status, "failed");
  assert.deepEqual(report.cleanup.residualDatabases, [
    identity.browserActionsDatabase,
  ]);
  assert.match(report.failure, /cleanup|residual/u);
});

test("成功只回收本次验收程序，失败、残留和替换均保留现场", (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "plush-acceptance-program-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const previous = path.join(dir, "plush-acceptance-server");
  fs.writeFileSync(previous, "previous");
  const build = () => buildAcceptanceProgram(dir, file => fs.writeFileSync(file, "new"));
  const success = {status: "passed", cleanup: {complete: true}};
  const dirs = fs.readdirSync(dir);
  assert.throws(() => buildAcceptanceProgram(dir, () => { throw new Error("interrupted"); }), /interrupted/u);
  assert.deepEqual(fs.readdirSync(dir), dirs);
  const one = build();
  assert.equal(one.finish(success), true);
  assert.equal(fs.existsSync(path.dirname(one.binary)), false);
  assert.equal(fs.readFileSync(previous, "utf8"), "previous");
  const two = build();
  assert.equal(two.finish({...success,status:"failed"}),false);
  assert.equal(two.finish({...success,cleanup:{complete:false}}),false);
  assert.equal(fs.existsSync(two.binary),true);
  fs.renameSync(two.binary, path.join(dir,"saved"));
  fs.writeFileSync(two.binary,"new");
  assert.throws(()=>two.finish(success),/发生变化/u);
  const three = build();
  fs.writeFileSync(path.join(path.dirname(three.binary),"evidence"),"keep");
  assert.throws(()=>three.finish(success),/发生变化/u);
});
