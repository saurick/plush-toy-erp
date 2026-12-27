import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runMainChainAcceptancePlan } from "./main-chain-acceptance-plan.mjs";

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

test("main-chain acceptance plan writes plan-only evidence without runtime effects", (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "main-chain-acceptance-plan-"));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const result = runMainChainAcceptancePlan({ out });

  assert.equal(result.report.scenario, "erp-acceptance-plan");
  assert.equal(result.report.mode, "plan-only");
  assert.equal(result.report.simulatedOnly, true);
  assert.equal(result.report.writesDatabase, false);
  assert.equal(result.report.callsBackend, false);
  assert.equal(result.report.realCustomerImport, false);
  assert.equal(result.report.finalDecision.canExecuteRealImport, false);
  assert.equal(result.report.finalDecision.canReplaceDomainTests, false);
  assert.equal(
    result.report.finalDecision.canProveLocalTechnicalAcceptance,
    false,
  );
  const facts = result.report.phases.find((phase) => phase.key === "fact-foundation");
  assert(facts);
  assert(facts.commands.includes(
    "pnpm --dir web smoke:purchase-receipt-real-write --accept-persistent-test-data",
  ));
  assert(result.report.phases.some((phase) => phase.key === "mobile-workflow"));
  const rolePhase = result.report.phases.find(
    (phase) => phase.key === "roles-and-seed",
  );
  assert(rolePhase);
  assert(
    rolePhase.commands.some((command) =>
      command.includes(
        "ERP_ROLE_DEMO_PASSWORD='replace-with-local-demo-password'",
      ),
    ),
  );
  assert.doesNotMatch(JSON.stringify(rolePhase.commands), /12345678/u);
  const frontendPhase = result.report.phases.find(
    (phase) => phase.key === "frontend-regression",
  );
  assert(frontendPhase);
  assert.doesNotMatch(JSON.stringify(frontendPhase.commands), /12345678/u);
  assert(fs.existsSync(result.jsonPath));
  assert(fs.existsSync(result.mdPath));

  const persisted = JSON.parse(fs.readFileSync(result.jsonPath, "utf8"));
  assert.equal(persisted.mode, "plan-only");
  assert.equal(persisted.noWriteToolRuns.length, 0);
});

test("main-chain acceptance plan report tools stay no-write and print the retired operational apply contract", (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "main-chain-acceptance-tools-"));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const result = runMainChainAcceptancePlan({ out, runReportTools: true });

  assert.equal(result.report.mode, "report-with-no-write-tools");
  assert.equal(result.report.writesDatabase, false);
  assert.equal(result.report.callsBackend, false);
  assert(
    result.report.noWriteToolRuns.some(
      (run) => run.key === "trial-simulated-data" && run.status === "PASS",
    ),
  );
  assert(
    result.report.noWriteToolRuns.some(
      (run) =>
        run.key === "operational-fact-simulated-closure-input-template" &&
        run.status === "PASS",
    ),
  );
  assert(
    result.report.noWriteToolRuns.some(
      (run) =>
        run.key === "mobile-workflow-simulated-closure" &&
        run.status === "PASS",
    ),
  );
});

test("main-chain acceptance plan CLI rejects apply mode", () => {
  const result = spawnSync(
    process.execPath,
    ["scripts/qa/main-chain-acceptance-plan.mjs", "--apply"],
    {
      cwd: ROOT_DIR,
      encoding: "utf8",
    },
  );

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not supported by main-chain-acceptance-plan/);
});
