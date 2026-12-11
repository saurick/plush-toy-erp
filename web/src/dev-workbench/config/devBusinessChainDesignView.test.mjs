import test from 'node:test'
import assert from 'node:assert/strict'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import {
  buildBusinessChainDesignLibrary,
  emptyBusinessChainDraft,
  assessBusinessChainConnection,
} from './devBusinessChainDesign.mjs'
import {
  CHAIN_DESIGN_NODE_SIZE,
  projectBusinessChainDraft,
  businessChainNodeContext,
  businessChainNodeOutline,
  businessChainRoutePoints,
  orientBusinessChainPoint,
  placeBusinessChainLabel,
  routeBusinessChainEdges,
} from './devBusinessChainDesignView.mjs'

import {
  arrangeBusinessChainMap,
  projectBusinessChainMap,
  showBusinessChainWhole,
} from './devBusinessChainMap.mjs'
import { CHAIN_READING_LAYERS, projectBusinessChainReading } from './devBusinessChainReading.mjs'

const library = buildBusinessChainDesignLibrary(catalog)
const key = ({ from, to }) => JSON.stringify([from, to])

function segmentsCross(a, b) {
  const between = (point, start, end) => point > Math.min(start, end) && point < Math.max(start, end)
  if (a.horizontal === b.horizontal) return false
  const [horizontal, vertical] = a.horizontal ? [a, b] : [b, a]
  return between(vertical.start.x, horizontal.start.x, horizontal.end.x) &&
    between(horizontal.start.y, vertical.start.y, vertical.end.y)
}

function fixtureRoutes(entries, direction = 'LR') {
  return routeBusinessChainEdges({
    nodes: [],
    edges: entries.map(([key, , kind = 'known']) => ({ key, kind })),
    routePoints: new Map(entries.map(([key, points]) => [key, points.map(([x, y]) => ({ x, y }))])),
  }, direction)
}

function assertRouteClearsCards(points, nodes, message) {
  const { width, height } = CHAIN_DESIGN_NODE_SIZE
  for (const [index, next] of points.slice(1).entries()) {
    const { x, y } = points[index]
    if (x === next.x && y === next.y) continue
    assert(x === next.x || y === next.y, `${message} has a diagonal segment`)
    for (const node of nodes) {
      const inside = Math.max(x, next.x) > node.x && Math.min(x, next.x) < node.x + width &&
        Math.max(y, next.y) > node.y && Math.min(y, next.y) < node.y + height
      assert.equal(inside, false, `${message} intersects ${node.id}`)
    }
  }
}

test('连线说明沿本线寻找完整空位，避开卡片、圆点和已排说明', () => {
  const short = { start: { x: 0, y: 0 }, end: { x: 56, y: 0 }, horizontal: true, length: 56 }
  assert.equal(placeBusinessChainLabel([short], 108, 15, []), null)
  const long = { ...short, end: { x: 250, y: 0 }, length: 250 }
  const card = { left: 80, top: -50, right: 170, bottom: -14 }
  const port = { left: 0, top: -12, right: 12, bottom: 12 }
  const placed = placeBusinessChainLabel([short, long], 108, 15, [card, port])
  assert.deepEqual(placed, { left: 71, top: -7.5, right: 179, bottom: 7.5 })
  assert.equal(placeBusinessChainLabel([long], 108, 15, [card, port, placed]), null)
  const line = { left: 0, right: 250, top: 0, bottom: 0 }
  assert.deepEqual(placeBusinessChainLabel([long], 108, 15, [{ ...line, segment: long }]), placed)
  assert.equal(placeBusinessChainLabel([long], 108, 15, [line]), null, '不能在另一条重合的线上标注')
  const vertical = { start: { x: 80, y: 0 }, end: { x: 80, y: 100 }, horizontal: false, length: 100 }
  assert.deepEqual(placeBusinessChainLabel([vertical], 108, 15, []), { left: 26, top: 42.5, right: 134, bottom: 57.5 })
  const shifted = placeBusinessChainLabel([vertical], 108, 15, [card, { left: -50, top: 36, right: 80, bottom: 70 }])
  assert.equal(shifted.right, 134)
  assert.equal(shifted.bottom, 32)
})

