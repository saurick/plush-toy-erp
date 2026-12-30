import assert from 'node:assert/strict'
import test from 'node:test'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

test('三单核对允许差异和分票，拒绝缺值、重复票行及超精度输入', async (t) => {
  await businessFormHarness(t)
  const { invoicePayload } = await import('./PurchaseInvoiceCheckEditor.jsx')
  const line = { receipt_item_id: 3, invoice_no: 'FP-A', quantity: '3.1', unit_price: '2.5', amount: '7' }
  const build = (...lines) => invoicePayload(5, 2, '示例厂商', 'CNY', lines)
  assert.deepEqual(build(line).items, [line])
  assert.equal(build(line, { ...line, invoice_no: 'FP-B' }).items.length, 2)
  assert.equal(build(line, { ...line, receipt_item_id: 4 }).items.length, 2)
  assert.ok(build(line, line).error)
  for (const invalid of [{ quantity: '0' }, { unit_price: '-1' }, { amount: '1.0000001' }, { amount: '' }, { invoice_no: '' }]) {
    assert.ok(build({ ...line, ...invalid }).error)
  }
})
