import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { buildProductionBatchTimeline } from '../../utils/productionProgressViz.mjs'
import { progressFixtureData } from '../../../../scripts/style-l1/businessProgressFixtures.mjs'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

test('完工不随更新延长，同日开工完工精确定位，验收时间缺失不反推', async (t) => {
  const batch = {
    id: 91,
    number: 'WIP-91',
    label: '车缝',
    status: 'WAITING_QUALITY',
    quantity: '8',
    started_at: '2026-09-17T23:30:00Z',
    completed_at: '2026-09-18T02:45:00Z',
    date: '2026-10-01',
  }
  const timeline = (date) => buildProductionBatchTimeline([{ ...batch, date }]).rows[0]
  assert.equal(timeline(batch.date).widthPercent, timeline('2026-12-01').widthPercent)
  assert.ok(timeline(batch.date).hasRange)
  const data = progressFixtureData({ view: 'production', id: 1 }, { detail: true })
  data.sections.batches = [batch, { ...batch, id: 92, status: 'ACCEPTED', completed_at: undefined },
    { ...batch, id: 93, status: 'OUTSOURCED', completed_at: undefined }]
  const { container, act } = await mountProduction(t, data)
  const row = (id) => container.querySelector(`[data-prod-batch-id="${id}"]`)
  assert.equal(row(92).querySelector('.erp-prod-gantt__bar'), null)
  assert.match(row(92).textContent, /完工时间未记录/u)
  assert.match(row(93).textContent, /更新 10-01.*委外中.*进行中/u)
  await act(async () => row(91).querySelector('button.erp-prod-gantt__lane').click())
  const focus = container.querySelector('.erp-prod-gantt__focus').textContent
  assert.match(row(91).querySelector('.erp-prod-gantt__status').textContent, /待检/u)
  assert.doesNotMatch(focus, /待检|已完工|WIP-91|车缝|数量/u)
  assert.match(focus, /开工 2026-09-18 07:30:00.*完工 2026-09-18 10:45:00/u)
  assert.doesNotMatch(focus, /10-01/u)
})

async function mountProduction(t, data) {
  const ui = await createReactTestHarness(t)
  const { default: ProductionInlineProgress } = await import('./ProductionInlineProgress.jsx')
  await ui.render(createElement(ProductionInlineProgress, {
    data,
    renderRecords: (section) => createElement('span', { 'data-section': section }, section),
  }))
  return ui
}

test('生产进度可视化按工序顺序渲染流转轨、委外标识与并行批次时间区间，支持工序联动筛选', async (t) => {
  const data = progressFixtureData({ view: 'production', id: 1 }, { detail: true })
  data.row.due_date = '2026-09-28'
  data.row.unlinked = true
  data.sections.batches = [
    {
      id: 11,
      kind: 'batch',
      number: 'WIP-CUT-01',
      label: '面辅料加工',
      status: 'OUTSOURCED',
      quantity: '500',
      unit: '只',
      step_no: 10,
      start_date: '2026-09-18',
      date: '2026-09-22',
      owner: '',
      role: '',
      note: '',
      product_id: 7,
      parent_id: 1,
    },
    {
      id: 12,
      kind: 'batch',
      number: 'WIP-SEW-01',
      label: '车缝',
      status: 'ACCEPTED',
      quantity: '300',
      unit: '只',
      step_no: 20,
      start_date: '2026-09-20',
      date: '2026-09-24',
      owner: '',
      role: '',
      note: '',
      product_id: 7,
      parent_id: 1,
    },
    {
      id: 13,
      kind: 'batch',
      number: 'WIP-SEW-02',
      label: '车缝',
      status: 'REJECTED',
      quantity: '100',
      unit: '只',
      step_no: 20,
      start_date: '2026-09-21',
      date: '2026-09-25',
      owner: '',
      role: '',
      note: '针距偏差需返修',
      product_id: 7,
      parent_id: 1,
    },
  ]

  const { container, act, flush } = await mountProduction(t, data)
  const stages = [...container.querySelectorAll('[data-prod-stage-key]')]
  assert.equal(stages.length, 2)
  assert.match(stages[0].textContent, /面辅料加工.*委外/u)
  assert.match(stages[1].textContent, /车缝.*75%/u)
  assert.equal(container.querySelectorAll('[role="progressbar"]').length, 2)
  assert.equal(container.querySelector('.erp-prod-gantt')?.dataset.ganttMode, 'range')
  assert.equal(container.querySelectorAll('[data-prod-batch-id]').length, 3)
  assert.match(container.textContent, /独立备库/u)
  assert.match(container.textContent, /针距偏差需返修/u)
  assert.ok(container.querySelector('.erp-prod-gantt__due-line'), '应绘制工单计划结束虚线')

  await act(async () => stages[1].click())
  await flush()
  assert.equal(container.querySelectorAll('[data-prod-batch-id]').length, 2)
  assert.equal(container.querySelector('[data-prod-batch-id="11"]'), null)

  const batchLane = container.querySelector('[data-prod-batch-id="13"] .erp-prod-gantt__lane')
  await act(async () => batchLane.click())
  await flush()
  const selected = batchLane.closest('[data-prod-batch-id]')
  assert.match(selected.querySelector('.erp-prod-gantt__batch-no').textContent, /WIP-SEW-02/u)
  assert.match(selected.querySelector('.erp-prod-gantt__focus').textContent, /针距偏差需返修/u)
  assert.equal(selected.textContent.match(/WIP-SEW-02/gu).length, 1)
  assert.match(container.textContent, /2 道工序 · 3 个批次/u)
  const reset = container.querySelector('.erp-prod-stage-reset')
  assert.equal(reset.textContent.trim(), '全部工序')
  await act(async () => reset.click())
  assert.equal(container.querySelectorAll('[data-prod-batch-id]').length, 3)
  assert.equal(container.querySelector('.erp-prod-gantt__focus'), null)
})

