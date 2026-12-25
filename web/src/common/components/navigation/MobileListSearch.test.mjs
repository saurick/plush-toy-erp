import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('mobile list search retains the source, dismisses the keyboard after IME submission and returns focus on back', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: MobileListSearch, MobileListSearchHost } = await import('./MobileListSearch.jsx')
  const { Simulate } = await import('react-dom/test-utils')
  const toolbar = document.createElement('div')
  document.body.appendChild(toolbar)
  t.after(() => toolbar.remove())
  await ui.render(h(MobileListSearchHost, null, h(MobileListSearch, {
    triggerContainer: toolbar,
    scope: '任务',
    renderResults: ({ keyword }) => h('output', null, keyword),
  })))
  const trigger = toolbar.querySelector('button')
  const browse = ui.container.querySelector('.erp-mobile-search-browse')
  const result = () => ui.container.querySelector('output')?.textContent
  await ui.act(async () => trigger.click())
  assert.equal(browse.inert, true)
  const input = ui.container.querySelector('input')
  assert.equal(document.activeElement === input, true)
  await ui.act(async () => {
    Simulate.compositionStart(input)
    input.value = ' 草稿 '
    Simulate.change(input)
    Simulate.keyDown(input, { key: 'Enter' })
  })
  assert.equal(result(), undefined)
  await ui.act(async () => Simulate.compositionEnd(input))
  await ui.act(async () => ui.container.querySelector('.erp-search-submit').click())
  assert.equal(result(), '草稿')
  assert.equal(document.activeElement === input, false)
  await ui.act(async () => ui.container.querySelector('[aria-label="清除搜索"]').click())
  assert.equal(result(), undefined)
  await ui.act(async () => ui.container.querySelector('.erp-mobile-search-dismiss').click())
  await ui.flush()
  assert.equal(browse.inert, false)
  assert.equal(document.activeElement === trigger, true)
  assert.equal(ui.container.querySelector('.erp-mobile-search-page') === null, true)
})
