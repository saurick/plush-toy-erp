import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'

async function setup(t, kind, rpc) {
  const ui = await businessFormHarness(t, { rpc })
  const { default: Summary } = await import('./MobileWorkbenchSummary.jsx')
  const { MemoryRouter } = await import('react-router-dom')
  const render = (actions, refreshKey = 0) => ui.render(h(MemoryRouter, null, h(Summary, {
    option: { value: kind },
    refreshKey,
    visible: true,
    tasks: [],
    profile: { id: 3, permissions: actions, effective_session: { actions } },
    scrollRef: { current: null },
  })))
  const rows = () => [...document.querySelectorAll('button.mobile-task-workbench__row')]
  return { ...ui, render, rows }
}

for (const [kind, method, description] of [
  ['sales-orders', 'list_sales_order_summary', '暂无销售订单明细'],
  ['materials', 'list_engineering_material_requests', '暂无用料申请'],
]) {
  test(`汇总列表使用共享空提示：${description}`, async (t) => {
    const ui = await setup(t, kind, async (called) => {
      assert.equal(called, method)
      return { data: { items: [], total: 0 } }
    })
    await ui.render([])
    const empty = document.querySelector('[data-empty-state="empty"]')
    assert.equal(empty?.dataset.emptyVariant, 'default')
    assert.equal(empty.querySelector('.ant-empty-description').textContent, description)
  })
}

test('续载重试保留原有卡片及错误行占位，新行到达后才替换', async (t) => {
  let resolveRetry
  const offsets = []
  const row = (id) => ({ id, sales_order_id: id, order_no: `SO-${id}`, requested_product_name: '样品' })
  const ui = await setup(t, 'sales-orders', async (method, params) => {
    assert.equal(method, 'list_sales_order_summary')
    offsets.push(params.offset)
    if (offsets.length === 1) return { data: { items: [row(1)], total: 2 } }
    if (offsets.length === 2) throw new Error('模拟续载失败')
    return new Promise((resolve) => { resolveRetry = resolve })
  })
  await ui.render([])
  await ui.click(ui.button('再显示 1 项'))
  const retry = ui.button('重试')
  await ui.click(retry)
  assert.equal(ui.rows().length, 1)
  assert.equal(retry.isConnected, true)
  assert.equal(retry.disabled, true)
  assert.match(document.body.textContent, /正在重试加载/u)
  await act(async () => resolveRetry({ data: { items: [row(2)], total: 2 } }))
  assert.deepEqual(offsets, [0, 1, 1])
  assert.equal(ui.rows().length, 2)
  assert.equal(retry.isConnected, false)
  assert.doesNotMatch(document.body.textContent, /继续加载失败|正在重试加载/u)
})

test('收付款空结果刷新中和失败时隐藏旧提示，重试及切换全部历史后按当前范围说明', async (t) => {
  let rejectRefresh
  let calls = 0
  const ui = await setup(t, 'payments', async (method) => {
    assert.equal(method, 'list_finance_payments')
    if (++calls === 2) return new Promise((_, reject) => { rejectRefresh = reject })
    return { data: { totals: [], total: 0 } }
  })
  const actions = [PermissionCode.FINANCE_PAYMENT_READ]
  const empty = () => document.querySelector('[data-empty-state="empty"] .ant-empty-description')?.textContent
  await ui.render(actions)
  assert.equal(empty(), '所选期间没有已入账的收付款')
  await ui.render(actions, 1)
  assert.equal(empty(), undefined)
  assert.ok(document.querySelector('[data-read-state="loading"]'))
  await act(async () => rejectRefresh(new Error('模拟刷新失败')))
  assert.equal(empty(), undefined)
  assert.ok(document.querySelector('[data-empty-state="error"]'))
  await ui.click(ui.button('重试'))
  assert.equal(empty(), '所选期间没有已入账的收付款')
  await ui.click(ui.button('全部历史'))
  assert.equal(empty(), '没有已入账的收付款')
  assert.equal(calls, 4)
})

