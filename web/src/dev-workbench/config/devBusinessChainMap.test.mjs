import test from 'node:test'
import assert from 'node:assert/strict'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import {
  buildBusinessChainDesignLibrary,
  emptyBusinessChainDraft,
  parseBusinessChainDraft,
} from './devBusinessChainDesign.mjs'
import {
  addBusinessChainMapNode,
  arrangeBusinessChainMap,
  businessChainMapState,
  expandBusinessChainMap,
  focusBusinessChainMap,
  revealBusinessChainNode,
  projectBusinessChainMap,
  showBusinessChainWhole,
} from './devBusinessChainMap.mjs'
import { businessChainNeighbors } from './devBusinessChainDesignView.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const start = library.nodes.find((node) => node.label === '提交委外订单').id
const positions = (draft) => new Map(draft.nodes.map((node) => [node.id, node]))
const stable = (before, after) => {
  const next = positions(after)
  for (const node of before.nodes) assert.deepEqual(next.get(node.id), node)
}
const storedPosition = (nodes, id, position) =>
  nodes.map((node) => node.id === id ? { ...node, ...position } : node)

test('范围与颗粒度独立：概览、步骤、全部已载入节点投影不改变局部范围或坐标', () => {
  const draft = expandBusinessChainMap(
    addBusinessChainMapNode(emptyBusinessChainDraft(), library, start),
    library,
    start,
    'downstream'
  )
  const original = structuredClone(draft)
  const overview = projectBusinessChainMap(draft, library, 'overview')
  const steps = projectBusinessChainMap(draft, library, 'mainline')
  const details = projectBusinessChainMap(draft, library, 'all')
  assert.equal(overview.nodes.length, 1)
  assert.equal(steps.nodes.length, 2)
  assert(details.nodes.length > steps.nodes.length)
  assert.deepEqual(draft, original)
  for (const node of steps.nodes) {
    assert.deepEqual(
      details.nodes.find(({ id }) => id === node.id),
      node
    )
  }
})

test('部分载入的保存视图只展示已载入内容，不补出关联节点或关系', () => {
  const draft = {
    ...emptyBusinessChainDraft(),
    nodes: [{ id: start, x: -80, y: 96, manual: true }],
  }
  const before = structuredClone(draft)
  for (const mode of ['mainline', 'all']) {
    const graph = projectBusinessChainMap(draft, library, mode)
    assert.deepEqual(graph.nodes, draft.nodes)
    assert.deepEqual(graph.edges, [])
  }
  assert.deepEqual(draft, before)
  const map = businessChainMapState(draft, library)
  const saved = { ...draft, map: { ...map, summaries: [{ id: map.chainKey, x: 320, y: -90, manual: true }] } }
  const restored = parseBusinessChainDraft(JSON.stringify(saved), library)
  assert.deepEqual(restored.nodes, draft.nodes, '恢复保存的概览坐标不载入业务节点')
  assert.deepEqual(restored.edges, draft.edges)
  const summary = projectBusinessChainMap(restored, library, 'overview').nodes[0]
  assert.equal(summary.x, 320)
  assert.equal(summary.y, -90)
  assert.equal(summary.manual, true)
  const loaded = addBusinessChainMapNode(emptyBusinessChainDraft(), library, start)
  assert(loaded.nodes.length > draft.nodes.length)
  assert(loaded.edges.length > 0)
  const withoutRelations = { ...loaded, edges: [] }
  assert.deepEqual(projectBusinessChainMap(withoutRelations, library, 'all').edges, [])
})

const nodeId = (label) => library.nodes.find((node) => node.label === label).id

