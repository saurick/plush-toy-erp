import assert from 'node:assert/strict'
import test from 'node:test'
import { act } from 'react'
import { mobileTaskActions } from '../../../../scripts/test/mobileTaskActionHarness.mjs'

test('useMobileRoleTaskActions: rapid double submit runs one preflight and one action', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const preflight = Promise.withResolvers()
  const action = Promise.withResolvers()
  let preflightCalls = 0
  let actionCalls = 0
  let actionParams
  const harness = createHookHarness({
    preflight: async () => {
      preflightCalls += 1
      return preflight.promise
    },
    submit: async (params) => {
      actionCalls += 1
      actionParams = params
      return action.promise
    },
  })

  const initialView = await harness.render()
  let firstSubmit
  act(() => {
    firstSubmit = initialView.submitDetailAction()
  })
  let secondSubmit
  act(() => {
    secondSubmit = initialView.submitDetailAction()
  })

  let view = await harness.render()
  assert.equal(view.updatingID, 42)

  await act(async () => secondSubmit)
  assert.equal(preflightCalls, 1)
  assert.equal(actionCalls, 0)

  preflight.resolve(true)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(actionCalls, 1)
  assert.equal(actionParams.expected_version, 5)
  assert.match(actionParams.idempotency_key, /^wf:42:complete:/u)
  assert.deepEqual(actionParams.payload, {
    feedback: '已完成并核对',
    surface_key: 'mobile_role_tasks',
  })

  await act(async () => {
    action.resolve()
    await firstSubmit
  })
  view = await harness.render()
  assert.equal(view.updatingID, null)
  assert.deepEqual(harness.loadCalls, [42])
})

test('useMobileRoleTaskActions: one task cannot start a different action during preflight', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const preflight = Promise.withResolvers()
  let preflightCalls = 0
  let completeCalls = 0
  let urgeCalls = 0
  const harness = createHookHarness({
    preflight: async () => {
      preflightCalls += 1
      return preflight.promise
    },
    submit: async (_, method) => {
      if (method === 'urge_task') urgeCalls += 1
      else completeCalls += 1
    },
  })

  let view = await harness.render()
  let completeSubmit
  act(() => {
    completeSubmit = view.submitDetailAction()
  })
  harness.setDetailAction('urge')
  view = await harness.render()
  act(() => {
    view.updateDetailReason('请尽快处理')
  })
  view = await harness.render()

  let urgeSubmit
  act(() => {
    urgeSubmit = view.submitDetailAction()
  })
  await act(async () => urgeSubmit)
  assert.equal(preflightCalls, 1)
  assert.equal(completeCalls, 0)
  assert.equal(urgeCalls, 0)

  await act(async () => {
    preflight.resolve(true)
    await completeSubmit
  })
  assert.equal(completeCalls, 1)
  assert.equal(urgeCalls, 0)
})

test('useMobileRoleTaskActions: failed urge preflight releases lock for retry', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  let preflightCalls = 0
  let urgeCalls = 0
  let urgeParams
  const harness = createHookHarness({
    detailAction: 'urge',
    preflight: async () => {
      preflightCalls += 1
      return preflightCalls > 1
    },
    submit: async (params) => {
      urgeCalls += 1
      urgeParams = params
    },
  })

  let view = await harness.render()
  act(() => {
    view.updateDetailReason('请尽快处理')
  })
  view = await harness.render()

  await act(async () => view.submitDetailAction())
  view = await harness.render()
  assert.equal(view.urgingID, null)
  assert.equal(urgeCalls, 0)

  await act(async () => view.submitDetailAction())
  view = await harness.render()
  assert.equal(view.urgingID, null)
  assert.equal(preflightCalls, 2)
  assert.equal(urgeCalls, 1)
  assert.equal(urgeParams.expected_version, 5)
  assert.match(urgeParams.idempotency_key, /^wf:42:urge:/u)
  assert.deepEqual(urgeParams.payload, {
    surface_key: 'mobile_role_tasks',
  })
  assert.deepEqual(harness.loadCalls, [42])
})

test('useMobileRoleTaskActions: admin review scope never impersonates a role during urging', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  for (const activeRoleKey of ['all', 'boss', 'sales']) {
    let submitted
    const harness = createHookHarness({
      activeRoleKey,
      isAdminReview: true,
      detailAction: 'urge',
      submit: async (params) => {
        submitted = params
      },
    })
    let view = await harness.render()
    act(() => {
      view.updateDetailReason('请责任岗位跟进')
    })
    view = await harness.render()
    await act(async () => view.submitDetailAction())
    assert.equal(submitted.action, 'urge_task')
    assert.equal(submitted.task_id, 42)
    assert.equal(submitted.role_key, undefined)
  }
})

