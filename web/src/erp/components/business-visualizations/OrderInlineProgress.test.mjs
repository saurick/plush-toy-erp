import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { progressFixtureData } from '../../../../scripts/style-l1/businessProgressFixtures.mjs'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

async function mountOrder(t, data, props = {}) {
  const ui = await createReactTestHarness(t)
  const { default: OrderInlineProgress } = await import('./OrderInlineProgress.jsx')
  await ui.render(createElement(OrderInlineProgress, {
    data,
    renderRecords: (section, stage) => createElement('span', { 'data-section': section, 'data-stage': stage || '' }, section),
    ...props,
  }))
  const clickMilestone = async (key) => {
    const tab = ui.container.querySelector(`[data-milestone-key="${key}"]`)
    assert.ok(tab, `milestone ${key} should exist`)
    await ui.act(async () => tab.click())
    await ui.flush()
  }
  return { ...ui, clickMilestone }
}

test('订单质检里程碑仅展示已返回的待检及不合格批次，截断和空结果分开说明', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  const batch = data.sections.batches[0]
  data.sections.batches = [{ ...batch, status: 'ACCEPTED' }]
  data.has_more.batches = true
  const { container, clickMilestone } = await mountOrder(t, data)
  assert.equal(container.querySelector('[aria-label="本单卡点"]'), null, '无受阻/逾期待办时不占高度')
  await clickMilestone('quality_inbound')
  const quality = container.querySelector('[data-progress-stage="quality"]')
  assert.ok(quality)
  assert.match(quality.textContent, /当前明细中没有待检或不合格批次/u)
  assert.match(quality.textContent, /前 100 条工序批次/u)
  assert.equal(quality.querySelectorAll('tbody tr').length, 0)
})

test('只有生产单权限时在生产里程碑展示生产单，不显示工序批次和任务内容', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  data.access.wip = false
  data.access.tasks = false
  const { container, clickMilestone } = await mountOrder(t, data)
  assert.equal(container.querySelector('[aria-label="本单卡点"]'), null)
  await clickMilestone('production')
  assert.ok(container.querySelector('[data-section="production"]'))
  assert.equal(container.querySelectorAll('[data-section="batches"]').length, 0)
  await clickMilestone('quality_inbound')
  assert.equal(container.querySelector('[data-progress-stage="quality"]'), null)
  assert.doesNotMatch(container.textContent, /面料交期尚未确认|任务列表|BATCH-01/u)
})

test('接单与资料和出货交付按里程碑单阶段切换，不重复堆叠两份明细', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  const { container, clickMilestone } = await mountOrder(t, data)
  await clickMilestone('sales_order')
  assert.equal(container.querySelectorAll('[data-section="lines"][data-stage="engineering"]').length, 1)
  assert.equal(container.querySelectorAll('[data-section="lines"][data-stage="shipment"]').length, 0)
  await clickMilestone('shipment')
  assert.equal(container.querySelectorAll('[data-section="lines"][data-stage="shipment"]').length, 1)
  assert.equal(container.querySelectorAll('[data-section="lines"][data-stage="engineering"]').length, 0)
})

for (const mobile of [false, true]) {
  test(`逐款核对标题${mobile ? '在手机保留整单数值' : '在电脑只显示口径入口'}`, async (t) => {
    const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
    const { container, clickMilestone } = await mountOrder(t, data, { mobile })
    await clickMilestone('shipment')
    const area = container.querySelector('[aria-label="逐款交付核对"]')
    const metric = area.querySelector('[aria-label="查看已出货 / 订购数值与口径"]')
    assert.equal(metric.textContent.trim(), mobile ? '400 / 800 只' : '核对口径')
    assert.ok(area.querySelector('[data-section="lines"]'))
  })
}

test('多单位或未知出货关联在出货里程碑保留关联待核对，不画假 0%', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 1 }, { detail: true })
  data.row.delivery_known = false
  data.row.shipped_quantity = null
  const { container } = await mountOrder(t, data)
  const shipmentPill = container.querySelector('[data-milestone-key="shipment"]')
  assert.match(shipmentPill.textContent, /关联待核对/u)
  assert.doesNotMatch(shipmentPill.textContent, /0%/u)
  assert.equal(shipmentPill.querySelector('[role="progressbar"]'), null, '未知关联时不得画假 0% 进度条')
})

test('多款混单位订单在出货里程碑展示明细交齐比例微缩进度条', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 1 }, { detail: true })
  data.row.ordered_quantity = null
  data.row.shipped_quantity = null
  data.row.delivery_known = true
  data.row.product_count = 4
  data.row.delivered_line_count = 3
  const { container } = await mountOrder(t, data)
  const shipmentPill = container.querySelector('[data-milestone-key="shipment"]')
  assert.match(shipmentPill.textContent, /交齐 3\/4/u)
  assert.equal(shipmentPill.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'), '75')
})

test('出货里程碑与订单头使用同一精度，其他阶段没有空进度条', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 1 }, { detail: true })
  Object.assign(data.row, { delivery_known: true, ordered_quantity: '129', shipped_quantity: '1' })
  const { container } = await mountOrder(t, data)
  assert.match(container.querySelector('[data-milestone-key="shipment"]').textContent, /已出 0[.]8%/u)
  assert.equal(container.querySelectorAll('.erp-order-milestone-pill__bar').length, 1)
})
