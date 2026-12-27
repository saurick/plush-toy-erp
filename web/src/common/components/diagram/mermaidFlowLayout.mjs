import { CONNECTIONS, MERMAID_WIRE_CLASSES } from './diagramConnections.mjs'
import { routeWires } from './wireRouting.mjs'
import { wireSegments } from './wireGeometry.mjs'
import { layoutFanOut, layoutTree } from './mermaidFanOut.mjs'
import { getMermaidDirection } from './mermaidViewport.mjs'
import { straightRuns, visibleRun } from './diagramRouting.mjs'
import { arrowInset, arrowSpace, outlinePort, routeMermaidFlow } from './mermaidFlowRouting.mjs'

const WIRE_CLEARANCE = 4
const SAMPLE_INTERVAL = 6
const SVG = 'http://www.w3.org/2000/svg'
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

const grow = ({ x, y, width, height }, padding) => ({
  x: x - padding, y: y - padding, width: width + 2 * padding, height: height + 2 * padding,
})
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width &&
  a.y < b.y + b.height && b.y < a.y + a.height
const contains = (box, { x, y }) =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
const centerOf = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })
const boundsOf = (a, b) => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
})

const determinant = (ax, ay, bx, by) => ax * by - ay * bx

function intersection(a, b) {
  const ax = a.end.x - a.start.x
  const ay = a.end.y - a.start.y
  const bx = b.end.x - b.start.x
  const by = b.end.y - b.start.y
  const divisor = determinant(ax, ay, bx, by)
  if (Math.abs(divisor) < 0.01) return null
  const dx = b.start.x - a.start.x
  const dy = b.start.y - a.start.y
  const t = determinant(dx, dy, bx, by) / divisor
  const u = determinant(dx, dy, ax, ay) / divisor
  if (Math.min(t, u) < 0 || Math.max(t, u) > 1) return null
  return { t, u, x: a.start.x + ax * t, y: a.start.y + ay * t }
}

function passesThrough(segment, box) {
  if (!overlaps(grow(segment.bounds, 0.01), box)) return false
  if (contains(box, segment.start) || contains(box, segment.end)) return true
  const { x, y, width, height } = box
  const corners = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
  return corners.some((start, index) => intersection(segment, { start, end: corners[(index + 1) % 4] }))
}

const declaredWireRoles = new Map(Object.entries(MERMAID_WIRE_CLASSES).map(([kind, name]) => [name, kind]))

function flowWireRoles(chart) {
  const roles = new Map()
  for (const [, ids, name] of chart.matchAll(/^[ \t]*class[ \t]+([^\s;]+)[ \t]+(\w+)[ \t]*;?[ \t]*$/gmu)) {
    const role = declaredWireRoles.get(name)
    if (role) ids.split(',').forEach((id) => roles.set(id, role))
  }
  return roles
}

function addSvg(parent, name, attributes) {
  const element = parent.ownerDocument.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  parent.append(element)
  return element
}

function readWires(paths, matrixFor) {
  return paths.flatMap((path) => {
    const length = path.getTotalLength()
    if (length <= 0) return []
    const matrix = matrixFor(path)
    // 路径按真实转角和子路径拆分，采样点只用于决定引线位置。
    const transform = [matrix.a, matrix.d, matrix.e, matrix.f]
    const segments = wireSegments(path.getAttribute('d'), transform)
      .map((run) => ({ ...run, bounds: boundsOf(run.start, run.end) }))
    const count = Math.max(1, Math.ceil(length / SAMPLE_INTERVAL))
    const points = Array.from({ length: count + 1 }, (_, i) =>
      path.getPointAtLength(i * length / count).matrixTransform(matrix))
    const box = path.getBBox()
    const start = new DOMPoint(box.x, box.y).matrixTransform(matrix)
    const end = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(matrix)
    const role = path.getAttribute('data-flow-wire-role')
    const secondary = role === 'condition' || role === 'reference' || path.classList.contains('edge-pattern-dotted')
    return [{
      length,
      points,
      segments,
      path,
      role,
      bounds: grow(boundsOf(start, end), 0.5),
      priority: secondary ? 2 : Number(role === 'return'),
      transform,
    }]
  })
}

