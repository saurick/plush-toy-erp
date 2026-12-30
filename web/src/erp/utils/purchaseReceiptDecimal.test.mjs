import assert from 'node:assert/strict'
import test from 'node:test'

import {
  comparePurchaseReceiptQuantityTotals,
  formatPurchaseReceiptQuantityTotal,
  sumPurchaseReceiptQuantities,
} from './purchaseReceiptDecimal.mjs'

test('purchase receipt quantity summaries preserve numeric(20,6) boundary values', () => {
  assert.equal(
    sumPurchaseReceiptQuantities([
      { quantity: '0.000001' },
      { quantity: '1.000001' },
    ]),
    '1.000002'
  )
  assert.equal(
    formatPurchaseReceiptQuantityTotal([
      { quantity: '99999999999999.999999' },
    ]),
    '99999999999999.999999'
  )
})

test('purchase receipt quantity sorting distinguishes adjacent maximum values', () => {
  const lower = [{ quantity: '99999999999999.999998' }]
  const higher = [{ quantity: '99999999999999.999999' }]
  assert.equal(comparePurchaseReceiptQuantityTotals(lower, higher), -1)
  assert.equal(comparePurchaseReceiptQuantityTotals(higher, lower), 1)
  assert.equal(comparePurchaseReceiptQuantityTotals(higher, higher), 0)
})

test('混单位先分组再按精确数量排序，正反排序都把缺单位放在最后', () => {
  const pcs = (quantity) => [{ unit_id: '01', quantity }]
  const ten = pcs('10')
  const two = [{ unit_id: 1, quantity: '2' }]
  const meter = [{ unit_id: 2, quantity: '1' }]
  const missing = [{ quantity: '0.01' }]
  const mixed = [...ten, ...meter]
  const compare = comparePurchaseReceiptQuantityTotals
  assert.ok(compare(two, ten) < 0 && compare(ten, meter) < 0 && compare(two, meter) < 0)
  assert.deepEqual([ten, missing, meter, two].sort(compare), [two, ten, meter, missing])
  assert.deepEqual([ten, missing, meter, two].sort((a, b) => -compare(a, b, 'descend')), [meter, ten, two, missing])
  assert.equal(compare(mixed, [...meter, ...ten]), 0)
  assert.ok(compare(ten, pcs('10.000000'), 'ascend', 3, 5) < 0)
})
