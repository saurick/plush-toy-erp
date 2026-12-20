import {
  ProcessKey,
  ProcessNodeStatus,
  ProcessNodeType,
  ProcessResolution,
  ProcessStatus,
} from '../../common/consts/statuses.generated.mjs'
import { requireWorkflowProcessContext } from '../../common/api/workflowProcessContext.mjs'
import { getRoleDisplayName } from './roleKeys.mjs'
import { formatWorkflowTaskEventTime } from './workflowTaskEventPresentation.mjs'

const PROCESS_STATUS_LABELS = Object.freeze({
  [ProcessStatus.ACTIVE]: '办理中',
  [ProcessStatus.BLOCKED]: '流程受阻',
  [ProcessStatus.COMPLETED]: '已结束',
})

const PROCESS_RESOLUTION_LABELS = Object.freeze({
  [ProcessResolution.SUCCEEDED]: '正常结束',
  [ProcessResolution.REJECTED]: '已退回结束',
  [ProcessResolution.CANCELLED]: '已取消',
  [ProcessResolution.COMPENSATED]: '已补偿结束',
})

const PROCESS_RESOLUTION_HANDOFF_LABELS = Object.freeze({
  [ProcessResolution.SUCCEEDED]: '流程正常结束。',
  [ProcessResolution.REJECTED]: '流程已退回结束。',
  [ProcessResolution.CANCELLED]: '来源单据已取消，流程已结束。',
  [ProcessResolution.COMPENSATED]: '流程已补偿结束。',
})

const PROCESS_LABELS = Object.freeze({
  [ProcessKey.SALES_ORDER_ACCEPTANCE]: '销售订单受理',
  [ProcessKey.MATERIAL_SUPPLY]: '采购订单提交与审批',
  [ProcessKey.FINISHED_GOODS_DELIVERY]: '出货财务放行',
  [ProcessKey.FINANCE_PAYMENT_APPROVAL]: '收付款审批',
  [ProcessKey.INVENTORY_ADJUSTMENT_APPROVAL]: '库存盘点与调整',
  [ProcessKey.PRODUCTION_EXCEPTION_APPROVAL]: '生产异常处置',
})

const NODE_STATUS_LABELS = Object.freeze({
  [ProcessNodeStatus.WAITING]: '等待中',
  [ProcessNodeStatus.ACTIVE]: '办理中',
  [ProcessNodeStatus.BLOCKED]: '受阻',
  [ProcessNodeStatus.COMPLETED]: '已完成',
  [ProcessNodeStatus.WITHDRAWN]: '已撤回',
})

const NODE_LABELS = Object.freeze({
  submit_sales_order: '提交销售订单',
  order_approval: '订单审批',
  activate_sales_order: '销售订单生效',
  engineering_data: '工程资料',
  order_review: '订单复核',
  submit_purchase_order: '提交采购订单',
  purchase_order_approval: '采购订单审批',
  approve_purchase_order: '采购订单批准生效',
  purchase_receipt_source: '采购收货来源',
  incoming_qc: '来料质检',
  warehouse_inbound: '仓库入库',
  finished_goods_quality: '成品质检',
  shipment_finance_approval: '出货财务审批',
  shipment_finance_release: '财务放行',
  shipment_execution: '执行出货',
  receivable_lead: '应收跟进',
  finance_payment_approval: '收付款审批',
  approve_finance_payment: '确认收付款申请',
  finance_payment_execution: '收付款执行交接',
  post_finance_payment: '收付款入账与核销',
  reject_finance_payment: '退回收付款申请',
  submit_inventory_adjustment: '提交库存盘点与调整',
  inventory_adjustment_approval: '库存盘点与调整审批',
  approve_inventory_adjustment: '确认库存盘点与调整',
  inventory_adjustment_execution: '库存盘点与调整执行交接',
  post_inventory_adjustment: '确认盘点或库存调整',
  reject_inventory_adjustment: '退回库存盘点与调整',
  production_exception_decision_approval: '生产异常审批',
  approve_production_exception: '确认生产异常处置',
  production_exception_execution: '生产异常执行交接',
  execute_production_exception: '执行生产异常处置',
  warehouse_exception_execution: '仓库异常处置交接',
  execute_warehouse_production_exception: '办理成品库存异常',
  warehouse_exception_end: '库存处置已完成',
  reject_production_exception: '退回生产异常申请',
  over_issue_end: '超领审批结束',
  rejected_end: '流程退回结束',
  end: '流程结束',
})

