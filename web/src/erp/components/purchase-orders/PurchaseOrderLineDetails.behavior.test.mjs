import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'

async function editor(t, { mobile = false, readOnly = false } = {}) {
  const ui = await businessFormHarness(t)
  const [{ Form, Input }, { default: Groups }, { BusinessLineItemRow: Row }, { default: Fields }, { default: Summary }, { BusinessPageContext }] = await Promise.all([
    import('antd'), import('../business-list/BusinessGroupedLineItems.jsx'), import('../business-list/BusinessLineItemsTable.jsx'),
    import('./PurchaseMaterialSnapshotFields.jsx'), import('./PurchaseOrderLineSummary.jsx'), import('../../hooks/useBusinessPageContext.js'),
  ])
  const materials = [{ id: 1, name: '短毛绒', code: 'M-1', color: '米白' }, { id: 2, name: '里布', code: 'M-2', color: '白色' }]
  let form
  function Example() {
    [form] = Form.useForm()
    return h(BusinessPageContext.Provider, { value: { taskBusiness: { device: mobile ? 'mobile' : 'desktop' } } }, h(Form, { form, disabled: readOnly, initialValues: { items: materials.map((material) => ({ material_id: material.id, purchased_quantity: '12', material_name_snapshot: material.name, material_code_snapshot: material.code, color_snapshot: material.color, note: '已核对' })) } }, h(Form.List, { name: 'items' }, (fields) => h(Groups, {
          form,
fields,
          getGroup: (item) => ({ key: item.material_id, label: `材料 ${item.material_id}` }),
          tableProps: { columns: [{ label: '材料', width: 200 }, { label: '采购数量', width: 120 }], label: '采购明细' },
        }, (field, index) => h(Row, {
          index,
          detailsLabel: `第 ${index + 1} 条 · 下单资料与来源`,
          detailsIdentity: h(Summary, { form, fieldName: field.name, materials, identityOnly: true }),
          hiddenFields: h(Form.Item, { name: [field.name, 'material_id'], hidden: true }, h(Input)),
          cells: [h(Summary, { key: 'summary', form, fieldName: field.name, materials }), h(Form.Item, { key: 'quantity', name: [field.name, 'purchased_quantity'], label: `数量 ${index + 1}` }, h(Input))],
        }, h(Fields, { fieldName: field.name, disabled: readOnly }), h(Form.Item, { name: [field.name, 'note'], label: `备注 ${index + 1}`, rules: [{ required: true, message: '请核对本条备注' }] }, h(Input)))))))
  }
  await ui.render(h(Example))
  return { ui, form, materials, row: (index) => document.querySelectorAll('.erp-editable-line-group')[index] }
}

test('采购主行与下单资料直接可见，校验保留快照和输入', async (t) => {
  const { ui, form, row } = await editor(t)
  assert.equal(row(0).hidden, false)
  assert.equal(row(1).hidden, false)
  const first = row(0)
  const detail = first.querySelector('.erp-line-item-table__details-row')
  const input = first.querySelector('[id$="material_name_snapshot"]')
  assert.equal(detail.hidden, false)
  assert.equal(first.querySelector('button[aria-expanded]'), null)
  await ui.fill(input, '本单专用面料名称')
  assert.match(first.querySelector('.erp-purchase-line-summary').textContent, /下单：本单专用面料名称/u)
  assert.equal(first.querySelector('.erp-line-item-table__index').rowSpan, 2)
  assert.equal(first.querySelector('[id$="material_name_snapshot"]'), input)
  let saved
  await act(async () => { saved = await form.validateFields() })
  assert.equal(saved.items[0].material_name_snapshot, '本单专用面料名称')
  assert.equal(saved.items[0].material_code_snapshot, 'M-1')
  assert.equal(saved.items[0].note, '已核对')
  assert.equal(detail.hidden, false)
  assert.equal(first.querySelector('[id$="material_name_snapshot"]') === input, true)
})

test('资料校验定位前已显示对应分组与字段', async (t) => {
  const { ui, form, row } = await editor(t)
  const second = row(1)
  const note = ui.field('备注 2')
  await act(() => form.setFieldValue(['items', 1, 'note'], ''))
  await ui.click(ui.button('分组显示'))
  assert.equal(second.hidden, false)
  assert.equal(second.querySelector('.erp-line-item-table__details-row').hidden, false)
  let errors
  await act(async () => { try { await form.validateFields() } catch (error) { errors = error.errorFields } })
  assert.deepEqual(errors.map((field) => field.name), [['items', 1, 'note']])
  await ui.flush()
  assert.equal(second.querySelector('input[id$="note"]'), note)
  assert.match(second.textContent, /1 项待修改/u)
  await ui.fill(note, '已补齐核对意见')
  let saved
  await act(async () => { saved = await form.validateFields() })
  assert.equal(saved.items[1].note, '已补齐核对意见')
  assert.equal(second.querySelector('.erp-line-item-table__details-row').hidden, false)
})

test('手机提供完整字段标签，保留只读字段与原有材料分组', async (t) => {
  const { row } = await editor(t, { mobile: true, readOnly: true })
  assert.equal(document.querySelectorAll('.erp-task-line-card').length, 2)
  assert.equal(row(0).querySelectorAll('.erp-line-item-table__details-row').length, 0)
  assert.equal(row(0).querySelector('[id$="material_name_snapshot"]').disabled, true)
  assert.equal(row(0).querySelectorAll('button[aria-controls]').length, 0)
})

test('只读状态直接显示下单资料并禁用编辑字段', async (t) => {
  const { row } = await editor(t, { readOnly: true })
  const second = row(1)
  assert.equal(second.querySelector('.erp-line-item-table__details-row').hidden, false)
  assert.equal(second.querySelector('[id$="material_name_snapshot"]').disabled, true)
})

test('插入和移除前面的明细后，摘要按当前字段位置读取，不串用相邻行颜色', async (t) => {
  const ui = await businessFormHarness(t)
  const [{ Form }, { default: Summary }] = await Promise.all([import('antd'), import('./PurchaseOrderLineSummary.jsx')])
  let form
  let operations
  function Example() {
    [form] = Form.useForm()
    return h(Form, { form, initialValues: { items: [{ color_snapshot: '米白' }, {}] } }, h(Form.List, { name: 'items' }, (fields, actions) => {
      operations = actions
      return fields.map((field) => h('div', { key: field.key, 'data-summary-line': true }, h(Summary, { form, fieldName: field.name, materials: [] })))
    }))
  }
  await ui.render(h(Example))
  const textAt = (index) => document.querySelectorAll('[data-summary-line]')[index].textContent
  await act(() => operations.add({ color_snapshot: '米白' }, 1))
  assert.equal(textAt(0), '颜色：米白')
  assert.equal(textAt(1), '颜色：米白')
  assert.equal(textAt(2), '', '后移的空白行不显示相邻材料颜色')
  await act(() => operations.remove(0))
  assert.equal(textAt(0), '颜色：米白')
  assert.equal(textAt(1), '', '前移后仍对应空白行')
})
