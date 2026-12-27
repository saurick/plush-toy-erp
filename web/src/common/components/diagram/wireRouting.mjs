import { connector, findTrack, ports, track } from './diagramTracks.mjs'
import { wireConflicts, wireSegments } from './wireGeometry.mjs'

const bounds = ({ start, end }) => ({
  segment: { start, end },
  left: Math.min(start.x, end.x),
  right: Math.max(start.x, end.x),
  top: Math.min(start.y, end.y),
  bottom: Math.max(start.y, end.y),
})

export function continuationBoxes(items) {
  return items.flatMap(({ continuation }) => (continuation?.ports || []).map(({ x, y }) => [x - 11, y - 11, x + 11, y + 11]))
}

// 优先保留原图的短线和主线。每次移出冲突最多的一条，剩下的通道不再移动。
function disputedPaths(paths, items) {
  let hits = wireConflicts(paths)
  const pending = []
  while (hits.length) {
    const counts = new Map()
    for (const { a, b } of hits) {
      for (const { index } of [a, b]) counts.set(index, (counts.get(index) || 0) + 1)
    }
    const score = (i) => (items[i].priority || 0) + (paths[i].at(-1)?.to || 0) / 1000
    const index = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || score(b) - score(a))[0]
    pending.push(index)
    hits = hits.filter(({ a, b }) => a.index !== index && b.index !== index)
  }
  return pending.reverse()
}

// 只有缺少节点身份的外部 SVG 才按几何接点匹配。重叠卡片不能靠数组顺序决定去向。
function terminal(cards, { x, y }) {
  let closest
  let gap = Infinity
  for (const card of cards) {
    const offset = Math.max(card.left - x, x - card.right, card.top - y, y - card.bottom)
    if (offset <= 0 && gap <= 0) return null
    if (offset < gap) {
      closest = card
      gap = offset
    }
  }
  return gap < 12 ? closest : null
}

function pathData(points, pair, [sx, sy, tx, ty] = [1, 1, 0, 0]) {
  return points.map(({ x, y }, i) =>
    `${!i || (pair && i === 2) ? 'M' : 'L'} ${(x - tx) / sx} ${(y - ty) / sy}`).join(' ')
}

// 按几何坐标修正实际路径。没有短通道时使用两端各自占位的同号接续，绝不在交点挖空。
export function routeWires(items, boxes, { width, height, obstacles = [], shaped = new Set(), outlines = [], nodeKeys = [] } = {}) {
  const paths = items.map(({ d, transform }) => wireSegments(d, transform))
  const pending = disputedPaths(paths, items)
  if (!pending.length) return items
  const cards = boxes.map(([left, top, right, bottom], i) => {
    const candidates = ports({ x: left, y: top }, right - left, bottom - top)
    const outline = outlines[i]
    if (!shaped.has(i) || outline) {
      for (const port of candidates.slice()) {
        if (port.offset) continue
        const axis = port.dx ? 'y' : 'x'
        const room = (port.dx ? bottom - top : right - left) / 2 - 9
        if (room < 8) continue
        for (const sign of [-1, 1]) candidates.push({ ...port, [axis]: port[axis] + sign * room, offset: sign * room })
      }
    }
    if (outline) {
      for (const port of candidates) {
        const axis = port.dx ? 'x' : 'y'
        const track = port.dx ? port.y : port.x
        const middle = port.dx ? (left + right) / 2 : (top + bottom) / 2
        const at = outline(!port.dx, track, middle, port[axis] + (port.dx || port.dy) * 4)
        if (at !== null) port[axis] = at
        else port.invalid = true
      }
    }
    return {
      left,
      top,
      right,
      bottom,
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      shaped: shaped.has(i),
      ports: candidates.filter((p) => !p.invalid && (outline || !shaped.has(i) || !p.offset)),
    }
  })
  const inside = (p, radius = 0) => !width || (p.x >= radius && p.x <= width - radius && p.y >= radius && p.y <= height - radius)
  const fixed = paths.flatMap((path, i) => pending.includes(i) ? [] : path.map(bounds))
  for (const [left, top, right, bottom] of continuationBoxes(items)) fixed.push({ left, top, right, bottom })
  const space = {
    cards: [...cards, ...obstacles.map(([left, top, right, bottom]) => ({ left, top, right, bottom }))],
    leads: [56, 42, 32, 24],
    radius: 11,
    inside,
    gap: 7,
    tracks: {
      x: new Set(cards.flatMap((c) => [c.left - track, c.right + track])),
      y: new Set(cards.flatMap((c) => [c.top - track, c.bottom + track])),
    },
    taken: fixed,
  }
  const byKey = new Map(nodeKeys.map((key, index) => [key, cards[index]]))
  const endpoint = (key, point) => key == null ? terminal(cards, point) : byKey.get(key)
  const result = items.slice()
  let number = Math.max(0, ...items.map((e) => e.continuation?.number || 0))
  for (const index of pending) {
    const path = paths[index]
    const item = items[index]
    const from = endpoint(item.from, path[0].start)
    const to = endpoint(item.to, path.at(-1).end)
    if (!from || !to) throw new Error('连线端点未接入图中节点')
    const route = from !== to && findTrack(from, to, space)
    let points = route?.points
    let continuation
    if (points) {
      space.taken.push(...route.runs)
    } else {
      const start = connector(from, to, space)
      const end = connector(to, from, space)
      if (!start || !end) throw new Error(`接续标记缺少可用通道 ${item.key || index}`)
      points = [...start, end[1], end[0]]
      continuation = { number: ++number, ports: [start[1], end[1]] }
    }
    // Mermaid 的箭头以中心为参考点，原生画布的终点已经是箭头尖端。
    const inset = (port, gap = 0) => ({ x: port.x + port.dx * gap, y: port.y + port.dy * gap })
    points[0] = inset(points[0], item.startInset)
    points[points.length - 1] = inset(points.at(-1), item.endInset)
    result[index] = { ...item, d: pathData(points, continuation, item.transform), continuation }
  }
  if (wireConflicts(result.map(({ d, transform }) => wireSegments(d, transform))).length) {
    throw new Error('连线通道冲突，请调整节点位置')
  }
  return result
}
