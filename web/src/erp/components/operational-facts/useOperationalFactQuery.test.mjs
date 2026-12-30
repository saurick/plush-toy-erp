import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import {
  installTestDOM,
  registerJSXTestLoader,
} from '../../../../scripts/test/reactRuntime.mjs'

registerJSXTestLoader()

const { useOperationalFactQuery } =
  await import('./useOperationalFactQuery.mjs')
const enabledViews = ['production', 'outsourcing']
const adminProfile = {}

test('业务记录页签沿用 URL 真源，深链、切换与历史恢复不回跳', async () => {
  const dom = installTestDOM()
  const root = createRoot(document.createElement('div'))
  const renders = []
  let controls
  function Probe() {
    const query = useOperationalFactQuery({
      initialActiveKey: 'production',
      enabledViews,
      adminProfile,
    })
    const location = useLocation()
    controls = { ...query, navigate: useNavigate(), search: location.search }
    renders.push(query.currentActiveKey)
    return null
  }
  try {
    await act(() =>
      root.render(
        h(
          MemoryRouter,
          {
            initialEntries: [
              '/records?view=outsourcing&source_type=PURCHASE_ORDER&source_id=17',
            ],
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          h(Probe)
        )
      )
    )
    assert(
      renders.every((view) => view === 'outsourcing'),
      '首次渲染直接显示深链页签'
    )
    renders.length = 0
    await act(() => controls.setActiveKey('production'))
    const firstTarget = renders.indexOf('production')
    assert(firstTarget >= 0)
    assert(renders.slice(firstTarget).every((view) => view === 'production'))
    assert.equal(new URLSearchParams(controls.search).get('view'), 'production')
    assert.equal(new URLSearchParams(controls.search).get('source_id'), '17')

    await act(() => controls.navigate(-1))
    assert.equal(controls.currentActiveKey, 'outsourcing')
    await act(() => controls.navigate(1))
    assert.equal(controls.currentActiveKey, 'production')
    await act(() => controls.setActiveKey('finance'))
    assert.equal(controls.currentActiveKey, 'production', '不能进入未启用视图')
    await act(() => controls.navigate('/records?view=finance'))
    assert.equal(
      controls.currentActiveKey,
      'production',
      '无效深链使用当前启用的默认视图'
    )
    await act(() => controls.navigate('/records?view=__proto__'))
    assert.equal(controls.currentActiveKey, 'production')
    await act(() => controls.setActiveKey('constructor'))
    assert.equal(controls.currentActiveKey, 'production')
  } finally {
    await act(() => root.unmount())
    dom.restore()
  }
})

test('查询失败保持原页码与总数，重试成功后切换快照，拒绝访问清空结果', async () => {
  const dom = installTestDOM()
  const root = createRoot(document.createElement('div'))
  const { useBusinessQuerySnapshot } = await import('../business-list/OrderQueryFeedback.jsx')
  let query
  function Probe({ page, loading }) {
    query = useBusinessQuerySnapshot(adminProfile, 'products', { keyword: String(page) }, { current: page, pageSize: 20 }, loading)
    return null
  }
  try {
    await act(() => root.render(h(Probe, { page: 1 })))
    await act(() => query.commit({ records: [{ id: 2 }], total: 39 }))
    assert.equal(query.blocked, false)
    await act(() => root.render(h(Probe, { page: 2, loading: true })))
    assert.equal(query.blocked, true)
    await act(() => {
      query.fail({ isNetworkError: true }, '读取产品')
      root.render(h(Probe, { page: 2 }))
    })
    assert.equal(query.blocked, true)
    assert.equal(query.queryFailure.changed, true)
    assert.equal(query.displayedPagination.current, 1)
    assert.equal(query.total, 39)
    assert.equal(query.records[0].id, 2)
    await act(() => query.commit({ records: [{ id: 4 }], total: 26 }))
    assert.equal(query.blocked, false)
    assert.equal(query.displayedPagination.current, 2)
    assert.equal(query.records[0].id, 4)
    await act(() => query.fail({ httpStatus: 403 }, '读取产品'))
    assert.equal(query.blocked, true)
    assert.equal(query.total, 0)
    assert.equal(query.records.length, 0)
  } finally {
    await act(() => root.unmount())
    dom.restore()
  }
})

test('动作预检在换行、清选、升版和卸载后失效，旧请求不能解除新锁', async () => {
  const dom = installTestDOM()
  const root = createRoot(document.createElement('div'))
  const { default: usePrecheck } = await import('../../hooks/useSelectionPrecheck.js')
  let controls
  function Probe({ row }) {
    controls = usePrecheck(row, 'demo', false)
    return null
  }
  const render = (row) => act(() => root.render(h(Probe, { row })))
  const target = { id: 4, version: 1 }
  let old
  let latest
  try {
    await render(target)
    await act(() => { old = controls.begin() })
    await render({ id: 5, version: 1 })
    await render(target)
    await act(() => { latest = controls.begin() })
    await act(() => old.finish())
    assert.equal(old.accepts(target), false)
    assert.equal(controls.checking, true)
    assert.equal(latest.accepts(target), true)
    assert.equal(latest.accepts({ ...target, version: 2 }), false)
    await render({ ...target, version: 2 })
    assert.equal(latest.current(), false)
    await act(() => { latest = controls.begin() })
    await render(null)
    assert.equal(latest.current(), false)
    await render(target)
    await act(() => { latest = controls.begin() })
  } finally {
    await act(() => root.unmount())
    dom.restore()
  }
  assert.equal(latest.current(), false)
})

test('写入 A 等待时切换查询，成功回执仍标原单且只刷新最新列表 B', async (t) => {
  const dom = installTestDOM()
  const root = createRoot(document.createElement('div'))
  const { useOperationalFactMutations } = await import('./useOperationalFactMutations.mjs')
  const { message } = await import('../../../common/utils/antdApp.js')
  const notices = []
  t.mock.method(message, 'success', (text) => notices.push(text))
  const pending = Promise.withResolvers()
  const refreshed = []
  const row = { id: 2, version: 1, fact_no: 'FA-02', fact_type: 'RECEIVABLE', status: 'DRAFT' }
  const config = { post: () => pending.promise }
  let controls
  function Probe({ keyword }) {
    controls = useOperationalFactMutations({
      adminProfile,
currentActiveKey: 'finance',
activeSelectedRow: row,
activeConfig: config,
      loadRows: async (key) => { refreshed.push([key, keyword]); return [] },
    })
    return null
  }
  const show = (keyword) => act(() => root.render(h(MemoryRouter, {
    future: { v7_startTransition: true, v7_relativeSplatPath: true },
  }, h(Probe, { keyword }))))
  try {
    await show('A')
    let result
    await act(() => { result = controls.runRowAction(config, row, 'post', '确认') })
    await show('B')
    await act(async () => {
      pending.resolve({ ...row, version: 2, status: 'POSTED' })
      assert.equal(await result, true)
    })
    assert.deepEqual(refreshed, [['finance', 'B']])
    assert.match(notices[0], /FA-02/u)
  } finally {
    await act(() => root.unmount())
    dom.restore()
  }
})

test('精确账款列表与导出共用点读，退出定位后才导出筛选全集', async (t) => {
  const { businessFormHarness } = await import('../../../../scripts/test/businessFormHarness.mjs')
  const target = { id: 1, fact_no: 'AR-1', source_type: 'SHIPMENT', source_id: 6, fact_type: 'RECEIVABLE' }
  const sibling = { ...target, id: 10, fact_no: 'AR-10' }
  const calls = []
  const ui = await businessFormHarness(t, { rpc(method, params) {
    calls.push(method)
    if (method === 'get_finance_fact') return { data: { finance_fact: target } }
    assert.equal(method, 'list_finance_facts')
    return { data: { finance_facts: [target, sibling], total: 2, limit: params.limit, offset: 0 } }
  } })
  const views = ['finance']
  const overrides = { finance: { listParams: { fact_type: 'RECEIVABLE' } } }
  let query
  let navigate
  function Probe() {
    navigate = useNavigate()
    query = useOperationalFactQuery({ enabledViews: views, initialActiveKey: 'finance', viewOverrides: overrides, adminProfile })
    return null
  }
  await ui.render(h(MemoryRouter, {
    initialEntries: ['/erp/finance/receivables?fact_id=1&source_type=SHIPMENT&source_id=6'],
    future: { v7_startTransition: true, v7_relativeSplatPath: true },
  }, h(Probe)))
  assert.deepEqual(query.activeRows.map((row) => row.id), [1])
  assert.deepEqual((await query.loadExportRows({})).map((row) => row.id), [1])
  assert.deepEqual(calls, ['get_finance_fact', 'get_finance_fact'])
  await act(async () => navigate('?fact_id=1&source_id=6'))
  assert.equal(query.invalidLocation, true)
  await assert.rejects(query.loadExportRows({}), /业务定位不完整/u)
  assert.equal(calls.length, 2, '缺来源类型时既不能点读也不能扩大查询')
  await act(async () => navigate(-1))
  assert.equal(query.invalidLocation, false)
  await act(async () => query.clearRouteContext())
  assert.ok(!query.routeFactID && !query.routeSourceID && !query.routeSourceType)
  assert.deepEqual((await query.loadExportRows({})).map((row) => row.id), [1, 10])
})

test('到期顺序只请求当前服务端分页，分类计数不从局部行推算', async (t) => {
  const { businessFormHarness } = await import('../../../../scripts/test/businessFormHarness.mjs')
  const calls = []
  const ui = await businessFormHarness(t, { rpc(method, params) {
    calls.push({ method, params })
    return { data: {
      finance_facts: [{ id: 9, fact_no: 'AR-9', fact_type: 'RECEIVABLE' }],
      total: 76,
      due_counts: { total: 101, overdue: 76 },
    } }
  } })
  const views = ['finance']
  const overrides = { finance: { listParams: { fact_type: 'RECEIVABLE' } } }
  let query
  function Probe() {
    query = useOperationalFactQuery({ enabledViews: views, initialActiveKey: 'finance', viewOverrides: overrides, adminProfile, dueFilter: 'overdue' })
    return null
  }
  await ui.render(h(MemoryRouter, { future: { v7_startTransition: true, v7_relativeSplatPath: true } }, h(Probe)))
  assert.equal(query.activeTotal, 76)
  assert.equal(query.dueCounts.total, 101)
  await act(async () => query.setPaginationByKey({ [query.paginationKey]: { current: 2, pageSize: 25 } }))
  assert.deepEqual(calls.map(({ method, params }) => [method, params.due_filter, params.limit, params.offset]), [
    ['list_finance_facts', 'overdue', 25, 0], ['list_finance_facts', 'overdue', 25, 25],
  ])
})
