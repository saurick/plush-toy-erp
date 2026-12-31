import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { runEpochMillis } from "./remote-linux-script.test-support.mjs";

const script = path.join(import.meta.dirname, "remote-promotion.sh");
const source = readFileSync(script, "utf8");

test("promotion skips only the proven empty apply and always checks final status", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "promotion-plan-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const steps = source.slice(source.indexOf("enter_stage migration_plan\n"), source.indexOf("read_migration_version() {"));
  const script = [
    "set -euo pipefail",
    "enter_stage() { :; }",
    "fail() { exit 42; }",
    'clean_env=(mock_migration)',
    'mock_migration() { echo "${!#}" >>"$calls"; if [[ "${!#}" == --reconcile-permissions ]]; then printf "%s" "$plan" >&3; fi; }',
    "compose_override= runtime_env= target= migration_sequence_sha256= release_sha= server_content_id= migrate_script=",
    'migration_apply_started=0 migration_required=20260102000000 previous_migration=20260102000000',
    steps,
    'echo "$migration_apply_started:$migration_decided"',
  ].join("\n");
  for (const plan of ["current:20260102000000", "pending", "", "current:20260101000000"]) {
    const calls = path.join(directory, "calls-" + plan);
    const result = spawnSync("bash", ["-c", script], {
      encoding: "utf8", env: { ...process.env, operation_dir: directory, calls, plan, log_file: path.join(directory, "log") },
    });
    if (plan === "current:20260101000000") {
      assert.equal(result.status, 42);
      assert.equal(readFileSync(calls, "utf8"), "--reconcile-permissions\n");
      continue;
    }
    assert.equal(result.status, 0, result.stderr);
    const current = plan.startsWith("current:");
    assert.equal(result.stdout.trim(), current ? "0:1" : "1:1");
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"),
      ["--reconcile-permissions", ...(current ? [] : ["--apply"]), "--status-only"]);
  }
});

test("migration readback records only a real version matching the immutable release", () => {
  const reader = source.match(/read_migration_version\(\) \{[\s\S]*?\n\}/u)?.[0];
  assert.ok(reader);
  assert.match(reader, /default_transaction_read_only=on/u);
  for (const sample of ["20261023044447", "20261023044446", "", "unknown", "20261023044447\n20261023044447"]) {
    const result = spawnSync("bash", ["-c", `set -euo pipefail
docker() { printf '%s\\n' "$MIGRATION_SAMPLE"; }
fail() { return 1; }
${reader}
read_migration_version
printf '%s' "$migration_readback"`], { encoding: "utf8", env: { ...process.env, postgres_cid: "fixed-container", migration_required: "20261023044447", MIGRATION_SAMPLE: sample } });
    assert.equal(result.status === 0, sample === "20261023044447");
    if (result.status === 0) assert.equal(result.stdout, sample);
  }
});

for (const cleanupProven of [true, false]) {
  test(`promotion success receipt survives response loss only after cleanup=${cleanupProven}`, (t) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "promotion-response-loss-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const incoming = path.join(root, "incoming");
    mkdirSync(incoming);
    const saved = path.join(root, "receipt.txt");
    const finish = source.slice(source.lastIndexOf("enter_stage passed\n"));
    assert.ok(finish.startsWith("enter_stage passed\n"));
    const result = spawnSync("bash", ["-c", `set -Eeuo pipefail
enter_stage() { :; }
cleanup_transient_materialization() { credential_cleanup_proven="$CLEANUP_PROVEN"; }
fail() { return 1; }
on_error() { printf '%s\\n' not_proven >"$receipt"; exit 2; }
write_receipt() { printf '%s\\n' "$1" >"$receipt"; }
cat() { return 1; }
trap on_error ERR
${finish}`], {
      encoding: "utf8",
      env: { ...process.env, incoming, receipt: saved, CLEANUP_PROVEN: String(cleanupProven) },
    });
    assert.notEqual(result.status, 0);
    assert.equal(readFileSync(saved, "utf8").trim(), cleanupProven ? "passed" : "not_proven");
  });
}