export function getProcessLabel(instance = {}) {
  return PROCESS_LABELS[instance.process_key] || '业务流程'
}

export function getProcessNodeLabel(node = {}) {
  return NODE_LABELS[node.node_key] || '流程步骤'
}

export function getWorkflowTaskDisplayName(task = {}) {
  const taskName = String(task.task_name || '').trim()
  if (!taskName) return '未命名任务'
  if (NODE_LABELS[taskName]) return NODE_LABELS[taskName]
  if (/^[a-z][a-z0-9_:-]*$/iu.test(taskName)) return '业务任务'
  return taskName
}

export function getProcessNodeStatusLabel(node = {}) {
  if (node.status === ProcessNodeStatus.WITHDRAWN) return NODE_STATUS_LABELS[ProcessNodeStatus.WITHDRAWN]
  if (
    [
      'sales_order.submitted_without_approval',
      'purchase_order.submitted_without_approval',
    ].includes(node.outcome)
  ) {
    return '按规则免审'
  }
  if (node.outcome === 'rejected') return '已退回'
  return NODE_STATUS_LABELS[node.status] || '状态待确认'
}

export function getProcessStatusLabel(instance = {}) {
  if (instance.status === ProcessStatus.COMPLETED && instance.resolution_kind != null) {
    return (
      PROCESS_RESOLUTION_LABELS[instance.resolution_kind] || '结束结果待确认'
    )
  }
  return PROCESS_STATUS_LABELS[instance.status] || '状态待确认'
}

export function getProcessNodeTone(node = {}) {
  if (node.status === ProcessNodeStatus.WITHDRAWN) return 'withdrawn'
  if (node.outcome === 'rejected') return 'rejected'
  if (node.status === ProcessNodeStatus.COMPLETED) return 'completed'
  if (node.status === ProcessNodeStatus.BLOCKED) return 'blocked'
  if (node.status === ProcessNodeStatus.ACTIVE) return 'active'
  return 'waiting'
}

// 摘要、展开详情和来源流程只展示实际发生的步骤。同秒的节点按实例顺序区分。
export function recordedProcessNodes(nodes) {
  const startedAt = (node) => node.started_at ?? node.completed_at ?? Number.MAX_SAFE_INTEGER
  return nodes.filter((node) => node.status !== ProcessNodeStatus.WAITING)
    .sort((left, right) => startedAt(left) - startedAt(right) || left.id - right.id)
}

export function presentProcessNode(node) {
  const hasTime = (at) => Number.isSafeInteger(at) && at > 0
  return {
    id: node.id,
    label: getProcessNodeLabel(node),
    status: node.status,
    end: node.node_type === ProcessNodeType.END,
    attemptLabel: node.attempt > 1 ? `第 ${node.attempt} 次` : '',
    statusLabel: getProcessNodeStatusLabel(node),
    tone: getProcessNodeTone(node),
    startedAtLabel: hasTime(node.started_at) ? formatWorkflowTaskEventTime(node.started_at) : '',
    completedAt: hasTime(node.completed_at) ? node.completed_at : null,
    completedAtLabel: hasTime(node.completed_at) ? formatWorkflowTaskEventTime(node.completed_at) : '',
  }
}

