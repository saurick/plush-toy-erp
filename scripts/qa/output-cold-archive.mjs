import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { executeRotation, inspectOpenFiles } from "./output-rotation.mjs";
import { outputFileDigest } from "./lib/output-file-digest.mjs";
import { marker } from "./lib/temporary-output.mjs";
import {
  acquireDatabaseMigrationExecutionLock,
  releaseDatabaseMigrationExecutionLock,
} from "./dev-database-migration-operation-store.mjs";

const project = path.resolve(import.meta.dirname, "../..");
const home = path.join(
  os.homedir(),
  "Library/Application Support/plush-toy-erp/output-archives",
);
const day = 86400000;
const buffer = Buffer.alloc(1024 * 1024);
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fileHash = (file) => outputFileDigest(file, fs.lstatSync(file), buffer);
const groups = new Set(["qa", "playwright", "style-l1"]);
const protectedNames =
  /^(?:qa|playwright|style-l1|ops|dev-workbench|release|releases|server|web|data|config|builds|node_modules|logs?|coverage|artifacts?|exports?|reports?|production|deploy|bin|cache|tmp|toolchain|workbench|local-acceptance-lifecycle|business-chain-audit|production-cycle|transaction-browser|scenario-generations|pressure)$|backup|rollback|recovery|restore|active|latest|current|persistent|manual-acceptance|database|migration|runtime|secret|upload|credential|certificate|postgres|private|customer-data|\.lock/iu;
const sensitive =
  /^(?:\.env|PG_VERSION|postmaster\.pid|index\.lock|commondir|alternates|LOCK|active\.json)$|\.(?:dump|pgdump|sql\.gz|sql\.zst|sqlite3?|db|key|pem|p12|pfx|kdbx|age|enc)$/iu;
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function directory(dir) {
  const stat = fs.lstatSync(dir);
  check(
    stat.isDirectory() &&
      stat.uid === process.getuid() &&
      fs.realpathSync(dir) === dir,
    "目录身份异常 " + dir,
  );
  return stat;
}
function validate(relative) {
  check(
    typeof relative === "string" && !/[\x00-\x1f\\]/u.test(relative),
    "清单格式错误",
  );
  const parts = relative.split("/");
  const name = parts.at(-1);
  check(
    parts[0] === "output" &&
      (parts.length === 2 || (parts.length === 3 && groups.has(parts[1]))) &&
      name &&
      !name.startsWith(".") &&
      !protectedNames.test(name),
    "非历史验证路径 " + relative,
  );
}

// 计划绑定源文件身份，恢复证明只包含可跨目录复现的内容、权限及组内硬链接关系。
function inventory(root, relative, cutoff, contents) {
  validate(relative);
  const dir = path.join(root, relative);
  const { dev, ino, size, mtimeMs, ctimeMs } = directory(dir);
  const identity = createHash("sha256");
  const proof = createHash("sha256");
  const links = new Map();
  let files = 0,
    bytes = 0,
    pngBytes = 0;
  function walk(file) {
    const s = fs.lstatSync(file);
    const name = path.relative(dir, file);
    check(
      s.uid === process.getuid() &&
        s.dev === dev &&
        (s.isFile() || s.isDirectory()),
      "链接、跨卷或归属不明 " + relative,
    );
    check(
      path.basename(file) !== marker && !sensitive.test(path.basename(file)),
      "含受保护文件 " + relative,
    );
    identity.update(
      JSON.stringify([
        name,
        s.ino,
        s.ctimeMs,
        s.mtimeMs,
        s.mode,
        s.size,
        s.nlink,
      ]),
    );
    proof.update(JSON.stringify([name, s.mode]));
    if (s.isDirectory()) {
      for (const child of fs.readdirSync(file).sort())
        walk(path.join(file, child));
      return;
    }
    check(s.mtimeMs < cutoff, "文件未满三天 " + relative);
    files++;
    if (s.nlink > 1) {
      const link = links.get(s.ino) ?? { first: name, left: s.nlink };
      link.left--;
      links.set(s.ino, link);
      proof.update(JSON.stringify(link.first));
      if (link.first !== name) return;
    }
    bytes += s.size;
    if (/\.png$/iu.test(name)) pngBytes += s.blocks * 512;
    if (contents) proof.update(fileHash(file));
  }
  walk(dir);
  check(
    files > 0 && [...links.values()].every((l) => l.left === 0),
    "空目录或存在跨批次硬链接 " + relative,
  );
  check(
    relative.split("/").length === 3 || pngBytes > 0,
    "顶层目录须有截图 " + relative,
  );
  return {
    relative,
    dev,
    ino,
    size,
    mtimeMs,
    ctimeMs,
    files,
    bytes,
    pngBytes,
    identity: identity.digest("hex"),
    ...(contents ? { proof: proof.digest("hex") } : {}),
  };
}

