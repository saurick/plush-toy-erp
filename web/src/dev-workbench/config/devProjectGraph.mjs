import { mermaidFlowNode } from '../../common/components/diagram/mermaidGraph.mjs'
import {
  DEV_PROJECT_GRAPH_EXAMPLES,
  DEV_PROJECT_GRAPH_READING,
  DEV_PROJECT_GRAPH_MODELS,
} from './devRelationshipPerspectives.mjs'
import {
  DEV_SYSTEM_ARCHITECTURE_KEY,
  DEV_SYSTEM_ARCHITECTURE_SUMMARY,
  DEV_SYSTEM_ARCHITECTURE_FULL,
} from './devSystemArchitecture.mjs'

const QUERY_KEYS = ['model', 'example', 'node', 'references', 'loops']
const ARCHITECTURE_QUERY_KEYS = ['architecture', 'architectureNode', 'architectureEvidence', 'architectureFullEvidence']
const singleValue = (params, key) => params.getAll(key).length === 1 ? params.get(key) : ''
const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

export const projectGraphEdgeKey = ({ from, to }) => `${from}>${to}`

export function projectGraphLineKind(edge, highlightReturns) {
  if (edge.kind === 'reference' || (edge.kind === 'return' && highlightReturns)) return edge.kind
  return 'base'
}

export function projectGraphFlowLineKind(edge, highlightReturns) {
  const kind = projectGraphLineKind(edge, highlightReturns)
  return kind === 'return' && edge.flowRole === 'return' ? 'resume' : kind
}

export function projectGraphConnections(graph, reading, highlightReturns = true) {
  const names = new Map(graph.nodes.map(({ id, label }) => [id, label]))
  const kinds = { base: 'main', reference: 'reference', return: 'condition', resume: 'return' }
  return {
    notation: graph.notation,
    labels: { main: reading.relation, reference: reading.reference, condition: '条件退回', return: '回接重试' },
    nodes: graph.nodes.map(({ id, label }) => ({ key: id, id, label })),
    edges: graph.edges.map((edge, index) => {
      const { from, to, label } = edge
      const kind = graph.directed ? kinds[projectGraphFlowLineKind(edge, highlightReturns)] : 'association'
      return {
        id: `ProjectEdge${index}`,
        key: projectGraphEdgeKey(edge),
        kind,
        from,
        to,
        label,
        accessibleLabel: `${names.get(from)} ${graph.directed ? '到' : '与'} ${names.get(to)}${label ? `，${label}` : ''}`,
      }
    }),
  }
}

export function resolveProjectGraphSelection(search) {
  const params = new URLSearchParams(search)
  const requestedModel = singleValue(params, 'model')
  const modelKey = owns(DEV_PROJECT_GRAPH_MODELS, requestedModel) ? requestedModel : 'dag'
  const model = DEV_PROJECT_GRAPH_MODELS[modelKey]
  const requestedExample = singleValue(params, 'example')
  const exampleKey = params.getAll('example').length === 1 && requestedExample === '' ? '' : model.examples.includes(requestedExample) ? requestedExample : model.examples[0]
  const example = DEV_PROJECT_GRAPH_EXAMPLES[exampleKey]
  const requestedNode = singleValue(params, 'node')
  const isFirstOverview = exampleKey === 'overview' && QUERY_KEYS.every((key) => !params.has(key))
  return {
    modelKey,
    exampleKey,
    nodeId: isFirstOverview ? 'b' : example?.nodes.some((node) => node.id === requestedNode) ? requestedNode : '',
    references: Boolean(example?.referenceEdge && singleValue(params, 'references') === '1'),
    highlightReturns: !example?.edges.some((edge) => edge.kind === 'return') || singleValue(params, 'loops') !== '0',
  }
}

export function updateProjectGraphSearch(search, changes) {
  const previous = resolveProjectGraphSelection(search)
  const requested = { ...previous, ...changes }
  if (requested.modelKey !== previous.modelKey || requested.exampleKey !== previous.exampleKey) {
    if (!owns(changes, 'nodeId')) requested.nodeId = ''
    if (!owns(changes, 'references')) requested.references = false
    if (!owns(changes, 'highlightReturns')) requested.highlightReturns = true
    if (requested.modelKey !== previous.modelKey && !owns(changes, 'exampleKey')) requested.exampleKey = DEV_PROJECT_GRAPH_MODELS[requested.modelKey]?.examples[0]
  }
  const selected = resolveProjectGraphSelection(new URLSearchParams({
    model: requested.modelKey,
    example: requested.exampleKey,
    node: requested.nodeId,
    references: requested.references ? '1' : '0',
    loops: requested.highlightReturns ? '1' : '0',
  }))
  const next = new URLSearchParams(search)
  QUERY_KEYS.forEach((key) => next.delete(key))
  if (selected.exampleKey !== DEV_SYSTEM_ARCHITECTURE_KEY || previous.exampleKey !== selected.exampleKey) {
    ARCHITECTURE_QUERY_KEYS.forEach((key) => next.delete(key))
  }
  next.set('model', selected.modelKey)
  next.set('example', selected.exampleKey)
  if (selected.nodeId) next.set('node', selected.nodeId)
  if (selected.references) next.set('references', '1')
  if (!selected.highlightReturns) next.set('loops', '0')
  return next
}

