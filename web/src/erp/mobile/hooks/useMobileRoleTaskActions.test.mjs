import assert from 'node:assert/strict'
import test from 'node:test'
import { act } from 'react'
import { mobileTaskActions } from '../../../../scripts/test/mobileTaskActionHarness.mjs'

test('useMobileRoleTaskActions: backend action projection is the local execution gate', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  let actionCalls = 0
  const messages = { errors: [], successes: [], warnings: [] }
  const harness = createHookHarness({
    allowedActionModes: ['urge'],
    messages,
    submit: async () => {
      actionCalls += 1
    },
  })

  const view = await harness.render()
  assert.equal(view.selectedCanComplete, false)
  assert.equal(view.selectedCanUrge, true)
  await act(async () => view.submitDetailAction())

  assert.equal(actionCalls, 0)
  assert.deepEqual(messages.warnings, ['当前岗位不能处理该任务'])
})

test('useMobileRoleTaskActions: resume accepts optional explanation and keeps versioned intent', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  for (const reason of ['', '资料已补齐，可以继续处理']) {
    const messages = { errors: [], successes: [], warnings: [] }
    const submitted = []
    const harness = createHookHarness({
      allowedActionModes: ['resume'],
      detailAction: 'resume',
      messages,
      submit: async (params) => {
        submitted.push(params)
      },
      selectedTask: {
        id: 42,
        owner_role_key: 'warehouse',
        task_status_key: 'blocked',
        version: 5,
      },
    })
    let view = await harness.render()
    act(() => {
      view.updateDetailReason(reason)
    })
    view = await harness.render()
    assert.equal(view.selectedCanResume, true)
    await act(async () => view.submitDetailAction())
    assert.equal(submitted.length, 1)
    assert.equal(submitted[0].task_id, 42)
    assert.equal(submitted[0].expected_version, 5)
    assert.equal(submitted[0].action_key, 'resume')
    assert.equal(submitted[0].reason || '', reason)
    assert.match(submitted[0].idempotency_key, /^wf:42:resume:/u)
    assert.deepEqual(submitted[0].payload, { surface_key: 'mobile_role_tasks' })
    assert.deepEqual(messages.warnings, [])
    assert.deepEqual(harness.loadCalls, [42])
  }
})

test('useMobileRoleTaskActions: confirmed response exposes the canonical task receipt', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const harness = createHookHarness({
    submit: async () => ({
      id: 42,
      owner_role_key: 'warehouse',
      task_name: '成品入库确认',
      task_status_key: 'done',
      version: 6,
    }),
  })

  let view = await harness.render()
  await act(async () => view.submitDetailAction())
  view = await harness.render()

  assert.equal(view.actionReceipt.status, 'confirmed')
  assert.equal(view.actionReceipt.action, 'done')
  assert.equal(view.actionReceipt.task.version, 6)
  assert.equal(view.actionReceipt.task.task_status_key, 'done')
})

test('useMobileRoleTaskActions: required completion feedback uses the canonical payload field', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const submitted = []
  const harness = createHookHarness({
    submit: async (params) => {
      submitted.push(params)
      return {
        id: 42,
        owner_role_key: 'warehouse',
        task_name: '成品入库确认',
        task_status_key: 'done',
        version: 6,
      }
    },
  })

  let view = await harness.render()
  act(() => {
    view.updateDetailReason('现场数量与单据一致')
  })
  view = await harness.render()
  await act(async () => view.submitDetailAction())
  view = await harness.render()

  assert.equal(Object.hasOwn(submitted[0], 'reason'), false)
  assert.equal(submitted[0].payload.feedback, '现场数量与单据一致')
  assert.equal(view.actionReceipt.status, 'confirmed')
  assert.equal(view.actionReceipt.feedback, '现场数量与单据一致')
  assert.equal(view.actionReceipt.reason, '')
})

