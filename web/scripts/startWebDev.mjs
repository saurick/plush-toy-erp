#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { constants as fsConstants } from 'node:fs'
import { open } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import { loadEnv } from 'vite'
import { productChangeRuntimeFile, productChangeStateDirectory } from '../dev-server/devProductChangeDatabase.mjs'

import { isDevPortAvailable, loadDevPorts, validateDevAuxPort } from '../../scripts/dev-ports.mjs'
import {
  LOCAL_RUNTIME_RECOVERY_MODE,
  LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS,
  LocalRuntimePreflightError,
  isLoopbackAPIOrigin,
  isRecoverableWebRuntimePreflightError,
  normalizeAPIOrigin,
  runWebRuntimePreflight,
} from '../../scripts/local-runtime-preflight.mjs'
import {
  executeCommand,
  redactDatabaseMigrationDiagnostic,
} from '../dev-server/devDatabaseMigrationRuntime.mjs'
import { launchDevBrowser, resolveDevBrowserLaunchEnv } from './openDevBrowser.js'
import { DEV_DATABASE_MIGRATION_RECOVERY_ROUTE } from '../src/dev-workbench/config/devRuntimeRecovery.mjs'
import {
  isCodexDevSession,
  resolveERPHMRClientPort,
  resolveWorkbenchDevPort,
  selectWebDevPort,
} from './localPort.mjs'
import { prepareWebInstance, stopWebInstance, verifyWebEntry, webInstanceSignature, WORKBENCH_VITE_CONFIG } from './devWebInstance.mjs'
import { writeTerminalMessage } from '../../scripts/terminal-log.mjs'
import { resolveDevCustomerKey } from '../dev-server/devCustomerConfigPlugin.mjs'
import { checkDevCustomerPackage, printCustomerDevPlan } from './devCustomerEntry.mjs'
import { rotateWebOutputs } from '../../scripts/qa/output-rotation.mjs'
import { launchVite } from './devViteService.mjs'
import { presentWebLogs, showLogs } from '../../scripts/local-web-inspect.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..', '..')
const devPorts = loadDevPorts(repoRoot)
const execFileAsync = promisify(execFile)

export const DEV_GITLAB_KEYCHAIN = Object.freeze({
  account: os.userInfo().username,
  service: 'plush-toy-erp.gitlab-read-api',
})

function normalizeGitlabToken(value) {
  const token = String(value || '').trim()
  if (!token) return ''
  if (token.length > 512 || /[\r\n]/u.test(token)) {
    throw new Error('GitLab 只读凭据格式无效')
  }
  return token
}

async function readGitlabTokenFromKeychain() {
  const { stdout } = await execFileAsync(
    'security',
    [
      'find-generic-password',
      '-w',
      '-s',
      DEV_GITLAB_KEYCHAIN.service,
      '-a',
      DEV_GITLAB_KEYCHAIN.account,
    ],
    { encoding: 'utf8', maxBuffer: 1024, timeout: 5000 }
  )
  return stdout
}

export function devGitlabCredentialFilePath() {
  return path.join(
    os.homedir(),
    '.config',
    'plush-toy-erp',
    'dev-gitlab-read-token'
  )
}

