import { separatedWires } from '../../common/components/diagram/wireGeometry.mjs'
import { positionWireLabels, straightRuns } from '../../common/components/diagram/diagramRouting.mjs'

export function taskLines(label) {
  return label.match(/.{1,10}/gu)
}

// 泳道固定责任方向。回接不增加层级，并行节点可以共用一列，但不能占用同一泳道的同一位置。
function ranks(nodes, edges) {
  const parents = Map.groupBy(edges.filter((e) => !e.loop), (e) => e.to)
  const rank = new Map()
  const columns = []
  while (rank.size < nodes.length) {
    const before = rank.size
    for (const item of nodes) {
      if (rank.has(item.key)) continue
      const inputs = (parents.get(item.key) || []).map((edge) => rank.get(edge.from))
      if (inputs.includes(undefined)) continue
      let i = Math.max(-1, ...inputs) + 1
      while (columns[i]?.some((node) => node.role === item.role)) i++
      rank.set(item.key, i)
      columns[i] ??= []
      columns[i].push(item)
    }
    if (before === rank.size) throw new Error('流程存在未标注回接的循环')
  }
  return columns
}

// 每列、每道之间预留通道。逐段计入折角、交叉和共线代价，禁止穿过节点。
// 按两个坐标方向分别保留最短路，保证到达折点时仍能比较下一段的转弯代价。
function routeGrid(nodes, xs, ys) {
  const tracks = (values) => [...new Set(values)].sort((a, b) => a - b)
  const points = tracks(ys).map((y) => tracks(xs).map((x) => ({ x, y, links: [], used: new Set() })))
  const byCenter = new Map()
  for (const [i, row] of points.entries()) {
    for (const [j, p] of row.entries()) {
      const node = nodes.find((n) => n.x === p.x && n.y === p.y)
      if (node) {
        p.node = node
        byCenter.set(node.key, p)
      }
      for (const [dir, q] of [row[j - 1], points[i - 1]?.[j]].entries()) {
        if (!q) continue
        const length = p.x - q.x + p.y - q.y
        p.links.push({ q, dir, length })
        q.links.push({ q: p, dir, length })
      }
    }
  }
  return ({ from, to }) => {
    const source = byCenter.get(from)
    const target = byCenter.get(to)
    const queue = [{ p: source, cost: 0 }]
    const best = [new Map(), new Map()]
    while (queue.length) {
      const current = queue.pop()
      const { p, cost, dir } = current
      if (dir !== undefined && best[dir].get(p) !== cost) continue
      if (p === target) {
        const path = [p]
        for (let cursor = current; cursor.previous; cursor = cursor.previous) {
          const next = cursor.previous.p
          next.used.add(cursor.p)
          cursor.p.used.add(next)
          if (cursor.dir !== cursor.previous.dir) path.unshift(next)
        }
        const clip = (center, other) => {
          const { x, y, node } = center
          return { x: x + Math.sign(other.x - x) * node.halfWidth, y: y + Math.sign(other.y - y) * node.halfHeight }
        }
        const start = clip(source, path[1])
        const end = clip(target, path.at(-2))
        return [start, ...path.slice(1, -1), end].map(({ x, y }, i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')
      }
      for (const link of p.links) {
        const { q, length } = link
        if (q.node && q !== target) continue
        if (q === target && q.node.kind === 'end' && p.y > q.y) continue
        const turn = dir !== undefined && dir !== link.dir
        const penalty = p.used.has(q) ? 10000 : q !== target && q.used.size ? 360 : 0
        const total = cost + length + (turn ? 38 : 0) + penalty
        if (total >= (best[link.dir].get(q) ?? Infinity)) continue
        best[link.dir].set(q, total)
        const next = { p: q, cost: total, dir: link.dir, previous: current }
        const index = queue.findIndex((item) => item.cost < total)
        queue.splice(index < 0 ? queue.length : index, 0, next)
      }
    }
    throw new Error('无法连接流程节点')
  }
}

export function layoutBpmn(graph, vertical) {
  const { roles } = graph
  const point = (a, b) => vertical ? [b, a] : [a, b]
  const nodes = graph.nodes.map((node) => {
    const activity = !['gateway', 'start', 'end'].includes(node.kind)
    const halfWidth = activity ? 90 : 12
    const halfHeight = activity ? Math.max(24, taskLines(node.label).length * 9 + 6) : 12
    return { ...node, halfWidth, halfHeight }
  })
  const pitch = vertical ? 246 : Math.max(nodes.some((n) => n.kind === 'end') ? 148 : 126, ...nodes.map((n) => n.halfHeight * 2 + 72))
  const header = vertical ? 36 : 78
  const along = [header + 20]
  const across = roles.flatMap((_, i) => [i * pitch + 12, (i + 0.5) * pitch, (i + 1) * pitch - 12])
  let length = header + 48
  for (const column of ranks(nodes, graph.edges)) {
    const half = Math.max(...column.map((n) => {
      if (n.kind === 'end') return vertical ? 54 : Math.min(n.label.length, 10) * 7 + 12
      return vertical ? n.halfHeight : n.halfWidth
    }))
    const center = length + half
    for (const node of column) {
      const lane = roles.indexOf(node.role)
      const [x, y] = point(center, (lane + 0.5) * pitch)
      Object.assign(node, { x, y })
    }
    along.push(center, center + half + 20, center + half + 40)
    length += half * 2 + 60
  }
  const [width, height] = point(length, pitch * roles.length)
  const route = routeGrid(nodes, ...point(along, across))
  const edges = graph.edges.map((wire) => {
    const d = route(wire)
    const run = straightRuns(d)[0]
    return { ...wire, d, preferred: [run.start.x, run.start.y], arrow: 10, width: wire.label ? wire.label.length * 14 + 12 : 0, height: 22 }
  })
  const boxes = nodes.map(({ x, y, halfWidth: w, halfHeight: h }) => [x - w, y - h, x + w, y + h])
  for (const { kind, label, x, y } of nodes) {
    if (kind === 'end') boxes.push([x - 74, y + 12, x + 74, y + 20 + taskLines(label).length * 17])
  }
  boxes.push([0, 0, vertical ? width : header, vertical ? header : height])
  const positions = positionWireLabels(edges, boxes, width, height)
  for (const edge of edges) {
    if (!edge.label) continue
    const { label, leader } = positions.get(edge.key)
    edge.caption = label
    edge.leader = leader
  }
  separatedWires(edges).forEach((d, i) => {
    if (d !== edges[i].d) edges[i].paintD = d
  })
  return { roles, nodes, edges, width, height, pitch, vertical }
}
