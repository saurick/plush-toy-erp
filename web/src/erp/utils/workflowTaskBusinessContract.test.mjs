import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { WORKFLOW_TASK_BUSINESS_ACTIONS, workflowTaskBusinessContract, workflowTaskBusinessActionAllowed } from './workflowTaskBusinessContract.mjs'

test('every source handoff has an explicit task action projection', () => {
  const source = readFileSync(new URL('./fulfillmentTask.mjs', import.meta.url), 'utf8')
  const entries = source.match(/const SOURCE_TYPES = Object\.freeze\(\{([\s\S]*?)\}\)/u)[1]
  const groups = [...entries.matchAll(/^\s+([a-z_]+):/gmu)].map((match) => `handoff_${match[1]}`)
  assert.ok(groups.length > 20)
  for (const group of groups) assert.ok(WORKFLOW_TASK_BUSINESS_ACTIONS[group]?.length, group)
})

test('task projections contain only the current operation and never grant permission', () => {
  assert.deepEqual(workflowTaskBusinessContract({ task_group: 'engineering_data', source_type: 'sales_order', source_id: 1 }).actionKeys, ['engineering'])
  const arrival = workflowTaskBusinessContract({ task_group: 'handoff_purchase_arrival', source_type: 'purchase_order', source_id: 7 })
  assert.deepEqual(arrival.actionKeys, ['generate-inbound'])
  assert.equal(workflowTaskBusinessActionAllowed(arrival, 'purchase-edit'), false)
  assert.equal(workflowTaskBusinessActionAllowed(arrival, 'lifecycle-cancel'), false)
  const inbound = workflowTaskBusinessContract({ task_group: 'handoff_receipt_inbound', source_type: 'purchase_receipt', source_id: 8 })
  assert.deepEqual(inbound.actionKeys, ['post'])
  assert.equal(workflowTaskBusinessActionAllowed(inbound, 'cancel'), false)
  for (const is_super_admin of [false, true]) {
    assert.deepEqual(workflowTaskBusinessContract({ task_group: 'handoff_shipment_execute', source_type: 'shipment', source_id: 9, is_super_admin }).actionKeys, ['shipment-edit', 'shipment-release', 'shipment-ship'])
  }
})

test('coordination and review tasks use task decisions rather than source document editing', () => {
  for (const task of [{ task_group: 'business_followup', source_type: 'purchase_order' }, { task_group: 'order_review', source_type: 'sales_order' }]) {
    assert.equal(workflowTaskBusinessContract(task).containedBusiness, false)
  }
  assert.equal(workflowTaskBusinessContract({ source_type: 'unknown' }).actionKeys.length, 0)
})

test('已办的材料和成品入库只提供各自正式来源的批次核对', () => {
  for (const [task_group, source_type] of [
    ['handoff_receipt_inbound', 'purchase_receipt'],
    ['handoff_production_inbound', 'production_fact'],
  ]) {
    const task = { task_group, source_type, source_id: 42, task_status_key: 'done' }
    assert.deepEqual(workflowTaskBusinessContract(task).relatedKinds, ['inventory'])
    assert.deepEqual(workflowTaskBusinessContract({ ...task, task_status_key: 'ready' }).relatedKinds, [])
    const mismatched = source_type === 'production_fact' ? 'purchase_receipt' : 'production_fact'
    assert.deepEqual(workflowTaskBusinessContract({ ...task, source_type: mismatched }).relatedKinds, [])
  }
})

test('收付款执行任务提供单独的交接确认，审批和普通来源查看不提供', () => {
  const source = { source_type: 'finance_payment', source_id: 42 }
  const execution = { ...source, task_group: 'finance_payment_execution' }
  const ready = workflowTaskBusinessContract({ ...execution, task_status_key: 'ready' })
  assert.equal(ready.workflowConfirmation, '确认收付款执行交接')
  assert.deepEqual(ready.actionKeys, [])
  const blocked = workflowTaskBusinessContract({ ...execution, task_status_key: 'blocked' })
  assert.equal(blocked.workflowConfirmation, '')
  assert.deepEqual(blocked.actionKeys, [])
  const done = workflowTaskBusinessContract({ ...execution, task_status_key: 'done' })
  assert.equal(done.workflowConfirmation, '')
  assert.equal(workflowTaskBusinessActionAllowed(done, 'payment-allocation'), true)
  assert.equal(workflowTaskBusinessContract({ ...source, task_group: 'finance_payment_approval' }).workflowConfirmation, '')
  const sourceView = workflowTaskBusinessContract(source)
  assert.equal(sourceView.workflowConfirmation, '')
  assert.equal(workflowTaskBusinessActionAllowed(sourceView, 'payment-allocation'), true)
})

test('采购应付与采购补价共享分栏，分别保留各自的办理动作', () => {
  const payable = workflowTaskBusinessContract({ task_group: 'handoff_receipt_payable' })
  assert.equal(Object.hasOwn(payable, 'editorWidth'), false)
  assert.equal(workflowTaskBusinessActionAllowed(payable, 'create-payable'), true)
  assert.equal(workflowTaskBusinessActionAllowed(payable, 'finance-fact-confirm'), true)
  assert.equal(workflowTaskBusinessActionAllowed(payable, 'finance-fact-cancel'), true)
  assert.equal(workflowTaskBusinessActionAllowed(payable, 'post'), false)
  const price = workflowTaskBusinessContract({ task_group: 'handoff_purchase_price' })
  assert.equal(Object.hasOwn(price, 'editorWidth'), false)
  assert.equal(workflowTaskBusinessActionAllowed(price, 'purchase-complete-terms'), true)
})
