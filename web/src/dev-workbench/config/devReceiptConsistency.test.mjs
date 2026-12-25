import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readReceiptCases, receiptComparison, receiptFlow } from './devReceiptConsistency.mjs'
import { receiptLaneDiagram } from './devTaskSwimlanes.mjs'

const source = (path) => readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')
const cases = readReceiptCases(source('docs/business/warehouse/仓库与品质业务.md'))
const vectors = JSON.parse(source('server/internal/data/testdata/receipt-gates.json'))

test('收货行与 Go 放行用例逐项一致，两个方向都能追到正确岗位和交接终点', () => {
  const result = receiptComparison(cases, vectors)
  assert.equal(result.error, undefined)
  assert.equal(result.blocked, false, JSON.stringify(result.mismatch || result.missing))
  assert.equal(result.rows.length, 4)
  for (const { expected, ui, label } of result.rows) {
    for (const vertical of [true, false]) {
      const diagram = receiptLaneDiagram(receiptFlow, ui.focus, vertical)
      const target = diagram.nodes.find((node) => node.key === expected.focus)
      assert.equal(diagram.roles[Math.floor((vertical ? target.x : target.y) / diagram.pitch)], expected.owner, label)
      const active = diagram.edges.filter((edge) => edge.tone !== 'idle')
      assert.deepEqual(active.map((edge) => edge.to), expected.focus === 'inspect' ? [] : ['result', expected.focus, `${expected.focus}-end`])
      if (active.length) assert.ok(active[1].label.includes(label), label)
    }
  }
})

test('漏测、未知预期、重复用例、决策偏差与交接定义损坏都不能报一致', () => {
  assert.equal(receiptComparison(cases, vectors.filter((v) => v.key !== 'reject')).missing.key, 'reject')
  for (const invalid of [[...vectors, vectors[0]], [{ key: 'pass', gate: 'UNKNOWN' }], [{ key: 'other', gate: 'READY' }]]) {
    assert.ok(receiptComparison(cases, invalid).error)
  }
  assert.ok(receiptComparison([], vectors).error)
  assert.ok(receiptComparison(cases, vectors, null, { ...receiptFlow, edges: [] }).error)
  const flow = { ...receiptFlow, nodes: receiptFlow.nodes.map((n) => n.key === 'inbound' ? { ...n, role_keys: ['purchase'] } : n) }
  assert.deepEqual(receiptComparison(cases, vectors, null, flow).mismatch.differences, ['泳道岗位'])
  for (const field of ['result', 'owner', 'available', 'command']) {
    const edited = cases.map((item) => item.key === 'waiver' ? { ...item, [field]: '变更' } : item)
    assert.equal(receiptComparison(edited, vectors).mismatch.key, 'waiver')
  }
})

test('模拟旧规则与漏改、漏测可复验，不修改当前定义', () => {
  const baseline = receiptComparison(cases, vectors)
  for (const mode of ['drift', 'gap']) {
    const before = receiptComparison(cases, vectors, { mode, before: true })
    assert.equal(before.blocked, false)
    assert.equal(before.rows.find((row) => row.key === 'waiver').expected.focus, 'inspect')
    const issue = receiptComparison(cases, vectors, { mode })
    assert.equal(issue.blocked, true)
    assert.equal((mode === 'drift' ? issue.mismatch : issue.missing).key, 'waiver')
    assert.deepEqual(receiptComparison(cases, vectors, { mode, fixed: true }), baseline)
  }
  assert.deepEqual(receiptComparison(cases, vectors), baseline)
})
