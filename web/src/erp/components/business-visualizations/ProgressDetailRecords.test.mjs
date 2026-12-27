import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'
import { progressFixtureData } from '../../../../scripts/style-l1/businessProgressFixtures.mjs'

registerJSXTestLoader()

test('同料不同需求独立对照，零已领和有效小数可读，换料调量保留原计划', async (t) => {
  const ui = await createReactTestHarness(t)
  const { ProgressMaterials } = await import('./ProgressCompactContent.jsx')
  const data = progressFixtureData({ view: 'orders', id: 1 }, { detail: true })
  const row = data.sections.materials[0]
  data.sections.materials = [
    { ...row, material_replaced: true, quantity: '0.632501', original_quantity: '1.200000', issued_quantity: '0.000000' },
    { ...row, id: row.id + 1, parent_id: 9, quantity: '2.000000', original_quantity: '2', issued_quantity: '2.100000', unit: '码', status: 'ISSUED' },
  ]
  data.row.material_total = 2
  const opened = []
  const filters = []
  await ui.render(createElement(ProgressMaterials, {
    data, inline: true, onOpen: (r) => opened.push(r.parent_id), onFilter: (v) => filters.push(v),
  }))
  const rows = () => ui.container.querySelectorAll('tbody tr')
  assert.equal(rows().length, 2)
  assert.match(rows()[0].textContent, /已换料/u)
  assert.match(rows()[0].textContent, /0.632501原计划 1.2/u)
  assert.equal(rows()[0].cells[3].textContent, '0')
  assert.equal(rows()[1].cells[3].textContent, '2.1')
  assert.equal(rows()[1].cells[4].textContent, '码')
  assert.match(rows()[1].textContent, /已领齐/u)
  await ui.act(() => rows()[1].querySelector('button').click())
  assert.deepEqual(opened, [9])
  const choices = ui.container.querySelectorAll('[aria-label="筛选当前领料明细"] button')
  await ui.act(() => choices[1].click())
  assert.equal(rows().length, 1)
  assert.match(rows()[0].textContent, /未领齐/u)
  await ui.act(() => choices[0].click())
  assert.equal(rows().length, 2)
  assert.deepEqual(filters, [true, false])
})

test('前一百项和整单范围分开显示，空记录不保留上一单筛选和表格', async (t) => {
  const ui = await createReactTestHarness(t)
  const { ProgressMaterials } = await import('./ProgressCompactContent.jsx')
  const data = progressFixtureData({ id: 1 }, { detail: true })
  const base = data.sections.materials[0]
  data.sections.materials = Array.from({ length: 100 }, (_, i) => ({ ...base, id: i + 1 }))
  data.row.material_total = 125
  data.row.material_pending = 120
  data.has_more.materials = true
  await ui.render(createElement(ProgressMaterials, { data, inline: true, savedPending: true }))
  assert.match(ui.container.textContent, /共 125 项，已显示前 100 项/u)
  assert.equal(ui.container.querySelectorAll('tbody tr').length, 100)
  const next = progressFixtureData({ id: 2 }, { detail: true })
  next.sections.materials = []
  next.row.material_total = 0
  await ui.render(createElement(ProgressMaterials, { data: next, inline: false }))
  assert.match(ui.container.textContent, /暂无可核对的领料项/u)
  assert.equal(ui.container.querySelectorAll('table, button').length, 0)
})
