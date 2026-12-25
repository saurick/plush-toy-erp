import os from "node:os";

import { getDeploymentTarget } from "./deployment-targets.mjs";

export function readLocalTargetIdentity() {
  return {
    platform: os.platform(),
    hostname: os.hostname(),
    username: os.userInfo().username,
    addresses: Object.values(os.networkInterfaces())
      .flat()
      .filter((network) => network?.family === "IPv4")
      .map((network) => network.address),
  };
}

// Only a registered deployment host can run its fixed read-only script locally.
// Remote clients retain the pinned SSH connection; failed SSH never falls back.
export function resolveTargetReadOnlyExecution(
  targetKey,
  { localIdentity = readLocalTargetIdentity() } = {},
) {
  const target = getDeploymentTarget(targetKey);
  const local =
    localIdentity.platform === "linux" &&
    localIdentity.hostname === target.ssh.expectedHostname &&
    localIdentity.username === target.ssh.user &&
    localIdentity.addresses.includes(target.ssh.host);
  return {
    target,
    transport: local ? "local execution" : "SSH",
    command: local ? "bash" : "ssh",
    args: local
      ? ["-s"]
      : [
          "-o",
          "BatchMode=yes",
          "-o",
          "ConnectTimeout=8",
          "-o",
          "StrictHostKeyChecking=yes",
          "-p",
          String(target.ssh.port),
          `${target.ssh.user}@${target.ssh.host}`,
          "bash",
          "-s",
        ],
  };
}

// The two fixed preflights use the same observations. A low-space warning
// must remain visible without being treated as an execution blocker.
export function targetCapacityReport(values, target, blockers, prefix) {
  const { minimumAvailableBytes, systemMinimumAvailableBytes, systemWarningAvailableBytes } = target.capacity;
  const bytes = (raw) => {
    if (raw === "unknown") return null;
    if (!/^(0|[1-9][0-9]*)$/u.test(raw) || !Number.isSafeInteger(Number(raw))) {
      throw new Error("invalid capacity measurement");
    }
    return Number(raw);
  };
  const availableBytes = bytes(values.ROOT_AVAILABLE_BYTES);
  const systemBytes = bytes(values.SYSTEM_AVAILABLE_BYTES);
  const dockerBytes = bytes(values.DOCKER_AVAILABLE_BYTES);
  const expected = new Set();
  function measure(available, minimum, disk) {
    if (available === null) {
      expected.add(prefix + (disk ? disk + "disk_capacity_unknown" : "capacity_unknown"));
      return "unknown";
    }
    if (available < minimum) {
      expected.add(prefix + disk + "disk_capacity_low");
      return "blocked";
    }
    return "passed";
  }
  const deployment = measure(availableBytes, minimumAvailableBytes, "");
  const system = measure(systemBytes, systemMinimumAvailableBytes, "system_");
  const docker = measure(dockerBytes, minimumAvailableBytes, "docker_");
  const status = expected.size ? "blocked" : "passed";
  if (values.MINIMUM_AVAILABLE_BYTES !== String(minimumAvailableBytes) ||
      values.CAPACITY_STATUS !== status ||
      [...expected].some((code) => !blockers.includes(code)) ||
      blockers.some((code) => /_capacity_(low|unknown)$/u.test(code) && !expected.has(code))) {
    throw new Error("capacity evidence contradicts the fixed contract");
  }
  return {
    status,
    // The original deployment field is a numeric lower bound even if the
    // observation failed. Its explicit unknown status always blocks execution.
    availableBytes: availableBytes ?? 0,
    minimumAvailableBytes,
    deploymentStatus: deployment,
    system: {
      status: system === "passed" && systemBytes < systemWarningAvailableBytes ? "warning" : system,
      availableBytes: systemBytes,
      minimumAvailableBytes: systemMinimumAvailableBytes,
      warningAvailableBytes: systemWarningAvailableBytes,
    },
    docker: { status: docker, availableBytes: dockerBytes, minimumAvailableBytes },
  };
}

export function capacityBlockerMessage(code) {
  const key = code.replace(/^(?:target|initialization)_/u, "");
  return {
    system_disk_capacity_low: "系统盘可用空间不足 10 GiB",
    system_disk_capacity_unknown: "无法核实系统盘的可用空间",
    docker_disk_capacity_low: "Docker 数据盘可用空间不足 30 GiB",
    docker_disk_capacity_unknown: "无法核实 Docker 数据目录所在的 NVMe 挂载或可用空间",
    disk_capacity_low: "部署盘可用空间不足 30 GiB",
    capacity_unknown: "无法核实部署盘的可用空间",
  }[key];
}
