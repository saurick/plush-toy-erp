import assert from 'node:assert/strict'
import test from 'node:test'
import {
  purchaseFollowupPageChange,
  purchaseFollowupParams,
  purchaseFollowupStages,
  purchaseFollowupFocus,
  arrivalCalendarOpen,
  showsArrivalCalendar,
} from './purchaseFollowup.mjs'
import {
  purchaseMaterialMatchesSupplier,
  purchaseMaterialOption,
} from './purchaseMaterialSupplier.mjs'

test('supplier-bound identities cannot be selected for another factory; shared catalog entries remain available', () => {
  assert.equal(purchaseMaterialMatchesSupplier({ supplier_id: 3 }, 2), false)
  assert.equal(purchaseMaterialMatchesSupplier({ supplier_id: 3 }, '3'), true)
  assert.equal(purchaseMaterialMatchesSupplier({ supplier_id: null }, 2), true)
  const wrong = purchaseMaterialOption(
    { id: 1, name: '绒布', supplier_id: 3, supplier_item_no: 'A-1' },
    2
  )
  assert.equal(wrong.disabled, true)
  assert.match(wrong.label, /A-1.*其他厂商/)
})
test('filter changes reset paging while next page keeps the server filter', () => {
  const prior = { filter: 'overdue', page: 8, confirmation: 'confirmed' }
  const next = purchaseFollowupPageChange(prior, {
    filter: 'pending_inspection',
  })
  assert.equal(next.page, 1)
  const params = purchaseFollowupParams(
    { ...next, page: 2 },
    { supplierID: '8', keyword: '测试', orderID: '4' }
  )
  assert.deepEqual(params, {
    kind: 'pending_inspection',
    confirmation: 'all',
    start_date: '',
    selected_date: '',
    keyword: '测试',
    supplier_id: 8,
    order_id: 4,
    limit: 25,
    offset: 25,
  })
})

test('visible calendar and results share the selected date and confirmation filter', () => {
  const dateState = { filter: 'date', selectedDate: '2026-11-06', confirmation: 'confirmed', page: 4 }
  assert.equal(purchaseFollowupParams(dateState).selected_date, '2026-11-06')
  assert.equal(purchaseFollowupParams(dateState).confirmation, 'confirmed')
  const reset = purchaseFollowupPageChange(dateState, { filter: 'all', confirmation: 'all', selectedDate: '' })
  assert.equal(reset.page, 1)
  assert.equal(reset.selectedDate, '')
  assert.equal(reset.confirmation, 'all')
  const rejected = purchaseFollowupPageChange(dateState, { filter: 'rejected' })
  assert.equal(rejected.filter, 'rejected')
  assert.equal(rejected.confirmation, 'all')
  assert.equal(rejected.selectedDate, '')
})

test('calendar paging retains the selected range until a filter change', () => {
  const list = { filter: 'rejected', page: 2 }
  assert.equal(purchaseFollowupParams(list).offset, 25)
  const resized = purchaseFollowupPageChange(list, { pageSize: 50 })
  assert.equal(purchaseFollowupParams(resized).offset, 0)
  assert.equal(purchaseFollowupParams({ ...resized, page: 3 }).offset, 100)
  assert.equal(purchaseFollowupParams({ pageSize: 500 }).limit, 25)
  assert.equal(purchaseFollowupParams(purchaseFollowupPageChange(resized, { filter: 'all' })).limit, 50)
  for (const filter of ['date', 'period', 'due_soon']) {
    const active = { filter, startDate: '2026-11-01', selectedDate: '2026-11-06', confirmation: 'confirmed', page: 4 }
    const cleared = purchaseFollowupPageChange(active, { filter: filter === 'due_soon' ? filter : 'all', confirmation: 'all' })
    const params = purchaseFollowupParams(cleared)
      assert.equal(params.kind, filter === 'due_soon' ? filter : 'all')
    assert.equal(params.confirmation, 'all')
    assert.equal(params.start_date, '2026-11-01')
    assert.equal(params.selected_date, '')
    assert.equal(params.offset, 0)
  }
})

