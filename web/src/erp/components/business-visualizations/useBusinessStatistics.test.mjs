import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

test('交付按行归一，保留未逾期下钻，零分母无色块，切回总量沿用当前页最大值', async (t) => {
  const ui = await createReactTestHarness(t)
  const { StatisticsChart } = await import('./useBusinessStatistics.jsx')
  const group = { key: 'c:1', name: '甲', count: 10, done: 6, pending: 4, overdue: 1, unknown: 0, closed: 0 }
  const groups = [group, { ...group, key: 'c:2', name: '乙', count: 20, done: 16 },
    { ...group, key: 'c:3', name: '丙', count: 0, done: 0, pending: 0, overdue: 0 }]
  const calls = []
  let scale = 'total'
  const render = () => ui.render(createElement(StatisticsChart, {
    groups,
    scale,
    report: 'delivery',
    onScale: (next) => { scale = next },
    onDrill: (row, status) => calls.push([row.key, status]),
  }))
  await render()
  assert.equal(ui.container.querySelector('.erp-statistics-stack').style.width, '50%')
  const choose = async (text) => {
    await ui.act(async () => [...ui.container.querySelectorAll('label')].find((el) => el.textContent === text).querySelector('input').click())
    await render()
  }
  await choose('占比（100%）')
  const rows = ui.container.querySelectorAll('.erp-statistics-column')
  const parts = rows[0].querySelectorAll('.erp-percentage-stack__track button')
  assert.equal(parts.length, 3)
  assert.match(parts[1].getAttribute('aria-label'), /待交付（未逾期） 30% · 3 \/ 合计 10 单/u)
  assert.match(rows[1].textContent, /80%/u)
  assert.equal(rows[2].querySelectorAll('.erp-percentage-stack__track').length, 0)
  assert.doesNotMatch(rows[2].textContent, /NaN|100%/u)
  await ui.act(async () => parts[1].click())
  assert.deepEqual(calls, [['c:1', 'pending_not_late']])
  await choose('总量')
  assert.equal(ui.container.querySelector('.erp-statistics-stack').style.width, '50%')
})

test('应收以未结金额为分母，保留小额、未定到期日及币种', async (t) => {
  const ui = await createReactTestHarness(t)
  const { StatisticsChart } = await import('./useBusinessStatistics.jsx')
  const group = { key: 'c:1', name: '甲', balance: '3', not_due: '1', late_7: '1.999999', unknown_due: '0.000001' }
  let opened
  await ui.render(createElement(StatisticsChart, {
    groups: [group],
    report: 'receivables',
    scale: 'share',
    currency: 'USD',
    onDrill: (row, key) => { opened = [row.key, key] },
  }))
  const parts = ui.container.querySelectorAll('.erp-percentage-stack__track button')
  assert.match(parts[0].getAttribute('aria-label'), /33\.33% · 1\.00 \/ 合计 3\.00 USD/u)
  assert.match(parts[2].getAttribute('aria-label'), /<0\.01% · 0\.000001/u)
  await ui.act(async () => parts[2].click())
  assert.deepEqual(opened, ['c:1', 'undated'])
})

test('总量极小分段保留精确金额和文字下钻，接近的最大值不被占比截断', async (t) => {
  const ui = await createReactTestHarness(t)
  const { StatisticsChart } = await import('./useBusinessStatistics.jsx')
  const group = { key: 'c:1', name: '甲', balance: '3', not_due: '2.999999', unknown_due: '0.000001' }
  let opened
  await ui.render(createElement(StatisticsChart, {
    groups: [group, { key: 'c:2', name: '乙', balance: '3.000001', not_due: '3.000001' }],
    report: 'receivables',
    scale: 'total',
    currency: 'USD',
    onDrill: (row, key) => { opened = [row.key, key] },
  }))
  const first = ui.container.querySelector('.erp-statistics-stack')
  assert.ok(parseFloat(first.style.width) < 100)
  assert.equal(first.querySelectorAll('button').length, 2)
  const drill = ui.container.querySelector('.erp-statistics-small-part')
  assert.match(drill.textContent, /0[.]000001 USD.*<0[.]01%/u)
  await ui.act(async () => drill.click())
  assert.deepEqual(opened, ['c:1', 'undated'])
})
