import { arrowSpace } from './mermaidFlowRouting.mjs'

const margin = 30
const branch = 24
const rowGap = 32

// Compare the measured cards at their final scale. Keep the largest readable
// layout, preferring the wider one when multiple arrangements fit at 100%.
export function fanOutGrid(root, cards, width, height) {
  let best
  for (let columns = 1; columns <= Math.ceil(cards.length / 2); columns++) {
    const widths = Array(columns).fill(0)
    const heights = Array(Math.ceil(cards.length / columns)).fill(0)
    cards.forEach((card, i) => {
      const col = i % columns
      const row = Math.floor(i / columns)
      widths[col] = Math.max(widths[col], card.width)
      heights[row] = Math.max(heights[row], card.height)
    })
    const totalWidth = root.width + widths.reduce((sum, w) => sum + w + 2 * branch, 2 * margin)
    const totalHeight = Math.max(root.height, heights.reduce((sum, h) => sum + h + rowGap, -rowGap)) + 2 * margin
    const scale = Math.min(1, width / totalWidth, height / totalHeight)
    if (!best || scale >= best.scale) best = { widths, heights, scale }
  }
  return best
}

// Distribute siblings on a shared trunk. The trunk runs in the gap between
// rows so a line can never appear to come from another sibling.
export function layoutFanOut(svg, model, vertical, viewport) {
  const nodes = new Map([...svg.querySelectorAll('g.node')].map((node) => [
    node.id.match(/-flowchart-(N\d+)-\d+$/u)?.[1], node,
  ]))
  const paths = new Map([...svg.querySelectorAll('g.edgePaths path[data-edge]')].map((p) => [p.dataset.id, p]))
  const measure = (key) => {
    const node = nodes.get(key)
    const box = node.getBBox()
    const width = vertical ? box.height : box.width
    const height = vertical ? box.width : box.height
    const move = (along, across) => {
      const x = (vertical ? across : along) - box.x - box.width / 2
      const y = (vertical ? along : across) - box.y - box.height / 2
      node.setAttribute('transform', `translate(${x} ${y})`)
    }
    return { width, height, move }
  }
  const root = measure(model.root)
  const cards = model.children.map(({ node }) => measure(node))
  const { widths, heights } = fanOutGrid(
    root,
    cards,
    vertical ? viewport.height : viewport.width,
    vertical ? viewport.width : viewport.height,
  )
  const centers = (sizes, gap, start) => {
    let at = start
    return sizes.map((size) => {
      const center = at + size / 2
      at += size + gap
      return center
    })
  }
  const cols = centers(widths, 2 * branch, root.width + 2 * branch)
  const rows = centers(heights, rowGap, 0)
  const mid = Math.floor(rows.length / 2)
  const trunk = cols.length === 1 && rows.length % 2 ? rows[mid] : rows[mid] - (heights[mid] + rowGap) / 2
  root.move(root.width / 2, trunk)
  const point = (x, y) => vertical ? `${y} ${x}` : `${x} ${y}`
  cards.forEach((card, i) => {
    const col = i % cols.length
    const x = cols[col] - (widths[col] - card.width) / 2
    const y = rows[Math.floor(i / cols.length)]
    card.move(x, y)
    const path = paths.get(model.children[i].id)
    const joint = x - card.width / 2 - branch
    const target = x - card.width / 2 - arrowSpace(svg, path, 'marker-end')
    const turn = y === trunk ? '' : ` L${point(joint, trunk)} L${point(joint, y)}`
    path.setAttribute('d', `M${point(root.width, trunk)}${turn} L${point(target, y)}`)
  })
  const box = svg.getBBox()
  svg.setAttribute('viewBox', `${box.x - margin} ${box.y - margin} ${box.width + 2 * margin} ${box.height + 2 * margin}`)
}
