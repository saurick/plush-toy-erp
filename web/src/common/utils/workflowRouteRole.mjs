import { WorkflowTaskDiscoveryCatalog as catalog } from '../consts/workflowTaskDiscovery.generated.mjs'
import { WorkflowTaskStatus } from '../consts/statuses.generated.mjs'

const roles = new Map(catalog.route_roles.map((role) => [role.key, role]))
const groups = new Map(catalog.route_roles.flatMap(({ key, groups }) => groups.map((group) => [group, key])))
const stages = new Map(catalog.stages.map((stage) => [stage.key, stage]))

export function routeRoleLabel(key) {
  return roles.get(key)?.label
}

// 服务端已按工序和检验关口定位环节。仅在没有投影时使用不依赖这些关联的登记条件。
function taskStage(task) {
  const stage = stages.get(task.discovery?.stage_key)
  if (stage) return stage
  return catalog.stages.find((item) =>
    !item.operations && !item.gates &&
    (!item.groups || item.groups.includes(task.task_group)) &&
    (!item.sources || item.sources.includes(task.source_type))
  )
}

export function isCriticalWorkflowTask(task) {
  return task.critical_path === true || task.payload?.critical_path === true
}

export function workflowTaskRouteRole(task = {}) {
  const stage = taskStage(task)
  const groupRole = groups.get(task.task_group)
  const key = groupRole || stage.route_role
  const basis = groupRole ? '按任务组归类' : stage.key === 'unclassified'
    ? '环节待核对，按独立事项列示' : '按办理环节归类'
  const blocked = task.task_status_key === WorkflowTaskStatus.BLOCKED
  const critical = isCriticalWorkflowTask(task)
  return {
    key,
    label: routeRoleLabel(key),
    reason: [stage.label, basis, critical && '关键路径', blocked && (task.blocked_reason || '本任务受阻')].filter(Boolean).join(' · '),
    critical,
  }
}
