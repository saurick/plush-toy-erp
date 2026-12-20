import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const server = fileURLToPath(new URL("./server.mjs", import.meta.url));
export const snapshotProgram = fileURLToPath(new URL("./snapshot.mjs", import.meta.url));
export const viewProgram = fileURLToPath(new URL("./visualization/export.mjs", import.meta.url));

export function git(repo, ...args) {
  return execFileSync("git", [
    "-c", "diff.autoRefreshIndex=false", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Snapshot fixture", "-c", "user.email=fixture@example.invalid", ...args,
  ], { cwd: repo, env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: "0" }, stdio: ["ignore", "pipe", "pipe"] });
}

export function fixture(context) {
  const temp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "plush-erp-fixture-")));
  const repo = path.join(temp, "plush-toy-erp");
  const state = path.join(temp, "state");
  mkdirSync(repo);
  mkdirSync(state, { mode: 0o700 });
  git(repo, "init", "-q", "-b", "main");
  const write = (relative, text) => {
    const file = path.join(repo, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  context.after(() => {
    const releaseDirectory = (directory) => {
      chmodSync(directory, 0o700);
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) releaseDirectory(path.join(directory, entry.name));
      }
    };
    releaseDirectory(temp);
    rmSync(temp, { recursive: true });
  });
  return { temp, repo, state, write };
}

export function runSnapshot(...args) {
  return JSON.parse(execFileSync(process.execPath, [snapshotProgram, ...args], { encoding: "utf8" }));
}

export async function connect(context, ...args) {
  const client = new Client({ name: "snapshot-check", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [server, ...args], stderr: "inherit" });
  await client.connect(transport);
  context.after(async () => client.close());
  const call = async (name, input) => {
    const result = await client.callTool({ name, arguments: input });
    return { ...JSON.parse(result.content[0].text), isError: result.isError ?? false };
  };
  return { client, call };
}
