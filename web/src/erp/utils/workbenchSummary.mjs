import { canOpenRelatedDocumentPath } from './relatedDocumentNavigation.mjs'
import { progressBoardAccess } from './progressBoardAccess.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { FinancePaymentDirection, FinancePaymentStatus, WorkbenchSummarySort } from '../../common/consts/statuses.generated.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'
import { canListEngineeringMaterial } from './engineeringMaterialTask.mjs'
import { formatNumeric20Scale6Summary, numeric20Scale6AggregateUnits, numeric20Scale6TextFromUnits } from './numeric20Scale6.mjs'
import { normalizeWorkCenterPageSize } from './workCenterPagination.mjs'
import { currentBusinessDate } from './businessDate.mjs'

export function getWorkbenchSummaryOptions(profile) {
  if (
    !profile?.effective_session?.pages?.includes('global-dashboard') ||
    !hasActionPermission(profile, PermissionCode.ERP_WORKBENCH_READ)
  ) {
    return []
  }
  const options = []
  if (
    hasActionPermission(profile, PermissionCode.SALES_ORDER_READ) &&
    hasActionPermission(profile, PermissionCode.SALES_ORDER_ITEM_READ)
  ) {
    options.push({ value: 'sales-orders', label: '销售订单汇总' })
  }
  if (canListEngineeringMaterial(profile)) {
    options.push({ value: 'materials', label: '材料核对' })
  }
  if (hasActionPermission(profile, PermissionCode.FINANCE_PAYMENT_READ)) {
    options.push({ value: 'payments', label: '收付款汇总' })
  }
  return options
}

// 统计沿用全局看板与来源页面授权，手机汇总不承接统计宽表。
export function desktopSummaryOptions(profile, allowedMenuPaths) {
  const options = getWorkbenchSummaryOptions(profile)
  if (!profile?.effective_session?.pages?.includes('global-dashboard')) return options
  const access = progressBoardAccess(profile)
  const canOpen = (path) => canOpenRelatedDocumentPath({ path, adminProfile: profile, allowedMenuPaths })
  if (access.global && ((access.sales && canOpen('/erp/sales/project-orders/sales-orders')) ||
    (access.finance && canOpen('/erp/finance/receivables')))) {
    options.push({ value: 'statistics', label: '经营统计' })
  }
  return options
}

export function summaryPage(value) {
  const page = Number(value)
  return Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1
}

export const SALES_SUMMARY_STATUSES = [
  { value: '', label: '全部订单状态' },
  { value: 'draft', label: '草稿' },
  { value: 'submitted', label: '已提交' },
  { value: 'active', label: '已生效' },
  { value: 'closed', label: '已关闭' },
  { value: 'canceled', label: '已取消' },
]

export const SALES_SUMMARY_SORT_FIELDS = {
  order_no: WorkbenchSummarySort.ORDER_NO,
  order_date: WorkbenchSummarySort.ORDER_DATE,
  customer_name: WorkbenchSummarySort.CUSTOMER_NAME,
  customer_order_no: WorkbenchSummarySort.CUSTOMER_ORDER_NO,
  customer_product_no: WorkbenchSummarySort.CUSTOMER_PRODUCT_NO,
  product: WorkbenchSummarySort.PRODUCT,
  ordered_quantity: WorkbenchSummarySort.ORDERED_QUANTITY,
  pre_shipment_sample_quantity: WorkbenchSummarySort.SAMPLE_QUANTITY,
  production_quantity: WorkbenchSummarySort.PRODUCTION_QUANTITY,
  unit_name: WorkbenchSummarySort.UNIT_NAME,
  unshipped_quantity: WorkbenchSummarySort.UNSHIPPED_QUANTITY,
  sales_owner: WorkbenchSummarySort.SALES_OWNER,
  unit_price: WorkbenchSummarySort.UNIT_PRICE,
  currency: WorkbenchSummarySort.CURRENCY,
  lifecycle_status: WorkbenchSummarySort.LIFECYCLE_STATUS,
  order_category: WorkbenchSummarySort.ORDER_CATEGORY,
  designer: WorkbenchSummarySort.DESIGNER,
  note: WorkbenchSummarySort.NOTE,
  process_requirement: WorkbenchSummarySort.PROCESS_REQUIREMENT,
  planned_delivery_date: WorkbenchSummarySort.PLANNED_DELIVERY_DATE,
}
// 按订单导入模板的顺序对照。仅重排已通过权限与字段策略的列。
const orderSheetFields = [
  'order_date', 'customer_name', 'order_no', 'customer_order_no', 'customer_product_no',
  'product', 'ordered_quantity', 'pre_shipment_sample_quantity', 'production_quantity',
  'planned_delivery_date', 'unshipped_quantity', 'sales_owner', 'picture', 'order_category',
  'unit_price', 'designer', 'note', 'process_requirement',
]
const sheetTitles = { customer_product_no: '产品编号', planned_delivery_date: '出货日期（计划）', designer: '设计师（当前）' }

