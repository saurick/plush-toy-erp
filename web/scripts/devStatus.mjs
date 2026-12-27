import { execFile } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { loadDevPorts } from '../../scripts/dev-ports.mjs'
import { readWorkspaceRuntimeStatus, reportWorkspaceRuntimeStatus } from '../../scripts/local-runtime-control.mjs'
import { writeTerminalMessage } from '../../scripts/terminal-log.mjs'
import { resolveDevCustomerKey } from '../dev-server/devCustomerConfigPlugin.mjs'
import { resolveWorkbenchDevPort } from './localPort.mjs'
import { webLaunchSettings } from './startWebDev.mjs'
import {
  inspectWebListeners, verifyWebEntry, webInstanceSignature, WORKBENCH_VITE_CONFIG,
} from './devWebInstance.mjs'

const projectRoot = path.resolve(import.meta.dirname, '../..')

async function readSite(port, workbench, apiOrigin) {
  const listeners = await inspectWebListeners(port, path.join(projectRoot, 'web'))
  if (listeners.length !== 1 || !listeners[0].owned) throw new Error('unverified listener')
  const { pid } = listeners[0]
  const signature = webInstanceSignature({
    projectRoot,
    apiOrigin,
    frontendOnly: workbench,
    customerKey: workbench ? '' : resolveDevCustomerKey(),
    viteArgs: workbench ? [WORKBENCH_VITE_CONFIG] : [],
    launchSettings: webLaunchSettings(projectRoot),
  })
  const { url, recovery } = await verifyWebEntry({
    port, pid, signature, workbench, signal: AbortSignal.timeout(5000),
  })
  if (recovery) throw new Error('recovery')
  return `${url}，PID=${pid}`
}

// One unavailable service must not suppress the results for the others.
export async function reportServices({
  backend = () => readWorkspaceRuntimeStatus(projectRoot),
  site = readSite,
  database = () => promisify(execFile)(process.execPath, ['web/dev-server/productChangeDbCli.mjs', 'status'], {
    cwd: projectRoot,
    timeout: 15000,
  }),
  write = (line, tone) => writeTerminalMessage(line, { tone }),
} = {}) {
  const ports = loadDevPorts(projectRoot)
  const workbench = resolveWorkbenchDevPort(ports)
  const origin = process.env.API_ORIGIN || `http://127.0.0.1:${ports.http}`
  const [api, erp, consoleSite, store] = await Promise.allSettled([
    backend(), site(ports.web, false, origin), site(workbench, true, origin), database(),
  ])
  if (api.status === 'fulfilled') reportWorkspaceRuntimeStatus(api.value, write)
  else write('[后端] 无法核对，请执行 make -C server dev_status', 'error')
  const status = api.value
  let ok = status?.state === 'running' && status.database === 'passed' && status.sourceCurrent && status.buildCurrent
  for (const [result, name, port] of [[erp, 'ERP', ports.web], [consoleSite, '控制台', workbench]]) {
    if (result.status === 'fulfilled') write(`[${name}] 页面入口已就绪 ${result.value}`, 'success')
    else {
      ok = false
      write(`[${name}] 端口 ${port} 未确认正常，请检查进程归属、当前配置或恢复页`, 'warning')
    }
  }
  if (store.status === 'fulfilled') write('[控制台] 专用库与应用账号已核对', 'success')
  else write('[控制台] 专用库检查未通过，请执行 make -C server workbench_db ARGS=status', 'error')
  return Boolean(ok && store.status === 'fulfilled')
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await reportServices() ? 0 : 1
}
