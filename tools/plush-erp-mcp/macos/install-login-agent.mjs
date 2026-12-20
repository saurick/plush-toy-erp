import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, closeSync, constants, fchmodSync, fstatSync, linkSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { directory, fileStat, readRegular } from "../policy.mjs";
import { assertIdle, loginEnabled, readTunnelHealth, tunnelPID, verifyTunnelHealth } from "codex-collaboration-mcp/tunnel";

const label = "local.plush-erp-mcp.tunnel";
const account = "plush-erp";
const runtime = path.join(homedir(), ".local/state/plush-erp-mcp/runtime");
const profiles = path.join(runtime, "profiles");
const profilePath = path.join(profiles, `${account}.yaml`);
const state = path.join(runtime, "tunnel-state");
const client = path.join(runtime, "tunnel-client");
const launcher = path.join(runtime, "tunnel-keychain");
const domain = `gui/${process.getuid()}`;
const job = `${domain}/${label}`;
const agentDir = path.join(homedir(), "Library/LaunchAgents");
const agentPath = path.join(agentDir, `${label}.plist`);
const keyReference = "file:/dev/fd/0";
const logPath = path.join(state, "logs/plush-erp.launchd.log");

function run(command, args, options = {}) {
  try {
    return execFileSync(command, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 15_000, ...options });
  } catch (error) {
    // Never include subprocess output, profile contents or the launchd environment in diagnostics.
    throw new Error(`${path.basename(command)} ${args[0]} 执行失败（${error.status ?? error.code}）。`);
  }
}

function currentJob() {
  const result = spawnSync("/bin/launchctl", ["print", job], { encoding: "utf8", timeout: 5_000 });
  if (result.status === 113) return null;
  if (result.status !== 0) throw new Error("无法读取 macOS 隧道任务。");
  return { pid: tunnelPID(result.stdout, agentPath, launcher) };
}

function enabled() {
  return loginEnabled(run("/bin/launchctl", ["print-disabled", domain]).toString(), label);
}

function readConfig(relative) {
  const bytes = readRegular(fileStat(runtime, relative), 64 * 1024);
  try { return { bytes, value: JSON.parse(bytes) }; }
  catch { throw new Error(`请检查 ${relative} 的配置格式。`); }
}

function secureLog() {
  const logs = path.dirname(logPath);
  mkdirSync(logs, { recursive: true, mode: 0o700 });
  directory(logs);
  const fd = openSync(logPath, constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW |
    constants.O_APPEND | constants.O_NONBLOCK, 0o600);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid()) {
      throw new Error("请核对启动日志的归属和文件类型。");
    }
    fchmodSync(fd, 0o600);
  } finally {
    closeSync(fd);
  }
}

function currentBytes(target) {
  if (!lstatSync(target, { throwIfNoEntry: false })) return null;
  return readRegular(fileStat(path.dirname(target), path.basename(target)), 64 * 1024);
}

