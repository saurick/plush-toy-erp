import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('单选表格共用行与单选框的选择入口，保留禁用、复制和行内操作', async (t) => {
  const { render, act } = await createReactTestHarness(t)
  const { useBusinessTableRecordOpen } = await import('./BusinessListLayout.jsx')
  const changes = []
  function Rows() {
    const dataSource = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const interaction = useBusinessTableRecordOpen({
      dataSource,
      rowKey: 'id',
      onOpenRecord: () => {},
      rowSelection: {
        type: 'radio',
        onChange: (keys, rows) => changes.push([keys[0], rows[0].id]),
        getCheckboxProps: (record) => ({ disabled: record.id === 3 }),
      },
    })
    return createElement('div', null, ...dataSource.map((row) =>
      createElement(
        'div',
        { key: row.id, id: `row${row.id}`, ...interaction.onRow(row) },
        createElement('span', { id: `cell${row.id}` }, '金额'),
        createElement('button', { id: `button${row.id}` }, '查看')
      )
    ))
  }
  await render(createElement(Rows))
  const click = (id) => act(async () => document.getElementById(id).click())
  await click('cell1')
  await click('cell2')
  await click('button1')
  await click('cell3')
  window.getSelection().selectAllChildren(document.getElementById('cell1'))
  await click('cell1')
  assert.deepEqual(changes, [[1, 1], [2, 2]])
  assert.equal(document.getElementById('row3').title, '双击打开')
})

test('原生双击遇到选择工具栏位移时只打开原记录，并拒绝交互控件、失效或歧义来源', async (t) => {
  const { render, act } = await createReactTestHarness(t)
  const { useBusinessTableRecordOpen } = await import('./BusinessListLayout.jsx')
  let top = 100
  let rows = [{ id: 1, number: '原记录' }]
  const opened = []
  let selected = 0
  let headerClicks = 0
  function Table() {
    const interaction = useBusinessTableRecordOpen({ dataSource: rows, rowKey: 'id', onRow: () => ({ onClick: () => { selected += 1 } }), onOpenRecord: (record) => opened.push(record) })
    return createElement('div', { onClickCapture: interaction.onClickCapture, onDoubleClickCapture: interaction.onDoubleClickCapture }, createElement('button', { id: 'header', onClick: () => { headerClicks += 1 } }, '排序'), createElement('div', { id: 'row', ...interaction.onRow(rows[0]) }, createElement('span', { id: 'cell' }, '原记录'), createElement('button', { id: 'action' }, '行操作')))
  }
  await render(createElement(Table))
  const row = document.getElementById('row')
  row.getBoundingClientRect = () => ({ top })
  row.getClientRects = () => [{ top }]
  const click = async (id, detail, x = 40) => act(async () => document.getElementById(id).dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX: x, clientY: 120 })))
  const arm = async () => { top = 100; await click('cell', 1); top = 139 }
  await arm()
  rows = [{ id: 1, number: '当前版本' }]
  await render(createElement(Table))
  await click('header', 2)
  assert.deepEqual(opened, [rows[0]], '使用相同唯一键的当前记录，不能打开旧快照或误排表头')
  assert.equal(headerClicks, 0)
  assert.equal(selected, 1)
  await act(async () => document.getElementById('cell').dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2, clientX: 40, clientY: 120 })))
  assert.equal(opened.length, 1, '后续原生 dblclick 不能再次打开落点处记录')

  await click('cell', 1)
  await click('header', 2)
  assert.equal(opened.length, 1, '没有位移时不截获原生表头点击')
  assert.equal(headerClicks, 1)
  await arm()
  await click('header', 2, 50)
  assert.equal(opened.length, 1, '用户改变落点后不能打开原记录')
  await click('action', 1)
  top = 178
  await click('header', 2)
  assert.equal(opened.length, 1, '行操作不产生记录打开意图')

  await arm()
  rows = [{ id: 2, number: '其他记录' }]
  await render(createElement(Table))
  await click('header', 2)
  assert.equal(opened.length, 1, '原键已移出结果时不打开其他记录')
  await arm()
  rows = [rows[0], { ...rows[0] }]
  await render(createElement(Table))
  await click('header', 2)
  assert.equal(opened.length, 1, '重复键不能猜测记录')
})

