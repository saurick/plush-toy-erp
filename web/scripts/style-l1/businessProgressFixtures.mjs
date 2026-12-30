export function progressFixtureRow(index = 0, view = 'orders') {
  return {
    id: index + 1,
    view,
    order_no:
      (view === 'orders' ? 'SO-' : 'MO-') + String(index + 1).padStart(4, '0'),
    status: view === 'orders' ? 'active' : 'RELEASED',
    customer: index === 24 ? '查找目标客户' : `模拟客户 ${index + 1}`,
    product:
      index === 3
        ? '长名称产品：森林系列刺绣抱枕与可拆卸背包配件套装'
        : '云朵小熊',
    product_count: index === 2 ? 3 : 1,
    product_type_count: index === 2 ? 3 : 1,
    product_match_count: 0,
    product_id: index + 7,
    sales_owner: '模拟业务员',
    due_date:
      index === 4
        ? ''
        : index === 0
          ? '2026-09-22'
          : `2026-09-${24 + (index % 6)}`,
    updated_at: '2026-09-24T03:00:00Z',
    active: index !== 8,
    overdue: index === 0,
    due_soon: index === 1,
    blocked: index === 0,
    unlinked: view === 'production' && index === 2,
    unit: '只',
    ordered_quantity:
      index === 2 ? null : index === 6 ? '123456789.1234' : '800',
    shipped_quantity:
      view === 'orders' && index !== 2
        ? index === 6
          ? '98765432.1256'
          : '400'
        : null,
    remaining_quantity: view === 'orders' && index !== 2 ? (index === 6 ? '24691356.9978' : '400') : null,
    completed_quantity: view === 'production' && index !== 2 ? '560' : null,
    delivery_known: view === 'orders',
    engineering_total: 1,
    engineering_ready: 1,
    production_orders: 2,
    production_closed: 0,
    material_total: 4,
    material_pending: index === 0 ? 1 : 0,
    current_operation: index % 2 ? '手工缝制' : '车缝',
    operation_count: 1,
    in_progress_batches: 2,
    outsourced_batches: 1,
    waiting_batches: index === 1 ? 1 : 0,
    rejected_batches: 0,
    planned_batches: 0,
    open_tasks: index === 0 ? 2 : 0,
    blocked_tasks: index === 0 ? 1 : 0,
    unassigned_tasks: index === 0 ? 1 : 0,
    attention_task_id: index === 0 ? 100 : 0,
    attention_task: index === 0 ? '确认面料交期' : '',
    attention_reason: index === 0 ? '面料交期尚未确认' : '',
    attention_owner: '',
    attention_role: index === 0 ? 'purchase' : '',
  }
}

function sortedProgressRows(rows, params) {
  const field = params.sort_by
  if (!field) return rows
  return rows.sort((a, b) => {
    const left = a[field]
    const right = b[field]
    const missing = Number(!left) - Number(!right)
    if (missing) return missing
    const primary = left.localeCompare(right) * (params.sort_direction === 'desc' ? -1 : 1)
    if (primary) return primary
    return a.line ? a.order_no.localeCompare(b.order_no) || a.line.line_no - b.line.line_no || a.id - b.id : b.id - a.id
  })
}

