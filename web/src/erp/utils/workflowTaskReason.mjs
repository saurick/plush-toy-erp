import { workflowTaskPayload } from './workflowTaskPayload.mjs'
import { WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'

function cleanText(value) {
  return String(value || '').trim()
}

export function getWorkflowFollowupFeedback(task = {}) {
  return task.task_group === 'business_followup' && task.task_status_key === WorkflowTaskStatus.DONE
    ? cleanText(workflowTaskPayload(task).feedback)
    : ''
}

export function getWorkflowTaskReasonMeta(task = {}) {
  const payload = workflowTaskPayload(task)
  const statusKey = cleanText(task.task_status_key)
  const blockedReason =
    cleanText(task.blocked_reason) || cleanText(payload.blocked_reason)
  const rejectedReason =
    cleanText(task.rejected_reason) || cleanText(payload.rejected_reason)
  const businessReason =
    cleanText(task.business_status_reason) ||
    cleanText(payload.business_status_reason)
  const handlingNote =
    cleanText(task.handling_note) || cleanText(payload.handling_note)
  const completionSummary =
    cleanText(task.completion_summary) || cleanText(payload.completion_summary)

  if (statusKey === WorkflowTaskStatus.WITHDRAWN) {
    return {
      kind: 'withdrawn',
      label: '撤回原因',
      value: blockedReason || businessReason,
    }
  }
  if (statusKey === WorkflowTaskStatus.REJECTED) {
    return {
      kind: 'rejected',
      label: '退回原因',
      value: rejectedReason || blockedReason || businessReason,
    }
  }
  if (statusKey === WorkflowTaskStatus.BLOCKED) {
    return {
      kind: 'blocked',
      label: '阻塞原因',
      value: blockedReason || rejectedReason || businessReason,
    }
  }
  const feedback = getWorkflowFollowupFeedback(task)
  if (feedback) return { kind: 'business', label: '处理结果', value: feedback }
  const handlingValue =
    statusKey === WorkflowTaskStatus.DONE
      ? handlingNote || completionSummary || businessReason
      : handlingNote || businessReason || completionSummary
  return {
    kind: handlingValue ? 'business' : '',
    label: '处理说明',
    value: handlingValue,
  }
}

export function getWorkflowTaskReason(task = {}) {
  return getWorkflowTaskReasonMeta(task).value
}

export function getWorkflowTaskReasonLabel(task = {}) {
  return getWorkflowTaskReasonMeta(task).label
}
