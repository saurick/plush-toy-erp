import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";

import { getDeploymentTarget } from "./deployment-targets.mjs";
import {
  buildRemoteTargetInitializationPreflightScript,
  parseRemoteTargetInitializationPreflight,
  runTargetInitializationPreflight,
  runTargetInitializationPreflightAsync,
} from "./target-initialization-preflight.mjs";

function remoteReport(overrides = {}) {
  return {
    SCHEMA_VERSION: "plush.remote-target-initialization-preflight/v1",
    STATUS: "eligible",
    TARGET: "demo-133",
    HOSTNAME: "r740xd",
    USER: "root",
    ROOT_STATE: "absent",
    TARGET_CONTAINER_COUNT: "0",
    TARGET_NETWORK_COUNT: "0",
    PUBLIC_CONTAINER_COUNT: "0",
    TCP_CONFLICT_COUNT: "0",
    UDP_CONFLICT_COUNT: "0",
    SYSTEM_AVAILABLE_BYTES: String(20 * 1024 ** 3),
    DOCKER_AVAILABLE_BYTES: String(60 * 1024 ** 3),
    ROOT_AVAILABLE_BYTES: String(40 * 1024 ** 3),
    MINIMUM_AVAILABLE_BYTES: String(30 * 1024 ** 3),
    CAPACITY_STATUS: "passed",
    TOOLING_STATUS: "passed",
    ATLAS_STATUS: "passed",
    BASE_IMAGES_STATUS: "passed",
    BLOCKERS: "none",
    ...overrides,
  };
}

function serialize(values) {
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n")}\n`;
}

test("initialization preflight source binds only the registered target and parses as Bash", () => {
  const target = getDeploymentTarget("demo-133");
  const script = buildRemoteTargetInitializationPreflightScript(target);
  const syntax = spawnSync("bash", ["-n"], {
    input: script,
    encoding: "utf8",
  });

  assert.equal(syntax.status, 0, syntax.stderr);
  assert.match(script, /root=\/root\/deploy\/plush-toy-erp-demo-v1/u);
  assert.match(script, /postgres:18.6/u);
  assert.match(
    script,
    /jaegertracing\/jaeger:2\.21\.0@sha256:3d0ac795ff98aa04d1be04311d2dac6c25b4bfc8322dc02e53bc5b170c5018c3/u,
  );
  assert.doesNotMatch(script, /admin\.yoyoosun\.net/u);
  assert.doesNotMatch(script, /__[A-Z0-9_]+__/u);
  assert.match(script, /read_initialization_sms_provider \/etc\/plush-toy-erp\/sms-provider[.]env initialization_sms_provider/u);
  assert.match(script, /block initialization_sms_provider_unprepared/u);
});

test("initialization preflight accepts one pristine eligible report", () => {
  const target = getDeploymentTarget("demo-133");
  const report = parseRemoteTargetInitializationPreflight(
    serialize(remoteReport()),
    target,
  );

  assert.equal(report.status, "eligible");
  assert.equal(report.rootState, "absent");
  assert.deepEqual(report.blockers, []);
  assert.equal(report.capacity.minimumAvailableBytes, 30 * 1024 ** 3);
});

test("initialization preflight rejects a contradictory eligible report", () => {
  const target = getDeploymentTarget("demo-133");
  assert.throws(
    () =>
      parseRemoteTargetInitializationPreflight(
        serialize(
          remoteReport({
            ROOT_STATE: "present",
            BLOCKERS: "initialization_root_not_absent",
          }),
        ),
        target,
      ),
    /contract is inconsistent/u,
  );
});

test("synchronous initialization preflight returns only the redacted public contract", () => {
  let invocation;
  const report = runTargetInitializationPreflight("demo-133", {
    now: "2026-08-31T00:00:00.000Z",
    localIdentity: {
      platform: "darwin",
      hostname: "developer-mac",
      username: "developer",
      addresses: ["192.168.0.20"],
    },
    runCommand(command, args, options) {
      invocation = { command, args, options };
      return { status: 0, stdout: serialize(remoteReport()), stderr: "" };
    },
  });

  assert.equal(invocation.command, "ssh");
  assert.equal(invocation.args.includes("StrictHostKeyChecking=yes"), true);
  assert.equal(report.status, "eligible");
  assert.equal(report.redaction.containsSecrets, false);
  assert.doesNotMatch(JSON.stringify(report), /192\.168\.0\.133/u);
  assert.match(invocation.options.input, /plush-toy-erp-demo-v1/u);
});

test("async initialization preflight uses the same registered local execution boundary", async () => {
  let invocation;
  const report = await runTargetInitializationPreflightAsync("demo-133", {
    localIdentity: {
      platform: "linux",
      hostname: "r740xd",
      username: "root",
      addresses: ["192.168.0.133"],
    },
    spawnCommand(command, args) {
      invocation = { command, args };
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.stdin = new EventEmitter();
      child.stdin.end = () =>
        queueMicrotask(() => {
          child.stdout.write(serialize(remoteReport()));
          child.emit("close", 0);
        });
      child.kill = () => {};
      return child;
    },
  });
  assert.equal(invocation.command, "bash");
  assert.deepEqual(invocation.args, ["-s"]);
  assert.equal(report.status, "eligible");
  assert.equal(report.redaction.containsCredentials, false);
});

test("initialization checks the Docker store even when the deployment tree is absent", () => {
  const target = getDeploymentTarget("demo-133");
  const parse = (input) => parseRemoteTargetInitializationPreflight(serialize(remoteReport(input)), target);
  const warning = parse({ SYSTEM_AVAILABLE_BYTES: 12 * 1024 ** 3 });
  assert.equal(warning.status, "eligible");
  assert.equal(warning.capacity.system.status, "warning");
  const low = { DOCKER_AVAILABLE_BYTES: 30 * 1024 ** 3 - 1 };
  assert.throws(() => parse(low), /capacity evidence/u);
  const report = parse({
    ...low, STATUS: "blocked", CAPACITY_STATUS: "blocked", BLOCKERS: "initialization_docker_disk_capacity_low",
  });
  assert.equal(report.capacity.docker.status, "blocked");
  assert.equal(report.capacity.deploymentStatus, "passed");
});
