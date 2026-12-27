#!/usr/bin/env node
// One bounded read, no service launch, desktop viewer or separate log store.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadDevPorts } from './dev-ports.mjs'
import { parseRuntimeLogOptions, readRuntimeConsole, runtimeLogRecord } from './local-runtime-console.mjs'
import { parseSiteCommand, readLogChunk, recentLogs } from './local-web-inspect.mjs'
import { parseViteRecord } from '../web/scripts/devLogFile.mjs'

const root = path.resolve(import.meta.dirname, '..')
const levels = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']

export async function readDevLogs([source, ...argv], { project = root, ports = loadDevPorts(project) } = {}) {
  if (!['server', 'erp', 'workbench', 'workbench-db'].includes(source))
    throw new Error('请选择 server、erp、workbench 或 workbench-db')
  const web = source === 'erp' || source === 'workbench'
  const { args, logOptions } = parseRuntimeLogOptions(['--log-level=DEBUG', ...argv])
  if (logOptions.full || args.includes('--once') || (!web && args.some(arg => arg.startsWith('--port'))))
    throw new Error('本命令一次读取已保存的记录，只有前端可以指定端口')
  const { port, lines } = parseSiteCommand([web ? source : 'erp', 'logs', ...args], ports)
  let records
  if (source === 'server') {
    const runtime = readRuntimeConsole(project)
    const chunk = readLogChunk(runtime.logFile, { lines, minimum: runtime.logStartOffset ?? 0 })
    records = chunk.records.map(line => ({
      ...runtimeLogRecord(line), source, pid: runtime.pid, port: ports.http,
    }))
  } else if (web) {
    const file = path.join(project, 'output/dev-workbench/web-logs', `vite-${port}.log`)
    records = recentLogs(file, lines).records.map(parseViteRecord)
      .filter(item => (!item.source || item.source === source) && (!item.port || item.port === port))
      .map(item => ({ ...item, source, port }))
  } else {
    const { readWorkbenchLogRecords } = await import('../web/dev-server/productChangeDbCli.mjs')
    records = await readWorkbenchLogRecords(lines)
  }
  const minimum = levels.indexOf(logOptions.level)
  return records.filter(item => levels.indexOf(item.level) >= minimum &&
    (!logOptions.match || JSON.stringify(item).includes(logOptions.match)))
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const records = await readDevLogs(process.argv.slice(2))
    for (const record of records) process.stdout.write(`${JSON.stringify(record)}\n`)
  } catch (error) {
    const reason = error.code === 'ENOENT' ? '未找到对应服务的日志' : '请核对服务身份、参数与日志权限'
    process.stderr.write(`日志读取失败，${reason}。用法：node scripts/read-dev-logs.mjs server|erp|workbench|workbench-db [--lines 50] [--log-level=WARN] [--log-match=关键词]\n`)
    process.exitCode = 1
  }
}
