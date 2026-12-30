import test from 'node:test'
import assert from 'node:assert/strict'
import { inspectDrawing } from '../../../scripts/style-l1/diagramGeometryChecks.mjs'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { buildBusinessChainDesignLibrary, emptyBusinessChainDraft, parseBusinessChainDraft } from './devBusinessChainDesign.mjs'
import { arrangeBusinessChainMap, showBusinessChainWhole, projectBusinessChainMap } from './devBusinessChainMap.mjs'
import { businessChainDrawing, singleChainDrawing, projectBusinessChainDrawing } from './devBusinessChainNotation.mjs'
import { CHAIN_ARROW_SIZE, CHAIN_DESIGN_NODE_SIZE, businessChainEdgeLabel, orientBusinessChainPoint, placeBusinessChainLabel, routeBusinessChainEdges } from './devBusinessChainDesignView.mjs'
import {
  CHAIN_READING_LAYERS,
  businessChainBaseLayer,
  businessChainWireKind,
  businessChainCanvasLayers,
  businessChainReadingFit,
  businessChainReadingDirection,
  fitBusinessChainBounds,
  businessChainStepLayer,
  businessChainRelationLayer,
  describeBusinessChainReading,
  businessChainApprovalChoices,
  businessChainApprovalReading,
  arrangeBusinessChainReading,
  arrangeReadingGroups,
  arrangeBusinessChainOverview,
  businessChainLaneBands,
  businessChainHandoffView,
  businessChainHandoffs,
  businessChainHandoffPeer,
  businessChainOverviewBands,
  businessChainOverviewMainRelations,
  groupBusinessChainHandoffs,
  projectBusinessChainReading,
} from './devBusinessChainReading.mjs'

const library = buildBusinessChainDesignLibrary(catalog)

test('单链只在全量难以读清且主关系层确实能减少内容时折叠', () => {
  const check = (chainKey, viewportSize) => {
    const layout = 'lanes'
    const graph = projectBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, chainKey), library, 'all', { automaticLayout: true })
    const allLayers = businessChainCanvasLayers(graph, library, businessChainHandoffs(catalog, chainKey), true).map(({ value }) => value)
    const baseLayers = [businessChainBaseLayer(library.chainDefinitions.get(chainKey))]
    const { focus } = businessChainReadingFit(graph, library, {
      baseLayers,
      allLayers,
      layout,
      direction: 'LR',
      viewportSize,
    })
    const reading = projectBusinessChainReading(graph, library, {
      scope: 'whole', mode: 'all', layout, layers: focus ? baseLayers : allLayers,
    })
    return [focus, reading.nodes.length, reading.edges.length]
  }
  for (const viewport of [{ width: 1686, height: 680 }, { width: 1046, height: 580 }]) {
    assert.deepEqual(check('finance_payment_and_reversal', viewport), [true, 16, 18])
    assert.deepEqual(check('purchase_quality_disposition', viewport), [false, 9, 8])
  }
  assert.deepEqual(check('finance_payment_and_reversal', { width: 3900, height: 2400 }), [false, 23, 30])
})

test('全图按视口换行，分区次序、链内节点坐标和关系保持一致', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'all')
  const projected = projectBusinessChainMap(draft, library, 'all')
  const options = { scope: 'whole', mode: 'all', layout: 'lanes', layers: CHAIN_READING_LAYERS.map(({ value }) => value) }
  const wide = projectBusinessChainReading(projected, library, { ...options, viewportSize: { width: 1686, height: 689 }, direction: 'LR' })
  const narrow = projectBusinessChainReading(projected, library, { ...options, viewportSize: { width: 480, height: 680 }, direction: 'LR' })
  const rotated = projectBusinessChainReading(projected, library, { ...options, viewportSize: { width: 1686, height: 689 }, direction: 'TB' })
  const lineCount = (graph) => new Set(graph.sections.map(({ frame }) => frame.y)).size
  const coordinates = ({ sections }) => sections.map(({ key, nodes }) => {
    const origin = nodes[0]
    return { key, nodes: nodes.map(({ id, x, y }) => [id, x - origin.x, y - origin.y]) }
  })
  assert(lineCount(wide) < lineCount(narrow))
  assert.deepEqual(coordinates(wide), coordinates(narrow))
  assert.deepEqual(coordinates(wide), coordinates(rotated))
  assert.deepEqual(wide.edges, rotated.edges)
})

// Include each rounded bend's entire control box. This catches crossings and
// shared runs at joins as well as intersections in the middle of a straight.
function assertSeparateRoutes(routes, context) {
  const boxes = []
  const numbers = new Set()
  for (const route of routes) {
    assert.equal(route.paintD, undefined, `${context} 不依赖交叉处遮断`)
    assert.equal(route.d.match(/\bM /gu).length, route.continuation ? 2 : 1)
    if (route.continuation) {
      const { number, ports } = route.continuation
      assert(!numbers.has(number))
      numbers.add(number)
      assert.deepEqual(ports, [route.segments[0].end, route.segments[1].start])
    }
    const check = (a, b) => {
      const left = Math.min(a.x, b.x)
      const right = Math.max(a.x, b.x)
      const top = Math.min(a.y, b.y)
      const bottom = Math.max(a.y, b.y)
      const conflict = boxes.find((box) => box.key !== route.key && left <= box.right && right >= box.left && top <= box.bottom && bottom >= box.top)
      assert(!conflict, `${context} ${route.key} 与 ${conflict?.key} 交叉或重合`)
      boxes.push({ left, right, top, bottom, key: route.key })
    }
    for (const [i, segment] of route.segments.entries()) {
      check(segment.start, segment.end)
      if (i && !route.continuation) check(route.segments[i - 1].end, segment.start)
    }
  }
}

// 独立于布局配置列出办理顺序。只核对位置，不从同行推导顺序流。
const readingAxes = {
  sales_to_production: [
    ['submit_sales_order', 'order_approval', 'activate_sales_order', 'order_review', 'end',
      'sales_acceptance:requires:effective_bom'],
    ['effective_bom:creates_source:production_order:create', 'effective_bom:creates_source:production_order:release'],
    ['action:effective_bom:calls_domain_command:material_request:prepare',
      'action:effective_bom:calls_domain_command:material_request:SUBMITTED->BOSS_APPROVED',
      'action:effective_bom:calls_domain_command:material_request:BOSS_APPROVED->APPROVED',
      'material_request:creates_source:generated_purchase_order'],
  ],
  purchase_to_inventory: [
    ['submit_purchase_order', 'purchase_order_approval', 'approve_purchase_order', 'end',
      'purchase_approval:creates_fact_draft:purchase_receipt', 'purchase_receipt:creates_fact_draft:purchase_quality',
      'purchase_quality:posts_fact:purchase_accepted', 'purchase_accepted:posts_fact:purchase_lot',
      'purchase_lot:creates_fact_draft:purchase_payable_draft', 'purchase_payable_draft:posts_fact:purchase_payable'],
    ['purchase_quality:creates_fact_draft:purchase_quality_correction',
      'purchase_quality_correction:posts_fact:purchase_accepted'],
  ],
  production_to_inventory: [
    ['released_production_order:derives:production_preparation',
      'production_preparation:creates_fact_draft:production_material_issue',
      'production_material_issue:posts_fact:issued_material', 'released_production_order:posts_fact:wip_batch',
      'wip_batch:requires:finished_quality', 'wip_batch:posts_fact:production_completion:create',
      'wip_batch:posts_fact:production_completion:post', 'packaging_confirmation:posts_fact:packaging_execution:start',
      'packaging_confirmation:posts_fact:packaging_execution:complete'],
    ['wip_batch:creates_fact_draft:production_material_return',
      'production_material_return:posts_fact:returned_material_stock'],
  ],
  outsourcing_to_inventory: [
    ['outsourcing_order:posts_fact:outsourcing_issue:submit', 'outsourcing_order:posts_fact:outsourcing_issue:confirm',
      'outsourcing_order:posts_fact:outsourcing_issue:create', 'outsourcing_order:posts_fact:outsourcing_issue:post',
      'outsourcing_issue:returns:outsourcing_return:create', 'outsourcing_issue:returns:outsourcing_return:post',
      'outsourcing_return:creates_fact_draft:outsourcing_quality',
      'outsourcing_quality:posts_fact:outsourcing_lot:submit', 'outsourcing_quality:posts_fact:outsourcing_lot:pass',
      'outsourcing_lot:creates_fact_draft:outsourcing_payable_draft',
      'outsourcing_payable_draft:posts_fact:outsourcing_payable'],
    ['outsourcing_order:posts_fact:outsourcing_stage:receive', 'outsourcing_order:posts_fact:outsourcing_stage:quality',
      'outsourcing_stage:creates_fact_draft:outsourcing_payable_draft'],
  ],
  delivery_to_settlement: [
    ['shipment_draft:starts_process:shipment_release_process', 'shipment_finance_approval', 'shipment_finance_release',
      'end', 'shipment_release:posts_fact:shipped'],
    ['shipped:creates_fact_draft:receivable_draft:receivable', 'receivable_draft:posts_fact:receivable:receivable'],
    ['shipped:creates_fact_draft:receivable_draft:invoice', 'receivable_draft:posts_fact:receivable:invoice'],
  ],
  finance_payment_and_reversal: [
    ['payment_order:starts_process:finance_payment_process:create',
      'payment_order:starts_process:finance_payment_process:submit', 'finance_payment_approval',
      'approve_finance_payment', 'finance_payment_execution', 'post_finance_payment', 'end'],
  ],
  inventory_adjustment: [
    ['submit_inventory_adjustment', 'inventory_adjustment_approval', 'approve_inventory_adjustment',
      'inventory_adjustment_execution', 'post_inventory_adjustment', 'end'],
  ],
  production_exception: [
    ['production_exception_decision:starts_process:production_exception_process',
      'production_exception_decision_approval', 'approve_production_exception', 'production_exception_execution',
      'execute_production_exception', 'end'],
    ['warehouse_exception_execution', 'execute_warehouse_production_exception', 'warehouse_exception_end'],
  ],
  purchase_quality_disposition: [
    ['rejected_purchase_quality:creates_fact_draft:purchase_disposition',
      'purchase_disposition:returns:vendor_return_result',
      'purchase_disposition:creates_fact_draft:replacement_receipt',
      'replacement_receipt:creates_fact_draft:replacement_quality'],
  ],
  outsourcing_quality_disposition: [
    ['rejected_outsourcing_quality:creates_fact_draft:outsourcing_disposition',
      'outsourcing_disposition:returns:outsourcing_correction'],
  ],
  purchase_posting_corrections: [
    ['posted_purchase_receipt:returns:purchase_return_correction',
      'purchase_return_correction:posts_fact:corrected_purchase_inventory',
      'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance'],
    ['posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction',
      'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory',
      'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment'],
  ],
}

