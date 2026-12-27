import { getMermaidDirection } from './mermaidViewport.mjs'
import { sharedTargetLayout } from './sharedTargetLayout.mjs'
import { alignedTrack, PORT_ALIGNMENT_TOLERANCE, routeAroundCards, straightRuns } from './diagramRouting.mjs'

const point = (x, y) => ({ x, y })

// One normal progression, with independent decisions leading to the same
// terminal. Do not realign a join, a cycle or a graph with extra dependencies.
export function decisionSequence(links, roles) {
  const steps = links.filter(({ id }) => !roles.has(id))
  const branches = links.filter(({ id }) => roles.get(id) === 'condition')
  if (steps.length < 2 || branches.length !== steps.length || links.length !== 2 * steps.length) return null
  const next = new Map(steps.map((edge) => [edge.from, edge]))
  const exits = new Map(branches.map((edge) => [edge.from, edge]))
  const first = steps.find(({ from }) => !steps.some(({ to }) => to === from))
  if (!first || new Set(branches.map(({ to }) => to)).size !== 1) return null
  const terminal = branches[0].to
  const order = [first.from]
  const pairs = []
  for (let i = 0; i < steps.length; i++) {
    const key = order.at(-1)
    const step = next.get(key)
    const exit = exits.get(key)
    if (!step || !exit || order.includes(step.to)) return null
    pairs.push({ step: step.id, exit: exit.id })
    order.push(step.to)
  }
  return order.includes(terminal) ? null : { order, terminal, pairs }
}

function edgeLabels(svg) {
  return new Map([...svg.querySelectorAll('g.edgeLabel')].map((element) => [
    element.dataset.id || element.querySelector('[data-id]')?.dataset.id, element,
  ]))
}

