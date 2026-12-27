import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, createRef } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('固定分栏无手柄、无容器监听，正文保留原有语义', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: SplitLayout } = await import('./SplitLayout.jsx')
  const original = globalThis.ResizeObserver
  let observers = 0
  globalThis.ResizeObserver = class extends original {
    constructor(callback) {
      super(callback)
      observers++
    }
  }
  try {
    const ref = createRef()
    await ui.render(h(SplitLayout, { ref, as: 'section' }, h('nav'), h('article')))
    assert.equal(ref.current.tagName, 'SECTION')
    assert.equal(ref.current.dataset.splitLayout, 'fixed')
    assert.equal(ref.current.children.length, 2)
    assert.equal(ref.current.querySelector('[role=slider]'), null)
    assert.equal(observers, 0)
  } finally {
    globalThis.ResizeObserver = original
  }
})

test('按容器留足阅读宽度，缩窄不覆盖偏好，单栏、换项和恢复不重挂内容', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: SplitLayout } = await import('./SplitLayout.jsx')
  let observe
  let disconnects = 0
  const original = globalThis.ResizeObserver
  globalThis.ResizeObserver = class {
    constructor(cb) { observe = cb }

    observe() {}

    disconnect() { disconnects++ }
  }
  try {
    const ref = createRef()
    const key = 'test.reading.width'
    const show = (name) => ui.render(h(SplitLayout, {
      ref,
resizable: true,
label: '调整目录宽度',
controls: 'items',
min: 200,
minOther: 450,
      initial: (width) => width / 3,
storageKey: key,
    }, h('nav', { id: 'items' }), name && h('article', null, name)))
    const resize = (width) => ui.act(() => observe([{ contentRect: { width } }]))
    const handle = () => ref.current.querySelector('[role=slider]')
    const width = () => handle().getAttribute('aria-valuenow')
    const press = (key) => ui.act(() => handle().dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })))
    await show('生产')
    await resize(1200)
    const list = ref.current.firstElementChild
    const detail = ref.current.lastElementChild
    assert.equal(width(), '400')
    assert.equal(handle().getAttribute('aria-controls'), list.id)
    await press('End')
    assert.equal(width(), '738')
    const divider = handle()
    await resize(0)
    assert.equal(handle() === divider, true, '暂时隐藏时保留原分栏和手柄')
    assert.equal(width(), '738')
    await resize(800)
    assert.equal(width(), '338')
    await resize(662)
    assert.equal(handle(), null)
    assert.equal(window.localStorage.getItem(key), '738')
    await show('质检')
    await resize(1200)
    assert.equal(width(), '738')
    assert.equal(ref.current.lastElementChild === detail, true)
    assert.equal(detail.textContent, '质检')
    await press('Enter')
    assert.equal(width(), '400')
    assert.equal(window.localStorage.getItem(key), null)
    await show(null)
    assert.equal(handle(), null)
    assert.equal(disconnects, 1)
    assert.equal(ref.current.firstElementChild === list, true)
  } finally {
    globalThis.ResizeObserver = original
  }
})
