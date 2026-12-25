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
  const stems = [`M${point(root.width, trunk)} L${point(cols.at(-1) - widths.at(-1) / 2 - branch, trunk)}`]
  for (const [index, column] of cols.entries()) {
    const x = column - widths[index] / 2 - branch
    const last = rows[Math.floor((cards.length - 1 - index) / cols.length)]
    stems.push(`M${point(x, rows[0])} L${point(x, Math.max(trunk, last))}`)
  }
  drawTrunk(paths.get(model.children[0].id), stems.join(' '))
  cards.forEach((card, i) => {
    const col = i % cols.length
    const x = cols[col] - (widths[col] - card.width) / 2
    const y = rows[Math.floor(i / cols.length)]
    card.move(x, y)
    const path = paths.get(model.children[i].id)
    const joint = x - card.width / 2 - branch
    const target = x - card.width / 2 - arrowSpace(svg, path, 'marker-end')
    path.setAttribute('d', `M${point(joint, y)} L${point(target, y)}`)
  })
  const box = svg.getBBox()
  svg.setAttribute('viewBox', `${box.x - margin} ${box.y - margin} ${box.width + 2 * margin} ${box.height + 2 * margin}`)
}

// 同源分支的公共部分只绘制一次，每条可选关系保留独立的末段和箭头。
function drawTrunk(path, d) {
  const stem = path.ownerDocument.createElementNS(path.namespaceURI, 'path')
  stem.setAttribute('d', d)
  stem.setAttribute('class', 'flowchart-link')
  stem.setAttribute('fill', 'none')
  stem.setAttribute('stroke', getComputedStyle(path).stroke)
  stem.setAttribute('stroke-width', getComputedStyle(path).strokeWidth)
  stem.setAttribute('pointer-events', 'none')
  stem.setAttribute('data-tree-trunk', '')
  path.before(stem)
}

// 目录树按层预留通道。只有单父、无标签的树可以合并主干。
export function layoutTree(svg, links, paths, direction, matrixFor) {
  if (!['LR', 'TB', 'TD'].includes(direction) || links.length !== paths.length ||
    svg.querySelector('g.cluster') || [...svg.querySelectorAll('g.edgeLabel')].some((label) => label.textContent.trim())) return false
  const nodes = [...svg.querySelectorAll('g.node')]
  if (nodes.length !== links.length + 1 || new Set(links.map((link) => link.to)).size !== links.length) return false
  const vertical = direction !== 'LR'
  const boxes = new Map(nodes.map((node) => {
    const { x, y, width, height } = node.getBBox()
    const transform = matrixFor(node)
    const a = new DOMPoint(x, y).matrixTransform(transform)
    const b = new DOMPoint(x + width, y + height).matrixTransform(transform)
    return [node.id.match(/-flowchart-(N\d+)-\d+$/u)?.[1], vertical
      ? { near: a.y, far: b.y, mid: (a.x + b.x) / 2 }
      : { near: a.x, far: b.x, mid: (a.y + b.y) / 2 }]
  }))
  const byId = new Map(paths.map((path) => [path.dataset.id, path]))
  if (boxes.has(undefined) || links.some(({ from, to, id }) =>
    !boxes.has(from) || !boxes.has(to) || !byId.has(id) || boxes.get(from).far >= boxes.get(to).near)) return false
  for (const [parent, children] of Map.groupBy(links, (edge) => edge.from)) {
    const root = boxes.get(parent)
    const targets = children.map(({ to }) => boxes.get(to))
    const edge = Math.min(...targets.map((target) => target.near))
    // 同层可能有比父节点更宽的卡片，主干须在整列之外。
    const right = Math.max(...[...boxes.values()].filter((box) => box.far < edge).map((box) => box.far))
    const lane = (right + edge) / 2
    const levels = [root.mid, ...targets.map((target) => target.mid)]
    for (const { id, to } of children) {
      const path = byId.get(id)
      const inverse = matrixFor(path).inverse()
      const at = (x, y) => {
        const local = (vertical ? new DOMPoint(y, x) : new DOMPoint(x, y)).matrixTransform(inverse)
        return `${local.x} ${local.y}`
      }
      if (id === children[0].id) {
        drawTrunk(path, `M${at(root.far, root.mid)} L${at(lane, root.mid)} M${at(lane, Math.min(...levels))} L${at(lane, Math.max(...levels))}`)
      }
      const target = boxes.get(to)
      path.setAttribute('d', `M${at(lane, target.mid)} L${at(target.near - arrowSpace(svg, path, 'marker-end'), target.mid)}`)
    }
  }
  return true
}
