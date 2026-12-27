import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { attachDevLogFile, createDevLogFile, createDevLogView, devLogTone } from './devLogFile.mjs'
import { observeService, presentWebLogs, showLogs } from '../../scripts/local-web-inspect.mjs'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plush-dev-log-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('frontend stdout and stderr remain visible and are collected without terminal controls', async (t) => {
  const root = fixture(t)
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  let out = ''
  let err = ''
  stdout.on('data', (chunk) => { out += chunk }); stderr.on('data', (chunk) => { err += chunk })
  const child = spawn(process.execPath, ['-e', 'console.log("\u001b[32mready\u001b[0m");console.error("render failed")'], { stdio: ['ignore', 'pipe', 'pipe'] })
  const log = attachDevLogFile(child, root, 5175, { stdout, stderr })
  await once(child, 'close')
  assert.match(out, /ready/u); assert.match(err, /render failed/u)
  const content = fs.readFileSync(log.file, 'utf8')
  assert.match(content, /ready/u); assert.match(content, /render failed/u)
  assert.ok(!content.includes('\u001b'))
  assert.equal(fs.statSync(log.file).mode % 0o1000, 0o600)
  assert.equal(stdout.writableEnded, false); assert.equal(stderr.writableEnded, false)
})

test('frontend log rotation bounds current and retained files and survives restart', (t) => {
  const root = fixture(t)
  const log = createDevLogFile(root, 5175, { maxBytes: 8 })
  for (const line of ['one\n', 'two\n', 'three\n', 'four\n', 'five\n', 'six\n', 'seven\n']) log.write(line)
  log.close()
  const files = fs.readdirSync(path.dirname(log.file))
  assert.equal(files.length, 3)
  for (const file of files) assert.ok(fs.statSync(path.join(path.dirname(log.file), file)).size <= 8)
  const restarted = createDevLogFile(root, 5175, { maxBytes: 8 })
  restarted.write('tail\n'); restarted.close()
  assert.equal(fs.readFileSync(log.file, 'utf8'), 'tail\n')
})

test('file failures warn once and do not interrupt log producers or follow symlinks', (t) => {
  const root = fixture(t)
  const directory = path.join(root, 'output/dev-workbench/web-logs')
  fs.mkdirSync(directory, { recursive: true })
  const protectedFile = path.join(root, 'protected'); fs.writeFileSync(protectedFile, 'keep')
  fs.symlinkSync(protectedFile, path.join(directory, 'vite-5175.log'))
  let warnings = 0
  const log = createDevLogFile(root, 5175, { warn: () => { warnings++ } })
  log.write('ignored'); log.write('again'); log.close()
  assert.equal(warnings, 1); assert.equal(fs.readFileSync(protectedFile, 'utf8'), 'keep')
})

test('前端日志跨块脱敏并按流高亮，普通文件保留无色尾行', async (t) => {
  const root = fixture(t)
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  let out = ''
  let err = ''
  stdout.on('data', (chunk) => { out += chunk })
  stderr.on('data', (chunk) => { err += chunk })
  const child = spawn(process.execPath, ['-e', `
    process.stdout.write('postgres://user:split')
    process.stderr.write('\\x1b[3')
    setTimeout(() => {
      process.stdout.write('secret@localhost/db\\n')
      process.stderr.write('1mERROR: failure\\x1b[0m')
    }, 15)
  `], { stdio: ['ignore', 'pipe', 'pipe'] })
  const log = attachDevLogFile(child, root, 5175, { stdout, stderr })
  await once(child, 'close')
  assert.match(out, /<redacted>@localhost/u)
  assert.match(err, /ERROR: failure/u)
  const file = fs.readFileSync(log.file, 'utf8')
  assert.match(file, /ERROR: failure/u)
  const combined = [out, err, file].join('\n')
  assert.doesNotMatch(combined, /secret|split/u)
  assert.ok(!combined.includes('\u001b'))
})

