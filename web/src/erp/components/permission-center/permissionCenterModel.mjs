import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import {
  getPermissionCenterRoleKey as getRoleKey,
  normalizePermissionUsage,
  normalizeStringList,
} from '../../utils/permissionCenterAccess.mjs'
import { ADMIN_STATUS_FILTERS } from '../../utils/permissionCenterSearch.mjs'
import {
  getPermissionModuleTitle,
  UNCLASSIFIED_PERMISSION_MODULE_TITLE,
} from '../../utils/permissionModuleLabels.mjs'
import { getPermissionMenuLinks } from '../../utils/permissionMenuProjection.mjs'

const IS_PRODUCTION_BUILD = import.meta.env.PROD === true

const READ_USER_PERMISSION = PermissionCode.SYSTEM_USER_READ

const READ_ROLE_PERMISSION = PermissionCode.SYSTEM_ROLE_READ

const READ_PERMISSION_PERMISSION = PermissionCode.SYSTEM_PERMISSION_READ

const READ_CUSTOMER_CONFIG_PERMISSION = PermissionCode.CUSTOMER_CONFIG_READ

const PUBLISH_CUSTOMER_CONFIG_PERMISSION =
  PermissionCode.CUSTOMER_CONFIG_PUBLISH

const ACTIVATE_CUSTOMER_CONFIG_PERMISSION =
  PermissionCode.CUSTOMER_CONFIG_ACTIVATE

const MANAGE_ROLE_PERMISSION = PermissionCode.SYSTEM_ROLE_PERMISSION_MANAGE

const UPDATE_USER_PERMISSION = PermissionCode.SYSTEM_USER_UPDATE

const ASSIGN_USER_ROLE_PERMISSION = PermissionCode.SYSTEM_USER_ROLE_ASSIGN

const CREATE_USER_PERMISSION = PermissionCode.SYSTEM_USER_CREATE

const DISABLE_USER_PERMISSION = PermissionCode.SYSTEM_USER_DISABLE

const REVOKE_USER_PERMISSION = PermissionCode.SYSTEM_USER_REVOKE

const ROLE_NAVIGATION_VIEW_KEYS = {
  MENU: 'menu',
  ACCESS: 'access',
}

const adminStatusOptions = [
  { label: '启用', value: ADMIN_STATUS_FILTERS.ACTIVE },
  { label: '临时停用', value: ADMIN_STATUS_FILTERS.SUSPENDED },
  { label: '已注销', value: ADMIN_STATUS_FILTERS.REVOKED },
  { label: '超级管理员', value: ADMIN_STATUS_FILTERS.SUPER },
]

function buildPermissionSignature(values = []) {
  return normalizeStringList(values).sort().join('\n')
}

function getRoleWarehouseScope(role = {}) {
  const scope = (Array.isArray(role?.data_scopes) ? role.data_scopes : []).find(
    (item) => item?.resource_type === 'warehouse'
  )
  const mode = ['ALL', 'ASSIGNED', 'NONE'].includes(scope?.mode)
    ? scope.mode
    : 'NONE'
  const warehouseIds = Array.isArray(scope?.resource_ids)
    ? [...new Set(scope.resource_ids.map(Number).filter((id) => id > 0))].sort(
        (left, right) => left - right
      )
    : []
  return {
    mode: mode === 'ASSIGNED' && warehouseIds.length === 0 ? 'NONE' : mode,
    warehouseIds: mode === 'ASSIGNED' ? warehouseIds : [],
  }
}

function buildWarehouseScopeSignature(mode, warehouseIds = []) {
  return `${mode}:${warehouseIds
    .map(Number)
    .filter((id) => id > 0)
    .sort((a, b) => a - b)
    .join(',')}`
}

function getPermissionKey(permission = {}) {
  return String(
    permission?.permission_key || permission?.key || permission || ''
  ).trim()
}

function getPermissionVisibleName(permission = {}) {
  const name = String(permission?.name || '').trim()
  return name || '其他功能'
}

function roleKeysForAdmin(admin = {}) {
  return normalizeStringList((admin.roles || []).map(getRoleKey))
}

function permissionKeysForRole(role = {}) {
  return normalizeStringList(role.permissions || [])
}

function hasPermission(admin = {}, permissionKey = '') {
  if (admin?.is_super_admin === true) {
    return true
  }
  return normalizeStringList(admin?.permissions || []).includes(permissionKey)
}

export function canReadApprovalResponsibilities(admin) {
  return [
    READ_USER_PERMISSION,
    READ_ROLE_PERMISSION,
    READ_PERMISSION_PERMISSION,
    READ_CUSTOMER_CONFIG_PERMISSION,
  ].every((permission) => hasPermission(admin, permission))
}

