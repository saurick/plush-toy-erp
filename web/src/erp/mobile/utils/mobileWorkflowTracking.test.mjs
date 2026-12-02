import test from 'node:test'
import assert from 'node:assert/strict'
import { readMobileTrackingSource, readMobileTrackingState, normalizeMobileTrackingQuery, mergeMobileTrackingItems } from './mobileWorkflowTracking.mjs'

test('mobile tracking accepts only valid single-source links', () => {
  const source = readMobileTrackingSource('?tracking=visible&track_source_type=sales_order&track_source_id=7')
  assert.deepEqual(source, { source_type: 'sales_order', source_id: 7 })
  for (const id of ['0', '-1', '1.5', 'x', '9007199254740992']) {
    assert.equal(readMobileTrackingSource(`?tracking=visible&track_source_type=sales_order&track_source_id=${id}`), null)
  }
  assert.equal(readMobileTrackingSource('?tracking=visible&track_source_type=unregistered&track_source_id=7'), null)
  assert.equal(readMobileTrackingSource('?tracking=visible'), null)
  assert.equal(readMobileTrackingSource('?tracking=started&track_source_type=sales_order&track_source_id=7'), null)
})

test('source tracking restores document and position only for the same account, permission and source', () => {
  const scope = 'alice|read|source:sales_order:7'
  const saved = {
    mobileWorkflowTracking: {
      accessScope: scope,
      selection: { kind: 'process', id: 23 },
      detailEntry: true,
      scopes: { visible: { query: { keyword: '订单 A', status: 'active' }, scrollTop: 850, loadedCount: 80 } },
    },
  }
  const own = readMobileTrackingState(saved, scope)
  assert.equal(own.scope, 'visible')
  assert.deepEqual(own.scopes.visible, {
    query: normalizeMobileTrackingQuery({ status: 'active' }),
    scrollTop: 850,
    loadedCount: 80,
  })
  assert.deepEqual(own.selection, { kind: 'process', id: 23 })
  for (const otherScope of ['bob|read|source:sales_order:7', 'alice|none|source:sales_order:7', 'alice|read|source:sales_order:8', '']) {
    const other = readMobileTrackingState(saved, otherScope)
    assert.equal(other.selection, null)
    assert.equal(other.detailEntry, false)
    assert.equal(other.scopes.visible.scrollTop, 0)
  }
})

test('source tracking restores only supported filters and bounded list position', () => {
  const saved = {
    mobileWorkflowTracking: {
      accessScope: 'a',
      scope: 'started',
      selection: { kind: 'raw', id: -1 },
      detailEntry: true,
      scopes: {
        started: { query: { owner_role_key: 'boss' } },
        visible: {
          query: { keyword: 'SO-12', owner_role_key: 'engineering', source_type: 'purchase_order', date_from: '2026-09-30' },
          loadedCount: 100000,
          scrollTop: -20,
        },
      },
    },
  }
  const state = readMobileTrackingState(saved, 'a')
  assert.equal(state.scope, 'visible')
  assert.deepEqual(Object.keys(state.scopes), ['visible'])
  assert.equal(state.selection, null)
  assert.equal(state.detailEntry, false)
  assert.deepEqual(state.scopes.visible, {
    query: normalizeMobileTrackingQuery({ owner_role_key: 'engineering' }),
    scrollTop: 0,
    loadedCount: 1000,
  })
})

test('continuous batches distinguish task and process ids and refresh repeated rows', () => {
  assert.deepEqual(mergeMobileTrackingItems([{ kind: 'task', id: 1, status: 'ready' }, { kind: 'process', id: 1, status: 'active' }], [{ kind: 'task', id: 1, status: 'done' }, { kind: 'task', id: 2, status: 'ready' }]), [{ kind: 'task', id: 1, status: 'done' }, { kind: 'process', id: 1, status: 'active' }, { kind: 'task', id: 2, status: 'ready' }])
})

test('手机结束状态清除当前岗位和关注条件，保留单据搜索', () => {
  const query = normalizeMobileTrackingQuery({ status: 'completed', owner_role_key: 'boss', attention: 'blocked', keyword: '小熊' })
  assert.deepEqual(query, { status: 'completed', owner_role_key: '', attention: '', keyword: '小熊' })
})
