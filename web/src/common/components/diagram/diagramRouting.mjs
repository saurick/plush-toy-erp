export const PORT_ALIGNMENT_TOLERANCE = 4

// Compare in drawing coordinates, before zooming. Moving both ports by half
// the discrepancy keeps the original center of the wire and its label.
export function alignedTrack(a, b, min, max) {
  const track = (a + b) / 2
  return Math.abs(a - b) <= PORT_ALIGNMENT_TOLERANCE && track >= min && track <= max ? track : null
}

// The renderers emit absolute move/line commands and quadratic or cubic
// corners. A curve ends a usable straight run, even when its endpoints align.
export function straightRuns(d) {
  const result = []
  let cursor
  let previous
  for (const [, command, args] of d.matchAll(/([a-df-z])([^a-df-z]*)/giu)) {
    const values = args.trim().split(/[\s,]+/u).map(Number)
    const end = command === 'H' ? { x: values[0], y: cursor.y }
      : command === 'V' ? { x: cursor.x, y: values[0] }
        : { x: values.at(-2), y: values.at(-1) }
    if (!Number.isFinite(end.x) || !Number.isFinite(end.y)) break
    const start = cursor
    cursor = end
    if (!start || !['L', 'H', 'V'].includes(command)) {
      previous = null
      continue
    }
    if (start.x === end.x && start.y === end.y) continue
    if (previous && (end.x - start.x) * (start.y - previous.start.y) ===
      (end.y - start.y) * (start.x - previous.start.x) &&
      (end.x - start.x) * (start.x - previous.start.x) + (end.y - start.y) * (start.y - previous.start.y) > 0) {
      previous.end = end
    } else {
      previous = { start, end }
      result.push(previous)
    }
  }
  return result
}

export function visibleRun({ start, end }, startInset, endInset) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy)
  if (length <= startInset + endInset) return null
  const t = (length + startInset - endInset) / (2 * length)
  return {
    x: start.x + dx * t,
    y: start.y + dy * t,
    length: length - startInset - endInset,
    ux: dx / length,
    uy: dy / length,
  }
}

// Native SVG diagrams have fixed cards. Reserve their straight runs first,
// then place captions that need a leader outside the occupied rectangles.
export function positionWireLabels(items, cards, width, height) {
  const obstacles = [...cards]
  const results = new Map()
  const paths = items.map(({ d }) => straightRuns(d))
  const pending = []
  for (const [index, item] of items.entries()) {
    if (!item.width) continue
    const [px, py] = item.preferred
    const legs = paths[index].map((part, i, parts) =>
      visibleRun(part, 0, i === parts.length - 1 ? item.arrow : 0)).filter(Boolean)
    const distance = (point) => Math.hypot(point.x - px, point.y - py)
    legs.sort((a, b) => distance(a) - distance(b))
    const place = (run, dx = 0, dy = 0) => {
      const x = run.x + dx
      const y = run.y + dy
      const l = x - item.width / 2
      const t = y - item.height / 2
      const r = l + item.width
      const b = t + item.height
      if (l < 0 || t < 0 || r > width || b > height) return false
      if (obstacles.some((box) => box[0] < r + 2 && box[2] > l - 2 && box[1] < b + 2 && box[3] > t - 2)) return false
      if (paths.some((path, j) => (index !== j || dx || dy) && path.some(({ start, end }) =>
        Math.min(start.x, end.x) < r && Math.max(start.x, end.x) > l &&
        Math.min(start.y, end.y) < b && Math.max(start.y, end.y) > t))) return false
      const leader = dx || dy ? [run.x, run.y, x - Math.sign(dx) * item.width / 2, y - Math.sign(dy) * item.height / 2] : null
      results.set(item.key, { label: [x, y], labelWidth: item.width, leader })
      obstacles.push([l, t, r, b])
      return true
    }
    if (!legs.some((leg) => leg.length >= Math.abs(leg.ux) * item.width + Math.abs(leg.uy) * item.height + 8 && place(leg))) {
      pending.push({ item, legs, place })
    }
  }
  for (const { item, legs, place } of pending) {
    for (let gap = 6; gap <= Math.max(width, height); gap += 8) {
      const dx = item.width / 2 + gap
      const dy = item.height / 2 + gap
      if (legs.some((leg) => place(leg, 0, -dy) || place(leg, 0, dy) || place(leg, dx, 0) || place(leg, -dx, 0) ||
        place(leg, dx, dy) || place(leg, -dx, dy) || place(leg, dx, -dy) || place(leg, -dx, -dy))) break
    }
  }
  return results
}

// Dagre 给出的折点和两端接点可能分属不同列，斜连或阶梯插值会切进相邻卡片。
// 仅在原路被挡时，沿可见的卡片外角寻找短路径，保留原始接点和未受影响的线。
export function routeAroundCards(start, end, segments, cards) {
  const blocked = (a, b) => cards.some(({ left, right, top, bottom }) => {
    if (Math.max(a.x, b.x) <= left || Math.min(a.x, b.x) >= right ||
      Math.max(a.y, b.y) <= top || Math.min(a.y, b.y) >= bottom) return false
    // 沿线段法向再做一次分离轴检查，排除只经过外接框角落的斜线。
    const dx = b.x - a.x
    const dy = b.y - a.y
    const distance = Math.abs(dx * (top + bottom - 2 * a.y) - dy * (left + right - 2 * a.x))
    return distance < Math.abs(dx) * (bottom - top) + Math.abs(dy) * (right - left)
  })
  if (!segments.some((part) => blocked(part.start, part.end))) return null
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
  const candidates = [end]
  for (const { left, right, top, bottom } of cards) {
    for (const x of [left - 5, right + 5]) {
      for (const y of [top - 5, bottom + 5]) candidates.push({ x, y })
    }
  }
  const open = new Map([[start, 0]])
  const visited = new Set()
  const previous = new Map()
  while (open.size) {
    let current
    let best = Infinity
    for (const [point, cost] of open) {
      const score = cost + distance(point, end)
      if (score < best) {
        current = point
        best = score
      }
    }
    if (current === end) {
      const route = []
      for (let p = end; p; p = previous.get(p)) route.push(p)
      return route.reverse()
    }
    for (const next of candidates) {
      if (visited.has(next) || next === current) continue
      const cost = open.get(current) + distance(current, next) + (next === end ? 0 : 8)
      if (cost >= (open.get(next) ?? Infinity) || blocked(current, next)) continue
      open.set(next, cost)
      previous.set(next, current)
    }
    open.delete(current)
    visited.add(current)
  }
  return null
}
