import { ProcessNodeType, WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'
import { getRoleDisplayName } from '../../utils/roleKeys.mjs'
import { formatWorkflowTaskEventTime, presentWorkflowTaskEvent } from '../../utils/workflowTaskEventPresentation.mjs'
import { isWorkflowApprovalTask } from '../../utils/workflowTaskActionContract.mjs'
import { buildTrackingStageModel, MATERIAL_REVIEW_TRACKING_KIND } from '../../utils/workflowTracking.mjs'

export function elapsedSeconds(start, end) {
  return Number.isSafeInteger(start) && start > 0 && Number.isSafeInteger(end) && end >= start ? end - start : null
}

export function durationText(seconds) {
  if (seconds == null) return ''
  if (seconds < 60) return '不足 1 分钟'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [hours && `${hours} 小时`, minutes && `${minutes} 分钟`].filter(Boolean).join(' ')
}

export function timedTrackingStages(data) {
  const model = buildTrackingStageModel(data)
  if (!model) return null
  const material = data.summary.kind === MATERIAL_REVIEW_TRACKING_KIND
  const items = model.items.map((step) => {
    const node = data.nodes.find((entry) => entry.id === step.id)
    const tasks = data.tasks.filter((task) => material
      ? task.task_group === `engineering_material_${step.id}`
      : task.node_instance_id === step.id)
    const byID = new Map(tasks.map((task) => [task.task_id, task]))
    const events = data.events.filter((event) => byID.has(event.task_id)).reverse()
    const records = events.map((event) => {
      const task = byID.get(event.task_id)
      return presentWorkflowTaskEvent(event, { task, approvalTask: node?.node_type === ProcessNodeType.APPROVAL || isWorkflowApprovalTask(task) })
    })
    const roles = [...new Set(tasks.map((task) => getRoleDisplayName(task.owner_role_key)).filter(Boolean))]
    const owners = tasks.filter((task) => data.summary.current_tasks.some((current) => current.task_id === task.task_id))
    const role = roles.join('、') || (step.id === 'submit' ? getRoleDisplayName(data.summary.initiator_role_key) : '')
    const person = step.current ? owners.map((task) => task.assignee_name || '未指定办理人').join('、') : step.actor
    const automated = node && [ProcessNodeType.DOMAIN_COMMAND, ProcessNodeType.END].includes(node.node_type)
    const roleLabel = role || (automated ? '系统处理' : '岗位未记录')
    const start = material ? tasks[0]?.created_at : node?.started_at
    const end = step.completedAt ?? (material ? tasks[0]?.completed_at : null)
    const seconds = elapsedSeconds(start, step.current ? data.summary.snapshot_at : end)
    const rejected = events.filter((event) => event.event_type === 'status_changed' && event.to_status_key === WorkflowTaskStatus.REJECTED).length
    return {
      ...step,
      repeated: step.id === 'revision' || (node?.attempt > 1 && step.tone !== 'withdrawn'),
      seconds,
      records,
      startedAtLabel: step.startedAtLabel || (start > 0 ? formatWorkflowTaskEventTime(start) : ''),
      roleLabel,
      responsibility: [roleLabel, person].filter(Boolean).join(' · '),
      returns: Math.max(rejected, Number(step.tone === 'rejected')),
    }
  })
  const returns = items.reduce((total, step) => total + step.returns, 0)
  const repeated = items.filter((step) => step.repeated).length
  return {
    ...model,
    items,
    longest: Math.max(0, ...items.map((step) => step.seconds ?? 0)),
    loopLabel: returns && returns === repeated ? `退回重办 ×${returns}`
      : [returns && `退回 ×${returns}`, repeated && `重办 ×${repeated}`].filter(Boolean).join(' · '),
  }
}
