import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('隐藏与恢复表格不重复执行单元格渲染，最新响应仍更新内容', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ BusinessDataTable }, { OverlayScopeContext }] = await Promise.all([
    import('./BusinessListLayout.jsx'),
    import('../../../common/components/overlay/OverlayScopeContext.mjs'),
  ])
  let renders = 0
  const columns = [{ title: '名称', dataIndex: 'name', render: (value) => { renders += 1; return value } }]
  const rows = [{ id: 1, name: '原有名称' }]
  const render = (visible, dataSource = rows) => ui.render(h(OverlayScopeContext.Provider, { value: { visible } }, h(BusinessDataTable, { columns, dataSource, rowKey: 'id', pagination: false })))
  await render(true)
  await ui.act(async () => new Promise(requestAnimationFrame))
  await ui.flush()
  const initial = renders
  assert.ok(initial > 0)
  await render(false)
  await render(true)
  await ui.act(async () => new Promise(requestAnimationFrame))
  assert.equal(renders, initial, '仅可见性变化不重新渲染记录')
  await render(true, [{ id: 1, name: '更新后的名称' }])
  assert.ok(renders > initial)
  assert.match(ui.container.textContent, /更新后的名称/u)
  assert.doesNotMatch(ui.container.textContent, /原有名称/u)
})

test('业务主表拒绝独立操作列，允许审计动作、操作人和真实数据下钻', async (t) => {
  await createReactTestHarness(t)
  const { normalizeBusinessTableColumns } = await import('./BusinessListLayout.jsx')
  const forbidden = /业务主表不能单设操作列/u
  for (const column of [
    { key: 'actions', title: '其他' },
    { dataIndex: 'rowAction', title: '去向' },
    { key: 'operation', title: '执行' },
    { key: 'action', title: '处理' },
    { key: 'action', title: '其他' },
    { title: '办理入口' },
    { title: '下一步' },
    { title: '岗位与下一步' },
    { title: '记录操作' },
    { title: h('span', null, '操', h('strong', null, ' 作 ')) },
    { title: '单据', children: [{ title: '操作', fixed: 'right' }] },
  ]) assert.throws(() => normalizeBusinessTableColumns([column]), forbidden)
  const [dynamic] = normalizeBusinessTableColumns([{ title: () => h('span', null, '操作') }])
  assert.throws(() => dynamic.title({}), forbidden)
  const columns = [
    { key: 'action', title: '动作' },
    { title: '办理状态' },
    { title: '岗位与办理人' },
    { title: '操作人', dataIndex: 'actor' },
    { title: '操作来源', dataIndex: 'source' },
    { title: '单号', dataIndex: 'number', render: (no) => h('a', { href: '#details' }, no) },
  ]
  assert.equal(normalizeBusinessTableColumns(columns).length, columns.length)
})

test('来源单号是受控身份查阅，复制按钮独立声明用途', async (t) => {
  const ui = await createReactTestHarness(t)
  const { MemoryRouter } = await import('react-router-dom')
  const { BusinessSourceDocument } = await import('../help/BusinessContextHelp.jsx')
  const { BusinessCopyField } = await import('./BusinessCopyButton.jsx')
  await ui.render(h(MemoryRouter, null, h(BusinessCopyField, { label: '采购单号', value: 'PO-1' }, h(BusinessSourceDocument, { number: 'PO-1', to: '/erp/purchase/accessories?purchase_order_id=1' }))))
  assert.equal(ui.container.querySelector('a')?.dataset.businessCellInteraction, 'identity')
  assert.equal(ui.container.querySelector('button')?.dataset.businessCellInteraction, 'copy')
})
