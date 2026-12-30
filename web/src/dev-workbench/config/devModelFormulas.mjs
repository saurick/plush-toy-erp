import { dimensions } from './devContractGraph.mjs'
import { describeFactBoundary } from './devChainEvidenceLabels.mjs'
import { nodePortLabels, scenePorts } from './devBusinessComposition.mjs'
import { PRODUCTION_SCENE, sceneLaneConnections, sceneRoleLanes } from './devBusinessScenes.mjs'

export function dimensionText({ fiveTuple, boundary }, focus) {
  if (focus !== 'commit' || !boundary) {
    return fiveTuple[focus].join(' · ')
  }
  // 引用位置保留定义的提交与重放约束，只用当地的事实边界替换首项。
  return [...new Set([describeFactBoundary(boundary), ...fiveTuple.commit.slice(1)])].join(' · ')
}

// 每个观察点归一个槽位。页签给出查阅位置，代码映射是同一份档案的另一种索引。
export const codeDimensions = ['ERP 页面', 'RBAC', 'JSON-RPC', 'Go 领域方法', '状态与存储', '验证依据']
const mapping = {
  input: ['输入', ['上游对象', '字段快照', '前置状态'], ['契约全貌'], [0, 4]],
  guard: ['准入', ['负责岗位', '授权范围', '决策条件', '阻断恢复'], ['准入规则', '协同分工'], [1, 3]],
  execution: ['执行', ['发起入口', '办理命令', '协同或领域用例'], ['契约全貌'], [0, 2, 3]],
  commit: ['提交', ['事实边界', '事务范围', '版本校验', '幂等回执'], ['账本事实'], [3, 4]],
  output: ['产出', ['结果状态', '下游交接', '审计记录', '验证证据'], ['状态跃迁', '验证依据'], [4, 5]],
}
export const contractTerms = dimensions.map(({ key, label }) => {
  const [name, fields, tabs, indices] = mapping[key]
  return { key, symbol: label.split(' ')[0], name, fields, tabs, bindings: indices.map((index) => codeDimensions[index]) }
})

export const splitGates = [
  ['换岗授权', '需要换人办理或切换授权吗？', '换权'],
  ['等待事件', '中途要等待现实事件，例如到货或实点吗？', '等待'],
  ['独立重试', '能独立失败、重试或部分成功吗？', '重试'],
  ['不同账本', '要写入不同的权威账本吗？', '跨账'],
  ['外部接手', '将来需要外接系统独立接手吗？', '外接'],
]
export const splitQuestions = splitGates.map(([, question]) => question)
export const splitResult = '拆分为独立节点'
export const mergeResult = '必须合并为同一节点'
export const splitVerdict = (answers) => answers.some(Boolean) ? splitResult : `5 问全否${mergeResult}`

const capabilityTerms = [
  ['角色权限并集', '角色权限'],
  ['仓库数据范围', '仓库范围'],
  ['单据前置状态守卫', '前置守卫'],
  ['任务责任池/指派人', '责任池'],
]
export const modelFormulas = {
  split: {
    title: '五问切分律',
    expression: '拆分 ⇔ Q1 ∨ Q2 ∨ Q3 ∨ Q4 ∨ Q5',
    summary: `任一为是就${splitResult}，全否${mergeResult}。`,
    boundary: '合并后仍须逐项检查准入条件，拆分后分别保留交接凭据和恢复路径。',
    parts: splitGates.map(([, , short]) => short),
  },
  levels: {
    title: '层级与场景',
    expression: 'L0 → L1 → L2',
    summary: '从履约环节定位业务链，按场景查步骤，再进字典核对契约。',
    boundary: '环节数不等于链数。规则与事实横向覆盖三个层级。',
    parts: ['L0 全景', 'L1 单链', 'L2 节点'],
  },
  handoff: {
    title: '交接条件',
    expression: 'Out(A) ∩ In(B) ≠ ∅',
    summary: '上游产出须与下游准入存在已登记的交集。',
    boundary: '阅读顺序或共同单据不能证明自动办理。',
    parts: ['Out(上游)', 'In(下游)'],
  },
  tuple: {
    title: '五元组',
    expression: `Node = ⟨${contractTerms.map(({ symbol }) => symbol).join(', ')}⟩`,
    summary: '按五个槽位核对动作的输入、责任、办理、提交和产出。',
    boundary: '流程协同记录责任和办理结果，事实由领域用例提交。任务完成不能代替过账。',
    parts: contractTerms.map(({ symbol, name }) => `${symbol} ${name}`),
  },
  carrier: {
    title: '只读载体',
    expression: 'V_carrier ∩ Write = ∅',
    summary: '载体按产出、对象、消费查阅，无独立写入口。',
    boundary: '引用和分组不增加写权限。',
    parts: ['产出动作', '只读载体', '消费动作'],
  },
  atlas: {
    title: '业务链全景',
    expression: 'ERP = ⋃ Chain',
    summary: '按全部业务链的并集核对覆盖范围。',
    boundary: '跨链复用动作按同一标准定义核对，不能重复计数。',
    parts: ['销售', '采购', '生产'],
  },
  versions: {
    title: '版本生效规则',
    expression: '新实例采用生效版，在途实例沿用启动时冻结的版本',
    summary: '按实例启动时点核对适用版本。',
    boundary: '对比结果不改变实例。',
    parts: ['在途实例', '新实例'],
  },
  'effective-capability': {
    title: '有效权限',
    expression: `EffectiveCap ⇔ ${capabilityTerms.map(([term]) => term).join(' ∧ ')}`,
    summary: '适用条件必须同时满足。',
    boundary: '多岗并集仅供核对，具体单据和指派仍由服务端校验。',
    parts: capabilityTerms.map(([, short]) => short),
  },
}

