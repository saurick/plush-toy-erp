import assert from 'node:assert/strict'
import test from 'node:test'
import { auditFocusOptions, auditSources, getAuditActionOptions } from './auditActionFilters.mjs'

test('each audit action belongs to exactly one source and can be cleared independently', () => {
  assert.deepEqual(getAuditActionOptions(''), [])
  const values = []
  for (const source of Object.keys(auditSources)) {
    const [all, ...options] = getAuditActionOptions(source)
    assert.deepEqual(all, { value: '', label: '全部操作' })
    assert.ok(options.length > 0)
    for (const option of options) {
      assert.ok(option.value && option.label)
      values.push(option.value)
    }
  }
  assert.equal(new Set(values).size, values.length)
})

test('workflow offers process initiation, reassignment and emergency authorization', () => {
  assert.deepEqual(
    new Set(getAuditActionOptions('workflow').slice(1).map(({ value }) => value)),
    new Set(['process_instance_created', 'workflow_task.reassign', 'workflow_task.break_glass'])
  )
  assert.ok(auditSources.workflow.actions.process_instance_created.byEventType)
  assert.ok(auditSources.admin_manage.actions.legal_notice_acknowledgement.byEventType)
})

test('approval settings activation is a high-risk event-key filter under customer settings', () => {
  const action = 'customer_config.approval_settings.apply'
  assert.deepEqual(
    getAuditActionOptions('customer_config').find(({ value }) => value === action),
    { value: action, label: '审批责任保存并生效' }
  )
  assert.equal(auditSources.customer_config.actions[action].risk, 'high')
  assert.equal(Boolean(auditSources.customer_config.actions[action].byEventType), false)
})

test('重点聚焦使用受控查询值，主数据动作按风险分组', () => {
  assert.deepEqual(auditFocusOptions.map(({ value }) => value), [
    '', 'security_anomalies', 'sensitive_exports', 'privilege_control', 'masterdata_changes',
  ])
  const { actions } = auditSources.masterdata
  for (const kind of ['customer', 'supplier', 'material', 'product', 'product_sku']) {
    assert.equal(actions[`${kind}.created`].risk, 'normal')
    assert.equal(actions[`${kind}.updated`].risk, 'normal')
    assert.equal(actions[`${kind}.status_changed`].risk, 'warning')
  }
  for (const key of ['customer.terms_changed', 'supplier.terms_changed', 'bom.updated', 'bom.activated', 'bom.archived']) {
    assert.equal(actions[key].risk, 'warning')
  }
  assert.equal(actions['bom.copied'].risk, 'normal')
  assert.equal(actions['bom.created'].risk, 'normal')
  assert.equal(auditSources.security.actions['auth.login_failure'].label, '登录失败')
})
