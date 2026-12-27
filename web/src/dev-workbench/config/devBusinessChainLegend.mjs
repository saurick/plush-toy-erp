import { CONNECTIONS, CONNECTION_TONES, connectionLegendSections, connectionStyle, connectionType } from '../../common/components/diagram/diagramConnections.mjs'
import { DIAGRAM_DOMAINS } from '../../common/components/diagram/diagramSemantics.mjs'
import { CHAIN_DESIGN_TYPES } from './devBusinessChainDesign.mjs'
import { CHAIN_DESIGN_OUTLINE_GROUPS, businessChainNodeOutline } from './devBusinessChainDesignView.mjs'

export function chainWireStyle(kind, pathKind) {
  const { color, strokeDasharray } = connectionStyle(kind, pathKind && 'bpmn')
  return { '--chain-wire-color': pathKind ? CONNECTION_TONES[CONNECTIONS[pathKind].tone] : color, '--chain-edge-dash': strokeDasharray }
}

// 箭头轮廓取自连接类别，颜色只解释业务路径。静态 SVG 和浏览器使用相同的标记键。
export function chainArrowKey(kind, pathKind) {
  if (!pathKind || CONNECTIONS[kind].tone === CONNECTIONS[pathKind].tone) return kind
  return `${kind}-${pathKind}`
}

export function chainArrowTypes(edges) {
  const types = new Map(Object.entries(CONNECTIONS).filter(([, type]) => !type.undirected))
  for (const { kind, pathKind } of edges) {
    if (pathKind && !CONNECTIONS[kind].undirected) {
      types.set(chainArrowKey(kind, pathKind), { ...CONNECTIONS[kind], tone: CONNECTIONS[pathKind].tone })
    }
  }
  return types
}

// Read the diagram's rendered scope, including off-screen nodes and opened
// neighbor diagrams. Camera transforms and selection styling do not set scope.
export function readBusinessChainDiagram(surface) {
  const nodes = [...surface.querySelectorAll('[data-design-node]')].map((element) => ({
    element,
    id: element.dataset.designNode,
    type: element.dataset.type || 'group',
    domain: element.dataset.domain,
    terminal: element.hasAttribute('data-terminal'),
    exception: element.hasAttribute('data-exception-node'),
  }))
  const edges = [...surface.querySelectorAll('[data-design-edge], [data-neighbor-wire], .erp-chain-design__neighbor-track')].flatMap((element) => {
    if (element.matches('.erp-chain-design__neighbor-track')) {
      return [{ element, neighbors: true, kind: element.dataset.wireKind }]
    }
    const path = element.querySelector('.erp-chain-design__edge')
    const neighbors = element.hasAttribute('data-neighbor-wire')
    if (!path?.getAttribute('d') || (neighbors && !path.ownerSVGElement.getClientRects().length)) return []
    return [{
      element,
      path,
      neighbors,
      kind: element.dataset.wireKind,
      pathKind: element.dataset.pathKind,
      flowOrigin: element.dataset.flowOrigin,
      continuation: element.dataset.continuation,
    }]
  })
  return { nodes, edges, notation: surface.closest('[data-chain-notation]')?.dataset.chainNotation }
}

export function businessChainLegend(diagram) {
  const all = !diagram
  const { nodes, edges } = diagram || { nodes: [], edges: [] }
  const domains = new Set(nodes.map(({ domain }) => domain))
  const kinds = new Set(edges.map(({ kind }) => kind))
  // 同一含义可能同时出现在顺序流和关联线上。只合并画法相同的样本，选线仍按原始边计数。
  const samplesByMeaning = new Map()
  for (const { kind, pathKind, flowOrigin } of edges) {
    if (!Object.hasOwn(CONNECTIONS, kind)) throw new Error('链路图例存在未登记的线型')
    if (!pathKind || pathKind === 'main') continue
    if (!Object.hasOwn(CONNECTIONS, pathKind)) throw new Error('链路图例存在未登记的路径含义')
    const { dash, open, undirected } = connectionType(kind, diagram.notation)
    const style = JSON.stringify([dash, open, undirected, flowOrigin])
    if (!samplesByMeaning.has(pathKind)) samplesByMeaning.set(pathKind, new Map())
    samplesByMeaning.get(pathKind).set(style, { kind, flowOrigin })
  }
  const meaningKinds = Object.keys(CONNECTIONS).filter((key) => samplesByMeaning.has(key))
  const samples = all ? [
    ...Object.keys(CHAIN_DESIGN_TYPES).map((type) => ({ type })),
    { type: 'result', terminal: true }, { type: 'record', terminal: true },
  ] : nodes
  const types = new Map()
  for (const { type, terminal, exception } of samples) {
    const outline = businessChainNodeOutline(type, terminal)
    const end = outline === 'end' || (terminal && type === 'record')
    const key = businessChainTypeKey(type, terminal)
    if (!types.has(key)) {
      types.set(key, {
        key,
        outline,
        type,
        terminal: end,
        name: CHAIN_DESIGN_TYPES[type] + (end ? ' · 本次流程结束' : ''),
        exception: true,
      })
    }
    if (!exception) types.get(key).exception = false
  }
  return {
    domains: Object.entries(DIAGRAM_DOMAINS).filter(([key]) => all || domains.has(key)),
    nodes: CHAIN_DESIGN_OUTLINE_GROUPS.flatMap(({ key, label }) => [...types.values()].filter(({ outline }) => outline === key)
      .map((item) => ({ ...item, label }))),
    relations: connectionLegendSections(Object.keys(CONNECTIONS).filter((key) => kinds.has(key)), diagram?.notation),
    meanings: connectionLegendSections(meaningKinds, diagram?.notation).map((section) => ({
      label: section.label,
      items: section.kinds.map((kind) => ({ kind, samples: [...samplesByMeaning.get(kind).values()] })),
    })),
  }
}

export function businessChainTypeKey(type, terminal) {
  return `type:${businessChainNodeOutline(type, terminal)}:${type}${type === 'record' && terminal ? ':end' : ''}`
}
