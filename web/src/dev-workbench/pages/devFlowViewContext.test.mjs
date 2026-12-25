import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import {
  resolveDevFlowViewContext,
  restoreDevFlowPrimaryContext,
} from './devFlowViewContext.mjs'

test('规则分类保留各自对象与动作，财务口径选择不改变另一分类的业务范围', () => {
  const previous = 'view=states&flow=fact.shipment&rule_action=cancel&flow_role=warehouse'
  const current = new URLSearchParams('view=finance_rules&finance_rule=terms&flow_role=warehouse')
  const result = restoreDevFlowPrimaryContext(previous, current, { independentKeys: ['finance_rule'] })
  assert.equal(result.changed, false)
  assert.equal(result.searchParams.get('flow'), 'fact.shipment')
  assert.equal(result.searchParams.get('rule_action'), 'cancel')
  assert.equal(result.searchParams.has('finance_rule'), false)
})

test('未指定业务链与总图是同一范围，不丢失规则视图的阅读恢复', () => {
  const result = restoreDevFlowPrimaryContext('view=states&flow=workflow.task', new URLSearchParams('view=chain&chain=all'))
  assert.equal(result.changed, false)
  assert.equal(result.searchParams.get('flow'), 'workflow.task')
})

test('规则的岗位或关联范围改变后清除旧对象、状态及动作', () => {
  const previous = 'view=states&flow=fact.shipment&state=SHIPPED&rule_action=cancel&flow_role=warehouse'
  const result = restoreDevFlowPrimaryContext(previous, new URLSearchParams('view=facts&flow_role=finance'))
  assert.equal(result.changed, true)
  for (const key of ['flow', 'state', 'rule_action']) assert.equal(result.searchParams.has(key), false)
})

test('规则页签恢复时共享当前环节和筛选条件', () => {
  const previous = 'view=states&flow_stage=sales_order&flow=source.sales_order'
  const current = new URLSearchParams('view=states&flow_stage=incoming_quality&flow_substep=inbound&flow_role=warehouse&flow_object=fact.purchase_receipt&flow_permission=warehouse.inbound.confirm')
  const { searchParams: restored, changed } = restoreDevFlowPrimaryContext(previous, current)
  assert.equal(changed, true)
  assert.equal(restored.get('view'), 'states')
  assert.equal(restored.get('flow_stage'), 'incoming_quality')
  assert.equal(restored.get('flow_permission'), 'warehouse.inbound.confirm')
  assert.equal(restored.has('flow'), false)
})

const resolve = (query) =>
  resolveDevFlowViewContext({
    catalog,
    searchParams: new URLSearchParams(query),
  })
test('业务链语境来自当前环节或异常详情，财务概览直接打开独立视图', () => {
  assert.equal(resolve('chain=all&flow_stage=supplier_advance').chainKey, 'finance_payment_and_reversal')
  assert.equal(resolve('chain=all&flow_exception=production_quality&flow_stage=supplier_advance').chainKey, 'production_exception')
  assert.equal(resolve('chain=all&flow_tab=finance&finance_topic=purchase'), null)
})

test('单链对象必须属于当前链路', () => {
  assert.equal(resolve('chain=delivery_to_settlement&node=shipped').nodeKey, 'shipped')
  assert.equal(resolve('chain=delivery_to_settlement&node=purchase_order'), null)
})
