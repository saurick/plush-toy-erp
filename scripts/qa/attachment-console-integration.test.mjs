import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { consoleFixtureNetworks } from "./attachment-console-integration.mjs";

test("partial attachment startup only cleans owned containers and reports cleanup failure", () => {
  const pg = "a".repeat(64);
  const storage = "b".repeat(64);
  for (const [step, code, removed] of [
    ["pg-create", 11, []],
    ["s3-create", 12, [pg]],
    ["s3-start", 13, [storage, pg]],
    ["s3-cleanup", 1, [storage, pg]],
  ]) {
    const result = spawnSync(
      "bash",
      [
        "-c",
        `
      exec 3>&1
      docker() {
        case "$1" in
          create)
            if [[ "$3" == *-pg ]]; then
              [[ "$*" == *" --tmpfs /var/lib/postgresql:"* ]] || return 40
              [[ "$step" != pg-create ]] || return 11
              echo "${pg}"
            else
              [[ "$step" != s3-create ]] || return 12
              echo "${storage}"
            fi ;;
          start) [[ "$2" == "${pg}" ]] || return 13 ;;
          container|ps) return 0 ;;
          rm)
            [[ "$2 $3" == "--force --volumes" ]] || return 41
            echo "$4" >&3
            [[ "$step" != s3-cleanup || "$4" != "${storage}" ]] ;;
          *) return 42 ;;
        esac
      }
      source scripts/qa/attachment-storage-integration.sh
    `,
      ],
      {
        cwd: new URL("../../", import.meta.url),
        encoding: "utf8",
        env: { ...process.env, step },
      },
    );
    assert.equal(result.status, code, step + result.stderr);
    assert.equal(result.stdout.trim(), removed.join("\n"), step);
  }
});

test("console fixture can use two small private networks without changing the production network", () => {
  assert.deepEqual(consoleFixtureNetworks(), { "console-fixture": {} });
  for (const prefix of ["10.254.243", "172.20.1", "192.168.254"]) {
    assert.deepEqual(consoleFixtureNetworks(`${prefix}.32/27`), {
      "attachment-private": {
        ipam: { config: [{ subnet: `${prefix}.32/28` }] },
      },
      "console-fixture": { ipam: { config: [{ subnet: `${prefix}.48/28` }] } },
    });
  }
});

test("console fixture rejects public, malformed, unaligned and broad network ranges", () => {
  for (const subnet of [
    "8.8.8.0/27",
    "172.15.1.0/27",
    "10.254.243.16/27",
    "10.254.243.0/16",
    "10.999.1.0/27",
    "10.1.1.256/27",
    "10.1.1.0/27\n",
    "10.1.1.0/27;id",
  ]) {
    assert.throws(
      () => consoleFixtureNetworks(subnet),
      /aligned private IPv4/u,
    );
  }
});
