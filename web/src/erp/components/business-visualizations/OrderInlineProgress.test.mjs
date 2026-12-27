import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { progressFixtureData } from '../../../../scripts/style-l1/businessProgressFixtures.mjs'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

async function mountOrder(t, data) {
  const ui = await createReactTestHarness(t)
  const { default: OrderInlineProgress } = await import('./OrderInlineProgress.jsx')
  await ui.render(createElement(OrderInlineProgress, {
    data,
    renderRecords: (section) => createElement('span', { 'data-section': section }, section),
  }))
  const stage = (name) => ui.container.querySelector(`[data-progress-stage="${name}"]`)
  return { ...ui, stage }
}

test('订单进度仅展示已返回的待检及不合格批次，截断和空结果分开说明', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  const batch = data.sections.batches[0]
  data.sections.batches = [{ ...batch, status: 'ACCEPTED' }]
  data.has_more.batches = true
  const { stage } = await mountOrder(t, data)
  const quality = stage('quality')
  assert.ok(quality.querySelector('.erp-order-stage-body:not([hidden])'))
  assert.match(quality.textContent, /当前明细中没有待检或不合格批次/u)
  assert.match(quality.textContent, /前 100 条工序批次/u)
  assert.equal(quality.querySelectorAll('tbody tr').length, 0)
})

test('只有生产单权限时常显生产单，不显示工序批次和任务内容', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  data.access.wip = false
  data.access.tasks = false
  const { container, stage } = await mountOrder(t, data)
  assert.ok(stage('production').querySelector('[data-section="production"]'))
  assert.equal(stage('production').querySelectorAll('[data-section="batches"]').length, 0)
  assert.equal(stage('quality').querySelectorAll('.erp-order-stage-body').length, 0)
  assert.match(container.querySelector('[aria-label="本单卡点"]').textContent, /任务无查看权限/u)
  assert.doesNotMatch(container.textContent, /面料交期尚未确认|任务列表|BATCH-01/u)
})

test('逐款交付和资料在同一份业务追溯中分别展示明细', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  const { stage } = await mountOrder(t, data)
  assert.equal(stage('quality').querySelectorAll('.erp-order-stage-body:not([hidden])').length, 1)
  assert.equal(stage('quality').querySelectorAll('button[aria-controls$="-quality"]').length, 0)
  for (const key of ['engineering', 'shipment']) {
    assert.equal(stage(key).querySelectorAll('[data-section="lines"]').length, 1)
  }
})
