import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { releaseDocumentSummary } from "./release-documents.mjs";

import {
  assertReleaseArtifactManifest,
  buildReleaseArtifact,
  buildCustomerConfigEvidence,
  buildDependencySbom,
  buildMigrationEvidence,
  inspectPortableImageArchiveIdentity,
  parseReleaseArtifactArgs,
  resolveReleaseOutput,
  streamImageArchive,
} from "./release-artifact-bundle.mjs";

const commit = "a".repeat(40);
const releaseVersion = "yoyoosun-20260810.1";
const repoRoot = path.resolve(import.meta.dirname, "..", "..");

function fixtureCommand(files, paths = []) {
  return ({ args }) => {
    if (args[0] === "ls-tree") {
      return `${paths.join("\n")}\n`;
    }
    if (args[0] === "show") {
      const key = String(args[1]).slice(commit.length + 1);
      if (!(key in files)) throw new Error(`missing fixture ${key}`);
      return files[key];
    }
    throw new Error(`unexpected command ${args.join(" ")}`);
  };
}

function writeArchiveProcessFixture(root) {
  const fixture = path.join(root, "archive-process-fixture.mjs");
  writeFileSync(
    fixture,
    `import { createWriteStream, writeFileSync } from "node:fs";

const [scenario, command, ...args] = process.argv.slice(2);
if (command === "docker") {
  if (scenario === "docker-failure") {
    process.stderr.write(
      "TOKEN=hidden-value " + "bounded-diagnostic ".repeat(900),
      () => process.exit(23),
    );
  } else if (scenario === "zstd-failure") {
    const timer = setInterval(() => process.stdout.write(Buffer.alloc(4096, 1)), 5);
    process.on("SIGTERM", () => {
      clearInterval(timer);
      process.exit(143);
    });
  } else {
    process.stdout.end("server-image-data\\n");
  }
} else if (command === "zstd") {
  const outputIndex = args.indexOf("-o");
  const target = args[outputIndex + 1];
  if (
    outputIndex !== 4 ||
    args[0] !== "--quiet" ||
    args[1] !== "-1" ||
    args[2] !== "-T0" ||
    args[3] !== "--force" ||
    args.at(-1) !== "-"
  ) {
    process.stderr.write("unexpected zstd stream arguments", () => process.exit(65));
  } else if (scenario === "zstd-failure") {
    writeFileSync(target, "partial");
    process.stderr.write(
      "No space left on device POSTGRES_DSN=postgres://user:password@db/prod",
      () => process.exit(28),
    );
  } else {
    const output = createWriteStream(target);
    process.stdin.pipe(output);
    output.on("finish", () => process.exit(0));
  }
} else {
  process.stderr.write("unexpected fixture command", () => process.exit(64));
}
`,
  );
  return fixture;
}

function archiveFixtureSpawn(fixture, scenario) {
  return (command, args, options) =>
    spawn(process.execPath, [fixture, scenario, command, ...args], options);
}

test("release artifact CLI requires explicit execution and validates values", () => {
  assert.deepEqual(
    parseReleaseArtifactArgs([
      "--execute",
      "--ref",
      commit,
      "--version",
      releaseVersion,
      "--customer",
      "yoyoosun",
      "--out",
      "output/releases/example",
      "--json",
    ]),
    {
      execute: true,
      ref: commit,
      version: releaseVersion,
      customer: "yoyoosun",
      out: "output/releases/example",
      json: true,
      help: false,
    },
  );
  assert.throws(() => parseReleaseArtifactArgs(["--out"]), /missing value/u);
});

