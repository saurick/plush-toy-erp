import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fixtureBundle } from '../../scripts/qa/test-fixtures/local-runtime-bundle.mjs'
import { hashRuntimeBackup } from '../../scripts/local-runtime-bundle.mjs'

import {
  DEV_DATABASE_MIGRATION_SOURCE_FILES,
  SHARED_DEV_BACKUP_SOURCE_POLICY,
  buildSharedDevBackupRehearsalArgs,
  createBackupProgressReporter,
  createDevDatabaseMigrationRuntime,
  executeCommand,
  readDatabaseMigrationToolReadiness,
  readMigrationSourceIdentity,
  resolveRuntimeLaunchEnvironment,
  redactDatabaseMigrationDiagnostic,
  waitForRuntime,
  readRuntimeStartupDiagnostic,
} from './devDatabaseMigrationRuntime.mjs'

test('restore uses the current checked port without rewriting an older bundle', () => {
  const ports = { http: 8356 }
  for (const saved of [{}, { DEV_HTTP_PORT: '8300' }]) {
    const fixed = Object.freeze({ ...saved, ERP_CUSTOMER_KEY: 'demo' })
    const launch = resolveRuntimeLaunchEnvironment(fixed, 'http://127.0.0.1:8356', ports)
    assert.equal(launch.DEV_HTTP_PORT, '8356')
    assert.equal(launch.ERP_CUSTOMER_KEY, 'demo')
    assert.equal(fixed.DEV_HTTP_PORT, saved.DEV_HTTP_PORT)
    assert.throws(
      () => resolveRuntimeLaunchEnvironment(fixed, 'http://127.0.0.1:8300', ports),
      /与当前开发端口不一致/u
    )
  }
})

test('workspace migration check executes the Make target and preserves failure diagnostics', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'migration-workspace-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(path.join(root, 'server'))
  const makefile = path.join(root, 'server/Makefile')
  const runtime = createDevDatabaseMigrationRuntime(
    root,
    'http://127.0.0.1:8300'
  )
  writeFileSync(makefile, 'migrate_check:\n\t@echo current-worktree-contract\n')
  await runtime.workspaceCheck()
  writeFileSync(
    makefile,
    'migrate_check:\n\t@echo broken-current-worktree-contract >&2\n\t@exit 2\n'
  )
  await assert.rejects(
    runtime.workspaceCheck(),
    (error) =>
      error.code === 'migration_workspace_check_failed' &&
      /broken-current-worktree-contract/u.test(error.diagnostic)
  )
})

test('migration commands return output and preserve failure diagnostics', async () => {
  assert.deepEqual(
    await executeCommand(process.execPath, ['-e', 'console.log("ready")']),
    {
      stdout: 'ready\n',
      stderr: '',
    }
  )
  await assert.rejects(
    executeCommand(process.execPath, [
      '-e',
      'console.error("failed-check"); process.exit(7)',
    ]),
    (error) => error.exitCode === 7 && /failed-check/u.test(error.diagnostic)
  )
})

test('a cancelled command cannot start a subprocess', async (t) => {
  const root = createRoot(t)
  const marker = path.join(root, 'unexpected-command.txt')
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    executeCommand(
      process.execPath,
      [
        '-e',
        `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'started')`,
      ],
      { signal: controller.signal }
    ),
    { name: 'AbortError' }
  )
  assert.equal(existsSync(marker), false)
})

test('migration timeout kills an owned child tree before reporting failure', async (t) => {
  const root = createRoot(t)
  const pidFile = path.join(root, 'child.pid')
  const unrelated = spawn(
    process.execPath,
    ['-e', 'setInterval(() => {}, 1000)'],
    { stdio: 'ignore' }
  )
  t.after(() => unrelated.kill('SIGKILL'))
  // Use an already available shell so interpreter startup cannot consume the
  // short command deadline before the owned child tree has been created.
  const script = `
    trap '' TERM
    sleep 60 &
    printf '%s' "$!" > "$1"
    wait
  `
  const started = Date.now()
  await assert.rejects(
    executeCommand(
      '/bin/sh',
      ['-c', script, 'migration-timeout-fixture', pidFile],
      { timeout: 500, killGraceMs: 100 }
    ),
    (error) => error.code === 'migration_command_timeout'
  )
  assert(Date.now() - started < 5000)
  const pid = Number(readFileSync(pidFile, 'utf8'))
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      assert.equal(error.code, 'ESRCH')
      assert.doesNotThrow(() => process.kill(unrelated.pid, 0))
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  t.after(() => {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {}
  })
  assert.fail('owned child survived command timeout')
})

