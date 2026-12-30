import { diagramCenterOffset } from '../../../common/components/diagram/diagramBounds.mjs'
import { alignedTrack } from '../../../common/components/diagram/diagramRouting.mjs'

const wireClearance = 2
const labelGap = 4
export const SCENE_ROUTE_ARROW_SIZE = 8

const pad = ({ left, top, right, bottom }, gap) => ({
  left: left - gap, top: top - gap, right: right + gap, bottom: bottom + gap,
})

function segmentBounds([x1, y1], [x2, y2]) {
  return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) }
}

function sceneWire(from, to, kind, points) {
  const [x, y] = points[0]
  const segments = points.slice(1).map((end, index) => [points[index], end])
  const d = segments.map(([[startX], [endX, endY]]) => startX === endX ? `V${endY}` : `H${endX}`).join('')
  return { from, to, kind, segments, d: `M${x} ${y}${d}` }
}

function wireObstacles({ segments }) {
  const [[startX, startY], [x, y]] = segments.at(-1)
  // A marker is wider than the stroke near the receiving card.
  const size = SCENE_ROUTE_ARROW_SIZE
  const base = [x - Math.sign(x - startX) * size, y - Math.sign(y - startY) * size]
  return [
    ...segments.map(([start, end]) => pad(segmentBounds(start, end), wireClearance)),
    pad(segmentBounds(base, [x, y]), size / 2),
  ]
}

function freeSlots({ low, high, preferred, blocked }) {
  return [
    Math.max(low, Math.min(preferred, high)),
    ...blocked.flatMap(([start, end]) => [start, end]),
  ].filter((position) => position >= low && position <= high &&
    blocked.every(([start, end]) => position <= start || position >= end))
    .sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred))
}

function placeLabel(segment, bounds, before, extent, obstacles) {
  const text = { x: bounds.x - 7, y: bounds.y - 5, width: bounds.width + 14, height: bounds.height + 10 }
  const [start, end] = segment
  const horizontal = start[1] === end[1]
  const along = horizontal ? 0 : 1
  const across = horizontal ? 1 : 0
  const [size, depth] = horizontal ? [text.width, text.height] : [text.height, text.width]
  const [maxAlong, maxAcross] = horizontal ? [extent.width, extent.height] : [extent.height, extent.width]
  const low = Math.min(start[along], end[along])
  const high = Math.max(start[along], end[along])
  const line = start[across]
  const preferred = (low + high - size) / 2
  const bands = obstacles.map((box) => horizontal
    ? [box.left, box.right, box.top, box.bottom]
    : [box.top, box.bottom, box.left, box.right])
  const blockedIn = (near, far) => bands.filter(([, , start, end]) => start < far && end > near)
    .map(([start, end]) => [start, end])
  const point = (position, offset) => horizontal ? [position, offset] : [offset, position]
  const side = before ? -1 : 1
  // Stay beside the assigned run first. A second row on either side lets
  // two branches converging on one node keep their own labels and leaders.
  const choices = []
  for (const direction of [side, -side]) {
    const distances = new Set([labelGap, depth + 2 * labelGap])
    // A tall adjacent card may occupy both regular rows. Use the closest
    // free band above/below it, preserving the leader's centre.
    for (const [left, right, near, far] of bands) {
      if (left > high + size / 2 || right < low - size / 2) continue
      const distance = direction * ((direction < 0 ? near : far) - line) + labelGap
      if (distance > labelGap && distance <= depth * 2 + 3 * labelGap) distances.add(distance)
    }
    for (const distance of distances) {
      const edge = line + direction * distance
      const near = direction < 0 ? edge - depth : edge
      const far = near + depth
      if (near < 1 || far > maxAcross - 1) continue
      // Solve for the label centre and leader together. Shifting only the
      // leader can point at a neighbouring return when both enter one card.
      const stemEnd = line + direction * wireClearance
      const slots = freeSlots({
        low: Math.max(1 + size / 2, low + wireClearance),
        high: Math.min(maxAlong - size / 2 - 1, high - wireClearance),
        preferred: preferred + size / 2,
        blocked: [
          ...blockedIn(near, far).map(([a, b]) => [a - size / 2, b + size / 2]),
          ...blockedIn(Math.min(edge, stemEnd), Math.max(edge, stemEnd)),
        ],
      })
      for (const anchor of slots) {
        const position = anchor - size / 2
        const [left, top] = point(position, near)
        const leader = [point(anchor, line), point(anchor, edge)]
        choices.push({
          score: distance + Math.abs(position - preferred),
          box: { left, top, right: left + text.width, bottom: top + text.height },
          frame: text,
          translate: [left - text.x, top - text.y],
          leader,
        })
      }
    }
  }
  return choices.sort((a, b) => a.score - b.score)[0] || null
}

