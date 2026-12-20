import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../config/devFlowStateCatalog.mjs'
import {
  flowCheckReference,
  resolveDevFlowViewContext,
  getDevTaskReadingSelection,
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

test('未指定业务链与总图是同一范围，不丢失任务视图的阅读恢复', () => {
  const result = restoreDevFlowPrimaryContext('view=workflow&task_id=21', new URLSearchParams('view=chain&chain=all'))
  assert.equal(result.changed, false)
  assert.equal(result.searchParams.get('task_id'), '21')
})

test('规则的岗位或关联范围改变后清除旧对象、状态及动作', () => {
  const previous = 'view=states&flow=fact.shipment&state=SHIPPED&rule_action=cancel&flow_role=warehouse'
  const result = restoreDevFlowPrimaryContext(previous, new URLSearchParams('view=facts&flow_role=finance'))
  assert.equal(result.changed, true)
  for (const key of ['flow', 'state', 'rule_action']) assert.equal(result.searchParams.has(key), false)
})

test('main-tab restoration shares current stage and facets but keeps the instance query independent', () => {
  const previous = 'view=tracking&task_id=21&task_filter=pending&task_stage=shell_quality&flow_stage=sales_order&flow=source.sales_order'
  const current = new URLSearchParams('view=states&flow_stage=incoming_quality&flow_substep=inbound&flow_role=warehouse&flow_object=fact.purchase_receipt&flow_permission=warehouse.inbound.confirm')
  const { searchParams: restored, changed } = restoreDevFlowPrimaryContext(previous, current)
  assert.equal(changed, true)
  assert.equal(restored.get('view'), 'tracking')
  assert.equal(restored.get('flow_stage'), 'incoming_quality')
  assert.equal(restored.get('flow_permission'), 'warehouse.inbound.confirm')
  assert.equal(restored.get('task_filter'), 'pending')
  assert.equal(restored.get('task_id'), '21')
  assert.equal(restored.has('flow'), false)
})

test('核对参考保留场景动作、工序和异常来源，切换链路后不沿用旧动作', () => {
  const purchase = catalog.businessChains.find((chain) => chain.key === 'purchase_to_inventory')
  const snapshot = { chainKey: purchase.key, reference: '合格行待入库 / 仓库确认本次合格行入库' }
  const empty = new URLSearchParams()
  assert.equal(flowCheckReference(empty, purchase, [], snapshot), `${purchase.label} / ${snapshot.reference}`)
  assert.equal(flowCheckReference(empty, null, [], snapshot), '')
  const other = catalog.businessChains.find((chain) => chain.key !== purchase.key)
  assert.equal(flowCheckReference(empty, other, [], snapshot), other.label)
  const receipt = purchase.nodes.find((item) => item.key === 'purchase_receipt')
  assert.equal(flowCheckReference(new URLSearchParams('node=purchase_receipt'), purchase, [], snapshot), `${purchase.label} / ${receipt.label}`)
  const params = new URLSearchParams('flow_stage=incoming_quality&flow_substep=inbound')
  const group = { stage: { stage: 'incoming_quality', label: '来料检验与材料入库', subflow: { nodes: [{ key: 'inbound', label: '仓库确认材料入库' }] } }, actions: [] }
  assert.equal(flowCheckReference(params, null, [group]), '来料检验与材料入库 / 仓库确认材料入库')
  params.set('flow_role', 'warehouse')
  assert.match(flowCheckReference(params, null, [group]), /仓库确认材料入库 \/ 仓库$/u)
  params.set('flow_exception', 'purchase_rejection')
  params.set('flow_exception_origin', 'incoming_quality')
  params.set('flow_decision', 'return_to_vendor')
  const branch = flowCheckReference(params, null, [group])
  assert.match(branch, /来料检验与材料入库.*首次来料不合格.*退厂/u)
  assert.doesNotMatch(branch, /仓库确认材料入库/u)
})

const resolve = (query, task, taskScoped = false) =>
  resolveDevFlowViewContext({
    catalog,
    searchParams: new URLSearchParams(query),
    task,
    taskScoped,
  })
test('业务链语境来自当前环节或异常详情，财务概览直接打开独立视图', () => {
  assert.equal(resolve('chain=all&flow_stage=supplier_advance').chainKey, 'finance_payment_and_reversal')
  assert.equal(resolve('chain=all&flow_exception=production_quality&flow_stage=supplier_advance').chainKey, 'production_exception')
  assert.equal(resolve('chain=all&flow_tab=finance&finance_topic=purchase'), null)
})

test('task tools reject stale task records and use only registered unambiguous discovery', () => {
  const task = { id: 23, discovery: { stage_key: 'shipping' } }
  assert.equal(
    resolve(
      'chain=production_to_inventory&task_id=23',
      { ...task, id: 22 },
      true
    ),
    null
  )
  assert.equal(
    resolve(
      'task_id=23',
      { id: 23, discovery: { stage_key: 'unregistered' } },
      true
    ),
    null
  )
  assert.equal(
    getDevTaskReadingSelection({
      id: 5,
      discovery: { stage_key: 'shell_quality' },
    }).flow_stage,
    'shell_quality'
  )
  assert.equal(
    getDevTaskReadingSelection({
      id: 6,
      exception_id: 2,
      discovery: { stage_key: 'sewing_exception' },
    }).flow_exception,
    'production_quality'
  )
})

test('单链对象必须属于当前链路', () => {
  assert.equal(resolve('chain=delivery_to_settlement&node=shipped').nodeKey, 'shipped')
  assert.equal(resolve('chain=delivery_to_settlement&node=purchase_order'), null)
})
