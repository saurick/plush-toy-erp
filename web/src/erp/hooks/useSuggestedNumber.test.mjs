import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { businessFormHarness } from '../../../scripts/test/businessFormHarness.mjs'

test('新建回填建议号时保留空校验元数据，迟到的响应不能覆盖手填或已关闭表单', async (t) => {
  const requests = []
  const ui = await businessFormHarness(t, {
    rpc(method, params) {
      assert.equal(method, 'suggest_business_number')
      const pending = Promise.withResolvers()
      requests.push({ kind: params.kind, resolve: pending.resolve })
      return pending.promise
    },
  })
  const { Form, Input } = await import('antd')
  const { default: useSuggestedNumber } = await import('./useSuggestedNumber.js')
  const errors = []
  t.mock.method(console, 'error', (...args) => errors.push(args.join(' ')))
  let form
  function Editor({ kind, field, open }) {
    [form] = Form.useForm()
    useSuggestedNumber(form, open, kind, field)
    return h(Form, { form }, h(Form.Item, { name: field, label: '编号' }, h(Input)))
  }
  async function create(kind, field) {
    await ui.render(h(Editor, { kind, field, open: false }))
    await act(() => form.resetFields())
    const count = requests.length
    await ui.render(h(Editor, { kind, field, open: true }))
    assert.equal(requests.length, count + 1)
    assert.equal(requests.at(-1).kind, kind)
    return (number) => act(async () => requests[count].resolve({ data: { suggested_no: number } }))
  }
  for (const [kind, field] of [['products', 'code'], ['suppliers', 'code'], ['purchase_orders', 'purchase_order_no']]) {
    const reply = await create(kind, field)
    await reply('DEMO-23')
    assert.equal(ui.field('编号').value, 'DEMO-23')
    assert.equal(form.isFieldTouched(field), false)
  }
  const late = await create('products', 'code')
  await ui.fill('编号', 'MANUAL')
  await late('DEMO-24')
  assert.equal(form.getFieldValue('code'), 'MANUAL')
  const cancelled = await create('suppliers', 'code')
  await ui.render(h(Editor, { kind: 'suppliers', field: 'code', open: false }))
  await cancelled('DEMO-25')
  assert.ok(!form.getFieldValue('code'))
  assert.doesNotMatch(errors.join('\n'), /circular references/iu)
})