const rowKey = (row) => row.nodeID || (row.stepKey && `step:${row.stepKey}`)
const endpoint = (entry, side) => {
  const tuple = (entry.actionSource || entry).contract.fiveTuple
  return { label: entry.node.label, port: tuple?.[side ? 'output' : 'input']?.[0] || nodePortLabels(entry)[side] }
}

function registeredPair(composition, edge) {
  const from = composition.get(edge.from)
  const to = composition.get(edge.to)
  if (!from || !to) return null
  return { from: endpoint(from, 1), to: endpoint(to, 0), matched: edge.matched, reason: edge.branch || edge.label }
}

// 先取所选连线的两个端点。节点有分支时展示一条实际登记的交接，终点反查来源。
export function topologyPair(composition, chain, selection, focusId) {
  if (selection?.from) {
    const { from, to, summary, label } = selection
    const direct = composition.get(from)?.outgoing.find((edge) => edge.to === to)
    return registeredPair(composition, !summary && direct ? direct : { from, to, label: summary ? '跨步路径，分段核对' : label })
  }
  const id = (selection?.actionKey && `step:${selection.actionKey}`) || selection?.nodeId || focusId
  const entry = composition.get(id || `step:${chain.steps[0]?.key}`)
  if (!entry) return null
  const edges = [...entry.outgoing, ...entry.incoming].filter((edge) =>
    [edge.from, edge.to].every((key) => composition.get(key)?.node.chainKey === chain.key))
  const edge = edges.find((item) => item.matched) || edges[0]
  return edge ? registeredPair(composition, edge) : { from: endpoint(entry, 1), reason: '未登记同链交接' }
}

export function scenePair(composition, scene, section, row, edgeSelection) {
  const port = (action, side) => ({ label: action.label, port: scenePorts(composition, action)[side] })
  if (edgeSelection) {
    const source = scene.sections.find((item) => item.key === edgeSelection.from)
    const target = scene.sections.find((item) => item.key === edgeSelection.to)
    if (!source || !target) return null
    // 阶段线是阅读路径。只有本线两端的原子动作有直接登记时才确认交接。
    for (const from of source.rows) {
      const entry = composition.get(rowKey(from))
      const to = target.rows.find((action) => entry?.outgoing.some((edge) => edge.matched && edge.to === rowKey(action)))
      if (to) return { from: port(from, 1), to: port(to, 0), matched: true, reason: edgeSelection.label }
    }
    return {
      from: { label: source.title, port: source.rows.map((action) => port(action, 1).port).join('、') },
      to: { label: target.title, port: target.rows.map((action) => port(action, 0).port).join('、') },
      reason: edgeSelection.label || '阶段阅读顺序',
    }
  }
  const links = scene.key === PRODUCTION_SCENE ? sceneLaneConnections(sceneRoleLanes(section, row), composition) : []
  const link = links.find((item) => item.from === row) || links.find((item) => item.to === row)
  if (link) return { from: port(link.from, 1), to: port(link.to, 0), matched: true, reason: link.label }
  const entry = composition.get(rowKey(row))
  const rows = [section, ...scene.sections.filter((item) => item !== section)].flatMap((item) => item.rows)
  const neighbor = (id) => rows.find((item) => rowKey(item) === id)
  if (entry) {
    const edge = entry.outgoing.find((item) => item.matched && neighbor(item.to)) ||
      entry.incoming.find((item) => item.matched && neighbor(item.from))
    if (edge) {
      return {
        from: port(edge.from === entry.node.id ? row : neighbor(edge.from), 1),
        to: port(edge.to === entry.node.id ? row : neighbor(edge.to), 0),
        matched: true,
        reason: edge.branch || edge.label,
      }
    }
  }
  // 相邻只表示阅读顺序，不能据此断言状态相交。
  const i = section.rows.indexOf(row)
  const next = section.rows[i + 1]
  const previous = section.rows[i - 1]
  if (!next && !previous) return { from: port(row, 1), input: port(row, 0).port, reason: '未登记直接交接' }
  return {
    from: port(next ? row : previous, 1),
    to: port(next || row, 0),
    reason: '未确认直接交接',
  }
}
