#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { loadDevPorts, validateDevAuxPort } from './dev-ports.mjs'
import { bindLogViewer, terminalColorEnabled, writeTerminalMessage } from './terminal-log.mjs'
import { createDevLogView, parseViteRecord, viteRecordTone } from '../web/scripts/devLogFile.mjs'
import { inspectWebListeners, readWebInstance, verifyWebEntry } from '../web/scripts/devWebInstance.mjs'
import { isCodexDevSession, resolveWorkbenchDevPort } from '../web/scripts/localPort.mjs'

const root = path.resolve(import.meta.dirname, '..')

export function parseSiteCommand([site, action, ...args], ports) {
  if (!['erp', 'workbench'].includes(site) || !['status', 'logs'].includes(action))
    throw new Error('请选择 ERP 或 Workbench 的 status / logs 命令。')
  const workbench = site === 'workbench'
  const reserved = resolveWorkbenchDevPort(ports)
  let port = workbench ? reserved : ports.web
  let lines = 50
  let once = false
  let full = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--') continue
    if (arg === '--log-full' && action === 'logs') { full = true; continue }
    if (arg === '--once' && action === 'logs') { once = true; continue }
    const parsed = /^--(port|lines)(?:=(\d+))?$/u.exec(arg)
    if (!parsed || (parsed[1] === 'lines' && action !== 'logs')) throw new Error('参数无效，请查看 pnpm run help。')
    const value = parsed[2] ?? args[++i]
    if (!/^\d+$/u.test(value)) throw new Error('端口和行数必须使用整数。')
    if (parsed[1] === 'port') port = validateDevAuxPort(ports, value)
    else lines = Number(value)
  }
  if (port === (workbench ? ports.web : reserved)) throw new Error('端口已保留给另一个应用。')
  if (lines < 1 || lines > 1000) throw new Error('日志行数范围为 1 到 1000。')
  return { workbench, action, port, lines, once, full }
}

export async function checkSite({ workbench, port }, {
  inspect = inspectWebListeners, read = readWebInstance, verify = verifyWebEntry,
} = {}) {
  const listeners = await inspect(port, path.join(root, 'web'))
  if (!listeners.length) throw new Error(`端口 ${port} 未监听。`)
  if (listeners.length !== 1 || !listeners[0].owned) throw new Error(`端口 ${port} 的进程归属无法确认。`)
  const instance = await read(port)
  if (instance?.kind !== (workbench ? 'plush-workbench-dev' : 'plush-web-dev') ||
      instance.pid !== listeners[0].pid || !instance.signature)
    throw new Error(`端口 ${port} 的实例身份不一致。`)
  const entry = await verify({ port, workbench, pid: instance.pid, signature: instance.signature, signal: AbortSignal.timeout(5000) })
  if (entry.recovery) throw new Error(`端口 ${port} 处于恢复模式，业务尚未开放。`)
  return { url: entry.url, pid: instance.pid }
}

// Reopen by the fixed Vite log path after rotation. Never follow a substituted
// symlink, and limit the initial historical read even for a very long line.
export function readLogChunk(file, { lines = 50, cursor, limit = 1024 * 1024, minimum = 0 } = {}) {
  if (fs.realpathSync(file) !== file) throw new Error('日志路径包含链接，已停止读取。')
  const fd = fs.openSync(file, fs.constants.O_RDONLY + fs.constants.O_NOFOLLOW + fs.constants.O_NONBLOCK)
  try {
    const { dev, ino, size } = fs.fstatSync(fd)
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.dev !== dev || stat.ino !== ino || stat.nlink !== 1) throw new Error('日志文件身份已变化。')
    if (!Number.isSafeInteger(minimum) || minimum < 0 || minimum > size) throw new Error('日志起始位置与文件不符。')
    const offset = cursor?.dev === dev && cursor.ino === ino && cursor.offset <= size ? Math.max(minimum, cursor.offset) : minimum
    const start = Math.max(offset, size - limit)
    const bytes = Buffer.alloc(size - start)
    const length = fs.readSync(fd, bytes, 0, bytes.length, start)
    const complete = bytes.lastIndexOf(10, length - 1) + 1
    const records = bytes.toString('utf8', 0, complete).split('\n').slice(0, -1)
    if (start > offset) records.shift()
    return {
      records: cursor ? records : records.slice(-lines),
      cursor: { dev, ino, offset: start + complete },
      truncated: start > offset,
      bytes: length,
    }
  } finally {
    fs.closeSync(fd)
  }
}

export function recentLogs(file, lines) {
  const current = readLogChunk(file, { lines })
  let remaining = 1024 * 1024 - current.bytes
  for (const suffix of ['.1', '.2']) {
    const count = lines - current.records.length
    if (count <= 0 || remaining <= 0) break
    try {
      const older = readLogChunk(file + suffix, { lines: count, limit: remaining })
      current.records = older.records.concat(current.records)
      remaining -= older.bytes
      current.truncated ||= older.truncated
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      break
    }
  }
  return current
}