test('整行查阅只标记实际动作，复制、产品图、弹层和文字选择独立处理', async (t) => {
  const { render, container, act } = await createReactTestHarness(t)
  const { default: Table } = await import('../../../common/components/table/AppTable.jsx')
  const { useBusinessTableRecordOpen } = await import('./BusinessListLayout.jsx')
  const { openWorkflowTaskRow } = await import('../../utils/workflowTaskEntry.mjs')
  const dataSource = [{ id: 1 }, { id: 2 }]
  const opens = []
  const columns = [{
    dataIndex: 'id',
    title: '单号',
    render: (id) => createElement('div', null, createElement('button', { 'data-task-entry': true, onClick: () => opens.push(id) }, '单号'), createElement('button', { className: 'copy' }, '复制'), createElement('span', { className: 'erp-business-image-thumbnail' }, '加载中'), createElement('span', { className: 'erp-product-gallery' }, createElement('button', null, '看图')), createElement('span', { className: 'text' }, '可复制文本')),
  }]
  function Rows(props) {
    const { onRow } = useBusinessTableRecordOpen({ dataSource, rowKey: 'id', ...props })
    return createElement(Table, { columns, dataSource, rowKey: 'id', onRow, pagination: false })
  }
  const active = () => [...container.querySelectorAll('tr[data-row-action]')].map((row) => row.dataset.rowKey)
  await render(createElement(Rows))
  assert.deepEqual(active(), [])
  await render(createElement(Rows, {
    rowSelection: { type: 'radio', onChange() {}, getCheckboxProps: ({ id }) => ({ disabled: id === 2 }) },
  }))
  assert.deepEqual(active(), ['1'])
  await render(createElement(Rows, { onOpenRecord() {} }))
  assert.deepEqual(active(), ['1', '2'])
  await render(createElement(Rows, {
    onRow: ({ id }) => id === 1 ? { onClick: (event) => openWorkflowTaskRow(event, () => opens.push(id)) } : {},
  }))
  assert.deepEqual(active(), ['1'])
  const row = container.querySelector('tr[data-row-key="1"]')
  const click = (selector) => act(async () => row.querySelector(selector).click())
  for (const selector of ['.copy', '.erp-product-gallery button', '.erp-business-image-thumbnail']) await click(selector)
  openWorkflowTaskRow({ currentTarget: row, target: document.body }, () => opens.push('portal'))
  document.getSelection().selectAllChildren(row.querySelector('.text'))
  await click('.text')
  document.getSelection().removeAllRanges()
  assert.deepEqual(opens, [])
  await click('.text')
  assert.equal(document.activeElement === row.querySelector('[data-task-entry]'), true)
  await click('[data-task-entry]')
  assert.deepEqual(opens, [1, 1])
})

test('销售订单详情共用表头可见性、明细读权限和按行单位', async (t) => {
  await createReactTestHarness(t)
  const { buildSalesOrderDetailColumns, buildSalesOrderLineItems } = await import('../sales-orders/salesOrderDetails.jsx')
  const { PermissionCode } = await import('../../../common/consts/permissions.generated.mjs')
  const permissions = [PermissionCode.SALES_ORDER_READ, PermissionCode.SALES_ORDER_ITEM_READ]
  const profile = {
    permissions,
    effective_session: {
      actions: [PermissionCode.SALES_ORDER_READ],
      field_policies: { 'sales_orders.default': { source_no: { visible: false } } },
    },
  }
  const keys = buildSalesOrderDetailColumns(profile).map((column) => column.dataIndex)
  assert.equal(keys.includes('order_no'), true)
  assert.equal(keys.includes('customer_order_no'), false)
  assert.equal(buildSalesOrderLineItems(profile) === null, true)
  profile.effective_session.actions = permissions
  const units = [{ value: 7, label: '只' }, { value: 8, label: '套' }]
  const page = buildSalesOrderLineItems(profile, units)
  const summary = buildSalesOrderLineItems(profile)
  const item = { unit_id: 8, line_no: 5, requested_product_name: '模拟玩具' }
  assert.equal(page.getItemFields(item).find(({ label }) => label === '单位').value, '套')
  assert.equal(summary.getItemFields({ ...item, unitLabel: '套' }).find(({ label }) => label === '单位').value, '套')
  assert.deepEqual(page.getItemGroup(item), summary.getItemGroup(item))
  assert.equal(summary.getItemLabel(item, { index: 0 }), '明细 5')
})