test('backup progress accepts only fixed stages and handles chunk boundaries', () => {
  const messages = []
  const report = createBackupProgressReporter((message) =>
    messages.push(message)
  )
  report('[backup-restore-rehearsal] starting restore cont')
  report('ainer\n[backup-restore-rehearsal] output=/tmp/private\n')
  report(
    '[backup-restore-rehearsal] restoring dump into isolated container\r\n'
  )
  report('postgres://user:secret@host/db\n')
  assert.deepEqual(messages, [
    '正在启动隔离恢复环境',
    '正在将备份恢复到隔离数据库',
  ])
})

test('database migration runtime handles spawn failure without crashing the workbench', async () => {
  const child = new EventEmitter()
  child.exitCode = null
  await assert.rejects(
    waitForRuntime('http://127.0.0.1:8300', child, 100, {
      read: async () => {
        child.emit('error', new Error('spawn make ENOENT'))
        return { available: false }
      },
      intervalMs: 1,
    }),
    /启动命令不可用/u
  )
  assert.equal(child.listenerCount('error'), 0)
})

test('database migration runtime rejects old healthy responses when the new process has exited', async () => {
  const child = new EventEmitter()
  child.exitCode = 1
  await assert.rejects(
    waitForRuntime('http://127.0.0.1:8300', child, 100, {
      read: async () => ({ available: true }),
      intervalMs: 1,
    }),
    /启动进程已退出/u
  )
})

test('database migration runtime stops waiting when backend health cannot be proved', async () => {
  const child = new EventEmitter()
  child.exitCode = null
  await assert.rejects(
    waitForRuntime('http://127.0.0.1:8300', child, 5, {
      read: async () => ({ available: false }),
      intervalMs: 1,
    }),
    /启动超时/u
  )
})

test('startup progress explains changing health/ready states and reports bounded wait time', async () => {
  const child = new EventEmitter()
  child.exitCode = null
  const messages = []
  let elapsed = 0
  const snapshots = [
    {
      available: false,
      health: { status: 'unavailable' },
      ready: { status: 'unavailable' },
    },
    {
      available: false,
      health: { status: 'passed', httpCode: 200 },
      ready: { status: 'failed', httpCode: 503 },
    },
    {
      available: false,
      health: { status: 'passed', httpCode: 200 },
      ready: { status: 'failed', httpCode: 503 },
    },
    {
      available: true,
      health: { status: 'passed', httpCode: 200 },
      ready: { status: 'passed', httpCode: 200 },
    },
  ]
  await waitForRuntime('http://127.0.0.1:8300', child, 90_000, {
    read: async () => {
      elapsed += 1000
      return snapshots.shift()
    },
    clock: () => elapsed,
    intervalMs: 1,
    onProgress: (message) => messages.push(message),
  })
  assert.equal(messages.length, 3)
  assert.match(messages[0], /health=尚未连接 ready=尚未连接.*1.0 秒.*90 秒/u)
  assert.match(messages[1], /health=通过 ready=HTTP 503/u)
  assert.match(messages[2], /health \/ ready 均通过.*4.0 秒/u)
  assert.equal(child.listenerCount('error'), 0)
})

test('startup failures preserve exit status and redact readable diagnostics without showing SQL debug arguments', async (t) => {
  const root = createRoot(t)
  const file = path.join(root, 'failure.log')
  writeFileSync(
    file,
    `${JSON.stringify({ level: 'DEBUG', args: 'private-query-value', query: 'sql' })}\n${JSON.stringify({ level: 'ERROR', msg: 'database unavailable', error: 'postgres://app:private-password@localhost/db' })}\npanic: failed database initialization\n`
  )
  const diagnostic = readRuntimeStartupDiagnostic(file)
  assert.match(diagnostic, /database unavailable/u)
  assert.match(diagnostic, /panic: failed database initialization/u)
  assert(!diagnostic.includes('private-password'))
  assert(!diagnostic.includes('private-query-value'))
  writeFileSync(
    file,
    JSON.stringify({ level: 'DEBUG', args: 'private-query-value'.repeat(2000) })
  )
  assert.equal(
    readRuntimeStartupDiagnostic(file),
    '',
    'a truncated SQL record must not be printed as plain-text error diagnostics'
  )
  const child = new EventEmitter()
  child.exitCode = 7
  await assert.rejects(
    waitForRuntime('http://127.0.0.1:8300', child, 100, {
      read: async () => ({ available: true }),
    }),
    /退出码=7/u
  )
})