export function resolveSystemArchitectureSelection(search) {
  const params = new URLSearchParams(search)
  const graph = resolveProjectGraphSelection(params)
  if (graph.exampleKey !== DEV_SYSTEM_ARCHITECTURE_KEY) return null
  const full = singleValue(params, 'architecture') === 'full'
  const requestedFullNode = singleValue(params, 'architectureNode')
  const fullNode = full && DEV_SYSTEM_ARCHITECTURE_FULL.nodes.some(({ id }) => id === requestedFullNode)
    ? requestedFullNode
    : ''
  const nodeId = full ? fullNode : graph.nodeId
  const evidenceKey = full ? 'architectureFullEvidence' : 'architectureEvidence'
  return { full, nodeId, evidenceOpen: Boolean(nodeId) && singleValue(params, evidenceKey) === '1' }
}

export function updateSystemArchitectureSearch(search, changes) {
  const next = new URLSearchParams(search)
  const previous = resolveSystemArchitectureSelection(next)
  if (!previous) return next
  const full = changes.full ?? previous.full
  if (full !== previous.full) {
    if (full) next.set('architecture', 'full')
    else next.delete('architecture')
    next.delete('architectureNode')
    next.delete('architectureFullEvidence')
  }
  const nodeKey = full ? 'architectureNode' : 'node'
  const evidenceKey = full ? 'architectureFullEvidence' : 'architectureEvidence'
  if (owns(changes, 'nodeId')) {
    const { nodes } = full ? DEV_SYSTEM_ARCHITECTURE_FULL : DEV_SYSTEM_ARCHITECTURE_SUMMARY
    if (nodes.some(({ id }) => id === changes.nodeId)) next.set(nodeKey, changes.nodeId)
    else next.delete(nodeKey)
    if (changes.nodeId !== previous.nodeId) next.delete(evidenceKey)
  }
  if (owns(changes, 'evidenceOpen')) {
    if (changes.evidenceOpen && resolveSystemArchitectureSelection(next).nodeId) next.set(evidenceKey, '1')
    else next.delete(evidenceKey)
  }
  return next
}

export function classifyProjectGraph({ nodes, edges, directed }) {
  if (!nodes.length || new Set(nodes.map(({ id }) => id)).size !== nodes.length) throw new Error('项目图节点缺失或重复')
  const outgoing = new Map(nodes.map(({ id }) => [id, []]))
  const incoming = new Map(nodes.map(({ id }) => [id, []]))
  const parents = new Map(nodes.map(({ id }) => [id, id]))
  const find = (id) => parents.get(id) === id ? id : find(parents.get(id))
  let underlyingCycle = false
  for (const { from, to } of edges) {
    if (!outgoing.has(from) || !outgoing.has(to)) throw new Error('项目图包含未知节点引用')
    outgoing.get(from).push(to)
    incoming.get(to).push(from)
    const left = find(from); const
right = find(to)
    if (left === right) underlyingCycle = true
    else parents.set(left, right)
  }
  const visited = new Set(); const
active = new Set()
  const visit = (id) => {
    if (active.has(id)) return true
    if (visited.has(id)) return false
    active.add(id)
    if (outgoing.get(id).some(visit)) return true
    active.delete(id)
    visited.add(id)
    return false
  }
  const hasCycle = directed ? nodes.some(({ id }) => visit(id)) : underlyingCycle
  const roots = nodes.filter(({ id }) => incoming.get(id).length === 0).map(({ id }) => id)
  const isHierarchy = directed && !hasCycle && !underlyingCycle && nodes.every(({ id }) => incoming.get(id).length <= 1)
  let label = directed ? (hasCycle ? '有向 · 含环' : '有向 · 无环（DAG）') : (hasCycle ? '无向 · 含环' : '无向 · 无环')
  if (isHierarchy) label = roots.length > 1 ? '有向森林 · DAG 特例' : '有根树 · DAG 特例'
  return { label, hasCycle, isHierarchy, roots }
}

