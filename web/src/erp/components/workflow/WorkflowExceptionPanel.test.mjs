import { act, createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader, installTestDOM } from '../../../../scripts/test/reactRuntime.mjs'

test('exception cards keep current work visible and show related task records without deriving closure', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Panel }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('./WorkflowExceptionPanel.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  const tasks = ['ready', 'blocked', 'ready', 'done'].map((task_status_key, index) => ({
    id: index + 1,
    task_name: `处理事项 ${index + 1}`,
    task_status_key,
    owner_role_key: 'quality',
    discovery: { assignee_name: task_status_key === 'done' ? '' : '品质负责人', path: '订单履约 / 手工 / 检验' },
  }))
  const items = [
    { key: 'quality:1', number: 'EX-1', state: 'open', tasks, task_ids: tasks.map(({ id }) => id), orders: [] },
    { key: 'quality:2', number: 'EX-2', state: 'executing', tasks: [tasks[3]], task_ids: [4], orders: [] },
    { key: 'quality:3', number: 'EX-3', state: 'closed', tasks: [], task_ids: [], orders: [] },
    { key: 'quality:4', number: 'EX-4', state: 'executing', tasks: tasks.slice(0, 3), task_ids: [1, 2, 3, 4, 5], orders: [] },
    { key: 'quality:5', number: 'EX-5', state: 'open', tasks: [tasks[0]], task_ids: [1], orders: [] },
  ]
  JsonRpc.prototype.call = async (method) => {
    assert.equal(method, 'list_exceptions')
    return { data: { items: items.map((item) => ({ ...item, quality_photo_sources: [] })), total: 5, view_total: 5, pending_tasks: 3, affected_orders: 0, open: 4, closed: 1, pending_plan: 2, executing: 2, tasks: [], orders: [] } }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => { await act(async () => root.unmount()); container.remove(); JsonRpc.prototype.call = original; dom.restore() })
  await act(async () => root.render(createElement(Panel, { compact: true, profile: { id: 1 }, onOpenTask() {} })))
  assert.deepEqual([...container.querySelectorAll('.erp-filter-chip__count')].map((node) => node.textContent), ['5', '4', '2', '2', '1'])
  assert.equal(container.querySelector('[aria-label="异常关联入口"]'), null)
  assert.doesNotMatch(container.textContent, /关联待办|关联订单/u)
  const cards = [...container.querySelectorAll('.workflow-exceptions__item')]
  assert.equal(cards[0].classList.contains('erp-business-card--mobile'), false, '桌面抽屉不会因使用紧凑工具栏而切换为手机尺寸')
  assert.equal(container.querySelectorAll('details, summary').length, 0)
  assert.equal(cards[0].querySelectorAll('.workflow-exceptions__pending button').length, 3)
  assert.match(cards[0].querySelector('.workflow-exceptions__pending').textContent, /品质负责人.*阻塞/su)
  assert.equal(cards[0].querySelectorAll('.workflow-exceptions__tasks button').length, 1)
  assert.equal(cards[1].querySelector('.workflow-exceptions__pending'), null)
  assert.doesNotMatch(cards[1].querySelector('.workflow-exceptions__tasks').textContent, /岗位待领取/u)
  assert.match(cards[1].querySelector('.ant-tag').textContent, /执行与复检中/u)
  assert.equal(cards[2].querySelector('.workflow-exceptions__tasks'), null)
  assert.match(cards[3].querySelector('.workflow-exceptions__tasks').textContent, /当前列出前 3 项/u)
  assert.equal(cards[4].querySelector('.workflow-exceptions__tasks'), null)
  assert.equal(cards[4].querySelectorAll('button').length, 1)
})