const BACKUP_ID = 'br-yoyoosun-20260729T080000+0800'

test('database migration backup binds the narrow shared-dev source policy', () => {
  const args = buildSharedDevBackupRehearsalArgs(
    '019ff53e-e92a-7822-876b-d5702198b7e0'
  )
  assert.equal(SHARED_DEV_BACKUP_SOURCE_POLICY, 'shared-dev-dedicated-backup')
  assert.deepEqual(args.slice(1, 5), [
    '--environment',
    'shared-dev',
    '--source-policy',
    'shared-dev-dedicated-backup',
  ])
  assert.deepEqual(args.slice(-4), [
    '--backup-purpose',
    'pre-migration',
    '--out',
    'output/dev-workbench/database-migration-backups',
  ])
})

test('database migration backup arguments are accepted by the real rehearsal script', () => {
  const result = spawnSync(
    'bash',
    buildSharedDevBackupRehearsalArgs('11111111-1111-4111-8111-111111111111'),
    {
      cwd: path.resolve(import.meta.dirname, '../..'),
      encoding: 'utf8',
      timeout: 5000,
      env: { ...process.env, SOURCE_POSTGRES_DSN: '' },
    }
  )
  assert.equal(result.error, undefined)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /请通过 SOURCE_POSTGRES_DSN 提供源库 DSN/u)
  assert.doesNotMatch(result.stderr, /不支持的参数|缺少命令/u)
})

test('database migration source identity follows the centralized dev server paths', () => {
  assert(
    DEV_DATABASE_MIGRATION_SOURCE_FILES.includes(
      'scripts/local-migration-workflow.mjs'
    )
  )
  assert(
    DEV_DATABASE_MIGRATION_SOURCE_FILES.includes(
      'web/dev-server/devDatabaseMigrationPlugin.mjs'
    )
  )
  assert(
    DEV_DATABASE_MIGRATION_SOURCE_FILES.includes(
      'web/dev-server/devDatabaseMigrationRuntime.mjs'
    )
  )
  assert(
    DEV_DATABASE_MIGRATION_SOURCE_FILES.includes(
      'web/dev-server/devServerSecurity.mjs'
    )
  )
  assert.equal(
    DEV_DATABASE_MIGRATION_SOURCE_FILES.some((file) =>
      /^web\/dev(?:DatabaseMigration|ServerSecurity)/u.test(file)
    ),
    false
  )
})

function createRoot(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'plush-migration-runtime-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('migration identity ignores independent Vite edits but binds backend, configuration and recovery inputs', async (t) => {
  const root = createRoot(t)
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), content, { mode: 0o600 })
  }
  for (const file of DEV_DATABASE_MIGRATION_SOURCE_FILES) write(file, 'fixture')
  const migration =
    'server/internal/data/model/migrate/20261001000000_fixture.sql'
  const audit = 'scripts/qa/fixture-preflight.sql'
  write(migration, `-- preflight: ${audit}\nSELECT 1;\n`)
  const boundFiles = [
    'server/internal/data/model/schema/fixture.go',
    'server/internal/biz/fixture.go',
    'server/.env',
    'config/dev-ports.local.env',
    'scripts/local-runtime-rehearsal.mjs',
    'scripts/local-runtime-build-inputs.mjs',
    'scripts/local-database-roles.mjs',
    'web/dev-server/devDatabaseMigrationPlugin.mjs',
    audit,
  ]
  for (const file of boundFiles) write(file, 'FIXTURE=original\n')
  const ports = 'DEV_HTTP_PORT=8356\nDEV_STYLE_PORT=6175\nDEV_AUX_PORT_START=15200\n'
  write('config/dev-ports.env', 'DEV_PROJECT_ID=fixture\n' + ports)
  write('config/dev-ports.local.env', ports)
  const gitOptions = {
    cwd: root,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  }
  execFileSync('git', ['init', '--quiet'], gitOptions)
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.test',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'fixture',
    ],
    gitOptions
  )
  const initial = await readMigrationSourceIdentity(root)
  for (const file of [
    'web/src/dev-workbench/pages/data-preparation/DataPreparationReport.jsx',
    'web/dev-server/devDataPreparationPlugin.mjs',
    'web/src/erp/pages/fixture.jsx',
    'scripts/qa/unrelated-pressure.test.mjs',
  ]) {
    write(file, 'independent change')
    assert.equal(
      (await readMigrationSourceIdentity(root)).fingerprint,
      initial.fingerprint,
      file
    )
  }
  for (const file of [...boundFiles, migration]) {
    const original = readFileSync(path.join(root, file), 'utf8')
    write(file, original + '\n# changed\n')
    assert.notEqual(
      (await readMigrationSourceIdentity(root)).fingerprint,
      initial.fingerprint,
      file
    )
    write(file, original)
  }
  write(
    'server/internal/data/model/migrate/20261002000000_fixture.sql',
    'SELECT 2;'
  )
  assert.notEqual(
    (await readMigrationSourceIdentity(root)).fingerprint,
    initial.fingerprint
  )
})

