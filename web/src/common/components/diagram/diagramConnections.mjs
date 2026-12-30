// 领域含义与画法分开，编辑器和导出仍需按每条边读取依赖、交接、关联和来源。
const dependencies = {
  main: {
    name: '主流程连接',
    tone: 'textMuted',
    hint: '沿箭头查看主流程的办理顺序。',
  },
  condition: {
    name: '条件分支',
    tone: 'warning',
    dash: '5 3',
    hint: '满足条件时沿对应出口办理。',
  },
  exception: {
    name: '异常分支',
    tone: 'danger',
    dash: '8 3 3 3',
    hint: '发生退回、阻塞或异常时，查看处置或终止去向。',
  },
  return: {
    name: '恢复与回接',
    tone: 'success',
    hint: '分支办理后，回到指定环节复查或继续办理。',
  },
  handoff: {
    name: '业务移交',
    tone: 'success',
    open: true,
    hint: '将结果交给箭头所指的环节，接收结果需另行核对。',
  },
}

export const LINEAGE_LINKS = Object.freeze({
  supply: {
    name: '数据供给',
    tone: 'relation',
    dash: '7 3',
    hint: '从数据产出方指向使用方，不代表已经触发办理。',
  },
  reference: {
    name: '来源引用',
    tone: 'relation',
    dash: '3 3',
    open: true,
    hint: '从当前记录追溯来源，不代表流程退回。',
  },
  correction: {
    name: '过账后纠正',
    tone: 'relation',
    dash: '9 3 2 3',
    hint: '保留原过账事实，另记退货、调差或冲正。',
  },
})

const associations = {
  dataAssociation: {
    name: '数据关联',
    tone: 'textMuted',
    dash: '1 4',
    open: true,
    hint: '从输入数据指向活动，或从活动指向产出。数据关联不触发下一步。',
  },
  directedAssociation: {
    name: '有向关联',
    tone: 'textMuted',
    dash: '1 4',
    open: true,
    hint: '核对关联依据，不能据此认定流程接续或自动过账。',
  },
  association: {
    name: '无向关联',
    tone: 'textMuted',
    undirected: true,
    hint: '只表示彼此相关，不表示办理先后或数据流向。',
  },
  pending: {
    name: '待核对关系',
    tone: 'textMuted',
    undirected: true,
    dash: '1.5 3',
    hint: '关系依据或方向尚未核实，不能据此判断去向。',
  },
}

export const CONNECTIONS = Object.freeze({ ...dependencies, ...LINEAGE_LINKS, ...associations })

export const FLOW_LABELS = Object.freeze({ bpmn: '推进流', lineage: '数据与账据流' })

// 只有图源能确定连线用途。同一条虚线在时序图里可以是返回消息，在血缘图里可以是来源引用。
const legendTitles = Object.freeze({
  ...FLOW_LABELS,
  state: '状态转换',
  drd: '决策依赖',
  entities: '实体关系',
  sequence: '消息交互',
  association: '对象关联',
  flowchart: '流程连接',
  tree: '决策分支',
  c4Container: '系统交互',
  c4Deployment: '部署连接',
  topology: '网络连接',
  dependency: '依赖关系',
  mindmap: '主题分支',
  structure: '结构关系',
})

export const REGISTERED_LEGEND_NOTATIONS = Object.freeze(Object.keys(legendTitles))

export function connectionLegendSections(kinds, notation) {
  const groups = Map.groupBy(kinds, (kind) => {
    if (!Object.hasOwn(CONNECTIONS, kind)) throw new Error('图例使用了未登记的连线')
    if (!Object.hasOwn(legendTitles, notation)) throw new Error('连线图例缺少已登记的图种分类')
    if (notation === 'dependency' && (kind === 'supply' || kind === 'correction')) return FLOW_LABELS.lineage
    if (notation === 'bpmn') {
      if (kind === 'main') return FLOW_LABELS.bpmn
      if (Object.hasOwn(LINEAGE_LINKS, kind)) return FLOW_LABELS.lineage
      if (kind === 'dataAssociation' || kind === 'directedAssociation') return 'BPMN 关联'
      if (kind === 'pending') return '待核对关系'
      if (['condition', 'exception', 'return', 'handoff'].includes(kind)) return '路径含义'
      throw new Error('BPMN 连线未登记图例分类')
    }
    return legendTitles[notation]
  })
  return [...groups].map(([label, items]) => ({ label, kinds: items }))
}

