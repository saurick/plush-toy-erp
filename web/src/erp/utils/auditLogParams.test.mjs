import assert from 'node:assert/strict'
import test from 'node:test'

import { buildAuditLogParams } from './auditLogParams.mjs'

test('auditLogParams: omits empty optional filters from JSON-RPC payload', () => {
  assert.deepEqual(
    buildAuditLogParams({
      source: '',
      eventKey: '',
      keyword: '   ',
      createdFrom: '',
      createdTo: '',
      pageSize: 20,
      offset: 0,
    }),
    { limit: 20, offset: 0 }
  )
})

test('auditLogParams: uses complete business days for date-only filters', () => {
  assert.deepEqual(
    buildAuditLogParams({
      source: ' admin_manage ',
      eventKey: 'admin_user.password.reset',
      keyword: ' password ',
      createdFrom: '2026-06-01',
      createdTo: '2026-06-30',
      pageSize: 50,
      offset: 100,
    }),
    {
      source: 'admin_manage',
      event_key: 'admin_user.password.reset',
      keyword: 'password',
      created_from: '2026-06-01T00:00:00+08:00',
      created_to: '2026-06-30T23:59:59.999999999+08:00',
      limit: 50,
      offset: 100,
    }
  )
})

test('auditLogParams: preserves explicit timestamps without adding day boundaries', () => {
  const params = buildAuditLogParams({
    createdFrom: '2026-09-26T09:30:00+08:00',
    createdTo: '2026-09-26T10:30:00+08:00',
  })
  assert.equal(params.created_from, '2026-09-26T09:30:00+08:00')
  assert.equal(params.created_to, '2026-09-26T10:30:00+08:00')
})

test('auditLogParams: queries a family of records with individual event keys', () => {
  assert.deepEqual(
    buildAuditLogParams({ source: 'workflow', eventType: 'process_instance_created' }),
    { limit: 20, offset: 0, source: 'workflow', event_type: 'process_instance_created' }
  )
})

test('audit pagination and export share server risk and exact document scope', () => {
  const filters = { source: 'business', actorKey: ' 员工甲 ', targetKey: ' SO-11 ', riskLevel: 'high', documentType: 'sales_order', documentID: 7 }
  assert.deepEqual(buildAuditLogParams(filters), {
    source: 'business', actor_key: '员工甲', target_key: 'SO-11', risk_level: 'high', target_type: 'sales_order', document_id: 7, limit: 20, offset: 0,
  })
  assert.deepEqual(buildAuditLogParams({ ...filters, source: 'admin_manage', riskLevel: 'all' }), { source: 'admin_manage', actor_key: '员工甲', limit: 20, offset: 0 })
})

test('聚焦与关键词、风险和分页组合，重置后不发送 focus', () => {
  assert.deepEqual(buildAuditLogParams({ focus: ' masterdata_changes ', riskLevel: 'warning', keyword: '茶色', offset: 20 }), {
    focus: 'masterdata_changes', risk_level: 'warning', keyword: '茶色', limit: 20, offset: 20,
  })
  assert.equal(Object.hasOwn(buildAuditLogParams({ focus: '' }), 'focus'), false)
})
