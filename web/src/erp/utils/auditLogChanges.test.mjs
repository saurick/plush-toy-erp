import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getApprovalSettingsVersionEvidence,
  getAuditChanges,
  getProcessInitiationEvidence,
  summarizeChange,
} from './auditLogChanges.mjs'

test('process initiation uses the recorded actor, role and process instance', () => {
  assert.deepEqual(getProcessInitiationEvidence({
    actor: { id: 42, display_name: '业务员工', role_key: 'sales' },
    target: { id: 1048, type: 'process_instance' },
  }), {
    actor: '业务员工（账号 #42）',
    role: '业务',
    processID: 1048,
    instance: '流程实例 #1048',
  })
  assert.deepEqual(getProcessInitiationEvidence({
    actor: { id: 12, role_key: '' },
    target: { id: 24, type: 'workflow_task' },
    after: { role_keys: ['warehouse'] },
  }), {
    actor: '账号 #12',
    role: '未记录',
    processID: 0,
    instance: '未记录',
  })
  assert.equal(getProcessInitiationEvidence().actor, '未记录')
  assert.equal(getProcessInitiationEvidence({ actor: { role_key: 'admin' } }).role, '管理员')
  assert.equal(getProcessInitiationEvidence({ actor: { role_key: 'former_role' } }).role, '已配置岗位')
})

test('approval settings audit uses the recorded prior and activated revisions', () => {
  const payload = {
    target: {
      type: 'customer_config_revision',
      key: 'demo/approval-new',
    },
    after: {
      previous_active_revision: 'approval-old',
      expected_active_revision: 'request-value',
      config_hash: 'opaque-hash',
    },
  }
  assert.deepEqual(getApprovalSettingsVersionEvidence(payload), {
    before: 'approval-old',
    after: 'approval-new',
  })
  assert.deepEqual(getApprovalSettingsVersionEvidence({
    target: { type: 'customer_config_revision', key: 'demo/' },
    after: { expected_active_revision: 'request-value' },
  }), { before: '未记录', after: '未记录' })
})

test('audit changes: detail and export retain every changed business field', () => {
  const payload = {
    before: {
      display_name: '原姓名',
      phone: '13812345678',
      disabled: false,
      is_super_admin: false,
      role_keys: ['sales'],
      version: 1,
    },
    after: {
      display_name: '新姓名',
      phone: '13912345678',
      disabled: true,
      is_super_admin: true,
      role_keys: ['sales', 'warehouse'],
      version: 2,
    },
  }
  const changes = getAuditChanges(payload)
  assert.equal(changes.length, 6)
  assert.match(summarizeChange(payload), /岗位信息/u)
  assert.match(summarizeChange(payload, { limit: 2 }), /另有 4 项变化/u)
  assert.deepEqual(changes[0], {
    key: 'display_name',
    label: '员工姓名',
    before: '原姓名',
    after: '新姓名',
  })
  assert.equal(changes[4].after, '业务、仓库')
})

test('audit changes: ignores unchanged fields and retains explicit clears', () => {
  const changes = getAuditChanges({
    before: { display_name: '员工', phone: '13812345678' },
    after: { display_name: '员工', phone: '' },
  })
  assert.equal(changes.length, 1)
  assert.equal(changes[0].before, '138****5678')
  assert.equal(changes[0].after, '-')
})

test('audit changes: never exposes secrets, raw payload or private technical fields', () => {
  const changes = getAuditChanges({
    before: { password: 'old-secret', token: 'old-token', actor_id: 1 },
    after: {
      password: 'new-secret',
      token: 'new-token',
      actor_id: 2,
      password_reset: true,
    },
  })
  assert.deepEqual(changes, [
    { key: 'password_reset', label: '密码', before: '-', after: '已重置' },
  ])
  assert.doesNotMatch(
    summarizeChange({
      after: { phone: '13812345678', permission_keys: ['system.secret'] },
    }),
    /13812345678|system.secret/u
  )
  assert.equal(summarizeChange({}), '本次操作已记录')
})

test('equal-sized swaps show added and removed functions, warehouse expansion and no parallel version noise', () => {
  const payload = {
    before: { version: 1, permission_keys: ['warehouse.inbound.read', 'warehouse.inventory.read'], data_scopes: [{ resource_type: 'warehouse', mode: 'ASSIGNED', resource_ids: [9] }], warehouse_names: ['原料仓'] },
    after: { version: 2, permission_keys: ['warehouse.outbound.read', 'warehouse.inventory.read'], data_scopes: [{ resource_type: 'warehouse', mode: 'ALL', resource_ids: [] }] },
  }
  assert.deepEqual(getAuditChanges(payload), [
    { key: 'permission_keys', label: '可用功能', before: '移除 查看入库', after: '新增 查看出库' },
    { key: 'data_scopes', label: '仓库范围', before: '原料仓', after: '全部仓库' },
  ])
  assert.doesNotMatch(summarizeChange(payload), /warehouse\.|2 项|已更新|查看库存/u)
})

test('account status has one authority and does not translate a revocation into a filled login', () => {
  assert.deepEqual(getAuditChanges({
    before: { disabled: false, account_status: 'ACTIVE' },
    after: { disabled: true, account_status: 'DISABLED', session_revoke_reason: 'account_disabled' },
  }), [{ key: 'account_status', label: '账号状态', before: '正常使用', after: '已停用' }])
})
