import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertRepositoryIdentityEqual,
  buildRepositoryFingerprint,
  clearRepositoryIdentityCache,
  normalizeRepositoryIdentity,
  readRepositoryIdentity,
  repositoryIdentitiesEqual,
} from "./repository-identity.mjs";

async function createRepository(t) {
  const root = await mkdtemp(
    path.join(os.tmpdir(), "plush-repository-identity-"),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["config", "user.email", "qa@example.invalid"], {
    cwd: root,
  });
  execFileSync("git", ["config", "user.name", "QA"], { cwd: root });
  await writeFile(path.join(root, ".gitignore"), "output/\n", "utf8");
  await writeFile(path.join(root, "tracked.txt"), "tracked-v1\n", "utf8");
  execFileSync("git", ["add", ".gitignore", "tracked.txt"], { cwd: root });
  execFileSync("git", ["commit", "-qm", "fixture"], { cwd: root });
  return root;
}

test("repository identity validation is exact and does not echo values", () => {
  const identity = {
    commit: "a".repeat(40),
    dirty: true,
    fingerprint: "b".repeat(64),
  };
  assert.deepEqual(normalizeRepositoryIdentity(identity), identity);
  assert.equal(repositoryIdentitiesEqual(identity, { ...identity }), true);
  assert.equal(
    repositoryIdentitiesEqual(identity, {
      ...identity,
      fingerprint: "c".repeat(64),
    }),
    false,
  );
  assert.deepEqual(assertRepositoryIdentityEqual(identity, identity), identity);

  for (const invalid of [
    null,
    { ...identity, commit: "A".repeat(40) },
    { ...identity, dirty: 1 },
    { ...identity, fingerprint: "short" },
    { ...identity, localPath: "/Users/alice/private" },
  ]) {
    assert.throws(
      () => normalizeRepositoryIdentity(invalid),
      (error) => {
        assert.equal(error.message, "repository identity is invalid");
        assert.doesNotMatch(error.message, /Users|alice|private/u);
        return true;
      },
    );
  }
  assert.throws(
    () =>
      assertRepositoryIdentityEqual(identity, {
        ...identity,
        fingerprint: "c".repeat(64),
      }),
    /^Error: repository identity changed during evidence collection$/u,
  );
});

test("pure fingerprint includes tracked diff and stable untracked content ordering", () => {
  const commit = "a".repeat(40);
  const base = {
    commit,
    porcelainBytes: Buffer.from(" M tracked.txt\0?? alpha.txt\0", "utf8"),
    trackedDiffBytes: Buffer.from("diff-v1", "utf8"),
    untrackedEntries: [
      { path: "zeta.txt", type: "file", mode: 0o644, content: "zeta" },
      { path: "alpha.txt", type: "file", mode: 0o644, content: "alpha" },
    ],
  };
  const first = buildRepositoryFingerprint(base);
  const reordered = buildRepositoryFingerprint({
    ...base,
    untrackedEntries: [...base.untrackedEntries].reverse(),
  });
  assert.equal(first, reordered);
  assert.notEqual(first, buildRepositoryFingerprint({
    ...base,
    untrackedEntries: base.untrackedEntries.map((entry) => ({ ...entry, mode: 0o755 })),
  }));
  assert.throws(() => buildRepositoryFingerprint({
    ...base, untrackedEntries: [{ path: "a", type: "file", content: "a" }],
  }), /unsupported untracked entry/u);
  assert.notEqual(
    first,
    buildRepositoryFingerprint({
      ...base,
      trackedDiffBytes: Buffer.from("diff-v2", "utf8"),
    }),
  );
  assert.notEqual(
    first,
    buildRepositoryFingerprint({
      ...base,
      untrackedEntries: [
        { path: "zeta.txt", type: "file", mode: 0o644, content: "zeta" },
        { path: "alpha.txt", type: "file", mode: 0o644, content: "changed" },
      ],
    }),
  );
});

