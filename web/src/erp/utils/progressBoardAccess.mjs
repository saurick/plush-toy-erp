import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { effectiveSessionAllowsPage } from './adminProfileSync.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'
import { getWorkflowWorkbenchRoleKeys } from './workflowDashboardStats.mjs'
import { TASK_BOARD_ROLE_OPTIONS } from './workflowTaskBoard.mjs'

function assignedRoles(profile, mobileRole) {
  const roleKeys = getWorkflowWorkbenchRoleKeys(profile || {})
  const assigned = new Set((profile?.roles || []).map((role) => role.role_key || role.key))
  return TASK_BOARD_ROLE_OPTIONS.filter(({ value }) => mobileRole
      ? value === mobileRole && (profile?.is_super_admin || (assigned.has(value) && roleKeys.includes(value)))
      : assigned.has(value) && roleKeys.includes(value))
}

export function documentTaskAccess(profile) {
  const allowed = (permission) => hasActionPermission(profile || {}, permission)
  const read = allowed(PermissionCode.WORKFLOW_TASK_READ)
  return {
    roles: read ? assignedRoles(profile) : [],
    supervise: read && allowed(PermissionCode.WORKFLOW_TASK_SUPERVISE) && allowed(PermissionCode.ERP_BUSINESS_DASHBOARD_READ),
  }
}

export function progressBoardAccess(profile, mobileRole) {
  const allowed = (permission) => hasActionPermission(profile || {}, permission)
  const global = allowed(PermissionCode.ERP_BUSINESS_DASHBOARD_READ)
  const salesOrderRead = allowed(PermissionCode.SALES_ORDER_READ) && allowed(PermissionCode.SALES_ORDER_ITEM_READ)
  const scopedDelivery = !global && salesOrderRead && assignedRoles(profile, mobileRole).some(({ value }) => value === 'sales')
  return {
    global,
    sales: salesOrderRead && (global || scopedDelivery),
    scopedDelivery,
    production: global && (allowed(PermissionCode.PMC_PLAN_READ) || allowed(PermissionCode.PRODUCTION_WIP_READ)),
    finance: global && allowed(PermissionCode.FINANCE_RECEIVABLE_READ) && allowed(PermissionCode.FIELD_FINANCE_SETTLEMENT_READ),
  }
}

export function progressBoardViews(access) {
  return [
    ...(access.sales ? [{ value: 'orders', label: '订单交付' }] : []),
    ...(access.production ? [{ value: 'production', label: '生产进度' }] : []),
  ]
}

export function defaultProgressView(access, role) {
  if (role === 'pmc' && access.production) return 'production'
  return progressBoardViews(access)[0]?.value || ''
}

export function scopeProgressBoardQuery(query, view, access) {
  if (view === 'orders' && access.scopedDelivery) {
    return {
      ...query,
view,
display: 'lines',
due_status: 'all',
owner: '',
owner_name: '',
      blocked_only: false,
unlinked_only: false,
delivery_status: query.delivery_status || 'all',
    }
  }
  return query.view === view ? query : { ...query, view }
}

// 交付列表与统计下钻共用同一返回协议。历史只保存定位信息，不写入用户资料。
export function progressTaskNavigation({ adminProfile, allowedMenuPaths, taskHistory }, navigate, listRef) {
  if (!adminProfile?.id || !(adminProfile.is_super_admin || allowedMenuPaths?.includes('/erp/task-board')) ||
    !effectiveSessionAllowsPage(adminProfile, 'task-board', { isLocalDev: false, isSuperAdmin: adminProfile.is_super_admin === true }) ||
    !hasActionPermission(adminProfile, PermissionCode.WORKFLOW_TASK_READ)) return undefined
  return (taskID, { rowID, orderNo, detail }) => {
    const state = taskHistory ? { usr: taskHistory.read(), idx: taskHistory.index } : window.history.state
    const progressReturn = {
      adminID: adminProfile.id,
      scrollTop: listRef?.current?.scrollTop || 0,
      rowID,
      detail,
      triggerKey: detail?.triggerKey || 'progress-tasks',
    }
    const usr = { ...state?.usr, progressReturn }
    if (taskHistory) taskHistory.write(usr)
    else window.history.replaceState({ ...state, usr }, '')
    navigate(`/erp/task-board?task_id=${taskID}`, {
      state: { progressOrigin: { adminID: adminProfile.id, orderNo, fromDetail: Boolean(detail), index: state?.idx } },
    })
  }
}
