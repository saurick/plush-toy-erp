#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

import {
  assertPinnedPlaywrightMetadata,
  CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256,
  CI_PLAYWRIGHT_RUNTIME,
  CI_PLAYWRIGHT_RUNTIME_ASSETS,
  CI_PLAYWRIGHT_RUNTIME_LOCAL_SEED_DIRECTORY,
  verifyRuntimeArchiveSet,
} from "../../../scripts/qa/ci-playwright-runtime.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const SANDBOX_SCRIPT_PATH = path.join(
  import.meta.dirname,
  "runner-chromium-sandbox.sh",
);
const EXPECTED_CONFIRM = `apply-playwright-seed:${CI_PLAYWRIGHT_RUNTIME.packageVersion}`;
const DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1_000;
const SSH_CONTROL_TIMEOUT_MS = 180_000;
const SSH_UPLOAD_TIMEOUT_MS = 10 * 60 * 1_000;
const SSH_HOST_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,127}$/u;
const REMOTE_LOCK_DIR = "/run/plush-runner";
export const REMOTE_MAINTENANCE_LOCK_FILE = `${REMOTE_LOCK_DIR}/capacity.lock`;
const REMOTE_PAYLOAD_ROOT = "/root/plush-runner-seed-staging";
const REMOTE_ROLLBACK_DIR = "/root/plush-rollback";
const REMOTE_ACTIVE_SANDBOX_GLOB = "/usr/local/sbin/chrome-devel-sandbox-*";

export const RUNNER_SEED_FAILURE_REASONS = Object.freeze([
  "invalid_arguments",
  "invalid_confirm",
  "invalid_ssh_host",
  "manifest_mismatch",
  "sandbox_script_mismatch",
  "installed_metadata_missing",
  "installed_metadata_mismatch",
  "seed_directory_invalid",
  "unexpected_seed_entries",
  "seed_checksum_mismatch",
  "inner_sandbox_mismatch",
  "download_failed",
  "local_tar_failed",
  "ssh_upload_failed",
  "ssh_timeout",
  "runner_busy",
  "idle_probe_failed",
  "remote_apply_failed",
  "post_commit_cleanup_incomplete",
  "rollback_incomplete",
  "unexpected_error",
]);

export const RUNNER_SEED_EXIT_CODES = Object.freeze({
  rollback_incomplete: 70,
  runner_busy: 73,
  idle_probe_failed: 74,
  ssh_timeout: 75,
  post_commit_cleanup_incomplete: 76,
});

export function exitCodeForRunnerSeedReason(reasonCode) {
  return RUNNER_SEED_EXIT_CODES[reasonCode] ?? 1;
}

const VALID_REASONS = new Set(RUNNER_SEED_FAILURE_REASONS);

export class RunnerSeedError extends Error {
  constructor(reasonCode, detail = "", { runId = "" } = {}) {
    super(detail || reasonCode);
    this.name = "RunnerSeedError";
    this.reasonCode = VALID_REASONS.has(reasonCode)
      ? reasonCode
      : "unexpected_error";
    this.runId = /^[0-9a-f]{12,64}$/u.test(String(runId || "")) ? String(runId) : "";
  }
}

export function classifyRunnerSeedError(error) {
  if (
    error instanceof RunnerSeedError &&
    VALID_REASONS.has(error.reasonCode)
  ) {
    return error.reasonCode;
  }
  return "unexpected_error";
}

function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function parseSandboxScriptContract(scriptText) {
  const shaMatch = scriptText.match(
    /^EXPECTED_SANDBOX_SHA256=([0-9a-f]{64})$/mu,
  );
  const pathMatch = scriptText.match(
    /\/chromium-([0-9]+)\/chrome-linux64\/chrome_sandbox/u,
  );
  return {
    sandboxSha256: shaMatch?.[1] || "",
    chromiumRevision: pathMatch?.[1] || "",
  };
}

function assertSafeSshHost(host) {
  if (!SSH_HOST_PATTERN.test(String(host || ""))) {
    throw new RunnerSeedError("invalid_ssh_host", "非法的 SSH 主机名格式");
  }
  return host;
}

function assertSafeSeedDirectory(seedDir, { allowCreate = false } = {}) {
  const absoluteDir = path.resolve(seedDir);
  if (!existsSync(absoluteDir)) {
    if (!allowCreate) {
      throw new RunnerSeedError("seed_directory_invalid", "冷种子目录不存在");
    }
    mkdirSync(absoluteDir, { recursive: true, mode: 0o700 });
  }
  const observed = lstatSync(absoluteDir);
  if (!observed.isDirectory() || observed.isSymbolicLink()) {
    throw new RunnerSeedError("seed_directory_invalid", "冷种子路径必须是真实目录");
  }
  const allowedNames = new Set(CI_PLAYWRIGHT_RUNTIME_ASSETS.map((asset) => asset.name));
  const entries = readdirSync(absoluteDir).sort();
  const unexpected = entries.filter((name) => !allowedNames.has(name));
  if (unexpected.length > 0) {
    // 绝不静默删除用户指定目录中的未知或隐藏文件，直接 fail-closed。
    throw new RunnerSeedError(
      "unexpected_seed_entries",
      "冷种子目录包含预期三件套之外的文件",
    );
  }
  return absoluteDir;
}

