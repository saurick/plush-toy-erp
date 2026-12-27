import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeTerminalMessage } from '../../scripts/terminal-log.mjs'
import { presentWebLogs } from '../../scripts/local-web-inspect.mjs'
import { loadDevPorts } from '../../scripts/dev-ports.mjs'
import { normalizeAPIOrigin } from '../../scripts/local-runtime-preflight-core.mjs'
import {
  prepareWebInstance, stopWebInstance, verifyWebEntry, webInstanceSignature, WORKBENCH_VITE_CONFIG,
} from './devWebInstance.mjs'
import { resolveERPHMRClientPort, resolveWorkbenchDevPort } from './localPort.mjs'
import { resolveDevGitlabCredential, runManagedVite, webLaunchSettings } from './startWebDev.mjs'

export function parseWorkbenchArgs(args, ports, env = process.env) {
  let port = env.PORT
  let action = 'start'
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--') continue
    if (arg === '--port' || arg.startsWith('--port=')) {
      port = arg === '--port' ? args[++i] : arg.slice(7)
      if (!/^\d+$/u.test(port)) throw new Error('控制台端口必须是整数')
    } else if (['--stop', '--restart'].includes(arg) && action === 'start') {
      action = arg.slice(2)
    } else throw new Error('控制台使用 --port 指定端口，--stop 与 --restart 只能选一个')
  }
  const selected = resolveWorkbenchDevPort(ports, port)
  if (selected === ports.web) throw new Error(`端口 ${selected} 已保留给 ERP 前端`)
  return { port: selected, action }
}

async function main() {
  const webRoot = path.resolve(import.meta.dirname, '..')
  const projectRoot = path.dirname(webRoot)
  const ports = loadDevPorts(projectRoot)
  const { port, action } = parseWorkbenchArgs(process.argv.slice(2), ports)
  if (action === 'stop') {
    await stopWebInstance(port, webRoot, { workbench: true })
    writeTerminalMessage(`[start-workbench] 控制台端口 ${port} 已释放，未停止专用库`, { tone: 'success' })
    return
  }
  resolveERPHMRClientPort(process.env.ERP_VITE_HMR_CLIENT_PORT, port)
  const apiOrigin = normalizeAPIOrigin(process.env.API_ORIGIN || `http://127.0.0.1:${ports.http}`)
  const signature = webInstanceSignature({
    projectRoot,
    apiOrigin,
    frontendOnly: true,
    viteArgs: [WORKBENCH_VITE_CONFIG],
    launchSettings: webLaunchSettings(projectRoot),
  })
  const target = { port, projectRoot, signature, workbench: true }
  const gitlabCredential = await resolveDevGitlabCredential()
  const instance = await prepareWebInstance({
    ...target,
    restart: action === 'restart',
    replaceStale: true,
    restartCommand: 'pnpm restart:workbench',
  })
  if (instance.reused) {
    const { url } = await verifyWebEntry({ ...target, pid: instance.pid, signal: AbortSignal.timeout(5000) })
    writeTerminalMessage(`[start-workbench] 已复用控制台 ${url}，PID=${instance.pid}`, { tone: 'success' })
    return presentWebLogs({ port, pid: instance.pid, workbench: true, project: projectRoot })
  }
  writeTerminalMessage(`[start-workbench] 独立控制台 http://127.0.0.1:${port}/__dev`)
  process.exitCode = await runManagedVite(
    [],
    { apiOrigin, frontendOnly: true },
    gitlabCredential,
    { ...process.env, ERP_VITE_PORT: String(port), ERP_DEV_START_SIGNATURE: signature },
    { configFile: WORKBENCH_VITE_CONFIG },
  )
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    writeTerminalMessage(`[start-workbench] ${error.message}`, { tone: 'error', stream: process.stderr })
    process.exitCode = 1
  })
}
