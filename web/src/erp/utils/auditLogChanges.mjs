import { PermissionLabel } from '../../common/consts/permissions.generated.mjs'
import { materialStockCategoryLabel } from './warehouseClassification.mjs'
import { purchaseInvoicePreferenceText } from './masterDataOrderView.mjs'
import { BOM_STATUS_LABELS, SUPPLIER_TYPE_LABELS } from './masterDataLabels.mjs'
import { masterAuditTargets } from './auditActionFilters.mjs'
import { formatAdminIdentity } from './adminIdentity.mjs'
import { getRoleDisplayName, normalizeRoleKey } from './roleKeys.mjs'
import { positiveID } from './sourceDocumentValues.mjs'

const masterFieldLabels = {
  code: '编号',
name: '名称',
short_name: '简称',
is_active: '启用状态',
  default_payment_method: '默认付款方式',
default_payment_term_days: '默认付款周期（天）',
  tax_no: '税号（脱敏）',
country_region: '国家或地区',
default_delivery_recipient: '默认收货人',
  default_delivery_phone: '默认收货电话（脱敏）',
default_delivery_address: '默认收货地址',
  supplier_type: '供应商类型',
address: '供应商地址',
default_invoice_required: '默认需要发票',
  default_invoice_category: '默认发票类别',
supplier_id: '供应商编号',
supplier_item_no: '供应商货号',
  category: '物料类别',
stock_category: '库存类别',
default_warehouse_id: '默认仓库编号',
  spec: '规格',
color: '颜色',
default_unit_id: '默认单位编号',
style_no: '款号',
  customer_style_no: '客户款号',
english_name: '英文名称',
hs_code: '海关编码',
  unit_net_weight_g: '单位净重（克）',
product_id: '产品编号',
sku_code: '规格编号',
  sku_name: '规格名称',
barcode: '条码',
customer_sku: '客户规格编号',
color_no: '色号',
  size: '尺寸',
packaging_version: '包装版本',
version: '版本号',
status: '版本状态',
  item_count: '用料行数',
item_changes: '用料变化',
quantity_text: '生产数量',
copied_from: '复制来源版本',
  method: '付款方式',
has_been_used: '已被使用',
}

function masterValue(value, key) {
  if (value == null || value === '') return '-'
  if (key === 'is_active') return value ? '已启用' : '已停用'
  if (key === 'status') return BOM_STATUS_LABELS[value] || '未记录'
  if (key === 'supplier_type') return SUPPLIER_TYPE_LABELS[value] || '待核对'
  if (key === 'stock_category') return materialStockCategoryLabel(value)
  if (key === 'default_invoice_category') return purchaseInvoicePreferenceText(true, value)
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (key.endsWith('_id')) return `#${value}`
  return String(value)
}

const fieldLabelMap = {
  account_status: '账号状态',
  disabled: '账号状态',
  is_super_admin: '超级管理员',
  name: '岗位名称',
  display_name: '员工姓名',
  phone: '手机号',
  role_type: '岗位类型',
  role_keys: '岗位',
  permission_keys: '可用功能',
  password_reset: '密码',
  password_changed: '密码',
  reset_to_default: '重置方式',
  reset_to_temporary: '重置方式',
  navigation_mode: '菜单布局',
  primary_menu_paths: '常用工作',
  secondary_menu_paths: '更多功能',
  data_scopes: '仓库范围',
  status_reason: '状态说明',
  version: '岗位信息版本',
}

const visibleAuditChangeKeys = new Set(Object.keys(fieldLabelMap))

const accountStatusLabelMap = Object.freeze({
  ACTIVE: '正常使用',
  DISABLED: '已停用',
  REVOKED: '已注销',
})

const roleTypeLabelMap = Object.freeze({
  BUILTIN: '系统岗位',
  CUSTOM: '自定义岗位',
})

const technicalAuditValueKeys = new Set([
  'id',
  'actor_id',
  'target_id',
  'source_id',
  'source_line_id',
  'source_type',
  'owner_role_key',
  'task_status_key',
  'payload',
])

function isTechnicalAuditValueKey(key) {
  const normalized = String(key || '').trim()
  if (!normalized) return false
  return (
    technicalAuditValueKeys.has(normalized) ||
    /(?:^|_)(?:id|key)$/u.test(normalized)
  )
}

