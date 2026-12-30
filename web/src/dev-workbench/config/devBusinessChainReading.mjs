import {
  arrangeBusinessChainGraph,
  businessChainEdgeLabel,
  businessChainNodeContext,
  businessChainRoutePoints,
  CHAIN_DESIGN_NODE_SIZE,
  CHAIN_RELATION_CUES,
  isBusinessChainStep,
  orientBusinessChainPoint,
  projectBusinessChainDraft,
  routeBusinessChainEdges,
} from './devBusinessChainDesignView.mjs'
import { purchaseChainEdgeContract } from './devPurchaseChainContracts.mjs'
import { planBusinessChainTracks } from './devBusinessChainTracks.mjs'
import { DIAGRAM_READING, DIAGRAM_READING_MODE, enlargedReadingZoom, preferredDiagramDirection } from '../../common/components/diagram/mermaidViewport.mjs'
import { arrangeLaneRuns } from './devBusinessChainLanes.mjs'
import { groupReadingRuns } from './devBusinessChainLaneGroups.mjs'

export const DEFAULT_BUSINESS_CHAIN_LAYOUT = 'lanes'
export const MIN_READABLE_BUSINESS_CHAIN_SCALE = 0.8

export const CHAIN_READING_LAYERS = Object.freeze([
  { value: 'mainline', label: '主线', shortLabel: '主线', kinds: ['continues'] },
  { value: 'supply', label: '供给', shortLabel: '供给', kinds: ['supplies'] },
  { value: 'exception', label: '异常与回接', shortLabel: '异常', kinds: ['branches_to', 'returns_to', 'reworks'] },
  { value: 'correction', label: '过账后纠正', shortLabel: '纠正', kinds: ['corrects'] },
  { value: 'impact', label: '横切影响', shortLabel: '横切', kinds: ['cross_cuts'] },
])

// 单链关系范围与跨链分类独立，范围只筛选已判定记法的关系。
export const CHAIN_RELATION_LAYERS = Object.freeze([
  { value: 'mainline', label: '主线推进', title: '仅看主干办理，折叠异常与资料' },
  { value: 'exception', label: '+ 异常支线', title: '保留驳回、纠正、回接与终点，折叠资料' },
  { value: 'all', label: '全部关系', title: '显示当前粒度的全部登记关系' },
])

export function minimumChainLayer(node, library) {
  if (!isBusinessChainStep(node) && !(node.terminal && node.type === 'result')) return 'all'
  const chain = library.chainDefinitions.get(node.chainKey)
  const base = businessChainBaseLayer(chain)
  if (base === 'correction' && node.steps.some((step) => chain.edges.some((edge) =>
    edge.key === step.edgeKey && edge.kind === 'reverses'))) return 'exception'
  if (base === 'mainline') return businessChainStepLayer(node, library) === base ? 'mainline' : 'exception'
  // 异常专题也有自己的办理主线。驳回命令与其结束事件仍属于分支。
  if (node.processNode) {
    const incoming = library.explorationRelations.filter((edge) => edge.to === node.id)
    if (node.rejectionCommand || (node.terminal && incoming.some((edge) => library.byId.get(edge.from).rejectionCommand))) return 'exception'
  }
  return 'mainline'
}

// 从整链登记取归属，图层只裁剪显示范围。复检、补料后再次办理的主线步骤仍是同一个节点。
export function projectChainRoutes(graph, library, scene) {
  const { key, sections } = scene
  const chain = library.chainDefinitions.get(key)
  const stepByEdge = new Map(chain.steps.map((step) => [step.edgeKey, step.key]))
  const roles = new Map()
  const register = (id, role) => {
    if (!id || !role) return
    const prior = roles.get(id)
    if (prior && prior !== role && ![prior, role].includes('mainline')) {
      throw new Error(`节点路线冲突：${key}/${id}`)
    }
    if (prior !== 'mainline') roles.set(id, role)
  }
  const exceptional = sections.length > 0 && sections.every((section) => section.routeRole === 'exception_route')
  for (const { sources, rows, routeRole } of sections) {
    for (const source of sources || []) register(`node:${source}`, routeRole)
    for (const { nodeID, stepKey } of rows) {
      register(nodeID, routeRole)
      if (stepKey) register(`step:${stepKey}`, routeRole)
      register(library.byId.get(nodeID)?.parentId, routeRole)
    }
  }
  // 流程任务以办理关口为准。拆分动作可从父步骤或原登记边回查，驳回命令单独识别。
  const members = library.nodes.filter((item) => item.chainKey === key)
  const stepRole = (step) => {
    const parent = stepByEdge.get(step.edgeKey)
    return roles.get(`step:${step.key}`) || (parent && roles.get(`step:${parent}`))
  }
  for (const node of members) {
    const { id, steps, parentId, processNode } = node
    if (exceptional || node.rejectionCommand) {
      roles.set(id, 'exception_route')
      continue
    }
    if (processNode && node.type === 'task') {
      for (const step of steps) register(id, roles.get(`node:${step.toNodeKey}`))
    }
    if (!roles.has(id) && (processNode || id.startsWith('action:') || id.startsWith('step:'))) {
      register(id, roles.get(parentId))
      for (const step of steps) register(id, stepRole(step))
    }
    if (!roles.has(id) && minimumChainLayer(node, library) === 'exception') register(id, 'exception_route')
  }
  // 优先保留核心流转载体的阶段归属。只读依赖、回写与冲正不能改写原产出。
  const incoming = Map.groupBy(library.explorationRelations.filter((edge) =>
    !edge.dependency && library.byId.get(edge.from)?.chainKey === key && library.byId.get(edge.to)?.chainKey === key
  ), (edge) => edge.to)
  const resolve = (id, visiting = new Set()) => {
    if (roles.has(id) || visiting.has(id)) return roles.get(id)
    visiting.add(id)
    const node = library.byId.get(id)
    for (const { from } of incoming.get(id) || []) register(id, resolve(from, visiting))
    if (!roles.has(id)) {
      for (const step of node.steps) if (id === `node:${step.toNodeKey}`) register(id, stepRole(step))
    }
    // 入口对象没有本链生产者，沿它发起的主线步骤反查。
    if (!roles.has(id) && node.entry && node.steps.some((step) =>
      id === `node:${step.fromNodeKey}` && stepRole(step) === 'mainline'
    )) register(id, 'mainline')
    visiting.delete(id)
    return roles.get(id)
  }
  const nodes = graph.nodes.map((node) => {
    const routeRole = resolve(node.id)
    if (!routeRole) throw new Error(`节点缺少任务路线：${key}/${node.id}`)
    return { ...node, routeRole }
  })
  return { ...graph, nodes }
}

export function revealChainLayer(layer, node, library) {
  const required = minimumChainLayer(node, library)
  const rank = (value) => CHAIN_RELATION_LAYERS.findIndex((option) => option.value === value)
  return rank(layer) < rank(required) ? required : layer
}

export const handoffWireKinds = {
  continues: 'main',
  supplies: 'supply',
  cross_cuts: 'reference',
  corrects: 'correction',
  branches_to: 'exception',
  returns_to: 'return',
  reworks: 'return',
}

// 线型描述业务含义。排布、跨泳道和路径折叠都不改变交接方向。
export function businessChainWireKind(edge, library) {
  if (edge.kind === 'unknown') return 'pending'
  if (edge.overview) return handoffWireKinds[edge.overview.kind]
  if (edge.kind === 'correction') return 'correction'
  if (edge.loopDirection === 'return') return 'return'
  if (edge.kind === 'exception') {
    const resumes = edge.paths.some((path) => path.some(({ from, to }) => {
      const step = library.byPair.get(JSON.stringify([from, to]))?.evidence?.step
      return step && /:(returns|reworks):/u.test(step.edgeKey) && !library.byId.get(`node:${step.toNodeKey}`)?.terminal
    }))
    return resumes ? 'return' : 'exception'
  }
  if (edge.branchLabel) return 'condition'
  const { relation } = businessChainReadingLabel(edge, library)
  if (relation && relation.type !== 'continuation') return relation.type
  // 主链里只有异常场景才经过的步骤，折叠单据后仍属于异常分支。
  const branch = [edge.from, edge.to].some((id) => {
    const node = library.byId.get(id)
    return node && businessChainBaseLayer(library.chainDefinitions.get(node.chainKey)) === 'mainline' &&
      businessChainStepLayer(node, library) === 'exception'
  })
  return branch ? 'exception' : 'main'
}