test('从业务步骤逐个查看指定下游，不反向绕到输入单据的其他办理分支', () => {
  const focused = focusBusinessChainMap(
    showBusinessChainWhole(
      emptyBusinessChainDraft(),
      library,
      'outsourcing_to_inventory'
    ),
    library,
    start
  )
  const created = nodeId('登记委外发料草稿')
  const next = revealBusinessChainNode(focused, library, nodeId('确认委外订单'), created)
  const expanded = revealBusinessChainNode(next, library, created, nodeId('过账委外发料'))
  const steps = projectBusinessChainMap(expanded, library).nodes.map(
    ({ id }) => library.byId.get(id).label
  )
  assert.deepEqual(
    new Set(steps),
    new Set([
      '提交委外订单',
      '确认委外订单',
      '登记委外发料草稿',
      '过账委外发料',
    ])
  )
  stable(focused, expanded)
})

test('局部定位只补出点选的下游，回看上游和重复点选保留原范围与坐标', () => {
  const receipt = nodeId('采购到货实点记录')
  const inspection = nodeId('自动建立逐行待检 IQC')
  const passed = nodeId('IQC 确认本行检验通过')
  const local = focusBusinessChainMap(emptyBusinessChainDraft(), library, receipt, 'all')
  const before = structuredClone(local)
  const next = revealBusinessChainNode(local, library, inspection, passed)
  assert.deepEqual(local, before)
  assert.deepEqual(next.map.visibleIds, [...local.map.visibleIds, passed])
  assert.equal(next.map.focusId, receipt)
  assert(!next.map.visibleIds.includes(nodeId('创建来料纠正检验')))
  stable(local, next)
  const upstream = revealBusinessChainNode(next, library, passed, inspection)
  assert.deepEqual(upstream.map.visibleIds, next.map.visibleIds)
  assert.deepEqual(revealBusinessChainNode(upstream, library, inspection, passed), upstream)
  assert.deepEqual(parseBusinessChainDraft(JSON.stringify(upstream), library), upstream)
})

test('业务步骤中定位被合并的单据，保留整链与原有布局', () => {
  const whole = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory')
  const receipt = nodeId('采购到货实点记录')
  const shown = (draft) => projectBusinessChainMap(draft, library, 'mainline').nodes.some(({ id }) => id === receipt)
  assert(!shown(whole))
  const next = revealBusinessChainNode(whole, library, nodeId('登记采购到货实点'), receipt)
  assert(shown(next))
  assert.deepEqual(next.map.visibleIds, whole.map.visibleIds)
  assert.deepEqual(next.edges, whole.edges)
  stable(whole, next)
})

test('聚焦、回到整体及不同链路往返保留已缓存和手动调整的节点坐标', () => {
  let draft = showBusinessChainWhole(
    emptyBusinessChainDraft(),
    library,
    'outsourcing_to_inventory'
  )
  draft.nodes = storedPosition(draft.nodes, start, { x: -300, y: 42, manual: true })
  draft.presentation = { mode: 'all' }
  const whole = structuredClone(draft)
  draft = focusBusinessChainMap(draft, library, start)
  assert.equal(draft.map.scope, 'local')
  assert(draft.map.visibleIds.length < whole.map.visibleIds.length)
  assert.deepEqual(draft.presentation, whole.presentation)
  stable(whole, draft)
  draft = showBusinessChainWhole(draft, library)
  assert.deepEqual(new Set(draft.map.visibleIds), new Set(whole.map.visibleIds))
  stable(whole, draft)
  draft = showBusinessChainWhole(
    showBusinessChainWhole(draft, library, 'sales_to_production'),
    library,
    'outsourcing_to_inventory'
  )
  stable(whole, draft)
  assert.equal(draft.nodes.find(({ id }) => id === start).manual, true)
})

