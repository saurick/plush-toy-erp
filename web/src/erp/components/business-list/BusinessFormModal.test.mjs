import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import {
  createReactTestHarness,
  installTestDOM,
  registerJSXTestLoader,
} from '../../../../scripts/test/reactRuntime.mjs'

async function setup(t) {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const {
    scheduleBusinessFormModalFocus,
    scheduleBusinessFormModalTriggerFocus,
  } = await import('./BusinessFormModal.jsx')
  const timers = new Map()
  let timerID = 0
  t.mock.method(window, 'setTimeout', (callback) => {
    timers.set(++timerID, callback)
    return timerID
  })
  t.mock.method(window, 'clearTimeout', (id) => timers.delete(id))
  t.after(() => dom.restore())
  const modal = ({ form = false, zIndex = 1000, before } = {}) => {
    const wrap = document.createElement('div')
    wrap.className = 'ant-modal-wrap'
    wrap.style.zIndex = String(zIndex)
    wrap.innerHTML = `<div class="ant-modal${form ? ' erp-business-action-modal erp-business-action-modal--form' : ' ant-modal-confirm'}"><input aria-label="first"><input aria-label="invalid"><button>继续编辑</button></div>`
    document.body.insertBefore(wrap, before || null)
    for (const node of [wrap.firstElementChild, ...wrap.querySelectorAll('input, button')]) {
      t.mock.method(node, 'getBoundingClientRect', () => ({ width: 100, height: 32 }))
    }
    return {
      wrap,
      dialog: wrap.firstElementChild,
      first: wrap.querySelector('[aria-label="first"]'),
      invalid: wrap.querySelector('[aria-label="invalid"]'),
      cancel: wrap.querySelector('button'),
    }
  }
  return {
    modal,
    schedule: scheduleBusinessFormModalFocus,
    restoreTrigger: scheduleBusinessFormModalTriggerFocus,
    flush() {
      const pending = [...timers.values()]
      timers.clear()
      pending.forEach((callback) => callback())
    },
    timers,
  }
}

test('late initial and transition focus leave the higher confirmation safe button focused', async (t) => {
  const view = await setup(t)
  const form = view.modal({ form: true })
  view.schedule(120)
  view.schedule(160)
  const confirmation = view.modal({ zIndex: 2000, before: form.wrap })
  confirmation.cancel.focus()
  view.flush()
  assert.equal(document.activeElement === confirmation.cancel, true)
  assert.equal(view.timers.size, 0, 'a higher dialog must not start another form focus retry')

  confirmation.wrap.remove()
  form.invalid.focus()
  view.schedule(160)
  view.flush()
  assert.equal(document.activeElement === form.invalid, true, 'returning to the form retains its field focus')
})

test('single-layer initial focus works and later focus preserves the invalid field', async (t) => {
  const view = await setup(t)
  const form = view.modal({ form: true })
  view.schedule(120)
  view.flush()
  assert.equal(document.activeElement === form.first, true)
  form.invalid.focus()
  view.schedule(160)
  view.flush()
  assert.equal(document.activeElement === form.invalid, true)
})

test('the higher business form owns focus independently of portal DOM order', async (t) => {
  const view = await setup(t)
  const lower = view.modal({ form: true })
  const higher = view.modal({ form: true, zIndex: 1100, before: lower.wrap })
  view.schedule(160)
  view.flush()
  assert.equal(document.activeElement === higher.first, true)
})

test('late close restoration leaves a newly opened confirmation safe button focused', async (t) => {
  const view = await setup(t)
  const trigger = document.createElement('button')
  document.body.append(trigger)
  view.restoreTrigger({ current: trigger }, { current: false })
  const confirmation = view.modal({ zIndex: 2000 })
  confirmation.cancel.focus()
  view.flush()
  assert.equal(document.activeElement === confirmation.cancel, true)
})

test('close restores its trigger normally but not after the same form has reopened', async (t) => {
  const view = await setup(t)
  const trigger = document.createElement('button')
  document.body.append(trigger)
  const open = { current: false }
  view.restoreTrigger({ current: trigger }, open)
  view.flush()
  assert.equal(document.activeElement === trigger, true)

  view.restoreTrigger({ current: trigger }, open)
  open.current = true
  const reopened = view.modal({ form: true })
  reopened.invalid.focus()
  view.flush()
  assert.equal(document.activeElement === reopened.invalid, true)
})