test('业务步骤和节点明细保留所有登记出口与终点，合并销售流程仍可查两份原始路径', () => {
  const seen = new Set()
  for (const { value } of library.chains) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, value)
    for (const mode of ['mainline', 'all']) {
      const graph = projectBusinessChainMap(draft, library, mode)
      const ids = new Set(graph.nodes.flatMap((node) => node.sourceIds || [node.id]))
      const labelled = graph.edges.filter((edge) => edge.branchLabel)
      for (const node of draft.nodes) {
        if (library.byId.get(node.id).terminal) assert(ids.has(node.id), node.id)
      }
      for (const edge of labelled) {
        for (const [first] of edge.paths) {
          const { definitionKey, nodeKey } = library.byId.get(first.from).processNode
          const toKey = library.byId.get(first.to).processNode.nodeKey
          const source = catalog.processDefinitions.find((row) => row.key === definitionKey).edges.find((row) => row.from === nodeKey && row.to === toKey)
          assert.equal(edge.branchLabel, source.branchLabel)
          seen.add(`${mode}:${definitionKey}:${source.key}`)
        }
      }
      if (value === 'sales_to_production') {
        assert.deepEqual(labelled.map((edge) => [edge.branchLabel, edge.paths.length]), [['通过', 2], ['驳回', 2]])
      }
    }
  }
  const expected = catalog.processDefinitions.flatMap((definition) => definition.edges.filter((edge) => edge.branchPolicy)
    .flatMap((edge) => ['mainline', 'all'].map((mode) => `${mode}:${definition.key}:${edge.key}`)))
  assert.deepEqual(seen, new Set(expected))
  assert.equal(businessChainNodeOutline('record', true), 'double')
  assert.equal(businessChainNodeOutline('result', true), 'capsule')
  assert.equal(businessChainNodeOutline('result', false), 'rectangular')
})

test('11 条主线只归并草稿已有路径，完整保留分支、异常和内部反馈，不写草稿或规则', () => {
  for (const chain of library.chains) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.value)
    const before = JSON.stringify(draft)
    const graph = projectBusinessChainDraft(draft, library)
    assert(graph.nodes.length < draft.nodes.length, chain.label)
    const original = new Set(draft.edges.map(key))
    const covered = new Set()
    for (const edge of graph.edges) {
      for (const path of edge.paths) {
        assert.equal(path[0].from, edge.from)
        assert.equal(path.at(-1).to, edge.to)
        path.forEach((part, i) => {
          assert(original.has(key(part)), chain.label)
          if (i) assert.equal(path[i - 1].to, part.from)
          covered.add(key(part))
        })
      }
    }
    const contexts = graph.nodes.map(
      ({ id }) =>
        new Set(businessChainNodeContext(library, id).map((node) => node.id))
    )
    for (const edge of draft.edges) {
      assert(
        covered.has(key(edge)) ||
          contexts.some((ids) => ids.has(edge.from) && ids.has(edge.to)),
        `${chain.label}: hidden feedback remains available inline`
      )
    }
    assert.equal(JSON.stringify(draft), before)
    const complete = projectBusinessChainDraft(draft, library, 'all')
    assert.equal(complete.nodes.length, draft.nodes.length)
    assert.equal(complete.edges.length, draft.edges.length)
  }
})

