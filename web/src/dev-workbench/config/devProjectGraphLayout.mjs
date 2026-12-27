import { Graph } from 'dagre-d3-es/src/graphlib/index.js'
import { layout } from 'dagre-d3-es/src/dagre/index.js'
import { continuationBoxes, routeWires } from '../../common/components/diagram/wireRouting.mjs'
import { alignedTrack, positionWireLabels, routeAroundCards } from '../../common/components/diagram/diagramRouting.mjs'
import { projectGraphEdgeKey } from './devProjectGraph.mjs'

const MIN_FIRST_SCREEN_PREVIEW_HEIGHT = 170

export function projectGraphPreviewHeight(preferredHeight, pageTop, viewportHeight, insetHeight = 0) {
  const remainingHeight = viewportHeight - pageTop
  // 首屏底部仅剩极窄缝隙时不按残余高度压扁画布，保留可读高度随页面自然滚动。
  const firstScreenLimit = remainingHeight >= Math.max(insetHeight + 1, MIN_FIRST_SCREEN_PREVIEW_HEIGHT)
    ? `, ${remainingHeight}px`
    : ''
  return `min(${preferredHeight}px, 60dvh${firstScreenLimit})`
}

// The overview keeps the business path straight and routes verification above it.
// These coordinates describe the placement only. The graph contract owns every edge.
function overviewLayout(width, vertical) {
  const height = vertical
    ? 487
    : Math.min(344, Math.max(275, Math.round(width * 0.35)))
  const nodeWidth = vertical
    ? Math.min(142, width * 0.45)
    : Math.min(166, Math.max(108, width * 0.205))
  const nodeHeight = 52
  const positions = vertical
    ? {
        p: [0.25, 0.071],
        a: [0.75, 0.071],
        s: [0.5, 0.286],
        b: [0.5, 0.5],
        q: [0.5, 0.715],
        d: [0.5, 0.926],
      }
    : {
        p: [0.16, 0.174],
        a: [0.16, 0.825],
        s: [0.225, 0.5],
        b: [0.535, 0.5],
        q: [0.837, 0.5],
        d: [0.837, 0.825],
      }
  const nodes = Object.fromEntries(
    Object.entries(positions).map(([id, [x, y]]) => [
      id,
      { x: x * width, y: y * height, width: nodeWidth, height: nodeHeight },
    ])
  )
  const port = (id, side, offset = 0) => {
    const { x, y } = nodes[id]
    const offsets = {
      left: [-nodeWidth / 2, offset],
      right: [nodeWidth / 2, offset],
      top: [offset, -nodeHeight / 2],
      bottom: [offset, nodeHeight / 2],
    }
    const [dx, dy] = offsets[side]
    return [x + dx, y + dy]
  }
  const edges = {}
  const line = (key, start, end, label) => {
    edges[key] = { path: polyline([start, end]), label }
  }
  const curve = (key, start, control1, control2, end) => {
    edges[key] = {
      path: `M ${point(...start)} C ${point(...control1)} ${point(...control2)} ${point(...end)}`,
    }
  }
  const bend = (key, points, label) => {
    edges[key] = { path: roundedPolyline(points), label }
  }
  if (vertical) {
    for (const [id, side, sideSign] of [
      ['p', 'left', -1],
      ['a', 'right', 1],
    ]) {
      const start = port(id, 'bottom', sideSign * 2)
      const end = port('s', 'top', sideSign * nodeWidth * 0.27)
      curve(
        `${id}>s`,
        start,
        [start[0], start[1] + 26],
        [end[0], end[1] - 28],
        end
      )
      const outer = port(id, 'bottom', sideSign * nodeWidth * 0.27)
      const business = port('b', side)
      bend(`${id}>b`, [outer, [outer[0], business[1]], business])
    }
    line('s>b', port('s', 'bottom'), port('b', 'top'))
    line('b>q', port('b', 'bottom'), port('q', 'top'))
    const start = port('p', 'left')
    const end = port('q', 'left')
    const lane = Math.max(4, Math.min(16, start[0] - 6))
    bend(
      'p>q',
      [start, [lane, start[1]], [lane, end[1]], end],
      [(end[0] + lane) / 2, end[1] - 11]
    )
  } else {
    for (const [id, sign, startSide, endSide] of [
      ['p', 1, 'bottom', 'top'],
      ['a', -1, 'top', 'bottom'],
    ]) {
      const start = port(id, startSide, -nodeWidth * 0.08)
      const end = port('s', endSide, -nodeWidth * 0.12)
      curve(
        `${id}>s`,
        start,
        [start[0], start[1] + sign * 25],
        [end[0], end[1] - sign * 24],
        end
      )
      const from = port(id, 'right', sign * 6)
      const to = port('b', endSide, -nodeWidth * 0.09)
      curve(
        `${id}>b`,
        from,
        [from[0] + width * 0.09, from[1]],
        [to[0], to[1] - sign * 42],
        to
      )
    }
    line('s>b', port('s', 'right'), port('b', 'left'))
    line('b>q', port('b', 'right'), port('q', 'left'))
    const start = port('p', 'right', -10)
    const end = port('q', 'top')
    bend('p>q', [start, [end[0], start[1]], end], [width * 0.64, start[1] - 10])
  }
  const quality = port('q', 'bottom')
  const delivery = port('d', 'top')
  line('q>d', quality, delivery, [
    quality[0] + 20,
    (quality[1] + delivery[1]) / 2,
  ])
  return { width, height, nodes, edges }
}

