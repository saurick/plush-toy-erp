import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { progressFixtureData } from '../../../../scripts/style-l1/businessProgressFixtures.mjs'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

async function openOrder(t, restricted, readProduction) {
  const ui = await createReactTestHarness(t)
  const [{ default: Drawer }, { JsonRpc }, { MemoryRouter }] = await Promise.all([
    import('./BusinessProgressDrawer.jsx'),
    import('../../../common/utils/jsonRpc.js'),
    import('react-router-dom'),
  ])
  const original = JsonRpc.prototype.call
  const reads = []
  t.after(() => { JsonRpc.prototype.call = original })
  JsonRpc.prototype.call = async (method, params) => {
    reads.push({ method, params })
    if (method === 'get_progress' && params.view === 'production' && readProduction) return readProduction(params)
    if (method === 'get_progress') return { data: progressFixtureData(params, { detail: true, restricted }) }
    if (method === 'list_tracking') return { data: { items: [], total: 0, limit: 20, offset: 0, status_counts: { active: 0, completed: 0 } } }
    throw new Error(`意外请求 ${method}`)
  }
  const actions = restricted ? [] : ['workflow.task.read']
  const adminProfile = { id: 4, permissions: actions, effective_session: { actions } }
  const detail = createElement(Drawer, { selection: { view: 'orders', id: 1 }, adminProfile, canReadProduction: true, onClose() {} })
  const future = { v7_startTransition: true, v7_relativeSplatPath: true }
  await ui.render(createElement(MemoryRouter, { future }, detail))
  await ui.flush()
  const root = document.querySelector('.erp-progress-drawer--desktop')
  assert.ok(root, '应打开订单进度')
  const button = (text) => [...root.querySelectorAll('button')].find((node) => node.textContent === text)
  const click = async (text) => {
    assert.ok(button(text), text)
    await ui.act(async () => button(text).click())
    await ui.flush()
  }
  return { root, button, click, reads, ui }
}

test('订单进度只展示一份业务追溯，按需读取本单流程，返回复用同一张订单', async (t) => {
  const { root, click, reads } = await openOrder(t, false)
  const nav = root.querySelector('[aria-label="进度明细分类"]')
  const tabs = [...nav.querySelectorAll('[role="tab"]')]
  const active = (label) => {
    const tab = nav.querySelector('[aria-selected="true"]')
    assert.equal(tab.textContent, label)
    assert.deepEqual(tabs.map((node) => node.textContent), ['业务追溯', '本单任务', '本单流程'])
    assert.ok(tabs.every((node) => node.isConnected && !node.hidden && !node.disabled))
    const panel = root.querySelector('[role="tabpanel"]')
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
    assert.equal(tab.getAttribute('aria-controls'), panel.id)
    return panel
  }
  const business = () => active('业务追溯')
  assert.ok(business()?.querySelector('[aria-label="阶段进度"]'))
  assert.match(business().querySelector('[aria-label="本单卡点"]').textContent, /面料交期尚未确认/u)
  assert.equal(root.querySelectorAll('.erp-progress-task-record, [aria-label="本单流程跟踪"], .app-panel-footer').length, 0)
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress'])
  await click('本单任务')
  assert.equal(root.querySelector('[aria-label="阶段进度"]'), null)
  assert.ok(active('本单任务').querySelector('[aria-label="本单任务状态"]'))
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress'])
  await click('本单流程')
  active('本单流程')
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress', 'list_tracking'])
  assert.deepEqual(reads[1].params, { scope: 'visible', record_type: 'flow', source_type: 'sales_order', source_id: 1, limit: 20, offset: 0 })
  assert.equal(root.querySelectorAll('[aria-label="本单流程跟踪"]').length, 1)
  await click('业务追溯')
  assert.ok(business())
  assert.equal(reads.length, 2)
})

test('无任务权限只能查业务进度，没有本单任务和流程入口', async (t) => {
  const { root, button, reads } = await openOrder(t, true)
  assert.ok(root.querySelector('[aria-label="阶段进度"]'))
  assert.equal(button('本单任务'), undefined)
  assert.equal(button('本单流程'), undefined)
  assert.equal(root.querySelectorAll('[role="tablist"]').length, 0)
  assert.equal(root.querySelector('[data-progress-production-id], [data-progress-material-id]'), null)
  assert.doesNotMatch(root.textContent, /面料交期尚未确认/u)
  assert.deepEqual(reads.map(({ method }) => method), ['get_progress'])
})

test('生产单只在展开时读，收起后忽略旧响应，错单重试不替换原订单', async (t) => {
  let resolveFirst
  let count = 0
  const { root, ui, reads } = await openOrder(t, false, (params) => {
    count++
    if (count === 1) return new Promise((resolve) => { resolveFirst = resolve })
    if (count === 2) return { data: progressFixtureData({ ...params, id: 7 }, { detail: true }) }
    return { data: progressFixtureData(params, { detail: true }) }
  })
  const entry = root.querySelector('table[aria-label="关联生产单"] [data-progress-production-id="10"]')
  const main = entry.closest('tr')
  assert.equal(main.cells.length, 3)
  assert.match(main.textContent, /MO-0010.*2026-09-26/u)
  const toggle = async () => {
    await ui.act(async () => entry.click())
    await ui.flush()
  }
  assert.equal(entry.getAttribute('aria-expanded'), 'false')
  assert.deepEqual(reads.map(({ params }) => params.view), ['orders'])
  await toggle()
  assert.equal(entry.getAttribute('aria-expanded'), 'true')
  await toggle()
  await toggle()
  assert.match(root.textContent, /进度与当前单据不一致/u)
  assert.doesNotMatch(root.textContent, /MO-0007/u)
  await ui.act(async () => root.querySelector('[aria-label="重试生产单进度"]').click())
  await ui.flush()
  const panel = root.querySelector('[aria-label="生产单进度 MO-0010"]')
  assert.ok(panel)
  assert.ok(main.nextElementSibling.contains(panel))
  assert.equal(main.cells.length, 3)
  assert.equal(panel.querySelector('[aria-label="工序批次"]'), null)
  const detailTabs = panel.querySelector('[role="tablist"][aria-label="关联生产单明细"]')
  assert.ok(detailTabs.classList.contains('erp-navigation-tabs--boxed'))
  const sections = [...detailTabs.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
  assert.equal(sections.includes('关联任务'), false, '任务统一从本单任务查阅')
  assert.equal(sections.includes('工序批次'), false, '订单里已有完全相同的工序批次')
  assert.equal(sections.includes('领料'), true, '订单与生产单的已领数量不同，仍要逐单核对')
  await ui.act(async () => resolveFirst({ data: progressFixtureData({ view: 'production', id: 10 }, { detail: true }) }))
  await ui.flush()
  assert.ok(panel.isConnected)
  assert.equal(root.querySelectorAll('.erp-related-production').length, 1)
  assert.equal(reads.filter(({ params }) => params.view === 'orders').length, 1)
  await toggle()
  assert.equal(entry.getAttribute('aria-expanded'), 'false')
  assert.equal(root.querySelector('.erp-related-production'), null)
})
