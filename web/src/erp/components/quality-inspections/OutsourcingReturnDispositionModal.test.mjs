import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

test('委外冲正切换处置后原因清空，确认只指向当前单及其库存后果', async (t) => {
  const rows = [1, 2].map((id) => ({
    id,
    version: 4,
    quality_inspection_id: 33,
    disposition_no: `OUT-${id}`,
    disposition_type: id === 1 ? 'REWORK' : 'RETURN_TO_VENDOR',
    quantity: String(id * 5),
    status: 'POSTED',
  }))
  const ui = await businessFormHarness(t, { rpc(method) {
    assert.equal(method, 'list_outsourcing_return_dispositions')
    return { data: { outsourcing_return_dispositions: rows, total: rows.length } }
  } })
  const { MemoryRouter } = await import('react-router-dom')
  const { default: Modal } = await import('./OutsourcingReturnDispositionModal.jsx')
  const inspection = { id: 33, unit_name: '件' }
  await ui.render(h(MemoryRouter, null, h(Modal, { inspection, open: true, canCancel: true })))
  const choose = (id) => ui.click(document.querySelector(`[data-row-key="${id}"] input[type="radio"]`))
  const reason = '取消或冲正原因'
  await choose(1)
  await ui.fill(reason, '返工批次录错')
  await choose(2)
  assert.equal(ui.field(reason).value, '')
  await ui.fill(reason, '退厂登记重复')
  await ui.click(ui.button('冲正处置'))
  const confirmation = document.querySelector('.ant-popconfirm')?.textContent
  assert.match(confirmation, /OUT-2.*10 件.*退厂登记重复.*反向库存/u)
  assert.doesNotMatch(confirmation, /返工批次录错|OUT-1/u)
})