export function coldPlan(root, names, { files, mounts }, now = Date.now()) {
  check(
    Array.isArray(names) &&
      names.length &&
      new Set(names).size === names.length,
    "须逐项列出不重复的历史目录",
  );
  const open = new Set();
  for (const file of files) {
    if (!file.startsWith("n" + root + "/output/")) continue;
    const parts = file.slice(root.length + 2).split("/");
    open.add(parts.slice(0, groups.has(parts[1]) ? 3 : 2).join("/"));
  }
  return [...names].sort().map((relative) => {
    validate(relative);
    const dir = path.join(root, relative);
    check(
      !open.has(relative) &&
        !mounts.some(
          (m) =>
            m === dir || m.startsWith(dir + "/") || dir.startsWith(m + "/"),
        ),
      "目录占用中 " + relative,
    );
    return inventory(root, relative, now - 3 * day, false);
  });
}

function tar(args, input) {
  execFileSync("/usr/bin/tar", args, {
    input,
    timeout: 1200000,
    env: {
      PATH: "/usr/bin:/bin:/opt/homebrew/bin",
      LANG: "en_US.UTF-8",
      ZSTD_NBTHREADS: "2",
    },
  });
}
export function extractCold(batch, manifest, stage) {
  const file = path.join(batch, "evidence.tar.zst");
  check(fileHash(file) === manifest.sha256, "归档校验失败");
  directory(stage);
  check(!fs.readdirSync(stage).length, "恢复目录须为空");
  tar(["-xpf", file, "-C", stage]);
  for (const { relative, proof } of manifest.items) {
    check(
      inventory(stage, relative, Infinity, true).proof === proof,
      "解包内容不一致 " + relative,
    );
  }
}

function sourceItems(root, plan) {
  return plan.map(({ relative, ...expected }) => {
    const {
      proof,
      relative: source,
      ...actual
    } = inventory(root, relative, Date.now() - 3 * day, true);
    check(digest(expected) === digest(actual), "归档前文件已变化 " + source);
    return { relative, proof, files: actual.files, bytes: actual.bytes };
  });
}

