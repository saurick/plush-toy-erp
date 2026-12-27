import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export async function stopOwnedService(child, graceMs = 5000) {
  const running = () =>
    child.pid && child.exitCode === null && child.signalCode === null;
  if (!running()) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  await Promise.race([exited, delay(graceMs, undefined, { ref: false })]);
  if (running()) {
    child.kill("SIGKILL");
    await Promise.race([exited, delay(5000, undefined, { ref: false })]);
  }
  assert.ok(!running(), "owned service did not stop");
}
