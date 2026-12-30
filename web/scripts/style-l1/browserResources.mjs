import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { linuxProcessSnapshot, ownedProcesses } from '../../../scripts/qa/lib/node-test-process.mjs'

const run = promisify(execFile)

// 只读取进程关系、驻留内存和累计 CPU 时间，不采集命令行、环境或页面内容。
function processReader() {
  if (process.platform === 'linux') {
    const config = (key) => Number(execFileSync('getconf', [key], { timeout: 2000 }))
    const pageBytes = config('PAGESIZE')
    const ticks = config('CLK_TCK')
    if (!(pageBytes > 0 && ticks > 0)) throw new Error('无法读取系统计量单位')
    return () => linuxProcessSnapshot(pageBytes, ticks)
  }
  if (process.platform !== 'darwin') throw new Error('浏览器资源采样需要 macOS 或 Linux')
  return async () => {
    const { stdout } = await run('ps', ['-axo', 'pid=,ppid=,rss=,time=,stat=,lstart='], {
      timeout: 2000, maxBuffer: 4 * 1024 * 1024,
    })
    return stdout.trim().split('\n').map(parseMacProcess)
  }
}

export function parseMacProcess(line) {
  const [pid, ppid, rss, time, state, ...started] = line.trim().split(/\s+/u)
  const seconds = time.split(':').reduce((value, part) => value * 60 + Number(part), 0)
  return {
    pid: Number(pid),
    ppid: Number(ppid),
    rssMiB: Number(rss) / 1024,
    cpuMs: seconds * 1000,
    zombie: state.startsWith('Z'),
    started: started.join(' '),
  }
}

export function browserSample(rows, root, at, previous) {
  const tree = ownedProcesses(rows, root).filter((row) => !row.zombie)
  if (!tree.some(({ pid }) => pid === root)) throw new Error('未采集到浏览器执行进程')
  let rssMiB = 0
  let delta = 0
  const counters = new Map()
  for (const row of tree) {
    const key = `${row.pid}/${row.started ?? ''}`
    rssMiB += row.rssMiB
    counters.set(key, row.cpuMs)
    // 只累计相邻两次均在树中的进程，短命进程可能被低估。
    if (previous?.counters.has(key)) delta += Math.max(0, row.cpuMs - previous.counters.get(key))
  }
  const cpuPercent = previous ? delta * 100 / (at - previous.at) : 0
  if (!Number.isFinite(rssMiB) || !Number.isFinite(cpuPercent) || rssMiB <= 0) throw new Error('进程树样本异常')
  return { counters, at, rssMiB, cpuPercent }
}

export async function startBrowserSampling(read = processReader()) {
  let previous
  let timer
  let pending
  let stopped = false
  let failure
  const peaks = { samples: 0, peakTreeRssMiB: 0, peakTreeCpuPercent: 0 }
  async function sample() {
    try {
      previous = browserSample(await read(), process.pid, performance.now(), previous)
      peaks.samples++
      peaks.peakTreeRssMiB = Math.max(peaks.peakTreeRssMiB, Math.ceil(previous.rssMiB))
      peaks.peakTreeCpuPercent = Math.max(peaks.peakTreeCpuPercent, Math.round(previous.cpuPercent))
      if (!stopped) timer = setTimeout(() => { pending = sample() }, 1000)
    } catch (error) {
      failure = error
    }
  }
  await sample()
  if (failure) throw failure
  return async () => {
    stopped = true
    clearTimeout(timer)
    await pending
    if (failure) throw failure
    if (peaks.samples < 2) throw new Error('浏览器资源样本不足')
    return peaks
  }
}
