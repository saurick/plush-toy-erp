import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import {
  checkAdminPages,
  checkRpcCall,
} from '../../../scripts/test/rpcPageContract.mjs'

registerJSXTestLoader()
const api = await import('./purchaseApi.mjs')
const url = '/rpc/purchase'
const shared = await import('../../common/api/purchaseReceiptReadApi.mjs')
const item = {
  id: 11,
  receipt_id: 7,
  material_id: 2,
  warehouse_id: 3,
  unit_id: 4,
  lot_id: 5,
  quantity: '1',
}
const draft = { id: 7, receipt_no: 'R7', status: 'DRAFT', items: [item] }

test('共用采购入口仅查询入库单，不允许直接创建脱离订单的入库或财务事实', () => {
  assert.deepEqual(Object.keys(shared).sort(), [
    'getPurchaseReceipt',
    'listPurchaseReceipts',
  ])
  assert.equal(shared.getPurchaseReceipt, api.getPurchaseReceipt)
  assert.equal(shared.listPurchaseReceipts, api.listPurchaseReceipts)
  for (const name of [
    'createPurchaseReceiptDraft',
    'createPurchaseReceiptWithItems',
    'createQualityInspection',
    'postInventoryAdjustment',
    'generatePayable',
    'generateInvoice',
    'paySupplier',
  ]) {
    assert.equal(Object.hasOwn(api, name), false)
  }
})

for (const [name, key] of [
  ['PurchaseReceipts', 'purchase_receipts'],
  ['PurchaseReturns', 'purchase_returns'],
  ['PurchaseReceiptAdjustments', 'purchase_receipt_adjustments'],
]) {
  test(`${name} 按来源获取全部记录并拒绝跨页重复`, (t) =>
    checkAdminPages({
      setResponse: mockRpc(t),
      load: api[`listAll${name}`],
      url,
      method: `list_${key}`,
      key,
      filters: { purchase_order_id: 7 },
    }))
}

for (const [name, method, key] of [
  [
    'createPurchaseReceiptFromPurchaseOrder',
    'create_purchase_receipt_from_purchase_order',
    'purchase_receipt',
  ],
  [
    'addPurchaseReceiptItem',
    'add_purchase_receipt_item',
    'purchase_receipt_item',
  ],
  [
    'createPurchaseReturnFromReceipt',
    'create_purchase_return_from_receipt',
    'purchase_return',
  ],
  [
    'createPurchaseReturnFromQualityInspection',
    'create_purchase_return_from_quality_inspection',
    'purchase_return',
  ],
  [
    'createPurchaseReceiptAdjustmentFromReceipt',
    'create_purchase_receipt_adjustment_from_receipt',
    'purchase_receipt_adjustment',
  ],
  [
    'createPurchaseRejectionDisposition',
    'create_purchase_rejection_disposition',
    'purchase_rejection_disposition',
  ],
]) {
  test(`${name} 缺幂等键零请求，有键按原意图提交`, async (t) => {
    const setResponse = mockRpc(t)
    let writes = 0
    setResponse(() => {
      writes++
      return { data: {} }
    })
    await assert.rejects(
      api[name]({ idempotency_key: ' ' }),
      /采购入库内容有误/u
    )
    assert.equal(writes, 0)
    const line = key === 'purchase_receipt_item'
    const params = {
      idempotency_key: 'receipt-7',
      ...(line ? { receipt_id: 7, material_id: 2 } : { receipt_no: 'R7' }),
    }
    const expected = line ? item : draft
    await checkRpcCall(setResponse, () => api[name](params), {
      url,
      method,
      params,
      data: { [key]: expected },
      expected,
    })
    if (line || key === 'purchase_receipt') {
      setResponse(() => ({
        data: {
          [key]: line
            ? { ...item, material_id: 8 }
            : { ...draft, receipt_no: 'R8' },
        },
      }))
      await assert.rejects(api[name](params), { isInvalidResponse: true })
    }
  })
}