export function businessChainRelationLayer(relation) {
  const layer = CHAIN_READING_LAYERS.find((item) => item.kinds.includes(relation.kind))
  if (!layer) throw new Error(`Unknown chain relationship: ${relation.kind}`)
  return layer.value
}

export function businessChainHandoffs(catalog, chainKey) {
  return catalog.businessChainOverview.relations.filter((edge) => edge.fromChainKey === chainKey || edge.toChainKey === chainKey)
}

export function businessHandoffLegend(chainKey, edges, label) {
  return {
    scope: chainKey,
    labels: { main: '业务交接', reference: '横切影响' },
    nodes: [...new Set(edges.flatMap((edge) => [edge.fromChainKey, edge.toChainKey]))]
      .map((key) => ({ key, label: label(key) })),
    edges: edges.map((edge) => ({
      key: edge.key, from: edge.fromChainKey, to: edge.toChainKey, kind: handoffWireKinds[edge.kind], label: edge.label,
    })),
  }
}

export function businessChainHandoffPeer({ fromChainKey, toChainKey }, chainKey) {
  if (fromChainKey === chainKey) return toChainKey
  if (toChainKey === chainKey) return fromChainKey
  return undefined
}

export function businessChainHandoffDestination(relation, chainKey) {
  const upstream = relation.toChainKey === chainKey
  return upstream
    ? { chainKey: relation.fromChainKey, nodeKey: relation.fromNodeKey }
    : { chainKey: relation.toChainKey, nodeKey: relation.toNodeKey }
}

export function businessChainHandoffView(catalog, library, map, viewMode, layers) {
  const { chainKey, scope } = map
  const wholeMap = scope === 'whole' && chainKey === 'all'
  const overview = viewMode === 'overview'
  const globalOverview = wholeMap && overview
  const detailLayers = viewMode === 'all' || (viewMode === 'mainline' && (chainKey !== 'all' || wholeMap))
  const scopeRelations = wholeMap ? catalog.businessChainOverview.relations : businessChainHandoffs(catalog, chainKey)
  const scopeHandoffs = detailLayers ? scopeRelations : []
  const listedHandoffs = overview ? scopeRelations : scopeHandoffs.filter((edge) =>
    layers.includes(businessChainRelationLayer(edge)))
  const chainLabel = (key) => library.chainDefinitions.get(key).label
  const rows = listedHandoffs.map(({ key, fromChainKey, toChainKey, label }) => {
    const outgoing = fromChainKey === chainKey
    const direction = wholeMap
      ? `${chainLabel(fromChainKey)} → ${chainLabel(toChainKey)}`
      : `${outgoing ? '下游' : '上游'} ${chainLabel(outgoing ? toChainKey : fromChainKey)}`
    return { key, label, direction }
  })
  return {
    globalOverview,
    detailLayers,
    wholeMapDetails: wholeMap && detailLayers,
    scopeHandoffs,
    listedHandoffs,
    related: { title: wholeMap ? '全图上下游' : '本链上下游', rows },
  }
}

export function groupBusinessChainHandoffs(handoffs, chainKey) {
  const upstream = []
  const downstream = []
  const branches = new Map()
  for (const relation of handoffs) {
    const incoming = relation.toChainKey === chainKey
    if (businessChainRelationLayer(relation) !== 'exception') {
      (incoming ? upstream : downstream).push(relation)
      continue
    }
    const peer = businessChainHandoffPeer(relation, chainKey)
    if (!branches.has(peer)) branches.set(peer, [])
    branches.get(peer).push(relation)
  }
  return { upstream, downstream, branches }
}

const overviewCardSize = Object.freeze({ width: 300, height: 76 })
const overviewColumnGap = 36

export function businessChainOverviewPositions(overview, { viewportWidth = 0, direction = 'LR' } = {}) {
  const { width, height } = overviewCardSize
  const vertical = direction === 'TB'
  // Use spare canvas width for separate tracks, without reducing the column
  // count on smaller screens or changing the vertical reading direction.
  const maxGap = Math.floor((viewportWidth - 64 - 3 * width) / 2)
  const gap = Math.max(overviewColumnGap, Math.min(112, maxGap))
  const columnStride = vertical ? height + 56 : width + gap
  const rowStride = vertical ? width + 48 : height + 44
  const columns = viewportWidth && !vertical
    ? Math.max(1, Math.min(3, Math.floor((viewportWidth - 64 + gap) / columnStride)))
    : 3
  const positions = new Map()
  let groupStart = 48
  for (const { chainKeys } of overview?.lanes || []) {
    const rows = Math.ceil(chainKeys.length / columns)
    const lastColumn = chainKeys.length - 1
    for (const [index, key] of chainKeys.entries()) {
      const column = rows === 1 && lastColumn > 0 ? index * (columns - 1) / lastColumn : index % columns
      const across = 40 + column * columnStride
      const along = groupStart + Math.floor(index / columns) * rowStride
      const point = vertical ? { x: along, y: across } : { x: across, y: along }
      positions.set(`map:${key}`, orientBusinessChainPoint(point, direction, overviewCardSize))
    }
    groupStart += (rows - 1) * rowStride + (vertical ? width + 52 : height + 62)
  }
  return positions
}

// Align the exceptions between the main flow and its suppliers. The stagger
// leaves a separate port for inventory supply next to the two return arrows.
function overviewHandoffPositions(overview, options) {
  const direction = options?.direction
  const vertical = direction === 'TB'
  const positions = new Map()
  const slots = {
    primary: ['sales_to_production', 'production_to_inventory', 'delivery_to_settlement'],
    exception: ['purchase_quality_disposition', 'production_exception', 'outsourcing_quality_disposition'],
    supply: ['purchase_to_inventory', 'inventory_adjustment', 'outsourcing_to_inventory'],
    correction: ['purchase_posting_corrections', 'finance_payment_and_reversal'],
  }
  for (const { key, chainKeys } of overview.lanes) {
    const row = Object.keys(slots).indexOf(key)
    if (row < 0 || chainKeys.some((chain) => !slots[key].includes(chain))) return businessChainOverviewPositions(overview, options)
    chainKeys.forEach((chainKey) => {
      const column = slots[key].indexOf(chainKey)
      const point = vertical
        ? { x: 48 + row * 352, y: 40 + column * 136 }
        : { x: 64 + column * 352 - (key === 'exception' ? 24 : 0), y: 60 + row * 160 }
      positions.set(`map:${chainKey}`, orientBusinessChainPoint(point, direction, overviewCardSize))
    })
  }
  return positions
}

export function arrangeBusinessChainOverview(graph, overview, options) {
  const positions = graph.edges.some((edge) => edge.kind === 'exception')
    ? overviewHandoffPositions(overview, options)
    : businessChainOverviewPositions(overview, options)
  return {
    ...graph,
    nodeSize: overviewCardSize,
    separateTracks: true,
    nodes: graph.nodes.map((node) => ({ ...node, ...positions.get(node.id) })),
  }
}

export function businessChainOverviewMainRelations(overview) {
  const primary = new Set(overview.lanes.find(({ key }) => key === 'primary')?.chainKeys)
  return overview.relations.filter(({ kind, fromChainKey, toChainKey }) =>
    kind === 'continues' && primary.has(fromChainKey) && primary.has(toChainKey)
  )
}

// Positions are already in the reading direction; group labels stay upright.
export function businessChainOverviewBands(nodes, overview) {
  const summaries = new Map(nodes.filter((node) => node.summary).map((node) => [node.chainKey, node]))
  return overview.lanes.flatMap(({ key, label, chainKeys }) => {
    const members = chainKeys.map((chainKey) => summaries.get(chainKey)).filter(Boolean)
    if (!members.length) return []
    const x = Math.min(...members.map((node) => node.x)) - 16
    const y = Math.min(...members.map((node) => node.y)) - 30
    const right = Math.max(...members.map((node) => node.x)) + overviewCardSize.width + 16
    const bottom = Math.max(...members.map((node) => node.y)) + overviewCardSize.height + 12
    return [{ key, label, chainKeys, domain: members[0].domain, x, y, width: right - x, height: bottom - y }]
  })
}