test('无批次只提示一次并保留产品明细', async (t) => {
  const data = progressFixtureData({ view: 'production', id: 1 }, { detail: true })
  data.sections.batches = []
  const { container } = await mountProduction(t, data)
  assert.equal(container.querySelectorAll('.erp-prod-viz-empty').length, 1)
  assert.equal(container.querySelector('.erp-prod-gantt'), null)
  assert.equal(container.querySelector('.erp-prod-stage-reset'), null)
  assert.ok(container.querySelector('[data-section="lines"]'))
})

test('生产办理仅在同一产品行可见时精简标题，保留所选工序、本批数量与下一步', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Drawer } = await import('./ProductionProcessDrawer.jsx')
  const current = { id: 1, name: '裁片', state: { label: '已验收' } }
  const step = {
    id: 2,
name: '车缝',
state: { key: 'waiting', label: '待检' },
    primary: { title: '核对批次', quantity: '6', owner: '品质', reason: '等待抽检', next: '记录检验结果' },
    activeBatches: [],
batches: [],
problemBatches: [],
  }
  const item = { productName: '小熊', skuCode: 'B-1', plannedQuantity: '18', unitName: '只', steps: [current, step], currentStep: current }
  const { default: SidePanelLayout } = await import('../../../common/components/layout/SidePanelLayout.jsx')
  const initial = globalThis.ResizeObserver
  let resize
  globalThis.ResizeObserver = class extends initial {
    constructor(fn) {
      super(fn)
      this.measure = fn
    }

    observe(node) {
      if (node.classList.contains('app-side-layout')) resize = (width) => ui.act(() => this.measure([{ contentRect: { width } }]))
      super.observe(node)
    }
  }
  t.after(() => { globalThis.ResizeObserver = initial })
  const render = (listed) => ui.render(createElement(SidePanelLayout, null, createElement(Drawer, {
    listed, item, step, open: true, orderNo: 'MO-1', available: () => false, onClose() {},
  })))
  await render(true)
  await resize(1440)
  const title = () => ui.container.querySelector('.app-panel-title').textContent
  assert.equal(title(), 'MO-1 · 小熊 · 车缝')
  assert.match(ui.container.textContent, /等待抽检.*6 只 · 本批.*品质.*记录检验结果/u)
  await resize(540)
  assert.match(title(), /B-1.*计划 18 只/u)
  await resize(1440)
  await render(false)
  assert.match(title(), /B-1.*计划 18 只/u)
})

