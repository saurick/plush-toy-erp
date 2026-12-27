import { execFile, execFileSync, spawn } from 'node:child_process'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'
import pg from 'pg'
import { promisify } from 'node:util'
import { redactLogText, writeTerminalMessage } from '../../scripts/terminal-log.mjs'
import { CHANGE_APP_ROLE, CHANGE_DATABASE, createProductChangeStore, productChangeRuntimeFile, productChangeStateDirectory } from './devProductChangeDatabase.mjs'

const directory = path.resolve(import.meta.dirname, '../../server/deploy/workbench/changes')
const state = productChangeStateDirectory()
const project = `plush-workbench-changes-${createHash('sha256').update(state).digest('hex').slice(0, 10)}`
const credentials = path.join(state, 'postgres.env')
const runtime = productChangeRuntimeFile()
const owner = 'plush_changes_owner'
const portKey = 'WORKBENCH_CHANGES_DB_PORT'
const ownerKey = 'WORKBENCH_CHANGES_OWNER_PASSWORD'
const appKey = 'WORKBENCH_CHANGES_APP_PASSWORD'
const compose = ['compose', '--project-name', project, '--env-file', credentials, '-f', path.join(directory, 'compose.yml')]
const bootOwnerQuery = 'SELECT system_identifier::text FROM pg_control_system()'

function progress(message, tone = 'info') {
  writeTerminalMessage(`[workbench-db] ${message}`, { tone })
}

export function assertManagedRuntime(file, expected, managed) {
  const entry = lstatSync(file, { throwIfNoEntry: false })
  if (!entry) {
    if (file !== managed) throw new Error('专用库运行凭据覆盖文件不存在，未执行迁移。')
    return
  }
  checkPrivate(entry)
  if (!entry.isFile() || entry.size > 4096 || readFileSync(file, 'utf8').trim() !== expected) {
    throw new Error('已有运行凭据与已登记数据库不同，未执行迁移。')
  }
}

function run(name, args, options = {}) {
  try {
    return execFileSync(name, args, {
      cwd: directory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 90_000,
      ...options,
    })?.trim()
  } catch {
    throw new Error(`${name} ${args[0]} 执行失败，请核对专用控制台数据库及工具链。`)
  }
}

function checkPrivate(stat) {
  if (stat.isSymbolicLink() || stat.mode % 0o100 !== 0) throw new Error('控制台数据库状态与凭据需要私有目录和权限。')
}

function prepareCredentials() {
  mkdirSync(state, { recursive: true, mode: 0o700 })
  checkPrivate(lstatSync(state))
  if (existsSync(credentials)) return
  const labels = ['--filter', `label=com.docker.compose.project=${project}`, '--quiet']
  if (run('docker', ['ps', '--all', ...labels]) || run('docker', ['volume', 'ls', ...labels])) {
    throw new Error('找到既有控制台数据库资源，请先找回原有的专用凭据。')
  }
  const port = Number(process.env.PLUSH_WORKBENCH_CHANGE_PORT || 15459)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('控制台数据库端口无效。')
  const values = [
    `${portKey}=${port}`,
    `${ownerKey}=${randomBytes(32).toString('hex')}`,
    `${appKey}=${randomBytes(32).toString('hex')}`,
  ]
  writeFileSync(credentials, `${values.join('\n')}\n`, { mode: 0o600, flag: 'wx' })
}

function readCredentials() {
  checkPrivate(lstatSync(credentials))
  const values = Object.fromEntries(readFileSync(credentials, 'utf8').trim().split('\n').map((line) => line.split('=')))
  const port = Number(values[portKey])
  if (!Number.isInteger(port) || port < 1024 || port > 65535 ||
      !/^[a-f\d]{64}$/u.test(values[ownerKey] || '') || !/^[a-f\d]{64}$/u.test(values[appKey] || '')) {
    throw new Error('控制台数据库专用凭据格式无效。')
  }
  return { port, ownerPassword: values[ownerKey], appPassword: values[appKey] }
}

function connection(user, password, port) {
  return `postgresql://${user}:${password}@127.0.0.1:${port}/${CHANGE_DATABASE}?sslmode=disable`
}

