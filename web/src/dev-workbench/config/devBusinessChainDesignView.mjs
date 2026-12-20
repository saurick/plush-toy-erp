import { alignedTrack, PORT_ALIGNMENT_TOLERANCE, visibleRun } from '../../common/components/diagram/diagramRouting.mjs'
import { planBusinessChainTracks } from './devBusinessChainTracks.mjs'

// Presentation only: every condensed path retains its original draft edges.
export const CHAIN_DISPLAY_OPTIONS = {
  overview: { label: '链路概览', description: '每条链路一张卡' },
  mainline: { label: '业务步骤', description: '看办理顺序和参与岗位' },
  all: { label: '节点明细', description: '进一步显示单据、记录和结果' },
}
export const CHAIN_LAYOUT_OPTIONS = {
  lanes: { label: '业务泳道', description: '按业务领域分组' },
  flow: { label: '阶段排布', description: '按办理顺序排列' },
}

export const CHAIN_DESIGN_NODE_SIZE = Object.freeze({ width: 176, height: 88 })
export const CHAIN_ARROW_SIZE = 10.5
export const CHAIN_EDGE_LABEL_SIZE = Object.freeze({ height: 28, horizontalPadding: 10 })

export const CHAIN_CANVAS_RELATIONS = Object.freeze({
  known: '办理 / 推进',
  crossLane: '跨泳道办理',
  exception: '异常分支',
  resume: '回接 / 重新办理',
  correction: '过账后纠正',
  unknown: '待核对的参考线',
  supplies: '供给关系',
  cross_cuts: '横切影响',
  reference: '引用 · 使用上游对象或结果',
  handoff: '接手 · 由下一岗位办理',
  continuation: '接续 · 系统推进或登记结果',
})

export const CHAIN_RELATION_CUES = Object.freeze({ reference: '引用', handoff: '接手', continuation: '接续' })

export const CHAIN_DESIGN_OUTLINE_GROUPS = Object.freeze([
  { key: 'rectangular', label: '直角' },
  { key: 'rounded', label: '圆角' },
  { key: 'double', label: '双边框' },
  { key: 'shallow-cut', label: '四角浅切' },
])

const NODE_OUTLINE_BY_TYPE = {
  business_action: 'rounded',
  record: 'double',
  system: 'shallow-cut',
}

export function businessChainNodeOutline(type, terminal = false) {
  if (terminal && type === 'result') return 'capsule'
  return NODE_OUTLINE_BY_TYPE[type] || 'rectangular'
}

export const CHAIN_TERMINAL_LEGEND = '胶囊 · 本次流程结束'
export const CHAIN_RECORD_END_LEGEND = '双框带终止标记 · 本次流程在此记录结束'
export const CHAIN_OUTLET_LEGEND = '连线条件 · 点选可查看完整说明'
export const CHAIN_CONTINUATION_LEGEND = '同号圆标接续同一条线，箭头指向下一步。点选任一端可查看两端。'

export function businessChainSystemOutlinePath({ x = 0, y = 0, width, height }, inset = 0) {
  const left = x + inset
  const top = y + inset
  const right = x + width - inset
  const bottom = y + height - inset
  const cut = Math.min(11, (right - left) / 3, (bottom - top) / 4)
  return `M ${left + cut} ${top} H ${right - cut} L ${right} ${top + cut} V ${bottom - cut} L ${right - cut} ${bottom} H ${left + cut} L ${left} ${bottom - cut} V ${top + cut} Z`
}

export function businessChainRoleHighlight(nodeRoles, selectedRoles) {
  const labels = selectedRoles.filter(({ value }) => nodeRoles.includes(value)).map(({ label }) => label)
  if (!labels.length) return null
  const shared = labels.length > 1
  return { kind: shared ? 'shared' : 'single', text: shared ? `共同 · ${labels.join('、')}` : labels[0] }
}

// The same mapping converts a vertical drop position back to the saved coordinates.
export function orientBusinessChainPoint(point, direction, nodeSize = CHAIN_DESIGN_NODE_SIZE) {
  if (direction !== 'TB') return point
  const { width, height } = nodeSize
  return { x: point.y * (width / height), y: point.x * (height / width) }
}
const stepTypes = new Set(['business_action', 'system'])
export const isBusinessChainStep = (node) =>
  !node.splitInto &&
  !node.representedBy &&
  (stepTypes.has(node.type) || (node.type === 'task' && !!node.processNode))
const pair = (edge) => JSON.stringify([edge.from, edge.to])

export function businessChainPathKey(from, to, kind, dependency, branchLabel) {
  const parts = [from, to, kind, dependency]
  if (branchLabel) parts.push(branchLabel)
  return JSON.stringify(parts)
}

export function businessChainPathKind(kinds) {
  if (kinds.includes('unknown')) return 'unknown'
  if (kinds.includes('exception')) return 'exception'
  if (kinds.includes('correction')) return 'correction'
  return 'known'
}

export function businessChainEdgeLabel(edge) {
  return edge.branchLabel ?? edge.readingLabel ?? edge.overview?.readingLabel ?? ''
}

