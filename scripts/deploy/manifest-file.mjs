import { randomUUID } from "node:crypto";
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync,
  readFileSync, unlinkSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { stableStringify } from "../lib/stable-json.mjs";

function readManifestFile(file, label) {
  const initial = lstatSync(file, { bigint: true });
  if (!initial.isFile()) {
    throw new Error(`${label} manifest output is not a plain file`);
  }
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (opened.dev !== initial.dev || opened.ino !== initial.ino || !opened.isFile()) {
      throw new Error(`${label} manifest output changed before reading`);
    }
    return JSON.parse(readFileSync(fd, "utf8"));
  } finally {
    closeSync(fd);
  }
}

export function writeManifestFile(file, manifest, label, validate, readExisting = readManifestFile) {
  validate(manifest);

  function reuse() {
    const existing = validate(readExisting(file, label));
    if (stableStringify(existing) !== stableStringify(manifest)) {
      throw new Error(`${label} manifest already exists with different content`);
    }
    return { path: file, reused: true };
  }
  if (lstatSync(file, { throwIfNoEntry: false })) return reuse();
  const content = `${JSON.stringify(manifest, null, 2)}\n`;
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const descriptor = openSync(temporary, "wx", 0o600);
  try {
    try {
      writeFileSync(descriptor, content);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    // 只在目标名仍空闲时发布完整文件。竞争失败的一方按原合同核对胜出清单。
    try {
      linkSync(temporary, file);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      return reuse();
    }
  } finally {
    unlinkSync(temporary);
  }
  const directory = openSync(path.dirname(file), "r");
  try {
    fsyncSync(directory);
  } finally {
    closeSync(directory);
  }
  return { path: file, reused: false };
}