function sameFile(left, right) {
  return left.dev === right.dev && left.ino === right.ino
}

// A directory notification can coalesce the last write and both renames.
// Finish the matching file before switching to the new one.
function rotatedTail(file, cursor) {
  const previous = []
  for (const suffix of ['.1', '.2']) {
    let chunk
    try { chunk = readLogChunk(file + suffix, { cursor }) }
    catch (error) { if (error.code === 'ENOENT') break; throw error }
    previous.unshift(chunk)
    if (sameFile(cursor, chunk.cursor)) return previous
  }
  return []
}

// Automatic attachment may share a log with many previous processes. Only
// replay diagnostics inside a proven current run. Explicit log queries can
// still read older history even when no process is running.
function currentDiagnostics(records, port, pid) {
  const start = records.findLastIndex(line => (line.startsWith('[Vite] 启动端口 ') ||
    line.includes('"vite.start"')) && parseViteRecord(line).event === 'vite.start')
  if (start === -1) return []
  const boundary = parseViteRecord(records[start])
  if (boundary.port !== Number(port) || boundary.pid !== pid) return []
  const groups = []
  for (const record of records.slice(Math.max(start + 1, records.length - 50)).map(parseViteRecord)) {
    if ((record.pid && record.pid !== pid) || record.level === 'DEBUG') continue
    const stderr = record.stream === 'stderr'
    const line = record.msg
    // A bounded replay can start halfway through a parser stack. Do not
    // present orphan frames as a new failure. Live stacks are never clipped.
    if (/^\s*(?:at\s|(?:>\s*)?\d+\s*\||\||\^|Plugin:|File:)/u.test(line)) {
      const last = groups.at(-1)
      if (last && last.length === 1 && /^\s*(?:at\s|File:)/u.test(line) && !line.includes('node_modules/')) {
        last.push(record)
      }
    } else if (line.trim() && (stderr || ['WARN', 'ERROR', 'FATAL'].includes(record.level))) {
      groups.push([record])
    }
  }
  return groups.slice(-3).flat()
}

export async function showLogs({ port, lines = 50, once, pid, full = false }, { project = root, write = writeTerminalMessage, signal } = {}) {
  const dir = path.join(project, 'output/dev-workbench/web-logs')
  const name = `vite-${port}.log`
  const file = path.join(dir, name)
  let cursor
  const visible = createDevLogView({ full })
  function display(chunk) {
    if (chunk.truncated && !pid) write('[日志] 只读取最近 1 MiB 内的完整行。', { tone: 'warning' })
    const entries = !cursor && pid ? currentDiagnostics(chunk.records, port, pid) : chunk.records.map(parseViteRecord)
    for (const record of entries) {
      if (!full && record.level === 'DEBUG') continue
      const stderr = record.stream === 'stderr'
      const text = visible(record.msg, stderr)
      if (text === null) continue
      if (pid && !stderr && /^(?:\s*$|\s*➜\s+(?:Local|Network):|\s*VITE v[\d.]+\s+ready in )/u.test(text)) continue
      const tone = viteRecordTone(record.level, text, stderr)
      write(text, { tone, stream: stderr ? process.stderr : process.stdout })
    }
  }
  function update() {
    const chunk = cursor ? readLogChunk(file, { cursor }) : recentLogs(file, pid ? Infinity : lines)
    if (cursor && !sameFile(cursor, chunk.cursor)) {
      const previous = rotatedTail(file, cursor)
      if (!previous.length) write('[日志] 原文件已替换，未找到上一段日志，正在跟随新文件', { tone: 'warning' })
      for (const tail of previous) display(tail)
    }
    display(chunk)
    cursor = chunk.cursor
  }
  if (!pid) write(`[日志] ${name}${once ? '' : '，按 Ctrl+C 退出查看，服务继续运行'}`, { tone: 'detail' })
  if (once) return update()
  if (signal?.aborted) return
  if (fs.realpathSync(dir) !== dir) throw new Error('日志目录包含链接。')
  // On macOS a directory watcher may delay an append until close. Listen
  // to the open file for writes and its directory for replacement/rotation.
  await new Promise((resolve, reject) => {
    let activeFile
    let missing
    let drain
    const directory = fs.watch(dir, { signal }, (_event, filename) => {
      if (!filename || filename === name) changed()
    })
    // The OS can merge several writes into one notification while the reader
    // is handling it. Drain any trailing complete records once the burst ends.
    function changed() {
      clearTimeout(drain)
      drain = setTimeout(refresh, 80)
      refresh()
    }
    function fail(error) {
      reject(error)
      directory.close()
    }
    function refresh(retry = false) {
      if (signal?.aborted) return
      try {
        update()
        if (!activeFile || !sameFile(activeFile, cursor)) {
          activeFile?.watcher.close()
          const watcher = fs.watch(file, changed)
          watcher.once('error', fail)
          activeFile = { ...cursor, watcher }
          update()
        }
        clearTimeout(missing)
        missing = undefined
      } catch (error) {
        // The writer renames the previous file before it opens the next.
        if (error.code !== 'ENOENT' || retry || !cursor) return fail(error)
        missing ??= setTimeout(() => refresh(true), 1000)
      }
    }
    directory.once('error', fail)
    directory.once('close', () => {
      clearTimeout(drain)
      clearTimeout(missing)
      activeFile?.watcher.close()
      resolve()
    })
    // 订阅刚建立时文件系统可能合并第一批追加事件。和后续写入一样，补读一次完整尾行。
    changed()
    if (pid && activeFile) write(`[日志] 正在跟随端口 ${port}，PID=${pid}。按 Ctrl+C 仅退出查看`, { tone: 'detail' })
  })
}

