export function taskLinkID(value) {
  if (!/^[1-9]\d*$/u.test(String(value ?? ''))) return null
  const id = Number(value)
  return Number.isSafeInteger(id) ? id : null
}

export function workflowTaskLinkPath(id) {
  const taskID = taskLinkID(id)
  return taskID ? `/task-link/${taskID}` : ''
}

export function isWorkflowTaskLinkPath(path) {
  const match = /^\/task-link\/([1-9]\d*)$/u.exec(path || '')
  return Boolean(match && taskLinkID(match[1]))
}
