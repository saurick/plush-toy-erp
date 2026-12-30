import { parseDateInputValue } from './dateRange.mjs'
import { productionWipStatusMeta } from './productionWipModel.mjs'
import { BusinessProgressSort, FinanceAllocationStatus, ProductionWIPStatus, WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { getWorkflowTaskOwnerRoleLabel } from './workflowTaskBoard.mjs'
import { normalizeWorkCenterPageSize } from './workCenterPagination.mjs'
import { getWorkflowTaskDisplayName } from './processRuntimePresentation.mjs'
import { formatBusinessDate } from './businessDate.mjs'
import { numeric20Scale6AggregateUnits, numeric20Scale6TextFromUnits } from './numeric20Scale6.mjs'

const integer = (value) => Number.isSafeInteger(value) && value >= 0
const decimal = (value) =>
  value === null || (typeof value === 'string' && /^\d+(\.\d+)?$/u.test(value))
const counters = [
  'product_count',
  'engineering_total',
  'engineering_ready',
  'production_orders',
  'production_closed',
  'material_total',
  'material_pending',
  'in_progress_batches',
  'outsourced_batches',
  'waiting_batches',
  'rejected_batches',
  'planned_batches',
  'open_tasks',
  'blocked_tasks',
  'unassigned_tasks',
  'attention_task_id',
  'operation_count',
]

function invalid() {
  return Object.assign(new Error('进度数据暂不可用，请重试'), {
    isInvalidResponse: true,
  })
}
function validEnvelope(value) {
  return (
    value &&
    typeof value.snapshot_at === 'string' &&
    Number.isFinite(Date.parse(value.snapshot_at)) &&
    ['sales', 'production', 'tasks', 'wip'].every(
      (key) => typeof value.access?.[key] === 'boolean'
    )
  )
}
function validRow(row) {
  return (
    row &&
    integer(row.id) &&
    row.id > 0 &&
    ['orders', 'production'].includes(row.view) &&
    [
      'order_no',
      'status',
      'customer',
      'product',
      'sales_owner',
      'unit',
      'attention_task',
      'attention_reason',
      'attention_owner',
      'attention_role',
      'due_date',
      'updated_at',
      'current_operation',
    ].every((key) => typeof row[key] === 'string') &&
    integer(row.product_id) &&
    counters.every((key) => integer(row[key])) &&
    (row.linked_product_count === undefined ||
      (integer(row.linked_product_count) && row.linked_product_count <= row.product_count)) &&
    (row.product_type_count === undefined || integer(row.product_type_count)) &&
    (row.product_match_count === undefined ||
      (integer(row.product_match_count) && row.product_match_count <= row.product_type_count)) &&
    [
      'active',
      'overdue',
      'due_soon',
      'blocked',
      'unlinked',
      'delivery_known',
    ].every((key) => typeof row[key] === 'boolean') &&
    decimal(row.ordered_quantity) &&
    decimal(row.shipped_quantity) &&
    decimal(row.completed_quantity) &&
    (row.delivered_line_count === undefined || (row.delivery_known && integer(row.delivered_line_count) && row.delivered_line_count <= row.product_count)) &&
    (row.remaining_quantity === undefined || decimal(row.remaining_quantity)) &&
    (row.delivery_known || row.shipped_quantity === null)
  )
}
export function requireProgressBoard(value, { display, id, limit, offset = 0 } = {}) {
  const lines = display === 'lines'
  if (
    !validEnvelope(value) ||
    !Array.isArray(value.rows) ||
    !integer(value.total) ||
    !['total', 'overdue', 'due_soon', 'blocked', 'undated', 'unlinked'].every(
      (key) => integer(value.counts?.[key])
    ) ||
    value.total > value.counts.total ||
    value.rows.length > value.total ||
    !value.rows.every(validRow) ||
    (lines && (!value.access.sales || !['closed', 'unknown', 'delivered'].every(
      (key) => integer(value.counts.delivery?.[key])
    ))) ||
    !value.rows.every((row) => lines
      ? row.view === 'orders' && validProgressLine(row.line) && (!id || row.line.sales_order_id === id)
      : row.line === undefined) ||
    (lines && id && limit && value.rows.length !== Math.max(0, Math.min(limit, value.total - offset))) ||
    new Set(value.rows.map((row) => row.id)).size !== value.rows.length
  ) {
    throw invalid()
  }
  return value
}

function validProgressLine(line) {
  return Boolean(line &&
    integer(line.sales_order_id) && line.sales_order_id > 0 &&
    integer(line.line_no) && line.line_no > 0 &&
    typeof line.customer_product_no === 'string' &&
    decimal(line.remaining_quantity) &&
    ['overdue', 'due_soon', 'undated', 'closed', 'unknown', 'delivered', 'open', 'canceled'].includes(line.delivery_status))
}

export function validSalesDeliveryRows(rows, total) {
  return Array.isArray(rows) && integer(total) && rows.length <= total &&
    rows.every((row) => validRow(row) && row.view === 'orders' && validProgressLine(row.line)) &&
    new Set(rows.map((row) => row.id)).size === rows.length
}

export function progressProductLabel(row) {
  if (row.product_match_count > 0) {
    return `${row.product}（命中 ${row.product_match_count} 款，共 ${row.product_type_count} 款）`
  }
  return `${row.product}${row.product_count > 1 ? ` 等 ${row.product_count} 项` : ''}`
}

export function progressIdentityPresentation(row) {
  const hasProduct = row.product_count > 0 || row.product_id > 0
  return {
    hasProduct,
    product: hasProduct
      ? progressProductLabel({ ...row, product: row.product?.trim() || '产品名称未填写' })
      : '未关联产品／物料',
    reference: row.order_no?.trim() || '单据编号未提供',
    customer: row.customer?.trim() || (row.unlinked ? '含未关联销售明细' : '客户未填写'),
  }
}
function validProgressRecord(row) {
  const hasBase = row?.production_base !== undefined || row?.sample_quantity !== undefined
  return row && integer(row.id) && row.id > 0 && integer(row.parent_id) &&
    (!hasBase || (row.kind === 'sales_line' && typeof row.production_base === 'string' && decimal(row.production_base) &&
      typeof row.sample_quantity === 'string' && decimal(row.sample_quantity))) &&
    (row.step_no === undefined || (row.kind === 'batch' && integer(row.step_no) && row.step_no > 0)) &&
    (row.start_date === undefined || (row.kind === 'batch' && typeof row.start_date === 'string')) &&
    (row.task_group === undefined || (row.kind === 'task' && typeof row.task_group === 'string')) &&
    ['kind', 'number', 'label', 'status', 'quantity', 'unit', 'date', 'owner', 'role', 'note']
      .every((field) => typeof row[field] === 'string')
}

export function requireProgressTaskPage(value) {
  if (!integer(value?.total) || !Array.isArray(value.rows) || value.rows.length > 100 ||
      value.rows.length > value.total || !value.rows.every((row) => validProgressRecord(row) && row.kind === 'task') ||
      new Set(value.rows.map((row) => row.id)).size !== value.rows.length) throw invalid()
  return value
}

function validMaterialProgress(row) {
  return row.kind === 'material' && row.parent_id > 0 &&
    ['ISSUED', 'PENDING'].includes(row.status) && typeof row.material_replaced === 'boolean' &&
    [row.quantity, row.original_quantity, row.issued_quantity].every((value) =>
      numeric20Scale6AggregateUnits(value) !== null)
}

export const orderLineageStages = Object.freeze({
  sales_order: { label: '接单与资料', documents: { sales_order: '销售订单' } },
  procurement: { label: '用料与采购', documents: { material_review: '用料送审', purchase_order: '采购订单', purchase_receipt: '采购收货', incoming_inspection: '来料质检', purchase_return: '采购退货', receipt_adjustment: '收货调整' } },
  production: { label: '生产与委外', documents: { production_order: '生产单', material_issue: '生产用料', wip_batch: '工序批次', outsourcing_order: '委外单', outsourcing_return: '委外回货', wip_return: '工序回货', production_exception: '生产异常决定', production_rework: '生产返工' } },
  quality_inbound: { label: '质检与入仓', documents: { production_inspection: '生产质检', finished_goods_receipt: '成品入库' } },
  shipment: { label: '出货交付', documents: { shipment: '出货单' } },
  finance: { label: '结算回款', documents: { advance: '预收款', receivable: '应收单', invoice: '发票', allocation: '收款核销' } },
})

function validOrderLineage(trace, row) {
  if (!trace || !['finance_visible', 'procurement_amounts_visible', 'sales_amounts_visible', 'settlement_amounts_visible']
    .every((key) => typeof trace[key] === 'boolean') || (!trace.finance_visible && trace.settlement_amounts_visible)) return false
  const keys = Object.keys(orderLineageStages).filter((key) => key !== 'finance' || trace.finance_visible)
  if (!Array.isArray(trace.stages) || trace.stages.length !== keys.length) return false
  if (trace.nodes !== undefined || trace.edges !== undefined) {
    if (!Array.isArray(trace.nodes) || !Array.isArray(trace.edges) ||
      !trace.stages.every((stage) => Array.isArray(stage?.documents))) return false
    const docs = trace.stages.flatMap((stage) => stage.documents)
    const identifiers = new Set(docs.map((doc) => doc?.node_key))
    if (identifiers.size !== docs.length || trace.nodes.length !== docs.length ||
      !trace.nodes.every((node, index) => node && node.node_key === `${node.document_type}:${node.id}` &&
        node.node_key === docs[index]?.node_key && node.document_type === docs[index].document_type && node.id === docs[index].id) ||
      !trace.edges.every((edge) => identifiers.has(edge?.from_key) && identifiers.has(edge.to_key) &&
        typeof edge.is_loop === 'boolean' && typeof edge.relation === 'string')) return false
  }
  const seen = new Set()
  return trace.stages.every((stage, index) => {
    const key = keys[index]
    if (stage?.stage_key !== key || typeof stage.readable !== 'boolean' || !integer(stage.document_count) ||
        !Array.isArray(stage.documents) || stage.documents.length !== Math.min(stage.document_count, 50) ||
        stage.truncated !== (stage.document_count > stage.documents.length) ||
        (!stage.readable && stage.document_count !== 0) || (key === 'sales_order' && stage.document_count !== 1)) return false
    return stage.documents.every((doc) => {
      const type = doc?.document_type
      if (!Object.hasOwn(orderLineageStages[key].documents, type) || !integer(doc.id) || !doc.id ||
          !['number', 'upstream_number', 'detail', 'status', 'business_date'].every((field) => typeof doc[field] === 'string') ||
          (key === 'sales_order' && (doc.id !== row.id || doc.number !== row.order_no))) return false
      const identity = `${type}:${doc.id}`
      if (seen.has(identity)) return false
      seen.add(identity)
      const money = (value) => typeof value === 'string' && /^[A-Z]{3} -?\d+(?:\.\d+)?$/u.test(value)
      const amountAllowed = key === 'finance' ? trace.settlement_amounts_visible
        : key === 'sales_order' ? trace.sales_amounts_visible
          : ['purchase_order', 'outsourcing_order'].includes(type) && trace.procurement_amounts_visible
      return (doc.unit_price_text === undefined || (['purchase_order', 'outsourcing_order'].includes(type) && amountAllowed && money(doc.unit_price_text))) &&
        (doc.amount_text === undefined || (amountAllowed && money(doc.amount_text))) &&
        (doc.balance_text === undefined || (type === 'receivable' && amountAllowed && money(doc.balance_text))) &&
        (doc.quantity === undefined || (typeof doc.quantity === 'string' && decimal(doc.quantity))) &&
        (doc.unit === undefined || typeof doc.unit === 'string')
    })
  })
}

export function requireProgressDetail(value) {
  if (!validEnvelope(value) || !validRow(value.row) || !value.sections || !value.has_more || !integer(value.task_total)) throw invalid()
  for (const [key, rows] of Object.entries(value.sections)) {
    if (!['lines', 'production', 'materials', 'batches', 'tasks'].includes(key) || !Array.isArray(rows) ||
        rows.length > 100 || !rows.every(validProgressRecord)) throw invalid()
  }
  if (value.row.view === 'orders') {
    if (!validOrderLineage(value.lineage, value.row)) throw invalid()
  } else if (value.lineage !== undefined) throw invalid()
  const lineKind = value.row.view === 'orders' ? 'sales_line' : 'production_line'
  if (!value.sections.lines?.every((record) => record.kind === lineKind)) throw invalid()
  if (value.access.production) {
    const { materials } = value.sections
    if (!Array.isArray(materials) || !materials.every(validMaterialProgress) ||
        new Set(materials.map((row) => row.id)).size !== materials.length ||
        value.row.material_pending > value.row.material_total) throw invalid()
  } else if (value.sections.materials !== undefined) throw invalid()
  if (value.access.tasks) requireProgressTaskPage({ rows: value.sections.tasks, total: value.task_total })
  return value
}

export const PROGRESS_SCOPE_OPTIONS = [
  { value: 'active', label: '未结束' },
  { value: 'all', label: '全部记录' },
  { value: 'ended', label: '已结束' },
]

export const PROGRESS_DUE_OPTIONS = [
  { value: 'all', label: '不限交期' },
  { value: 'overdue', label: '已逾期' },
  { value: 'due_soon', label: '7天内到期' },
  { value: 'undated', label: '未定交期' },
]

export const PROGRESS_DELIVERY_VIEW_OPTIONS = [
  { value: 'orders', label: '整单' },
  { value: 'lines', label: '产品明细' },
]

export const PROGRESS_DELIVERY_STATUS_OPTIONS = [
  { value: 'all', label: '全部明细' },
  { value: 'overdue', label: '逾期' },
  { value: 'closed', label: '关闭未交完' },
  { value: 'due_soon', label: '7 天内' },
  { value: 'undated', label: '未排交期' },
  { value: 'unknown', label: '待核对' },
  { value: 'delivered', label: '已交付' },
]

export function progressDueOptions(scope) {
  return PROGRESS_DUE_OPTIONS.filter(({ value }) =>
    scope !== 'ended' || !['overdue', 'due_soon'].includes(value)
  )
}

export function progressExtraFilters(query) {
  return [
    query.scope !== 'active' && {
      key: 'scope',
      label: PROGRESS_SCOPE_OPTIONS.find(({ value }) => value === query.scope)?.label,
      clear: { scope: 'active' },
    },
    query.due_status === 'undated' && {
      key: 'due_status', label: '未定交期', clear: { due_status: 'all' },
    },
    query.customer_id && {
      key: 'customer', label: '已选客户', clear: { customer_id: '' },
    },
    query.unlinked_only && {
      key: 'unlinked_only', label: '仅看未关联销售', clear: { unlinked_only: false },
    },
    (query.owner_name || query.owner) && {
      key: 'owner', label: `负责人：${query.owner_name || query.owner}`, clear: { owner: '', owner_name: '' },
    },
    (query.date_from || query.date_to) && {
      key: 'date',
      label: `交期：${query.date_from || '不限'} 至 ${query.date_to || '不限'}`,
      clear: { from: '', to: '' },
    },
  ].filter(Boolean)
}

export function progressFilterCount(query) {
  return progressExtraFilters(query).length
}

export function progressFilterReset(query) {
  return {
    scope: 'active',
    due_status: query.due_status === 'undated' ? 'all' : query.due_status,
    unlinked_only: false,
    owner: '',
    owner_name: '',
    customer_id: '',
    from: '',
    to: '',
  }
}

// 表头给出的是相对上一次渲染的方向。连续按键早于路由提交时，按本栏最新查询继续切换。
export function resolveProgressSort(rendered, latest, requested) {
  if (rendered.sort_by === latest.sort_by && rendered.sort_direction === latest.sort_direction) return requested
  // 取消排序的事件不带字段，此时操作的是渲染中的降序列。
  const field = requested?.sort_by || rendered.sort_by
  if (!field) return null
  if (field !== latest.sort_by) return { sort_by: field, sort_direction: 'asc' }
  return latest.sort_direction === 'asc' ? { sort_by: field, sort_direction: 'desc' } : null
}

export function progressQueryFromURL(params) {
  const allowed = (key, values, fallback) =>
    values.includes(params.get(key)) ? params.get(key) : fallback
  const date = (key) =>
    /^\d{4}-\d{2}-\d{2}$/u.test(params.get(key) || '') &&
    parseDateInputValue(params.get(key))
      ? params.get(key)
      : ''
  const reversed = date('from') && date('to') && date('from') > date('to')
  const requestedLimit = Number(params.get('page_size'))
  const limit = normalizeWorkCenterPageSize(requestedLimit)
  const page = Math.max(
    1,
    Math.min(
      Math.floor(1000000 / limit) + 1,
      Number.parseInt(params.get('page'), 10) || 1
    )
  )
  const positiveID = (key) => {
    const raw = params.get(key)
    const id = /^\d+$/u.test(raw || '') ? Number(raw) : 0
    return Number.isSafeInteger(id) && id > 0 ? id : 0
  }
  const id = positiveID('sales_order_id')
  const customerID = positiveID('customer_id')
  const display = allowed('display', ['lines'], '')
  const view = allowed('view', ['orders', 'production'], id || display || customerID ? 'orders' : '')
  const lines = view === 'orders' && display === 'lines'
  const sortBy = allowed('sort_by', [
    BusinessProgressSort.ORDER_NO, BusinessProgressSort.DUE_DATE,
    ...(view === 'production' ? [BusinessProgressSort.COMPLETED] : [BusinessProgressSort.REMAINING]), ...(lines ? [BusinessProgressSort.PRODUCT] : []),
  ], '')
  const direction = allowed('sort_direction', ['asc', 'desc'], '')
  const deliveryStatus = allowed('delivery_status', PROGRESS_DELIVERY_STATUS_OPTIONS.map(({ value }) => value), 'all')
  const scope = allowed('scope', ['active', 'all', 'ended'], 'active')
  const exceptions = view !== 'production' && scope !== 'ended' ? ['overdue_blocked', 'buffer_warning', 'change_pending'] : []
  const requestedDue = allowed(
    'due_status',
    [...PROGRESS_DUE_OPTIONS.map(({ value }) => value), ...exceptions],
    'all'
  )
  const dueStatus = !lines && (exceptions.includes(requestedDue) || progressDueOptions(scope).some(({ value }) => value === requestedDue))
    ? requestedDue
    : 'all'
  return {
    view,
    keyword: (params.get('q') || '').slice(0, 100),
    scope,
    due_status: dueStatus,
    blocked_only: scope !== 'ended' && params.get('blocked_only') === 'true',
    unlinked_only: view === 'production' && params.get('unlinked_only') === 'true',
    owner: params.get('owner_name') ? '' : (params.get('owner') || '').slice(0, 100),
    ...(params.get('owner_name') ? { owner_name: params.get('owner_name') } : {}),
    date_from: dueStatus === 'undated' || lines && deliveryStatus === 'undated' || reversed ? '' : date('from'),
    date_to: dueStatus === 'undated' || lines && deliveryStatus === 'undated' || reversed ? '' : date('to'),
    limit,
    offset: (page - 1) * limit,
    ...(id && view === 'orders' ? { id } : {}),
    ...(customerID && view === 'orders' ? { customer_id: customerID } : {}),
    ...(lines ? { display, delivery_status: deliveryStatus } : {}),
    ...(sortBy && direction ? { sort_by: sortBy, sort_direction: direction } : {}),
  }
}

function normalizeProgressFilterParams(params) {
  const next = new URLSearchParams(params)
  const query = progressQueryFromURL(next)
  if (!query.sort_by) {
    next.delete('sort_by')
    next.delete('sort_direction')
  }
  next.set('scope', query.scope)
  next.set('due_status', query.due_status)
  next.delete('risk')
  if (query.display) {
    next.set('display', query.display)
    next.set('delivery_status', query.delivery_status)
  } else {
    next.delete('display')
    next.delete('delivery_status')
  }
  if (!query.id) next.delete('sales_order_id')
  if (!query.customer_id) next.delete('customer_id')
  for (const key of ['blocked_only', 'unlinked_only']) {
    if (query[key]) next.set(key, 'true')
    else next.delete(key)
  }
  for (const [key, value] of [
    ['from', query.date_from],
    ['to', query.date_to],
  ]) {
    if (value) next.set(key, value)
    else next.delete(key)
  }
  return next
}

export function withProgressFilters(params, changes) {
  const next = normalizeProgressFilterParams(params)
  for (const [key, value] of Object.entries(changes)) {
    if (value === '' || value === null || value === undefined) next.delete(key)
    else next.set(key, String(value))
  }
  // The last date choice wins; normalization also clears incompatible restored filters.
  if (
    (changes.from || changes.to) &&
    changes.due_status !== 'undated' &&
    next.get('due_status') === 'undated'
  ) {
    next.set('due_status', 'all')
  }
  if ((changes.from || changes.to) && changes.delivery_status !== 'undated' && next.get('delivery_status') === 'undated') {
    next.set('delivery_status', 'all')
  }
  return normalizeProgressFilterParams(next)
}

const statusLabels = {
  draft: '待提交',
  submitted: '待生效',
  active: '已生效',
  closed: '已关闭',
  canceled: '已取消',
  DRAFT: '待下达',
  RELEASED: '已下达',
  CLOSED: '已关闭',
  CANCELLED: '已取消',
  CONFIRMED: '已确认',
  PLANNED: '待开工',
  IN_PROGRESS: '生产中',
  OUTSOURCED: '委外中',
  WAITING_QUALITY: '待检',
  ACCEPTED: '已验收',
  REJECTED: productionWipStatusMeta(ProductionWIPStatus.REJECTED).label,
  SPLIT: productionWipStatusMeta(ProductionWIPStatus.SPLIT).label,
  PENDING: '未领齐',
  ISSUED: '已领齐',
  ready: '待处理',
  blocked: '阻塞',
  done: '已完成',
  rejected: '已退回',
  withdrawn: '已撤回',
}
export function progressStatusLabel(status, documentType) {
  if (documentType === 'wip_batch') return productionWipStatusMeta(status).label
  if (documentType === 'allocation') {
    if (status === FinanceAllocationStatus.POSTED) return '已核销'
    if (status === FinanceAllocationStatus.REVERSED) return '已冲正'
    return '待核对'
  }
  return statusLabels[status] || '待核对'
}
const taskImpacts = {
  handoff_shipment_quality: '出货放行',
  handoff_purchase_price: '应付结算',
}

export function progressTaskStatus(task) {
  const blocked = task.status === WorkflowTaskStatus.BLOCKED
  const pending = blocked || task.status === WorkflowTaskStatus.READY
  const impact = pending && taskImpacts[task.task_group]
  return {
    pending,
    label: impact ? (blocked ? `${impact} · 受阻` : impact) : progressStatusLabel(task.status),
    color: blocked ? 'red' : impact ? 'orange' : undefined,
  }
}

export function progressQuantity(value) {
  const units = numeric20Scale6AggregateUnits(String(value ?? ''))
  return units === null ? '—' : numeric20Scale6TextFromUnits(units)
}

export function progressProductLine(record) {
  const sales = record.kind === 'sales_line'
  // 订单行的工程资料状态由服务端直接给出中文文案，其他状态仍按码表展示。
  const status = sales && ['待完善工程资料', '工程资料已完成', '已取消'].includes(record.status)
    ? record.status
    : record.status && progressStatusLabel(record.status, record.document_type)
  const quantity = progressQuantity(record.quantity)
  const withUnit = (value) => value !== '—' && record.unit ? `${value} ${record.unit}` : value
  // 只格式化出货说明中的数字，不从备注推算已交、待交或交付状态。
  const note = sales
    ? record.note.replace(/^已出货 (\d+(?:\.\d+)?)$/u, (_, value) => `已出货 ${withUnit(progressQuantity(value))}`)
    : record.note
  return {
    name: record.label.trim() || '产品名称未填写',
    status,
    quantity: `${sales ? '订购' : '计划'} ${withUnit(quantity)}`,
    note,
    date: record.date ? `交期 ${record.date}` : sales ? '未排交期' : '',
  }
}

export function missingProgressDate(view) {
  return view === 'production' ? '待定' : '未定交期'
}

export function progressDue(row, snapshotAt) {
  const date = row.due_date || ''
  const snapshotDate = snapshotAt ? formatBusinessDate(snapshotAt) : ''
  const days = date && snapshotDate
    ? Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${snapshotDate}T00:00:00Z`)) / 86400000)
    : NaN
  if (!row.active) return { label: progressStatusLabel(row.status), date, tone: '' }
  if (!date) return { label: missingProgressDate(row.view), date: '', tone: '' }
  if (row.overdue) return { label: Number.isFinite(days) && days < 0 ? `逾期 ${-days} 天` : '已逾期', date, tone: 'danger' }
  if (row.due_soon) return { label: days === 0 ? '今天到期' : Number.isFinite(days) && days > 0 ? `还有 ${days} 天` : '7天内到期', date, tone: 'warning' }
  return { label: '', date, tone: '' }
}

export function progressLineStatus(row, snapshotAt) {
  const key = row.line.delivery_status
  if (key === 'overdue' || key === 'due_soon') {
    return { key: key === 'due_soon' ? 'dueSoon' : key, label: progressDue(row, snapshotAt).label }
  }
  if (key === 'closed') return { key, label: '已关闭未交完' }
  if (key === 'unknown') return { key, label: '进度待核对' }
  if (key === 'delivered') return { key, label: '已交付' }
  if (key === 'open') return { key: 'inProgress', label: '交付中' }
  if (key === 'canceled') return { key: 'cancelled', label: '已取消' }
  return { key: 'unscheduled', label: row.line.delivery_date_requires_review ? '交期待核对' : '未排交期' }
}

export function progressAttention(row, access, roleLabel = (key) => getWorkflowTaskOwnerRoleLabel({ owner_role_key: key })) {
  const empty = { taskID: null, taskCount: 0, blocked: false, reason: '' }
  if (!access?.tasks) return { ...empty, title: '任务无查看权限', detail: '' }
  if (!row.open_tasks) return { ...empty, title: '暂无可见待办', detail: row.sales_owner ? `业务负责人：${row.sales_owner}` : '业务负责人未提供' }
  const role = row.attention_role ? roleLabel(row.attention_role) : ''
  const detail = row.attention_owner
    ? [role, row.attention_owner].filter(Boolean).join(' · ')
    : role ? `${role} · ${row.unassigned_tasks === row.open_tasks ? '未指定办理人' : '办理人未提供'}` : '负责岗位未提供'
  return {
    title: getWorkflowTaskDisplayName({ task_name: row.attention_task }),
    detail,
    taskID: row.open_tasks === 1 && Number.isSafeInteger(row.attention_task_id) && row.attention_task_id > 0 ? row.attention_task_id : null,
    taskCount: row.open_tasks,
    blocked: Boolean(row.blocked),
    reason: row.blocked ? row.attention_reason : '',
  }
}

export function progressStages(row, access = {}) {
  const stages = []
  if (row.view === 'orders') {
    stages.push({
      key: 'engineering',
      label: '资料',
      text: row.engineering_total
        ? `${row.engineering_ready}/${row.engineering_total} 确认`
        : '待完善',
      percent:
        row.engineering_total > 0
          ? Math.min(100, (row.engineering_ready / row.engineering_total) * 100)
          : undefined,
      section: 'lines',
      tone:
        row.engineering_total && row.engineering_ready === row.engineering_total
          ? 'is-complete'
          : '',
    })
  }
  stages.push(
    {
      key: 'materials',
      label: '领料',
      text: !access.production
        ? '无权限'
        : !row.material_total
          ? '待核对'
          : row.material_pending
            ? `${row.material_pending} 项待领`
            : '已领齐',
      section: 'materials',
      disabled: !access.production,
      percent:
        access.production && row.material_total > 0
          ? Math.max(
              0,
              ((row.material_total - row.material_pending) /
                row.material_total) *
                100
            )
          : undefined,
      tone: access.production && row.material_pending ? 'is-attention' : '',
    },
    {
      key: 'production',
      label: '生产',
      text: !access.wip
        ? '无权限'
        : row.current_operation
          ? `${row.current_operation}${row.operation_count > 1 ? ` 等 ${row.operation_count} 道并行工序` : ''}`
          : row.in_progress_batches
            ? `${row.in_progress_batches} 批在制`
            : row.outsourced_batches
              ? `${row.outsourced_batches} 批委外`
              : row.planned_batches
                ? `${row.planned_batches} 批待开`
                : row.production_orders
                  ? `${row.production_orders} 张单`
                  : '未关联',
      section:
        row.in_progress_batches || row.outsourced_batches || row.planned_batches
          ? 'batches'
          : 'production',
      disabled: !access.wip,
      percent:
        access.wip && row.view === 'production'
          ? progressDelivery(row).percent
          : undefined,
    },
    {
      key: 'quality',
      label: '质检',
      text: !access.wip
        ? '无权限'
        : [
            row.waiting_batches && `${row.waiting_batches} 批待检`,
            row.rejected_batches && `${row.rejected_batches} 批不合格`,
          ]
            .filter(Boolean)
            .join(' · ') || '查看批次',
      section: 'batches',
      disabled: !access.wip,
      tone:
        access.wip && (row.waiting_batches || row.rejected_batches)
          ? 'is-attention'
          : '',
    }
  )
  if (row.view === 'orders') {
    const delivery = progressDelivery(row)
    stages.push({
      key: 'shipment',
      label: '出货',
      text: delivery.text,
      percent: delivery.percent,
      section: 'lines',
    })
  }
  return stages
}

export function progressDelivery(row) {
  if (row.view !== 'orders') {
    if (row.completed_quantity === null || row.ordered_quantity === null) {
      return {
        label: '计划数量',
        text:
          row.ordered_quantity === null
            ? '多单位，无法合计'
            : `${row.ordered_quantity} ${row.unit}`,
      }
    }
    const planned = Number(row.ordered_quantity)
    const completed = Number(row.completed_quantity)
    return {
      label: '有效完工 / 计划',
      text: `${row.completed_quantity} / ${row.ordered_quantity} ${row.unit}`,
      percent:
        planned > 0 ? Math.min(100, (completed / planned) * 100) : undefined,
    }
  }
  if (!row.delivery_known) return { label: '出货进度', text: '关联待核对' }
  if (row.ordered_quantity === null || row.shipped_quantity === null) {
    return { label: '出货进度',
text: Number.isSafeInteger(row.delivered_line_count)
      ? `已交齐 ${row.delivered_line_count} / ${row.product_count} 条明细` : '多单位，无法合计' }
  }
  const ordered = Number(row.ordered_quantity)
  const shipped = Number(row.shipped_quantity)
  if (
    !(ordered > 0) ||
    !Number.isFinite(ordered) ||
    !Number.isFinite(shipped)
  ) {
    return { label: '出货进度', text: '待核对' }
  }
  return {
    label: '已出货 / 订购',
    text: `${progressQuantity(row.shipped_quantity)} / ${progressQuantity(
      row.ordered_quantity
    )} ${row.unit}`,
    percent: Math.min(100, (shipped / ordered) * 100),
    complete: shipped >= ordered,
  }
}

export function progressDeliveryDetails(row) {
  const delivery = progressDelivery(row)
  const actual = row.view === 'orders' ? row.shipped_quantity : row.completed_quantity
  return {
    label: delivery.label,
    value: delivery.text,
    percent: delivery.percent === undefined
      ? undefined
      : (Number(actual) / Number(row.ordered_quantity)) * 100,
    note: row.view === 'orders'
      ? '按实际出货数量核对订购数量，任务完成不代表已经出货。不同单位分别查看明细。'
      : '按有效完工数量核对计划数量，任务完成不代表已经完工。不同单位分别查看明细。',
  }
}

export function progressMetricDetails(row, key, access = {}) {
  const stage = progressStages(row, access).find((item) => item.key === key)
  if (!stage || stage.disabled) return null
  if (key === 'engineering') {
    return {
      label: '资料确认',
      value: stage.text,
      percent: stage.percent,
      note: '已确认的产品资料项数 / 需确认的资料项数。',
    }
  }
  if (key === 'materials') {
    return {
      label: '领料',
      percent: stage.percent,
      value: row.material_total > 0
        ? `${Math.max(0, row.material_total - row.material_pending)} / ${row.material_total} 项已领齐`
        : '暂无可核对的领料项',
      note: '逐项对照生效计划与已过账的生产领料、委外发料。换料后显示替代物料，调量后保留原计划。未领齐不代表库存缺料，采购到货请查采购记录。',
    }
  }
  if (key === 'shipment' || (key === 'production' && row.view === 'production')) {
    return progressDeliveryDetails(row)
  }
  return { label: stage.label, value: stage.text, note: '按已登记的工序批次核对，任务完成不代表生产或质检事实完成。' }
}