function buildPermissionGroups(permissions = [], menuOptions = []) {
  const groups = new Map()
  const sourcePermissions = Array.isArray(permissions) ? permissions : []
  sourcePermissions.forEach((permission) => {
    const permissionKey = getPermissionKey(permission)
    if (!permissionKey) {
      return
    }
    const rawModuleKey =
      String(permission.module || 'unclassified').trim() || 'unclassified'
    const moduleTitle = getPermissionModuleTitle(permission.module_name)
    const moduleKey =
      moduleTitle === UNCLASSIFIED_PERMISSION_MODULE_TITLE
        ? 'unclassified'
        : rawModuleKey
    const group = groups.get(moduleKey) || {
      key: moduleKey,
      title: moduleTitle,
      items: [],
    }
    group.items.push({
      key: permissionKey,
      label: getPermissionVisibleName(permission),
      description: permission.description || '',
      action: String(permission.action || '').trim(),
      resource: String(permission.resource || '').trim(),
      module: rawModuleKey,
      usage: normalizePermissionUsage(permission.usage || {}),
      menuLinks: getPermissionMenuLinks(permission, menuOptions),
    })
    groups.set(moduleKey, group)
  })
  return [...groups.values()].map((group) => ({
    ...group,
    items: group.items.sort((left, right) => left.key.localeCompare(right.key)),
  }))
}

function adminsForRole(admins = [], roleKey = '') {
  const normalizedRoleKey = String(roleKey || '').trim()
  if (!normalizedRoleKey || !Array.isArray(admins)) {
    return []
  }
  return admins.filter((admin) =>
    roleKeysForAdmin(admin).includes(normalizedRoleKey)
  )
}

function summarizeRolePermissions(
  permissionKeys,
  permissionDetailMap = new Map()
) {
  return {
    total: normalizeStringList(permissionKeys).filter((permissionKey) =>
      permissionDetailMap.has(permissionKey)
    ).length,
  }
}

export {
  IS_PRODUCTION_BUILD,
  READ_USER_PERMISSION,
  READ_ROLE_PERMISSION,
  READ_PERMISSION_PERMISSION,
  READ_CUSTOMER_CONFIG_PERMISSION,
  PUBLISH_CUSTOMER_CONFIG_PERMISSION,
  ACTIVATE_CUSTOMER_CONFIG_PERMISSION,
  MANAGE_ROLE_PERMISSION,
  UPDATE_USER_PERMISSION,
  ASSIGN_USER_ROLE_PERMISSION,
  CREATE_USER_PERMISSION,
  DISABLE_USER_PERMISSION,
  REVOKE_USER_PERMISSION,
  ROLE_NAVIGATION_VIEW_KEYS,
  adminStatusOptions,
  buildPermissionSignature,
  getRoleWarehouseScope,
  buildWarehouseScopeSignature,
  getPermissionKey,
  roleKeysForAdmin,
  permissionKeysForRole,
  hasPermission,
  buildPermissionGroups,
  adminsForRole,
  summarizeRolePermissions,
  getPermissionVisibleName,
}

export const MANUAL_PERMISSION_EDIT = '手动调整'

export const sensitiveFieldGroups = [
  { key: PermissionCode.FIELD_PARTY_PRIVATE_READ, label: '客商隐私', description: '电话、地址、税号和账户' },
  { key: PermissionCode.FIELD_SALES_COMMERCIAL_READ, label: '销售商业', description: '销售单价、折扣和金额' },
  { key: PermissionCode.FIELD_PROCUREMENT_COMMERCIAL_READ, label: '采购商业', description: '采购与委外单价、折扣和金额' },
  { key: PermissionCode.FIELD_FINANCE_SETTLEMENT_READ, label: '财务结算', description: '应收、应付、发票、核销和结算账户' },
]

export const warehouseScopeModes = [
  { value: 'ALL', label: '全部仓库' },
  { value: 'ASSIGNED', label: '指定仓库' },
  { value: 'NONE', label: '不允许查看' },
]

export function describeWarehouseScope({ mode, warehouseIds }, options) {
  const label = warehouseScopeModes.find((option) => option.value === mode)?.label
  if (mode !== 'ASSIGNED') return label
  if (!warehouseIds.length) return '尚未选择仓库'
  const names = new Map(options.map((option) => [option.value, option.label]))
  return warehouseIds.map((id) => names.get(id) || '仓库待核对').join('、')
}

// 记录本次草稿实际发生的变化。策略未允许的请求和回到原值的联动不计入净差异。
export function permissionEdit(previousKeys, nextKeys, result, reason) {
  const before = new Set(previousKeys)
  const after = new Set(nextKeys)
  const automatic = new Map([...result.autoAdded, ...result.autoRemoved]
    .map((event) => [event.permissionKey, event.triggerKey]))
  return [...new Set([...before, ...after])]
    .filter((key) => before.has(key) !== after.has(key))
    .map((key) => ({ key, added: after.has(key), reason, triggerKey: automatic.get(key) }))
}

export function permissionDifferences(savedKeys, draftKeys, edits) {
  const saved = new Set(savedKeys)
  const draft = new Set(draftKeys)
  const changes = new Map()
  for (const key of new Set([...saved, ...draft])) {
    if (saved.has(key) === draft.has(key)) continue
    const edit = edits?.get(key)
    changes.set(key, { ...edit, key, added: draft.has(key) })
  }
  return changes
}
