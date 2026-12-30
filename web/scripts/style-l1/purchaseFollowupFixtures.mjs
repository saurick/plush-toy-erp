import { currentBusinessDate } from '../../src/erp/utils/businessDate.mjs'
import { moveBusinessDate } from '../../src/erp/utils/businessVisualizationModels.mjs'

// Browser fixtures return a paginated server projection; business truth is
// covered by the repository tests, including PostgreSQL and receipt transitions.
export function purchaseFollowupFixture(
  rows,
  params = {},
  today = currentBusinessDate()
) {
  const start = params.start_date || today
  const end = moveBusinessDate(start, 13)
  const isArrival = (row) => row.source_type === 'purchase_order' && row.due_date &&
    ['overdue', 'due_soon', 'scheduled'].includes(row.kind)
  const receipt = ['pr_stage', 'pending_inspection', 'rejected', 'ready_inbound', 'unsettled'].includes(params.kind)
  const scoped = rows.filter(
    (row) =>
      (receipt === (row.source_type === 'purchase_receipt')) &&
      (!params.order_id || row.order_id === params.order_id) &&
      (!params.supplier_id || row.supplier_id === params.supplier_id) &&
      (!params.confirmation ||
        params.confirmation === 'all' ||
        (isArrival(row) && (params.confirmation === 'confirmed'
          ? row.date_source === 'confirmed'
          : ['line', 'expected'].includes(row.date_source)))) &&
      (!params.keyword || JSON.stringify(row).includes(params.keyword))
  )
  const counts = {}
  const days = {}
  for (const row of scoped) {
    if (!receipt) counts.po_stage = (counts.po_stage || 0) + 1
    else if (row.line_id) counts.pr_stage = (counts.pr_stage || 0) + 1
    if (row.price_status === 'missing') counts.missing_price = (counts.missing_price || 0) + 1
    counts[row.kind] = (counts[row.kind] || 0) + 1
    if (isArrival(row) && row.due_date >= start && row.due_date <= end) {
      days[row.due_date] = (days[row.due_date] || 0) + 1
    }
  }
  const selected = scoped.filter(
    (row) =>
      !params.kind ||
      params.kind === 'all' ||
      (params.kind === 'po_stage' && row.source_type === 'purchase_order') ||
      (params.kind === 'pr_stage' && row.line_id > 0) ||
      (params.kind === 'missing_price' && row.price_status === 'missing') ||
      (params.kind === 'date'
        ? isArrival(row) && row.due_date === params.selected_date
        : params.kind === 'period'
          ? isArrival(row) && row.due_date >= start && row.due_date <= end
          : row.kind === params.kind)
  )
  const limit = params.limit || 25
  const offset = params.offset || 0
  return {
    rows: selected.slice(offset, offset + limit),
    total: selected.length,
    counts,
    days,
    as_of_date: today,
    access: { quality: true, commercial: true, finance: true },
    limit,
    offset,
  }
}
