import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'
import { progressQueryFromURL, withProgressFilters } from '../../utils/businessProgress.mjs'

registerJSXTestLoader()

test('交期预警只用于未结束的整单订单，回到逐款或生产时清除', () => {
  for (const key of ['overdue_blocked', 'buffer_warning', 'change_pending']) {
    const params = new URLSearchParams({ view: 'orders', due_status: key })
    assert.equal(progressQueryFromURL(params).due_status, key)
    for (const change of [{ scope: 'ended' }, { view: 'production' }, { display: 'lines' }]) {
      assert.equal(withProgressFilters(params, change).get('due_status'), 'all')
    }
  }
})

test('回环遍历终止且不串入同源旁支，批次可原位核对，手机无拓扑和外链', async (t) => {
  const ui = await createReactTestHarness(t)
  const { lineageSelection, default: Graph } = await import('@/common/components/diagram/DocumentTopology.jsx')
  const { LineageExplorer } = await import('./OrderLineage.jsx')
  const edges = [
    { from_key: 'a', to_key: 'b', is_loop: false },
    { from_key: 'b', to_key: 'c', is_loop: false },
    { from_key: 'c', to_key: 'b', is_loop: true },
    { from_key: 'a', to_key: 'd', is_loop: false },
  ]
  assert.deepEqual([...lineageSelection(edges, 'b')].sort(), ['a', 'b', 'c'])
  const nodes = ['a', 'b', 'c', 'd'].map((key) => ({ key, number: key, label: '批次' }))
  let selected
  await ui.render(createElement(Graph, { stages: [{ label: '生产', nodes }], edges, onSelect: (key) => { selected = key } }))
  assert.equal(ui.container.querySelectorAll('path[marker-end]').length, 4)
  const loop = ui.container.querySelector('path[data-connection-kind="exception"]')
  assert.equal(ui.container.querySelectorAll('path[data-connection-kind="exception"]').length, 1)
  assert.notEqual(loop.style.strokeDasharray, 'none')
  assert.ok(loop.style.strokeDasharray)
  const toolbar = ui.container.querySelector('.erp-diagram-view-controls')
  assert.equal(toolbar.dataset.diagramMode, 'fit-all')
  assert.equal(toolbar.querySelector('[data-diagram-legend-action]').getAttribute('aria-pressed'), 'true')
  assert.ok(toolbar.querySelector('[data-diagram-fullscreen-action="open"]'))
  await ui.act(async () => ui.container.querySelector('[data-graph-node="b"]').click())
  assert.equal(selected, 'b')
  const doc = { id: 1, node_key: 'wip_batch:1', document_type: 'wip_batch', number: '批次甲', status: 'REJECTED' }
  const trace = { nodes: [doc], edges: [], stages: [{ documents: [doc], stage_key: 'production', document_count: 1, readable: true }] }
  await ui.render(createElement(LineageExplorer, { mobile: true, trace }))
  assert.equal(ui.container.querySelectorAll('.erp-document-topology, a').length, 0)
  assert.match(ui.container.textContent, /批次甲/u)
})

test('交期信号区分真实逾期与进度受阻，同日待审不画哑铃', async (t) => {
  const ui = await createReactTestHarness(t)
  const { DeliverySignal } = await import('./DeliverySignals.jsx')
  const row = { delivery_health: 'overdue_blocked', original_due_date: '2027-01-15', due_date: '2027-01-15' }
  const render = (patch) => ui.render(createElement(DeliverySignal, { row: { ...row, ...patch } }))
  await render({ overdue: false, blocked: true })
  assert.match(ui.container.textContent, /进度受阻/u)
  assert.doesNotMatch(ui.container.textContent, /逾期/u)
  await render({ overdue: true })
  assert.match(ui.container.textContent, /已逾期/u)
  await render({ delivery_health: 'buffer_warning', latest_delivery_change_status: 'pending', delivery_change_pending: true })
  assert.equal(ui.container.textContent, '改期待审')
  assert.doesNotMatch(ui.container.textContent, /交期不变/u)
  assert.equal(ui.container.querySelectorAll('svg').length, 0)
  await render({ due_date: '2027-01-20' })
  assert.equal(ui.container.querySelectorAll('circle').length, 2)
  assert.match(ui.container.textContent, /延期 5 天/u)
})

test('26 份采购单共用相邻列主干，分支从卡片左侧接入', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Graph } = await import('@/common/components/diagram/DocumentTopology.jsx')
  const nodes = Array.from({ length: 26 }, (_, i) => ({ key: String(i), label: '采购订单', number: String(i) }))
  const stages = [{ label: '接单', nodes: [{ key: 'order', label: '销售订单', number: 'SO-1' }] }, { label: '采购', nodes }]
  const edges = nodes.map(({ key }) => ({ from_key: 'order', to_key: key, is_loop: false }))
  await ui.render(createElement(Graph, { stages, edges }))
  const paths = [...ui.container.querySelectorAll('path[marker-end]')].map((path) => path.getAttribute('d'))
  assert.equal(paths.length, 26)
  assert.equal(new Set(paths.map((path) => path.split(' V ')[0])).size, 1)
  assert.ok(paths.every((path) => /^M 200 108 H 225 V \d+ H 250$/u.test(path)))
})

test('相差一天时交期两端不交叠，委外同批只显示一次回货与未回', async (t) => {
  const ui = await createReactTestHarness(t)
  const { DeliverySignal, OutsourcingFlows } = await import('./DeliverySignals.jsx')
  await ui.render(createElement(DeliverySignal, { row: { original_due_date: '2027-01-15', due_date: '2027-01-14' } }))
  const [a, b] = ui.container.querySelectorAll('circle')
  assert.equal(a.getAttribute('cx') - b.getAttribute('cx'), 4)
  assert.ok(Number(a.getAttribute('r')) + Number(b.getAttribute('r')) < 4)
  const row = { order_no: 'FC-1', batch_no: 'WIP-9', unit: '码', batch_unit: '套', returned_quantity: '10', in_transit_quantity: '5' }
  await ui.render(createElement(OutsourcingFlows, { rows: [1, 2].map((i) => ({ ...row, line_no: i, item_id: i, issued_quantity: String(i) })) }))
  const text = ui.container.textContent
  assert.match(text, /已发料 1 码.*净回货 10 套.*外发未回 5 套.*已发料 2 码/u)
  assert.equal(text.match(/净回货/gu).length, 1)
  assert.equal(text.match(/外发未回/gu).length, 1)
})

test('血缘图只登记可见端点，零边使用独立节点图例，清空数据移除画布', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Graph } = await import('@/common/components/diagram/DocumentTopology.jsx')
  const draw = (nodes) => ui.render(createElement(Graph, {
    stages: [{ label: '采购', nodes }],
    edges: [{ from_key: 'a', to_key: 'hidden', label: '不可见凭据' }],
  }))
  await draw([{ key: 'a', label: '采购单', number: 'PO-1' }])
  assert.match(ui.container.textContent, /独立节点/u)
  assert.doesNotMatch(ui.container.textContent, /不可见凭据/u)
  assert.equal(ui.container.querySelectorAll('[data-graph-edge]').length, 0)
  await draw([])
  assert.equal(ui.container.querySelector('.erp-diagram-view-controls'), null)
  assert.match(ui.container.textContent, /暂无可查看/u)
})
