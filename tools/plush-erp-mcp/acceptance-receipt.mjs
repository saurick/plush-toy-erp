import { spawnSync } from "node:child_process";
import { accessSync, chmodSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { readRepositoryIdentity } from "../../scripts/qa/lib/repository-identity.mjs";
import { evaluateTestGate } from "../../scripts/qa/run-test-gate.mjs";
import { git } from "./git-objects.mjs";
import { directory, fileStat, loadSnapshot, MAX_FILE_BYTES, pathWithin, readFrozen, readRegular, relativePath, sha256, textFile } from "./policy.mjs";

const schema = "plush-chat-acceptance-receipt/v1";
const logLimit = 32 * 1024 * 1024;
const logStreams = ["stdout", "stderr"];
const label = z.string().trim().min(1);
const commandArgs = z.tuple([label], z.string());
const toolEnvironmentKeys = ["PATH", "CI", "TZ", "LANG", "LC_ALL", "NODE_OPTIONS", "NODE_ENV", "GOENV", "GOTOOLCHAIN",
  "GOFLAGS", "GOOS", "GOARCH", "GOEXPERIMENT", "GOROOT", "GOWORK", "GOPROXY", "GOSUMDB", "CGO_ENABLED"];
const goConfigurationKeys = ["GOENV", "GOFLAGS", "GOOS", "GOARCH", "GOEXPERIMENT", "GOTOOLCHAIN", "GOROOT", "GOWORK", "CGO_ENABLED"];
const source = z.strictObject({
  path: z.string().refine(relativePath),
  from: z.enum(["snapshot", "local"]).default("local"),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
}).refine(({ startLine, endLine }) => endLine === undefined || endLine >= (startLine ?? 1));
const planSchema = z.strictObject({
  environment: label,
  environmentKeys: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/u)).default([]),
  environmentProbes: z.array(commandArgs).default([]),
  reuse: z.boolean().default(true),
  snapshot: label.optional(),
  checks: z.array(z.strictObject({
    id: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/u),
    kind: z.enum(["node", "go", "check"]),
    command: commandArgs,
    evidence: z.array(source).min(1),
  })).min(1),
  pending: z.array(label).default([]),
}).refine(({ checks }) => new Set(checks.map(({ id }) => id)).size === checks.length, "检查 ID 重复")
  .refine(({ checks, snapshot }) => checks.some(({ evidence }) => evidence.some(({ from }) => from === "snapshot")) === Boolean(snapshot),
    "使用快照时须提供至少一处可对账的快照原证");

function executableStamp(repo, command, env) {
  const paths = command.includes("/") ? [path.resolve(repo, command)]
    : (env.PATH ?? "/usr/bin:/bin").split(path.delimiter).map((dir) => path.resolve(repo, dir, command));
  for (const file of paths) {
    try {
      accessSync(file, constants.X_OK);
      const resolved = realpathSync(file);
      const stat = statSync(resolved, { bigint: true });
      if (stat.isFile()) return [resolved, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String);
    } catch {
      // Try the next executable on the same search path as the validation command.
    }
  }
  return null;
}

function runEnvironmentProbe(repo, [file, ...args], env) {
  const run = spawnSync(file, args, { cwd: repo, env, maxBuffer: 1024 * 1024, timeout: 10_000 });
  if (run.status !== 0 || run.error) throw new Error("无法核对本轮工具链或环境探针。");
  return run.stdout;
}

function goVersionCommand(command) {
  const separator = command.indexOf("--");
  const argv = separator >= 0 && path.basename(command[separator + 1] ?? "") === "go" ? command.slice(separator + 1) : command;
  if (path.basename(argv[0]) !== "go") return ["go", "version"];
  return argv[1] === "-C" && argv[2] ? [argv[0], "-C", argv[2], "version"] : [argv[0], "version"];
}

