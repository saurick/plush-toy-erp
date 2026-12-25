import { WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { getWorkflowTaskOwnerRoleLabel, getWorkflowTaskStatusMeta } from './workflowTaskBoard.mjs'
import { getWorkflowTaskDisplayName } from './processRuntimePresentation.mjs'
import { workflowTaskDiscoveryCatalog as catalog } from './workflowTaskDiscovery.mjs'
import { PRODUCTION_WIP_OPERATION_LABELS } from './productionWipModel.mjs'

// Presentation groups retain the catalog's detailed stages and never imply fact completion.
const OVERVIEW_GROUPS = [
  ['order', '订单准备', ['sales_order', 'customer_advance']],
  ['purchase', '采购入库', ['purchasing', 'supplier_advance', 'purchase_count', 'incoming_quality']],
  ['production', '生产加工', ['cutting_issue', 'cutting_return', 'cutting_quality', 'sewing_execute', 'shell_quality', 'handwork_execute']],
  ['inbound', '质检与入库', ['finished_quality', 'finished_inbound']],
  ['packing', '查货与包装', ['packaging']],
  ['shipping', '放行与发货', ['shipment']],
  ['settlement', '对账结清', ['financial_settlement']],
]

// “待办理”只描述任务状态。能否在当前设备办理由权限和任务入口决定。
export function taskProgressStatusLabel(task, label) {
  if (task.task_status_key === WorkflowTaskStatus.READY) return '待办理'
  if (task.task_status_key === WorkflowTaskStatus.BLOCKED) return '受阻'
  return label
}

function taskPresentation(task) {
  const name = getWorkflowTaskDisplayName(task)
  const roleLabel = getWorkflowTaskOwnerRoleLabel(task)
  const personLabel = String(task.discovery?.assignee_name || '').trim()
  const ready = task.task_status_key === WorkflowTaskStatus.READY
  const statusLabel = taskProgressStatusLabel(task, getWorkflowTaskStatusMeta(task).label)
  const owner = personLabel || (ready ? (task.assignee_id > 0 ? '已分配' : '未指定办理人') : '')
  const responsibilityLabel = [roleLabel, owner, statusLabel].filter(Boolean).join(' · ')
  const seen = new Set()
  const references = [
    { label: '批次', value: String(task.batch_no || '').trim() },
    { label: '来源', value: String(task.source_no || '').trim() },
  ].filter(({ value }) => {
    if (!value || seen.has(value)) return false
    seen.add(value)
    return ![value, ` ${value}`, `：${value}`, `（${value}）`].some((suffix) => name === suffix || (suffix !== value && name.endsWith(suffix)))
  })
  return { name, roleLabel, personLabel, statusLabel, responsibilityLabel, references, operationLabel: PRODUCTION_WIP_OPERATION_LABELS[task.operation_code] || '' }
}

export function supportsWorkflowBusinessChain(task) {
  return ['sales_order', 'engineering_material_request', 'purchase_order', 'purchase_receipt', 'production_order', 'production-orders',
    'production_wip_batch', 'production_packaging_confirmation', 'production_fact', 'production-progress', 'quality_inspection',
    'outsourcing_order', 'outsourcing_fact', 'production_exception_decision', 'shipment', 'shipments'].includes(task?.source_type)
}

export function isWorkflowBusinessChainException(task) {
  return task.exception_id > 0 || ['handoff_production_exception', 'handoff_receipt_exception', 'purchase_quality_exception', 'outsource_quality_exception', 'production_exception', 'finished_goods_rework'].includes(task.task_group) || task.source_type === 'production_exception_decision'
}

export function buildWorkflowBusinessChain(data, currentTaskID) {
  const main = new Map(catalog.fulfillment_flow.map((step) => [step.stage, { key: step.stage, label: step.label, role: step.role, role_keys: step.role_keys, stages: step.stages, tasks: [] }]))
  const exceptions = new Map()
  const tasks = []
  for (const task of data.items) {
    const stage = catalog.stages.find((item) => item.key === task.discovery?.stage_key)
    const matches = catalog.fulfillment_flow.filter((step) => step.stages.includes(stage?.key))
    const key = matches.length === 1 ? matches[0].stage : stage?.key || 'unclassified'
    const detail = { ...task, ...taskPresentation(task), stageLabel: stage?.label || '', current: task.id === currentTaskID }
    tasks.push(detail)
    const isException = isWorkflowBusinessChainException(task)
    if (isException) {
      const branchKey = task.exception_id > 0 ? `decision-${task.exception_id}` : `issue-${task.batch_no || task.id}`
      if (!exceptions.has(branchKey)) exceptions.set(branchKey, { key: branchKey, label: `${task.discovery?.path || '质量异常'}${task.exception_no ? ` · ${task.exception_no}` : ''}`, tasks: [] })
      exceptions.get(branchKey).tasks.push(detail)
    } else {
      if (!main.has(key)) main.set(key, { key, label: task.discovery?.path || '环节待核对', tasks: [] })
      main.get(key).tasks.push(detail)
    }
  }
  const decorate = (group) => ({ ...group,
    current: group.tasks.some((task) => task.current),
    open: group.tasks.filter((task) => [WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(task.task_status_key)).length,
    blocked: group.tasks.some((task) => task.task_status_key === WorkflowTaskStatus.BLOCKED),
    tasks: [...group.tasks].sort((a, b) => Number(b.current) - Number(a.current) || Number(b.task_status_key === WorkflowTaskStatus.BLOCKED) - Number(a.task_status_key === WorkflowTaskStatus.BLOCKED) || Number(b.task_status_key === WorkflowTaskStatus.READY) - Number(a.task_status_key === WorkflowTaskStatus.READY) || a.id - b.id),
  })
  const mainGroups = [...main.values()].map(decorate)
  const exceptionGroups = [...exceptions.values()].map(decorate)
  const knownStages = new Set(OVERVIEW_GROUPS.flatMap(([, , stages]) => stages))
  const unknownGroups = mainGroups.filter((group) => !knownStages.has(group.key))
  const summarize = (key, label, groups) => {
    const group = decorate({ key, label, groups, tasks: groups.flatMap((item) => item.tasks) })
    const blocked = group.tasks.filter((item) => item.task_status_key === WorkflowTaskStatus.BLOCKED).length
    const ended = group.tasks.every((item) => [WorkflowTaskStatus.DONE, WorkflowTaskStatus.REJECTED, WorkflowTaskStatus.WITHDRAWN].includes(item.task_status_key))
    return { ...group,
      tone: blocked ? 'blocked' : group.open ? 'active' : 'neutral',
      statusLabel: !group.tasks.length ? '暂无可见任务' : blocked ? `${blocked} 项受阻` : group.open ? `${group.open} 项待处理` : ended ? '可见任务已结束' : '状态待核对',
    }
  }
  const overview = OVERVIEW_GROUPS.map(([key, label, stages]) => summarize(key, label, mainGroups.filter((group) => stages.includes(group.key))))
  if (unknownGroups.length) overview.push(summarize('unclassified', '其他订单任务', unknownGroups))
  if (exceptionGroups.length) overview.push({ ...summarize('exceptions', '异常处理', exceptionGroups), exception: true })
  return { tasks, main: mainGroups, exceptions: exceptionGroups, overview, truncated: data.truncated }
}

export function taskProgressTab(task) {
  if (task.task_status_key === WorkflowTaskStatus.READY) return 'pending'
  if (task.task_status_key === WorkflowTaskStatus.BLOCKED) return 'blocked'
  return 'history'
}

// Both scopes may return the same task. Keep its order stage and its relationship to the anchor.
export function buildWorkflowTaskProgress({ taskItems = [], orderItems = [], anchor, source }) {
  const relatedIDs = new Set(taskItems.map((item) => item.id))
  const orderIDs = new Set(orderItems.map((item) => item.id))
  const items = new Map(taskItems.map((item) => [item.id, item]))
  for (const item of orderItems) {
    const known = items.get(item.id)
    if (!known || (item.progressReadSequence ?? 0) >= (known.progressReadSequence ?? 0)) items.set(item.id, item)
  }
  const model = buildWorkflowBusinessChain({
    items: Array.from(items.values(), (item) => ({ ...item, related: relatedIDs.has(item.id) && item.id !== anchor.id, inOrder: orderIDs.has(item.id) })),
  }, anchor.id)
  const groups = []
  const emptyStages = []
  const add = (group, tasks, label = group.label, key = group.key) => {
    if (!tasks.length) return
    groups.push({
      ...group,
      label,
      key,
      tasks,
      current: tasks.some((item) => item.current),
      open: tasks.filter((item) =>
        [WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(item.task_status_key)
      ).length,
    })
  }
  for (const [index, group] of model.overview.entries()) {
    if (group.exception) {
      for (const branch of group.groups) add({ ...branch, key: `exception-${branch.key}`, exception: true }, branch.tasks)
    } else if (group.key === 'unclassified') {
      const follow = group.tasks.filter((item) => item.task_group === 'business_followup' || item.discovery?.stage_key === 'followup')
      const follows = new Set(follow.map((item) => item.id))
      const sameDocument = Boolean(source?.key) && follow.every((item) => item.inOrder)
      add(group, follow, sameDocument ? '同单跟进' : '关联跟进', 'followup')
      add(group, group.tasks.filter((item) => !follows.has(item.id)), '其他任务')
    } else {
      const stage = { ...group, number: index + 1 }
      if (!stage.tasks.length && source?.kind === 'sales_order') emptyStages.push(stage)
      else add(stage, stage.tasks)
    }
  }
  const lists = { pending: [], history: [], blocked: [] }
  for (const group of groups) {
    for (const item of group.tasks) lists[taskProgressTab(item)].push(item)
  }
  for (const rows of [lists.pending, lists.blocked]) {
    rows.sort((a, b) => Number(b.current) - Number(a.current))
  }
  // A task may have ended before the system recorded completion times.
  lists.history.sort((a, b) =>
    Number(b.completed_at != null) - Number(a.completed_at != null) ||
    (b.completed_at ?? 0) - (a.completed_at ?? 0) || b.id - a.id
  )
  return { groups, emptyStages, tasks: model.tasks, lists }
}