test('仅返回单日期 date 时诚实按节点定位渲染，不编造假起止区间', async (t) => {
  const data = progressFixtureData({ view: 'production', id: 2 }, { detail: true })
  data.sections.batches = [
    {
      id: 21,
      kind: 'batch',
      number: 'WIP-LEGACY-01',
      label: '手工缝制',
      status: 'IN_PROGRESS',
      quantity: '150',
      unit: '只',
      date: '2026-09-25',
      owner: '',
      role: '',
      note: '',
      product_id: 8,
      parent_id: 2,
    },
  ]

  const { container } = await mountProduction(t, data)
  assert.equal(container.querySelector('.erp-prod-gantt')?.dataset.ganttMode, 'point')
  assert.equal(container.querySelectorAll('.erp-prod-gantt__bar').length, 0)
  assert.equal(container.querySelectorAll('.erp-prod-gantt__point').length, 1)
  assert.match(container.textContent, /更新 09-25/u)
})

test('一秒内三批按毫秒展开，保留间隔，计划日不挤压时间条，点选在本行读回', async (t) => {
  const data = progressFixtureData({ view: 'production', id: 1 }, { detail: true })
  const stamp = (ms) => `2026-12-29T08:07:${ms}Z`
  data.row.due_date = '2027-01-06'
  data.sections.batches = [['27.788', '27.851'], ['28.095', '28.153'], ['28.397', '28.445']].map(([start, end], id) => ({
    id: id + 1,
    number: `WIP-${id}`,
    label: '车缝',
    quantity: '2',
    unit: '个',
    status: 'ACCEPTED',
    started_at: stamp(start),
    completed_at: stamp(end),
  }))
  const { container, act } = await mountProduction(t, data)
  const bars = [...container.querySelectorAll('.erp-prod-gantt__bar')]
  assert.equal(bars.length, 3)
  assert.match(container.textContent, /16:07:27.788 起 · 毫秒.*计划结束 2027-01-06/u)
  assert.equal(container.querySelector('.erp-prod-gantt__due-line'), null)
  assert.deepEqual(bars.map((bar) => parseFloat(bar.style.width)), [7.875, 7.25, 6])
  assert.equal(parseFloat(bars[1].style.left), 38.375)
  const first = bars[0].closest('[data-prod-batch-id]')
  assert.match(first.querySelector('.erp-prod-gantt__time').textContent, /开工 16:07:27.788 → 完工 16:07:27.851/u)
  await act(async () => bars[0].click())
  assert.match(first.querySelector('.erp-prod-gantt__focus').textContent, /完工 2026-12-29 16:07:27.851/u)
  await act(async () => bars[0].click())
  assert.equal(container.querySelector('.erp-prod-gantt__focus'), null)
})

test('小时、跨日、同一时刻与缺时批次分别按实际精度绘制', () => {
  const start = '2026-09-17T23:30:00Z'
  const build = (end) => buildProductionBatchTimeline([{ started_at: start, completed_at: end, status: 'ACCEPTED' }])
  const hours = build('2026-09-18T02:45:00Z')
  assert.equal(hours.caption, '2026-09-18')
  assert.equal(hours.ticks[0].label, '07:30:00')
  assert.equal(hours.ticks.at(-1).label, '10:45:00')
  assert.equal(hours.rows[0].widthPercent, 100)
  const crossDay = build('2026-09-18T23:50:00Z')
  assert.match(crossDay.rows[0].dateCopy, /09-18 07:30:00.*09-19 07:50:00/u)
  assert.equal(build(start).rows[0].pointPercent, 50)
  assert.equal(build(start).rows[0].hasRange, false)
  assert.match(build(start).rows[0].dateCopy, /开工与完工 07:30:00/u)
  const late = buildProductionBatchTimeline([{
    started_at: '2026-09-18T15:58:00Z', completed_at: '2026-09-18T15:59:59.900Z', status: 'ACCEPTED',
  }])
  assert.equal(late.ticks.at(-1).label, '23:59:59')
  assert.equal(late.rows[0].widthPercent, 100)
  const missing = buildProductionBatchTimeline([{ status: 'PLANNED' }], '2026-09-19')
  assert.equal(missing.hasCalendar, false)
  assert.equal(missing.rows[0].pointPercent, null)
  assert.equal(missing.rows[0].dateCopy, '日期未记录')
})