// 折叠后按原始片段认定回接。退货、回货、驳回等仍要正向排布。
const feedbackTargets = new Map([
  ['production_plan_adjustment:returns:production_preparation', 'production_preparation'],
  ['verified_production_rework:reworks:wip_batch', 'wip_batch'],
  ['returned_material_stock:reverses:production_material_return', 'production_material_return'],
  ['finance_allocation', 'open_finance_fact'],
  ['finance_credit_note', 'open_finance_fact'],
  ['finance_allocation:reverses:finance_payment', 'finance_payment'],
  ['finance_payment:reverses:open_finance_fact', 'open_finance_fact'],
  ['finance_credit_note:reverses:open_finance_fact', 'open_finance_fact'],
  ['finance_payment:starts_process:finance_payment_process:create', 'payment_order:starts_process:finance_payment_process:submit'],
  ['adjusted_inventory_lot:reverses:inventory_operation', 'inventory_operation'],
  ['reject_inventory_adjustment', 'inventory_operation'],
  ['purchase_return_correction:reverses:posted_purchase_receipt', 'posted_purchase_receipt'],
  ['purchase_adjustment_correction:reverses:posted_purchase_receipt', 'posted_purchase_receipt'],
])

function assertReadingOrder(graph, key, layout, full, context, detail) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const item = (id) => library.byId.get(id)
  const source = (id) => item(id).source.key
  for (const { from, to, paths } of graph.edges) {
    if (nodes.get(to).x >= nodes.get(from).x) continue
    assert(paths.length && paths.every((path) => path.some((part) =>
      feedbackTargets.get(source(part.from)) === source(part.to))), `${context} BACK_X ${from} → ${to}`)
  }
  const byKey = new Map(nodes)
  for (const [id, node] of nodes) {
    // 同名的执行任务与结果按任务核对主轴，结果仍可通过完整 ID 查阅。
    if (item(id).processNode || !byKey.has(source(id))) byKey.set(source(id), node)
  }
  const axes = readingAxes[key].map((axis) => axis.map((id) => byKey.get(id)))
  for (const axis of axes) {
    if (full) assert(axis.every(Boolean), `${context} 主轴缺少登记节点`)
    // 分层隐藏中间节点时仍按原序核对，跨岗只在阶段排布要求同高。
    for (const [i, node] of axis.entries()) {
      if (!node) continue
      const previous = axis.slice(0, i).findLast(Boolean)
      if (!previous || (layout === 'lanes' && item(previous.id).domain !== item(node.id).domain)) continue
      assert.equal(node.y, previous.y, `${context} 拆行 ${previous.id} → ${node.id}`)
      assert(node.x > previous.x, `${context} 办理次序 ${previous.id} → ${node.id}`)
    }
  }
  if (layout === 'lanes') {
    // 跨轨进入同一部门的后续步骤，不能被主轴分段掩盖。
    const handoffs = [
      ['sales_acceptance:requires:effective_bom', 'action:effective_bom:calls_domain_command:material_request:prepare'],
      ['shipment_release', 'shipment_release:posts_fact:shipped'],
      ['released_production_order:requires:packaging_confirmation', 'packaging_confirmation:posts_fact:packaging_execution:start'],
      ['wip_batch:requires:finished_quality', 'finished_quality:requires:packaging_execution'],
      ['wip_batch:posts_fact:production_completion:post', 'finished_goods_lot:requires:packaging_execution'],
    ]
    for (const [a, b] of handoffs) {
      if (byKey.has(a) && byKey.has(b)) assert.equal(byKey.get(a).y, byKey.get(b).y, `${context} ${a} → ${b}`)
    }
    return
  }
  const [main, upper, lower] = axes
  const middle = main.find(Boolean)
  const symmetric = (a, b) => {
    if (!a || !b || !middle) return
    assert.equal(a.x, b.x, context)
    assert(a.y < middle.y && b.y > middle.y, context)
    assert.equal(middle.y - a.y, b.y - middle.y, context)
  }
  if (key === 'sales_to_production' || key === 'delivery_to_settlement') {
    upper.forEach((node, i) => symmetric(node, lower[i]))
  }
  if (key === 'production_to_inventory') {
    symmetric(byKey.get('released_production_order:requires:packaging_confirmation'),
      byKey.get('finished_quality:requires:packaging_execution'))
  }
  if (key === 'purchase_posting_corrections') {
    main.forEach((node, i) => {
      if (!node || !upper[i]) return
      assert.equal(node.x, upper[i].x, context)
      assert(node.y < upper[i].y, context)
    })
  }
  const transfer = byKey.get('inventory_operation:posts_fact:adjusted_inventory_lot')
  if (transfer && middle) assert(transfer.y > middle.y, context)
  if (key === 'production_exception' && full) {
    assert(middle.y < upper[0].y, context)
    assert(byKey.get('over_issue_end').y < middle.y && byKey.get('reject_production_exception').y < middle.y, context)
  }
  if (!full) return
  // 同一办理列的产出下挂，不能靠把所有单据串在右侧满足横向单调。
  const companions = {
    outsourcing_to_inventory: ['outsourcing_order', null, null, 'outsourcing_issue', null, 'outsourcing_return',
      'outsourcing_quality', null, 'outsourcing_lot', 'outsourcing_payable_draft', 'outsourcing_payable'],
    production_to_inventory: ['production_preparation', 'production_material_issue', 'issued_material', 'wip_batch',
      'finished_quality', null, 'production_completion', null, 'packaging_execution'],
    purchase_to_inventory: ['purchase_order', null, null, null, 'purchase_receipt', 'purchase_quality',
      'purchase_accepted', 'purchase_lot', 'purchase_payable_draft', 'purchase_payable'],
    delivery_to_settlement: ['shipment_draft', null, 'shipment_release', null, 'shipped'],
    inventory_adjustment: ['inventory_operation', null, null, null, 'adjusted_inventory_lot'],
    sales_to_production: ['sales_order', null, null, null, null, 'effective_bom'],
    finance_payment_and_reversal: ['payment_order', null, null, null, null, 'finance_payment'],
    production_exception: ['production_exception_decision'],
    outsourcing_quality_disposition: ['outsourcing_disposition', 'outsourcing_correction'],
    purchase_quality_disposition: ['purchase_disposition', 'vendor_return_result', 'replacement_receipt', 'replacement_quality'],
    purchase_posting_corrections: ['purchase_return_correction', 'corrected_purchase_inventory', 'corrected_purchase_finance'],
  }
  for (const [i, record] of (detail ? companions[key] : []).entries()) {
    if (!record) continue
    const node = byKey.get(record)
    assert(node, `${context} 缺少 ${record}`)
    assert.equal(node.x, main[i].x, `${context} ${record}`)
    assert(node.y > main[i].y, `${context} ${record}`)
  }
  if (detail) {
    for (const [action, record] of [
      ['released_production_order:requires:packaging_confirmation', 'packaging_confirmation'],
      ['wip_batch:creates_fact_draft:production_material_return', 'production_material_return'],
      ['production_material_return:posts_fact:returned_material_stock', 'returned_material_stock'],
      ['posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction', 'purchase_adjustment_correction'],
      ['corrected_purchase_inventory:posts_fact:purchase_finance_adjustment', 'purchase_finance_adjustment'],
      ['shipped:creates_fact_draft:receivable_draft:receivable', 'document:receivable:draft'],
      ['receivable_draft:posts_fact:receivable:receivable', 'document:receivable:posted'],
      ['shipped:creates_fact_draft:receivable_draft:invoice', 'document:invoice:draft'],
      ['receivable_draft:posts_fact:receivable:invoice', 'document:invoice:posted'],
    ]) {
      if (!byKey.has(action)) continue
      assert.equal(byKey.get(record).x, byKey.get(action).x, `${context} ${record}`)
      assert(byKey.get(record).y > byKey.get(action).y, `${context} ${record}`)
    }
  }
  const columns = new Set(graph.nodes.map(({ x }) => x))
  assert(columns.size <= 11, `${context} 单据挤占办理列`)
  const bounds = graph.nodes.map((node) => ({ ...node, ...CHAIN_DESIGN_NODE_SIZE }))
  assert(fitBusinessChainBounds(bounds, { width: 1280, height: 680 }, 'fit-all').scale > 0.4, context)
}