export function scenarioWireLabel({ branch, outcome }) {
  return branch.next ? branch.outcome : outcome?.caption || '单独办理'
}

function transpose(box) {
  return { x: box.y, y: box.x, top: box.left, bottom: box.right, left: box.top, right: box.bottom }
}

export function layoutScenarioRoute(scene, measured, textBoxes, extent, vertical = false) {
  // Route in reading order. Only the coordinates turn, captions stay upright.
  const cards = vertical ? Object.fromEntries(Object.entries(measured).map(([key, box]) => [key, transpose(box)])) : measured
  const wires = scene.routes.slice(1).map(({ key }, index) => {
    const prev = scene.routes[index].key
    const from = cards[prev]
    const to = cards[key]
    const top = Math.max(from.top, to.top) + SCENE_ROUTE_ARROW_SIZE
    const bottom = Math.min(from.bottom, to.bottom) - SCENE_ROUTE_ARROW_SIZE
    const track = alignedTrack(from.y, to.y, top, bottom)
    if (track !== null) return sceneWire(prev, key, 'main', [[from.right, track], [to.left, track]])
    const turn = (from.right + to.left) / 2
    return sceneWire(prev, key, 'main', [[from.right, from.y], [turn, from.y], [turn, to.y], [to.left, to.y]])
  })
  const labels = scene.branches.map(({ key, branch }) => {
    const { at, next, side } = branch
    const parent = cards[at]
    const item = cards[key]
    const dest = cards[next]
    const above = side === 'above'
    const near = above ? 'top' : 'bottom'
    const far = above ? 'bottom' : 'top'
    const loop = at === next
    const start = parent.x - (loop ? 18 : 0)
    const entry = sceneWire(at, key, 'branch', [[start, parent[near]], [start, item[far]]])
    wires.push(entry)
    if (!dest) return { key, segment: entry.segments[0], before: true }

    // Turn in the row gap if the destination has a branch on the same side.
    const shared = !loop && scene.branches.some((other) => other.branch.at === next && other.branch.side === side)
    // Separate arrivals from opposite sides so either return can be selected independently.
    const merge = scene.branches.some((other) => other.key !== key && other.branch.next === next && other.branch.side === side)
    const end = loop ? parent.x + 18 : shared ? dest.right - 14 : dest.x + (merge ? Math.sign(item.x - dest.x) * 16 : 0)
    const center = (item[far] + parent[near]) / 2
    const exit = shared
      ? [[item.x - 22, item[far]], [item.x - 22, center], [end, center], [end, dest[near]]]
      : loop
      ? [[end, item[far]], [end, dest[near]]]
      : [[item.x > dest.x ? item.left : item.right, item.y], [end, item.y], [end, dest[near]]]
    const resume = sceneWire(key, next, 'resume', exit)
    wires.push(resume)
    // Label the incoming leg of a merge, where readers can still identify the source.
    return { key, segment: resume.segments[shared ? 1 : 0], before: above }
  })

  if (vertical) {
    const turn = ([x, y]) => [y, x]
    for (const entry of labels) entry.segment = entry.segment.map(turn)
    wires.forEach(({ from, to, kind, segments }, index) => {
      wires[index] = sceneWire(from, to, kind, [segments[0][0], ...segments.map(([, end]) => end)].map(turn))
    })
  }
  const obstacles = [...Object.values(measured).map((box) => pad(box, 1)), ...wires.flatMap(wireObstacles)]
  const positions = {}
  for (const { key, segment, before } of labels) {
    const text = textBoxes[key]
    if (!text?.width || !text.height) continue
    const position = placeLabel(segment, text, before, extent, obstacles)
    if (!position) continue
    positions[key] = position
    const [start, end] = position.leader
    obstacles.push(pad(position.box, labelGap), pad(segmentBounds(start, end), 1))
  }
  // A callout may occupy only one outer margin. Move cards and wires together.
  const boxes = [...Object.values(measured), ...Object.values(positions).map((entry) => entry.box)]
  const offset = diagramCenterOffset(boxes, extent.width, extent.height)
  return { wires, positions, offset }
}