test('exception rows retain order and task context without extra views and cancel task reads after access changes', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Panel }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('./WorkflowExceptionPanel.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  const task = { id: 12, task_name: '核对裁片异常', task_status_key: 'ready', owner_role_key: 'sales', discovery: { path: '订单履约 / 裁片 / 异常处置', assignee_name: '业务员' } }
  const calls = []
  let finishTask
  JsonRpc.prototype.call = async (method, params, options) => {
    calls.push({ method, params, options })
    if (method === 'get_task_board') throw new Error('no people fixture')
    if (method === 'get_task') return new Promise((resolve) => { finishTask = resolve })
    assert.equal(method, 'list_exceptions')
    const totals = { open: 40, closed: 5, pending_plan: 27, executing: 13 }
    const total = totals[params.state] ?? 45
    const item = {
      key: 'quality:2',
      number: 'EX-002',
      state: params.state === 'executing' ? 'executing' : 'open',
      reason: '裁片尺寸不符',
      orders: [{ id: 2, number: 'SO-002' }],
      tasks: [task],
      task_ids: [task.id],
      quality_photo_sources: [],
    }
    return { data: { items: [item], total, ...totals, pending_tasks: 32, affected_orders: 3, view_total: total, tasks: [], orders: [] } }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let opened = false
  const render = (id) => act(async () => root.render(createElement(Panel, { profile: { id }, initialQuery: { page: 2, keyword: '裁片', state: 'open' }, onOpenTask: () => { opened = true } })))
  const click = async (text) => act(async () => [...container.querySelectorAll('button, .ant-segmented-item')].find((button) => button.textContent.includes(text)).click())
  t.after(async () => { await act(async () => root.unmount()); container.remove(); JsonRpc.prototype.call = original; dom.restore() })
  await render(1)
  const statusGroup = container.querySelector('.erp-business-operation-panel__command')
  assert.ok(statusGroup.querySelector('[aria-label="异常处理状态"]'))
  assert.ok(statusGroup.querySelector('[aria-label="处置阶段"]'))
  assert.equal(container.querySelectorAll('.erp-percentage-stack').length, 1)
  assert.ok(statusGroup.querySelector('.erp-percentage-stack'))
  assert.equal(container.querySelector('.erp-percentage-stack__values'), null)
  const counts = () => [...statusGroup.querySelectorAll('.erp-filter-chip__count')].map((node) => node.textContent)
  assert.deepEqual([...statusGroup.querySelectorAll('.erp-filter-chip__label')].map((node) => node.textContent),
    ['全部异常', '未处理完', '待定方案', '执行与复检中', '已处理完'])
  assert.deepEqual(counts(), ['45', '40', '27 · 60%', '13 · 28.88%', '5 · 11.11%'], '汇总与阶段按同一查询范围统计')
  assert.equal(statusGroup.querySelector('[aria-pressed="true"] .erp-filter-chip__label').textContent, '未处理完')
  assert.equal(container.querySelector('[aria-label="异常关联入口"]'), null)
  assert.doesNotMatch(container.textContent, /关联待办|关联订单/u)
  const row = container.querySelector('tr[data-row-key="quality:2"]')
  assert.match(row.textContent, /SO-002.*核对裁片异常.*业务员/u)
  const initial = calls.findLast((call) => call.method === 'list_exceptions')
  assert.equal(initial.params.offset, 20)
  assert.equal(initial.params.keyword, '裁片')
  await click('EX-002')
  const detail = container.querySelector('.workflow-exceptions__record')
  assert.match(detail.textContent, /SO-002.*核对裁片异常.*业务员/u)
  assert.equal(calls.findLast((call) => call.method === 'list_exceptions') === initial, true)
  await click('待定方案')
  assert.equal(calls.at(-1).params.state, 'pending_plan')
  assert.equal(calls.at(-1).params.offset, 0)
  assert.equal(calls.at(-1).params.keyword, '裁片')
  await click('待定方案')
  assert.equal(calls.at(-1).params.state, undefined)
  assert.equal(container.querySelector('[aria-label="异常处理状态"] [aria-pressed="true"] .erp-filter-chip__label').textContent, '全部异常')
  await click('执行与复检中')
  assert.equal(calls.findLast((call) => call.method === 'list_exceptions').params.state, 'executing')
  assert.equal(calls.findLast((call) => call.method === 'list_exceptions').params.offset, 0)
  assert.equal(container.querySelector('.workflow-exceptions__record'), null)
  await click('EX-002')
  assert.ok(calls.filter((call) => call.method === 'list_exceptions').every(({ params }) => !('view' in params)))
  await click('关联任务')
  await click('核对裁片异常')
  const pending = calls.findLast((call) => call.method === 'get_task')
  await render(2)
  assert.equal(pending.options.signal.aborted, true)
  await act(async () => finishTask({ data: { task } }))
  assert.equal(opened, false)
})

