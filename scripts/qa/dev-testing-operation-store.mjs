import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readdirSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { pressureDataScale } from "../../web/src/dev-workbench/config/devPressureData.mjs";
import {
  BUSINESS_CHAIN_RULE_ACTION,
  requireBusinessChainRuleKey,
} from "./lib/business-chain-rule-contract.mjs";
import { assertExactKeys, assertSafeText, validateRepository } from "./lib/dev-operation-record.mjs";
import { NAMED_WEB_RULE_ACTION, requireNamedWebRule, validateNamedWebRuleId } from "./lib/named-web-rule-contract.mjs";
import { readPrivateJson, writePrivateJson, UUID_PATTERN, operationFile } from "./lib/dev-operation-files.mjs";

export const DEV_TESTING_OPERATION_SCHEMA = "plush.dev-qa-testing-operation/v1";
export const DEV_TESTING_ACTIONS = Object.freeze([
  "fast",
  "role-access",
  "field-linkage",
  "business-consistency",
  "rpc-examples",
  BUSINESS_CHAIN_RULE_ACTION,
  NAMED_WEB_RULE_ACTION,
  "production-cycle",
  "pressure-quick",
  "pressure-capacity",
]);
export const DEV_TESTING_OPERATION_ACTIVE_STATUSES = Object.freeze([
  "queued",
  "running",
]);
export const DEV_TESTING_OPERATION_TERMINAL_STATUSES = Object.freeze([
  "completed",
  "failed",
  "blocked",
  "not_proven",
]);
export const DEV_TESTING_OPERATION_STAGES = Object.freeze([
  "queued",
  "running",
  "identity-check",
  "finished",
]);

const IDEMPOTENCY_PATTERN =
  /^testing:(fast|role-access|field-linkage|business-consistency|rpc-examples|chain-rules|named-web|production-cycle|pressure-quick|pressure-capacity):([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/u;
const HASH_PATTERN = /^[0-9a-f]{64}$/u;
const MAX_RECORD_BYTES = 64 * 1024;
const STAGE_INDEX = new Map(
  DEV_TESTING_OPERATION_STAGES.map((stage, index) => [stage, index]),
);
const STATUS_TRANSITIONS = Object.freeze({
  queued: new Set(["running", "failed", "not_proven"]),
  running: new Set([
    "running",
    "completed",
    "failed",
    "blocked",
    "not_proven",
  ]),
  completed: new Set(),
  failed: new Set(),
  blocked: new Set(),
  not_proven: new Set(),
});

export function validateDevTestingOperation(operation) {
  assertExactKeys(
    operation,
    [
      "action",
      ...(Object.hasOwn(operation, "dataScale") ? ["dataScale"] : []),
      ...(Object.hasOwn(operation, "chainKey") ? ["chainKey"] : []),
      ...(Object.hasOwn(operation, "proposalId") ? ["proposalId"] : []),
      ...(Object.hasOwn(operation, "testId") ? ["testId"] : []),
      "createdAt",
      "exitCode",
      "finishedAt",
      "id",
      "idempotencyKey",
      "message",
      "outcome",
      "repository",
      "revision",
      "schemaVersion",
      "stage",
      "status",
      "updatedAt",
    ],
    "testing operation",
  );
  const keyMatch = IDEMPOTENCY_PATTERN.exec(
    String(operation.idempotencyKey || ""),
  );
  if (
    operation.schemaVersion !== DEV_TESTING_OPERATION_SCHEMA ||
    !UUID_PATTERN.test(String(operation.id || "")) ||
    !DEV_TESTING_ACTIONS.includes(operation.action) ||
    keyMatch?.[1] !== operation.action ||
    !Object.hasOwn(STATUS_TRANSITIONS, operation.status) ||
    !STAGE_INDEX.has(operation.stage) ||
    !Number.isSafeInteger(operation.revision) ||
    operation.revision < 1 ||
    Number.isNaN(Date.parse(operation.createdAt)) ||
    Number.isNaN(Date.parse(operation.updatedAt))
  ) {
    throw new Error("testing operation is invalid");
  }
  if (Object.hasOwn(operation, "dataScale")) {
    if (!operation.action.startsWith("pressure-")) throw new Error("data scale only applies to pressure actions");
    pressureDataScale(operation.dataScale);
  }
  if (operation.action === BUSINESS_CHAIN_RULE_ACTION) {
    requireBusinessChainRuleKey(operation.chainKey);
  } else if (Object.hasOwn(operation, "chainKey")) {
    throw new Error("chain scope only applies to chain rules");
  }
  if (operation.action === NAMED_WEB_RULE_ACTION) validateNamedWebRuleId(operation.testId);
  else if (Object.hasOwn(operation, "testId")) throw new Error("test identifier only applies to named web checks");
  if (operation.action === "production-cycle" ? typeof operation.proposalId !== "string" || !HASH_PATTERN.test(operation.proposalId) : Object.hasOwn(operation,"proposalId")) throw new Error("invalid flow proposal");
  validateRepository(operation.repository, "testing");
  assertSafeText(operation.message, "testing operation message");
  const terminal = DEV_TESTING_OPERATION_TERMINAL_STATUSES.includes(
    operation.status,
  );
  if (
    (terminal &&
      (operation.stage !== "finished" ||
        Number.isNaN(Date.parse(operation.finishedAt)))) ||
    (!terminal && operation.finishedAt !== null) ||
    (operation.status === "completed" &&
      (operation.outcome !== "passed" || operation.exitCode !== 0)) ||
    (operation.status === "blocked" &&
      (operation.outcome !== "blocked" || operation.exitCode !== 2)) ||
    (!["completed", "blocked"].includes(operation.status) &&
      operation.outcome !== null) ||
    (operation.exitCode !== null &&
      (!Number.isSafeInteger(operation.exitCode) ||
        operation.exitCode < 0 ||
        operation.exitCode > 255))
  ) {
    throw new Error("testing operation state is inconsistent");
  }
  return operation;
}

export function resolveDevTestingOperationStore(repoRoot) {
  return path.join(
    path.resolve(repoRoot || process.cwd()),
    "output",
    "dev-workbench",
    "testing-operations",
  );
}

export function readDevTestingOperation(store, operationId) {
  return validateDevTestingOperation(
    readPrivateJson(operationFile(store, operationId, "testing"), "testing", MAX_RECORD_BYTES),
  );
}

function devTestingOperationIDs(store) {
  const directory = path.join(store, "operations");
  if (!existsSync(directory)) return [];
  const stats = lstatSync(directory);
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    throw new Error("testing operation list directory is invalid");
  }
  return readdirSync(directory)
    .map((entry) => entry.replace(/\.json$/u, ""))
    .filter((id) => UUID_PATTERN.test(id));
}

export function listDevTestingOperations(store, { limit = 100 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error("testing operation list limit is invalid");
  }
  return devTestingOperationIDs(store)
    .map((id) => readDevTestingOperation(store, id))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, limit);
}

