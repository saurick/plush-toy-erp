import { WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { getWorkflowTaskEventStatusLabel } from '../../common/consts/workflowTaskStatusLabels.mjs'
import { isCriticalWorkflowTask } from '../../common/utils/workflowRouteRole.mjs'
import { statusTagColor } from './businessStatusTone.mjs'
import { isWorkflowApprovalTask } from './workflowTaskActionContract.mjs'
import { getWorkflowTaskDueStatus, isEscalatedWorkflowTask, isHighPriorityWorkflowTask } from './workflowDashboardStats.mjs'

const TASK_STATUS_META = Object.freeze({
  [WorkflowTaskStatus.READY]: { label: '可执行', color: statusTagColor('task', WorkflowTaskStatus.READY) },
  [WorkflowTaskStatus.BLOCKED]: { label: '阻塞', color: statusTagColor('task', WorkflowTaskStatus.BLOCKED) },
  [WorkflowTaskStatus.REJECTED]: { label: '退回', color: statusTagColor('task', WorkflowTaskStatus.REJECTED) },
  [WorkflowTaskStatus.WITHDRAWN]: { label: '已撤回', color: statusTagColor('task', WorkflowTaskStatus.WITHDRAWN) },
  [WorkflowTaskStatus.DONE]: { label: '已完成', color: statusTagColor('task', WorkflowTaskStatus.DONE) },
})

const TASK_DUE_RISK_META = Object.freeze({
  overdue: { key: 'overdue', label: '逾期', color: 'red' },
  due_soon: { key: 'due_soon', label: '即将到期', color: 'orange' },
})

export function getTaskStatusKey(task = {}) {
  return String(task.task_status_key || '').trim()
}

export function getWorkflowTaskStatusMeta(task = {}) {
  const key = getTaskStatusKey(task)
  return (
    TASK_STATUS_META[key] || {
      label: key ? '未知状态' : '未知',
      color: 'default',
    }
  )
}

export function getWorkflowTaskStatusRiskTags(task = {}, nowMs = Date.now()) {
  const statusMeta = getWorkflowTaskStatusMeta(task)
  const tags = [{ key: 'status', ...statusMeta }]
  const dueRiskMeta = TASK_DUE_RISK_META[getWorkflowTaskDueStatus(task, nowMs)]
  if (dueRiskMeta) tags.push(dueRiskMeta)
  return tags
}

export function getWorkflowTaskBoardRiskTags(task) {
  const tags = []
  if (isHighPriorityWorkflowTask(task)) tags.push({ key: 'priority', label: '高优先级', color: 'orange' })
  if (isCriticalWorkflowTask(task)) {
    tags.push({ key: 'critical', label: '关键路径', color: 'orange' })
  }
  if (Number(task.urge_count) > 0) tags.push({ key: 'urged', label: '已催办', color: 'orange' })
  if (isEscalatedWorkflowTask(task)) tags.push({ key: 'escalated', label: '已升级', color: 'red' })
  return tags
}

export function taskBoardStatusTags(task, nowMs, riskLane) {
  const [status, ...warnings] = getWorkflowTaskStatusRiskTags(task, nowMs)
  warnings.push(...getWorkflowTaskBoardRiskTags(task).filter((tag) => riskLane || tag.key === 'critical'))
  const ready = task.task_status_key === WorkflowTaskStatus.READY
  const approval = ready && isWorkflowApprovalTask(task)
  if (ready && !approval && warnings.length) return warnings
  const label = approval ? '待审批' : getWorkflowTaskEventStatusLabel(task.task_status_key) || status.label
  return [{ ...status, label }, ...warnings]
}