export function packCold(root, batch, plan) {
  const file = path.join(batch, "evidence.tar.zst");
  directory(batch);
  check(!fs.readdirSync(batch).length, "归档目录须为空");
  const items = sourceItems(root, plan);
  tar(
    [
      "-c",
      "--format",
      "pax",
      "--zstd",
      "-f",
      file,
      "-C",
      root,
      "--null",
      "-T",
      "-",
    ],
    items.map((i) => i.relative + "\0").join(""),
  );
  const fd = fs.openSync(file, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const manifest = {
    version: 1,
    sha256: fileHash(file),
    plan: digest(plan),
    items,
  };
  fs.writeFileSync(
    path.join(batch, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    { flag: "wx", flush: true },
  );
  return manifest;
}

export function verifyCold(root, batch, plan, manifest) {
  check(
    manifest.version === 1 &&
      manifest.plan === digest(plan) &&
      digest(manifest.items) === digest(sourceItems(root, plan)),
    "归档不对应本次清单",
  );
  const stage = fs.mkdtempSync(path.join(batch, "verify-"));
  try {
    extractCold(batch, manifest, stage);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
const validBatch = (name) => /^batch-[a-z0-9]{6}$/iu.test(name);
function main(args) {
  check(
    process.platform === "darwin" &&
      !process.env.CI &&
      !process.env.GITLAB_CI &&
      process.cwd() === project,
    "仅限 Mac 本机仓库根目录",
  );
  process.umask(0o077);
  if (args.length === 2 && args[0] === "--extract" && validBatch(args[1])) {
    const batch = path.join(home, args[1]);
    directory(batch);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(batch, "manifest.json"), "utf8"),
    );
    const stage = fs.mkdtempSync(path.join(batch, "restore-"));
    extractCold(batch, manifest, stage);
    console.log("恢复副本已核对", stage);
    return;
  }
  check(
    args.length === 1 ||
      (((args.length === 3 && args[1] === "--pack") ||
        (args.length === 4 && args[1] === "--apply" && validBatch(args[3]))) &&
        /^[a-f0-9]{64}$/u.test(args[2])),
    "指定 JSON 清单文件，打包追加 --pack 摘要，移动追加 --apply 摘要 批次名，恢复使用 --extract 批次名",
  );
  const names = JSON.parse(fs.readFileSync(args[0], "utf8"));
  const inspect = () => {
    check(
      !execFileSync(
        "git",
        ["--no-optional-locks", "ls-files", "--", "output"],
        { cwd: project },
      ).length,
      "output 含受控文件",
    );
    const plan = coldPlan(project, names, inspectOpenFiles(false));
    if (args[2]) check(digest(plan) === args[2], "清单已变化，未移动");
    return plan;
  };
  const plan = inspect();
  if (!args[2]) {
    console.log(JSON.stringify({ digest: digest(plan), plan }, null, 2));
    return;
  }
  const base = path.dirname(home);
  directory(path.dirname(base));
  for (const dir of [base, home]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
    const s = directory(dir);
    check(
      (s.mode & 0o077) === 0 && s.dev === plan[0].dev,
      "需要同卷私有归档目录",
    );
  }
  const space = fs.statfsSync(home);
  check(
    space.bavail * space.bsize >
      plan.reduce((sum, i) => sum + 2 * i.bytes, 0) + 15 * 1024 ** 3,
    "缺少归档及完整恢复验证的空间",
  );
  if (args[1] === "--pack") {
    const batch = fs.mkdtempSync(path.join(home, "batch-"));
    console.log("归档批次", path.basename(batch));
    const manifest = packCold(project, batch, plan);
    console.log("已打包，原件未移动", manifest.sha256);
    return;
  }
  const batch = path.join(home, args[3]);
  directory(batch);
  check(
    !fs.existsSync(path.join(batch, "moves.jsonl")) &&
      !fs.existsSync(path.join(batch, "complete.json")),
    "已有移动记录，请先核对",
  );
  const manifest = JSON.parse(
    fs.readFileSync(path.join(batch, "manifest.json"), "utf8"),
  );
  verifyCold(project, batch, plan, manifest);
  console.log("完整解包核验通过", manifest.sha256);
  const store = path.join(
    project,
    "output/dev-workbench/database-migration-operations",
  );
  directory(store);
  const id = randomUUID();
  const journal = path.join(batch, "moves.jsonl");
  check(
    fileHash(path.join(batch, "evidence.tar.zst")) === manifest.sha256 &&
      digest(
        JSON.parse(fs.readFileSync(path.join(batch, "manifest.json"), "utf8")),
      ) === digest(manifest),
    "归档读回不一致",
  );
  acquireDatabaseMigrationExecutionLock(store, id);
  try {
    const current = inspect();
    const count = executeRotation(
      project,
      current,
      undefined,
      (relative, trash) => {
        fs.appendFileSync(journal, JSON.stringify({ relative, trash }) + "\n", {
          mode: 0o600,
        });
      },
    );
    fs.writeFileSync(
      path.join(batch, "complete.json"),
      JSON.stringify({ count, completedAt: new Date().toISOString() }) + "\n",
      { flag: "wx", flush: true },
    );
    console.log("已移入废纸篓", count);
  } finally {
    check(
      releaseDatabaseMigrationExecutionLock(store, id),
      "归档互斥锁读回失败",
    );
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename)
  main(process.argv.slice(2));
