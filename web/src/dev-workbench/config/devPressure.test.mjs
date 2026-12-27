import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatPressureNumber,
  normalizeDevPressureReports,
  readDevPressureReports,
} from './devPressure.mjs'

const empty = () => ({
  kind: 'plush.dev-pressure-reports',
  reports: [],
  report: null,
  progress: null,
  invalidCount: 0,
})
test('empty pressure evidence does not fabricate zero latency or a passed result', () => {
  assert.deepEqual(normalizeDevPressureReports(empty()), empty())
  assert.equal(formatPressureNumber(null), '—')
  assert.equal(formatPressureNumber(0), '0')
  assert.throws(() =>
    normalizeDevPressureReports({ ...empty(), schemaVersion: 'unknown' })
  )
  assert.throws(() =>
    normalizeDevPressureReports({ ...empty(), report: { status: 'passed' } })
  )
  assert.throws(() =>
    normalizeDevPressureReports({
      ...empty(),
      progress: { phase: 'arbitrary' },
    })
  )
})
test('report client only reads the fixed API with a bounded report id and forwards cancellation', async () => {
  const calls = []
    const controller = new AbortController()
  const fetchImpl = async (...args) => {
    calls.push(args)
    return { ok: true, json: async () => empty() }
  }
  await readDevPressureReports({
    id: 'workbench-123',
    signal: controller.signal,
    fetchImpl,
  })
  assert.equal(
    calls[0][0],
    '/__dev/api/qa/testing/pressure-reports?id=workbench-123'
  )
  assert.equal(calls[0][1].signal, controller.signal)
  assert.equal(calls[0][1].credentials, 'same-origin')
  await assert.rejects(
    readDevPressureReports({ id: '../../secret', fetchImpl })
  )
  assert.equal(calls.length, 1)
  await assert.rejects(
    readDevPressureReports({ fetchImpl: async () => ({ ok: false }) })
  )
})

test('malformed comparison metadata is rejected before rendering the report selector', () => {
  const report = { id: 'one', profile: 'quick', startedAt: '2026-10-06T00:00:00Z', completedAt: '2026-10-06T01:00:00Z', status: 'passed', freshness: 'matched' }
  for (const change of [{ id: null }, { id: undefined }, { dataScale: 'production' }, { comparisonKey: 'not-a-hash' }, { main: { operations: {} } }]) {
    assert.throws(() => normalizeDevPressureReports({ ...empty(), reports: [{ ...report, ...change }] }))
  }
})

test('指定报告只读回本次结果，未出报告保留阶段进度', async () => {
  const at = '2026-10-06T00:00:00Z'
  const progress = { phase: 'build', status: 'running', updatedAt: at, completedSteps: [] }
  const read = (data) => readDevPressureReports({ id: 'wanted', fetchImpl: async () => Response.json({ ...empty(), ...data }) })
  assert.deepEqual((await read({ progress })).progress, progress)
  const report = {
    id: 'other',
    profile: 'quick',
    startedAt: at,
    completedAt: at,
    status: 'passed',
    freshness: 'matched',
    candidate: {},
    checks: {},
    database: {},
    runtime: {},
    environment: {},
    steps: [],
    changed: [],
    unknown: [],
  }
  assert.doesNotThrow(() => normalizeDevPressureReports({ ...empty(), report }))
  await assert.rejects(read({ report }), /与所选批次不一致/u)
})
