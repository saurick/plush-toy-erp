import { PermissionCode as P, PermissionLabel } from '../../common/consts/permissions.generated.mjs'
import { getPermissionCenterRoleKey, getPermissionCenterRoleName } from '../../erp/utils/permissionCenterAccess.mjs'
import { isSensitivePermission } from '../../erp/utils/permissionMatrix.mjs'
import { buildFulfillmentRelations } from './devFulfillmentRelations.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'
import { MOBILE_HANDLING_LABELS, TASK_HANDLING_ROWS, taskHandlingPermissionKeys } from './devTaskHandling.mjs'

const stages = buildFulfillmentRelations(DEV_FLOW_STATE_CATALOG)
export function permissionStageLabels(permissionKey, roleKey) {
  return stages.filter(({ actions }) => actions.some((action) =>
    action.permissionKeys.includes(permissionKey) && (!roleKey || action.roleKeys.includes(roleKey))
  )).map(({ stage }) => stage.label)
}

const duties = TASK_HANDLING_ROWS.flatMap((row) => row.roleKeys.map((role) => ({
  role,
  key: row.key,
  label: row.label,
  group: row.group,
  mobile: MOBILE_HANDLING_LABELS[row.mobile],
  keys: taskHandlingPermissionKeys(DEV_FLOW_STATE_CATALOG, row, role),
})))

export const reviewCategories = ['缺少权限', '已选受限', '依据不足', '规则不一致', '职责冲突候选', '敏感权限', '冗余候选']

const separationChecks = [
  ['收付款申请与审批', P.FINANCE_PAYMENT_CREATE, P.FINANCE_PAYMENT_APPROVE],
  ['收付款审批与执行', P.FINANCE_PAYMENT_APPROVE, P.FINANCE_PAYMENT_POST],
  ['库存调整申请与审批', P.WAREHOUSE_ADJUSTMENT_CREATE, P.WAREHOUSE_ADJUSTMENT_APPROVE],
  ['生产异常申请与审批', P.PRODUCTION_EXCEPTION_SUBMIT, P.PRODUCTION_EXCEPTION_APPROVE],
  ['工程用料审核与复核', P.ENGINEERING_MATERIAL_BOSS_APPROVE, P.ENGINEERING_MATERIAL_FINANCE_APPROVE],
]

export function roleTasks(role, rows) {
  const results = new Map(rows.filter((r) => r.kind === 'permission' && r.roleKey === role).map((r) => [r.permissionKey, r]))
  return duties.filter((duty) => duty.role === role).map((duty) => ({
    ...duty,
    checks: duty.keys.map((key) => results.get(key) || {
      permissionKey: key, target: PermissionLabel[key] || key, status: '待核对', result: '未读到对应功能依据',
    }),
  }))
}

// Compare each duty with its own role. An employee's other roles can mask a missing grant.
export function reviewPermissions(context, permissions, rows) {
  const items = []
  const catalog = new Map(permissions.map((p) => [p.permission_key, p]))
  const add = (category, source, label, reason, permissionKey) => {
    items.push({ category, source, label, reason, permissionKey, key: String(items.length) })
  }
  if (!context.ready || context.blocked || context.special) return items
  const providers = new Map()
  for (const role of context.roles) {
    const key = getPermissionCenterRoleKey(role)
    const name = getPermissionCenterRoleName(role)
    if (role.disabled) continue
    const tasks = roleTasks(key, rows)
    const required = new Set(tasks.flatMap((task) => task.keys))
    for (const stage of stages) {
      for (const action of stage.actions) {
        if (action.roleKeys.includes(key)) action.permissionKeys.forEach((id) => required.add(id))
      }
    }
    if (!tasks.length) add('依据不足', name, '岗位职责', '没有登记办理事项，无法判定冗余。')
    for (const task of tasks) {
      const label = [task.group, task.label].join(' · ')
      if (!task.keys.length) add('依据不足', name, label, '办理事项尚未关联具体权限。')
      for (const check of task.checks) {
        if (check.status === '未授予') add('缺少权限', name, label, check.target, check.permissionKey)
        if (!catalog.has(check.permissionKey)) add('依据不足', name, label, `${check.target}未在权限目录中找到`)
      }
    }
    const grants = rows.filter((r) => r.kind === 'permission' && r.roleKey === key)
    const selected = new Set(role.permissions || [])
    const nameByKey = (id) => catalog.get(id)?.name || PermissionLabel[id] || '未登记功能'
    const dependencies = new Set()
    for (const grant of grants) {
      if (grant.status === '未授予') continue
      const usage = catalog.get(grant.permissionKey)?.usage
      for (const part of [usage, ...(usage?.pages || [])]) {
        for (const dep of [...(part?.required_all || []), ...(part?.required_any || [])]) dependencies.add(dep)
      }
    }
    for (const id of selected) {
      if (!catalog.has(id)) add('规则不一致', name, nameByKey(id), '岗位已选择，但权限目录缺少该功能。')
    }
    for (const grant of grants) {
      const { permissionKey: id, target, status, result } = grant
      const p = catalog.get(id)
      if (grant.relation === '不可分配功能' && selected.has(id)) {
        add('规则不一致', name, target, '当前岗位的可分配范围不包含该功能。', id)
      }
      if (status === '待核对') add('依据不足', name, target, result, id)
      else if (Array.isArray(role.permissions) && selected.has(id) !== (status !== '未授予')) {
        add('规则不一致', name, target, '保存的岗位选择与授权判断不一致，请核对版本。', id)
      }
      if (status === '受限') add('已选受限', name, target, result, id)
      if (status !== '已生效') continue
      if (!providers.has(id)) providers.set(id, [])
      providers.get(id).push(name)
      if (p.module === 'field' || isSensitivePermission(p) || id === P.FINANCE_PAYMENT_CREATE || id === P.FINANCE_CREDIT_NOTE_CREATE) {
        add('敏感权限', name, target, p.module === 'field' ? '核对敏感字段可读范围' : '核对岗位需要及操作范围', id)
      }
      // Read access, common utilities, process controls and dependencies cannot be inferred from the duty matrix.
      if (tasks.length && p.assignable && p.action !== 'read' &&
          !['mobile', 'system', 'debug', 'workflow', 'erp', 'field'].includes(p.module) &&
          !required.has(id) && !dependencies.has(id) &&
          (grant.relation === '可调整功能' || (!p.usage?.backend_methods?.length && !p.usage?.pages?.length))) {
        add('冗余候选', name, target, '未关联本岗办理事项、业务链动作或已选功能依赖，请核对实际分工。', id)
      }
    }
  }
  for (const [label, first, second] of separationChecks) {
    if (!providers.has(first) || !providers.has(second)) continue
    add('职责冲突候选', [...new Set([...providers.get(first), ...providers.get(second)])].join('、'), label, `${[first, second].map((id) => `${PermissionLabel[id]}（${providers.get(id).join('、')}）`).join(' / ')}。还需核对分派和经办人。`)
  }
  return items.sort((a, b) => reviewCategories.indexOf(a.category) - reviewCategories.indexOf(b.category))
}