test('database migration runtime reports the completed audit once even when the plan dry-run fails', async (t) => {
  const root = createRoot(t)
  mkdirSync(path.join(root, 'server'))
  writeFileSync(path.join(root, 'server/Makefile'), 'migrate_plan:\n\t@node plan.mjs\n')
  writeFileSync(
    path.join(root, 'server/plan.mjs'),
    `
    if (process.env.MIGRATE_TARGET_CONFIRM !== 'target-proof') process.exit(3);
    process.stdout.write('[migration] data_audit=');
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.stdout.write('passed writes=0\\n');
    console.error('[migration-summary] error_code=migration_plan_failed');
    process.exit(1);
  `
  )
  const runtime = createDevDatabaseMigrationRuntime(
    root,
    'http://127.0.0.1:8300'
  )
  const passed = []
  await assert.rejects(
    runtime.plan('target-proof', () => passed.push('data audit passed')),
    (error) => /error_code=migration_plan_failed/u.test(error.diagnostic)
  )
  assert.deepEqual(passed, ['data audit passed'])
})

test('database migration runtime verifies the exact ignored backup file', async (t) => {
  const root = createRoot(t)
  const directory = path.join(
    root,
    'output',
    'dev-workbench',
    'database-migration-backups',
    BACKUP_ID
  )
  mkdirSync(directory, { recursive: true })
  const content = Buffer.from('fixed-backup-content')
  writeFileSync(path.join(directory, 'database.dump'), content)
  const runtime = createDevDatabaseMigrationRuntime(
    root,
    'http://127.0.0.1:8300'
  )
  const backup = {
    id: BACKUP_ID,
    sizeBytes: content.length,
    sha256: createHash('sha256').update(content).digest('hex'),
    restoreVerified: true,
  }
  assert.equal(
    await runtime.verifyBackup(backup),
    false,
    'a dump alone does not prove the candidate runtime'
  )
  const bundle = fixtureBundle(root)
  const objects = path.join(directory, 'attachments')
  mkdirSync(objects)
  writeFileSync(
    path.join(objects, 'manifest.json'),
    '{"fixture":"paired objects"}'
  )
  writeFileSync(path.join(objects, 'object'), 'immutable object')
  const proven = {
    ...backup,
    bundleId: bundle.id,
    migrationAfter: bundle.migrationVersion,
    candidate: {
      artifactHash: bundle.artifactHash,
      populatedRestore: true,
      health: true,
      ready: true,
      business: true,
      migrationVersion: bundle.migrationVersion,
      attachmentsRestored: true,
      attachmentBackupSHA256: hashRuntimeBackup(objects),
    },
  }
  assert.equal(await runtime.verifyBackup(proven), true)
  writeFileSync(path.join(objects, 'object'), 'changed object')
  assert.equal(await runtime.verifyBackup(proven), false)
  assert.equal(
    await runtime.verifyBackup({ ...backup, sha256: '0'.repeat(64) }),
    false
  )
})

test('database migration runtime rejects a backup symlink', async (t) => {
  const root = createRoot(t)
  const directory = path.join(
    root,
    'output',
    'dev-workbench',
    'database-migration-backups',
    BACKUP_ID
  )
  mkdirSync(directory, { recursive: true })
  const target = path.join(root, 'outside.dump')
  writeFileSync(target, 'outside')
  symlinkSync(target, path.join(directory, 'database.dump'))
  const runtime = createDevDatabaseMigrationRuntime(
    root,
    'http://127.0.0.1:8300'
  )
  assert.equal(
    await runtime.verifyBackup({
      id: BACKUP_ID,
      sizeBytes: 7,
      sha256: createHash('sha256').update('outside').digest('hex'),
      restoreVerified: true,
    }),
    false
  )
})