function orderLineageFixture(row, restricted) {
  const doc = (type, number, parent, status, extra = {}) => ({
    id: row.id,
    document_type: type,
    number,
    upstream_number: parent,
    status,
    business_date: '2026-09-21',
    detail: '',
    ...extra,
  })
  const stage = (key, documents, readable = true) => ({
    stage_key: key,
    readable,
    documents,
    document_count: documents.length,
    truncated: false,
  })
  return {
    finance_visible: !restricted,
    procurement_amounts_visible: !restricted,
    sales_amounts_visible: false,
    settlement_amounts_visible: !restricted,
    stages: [
      stage('sales_order', [doc('sales_order', row.order_no, '', row.status)]),
      stage('procurement', restricted ? [] : [
        doc('material_review', '', row.order_no, 'APPROVED'),
        doc('purchase_order', 'PO-LINK-01', row.order_no, 'approved', { amount_text: 'CNY 950' }),
        doc('purchase_receipt', 'RCV-LINK-01', 'PO-LINK-01', 'POSTED', { quantity: '80', unit: '米' }),
      ], !restricted),
      stage('production', restricted ? [] : [doc('production_order', 'MO-LINK-01', row.order_no, 'RELEASED')], !restricted),
      stage('quality_inbound', restricted ? [] : [doc('production_inspection', 'QI-LINK-01', 'WIP-LINK-01', 'PASSED', { detail: 'PASS' })], !restricted),
      stage('shipment', [doc('shipment', 'SHP-LINK-01', row.order_no, 'SHIPPED', { detail: 'APPROVED', quantity: '400', unit: '只' })]),
      ...(restricted ? [] : [stage('finance', [
        doc('receivable', 'AR-LINK-01', 'SHP-LINK-01', 'POSTED', { amount_text: 'CNY 800', balance_text: 'CNY 200' }),
        doc('allocation', 'PAY-LINK-01', 'AR-LINK-01', 'POSTED', { amount_text: 'CNY 600', detail: 'POSTED' }),
      ])]),
    ],
  }
}

