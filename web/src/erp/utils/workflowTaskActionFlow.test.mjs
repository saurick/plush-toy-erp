import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getWorkflowTaskActionStepAvailability,
  isWorkflowTaskActionReady,
  orderWorkflowTaskActions,
  workflowTaskCollaborationModes,
  workflowTaskHandlingModes,
  workflowTaskPrimaryModes,
} from './workflowTaskActionFlow.mjs'
import { getWorkflowTaskReceiptOutcome, WORKFLOW_TASK_RECEIPT_OUTCOMES } from './workflowTaskReceipt.mjs'

test('secondary collaboration keeps only authorized ancillary commands without completing business work', () => {
  assert.deepEqual(workflowTaskCollaborationModes(['complete', 'urge', 'assign', 'urge', 'unknown']), ['assign'])
  assert.deepEqual(workflowTaskCollaborationModes([]), [])
  assert.deepEqual(workflowTaskCollaborationModes(['block', 'resume', 'reject']), ['block', 'resume'])
  assert.deepEqual(workflowTaskCollaborationModes(['complete', 'block', 'reject', 'urge', 'assign']), ['block', 'assign'])
  assert.deepEqual(workflowTaskCollaborationModes(['urge', 'assign']), ['urge', 'assign'])
})

test('handling keeps approval rejection and recovery while urging is limited to follow-up access', () => {
  assert.deepEqual(workflowTaskHandlingModes(['complete', 'reject', 'urge']), ['complete', 'reject'])
  assert.deepEqual(workflowTaskHandlingModes(['done', 'blocked', 'rejected', 'urge']), ['done', 'blocked', 'rejected'])
  assert.deepEqual(workflowTaskHandlingModes(['resume', 'urge']), ['resume'])
  assert.deepEqual(workflowTaskHandlingModes(['urge', 'assign', 'urge']), ['urge', 'assign'])
  assert.deepEqual(workflowTaskHandlingModes(), [])
})

test('action ordering keeps ordinary and approval choices stable without hiding allowed actions', () => {
  const actions = ['complete', 'block', 'reject', 'urge', 'assign']
  assert.deepEqual(orderWorkflowTaskActions({ actions }), actions)
  assert.deepEqual(
    orderWorkflowTaskActions({ actions, approvalTask: true }),
    ['complete', 'reject', 'block', 'urge', 'assign']
  )
  assert.deepEqual(
    orderWorkflowTaskActions({ actions: ['resume', 'urge'] }),
    ['resume', 'urge']
  )
})

test('mobile ordering preserves permissions, single-action access and empty states', () => {
  assert.deepEqual(
    orderWorkflowTaskActions({
      actions: ['done', 'blocked', 'rejected', 'urge'],
      approvalTask: true,
    }),
    ['done', 'rejected', 'blocked', 'urge']
  )
  for (const action of ['urge', 'assign', 'rejected']) {
    assert.deepEqual(orderWorkflowTaskActions({ actions: [action] }), [action])
  }
  assert.deepEqual(orderWorkflowTaskActions(), [])
  assert.deepEqual(
    orderWorkflowTaskActions({ actions: ['urge', 'urge', 'assign'] }),
    ['urge', 'assign']
  )
})

test('办理与关联页签独立按能力开放，资料与记录常驻', () => {
  for (const canHandle of [true, false]) {
    for (const canRelate of [true, false]) {
      assert.deepEqual(getWorkflowTaskActionStepAvailability({ canHandle, canRelate }),
        { action: canHandle, context: true, related: canRelate, history: true })
    }
  }
})

test('confirmation requires an allowed action and any required reason', () => {
  const allowedActionModes = ['complete', 'block', 'urge']
  assert.equal(
    isWorkflowTaskActionReady({
      actionMode: 'complete',
      allowedActionModes,
    }),
    true
  )
  assert.equal(
    isWorkflowTaskActionReady({
      actionMode: 'block',
      allowedActionModes,
      requireReason: true,
    }),
    false
  )
  assert.equal(
    isWorkflowTaskActionReady({
      actionMode: 'block',
      actionReason: '等待供应商补齐资料',
      allowedActionModes,
      requireReason: true,
    }),
    true
  )
  assert.equal(
    isWorkflowTaskActionReady({
      actionMode: 'reject',
      actionReason: '资料不完整',
      allowedActionModes,
      requireReason: true,
    }),
    false
  )
})

test('回执只依赖真实结果，未提交和终态分开', () => {
  const task = { id: 9, task_status_key: 'ready' }
  assert.equal(getWorkflowTaskReceiptOutcome({ task }), null)
  assert.equal(getWorkflowTaskReceiptOutcome({ task: { ...task, task_status_key: 'done' } }), 'recorded')
  assert.equal(getWorkflowTaskReceiptOutcome({ task, businessResultReady: true }), 'confirmed')
  for (const status of Object.values(WORKFLOW_TASK_RECEIPT_OUTCOMES)) {
    const receiptOutcome = getWorkflowTaskReceiptOutcome({ task, receipt: { status } })
    assert.equal(receiptOutcome, status)
  }
})

test('primary choices never absorb generic task coordination on either device', () => {
  assert.deepEqual(workflowTaskPrimaryModes(['complete', 'block', 'reject', 'resume', 'urge', 'assign']), ['complete', 'reject'])
  assert.deepEqual(workflowTaskPrimaryModes(['done', 'blocked', 'rejected', 'resume', 'urge']), ['done', 'rejected'])
  assert.deepEqual(workflowTaskPrimaryModes(['urge', 'assign']), [])
})
