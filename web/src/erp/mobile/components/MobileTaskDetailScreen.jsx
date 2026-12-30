import React from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  ExclamationCircleOutlined,
  FileSearchOutlined,
  LoadingOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import WorkSectionHeading from '../../components/WorkSectionHeading.jsx'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import { isTerminalWorkflowTask } from '../../utils/workflowTaskLifecycle.mjs'
import WorkflowTaskSecondaryActions from '../../components/workflow/WorkflowTaskSecondaryActions.jsx'
import WorkflowTaskReceipt from '../../components/workflow/WorkflowTaskReceipt.jsx'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { loadWorkflowTaskBusinessReadback } from '../../utils/workflowTaskBusinessReadback.mjs'
import MobileTaskFlowHeader, { MobileTaskHeaderContext } from './MobileTaskFlowHeader.jsx'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import WorkflowTaskInfoCard from '../../components/workflow/WorkflowTaskInfoCard.jsx'
import WorkflowTaskInformation, { workflowTaskSourceNotice } from '../../components/workflow/WorkflowTaskInformation.jsx'
import { taskNeedsDesktop } from '../../utils/taskHandlingPolicy.mjs'
import WorkflowTaskCurrentSummary from '../../components/workflow/WorkflowTaskCurrentSummary.jsx'
import useWorkflowTaskAssignmentAccess from '../../hooks/useWorkflowTaskAssignmentAccess.js'
import { formatAdminIdentity } from '../../utils/adminIdentity.mjs'
import {
  WorkflowTaskCopySummary,
  WorkflowTaskSource,
} from '../../components/workflow/WorkflowTaskCopy.jsx'
import useWorkflowTaskProcessContext from '../../hooks/useWorkflowTaskProcessContext.js'
import { taskProgressStatusLabel } from '../../utils/workflowBusinessChain.mjs'
import { isWorkflowApprovalTask } from '../../utils/workflowTaskActionContract.mjs'
import {
  buildTaskFactRows,
  getMobileRoleLabel,
  getTaskSeverityView,
  resolveMobileTaskStatusLabel,
  resolveTaskReason,
  resolveTaskReasonLabel,
  resolveTaskSourceLabel,
} from '../utils/mobileRoleTaskModel.mjs'
import { getWorkflowTaskExceptionContactPresentation } from '../../utils/workflowTaskProcessingHint.mjs'
import MobileTaskAttachments from './MobileTaskAttachments.jsx'
import ProductionRouteExecutionModal from '../../components/production-orders/ProductionRouteExecutionModal.jsx'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import WorkflowTaskEventTrail from '../../components/workflow/WorkflowTaskEventTrail.jsx'
import useWorkflowTaskEventRecords from '../../hooks/useWorkflowTaskEventRecords.js'
import { resolveMobileProductionArrangementContext } from '../utils/mobileProductionArrangement.mjs'
import EngineeringMaterialTaskSummaryEntry from '../../components/sales-orders/EngineeringMaterialTaskSummaryEntry.jsx'
import {
  canProcessEngineeringMaterialTask,
  canReadEngineeringMaterial,
  getEngineeringMaterialTaskContext,
} from '../../utils/engineeringMaterialTask.mjs'

function mobileFactValueText(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' && value.trim() === '') return ''
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value : ''
}

// 岗位页已经按当前账号和任务核验来源读权，回看时只读取获准的来源资料。
function useMobileSourceReadback(task, profile, readable) {
  const key = readable && profile?.id && !profile.disabled
    ? JSON.stringify([adminAccessRequestIdentity(profile), task.id, task.version, task.source_type, task.source_id])
    : null
  const latest = React.useRef(null)
  latest.current = { task, profile }
  const [result, setResult] = React.useState(null)
  const [revision, retry] = React.useReducer((value) => value + 1, 0)
  React.useEffect(() => {
    if (!key) {
      setResult(null)
      return undefined
    }
    const controller = new AbortController()
    const { signal } = controller
    const { current } = latest
    setResult({ key, state: 'loading' })
    loadWorkflowTaskBusinessReadback(current.task, { profile: current.profile, signal }).then(
      (summary) => { if (!signal.aborted) setResult({ key, state: 'ready', summary }) },
      () => { if (!signal.aborted) setResult({ key, state: 'error' }) }
    )
    return () => controller.abort()
  }, [key, revision])
  return key && result?.key === key ? { ...result, retry } : null
}

