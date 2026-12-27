import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { formatTerminalMessage, redactLogValue, writeTerminalMessage } from '../../scripts/terminal-log.mjs'

export function createDevLogFile(root, port, {
  maxBytes = 10 * 1024 * 1024,
  warn = () => process.stderr.write('[start-web] 无法写入本地前端日志，终端输出继续显示\n'),
} = {}) {
  if (!/^\d{1,5}$/u.test(String(port)) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('前端日志需要有效的监听端口')
  }
  const directory = path.join(root, 'output/dev-workbench/web-logs')
  const file = path.join(directory, `vite-${port}.log`)
  let fd
  let size = 0
  let disabled = false
  const close = () => {
    if (fd !== undefined) { fs.closeSync(fd); fd = undefined }
  }
  const fail = () => {
    disabled = true
    try { close() } catch { /* 日志故障不阻断开发服务。 */ }
    warn()
  }
  const open = () => {
    fd = fs.openSync(file, fs.constants.O_RDWR + fs.constants.O_CREAT + fs.constants.O_APPEND + fs.constants.O_NOFOLLOW + fs.constants.O_NONBLOCK, 0o600)
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('日志路径不是独立普通文件')
    size = stat.size
    // A killed writer can leave a partial final line. Isolate it before the
    // next startup record without changing any previously written bytes.
    if (size > 0 && size < maxBytes) {
      const tail = Buffer.alloc(1)
      if (fs.readSync(fd, tail, 0, 1, size - 1) !== 1) throw new Error('无法核对上次日志末尾')
      if (tail[0] !== 10) size += fs.writeSync(fd, '\n')
    }
  }
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (fs.realpathSync(directory) !== path.join(fs.realpathSync(root), 'output/dev-workbench/web-logs')) throw new Error('日志目录包含链接')
    open()
  } catch { fail() }
  function append(data) {
    if (disabled) return
    try {
      if (size + data.length > maxBytes) {
        close()
        for (const suffix of ['', '.1', '.2']) {
          const candidate = file + suffix
          if (fs.existsSync(candidate) && !fs.lstatSync(candidate).isFile()) throw new Error('日志轮转路径不是普通文件')
        }
        fs.rmSync(`${file}.2`, { force: true })
        if (fs.existsSync(`${file}.1`)) fs.renameSync(`${file}.1`, `${file}.2`)
        fs.renameSync(file, `${file}.1`)
        open()
      }
      let offset = 0
      while (offset < data.length) {
        const written = fs.writeSync(fd, data, offset, data.length - offset)
        if (!written) throw new Error('日志未写完')
        offset += written
      }
      size += data.length
    } catch { fail() }
  }
  return {
    file,
    write(chunk) {
      const bytes = Buffer.from(formatTerminalMessage(chunk))
      append(bytes.subarray(Math.max(0, bytes.length - maxBytes)))
    },
    record(entry) {
      if (disabled) return
      // Split a long message before JSON encoding. Every retained fragment
      // has a complete envelope, even when it straddles a file rotation.
      const data = Buffer.from(`${JSON.stringify(entry)}\n`)
      const limit = Math.min(128 * 1024, maxBytes)
      if (data.length <= limit) return append(data)
      const { msg, ...fields } = entry
      const room = limit - Buffer.byteLength(JSON.stringify(fields)) - 96
      if (room < 6) return fail()
      let start = 0
      let part = 0
      while (start < msg.length && !disabled) {
        let end = Math.min(msg.length, start + Math.floor(room / 6))
        if (end < msg.length && /[\uD800-\uDBFF]/u.test(msg[end - 1])) end--
        if (end === start) return fail()
        const fragment = { ...fields, msg: msg.slice(start, end), part: ++part, last: end === msg.length }
        append(Buffer.from(`${JSON.stringify(fragment)}\n`))
        start = end
      }
    },
    close() { disabled = true; close() },
  }
}

export function devLogTone(line, stderr = false) {
  if (/\b(?:error|fatal|panic|failed|failure|exception|[a-z]+error)\b|异常退出|失败/iu.test(line)) return 'error'
  if (stderr || /\bwarn(?:ing)?\b|could not fast refresh|警告/iu.test(line)) return 'warning'
  if (/\bready in\b|已就绪/iu.test(line)) return 'success'
  return 'info'
}

// Vite emits both routine updates and React refresh failures at INFO.
// Keep routine refresh counts separately from the diagnostic message.
const viteMessage = /^(?:\d{1,2}:\d{2}:\d{2}(?: [AP]M)?\s+)?\[vite\]\s+(?:\([^)]+\)\s+)?(.*)$/iu
const refreshFailure = /^hmr invalidate\s+(.+?)\s+Could not Fast Refresh(?:\s+\("([^"]+)" export is incompatible\))?/u

function updateType(message) {
  if (/^hmr update \/\S/u.test(message)) return 'vite.hmr'
  if (/^page reload (?!failed\b|error\b)\S/iu.test(message)) return 'vite.reload'
  return null
}

export function viteRecordTone(level, text, stderr) {
  if (level === 'ERROR' || level === 'FATAL') return 'error'
  if (level === 'WARN') return 'warning'
  return devLogTone(text, stderr)
}

