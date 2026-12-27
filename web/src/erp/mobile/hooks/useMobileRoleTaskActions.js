import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AUTH_SCOPE, getToken } from '@/common/auth/auth'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import {
  blockWorkflowTaskAction,
  completeWorkflowTaskAction,
  rejectWorkflowTaskAction,
  resumeWorkflowTaskAction,
  urgeWorkflowTask,
} from '../../api/workflowApi.mjs'
import {
  buildMobileTaskView,
  buildMobileTaskActionPayload,
  normalizeMobileActionEvidenceRefs,
} from '../../utils/mobileTaskView.mjs'
import {
  getMobileTaskActionReasonDraftKey,
  normalizeMobileTaskActionKey,
  requiresMobileActionFeedback,
  resolveMobileTaskActionReason,
  resolveMobileUrgeAction,
} from '../utils/mobileRoleTaskModel.mjs'
import { verifyWorkflowTaskActionAccessBeforeSubmit } from '../../utils/workflowTaskActionSubmitGuard.mjs'
import {
  createTaskMutationAttemptStore,
  createTaskMutationInFlightGuard,
  isWorkflowTaskMutationResultUnknown,
  verifyNewWorkflowTaskMutationAttempt,
} from '../../utils/workflowTaskMutation.mjs'
import {
  isWorkflowProcessDecisionTask,
  workflowTaskAllowsApprovedQuantity,
  workflowTaskActionRequiresReason,
} from '../../utils/workflowTaskActionContract.mjs'
import { getWorkflowTaskReceiptOutcome, WORKFLOW_TASK_RECEIPT_OUTCOMES } from '../../utils/workflowTaskReceipt.mjs'
import { retainWorkflowTaskIdentity } from '../../utils/workflowTaskIdentity.mjs'

function resolveWorkflowTaskActionMode(action = '') {
  if (action === 'done') return 'complete'
  if (action === 'blocked') return 'block'
  if (action === 'rejected') return 'reject'
  if (action === 'resume') return 'resume'
  if (action === 'urge') return 'urge'
  return ''
}

function buildMobileWorkflowActionPayload({ feedback, processDecision }) {
  return {
    ...buildMobileTaskActionPayload({ feedback }),
    ...(processDecision ? { process_decision: processDecision } : {}),
  }
}

const MOBILE_TASK_RECEIPT_STATUSES = new Set(Object.values(WORKFLOW_TASK_RECEIPT_OUTCOMES))
const MOBILE_TASK_RECEIPT_ACTIONS = new Set([
  'done',
  'blocked',
  'rejected',
  'resume',
  'urge',
])

function normalizeMobileTaskReceipt(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const status = String(value.status || '').trim()
  const action = normalizeMobileTaskActionKey(value.action)
  const task =
    value.task && typeof value.task === 'object' && !Array.isArray(value.task)
      ? value.task
      : null
  if (
    !MOBILE_TASK_RECEIPT_STATUSES.has(status) ||
    (status !== 'recorded' && !MOBILE_TASK_RECEIPT_ACTIONS.has(action)) ||
    !String(task?.id || '').trim()
  ) {
    return null
  }
  return {
    action,
    evidence_refs: normalizeMobileActionEvidenceRefs(value.evidence_refs),
    feedback: String(value.feedback || '').trim(),
    message: String(value.message || '').trim(),
    reason: String(value.reason || '').trim(),
    scope_key: String(value.scope_key || '').trim(),
    status,
    ...(value.statusLabel
      ? { statusLabel: String(value.statusLabel).trim() }
      : {}),
    task,
  }
}

function recordedTaskReceipt(task, scopeKey) {
  const status = getWorkflowTaskReceiptOutcome({ task })
  return status ? normalizeMobileTaskReceipt({ status, task, scope_key: scopeKey }) : null
}

function mobileTaskReceiptKey(scopeKey, task) {
  const taskID = String(task?.id || '').trim()
  return taskID ? `${String(scopeKey || '').trim()}::${taskID}` : ''
}