test('ERP 和控制台仅回放本次诊断、接续轮转，Ctrl+C 仅退出查看', async (t) => {
  const project = fs.realpathSync(fixture(t))
  for (const workbench of [false, true]) {
    const port = workbench ? 15202 : 15200
    const signals = new EventEmitter()
    const log = createDevLogFile(project, port)
    log.write(Array.from({ length: 60 }, (_, i) => `history-${i}\n`).join(''))
    log.write('Error: obsolete failure\n')
    log.write(`[Vite] 启动端口 ${port}，PID=${process.pid}\n`)
    log.write('[stderr]       at JSXParserMixin.parse (node_modules/parser.js)\n')
    log.write('VITE v6.4.3 ready in 103 ms\nError: current failure\n    at old.jsx:2\n')
    log.close()
    const events = []
    const view = presentWebLogs({ port, pid: process.pid, workbench, project }, {
      env: {},
      tty: true,
      signals,
      write: (line, { tone }) => events.push({ line, tone }),
    })
    try {
      const history = events.filter(({ line }) => line.startsWith('history-'))
      assert.equal(history.length, 0)
      assert.deepEqual(events.slice(0, 2), [
        { line: 'Error: current failure', tone: 'error' },
        { line: '    at old.jsx:2', tone: 'info' },
      ])
      assert.equal(events.length, 3)
      assert.match(events[2].line, /正在跟随端口/u)
      assert.equal(signals.listenerCount('SIGINT'), 1)
      // Coalesce a final error and rotation before the directory callback fires.
      fs.appendFileSync(log.file, '[vite] Internal server error: render failed\n    at page.jsx:12\n')
      fs.renameSync(log.file, `${log.file}.1`)
      fs.writeFileSync(log.file, 'warning: module reloaded\nready in 82 ms\n')
      for (let i = 0; i < 100 && !events.some(({ line }) => line.includes('82 ms')); i++) await delay(20)
      assert.deepEqual(events.slice(-4), [
        { line: '[vite] Internal server error: render failed', tone: 'error' },
        { line: '    at page.jsx:12', tone: 'info' },
        { line: 'warning: module reloaded', tone: 'warning' },
        { line: 'ready in 82 ms', tone: 'success' },
      ])
      assert.equal(events.filter(({ line }) => line.includes('render failed')).length, 1)
    } finally {
      signals.emit('SIGINT')
      await view
    }
    assert.match(events.at(-1).line, /已退出日志查看.*未停止服务/u)
    assert.deepEqual(signals.eventNames(), [])
  }
})

test('非交互启动、CI 伪终端和 Codex 复用都立即返回，提示对应端口查看命令', async () => {
  for (const [tty, env] of [[false, {}], [true, { CI: 'true' }], [true, { CODEX_THREAD_ID: 'fixture' }], [true, { CODEX_CI: '1' }]]) {
    const lines = []
    await presentWebLogs({ port: 15274, pid: 23, workbench: true, project: '/absent' }, {
      tty, env, write: (line) => lines.push(line),
    })
    assert.equal(lines.length, 1)
    assert.match(lines[0], /logs:workbench --port 15274/u)
  }
  assert.equal(devLogTone('TypeError: cannot read property'), 'error')
  assert.equal(devLogTone('[vite] Could not Fast Refresh'), 'warning')
})

