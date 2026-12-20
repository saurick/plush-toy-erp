import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectDrawing } from './diagramGeometryChecks.mjs'
import { centerSvgCaption } from '../../src/common/components/diagram/diagramBounds.mjs'
import { positionWireLabels } from '../../src/common/components/diagram/diagramRouting.mjs'

const sample = { id: 'edge', d: 'M0 20 H100', marker: [0, 8] }
function check(edge, nodes = []) {
  return inspectDrawing({ nodes, edges: [{ ...sample, ...edge }], labels: edge.label ? 1 : 0 }).map((e) => e.reason)
}

test('同级分列须有独立箭头落点，连线不得穿过卡片', () => {
  const root = [-20, 10, 0, 30]
  const card = [108, 10, 140, 30]
  const checkNodes = (...nodes) =>
    inspectDrawing({ nodes: [root, ...nodes], edges: [sample], labels: 0, fanOut: true }).map((issue) => issue.reason)
  assert.deepEqual(checkNodes(card), [])
  const duplicate = inspectDrawing({ nodes: [root, card], edges: [sample, sample], labels: 0, fanOut: true })
  assert.equal(duplicate[0].reason, 'duplicate branch target')
  assert.deepEqual(checkNodes([110, 10, 140, 30]), ['detached branch'])
  assert.deepEqual(checkNodes(card, [50, 10, 70, 30]), ['branch through node'])
  assert.deepEqual(checkNodes(card, [120, 10, 160, 30]), ['sibling overlap'])
})

test('微折、圆角微折和原路回折会阻断，跨越障碍必须保留转弯', () => {
  for (const d of [
    'M0 20H50V21H100', 'M0 20H40V23H80V20H100', 'M0 20H15V40H85V20H100', 'M0 20H65H60H100',
    'M0 20H48Q50 20 50 21Q50 22 52 22H100', 'M20 0V50H18V100', 'M0 20V21H100V22',
  ]) assert.deepEqual(check({ d }), ['dogleg'], d)
  assert.deepEqual(check({ d: 'M0 20H30V40H100' }), [])
  assert.deepEqual(check({ d: 'M0 20H30V24H100' }, [[48, 12, 55, 23]]), [])
})

test('连线标签按实际字框居中，换字体后不累积偏移，时序说明保留高度', () => {
  const position = { x: 46, y: 20 }
  let bearing = -0.5
  const text = {
    getAttribute: (name) => String(position[name]),
    setAttribute: (name, value) => { position[name] = Number(value) },
    getBBox: () => ({ x: position.x - 20 + bearing, y: position.y - 9, width: 40, height: 20 }),
  }
  centerSvgCaption(text, 46, 20)
  assert.deepEqual(position, { x: 46.5, y: 19 })
  centerSvgCaption(text, 46, 20)
  assert.deepEqual(position, { x: 46.5, y: 19 })
  bearing = 0.75
  centerSvgCaption(text, 46, 20)
  assert.deepEqual(position, { x: 45.25, y: 19 })
  position.y = 6
  centerSvgCaption(text, 50)
  assert.deepEqual(position, { x: 49.25, y: 6 })
})

test('箭头扣除后两侧等距，拒绝偏离、短间距、遗漏与遮挡', () => {
  const label = [26, 10, 66, 30]
  assert.deepEqual(check({ label }), [])
  assert.deepEqual(check({ d: 'M100 20H0', label: [34, 10, 74, 30] }), [])
  assert.deepEqual(check({ d: 'M20 0V100', label: [0, 36, 40, 56] }), [])
  for (const box of [[30, 10, 70, 30], [26, 11, 66, 31], [3, 10, 89, 30]]) {
    assert.deepEqual(check({ label: box }), ['spacing'])
  }
  assert.deepEqual(check({ label }, [[5, 5, 35, 30]]), ['label on node'])
  assert.deepEqual(inspectDrawing({ edges: [sample], nodes: [], labels: 1 }), [{ reason: 'unmatched label' }])
})

test('放不下时用引线，不允许旁注脱离原线或标签边缘', () => {
  const data = [{ key: 'a', d: sample.d, width: 102, height: 22, preferred: [50, 20], arrow: 8 }]
  const { label: [x, y], leader } = positionWireLabels(data, [], 300, 200).get('a')
  const label = [x - 51, y - 11, x + 51, y + 11]
  const edge = { label, leader, placement: 'callout' }
  assert.deepEqual(check(edge), [])
  assert.deepEqual(check({ ...edge, leader: null }), ['missing leader'])
  assert.deepEqual(check({ ...edge, leader: [40, 24, ...leader.slice(2)] }), ['detached leader'])
  assert.deepEqual(check({ ...edge, leader: [...leader.slice(0, 2), x, y] }), ['detached caption'])
})