function compactValue(value, key) {
  if (value === null || value === undefined) {
    return '-'
  }
  if (key === 'role_keys' && Array.isArray(value)) {
    return value.length
      ? value.map((role) => getRoleDisplayName(role)).join('、')
      : '-'
  }
  if (key === 'phone') {
    return value
      ? String(value).replace(/(\d{3})\d{4}(\d{4})/gu, '$1****$2')
      : '-'
  }
  if (key === 'disabled') {
    return value ? '已禁用' : '已启用'
  }
  if (key === 'password_reset') {
    return value ? '已重置' : '未重置'
  }
  if (key === 'password_changed') {
    return value ? '本人已修改' : '修改前'
  }
  if (key === 'reset_to_temporary') return value ? '随机临时密码' : '指定新密码'
  if (key === 'reset_to_default') {
    return value ? '默认密码' : '指定新密码'
  }
  if (key === 'account_status') {
    return accountStatusLabelMap[String(value || '').toUpperCase()] || '已更新'
  }
  if (key === 'role_type') {
    return roleTypeLabelMap[String(value || '').toUpperCase()] || '已更新'
  }
  if (key === 'status_reason') return value || '未填写'
  if (key === 'version') return String(value)
  if (key === 'navigation_mode') return { recommended: '推荐', custom: '自定义' }[value] || '未记录'
  if (key === 'primary_menu_paths' || key === 'secondary_menu_paths') return value.join('、') || '无'
  if (typeof value === 'boolean') {
    return value ? '是' : '否'
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? `${value.length} 项` : '-'
  }
  if (typeof value === 'object') {
    return '已记录'
  }
  return isTechnicalAuditValueKey(key) ? '已记录' : String(value)
}

function getAuditFieldLabel(key) {
  return fieldLabelMap[key] || '字段变更'
}

export function getProcessInitiationEvidence(payload = {}) {
  const { actor, target } = payload
  const actorID = positiveID(actor?.id)
  const name = formatAdminIdentity(actor, { fallback: '', includeUsername: false })
  const account = actorID ? `账号 #${actorID}` : ''
  const roleKey = normalizeRoleKey(actor?.role_key)
  const role = roleKey === 'admin' ? '管理员' : getRoleDisplayName(roleKey)
  const processID = target?.type === 'process_instance' ? positiveID(target.id) : 0
  return {
    actor: name && account ? `${name}（${account}）` : name || account || '未记录',
    role: role || '未记录',
    processID,
    instance: processID ? `流程实例 #${processID}` : '未记录',
  }
}

export function getApprovalSettingsVersionEvidence(payload = {}) {
  const { after, target } = payload
  const previous = after?.previous_active_revision
  const before = typeof previous === 'string' ? previous.trim() : ''
  const key = typeof target?.key === 'string' ? target.key.trim() : ''
  const separator = key.indexOf('/')
  // The audit target identifies the revision that this event made active.
  const activated = target?.type === 'customer_config_revision' && separator > 0
    ? key.slice(separator + 1).trim()
    : ''
  return {
    before: before || '未记录',
    after: activated || '未记录',
  }
}

function warehouseScope(snapshot) {
  const scope = snapshot.data_scopes?.find((item) => item.resource_type === 'warehouse')
  if (!scope) return '未记录'
  if (scope.mode === 'ALL') return '全部仓库'
  if (scope.mode === 'NONE') return '无可用仓库'
  const names = snapshot.warehouse_names || []
  return names.length ? names.join('、') : '指定仓库（名称未记录）'
}

function permissionChanges(before, after) {
  const removed = (before || []).filter((key) => !after?.includes(key))
  const added = (after || []).filter((key) => !before?.includes(key))
  const names = (keys) => keys.map((key) => PermissionLabel[key] || '未登记功能').join('、')
  if (before == null || after == null) {
    return { before: before == null ? '未记录' : names(before) || '无', after: after == null ? '未记录' : names(after) || '无' }
  }
  if (!removed.length && !added.length) return null
  return {
    before: removed.length ? `移除 ${names(removed)}` : '无移除',
    after: added.length ? `新增 ${names(added)}` : '无新增',
  }
}

export function getAuditChanges(payload = {}) {
  const before = payload.before || {}
  const after = payload.after || {}
  const changes = []
  if (Object.hasOwn(masterAuditTargets, payload.target?.type)) {
    for (const [key, label] of Object.entries(masterFieldLabels)) {
      if (before[key] === after[key]) continue
      changes.push({ key, label, before: masterValue(before[key], key), after: masterValue(after[key], key) })
    }
    return changes
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  if (keys.has('account_status')) keys.delete('disabled')
  for (const key of keys) {
    if (!visibleAuditChangeKeys.has(key) || JSON.stringify(before[key]) === JSON.stringify(after[key])) continue
    let values
    if (key === 'permission_keys') values = permissionChanges(before[key], after[key])
    else if (key === 'data_scopes') values = { before: warehouseScope(before), after: warehouseScope(after) }
    else values = { before: compactValue(before[key], key), after: compactValue(after[key], key) }
    if (values) changes.push({ key, label: getAuditFieldLabel(key), ...values })
  }
  const roleSettings = keys.has('permission_keys') || keys.has('data_scopes')
  return roleSettings && changes.length > 1 ? changes.filter(({ key }) => key !== 'version') : changes
}

export function summarizeChange(payload = {}, { limit } = {}) {
  const changes = getAuditChanges(payload)
  if (!changes.length) return '本次操作已记录'
  const displayed = limit ? changes.slice(0, limit) : changes
  const summary = displayed
    .map((change) => `${change.label}：${change.before} → ${change.after}`)
    .join('；')
  return displayed.length < changes.length
    ? `${summary}；另有 ${changes.length - displayed.length} 项变化`
    : summary
}