export function describeBusinessChainReading(catalog, chainKey) {
  const chain = catalog.businessChains.find((item) => item.key === chainKey)
  if (!chain) throw new Error(`Unknown business chain: ${chainKey}`)
  const outgoing = new Set(chain.edges.map((edge) => edge.from))
  return {
    chain,
    inputs: chain.nodes.filter((node) => chain.entryNodeKeys.includes(node.key)),
    outputs: chain.nodes.filter((node) => node.terminal || !outgoing.has(node.key)),
    handoffs: businessChainHandoffs(catalog, chainKey),
  }
}

export function businessChainApprovalChoices(catalog, library, node) {
  const context = node.processNode ? [node] : businessChainNodeContext(library, node.id)
  const definitions = new Set(context.map((item) => item.processNode?.definitionKey).filter(Boolean))
  return catalog.processDefinitions.filter((definition) => definitions.has(definition.key)).flatMap((definition) =>
    definition.nodes.filter((item) => item.type === 'approval').map((approval) => ({
      key: `${definition.key}:${approval.key}`,
      definition,
      approval,
      outcomes: definition.edges.filter((edge) => edge.from === approval.key).map((edge) => ({
        key: edge.to,
        branchLabel: edge.branchLabel,
        label: definition.nodes.find((item) => item.key === edge.to).label,
      })),
    }))
  )
}

export function businessChainApprovalReading(library, choice, outcomeKey) {
  const { definition, approval } = choice
  const incoming = definition.edges.filter((edge) => edge.to === approval.key)
  const overview = outcomeKey === 'all'
  const outcome = overview ? null : choice.outcomes.find((item) => item.key === outcomeKey) || choice.outcomes[0]
  const selected = new Set([approval.key, ...incoming.map((edge) => edge.from)])
  const queue = overview ? choice.outcomes.map((item) => item.key) : outcome ? [outcome.key] : []
  for (const key of queue) {
    if (selected.has(key)) continue
    selected.add(key)
    const item = definition.nodes.find((node) => node.key === key)
    // Stop at a new decision rather than imply its outcome has already been chosen.
    if (item.type === 'end' || item.type === 'approval') continue
    queue.push(...definition.edges.filter((edge) => edge.from === key).map((edge) => edge.to))
  }
  const mapped = new Map(library.nodes.filter((node) => node.processNode?.definitionKey === definition.key)
    .map((node) => [node.processNode.nodeKey, node]))
  const edges = definition.edges.filter((edge) => selected.has(edge.from) && selected.has(edge.to)).map((edge) => ({
    ...edge,
    label: edge.branchLabel || '',
    branch: Boolean(edge.branchPolicy),
    condition: library.byPair.get(JSON.stringify([mapped.get(edge.from)?.id, mapped.get(edge.to)?.id]))?.evidence.condition,
    warning: mapped.get(edge.to)?.exception,
  }))
  return {
    outcome,
    nodeIds: [...selected].map((key) => mapped.get(key)?.id).filter(Boolean),
    graph: {
      direction: 'TB',
      nodes: definition.nodes.filter((node) => selected.has(node.key)).map((node) => ({
        key: node.key,
        label: mapped.get(node.key)?.label || node.label,
        type: node.type === 'approval' ? 'task' : node.type === 'end' ? 'result' : 'business_action',
        role: node.type === 'approval' ? mapped.get(node.key)?.roleLabels.join('、') : undefined,
        shape: node.type === 'end' ? 'terminal' : undefined,
        risk: mapped.get(node.key)?.exception,
        diagramEmphasis: node.key === approval.key ? 'focus' : undefined,
        summary: edges.filter((edge) => edge.to === node.key).map((edge) => edge.condition).filter(Boolean).join('；') || mapped.get(node.key)?.definition,
      })),
      edges,
    },
  }
}

function primarySteps(graph, library) {
  const keys = [...new Set(graph.nodes.map((node) => library.byId.get(node.id)?.chainKey))]
  if (keys.length !== 1 || !keys[0]) return null
  const definition = library.chainDefinitions.get(keys[0])
  const normal = definition.acceptanceScenarios.find((scenario) => scenario.kind === 'happy_path')
  if (!normal) throw new Error(`Missing registered normal path: ${keys[0]}`)
  const rank = new Map(normal.stepKeys.map((key, index) => [key, index]))
  const specialPurpose = ['exception', 'rework', 'reversal'].includes(definition.kind)
  const primary = graph.nodes.filter((node) => {
    const item = library.byId.get(node.id)
    return isBusinessChainStep(item) && (specialPurpose || !item.steps.length || item.steps.some((step) =>
      rank.has(step.key) || rank.has(step.edgeKey) || step.scenarioKeys?.includes(normal.key)
    ))
  })
  return primary.sort((a, b) => {
    const order = (node) => Math.min(...library.byId.get(node.id).steps.map((step) => rank.get(step.key) ?? rank.get(step.edgeKey) ?? Infinity))
    return order(a) - order(b)
  })
}

// Categories describe the business action. Shared endpoints provide context on either side of it.
export function businessChainBaseLayer(chain) {
  if (chain.kind === 'exception' || chain.kind === 'rework') return 'exception'
  if (chain.key === 'purchase_posting_corrections') return 'correction'
  return 'mainline'
}

export function businessChainSourceEdgeKind(chain, edge) {
  if (businessChainBaseLayer(chain) === 'correction' || edge.kind === 'reverses' ||
    edge.from === 'finance_credit_note' || edge.to === 'finance_credit_note') return 'correction'
  return ['returns', 'reworks'].includes(edge.kind) ? 'exception' : 'known'
}

export function businessChainStepLayer(node, library) {
  const chain = library.chainDefinitions.get(node.chainKey)
  const base = businessChainBaseLayer(chain)
  if (base !== 'mainline') return base
  if (node.processNode && node.exception) return 'exception'
  const { steps } = node
  if (steps.length && steps.every((step) => chain.edges.some((edge) =>
    edge.key === step.edgeKey && businessChainSourceEdgeKind(chain, edge) === 'correction'))) return 'correction'
  const normal = chain.acceptanceScenarios.find((scenario) => scenario.kind === 'happy_path')
  if (steps.length && normal && steps.every((step) => !step.scenarioKeys.includes(normal.key))) return 'exception'
  return 'mainline'
}

// 仅用于初次阅读的自动取舍，用户选择按具体线型生效。
export function businessChainEdgeLayer(edge, nodeLayer, mode) {
  const target = nodeLayer.get(edge.to)
  const endpointLayer = target === 'mainline' ? nodeLayer.get(edge.from) : target
  return edge.kind === 'correction' || (mode === 'all' && endpointLayer === 'mainline' && edge.kind === 'exception')
    ? edge.kind : endpointLayer
}

export function businessChainCanvasLayers(graph, library, handoffs, detailLayers) {
  const available = new Set(handoffs.map(businessChainRelationLayer))
  if (detailLayers) {
    for (const { id } of graph.nodes) available.add(businessChainStepLayer(library.byId.get(id), library))
  }
  return CHAIN_READING_LAYERS.filter(({ value }) => available.has(value))
}