function point(x, y) {
  return `${x} ${y}`
}

function polyline(points) {
  return `M ${points.map(([x, y]) => point(x, y)).join(' L ')}`
}

function roundedPolyline(points) {
  let path = `M ${point(...points[0])}`
  for (let index = 1; index < points.length - 1; index += 1) {
    const [x, y] = points[index]
    const near = ([nextX, nextY]) => {
      const distance = Math.hypot(nextX - x, nextY - y)
      const ratio = distance ? Math.min(11 / distance, 0.5) : 0
      return point(x + (nextX - x) * ratio, y + (nextY - y) * ratio)
    }
    path += ` L ${near(points[index - 1])} Q ${point(x, y)} ${near(points[index + 1])}`
  }
  return `${path} L ${point(...points.at(-1))}`
}

function border(a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const scale = Math.min(
    a.width / 2 / Math.abs(dx),
    a.height / 2 / Math.abs(dy)
  )
  return { x: a.x + dx * scale, y: a.y + dy * scale }
}

function associationLayout(graph, width, vertical) {
  const height = vertical ? 370 : 270
  const positions = vertical
    ? {
        purchase: [0.26, 0.14],
        quality: [0.75, 0.27],
        inventory: [0.72, 0.6],
        production: [0.53, 0.88],
        finance: [0.23, 0.61],
      }
    : {
        purchase: [0.15, 0.51],
        quality: [0.39, 0.15],
        inventory: [0.76, 0.26],
        production: [0.83, 0.73],
        finance: [0.39, 0.85],
      }
  const nodes = Object.fromEntries(
    Object.entries(positions).map(([id, [x, y]]) => [
      id,
      { x: x * width, y: y * height, width: vertical ? 84 : 103, height: 43 },
    ])
  )
  const cards = Object.values(nodes).map(({ x, y, width, height }) => ({
    left: x - width / 2 + 0.1,
    top: y - height / 2 + 0.1,
    right: x + width / 2 - 0.1,
    bottom: y + height / 2 - 0.1,
  }))
  const edges = Object.fromEntries(
    graph.edges.map((edge) => {
      const a = nodes[edge.from]
      const b = nodes[edge.to]
      const start = border(a, b)
      const end = border(b, a)
      const route = routeAroundCards(start, end, [{ start, end }], cards) ?? [start, end]
      return [
        projectGraphEdgeKey(edge),
        { path: polyline(route.map(({ x, y }) => [x, y])) },
      ]
    })
  )
  return { width, height, nodes, edges }
}

