import assert from 'node:assert/strict'
import test from 'node:test'
import { decisionSequence, orthogonalPoints, reserveFlowRun } from './mermaidFlowRouting.mjs'
import { buildBusinessFlowMermaid } from './mermaidGraph.mjs'
import { fanOutGrid } from './mermaidFanOut.mjs'
import { findCrossingGaps, labelCenters } from './mermaidFlowLayout.mjs'

test('同一上级的独立事项按实测尺寸分列，带条件、回接、串联或额外来源的图保留原有路径', () => {
  const nodes = [{ key: 'a' }, { key: 'b' }, { key: 'c' }]
  const first = { from: 'a', to: 'b' }
  const second = { from: 'a', to: 'c' }
  const layout = (...edges) => buildBusinessFlowMermaid({ nodes, edges }).fanOut
  assert.equal(layout(first, second).children.length, 2)
  const reordered = buildBusinessFlowMermaid({ nodes: [...nodes].reverse(), edges: [first, second] })
  assert.equal(reordered.fanOut.root, reordered.ids.get('a'))
  for (const change of [{ from: 'b' }, { label: '办理' }, { returnPath: true }, { condition: '需复核' }, { kind: 'returns' }]) {
    assert.equal(layout(first, { ...second, ...change }), undefined)
  }
  assert.equal(layout(first, second, { from: 'b', to: 'a' }), undefined)
  const root = { width: 110, height: 72 }
  const cards = Array(11).fill({ width: 170, height: 72 })
  const wide = fanOutGrid(root, cards, 1664, 520)
  assert.equal(wide.scale, 1)
  assert.equal(wide.widths.length, 6)
  const narrow = fanOutGrid(root, cards, 768, 520)
  assert.equal(narrow.widths.length, 3)
  assert(narrow.scale > 0.9)
})

test('连续审批按连接关系排序，拒绝把循环、不同出口或额外依赖排成单线', () => {
  const links = [
    { id: 'pass2', from: 'b', to: 'c' },
    { id: 'no1', from: 'a', to: 'out' },
    { id: 'no2', from: 'b', to: 'out' },
    { id: 'pass1', from: 'a', to: 'b' },
  ]
  const roles = new Map([['no1', 'condition'], ['no2', 'condition']])
  assert.deepEqual(decisionSequence(links, roles), {
    order: ['a', 'b', 'c'],
    terminal: 'out',
    pairs: [{ step: 'pass1', exit: 'no1' }, { step: 'pass2', exit: 'no2' }],
  })
  for (const changed of [
    links.with(0, { ...links[0], to: 'a' }),
    links.with(1, { ...links[1], to: 'another' }),
    [...links, { id: 'extra', from: 'c', to: 'out' }],
  ]) assert.equal(decisionSequence(changed, roles), null)
})

test('连线说明以可见直段为准双侧等距，折点和箭头不占文字位置', () => {
  const label = { width: 96, height: 27 }
  const a = { x: 0, y: 0 }
  const b = { x: 164, y: 0 }
  const corner = { x: 82, y: 0 }
  const c = { x: 164, y: 95 }
  assert.deepEqual(labelCenters([a, b], label, 0, 4), [{ x: 80, y: 0 }])
  assert.deepEqual(labelCenters([a, corner, corner, b], label, 0, 4), [{ x: 80, y: 0 }])
  assert.deepEqual(labelCenters([b, a], label, 0, 4), [{ x: 84, y: 0 }])
  assert.deepEqual(labelCenters([b, c], label, 0, 4), [{ x: 164, y: 45.5 }])
  assert.deepEqual(labelCenters([a, b, c], label, 0, 4), [{ x: 82, y: 0 }, { x: 164, y: 45.5 }])
  assert.deepEqual(labelCenters([a, corner], label), [])
})

function line(start, end, priority = 0) {
  const length = Math.hypot(end.x - start.x, end.y - start.y)
  const bounds = {
    x: Math.min(start.x, end.x) - 1,
    y: Math.min(start.y, end.y) - 1,
    width: Math.abs(end.x - start.x) + 2,
    height: Math.abs(end.y - start.y) + 2,
  }
  return { length, priority, bounds, segments: [{ start, end, from: 0, to: length, bounds }] }
}

