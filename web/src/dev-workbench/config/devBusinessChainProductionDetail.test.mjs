import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft } from './devBusinessChainDesign.mjs'
import { projectBusinessChainMap, showBusinessChainWhole } from './devBusinessChainMap.mjs'
import {
  businessChainEdgeLabel,
  CHAIN_DESIGN_NODE_SIZE,
  orientBusinessChainPoint,
  placeBusinessChainLabel,
  routeBusinessChainEdges,
} from './devBusinessChainDesignView.mjs'
import { CHAIN_READING_LAYERS, projectBusinessChainReading } from './devBusinessChainReading.mjs'
import { projectBusinessChainDrawing } from './devBusinessChainNotation.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
const returned = 'node:production_material_return'
const registerReturn = 'step:wip_batch:creates_fact_draft:production_material_return'
const confirmReturn = 'step:production_material_return:posts_fact:returned_material_stock'
const correction = 'step:returned_material_stock:reverses:production_material_return'

function detail(layout) {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'production_to_inventory')
  draft.presentation = { ...draft.presentation, layout }
  return projectBusinessChainMap(draft, library, 'all', { automaticLayout: true })
}

function touchesCardBorder({ x, y }, card) {
  const { width, height } = CHAIN_DESIGN_NODE_SIZE
  const right = card.x + width
  const bottom = card.y + height
  return x >= card.x && x <= right && y >= card.y && y <= bottom &&
    (x === card.x || x === right || y === card.y || y === bottom)
}

test('生产节点明细沿原始办理关系连接动作和记录，横竖两向均能追到端点', () => {
  const straight = [
    ['step:released_production_order:derives:production_preparation', 'node:production_preparation'],
    ['step:released_production_order:posts_fact:wip_batch', 'node:wip_batch'],
    [registerReturn, returned],
    [confirmReturn, 'node:returned_material_stock'],
    ['action:wip_batch:posts_fact:production_completion:post', 'node:production_completion'],
  ]
  for (const layout of ['lanes', 'flow']) {
    const graph = detail(layout)
    const original = structuredClone(graph)
    for (const enabled of [['mainline'], layers]) {
      const shown = projectBusinessChainReading(graph, library, { scope: 'whole', mode: 'all', layout, layers: enabled })
      if (enabled === layers) {
        assert.equal(shown.nodes.length, 40)
        assert.deepEqual(shown.edges, graph.edges)
      } else {
        assert(!shown.edges.some(({ kind }) => kind === 'correction'))
      }
      for (const direction of ['LR', 'TB']) {
        const routes = routeBusinessChainEdges(shown, direction)
        const cards = new Map(shown.nodes.map((node) => [node.id, orientBusinessChainPoint(node, direction)]))
        for (const route of routes) {
          assert(touchesCardBorder(route.segments[0].start, cards.get(route.from)), route.key)
          assert(touchesCardBorder(route.segments.at(-1).end, cards.get(route.to)), route.key)
          assert.equal(route.paintD, undefined, route.key)
        }
        for (const [from, to] of straight) {
          const route = routes.find((edge) => edge.from === from && edge.to === to)
          assert.equal(route?.segments.length, 1, `${layout}/${direction} ${from} → ${to}`)
        }
        // 阶段图把退仓记录挂在登记动作下方，直连的是两个办理动作。
        const input = routes.find((edge) => edge.from === returned && edge.to === confirmReturn)
        if (layout === 'flow') {
          const drawing = projectBusinessChainDrawing(graph, library, { scope: 'whole', mode: 'all', layout, layers: enabled, direction })
          const sequence = routeBusinessChainEdges(drawing, direction).find((edge) => edge.from === registerReturn && edge.to === confirmReturn)
          assert.equal(sequence?.segments.length, 1, direction)
          assert.equal(input?.segments.length, 3, direction)
          const [advance, rise] = direction === 'LR' ? ['x', 'y'] : ['y', 'x']
          for (const [index, { start, end }] of input.segments.entries()) {
            if (index === 1) {
              assert.equal(start[advance], end[advance])
              assert(start[rise] > end[rise])
            } else {
              assert.equal(start[rise], end[rise])
              assert(start[advance] < end[advance])
            }
          }
        } else {
          assert.equal(input?.segments.length, 1, direction)
        }
        const captions = [['node:released_production_order', '按需查询']]
        if (enabled === layers) {
          const reverse = routes.find((edge) => edge.from === correction && edge.to === returned)
          assert.equal(reverse?.kind, 'correction', `${layout}/${direction} 冲正回到原退仓记录`)
          captions.push(['node:production_plan_adjustment', '按新计划重查'], ['node:returned_material_stock', '冲正退仓入库'])
        }
        for (const [from, label] of captions) {
          const route = routes.find((edge) => edge.from === from && businessChainEdgeLabel(edge) === label)
          assert.equal(route?.segments.length, 1, `${layout}/${direction} ${label}`)
          assert(placeBusinessChainLabel(route.segments, [...label].length * 12 + 20, 28, []), `${layout}/${direction} ${label}`)
        }
      }
    }
    assert.deepEqual(graph, original)
  }
})

test('生产节点明细保留筛选、点选回查及手动位置', () => {
  for (const layout of ['lanes', 'flow']) {
    const graph = detail(layout)
    const options = { scope: 'whole', mode: 'all', layout, layers: ['mainline'] }
    const primary = projectBusinessChainReading(graph, library, options)
    const selected = projectBusinessChainReading(graph, library, { ...options, selection: { nodeId: returned } })
    const focusedPositions = new Map(selected.nodes.map((node) => [node.id, node]))
    for (const node of primary.nodes) assert.deepEqual(focusedPositions.get(node.id), node)
    const reverses = graph.edges.find(({ from, to }) => from === correction && to === returned)
    assert(reverses && selected.edges.includes(reverses))

    const moved = { ...graph.nodes[0], x: 20, y: 18, manual: true }
    const manual = { ...graph, nodes: [moved, ...graph.nodes.slice(1)] }
    const view = projectBusinessChainReading(manual, library, { ...options, layers })
    assert.deepEqual(view.nodes, manual.nodes)
  }
})
