import { BUSINESS_ROUTE_PATHS as paths } from '../../common/consts/businessRoutePaths.mjs'
import { getFinanceWorkspaceViews } from './financeWorkspaceViews.mjs'
import { readWorkflowTaskNavigation, workflowTaskNavigationState } from './workflowTaskNavigation.mjs'

export const RECONCILIATION_BOOKMARK = '/erp/finance/reconciliation'

// 兼容地址只负责定位。最终页面仍须经过桌面外壳的客户配置与权限检查。
function reconciliationTarget(params, profile, visibleMenuPaths) {
  const workspace = params.get('workspace') || 'records'
  if (!params.has('workspace')) params.set('finance_view', 'reconciliation')
  if (workspace === 'invoice-checks' || workspace === 'source-adjustments') return paths.payables
  const party = params.get('counterparty_type')
  if (party === 'SUPPLIER' || params.has('supplier_id')) return paths.payables
  if (party === 'CUSTOMER' || params.has('customer_id')) return paths.receivables

  // 旧期间对账书签没有往来方时，沿用客户优先的顺序，只选能打开的分段。
  const pages = profile?.effective_session?.pages
  const visible = (key) => (!visibleMenuPaths || visibleMenuPaths.includes(paths[key])) &&
    (!Array.isArray(pages) || pages.includes(key))
  const accounts = ['receivables', 'payables'].filter(visible)
  const target = accounts.find((key) =>
    getFinanceWorkspaceViews(key, profile).some(({ value }) => value === workspace)
  )
  if (target) return paths[target]
  if (accounts.length) return paths[accounts[0]]
  if (visibleMenuPaths?.includes(paths.financePayments)) {
    params.delete('workspace')
    params.delete('finance_view')
    return paths.financePayments
  }
  return paths.receivables
}

export function desktopRouteRedirect({ pathname, search, hash, state }, profile, visibleMenuPaths) {
  const params = new URLSearchParams(search)
  const view = params.get('warehouse_view')
  let target
  if (pathname === paths.businessDashboard && params.get('view') === 'statistics') {
    target = paths.dashboard
    params.delete('view')
    params.set('summary', 'statistics')
  } else if (pathname === '/erp/production/exceptions') {
    target = paths.productionProgress
    params.set('display', 'exceptions')
  } else if (pathname === '/erp/production/scheduling') {
    target = '/erp/task-board'
  } else if (pathname === RECONCILIATION_BOOKMARK) {
    target = reconciliationTarget(params, profile, visibleMenuPaths)
  } else if (pathname === paths.outbound && view === 'shipment') {
    target = paths.shipments
    params.delete('warehouse_view')
  } else if (pathname === paths.outbound && view === 'reservations') {
    target = paths.inventory
    params.delete('warehouse_view')
    params.set('view', 'reservations')
  } else if (pathname === paths.purchaseReceipts && view === 'process-return') {
    target = paths.productionProgress
    params.delete('warehouse_view')
    params.set('display', 'process-return')
  } else {
    return null
  }
  const to = target + (params.size ? `?${params}` : '') + (hash || '')
  const task = readWorkflowTaskNavigation(state, pathname, profile?.id)
  return { to, state: task ? workflowTaskNavigationState(state, task, to) : state }
}
