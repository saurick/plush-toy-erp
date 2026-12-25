import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'
import { salesOrderLineGroupKey } from '../../utils/sourceDocumentLineGroupKeys.mjs'

test('表格标题装饰后任务摘要仍显示正式字段名称与原记录值', async (t) => {
  const { render } = await createReactTestHarness(t)
  const [{ useBusinessColumnOrder }, { default: BusinessRecordDetails }] = await Promise.all([import('./BusinessListToolbarActions.jsx'), import('./BusinessRecordDetails.jsx')])
  const columns = [{ dataIndex: 'number', title: '单号' }, { dataIndex: 'party', title: '客户', exportTitle: '客户名称' }]
  function TaskSource() {
    const { tableColumns } = useBusinessColumnOrder({ columns, moduleKey: 'sales-orders', adminProfile: { id: 1, is_super_admin: true } })
    return createElement(BusinessRecordDetails, { columns: tableColumns, record: { number: 'SIM-91', party: '模拟客户' }, column: 1 })
  }
  await render(createElement(TaskSource))
  assert.deepEqual([...document.querySelectorAll('.ant-descriptions-item-label')].map((label) => label.textContent), ['单号', '客户名称'])
  assert.match(document.body.textContent, /SIM-91/u)
  assert.match(document.body.textContent, /模拟客户/u)
  assert.doesNotMatch(document.body.textContent, /\[object Object\]/u)
})

test('详情导航只包含正文分区，单区可直接读，状态记录独立打开', async (t) => {
  const { render, act } = await createReactTestHarness(t)
  const { default: BusinessDetailsModal } = await import('./BusinessDetailsModal.jsx')
  const { IncomingCheckItemsDetails } = await import('../quality-inspections/IncomingCheckItems.jsx')
  const props = { open: true, record: { id: 7, number: 'SIM-7' }, columns: [{ title: '单号', dataIndex: 'number' }], onClose() {} }
  async function check({ items, documentType } = {}, expected = []) {
    await render(createElement(
      BusinessDetailsModal,
      { ...props, documentType },
      createElement(IncomingCheckItemsDetails, { items })
    ))
    await act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)))
    const modal = document.querySelector('.erp-business-details-modal')
    assert.equal(modal.querySelector('[role="heading"]').textContent, '单据信息')
    assert.equal(Boolean(modal.querySelector('[aria-label="详情目录"]')), expected.length > 0)
    assert.deepEqual([...modal.querySelectorAll('.erp-directory-item')].map((item) => item.textContent), expected)
    assert.equal(Boolean(modal.querySelector('[data-section-navigation]')), expected.length > 0)
    assert.equal([...modal.querySelectorAll('.ant-modal-footer button')].some((button) => button.textContent === '状态记录'), Boolean(documentType))
  }
  await check()
  await check({ items: [{ name: '外观', result: 'PASS' }] }, ['单据信息', '逐项验收记录'])
  await check({ items: [] })
  await check({ documentType: 'quality_inspection' })
  await check({ items: [{ name: '外观', result: 'PASS' }], documentType: 'quality_inspection' }, ['单据信息', '逐项验收记录'])
  await check()
})

