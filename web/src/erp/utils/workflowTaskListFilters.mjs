import { getBusinessDocumentTypeKey } from '../config/businessModules.mjs'
import { WorkflowTaskDiscoveryCatalog as catalog } from '../../common/consts/workflowTaskDiscovery.generated.mjs'
import { routeRoleLabel } from '../../common/utils/workflowRouteRole.mjs'

export const WORKFLOW_TASK_ROUTE_OPTIONS = Object.freeze([
  { value: 'all', label: '全部路线' },
  ...catalog.route_roles.map(({ key, label }) => ({ value: key, label })),
])

export const WORKFLOW_TASK_DUE_OPTIONS = Object.freeze([
  { value: 'all', label: '全部截止时间' },
  { value: 'overdue', label: '已超时' },
  { value: 'dueSoon', label: '24小时内到期' },
  { value: 'noDue', label: '未设置到期' },
])

export function normalizeTaskListFilters(value = {}) {
  return {
    ...(routeRoleLabel(value.routeRole) ? { routeRole: value.routeRole } : {}),
    ...(WORKFLOW_TASK_DUE_OPTIONS.some(({ value: key }) => key === value.due) &&
    value.due !== 'all'
      ? { due: value.due }
      : {}),
    ...(typeof value.sourceType === 'string' &&
    value.sourceType.trim() &&
    value.sourceType !== 'all'
      ? { sourceType: getBusinessDocumentTypeKey(value.sourceType.trim().slice(0, 64)) }
      : {}),
  }
}

export function taskListFilterRequest(value = {}) {
  const { due, sourceType, routeRole } = normalizeTaskListFilters(value)
  return {
    ...(routeRole ? { route_role: routeRole } : {}),
    ...(due ? { due } : {}),
    ...(sourceType ? { source_type: sourceType } : {}),
  }
}