export function fitBusinessChainBounds(bounds, { width, height }, mode, maxPadding = 28, naturalFont = null) {
  const left = Math.min(...bounds.map((box) => box.x))
  const top = Math.min(...bounds.map((box) => box.y))
  const right = Math.max(...bounds.map((box) => box.x + box.width))
  const bottom = Math.max(...bounds.map((box) => box.y + box.height))
  const padding = Math.min(maxPadding, width / 16, height / 16)
  const fitWidth = (width - 2 * padding) / (right - left)
  const fitHeight = mode === 'fit-width' ? 1 : (height - 2 * padding) / (bottom - top)
  const fitted = Math.min(1, fitWidth, fitHeight)
  const reading = mode === DIAGRAM_READING_MODE
  // 阅读时向上对齐到二进制刻度。176×88 的卡片缩放后仍落在 CSS 子像素网格上，
  // 避免远端滚动时，两条边分别取整造成完整可见的卡片被判为局部裁切。
  const minScale = Number.isFinite(naturalFont) && naturalFont > 0
    ? (DIAGRAM_READING.minimum + 0.02) / naturalFont : 0
  const scale = reading ? Math.ceil(Math.max(minScale, enlargedReadingZoom(fitted, naturalFont)) * 256) / 256 : fitted
  // 滚动图纸按渲染后的外沿向外取整，首尾都保留完整的内边距。
  const frame = reading ? {
    left: Math.floor(left * scale) / scale,
    top: Math.floor(top * scale) / scale,
    right: Math.ceil(right * scale) / scale,
    bottom: Math.ceil(bottom * scale) / scale,
  } : { left, top, right, bottom }
  // 溢出的轴从图纸开头阅读，另一轴仍然居中。
  const x = reading && scale > fitWidth ? padding - frame.left * scale : (width - (frame.right + frame.left) * scale) / 2
  const y = mode === 'fit-width' || (reading && scale > fitHeight) ? padding - frame.top * scale : (height - (frame.bottom + frame.top) * scale) / 2
  // 总览保留精确比例和半像素居中，滚动阅读只使用整数偏移。
  return {
    scale,
    mode,
    bounds: frame,
    x: reading ? Math.round(x) : Math.round(x * 2) / 2,
    y: reading ? Math.round(y) : Math.round(y * 2) / 2,
  }
}

export function businessChainReadingFit(graph, library, { baseLayers, allLayers, layout, direction, viewportSize, mode = 'all' }) {
  if (!viewportSize.width || !viewportSize.height || !graph.nodes.length) return { scale: 1, focus: false }
  const project = (layers) => projectBusinessChainReading(graph, library, { scope: 'whole', mode, layout, layers, direction })
  const full = project(allLayers)
  if (!full.nodes.length) return { scale: 1, focus: false }
  const size = CHAIN_DESIGN_NODE_SIZE
  const bounds = full.nodes.map((node) => ({ ...orientBusinessChainPoint(node, direction, size), ...size }))
  if (layout === 'lanes') bounds.push(...businessChainLaneBands(full, library, direction))
  const routes = routeBusinessChainEdges(full, direction)
  for (const route of routes) {
    for (const { start, end } of route.segments) {
      bounds.push({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) })
    }
  }
  const { scale, bounds: frame } = fitBusinessChainBounds(bounds, viewportSize, 'fit-all')
  const fitsWidth = frame.right - frame.left + 20 <= viewportSize.width
  // A mostly straight, continuous lane layout already separates the main and
  // return paths. Keep it when folding other layers for a smaller viewport.
  const straightLanes = layout === 'lanes' && routes.length > 0 &&
    routes.every((route) => !route.continuation) &&
    routes.reduce((sum, route) => sum + route.segments.length - 1, 0) <= routes.length / 4
  if (scale >= MIN_READABLE_BUSINESS_CHAIN_SCALE || !baseLayers || allLayers.every((layer) => baseLayers.includes(layer))) return { scale, fitsWidth, focus: false, straightLanes }
  const primary = project(baseLayers)
  return { scale, fitsWidth, straightLanes, focus: full.nodes.length > primary.nodes.length || full.edges.length > primary.edges.length }
}

export function businessChainReadingDirection(graph, library, options) {
  const horizontal = businessChainReadingFit(graph, library, { ...options, direction: 'LR' })
  const vertical = businessChainReadingFit(graph, library, { ...options, direction: 'TB' })
  // 纵排能把跨岗长链的所有泳道纳入一屏宽度时，沿纵轴滚动即可。
  // 单泳道没有跨岗对照需求，在横向画布上保留从左向右的审批主干。
  if (options.layout === 'lanes' && vertical.fitsWidth && !horizontal.fitsWidth) {
    const domains = new Set(graph.nodes.map(({ id }) => library.byId.get(id).domain))
    const { width, height } = options.viewportSize
    return domains.size === 1 && width >= height ? 'LR' : 'TB'
  }
  return preferredDiagramDirection({ LR: horizontal.scale, TB: vertical.scale }, options.viewportSize)
}

export function arrangeReadingGroups(graph, library, mode, layout) {
  const grouped = groupReadingRuns(graph, library, CHAIN_DESIGN_NODE_SIZE, mode, layout)
  if (grouped || mode !== 'mainline' || layout !== 'lanes' || !graph.nodes.length) return grouped
  // With one domain, rank the visible actions themselves. Hidden records
  // otherwise leave empty columns between the forward and return paths.
  const { domain } = library.byId.get(graph.nodes[0].id)
  return graph.nodes.every(({ id, manual }) => !manual && library.byId.get(id).domain === domain)
    ? arrangeDetailTracks(graph, library, layout)
    : null
}

export function projectBusinessChainReading(graph, library, { scope, mode, layout, layers, expandedNodes = [], selection, pathIds = [], viewportSize, direction } = {}) {
  if ((mode !== 'all' && mode !== 'mainline') || (scope !== 'whole' && !layers)) return graph
  // 两档折叠视图的步骤和连线已经按本链记法筛选，不能再用选中上下文补回隐藏分支。
  if (graph.relationLayer && graph.relationLayer !== 'all') mode = 'mainline'
  const productionDetail = scope === 'whole' && (mode === 'all' || layout === 'flow') && layout && !graph.wholeDetail && graph.nodes.length > 0 &&
    graph.nodes.every(({ id, manual }) => !manual && library.byId.get(id)?.chainKey === 'production_to_inventory')
  // Establish reading positions before filtering so showing a branch keeps the same tracks.
  const grouped = scope === 'whole' && layout && !graph.wholeDetail &&
    arrangeReadingGroups(graph, library, mode, layout)
  if (grouped) graph = { ...graph, nodes: grouped }
  else if (productionDetail) graph = { ...graph, nodes: arrangeDetailTracks(graph, library, layout, layers, mode) }
  const nodeLayer = new Map(graph.nodes.map(({ id }) => [id, businessChainStepLayer(library.byId.get(id), library)]))
  const enabled = new Set(layers || ['mainline'])
  const context = new Set([...expandedNodes, ...pathIds])
  const selected = !selection?.detailsOnly && (selection?.nodeId || (selection?.edgeKey && selection?.anchorId))
  if (selected) context.add(selected)
  // In the finest view a connected document, record or result follows its visible paths.
  // An isolated loaded node can still be read by its own category.
  const connected = mode === 'all' ? new Set(graph.edges.flatMap(({ from, to }) => [from, to])) : null
  const layerNodes = new Set(graph.nodes.filter(({ id, manual }) => {
    if (manual) return true
    if (!enabled.has(nodeLayer.get(id))) return false
    return !connected?.has(id) || isBusinessChainStep(library.byId.get(id))
  }).map(({ id }) => id))
  const visible = new Set([...layerNodes, ...context])
  const edges = graph.edges.filter((edge) => {
    const category = businessChainEdgeLayer(edge, nodeLayer, mode)
    if (enabled.has(category) || edge.kind === 'unknown') {
      layerNodes.add(edge.from)
      layerNodes.add(edge.to)
    } else if (edge.from !== selected && edge.to !== selected && !(context.has(edge.from) && context.has(edge.to))) {
      return false
    }
    visible.add(edge.from)
    visible.add(edge.to)
    return true
  })
  const nodes = graph.nodes.filter(({ id }) => visible.has(id))
  const result = nodes.length === graph.nodes.length && edges.length === graph.edges.length ? graph : { ...graph, nodes, edges }
  if (graph.wholeDetail) return layoutWholeChainSections(result, library, { source: graph, mode, layout, viewportSize, direction })
  if (!layout) return result
  if (scope !== 'whole') return { ...result, separateTracks: true }
  const stableNodes = nodes.filter(({ id }) => layerNodes.has(id))
  const denseStages = layout === 'flow' && !productionDetail && !graph.nodes.some((node) => node.manual) &&
    enabled.size > 1 && graph.nodes.length > 0
  let arranged = result
  if (layout === 'lanes') arranged = compactBusinessChainLanes(result, library, stableNodes, mode !== 'all', direction)
  else if (denseStages && !grouped) {
    const positions = new Map(arrangeDetailTracks(graph, library, layout).map((node) => [node.id, node]))
    arranged = { ...result, nodes: nodes.map(({ id }) => positions.get(id)) }
  }
  const compact = mode === 'all' && (Boolean(grouped) || (productionDetail ? layout === 'flow' : layout === 'lanes'))
  const spaced = spaceBusinessChainOutlets(arranged, library, layerNodes, compact)
  const stageCaptions = layout === 'flow' ? businessChainStageCaptions(spaced, library, productionDetail && mode === 'mainline') : []
  return { ...spaced, separateTracks: true, ...(stageCaptions.length ? { stageCaptions } : {}) }
}