test("remote promotion accepts only the registered demo and customer-test contracts", () => {
  assert.match(source, /demo-133\)/u);
  assert.match(source, /customer-test-133\)/u);
  assert.match(source, /root=\/root\/deploy\/plush-toy-erp-demo-v1/u);
  assert.match(source, /root=\/root\/deploy\/plush-toy-erp-test-v1/u);
  assert.doesNotMatch(source, /admin[.]yoyoosun[.]net|target=admin/u);
  assert.match(source, /minimum_available_bytes=32212254720/u);
  assert.match(source, /PROMOTE:\$target:\$release_sha:\$operation_id/u);
  assert.doesNotMatch(
    source,
    /(?:^|\s)--(?:host|path|project|database|command)(?:\s|=)|eval\s/mu,
  );
});

test("remote promotion builds nothing and never runs automatic down migration", () => {
  assert.doesNotMatch(
    source,
    /\b(?:docker\s+build|buildx|pnpm|npm\s+(?:install|run)|go\s+build|make\s+build|git\s+clone|git\s+checkout)\b/u,
  );
  assert.doesNotMatch(source, /atlas\s+migrate\s+down/u);
  assert.match(source, /automaticDownMigration: false/u);
  assert.match(source, /--no-build --pull never/u);
  assert.doesNotMatch(source, /plush[.]release-manifest\/v\d+/u);
  assert.match(source, /rehearsal[.]receiptSha256/u);
  assert.match(source, /release-rehearsal[.]json/u);
  assert.match(source, /releaseRehearsalSha256/u);
  assert.match(source, /release_rehearsal_sha256="[$][{]7:-[}]"/u);
  assert.match(source, /rehearsal[.]cleanup[.]residualContainers == 0/u);
  assert.match(source, /artifact[.]releaseVersion == \$release[.]version/u);
  assert.match(
    source,
    /release[.]artifact[.]sourceArchiveSha256 == \$artifact[.]sourceArchive[.]sha256/u,
  );
});

test("remote promotion normalizes the runtime identity proxy contract", () => {
  assert.match(
    source,
    /WEB_PROXY_PREFIXES=\/rpc,\/templates,\/readyz\/runtime-identity/u,
  );
  assert.match(source, /proxy_count != 1/u);
});