function embeddedDiagnostic(text) {
  if (!text.trimStart().startsWith('{')) return null
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' ? value : null
  } catch { return null }
}

function logLevel(text, stderr) {
  const structured = embeddedDiagnostic(text)
  const level = String(structured?.level || '').toUpperCase()
  if (['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'].includes(level)) return level
  if (/^(?:fatal\b|panic:)/iu.test(text)) return 'FATAL'
  if (/^debug\b/iu.test(text)) return 'DEBUG'
  const tone = devLogTone(text, stderr)
  return tone === 'error' ? 'ERROR' : tone === 'warning' ? 'WARN' : 'INFO'
}

// Old text and structured records may share a file during rollout. Never
// infer an old timestamp or process id from today's clock or active process.
export function parseViteRecord(line) {
  if (line.startsWith('{')) {
    try {
      const record = JSON.parse(line)
      if (record.event?.startsWith('vite.') && typeof record.msg === 'string' &&
          ['stdout', 'stderr', 'launcher'].includes(record.stream)) return redactLogValue(record)
    } catch { /* A legacy console message can also start with a brace. */ }
  }
  const stderr = line.startsWith('[stderr] ')
  const msg = redactLogValue(stderr ? line.slice(9) : line)
  const start = /^\[Vite\] 启动端口 (\d+)，PID=(\d+)$/u.exec(msg)
  return {
    ts: null,
    level: logLevel(msg, stderr),
    event: start ? 'vite.start' : 'vite.legacy',
    pid: start ? Number(start[2]) : null,
    port: start ? Number(start[1]) : null,
    stream: stderr ? 'stderr' : 'stdout',
    msg,
  }
}

export function viteHumanText(text) {
  const detail = embeddedDiagnostic(text)
  if (detail) {
    const label = [detail.msg, detail.message, detail.error, detail.event].find((v) => typeof v === 'string' && v.trim())
    return label || '收到结构化诊断，可用 --log-full 查看详情'
  }
  if (/^\s+at\s.*(?:\/node_modules\/|node:internal\/)/u.test(text)) return null
  return text
}

export function createDevLogView({ full = false, now = Date.now } = {}) {
  const recent = new Map()
  return (text, stderr = false) => {
    if (full) return text
    if (stderr) return viteHumanText(text)
    const message = viteMessage.exec(text)?.[1] || ''
    if (updateType(message)) return null
    const issue = refreshFailure.exec(message)
    if (!issue) return viteHumanText(text)
    const [, file, name] = issue
    const key = name ? `${file}:${name}` : message
    const time = now()
    if (recent.has(key) && time - recent.get(key) < 60_000) return null
    if (recent.size >= 100) recent.delete(recent.keys().next().value)
    recent.set(key, time)
    const detail = name ? `导出 ${name} 不兼容` : message.split('Could not Fast Refresh')[1].split('Learn more')[0].trim()
    return `[热更新警告] ${file} 无法局部刷新${detail ? `，${detail}` : ''}`
  }
}

export function attachDevLogFile(child, root, port, {
  stdout = process.stdout, stderr = process.stderr, source = 'erp',
  full = process.env.DEBUG?.split(/[\s,]+/u).includes('vite:hmr'), ...options
} = {}) {
  const log = createDevLogFile(root, port, options)
  const visible = createDevLogView({ full })
  function record(event, level, stream, msg, extra = {}) {
    log.record({
      ts: new Date().toISOString(),
      source,
      port: Number(port),
      pid: child.pid ?? null,
      level,
      event,
      stream,
      msg,
      ...extra,
    })
  }
  for (const [input, stream] of [[child.stdout, stdout], [child.stderr, stderr]]) {
    const lines = createInterface({ input, crlfDelay: Infinity })
    lines.on('line', (line) => {
      const text = redactLogValue(line)
      const channel = stream === stderr ? 'stderr' : 'stdout'
      const level = logLevel(text, stream === stderr)
      const vite = viteMessage.exec(text)?.[1] || ''
      const update = channel === 'stdout' && updateType(vite)
      if (update) {
        const count = update === 'vite.hmr' ? vite.split(', ').length : 1
        record(update, 'DEBUG', channel, full ? text : update === 'vite.hmr' ? '模块已更新' : '页面已刷新', { count })
      } else {
        const event = refreshFailure.test(vite) ? 'vite.refresh_failed' : 'vite.output'
        const detail = embeddedDiagnostic(text)
        const correlation = {}
        for (const key of ['request_id', 'trace.id', 'task.id', 'code', 'outcome']) {
          if (typeof detail?.[key] === 'string' || Number.isFinite(detail?.[key])) correlation[key] = detail[key]
        }
        record(event, level, channel, text, correlation)
      }
      // Presentation never decides whether a diagnostic is retained.
      const message = visible(text, stream === stderr)
      if (message !== null && (full || level !== 'DEBUG')) {
        writeTerminalMessage(message, { stream, tone: viteRecordTone(level, message, stream === stderr) })
      }
    })
  }
  child.once('close', () => log.close())
  child.once('error', () => log.close())
  return { ...log, record }
}
