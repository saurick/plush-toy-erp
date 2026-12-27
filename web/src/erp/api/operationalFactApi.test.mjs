import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import {
  checkAdminPages,
  checkRpcCall,
} from '../../../scripts/test/rpcPageContract.mjs'

registerJSXTestLoader()
const api = await import('./operationalFactApi.mjs')
const url = '/rpc/operational_fact'

test('财务列表、详情和调整记录共用只读客户端', async () => {
  const shared = await import('../../common/api/financeReadApi.mjs')
  for (const name of [
    'listFinanceFacts',
    'getFinanceFact',
    'listFinancePayments',
    'listFinanceCreditNotes',
    'listFinanceSourceAdjustments',
  ]) {
    assert.equal(typeof shared[name], 'function')
    assert.equal(api[name], shared[name])
  }
})

for (const [name, method, key] of [
  ['ProductionFacts', 'list_production_facts', 'production_facts'],
  ['OutsourcingFacts', 'list_outsourcing_facts', 'outsourcing_facts'],
  ['Shipments', 'list_shipments', 'shipments'],
  ['StockReservations', 'list_stock_reservations', 'stock_reservations'],
  ['FinanceFacts', 'list_finance_facts', 'finance_facts'],
  ['FinancePayments', 'list_finance_payments', 'payments'],
  ['FinanceCreditNotes', 'list_finance_credit_notes', 'credit_notes'],
]) {
  test(`${name} 按原筛选读全，拒绝错页`, (t) =>
    checkAdminPages({
      setResponse: mockRpc(t),
      load: api[`listAll${name}`],
      url,
      method,
      key,
      filters: { source_id: 7 },
    }))
}

for (const [name, method, key] of [
  ['listProductionExceptions', 'list_production_exceptions'],
  ['listOutsourcingReturnDispositions', 'list_outsourcing_return_dispositions'],
  ['listFinanceSourceAdjustments', 'list_finance_source_adjustments'],
  [
    'getProductionException',
    'get_production_exception',
    'production_exception',
  ],
  [
    'submitProductionException',
    'submit_production_exception',
    'production_exception',
  ],
  [
    'cancelProductionException',
    'cancel_production_exception',
    'production_exception',
  ],
  [
    'reverseProductionException',
    'reverse_production_exception',
    'production_exception',
  ],
  [
    'createOutsourcingReturnDisposition',
    'create_outsourcing_return_disposition',
    'outsourcing_return_disposition',
  ],
  [
    'postOutsourcingReturnDisposition',
    'post_outsourcing_return_disposition',
    'outsourcing_return_disposition',
  ],
  [
    'cancelOutsourcingReturnDisposition',
    'cancel_outsourcing_return_disposition',
    'outsourcing_return_disposition',
  ],
  ['getShipment', 'get_shipment', 'shipment'],
  ['createShipmentWithItems', 'create_shipment_with_items', 'shipment'],
  ['saveShipmentDraft', 'save_shipment_draft', 'shipment'],
  ['shipShipment', 'ship_shipment', 'shipment'],
  ['cancelShipment', 'cancel_shipment', 'shipment'],
  [
    'createStockReservationFromSalesOrder',
    'create_stock_reservation_from_sales_order',
    'stock_reservation',
  ],
  ['releaseStockReservation', 'release_stock_reservation', 'stock_reservation'],
  [
    'createReceivableFromShipment',
    'create_receivable_from_shipment',
    'finance_fact',
  ],
  ['createInvoiceFromShipment', 'create_invoice_from_shipment', 'finance_fact'],
  ['getFinanceFact', 'get_finance_fact', 'finance_fact'],
  ['createFinancePayment', 'create_finance_payment', 'payment'],
  ['cancelFinancePayment', 'cancel_finance_payment', 'payment'],
  ['reverseFinancePayment', 'reverse_finance_payment', 'payment'],
  ['getFinancePayment', 'get_finance_payment', 'payment'],
  ['getFinanceCreditNote', 'get_finance_credit_note', 'credit_note'],
  ['createFinanceCreditNote', 'create_finance_credit_note', 'credit_note'],
  ['reverseFinanceCreditNote', 'reverse_finance_credit_note', 'credit_note'],
]) {
  test(`${name} 请求和结果限定在对应的业务事实`, async (t) => {
    const params = { id: 7 }
    const expected = key ? { id: 7, version: 2 } : { items: [] }
    const setResponse = mockRpc(t)
    await checkRpcCall(setResponse, () => api[name](params), {
      url,
      method,
      params,
      data: key ? { [key]: expected } : expected,
      expected,
    })
    setResponse(() => ({}))
    await assert.rejects(api[name](params), { isInvalidResponse: true })
    if (['getShipment', 'createStockReservationFromSalesOrder', 'createReceivableFromShipment', 'createInvoiceFromShipment'].includes(name)) {
      setResponse(() => ({ data: {} }))
      assert.equal(await api[name](params), null)
    }
  })
}

