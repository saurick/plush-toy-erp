import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkCenterTablePagination } from './workCenterPagination.mjs'
import {
  desktopSummaryOptions,
  getWorkbenchSummaryOptions,
  postedPaymentRows,
  postedPaymentQuery,
  postedPaymentDetails,
  readPaymentSummaryPeriod,
  readSalesSummaryFilters,
  salesSummarySortFields,
  summaryPage,
  updateSummarySearch,
} from './workbenchSummary.mjs'

const actions = [
  'erp.workbench.read',
  'sales_order.read',
  'sales_order_item.read',
  'engineering.material.read',
]
function profile(permissions = actions) {
  return {
    permissions,
    roles: [{ role_key: 'custom-combined-role' }],
    effective_session: { pages: ['global-dashboard'], actions },
  }
}

test('workbench summaries follow effective capabilities for custom and combined roles', () => {
  assert.deepEqual(
    getWorkbenchSummaryOptions(profile()).map((item) => item.value),
    ['sales-orders', 'materials']
  )
  assert.deepEqual(
    getWorkbenchSummaryOptions(
      profile(actions.filter((key) => key !== 'engineering.material.read'))
    ).map((item) => item.value),
    ['sales-orders']
  )
  assert.deepEqual(
    getWorkbenchSummaryOptions(
      profile(actions.filter((key) => key !== 'sales_order_item.read'))
    ).map((item) => item.value),
    ['materials']
  )
  for (const missing of ['erp.workbench.read', 'sales_order.read']) {
    assert.deepEqual(
      getWorkbenchSummaryOptions(
        profile(actions.filter((key) => key !== missing))
      ),
      []
    )
  }
  assert.deepEqual(
    getWorkbenchSummaryOptions({
      ...profile(),
      is_super_admin: true,
      effective_session: { pages: [], actions },
    }),
    []
  )
  assert.deepEqual(
    getWorkbenchSummaryOptions({
      ...profile(),
      effective_session: { pages: ['global-dashboard'], actions: [] },
    }),
    []
  )
  assert.deepEqual(getWorkbenchSummaryOptions(null), [])
})

test('收付款汇总需要工作概览和收付款的有效读取权限，单一或组合岗位均可查看', () => {
  const options = (permissions, effective = permissions, pages = ['global-dashboard']) =>
    getWorkbenchSummaryOptions({ permissions, effective_session: { actions: effective, pages } }).map((item) => item.value)
  const finance = ['erp.workbench.read', 'finance.payment.read']
  assert.deepEqual(options(finance), ['payments'])
  assert.deepEqual(options([...actions, ...finance]), ['sales-orders', 'materials', 'payments'])
  assert.deepEqual(options(['finance.payment.read']), [])
  assert.deepEqual(options(finance, ['erp.workbench.read']), [])
  assert.deepEqual(options(['erp.workbench.read'], finance), [])
  assert.deepEqual(options(finance, finance, []), [])
})

test('收付款期间使用中国业务日，本月截至当天，上月包含自然月首尾', () => {
  const read = (period = '', today = '2026-11-18') =>
    readPaymentSummaryPeriod(new URLSearchParams({ 'payments.period': period }), today)
  assert.deepEqual(read(), { period: 'month', dateFrom: '2026-11-01', dateTo: '2026-11-18' })
  assert.deepEqual(read('today'), { period: 'today', dateFrom: '2026-11-18', dateTo: '2026-11-18' })
  assert.deepEqual(read('last-month', '2026-01-01'), { period: 'last-month', dateFrom: '2025-12-01', dateTo: '2025-12-31' })
  assert.deepEqual(read('last-month', '2024-03-01'), { period: 'last-month', dateFrom: '2024-02-01', dateTo: '2024-02-29' })
  assert.deepEqual(read('all'), { period: 'all', dateFrom: '', dateTo: '' })
})

test('收付款仅恢复完整有效的自定义范围，历史单日链接映射为同日起止', () => {
  const read = (query) => readPaymentSummaryPeriod(new URLSearchParams(query), '2026-11-18')
  const month = read('')
  for (const query of [
    'payments.period=unknown',
    'payments.period=custom&payments.from=2026-10-31',
    'payments.period=custom&payments.from=2026-10-31&payments.to=2026-02-31',
    'payments.period=custom&payments.from=2026-11-01&payments.to=2026-10-31',
    'payments.date=2026-02-31',
  ]) {
    assert.deepEqual(read(query), month)
  }
  assert.deepEqual(read('payments.period=custom&payments.from=2026-10-31&payments.to=2026-11-01'), {
    period: 'custom', dateFrom: '2026-10-31', dateTo: '2026-11-01',
  })
  const singleDay = { period: 'custom', dateFrom: '2026-10-31', dateTo: '2026-10-31' }
  assert.deepEqual(read('payments.date=2026-10-31'), singleDay)
  assert.deepEqual(read('payments.period=custom&payments.from=2026-10-31&payments.to=2026-10-31'), singleDay)
  assert.deepEqual(read('payments.period=all&payments.date=2026-10-31&payments.from=2026-10-31&payments.to=2026-11-01'), {
    period: 'all', dateFrom: '', dateTo: '',
  })
})

