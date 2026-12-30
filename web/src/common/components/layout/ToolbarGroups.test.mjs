import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('操作区按挂载点内的实宽换行，复宽和撤下工具后保留搜索与同排分隔', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: ToolbarGroups } = await import('./ToolbarGroups.jsx')
  let measure
  const Observer = globalThis.ResizeObserver
  globalThis.ResizeObserver = class extends Observer {
    constructor(callback) {
      super(callback)
      measure = callback
    }
  }
  try {
    const render = (tools) => {
      const quick = h('div', { 'data-toolbar-group': 'quick' })
      const input = h('input', { 'data-toolbar-group': 'search', style: { flexBasis: '268px' } })
      const button = tools && h('button', { 'data-toolbar-group': 'tools' }, '导出')
      const host = h('div', { 'data-toolbar-host': '' }, quick, input, button)
      return ui.render(h(ToolbarGroups, {
        dividerBefore: '[data-toolbar-group="tools"]',
        style: { display: 'flex', flexDirection: 'row', columnGap: '8px', padding: '0 6px', border: '1px solid' },
      }, host))
    }
    await render(true)
    const bar = ui.container.firstChild
    const [quick, input, tools] = bar.firstChild.children
    const place = (node, left, top, width) => {
      node.getBoundingClientRect = () => new window.DOMRect(left, top, width, 36)
    }
    place(quick, 7, 0, 120)
    place(input, 135, 0, 360)
    place(tools, 7, 44, 100)
    place(bar, 0, 0, 517)
    const nextFrame = () => new Promise((resolve) => window.requestAnimationFrame(resolve))
    measure()
    measure()
    assert.equal(bar.hasAttribute('data-wrap-quick'), false, '尺寸通知内不回写布局')
    await nextFrame()
    assert.equal(bar.hasAttribute('data-wrap-quick'), true)
    assert.equal(tools.hasAttribute('data-toolbar-divider'), false)
    place(bar, 0, 0, 518)
    place(tools, 411, 0, 100)
    place(input, 135, 0, 268)
    measure()
    await nextFrame()
    assert.equal(bar.hasAttribute('data-wrap-quick'), false)
    assert.equal(tools.hasAttribute('data-toolbar-divider'), true)
    place(bar, 0, 0, 517)
    measure()
    await nextFrame()
    assert.equal(bar.hasAttribute('data-wrap-quick'), true)
    measure()
    await render(false)
    await nextFrame()
    assert.equal(bar.hasAttribute('data-wrap-quick'), false)
    assert.equal(bar.querySelector('input') === input, true)
  } finally {
    globalThis.ResizeObserver = Observer
  }
})
