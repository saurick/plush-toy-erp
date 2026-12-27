// Coordinates are in the unrotated graph. A channel belongs to a single wire,
// including the turn and the arrow approach, in either reading direction.
const clearance = 16
export const track = 20
const bendCost = 42
// Allow a short pass around a neighboring card, never a trip around the section.
const maxDetour = 320

const bounds = (a, b) => ({
  left: Math.min(a.x, b.x),
  right: Math.max(a.x, b.x),
  top: Math.min(a.y, b.y),
  bottom: Math.max(a.y, b.y),
})

function near(a, b, gap) {
  if (a.left >= b.right + gap || a.right <= b.left - gap || a.top >= b.bottom + gap || a.bottom <= b.top - gap) return false
  if (!b.segment) return true
  // 斜边的外接框内仍有空位，沿法线精确核对通道和笔画的投影。
  const { start, end } = b.segment
  const dx = end.x - start.x
  const dy = end.y - start.y
  const offset = Math.abs(dx * (a.top + a.bottom - 2 * start.y) - dy * (a.left + a.right - 2 * start.x))
  return offset < Math.abs(dx) * (a.bottom - a.top + 2 * gap) + Math.abs(dy) * (a.right - a.left + 2 * gap)
}

export const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

export function ports(node, width, height) {
  const result = []
  for (const offset of [0, -24, 24, -48, 48, -72, 72]) {
    for (const sign of [1, -1]) {
      if (!offset || Math.abs(offset) <= height / 2 - 12) {
        result.push({ x: node.x + (sign > 0 ? width : 0), y: node.y + height / 2 + offset, dx: sign, dy: 0, offset })
      }
      if (!offset || Math.abs(offset) <= width / 2 - 12) {
        result.push({ x: node.x + width / 2 + offset, y: node.y + (sign > 0 ? height : 0), dx: 0, dy: sign, offset })
      }
    }
  }
  return result
}

const extend = (port, length) => ({ x: port.x + port.dx * length, y: port.y + port.dy * length })
const faces = (port, point) => (point.x - port.x) * port.dx + (point.y - port.y) * port.dy

