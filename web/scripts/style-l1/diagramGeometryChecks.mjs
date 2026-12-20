import { straightRuns } from '../../src/common/components/diagram/diagramRouting.mjs'

const intersects = (a, b, gap = 0) => a[0] < b[2] + gap && b[0] < a[2] + gap && a[1] < b[3] + gap && b[1] < a[3] + gap

// Measure the two remaining lengths directly, independently of the placement algorithm.
function spacing([left, top, right, bottom], { start, end }, before, after) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy)
  const x = (left + right) / 2 - start.x
  const y = (top + bottom) / 2 - start.y
  const along = (x * dx + y * dy) / length
  const half = (Math.abs(dx) * (right - left) + Math.abs(dy) * (bottom - top)) / (2 * length)
  const a = along - before - half
  const b = length - along - after - half
  return { offset: Math.abs(x * dy - y * dx) / length, a, b }
}

function edgeRuns(edge) {
  const [sx, sy, tx, ty] = edge.transform || [1, 1, 0, 0]
  const project = ({ x, y }) => ({ x: sx * x + tx, y: sy * y + ty })
  return straightRuns(edge.d).map(({ start, end }) => ({ start: project(start), end: project(end) }))
}

export function inspectDrawing(graph) {
  if (graph.error) return [{ reason: graph.error }]
  const issues = []
  const { nodes, edges } = graph
  if (!nodes.length && !edges.length && !graph.scopeEmpty) issues.push({ reason: 'empty' })
  if (edges.filter((e) => e.label).length !== graph.labels) issues.push({ reason: 'unmatched label' })
  if (graph.fanOut) {
    for (const [i, rect] of nodes.entries()) {
      if (nodes.slice(i + 1).some((other) => intersects(rect, other))) issues.push({ reason: 'sibling overlap', rect })
    }
  }
  const branchTargets = new Set()
  const paths = edges.map(edgeRuns)
  for (const [index, edge] of edges.entries()) {
    const runs = paths[index]
    const fail = (reason, details) => issues.push({ id: edge.id, reason, details })
    if (graph.fanOut && runs.length) {
      if (runs.some(({ start, end }) => {
        const bounds = [Math.min(start.x, end.x), Math.min(start.y, end.y), Math.max(start.x, end.x), Math.max(start.y, end.y)]
        return nodes.some((rect) => intersects(bounds, rect, -0.5))
      })) fail('branch through node')
      const { start, end } = runs.at(-1)
      const tip = end.x === start.x ? [end.x, end.y + edge.marker[1]] : [end.x + edge.marker[1], end.y]
      const targets = nodes.filter(([l, t, r, b]) => tip[0] >= l - 0.5 && tip[0] <= r + 0.5 && tip[1] >= t - 0.5 && tip[1] <= b + 0.5)
      if (!edge.marker[1] || targets.length !== 1) fail('detached branch', tip)
      else if (branchTargets.has(targets[0])) fail('duplicate branch target', tip)
      else branchTargets.add(targets[0])
    }
    if (edge.main && (runs.length !== 1 || /[CQ]/u.test(edge.d) ||
      (runs[0].start.x !== runs[0].end.x && runs[0].start.y !== runs[0].end.y))) fail('bent mainline')
    if (!runs.length && !/[CQ]/u.test(edge.d)) fail('invalid path', edge.d)
    // Inspect both orientations, including tiny first/last legs and rounded
    // turns. A crossing does not in itself require a detour, a shared lane does.
    if (runs.length > 1) {
      const points = runs.flatMap(({ start, end }) => [start, end])
      const extent = (axis) => {
        const values = points.map((p) => p[axis])
        return [Math.min(...values), Math.max(...values)]
      }
      const [l, r] = extent('x')
      const [t, b] = extent('y')
      const horizontal = r - l > b - t
      const drift = Math.min(r - l, b - t)
      const axis = horizontal ? 'x' : 'y'
      const across = horizontal ? 'y' : 'x'
      const track = horizontal ? (t + b) / 2 : (l + r) / 2
      const bounds = [l, t, r, b]
      const first = points[0]
      const last = points.at(-1)
      const span = last[axis] - first[axis]
      const firstLeg = runs[0].end
      const lastLeg = runs.at(-1).start
      const facing = firstLeg[across] === first[across] && lastLeg[across] === last[across] &&
        (firstLeg[axis] - first[axis]) * span > 0 && (last[axis] - lastLeg[axis]) * span > 0
      const direct = Math.abs(first[across] - last[across]) <= 4 && Math.abs(span) > 4 && facing
      const channel = horizontal
        ? [Math.min(first.x, last.x) + 1, first.y, Math.max(first.x, last.x) - 1, first.y]
        : [first.x, Math.min(first.y, last.y) + 1, first.x, Math.max(first.y, last.y) - 1]
      const backtrack = runs.some(({ start, end }) => (end[axis] - start[axis]) * (points.at(-1)[axis] - points[0][axis]) < 0)
      const tiny = (drift > 0.01 || backtrack) && drift <= 4 && Math.max(r - l, b - t) > 4
      if (tiny || (direct && drift > 4)) {
        const occupied = paths.some((other, j) => j !== index && other.some(({ start, end }) =>
          start[across] === end[across] && Math.abs(start[across] - (tiny ? track : first[across])) < 5 &&
          Math.max(start[axis], end[axis]) > (horizontal ? l : t) && Math.min(start[axis], end[axis]) < (horizontal ? r : b)))
        const blocked = tiny ? nodes.some((rect) => intersects(bounds, rect, -1)) :
          nodes.some((rect) => intersects(channel, rect)) ||
          edges.some((peer) => peer !== edge && peer.label && intersects(channel, peer.label, 4))
        if (!occupied && !blocked) fail('dogleg', drift)
      }
    }
    if (!edge.label) continue
    if (nodes.some((box) => intersects(box, edge.label, -0.5))) fail('label on node')
    if (edges.slice(index + 1).some((other) => other.label && intersects(other.label, edge.label, -0.5))) fail('label overlap')
    if (edge.placement === 'self') {
      const [x, y, endX, endY] = edge.port
      if (Math.abs(x - endX) > 0.01 || endY <= y || edge.label[3] > y ||
        Math.abs(edge.label[0] + edge.label[2] - 2 * x) > 0.51) fail('self message')
      continue
    }
    if (edge.placement === 'callout') {
      if (!edge.leader) fail('missing leader')
      else {
        const [x, y, u, v] = edge.leader
        const [l, t, r, b] = edge.label
        if (edge.centeredLeader && (x === u ? Math.abs(l + r - 2 * u) : Math.abs(t + b - 2 * v)) > 0.51) fail('off-center leader')
        const onWire = edge.attached ?? runs.some((run) => {
          const { offset, a, b } = spacing([x, y, x, y], run, 0, 0)
          return offset < 0.51 && a >= -0.51 && b >= -0.51
        })
        if (!onWire || Math.hypot(x - u, y - v) < 0.5) fail('detached leader')
        if (u < l - 0.51 || u > r + 0.51 || v < t - 0.51 || v > b + 0.51 ||
          Math.min(Math.abs(u - l), Math.abs(r - u), Math.abs(v - t), Math.abs(b - v)) > 0.51) fail('detached caption')
      }
      continue
    }
    const options = runs.map((run, i) => spacing(edge.label, run, i ? 0 : edge.marker[0], i === runs.length - 1 ? edge.marker[1] : 0))
    const centered = ({ offset, a, b }, i) => {
      if (Math.abs(a - b) >= 0.51 || Math.min(a, b) < 3.99) return false
      const { start, end } = runs[i]
      if (edge.placement === 'above') return edge.label[3] <= start.y && start.y === end.y
      if (edge.placement === 'between') {
        const other = paths[1][0]
        return start.x === other.start.x && end.x === other.end.x && edge.label[1] > start.y &&
          edge.label[3] < other.start.y && Math.abs(edge.label[1] + edge.label[3] - start.y - other.start.y) < 0.51
      }
      return offset < 0.51
    }
    if (!options.some(centered)) {
      fail('spacing', options)
    }
  }
  return issues
}
