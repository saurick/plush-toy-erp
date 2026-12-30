import React from 'react'
import {
  CheckOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  HistoryOutlined,
  LoadingOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import { WorkflowTaskBusiness, WorkflowTaskProcessing, workflowTaskSourceNotice } from '../../components/workflow/WorkflowTaskInformation.jsx'
import WorkflowTaskInfoCard from '../../components/workflow/WorkflowTaskInfoCard.jsx'
import WorkflowTaskCurrentSummary from '../../components/workflow/WorkflowTaskCurrentSummary.jsx'
import { getWorkflowTaskOwnerRoleLabel, getWorkflowTaskReasonMeta } from '../../utils/workflowTaskBoard.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import MobileTaskFlowHeader, { MobileTaskHeaderContext } from './MobileTaskFlowHeader.jsx'
import WorkflowTaskReceipt from '../../components/workflow/WorkflowTaskReceipt.jsx'
import { isTerminalWorkflowTask } from '../../utils/workflowTaskLifecycle.mjs'
import { getWorkflowTaskAssigneeLabel } from '../../utils/workflowTaskEventPresentation.mjs'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import {
  normalizeMobileTaskActionKey,
  resolveMobileActionDisplayLabel,
  resolveMobileTaskStatusLabel,
} from '../utils/mobileRoleTaskModel.mjs'
import MobileTaskAttachments from './MobileTaskAttachments.jsx'
import { WorkflowTaskCopySummary, WorkflowTaskSource } from '../../components/workflow/WorkflowTaskCopy.jsx'
import { isWorkflowApprovalTask } from '../../utils/workflowTaskActionContract.mjs'
import { listWorkflowTaskEvents } from '../../api/workflowApi.mjs'
import WorkflowTaskHandlingChain from '../../components/workflow/WorkflowTaskHandlingChain.jsx'
import useWorkflowTaskProcessContext from '../../hooks/useWorkflowTaskProcessContext.js'
import WorkflowTaskEventTrail from '../../components/workflow/WorkflowTaskEventTrail.jsx'
import useWorkflowTaskBusinessReadback from '../../hooks/useWorkflowTaskBusinessReadback.js'

import { getWorkflowTaskReceiptRetryLabel, WORKFLOW_TASK_RECEIPT_OUTCOMES } from '../../utils/workflowTaskReceipt.mjs'

const OUTCOME_META = Object.freeze({
  [WORKFLOW_TASK_RECEIPT_OUTCOMES.RECORDED]: {
    icon: HistoryOutlined,
    iconClass: 'text-slate-600',
    title: '已记录的办理结果',
  },
  [WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED]: {
    icon: CheckOutlined,
    iconClass: 'bg-emerald-50 text-emerald-600',
    title: '任务办理已确认',
  },
  [WORKFLOW_TASK_RECEIPT_OUTCOMES.UNKNOWN]: {
    icon: ClockCircleOutlined,
    iconClass: 'bg-amber-50 text-amber-700',
    title: '提交结果待确认',
    description:
      '系统尚未确认本次提交是否生效，请先重新确认结果，避免重复办理。',
  },
  [WORKFLOW_TASK_RECEIPT_OUTCOMES.FAILED]: {
    icon: CloseOutlined,
    iconClass: 'bg-red-50 text-red-600',
    title: '本次操作未完成',
    description: '任务状态没有得到确认。您可以查看任务并重新办理。',
  },
})

function resolveReceiptAction({ action, outcome, task }) {
  const candidate =
    outcome === WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED
      ? task?.mobile_action || action
      : action
  const candidateActionKey = normalizeMobileTaskActionKey(
    typeof candidate === 'string' ? candidate : candidate?.action_key
  )
  if (isWorkflowApprovalTask(task) && candidateActionKey === 'done') {
    return { key: candidateActionKey, label: '审批通过' }
  }
  return {
    key: candidateActionKey,
    label: candidate
      ? resolveMobileActionDisplayLabel(candidate)
      : '办理信息暂不可用',
  }
}

export default function MobileTaskReceiptScreen({
  sourceReadable = false,
  profile,
  action = null,
  backLabel = null,
  busy = false,
  evidenceRefs = [],
  feedback = '',
  message = '',
  statusLabel = '',
  recordNo = '',
  onBackToList = () => {},
  onOpenProcess = null,
  onOpenTaskForm = null,
  onRetryConfirm = null,
  onRetryTaskLoad = null,
  onViewTask = null,
  outcome = WORKFLOW_TASK_RECEIPT_OUTCOMES.UNKNOWN,
  reason = '',
  task = null,
  taskRecoveryBusy = false,
  taskRecoveryError = '',
  taskRecoveryPending = false,
  businessResult = false,
  businessReceipt = null,
  canManageAttachments = false,
}) {
  const taskReason = getWorkflowTaskReasonMeta(task || {})
  const outcomeMeta = OUTCOME_META[outcome] || OUTCOME_META.unknown
  const OutcomeIcon = outcomeMeta.icon
  const taskStatus =
    statusLabel ||
    (task ? resolveMobileTaskStatusLabel(task) : '任务状态暂不可用')
  const { key: actionKey, label: resolvedActionLabel } = resolveReceiptAction({
    action,
    outcome,
    task,
  })
  const actionLabel = businessResult ? message || '业务办理' : resolvedActionLabel
  const approvalAction =
    !businessResult && isWorkflowApprovalTask(task) && ['done', 'rejected'].includes(actionKey)
  const confirmed = outcome === WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED
  const recorded = outcome === WORKFLOW_TASK_RECEIPT_OUTCOMES.RECORDED
  const sourceReadback = useWorkflowTaskBusinessReadback({ task, profile, enabled: recorded })
  const feedbackText = String(feedback || '').trim()
  const reasonText = String(reason || '').trim()
  const canContinueBusiness = confirmed && (!businessReceipt?.taskReadState || businessReceipt.taskReadState === 'ready') && !isTerminalWorkflowTask(task || {}) && typeof onOpenTaskForm === 'function'
  const canRetry =
    outcome !== WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED && onRetryConfirm
  const retryLabel = busy ? '正在确认' : getWorkflowTaskReceiptRetryLabel(outcome)
  const canReload = Boolean(taskRecoveryError && onRetryTaskLoad)
  const [localReading, setReading] = React.useState('context')
  const reading = React.useContext(MobileTaskHeaderContext)?.reading || localReading
  const showProgress = Boolean(task?.id && reading === 'related')
  const process = useWorkflowTaskProcessContext(showProgress ? task : null, profile)
  const [history, setHistory] = React.useState({ state: 'loading', items: [], truncated: false })
  const [historyRetry, setHistoryRetry] = React.useState(0)

  React.useEffect(() => {
    if ((!recorded && reading !== 'history') || !task?.id) return undefined
    const controller = new AbortController()
    setHistory({ state: 'loading', items: [], truncated: false })
    listWorkflowTaskEvents(task.id, { limit: 100, signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setHistory({ ...result, state: 'ready' })
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistory({ state: 'error', items: [], truncated: false })
      })
    return () => controller.abort()
  }, [recorded, reading, task?.id, task?.version, historyRetry])

  return (
    <div
      className="mobile-role-tasks-page mobile-role-tasks-page--detail mobile-role-tasks-page--task-info mobile-task-screen md:rounded-[28px] md:border md:border-slate-200 md:shadow-xl"
      aria-busy={busy}
      data-testid="mobile-task-receipt-screen"
      data-outcome={recorded || confirmed ? outcome : undefined}
    >
      <MobileTaskFlowHeader
        backLabel={backLabel || '返回任务列表'}
        busy={busy}
        reading={reading}
        setReading={setReading}
        onBack={onBackToList}
        title="任务详情"
      />

      <main className="mobile-role-tasks-page__detail-main mobile-detail-content">
        {reading === 'context' && (
          <div className="workflow-task-information">
            {task && (
              <WorkflowTaskInfoCard
                task={task}
                tools={<WorkflowTaskCopySummary task={task} assigneeLabel={getWorkflowTaskAssigneeLabel(task)} compact disabled={busy} />}
                attachments={task.id ? <MobileTaskAttachments task={task} canManage={canManageAttachments} busy={busy} /> : null}
                title={getWorkflowTaskDisplayName(task)}
                status={taskStatus}
                events={history.items}
                source={<WorkflowTaskSource task={task} />}
                summary={<WorkflowTaskCurrentSummary appearance="facts" task={task} roleLabel={getWorkflowTaskOwnerRoleLabel(task)} assigneeLabel={getWorkflowTaskAssigneeLabel(task)} reason={taskReason.value} reasonLabel={taskReason.label} events={history.items} />}
              />
            )}
            <WorkflowTaskProcessing
              receipt={(
                <>
                  {!recorded && !confirmed ? (
                    <section
                      className="mobile-task-receipt-outcome erp-mobile-card mobile-detail-section"
                      data-outcome={outcome}
                      role={
                      outcome === WORKFLOW_TASK_RECEIPT_OUTCOMES.FAILED ? 'alert' : 'status'
                    }
                    >
                      <span
                        className={`mobile-task-receipt-outcome__icon ${outcomeMeta.iconClass}`}
                      >
                        <OutcomeIcon aria-hidden="true" />
                      </span>
                      <h2 className="text-base font-semibold text-slate-950">
                        {approvalAction && confirmed ? '审批办理已确认' : outcomeMeta.title}
                      </h2>
                      {message || outcomeMeta.description ? (
                        <p className="break-words text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">
                          {message || outcomeMeta.description}
                        </p>
                    ) : null}
                    </section>
                  ) : null}

                  {taskRecoveryPending ? (
                    <section
                      className={`rounded-2xl border px-4 py-4 text-sm leading-6 ${
                        taskRecoveryError
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : 'border-blue-200 bg-blue-50 text-blue-700'
                      }`}
                      role={taskRecoveryError ? 'alert' : 'status'}
                    >
                      <div className="flex items-start gap-3">
                        {taskRecoveryBusy ? (
                          <LoadingOutlined className="mt-1 shrink-0" spin />
                        ) : (
                          <ReloadOutlined className="mt-1 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold">
                            {taskRecoveryError
                              ? '任务重新载入失败'
                              : '正在恢复可重试任务'}
                          </div>
                          <div className="mt-1 break-words [overflow-wrap:anywhere]">
                            {taskRecoveryError ||
                              '正在重新载入这条任务；回执和已填写内容会继续保留。'}
                          </div>
                        </div>
                      </div>
                    </section>
                  ) : null}

                  <WorkflowTaskReceipt task={task} events={history.items} state={recorded ? history.state : 'ready'} receipt={!recorded ? { ...businessReceipt, actionTitle: actionLabel, recordNo, successMessage: confirmed ? message : '', statusLabel: confirmed || recorded ? taskStatus : `已知状态：${taskStatus}`, reasonLabel: approvalAction ? '审批意见' : '办理说明', reason: feedbackText || reasonText, additionalReason: reasonText } : null} />
                </>
              )}
              actions={(
                <>
                  {!confirmed && !recorded && onOpenProcess && <button type="button" className="erp-icon-action mobile-detail-secondary" disabled={busy} onClick={onOpenProcess}>{recordActionIcons.back}返回核对</button>}
                  {onViewTask && <button type="button" className="erp-icon-action mobile-detail-primary" onClick={onViewTask}>{recordActionIcons.view}查看完整任务资料</button>}
                  {!canRetry && !canReload && !canContinueBusiness ? (
                    <button
                      type="button"
                      className="erp-icon-action mobile-detail-primary"
                      disabled={busy}
                      onClick={onBackToList}
                    >
                      {recordActionIcons.back}
                      {backLabel || (confirmed ? '返回任务列表' : '返回列表')}
                    </button>
                  ) : null}
                  {canContinueBusiness ? (
                    <button type="button" className="erp-icon-action mobile-detail-primary" disabled={busy} onClick={onOpenTaskForm}>
                      {recordActionIcons.handle}
                      继续办理
                    </button>
                  ) : null}
                  {canReload ? (
                    <button
                      type="button"
                      aria-label={taskRecoveryBusy ? '正在重新载入' : '重新载入任务'}
                      className="erp-icon-action mobile-detail-primary"
                      disabled={taskRecoveryBusy}
                      onClick={onRetryTaskLoad}
                    >
                      {taskRecoveryBusy ? <LoadingOutlined spin aria-hidden="true" /> : <ReloadOutlined aria-hidden="true" />}
                      {taskRecoveryBusy ? '正在重新载入' : '重新载入任务'}
                    </button>
                  ) : null}
                  {canRetry && !canReload ? (
                    <button
                      type="button"
                      aria-label={retryLabel}
                      className="erp-icon-action mobile-detail-primary"
                      disabled={busy}
                      onClick={onRetryConfirm}
                    >
                      {busy ? <LoadingOutlined spin aria-hidden="true" /> : <ReloadOutlined aria-hidden="true" />}
                      {retryLabel}
                    </button>
                  ) : null}
                </>
              )}
            />
            <WorkflowTaskBusiness sourceReadback={sourceReadback} notice={workflowTaskSourceNotice(task, null, sourceReadable)}>
              {Array.isArray(evidenceRefs) && evidenceRefs.length > 0 ? (
                <section className="mobile-detail-section"><h3>办理凭据</h3>{evidenceRefs.map((reference) => <p key={reference}>{reference}</p>)}</section>
              ) : null}
            </WorkflowTaskBusiness>
          </div>
        )}

        {showProgress ? (
          <div data-testid="mobile-task-receipt-handoff">
            <WorkflowTaskHandlingChain task={task} profile={profile} variant="mobile" reading={reading} {...process} />
          </div>
        ) : null}
        {reading === 'history' ? (
          <div className="workflow-task-history">
            <WorkflowTaskEventTrail
              className="workflow-task-info-card workflow-task-info-card--records"
              documentProfile={(!recorded && confirmed && sourceReadable) || (recorded && sourceReadback?.summary) ? profile : null}
              task={task}
              approvalTask={isWorkflowApprovalTask(task)}
              events={history.items}
              state={history.state}
              truncated={history.truncated}
              variant="mobile"
              compact
              showResponsibility={false}
              onRetry={() => setHistoryRetry((value) => value + 1)}
            />
          </div>
        ) : null}

        <MobileBackToTop />
      </main>
    </div>
  )
}
