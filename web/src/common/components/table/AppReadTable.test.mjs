import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h, createRef } from 'react'
import { installTestDOM, registerJSXTestLoader } from '../../../../scripts/test/reactRuntime.mjs'

test('只读表和矩阵保留标题、分组、原生引用与独立操作，外部属性不能改写表格类型或线条', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const { createRoot } = await import('react-dom/client')
  const { AppReadTable, AppMatrixTable } = await import('./AppReadTable.jsx')
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    dom.restore()
  })
  for (const [kind, Component] of [['read', AppReadTable], ['matrix', AppMatrixTable]]) {
    const ref = createRef()
    const events = []
    const props = {
      ref,
      className: 'evidence',
      'aria-label': '核对',
      'data-table-lines': 'fixed',
      'data-table-kind': 'other',
      onFocus: () => events.push('focus'),
    }
    const title = h('th', { scope: 'col', colSpan: 2 }, '步骤')
    const row = h('th', { scope: 'row' }, '检验')
    const button = h('button', { type: 'button', onClick: () => events.push('open') }, '依据')
    const head = h('thead', null, h('tr', null, title))
    const body = h('tbody', null, h('tr', null, row, h('td', null, button)))
    await act(async () => root.render(h(Component, props, head, body)))
    const table = container.querySelector(':scope > table.evidence[aria-label="核对"]')
    assert.equal(ref.current, table)
    assert.equal(table.dataset.tableKind, kind)
    assert.equal(table.dataset.tableLines, 'appearance')
    assert.equal(table.querySelector('th[scope="col"]').colSpan, 2)
    assert.equal(table.querySelector('th[scope="row"]').textContent, '检验')
    const action = table.querySelector('button')
    action.focus()
    action.click()
    assert.deepEqual(events, ['focus', 'open'])
  }
})
