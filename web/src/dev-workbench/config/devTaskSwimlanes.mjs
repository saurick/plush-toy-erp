import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'
import { approvalGraph, bpmnGraph } from './devBpmn.mjs'
import { layoutBpmn } from './devBpmnLayout.mjs'

// 先沿办理方向定位，再按泳道定位。换向时只交换坐标轴，文字、任务和箭头保持正向。
function pool(roles, length, pitch, vertical) {
  const point = (along, across) => vertical ? [across, along] : [along, across]
  const [width, height] = point(length, pitch * roles.length)
  const nodes = []
  const edges = []
  function node(key, label, kind, along, across, active = true) {
    const [x, y] = point(along, across)
    nodes.push({ key, label, kind, x, y, active })
  }
  function connect(from, to, points, tone, label, caption) {
    const key = `${from}>${to}`
    const d = points.map(([a, b], i) => `${i ? 'L' : 'M'}${point(a, b).join(' ')}`).join(' ')
    // 条件、退回等出口都使用 BPMN 顺序流。路径配色只标明本次选择。
    edges.push({
      key,
      from,
      to,
      d,
      kind: 'main',
      tone,
      label,
      caption,
      accessibleLabel: [nodes.find((n) => n.key === from).label, label, nodes.find((n) => n.key === to).label].filter(Boolean).join(' → '),
    })
  }
  const diagram = { roles, width, height, vertical, pitch, nodes, edges }
  return { node, connect, diagram }
}

function materialDiagram(flow, index, vertical) {
  const path = flow.paths[index]
  const branches = flow.paths.flat()
  const role = (key) => getRoleDisplayName(flow.nodes.get(key).role_keys[0])
  const roles = [role('revise'), role('boss_review'), role('finance_review'), '系统']
  const pitch = vertical ? 224 : 108
  const chart = pool(roles, vertical ? 444 : 910, pitch, vertical)
  const { node, connect } = chart
  const [engineering, boss, finance, system] = roles.map((_, i) => (i + 0.5) * pitch)
  const start = vertical ? 62 : 126
  const task = vertical ? 147 : 330
  const gate = vertical ? 234 : 552
  const merge = vertical ? 320 : 740
  const outer = vertical ? 408 : 864
  const [half, side] = vertical ? [24, 90] : [90, 24]
  const reject = index ? 'exception' : 'idle'
  node('start', flow.nodes.get('material_submit').label, 'start', start, boss)
  for (const [key, lane] of [['revise', engineering], ['boss_review', boss], ['finance_review', finance], ['purchase', system]]) {
    node(key, flow.nodes.get(key).label, key === 'purchase' ? 'service' : 'user', task, lane, path.some((edge) => edge.to === key))
  }
  node('boss_gate', '老板审核结果', 'gateway', gate, boss)
  node('finance_gate', '财务复核结果', 'gateway', gate, finance)
  node('merge', '退回工程', 'gateway', merge, engineering)
  node('end', '用料审批结束', 'end', gate, system)
  connect('start', 'boss_review', [[start + 12, boss], [task - half, boss]], 'main')
  for (const [key, gateway, lane, target, next] of [
    ['boss_review', 'boss_gate', boss, 'finance_review', finance],
    ['finance_review', 'finance_gate', finance, 'purchase', system],
  ]) {
    const outgoing = branches.filter((edge) => edge.from === key)
    const pass = outgoing.find((edge) => edge.to === target)
    const back = outgoing.find((edge) => edge.to === 'revise')
    const mid = (lane + next) / 2 - (vertical ? 0 : 10)
    const turn = key === 'boss_review' ? merge : outer
    const tail = turn === merge ? [[merge, engineering + 12]] : [[outer, engineering], [merge + 12, engineering]]
    connect(key, gateway, [[task + half, lane], [gate - 12, lane]], path.includes(pass) || path.includes(back) ? 'main' : 'idle')
    const passLabel = vertical ? [mid - 25, (task + gate) / 2] : [(task + gate) / 2, mid - 14]
    const forward = [[gate, lane + 12], [gate, mid], [task, mid], [task, next - side]]
    connect(gateway, target, forward, path.includes(pass) ? 'passed' : 'idle', pass.label, passLabel)
    const backLabel = vertical ? [lane + 34, (gate + turn) / 2] : [(gate + turn) / 2, lane - 14]
    connect(gateway, 'merge', [[gate + 12, lane], [turn, lane], ...tail], path.includes(back) ? 'exception' : 'idle', back.label, backLabel)
  }
  connect('purchase', 'end', [[task + half, system], [gate - 13, system]], index ? 'idle' : 'passed')
  connect('merge', 'revise', [[merge - 12, engineering], [task + half, engineering]], reject)
  const retry = branches.find((edge) => edge.from === 'revise' && edge.to === 'material_submit')
  const retryLabel = vertical ? [pitch, task - 42] : [task + 40, pitch - 13]
  connect('revise', 'boss_review', [[task, engineering + side], [task, boss - side]], index ? 'return' : 'idle', retry.label, retryLabel)
  return chart.diagram
}

export function taskLaneDiagram({ route, flow, index }, direction) {
  return route ? layoutBpmn(bpmnGraph(approvalGraph(route.definition), route), direction === 'TB') : materialDiagram(flow, index, direction === 'TB')
}

// 只投影本次检验到首次交接。补换形成新实收行，完整回接仍查登记子流程。
export function receiptLaneDiagram(flow, focus, vertical, simulatedRelease) {
  const steps = ['inbound', 'inspect', 'exception'].map((id) => flow.nodes.find(({ key }) => key === id))
  const [inbound, inspect, exception] = steps
  if (steps.some((step) => !step?.role_keys?.length)) return null
  const exits = flow.edges.filter((edge) => edge.from === inspect.key)
  const release = exits.find((edge) => edge.to === inbound.key)
  const reject = exits.find((edge) => edge.to === exception.key)
  if (exits.length !== 2 || !release?.label?.trim() || !reject?.label?.trim()) return null
  const pitch = vertical ? 240 : 106
  const chart = pool(steps.map((step) => getRoleDisplayName(step.role_keys[0])), vertical ? 356 : 798, pitch, vertical)
  const { node, connect } = chart
  const middle = pitch * 1.5
  const first = vertical ? 92 : 204
  const gate = vertical ? 164 : 346
  const next = vertical ? 244 : 578
  const finish = vertical ? 326 : 766
  const half = vertical ? 24 : 90
  node(inspect.key, inspect.label, 'user', first, middle)
  node('result', '有效检验结果', 'gateway', gate, middle)
  connect(inspect.key, 'result', [[first + half, middle], [gate - 12, middle]], focus === 'inspect' ? 'idle' : 'main')
  for (const [step, sign, label, tone] of [[inbound, -1, simulatedRelease ?? release.label, 'passed'], [exception, 1, reject.label, 'exception']]) {
    const lane = middle + sign * pitch
    const color = focus === step.key ? tone : 'idle'
    const end = `${step.key}-end`
    node(step.key, step.label, 'user', next, lane, focus === step.key)
    node(end, '本次交接结束', 'end', finish, lane)
    const caption = vertical ? [(lane + middle) / 2, gate - 16] : [(gate + next - half - 9) / 2, lane - 17]
    connect('result', step.key, [[gate, middle + sign * 12], [gate, lane], [next - half, lane]], color, label, caption)
    connect(step.key, end, [[next + half, lane], [finish - 12, lane]], color)
  }
  return chart.diagram
}
