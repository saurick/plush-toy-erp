import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { progressFixtureData } from '../../../../scripts/style-l1/businessProgressFixtures.mjs'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

async function mountOrder(t, data, selection = {}) {
  const ui = await createReactTestHarness(t)
  const { default: OrderInlineProgress } = await import('./OrderInlineProgress.jsx')
  await ui.render(createElement(OrderInlineProgress, {
    data,
    selection,
    activeTab: 'overview',
    remember() {},
    renderRecords: (section) => createElement('span', { 'data-section': section }, section),
    renderTasks: () => createElement('span', null, '任务列表'),
  }))
  const stage = (name) => ui.container.querySelector(`[data-progress-stage="${name}"]`)
  const toggle = (name) => ui.act(() => stage(name).querySelector('button').click())
  return { ...ui, stage, toggle }
}

test('订单进度仅展示已返回的待检及不合格批次，截断和空结果分开说明', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  const batch = data.sections.batches[0]
  data.sections.batches = [{ ...batch, status: 'ACCEPTED' }]
  data.has_more.batches = true
  const { stage } = await mountOrder(t, data)
  const quality = stage('quality')
  assert.equal(quality.querySelector('button').getAttribute('aria-expanded'), 'true')
  assert.match(quality.textContent, /当前明细中没有待检或不合格批次/u)
  assert.match(quality.textContent, /前 100 条工序批次/u)
  assert.equal(quality.querySelectorAll('tbody tr').length, 0)
})

test('只有生产单权限时可展开生产单，不显示工序批次和任务内容', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  data.access.wip = false
  data.access.tasks = false
  const { container, stage, toggle } = await mountOrder(t, data)
  await toggle('production')
  assert.ok(stage('production').querySelector('[data-section="production"]'))
  assert.equal(stage('production').querySelector('[data-section="batches"]'), null)
  assert.equal(stage('quality').querySelector('button').disabled, true)
  assert.doesNotMatch(container.textContent, /面料交期尚未确认|任务列表|BATCH-01/u)
})

test('逐款入口优先显示出货，展开资料仍可核对原交付明细', async (t) => {
  const data = progressFixtureData({ view: 'orders', id: 2 }, { detail: true })
  const { stage, toggle } = await mountOrder(t, data, { section: 'lines', lineID: 1 })
  assert.equal(stage('quality').querySelector('button').getAttribute('aria-expanded'), 'false')
  assert.ok(stage('shipment').querySelector('[data-section="lines"]'))
  await toggle('engineering')
  assert.ok(stage('engineering').querySelector('[data-section="lines"]'))
  assert.ok(stage('shipment').querySelector('[data-section="lines"]'))
})
