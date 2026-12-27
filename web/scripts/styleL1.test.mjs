import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  getStyleL1ContextOptions,
  resolveStyleL1BrowserName,
  resolveStyleL1OutputDirectory,
  runStyleL1Groups,
} from './styleL1.mjs'

const layout = 'page-layout-boundaries'
const diagram = 'dev-diagram-geometry'
const scenarios = (names) => names.map((name) => ({ name }))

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
