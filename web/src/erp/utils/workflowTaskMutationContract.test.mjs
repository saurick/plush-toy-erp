import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  requireWorkflowTaskIdempotencyKey,
  requireWorkflowTaskMutationParams,
  workflowTaskMutationSignature,
} from './workflowTaskMutation.mjs'

function read(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

const workflowTaskMutationIntentVectors = JSON.parse(
  read('../../../../scripts/qa/workflow-task-mutation-intent-v1.vectors.json')
)

test('workflow task mutation params require the exact versioned command contract', () => {
  const valid = requireWorkflowTaskMutationParams(
    'complete',
    {
      task_id: 42,
      expected_version: 7,
      idempotency_key: '  workflow-complete-42  ',
      action_key: 'complete',
      reason: '  已核对  ',
      payload: {
        feedback: '  已复核  ',
        evidence_refs: [' proof-b ', 'proof-a', 'proof-a'],
        surface_key: '  desktop_task_board  ',
        entry_path: '  /erp/task-board  ',
      },
    },
    { requireIdempotencyKey: true }
  )
  assert.equal(valid.task_id, 42)
  assert.equal(valid.expected_version, 7)
  assert.equal(valid.idempotency_key, 'workflow-complete-42')
  assert.equal(valid.action_key, 'complete')
  assert.equal(valid.reason, '已核对')
  assert.deepEqual(valid.payload, {
    feedback: '已复核',
    evidence_refs: ['proof-a', 'proof-b'],
    surface_key: 'desktop_task_board',
    entry_path: '/erp/task-board',
  })

  const base = {
    task_id: 42,
    expected_version: 7,
    idempotency_key: 'workflow-complete-42',
    action_key: 'complete',
    payload: {},
  }
  for (const invalid of [
    { ...base, task_id: '42' },
    { ...base, task_id: 0 },
    { ...base, task_id: Number.MAX_SAFE_INTEGER + 1 },
    { ...base, expected_version: '7' },
    { ...base, expected_version: 0 },
    { ...base, expected_version: Number.MAX_SAFE_INTEGER + 1 },
    { ...base, id: 42 },
    { ...base, action_key: 'done' },
    { ...base, action_key: ' complete ' },
    { ...base, action: 'complete' },
    { ...base, command: 'complete_task_action' },
    { ...base, foo: 'bar' },
    { ...base, business_status_key: 'done' },
    { ...base, payload: { source_type: 'purchase_order' } },
    { ...base, payload: { command_key: 'inventory.post' } },
    { ...base, payload: { idempotency_key: 'nested-key' } },
    { ...base, payload: { blocked_reason: '等待资料' } },
    { ...base, payload: { rejected_reason: '资料不全' } },
    { ...base, payload: { mobile_role_key: 'quality' } },
    { ...base, payload: { mobile_action_recorded_at: 100 } },
    { ...base, payload: { qc_result: 'pass' } },
    { ...base, payload: { urge_count: 99 } },
    { ...base, payload: { notification_type: 'qc_pending' } },
    { ...base, payload: { feedback: 42 } },
    { ...base, payload: { evidence_refs: 'proof-a' } },
    { ...base, payload: { evidence_refs: ['proof-a', 42] } },
    { ...base, payload: { surface_key: 42 } },
    { ...base, payload: { entry_path: [] } },
    { ...base, payload: { ' surface_key ': 'desktop_task_board' } },
  ]) {
    assert.throws(
      () =>
        requireWorkflowTaskMutationParams('complete', invalid, {
          requireIdempotencyKey: true,
        }),
      /页面已更新/u
    )
  }

  for (const [operation, actionParams] of [
    ['block', { action_key: 'block', reason: '等待资料' }],
    ['reject', { action_key: 'reject', reason: '资料不完整' }],
    ['resume', { action_key: 'resume', reason: '阻塞已解除' }],
    ['urge', { action: 'urge_task', reason: '请尽快处理' }],
  ]) {
    assert.throws(
      () =>
        requireWorkflowTaskMutationParams(operation, {
          task_id: 42,
          expected_version: 7,
          idempotency_key: `workflow-${operation}-42`,
          ...actionParams,
          payload: { feedback: '只允许完成动作提交反馈' },
        }),
      /页面已更新/u
    )
  }

  const breakGlass = requireWorkflowTaskMutationParams(
    'complete',
    {
      ...base,
      break_glass: true,
      break_glass_reason: '  紧急补录  ',
      break_glass_expires_at: 1_800_000_000,
    },
    { requireIdempotencyKey: true }
  )
  assert.equal(breakGlass.break_glass_reason, '紧急补录')
  for (const invalid of [
    { ...base, break_glass: false, break_glass_reason: '孤立原因' },
    { ...base, break_glass_expires_at: 1_800_000_000 },
    {
      ...base,
      break_glass: true,
      break_glass_reason: '   ',
      break_glass_expires_at: 1_800_000_000,
    },
    {
      ...base,
      break_glass: true,
      break_glass_reason: '紧急补录',
      break_glass_expires_at: '1800000000',
    },
  ]) {
    assert.throws(
      () =>
        requireWorkflowTaskMutationParams('complete', invalid, {
          requireIdempotencyKey: true,
        }),
      /页面已更新/u
    )
  }
})

test('workflow task process decisions normalize exact numeric(20,6) approval intent', () => {
  const base = {
    task_id: 42,
    expected_version: 7,
    action_key: 'complete',
    payload: {
      process_decision: {
        reason: '  依据在制数量批准  ',
        approved_quantity: '00012.340000',
      },
    },
  }
  const normalized = requireWorkflowTaskMutationParams('complete', base)
  assert.deepEqual(normalized.payload.process_decision, {
    reason: '依据在制数量批准',
    approved_quantity: '12.34',
  })

  for (const processDecision of [
    null,
    {},
    { reason: '' },
    { reason: '同意', approved_quantity: 0 },
    { reason: '同意', approved_quantity: '0' },
    { reason: '同意', approved_quantity: '-1' },
    { reason: '同意', approved_quantity: '1e2' },
    { reason: '同意', approved_quantity: '100000000000000' },
    { reason: '同意', approved_quantity: '1.0000000' },
    { reason: '同意', unexpected: true },
  ]) {
    assert.throws(
      () =>
        requireWorkflowTaskMutationParams('complete', {
          ...base,
          payload: { process_decision: processDecision },
        }),
      /页面已更新/u
    )
  }
  for (const operation of ['block', 'reject', 'resume', 'urge']) {
    const params =
      operation === 'urge'
        ? {
            task_id: 42,
            expected_version: 7,
            action: 'urge_task',
            reason: '催办',
            payload: base.payload,
          }
        : {
            task_id: 42,
            expected_version: 7,
            action_key: operation,
            reason: '原因',
            payload: base.payload,
          }
    assert.throws(
      () => requireWorkflowTaskMutationParams(operation, params),
      /页面已更新/u
    )
  }
})

test('workflow task mutation keys and urge actions fail closed', () => {
  assert.equal(
    requireWorkflowTaskIdempotencyKey(` ${'界'.repeat(128)} `),
    '界'.repeat(128)
  )
  for (const invalidKey of ['', '   ', '界'.repeat(129), 42]) {
    assert.throws(
      () => requireWorkflowTaskIdempotencyKey(invalidKey),
      /页面已更新/u
    )
  }

  const base = {
    task_id: 9,
    expected_version: 3,
    idempotency_key: 'workflow-urge-9',
    reason: '请尽快处理',
  }
  assert.equal(
    requireWorkflowTaskMutationParams(
      'urge',
      { ...base, action: 'urge_task' },
      { requireIdempotencyKey: true }
    ).action,
    'urge_task'
  )
  for (const invalid of [
    base,
    { ...base, action: 'urge' },
    { ...base, action: ' urge_task ' },
    { ...base, action: '' },
    { ...base, action: 'urge_task', action_key: 'urge' },
    { ...base, action: 'urge_task', reason: null },
    { ...base, action: 'urge_task', reason: 42 },
  ]) {
    assert.throws(
      () =>
        requireWorkflowTaskMutationParams('urge', invalid, {
          requireIdempotencyKey: true,
        }),
      /页面已更新/u
    )
  }
})

test('workflow task assignment requires an explicit person or pool target', () => {
  const base = {
    task_id: 42,
    expected_version: 7,
    idempotency_key: 'workflow-assign-42',
    reason: '  原处理人请假  ',
  }
  const assigned = requireWorkflowTaskMutationParams(
    'assign',
    { ...base, assignee_id: 8 },
    { requireIdempotencyKey: true }
  )
  assert.equal(assigned.assignee_id, 8)
  assert.equal(assigned.reason, '原处理人请假')
  const pooled = requireWorkflowTaskMutationParams(
    'assign',
    { ...base, assignee_id: null },
    { requireIdempotencyKey: true }
  )
  assert.equal(pooled.assignee_id, null)

  for (const invalid of [
    base,
    { ...base, assignee_id: undefined },
    { ...base, assignee_id: 0 },
    { ...base, assignee_id: '8' },
    { ...base, assignee_id: 8, reason: '   ' },
    { ...base, assignee_id: 8, action_key: 'assign' },
    { ...base, assignee_id: 8, action: 'assign' },
    { ...base, assignee_id: 8, payload: {} },
  ]) {
    assert.throws(
      () =>
        requireWorkflowTaskMutationParams('assign', invalid, {
          requireIdempotencyKey: true,
        }),
      /页面已更新/u
    )
  }

  assert.notEqual(
    workflowTaskMutationSignature('assign', {
      ...base,
      assignee_id: 8,
    }),
    workflowTaskMutationSignature('assign', {
      ...base,
      assignee_id: 9,
    })
  )
  assert.notEqual(
    workflowTaskMutationSignature('assign', {
      ...base,
      assignee_id: 8,
    }),
    workflowTaskMutationSignature('assign', {
      ...base,
      assignee_id: null,
    })
  )
})

test('workflow task resume keeps the versioned contract with optional trimmed explanation', () => {
  const base = {
    task_id: 42,
    expected_version: 7,
    idempotency_key: 'workflow-resume-42',
    action_key: 'resume',
    reason: '  物料已补齐  ',
    payload: { surface_key: 'desktop_task_board' },
  }
  const normalized = requireWorkflowTaskMutationParams('resume', base, {
    requireIdempotencyKey: true,
  })
  assert.equal(normalized.reason, '物料已补齐')
  assert.equal(normalized.action_key, 'resume')

  const blank = requireWorkflowTaskMutationParams(
    'resume',
    { ...base, reason: '   ' },
    { requireIdempotencyKey: true }
  )
  assert.equal(Object.hasOwn(blank, 'reason'), false)
  assert.equal(blank.expected_version, 7)
  assert.throws(
    () =>
      requireWorkflowTaskMutationParams('resume', { ...base, reason: null }),
    /页面已更新/u
  )
})

test('workflow task semantic signature ignores transport copies but keeps business decisions', () => {
  const first = workflowTaskMutationSignature('complete', {
    task_id: 5,
    expected_version: 1,
    action_key: 'complete',
    payload: {
      feedback: '已通过',
      evidence_refs: ['proof-b', 'proof-a'],
      surface_key: 'mobile_role_tasks',
    },
  })
  const same = workflowTaskMutationSignature('complete', {
    task_id: 5,
    expected_version: 999,
    action_key: 'complete',
    payload: {
      feedback: '已通过',
      evidence_refs: ['proof-a', 'proof-b'],
      surface_key: 'desktop_task_board',
      entry_path: '/erp/task-board',
    },
  })
  const changed = workflowTaskMutationSignature('complete', {
    task_id: 5,
    expected_version: 1,
    action_key: 'complete',
    payload: { feedback: '需要复检', evidence_refs: ['proof-a'] },
  })
  assert.equal(first, same)
  assert.notEqual(first, changed)
})

test('workflow task semantic signature includes normalized process decisions', () => {
  const approved = workflowTaskMutationSignature('complete', {
    task_id: 5,
    expected_version: 1,
    action_key: 'complete',
    payload: {
      process_decision: {
        reason: '批准部分数量',
        approved_quantity: '12.5',
      },
      surface_key: 'mobile_role_tasks',
    },
  })
  const approvedSame = workflowTaskMutationSignature('complete', {
    task_id: 5,
    expected_version: 99,
    action_key: 'complete',
    payload: {
      process_decision: {
        reason: '批准部分数量',
        approved_quantity: '12.500000',
      },
      surface_key: 'desktop_task_board',
    },
  })
  const approvedChanged = workflowTaskMutationSignature('complete', {
    task_id: 5,
    expected_version: 1,
    action_key: 'complete',
    payload: {
      process_decision: {
        reason: '批准部分数量',
        approved_quantity: '11.5',
      },
    },
  })
  assert.equal(approved, approvedSame)
  assert.notEqual(approved, approvedChanged)
})

test('workflow task semantic signature matches the shared v1 intent vectors', () => {
  assert.equal(
    workflowTaskMutationIntentVectors.contract,
    'workflow.task-mutation/v1'
  )
  const signatures = new Map()

  for (const vector of workflowTaskMutationIntentVectors.vectors) {
    const signature = workflowTaskMutationSignature(
      vector.operation,
      vector.params
    )
    const intent = JSON.parse(signature)
    assert.deepEqual(intent.payload, vector.expected_payload, vector.name)
    signatures.set(vector.name, signature)
  }

  for (const relation of workflowTaskMutationIntentVectors.relations) {
    assert.equal(
      signatures.get(relation.left) === signatures.get(relation.right),
      relation.equal,
      relation.name
    )
  }
})