test('exception refresh and continuous loading preserve results on failure and discard stale queries', async (t) => {
  const dom = installTestDOM()
  registerJSXTestLoader()
  const [{ createRoot }, { default: Panel }, { JsonRpc }] = await Promise.all([
    import('react-dom/client'), import('./WorkflowExceptionPanel.jsx'), import('../../../common/utils/jsonRpc.js'),
  ])
  const original = JsonRpc.prototype.call
  const calls = []
  const items = Array.from({ length: 45 }, (_, index) => ({
    key: `quality:${index + 1}`, number: `EX-${index + 1}`, state: 'open', orders: [], tasks: [], task_ids: [], quality_photo_sources: [], reason: '待复检',
  }))
  const data = (params) => ({
    items: params.state === 'closed' ? [] : items.slice(params.offset, params.offset + params.limit),
    tasks: [],
orders: [],
total: params.state === 'closed' ? 0 : 45,
view_total: params.state === 'closed' ? 0 : 45,
    open: 45,
    pending_plan: 45,
    executing: 0,
closed: 0,
pending_tasks: 0,
affected_orders: 0,
  })
  let mode = 'pending'
  let finish
  JsonRpc.prototype.call = async (method, params, options) => {
    assert.equal(method, 'list_exceptions')
    calls.push({ params, options })
    if (mode === 'failure') throw new Error('unavailable')
    if (mode === 'pending') return new Promise((resolve) => { finish = () => resolve({ data: data(params) }) })
    return { data: data(params) }
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let refresh
  t.after(async () => { await act(async () => root.unmount()); container.remove(); JsonRpc.prototype.call = original; dom.restore() })
  await act(async () => root.render(createElement(Panel, {
    compact: true,
    mobile: true,
    profile: { id: 1 },
    renderRefreshControl: ({ onRefresh }) => { refresh = onRefresh; return null },
  })))
  const count = () => container.querySelectorAll('.workflow-exceptions__item').length
  const counts = () => [...container.querySelectorAll('.erp-filter-chip__count')].map((node) => node.textContent)
  assert.deepEqual(counts(), ['—', '—', '—', '—', '—'], '尚未读回的统计不是零项')
  await act(async () => finish())
  assert.ok(container.querySelector('.workflow-exceptions__item.erp-business-card--mobile'))
  mode = 'success'
  assert.deepEqual(counts(), ['45', '45', '45', '0', '0'])
  assert.equal(count(), 20)
  assert.equal(container.querySelectorAll('.ant-pagination').length, 0)
  mode = 'pending'
  let pending
  await act(async () => { pending = refresh({ append: true }) })
  const callCount = calls.length
  await act(async () => refresh({ append: true }))
  assert.equal(calls.length, callCount, '重复触底不重复请求')
  await act(async () => { finish(); await pending })
  assert.equal(count(), 40)
  mode = 'failure'
  await act(async () => refresh({ append: true }))
  assert.equal(count(), 40)
  assert.match(container.textContent, /已加载记录仍保留/u)
  await act(async () => refresh())
  assert.equal(count(), 40)
  assert.match(container.textContent, /已保留上次结果/u)
  assert.deepEqual(counts(), ['45', '45', '45', '0', '0'], '同一条件刷新失败保留上次统计')
  mode = 'success'
  calls.length = 0
  await act(async () => refresh())
  assert.deepEqual(calls.map(({ params }) => params.offset), [0, 20], '刷新重读已加载范围')
  assert.equal(count(), 40)
  assert.doesNotMatch(container.textContent, /已保留上次结果/u)
  await act(async () => refresh({ append: true }))
  assert.equal(count(), 45)
  assert.match(container.textContent, /已显示 45 \/ 共 45 条/u)
  assert.match(container.textContent, /已全部显示/u)
  mode = 'pending'
  await act(async () => { pending = refresh() })
  const stale = calls.at(-1)
  const finishStale = finish
  mode = 'success'
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.querySelector('.erp-filter-chip__label')?.textContent === '已处理完').click())
  assert.equal(stale.options.signal.aborted, true)
  assert.equal(count(), 0)
  assert.match(container.textContent, /当前条件下没有可跟踪的异常/u)
  await act(async () => { finishStale(); await pending })
  assert.equal(count(), 0, '过期刷新不能把旧异常带回新筛选')
  assert.deepEqual(counts(), ['45', '45', '45', '0', '0'], '选中零项状态仍保留其他状态数量')
  mode = 'failure'
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.querySelector('.erp-filter-chip__label')?.textContent === '全部异常').click())
  assert.deepEqual(counts(), ['—', '—', '—', '—', '—'], '新查询读取失败不能沿用其他条件的统计或显示零项')
})
