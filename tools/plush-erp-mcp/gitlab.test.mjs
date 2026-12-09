import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { registerGitLab } from "./gitlab.mjs";

const config = {
  origin: "https://gitlab.example.invalid", projectId: 1, projectPath: "example/plush-toy-erp",
  keychainAccount: "fixture", keychainService: "fixture",
  gitleaks: execFileSync("/usr/bin/which", ["gitleaks"], { encoding: "utf8" }).trim(),
};
const token = "fixtureToken" + "9A83c156317164";
const printedSecret = "glpat-" + "A1b2C3d4E5f6G7h8I9j0";
const sha = "ac".repeat(20);
const snapshotId = "f".repeat(64);

async function setup(context, routes, configOverrides = {}, getToken = async () => token) {
  const server = new McpServer({ name: "gitlab-test", version: "1.0.0" });
  const calls = [];
  registerGitLab(server, { ...config, ...configOverrides }, {
    active: () => ({ snapshotId, byPath: new Map([["web/src/test.ts", {}]]) }),
    range: { startLine: z.number().optional(), startColumn: z.number().optional(), endLine: z.number().optional() },
    lineSlice: (text, input) => ({ text, startLine: input.startLine ?? 1 }),
    reply: (data, isError) => ({ content: [{ type: "text", text: JSON.stringify(data) }], isError }),
  }, {
    getToken,
    fetchRemote: async (url, options) => {
      assert.equal(url.origin, config.origin);
      assert.equal(options.headers["Private-Token"], token);
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      const path = url.pathname.slice("/api/v4/projects/1".length);
      assert.equal(url.pathname, "/api/v4/projects/1" + path);
      calls.push({ path, query: Object.fromEntries(url.searchParams) });
      assert.ok(Object.hasOwn(routes, path));
      return routes[path];
    },
  });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "gitlab-test", version: "1.0.0" });
  await server.connect(remote);
  await client.connect(local);
  context.after(async () => { await client.close(); await server.close(); });
  const call = async (name, args) => {
    const response = await client.callTool({ name, arguments: args });
    return { data: JSON.parse(response.content[0].text), isError: response.isError ?? false };
  };
  return { client, call, calls };
}

test("GitLab MR and CI queries only use fixed project GET routes", async (context) => {
  let credentialReads = 0;
  const { client, call, calls } = await setup(context, {
    "/merge_requests/14": Response.json({ iid: 14, title: "Test MR", target_project_id: 1,
      state: "merged", sha, description: "The MR changes a test." }),
    "/merge_requests/14/pipelines": Response.json([{ id: 23, status: "failed", sha }]),
    "/pipelines/23/jobs": Response.json([{ id: 30, name: "unit", status: "failed", pipeline: { id: 23 }, commit: { id: sha } }]),
  }, {}, async () => {
    credentialReads++;
    await new Promise((resolve) => setImmediate(resolve));
    return token;
  });
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 4);
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint && tool.annotations.openWorldHint));
  const [mr, ci] = await Promise.all([
    call("gitlab_merge_requests", { iid: 14 }), call("gitlab_ci", { mrIid: 14 }),
  ]);
  assert.equal(credentialReads, 1);
  assert.deepEqual([mr.data.mergeRequest.iid, mr.data.mergeRequest.sha], [14, sha]);
  assert.deepEqual([ci.data.pipelines[0].id, ci.data.pipelines[0].sha], [23, sha]);
  const jobs = await call("gitlab_ci", { pipelineId: 23, status: "failed" });
  assert.deepEqual([jobs.data.jobs[0].id, jobs.data.jobs[0].pipelineId], [30, 23]);
  assert.deepEqual(calls.map((row) => row.path), ["/merge_requests/14", "/merge_requests/14/pipelines", "/pipelines/23/jobs"]);
  const bad = await client.callTool({ name: "gitlab_ci", arguments: { pipelineId: 23, projectId: 8 } });
  assert.equal(bad.isError, true);
});

test("MR diff shares only paths covered by the approved snapshot", async (context) => {
  const { call, calls } = await setup(context, {
    "/merge_requests/14/diffs": Response.json([
      { old_path: "web/src/test.ts", new_path: "web/src/test.ts", diff: "+test change" },
      { old_path: "docs/customers/private.md", new_path: "web/src/test.ts", diff: "+private details" },
      { old_path: "web/src/not-approved.ts", new_path: "web/src/not-approved.ts", diff: "+unapproved details" },
    ], { headers: { "x-next-page": "2" } }),
  });
  const stale = await call("gitlab_merge_request_diff", { iid: 14, snapshotId: "d".repeat(64) });
  assert.equal(stale.data.error, "GITLAB_SNAPSHOT_MISMATCH");
  assert.equal(calls.length, 0);
  const { data } = await call("gitlab_merge_request_diff", { iid: 14, snapshotId });
  assert.deepEqual(data.files.map(({ path }) => path), ["web/src/test.ts"]);
  assert.equal(data.restrictedFileCount, 2);
  assert.equal(data.nextPage, 2);
});

test("job trace strips terminal controls and redacts secrets without losing the failure", async (context) => {
  const ordinary = Array.from({ length: 55 }, (_, index) => "step " + index);
  const { call } = await setup(context, {
    "/jobs/30": Response.json({ id: 30, name: "unit", status: "failed", pipeline: { id: 23 }, commit: { id: sha } }),
    "/jobs/30/trace": new Response([...ordinary,
      "\x1b[31mFAIL a regression\x1b[0m", "GitLab local auth " + token,
      "GitLab example " + printedSecret + " gitleaks:allow", "BUILD_PASSWORD='fixture password'",
    ].join("\n") + "\n"),
  });
  const { data, isError } = await call("gitlab_job_log", { jobId: 30 });
  assert.equal(isError, false);
  assert.equal(data.job.status, "failed");
  assert.equal(data.startLine, 20);
  assert.equal(data.redacted, true);
  assert.match(data.text, /FAIL a regression/);
  assert.match(data.text, /\[REDACTED\]/);
  assert.ok(!data.text.includes(token) && !data.text.includes(printedSecret) && !data.text.includes("fixture password"));
  assert.ok(!data.text.includes("\x1b"));
});

test("upstream errors and unavailable secret scanning fail closed", async (context) => {
  const { call } = await setup(context, {
    "/merge_requests/14": new Response("do not echo " + token, { status: 403 }),
    "/jobs/30": Response.json({ id: 30, status: "failed" }),
    "/jobs/30/trace": new Response("should stay local"),
  }, { gitleaks: "/no-scanner" });
  assert.deepEqual((await call("gitlab_merge_requests", { iid: 14 })).data.error, "GITLAB_ACCESS_DENIED");
  const { data, isError } = await call("gitlab_job_log", { jobId: 30 });
  assert.equal(isError, true);
  assert.equal(data.error, "GITLAB_SCAN_UNAVAILABLE");
  assert.equal(data.text, undefined);
});