test('静默停服给出提示，换进程只确认同应用和工作区的监听者', async () => {
  const output = []
  const current = { port: 15200, pid: 943, workbench: false }
  const options = {
    alive: () => false,
    read: async () => ({ kind: 'plush-web-dev', pid: 944 }),
    inspect: async () => [{ owned: true, pid: 944 }],
    write: (line) => output.push(line),
  }
  assert.equal(await observeService(current, {
    ...options,
    alive: () => true,
    read: async () => ({ kind: 'plush-web-dev', pid: 943 }),
  }), 943)
  await assert.rejects(observeService(current, {
    ...options,
    alive: () => true,
    read: async () => ({ kind: 'plush-web-dev', pid: 943, logFailed: true }),
  }), /日志写入中断/u)
  assert.equal(output.length, 0)
  assert.equal(await observeService(current, { ...options, read: async () => null }), null)
  assert.match(output[0], /943 已退出/u)
  const stopped = { ...current, pid: null }
  for (const listener of [{ owned: false, pid: 944 }, { owned: true, pid: 945 }]) {
    assert.equal(await observeService(stopped, { ...options, inspect: async () => [listener] }), null)
  }
  assert.equal(await observeService({ ...stopped, workbench: true }, options), null)
  assert.equal(output.length, 1)
  assert.equal(await observeService(stopped, options), 944)
  assert.match(output[1], /接续.*944/u)
})

test('首次回放跨轮转文件补齐最近 50 行，保留原错误流并移除控制符', async (t) => {
  const project = fs.realpathSync(fixture(t))
  const log = createDevLogFile(project, 15202)
  log.write(Array.from({ length: 60 }, (_, i) => `row-${i}\n`).join(''))
  log.close()
  fs.renameSync(log.file, `${log.file}.1`)
  fs.writeFileSync(log.file, '[stderr] module unavailable\n[stderr] Error: failure\n')
  const output = []
  await showLogs({ port: 15202, once: true }, {
    project,
    write: (line, options) => output.push([line, options.tone, options.stream === process.stderr]),
  })
  assert.equal(output.length, 51)
  assert.equal(output[1][0], 'row-12')
  assert.deepEqual(output.slice(-2), [['module unavailable', 'warning', true], ['Error: failure', 'error', true]])
})

test('异常轮转只报告一次且不触碰异常文件', (t) => {
  const root = fixture(t)
  let warnings = 0
  const log = createDevLogFile(root, 15274, { maxBytes: 8, warn: () => { warnings += 1 } })
  log.write('before\n')
  fs.mkdirSync(`${log.file}.1`)
  log.write('after\n')
  log.write('more\n')
  log.close()
  assert.equal(warnings, 1)
  assert.equal(fs.readFileSync(log.file, 'utf8'), 'before\n')
  assert.ok(fs.lstatSync(`${log.file}.1`).isDirectory())
})

test('长期打开的 Vite 文件追加报错时即时送达，轮转后的新文件继续实时显示', async (t) => {
  const project = fs.realpathSync(fixture(t))
  const writer = createDevLogFile(project, 15200, { maxBytes: 32 })
  const abort = new AbortController()
  const lines = []
  writer.write('before\n')
  const viewer = showLogs({ port: 15200 }, { project, signal: abort.signal, write: (text) => lines.push(text) })
  try {
    for (const line of ['Error: open fd', 'rotated file', 'Error: new fd']) {
      await delay(100)
      writer.write(`${line}\n`)
      for (let i = 0; i < 100 && !lines.includes(line); i++) await delay(20)
      assert.equal(lines.at(-1), line)
    }
    assert.deepEqual(lines.slice(1), ['before', 'Error: open fd', 'rotated file', 'Error: new fd'])
  } finally {
    abort.abort()
    await viewer
    writer.close()
  }
})