// Mermaid's pointEnd triangle extends equally before and after the path end.
// Use the marker's actual reference point, including custom theme variants.
function arrowDimensions(svg, path, attribute) {
  const id = path.getAttribute(attribute)?.match(/#([^)]*)\)/u)?.[1]
  const marker = id && svg.querySelector(`marker[id="${CSS.escape(id)}"]`)
  return markerDimensions(marker, attribute)
}

export function markerDimensions(marker, attribute) {
  if (!marker) return { back: 0, tip: 0 }
  const frame = marker.viewBox.baseVal
  const ink = marker.querySelector('path')?.getBBox()
  const box = frame.width ? frame : ink
  if (!box?.width) return { back: 0, tip: 0 }
  const scale = frame.width ? marker.markerWidth.baseVal.value / frame.width : 1
  const ref = marker.refX.baseVal.value
  const start = attribute === 'marker-start'
  const back = (start ? box.x + box.width - ref : ref - box.x) * scale
  const shape = ink?.width ? ink : box
  const tip = (start ? ref - shape.x : shape.x + shape.width - ref) * scale
  return { back, tip: Math.max(0, tip) }
}

export function arrowSpace(svg, path, attribute) {
  return arrowDimensions(svg, path, attribute).back
}

// 状态箭头以尖端定位，普通箭头以中部定位。接入端只退让箭尖实际伸出的距离。
export function arrowInset(svg, path, attribute) {
  return arrowDimensions(svg, path, attribute).tip
}

function routeDecisions(svg, nodes, paths, sequence, vertical, routes) {
  const { order, terminal, pairs } = sequence
  const keys = [...order, terminal]
  const edges = new Map(paths.map((path) => [path.dataset.id, path]))
  if (keys.length !== nodes.size || !keys.every((key) => nodes.has(key)) ||
    !pairs.every(({ step, exit }) => edges.has(step) && edges.has(exit))) return false
  const labels = edgeLabels(svg)
  const project = (along, across) => vertical ? point(across, along) : point(along, across)
  const [along, across] = vertical ? ['height', 'width'] : ['width', 'height']
  const boxes = keys.map((key) => nodes.get(key).getBBox())
  const sink = boxes.at(-1)
  const size = (id, axis) => labels.get(id)?.getBBox()[axis] || 0
  const pitch = vertical ? 32 : Math.max(...pairs.map(({ exit }) => size(exit, 'height'))) + 10
  const spread = (pairs.length - 1) * pitch / 2
  if (spread + 7 > sink[across] / 2) return false
  const side = Math.max(...boxes.map((box) => box[across] / 2)) +
    (vertical ? Math.max(...pairs.map(({ exit }) => size(exit, 'width'))) + 64 : 56) + sink[across] / 2
  const positions = [0]
  const move = (i, x, y) => {
    const box = boxes[i]
    const center = project(x, y)
    nodes.get(keys[i]).setAttribute('transform', `translate(${center.x - box.x - box.width / 2} ${center.y - box.y - box.height / 2})`)
  }
  const connect = (id, points, leg) => {
    const path = edges.get(id)
    path.setAttribute('d', pathData(points))
    routes.set(path, points)
    const label = labels.get(id)
    if (!label) return
    const box = label.getBBox()
    const a = points[leg]
    const b = points[leg + 1]
    const x = (a.x + b.x - box.width) / 2 - box.x
    const y = (a.y + b.y - box.height) / 2 - box.y
    label.setAttribute('transform', `translate(${x} ${y})`)
  }
  move(0, 0, 0)
  for (const [i, { step }] of pairs.entries()) {
    const start = positions[i] + boxes[i][along] / 2
    const tip = arrowSpace(svg, edges.get(step), 'marker-end')
    const end = start + size(step, along) + 64 + tip
    positions.push(end + tip + boxes[i + 1][along] / 2)
    move(i + 1, positions.at(-1), 0)
    connect(step, [project(start, 0), project(end, 0)], 0)
  }
  // Stagger the ports in reverse order so the legs never cross each other.
  const sinkX = vertical ? positions.at(-1) : Math.max(positions.at(-1), ...pairs.map(({ exit }, i) =>
    positions[i] + size(exit, 'width') + 64 + sink.width / 2))
  move(order.length, sinkX, side)
  const capsule = nodes.get(terminal).querySelector('.outer-path')
  for (const [i, { exit }] of pairs.entries()) {
    const offset = spread - i * pitch
    const radius = capsule ? sink.height / 2 : 0
    const inset = vertical ? Math.max(0, Math.abs(offset) - (sink.width / 2 - radius)) : Math.abs(offset)
    const cut = radius - Math.sqrt(Math.max(0, radius ** 2 - inset ** 2))
    const end = sinkX - sink[along] / 2 + cut - arrowSpace(svg, edges.get(exit), 'marker-end')
    connect(exit, [project(positions[i], boxes[i][across] / 2), project(positions[i], side + offset),
      project(end, side + offset)], vertical ? 0 : 1)
  }
  const box = svg.getBBox()
  svg.setAttribute('viewBox', `${box.x - 30} ${box.y - 30} ${box.width + 60} ${box.height + 60}`)
  return true
}

// Two independent return paths use parallel ports. Determine their places from the
// registered transitions, including which terminal is shared by two sources.
function returnTracks(nodes, paths, roles, links) {
  if (nodes.size !== 5 || links.length !== 7 || paths.length !== links.length) return null
  const returns = links.filter((edge) => roles.get(edge.id) === 'return')
  if (returns.length !== 2 || returns[0].to !== returns[1].to) return null
  const center = returns[0].to
  const outgoing = links.filter((edge) => edge.from === center)
  const ends = outgoing.map((edge) => edge.to).filter((id) => !returns.some((edge) => edge.from === id))
  const join = links.find((edge) => edge.from !== center && ends.includes(edge.to))
  if (!join || outgoing.length !== 4) return null
  const first = join.from
  const last = returns.find((edge) => edge.from !== first)?.from
  const exit = ends.find((id) => id !== join.to)
  const order = [first, center, last, join.to, exit]
  if (new Set(order).size !== 5 || !order.every((id) => nodes.has(id))) return null
  const tracks = new Map()
  for (const { id, from, to } of links) {
    const source = order.indexOf(from)
    const target = order.indexOf(to)
    if (!['10', '01', '12', '21', '13', '14', '03'].includes(`${source}${target}`)) return null
    tracks.set(id, [source, target])
  }
  return { order, tracks }
}

function routeReturns(svg, nodes, paths, layout, vertical, routes) {
  const cards = layout.order.map((key) => nodes.get(key))
  const width = Math.max(140, ...cards.map((card) => card.getBBox().width))
  const height = Math.max(60, ...cards.map((card) => card.getBBox().height))
  const step = (vertical ? height : width) + 204
  const offset = (vertical ? width : height) + 122
  const project = (a, b) => vertical ? point(b, a) : point(a, b)
  const centers = [[0, 0], [step, 0], [step * 2, 0], [0, offset], [step * 2, offset]]
  const sizes = cards.map((card, index) => {
    const box = card.getBBox()
    const center = project(...centers[index])
    card.setAttribute('transform', `translate(${center.x - box.x - box.width / 2} ${center.y - box.y - box.height / 2})`)
    return { along: (vertical ? box.height : box.width) / 2, across: (vertical ? box.width : box.height) / 2 }
  })
  const labels = edgeLabels(svg)
  for (const path of paths) {
    const [a, b] = layout.tracks.get(path.dataset.id)
    const [x, y] = centers[a]
    const [u, v] = centers[b]
    const sign = Math.sign(u - x)
    let points
    let caption
    if (y === v) {
      const gap = vertical ? 30 : 16
      const lane = a === 1 ? -gap : gap
      const start = x + sign * sizes[a].along
      const end = u - sign * (sizes[b].along + 5)
      points = [project(start, lane), project(end, lane)]
      caption = project((start + end) / 2 + (vertical ? lane : 0), lane)
    } else {
      const port = x + sign * 20
      const end = u - sign * (sizes[b].along + 5)
      points = [project(port, sizes[a].across)]
      if (sign) {
        points.push(project(port, v), project(end, v))
        caption = project((port + end) / 2, v)
      } else {
        points.push(project(u, v - sizes[b].across - 5))
        caption = project(u, v / 2)
      }
    }
    path.setAttribute('d', pathData(points))
    routes.set(path, points)
    const label = labels.get(path.dataset.id)
    if (label) {
      const box = label.getBBox()
      label.setAttribute('transform', `translate(${caption.x - box.x - box.width / 2} ${caption.y - box.y - box.height / 2})`)
      if (a === 0 && b === 3 || a === 2 && b === 1) label.dataset.flowReference = 'true'
    }
  }
  const box = svg.getBBox()
  svg.setAttribute('viewBox', `${box.x - 30} ${box.y - 30} ${box.width + 60} ${box.height + 60}`)
}

const pathData = (points) => points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')

// Only slide a flat port within its face. For a curved outline, intersect
// the new track with the actual filled SVG shape, never its bounding box.
export function outlinePort(node, matrix) {
  const shape = node.querySelector(':scope > .label-container:is(rect, polygon, path), :scope > .label-container > path')
  if (!shape?.isPointInFill) return null
  const inverse = matrix(shape).inverse()
  return (vertical, track, center, outer) => {
    const inside = (value) => shape.isPointInFill(new DOMPoint(vertical ? track : value, vertical ? value : track).matrixTransform(inverse))
    if (!inside(center) || inside(outer)) return null
    for (let i = 0; i < 16; i++) {
      const middle = (center + outer) / 2
      if (inside(middle)) center = middle
      else outer = middle
    }
    return (center + outer) / 2
  }
}

function straightFlowRun(start, end, vertical, boxes, trims) {
  const along = vertical ? 'y' : 'x'
  const across = vertical ? 'x' : 'y'
  const [low, high] = vertical ? ['left', 'right'] : ['top', 'bottom']
  const [near, far] = vertical ? ['top', 'bottom'] : ['left', 'right']
  const forward = start[along] < end[along]
  const port = (p, face) => boxes.find((box) => {
    if (!box.intersect) { return box.flat && Math.abs(box[face] - p[along]) <= 6 &&
      p[across] >= box[low] + 6 && p[across] <= box[high] - 6 }
    // Near a corner the original connector can land on the adjoining face.
    // A diamond's actual outline can also be well inside its bounding box.
    if (p[across] < box[low] - 6 || p[across] > box[high] + 6) return false
    if (Math.abs(box[face] - p[along]) <= 8) return true
    if (p[along] < box[near] - 6 || p[along] > box[far] + 6) return false
    const outer = face === far ? box[far] + 3 : box[near] - 3
    const outline = box.intersect(vertical, p[across], (box[near] + box[far]) / 2, outer)
    return outline !== null && Math.abs(outline - p[along]) <= 6
  })
  const from = port(start, forward ? far : near)
  const to = port(end, forward ? near : far)
  if (!from || !to || from === to) return null
  const a = start[across]
  const b = end[across]
  const min = Math.max(from[low], to[low]) + 6
  const max = Math.min(from[high], to[high]) - 6
  let track = alignedTrack(a, b, min, max)
  // On a shared centerline Mermaid may fan out the two directions unevenly.
  // Keep each wire on its own half of the face.
  const center = (from[low] + from[high]) / 2
  if (track === null && Math.abs(center - (to[low] + to[high]) / 2) < 0.01 &&
    (a - center) * (b - center) > 0 && a >= min && a <= max && b >= min && b <= max) {
    track = (a + b) / 2
  }
  if (track === null && min <= max && from.intersect && to.intersect && Math.abs(a - b) <= PORT_ALIGNMENT_TOLERANCE) {
    track = Math.max(min, Math.min(max, (a + b) / 2))
  }
  if (track === null) return null
  const move = (box, p, sign, arrow) => {
    if (!box.intersect) return p[along]
    const outer = sign > 0 ? box[far] + 3 : box[near] - 3
    const value = box.intersect(vertical, track, (box[near] + box[far]) / 2, outer)
    return value === null ? null : value + sign * arrow
  }
  const source = move(from, start, forward ? 1 : -1, trims[0])
  const target = move(to, end, forward ? -1 : 1, trims[1])
  if (source === null || target === null || (forward ? target - source : source - target) < 5) return null
  return {
    points: vertical ? [point(track, source), point(track, target)] : [point(source, track), point(target, track)],
    from,
    to,
  }
}

// Rank direction alone cannot tell which side of a card an edge touches.
// Preserve the normal at both ports, allowing the space Mermaid leaves for the arrow.
export function orthogonalPoints(start, end, vertical, boxes, ratio) {
  const along = vertical ? 'y' : 'x'
  const across = vertical ? 'x' : 'y'
  const side = (p) => boxes.some(({ left, right, top, bottom }) => vertical
    ? p.y > top && p.y < bottom && Math.min(Math.abs(p.x - left), Math.abs(p.x - right)) <= 6
    : p.x > left && p.x < right && Math.min(Math.abs(p.y - top), Math.abs(p.y - bottom)) <= 6)
  const exitSide = side(start)
  const enterSide = side(end)
  const axis = exitSide ? across : along
  const turn = start[axis] + ratio * (end[axis] - start[axis])
  const at = (p, value) => axis === 'x' ? point(value, p.y) : point(p.x, value)
  if (exitSide !== enterSide) return [start, at(start, end[axis]), end]
  return [start, at(start, turn), at(end, turn), end]
}

// A snapped run must pass the same clearance checks as every bent candidate.
// When none is safe, keep the original renderer path.
export function reserveFlowRun(start, end, vertical, boxes, runs, trims = [0, 0]) {
  const direct = straightFlowRun(start, end, vertical, boxes, trims)
  const axis = vertical ? 'y' : 'x'
  // Short connectors can still be straightened, but lack room for two bends.
  const candidates = Math.abs(start[axis] - end[axis]) < 30 ? [null] : [null, 0.5, 0.35, 0.65, 0.2, 0.8]
  for (const ratio of candidates) {
    const points = ratio === null ? direct?.points : orthogonalPoints(start, end, vertical, boxes, ratio)
    if (!points) continue
    // A bypass along a card's outer face needs real clearance. Preserve the
    // renderer's curved detour if the orthogonal exit would graze a corner.
    if (ratio !== null && points.some((p, i) => i && Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) < 1)) continue
    const segments = points.slice(1).map((p, i) => ({
      left: Math.min(p.x, points[i].x),
      right: Math.max(p.x, points[i].x),
      top: Math.min(p.y, points[i].y),
      bottom: Math.max(p.y, points[i].y),
    }))
    const blocked = segments.some((s) => boxes.some((box) => (ratio !== null || (box !== direct.from && box !== direct.to)) &&
      s.left < box.right && s.right > box.left &&
      s.top < box.bottom && s.bottom > box.top) || runs.some((r) =>
      (s.left === s.right && r.left === r.right && Math.abs(s.left - r.left) < 5 &&
        Math.min(s.bottom, r.bottom) > Math.max(s.top, r.top)) ||
      (s.top === s.bottom && r.top === r.bottom && Math.abs(s.top - r.top) < 5 &&
        Math.min(s.right, r.right) > Math.max(s.left, r.left))))
    if (blocked) continue
    runs.push(...segments)
    return points
  }
  return null
}

