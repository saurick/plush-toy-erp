import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('全屏面板直接切换，底部弹层保留上滑和遮罩，居中面板沿用默认动效', async (t) => {
  const ui = await createReactTestHarness(t)
  const { default: AppPanel, appPanelMotion } = await import('./AppPanel.jsx')
  const direct = { transitionName: '', maskTransitionName: '' }
  const slide = { transitionName: 'app-panel-slide', maskTransitionName: 'app-panel-dim' }
  assert.deepEqual(appPanelMotion({ full: true, bottom: false }), direct)
  assert.deepEqual(appPanelMotion({ full: false, bottom: false }), {})
  for (const full of [false, true]) {
    assert.deepEqual(appPanelMotion({ full, bottom: true }), slide)
    assert.deepEqual(appPanelMotion({ full, bottom: true, suppressOpenMotion: true }), direct)
  }
  assert.deepEqual(appPanelMotion({ full: false, bottom: false, suppressOpenMotion: true }), direct)

  const changes = []
  const render = async (open) => {
    await ui.render(h(AppPanel, {
      open,
width: '100%',
title: '交付进度',
      afterOpenChange: (visible) => changes.push(visible),
      footer: h('button', null, '刷新交付进度'),
    }, '进度内容'))
    // 无 CSS 过渡时，rc-dialog 仍可在准备帧之后才通知可见性。
    for (let frame = 0; frame < 6 && changes.at(-1) !== open; frame++) {
      await ui.act(async () => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    await ui.flush()
  }
  await render(true)
  assert.deepEqual(changes, [true])
  const panel = document.querySelector('.app-panel-dialog--full')
  assert.equal(panel.querySelector('.app-panel-footer button').textContent, '刷新交付进度')
  await render(false)
  assert.deepEqual(changes, [true, false])
  await render(true)
  assert.deepEqual(changes, [true, false, true])
})