export async function readGitlabTokenFromFile({
  filePath = devGitlabCredentialFilePath(),
  ownerId = os.userInfo().uid,
} = {}) {
  if (!path.isAbsolute(filePath)) {
    throw new Error('GitLab 只读凭据文件必须使用受控绝对路径')
  }
  let handle
  try {
    handle = await open(filePath, fsConstants.O_RDONLY + fsConstants.O_NOFOLLOW)
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw new Error('GitLab 只读凭据文件无法安全读取')
  }
  try {
    const info = await handle.stat()
    if (
      !info.isFile() ||
      info.uid !== ownerId ||
      ![0o400, 0o600].includes(info.mode % 0o1000) ||
      info.size > 1024
    ) {
      throw new Error('GitLab 只读凭据文件必须仅由当前服务用户读取')
    }
    return await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
}

export async function resolveDevGitlabCredential({
  env = process.env,
  platform = process.platform,
  readKeychain = readGitlabTokenFromKeychain,
  readCredentialFile = readGitlabTokenFromFile,
} = {}) {
  const inherited = normalizeGitlabToken(env.PLUSH_GITLAB_READ_TOKEN)
  if (inherited) return { source: 'environment', token: inherited }
  if (platform === 'linux') {
    const token = normalizeGitlabToken(
      await readCredentialFile({
        filePath:
          env.PLUSH_GITLAB_READ_TOKEN_FILE || devGitlabCredentialFilePath(),
      })
    )
    return token ? { source: 'file', token } : { source: 'missing', token: '' }
  }
  if (platform !== 'darwin') return { source: 'missing', token: '' }
  try {
    const token = normalizeGitlabToken(await readKeychain())
    return token
      ? { source: 'keychain', token }
      : { source: 'missing', token: '' }
  } catch (error) {
    if (error?.message === 'GitLab 只读凭据格式无效') throw error
    return { source: 'missing', token: '' }
  }
}

export function parseStartWebDevArgs(argv, env = process.env) {
  const viteArgs = []
  let frontendOnly = false
  let isolated = isCodexDevSession(env)
  let printPlan = false
  let port = env.ERP_VITE_PORT || env.PORT || ''
  let apiOrigin = env.API_ORIGIN || `http://127.0.0.1:${devPorts.http}`
  let customer = ''
  let restart = false
  let stop = false
  // pnpm restart invokes stop, restart and start. The restart stage owns the
  // entire operation; its surrounding lifecycle stages must return immediately.
  const skipLifecycle = env.npm_command === 'restart' && ['start', 'stop'].includes(env.npm_lifecycle_event)
  if (argv.includes('--local') && argv.includes('--isolated')) {
    throw new Error('--local 与 --isolated 不能同时使用')
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const flag = arg.split('=', 1)[0]
    if (['--customer', '--api-origin', '--port'].includes(flag)) {
      const value = arg === flag ? argv[++index] : arg.slice(flag.length + 1)
      if (!value?.trim() || value.startsWith('--')) throw new Error(`${flag} requires a value`)
      if (flag === '--customer') customer = value
      if (flag === '--api-origin') apiOrigin = value
      if (flag === '--port') port = value
    } else if (arg === '--print-plan') {
      printPlan = true
    } else if (arg === '--frontend-only') {
      frontendOnly = true
    } else if (arg === '--isolated') {
      isolated = true
    } else if (arg === '--local') {
      isolated = false
    } else if (arg === '--restart') {
      restart = true
    } else if (arg === '--stop') {
      stop = true
    } else if (arg !== '--') {
      viteArgs.push(arg)
    }
  }
  if (stop && restart) throw new Error('停止和重启不能同时指定')
  if (port && !/^\d+$/u.test(port)) throw new Error('开发端口必须是整数')
  return {
    apiOrigin: stop && !printPlan ? apiOrigin : normalizeAPIOrigin(apiOrigin),
    customer: resolveDevCustomerKey(customer ? { ERP_DEV_CUSTOMER_KEY: customer } : env),
    port: port ? String(validateDevAuxPort(devPorts, port, 'ERP development port')) : '',
    printPlan,
    frontendOnly,
    isolated,
    restart,
    stop,
    skipLifecycle,
    viteArgs,
  }
}

export async function startStoppedLocalBackend(
  options,
  {
    execute = executeCommand,
    isPortAvailable = isDevPortAvailable,
    writeLine = (line, tone = 'info') =>
      writeTerminalMessage(line, { tone, stream: process.stderr }),
    env = process.env,
  } = {}
) {
  if (options.frontendOnly || options.stop) return false
  const origin = new URL(normalizeAPIOrigin(options.apiOrigin))
  if (
    origin.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost'].includes(origin.hostname) ||
    Number(origin.port) !== devPorts.http ||
    !(await isPortAvailable(devPorts.http))
  ) {
    return false
  }
  writeLine(
    '[start-web] 本地后端未运行，正在启动当前工作区后端；完成后开放电脑版和手机版'
  )
  // make writes to a pipe, so restore semantic colors only after the complete
  // line has been assembled and redacted (credentials may cross chunks).
  let pending = ''
  const forward = (line) => {
    const text = redactDatabaseMigrationDiagnostic(line.trimEnd())
    if (!text) return
    let tone = 'info'
    if (/^\[local-runtime\] started bundle=\S+ migration=\S+ health=passed ready=passed business=passed/u.test(text)) tone = 'success'
    else if (text.includes('[失败]')) tone = 'error'
    else if (/\[(?:等待|恢复|重试|提示)\]/u.test(text)) tone = 'warning'
    else if (/\[(?:耗时|异步)\]/u.test(text)) tone = 'muted'
    writeLine(text, tone)
  }
  try {
    await execute('make', ['run', 'ARGS=--source=frontend'], {
      cwd: path.join(repoRoot, 'server'),
      env: {
        ...env,
        GIT_OPTIONAL_LOCKS: '0',
        PLUSH_GITLAB_READ_TOKEN: '',
        PLUSH_GITLAB_TOKEN: '',
      },
      timeout: 600_000,
      onStdout: (chunk) => {
        const lines = (pending + chunk).split('\n')
        pending = lines.pop()
        lines.forEach(forward)
      },
    })
    if (pending) forward(pending)
  } catch (error) {
    if (pending) forward(pending)
    if (error?.diagnostic) {
      writeLine(redactDatabaseMigrationDiagnostic(error.diagnostic), 'error')
    }
    throw new LocalRuntimePreflightError(
      'local_backend_start_failed',
      '本地后端启动未完成；请在迁移恢复页检查状态，修正后重新启动'
    )
  }
  return true
}

export async function resolveWebRuntimeStartup(
  options,
  {
    preflight = runWebRuntimePreflight,
    startBackend = startStoppedLocalBackend,
    isPortAvailable = isDevPortAvailable,
    timeoutMs = LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS,
    writeLine = (line, tone = 'info') =>
      writeTerminalMessage(line, { tone, stream: process.stderr }),
  } = {}
) {
  if (options.stop) return { complete: false, apiOrigin: options.apiOrigin, recoveryMode: '', recoveryReason: '' }
  const localBackend = isLoopbackAPIOrigin(options.apiOrigin)
  const check = async () => {
    if (localBackend && !options.frontendOnly) writeLine('[start-web] 正在核对数据库和后端状态')
    const controller = new AbortController()
    let timer
    try {
      const stopped =
        localBackend &&
        !options.frontendOnly &&
        !options.stop &&
        (await isPortAvailable(devPorts.http))
      return await Promise.race([
        preflight(options, {
          signal: controller.signal,
          endpointTimeoutMs: stopped ? 1000 : undefined,
          writeLine: (line) => {
            if (!localBackend || options.frontendOnly) writeLine(line, 'warning')
          },
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new LocalRuntimePreflightError(
                'local_runtime_preflight_timeout',
                '本地运行预检超时；可在迁移恢复页重新检查数据库与后端状态'
              )
            )
            controller.abort()
          }, timeoutMs)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
  try {
    let checked
    try {
      checked = await check()
    } catch (error) {
      if (
        !options.frontendOnly &&
        !options.stop &&
        localBackend &&
        error?.code === 'local_backend_unavailable' &&
        (await startBackend(options, { writeLine }))
      ) {
        checked = await check()
      } else {
        throw error
      }
    }
    return {
      ...checked,
      recoveryMode: '',
      recoveryReason: '',
    }
  } catch (error) {
    if (options.frontendOnly || !localBackend) {
      throw error
    }
    const recoveryError = isRecoverableWebRuntimePreflightError(error)
      ? error
      : new LocalRuntimePreflightError(
          'local_runtime_preflight_failed',
          '本地运行预检未完成；请在迁移恢复页检查数据库配置、迁移状态和后端'
        )
    writeLine(
      `[start-web] ${recoveryError.message}\n[start-web] 业务入口保留原地址，显示服务不可用提示；检查并恢复服务：${DEV_DATABASE_MIGRATION_RECOVERY_ROUTE}；RPC 暂停`,
      'warning'
    )
    if (recoveryError.diagnostic) {
      writeLine(`[start-web] 预检诊断：\n${redactDatabaseMigrationDiagnostic(recoveryError.diagnostic).slice(-6000)}`, 'error')
    }
    return {
      complete: false,
      frontendOnly: false,
      apiOrigin: options.apiOrigin,
      recoveryMode: LOCAL_RUNTIME_RECOVERY_MODE,
      recoveryReason: recoveryError.code,
    }
  }
}

export function writeWebStartupSummary(
  { startup, port, customerKey = '', isolated = false, label = 'start-web', route = '/' },
  writeLine = (line, tone = 'info') => writeTerminalMessage(line, { tone })
) {
  const mode = startup.recoveryMode ? '迁移恢复' : startup.frontendOnly ? '仅前端' : '正常开发'
  writeLine(`[${label}] 模式=${mode} 客户=${customerKey || '默认配置'}${isolated ? '（临时验证）' : ''}`, startup.recoveryMode || startup.frontendOnly ? 'warning' : 'info')
  writeLine(`[${label}] 前端：http://127.0.0.1:${port}${route}`, 'detail')
  writeLine(`[${label}] 后端 API / RPC 代理：${normalizeAPIOrigin(startup.apiOrigin)}`, 'detail')
}

export function createViteChildEnvironment({
  apiOrigin,
  gitlabCredential,
  recoveryMode = '',
  recoveryReason = '',
  frontendOnly = false,
  env = process.env,
} = {}) {
  const childEnvironment = {
    ...env,
    ...resolveDevBrowserLaunchEnv(env),
    API_ORIGIN: apiOrigin,
  }
  delete childEnvironment.ERP_DEV_RECOVERY_MODE
  delete childEnvironment.ERP_DEV_RECOVERY_REASON
  delete childEnvironment.ERP_DEV_RUNTIME_CHECKS
  delete childEnvironment.PLUSH_GITLAB_READ_TOKEN
  delete childEnvironment.PLUSH_GITLAB_READ_TOKEN_FILE
  if (recoveryMode) {
    childEnvironment.ERP_DEV_RECOVERY_MODE = recoveryMode
    childEnvironment.ERP_DEV_RECOVERY_REASON = recoveryReason
  }
  if (!frontendOnly) childEnvironment.ERP_DEV_RUNTIME_CHECKS = '1'
  if (gitlabCredential.token) {
    childEnvironment.PLUSH_GITLAB_READ_TOKEN = gitlabCredential.token
  }
  return childEnvironment
}

// Include the effective launch policy, never credentials or raw DSNs.
export function webLaunchSettings(root, env = process.env, loaded = loadEnv('development', path.join(root, 'web'), '')) {
  return {
    access: loaded.PLUSH_DEV_WORKBENCH_ACCESS || 'local',
    httpsOrigin: loaded.PLUSH_DEV_HTTPS_ORIGIN || '',
    hmrHost: env.ERP_VITE_HMR_HOST || '',
    hmrPort: env.ERP_VITE_HMR_CLIENT_PORT || '',
    changeState: productChangeStateDirectory(env),
    changeConnectionFile: path.resolve(productChangeRuntimeFile(env)),
  }
}

export async function runManagedVite(
  viteArgs,
  startup,
  gitlabCredential,
  env = process.env,
  { configFile = 'vite.config.mjs', isolated = false } = {}
) {
  const childEnvironment = createViteChildEnvironment({
    ...startup,
    gitlabCredential,
    env,
  })
  const port = env.ERP_VITE_PORT || String(devPorts.web)
  const workbench = configFile === WORKBENCH_VITE_CONFIG
  const label = workbench ? 'start-workbench' : 'start-web'
  const startedAt = performance.now()
  writeTerminalMessage(`[${label}] [启动] 正在启动 Vite，等待端口 ${port} 和页面入口就绪`)
  // Headless layout checks and isolated ports are owned by their caller.
  const persistent = !isolated && (workbench || !startup.frontendOnly || Boolean(process.stdout.isTTY))
  childEnvironment.ERP_VITE_PORT = String(port)
  const child = launchVite(['--config', configFile, ...viteArgs], childEnvironment, persistent)
  const lifetime = new AbortController()
  const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(20_000)])
  let cancelled = false
  const cancel = () => {
    cancelled = true
    lifetime.abort()
    if (child.connected) child.disconnect()
  }
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'exit']
  for (const name of signals) process.on(name, cancel)
  // Closing our IPC endpoint does not guarantee a child 'close' event.
  const closed = new Promise((resolve) => {
    const done = (code, reason) => {
      lifetime.abort()
      resolve({ code, reason })
    }
    child.once('exit', done)
    child.once('error', () => { if (!child.pid) done(1) })
  })
  const slow = setTimeout(() => {
    writeTerminalMessage(`[${label}] [等待] 端口 ${port} 启动已用 10 秒，仍在核对页面`, { tone: 'warning' })
  }, 10_000)
  slow.unref()
  let pid
  let entry
  let diagnostic
  try {
    if (persistent) {
      const [started] = await once(child, 'message', { signal })
      diagnostic = started.error
      pid = started.pid
      if (!pid) throw new Error('Vite 服务未启动')
    } else {
      await once(child, 'spawn', { signal })
      pid = child.pid
    }
    entry = await verifyWebEntry({
      port, pid, signature: env.ERP_DEV_START_SIGNATURE, workbench, signal,
    })
    if (persistent) {
      // Disconnect alone may mean a crash. Wait for the verified PID to be
      // acknowledged before detaching the launcher from the service.
      const accepted = once(child, 'message', { signal })
      child.send('ready')
      const [reply] = await accepted
      diagnostic = reply.error
      if (reply.serving !== pid) throw new Error('Vite 服务未确认就绪')
      child.unref()
    }
  } catch {
    if (child.connected) child.disconnect()
    const reason = diagnostic || (cancelled ? '已取消启动' : signal.reason?.name === 'TimeoutError'
      ? '页面就绪检查超过 20 秒' : 'Vite 进程身份或页面入口未通过检查')
    const stopped = await Promise.race([closed, delay(6000, null, { ref: false })])
    const detail = stopped ? '本次启动进程已退出' : `端口 ${port} 的退出状态未确认，请核对服务状态`
    if (!stopped) child.unref()
    writeTerminalMessage(`[${label}] [失败] ${reason}，${detail}`, { tone: 'error', stream: process.stderr })
    if (persistent && !cancelled && !diagnostic) {
      await showLogs({ port, once: true, full: true }, { project: repoRoot }).catch(() =>
        writeTerminalMessage(`[${label}] 未能读取端口 ${port} 的最近日志`, { tone: 'warning' }))
    }
    return cancelled ? 130 : !stopped || diagnostic ? 2 : 1
  } finally {
    clearTimeout(slow)
    if (persistent || !entry) for (const name of signals) process.off(name, cancel)
  }

  const restricted = entry.recovery || (!workbench && startup.frontendOnly)
  const state = entry.recovery ? '恢复页已就绪' : restricted ? '仅前端已就绪' : '页面入口已就绪'
  const duration = ((performance.now() - startedAt) / 1000).toFixed(1)
  writeTerminalMessage(`[${label}] [就绪] ${state} ${entry.url}，PID=${pid}，耗时 ${duration} 秒${persistent ? '' : '。Ctrl+C 停止本次前端'}`, {
    tone: restricted ? 'warning' : 'success',
  })
  if (!entry.recovery) rotateWebOutputs(repoRoot, { port })
  if (persistent) {
    await presentWebLogs({ port, pid, workbench, project: repoRoot })
    return 0
  }
  const { code, reason } = await closed
  for (const name of signals) process.off(name, cancel)
  if (cancelled || ['SIGTERM', 'SIGINT'].includes(reason) || [143, 130].includes(code)) {
    writeTerminalMessage(`[${label}] 本次前端已停止，其他服务继续运行`, { tone: 'muted' })
    return 0
  }
  return reason ? 130 : (code ?? 1)
}

export async function stopLocalWebFrontend(port, {
  stop = stopWebInstance,
  writeLine = (line) => writeTerminalMessage(line, { tone: 'success' }),
  projectRoot = repoRoot,
} = {}) {
  await stop(port, path.join(projectRoot, 'web'))
  writeLine(`[start-web] 本工作区前端端口 ${port} 已停止或原本空闲；后端独立管理，查看状态使用 cd ../server && make dev_status`)
}

export function runERPDevVite(
  options,
  startup,
  gitlabCredential,
  { run = runManagedVite, env = process.env } = {}
) {
  return run(options.viteArgs, startup, gitlabCredential, {
    ...env,
    ERP_DEV_CUSTOMER_KEY: options.customer,
    ERP_VITE_PORT: String(options.port),
    ERP_DEV_START_SIGNATURE: options.signature,
    ...(isCodexDevSession(env) && !env.BROWSER ? { BROWSER: 'none' } : {}),
  }, { isolated: options.isolated })
}

async function main() {
  const options = parseStartWebDevArgs(process.argv.slice(2))
  if (options.skipLifecycle) return
  if ((options.restart || options.stop) && options.isolated && !options.port) {
    throw new Error('临时验证需要明确端口；本地前端使用 pnpm restart 或 pnpm stop')
  }
  const port = await selectWebDevPort({
    ports: devPorts,
    env: { ERP_VITE_PORT: options.port },
    isolated: options.isolated,
  })
  if (port === resolveWorkbenchDevPort(devPorts)) {
    throw new Error(`端口 ${port} 已保留给独立控制台`)
  }
  options.port = port
  if (options.printPlan) {
    printCustomerDevPlan(options)
    return
  }
  if (options.stop) {
    await stopLocalWebFrontend(port)
    return
  }
  resolveERPHMRClientPort(process.env.ERP_VITE_HMR_CLIENT_PORT, port)
  const { getCustomerPackageSourcePath } = await import('../../config/customers/index.mjs')
  checkDevCustomerPackage(options.customer, repoRoot, getCustomerPackageSourcePath(options.customer))
  const startup = await resolveWebRuntimeStartup(options)
  const gitlabCredential = startup.recoveryMode
    ? { source: 'missing', token: '' }
    : await resolveDevGitlabCredential()
  options.signature = webInstanceSignature({
    ...options,
    projectRoot: repoRoot,
    customerKey: options.customer,
    launchSettings: webLaunchSettings(repoRoot),
  })
  const target = {
    ...startup,
    port,
    signature: options.signature,
    projectRoot: repoRoot,
  }
  const instance = await prepareWebInstance({
    ...target,
    restart: options.restart,
    replaceStale: !options.isolated && !options.frontendOnly,
    restartCommand: port === devPorts.web ? 'pnpm restart' : `pnpm start --restart --port ${port}`,
  })
  const url = `http://127.0.0.1:${port}/erp`
  writeWebStartupSummary({ startup, port, customerKey: options.customer, isolated: options.isolated, route: '/erp' })
  const reuse = async (pid) => {
    await verifyWebEntry({ port, pid, signature: options.signature, signal: AbortSignal.timeout(5000) })
    writeTerminalMessage(
      `[start-web] 已复用本工作区前端（PID ${pid}）：${url}`,
      { tone: startup.complete ? 'success' : 'warning' }
    )
    launchDevBrowser(url)
    return presentWebLogs({ port, pid, project: repoRoot })
  }
  if (instance.reused) return reuse(instance.pid)
  if (['file', 'keychain'].includes(gitlabCredential.source)) {
    writeTerminalMessage('[start-web] GitLab 只读凭据已从受控存储加载', {
      tone: 'muted',
      stream: process.stderr,
    })
  }
  const code = await runERPDevVite(options, startup, gitlabCredential)
  // 同时启动时仅复用另一进程已启动的同配置实例，不再次停止服务。
  if (code === 1 && !options.restart) {
    try {
      const winner = await prepareWebInstance({ ...target, restart: false })
      if (winner.reused) return reuse(winner.pid)
    } catch {
      // 保留 Vite 本次启动失败的退出码与诊断。
    }
  }
  process.exitCode = code
}

const isDirectRun =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isDirectRun) {
  main().catch((error) => {
    writeTerminalMessage(`[start-web] ${error.message}`, {
      tone: 'error',
      stream: process.stderr,
    })
    process.exit(1)
  })
}
