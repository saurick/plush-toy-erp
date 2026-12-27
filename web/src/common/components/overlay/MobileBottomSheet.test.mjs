import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

async function mountSheet(t) {
  const ui = await createReactTestHarness(t)
  const { ConfigProvider } = await import('antd')
  const { default: Sheet } = await import('./MobileBottomSheet.jsx')
  const actions = []
  const render = async (open) => {
    const option = h('button', { type: 'button', onClick: () => actions.push('选取') }, '全部岗位')
    const sheet = h(Sheet, { open, title: '查看范围', onClose: () => actions.push('关闭') }, option)
    await ui.render(h(ConfigProvider, { theme: { token: { motion: false } } }, sheet))
    await ui.flush()
  }
  await render(true)
  const handle = document.querySelector('.mobile-bottom-sheet-handle')
  const panel = document.querySelector('.app-panel-content')
  const root = handle.closest('.mobile-bottom-sheet')
  // 测试 DOM 没有布局与原生指针捕获，实际位移和滚动由手机浏览器场景核对。
  Object.defineProperty(panel, 'offsetHeight', { value: 400 })
  handle.setPointerCapture = (id) => assert.equal(id, 1)
  const send = (type, y, time, { x = 0, id = 1, target = handle } = {}) => {
    const event = new window.PointerEvent(type, {
      bubbles: true, cancelable: true, isPrimary: id === 1, pointerId: id, clientX: x, clientY: y,
    })
    Object.defineProperty(event, 'timeStamp', { value: time })
    target.dispatchEvent(event)
  }
  return { ui, render, send, actions, offset: () => root.style.getPropertyValue('--app-panel-offset') }
}

test('底部弹层仅接管标题向下拖动，短拉、横滑、上滑、多指与中断保留原操作', async (t) => {
  const { ui, send, actions, offset } = await mountSheet(t)
  const body = document.querySelector('.app-panel-body button')
  for (const target of [body, document.querySelector('[aria-label="关闭"]')]) {
    send('pointerdown', 0, 1, { target })
    send('pointermove', 150, 80, { target })
    send('pointerup', 150, 90, { target })
  }
  for (const interrupt of ['pointercancel', 'lostpointercapture', 'pointerdown', 'blur']) {
    send('pointerdown', 0, 1)
    send('pointermove', 135, 150)
    assert.equal(offset(), '135px')
    if (interrupt === 'blur') window.dispatchEvent(new window.Event('blur'))
    else send(interrupt, 135, 160, { id: interrupt === 'pointerdown' ? 2 : 1 })
    send('pointerup', 135, 180)
    assert.equal(offset(), '')
  }
  for (const [x, y] of [[90, 15], [0, -20]]) {
    send('pointerdown', 0, 1)
    send('pointermove', y, 20, { x })
    send('pointerup', 165, 140)
  }
  for (const [distance, time, release] of [[22, 16, 18], [55, 160, 165], [55, 28, 180]]) {
    send('pointerdown', 0, 1)
    send('pointermove', distance, time)
    send('pointerup', distance, release)
    assert.equal(offset(), '')
  }
  assert.deepEqual(actions, [])
  await ui.act(() => body.click())
  assert.deepEqual(actions, ['选取'])
})

test('长拉松手只关闭一次，重新打开可以再次取消', async (t) => {
  const { ui, render, send, actions, offset } = await mountSheet(t)
  send('pointerdown', 0, 1)
  send('pointermove', 72, 200)
  assert.equal(offset(), '72px')
  assert.deepEqual(actions, [])
  send('pointerup', 110, 320)
  assert.deepEqual(actions, ['关闭'])
  assert.equal(document.querySelector('.app-panel-content').inert, true)
  send('lostpointercapture', 110, 321)
  const close = () => ui.act(() => document.querySelector('[aria-label="关闭"]').click())
  await close()
  assert.deepEqual(actions, ['关闭'])
  await render(false)
  await render(true)
  assert.equal(document.querySelector('.app-panel-content').inert, false)
  await close()
  assert.deepEqual(actions, ['关闭', '关闭'])
})

test('快速下滑可在长拉阈值前收起面板，向上收回时取消', async (t) => {
  const { send, actions } = await mountSheet(t)
  send('pointerdown', 0, 1)
  send('pointermove', 136, 115)
  send('pointerup', 50, 145)
  assert.deepEqual(actions, [])
  send('pointerdown', 0, 201)
  send('pointermove', 55, 242)
  send('pointerup', 55, 248)
  assert.deepEqual(actions, ['关闭'])
})