function writeAtomically(destination, content, expected) {
  const directory = mkdtempSync(path.join(path.dirname(destination), ".plush-erp-mcp-"));
  const candidate = path.join(directory, "candidate");
  try {
    writeFileSync(candidate, content, { mode: 0o600, flag: "wx" });
    if (!expected) {
      linkSync(candidate, destination);
    } else {
      if (!currentBytes(destination)?.equals(expected)) throw new Error("配置在安装期间发生变化，已保留现场。");
      renameSync(candidate, destination);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function prepareLauncher(allowSetup) {
  // Keep the installed binary so its login Keychain access survives reinstall.
  if (allowSetup && !lstatSync(launcher, { throwIfNoEntry: false })) {
    const directory = mkdtempSync(path.join(runtime, ".launcher-"));
    const candidate = path.join(directory, "tunnel-keychain");
    try {
      const source = fileURLToPath(new URL("./tunnel-keychain.swift", import.meta.url));
      run("/usr/bin/swiftc", ["-O", source, "-o", candidate], { timeout: 120_000 });
      run("/usr/bin/codesign", ["--sign", "-", "--identifier", `${label}.keychain`, candidate]);
      chmodSync(candidate, 0o700);
      linkSync(candidate, launcher);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  const file = fileStat(runtime, "tunnel-keychain");
  if (!file || file.stat.uid !== BigInt(process.getuid()) || (file.stat.mode & 0o077n) !== 0n) {
    throw new Error("请核对钥匙串启动器的归属与权限。");
  }
  run("/usr/bin/codesign", ["--verify", "--strict", "-R", `=identifier "${label}.keychain"`, launcher]);
  const check = spawnSync(launcher, ["check-key"], { stdio: ["ignore", "ignore", "pipe"], timeout: 5_000 });
  if (check.status === 0) return;
  if (check.status === 66 && allowSetup) {
    run(launcher, ["store-key"], { stdio: "inherit" });
    run(launcher, ["check-key"]);
    return;
  }
  throw new Error(check.status === 66 ? "登录钥匙串缺少运行密钥，请按首次安装步骤补入。"
    : "无法读取运行密钥，请核对登录钥匙串的解锁状态与启动器授权。");
}

function agentFile(keepAlive) {
  return run("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], {
    input: JSON.stringify({
      Label: label,
      ProgramArguments: [launcher, "run"],
      LimitLoadToSessionType: "Aqua",
      RunAtLoad: true,
      KeepAlive: keepAlive,
      ThrottleInterval: 30,
      ProcessType: "Background",
      Umask: 0o077,
      EnvironmentVariables: {
        PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        GIT_OPTIONAL_LOCKS: "0",
      },
      StandardOutPath: logPath,
      StandardErrorPath: logPath,
    }),
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function verifyRunning() {
  const pid = currentJob()?.pid;
  if (!pid) throw new Error("隧道进程未运行，请查看启动日志。");
  const last = verifyTunnelHealth(readTunnelHealth(state, pid, "health/plush-erp.url"));
  if (currentJob()?.pid !== pid) throw new Error("检查期间进程发生变化。");
  console.log(`Plush ERP 隧道已连接，PID ${pid}，最近一次成功轮询 ${last}，登录启动${enabled() ? "已开启" : "已关闭"}。`);
}

async function waitForStartup() {
  // Allow a 35 s poll deadline, one retry and startup overhead. Auth failures still stop immediately.
  const end = Date.now() + 90_000;
  for (;;) {
    try { return verifyRunning(); }
    catch (error) {
      if (Date.now() >= end || [401, 403].includes(error.cause)) throw error;
      await sleep(1500);
    }
  }
}

async function waitForUnload() {
  // A successful bootout can return while launchd is still retiring the old label.
  const deadline = Date.now() + 15_000;
  while (currentJob()) {
    if (Date.now() >= deadline) throw new Error("旧任务尚未卸载，已保留原配置。");
    await sleep(200);
  }
}

async function install(mode) {
  const checkOnly = mode === "--check";
  const reload = mode === "--reload";
  directory(profiles);
  directory(state);
  const { value: profile, bytes: original } = readConfig("profiles/plush-erp.yaml");
  const { value: binding, bytes: bindingBytes } = readConfig("existing-tunnel.json");
  const sameBinding = () => currentBytes(path.join(runtime, "existing-tunnel.json"))?.equals(bindingBytes);
  const control = profile?.control_plane;
  if (!/^tunnel_[a-f0-9]{32}$/u.test(binding?.tunnel_id) ||
      control?.tunnel_id !== binding.tunnel_id || control.base_url !== "https://api.openai.com" ||
      !["env:CONTROL_PLANE_API_KEY", keyReference].includes(control.api_key)) {
    throw new Error("现有配置与本机隧道绑定不一致。");
  }

  const loaded = currentJob();
  const agent = agentFile(true);
  const previous = currentBytes(agentPath);
  // Only the exact previous installer output is eligible for an in-place upgrade.
  const upgrade = previous?.equals(agentFile({ SuccessfulExit: false }));
  if ((previous && !upgrade && !previous.equals(agent)) || (loaded && !previous)) {
    throw new Error("同名登录项与安装器配置不一致，已保留原文件。");
  }
  if (reload && (!loaded?.pid || upgrade || !previous?.equals(agent))) {
    throw new Error("重载只适用于正在运行且配置匹配的当前登录项，请先用 --check 核对。");
  }
  if ((loaded || checkOnly) && control.api_key !== keyReference) {
    throw new Error("隧道未配置钥匙串启动。");
  }
  if (checkOnly) {
    prepareLauncher(false);
    if (upgrade) console.warn("当前登录项仅在异常退出后重启，可运行安装入口升级。");
    return verifyRunning();
  }
  if (!enabled()) throw new Error("登录启动已被关闭，请按 README 的 Mac 登录启动步骤手动启用。");
  const alias = run(client, ["runtimes", "status", account, "--json"], {
    env: { ...process.env, TUNNEL_CLIENT_STATE_DIR: state, TUNNEL_CLIENT_PROFILE_DIR: profiles },
  });
  if (JSON.parse(alias).process_running !== false) {
    throw new Error("请先确认旧托管进程已停止。");
  }
  prepareLauncher(!reload);
  if (!reload) secureLog();
  if (loaded && !upgrade && !reload) {
    if (!loaded.pid) run("/bin/launchctl", ["kickstart", job]);
    return waitForStartup();
  }

  if (loaded?.pid) assertIdle(readTunnelHealth(state, loaded.pid, "health/plush-erp.url"));
  if (!enabled() || !currentBytes(profilePath)?.equals(original) ||
      (previous && !currentBytes(agentPath)?.equals(previous)) || currentJob()?.pid !== loaded?.pid) {
    throw new Error("升级前登录项或隧道进程发生变化，请重新核对。");
  }
  if (loaded?.pid) {
    assertIdle(readTunnelHealth(state, loaded.pid, "health/plush-erp.url"));
  }
  if (!sameBinding() || currentJob()?.pid !== loaded?.pid || !currentBytes(profilePath)?.equals(original)
      || (previous && !currentBytes(agentPath)?.equals(previous))) {
    throw new Error("卸载前隧道绑定、配置或进程发生变化，已取消升级。");
  }
  let updatedProfile;
  let agentUpdated = false;
  let unloading = false;
  try {
    if (loaded) {
      unloading = true;
      run("/bin/launchctl", ["bootout", job]);
      await waitForUnload();
      unloading = false;
    }
    if (!enabled()) throw new Error("安装期间登录启动已关闭。");
    if (control.api_key !== keyReference) {
      control.api_key = keyReference;
      const candidate = Buffer.from(JSON.stringify(profile, null, 2) + "\n");
      writeAtomically(profilePath, candidate, original);
      updatedProfile = candidate;
    }
    if (!previous || upgrade) {
      mkdirSync(agentDir, { recursive: true, mode: 0o700 });
      writeAtomically(agentPath, agent, previous);
      agentUpdated = true;
    }
    run("/usr/bin/plutil", ["-lint", agentPath]);
    if (!sameBinding() || !enabled() || !currentBytes(agentPath)?.equals(agent)
      || !currentBytes(profilePath)?.equals(updatedProfile ?? original)) {
      throw new Error("登录配置已变化，未加载任务。");
    }
    run("/bin/launchctl", ["bootstrap", domain, agentPath]);
  } catch (error) {
    let recovery;
    try {
      // Resolve an ambiguous command outcome before touching either the job or its files.
      const live = currentJob();
      if (unloading && live && !live.pid) await waitForUnload();
      else if (live) throw new Error("任务仍在注册，未重复加载。");
      if (agentUpdated && currentBytes(agentPath)?.equals(agent)) {
        if (previous) writeAtomically(agentPath, previous, agent);
        else rmSync(agentPath);
      }
      if (updatedProfile && currentBytes(profilePath)?.equals(updatedProfile)) writeAtomically(profilePath, original, updatedProfile);
      if (loaded) {
        if (!currentBytes(agentPath)?.equals(previous) || !currentBytes(profilePath)?.equals(original)
          || !sameBinding() || !enabled() || currentJob()) {
          throw new Error("登录配置、启用状态或任务已变化，保留现场。");
        }
        run("/bin/launchctl", ["bootstrap", domain, agentPath]);
        await waitForStartup();
        recovery = "旧任务已恢复且健康检查通过。";
      }
    } catch (failure) {
      recovery = "未确认恢复。" + failure.message + " 请使用 --check 核对后再决定是否重新安装。";
    }
    if (recovery) throw new Error(error.message + " " + recovery);
    throw error;
  }
  // Leave a registered job available to recover after transient network/Keychain failures.
  await waitForStartup();
}

function installationLock() {
  const descriptor = openSync(path.join(runtime, ".login-agent.lock"),
    constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const lock = fstatSync(descriptor);
    if (!lock.isFile() || lock.uid !== process.getuid() || lock.nlink !== 1 || (lock.mode & 0o077) !== 0) {
      throw new Error("Invalid login agent installation lock.");
    }
    const result = spawnSync("/usr/bin/lockf", ["-s", "-t", "0", "3"], {
      stdio: ["ignore", "ignore", "ignore", descriptor],
      timeout: 5_000,
    });
    if (result.status !== 0) throw new Error("Another login agent installation is active or the lock is unavailable.");
    return descriptor;
  } catch (error) {
    closeSync(descriptor);
    throw error;
  }
}

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || !["--check", "--reload"].includes(args[0]))) {
    throw new Error("用法：node install-login-agent.mjs [--check | --reload]");
  }
  directory(runtime);
  const descriptor = args[0] === "--check" ? undefined : installationLock();
  try { await install(args[0]); }
  finally { if (descriptor !== undefined) closeSync(descriptor); }
} catch (error) {
  console.error(`plush-erp-mcp: ${error instanceof SyntaxError ? "无法解析本机隧道状态。" : error.message}`);
  process.exitCode = 1;
}
