import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256,
  CI_PLAYWRIGHT_RUNTIME_ASSETS,
} from "./ci-playwright-runtime.mjs";
import {
  CI_BROWSER_QUALITY_LANES,
  CI_SERVER_QUALITY_LANES,
} from "./ci-quality-stage-lane.mjs";
import { CI_NODE_TEST_LANES } from "./ci-node-test-lane.mjs";
import { CI_RESOURCE_TEST_LANES } from "./ci-resource-test-lane.mjs";
import { CI_FULL_CHANGE_PATTERNS } from "./ci-plan.mjs";
import { CI_TRUST_SCHEMA } from "./ci-history-scan.mjs";

const repositoryRoot = new URL("../../", import.meta.url);
const trackedFiles = execFileSync("git", ["ls-files", "-z"], {
  cwd: repositoryRoot,
  encoding: "utf8",
  env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
})
  .split("\0")
  .filter(Boolean);

const workflow = readFileSync(
  new URL("../../.gitlab-ci.yml", import.meta.url),
  "utf8",
);
const npmrc = readFileSync(
  new URL("../../web/.npmrc", import.meta.url),
  "utf8",
);
const nodeVersion = readFileSync(
  new URL("../../.n-node-version", import.meta.url),
  "utf8",
).trim();
const compose = readFileSync(
  new URL("../../server/deploy/gitlab/compose.yml", import.meta.url),
  "utf8",
);
const installer = readFileSync(
  new URL("../../server/deploy/gitlab/install-gitlab.sh", import.meta.url),
  "utf8",
);
test("GitLab native age pruning cannot bypass the verified seven-copy policy", () => {
  assert.match(compose, /backup_keep_time'\] = \$\{GITLAB_BACKUP_KEEP_SECONDS:-0\}/u);
  assert.match(installer, /GITLAB_BACKUP_KEEP_SECONDS" == "0"/u);
  assert.match(installer, /GITLAB_BACKUP_RETENTION_COUNT" == "7"/u);
  assert.doesNotMatch(installer, /GITLAB_BACKUP_RETENTION_DAYS/u);
});
const backup = readFileSync(
  new URL("../../server/deploy/gitlab/gitlab-backup.sh", import.meta.url),
  "utf8",
);
const backupVerify = readFileSync(
  new URL(
    "../../server/deploy/gitlab/gitlab-backup-verify.sh",
    import.meta.url,
  ),
  "utf8",
);
const runnerCloudInit = readFileSync(
  new URL(
    "../../server/deploy/gitlab/runner-vm-cloud-init.yml",
    import.meta.url,
  ),
  "utf8",
);
const runnerCapacity = readFileSync(
  new URL("../../server/deploy/gitlab/runner-capacity.sh", import.meta.url),
  "utf8",
);
const runnerCapacityPolicy = readFileSync(
  new URL("../../server/deploy/gitlab/runner-capacity.env", import.meta.url),
  "utf8",
);
const runnerChromiumSandbox = readFileSync(
  new URL(
    "../../server/deploy/gitlab/runner-chromium-sandbox.sh",
    import.meta.url,
  ),
  "utf8",
);
const runnerVm = readFileSync(
  new URL("../../server/deploy/gitlab/runner-vm.sh", import.meta.url),
  "utf8",
);
const runnerCapacityEvidence = readFileSync(
  new URL("./ci-runner-capacity-evidence.mjs", import.meta.url),
  "utf8",
);
const qualityAggregate = readFileSync(
  new URL("./ci-quality-aggregate.mjs", import.meta.url),
  "utf8",
);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function yamlJobName(name) {
  return name.includes(" ") ? JSON.stringify(name) : name;
}

function yamlJobBlock(name) {
  const heading = escapeRegExp(`${yamlJobName(name)}:`);
  return workflow.match(
    new RegExp(
      `^${heading}\\n[\\s\\S]+?(?=^(?:"[^"]+"|[A-Za-z_.][^:\\n]*):\\n|(?![\\s\\S]))`,
      "mu",
    ),
  )?.[0];
}

test("CI uses the module toolchain and keeps release and Runner pins aligned", () => {
  const module = readFileSync(
    new URL("../../server/go.mod", import.meta.url),
    "utf8",
  );
  const toolchain = module.match(/^toolchain (go\d+\.\d+\.\d+)$/mu)?.[1];
  assert(toolchain);
  const version = toolchain.slice(2);
  const dockerfile = readFileSync(
    new URL("../../server/Dockerfile", import.meta.url),
    "utf8",
  );
  assert.match(
    workflow,
    /export GOTOOLCHAIN="\$\(awk '\$1 == "toolchain" \{ print \$2 \}' server\/go\.mod\)"/u,
  );
  assert.match(workflow, /test "\$\(go env GOVERSION\)" = "\$GOTOOLCHAIN"/u);
  assert(dockerfile.includes(`ARG GO_BUILDER_IMAGE=golang:${version}\n`));
  const makefile = readFileSync(new URL("../../server/Makefile", import.meta.url), "utf8");
  assert.doesNotMatch(makefile, /^(?:NODE_BUILDER_IMAGE|GO_BUILDER_IMAGE|RUNTIME_BASE_IMAGE)\s*[:?]?=/mu);
  assert.match(dockerfile, /^ARG RUNTIME_BASE_IMAGE=\S+@sha256:[a-f0-9]{64}$/mu);
  assert(runnerCloudInit.includes(`go_version=${version}\n`));
  assert.equal(
    runnerCloudInit
      .match(/test "\$\(go env GOVERSION\)" = go\d+\.\d+\.\d+/gu)
      ?.every((line) => line.endsWith(toolchain)),
    true,
  );
});

test("Node declarations and build images follow the single n version pin", () => {
  assert.match(nodeVersion, /^24\.24\.\d+$/u);
  const pkg = JSON.parse(
    readFileSync(new URL("../../web/package.json", import.meta.url), "utf8"),
  );
  assert.equal(pkg.engines.node, nodeVersion.replace(/\.\d+$/u, ".x"));
  for (const name of [".nvmrc", ".node-version"]) {
    assert.equal(existsSync(new URL(`../../${name}`, import.meta.url)), false);
  }
  const pnpm = pkg.packageManager.match(/^pnpm@(\d+\.\d+\.\d+)$/u)[1];
  assert(runnerCloudInit.includes("pnpm_version=" + pnpm + "\n"));
  const pins = [...workflow.matchAll(/test "\$\(pnpm --version\)" = "([^"]+)"/gu)];
  assert(pins.length > 0 && pins.every((match) => match[1] === pnpm));
  for (const name of ["server/Dockerfile", "web/Dockerfile"]) {
    const source = readFileSync(
      new URL(`../../${name}`, import.meta.url),
      "utf8",
    );
    assert(source.includes("npm install -g pnpm@" + pnpm + " "), name);
    const imageVersions = [...source.matchAll(/node:(\d+\.\d+\.\d+)/gu)].map(
      (match) => match[1],
    );
    assert(imageVersions.length > 0);
    assert(
      imageVersions.every((version) => version === nodeVersion),
      name,
    );
  }
  assert(runnerCloudInit.includes(`node_version=${nodeVersion}\n`));
  for (const match of runnerCloudInit.matchAll(
    /test "\$\(node --version\)" = v(\d+\.\d+\.\d+)/gu,
  )) {
    assert.equal(match[1], nodeVersion);
  }
});

test("documentation routing is guarded by the shared complete non-Markdown path set", () => {
  const rules = workflow.split("\nstages:")[0];
  const paths = [...rules.matchAll(/^          - "([^"]+)"$/gmu)].map(
    (match) => match[1],
  );
  assert.deepEqual(paths, [...CI_FULL_CHANGE_PATTERNS]);
  assert.match(rules, /CI_PIPELINE_SOURCE == "web" && \$QA_MODE == "full"/u);
  assert.match(rules, /CI_COMMIT_BEFORE_SHA == "0{40}"/u);
  assert.match(yamlJobBlock("plan"), /mode="\$CI_QUALITY_SCOPE"/u);
  const docs = yamlJobBlock("quality_docs");
  assert.match(docs, /\$CI_QUALITY_SCOPE == "docs"/u);
  assert.match(docs, /bash scripts\/qa\/affected.sh --base "\$range" --run/u);
  assert.match(
    docs,
    /pnpm --dir web install --frozen-lockfile --prefer-offline/u,
  );
  assert.match(docs, /\.flags.needsWeb/u);
  for (const job of [docs, yamlJobBlock("quality_affected")]) {
    assert.match(job, /\.flags.diagram/u);
    assert.match(job, /true\) bash scripts\/qa\/ci-diagram.sh/u);
    assert(job.indexOf("ci-diagram.sh") < job.indexOf("write_quality_completion"));
  }
  assert.doesNotMatch(docs, /docker|atlas|ci-playwright-runtime/u);
  const gate = yamlJobBlock("CI Gate");
  assert.match(gate, /job: quality_docs/u);
  assert.doesNotMatch(gate, /optional:/u);
  assert.match(gate, /release_evidence=not_produced/u);
  assert.match(gate, /test "\$effective_mode" = full/u);
});

test("each CI Gate route requires its own producer with the producer's rule", () => {
  const gate = yamlJobBlock("CI Gate");
  for (const [rule, definition, producer, artifacts] of [
    ["main_full_quality", ".main_quality_rules", "quality_aggregate", true],
    ["main_docs_quality", "quality_docs", "quality_docs", true],
    ["mr_quality", "quality_affected", "quality_affected", true],
  ]) {
    const ruleLine = `if: *${rule}`;
    assert(workflow.includes(`if: &${rule} `), definition);
    const dependencies = gate.slice(gate.indexOf(ruleLine) + ruleLine.length).split(/\n    - |\n  script:/u, 1)[0];
    assert.match(dependencies, new RegExp(`needs:\\s+- job: plan\\s+artifacts: true\\s+- job: ${producer}\\s+artifacts: ${artifacts}`, "u"));
    assert.doesNotMatch(dependencies, /optional:/u);
  }
});

test("docs and MR Gate require producer completion for the same pipeline, SHA and plan", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-gitlab-gate-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = path.join(root, "output/ci");
  mkdirSync(path.join(out, "checks"), { recursive: true });
  const script = yamlJobBlock("CI Gate").split("\n  script:\n    - |\n")[1]
    .split("\n").map((line) => line.slice(6)).join("\n");
  const sha = "a".repeat(40);
  for (const [mode, source, producer] of [
    ["docs", "push", "quality_docs"],
    ["affected", "merge_request_event", "quality_affected"],
    ["full", "merge_request_event", "quality_affected"],
  ]) {
    const plan = JSON.stringify({ effectiveMode: mode }) + "\n";
    writeFileSync(path.join(out, "plan.json"), plan);
    const run = () => spawnSync("bash", ["-c", script], {
      cwd: root, encoding: "utf8", timeout: 5_000,
      env: { ...process.env, CI_PIPELINE_SOURCE: source, CI_QUALITY_SCOPE: mode,
        CI_COMMIT_BRANCH: "main", CI_DEFAULT_BRANCH: "main", CI_COMMIT_REF_PROTECTED: "true", CI_PIPELINE_ID: "23", CI_COMMIT_SHA: sha },
    });
    const missing = run();
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, new RegExp(`missing or mismatched completion receipt: ${producer}`, "u"));
    const digest = createHash("sha256").update(plan).digest("hex");
    const receipt = path.join(out, "checks", producer);
    writeFileSync(receipt, `22:${sha}:${digest}\n`);
    assert.notEqual(run().status, 0, "old pipeline must not pass");
    writeFileSync(receipt, `23:${sha}:${digest}\n`);
    const completed = run();
    assert.equal(completed.status, 0, completed.stderr);
    assert.match(completed.stdout, /status=complete/u);
    rmSync(receipt);
  }
});