test('Vite 日常更新只记录数量，终端合并警告但逐次保留诊断、错误流和堆栈', async (t) => {
  const root = fixture(t)
  const noise = '3:29:48 PM [vite] (client) hmr update /src/tailwind.css, /src/a.jsx'
  const reload = '[vite] page reload scripts/style-l1/diagramNativeFixtures.mjs'
  const warning = '3:28:29 PM [vite] (client) hmr invalidate /src/DiagramConnections.jsx Could not Fast Refresh ("nextDiagramWire" export is incompatible). Learn more at https://example.invalid'
  const records = [noise, reload, warning, warning, '[vite] Internal server error: missing', '    at main.jsx:17']
  for (const full of [false, true]) {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() })
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    let out = ''
    let err = ''
    stdout.on('data', (value) => { out += value })
    stderr.on('data', (value) => { err += value })
    const log = attachDevLogFile(child, root, full ? 15202 : 15200, { stdout, stderr, full })
    child.stdout.end(`${records.join('\n')}\n`)
    child.stderr.end(`${noise}\n`)
    await Promise.all([once(child.stdout, 'end'), once(child.stderr, 'end')])
    child.emit('close')
    const file = fs.readFileSync(log.file, 'utf8')
    assert.equal(out.includes(noise), full)
    assert.equal(file.includes(reload), full)
    assert.equal(file.split(noise).length - 1, full ? 2 : 1)
    assert.equal(out.split('nextDiagramWire').length - 1, full ? 2 : 1)
    assert.equal(out.includes('Learn more'), full)
    const saved = file.trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(saved.filter((entry) => entry.event === 'vite.refresh_failed').length, 2)
    assert.equal(saved.find((entry) => entry.event === 'vite.hmr').count, 2)
    assert.equal(saved.find((entry) => entry.event === 'vite.reload').level, 'DEBUG')
    assert.equal(saved.filter((entry) => entry.stream === 'stderr').length, 1)
    assert.ok(file.includes('Could not Fast Refresh'))
    assert.ok(err.includes(noise))
    assert.match(out, /Internal server error: missing\n {4}at main\.jsx:17/u)
  }
})

test('相同模块与导出的刷新失败一分钟只显示一次，其他诊断和显式详情不合并', () => {
  let time = 0
  const visible = createDevLogView({ now: () => time })
  const warning = '[vite] (client) hmr invalidate /src/Test.jsx Could not Fast Refresh ("name" export is incompatible)'
  assert.match(visible(warning), /热更新警告.*Test.jsx.*name/u)
  assert.equal(visible(warning), null)
  assert.match(visible(warning.replace('"name"', '"other"')), /other/u)
  time = 60_000
  assert.match(visible(warning), /热更新警告/u)
  for (const text of ['failed to apply hmr update', '[vite] hmr update failed', '[vite] page reload failed', '[vite] (client) Internal server error: page reload', '  at App.jsx:32']) {
    assert.equal(visible(text), text)
  }
  assert.equal(createDevLogView({ full: true })(warning), warning)
})

test('主动查历史可按需看完整路径，自动查看无法确认当前启动时跳过历史', async (t) => {
  const project = fs.realpathSync(fixture(t))
  const port = 15202
  const file = createDevLogFile(project, port)
  const noise = '[vite] (client) hmr update /src/a.jsx'
  file.write(`${noise}\nError: belongs to previous service\n`)
  file.close()
  for (const options of [{}, { full: true }, { pid: 321 }]) {
    const lines = []
    await showLogs({ port, once: true, ...options }, { project, write: (line) => lines.push(line) })
    assert.equal(lines.includes(noise), Boolean(options.full))
    assert.equal(lines.includes('Error: belongs to previous service'), !options.pid)
  }
})

test('自动回放按故障分组，Vite 的代码片段和插件字段不挤掉错误标题', async (t) => {
  const project = fs.realpathSync(fixture(t))
  const log = createDevLogFile(project, 15200)
  log.write('[Vite] 启动端口 15200，PID=123\n')
  for (const line of ['[vite] Internal server error: bad syntax', '> 129 | bad', '      | ^', '  Plugin: react',
    '  File: /src/entry.jsx', '    at parse (node_modules/parser.js)', 'warning: another issue']) {
    log.write(`[stderr] ${line}\n`)
  }
  log.close()
  const lines = []
  await showLogs({ port: 15200, once: true, pid: 123 }, { project, write: (line) => lines.push(line) })
  assert.deepEqual(lines, ['[vite] Internal server error: bad syntax', '  File: /src/entry.jsx', 'warning: another issue'])
})

