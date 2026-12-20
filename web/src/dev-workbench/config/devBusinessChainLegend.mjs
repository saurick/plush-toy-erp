import { DIAGRAM_DOMAINS } from '../../common/components/diagram/diagramSemantics.mjs'
import { CHAIN_DESIGN_TYPES } from './devBusinessChainDesign.mjs'
import {
  CHAIN_CANVAS_RELATIONS, CHAIN_DESIGN_OUTLINE_GROUPS, CHAIN_RECORD_END_LEGEND,
  CHAIN_TERMINAL_LEGEND, businessChainNodeOutline,
} from './devBusinessChainDesignView.mjs'

const outlines = [...CHAIN_DESIGN_OUTLINE_GROUPS, { key: 'capsule', label: '胶囊' }]
const markers = {
  terminal: CHAIN_TERMINAL_LEGEND,
  'terminal-record': CHAIN_RECORD_END_LEGEND,
  exception: '异常分支节点',
}
const relationKinds = {
  branches_to: 'exception',
  returns_to: 'resume',
  corrects: 'correction',
  supplies: 'supplies',
  cross_cuts: 'cross_cuts',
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
      return [{ element, neighbors: true, kind: 'exception', caption: true }]
    }
    const path = element.querySelector('.erp-chain-design__edge')
    const neighbors = element.hasAttribute('data-neighbor-wire')
    if (!path?.getAttribute('d') || (neighbors && !path.ownerSVGElement.getClientRects().length)) return []
    const { relationKind, edgeTone, designEdge } = element.dataset
    return [{
      element,
path,
neighbors,
      kind: relationKinds[relationKind] || edgeTone || designEdge || 'known',
      caption: Boolean(element.querySelector('text[data-route]')),
      continuation: element.dataset.continuation,
    }]
  })
  return { nodes, edges }
}

export function businessChainLegend(diagram) {
  const all = !diagram
  const { nodes, edges } = diagram || { nodes: [], edges: [] }
  const domains = new Set(nodes.map(({ domain }) => domain))
  const types = new Map(outlines.map(({ key }) => [key, new Set()]))
  const shownMarkers = new Set()
  for (const { type, terminal, exception } of nodes) {
    const outline = businessChainNodeOutline(type, terminal)
    types.get(outline).add(type)
    if (outline === 'capsule') shownMarkers.add('terminal')
    if (terminal && type === 'record') shownMarkers.add('terminal-record')
    if (exception) shownMarkers.add('exception')
  }
  if (all) {
    for (const type of Object.keys(CHAIN_DESIGN_TYPES)) types.get(businessChainNodeOutline(type)).add(type)
  }
  const kinds = new Set(edges.map(({ kind }) => kind))
  return {
    domains: Object.entries(DIAGRAM_DOMAINS).filter(([key]) => all || domains.has(key)),
    outlines: outlines.flatMap(({ key, label }) => {
      const names = Object.entries(CHAIN_DESIGN_TYPES).filter(([type]) => types.get(key).has(type))
      return names.length ? [{ key, label, names }] : []
    }),
    markers: Object.entries(markers).filter(([key]) => all || shownMarkers.has(key)),
    relations: Object.entries(CHAIN_CANVAS_RELATIONS).filter(([key]) => all || kinds.has(key)),
    caption: all || edges.some((edge) => edge.caption ?? Boolean(edge.labelBox)),
    continuation: all || edges.some((edge) => edge.continuation),
  }
}