test('detail records distinguish empty, loading, failed and paginated results', async (t) => {
  const { render, flush, act } = await createReactTestHarness(t)
  const [{ default: BusinessDetailsModal }, { default: BusinessFormSection }] = await Promise.all([
    import('./BusinessDetailsModal.jsx'),
    import('./BusinessFormSection.jsx'),
  ])
  const frame = () => act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)))
  const props = { open: true, onClose() {}, columns: [], title: '明细验证', record: { id: 1 } }
  const config = { emptyDescription: '尚无核销明细', title: '核销明细', getItemKey: (item) => item.id, getItemLabel: (item) => `第 ${item.id} 行`, getItemFields: (item) => [{ label: '金额', value: item.amount }] }
  for (const size of [0, 1, 10, 11]) {
    const items = Array.from({ length: size }, (_, index) => ({ id: index + 1, amount: '12.5' }))
    await render(createElement(BusinessDetailsModal, { ...props, lineItems: { ...config, items } }))
    await flush()
    await frame()
    const modal = document.querySelector('.erp-business-details-modal')
    const directory = modal.querySelector('[aria-label="详情目录"]')
    assert.equal(directory?.querySelector('.erp-directory-header')?.textContent, '目录')
    assert.deepEqual([...directory.querySelectorAll('.erp-directory-item')].map((item) => item.textContent), ['单据信息', '核销明细'])
    assert.equal(modal.querySelectorAll('.ant-pagination').length, size === 0 ? 0 : 1)
    assert.equal(modal.textContent.includes('尚无核销明细'), size === 0)
    assert.equal(modal.textContent.includes('共 0 条'), false)
    assert.equal(modal.querySelectorAll('.erp-business-row-item-card').length, Math.min(size, 10))
  }
  await render(createElement(
    BusinessDetailsModal,
    { ...props, lineItems: { ...config, items: [] } },
    createElement(BusinessFormSection, { title: '收付款凭据', layout: 'content' }, '示例附件')
  ))
  await frame()
  assert.deepEqual(
    [...document.querySelectorAll('[aria-label="详情目录"] .erp-directory-item')].map((item) => item.textContent),
    ['单据信息', '核销明细', '收付款凭据']
  )
  let rejectRead
  const load = () => new Promise((_, reject) => { rejectRead = reject })
  await render(createElement(BusinessDetailsModal, { ...props, record: { id: 2 }, lineItems: { ...config, load } }))
  await flush()
  assert.equal(document.querySelector('.erp-business-details-modal').textContent.includes('尚无核销明细'), false, '读取中不能当成空结果')
  await act(async () => rejectRead(new Error('simulated detail failure')))
  await flush()
  const modal = document.querySelector('.erp-business-details-modal')
  assert.equal(modal.querySelectorAll('.ant-alert-error').length, 1)
  assert.equal(modal.textContent.includes('尚无核销明细'), false, '读取失败不能当成空结果')
  assert.match(modal.textContent, /重试/u)
})