export const MERMAID_WIRE_CLASSES = Object.freeze({
  condition: 'diagramConditionWire',
  exception: 'diagramWarningWire',
  return: 'diagramReturnWire',
  correction: 'diagramCorrectionWire',
  reference: 'diagramReferenceWire',
})

export const CONNECTION_TONES = {
  textMuted: 'var(--erp-text-muted)',
  warning: 'var(--erp-warning-text)',
  danger: 'var(--erp-visual-danger-text)',
  success: 'var(--erp-visual-success-text)',
  relation: 'var(--erp-visual-closed-text)',
}

// 路径解释顺序流的业务含义，不改变箭头或线型。默认流斜杠和活动条件菱形分别由图源指定。
const bpmnPaths = {
  main: { name: '常规流转', tone: CONNECTIONS.main.tone },
  otherwise: { name: '默认路径', tone: CONNECTIONS.main.tone, flowOrigin: 'default' },
  condition: CONNECTIONS.condition,
  exception: CONNECTIONS.exception,
  return: CONNECTIONS.return,
  handoff: CONNECTIONS.handoff,
  passed: { name: '通过与放行', tone: 'success' },
  idle: { name: '未经过的路径', tone: CONNECTIONS.main.tone, weight: 1.2 },
}

export const bpmnPathTypes = Object.freeze(Object.fromEntries(
  Object.entries(bpmnPaths).map(([key, { name, tone, flowOrigin, weight }]) =>
    [key, { name, color: CONNECTION_TONES[tone], flowOrigin, weight }])
))

// 同一个业务结果在不同记法下保留语义色，箭头和线型遵循当前图形的规则。
const transitions = {
  main: '常规转换',
  condition: '条件转换',
  exception: '退回或异常',
  return: '恢复或重开',
  correction: '纠正转换',
}

export function connectionType(kind, notation) {
  const base = CONNECTIONS[kind]
  if (notation === 'lineage' && kind === 'main') {
    return { ...base, name: '来源与产出', hint: '沿箭头核对数据从何而来、形成什么结果。' }
  }
  if (notation === 'association' && kind === 'main') {
    return { ...base, name: '有向关联', hint: '沿箭头核对两端对象的关联方向。' }
  }
  if (notation === 'state' && Object.hasOwn(transitions, kind)) {
    return { ...base, name: transitions[kind], dash: undefined, open: true, hint: '从起始状态指向目标状态，按动作和前置条件核对。' }
  }
  if (notation === 'drd' && kind === 'main') {
    return { ...base, name: '信息需求', hint: '箭头指向使用该输入或上游判断的决策。' }
  }
  if (notation === 'bpmn' && kind === 'main') {
    return { ...base, name: '顺序流', hint: '沿实线实心箭头查看办理顺序，按出口文字判断去向。' }
  }
  if (notation === 'bpmn' && kind === 'pending') return { ...base, dash: '1 4' }
  return base
}

export function connectionStyle(kind, notation) {
  const type = connectionType(kind, notation)
  return {
    color: CONNECTION_TONES[type.tone],
    strokeDasharray: type.dash || 'none',
  }
}

// 这些画布的操作对象是内容、层级或编辑工具。只要提供结构化连线，仍走同一套校验。
const nonWireKinds = new Set(['illustration', 'mindmap', 'gallery', 'editor'])
export const isNonWireDiagramKind = (kind) => nonWireKinds.has(kind)

// 专业图显式声明条件、纠正等线型，其余按消息返回标记或图源的虚实线读取。
export function specialistWireKind({ connectionKind, returned, dashed }) {
  return connectionKind ?? (returned || dashed ? 'reference' : 'main')
}