export function readDevTestingOperationByIdempotencyKey(
  store,
  idempotencyKey,
) {
  if (!IDEMPOTENCY_PATTERN.test(String(idempotencyKey || ""))) {
    throw new Error("testing idempotency key is invalid");
  }
  let match = null;
  for (const id of devTestingOperationIDs(store)) {
    const operation = readDevTestingOperation(store, id);
    if (operation.idempotencyKey !== idempotencyKey) continue;
    if (match) throw new Error("testing idempotency key identifies multiple stored operations");
    match = operation;
  }
  return match;
}

export function createOrReuseDevTestingOperation(
  store,
  {
    action,
    idempotencyKey,
    dataScale,
    chainKey,
    testId,
    proposalId,
    repository,
    operationId = randomUUID(),
    now = new Date().toISOString(),
  },
) {
  if (!DEV_TESTING_ACTIONS.includes(action) || IDEMPOTENCY_PATTERN.exec(String(idempotencyKey || ""))?.[1] !== action) {
    throw new Error("testing operation intent is invalid");
  }
  if (action.startsWith("pressure-")) pressureDataScale(dataScale);
  else if (dataScale !== undefined) throw new Error("data scale only applies to pressure actions");
  if (action === BUSINESS_CHAIN_RULE_ACTION) requireBusinessChainRuleKey(chainKey);
  else if (chainKey !== undefined) throw new Error("chain scope only applies to chain rules");
  if (action === NAMED_WEB_RULE_ACTION) requireNamedWebRule(testId);
  else if (testId !== undefined) throw new Error("test identifier only applies to named web checks");
  if (action === "production-cycle" ? typeof proposalId !== "string" || !HASH_PATTERN.test(proposalId) : proposalId !== undefined) throw new Error("invalid flow proposal");
  const existing = readDevTestingOperationByIdempotencyKey(store, idempotencyKey);
  if (existing) {
    if (existing.action !== action || existing.dataScale !== dataScale || existing.chainKey !== chainKey || existing.testId !== testId || existing.proposalId !== proposalId) throw new Error("testing idempotency intent mismatch");
    return { operation: existing, reused: true };
  }
  const operation = validateDevTestingOperation({
    schemaVersion: DEV_TESTING_OPERATION_SCHEMA,
    id: operationId,
    idempotencyKey,
    action,
    ...(action.startsWith("pressure-") ? { dataScale } : {}),
    ...(action === BUSINESS_CHAIN_RULE_ACTION ? { chainKey } : {}),
    ...(action === NAMED_WEB_RULE_ACTION ? { testId } : {}),
    ...(action === "production-cycle" ? { proposalId } : {}),
    repository,
    status: "queued",
    stage: "queued",
    outcome: null,
    exitCode: null,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
    message: "固定验证任务已进入队列",
  });
  writePrivateJson(operationFile(store, operation.id, "testing"), operation, "testing");
  return { operation, reused: false };
}

export function transitionDevTestingOperation(
  store,
  operationId,
  {
    status,
    stage,
    message,
    outcome = null,
    exitCode = null,
    now = new Date().toISOString(),
  },
) {
  const current = readDevTestingOperation(store, operationId);
  if (!STATUS_TRANSITIONS[current.status].has(status)) {
    throw new Error(
      `testing operation transition is invalid: ${current.status} -> ${status}`,
    );
  }
  if (
    !STAGE_INDEX.has(stage) ||
    (status === "running" &&
      STAGE_INDEX.get(stage) < STAGE_INDEX.get(current.stage)) ||
    (DEV_TESTING_OPERATION_TERMINAL_STATUSES.includes(status) &&
      stage !== "finished")
  ) {
    throw new Error("testing operation stage transition is invalid");
  }
  assertSafeText(message, "testing operation transition message");
  const next = validateDevTestingOperation({
    ...current,
    status,
    stage,
    message,
    outcome,
    exitCode,
    revision: current.revision + 1,
    updatedAt: now,
    finishedAt: DEV_TESTING_OPERATION_TERMINAL_STATUSES.includes(status)
      ? now
      : null,
  });
  writePrivateJson(operationFile(store, operationId, "testing"), next, "testing", {
    overwrite: true,
  });
  return next;
}
