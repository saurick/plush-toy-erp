import { projectBusinessChainMap } from './devBusinessChainMap.mjs'
import { assessBusinessChainConnection } from './devBusinessChainDesign.mjs'
import { businessChainPathKey } from './devBusinessChainDesignView.mjs'
import { bpmnElementRole } from '../../common/components/diagram/diagramConnections.mjs'
import { chainMark } from './devChainSymbols.mjs'
import { businessChainBaseLayer, businessChainWireKind, minimumChainLayer, projectBusinessChainReading } from './devBusinessChainReading.mjs'

// 原始关系保留在 paths 供选线回查。折叠过单据的两步只有同一变体交接、明确的
// 办理规则或相符的前后状态才能接续；引用、纠正和只读派生不产生顺序流。
function sequencePath(path, library) {
  const { from } = path[0]
  const { to } = path.at(-1)
  const { status, handoff, relation } = assessBusinessChainConnection(library, from, to)
  if (status !== 'known') return false
  if (handoff === 'scheduled') return true
  const source = library.byId.get(from)
  const target = library.byId.get(to)
  if (source.terminal || relation.kind === 'correction') return false
  const step = relation.evidence?.step
  const rule = library.chainDefinitions.get(target.chainKey)?.edges.find(({ key }) => key === step?.edgeKey)?.connectionRule
  if (rule === 'loop' || (rule === 'sequence' && path.length === 1)) return true
  if (relation.dependency || step?.ports?.outcomeKind === 'derives') return false
  return handoff === 'compatible' || (target.terminal && target.type === 'result') ||
    (source.parentId && source.parentId === target.parentId)
}

function connection(edge, library, meaning) {
  if (edge.kind === 'unknown') return 'pending'
  const element = (id) => {
    const node = library.byId.get(id)
    return bpmnElementRole(chainMark(node.type, node.terminal))
  }
  const a = element(edge.from)
  const b = element(edge.to)
  // 只读守卫可以核对已有结果，但不能作为该事实的写入方。查询本身的派生结果仍可作数据输出。
  if (a === 'activity' && b === 'data' && edge.paths.some((path) => {
    const { from, to } = path.at(-1)
    const step = library.byPair.get(JSON.stringify([from, to]))?.evidence?.step
    return step?.factBoundary === 'read_only' && step.ports?.outcomeKind === 'requires'
  })) return 'directedAssociation'
  if ((a === 'data' && b === 'activity') || (a === 'activity' && b === 'data')) return 'dataAssociation'
  if (a !== 'activity' || (b !== 'activity' && b !== 'end') || edge.kind === 'correction' ||
      (b !== 'end' && meaning === 'reference')) return 'directedAssociation'
  return edge.paths.length && edge.paths.every((path) => sequencePath(path, library)) ? 'main' : 'directedAssociation'
}

// 明细中保留输入和产出，恢复登记事实草稿与后续办理之间的顺序流。
// 只投影本图两段均可见的完整路径，不跨过滤范围、变体或未登记的中间步骤。
function visibleHandoffs(edges, library) {
  const connections = new Map(edges.map((edge) => [JSON.stringify([edge.from, edge.to]), edge]))
  const result = []
  for (const { from, to, paths, kind, dependency } of library.stepRelations) {
    if (!paths || kind === 'correction' || connections.has(JSON.stringify([from, to]))) continue
    const visible = paths.filter((path) =>
      path[0].evidence?.step?.ports?.outcomeKind === 'creates_fact_draft' &&
      path.every((part) => connections.get(JSON.stringify([part.from, part.to]))?.wireKind === 'dataAssociation') &&
      sequencePath(path, library))
    if (!visible.length) continue
    const edge = {
      from,
      to,
      paths: visible,
      kind,
      dependency,
      key: businessChainPathKey(from, to, kind, dependency),
      readingLabel: visible[0].at(-1).readingLabel,
    }
    connections.set(JSON.stringify([from, to]), edge)
    result.push({ ...edge, wireKind: 'main', pathKind: businessChainWireKind(edge, library) })
  }
  return result
}