test('主线归并不允许跳过动作连线；未知、未接完整节点仍显式可编辑', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'sales_to_production')
  const graph = projectBusinessChainDraft(draft, library)
  assert(
    graph.nodes.some(({ id }) => library.byId.get(id).label === '老板批准用料')
  )
  assert(
    graph.nodes.some(({ id }) => library.byId.get(id).label === '财务批准采购')
  )
  assert.equal(
    graph.nodes.some(({ id }) => library.byId.get(id).splitInto),
    false
  )
  assert.equal(
    assessBusinessChainConnection(
      library,
      'node:sales_order',
      'node:sales_acceptance'
    ).status,
    'blocked'
  )
  const action =
    'process:sales_to_production:sales_order_acceptance/approval_pmc:submit_sales_order'
  const partial = {
    ...draft,
    edges: draft.edges.filter((edge) => edge.from !== action),
  }
  assert(
    projectBusinessChainDraft(partial, library).nodes.some(
      (node) => node.id === action
    )
  )
  const unknown = {
    ...draft,
    edges: [
      ...draft.edges,
      { from: action, to: 'node:effective_bom', kind: 'unknown' },
    ],
  }
  const result = projectBusinessChainDraft(unknown, library)
  assert(result.nodes.some((node) => node.id === action))
  assert(
    result.edges.some((edge) => edge.from === action && edge.kind === 'unknown')
  )
  const related = businessChainNodeContext(library, 'node:sales_acceptance')
  assert(
    related.some(
      (node) =>
        node.type === 'task' && node.machineKeys.includes('workflow.task')
    )
  )
  assert(related.some((node) => node.type === 'document'))
  assert(graph.edges.some((edge) => edge.dependency))
})

for (const direction of ['LR', 'TB']) {
  test(`自动整理后的 11 条主线不重叠，连线绕开无关节点 ${direction}`, () => {
    for (const chain of library.chains) {
      const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.value)
      const graph = projectBusinessChainDraft(draft, library)
      const nodes = graph.nodes.map((node) => ({ ...node, ...orientBusinessChainPoint(node, direction) }))
      for (const a of nodes) {
        for (const b of nodes) {
          if (a.id === b.id) continue
          assert(
            Math.abs(a.x - b.x) >= 176 || Math.abs(a.y - b.y) >= 88,
            chain.label
          )
        }
      }
      for (const [key, points] of businessChainRoutePoints(graph)) {
        assertRouteClearsCards(points.map((point) => orientBusinessChainPoint(point, direction)), nodes, `${chain.label} ${key}`)
      }
      const visibleId = graph.nodes[0].id
      draft.nodes.find((node) => node.id === visibleId).x = 1234
      assert.equal(
        projectBusinessChainDraft(draft, library).nodes.find(
          (node) => node.id === visibleId
        ).x,
        1234
      )
    }
  })
}

test('采购链路的步骤图在两种方向中都为连线避让节点，保留异常分支', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory')
  const arranged = arrangeBusinessChainMap(draft, library, 'mainline', 'lanes')
  const graph = projectBusinessChainMap(arranged, library, 'mainline')
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const { width, height } = CHAIN_DESIGN_NODE_SIZE

  for (const direction of ['LR', 'TB']) {
    const nodes = graph.nodes.map((node) => ({ ...node, ...orientBusinessChainPoint(node, direction) }))
    const routes = businessChainRoutePoints(graph)
    assert(graph.edges.some((edge) => edge.kind === 'exception'))
    const arrivals = graph.edges.filter((edge) => edge.to === 'step:purchase_receipt:creates_fact_draft:purchase_quality')
    assert.equal(arrivals.length, 2)
    const turns = arrivals.map((edge) => routes.get(edge.key)[1].x)
    assert.notEqual(turns[0], turns[1], `${direction} 逐行待检 IQC 的两条到货连线应错开`)
    for (const edge of graph.edges) {
      const points = routes.get(edge.key)
      const endpoints = [byId.get(edge.from), byId.get(edge.to)]
      const left = Math.min(...endpoints.map(({ x }) => x)) - 48
      const right = Math.max(...endpoints.map(({ x }) => x + width)) + 48
      const top = Math.min(...endpoints.map(({ y }) => y)) - 48
      const bottom = Math.max(...endpoints.map(({ y }) => y + height)) + 48
      const message = `${direction} ${edge.key}`
      assert(points.every(({ x, y }) => x >= left && x <= right && y >= top && y <= bottom), message)
      assertRouteClearsCards(points.map((point) => orientBusinessChainPoint(point, direction)), nodes, message)
    }
  }
})

