import { CONNECTION_TONES } from '../../common/components/diagram/diagramConnections.mjs'
import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'
import { getPermissionCenterRoleName } from '../../erp/utils/permissionCenterAccess.mjs'
import { SALES_ORDER_ACCEPTANCE_RUNTIME_OWNER_POOLS } from '../../../../config/catalog/customerPackageCatalog.mjs'
import { getFulfillmentSubstepCopy } from './devFulfillmentPresentation.mjs'

// 同一顺序流的路径含义控制画布和图例的配色，保持 BPMN 实线箭头。
export const bpmnPathTypes = {
  main: { name: '常规流转', color: CONNECTION_TONES.textMuted },
  passed: { name: '通过与放行', color: CONNECTION_TONES.success },
  branch: { name: '条件分支', color: CONNECTION_TONES.warning },
  return: { name: '退回', color: CONNECTION_TONES.danger },
  exception: { name: '拒绝与异常', color: CONNECTION_TONES.danger },
  recovery: { name: '恢复与回接', color: CONNECTION_TONES.success },
  idle: { name: '未经过的路径', color: CONNECTION_TONES.textMuted, weight: 1.2 },
}

// 只标注登记图形的读法。分支条件和去向必须来自流程原文，不能由标题或颜色推断。
const parallelSplits = new Set(['sales_order/prepare'])
const inclusiveSplits = new Set(['purchasing/generated', 'financial_settlement/fact'])
const parallelJoins = new Set(['sales_order/ready'])
const services = new Set(['sales_order/material_submit', 'sales_order/purchase', 'sales_order/reject_order', 'purchasing/rejected'])
const negative = new Set(['驳回', '拒绝', '未通过', '不合格', '拒收未处置', '未通过或条件不足', '申请人撤回', '发生退款或错误', '发现问题', '发生多付、退款或错误'])
const positive = new Set(['通过', '批准', '合格', '通过，订单生效', '合格或让步接收', '合格或获准让步', '通过且发货条件满足'])

export function getProcessOwnerPoolLabel(ownerPool) {
  const roleKey = SALES_ORDER_ACCEPTANCE_RUNTIME_OWNER_POOLS.find(
    (item) => item.pool_key === ownerPool
  )?.source_pool_key || ownerPool
  const label = getPermissionCenterRoleName({ role_key: roleKey })
  return label === '已配置岗位' ? ownerPool : label
}

export function approvalGraph(definition, fragment) {
  const scope = fragment && new Map(fragment.nodes.map((node) => [node.key, node]))
  return {
    key: definition.key,
    initial: definition.initial,
    nodes: definition.nodes.filter((node) => !scope || scope.has(node.key)).map((item) => ({
      key: item.key,
      label: scope?.get(item.key).label || item.label,
      kind: item.type === 'domain_command' ? 'service' : item.type === 'end' ? 'end' : 'user',
      role: item.type === 'domain_command' ? '系统' : item.ownerPool ? getProcessOwnerPoolLabel(item.ownerPool) : '',
    })),
    edges: fragment?.edges || definition.edges.map(({ from, to, branchLabel }) => ({ from, to, label: branchLabel })),
  }
}

export function handoffGraph(flow, stage) {
  const nodes = flow.nodes.map((item) => {
    const service = services.has(`${stage}/${item.key}`)
    const owner = item.role || item.role_keys?.map((role) => getRoleDisplayName(role)).join('、')
    const approval = item.key === 'approval' || item.key === 'order_approval'
    const kind = item.kind === 'terminal' ? 'end' : service ? 'service' : owner || approval ? 'user' : 'task'
    const role = service ? '系统' : owner || (approval ? '按配置审批' : '')
    return { key: item.key, label: getFulfillmentSubstepCopy(item), kind, role, roleKeys: item.role_keys }
  })
  return { key: stage, nodes, edges: flow.edges }
}

