import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act, createElement as h } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

test('自适应列不生成 NaN，明细宽度预算业务列和序号', async (t) => {
  const harness = await businessFormHarness(t)
  const { default: Table } = await import('./BusinessLineItemsTable.jsx')
  const diagnostics = []
  const originalError = console.error
  t.mock.method(console, 'error', (...args) => {
    diagnostics.push(args.map(String).join(' '))
    originalError(...args)
  })
  await harness.render(h(Table, { columns: [{ label: '自适应名称' }, { label: '数量', width: 120 }] }))
  assert.equal(document.querySelector('.erp-line-item-table').style.minWidth, '164px')
  assert.deepEqual([...document.querySelectorAll('thead th')].slice(0, 2).map((cell) => cell.textContent), ['序号', '自适应名称'])
  await harness.render(h(Table, {
    columns: [{ label: '手机字段', width: 60 }],
    desktopColumns: [{ label: '桌面名称', width: 180 }, { label: '桌面补充资料' }],
  }))
  assert.equal(document.querySelector('.erp-line-item-table').style.minWidth, '224px', '桌面预算 desktopColumns 和序号列')
  await harness.render(h(Table, { columns: [{ label: '名称', width: 180 }, { label: '数量', width: 120 }] }))
  assert.equal(document.querySelector('.erp-line-item-table').style.minWidth, '344px', '原业务列宽保留，右侧操作列预算移除')
  assert.equal(document.querySelectorAll('.erp-line-item-table__actions').length, 0)
  assert.equal(diagnostics.some((message) => /NaN[\s\S]*minWidth/u.test(message)), false, '不得向 React 样式传递 NaN')
})

test('分组标题常驻，在独立材料分组中直接显示条数', async (t) => {
  const harness = await businessFormHarness(t)
  const { BusinessLineItemGroupHeading: Heading } = await import('./BusinessLineItemsTable.jsx')
  await harness.render(h(Heading, { standalone: true, count: 2 }, '采购第 1 行 · 采购面料'))
  assert.equal(document.querySelectorAll('tbody, tr, td, button').length, 0)
  assert.match(document.querySelector('.erp-line-item-group-heading').textContent, /采购第 1 行 · 采购面料.*2 条明细/u)
})

test('product headings can change without remounting a draft row, and portal focus belongs to that row', async (t) => {
  const harness = await businessFormHarness(t)
  const [{ default: Table, BusinessLineItemGroupHeading: Heading, BusinessLineItemRow: Row }, { createPortal }] = await Promise.all([
    import('./BusinessLineItemsTable.jsx'), import('react-dom'),
  ])
  let setHeading
  function Example() {
    const [heading, update] = React.useState(true)
    setHeading = update
    return h(Table, { columns: [{ label: '数量', width: 160 }], label: '出货明细' }, h(React.Fragment, { key: 'first' }, heading ? h(Heading, { key: 'identity', columnCount: 3 }, '小熊') : null, h(Row, { key: 'line', index: 0, cells: [h('input', { key: 'quantity', defaultValue: '40', 'aria-label': '数量' })] }, h('textarea', { defaultValue: '保留此行包装说明' }), createPortal(h('button', { type: 'button', 'data-reader': true }, '完整值'), document.body))), h(Row, { key: 'second', index: 1, cells: [h('input', { key: 'quantity', defaultValue: '5' })] }))
  }
  await harness.render(h(Example))
  const input = document.querySelector('input[aria-label="数量"]')
  const row = input.closest('tbody')
  await act(() => input.focus())
  await act(() => setHeading(false))
  assert.ok(document.querySelector('input[aria-label="数量"]') === input)
  assert.ok(document.activeElement === input)
  assert.equal(input.value, '40')
  assert.equal(row.querySelector('textarea').value, '保留此行包装说明')
  assert.equal(row.querySelector('.erp-editable-line-group__sequence').rowSpan, 2)
  await act(() => document.querySelector('[data-reader]').focus())
  assert.equal(row.dataset.lineActive, 'true', '完整值浮层内的焦点仍属于原明细')
  const second = document.querySelectorAll('.erp-editable-line-group')[1]
  await act(() => second.querySelector('input').focus())
  assert.equal(row.dataset.lineActive, undefined)
  assert.equal(second.dataset.lineActive, 'true')
})
