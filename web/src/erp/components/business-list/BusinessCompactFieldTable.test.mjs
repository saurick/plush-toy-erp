import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

async function compactForm(t, { mobile = false, note = '原备注' } = {}) {
  const harness = await businessFormHarness(t)
  const [{ Form, Input }, { default: Table, BusinessCompactFieldRow: Row }, { default: Groups }, { BusinessPageContext }] = await Promise.all([
    import('antd'), import('./BusinessCompactFieldTable.jsx'), import('./BusinessGroupedLineItems.jsx'),
    import('../../hooks/useBusinessPageContext.js'),
  ])
  let form
  function Example() {
    const [currentForm] = Form.useForm()
    form = currentForm
    const renderRow = (field, index) => {
      const noteField = h(Form.Item, { name: [field.name, 'note'], label: '明细备注', rules: [{ max: 4, message: '备注过长' }] }, h(Input.TextArea))
      return h(Row, {
        key: field.key,
        sequence: index + 1,
        label: `生产明细 ${index + 1}`,
        actions: h('button', { type: 'button' }, '移除'),
        cells: [h(Form.Item, { key: 'quantity', name: [field.name, 'quantity'], label: '数量' }, h(Input))],
        persistentFields: h(Form.Item, { name: [field.name, 'route'], label: '生产路线' }, h(Input)),
      }, noteField)
    }
    const list = h(Form.List, { name: 'items' }, (fields) => h(Groups, {
      fields,
      form,
      table: Table,
      title: '生产明细',
      getGroup: () => ({ key: 'product', label: '同一产品' }),
      tableProps: { label: '生产明细', showSequence: true, columns: [{ label: '数量' }, { actions: true, label: '操作' }] },
    }, renderRow))
    const initialValues = { items: [{ quantity: '12', route: '标准路线', note }, { quantity: '8', route: '标准路线', note: '' }] }
    return h(BusinessPageContext.Provider, { value: { taskBusiness: mobile ? { device: 'mobile' } : null } }, h(Form, { form, initialValues }, list))
  }

  await harness.render(h(Example))
  return { ...harness, form }
}

test('桌面紧凑明细直接显示备注和办理字段，选行保留草稿', async (t) => {
  const harness = await compactForm(t)
  const [first, second] = document.querySelectorAll('.erp-compact-field-table__row')
  const note = first.querySelector('textarea')
  const route = first.querySelector('input[id$="_route"]')
  assert.equal(note.closest('[hidden]'), null)
  assert.equal(route.closest('[hidden]'), null)
  const sequence = first.querySelector('.erp-editable-line-group__sequence')
  assert.equal(sequence.cellIndex, 0)
  assert.equal(sequence.rowSpan, 3)
  await harness.fill(note, '新备注')
  await act(() => second.querySelector('input').focus())
  assert.equal(second.getAttribute('data-line-editor-row-selected'), 'true')
  assert.equal(first.querySelector('textarea'), note)
  let values
  await act(async () => { values = await harness.form.validateFields() })
  assert.deepEqual(values.items[0], { quantity: '12', route: '标准路线', note: '新备注' })
})

test('备注校验失败时保留可见字段和对应行错误数量', async (t) => {
  const harness = await compactForm(t, { note: '这条备注超过限制' })
  const row = document.querySelector('.erp-compact-field-table__row')
  let failure
  await act(async () => { failure = await harness.form.validateFields().catch((error) => error) })
  assert.equal(failure.errorFields[0].errors[0], '备注过长')
  assert.equal(row.querySelector('textarea').closest('[hidden]'), null)
  assert.match(row.querySelector('[role="status"]').textContent, /1 项待修改/u)
})

test('手机任务的紧凑明细直接显示完整资料，不叠加行内折叠', async (t) => {
  await compactForm(t, { mobile: true })
  assert.equal(document.querySelectorAll('.erp-line-editor__details-toggle').length, 0)
  assert.equal(Boolean(document.querySelector('textarea').closest('[hidden]')), false)
  assert.equal(Boolean(document.querySelector('input[id$="_route"]').closest('[hidden]')), false)
})
