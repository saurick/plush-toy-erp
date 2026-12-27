import assert from 'node:assert/strict'
import test from 'node:test'
import { decisionSequence, markerDimensions, orthogonalPoints, reserveFlowRun } from './mermaidFlowRouting.mjs'
import { buildBusinessFlowMermaid } from './mermaidGraph.mjs'
import { fanOutGrid } from './mermaidFanOut.mjs'
import { routeWires } from './wireRouting.mjs'
import { wireConflicts, wireSegments } from './wireGeometry.mjs'
import { labelCenters } from './mermaidFlowLayout.mjs'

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

test('交叉和重合重排后核对完整路径，真正共用端点保持不变', () => {
  const main = { d: 'M0 30 H100' }
  const cards = [[-60, 10, 0, 50], [100, 10, 160, 50], [20, -60, 60, 0], [20, 90, 60, 150]]
  for (const d of ['M40 0 V90', 'M20 0 C20 20 50 40 60 90', 'M0 30 H100']) {
    const paths = routeWires([main, { d, priority: 2 }], cards)
    assert.equal(paths[0], main)
    assert.notEqual(paths[1].d, d)
    assert.deepEqual(wireConflicts(paths.map((edge) => wireSegments(edge.d))), [])
    assert.equal(paths[1].d.split('M').length, paths[1].continuation ? 3 : 2)
  }
  const joined = [main, { d: 'M40 0 L100 30' }, { d: 'M0 38 H100' }]
  assert.equal(routeWires(joined, cards), joined)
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

test('小圆形节点仍能分道，已登记起点不能被同坐标下的其他卡片替换', () => {
  const cards = [[-10, 12, 32, 48], [0, 23, 14, 37], [100, 10, 160, 50], [40, -60, 80, 0], [40, 90, 80, 150]]
  const items = [{ d: 'M0 30 H100', from: 'dot', to: 'right', priority: 2 }, { d: 'M60 0 V90', from: 'top', to: 'bottom' }]
  const options = { nodeKeys: ['cover', 'dot', 'right', 'top', 'bottom'], shaped: new Set([1]) }
  assert.throws(() => routeWires(items, cards, options), /缺少可用通道/u)
  cards[0] = [-40, 10, 2, 50]
  const routes = routeWires(items, cards, options)
  const [{ start }] = wireSegments(routes[0].d)
  assert.equal(Math.hypot(start.x - 7, start.y - 30), 7)
  assert.deepEqual(wireConflicts(routes.map(({ d }) => wireSegments(d))), [])
})

test('箭头尖端退距与标签预留分别按标记坐标计算', () => {
  const marker = {
    viewBox: { baseVal: { width: 0 } },
    refX: { baseVal: { value: 19 } },
    querySelector: () => ({ getBBox: () => ({ x: 9, width: 10 }) }),
  }
  assert.deepEqual(markerDimensions(marker, 'marker-end'), { back: 10, tip: 0 })
  assert.deepEqual(markerDimensions({
    viewBox: { baseVal: { x: 0, width: 10 } },
    markerWidth: { baseVal: { value: 8 } },
    refX: { baseVal: { value: 5 } },
    querySelector: () => ({ getBBox: () => ({ x: 0, width: 10 }) }),
  }, 'marker-end'), { back: 4, tip: 4 })
})