test("release artifact output is confined to output and never reuses a symlink", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "release-output-"));
  try {
    mkdirSync(path.join(root, "output"), { recursive: true });
    assert.equal(
      resolveReleaseOutput(root, "output/releases/a", commit),
      path.join(realpathSync(root), "output/releases/a"),
    );
    assert.throws(
      () => resolveReleaseOutput(root, "../outside", commit),
      /inside repository output/u,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("release image archive streams docker output into zstd without a raw intermediate", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "release-stream-"));
  const tarPath = path.join(root, "server-image.tar");
  const fixture = writeArchiveProcessFixture(root);
  try {
    const result = await streamImageArchive({
      fixedRef: `plush-toy-erp-server:${commit}`,
      tarPath,
      repoRoot: root,
      spawnProcess: archiveFixtureSpawn(fixture, "success"),
    });
    assert.equal(readFileSync(tarPath, "utf8"), "server-image-data\n");
    assert.equal(result.uncompressedSizeBytes, statSync(tarPath).size);
    assert(Number.isSafeInteger(result.saveDurationMs));
    assert(Number.isSafeInteger(result.compressionDurationMs));
    assert.equal(existsSync(`${tarPath}.uncompressed`), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("release image archive fails closed on docker save and bounds redacted diagnostics", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "release-stream-docker-"));
  const tarPath = path.join(root, "server-image.tar");
  const fixture = writeArchiveProcessFixture(root);
  try {
    await assert.rejects(
      streamImageArchive({
        fixedRef: `plush-toy-erp-server:${commit}`,
        tarPath,
        repoRoot: root,
        spawnProcess: archiveFixtureSpawn(fixture, "docker-failure"),
      }),
      (error) => {
        assert.match(error.message, /docker image save failed with exit 23/u);
        assert.match(error.message, /\[REDACTED\]/u);
        assert.match(error.message, /\[truncated\]/u);
        assert.doesNotMatch(error.message, /hidden-value/u);
        assert(error.message.length < 2_500);
        return true;
      },
    );
    assert.equal(existsSync(tarPath), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("release image archive aborts docker and removes partial output when zstd fails", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "release-stream-zstd-"));
  const tarPath = path.join(root, "server-image.tar");
  const fixture = writeArchiveProcessFixture(root);
  try {
    await assert.rejects(
      streamImageArchive({
        fixedRef: `plush-toy-erp-server:${commit}`,
        tarPath,
        repoRoot: root,
        spawnProcess: archiveFixtureSpawn(fixture, "zstd-failure"),
      }),
      (error) => {
        assert.match(error.message, /zstd failed with exit 28/u);
        assert.match(error.message, /No space left on device/u);
        assert.match(error.message, /POSTGRES_DSN=\[REDACTED\]/u);
        assert.doesNotMatch(error.message, /user:password/u);
        return true;
      },
    );
    assert.equal(existsSync(tarPath), false);
    assert.equal(existsSync(`${tarPath}.uncompressed`), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("portable image identity is derived from the archive config, not the local image store id", () => {
  const config = JSON.stringify({ architecture: "amd64", os: "linux" });
  const configDigest = `sha256:${crypto
    .createHash("sha256")
    .update(config)
    .digest("hex")}`;
  const manifest = JSON.stringify({
    schemaVersion: 2,
    config: { digest: configDigest },
  });
  const manifestDigest = `sha256:${crypto
    .createHash("sha256")
    .update(manifest)
    .digest("hex")}`;
  const image = { kind: "server", ref: `example/server:${commit}` };
  const members = new Map([
    [
      "manifest.json",
      JSON.stringify([
        {
          Config: `blobs/sha256/${configDigest.slice("sha256:".length)}`,
          RepoTags: [image.ref],
        },
      ]),
    ],
    [
      "index.json",
      JSON.stringify({
        schemaVersion: 2,
        manifests: [{ digest: manifestDigest }],
      }),
    ],
    [`blobs/sha256/${configDigest.slice("sha256:".length)}`, config],
    [`blobs/sha256/${manifestDigest.slice("sha256:".length)}`, manifest],
  ]);

  const identity = inspectPortableImageArchiveIdentity(
    "/fixture/server-image.tar",
    image,
    "/fixture",
    ({ args }) => members.get(args[2]),
  );
  assert.deepEqual(identity, { configDigest, manifestDigest });
});

test("release artifact derives migration sequence and customer source identity from committed files", () => {
  const migrationPaths = [
    "server/internal/data/model/migrate/20260101010101_first.sql",
    "server/internal/data/model/migrate/20260202020202_second.sql",
  ];
  const files = {
    [migrationPaths[0]]: "CREATE TABLE one(id int);\n",
    [migrationPaths[1]]: "CREATE TABLE two(id int);\n",
    "config/customers/yoyoosun/customerPackage.mjs":
      'export const value = { customerKey: "yoyoosun", packageKey: "yoyoosun-customer-package", status: "draft", runtimeEnabled: false };\n',
    "config/customers/yoyoosun/roleFlowMatrix.mjs":
      "export const roles = [];\n",
  };
  const runCommand = fixtureCommand(files, migrationPaths);
  const migration = buildMigrationEvidence({
    repoRoot: "/fixture",
    commit,
    runCommand,
  });
  assert.equal(migration.latest, "20260202020202");
  assert.equal(migration.fileCount, 2);
  assert.match(migration.sequenceSha256, /^[a-f0-9]{64}$/u);
  const config = buildCustomerConfigEvidence({
    repoRoot: "/fixture",
    commit,
    runCommand,
  });
  assert.equal(config.packageKey, "yoyoosun-customer-package");
  assert.equal(Object.hasOwn(config, "expectedRuntimeRevision"), false);
  assert.equal(config.sourceRuntimeEnabled, false);
  assert.match(config.sourceSha256, /^[a-f0-9]{64}$/u);
});

test("release customer source identity accepts the current package and rejects versioned or foreign keys", () => {
  const packagePath = "config/customers/yoyoosun/customerPackage.mjs";
  const rolePath = "config/customers/yoyoosun/roleFlowMatrix.mjs";
  const files = {
    [packagePath]: readFileSync(path.join(repoRoot, packagePath), "utf8"),
    [rolePath]: readFileSync(path.join(repoRoot, rolePath), "utf8"),
  };
  const build = (source) => buildCustomerConfigEvidence({
    repoRoot: "/fixture",
    commit,
    runCommand: fixtureCommand({ ...files, [packagePath]: source }),
  });
  const current = build(files[packagePath]);
  assert.equal(current.packageKey, "yoyoosun-customer-package");
  assert.equal(Object.hasOwn(current, "expectedRuntimeRevision"), false);
  for (const packageKey of ["yoyoosun-customer-package-v9", "foreign-customer-package", "yoyoosun-customer-package-test", ""]) {
    assert.throws(
      () => build(`export const value = { packageKey: "${packageKey}" };`),
      /committed customer package key is missing or invalid/u,
    );
  }
});

test("release artifact builds a non-empty CycloneDX dependency inventory", () => {
  const files = {
    "server/go.sum":
      "example.com/module v1.2.3 h1:one\nexample.com/module v1.2.3/go.mod h1:two\n",
    "web/pnpm-lock.yaml":
      "lockfileVersion: '9.0'\npackages:\n\n  '@scope/pkg@2.0.0':\n    resolution: {}\n\n  plain@1.0.0:\n    resolution: {}\n\nsnapshots:\n",
    "server/Dockerfile":
      "ARG NODE_BUILDER_IMAGE=node:24.22.1\nARG GO_BUILDER_IMAGE=golang:1.26.8\nARG RUNTIME_BASE_IMAGE=debian:bookworm-slim\n",
    "web/Dockerfile": "ARG UNUSED_DEVELOPMENT_IMAGE=example.invalid/unused:1\n",
  };
  const sbom = buildDependencySbom({
    repoRoot: "/fixture",
    commit,
    customer: "yoyoosun",
    migrationLatest: "20260202020202",
    createdAt: "2026-07-28T00:00:00.000Z",
    runCommand: fixtureCommand(files),
  });
  assert.equal(sbom.bomFormat, "CycloneDX");
  assert.equal(sbom.specVersion, "1.5");
  assert(sbom.components.length >= 6);
  assert(
    sbom.components.some(
      (item) => item.name === "@scope/pkg" && item.version === "2.0.0",
    ),
  );
  assert(sbom.components.some((item) => item.name === "example.com/module"));
  assert.equal(
    sbom.components.some((item) => item.name === "example.invalid/unused:1"),
    false,
  );
});

test("release image builders consume the committed generated projection without a Go toolchain", () => {
  const webDockerfile = readFileSync(
    path.join(repoRoot, "web", "Dockerfile"),
    "utf8",
  );
  const serverDockerfile = readFileSync(
    path.join(repoRoot, "server", "Dockerfile"),
    "utf8",
  );
  const packageJson = JSON.parse(
    readFileSync(path.join(repoRoot, "web", "package.json"), "utf8"),
  );

  assert.equal(
    packageJson.scripts["build:committed"],
    "vite build --config vite.config.mjs",
  );
  assert.match(webDockerfile, /RUN pnpm build:committed/u);
  assert.match(serverDockerfile, /RUN pnpm run build:committed/u);
  assert.match(serverDockerfile, /COPY web\/\*\.mjs \.\//u);
  assert.match(
    serverDockerfile,
    /^COPY web\/index\.html web\/\.env\.production \.\/$/mu,
    "the production Web builder must resolve the public title and base URL",
  );
  assert.match(
    serverDockerfile,
    /^COPY server\/internal\/unitpolicy\/units[.]json \/server\/internal\/unitpolicy\/units[.]json$/mu,
  );
  assert.match(
    webDockerfile,
    /^COPY server\/internal\/unitpolicy\/units[.]json [.]\/server\/internal\/unitpolicy\/units[.]json$/mu,
  );
  assert.doesNotMatch(serverDockerfile, /COPY web\/dev-server/u);
  assert.doesNotMatch(serverDockerfile, /COPY scripts \/scripts/u);
  assert.match(
    serverDockerfile,
    /COPY scripts\/dev-ports\.mjs scripts\/local-runtime-preflight-core\.mjs \/scripts\//u,
  );
  assert.match(
    serverDockerfile,
    /COPY scripts\/build\/apply-customer-web-config\.mjs \/scripts\/build\/apply-customer-web-config\.mjs/u,
  );
  assert.match(
    serverDockerfile,
    /^RUN install -d -o app -g app -m 0555 \/app\/configs$/mu,
  );
  assert.match(
    serverDockerfile,
    /^COPY --chown=app:app --chmod=0444 --from=go-builder \/src\/configs\/prod\/config[.]yaml \/app\/configs\/config[.]yaml$/mu,
  );
  assert.match(
    serverDockerfile,
    /^RUN install -d -o node -g node -m 0555 \/app\/build \/app\/scripts \/app\/src\/common\/consts$/mu,
  );
  assert.match(
    serverDockerfile,
    /^COPY --chown=node:node --from=web-builder \/web\/build [.][\/]build$/mu,
  );
  assert.match(
    serverDockerfile,
    /^COPY --chown=node:node --chmod=0444 web\/scripts\/serveStaticApp[.]mjs [.][\/]scripts\/serveStaticApp[.]mjs$/mu,
  );
  assert.match(serverDockerfile, /^RUN chmod -R u=rX,go=rX \/app\/build$/mu);
  for (const dockerfile of [webDockerfile, serverDockerfile]) {
    assert.match(dockerfile, /^COPY web\/patches [.]\/(?:web\/)?patches$/mu);
    assert.ok(
      dockerfile.indexOf("COPY web/patches") <
        dockerfile.indexOf("pnpm install --frozen-lockfile"),
      "dependency patches must exist before the locked installation",
    );
    assert.doesNotMatch(
      dockerfile,
      /pnpm build:all|pnpm run build(?:\s|&&)|gen-error-codes/u,
    );
    assert.doesNotMatch(dockerfile, /COPY server\/internal\/errcode/u);
  }
});

test("both Web runtimes carry the static service entrypoint and its relative module closure", () => {
  const modules = new Set();
  const pending = ["web/scripts/serveStaticApp.mjs"];
  while (pending.length) {
    const file = pending.pop();
    if (modules.has(file)) continue;
    modules.add(file);
    const source = readFileSync(path.join(repoRoot, file), "utf8");
    for (const match of source.matchAll(
      /\b(?:from\s*|import\s*(?:\(\s*)?)["'](\.[^"']+)["']/gu,
    )) {
      const dependency = path.posix.normalize(
        path.posix.join(path.posix.dirname(file), match[1]),
      );
      assert.ok(dependency.startsWith("web/"), "Web runtime dependency must remain inside web");
      pending.push(dependency);
    }
  }
  for (const [file, stage, sourcePrefix] of [
    ["server/Dockerfile", "web-runtime", ""],
    ["web/Dockerfile", "runtime", "/app/"],
  ]) {
    const source = readFileSync(path.join(repoRoot, file), "utf8");
    const runtime = source.split(` AS ${stage}\n`)[1].split(/\nFROM /u)[0];
    const copies = [...runtime.matchAll(/^COPY\s+(.+)$/gmu)].map((match) => {
      const fields = match[1].split(/\s+/u).filter((value) => !value.startsWith("--"));
      return { source: fields[0], destination: path.posix.normalize(fields.at(-1)) };
    });
    for (const module of modules) {
      assert.ok(
        copies.some((copy) =>
          copy.source === sourcePrefix + module &&
          copy.destination === module.slice("web/".length)),
        `${file} must package runtime module ${module}`,
      );
    }
  }
});

test("production Web JSON imports outside web are present in both image builders", () => {
  const sourceRoot = path.join(repoRoot, "web/src");
  const contracts = new Set();
  const entries = readdirSync(sourceRoot, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !/\.(?:js|jsx|mjs)$/u.test(entry.name) || /\.test\./u.test(entry.name)) {
      continue;
    }
    const filename = path.join(entry.parentPath, entry.name);
    const relative = path.relative(sourceRoot, filename).split(path.sep).join("/");
    if (relative.startsWith("dev-workbench/") || relative.startsWith("mocks/")) continue;
    const source = readFileSync(filename, "utf8");
    for (const match of source.matchAll(/\bfrom\s+["'](\.[^"']+\.json)["']/gu)) {
      const resolved = path.resolve(path.dirname(filename), match[1]);
      const imported = path.relative(repoRoot, resolved).split(path.sep).join("/");
      if (imported.startsWith("server/")) contracts.add(imported);
    }
  }
  assert.ok(contracts.size > 0, "the production shared-data import inventory must not be empty");
  for (const [dockerfile, workdir, repositoryMount] of [
    ["server/Dockerfile", "/web", "/"],
    ["web/Dockerfile", "/app", "/app"],
  ]) {
    // Only copies before the first Web build can satisfy its imports; a later
    // Go stage or runtime copy must not make a missing build input appear valid.
    const builder = readFileSync(path.join(repoRoot, dockerfile), "utf8")
      .split(/^RUN pnpm (?:run )?build:committed/mu)[0];
    const copiedFiles = new Map(
      [...builder.matchAll(/^COPY\s+(server\/\S+\.json)\s+(\S+)\s*$/gmu)]
        .map((match) => [match[1], path.posix.resolve(workdir, match[2])]),
    );
    for (const contract of contracts) {
      assert.ok(existsSync(path.join(repoRoot, contract)), `${contract} is missing from the source tree`);
      assert.equal(
        copiedFiles.get(contract),
        path.posix.join(repositoryMount, contract),
        `${dockerfile} must copy the production Web dependency ${contract} before building`,
      );
    }
  }
});

test("release artifact manifest rejects mismatched or incomplete image evidence", () => {
  const image = (kind) => ({
    kind,
    ref: `example/${kind}:${commit}`,
    contentId: `sha256:${"b".repeat(64)}`,
    platform: "linux/amd64",
    gitSha: commit,
    archive: {
      file: `${kind}.tar`,
      sha256: "c".repeat(64),
      sizeBytes: 1,
    },
    metadataSecretScan: { passed: true },
  });
  const manifest = {
    schemaVersion: "plush-release-artifact/v1",
    passed: true,
    git: {
      commit,
      head: commit,
      worktreeClean: true,
    },
    sourceArchive: {
      secretScan: "passed",
      sha256: "d".repeat(64),
    },
    migration: {
      latest: "20260202020202",
      sequenceSha256: "e".repeat(64),
    },
    customerConfig: {
      sourceSha256: "f".repeat(64),
    },
    sbom: {
      sha256: "1".repeat(64),
    },
    performance: {
      build: {
        schemaVersion: "plush.release-build-performance/v1",
        durationMs: 123_000,
        cacheMode: "builder",
        completedVertexCount: 10,
        cacheHitCount: 8,
        cacheMissCount: 2,
        cacheHitRateBasisPoints: 8_000,
      },
    },
    images: [image("server"), image("web")],
  };
  assert.equal(assertReleaseArtifactManifest(manifest), manifest);
  assert.equal(
    assertReleaseArtifactManifest({
      ...manifest,
      images: manifest.images.map((entry) => ({
        ...entry,
        archive: {
          ...entry.archive,
          compression: "zstd",
          compressionLevel: 3,
          compressionDurationMs: 12,
          uncompressedSizeBytes: 2,
        },
      })),
    }).images[0].archive.compression,
    "zstd",
  );
  assert.throws(
    () =>
      assertReleaseArtifactManifest({
        ...manifest,
        images: [image("server"), { ...image("web"), gitSha: "0".repeat(40) }],
      }),
    /image entry is invalid/u,
  );
  assert.throws(
    () =>
      assertReleaseArtifactManifest({
        ...manifest,
        performance: {
          build: {
            ...manifest.performance.build,
            cacheHitCount: 9,
          },
        },
      }),
    /manifest is invalid/u,
  );
  assert.throws(
    () =>
      assertReleaseArtifactManifest({
        ...manifest,
        images: [
          {
            ...image("server"),
            archive: {
              ...image("server").archive,
              compression: "zstd",
              compressionLevel: 9,
              compressionDurationMs: 1,
              uncompressedSizeBytes: 1,
            },
          },
          image("web"),
        ],
      }),
    /image entry is invalid/u,
  );
});

test("release artifact builder normalizes the source hash and writes complete checksums", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "release-bundle-"));
  const migrationPath =
    "server/internal/data/model/migrate/20260202020202_release.sql";
  const files = {
    [migrationPath]: "CREATE TABLE release_fixture(id int);\n",
    "config/customers/yoyoosun/customerPackage.mjs":
      'export const value = { packageKey: "yoyoosun-customer-package", status: "active", runtimeEnabled: true };\n',
    "config/customers/yoyoosun/roleFlowMatrix.mjs":
      "export const roles = [];\n",
    "server/go.sum": "example.com/module v1.2.3 h1:one\n",
    "server/go.mod": "module example.com/release\n\ntoolchain go1.26.8\n",
    "web/pnpm-lock.yaml":
      "lockfileVersion: '9.0'\npackages:\n\n  plain@1.0.0:\n    resolution: {}\n\nsnapshots:\n",
    "server/Dockerfile":
      "ARG GO_BUILDER_IMAGE=golang:1.26.8\nARG RUNTIME_BASE_IMAGE=debian:bookworm-slim\n",
    "web/Dockerfile":
      "ARG NODE_BUILDER_IMAGE=node:24.22.1\nARG RUNTIME_BASE_IMAGE=node:24.22.1-slim\n",
    "web/package.json":
      '{"packageManager":"pnpm@10.34.5","name":"fixture","version":"1.0.0"}\n',
  };
  const sourceImages = {
    server: `plush-source-archive-server:${commit.slice(0, 12)}`,
    web: `plush-source-archive-web:${commit.slice(0, 12)}`,
  };
  const runCommand = ({ command, args }) => {
    if (command === "git") {
      if (args[0] === "ls-tree") return `${migrationPath}\n`;
      if (args[0] === "show") {
        const key = String(args[1]).slice(commit.length + 1);
        if (!(key in files)) throw new Error(`missing fixture ${key}`);
        return files[key];
      }
    }
    if (command === "docker") {
      if (args[0] === "image" && args[1] === "tag") return "";
      if (args[0] === "image" && args[1] === "inspect") {
        const kind = String(args[2]).includes("-server:") ? "server" : "web";
        const idDigit = kind === "server" ? "2" : "3";
        return JSON.stringify([
          {
            Id: `sha256:${idDigit.repeat(64)}`,
            Os: "linux",
            Architecture: "amd64",
            Size: 128,
            Config: {
              Env: [`GIT_SHA=${commit}`, `RELEASE_VERSION=${releaseVersion}`],
              Labels: {},
            },
          },
        ]);
      }
      if (args[0] === "version") return "27.5.1\n";
      if (args[0] === "buildx") return "github.com/docker/buildx v0.30.1\n";
    }
    if (command === "zstd") {
      if (args[0] === "--version") return "*** Zstandard CLI (64-bit) v1.5.7\n";
    }
    throw new Error(`unexpected command ${command} ${args.join(" ")}`);
  };
  const streamArchive = async ({ fixedRef, tarPath }) => {
    const source = `${fixedRef.includes("-server:") ? "server" : "web"}-archive\n`;
    writeFileSync(tarPath, `zstd:${source}`);
    return {
      saveDurationMs: 4,
      compressionDurationMs: 5,
      uncompressedSizeBytes: Buffer.byteLength(source),
    };
  };
  const inspectArchiveIdentity = (_tarPath, image) => {
    const digit = image.kind === "server" ? "2" : "3";
    return {
      configDigest: `sha256:${digit.repeat(64)}`,
      manifestDigest: `sha256:${(image.kind === "server" ? "4" : "5").repeat(64)}`,
    };
  };

  try {
    const report = await buildReleaseArtifact(
      {
        ref: "HEAD",
        version: releaseVersion,
        customer: "yoyoosun",
        out: "output/releases/fixture",
      },
      {
        repoRoot: root,
        readDocuments: (directory, options) => {
          assert.equal(directory, realpathSync(root));
          assert.equal(options.verify, true);
          return releaseDocumentSummary(documentReport(), options);
        },
        runSourceArchiveReleaseCheck: async () => ({
          commit,
          releaseVersion,
          head: commit,
          ref: "HEAD",
          refIsHead: true,
          worktreeClean: true,
          archiveSha256: `sha256:${"9".repeat(64)}`,
          inventory: { fileCount: 9 },
          repositoryBoundary: { passed: true },
          releaseCheckPassed: true,
          formalEvidenceEligible: true,
          dockerBuilt: true,
          dockerImages: [sourceImages.web, sourceImages.server],
          buildPerformance: {
            schemaVersion: "plush.release-build-performance/v1",
            durationMs: 45_000,
            cacheMode: "builder",
            completedVertexCount: 20,
            cacheHitCount: 15,
            cacheMissCount: 5,
            cacheHitRateBasisPoints: 7_500,
          },
        }),
        runCommand,
        streamImageArchive: streamArchive,
        inspectPortableImageArchiveIdentity: inspectArchiveIdentity,
        verifyPdfRuntime: async ({ sourceImage, commit: checkedCommit }) => {
          assert.equal(sourceImage, sourceImages.server);
          assert.equal(checkedCommit, commit);
          return {
            status: "passed",
            sourceCommit: commit,
            imageId: `sha256:${"2".repeat(64)}`,
            packages: [
              { name: "chromium", version: "152.0.7977.82-1~deb12u1" },
            ],
            businessPdfChecks: {
              status: "passed",
              results: [
                "material-purchase-contract",
                "processing-contract",
                "engineering-material-detail",
                "engineering-color-card",
                "engineering-work-instruction",
              ].map((key) => ({ file: `print-snapshot-${key}.pdf`, pages: 1 })),
            },
          };
        },
      },
    );
    const output = path.join(root, report.outputDirectory);
    const manifest = JSON.parse(
      readFileSync(path.join(output, "release-artifact.json"), "utf8"),
    );
    const checksums = readFileSync(
      path.join(output, "checksums.sha256"),
      "utf8",
    );

    const sbom = JSON.parse(
      readFileSync(path.join(output, "sbom.cdx.json"), "utf8"),
    );
    assert(
      sbom.components.some(
        (item) =>
          item.name === "chromium" && item.purl.startsWith("pkg:deb/debian/"),
      ),
    );
    assert(
      sbom.metadata.component.properties.some(
        (item) =>
          item.name === "pdf.runtime" &&
          JSON.parse(item.value).status === "passed",
      ),
    );
    assert.equal(manifest.sourceArchive.sha256, "9".repeat(64));
    assert.equal(manifest.releaseVersion, releaseVersion);
    assert(
      manifest.images.every((image) => image.releaseVersion === releaseVersion),
    );
    assert.equal(manifest.performance.build.cacheHitRateBasisPoints, 7_500);
    assert.equal(manifest.images.length, 2);
    assert(
      manifest.images.every((image) =>
        /^sha256:[a-f0-9]{64}$/u.test(image.archive.manifestDigest),
      ),
    );
    assert(
      manifest.images.every((image) =>
        Number.isSafeInteger(image.archive.saveDurationMs),
      ),
    );
    assert(
      manifest.images.every(
        (image) =>
          image.archive.compression === "zstd" &&
          image.archive.compressionLevel === 1 &&
          Number.isSafeInteger(image.archive.compressionDurationMs) &&
          Number.isSafeInteger(image.archive.uncompressedSizeBytes),
      ),
    );
    assert.match(manifest.toolchain.zstd, /Zstandard CLI/u);
    assert.equal(checksums.trim().split("\n").length, 4);
    assert.match(checksums, /^[a-f0-9]{64}  release-artifact\.json$/mu);
    assert.match(checksums, /^[a-f0-9]{64}  sbom\.cdx\.json$/mu);
    assert.match(checksums, /^[a-f0-9]{64}  server-image\.tar$/mu);
    assert.match(checksums, /^[a-f0-9]{64}  web-image\.tar$/mu);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("release artifact help is runnable without building", async () => {
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, "release-artifact-bundle.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /linux\/amd64/u);
  assert.match(result.stdout, /CycloneDX/u);
});

function documentReport() {
  return {
    format: "plush.document-check.v1",
    generators: { api: "passed", dictionary: "passed" },
    entries: ["verified", "unchanged", "unbound"].map((state) => ({ state })),
    broken: [],
  };
}

test("正式打包只接受同版文档核对，失败时不启动源码打包或 Docker", async () => {
  const report = documentReport();
  const check = (input) => releaseDocumentSummary(input, { verify: true });
  assert.equal(check(report).ready, true);
  assert.equal(releaseDocumentSummary({ ...report, generators: null }).ready, true);
  for (const input of [
    null, { ...report, entries: [] }, { ...report, broken: ["missing"] },
    { ...report, generators: null },
    { ...report, generators: { api: "passed", dictionary: "failed" } },
    { ...report, generators: { api: "failed", dictionary: "passed" } },
    ...["blocked", "review", "unverified", "unknown"].map((state) => ({
      ...report, entries: [...report.entries, { state, file: "private.md" }],
    })),
  ]) {
    const summary = check(input);
    assert.doesNotMatch(JSON.stringify(summary), /private.md/u);
    await assert.rejects(buildReleaseArtifact({}, {
      readDocuments: () => summary,
      runSourceArchiveReleaseCheck: () => assert.fail("不应启动构建"),
    }), { code: "release_documents_not_ready" });
  }
  assert.equal(releaseDocumentSummary(report, { exitCode: 1 }).ready, false);
});
