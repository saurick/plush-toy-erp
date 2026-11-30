import { execFileSync, spawn } from 'node:child_process'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import path from 'node:path'
import pg from 'pg'
import { CHANGE_APP_ROLE, CHANGE_DATABASE, productChangeStateDirectory } from './devProductChangeDatabase.mjs'

const directory = path.resolve(import.meta.dirname, '../../server/deploy/workbench/changes')
const state = productChangeStateDirectory()
const project = `plush-workbench-changes-${createHash('sha256').update(state).digest('hex').slice(0, 10)}`
const credentials = path.join(state, 'postgres.env')
const runtime = path.join(state, 'runtime.dsn')
const owner = 'plush_changes_owner'
const portKey = 'WORKBENCH_CHANGES_DB_PORT'
const ownerKey = 'WORKBENCH_CHANGES_OWNER_PASSWORD'
const appKey = 'WORKBENCH_CHANGES_APP_PASSWORD'
const compose = ['compose', '--project-name', project, '--env-file', credentials, '-f', path.join(directory, 'compose.yml')]
const bootOwnerQuery = 'SELECT system_identifier::text FROM pg_control_system()'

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
    throw new Error(`${name} ${args[0]} 执行失败，请核对专用工作台数据库及工具链。`)
  }
}

function checkPrivate(stat) {
  if (stat.isSymbolicLink() || stat.mode % 0o100 !== 0) throw new Error('工作台数据库状态与凭据需要私有目录和权限。')
}

function prepareCredentials() {
  mkdirSync(state, { recursive: true, mode: 0o700 })
  checkPrivate(lstatSync(state))
  if (existsSync(credentials)) return
  const labels = ['--filter', `label=com.docker.compose.project=${project}`, '--quiet']
  if (run('docker', ['ps', '--all', ...labels]) || run('docker', ['volume', 'ls', ...labels])) {
    throw new Error('找到既有工作台数据库资源，请先找回原有的专用凭据。')
  }
  const port = Number(process.env.PLUSH_WORKBENCH_CHANGE_PORT || 15459)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('工作台数据库端口无效。')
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
    throw new Error('工作台数据库专用凭据格式无效。')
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

async function followLogs() {
  const container = run('docker', [...compose, 'ps', '-q', 'postgres'])
  if (!/^[\da-f]{12,64}$/u.test(container)) throw new Error('无法定位工作台数据库容器。')
  console.log('正在查看工作台数据库日志。按 Ctrl+C 返回命令行，数据库继续运行。')
  const viewer = spawn('docker', ['logs', '--follow', '--tail', '40', container], {
    cwd: directory,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  let interrupted = false
  function stopViewer() {
    interrupted = true
    viewer.kill()
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  for (const signal of signals) process.once(signal, stopViewer)
  try {
    const [code] = await once(viewer, 'close').catch(() => [1])
    if (code !== 0 && !interrupted) throw new Error('工作台数据库日志读取失败。')
  } finally {
    for (const signal of signals) process.removeListener(signal, stopViewer)
  }
}

async function main(action) {
  if (!['run', 'start', 'logs', 'status', 'backup'].includes(action)) throw new Error('可用命令为 run、start、logs、status、backup。')
  const starting = action === 'start' || action === 'run'
  if (starting) {
    prepareCredentials()
    run('docker', [...compose, 'up', '-d', '--wait', '--wait-timeout', '45'])
  }
  const { port, ownerPassword, appPassword } = readCredentials()
  const ownerDsn = connection(owner, ownerPassword, port)
  await checkCluster(ownerDsn)
  if (action === 'logs') {
    await followLogs()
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
    console.log(run('atlas', ['migrate', 'apply', '--env', 'changes'], { env }))
    const appDsn = connection(CHANGE_APP_ROLE, appPassword, port)
    if (existsSync(runtime)) {
      checkPrivate(lstatSync(runtime))
      if (readFileSync(runtime, 'utf8').trim() !== appDsn) throw new Error('已有运行凭据与已登记数据库不同。')
    } else {
      writeFileSync(runtime, `${appDsn}\n`, { mode: 0o600, flag: 'wx' })
    }
  }
  console.log(run('atlas', ['migrate', 'status', '--env', 'changes'], { env }))
  console.log(`工作台独立数据库已核对，端口 ${port}。`)
  if (action === 'run' && process.stdout.isTTY) await followLogs()
}

try {
  await main(process.argv[2])
} catch (error) {
  console.error(`[workbench-changes] ${error.message}`)
  process.exitCode = 1
}