function routeSharedTargets(svg, nodes, paths, links, vertical, routes) {
  if (paths.length !== links.length || !links.length || !nodes.has(links[0].from) ||
    [...nodes.values()].some((node) => !node.querySelector(':scope > rect.label-container'))) return false
  const boxes = new Map([...nodes].map(([key, node]) => [key, node.getBBox()]))
  const layout = sharedTargetLayout(links, boxes, vertical)
  if (!layout || paths.some((path) => !layout.routes.has(path.dataset.id))) return false
  const labels = edgeLabels(svg)
  const move = (node, x, y) => {
    const box = node.getBBox()
    node.setAttribute('transform', `translate(${x - box.x - box.width / 2} ${y - box.y - box.height / 2})`)
  }
  for (const [key, { x, y }] of layout.nodes) move(nodes.get(key), x, y)
  for (const path of paths) {
    const points = layout.routes.get(path.dataset.id)
    const a = points.at(-2)
    const b = points.at(-1)
    const tip = arrowInset(svg, path, 'marker-end')
    b.x -= Math.sign(b.x - a.x) * tip
    b.y -= Math.sign(b.y - a.y) * tip
    path.setAttribute('d', pathData(points))
    routes.set(path, points)
    const label = labels.get(path.dataset.id)
    if (label) move(label, (a.x + b.x) / 2, (a.y + b.y) / 2)
  }
  const box = svg.getBBox()
  svg.setAttribute('viewBox', `${box.x - 30} ${box.y - 30} ${box.width + 60} ${box.height + 60}`)
  return true
}