// 专业图的消息用生命线下标定位参与者，关系图则直接使用节点标识。
// 对照原图校验，不能用另一份图例、空清单或文字说明替代。
function specialistLegend(diagram) {
  const { legend } = diagram
  const nodes = diagram.lanes ?? diagram.nodes
  const edges = diagram.messages ?? diagram.relations
  if (!Array.isArray(legend?.edges) || !Array.isArray(legend.nodes) || !Array.isArray(nodes) ||
      !Array.isArray(edges) || !edges.length) throw new Error('专业图必须提供结构化专用图例')
  if (nodes.length !== legend.nodes.length || nodes.some(({ key, label, shape, tone }, i) => {
    const node = legend.nodes[i]
    const symbol = legend.symbolTypes?.[node?.symbol]
    return node?.key !== (key ?? String(i)) || label !== node.label || !symbol?.name?.trim() ||
      (shape && shape !== symbol.shape) || (tone && tone !== symbol.tone)
  })) throw new Error('专业图图例与节点符号不一致')
  if (edges.length !== legend.edges.length || edges.some((item, i) => {
    const edge = legend.edges[i]
    return item.key !== edge?.key || String(item.from) !== edge.from || String(item.to) !== edge.to ||
      (item.fullLabel || item.label) !== edge.label || !legend.labels?.[edge.kind]?.trim() ||
      edge.kind !== specialistWireKind(item)
  })) throw new Error('专业图图例与连线、端点或线型不一致')
  if (Object.keys(legend.labels).length !== new Set(legend.edges.map(({ kind }) => kind)).size ||
      Object.keys(legend.symbolTypes).length !== new Set(legend.nodes.map(({ symbol }) => symbol)).size) {
    throw new Error('专业图图例包含未使用的线型或符号')
  }
  return legend
}

export function viewerConnectionLegend({
  graph, label, printSize, interactiveEdges, connectionLegend, connectionScope, renderer, diagramKind, diagram,
}) {
  if (printSize != null && typeof printSize !== 'boolean') throw new Error('图形打印标记必须为布尔值')
  if (printSize) return undefined
  if (diagram && (graph?.connections || connectionLegend)) throw new Error('专业图只能使用本图的专用图例')
  const model = diagram ? specialistLegend(diagram) : graph?.connections ?? connectionLegend
  if (model != null && !Array.isArray(model.edges)) throw new Error('图例缺少连线清单')
  if (model?.mode != null && model.mode !== 'interactive') throw new Error('交互图必须支持图例和选线')
  const count = model?.edges.length ?? 0
  for (const source of [graph?.edges, interactiveEdges]) {
    if (!source) continue
    if (source.length !== count) throw new Error('图例必须覆盖当前图的全部连线')
    if (source.some(({ key, from, to, connectionKind }, i) => {
      const edge = model.edges[i]
      return (key != null && key !== edge.key) || from !== edge.from || to !== edge.to ||
        (connectionKind && connectionKind !== edge.kind)
    })) throw new Error('交互连线与图例的标识或顺序、端点或线型不一致')
  }
  if (!count) {
    // Mermaid 文本的类型和可见连线由解析器判定。自定义渲染器没有可供推断的统一图源。
    if (!renderer || graph?.edges?.length === 0 || model?.edges.length === 0) return undefined
    if (!isNonWireDiagramKind(diagramKind)) {
      throw new Error('自定义图形必须提供连线图例或声明非连线画布用途')
    }
    return undefined
  }
  return { ...model, scope: connectionScope ?? model.scope ?? label }
}

export function bpmnElementRole(symbol) {
  if (['user', 'service', 'manual', 'task', 'subprocess'].includes(symbol)) return 'activity'
  if (symbol === 'object' || symbol === 'store') return 'data'
  if (symbol === 'annotation' || symbol === 'group') return 'context'
  if (['gateway', 'exclusive', 'inclusive', 'parallel'].includes(symbol)) return 'gateway'
  if (['timer', 'messageevent', 'intermediate', 'boundary'].includes(symbol)) return 'event'
  if (symbol === 'start' || symbol === 'end') return symbol
  throw new Error('BPMN 节点缺少已登记的符号')
}

function checkBpmnWire({ kind, flowOrigin }, from, to) {
  if (kind === 'main') {
    if (from === 'end' || to === 'start' || [from, to].some((role) => role === 'data' || role === 'context')) {
      throw new Error('顺序流端点必须是方向正确的活动、网关或事件')
    }
    if (flowOrigin && from !== 'activity') throw new Error('活动出口的起点标记不能用于事件或网关')
  } else if (kind === 'dataAssociation') {
    if (![from, to].includes('data') || ![from, to].includes('activity')) {
      throw new Error('数据关联须连接活动与数据对象或数据存储')
    }
  } else if (kind !== 'directedAssociation' && kind !== 'pending') {
    throw new Error('办理顺序使用顺序流，分支结果应登记在路径含义中')
  }
}

