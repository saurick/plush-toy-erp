import test from 'node:test'
import assert from 'node:assert/strict'
import { supplierRoles, supplierTypeForRoles, supplierTypesForFilter } from './supplierRoles.mjs'
import { buildPurchaseOrderParams } from './sourceOrderParams.mjs'

test('供应商兼营身份往返、清空和两类查询一致', () => {
  for (const type of ['material', 'outsourcing', 'mixed', 'service', undefined]) {
    assert.equal(supplierTypeForRoles(supplierRoles(type)), type)
  }
  assert.equal(supplierTypeForRoles(['outsourcing', 'material']), 'mixed')
  assert.equal(supplierTypeForRoles(['material']), 'material')
  assert.equal(supplierTypeForRoles([]), undefined)
  assert.deepEqual(supplierTypesForFilter('material'), ['material', 'mixed'])
  assert.deepEqual(supplierTypesForFilter('outsourcing'), ['outsourcing', 'mixed'])
  assert.deepEqual(supplierTypesForFilter('service'), ['service'])
})

test('采购用途可选择、修改和清空，不从供应商推测', () => {
  for (const purchase_purpose of ['regular', 'supplement', 'stock', undefined]) {
    const saved = buildPurchaseOrderParams({ supplier_id: '7', purchase_order_no: 'PO', purchase_date: '2026-12-24', purchase_purpose })
    assert.equal(saved.purchase_purpose, purchase_purpose)
  }
})
