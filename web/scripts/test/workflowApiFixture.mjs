import { JsonRpc } from '../../src/common/utils/jsonRpc.js'
import * as workflowApi from '../../src/erp/api/workflowApi.mjs'

export function loadWorkflowApi(t, call) {
  t.mock.method(JsonRpc.prototype, 'call', call)
  return workflowApi
}

export function validTask(overrides = {}) {
  return {
    id: 42,
    version: 8,
    task_status_key: 'done',
    urge_count: 1,
    last_urged_at: 1_720_000_000,
    last_urged_by: 7,
    last_urged_by_role_key: 'pmc',
    escalated_at: null,
    escalate_target_role_key: null,
    assignee_id: 8,
    ...overrides,
  }
}

export function roleTaskCounts({
  ready = 0,
  blocked = 0,
  done = 0,
  rejected = 0,
  withdrawn = 0,
  approval = 0,
  risk = 0,
  overdue = 0,
} = {}) {
  const todo = ready + blocked
  const history = done + rejected + withdrawn
  return {
    approval,
    blocked,
    done,
    history,
    overdue,
    ready,
    rejected,
    risk,
    todo,
    total: todo + history,
    withdrawn,
  }
}