export function projectBusinessChainDraft(
  draft,
  library,
  mode = 'mainline',
  expandedNodes = []
) {
  const incoming = new Map(draft.nodes.map(({ id }) => [id, []]))
  const outgoing = new Map(draft.nodes.map(({ id }) => [id, []]))
  for (const edge of draft.edges) {
    incoming.get(edge.to).push(edge)
    outgoing.get(edge.from).push(edge)
  }
  const visible = new Set(
    draft.nodes
      .filter(({ id }) => {
        const node = library.byId.get(id)
        const adjacent = [...incoming.get(id), ...outgoing.get(id)]
        return (
          mode === 'all' ||
          expandedNodes.includes(id) ||
          isBusinessChainStep(node) ||
          node.terminal ||
          !adjacent.length ||
          adjacent.some((edge) => edge.kind === 'unknown')
        )
      })
      .map(({ id }) => id)
  )
  // Keep an object-only component visible when no business step can anchor it.
  const reachable = new Set([...visible].filter((id) => isBusinessChainStep(library.byId.get(id))))
  const queue = [...reachable]
  for (const id of queue) {
    for (const edge of [...incoming.get(id), ...outgoing.get(id)]) {
      for (const next of [edge.from, edge.to]) {
        if (!reachable.has(next)) {
          reachable.add(next)
          queue.push(next)
        }
      }
    }
  }
  for (const { id } of draft.nodes) if (!reachable.has(id)) visible.add(id)
  const groups = new Map()
  const collect = (from, to, path) => {
    // Feedback within a condensed node remains available in its inline details.
    if (from === to) return
    const kind = businessChainPathKind(path.map((edge) =>
      edge.kind === 'unknown' ? 'unknown' : library.byPair.get(pair(edge))?.kind
    ))
    const dependency = path.some(
      (edge) => library.byPair.get(pair(edge))?.dependency
    )
    const branchLabel = kind !== 'unknown' && library.byPair.get(pair(path[0]))?.branchLabel
    const key = businessChainPathKey(from, to, kind, dependency, branchLabel)
    if (!groups.has(key)) {
      groups.set(key, { key, from, to, kind, dependency, ...(branchLabel && { branchLabel }), paths: [] })
    }
    groups.get(key).paths.push(path)
  }
  for (const from of visible) {
    const walk = (id, path, visited) => {
      for (const edge of outgoing.get(id)) {
        const next = [...path, edge]
        if (visible.has(edge.to)) collect(from, edge.to, next)
        else if (!visited.has(edge.to)) {
          walk(edge.to, next, new Set([...visited, edge.to]))
        }
      }
    }
    walk(from, [], new Set([from]))
  }
  const edges = [...groups.values()]
  const returnParts = new Map()
  if (mode === 'all' || expandedNodes.length) {
    for (const { loopDirection, paths, readingLabel } of projectBusinessChainDraft(draft, library).edges) {
      if (loopDirection !== 'return') continue
      const [path] = paths
      path.forEach((part, index) => returnParts.set(pair(part), index === path.length - 1 ? readingLabel : ''))
    }
  }
  const exceptionDirections = new Set(edges.filter(({ kind }) => kind === 'exception').map(pair))
  for (const edge of edges) {
    if (returnParts.size && edge.paths.every((path) => path.every((part) => returnParts.has(pair(part))))) {
      edge.loopDirection = 'return'
    }
    const arrivals = new Set(edge.paths.map((path) => {
      const key = pair(path.at(-1))
      return returnParts.get(key) || library.byPair.get(key)?.readingLabel
    }))
    if (edge.kind === 'unknown') {
      edge.readingLabel = CHAIN_CANVAS_RELATIONS.unknown
    } else if (arrivals.size === 1 && !arrivals.has(undefined)) {
      const [caption] = arrivals
      edge.readingLabel = caption
    } else if (edge.kind === 'correction') {
      const actions = new Set(edge.paths.flat().map((part) => library.byPair.get(pair(part)))
        .filter((relation) => relation?.kind === edge.kind)
        .map((relation) => relation.evidence.step.label))
      const [caption] = actions
      if (actions.size === 1 && caption.length <= 12) edge.readingLabel = caption
    }
    // Only a concrete round trip uses the optional wording for returning to an action.
    if (edge.kind !== 'exception' || edge.paths.length !== 1 ||
      !exceptionDirections.has(pair({ from: edge.to, to: edge.from }))) continue
    const [path] = edge.paths
    const departure = library.byPair.get(pair(path[0]))
    const arrival = library.byPair.get(pair(path.at(-1)))
    if (!departure || !arrival?.evidence?.step?.label || departure.kind === arrival.kind) continue
    edge.loopDirection = arrival.kind === 'exception' ? 'forward' : 'return'
    edge.readingLabel = arrival.loopLabel || arrival.readingLabel || arrival.evidence.step.label
  }
  return {
    nodes: draft.nodes.filter(({ id }) => visible.has(id)),
    edges,
  }
}

export function businessChainNodeContext(library, nodeId) {
  const ids = new Set([nodeId])
  const queue = [nodeId]
  for (const id of queue) {
    for (const edge of [
      ...library.relations,
      ...(library.explorationRelations || []),
    ]) {
      if (edge.from !== id && edge.to !== id) continue
      const next = edge.from === id ? edge.to : edge.from
      if (ids.has(next)) continue
      ids.add(next)
      // Include the selected step's input/output, plus their associated actions and tasks.
      // Stop at the next business object rather than treating the whole chain as one task.
      if (id === nodeId || isBusinessChainStep(library.byId.get(next))) {
        queue.push(next)
      }
    }
  }
  for (const id of [...ids]) {
    for (const related of library.byId.get(id).relatedNodeIds || []) {
      ids.add(related)
    }
    for (const part of library.byId.get(id).splitInto || []) ids.add(part)
  }
  return [...ids].map((id) => library.byId.get(id))
}

// 只在所属对象中选状态。创建其他单据时先看新单据，原单仍可单独查看。
export function businessNodeStatePreview(catalog, node, context) {
  const associated = !node.machineKeys.length
  const keys = associated ? [...new Set(context.flatMap((item) => item.machineKeys))] : node.machineKeys
  const flows = keys.map((key) => catalog.flows.find((flow) => flow.key === key)).filter(Boolean)
  const own = node.steps.filter((step) => step.toNodeKey === node.source.key)
  const transitions = node.steps.flatMap((step) => step.stateTransitionRefs)
  const results = (own.length ? own : node.steps).flatMap((step) => step.resultStateRefs)
  const inputs = node.steps.flatMap((step) => step.preconditionStateRefs)
  const changes = transitions.map(({ machineKey, from }) => ({ machineKey, stateKey: from }))
  const candidates = own.length || node.type === 'system' ? [...results, ...changes, ...inputs] : [...changes, ...results, ...inputs]
  const initial = (flow) => {
    if (flow.states.some(({ key }) => key === node.statePreviewStart)) return node.statePreviewStart
    return candidates.find(({ machineKey }) => machineKey === flow.key)?.stateKey || flow.initialStates[0] || flow.states[0].key
  }
  const candidate = candidates.find(({ machineKey }) => keys.includes(machineKey))
  const first = flows.find((flow) => flow.states.some(({ key }) => key === node.statePreviewStart)) ||
    flows.find((flow) => flow.key === candidate?.machineKey) ||
    flows[0]
  return { flows, first, initial, associated }
}

const relationGroups = [
  { category: 'tasks', label: '岗位任务', types: ['task'] },
  { category: 'documents', label: '单据与记录', types: ['document', 'master', 'record', 'process'] },
  { category: 'actions', label: '办理步骤', types: ['business_action', 'system'] },
]

