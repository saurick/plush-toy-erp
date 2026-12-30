import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useRef } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('同页画布只响应自己的全屏事件，分栏收放不触发原生请求', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: useDiagramFullscreen } = await import('./useDiagramFullscreen.js')
  const controls = {}
  function Chart({ id, pane }) {
    const target = useRef(null)
    controls[id] = useDiagramFullscreen(target, { pane })
    return h('section', { id, ref: target })
  }
  const render = (pane) => ui.render(h('main', null, h(Chart, { id: 'first', pane }), h(Chart, { id: 'second' })))
  await render(true)
  const first = document.getElementById('first')
  const second = document.getElementById('second')
  let requests = 0
  first.requestFullscreen = () => { requests += 1 }
  await ui.act(() => controls.first.toggle())
  await render(false)
  assert.equal(controls.first.pane, true)
  assert.equal(controls.first.active, true)
  await ui.act(() => controls.first.exit())
  assert.equal(controls.first.active, false)
  assert.equal(requests, 0)

  let native = null
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => native })
  const change = (node) => {
    native = node
    document.dispatchEvent(new window.Event('fullscreenchange'))
  }
  await ui.act(async () => change(second))
  assert.equal(controls.first.active, false)
  assert.equal(controls.second.active, true)
  await ui.act(async () => change(null))
  assert.equal(controls.second.active, false)
  await ui.act(() => controls.first.toggle())
  assert.equal(requests, 1)
  assert.equal(controls.first.active, false, '仅调用请求不能证明已经进入全屏')
})
