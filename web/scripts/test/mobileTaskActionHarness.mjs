import { createElement } from 'react'
import { createReactTestHarness } from './reactRuntime.mjs'

// Exercise the real action, access guard and receipt contract. Only the
// transport and the notification sink are substituted for these scenarios.
export async function mobileTaskActions(t) {
  const ui = await createReactTestHarness(t)
  const [{ default: useActions }, { JsonRpc }, { message }] = await Promise.all(
    [
      import('../../src/erp/mobile/hooks/useMobileRoleTaskActions.js'),
      import('../../src/common/utils/jsonRpc.js'),
      import('../../src/common/utils/antdApp.js'),
    ]
  )
  let active
  let key = 0
  let current
  function Probe({ input }) {
    current = useActions(input)
    return null
  }
  const capture = (list) => (text) => active.messages?.[list].push(text)
  for (const [level, list] of [
    ['error', 'errors'],
    ['warning', 'warnings'],
    ['success', 'successes'],
  ]) {
    t.mock.method(message, level, capture(list))
  }
  t.mock.method(JsonRpc.prototype, 'call', async (method, params) => {
    const options = active
    if (method === 'explain_action_access') {
      const allowed = options.preflight ? await options.preflight(params) : true
      return {
        data: {
          source_access: {
            applicable: true,
            resolved: true,
            allowed: options.sourceAllowed ?? true,
          },
          actions: [{ action_key: params.action_key, allowed }],
        },
      }
    }
    const status = {
      complete_task_action: 'done',
      block_task_action: 'blocked',
      reject_task_action: 'rejected',
      resume_task_action: 'ready',
      urge_task: 'ready',
    }[method]
    if (!status) throw new Error(`Unexpected method: ${method}`)
    const result = await options.submit?.(params, method)
    const task =
      result === undefined
        ? {
            id: params.task_id,
            version: params.expected_version + 1,
            task_status_key: status,
            owner_role_key: options.activeRoleKey || 'warehouse',
            ...(method === 'urge_task'
              ? {
                  urge_count: 1,
                  last_urged_at: 1700000000,
                  last_urged_by: 7,
                  last_urged_by_role_key: 'warehouse',
                }
              : {}),
          }
        : result
    return { data: { task } }
  })
  return (options = {}) => {
    const instance = ++key
    const detailActionChanges = []
    const loadCalls = []
    let detailAction = options.detailAction || 'done'
    let { receiptScopeKey, accessScopeKey } = options
    let selectedTask = options.selectedTask || {
      id: 42,
      owner_role_key: 'warehouse',
      version: 5,
    }
    const props = {
      activeRoleKey: options.activeRoleKey || 'warehouse',
      isAdminReview: options.isAdminReview === true,
      initialAction: detailAction,
      initialActionReceipt: options.initialActionReceipt,
      initialActionTaskID: selectedTask.id,
      initialApprovedQuantity: options.initialApprovedQuantity || '',
      initialReason: Object.hasOwn(options, 'initialReason')
        ? options.initialReason
        : detailAction === 'done'
          ? '已完成并核对'
          : '',
      selectedTask,
      taskActionAccess: {
        canRun: (actionMode) =>
          options.allowedActionModes?.includes(actionMode) ?? true,
      },
      setDetailAction: (value) => {
        detailAction = value
        detailActionChanges.push(value)
      },
      setSelectedTaskID: () => {},
      loadTasks: async ({ canonicalTask, refreshList }) => {
        const taskID = refreshList ? 'list' : canonicalTask.id
        loadCalls.push(taskID)
        await options.loadTasks?.(taskID)
      },
    }

    return {
      detailActionChanges,
      loadCalls,
      async render() {
        const input = {
          ...props,
          detailAction,
          receiptScopeKey,
          accessScopeKey: accessScopeKey ?? receiptScopeKey ?? props.activeRoleKey,
          selectedTask,
        }
        active = options
        await ui.render(createElement(Probe, { key: instance, input }))
        return current
      },
      setDetailAction(value) {
        detailAction = value
      },
      setSelectedTask(nextTask) {
        selectedTask = nextTask
      },
      unmount: ui.unmount,
      setAccessScopeKey(nextScopeKey) {
        accessScopeKey = nextScopeKey
      },
      setReceiptScopeKey(nextScopeKey) {
        receiptScopeKey = nextScopeKey
      },
    }
  }
}