function assertDrawingGeometry(graph, routes, direction, context) {
  const { width, height } = CHAIN_DESIGN_NODE_SIZE
  const boxes = new Map()
  for (const node of graph.nodes) {
    const { x, y } = orientBusinessChainPoint(node, direction)
    for (const [id, [left, top]] of boxes) {
      assert(Math.abs(x - left) >= width || Math.abs(y - top) >= height, `${context} 节点重叠 ${id} / ${node.id}`)
    }
    boxes.set(node.id, [x, y, x + width, y + height])
  }
  const attached = (id, { x, y }) => {
    const [l, t, r, b] = boxes.get(id)
    assert(((x === l || x === r) && y >= t && y <= b) ||
      ((y === t || y === b) && x >= l && x <= r), `${context} 端点脱离 ${id}`)
  }
  assert.deepEqual(routes.map((edge) => edge.key), graph.edges.map((edge) => edge.key), context)
  const edges = routes.map(({ key: id, d, from, to, continuation, segments, flowOrigin }) => {
    attached(from, segments[0].start)
    attached(to, segments.at(-1).end)
    return { id, d, continuation, marker: [flowOrigin ? 14 : 0, CHAIN_ARROW_SIZE] }
  })
  assert.deepEqual(inspectDrawing({ nodes: [...boxes.values()], edges, labels: 0 }), [], context)
}

function verifyReadingMatrix() {
  const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
  let views = 0
  let relationships = 0
  for (const { value: key } of library.chains) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, key)
    const base = businessChainBaseLayer(library.chainDefinitions.get(key))
    for (const layout of ['flow', 'lanes']) {
      for (const mode of ['mainline', 'all']) {
        const raw = projectBusinessChainMap({ ...draft, presentation: { layout } }, library, mode, { automaticLayout: true })
        // 专项链自身以异常或纠正为基础层，不能把空画布算成通过。
        for (const visible of [[base], [base, 'exception'], layers]) {
          for (const direction of ['LR', 'TB']) {
            const context = [key, mode, visible.join('+'), layout, direction].join('/')
            const graph = projectBusinessChainDrawing(raw, library, {
              scope: 'whole', mode, layout, direction, layers: visible, viewportSize: { width: 1280, height: 680 },
            })
            assert(graph.nodes.length && graph.edges.length, context)
            const routes = routeBusinessChainEdges(graph, direction)
            assertSeparateRoutes(routes, context)
            assertDrawingGeometry(graph, routes, direction, context)
            if (direction === 'LR') assertReadingOrder(graph, key, layout, visible === layers, context, mode === 'all')
            views++
            relationships += routes.length
          }
        }
      }
    }
  }
  assert.equal(views, 264)
  console.log(`[chain-geometry] views=${views} relationships=${relationships}`)
}

test('11 条单链两种粒度、三层范围、两种布局与方向的主轴和走线', verifyReadingMatrix)

test('全 11 链与全图的两粒度、两布局和两方向保留登记路径与标签语义', () => {
  const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
  let views = 0
  let relationships = 0
  for (const key of [...library.chains.map(({ value }) => value), 'all']) {
    for (const mode of ['mainline', 'all']) {
      for (const layout of ['lanes', 'flow']) {
        const draft = arrangeBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, key), library, mode, layout)
        const projected = projectBusinessChainMap(draft, library, mode)
        const graph = projectBusinessChainReading(projected, library, { scope: 'whole', mode, layout, layers })
        assert.deepEqual(graph.edges, projected.edges, `${key}/${mode}/${layout}`)
        if (key === 'all') {
          const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
          const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
          for (const edge of graph.edges) {
            if (graph.continuations.has(edge.key)) continue
            const points = graph.routePoints.get(edge.key)
            const length = points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0)
            assert(length <= distance(nodes.get(edge.from), nodes.get(edge.to)) + 320, `绕行过长 ${edge.key}`)
          }
        }
        for (const direction of ['LR', 'TB']) {
          const routes = routeBusinessChainEdges(graph, direction)
          const context = [key, mode, layout, direction].join('/')
          assertSeparateRoutes(routes, context)
          const pairs = routes.filter((route) => route.continuation)
          // Six condensed finance steps have 14 distinct undirected pairs.
          // A simple planar graph on six vertices has at most 12.
          const condensedFinance = mode === 'mainline' && ['finance_payment_and_reversal', 'all'].includes(key)
          assert.equal(pairs.length, condensedFinance ? 2 : 0, context)
          assert(pairs.every(({ from }) => library.byId.get(from).chainKey === 'finance_payment_and_reversal'), context)
          for (const edge of routes) {
            const label = businessChainEdgeLabel(edge)
            assert.notEqual(label, '前置条件', edge.key)
            if (edge.branchLabel) assert.equal(label, edge.branchLabel, edge.key)
            assert.doesNotMatch(edge.d, /NaN|Infinity/u, edge.key)
            assert(edge.segments.every(({ start, end }) => start.x === end.x || start.y === end.y), edge.key)
            relationships++
          }
          views++
        }
      }
    }
  }
  assert.equal(views, 96)
  console.log(`[approval-capsule-matrix] views=${views} relationships=${relationships}`)
})

test('审批出口在两种自动排布中留出标签和箭头的直段，保留人工坐标', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'inventory_adjustment')
  for (const layout of ['lanes', 'flow']) {
    const arranged = arrangeBusinessChainMap(draft, library, 'all', layout)
    const full = projectBusinessChainMap(arranged, library, 'all')
    const before = structuredClone(full)
    const options = { scope: 'whole', mode: 'all', layout, layers: ['mainline'] }
    const view = projectBusinessChainReading(full, library, options)
    assert.deepEqual(full, before)
    for (const direction of ['LR', 'TB']) {
      const approval = routeBusinessChainEdges(view, direction).find(({ branchLabel }) => branchLabel === '通过')
      assert.equal(approval.segments.length, 1, `${layout} ${direction}`)
      assert(placeBusinessChainLabel(approval.segments, 44, 28, []), `${layout} ${direction}`)
    }
    const approval = view.edges.find(({ branchLabel }) => branchLabel === '通过')
    const { from, to } = approval
    const manual = { ...full, nodes: full.nodes.map((node) => node.id === from ? { ...node, manual: true } : node) }
    const manualView = projectBusinessChainReading(manual, library, options)
    for (const id of [from, to]) assert.deepEqual(manualView.nodes.find((node) => node.id === id), manual.nodes.find((node) => node.id === id))
  }
})

