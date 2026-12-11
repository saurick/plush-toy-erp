import { WorkflowTaskStatus } from './statuses.generated.mjs'

const TASK_STATUS_LABELS = Object.freeze({
  [WorkflowTaskStatus.READY]: '待处理',
  [WorkflowTaskStatus.BLOCKED]: '已阻塞',
  [WorkflowTaskStatus.DONE]: '已完成',
  [WorkflowTaskStatus.REJECTED]: '已退回',
  [WorkflowTaskStatus.WITHDRAWN]: '已撤回',
})

export function getWorkflowTaskEventStatusLabel(statusKey) {
  return TASK_STATUS_LABELS[String(statusKey ?? '').trim()] || ''
}