test('采购入库调整聚焦时收紧同一组节点，展开和恢复局部坐标均保留原图布局', () => {
  const { id } = library.nodes.find(({ label }) => label === '采购入库调整')
  const mode = 'all'
  const whole = showBusinessChainWhole(emptyBusinessChainDraft(), library)
  whole.nodes = storedPosition(whole.nodes, id, { x: 728, y: 5100, manual: true })
  const focused = focusBusinessChainMap(whole, library, id, mode)
  const compact = projectBusinessChainMap(focused, library, mode)
  const wholePositions = positions(whole)
  const spanY = (nodes) => {
    const ys = nodes.map((node) => node.y)
    return Math.max(...ys) - Math.min(...ys)
  }
  assert.equal(compact.nodes.length, 6)
  const originalNodes = compact.nodes.map(({ id }) => wholePositions.get(id))
  assert(
    spanY(compact.nodes) < spanY(originalNodes) / 3
  )
  stable(whole, focused)
  stable(projectBusinessChainMap(focused, library), compact)

  const extended = revealBusinessChainNode(focused, library, nodeId('调整过账修正库存'), nodeId('财务确认来源差额'))
  const expanded = projectBusinessChainMap(extended, library, mode)
  assert(expanded.nodes.length > compact.nodes.length)
  stable(compact, expanded)

  const original = positions(compact).get(id)
  const savedPositions = storedPosition(focused.map.focusPositions, id, { y: original.y - 48 })
  const saved = { ...focused, map: { ...focused.map, focusPositions: savedPositions } }
  const restored = parseBusinessChainDraft(JSON.stringify(saved), library)
  const restoredGraph = projectBusinessChainMap(restored, library, mode)
  assert.equal(positions(restoredGraph).get(id).y, original.y - 48)
  const arranged = arrangeBusinessChainMap(restored, library, mode)
  assert.deepEqual(projectBusinessChainMap(arranged, library, mode), compact)
  const returned = showBusinessChainWhole(arranged, library)
  assert.deepEqual(
    projectBusinessChainMap(returned, library, mode),
    projectBusinessChainMap(whole, library, mode)
  )
})

test('恢复曾展开多条链路的阅读位置时，总图仍只显示 11 张卡片及两条主干', () => {
  const draft = showBusinessChainWhole(
    emptyBusinessChainDraft(),
    library,
    'all'
  )
  const overview = projectBusinessChainMap(draft, library, 'overview')
  assert.equal(overview.nodes.length, library.chains.length)
  assert(overview.nodes.every((node) => node.summary))
  assert.deepEqual(overview.edges.map(({ from, to }) => [from, to]), [
    ['map:sales_to_production', 'map:production_to_inventory'],
    ['map:production_to_inventory', 'map:delivery_to_settlement'],
  ])
  assert(
    overview.edges.every((edge) =>
      catalog.businessChainOverview.relations.includes(edge.overview)
    )
  )
  const legacy = { ...draft, map: { ...draft.map, expandedChains: ['outsourcing_to_inventory', 'purchase_to_inventory'] } }
  const restored = parseBusinessChainDraft(JSON.stringify(legacy), library)
  assert.deepEqual(restored, draft)
  assert.deepEqual(projectBusinessChainMap(restored, library, 'overview'), overview)
})

test('保存往返完整保留局部范围、颗粒度、局部细节与手动位置；不保存规则副本', () => {
  let draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'all')
  draft = focusBusinessChainMap(draft, library, start)
  draft.map.focusPositions = storedPosition(draft.map.focusPositions, start, { x: -800, y: -60 })
  draft.map.focusPositions = storedPosition(draft.map.focusPositions, 'map:outsourcing_to_inventory', { x: 33, y: 55 })
  draft.presentation = { mode: 'overview', direction: 'TB' }
  draft.map.expandedNodes = [start]
  const parsed = parseBusinessChainDraft(
    JSON.stringify({ ...draft, rules: ['not a source'] }),
    library
  )
  assert.deepEqual(parsed, draft)
  assert.deepEqual(
    projectBusinessChainMap(parsed, library, 'overview'),
    projectBusinessChainMap(draft, library, 'overview')
  )
  for (const change of [
    { scope: 'unknown' },
    { chainKey: 'unknown' },
    { focusId: 'missing' },
    { visibleIds: ['missing'] },
    { expandedNodes: ['missing'] },
    { summaries: [{ id: 'outsourcing_to_inventory', x: null, y: 3 }] },
  ]) {
    assert.throws(() =>
      parseBusinessChainDraft(
        JSON.stringify({ ...draft, map: { ...draft.map, ...change } }),
        library
      )
    )
  }
})

