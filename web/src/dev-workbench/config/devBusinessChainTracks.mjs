import { connector, distance, findTrack, ports, track } from '../../common/components/diagram/diagramTracks.mjs'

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
