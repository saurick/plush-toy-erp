import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkCoreDependency, mcpFullSelection, mcpTestFiles } from "./plush-erp-mcp.mjs";

function read(name) {
  return JSON.parse(readFileSync(new URL("../../tools/plush-erp-mcp/" + name, import.meta.url), "utf8"));
}

test("ERP uses an immutable shared MCP dependency with matching lock integrity", () => {
  const pkg = read("package.json");
  const lock = read("package-lock.json");
  const name = "codex-collaboration-mcp";
  assert.match(checkCoreDependency(pkg, lock), /^\d+\.\d+\.\d+$/u);
  for (const spec of ["file:../workspace", "latest", pkg.dependencies[name].replace(/[a-f0-9]{40}$/u, "main")]) {
    assert.throws(() => checkCoreDependency({ dependencies: { [name]: spec } }, lock), /完整提交/u);
  }
  lock.packages["node_modules/" + name].integrity = "";
  assert.throws(() => checkCoreDependency(pkg, lock), /SHA-512/u);
});

test("MCP validation discovers portable and native activation tests separately", () => {
  const portable = mcpTestFiles("linux");
  for (const name of ["dev-server.test.mjs", "snapshot-reader.test.mjs", "gitlab.test.mjs", "acceptance-receipt.test.mjs", "macos/install-login-agent.test.mjs", "macos/tunnel-health.test.mjs"]) {
    assert.ok(portable.includes(name), name);
  }
  assert.deepEqual(mcpTestFiles("darwin").filter((name) => !portable.includes(name)), ["history.test.mjs", "snapshot.test.mjs"]);
});

test("full MCP selection only accepts the pinned local command shape", () => {
  const make = (commands) => ({ schemaVersion: "plush.ci-plan/v2", effectiveMode: "full", affected: { commands } });
  const check = { id: "mcp-integration", bin: "node", args: ["scripts/qa/plush-erp-mcp.mjs"] };
  assert.equal(mcpFullSelection(make([{ id: "full" }])), null);
  assert.deepEqual(mcpFullSelection(make([check])), { viewer: false });
  assert.deepEqual(mcpFullSelection(make([{ ...check, args: [...check.args, "--viewer"] }])), { viewer: true });
  assert.throws(() => mcpFullSelection(make([check, check])), /参数/u);
  assert.throws(() => mcpFullSelection(make([{ ...check, args: ["another-program"] }])), /参数/u);
  assert.throws(() => mcpFullSelection({ ...make([]), effectiveMode: "affected" }), /完整 CI/u);
});