test('销售订单按明细原位展开，区分零和缺值，权限变化清除旧字段与附件', async (t) => {
  const row = {
    id: 7,
    sales_order_id: 13,
    order_no: 'SO-13',
    requested_product_name: '样品',
    customer_product_no: 'C-01',
    customer_order_no: 'PO-07',
    order_category: 'NEW',
    ordered_quantity: '12',
    pre_shipment_sample_quantity: '0',
    production_quantity: '12',
    unit_name: '只',
    sales_owner: '跟单甲',
    designer: '设计乙',
    process_requirement: '印花',
    note: '核对尺寸',
    unit_price: '18.42',
    currency: 'CNY',
    order_date: 1800000000,
    planned_delivery_date: 1800086400,
  }
  const ui = await setup(t, 'sales-orders', async (method) => {
    assert.equal(method, 'list_sales_order_summary')
    return { data: { items: [row, { ...row, id: 8, customer_product_no: 'C-02' }], total: 2 } }
  })
  const commercial = [PermissionCode.SALES_ORDER_READ, PermissionCode.FIELD_SALES_COMMERCIAL_READ]
  await ui.render([...commercial, PermissionCode.FIELD_FINANCE_SETTLEMENT_READ])
  const [first, second] = ui.rows()
  assert.equal(first.getAttribute('aria-expanded'), 'false')
  await ui.click(first)
  assert.equal(first.getAttribute('aria-expanded'), 'true')
  const details = () => document.querySelector('.mobile-task-workbench__fields')?.textContent
  assert.match(details(), /客户款号C-01客户订单号PO-07下单日期.*计划交期.*订单数量12 只船头样0 只生产数量12 只未出货数量—/u)
  assert.match(details(), /单价18.42币种CNY跟单业务员跟单甲设计师设计乙订单分类新单工艺要求印花备注核对尺寸/u)
  assert.ok(ui.button('查看订单附件').querySelector('.anticon svg'))
  assert.equal(document.querySelector('a[href]'), null)
  await ui.click(second)
  assert.equal(first.getAttribute('aria-expanded'), 'false')
  assert.match(details(), /C-02/u)
  await ui.click(second)
  assert.equal(details(), undefined)
  await ui.render(commercial)
  await ui.click(ui.rows()[0])
  assert.match(details(), /单价18.42/u)
  assert.doesNotMatch(details(), /币种|CNY/u)
  await ui.render([])
  assert.equal(details(), undefined)
  await ui.click(ui.rows()[0])
  assert.doesNotMatch(details(), /单价|18.42|币种|CNY/u)
  assert.equal(ui.button('查看订单附件'), undefined)
})

test('收付明细按期间币种方向读取，失败重试，切换期间清除上次明细', async (t) => {
  const calls = []
  let fail = true
  const group = { status: 'POSTED', currency: 'CNY', direction: 'RECEIPT', amount: '125', count: 1 }
  const ui = await setup(t, 'payments', async (method, params) => {
    assert.equal(method, 'list_finance_payments')
    calls.push(params)
    if (params.include_totals) return { data: { totals: [group], total: 1 } }
    if (fail) {
      fail = false
      throw new Error('模拟明细读取失败')
    }
    if (params.direction === 'DISBURSEMENT') return { data: { payments: [], total: 0 } }
    const item = {
      ...group,
      id: 3,
      payment_no: 'PAY-03',
      occurred_at: 1800000000,
      account_ref: '账户摘要甲',
      evidence_ref: '凭证乙',
      kind: 'ADVANCE',
      source_no: 'SO-42',
    }
    return { data: { payments: [item], total: 1 } }
  })
  await ui.render([PermissionCode.FINANCE_PAYMENT_READ])
  assert.equal(calls.length, 1)
  await ui.click(ui.rows()[0])
  assert.ok(document.querySelector('[role="alert"]'))
  await ui.click(ui.button('重试'))
  assert.deepEqual(calls[2], {
    status: 'POSTED',
    currency: 'CNY',
    direction: 'RECEIPT',
    offset: 0,
    limit: 20,
    date_from: calls[0].date_from,
    date_to: calls[0].date_to,
  })
  assert.match(document.body.textContent, /PAY-03.*实际收付日期.*CNY 125.00.*账户摘要甲.*凭证乙.*SO-42/u)
  await ui.click(ui.rows()[1])
  assert.equal(calls.at(-1).direction, 'DISBURSEMENT')
  assert.equal(
    document.querySelector('.mobile-task-workbench__detail [data-empty-variant="inline"][data-empty-state="empty"]')?.textContent,
    '没有符合条件的已入账记录'
  )
  for (const label of ['今天', '上月', '全部历史', '本月']) {
    await ui.click(ui.button(label))
    const query = calls.at(-1)
    assert.equal(query.include_totals, true)
    assert.equal(Object.hasOwn(query, 'date_from'), label !== '全部历史')
    if (label === '今天') assert.equal(query.date_from, query.date_to)
    assert.equal(document.querySelector('.mobile-task-workbench__detail'), null)
  }
  assert.equal(calls.length, 8)
})

test('切换收付方向时中止上次查询，迟到的结果不会覆盖当前流水', async (t) => {
  let pending
  const base = { currency: 'CNY', status: 'POSTED', count: 1, amount: '10' }
  const totals = ['RECEIPT', 'DISBURSEMENT'].map((direction) => ({ ...base, direction }))
  const ui = await setup(t, 'payments', async (method, params, options) => {
    assert.equal(method, 'list_finance_payments')
    if (params.include_totals) return { data: { totals, total: 2 } }
    if (params.direction === 'RECEIPT') {
      return new Promise((resolve) => { pending = { resolve, signal: options.signal } })
    }
    return { data: { payments: [{ ...totals[1], id: 4, payment_no: 'PAY-04' }], total: 1 } }
  })
  await ui.render([PermissionCode.FINANCE_PAYMENT_READ])
  await ui.click(ui.rows()[0])
  assert.match(document.body.textContent, /正在读取收付款明细/u)
  await ui.click(ui.rows()[1])
  assert.equal(pending.signal.aborted, true)
  await act(async () => pending.resolve({ data: { payments: [{ ...totals[0], id: 2, payment_no: 'OLD-02' }], total: 1 } }))
  assert.match(document.body.textContent, /PAY-04/u)
  assert.doesNotMatch(document.body.textContent, /OLD-02/u)
})