test('database migration runtime redacts DSN, confirmations, and local paths', () => {
  const redacted = redactDatabaseMigrationDiagnostic(
    'postgres://user:secret@192.168.0.133:5432/plush_erp ' +
      'APPLY_DEV_MIGRATIONS:abc123 /Users/example/private.log'
  )
  assert.doesNotMatch(redacted, /secret|abc123|\/Users\//u)
  assert.match(redacted, /postgres:\/\/<redacted>@/u)
  assert.match(redacted, /<confirmation-redacted>/u)
  assert.match(redacted, /<local-path>/u)
})

test('database migration runtime accepts platform-neutral compatible tooling', async () => {
  const calls = []
  const readiness = await readDatabaseMigrationToolReadiness({
    env: {},
    execFile: async (command, args) => {
      calls.push([command, ...args])
      if (command === 'docker') return { stdout: '28.0.0\n', stderr: '' }
      if (command === 'atlas') {
        return { stdout: 'atlas version v1.3.0\n', stderr: '' }
      }
      if (
        path.basename(command) === 'pg_dump' ||
        path.basename(command) === 'psql'
      ) {
        return {
          stdout: `${path.basename(command)} (PostgreSQL) 18.6\n`,
          stderr: '',
        }
      }
      assert.equal(command, 'bash')
      return { stdout: '', stderr: '' }
    },
  })

  assert.equal(readiness.status, 'ready')
  assert.equal(
    readiness.checks.every((check) => check.status === 'passed'),
    true
  )
  assert.deepEqual(
    calls.map(([command]) => path.basename(command)),
    ['docker', 'atlas', 'pg_dump', 'psql', 'bash']
  )
})

test('database migration runtime requires every supporting command before preparation', async (t) => {
  for (const [missing, lockCommand] of [
    ['go', 'lockf'],
    ['lockf', 'lockf'],
    ['jq', 'lockf'],
    [null, 'lockf'],
    [null, 'flock'],
  ]) {
    const root = createRoot(t)
    const bin = path.join(root, 'bin')
    mkdirSync(bin)
    for (const command of [
      'go',
      lockCommand,
      'curl',
      'sha256sum',
      'wc',
      'awk',
      'date',
      'jq',
    ]) {
      if (command !== missing) {
        symlinkSync(process.execPath, path.join(bin, command))
      }
    }
    const readiness = await readDatabaseMigrationToolReadiness({
      env: {},
      execFile: async (command, args) => {
        if (command === 'docker') return { stdout: '29.0.0', stderr: '' }
        if (command === 'atlas') {
          return { stdout: 'atlas version v1.3.0', stderr: '' }
        }
        if (
          path.basename(command) === 'pg_dump' ||
          path.basename(command) === 'psql'
        ) {
          return { stdout: 'PostgreSQL) 18.6', stderr: '' }
        }
        assert.equal(command, 'bash')
        return {
          stdout: execFileSync(
            'bash',
            ['-c', `PATH="$MIGRATION_TEST_PATH"\n${args[1]}`],
            {
              env: { ...process.env, MIGRATION_TEST_PATH: bin },
              encoding: 'utf8',
            }
          ),
          stderr: '',
        }
      },
    })
    const check = readiness.checks.find(
      (item) => item.key === 'supporting_commands'
    )
    assert.equal(check.status, missing ? 'blocked' : 'passed', String(missing))
    assert.equal(
      readiness.status,
      missing ? 'blocked' : 'ready',
      String(missing)
    )
  }
})

test('database migration runtime identifies an unavailable container daemon without naming one desktop product', async () => {
  const readiness = await readDatabaseMigrationToolReadiness({
    env: {},
    execFile: async (command) => {
      if (command === 'docker') throw new Error('daemon unavailable')
      if (command === 'atlas') return { stdout: 'atlas version v1.3.0\n' }
      if (
        path.basename(command) === 'pg_dump' ||
        path.basename(command) === 'psql'
      ) {
        return { stdout: `${path.basename(command)} (PostgreSQL) 18.6\n` }
      }
      return { stdout: '' }
    },
  })

  assert.equal(readiness.status, 'blocked')
  const container = readiness.checks.find(
    (check) => check.key === 'container_runtime'
  )
  assert.equal(container.status, 'blocked')
  assert.match(container.message, /Docker-compatible/u)
  assert.match(
    container.message,
    /Docker Engine.*Docker Desktop.*Colima.*Rancher.*OrbStack.*Podman/u
  )
})
