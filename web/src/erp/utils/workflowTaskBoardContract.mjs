import { WorkCenterPaginationPolicy } from '../../common/consts/policies.generated.mjs'
import { WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { getBusinessDocumentTypeKey } from '../config/businessModules.mjs'

export const WORKFLOW_TASK_BOARD_LANE_KEYS = Object.freeze([
  'actionable',
  'exception',
  'due',
  'finished',
])

const WORKFLOW_TASK_BOARD_STATUS_KEYS_BY_LANE = Object.freeze({
  all: new Set(Object.values(WorkflowTaskStatus)),
  actionable: new Set([WorkflowTaskStatus.READY]),
  exception: new Set([WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED]),
  due: new Set([WorkflowTaskStatus.READY]),
  finished: new Set([WorkflowTaskStatus.DONE, WorkflowTaskStatus.REJECTED, WorkflowTaskStatus.WITHDRAWN]),
})

function isNonNegativeSafeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function invalidTaskBoardResponse() {
  throw Object.assign(new Error('任务列表暂时无法显示，请刷新后重试'), {
    isInvalidResponse: true,
  })
}

export function workflowTaskDocumentKey(task) {
  return Number.isSafeInteger(task?.source_id) && task.source_id > 0 && task.source_type
    ? JSON.stringify([getBusinessDocumentTypeKey(task.source_type), task.source_id])
    : ''
}

export function requireWorkflowTaskDocumentResponse(response, request) {
  const { document_view: view, document_offset: offset = 0, limit } = request
  const statuses = WORKFLOW_TASK_BOARD_STATUS_KEYS_BY_LANE[
    view === 'groups' ? 'all' : view === 'history' ? 'finished' : 'exception'
  ]
  if (
    !isNonNegativeSafeInteger(response?.snapshot_at) ||
    !isNonNegativeSafeInteger(response?.total) ||
    !Array.isArray(response?.rows) ||
    response.rows.length !== Math.min(limit, Math.max(0, response.total - offset))
  ) return invalidTaskBoardResponse()

  const ids = new Set()
  for (const row of response.rows) {
    const task = row?.task
    const source = workflowTaskDocumentKey(task)
    const key = view === 'groups' && source ? source : task?.id
    if (
      !Number.isSafeInteger(task?.id) || task.id <= 0 ||
      !statuses.has(task.task_status_key) ||
      ids.has(key) ||
      !Number.isSafeInteger(row.task_count) || row.task_count < 1 ||
      ((view !== 'groups' || !source) && row.task_count !== 1)
    ) return invalidTaskBoardResponse()
    ids.add(key)
  }
  return response
}

export function requireWorkflowTaskBoardResponse(response, request = {}) {
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    return invalidTaskBoardResponse()
  }
  if (request.progress_view) {
    const valid = isNonNegativeSafeInteger(response.snapshot_at) && isNonNegativeSafeInteger(response.total) &&
      Array.isArray(response.assignees) && Array.isArray(response.rows) && response.rows.length <= request.limit && response.rows.length <= response.total &&
      new Set(response.rows.map((row) => row?.task?.id)).size === response.rows.length &&
      ['open', 'due', 'unassigned', 'exception', 'finished'].every((key) => isNonNegativeSafeInteger(response.counts?.[key])) &&
      response.rows.every((row) => Number.isSafeInteger(row?.task?.id) && row.task.id > 0 &&
        (request.progress_view === 'finished' ? WORKFLOW_TASK_BOARD_STATUS_KEYS_BY_LANE.finished.has(row.task.task_status_key) : [WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(row.task.task_status_key)) &&
        (!request.owner_role_key || request.owner_role_key === row.task.owner_role_key) &&
        Number.isSafeInteger(row.task_count) && row.task_count > 0 && (row.date == null || isNonNegativeSafeInteger(row.date)))
    return valid ? response : invalidTaskBoardResponse()
  }
  if (
    !isNonNegativeSafeInteger(response.snapshot_at) ||
    !isNonNegativeSafeInteger(response.total) ||
    !response.counts ||
    typeof response.counts !== 'object' ||
    Array.isArray(response.counts) ||
    !Array.isArray(response.lanes) ||
    !Array.isArray(response.source_types) ||
    !Array.isArray(response.owner_role_keys)
  ) {
    return invalidTaskBoardResponse()
  }

  const counts = WORKFLOW_TASK_BOARD_LANE_KEYS.map(
    (key) => response.counts[key]
  )
  if (
    counts.some((count) => !isNonNegativeSafeInteger(count)) ||
    counts.reduce((sum, count) => sum + count, 0) !== response.total ||
    ((request.todo_only === true || request.status === 'open') && response.counts.finished !== 0)
  ) {
    return invalidTaskBoardResponse()
  }

  const requestedLaneKey = String(request.lane_key || '').trim()
  const expectedLaneKeys = requestedLaneKey
    ? [requestedLaneKey]
    : WORKFLOW_TASK_BOARD_LANE_KEYS
  if (
    expectedLaneKeys.some(
      (key) => key !== 'all' && !WORKFLOW_TASK_BOARD_LANE_KEYS.includes(key)
    ) ||
    response.lanes.length !== expectedLaneKeys.length
  ) {
    return invalidTaskBoardResponse()
  }

  const requestedLimit = Number(request.limit)
  const expectedLimit = Number.isSafeInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), WorkCenterPaginationPolicy.maxPageSize)
    : Number.NaN
  const expectedOffset = Number(request.offset || 0)
  const seenLaneKeys = new Set()
  for (const lane of response.lanes) {
    const key = String(lane?.key || '').trim()
    if (
      !lane ||
      typeof lane !== 'object' ||
      !expectedLaneKeys.includes(key) ||
      seenLaneKeys.has(key) ||
      !isNonNegativeSafeInteger(lane.total) ||
      lane.total !== (key === 'all' ? response.total : response.counts[key]) ||
      !isNonNegativeSafeInteger(lane.limit) ||
      !isNonNegativeSafeInteger(lane.offset) ||
      (Number.isSafeInteger(expectedLimit) && lane.limit !== expectedLimit) ||
      (Number.isSafeInteger(expectedOffset) &&
        lane.offset !== expectedOffset) ||
      !Array.isArray(lane.tasks) ||
      lane.tasks.length > lane.limit ||
      lane.tasks.some((task) => {
        if (!task || typeof task !== 'object' || Array.isArray(task)) {
          return true
        }
        return (
          !Number.isSafeInteger(task.id) ||
          task.id <= 0 ||
          !Number.isSafeInteger(task.version) ||
          task.version <= 0 ||
          (request.todo_only === true && ![WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(task.task_status_key)) ||
          !WORKFLOW_TASK_BOARD_STATUS_KEYS_BY_LANE[key].has(
            task.task_status_key
          )
        )
      })
    ) {
      return invalidTaskBoardResponse()
    }
    seenLaneKeys.add(key)
  }
  if (expectedLaneKeys.some((key) => !seenLaneKeys.has(key))) {
    return invalidTaskBoardResponse()
  }

  const normalizedSourceTypes = response.source_types.map((sourceType) =>
    String(sourceType || '').trim()
  )
  if (
    normalizedSourceTypes.some((sourceType) => !sourceType) ||
    new Set(normalizedSourceTypes).size !== normalizedSourceTypes.length
  ) {
    return invalidTaskBoardResponse()
  }

  const normalizedOwnerRoleKeys = response.owner_role_keys.map((roleKey) =>
    String(roleKey || '').trim()
  )
  if (
    normalizedOwnerRoleKeys.some((roleKey) => !roleKey) ||
    new Set(normalizedOwnerRoleKeys).size !== normalizedOwnerRoleKeys.length
  ) {
    return invalidTaskBoardResponse()
  }

  return response
}