// Keep Mermaid's chosen attachment points for shaped nodes and subgraphs.
// Only take a shorter orthogonal run if every segment clears the rendered nodes.
export function routeMermaidFlow(svg, chart, paths, roles, links, matrixFor) {
  const routes = new Map()
  const direction = getMermaidDirection(chart)
  const vertical = ['TB', 'TD', 'BT'].includes(direction)
  const cards = [...svg.querySelectorAll('g.node')]
  const byId = new Map(cards.map((node) => [node.id.match(/-flowchart-([A-Za-z0-9_]+)-\d+$/u)?.[1], node]))
  if (!svg.querySelector('g.cluster') && ['LR', 'TB', 'TD'].includes(direction)) {
    if (routeSharedTargets(svg, byId, paths, links, vertical, routes)) return routes
    const sequence = decisionSequence(links, roles)
    if (sequence && routeDecisions(svg, byId, paths, sequence, vertical, routes)) return routes
    const layout = returnTracks(byId, paths, roles, links)
    if (layout && paths.every((path) => layout.tracks.has(path.dataset.id))) {
      routeReturns(svg, byId, paths, layout, vertical, routes)
      return routes
    }
  }
  const boxes = [...cards, ...svg.querySelectorAll('g.cluster-label')].map((node) => {
    const { x, y, width, height } = node.getBBox()
    const matrix = matrixFor(node)
    const start = new DOMPoint(x, y).matrixTransform(matrix)
    const end = new DOMPoint(x + width, y + height).matrixTransform(matrix)
    return {
      left: start.x + 0.25,
      top: start.y + 0.25,
      right: end.x - 0.25,
      bottom: end.y - 0.25,
      flat: Boolean(node.querySelector(':scope > rect.label-container')),
      intersect: outlinePort(node, matrixFor),
    }
  })
  const runs = []
  for (const path of paths) {
    const matrix = matrixFor(path)
    const start = path.getPointAtLength(0).matrixTransform(matrix)
    const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix)
    const inverse = matrix.inverse()
    const trims = direction ? [arrowSpace(svg, path, 'marker-start'), arrowSpace(svg, path, 'marker-end')] : [0, 0]
    let points = reserveFlowRun(start, end, vertical, boxes, runs, trims)
    if (!points) {
      const project = ({ x, y }) => new DOMPoint(x, y).matrixTransform(matrix)
      const segments = straightRuns(path.getAttribute('d')).map((leg) => ({
        start: project(leg.start), end: project(leg.end),
      }))
      // 菱形和圆角的实际接点可能位于自身外接框内部。
      const obstacles = boxes.filter((box) => ![start, end].some((p) =>
        p.x > box.left && p.x < box.right && p.y > box.top && p.y < box.bottom))
      points = routeAroundCards(start, end, segments, obstacles)
    }
    if (points) {
      routes.set(path, points)
      path.setAttribute('d', pathData(points.map((p) => new DOMPoint(p.x, p.y).matrixTransform(inverse))))
    }
  }
  return routes
}
