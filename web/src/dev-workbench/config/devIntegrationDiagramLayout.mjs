import { Graph } from 'dagre-d3-es/src/graphlib/index.js'
import { layout } from 'dagre-d3-es/src/dagre/index.js'
import { preferredDiagramDirection } from '../../common/components/diagram/mermaidViewport.mjs'

export const integrationLabelWidth = (value) => [...value].reduce((sum, character) => sum + (/\p{Script=Han}/u.test(character) ? 14 : 7), 0)

function layoutDiagram({ nodes, relations, groups }, direction, ranksep) {
  const graph = new Graph({ multigraph: true, compound: Boolean(groups?.length) })
    .setGraph({ rankdir: direction, ranksep, nodesep: 42, edgesep: 25, marginx: 28, marginy: 25, ranker: 'network-simplex', acyclicer: 'greedy' })
    .setDefaultEdgeLabel(() => ({}))
  for (const group of groups || []) graph.setNode(group.key, {})
  for (const { key, width, height, group } of nodes) {
    graph.setNode(key, { width, height })
    if (group) graph.setParent(key, group)
  }
  for (const { from, to, key, label, quiet, weight = 1 } of relations) {
    graph.setEdge(from, to, { width: quiet ? 0 : integrationLabelWidth(label) + 17, height: quiet ? 0 : 24, labelpos: 'c', weight }, key)
  }
  layout(graph)
  const round = (value) => Math.round(value * 10) / 10
  const { width, height } = graph.graph()
  const position = (item) => {
    const box = graph.node(item.key)
    return {
      ...item,
      x: round(box.x - box.width / 2),
      y: round(box.y - box.height / 2),
      width: box.width,
      height: box.height,
    }
  }
  return {
    width: Math.ceil(width),
    height: Math.ceil(height),
    nodes: nodes.map(position),
    ...(groups ? { groups: groups.map(position) } : {}),
    relations: relations.map((relation) => {
      const { points, x, y } = graph.edge(relation.from, relation.to, relation.key)
      const middle = points[Math.floor(points.length / 2)]
      return {
        ...relation,
        route: [...points.map((point) => [round(point.x), round(point.y)]), [round(x ?? middle.x), round(y ?? middle.y)]],
      }
    }),
  }
}

export function withIntegrationLayouts(diagram, { ranksep, verticalRanksep = ranksep, preserveHorizontal = false }) {
  const { width, height, nodes, relations, groups } = diagram
  const horizontal = preserveHorizontal ? { width, height, nodes, relations, groups } : layoutDiagram(diagram, 'LR', ranksep)
  const vertical = layoutDiagram(diagram, 'TB', verticalRanksep)
  return { ...diagram, ...horizontal, layouts: { LR: horizontal, TB: vertical } }
}

export function preferredIntegrationDirection({ LR, TB }, width, height) {
  const scale = (layout) => Math.min(1, width / layout.width, height / layout.height)
  return preferredDiagramDirection({ LR: scale(LR), TB: scale(TB) }, { width, height })
}
