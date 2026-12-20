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

const library = buildBusinessChainDesignLibrary(catalog)
const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
const returned = 'node:production_material_return'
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
    ['step:wip_batch:creates_fact_draft:production_material_return', returned],
    [returned, 'step:production_material_return:posts_fact:returned_material_stock'],
    ['step:production_material_return:posts_fact:returned_material_stock', 'node:returned_material_stock'],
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
          if (route.paintD) assert.equal(route.paintD.split(/ [HVQ] /u).at(-1), route.d.split(/ [HVQ] /u).at(-1))
        }
        for (const [from, to] of straight) {
          const route = routes.find((edge) => edge.from === from && edge.to === to)
          assert.equal(route?.segments.length, 1, `${layout}/${direction} ${from} → ${to}`)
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
