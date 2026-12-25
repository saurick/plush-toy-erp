import { MERMAID_WIRE_CLASSES } from './diagramConnections.mjs'
import { DIAGRAM_NODE_TYPES, DIAGRAM_DOMAINS, diagramIconLabel, diagramNodeFillClass, diagramNodeType } from './diagramSemantics.mjs'

export function mermaidFlowNode(id, content, shape) {
  if (shape === 'cylinder') return `${id}[("${content}")]`
  if (shape === 'terminal') return `${id}(["${content}"])`
  return `${id}["${content}"]`
}

// IDs are generated locally; business keys and labels never become executable Mermaid syntax.
export const escapeBusinessGraphLabel = (value) =>
  String(value ?? '').replace(
    /[&"<>|\\#%\r\n]/gu,
    (character) =>
      ({
        '&': '#38;',
        '"': '#34;',
        '<': '#60;',
        '>': '#62;',
        '|': '#124;',
        '\\': '#92;',
        '#': '#35;',
        '%': '#37;',
        '\r': ' ',
        '\n': '<br/>',
      })[character]
  )

const labelSegments = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })

// Wrap before escaping so entities and grapheme clusters remain intact.
export function formatBusinessGraphLabel(value, maxLineWidth = 10) {
  const lines = String(value ?? '').split('\n').flatMap((line) => {
    // 缩写能放进一行时整体换行，长标识仍按字素拆分。
    const segments = []
    for (const { segment } of labelSegments.segment(line)) {
      const previous = segments.at(-1)
      if (/^[A-Z]$/u.test(segment) && previous?.advance < maxLineWidth && /^[A-Z]+$/u.test(previous.segment)) {
        previous.segment += segment
        previous.advance += 1
      } else {
        segments.push({ segment, advance: segment.codePointAt(0) <= 0xff ? 1 : 2 })
      }
    }
    const total = segments.reduce((width, item) => width + item.advance, 0)
    let remaining = total
    let lineWidth = Math.ceil(remaining / Math.max(1, Math.ceil(remaining / maxLineWidth)))
    const wrapped = []
    let text = ''
    let width = 0
    for (const { segment, advance } of segments) {
      if (text && width + advance > lineWidth) {
        wrapped.push(text)
        remaining -= width
        lineWidth = Math.ceil(remaining / Math.max(1, Math.ceil(remaining / maxLineWidth)))
        text = ''
        width = 0
      }
      text += segment
      width += advance
    }
    return [...wrapped, text]
  })
  return escapeBusinessGraphLabel(lines.join('\n'))
}

export function businessFlowEdges(flow) {
  const keys = new Set(flow.nodes.map((node) => node.key))
  const edges = flow.edges.map((edge) => ({
    ...edge,
    key:
      edge.key ||
      [edge.from, edge.to, edge.label || '', edge.condition || ''].join(':'),
  }))
  if (
    keys.size !== flow.nodes.length ||
    new Set(edges.map((edge) => edge.key)).size !== edges.length
  ) {
    throw new Error('Duplicate business graph key')
  }
  if (edges.some((edge) => !keys.has(edge.from) || !keys.has(edge.to))) {
    throw new Error('Unknown business graph endpoint')
  }
  return edges
}

export function warningDestinationKeys(edges, initialKeys = []) {
  const ordinary = new Set(initialKeys)
  const warning = new Set()
  for (const edge of edges) {
    if (edge.warning) warning.add(edge.to)
    else ordinary.add(edge.to)
  }
  return new Set([...warning].filter((key) => !ordinary.has(key)))
}

// Paper-sized subsets retain every relationship; repeated endpoints join the parts.
export function splitBusinessFlowForPrint(flow, maxEdges = 3) {
  if (!Number.isInteger(maxEdges) || maxEdges < 1)
    { throw new RangeError('Print relationship limit must be positive') }
  const edges = businessFlowEdges(flow)
  const parts = []
  const used = new Set()
  let selected = []
  const sources = new Set()
  const targets = new Set()
  const appendPart = () => {
    if (!selected.length) return
    const keys = new Set(selected.flatMap((edge) => [edge.from, edge.to]))
    keys.forEach((key) => used.add(key))
    parts.push({
      ...flow,
      direction: 'LR',
      groups: undefined,
      nodes: flow.nodes.filter((node) => keys.has(node.key)),
      edges: selected,
    })
    selected = []
    sources.clear()
    targets.clear()
  }
  for (const edge of edges) {
    // Forks and joins need separate diagrams to keep long conditions distinct.
    if (selected.length === maxEdges || sources.has(edge.from) || targets.has(edge.to)) appendPart()
    selected.push(edge)
    sources.add(edge.from)
    targets.add(edge.to)
  }
  appendPart()
  const isolated = flow.nodes.filter((node) => !used.has(node.key))
  for (let offset = 0; offset < isolated.length; offset += 6)
    { parts.push({
      ...flow,
      direction: 'LR',
      groups: undefined,
      nodes: isolated.slice(offset, offset + 6),
      edges: [],
    }) }
  return parts
}

