// Work in columns and rows until all branches have reserved their space.
// The same-domain continuation stays on the main row. A cross-lane branch
// can leave from the bottom of its source instead of using the next column.
export function arrangeLaneRuns(graph, ordered, domain, stride, rowHeight, laneStride) {
  const entries = new Map(ordered.map(([id, point]) => [id, {
    id, rank: point.x, domain: domain(id), before: [], after: [], column: 0, row: 0,
  }]))
  const lanes = new Map()
  for (const item of entries.values()) {
    if (!lanes.has(item.domain)) lanes.set(item.domain, [])
    lanes.get(item.domain).push(item)
  }
  for (const edge of graph.edges) {
    const from = entries.get(edge.from)
    const to = entries.get(edge.to)
    if (from.rank >= to.rank) continue
    from.after.push({ ...edge, next: to })
    to.before.push({ ...edge, previous: from })
  }
  const local = (item) => item.after.filter(({ next }) => next.domain === item.domain)
  const isolated = (item) => !item.before.length && !item.after.length
  // Keep disconnected sequences together, including each one's branches.
  const roots = [...entries.values()].filter((item) => !item.before.length && !isolated(item))
  const assign = (node, root) => {
    if (node.root) return
    node.root = root
    for (const { next } of node.after) assign(next, root)
    for (const { previous } of node.before) assign(previous, root)
  }
  for (const root of roots) assign(root, root)
  const laneOrder = [...lanes.keys()]
  const reserved = new Map()
  for (const item of entries.values()) {
    const direct = local(item)
    if (!direct.length) continue
    for (const { next } of item.after) {
      if (next.domain === item.domain || next.before.length > 1) continue
      // Leave the first column clear down to an independent side branch.
      if (!item.before.length && next.after.every(({ next: end }) => !end.after.length && end.domain === next.domain)) {
        const start = laneOrder.indexOf(item.domain)
        const end = laneOrder.indexOf(next.domain)
        for (const key of laneOrder.slice(start + 1, end)) reserved.set(key, 1)
      }
      const handback = next.after.find(({ next: target }) => direct.some((edge) => edge.next === target))
      if (handback) next.detour = item
    }
  }

  for (const item of entries.values()) {
    const lane = lanes.get(item.domain)
    const inputs = item.before.filter(({ previous }) => !previous.detour)
    const parent = inputs.find(({ previous }) => previous.domain === item.domain)
    item.column = Math.max(reserved.get(item.domain) || 0, ...inputs.map(({ previous }) => {
      const side = previous.domain !== item.domain && (local(previous).length > 0 || previous.before.length > 1)
      return previous.column + (side ? 0 : 1)
    }))
    if (item.detour) {
      item.column = item.detour.column + 0.5
      item.row = -1
    } else if (parent) {
      item.row = parent.previous.row
      if (parent.kind === 'exception' && local(parent.previous).some(({ kind }) => kind === 'known')) {
        item.column = parent.previous.column
        item.row++
      }
    }
    while (lane.some((other) => other.placed && other.root === item.root &&
      other.row === item.row && Math.abs(other.column - item.column) < 1)) {
      item.row++
    }
    item.placed = true
  }

  // A side approval can leave its lane and come back to a document that
  // supplies a parallel process. Keep the two legs beyond that process,
  // with the prerequisite above the merge and the return on its own row.
  for (const merge of entries.values()) {
    const rule = merge.before.find((edge) => edge.dependency)?.previous
    const main = merge.before.find((edge) => !edge.dependency)?.previous
    if (!rule || !main || main.domain !== merge.domain || rule.domain !== merge.domain) continue
    const source = rule.before.find((edge) => edge.dependency)?.previous
    const reviewer = source?.before[0]?.previous
    const sender = reviewer?.before[0]?.previous
    if (!sender || sender.domain !== source.domain || reviewer.domain === source.domain) continue
    const col = main.column + 1
    merge.column = col
    merge.row = main.row
    rule.column = col + 0.5
    rule.row = main.row - 1
    source.column = col + 1
    source.row = sender.row + 1
    sender.column = reviewer.column = col + 2.25
    for (const { next } of source.after) {
      if (next === rule) continue
      next.column = source.column + 0.25
      for (const { next: child } of local(next)) child.column = next.column + 1
    }
  }
  const positions = new Map()
  let y = 48
  // Keep a direct path above its optional handoff, so the return does not
  // have to cross another lane on its way back to the main row.
  const origins = new Set()
  for (const { detour } of entries.values()) {
    if (!detour) continue
    const incoming = lanes.get(detour.domain).some((item) =>
      item.before.some(({ previous }) => previous.domain !== item.domain && !previous.detour))
    if (!incoming) origins.add(detour.domain)
  }
  const orderedLanes = [...lanes.values()].sort((a, b) => Number(origins.has(b[0].domain)) - Number(origins.has(a[0].domain)))
  for (const lane of orderedLanes) {
    const groups = [...new Set(lane.map((item) => item.root))]
    const rows = groups.flatMap((group) => {
      const members = lane.filter((item) => item.root === group)
      return [...new Set(members.map((item) => item.row))].sort((a, b) => a - b)
        .map((row) => members.filter((item) => item.row === row))
    })
    rows.sort((a, b) => Number(Boolean(b[0].detour)) - Number(Boolean(a[0].detour)))
    for (const item of lane) {
      const terminal = !item.after.length && item.before.length === 1 && item.before[0].kind === 'exception'
      const x = 32 + Math.round(item.column * stride) - (terminal && item.column >= 1 && item.row === item.before[0].previous.row ? 16 : 0)
      const top = y + rows.findIndex((row) => row.includes(item)) * rowHeight
      if ([...positions.values()].some((other) => other.y === top && Math.abs(other.x - x) < 192)) return null
      positions.set(item.id, { x, y: top })
    }
    y += (rows.length - 1) * rowHeight + laneStride
  }
  return positions
}