test('详情关闭已归还焦点，随后切换到筛选框时不再聚焦详情按钮', async (t) => {
  const view = await setup(t)
  const trigger = document.createElement('button')
  const filter = document.createElement('input')
  document.body.append(trigger, filter)
  trigger.focus()
  view.restoreTrigger({ current: trigger }, { current: false })
  filter.focus()
  view.flush()
  assert.equal(document.activeElement === filter, true)
})

test('closing a nested form can restore its trigger inside the remaining parent dialog', async (t) => {
  const view = await setup(t)
  const parent = view.modal({ form: true })
  parent.first.focus()
  view.restoreTrigger({ current: parent.cancel }, { current: false })
  view.flush()
  assert.equal(document.activeElement === parent.cancel, true)
})

test('分区弹窗跟随账号设置，保存校验跳到具体字段，短表单直接填写', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: Modal }, { default: Section }, { ERPThemeContext }, { Form, Input }] = await Promise.all([
    import('./BusinessFormModal.jsx'), import('./BusinessFormSection.jsx'), import('../../../common/theme/erpThemeContext.jsx'), import('antd'),
  ])
  let form
  function Harness({ formDisplay, long }) {
    [form] = Form.useForm()
    return h(ERPThemeContext.Provider, { value: { appearance: { formDisplay } } }, h(Modal, { open: true, title: '采购交期', form, sectionNavigation: long, onOk: () => form.validateFields() }, h(Form, { form }, h(Section, { title: '交期信息' }, h(Form.Item, { name: 'delivery', label: '供应商交期' }, h(Input))), h(Section, { title: '采购明细' }, h(Form.Item, { name: 'lot', label: '批次号', rules: [{ required: true }] }, h(Input))))
      ))
  }
  const show = (formDisplay, long = true) => ui.render(h(Harness, { formDisplay, long }))
  const dialog = () => document.querySelector('.erp-business-action-modal--form')
  const section = (title) => dialog().querySelector(`[data-form-section="${title}"]`)
  const flushFrame = () => ui.act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)))
  await show('section')
  await flushFrame()
  assert.equal(section('采购明细').hidden, true)
  const detailField = section('采购明细').querySelector('input')
  await ui.act(() => form.setFieldsValue({ delivery: '2026/12/16' }))
  const save = dialog().querySelector('button[aria-label="保存"]')
  await ui.act(async () => save.click())
  await flushFrame()
  await ui.flush()
  assert.equal(section('采购明细').hidden, false)
  assert.equal(document.activeElement === detailField, true)
  await show('all')
  await flushFrame()
  assert.equal(section('采购明细').querySelector('input') === detailField, true)
  assert.equal(form.getFieldValue('delivery'), '2026/12/16')
  assert.equal(dialog().querySelector('[aria-label="表单分区"]') !== null, true)
  await show('section', false)
  await flushFrame()
  assert.equal(dialog().querySelector('nav'), null)
  assert.equal(section('采购明细').hidden, false)
})

test('多物料在制变更从核对页签提交时可定位办理意见', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: Review }, { ERPThemeContext }] = await Promise.all([
    import('../production-orders/ProductionPlanReviewModal.jsx'), import('../../../common/theme/erpThemeContext.jsx'),
  ])
  const order = {
    order_no: 'MO-SIM-NAV',
    plan_review: {
      item_id: 1,
      materials: [1, 2, 3].map((id) => ({ requirement_id: id, material_name: `材料 ${id}`, unit_name: '条' })),
    },
  }
  const submit = t.mock.fn()
  await ui.render(h(ERPThemeContext.Provider, { value: { appearance: { formDisplay: 'section' } } }, h(Review, { order, canApprove: true, onSubmit: submit, onCancel() {} })))
  const modal = document.querySelector('.erp-business-modal')
  assert.equal(modal.querySelector('[role="tab"][aria-selected="true"]').textContent, '变更与物料')
  await ui.act(async () => modal.querySelector('button[aria-label="批准并复查齐套"]').click())
  await ui.act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)))
  assert.equal(modal.querySelector('[data-form-section="办理"]').hidden, false)
  assert.equal(document.activeElement === modal.querySelector('textarea'), true)
  assert.equal(submit.mock.callCount(), 0)
})