test('switching summary filters preserves workbench and other summary state', () => {
  const params = new URLSearchParams(
    'view=summary&queue=ready&page=3&materials.status=APPROVED&sales.page=4'
  )
  const updated = updateSummarySearch(params, 'sales', {
    q: 'SO-TEST',
    from: '2026-09-01',
    to: '2026-09-02',
  })
  assert.equal(updated.get('sales.page'), null)
  assert.equal(updated.get('materials.status'), 'APPROVED')
  assert.equal(updated.get('page'), '3')
  assert.equal(params.get('sales.page'), '4')
  assert.deepEqual(readSalesSummaryFilters(updated), {
    keyword: 'SO-TEST',
    customer: '',
    sales_owner: '',
    lifecycle_status: '',
    date_field: 'order_date',
    date_from: '2026-09-01T00:00:00+08:00',
    date_to: '2026-09-02T23:59:59+08:00',
    limit: 20,
    offset: 0,
  })
  assert.equal(
    readSalesSummaryFilters(updateSummarySearch(updated, 'sales', { page: 2 }))
      .offset,
    20
  )
})

test('工作概览分页按所选条数计算偏移，切换条数或筛选只重置当前汇总的页码', () => {
  let params = new URLSearchParams('sales.page=2&sales.size=50&sales.layout=sheet&materials.page=3&materials.size=20')
  const pager = createWorkCenterTablePagination({
    current: 2,
    pageSize: 50,
    total: 215,
    onChange: (page, size) => { params = updateSummarySearch(params, 'sales', { page, size }) },
  })
  assert.deepEqual(pager.pageSizeOptions, [20, 50, 100])
  assert.equal(pager.showSizeChanger['aria-label'], '每页条数')
  pager.onChange(3, 50)
  assert.equal(readSalesSummaryFilters(params).offset, 100)
  pager.onChange(2, 100)
  assert.equal(readSalesSummaryFilters(params).limit, 100)
  assert.equal(readSalesSummaryFilters(params).offset, 0)
  assert.equal(params.get('sales.layout'), 'sheet')
  assert.equal(params.get('materials.page'), '3')
  assert.equal(params.get('materials.size'), '20')
  const filtered = updateSummarySearch(params, 'sales', { q: '产品' })
  assert.equal(filtered.has('sales.page'), false)
  assert.equal(readSalesSummaryFilters(filtered).limit, 100)
  for (const size of ['0', '5', '200', 'bad']) {
    const filters = readSalesSummaryFilters(updateSummarySearch(params, 'sales', { size, page: 2 }))
    assert.equal(filters.limit, 20)
    assert.equal(filters.offset, 20)
  }
})

test('URL paging and filters reject malformed values without inventing dates', () => {
  for (const value of ['1.2', '-1', '100001', 'Infinity', 'oops', null]) {
    assert.equal(summaryPage(value), 1)
  }
  const result = readSalesSummaryFilters(
    new URLSearchParams(
      'sales.status=unknown&sales.date=actual&sales.from=2026-02-31&sales.to=x&sales.page=-1'
    )
  )
  assert.equal(result.lifecycle_status, '')
  assert.equal(result.date_field, 'order_date')
  assert.equal(result.offset, 0)
  assert.equal(result.date_from, undefined)
  assert.equal(result.date_to, undefined)
})

test('summary selections use customer identity and full owner names, with visible text filters on earlier links', () => {
  const old = new URLSearchParams({ 'sales.customer': '客户', 'sales.owner': '跟单' })
  const selected = updateSummarySearch(old, 'sales', { customer_id: 42, owner_name: '跟'.repeat(128) })
  const filters = readSalesSummaryFilters(selected)
  assert.equal(filters.customer_id, 42)
  assert.equal(filters.sales_owner_name.length, 128)
  assert.equal(filters.customer, '')
  assert.equal(filters.sales_owner, '')
  assert.equal(readSalesSummaryFilters(old).customer, '客户')
  assert.equal(readSalesSummaryFilters(old).sales_owner, '跟单')
  for (const id of ['0', '-1', '1.5', '1e2', '9007199254740993']) {
    assert.equal(readSalesSummaryFilters(new URLSearchParams({ 'sales.customer_id': id })).customer_id, undefined)
  }
})

