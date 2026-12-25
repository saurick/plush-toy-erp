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

export function viewerConnectionLegend({
  graph, label, printSize, interactiveEdges, connectionLegend, connectionScope, renderer, diagramKind, diagram,
}) {
  if (printSize != null && typeof printSize !== 'boolean') throw new Error('图形打印标记必须为布尔值')
  if (printSize) return undefined
  const model = graph?.connections ?? connectionLegend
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
    if (diagram) {
      if (!diagram.legend?.trim()) throw new Error('专业图必须提供专用图例')
    } else if (!isNonWireDiagramKind(diagramKind)) {
      throw new Error('自定义图形必须提供连线图例或声明非连线画布用途')
    }
    return undefined
  }
  return { ...model, scope: connectionScope ?? model.scope ?? label }
}

export function connectionIndex({ nodes, edges, pathTypes, symbolTypes, notation }) {
  if (!Array.isArray(nodes) || nodes.some((node) => !node.key || !node.label)) {
    throw new Error('图例节点必须有标识和名称')
  }
  const names = new Map(nodes.map((node) => [node.key, node.label]))
  if (names.size !== nodes.length) throw new Error('Duplicate diagram node')
  const groups = new Map()
  const byId = new Map()
  for (const edge of edges) {
    if (notation === 'drd' && edge.kind !== 'main') throw new Error('决策依赖只接受信息需求')
    if (notation === 'bpmn' && edge.kind !== 'main') throw new Error('岗位泳道只接受顺序流，分支结果应登记在路径含义中')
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
  return index
}

export function connectionKinds(groups) {
  return { kinds: Object.keys(CONNECTIONS).filter((kind) => groups.has(kind)) }
}