// 回到已访问环节的边保留在图上，但不再参与正向分层。不同入口共享一次拓扑校验。
function orderGraph(nodes, edges) {
  const byKey = new Map(nodes.map((item) => [item.key, item]))
  const seen = new Set()
  const stack = new Set()
  const back = new Set()
  const outgoing = Map.groupBy(edges, (edge) => edge.from)
  if (byKey.size !== nodes.length || !nodes.length || edges.some((e) => !byKey.has(e.from) || !byKey.has(e.to))) {
    throw new Error('流程节点与交接端点不一致')
  }
  function visit(key) {
    if (seen.has(key)) return
    seen.add(key)
    stack.add(key)
    for (const edge of outgoing.get(key) || []) {
      if (stack.has(edge.to)) back.add(edge)
      else visit(edge.to)
    }
    stack.delete(key)
  }
  const targets = new Set(edges.map((e) => e.to))
  for (const { key } of nodes) if (!targets.has(key)) visit(key)
  for (const { key } of nodes) visit(key)
  return back
}

export function bpmnGraph(model, selectedRoute) {
  const { key, nodes, edges } = model
  const back = orderGraph(nodes, edges)
  const incoming = Map.groupBy(edges, (edge) => edge.to)
  const outgoing = Map.groupBy(edges, (edge) => edge.from)
  const output = []
  const wires = []
  const split = new Map()
  const join = new Map()
  const active = selectedRoute && new Set(selectedRoute.steps.map((step) => step.key))
  const link = (from, to, tone, label, loop = false) => {
    wires.push({ key: `${from}>${to}`, from, to, tone, label, loop, kind: 'main' })
  }
  for (const item of nodes) {
    const inputs = incoming.get(item.key) || []
    const exits = outgoing.get(item.key) || []
    const id = `${key}/${item.key}`
    const highlighted = !active || active.has(item.key)
    const tone = highlighted ? 'main' : 'idle'
    const role = item.role || (item.kind === 'end' && nodes.find((n) => n.key === inputs[0]?.from)?.role) || '业务环节'
    const base = { ...item, role, active: highlighted, selectable: true }
    if (item.key === model.initial) {
      output.push({ key: '@start', label: '开始', kind: 'start', role, active: true })
      link('@start', item.key, 'main')
    }
    // 包装的两项前提需要同时满足，异常复查只回到办理节点，不能再次等待已齐备的前提。
    const prerequisites = inputs.filter((edge) => !back.has(edge))
    const grouped = ['packaging/pack', 'financial_settlement/follow'].includes(id) ? prerequisites : inputs
    if (grouped.length > 1) {
      const gateway = id === 'financial_settlement/follow' ? 'inclusive'
        : parallelJoins.has(id) || id === 'packaging/pack' ? 'parallel' : 'exclusive'
      const merge = `@join/${item.key}`
      for (const edge of grouped) join.set(edge, merge)
      output.push({ key: merge, label: `${item.label} · 汇合`, kind: 'gateway', gateway, role, active: highlighted })
      link(merge, item.key, tone)
    }
    output.push(base)
    if (exits.length > 1) {
      const gateway = parallelSplits.has(id) || exits.some((e) => e.to === 'end:original') ? 'parallel'
        : inclusiveSplits.has(id) ? 'inclusive' : 'exclusive'
      const fork = `@split/${item.key}`
      split.set(item.key, fork)
      output.push({ key: fork, label: `${item.label} · 分支`, kind: 'gateway', gateway, role, active: highlighted })
      link(item.key, fork, tone)
    }
  }
  for (const edge of edges) {
    const lit = !active || selectedRoute.edges.some((e) => e.from === edge.from && e.to === edge.to)
    const tone = !lit ? 'idle' : edge.warning || negative.has(edge.label) ? 'exception'
      : back.has(edge) || edge.kind === 'return' ? 'recovery'
        : positive.has(edge.label) ? 'passed'
          : edge.label && split.has(edge.from) ? 'branch' : 'main'
    link(split.get(edge.from) || edge.from, join.get(edge) || edge.to, tone, edge.label, back.has(edge))
    wires.at(-1).description = edge.condition
  }
  const names = new Map(output.map((item) => [item.key, item.label]))
  for (const wire of wires) wire.accessibleLabel = [names.get(wire.from), wire.label, names.get(wire.to)].filter(Boolean).join(' → ')
  return { nodes: output, edges: wires, roles: [...new Set(output.map((item) => item.role))] }
}
