import { continuationBoxes, routeWires } from '../../common/components/diagram/wireRouting.mjs'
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

// 同一泳道内只有一次分流且各出口到此为止时，让方案并排。
// 网关只有三个空闲顶点，多路共用正交网格会重线。弧段从同一顶点分开，末段留给条件和箭头。
function singleLaneFork(nodes, edges, vertical, header, point) {
  const [source, fork, ...targets] = nodes
  if (fork?.gateway !== 'exclusive' || targets.length < 2 || targets.some((n) => n.kind !== 'task') ||
      edges.length !== targets.length + 1 || edges[0].from !== source.key || edges[0].to !== fork.key ||
      targets.some((target, i) => edges[i + 1].from !== fork.key || edges[i + 1].to !== target.key)) return null

  const depth = (node) => vertical ? node.halfHeight : node.halfWidth
  const stride = vertical ? 216 : Math.max(...targets.map((n) => n.halfHeight * 2)) + 28
  const pitch = targets.length * stride
  const center = pitch / 2
  const entry = header + 32 + depth(source)
  const split = entry + depth(source) + 60
  const bend = split + 96
  const end = bend + (vertical ? 52 : Math.max(...edges.map(captionWidth)) + 32)
  const place = (node, along, across) => {
    const [x, y] = point(along, across)
    Object.assign(node, { x, y })
  }
  place(source, entry, center)
  place(fork, split, center)
  const xy = (along, across) => point(along, across).join(' ')
  const paths = new Map([[fork.key, `M${xy(entry + depth(source), center)} L${xy(split - depth(fork), center)}`]])
  targets.forEach((target, i) => {
    const track = (i + 0.5) * stride
    place(target, end + depth(target), track)
    paths.set(target.key, `M${xy(split + depth(fork), center)} Q${xy(split + 48, track)} ${xy(bend, track)} L${xy(end, track)}`)
  })
  const [width, height] = point(end + 2 * Math.max(...targets.map(depth)) + 32, pitch)
  return { width, height, pitch, route: ({ to }) => paths.get(to) }
}

const captionWidth = ({ label }) => label ? label.length * 14 + 12 : 0

function gridLayout(nodes, edges, roles, vertical, header, point) {
  const pitch = vertical ? 246 : Math.max(nodes.some((n) => n.kind === 'end') ? 148 : 126, ...nodes.map((n) => n.halfHeight * 2 + 72))
  const along = [header + 20]
  const across = roles.flatMap((_, i) => [i * pitch + 12, (i + 0.5) * pitch, (i + 1) * pitch - 12])
  let length = header + 48
  for (const column of ranks(nodes, edges)) {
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
  return { width, height, pitch, route }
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
  const header = vertical ? 36 : 78
  const { width, height, pitch, route } =
    (roles.length === 1 && singleLaneFork(nodes, graph.edges, vertical, header, point)) ||
    gridLayout(nodes, graph.edges, roles, vertical, header, point)
  const items = graph.edges.map((wire) => {
    const d = route(wire)
    const run = straightRuns(d)[0]
    return { ...wire, d, preferred: [run.start.x, run.start.y], arrow: 10, width: captionWidth(wire), height: 22 }
  })
  const boxes = nodes.map(({ x, y, halfWidth: w, halfHeight: h }) => [x - w, y - h, x + w, y + h])
  const obstacles = []
  const shaped = new Set(nodes.flatMap((node, i) => node.halfWidth === 12 ? [i] : []))
  for (const { kind, label, x, y } of nodes) {
    if (kind === 'end') obstacles.push([x - 74, y + 12, x + 74, y + 20 + taskLines(label).length * 17])
  }
  obstacles.push([0, 0, vertical ? width : header, vertical ? header : height])
  const edges = routeWires(items, boxes, { width, height, obstacles, shaped, nodeKeys: nodes.map((node) => node.key) })
  const positions = positionWireLabels(edges, [...boxes, ...obstacles, ...continuationBoxes(edges)], width, height)
  for (const edge of edges) {
    if (!edge.label) continue
    const { label, leader } = positions.get(edge.key)
    edge.caption = label
    edge.leader = leader
  }
  return { roles, nodes, edges, width, height, pitch, vertical }
}