// Keep Dagre's reserved label centers and intermediate lanes. Bend inside the
// inter-rank gaps so labels stay on their own lines after changing direction.
function flowPolyline(points, direction, source, target) {
  const vertical = direction === 'TB'
  const project = ({ x, y }) => vertical ? [y, x] : [x, y]
  const sidePort = (port, node) => Math.abs(project(port)[1] - project(node)[1]) >=
    (vertical ? node.width : node.height) / 2 - 0.01
  const result = [project(points[0])]
  for (let i = 1; i < points.length; i++) {
    const [x, y] = result.at(-1)
    const [u, v] = project(points[i])
    if (x !== u && y !== v) {
      // A return may enter the long side of the card. Approach it normally
      // so the marker does not run along or underneath the card border.
      if (i === 1 && sidePort(points[0], source)) result.push([x, v])
      else if (i === points.length - 1 && sidePort(points[i], target)) result.push([u, y])
      else {
        const bend = (x + u) / 2
        result.push([bend, y], [bend, v])
      }
    }
    result.push([u, v])
  }
  const corners = result.filter(([x, y], index) => {
    if (!index || index === result.length - 1) return true
    const [a, b] = result[index - 1]
    const [c, d] = result[index + 1]
    return !(x === a && x === c || y === b && y === d)
  })
  return roundedPolyline(vertical ? corners.map(([x, y]) => [y, x]) : corners)
}

function alignRankPorts(points, direction, source, target, nodes) {
  const axis = direction === 'TB' ? 'x' : 'y'
  const size = direction === 'TB' ? 'width' : 'height'
  const [start, end] = [points[0], points.at(-1)]
  const low = Math.max(source[axis] - source[size] / 2, target[axis] - target[size] / 2) + 6
  const high = Math.min(source[axis] + source[size] / 2, target[axis] + target[size] / 2) - 6
  const track = alignedTrack(start[axis], end[axis], low, high)
  if (track === null) return points
  const along = direction === 'TB' ? 'y' : 'x'
  const depth = direction === 'TB' ? 'height' : 'width'
  const forward = Math.sign(end[along] - start[along])
  if (Math.abs(start[along] - source[along] - forward * source[depth] / 2) > 0.01 ||
    Math.abs(end[along] - target[along] + forward * target[depth] / 2) > 0.01) return points
  // A path may skip a rank when an intermediate card sits off the direct line.
  const blocked = Object.values(nodes).some((card) => card !== source && card !== target &&
    Math.abs(track - card[axis]) < card[size] / 2 + 5 &&
    card[along] + card[depth] / 2 > Math.min(start[along], end[along]) &&
    card[along] - card[depth] / 2 < Math.max(start[along], end[along]))
  if (blocked) return points
  return [{ ...start, [axis]: track }, { ...end, [axis]: track }]
}

function directedLayout(graph, direction, narrow) {
  const reference = graph.referenceEdge
  const hasLabels = reference || graph.edges.some((edge) => edge.label)
  const compactRanks = narrow && !(direction === 'TB' && hasLabels)
  const network = new Graph()
    .setGraph({
      rankdir: direction,
      nodesep: reference ? (direction === 'TB' ? reference.label.length * 12 + 36 : 46) : graph.flowDiagram ? 34 : narrow ? 18 : 32,
      // In a narrow vertical fork the label must fit before the first bend.
      ranksep: graph.referenceEdge ? (direction === 'TB' ? 80 : 112) : graph.flowDiagram ? 44 : compactRanks ? 30 : 42,
      edgesep: graph.flowDiagram ? 22 : 14,
      marginx: 10,
      marginy: 12,
    })
    .setDefaultEdgeLabel(() => ({}))
  for (const { id, label } of graph.nodes) {
    network.setNode(id, {
      width: Math.max(
        narrow ? 82 : 101,
        Math.min(narrow ? 121 : 195, label.length * 13 + 28)
      ),
      height: narrow ? 48 : 46,
    })
  }
  // 让有跨目录引用的两个叶节点相邻，只调整排版顺序，不改变目录或键盘顺序。
  // 即使尚未勾选引用，也为这两个接点和标签留出相同空间。
  const hierarchy = graph.edges.filter((edge) => edge !== reference)
  if (reference) {
    const ends = hierarchy.filter((edge) => edge.to === reference.from || edge.to === reference.to)
    if (ends.length === 2) {
      for (const [i, end] of ends.entries()) {
        const siblings = hierarchy.filter((edge) => edge.from === end.from)
        const near = i ? siblings[0] : siblings.at(-1)
        const a = hierarchy.indexOf(end)
        const b = hierarchy.indexOf(near)
        hierarchy[a] = near
        hierarchy[b] = end
      }
    }
  }
  for (const edge of hierarchy) {
    const { from, to, label } = edge
    network.setEdge(from, to, {
      width: label ? label.length * 12 + (graph.flowDiagram ? 14 : 7) : 0,
      height: label ? graph.flowDiagram ? 23 : 22 : 0,
      labelpos: 'c',
    })
  }
  layout(network)
  const { width, height } = network.graph()
  const nodes = Object.fromEntries(
    network.nodes().map((id) => [id, network.node(id)])
  )
  const edges = Object.fromEntries(
    network.edges().map((key) => {
      const { points: route, x, y, width: labelWidth } = network.edge(key)
      const points = alignRankPorts(route, direction, nodes[key.v], nodes[key.w], nodes)
      return [
        projectGraphEdgeKey({ from: key.v, to: key.w }),
        {
          path: graph.flowDiagram ? flowPolyline(points, direction, nodes[key.v], nodes[key.w]) : polyline(points.map(({ x, y }) => [x, y])),
          label: Number.isFinite(x) ? [x, y] : undefined,
          labelWidth,
        },
      ]
    })
  )
  if (reference) {
    const from = nodes[reference.from]
    const to = nodes[reference.to]
    edges[projectGraphEdgeKey(reference)] = {
      path: polyline([border(from, to), border(to, from)].map(({ x, y }) => [x, y])),
      label: [(from.x + to.x) / 2, (from.y + to.y) / 2],
    }
  }
  return { width, height, nodes, edges }
}

