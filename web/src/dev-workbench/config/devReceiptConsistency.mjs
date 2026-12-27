import { registeredRows } from './devModeling.mjs'
import { TASK_HANDLING_ROWS } from './devTaskHandling.mjs'
import { buildFulfillmentSubflow } from './devFulfillmentSubflow.mjs'
import { receiptLaneDiagram } from './devTaskSwimlanes.mjs'

const step = TASK_HANDLING_ROWS.find((row) => row.key === 'material_inbound')?.flows.find((item) => item.stage === 'incoming_quality')
export const receiptFlow = step && buildFulfillmentSubflow(step)

// 只翻译 Go 回归用例的预期。放行计算仍由 ERP 执行，页面不从质检状态推算。
const destinations = new Map([
  ['READY', { focus: 'inbound', owner: '仓库', result: '可入库', available: 'A、B 两行', command: '满足行条件' }],
  ['PENDING', { focus: 'inspect', owner: '品质', result: '暂缓', available: '仅 A 行', command: '暂缓交接' }],
  ['REJECTED', { focus: 'exception', owner: '采购', result: '暂缓', available: '仅 A 行', command: '暂缓交接' }],
])

export function receiptComparison(cases, vectors, simulation, flow = receiptFlow) {
  const byKey = new Map(vectors.map(({ key, gate }) => [key, gate]))
  if (cases.length !== 4 || new Set(cases.map(({ key }) => key)).size !== 4 ||
      byKey.size !== vectors.length || vectors.some(({ key, label, gate }) =>
        !cases.some((item) => item.key === key && item.label === label) || !destinations.has(gate))) {
    return { error: '收货行决策或用例定义不完整、重复或未知，请核对采购入库依据。' }
  }
  const handoff = flow && receiptLaneDiagram(flow, 'inspect', false)
  if (!handoff) {
    return { error: '来料检验缺少接手岗位或交接出口，请核对任务流。' }
  }
  // 先查登记的完整出口，再叠加演示。按完整条件比对，避免“不合格”误命中“合格”。
  for (const edge of handoff.edges.filter((item) => item.from === 'result')) {
    const labels = cases.filter((item) => receiptCaseFocus(item.key) === edge.to).map((item) => item.label)
    const options = edge.label.split('或')
    if (options.length !== labels.length || labels.some((label) => !options.includes(label))) {
      return { error: '岗位图的交接条件与收货行用例不一致，请核对放行和拒收出口。' }
    }
  }
  const before = simulation?.before
  const stale = !before && simulation?.mode === 'drift' && !simulation.fixed
  const gap = !before && simulation?.mode === 'gap' && !simulation.fixed
  const rows = cases.map((item) => {
    const waiver = item.key === 'waiver'
    const gate = before && waiver ? 'PENDING' : byKey.get(item.key)
    const expected = destinations.get(gate)
    const ui = waiver && (stale || before)
      ? { ...item, ...destinations.get('PENDING') }
      : { ...item, focus: receiptCaseFocus(item.key) }
    const diagram = receiptLaneDiagram(flow, ui.focus, false)
    const node = diagram.nodes.find((n) => n.key === ui.focus)
    const role = node && diagram.roles[Math.floor(node.y / diagram.pitch)]
    const missed = !expected || (waiver && gap)
    const differences = []
    if (expected) {
      for (const [field, name] of Object.entries({ result: '放行', owner: '岗位', available: '可确认行', command: '整单交接', focus: '路径' })) {
        if (expected[field] !== ui[field]) differences.push(name)
      }
    }
    if (role !== ui.owner) differences.push('泳道岗位')
    return { ...item, expected, gate, ui, missed, differences, drift: differences.length > 0 }
  })
  const mismatch = rows.find((row) => row.drift)
  const missing = rows.find((row) => row.missed)
  return { rows, mismatch, missing, blocked: Boolean(mismatch || missing), legacy: Boolean(stale || before) }
}

export function receiptCaseFocus(key) {
  return { wait: 'inspect', reject: 'exception', pass: 'inbound', waiver: 'inbound' }[key]
}

export function readReceiptCases(source) {
  const rows = registeredRows(source, '采购收货行回归核对 / Receipt Decision', /^<a id="receipt-case-([a-z]+)"><\/a>([^<]+)$/u, 7, ['pass', 'waiver', 'wait', 'reject'])
  if (new Set(rows.map((row) => row[1])).size !== rows.length) return []
  return rows.map(([key, label, result, owner, requirement, available, command, after], index) =>
    ({ key, label, result, owner, requirement, available, command, after, number: index + 1 }))
}
