#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process'
import { constants as fsConstants } from 'node:fs'
import { open } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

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
import { prepareWebInstance, stopWebInstance, webInstanceSignature } from './devWebInstance.mjs'
import { writeTerminalMessage } from '../../scripts/terminal-log.mjs'
import { resolveDevCustomerKey } from '../dev-server/devCustomerConfigPlugin.mjs'
import { checkDevCustomerPackage, printCustomerDevPlan } from './devCustomerEntry.mjs'
import { attachDevLogFile } from './devLogFile.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..', '..')
const devPorts = loadDevPorts(repoRoot)
const execFileAsync = promisify(execFile)
const require = createRequire(import.meta.url)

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
      onStdout: (chunk) =>
        writeLine(redactDatabaseMigrationDiagnostic(chunk).trimEnd()),
    })
  } catch (error) {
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

export function runManagedVite(
  viteArgs,
  startup,
  gitlabCredential,
  env = process.env,
  { configFile = 'vite.config.mjs' } = {}
) {
  const childEnvironment = createViteChildEnvironment({
    ...startup,
    gitlabCredential,
    env,
  })
  const viteCLI = path.join(
    path.dirname(require.resolve('vite/package.json')),
    'bin',
    'vite.js'
  )
  const child = spawn(
    process.execPath,
    [
      '--import',
      new URL('./viteParentLifetime.mjs', import.meta.url).href,
      viteCLI,
      '--config',
      configFile,
      ...viteArgs,
    ],
    {
      env: childEnvironment,
      cwd: path.join(repoRoot, 'web'),
      stdio: ['inherit', 'pipe', 'pipe', 'ipc'],
    }
  )
  const port = env.ERP_VITE_PORT || String(devPorts.web)
  attachDevLogFile(child, repoRoot, port)
  return new Promise((resolve, reject) => {
    let stoppingSignal = ''
    const handlers = new Map(
      ['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => [
        signal,
        () => {
          stoppingSignal = signal
          if (child.connected) child.disconnect()
        },
      ])
    )
    const onExit = () => {
      if (child.connected) child.disconnect()
    }
    for (const [signal, handler] of handlers) process.once(signal, handler)
    process.once('exit', onExit)
    child.once('error', reject)
    child.once('close', (code, signal) => {
      for (const [name, handler] of handlers) process.off(name, handler)
      process.off('exit', onExit)
      resolve(stoppingSignal || signal ? 130 : (code ?? 1))
    })
  })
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
  })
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
  const reuse = (pid) => {
    writeTerminalMessage(
      `[start-web] 已复用本工作区前端（PID ${pid}）：${url}`,
      { tone: startup.complete ? 'success' : 'warning' }
    )
    launchDevBrowser(url)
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