test('物料齐套往返采用各自的登记动作，阶段排布主线直走且回接独立绕行', () => {
  const adjust = 'step:production_preparation:creates_source:production_plan_adjustment'
  const recheck = 'step:production_plan_adjustment:returns:production_preparation'
  for (const layout of ['flow', 'lanes']) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'production_to_inventory')
    const arranged = arrangeBusinessChainMap(draft, library, 'mainline', layout)
    const projected = projectBusinessChainMap(arranged, library, 'mainline')
    const graph = projectBusinessChainReading(projected, library, {
      scope: 'whole', mode: 'mainline', layout, layers: ['mainline', 'exception'],
    })
    assert.equal(graph.nodes.length, 13)
    assert.equal(graph.edges.length, 12)
    for (const direction of ['LR', 'TB']) {
      const routes = routeBusinessChainEdges(graph, direction)
      const forward = routes.find(({ from, to }) => from === adjust && to === recheck)
      const back = routes.find(({ from, to }) => from === recheck && to === adjust)
      assert.equal(forward.readingLabel, '按新计划重查')
      assert.equal(back.readingLabel, '仍需调整')
      assert.equal(forward.segments.length, 1)
      assert.doesNotMatch(forward.d, / Q /u)
      assert.equal(back.d.match(/ Q /gu).length, 2)
      const out = back.segments[1]
      const straight = forward.segments[0]
      assert.equal(out.horizontal, straight.horizontal)
      assert(out.horizontal ? out.start.y < straight.start.y - 20 : out.start.x < straight.start.x - 20)
      if (layout === 'flow') assert(routes.filter((edge) => edge !== back).every((edge) => edge.segments.length === 1))
    }
  }
})

test('生产明细沿物料齐套结果回接，保留两段方向和条件', () => {
  const labels = ['复查物料齐套', '物料齐套结果', '调整数量或换料']
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'production_to_inventory')
  for (const layout of ['flow', 'lanes']) {
    const mode = 'all'
    const projected = projectBusinessChainMap(arrangeBusinessChainMap(draft, library, mode, layout), library, mode)
    const graph = projectBusinessChainReading(projected, library, { scope: 'whole', mode, layout, layers: ['mainline', 'exception'] })
    for (const direction of ['LR', 'TB']) {
      const routes = routeBusinessChainEdges(graph, direction).filter(({ loopDirection }) => loopDirection === 'return')
      assert.equal(routes.length, 2)
      for (const [index, from] of labels.slice(0, -1).entries()) {
        const route = routes.find((edge) => library.byId.get(edge.from).label === from)
        assert.equal(library.byId.get(route.to).label, labels[index + 1])
        const ends = graph.nodes.filter(({ id }) => id === route.from || id === route.to)
          .map((node) => orientBusinessChainPoint(node, direction))
        const left = Math.min(...ends.map(({ x }) => x))
        const top = Math.min(...ends.map(({ y }) => y))
        const right = Math.max(...ends.map(({ x }) => x)) + CHAIN_DESIGN_NODE_SIZE.width
        const bottom = Math.max(...ends.map(({ y }) => y)) + CHAIN_DESIGN_NODE_SIZE.height
        assert(route.segments.some(({ start, horizontal }) => horizontal
          ? start.y < top || start.y > bottom : start.x < left || start.x > right), `${layout} ${direction} ${from}`)
        assert.equal(route.paths.length, 1)
        assert.equal(route.readingLabel, index ? '仍需调整' : undefined)
      }
    }
  }
})

test('订单评审的两条同侧进线分开接入，箭头前的路径不交叉', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'sales_to_production')
  const mode = 'all'
  const layout = 'lanes'
  const projected = projectBusinessChainMap(arrangeBusinessChainMap(draft, library, mode, layout), library, mode)
  const graph = projectBusinessChainReading(projected, library, {
    scope: 'whole', mode, layout, layers: ['mainline', 'exception'],
  })
  for (const direction of ['LR', 'TB']) {
    const routes = routeBusinessChainEdges(graph, direction)
    const find = (name) => routes.find(({ from, to }) =>
      library.byId.get(from).label === name && library.byId.get(to).label === '订单评审')
    const main = find('生效销售订单')
    const engineering = find('工程资料')
    const a = main.segments.at(-1).end
    const b = engineering.segments.at(-1).end
    const axis = direction === 'LR' ? 'x' : 'y'
    const offset = direction === 'LR' ? 'y' : 'x'
    assert.equal(a[axis], b[axis], `${direction} 两个箭头接在同一侧`)
    assert(b[offset] > a[offset], `${direction} 工程支路贴近来向的接点`)
    assert(!main.segments.some((first) => engineering.segments.some((second) => segmentsCross(first, second))), direction)
  }
})

