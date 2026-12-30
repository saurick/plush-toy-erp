import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { normalizeVisualizationPageSize } from '../../common/utils/pagination.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'

export function canReadPurchaseReceiptProgress(profile) {
  return hasActionPermission(profile, PermissionCode.PURCHASE_ORDER_READ) && (
    hasActionPermission(profile, PermissionCode.PURCHASE_RECEIPT_READ) || hasActionPermission(profile, PermissionCode.WAREHOUSE_INBOUND_READ)
  )
}

export const PURCHASE_FOLLOWUP_LABELS = {
  po_stage: '全部采购明细',
  pr_stage: '全部收货明细',
  not_due: '无需到货',
  overdue: '已逾期',
  due_soon: '7 天内到货',
  unscheduled: '未排交期',
  scheduled: '后续到货',
  pending_inspection: '待质检',
  rejected: '拒收待处理',
  ready_inbound: '待入库',
  missing_price: '缺少单价',
  unsettled: '待核对应付',
}
export function purchaseTermAvailability(order, missingPrice) {
  const approved = order?.lifecycle_status === 'approved'
  return { delivery: approved, terms: approved || (order?.lifecycle_status === 'closed' && missingPrice) }
}

export function purchaseDetailState(state, commercial) {
  const filter = state.filter || 'all'
  if (showsArrivalCalendar(filter) || filter === 'unscheduled' || (commercial && filter === 'missing_price')) return state
  return { pageSize: state.pageSize }
}

export function showsArrivalCalendar(filter = 'all') {
  return ['all', 'po_stage', 'overdue', 'due_soon', 'scheduled', 'date', 'period'].includes(filter)
}

export function purchaseReviewFilters(access = {}, receipt = false) {
  if (receipt) { return [
    ...(access.quality ? ['pr_stage', 'pending_inspection', 'rejected', 'ready_inbound'] : []),
    ...(access.finance ? ['unsettled'] : []),
  ] }
  return ['po_stage', 'overdue', 'due_soon', 'scheduled', 'unscheduled', ...(access.commercial ? ['missing_price'] : [])]
}

export function arrivalCalendarOpen(state) {
  return showsArrivalCalendar(state.filter) &&
    (state.calendarOpen ?? (state.filter === 'date' || state.filter === 'period'))
}

export function purchaseFollowupParams(state = {}, query = {}) {
  const limit = normalizeVisualizationPageSize(state.pageSize)
  return {
    kind: state.filter || 'all',
    confirmation: showsArrivalCalendar(state.filter) ? state.confirmation || 'all' : 'all',
    start_date: state.startDate || '',
    selected_date: state.filter === 'date' ? state.selectedDate || '' : '',
    keyword: query.keyword || '',
    supplier_id: Number(query.supplierID || 0),
    order_id: Number(query.orderID || 0),
    ...(query.salesOrderID ? { sales_order_id: query.salesOrderID } : {}),
    limit,
    offset: (Math.max(1, Number(state.page) || 1) - 1) * limit,
  }
}
export function purchaseFollowupPageChange(state, patch) {
  const next = { ...state, page: 1, ...patch }
  if (next.filter !== 'date') next.selectedDate = ''
  if (patch.filter === 'date' || patch.filter === 'period') next.calendarOpen = true
  if (!showsArrivalCalendar(next.filter)) {
    next.confirmation = 'all'
    next.calendarOpen = false
  }
  return next
}
