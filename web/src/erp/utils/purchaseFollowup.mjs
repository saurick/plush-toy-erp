import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { normalizeVisualizationPageSize } from '../../common/utils/pagination.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'

export function canReadPurchaseFollowups(profile) {
  return hasActionPermission(profile, PermissionCode.PURCHASE_ORDER_READ) && (
    hasActionPermission(profile, PermissionCode.PURCHASE_RECEIPT_READ) || hasActionPermission(profile, PermissionCode.WAREHOUSE_INBOUND_READ)
  )
}

export const PURCHASE_FOLLOWUP_LABELS = {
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
export const PURCHASE_FOLLOWUP_NEXT_ACTIONS = {
  overdue: '采购 · 催货或维护交期',
  due_soon: '采购 · 确认送货安排',
  unscheduled: '采购 · 维护交期',
  scheduled: '采购 · 跟进供货',
  pending_inspection: '质检 · 办理来料检验',
  rejected: '采购 · 核对拒收处置',
  ready_inbound: '仓库 · 办理入库',
  missing_price: '采购 · 补齐价格',
  unsettled: '财务 · 核对价格、付款条件及可结算金额',
}

export function showsArrivalCalendar(filter = 'all') {
  return ['all', 'po_stage', 'overdue', 'due_soon', 'scheduled', 'date', 'period'].includes(filter)
}

export function purchaseFollowupStages(access = {}) {
  return [
    {
      key: 'po_stage',
      label: '① 交期与缺价',
      allLabel: '全部 PO',
      kinds: ['overdue', 'due_soon', 'scheduled', 'unscheduled', ...(access.commercial ? ['missing_price'] : [])],
    },
    {
      key: 'pr_stage',
      label: '② 收货后卡点',
      allLabel: '全部 PR',
      kinds: [
        ...(access.quality ? ['rejected', 'pending_inspection', 'ready_inbound'] : []),
        ...(access.finance ? ['unsettled'] : []),
      ],
    },
  ].filter(({ kinds }) => kinds.length)
}

export function purchaseFollowupFocus(filter, stages) {
  if (filter === 'date' || filter === 'period') return stages.find(({ key }) => key === 'po_stage')
  return stages.find(({ key, kinds }) => key === filter || kinds.includes(filter))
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
