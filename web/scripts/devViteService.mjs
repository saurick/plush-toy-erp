import { fork, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { attachDevLogFile } from './devLogFile.mjs'
import { WORKBENCH_VITE_CONFIG } from './devWebInstance.mjs'

const webRoot = path.resolve(import.meta.dirname, '..')
const require = createRequire(import.meta.url)

function spawnVite(args, env, service) {
  const cli = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js')
  const child = spawn(process.execPath, [
    '--import', new URL('./viteParentLifetime.mjs', import.meta.url).href, cli, ...args,
  ], {
    cwd: webRoot,
    env,
    stdio: [service ? 'ignore' : 'inherit', 'pipe', 'pipe', 'ipc'],
  })
  const log = attachDevLogFile(child, path.dirname(webRoot), env.ERP_VITE_PORT, {
    source: args[1] === WORKBENCH_VITE_CONFIG ? 'workbench' : 'erp',
    warn: service ? () => {
      if (process.connected) process.send({ error: '无法写入本地 Vite 日志，请检查目录和权限' })
      if (child.connected) child.send('plush:vite-log-failed', () => {})
    } : undefined,
  })
  if (service) {
    log.record('vite.start', 'INFO', 'launcher', `[Vite] 启动端口 ${env.ERP_VITE_PORT}，PID=${child.pid}`)
    child.once('exit', (code, signal) => {
      const state = signal === 'SIGTERM' || code === 0 || code === 143 ? '已停止' : '异常退出'
      const level = state === '已停止' ? 'INFO' : 'ERROR'
      log.record('vite.exit', level, 'launcher', `[Vite] PID=${child.pid} ${state}（${signal || code}）`, { code, signal })
    })
  }
  return child
}

// Keep the IPC lifetime guard bound to the log writer, not to a user's tab.
// Temporary validation still owns its Vite child and tears it down on exit.
export function launchVite(args, env, persistent) {
  if (!persistent) return spawnVite(args, env, false)
  return fork(import.meta.filename, args, {
    execArgv: [],
    cwd: webRoot,
    env,
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
}

function serve() {
  if (!process.connected) throw new Error('请通过项目开发入口启动 Vite')
  const child = spawnVite(process.argv.slice(2), process.env, true)
  const cancel = () => { if (child.connected) child.disconnect() }
  // An interrupted startup must not leave an unverified service behind.
  process.once('disconnect', cancel)
  process.once('message', (message) => {
    if (message !== 'ready' || !child.connected) return cancel()
    process.send({ serving: child.pid }, (error) => {
      if (error) return cancel()
      process.off('disconnect', cancel)
      if (process.connected) process.disconnect()
    })
  })
  child.once('spawn', () => {
    if (process.connected) process.send({ pid: child.pid })
    else cancel()
  })
  child.once('error', () => {
    if (process.connected) process.send({ error: '无法启动 Vite 子进程' })
  })
  child.once('exit', (code) => {
    if (process.connected) process.disconnect()
    process.exitCode = code ?? 1
  })
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) serve()
