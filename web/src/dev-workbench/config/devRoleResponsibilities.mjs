import { buildBusinessFlowMermaid } from '../../common/components/diagram/mermaidGraph.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { buildFulfillmentRelations } from './devFulfillmentRelations.mjs'
import { getPermissionRelationshipContext } from './devPermissionRelationshipGraph.mjs'
import {
  getPermissionCenterRoleKey,
  getPermissionCenterRoleName,
  getMatchingRoleAccess,
} from '../../erp/utils/permissionCenterAccess.mjs'
import {
  ADMIN_ACCOUNT_STATUS,
  getAdminAccountStatus,
} from '../../erp/utils/permissionCenterSearch.mjs'
import { getPermissionModuleTitle } from '../../erp/utils/permissionModuleLabels.mjs'
import { readRolePermissionPolicy } from '../../erp/utils/rolePermissionPolicy.mjs'
import { getRoleDisplayName } from '../../erp/utils/roleKeys.mjs'
import { TASK_HANDLING_ROWS } from './devTaskHandling.mjs'

const stages = buildFulfillmentRelations(DEV_FLOW_STATE_CATALOG)
const unique = (values) => [...new Set(values)]
const activeAccounts = (accounts, key) =>
  accounts.filter(
    (account) =>
      !account.is_super_admin &&
      getAdminAccountStatus(account) === ADMIN_ACCOUNT_STATUS.ACTIVE &&
      account.roles?.some((role) => getPermissionCenterRoleKey(role) === key)
  )

export function getTaskResponsibilityRoleOptions(roles = []) {
  const names = new Map(unique(TASK_HANDLING_ROWS.flatMap(({ roleKeys }) => roleKeys))
    .map((key) => [key, getRoleDisplayName(key)]))
  for (const role of roles) {
    const key = getPermissionCenterRoleKey(role)
    if (key && (names.has(key) || role.role_type !== 'system')) {
      names.set(key, getPermissionCenterRoleName(role) || getRoleDisplayName(key))
    }
  }
  return [...names].map(([value, label]) => ({ value, label }))
}

export function buildTaskResponsibilityView(role, group, search = '') {
  const duties = TASK_HANDLING_ROWS.filter(({ roleKeys }) => role === 'all' ? roleKeys.length > 0 : roleKeys.includes(role))
  const groups = unique(duties.map((row) => row.group))
  const scope = groups.includes(group) ? group : 'all'
  const words = search.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  const rows = duties.filter((row) => {
    if (scope !== 'all' && row.group !== scope) return false
    const text = [row.label, row.input, row.handoff, ...(row.operationLabels || [])]
      .join(' ').toLocaleLowerCase()
    return words.every((word) => text.includes(word))
  })
  return {
    role,
scope,
groups,
rows,
    roles: rows.length ? unique([...(role === 'all' ? [] : [role]), ...rows.flatMap(({ roleKeys }) => roleKeys)]) : [],
    total: duties.length,
  }
}

export function buildResponsibilityGraph(view, roleLabel = getRoleDisplayName) {
  const nodes = view.roles.map((role) => ({
    key: `role/${role}`, label: roleLabel(role), diagramType: 'role', diagramFillRole: 'source',
  }))
  const repeated = Map.groupBy(view.rows, (row) => row.label)
  const actions = view.rows.flatMap((row) => row.roleKeys.map((role) => ({
    key: `duty/${role}/${row.key}`,
    label: row.label,
    diagramType: 'business_action',
    diagramCaption: row.group,
    accessibleLabel: `查看 ${roleLabel(role)} ${row.label}${repeated.get(row.label).length > 1 ? `（${row.group}）` : ''} 的办理要求`,
    data: { 'duty-action': row.key, 'duty-role': role },
  })))
  const graph = buildBusinessFlowMermaid({
    notation: 'association',
    mainLabel: '岗位职责',
    direction: 'LR',
    nodes: [...nodes, ...actions],
    edges: actions.map(({ key, data }) => ({ from: `role/${data['duty-role']}`, to: key })),
  }, { nodeLabelWidth: 24, detailed: true })
  return { ...graph, nodes: graph.nodes.filter((node) => node.key.startsWith('duty/')) }
}

