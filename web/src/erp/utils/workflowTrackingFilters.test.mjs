import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveTrackingRoute, toggleIndependentTasks, readTrackingView, clearTrackingSelection, clearTrackingSource, switchTrackingView, TRACKING_VIEW_OPTIONS, clearTrackingFilters, readTrackingFilters, writeTrackingFilters, readTrackingPagination, writeTrackingPagination } from './workflowTrackingFilters.mjs'

test('tracking filters preserve peer scopes and source-document deep links', () => {
  const original = new URLSearchParams('track_search_started=小熊&track_source_type=sales_order&track_source_id=12&track_kind=process&track_id=1')
  const started = writeTrackingFilters(original, 'started', { status: 'active', attention: 'overdue', owner_role_key: 'engineering', date_from: '2026-10-08', date_to: '2026-10-08' })
  const both = writeTrackingFilters(started, 'participated', { source_type: 'purchase_order', attention: 'blocked', search: '布料' })
  assert.equal(readTrackingFilters(both, 'started').status, 'active')
  assert.equal(readTrackingFilters(both, 'participated').source_type, 'purchase_order')
  const reset = clearTrackingFilters(both, 'started')
  assert.deepEqual(readTrackingFilters(reset, 'started'), { status: 'active', attention: 'overdue', owner_role_key: '', source_type: '', date_from: '', date_to: '' })
  assert.equal(readTrackingFilters(reset, 'participated').attention, 'blocked')
  assert.equal(reset.get('track_search_started'), '小熊')
  assert.equal(reset.get('track_search_participated'), '布料')
  assert.equal(reset.get('track_source_type'), 'sales_order')
  assert.equal(reset.get('track_source_id'), '12')
  assert.equal(reset.get('track_id'), '1')
  assert.equal(original.has('track_status_started'), false)
})

test('pagination belongs to each scope and resets only when its filters or page size change', () => {
  let params = new URLSearchParams('track_source_id=12&track_source_type=sales_order&track_kind=process&track_id=1')
  params = writeTrackingPagination(params, 'started', 3, 20)
  params = writeTrackingPagination(params, 'participated', 2, 20)
  assert.deepEqual(readTrackingPagination(params, 'started'), { page: 3, pageSize: 20 })
  assert.deepEqual(readTrackingPagination(params, 'participated'), { page: 2, pageSize: 20 })
  for (const changes of [{ search: '小熊' }, { status: 'active' }, { owner_role_key: 'boss' }, { source_type: 'sales_order' }, { attention: 'blocked' }, { date_from: '2026-10-08' }, { date_to: '2026-10-08' }]) {
    const next = writeTrackingFilters(params, 'started', changes)
    assert.equal(readTrackingPagination(next, 'started').page, 1)
    assert.equal(readTrackingPagination(next, 'participated').page, 2)
    assert.equal(next.get('track_id'), '1')
    assert.equal(next.get('track_source_id'), '12')
  }
  const resized = writeTrackingPagination(params, 'started', 3, 100)
  assert.deepEqual(readTrackingPagination(resized, 'started'), { page: 1, pageSize: 100 })
  assert.deepEqual(readTrackingPagination(writeTrackingPagination(resized, 'started', 5, 100), 'started'), { page: 5, pageSize: 100 })
  assert.deepEqual(readTrackingPagination(clearTrackingFilters(resized, 'started'), 'started'), { page: 1, pageSize: 100 })
})

test('malformed or overflowing pagination links fall back to a valid first page', () => {
  for (const page of ['0', '-1', '1.5', '20x', '1e5', '9007199254740991']) {
    assert.deepEqual(readTrackingPagination(new URLSearchParams({ track_page_started: page }), 'started'), { page: 1, pageSize: 20 })
  }
  assert.deepEqual(readTrackingPagination(new URLSearchParams('track_page_size_started=8'), 'started'), { page: 1, pageSize: 20 })
})

test('结束记录清除当前岗位和关注条件，链接恢复与再次切换不带回残值', () => {
  const params = new URLSearchParams('track_status_started=active&track_owner_role_key_started=engineering&track_attention_started=overdue&track_source_type_started=sales_order&track_date_from_started=2026-10-08&track_search_started=小熊&track_attention_participated=blocked')
  const ended = writeTrackingFilters(params, 'started', { status: 'completed' })
  assert.equal(ended.has('track_owner_role_key_started'), false)
  assert.equal(ended.has('track_attention_started'), false)
  assert.equal(ended.get('track_source_type_started'), 'sales_order')
  assert.equal(ended.get('track_date_from_started'), '2026-10-08')
  assert.equal(ended.get('track_search_started'), '小熊')
  assert.equal(ended.get('track_attention_participated'), 'blocked')
  params.set('track_status_started', 'completed')
  assert.equal(readTrackingFilters(params, 'started').attention, '')
  assert.equal(readTrackingFilters(params, 'started').owner_role_key, '')
  const restored = writeTrackingFilters(params, 'started', { status: 'active' })
  assert.equal(restored.has('track_attention_started'), false)
  assert.equal(restored.has('track_owner_role_key_started'), false)
})