const lanePaddingTop = 30
const lanePaddingBottom = 14
const laneGap = 32
const detailLaneGap = 8
const columnStride = CHAIN_DESIGN_NODE_SIZE.width + 54
const sectionHeadingSpace = 208
const sectionGap = 64

// Reading order only. Records anchor a track, intervening actions follow their
// actual neighbors. The backtrack from stock returns underneath the batch.
const productionTracks = [
  { released_production_order: 0, production_preparation: 6 },
  { production_plan_adjustment: 4 },
  { production_plan_request: 2 },
  { production_plan_unchanged: 4 },
  { wip_batch: 2, production_material_return: 4, returned_material_stock: 6 },
  { verified_production_rework: 3, production_rework: 5 },
  { production_completion: 5, finished_goods_lot: 6, packaging_execution: 8 },
  { finished_quality: 4 },
  { production_material_issue: 2, issued_material: 4 },
  { packaging_confirmation: 2 },
]

function productionStagePositions(graph, library, layers, mode) {
  const expanded = layers?.includes('exception')
  const tracks = expanded ? productionTracks : [
    { released_production_order: 0, production_preparation: 2 },
    ...productionTracks.slice(4).filter((track) => !track.production_rework),
    ...productionTracks.slice(1, 4), productionTracks[5],
  ]
  const anchors = new Map(tracks.flatMap((track, row) =>
    Object.entries(track).map(([key, column]) => [`node:${key}`, { row, column }])))
  const stepsOnly = mode === 'mainline'
  const placed = new Map()
  const occupied = new Set()
  for (const { id } of graph.nodes) {
    let slot = anchors.get(id)
    if (!slot) {
      const from = library.relations.find((edge) => edge.to === id)?.from
      const to = library.relations.find((edge) => edge.from === id)?.to
      const start = anchors.get(from)
      const end = anchors.get(to)
      // Place a two-action operation from either end. A merge into packaging
      // stays on the incoming track so the different prerequisites stay visible.
      if (from === 'node:released_production_order' && end) slot = { row: end.row, column: 1 }
      else if (from === 'node:wip_batch' && !end) slot = { row: anchors.get('node:production_completion').row, column: start.column + 1 }
      else if (end && (to === 'node:production_plan_unchanged' || to === 'node:finished_quality')) slot = { row: end.row, column: end.column - 1 }
      else if (to === 'node:production_rework' && end) slot = { row: end.row, column: end.column + 1 }
      else if (start) slot = { row: start.row, column: start.column + (from.endsWith('_rework') ? -1 : 1) }
      else if (end && to !== 'node:packaging_execution') slot = { row: end.row, column: end.column - 1 }
      else if (to === 'node:packaging_execution' && from) {
        const previous = anchors.get(library.relations.find((edge) => edge.to === from)?.from)
        if (previous) slot = { row: previous.row, column: previous.column + 2 }
      }
    }
    // An edited topology uses automatic ranking as a whole, never partial coordinates.
    if (!slot) return null
    const cell = `${slot.row}:${slot.column}`
    if (occupied.has(cell)) return null
    occupied.add(cell)
    const column = stepsOnly ? slot.column - 1 : slot.column
    const offset = stepsOnly && expanded && slot.row >= anchors.get('node:wip_batch').row ? 54 : 0
    placed.set(id, { x: 32 + column * columnStride, y: 72 + offset + slot.row * (CHAIN_DESIGN_NODE_SIZE.height + 42) })
  }
  return graph.nodes.map((node) => ({ ...node, ...placed.get(node.id) }))
}

// Read an action and its record on the same track when their registered path permits it.
// Stage layout can follow a handoff across domains. Swimlanes keep their domain boundaries.
function arrangeDetailTracks(graph, library, layout, layers, mode) {
  if (layout === 'flow' && graph.nodes.every(({ id }) => library.byId.get(id)?.chainKey === 'production_to_inventory')) {
    const stages = productionStagePositions(graph, library, layers, mode)
    if (stages) return stages
    if (mode !== 'all') return graph.nodes
  }
  const ranked = arrangeBusinessChainGraph(graph, library)
  // 排名与父节点筛选使用同一个列号。只沿同域、已经落位的前列承接轨道。
  const ranks = new Map([...new Set([...ranked.values()].map(({ x }) => x))].sort((a, b) => a - b).map((x, i) => [x, i]))
  const columns = new Map([...ranked].map(([id, position]) => [id, ranks.get(position.x)]))
  const ordered = graph.nodes.toSorted((a, b) =>
    columns.get(a.id) - columns.get(b.id) || ranked.get(a.id).y - ranked.get(b.id).y)
  const groups = new Map(ordered.map(({ id }) => [id, layout === 'lanes' ? library.byId.get(id).domain : 'all']))
  const positions = new Map()
  const rowStride = CHAIN_DESIGN_NODE_SIZE.height + 42
  let top = 48
  for (const group of new Set(groups.values())) {
    const tracks = []
    for (const { id } of ordered.filter((node) => groups.get(node.id) === group)) {
      const column = columns.get(id)
      const parents = graph.edges.filter(({ from, to }) => to === id && groups.get(from) === group &&
        positions.has(from) && columns.get(from) < column)
      const secondary = ({ kind, dependency }) => Number(kind !== 'known' || dependency)
      const parent = parents.sort((a, b) => secondary(a) - secondary(b) || columns.get(b.from) - columns.get(a.from))[0]
      const parentRow = parent ? positions.get(parent.from).row : 0
      const followsParent = parent && tracks[parentRow].id === parent.from
      const open = tracks.map(({ clearUntil }, row) => ({ clearUntil, row }))
        .filter(({ clearUntil }) => clearUntil < column)
        .sort((a, b) => Math.abs(a.row - parentRow) - Math.abs(b.row - parentRow))
      const row = followsParent ? parentRow : open[0]?.row ?? tracks.length
      // Reserve intervening cells for a sole forward continuation. A correction
      // can sit near its source without reserving space along the main track.
      const next = graph.edges.filter(({ from, to, kind }) => from === id && kind !== 'correction' &&
        groups.get(to) === group && columns.get(to) > column)
      const clearUntil = next.length === 1 ? columns.get(next[0].to) - 1 : column
      tracks[row] = { id, clearUntil }
      positions.set(id, { row, x: 32 + column * columnStride, y: top + row * rowStride })
    }
    top += (tracks.length - 1) * rowStride + CHAIN_DESIGN_NODE_SIZE.height + lanePaddingTop + lanePaddingBottom + laneGap
  }
  return graph.nodes.map((node) => {
    const { x, y } = positions.get(node.id)
    return { ...node, x, y }
  })
}

// Measure the same caption that appears on the wire, including the contract cue.
export function businessChainReadingLabel(edge, library) {
  const label = businessChainEdgeLabel(edge)
  const direct = edge.kind !== 'unknown' && edge.paths?.length === 1 && edge.paths[0].length === 1
  const relation = library && direct
    ? purchaseChainEdgeContract(library, library.byPair.get(JSON.stringify([edge.from, edge.to])))
    : null
  const cue = relation && CHAIN_RELATION_CUES[relation.type]
  const caption = cue
    ? [edge.branchLabel, cue, !edge.branchLabel && relation.caption].filter(Boolean).join(' · ')
    : label
  return { label, caption, relation, cue }
}

