import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

test('缺料和待领排在前面，库存超出还需领量不拉长条形，不改表格顺序', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: Chart } = await import('./ProductionMaterialShortage.jsx')
  const item = {
    material_id: 1,
    unit_id: 1,
    unit_name: '米',
    material_name: '已领材料',
    planned_quantity: '10',
    issued_quantity: '10',
    remaining_quantity: '0',
    issuable_quantity: '20',
    shortage_quantity: '0',
  }
  const pending = { ...item, material_id: 2, material_name: '待领材料', issued_quantity: '4', remaining_quantity: '6' }
  const shortage = { ...pending, material_id: 3, material_name: '缺料', issuable_quantity: '2', shortage_quantity: '4' }
  const items = [item, pending, shortage]
  await ui.render(createElement(Chart, { data: { items, inventory_scope: 'ASSIGNED' } }))
  assert.match(ui.container.querySelector('.erp-material-shortage__legend').textContent, /计划内已领.*库存可覆盖.*净缺口/u)
  const rows = ui.container.querySelectorAll('.erp-material-shortage__item')
  assert.match(rows[0].textContent, /缺料.*净缺口 4 米/u)
  assert.match(rows[1].textContent, /待领材料.*可发 20/u)
  const weights = (row) => [...row.querySelectorAll('i')].map((el) => Number(el.style.flexGrow))
  assert.deepEqual(weights(rows[0]), [4000000, 2000000, 4000000])
  assert.deepEqual(weights(rows[1]), [4000000, 6000000, 0])
  assert.equal(items[0].material_id, 1)
  for (const denied of [{ ...item, issuable_quantity: null }, { ...item, shortage_quantity: null }, { ...item, issuable_quantity: null, shortage_quantity: null }]) {
    await ui.render(createElement(Chart, { data: { items: [denied] } }))
    assert.match(ui.container.textContent, /无库存查看权限（仅展示计划与已领）.*计划 10 · 已领 10/u)
    assert.doesNotMatch(ui.container.textContent, /净缺口|可发|已齐套|NaN/u)
    assert.equal(ui.container.querySelectorAll('i').length, 0)
  }
  await ui.render(createElement(Chart, { data: { items: [], inventory_scope: 'NONE' } }))
  assert.equal(ui.container.textContent, '')
})