test('详情页签跟随账号偏好，返回状态记录后恢复原分区与明细页', async (t) => {
  const { render, act, flush } = await createReactTestHarness(t)
  const [{ default: BusinessDetailsModal }, { ERPThemeContext }, { JsonRpc }] = await Promise.all([
    import('./BusinessDetailsModal.jsx'), import('../../../common/theme/erpThemeContext.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  t.mock.method(JsonRpc.prototype, 'call', async () => ({ data: { events: [], offset: 0, limit: 10, total: 0 } }))
  const record = { id: 7, number: 'SIM-7' }
  const items = Array.from({ length: 11 }, (_, index) => ({ id: index + 1 }))
  const lineItems = { items, title: '采购明细', getItemKey: (row) => row.id, getItemLabel: (row) => `物料 ${row.id}`, getItemFields: () => [] }
  const show = (formDisplay) => render(createElement(ERPThemeContext.Provider, { value: { appearance: { formDisplay } } }, createElement(BusinessDetailsModal, { open: true, record, documentType: 'purchase_order', lineItems, onClose() {} })))
  const modal = () => document.querySelector('.erp-business-details-modal')
  const button = (label) => [...modal().querySelectorAll('button')].find((node) => !node.closest('[hidden]') && node.textContent === label)
  await show('section')
  await flush()
  assert.deepEqual([...modal().querySelectorAll('[role="tab"]')].map((node) => node.textContent), ['单据信息', '采购明细'])
  assert.equal(modal().querySelector('.ant-pagination'), null)
  await act(async () => button('采购明细').click())
  assert.equal(modal().querySelector('[role="tab"][aria-selected="true"]').textContent, '采购明细')
  await act(async () => modal().querySelector('.ant-pagination-item-2').click())
  const line = modal().querySelector('.erp-business-row-item-card')
  assert.match(line.textContent, /物料 11/u)
  const history = button('状态记录')
  await act(async () => history.click())
  assert.equal(Boolean(modal().querySelector('[role="region"][aria-label="状态记录"]')), true)
  await act(async () => button('返回详情').click())
  assert.equal(modal().querySelector('[role="tab"][aria-selected="true"]').textContent, '采购明细')
  assert.equal(modal().querySelector('.erp-business-row-item-card') === line, true)
  assert.equal(document.activeElement === history, true)
  await show('all')
  await flush()
  assert.equal(modal().querySelectorAll('[role="tabpanel"]').length, 0)
  assert.equal(modal().querySelector('[aria-label="详情目录"] [aria-current="location"]')?.textContent, '采购明细')
  assert.equal(modal().querySelector('.erp-business-row-item-card') === line, true)
})

function groupedConfig(items) {
  return {
    items,
    title: '销售明细',
    getItemKey: (item) => item.id,
    getItemGroup: (item) => ({ key: salesOrderLineGroupKey(item), label: item.name || '未关联产品' }),
    getItemFields: (item) => [
      { label: '订单数量', value: item.quantity },
      { label: '单位', value: item.unit },
      { label: '金额', value: item.visibleAmount },
      { label: '备注', value: item.note, fullWidth: true },
    ],
  }
}

test('各详情分组直接显示完整授权字段，保留独立操作和异常提示', async (t) => {
  const { render, flush, act } = await createReactTestHarness(t)
  const { default: BusinessDetailsModal } = await import('./BusinessDetailsModal.jsx')
  let actions = 0
  const items = [
    { id: 1, product_id: 1, name: '相同产品', quantity: '10', unit: '个', note: '第一行' },
    { id: 2, product_id: 1, name: '相同产品', quantity: '20', unit: '套', note: '第二行' },
    { id: 3, product_id: 2, name: '另一个产品', quantity: '0', unit: '个', amount: '999', note: '隐藏行' },
    { id: 4, product_id: 1, name: '相同产品', quantity: '30', unit: '个' },
    { id: 5, name: '同名未关联' }, { id: 6, name: '同名未关联' },
  ]
  await render(createElement(BusinessDetailsModal, {
    open: true,
    onClose() {},
    record: { id: 1 },
    lineItems: groupedConfig(items),
    extraActions: createElement('button', { onClick: () => { actions += 1 } }, '办理本单'),
  }, createElement('p', { role: 'alert' }, '独立异常提示')))
  await flush()
  const groups = [...document.querySelectorAll('.erp-business-detail-group')]
  assert.equal(groups.length, 5)
  const headings = groups.map((group) => group.querySelector('.erp-business-detail-group__heading'))
  assert.ok(headings.every(Boolean))
  assert.equal(groups[0].querySelectorAll('.erp-business-row-item-card').length, 2, '不同单位的来源行保持独立，不合并数量')
  const fields = groups[1].querySelector('.erp-business-row-item-card__content')
  assert.deepEqual([...fields.querySelectorAll('dd')].map((node) => node.textContent), ['0', '个', '-', '隐藏行'])
  assert.equal(groups[1].textContent.includes('999'), false, '未授权金额保持隐藏')
  assert.match(headings[1].textContent, /另一个产品1 条/u)
  const action = [...document.querySelectorAll('.ant-modal-footer button')].find((button) => button.textContent === '办理本单')
  await act(async () => action.click())
  assert.equal(actions, 1)
  assert.equal(groups[1].querySelector('.erp-business-row-item-card__content'), fields)
  assert.ok(groups.every((group) => !group.querySelector('.erp-business-detail-group__items').hidden))
  assert.equal(action.closest('[hidden]') === null, true, '底部办理入口持续可见')
  assert.equal(document.querySelector('[role="alert"]').closest('[hidden]') === null, true, '独立异常提示持续可见')
  assert.equal(document.querySelectorAll('.erp-business-row-item-card').length, 6)
  assert.equal(groups.every((group) => !group.querySelector('.erp-business-detail-group__items').hidden), true)
})

test('明细分页直接显示当前各组，切换记录恢复首屏，短详情使用原结构', async (t) => {
  const { render, flush, act } = await createReactTestHarness(t)
  const { default: BusinessDetailsModal } = await import('./BusinessDetailsModal.jsx')
  const items = Array.from({ length: 12 }, (_, index) => ({ id: index + 1, product_id: index + 1, name: `产品 ${index + 1}` }))
  const props = { open: true, onClose() {}, record: { id: 1 }, lineItems: groupedConfig(items) }
  await render(createElement(BusinessDetailsModal, props))
  await flush()
  const groups = () => [...document.querySelectorAll('.erp-business-detail-group__heading')]
  assert.equal(groups().length, 10)
  await act(async () => document.querySelector('.ant-pagination-next button').click())
  assert.equal(groups().length, 2)
  assert.match(groups()[0].textContent, /产品 11/u)
  await act(async () => document.querySelector('.ant-pagination-prev button').click())
  assert.equal(groups().length, 10)
  await render(createElement(BusinessDetailsModal, { ...props, open: false, record: null }))
  await flush()
  await render(createElement(BusinessDetailsModal, { ...props, record: { id: 2 } }))
  await flush()
  assert.equal(groups().length, 10)
  await render(createElement(BusinessDetailsModal, { ...props, record: { id: 3 }, lineItems: groupedConfig(items.slice(0, 1)) }))
  await flush()
  assert.equal(groups().length, 0)
  assert.equal(document.querySelectorAll('.erp-business-row-item-card').length, 1)
  await render(createElement(BusinessDetailsModal, { ...props, record: { id: 4 }, lineItems: { ...groupedConfig(items), getItemGroup: undefined } }))
  await flush()
  assert.equal(groups().length, 0, '已有紧凑明细保留原结构')
})

test('状态记录按单据与账号隔离，不呈现迟到结果，关闭后停止读取', async (t) => {
  const { render, flush, act } = await createReactTestHarness(t)
  const [{ default: DocumentStatusHistory }, { JsonRpc }] = await Promise.all([
    import('./DocumentStatusHistory.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const calls = []
  t.mock.method(JsonRpc.prototype, 'call', (method, params, { signal }) =>
    new Promise((resolve) => calls.push({ method, params, signal, resolve })))
  const show = (type, id, account) => render(createElement(DocumentStatusHistory, { type, id, profile: { id: account } }))
  const answer = (index, reason) => act(async () => {
    calls[index].resolve({ data: {
      events: [{ event_key: 'cancel', action_label: '取消', from_status: 'active', to_status: 'canceled', reason }],
      total: 1,
      limit: 10,
      offset: 0,
    } })
  })
  await show('sales_order', 7, 1)
  assert.deepEqual(calls[0].params, { document_type: 'sales_order', document_id: 7, offset: 0 })
  await show('purchase_order', 7, 1)
  assert.ok(calls[0].signal.aborted)
  await answer(1, '采购单取消')
  await answer(0, '先前的销售单')
  await flush()
  assert.match(document.body.textContent, /采购单取消/u)
  assert.doesNotMatch(document.body.textContent, /先前的销售单/u)
  await show('purchase_order', 7, 2)
  assert.doesNotMatch(document.body.textContent, /采购单取消/u)
  await show('purchase_order', 0, 2)
  assert.ok(calls[2].signal.aborted)
  assert.equal(calls.length, 3)
})

test('任务记录在手机内按来源授权直接读取状态记录，切换任务不沿用旧单', async (t) => {
  const { render, flush } = await createReactTestHarness(t)
  const [{ default: Trail }, { JsonRpc }] = await Promise.all([
    import('../workflow/WorkflowTaskEventTrail.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const mock = t.mock.method(JsonRpc.prototype, 'call', async () => ({ data: { events: [], total: 0, offset: 0, limit: 10 } }))
  const related = { id: 99, task_name: '补齐报价资料', source_type: 'purchase_order', source_id: 87 }
  const show = (id, documentProfile, scope = 'task') => render(createElement(Trail, {
    task: { id, source_type: 'sales_order', source_id: 18 },
    variant: 'mobile',
    documentProfile,
    records: {
      scope,
      task: { status: 'ready', items: [] },
      flow: { status: 'ready', items: [{ id: 80, task: related, task_id: related.id, event_type: 'created' }] },
      changeScope() {},
    },
  }))
  await show(10, null)
  assert.doesNotMatch(document.body.textContent, /单据状态记录/u)
  assert.equal(mock.mock.calls.length, 0)
  await show(10, { id: 2 }, 'flow')
  assert.match(document.body.textContent, /补齐报价资料/u)
  assert.equal(mock.mock.calls.length, 1)
  assert.match(document.body.textContent, /单据状态记录/u)
  await flush()
  assert.deepEqual(mock.mock.calls[0].arguments[1], { document_type: 'sales_order', document_id: 18, offset: 0 })
  assert.match(document.body.textContent, /暂无可查看的状态记录/u)
  await show(11, { id: 2 })
  assert.equal(mock.mock.calls.length, 2)
  assert.deepEqual(mock.mock.calls[1].arguments[1], { document_type: 'sales_order', document_id: 18, offset: 0 })
  await show(11, null)
  assert.doesNotMatch(document.body.textContent, /单据状态记录|暂无可查看的状态记录/u)
  assert.equal(mock.mock.calls.length, 2)
})

test('十一类单据共用动作、状态与旧记录呈现，同秒保持服务端顺序', async (t) => {
  const { render } = await createReactTestHarness(t)
  const { DocumentStatusTimeline } = await import('./DocumentStatusHistory.jsx')
  const cases = [
    ['sales_order', 'reject', 'submitted', 'canceled', 'warning', 'danger'],
    ['purchase_order', 'short_close', 'approved', 'closed', 'warning', 'closed'],
    ['outsourcing_order', 'close', 'confirmed', 'closed', 'closed', 'closed'],
    ['production_order', 'release', 'DRAFT', 'RELEASED', 'info', 'info'],
    ['purchase_receipt', 'post', 'DRAFT', 'POSTED', 'success', 'success'],
    ['quality_inspection', 'fail', 'SUBMITTED', 'REJECTED', 'danger', 'danger'],
    ['shipment', 'finance_reject', 'PENDING', 'REJECTED', 'warning', 'warning'],
    ['inventory_operation', 'post', 'APPROVED', 'POSTED', 'success', 'success'],
    ['finance_payment', 'reverse', 'POSTED', 'REVERSED', 'danger', 'danger'],
    ['engineering_material_request', 'boss_approve', 'SUBMITTED', 'BOSS_APPROVED', 'success', 'success'],
    ['production_exception_decision', 'reject', 'SUBMITTED', 'REJECTED', 'danger', 'danger'],
  ]
  const legacy = { source: 'business', event_type: 'sales_order', actor_name: '模拟经办人', actor_current: true, created_at: 1792394182, payload: { origin: 'result' } }
  const events = [{ ...legacy, event_key: 'activate', action_label: '订单生效' }, { ...legacy, event_key: 'submit', action_label: '提交' }]
  await render(createElement(DocumentStatusTimeline, { events }))
  const timeline = () => document.querySelector('.erp-status-history__timeline')
  assert.deepEqual([...timeline().querySelectorAll('strong')].map((item) => item.textContent), ['订单生效', '提交'])
  assert.equal(timeline().querySelectorAll('time').length, 2)
  assert.equal(timeline().querySelectorAll('.erp-status-history__note').length, 1)
  assert.match(timeline().textContent, /以上 2 条历史记录未保存变更前后的状态/u)
  assert.doesNotMatch(timeline().textContent, /办理结果|前后状态|→/u)
  for (const [event_type, event_key, from_status, to_status, actionTone, afterTone] of cases) {
    const entry = { ...legacy, event_type, event_key, action_label: '测试动作', payload: { origin: 'transition', from_status, to_status, reason: '核对说明' } }
    await render(createElement(DocumentStatusTimeline, { events: [entry] }))
    assert.equal(timeline().querySelector('.erp-status-action').dataset.businessTone, actionTone, event_type)
    assert.equal(timeline().querySelector('.erp-status-history__change .erp-business-state-text')?.dataset.businessTone, afterTone, event_type)
    assert.ok(timeline().querySelector('.erp-business-event-mark svg'))
    assert.match(timeline().textContent, /→.*核对说明/u)
  }
})