test('单领域库存审批切回泳道横排，多岗位长链仍可纵向同屏读完各泳道', () => {
  const choose = (key, layout, width, height) => {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, key)
    draft.presentation = { mode: 'all', layout }
    const graph = singleChainDrawing(draft, library, 'all')
    const allLayers = CHAIN_READING_LAYERS.map(({ value }) => value)
    const direction = businessChainReadingDirection(graph, library, {
      layout, viewportSize: { width, height }, allLayers,
    })
    return { graph, direction, layers: allLayers }
  }
  const { graph, direction, layers } = choose('inventory_adjustment', 'lanes', 1046, 470)
  assert.equal(direction, 'LR')
  const view = projectBusinessChainDrawing(graph, library, { scope: 'whole', mode: 'all', layout: 'lanes', layers, direction })
  for (const axis of ['LR', 'TB']) {
    const approval = routeBusinessChainEdges(view, axis).find((edge) => edge.branchLabel === '通过')
    assert.equal(approval.segments.length, 1)
    assert.equal(approval.segments[0].horizontal, axis === 'LR')
    assert(placeBusinessChainLabel(approval.segments, 44, 28, [], 9.45))
  }
  assert.equal(choose('inventory_adjustment', 'lanes', 820, 520).direction, 'LR')
  assert.equal(choose('inventory_adjustment', 'lanes', 680, 820).direction, 'TB')
  assert.equal(choose('outsourcing_to_inventory', 'lanes', 1390, 680).direction, 'TB')
  assert.equal(choose('finance_payment_and_reversal', 'flow', 1696, 700).direction, 'LR')
  assert.equal(choose('finance_payment_and_reversal', 'flow', 1046, 700).direction, 'LR')
})

test('全图分组保留两条主干并按有向关系分别统计异常去程与回接', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library)
  const reading = projectBusinessChainMap(draft, library, 'overview')
  const bands = businessChainOverviewBands(reading.nodes, library.overview)
  assert.deepEqual(bands.map(({ key }) => key), ['primary', 'supply', 'exception', 'correction'])
  assert(bands.every((band, index) => !index || bands[index - 1].y + bands[index - 1].height < band.y))
  assert.deepEqual(businessChainOverviewMainRelations(library.overview).map(({ fromChainKey, toChainKey }) => [fromChainKey, toChainKey]), [
    ['sales_to_production', 'production_to_inventory'],
    ['production_to_inventory', 'delivery_to_settlement'],
  ])
  for (const [key, peer, countUp, countDown] of [
    ['production_to_inventory', 'production_exception', 4, 1],
    ['purchase_to_inventory', 'purchase_quality_disposition', 2, 3],
  ]) {
    const relations = businessChainHandoffs(catalog, key)
    const { upstream, downstream, branches } = groupBusinessChainHandoffs(relations, key)
    assert.equal(relations.length, 7)
    assert.equal(upstream.length, countUp)
    assert.equal(downstream.length, countDown)
    assert.deepEqual(branches.get(peer).map(({ fromChainKey, toChainKey, kind }) => [fromChainKey, toChainKey, kind]), [
      [key, peer, 'branches_to'],
      [peer, key, 'returns_to'],
    ])
    for (const relation of branches.get(peer)) {
      assert.equal(businessChainHandoffPeer(relation, key), peer)
      assert.equal(businessChainHandoffPeer(relation, peer), key)
      assert.equal(businessChainHandoffPeer(relation, 'all'), undefined)
    }
  }
})

test('概览卡片调整列数和方向后，主干箭头接到完整卡片的边框', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library)
  const overview = projectBusinessChainMap(draft, library, 'overview')
  for (const [viewportWidth, direction, columns] of [[1280, 'LR', 3], [705, 'LR', 2], [390, 'LR', 1], [1280, 'TB', 3]]) {
    const graph = arrangeBusinessChainOverview(overview, library.overview, { viewportWidth, direction })
    const { width, height } = graph.nodeSize
    const nodes = new Map(graph.nodes.map((node) => [node.id, orientBusinessChainPoint(node, direction, graph.nodeSize)]))
    const primary = library.overview.lanes[0].chainKeys.map((key) => nodes.get(`map:${key}`))
    assert.equal(new Set(primary.map((point) => direction === 'TB' ? point.y : point.x)).size, columns)
    const atBorder = ({ x, y }, card) => {
      const localX = x - card.x
      const localY = y - card.y
      const tolerance = 0.01
      return localX >= -tolerance && localX <= width + tolerance &&
        localY >= -tolerance && localY <= height + tolerance &&
        [localX, width - localX, localY, height - localY].some((distance) => Math.abs(distance) <= tolerance)
    }
    for (const overviewView of ['all', ...CHAIN_READING_LAYERS.map(({ value }) => value)]) {
      const filtered = projectBusinessChainMap(draft, library, 'overview', { overviewView })
      const shown = arrangeBusinessChainOverview(filtered, library.overview, { viewportWidth, direction })
      const routes = routeBusinessChainEdges(shown, direction)
      const expected = library.overview.relations.filter((edge) => overviewView === 'all' || businessChainRelationLayer(edge) === overviewView)
      assert.deepEqual(routes.map((route) => route.key), expected.map((edge) => edge.key))
      assert(routes.every((route) => !route.continuation), '跨链关系应连续可追踪')
      assertSeparateRoutes(routes, `概览 ${overviewView} ${viewportWidth} ${direction}`)
    }
    for (const { from, to, segments } of routeBusinessChainEdges(graph, direction)) {
      assert(atBorder(segments[0].start, nodes.get(from)), `${direction} ${from}`)
      assert(atBorder(segments.at(-1).end, nodes.get(to)), `${direction} ${to}`)
    }
  }
})

test('全流程用途、入口、结果和跨链接点均引用当前目录，不补造步骤锚点', () => {
  for (const chain of catalog.businessChains) {
    const reading = describeBusinessChainReading(catalog, chain.key)
    assert.equal(reading.chain, chain)
    assert(reading.inputs.length)
    for (const input of reading.inputs) assert(chain.entryNodeKeys.includes(input.key))
    for (const output of reading.outputs) assert(chain.nodes.includes(output))
    for (const edge of reading.handoffs) assert(catalog.businessChainOverview.relations.includes(edge))
  }
  const grouped = new Map(CHAIN_READING_LAYERS.map((layer) => [layer.value, []]))
  for (const edge of catalog.businessChainOverview.relations) grouped.get(businessChainRelationLayer(edge)).push(edge)
  assert.equal(grouped.get('mainline').length, 6)
  assert.deepEqual(grouped.get('supply').map(({ fromChainKey, toChainKey }) => [fromChainKey, toChainKey]), [
    ['purchase_to_inventory', 'production_to_inventory'],
    ['outsourcing_to_inventory', 'production_to_inventory'],
  ])
  assert.equal([...grouped.values()].flat().length, catalog.businessChainOverview.relations.length)
  assert(grouped.get('exception').some((edge) => edge.kind === 'returns_to'))
})