// Context membership alone never establishes an order. Only use registered edges
// around the selection, keeping alternate names on the action they represent.
export function businessNodeRelations(library, node, context) {
  const peers = context.filter((item) => item.id !== node.id && relationGroups.some((group) => group.types.includes(item.type)))
  const visible = new Map([node, ...peers].map((item) => [item.id, { node: item, aliases: [] }]))
  for (const item of peers) {
    const action = visible.get(item.representedBy)
    if (!action) continue
    action.aliases.push(item)
    visible.delete(item.id)
  }
  const current = visible.get(node.id)
  visible.delete(node.id)
  const take = (id, upstream) => {
    const row = []
    for (const edge of library.explorationRelations) {
      if ((upstream ? edge.to : edge.from) !== id) continue
      const key = upstream ? edge.from : edge.to
      if (!visible.has(key)) continue
      row.push({ ...visible.get(key), edge })
      visible.delete(key)
    }
    return row
  }
  const above = take(node.id, true)
  const below = take(node.id, false)
  // A second row is unambiguous only when it connects to one common node.
  const extend = (row, upstream) => row.length === 1 && !row[0].edge.dependency
    ? take(row[0].node.id, upstream) : []
  const before = extend(above, true)
  const after = extend(below, false)
  // Keep a decision's own handoff under its branch. Shared or ambiguous
  // successors stay in the directory instead of being attributed to one outcome.
  const exits = (id) => library.explorationRelations.filter((edge) => edge.from === id && !edge.dependency)
  for (const branch of below.filter((item) => item.edge.branchLabel)) {
    const edges = exits(branch.node.id)
    if (branch.node.rejectionCommand) {
      const end = edges.map((edge) => library.byId.get(edge.to))
        .find((target) => target.terminal && target.processNode?.definitionKey === branch.node.processNode?.definitionKey)
      branch.end = end?.label
      continue
    }
    const links = edges.filter((edge) => visible.has(edge.to))
    if (links.length !== 1 || below.some((peer) => peer !== branch &&
      exits(peer.node.id).some((edge) => edge.to === links[0].to))) continue
    const [link] = links
    branch.next = [{ ...visible.get(link.to), edge: link }]
    visible.delete(link.to)
    const records = exits(link.to).filter((edge) => ['document', 'record'].includes(visible.get(edge.to)?.node.type))
    if (records.length === 1) {
      const [record] = records
      branch.next.push({ ...visible.get(record.to), edge: record })
      visible.delete(record.to)
    }
  }
  const related = relationGroups.map(({ category, label, types }) => ({
    category,
    label,
    items: [...visible.values()].filter((item) => types.includes(item.node.type)),
  })).filter((group) => group.items.length)
  return { current, above, below, before, after, related }
}

export function businessChainNeighbors(library, nodeId, direction) {
  const node = library.byId.get(nodeId)
  const matches = (edge) =>
    direction === 'upstream' ? edge.to === nodeId : edge.from === nodeId
  const direct = (library.explorationRelations || library.relations).filter(
    matches
  )
  if (!isBusinessChainStep(node) || node.processNode) return direct
  const steps = library.stepRelations.filter(matches)
  const covered = new Set(
    steps.flatMap((edge) => (edge.paths || []).flat().map(pair))
  )
  // Source documents and final results have no neighboring action to condense into.
  // Retain these boundaries so "no preceding action" does not mean "no source".
  return [
    ...steps,
    ...direct.filter((edge) => {
      const other = library.byId.get(
        direction === 'upstream' ? edge.from : edge.to
      )
      return (
        other.catalogKind === 'node' &&
        !isBusinessChainStep(other) &&
        !covered.has(pair(edge))
      )
    }),
  ]
}

export function expandBusinessChainView(
  draft,
  library,
  nodeId,
  direction = 'both',
  targetId = null
) {
  const nodes = new Map(draft.nodes.map((node) => [node.id, node]))
  const edges = new Map(draft.edges.map((edge) => [pair(edge), edge]))
  const anchor = nodes.get(nodeId) || { x: 32, y: 48 }
  nodes.set(nodeId, { id: nodeId, ...anchor })
  const directions =
    direction === 'both' ? ['upstream', 'downstream'] : [direction]
  for (const side of directions) {
    const adjacent = businessChainNeighbors(library, nodeId, side)
    for (const edge of adjacent) {
      const id = side === 'upstream' ? edge.from : edge.to
      if (targetId && targetId !== id) continue
      edges.set(pair(edge), { from: edge.from, to: edge.to, kind: 'known' })
      if (nodes.has(id)) continue
      const x = anchor.x + (side === 'upstream' ? -252 : 252)
      let { y } = anchor
      const column = [...nodes.values()]
        .filter((node) => Math.abs(node.x - x) < 200)
        .sort((a, b) => a.y - b.y)
      for (const neighbor of column) {
        if (Math.abs(neighbor.y - y) < 112) y = neighbor.y + 132
      }
      nodes.set(id, { id, x, y })
    }
  }
  return { ...draft, nodes: [...nodes.values()], edges: [...edges.values()] }
}

export function arrangeBusinessChainGraph(graph) {
  const outgoing = new Map(graph.nodes.map(({ id }) => [id, []]))
  for (const edge of graph.edges) {
    if (edge.kind !== 'unknown') outgoing.get(edge.from).push(edge)
  }
  const active = new Set()
  const visited = new Set()
  const back = new Set()
  const ordered = []
  const visit = (id) => {
    if (visited.has(id)) return
    visited.add(id)
    active.add(id)
    for (const edge of outgoing.get(id)) {
      if (active.has(edge.to)) back.add(edge.key)
      else visit(edge.to)
    }
    active.delete(id)
    ordered.unshift(id)
  }
  graph.nodes.forEach(({ id }) => visit(id))
  const levels = new Map(graph.nodes.map(({ id }) => [id, 0]))
  for (const id of ordered) {
    for (const edge of outgoing.get(id)) {
      if (!back.has(edge.key)) {
        levels.set(edge.to, Math.max(levels.get(edge.to), levels.get(id) + 1))
      }
    }
  }
  const columns = new Map()
  for (const node of graph.nodes) {
    const column = levels.get(node.id)
    if (!columns.has(column)) columns.set(column, [])
    columns.get(column).push(node.id)
  }
  const rows = new Map()
  const positions = new Map()
  for (const [column, ids] of [...columns].sort(([a], [b]) => a - b)) {
    const rank = (id) => {
      const parents = graph.edges.filter(
        (edge) => edge.to === id && rows.has(edge.from) && !back.has(edge.key)
      )
      return parents.length
        ? parents.reduce((sum, edge) => sum + rows.get(edge.from), 0) /
            parents.length
        : 0
    }
    ids.sort((a, b) => rank(a) - rank(b))
    ids.forEach((id, row) => {
      rows.set(id, row)
      positions.set(id, { x: 32 + column * 252, y: 48 + row * 156 })
    })
  }
  return positions
}