test('useMobileRoleTaskActions: unknown network result reuses frozen key and payload', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const submitted = []
  const networkError = Object.assign(new Error('network result unknown'), {
    isNetworkError: true,
  })
  const messages = { errors: [], successes: [], warnings: [] }
  const harness = createHookHarness({
    messages,
    submit: async (params) => {
      submitted.push(params)
      if (submitted.length <= 2) throw networkError
    },
  })

  let view = await harness.render()
  await act(async () => view.submitDetailAction())
  view = await harness.render()
  assert.equal(submitted.length, 2)
  assert.equal(submitted[0].idempotency_key, submitted[1].idempotency_key)
  assert.deepEqual(submitted[0], submitted[1])
  assert.deepEqual(submitted[0].payload, {
    feedback: '已完成并核对',
    surface_key: 'mobile_role_tasks',
  })
  assert.deepEqual(harness.loadCalls, [])
  assert.deepEqual(
    messages.warnings,
    [],
    '结果在常驻回执中呈现，不重复浮动提示'
  )
  assert.equal(view.actionReceipt.status, 'unknown')
  assert.match(
    view.actionReceipt.message,
    /网络中断.*尚未确认|网络中断.*暂未确认/u
  )

  await act(async () => view.submitDetailAction())
  assert.equal(submitted.length, 3)
  assert.equal(submitted[0].idempotency_key, submitted[2].idempotency_key)
  assert.deepEqual(submitted[0], submitted[2])
  assert.deepEqual(harness.loadCalls, [42])
})

test('useMobileRoleTaskActions: nine roles share transport, permission and stale recovery semantics', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const cases = [
    { roleKey: 'boss', error: { isNetworkError: true }, status: 'unknown' },
    { roleKey: 'sales', error: { httpStatus: 408 }, status: 'unknown' },
    { roleKey: 'purchase', error: { httpStatus: 503 }, status: 'unknown' },
    {
      roleKey: 'production',
      error: { httpStatus: 200, isInvalidResponse: true },
      status: 'unknown',
    },
    {
      roleKey: 'warehouse',
      error: { code: 40304, httpStatus: 403 },
      status: 'failed',
    },
    {
      roleKey: 'finance',
      error: { code: 40922, httpStatus: 200 },
      status: 'failed',
    },
    { roleKey: 'pmc', error: { isNetworkError: true }, status: 'unknown' },
    { roleKey: 'quality', error: { httpStatus: 408 }, status: 'unknown' },
    {
      roleKey: 'engineering',
      error: { httpStatus: 200, isInvalidResponse: true },
      status: 'unknown',
    },
  ]

  for (const scenario of cases) {
    const submitted = []
    const messages = { errors: [], successes: [], warnings: [] }
    const resultUnknown = scenario.status === 'unknown'
    const harness = createHookHarness({
      activeRoleKey: scenario.roleKey,
      receiptScopeKey: `${scenario.roleKey}|matrix`,
      messages,
      submit: async (params) => {
        submitted.push(params)
        const failureLimit = resultUnknown ? 2 : 1
        if (submitted.length <= failureLimit) {
          throw Object.assign(
            new Error(`${scenario.roleKey} failure`),
            scenario.error
          )
        }
        return {
          id: 42,
          owner_role_key: scenario.roleKey,
          task_name: `${scenario.roleKey} recovery task`,
          task_status_key: 'done',
          version: 6,
        }
      },
    })

    let view = await harness.render()
    await act(async () => view.submitDetailAction())
    view = await harness.render()
    assert.equal(view.actionReceipt.status, scenario.status, scenario.roleKey)
    assert.equal(view.detailReasonValue, '已完成并核对', scenario.roleKey)
    assert.deepEqual(harness.loadCalls, [], scenario.roleKey)

    await act(async () => view.submitDetailAction())
    view = await harness.render()
    assert.equal(view.actionReceipt.status, 'confirmed', scenario.roleKey)
    assert.equal(view.actionReceipt.task.owner_role_key, scenario.roleKey)
    assert.deepEqual(harness.loadCalls, [42], scenario.roleKey)
    if (resultUnknown) {
      assert.equal(
        new Set(submitted.map((params) => params.idempotency_key)).size,
        1,
        `${scenario.roleKey} unknown retry must reuse one intent`
      )
    } else {
      assert.equal(
        new Set(submitted.map((params) => params.idempotency_key)).size,
        2,
        `${scenario.roleKey} deterministic failure must start a new intent`
      )
    }
  }
})

