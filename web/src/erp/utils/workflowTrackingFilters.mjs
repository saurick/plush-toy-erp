import { MATERIAL_REVIEW_TRACKING_KIND } from './workflowTracking.mjs'
import { WorkflowTaskAttention } from '../../common/consts/statuses.generated.mjs'
import { getWorkflowTaskSourceTypeLabel } from './dashboardTaskDisplay.mjs'
import { TASK_BOARD_ROLE_OPTIONS } from './workflowTaskBoard.mjs'
import { normalizeWorkCenterPageSize } from './workCenterPagination.mjs'

export const TRACKING_VIEW_OPTIONS = [
  { value: 'flow', label: '流程追溯' },
  { value: 'exceptions', label: '异常跟踪' },
]

export const TRACKING_SCOPE_OPTIONS = [
  { value: 'visible', label: '全部相关' },
  { value: 'started', label: '我发起的' },
  { value: 'participated', label: '我参与的' },
]

// 直达链接以真实记录身份为准。旧版按范围保存的类型只在没有明确页签时读取。
export function readTrackingView(params) {
  const view = params.get('view')
  if (view === 'exceptions') return view
  const kind = params.get('track_kind')
  const id = Number(params.get('track_id'))
  if (Number.isSafeInteger(id) && id > 0) {
    if (kind === 'task') return 'task'
    if (kind === 'process' || kind === MATERIAL_REVIEW_TRACKING_KIND) return 'flow'
  }
  if (view === 'flow' || view === 'task') return view
  const type = params.get(`track_record_type_${params.get('tracking')}`)
  if (type === 'task' || type === 'flow') return type
  return 'flow'
}

// 侧栏与页头共用同一个归属判断，任务直达链接也归入任务查询。
export function resolveTrackingRoute(params, allowed = true) {
  const scope = params.get('tracking')
  const valid = TRACKING_SCOPE_OPTIONS.some(({ value }) => value === scope)
  const active = allowed && params.get('view') !== 'risk' && (valid || params.get('view') === 'exceptions')
  const view = active ? readTrackingView(params) : null
  return {
    view,
    scope: active && valid ? scope : '',
    workTracking: TRACKING_VIEW_OPTIONS.some(({ value }) => value === view),
  }
}

export function toggleIndependentTasks(params, enabled) {
  const next = new URLSearchParams(params)
  const scope = params.get('tracking') || 'visible'
  const keyword = params.get(enabled ? 'q' : `track_search_${scope}`)
  for (const key of [...next.keys()]) {
    if (key === 'tracking' || key === 'view' || key.startsWith('track_')) next.delete(key)
  }
  next.set('mode', 'all')
  if (enabled) {
    next.set('tracking', 'visible')
    next.set('view', 'task')
    if (keyword) next.set('track_search_visible', keyword)
  } else if ((keyword || '') !== (params.get('q') || '')) {
    if (keyword) next.set('q', keyword)
    else next.delete('q')
    next.delete('page')
  }
  return next
}

export function clearTrackingSelection(params, view = readTrackingView(params)) {
  params.set('view', view)
  params.delete('track_kind')
  params.delete('track_id')
  for (const { value } of TRACKING_SCOPE_OPTIONS) params.delete(`track_record_type_${value}`)
  return params
}

// 异常条件由异常清单独立保存，来回切换只清除已选详情，保留流程的范围和位置。
export function switchTrackingView(params, view) {
  const next = clearTrackingSelection(new URLSearchParams(params), view)
  if (!resolveTrackingRoute(params).scope) next.set('tracking', 'visible')
  return next
}

export function clearTrackingSource(params) {
  const next = clearTrackingSelection(new URLSearchParams(params))
  next.delete('track_source_type')
  next.delete('track_source_id')
  for (const { value } of TRACKING_SCOPE_OPTIONS) {
    next.delete(`track_page_${value}`)
  }
  return next
}

export const TRACKING_STATUS_OPTIONS = [
  { value: '', label: '全部状态' },
  { value: 'active', label: '进行中' },
  { value: 'completed', label: '已结束' },
]

export const TRACKING_ROLE_OPTIONS = [{ value: '', label: '全部当前岗位' }, ...TASK_BOARD_ROLE_OPTIONS]
export const TRACKING_ATTENTION_OPTIONS = [
  { value: WorkflowTaskAttention.OVERDUE, label: '只看逾期' },
  { value: WorkflowTaskAttention.BLOCKED, label: '只看受阻' },
]
export const TRACKING_SOURCE_OPTIONS = [
  { value: '', label: '全部单据类型' },
  ...['sales_order', 'purchase_order', 'production_order', 'outsourcing_order', 'shipment', 'purchase_receipt', 'finance_payment', 'inventory_operation', 'production_exception_decision', 'production_fact', 'quality_inspection', 'bom_header', 'engineering_material_request'].map((value) => ({ value, label: getWorkflowTaskSourceTypeLabel(value) })),
]

const FILTER_FIELDS = ['status', 'owner_role_key', 'source_type', 'attention', 'date_from', 'date_to']

export function normalizeTrackingFilters(filters) {
  return filters.status === 'completed'
    ? { ...filters, owner_role_key: '', attention: '' }
    : filters
}

export function readTrackingFilters(params, scope) {
  return normalizeTrackingFilters(Object.fromEntries(FILTER_FIELDS.map((key) => [key, params.get(`track_${key}_${scope}`) || ''])))
}

export function writeTrackingFilters(params, scope, changes) {
  const next = new URLSearchParams(params)
  const filters = normalizeTrackingFilters({ ...readTrackingFilters(params, scope), ...changes })
  for (const [key, value] of Object.entries(filters)) {
    if (!FILTER_FIELDS.includes(key) && key !== 'search') continue
    const name = `track_${key}_${scope}`
    if (value) next.set(name, value)
    else next.delete(name)
    next.delete(`track_page_${scope}`)
  }
  return next
}

export function clearTrackingFilters(params, scope) {
  return writeTrackingFilters(params, scope, { owner_role_key: '', source_type: '', date_from: '', date_to: '' })
}

export function readTrackingPagination(params, scope) {
  const size = Number(params.get(`track_page_size_${scope}`))
  const pageSize = normalizeWorkCenterPageSize(size)
  const requested = params.get(`track_page_${scope}`) || '1'
  const page = /^\d+$/.test(requested) ? Number(requested) : 1
  return {
    page: Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger((page - 1) * pageSize) ? page : 1,
    pageSize,
  }
}

export function writeTrackingPagination(params, scope, page, pageSize) {
  const next = new URLSearchParams(params)
  const previous = readTrackingPagination(params, scope)
  next.set(`track_page_size_${scope}`, String(pageSize))
  next.set(`track_page_${scope}`, String(pageSize === previous.pageSize ? page : 1))
  return next
}