export function layoutBusinessChainDraft(draft, library, mode = 'mainline') {
  const graph = projectBusinessChainDraft(draft, library, mode)
  const positions = arrangeBusinessChainGraph(graph)
  const bottom =
    Math.max(48, ...[...positions.values()].map(({ y }) => y)) + 180
  let hidden = 0
  return {
    ...draft,
    nodes: draft.nodes.map((node) => {
      const position = positions.get(node.id) || {
        x: 32 + (hidden % 3) * 252,
        y: bottom + Math.floor(hidden++ / 3) * 132,
      }
      return { ...node, ...position }
    }),
  }
}

const routeClearance = 8
const routeLaneGap = 16
const routeLeads = [24, 16, 32]
const routePortOffsets = [0, -16, 16, -32, 32]
const routeTrackSpacing = 24
const routeCornerRadius = 6
// Prefer nearby detours while preserving short connections to the intended card side.
const routeCrossingCost = routeTrackSpacing * 6.5

function businessChainRoutingSpace(nodes, width, height, horizontal = new Map(), vertical = new Map()) {
  return {
    nodes,
    width,
    height,
    positions: new Map(nodes.map((node) => [node.id, node])),
    tracks: [...new Set(nodes.flatMap(({ y }) => [y - routeLaneGap, y + height + routeLaneGap]))],
    horizontal,
    vertical,
  }
}

// Index occupied intervals in both orientations. Disjoint parts of a track remain reusable.
function visitRouteSegments(points, space, visit) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const horizontal = a.y === b.y
    const low = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y)
    const high = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y)
    if (low < high) {
      const parallel = horizontal ? space.horizontal : space.vertical
      const perpendicular = horizontal ? space.vertical : space.horizontal
      visit(parallel, horizontal ? a.y : a.x, low, high, perpendicular)
    }
  }
}

function reserveRoute(points, space) {
  visitRouteSegments(points, space, (tracks, axis, low, high) => {
    if (!tracks.has(axis)) tracks.set(axis, [])
    tracks.get(axis).push([low, high])
  })
}

function releaseRoute(points, space) {
  visitRouteSegments(points, space, (tracks, axis, low, high) => {
    const intervals = tracks.get(axis)
    const index = intervals?.findIndex(([a, b]) => a === low && b === high) ?? -1
    if (index < 0) throw new Error('Missing occupied business chain route segment')
    intervals.splice(index, 1)
    if (!intervals.length) tracks.delete(axis)
  })
}

function routeSegmentClearsCards({ nodes, width, height }, a, b, from, to) {
  const left = Math.min(a.x, b.x)
  const right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y)
  const bottom = Math.max(a.y, b.y)
  return !nodes.some((node) =>
    node !== from && node !== to &&
    right > node.x - routeClearance && left < node.x + width + routeClearance &&
    bottom > node.y - routeClearance && top < node.y + height + routeClearance)
}

const strictlyBetween = (value, a, b, margin = 0) => value > Math.min(a, b) + margin && value < Math.max(a, b) - margin

// Keep a short stem on the same card face when its turn crosses another stem at that face.
function separateCrossedPort(space, points, node, incoming) {
  if (points.length < 3) return points
  const ordered = incoming ? points.toReversed() : points
  const [port, turn, before] = ordered
  const horizontal = port.y === turn.y
  const along = horizontal ? 'x' : 'y'
  const across = horizontal ? 'y' : 'x'
  const face = port[along]
  const bend = turn[along]
  const offset = port[across]
  const approachedFrom = before[across]
  if (face === bend || Math.abs(face - bend) > 2 * routeTrackSpacing ||
    bend !== before[along] || offset === approachedFrom) return points

  const parallel = horizontal ? space.horizontal : space.vertical
  const perpendicular = horizontal ? space.vertical : space.horizontal
  const crossed = [...parallel].filter(([axis, tracks]) => strictlyBetween(axis, offset, approachedFrom) &&
    tracks.some(([a, b]) => (a === face || b === face) && strictlyBetween(bend, a, b)))
  if (!crossed.length) return points

  const halfSize = (horizontal ? space.height : space.width) / 2
  const center = node[across] + halfSize
  const slots = routePortOffsets
    .filter((shift) => Math.abs(shift) <= halfSize - routeClearance)
    .map((shift) => center + shift)
    .filter((axis) => strictlyBetween(axis, offset, approachedFrom) && Math.abs(axis - approachedFrom) >= 3 * routeCornerRadius &&
      crossed.every(([sibling]) => strictlyBetween(sibling, offset, axis)))
    .sort((a, b) => Math.abs(a - offset) - Math.abs(b - offset))
  const low = Math.min(face, bend)
  const high = Math.max(face, bend)
  for (const axis of slots) {
    if (parallel.get(axis)?.some(([a, b]) => a <= high && b >= low)) continue
    if ([...perpendicular].some(([position, tracks]) => strictlyBetween(position, face, bend) &&
      tracks.some(([a, b]) => strictlyBetween(axis, a, b)))) continue
    const start = { ...port, [across]: axis }
    const next = { ...turn, [across]: axis }
    if (!routeSegmentClearsCards(space, start, next, node, null)) continue
    const updated = [start, next, ...ordered.slice(2)]
    return incoming ? updated.reverse() : updated
  }
  return points
}

function betterRoute(candidate, current) {
  if (!candidate) return false
  if (!current) return true
  if (candidate.overlap !== current.overlap) return candidate.overlap < current.overlap
  if (candidate.outer !== current.outer) return candidate.outer
  return candidate.cost < current.cost
}