// 核对仓库内 Playwright 版本、锁死清单、本地安装元数据与沙箱脚本的一致性。
export function verifyLocalPlaywrightUpgradeContract(
  root = REPO_ROOT,
  { allowUninstalledMetadata = false } = {},
) {
  const webPackage = JSON.parse(
    readFileSync(path.join(root, "web/package.json"), "utf8"),
  );
  if (
    webPackage.devDependencies?.playwright !==
    CI_PLAYWRIGHT_RUNTIME.playwrightVersion
  ) {
    throw new RunnerSeedError("manifest_mismatch", "web/package.json playwright 版本与清单不一致");
  }

  const sandboxFile = path.join(
    root,
    "server/deploy/gitlab/runner-chromium-sandbox.sh",
  );
  const sandboxRaw = readFileSync(sandboxFile);
  const sandboxContract = parseSandboxScriptContract(sandboxRaw.toString("utf8"));
  if (sandboxContract.sandboxSha256 !== CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256) {
    throw new RunnerSeedError("sandbox_script_mismatch", "沙箱脚本摘要与清单不一致");
  }
  if (
    sandboxContract.chromiumRevision !== CI_PLAYWRIGHT_RUNTIME.chromiumRevision
  ) {
    throw new RunnerSeedError("sandbox_script_mismatch", "沙箱脚本 Chromium revision 与清单不一致");
  }

  const playwrightCorePkg = path.join(
    root,
    "web/node_modules/playwright-core/package.json",
  );
  const playwrightBrowsers = path.join(
    root,
    "web/node_modules/playwright-core/browsers.json",
  );
  let installedMetadataVerified = false;
  if (existsSync(playwrightCorePkg) && existsSync(playwrightBrowsers)) {
    try {
      assertPinnedPlaywrightMetadata({
        version: JSON.parse(readFileSync(playwrightCorePkg, "utf8")).version,
        browsers: JSON.parse(readFileSync(playwrightBrowsers, "utf8")).browsers,
      });
      installedMetadataVerified = true;
    } catch {
      throw new RunnerSeedError(
        "installed_metadata_mismatch",
        "已安装的 playwright-core 元数据与清单不一致",
      );
    }
  } else if (!allowUninstalledMetadata) {
    throw new RunnerSeedError(
      "installed_metadata_missing",
      "缺少本地 web/node_modules/playwright-core 安装元数据",
    );
  }

  return Object.freeze({
    playwrightVersion: CI_PLAYWRIGHT_RUNTIME.playwrightVersion,
    chromiumVersion: CI_PLAYWRIGHT_RUNTIME.chromiumVersion,
    chromiumRevision: CI_PLAYWRIGHT_RUNTIME.chromiumRevision,
    ffmpegRevision: CI_PLAYWRIGHT_RUNTIME.ffmpegRevision,
    packageVersion: CI_PLAYWRIGHT_RUNTIME.packageVersion,
    seedDirectory: CI_PLAYWRIGHT_RUNTIME_LOCAL_SEED_DIRECTORY,
    sandboxScriptSha256: sha256Buffer(sandboxRaw),
    expectedSandboxSha256: CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256,
    installedMetadataVerified,
    expectedConfirm: EXPECTED_CONFIRM,
  });
}

