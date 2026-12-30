import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h, createRef, useState } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('内嵌表单挂载和加载结束时沿用任务面板的当前阅读位置', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: Body }, { default: Section }] = await Promise.all([
    import('./BusinessFormBody.jsx'), import('./BusinessFormSection.jsx'),
  ])
  const host = ui.container
  host.style.overflowY = 'auto'
  host.scrollTop = 180
  const ref = createRef()
  const form = (loading) => h(
    Body,
    { ref, open: true, formDisplay: 'section', loading },
    h(Section, { title: '基本资料' }, '数量'),
    h(Section, { title: '处理依据' }, '原因')
  )
  await ui.render(form(true))
  assert.equal(ref.current.getScroller() === host, true)
  assert.equal(host.scrollTop, 180)
  host.scrollTop = 260
  await ui.render(form(false))
  assert.equal(host.scrollTop, 260)
  assert.equal(ui.container.querySelectorAll('nav [role="tab"]').length, 2)
})

test('section focus follows fields and their portals without remounting draft values', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: Body }, { default: Section }, { createPortal }] = await Promise.all([
    import('./BusinessFormBody.jsx'),
    import('./BusinessFormSection.jsx'),
    import('react-dom'),
  ])
  const portal = document.createElement('div')
  document.body.append(portal)
  t.after(async () => { await ui.unmount(); portal.remove() })
  let update
  function Harness() {
    const [options, setOptions] = useState({ open: true, active: true, loading: false })
    update = setOptions
    return h(
      Body,
      options,
      h(Section, { title: '生产计划' }, h('input', { 'aria-label': '计划备注', defaultValue: '保留草稿' })),
      h(
        Section,
        { title: '生产明细', showHeading: false, layout: 'content' },
        h('input', { 'aria-label': '计划数量', defaultValue: '3' }),
        createPortal(h('input', { 'aria-label': '本行浮层搜索' }), portal)
      ),
      h(Section, { title: '冻结资料' }, h('input', { 'aria-label': '冻结值', disabled: true, defaultValue: 'BOM-2' }))
    )
  }
  await ui.render(h(Harness))
  const section = (title) => ui.container.querySelector(`[data-form-section="${title}"]`)
  const current = () => [...ui.container.querySelectorAll('[data-current-form-section="true"]')].map((node) => node.dataset.formSection)
  const draft = ui.container.querySelector('[aria-label="计划备注"]')
  const quantity = ui.container.querySelector('[aria-label="计划数量"]')
  await ui.act(async () => { draft.focus(); draft.value = '已经填写的草稿' })
  assert.deepEqual(current(), ['生产计划'])
  await ui.act(async () => quantity.focus())
  assert.deepEqual(current(), ['生产明细'])
  await ui.act(async () => portal.querySelector('input').focus())
  assert.deepEqual(current(), ['生产明细'], 'a portaled field belongs to its source section')
  assert.equal(ui.container.querySelector('[aria-label="计划备注"]') === draft, true)
  assert.equal(draft.value, '已经填写的草稿')
  assert.equal(quantity.value, '3')
  await ui.act(async () => section('冻结资料').querySelector('[role="heading"]').focus())
  assert.deepEqual(current(), ['冻结资料'])
  assert.equal(ui.container.querySelector('[aria-label="冻结值"]').disabled, true)
  await ui.act(async () => update({ open: true, active: false, loading: false }))
  assert.deepEqual(current(), [], 'a hidden sibling editor does not retain an active section')
  await ui.act(async () => update({ open: true, active: true, loading: true }))
  assert.deepEqual(current(), [], 'loading does not present a stale section selection')
  await ui.act(async () => update({ open: true, active: true, loading: false }))
  await ui.act(async () => quantity.focus())
  assert.deepEqual(current(), ['生产明细'])
  assert.equal(draft.value, '已经填写的草稿')
  const planLink = [...ui.container.querySelectorAll('nav .erp-directory-item')].find((item) => item.textContent === '生产计划')
  await ui.act(async () => {
    planLink.focus()
    planLink.click()
    quantity.focus()
  })
  await ui.act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)))
  assert.equal(document.activeElement === quantity, true, 'an earlier directory jump must leave newer field focus in place')
  assert.deepEqual(current(), ['生产明细'])
})