const escapeLabel = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')

export function buildProjectGraphChart({ direction, nodes, edges, directed, notation }, { highlightReturns = true } = {}) {
  const lines = [`flowchart ${direction}`]
  for (const node of nodes) {
    lines.push(`  ${mermaidFlowNode(node.id, escapeLabel(node.label), node.shape)}`)
    if (node.flowRole === 'condition') lines.push(`  class ${node.id} diagramBranch`)
  }
  for (const [index, edge] of edges.entries()) {
    let connector = directed ? '-->' : '---'
    if (edge.kind === 'reference') connector = directed ? '-.->' : '-.-'
    const flowRole = highlightReturns && edge.flowRole
    const id = `ProjectEdge${index}`
    if (flowRole === 'condition' && notation !== 'state') connector = '-.->'
    if (edge.label) connector = `${connector}|"${escapeLabel(edge.label)}"|`
    lines.push(`  ${edge.from} ${id}@${connector} ${edge.to}`)
    if (edge.kind === 'reference') lines.push(`  class ${id} diagramReferenceWire`)
    else if (flowRole) lines.push(`  class ${id} ${flowRole === 'return' ? 'diagramReturnWire' : 'diagramConditionWire'}`)
  }
  const returns = edges.flatMap((edge, index) => edge.kind === 'return' ? [index] : [])
  if (highlightReturns && returns.length) lines.push(`  linkStyle ${returns.join(',')} stroke-width:1.5px`)
  return lines.join('\n')
}

export function buildProjectGraph(exampleKey, { references = false, highlightReturns = true } = {}) {
  if (!owns(DEV_PROJECT_GRAPH_EXAMPLES, exampleKey)) throw new Error('项目图示例未登记')
  const example = DEV_PROJECT_GRAPH_EXAMPLES[exampleKey]
  const edges = references && example.referenceEdge ? [...example.edges, example.referenceEdge] : example.edges
  return describeProjectGraph(exampleKey, { ...example, edges }, highlightReturns)
}

// 指引只解释当前接入点的直接来源与去向，全图及逐点追踪由项目关系图提供。
export function integrationBoundaryGraph(nodeId) {
  const example = DEV_PROJECT_GRAPH_EXAMPLES.integration
  const focus = nodeId || 'access'
  if (!example.nodes.some(({ id }) => id === focus)) return null
  const edges = example.edges.filter(({ from, to }) => from === focus || to === focus)
  const ids = new Set(edges.flatMap(({ from, to }) => [from, to]))
  const nodes = example.nodes.filter(({ id }) => ids.has(id))
  return describeProjectGraph('integration', { ...example, nodes, edges, focus }, true)
}

function describeProjectGraph(exampleKey, graph, highlightReturns) {
  return {
    ...graph,
    chart: buildProjectGraphChart(graph, { highlightReturns }),
    classification: classifyProjectGraph(graph),
    connections: projectGraphConnections(graph, DEV_PROJECT_GRAPH_READING[exampleKey], highlightReturns),
  }
}

export function getProjectGraphRelations(graph, nodeId) {
  const identify = (edge, peerId) => ({ edge, node: graph.nodes.find(({ id }) => id === peerId) })
  if (!graph.directed) {
    const related = graph.edges.filter(({ from, to }) => from === nodeId || to === nodeId)
    return [{ label: '直接关联', entries: related.map((edge) => identify(edge, edge.from === nodeId ? edge.to : edge.from)) }]
  }
  return [
    { label: '直接来源', entries: graph.edges.filter(({ to }) => to === nodeId).map((edge) => identify(edge, edge.from)) },
    { label: '直接去向', entries: graph.edges.filter(({ from }) => from === nodeId).map((edge) => identify(edge, edge.to)) },
  ]
}

export function getProjectGraphNodeContext(graph, nodeId) {
  const node = graph.nodes.find(({ id }) => id === nodeId)
  if (!node) return null
  const relations = getProjectGraphRelations(graph, nodeId)
  const labels = ({ entries }) => [...new Map(entries.map(({ node: peer }) => [peer.id, peer.label])).values()].join('、')
  if (!graph.directed) {
    return {
      ...node,
      relationships: `相关模块：${labels(relations[0]) || '无'}`,
    }
  }
  const [incoming, outgoing] = relations.map(labels)
  return { ...node, relationships: `接自：${incoming || '起点'}；指向：${outgoing || '终点'}` }
}