// Center on the uninterrupted, visible part of one leg, not the bounding
// box of the entire edge. A marker extends behind its reference point.
export function labelCenters(vertices, size, startTrim = 0, endTrim = 0) {
  const points = []
  for (const point of vertices) {
    const last = points.at(-1)
    const prev = points.at(-2)
    if (last && point.x === last.x && point.y === last.y) continue
    if (prev && ((prev.x === last.x && last.x === point.x && (point.y - last.y) * (last.y - prev.y) > 0) ||
      (prev.y === last.y && last.y === point.y && (point.x - last.x) * (last.x - prev.x) > 0))) points.pop()
    points.push(point)
  }
  return points.slice(1).flatMap((b, i) => {
    const a = points[i]
    const horizontal = a.y === b.y
    if (!horizontal && a.x !== b.x) return []
    const length = distance(a, b)
    const start = i === 0 ? startTrim : 0
    const end = i === points.length - 2 ? endTrim : 0
    if (length - start - end < (horizontal ? size.width : size.height) + 2 * WIRE_CLEARANCE) return []
    const t = (length + start - end) / (2 * length)
    return [{ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }]
  })
}

function placeFlowLabels(svg, wires, matrixFor, references, palette, routes) {
  const atSvg = (element) => {
    const { x, y, width, height } = element.getBBox()
    const matrix = matrixFor(element)
    return boundsOf(new DOMPoint(x, y).matrixTransform(matrix),
      new DOMPoint(x + width, y + height).matrixTransform(matrix))
  }
  const wireById = new Map(wires.map((wire) => [wire.path.dataset.id, wire]))
  const nodes = [...svg.querySelectorAll('g.node, g.cluster-label, [data-wire-continuation]')].map(atSvg)
  const labels = [...svg.querySelectorAll('g.edgeLabel')].flatMap((element) => {
    const wire = wireById.get(element.querySelector('[data-id]')?.getAttribute('data-id') || element.getAttribute('data-id'))
    if (!wire || !element.textContent.trim()) return []
    if (wire.path.hasAttribute('data-flow-exception')) element.setAttribute('data-flow-exception', 'true')
    if (wire.role) element.setAttribute('data-flow-wire-role', wire.role)
    return [{ element, wire, bounds: atSvg(element) }]
  })
  const limits = grow(svg.viewBox.baseVal, 124)
  let left = svg.viewBox.baseVal.x
  let top = svg.viewBox.baseVal.y
  let right = left + svg.viewBox.baseVal.width
  let bottom = top + svg.viewBox.baseVal.height

  // Reserve short connectors before flexible spans. Unplaced labels still carry
  // Dagre coordinates and must not veto a valid centered slot.
  const placedLabels = []
  for (const label of labels.toSorted((a, b) => a.wire.length - b.wire.length)) {
    const { element, wire, bounds } = label
    const original = centerOf(bounds)
    const route = routes.get(wire.path)
    const startTrim = arrowSpace(svg, wire.path, 'marker-start')
    const endTrim = arrowSpace(svg, wire.path, 'marker-end')
    const centers = (size) => {
      if (route) return labelCenters(route, size, startTrim, endTrim).sort((a, b) => distance(a, original) - distance(b, original))
      const matrix = matrixFor(wire.path)
      const transform = ({ x, y }) => new DOMPoint(x, y).matrixTransform(matrix)
      // Mermaid may retain its original rounded path when the short route
      // would cross a card. Its corners are not part of either adjoining leg.
      return straightRuns(wire.path.getAttribute('d')).flatMap(({ start, end }, i, runs) => {
        const leg = visibleRun({ start: transform(start), end: transform(end) },
          i === 0 ? startTrim : 0,
          i === runs.length - 1 ? endTrim : 0)
        if (!leg || leg.length < Math.abs(leg.ux) * size.width + Math.abs(leg.uy) * size.height + 2 * WIRE_CLEARANCE) return []
        return [leg]
      }).sort((a, b) => distance(a, original) - distance(b, original))
    }
    const points = wire.points.slice(1, -1).sort((a, b) => distance(a, original) - distance(b, original))
    const numbered = (compact = false) => {
      const number = references.length + 1
      const labelText = element.textContent.trim()
      const { id } = wire.path.dataset
      const short = labelText.split(' · ')
      const action = wire.role === 'return' ? short.at(-1) : short[0]
      const caption = !compact && action.length <= 4 ? `${action} ${number}` : String(number)
      const width = 20 + caption.length * 13
      const height = 26
      const role = wire.path.hasAttribute('data-flow-exception') ? 'exception' : wire.role
      const stroke = CONNECTIONS[role] && role !== 'main' ? palette[CONNECTIONS[role].tone] : palette.borderStrong
      const center = centers({ width, height })
        .find((p) => roomFor({ x: p.x - width / 2, y: p.y - height / 2, width, height }))
      if (!center) return !compact && caption !== String(number) && numbered(true)
      const local = new DOMPoint(center.x, center.y).matrixTransform(matrixFor(element.parentElement).inverse())
      element.replaceChildren()
      element.setAttribute('data-id', id)
      element.setAttribute('data-flow-label-placement', 'numbered')
      element.setAttribute('transform', `translate(${local.x} ${local.y})`)
      const badge = addSvg(element, 'rect', { x: -width / 2, y: -height / 2, width, height, rx: 6, fill: palette.surface, stroke })
      badge.style.opacity = '1'
      badge.style.fillOpacity = '1'
      addSvg(element, 'text', {
        'text-anchor': 'middle',
        'font-size': 13,
        y: 5,
        fill: palette.text,
      }).textContent = caption
      label.bounds = { x: center.x - width / 2, y: center.y - height / 2, width, height }
      references.push({ id, label: labelText, number })
      return true
    }
    const obstacles = [...nodes, ...placedLabels.map((peer) => peer.bounds)].map((box) => grow(box, WIRE_CLEARANCE))
    placedLabels.push(label)
    const otherWires = wires.filter((candidate) => candidate !== wire)
    const roomFor = (box) => contains(limits, box) &&
      contains(limits, { x: box.x + box.width, y: box.y + box.height }) &&
      !obstacles.some((obstacle) => overlaps(obstacle, box)) &&
      !otherWires.some((peer) => overlaps(peer.bounds, box) && peer.segments.some((part) => passesThrough(part, box)))
    if (element.dataset.flowReference && numbered()) continue
    const boxAt = ({ x, y }) => ({ ...bounds, x: x - bounds.width / 2, y: y - bounds.height / 2 })
    // Obstacles already include the label clearance. Adding it twice would
    // push parallel labels off their wires even when the gap is sufficient.
    let target = centers(bounds).find((point) => roomFor(boxAt(point)))
    let leader
    if (!target) {
      const directions = [[0, -1], [0, 1], [-1, 0], [1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]]
      for (const gap of [16, 28, 44, 52, 64, 88, 112]) {
        for (const anchor of points) {
          for (const [dx, dy] of directions) {
            const end = { x: anchor.x + dx * gap, y: anchor.y + dy * gap }
            const box = boxAt({ x: end.x + dx * bounds.width / 2, y: end.y + dy * bounds.height / 2 })
            const segment = { start: anchor, end, bounds: boundsOf(anchor, end) }
            if (!roomFor(box) || obstacles.some((obstacle) => passesThrough(segment, obstacle))) continue
            if (otherWires.some((peer) => overlaps(peer.bounds, grow(segment.bounds, 1)) &&
              peer.segments.some((part) => intersection(segment, part)))) continue
            target = centerOf(box)
            leader = segment
            break
          }
          if (target) break
        }
        if (target) break
      }
    }
    if (!target) {
      if (numbered()) continue
      // Keep an explicit connection even if a short edge cannot hold one digit.
      // Both the path and the off-graph label retain the complete text on export.
      const token = String(labels.indexOf(label) + 1)
      const name = `[${token}] ${element.textContent.trim()}`
      addSvg(wire.path, 'title', {}).textContent = name
      const mark = addSvg(element, 'text', { x: element.getBBox().x - 6, y: 4, 'text-anchor': 'end', fill: palette.text })
      mark.textContent = `[${token}]`
      target = { x: left + bounds.width / 2 + mark.getBBox().width + 18, y: bottom + bounds.height / 2 + 12 }
      element.setAttribute('data-flow-overflow', 'true')
    }
    const parentMatrix = matrixFor(element.parentElement).inverse()
    const localOriginal = new DOMPoint(original.x, original.y).matrixTransform(parentMatrix)
    const localTarget = new DOMPoint(target.x, target.y).matrixTransform(parentMatrix)
    const { x, y } = localTarget
    element.setAttribute('transform', `translate(${x - localOriginal.x} ${y - localOriginal.y}) ${element.getAttribute('transform') || ''}`)
    element.setAttribute('data-flow-label-placement', element.dataset.flowOverflow ? 'reference' : leader ? 'callout' : 'inline')
    if (leader) {
      const start = new DOMPoint(leader.start.x, leader.start.y).matrixTransform(parentMatrix)
      const end = new DOMPoint(leader.end.x, leader.end.y).matrixTransform(parentMatrix)
      const line = addSvg(element.parentElement, 'line', {
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        'stroke-width': 1,
        stroke: getComputedStyle(wire.path).stroke,
        'aria-hidden': 'true',
        'pointer-events': 'none',
      })
      element.before(line)
    }
    label.bounds = boxAt(target)
    const box = grow(label.bounds, 10)
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  svg.setAttribute('viewBox', `${left} ${top} ${right - left} ${bottom - top}`)
}

export function layoutMermaidFlow(svg, chart, links, palette, fanOut, viewport, sourceLegend) {
  const references = []
  const paths = [...svg.querySelectorAll('g.edgePaths path[data-edge]:not(.edge-thickness-invisible)')]
  if (!paths.length || !svg.viewBox.baseVal.width) return references
  const stage = svg.ownerDocument.createElement('div')
  stage.setAttribute('aria-hidden', 'true')
  Object.assign(stage.style, {
    position: 'fixed',
inset: '0 auto auto 0',
width: `${svg.viewBox.baseVal.width}px`,
    height: '0',
overflow: 'hidden',
visibility: 'hidden',
pointerEvents: 'none',
  })
  stage.append(svg)
  document.body.append(stage)
  try {
    if (fanOut) {
      layoutFanOut(svg, fanOut, getMermaidDirection(chart) !== 'LR', viewport)
      return references
    }
    let toSvg = svg.getCTM().inverse()
    const matrixFor = (element) => toSvg.multiply(element.getCTM())
    if (layoutTree(svg, links, paths, getMermaidDirection(chart), matrixFor)) return references
    const roles = flowWireRoles(chart)
    for (const path of paths) {
      const role = roles.get(path.dataset.id)
      if (role) {
        // Exception exits use decision routing, with distinct ink for the label and path.
        if (role === 'exception') {
          path.setAttribute('data-flow-exception', 'true')
          roles.set(path.dataset.id, 'condition')
        }
        path.setAttribute('data-flow-wire-role', roles.get(path.dataset.id))
      }
    }
    const routes = routeMermaidFlow(svg, chart, paths, roles, links, matrixFor)
    // A topology-specific layout can change the viewBox before label measurement.
    toSvg = svg.getCTM().inverse()
    const wires = readWires(paths, matrixFor)
    const cards = [...svg.querySelectorAll('g.node')]
    const sourceIds = new Map((sourceLegend?.nodes || []).map(({ domId, key }) => [domId, key]))
    const nodeKeys = cards.map((node) => sourceIds.get(node.id) ?? node.id.match(/-flowchart-(.+)-\d+$/u)?.[1])
    const ids = new Set(nodeKeys)
    const relations = new Map((sourceLegend?.edges || links).map((link) => [link.id, link]))
    const shaped = new Set()
    const outlines = []
    const boxes = cards.map((node, i) => {
      const box = node.getBBox()
      const matrix = matrixFor(node)
      if (!node.querySelector(':scope > rect.label-container')) {
        shaped.add(i)
        outlines[i] = outlinePort(node, matrixFor)
      }
      return [box.x, box.y, box.x + box.width, box.y + box.height].map((v, j) =>
        j % 2 ? v * matrix.d + matrix.f : v * matrix.a + matrix.e)
    })
    const obstacles = [...svg.querySelectorAll('g.cluster-label')].map((node) => {
      const box = node.getBBox()
      const matrix = matrixFor(node)
      return [box.x + matrix.e, box.y + matrix.f, box.x + box.width + matrix.e, box.y + box.height + matrix.f]
    })
    const items = wires.map(({ path, priority, transform }) => {
      const key = path.dataset.id
      const link = relations.get(key)
      return {
        key,
        d: path.getAttribute('d'),
        priority,
        transform,
        from: ids.has(link?.from) ? link?.from : undefined,
        to: ids.has(link?.to) ? link?.to : undefined,
        startInset: arrowInset(svg, path, 'marker-start'),
        endInset: arrowInset(svg, path, 'marker-end'),
      }
    })
    const planned = routeWires(items, boxes, { shaped, outlines, obstacles, nodeKeys })
    for (const [i, { path }] of wires.entries()) {
      if (planned[i] === items[i]) continue
      const { d, continuation } = planned[i]
      path.setAttribute('d', d)
      routes.delete(path)
      if (!continuation) continue
      path.dataset.continuation = continuation.number
      const inverse = matrixFor(path.parentNode).inverse()
      for (const port of continuation.ports) {
        const p = new DOMPoint(port.x, port.y).matrixTransform(inverse)
        const badge = addSvg(path.parentNode, 'g', {
          'data-wire-continuation': path.dataset.id, transform: `translate(${p.x} ${p.y})`,
        })
        addSvg(badge, 'circle', { r: 11, stroke: getComputedStyle(path).stroke, fill: palette.surface })
        const text = addSvg(badge, 'text', { 'text-anchor': 'middle', y: 4, fill: palette.text })
        text.style.fontSize = '12px'
        text.textContent = continuation.number
      }
    }
    placeFlowLabels(svg, planned === items ? wires : readWires(paths, matrixFor), matrixFor, references, palette, routes)
    return references
  } finally {
    stage.remove()
  }
}