// 两个窄层都读已有的步骤投影。跨单据办理须经过 sequencePath 判定，
// 只保留已登记的异常/纠正关联，绝不把来源引用换成顺序流。
export function singleChainDrawing(draft, library, mode, layer) {
  const source = projectBusinessChainMap(draft, library, mode, { automaticLayout: true })
  const complete = businessChainDrawing(source, library, mode)
  if (layer === 'all') return { ...complete, relationLayer: layer, totalNodes: complete.nodes.length }
  const steps = mode === 'mainline' && !draft.map.expandedNodes.length ? source : projectBusinessChainMap(
    { ...draft, map: { ...draft.map, expandedNodes: [] } }, library, 'mainline', { automaticLayout: true }
  )
  const skeleton = steps === source ? complete : businessChainDrawing(steps, library, 'mainline')
  const base = businessChainBaseLayer(library.chainDefinitions.get(draft.map.chainKey))
  const nodes = skeleton.nodes.filter(({ id }) => {
    const required = minimumChainLayer(library.byId.get(id), library)
    return required === 'mainline' || (layer === 'exception' && required === 'exception')
  })
  const visible = new Set(nodes.map(({ id }) => id))
  const candidates = skeleton.edges.filter((edge) => {
    if (!visible.has(edge.from) || !visible.has(edge.to)) return false
    const branch = ['return', 'correction', 'exception'].includes(edge.pathKind)
    return !branch || layer === 'exception' || base !== 'mainline'
  })
  // 先连登记的办理与分支。只有折叠后断开的步骤才保留必要的有向关联，
  // 如批准订单到仓库登记实收。方向、记法、接入条件和原始路径均不改写。
  const groups = new Map(nodes.map(({ id }) => [id, id]))
  const shown = new Set()
  const include = (edge) => {
    const from = groups.get(edge.from)
    const to = groups.get(edge.to)
    shown.add(edge.key)
    if (from !== to) {
      for (const [id, group] of groups) if (group === to) groups.set(id, from)
    }
  }
  const references = []
  for (const edge of candidates) {
    if (edge.wireKind === 'directedAssociation' && edge.pathKind === 'reference') references.push(edge)
    else if (edge.wireKind !== 'dataAssociation' && edge.kind !== 'unknown') include(edge)
  }
  for (const edge of references) {
    if (groups.get(edge.from) !== groups.get(edge.to)) include(edge)
  }
  const edges = candidates.filter((edge) => shown.has(edge.key))
  const folded = new Map()
  for (const edge of complete.edges) {
    if (shown.has(edge.key)) continue
    for (const id of [edge.from, edge.to]) {
      if (visible.has(id)) folded.set(id, (folded.get(id) || 0) + 1)
    }
  }
  return { ...skeleton, nodes, edges, folded, relationLayer: layer, totalNodes: complete.nodes.length }
}

// 在分区布局和端口分配前补全办理路径，屏幕、几何检查和导出使用同一组线。
export function projectBusinessChainDrawing(graph, library, options) {
  const drawing = graph.relationLayer ? graph : businessChainDrawing(graph, library, options.mode)
  return projectBusinessChainReading(drawing, library, options)
}

export function businessChainDrawing(graph, library, mode) {
  const edges = graph.edges.map((edge) => {
    const meaning = businessChainWireKind(edge, library)
    if (mode === 'overview') return { ...edge, wireKind: meaning }
    const wireKind = connection(edge, library, meaning)
    const pathKind = meaning === 'main' && wireKind === 'directedAssociation' ? 'reference' : meaning
    // 分支标签来自同一流程变体的登记出口，聚焦某一条路径后仍保留条件标记。
    const conditional = edge.branchLabel || edge.paths.some(([first]) =>
      first && library.byPair.get(JSON.stringify([first.from, first.to]))?.conditional)
    const flowOrigin = wireKind === 'main' && conditional ? 'conditional' : undefined
    return { ...edge, wireKind, pathKind, flowOrigin }
  })
  if (mode === 'overview') return { ...graph, edges }
  // 业务步骤也可以逐段展开中间记录。与节点明细共用同一条顺序流，避免切换粒度改变办理含义。
  edges.push(...visibleHandoffs(edges, library))
  const exits = Map.groupBy(edges.filter((edge) => edge.wireKind === 'main'), (edge) => edge.from)
  for (const group of exits.values()) {
    // 多个兼容后续不能推定为同时启动。按登记出口区分各变体，不从分支数量猜网关。
    const multiple = group.length > 1
    const labeled = multiple && group.every((edge) => edge.branchLabel || edge.readingLabel)
    for (const edge of group) {
      if (edge.flowOrigin || labeled) {
        edge.flowOrigin = 'conditional'
        // 单独查看一个出口时图例仍须解释条件菱形，异常和回接保留各自的含义。
        if (edge.pathKind === 'main') edge.pathKind = 'condition'
      } else if (multiple && !edge.paths.every((path) => assessBusinessChainConnection(library, path[0].from, path.at(-1).to).handoff === 'scheduled')) {
        edge.wireKind = 'directedAssociation'
        if (edge.pathKind === 'main') edge.pathKind = 'reference'
      }
    }
  }
  return { ...graph, edges }
}