test("remote promotion fixes backup migration identity and unknown-outcome behavior", () => {
  assert.match(source, /pg_dump -Fc --no-owner --no-privileges/u);
  assert.match(source, /pg_restore --exit-on-error/u);
  assert.match(source, /migrate_script" --status-only/u);
  assert.match(source, /migrate_script" --apply/u);
  assert.match(source, /migration_apply_started=1/u);
  assert.match(source, /write_receipt not_proven/u);
  assert.match(source, /unknown prior target outcome; read back before retry/u);
  assert.match(source, /flock -n 9/u);
  assert.match(source, /plush[.]remote-promotion-receipt\/v6/u);
  assert.match(source, /credentialCleanupProven/u);
  assert.match(source, /trap on_signal HUP INT TERM/u);
  assert.match(source, /trap on_exit EXIT/u);
  assert.match(source, /enter_stage artifact_fetch/u);
  assert.match(source, /enter_stage package_verification/u);
  assert.match(source, /durationMs: \$durationMs/u);
  assert.match(source, /timings: \$timings/u);
  assert.match(source, /enter_stage public_entry_switch/u);
  assert.match(source, /PUBLIC_WEB_CUTOVER:\$public_containers:\$release_sha/u);
  assert.match(source, /public entry release identity does not match/u);
  assert.match(source, /applyStarted: \(\$migrationApplyStarted == 1\)/u);
});

test("remote promotion reports failed only after proving the previous runtime and public entry", () => {
  const recovery = source.match(
    /recover_before_migration\(\) \{[\s\S]+?\n\}/u,
  )?.[0];
  assert.ok(recovery);
  assert.match(recovery, /up -d --no-build --pull never postgres jaeger app-server web-desktop/u);
  assert.match(recovery, /\$server_endpoint\/healthz/u);
  assert.match(recovery, /\$server_endpoint\/readyz/u);
  assert.match(recovery, /\$web_endpoint\/healthz/u);
  assert.match(recovery, /recovered_server_sha/u);
  assert.match(recovery, /recovered_web_sha/u);
  assert.match(recovery, /recovered_public_sha/u);
  assert.match(recovery, /cutover-public-web[.]sh/u);
  assert.match(
    recovery,
    /up -d --no-build --pull never postgres jaeger app-server web-desktop \\\n+    >>"\$log_file" 2>&1 \|\| return 1/u,
  );
  assert.match(
    source,
    /recovery_proven" -ne 1[\s\S]+?write_receipt not_proven promotion_previous_release_recovery_not_proven/u,
  );
  assert.match(
    source,
    /recovery_required" -eq 1[\s\S]+?write_receipt failed promotion_failed_previous_release_restored/u,
  );
  assert.match(source, /runtime_stop_started=1\n"\$\{clean_env\[@\]\}"/u);
});

test("remote promotion acquires the exact formal release on the target host before package verification", () => {
  assert.match(source, /source "\$incoming\/remote-release-acquire[.]sh"/u);
  assert.match(source, /acquire_target_release/u);
  assert.match(source, /target-release-fetch[.]json/u);
  assert.match(source, /acquisitionMode/u);
  assert.match(source, /catalogAndChecksumsVerified/u);
  const trapIndex = source.indexOf("trap on_error ERR");
  const tokenRead = source.indexOf("IFS= read -r target_fetch_token || true");
  const acquireIndex = source.indexOf("acquire_target_release", tokenRead);
  assert.ok(trapIndex >= 0 && trapIndex < tokenRead && tokenRead < acquireIndex);
  assert.doesNotMatch(source, /target-release-fetch[.]secret/u);
});

test("remote promotion verifies content-addressed cache and skips only exact image load", () => {
  assert.match(source, /plush[.]target-release-cache\/v2/u);
  assert.match(source, /cache_root=\$root\/release-cache-v2/u);
  assert.match(source, /release_manifest_sha256/u);
  assert.match(source, /cache_avoided_bytes/u);
  assert.match(source, /dockerLoadSkipped: \$cacheImageHit/u);
  assert.match(source, /if \[\[ "\$cache_image_hit" != true \]\]/u);
  assert.match(source, /formal release cache identity conflicts/u);
  assert.match(source, /formal release cache inventory is invalid/u);
  assert.match(
    source,
    /stillExecuted: \["migration", "health", "ready", "public_entry"\]/u,
  );
});

test("remote promotion rechecks frozen Git ancestry and runtime before cache writes", () => {
  assert.match(source, /plush[.]git-ancestry-relation\/v1/u);
  assert.match(source, /candidate_descends_from_current/u);
  const runtimeCheck = source.indexOf(
    'fail "target runtime or Git ancestry changed after promotion qualification"',
  );
  const cacheWrite = source.indexOf('mkdir -p "$cache_root"', runtimeCheck);
  assert.ok(runtimeCheck >= 0 && runtimeCheck < cacheWrite);
});

test("remote promotion cleans only materialization created by the current operation", () => {
  assert.match(source, /cleanup_transient_materialization/u);
  assert.match(source, /cache_materializing_created=1/u);
  assert.match(source, /release_materializing_created=1/u);
  assert.match(source, /cache_root\/\.materializing-\$operation_id/u);
  assert.match(source, /releases_root\/\.materializing-\$operation_id/u);
  assert.match(source, /! -L "\$candidate"/u);
  assert.match(source, /stat -c '%u'/u);
  assert.match(source, /rm -rf -- "\$candidate"/u);
  assert.match(source, /fetch_payloads_published=0/u);
});

test("remote promotion removes the complete incoming control and payload inventory on success", () => {
  const cleanup = source.slice(source.lastIndexOf("enter_stage passed"));
  for (const name of [
    ".target-cache.json",
    "checksums.sha256",
    "promotion-manifest.json",
    "release-artifact.json",
    "release-manifest.json",
    "release-rehearsal.json",
    "remote-promotion.sh",
    "remote-release-acquire.sh",
    "sbom.cdx.json",
    "server-image.tar",
    "source.tar",
    "target-release-fetch.json",
    "transfer-checksums.sha256",
    "web-image.tar",
  ]) {
    assert.match(cleanup, new RegExp(`\\$incoming/${name.replaceAll(".", "[.]")}`, "u"), name);
  }
  assert.match(cleanup, /rmdir "\$incoming"/u);
});

test("remote promotion restores only trusted runtime file modes after safe extraction", () => {
  const extractIndex = source.indexOf("tar --extract");
  const ownershipGateIndex = source.indexOf('"$owner_uid" == "$(id -u)"');
  const rolesChmodIndex = source.indexOf('chmod 755 "$database_roles_script"');
  const jaegerChmodIndex = source.indexOf('chmod 444 "$jaeger_config"');
  const retainIndex = source.indexOf(
    'mv "$release_materializing" "$release_dir"',
  );
  assert.ok(extractIndex >= 0 && extractIndex < ownershipGateIndex);
  assert.ok(
    ownershipGateIndex < rolesChmodIndex &&
      rolesChmodIndex < jaegerChmodIndex &&
      jaegerChmodIndex < retainIndex,
  );
  assert.match(source, /--no-same-owner --no-same-permissions/u);
  assert.match(
    source,
    /-f "\$database_roles_script" && ! -L "\$database_roles_script"/u,
  );
  assert.match(source, /-f "\$jaeger_config" && ! -L "\$jaeger_config"/u);
  assert.match(source, /Jaeger v2 configuration is invalid/u);
  assert.match(source, /"\$owner_uid" == "\$\(id -u\)"/u);
  assert.doesNotMatch(source, /chmod -R|chmod 755 "\$release_materializing"/u);
});

test("remote promotion normalizes full nanoseconds to portable milliseconds", () => {
  assert.doesNotMatch(source, /date \+%s%3N/u);
  assert.equal(runEpochMillis(source, "1786145037 839556629"), "1786145037839");
  assert.equal(runEpochMillis(source, "1786145037 %N"), "1786145037000");
});

test("remote promotion accepts only OCI config or archive manifest image identities", () => {
  assert.match(source, /portable_archive_manifest_digest/u);
  assert.match(source, /manifest[.]json/u);
  assert.match(source, /index[.]json/u);
  assert.match(source, /[.]config[.]digest == \$configDigest/u);
  assert.match(
    source,
    /actual_server_content_id" == "\$server_archive_manifest_digest/u,
  );
  assert.match(
    source,
    /actual_web_content_id" == "\$web_archive_manifest_digest/u,
  );
});

test("remote promotion help is no-write and invalid input fails before target paths change", () => {
  const help = spawnSync("bash", [script, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /never builds source/u);
  const invalid = spawnSync(
    "bash",
    [script, "promote", "demo-133", "short", "bad", "bad", "bad", "bad"],
    { encoding: "utf8" },
  );
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /invalid operation id/u);
});

test("升级只在轮换占锁时等待一次，未取得锁不得进入回执与取件阶段", () => {
  const guard = source.slice(source.indexOf("if ! flock -n 9;"), source.indexOf('if [[ -e "$receipt"'));
  for (const [first, rotating, second, expected] of [
    [0, 1, 1, ["-n 9", "acquired"]],
    [1, 1, 0, ["-n 9", "busy"]],
    [1, 0, 1, ["-n 9", "-w 120 9", "busy"]],
    [1, 0, 0, ["-n 9", "-w 120 9", "acquired"]],
  ]) {
    const result = spawnSync("bash", ["-c", [
      "set -euo pipefail",
      'flock() { echo "$*"; if [[ "$1" == -n ]]; then return "$first"; fi; return "$second"; }',
      'systemctl() { [[ "$*" == "is-active --quiet plush-retention.service" ]] || exit 3; return "$rotating"; }',
      "fail() { echo busy; exit 42; }",
      guard,
      "echo acquired",
    ].join("\n")], { encoding: "utf8", env: { ...process.env, first, rotating, second } });
    assert.equal(result.status, expected.at(-1) === "busy" ? 42 : 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split("\n"), expected);
  }
});
