import assert from 'node:assert/strict'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

const source = readFileSync(
  new URL('./ProductionReworkProgressModal.jsx', import.meta.url),
  'utf8'
)

test('rework progress is derived from authoritative lineage and exact completion batches', () => {
  assert.match(source, /buildProductionReworkProgressItems/u)
  assert.match(source, /origin_rework_fact_id/u)
  assert.match(source, /production_wip_batch_id/u)
  assert.match(source, /FINISHED_GOODS_RECEIPT/u)
  assert.match(source, /acceptedPackagingQuantity/u)
  assert.match(source, /postedQuantity/u)
  assert.match(source, /draftQuantity/u)
  assert.match(source, /compareNumeric20Scale6Values/u)
})

test('rework progress distinguishes cancellation, work, packaging and completion states', () => {
  for (const copy of [
    '已撤销',
    '待安排',
    '待品质检验',
    '质检已放行，待成品入库',
    '成品入库待确认',
    '已入库，待查货包装',
    '返工成品已可发货',
  ]) {
    assert.match(source, new RegExp(copy, 'u'))
  }
  assert.match(source, /成品入库草稿已生成，待仓库核对数量与库位后确认成品入库/u)
  assert.match(source, /继续办理返工工序/u)
  assert.match(source, /当前生产订单暂无成品返工进度/u)
})

test('rework progress presents business labels without exposing lineage identifiers', () => {
  assert.match(source, /title="成品返工进度"/u)
  assert.match(source, /当前工序、成品入库及检验包装进度/u)
  assert.match(source, /成品返工补制独立于原生产批次/u)
  assert.match(source, /当前记录/u)
  assert.doesNotMatch(source, />\s*origin_rework_fact_id\s*</u)
  assert.doesNotMatch(source, />\s*production_wip_batch_id\s*</u)
  assert.doesNotMatch(source, />\s*(?:订单|批次|事实)\s*ID\s*</u)
})

test('返工进度按产品和数量分列，单位跟随右对齐的数量', async (t) => {
  const ui = await businessFormHarness(t)
  const { default: Modal } = await import('./ProductionReworkProgressModal.jsx')
  const aggregate = {
    batches: [{ id: 1, origin_rework_fact_id: 8, production_order_item_id: 5, quantity: '2.5', status: 'CANCELLED' }],
    items: [{ id: 5, product_name_snapshot: '小熊', unit_name_snapshot: '件' }],
    operations: [],
  }
  await ui.render(createElement(Modal, { open: true, aggregate }))
  const headers = [...document.querySelectorAll('thead th')]
  assert.deepEqual(headers.map((cell) => cell.textContent.trim()), ['返工记录', '产品', '返工数量', '当前环节', '进度', '返工原因'])
  assert.equal(headers[2].getAttribute('data-column-align'), 'right')
  const cells = document.querySelector('tbody tr[data-row-key]').querySelectorAll('td')
  assert.match(cells[1].textContent, /小熊/u)
  assert.doesNotMatch(cells[1].textContent, /2\.5/u)
  assert.equal(cells[2].textContent.trim(), '2.5 件')
})