export function buildBusinessFlowMermaid(
  flow,
  { role = 'all', matchingKeys, nodeLabelWidth, detailed = false } = {}
) {
  const edges = businessFlowEdges(flow)
  const ids = new Map(flow.nodes.map((node, index) => [node.key, `N${index}`]))
  const labelByKey = new Map(
    flow.nodes.map((node) => [node.key, node.label || node.key])
  )
  const vertical = flow.direction === 'TB' || flow.direction === 'TD' || (!flow.direction && edges.length === 0)
  const curve = flow.curve === 'basis' ? 'basis' : 'step'
  const nodeSpacing = Number.isFinite(flow.nodeSpacing) ? flow.nodeSpacing : 28
  const rankSpacing = Number.isFinite(flow.rankSpacing) ? flow.rankSpacing : 24
  const labelWidth = nodeLabelWidth ?? flow.nodeLabelWidth ?? (detailed ? 20 : undefined)
  const edgeLabelWidth = flow.edgeLabelWidth ?? (detailed ? 20 : undefined)
  const groups = flow.groups || []
  const lines = [
    '---',
    'config:',
    '  flowchart:',
    `    nodeSpacing: ${nodeSpacing}`,
    `    rankSpacing: ${rankSpacing}`,
    '    padding: 12',
    `    curve: ${curve}`,
    ...(groups.length ? ['    subGraphTitleMargin:', '      bottom: 12'] : []),
    '---',
    vertical ? 'flowchart TB' : 'flowchart LR',
  ]
  const layerLabels = {
    source_document: '单据',
    masterdata_lifecycle: '基础资料',
    process_runtime: '流程',
    workflow_task: '协同任务',
    fact_ledger: '业务事实',
    derived_result: '结果',
    topic: '专题',
    terminal: '结束',
  }
  const definition = (node) => {
    const type = diagramNodeType(node)
    const subtitle = node.diagramCaption || [
      ...new Set(
        [
          type ? DIAGRAM_NODE_TYPES[type] : layerLabels[node.kind || node.layer],
          node.role,
          (node.terminal || node.kind === 'terminal') && !String(node.label || '').trim().endsWith('结束') ? '结束' : '',
        ].filter(Boolean)
      ),
    ].join(detailed ? ' · ' : '\n')
    const title = node.label || node.key
    const plainLabel = [title, subtitle].filter(Boolean).join('\n')
    const label = detailed && subtitle
      ? `${formatBusinessGraphLabel(title, labelWidth)}<br/><span class='erp-mermaid-node-caption'>${formatBusinessGraphLabel(subtitle, labelWidth)}</span>`
      : formatBusinessGraphLabel(plainLabel, labelWidth)
    const content = diagramIconLabel(label, type)
    return `  ${mermaidFlowNode(ids.get(node.key), content, node.terminal || node.kind === 'terminal' ? 'terminal' : node.shape)}`
  }
  const grouped = new Set()
  for (const [index, group] of groups.entries()) {
    lines.push(
      `  subgraph G${index}["${escapeBusinessGraphLabel(group.label)}"]`
    )
    if (['LR', 'RL', 'TB', 'TD', 'BT'].includes(group.direction)) {
      lines.push(`    direction ${group.direction}`)
    }
    for (const key of group.nodeKeys) {
      if (!ids.has(key) || grouped.has(key)) {
        throw new Error('Unknown or duplicate business graph group member')
      }
      lines.push(definition(flow.nodes.find((node) => node.key === key)))
      grouped.add(key)
    }
    lines.push('  end')
  }
  lines.push(
    ...flow.nodes.filter((node) => !grouped.has(node.key)).map(definition)
  )
  const interactiveEdges = edges.map((edge, index) => {
    const branch = Boolean(
      edge.kind === 'correction' ||
      edge.warning ||
      edge.branch ||
      edge.dasharray ||
      ['return', 'returns', 'reworks', 'reverses', 'terminates', 'branches_to'].includes(
        edge.kind
      )
    )
    const id = `E${index}`
    // 显式空标签只在选线时读条件，避免每个直连步骤都挤入同一段占位文字。
    const edgeLabel = edge.label ?? (edge.condition ? '办理条件' : '')
    lines.push(
      `  ${ids.get(edge.from)} ${id}@${branch && flow.notation !== 'state' ? '-.->' : '-->'}${edgeLabel ? `|"${formatBusinessGraphLabel(edgeLabel, edgeLabelWidth)}"|` : ''} ${ids.get(edge.to)}`
    )
    let connectionKind = 'main'
    if (edge.returnPath || ['return', 'returns', 'reworks'].includes(edge.kind)) connectionKind = 'return'
    else if (['correction', 'reverses'].includes(edge.kind)) connectionKind = 'correction'
    else if (edge.kind === 'reference') connectionKind = 'reference'
    else if (edge.warning || ['exception', 'terminates'].includes(edge.kind)) connectionKind = 'exception'
    else if (edge.branch || edge.kind === 'branches_to') connectionKind = 'condition'
    const wireClass = MERMAID_WIRE_CLASSES[connectionKind]
    if (wireClass) lines.push(`  class ${id} ${wireClass}`)
    return {
      id,
      label: `查看条件：${edge.label || `${labelByKey.get(edge.from)} → ${labelByKey.get(edge.to)}`}`,
      connectionKind,
      action: edge.label,
      description: edge.condition || edge.label || '',
      key: edge.key,
      from: edge.from,
      to: edge.to,
      branch,
      selectId: ids.get(edge.from),
      data: {
        from: edge.from,
        to: edge.to,
        branch: branch || undefined,
      },
    }
  })
  const nodes = flow.nodes.map((node) => {
    const roleMatch = Boolean(
      node.match ||
      (matchingKeys
        ? matchingKeys.has(node.key)
        : role !== 'all' && node.role_keys?.includes(role))
    )
    const emphasis = node.diagramEmphasis === 'focus' ? 'diagramFocus' :
      node.diagramEmphasis === 'muted' ? 'diagramMuted' : undefined
    const warningClass = node.terminal || node.kind === 'terminal' ? 'diagramBranchTerminal' : 'diagramBranch'
    const visualClass = node.risk || node.exception_guide ? warningClass :
      DIAGRAM_DOMAINS[node.domain] ? `diagramDomain_${node.domain}` : emphasis
    if (visualClass) {
      lines.push(`  class ${ids.get(node.key)} ${visualClass}`)
    }
    const fillClass = diagramNodeFillClass(diagramNodeType(node), node.diagramFillRole)
    if (fillClass) lines.push(`  class ${ids.get(node.key)} ${fillClass}`)
    return {
      ...node,
      id: ids.get(node.key),
      label: node.accessibleLabel || node.label || node.key,
      description: node.summary || node.condition || '',
      data: {
        'graph-node': node.key,
        kind: node.terminal ? 'terminal' : node.kind || node.layer,
        risk: node.risk || undefined,
        'role-match': roleMatch || undefined,
        ...node.data,
      },
    }
  })
  const types = [...new Set(flow.nodes.map(diagramNodeType).filter(Boolean))]
  const domains = [...new Set(flow.nodes.filter((node) => !node.risk && !node.exception_guide && DIAGRAM_DOMAINS[node.domain]).map((node) => node.domain))]
  // Only independent, unlabelled children can share a distribution line.
  const root = edges[0]?.from
  const fanOut = !groups.length && edges.length >= 2 && edges.length === nodes.length - 1 &&
    new Set(edges.map(({ to }) => to)).size === edges.length &&
    edges.every(({ from, to, label, condition, kind, returnPath }, i) =>
      from === root && to !== from && !label && !condition && !kind && !returnPath && !interactiveEdges[i].branch)
    ? { root: ids.get(root), children: interactiveEdges.map(({ id, to }) => ({ id, node: ids.get(to) })) }
    : undefined
  // 目录和岗位树可能只开放部分节点操作。图例始终使用完整端点和图上名称。
  const connections = interactiveEdges.length ? {
    notation: flow.notation,
    labels: { main: flow.mainLabel },
    nodes: flow.nodes.map(({ key, label }) => ({ key, id: ids.get(key), label: label || key })),
    edges: interactiveEdges.map(({ key, from, to, connectionKind, action, description }) => ({
      key,
      from,
      to,
      kind: connectionKind,
      label: action,
      description,
    })),
  } : undefined
  return { notation: flow.notation, chart: lines.join('\n'), nodes, edges: interactiveEdges, ids, types, domains, fanOut, connections }
}