export function findTrack(from, to, space, preferred, reciprocal) {
  let best
  const consider = (start, end, turns, penalty = 0) => {
    const points = [start, ...turns, end]
    const first = faces(start, points[1])
    const last = faces(end, points.at(-2))
    if (first < clearance || last < clearance || (space.inside && !points.every((p) => space.inside(p)))) return
    let span = 0
    for (let i = 1; i < points.length; i++) {
      const length = distance(points[i - 1], points[i])
      if (length < clearance) return
      span += length
    }
    if (span > distance(from, to) + maxDetour) return
    const cost = span + turns.length * bendCost + penalty
    if (best && cost >= best.cost) return
    const runs = []
    for (let i = 1; i < points.length; i++) {
      const box = bounds(points[i - 1], points[i])
      if (space.cards.some((card) => !(card === from && i === 1) && !(card === to && i === points.length - 1) &&
        near(box, card, 8))) return
      if (space.taken.some((other) => near(box, other, space.gap ?? clearance))) return
      if (runs.some((other, index) => index < runs.length - 1 && near(box, other, clearance))) return
      runs.push(box)
    }
    best = { points, runs, cost }
  }

  // Offset facing ports together. Two overlapping projections need no turn.
  for (const axis of ['x', 'y']) {
    const side = axis === 'x' ? 'y' : 'x'
    const sign = Math.sign(to[axis] - from[axis])
    const normal = axis === 'x' ? 'dx' : 'dy'
    const start = from.ports.find((port) => port[normal] === sign && !port.offset)
    const end = to.ports.find((port) => port[normal] === -sign && !port.offset)
    if (!sign || !start || !end) continue
    const low = side === 'x' ? Math.max(from.left, to.left) : Math.max(from.top, to.top)
    const high = side === 'x' ? Math.min(from.right, to.right) : Math.min(from.bottom, to.bottom)
    if (high - low < 32 || from.shaped || to.shaped) continue
    // Opposite arrows share the same corridor. Reserve ports on both sides
    // of the centre so neither arrow can be mistaken for a straight through-line.
    const middle = Math.round((low + high) / 2)
    const centers = reciprocal && high - low >= 76
      ? [middle - 24, middle + 24, middle]
      : [middle, low + 16, high - 16]
    for (const center of centers) {
      consider({ ...start, [side]: center }, { ...end, [side]: center }, [])
    }
    if (best) return best
  }
  const available = (card) => card.ports.filter((port) => {
    const lead = bounds(port, extend(port, clearance))
    return !space.taken.some((box) => near(lead, box, space.gap ?? clearance))
  })
  const starts = available(from)
  const ends = available(to)
  for (const start of starts) {
    for (const end of ends) {
      const penalty = (Math.abs(start.offset) + Math.abs(end.offset)) / 2
      if (best && distance(start, end) + penalty >= best.cost) continue
      if (Boolean(start.dx) !== Boolean(end.dx)) {
        const turn = start.dx ? { x: end.x, y: start.y } : { x: start.x, y: end.y }
        consider(start, end, [turn], penalty)
        continue
      }
      const axis = start.dx ? 'x' : 'y'
      const side = start.dx ? 'y' : 'x'
      if (start[side] === end[side]) {
        consider(start, end, [], penalty)
        continue
      }
      if (best && distance(start, end) + penalty + 2 * bendCost >= best.cost) continue
      const sign = start.dx || start.dy
      const other = end.dx || end.dy
      const channels = sign === other
        ? [Math.max(sign * start[axis], sign * end[axis]) * sign + sign * track]
        : [(start[axis] + end[axis]) / 2, start[axis] + sign * track, end[axis] + other * track]
      for (const value of channels) {
        const a = { x: start.x, y: start.y, [axis]: value }
        const b = { x: end.x, y: end.y, [axis]: value }
        consider(start, end, [a, b], penalty)
      }
    }
  }
  if (preferred?.length > 2) {
    const outward = (a, b) => ({ ...a, dx: Math.sign(b.x - a.x), dy: Math.sign(b.y - a.y) })
    consider(outward(preferred[0], preferred[1]), outward(preferred.at(-1), preferred.at(-2)), preferred.slice(1, -1))
  }
  if (!best) {
    // A blocked inner corridor can still be reached from an outer card face.
    for (const start of starts) {
      for (const end of ends) {
        if (start.offset || end.offset) continue
        for (const out of [20, 40, 64, 96]) {
          for (const into of [20, 40, 64, 96]) {
            const a = extend(start, out)
            const b = extend(end, into)
            if (Boolean(start.dx) !== Boolean(end.dx)) {
              const turn = start.dx ? { x: a.x, y: b.y } : { x: b.x, y: a.y }
              consider(start, end, [a, turn, b])
            } else {
              const side = start.dx ? 'y' : 'x'
              for (const channel of space.tracks[side]) {
                consider(start, end, [a, { ...a, [side]: channel }, { ...b, [side]: channel }, b])
              }
            }
          }
        }
      }
    }
  }
  return best
}

// A paired connector keeps the direction and selection of one relationship
// when no free short track remains. Reserve both ends before placing labels.
export function connector(card, target, space) {
  const choices = card.ports.toSorted((a, b) => distance(a, target) - distance(b, target))
  for (const port of choices) {
    // 菱形和圆角的接点可能在外接框内部。先越过外框，再留出标记和条件的空间。
    const inset = Math.max(0, port.dx < 0 ? port.x - card.left : port.dx > 0 ? card.right - port.x :
      port.dy < 0 ? port.y - card.top : card.bottom - port.y)
    for (const length of space.leads ?? [port.dx ? space.horizontalLead : 24]) {
      const tip = extend(port, length + inset)
      if (space.inside && !space.inside(tip, space.radius)) continue
      const box = bounds(port, tip)
      const badge = { left: tip.x - space.radius, right: tip.x + space.radius, top: tip.y - 11, bottom: tip.y + 11 }
      if (space.cards.some((other) => other !== card && (near(box, other, 6) || near(badge, other, 3)))) continue
      if (space.taken.some((other) => near(box, other, space.gap ?? 10) || near(badge, other, 4))) continue
      space.taken.push(box, badge)
      return [port, tip]
    }
  }
}