test("browser lanes wait for database network cleanup and run independently of mocked Bootstrap", () => {
  const bootstrap = readFileSync(new URL("../deploy/bootstrap-production-admin.test-support.mjs", import.meta.url), "utf8");
  assert.match(bootstrap, /const dockerPath = path.join\(binDir, "docker"\)/u);
  assert.match(bootstrap, /PATH: .\$\{fixture.binDir\}:\$\{process.env.PATH/u);
  assert.match(yamlJobBlock("quality_aggregate"), /job: quality_resource\n      artifacts: true/u);
  for (const { job } of Object.values(CI_BROWSER_QUALITY_LANES)) {
    const block = yamlJobBlock(job);
    assert.doesNotMatch(block, /job: quality_resource/u);
    for (const dependency of [
      "quality_server_schema",
      "quality_server_upgrade",
      "quality_server_critical_postgres",
    ]) {
      assert.match(
        block,
        new RegExp(`job: ${dependency}\\n      artifacts: false`, "u"),
        `${job} must wait for ${dependency} to release its Docker resources`,
      );
    }
  }
});

test("server test/build follows database cleanup without waiting for Browser", () => {
  const testBuild = yamlJobBlock("quality_server_test_build");
  for (const databaseJob of [
    "quality_server_schema",
    "quality_server_upgrade",
    "quality_server_critical_postgres",
  ]) {
    assert.match(
      testBuild,
      new RegExp(`job: ${databaseJob}\\n      artifacts: false`, "u"),
    );
    assert.doesNotMatch(
      yamlJobBlock(databaseJob),
      /job: (?:quality_server_test_build|"?quality_browser)/u,
      "A database job must not wait on a job that needs its cleanup",
    );
  }
  assert.doesNotMatch(testBuild, /job: "?quality_browser/u);
  for (const { job } of Object.values(CI_BROWSER_QUALITY_LANES)) {
    assert.doesNotMatch(
      yamlJobBlock(job),
      /job: quality_server(?:_test_build)?\n/u,
      "Browser must not wait for Go tests or the server fan-in",
    );
  }
});

test("parallel CI installs share one explicit pnpm worker limit", () => {
  const globals = workflow.match(/^variables:\n(?:  .*\n)+/mu)?.[0];
  assert.ok(globals);
  assert.match(globals, /^  PNPM_MAX_WORKERS: "2"$/mu);
  assert.equal(workflow.match(/\bPNPM_MAX_WORKERS\b/gu)?.length, 1);
});

test("Runner checkout retains only dependency caches and clears stale runtime evidence", () => {
  const flags = workflow.match(/^  GIT_CLEAN_FLAGS: "([^"]+)"$/mu)?.[1];
  assert.ok(flags, "Runner cleanup must remain explicit");
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
  const localEnvKeys = execFileSync("git", ["rev-parse", "--local-env-vars"], {
    cwd: repositoryRoot,
    encoding: "utf8",
  });
  for (const key of localEnvKeys.trim().split("\n")) {
    delete env[key];
  }
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-ci-clean-cache-"));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      env,
      stdio: "pipe",
    });
  const keep = [
    "output/cache/gitlab/pnpm-store/v10/files/package",
    "output/cache/gitlab/playwright-runtime/chrome-linux64.zip",
    "output/cache/pdf-runtime/trivy-0.67.2/trivy.tar.gz",
    "output/cache/pdf-runtime/trivy-db/db/metadata.json",
  ];
  const discard = [
    "output/cache/gitlab/pnpm-store-stale/package",
    "output/cache/gitlab/playwright-runtime-stale/archive.zip",
    "output/cache/gitlab/.playwright-runtime-123-staging/archive.zip",
    "output/cache/pdf-runtime-stale/trivy-db/metadata.json",
    "output/ci/pdf-runtime/old/vulnerabilities.json",
    "output/ci/plan.json",
    "output/ci/server-lanes/test_build.json",
    "output/qa/old-result.json",
    "output/runtime/gitlab/playwright-123/chrome",
    "web/node_modules/.modules.yaml",
    "web/build/index.html",
    "untracked.txt",
  ];
  try {
    git("init", "--quiet");
    writeFileSync(
      path.join(root, ".gitignore"),
      "output/\nweb/node_modules/\nweb/build/\n",
    );
    writeFileSync(path.join(root, "source.txt"), "current source\n");
    git("add", ".gitignore", "source.txt");
    for (const relative of [...keep, ...discard]) {
      const file = path.join(root, relative);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, relative);
    }
    git("clean", ...flags.split(" "));
    for (const relative of keep) {
      assert.equal(readFileSync(path.join(root, relative), "utf8"), relative);
    }
    for (const relative of discard) {
      assert.equal(existsSync(path.join(root, relative)), false, relative);
    }
    assert.equal(
      readFileSync(path.join(root, "source.txt"), "utf8"),
      "current source\n",
    );
    assert.equal(
      git("status", "--porcelain", "--untracked-files=all")
        .toString()
        .includes("??"),
      false,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PDF jobs share download caches with one serialized release writer", () => {
  assert.match(
    workflow,
    /^[.]pdf_runtime_cache_pull: &pdf_runtime_cache_pull\n  cache:\n    - &pdf_runtime_cache_entry\n      key:\n        prefix: plush-ci-pdf-runtime-v1\n        files:\n          - scripts\/qa\/pdf-runtime-policy[.]json\n      paths:\n        - output\/cache\/pdf-runtime\/\n      policy: pull/mu,
  );
  const release = yamlJobBlock("publish_release");
  assert.match(
    release,
    /cache:\n    - \*pnpm_cache_entry\n    - \*playwright_cache_entry\n    - <<: \*pdf_runtime_cache_entry\n      policy: pull-push/u,
  );
  assert.match(release, /resource_group: immutable-release-catalog/u);
  assert.match(
    yamlJobBlock("pdf_runtime_monitor"),
    /<<: \*pdf_runtime_cache_pull/u,
  );
  assert.equal(
    (
      workflow.match(
        /<<: \*pdf_runtime_cache_entry\n      policy: pull-push/gu,
      ) || []
    ).length,
    1,
  );
  assert.doesNotMatch(yamlJobBlock("prepare"), /pdf_runtime_cache/u);
});

test("核心分片保存同一提交的动作清单，拒绝脏版本、空清单和失配引用", () => {
  const job = yamlJobBlock("quality_node_core");
  assert.match(job, /node scripts\/qa\/business-map[.]mjs --audit > output\/ci\/scene-mapping[.]json/u);
  assert.match(job, /paths:[\s\S]*- output\/ci\/scene-mapping[.]json/u);
  const filter = job.match(/jq -e '([^']+)' output\/ci\/scene-mapping[.]json/u)?.[1];
  assert.ok(filter);
  const good = { source: { commit: "a".repeat(40), dirty: false }, audit: { problems: [], occurrences: 1 } };
  const read = (value) => spawnSync("jq", ["-e", filter], {
    env: { ...process.env, CI_COMMIT_SHA: good.source.commit }, input: JSON.stringify(value),
  }).status;
  assert.equal(read(good), 0);
  for (const bad of [
    { source: { ...good.source, dirty: true } }, { source: { ...good.source, commit: "b".repeat(40) } },
    { audit: { ...good.audit, problems: ["missing"] } }, { audit: { ...good.audit, occurrences: 0 } },
  ]) assert.equal(read({ ...good, ...bad }), 1);
});

