import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, closeSync, constants, existsSync, fstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const label = "local.plush-erp-mcp.tunnel";
const account = "plush-erp";
const runtime = path.join(homedir(), ".local/state/plush-erp-mcp/runtime");
const profiles = path.join(runtime, "profiles");
const profilePath = path.join(profiles, `${account}.yaml`);
const bindingPath = path.join(runtime, "existing-tunnel.json");
const state = path.join(runtime, "tunnel-state");
const client = path.join(runtime, "tunnel-client");
const launcher = path.join(runtime, "tunnel-keychain");
const domain = `gui/${process.getuid()}`;
const job = `${domain}/${label}`;
const agentDir = path.join(homedir(), "Library/LaunchAgents");
const agentPath = path.join(agentDir, `${label}.plist`);
const keyReference = "file:/dev/fd/0";

function run(command, args, options = {}) {
  return execFileSync(command, args, { stdio: ["ignore", "pipe", "pipe"], ...options });
}

function jobIsLoaded() {
  return spawnSync("/bin/launchctl", ["print", job], { stdio: "ignore" }).status === 0;
}

function writeAtomically(destination, content) {
  const directory = mkdtempSync(path.join(path.dirname(destination), ".plush-erp-mcp-"));
  const candidate = path.join(directory, "candidate");
  try {
    writeFileSync(candidate, content, { mode: 0o600, flag: "wx" });
    renameSync(candidate, destination);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function prepareLauncher() {
  // Keep the installed binary so its login Keychain access survives reinstall.
  if (!existsSync(launcher)) {
    const directory = mkdtempSync(path.join(runtime, ".launcher-"));
    const candidate = path.join(directory, "tunnel-keychain");
    try {
      const source = fileURLToPath(new URL("./tunnel-keychain.swift", import.meta.url));
      run("/usr/bin/swiftc", ["-O", source, "-o", candidate]);
      run("/usr/bin/codesign", ["--sign", "-", "--identifier", `${label}.keychain`, candidate]);
      chmodSync(candidate, 0o700);
      renameSync(candidate, launcher);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
  run("/usr/bin/codesign", ["--verify", "--strict", launcher]);
  const check = spawnSync(launcher, ["check-key"], { stdio: "ignore" });
  if (check.status === 66) {
    run(launcher, ["store-key"], { stdio: "inherit" });
  }
  run(launcher, ["check-key"], { stdio: ["ignore", "inherit", "inherit"] });
}

function install() {
  run("/bin/launchctl", ["print", domain]);
  const original = readFileSync(profilePath);
  const profile = JSON.parse(original);
  const binding = JSON.parse(readFileSync(bindingPath));
  const control = profile.control_plane;
  if (!/^tunnel_[a-f0-9]{32}$/.test(binding.tunnel_id) ||
      control?.tunnel_id !== binding.tunnel_id || control.base_url !== "https://api.openai.com" ||
      !["env:CONTROL_PLANE_API_KEY", keyReference].includes(control.api_key)) {
    throw new Error("The existing profile does not match the local OpenAI tunnel binding.");
  }
  const alias = JSON.parse(run(client, ["runtimes", "status", account, "--json"], {
    env: { ...process.env, TUNNEL_CLIENT_STATE_DIR: state, TUNNEL_CLIENT_PROFILE_DIR: profiles },
  }));
  if (alias.process_running) {
    throw new Error("The existing managed tunnel process is running. Stop it before switching supervision.");
  }

  const agent = run("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], {
    input: JSON.stringify({
      Label: label,
      ProgramArguments: [launcher, "run"],
      LimitLoadToSessionType: "Aqua",
      RunAtLoad: true,
      KeepAlive: { SuccessfulExit: false },
      ThrottleInterval: 30,
      ProcessType: "Background",
      Umask: 0o077,
      EnvironmentVariables: {
        PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        GIT_OPTIONAL_LOCKS: "0",
      },
      StandardOutPath: path.join(state, "logs/plush-erp.launchd.log"),
      StandardErrorPath: path.join(state, "logs/plush-erp.launchd.log"),
    }),
    stdio: ["pipe", "pipe", "pipe"],
  });
  const hasAgent = existsSync(agentPath);
  const loaded = jobIsLoaded();
  if ((hasAgent && !readFileSync(agentPath).equals(agent)) || (loaded && !hasAgent)) {
    throw new Error("A different LaunchAgent already uses this label.");
  }
  if (loaded && control.api_key !== keyReference) {
    throw new Error("The loaded LaunchAgent does not have the Keychain startup profile.");
  }
  prepareLauncher();
  if (loaded) {
    console.log(`LaunchAgent already loaded: ${job}`);
    return;
  }

  const updateProfile = control.api_key !== keyReference;
  let profileUpdated = false;
  let agentCreated = false;
  try {
    if (updateProfile) {
      control.api_key = keyReference;
      writeAtomically(profilePath, JSON.stringify(profile, null, 2) + "\n");
      profileUpdated = true;
    }
    if (!hasAgent) {
      mkdirSync(agentDir, { recursive: true, mode: 0o700 });
      writeAtomically(agentPath, agent);
      agentCreated = true;
    }
    run("/usr/bin/plutil", ["-lint", agentPath]);
    run("/bin/launchctl", ["enable", job]);
    run("/bin/launchctl", ["bootstrap", domain, agentPath]);
  } catch (error) {
    if (!jobIsLoaded()) {
      if (agentCreated) rmSync(agentPath, { force: true });
      if (profileUpdated) writeAtomically(profilePath, original);
    }
    throw error;
  }
  console.log(`LaunchAgent loaded: ${job}`);
}

try {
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
    install();
  } finally {
    closeSync(descriptor);
  }
} catch (error) {
  console.error(`plush-erp-mcp: ${error.message}`);
  process.exitCode = 1;
}
