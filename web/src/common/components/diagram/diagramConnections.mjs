// A line describes one edge. Gates, loops and ER cardinalities belong to the graph.
export const CONNECTIONS = Object.freeze({
  main: {
    name: '主流程连接',
    tone: 'textMuted',
    hint: '沿箭头查看主流程的办理顺序。',
    example: ['下达生产', '核对齐套'],
  },
  condition: {
    name: '条件分支',
    tone: 'warning',
    dash: '5 3',
    hint: '满足条件时沿对应出口办理。',
    example: ['来料检验', '待入库'],
  },
  exception: {
    name: '异常分支',
    tone: 'danger',
    dash: '8 3 3 3',
    hint: '发生退回、阻塞或异常时，查看处置或终止去向。',
    example: ['检验不合格', '异常处置'],
  },
  return: {
    name: '恢复与回接',
    tone: 'success',
    hint: '分支办理后，回到指定环节复查或继续办理。',
    example: ['补料入库', '核对齐套'],
  },
  handoff: {
    name: '业务移交',
    tone: 'success',
    open: true,
    hint: '将结果交给箭头所指的环节，接收结果需另行核对。',
    example: ['返工与复检', '查货包装'],
  },
  supply: {
    name: '数据供给',
    tone: 'info',
    dash: '7 3',
    hint: '从数据产出方指向使用方，不代表已经触发办理。',
    example: ['材料已入库', '齐套核对'],
  },
  reference: {
    name: '来源引用',
    tone: 'textMuted',
    dash: '3 3',
    open: true,
    hint: '从当前记录追溯来源，不代表流程退回。',
    example: ['到货记录', '采购订单'],
  },
  correction: {
    name: '过账后纠正',
    tone: 'info',
    dash: '9 3 2 3',
    hint: '保留原过账事实，另记退货、调差或冲正。',
    example: ['已过账入库', '退货或调差'],
  },
  association: {
    name: '无向关联',
    tone: 'textMuted',
    undirected: true,
    hint: '只表示彼此相关，不表示办理先后或数据流向。',
    example: ['采购', '质检'],
  },
  pending: {
    name: '待核对关系',
    tone: 'textMuted',
    undirected: true,
    dash: '1.5 3',
    hint: '关系依据或方向尚未核实，不能据此判断去向。',
    example: ['来源记录', '相关记录'],
  },
})

export const MERMAID_WIRE_CLASSES = Object.freeze({
  condition: 'diagramConditionWire',
  exception: 'diagramWarningWire',
  return: 'diagramReturnWire',
  correction: 'diagramCorrectionWire',
})

export const CONNECTION_TONES = {
  textMuted: 'var(--erp-text-muted)',
  warning: 'var(--erp-warning-text)',
  danger: 'var(--erp-visual-danger-text)',
  success: 'var(--erp-visual-success-text)',
  info: 'var(--erp-visual-info-text)',
}

export function connectionStyle(kind) {
  const type = CONNECTIONS[kind]
  return {
    color: CONNECTION_TONES[type.tone],
    strokeDasharray: type.dash || 'none',
  }
}

export function connectionIndex({ nodes, edges }) {
  const names = new Map(nodes.map((node) => [node.key, node.label]))
  if (names.size !== nodes.length) throw new Error('Duplicate diagram node')
  const groups = new Map()
  const byId = new Map()
  for (const edge of edges) {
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
  const kinds = Object.keys(CONNECTIONS).filter((kind) => groups.has(kind))
  const terminals = nodes.filter(
    (node) => node.terminal || node.kind === 'terminal'
  )
  return { names, groups, byId, kinds, terminals }
}