test('跟踪入口默认查流程，任务直达归任务查询，关闭详情保持归属', () => {
  assert.deepEqual(TRACKING_VIEW_OPTIONS.map(({ label }) => label), ['流程追溯', '异常跟踪'])
  for (const [query, expected] of [
    ['tracking=visible', 'flow'],
    ['tracking=participated&view=task', 'task'],
    ['tracking=visible&track_record_type_visible=task', 'task'],
    ['tracking=visible&track_kind=task&track_id=19207', 'task'],
    ['tracking=visible&track_record_type_visible=flow', 'flow'],
    ['tracking=visible&view=flow&track_kind=task&track_id=19207', 'task'],
    ['tracking=started&track_kind=process&track_id=112', 'flow'],
    ['tracking=visible&track_kind=material_review&track_id=51', 'flow'],
    ['view=exceptions', 'exceptions'],
  ]) {
    const params = new URLSearchParams(query)
    assert.equal(readTrackingView(params), expected)
    const route = resolveTrackingRoute(params)
    assert.equal(route.view, expected)
    assert.equal(route.workTracking, expected !== 'task')
    assert.deepEqual(resolveTrackingRoute(params, false), { view: null, scope: '', workTracking: false })
    const closed = clearTrackingSelection(params)
    assert.equal(readTrackingView(closed), expected)
    assert.equal(closed.has('track_kind') || closed.has('track_id'), false)
  }
})

test('任务查询切换独立任务保留关键词，不串用分页、范围和单据', () => {
  const all = new URLSearchParams('mode=all&q=辅布&page=4')
  const subset = toggleIndependentTasks(all, true)
  assert.deepEqual(resolveTrackingRoute(subset), { view: 'task', scope: 'visible', workTracking: false })
  assert.equal(subset.get('track_search_visible'), '辅布')
  assert.equal(readTrackingPagination(subset, 'visible').page, 1)
  const unchanged = toggleIndependentTasks(subset, false)
  assert.equal(unchanged.toString(), all.toString())
  const selected = new URLSearchParams('tracking=started&view=task&track_search_started=包装&track_source_id=9&track_kind=task&track_id=10&page=3')
  assert.deepEqual(Object.fromEntries(toggleIndependentTasks(selected, false)), { mode: 'all', q: '包装' })
  for (const search of ['mode=all', 'view=risk&tracking=visible', 'tracking=bad', 'view=documents']) {
    assert.equal(resolveTrackingRoute(new URLSearchParams(search)).view, null)
  }
})

test('流程与异常来回切换保留范围和分页，不保留原详情', () => {
  const start = new URLSearchParams('tracking=started&track_search_started=入库&track_page_started=3&track_kind=process&track_id=12&track_source_type=sales_order&track_source_id=9')
  const exceptions = switchTrackingView(start, 'exceptions')
  assert.equal(readTrackingView(exceptions), 'exceptions')
  assert.equal(exceptions.has('track_id') || exceptions.has('track_kind'), false)
  const flow = switchTrackingView(exceptions, 'flow')
  assert.equal(readTrackingView(flow), 'flow')
  assert.equal(flow.get('tracking'), 'started')
  assert.equal(flow.get('track_source_id'), '9')
  assert.equal(flow.get('track_search_started'), '入库')
  assert.equal(flow.get('track_page_started'), '3')
  const all = clearTrackingSource(flow)
  assert.equal(all.has('track_source_id'), false)
  assert.equal(all.has('track_page_started'), false)
  assert.equal(switchTrackingView(new URLSearchParams('view=exceptions'), 'flow').get('tracking'), 'visible')
})

test('同号任务、正式流程和送审轮次按身份进入不同固定页签', () => {
  for (const [kind, expected] of [['task', 'task'], ['process', 'flow'], ['material_review', 'flow']]) {
    const params = new URLSearchParams({ tracking: 'visible', track_kind: kind, track_id: '41' })
    assert.equal(resolveTrackingRoute(params).view, expected)
    assert.equal(resolveTrackingRoute(params, false).view, null)
  }
})
