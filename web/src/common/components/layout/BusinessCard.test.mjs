import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('整卡、正文按钮和底部操作分别响应，切换为静态卡片后移除入口和选中态', async (t) => {
  const { container, render, act } = await createReactTestHarness(t)
  const { default: BusinessCard } = await import('./BusinessCard.jsx')
  const events = []
  const button = (name) => h('button', { onClick: () => events.push(name) }, name)
  await render(h(BusinessCard, {
    as: 'article',
    mobile: true,
    compact: true,
    selected: true,
    label: '查看订单进度',
    onOpen: () => events.push('进度'),
    openButtonProps: { 'aria-haspopup': 'dialog' },
    actions: button('待办'),
  }, button('图片')))
  const open = container.querySelector('[aria-label="查看订单进度"]')
  assert.equal(open.getAttribute('aria-haspopup'), 'dialog')
  assert.ok(open.closest('article[data-selected="true"]'))
  assert.ok(open.closest('.erp-business-card--mobile.erp-business-card--compact'))
  assert.equal(container.querySelectorAll('button button').length, 0)
  await act(async () => open.click())
  assert.ok(document.activeElement === open)
  for (const ctrl of container.querySelectorAll('button:not([aria-haspopup])')) {
    await act(async () => ctrl.click())
  }
  assert.deepEqual(events, ['进度', '图片', '待办'])
  await render(h(BusinessCard, { as: 'article' }, '仅供查阅'))
  assert.equal(container.querySelectorAll('.erp-business-card--mobile, .erp-business-card--compact').length, 0)
  assert.equal(container.querySelectorAll('button, [data-selected], .erp-business-card__actions').length, 0)
  assert.equal(container.textContent, '仅供查阅')
})
