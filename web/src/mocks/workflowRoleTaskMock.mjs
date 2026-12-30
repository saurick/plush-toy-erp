import { isWorkflowApprovalTask } from '../erp/utils/workflowTaskActionContract.mjs'
import { buildWorkflowTaskDocumentPageMock, matchesWorkflowTaskMockListFilters } from './workflowTaskBoardMock.mjs'

const WORKFLOW_ROLE_TASK_VIEW_KEYS = new Set([
  'todo',
  'history',
  'risk',
  'approval',
])
const WORKFLOW_ROLE_TASK_QUERY_KEYS = new Set([
  'view_key',
  'role_key',
  'limit',
  'cursor',
  'document_view',
  'document_anchor',
  'document_offset',
  'keyword',
  'status_key',
  'sort_key',
  'due',
  'source_type',
  'period',
  'date_from',
  'date_to',
  'module_key',
  'stage_key',
  'route_role',
  'chain_key',
  'assignee',
])
const WORKFLOW_TASK_STATUS_KEYS = new Set([
  'ready',
  'blocked',
  'done',
  'rejected',
  'withdrawn',
])

function normalizedText(value) {
  return String(value ?? '').trim()
}

function encodeCursor(beforeID, snapshotAt) {
  return `mock-role-task:${snapshotAt}:${beforeID}`
}

function decodeCursor(cursor, snapshotAt) {
  const normalizedCursor = normalizedText(cursor)
  if (!normalizedCursor) return { beforeID: 0, snapshotAt }
  const match = /^mock-role-task:(\d+):(\d+)$/u.exec(normalizedCursor)
  if (!match) throw new TypeError('invalid workflow role task cursor')
  const cursorSnapshotAt = Number(match[1])
  const beforeID = Number(match[2])
  if (
    !Number.isSafeInteger(cursorSnapshotAt) ||
    cursorSnapshotAt <= 0 ||
    !Number.isSafeInteger(beforeID) ||
    beforeID <= 0
  ) {
    throw new TypeError('invalid workflow role task cursor')
  }
  return { beforeID, snapshotAt: cursorSnapshotAt }
}

function requireQuery(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw new TypeError('invalid workflow role task query')
  }
  for (const key of Object.keys(params)) {
    if (!WORKFLOW_ROLE_TASK_QUERY_KEYS.has(key)) {
      throw new TypeError('invalid workflow role task query')
    }
  }
  const viewKey = normalizedText(params.view_key)
  const roleKey = normalizedText(params.role_key)
  if (
    !WORKFLOW_ROLE_TASK_VIEW_KEYS.has(viewKey) ||
    !roleKey ||
    roleKey !== params.role_key ||
    !Number.isSafeInteger(params.limit) ||
    params.limit < 1 ||
    params.limit > 100 ||
    (Object.hasOwn(params, 'cursor') &&
      (!params.cursor || normalizedText(params.cursor) !== params.cursor))
  ) {
    throw new TypeError('invalid workflow role task query')
  }
  return { viewKey, roleKey, limit: params.limit, cursor: params.cursor || '' }
}

function isRiskTask(task, snapshotAt) {
  const payload =
    task?.payload && typeof task.payload === 'object' ? task.payload : {}
  const dueAt = Number(task?.due_at || 0)
  return Boolean(
    task.task_status_key === 'blocked' ||
      (Number.isSafeInteger(dueAt) && dueAt > 0 && dueAt < snapshotAt) ||
      Number(task?.priority || 0) >= 3 ||
      task?.critical_path === true ||
      payload.critical_path === true ||
      Number(task?.urge_count || 0) > 0 ||
      Number(task?.escalated_at || 0) > 0
  )
}

