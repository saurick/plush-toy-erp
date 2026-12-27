import { wireConflicts, wireSegments } from '../../src/common/components/diagram/wireGeometry.mjs'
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

// 在同一坐标系中检查直段。粗略的外接框会把斜线旁边的文字也判成相交。
function entersBox({ start, end }, box) {
  let lo = 0
  let hi = 1
  for (const [i, axis] of ['x', 'y'].entries()) {
    const a = box[i] + 0.5 - start[axis]
    const b = box[i + 2] - 0.5 - start[axis]
    const delta = end[axis] - start[axis]
    if (!delta) {
      if (a >= 0 || b <= 0) return false
    } else {
      lo = Math.max(lo, Math.min(a / delta, b / delta))
      hi = Math.min(hi, Math.max(a / delta, b / delta))
    }
  }
  return lo < hi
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
  const pathsByEdge = edges.map((edge) => wireSegments(edge.d, edge.transform))
  const numbers = new Set()
  const badges = []
  const stems = (graph.stems ?? []).map((edge) => wireSegments(edge.d, edge.transform))
  const branchTargets = new Set()
  const paths = edges.map(edgeRuns)
  for (const [index, edge] of edges.entries()) {
    const runs = paths[index]
    const fail = (reason, details) => issues.push({ id: edge.id, reason, details })
    if ((edge.paintD != null && edge.paintD !== edge.d) || (edge.hitD != null && edge.hitD !== edge.d)) {
      fail('route mismatch')
    }
    const moves = edge.d.match(/M/gu)?.length
    if (moves !== 1 || edge.continuation) {
      const { number, ports } = edge.continuation || {}
      const legs = pathsByEdge[index]
      const anchors = [legs[0]?.end, legs[1]?.start]
      if (graph.orthogonal || moves !== 2 || !Number.isInteger(number) || number < 1 || numbers.has(number) ||
        ports?.length !== 2 || legs.length !== 2 || ports.some((p, i) =>
          Math.hypot(p.x - anchors[i].x, p.y - anchors[i].y) > 0.5 || legs[i].to - legs[i].from < 11 + edge.marker[i])) {
        fail('invalid continuation')
      } else {
        numbers.add(number)
        for (const { x, y } of ports) {
          const box = [x - 11, y - 11, x + 11, y + 11]
          if (badges.some((b) => intersects(box, b)) || nodes.some((b) => intersects(box, b)) ||
            edges.some((e) => e.label && intersects(box, e.label)) ||
            pathsByEdge.some((path, j) => j !== index && path.some((part) => entersBox(part, box)))) fail('blocked continuation')
          badges.push(box)
        }
      }
    }
    if (!graph.fanOut && runs.length) {
      // 非矩形节点的外接框包含接点到轮廓的空隙，只排除该线两端所属的框。
      const ports = [runs[0].start, runs.at(-1).end]
      const blocked = nodes.findIndex((box) => {
        if (!graph.orthogonal && ports.some(({ x, y }) => x >= box[0] - 0.5 && x <= box[2] + 0.5 &&
          y >= box[1] - 0.5 && y <= box[3] + 0.5)) return false
        return pathsByEdge[index].some((run) => entersBox(run, box))
      })
      if (blocked >= 0) fail('wire through node', nodes[blocked])
    }
    if (graph.orthogonal) {
      if (/[CQ]/u.test(edge.d) || runs.some(({ start, end }) => start.x !== end.x && start.y !== end.y)) fail('non-orthogonal wire')
    }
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
    // 微折和无须绕行的折线另行判断，两种方向都要检查首尾短段。
    if (runs.length > 1 && !edge.continuation) {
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
    if (!pathsByEdge[index].length) fail('empty stroke')
    if (!edge.label) continue
    for (const [j, other] of pathsByEdge.entries()) {
      if (j !== index && other.some((run) => entersBox(run, edge.label))) fail('wire through label', { peer: edges[j].id })
    }
    if (nodes.some((box) => intersects(box, edge.label))) fail('label on node')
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
        const other = paths[1].find((run) => run.start.y === run.end.y && run.start.x === start.x && run.end.x === end.x)
        return other && start.y === end.y && edge.label[1] > start.y &&
          edge.label[3] < other.start.y && Math.abs(edge.label[1] + edge.label[3] - start.y - other.start.y) < 0.51
      }
      return offset < 0.51
    }
    if (!options.some(centered)) {
      fail('spacing', options)
    }
  }
  // 从实际走线判定冲突。显示和命中轨迹必须一致，任何层都不得用截断笔画通过检查。
  const names = [...edges.map((edge) => edge.id), ...stems.map((_, i) => `stem-${i}`)]
  const seen = new Set()
  for (const { a, b, overlap, t, s } of wireConflicts([...pathsByEdge, ...stems])) {
    const i = Math.min(a.index, b.index)
    const j = Math.max(a.index, b.index)
    if (!overlap && j >= edges.length) {
      const branch = a.index === i ? a : b
      const ratio = a.index === i ? t : s
      if (branch.from === 0 && ratio < 1e-5) continue
    }
    const reason = overlap ? 'wire overlap' : 'wire crossing'
    const key = `${i}/${j}/${reason}`
    if (seen.has(key)) continue
    seen.add(key)
    issues.push({ id: names[i], reason, details: { peer: names[j] } })
  }
  for (const [i, stem] of stems.entries()) {
    if (stem.some((run) => nodes.some((box) => entersBox(run, box)))) issues.push({ id: names[edges.length + i], reason: 'stem through node' })
  }
  for (const { id, box } of graph.controls ?? []) {
    if (nodes.some((node) => intersects(node, box))) issues.push({ id, reason: 'control on node' })
  }
  return issues
}
