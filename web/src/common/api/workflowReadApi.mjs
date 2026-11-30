import { RpcDomain, RpcMethod } from '../consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE } from '../auth/auth.js'
import { ADMIN_BASE_PATH } from '../utils/adminRpc.js'
import { JsonRpc, requireRpcData as dataOf } from '../utils/jsonRpc.js'
import { requireWorkflowProcessContext } from './workflowProcessContext.mjs'
import {
  requireWorkflowTaskEventsResponse,
  requireWorkflowTaskHandlingChainResponse,
  requireWorkflowTaskResponse,
  workflowTaskEventsRequest,
  workflowTaskHandlingChainRequest,
} from './workflowReadContract.mjs'

const workflowRpc = new JsonRpc({
  url: RpcDomain.WORKFLOW,
  basePath: ADMIN_BASE_PATH,
  authScope: AUTH_SCOPE.ADMIN,
})

export function reportWorkflowProcessContextContractFailure() {
  console.warn('[workflow] 响应合同校验失败', {
    method: 'get_task_process_context',
    reason: 'response_contract_invalid',
  })
}

export async function listWorkflowTasks(params = {}, options = {}) {
  const result = await workflowRpc.call(
    RpcMethod.workflow.LIST_TASKS,
    params,
    options
  )
  return dataOf(result)
}

export async function getWorkflowTask(taskID, options = {}) {
  if (!Number.isSafeInteger(taskID) || taskID <= 0) {
    throw new TypeError('任务参数无效')
  }
  const result = await workflowRpc.call(
    RpcMethod.workflow.GET_TASK,
    { task_id: taskID },
    options
  )
  return requireWorkflowTaskResponse(result, taskID)
}

export async function listWorkflowTaskEvents(taskId, options = {}) {
  const request = workflowTaskEventsRequest(taskId, options)
  const result = await workflowRpc.call(
    RpcMethod.workflow.LIST_TASK_EVENTS,
    request.params,
    request.requestOptions
  )
  return requireWorkflowTaskEventsResponse(result, request)
}

export async function getWorkflowTaskProcessContext(taskId, options = {}) {
  const normalizedTaskId = Number(taskId)
  if (!Number.isSafeInteger(normalizedTaskId) || normalizedTaskId <= 0) {
    throw new Error('任务流程参数无效')
  }
  const result = await workflowRpc.call(
    RpcMethod.workflow.GET_TASK_PROCESS_CONTEXT,
    { task_id: normalizedTaskId },
    options
  )
  try {
    return requireWorkflowProcessContext(dataOf(result)?.process_context)
  } catch (error) {
    // Keep diagnostics actionable without logging task/source identifiers or
    // the response body. The caller still receives the business-facing error.
    reportWorkflowProcessContextContractFailure()
    throw error
  }
}

export async function getWorkflowTaskHandlingChain(taskId, options = {}) {
  const request = workflowTaskHandlingChainRequest(taskId, options)
  const result = await workflowRpc.call(
    RpcMethod.workflow.GET_TASK_HANDLING_CHAIN,
    request.params,
    request.options
  )
  return requireWorkflowTaskHandlingChainResponse(result, request.params)
}