test('出货候选拒绝缺少来源订单或错页的回执', async (t) => {
  const setResponse = mockRpc(t)
  const params = { limit: 50, offset: 0 }
  const data = {
    ...params,
    shipment_source_candidates: [],
    source_orders: [],
    total: 0,
  }
  await checkRpcCall(setResponse, () => api.listShipmentSourceCandidates(), {
    url,
    method: 'list_shipment_source_candidates',
    params,
    data,
  })
  for (const patch of [{ source_orders: null }, { offset: 1 }]) {
    setResponse(() => ({ data: { ...data, ...patch } }))
    await assert.rejects(api.listShipmentSourceCandidates(), {
      isInvalidResponse: true,
    })
  }
})

test('生产领料只读取所选订单的物料需求', async (t) => {
  const setResponse = mockRpc(t)
  const params = { production_order_id: 7 }
  let reads = 0
  setResponse(() => {
    reads++
    return { data: {} }
  })
  await assert.rejects(
    api.listProductionOrderMaterialRequirements({ ...params, material_id: 9 })
  )
  assert.equal(reads, 0)
  await assert.rejects(api.listProductionOrderMaterialRequirements(params), {
    isInvalidResponse: true,
  })
  await checkRpcCall(
    setResponse,
    () => api.listProductionOrderMaterialRequirements(params),
    {
      url,
      method: 'list_production_order_material_requirements',
      params,
      data: { material_requirements: [] },
      expected: [],
    }
  )
})

const base = { fact_no: 'SIM-1', quantity: '2', idempotency_key: 'sim-key-1' }
const lot = { warehouse_id: 4, lot_id: 5 }
const prod = {
  ...base,
  ...lot,
  production_order_id: 7,
  production_order_item_id: 11,
}
const out = {
  ...base,
  ...lot,
  outsourcing_order_id: 7,
  outsourcing_order_item_id: 12,
}
const row = {
  id: 51,
  status: 'DRAFT',
  source_id: 7,
  subject_id: 23,
  unit_id: 6,
  ...lot,
}
const made = { ...row, source_type: 'PRODUCTION_ORDER' }
const vendor = { ...row, source_type: 'OUTSOURCING_ORDER', source_line_id: 12 }
const issue = { fact_type: 'MATERIAL_ISSUE', subject_type: 'MATERIAL' }
for (const [name, method, key, params, record] of [
  [
    'createProductionMaterialIssueFromOrder',
    'create_production_material_issue_from_order',
    'production_fact',
    { ...prod, production_order_material_requirement_id: 31 },
    { ...made, ...issue, source_line_id: 31 },
  ],
  [
    'createProductionCompletionFromOrder',
    'create_production_completion_from_order',
    'production_fact',
    prod,
    {
      ...made,
      fact_type: 'FINISHED_GOODS_RECEIPT',
      subject_type: 'PRODUCT',
      source_line_id: 11,
    },
  ],
  [
    'createProductionReworkFromCompletion',
    'create_production_rework_from_completion',
    'production_fact',
    { ...base, source_completion_fact_id: 7, reason: '返修' },
    {
      ...row,
      ...base,
      fact_type: 'REWORK',
      subject_type: 'PRODUCT',
      source_type: 'PRODUCTION_FACT',
      source_line_id: 11,
      note: '返修',
    },
  ],
  [
    'createOutsourcingMaterialIssueFromOrder',
    'create_outsourcing_material_issue_from_order',
    'outsourcing_fact',
    out,
    { ...vendor, ...issue },
  ],
  [
    'createOutsourcingReturnReceiptFromOrder',
    'create_outsourcing_return_receipt_from_order',
    'outsourcing_fact',
    out,
    { ...vendor, fact_type: 'RETURN_RECEIPT', subject_type: 'PRODUCT' },
  ],
]) {
  test(`${name} 拒绝无效数量和其他来源的事实`, async (t) => {
    const setResponse = mockRpc(t)
    let writes = 0
    setResponse(() => {
      writes++
      return { data: {} }
    })
    await assert.rejects(api[name]({ ...params, quantity: '0' }))
    assert.equal(writes, 0)
    await checkRpcCall(setResponse, () => api[name](params), {
      url,
      method,
      params,
      data: { [key]: record },
      expected: record,
    })
    setResponse(() => ({ data: { [key]: { ...record, source_id: 99 } } }))
    await assert.rejects(api[name](params), { isInvalidResponse: true })
  })
}

