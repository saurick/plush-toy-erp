import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, useEffect, useState } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('任务详情保持同一份资料和输入，换账号或任务清除草稿与阅读状态', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: Panels }, { default: Header, MobileTaskHeaderContext }, { useContext }] = await Promise.all([
    import('./MobileTaskStepPanels.jsx'), import('./MobileTaskFlowHeader.jsx'), import('react'),
  ])
  let mounts = 0
  function Editor({ allowed }) {
    const { reading } = useContext(MobileTaskHeaderContext)
    const [value, setValue] = useState('原值')
    useEffect(() => { mounts += 1 }, [])
    const field = h('input', { disabled: !allowed, value, onChange: (event) => setValue(event.target.value) })
    const section = h('section', { hidden: reading !== 'context' }, '本次来源资料 SOURCE-7', field)
    return h('main', { className: 'mobile-role-tasks-page__detail-main' }, h(Header), section)
  }
  const render = (scopeKey, allowed = true, version = 1) => ui.render(h(Panels, {
    scopeKey, version, activeStep: 'detail', task: { source_type: 'purchase_order' },
  }, h(Editor, { allowed })))
  await render('sales:7')
  const tabs = () => [...ui.container.querySelectorAll('[role="tab"]')]
  assert.deepEqual(tabs().map((tab) => tab.textContent), ['任务详情', '同单关联', '处理记录'])
  assert.equal(ui.container.querySelectorAll('[role="tabpanel"]').length, 1)
  const input = ui.container.querySelector('input')
  assert.ok(input.parentElement.textContent.includes('SOURCE-7'))
  await ui.act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, '保留本次输入')
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  for (const index of [1, 2, 0]) {
    await ui.act(() => tabs()[index].click())
    assert.equal(input.parentElement.hidden, index !== 0)
    assert.equal(ui.container.querySelector('[role="tabpanel"]').id, tabs()[index].getAttribute('aria-controls'))
  }
  await render('sales:7', false, 2)
  assert.equal(input.disabled, true)
  assert.equal(input.value, '保留本次输入')
  assert.equal(mounts, 1)
  for (const scope of ['finance:7', 'finance:8']) {
    await ui.act(() => tabs()[1].click())
    await render(scope)
    assert.equal(ui.container.querySelector('input').value, '原值')
    assert.equal(tabs()[0].getAttribute('aria-selected'), 'true')
  }
  assert.equal(mounts, 3)
})