for (const [name, key] of [
  ['PurchaseReceipt', 'purchase_receipt'],
  ['PurchaseReturn', 'purchase_return'],
  ['PurchaseReceiptAdjustment', 'purchase_receipt_adjustment'],
  ['PurchaseRejectionDisposition', 'purchase_rejection_disposition'],
]) {
  for (const action of ['get', 'post', 'cancel']) {
    test(`${action}${name} 仅返回对应采购单据`, async (t) => {
      const expected = { id: 7 }
      const params = { id: 7 }
      const signal =
        action === 'get' &&
        ['PurchaseReceipt', 'PurchaseRejectionDisposition'].includes(name)
          ? new AbortController().signal
          : undefined
      await checkRpcCall(
        mockRpc(t),
        () => api[`${action}${name}`](params, { signal }),
        {
          url,
          method: `${action}_${key}`,
          params,
          data: { [key]: expected },
          expected,
          signal,
        }
      )
    })
  }
}
test('拒收处置列表保留筛选与取消信号', async (t) => {
  const { signal } = new AbortController()
  const params = { receipt_id: 7 }
  await checkRpcCall(
    mockRpc(t),
    () => api.listPurchaseRejectionDispositions(params, { signal }),
    {
      url,
      method: 'list_purchase_rejection_dispositions',
      params,
      signal,
      data: { items: [] },
    }
  )
})

test('三单核对只接受原入库单的下一版和对应分摊明细', async (t) => {
  const respond = mockRpc(t)
  const params = {
    receipt_id: 7,
    expected_revision: 2,
    idempotency_key: 'invoice-check-7',
    invoice_supplier: '示例供应商',
    invoice_currency: 'CNY',
    items: [
      { receipt_item_id: 1, invoice_no: 'FP-1', quantity: '4.00', unit_price: '5', amount: '18' },
      { receipt_item_id: 1, invoice_no: 'FP-2', quantity: '1', unit_price: '0', amount: '0' },
    ],
  }
  const line = {
    receipt_item_id: 1,
    order_no: 'PO-7',
    line_no: 1,
    material: '短毛绒',
    unit: '米',
    ordered: '10',
    received: '5',
    order_price: '5',
    receipt_price: null,
    invoiced: '5',
    invoice_amount: '18',
    differences: ['入库价格待确认'],
  }
  const previous = { receipt_id: 7, receipt_no: 'R7', revision: 2, lines: [line] }
  const first = { ...params.items[0], quantity: '4', unit_price: '5.000000' }
  const second = params.items[1]
  const saved = {
    receipt_id: 7,
    receipt_no: 'R7',
    revision: 3,
    supplier_name: '示例供应商',
    currency: 'CNY',
    invoice_supplier: params.invoice_supplier,
    invoice_currency: params.invoice_currency,
    lines: [line],
    items: [second, first],
    differences: [],
  }
  respond(() => ({ data: saved }))
  assert.deepEqual(await api.savePurchaseInvoiceCheck(params, previous), saved)
  assert.deepEqual(await api.getPurchaseInvoiceCheck({ receipt_id: 7, revision: 3 }), saved)
  await assert.rejects(api.getPurchaseInvoiceCheck({ receipt_id: 8, revision: 3 }), { isInvalidResponse: true })
  await assert.rejects(api.getPurchaseInvoiceCheck({ receipt_id: 8 }), { isInvalidResponse: true })
  await assert.rejects(api.savePurchaseInvoiceCheck({ ...params, receipt_id: 8 }, previous), /入库单已变更/u)
  await assert.rejects(api.getPurchaseInvoiceCheck({ receipt_id: 7, revision: 2 }), { isInvalidResponse: true })
  await assert.rejects(api.savePurchaseInvoiceCheck(params, { ...previous, revision: 1 }), { isInvalidResponse: true })
  for (const mismatch of [
    { receipt_id: 8 },
    { receipt_id: undefined },
    { receipt_no: 'R8' },
    { supplier_name: {} },
    { currency: null },
    { revision: 2 },
    { invoice_supplier: '其他供应商' },
    { invoice_currency: 'USD' },
    { lines: null },
    { lines: [{ ...line, receipt_item_id: 2 }] },
    { lines: [{ receipt_item_id: 1 }] },
    { lines: [{ ...line, differences: undefined }] },
    { lines: [{ ...line, differences: [{}] }] },
    { lines: [line, line] },
    { items: [] },
    { items: [first, first] },
    { items: [second, { ...first, invoice_no: 'FP-3' }] },
    ...['quantity', 'unit_price', 'amount'].flatMap((field) =>
      [undefined, '', '1.0000001', '5,0', '3.999999'].map((value) => ({
        items: [second, { ...first, [field]: value }],
      }))
    ),
    { differences: null },
  ]) {
    respond(() => ({ data: { ...saved, ...mismatch } }))
    await assert.rejects(api.savePurchaseInvoiceCheck(params, previous), {
      isInvalidResponse: true,
    })
  }
  respond(() => ({ data: { ...saved, lines: [{ ...line, differences: null }] } }))
  await assert.rejects(api.getPurchaseInvoiceCheck({ receipt_id: 7 }), { isInvalidResponse: true })
})
