import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmod,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { scanSecrets, writeStagedBlobsInBatches } from "./secrets.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

const HISTORICAL_NUMBERED_DEPLOYMENT_FINGERPRINT = [
  "a971d7d96da1c27c05244542ee220e85615f57d3:scripts/qa/pha",
  "se11-private-deployment-closure.test.mjs:generic-api-key:14",
].join("");

const HISTORICAL_GITLEAKS_FINGERPRINTS = Object.freeze([
  "053cc35b6f7b207519a5de673970a842a6a9c82d:web/.npmrc:generic-api-key:2",
  "053cc35b6f7b207519a5de673970a842a6a9c82d:web/.yarnrc.yml:generic-api-key:6",
  "0f39aabc470ab2cb6d49a90f66748381aa699825:server/internal/data/inventory_repo_txn_test.go:generic-api-key:212",
  "0f39aabc470ab2cb6d49a90f66748381aa699825:server/internal/data/inventory_repo_txn_test.go:generic-api-key:265",
  "178ed06c881a3518c97204430a1bb413820239b2:server/internal/service/jsonrpc_inventory_test.go:generic-api-key:52",
  "23f466677f91a65a0f629dccabd34b8c7b8adbef:docs/product/business-records-data-map-draft.md:generic-api-key:35",
  "2ce5411a819606775431936ac5c67ed0420f2693:server/cmd/server/main_test.go:generic-api-key:185",
  "2ce5411a819606775431936ac5c67ed0420f2693:server/cmd/server/main_test.go:generic-api-key:201",
  "3a94952c7dc40d2a708d3b40b3a572ba73b1eda7:server/cmd/server/main_test.go:generic-api-key:122",
  "3a94952c7dc40d2a708d3b40b3a572ba73b1eda7:server/cmd/server/main_test.go:generic-api-key:137",
  "3a94952c7dc40d2a708d3b40b3a572ba73b1eda7:server/cmd/server/main_test.go:generic-api-key:157",
  "457e67e4079856c43cc4570bdfd9f238a57ec81a:server/cmd/server/main_test.go:generic-api-key:201",
  "457e67e4079856c43cc4570bdfd9f238a57ec81a:server/cmd/server/main_test.go:generic-api-key:217",
  "711441829c84379dc7e1d0aa65a8eaedc27350ac:server/internal/data/operational_fact_repo_test.go:generic-api-key:1340",
  "711441829c84379dc7e1d0aa65a8eaedc27350ac:server/internal/data/operational_fact_repo_test.go:generic-api-key:656",
  "9173b13649e0b8fecbc006ca11bcc0da96c3069f:server/internal/data/inventory_postgres_test.go:generic-api-key:279",
  "a971d7d96da1c27c05244542ee220e85615f57d3:config/private-deployment-template/templateConfig.mjs:generic-api-key:7",
  HISTORICAL_NUMBERED_DEPLOYMENT_FINGERPRINT,
  "a971d7d96da1c27c05244542ee220e85615f57d3:scripts/qa/private-deployment-boundaries.mjs:generic-api-key:39",
  "ed7c69956c874ec7ae1fd961fb2b6f9ec2b6697f:server/cmd/server/main_test.go:generic-api-key:107",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:192",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:209",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:447",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:472",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:491",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:526",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:76",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_postgres_test.go:generic-api-key:92",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_repo_test.go:generic-api-key:636",
  "fb73523a2d5856e6b74af9d66fe45a9aa54faa3d:server/internal/data/inventory_repo_test.go:generic-api-key:689",
]);