async function main() {
  const opts = parseSiteCommand(process.argv.slice(2), loadDevPorts(root))
  if (opts.action === 'status') {
    const { url, pid } = await checkSite(opts)
    writeTerminalMessage(`[${opts.workbench ? '控制台' : 'ERP'}] 页面入口已就绪 ${url}，PID=${pid}`, { tone: 'success' })
    return
  }
  await viewLogs(opts)
}

async function viewLogs(opts, { project = root, write = writeTerminalMessage, signals = process } = {}) {
  const stop = new AbortController()
  const abort = () => stop.abort()
  const release = bindLogViewer(abort, { signals })
  let checking = false
  let monitorError
  let pid = opts.pid
  const monitor = pid && setInterval(async () => {
    if (checking) return
    checking = true
    try {
      pid = await observeService({ ...opts, pid }, { project, write, signal: stop.signal })
    } catch (error) {
      monitorError = error
      stop.abort()
    } finally { checking = false }
  }, 3000)
  try {
    await showLogs(opts, { project, signal: stop.signal, write })
    if (monitorError) throw monitorError
  } finally {
    clearInterval(monitor)
    stop.abort()
    release()
  }
}

export async function observeService({ port, pid, workbench }, {
  project = root, write = writeTerminalMessage, signal,
  alive = (id) => { try { process.kill(id, 0); return true } catch { return false } },
  read = readWebInstance, inspect = inspectWebListeners,
} = {}) {
  const label = workbench ? '控制台' : 'ERP'
  const running = pid && alive(pid)
  if (pid && !running) write(`[${label}] PID=${pid} 已退出，继续等待端口 ${port} 的下一次启动`, { tone: 'warning' })
  const instance = await read(port, signal)
  const expected = workbench ? 'plush-workbench-dev' : 'plush-web-dev'
  if (signal?.aborted || instance?.kind !== expected) return running ? pid : null
  if (instance.logFailed) throw Object.assign(new Error('Vite 日志写入中断'), { code: '写入中断，请检查磁盘和目录权限后重启该服务' })
  if (running && instance.pid === pid) return pid
  const listeners = await inspect(port, path.join(project, 'web')).catch(() => [])
  if (signal?.aborted || listeners.length !== 1 || !listeners[0].owned || listeners[0].pid !== instance.pid) return null
  write(`[${label}] 已接续端口 ${port} 的日志，PID=${instance.pid}`, { tone: 'success' })
  return instance.pid
}

export async function presentWebLogs({ port, pid, workbench = false, project = root }, {
  env = process.env, tty = process.stdout.isTTY, write = writeTerminalMessage, signals = process,
} = {}) {
  const command = `pnpm run ${workbench ? 'logs:workbench' : 'logs'} --port ${port}`
  if (!tty || env.CI || isCodexDevSession(env)) {
    write(`[日志] 在 web 目录执行 ${command} 查看实时输出`, { tone: 'detail' })
    return
  }
  const label = workbench ? '控制台' : 'ERP'
  if (signals === process && terminalColorEnabled({ env }))
    process.stdout.write(`\u001b]0;${path.basename(project)} · ${label} 日志\u0007`)
  try {
    await viewLogs({ port, pid, workbench }, { project, write, signals })
    write(`[${label}] 已退出日志查看，未停止服务`, { tone: 'muted' })
  } catch (error) {
    throw new Error(`[${label}] 日志查看失败（${error.code || '文件不可用'}），未停止服务。可在 web 目录执行 ${command}`)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main().catch((error) => {
    const message = error.code === 'ENOENT' ? '未找到当前端口的 Vite 日志。' : error.message
    writeTerminalMessage(`[检查失败] ${message}`, { tone: 'error', stream: process.stderr })
    process.exitCode = 1
  })
}