test('选择审批驳回只展示登记的拒绝与终止路径，不能连到批准或到货', () => {
  const node = library.nodes.find((item) => item.processNode?.definitionKey === 'material_supply/purchase_order_approval' && item.processNode.nodeKey === 'submit_purchase_order')
  const [choice] = businessChainApprovalChoices(catalog, library, node)
  const overview = businessChainApprovalReading(library, choice, 'all')
  assert.equal(overview.outcome, null)
  assert.deepEqual(overview.graph.edges.filter((edge) => edge.from === choice.approval.key).map((edge) => edge.label), ['通过', '驳回'])
  assert(overview.graph.edges.every((edge) => edge.label === (edge.branchLabel || '')))
  assert(overview.graph.edges.find((edge) => edge.to === 'reject_purchase_order').warning)
  assert(overview.graph.nodes.find((item) => item.key === choice.approval.key).role.includes('老板'))
  const rejected = businessChainApprovalReading(library, choice, 'reject_purchase_order')
  assert.deepEqual(rejected.graph.nodes.map((item) => item.key), ['submit_purchase_order', 'purchase_order_approval', 'reject_purchase_order', 'purchase_order_rejected_end'])
  assert(rejected.graph.edges.every((edge) => choice.definition.edges.some((source) => source.key === edge.key)))
  assert.equal(rejected.graph.edges.some((edge) => edge.from === 'purchase_order_rejected_end'), false)
  assert.equal(rejected.nodeIds.some((id) => library.byId.get(id).label.includes('到货')), false)
  const approved = businessChainApprovalReading(library, choice, 'approve_purchase_order')
  assert(approved.graph.nodes.some((item) => item.key === 'approve_purchase_order'))
  assert.equal(approved.graph.nodes.some((item) => item.key === 'reject_purchase_order'), false)
  assert.deepEqual(new Set(overview.nodeIds), new Set([...approved.nodeIds, ...rejected.nodeIds]))
})

test('阶段排布和泳道保留全部节点与原始关系，默认位置不重叠', () => {
  let cases = 0
  for (const chain of catalog.businessChains) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.key)
    for (const mode of ['mainline', 'all']) {
      const graph = projectBusinessChainMap(draft, library, mode)
      const original = JSON.stringify(graph)
      for (const layout of ['flow', 'lanes']) {
        const positions = arrangeBusinessChainReading(graph, library, layout)
        assert.equal(positions.size, graph.nodes.length)
        const values = [...positions.values()]
        for (let i = 0; i < values.length; i++) {
          for (let j = i + 1; j < values.length; j++) {
            const a = values[i]
            const b = values[j]
            const overlaps = Math.abs(a.x - b.x) < CHAIN_DESIGN_NODE_SIZE.width && Math.abs(a.y - b.y) < CHAIN_DESIGN_NODE_SIZE.height
            assert.equal(overlaps, false, `${chain.key}/${mode}/${layout}`)
          }
        }
        assert.equal(JSON.stringify(graph), original)
        cases++
      }
    }
  }
  assert.equal(cases, 44)
})

test('单链泳道收紧空隙，只在登记的连线标签增加行距，保留列对齐和草稿坐标', () => {
  const sortedColumns = (nodes) => [...new Set(nodes.map(({ x }) => x))].sort((a, b) => a - b)
  const allLayers = CHAIN_READING_LAYERS.map(({ value }) => value)
  for (const chain of catalog.businessChains) {
    const draft = arrangeBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.key), library, 'mainline', 'lanes')
    const projected = projectBusinessChainMap(draft, library, 'mainline')
    const grouped = arrangeReadingGroups(projected, library, 'mainline', 'lanes')
    const beforeCompaction = grouped ? { ...projected, nodes: grouped } : projected
    const untouched = structuredClone(projected)
    for (const layers of [['mainline'], allLayers]) {
      const reading = projectBusinessChainReading(beforeCompaction, library, { scope: 'whole', mode: 'mainline', layers })
      const original = structuredClone(reading.nodes)
      const compact = projectBusinessChainReading(projected, library, { scope: 'whole', mode: 'mainline', layout: 'lanes', layers })
      const beforeColumns = sortedColumns(original)
      const compactColumns = sortedColumns(compact.nodes)
      assert.equal(compactColumns.length, beforeColumns.length, chain.key)
      const bands = businessChainLaneBands(compact, library).sort((a, b) => a.y - b.y)
      for (const [i, band] of bands.entries()) {
        if (i) assert.equal(band.y - bands[i - 1].y - bands[i - 1].height, 32, chain.key)
      }
      const byId = new Map(original.map((node) => [node.id, node]))
      const outletRows = new Map()
      for (const edge of reading.edges) {
        if (!businessChainEdgeLabel(edge)) continue
        const { from, to } = edge
        const a = byId.get(from)
        const b = byId.get(to)
        if (a.x !== b.x || library.byId.get(from).domain !== library.byId.get(to).domain) continue
        const row = Math.max(a.y, b.y)
        const extra = CHAIN_DESIGN_NODE_SIZE.height + 84 - Math.abs(a.y - b.y)
        outletRows.set(row, Math.max(0, extra, outletRows.get(row) || 0))
      }
      const lanes = new Map()
      for (const [i, node] of compact.nodes.entries()) {
        const { domain } = library.byId.get(node.id)
        const row = original[i].y
        assert.equal(node.id, original[i].id)
        assert.equal(node.x, compactColumns[beforeColumns.indexOf(original[i].x)])
        if (!lanes.has(domain)) lanes.set(domain, new Map())
        const rows = lanes.get(domain)
        if (rows.has(row)) assert.equal(rows.get(row), node.y, domain)
        rows.set(row, node.y)
      }
      for (const [domain, rows] of lanes) {
        const sorted = [...rows].sort(([a], [b]) => a - b)
        for (let i = 1; i < sorted.length; i++) {
          const [a, placedA] = sorted[i - 1]
          const [b, placedB] = sorted[i]
          assert.equal(placedB - placedA, b - a + (outletRows.get(b) || 0), domain)
        }
      }
      assert.deepEqual(reading.nodes, original)
      assert.deepEqual(projected, untouched)
      const manual = { ...reading, nodes: reading.nodes.map((node, i) => i ? node : { ...node, manual: true }) }
      assert.deepEqual(projectBusinessChainReading(manual, library, { scope: 'whole', mode: 'mainline', layout: 'lanes', layers: allLayers }).nodes, manual.nodes)
    }
  }
})

test('节点明细过滤分支后压缩同一泳道的空行，复原图层时保留登记图', () => {
  for (const chainKey of ['production_to_inventory', 'delivery_to_settlement']) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, chainKey)
    const graph = projectBusinessChainMap({ ...draft, presentation: { ...draft.presentation, layout: 'lanes' } }, library, 'all', { automaticLayout: true })
    const original = structuredClone(graph)
    const read = (layers) => projectBusinessChainReading(graph, library, { scope: 'whole', layout: 'lanes', mode: 'all', layers })
    const all = CHAIN_READING_LAYERS.map(({ value }) => value)
    const expanded = read(all)
    const compact = read(['mainline'])
    const before = projectBusinessChainReading(graph, library, { scope: 'whole', mode: 'all', layers: ['mainline'] })
    assert.deepEqual(compact.nodes.map(({ id }) => id), before.nodes.map(({ id }) => id))
    assert.deepEqual(compact.edges, before.edges)
    const height = (view) => Math.max(...businessChainLaneBands(view, library).map(({ height }) => height))
    assert(height(compact) < height(before), chainKey)
    assert.deepEqual(read(all), expanded)
    assert.deepEqual(graph, original)
  }
})

test('委外泳道在步骤档收掉隐藏记录的空列，节点档仍能读到记录', () => {
  const draft = arrangeBusinessChainMap(
    showBusinessChainWhole(emptyBusinessChainDraft(), library, 'outsourcing_to_inventory'),
    library,
    'mainline',
    'lanes'
  )
  const options = { scope: 'whole', layout: 'lanes', layers: CHAIN_READING_LAYERS.map(({ value }) => value) }
  const read = (mode) => projectBusinessChainReading(projectBusinessChainMap(draft, library, mode), library, { ...options, mode })
  const byLabel = (graph, label) => graph.nodes.find(({ id }) => library.byId.get(id).label === label)
  const steps = read('mainline')
  const issue = byLabel(steps, '过账委外发料')
  const receipt = byLabel(steps, '登记委外回货草稿')
  const postReceipt = byLabel(steps, '过账委外回货')
  assert.equal(receipt.x - issue.x, postReceipt.x - receipt.x)
  assert.equal(byLabel(steps, '委外发料事实'), undefined)
  assert.deepEqual(steps.edges, projectBusinessChainMap(draft, library, 'mainline').edges)

  const details = read('all')
  const vertical = projectBusinessChainReading(projectBusinessChainMap(draft, library, 'all'), library, { ...options, mode: 'all', direction: 'TB' })
  const lanes = businessChainLaneBands(vertical, library, 'TB')
  assert.equal(lanes.length, 5)
  assert(Math.max(...lanes.map((lane) => lane.x + lane.width)) - Math.min(...lanes.map((lane) => lane.x)) + 20 <= 1390)
  assert.deepEqual(vertical.edges, details.edges)
  assert.deepEqual(vertical.nodes.map(({ id }) => id), details.nodes.map(({ id }) => id))
  const fact = byLabel(details, '委外发料事实')
  assert.equal(fact.x, byLabel(details, '过账委外发料').x)
  assert.notEqual(fact.y, byLabel(details, '过账委外发料').y)
  assert(fact.x < byLabel(details, '登记委外回货草稿').x)
  assert.deepEqual(read('mainline'), steps)
})

