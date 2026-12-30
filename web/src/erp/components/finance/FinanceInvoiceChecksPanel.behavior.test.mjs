import { createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

test('三单核对操作区随选择和权限更新，只读取当前已入库收货单', async (t) => {
  const receipts = [0, 1, 2].map((count) => ({
    id: count + 1, receipt_no: `PR-SIM-${count + 1}`, posted_lines: count, status: 'POSTED',
  }))
  const reads = []
  const ui = await businessFormHarness(t, { rpc(method, params) {
    if (method === 'list_purchase_receipts') return { data: { purchase_receipts: receipts, total: receipts.length } }
    reads.push([method, params.receipt_id])
    throw new Error('模拟读取失败')
  } })
  const { default: Panel } = await import('./FinanceInvoiceChecksPanel.jsx')
  const { MemoryRouter } = await import('react-router-dom')
  const { BusinessPageContext } = await import('../../hooks/useBusinessPageContext.js')
  const render = (canSave) => ui.render(createElement(MemoryRouter, {
    future: { v7_startTransition: true, v7_relativeSplatPath: true },
  }, createElement(BusinessPageContext.Provider, { value: {} }, createElement(Panel, { canSave }))))
  await render(true)
  const row = (id) => document.querySelector(`tr[data-row-key="${id}"]`)
  const select = (id) => ui.click(row(id).querySelector('td:last-child'))
  assert.ok(ui.button('核对发票').closest('.erp-business-selection-action-bar'))
  assert.equal(ui.button('核对发票').disabled, true)
  assert.equal(row(1).textContent.includes('核对发票'), false)
  await select(1)
  assert.equal(ui.button('核对发票').disabled, true)
  await select(2)
  assert.equal(ui.button('核对发票').disabled, false)
  await select(3)
  await render(false)
  assert.ok(!ui.button('核对发票'))
  assert.match(ui.button('查看核对').closest('.erp-business-selection-action-bar').textContent, /PR-SIM-3/u)
  assert.deepEqual(reads, [])
  await ui.click(ui.button('查看核对'))
  assert.deepEqual(reads, [['get_purchase_invoice_check', 3]])
})