test('财务全量关系的泳道把长平行线拉开并保留独立出口', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'finance_payment_and_reversal')
  const projected = projectBusinessChainMap(arrangeBusinessChainMap(draft, library, 'all', 'lanes'), library, 'all')
  const graph = projectBusinessChainReading(projected, library, {
    scope: 'whole', mode: 'all', layout: 'lanes', layers: ['mainline', 'exception', 'correction'],
  })
  for (const direction of ['LR', 'TB']) {
    const routes = routeBusinessChainEdges(graph, direction)
    assert.equal(routes.length, 30)
    const outlets = routes.filter((edge) => edge.from === 'node:finance_credit_note')
    assert.equal(outlets.length, 3)
    assert.equal(new Set(outlets.map(({ segments }) => JSON.stringify(segments[0].start))).size, 3)
    for (const [index, route] of routes.entries()) {
      for (const other of routes.slice(index + 1)) {
        for (const a of route.segments) { for (const b of other.segments) {
          if (a.horizontal !== b.horizontal) continue
          const along = a.horizontal ? 'x' : 'y'
          const across = a.horizontal ? 'y' : 'x'
          const unit = (axis) => direction === 'LR' ? 1 : axis === 'x' ? 2 : 0.5
          const low = Math.max(Math.min(a.start[along], a.end[along]), Math.min(b.start[along], b.end[along]))
          const high = Math.min(Math.max(a.start[along], a.end[along]), Math.max(b.start[along], b.end[along]))
          if (high - low >= 24 * unit(along)) {
            assert(Math.abs(a.start[across] - b.start[across]) >= 16 * unit(across), `${direction} ${route.key} 与 ${other.key}`)
          }
        } }
      }
    }
  }
})

test('交叉只断一侧，按关系与长度保留优先线，接近箭头时换边', () => {
  const short = ['short', [[0, 60], [100, 60]]]
  const long = ['long', [[50, 0], [50, 140]]]
  for (const direction of ['LR', 'TB']) {
    const [main, branch] = fixtureRoutes([short, long], direction)
    assert.equal(main.paintD, undefined)
    assert.equal(branch.paintD.match(/\bM /gu).length, 2)
    assert.equal(branch.d.match(/\bM /gu).length, 1)
    assert.equal(branch.paintD.split(/ [HVQ] /u).at(-1), branch.d.split(/ [HVQ] /u).at(-1))
  }
  const [lower, higher] = fixtureRoutes([[...short, 'exception'], long])
  assert(lower.paintD)
  assert.equal(higher.paintD, undefined)

  const [horizontal, vertical] = fixtureRoutes([
    ['long', [[0, 60], [306, 60]]],
    ['short', [[300, 0], [300, 120]]],
  ])
  assert.equal(horizontal.paintD, undefined, '最后六单位需要留给箭头')
  assert(vertical.paintD, '短线有足够空间时可换边')
})

test('同一点有多条线时保持同一方向连续，端点接触和共线不留断口', () => {
  const main = ['a', [[0, 50], [100, 50]]]
  const cross = ['b', [[50, 0], [50, 100]]]
  const parallel = ['c', [[20, 50], [80, 50]]]
  const triple = fixtureRoutes([main, cross, parallel])
  assert.deepEqual(triple.filter(({ paintD }) => paintD).map(({ key }) => key), ['b'])
  const [first, second] = fixtureRoutes([cross, main])
  assert(first.paintD, '等长按关系键保持稳定')
  assert.equal(second.paintD, undefined)
  const corner = ['end', [[100, 50], [100, 100]]]
  assert(fixtureRoutes([main, parallel, corner]).every(({ paintD }) => !paintD))
})