export function buildRoleResponsibilityModel({
  permissions = [],
  moduleKey = 'all',
  ...contextInput
} = {}) {
  const context = getPermissionRelationshipContext(contextInput)
  const permissionByKey = new Map(
    permissions.map((item) => [item.permission_key, item])
  )
  const inModule = (key) =>
    moduleKey === 'all' || permissionByKey.get(key)?.module === moduleKey
  const roles = context.roles.map((role) => {
    const key = getPermissionCenterRoleKey(role)
    const policy = readRolePermissionPolicy(role)
    const access = getMatchingRoleAccess(
      role,
      contextInput.accessByRoleKey?.[key]
    )
    const known = context.ready && !context.blocked && !role.disabled
    const decisions = new Map(
      (access?.permissions || []).map((item) => [item.permission_key, item])
    )
    const describe = (permissionKey) => ({
      key: permissionKey,
      label: permissionByKey.get(permissionKey)?.name || permissionKey,
      module: getPermissionModuleTitle(
        permissionByKey.get(permissionKey)?.module_name
      ),
      status:
        role.disabled || context.blocked
          ? '已停用'
          : !known
            ? '待核对'
            : !role.permissions.includes(permissionKey)
              ? '未启用'
              : decisions.get(permissionKey)?.effective === true
                ? '可用'
                : '受限',
    })
    const defaults = policy.defaults.filter(inModule).map(describe)
    const additional = (role.permissions || [])
      .filter((permissionKey) => !policy.defaults.includes(permissionKey))
      .filter(inModule)
      .map(describe)
    const duties = stages.flatMap(({ stage, actions }) => {
      const matching = actions.filter(
        (action) =>
          action.roleKeys.includes(key) &&
          (moduleKey === 'all' || action.permissionKeys.some(inModule))
      )
      if (!matching.length) return []
      return [
        {
          key: `${key}/${stage.stage}`,
          roleKey: key,
          stageKey: stage.stage,
          label: stage.label,
          actions: matching,
        },
      ]
    })
    return {
      key,
      name: getPermissionCenterRoleName(role),
      description: role.description,
      policy,
      defaults,
      additional,
      duties,
      activeAccounts: activeAccounts(contextInput.accounts || [], key).length,
    }
  })

  // These are configuration observations, not task assignments or an execution
  // decision. Approval pools and individual documents retain their own guards.
  const gaps = (contextInput.roles || []).flatMap((role) => {
    const key = getPermissionCenterRoleKey(role)
    const policy = readRolePermissionPolicy(role)
    if (!policy.registered) return []
    const access = getMatchingRoleAccess(
      role,
      contextInput.accessByRoleKey?.[key]
    )
    const reasons = []
    if (role.disabled) reasons.push('岗位已停用')
    else if (!activeAccounts(contextInput.accounts || [], key).length) {
      reasons.push('未分配启用账号')
    }
    if (policy.outside.length) {
      reasons.push(`${policy.outside.length} 项功能不可分配`)
    }
    if (!role.disabled) {
      if (!access || access.is_final !== true || access.is_preview === true) {
        reasons.push('最终权限尚待核对')
      } else {
        const restricted = (role.permissions || []).filter(
          (permissionKey) =>
            role.permissions.includes(permissionKey) &&
            access.permissions?.find(
              (item) => item.permission_key === permissionKey
            )?.effective !== true
        )
        if (restricted.length) {
          reasons.push(`${restricted.length} 项功能受客户设置限制`)
        }
      }
    }
    return reasons.length
      ? [
          {
            key,
            name: getPermissionCenterRoleName(role),
            reasons,
            stageLabels: unique(
              stages
                .filter(({ actions }) =>
                  actions.some((action) => action.roleKeys.includes(key))
                )
                .map(({ stage }) => stage.label)
            ),
          },
        ]
      : []
  })
  return {
    context,
    roles,
    duties: roles.flatMap((role) => role.duties),
    gaps,
    registered:
      roles.length > 0 && roles.every((role) => role.policy.registered),
  }
}
