export const WORKFLOW_TASK_ACTION_STEPS = Object.freeze({
  action: '任务办理',
  context: '任务资料',
  related: '同单关联',
  history: '处理记录',
})

export const MOBILE_STEP_KEYS = Object.freeze({ context: 'detail', action: 'process', related: 'related', history: 'history' })

export const WORKFLOW_TASK_COLLABORATION_ACTIONS = Object.freeze({
  block: { label: '标记任务受阻', compact: '标记受阻', condition: '任务尚未结束，当前责任人有受阻操作权限时显示；点选原因即可标记，补充说明选填。' },
  resume: { label: '解除任务阻塞', compact: '解除阻塞', condition: '任务处于受阻状态且获准恢复时显示；处理说明选填，提交后恢复待处理。' },
  assign: { label: '转交任务', compact: '转交', condition: '后端允许改派且有转交权限时显示；去向和原因必填，仅调整办理人。' },
  urge: { label: '催办任务', compact: '催办', condition: '可催办但不能代为办理时显示；催办说明选填，提醒责任人，不改变业务结果。' },
})

export function workflowTaskPrimaryModes(actions = []) {
  return workflowTaskHandlingModes(actions).filter((key) =>
    !['block', 'blocked', 'resume', 'urge', 'assign'].includes(key)
  )
}

// Desktop and mobile use different action keys; ordering never adds permission.
export function orderWorkflowTaskActions({
  actions = [],
  approvalTask = false,
} = {}) {
  const allowed = [...new Set(actions)]
  const preferred = approvalTask
    ? ['complete', 'done', 'reject', 'rejected', 'resume']
    : ['complete', 'done', 'block', 'blocked', 'resume']
  const prioritized = preferred.filter((action) => allowed.includes(action))
  return [
    ...prioritized,
    ...allowed.filter((action) => !prioritized.includes(action)),
  ]
}

// Handling and follow-up share authorization, but handling never needs self-urging.
export function workflowTaskHandlingModes(actions = []) {
  const canHandle = actions.some((key) =>
    ['complete', 'done', 'block', 'blocked', 'reject', 'rejected', 'resume'].includes(key)
  )
  return [...new Set(actions)].filter((key) => key !== 'urge' || !canHandle)
}

// Source editors own completion and rejection; task controls only record coordination.
export function workflowTaskCollaborationModes(actions = []) {
  return orderWorkflowTaskActions({ actions: workflowTaskHandlingModes(actions) }).filter((key) =>
    ['block', 'resume', 'urge', 'assign'].includes(key)
  )
}

export function isWorkflowTaskActionReady({
  actionMode = '',
  actionReason = '',
  allowedActionModes = [],
  requireReason = false,
} = {}) {
  const normalizedMode = String(actionMode || '').trim()
  if (!normalizedMode || !allowedActionModes.includes(normalizedMode)) {
    return false
  }
  if (!requireReason) return true
  return Boolean(String(actionReason || '').trim())
}

export function getWorkflowTaskActionStepAvailability({ canHandle = false, canRelate = false } = {}) {
  return { action: canHandle, context: true, related: canRelate, history: true }
}