export function orderSheetColumns(permittedColumns) {
  const byField = new Map(permittedColumns.filter((column) => !column.hiddenByEffectiveFieldPolicy)
    .map((column) => [column.dataIndex, column]))
  return [...orderSheetFields, 'unit_name', 'currency', 'lifecycle_status'].flatMap((field) => {
    const column = byField.get(field)
    if (!column) return []
    return [{ ...column, title: sheetTitles[field] || column.title }]
  })
}

export const MATERIAL_SUMMARY_SORT_FIELDS = {
  order_no: WorkbenchSummarySort.ORDER_NO,
  submitted_at: WorkbenchSummarySort.SUBMITTED_AT,
}

export function readSummarySort(params, prefix, fields) {
  const field = params.get(`${prefix}.sort_by`)
  const direction = params.get(`${prefix}.sort_direction`)
  return Object.hasOwn(fields, field) && ['asc', 'desc'].includes(direction)
    ? { sort_by: field, sort_direction: direction }
    : null
}

export function summaryDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value || '')) return ''
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
    ? value
    : ''
}

export function postedPaymentQuery({ dateFrom, dateTo }, group, offset, limit) {
  return {
    ...(dateFrom ? { date_from: dateFrom, date_to: dateTo } : {}),
    status: FinancePaymentStatus.POSTED,
    ...(group
      ? { currency: group.currency, direction: group.direction, offset, limit }
      : { include_totals: true, limit: 1 }),
  }
}

export function postedPaymentDetails(data, { currency, direction }) {
  if (!Array.isArray(data?.payments) || data.payments.some((item) =>
    item?.currency !== currency || item.direction !== direction ||
    item.status !== FinancePaymentStatus.POSTED || numeric20Scale6AggregateUnits(item.amount) === null)) {
    throw new Error('收付款查询结果不完整')
  }
  return data
}

// 汇总接口按币种、收付方向、入账状态各返回一行。只允许同币种做差，保留原币的六位精度。
export function postedPaymentRows(data) {
  const { RECEIPT, DISBURSEMENT } = FinancePaymentDirection
  const groups = new Map()
  let count = 0
  if (!Array.isArray(data?.totals)) throw new Error('未收到收付款汇总')
  for (const item of data.totals) {
    const units = numeric20Scale6AggregateUnits(item?.amount)
    if (!item?.currency?.trim() || item.status !== FinancePaymentStatus.POSTED ||
        ![RECEIPT, DISBURSEMENT].includes(item.direction) || units === null ||
        !Number.isSafeInteger(item.count) || item.count <= 0) throw new Error('收付款汇总资料不完整')
    const row = groups.get(item.currency) || { currency: item.currency, netUnits: 0n }
    if (row[item.direction]) throw new Error('收付款汇总分组重复')
    row[item.direction] = item
    row.netUnits += item.direction === RECEIPT ? BigInt(units) : -BigInt(units)
    count += item.count
    groups.set(item.currency, row)
  }
  if (!Number.isSafeInteger(data.total) || data.total !== count) throw new Error('收付款笔数已变化，请重新读取')
  return Array.from(groups.values()).sort((a, b) => a.currency.localeCompare(b.currency)).map((row) => {
    const negative = row.netUnits < 0n
    const magnitude = numeric20Scale6TextFromUnits(negative ? -row.netUnits : row.netUnits)
    return { ...row, net: (negative ? '-' : '') + formatNumeric20Scale6Summary(magnitude, 2) }
  })
}