test("same porcelain paths with changed tracked or untracked bytes change identity", async (t) => {
  const root = await createRepository(t);
  await writeFile(path.join(root, "tracked.txt"), "tracked-v2\n", "utf8");
  await writeFile(path.join(root, "untracked.txt"), "untracked-v1\n", "utf8");
  const first = await readRepositoryIdentity(root);

  await writeFile(path.join(root, "tracked.txt"), "tracked-v3\n", "utf8");
  const trackedChanged = await readRepositoryIdentity(root);
  assert.equal(first.commit, trackedChanged.commit);
  assert.equal(first.dirty, true);
  assert.equal(trackedChanged.dirty, true);
  assert.notEqual(first.fingerprint, trackedChanged.fingerprint);

  await writeFile(path.join(root, "untracked.txt"), "untracked-v2\n", "utf8");
  const untrackedChanged = await readRepositoryIdentity(root);
  assert.equal(trackedChanged.commit, untrackedChanged.commit);
  assert.equal(trackedChanged.dirty, untrackedChanged.dirty);
  assert.notEqual(trackedChanged.fingerprint, untrackedChanged.fingerprint);
  assert.deepEqual(Object.keys(untrackedChanged).sort(), [
    "commit",
    "dirty",
    "fingerprint",
  ]);
});

test("identity rejects untracked symlinks and oversized files without leaking paths", async (t) => {
  const symlinkRoot = await createRepository(t);
  await writeFile(path.join(symlinkRoot, "target.txt"), "target\n", "utf8");
  await symlink("target.txt", path.join(symlinkRoot, "link.txt"));
  await assert.rejects(readRepositoryIdentity(symlinkRoot), (error) => {
    assert.equal(error.reason, "unsupported_entry");
    assert.match(error.message, /symbolic links/u);
    assert.doesNotMatch(error.message, /link\.txt|target\.txt|Users/u);
    return true;
  });

  const oversizedRoot = await createRepository(t);
  await mkdir(path.join(oversizedRoot, "nested"));
  await writeFile(
    path.join(oversizedRoot, "nested", "large.bin"),
    "12345",
    "utf8",
  );
  await assert.rejects(
    readRepositoryIdentity(oversizedRoot, { maxUntrackedFileBytes: 4 }),
    (error) => {
      assert.equal(error.reason, "size_limit");
      assert.match(error.message, /oversized untracked file/u);
      assert.doesNotMatch(error.message, /large\.bin|nested|Users/u);
      return true;
    },
  );
});

test("Git snapshot failures distinguish output limits from inaccessible repositories", async (t) => {
  const root = await createRepository(t);
  await assert.rejects(readRepositoryIdentity(root, { maxGitOutputBytes: 4 }), { reason: "size_limit" });
  await assert.rejects(readRepositoryIdentity(path.join(root, "missing")), (error) => {
    assert.equal(error.reason, "git_read");
    assert.doesNotMatch(error.message, /missing|plush-repository-identity/u);
    return true;
  });
});

test("display identity shares only bounded reads and clear detaches pending requests", async (t) => {
  const root = await createRepository(t);
  t.after(() => clearRepositoryIdentityCache(root));
  const options = { cacheTtlMs: 2500 };
  const first = readRepositoryIdentity(root, options);
  assert.equal(readRepositoryIdentity(root, options), first);
  clearRepositoryIdentityCache(root);
  const current = readRepositoryIdentity(root, options);
  assert.notEqual(current, first);
  await Promise.all([first, current]);
  await writeFile(path.join(root, "tracked.txt"), "next");
  assert.equal(readRepositoryIdentity(root, options), current);
  assert.equal((await readRepositoryIdentity(root)).dirty, true);
  assert.equal((await current).dirty, false);
  await assert.rejects(readRepositoryIdentity(root, { ...options, maxGitOutputBytes: 4 }), { reason: "size_limit" });
  assert.equal((await readRepositoryIdentity(root, options)).dirty, true);
  clearRepositoryIdentityCache();
  assert.notEqual(await readRepositoryIdentity(root, options), await current);
});

test("display cache evicts failed reads and never shares a strict or differently limited read", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "identity-missing-"));
  const root = path.join(directory, "missing");
  t.after(async () => {
    clearRepositoryIdentityCache(root);
    await rm(directory, { recursive: true, force: true });
  });
  const options = { cacheTtlMs: 2500 };
  const first = readRepositoryIdentity(root, options);
  assert.equal(readRepositoryIdentity(root, options), first);
  const strict = readRepositoryIdentity(root);
  assert.notEqual(strict, first);
  await Promise.all([first, strict].map((job) => assert.rejects(job, { reason: "git_read" })));
  const fresh = readRepositoryIdentity(root, options);
  const limited = readRepositoryIdentity(root, { ...options, maxGitOutputBytes: 4 });
  assert.notEqual(fresh, first);
  assert.notEqual(fresh, limited);
  await Promise.all([fresh, limited].map((job) => assert.rejects(job, { reason: "git_read" })));
});
