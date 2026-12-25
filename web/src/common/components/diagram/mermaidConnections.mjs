import { MERMAID_WIRE_CLASSES } from './diagramConnections.mjs'

const classKinds = new Map(Object.entries(MERMAID_WIRE_CLASSES).map(([kind, name]) => [name, kind]))

// 业务图里的 key 可以与 Mermaid 标识不同，按实际渲染的 id 核对，不能按标签或位置猜测。
export function assertMermaidConnections(diagram, links) {
  const visible = diagram.db.getData().edges.filter((edge) => edge.thickness !== 'invisible')
  const registered = new Map(links.map((edge) => [edge.id, edge]))
  if (registered.size !== links.length || visible.length !== links.length ||
    visible.some(({ id, start, end }) => {
      const edge = registered.get(id)
      return !edge || edge.from !== start || edge.to !== end
    })) throw new Error('图例与 Mermaid 可见连线或端点不一致')
}

// Mermaid 的解析结果保留连线身份、并行边和折叠分组。普通箭头只描述方向。
export function mermaidConnections({ db, type }, scope) {
  const { nodes, edges } = db.getData()
  const visible = edges.filter((edge) => edge.thickness !== 'invisible')
  if (!visible.length) return undefined
  const state = type === 'stateDiagram'
  const declared = new Map(state ? [] : db.getEdges().map((edge) => [
    edge.id, edge.classes?.map((name) => classKinds.get(name)).find(Boolean),
  ]))
  const endpoints = nodes.map(({ id, domId, label, shape }) => ({
    key: id,
    id,
    domId,
    label: shape === 'stateStart' ? '起点' : shape === 'stateEnd' ? '终点' : plainLabel(label) || id,
  }))
  const names = new Map(endpoints.map(({ key, label }) => [key, label]))
  return {
    scope,
    rememberWidth: false,
    notation: state ? 'state' : undefined,
    labels: { main: state ? '状态转换' : '有向连接' },
    nodes: endpoints,
    edges: visible.map(({ id, start, end, label, arrowTypeStart, arrowTypeEnd }) => {
      const undirected = arrowTypeStart === 'none' && arrowTypeEnd === 'none'
      const bidirectional = Boolean(arrowTypeStart && arrowTypeStart !== 'none' && arrowTypeEnd !== 'none')
      const text = plainLabel(label)
      const direction = undirected ? '与' : bidirectional ? '双向连接' : '到'
      return {
        key: id,
        id,
        from: start,
        to: end,
        label: text,
        kind: declared.get(id) || (undirected ? 'association' : 'main'),
        bidirectional,
        accessibleLabel: `${names.get(start)} ${direction} ${names.get(end)}${text ? `，${text}` : ''}`,
      }
    }),
  }
}

function plainLabel(value) {
  return String(value ?? '')
    .replace(/<br\s*\/?\s*>/giu, ' ')
    .replace(/<\/?[a-z][^>]*>/giu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}