test('圆角相交保留一侧完整原线，另一侧的断口保持原曲线和终点', () => {
  const bend = ['a', [[0, 40], [40, 40], [40, 0]]]
  for (const x of [34, 37]) {
    const [upper, lower] = fixtureRoutes([bend, ['b', [[x, 0], [x, 100]]]])
    assert.equal(upper.paintD, undefined)
    assert.equal(upper.d, 'M 0 40 H 34 Q 40 40 40 34 V 0')
    assert.equal(lower.paintD.match(/\bM /gu).length, 2)
    assert(lower.paintD.endsWith(' V 100'))
  }
  const [upper, lower] = fixtureRoutes([bend, ['b', [[34, 0], [34, 43], [100, 43]]]])
  assert.equal(upper.paintD, undefined)
  assert.equal(lower.d, 'M 34 0 V 37 Q 34 43 40 43 H 100')
  assert.equal(lower.paintD.match(/\bM /gu).length, 2)
  assert(lower.paintD.endsWith(' 43 40 43 H 100'))
})

test('库存阶段的相邻交叉留出短断口，同时保留连续的来线和原箭头', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'inventory_adjustment')
  const mode = 'mainline'
  const layout = 'flow'
  const projected = projectBusinessChainMap(arrangeBusinessChainMap(draft, library, mode, layout), library, mode)
  const graph = projectBusinessChainReading(projected, library, {
    scope: 'whole', mode, layout, layers: CHAIN_READING_LAYERS.map(({ value }) => value),
  })
  const routes = routeBusinessChainEdges(graph, 'TB')
  const find = (source, target) => routes.find(({ from, to }) =>
    library.byId.get(from).label === source && library.byId.get(to).label === target)
  const adjusted = find('取消已过账库存操作', '提交人工库存调整')
  const rejected = find('驳回人工库存调整', '调拨确认过账')
  assert.equal(adjusted.d.match(/\bM /gu).length, 1)
  assert.equal(adjusted.paintD.match(/\bM /gu).length, 3, '保留原断口并补上近邻处的非对称断口')
  assert.equal(rejected.paintD.match(/\bM /gu).length, 3, '相邻的已开口关系仍使用原来的断口')
  for (const { d, paintD } of [adjusted, rejected]) {
    assert.equal(paintD.split(/ [HVQ] /u).at(-1), d.split(/ [HVQ] /u).at(-1))
  }
})

test('密集全图避让交叉并控制绕行，断口保留连续命中路径', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'all')
  const mode = 'all'
  const layout = 'lanes'
  const projected = projectBusinessChainMap(arrangeBusinessChainMap(draft, library, mode, layout), library, mode)
  const graph = projectBusinessChainReading(projected, library, {
    scope: 'whole', mode, layout, layers: CHAIN_READING_LAYERS.map(({ value }) => value), viewportSize: { width: 1280, height: 720 },
  })
  const routes = routeBusinessChainEdges(graph)
  assert.equal(routes.length, 206, '完整图仅走登记边，收付款审批须经过执行交接')
  let count = 0
  let length = 0
  for (const [index, route] of routes.entries()) {
    for (const segment of route.segments) {
      length += segment.length
      for (const other of routes.slice(index + 1)) count += other.segments.filter((part) => segmentsCross(part, segment)).length
    }
  }
  assert(count < 60, `交叉 ${count} 次`)
  assert(length < 65000, `走线长度 ${length}`)
  const gapped = routes.filter(({ paintD }) => paintD)
  assert(gapped.length > 0)
  for (const { d, paintD } of gapped) {
    assert.equal(d.match(/\bM /gu).length, 1)
    assert(paintD.match(/\bM /gu).length > 1)
    assert.equal(paintD.split(/ [HVQ] /u).at(-1), d.split(/ [HVQ] /u).at(-1))
  }
})