export function buildWorkflowProcessStageModel(value) {
  const context = requireWorkflowProcessContext(value)
  const currentNodeIDs = new Set(context.current_nodes.map((node) => node.id))
  const completedNodeIDs = new Set(
    context.completed_nodes.map((node) => node.id)
  )
  const linkedNodeID = Number(context.linked_node?.id || 0)
  const responsibilityByNodeID = new Map(
    context.current_responsibilities.map((item) => [
      item.node_instance_id,
      getRoleDisplayName(item.owner_role_key),
    ])
  )
  const items = recordedProcessNodes(context.nodes).map((node) => ({
    ...presentProcessNode(node),
    key: `${node.id}:${node.version}`,
    current: currentNodeIDs.has(node.id),
    roleLabel: responsibilityByNodeID.get(node.id) ||
      (node.node_type === ProcessNodeType.DOMAIN_COMMAND ? '系统处理' : ''),
    completed: completedNodeIDs.has(node.id),
    linked: linkedNodeID > 0 && linkedNodeID === node.id,
  }))
  const hasUndecidedRoute =
    context.process_instance.status !== ProcessStatus.COMPLETED &&
    context.nodes.some((node) => node.status === ProcessNodeStatus.WAITING)
  const counts = items.reduce(
    (result, item) => {
      if (item.completed) result.completed += 1
      else if (item.current) result.current += 1
      if (item.tone === 'blocked') result.blocked += 1
      if (item.tone === 'rejected') result.rejected += 1
      if (item.tone === 'withdrawn') result.withdrawn += 1
      return result
    },
    { completed: 0, current: 0, blocked: 0, rejected: 0, withdrawn: 0 }
  )
  const blockedLabels = items
    .filter((item) => item.current && item.tone === 'blocked')
    .map((item) => item.label)
  const currentHumanNodes = context.current_nodes.filter((node) =>
    [ProcessNodeType.HUMAN_TASK, ProcessNodeType.APPROVAL].includes(node.node_type)
  )
  const currentHumanLabels = currentHumanNodes.map(getProcessNodeLabel)
  const currentSystemLabels = context.current_nodes
    .filter((node) => node.node_type === ProcessNodeType.DOMAIN_COMMAND)
    .map(getProcessNodeLabel)
  const responsibilityLabels = [
    ...new Set(
      currentHumanNodes
        .map((node) => responsibilityByNodeID.get(node.id))
        .filter(Boolean)
    ),
  ]
  const hasUnresolvedResponsibility = currentHumanNodes.some(
    (node) => !responsibilityByNodeID.has(node.id)
  )
  const linkedNodeCompleted = completedNodeIDs.has(linkedNodeID)
  let handoffLabel = ''
  let handoffKind = 'pending'
  if (counts.blocked > 0) {
    handoffKind = 'blocked'
    if (responsibilityLabels.length > 0) {
      handoffLabel = `${linkedNodeCompleted ? '下一责任岗位' : '当前责任岗位'}：${responsibilityLabels.join('、')}；受阻阶段：${blockedLabels.join('、')}。`
    } else {
      handoffLabel = `${linkedNodeCompleted ? '已流转至' : '当前受阻阶段'}：${blockedLabels.join('、')}；责任岗位正在确认。`
    }
  } else if (currentHumanLabels.length > 0) {
    if (responsibilityLabels.length > 0) {
      handoffKind = 'role'
      handoffLabel = `${linkedNodeCompleted ? '下一责任岗位' : '当前责任岗位'}：${responsibilityLabels.join('、')}；${linkedNodeCompleted ? '下一办理' : '当前办理'}：${currentHumanLabels.join('、')}。`
      if (hasUnresolvedResponsibility) {
        handoffLabel += ' 其余责任岗位正在确认。'
      }
    } else {
      handoffLabel = `${linkedNodeCompleted ? '已流转至' : '当前办理'}：${currentHumanLabels.join('、')}；责任岗位正在确认。`
    }
    if (currentSystemLabels.length > 0) {
      handoffLabel += ` 系统同时处理：${currentSystemLabels.join('、')}。`
    }
  } else if (currentSystemLabels.length > 0) {
    handoffKind = 'system'
    handoffLabel = `系统正在自动处理：${currentSystemLabels.join('、')}。`
  } else if (context.process_instance.status === ProcessStatus.COMPLETED) {
    handoffKind = 'end'
    handoffLabel =
      PROCESS_RESOLUTION_HANDOFF_LABELS[
        context.process_instance.resolution_kind
      ] || '流程已结束，结束结果待确认。'
    const reason = context.process_instance.resolution_reason?.trim()
    if (reason) handoffLabel += ` 结束原因：${reason}`
  } else {
    handoffLabel = '当前等待后续条件或流程分支确认。'
  }
  const routeNote = hasUndecidedRoute ? ' · 后续路径待流程决定' : ''
  const withdrawnNote =
    counts.withdrawn > 0 ? ` · 已撤回步骤 ${counts.withdrawn}` : ''

  return {
    processLabel: getProcessLabel(context.process_instance),
    statusLabel: getProcessStatusLabel(context.process_instance),
    summaryLabel: `已结束步骤 ${counts.completed} · 当前步骤 ${counts.current}${withdrawnNote}${routeNote}`,
    handoffLabel,
    handoffKind,
    hasUndecidedRoute,
    counts,
    items,
  }
}

export function formatProcessStartedAt(value) {
  if (!Number.isSafeInteger(value) || value <= 0) return '-'
  return new Date(value * 1000).toLocaleString('zh-CN', { hour12: false })
}