test('主动重新排布只调整可见区域，局部隐藏区域仍保留；增量排布没有重叠', () => {
  const whole = showBusinessChainWhole(
    emptyBusinessChainDraft(),
    library,
    'all'
  )
  for (const node of whole.nodes) {
    assert.equal(
      whole.nodes.some(
        (other) =>
          node.id !== other.id &&
          Math.abs(node.x - other.x) < 176 &&
          Math.abs(node.y - other.y) < 88
      ),
      false
    )
  }
  const local = focusBusinessChainMap(whole, library, start)
  const visible = new Set(
    projectBusinessChainMap(local, library).nodes.map(({ id }) => id)
  )
  const arranged = arrangeBusinessChainMap(local, library, 'mainline')
  for (const node of local.nodes.filter(({ id }) => !visible.has(id))) {
    assert.deepEqual(
      arranged.nodes.find(({ id }) => id === node.id),
      node
    )
  }
  assert.deepEqual(arranged.map.visibleIds, local.map.visibleIds)
})

test('从概览聚焦到单步时，显示直接关系并保留手动坐标', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'all')
  draft.presentation = { mode: 'overview' }
  draft.nodes = storedPosition(draft.nodes, start, { x: -123, y: -456, manual: true })
  const focused = focusBusinessChainMap(draft, library, start)
  assert.equal(focused.presentation.mode, 'all')
  assert.deepEqual(positions(focused).get(start), positions(draft).get(start))
  assert.deepEqual(new Set(focused.map.visibleIds), new Set([
    start,
    ...businessChainNeighbors(library, start, 'upstream').map(({ from }) => from),
    ...businessChainNeighbors(library, start, 'downstream').map(({ to }) => to),
  ]))
  assert(projectBusinessChainMap(focused, library, focused.presentation.mode).nodes.every((node) => !node.summary))
})

test('阅读位置只恢复已登记关系，旧编辑字段不能隐藏链路节点或过账关系', () => {
  const whole = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'sales_to_production')
  const edited = structuredClone(whole)
  edited.map.hiddenEdges = edited.edges.map(({ from, to }) => JSON.stringify([from, to]))
  edited.map.hiddenNodes = edited.nodes.map(({ id }) => id)
  edited.pending = ['旧说明']
  edited.nodes[0].description = '旧说明'
  assert.deepEqual(parseBusinessChainDraft(JSON.stringify(edited), library), whole)
})

test('恢复旧探索时清理独立交接图的开关，保留原链路和排布', () => {
  const purchase = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory')
  const saved = (draft) => parseBusinessChainDraft(JSON.stringify(draft), library)
  assert.deepEqual(saved({ ...purchase, map: { ...purchase.map, showHandoffs: true } }), saved(purchase))
})

test('恢复重叠的人工坐标时只重排当前阅读图，保留草稿和关系', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'sales_to_production')
  const original = projectBusinessChainMap(draft, library, 'all')
  const ids = new Set(original.nodes.slice(0, 2).map((n) => n.id))
  assert.equal(ids.size, 2)
  draft.nodes = draft.nodes.map((n) => ids.has(n.id) ? { ...n, x: 20, y: 40, manual: true } : n)
  const saved = structuredClone(draft)
  const view = projectBusinessChainMap(draft, library, 'all', { automaticLayout: true })
  assert.equal(view.adjustedOverlap, true)
  const [a, b] = view.nodes.filter((n) => ids.has(n.id))
  assert(Math.abs(a.x - b.x) >= 176 || Math.abs(a.y - b.y) >= 88)
  assert.deepEqual(view.edges.map((e) => e.key), original.edges.map((e) => e.key))
  assert.deepEqual(draft, saved)
})