for (const [name, method, key, fact_type, source_type] of [
  [
    'saveProductionMaterialIssueDraft',
    'save_production_material_issue_draft',
    'production_fact',
    'MATERIAL_ISSUE',
    'PRODUCTION_ORDER',
  ],
  [
    'saveProductionCompletionDraft',
    'save_production_completion_draft',
    'production_fact',
    'FINISHED_GOODS_RECEIPT',
    'PRODUCTION_ORDER',
  ],
  [
    'saveProductionReworkFromCompletionDraft',
    'save_production_rework_from_completion_draft',
    'production_fact',
    'REWORK',
    'PRODUCTION_FACT',
  ],
  [
    'saveOutsourcingMaterialIssueDraft',
    'save_outsourcing_material_issue_draft',
    'outsourcing_fact',
    'MATERIAL_ISSUE',
    'OUTSOURCING_ORDER',
  ],
  [
    'saveOutsourcingReturnReceiptDraft',
    'save_outsourcing_return_receipt_draft',
    'outsourcing_fact',
    'RETURN_RECEIPT',
    'OUTSOURCING_ORDER',
  ],
]) {
  test(`${name} 草稿保存保留来源、幂等键并核验新版本`, async (t) => {
    const setResponse = mockRpc(t)
    const rework = fact_type === 'REWORK'
    const original = {
      id: 18,
      version: 2,
      status: 'DRAFT',
      fact_type,
      source_type,
      source_id: 31,
      source_line_id: 32,
      idempotency_key: 'draft-18',
    }
    const fields = rework ? { fact_no: 'RW-18', reason: '返修' } : lot
    const params = {
      id: 18,
      expected_version: 2,
      quantity: '2.500000',
      occurred_at: '2026-08-09T09:30:00.000Z',
      ...fields,
    }
    const record = {
      ...original,
      version: 3,
      quantity: '2.5',
      occurred_at: Date.parse(params.occurred_at) / 1000,
      ...(rework ? { fact_no: fields.fact_no, note: fields.reason } : fields),
    }
    const save = () => api[name](params, original)
    let writes = 0
    setResponse(() => {
      writes++
      return { data: {} }
    })
    await assert.rejects(api[name]({ ...params, source_id: 99 }, original))
    assert.equal(writes, 0)
    await checkRpcCall(setResponse, save, {
      url,
      method,
      params: { ...params, quantity: '2.5' },
      data: { [key]: record },
      expected: record,
    })
    for (const patch of [
      { source_line_id: 99 },
      { version: 2 },
      { idempotency_key: 'wrong' },
    ]) {
      setResponse(() => ({ data: { [key]: { ...record, ...patch } } }))
      await assert.rejects(save(), { isInvalidResponse: true })
    }
  })
}