test('useMobileRoleTaskActions: retained attempts never cross an access scope', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const submitted = []
  let preflightCalls = 0
  const networkError = Object.assign(new Error('network result unknown'), {
    isNetworkError: true,
  })
  const harness = createHookHarness({
    initialReason: '范围 A 完成反馈',
    receiptScopeKey: 'scope-a',
    submit: async (params) => {
      submitted.push(params)
      throw networkError
    },
    preflight: async () => {
      preflightCalls += 1
      return true
    },
  })

  let view = await harness.render()
  await act(async () => view.submitDetailAction())
  assert.equal(submitted.length, 2)
  assert.equal(preflightCalls, 1)

  harness.setReceiptScopeKey('scope-b')
  view = await harness.render()
  assert.equal(view.actionReceipt, null)
  assert.equal(view.detailReasonValue, '')
  act(() => {
    view.updateDetailReason('范围 A 完成反馈')
  })
  view = await harness.render()
  await act(async () => view.submitDetailAction())

  assert.equal(submitted.length, 4)
  assert.equal(preflightCalls, 2)
  assert.equal(submitted[0].idempotency_key, submitted[1].idempotency_key)
  assert.equal(submitted[2].idempotency_key, submitted[3].idempotency_key)
  assert.notEqual(submitted[0].idempotency_key, submitted[2].idempotency_key)
  assert.deepEqual(
    { ...submitted[0], idempotency_key: submitted[2].idempotency_key },
    submitted[2]
  )
  assert.equal(submitted[0].payload.feedback, '范围 A 完成反馈')
  assert.equal(submitted[2].payload.feedback, '范围 A 完成反馈')
})

test('useMobileRoleTaskActions: action failure restores idle state and allows retry', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  let actionCalls = 0
  const messages = { errors: [], successes: [], warnings: [] }
  const harness = createHookHarness({
    messages,
    submit: async () => {
      actionCalls += 1
      if (actionCalls === 1) {
        throw new Error('temporary failure')
      }
    },
  })

  let view = await harness.render()
  await act(async () => view.submitDetailAction())
  view = await harness.render()
  assert.equal(view.updatingID, null)
  assert.equal(actionCalls, 1)
  assert.deepEqual(harness.loadCalls, [])
  assert.deepEqual(messages.errors, [], '失败原因已在可恢复的回执中显示')
  assert.equal(view.actionReceipt.status, 'failed')
  assert.equal(view.actionReceipt.message, '更新任务状态失败，请稍后重试')

  await act(async () => view.submitDetailAction())
  view = await harness.render()
  assert.equal(view.updatingID, null)
  assert.equal(actionCalls, 2)
  assert.deepEqual(harness.loadCalls, [42])
  assert.deepEqual(harness.detailActionChanges, [null])
})

test('useMobileRoleTaskActions: successful status mutation clears drafts when refresh fails', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  let actionCalls = 0
  const messages = { errors: [], successes: [], warnings: [] }
  const harness = createHookHarness({
    detailAction: 'blocked',
    messages,
    submit: async () => {
      actionCalls += 1
    },
    loadTasks: async () => {
      throw Object.assign(new Error('refresh network failure'), {
        isNetworkError: true,
      })
    },
  })

  let view = await harness.render()
  act(() => {
    view.updateDetailReason('等待补齐资料')
  })
  view = await harness.render()
  await act(async () => view.submitDetailAction())

  view = await harness.render()
  assert.equal(actionCalls, 1)
  assert.equal(view.updatingID, null)
  assert.deepEqual(harness.loadCalls, [42])
  assert.deepEqual(harness.detailActionChanges, [null])
  assert.deepEqual(messages.errors, [])
  assert.deepEqual(messages.successes, [])
  assert.deepEqual(messages.warnings, ['操作已成功但列表刷新失败，请手动刷新'])

  harness.setDetailAction('blocked')
  view = await harness.render()
  assert.equal(view.detailReasonValue, '')
})

test('useMobileRoleTaskActions: successful urge clears its draft when refresh fails', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  let urgeCalls = 0
  const messages = { errors: [], successes: [], warnings: [] }
  const harness = createHookHarness({
    detailAction: 'urge',
    messages,
    submit: async () => {
      urgeCalls += 1
    },
    loadTasks: async () => {
      throw Object.assign(new Error('refresh network failure'), {
        isNetworkError: true,
      })
    },
  })

  let view = await harness.render()
  act(() => {
    view.updateDetailReason('请尽快处理')
  })
  view = await harness.render()
  await act(async () => view.submitDetailAction())

  view = await harness.render()
  assert.equal(urgeCalls, 1)
  assert.equal(view.urgingID, null)
  assert.deepEqual(harness.loadCalls, [42])
  assert.deepEqual(harness.detailActionChanges, [null])
  assert.deepEqual(messages.errors, [])
  assert.deepEqual(messages.successes, [])
  assert.deepEqual(messages.warnings, ['操作已成功但列表刷新失败，请手动刷新'])

  harness.setDetailAction('urge')
  view = await harness.render()
  assert.equal(view.detailReasonValue, '')
})