test('查看节点的上下游时已有步骤原位保留，临时出现的节点互不遮挡', () => {
  for (const chain of catalog.businessChains) {
    const draft = arrangeBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.key), library, 'mainline', 'lanes')
    for (const mode of ['mainline', 'all']) {
      const projected = projectBusinessChainMap(draft, library, mode)
      for (const layer of ['mainline', 'exception']) {
        const options = { scope: 'whole', mode, layout: 'lanes', layers: [layer] }
        const original = projectBusinessChainReading(projected, library, options)
        for (const selected of original.nodes) {
          const inspected = projectBusinessChainReading(projected, library, { ...options, selection: { nodeId: selected.id } })
          const positions = new Map(inspected.nodes.map((node) => [node.id, node]))
          for (const node of original.nodes) assert.deepEqual(positions.get(node.id), node)
          for (const [i, node] of inspected.nodes.entries()) {
            for (const other of inspected.nodes.slice(i + 1)) {
              assert(Math.abs(node.x - other.x) >= CHAIN_DESIGN_NODE_SIZE.width || Math.abs(node.y - other.y) >= CHAIN_DESIGN_NODE_SIZE.height, `${chain.key}: ${node.id} / ${other.id}`)
            }
          }
        }
      }
    }
  }
})

test('主路径保留拆分动作，异常专题完整显示，点选与明确展开分别处理', () => {
  for (const chain of catalog.businessChains) {
    const graph = projectBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, chain.key), library, 'mainline')
    const shown = projectBusinessChainReading(graph, library, { scope: 'whole', mode: 'mainline' })
    if (chain.kind === 'exception' || chain.key === 'purchase_posting_corrections') {
      const layer = chain.kind === 'exception' ? 'exception' : 'correction'
      assert.equal(projectBusinessChainReading(graph, library, { scope: 'whole', mode: 'mainline', layers: [layer] }), graph)
      assert.equal(shown.nodes.length, 0)
      continue
    }
    assert(shown.nodes.length, chain.key)
    const normal = chain.acceptanceScenarios.find((item) => item.kind === 'happy_path')
    for (const node of graph.nodes) {
      const item = library.byId.get(node.id)
      if (businessChainStepLayer(item, library) === 'mainline' && item.steps.some((step) => step.scenarioKeys?.includes(normal.key)) && ['business_action', 'system', 'task'].includes(item.type)) {
        assert(shown.nodes.some((entry) => entry.id === node.id), item.label)
      }
    }
    assert.equal(projectBusinessChainReading(graph, library, { scope: 'local', mode: 'mainline' }), graph)
  }
  const graph = projectBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory'), library, 'mainline')
  const iqc = library.nodes.find((node) => node.label === '自动建立逐行待检 IQC').id
  const correction = library.nodes.find((node) => node.label === '创建来料纠正检验').id
  const base = { scope: 'whole', mode: 'mainline' }
  assert.equal(projectBusinessChainReading(graph, library, base).nodes.some((node) => node.id === correction), false)
  assert.equal(projectBusinessChainReading(graph, library, { ...base, selection: { nodeId: correction, detailsOnly: true } }).nodes.some((node) => node.id === correction), false)
  assert(projectBusinessChainReading(graph, library, { ...base, selection: { nodeId: iqc } }).nodes.some((node) => node.id === correction))
  assert(projectBusinessChainReading(graph, library, { ...base, expandedNodes: [correction] }).nodes.some((node) => node.id === correction))
})

test('链内异常只保留已登记的驳回方向和终点，纠正与横切独立选择', () => {
  const read = (key, layer) => projectBusinessChainReading(
    projectBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, key), library),
    library,
{ scope: 'whole', mode: 'mainline', layers: [layer] }
  )
  const purchase = read('purchase_to_inventory', 'exception')
  const edges = purchase.edges.map(({ from, to }) => [library.byId.get(from).label, library.byId.get(to).label])
  assert(edges.some(([a, b]) => a === '驳回采购订单' && b === '采购审批拒绝 · 本次结束'))
  assert(!edges.some(([a, b]) => a === '采购订单审批' && b === '批准采购订单'))
  const finance = read('finance_payment_and_reversal', 'exception')
  assert(finance.nodes.some(({ id }) => library.byId.get(id).label === '驳回收付款'))
  assert.equal(read('purchase_to_inventory', 'impact').nodes.length, 0)
  assert(read('purchase_posting_corrections', 'correction').nodes.some(({ id }) => library.byId.get(id).label === '冲正采购退货'))
})

test('最细颗粒度按可见关系保留单据、记录及终点，切换分类不改已载入图', () => {
  const key = 'sales_to_production'
  const graph = projectBusinessChainMap(showBusinessChainWhole(emptyBusinessChainDraft(), library, key), library, 'all')
  const before = structuredClone(graph)
  for (const scope of ['local', 'whole']) {
    const read = (layers) => projectBusinessChainReading(graph, library, { scope, mode: 'all', layers })
    const main = read(['mainline'])
    assert(main.nodes.some(({ id }) => id === 'node:sales_order'))
    assert(!main.nodes.some(({ id }) => id.endsWith(':sales_order_rejected_end')))
    const rejected = read(['exception'])
    assert(rejected.edges.some(({ from, to }) => from.endsWith(':reject_sales_order') && to.endsWith(':sales_order_rejected_end')))
    assert(!rejected.nodes.some(({ id }) => id.endsWith(':activate_sales_order')))
    assert.deepEqual(read([]).nodes, [])
    assert.deepEqual(read([]).edges, [])
    assert.deepEqual(read(['mainline', 'exception']), graph)
  }
  assert.deepEqual(graph, before)
})

test('保存的关系图层只影响链内阅读，概览仍原样显示分组与主干', () => {
  const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
  for (const [key, cards, lines] of [['all', 11, 2], ['purchase_to_inventory', 1, 0]]) {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, key)
    const overview = projectBusinessChainMap(draft, library, 'overview')
    for (const savedLayers of [layers, []]) {
      const result = projectBusinessChainReading(overview, library, { scope: 'whole', mode: 'overview', layers: savedLayers })
      assert.equal(result, overview)
      assert.equal(result.nodes.length, cards)
      assert.equal(result.edges.length, lines)
    }
  }
})

test('供给单独筛选已登记的链路交接，查看所有关系与导出使用同一清单', () => {
  const map = { scope: 'whole', chainKey: 'all' }
  const view = (layers) => businessChainHandoffView(catalog, library, map, 'all', layers)
  const main = view(['mainline'])
  assert(main.listedHandoffs.every(({ kind }) => kind === 'continues'))
  assert.equal(main.listedHandoffs.length, 6)
  const supply = view(['supply'])
  assert.equal(supply.listedHandoffs.length, 2)
  assert(supply.listedHandoffs.every(({ kind }) => kind === 'supplies'))
  const full = view(CHAIN_READING_LAYERS.map(({ value }) => value))
  assert.deepEqual(full.listedHandoffs, catalog.businessChainOverview.relations)
  assert.deepEqual(full.related.rows.map(({ key }) => key), full.listedHandoffs.map(({ key }) => key))
})

test('保留布局，忽略旧岗位选择、图层、缩放和偏移', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory')
  draft.presentation = { mode: 'mainline', role: 'quality', layout: 'lanes', layers: ['normal', 'exception'], viewport: { x: -37, y: 92, scale: 1.25, mode: 'manual', chainKey: null } }
  const restored = parseBusinessChainDraft(JSON.stringify(draft), library)
  assert.deepEqual(restored.presentation, { mode: 'mainline', layout: 'lanes' })
  assert.deepEqual(restored.nodes, draft.nodes)
  for (const layers of [['mainline'], ['supply'], []]) {
    const view = { ...restored, presentation: { ...restored.presentation, layers } }
    assert.deepEqual(parseBusinessChainDraft(JSON.stringify(view), library), restored)
  }
})

