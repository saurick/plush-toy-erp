import { useEffect, useId, useRef, useState } from 'react'
import {
  ExclamationCircleFilled,
  LoadingOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import InventoryOperationTaskReview from '../../components/inventory/InventoryOperationTaskReview.jsx'
import { BusinessHelpLabel } from '../../components/help/BusinessContextHelp.jsx'
import {
  MOBILE_TASK_ACTION_ACCESS_STATES,
  resolveMobileActionLabel,
} from '../utils/mobileRoleTaskModel.mjs'
import {
  getWorkflowProcessDecisionApprovalProfile,
  isWorkflowApprovalTask,
  isWorkflowProcessDecisionTask,
  workflowTaskActionInput,
  workflowTaskActionRequiresReason,
  WORKFLOW_APPROVED_QUANTITY_HINT,
} from '../../utils/workflowTaskActionContract.mjs'
import { getWorkflowTaskProcessContext } from '../../api/workflowApi.mjs'
import { isTerminalWorkflowTask } from '../../utils/workflowTaskLifecycle.mjs'
import {
  isPositiveNumeric20Scale6Units,
  numeric20Scale6Units,
} from '../../utils/numeric20Scale6.mjs'
import { getWorkflowTaskActionOutcomeHint } from '../../utils/workflowTaskProcessingHint.mjs'
import { taskNeedsDesktop } from '../../utils/taskHandlingPolicy.mjs'
import MobileTaskDetailScreen from './MobileTaskDetailScreen.jsx'
import { WorkflowTaskActionGroup } from '../../components/workflow/WorkflowTaskSecondaryActions.jsx'
import { orderWorkflowTaskActions, workflowTaskPrimaryModes } from '../../utils/workflowTaskActionFlow.mjs'

const ACTION_OPTIONS = Object.freeze([
  {
    key: 'done',
    description: '完成当前岗位的协同任务。',
  },
  {
    key: 'blocked',
    description: '记录卡点并等待相关岗位处理。',
  },
  {
    key: 'resume',
    description: '确认卡点已解除，恢复后续处理。',
  },
  {
    key: 'rejected',
    description: '资料不足或结果不符合要求时退回。',
  },
  {
    key: 'urge',
    description: '记录催办原因，任务状态保持不变。',
  },
])

function hasOpenTaskOverlay() {
  return [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="tooltip"]')].some(
    (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden'
  )
}

function resolveAccessCopy(accessState, accessMessage) {
  if (accessMessage) return accessMessage
  if (accessState === MOBILE_TASK_ACTION_ACCESS_STATES.CHECKING) {
    return '正在确认您可以执行的操作，请稍候。'
  }
  if (accessState === MOBILE_TASK_ACTION_ACCESS_STATES.FAILED) {
    return '暂时无法确认您是否可以处理此任务，请重新确认。'
  }
  if (accessState === MOBILE_TASK_ACTION_ACCESS_STATES.URGE_ONLY) {
    return '您可以查看并催办这条任务，任务状态仍由责任岗位处理。'
  }
  if (accessState === MOBILE_TASK_ACTION_ACCESS_STATES.READONLY) {
    return '当前任务仅供查看，您不能提交处理或催办。'
  }
  return ''
}

function MobileTaskHandlingRequirement({ task }) {
  if (!task?.complete_condition || isTerminalWorkflowTask(task)) return null
  return <p className="mobile-task-action-hint"><strong>办理要求</strong> {task.complete_condition}</p>
}

function validationErrorsFor({
  action,
  task,
  approvedQuantity = '',
  approvedQuantityAllowed = false,
  processDecisionRequired = false,
  reason,
  requireReason = false,
}) {
  const normalizedReason = String(reason || '').trim()
  return {
    action: action ? '' : '请选择本次处理方式',
    reason:
      requireReason && !normalizedReason
        ? `${workflowTaskActionInput(task, action).label}为必填项`
        : processDecisionRequired && [...normalizedReason].length > 255
          ? '审批意见不能超过 255 个字符'
          : '',
    approvedQuantity:
      approvedQuantityAllowed &&
      String(approvedQuantity || '').trim() &&
      !isPositiveNumeric20Scale6Units(numeric20Scale6Units(approvedQuantity))
        ? '批准数量必须大于 0，且最多保留 6 位小数'
        : '',
  }
}

function MobileWorkflowTaskActionScreen({
  collaborationActions = [],
  accessMessage = '',
  accessState = MOBILE_TASK_ACTION_ACCESS_STATES.CHECKING,
  approvedQuantity = '',
  availableActions = [],
  busy = false,
  detailProps = {},
  canManageAttachments = false,
  hasActionCapability = false,
  onActionChange = () => {},
  onApprovedQuantityChange = () => {},
  onBack = () => {},
  onReasonChange = () => {},
  onRetryAccess = null,
  onSubmit = () => {},
  onViewReceipt = null,
  reason = '',
  selectedAction = '',
  task = null,
}) {
  const [reviewedInventoryID, setReviewedInventoryID] = useState(0)
  const fieldID = useId()
  const screenRef = useRef(null)
  const actionChoiceRef = useRef(null)
  const reasonRef = useRef(null)
  const quantityRef = useRef(null)
  const [validationErrors, setValidationErrors] = useState({
    action: '',
    approvedQuantity: '',
    reason: '',
  })
  const [processContextState, setProcessContextState] = useState('idle')
  const [processApprovalForm, setProcessApprovalForm] = useState(null)
  const [processContextRetry, setProcessContextRetry] = useState(0)
  const settled = Boolean(task) && isTerminalWorkflowTask(task)
  const handlingActionModes = workflowTaskPrimaryModes(availableActions)
  const normalizedActions = ACTION_OPTIONS.filter((option) =>
    handlingActionModes.includes(option.key)
  )
  const visibleActions =
    accessState === MOBILE_TASK_ACTION_ACCESS_STATES.URGE_ONLY
      ? normalizedActions.filter((option) => option.key === 'urge')
      : normalizedActions
  const singleVisibleAction =
    visibleActions.length === 1 ? visibleActions[0] : null
  // 催办只在获准的协作操作中出现，恢复页面时也要清除已失去权限的办理方式及其草稿。
  const restoredAction = accessState === MOBILE_TASK_ACTION_ACCESS_STATES.URGE_ONLY &&
    availableActions.includes('urge') ? 'urge' : singleVisibleAction?.key || ''
  const effectiveAction = singleVisibleAction
    ? singleVisibleAction.key
    : visibleActions.some((option) => option.key === selectedAction)
      ? selectedAction
      : ''
  const accessAllowsSubmit = !settled && accessState === MOBILE_TASK_ACTION_ACCESS_STATES.ACTIONABLE
  const processDecisionRequired =
    effectiveAction === 'done' && isWorkflowProcessDecisionTask(task)
  const expectedApprovalProfile =
    getWorkflowProcessDecisionApprovalProfile(task)
  const processDecisionReady =
    !processDecisionRequired ||
    (processContextState === 'ready' &&
      processApprovalForm?.profile_key === expectedApprovalProfile &&
      processApprovalForm?.reason_required === true)
  const canSubmit = accessAllowsSubmit && processDecisionReady && (effectiveAction !== 'done' || task?.source_type !== 'inventory_operation' || reviewedInventoryID === Number(task.source_id))
  const showFooterRetry =
    !settled && !canSubmit &&
    accessState === MOBILE_TASK_ACTION_ACCESS_STATES.FAILED &&
    Boolean(onRetryAccess)
  const showDisabledSubmit =
    !settled && !canSubmit && !showFooterRetry && hasActionCapability === true
  const accessCopy = settled ? '' : resolveAccessCopy(accessState, accessMessage)
  const approvalTask = isWorkflowApprovalTask(task)
  const visibleActionKeys = orderWorkflowTaskActions({
    actions: visibleActions.map((option) => option.key),
    approvalTask,
  })
  const approvedQuantityAllowed =
    processDecisionReady &&
    processApprovalForm?.profile_key === 'production_exception_approval' &&
    processApprovalForm?.approved_quantity?.precision === 20 &&
    processApprovalForm?.approved_quantity?.scale === 6
  const reasonRequired = workflowTaskActionRequiresReason(task, effectiveAction)
  const actionInput = workflowTaskActionInput(task, effectiveAction)
  const showReasonHelp = Boolean(
    validationErrors.reason ||
    String(reason || '').length >= (processDecisionRequired ? 205 : 450)
  )
  const actionLabel = (key) => resolveMobileActionLabel(key, task)
  const effectiveActionLabel = effectiveAction ? actionLabel(effectiveAction) : ''
  const submitLabel = effectiveActionLabel
    ? `确认${effectiveActionLabel}`
    : '确认提交'
  const busySubmitLabel = effectiveActionLabel
    ? `正在${effectiveActionLabel}`
    : '正在提交'
  const actionOutcomeHint = getWorkflowTaskActionOutcomeHint({
    task,
    actionMode: effectiveAction,
  })

  useEffect(() => {
    if (!processDecisionRequired) {
      setProcessContextState('idle')
      setProcessApprovalForm(null)
      return undefined
    }
    if (!task?.id || !task?.process_instance_id || !expectedApprovalProfile) {
      setProcessContextState('error')
      setProcessApprovalForm(null)
      return undefined
    }
    const controller = new AbortController()
    setProcessContextState('loading')
    setProcessApprovalForm(null)
    getWorkflowTaskProcessContext(task.id, { signal: controller.signal })
      .then((context) => {
        const approvalForm = context?.approval_form
        if (
          approvalForm?.profile_key !== expectedApprovalProfile ||
          approvalForm?.reason_required !== true
        ) {
          throw new Error('审批表单与流程节点不一致')
        }
        setProcessApprovalForm(approvalForm)
        setProcessContextState('ready')
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setProcessApprovalForm(null)
        setProcessContextState('error')
      })
    return () => controller.abort()
  }, [
    expectedApprovalProfile,
    processContextRetry,
    processDecisionRequired,
    task?.id,
    task?.process_instance_id,
  ])

  useEffect(() => {
    if (
      !accessAllowsSubmit ||
      !restoredAction ||
      selectedAction === restoredAction
    ) {
      return
    }
    setValidationErrors((current) =>
      current.action || current.approvedQuantity || current.reason
        ? { action: '', approvedQuantity: '', reason: '' }
        : current
    )
    onActionChange(restoredAction)
  }, [
    accessAllowsSubmit,
    onActionChange,
    selectedAction,
    restoredAction,
  ])

  useEffect(() => {
    const { visualViewport } = window
    const screen = screenRef.current?.closest('.mobile-task-step-panels') || screenRef.current?.closest('.mobile-task-screen')
    const mobileViewport = window.matchMedia('(max-width: 767px)')
    if (!visualViewport || !screen || !mobileViewport.matches) return undefined
    const syncViewportHeight = () => {
      screen.style.height = `${Math.round(visualViewport.height)}px`
    }
    syncViewportHeight()
    visualViewport.addEventListener('resize', syncViewportHeight)
    visualViewport.addEventListener('scroll', syncViewportHeight)
    return () => {
      visualViewport.removeEventListener('resize', syncViewportHeight)
      visualViewport.removeEventListener('scroll', syncViewportHeight)
      screen.style.removeProperty('height')
    }
  }, [])

  const clearValidationError = (field) => {
    setValidationErrors((current) => {
      if (!current[field]) return current
      return { ...current, [field]: '' }
    })
  }

  const handleActionChange = (action) => {
    clearValidationError('action')
    setValidationErrors((current) => ({
      ...current,
      reason: '',
      approvedQuantity: '',
    }))
    onActionChange(action)
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    if (!canSubmit || busy) return
    const errors = validationErrorsFor({
      action: effectiveAction,
      task,
      approvedQuantity,
      approvedQuantityAllowed,
      processDecisionRequired,
      requireReason: reasonRequired,
      reason,
    })
    setValidationErrors(errors)
    if (errors.action) {
      actionChoiceRef.current?.focus()
      return
    }
    if (errors.reason) {
      reasonRef.current?.focus()
      return
    }
    if (errors.approvedQuantity) {
      quantityRef.current?.focus()
      return
    }
    onSubmit({
      action: effectiveAction,
      approvedQuantity: String(approvedQuantity || '').trim(),
      reason: String(reason || '').trim(),
    })
  }

  useEffect(() => {
    const screen = screenRef.current
    if (!screen) return undefined
    const handleKeyboardShortcut = (event) => {
      if (busy || event.defaultPrevented || hasOpenTaskOverlay()) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onBack()
        return
      }
      if (
        canSubmit &&
        event.key === 'Enter' &&
        (event.ctrlKey || event.metaKey)
      ) {
        event.preventDefault()
        screen.requestSubmit()
      }
    }
    screen.addEventListener('keydown', handleKeyboardShortcut)
    return () => screen.removeEventListener('keydown', handleKeyboardShortcut)
  }, [busy, canSubmit, onBack])

  const renderActionOption = (key) => {
    const option = visibleActions.find((item) => item.key === key)
    const selected = effectiveAction === option.key
    const label = actionLabel(option.key)
    return (
      <label
        key={option.key}
        className="mobile-task-action-choice"
        data-action-key={option.key}
        data-selected={selected ? 'true' : 'false'}
      >
        <input
          ref={option.key === visibleActionKeys[0] ? actionChoiceRef : null}
          type="radio"
          className="mobile-task-action-choice__radio"
          aria-label={label}
          checked={selected}
          disabled={busy}
          name={`${fieldID}-action`}
          value={option.key}
          onChange={() => handleActionChange(option.key)}
        />
        <span className="mobile-task-action-choice__copy">
          <strong>{label}</strong>
        </span>
      </label>
    )
  }

  const form = (
    <form id={fieldID} ref={screenRef} data-testid="mobile-task-action-screen" noValidate onSubmit={handleSubmit}>
      {task?.source_type === 'inventory_operation' ? <InventoryOperationTaskReview task={task} onReady={setReviewedInventoryID} /> : null}

      {accessAllowsSubmit && visibleActions.length > 0 ? (
        <section className="mobile-task-action-form">
          {visibleActions.length > 1 ? (
            <div data-testid="mobile-task-action-options">
              <h3 id={`${fieldID}-action-heading`}>选择处理方式</h3>
              <div
                role="radiogroup"
                aria-describedby={
                      validationErrors.action
                        ? `${fieldID}-action-error`
                        : undefined
                    }
                aria-invalid={Boolean(validationErrors.action)}
                aria-labelledby={`${fieldID}-action-heading`}
                aria-required="true"
              >
                <div className="mobile-task-action-choice-list">
                  {visibleActionKeys.map(renderActionOption)}
                </div>
              </div>
              {validationErrors.action ? (
                <p
                  id={`${fieldID}-action-error`}
                  className="mt-3 text-sm font-medium text-red-600"
                  role="alert"
                >
                  {validationErrors.action}
                </p>
                  ) : null}
            </div>
              ) : singleVisibleAction ? (
                <div data-testid="mobile-task-single-action">
                  <h3>本次可执行操作</h3>
                  <div
                    className="mobile-task-single-action__value"
                    data-testid="mobile-task-single-action-summary"
                  >
                    <strong>{effectiveActionLabel}</strong>
                  </div>
                </div>
              ) : (
                <div data-testid="mobile-task-action-unavailable" role="status">
                  <h3>暂不能提交</h3>
                  <p className="mt-2 text-sm font-medium leading-6 text-amber-800">
                    当前没有可提交的处理方式，请返回任务详情重新确认。
                  </p>
                </div>
              )}

          {effectiveAction === 'done' ? (
            <MobileTaskHandlingRequirement task={task} />
              ) : null}
          {effectiveAction ? (
            <div className="mobile-task-action-field">
              <label htmlFor={`${fieldID}-reason`}>
                <BusinessHelpLabel label={actionInput.fieldLabel} description={`${actionInput.help}。${visibleActions.find((option) => option.key === effectiveAction)?.description || ''}`} />
                {reasonRequired ? (
                  <span
                    className="mobile-task-action-required"
                    aria-hidden="true"
                  >
                    {' '}
                    *
                  </span>
                    ) : null}
              </label>
              <textarea
                ref={reasonRef}
                id={`${fieldID}-reason`}
                aria-label={actionInput.fieldLabel}
                className="mobile-task-action-input"
                aria-describedby={
                      validationErrors.reason
                        ? `${fieldID}-reason-error`
                        : undefined
                    }
                aria-invalid={Boolean(validationErrors.reason)}
                disabled={busy}
                maxLength={processDecisionRequired ? 255 : 500}
                placeholder={actionInput.placeholder}
                required={reasonRequired}
                value={reason}
                onChange={(event) => {
                      clearValidationError('reason')
                      onReasonChange(event.target.value)
                    }}
              />
              {showReasonHelp ? (
                <div className="mobile-task-action-field-help">
                  <span
                    id={`${fieldID}-reason-error`}
                    className="min-w-0 break-words font-medium text-red-600"
                    role={validationErrors.reason ? 'alert' : undefined}
                  >
                    {validationErrors.reason}
                  </span>
                  <span className="shrink-0 text-slate-400">
                    {String(reason || '').length}/
                    {processDecisionRequired ? 255 : 500}
                  </span>
                </div>
                  ) : null}
            </div>
              ) : null}

          {approvedQuantityAllowed ? (
            <div className="mobile-task-action-field">
              <div className="flex items-center justify-between gap-3">
                <label
                  className="text-sm font-semibold text-slate-950"
                  htmlFor={`${fieldID}-approved-quantity`}
                >
                  批准数量
                </label>
                <span className="text-sm font-semibold text-slate-400">
                  可选
                </span>
              </div>
              <input
                ref={quantityRef}
                id={`${fieldID}-approved-quantity`}
                className="mobile-task-action-input min-h-[48px]"
                inputMode="decimal"
                disabled={busy}
                aria-invalid={Boolean(validationErrors.approvedQuantity)}
                aria-describedby={[
                      `${fieldID}-approved-quantity-hint`,
                      validationErrors.approvedQuantity ? `${fieldID}-approved-quantity-error` : null,
                    ].filter(Boolean).join(' ')}
                placeholder="选填"
                value={approvedQuantity}
                onChange={(event) => {
                      clearValidationError('approvedQuantity')
                      onApprovedQuantityChange(event.target.value)
                    }}
              />
              <p id={`${fieldID}-approved-quantity-hint`} className="mobile-task-action-field-help">{WORKFLOW_APPROVED_QUANTITY_HINT}</p>
              {validationErrors.approvedQuantity ? (
                <p
                  id={`${fieldID}-approved-quantity-error`}
                  className="mt-2 text-sm font-medium text-red-600"
                  role="alert"
                >
                  {validationErrors.approvedQuantity}
                </p>
                  ) : null}
            </div>
              ) : null}

          <p className="mobile-task-action-hint">{actionOutcomeHint}</p>
        </section>
        ) : null}
      {accessCopy ? (
        <section
          className={`w-full rounded-xl border px-3 py-2 text-sm leading-6 [overflow-wrap:anywhere] ${
                accessState === MOBILE_TASK_ACTION_ACCESS_STATES.FAILED
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : accessState === MOBILE_TASK_ACTION_ACCESS_STATES.CHECKING
                    ? 'border-blue-200 bg-blue-50 text-blue-700'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
          role={
                accessState === MOBILE_TASK_ACTION_ACCESS_STATES.FAILED
                  ? 'alert'
                  : 'status'
              }
        >
          <div className="flex items-start gap-3">
            {accessState === MOBILE_TASK_ACTION_ACCESS_STATES.CHECKING ? (
              <LoadingOutlined className="mt-1 shrink-0" spin />
                ) : (
                  <ExclamationCircleFilled className="mt-1 shrink-0" />
                )}
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{accessCopy}</div>
            </div>
          </div>
        </section>
          ) : null}
      {accessAllowsSubmit && !processDecisionReady ? (
        <section
          className="w-full rounded-xl border border-amber-300 px-3 py-2 text-sm leading-6"
          role={processContextState === 'error' || processContextState === 'ready' ? 'alert' : 'status'}
        >
          {processContextState === 'error' || processContextState === 'ready' ? (
            <>
              <p>审批表单读取或核对失败，请重新读取后提交。</p>
              <button
                type="button"
                className="erp-icon-action mobile-detail-secondary min-h-[44px] px-3"
                disabled={busy}
                onClick={() => setProcessContextRetry((value) => value + 1)}
              >
                {recordActionIcons.reload}
                重新读取流程表单
              </button>
            </>
              ) : <p>正在读取审批表单，读取完成后可继续提交。</p>}
        </section>
          ) : null}
    </form>
  )
  const footer = !settled && (visibleActions.length || showFooterRetry || showDisabledSubmit) ? (
    <WorkflowTaskActionGroup label={approvalTask ? '审批办理' : task?.task_group === 'order_review' ? '评审办理' : '任务办理'} className="erp-task-operation-group--primary">
      {showFooterRetry ? (
        <button type="button" className="erp-icon-action mobile-detail-primary" disabled={busy} onClick={onRetryAccess}>
          <ReloadOutlined aria-hidden="true" />重新确认
        </button>
      ) : (
        <button type="submit" form={fieldID} className="erp-icon-action mobile-detail-primary" aria-label={busy ? busySubmitLabel : submitLabel} disabled={busy || !canSubmit}>
          {busy ? <LoadingOutlined spin aria-hidden="true" /> : recordActionIcons.confirm}
          {busy ? '提交中' : showDisabledSubmit ? '暂不能提交' : '确认提交'}
        </button>
      )}
    </WorkflowTaskActionGroup>
  ) : null
  return (
    <MobileTaskDetailScreen
      {...detailProps}
      selectedTask={task}
      busy={busy}
      onBack={onBack}
      onViewReceipt={onViewReceipt}
      selectedCanManageAttachments={canManageAttachments}
      collaborationActions={collaborationActions}
      actionContent={(accessAllowsSubmit && (visibleActions.length || !processDecisionReady)) || accessCopy || task?.source_type === 'inventory_operation' ? form : null}
      actionFooter={footer}
    />
  )
}

export default function MobileTaskActionScreen(props) {
  const { busy = false, collaborationActions = [], renderSourceAction, onBack, task, canManageAttachments, detailProps, onViewReceipt } = props
  const detail = {
    ...detailProps,
    selectedTask: task,
    onBack,
    busy,
    selectedCanManageAttachments: canManageAttachments,
    collaborationActions,
    onViewReceipt,
  }
  if (taskNeedsDesktop(task) || isTerminalWorkflowTask(task)) return <MobileTaskDetailScreen {...detail} readOnly />
  if (!renderSourceAction) return <MobileWorkflowTaskActionScreen {...props} />
  return renderSourceAction(({ content, footer, saving, businessResult, taskForm, readOnly, actionHostRef }) => (
    <MobileTaskDetailScreen
      {...detail}
      taskForm={taskForm}
      readOnly={Boolean(readOnly)}
      busy={busy || saving}
      businessResult={businessResult}
      sourcePreview={(
        <div
          className="erp-material-task-action erp-material-task-action--mobile"
          data-testid="mobile-task-action-screen"
          data-business-result-ready={businessResult ? 'true' : undefined}
          onKeyDown={(event) => {
            if (busy || saving || event.defaultPrevented || !event.currentTarget.contains(event.target) || hasOpenTaskOverlay()) return
            if (event.key === 'Escape') onBack?.()
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.querySelector('form')?.requestSubmit()
            }
          }}
        >
          {!readOnly && <MobileTaskHandlingRequirement task={task} />}
          {content}
        </div>
      )}
      actionFooter={(
        <WorkflowTaskActionGroup label="业务办理" className="erp-task-operation-group--primary">
          <div className="mobile-task-business-action-host" ref={actionHostRef} />
          {taskForm && footer ? <div className="mobile-task-business-result-footer">{footer}</div> : footer}
        </WorkflowTaskActionGroup>
      )}
    />
  ))
}