function goConfigFingerprint(repo, command, settings) {
  const goenv = JSON.parse(settings.toString("utf8")).GOENV;
  if (goenv === "off") return null;
  if (typeof goenv !== "string" || !goenv) throw new Error("Go 没有返回可核对的持久配置位置。");
  const cwd = command[1] === "-C" ? path.resolve(repo, command[2]) : repo;
  try {
    const target = realpathSync(path.resolve(cwd, goenv));
    const stat = statSync(target, { bigint: true });
    if (!stat.isFile()) throw new Error("Not a regular file.");
    return sha256(readRegular({ target, stat }, MAX_FILE_BYTES));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error("无法读取 Go 持久配置指纹。");
  }
}

function observedEnvironment(repo, plan, env) {
  const keys = [...new Set([...toolEnvironmentKeys, ...plan.environmentKeys])].sort();
  const variables = keys.map((key) => [key, env[key] ?? null]);
  const commands = [...new Set(plan.checks.map(({ command }) => command[0]))];
  const executables = commands.map((command) => executableStamp(repo, command, env));
  const goCommands = plan.checks.filter(({ kind }) => kind === "go").map(({ command }) => goVersionCommand(command));
  const goProbes = new Map(goCommands.map((command) => [JSON.stringify(command), command]));
  const offlineGo = { ...env, GOPROXY: "off", GOSUMDB: "off" };
  const goVersions = [];
  const goConfiguration = [];
  for (const command of goProbes.values()) {
    goVersions.push(runEnvironmentProbe(repo, command, offlineGo).toString("utf8").trim());
    const settings = [...command.slice(0, -1), "env", "-json", ...goConfigurationKeys];
    const actual = runEnvironmentProbe(repo, settings, offlineGo);
    goConfiguration.push([sha256(actual), goConfigFingerprint(repo, command, actual)]);
  }
  if (goVersions.some((version) => !/^go version go\S+ [a-z0-9]+\/[a-z0-9]+$/u.test(version))) {
    throw new Error("Go 工具链没有返回可核对的版本。");
  }
  const probes = plan.environmentProbes.map((command) => sha256(runEnvironmentProbe(repo, command, env)));
  return {
    target: plan.environment, platform: process.platform, arch: process.arch, node: process.version,
    goVersions, sha256: sha256(JSON.stringify({ variables, executables, goVersions, goConfiguration, probes })),
  };
}

function setScope(repo, planFile, output) {
  if (git(repo, ["rev-parse", "--show-toplevel"]).toString().trim() !== repo) throw new Error("请从仓库根目录运行。");
  const plan = planSchema.parse(JSON.parse(readFileSync(planFile, "utf8")));
  const target = path.resolve(output);
  if (pathWithin(target, repo) || realpathSync(path.dirname(target)) !== path.dirname(target)) {
    throw new Error("请在仓库外的实际目录中保存本机回执。");
  }
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
  const environment = observedEnvironment(repo, plan, env);
  const planSha256 = sha256(JSON.stringify({ ...plan, snapshot: undefined }));
  return { plan, target, environment, planSha256, env };
}

async function checkoutIdentity(repo) {
  const index = () => {
    const lock = git(repo, ["rev-parse", "--path-format=absolute", "--git-path", "index.lock"]).toString().trim();
    if (existsSync(lock)) throw new Error("Git 暂存区正在写入，请在写入结束后采集回执。");
    return git(repo, ["ls-files", "--stage", "-z"]);
  };
  const before = index();
  const identity = await readRepositoryIdentity(repo);
  if (!before.equals(index())) throw new Error("采集期间暂存区发生变化。");
  return { head: identity.commit, dirty: identity.dirty, workspaceSha256: sha256(`${identity.fingerprint}\n${sha256(before)}`) };
}

function sourceReference(repo, snapshot, ref) {
  const bytes = readRegular(fileStat(repo, ref.path), MAX_FILE_BYTES);
  const digest = sha256(bytes);
  if (ref.from === "snapshot") {
    const entry = snapshot.byPath.get(ref.path)?.source;
    if (!entry || entry.sha256 !== digest) throw new Error(`快照与本机原证不一致：${ref.path}`);
    readFrozen(snapshot.root, `source/${ref.path}`, MAX_FILE_BYTES, entry);
  }
  if (ref.startLine !== undefined || ref.endLine !== undefined) {
    const lines = textFile(bytes).replace(/\n$/u, "").split("\n").length;
    if ((ref.endLine ?? ref.startLine) > lines) throw new Error(`证据行号超出文件范围：${ref.path}`);
  }
  return { ...ref, sha256: digest };
}