test("GitLab is the canonical CI with one fixed exact-SHA DAG and stable gate", () => {
  assert.match(workflow, /auto_cancel:\n    on_new_commit: interruptible/u);
  assert.match(workflow, /CI_PIPELINE_SOURCE == "web" && \$QA_MODE == "full"/u);
  assert.match(workflow, /CI_PIPELINE_SOURCE == "merge_request_event"/u);
  assert.match(
    workflow,
    /CI_PIPELINE_SOURCE == "push" && \$CI_COMMIT_BRANCH == \$CI_DEFAULT_BRANCH/u,
  );
  assert.match(workflow, /^"CI Gate":\n  stage: gate/mu);
  assert.match(workflow, /node scripts\/qa\/ci-plan[.]mjs/u);
  assert.match(workflow, /bash scripts\/qa\/affected[.]sh --base/u);
  assert.match(workflow, /^prepare:\n  stage: prepare\n  timeout: 1h/mu);
  for (const shard of [
    "static",
    "node",
    "web",
    "server",
    "resource",
    "browser",
    "security",
  ]) {
    const jobName =
      shard === "browser" ? "quality_browser 2/2" : `quality_${shard}`;
    assert.ok(yamlJobBlock(jobName));
    assert.match(
      workflow,
      new RegExp(`ci-quality-shard[.]mjs --shard ${shard}`, "u"),
    );
  }
  assert.equal(
    workflow.match(/ci-quality-shard[.]mjs --shard /gu)?.length ?? 0,
    7,
  );
  assert.doesNotMatch(workflow, /^quality_capacity:/mu);
  assert.match(
    workflow,
    /prepare:[\s\S]+?node scripts\/qa\/ci-runner-capacity-evidence[.]mjs[\s\S]+?output\/ci\/runner-capacity-observation[.]json/u,
  );
  assert.match(
    workflow,
    /quality_aggregate:[\s\S]+?- job: prepare\n      artifacts: true/u,
  );
  const staticBlock = workflow.match(
    /^quality_static:[\s\S]+?^quality_node_release_preflight_a:/mu,
  )?.[0];
  assert.ok(staticBlock);
  assert.equal(
    staticBlock.match(/- job: prepare\n      artifacts: false/gu)?.length ?? 0,
    1,
  );
  for (const lane of Object.keys(CI_NODE_TEST_LANES)) {
    assert.match(workflow, new RegExp(`^quality_node_${lane}:`, "mu"));
    assert.match(
      workflow,
      new RegExp(`ci-node-test-lane[.]mjs --lane ${lane}`, "u"),
    );
    assert.match(
      workflow,
      new RegExp(`output/ci/node-lanes/${lane}[.]json`, "u"),
    );
  }
  for (const lane of Object.keys(CI_RESOURCE_TEST_LANES)) {
    assert.match(workflow, new RegExp(`^quality_resource_${lane}:`, "mu"));
    const job = yamlJobBlock(`quality_resource_${lane}`);
    for (const dependency of ["quality_web", "quality_server"]) {
      assert.match(
        job,
        new RegExp(`job: ${dependency}\\n      artifacts: false`, "u"),
        "Bootstrap fixtures must run after the build and database jobs release resources",
      );
    }
    assert.match(
      workflow,
      new RegExp(`ci-resource-test-lane[.]mjs --lane ${lane}`, "u"),
    );
    assert.match(
      workflow,
      new RegExp(`output/ci/resource-lanes/${lane}[.]json`, "u"),
    );
  }
  for (const [shard, lanes] of Object.entries({
    web: ["checks", "build"],
    server: Object.keys(CI_SERVER_QUALITY_LANES),
  })) {
    for (const lane of lanes) {
      assert.match(workflow, new RegExp(`^quality_${shard}_${lane}:`, "mu"));
      if (shard === "server") {
        const resourceGroup =
          ({ upgrade: "quality-server-upgrade", test_build: "quality-server-test-build" })[lane] ??
          "quality-server-heavy";
        assert.match(
          yamlJobBlock(`quality_${shard}_${lane}`),
          new RegExp(`^  resource_group: ${resourceGroup}$`, "mu"),
          "Only schema and critical PostgreSQL share a Docker resource group",
        );
      }
      assert.match(
        workflow,
        new RegExp(
          `ci-quality-stage-lane[.]mjs --shard ${shard} --lane ${lane}`,
          "u",
        ),
      );
      assert.match(
        workflow,
        new RegExp(`output/ci/${shard}-lanes/${lane}[.]json`, "u"),
      );
    }
  }
  const groupedBrowserJobs = [
    ...workflow.matchAll(/^"(quality_browser ([12])\/2)":/gmu),
  ].map(([, name, index]) => ({ name, index }));
  assert.deepEqual(groupedBrowserJobs, [
    { name: "quality_browser 1/2", index: "1" },
    { name: "quality_browser 2/2", index: "2" },
  ]);
  assert.equal(
    new Set(
      groupedBrowserJobs.map(({ name }) => name.replace(/ [12]\/2$/u, "")),
    ).size,
    1,
  );
  for (const [lane, definition] of Object.entries(CI_BROWSER_QUALITY_LANES)) {
    const job = yamlJobBlock(definition.job);
    assert.ok(job);
    assert.match(
      job,
      new RegExp(
        `resource_group: quality-browser-${lane.replaceAll("_", "-")}`,
        "u",
      ),
    );
    assert.match(job, /job: quality_web_build\n      artifacts: true/u);
    for (const serverLane of Object.values(CI_SERVER_QUALITY_LANES)) {
      if (serverLane.postgres) {
        assert.match(
          job,
          new RegExp(`job: ${serverLane.job}\\n      artifacts: false`, "u"),
          "Browser must wait for PostgreSQL and attachment network cleanup",
        );
      }
    }
    assert.match(
      job,
      new RegExp(
        `ci-quality-stage-lane[.]mjs --shard browser --lane ${lane}`,
        "u",
      ),
    );
    assert.match(
      job,
      new RegExp(`output/ci/browser-lanes/${lane}[.]json`, "u"),
    );
    assert.doesNotMatch(job, /interruptible: false/u);
  }
  assert.equal(
    new Set(
      [
        ...workflow.matchAll(
          /^  resource_group: (quality-browser-[a-z-]+)$/gmu,
        ),
      ].map(([, resourceGroup]) => resourceGroup),
    ).size,
    Object.keys(CI_BROWSER_QUALITY_LANES).length,
  );
  assert.doesNotMatch(workflow, /^quality_node_runtime:/mu);
  const nodeAggregate = workflow.match(
    /^quality_node:[\s\S]+?(?=^quality_[a-z_]+:|(?![\s\S]))/mu,
  )?.[0];
  assert.ok(nodeAggregate);
  for (const { job } of Object.values(CI_NODE_TEST_LANES)) {
    assert.match(
      nodeAggregate,
      new RegExp(`job: ${job}\\n      artifacts: true`, "u"),
    );
  }
  assert.match(nodeAggregate, /ci-quality-shard[.]mjs --shard node/u);
  const resourceAggregate = workflow.match(
    /^quality_resource:[\s\S]+?(?=^quality_[a-z_]+:|(?![\s\S]))/mu,
  )?.[0];
  assert.ok(resourceAggregate);
  for (const { job } of Object.values(CI_RESOURCE_TEST_LANES)) {
    assert.match(
      resourceAggregate,
      new RegExp(`job: ${job}\\n      artifacts: true`, "u"),
    );
  }
  assert.match(resourceAggregate, /ci-quality-shard[.]mjs --shard resource/u);
  assert.match(
    workflow,
    /quality_web:[\s\S]+?job: quality_web_checks\n      artifacts: true[\s\S]+?job: quality_web_build\n      artifacts: true[\s\S]+?ci-quality-shard[.]mjs --shard web/u,
  );
  assert.match(
    workflow,
    /quality_server:[\s\S]+?job: quality_server_schema\n      artifacts: true[\s\S]+?job: quality_server_upgrade\n      artifacts: true[\s\S]+?job: quality_server_test_build\n      artifacts: true[\s\S]+?job: quality_server_critical_postgres\n      artifacts: true[\s\S]+?ci-quality-shard[.]mjs --shard server/u,
  );
  assert.ok(
    workflow.indexOf("quality_node_release_preflight_a:") <
      workflow.indexOf("quality_web:"),
  );
  assert.ok(
    workflow.indexOf("quality_node_core:") < workflow.indexOf("quality_web:"),
  );
  const aggregateBlock = workflow.match(
    /^quality_aggregate:[\s\S]+?^quality_affected:/mu,
  )?.[0];
  assert.ok(aggregateBlock);
  assert.match(aggregateBlock, /job: quality_node\n      artifacts: true/u);
  assert.doesNotMatch(
    aggregateBlock,
    /quality_node_(?:core|release_(?:preflight_[ab]|[abc]))/u,
  );
  assert.doesNotMatch(
    aggregateBlock,
    /quality_resource_(?:contract|runtime)_[ab]/u,
  );
  assert.doesNotMatch(
    aggregateBlock,
    /quality_(?:web_(?:checks|build)|server_(?:schema|upgrade|test_build|critical_postgres))/u,
  );
  assert.doesNotMatch(aggregateBlock, /quality_browser_(?:boundary|dev)/u);
  assert.match(workflow, /^quality_aggregate:\n  stage: aggregate/mu);
  assert.match(workflow, /ci-quality-aggregate[.]mjs/u);
  assert.match(workflow, /plush-ci-evidence/u);
  const browserAggregate = yamlJobBlock("quality_browser 2/2");
  assert.ok(browserAggregate);
  for (const { job } of Object.values(CI_BROWSER_QUALITY_LANES)) {
    assert.match(
      browserAggregate,
      new RegExp(
        `job: ${escapeRegExp(yamlJobName(job))}\\n      artifacts: true`,
        "u",
      ),
    );
  }
  assert.doesNotMatch(browserAggregate, /job: quality_web(?:_build)?\n/u);
  assert.match(
    aggregateBlock,
    /job: "quality_browser 2\/2"\n      artifacts: true/u,
  );
  const securityBlock = workflow.match(
    /^quality_security:[\s\S]+?^quality_aggregate:/mu,
  )?.[0];
  assert.ok(securityBlock);
  assert.match(
    workflow,
    /^variables:\n[\s\S]+?\n  GOMAXPROCS: "4"\n  GOFLAGS: "-p=4"\n/mu,
  );
  assert.match(securityBlock, /variables:\n(?:    #[^\n]*\n)+    GOGC: "25"/u);
  assert.doesNotMatch(securityBlock, /GOMAXPROCS|GOFLAGS/u);
  assert.ok(securityBlock.includes(
    '    - NO_PROXY="${NO_PROXY:-${no_proxy:-}},vuln.go.dev" no_proxy="${no_proxy:-${NO_PROXY:-}},vuln.go.dev" node scripts/qa/ci-quality-shard.mjs --shard security',
  ));
  assert.doesNotMatch(
    securityBlock,
    /SKIP_GOVULNCHECK|-scan (?:module|package)/u,
  );
  const plan = yamlJobBlock("plan");
  assert.match(plan, /log_range=HEAD/u);
  assert.match(plan, /history_scan="\$\(node scripts\/qa\/ci-history-scan[.]mjs\)"/u);
  assert(plan.includes(`--arg schemaVersion '${CI_TRUST_SCHEMA}'`));
  assert.match(plan, /--argjson historyScan "\$history_scan"/u);
  assert.match(workflow, /output\/ci\/plan[.]json/u);
  assert.match(workflow, /output\/ci\/range[.]txt/u);
  assert.match(workflow, /output\/cache\/gitlab\/pnpm-store/u);
  assert.match(workflow, /export npm_config_store_dir="\$PNPM_STORE_PATH"/u);
  assert.match(
    workflow,
    /PNPM_INSTALL_REGISTRY: "https:\/\/registry[.]npmmirror[.]com"/u,
  );
  assert.match(npmrc, /^registry=https:\/\/registry[.]npmmirror[.]com$/mu);
  assert.equal(
    workflow.match(
      /pnpm --dir web install --frozen-lockfile --prefer-offline --registry="\$PNPM_INSTALL_REGISTRY"/gu,
    )?.length ?? 0,
    4,
  );
  assert.equal(
    workflow.match(/-u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY/gu)?.length ?? 0,
    4,
  );
  assert.equal(
    workflow.match(/npm_config_proxy= npm_config_https_proxy=/gu)?.length ?? 0,
    4,
  );
  assert.match(
    workflow,
    /export PLAYWRIGHT_RUNTIME_ARCHIVE_DIR="\$CI_PROJECT_DIR\/output\/cache\/gitlab\/playwright-runtime"/u,
  );
  assert.match(
    workflow,
    /export PLAYWRIGHT_BROWSERS_PATH="\$CI_PROJECT_DIR\/output\/runtime\/gitlab\/playwright-\$CI_JOB_ID"/u,
  );
  assert.match(workflow, /scripts\/qa\/ci-playwright-runtime[.]mjs/u);
  assert.match(workflow, /ci-playwright-runtime[.]mjs seed/u);
  assert.match(workflow, /ci-playwright-runtime[.]mjs materialize/u);
  assert.match(workflow, /ci-playwright-runtime[.]mjs cleanup/u);
  assert.match(
    workflow,
    /test "\$\(stat -c '%U:%G:%a' \/usr\/local\/sbin\/plush-chromium-sandbox\)" = root:root:755\n {6}sudo -n \/usr\/local\/sbin\/plush-chromium-sandbox preflight "\$CI_JOB_ID" >\/dev\/null/u,
  );
  assert.match(
    workflow,
    /sudo -n \/usr\/local\/sbin\/plush-chromium-sandbox install "\$CI_JOB_ID" "\$sandbox_source"/u,
  );
  assert.match(
    workflow,
    /sudo -n \/usr\/local\/sbin\/plush-chromium-sandbox remove "\$CI_JOB_ID"/u,
  );
  assert.doesNotMatch(workflow, /sudo (?:-n )?install /u);
  assert.match(
    workflow,
    new RegExp(
      `^[.]pnpm_cache_pull: &pnpm_cache_pull\\n  cache:\\n    - &pnpm_cache_entry\\n      key:\\n        prefix: plush-ci-node-${nodeVersion}-pnpm-v1[$]PLUSH_PNPM_STORE_MODE\\n        files:\\n          - web/pnpm-lock[.]yaml\\n      paths:\\n        - output/cache/gitlab/pnpm-store/\\n      policy: pull`,
      "mu",
    ),
  );
  assert.match(
    workflow,
    new RegExp(
      `^[.]playwright_cache_pull: &playwright_cache_pull\\n  cache:\\n    - &playwright_cache_entry\\n      key:\\n        prefix: plush-ci-node-${nodeVersion}-playwright-v3\\n        files:\\n          - scripts/qa/ci-playwright-runtime[.]mjs\\n          - web/pnpm-lock[.]yaml\\n      paths:\\n        - output/cache/gitlab/playwright-runtime/\\n      policy: pull`,
      "mu",
    ),
  );
  assert.match(
    workflow,
    /^[.]browser_cache_pull: &browser_cache_pull\n  cache:\n    - \*pnpm_cache_entry\n    - \*playwright_cache_entry\n/mu,
  );
  assert.match(
    workflow,
    /prepare:[\s\S]+?cache:\n    - <<: \*pnpm_cache_entry\n      key:\n        prefix: plush-ci-node-[0-9.]+-pnpm-v1\n        files:\n          - web\/pnpm-lock[.]yaml\n      policy: pull-push\n    - <<: \*playwright_cache_entry\n      policy: pull-push/u,
  );
  assert.match(yamlJobBlock("prepare"), /ci-pnpm-install[.]sh --seed/u);
  assert.equal(workflow.match(/policy: pull-push/gu).length, 3, "only prepare and the Release PDF writer upload caches");
  assert.doesNotMatch(workflow, /policy: push/u);
  assert.match(workflow, /policy: pull/u);
  for (const shard of [
    "node_release_preflight_a",
    "node_release_preflight_b",
    "node_release_a",
    "node_release_b",
    "node_release_c",
    "node_core",
    "node",
    "web_build",
  ]) {
    assert.match(
      workflow,
      new RegExp(
        `^quality_${shard}:\\n  <<: \\[\\*quality_shard, \\*pnpm_cache_pull\\]`,
        "mu",
      ),
    );
  }
  assert.match(
    workflow,
    /^quality_web_checks:\n  <<: \[\*quality_shard, \*browser_cache_pull\]/mu,
  );
  assert.match(
    workflow,
    /^quality_server_test_build:\n  <<: \[\*quality_shard, \*browser_cache_pull\]/mu,
  );
  for (const { job } of Object.values(CI_BROWSER_QUALITY_LANES)) {
    assert.match(
      yamlJobBlock(job),
      /<<: \[\*quality_shard, \*browser_cache_pull\]/u,
    );
  }
  assert.match(
    workflow,
    /^quality_affected:\n  stage: quality\n  <<: \*browser_cache_pull/mu,
  );
  for (const shard of [
    "static",
    "resource_contract_a",
    "resource_contract_b",
    "resource_runtime_a",
    "resource_runtime_b",
    "resource",
    "web",
    "server_schema",
    "server_upgrade",
    "server_critical_postgres",
    "server",
    "security",
  ]) {
    assert.match(
      workflow,
      new RegExp(`^quality_${shard}:\\n  <<: \\*quality_shard`, "mu"),
    );
  }
  assert.match(
    browserAggregate,
    /^"quality_browser 2\/2":\n  <<: \*quality_shard/mu,
  );
  assert.match(
    workflow,
    /^quality_aggregate:\n  stage: aggregate\n  <<: \*main_quality_rules/mu,
  );
  assert.doesNotMatch(workflow, /output\/ci\/cache/u);
  assert.doesNotMatch(workflow, /\$CI_PROJECT_DIR\/[.]cache/u);
  assert.doesNotMatch(workflow, /output\/cache\/gitlab\/ms-playwright/u);
  assert.doesNotMatch(workflow, /[.]ci-plan[.]env/u);
  assert.doesNotMatch(workflow, /reports:\n\s+dotenv:/u);
  assert.match(workflow, /[.]flags[.]needsPostgres/u);
  assert.match(workflow, /case "\$boolean_value" in true\|false/u);
  assert.doesNotMatch(workflow, /playwright install chromium/u);
  assert.doesNotMatch(workflow, /playwright install --with-deps/u);
});

test("GitLab release reuses push CI, builds one candidate and freezes rehearsal evidence", () => {
  const publish = workflow.match(
    /^publish_release:[\s\S]+?(?=^backfill_release_source:)/mu,
  )?.[0];
  assert.ok(publish);
  assert.match(
    publish,
    /artifacts:\n    when: always[\s\S]+?      - output\/ci\/release-rehearsal[.]json/u,
  );
  assert.doesNotMatch(workflow, /\$RELEASE_SHA != ""/u);
  assert.match(
    workflow,
    /CI_PIPELINE_SOURCE =~ \/\^\(api\|trigger\|web\)\$\/ && \$RELEASE_SHA && \$RELEASE_VERSION && \$RELEASE_VERSION_REFERENCE/u,
  );
  assert.doesNotMatch(workflow, /^strict:/mu);
  assert.match(workflow, /^publish_release:\n  stage: release/mu);
  assert.match(workflow, /resource_group: immutable-release-catalog/u);
  assert.match(workflow, /test "\$RELEASE_SHA" = "\$CI_COMMIT_SHA"/u);
  assert.match(
    workflow,
    /test "\$RELEASE_SHA" = "\$\(git rev-parse origin\/main\)"/u,
  );
  assert.match(workflow, /CI_COMMIT_REF_PROTECTED/u);
  assert.match(workflow, /gitlab-strict-terminal-reuse[.]mjs/u);
  assert.match(workflow, /gitlab-release-candidate[.]mjs recover/u);
  assert.match(publish, /release=already-published[\s\S]*?exit 0[\s\S]*?case "\$candidate_status" in\s*(?:#[^\n]*\s*)?0\) node scripts\/deploy\/release-documents[.]mjs ;;\s*3\)[\s\S]*?release-artifact-bundle[.]mjs/u);
  assert.match(workflow, /gitlab-release-candidate[.]mjs prepare/u);
  assert.match(workflow, /release-version-catalog[.]mjs verify/u);
  assert.match(workflow, /test -n "\$RELEASE_VERSION_REFERENCE"/u);
  assert.match(workflow, /--reference "\$RELEASE_VERSION_REFERENCE"/u);
  assert.match(workflow, /--observed-at "\$CI_PIPELINE_CREATED_AT"/u);
  assert.match(workflow, /local-release-rehearsal[.]mjs/u);
  assert.match(workflow, /--rehearsal-receipt/u);
  assert.match(workflow, /plush-release-candidate/u);
  assert.match(workflow, /plush-release-rehearsal/u);
  assert.equal(
    workflow.match(/release-artifact-bundle[.]mjs/gu)?.length ?? 0,
    1,
  );
  assert.doesNotMatch(workflow, /GITHUB_PACKAGES_|ghcr[.]io/u);
  assert.match(publish, /process\.env\.CI_REGISTRY !== GITLAB_IMAGE_REGISTRY/u);
  assert.match(publish, /process\.env\.CI_REGISTRY_IMAGE !== GITLAB_IMAGE_PREFIX/u);
  assert.match(publish, /"\$CI_REGISTRY_PASSWORD" \| docker login "\$CI_REGISTRY" --username "\$CI_REGISTRY_USER" --password-stdin/u);
  assert.match(publish, /node scripts\/deploy\/gitlab-image-publisher[.]mjs/u);
  assert.match(workflow, /GITLAB_RELEASE_TOKEN/u);
  assert.match(publish, /printf 'header = "JOB-TOKEN: %s"/u);
  assert.match(publish, /--config "\$job_token_config"/u);
  assert.match(publish, /--config "\$private_token_config"/u);
  assert.match(
    publish,
    /chmod 0600 "\$job_token_config" "\$private_token_config"/u,
  );
  assert.match(publish, /cleanup_publish_credentials/u);
  assert.doesNotMatch(publish, /--header\s+"(?:PRIVATE|JOB)-TOKEN:/u);
  assert.match(workflow, /release-asset-set[.]mjs finalize/u);
  assert.match(workflow, /output\/ci\/release-assets[.]json/u);
  assert.match(workflow, /gitlab-release-publication[.]mjs plan/u);
  assert.match(workflow, /--missing-out "\$missing_assets"/u);
  assert.match(workflow, /done < "\$missing_assets"/u);
  assert.match(workflow, /gitlab-release-publication[.]mjs verify/u);
  assert.match(
    workflow,
    /git archive --format=tar --output="\$source_archive" "\$RELEASE_SHA"/u,
  );
  assert.match(
    workflow,
    /[.]sourceArchive[.]sha256[\s\S]+?sha256sum "\$source_archive"/u,
  );
  assert.match(workflow, /gitlab-release-publication[.]mjs plan-source/u);
  assert.match(workflow, /gitlab-release-publication[.]mjs verify-source/u);
  assert.match(
    workflow,
    /packages\/generic\/plush-release-source\/\$package_version\/source[.]tar/u,
  );
  assert.ok(
    workflow.indexOf("gitlab-release-publication.mjs verify-source") <
      workflow.indexOf('release_api="$CI_API_V4_URL'),
    "the exact source package must be verified before the GitLab Release is created",
  );
  assert.doesNotMatch(workflow, /refusing supplementation/u);
});

test("GitLab CI gate keeps its evidence token out of curl argv", () => {
  const gate = workflow.match(
    /^"CI Gate":[\s\S]+?(?=^publish_release:)/mu,
  )?.[0];
  assert.ok(gate);
  assert.match(gate, /job_token_config=output\/ci\/ci-gate-job-token[.]curl/u);
  assert.match(gate, /chmod 0600 "\$job_token_config"/u);
  assert.match(gate, /curl --config "\$job_token_config"/u);
  assert.match(gate, /cleanup_evidence_credentials/u);
  assert.match(gate, /test ! -e "\$job_token_config"/u);
  assert.equal(
    gate.includes('[[ "$CI_JOB_TOKEN" =~ ^[A-Za-z0-9_.-]{20,4096}$ ]]'),
    true,
  );
  assert.doesNotMatch(gate, /--header\s+"JOB-TOKEN:/u);
});

test("every job-token consumer accepts GitLab 19 JWT-sized credentials", () => {
  assert.equal(
    workflow.split('[[ "$CI_JOB_TOKEN" =~ ^[A-Za-z0-9_.-]{20,4096}$ ]]')
      .length - 1,
    3,
  );
  assert.equal(
    workflow.includes(
      '[[ "$GITLAB_RELEASE_TOKEN" =~ ^[A-Za-z0-9_.-]{20,512}$ ]]',
    ),
    true,
  );
  assert.equal(
    workflow.includes('CI_JOB_TOKEN" =~ ^[A-Za-z0-9_.-]{20,512}'),
    false,
  );
});

test("historical source backfill is one protected internal job and cannot rewrite formal assets", () => {
  assert.match(
    workflow,
    /CI_PIPELINE_SOURCE =~ \/\^\(api\|web\)\$\/ && \$BACKFILL_RELEASE_SOURCE_SHA/u,
  );
  const backfill = workflow.match(/^backfill_release_source:[\s\S]+$/mu)?.[0];
  assert.ok(backfill);
  assert.match(backfill, /environment:\n    name: release/u);
  assert.match(backfill, /resource_group: immutable-release-catalog/u);
  assert.match(backfill, /CI_COMMIT_REF_PROTECTED/u);
  assert.match(backfill, /git merge-base --is-ancestor/u);
  assert.match(
    backfill,
    /git archive --format=tar --output="\$source_archive" "\$BACKFILL_RELEASE_SOURCE_SHA"/u,
  );
  assert.match(backfill, /validate-source-backfill/u);
  assert.match(backfill, /gitlab-release-publication[.]mjs plan-source/u);
  assert.match(backfill, /gitlab-release-publication[.]mjs verify-source/u);
  assert.match(
    backfill,
    /packages\/generic\/plush-release-source\/\$package_version\/source[.]tar/u,
  );
  assert.equal(backfill.match(/--upload-file/gu)?.length ?? 0, 1);
  assert.doesNotMatch(
    backfill,
    /packages\/generic\/plush-release\/\$package_version\/[^$]/u,
  );
  assert.doesNotMatch(backfill, /release-artifact-bundle|releases\?/u);
  assert.ok(
    backfill.indexOf("validate-source-backfill") <
      backfill.indexOf('--upload-file "$source_archive"'),
    "the historical formal release must be validated before source upload",
  );
  assert.match(
    backfill,
    /rm -f -- "\$job_token_config" "\$private_token_config"/u,
  );
  assert.match(
    backfill,
    /chmod 0600 "\$job_token_config" "\$private_token_config"/u,
  );
  assert.match(backfill, /test ! -e "\$job_token_config"/u);
  assert.match(backfill, /test ! -e "\$private_token_config"/u);
  assert.match(
    backfill,
    /printf 'header = "PRIVATE-TOKEN: %s"\\n' "\$GITLAB_RELEASE_TOKEN" > "\$private_token_config"/u,
  );
  assert.doesNotMatch(
    backfill,
    /curl[^\n]*(?:PRIVATE-TOKEN|GITLAB_RELEASE_TOKEN)/u,
  );
  assert.doesNotMatch(backfill, /--header\s+"(?:PRIVATE|DEPLOY)-TOKEN:/u);
});

test("GitLab jobs stay on the isolated runner and never receive the control-host socket", () => {
  assert.match(workflow, /tags:\n    - plush\n    - isolated\n    - amd64/u);
  assert.doesNotMatch(workflow, /\/var\/run\/docker[.]sock/u);
  assert.doesNotMatch(workflow, /privileged:\s*true/u);
  assert.doesNotMatch(workflow, /8[.]218[.]4[.]199|192[.]168[.]0[.]133/u);
  assert.doesNotMatch(workflow, /PRIVATE-TOKEN:\s*[A-Za-z0-9_-]{16,}/u);
});

test("GitLab definitions pin identity, separate SSD data and require exact execution", () => {
  const runnerRegistration = runnerCloudInit.match(
    /path: \/usr\/local\/sbin\/plush-register-gitlab-runner[\s\S]+?\n\nruncmd:/u,
  )?.[0];

  assert.ok(runnerRegistration);
  assert.match(compose, /^name: plush-gitlab-control$/mu);
  assert.match(
    compose,
    /gitlab\/gitlab-ce@sha256:fde2dacdec6307a142c3f28bc07c62e534bccf47bc7ffb3a4e81a90e1cf0c5b7/u,
  );
  assert.match(compose, /127[.]0[.]0[.]1:\$\{GITLAB_HTTP_PORT:-8929\}:8929/u);
  assert.match(compose, /\/srv\/gitlab\/data/u);
  for (const directory of ["artifacts", "packages", "backups"]) {
    assert.ok(compose.includes(`/srv/raid5/gitlab/${directory}`));
  }
  assert.equal(compose.match(/create_host_path: false/gu)?.length, 3);
  assert.match(runnerVm, /cache=none,discard=unmap/u);
  assert.match(
    runnerCloudInit,
    /"gc":\{"enabled":true,"defaultKeepStorage":"40GB"\}/u,
  );
  assert.match(runnerCloudInit, /\[systemctl, enable, --now, fstrim.timer\]/u);
  assert.match(installer, /preview_only=true/u);
  assert.match(installer, /EXPECTED_CONTROL_HOSTNAME=r740xd/u);
  assert.match(installer, /EXPECTED_GITLAB_HOSTNAME=gitlab[.]saurick[.]me/u);
  assert.match(
    installer,
    /EXPECTED_CONFIRMATION="INSTALL_GITLAB:\$\{EXPECTED_CONTROL_HOSTNAME\}:\$\{EXPECTED_GITLAB_HOSTNAME\}"/u,
  );
  assert.match(installer, /CONFIRMATION" != "\$EXPECTED_CONFIRMATION/u);
  assert.match(installer, /RUNTIME_ENV="\$\(mktemp\)"/u);
  assert.doesNotMatch(installer, /source "\$ENV_FILE"/u);
  assert.doesNotMatch(installer, /docker\s+(?:rm|stop|system prune)|rm\s+-rf/u);
  assert.match(backup, /\/srv\/raid5\/gitlab\/backups/u);
  assert.match(backup, /EXPECTED_CONTROL_HOSTNAME=r740xd/u);
  assert.match(backup, /EXPECTED_GITLAB_HOSTNAME=gitlab[.]saurick[.]me/u);
  assert.match(
    backup,
    /EXPECTED_CONFIRMATION="BACKUP_GITLAB:\$\{EXPECTED_CONTROL_HOSTNAME\}:\$\{EXPECTED_GITLAB_HOSTNAME\}"/u,
  );
  assert.match(backup, /CONFIRMATION" != "\$EXPECTED_CONFIRMATION/u);
  assert.match(backup, /backup mount mismatch/u);
  assert.match(backup, /flock -n 9/u);
  assert.ok(backup.includes('exec 9>"$GITLAB_RAID_BACKUP_DIR/.backup.lock"'));
  assert.doesNotMatch(backup, /install -m 0600 "\$archive"/u);
  assert.equal(
    workflow.match(/gitlab-release-candidate[.]mjs retire-candidate/gu)?.length,
    2,
  );
  assert.equal(
    workflow.match(
      /gitlab-runner-images[.]mjs --sha "\$RELEASE_SHA" --execute/gu,
    )?.length,
    2,
  );
  assert.doesNotMatch(backup, /volume prune|image prune|rm\s+-rf/u);
  assert.match(backupVerify, /NR != 2/u);
  assert.match(backupVerify, /test ! -L "\$CHECKSUM_FILE"/u);
  assert.match(runnerCloudInit, /runner_version=19[.]3[.]0/u);
  assert.match(
    runnerCloudInit,
    /9b642c14742b5db8622352c85f809ae6a588b6885a7d1a24caf8547e73eea7c9/u,
  );
  assert.match(runnerRegistration, /gitlab-runner register --non-interactive/u);
  assert.match(runnerRegistration, /--url https:\/\/gitlab[.]saurick[.]me/u);
  assert.match(runnerRegistration, /--token "\$GITLAB_RUNNER_TOKEN"/u);
  assert.doesNotMatch(runnerRegistration, /source "\$env_file"/u);
  assert.match(runnerRegistration, /GITLAB_RUNNER_TOKEN=.*sed -n/u);
  assert.match(runnerRegistration, /registration_env_identity=.*stat -c/u);
  assert.match(runnerRegistration, /registration_started=false/u);
  assert.match(
    runnerRegistration,
    /registration_started=true\n      gitlab-runner register/u,
  );
  assert.match(
    runnerRegistration,
    /registration_started" == true && "\$registration_committed" != true/u,
  );
  assert.match(runnerRegistration, /cleanup_registration_token/u);
  const tokenCleanupTrapIndex = runnerRegistration.indexOf(
    "trap rollback_registration EXIT",
  );
  assert.ok(tokenCleanupTrapIndex >= 0);
  for (const tokenConsumer of [
    `test "$(awk 'END {print NR}' "$env_file")" = 1`,
    `GITLAB_RUNNER_TOKEN="$(sed -n`,
    "/usr/local/sbin/plush-configure-gitlab-route",
  ]) {
    assert.ok(
      tokenCleanupTrapIndex < runnerRegistration.indexOf(tokenConsumer),
      `the exact token cleanup trap must precede ${tokenConsumer}`,
    );
  }
  assert.match(runnerRegistration, /shred -u -- "\$env_file"/u);
  assert.match(runnerRegistration, /test ! -e "\$env_file"/u);
  const registrationExecution = runnerRegistration.slice(
    runnerRegistration.indexOf("/usr/local/sbin/plush-configure-gitlab-route"),
  );
  const initializeIndex = registrationExecution.indexOf("--initialize");
  const successCleanupIndex = registrationExecution.indexOf(
    "cleanup_registration_token",
  );
  const serviceEnableIndex = registrationExecution.indexOf(
    "systemctl enable --now gitlab-runner",
  );
  const commitIndex = registrationExecution.indexOf(
    "registration_committed=true",
  );
  assert.ok(
    initializeIndex >= 0 &&
      initializeIndex < successCleanupIndex &&
      successCleanupIndex < serviceEnableIndex &&
      serviceEnableIndex < commitIndex,
  );
  assert.match(runnerRegistration, /rollback_registration/u);
  assert.match(
    runnerRegistration,
    /gitlab-runner unregister --name r640-kvm-isolated-shell/u,
  );
  assert.match(runnerRegistration, /--name r640-kvm-isolated-shell/u);
  assert.match(runnerRegistration, /--executor shell/u);
  assert.match(
    runnerRegistration,
    /\/usr\/local\/sbin\/plush-runner-capacity \\\n        --initialize \\\n        --slots "\$RUNNER_CONCURRENT_SLOTS"/u,
  );
  assert.doesNotMatch(runnerRegistration, /concurrent\s*=|limit\s*=/u);
  assert.doesNotMatch(
    runnerRegistration,
    /--(?:access-level|locked|maintenance-note|maximum-timeout|paused|run-untagged|tag-list)(?:[=\s]|$)/u,
  );
  assert.match(runnerCloudInit, /libnss3/u);
  assert.equal(runnerCloudInit.match(/^  - curl$/gmu)?.length ?? 0, 1);
  assert.match(runnerCloudInit, /plush-chromium-sandbox/u);
  assert.match(
    runnerCloudInit,
    /NOPASSWD: \/usr\/local\/sbin\/plush-chromium-sandbox \*/u,
  );
  assert.doesNotMatch(runnerCloudInit, /NOPASSWD: \/usr\/bin\/install/u);
  assert.doesNotMatch(runnerCloudInit, /NOPASSWD: \/usr\/bin\/apt-get/u);
  assert.match(runnerCloudInit, /ssh_pwauth: false/u);
  assert.match(runnerCloudInit, /disable_root: true/u);
  assert.match(
    runnerCloudInit,
    /chmod 0600 \/etc\/gitlab-runner\/config[.]toml/u,
  );
  assert.doesNotMatch(runnerCloudInit, /curl[^\n]*[|]\s*(?:ba)?sh/u);
});

test("Runner provisioning and capacity stay explicit and fail closed", () => {
  for (const placeholder of [
    "__PLUSH_RUNNER_SSH_AUTHORIZED_KEY__",
    "__PLUSH_RUNNER_CAPACITY_SCRIPT_BASE64__",
    "__PLUSH_RUNNER_CHROMIUM_SANDBOX_SCRIPT_BASE64__",
    "__PLUSH_RUNNER_SLOT_SAFETY_MAX__",
    "__RUNNER_CONCURRENT_SLOTS__",
  ]) {
    assert.equal(
      runnerCloudInit.match(new RegExp(placeholder, "gu"))?.length,
      1,
    );
  }
  assert.match(runnerVm, /--vcpus/u);
  assert.match(runnerVm, /--memory-mib/u);
  assert.match(runnerVm, /--disk-gib/u);
  assert.doesNotMatch(runnerVm, /MEMORY_MIB\s*>=/u);
  assert.doesNotMatch(runnerVm, /--runner-concurrent-slots/u);
  assert.doesNotMatch(runnerVm, /--slot-safety-max/u);
  assert.match(runnerVm, /SOURCE_CAPACITY_FILE/u);
  assert.equal(runnerCapacityPolicy, "RUNNER_CONCURRENT_SLOTS=19\n");
  assert.match(runnerVm, /EXPECTED_CONTROL_HOSTNAME=r740xd/u);
  assert.match(
    runnerVm,
    /PROVISION_PLUSH_RUNNER:\$EXPECTED_CONTROL_HOSTNAME:/u,
  );
  assert.match(runnerVm, /BASE_VOLUME_SHA256/u);
  assert.match(runnerVm, /timeout 600 sha256sum/u);
  assert.match(runnerVm, /TEMPLATE_SHA256/u);
  assert.match(runnerVm, /HELPER_SHA256/u);
  assert.match(runnerVm, /CHROMIUM_SANDBOX_HELPER_SHA256/u);
  assert.match(runnerVm, /SSH_PUBLIC_KEY_SHA256/u);
  assert.match(runnerVm, /domain_exists/u);
  assert.match(runnerVm, /volume_exists/u);
  assert.match(runnerVm, /status=rollback_incomplete/u);
  assert.match(runnerVm, /renderValidated=true cleanup=complete/u);
  const renderRootIndex = runnerVm.indexOf('OPERATION_ROOT="$(mktemp -d');
  const renderTrapIndex = runnerVm.indexOf(
    "trap cleanup_uncommitted_render EXIT",
  );
  for (const renderConsumer of [
    'chmod 0700 "$OPERATION_ROOT"',
    'HELPER_BASE64="$(base64 -w0',
    "CHROMIUM_SANDBOX_HELPER_BASE64=",
    "awk \\",
    'cloud-localds "$SEED_IMAGE"',
  ]) {
    assert.ok(
      renderRootIndex >= 0 &&
        renderRootIndex < renderTrapIndex &&
        renderTrapIndex < runnerVm.indexOf(renderConsumer),
      `render cleanup trap must precede ${renderConsumer}`,
    );
  }
  assert.ok(
    runnerVm.indexOf("trap rollback EXIT") <
      runnerVm.indexOf("virsh -c qemu:///system vol-clone"),
  );
  assert.ok(
    runnerVm.indexOf('cloud-localds "$SEED_IMAGE"') <
      runnerVm.indexOf('if [[ "$MODE" == preview ]]'),
    "preview must use the production renderer before returning",
  );
  assert.match(
    runnerVm,
    /if \[\[ "\$MODE" == preview \]\]; then\n  cleanup_operation_root\n  trap - EXIT\n  \[\[ ! -e "\$OPERATION_ROOT" \]\][\s\S]+?renderValidated=true cleanup=complete/u,
  );
  assert.match(runnerVm, /flock -n 9/u);
  assert.match(runnerVm, /LOCK_DIR=\/run\/plush-runner-vm/u);
  assert.match(runnerVm, /domain_state.*shut off/u);
  assert.match(runnerVm, /dominfo "\$DOMAIN"[\s\S]+?rollback_green=false/u);
  assert.match(runnerVm, /DOMAIN_UUID/u);
  assert.match(runnerVm, /DISK_VOLUME_KEY/u);
  assert.match(runnerVm, /SEED_VOLUME_KEY/u);
  assert.match(runnerVm, /status=vm_created_registration_pending/u);
  assert.doesNotMatch(
    runnerVm,
    /VCPUS=(?:4|12|48)$|MEMORY_MIB=(?:12288|24576|49152)$|SLOTS=(?:4|12|48)$/mu,
  );
  assert.match(runnerCapacity, /flock -n/u);
  assert.match(runnerCapacity, /--expect-slots/u);
  assert.match(runnerCapacity, /SET_RUNNER_CAPACITY:\$EXPECTED_RUNNER_NAME:/u);
  assert.match(runnerCapacity, /CURRENT_SLOTS.*EXPECTED_SLOTS/u);
  assert.match(runnerCapacity, /LIMIT_VALUES\[0\].*SLOTS/u);
  assert.match(runnerCapacity, /status=rollback_incomplete/u);
  assert.match(runnerCapacity, /mode=idempotent/u);
  assert.match(runnerCapacity, /status=evidence/u);
  assert.doesNotMatch(runnerCapacity, /MIN_MEMORY_MIB|MEMORY_MIB\s*>=/u);
  assert.match(runnerCapacity, /LOCK_DIR=\/run\/plush-runner/u);
  assert.ok(
    runnerCapacity.indexOf("flock -n 9") <
      runnerCapacity.indexOf('require_private_file "$CONFIG_FILE"'),
  );
  assert.match(runnerCapacity, /if \[\[ "\$MODE" == initialize \]\]/u);
  assert.match(runnerCapacity, /LIMIT_VALUES\[0\].*== 0/u);
  assert.match(runnerCapacity, /RUNNER_CONCURRENT_SLOTS=/u);
  assert.match(runnerCapacity, /EXPECTED_RUNNER_NAME=r640-kvm-isolated-shell/u);
  assert.match(
    runnerCapacity,
    /EXPECTED_RUNNER_URL=https:\/\/gitlab[.]saurick[.]me/u,
  );
  assert.match(runnerCapacity, /EXPECTED_RUNNER_EXECUTOR=shell/u);
  assert.match(runnerCapacity, /kill -STOP "\$RUNNER_MAIN_PID"/u);
  assert.match(runnerCapacity, /systemctl stop --no-block gitlab-runner/u);
  assert.match(runnerCapacity, /kill -CONT "\$RUNNER_MAIN_PID"/u);
  assert.doesNotMatch(runnerCapacity, /PLUSH_RUNNER_(?:INITIAL_)?SLOTS=/u);
  assert.match(
    runnerCloudInit,
    /RUNNER_CONCURRENT_SLOTS=__RUNNER_CONCURRENT_SLOTS__/u,
  );
  assert.match(
    runnerCloudInit,
    /gitlab-runner ALL=\(root\) NOPASSWD: \/usr\/local\/sbin\/plush-runner-capacity --evidence/u,
  );
  assert.match(runnerCapacityEvidence, /"--evidence"/u);
  assert.doesNotMatch(runnerCapacity, /SLOTS="?\$\([^\n]*nproc/u);
  assert.doesNotMatch(
    runnerCloudInit,
    /concurrent = (?:4|12|48)|limit = (?:4|12|48)/u,
  );
});

test("Runner Chromium sandbox uses one digest-pinned minimal sudo helper", () => {
  assert.match(runnerChromiumSandbox, /\$\{SUDO_USER:-\}" == gitlab-runner/u);
  assert.match(
    runnerChromiumSandbox,
    new RegExp(
      `EXPECTED_SANDBOX_SHA256=${CI_PLAYWRIGHT_CHROMIUM_SANDBOX_SHA256}`,
      "u",
    ),
  );
  assert.match(runnerChromiumSandbox, /case "\$ACTION" in/u);
  for (const action of ["preflight", "install", "remove"]) {
    assert.match(runnerChromiumSandbox, new RegExp(`^${action}\\)`, "mu"));
  }
  assert.match(
    runnerChromiumSandbox,
    new RegExp(
      `playwright-"\\$JOB_ID"/${CI_PLAYWRIGHT_RUNTIME_ASSETS[0].directory}/${CI_PLAYWRIGHT_RUNTIME_ASSETS[0].sandbox}`,
      "u",
    ),
  );
  assert.match(
    runnerChromiumSandbox,
    /LOCK_FILE="\$LOCK_DIR\/operation[.]lock"/u,
  );
  assert.match(runnerChromiumSandbox, /flock -w 30 9/u);
  assert.doesNotMatch(runnerChromiumSandbox, /flock -n 9/u);
  assert.match(
    runnerChromiumSandbox,
    /\$candidate_identity" =~ \^\$TEMPORARY_IDENTITY:root:root:\[12\]\$/u,
  );
  const installBranch = runnerChromiumSandbox.slice(
    runnerChromiumSandbox.indexOf("install)"),
    runnerChromiumSandbox.indexOf("remove)"),
  );
  const orderedInstallSteps = [
    "trap rollback_install EXIT",
    'TEMPORARY="$(mktemp',
    'install -o root -g root -m 0700 "$SOURCE" "$TEMPORARY"',
    'sha256sum "$TEMPORARY"',
    'chmod 4755 "$TEMPORARY"',
    'ln -- "$TEMPORARY" "$DESTINATION"',
    'unlink -- "$TEMPORARY"',
    "validate_published_sandbox",
    "COMMITTED=true",
    "trap - EXIT",
  ];
  let previousIndex = -1;
  for (const step of orderedInstallSteps) {
    const stepIndex = installBranch.indexOf(step, previousIndex + 1);
    assert.ok(stepIndex > previousIndex, `sandbox helper step order: ${step}`);
    previousIndex = stepIndex;
  }
  assert.match(runnerChromiumSandbox, /status=rollback_incomplete/u);
  assert.doesNotMatch(runnerChromiumSandbox, /rm -rf|eval|source /u);
});

test("Runner live secret state and duplicate TOML truth cannot enter the tracked tree", () => {
  const forbiddenRunnerState = trackedFiles.filter(
    (file) =>
      /(?:^|\/)registration[.]env$/u.test(file) ||
      /(?:^|\/)runner-config(?:[.][^/]*)?[.]toml$/u.test(file) ||
      /(?:^|\/)gitlab-runner\/config[.]toml$/u.test(file) ||
      /^server\/deploy\/gitlab\/.*[.]toml$/u.test(file),
  );

  assert.deepEqual(forbiddenRunnerState, []);
  assert.doesNotMatch(
    runnerCloudInit,
    /path: \/etc\/gitlab-runner\/config[.]toml/u,
  );
  assert.match(runnerCloudInit, /gitlab-runner register --non-interactive/u);
  assert.match(
    runnerCapacity,
    /CONFIG_FILE=\/etc\/gitlab-runner\/config[.]toml/u,
  );
});

test("Runner capacity observation reuses the seven-shard exact-SHA evidence", () => {
  assert.match(
    runnerCapacityEvidence,
    /plush[.]gitlab-runner-capacity-observation\/v1/u,
  );
  assert.match(runnerCapacityEvidence, /CI_RUNNER_ID/u);
  assert.match(runnerCapacityEvidence, /containsRawLogs: false/u);
  assert.match(qualityAggregate, /runnerCapacity: aggregate[.]runnerCapacity/u);
  assert.match(qualityAggregate, /allSevenShardsPassed: true/u);
  assert.doesNotMatch(qualityAggregate, /runnerConcurrencyRequired/u);
});

test("Runner verifier enters a neutral cwd before cross-user checks", () => {
  assert.match(
    runnerCloudInit,
    /path: \/usr\/local\/sbin\/plush-verify-runner-bootstrap[\s\S]+?set -euo pipefail\n\n      cd \/tmp[\s\S]+?runuser -u gitlab-runner -- \/usr\/local\/bin\/pnpm --version/u,
  );
  assert.doesNotMatch(runnerCloudInit, /chmod[^\n]*\/home\/ubuntu/u);
});

test("Runner VM rebuild preserves QGA and the internal canonical GitLab route", () => {
  const routeConfigurator = runnerCloudInit.match(
    /path: \/usr\/local\/sbin\/plush-configure-gitlab-route[\s\S]+?\n  - path: \/usr\/local\/sbin\/plush-runner-toolchain/u,
  )?.[0];
  const runnerRegistration = runnerCloudInit.match(
    /path: \/usr\/local\/sbin\/plush-register-gitlab-runner[\s\S]+?\n\nruncmd:/u,
  )?.[0];

  assert.ok(routeConfigurator);
  assert.ok(runnerRegistration);
  assert.equal(
    runnerCloudInit.match(/^  - qemu-guest-agent$/gmu)?.length ?? 0,
    1,
  );
  assert.match(
    runnerCloudInit,
    /name: gitlab-runner[\s\S]+?shell: \/usr\/sbin\/nologin/u,
  );
  assert.match(
    runnerCloudInit,
    /path: \/etc\/profile[.]d\/plush-gitlab-canonical-route[.]sh[\s\S]+?NO_PROXY=.*gitlab[.]saurick[.]me[\s\S]+?no_proxy=.*gitlab[.]saurick[.]me/u,
  );
  assert.match(
    runnerCloudInit,
    /path: \/etc\/systemd\/system\/gitlab-runner[.]service[.]d\/20-plush-canonical-gitlab-route[.]conf[\s\S]+?Environment="NO_PROXY=gitlab[.]saurick[.]me"[\s\S]+?Environment="no_proxy=gitlab[.]saurick[.]me"/u,
  );
  assert.match(routeConfigurator, /canonical_ip=192[.]168[.]124[.]1/u);
  assert.match(routeConfigurator, /test "\$host_count" = "\$exact_count"/u);
  assert.match(routeConfigurator, /case "\$exact_count" in/u);
  assert.match(routeConfigurator, /systemctl daemon-reload/u);
  assert.match(runnerCloudInit, /systemctl start qemu-guest-agent/u);
  assert.match(
    runnerCloudInit,
    /test -c \/dev\/virtio-ports\/org[.]qemu[.]guest_agent[.]0/u,
  );
  assert.match(runnerCloudInit, /runuser -l "\$user" -s \/bin\/bash -c/u);
  assert.match(runnerRegistration, /verify_canonical_gitlab/u);
  assert.match(
    runnerRegistration,
    /NO_PROXY=gitlab[.]saurick[.]me no_proxy=gitlab[.]saurick[.]me[\s\S]+?curl[\s\S]+?https:\/\/gitlab[.]saurick[.]me\//u,
  );
  assert.match(
    runnerRegistration,
    /node --input-type=module -e '[\s\S]+?fetch\("https:\/\/gitlab[.]saurick[.]me\/"\)/u,
  );
  assert.match(
    runnerRegistration,
    /systemctl show --property=MainPID --value gitlab-runner[.]service/u,
  );
  assert.match(runnerRegistration, /<"\/proc\/\$runner_pid\/environ"/u);
});

test("Runner VM bootstrap installs and verifies the pinned GNU Make toolchain", () => {
  assert.equal(runnerCloudInit.match(/^  - make$/gmu)?.length ?? 0, 1);
  assert.match(
    runnerCloudInit,
    /test "\$\(stat -c '%U:%G:%a' \/usr\/bin\/make\)" = root:root:755/u,
  );
  assert.match(
    runnerCloudInit,
    /test "\$\(\/usr\/bin\/make --version \| head -n 1\)" = 'GNU Make 4[.]3'/u,
  );
});

test("Runner VM and CI pin the Docker release plugins", () => {
  const defaultBeforeScript = workflow.match(
    /^default:\n[\s\S]+?\n\nvariables:/mu,
  )?.[0];

  assert.ok(defaultBeforeScript);
  assert.equal(runnerCloudInit.match(/^  - docker-buildx$/gmu)?.length ?? 0, 1);
  assert.equal(
    runnerCloudInit.match(/^  - docker-compose-v2$/gmu)?.length ?? 0,
    1,
  );
  assert.match(
    runnerCloudInit,
    /dpkg-query -W -f='\$\{Status\} \$\{Version\} \$\{Architecture\}' docker-buildx\)" = 'install ok installed 0[.]30[.]1-0ubuntu1~24[.]04[.]1 amd64'/u,
  );
  assert.match(
    runnerCloudInit,
    /dpkg-query -W -f='\$\{Status\} \$\{Version\} \$\{Architecture\}' docker-compose-v2\)" = 'install ok installed 2[.]40[.]3\+ds1-0ubuntu1~24[.]04[.]1 amd64'/u,
  );
  for (const plugin of ["docker-buildx", "docker-compose"]) {
    assert.match(
      runnerCloudInit,
      new RegExp(
        `test "\\$\\(stat -Lc '%U:%G:%a' /usr/libexec/docker/cli-plugins/${plugin.replaceAll("-", "[-]")}\\)" = root:root:755`,
        "u",
      ),
    );
  }
  assert.match(
    runnerCloudInit,
    /test "\$\(docker buildx version \| awk '\{print \$2; exit\}'\)" = 0[.]30[.]1/u,
  );
  assert.match(
    runnerCloudInit,
    /test "\$\(docker compose version --short\)" = 2[.]40[.]3[+]ds1-0ubuntu1~24[.]04[.]1/u,
  );
  assert.match(
    defaultBeforeScript,
    /test "\$\(docker buildx version \| awk '\{print \$2; exit\}'\)" = "0[.]30[.]1"/u,
  );
  assert.match(
    defaultBeforeScript,
    /test "\$\(docker compose version --short\)" = "2[.]40[.]3[+]ds1-0ubuntu1~24[.]04[.]1"/u,
  );
});

test("Runner VM bootstrap installs a native compiler and fails closed without CGO", () => {
  assert.equal(runnerCloudInit.match(/^  - gcc$/gmu)?.length ?? 0, 1);
  assert.match(
    runnerCloudInit,
    /test "\$\(stat -Lc '%U:%G:%a' \/usr\/bin\/gcc\)" = root:root:755/u,
  );
  assert.match(runnerCloudInit, /verify_go_cgo_enabled\(\) \{/u);
  for (const user of ["ubuntu", "root", "gitlab-runner"]) {
    assert.match(
      runnerCloudInit,
      new RegExp(`verify_go_cgo_enabled ${user.replaceAll("-", "[-]")}`, "u"),
    );
  }
  assert.doesNotMatch(runnerCloudInit, /(?:export\s+)?CGO_ENABLED=/u);
  assert.match(workflow, /test "\$\(go env CGO_ENABLED\)" = "1"/u);
  assert.doesNotMatch(workflow, /(?:export\s+)?CGO_ENABLED=/u);
});

test("Runner VM bootstrap retries pinned downloads and fails closed", () => {
  const downloadCalls = runnerCloudInit.match(/^\s+download_file\s/gmu) ?? [];
  const rawCurlCalls = runnerCloudInit
    .split("\n")
    .filter((line) => /^(?:if )?curl \\$/u.test(line.trim()));
  const resumableDownload = runnerCloudInit.match(
    /download_resumable_file\(\) \{[\s\S]+?\n      \}/u,
  )?.[0];
  const runcmdEntries =
    runnerCloudInit.match(/^  - \[bash, -lc, .+\]$/gmu) ?? [];

  assert.equal(downloadCalls.length, 6);
  assert.equal(rawCurlCalls.length, 2);
  assert.ok(resumableDownload);
  assert.match(resumableDownload, /--continue-at -/u);
  assert.match(resumableDownload, /for attempt in 1 2 3 4 5 6 7 8 9 10 11 12/u);
  assert.match(resumableDownload, /stat -c %s/u);
  assert.doesNotMatch(resumableDownload, /--remove-on-error|--retry(?:-|\s)/u);
  assert.match(runnerCloudInit, /--connect-timeout 20/u);
  assert.match(runnerCloudInit, /--max-time 300/u);
  assert.match(runnerCloudInit, /--retry 5/u);
  assert.match(runnerCloudInit, /--retry-delay 5/u);
  assert.match(runnerCloudInit, /--retry-max-time 900/u);
  assert.match(runnerCloudInit, /--retry-all-errors/u);
  assert.match(runnerCloudInit, /--remove-on-error/u);
  assert.match(
    runnerCloudInit,
    /retry_command env GOPROXY=https:\/\/goproxy[.]cn,direct GOSUMDB=sum[.]golang[.]google[.]cn GOBIN=\/usr\/local\/bin go install golang[.]org\/x\/vuln\/cmd\/govulncheck@v1[.]11[.]0/u,
  );
  assert.match(
    runnerCloudInit,
    /retry_command env GOPROXY=https:\/\/goproxy[.]cn,direct GOSUMDB=sum[.]golang[.]google[.]cn GOBIN=\/usr\/local\/bin go install mvdan[.]cc\/sh\/v3\/cmd\/shfmt@v3[.]15[.]0/u,
  );
  assert.match(
    runnerCloudInit,
    /retry_command env ATLAS_VERSION=v1[.]3[.]0 bash/u,
  );
  assert.match(
    runnerCloudInit,
    /e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17/u,
  );
  assert.match(
    runnerCloudInit,
    /d3f54fd81d194586d220d5aeb3989e627aa3cd0ad8a26162bae2a4a6e0a4178d5e99056d8d33f63034b0633da942c7f59f843baba3716a9837a826c9aaa01e4a/u,
  );
  assert.match(
    runnerCloudInit,
    /174b28eaedab04ef98bf14ee72d24122d14f66fcde618c76028b61d9f88fff91/u,
  );
  assert.match(runnerCloudInit, /sha512sum --check --strict/u);
  assert.match(
    runnerCloudInit,
    /ln -sfn \/opt\/pnpm\/bin\/pnpm[.]cjs \/usr\/local\/bin\/pnpm/u,
  );
  assert.doesNotMatch(runnerCloudInit, /corepack prepare|COREPACK_HOME/u);
  assert.match(
    runnerCloudInit,
    /runuser -u gitlab-runner -- \/usr\/local\/bin\/pnpm --version/u,
  );
  assert.match(
    runnerCloudInit,
    /path: \/etc\/profile[.]d\/plush-go-module-network[.]sh/u,
  );
  assert.match(
    runnerCloudInit,
    /export GOPROXY=https:\/\/goproxy[.]cn,direct/u,
  );
  assert.match(runnerCloudInit, /export GOSUMDB=sum[.]golang[.]google[.]cn/u);
  for (const user of ["ubuntu", "root", "gitlab-runner"]) {
    assert.match(
      runnerCloudInit,
      new RegExp(`verify_go_module_env ${user.replaceAll("-", "[-]")}`, "u"),
    );
  }
  assert.match(
    runnerCloudInit,
    /test "\$\(gitlab-runner --version [^\n]+\)" = 19[.]3[.]0/u,
  );
  assert.match(runnerCloudInit, /systemctl cat gitlab-runner[.]service/u);
  assert.match(
    runnerCloudInit,
    /\/usr\/local\/sbin\/plush-verify-runner-bootstrap/u,
  );
  assert.deepEqual(runcmdEntries, [
    "  - [bash, -lc, '/usr/local/sbin/plush-bootstrap-gitlab-runner']",
  ]);
});

test("Runner VM bootstrap skips only exact base toolchain state", () => {
  assert.match(runnerCloudInit, /symlink_target_is\(\) \{/u);
  assert.match(runnerCloudInit, /n_version=12[.]0[.]0/u);
  assert.match(
    runnerCloudInit,
    /\[\[ -x "\$node_cache\/bin\/node" && ! -L \/usr\/local\/bin\/node \]\]/u,
  );
  assert.match(
    runnerCloudInit,
    /cmp -s "\$node_cache\/bin\/node" \/usr\/local\/bin\/node/u,
  );
  assert.match(
    runnerCloudInit,
    /symlink_target_is \/usr\/local\/bin\/npm [.]\.\/lib\/node_modules\/npm\/bin\/npm-cli[.]js/u,
  );
  assert.match(
    runnerCloudInit,
    /symlink_target_is \/usr\/local\/bin\/npx [.]\.\/lib\/node_modules\/npm\/bin\/npx-cli[.]js/u,
  );
  assert.match(
    runnerCloudInit,
    /symlink_target_is \/usr\/local\/bin\/corepack [.]\.\/lib\/node_modules\/corepack\/dist\/corepack[.]js/u,
  );
  assert.match(
    runnerCloudInit,
    /\[\[ "\$\(\/usr\/local\/bin\/node --version\)" == "v\$\{node_version\}" \]\]/u,
  );
  assert.match(runnerCloudInit, /\[\[ -x \/opt\/pnpm\/bin\/pnpm[.]cjs \]\]/u);
  assert.match(runnerCloudInit, /\[\[ -x \/opt\/pnpm\/bin\/pnpx[.]cjs \]\]/u);
  assert.match(
    runnerCloudInit,
    /symlink_target_is \/usr\/local\/bin\/pnpm \/opt\/pnpm\/bin\/pnpm[.]cjs/u,
  );
  assert.match(
    runnerCloudInit,
    /symlink_target_is \/usr\/local\/bin\/pnpx \/opt\/pnpm\/bin\/pnpx[.]cjs/u,
  );
  assert.match(
    runnerCloudInit,
    /\[\[ "\$\(\/usr\/local\/bin\/pnpm --version\)" == "\$pnpm_version" \]\]/u,
  );
  assert.match(runnerCloudInit, /\[\[ -x \/usr\/local\/go\/bin\/go \]\]/u);
  assert.match(
    runnerCloudInit,
    /symlink_target_is \/usr\/local\/bin\/go \/usr\/local\/go\/bin\/go/u,
  );
  assert.match(
    runnerCloudInit,
    /\[\[ "\$\(\/usr\/local\/bin\/go env GOVERSION\)" == "go\$\{go_version\}" \]\]/u,
  );
  assert.match(
    runnerCloudInit,
    /if ! node_ready; then\n\s+node_archive=[\s\S]+?sha256sum --check --strict[\s\S]+?\n\s+fi\n\s+# [^\n]+\n\s+rm -rf \/opt\/node\n\s+if ! pnpm_ready; then/u,
  );
  assert.match(
    runnerCloudInit,
    /if ! pnpm_ready; then\n\s+pnpm_archive=[\s\S]+?sha512sum --check --strict[\s\S]+?\n\s+fi\n\s+if ! go_ready; then/u,
  );
  assert.match(
    runnerCloudInit,
    /if ! go_ready; then\n\s+go_archive=[\s\S]+?sha256sum --check --strict[\s\S]+?\n\s+fi\n\s+if ! govulncheck_ready; then\n\s+retry_command env GOPROXY=/u,
  );
  assert.match(
    runnerCloudInit,
    /if ! n_ready; then\n\s+n_archive=[\s\S]+?sha512sum --check --strict[\s\S]+?install -o root -g root -m 0755[\s\S]+?\n\s+n_ready\n\s+fi/u,
  );
  assert.match(
    runnerCloudInit,
    /owned_executable_is \/usr\/local\/bin\/n &&[\s\S]+?237cd162702378f121786691965575098b40e11f80425c81b27c64ca662ae813[\s\S]+?sha256sum --check --status/u,
  );
  assert.match(
    runnerCloudInit,
    /N_PREFIX=\/usr\/local N_CACHE_PREFIX=\/usr\/local N_PRESERVE_NPM="" N_PRESERVE_COREPACK="" \/usr\/local\/bin\/n --offline "\$node_version"\n\s+node_ready/u,
  );
  assert.doesNotMatch(runnerCloudInit, /ln -sfn \/opt\/node/u);
  assert.doesNotMatch(
    runnerCloudInit,
    /command -v (?:node|npm|npx|corepack|pnpm|pnpx|go)/u,
  );
});

test("Runner VM bootstrap resumes the exact package with dual integrity checks", () => {
  assert.match(
    runnerCloudInit,
    /https:\/\/s3[.]dualstack[.]us-east-1[.]amazonaws[.]com\/gitlab-runner-downloads\/v\$\{runner_version\}\/deb\/gitlab-runner_amd64[.]deb/u,
  );
  assert.match(
    runnerCloudInit,
    /download_resumable_file "\$runner_package_url" "\$runner_package" 31141970/u,
  );
  assert.match(
    runnerCloudInit,
    /33be78d7358b9e49be183a6144c60cd531dc1f89b4dfb83298603809d6510ca8  \$runner_package/u,
  );
  assert.match(
    runnerCloudInit,
    /dpkg-deb --fsys-tarfile "\$runner_package" [|] tar -xOf - [.][/]usr\/bin\/gitlab-runner/u,
  );
  assert.match(
    runnerCloudInit,
    /9b642c14742b5db8622352c85f809ae6a588b6885a7d1a24caf8547e73eea7c9  \$work\/gitlab-runner-linux-amd64/u,
  );
  assert.match(
    runnerCloudInit,
    /install -o root -g root -m 0755 "\$work\/gitlab-runner-linux-amd64" \/usr\/local\/bin\/gitlab-runner/u,
  );
  assert.doesNotMatch(runnerCloudInit, /dpkg(?:-deb)?\s+-i/u);
});

test("Runner VM bootstrap skips only exact secondary tools and normalizes owners", () => {
  for (const readyCheck of [
    "govulncheck_ready",
    "shfmt_ready",
    "atlas_ready",
    "gitleaks_ready",
    "runner_ready",
  ]) {
    assert.match(runnerCloudInit, new RegExp(`${readyCheck}\\(\\) \\{`, "u"));
    assert.match(runnerCloudInit, new RegExp(`if ! ${readyCheck}; then`, "u"));
  }
  assert.match(
    runnerCloudInit,
    /\[\[ "\$\(stat -c '%U:%G:%a' "\$path"\)" == root:root:755 \]\]/u,
  );
  assert.match(
    runnerCloudInit,
    /tar -xzf "\$work\/\$gitleaks_archive" -C "\$work" gitleaks/u,
  );
  assert.match(
    runnerCloudInit,
    /install -o root -g root -m 0755 "\$work\/gitleaks" \/usr\/local\/bin\/gitleaks/u,
  );
  for (const binary of [
    "govulncheck",
    "shfmt",
    "atlas",
    "gitleaks",
    "gitlab-runner",
  ]) {
    assert.match(
      runnerCloudInit,
      new RegExp(
        `test "\\$\\(stat -c '%U:%G:%a' \/usr\/local\/bin\/${binary}\\)" = root:root:755`,
        "u",
      ),
    );
  }
});

test("native reports upload from producing lanes even on failure and coverage keeps separate scopes", () => {
  const blocks = new Map(
    [
      ...workflow.matchAll(
        /^([a-z][a-z0-9_]+):\n([\s\S]*?)(?=^[a-z.][^\n]*:|$(?![\s\S]))/gmu,
      ),
    ].map((match) => [match[1], match[2]]),
  );
  for (const name of [
    ...Object.values(CI_NODE_TEST_LANES),
    ...Object.values(CI_RESOURCE_TEST_LANES),
  ]
    .map((item) => item.job)
    .concat(["quality_web_checks", "quality_server_test_build"])) {
    assert.match(blocks.get(name), /when: always/u, name);
    assert.match(
      blocks.get(name),
      /junit: output\/ci\/reports\/tests\/\*\.xml/u,
      name,
    );
  }
  assert.match(blocks.get("quality_web_checks"), /CI_WEB_LINE_COVERAGE/u);
  assert.match(
    blocks.get("quality_server_test_build"),
    /CI_GO_STATEMENT_COVERAGE/u,
  );
  for (const name of ["quality_web_checks", "quality_server_test_build"])
    assert.match(blocks.get(name), /coverage_format: cobertura/u);
});

test("MCP uses the browser environment on full main and full merge-request plans", () => {
  const affected = yamlJobBlock("quality_affected");
  assert.match(affected, /affected\.sh --base "\$range" --run\s+else\s+node scripts\/qa\/plush-erp-mcp\.mjs --full-plan "\$plan_file"\s+node scripts\/qa\/run-gate-with-receipt\.mjs/u);
  const lane = readFileSync(new URL("./ci-quality-stage-lane.mjs", import.meta.url), "utf8");
  const beforeBrowser = lane.slice(lane.indexOf("export async function runCiQualityStageLane"), lane.indexOf("const result = await runBrowserQualityLane"));
  assert.match(beforeBrowser, /CHROME_DEVEL_SANDBOX[\s\S]+if \(shard === "browser"\)[\s\S]+plush-erp-mcp\.mjs", "--full-plan", planFile/u);
});

test("full and MR preserve migration coverage, database diagnostics and cleanup", () => {
  const plan = yamlJobBlock("plan");
  assert.ok(plan.includes('range="$(node scripts/qa/ci-plan.mjs --main-database-range)"'));
  assert.ok(plan.includes('QA_BASE_RANGE="$database_range" bash scripts/qa/db-guard.sh'));
  assert.ok(plan.includes('layout_range="$(node scripts/qa/ci-plan.mjs --resolve-layout-range --range "$range")"'));
  assert.ok(plan.includes('--layout-range "$layout_range"'));
  const mr = yamlJobBlock("quality_affected");
  const start = mr.indexOf('export QA_BASE_RANGE="$range" QA_DB_GUARD_RANGE="$range"');
  assert(start > mr.indexOf('range="$(tr'));
  for (const invoke of ["bash scripts/qa/affected.sh", "node scripts/qa/run-gate-with-receipt.mjs"]) {
    assert(mr.indexOf(invoke) > start);
  }
  assert(mr.includes("--cleanup-mr-postgres"));
  for (const block of [mr, yamlJobBlock("quality_server_critical_postgres")]) {
    assert(block.includes("output/ci/critical-postgres.json"));
    assert(!block.includes("output/dev-workbench/database/"));
  }
});

test("图形 CI 复用同一浏览器场景，失败和缺报告均阻断，文档作业清理自有运行时", (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "plush-diagram-ci-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = path.join(import.meta.dirname, "ci-diagram.sh");
  const record = path.join(root, "events");
  // 模拟专用 Runner 工具，实际执行 Job 调用的 shell 入口。
  for (const [tool, body] of Object.entries({
    node: 'echo "$*" >> events\ncase "$1" in -p) echo /fixture/chrome ;; scripts/dev-ports.mjs) echo 15249 ;; esac',
    sudo: 'echo "$*" >> events',
    pnpm: `[[ "$*" == "--dir web style:l1" && "$STYLE_L1_SCENARIOS" == dev-diagram-geometry && "$STYLE_L1_PORT" == 15249 ]]
[[ -z "$STYLE_L1_BASE_URL" && "$STYLE_L1_SCENARIO_MAX_ATTEMPTS" == 1 ]]
case "$FIXTURE" in
  failed) exit 29 ;;
  missing) exit 0 ;;
  success) mkdir -p "$STYLE_L1_OUTPUT_DIR"; echo '[{}]' > "$STYLE_L1_OUTPUT_DIR/diagram-geometry.json" ;;
esac`,
  })) {
    writeFileSync(path.join(root, tool), `#!/bin/bash\nset -eu\n${body}\n`, { mode: 0o755 });
  }
  for (const job of ["quality_docs", "quality_affected"]) {
    for (const fixture of ["failed", "missing", "success"]) {
      rmSync(path.join(root, "output"), { recursive: true, force: true });
      writeFileSync(record, "");
      const result = spawnSync("bash", [script], {
        cwd: root, timeout: 5000, encoding: "utf8",
        env: { PATH: `${root}:/usr/bin:/bin`, FIXTURE: fixture, CI_PROJECT_DIR: root,
          CI_JOB_NAME: job, CI_JOB_ID: "123", CHROME_DEVEL_SANDBOX: "/bin/bash", STYLE_L1_BASE_URL: "invalid" },
      });
      assert.equal(result.status, fixture === "success" ? 0 : fixture === "failed" ? 29 : 1, result.stderr);
      const events = readFileSync(record, "utf8");
      if (job === "quality_docs") assert.match(events, /materialize.*install 123.*remove 123.*cleanup/su);
      else assert.doesNotMatch(events, /materialize|install|remove|cleanup/u);
    }
  }
});

test("YAML checks select repository inputs without local overrides or build products", (t) => {
  const cwd = mkdtempSync(path.join(os.tmpdir(), "config-lint-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: cwd + path.delimiter + process.env.PATH,
    GIT_OPTIONAL_LOCKS: "0",
    YAMLLINT_STRICT: "1",
  };
  execFileSync("git", ["init", "--quiet"], { cwd, env });
  for (const file of [".gitignore", "server/.gitignore", "web/.gitignore"]) {
    const target = path.join(cwd, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(new URL(file, repositoryRoot)));
  }
  for (const name of [
    "server/configs/dev/config.yaml",
    "server/configs/dev/config.local.yaml",
    "server/configs/dev/database-roles.local.json",
    "config/dev-ports.local.env",
    "deployments/yoyoosun/env/.env.production",
    "deployments/yoyoosun/env/.env.example",
    "output/ignored.yaml",
    "web/pnpm-lock.yaml",
    "配置 文件.yml",
  ]) {
    const target = path.join(cwd, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "sample: true\n");
  }
  const visible = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", "--others", "--exclude-standard"],
    { cwd, env, encoding: "utf8" });
  assert.match(visible, /env\/\.env\.example/u);
  assert.doesNotMatch(visible, /\.local\.|\.env\.production|ignored\.yaml/u);
  writeFileSync(path.join(cwd, "yamllint"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  for (const all of ["0", "1"]) {
    const output = execFileSync("bash", [path.join(import.meta.dirname, "yamllint.sh")],
      { cwd, env: { ...env, YAMLLINT_ALL: all }, encoding: "utf8" });
    assert.match(output, /server\/configs\/dev\/config\.yaml/u);
    assert.match(output, /配置 文件\.yml/u);
    assert.doesNotMatch(output, /\.local\.|ignored\.yaml|pnpm-lock/u);
  }
});