test('useMobileRoleTaskActions: new actions do not copy historical evidence refs', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const submitted = []
  const harness = createHookHarness({
    selectedTask: {
      id: 42,
      mobile_action_evidence_refs: ['OLD-PHOTO-42'],
      owner_role_key: 'warehouse',
      version: 5,
    },
    submit: async (params) => {
      submitted.push(params)
      return {
        id: 42,
        mobile_action_evidence_refs: ['OLD-PHOTO-42'],
        owner_role_key: 'warehouse',
        task_status_key: 'done',
        version: 6,
      }
    },
  })

  let view = await harness.render()
  assert.deepEqual(view.savedEvidenceRefs, ['OLD-PHOTO-42'])
  await act(async () => view.submitDetailAction())
  view = await harness.render()

  assert.equal(Object.hasOwn(submitted[0].payload, 'evidence_refs'), false)
  assert.deepEqual(Array.from(view.actionReceipt.evidence_refs), [])
})

test('useMobileRoleTaskActions: followup completion is blocked when feedback is missing', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  let actionCalls = 0
  const messages = { errors: [], successes: [], warnings: [] }
  const harness = createHookHarness({
    initialReason: '',
    selectedTask: {
      id: 42,
      owner_role_key: 'warehouse',
      task_group: 'business_followup',
      version: 5,
    },
    messages,
    submit: async () => {
      actionCalls += 1
    },
  })

  const view = await harness.render()
  await act(async () => {
    assert.equal(await view.submitDetailAction(), false)
  })
  assert.equal(actionCalls, 0)
  assert.deepEqual(messages.warnings, ['请先填写完成反馈'])
})

test('useMobileRoleTaskActions: completed tasks open recorded history without fabricating a submission receipt', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const selectedTask = {
    id: 42,
    owner_role_key: 'warehouse',
    task_status_key: 'done',
    version: 6,
  }
  const harness = createHookHarness({ selectedTask })

  let view = await harness.render()
  assert.equal(view.selectedTaskReceipt.status, 'recorded')
  act(() => {
    assert.equal(view.showTaskReceipt(selectedTask).status, 'recorded')
  })

  view = await harness.render()
  assert.equal(view.actionReceipt.status, 'recorded')
  assert.equal(view.actionReceipt.feedback, '')
  assert.equal(view.actionReceipt.reason, '')
  assert.equal(view.actionReceiptRetryable, false)
})

test('useMobileRoleTaskActions: finished task receipts stay viewable without granting submission rights', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  for (const status of ['done', 'rejected', 'withdrawn']) {
    const task = { id: 42, task_status_key: status }
    const harness = createHookHarness({ selectedTask: task })
    const view = await harness.render()
    act(() => {
      assert.equal(view.showTaskReceipt(task).status, 'recorded')
    })
  }
})

test('useMobileRoleTaskActions: history receipt requires an exact account scope', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const receipt = {
    action: 'done',
    status: 'confirmed',
    task: { id: 42, task_status_key: 'done', version: 6 },
  }
  const missingScope = createHookHarness({
    initialActionReceipt: receipt,
    receiptScopeKey: 'warehouse|admin:9|yoyoosun|revision-1|ready',
  })
  assert.equal((await missingScope.render()).actionReceipt, null)

  const wrongAccount = createHookHarness({
    initialActionReceipt: {
      ...receipt,
      scope_key: 'warehouse|admin:8|yoyoosun|revision-1|ready',
    },
    receiptScopeKey: 'warehouse|admin:9|yoyoosun|revision-1|ready',
  })
  assert.equal((await wrongAccount.render()).actionReceipt, null)

  const sameAccount = createHookHarness({
    initialActionReceipt: {
      ...receipt,
      scope_key: 'warehouse|admin:9|yoyoosun|revision-1|ready',
    },
    receiptScopeKey: 'warehouse|admin:9|yoyoosun|revision-1|ready',
  })
  assert.equal((await sameAccount.render()).actionReceipt?.status, 'confirmed')
})