async function checkCluster(dsn) {
  const expected = run('docker', [...compose, 'exec', '-T', 'postgres', 'psql',
    '--no-psqlrc', '-U', owner, '-d', CHANGE_DATABASE, '-Atqc', bootOwnerQuery])
  const client = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 4000 })
  try {
    await client.connect()
    const { rows } = await client.query(bootOwnerQuery)
    if (!/^\d+$/u.test(expected) || rows[0]?.system_identifier !== expected) {
      throw new Error('连接目标与独立容器的 PostgreSQL 实例不一致。')
    }
  } finally {
    await client.end()
  }
}

export function workbenchLogTone(line, full = false) {
  if (/\b(?:ERROR|FATAL|PANIC):/u.test(line)) return 'error'
  if (/\bWARNING:/u.test(line)) return 'warning'
  // PostgreSQL also sends routine messages to stderr. Preserve unexpected
  // messages, context/statement lines and the start of recovery or shutdown.
  if (!full && /\bLOG:\s+checkpoint (?:starting: time\s*$|complete: wrote \d+ buffers?\b)/u.test(line)) return null
  return 'muted'
}

function databaseContainer() {
  const container = run('docker', [...compose, 'ps', '-q', 'postgres'])
  if (!/^[\da-f]{12,64}$/u.test(container)) throw new Error('无法定位控制台数据库容器。')
  return container
}

export function databaseLogRecord(line) {
  const dockerTime = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s+/u.exec(line)
  const text = redactLogText(line.slice(dockerTime?.[0].length || 0))
  const parsed = /^(?:\d{4}-\d\d-\d\d [\d:.]+ \S+ \[(\d+)\] )?(LOG|DEBUG\d?|INFO|NOTICE|WARNING|ERROR|FATAL|PANIC|HINT|DETAIL|CONTEXT|STATEMENT|QUERY|PARAMETERS):\s*(.*)$/u.exec(text)
  const kind = parsed?.[2]
  const level = kind === 'PANIC' || kind === 'FATAL' ? 'FATAL' : kind === 'ERROR' ? 'ERROR'
    : kind === 'WARNING' ? 'WARN' : kind?.startsWith('DEBUG') ? 'DEBUG' : 'INFO'
  // SQL, bind values and failed row contents can contain entire documents.
  const diagnostic = parsed?.[3] ?? ''
  const hidden = !kind || ['STATEMENT', 'DETAIL', 'CONTEXT', 'QUERY', 'PARAMETERS'].includes(kind)
  const msg = hidden ? '<redacted>' : diagnostic
    .replace(/\b(?:SELECT|INSERT INTO|UPDATE\s+\S+\s+SET|DELETE FROM|COPY|parameters?:)\s+.*/iu, '<redacted>')
    .replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/gu, '<redacted>')
  return { source: 'workbench-db', ts: dockerTime?.[1] ?? null, pid: parsed?.[1] ? Number(parsed[1]) : null, level, kind, msg }
}

export async function readWorkbenchLogRecords(lines) {
  const { port, ownerPassword } = readCredentials()
  await checkCluster(connection(owner, ownerPassword, port))
  const container = databaseContainer()
  const { stdout, stderr } = await promisify(execFile)('docker',
    ['logs', '--timestamps', '--tail', String(lines), container],
    { cwd: directory, timeout: 10000, maxBuffer: 1024 * 1024 })
  return [stdout, stderr].flatMap((text) => text.split('\n').filter(Boolean).map(databaseLogRecord))
    .sort((a, b) => (a.ts || '').localeCompare(b.ts || '')).slice(-lines)
}