export function progressFixtureData(
  params = {},
  { restricted = false, detail = false, boardRows } = {}
) {
  const view = params.view || 'orders'
  const access = {
    sales: true,
    production: !restricted,
    wip: !restricted,
    tasks: !restricted,
  }
  const snapshot_at = '2026-09-24T04:00:00Z'
  if (detail) {
    const row = progressFixtureRow(Number(params.id) - 1, view)
    const record = {
      id: 1,
      kind: view === 'orders' ? 'sales_line' : 'production_line',
      number: '1',
      label: '云朵小熊',
      status: 'CONFIRMED',
      quantity: '800',
      unit: '只',
      date: '2026-09-26',
      owner: '',
      role: '',
      note: view === 'orders' ? '已出货 400' : '未关联销售订单',
      parent_id: row.id,
    }
    const sections = { lines: [record] }
    if (!restricted) {
      const production = view === 'orders' ? progressFixtureRow(9, 'production') : row
      row.material_total = 1
      Object.assign(sections, {
        production: [
          {
            ...record,
            id: production.id,
            kind: 'production',
            number: production.order_no,
            label: '',
            status: production.status,
            note: '',
            parent_id: production.id,
          },
        ],
        materials: [
          {
            ...record,
            kind: 'material',
            number: 'MAT-01',
            label: '短毛绒面料',
            status: row.material_pending ? 'PENDING' : 'ISSUED',
            quantity: '120',
            original_quantity: '120',
            issued_quantity: row.material_pending ? '80.000000' : '120.000000',
            material_replaced: false,
            unit: '米',
            note: '',
            parent_id: production.id,
          },
        ],
        batches: [
          {
            ...record,
            kind: 'batch',
            number: 'BATCH-01',
            label: '手工缝制',
            status: 'WAITING_QUALITY',
            quantity: '200',
            step_no: 30,
            start_date: '2026-09-21',
            note: '',
            parent_id: 10,
          },
        ],
        tasks: [
          {
            ...record,
            id: 100,
            kind: 'task',
            number: 'TASK-0100',
            label: '确认面料交期',
            status: 'blocked',
            quantity: '',
            unit: '',
            role: 'purchase',
            note: '面料交期尚未确认',
          },
        ],
      })
    }
    const result = { row, sections, task_total: sections.tasks?.length || 0, has_more: {}, snapshot_at, access }
    if (view === 'orders') {
      Object.assign(record, { production_base: '806', sample_quantity: '6' })
      result.lineage = orderLineageFixture(row, restricted)
    }
    return result
  }
  if (params.display === 'lines') {
    const base = Array.from({ length: 24 }, (_, i) => {
      const order = progressFixtureRow(Math.floor(i / 2))
      const delivery_status = i % 2 ? 'due_soon' : 'overdue'
      return {
        ...order,
        id: 101 + i,
        product: i % 2 ? '星星挂兔' : order.product,
        product_count: 1,
        ordered_quantity: '120',
        shipped_quantity: i === 4 ? null : i % 2 ? '0' : '48',
        delivery_known: i !== 4,
        unit: i % 2 ? '套' : '只',
        due_date: i % 2 ? '2026-09-26' : '2026-09-22',
        overdue: i % 2 === 0 && i !== 4,
        due_soon: i % 2 === 1,
        line: {
          sales_order_id: order.id,
          line_no: i % 2 + 1,
          customer_product_no: i === 0 ? 'STYLE-0001' : '',
          delivery_status: i === 4 ? 'unknown' : delivery_status,
          remaining_quantity: i === 4 ? null : i % 2 ? '120' : '72',
        },
      }
    }).filter((row) =>
      (!params.id || row.line.sales_order_id === params.id) &&
      (!params.keyword || [row.product, row.order_no, row.customer].some((s) => s.includes(params.keyword)))
    )
    const count = (key) => base.filter((row) => row.line.delivery_status === key).length
    const matched = !params.delivery_status || params.delivery_status === 'all'
      ? base : base.filter((row) => row.line.delivery_status === params.delivery_status)
    const offset = params.offset || 0
    return {
      snapshot_at,
      access,
      total: matched.length,
      rows: sortedProgressRows(matched, params).slice(offset, offset + (params.limit || 20)),
      counts: {
        total: base.length,
        overdue: count('overdue'),
        due_soon: count('due_soon'),
        undated: 0,
        unlinked: 0,
        blocked: 0,
        delivery: { closed: 0, unknown: count('unknown'), delivered: 0 },
      },
    }
  }
  const records = boardRows ?? Array.from({ length: 25 }, (_, i) =>
    ({ ...progressFixtureRow(i, view), ...(view === 'orders' && i === 2 ? { delivered_line_count: 0 } : {}) })
  )
  const base = records.filter(
    (row) =>
      (!params.id || params.id === row.id) &&
      (params.scope === 'all' ||
        (params.scope === 'ended' ? !row.active : row.active)) &&
      (!params.keyword ||
        [
          row.order_no,
          row.customer,
          row.product,
          row.sales_owner,
          row.attention_owner,
          row.attention_role,
        ].some((s) => s.includes(params.keyword))) &&
      (!params.owner || row.sales_owner.includes(params.owner)) &&
      (!params.owner_name || [row.sales_owner, row.attention_owner].includes(params.owner_name))
  )
  const matching = (candidate) => base.filter((row) =>
    (!candidate.blocked_only || (!restricted && row.blocked)) &&
    (!candidate.unlinked_only || row.unlinked) &&
    (candidate.due_status === 'undated'
      ? !row.due_date
      : (!candidate.due_status || candidate.due_status === 'all' || row[candidate.due_status]) &&
        (!candidate.date_from || row.due_date >= candidate.date_from) &&
        (!candidate.date_to || (row.due_date && row.due_date <= candidate.date_to)))
  )
  const counts = {
    ...Object.fromEntries(['all', 'overdue', 'due_soon', 'undated'].map((due_status) => [
      due_status === 'all' ? 'total' : due_status,
      matching({ ...params, due_status }).length,
    ])),
    blocked: matching({ ...params, blocked_only: true }).length,
    unlinked: matching({ ...params, unlinked_only: true }).length,
  }
  const matches = matching(params)
  const rows = sortedProgressRows(matches, params)
    .slice(params.offset || 0, (params.offset || 0) + (params.limit || 20))
    .map((r) =>
      restricted
        ? {
            ...r,
            production_orders: 0,
            material_total: 0,
            material_pending: 0,
            in_progress_batches: 0,
            outsourced_batches: 0,
            waiting_batches: 0,
            current_operation: '',
            operation_count: 0,
            open_tasks: 0,
            blocked_tasks: 0,
            unassigned_tasks: 0,
            attention_task_id: 0,
            attention_task: '',
            attention_reason: '',
            attention_role: '',
          }
        : r
    )
  return { rows, total: matches.length, counts, snapshot_at, access }
}
