import { WorkflowTaskDiscoveryCatalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { buildFulfillmentRelations } from './devFulfillmentRelations.mjs'
import { findDevFlowApprovalState } from '../pages/devFlowStateRulePresentation.mjs'
import { TASK_HANDLING_ROWS } from './devTaskHandling.mjs'

// 路径只引用已登记的箭头。退回到重新送审即停止，不能把下一轮当成本轮已通过。
export function materialApprovalFlow(catalog) {
  const flow = buildFulfillmentRelations(catalog).find(({ stage }) => stage.stage === 'sales_order')?.stage.subflow
  const nodes = new Map(flow?.nodes.map((node) => [node.key, node]))
  const routes = [
    ['material_submit', 'boss_review', 'finance_review', 'purchase'],
    ['material_submit', 'boss_review', 'revise', 'material_submit'],
    ['material_submit', 'boss_review', 'finance_review', 'revise', 'material_submit'],
  ]
  const paths = routes.map((keys) => keys.slice(1).map((to, i) => {
    const from = keys[i]
    const edges = flow?.edges.filter((edge) => edge.from === from && edge.to === to)
    return nodes.has(from) && nodes.has(to) && edges?.length === 1 ? edges[0] : null
  }))
  if (paths.flat().some((edge) => !edge)) return null
  const exits = new Set(routes.flat())
  const expected = new Set(paths.flat())
  if (flow.edges.some((edge) => exits.has(edge.from) && !expected.has(edge))) return null
  return { nodes, paths }
}

// 办理节点只引用直接关联对象。没有登记去向时仍可查单条任务的共用规则。
export function taskRuleObjects(catalog, { definition, stage, node, action }) {
  const keys = new Set(['workflow.task'])
  if (definition) {
    const flow = findDevFlowApprovalState(catalog.flows, definition)
    if (flow) keys.add(flow.key)
  } else if (action) {
    for (const key of action.machineKeys) keys.add(key)
  } else if (stage && node) {
    const step = buildFulfillmentRelations(catalog).find((item) => item.stage.stage === stage)
    // 修订回到原用料申请，沿同一张申请单的送审定义查阅。
    const substep = stage === 'sales_order' && node === 'revise' ? 'material_submit' : node
    for (const entry of step?.actions || []) {
      if (entry.substepKey === substep) for (const key of entry.machineKeys) keys.add(key)
    }
  }
  return catalog.flows.filter((flow) => keys.has(flow.key))
}

// 任务入口只定位方案和当前办理节点，步骤、出口和责任仍从登记的异常处理定义读取。
const exceptionTasks = new Map([
  ['incoming_exception', ['purchase_rejection', 'arrange', 'incoming_quality']],
  ['cutting_exception', ['production_quality', 'propose', 'cutting_quality']],
  ['sewing_exception', ['production_quality', 'propose', 'shell_quality']],
  ['handwork_exception', ['production_quality', 'propose', 'finished_quality']],
  ['production_exception', ['production_quality', 'propose']],
  ['finished_goods_rework', ['production_quality', 'execute', 'finished_quality', ['original_rework', 'switch_rework']]],
])

export function taskExceptionGuide(key) {
  const reference = exceptionTasks.get(key)
  if (!reference) return null
  const [guideKey, node, originStage, subset] = reference
  const guide = WorkflowTaskDiscoveryCatalog.exception_guides.find((entry) => entry.key === guideKey)
  const plans = guide.plans.filter((plan) => !subset || subset.includes(plan.key))
  return { guide, node, originStage, plans }
}

const names = Map.groupBy(TASK_HANDLING_ROWS, (row) => row.label)
export function taskFlowLabel(row) {
  return row.group !== row.label && names.get(row.label).length > 1 ? [row.group, row.label].join(' · ') : row.label
}

export const taskFlowGroups = [...Map.groupBy(TASK_HANDLING_ROWS, (row) => row.kindLabel)]
  .map(([label, rows]) => ({
    key: label,
    businessGroupLabel: label,
    options: rows.map((row) => ({
      value: row.key,
      businessLabel: taskFlowLabel(row),
      label: [row.label, row.group, row.key].join(' '),
    })),
  }))

// 展示各条登记分支，不从节点排列顺序推断去向。未登记出口和回路交给完整定义图核对。
export function processRoutes(definition) {
  const nodes = new Map(definition.nodes.map((node) => [node.key, node]))
  const outgoing = Map.groupBy(definition.edges, ({ from }) => from)
  const routes = []
  function visit(key, previous, edges) {
    const node = nodes.get(key)
    if (!node || previous.includes(node)) return false
    const steps = [...previous, node]
    const next = outgoing.get(key) || []
    if (node.type === 'end' && !next.length) {
      routes.push({ definition, steps, edges, label: edges.map((edge) => edge.branchLabel).filter(Boolean).join(' · ') || node.label })
      return true
    }
    return next.length > 0 && next.every((edge) => visit(edge.to, steps, [...edges, edge]))
  }
  return visit(definition.initial, [], []) ? routes : []
}