function mobileTaskScopedValueKey(scopeKey, taskID) {
  const normalizedTaskID = String(taskID || '').trim()
  return normalizedTaskID
    ? `${String(scopeKey || '').trim()}::${normalizedTaskID}`
    : ''
}

function mobileTaskScopedReasonDraftKey(scopeKey, task, action) {
  const draftKey = getMobileTaskActionReasonDraftKey(task, action)
  return draftKey ? `${String(scopeKey || '').trim()}::${draftKey}` : ''
}

function resolveScopedMobileTaskActionReason({
  scopeKey,
  task,
  action,
  reasonDrafts,
}) {
  const draftKey = getMobileTaskActionReasonDraftKey(task, action)
  const scopedDraftKey = mobileTaskScopedReasonDraftKey(scopeKey, task, action)
  return resolveMobileTaskActionReason({
    task,
    action,
    reasonDrafts:
      draftKey && scopedDraftKey && Object.hasOwn(reasonDrafts, scopedDraftKey)
        ? { [draftKey]: reasonDrafts[scopedDraftKey] }
        : {},
  })
}

export default function useMobileRoleTaskActions({
  activeRoleKey,
  isAdminReview = false,
  initialAction = '',
  initialActionReceipt = null,
  initialActionTaskID = null,
  initialApprovedQuantity = '',
  initialReason = '',
  selectedTask,
  taskActionAccess,
  detailAction,
  receiptScopeKey = activeRoleKey,
  accessScopeKey,
  setDetailAction,
  setSelectedTaskID,
  loadTasks,
}) {
  const normalizedReceiptScopeKey = String(
    receiptScopeKey || activeRoleKey || ''
  ).trim()
  const [updatingTaskIDs, setUpdatingTaskIDs] = useState(() => new Set())
  const [urgingTaskIDs, setUrgingTaskIDs] = useState(() => new Set())
  const normalizedInitialAction = normalizeMobileTaskActionKey(initialAction)
  const normalizedInitialTaskID = Number(initialActionTaskID || 0)
  const normalizedInitialApprovedQuantity = String(
    initialApprovedQuantity || ''
  )
  const normalizedInitialReason = String(initialReason || '')
  const [taskActionReasonDrafts, setTaskActionReasonDrafts] = useState(() => {
    if (
      normalizedInitialTaskID <= 0 ||
      !normalizedInitialAction ||
      normalizedInitialAction === 'urge' ||
      !normalizedInitialReason
    ) {
      return {}
    }
    const initialDraftKey = mobileTaskScopedReasonDraftKey(
      normalizedReceiptScopeKey,
      { id: normalizedInitialTaskID },
      normalizedInitialAction
    )
    return {
      [initialDraftKey]: normalizedInitialReason,
    }
  })
  const [taskApprovedQuantityDrafts, setTaskApprovedQuantityDrafts] = useState(
    () =>
      normalizedInitialTaskID > 0 &&
      normalizedInitialAction === 'done' &&
      normalizedInitialApprovedQuantity
        ? {
            [mobileTaskScopedValueKey(
              normalizedReceiptScopeKey,
              normalizedInitialTaskID
            )]: normalizedInitialApprovedQuantity,
          }
        : {}
  )
  const [urgeReasonByTaskID, setUrgeReasonByTaskID] = useState(() =>
    normalizedInitialTaskID > 0 &&
    normalizedInitialAction === 'urge' &&
    normalizedInitialReason
      ? {
          [mobileTaskScopedValueKey(
            normalizedReceiptScopeKey,
            normalizedInitialTaskID
          )]: normalizedInitialReason,
        }
      : {}
  )
  const initialReceiptCandidate =
    normalizeMobileTaskReceipt(initialActionReceipt)
  const scopedInitialReceipt =
    initialReceiptCandidate &&
    initialReceiptCandidate.scope_key === normalizedReceiptScopeKey
      ? {
          ...initialReceiptCandidate,
          scope_key: normalizedReceiptScopeKey,
        }
      : null
  const normalizedInitialReceipt = scopedInitialReceipt
    ? {
        ...scopedInitialReceipt,
        message:
          scopedInitialReceipt.status === 'unknown'
            ? '上次提交结果尚未确认。为避免重复办理，请返回列表刷新核对后再处理。'
            : scopedInitialReceipt.status === 'failed'
              ? `上次操作未完成。${scopedInitialReceipt.message || '请返回列表重新进入任务后再试。'}`
              : scopedInitialReceipt.message,
      }
    : null
  const [actionReceipt, setActionReceipt] = useState(
    () => normalizedInitialReceipt
  )
  const [taskReceiptsByKey, setTaskReceiptsByKey] = useState(() => {
    const key = mobileTaskReceiptKey(
      normalizedReceiptScopeKey,
      normalizedInitialReceipt?.task
    )
    return key ? { [key]: normalizedInitialReceipt } : {}
  })
  const [retryableReceipts, setRetryableReceipts] = useState(() => new Map())
  // 权限换代后，迟到的操作即使切回原账号也不能恢复。普通筛选则共用锁和原幂等键。
  // 凭据只作内存比对，不能在原权限资料重绘时把旧表单绑定到新凭据。
  const access = useMemo(() => {
    const sessionToken = getToken(AUTH_SCOPE.ADMIN)
    return {
      key: accessScopeKey,
      matchesSession: () => getToken(AUTH_SCOPE.ADMIN) === sessionToken,
      inFlight: createTaskMutationInFlightGuard(),
      attempts: createTaskMutationAttemptStore(),
    }
  }, [accessScopeKey])
  const currentView = useRef(null)
  useLayoutEffect(() => {
    currentView.current = { access, scope: normalizedReceiptScopeKey, loadTasks }
    return () => { currentView.current = null }
  }, [access, normalizedReceiptScopeKey, loadTasks])
  useLayoutEffect(() => {
    const reset = (keys) => keys.size ? new Set() : keys
    setUpdatingTaskIDs(reset)
    setUrgingTaskIDs(reset)
    setRetryableReceipts((receipts) => receipts.size ? new Map() : receipts)
  }, [access])

  const isCurrentAccess = () =>
    Boolean(access.key) && currentView.current?.access === access && access.matchesSession()
  const isCurrentView = () =>
    isCurrentAccess() &&
    currentView.current.scope === normalizedReceiptScopeKey &&
    selectedTaskIDRef.current === selectedTask?.id
  const canStart = () => {
    if (isCurrentAccess()) return true
    if (currentView.current?.access === access) {
      message.warning('登录信息已变化，请刷新页面后重新确认权限')
    }
    return false
  }
  const warnIfCurrent = (text) => {
    if (isCurrentView()) message.warning(text)
  }
  const errorIfCurrent = (text) => {
    if (isCurrentView()) message.error(text)
  }
  const refreshAfterSuccess = async (confirmedTask) => {
    if (!isCurrentAccess()) return
    try {
      // 过滤条件已改变时只重读新列表，不能将旧来源任务灌入新选择。
      await currentView.current.loadTasks(
        isCurrentView() ? { canonicalTask: confirmedTask } : { refreshList: true }
      )
    } catch {
      warnIfCurrent('操作已成功但列表刷新失败，请手动刷新')
    }
  }

  const selectedTaskIDRef = useRef(selectedTask?.id ?? null)
  const detailActionRef = useRef(detailAction)
  selectedTaskIDRef.current = selectedTask?.id ?? null
  detailActionRef.current = detailAction

  const publishActionReceipt = (value) => {
    if (!isCurrentAccess()) return null
    const normalized = normalizeMobileTaskReceipt({
      ...value,
      scope_key: normalizedReceiptScopeKey,
    })
    if (!normalized) return null
    if (isCurrentView()) setActionReceipt(normalized)
    const key = mobileTaskReceiptKey(normalizedReceiptScopeKey, normalized.task)
    if (key) {
      setTaskReceiptsByKey((current) => ({
        ...current,
        [key]: normalized,
      }))
      // 每个任务只有最新一次未完成的回执能重试，换筛选后不能用旧回执另发一次。
      setRetryableReceipts((current) => {
        const next = new Map(current)
        if (normalized.status === 'confirmed') {
          next.delete(normalized.task.id)
        } else {
          next.set(normalized.task.id, normalized)
        }
        return next
      })
    }
    return normalized
  }

  const canRunMobileTaskAction = (task, action) => {
    const actionMode = resolveWorkflowTaskActionMode(action)
    const accessMatchesTask =
      Number(task?.id) === Number(selectedTask?.id) &&
      Number(task?.version) === Number(selectedTask?.version)
    return Boolean(
      actionMode &&
        accessMatchesTask &&
        taskActionAccess?.canRun?.(actionMode) === true
    )
  }

  const moveTask = async (task, taskStatusKey) => {
    if (!canStart()) return false
    const taskID = task?.id ?? null
    const mutationInFlight = access.inFlight
    const mutationAttempts = access.attempts
    const inFlightLease = mutationInFlight.acquire(
      Number.isSafeInteger(taskID) && taskID > 0
        ? `task:${taskID}`
        : ''
    )
    if (!inFlightLease) return false
    setUpdatingTaskIDs((current) => {
      const next = new Set(current)
      next.add(taskID)
      return next
    })
    try {
      const taskOperationKey = mobileTaskScopedValueKey(
        normalizedReceiptScopeKey,
        taskID
      )
      const actionInput = String(
        resolveScopedMobileTaskActionReason({
          scopeKey: normalizedReceiptScopeKey,
          task,
          action: taskStatusKey,
          reasonDrafts: taskActionReasonDrafts,
        })
      ).trim()
      const processDecisionRequired =
        taskStatusKey === 'done' && isWorkflowProcessDecisionTask(task)
      const completionFeedbackRequired =
        !processDecisionRequired && requiresMobileActionFeedback(taskStatusKey)
      const completionFeedback = completionFeedbackRequired ? actionInput : ''
      const actionReason = completionFeedbackRequired ? '' : actionInput
      const reasonRequired = !completionFeedbackRequired && workflowTaskActionRequiresReason(task, taskStatusKey)
      if (completionFeedbackRequired && workflowTaskActionRequiresReason(task, taskStatusKey) && !actionInput) {
        message.warning('请先填写完成反馈')
        return false
      }
      if (reasonRequired && !actionReason) {
        message.warning(
          '请先填写阻塞或退回原因'
        )
        return false
      }
      const approvedQuantity = String(
        taskApprovedQuantityDrafts[taskOperationKey] || ''
      ).trim()
      const processDecision = processDecisionRequired
        ? {
            reason: actionReason,
            ...(approvedQuantity
              ? { approved_quantity: approvedQuantity }
              : {}),
          }
        : null
      const payload = buildMobileWorkflowActionPayload({
        feedback: completionFeedback,
        processDecision,
      })
      const actionParams = {
        task_id: task.id,
        expected_version: task.version,
        ...(actionReason ? { reason: actionReason } : {}),
        payload,
      }
      const actionMode = resolveWorkflowTaskActionMode(taskStatusKey)
      const mutate =
        taskStatusKey === 'done'
          ? completeWorkflowTaskAction
          : taskStatusKey === 'blocked'
            ? blockWorkflowTaskAction
            : taskStatusKey === 'rejected'
              ? rejectWorkflowTaskAction
              : taskStatusKey === 'resume'
                ? resumeWorkflowTaskAction
                : null
      if (!mutate) {
        throw new Error('当前处理方式暂不可用，请重新选择')
      }
      const scope = `${task.id}:${actionMode}`
      const params = {
        ...actionParams,
        action_key: actionMode,
      }
      const accessVerified = await verifyNewWorkflowTaskMutationAttempt({
        attemptStore: mutationAttempts,
        scope,
        operation: actionMode,
        params,
        verify: async () => {
          if (!canRunMobileTaskAction(task, taskStatusKey)) {
            message.warning('当前岗位不能处理该任务')
            return false
          }
          return verifyWorkflowTaskActionAccessBeforeSubmit({
            task,
            actionKey: actionMode,
            reason: actionReason,
            onWarning: warnIfCurrent,
            onError: errorIfCurrent,
          })
        },
      })
      if (!accessVerified || !isCurrentAccess()) return false
      let canonicalTask
      try {
        canonicalTask = await mutationAttempts.run({
          scope,
          canRetry: isCurrentAccess,
          operation: actionMode,
          mutate,
          params,
        })
      } catch (error) {
        if (!isCurrentAccess()) return false
        if (isWorkflowTaskMutationResultUnknown(error)) {
          const receipt = publishActionReceipt({
            action: taskStatusKey,
            evidence_refs: [],
            feedback: completionFeedback,
            message:
              '网络中断，本次办理结果暂未确认。已填写内容已保留，可继续确认。',
            reason: actionReason,
            status: 'unknown',
            task,
          })
          if (!receipt) warnIfCurrent('提交结果暂未确认，已保留填写内容，可直接重试')
        } else {
          const errorMessage = getActionErrorMessage(
            error,
            '更新任务状态失败，请稍后重试'
          )
          const receipt = publishActionReceipt({
            action: taskStatusKey,
            evidence_refs: [],
            feedback: completionFeedback,
            message: errorMessage,
            reason: actionReason,
            status: 'failed',
            task,
          })
          if (!receipt) errorIfCurrent(errorMessage)
        }
        return false
      }
      if (!isCurrentAccess()) return false
      const confirmedTask =
        canonicalTask && typeof canonicalTask === 'object'
          ? buildMobileTaskView(retainWorkflowTaskIdentity(task, canonicalTask))
          : null
      publishActionReceipt({
        action: taskStatusKey,
        evidence_refs: [],
        feedback: completionFeedback,
        message: confirmedTask
          ? ''
          : '办理已返回，但没有取得可确认的任务信息，请刷新任务列表核对。',
        reason: actionReason,
        status: confirmedTask ? 'confirmed' : 'unknown',
        task: confirmedTask || task,
      })
      setTaskActionReasonDrafts((current) => {
        const next = { ...current }
        const draftKey = mobileTaskScopedReasonDraftKey(
          normalizedReceiptScopeKey,
          task,
          taskStatusKey
        )
        if (draftKey) {
          delete next[draftKey]
        }
        return next
      })
      if (processDecisionRequired) {
        setTaskApprovedQuantityDrafts((current) => {
          if (!Object.hasOwn(current, taskOperationKey)) return current
          const next = { ...current }
          delete next[taskOperationKey]
          return next
        })
      }
      refreshAfterSuccess(confirmedTask)
      return true
    } catch (error) {
      errorIfCurrent(
        getActionErrorMessage(error, '更新任务状态失败，请稍后重试')
      )
      return false
    } finally {
      mutationInFlight.release(inFlightLease)
      if (currentView.current?.access === access) {
        setUpdatingTaskIDs((current) => {
          const next = new Set(current)
          next.delete(taskID)
          return next
        })
      }
    }
  }

  const urgeTask = async (task) => {
    if (!canStart()) return false
    const taskID = task?.id ?? null
    const mutationInFlight = access.inFlight
    const mutationAttempts = access.attempts
    const inFlightLease = mutationInFlight.acquire(
      Number.isSafeInteger(taskID) && taskID > 0
        ? `task:${taskID}`
        : ''
    )
    if (!inFlightLease) return false
    setUrgingTaskIDs((current) => {
      const next = new Set(current)
      next.add(taskID)
      return next
    })
    try {
      const scopedTaskKey = mobileTaskScopedValueKey(
        normalizedReceiptScopeKey,
        task.id
      )
      const reason = String(urgeReasonByTaskID[scopedTaskKey] || '').trim()
      const mobileActionPayload = buildMobileTaskActionPayload()
      const scope = `${task.id}:urge`
      const operation = 'urge'
      const params = {
        task_id: task.id,
        expected_version: task.version,
        action: isAdminReview ? 'urge_task' : resolveMobileUrgeAction(activeRoleKey, task),
        reason,
        payload: mobileActionPayload,
      }
      const accessVerified = await verifyNewWorkflowTaskMutationAttempt({
        attemptStore: mutationAttempts,
        scope,
        operation,
        params,
        verify: async () => {
          if (!canRunMobileTaskAction(task, operation)) {
            message.warning('当前岗位不能催办该任务')
            return false
          }
          return verifyWorkflowTaskActionAccessBeforeSubmit({
            task,
            actionKey: operation,
            reason,
            onWarning: warnIfCurrent,
            onError: errorIfCurrent,
          })
        },
      })
      if (!accessVerified || !isCurrentAccess()) return false
      let canonicalTask
      try {
        canonicalTask = await mutationAttempts.run({
          scope,
          canRetry: isCurrentAccess,
          operation,
          mutate: urgeWorkflowTask,
          params,
        })
      } catch (error) {
        if (!isCurrentAccess()) return false
        if (isWorkflowTaskMutationResultUnknown(error)) {
          const receipt = publishActionReceipt({
            action: 'urge',
            evidence_refs: [],
            message: '网络中断，催办结果尚未确认。本次原因已保留，可继续确认。',
            reason,
            status: 'unknown',
            task,
          })
          if (!receipt) warnIfCurrent('催办结果暂未确认，已保留本次操作，可直接重试')
        } else {
          const errorMessage = getActionErrorMessage(
            error,
            '催办失败，请稍后重试'
          )
          const receipt = publishActionReceipt({
            action: 'urge',
            evidence_refs: [],
            message: errorMessage,
            reason,
            status: 'failed',
            task,
          })
          if (!receipt) errorIfCurrent(errorMessage)
        }
        return false
      }
      if (!isCurrentAccess()) return false
      const confirmedTask =
        canonicalTask && typeof canonicalTask === 'object'
          ? buildMobileTaskView(retainWorkflowTaskIdentity(task, canonicalTask))
          : null
      publishActionReceipt({
        action: 'urge',
        evidence_refs: [],
        message: confirmedTask
          ? ''
          : '催办已返回，但没有取得可确认的任务信息，请刷新任务列表核对。',
        reason,
        status: confirmedTask ? 'confirmed' : 'unknown',
        task: confirmedTask || task,
      })
      setUrgeReasonByTaskID((current) => {
        const next = { ...current }
        delete next[scopedTaskKey]
        return next
      })
      refreshAfterSuccess(confirmedTask)
      return true
    } catch (error) {
      errorIfCurrent(getActionErrorMessage(error, '催办失败，请稍后重试'))
      return false
    } finally {
      mutationInFlight.release(inFlightLease)
      if (currentView.current?.access === access) {
        setUrgingTaskIDs((current) => {
          const next = new Set(current)
          next.delete(taskID)
          return next
        })
      }
    }
  }

  const handleTaskAction = async (task, action) => {
    selectedTaskIDRef.current = task.id
    setSelectedTaskID(task.id)
    if (['done', 'blocked', 'rejected', 'resume', 'urge'].includes(action)) {
      if (!canRunMobileTaskAction(task, action)) {
        message.warning('当前岗位不能处理该任务')
        return
      }
      detailActionRef.current = action
      setDetailAction(action)
      return
    }
    detailActionRef.current = null
    setDetailAction(null)
    await moveTask(task, action)
  }

  const submitDetailAction = async (submission = {}) => {
    if (!selectedTask || !detailAction) return
    const requestedAction = normalizeMobileTaskActionKey(
      submission?.action || detailAction
    )
    const currentAction = normalizeMobileTaskActionKey(detailAction)
    if (!requestedAction || requestedAction !== currentAction) {
      message.warning('处理方式已变化，请重新选择后提交')
      return false
    }
    const submittedTaskID = selectedTask.id
    const submittedAction = requestedAction
    const actionCompleted =
      submittedAction === 'urge'
        ? await urgeTask(selectedTask)
        : await moveTask(selectedTask, submittedAction)
    if (
      actionCompleted &&
      isCurrentView() &&
      selectedTaskIDRef.current === submittedTaskID &&
      detailActionRef.current === submittedAction
    ) {
      detailActionRef.current = null
      setDetailAction(null)
    }
    return actionCompleted
  }

  const selectedCanBlock = selectedTask
    ? canRunMobileTaskAction(selectedTask, 'blocked')
    : false
  const selectedCanComplete = selectedTask
    ? canRunMobileTaskAction(selectedTask, 'done')
    : false
  const selectedCanReject = selectedTask
    ? canRunMobileTaskAction(selectedTask, 'rejected')
    : false
  const selectedCanResume = selectedTask
    ? canRunMobileTaskAction(selectedTask, 'resume')
    : false
  const selectedCanOperate =
    selectedCanBlock ||
    selectedCanComplete ||
    selectedCanReject ||
    selectedCanResume
  const selectedCanUrge = selectedTask
    ? canRunMobileTaskAction(selectedTask, 'urge')
    : false
  const selectedTaskScopedKey = selectedTask
    ? mobileTaskScopedValueKey(normalizedReceiptScopeKey, selectedTask.id)
    : ''
  const detailReasonValue = selectedTask
    ? detailAction === 'urge'
      ? urgeReasonByTaskID[selectedTaskScopedKey] || ''
      : resolveScopedMobileTaskActionReason({
          scopeKey: normalizedReceiptScopeKey,
          task: selectedTask,
          action: detailAction,
          reasonDrafts: taskActionReasonDrafts,
        })
    : ''
  const detailApprovedQuantityValue =
    selectedTask &&
    detailAction === 'done' &&
    workflowTaskAllowsApprovedQuantity(selectedTask)
      ? taskApprovedQuantityDrafts[selectedTaskScopedKey] || ''
      : ''
  const savedEvidenceRefs = selectedTask
    ? normalizeMobileActionEvidenceRefs(
        selectedTask.mobile_action_evidence_refs
      )
    : []
  const updatingID =
    selectedTask && updatingTaskIDs.has(selectedTask.id)
      ? selectedTask.id
      : null
  const urgingID =
    selectedTask && urgingTaskIDs.has(selectedTask.id)
      ? selectedTask.id
      : null

  const updateDetailReason = (value) => {
    if (!selectedTask) return
    if (detailAction === 'urge') {
      setUrgeReasonByTaskID((current) => ({
        ...current,
        [selectedTaskScopedKey]: value,
      }))
      return
    }
    const draftKey = mobileTaskScopedReasonDraftKey(
      normalizedReceiptScopeKey,
      selectedTask,
      normalizeMobileTaskActionKey(detailAction)
    )
    if (!draftKey) return
    setTaskActionReasonDrafts((current) => ({
      ...current,
      [draftKey]: value,
    }))
  }

  const updateDetailApprovedQuantity = (value) => {
    if (
      !selectedTask ||
      detailAction !== 'done' ||
      !workflowTaskAllowsApprovedQuantity(selectedTask)
    ) {
      return
    }
    setTaskApprovedQuantityDrafts((current) => ({
      ...current,
      [selectedTaskScopedKey]: value,
    }))
  }

  const restoreActionDraft = useCallback(
    ({ taskID, action, approvedQuantity = '', reason = '' } = {}) => {
      const normalizedTaskID = Number(taskID || 0)
      const normalizedAction = normalizeMobileTaskActionKey(action)
      if (
        !Number.isSafeInteger(normalizedTaskID) ||
        normalizedTaskID <= 0 ||
        !MOBILE_TASK_RECEIPT_ACTIONS.has(normalizedAction)
      ) {
        return false
      }
      const normalizedReason = String(reason || '')
      const scopedTaskKey = mobileTaskScopedValueKey(
        normalizedReceiptScopeKey,
        normalizedTaskID
      )
      if (normalizedAction === 'urge') {
        setUrgeReasonByTaskID((current) => ({
          ...current,
          [scopedTaskKey]: normalizedReason,
        }))
      } else {
        const draftKey = mobileTaskScopedReasonDraftKey(
          normalizedReceiptScopeKey,
          { id: normalizedTaskID },
          normalizedAction
        )
        setTaskActionReasonDrafts((current) => ({
          ...current,
          [draftKey]: normalizedReason,
        }))
      }
      if (normalizedAction === 'done') {
        setTaskApprovedQuantityDrafts((current) => ({
          ...current,
          [scopedTaskKey]: String(approvedQuantity || ''),
        }))
      }
      return true
    },
    [normalizedReceiptScopeKey]
  )

  const appendQuickReason = (value) => {
    const nextValue = detailReasonValue
      ? `${detailReasonValue}；${value}`
      : value
    updateDetailReason(nextValue)
  }

  const clearActionReceipt = useCallback(() => setActionReceipt(null), [])

  const restoreActionReceipt = useCallback(
    (receipt) => {
      const normalized = normalizeMobileTaskReceipt(receipt)
      if (!normalized || normalized.scope_key !== normalizedReceiptScopeKey) {
        setActionReceipt(null)
        return null
      }
      const scopedReceipt = {
        ...normalized,
        scope_key: normalizedReceiptScopeKey,
      }
      setActionReceipt(scopedReceipt)
      const key = mobileTaskReceiptKey(
        normalizedReceiptScopeKey,
        scopedReceipt.task
      )
      if (key) {
        setTaskReceiptsByKey((current) => ({
          ...current,
          [key]: scopedReceipt,
        }))
      }
      return scopedReceipt
    },
    [normalizedReceiptScopeKey]
  )

  const showTaskReceipt = useCallback(
    (task) => {
      const key = mobileTaskReceiptKey(normalizedReceiptScopeKey, task)
      const receipt = key ? taskReceiptsByKey[key] || recordedTaskReceipt(task, normalizedReceiptScopeKey) : null
      if (!receipt) return null
      setActionReceipt(receipt)
      return receipt
    },
    [normalizedReceiptScopeKey, taskReceiptsByKey]
  )

  const selectedTaskReceipt = selectedTask
    ? taskReceiptsByKey[
        mobileTaskReceiptKey(normalizedReceiptScopeKey, selectedTask)
      ] || recordedTaskReceipt(selectedTask, normalizedReceiptScopeKey)
    : null
  const scopedActionReceipt =
    actionReceipt?.scope_key === normalizedReceiptScopeKey
      ? actionReceipt
      : null
  // 从浏览器历史恢复的快照本身没有本次运行的重试资格。
  const canRetryReceipt = (receipt) =>
    Boolean(receipt && retryableReceipts.get(receipt.task.id) === receipt)
  const actionReceiptRetryable = canRetryReceipt(scopedActionReceipt)
  const selectedTaskReceiptRetryable = canRetryReceipt(selectedTaskReceipt)

  return {
    actionReceiptRetryable,
    appendQuickReason,
    actionReceipt: scopedActionReceipt,
    clearActionReceipt,
    detailReasonValue,
    detailApprovedQuantityValue,
    handleTaskAction,
    savedEvidenceRefs,
    selectedCanOperate,
    selectedCanBlock,
    selectedCanComplete,
    selectedCanReject,
    selectedCanResume,
    selectedCanUrge,
    selectedTaskReceipt,
    selectedTaskReceiptRetryable,
    restoreActionReceipt,
    restoreActionDraft,
    showTaskReceipt,
    submitDetailAction,
    updateDetailReason,
    updateDetailApprovedQuantity,
    updatingID,
    urgingID,
  }
}