test('Vite 超长中文记录跨文件仍能逐行解析并无损还原', (t) => {
  const root = fixture(t)
  const log = createDevLogFile(root, 15200, { maxBytes: 2048 })
  const msg = '错误🙂'.repeat(230)
  log.record({ level: 'ERROR', msg, stream: 'stderr', event: 'vite.output', pid: 222, port: 15200 })
  log.close()
  const files = ['.2', '.1', ''].map((suffix) => `${log.file}${suffix}`).filter((file) => fs.existsSync(file))
  const records = files.flatMap((file) => {
    assert.ok(fs.statSync(file).size <= 2048)
    return fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  })
  assert.ok(files.length >= 2)
  assert.equal(records.map((entry) => entry.msg).join(''), msg)
  assert.equal(records.at(-1).last, true)
  assert.equal(records.at(-1).part, records.length)
})

test('旧文件半行与新启动分开，终端隐藏技术字段，机器仍能关联相同诊断', async (t) => {
  const project = fs.realpathSync(fixture(t))
  const port = 15202
  const old = createDevLogFile(project, port)
  old.write('previous interruption')
  old.close()
  const child = Object.assign(new EventEmitter(), { pid: 701, stdout: new PassThrough(), stderr: new PassThrough() })
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const log = attachDevLogFile(child, project, port, { stdout, stderr, source: 'workbench' })
  log.record('vite.start', 'INFO', 'launcher', '[Vite] 启动端口 15202，PID=701')
  const detail = {
    level: 'ERROR',
    message: '构建失败',
    request_id: 'request-701',
    'trace.id': 'trace-technical',
    headers: { Cookie: 'private-cookie' },
    body: { email: 'private-data' },
  }
  child.stdout.end(`  \x1b[31m${JSON.stringify(detail)}\x1b[0m\n`)
  child.stderr.end('    at worker (/path/node_modules/driver/index.js:12)\n')
  await Promise.all([once(child.stdout, 'end'), once(child.stderr, 'end')])
  child.emit('close')
  const raw = fs.readFileSync(log.file, 'utf8')
  assert.doesNotMatch(raw, /private-|\\u001b/u)
  const [start, problem, frame] = raw.trim().split('\n').slice(1).map((line) => JSON.parse(line))
  assert.equal(start.pid, 701)
  assert.equal(problem.request_id, 'request-701')
  assert.equal(problem['trace.id'], 'trace-technical')
  assert.equal(problem.source, 'workbench')
  assert.equal(problem.level, 'ERROR')
  assert.ok(Number.isFinite(Date.parse(problem.ts)))
  assert.match(frame.msg, /node_modules/u)
  for (const full of [false, true]) {
    const output = []
    await showLogs({ port, full, once: true }, { project, write: (text) => output.push(text) })
    const content = output.join('\n')
    assert.match(content, /构建失败/u)
    assert.equal(content.includes('trace-technical'), full)
    assert.equal(content.includes('node_modules'), full)
    assert.doesNotMatch(content, /private-/u)
  }
  assert.equal(fs.readFileSync(log.file, 'utf8'), raw)
})

test('连续追加在写入器不关闭时完整送达，文件与目录通知不重复输出', async (t) => {
  const project = fs.realpathSync(fixture(t))
  const port = 15200
  const writer = createDevLogFile(project, port)
  const controller = new AbortController()
  const output = []
  const viewer = showLogs({ port }, {
    project,
    signal: controller.signal,
    write: (text) => { if (text.startsWith('burst-')) output.push(text) },
  })
  try {
    const records = Array.from({ length: 192 }, (_, i) => `burst-${i}`)
    for (const msg of records) {
      writer.record({ port, msg, level: 'INFO', event: 'vite.output', stream: 'stdout' })
    }
    for (let i = 0; i < 100 && output.length < records.length; i++) await delay(20)
    await delay(120)
    assert.deepEqual(output, records)
  } finally {
    controller.abort()
    await viewer
    writer.close()
  }
})