test('useMobileRoleTaskActions: different tasks do not block each other', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const firstPreflight = Promise.withResolvers()
  const secondAction = Promise.withResolvers()
  const preflightTaskIDs = []
  const actionTaskIDs = []
  const harness = createHookHarness({
    preflight: async ({ task_id }) => {
      preflightTaskIDs.push(task_id)
      if (task_id === 42) return firstPreflight.promise
      return true
    },
    submit: async ({ task_id: taskID }) => {
      actionTaskIDs.push(taskID)
      if (taskID === 43) await secondAction.promise
    },
  })

  let view = await harness.render()
  let firstSubmit
  act(() => {
    firstSubmit = view.submitDetailAction()
  })
  view = await harness.render()
  assert.equal(view.updatingID, 42)

  harness.setSelectedTask({ id: 43, owner_role_key: 'warehouse', version: 6 })
  view = await harness.render()
  act(() => {
    view.updateDetailReason('第二条任务已完成并核对')
  })
  view = await harness.render()
  let secondSubmit
  act(() => {
    secondSubmit = view.submitDetailAction()
  })
  view = await harness.render()
  assert.equal(view.updatingID, 43)

  await act(async () => {
    secondAction.resolve()
    await secondSubmit
  })
  assert.deepEqual(preflightTaskIDs, [42, 43])
  assert.deepEqual(actionTaskIDs, [43])

  harness.setSelectedTask({ id: 42, owner_role_key: 'warehouse', version: 5 })
  view = await harness.render()
  assert.equal(view.updatingID, 42)

  await act(async () => {
    firstPreflight.resolve(true)
    await firstSubmit
  })
  view = await harness.render()
  assert.equal(view.updatingID, null)
  assert.deepEqual(actionTaskIDs, [43, 42])
  assert.equal(harness.loadCalls.length, 2)
})

test('useMobileRoleTaskActions: task A completion does not clear task B action', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const firstPreflight = Promise.withResolvers()
  const harness = createHookHarness({
    preflight: async ({ task_id }) =>
      task_id === 42 ? firstPreflight.promise : true,
  })

  let view = await harness.render()
  let firstSubmit
  act(() => {
    firstSubmit = view.submitDetailAction()
  })

  const secondTask = { id: 43, owner_role_key: 'warehouse', version: 6 }
  harness.setSelectedTask(secondTask)
  view = await harness.render()
  await act(async () => view.handleTaskAction(secondTask, 'blocked'))
  view = await harness.render()
  act(() => {
    view.updateDetailReason('等待补齐资料')
  })

  await act(async () => {
    firstPreflight.resolve(true)
    await firstSubmit
  })

  assert.deepEqual(harness.detailActionChanges, ['blocked'])
  assert.deepEqual(harness.loadCalls, ['list'])
  const active = await harness.render()
  assert.equal(active.actionReceipt, null)
  assert.equal(active.selectedTaskReceipt, null)
  assert.equal(active.detailReasonValue, '等待补齐资料')
  harness.setSelectedTask({ id: 42, owner_role_key: 'warehouse', version: 5 })
  assert.equal((await harness.render()).selectedTaskReceipt.task.id, 42)
})

test('useMobileRoleTaskActions: ordinary completion accepts optional feedback like desktop', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  let actionCalls = 0
  const harness = createHookHarness({
    initialReason: '',
    submit: async () => {
      actionCalls += 1
      return { id: 42, task_status_key: 'done', version: 6 }
    },
  })
  const view = await harness.render()
  await act(async () => view.submitDetailAction())
  assert.equal(actionCalls, 1)
})

test('useMobileRoleTaskActions: pending task cannot open an empty receipt and preserves the action draft', async (t) => {
  const createHookHarness = await mobileTaskActions(t)
  const task = { id: 42, task_status_key: 'ready' }
  const harness = createHookHarness({
    selectedTask: task,
    detailAction: 'blocked',
    initialReason: '等待到料',
  })
  const pending = await harness.render()
  act(() => {
    pending.showTaskReceipt(task)
  })
  const view = await harness.render()
  assert.equal(view.actionReceipt, null)
  assert.equal(view.selectedTaskReceipt, null)
  assert.equal(view.detailReasonValue, '等待到料')
})
