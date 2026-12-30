import { productionTaskHandling } from './productionTaskHandling.mjs'
import { mobileBusinessPath } from './businessTaskRoute.mjs'
import { getWorkflowTaskDisplayName } from './processRuntimePresentation.mjs'
import { workflowTaskBusinessSummary } from './workflowTaskBusinessSummary.mjs'

function localBusinessPath(value) {
  return typeof value === 'string' && /^\/(?:erp|m)\/[A-Za-z0-9/_?=&#.%:+-]+$/u.test(value)
}

export function workflowTaskBusinessReceipt(message, record = {}, metadata = {}) {
  return {
    message,
    recordID: Number.isSafeInteger(record?.id) && record.id > 0 ? record.id : null,
    ...workflowTaskBusinessSummary(record, metadata),
  }
}

export function taskScrollContainer(scope) {
  return scope?.closest?.('.erp-split-pane[data-erp-split-pane], .erp-admin-content')
}

export function taskHistoryState(history) {
  return history ? history.read() : typeof window !== 'undefined' ? window.history.state?.usr : null
}

function replaceTaskState(history, state) {
  if (history) history.write(state)
  else if (typeof window !== 'undefined') window.history.replaceState({ ...window.history.state, usr: state }, '')
}

export function workflowTaskEntryNavigation(task, entryPath, returnPath, adminID, returnSource = null, scope = null, history = null) {
  if (!Number.isSafeInteger(task?.id) || task.id <= 0 || !localBusinessPath(entryPath) || !localBusinessPath(returnPath)) return {}
  const container = taskScrollContainer(scope)
  const row = scope?.querySelector(`[data-task-id="${task.id}"]`)
  const returnPosition = container ? {
    scrollTop: container.scrollTop,
    rowIndex: row ? Array.from(row.parentElement.querySelectorAll(':scope > [data-task-id]')).indexOf(row) : 0,
    rowOffset: row ? row.getBoundingClientRect().top - container.getBoundingClientRect().top : null,
  } : null
  const returnListState = history || typeof window === 'undefined' ? null : Object.fromEntries(
    Object.entries(window.history.state || {}).filter(([key]) => key.startsWith('mobileRoleTasks') && !/(Draft|Reason|Quantity)$/u.test(key))
  )
  const progressOrigin = taskHistoryState(history)?.progressOrigin
  const fromWorkCenter = ['/erp/task-board', '/erp/business-dashboard', '/erp/dashboard'].includes(returnPath.split(/[?#]/u)[0])
  const origin = progressOrigin && progressOrigin.adminID === adminID && fromWorkCenter ? { progressOrigin } : {}
  const returnContext = { taskID: task.id, adminID, returnSource, returnPath, returnPosition, returnListState }
  replaceTaskState(history, { ...taskHistoryState(history), workflowTaskReturn: returnContext })
  return { state: { workflowTaskNavigation: {
    taskID: task.id,
    taskName: getWorkflowTaskDisplayName({ task_name: task.task_name || task.title || '办理任务' }).slice(0, 128),
    entryPath,
    returnPath,
    adminID,
    ...origin,
    returnSource,
    returnPosition,
    returnListState,
    productionHandling: productionTaskHandling(task, entryPath),
    returnHistoryIndex: history || typeof window === 'undefined' ? null : window.history.state?.idx ?? null,
  } } }
}

export function readWorkflowTaskNavigation(state, pathname, adminID) {
  const value = state?.workflowTaskNavigation
  if (!value || !Number.isSafeInteger(value.taskID) || value.taskID <= 0 || value.adminID !== adminID ||
    !localBusinessPath(value.entryPath) || !localBusinessPath(value.returnPath) || value.entryPath.split(/[?#]/u)[0] !== pathname) return null
  return value
}

export function workflowTaskNavigationState(state, navigation, entryPath) {
  return {
    ...state,
    ...(navigation && !state?.clearWorkflowTaskNavigation && !/^\/m\/[^/]+\/tasks(?:[?#]|$)/u.test(entryPath)
      ? { workflowTaskNavigation: { ...navigation, entryPath } }
      : {}),
  }
}

export function workflowTaskReturnNavigation(navigation, historyIndex, roleKey = '') {
  const { taskID, adminID, returnSource, returnPosition, returnListState, businessReceipt } = navigation || {}
  const fromIndex = navigation?.returnHistoryIndex
  const returnPath = roleKey ? mobileBusinessPath(navigation?.returnPath, roleKey) : navigation?.returnPath
  if (!businessReceipt && returnPath === navigation?.returnPath && localBusinessPath(returnPath) && Number.isSafeInteger(fromIndex) &&
      Number.isSafeInteger(historyIndex) && historyIndex > fromIndex) {
    return { to: fromIndex - historyIndex }
  }
  return { to: returnPath,
    options: { ...(businessReceipt ? { replace: true } : {}),
state: {
      clearWorkflowTaskNavigation: true,
      ...(navigation?.progressOrigin ? { progressOrigin: navigation.progressOrigin } : {}),
      workflowTaskReturn: { taskID, adminID, returnSource, returnPath, returnPosition, returnListState: returnListState ? { ...returnListState, mobileRoleTasksDepth: 0 } : null, businessReceipt },
    } } }
}

export function consumeWorkflowTaskReturn(taskID, adminID, history = null) {
  const state = taskHistoryState(history)
  if (state?.workflowTaskReturn?.taskID !== taskID || state.workflowTaskReturn.adminID !== adminID) return
  const { workflowTaskReturn: _consumed, ...usr } = state
  replaceTaskState(history, usr)
}

export function readWorkflowTaskReturn(state, adminID, source = null) {
  const value = state?.workflowTaskReturn
  if (!value || value.adminID !== adminID || !Number.isSafeInteger(value.taskID) || value.taskID <= 0) return null
  if (source && (value.returnSource?.source_type !== source.source_type || value.returnSource?.source_id !== source.source_id)) return null
  return value
}