export default function MobileTaskDetailScreen({
  actionAccess,
  collaborationActions = [],
  sourceReadable,
  sourceReadAccess = actionAccess,
  sourcePending = false,
  backLabel = '返回任务列表',
  onBack,
  busy = false,
  actionContent,
  actionFooter,
  businessResult,
  taskForm = false,
  readOnly,
  processingComplete = false,
  onOpenAction,
  onViewReceipt,
  savedEvidenceRefs = [],
  selectedCanManageAttachments,
  selectedCanOperate,
  canReviewMaterial = false,
  selectedCanUrge,
  supervisedRisk = false,
  selectedSeverity,
  selectedTask,
  sourcePreview,
}) {
  const { adminProfile } = useOutletContext() || {}
  const [localReading, setReading] = React.useState('context')
  const reading = React.useContext(MobileTaskHeaderContext)?.reading || localReading
  const terminal = Boolean(selectedTask && isTerminalWorkflowTask(selectedTask))
  const sourceReadback = useMobileSourceReadback(selectedTask, adminProfile, terminal && sourceReadable)
  const desktopHandling = taskNeedsDesktop(selectedTask)
  const materialContext = React.useMemo(
    () => getEngineeringMaterialTaskContext(selectedTask),
    [selectedTask]
  )
  const canProcessMaterial =
    !processingComplete &&
    canProcessEngineeringMaterialTask(adminProfile, selectedTask)
  const approvalTask = isWorkflowApprovalTask(selectedTask)
  const taskEventRecords = useWorkflowTaskEventRecords({ task: selectedTask, profile: adminProfile })
  const { items: taskEvents, truncated: taskEventsTruncated, status: taskEventsState } = taskEventRecords.task
  const { processContext, processContextState, onRetryProcess } = useWorkflowTaskProcessContext(selectedTask, adminProfile)
  const [productionArrangementOpen, setProductionArrangementOpen] =
    React.useState(false)
  const productionArrangementContext = React.useMemo(
    () => resolveMobileProductionArrangementContext(selectedTask),
    [selectedTask]
  )
  const canReadProductionWip = hasActionPermission(
    adminProfile,
    PermissionCode.PRODUCTION_WIP_READ
  )
  const canAssignProductionWip = hasActionPermission(
    adminProfile,
    PermissionCode.PRODUCTION_WIP_ASSIGN
  )
  const canReadOutsourcingContracts = hasActionPermission(
    adminProfile,
    PermissionCode.OUTSOURCING_ORDER_READ
  )
  const canOpenProductionArrangement = Boolean(
    !desktopHandling && productionArrangementContext &&
    selectedCanOperate &&
    canReadProductionWip &&
    canAssignProductionWip
  )

  React.useEffect(() => {
    if (!canOpenProductionArrangement) {
      setProductionArrangementOpen(false)
    }
  }, [canOpenProductionArrangement, selectedTask?.id])

  const assignmentAccess = useWorkflowTaskAssignmentAccess({
    adminProfile,
    task: selectedTask,
    enabled: Boolean(selectedTask?.assignee_id && !selectedTask?.discovery?.assignee_name),
  })

  if (!selectedTask) return null

  const materialReadable = Boolean(materialContext && canReadEngineeringMaterial(adminProfile))
  const sourceNotice = sourcePending ? '正在读取业务资料…'
    : workflowTaskSourceNotice(selectedTask, sourceReadAccess, sourceReadable ?? Boolean(sourcePreview || materialReadable))
  const sourceDenied = (sourceReadAccess?.sourceAccess?.resolved === true && sourceReadAccess.sourceAccess.allowed === false) ||
    (sourceReadable === false && Boolean(sourceNotice) && !sourcePending)
  const preview = sourceNotice ? null : sourcePreview
  const factRows = sourcePreview || sourceNotice ? [] : buildTaskFactRows(selectedTask)
  const relatedDocuments = Array.from(
    new Set(
      (Array.isArray(selectedTask.related_documents)
        ? selectedTask.related_documents
        : []
      )
        .map((document) => String(document || '').trim())
        .filter(Boolean)
    )
  )
  const relatedSource = resolveTaskSourceLabel(selectedTask)
  const ownerRoleLabel = getMobileRoleLabel(selectedTask.owner_role_key)
  const assigneeLabel = selectedTask.assignee_id
    ? selectedTask.discovery?.assignee_name || (assignmentAccess.current_assignee ? formatAdminIdentity(assignmentAccess.current_assignee) : '已指定办理人')
    : '由岗位人员处理'
  const taskReason = resolveTaskReason(selectedTask)
  const taskReasonLabel = resolveTaskReasonLabel(selectedTask)
  const exceptionContact =
    getWorkflowTaskExceptionContactPresentation(selectedTask)
  const taskStatusLabel = processingComplete
    ? '本次已办理'
    : taskProgressStatusLabel(selectedTask, resolveMobileTaskStatusLabel(selectedTask))
  const canManageAttachments = selectedCanManageAttachments === true
  const detailActions = terminal || processingComplete ? [] : collaborationActions
  const retryAccess =
    actionAccess?.failed && typeof actionAccess?.retry === 'function'
      ? actionAccess.retry
      : null
  const actionGuidance = actionAccess?.failed ? '暂时无法确认处理权限，请点击下方重试。'
    : supervisedRisk && !selectedCanOperate && selectedCanUrge ? `这条任务由${ownerRoleLabel}办理，您可以查看并发起催办。` : ''
  const taskResources = materialReadable && ['engineering_material_boss_review', 'engineering_material_finance_review'].includes(selectedTask.task_group) ? (
    <div className="mobile-detail-resources">
      <EngineeringMaterialTaskSummaryEntry key={selectedTask.id} task={selectedTask} profile={adminProfile} mobile compact inline={!processingComplete} buttonText="查看材料汇总" />
    </div>
  ) : null
  const readOnlyLabel = desktopHandling && !terminal ? '电脑办理 · 手机可看资料'
    : terminal || processingComplete || (readOnly ?? !selectedCanOperate) ? '只读资料' : ''
  const processingStatus = processingComplete ? '本次已办理'
    : desktopHandling ? '此任务需在电脑端编辑单据明细'
      : actionAccess?.loading ? '正在确认处理权限'
        : actionAccess?.failed ? '暂时无法确认处理权限'
          : sourcePending ? '正在读取办理资料'
            : (actionFooter && !readOnly) || (canProcessMaterial && canReviewMaterial) ? '请在下方业务资料中核对并办理'
              : actionAccess?.readonlyReason || (selectedCanUrge ? '等待责任岗位办理' : '当前账号没有本次业务办理权限')
  const arrangement = canOpenProductionArrangement ? (
    <section
      className="mobile-detail-section"
      data-testid="mobile-production-arrangement-entry"
    >
      <h3>返工生产安排</h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        为当前返工批次选择本厂生产或外发加工。保存安排后，再回到任务处理页记录本次处理结论。
      </p>
      <button
        type="button"
        className="erp-icon-action mobile-detail-primary mt-4 min-h-11 w-full rounded-xl bg-blue-600 px-4 py-3 text-base font-semibold text-white"
        onClick={() => setProductionArrangementOpen(true)}
      >
        {recordActionIcons.route}
        安排本厂 / 外发
      </button>
    </section>
  ) : null
  const business = !sourceNotice && (factRows.length || relatedDocuments.length) ? (
    <>
      {factRows.length ? (
        <dl className="mobile-detail-facts">
          {factRows.map(([label, value]) => <div key={label} className="mobile-detail-fact"><dt>{label}</dt><dd>{mobileFactValueText(value)}</dd></div>)}
        </dl>
      ) : null}
      {relatedDocuments.length > 0 ? (
        <section className="mobile-detail-section">
          <h3>相关单据（{relatedDocuments.length}）</h3>
          <div className="mt-4 space-y-2">
            {relatedDocuments.map((document, index) => (
              <div
                key={`${document}-${index}`}
                className="mobile-role-detail-related-item rounded-xl border border-slate-200 px-4 py-3 text-sm leading-6 text-slate-600"
              >
                <span className="break-all">{document}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </>
  ) : null

  return (
    <div
      className={`mobile-role-tasks-page mobile-role-tasks-page--detail mobile-role-tasks-page--task-info mobile-task-screen md:rounded-[28px] md:border md:border-slate-200 md:shadow-xl${taskForm ? ' mobile-task-business' : ''}`}
      aria-busy={busy}
      data-testid="mobile-task-detail-screen"
    >
      <MobileTaskFlowHeader
        backLabel={backLabel}
        onBack={onBack}
        busy={busy}
        reading={reading}
        setReading={setReading}
      />

      <main className="mobile-role-tasks-page__detail-main mobile-detail-content">
        <WorkflowTaskInformation
          view={{ reading }}
          overview={(
            <WorkflowTaskInfoCard
              events={taskEventsState === 'ready' ? taskEvents : []}
              task={selectedTask}
              tools={<WorkflowTaskCopySummary task={selectedTask} assigneeLabel={assigneeLabel} compact disabled={busy} />}
              attachments={selectedTask.id ? <MobileTaskAttachments task={selectedTask} canManage={canManageAttachments} busy={busy} /> : null}
              title={getWorkflowTaskDisplayName(selectedTask)}
              status={<span className={`mobile-task-flow-status ${(selectedSeverity || getTaskSeverityView(selectedTask)).badgeClass}`}>{taskStatusLabel}</span>}
              source={<div className="mobile-detail-source"><WorkflowTaskSource task={selectedTask} label={relatedSource} /></div>}
              summary={<WorkflowTaskCurrentSummary appearance="facts" task={selectedTask} roleLabel={ownerRoleLabel} assigneeLabel={assigneeLabel} events={taskEventsState === 'ready' ? taskEvents : []} processContext={processContextState === 'ready' ? processContext : null} reason={taskReason} reasonLabel={taskReasonLabel} contact={exceptionContact} guidance={actionGuidance} />}
            />
          )}
          receipt={businessResult ? (
            <WorkflowTaskReceipt task={businessResult.task || selectedTask} receipt={{ ...businessResult, actionTitle: businessResult.message || '业务办理', businessResult: true }} />
          ) : terminal ? <WorkflowTaskReceipt task={selectedTask} events={taskEvents} state={taskEventsState} /> : null}
          readOnlyLabel={readOnlyLabel}
          business={preview || business || (desktopHandling && !terminal && selectedTask.complete_condition) ? (
            <>
              {preview || sourceNotice}
              {business}
              {desktopHandling && !terminal && selectedTask.complete_condition ? <p>{selectedTask.complete_condition}</p> : null}
            </>
          ) : null}
          action={arrangement ? <>{arrangement}{actionContent}</> : actionContent}
          businessNotice={sourceNotice}
          sourceReadback={sourceDenied ? null : sourceReadback}
          processingStatus={processingStatus}
          actions={(
            <>
              <WorkflowTaskSecondaryActions compact actions={detailActions} disabled={busy || actionAccess?.loading || actionAccess?.failed} />
              {actionFooter || (retryAccess ? (
                <button type="button" className="erp-icon-action mobile-detail-primary" onClick={retryAccess}>
                  <ReloadOutlined aria-hidden="true" />重新确认
                </button>
              ) : actionAccess?.loading ? (
                <button type="button" className="erp-icon-action" disabled><LoadingOutlined spin aria-hidden="true" />正在确认</button>
              ) : onViewReceipt ? (
                <button type="button" className="erp-icon-action mobile-detail-primary" disabled={busy} onClick={onViewReceipt}>{recordActionIcons.view}查看结果回执</button>
              ) : null)}
            </>
          )}
          handling={{
            task: selectedTask,
            sourceDenied,
            materialTools: taskResources,
            onMaterialDecision: canProcessMaterial && !desktopHandling && canReviewMaterial && onOpenAction
              ? (decision, version) => onOpenAction('', { taskID: selectedTask.id, taskVersion: selectedTask.version, decision, version })
              : null,
            profile: adminProfile,
            processContext,
            processContextState,
            onRetryProcess,
            variant: 'mobile',
          }}
          records={(
            <>
              <WorkflowTaskEventTrail
                documentProfile={sourceReadable ? adminProfile : null}
                records={taskEventRecords}
                className="workflow-task-info-card workflow-task-info-card--records"
                approvalTask={approvalTask}
                errorMessage="本任务处理记录加载失败，请刷新后重试。"
                events={taskEvents}
                state={taskEventsState}
                task={selectedTask}
                truncated={taskEventsTruncated}
                variant="mobile"
                showResponsibility={false}
                compact
              />
              {selectedTask.mobile_exception_report ? (
                <section className="workflow-task-info-card workflow-task-history" aria-label="异常上报">
                  <WorkSectionHeading title="异常上报" icon={ExclamationCircleOutlined} />
                  <div className="mobile-role-detail-exception break-words leading-6">
                    {selectedTask.mobile_exception_report.reason || '已记录异常'}
                  </div>
                </section>
              ) : null}
              {savedEvidenceRefs.length > 0 ? (
                <section
                  data-testid="mobile-role-historical-evidence"
                  className="workflow-task-info-card workflow-task-history"
                  aria-label="历史处理线索"
                >
                  <WorkSectionHeading title="历史处理线索" icon={FileSearchOutlined} />
                  <div className="flex flex-wrap gap-2">
                    {savedEvidenceRefs.map((ref) => (
                      <span
                        key={ref}
                        className="mobile-role-evidence-ref min-w-0 max-w-full break-all rounded-lg border px-2 py-1 text-sm font-medium"
                      >
                        {ref}
                      </span>
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          )}
        />
        <MobileBackToTop />
      </main>

      {productionArrangementContext ? (
        <ProductionRouteExecutionModal
          open={productionArrangementOpen}
          productionOrder={{
            id: productionArrangementContext.productionOrderID,
            order_no: productionArrangementContext.productionOrderNo,
          }}
          assignmentOnly
          originReworkFactID={productionArrangementContext.productionFactID}
          canAssign={canAssignProductionWip}
          canReadOutsourcingContracts={canReadOutsourcingContracts}
          onChanged={() => setProductionArrangementOpen(false)}
          onCancel={() => setProductionArrangementOpen(false)}
        />
      ) : null}
    </div>
  )
}