test('原表对照按来源列顺序、区分交付计划，不带入受限报价或系统产品编号', async () => {
  const { orderSheetColumns } = await import('./workbenchSummary.mjs')
  const cols = ['unit_price', 'planned_delivery_date', 'production_quantity', 'order_no', 'product_code_snapshot', 'customer_product_no', 'order_date']
    .map((dataIndex) => ({ dataIndex, title: dataIndex, hiddenByEffectiveFieldPolicy: dataIndex === 'unit_price' }))
  const sheet = orderSheetColumns(cols)
  assert.deepEqual(sheet.map((column) => column.dataIndex), ['order_date', 'order_no', 'customer_product_no', 'production_quantity', 'planned_delivery_date'])
  assert.equal(sheet[2].title, '产品编号')
  assert.equal(sheet.at(-1).title, '出货日期（计划）')
  assert.equal(cols.at(-2).title, 'customer_product_no')
})

test('按已入账原币核算收付净额，单向、净流出、零值和超大合计保持六位精度', () => {
  const receipt = { direction: 'RECEIPT', status: 'POSTED', count: 1, currency: 'CNY', amount: '100000000000000.000001' }
  const payment = { ...receipt, direction: 'DISBURSEMENT', amount: '100000000000000' }
  const totals = [receipt, payment, { ...payment, currency: 'USD', amount: '12.25' },
    { ...receipt, currency: 'JPY' }, { ...payment, currency: 'JPY', amount: receipt.amount }]
  assert.deepEqual(postedPaymentRows({ totals, total: 5 }).map((row) => [row.currency, row.net]), [
    ['CNY', '0.000001'], ['JPY', '0.00'], ['USD', '-12.25'],
  ])
  assert.deepEqual(postedPaymentRows({ totals: [], total: 0 }), [])
  assert.throws(() => postedPaymentRows({ totals: [receipt, receipt], total: 2 }))
  assert.throws(() => postedPaymentRows({ totals: [receipt], total: 2 }))
  for (const item of [{ status: 'REVERSED' }, { status: 'APPROVED' }, { amount: null }, { amount: '0.0000001' }, { direction: 'UNKNOWN' }]) {
    assert.throws(() => postedPaymentRows({ totals: [{ ...receipt, ...item }], total: 1 }))
  }
})

test('统计独立于传统汇总授权，移动端不自动继承统计', () => {
  const rights = ['erp.business_dashboard.read', 'finance.receivable.read', 'field.finance_settlement.read']
  const options = (keys) => {
    const account = profile(keys)
    account.effective_session.actions = keys
    account.effective_session.pages.push('receivables')
    assert.deepEqual(getWorkbenchSummaryOptions(account), [])
    assert.deepEqual(desktopSummaryOptions(account, []), [])
    return desktopSummaryOptions(account, ['/erp/finance/receivables']).map(({ value }) => value)
  }
  assert.deepEqual(options(rights), ['statistics'])
  for (const key of rights) assert.deepEqual(options(rights.filter((value) => value !== key)), [])
})

test('撤去单价列立即拒绝旧排序，保留关键词并从第一页查询', () => {
  const params = new URLSearchParams('sales.q=toy&sales.sort_by=unit_price&sales.sort_direction=desc&sales.page=4')
  const price = { dataIndex: 'unit_price' }
  const before = readSalesSummaryFilters(params, salesSummarySortFields([price]))
  assert.equal(before.sort_by, 'unit_price')
  assert.equal(before.offset, 3 * before.limit)
  for (const columns of [[], [{ ...price, hiddenByEffectiveFieldPolicy: true }], [{ ...price, hidden: true }]]) {
    const after = readSalesSummaryFilters(params, salesSummarySortFields(columns))
    assert.equal(after.keyword, 'toy')
    assert.equal(after.offset, 0)
    assert.equal(after.sort_by, undefined)
    assert.equal(after.sort_direction, undefined)
  }
})

test('两端收付款汇总与明细同期间，全部历史省略日期，异常分组拒绝展示', () => {
  const range = { dateFrom: '2026-12-01', dateTo: '2026-12-13' }
  const group = { currency: 'CNY', direction: 'RECEIPT' }
  assert.deepEqual(postedPaymentQuery(range), {
    status: 'POSTED', date_from: range.dateFrom, date_to: range.dateTo, include_totals: true, limit: 1,
  })
  assert.deepEqual(postedPaymentQuery({}, group, 20, 20), { ...group, status: 'POSTED', limit: 20, offset: 20 })
  const item = { ...group, status: 'POSTED', amount: '125.01' }
  assert.deepEqual(postedPaymentDetails({ payments: [item] }, group).payments, [item])
  for (const patch of [{ amount: null }, { direction: 'DISBURSEMENT' }, { currency: 'USD' }, { status: 'DRAFT' }]) {
    assert.throws(() => postedPaymentDetails({ payments: [{ ...item, ...patch }] }, group))
  }
})