test('useMobileRoleTaskActions: scope changes isolate receipts and drafts for the same task id', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const scopeA = 'warehouse|account-a|revision-1'
  const harness = createHookHarness({
    detailAction: 'blocked',
    initialActionReceipt: {
      action: 'blocked',
      reason: '旧范围回执',
      scope_key: scopeA,
      status: 'confirmed',
      task: { id: 42, task_status_key: 'blocked', version: 6 },
    },
    receiptScopeKey: scopeA,
  })

  let view = await harness.render()
  act(() => {
    view.restoreActionDraft({
      action: 'blocked',
      reason: '旧范围草稿',
      taskID: 42,
    })
  })
  view = await harness.render()
  assert.equal(view.actionReceipt?.reason, '旧范围回执')
  assert.equal(view.detailReasonValue, '旧范围草稿')

  harness.setReceiptScopeKey('warehouse|account-b|revision-2')
  view = await harness.render()
  assert.equal(view.actionReceipt, null)
  assert.equal(view.detailReasonValue, '')
})

test('useMobileRoleTaskActions: restores a history draft for the exact task and action', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const harness = createHookHarness({ detailAction: 'blocked' })

  let view = await harness.render()
  act(() => {
    assert.equal(
      view.restoreActionDraft({
        action: 'blocked',
        reason: '等待现场确认',
        taskID: 42,
      }),
      true
    )
  })
  view = await harness.render()

  assert.equal(view.detailReasonValue, '等待现场确认')
})

test('useMobileRoleTaskActions: restores and submits authoritative production approval quantity', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const submitted = []
  const harness = createHookHarness({
    initialApprovedQuantity: '12.5',
    initialReason: '批准部分数量',
    selectedTask: {
      id: 42,
      owner_role_key: 'production',
      required_capability_key: 'production.exception.approve',
      version: 5,
    },
    submit: async (params) => {
      submitted.push(params)
      return {
        id: 42,
        owner_role_key: 'production',
        task_status_key: 'done',
        version: 6,
      }
    },
  })

  let view = await harness.render()
  assert.equal(view.detailApprovedQuantityValue, '12.5')
  act(() => {
    assert.equal(
      view.restoreActionDraft({
        action: 'done',
        approvedQuantity: '8.25',
        reason: '恢复审批草稿',
        taskID: 42,
      }),
      true
    )
  })
  view = await harness.render()
  assert.equal(view.detailApprovedQuantityValue, '8.25')
  assert.equal(view.detailReasonValue, '恢复审批草稿')

  await act(async () => view.submitDetailAction())
  assert.deepEqual(submitted[0].payload.process_decision, {
    reason: '恢复审批草稿',
    approved_quantity: '8.25',
  })
})

test('useMobileRoleTaskActions: missing canonical task stays visibly unconfirmed', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const keys = []
  const harness = createHookHarness({
    submit: async (params) => {
      keys.push(params.idempotency_key)
      return null
    },
  })

  let view = await harness.render()
  await act(async () => view.submitDetailAction())
  view = await harness.render()

  assert.equal(view.actionReceipt.status, 'unknown')
  assert.match(view.actionReceipt.message, /本次办理结果暂未确认/u)
  assert.equal(keys.length, 2)
  assert.match(keys[0], /^wf:42:complete:/u)
  assert.equal(keys[0], keys[1])
  assert.equal(view.detailReasonValue, '已完成并核对')
  assert.deepEqual(harness.loadCalls, [])
})

test('手机任务动作获准但来源不可读时保留填写内容且不写入', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const preflight = []
  let writes = 0
  const harness = createHookHarness({
    sourceAllowed: false,
    preflight: async (params) => {
      preflight.push(params)
      return true
    },
    submit: async () => {
      writes++
    },
  })
  const view = await harness.render()
  await act(async () => {
    assert.equal(await view.submitDetailAction(), false)
  })
  assert.deepEqual(preflight, [{ task_id: 42, action_key: 'complete' }])
  assert.equal(writes, 0)
  assert.deepEqual(harness.loadCalls, [])
  assert.equal((await harness.render()).detailReasonValue, '已完成并核对')
})
