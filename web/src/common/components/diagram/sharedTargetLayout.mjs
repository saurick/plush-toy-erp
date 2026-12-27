// 两条分支指向同一组末端时，让两者从相对的两侧接入。仅调整坐标，保留每个节点和关系的身份。
export function sharedTargetLayout(links, boxes, vertical) {
  const incoming = Map.groupBy(links, (edge) => edge.to)
  const outgoing = Map.groupBy(links, (edge) => edge.from)
  const shared = [...incoming].filter(([key, parents]) => parents.length === 2 && !outgoing.has(key))
  if (shared.length < 2) return
  const parents = shared[0][1].map(({ from }) => from)
  const root = incoming.get(parents[0])?.[0]?.from
  if (!root || parents[0] === parents[1] || parents.some((id) => incoming.get(id)?.length !== 1 ||
    incoming.get(id)[0].from !== root || outgoing.get(id).length !== shared.length ||
    shared.some(([, edges]) => !edges.some(({ from }) => from === id)))) return
  const sources = incoming.get(root) || []
  const leaves = outgoing.get(root).filter(({ to }) => !parents.includes(to))
  const keys = [root, ...parents, ...shared.map(([key]) => key), ...sources.map(({ from }) => from), ...leaves.map(({ to }) => to)]
  if (sources.length > 2 || leaves.length > 2 || new Set(keys).size !== keys.length || keys.length !== boxes.size ||
    keys.some((key) => !boxes.has(key)) || links.length !== sources.length + leaves.length + 2 + shared.length * 2) return

  // 横竖布局只交换两个坐标轴，文字和卡片仍按实际尺寸取占地。
  const size = (id) => boxes.get(id)
  const width = (id) => size(id)[vertical ? 'height' : 'width']
  const height = (id) => size(id)[vertical ? 'width' : 'height']
  const xy = (x, y) => vertical ? { x: y, y: x } : { x, y }
  const nodes = new Map([[root, xy(0, 0)]])
  const routes = new Map()
  const column = Math.max(width(root), ...leaves.map(({ to }) => width(to))) / 2
  const sides = [-1, 1]
  for (const [i, { id, to }] of leaves.entries()) {
    const sign = sides[i]
    const edge = height(root) / 2
    const near = edge + (vertical ? 86 : 62)
    nodes.set(to, xy(0, sign * (near + height(to) / 2)))
    routes.set(id, [xy(0, sign * edge), xy(0, sign * near)])
  }
  for (const [i, { id, from }] of sources.entries()) {
    const x = -column - (vertical ? 86 : 130)
    const y = sources.length === 1 ? 0 : sides[i] * (height(from) / 2 + 18)
    const inlet = Math.sign(y) * Math.min(12, height(root) / 4)
    nodes.set(from, xy(x - width(from) / 2, y))
    routes.set(id, [xy(x, y), ...(y ? [xy(-column - 24, y), xy(-column - 24, inlet)] : []), xy(-width(root) / 2, inlet)])
  }

  const count = shared.length
  const first = column + (vertical ? 82 : 104)
  const span = shared.reduce((sum, [key]) => sum + width(key) + 24, -24)
  const center = first + Math.max(span, ...parents.map(width)) / 2
  const mid = (count - 1) / 2
  const pitch = Math.min(36, ...parents.map((id) => (width(id) - 20) / (count - 1)))
  if (pitch < 10) return
  const offset = Math.max(...shared.map(([key]) => height(key))) / 2 + (vertical ? 94 : 74) + mid * 13
  for (const [i, parent] of parents.entries()) {
    const sign = sides[i]
    const y = sign * (offset + height(parent) / 2)
    const outlet = sign * Math.min(12, height(root) / 4)
    nodes.set(parent, xy(center, y))
    routes.set(incoming.get(parent)[0].id, [
      xy(width(root) / 2, outlet), xy(column + 26, outlet), xy(column + 26, y), xy(center - width(parent) / 2, y),
    ])
  }
  // 外侧先转弯，内侧后转弯。每个接点及末段均独占，条件可直接放在对应末段。
  let cursor = center - span / 2
  for (const [index, [key, edges]] of shared.entries()) {
    const x = cursor + width(key) / 2
    cursor += width(key) + 24
    nodes.set(key, xy(x, 0))
    for (const { from, id } of edges) {
      const sign = sides[parents.indexOf(from)]
      const port = center + (index - mid) * pitch
      const turn = sign * (offset - 18 - 13 * (mid - Math.abs(index - mid)))
      routes.set(id, [xy(port, sign * offset), ...(port === x ? [] : [xy(port, turn), xy(x, turn)]), xy(x, sign * height(key) / 2)])
    }
  }
  return { nodes, routes }
}