test('采购阶段仅显示获准类别，隐藏空的收货阶段', () => {
  assert.deepEqual(purchaseFollowupStages().map(({ kinds }) => kinds), [
    ['overdue', 'due_soon', 'scheduled', 'unscheduled'],
  ])
  assert.deepEqual(purchaseFollowupStages({ quality: true, commercial: true, finance: true }).map(({ kinds }) => kinds), [
    ['overdue', 'due_soon', 'scheduled', 'unscheduled', 'missing_price'],
    ['rejected', 'pending_inspection', 'ready_inbound', 'unsettled'],
  ])
  assert.deepEqual(purchaseFollowupStages({ quality: true })[1].kinds, ['rejected', 'pending_inspection', 'ready_inbound'])
})

test('非排程类别和旧缓存均不带交期来源，返回排程保留窗口与分页规格', () => {
  const prior = { page: 5, pageSize: 50, filter: 'date', confirmation: 'unconfirmed', startDate: '2026-10-01', selectedDate: '2026-10-02' }
  for (const filter of ['rejected', 'pending_inspection', 'ready_inbound', 'unsettled', 'missing_price', 'unscheduled']) {
    const next = purchaseFollowupPageChange(prior, { filter })
    assert.equal(showsArrivalCalendar(filter), false)
    assert.equal(next.confirmation, 'all')
    assert.equal(next.selectedDate, '')
    assert.equal(purchaseFollowupParams({ ...prior, filter }).confirmation, 'all')
    assert.equal(purchaseFollowupParams(next).offset, 0)
    const back = purchaseFollowupPageChange(next, { filter: 'due_soon' })
    assert.equal(back.startDate, prior.startDate)
    assert.equal(back.pageSize, 50)
    assert.equal(back.confirmation, 'all')
  }
  for (const key of ['date', 'period', 'all', 'overdue', 'due_soon', 'scheduled']) {
    assert.equal(showsArrivalCalendar(key), true)
    assert.equal(purchaseFollowupParams({ ...prior, filter: key }).confirmation, 'unconfirmed')
  }
})

test('一级阶段和细分条件共享分页范围，收起日历保留日期，离开排程清空残值', () => {
  const stages = purchaseFollowupStages({ quality: true, commercial: true })
  assert.equal(purchaseFollowupFocus('all', stages), undefined)
  assert.equal(purchaseFollowupFocus('pr_stage', purchaseFollowupStages()), undefined)
  assert.equal(arrivalCalendarOpen({}), false)
  for (const stage of stages) {
    for (const filter of [stage.key, ...stage.kinds]) {
      assert.equal(purchaseFollowupFocus(filter, stages), stage)
      assert.equal(purchaseFollowupParams({ filter }).kind, filter)
    }
  }
  const date = purchaseFollowupPageChange({ filter: 'po_stage', confirmation: 'confirmed', page: 3 },
    { filter: 'date', selectedDate: '2026-12-31' })
  assert.equal(arrivalCalendarOpen(date), true)
  assert.equal(purchaseFollowupFocus(date.filter, stages).key, 'po_stage')
  assert.equal(arrivalCalendarOpen({ ...date, calendarOpen: false }), false)
  assert.deepEqual(purchaseFollowupParams({ ...date, calendarOpen: false }), purchaseFollowupParams(date))
  const pr = purchaseFollowupPageChange(date, { filter: 'pr_stage' })
  assert.equal(pr.calendarOpen, false)
  assert.equal(pr.selectedDate, '')
  assert.equal(pr.confirmation, 'all')
  assert.equal(pr.page, 1)
  assert.equal(arrivalCalendarOpen(purchaseFollowupPageChange(pr, { filter: 'po_stage' })), false)
  assert.equal(arrivalCalendarOpen(purchaseFollowupPageChange(pr, { filter: 'period' })), true)
})