test('销售受理合并共同节点，保留两条路径、分支标注与原流程来源', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'sales_to_production')
  draft.presentation = { mode: 'all', layout: 'lanes' }
  const read = () => projectBusinessChainMap(draft, library, 'all')
  const combined = read()
  const node = (graph, key) => graph.nodes.find(({ id }) => library.byId.get(id).processNode?.nodeKey === key)
  const edge = (graph, from, to) => graph.edges.find((item) => item.from === node(graph, from)?.id && item.to === node(graph, to)?.id)
  const approval = node(combined, 'order_approval')
  assert.equal(approval.sourceIds.length, 2)
  assert.equal(edge(combined, 'submit_sales_order', 'order_approval').paths.length, 2)
  for (const path of combined.edges.flatMap((item) => item.paths)) {
    assert(path.every(({ from, to }) => library.byPair.has(JSON.stringify([from, to]))))
  }
  for (const [from, to] of [['order_approval', 'reject_sales_order'], ['reject_sales_order', 'sales_order_rejected_end']]) {
    const rejected = edge(combined, from, to)
    assert.equal(rejected.kind, 'exception')
    const a = node(combined, from)
    const b = node(combined, to)
    if (from === 'order_approval') {
      assert.equal(a.x, b.x)
      assert(a.y < b.y)
    } else {
      assert(a.x < b.x)
      assert.equal(a.y, b.y)
    }
  }
  assert.equal(approval.y, node(combined, 'order_review').y)
  assert.equal(edge(combined, 'activate_sales_order', 'order_review').readingLabel, '直接评审')
  assert.equal(edge(combined, 'activate_sales_order', 'engineering_data').readingLabel, '先办工程资料')
  assert.ok(edge(combined, 'engineering_data', 'order_review'))
  for (const definition of library.salesAcceptanceVariants) {
    const sources = combined.nodes.flatMap((item) => item.sourceIds || [])
      .filter((id) => library.byId.get(id).processNode.definitionKey === definition.key)
    assert.equal(sources.length, definition.nodes.length)
    const paths = combined.edges.flatMap((item) => item.paths.flat())
      .filter(({ from, to }) => sources.includes(from) && sources.includes(to))
    assert.deepEqual(new Set(paths.map(({ from, to }) => [from.split(':').at(-1), to.split(':').at(-1)].join('->'))),
      new Set(definition.edges.map((item) => item.key)))
    for (const id of sources) {
      assert.equal(combined.visibleId.get(id), combined.nodes.find((item) => item.sourceIds?.includes(id)).id)
    }
    const saved = { ...draft, presentation: { ...draft.presentation, salesAcceptanceVariant: definition.key } }
    const restored = parseBusinessChainDraft(JSON.stringify(saved), library)
    assert.deepEqual(restored.presentation, draft.presentation)
    assert.deepEqual(projectBusinessChainMap(restored, library, 'all'), combined)
  }
})

test('全图两档按链分段；还原相撞坐标时，各段卡片与泳道分别排布、来源关系可回查', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'all')
  draft.nodes = draft.nodes.map((node) => ({ ...node, x: 50, y: 50, manual: true }))
  draft.presentation = { mode: 'all', readingChain: 'sales_to_production', salesAcceptanceVariant: library.salesAcceptanceVariants[0].key }
  const restored = parseBusinessChainDraft(JSON.stringify(draft), library)
  assert.equal(Object.hasOwn(restored.presentation, 'readingChain'), false)
  for (const mode of ['mainline', 'all']) {
    const graph = projectBusinessChainMap(restored, library, mode)
    const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
    for (const layout of ['lanes', 'flow']) {
      const options = { scope: 'whole', mode, layout, layers }
      const all = projectBusinessChainReading(graph, library, options)
      assert.equal(all.nodes.filter(({ id }) => id.endsWith(':order_approval')).length, 1)
      assert(all.nodes.some(({ id }) => id.endsWith(':engineering_data')))
      assert.equal(all.sections.length, library.chains.length)
      if (layout === 'lanes') {
        for (const section of all.sections) {
          for (const direction of ['LR', 'TB']) assertLaneContainment(section, direction, section.key)
        }
      }
      assert.equal(all.nodes.length, graph.nodes.length)
      assert.deepEqual(all.edges, graph.edges)
      for (const [i, a] of all.nodes.entries()) {
        for (const b of all.nodes.slice(i + 1)) {
          assert(Math.abs(a.x - b.x) >= CHAIN_DESIGN_NODE_SIZE.width || Math.abs(a.y - b.y) >= CHAIN_DESIGN_NODE_SIZE.height, `${a.id} / ${b.id}`)
        }
      }
    }
  }
  assert(draft.nodes.every((n) => n.x === 50 && n.y === 50 && n.manual))
})

for (const layout of ['lanes', 'flow']) {
  test(`全流程同时展开全部分类时，不同关系的长线段独立可辨 ${layout}`, () => {
    const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'all')
    for (const mode of ['mainline', 'all']) {
      const graph = projectBusinessChainReading(projectBusinessChainMap(draft, library, mode), library, {
        scope: 'whole', layout, mode, layers: CHAIN_READING_LAYERS.map(({ value }) => value),
      })
      const routes = routeBusinessChainEdges(graph)
      assert(routes.some((edge) => edge.kind === 'correction') && routes.some((edge) => edge.kind === 'exception'))
      const tracks = new Map()
      for (const { key, segments } of routes) {
        for (const { horizontal, start, end } of segments) {
          const axis = horizontal ? 'x' : 'y'
          const track = horizontal ? `row:${start.y}` : `col:${start.x}`
          const low = Math.min(start[axis], end[axis])
          const high = Math.max(start[axis], end[axis])
          const occupied = tracks.get(track) || []
          for (const other of occupied) {
            const common = Math.min(high, other.high) - Math.max(low, other.low)
            assert(other.key === key || common <= 48, `${mode} ${key} / ${other.key} 共线 ${common}`)
          }
          occupied.push({ key, low, high })
          tracks.set(track, occupied)
        }
      }
    }
  })
}

test('标签页旧图层归并到单一粒度，保留方向与布局，跨概览不带回旧图层', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory')
  for (const [mode, relationLayer, expected] of [
    ['mainline', 'exception', 'exception'], ['all', 'mainline', 'mainline'],
    ['overview', 'all', 'overview'], ['exception', undefined, 'exception'],
  ]) {
    const presentation = { mode, relationLayer, layout: 'flow', direction: 'TB' }
    const restored = parseBusinessChainDraft(JSON.stringify({ ...draft, presentation }), library)
    assert.deepEqual(restored.presentation, { mode: expected, layout: 'flow', direction: 'TB' })
  }
})

test('历史显隐选择不再隐藏当前范围的异常、回接或跨链交接', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'production_to_inventory')
  const presentation = {
    mode: 'all',
    layout: 'lanes',
    layers: ['mainline'],
    relations: { main: false, exception: false, return: false },
  }
  const restored = parseBusinessChainDraft(JSON.stringify({ ...draft, presentation }), library)
  assert.deepEqual(restored.presentation, { mode: 'all', layout: 'lanes' })
  const graph = projectBusinessChainMap(restored, library, 'all', { automaticLayout: true })
  const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
  const visible = projectBusinessChainReading(graph, library, { scope: 'whole', mode: 'all', layers })
  assert.deepEqual(visible.edges, graph.edges)
  const kinds = new Set(visible.edges.map((edge) => businessChainWireKind(edge, library)))
  assert(kinds.has('exception') && kinds.has('return'))
  const handoffs = businessChainHandoffView(catalog, library, restored.map, 'all', layers)
  assert.deepEqual(handoffs.listedHandoffs, handoffs.scopeHandoffs)
})

