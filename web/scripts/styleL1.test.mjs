import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { withDeadline } from './style-l1/boundedWait.mjs'
import { browserSample, parseMacProcess, startBrowserSampling } from './style-l1/browserResources.mjs'
import {
  getStyleL1ContextOptions,
  headlessWindowArgs,
  getScenarios,
  installScenarioRpcMocks,
  resolveStyleL1BrowserName,
  resolveStyleL1OutputDirectory,
  runStyleL1Groups,
  styleFailureSummary,
} from './styleL1.mjs'

const layout = 'page-layout-boundaries'
const diagram = 'dev-diagram-geometry'
const scenarios = (names) => names.map((name) => ({ name }))

test('有界等待超时指向调用场景，脱敏摘要不公开请求内容', async () => {
  await assert.rejects(withDeadline(new Promise(() => {}), 'private-request-label', 1), (error) => {
    const summary = styleFailureSummary(error, 'main', 'calendar', 'scenario')
    assert.match(summary, /reason=等待超时 source=styleL1\.test\.mjs:\d+:\d+/u)
    assert.doesNotMatch(summary, /private-request-label|boundedWait|file:\/\//u)
    return true
  })
})

test('完整 CI 将布局和图形独立调度，业务场景按序执行，报告串行写入且保持目录顺序', async () => {
  const names = [layout, 'entry', diagram, 'print']
  const started = []
  const finished = []
  const writes = []
  let writing = false
  const gates = new Map(names.map((name) => [name, Promise.withResolvers()]))
  const done = runStyleL1Groups(scenarios(names), {
    parallel: true,
    async execute({ name }) {
      started.push(name)
      await gates.get(name).promise
      finished.push(name)
      return { gestureDriver: name }
    },
    async save(rows) {
      assert.equal(writing, false)
      writing = true
      await Promise.resolve()
      writes.push(rows.map((row) => row.name))
      writing = false
    },
  })
  assert.deepEqual(started, [layout, 'entry', diagram])
  for (const name of [diagram, 'entry', layout, 'print']) gates.get(name).resolve()
  const rows = await done
  assert.deepEqual(finished, [diagram, 'entry', layout, 'print'])
  assert.deepEqual(writes, [[diagram], ['entry', diagram], [layout, 'entry', diagram], names])
  assert.deepEqual(rows.map(({ gestureDriver }) => gestureDriver), names)
  assert(rows.every(({ status, recordedAt }) => status === 'passed' && Number.isFinite(Date.parse(recordedAt))))
})

test('控制台明暗两组与图形、业务同时启动，暗色失败会阻断', async () => {
  const names = [layout, 'page-layout-workbench-dark', diagram, 'entry']
  const started = []
  const ready = Promise.withResolvers()
  const result = runStyleL1Groups(scenarios(names), {
    parallel: true,
    async execute({ name }) {
      started.push(name)
      await ready.promise
      if (name === names[1]) throw new Error('dark probe')
      return {}
    },
    save: () => Promise.resolve(),
  })
  assert.deepEqual(started, names)
  ready.resolve()
  await assert.rejects(result, /dark probe/u)
})

test('任一组失败立即停止派发，等待在途场景清理并保留首个错误', async () => {
  const closed = []
  let report
  await assert.rejects(runStyleL1Groups(scenarios([layout, 'entry', diagram, 'print']), {
    parallel: true,
    continueOnFailure: true,
    async execute({ name }) {
      try {
        if (name === layout) throw new Error('layout failed')
        await Promise.resolve()
        if (name === diagram) throw new Error('diagram failed')
      } finally {
        closed.push(name)
      }
    },
    save(rows) { report = rows },
  }), /layout failed/u)
  assert.deepEqual(closed, [layout, 'entry', diagram])
  assert.deepEqual(report.map(({ name, status }) => [name, status]), [
    [layout, 'failed'], ['entry', 'passed'], [diagram, 'failed'],
  ])
})

test('无布局任务时不补跑布局，报告写入失败不能继续或放行', async () => {
  const started = []
  await assert.rejects(runStyleL1Groups(scenarios(['entry', diagram, 'print']), {
    parallel: true,
    execute({ name }) { started.push(name) },
    save() { throw new Error('report failed') },
  }), /report failed/u)
  assert.deepEqual(started, ['entry', diagram])
})

test('场景与报告同时失败保留首错，后续完成的在途场景仍写出完整快照', async (t) => {
  const errors = []
  t.mock.method(console, 'error', (line) => errors.push(line))
  let writes = 0
  let report
  await assert.rejects(runStyleL1Groups(scenarios([layout, diagram]), {
    parallel: true,
    async execute({ name }) {
      if (name === layout) throw new Error('missing layout')
    },
    async save(rows) {
      if (++writes === 1) throw new Error('disk full')
      report = rows
    },
  }), /missing layout/u)
  assert.deepEqual(report.map(({ status }) => status), ['failed', 'passed'])
  assert.deepEqual(errors.map((line) => line.split('step=').at(-1)), ['scenario', 'report'])
})

test('普通选测默认串行，只有显式收集失败时才继续', async () => {
  const events = []
  const result = await runStyleL1Groups(scenarios([diagram, layout, 'print']), {
    continueOnFailure: true,
    async execute({ name }) {
      events.push(name)
      if (name === layout) throw new Error('expected failure')
    },
    save(rows) { events.push(rows.at(-1).status) },
  })
  assert.deepEqual(events, [diagram, 'passed', layout, 'failed', 'print', 'passed'])
  assert.equal(result[1].status, 'failed')
})

test('无头全屏窗口覆盖所选场景的最大宽高，未指定视口时保留浏览器默认值', () => {
  const desktop = { viewport: { width: 1920, height: 873 }, deviceScaleFactor: 2 }
  const portrait = { viewport: { width: 768, height: 1024 } }
  assert.deepEqual(headlessWindowArgs([{}, desktop, portrait]), ['--window-size=1920,1024'])
  assert.deepEqual(headlessWindowArgs([{}]), [])
  assert.deepEqual(getStyleL1ContextOptions(desktop).viewport, { width: 1920, height: 873 })
})

test('Style L1 rejects an unknown engine instead of producing Chromium evidence', () => {
  assert.equal(resolveStyleL1BrowserName(), 'chromium')
  assert.equal(resolveStyleL1BrowserName('webkit'), 'webkit')
  assert.throws(() => resolveStyleL1BrowserName('safari'), /STYLE_L1_BROWSER/)
  assert.throws(() => resolveStyleL1BrowserName('firefox'), /STYLE_L1_BROWSER/)
})

test('local Chrome checks cannot replace CI or overwrite the default browser report', () => {
  assert.equal(resolveStyleL1BrowserName('chrome', {}), 'chrome')
  for (const env of [{ CI: '1' }, { GITLAB_CI: 'true' }]) {
    assert.equal(resolveStyleL1BrowserName(undefined, env), 'chromium')
    assert.throws(() => resolveStyleL1BrowserName('chrome', env), /仅用于本地/)
  }
  const root = path.resolve(import.meta.dirname, '../..')
  const web = path.join(root, 'web')
  const reports = path.join(web, 'output', 'playwright')
  assert.equal(resolveStyleL1OutputDirectory(root, web), path.join(reports, 'style-l1'))
  assert.equal(
    resolveStyleL1OutputDirectory(root, web, '', 'chrome'),
    path.join(reports, 'style-l1-chrome')
  )
  assert.equal(
    resolveStyleL1OutputDirectory(root, web, '', 'webkit'),
    path.join(reports, 'style-l1-webkit')
  )
  const custom = path.join(root, 'output', 'compatibility')
  assert.equal(resolveStyleL1OutputDirectory(root, web, custom, 'chrome'), custom)
  assert.throws(() => resolveStyleL1OutputDirectory(root, web, web, 'chrome'), /STYLE_L1_OUTPUT_DIR/)
})

test('phone regressions enable mobile layout and touch while preserving explicit scenario settings', () => {
  const viewport = { width: 390, height: 844 }
  assert.deepEqual(getStyleL1ContextOptions({ viewport }), {
    viewport,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  })
  assert.deepEqual(
    getStyleL1ContextOptions({ viewport, isMobile: false, hasTouch: false }),
    {
      viewport,
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: false,
    }
  )
  assert.equal(
    getStyleL1ContextOptions({ viewport: { width: 1440, height: 900 } })
      .isMobile,
    false
  )
})

test('Style L1 preserves screenshot density and restricts operator credentials to scenes visiting DEV', () => {
  const viewport = { width: 1920, height: 1080 }
  const env = {
    PLUSH_DEV_OPERATOR_USERNAME: 'operator-test',
    PLUSH_DEV_OPERATOR_PASSWORD: 'placeholder',
  }
  const options = getStyleL1ContextOptions(
    {
      path: '/__dev/testing?view=pressure',
      viewport,
      deviceScaleFactor: 2,
    },
    env
  )
  assert.equal(options.deviceScaleFactor, 2)
  assert.deepEqual(options.httpCredentials, {
    username: env.PLUSH_DEV_OPERATOR_USERNAME,
    password: env.PLUSH_DEV_OPERATOR_PASSWORD,
  })
  assert.deepEqual(
    getStyleL1ContextOptions(
      { path: '/m/boss/tasks', viewport, visitsDevWorkbench: true },
      env
    ).httpCredentials,
    options.httpCredentials
  )
  assert.equal(
    getStyleL1ContextOptions({ path: '/erp', viewport }, env).httpCredentials,
    undefined
  )
  assert.equal(
    getStyleL1ContextOptions({ path: '/__dev/testing', viewport }, {})
      .httpCredentials,
    undefined
  )
})

test('各组失败立刻输出脱敏原因，不等其他场景结束，不记录原始异常和页面数据', async (t) => {
  const errors = []
  t.mock.method(console, 'error', (line) => errors.push(line))
  const gate = Promise.withResolvers()
  let report
  const done = runStyleL1Groups(scenarios([layout, diagram]), {
    parallel: true,
    async execute({ name }) {
      if (name === layout) throw new Error('Execution context was destroyed https://example.invalid/?token=private')
      await gate.promise
      throw new Error('Timeout /Users/operator/secret')
    },
    save(rows) { report = rows },
  })
  await Promise.resolve()
  assert.equal(errors.length, 1)
  assert.match(errors[0], /page-layout-boundaries.*页面重载/u)
  gate.resolve()
  await assert.rejects(done, /Execution context was destroyed/u)
  assert.equal(errors.length, 2)
  assert.match(errors[1], /dev-diagram-geometry.*等待超时/u)
  assert.deepEqual(report.map(({ error }) => error), errors)
  assert.doesNotMatch(errors.join(' '), /token|private|secret|operator|example.invalid/u)
})

test('macOS 采样能识别僵尸进程和相邻样本复用的进程号', () => {
  const root = parseMacProcess('   13  1  2048  0:00.02 Ss  Mon Dec 28 02:05:47 2026')
  const zombie = parseMacProcess('14 13 8192 0:01.50 Z+  Mon Dec 28 02:05:47 2026')
  const previous = browserSample([root, zombie], 13, 0)
  assert.equal(previous.rssMiB, 2)
  const reused = parseMacProcess('13 1 4096 0:02.00 S+  Mon Dec 28 02:05:48 2026')
  assert.equal(browserSample([reused], 13, 1000, previous).cpuPercent, 0)
})

test('日历在北京时间年末排队跨日，浏览器、任务列表和模拟查询使用同一时刻', async (t) => {
  const started = Date.parse('2026-12-31T15:59:58Z')
  t.mock.timers.enable({ apis: ['Date'], now: started })
  const calendar = getScenarios().filter(({ name }) => /^task-calendar-(?:desktop|mobile)-(?:dark|light)$/u.test(name))
  assert.equal(calendar.length, 4)
  t.mock.timers.tick(3000)
  for (const scenario of calendar) {
    let pageTime
    const handlers = []
    const page = {
      clock: { setFixedTime(time) { pageTime = time.getTime() } },
      route(pattern, callback) { if (pattern === '**/rpc/workflow') handlers.push(callback) },
    }
    await installScenarioRpcMocks(page, scenario)
    await scenario.beforeNavigate(page)
    assert.equal(handlers.length, 2)
    const [ordinary, handler] = handlers
    const mobile = scenario.name.includes('-mobile-')
    const method = mobile ? 'list_role_tasks' : 'list_workbench_role_tasks'
    const params = { view_key: 'todo', role_key: mobile ? 'engineering' : '', limit: 30 }
    let list
    const route = {
      request: () => ({ headers: () => ({}), postDataJSON: () => ({ id: 1, method, params }) }),
      fallback: () => ordinary(route),
      fulfill: ({ body }) => { list = JSON.parse(body).result },
    }
    await handler(route)
    assert.equal(list.code, 0, scenario.name)
    assert.equal(list.data.server_time, started / 1000)
    assert.equal(pageTime, started)
    assert.equal(scenario.nowUnix(), started / 1000)
    for (const [day, count] of [['2026-12-31', 65], ['2027-01-01', 1]]) {
      const params = { calendar_month: day.slice(0, 7), calendar_selection: day, limit: 30 }
      const result = await handler({
        request: () => ({ postDataJSON: () => ({ id: 1, params }) }),
        fulfill: ({ body }) => JSON.parse(body).result.data.calendar,
      })
      assert.equal(result.snapshot_at, started / 1000)
      assert.equal(result.total, count)
      assert.equal(result.overdue, 1)
    }
  }
})

test('资源采样包含脱组子进程，排除无关进程、僵尸进程与复用 PID 的旧 CPU 时间', async () => {
  const row = (pid, ppid, cpuMs, rssMiB, started = 1) => ({ pid, ppid, cpuMs, rssMiB, started, pgid: pid })
  const before = browserSample([row(1, 0, 10, 5), row(2, 1, 20, 10)], 1, 0)
  const after = browserSample([
    row(1, 0, 810, 7), row(2, 1, 1000, 20, 2), row(3, 2, 0, 1),
    row(4, 0, 0, 500), { ...row(5, 1, 10, 40), zombie: true },
  ], 1, 1000, before)
  assert.equal(after.rssMiB, 28)
  assert.equal(after.cpuPercent, 80)
  assert.throws(() => browserSample([], 1, 0), /未采集/u)
  await assert.rejects(startBrowserSampling(async () => { throw new Error('unavailable') }), /unavailable/u)
})
