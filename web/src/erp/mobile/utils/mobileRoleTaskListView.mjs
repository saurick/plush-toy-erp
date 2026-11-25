import { buildMobileTaskListForRole } from '../../utils/mobileTaskView.mjs'
import {
  MOBILE_ROLE_TASK_VIEW_KEYS,
  resolveMobileRoleTaskViewState,
} from '../../utils/mobileTaskQueries.mjs'
import {
  MOBILE_TASK_FILTER_KEYS,
  TERMINAL_TASK_STATUS_KEYS,
  isTaskAlerted,
  isTaskBlockedProgress,
  isTaskDueSoon,
  isTaskHighPriority,
  isTaskReadyProgress,
} from './mobileRoleTaskModel.mjs'

const TASK_FILTERS = {
  [MOBILE_TASK_FILTER_KEYS.ALERT]: isTaskAlerted,
  [MOBILE_TASK_FILTER_KEYS.DUE_SOON]: isTaskDueSoon,
  [MOBILE_TASK_FILTER_KEYS.HIGH_PRIORITY]: isTaskHighPriority,
  [MOBILE_TASK_FILTER_KEYS.BLOCKED]: isTaskBlockedProgress,
  [MOBILE_TASK_FILTER_KEYS.BLOCKED_OR_HIGH_PRIORITY]: (task) =>
    isTaskBlockedProgress(task) || isTaskHighPriority(task),
  [MOBILE_TASK_FILTER_KEYS.READY]: isTaskReadyProgress,
}

export function mobileTaskShortcutDueChange(previous, next, overdueKey) {
  if (previous !== overdueKey && next !== overdueKey) return undefined
  return { due: next === overdueKey ? 'overdue' : '' }
}

export function projectMobileRoleTaskView(viewKey, { items, server_time: serverTime }, roleKey) {
  const history = viewKey === MOBILE_ROLE_TASK_VIEW_KEYS.HISTORY
  const tasks = buildMobileTaskListForRole(items, roleKey, {
    nowMs: serverTime * 1000,
    preserveServerOrder: !history,
  })
  return history || viewKey === MOBILE_ROLE_TASK_VIEW_KEYS.TODO
    ? tasks.filter((task) => TERMINAL_TASK_STATUS_KEYS.has(task.task_status_key) === history)
    : tasks
}

export function filterMobileRoleTaskView(items, filterKey) {
  return Object.hasOwn(TASK_FILTERS, filterKey) ? items.filter(TASK_FILTERS[filterKey]) : items
}

export function buildMobileRoleTaskLists({ slots, roleKey }) {
  const project = (key) => projectMobileRoleTaskView(key, slots[key], roleKey)
  return {
    activeTasks: project(MOBILE_ROLE_TASK_VIEW_KEYS.TODO),
    doneTasks: project(MOBILE_ROLE_TASK_VIEW_KEYS.HISTORY),
    riskTasks: project(MOBILE_ROLE_TASK_VIEW_KEYS.RISK),
    approvalTasks: project(MOBILE_ROLE_TASK_VIEW_KEYS.APPROVAL),
  }
}

export function buildMobileRoleTaskListView({
  lists,
  viewKey,
  filterKey,
  selectedTaskID,
  countSummary,
  canViewApprovalInbox,
  isAdminReview,
}) {
  const activeTaskViewState = resolveMobileRoleTaskViewState({
    viewKey,
    todoTasks: lists.activeTasks,
    historyTasks: lists.doneTasks,
    riskTasks: lists.riskTasks,
    approvalTasks: lists.approvalTasks,
    selectedTaskID,
  })
  const filteredTasks = filterMobileRoleTaskView(activeTaskViewState.tasks, filterKey)
  const authoritativeTaskCounts = countSummary?.counts || null
  const riskScope = countSummary?.risk_scope || 'role'
  const filterItems = [
    {
      key: MOBILE_TASK_FILTER_KEYS.ALL,
      label: '全部',
      count: authoritativeTaskCounts?.todo ?? null,
    },
    ...(canViewApprovalInbox
      ? [
          {
            key: MOBILE_TASK_FILTER_KEYS.APPROVAL,
            label: '审批',
            ariaLabel: isAdminReview ? '待审批' : '待我审批',
            count: authoritativeTaskCounts?.approval ?? null,
          },
        ]
      : []),
    {
      key: MOBILE_TASK_FILTER_KEYS.RISK,
      label: riskScope === 'supervised' ? '跨岗风险' : '风险',
      count: authoritativeTaskCounts?.risk ?? null,
    },
    {
      key: MOBILE_TASK_FILTER_KEYS.OVERDUE,
      label: '超时',
      count: authoritativeTaskCounts?.overdue ?? null,
    },
  ]
  return {
    ...lists,
    activeTaskViewState,
    filteredTasks,
    filterItems,
    authoritativeTaskCounts,
    riskScope,
  }
}