export function connectionIndex({ nodes, edges, pathTypes, symbolTypes, nodeCategories, notation }) {
  if (!Array.isArray(nodes) || nodes.some((node) => !node.key || !node.label)) {
    throw new Error('图例节点必须有标识和名称')
  }
  const names = new Map(nodes.map((node) => [node.key, node.label]))
  const roles = notation === 'bpmn' && new Map(nodes.map((node) => [node.key, bpmnElementRole(node.symbol || node.kind)]))
  if (names.size !== nodes.length) throw new Error('Duplicate diagram node')
  const groups = new Map()
  const byId = new Map()
  for (const edge of edges) {
    if (edge.bidirectional && ['bpmn', 'drd', 'state', 'lineage'].includes(notation)) {
      throw new Error('有向流程、决策、状态和来源关系必须逐条声明方向')
    }
    if (edge.flowOrigin != null && (notation !== 'bpmn' || edge.kind !== 'main' ||
        !['conditional', 'default'].includes(edge.flowOrigin))) {
      throw new Error('条件流和默认流起点标记仅用于 BPMN 顺序流')
    }
    if (notation === 'drd' && edge.kind !== 'main') throw new Error('决策依赖只接受信息需求')
    if (roles) checkBpmnWire(edge, roles.get(edge.from), roles.get(edge.to))
    if (notation === 'state' && !Object.hasOwn(transitions, edge.kind)) throw new Error('状态转换图不能混入业务关系线')
    if (
      !Object.hasOwn(CONNECTIONS, edge.kind) ||
      !edge.key ||
      byId.has(edge.key) ||
      !names.has(edge.from) ||
      !names.has(edge.to)
    ) {
      throw new Error('Invalid diagram connection')
    }
    byId.set(edge.key, edge)
    if (!groups.has(edge.kind)) groups.set(edge.kind, [])
    groups.get(edge.kind).push(edge)
  }
  // 连线、路径和节点各自分组，同一条线保留原对象，跨组多选取并集。
  const index = { names, groups, byId, notation, ...connectionKinds(groups) }
  if (pathTypes) {
    for (const edge of edges) {
      if (!Object.hasOwn(pathTypes, edge.tone)) throw new Error('图例缺少路径含义')
      if (pathTypes[edge.tone].flowOrigin !== edge.flowOrigin) throw new Error('图例与连线的起点标记不一致')
      const key = `path/${edge.tone}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(edge)
    }
    index.paths = Object.entries(pathTypes).filter(([type]) => groups.has(`path/${type}`))
    index.pathScope = JSON.stringify(edges.map((edge) => edge.tone))
  }
  if (symbolTypes) {
    for (const node of nodes) {
      const type = node.symbol || node.kind
      if (!Object.hasOwn(symbolTypes, type)) throw new Error('图例缺少节点符号')
      const key = `symbol/${type}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push({ nodeKey: node.key })
    }
    index.symbols = Object.entries(symbolTypes).filter(([type]) => groups.has(`symbol/${type}`))
  }
  if (nodeCategories) {
    for (const { key, category } of nodes) {
      if (!Object.hasOwn(nodeCategories.types, category)) throw new Error('图例缺少节点分类')
      const group = `category/${category}`
      if (!groups.has(group)) groups.set(group, [])
      // 分类按节点计数，关联线随节点点亮，不把另一端计为命中。
      const edgeKeys = edges.filter(({ from, to }) => from === key || to === key).map((edge) => edge.key)
      groups.get(group).push({ nodeKey: key, edgeKeys })
    }
    index.categories = {
      label: nodeCategories.label,
      items: Object.entries(nodeCategories.types).filter(([type]) => groups.has(`category/${type}`)),
    }
  }
  return index
}

export function connectionKinds(groups) {
  return { kinds: Object.keys(CONNECTIONS).filter((kind) => groups.has(kind)) }
}

export function nextDiagramWire(choices, current, direction) {
  if (!choices?.length) return null
  const index = choices.indexOf(current)
  const start = index < 0 && direction < 0 ? 0 : index
  return choices[(start + direction + choices.length) % choices.length]
}
