import assert from 'node:assert/strict'
import test from 'node:test'
import {
  purchaseFollowupPageChange,
  purchaseFollowupParams,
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