function routeBetweenCards(space, from, to, { sideLanes = 8, outside = false } = {}) {
  const { width, height, tracks } = space
  const port = (center, halfSize, across, occupied) => {
    for (const offset of routePortOffsets) {
      if (Math.abs(offset) > halfSize - routeClearance) continue
      const axis = center + offset
      if (!occupied.get(axis)?.some(([a, b]) => a <= across && b >= across)) return axis
    }
    return center
  }
  const startX = from.x + width
  const endX = to.x
  const start = { x: startX, y: port(from.y + height / 2, height / 2, startX, space.horizontal) }
  const end = { x: endX, y: port(to.y + height / 2, height / 2, endX, space.horizontal) }
  const clear = (points) => points.slice(1).every((next, index) => routeSegmentClearsCards(
    space, points[index], next, index === 0 ? from : null, index === points.length - 2 ? to : null
  ))
  let best = null
  const consider = (points, outer = false) => {
    let cost = 0
    let overlap = 0
    let crossings = 0
    visitRouteSegments(points, space, (occupied, axis, low, high, perpendicular) => {
      cost += high - low
      for (const [otherAxis, intervals] of occupied) {
        const distance = Math.abs(otherAxis - axis)
        if (distance >= routeTrackSpacing) continue
        for (const [a, b] of intervals) {
          const common = Math.max(0, Math.min(high, b) - Math.max(low, a))
          // Short endpoint stems may approach each other. Long parallel runs
          // need enough separation to trace each line and its arrow by eye.
          const crowded = Math.max(0, common - routeTrackSpacing)
          if (!distance) overlap += common
          cost += (1 - distance / routeTrackSpacing) * (common + 2 * crowded)
        }
      }
      // Only the interiors intersect. Touching a port or a turn is not a crossing.
      for (const [otherAxis, intervals] of perpendicular) {
        if (otherAxis <= low || otherAxis >= high) continue
        for (const [a, b] of intervals) if (a < axis && axis < b) crossings++
      }
    })
    const candidate = { points, outer, overlap, crossings, cost: cost + crossings * routeCrossingCost }
    if (betterRoute(candidate, best) && clear(points)) best = candidate
  }
  const gap = end.x - start.x
  if (!outside && gap >= routeClearance * 2) {
    if (start.y === end.y) {
      consider([start, end])
    } else {
      const top = Math.max(from.y, to.y) + routeClearance
      const bottom = Math.min(from.y, to.y) + height - routeClearance
      const track = alignedTrack(start.y, end.y, top, bottom)
      if (track !== null) {
        consider([{ x: startX, y: track }, { x: endX, y: track }])
        if (best?.cost === gap) return best
      }
      const middle = (start.x + end.x) / 2
      const bends = [middle]
      if (gap >= routeLaneGap * 2) bends.push(start.x + routeLaneGap, end.x - routeLaneGap)
      for (const x of new Set([...bends, middle - routeTrackSpacing, middle + routeTrackSpacing])) {
        if (x < start.x + routeClearance || x > end.x - routeClearance) continue
        consider([start, { x, y: start.y }, { x, y: end.y }, end])
      }
    }
  }
  if (best?.cost === gap + Math.abs(end.y - start.y)) return best
  // Distant steps can leave and enter through a free side of the cards. Separate
  // these spans above/below the row instead of piling them onto the mainline ports.
  if ((outside || Math.abs(start.y - end.y) <= height * 2) && Math.abs(from.x - to.x) >= width) {
    for (const side of [-1, 1]) {
      const startY = from.y + (side > 0 ? height : 0)
      const endY = to.y + (side > 0 ? height : 0)
      const outerY = side > 0 ? Math.max(startY, endY) : Math.min(startY, endY)
      const x1 = port(from.x + width / 2, width / 2, startY, space.vertical)
      const x2 = port(to.x + width / 2, width / 2, endY, space.vertical)
      const clearance = outside ? routeLaneGap * 2 : routeLaneGap
      for (let lane = 0; lane < sideLanes; lane++) {
        const y = outerY + side * (clearance + lane * routeTrackSpacing)
        consider([{ x: x1, y: startY }, { x: x1, y }, { x: x2, y }, { x: x2, y: endY }], outside)
      }
    }
  }
  if (outside && best && !best.overlap) return best
  const middleY = (start.y + end.y) / 2
  const nearby = [middleY, from.y - routeLaneGap, from.y + height + routeLaneGap,
    to.y - routeLaneGap, to.y + height + routeLaneGap]
  const detour = (y, leads = routeLeads) => {
    for (const out of leads) {
      for (const into of leads) {
        const startX = start.x + out
        const endX = end.x - into
        consider([start, { x: startX, y: start.y }, { x: startX, y },
          { x: endX, y }, { x: endX, y: end.y }, end])
      }
    }
  }
  for (const y of new Set(nearby)) detour(y)
  if (!best || best.overlap || best.crossings || best.cost > Math.abs(gap) + Math.abs(end.y - start.y) + width) {
    const top = Math.min(from.y, to.y) - routeLaneGap
    const bottom = Math.max(from.y, to.y) + height + routeLaneGap
    for (let lane = 1; lane < sideLanes; lane++) {
      detour(top - lane * routeTrackSpacing)
      detour(bottom + lane * routeTrackSpacing)
    }
  }
  if (!best) {
    for (const y of [...tracks].sort((a, b) => Math.abs(a - middleY) - Math.abs(b - middleY))) {
      detour(y)
      if (best) break
    }
  }
  if (best?.overlap) {
    const wider = [...routeLeads, 40, 48, 64]
    for (const y of new Set([...nearby, ...tracks])) {
      detour(y, wider)
      if (!best.overlap) break
    }
  }
  return best
}

export function roundedBusinessChainRoute(points) {
  const vertices = []
  for (const next of points) {
    const previous = vertices.at(-1)
    if (previous && previous.x === next.x && previous.y === next.y) continue
    const before = vertices.at(-2)
    if (before && (
      (before.x === previous.x && previous.x === next.x && (previous.y - before.y) * (next.y - previous.y) > 0) ||
      (before.y === previous.y && previous.y === next.y && (previous.x - before.x) * (next.x - previous.x) > 0)
    )) vertices.pop()
    vertices.push(next)
  }
  const segments = []
  const corners = new Map()
  const lengthOf = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
  const towards = (a, b, distance) => ({
    x: a.x + Math.sign(b.x - a.x) * distance,
    y: a.y + Math.sign(b.y - a.y) * distance,
  })
  const first = vertices[0]
  const d = [`M ${first.x} ${first.y}`]
  let start = first
  for (let index = 1; index < vertices.length; index++) {
    const corner = vertices[index]
    const after = vertices[index + 1]
    const horizontal = start.y === corner.y
    const turns = after && (corner.y === after.y) !== horizontal
    const radius = turns ? Math.min(routeCornerRadius, lengthOf(vertices[index - 1], corner) / 3, lengthOf(corner, after) / 3) : 0
    const end = towards(corner, start, radius)
    const length = lengthOf(start, end)
    const coordinate = horizontal ? 'x' : 'y'
    const lineTo = horizontal ? 'H' : 'V'
    d.push(`${lineTo} ${end[coordinate]}`)
    segments.push({ start, end, horizontal, length })
    start = radius ? towards(corner, after, radius) : corner
    if (radius) {
      corners.set(segments.length - 1, { start: end, control: corner, end: start })
      d.push(`Q ${corner.x} ${corner.y} ${start.x} ${start.y}`)
    }
  }
  if (!segments.length) {
    // Dragging two ports together can leave a labelled exit at a single point.
    segments.push({ start, end: start, horizontal: true, length: 0 })
  }
  return { d: d.join(' '), segments, corners }
}