export function buildWorkflowRoleTaskPageMock({
  tasks = [],
  params = {},
  snapshotAt,
  adminID = 0,
  crossRoleRiskAllowed = false,
  includeCounts = false,
} = {}) {
  const query = requireQuery(params)
  const initialSnapshotAt = Number(snapshotAt)
  if (!Number.isSafeInteger(initialSnapshotAt) || initialSnapshotAt <= 0) {
    throw new TypeError('workflow role task mock requires snapshot_at')
  }
  const cursor = decodeCursor(query.cursor, initialSnapshotAt)
  const normalizedTasks = Array.isArray(tasks) ? tasks : []
  for (const task of normalizedTasks) {
    if (
      !task ||
      !Number.isSafeInteger(task.id) ||
      task.id <= 0 ||
      !WORKFLOW_TASK_STATUS_KEYS.has(task.task_status_key)
    ) {
      throw new TypeError('unsupported workflow task in role view')
    }
  }

  const roleCanSee = (task, viewKey) =>
    (viewKey === 'risk' && crossRoleRiskAllowed) ||
    normalizedText(task.owner_role_key) === query.roleKey ||
    (Number.isSafeInteger(adminID) && adminID > 0 && Number(task.assignee_id || 0) === adminID)

  const visibleForView = (viewKey, beforeID = 0) =>
    normalizedTasks
      .filter((task) => !beforeID || task.id < beforeID)
      .filter((task) => roleCanSee(task, viewKey))
      .filter((task) => {
        if (viewKey === 'todo') {
          return ['ready', 'blocked'].includes(task.task_status_key)
        }
        if (viewKey === 'history') {
          return ['done', 'rejected', 'withdrawn'].includes(
            task.task_status_key
          )
        }
        if (viewKey === 'approval') {
          return (
            ['ready', 'blocked'].includes(task.task_status_key) &&
            isWorkflowApprovalTask(task)
          )
        }
        return (
          ['ready', 'blocked'].includes(task.task_status_key) &&
          isRiskTask(task, cursor.snapshotAt)
        )
      })

  const visible = visibleForView(query.viewKey, cursor.beforeID)
    .filter((task) => matchesWorkflowTaskMockListFilters(task, params, cursor.snapshotAt))
    .sort((left, right) => {
      if (query.viewKey === 'history') {
        const delta = Number(right.completed_at || 0) - Number(left.completed_at || 0)
        if (delta) return delta
      } else if (params.sort_key === 'due') {
        const delta = (left.due_at || Infinity) - (right.due_at || Infinity)
        if (delta) return delta
      } else if (['newest', 'oldest'].includes(params.sort_key)) {
        const delta = Number(right.created_at || 0) - Number(left.created_at || 0)
        if (delta) return params.sort_key === 'oldest' ? -delta : delta
      }
      return right.id - left.id
    })

  if (params.document_view) {
    return buildWorkflowTaskDocumentPageMock({
      candidates: visible,
      visibleTasks: normalizedTasks.filter((task) => {
        if (!roleCanSee(task, query.viewKey)) return false
        if (query.viewKey === 'approval') return isWorkflowApprovalTask(task)
        if (query.viewKey === 'risk' && !roleCanSee(task, 'todo')) {
          return ['ready', 'blocked'].includes(task.task_status_key) && isRiskTask(task, cursor.snapshotAt)
        }
        return true
      }),
      params,
      snapshotAt: cursor.snapshotAt,
    })
  }

  const hasMore = visible.length > query.limit
  const items = visible.slice(0, query.limit)
  const nextCursor =
    hasMore && items.length > 0
      ? encodeCursor(items.at(-1).id, cursor.snapshotAt)
      : ''
  const counts =
    includeCounts && !query.cursor
      ? (() => {
          const roleVisibleTasks = normalizedTasks.filter((task) => roleCanSee(task, 'todo') && matchesWorkflowTaskMockListFilters(task, params, cursor.snapshotAt))
          const ready = roleVisibleTasks.filter(
            (task) => task.task_status_key === 'ready'
          ).length
          const blocked = roleVisibleTasks.filter(
            (task) => task.task_status_key === 'blocked'
          ).length
          const done = roleVisibleTasks.filter(
            (task) => task.task_status_key === 'done'
          ).length
          const rejected = roleVisibleTasks.filter(
            (task) => task.task_status_key === 'rejected'
          ).length
          const withdrawn = roleVisibleTasks.filter(
            (task) => task.task_status_key === 'withdrawn'
          ).length
          const todo = ready + blocked
          const history = done + rejected + withdrawn
          const riskTasks = visibleForView('risk').filter((task) => matchesWorkflowTaskMockListFilters(task, params, cursor.snapshotAt))
          return {
            approval: visibleForView('approval').filter((task) => matchesWorkflowTaskMockListFilters(task, params, cursor.snapshotAt)).length,
            blocked,
            done,
            history,
            overdue: riskTasks.filter((task) => {
              const dueAt = Number(task?.due_at || 0)
              return (
                Number.isSafeInteger(dueAt) &&
                dueAt > 0 &&
                dueAt < cursor.snapshotAt
              )
            }).length,
            ready,
            rejected,
            risk: riskTasks.length,
            todo,
            total: todo + history,
            withdrawn,
          }
        })()
      : null
  return {
    items,
    next_cursor: nextCursor,
    has_more: hasMore,
    server_time: cursor.snapshotAt,
    ...(counts
      ? {
          counts,
          status_counts: visibleForView(query.viewKey)
            .filter((task) => matchesWorkflowTaskMockListFilters(task, { ...params, status_key: '' }, cursor.snapshotAt))
            .reduce((statusCounts, task) => ({ ...statusCounts, [task.task_status_key]: (statusCounts[task.task_status_key] || 0) + 1 }), {}),
          risk_scope: crossRoleRiskAllowed ? 'supervised' : 'role',
        }
      : {}),
  }
}