// Leave room for a short 12px label and the arrowhead in either orientation.
// Only the gap crossed by a registered exit grows; the saved coordinates stay intact.
function spaceBusinessChainOutlets(graph, library, stableIds, compact = false) {
  if (graph.nodes.some(({ manual }) => manual)) return graph
  const positions = new Map(graph.nodes.map((node) => [node.id, node]))
  const gaps = { x: new Map(), y: new Map() }
  for (const edge of graph.edges) {
    const { from, to } = edge
    const { caption, label } = businessChainReadingLabel(edge, library)
    if (!caption || (stableIds && (!stableIds.has(from) || !stableIds.has(to)))) continue
    const a = positions.get(from)
    const b = positions.get(to)
    const axis = a.y === b.y ? 'x' : a.x === b.x ? 'y' : null
    if (!axis) continue
    if (axis === 'y' && library && library.byId.get(from).domain !== library.byId.get(to).domain) continue
    const high = Math.max(a[axis], b[axis])
    const distance = Math.abs(a[axis] - b[axis])
    const card = axis === 'x' ? CHAIN_DESIGN_NODE_SIZE.width : CHAIN_DESIGN_NODE_SIZE.height
    const labelWidth = [...caption].length * 12 + 20
    // Compact horizontal exits leave 12 units at each end and 12 more for label placement.
    const horizontalSpace = Math.max(edge.branchLabel ? 136 : 112, Math.min(168, labelWidth + 36))
    const minimum = axis === 'x' ? (compact ? horizontalSpace : Math.max(136, horizontalSpace)) : (compact || !label ? 76 : 84)
    if (distance < card || distance >= card + minimum) continue
    const extra = card + minimum - distance
    gaps[axis].set(high, Math.max(extra, gaps[axis].get(high) || 0))
  }
  if (!gaps.x.size && !gaps.y.size) return graph
  const shift = (axis, value) => [...gaps[axis]].reduce((offset, [start, extra]) => value >= start ? offset + extra : offset, 0)
  return { ...graph, nodes: graph.nodes.map((node) => ({ ...node, x: node.x + shift('x', node.x), y: node.y + shift('y', node.y) })) }
}

function businessChainStageCaptions(graph, library, productionSteps) {
  const loop = graph.edges.find(({ loopDirection }) => loopDirection === 'forward')
  if (graph.nodes.some(({ manual }) => manual)) return []
  if (!loop) {
    if (!productionSteps) return []
    const side = graph.nodes.find(({ id }) => id === 'step:production_preparation:creates_source:production_plan_adjustment')
    const labels = library.chainDefinitions.get('production_to_inventory')?.readingStages
    if (!side || !labels || !graph.nodes.some(({ id }) => id === 'step:production_plan_adjustment:returns:production_preparation')) return []
    const x = Math.min(...graph.nodes.map((node) => node.x))
    return [
      { key: 'main', label: labels.main, x, y: Math.min(...graph.nodes.map((node) => node.y)) - 50 },
      { key: 'side', label: labels.side, x, y: side.y - 44 },
    ]
  }
  const labels = library.chainDefinitions.get(library.byId.get(loop.from).chainKey)?.readingStages
  if (!labels) return []
  const side = graph.nodes.find(({ id }) => id === loop.from)
  const other = graph.nodes.find(({ id }) => id === loop.to)
  const mainY = Math.min(...graph.nodes.map(({ y }) => y).filter((y) => y > side.y))
  if (side.y !== other.y || !Number.isFinite(mainY)) return []
  const x = Math.min(...graph.nodes.map((node) => node.x))
  return [
    { key: 'side', label: labels.side, x, y: side.y - 62 },
    { key: 'main', label: labels.main, x, y: mainY - 40 },
  ]
}

// Consider row widths formed by consecutive sections and keep the arrangement
// with the largest fit in the available aspect ratio.
function arrangeReadingSections(regions, { width = 3, height = 2 } = {}, direction = 'LR') {
  const screen = width > 0 && height > 0 ? { width, height } : { width: 3, height: 2 }
  const available = orientBusinessChainPoint({ x: screen.width, y: screen.height }, direction)
  const widest = Math.max(0, ...regions.map((region) => region.width))
  const candidates = new Set()
  for (let i = 0; i < regions.length; i++) {
    let row = 0
    for (let j = i; j < regions.length; j++) {
      row += regions[j].width + (j === i ? 0 : sectionGap)
      if (row >= widest) candidates.add(row)
    }
  }
  let best = []
  let bestScale = 0
  for (const capacity of candidates) {
    let left = 0
    let top = 0
    let rowHeight = 0
    let totalWidth = 0
    const frames = regions.map((region) => {
      if (left && left + region.width > capacity) {
        top += rowHeight + sectionGap
        left = 0
        rowHeight = 0
      }
      const frame = { x: left, y: top, width: region.width, height: region.height }
      totalWidth = Math.max(totalWidth, left + region.width)
      left += region.width + sectionGap
      rowHeight = Math.max(rowHeight, region.height)
      return frame
    })
    // Turning the view exchanges both axes with the reciprocal node-size ratios.
    const scale = Math.min(available.x / totalWidth, available.y / (top + rowHeight))
    if (scale > bestScale) {
      best = frames
      bestScale = scale
    }
  }
  return best
}

// Whole-map detail has its own reading coordinates. Saved local and manual layouts remain in the draft.
function layoutWholeChainSections(graph, library, { source, mode, layout = DEFAULT_BUSINESS_CHAIN_LAYOUT, viewportSize, direction }) {
  const chainOf = (id) => library.byId.get(id).chainKey
  // Reserve a heading band on the displayed vertical axis in both orientations.
  const heading = orientBusinessChainPoint({ x: 0, y: sectionHeadingSpace }, direction)
  const regions = []
  for (const { value, label } of library.chains) {
    const members = graph.nodes.filter(({ id }) => chainOf(id) === value)
    if (!members.length) continue
    const edges = graph.edges.filter(({ from, to }) => chainOf(from) === value && chainOf(to) === value)
    const region = { nodes: members, edges, compact: true, salesAcceptance: value === 'sales_to_production' }
    // Match the same runs as the single-chain view before hiding filtered cards.
    const complete = source === graph ? region : {
      nodes: source.nodes.filter(({ id }) => chainOf(id) === value),
      edges: source.edges.filter(({ from, to }) => chainOf(from) === value && chainOf(to) === value),
    }
    // 全图始终使用分区坐标，单链手动位置仅保留在草稿中。
    const grouped = arrangeReadingGroups({
      ...complete, nodes: complete.nodes.map(({ manual: _manual, ...node }) => node),
    }, library, mode, layout)
    const visible = new Set(members.map(({ id }) => id))
    let arranged = grouped?.filter(({ id }) => visible.has(id))
    if (!arranged && value === 'production_to_inventory') {
      arranged = arrangeDetailTracks(region, library, layout, CHAIN_READING_LAYERS.map(({ value }) => value), 'all')
    }
    if (!arranged) {
      const positions = arrangeBusinessChainReading(region, library, layout)
      arranged = members.map((node) => ({ ...node, ...positions.get(node.id) }))
    }
    // 先收紧各领域之间的留白，再排线。两种方向使用同一份分区内坐标。
    if (layout === 'lanes' && grouped) {
      arranged = compactBusinessChainLanes({ nodes: arranged, edges }, library, arranged, mode !== 'all', 'LR').nodes
    }
    const { nodes } = spaceBusinessChainOutlets({ nodes: arranged, edges }, null, undefined, !grouped || mode === 'all')
    const { routes, continuations } = planBusinessChainTracks(nodes, edges, CHAIN_DESIGN_NODE_SIZE, businessChainRoutePoints({ nodes, edges }))
    const points = [...routes.values()].flat()
    const minX = Math.min(0, ...points.map(({ x }) => x - 16))
    const minY = Math.min(0, ...points.map(({ y }) => y - 48))
    // 全图缩至八分之一时仍需容纳 13 CSS px 的完整链名和标题按钮两侧留白。
    const titleWidth = ([...label].length * 13 + 24) * 8
    const width = Math.max(direction === 'TB' ? 0 : titleWidth,
      Math.max(...nodes.map(({ x }) => x + columnStride), ...points.map(({ x }) => x + 32)) - minX + heading.x)
    const height = Math.max(direction === 'TB' ? orientBusinessChainPoint({ x: titleWidth, y: 0 }, direction).y : 0,
      Math.max(...nodes.map(({ y }) => y + CHAIN_DESIGN_NODE_SIZE.height + 100), ...points.map(({ y }) => y + 60)) - minY + heading.y)
    regions.push({ key: value, label, nodes, routes, continuations, minX, minY, width, height })
  }
  const frames = arrangeReadingSections(regions, viewportSize, direction)
  const routePoints = new Map()
  const continuations = new Set()
  const sections = regions.map((region, index) => {
    const frame = frames[index]
    const offset = (point) => ({ ...point, x: frame.x + point.x - region.minX + heading.x, y: frame.y + point.y - region.minY + heading.y })
    for (const [key, points] of region.routes) routePoints.set(key, points.map(offset))
    for (const key of region.continuations) continuations.add(key)
    const nodes = region.nodes.map(offset)
    return { key: region.key, label: region.label, nodes, frame }
  })
  return { ...graph, nodes: sections.flatMap((section) => section.nodes), sections, routePoints, continuations }
}

