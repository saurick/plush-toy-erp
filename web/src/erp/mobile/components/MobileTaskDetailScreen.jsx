import React from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  LoadingOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { isTerminalWorkflowTask } from '../../utils/workflowTaskLifecycle.mjs'
import WorkflowTaskSecondaryActions from '../../components/workflow/WorkflowTaskSecondaryActions.jsx'
import WorkflowTaskReceipt from '../../components/workflow/WorkflowTaskReceipt.jsx'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { loadWorkflowTaskBusinessReadback } from '../../utils/workflowTaskBusinessReadback.mjs'
import MobileTaskFlowHeader, { MobileTaskHeaderContext } from './MobileTaskFlowHeader.jsx'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import WorkflowTaskInfoCard, { WorkflowTaskDetails } from '../../components/workflow/WorkflowTaskInfoCard.jsx'
import WorkflowTaskInformation from '../../components/workflow/WorkflowTaskInformation.jsx'
import { taskDeviceNotice, taskNeedsDesktop } from '../../utils/taskHandlingPolicy.mjs'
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
  isTaskRisk,
  resolveMobileTaskStatusLabel,
  resolveTaskReason,
  resolveTaskReasonLabel,
  resolveTaskSourceLabel,
} from '../utils/mobileRoleTaskModel.mjs'
import { getWorkflowTaskExceptionContactPresentation } from '../../utils/workflowTaskProcessingHint.mjs'
import MobileTaskAttachments from './MobileTaskAttachments.jsx'
import ProductionRouteExecutionModal from '../../components/production-orders/ProductionRouteExecutionModal.jsx'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import useWorkflowTaskFlowView from '../../components/workflow/useWorkflowTaskFlowView.js'
import WorkflowTaskEventTrail from '../../components/workflow/WorkflowTaskEventTrail.jsx'
import useWorkflowTaskEventRecords from '../../hooks/useWorkflowTaskEventRecords.js'
import { resolveMobileProductionArrangementContext } from '../utils/mobileProductionArrangement.mjs'
import EngineeringMaterialTaskSummaryEntry from '../../components/sales-orders/EngineeringMaterialTaskSummaryEntry.jsx'
import {
  canProcessEngineeringMaterialTask,
  canReadEngineeringMaterial,
  getEngineeringMaterialOrderContext,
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
  sourceReadable = false,
  backLabel = '返回任务列表',
  onBack,
  flowOpen,
  onOpenFlow,
  onCloseFlow,
  processingComplete = false,
  onOpenAction,
  onOpenRecordedAction = null,
  onOpenTaskForm = null,
  onViewReceipt,
  savedEvidenceRefs,
  selectedCanManageAttachments,
  selectedHasActionCapability = false,
  selectedCanOperate,
  canReviewMaterial = false,
  selectedCanUrge,
  supervisedRisk = false,
  selectedSeverity,
  selectedTask,
  sourcePreview,
}) {
  const { adminProfile } = useOutletContext() || {}
  const flowState = useWorkflowTaskFlowView(selectedTask, adminProfile, {
    openInHistory: flowOpen, onOpen: onOpenFlow, onClose: onCloseFlow,
  })
  const [localReading, setReading] = React.useState('context')
  const reading = React.useContext(MobileTaskHeaderContext)?.reading || localReading
  const flowView = { ...flowState, reading, showData: flowState.active || reading === 'context' }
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

  if (!selectedTask || !selectedSeverity) return null

  const factRows = sourcePreview ? [] : buildTaskFactRows(selectedTask)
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
  const canOpenBusiness = typeof onOpenTaskForm === 'function'
  const canOpenRecorded = typeof onOpenRecordedAction === 'function'
  const canOpenProcess = !terminal && !desktopHandling && !processingComplete && (materialContext
    ? canProcessMaterial || selectedCanUrge
    : selectedCanOperate || selectedCanUrge || (canOpenBusiness && actionAccess?.canHandle))
  const canChooseWorkflow = !terminal && !processingComplete && !desktopHandling &&
    onOpenAction && (selectedCanUrge || (selectedCanOperate && !canOpenBusiness))
  const detailActions = terminal || processingComplete ? [] : collaborationActions.filter(({ key }) =>
    key === 'assign' || desktopHandling || (!canChooseWorkflow && !canOpenProcess))
  const canViewReceipt = typeof onViewReceipt === 'function'
  const retryAccess =
    actionAccess?.failed && typeof actionAccess?.retry === 'function'
      ? actionAccess.retry
      : null
  const processUnavailableLabel = actionAccess?.loading
    ? '正在确认权限'
    : actionAccess?.failed
      ? '权限确认失败'
      : '当前仅供查看'
  const urgeOnly = !selectedCanOperate && selectedCanUrge && !canOpenBusiness && !canOpenRecorded && !canProcessMaterial
  const actionGuidance = actionAccess?.loading ? ''
    : actionAccess?.failed ? '暂时无法确认处理权限，请点击下方重试。'
      : supervisedRisk && urgeOnly ? `这条任务由${ownerRoleLabel}办理，您可以查看并发起催办。`
        : canOpenProcess ? '' : actionAccess?.readonlyReason || `这条任务由${ownerRoleLabel}办理，当前页面只供查看。`
  const canReadMaterials = Boolean((materialContext || getEngineeringMaterialOrderContext(selectedTask)) && canReadEngineeringMaterial(adminProfile))
  const inlineReview = canReadMaterials && !processingComplete && Boolean(materialContext) &&
    ['engineering_material_boss_review', 'engineering_material_finance_review'].includes(selectedTask.task_group)
  const taskResources = canReadMaterials ? (
    <div className="mobile-detail-footer-resources">
      <EngineeringMaterialTaskSummaryEntry key={selectedTask.id} task={selectedTask} profile={adminProfile} mobile compact inline={inlineReview} buttonText={inlineReview ? '用料明细' : '材料汇总'} />
    </div>
  ) : null
  const taskAttachments = <MobileTaskAttachments task={selectedTask} canManage={canManageAttachments} compact={inlineReview} />
  const deviceNotice = taskDeviceNotice(selectedTask)
  const business = factRows.length || canOpenProductionArrangement || relatedDocuments.length ? (
    <>
      {factRows.length ? (
        <dl className="mobile-detail-facts">
          {factRows.map(([label, value]) => <div key={label} className="mobile-detail-fact"><dt>{label}</dt><dd>{mobileFactValueText(value)}</dd></div>)}
        </dl>
      ) : null}
      {canOpenProductionArrangement ? (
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
            className="mobile-detail-primary mt-4 min-h-11 w-full rounded-xl bg-blue-600 px-4 py-3 text-base font-semibold text-white"
            onClick={() => setProductionArrangementOpen(true)}
          >
            安排本厂 / 外发
          </button>
        </section>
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
      className="mobile-role-tasks-page mobile-role-tasks-page--detail mobile-role-tasks-page--task-info mobile-task-screen md:rounded-[28px] md:border md:border-slate-200 md:shadow-xl"
      data-testid="mobile-task-detail-screen"
    >
      <MobileTaskFlowHeader
        backLabel={flowView.active ? '返回任务信息' : backLabel}
        reading={reading}
        setReading={setReading}
        canOpenProcess={canOpenProcess}
        canOpenReceipt={canViewReceipt}
        currentStep="detail"
        onBack={flowView.active ? flowView.close : onBack}
        onOpenProcess={() =>
          canOpenRecorded ? onOpenRecordedAction() : canOpenBusiness ? onOpenTaskForm() : canProcessMaterial
            ? onOpenAction?.()
            : onOpenAction?.(
                selectedCanUrge && !selectedCanOperate ? 'urge' : undefined
              )
        }
        onOpenReceipt={onViewReceipt}
        processUnavailableLabel={processUnavailableLabel}
        showSteps={!flowView.active}
        title={flowView.showData ? '任务资料' : '任务详情'}
        trailing={flowView.active ? null : <WorkflowTaskCopySummary task={selectedTask} assigneeLabel={assigneeLabel} compact />}
      />

      <main className="mobile-role-tasks-page__detail-main mobile-detail-content">
        {terminal && <WorkflowTaskReceipt task={selectedTask} events={taskEvents} state={taskEventsState} sourceReadback={sourceReadback} />}
        <WorkflowTaskInformation
          view={flowView}
          details={flowView.showData && <WorkflowTaskDetails standalone task={selectedTask} events={taskEventsState === 'ready' ? taskEvents : []} />}
          overview={(
            <>
              <WorkflowTaskInfoCard
                inlineData
                view={flowView}
                task={selectedTask}
                title={getWorkflowTaskDisplayName(selectedTask)}
                status={<span className={`mobile-task-flow-status ${selectedSeverity.badgeClass}`}>{taskStatusLabel}</span>}
                source={<div className="mobile-detail-source"><WorkflowTaskSource task={selectedTask} label={relatedSource} /></div>}
                summary={<WorkflowTaskCurrentSummary appearance="facts" task={selectedTask} roleLabel={ownerRoleLabel} assigneeLabel={assigneeLabel} events={taskEventsState === 'ready' ? taskEvents : []} processContext={processContextState === 'ready' ? processContext : null} reason={isTaskRisk(selectedTask) ? taskReason : ''} reasonLabel={taskReasonLabel} contact={exceptionContact} guidance={actionGuidance} />}
              />
              {deviceNotice ? <p className="mobile-task-device-notice">{deviceNotice}</p> : null}
            </>
          )}
          business={sourcePreview ? <>{sourcePreview}{business}</> : business}
          businessNotice={canReadMaterials ? '本次用料资料可从材料汇总查看' : undefined}
          handling={{
            task: selectedTask,
            materialTools: inlineReview ? <>{taskResources}{taskAttachments}</> : null,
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
                className="mobile-detail-section workflow-task-info-card workflow-task-info-card--records"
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
                <section className="mobile-role-detail-exception rounded-2xl border border-orange-200 bg-orange-50 px-4 py-4 text-base text-orange-800">
                  <div className="font-semibold">异常上报</div>
                  <div className="mt-2 break-words leading-6">
                    {selectedTask.mobile_exception_report.reason || '已记录异常'}
                  </div>
                </section>
              ) : null}
              {savedEvidenceRefs.length > 0 ? (
                <section
                  data-testid="mobile-role-historical-evidence"
                  className="mobile-role-historical-evidence rounded-xl border p-3"
                >
                  <h2 className="text-sm font-semibold">
                    历史处理线索
                  </h2>
                  <div className="mt-2 flex flex-wrap gap-2">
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
        {!flowView.active ? <MobileBackToTop /> : null}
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

      <div className={`mobile-role-action-bar${canReadMaterials ? ' mobile-role-action-bar--with-resources' : ''}`} hidden={flowView.active || inlineReview}>
        {!inlineReview && taskAttachments}
        {!inlineReview && taskResources}
        <WorkflowTaskSecondaryActions compact actions={detailActions} disabled={actionAccess?.loading || actionAccess?.failed} />
        {retryAccess ? (
          <button
            type="button"
            className="mobile-detail-primary mobile-role-action-bar__button min-h-12 w-full rounded-xl bg-blue-600 px-4 py-3 text-base font-semibold text-white"
            onClick={retryAccess}
          >
            <ReloadOutlined className="mr-2" aria-hidden="true" />
            重新确认
          </button>
        ) : actionAccess?.loading ? (
          <button
            type="button"
            className="mobile-role-action-bar__button min-h-12 w-full rounded-xl bg-slate-100 px-4 py-3 text-base font-semibold text-slate-500"
            disabled
          >
            <LoadingOutlined className="mr-2" spin aria-hidden="true" />
            正在确认
          </button>
        ) : canChooseWorkflow && !inlineReview ? (
          <button
            type="button"
            className="mobile-detail-primary mobile-role-action-bar__button"
            onClick={() => onOpenAction(selectedCanUrge && !selectedCanOperate ? 'urge' : undefined)}
          >
            {selectedCanUrge && !selectedCanOperate ? '催办任务' : '选择处理方式'}
          </button>
        ) : selectedHasActionCapability && !detailActions.length && !terminal && !desktopHandling && !canOpenProcess ? (
          <button
            type="button"
            className="mobile-role-action-bar__button min-h-12 w-full rounded-xl bg-slate-100 px-4 py-3 text-base font-semibold text-slate-500"
            disabled
          >
            {processUnavailableLabel}
          </button>
        ) : null}
      </div>
    </div>
  )
}