async function followLogs(full = false) {
  const container = databaseContainer()
  progress('正在跟随控制台数据库日志，退出查看不会停库', 'muted')
  const viewer = spawn('docker', ['logs', '--follow', '--tail', '40', container], {
    cwd: directory,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const input of [viewer.stdout, viewer.stderr]) {
    createInterface({ input, crlfDelay: Infinity }).on('line', (line) => {
      const tone = workbenchLogTone(line, full)
      if (!tone) return
      const { kind, msg } = databaseLogRecord(line)
      if (msg === '<redacted>' && !full) {
        if (tone === 'error' || tone === 'warning') progress('数据库诊断含受限内容，请核对服务状态', tone)
        return
      }
      const prefix = full ? line.match(/^\d{4}-\d\d-\d\d [\d:.]+ \S+ \[\d+\] /u)?.[0] || '' : ''
      progress(`${prefix}${kind || '日志续行'}: ${msg}`, tone)
    })
  }
  let interrupted = false
  function stopViewer() {
    interrupted = true
    viewer.kill()
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  for (const signal of signals) process.once(signal, stopViewer)
  try {
    const [code] = await once(viewer, 'close').catch(() => [1])
    if (!interrupted) throw new Error(`控制台数据库日志已中断（退出码 ${code ?? '未知'}），请用 make workbench_db ARGS=status 核对数据库。`)
  } finally {
    for (const signal of signals) process.removeListener(signal, stopViewer)
  }
}

async function main(action) {
  if (!['run', 'start', 'logs', 'logs-full', 'status', 'backup'].includes(action)) throw new Error('可用命令为 run、start、logs、logs-full、status、backup。')
  const starting = action === 'start' || action === 'run'
  if (starting || action === 'status') {
    for (const key of ['PLUSH_WORKBENCH_CHANGE_STATE_DIR', 'XDG_STATE_HOME', 'PLUSH_WORKBENCH_CHANGE_DSN_FILE']) {
      if (process.env[key] && !path.isAbsolute(process.env[key])) throw new Error(`${key} 需要使用绝对路径，以便前端和数据库连接同一实例。`)
    }
  }
  if (starting) {
    prepareCredentials()
  }
  const { port, ownerPassword, appPassword } = readCredentials()
  const ownerDsn = connection(owner, ownerPassword, port)
  const appDsn = connection(CHANGE_APP_ROLE, appPassword, port)
  if (starting) {
    const managed = path.join(state, 'runtime.dsn')
    assertManagedRuntime(managed, appDsn, managed)
    if (managed !== runtime) assertManagedRuntime(runtime, appDsn, managed)
    progress(`[启动] 启动或复用控制台专用库，端口 ${port}，等待就绪（最多 45 秒）`)
    run('docker', [...compose, 'up', '-d', '--wait', '--wait-timeout', '45'])
  }
  await checkCluster(ownerDsn)
  if (action === 'logs' || action === 'logs-full') {
    await followLogs(action === 'logs-full')
    return
  }
  const env = { ...process.env, PLUSH_WORKBENCH_CHANGES_MIGRATION_URL: ownerDsn }

  if (action === 'backup') {
    const backups = path.join(state, 'backups')
    mkdirSync(backups, { mode: 0o700, recursive: true })
    checkPrivate(lstatSync(backups))
    const file = path.join(backups, `changes-${new Date().toISOString().replace(/:/gu, '-')}.pgdump`)
    const fd = openSync(file, 'wx', 0o600)
    try {
      run('docker', [...compose, 'exec', '-T', 'postgres', 'pg_dump',
        '-U', owner, '-d', CHANGE_DATABASE, '-Fc'], { stdio: ['ignore', fd, 'pipe'] })
    } catch (error) {
      closeSync(fd)
      unlinkSync(file)
      throw error
    }
    closeSync(fd)
    console.log(file)
    return
  }

  if (starting) {
    run('atlas', ['migrate', 'validate', '--dir', 'file://migrations'])
    const applied = run('atlas', ['migrate', 'apply', '--env', 'changes'], { env })
    if (applied.trim() !== 'No migration files to execute') writeTerminalMessage(applied)
    if (!existsSync(runtime)) writeFileSync(runtime, `${appDsn}\n`, { mode: 0o600, flag: 'wx' })
  }
  const status = run('atlas', ['migrate', 'status', '--env', 'changes'], { env })
  if (!starting || !/^Migration Status: OK$/mu.test(status) || !/Pending Files:\s+0$/mu.test(status)) {
    writeTerminalMessage(status)
  }
  assertManagedRuntime(runtime, appDsn, path.join(state, 'runtime.dsn'))
  const store = createProductChangeStore()
  try {
    await store.checkIdentity()
  } catch {
    throw new Error('专用库应用账号或台账身份检查未通过，请核对运行凭据与迁移状态。')
  } finally {
    await store.close()
  }
  progress(`[就绪] 控制台独立数据库及应用账号已核对，端口 ${port}。`, 'success')
  if (action === 'run' && process.stdout.isTTY) await followLogs()
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    await main(process.argv[2])
  } catch (error) {
    writeTerminalMessage(`[workbench-db] [失败] ${error.message}`, { tone: 'error', stream: process.stderr })
    process.exitCode = 1
  }
}
