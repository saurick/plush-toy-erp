import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { RETENTION_DAYS } from "../output-retention-preview.mjs";

export const marker = ".plush-temp.json";
const day = 86400000;
const scope = /^output\/(qa|playwright|style-l1)\/(tmp-[\w-]{1,96})$/u;

const safeName = (name) =>
  /^(?:[\w-]{1,128}\.png|run\.log|report\.json|scenario-results\.json)$/u.test(
    name,
  ) && !/(?:fail|error)/iu.test(name);

function identity(file) {
  const info = fs.lstatSync(file);
  if (
    fs.realpathSync(file) !== file ||
    info.uid !== process.getuid() ||
    !info.isFile() ||
    info.nlink !== 1
  )
    throw new Error("临时文件身份异常");
  return [info.dev, info.ino, info.size, info.ctimeMs, info.mtimeMs];
}

function validScenarios(dir, kind, names) {
  if (kind === "style-l1" || names.includes("scenario-results.json")) {
    if (identity(path.join(dir, "scenario-results.json"))[2] > 1048576)
      return false;
    const rows = JSON.parse(
      fs.readFileSync(path.join(dir, "scenario-results.json"), "utf8"),
    );
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      !rows.every(
        (row) =>
          row.status === "passed" &&
          row.selectedCount === rows.length &&
          typeof row.name === "string" &&
          row.name,
      )
    )
      return false;
    const images = new Set(rows.map((row) => row.name + ".png"));
    if (
      images.size !== rows.length ||
      names.some(
        (name) => name !== "scenario-results.json" && !images.has(name),
      )
    )
      return false;
  }
  return true;
}

// 仅在新空目录登记。退出时只记录文件身份，不保存命令行、环境或内容。
export function registerTemporary(root, dir) {
  const relative = path.relative(root, dir);
  const match = scope.exec(relative);
  if (!match || fs.realpathSync(dir) !== dir || fs.readdirSync(dir).length)
    return;
  const info = fs.lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid()) return;
  const file = path.join(dir, marker);
  const entry = {
    schema: 1,
    relative,
    kind: match[1],
    owner: match[2],
    pid: process.pid,
    startedAt: Date.now(),
    status: "running",
  };
  fs.writeFileSync(file, JSON.stringify(entry), { flag: "wx", mode: 0o600 });
  const initial = identity(file);
  return (success) => {
    if (String(initial) !== String(identity(file)))
      throw new Error("登记已被替换");
    const names = fs
      .readdirSync(dir)
      .filter((name) => name !== marker)
      .sort();
    if (success && !names.length) {
      fs.unlinkSync(file);
      fs.rmdirSync(dir);
      return;
    }
    const finishedAt = Date.now();
    const record = {
      ...entry,
      finishedAt,
      status: success ? "review" : "failed",
      reviewAt: finishedAt + RETENTION_DAYS.failure * day,
    };
    if (
      success &&
      names.length <= 512 &&
      names.every((name) => safeName(name))
    ) {
      try {
        record.files = Object.fromEntries(
          names.map((name) => [name, identity(path.join(dir, name))]),
        );
        if (!validScenarios(dir, entry.kind, names))
          throw new Error("场景与截图未一一对应");
        record.status = "passed";
        record.imagesDue = finishedAt + RETENTION_DAYS.screenshot * day;
        record.reportsDue = finishedAt + RETENTION_DAYS.report * day;
      } catch {
        record.status = "review";
      }
    }
    const temp = file + "." + randomUUID();
    fs.writeFileSync(temp, JSON.stringify(record), { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, file);
  };
}

export function runTemporary(root, [kind, task, sep, program, ...args]) {
  if (
    !["qa", "playwright"].includes(kind) ||
    !/^[a-z][a-z0-9-]{0,47}$/u.test(task || "") ||
    sep !== "--" ||
    !program
  )
    throw new Error(
      "用法：--temporary <qa|playwright> <任务短名> -- <程序> [参数...]",
    );
  const base = path.join(root, "output", kind);
  for (const dir of [path.dirname(base), base]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
    if (
      fs.realpathSync(dir) !== dir ||
      fs.lstatSync(dir).uid !== process.getuid()
    )
      throw new Error("临时根目录异常");
  }
  const dir = fs.mkdtempSync(path.join(base, "tmp-ai-" + task + "-"));
  const finish = registerTemporary(root, dir);
  if (!finish) throw new Error("无法登记临时目录");
  console.error("本次临时目录", path.relative(root, dir));
  const child = spawnSync(program, args, {
    stdio: "inherit",
    env: { ...process.env, PLUSH_TEMP_OUTPUT_DIR: dir },
  });
  finish(child.status === 0);
  return { status: child.status ?? 1, outputDir: dir };
}

// 允许截图已由上一轮移出。其他增删、替换、混入链接或失败现场都保留。
export function registeredBatch(root, dir, now) {
  try {
    const relative = path.relative(root, dir);
    const match = scope.exec(relative);
    const file = path.join(dir, marker);
    if (!match || identity(file)[2] > 131072) return;
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      data.schema !== 1 ||
      data.relative !== relative ||
      data.kind !== match[1] ||
      data.owner !== match[2] ||
      data.status !== "passed" ||
      !Number.isSafeInteger(data.startedAt) ||
      !Number.isSafeInteger(data.finishedAt) ||
      data.startedAt < 1 ||
      data.finishedAt < data.startedAt ||
      data.finishedAt > now ||
      data.imagesDue !== data.finishedAt + RETENTION_DAYS.screenshot * day ||
      data.reportsDue !== data.finishedAt + RETENTION_DAYS.report * day
    )
      return;
    const names = fs
      .readdirSync(dir)
      .filter((name) => name !== marker)
      .sort();
    const expected = Object.keys(data.files);
    if (
      !expected.length ||
      expected.length > 512 ||
      expected.some(
        (name) => !name.endsWith(".png") && !names.includes(name),
      ) ||
      !names.every(
        (name) =>
          safeName(name) &&
          Object.hasOwn(data.files, name) &&
          JSON.stringify(identity(path.join(dir, name))) ===
            JSON.stringify(data.files[name]),
      )
    )
      return;
    if (!validScenarios(dir, match[1], names)) return;
    const due = names.filter(
      (name) =>
        now > (name.endsWith(".png") ? data.imagesDue : data.reportsDue),
    );
    if (now > data.reportsDue) due.push(marker);
    return { due, data };
  } catch {
    return;
  }
}