// Both axes use the same upright label centered over the straight run.
export function placeBusinessChainLabel(segments, width, height, obstacles, arrow = 0) {
  const gap = 4
  for (const segment of [...segments].sort((a, b) => b.length - a.length)) {
    const run = visibleRun(segment, 0, segment === segments.at(-1) ? arrow : 0)
    if (!run || run.length < (segment.horizontal ? width : height) + 2 * gap) continue
    const left = run.x - width / 2
    const top = run.y - height / 2
    const right = left + width
    const bottom = top + height
    if (obstacles.every((box) => box.segment === segment || box.top >= bottom + gap || box.bottom <= top - gap ||
      box.left >= right + gap || box.right <= left - gap)) return { left, top, right, bottom }
  }
  return null
}

// A short exit uses a callout beside the adjoining cards.
export function placeBusinessChainOutlet(segments, width, height, obstacles, { extent, cards, from, to }) {
  const gap = 4
  const margin = 2
  const place = (anchor, left, top) => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    anchor,
    x: Math.max(left, Math.min(anchor.x, left + width)),
    y: Math.max(top, Math.min(anchor.y, top + height)),
  })
  const free = (box) => obstacles.every((other) => box.right + margin <= other.left || box.left >= other.right + margin ||
    box.bottom + margin <= other.top || box.top >= other.bottom + margin)
  const spanInside = (a, b, low, high) => {
    if (a === b) return a > low && a < high ? [-Infinity, Infinity] : [Infinity, -Infinity]
    const near = (low - a) / (b - a)
    const far = (high - a) / (b - a)
    return [Math.min(near, far), Math.max(near, far)]
  }
  const leaderClearsCards = ({ anchor, x, y }) => cards.every((card) => {
    const [enterX, exitX] = spanInside(anchor.x, x, card.left, card.right)
    const [enterY, exitY] = spanInside(anchor.y, y, card.top, card.bottom)
    return Math.max(0, enterX, enterY) >= Math.min(1, exitX, exitY)
  })
  for (const { start, end, horizontal } of segments) {
    const anchor = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
    const { x, y } = anchor
    const candidates = horizontal ? [
      [x - width / 2, y - height - gap], [x + gap, from.bottom + gap],
      [x - width / 2, from.top - height - gap], [to.left + gap, to.bottom + gap],
    ] : [
      [x + gap, y - height / 2], [from.left - width - gap, from.bottom + gap],
      [x - width - gap, y - height / 2], [to.left - width - gap, to.top + gap], [to.right + gap, to.top + gap],
    ]
    for (let step = 1; step <= 6; step++) {
      const offset = step * 12
      for (const dx of [0, -offset, offset]) {
        for (const dy of [-offset, offset]) candidates.push([x + dx - width / 2, y + dy - height / 2])
      }
    }
    for (const [left, top] of candidates) {
      const box = place(anchor, left, top)
      if (left >= extent.left && top >= extent.top && box.right <= extent.right && box.bottom <= extent.bottom &&
        free(box) && leaderClearsCards(box)) return box
    }
  }
  // A tightly packed or hand-overlapped graph can exhaust every nearby gap.
  // Attach the caption at the nearest clear outer margin.
  const { start, end } = segments[0]
  const anchor = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const outside = [
    [anchor.x - width / 2, Math.min(...obstacles.map((box) => box.top)) - height - gap],
    [anchor.x - width / 2, Math.max(...obstacles.map((box) => box.bottom)) + gap],
    [Math.min(...obstacles.map((box) => box.left)) - width - gap, anchor.y - height / 2],
    [Math.max(...obstacles.map((box) => box.right)) + gap, anchor.y - height / 2],
  ].map(([left, top]) => place(anchor, left, top))
  const distance = (box) => Math.hypot(box.x - anchor.x, box.y - anchor.y)
  outside.sort((a, b) => distance(a) - distance(b))
  return outside.find(leaderClearsCards) || outside[0]
}

const routingRank = (edge) => edge.loopDirection === 'return' ? 2 : edge.kind === 'known' ? 0 : 1

// Choose gaps in the saved coordinate system so both directions use the same route.
export function businessChainRoutePoints({ nodes, edges, routePoints = new Map(), nodeSize = CHAIN_DESIGN_NODE_SIZE, stageCaptions }) {
  const remaining = edges.filter((edge) => !routePoints.has(edge.key))
  if (!remaining.length) return routePoints
  const { width, height } = nodeSize
  const forward = businessChainRoutingSpace(nodes, width, height)
  const sideways = ({ x, y }) => ({ x: y, y: x })
  const cross = businessChainRoutingSpace(
    nodes.map((node) => ({ id: node.id, ...sideways(node) })), height, width, forward.vertical, forward.horizontal
  )
  const span = (edge) => {
    const from = forward.positions.get(edge.from)
    const to = forward.positions.get(edge.to)
    return Math.abs(from.x - to.x) + Math.abs(from.y - to.y)
  }
  // Reserve aligned ports first so a diagonal approach cannot force a straight
  // continuation off its track. The original order still controls the keyboard.
  const rank = (edge) => {
    const from = forward.positions.get(edge.from)
    const to = forward.positions.get(edge.to)
    return stageCaptions?.length && from.y === to.y && edge.loopDirection !== 'return' ? -1 : routingRank(edge)
  }
  const order = remaining.sort((a, b) => rank(a) - rank(b) || span(a) - span(b))
  const routes = new Map(routePoints)
  for (const points of routes.values()) reserveRoute(points, forward)
  for (const edge of order) {
    const from = forward.positions.get(edge.from)
    const to = forward.positions.get(edge.to)
    const sideFrom = cross.positions.get(edge.from)
    const sideTo = cross.positions.get(edge.to)
    const outside = edge.loopDirection === 'return'
    const along = () => {
      const reverse = !outside && to.x + width <= from.x
      const route = reverse ? routeBetweenCards(forward, to, from) : routeBetweenCards(forward, from, to, { outside })
      return reverse && route ? { ...route, points: route.points.toReversed() } : route
    }
    const across = (sideLanes = 2) => {
      const reverse = from.y > to.y
      const options = { sideLanes, outside }
      const route = reverse ? routeBetweenCards(cross, sideTo, sideFrom, options) : routeBetweenCards(cross, sideFrom, sideTo, options)
      if (!route) return null
      return { ...route, points: (reverse ? route.points.toReversed() : route.points).map(sideways) }
    }
    const sameColumn = Math.abs(from.x - to.x) <= PORT_ALIGNMENT_TOLERANCE && Math.abs(to.y - from.y) >= height
    let route = sameColumn ? across() : along()
    if (!route || route.overlap || route.crossings || (outside && !route.outer)) {
      const alternate = sameColumn ? along() : across()
      if (betterRoute(alternate, route)) route = alternate
    }
    if (route && (route.overlap || (outside && !route.outer))) {
      const wider = across(8)
      if (betterRoute(wider, route)) route = wider
    }
    let points = route?.points
    if (!points) {
      // Hand-placed cards can overlap and leave no unobstructed route.
      const start = { x: from.x + width, y: from.y + height / 2 }
      const end = { x: to.x, y: to.y + height / 2 }
      const middle = (start.x + end.x) / 2
      points = [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end]
    }
    reserveRoute(points, forward)
    routes.set(edge.key, points)
  }
  for (const { key, from, to } of order) {
    let points = routes.get(key)
    for (const [id, incoming] of [[from, false], [to, true]]) {
      const adjusted = separateCrossedPort(forward, points, forward.positions.get(id), incoming)
      if (adjusted === points) continue
      releaseRoute(points, forward)
      reserveRoute(adjusted, forward)
      routes.set(key, adjusted)
      points = adjusted
    }
  }
  return routes
}

