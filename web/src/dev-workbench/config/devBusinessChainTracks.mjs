// Coordinates are in the unrotated graph. A channel belongs to a single wire,
// including the turn and the arrow approach, in either reading direction.
const clearance = 16
const track = 20
const bendCost = 42
// Allow a short pass around a neighboring card, never a trip around the section.
const maxDetour = 320

const bounds = (a, b) => ({
  left: Math.min(a.x, b.x),
right: Math.max(a.x, b.x),
  top: Math.min(a.y, b.y),
bottom: Math.max(a.y, b.y),
})

const near = (a, b, gap) =>
  a.left < b.right + gap && a.right > b.left - gap &&
  a.top < b.bottom + gap && a.bottom > b.top - gap

const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

function ports(node, width, height) {
  const result = []
  for (const offset of [0, -24, 24, -48, 48, -72, 72]) {
    for (const sign of [1, -1]) {
      if (Math.abs(offset) <= height / 2 - 12) {
        result.push({ x: node.x + (sign > 0 ? width : 0), y: node.y + height / 2 + offset, dx: sign, dy: 0, offset })
      }
      if (Math.abs(offset) <= width / 2 - 12) {
        result.push({ x: node.x + width / 2 + offset, y: node.y + (sign > 0 ? height : 0), dx: 0, dy: sign, offset })
      }
    }
  }
  return result
}

const extend = (port, length) => ({ x: port.x + port.dx * length, y: port.y + port.dy * length })
const faces = (port, point) => (point.x - port.x) * port.dx + (point.y - port.y) * port.dy

function findTrack(from, to, space, preferred, reciprocal) {
  let best
  const consider = (start, end, turns, penalty = 0) => {
    const points = [start, ...turns, end]
    const first = faces(start, points[1])
    const last = faces(end, points.at(-2))
    if (first < clearance || last < clearance) return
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
      if (space.taken.some((other) => near(box, other, clearance))) return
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
    if (high - low < 32) continue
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
    return !space.taken.some((box) => near(lead, box, clearance))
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
function connector(card, target, space) {
  const choices = card.ports.toSorted((a, b) => distance(a, target) - distance(b, target))
  for (const port of choices) {
    const tip = extend(port, port.dx ? space.horizontalLead : 24)
    const box = bounds(port, tip)
    const badge = { left: tip.x - space.radius, right: tip.x + space.radius, top: tip.y - 11, bottom: tip.y + 11 }
    if (space.cards.some((other) => other !== card && (near(box, other, 6) || near(badge, other, 3)))) continue
    if (space.taken.some((other) => near(box, other, 10) || near(badge, other, 4))) continue
    space.taken.push(box, badge)
    return [port, tip]
  }
}

export function planBusinessChainTracks(nodes, edges, size, preferred, overview = false) {
  const { width, height } = size
  const cards = nodes.map((node) => ({
    left: node.x,
top: node.y,
right: node.x + width,
bottom: node.y + height,
    x: node.x + width / 2,
y: node.y + height / 2,
id: node.id,
    ports: ports(node, width, height),
  }))
  const byId = new Map(cards.map((card) => [card.id, card]))
  const outgoing = new Map(cards.map((card) => [card.id, new Set()]))
  for (const edge of edges) outgoing.get(edge.from).add(edge.to)
  const order = edges.map((edge) => {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    const aligned = from.x === to.x || from.y === to.y
    const span = distance(from, to)
    const reciprocal = outgoing.get(edge.to).has(edge.from)
    const priority = span + (aligned ? 0 : 48) + (edge.loopDirection === 'return' ? 90 : 0) - (reciprocal && aligned ? 48 : 0)
    return { edge, from, to, priority, aligned, reciprocal, horizontal: from.y === to.y && span <= width * 2 }
  }).sort((a, b) => a.priority - b.priority)
  const tracks = {
    x: new Set(cards.flatMap((card) => [card.left - track, card.right + track])),
    y: new Set(cards.flatMap((card) => [card.top - track, card.bottom + track])),
  }
  // Vertical reading halves horizontal distances. Leave two radii there
  // so the tip cannot cover the number after rotation.
  const space = { cards, tracks, horizontalLead: overview ? 24 : 44, radius: overview ? 11 : 22 }
  let plan = planOrder(order, space, preferred)
  // A short perpendicular branch may block a long straight mainline. Try
  // reserving the mainline first, keeping the more connected compact result.
  for (const priority of ['horizontal', 'aligned']) {
    if (plan && !plan.continuations.size) break
    const first = order.toSorted((a, b) => Number(b[priority]) - Number(a[priority]))
    const alternate = planOrder(first, space, preferred)
    if (!alternate) continue
    if (!plan || alternate.continuations.size < plan.continuations.size ||
      (alternate.continuations.size === plan.continuations.size && alternate.cost < plan.cost)) plan = alternate
  }
  // Overlapping cards in an edited graph can close every port. Use the
  // existing continuous routes for that graph, without mixing incompatible reservations.
  return plan || { routes: preferred, continuations: new Set() }
}

function planOrder(order, space, preferred) {
  const reserved = new Set()
  // If the last remaining port was used up by an earlier turn, reserve
  // that port before routing the other edges. Retry only this component.
  for (;;) {
    const plan = routeTracks(order, { ...space, taken: [] }, preferred, reserved)
    if (!plan?.blocked) return plan
    reserved.add(plan.blocked)
  }
}

function routeTracks(order, space, preferred, reserved) {
  const routes = new Map()
  const pending = []
  const continuations = new Set()
  let cost = 0
  const connect = ({ edge, from, to }) => {
    const count = space.taken.length
    const start = connector(from, to, space)
    const end = connector(to, from, space)
    if (!start || !end) {
      space.taken.length = count
      return false
    }
    routes.set(edge.key, [...start, ...end.reverse()])
    continuations.add(edge.key)
    return true
  }
  for (const item of reserved) {
    if (!connect(item)) return null
  }
  for (const item of order) {
    if (reserved.has(item)) continue
    const { edge, from, to } = item
    const route = findTrack(from, to, space, preferred.get(edge.key), item.reciprocal)
    if (!route) {
      pending.push(item)
      continue
    }
    space.taken.push(...route.runs)
    cost += route.cost
    routes.set(edge.key, route.points)
  }
  for (const item of pending) {
    if (!connect(item)) return { blocked: item }
  }
  return { routes, continuations, cost }
}
