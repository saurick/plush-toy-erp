import assert from "node:assert/strict";
import { test } from "node:test";
import { assertIdle, healthEndpoint, loginEnabled, tunnelPID, verifyTunnelHealth } from "codex-collaboration-mcp/tunnel";

const now = Date.parse("2026-12-11T13:30:00Z");
const last = new Date(now - 10_000).toISOString();
function sample() {
  return { live: true, ready: true, components: {
    mcp: { status: "ok", state: "initialized", details: { child_state: "running", transport: "stdio" } },
    "control-plane": { status: "ok", state: "polling", details: {
      last_success: last, deadline_seconds: 35, consecutive_failures: 0,
    } },
    queue: { details: { depth: 0 } },
    dispatcher: { details: { active: 0 } },
    "response-delivery": { details: { in_progress: 0 } },
  } };
}

test("launchd task ownership, running state and login overrides are independent", () => {
  const print = "  path = /test.plist\n program = /launcher\n state = running\n pid = 42\n";
  assert.equal(tunnelPID(print, "/test.plist", "/launcher"), 42);
  assert.equal(tunnelPID(print.replace("running", "waiting"), "/test.plist", "/launcher"), null);
  assert.throws(() => tunnelPID(print.replace("pid = 42", ""), "/test.plist", "/launcher"), /进程号/u);
  assert.throws(() => tunnelPID(print, "/other.plist", "/launcher"), /不匹配/u);
  assert.throws(() => tunnelPID(print, "/test.plist", "/other"), /不匹配/u);
  const disabled = 'disabled services = {\n "a.b" => disabled\n}';
  assert.equal(loginEnabled(disabled, "a.b"), false);
  assert.equal(loginEnabled(disabled, "a"), true);
  assert.equal(loginEnabled(disabled.replace("=> disabled", "=> enabled"), "a.b"), true);
  assert.throws(() => loginEnabled("unreadable", "a.b"));
});

test("the health URL must match a loopback listener of the launchd process", () => {
  const listeners = "p42\nn127.0.0.1:5001\n";
  const origin = "http://127.0.0.1:5001";
  assert.equal(healthEndpoint(origin, listeners), origin + "/health?details=true");
  for (const invalid of [origin + "/redirect", origin + "?a", origin + "0", "http://localhost:5001",
    "http://127.0.0.1:500", "http://127.0.0.1:65536", "http://example.org:5001"]) {
    assert.throws(() => healthEndpoint(invalid, listeners));
  }
});

test("a healthy or not-yet-queried stdio child needs a recent successful control plane poll", () => {
  const health = sample();
  const poll = health.components["control-plane"];
  assert.equal(verifyTunnelHealth(health, now), last);
  poll.state = "idle";
  Object.assign(health.components.mcp, { status: "unknown", state: "not_observed" });
  assert.equal(verifyTunnelHealth(health, now), last);
  for (const value of ["", "not-a-date", new Date(now - 70_000).toISOString(), new Date(now + 1).toISOString()]) {
    poll.details.last_success = value;
    assert.throws(() => verifyTunnelHealth(health, now), /轮询/u);
  }
  poll.details.last_success = last;
  for (const status of [401, 403, 429]) {
    poll.details.http_status = status;
    assert.throws(() => verifyTunnelHealth(health, now), new RegExp("HTTP " + status));
  }
});

test("client live alone cannot mask a stopped or degraded source process or a failed poll", () => {
  for (const change of [
    (h) => { h.live = false; }, (h) => { h.ready = false; },
    (h) => { h.components.mcp.status = "degraded"; },
    (h) => { h.components.mcp.details.child_state = "closed"; },
    (h) => { h.components.mcp.details.transport = "http"; },
    (h) => { h.components["control-plane"].details.consecutive_failures = 1; },
    (h) => { h.components["control-plane"].state = "backoff"; },
    (h) => { delete h.components["control-plane"].details.deadline_seconds; },
  ]) {
    const health = sample();
    change(health);
    assert.throws(() => verifyTunnelHealth(health, now));
  }
});

test("upgrade refuses pending, active, delivering and unobservable work", () => {
  assertIdle(sample());
  for (const [name, key] of [["queue", "depth"], ["dispatcher", "active"], ["response-delivery", "in_progress"]]) {
    const health = sample();
    health.components[name].details[key] = 1;
    assert.throws(() => assertIdle(health), /空闲/u);
    delete health.components[name];
    assert.throws(() => assertIdle(health), /空闲/u);
  }
});
