import { specialistWireKind } from '../../common/components/diagram/diagramConnections.mjs'
import { FULL_ARCHITECTURE_READING } from './devSystemArchitecture.mjs'

// 专业图保留自己的读法，线型、计数和多选由共享画布处理。
const definitions = {
  system: {
    lines: { main: FULL_ARCHITECTURE_READING.relation, reference: FULL_ARCHITECTURE_READING.reference, condition: '按条件调用' },
    nodes: { source: '入口与职责', quality: '研发与交付', inventory: '数据存储' },
  },
  entities: {
    lines: { main: 'Ent 字典关联', reference: '逻辑来源与派生' },
  },
  lineage: {
    lines: { main: '数据形成与读写', reference: '引用、依赖与门禁', correction: '过账后纠正' },
    nodes: { source: '单据与主数据', quality: '流程与任务', inventory: '领域对象', finance: '派生读回' },
  },
  sequence: {
    lines: { main: '调用消息', reference: '返回消息' },
    nodes: { lane: '参与者与生命线' },
  },
}

export function withIntegrationLegend(diagram) {
  const type = diagram.kind === 'system' ? 'system' : diagram.key
  const { lines, nodes: names } = definitions[type]
  const symbols = {}
  const nodes = (diagram.lanes || diagram.nodes).map(({ key, label, shape, tone = 'lane', domain, domainTitle }, i) => {
    const name = domain ? domainTitle : (diagram.nodeNames || names)?.[tone]
    if (!name) throw new Error(`专业图缺少节点符号 ${tone}`)
    const symbol = shape || type
    const id = `${symbol}-${domain || tone}`
    symbols[id] = { name, shape: symbol, tone }
    return { key: key ?? String(i), label, symbol: id }
  })
  const edges = (diagram.messages || diagram.relations).map((item) => {
    const { key, from, to, label, fullLabel } = item
    const line = specialistWireKind(item)
    return { key, from: String(from), to: String(to), label: fullLabel || label, kind: line }
  })
  const labels = Object.fromEntries(edges.map(({ kind }) => [kind, lines[kind]]))
  return { ...diagram, legend: { nodes, edges, labels, symbolTypes: symbols, scope: diagram.key } }
}

// 只解释图上实际写出的字段标记。完整字典里的隐藏字段不能产生图例。
export function integrationMarks(diagram, continuation) {
  const marks = []
  if (diagram.key === 'entities') {
    const fields = diagram.nodes.flatMap((node) => node.visibleFields)
    if (fields.some((field) => field.primary)) marks.push(['PK', '主键'])
    if (fields.some((field) => field.foreign && !field.primary)) marks.push(['FK', 'Ent 关联字段'])
    if (fields.some((field) => field.nullable)) marks.push(['?', '可空字段'])
    if (diagram.relations.some((edge) => !edge.dashed)) {
      marks.push(['基数', '来源端 : 目标端'])
      const values = new Set(diagram.relations.filter((edge) => !edge.dashed).flatMap(({ label }) => label.split(' : ')))
      for (const [value, name] of [['1', '恰好一个'], ['0..1', '零个或一个'], ['0..N', '零个或多个']]) {
        if (values.has(value)) marks.push([value, name])
      }
    }
  }
  if (diagram.activation) marks.push(['事务', '事务处理区间', 'transaction'])
  if (diagram.outcomes?.length) marks.push(['结果', '分支条件与办理结果', 'outcome'])
  if (continuation) marks.push(['接续', '同号圆圈接续同一条线', 'continuation'])
  return marks
}
