import { presentWorkflowTaskEvent } from './workflowTaskEventPresentation.mjs'
import { isWorkflowApprovalTask } from './workflowTaskActionContract.mjs'

// 关联范围由服务端限定。同名任务和同一办理人的不同任务仍按任务 ID 区分。
export function isRelatedTaskEvent(event, task) {
  return event.task_id !== task.id
}

export function buildWorkflowTaskFlowEventItems({
  events = [],
  task = {},
  scope = 'flow',
}) {
  return events.map((event, index) => {
    const source = scope === 'flow' ? event.task : task
    return {
      ...presentWorkflowTaskEvent(event, {
        index,
        task: source,
        approvalTask: isWorkflowApprovalTask(source),
      }),
      isRelated: scope === 'flow' && isRelatedTaskEvent(event, task),
      taskName: source.task_name,
    }
  })
}
