import { Graph } from 'dagre-d3-es/src/graphlib/index.js'
import { layout } from 'dagre-d3-es/src/dagre/index.js'
import { withIntegrationLegend } from './devIntegrationLegend.mjs'
import { businessChainRoutePoints } from './devBusinessChainDesignView.mjs'
import { routeAroundCards } from '../../common/components/diagram/diagramRouting.mjs'
import { preferredDiagramDirection } from '../../common/components/diagram/mermaidViewport.mjs'

export const integrationLabelWidth = (value) => [...value].reduce((sum, character) => sum + (/\p{Script=Han}/u.test(character) ? 14 : 7), 0)

function layoutDiagram({ nodes, relations }, direction, ranksep) {
  const graph = new Graph({ multigraph: true })
    .setGraph({ rankdir: direction, ranksep, nodesep: 42, edgesep: 25, marginx: 28, marginy: 25, ranker: 'network-simplex', acyclicer: 'greedy' })
    .setDefaultEdgeLabel(() => ({}))
  for (const { key, width, height } of nodes) {
    graph.setNode(key, { width, height })
  }
  for (const { from, to, key, label } of relations) {
    graph.setEdge(from, to, { width: integrationLabelWidth(label) + 17, height: 24, labelpos: 'c' }, key)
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
  const positioned = nodes.map(position)
  const cards = positioned.map(({ x, y, width, height }) => ({
    left: x + 0.1, top: y + 0.1, right: x + width - 0.1, bottom: y + height - 0.1,
  }))
  return {
    width: Math.ceil(width),
    height: Math.ceil(height),
    nodes: positioned,
    relations: relations.map((relation) => {
      const { points, x, y } = graph.edge(relation.from, relation.to, relation.key)
      const middle = points[Math.floor(points.length / 2)]
      const route = routeAroundCards(points[0], points.at(-1), points.slice(1).map((end, i) => ({ start: points[i], end })), cards) ?? points
      return {
        ...relation,
        route: [...route.map((point) => [round(point.x), round(point.y)]), [round(x ?? middle.x), round(y ?? middle.y)]],
      }
    }),
  }
}

export function withIntegrationLayouts(diagram, { ranksep, verticalRanksep = ranksep, preserveHorizontal = false }) {
  const { width, height, nodes, relations } = diagram
  const horizontal = preserveHorizontal ? { width, height, nodes, relations } : layoutDiagram(diagram, 'LR', ranksep)
  const vertical = layoutDiagram(diagram, 'TB', verticalRanksep)
  return withIntegrationLegend({ ...diagram, ...horizontal, layouts: { LR: horizontal, TB: vertical } })
}

const lineageCard = { width: 212, height: 64 }
const columnPitch = lineageCard.width + 164
const rowPitch = lineageCard.height + 76

// Each stage owns consecutive columns on a wide canvas. Stack the stages on
// narrow canvases, wrapping long columns into pairs without changing the graph.
function layoutLineage({ nodes, relations }, stages, vertical) {
  const positions = new Map()
  const groups = []
  const maxRows = Math.max(...stages.flatMap(({ columns }) => columns.map((column) => column.length)))
  const margin = 24
  const padding = 24
  const header = 58
  let cursor = margin
  for (const [index, { label, columns }] of stages.entries()) {
    const keys = columns.flat()
    const rows = vertical ? Math.ceil(keys.length / 2) : maxRows
    const count = vertical ? 2 : columns.length
    const width = (count - 1) * columnPitch + lineageCard.width + padding * 2
    const height = header + (rows - 1) * rowPitch + lineageCard.height + padding
    const x = vertical ? margin : cursor
    const y = vertical ? cursor : margin
    const tone = index === 0 ? 'source' : index === stages.length - 1 ? 'finance' : 'inventory'
    groups.push({ key: label, label, tone, x, y, width, height })
    const place = (key, column, row) => positions.set(key, {
      id: key,
      group: label,
      x: x + padding + column * columnPitch,
      y: y + header + row * rowPitch,
    })
    if (vertical) {
      keys.forEach((key, i) => place(key, i % 2, Math.floor(i / 2)))
    } else {
      columns.forEach((column, i) => column.forEach((key, j) => place(key, i, j + (rows - column.length) / 2)))
    }
    cursor += vertical ? height + 30 : count * columnPitch
  }
  const cards = nodes.map((node) => ({ ...node, ...lineageCard, ...positions.get(node.key) }))
  // Paired actions (approval and return, posting and reversal) need separate
  // straight tracks before the router allocates the remaining ports.
  const routePoints = new Map()
  for (const edge of relations) {
    const from = positions.get(edge.from)
    const to = positions.get(edge.to)
    if (from.y !== to.y || Math.abs(from.x - to.x) !== columnPitch) continue
    if (!relations.some((other) => other.from === edge.to && other.to === edge.from)) continue
    const forward = from.x < to.x
    const y = from.y + lineageCard.height * (forward ? 0.25 : 0.75)
    routePoints.set(edge.key, [
      { x: forward ? from.x + lineageCard.width : from.x, y },
      { x: forward ? to.x : to.x + lineageCard.width, y },
    ])
  }
  const routes = businessChainRoutePoints({ nodes: cards, edges: relations, nodeSize: lineageCard, routePoints })
  const used = new Set()
  const wires = relations.map((edge) => {
    const points = routes.get(edge.key).map(({ x, y }) => [x, y])
    // 多条引用落到同一侧时，错开卡片接点和对应的转角。
    for (const [port, bend] of [[points[0], points[1]], [points.at(-1), points.at(-2)]]) {
      if (used.has(String(port)) && points.length > 2) {
        const axis = port[0] === bend[0] ? 0 : 1
        const shift = bend[axis] > points[Math.floor(points.length / 2)][axis] ? -10 : 10
        port[axis] += shift
        bend[axis] += shift
      }
      used.add(String(port))
    }
    const [x1, y1] = points[0]
    const [x2, y2] = points.at(-1)
    return { ...edge, route: [...points, [(x1 + x2) / 2, (y1 + y2) / 2]] }
  })
  const last = groups.at(-1)
  return {
    width: last.x + last.width + margin,
    height: last.y + last.height + margin,
    groups,
    nodes: cards,
    relations: wires,
  }
}

export function withLineageLayouts(diagram, stages) {
  const LR = layoutLineage(diagram, stages, false)
  const TB = layoutLineage(diagram, stages, true)
  return withIntegrationLegend({ ...diagram, ...LR, layouts: { LR, TB } })
}

export function preferredIntegrationDirection({ LR, TB }, width, height) {
  const scale = (layout) => Math.min(1, width / layout.width, height / layout.height)
  return preferredDiagramDirection({ LR: scale(LR), TB: scale(TB) }, { width, height })
}