function git(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function commit(root, message) {
  git(root, ["add", "-A"]);
  git(root, [
    "-c",
    "user.name=Secret Gate Test",
    "-c",
    "user.email=secret-gate@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    message,
  ]);
}

async function withRepository(callback) {
  const root = await mkdtemp(path.join(os.tmpdir(), "plush-secrets-"));
  try {
    git(root, ["init", "-q"]);
    await writeFile(path.join(root, "base.txt"), "base\n", "utf8");
    commit(root, "base");
    await callback(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function fakeGitleaks(root) {
  const binDir = path.join(root, "fake-bin");
  await mkdir(binDir, { recursive: true });
  const command = path.join(binDir, "gitleaks");
  await writeFile(
    command,
    `#!/usr/bin/env bash
set -euo pipefail
if [[ "\${1:-}" == "version" ]]; then exit 0; fi
if [[ "\${1:-}" == "git" ]]; then
  shift
  log_opts=""
  while [[ $# -gt 0 ]]; do
    if [[ "$1" == "--log-opts" ]]; then log_opts="$2"; shift 2; continue; fi
    shift
  done
  set +e
  git log -p "$log_opts" | grep -F 'GATE_HISTORY_SECRET_MARKER' >/dev/null
  pipeline_statuses=("\${PIPESTATUS[@]}")
  set -e
  if [[ "\${pipeline_statuses[0]}" -ne 0 ]]; then exit 2; fi
  if [[ "\${pipeline_statuses[1]}" -eq 0 ]]; then exit 1; fi
  if [[ "\${pipeline_statuses[1]}" -ne 1 ]]; then exit 2; fi
  exit 0
fi
if [[ "\${1:-}" == "detect" ]]; then
  shift
  while [[ $# -gt 0 ]]; do
    if [[ "$1" == "--source" ]]; then
      [[ ! -f "$2/payload.txt" ]] || ! grep -qF 'GATE_STAGED_TYPE_MARKER' "$2/payload.txt" || exit 1
      break
    fi
    shift
  done
fi
exit 0
`,
    "utf8",
  );
  await chmod(command, 0o755);
  return command;
}

test("secret scan fails closed for an invalid range", async () => {
  await withRepository(async (root) => {
    assert.throws(
      () =>
        scanSecrets({
          root,
          mode: "range",
          range: "refs/heads/definitely-missing...HEAD",
        }),
      /git rev-list failed/u,
    );
  });
});

test("gitleaks allowlist is limited to the Atlas checksum path", async () => {
  const config = await readFile(path.join(REPO_ROOT, ".gitleaks.toml"), "utf8");
  assert.match(config, /\[extend\]\s+useDefault = true/u);
  assert.match(config, /\[\[allowlists\]\]/u);
  assert.match(
    config,
    /\(\^\|\/\)server\/internal\/data\/model\/migrate\/atlas\\\.sum\$/u,
  );
  assert.equal((config.match(/atlas\\\.sum/gu) || []).length, 1);
});

test("gitleaks historical baseline contains only exact immutable fingerprints", async () => {
  const baseline = await readFile(
    path.join(REPO_ROOT, ".gitleaksignore"),
    "utf8",
  );
  const fingerprints = baseline
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);

  assert.equal(fingerprints.length, 30);
  assert.equal(new Set(fingerprints).size, fingerprints.length);
  assert.deepEqual(fingerprints, HISTORICAL_GITLEAKS_FINGERPRINTS);
  for (const fingerprint of fingerprints) {
    assert.match(
      fingerprint,
      /^[0-9a-f]{40}:[^:\r\n]+:generic-api-key:[1-9][0-9]*$/u,
    );
  }
});

test("exact historical baseline does not suppress a new history secret", async () => {
  await withRepository(async (root) => {
    const base = git(root, ["rev-parse", "HEAD"]);
    await writeFile(
      path.join(root, "temporary-secret.txt"),
      "GATE_HISTORY_SECRET_MARKER\n",
      "utf8",
    );
    commit(root, "add secret");
    await rm(path.join(root, "temporary-secret.txt"));
    commit(root, "remove secret");

    const baseline = await readFile(
      path.join(REPO_ROOT, ".gitleaksignore"),
      "utf8",
    );
    assert.equal(baseline.includes("GATE_HISTORY_SECRET_MARKER"), false);

    const result = scanSecrets({
      root,
      mode: "range",
      range: `${base}..HEAD`,
      strict: true,
      gitleaksCommand: await fakeGitleaks(root),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "history-leak");
  });
});

test("staged mode reads index content and reports only a redacted path and line", async () => {
  await withRepository(async (root) => {
    await writeFile(
      path.join(root, ".npmrc"),
      "//registry.example/:_authToken=plain-text-token\n",
      "utf8",
    );
    git(root, ["add", ".npmrc"]);

    const result = scanSecrets({
      root,
      mode: "staged",
      strict: false,
      gitleaksCommand: path.join(root, "missing-gitleaks"),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "npm-token");
    assert.deepEqual(result.files, [".npmrc:1"]);
    assert.equal(JSON.stringify(result).includes("plain-text-token"), false);
  });
});

test("staged secrets scans a regular file replacing a symlink even with a harmless worktree copy", async () => {
  await withRepository(async (root) => {
    const payload = path.join(root, "payload.txt");
    await symlink("base.txt", payload);
    commit(root, "stage a symlink");
    await rm(payload);
    await writeFile(payload, "GATE_STAGED_TYPE_MARKER\n");
    git(root, ["add", "--", "payload.txt"]);
    await writeFile(payload, "harmless unstaged version\n");
    const result = scanSecrets({ root, mode: "staged", strict: true, gitleaksCommand: await fakeGitleaks(root) });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "content-leak");
  });
});

test("staged batch reader handles binary blobs, duplicate content, spaces, deletions and config files", async () => {
  await withRepository(async (root) => {
    await writeFile(path.join(root, "deleted.txt"), "to be removed\n", "utf8");
    await writeFile(path.join(root, "web/.npmrc").replace("web/.npmrc", ".npmrc"), "registry=https://registry.example/\n", "utf8");
    commit(root, "seed files");

    await mkdir(path.join(root, "dir with spaces"), { recursive: true });
    await writeFile(path.join(root, "dir with spaces", "binary [1].bin"), Buffer.from([0x00, 0xff, 0x0a, 0x89, 0x50, 0x4e, 0x47, 0x0a, 0x00]));
    await writeFile(path.join(root, "dup-a.txt"), "same staged body\n", "utf8");
    await writeFile(path.join(root, "dup-b.txt"), "same staged body\n", "utf8");
    await writeFile(path.join(root, "payload.txt"), "clean staged body\n", "utf8");
    await rm(path.join(root, "deleted.txt"));
    git(root, ["add", "-A"]);
    // Unstaged leak must not affect staged scan.
    await writeFile(path.join(root, "payload.txt"), "GATE_STAGED_TYPE_MARKER\n", "utf8");

    const clean = scanSecrets({ root, mode: "staged", strict: true, gitleaksCommand: await fakeGitleaks(root) });
    assert.equal(clean.ok, true);
    assert.equal(clean.scannedFiles, 5);

    // Stage the leak in payload.txt alongside binary/duplicate files and verify detection.
    git(root, ["add", "--", "payload.txt"]);
    const leaked = scanSecrets({ root, mode: "staged", strict: true, gitleaksCommand: await fakeGitleaks(root) });
    assert.equal(leaked.ok, false);
    assert.equal(leaked.reason, "content-leak");
  });
});

test("staged batch reader handles empty staged set and rejects unmerged stages or gitlink entries", async () => {
  await withRepository(async (root) => {
    const gitleaksCommand = await fakeGitleaks(root);
    // 1. 空暂存正常通过且扫描数为 0。
    const empty = scanSecrets({
      root,
      mode: "staged",
      strict: true,
      gitleaksCommand,
    });
    assert.equal(empty.ok, true);
    assert.equal(empty.scannedFiles, 0);

    // 2. 异常 stage（unmerged stage 2）必须显式报错，不能静默跳过。
    const blobSha = git(root, ["rev-parse", "HEAD:base.txt"]);
    execFileSync("git", ["update-index", "--index-info"], {
      cwd: root,
      input: `100644 ${blobSha} 2\tunmerged-file.txt\n`,
      encoding: "utf8",
    });
    assert.throws(
      () =>
        scanSecrets({
          root,
          mode: "staged",
          strict: true,
          gitleaksCommand,
        }),
      /unmerged staged entry/u,
    );
    git(root, ["reset", "--hard", "HEAD"]);

    // 3. 非 blob 条目（gitlink 160000）必须显式拒绝，不能静默丢弃。
    const headSha = git(root, ["rev-parse", "HEAD"]);
    execFileSync("git", ["update-index", "--index-info"], {
      cwd: root,
      input: `160000 ${headSha} 0\tsubmod-link\n`,
      encoding: "utf8",
    });
    assert.throws(
      () =>
        scanSecrets({
          root,
          mode: "staged",
          strict: true,
          gitleaksCommand,
        }),
      /unsupported staged entry mode/u,
    );
  });
});

test("staged batch writer splits multiple batches and streams oversized blobs without buffering", async () => {
  await withRepository(async (root) => {
    const smallA = "a".repeat(80);
    const smallB = "b".repeat(80);
    const oversized = "Z".repeat(512);
    await writeFile(path.join(root, "small-a.txt"), smallA, "utf8");
    await writeFile(path.join(root, "small-b.txt"), smallB, "utf8");
    await writeFile(path.join(root, "large-1.bin"), oversized, "utf8");
    await writeFile(path.join(root, "large-2.bin"), oversized, "utf8");
    git(root, ["add", "--", "small-a.txt", "small-b.txt", "large-1.bin", "large-2.bin"]);

    const stagedEntries = new Map(
      ["small-a.txt", "small-b.txt", "large-1.bin", "large-2.bin"].map((file) => [
        file,
        { mode: "100644", sha: git(root, ["rev-parse", `:${file}`]) },
      ]),
    );
    const outDir = await mkdtemp(path.join(os.tmpdir(), "plush-secrets-stream-"));
    try {
      // batchMaxBytes=240 迫使 small-a/small-b 分成两个批次，同时将 512B 的 large-1/large-2 走单对象直写流。
      const written = writeStagedBlobsInBatches(
        root,
        outDir,
        stagedEntries,
        ["small-a.txt", "small-b.txt", "large-1.bin", "large-2.bin"],
        { batchMaxBytes: 240 },
      );
      assert.deepEqual(written, ["small-a.txt", "small-b.txt", "large-1.bin", "large-2.bin"]);
      assert.equal(await readFile(path.join(outDir, "small-a.txt"), "utf8"), smallA);
      assert.equal(await readFile(path.join(outDir, "small-b.txt"), "utf8"), smallB);
      assert.equal(await readFile(path.join(outDir, "large-1.bin"), "utf8"), oversized);
      assert.equal(await readFile(path.join(outDir, "large-2.bin"), "utf8"), oversized);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });
});