// 校验本地冷种子目录：仅允许精确三个固定 ZIP，并校验长度、SHA-256 及内层 chrome_sandbox 摘要。
export async function verifyLocalSeedDirectory(seedDir) {
  const absoluteDir = assertSafeSeedDirectory(seedDir, { allowCreate: false });
  let verifiedSet;
  try {
    verifiedSet = await verifyRuntimeArchiveSet(absoluteDir);
  } catch {
    throw new RunnerSeedError(
      "seed_checksum_mismatch",
      "冷种子三件套清单、长度或 SHA-256 校验未通过",
    );
  }

  const chromiumAsset = CI_PLAYWRIGHT_RUNTIME_ASSETS[0];
  const unzip = spawnSync(
    "unzip",
    ["-p", path.join(absoluteDir, chromiumAsset.name), chromiumAsset.sandbox],
    {
      encoding: null,
      maxBuffer: 16 * 1024 * 1024,
      timeout: 60_000,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (unzip.error || unzip.status !== 0) {
    throw new RunnerSeedError(
      "inner_sandbox_mismatch",
      "无法读取 chrome-linux64.zip 内层 chrome_sandbox",
    );
  }
  const innerSandboxSha256 = sha256Buffer(unzip.stdout);
  if (innerSandboxSha256 !== CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256) {
    throw new RunnerSeedError(
      "inner_sandbox_mismatch",
      "内层 chrome_sandbox SHA-256 与清单不一致",
    );
  }

  return Object.freeze({
    seedDir: absoluteDir,
    assetCount: verifiedSet.assetCount,
    archiveSetSha256: verifiedSet.archiveSetSha256,
    innerSandboxSha256,
  });
}

async function prepareSeedDirectory(seedDir) {
  const absoluteDir = assertSafeSeedDirectory(seedDir, { allowCreate: true });
  for (const asset of CI_PLAYWRIGHT_RUNTIME_ASSETS) {
    const target = path.join(absoluteDir, asset.name);
    if (existsSync(target) && lstatSync(target).size === asset.size) {
      continue;
    }
    const temporary = path.join(
      absoluteDir,
      `.${asset.name}.${process.pid}.download`,
    );
    const response = await fetch(asset.url, {
      redirect: "follow",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok || !response.body) {
      throw new RunnerSeedError("download_failed", "下载固定 Playwright 压缩包失败");
    }
    try {
      await pipeline(
        Readable.fromWeb(response.body),
        createWriteStream(temporary, { mode: 0o600, flags: "wx" }),
      );
      renameSync(temporary, target);
      chmodSync(target, 0o600);
    } catch {
      rmSync(temporary, { force: true });
      throw new RunnerSeedError("download_failed", "写入固定 Playwright 压缩包失败");
    }
  }
  return verifyLocalSeedDirectory(absoluteDir);
}

export function buildRemoteSeedPlan({ host, contract }) {
  const safeHost = assertSafeSshHost(host);
  const remoteSeedDir = contract.seedDirectory;
  const assetChecksumLines = CI_PLAYWRIGHT_RUNTIME_ASSETS.map(
    (asset) => `${asset.sha256}  ${asset.name}`,
  ).join("\n");
  return Object.freeze({
    host: safeHost,
    remoteSeedDir,
    sandboxTarget: "/usr/local/sbin/plush-chromium-sandbox",
    sandboxScriptSha256: contract.sandboxScriptSha256,
    expectedSandboxSha256: contract.expectedSandboxSha256,
    assetChecksumLines,
    expectedEntries: CI_PLAYWRIGHT_RUNTIME_ASSETS.map((asset) => asset.name),
  });
}

function sshBaseArgs(safeHost) {
  return [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=15",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    "--",
    safeHost,
  ];
}

// 生成单一受控远端维护窗口脚本（仅通过 `sudo bash -s` 标准输入执行，绝不经 SSH 命令行拼接多行脚本）：
// 1. 复用 runner-capacity.sh 同一维护锁（/run/plush-runner/capacity.lock）与调度冻结/空闲复检协议；
// 2. 校验独立 run 目录载荷 SHA-256 并在私有 staging 完整校验新沙箱脚本与三件套 ZIP（含内层 chrome_sandbox 摘要）；
// 3. 严格区分原始状态、备份完成状态与切换完成状态：未进入切换阶段绝不触碰在线文件；已切换后失败则按原状恢复并核对摘要/权限/服务。
export function buildRemoteSwitchScript({
  contract,
  plan,
  sandboxBase64,
  runId = "000000000000",
  payloadRunDir = `${REMOTE_PAYLOAD_ROOT}/run-${runId}`,
  payloadSha256 = "0".repeat(64),
  harness = null,
}) {
  if (!/^[A-Za-z0-9+/=]+$/u.test(sandboxBase64)) {
    throw new RunnerSeedError("sandbox_script_mismatch", "沙箱脚本编码非法");
  }
  if (!/^[0-9a-f]{12,64}$/u.test(runId)) {
    throw new RunnerSeedError("invalid_arguments", "非法的运行标识");
  }
  if (!/^[0-9a-f]{64}$/u.test(payloadSha256)) {
    throw new RunnerSeedError("local_tar_failed", "本地冷种子载荷摘要非法");
  }
  const lockDir = harness?.lockDir || REMOTE_LOCK_DIR;
  const lockFile = harness?.lockFile || REMOTE_MAINTENANCE_LOCK_FILE;
  const rollbackDir = harness?.rollbackDir || REMOTE_ROLLBACK_DIR;
  const activeSandboxGlob = harness?.activeSandboxGlob || REMOTE_ACTIVE_SANDBOX_GLOB;
  const sandboxTarget = harness?.sandboxTarget || plan.sandboxTarget;
  const remoteSeedDir = harness?.remoteSeedDir || plan.remoteSeedDir;
  const seedParentDir = path.posix.dirname(remoteSeedDir);
  const sandboxParentDir = path.posix.dirname(sandboxTarget);
  const rootUser = harness?.rootUser || "root";
  const rootGroup = harness?.rootGroup || "root";
  const runnerUser = harness?.runnerUser || "gitlab-runner";
  const runnerGroup = harness?.runnerGroup || "gitlab-runner";
  const procRoot = harness?.procRoot || "/proc";
  const scriptPath = harness?.pathEnv || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
  const rootCheckLine = harness?.skipRootCheck ? "# root check bypassed in isolated test harness" : '[[ "$EUID" -eq 0 ]]';
  const expectedFilesBash = plan.expectedEntries.map((name) => `"${name}"`).join(" ");
  const chromiumAsset = CI_PLAYWRIGHT_RUNTIME_ASSETS[0];
  return `#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
PATH="${scriptPath}"

${rootCheckLine}
LOCK_DIR="${lockDir}"
LOCK_FILE="${lockFile}"
RUN_ID="${runId}"
PAYLOAD_RUN_DIR="${payloadRunDir}"
PAYLOAD_TAR="${payloadRunDir}/payload.tar"
EXPECTED_PAYLOAD_SHA="${payloadSha256}"
SANDBOX_TARGET="${sandboxTarget}"
SANDBOX_PARENT="${sandboxParentDir}"
REMOTE_SEED_DIR="${remoteSeedDir}"
REMOTE_SEED_PARENT="${seedParentDir}"
ROLLBACK_DIR="${rollbackDir}"
ACTIVE_SANDBOX_GLOB="${activeSandboxGlob}"
ROOT_USER="${rootUser}"
ROOT_GROUP="${rootGroup}"
ROOT_OWNER="${rootUser}:${rootGroup}"
RUNNER_USER="${runnerUser}"
RUNNER_GROUP="${runnerGroup}"
RUNNER_OWNER="${runnerUser}:${runnerGroup}"
PROC_ROOT="${procRoot}"
EXPECTED_SANDBOX_SCRIPT_SHA="${contract.sandboxScriptSha256}"
EXPECTED_INNER_SANDBOX_SHA="${contract.expectedSandboxSha256}"
EXPECTED_FILES=(${expectedFilesBash})

SERVICE_WAS_ACTIVE=false
SERVICE_STOPPED=false
SERVICE_RESTART_REQUESTED=false
NEW_VERSION_VERIFIED=false
DISPATCH_FROZEN=false
RUNNER_MAIN_PID=""
SIGNAL_DEFERRED=false

SANDBOX_EXISTED=false
SANDBOX_ORIG_SHA=""
SANDBOX_BACKUP_DONE=false
SANDBOX_BACKUP=""
SANDBOX_SWITCH_INTENDED=false
SANDBOX_SWITCHED=false

SEED_EXISTED=false
SEED_ORIG_MODE=""
SEED_BACKUP_INTENDED=false
SEED_BACKUP_DONE=false
PREV_SEED_BACKUP=""
SEED_SWITCH_INTENDED=false
SEED_SWITCHED=false

STAGING_SEED=""
STAGING_SANDBOX=""
COMMITTED=false

check_runner_idle() {
  local docker_out="" docker_status=0
  docker_out="$(docker ps -q 2>/dev/null)" || docker_status=$?
  if [[ "$docker_status" -ne 0 ]]; then
    echo "idle_probe_failed" >&2
    return 74
  fi
  if [[ -n "$docker_out" ]]; then
    echo "runner_busy" >&2
    return 73
  fi
  if compgen -G "$ACTIVE_SANDBOX_GLOB" >/dev/null; then
    echo "runner_busy" >&2
    return 73
  fi
  local pg_status=0
  pgrep -u "$RUNNER_USER" >/dev/null 2>&1 || pg_status=$?
  if [[ "$pg_status" -eq 0 ]]; then
    echo "runner_busy" >&2
    return 73
  fi
  if [[ "$pg_status" -ne 1 ]]; then
    echo "idle_probe_failed" >&2
    return 74
  fi
  return 0
}

verify_seed_dir() {
  local dir="$1"
  [[ -d "$dir" && ! -L "$dir" ]]
  [[ "$(stat -c '%U:%G:%a' "$dir")" == "\${RUNNER_OWNER}:700" ]]
  local count
  count="$(find "$dir" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' ')"
  [[ "$count" == "${plan.expectedEntries.length}" ]]
  local f
  for f in "\${EXPECTED_FILES[@]}"; do
    [[ -f "$dir/$f" && ! -L "$dir/$f" ]]
    [[ "$(stat -c '%U:%G:%a' "$dir/$f")" == "\${RUNNER_OWNER}:600" ]]
  done
  (cd "$dir" && sha256sum -c - >/dev/null <<'CHECKSUMS'
${plan.assetChecksumLines}
CHECKSUMS
  )
}

rollback() {
  local status=$?
  trap - EXIT
  local rollback_green=true
  if [[ "$DISPATCH_FROZEN" == true && -n "$RUNNER_MAIN_PID" ]]; then
    kill -CONT "$RUNNER_MAIN_PID" >/dev/null 2>&1 || rollback_green=false
    DISPATCH_FROZEN=false
  fi
  if [[ "$COMMITTED" != true ]]; then
    # 一旦新版本已全部读回校验通过并发出服务启动命令，必须将 Runner 视为可能正在运行：
    # 严禁在服务可能 active 期间回滚或改写在线文件；仅留存现场并阻断，等待运维只读核对。
    if [[ "$SERVICE_RESTART_REQUESTED" == true ]]; then
      echo "rollback_incomplete" >&2
      exit 70
    fi
    # 结合操作意图标志与实际文件身份执行回滚：未进入切换阶段不触碰在线文件，切换边界中断亦能精确恢复。
    if [[ "$SANDBOX_SWITCHED" == true || "$SANDBOX_SWITCH_INTENDED" == true ]]; then
      if [[ "$SANDBOX_EXISTED" == true ]]; then
        if [[ -f "$SANDBOX_TARGET" && ! -L "$SANDBOX_TARGET" ]] &&
          [[ "$(stat -c '%U:%G:%a' "$SANDBOX_TARGET" 2>/dev/null || true)" == "\${ROOT_OWNER}:755" ]] &&
          [[ "$(sha256sum "$SANDBOX_TARGET" 2>/dev/null | awk '{print $1}')" == "$SANDBOX_ORIG_SHA" ]]; then
          :
        elif [[ "$SANDBOX_BACKUP_DONE" == true && -f "$SANDBOX_BACKUP" ]]; then
          install -o "$ROOT_USER" -g "$ROOT_GROUP" -m 0755 "$SANDBOX_BACKUP" "$SANDBOX_TARGET" || rollback_green=false
          [[ "$(stat -c '%U:%G:%a' "$SANDBOX_TARGET" 2>/dev/null || true)" == "\${ROOT_OWNER}:755" ]] || rollback_green=false
          [[ "$(sha256sum "$SANDBOX_TARGET" 2>/dev/null | awk '{print $1}')" == "$SANDBOX_ORIG_SHA" ]] || rollback_green=false
        else
          rollback_green=false
        fi
      else
        if [[ -e "$SANDBOX_TARGET" ]]; then
          rm -f -- "$SANDBOX_TARGET" || rollback_green=false
        fi
        [[ ! -e "$SANDBOX_TARGET" ]] || rollback_green=false
      fi
    fi

    if [[ "$SEED_SWITCHED" == true || "$SEED_SWITCH_INTENDED" == true || "$SEED_BACKUP_DONE" == true || "$SEED_BACKUP_INTENDED" == true ]]; then
      if [[ "$SEED_EXISTED" == true ]]; then
        if [[ -n "$PREV_SEED_BACKUP" && -d "$PREV_SEED_BACKUP" ]]; then
          if [[ -e "$REMOTE_SEED_DIR" ]]; then
            rm -rf -- "$REMOTE_SEED_DIR" || rollback_green=false
          fi
          mv -- "$PREV_SEED_BACKUP" "$REMOTE_SEED_DIR" || rollback_green=false
          [[ -d "$REMOTE_SEED_DIR" && ! -L "$REMOTE_SEED_DIR" && ! -e "$PREV_SEED_BACKUP" ]] || rollback_green=false
          [[ "$(stat -c '%U:%G:%a' "$REMOTE_SEED_DIR" 2>/dev/null || true)" == "$SEED_ORIG_MODE" ]] || rollback_green=false
        elif [[ "$SEED_BACKUP_DONE" != true && "$SEED_SWITCHED" != true && -d "$REMOTE_SEED_DIR" && ! -L "$REMOTE_SEED_DIR" ]] &&
          [[ "$(stat -c '%U:%G:%a' "$REMOTE_SEED_DIR" 2>/dev/null || true)" == "$SEED_ORIG_MODE" ]]; then
          :
        else
          rollback_green=false
        fi
      elif [[ "$SEED_SWITCHED" == true || "$SEED_SWITCH_INTENDED" == true ]]; then
        if [[ -e "$REMOTE_SEED_DIR" ]]; then
          rm -rf -- "$REMOTE_SEED_DIR" || rollback_green=false
        fi
        [[ ! -e "$REMOTE_SEED_DIR" ]] || rollback_green=false
      fi
    fi

    # 仅在在线沙箱与种子目录均确认恢复成功后，才允许重启 gitlab-runner；恢复失败时保持服务停止并保留回滚材料。
    if [[ "$rollback_green" == true ]]; then
      if [[ "$SERVICE_WAS_ACTIVE" == true && "$SERVICE_STOPPED" == true ]]; then
        systemctl start gitlab-runner >/dev/null 2>&1 || rollback_green=false
        [[ "$(systemctl is-active gitlab-runner 2>/dev/null || true)" == active ]] || rollback_green=false
      fi
      if [[ -n "$STAGING_SEED" && -e "$STAGING_SEED" ]]; then
        rm -rf -- "$STAGING_SEED" || rollback_green=false
      fi
      if [[ -n "$STAGING_SANDBOX" && -e "$STAGING_SANDBOX" ]]; then
        rm -f -- "$STAGING_SANDBOX" || rollback_green=false
      fi
      if [[ -n "$PAYLOAD_RUN_DIR" && -e "$PAYLOAD_RUN_DIR" ]]; then
        rm -rf -- "$PAYLOAD_RUN_DIR" || rollback_green=false
      fi
    fi
    if [[ "$rollback_green" != true ]]; then
      echo "rollback_incomplete" >&2
      exit 70
    fi
  fi
  exit "$status"
}
trap rollback EXIT
trap 'exit 130' HUP INT TERM

# 0. 获取与 runner-capacity.sh 同源的全局维护锁（非阻塞互斥）并核验独立载荷完整性
install -d -o "$ROOT_USER" -g "$ROOT_GROUP" -m 0700 "$LOCK_DIR"
[[ -d "$LOCK_DIR" && ! -L "$LOCK_DIR" ]]
[[ "$(stat -c '%U:%G:%a' "$LOCK_DIR")" == "\${ROOT_OWNER}:700" ]]
if [[ -e "$LOCK_FILE" ]]; then
  [[ -f "$LOCK_FILE" && ! -L "$LOCK_FILE" ]]
  [[ "$(stat -c '%U:%G:%a:%h' "$LOCK_FILE")" == "\${ROOT_OWNER}:600:1" ]]
fi
exec 9>"$LOCK_FILE"
chmod 0600 "$LOCK_FILE"
if ! flock -n 9; then
  echo "runner_busy" >&2
  exit 73
fi

[[ -f "$PAYLOAD_TAR" && ! -L "$PAYLOAD_TAR" ]]
[[ "$(sha256sum "$PAYLOAD_TAR" | awk '{print $1}')" == "$EXPECTED_PAYLOAD_SHA" ]]

# 1. 严格识别服务状态，执行调度冻结与双重空闲核验（未知服务状态或探测失败立即阻断）
SERVICE_STATE=""
SVC_STATUS=0
SERVICE_STATE="$(systemctl is-active gitlab-runner 2>/dev/null)" || SVC_STATUS=$?
case "$SERVICE_STATE" in
  active)
    SERVICE_WAS_ACTIVE=true
    ;;
  inactive)
    SERVICE_WAS_ACTIVE=false
    ;;
  *)
    echo "idle_probe_failed" >&2
    exit 74
    ;;
esac

if [[ "$SERVICE_WAS_ACTIVE" == true ]]; then
  check_runner_idle
  RUNNER_MAIN_PID="$(systemctl show --property=MainPID --value gitlab-runner)"
  [[ "$RUNNER_MAIN_PID" =~ ^[1-9][0-9]*$ ]]
  kill -STOP "$RUNNER_MAIN_PID"
  DISPATCH_FROZEN=true
  [[ "$(systemctl show --property=MainPID --value gitlab-runner)" == "$RUNNER_MAIN_PID" ]]
  [[ "$(awk '/^State:/ {print $2}' "\${PROC_ROOT}/\${RUNNER_MAIN_PID}/status")" == T ]]
  check_runner_idle
  systemctl stop --no-block gitlab-runner
  SERVICE_STOPPED=true
  kill -CONT "$RUNNER_MAIN_PID"
  DISPATCH_FROZEN=false
  for _ in {1..120}; do
    [[ "$(systemctl is-active gitlab-runner 2>/dev/null || true)" == inactive ]] && break
    sleep 0.5
  done
  [[ "$(systemctl is-active gitlab-runner 2>/dev/null || true)" == inactive ]]
fi
check_runner_idle

# 2. 在私有 staging 完整校验新冷种子与新沙箱脚本，任何失败均不触碰在线路径
STAGING_SEED="$(mktemp -d "\${REMOTE_SEED_PARENT}/.plush-seed-staging.XXXXXX")"
tar -xf "$PAYLOAD_TAR" -C "$STAGING_SEED" --no-same-owner --no-same-permissions
chown -R "$RUNNER_OWNER" "$STAGING_SEED"
chmod 0700 "$STAGING_SEED"
chmod 0600 "$STAGING_SEED"/*
verify_seed_dir "$STAGING_SEED"
INNER_SHA="$(unzip -p "$STAGING_SEED/${chromiumAsset.name}" "${chromiumAsset.sandbox}" | sha256sum | awk '{print $1}')"
[[ "$INNER_SHA" == "$EXPECTED_INNER_SANDBOX_SHA" ]]

STAGING_SANDBOX="$(mktemp "\${SANDBOX_PARENT}/.plush-chromium-sandbox.XXXXXX")"
printf '%s' '${sandboxBase64}' | base64 -d > "$STAGING_SANDBOX"
chown "$ROOT_OWNER" "$STAGING_SANDBOX"
chmod 0755 "$STAGING_SANDBOX"
[[ "$(sha256sum "$STAGING_SANDBOX" | awk '{print $1}')" == "$EXPECTED_SANDBOX_SCRIPT_SHA" ]]

# 3. 完整备份在线旧沙箱与旧种子目录并记录状态，再切换
install -d -o "$ROOT_USER" -g "$ROOT_GROUP" -m 0700 "$ROLLBACK_DIR"
if [[ -e "$SANDBOX_TARGET" ]]; then
  [[ -f "$SANDBOX_TARGET" && ! -L "$SANDBOX_TARGET" ]]
  SANDBOX_EXISTED=true
  SANDBOX_ORIG_SHA="$(sha256sum "$SANDBOX_TARGET" | awk '{print $1}')"
  SANDBOX_BACKUP="\${ROLLBACK_DIR}/plush-chromium-sandbox.$(date +%Y%m%d%H%M%S).$$.bak"
  install -o "$ROOT_USER" -g "$ROOT_GROUP" -m 0700 "$SANDBOX_TARGET" "$SANDBOX_BACKUP"
  [[ "$(sha256sum "$SANDBOX_BACKUP" | awk '{print $1}')" == "$SANDBOX_ORIG_SHA" ]]
  SANDBOX_BACKUP_DONE=true
fi
# 关键切换临界区延迟异步信号并在每次文件系统变更前先落意图标志，关闭切换与状态赋值间的中断窗口。
trap 'SIGNAL_DEFERRED=true' HUP INT TERM
if [[ -e "$REMOTE_SEED_DIR" ]]; then
  [[ -d "$REMOTE_SEED_DIR" && ! -L "$REMOTE_SEED_DIR" ]]
  SEED_EXISTED=true
  SEED_ORIG_MODE="$(stat -c '%U:%G:%a' "$REMOTE_SEED_DIR")"
  PREV_SEED_BACKUP="\${REMOTE_SEED_PARENT}/.plush-seed-prev-\${RUN_ID}"
  [[ ! -e "$PREV_SEED_BACKUP" ]]
  SEED_BACKUP_INTENDED=true
  mv -- "$REMOTE_SEED_DIR" "$PREV_SEED_BACKUP"
  [[ -d "$PREV_SEED_BACKUP" && ! -e "$REMOTE_SEED_DIR" ]]
  SEED_BACKUP_DONE=true
fi

SANDBOX_SWITCH_INTENDED=true
mv -f -- "$STAGING_SANDBOX" "$SANDBOX_TARGET"
SANDBOX_SWITCHED=true
STAGING_SANDBOX=""
SEED_SWITCH_INTENDED=true
mv -- "$STAGING_SEED" "$REMOTE_SEED_DIR"
SEED_SWITCHED=true
STAGING_SEED=""
trap 'exit 130' HUP INT TERM
if [[ "$SIGNAL_DEFERRED" == true ]]; then
  exit 130
fi

# 4. 完整读回：沙箱身份 + SHA + preflight、种子目录与三件套权限和 SHA
[[ "$(stat -c '%U:%G:%a' "$SANDBOX_TARGET")" == "\${ROOT_OWNER}:755" ]]
[[ "$(sha256sum "$SANDBOX_TARGET" | awk '{print $1}')" == "$EXPECTED_SANDBOX_SCRIPT_SHA" ]]
sudo -u "$RUNNER_USER" sudo -n "$SANDBOX_TARGET" preflight 999999 >/dev/null
verify_seed_dir "$REMOTE_SEED_DIR"
NEW_VERSION_VERIFIED=true

if [[ "$SERVICE_WAS_ACTIVE" == true ]]; then
  trap 'SIGNAL_DEFERRED=true' HUP INT TERM
  SERVICE_RESTART_REQUESTED=true
  systemctl start gitlab-runner
  [[ "$(systemctl is-active gitlab-runner 2>/dev/null)" == active ]]
  SERVICE_STOPPED=false
fi

COMMITTED=true
trap - EXIT
CLEANUP_OK=true
if [[ -n "$PREV_SEED_BACKUP" && -e "$PREV_SEED_BACKUP" ]]; then
  rm -rf -- "$PREV_SEED_BACKUP" || CLEANUP_OK=false
fi
if [[ -n "$PAYLOAD_RUN_DIR" && -e "$PAYLOAD_RUN_DIR" ]]; then
  rm -rf -- "$PAYLOAD_RUN_DIR" || CLEANUP_OK=false
fi
if [[ "$CLEANUP_OK" != true ]]; then
  echo "post_commit_cleanup_incomplete" >&2
  exit 76
fi
printf 'applied_ok backup=%s\n' "\${SANDBOX_BACKUP:-none}"
`;
}

function defaultSpawn(command, args, options) {
  return spawnSync(command, args, options);
}

export function applySandboxAndSeedOverSsh(
  { host, seedDir, contract, plan, sandboxScriptPath = SANDBOX_SCRIPT_PATH },
  { spawnImpl = defaultSpawn, runId = randomBytes(12).toString("hex") } = {},
) {
  const safeHost = assertSafeSshHost(host);
  if (!/^[0-9a-f]{12,64}$/u.test(runId)) {
    throw new RunnerSeedError("invalid_arguments", "非法的运行标识");
  }
  const payloadRunDir = `${REMOTE_PAYLOAD_ROOT}/run-${runId}`;
  const payloadTar = `${payloadRunDir}/payload.tar`;
  const sandboxBase64 = readFileSync(sandboxScriptPath).toString("base64");

  // 1. 使用 COPYFILE_DISABLE=1 本地打包纯三件套 tar 流并计算载荷摘要（禁止夹带 macOS 隐藏元数据）
  const tarResult = spawnImpl(
    "tar",
    ["-C", path.resolve(seedDir), "-cf", "-", ...plan.expectedEntries],
    {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
      encoding: null,
      maxBuffer: 512 * 1024 * 1024,
      timeout: 120_000,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (tarResult.error || tarResult.status !== 0 || !Buffer.isBuffer(tarResult.stdout)) {
    throw new RunnerSeedError("local_tar_failed", "本地打包冷种子流失败");
  }
  const payloadSha256 = sha256Buffer(tarResult.stdout);
  const switchScript = buildRemoteSwitchScript({
    contract,
    plan,
    sandboxBase64,
    runId,
    payloadRunDir,
    payloadSha256,
  });

  // 2. 先准备按 runId 隔离的远端 root 私有目录，再通过独立单命令流式上传 payload.tar（杜绝并发覆盖）
  const prepResult = spawnImpl(
    "ssh",
    [
      ...sshBaseArgs(safeHost),
      `sudo install -d -o root -g root -m 0700 ${REMOTE_PAYLOAD_ROOT} ${payloadRunDir}`,
    ],
    {
      encoding: "utf8",
      timeout: SSH_CONTROL_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (prepResult.error?.code === "ETIMEDOUT") {
    throw new RunnerSeedError("ssh_timeout", "远端准备阶段超时", { runId });
  }
  if (prepResult.error || prepResult.status !== 0) {
    throw new RunnerSeedError("ssh_upload_failed", "无法准备远端私有中转目录", { runId });
  }

  const uploadResult = spawnImpl(
    "ssh",
    [
      ...sshBaseArgs(safeHost),
      `sudo dd of=${payloadTar} status=none`,
    ],
    {
      input: tarResult.stdout,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: SSH_UPLOAD_TIMEOUT_MS,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  if (uploadResult.error?.code === "ETIMEDOUT") {
    throw new RunnerSeedError("ssh_timeout", "上传冷种子载荷超时", { runId });
  }
  if (uploadResult.error || uploadResult.status !== 0) {
    throw new RunnerSeedError("ssh_upload_failed", "上传冷种子载荷失败", { runId });
  }

  // 3. 通过 `sudo bash -s` 标准输入执行受控维护窗口切换脚本（单一控制边界 + 状态机回滚）
  const switchResult = spawnImpl(
    "ssh",
    [...sshBaseArgs(safeHost), "sudo bash -s"],
    {
      input: switchScript,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: SSH_CONTROL_TIMEOUT_MS,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  if (switchResult.error?.code === "ETIMEDOUT") {
    throw new RunnerSeedError("ssh_timeout", "远端切换超时，状态未知请先只读读回", { runId });
  }
  const stderrText = String(switchResult.stderr || "");
  const stderrLines = new Set(
    stderrText
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  if (switchResult.status === 76 || stderrLines.has("post_commit_cleanup_incomplete")) {
    throw new RunnerSeedError(
      "post_commit_cleanup_incomplete",
      "远端切换已提交生效，但旧备份或中转载荷清理未完成，请只读核对后精确清理",
      { runId },
    );
  }
  if (switchResult.status === 70 || stderrLines.has("rollback_incomplete")) {
    throw new RunnerSeedError("rollback_incomplete", "远端回滚未完全确认，请人工核对", { runId });
  }
  if (switchResult.status === 73 || stderrLines.has("runner_busy")) {
    throw new RunnerSeedError("runner_busy", "远端 Runner 非空闲维护窗口，已拒绝切换", { runId });
  }
  if (switchResult.status === 74 || stderrLines.has("idle_probe_failed")) {
    throw new RunnerSeedError("idle_probe_failed", "远端维护窗口探测失败，已阻断切换", { runId });
  }
  const stdoutText = String(switchResult.stdout || "").trim();
  const match = /^applied_ok backup=(\S+)$/mu.exec(stdoutText);
  if (switchResult.error || switchResult.status !== 0 || !match) {
    throw new RunnerSeedError("remote_apply_failed", "远端切换未通过，已触发回滚", { runId });
  }

  return Object.freeze({
    runId,
    rollbackBackup: match[1],
    remoteSeedDir: plan.remoteSeedDir,
    sandboxScriptSha256: contract.sandboxScriptSha256,
  });
}

export function parseArgs(argv) {
  const options = {
    mode: "preflight",
    seedDir: "",
    host: "",
    confirm: "",
    execute: false,
    allowUninstalledMetadata: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--execute") {
      options.execute = true;
      continue;
    }
    if (arg === "--allow-uninstalled-metadata") {
      options.allowUninstalledMetadata = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.mode = "help";
      return options;
    }
    const mapping = {
      "--mode": "mode",
      "--seed-dir": "seedDir",
      "--host": "host",
      "--confirm": "confirm",
    };
    if (mapping[arg]) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new RunnerSeedError("invalid_arguments", `${arg} 需要参数值`);
      }
      options[mapping[arg]] = value;
      index += 1;
      continue;
    }
    throw new RunnerSeedError("invalid_arguments", `未知参数：${arg}`);
  }
  if (!["preflight", "prepare-seed", "apply"].includes(options.mode)) {
    throw new RunnerSeedError("invalid_arguments", "--mode 必须是 preflight、prepare-seed 或 apply");
  }
  if (options.mode === "prepare-seed" && !options.seedDir) {
    throw new RunnerSeedError("invalid_arguments", "--mode prepare-seed 需要 --seed-dir");
  }
  if (options.mode === "apply" && (!options.host || !options.seedDir)) {
    throw new RunnerSeedError("invalid_arguments", "--mode apply 需要 --host 与 --seed-dir");
  }
  if (options.execute && options.mode !== "apply") {
    throw new RunnerSeedError("invalid_arguments", "--execute 仅用于 --mode apply");
  }
  if (options.execute && options.confirm !== EXPECTED_CONFIRM) {
    throw new RunnerSeedError("invalid_confirm", "确认串与当前 Playwright 运行包版本不匹配");
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.mode === "help") {
    process.stdout.write(
      [
        "用法：node server/deploy/gitlab/runner-playwright-seed.mjs [--mode preflight|prepare-seed|apply]",
        "  preflight（默认只读）：核对仓库版本、本地安装元数据、沙箱脚本及可选 --seed-dir",
        "  prepare-seed --seed-dir <dir>：下载并校验固定三件套 ZIP 与内层 chrome_sandbox",
        `  apply --host <ssh> --seed-dir <dir> [--execute --confirm ${EXPECTED_CONFIRM}]：默认预览；显式执行时冻结维护窗口、完整校验并带自动回滚切换`,
      ].join("\n") + "\n",
    );
    return;
  }

  const contract = verifyLocalPlaywrightUpgradeContract(REPO_ROOT, {
    allowUninstalledMetadata: options.allowUninstalledMetadata,
  });
  if (options.mode === "preflight") {
    const localSeed = options.seedDir
      ? await verifyLocalSeedDirectory(options.seedDir)
      : null;
    process.stdout.write(
      JSON.stringify({ status: "passed", mode: "preflight", contract, localSeed }, null, 2) + "\n",
    );
    return;
  }
  if (options.mode === "prepare-seed") {
    const localSeed = await prepareSeedDirectory(options.seedDir);
    process.stdout.write(
      JSON.stringify({ status: "passed", mode: "prepare-seed", contract, localSeed }, null, 2) + "\n",
    );
    return;
  }
  const localSeed = await verifyLocalSeedDirectory(options.seedDir);
  const plan = buildRemoteSeedPlan({ host: options.host, contract });
  if (!options.execute) {
    process.stdout.write(
      JSON.stringify(
        {
          status: "preview",
          mode: "apply",
          applied: false,
          contract,
          localSeed,
          plan: {
            host: plan.host,
            remoteSeedDir: plan.remoteSeedDir,
            sandboxTarget: plan.sandboxTarget,
            sandboxScriptSha256: plan.sandboxScriptSha256,
            expectedEntries: plan.expectedEntries,
          },
          hint: `确认维护窗口空闲后追加 --execute --confirm ${EXPECTED_CONFIRM}`,
        },
        null,
        2,
      ) + "\n",
    );
    return;
  }
  const applied = applySandboxAndSeedOverSsh({
    host: options.host,
    seedDir: options.seedDir,
    contract,
    plan,
  });
  process.stdout.write(
    JSON.stringify({ status: "applied", mode: "apply", contract, localSeed, applied }, null, 2) + "\n",
  );
}

const isDirectRun =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  main().catch((error) => {
    const reason = classifyRunnerSeedError(error);
    const runIdSuffix =
      error instanceof RunnerSeedError && error.runId ? ` runId=${error.runId}` : "";
    process.stderr.write(
      `[runner-playwright-seed] status=failed reason=${reason}${runIdSuffix}\n`,
    );
    process.exitCode = exitCodeForRunnerSeedReason(reason);
  });
}
