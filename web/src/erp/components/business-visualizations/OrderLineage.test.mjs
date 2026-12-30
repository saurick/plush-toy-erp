import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('同码按单据类型显示，核算列保留币种和独立标签', async (t) => {
  const ui = await createReactTestHarness(t)
  const { lineageDocumentStatus, OrderLineageDocuments } = await import('./OrderLineage.jsx')
  const status = (document_type) => lineageDocumentStatus({ document_type, status: 'REJECTED' })
  assert.equal(status('wip_batch'), '不合格')
  assert.equal(status('production_inspection'), '不合格')
  assert.equal(status('purchase_order'), '已驳回')
  assert.equal(status('allocation'), '待核对')
  const doc = {
    id: 1,
    document_type: 'receivable',
    number: 'AR-1',
    status: 'POSTED',
    unit_price_text: 'USD 20',
    amount_text: 'USD 60',
    balance_text: 'USD 40',
  }
  const stages = [{ document_count: 1, stage_key: 'finance', documents: [doc] }]
  await ui.render(h(OrderLineageDocuments, { trace: { stages, settlement_amounts_visible: true } }))
  const cells = (part) => [...document.querySelectorAll(`${part} .order-lineage__money`)].map((cell) => cell.textContent)
  assert.deepEqual(cells('thead'), ['单价', '金额', '未结余额'])
  assert.deepEqual(cells('tbody'), ['单价USD 20', '金额USD 60', '未结余额USD 40'])
})