test('section display preserves all registered fields, reveals errors and leaves short forms expanded', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: Body }, { default: Section }, { Form, Input }] = await Promise.all([
    import('./BusinessFormBody.jsx'), import('./BusinessFormSection.jsx'), import('antd'),
  ])
  const bodyRef = createRef()
  let update
  let form
  function Harness() {
    const [settings, setSettings] = useState({ formDisplay: 'all', count: 3, open: true })
    update = (patch) => setSettings((current) => ({ ...current, ...patch }))
    ;[form] = Form.useForm()
    return h('section', { 'data-business-form-page': true }, h(Body, { ...settings, ref: bodyRef }, h(Form, { form }, ['基本资料', '明细内容', '备注附件'].slice(0, settings.count).map((title, index) => h(Section, { key: title, title }, h(Form.Item, { name: `field${index}`, label: title, rules: [{ required: true, message: `请填写${title}` }] }, h(Input, { 'aria-label': title })))))))
  }
  await ui.render(h(Harness))
  const frame = () => ui.act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)))
  const visible = () => [...ui.container.querySelectorAll('[data-form-section]')].filter((node) => !node.hidden).map((node) => node.dataset.formSection)
  assert.deepEqual(visible(), ['基本资料', '明细内容', '备注附件'])
  const input = ui.container.querySelector('[aria-label="基本资料"]')
  await ui.act(() => form.setFieldsValue({ field0: '已填写的基本资料', field1: '已填写的明细' }))
  await ui.act(() => update({ formDisplay: 'section' }))
  await frame()
  assert.equal(visible().length, 1)
  const tabs = ui.container.querySelector('[role="tablist"]')
  assert.equal(tabs.hidden, false)
  const lastSectionButton = [...tabs.querySelectorAll('[role="tab"]')].find((node) => node.textContent === '备注附件')
  await ui.act(() => { lastSectionButton.focus(); lastSectionButton.click() })
  await frame()
  assert.deepEqual(visible(), ['备注附件'])
  assert.equal(document.activeElement === lastSectionButton, true, 'switching a tab preserves focus for arrow-key navigation')
  const panel = document.getElementById(lastSectionButton.getAttribute('aria-controls'))
  assert.equal(panel.getAttribute('role'), 'tabpanel')
  assert.equal(panel.getAttribute('aria-labelledby'), lastSectionButton.id)
  await ui.act(() => lastSectionButton.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })))
  await frame()
  assert.deepEqual(visible(), ['基本资料'])
  await ui.act(() => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
  await frame()
  assert.deepEqual(visible(), ['明细内容'])
  await ui.act(() => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'End', bubbles: true })))
  await frame()
  assert.deepEqual(visible(), ['备注附件'])
  assert.equal(ui.container.querySelector('[role="tablist"]') === tabs, true, 'the tab strip remains mounted')
  assert.equal(ui.container.querySelector('[aria-label="基本资料"]') === input, true)
  assert.equal(form.getFieldValue('field0'), '已填写的基本资料')
  await ui.act(() => form.setFieldsValue({ field0: '', field2: '待保存的附件备注' }))
  let failure
  await ui.act(async () => { try { await form.validateFields() } catch (error) { failure = error } })
  assert.deepEqual(failure.errorFields.map(({ name }) => name), [['field0']])
  await ui.act(() => bodyRef.current.revealValidationErrors())
  await frame()
  assert.deepEqual(visible(), ['基本资料'])
  await ui.act(() => update({ formDisplay: 'all' }))
  assert.equal(visible().length, 3)
  assert.equal(tabs.hidden, true)
  assert.equal(ui.container.querySelector('[role="tabpanel"]'), null)
  assert.equal(form.getFieldValue('field2'), '待保存的附件备注')
  await ui.act(() => update({ formDisplay: 'section', count: 2 }))
  await frame()
  assert.deepEqual(visible(), ['基本资料'])
  assert.equal(ui.container.querySelectorAll('nav [role="tab"]').length, 2)
  await ui.act(() => update({ formDisplay: 'all' }))
  await frame()
  assert.deepEqual(visible(), ['基本资料', '明细内容'])
  assert.equal(ui.container.querySelectorAll('nav .erp-directory-item').length, 2)
  const assertSingleSection = async (formDisplay) => {
    await ui.act(() => update({ formDisplay, count: 1 }))
    await frame()
    assert.deepEqual(visible(), ['基本资料'])
    assert.equal(ui.container.querySelector('nav'), null)
  }
  await assertSingleSection('all')
  await assertSingleSection('section')
  await ui.act(() => update({ readOnly: true, formDisplay: 'all', count: 1 }))
  await frame()
  assert.equal(ui.container.querySelector('nav .erp-directory-header')?.textContent, '目录')
  assert.deepEqual([...ui.container.querySelectorAll('nav .erp-directory-item > span:first-child')].map((item) => item.textContent), ['基本资料'])
})
