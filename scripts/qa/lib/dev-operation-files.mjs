import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import path from "node:path";

function ensureDirectory(directory, label) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stats = lstatSync(directory);
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    throw new Error(`${label} operation directory is invalid`);
  }
}

export function readPrivateJson(file, label, maxBytes) {
  const stats = lstatSync(file);
  if (
    !stats.isFile() ||
    stats.isSymbolicLink() ||
    stats.size > maxBytes
  ) {
    throw new Error(`${label} operation record is invalid`);
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

export function writePrivateJson(file, value, label, { overwrite = false } = {}) {
  ensureDirectory(path.dirname(file), label);
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  let descriptor;
  try {
    descriptor = openSync(temporary, "wx", 0o600);
    writeFileSync(descriptor, `${JSON.stringify(value, null, 2)}\n`);
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    if (!overwrite && existsSync(file)) {
      throw new Error(`${label} operation record already exists`);
    }
    renameSync(temporary, file);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export function operationFile(store, operationId, label = "") {
  if (!UUID_PATTERN.test(String(operationId || ""))) {
    throw new Error((label ? label + " " : "") + "operation id is invalid");
  }
  return path.join(store, "operations", `${operationId}.json`);
}

export function idempotencyFile(store, idempotencyKey, pattern) {
  if (!pattern.test(String(idempotencyKey || ""))) {
    throw new Error("idempotency key is invalid");
  }
  return path.join(
    store,
    "idempotency",
    `${createHash("sha256").update(idempotencyKey).digest("hex")}.json`,
  );
}
