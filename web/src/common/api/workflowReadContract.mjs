import { rpcContractError } from '../utils/rpcError.js'
import { WorkflowTaskStatus } from '../consts/statuses.generated.mjs'
import { requireRpcData as dataOf } from '../utils/jsonRpc.js'

const WORKFLOW_TASK_STATUS_KEYS = new Set(Object.values(WorkflowTaskStatus))

export function requireWorkflowTaskResponse(result, taskID) {
  const { task } = dataOf(result)
  if (
    task?.id !== taskID ||
    !Number.isSafeInteger(task.version) ||
    task.version <= 0 ||
    !WORKFLOW_TASK_STATUS_KEYS.has(task.task_status_key)
  ) {
    throw rpcContractError(result, '任务详情暂不可用，请重试')
  }
  return task
}

export function workflowTaskEventsRequest(taskId, options = {}) {
  const normalizedTaskId = Number(taskId)
  if (!Number.isSafeInteger(normalizedTaskId) || normalizedTaskId <= 0) {
    throw new Error('任务轨迹参数无效')
  }
  const {
    limit = 100,
    beforeEventId = 0,
    scope = 'task',
    ...requestOptions
  } = options
  const normalizedLimit = Number(limit)
  const normalizedCursor = Number(beforeEventId)
  if (
    !Number.isSafeInteger(normalizedLimit) ||
    normalizedLimit < 1 ||
    normalizedLimit > 100 ||
    !Number.isSafeInteger(normalizedCursor) ||
    normalizedCursor < 0 ||
    !['task', 'flow'].includes(scope)
  ) {
    throw new Error('任务轨迹参数无效')
  }
  return {
    params: {
      task_id: normalizedTaskId,
      limit: normalizedLimit,
      ...(scope === 'flow' ? { scope } : {}),
      ...(normalizedCursor ? { before_event_id: normalizedCursor } : {}),
    },
    requestOptions,
    scope,
    limit: normalizedLimit,
    beforeEventId: normalizedCursor,
  }
}

export function requireWorkflowTaskEventsResponse(result, request) {
  const data = dataOf(result)
  if (!Array.isArray(data?.items) || typeof data?.truncated !== 'boolean') {
    throw rpcContractError(result, '本任务处理记录返回格式无效')
  }
  let previousId = request.beforeEventId || Number.MAX_SAFE_INTEGER
  for (const item of data.items) {
    if (
      !Number.isSafeInteger(item?.id) ||
      item.id <= 0 ||
      item.id >= previousId
    ) {
      throw rpcContractError(result, '本任务处理记录返回格式无效')
    }
    previousId = item.id
    if (
      request.scope === 'flow' &&
      (!Number.isSafeInteger(item.task_id) ||
        item.task_id <= 0 ||
        item.task?.id !== item.task_id ||
        typeof item.task?.task_name !== 'string' ||
        !item.task.task_name.trim() ||
        typeof item.task?.task_group !== 'string' ||
        typeof item.task?.owner_role_key !== 'string')
    ) {
      throw rpcContractError(result, '流程处理记录返回格式无效')
    }
  }
  if (
    data.items.length > request.limit ||
    (data.truncated && data.items.length === 0)
  ) {
    throw rpcContractError(result, '本任务处理记录返回格式无效')
  }
  return { items: data.items, truncated: data.truncated }
}

export function workflowTaskHandlingChainRequest(
  taskId,
  { view = 'task', offset = 0, sourceKey = '', ...options } = {}
) {
  if (!Number.isSafeInteger(taskId) || taskId <= 0) {
    throw new Error('任务参数无效')
  }
  if (!['task', 'order'].includes(view)) {
    throw new Error('任务链查看范围无效')
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('任务链分页条件无效')
  }
  if (typeof sourceKey !== 'string' || sourceKey.length > 64 || (sourceKey && view !== 'order')) {
    throw new Error('任务链来源范围无效')
  }
  return {
    params: { task_id: taskId, view, ...(offset ? { offset } : {}), ...(sourceKey ? { source_key: sourceKey } : {}) },
    options,
  }
}

export function requireWorkflowTaskHandlingChainResponse(result, { view = 'task', source_key: sourceKey = '' } = {}) {
  const data = dataOf(result)
  if (
    !Array.isArray(data?.items) ||
    data.items.length > 100 ||
    typeof data.truncated !== 'boolean' ||
    !data.items.every(
      (item) =>
        Number.isSafeInteger(item?.id) &&
        item.id > 0 &&
        typeof item.task_name === 'string' &&
        ['ready', 'blocked', 'done', 'rejected', 'withdrawn'].includes(
          item.task_status_key
        ) &&
        (item.completed_at == null || Number.isSafeInteger(item.completed_at)) &&
        typeof item.owner_role_key === 'string'
    )
  ) {
    throw rpcContractError(result, '任务链返回格式无效')
  }
  if (view === 'order') {
    const { sources, source_key: active } = data
    if (
      !Array.isArray(sources) ||
      !sources.length ||
      !sources.every((source) => typeof source?.key === 'string' && source.key && typeof source.no === 'string' &&
        ['sales_order', 'purchase_order', 'production_order', 'source'].includes(source.kind)) ||
      new Set(sources.map((source) => source.key)).size !== sources.length ||
      (sourceKey && active !== sourceKey) ||
      (active === ''
        ? sources.length < 2 || data.items.length > 0 || data.truncated
        : !sources.some((source) => source.key === active))
    ) {
      throw rpcContractError(result, '任务链来源范围返回格式无效')
    }
  }
  return data
}