for (const [name, method, field, source_type] of [
  [
    'createPayableFromPurchaseReceipt',
    'create_payable_from_purchase_receipt',
    'purchase_receipt_id',
    'PURCHASE_RECEIPT',
  ],
  [
    'createPayableFromOutsourcingReturn',
    'create_payable_from_outsourcing_return',
    'outsourcing_fact_id',
    'OUTSOURCING_FACT',
  ],
  [
    'createPayableFromOutsourcingOrder',
    'create_payable_from_outsourcing_order',
    'outsourcing_order_id',
    'OUTSOURCING_ORDER',
  ],
  [
    'createReconciliationFromFinanceFact',
    'create_reconciliation_from_finance_fact',
    'finance_fact_id',
    'FINANCE_FACT',
  ],
]) {
  test(`${name} 金额与来源由后端核对，不发送页面自定金额`, async (t) => {
    const setResponse = mockRpc(t)
    const params = {
      fact_no: 'FIN-7',
      idempotency_key: 'finance-7',
      [field]: 7,
    }
    const record = {
      id: 91,
      status: 'DRAFT',
      fact_type: field === 'finance_fact_id' ? 'RECONCILIATION' : 'PAYABLE',
      source_type,
      source_id: 7,
    }
    let writes = 0
    setResponse(() => {
      writes++
      return { data: {} }
    })
    await assert.rejects(api[name]({ ...params, [field]: 0 }))
    assert.equal(writes, 0)
    await checkRpcCall(
      setResponse,
      () =>
        api[name]({
          ...params,
          amount: '999',
          currency: 'USD',
          source_type: 'MANUAL',
        }),
      { url, method, params, data: { finance_fact: record }, expected: record }
    )
    setResponse(() => ({ data: { finance_fact: { ...record, source_id: 8 } } }))
    await assert.rejects(api[name](params), { isInvalidResponse: true })
  })
}

for (const [name, key, action, status] of [
  ['postProductionFact', 'production_fact', 'post', 'POSTED'],
  ['cancelProductionFact', 'production_fact', 'cancel', 'CANCELLED'],
  ['postOutsourcingFact', 'outsourcing_fact', 'post', 'POSTED'],
  ['cancelOutsourcingFact', 'outsourcing_fact', 'cancel', 'CANCELLED'],
  ['postFinanceFact', 'finance_fact', 'post', 'POSTED'],
  ['settleFinanceFact', 'finance_fact', 'settle', 'SETTLED'],
  ['cancelFinanceFact', 'finance_fact', 'cancel', 'CANCELLED'],
]) {
  test(`${name} 必须有有效版本和状态对应的审计信息`, async (t) => {
    const setResponse = mockRpc(t)
    const audit = status.toLowerCase()
    const cancel = status === 'CANCELLED'
    const params = {
      id: 7,
      expected_version: 3,
      ...(cancel ? { reason: '撤销' } : {}),
    }
    const record = {
      id: 7,
      status,
      version: 4,
      [`${audit}_at`]: 1700000000,
      [`${audit}_by`]: 11,
      ...(cancel ? { cancel_reason: '撤销', cancelled_by_name: '经办人' } : {}),
    }
    let writes = 0
    setResponse(() => {
      writes++
      return { data: {} }
    })
    await assert.rejects(api[name]({ ...params, expected_version: 0 }))
    if (cancel) await assert.rejects(api[name]({ ...params, reason: ' ' }))
    assert.equal(writes, 0)
    await checkRpcCall(setResponse, () => api[name](params), {
      url,
      method: `${action}_${key}`,
      params,
      data: { [key]: record },
      expected: record,
    })
    for (const patch of [{ version: 3 }, { [`${audit}_by`]: null }]) {
      setResponse(() => ({ data: { [key]: { ...record, ...patch } } }))
      await assert.rejects(api[name](params), { isInvalidResponse: true })
    }
  })
}