const crossingSamples = 12
const crossingTolerance = 1e-7

const vector = (a, b) => ({ x: b.x - a.x, y: b.y - a.y })
const determinant = (a, b) => a.x * b.y - a.y * b.x
const interpolate = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

function strokePoint({ start, control, end }, t) {
  if (t === 0) return start
  if (t === 1) return end
  if (!control) return interpolate(start, end, t)
  return interpolate(interpolate(start, control, t), interpolate(control, end, t), t)
}

function strokeTangent({ start, control, end }, t) {
  return control ? interpolate(vector(start, control), vector(control, end), t) : vector(start, end)
}

function strokeParts({ segments, corners }) {
  const parts = []
  let length = 0
  const add = (shape) => {
    const steps = shape.control ? crossingSamples : 1
    const samples = [{ point: shape.start, t: 0, distance: length }]
    for (let index = 1; index <= steps; index++) {
      const t = index / steps
      const point = strokePoint(shape, t)
      const delta = vector(samples.at(-1).point, point)
      length += Math.hypot(delta.x, delta.y)
      samples.push({ point, t, distance: length })
    }
    if (length === samples[0].distance) return
    const { start, end } = shape
    parts.push({
      ...shape,
      samples,
      from: samples[0].distance,
      to: length,
      left: Math.min(start.x, end.x),
      right: Math.max(start.x, end.x),
      top: Math.min(start.y, end.y),
      bottom: Math.max(start.y, end.y),
    })
  }
  segments.forEach((segment, index) => {
    add(segment)
    if (corners.has(index)) add(corners.get(index))
  })
  return { parts, length, gaps: [], crossings: [] }
}

function findStrokeCrossings(a, b, lengthA, lengthB, visit) {
  if (a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top) return
  for (let i = 1; i < a.samples.length; i++) {
    const p = a.samples[i - 1]
    const q = a.samples[i]
    const u = vector(p.point, q.point)
    for (let j = 1; j < b.samples.length; j++) {
      const r = b.samples[j - 1]
      const s = b.samples[j]
      const v = vector(r.point, s.point)
      const det = determinant(u, v)
      if (Math.abs(det) < crossingTolerance) continue
      const positions = vector(p.point, r.point)
      const crossA = determinant(positions, v) / det
      const crossB = determinant(positions, u) / det
      if (crossA < -crossingTolerance || crossA > 1 + crossingTolerance ||
        crossB < -crossingTolerance || crossB > 1 + crossingTolerance) continue
      const t = Math.min(1, Math.max(0, crossA))
      const w = Math.min(1, Math.max(0, crossB))
      const first = p.distance + t * (q.distance - p.distance)
      const second = r.distance + w * (s.distance - r.distance)
      if (!strictlyBetween(first, 0, lengthA, crossingTolerance) || !strictlyBetween(second, 0, lengthB, crossingTolerance)) continue
      const slopeA = strokeTangent(a, p.t + t * (q.t - p.t))
      const slopeB = strokeTangent(b, r.t + w * (s.t - r.t))
      if (Math.abs(determinant(slopeA, slopeB)) < crossingTolerance) continue
      visit(first, second)
    }
  }
}

const gapContains = (gaps, distance) => gaps.some(([start, end]) => strictlyBetween(distance, start, end))

function crossingGap({ route, stroke, part, distance }, keepStraight, short = false) {
  // The 18-unit reserve covers the hovered arrow's 16.38-unit reach and the round cap.
  const tip = stroke.length - (route.kind === 'unknown' ? 1 : 18)
  let low = keepStraight ? part.from + 1 : 1
  let high = Math.min(tip, keepStraight ? part.to - 1 : stroke.length)
  // Nearby openings can overlap. Keep this stroke at a crossing whose other
  // stroke has already been interrupted.
  for (const { at, peerGaps, peerDistance } of stroke.crossings) {
    if (!gapContains(peerGaps, peerDistance)) continue
    if (at < distance) low = Math.max(low, at + 1)
    else high = Math.min(high, at - 1)
  }
  const half = keepStraight || short ? 5 : 3.5
  const before = Math.min(half, distance - low)
  const after = Math.min(half, high - distance)
  const minimum = short ? 1.75 : 3
  return before >= minimum && after >= minimum && before + after >= 6 ? [distance - before, distance + after] : null
}

function mergeCrossingGaps(intervals) {
  const spans = []
  for (const [start, end] of intervals.sort(([a], [b]) => a - b)) {
    const previous = spans.at(-1)
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end)
    else spans.push([start, end])
  }
  return spans
}

function retainCrossingDirection(crossings, short = false) {
  for (const [upper, lower] of crossings) {
    const opened = ({ stroke, distance }) => gapContains(stroke.gaps, distance)
    if (opened(upper) || opened(lower)) continue
    // Preserve the higher priority line when both sides have room. Prefer a
    // straight run before cutting an original rounded corner.
    const options = [lower, upper]
    let choice
    for (const keepStraight of short ? [false] : [true, false]) {
      const candidates = keepStraight ? options.filter(({ part }) => !part.control) : options
      choice = candidates.map((run) => ({ run, span: crossingGap(run, keepStraight, short) })).find(({ span }) => span)
      if (choice) break
    }
    if (!choice) continue
    choice.run.stroke.gaps.push(choice.span)
  }
}