test('crossings open the secondary wire once and leave the primary arrow continuous', () => {
  const main = line({ x: 0, y: 30 }, { x: 100, y: 30 })
  const branch = line({ x: 40, y: 0 }, { x: 40, y: 90 }, 2)
  const gaps = findCrossingGaps([branch, main])
  assert.equal(gaps.get(main).length, 0)
  assert.deepEqual(gaps.get(branch).map(({ x, y }) => [x, y]), [[40, 30]])
})

test('short approach uses the other wire when a gap would cut the secondary arrow', () => {
  const main = line({ x: 0, y: 30 }, { x: 100, y: 30 })
  const branch = line({ x: 40, y: 0 }, { x: 40, y: 36 }, 2)
  const gaps = findCrossingGaps([branch, main])
  assert.equal(gaps.get(branch).length, 0)
  assert.deepEqual(gaps.get(main).map(({ x, y }) => [x, y]), [[40, 30]])
})

test('joined endpoints and parallel wires keep their strokes', () => {
  const main = line({ x: 0, y: 30 }, { x: 100, y: 30 })
  const branch = line({ x: 40, y: 0 }, { x: 100, y: 30 }, 2)
  const parallel = line({ x: 0, y: 38 }, { x: 100, y: 38 }, 1)
  const gaps = findCrossingGaps([branch, main, parallel])
  assert([...gaps.values()].every((points) => points.length === 0))
})

test('side ports leave and enter perpendicular to the card, including the arrow gap', () => {
  const boxes = [{ left: 100, right: 220, top: 80, bottom: 140 }]
  const start = { x: 8, y: 20 }
  const end = { x: 130, y: 76 }
  assert.deepEqual(orthogonalPoints(start, end, false, boxes, 0.5), [start, { x: 130, y: 20 }, end])
  const exit = { x: 190, y: 140 }
  const target = { x: 302, y: 188 }
  assert.deepEqual(orthogonalPoints(exit, target, false, boxes, 0.5), [exit, { x: 190, y: 188 }, target])
  const left = { x: 96, y: 112 }
  assert.deepEqual(orthogonalPoints(start, left, true, boxes, 0.5), [start, { x: 8, y: 112 }, left])
})

test('审核和补充资料的双向箭头必须分别直连，保留箭头间距和方向', () => {
  for (const vertical of [false, true]) {
    const card = (left, right, top, bottom) => vertical
      ? { flat: true, top: left, bottom: right, left: top, right: bottom }
      : { flat: true, left, right, top, bottom }
    const pt = (x, y) => vertical ? { x: y, y: x } : { x, y }
    const boxes = [card(176, 300, 79, 157), card(384, 508, 91, 145)]
    const runs = []
    const outgoing = reserveFlowRun(pt(300, 105.03), pt(380, 104.21), vertical, boxes, runs)
    assert.deepEqual(outgoing, [pt(300, 104.62), pt(380, 104.62)])
    const a = vertical ? 129 : 134.99
    const b = vertical ? 137.37 : 136.05
    const returning = reserveFlowRun(pt(384, a), pt(304, b), vertical, boxes, runs)
    assert.deepEqual(returning, [pt(384, (a + b) / 2), pt(304, (a + b) / 2)])
    assert.equal(runs.length, 2)
  }
})

test('直连不得切入障碍、复用占用线段、移动曲边接点或越过圆角', () => {
  const from = { flat: true, left: 0, right: 90, top: 0, bottom: 80 }
  const to = { flat: true, left: 204, right: 300, top: 20, bottom: 100 }
  const a = { x: 90, y: 40 }
  const b = { x: 200, y: 44 }
  const route = (boxes, runs = [], end = b) => reserveFlowRun(a, end, false, boxes, runs)
  assert.deepEqual(route([from, to]), [{ x: 90, y: 42 }, { x: 200, y: 42 }])
  assert.equal(route([from, to], [], { ...b, y: 44.1 }).length, 4)
  assert.equal(route([from, { ...to, flat: false }]).length, 4)
  assert.equal(route([from, { ...to, top: 37 }]).length, 4)
  assert.deepEqual(route([from, { ...to, left: 118 }], [], { x: 114, y: 42 }), [{ x: 90, y: 41 }, { x: 114, y: 41 }])
  const obstacle = { left: 115, right: 125, top: 41, bottom: 43 }
  assert.equal(route([from, to, obstacle]).length, 4)
  assert.equal(route([from, to, { ...obstacle, top: 30, bottom: 60 }]), null)
  const occupied = [{ ...obstacle, top: 42, bottom: 42 }]
  assert.equal(route([from, to], occupied), null)
  assert.equal(occupied.length, 1)
})