export const PAYMENT_SUMMARY_PERIOD_PRESETS = [
  { value: 'month', label: '本月' },
  { value: 'today', label: '今天' },
  { value: 'last-month', label: '上月' },
  { value: 'all', label: '全部历史' },
]

export function readPaymentSummaryPeriod(params, today = currentBusinessDate()) {
  const period = params.get('payments.period')
  const monthStart = `${today.slice(0, 7)}-01`
  switch (period) {
    case 'today':
      return { period, dateFrom: today, dateTo: today }
    case 'last-month': {
      const lastMonthEnd = new Date(`${monthStart}T00:00:00Z`)
      lastMonthEnd.setUTCDate(0)
      const dateTo = lastMonthEnd.toISOString().slice(0, 10)
      return { period, dateFrom: `${dateTo.slice(0, 7)}-01`, dateTo }
    }
    case 'all':
      return { period, dateFrom: '', dateTo: '' }
    case 'custom': {
      const dateFrom = summaryDate(params.get('payments.from'))
      const dateTo = summaryDate(params.get('payments.to'))
      if (dateFrom && dateTo && dateFrom <= dateTo) {
        return { period, dateFrom, dateTo }
      }
      break
    }
    case null: {
      // Preserve saved workbench links from the single-day view.
      const date = summaryDate(params.get('payments.date'))
      if (date) return { period: 'custom', dateFrom: date, dateTo: date }
      break
    }
    default:
      break
  }
  return { period: 'month', dateFrom: monthStart, dateTo: today }
}

export function salesSummarySortFields(columns) {
  const visible = new Set(columns.filter((column) => !column.hidden && !column.hiddenByEffectiveFieldPolicy).map((column) => column.dataIndex))
  return Object.fromEntries(Object.entries(SALES_SUMMARY_SORT_FIELDS).filter(([key]) => visible.has(key)))
}

export function readSalesSummaryFilters(params, fields = SALES_SUMMARY_SORT_FIELDS) {
  const sort = readSummarySort(params, 'sales', fields)
  const invalidSort = !sort && (params.has('sales.sort_by') || params.has('sales.sort_direction'))
  const text = (key) => (params.get(`sales.${key}`) || '').trim().slice(0, 100)
  const customerParam = params.get('sales.customer_id') || ''
  const customerID = /^[1-9]\d*$/u.test(customerParam) ? Number(customerParam) : 0
  const hasCustomerID = customerID > 0 && Number.isSafeInteger(customerID)
  const ownerName = (params.get('sales.owner_name') || '').trim()
  const limit = normalizeWorkCenterPageSize(params.get('sales.size'))
  const status = text('status')
  const dateFrom = summaryDate(text('from'))
  const dateTo = summaryDate(text('to'))
  return {
    keyword: text('q'),
    ...sort,
    ...(hasCustomerID ? { customer_id: customerID } : {}),
    customer: hasCustomerID ? '' : text('customer'),
    ...(ownerName ? { sales_owner_name: ownerName } : {}),
    sales_owner: ownerName ? '' : text('owner'),
    lifecycle_status: SALES_SUMMARY_STATUSES.some(
      ({ value }) => value === status
    )
      ? status
      : '',
    date_field:
      text('date') === 'planned_delivery_date'
        ? 'planned_delivery_date'
        : 'order_date',
    ...(dateFrom ? { date_from: `${dateFrom}T00:00:00+08:00` } : {}),
    ...(dateTo ? { date_to: `${dateTo}T23:59:59+08:00` } : {}),
    limit,
    offset: invalidSort ? 0 : (summaryPage(params.get('sales.page')) - 1) * limit,
  }
}

export function updateSummarySearch(params, prefix, updates) {
  const next = new URLSearchParams(params)
  for (const [key, value] of Object.entries(updates)) {
    if (value) next.set(`${prefix}.${key}`, String(value))
    else next.delete(`${prefix}.${key}`)
  }
  if (!Object.hasOwn(updates, 'page')) next.delete(`${prefix}.page`)
  return next
}
