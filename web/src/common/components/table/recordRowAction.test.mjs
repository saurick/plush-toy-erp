import assert from 'node:assert/strict'
import test from 'node:test'
import { Window } from 'happy-dom'
import { recordRowAction } from './recordRowAction.mjs'

function fixture(t) {
  const window = new Window()
  t.after(() => window.close())
  const { document } = window
  document.body.innerHTML = `<table><tbody><tr><th>完整门禁</th><td><span>检查范围</span>
    <a href="#source">原文</a><button>复制</button><label><input type="radio">选择</label>
    <textarea></textarea><select></select><span contenteditable="true">输入</span>
    <table><tbody><tr><td>内嵌记录</td></tr></tbody></table>
    </td><td class="ant-table-selection-column">选择</td></tr></tbody></table>`
  const row = document.querySelector('tr')
  let calls = 0
  const props = recordRowAction((trigger) => {
    assert.equal(trigger === row, true)
    calls++
  })
  row.tabIndex = props.tabIndex
  row.addEventListener('click', props.onClick)
  row.addEventListener('keydown', props.onKeyDown)
  const key = (target, value, repeat = false) =>
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, repeat }))
  return { row, document, key, calls: () => calls }
}

test('名称和普通字段共用一行，Enter 和空格各触发一次，焦点保留在发起行', (t) => {
  const { row, document, key, calls } = fixture(t)
  row.querySelector('th').click()
  row.querySelector('span').click()
  assert.equal(calls(), 2)
  assert.equal(document.activeElement === row, true)
  assert.equal(key(row, 'Enter'), false)
  assert.equal(key(row, ' '), false)
  key(row, 'Enter', true)
  key(row, 'Tab')
  assert.equal(calls(), 4)
})

test('嵌套表格、复制、选行、链接、编辑及被取消的事件不打开详情', (t) => {
  const { row, calls, key } = fixture(t)
  for (const target of row.querySelectorAll('button, input, label, a, textarea, select, [contenteditable], td tr td, .ant-table-selection-column')) {
    target.click()
    key(target, 'Enter')
  }
  const field = row.querySelector('span')
  field.addEventListener('click', (event) => event.preventDefault())
  field.click()
  assert.equal(calls(), 0)
})

test('拖选正文保留复制操作，取消选择后可以重新查阅', (t) => {
  const { row, document, calls } = fixture(t)
  const selected = document.getSelection()
  selected.selectAllChildren(row.querySelector('span'))
  assert.equal(selected.toString(), '检查范围')
  row.querySelector('span').click()
  assert.equal(calls(), 0)
  selected.removeAllRanges()
  row.querySelector('span').click()
  assert.equal(calls(), 1)
})