async function currentInput(repo, plan) {
  const identity = await checkoutIdentity(repo);
  const snapshot = plan.snapshot ? loadSnapshot(realpathSync(plan.snapshot)) : null;
  if (snapshot && snapshot.manifest.head !== identity.head) throw new Error("快照基线与受测工作区 HEAD 不一致。");
  const evidence = plan.checks.map((check) => check.evidence.map((ref) => sourceReference(repo, snapshot, ref)));
  return { candidate: { ...identity, snapshotId: snapshot?.snapshotId ?? null }, evidence };
}

function assertSnapshotMatchesCheckout(repo, snapshot, candidate, env) {
  if (snapshot.manifest.snapshotKind === "committed" && candidate.dirty) {
    throw new Error("已提交快照须对照干净的受测工作区。");
  }
  const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), "plush-receipt-snapshot-"));
  try {
    const program = fileURLToPath(new URL("./snapshot.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [program, "capture", repo, scratch], { cwd: repo, env, encoding: "utf8", maxBuffer: MAX_FILE_BYTES });
    if (result.status !== 0 || result.error) throw new Error("无法用快照生成器核对受测工作区。");
    const current = loadSnapshot(JSON.parse(result.stdout).snapshotPath);
    if (current.manifest.head !== snapshot.manifest.head || !isDeepStrictEqual(current.manifest.files, snapshot.manifest.files)) {
      throw new Error("快照的完整共享源码或暂存、工作区差异与受测候选不一致。");
    }
  } finally {
    for (const entry of readdirSync(scratch, { withFileTypes: true, recursive: true })) {
      if (entry.isDirectory()) chmodSync(path.join(entry.parentPath, entry.name), 0o700);
    }
    rmSync(scratch, { recursive: true });
  }
}

function outcomeOf(kind, { exitCode, signal, errorCode }, stdout, stderr) {
  if (signal || errorCode) return { state: "incomplete", reason: errorCode ?? signal, counts: null };
  if (kind === "check") return { state: exitCode === 0 ? "passed" : "incomplete", reason: exitCode === 0 ? null : "child-exit", counts: null };
  let result;
  try {
    result = evaluateTestGate({ kind, status: exitCode, stdout: stdout.toString("utf8"), stderr: stderr.toString("utf8") });
  } catch {
    return { state: "incomplete", reason: "unreadable-summary", counts: null };
  }
  const summary = result.result;
  const counts = summary && {
    tests: kind === "node" ? summary.tests : summary.run,
    passed: summary.pass,
    failed: summary.fail,
    skipped: kind === "node" ? summary.skipped : summary.skip,
    ...(kind === "node" ? { cancelled: summary.cancelled, todo: summary.todo } : { unresolved: summary.unresolvedTests.length }),
  };
  const validCounts = counts && Object.values(counts).every((count) => Number.isSafeInteger(count) && count >= 0);
  if (!validCounts) return { state: "incomplete", reason: "invalid-summary", counts: null };
  return { state: result.ok ? "passed" : "incomplete", reason: result.ok ? null : result.reason, counts };
}

function logEntry(dir, id, stream, bytes, write = false) {
  const file = `${id}.${stream}.log`;
  if (write) writeFileSync(path.join(dir, file), bytes, { flag: "wx", mode: 0o600 });
  return { file, bytes: bytes.length, sha256: sha256(bytes) };
}

function readPrivate(dir, name, cap) {
  const file = fileStat(dir, name);
  if (!file || file.stat.uid !== BigInt(process.getuid()) || (file.stat.mode & 0o077n) !== 0n) {
    throw new Error(`回执文件权限或类型不符：${name}`);
  }
  return readRegular(file, cap);
}

function recordCheck(repo, target, check, evidence, env) {
  const [command, ...args] = check.command;
  const run = spawnSync(command, args, { cwd: repo, env, maxBuffer: logLimit });
  const processResult = { exitCode: run.status ?? null, signal: run.signal ?? null, errorCode: run.error?.code ?? null };
  const [stdout, stderr] = logStreams.map((stream) => run[stream] ?? Buffer.alloc(0));
  return {
    id: check.id, kind: check.kind, ...processResult, ...outcomeOf(check.kind, processResult, stdout, stderr),
    evidence, logs: [logEntry(target, check.id, "stdout", stdout, true), logEntry(target, check.id, "stderr", stderr, true)],
  };
}

function receiptState(checks, pending) {
  return checks.every(({ state }) => state === "passed") && pending.length === 0 ? "ready" : "incomplete";
}

export async function recordAcceptanceReceipt(repo, planFile, output) {
  const { plan, target, environment, planSha256, env } = setScope(repo, planFile, output);
  const before = await currentInput(repo, plan);
  if (plan.snapshot) assertSnapshotMatchesCheckout(repo, loadSnapshot(realpathSync(plan.snapshot)), before.candidate, env);
  mkdirSync(target, { mode: 0o700 });
  const checks = plan.checks.map((check, index) => recordCheck(repo, target, check, before.evidence[index], env));
  const steady = await currentInput(repo, plan)
    .then((after) => isDeepStrictEqual(before, after) && isDeepStrictEqual(environment, observedEnvironment(repo, plan, env)))
    .catch(() => false);
  const status = steady ? receiptState(checks, plan.pending) : "stale";
  const receipt = {
    schema, status, ...(status === "stale" ? { reason: "candidate-or-environment-changed" } : {}),
    planSha256, candidate: before.candidate, environment, checks, pending: plan.pending,
  };
  writeFileSync(path.join(target, "receipt.json"), `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  return receipt;
}

export async function verifyAcceptanceReceipt(repo, planFile, output) {
  const { plan, target, environment, planSha256 } = setScope(repo, planFile, output);
  if (!plan.reuse) throw new Error("本计划的环境无法稳定核对，请重新验证。");
  directory(target);
  const receipt = JSON.parse(readPrivate(target, "receipt.json", MAX_FILE_BYTES));
  if (receipt.schema !== schema || receipt.status === "stale" || receipt.planSha256 !== planSha256
    || !isDeepStrictEqual(receipt.environment, environment) || !isDeepStrictEqual(receipt.pending, plan.pending)
    || !Array.isArray(receipt.checks) || receipt.checks.length !== plan.checks.length) {
    throw new Error("回执、验收计划或受测环境不一致，请按影响范围复验。");
  }
  const current = await currentInput(repo, plan);
  if (!isDeepStrictEqual(receipt.candidate, current.candidate)) throw new Error("受测工作区或快照已变化，请按影响范围复验。");
  for (const [index, check] of plan.checks.entries()) {
    const saved = receipt.checks[index];
    const [stdout, stderr] = logStreams.map((stream) => readPrivate(target, `${check.id}.${stream}.log`, logLimit));
    const processResult = { exitCode: saved.exitCode, signal: saved.signal, errorCode: saved.errorCode };
    const expected = {
      id: check.id, kind: check.kind, ...processResult, ...outcomeOf(check.kind, processResult, stdout, stderr),
      evidence: current.evidence[index], logs: [logEntry(target, check.id, "stdout", stdout), logEntry(target, check.id, "stderr", stderr)],
    };
    if (!isDeepStrictEqual(saved, expected)) throw new Error(`日志或证据已变化：${check.id}`);
  }
  if (receipt.status !== receiptState(receipt.checks, plan.pending)) throw new Error("回执状态与验证结果不一致。");
  return receipt;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, plan, output, ...extra] = process.argv.slice(2);
    if (!["run", "verify"].includes(mode) || !plan || !output || extra.length) {
      throw new Error("用法：node tools/plush-erp-mcp/acceptance-receipt.mjs <run|verify> <计划.json> <回执目录>");
    }
    const run = mode === "run" ? recordAcceptanceReceipt : verifyAcceptanceReceipt;
    const receipt = await run(realpathSync(process.cwd()), plan, output);
    process.stdout.write(`${JSON.stringify(receipt)}\n`);
    if (receipt.status !== "ready") process.exitCode = 1;
  } catch (error) {
    console.error(`[acceptance-receipt] ${error.message}`);
    process.exitCode = 1;
  }
}