function arrangeStagePaths(graph, library, primary) {
  if (!graph.edges.some(({ kind }) => kind === 'exception')) return null
  const ids = new Set(graph.nodes.map(({ id }) => id))
  const parts = new Map()
  for (const part of graph.edges.flatMap(({ paths }) => paths || []).flat()) {
    if (ids.has(part.from) && ids.has(part.to)) parts.set(JSON.stringify([part.from, part.to]), part)
  }
  const { edges } = projectBusinessChainDraft({ nodes: graph.nodes, edges: [...parts.values()] }, library)
  const rank = new Map(primary.map(({ id }, index) => [id, index]))
  // A plan-review loop has one entry. Its result may feed a later action.
  // Give it its own row so its return can approach the cards from the outside.
  let sidePath
  for (const { from, to, loopDirection } of edges) {
    if (loopDirection !== 'forward' || rank.has(from) || rank.has(to)) continue
    const entry = edges.find((edge) => edge.to === from && edge.kind === 'known' && rank.has(edge.from))
    if (!entry) continue
    const members = new Set([entry.from, from, to])
    // Multiple approved changes can converge on the same recheck. Only
    // the direct loop entry must be exclusive, not its shared result.
    if (edges.every((edge) => edge.to === to || !members.has(edge.to) || members.has(edge.from))) {
      // Keep the shared continuation after the recheck, leaving the
      // adjustment pair adjacent even when both paths lead to material issue.
      const outgoing = edges.filter((edge) => members.has(edge.from) && !members.has(edge.to))
      const shared = outgoing.find((edge) => outgoing.some((other) => other.to === edge.to && other.from !== edge.from))
      if (shared) {
        let current = shared.to
        while (rank.has(current) && !members.has(current)) {
          members.add(current)
          const source = current
          const following = edges.filter((edge) => edge.kind === 'known' && edge.from === source)
          if (following.length !== 1) break
          current = following[0].to
        }
      }
      sidePath = [...members]
      break
    }
  }
  if (!sidePath) return null

  const ordered = primary.map(({ id }) => id).filter((id) => !sidePath.includes(id))
  const next = new Map(ordered.map((id) => [id, []]))
  for (const { from, to, kind } of edges) {
    if (kind === 'known' && next.has(from) && next.has(to) && rank.get(from) < rank.get(to)) {
      next.get(from).push(to)
    }
  }
  const paths = new Map()
  let mainPath = []
  for (const id of ordered.toReversed()) {
    const tail = next.get(id).reduce((longest, child) => {
      const path = paths.get(child)
      return path.length > longest.length ? path : longest
    }, [])
    const path = [id, ...tail]
    paths.set(id, path)
    if (path.length >= mainPath.length) mainPath = path
  }
  if (mainPath.length < 2) return null

  const columns = Math.max(4, sidePath.length)
  const columnStride = CHAIN_DESIGN_NODE_SIZE.width + 128
  const rowStride = CHAIN_DESIGN_NODE_SIZE.height + 84
  const at = (column, row) => ({ x: 32 + column * columnStride, y: 80 + row * rowStride })
  const positions = new Map(sidePath.map((id, index) => [id, at(index * (columns - 1) / (sidePath.length - 1), 0)]))
  const positionsInRow = [...Array(columns).keys()]
  const cells = new Map()
  const occupied = new Set()
  const place = (id, column, row) => {
    cells.set(id, { column, row })
    occupied.add(row * columns + column)
    positions.set(id, at(column, row))
  }
  mainPath.forEach((id, index) => {
    if (index < columns) {
      place(id, index, 1)
      return
    }
    // Keep one step in the turn so the following row continues vertically and
    // leaves the other side of that row available for outgoing branches.
    const run = Math.floor((index - columns) / (columns + 1)) + 1
    const offset = (index - columns) % (columns + 1)
    const column = Math.max(0, offset - 1)
    place(id, run % 2 ? columns - column - 1 : column, run * 2 + Number(offset > 0))
  })
  for (const id of ordered.filter((id) => !cells.has(id))) {
    const parent = edges.find(({ from, to, kind }) => to === id && kind === 'known' && cells.has(from))
    if (!parent) continue
    const { column, row } = cells.get(parent.from)
    const sideRow = row + (row % 2)
    const first = row === sideRow ? column + 1 : column
    const available = positionsInRow.slice(first).concat(positionsInRow.slice(0, first))
      .find((candidate) => !occupied.has(sideRow * columns + candidate))
    if (available !== undefined) place(id, available, sideRow)
  }
  return positions
}

// The existing graph determines order. Same-domain steps can share a column;
// lanes preserve those columns and separate responsibility without inventing edges.
export function arrangeBusinessChainReading(graph, library, layout = DEFAULT_BUSINESS_CHAIN_LAYOUT) {
  if (graph.nodes.length && graph.nodes.every((node) => node.summary)) {
    const positions = businessChainOverviewPositions(library.overview)
    return new Map(graph.nodes.map(({ id, x, y }) => [id, positions.get(id) || { x, y }]))
  }
  const primary = primarySteps(graph, library)
  if (layout === 'flow' && graph.compact && graph.nodes.length && !graph.nodes.some(({ id }) => library.byId.get(id)?.chainKey === 'production_to_inventory')) {
    const stages = arrangeDetailTracks(graph, library, layout)
    return new Map(stages.map(({ id, x, y }) => [id, { x, y }]))
  }
  if (primary?.length && layout === 'flow') {
    const positions = arrangeStagePaths(graph, library, primary) || new Map()
    let column = 0
    let row = 0
    let previousDomain = null
    if (!positions.size) {
      for (const [index, node] of primary.entries()) {
        const { domain } = library.byId.get(node.id)
        const previousId = primary[index - 1]?.id
        // Leave one extra row for a direct continuation in the same domain.
        const keepTogether = row === 3 && domain === previousDomain && library.stepRelations.some((edge) =>
          edge.from === previousId && edge.to === node.id && edge.kind === 'known' && !edge.dependency
        )
        if (previousDomain !== null && (domain !== previousDomain || (row >= 3 && !keepTogether))) {
          column++
          row = 0
        }
        positions.set(node.id, { x: 32 + column * 230, y: 48 + row++ * 130 })
        previousDomain = domain
      }
    }
    const bottom = Math.max(...[...positions.values()].map((point) => point.y))
    const right = Math.max(...[...positions.values()].map((point) => point.x))
    const free = (point) => ![...positions.values()].some((other) => Math.abs(point.x - other.x) < 196 && Math.abs(point.y - other.y) < 108)
    const extra = graph.nodes.filter((item) => !positions.has(item.id)).sort((a, b) => Number(isBusinessChainStep(library.byId.get(b.id))) - Number(isBusinessChainStep(library.byId.get(a.id))))
    for (const node of extra) {
      const relations = [...library.stepRelations, ...graph.edges]
      const edge = relations.find((item) => item.to === node.id && positions.has(item.from)) || relations.find((item) => item.from === node.id && positions.has(item.to))
      const anchor = edge && positions.get(edge.from === node.id ? edge.to : edge.from)
      const domainAnchor = primary.find((item) => library.byId.get(item.id).domain === library.byId.get(node.id).domain)
      const origin = anchor || positions.get(domainAnchor?.id) || { x: 32, y: 48 }
      const candidates = []
      if (isBusinessChainStep(library.byId.get(node.id))) {
        for (const dx of [0, 230, -230]) {
          for (const dy of [130, 260, 0]) {
            const point = { x: origin.x + dx, y: origin.y + dy }
            if (point.x >= 32 && point.x <= right && point.y >= 48 && point.y <= bottom) candidates.push(point)
          }
        }
      }
      let position = candidates.find(free)
      if (!position) {
        position = { x: origin.x, y: bottom + 170 }
        while (!free(position)) position.y += 130
      }
      positions.set(node.id, position)
    }
    return positions
  }
  const ordered = arrangeBusinessChainGraph(graph)
  const original = new Map(graph.nodes.map((node) => [node.id, node]))
  const domain = (id) => library.byId.get(id)?.domain || original.get(id)?.domain || 'group'
  const sorted = [...ordered].sort(([, a], [, b]) => a.x - b.x || a.y - b.y)
  const columns = new Map()
  for (const [id, position] of sorted) {
    const parents = graph.edges.filter((edge) => edge.to === id && columns.has(edge.from) && ordered.get(edge.from).x < position.x)
    const exceptionParent = graph.salesAcceptance && layout === 'lanes' && parents.find((edge) =>
      edge.kind === 'exception' && original.get(edge.from)?.sourceIds && original.get(id)?.sourceIds && domain(edge.from) === domain(id)
    )
    if (exceptionParent) {
      columns.set(id, columns.get(exceptionParent.from))
      continue
    }
    columns.set(id, parents.length ? Math.max(...parents.map((edge) =>
      columns.get(edge.from) + (layout === 'flow' && domain(edge.from) === domain(id) ? 0 : 1)
    )) : 0)
  }
  const positions = new Map()
  // Whole-map sections already reserve a heading band and lane padding.
  // Keep plain channels compact; labelled exits grow in spaceBusinessChainOutlets.
  const rowHeight = CHAIN_DESIGN_NODE_SIZE.height + 42
  const stride = graph.compact ? CHAIN_DESIGN_NODE_SIZE.width + 48 : columnStride
  if (layout === 'lanes') {
    const runs = arrangeLaneRuns(graph, sorted, domain, stride, rowHeight, CHAIN_DESIGN_NODE_SIZE.height + lanePaddingTop + lanePaddingBottom + (graph.compact ? 12 : laneGap))
    if (runs) return runs
    const domains = [...new Set(sorted.map(([id]) => domain(id)))]
    let top = 48
    for (const key of domains) {
      const rows = new Map()
      for (const [id] of sorted.filter(([id]) => domain(id) === key)) {
        const column = columns.get(id)
        const row = rows.get(column) || 0
        rows.set(column, row + 1)
        positions.set(id, { x: 32 + column * stride, y: top + row * rowHeight })
      }
      const lastRow = Math.max(...rows.values()) - 1
      const bottom = top + lastRow * rowHeight + CHAIN_DESIGN_NODE_SIZE.height + lanePaddingBottom
      top = bottom + (graph.compact ? 12 : laneGap) + lanePaddingTop
    }
  } else {
    const rows = new Map()
    for (const [id] of sorted) {
      const column = columns.get(id)
      const row = rows.get(column) || 0
      rows.set(column, row + 1)
      positions.set(id, { x: 32 + column * columnStride, y: 48 + row * rowHeight })
    }
  }
  return positions
}