export function layoutProjectGraph(graph, exampleKey, viewportWidth, requestedDirection) {
  const result = graphLayout(graph, exampleKey, viewportWidth, requestedDirection)
  const cards = Object.values(result.nodes).map(({ x, y, width, height }) =>
    [x - width / 2, y - height / 2, x + width / 2, y + height / 2])
  // Toggling a reference only changes visibility, never the layout.
  const edges = graph.referenceEdge && !graph.edges.some((e) => projectGraphEdgeKey(e) === projectGraphEdgeKey(graph.referenceEdge))
    ? [...graph.edges, graph.referenceEdge] : graph.edges
  const items = edges.map((edge) => {
    const key = projectGraphEdgeKey(edge)
    const { path, label, labelWidth } = result.edges[key]
    return {
      key,
      from: edge.from,
      to: edge.to,
      d: path,
      preferred: label,
      priority: graph.referenceEdge && key === projectGraphEdgeKey(graph.referenceEdge) ? 2 : 0,
      arrow: graph.directed ? 7.1 : 0,
      width: edge.label && label ? labelWidth || edge.label.length * 12 + 14 : 0,
      height: 22,
    }
  })
  const planned = routeWires(items, cards, { width: result.width, height: result.height, nodeKeys: Object.keys(result.nodes) })
  for (const { key, d, continuation } of planned) {
    result.edges[key].path = d
    if (continuation) result.edges[key].continuation = continuation
  }
  const obstacles = [...cards, ...continuationBoxes(planned)]
  for (const [key, caption] of positionWireLabels(planned, obstacles, result.width, result.height)) {
    Object.assign(result.edges[key], caption)
  }
  return result
}

function graphLayout(
  graph,
  exampleKey,
  viewportWidth,
  requestedDirection
) {
  const narrow = viewportWidth < 510
  let direction =
    requestedDirection ??
    (narrow || ['TB', 'TD'].includes(graph.direction) ? 'TB' : 'LR')
  const vertical = direction === 'TB'
  if (exampleKey === 'overview') {
    const width = vertical
      ? Math.min(490, Math.max(278, viewportWidth - 22))
      : Math.max(558, Math.min(1096, viewportWidth - 24))
    return { ...overviewLayout(width, vertical), direction }
  }
  if (!graph.directed) {
    const width = vertical
      ? Math.min(450, Math.max(260, viewportWidth - 20))
      : Math.max(540, Math.min(880, viewportWidth - 20))
    return { ...associationLayout(graph, width, vertical), direction }
  }
  let geometry = directedLayout(graph, direction, narrow)
  if (narrow && !requestedDirection && geometry.width > viewportWidth * 1.35) {
    const alternative = direction === 'TB' ? 'LR' : 'TB'
    const other = directedLayout(graph, alternative, narrow)
    if (other.width < geometry.width * 0.85) {
      geometry = other
      direction = alternative
    }
  }
  return { ...geometry, direction }
}
