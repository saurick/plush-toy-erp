import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { registerGitLab } from "codex-collaboration-mcp/gitlab";
import { approvedPath } from "./policy.mjs";

const config = {
  origin: "https://gitlab.example.invalid", projectId: 1, projectPath: "example/plush-toy-erp",
  keychainAccount: "fixture", keychainService: "fixture",
  gitleaks: execFileSync("/usr/bin/which", ["gitleaks"], { encoding: "utf8" }).trim(),
};
const token = "fixtureToken" + "9A83c156317164";
const printedSecret = "glpat-" + "A1b2C3d4E5f6G7h8I9j0";
const sha = "ac".repeat(20);
const snapshotId = "f".repeat(64);

const fixtureSnapshot = () => ({ snapshotId, byPath: new Map([["web/src/test.ts", {}]]) });

async function setup(context, routes, configOverrides = {}, getToken = async () => token, active = fixtureSnapshot) {
  const server = new McpServer({ name: "gitlab-test", version: "1.0.0" });
  const calls = [];
  registerGitLab(server, { ...config, ...configOverrides }, {
    active, approvedPath,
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
      return typeof routes[path] === "function" ? routes[path]() : routes[path];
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

const mrVersion = { id: 23, merge_request_id: 301, state: "collected", head_commit_sha: sha,
  start_commit_sha: "b".repeat(40), base_commit_sha: "d".repeat(40), real_size: "9" };
const mrEndpoint = "/merge_requests/14/versions";
const shared = { old_path: "web/src/test.ts", new_path: "web/src/test.ts", diff: "+sample" };
const hidden = { old_path: "docs/customers/private.md", new_path: "web/src/test.ts", diff: "+private" };

test("MR diff shares only paths covered by the approved snapshot", async (context) => {
  const { call, calls } = await setup(context, {
    [mrEndpoint]: Response.json([mrVersion]),
    [mrEndpoint + "/23"]: Response.json({ ...mrVersion, diffs: [
      { old_path: "web/src/test.ts", new_path: "web/src/test.ts", diff: "+test change" },
      { old_path: "docs/customers/private.md", new_path: "web/src/test.ts", diff: "+private details" },
      { old_path: "web/src/not-approved.ts", new_path: "web/src/not-approved.ts", diff: "+unapproved details" },
      ...Array(5).fill(hidden), shared,
    ] }),
  });
  const stale = await call("gitlab_merge_request_diff", { iid: 14, snapshotId: "d".repeat(64) });
  assert.equal(stale.data.error, "GITLAB_SNAPSHOT_MISMATCH");
  assert.equal(calls.length, 0);
  const { data } = await call("gitlab_merge_request_diff", { iid: 14, snapshotId });
  assert.deepEqual(data.files.map(({ path }) => path), ["web/src/test.ts"]);
  assert.equal(data.restrictedFileCount, 7);
  assert.equal(data.diffVersionId, 23);
  assert.equal(data.headSha, sha);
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

test("MR pages and slices require both identities and reject a new version with the same HEAD", async (t) => {
  let latest = mrVersion;
  let body = { ...mrVersion, diffs: [...Array(8).fill(hidden), shared] };
  const { call, calls } = await setup(t, {
    [mrEndpoint]: () => Response.json([latest]),
    [mrEndpoint + "/23"]: () => Response.json(body),
  });
  const read = async (args) => (await call("gitlab_merge_request_diff", { iid: 14, ...args })).data;
  assert.equal((await read({ page: 2 })).error, "GITLAB_MR_VERSION_REQUIRED");
  assert.equal((await read({ snapshotId, path: shared.new_path })).error, "GITLAB_MR_VERSION_REQUIRED");
  assert.equal(calls.length, 0);
  const first = await read({});
  assert.equal(first.nextPage, 2);
  assert.deepEqual(first.files, []);
  const args = { page: first.nextPage, snapshotId: first.snapshotId, diffVersionId: first.diffVersionId };
  const last = await read(args);
  assert.equal(last.nextPage, undefined);
  assert.equal(last.files[0].path, shared.new_path);
  const part = { ...args, path: shared.new_path, startLine: 1 };
  const text = await read(part);
  assert.equal(text.text, "+sample");
  assert.match(text.sha256, /^[a-f0-9]{64}$/u);
  assert.equal(text.diffVersionId, first.diffVersionId);
  latest = { ...latest, id: 24 };
  for (const input of [args, part]) assert.equal((await read(input)).error, "GITLAB_MR_VERSION_CHANGED");
  latest = mrVersion;
  body = { ...body, base_commit_sha: "7".repeat(40) };
  assert.equal((await read(part)).error, "GITLAB_MR_VERSION_CHANGED");
  body = { ...mrVersion, diffs: [shared] };
  assert.equal((await read({})).error, "GITLAB_MR_INCOMPLETE");
  latest = { ...mrVersion, state: "overflow" };
  assert.equal((await read({})).error, "GITLAB_MR_INCOMPLETE");
});

test("GitLab reports paging gaps and limits separately from the final page", async (t) => {
  let next = "500";
  const { call } = await setup(t, {
    "/pipelines": () => Response.json([], { headers: { "x-next-page": next } }),
  });
  const read = async (page) => (await call("gitlab_ci", { page })).data;
  assert.equal((await read(499)).nextPage, 500);
  next = "501";
  assert.equal((await read(500)).error, "GITLAB_PAGE_LIMIT");
  for (next of ["oops", "1", "3", "0"]) assert.equal((await read(1)).error, "GITLAB_PAGE_INVALID");
  next = "";
  assert.deepEqual((await read(500)).pipelines, []);
});

test("the final snapshot check reports local changes without returning a remote patch", async (t) => {
  for (const expected of ["GITLAB_SNAPSHOT_UNAVAILABLE", "GITLAB_SNAPSHOT_MISMATCH"]) {
    let reads = 0;
    const { call } = await setup(t, {
      [mrEndpoint]: Response.json([mrVersion]),
      [mrEndpoint + "/23"]: Response.json({ ...mrVersion, diffs: [shared, ...Array(8).fill(hidden)] }),
    }, {}, undefined, () => {
      if (reads++ === 0) return fixtureSnapshot();
      if (expected === "GITLAB_SNAPSHOT_UNAVAILABLE") throw new Error("private path");
      return { ...fixtureSnapshot(), snapshotId: "a".repeat(64) };
    });
    const { data, isError } = await call("gitlab_merge_request_diff", {
      iid: 14, snapshotId, diffVersionId: mrVersion.id, path: shared.new_path,
    });
    assert.equal(isError, true);
    assert.equal(data.error, expected);
    assert.doesNotMatch(JSON.stringify(data), /private path|sample/u);
  }
});