function businessChainCrossingGaps(routes, points) {
  const length = ({ key }) => {
    const path = points.get(key)
    return path.slice(1).reduce((total, point, index) => {
      const previous = path[index]
      return total + Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y)
    }, 0)
  }
  const ordered = routes.map((route) => ({ route, length: length(route), stroke: strokeParts(route) }))
    .sort((a, b) => routingRank(a.route) - routingRank(b.route) || a.length - b.length || a.route.key.localeCompare(b.route.key))
  const intersections = []
  ordered.forEach((upper, index) => {
    for (const lower of ordered.slice(index + 1)) {
      for (const a of upper.stroke.parts) {
        for (const b of lower.stroke.parts) {
          findStrokeCrossings(a, b, upper.stroke.length, lower.stroke.length, (first, second) => {
            intersections.push([{ ...upper, part: a, distance: first }, { ...lower, part: b, distance: second }])
            upper.stroke.crossings.push({ at: first, peerGaps: lower.stroke.gaps, peerDistance: second })
            lower.stroke.crossings.push({ at: second, peerGaps: upper.stroke.gaps, peerDistance: first })
          })
        }
      }
    }
  })
  retainCrossingDirection(intersections)
  // Fit asymmetric gaps only after the ordinary gaps have been reserved.
  retainCrossingDirection(intersections, true)
  return new Map(ordered.filter(({ stroke }) => stroke.gaps.length).map(({ route, stroke }) => [route.key, stroke]))
}

function strokeParameter(part, distance) {
  if (distance === part.from) return 0
  if (distance === part.to) return 1
  const index = part.samples.findIndex((sample) => sample.distance >= distance)
  const before = part.samples[index - 1]
  const after = part.samples[index]
  return before.t + (after.t - before.t) * (distance - before.distance) / (after.distance - before.distance)
}

function drawStrokeRange(parts, start, end) {
  const commands = []
  for (const part of parts) {
    if (end <= part.from || start >= part.to) continue
    const from = strokeParameter(part, Math.max(start, part.from))
    const to = strokeParameter(part, Math.min(end, part.to))
    const first = strokePoint(part, from)
    const last = strokePoint(part, to)
    if (!commands.length) commands.push(`M ${first.x} ${first.y}`)
    if (part.control) {
      const tangent = strokeTangent(part, from)
      const control = from === 0 && to === 1 ? part.control : {
        x: first.x + tangent.x * (to - from),
        y: first.y + tangent.y * (to - from),
      }
      commands.push(`Q ${control.x} ${control.y} ${last.x} ${last.y}`)
    } else {
      commands.push(part.horizontal ? `H ${last.x}` : `V ${last.y}`)
    }
  }
  return commands.join(' ')
}

function drawSeparatedStroke({ parts, length, gaps }) {
  let start = 0
  const paths = []
  for (const [low, high] of mergeCrossingGaps(gaps)) {
    paths.push(drawStrokeRange(parts, start, low))
    start = high
  }
  paths.push(drawStrokeRange(parts, start, length))
  return paths.join(' ')
}

export function routeBusinessChainEdges(graph, direction = 'LR') {
  // Overview cards are much wider than they are tall. Route them in display
  // coordinates so rotating a narrow overview still leaves room at the ports.
  const oriented = graph.nodeSize && graph.separateTracks && direction === 'TB'
  const nodes = oriented
    ? graph.nodes.map((node) => ({ ...node, ...orientBusinessChainPoint(node, direction, graph.nodeSize) }))
    : graph.nodes
  const preferred = businessChainRoutePoints(oriented ? { ...graph, nodes } : graph)
  const { routes: points, continuations } = graph.separateTracks
    ? planBusinessChainTracks(nodes, graph.edges, graph.nodeSize || CHAIN_DESIGN_NODE_SIZE, preferred, Boolean(graph.nodeSize))
    : { routes: preferred, continuations: graph.continuations }
  let number = 0
  const routes = graph.edges.map((edge) => {
    const path = points.get(edge.key).map((point) => oriented ? point : orientBusinessChainPoint(point, direction, graph.nodeSize))
    if (!continuations?.has(edge.key)) return { ...edge, ...roundedBusinessChainRoute(path) }
    const start = roundedBusinessChainRoute(path.slice(0, 2))
    const end = roundedBusinessChainRoute(path.slice(2))
    return {
      ...edge,
d: `${start.d} ${end.d}`,
segments: [...start.segments, ...end.segments],
corners: new Map(),
      continuation: { number: ++number, ports: path.slice(1, 3) },
    }
  })
  const openings = businessChainCrossingGaps(routes, points)
  return routes.map(({ corners: _corners, ...edge }) => {
    const stroke = openings.get(edge.key)
    // The hit area and label placement still use the continuous route.
    return stroke ? { ...edge, paintD: drawSeparatedStroke(stroke) } : edge
  })
}

function directPorts(library, node) {
  const upstream = businessChainNeighbors(library, node.id, 'upstream')
  const downstream = businessChainNeighbors(library, node.id, 'downstream')
  // A requirement pointing to a business object describes a use of that object.
  const movesReference = (edge) => node.id.startsWith('node:') && edge.dependency
  return {
    inputs: upstream.filter((edge) => !movesReference(edge)),
    outputs: [...downstream, ...upstream.filter(movesReference).map((edge) => ({ ...edge, from: edge.to, to: edge.from }))],
  }
}

function portGraph(library, node, relations) {
  const edges = relations.map((edge) => ({
    from: edge.from,
    to: edge.to,
    label: edge.branchLabel || edge.readingLabel || (edge.dependency ? '引用' : undefined),
    condition: edge.evidence.condition,
    branch: Boolean(edge.dependency || edge.branchLabel || edge.kind === 'exception' || edge.kind === 'correction'),
  }))
  const nodeIDs = new Set([node.id, ...edges.flatMap(({ from, to }) => [from, to])])
  return {
    direction: 'LR',
    nodes: [...nodeIDs].map((id) => {
      const item = library.byId.get(id)
      return { key: id, label: item.label, diagramType: item.type, domain: item.domain, terminal: item.terminal }
    }),
    edges,
  }
}

export function businessChainPorts(library, node) {
  if (node.splitInto?.length) return null
  const { inputs, outputs } = directPorts(library, node)
  const relations = [...inputs, ...outputs]
  return { inputs, outputs, graph: relations.length ? portGraph(library, node, relations) : null }
}