export function businessChainLaneBands(graph, library, direction = 'LR') {
  if (graph.sections) {
    return graph.sections.flatMap((section) =>
      businessChainLaneBands({ nodes: section.nodes }, library, direction).map((band) => ({
        ...band, chainKey: section.key, chainLabel: section.label,
      }))
    )
  }
  const domains = [...new Set(graph.nodes.filter((node) => !node.summary).map((node) => library.byId.get(node.id).domain))]
  return domains.map((domain) => {
    const nodes = graph.nodes.filter((node) => !node.summary && library.byId.get(node.id).domain === domain)
    const left = Math.min(...nodes.map((node) => node.x)) - (direction === 'TB' ? 60 : 16)
    const top = Math.min(...nodes.map((node) => node.y)) - lanePaddingTop
    const origin = orientBusinessChainPoint({ x: left, y: top }, direction)
    const end = orientBusinessChainPoint({
      x: Math.max(...graph.nodes.map((node) => node.x + CHAIN_DESIGN_NODE_SIZE.width)) + 16,
      y: Math.max(...nodes.map((node) => node.y + CHAIN_DESIGN_NODE_SIZE.height)) + (graph.laneBottomPadding ?? lanePaddingBottom),
    }, direction)
    return {
      domain,
      ...origin,
      width: end.x - origin.x,
      height: end.y - origin.y,
    }
  })
}

// Compact only the reading projection, keeping user-placed nodes and the saved layout intact.
function compactBusinessChainLanes(graph, library, stableNodes, stepsOnly, direction) {
  if (!stableNodes.length || graph.nodes.some((node) => node.manual)) return graph
  const domainOf = (node) => library.byId.get(node.id).domain
  const bands = businessChainLaneBands({ ...graph, nodes: stableNodes }, library).sort((a, b) => a.y - b.y)
  const lanes = new Map()
  const gap = stepsOnly ? laneGap : detailLaneGap
  const verticalDetail = direction === 'TB' && !stepsOnly
  const bottomPadding = verticalDetail ? 5 : lanePaddingBottom
  let bottom = bands[0].y - gap
  for (const band of bands) {
    const top = bottom + gap
    // 隐去异常层后只压缩空行，仍给出口条件、回线和箭头留出通道。
    const members = stableNodes.filter((node) => domainOf(node) === band.domain)
    const rows = [...new Set(members.map((node) => node.y))].sort((a, b) => a - b)
    const positions = new Map()
    const minY = top + lanePaddingTop
    let maxY = minY
    // 纵向泳道中，前后相隔至少一整列的独立片段可共用一条轨道，不挤占相邻分支的线路。
    const occupiedColumns = []
    for (const [index, y] of rows.entries()) {
      const xs = members.filter((node) => node.y === y).map((node) => node.x)
      const independent = verticalDetail && xs.every((x) => occupiedColumns.every((other) => Math.abs(x - other) >= 2 * columnStride))
      if (!independent) {
        const distance = index ? y - rows[index - 1] : 0
        maxY += stepsOnly ? distance : Math.min(distance, CHAIN_DESIGN_NODE_SIZE.height + 76)
        occupiedColumns.length = 0
      }
      occupiedColumns.push(...xs)
      positions.set(y, maxY)
    }
    lanes.set(band.domain, { positions, offset: band.y - top, minY, maxY })
    bottom = maxY + CHAIN_DESIGN_NODE_SIZE.height + bottomPadding
  }

  // 只消除整列空位，临时查阅节点沿用基础图的列坐标。
  const columns = [...new Set(stableNodes.map(({ x }) => x))].sort((a, b) => a - b)
  const emptySpans = []
  for (let index = 1; index < columns.length; index++) {
    const start = columns[index - 1] + columnStride
    const width = Math.floor((columns[index] - start) / columnStride) * columnStride
    if (width > 0) emptySpans.push({ start, width })
  }
  const xInView = (x) => x - emptySpans.reduce(
    (removed, { start, width }) => removed + Math.min(width, Math.max(0, x - start)),
    0
  )
  const positions = new Map(stableNodes.map((node) => [
    node.id, { ...node, x: xInView(node.x), y: lanes.get(domainOf(node)).positions.get(node.y) },
  ]))
  // Inspection can reveal neighbors while the inspector is open. Use a free column
  // in their lane so opening details keeps the existing steps under the pointer.
  for (const node of graph.nodes) {
    if (positions.has(node.id)) continue
    const domain = domainOf(node)
    if (!lanes.has(domain)) {
      const y = bottom + gap + lanePaddingTop
      lanes.set(domain, { offset: node.y - y, minY: y, maxY: y })
      bottom = y + CHAIN_DESIGN_NODE_SIZE.height + bottomPadding
    }
    const lane = lanes.get(domain)
    const y = Math.max(lane.minY, Math.min(node.y - lane.offset, lane.maxY))
    let x = xInView(node.x)
    const row = [...positions.values()].filter((other) => Math.abs(other.y - y) < CHAIN_DESIGN_NODE_SIZE.height)
    const occupied = (candidateX) => row.some((other) => Math.abs(other.x - candidateX) < columnStride)
    while (occupied(x)) x += columnStride
    positions.set(node.id, { ...node, x, y })
  }
  return { ...graph, laneBottomPadding: bottomPadding, nodes: graph.nodes.map((node) => positions.get(node.id)) }
}