test('四档使用登记路径，11 链和全图两种布局和方向的端点、完整范围及分轨可复核', () => {
  const layers = CHAIN_READING_LAYERS.map(({ value }) => value)
  let views = 0
  for (const key of [...library.chains.map(({ value }) => value), 'all']) {
    const original = showBusinessChainWhole(emptyBusinessChainDraft(), library, key)
    for (const layout of ['flow', 'lanes']) {
      const draft = { ...original, presentation: { layout } }
      const source = projectBusinessChainMap(draft, library, 'all', { automaticLayout: true })
      const full = businessChainDrawing(source, library, 'all')
      const overview = projectBusinessChainMap(draft, library, 'overview')
      for (const direction of ['LR', 'TB']) {
        const graph = arrangeBusinessChainOverview(overview, library.overview, { direction })
        assert.equal(graph.nodes.length, key === 'all' ? 11 : 1)
        assertSeparateRoutes(routeBusinessChainEdges(graph, direction), `${key}/overview/${layout}/${direction}`)
        views++
      }
      let previous = []
      for (const mode of ['mainline', 'exception', 'all']) {
        const projected = singleChainDrawing(draft, library, mode)
        if (key !== 'all') {
          const grain = mode === 'all' ? 'all' : 'mainline'
          const raw = projectBusinessChainMap(draft, library, grain, { automaticLayout: true })
          assert.equal(arrangeReadingGroups(raw, library, grain, layout)?.length, raw.nodes.length, key)
        }
        const ids = new Set(projected.nodes.map(({ id }) => id))
        const context = [key, mode, layout].join('/')
        assert(ids.size && previous.every((id) => ids.has(id)), context)
        previous = [...ids]
        assert.equal(projected.totalNodes, full.nodes.length)
        if (mode === 'all') {
          assert.deepEqual(projected.nodes, full.nodes)
          assert.deepEqual(projected.edges, full.edges)
        } else {
          for (const id of ids) assert(!['document', 'record', 'master'].includes(library.byId.get(id).type), context)
          const steps = businessChainDrawing(projectBusinessChainMap(draft, library, 'mainline'), library, 'mainline')
          for (const edge of steps.edges) {
            if (edge.pathKind !== 'reference' || !ids.has(edge.from) || !ids.has(edge.to)) continue
            assert(connectedSteps(projected.edges, edge.from).has(edge.to), context)
          }
          for (const edge of projected.edges) {
            assert.notEqual(edge.wireKind, 'dataAssociation', context)
            if (edge.wireKind === 'directedAssociation' && edge.pathKind === 'reference') {
              assert(!connectedSteps(projected.edges.filter((other) => other.key !== edge.key), edge.from).has(edge.to), context)
              assert(edge.paths.every((path) => path.every(({ from, to }) => library.byPair.has(JSON.stringify([from, to])))), context)
            } else {
              assert(edge.wireKind === 'main' || ['handoff', 'return', 'exception', 'correction'].includes(edge.pathKind), context)
            }
          }
        }
        for (const direction of ['LR', 'TB']) {
          const graph = projectBusinessChainDrawing(projected, library, { scope: 'whole', mode, layout, direction, layers })
          if (key === 'all') assert.equal(graph.sections.length, 11)
          if (layout === 'lanes') {
            for (const region of graph.sections || [graph]) assertLaneContainment(region, direction, context)
          }
          const routes = routeBusinessChainEdges(graph, direction)
          assert.deepEqual(routes.map((edge) => edge.key), projected.edges.map((edge) => edge.key), context)
          assertSeparateRoutes(routes, `${context}/${direction}`)
          if (key !== 'all') {
            assertDrawingGeometry(graph, routes, direction, context)
            if (direction === 'LR') assertReadingOrder(graph, key, layout, mode !== 'mainline', context, mode === 'all')
          }
          for (const route of routes) {
            assert(ids.has(route.from) && ids.has(route.to), context)
            assert(route.segments.every(({ start, end }) => start.x === end.x || start.y === end.y), context)
          }
          views++
        }
      }
    }
  }
  assert.equal(views, 192)
})

test('采购阶段明细按办理定列，单据纵挂，审批驳回与来料纠正在主干下方', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory')
  draft.presentation = { mode: 'all', layout: 'flow' }
  const read = (mode) => projectBusinessChainDrawing(singleChainDrawing(draft, library, mode), library, {
    scope: 'whole', mode, layout: 'flow', layers: CHAIN_READING_LAYERS.map(({ value }) => value),
  })
  const complete = read('all')
  const find = (key) => complete.nodes.find(({ id }) => library.byId.get(id).source.key === key)
  const columns = (graph) => new Set(graph.nodes.map(({ x }) => x)).size
  assert(columns(complete) <= 10)
  assert(columns(complete) <= columns(read('exception')))
  for (const [action, record] of [
    ['submit_purchase_order', 'purchase_order'],
    ['purchase_approval:creates_fact_draft:purchase_receipt', 'purchase_receipt'],
    ['purchase_receipt:creates_fact_draft:purchase_quality', 'purchase_quality'],
    ['purchase_quality:posts_fact:purchase_accepted', 'purchase_accepted'],
    ['purchase_accepted:posts_fact:purchase_lot', 'purchase_lot'],
    ['purchase_payable_draft:posts_fact:purchase_payable', 'purchase_payable'],
  ]) {
    assert.equal(find(action).x, find(record).x, record)
    assert(find(record).y > find(action).y, record)
  }
  const approval = find('purchase_order_approval')
  const reject = find('reject_purchase_order')
  const correction = find('purchase_quality:creates_fact_draft:purchase_quality_correction')
  assert(reject.y > approval.y && correction.y > approval.y)
  assert(read('mainline').folded.get(approval.id) > 0)
  assert(!read('mainline').nodes.some(({ id }) => id === reject.id || id === correction.id))
  assert(read('exception').nodes.some(({ id }) => id === reject.id))
  const bounds = complete.nodes.map((node) => ({ ...node, ...CHAIN_DESIGN_NODE_SIZE }))
  const { scale } = fitBusinessChainBounds(bounds, { width: 1280, height: 680 }, 'fit-all')
  assert(scale > 0.4)
})

function connectedSteps(edges, start) {
  const seen = new Set([start])
  for (const id of seen) {
    for (const edge of edges) {
      if (edge.from === id) seen.add(edge.to)
      if (edge.to === id) seen.add(edge.from)
    }
  }
  return seen
}

function assertLaneContainment(graph, direction, context) {
  const bands = businessChainLaneBands(graph, library, direction)
  const byDomain = new Map(bands.map((band) => [band.domain, band]))
  assert.equal(byDomain.size, bands.length, context)
  const axis = direction === 'LR' ? 'y' : 'x'
  const extent = direction === 'LR' ? 'height' : 'width'
  const sorted = bands.toSorted((a, b) => a[axis] - b[axis])
  for (const [i, band] of sorted.entries()) {
    if (i) assert(sorted[i - 1][axis] + sorted[i - 1][extent] <= band[axis], context)
  }
  for (const node of graph.nodes) {
    const { domain } = library.byId.get(node.id)
    const band = byDomain.get(domain)
    const { x, y } = orientBusinessChainPoint(node, direction)
    assert(band && x >= band.x && y >= band.y &&
      x + CHAIN_DESIGN_NODE_SIZE.width <= band.x + band.width &&
      y + CHAIN_DESIGN_NODE_SIZE.height <= band.y + band.height, `${context} ${domain} ${node.id}`)
  }
}

test('收货记录随仓库办理，两档折叠图保留采购批准到登记实收的原有向关联', () => {
  const draft = showBusinessChainWhole(emptyBusinessChainDraft(), library, 'purchase_to_inventory')
  assert.equal(library.byId.get('node:purchase_receipt').domain, 'inventory')
  for (const layer of ['mainline', 'exception']) {
    const details = singleChainDrawing(draft, library, layer)
    const bridge = details.edges.find((edge) => edge.from.endsWith(':approve_purchase_order') &&
      edge.to === 'step:purchase_approval:creates_fact_draft:purchase_receipt')
    assert.equal(bridge?.wireKind, 'directedAssociation')
    assert.equal(bridge.pathKind, 'reference')
    assert(!details.edges.some((edge) => edge.from.endsWith(':reject_purchase_order') && edge.to === bridge.to))
  }
})

test('适应全图和适配宽度保留原始边界及居中基准', () => {
  const bounds = [{ x: 0, y: 0, width: 2000, height: 800 }]
  const viewport = { width: 1056, height: 700 }
  const fit = fitBusinessChainBounds(bounds, viewport, 'fit-all')
  assert.equal(fit.scale, 0.5)
  assert.deepEqual(fit.bounds, { left: 0, top: 0, right: 2000, bottom: 800 })
  assert.equal(fit.x, 28)
  assert.equal(fit.y, 150)
  const wide = fitBusinessChainBounds(bounds, viewport, 'fit-width')
  assert.equal(wide.scale, fit.scale)
  assert.equal(wide.y, 28)
})
