import { CONNECTIONS } from '../../common/components/diagram/diagramConnections.mjs'
import { DIAGRAM_DOMAINS } from '../../common/components/diagram/diagramSemantics.mjs'
import { CHAIN_DESIGN_TYPES } from './devBusinessChainDesign.mjs'
import { CHAIN_DESIGN_OUTLINE_GROUPS, businessChainNodeOutline } from './devBusinessChainDesignView.mjs'

const outlines = [...CHAIN_DESIGN_OUTLINE_GROUPS, { key: 'capsule', label: '胶囊' }]

// 直径包含外圈描边，屏幕和导出按各自内框的可用高度留白。
export function terminalRecordMark(diameter) {
  const strokeWidth = diameter / 8
  return { ringRadius: (diameter - strokeWidth) / 2, strokeWidth, dotRadius: diameter / 4 }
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
      continuation: element.dataset.continuation,
    }]
  })
  return { nodes, edges }
}

export function businessChainLegend(diagram) {
  const all = !diagram
  const { nodes, edges } = diagram || { nodes: [], edges: [] }
  const domains = new Set(nodes.map(({ domain }) => domain))
  const kinds = new Set(edges.map(({ kind }) => kind))
  const samples = all ? [
    ...Object.keys(CHAIN_DESIGN_TYPES).map((type) => ({ type })),
    { type: 'result', terminal: true }, { type: 'record', terminal: true },
  ] : nodes
  const types = new Map()
  for (const { type, terminal, exception } of samples) {
    const outline = businessChainNodeOutline(type, terminal)
    const end = outline === 'capsule' || (terminal && type === 'record')
    const key = businessChainTypeKey(type, terminal)
    if (!types.has(key)) {
      types.set(key, {
        key,
        outline,
        type,
        terminalRecord: end && type === 'record',
        name: CHAIN_DESIGN_TYPES[type] + (end ? ' · 本次流程结束' : ''),
        exception: true,
      })
    }
    if (!exception) types.get(key).exception = false
  }
  return {
    domains: Object.entries(DIAGRAM_DOMAINS).filter(([key]) => all || domains.has(key)),
    nodes: outlines.flatMap(({ key, label }) => [...types.values()].filter(({ outline }) => outline === key)
      .map((item) => ({ ...item, label }))),
    relations: Object.entries(CONNECTIONS).filter(([key]) => kinds.has(key)),
  }
}

export function businessChainTypeKey(type, terminal) {
  return `type:${businessChainNodeOutline(type, terminal)}:${type}${type === 'record' && terminal ? ':end' : ''}`
}
