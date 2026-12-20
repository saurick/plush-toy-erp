import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutScenarioRoute } from '../components/flow-state/businessScenarioMapLayout.mjs'
import { businessChainRoutePoints, routeBusinessChainEdges } from './devBusinessChainDesignView.mjs'

const graph = {
  nodes: [{ id: 'a', x: 10, y: 20 }, { id: 'b', x: 480, y: 21.06 }],
  edges: [{ key: 'ab', from: 'a', to: 'b', kind: 'known' }],
}

test('链路图轻微错位时横竖均为单一直段，节点位置保持不变', () => {
  const original = structuredClone(graph)
  for (const direction of ['LR', 'TB']) {
    const [route] = routeBusinessChainEdges(graph, direction)
    assert.equal(route.segments.length, 1)
    assert.equal(route.segments[0].horizontal, direction === 'LR')
    assert(!route.d.includes('Q'))
  }
  assert.deepEqual(graph, original)
  const rotated = { ...graph, nodes: [{ id: 'a', x: 10, y: 20 }, { id: 'b', x: 12, y: 220 }] }
  assert.equal(businessChainRoutePoints(rotated).get('ab').length, 2)
})

test('链路图保留避障、回接外线和指定路径', () => {
  const blocked = { ...graph, nodes: [...graph.nodes, { id: 'block', x: 230, y: 20 }] }
  assert(businessChainRoutePoints(blocked).get('ab').length > 2)
  const loop = { ...graph, edges: [{ ...graph.edges[0], loopDirection: 'return' }] }
  assert(businessChainRoutePoints(loop).get('ab').length > 2)
  const fixed = [{ x: 186, y: 60 }, { x: 310, y: 60 }, { x: 310, y: 61 }, { x: 480, y: 61 }]
  assert.deepEqual(businessChainRoutePoints({ ...graph, routePoints: new Map([['ab', fixed]]) }).get('ab'), fixed)
})

test('场景主线的实际路径与标签避让使用同一直段，横竖方向都不丢失终点', () => {
  const scene = { routes: [{ key: 'a' }, { key: 'b' }], branches: [] }
  const a = { left: 0, right: 100, top: 10, bottom: 90, x: 50, y: 50 }
  const b = { left: 140, right: 240, top: 12, bottom: 92, x: 190, y: 52 }
  const transpose = (box) => ({ x: box.y, y: box.x, left: box.top, right: box.bottom, top: box.left, bottom: box.right })
  const extent = { width: 260, height: 260 }
  const [horizontal] = layoutScenarioRoute(scene, { a, b }, {}, extent).wires
  assert.equal(horizontal.d, 'M100 51H140')
  assert.deepEqual(horizontal.segments, [[[100, 51], [140, 51]]])
  const [vertical] = layoutScenarioRoute(scene, { a: transpose(a), b: transpose(b) }, {}, extent, true).wires
  assert.equal(vertical.d, 'M51 100V140')
  const shifted = { ...b, top: 30, bottom: 110, y: 70 }
  assert.equal(layoutScenarioRoute(scene, { a, b: shifted }, {}, extent).wires[0].d, 'M100 50H120V70H140')
})

test('窄幅生产图的两路回接分开落点，旁注引线始终指向文字框中心', () => {
  const scene = {
    routes: [{ key: 'release' }, { key: 'prepare' }, { key: 'make' }],
    branches: [
      { key: 'change', branch: { at: 'release', next: 'prepare', side: 'above' } },
      { key: 'replan', branch: { at: 'make', next: 'prepare', side: 'above' } },
    ],
  }
  const box = (x, y) => ({ x, y, left: x - 64, right: x + 64, top: y - 42, bottom: y + 42 })
  const measured = {
    release: box(80, 216),
    prepare: box(228, 216),
    make: box(376, 216),
    change: box(80, 78),
    replan: box(376, 78),
  }
  const text = { x: 0, y: -12, width: 104, height: 16 }
  const { positions, wires } = layoutScenarioRoute(scene, measured, {
    change: { ...text, width: 91 }, replan: text,
  }, { width: 900, height: 420 })
  assert.equal(new Set(wires.filter((w) => w.kind === 'resume').map((w) => w.segments.at(-1)[1][0])).size, 2)
  for (const key of ['change', 'replan']) {
    const { box: frame, leader } = positions[key]
    assert.equal(leader[0][0], (frame.left + frame.right) / 2)
  }
})
