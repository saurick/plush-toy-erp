import { presentWorkflowTaskEvent } from './workflowTaskEventPresentation.mjs'
import { isWorkflowApprovalTask } from './workflowTaskActionContract.mjs'
import { isTerminalWorkflowTask } from './workflowTaskLifecycle.mjs'

export const WORKFLOW_TASK_RECEIPT_OUTCOMES = Object.freeze({
  CONFIRMED: 'confirmed',
  RECORDED: 'recorded',
  UNKNOWN: 'unknown',
  FAILED: 'failed',
})

export function getWorkflowTaskReceiptOutcome({ task, receipt, businessResultReady = false } = {}) {
  if (!task) return null
  if (receipt) return receipt.status ?? WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED
  if (businessResultReady) return WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED
  return isTerminalWorkflowTask(task) ? WORKFLOW_TASK_RECEIPT_OUTCOMES.RECORDED : null
}

export function getWorkflowTaskReceiptRetryLabel(outcome) {
  return outcome === WORKFLOW_TASK_RECEIPT_OUTCOMES.FAILED ? '重试提交' : '重新确认结果'
}

const RESULT_EVENTS = new Set(['status_changed', 'reassigned', 'unassigned', 'urge_task', 'urge_role', 'urge_assignee', 'escalate_to_pmc', 'escalate_to_boss', 'process_resumed', 'recovery_withdrawn', 'source_cancelled_withdrawal'])

// Housekeeping and refreshed snapshots cannot replace the actual handling result.
export function workflowTaskRecordedResult(task, events = []) {
  const event = events.filter((item) => RESULT_EVENTS.has(item?.event_type))
    .sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0]
  return event ? presentWorkflowTaskEvent(event, { approvalTask: isWorkflowApprovalTask(task), task }) : null
}
