import React from 'react'
import { CheckOutlined, ForkOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { MaterialRequestStatus, ProcessStatus, SalesOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import MaterialCheck from '../sales-orders/MaterialCheck.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { getEngineeringMaterialRequest } from '../../api/masterDataOrderApi.mjs'
import { getWorkflowTaskSourceProcess } from '../../api/workflowApi.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import {
  canReadEngineeringMaterial,
  getEngineeringMaterialTaskContext,
  isEngineeringMaterialTask,
} from '../../utils/engineeringMaterialTask.mjs'
import { buildEngineeringMaterialStageModel } from '../../utils/workflowTaskHandlingChain.mjs'
import { buildWorkflowProcessStageModel, recordedProcessNodes } from '../../utils/processRuntimePresentation.mjs'
import './workflowProcessStageTrack.css'
import EngineeringMaterialPurchaseOrders from '../sales-orders/EngineeringMaterialPurchaseOrders.jsx'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { WorkflowTaskSourceProcess, WorkflowTrackingDetailPane } from './WorkflowTrackingDrawer.jsx'
import { PageTabContent } from '../PageTabHierarchy.jsx'
import WorkflowBusinessChain from './WorkflowBusinessChain.jsx'
import { supportsWorkflowBusinessChain } from '../../utils/workflowBusinessChain.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'
import { buildTrackingStageModel, taskSourceTrackingData, trackingRefForWorkflowTask, trackingStatus, trackingTitle } from '../../utils/workflowTracking.mjs'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import WorkflowTaskScopeHelp from './WorkflowTaskScopeHelp.jsx'
import WorkflowTaskRouteTag from './WorkflowTaskRouteTag.jsx'

const SOURCE_PROCESS_PERMISSIONS = {
  sales_order: PermissionCode.SALES_ORDER_READ,
  purchase_order: PermissionCode.PURCHASE_ORDER_READ,
}

function TaskProgressRow({ subtitle, children, ...actionProps }) {
  const subtitleID = React.useId()

  return (
    <div className="workflow-task-progress__row">
      <h4 className="workflow-task-detail-flow__label">本次流程</h4>
      <div id={subtitleID} className="workflow-task-progress__subtitle">{subtitle}</div>
      {children && (
        <button
          {...actionProps}
          type="button"
          className="erp-icon-action workflow-task-progress__button"
          aria-describedby={subtitleID}
        >
          {recordActionIcons.reload}
          {children}
        </button>
      )}
    </div>
  )
}

const STEP_MARKERS = { blocked: '!', rejected: '↩', withdrawn: '−', active: '●', waiting: '○' }

function StageSummary({ model, material, task, instance, sourceData }) {
  if (!model) return null
  const ended = instance?.status === ProcessStatus.COMPLETED
  const active = model.items.filter((item) => item.current)
  const parallel = active.length > 1
  // 结束结果在标题显示一次。系统结束节点和长流程的早期步骤仍可在详情逐项查阅。
  const steps = ended ? model.items.filter((item) => !item.end) : model.items
  const long = steps.length > 4
  const visible = parallel ? active : long ? steps.filter((item, index) => item.current || index >= steps.length - 3) : steps
  const nextFinance = material?.status === MaterialRequestStatus.SUBMITTED &&
    material.order_status === SalesOrderStatus.ACTIVE && active.some((step) => step.key === 'boss_review')
  const actor = !instance && task.assignee_id && !task.discovery?.assignee_name ? task.assignee_name : ''
  const reason = ended && instance.resolution_reason?.trim()
  const handoff = !ended && !parallel && (!material || (!active.length && !material.finance_reviewed_at)) && model.handoffLabel
  return (
    <div className="workflow-task-progress__content" data-handoff-kind={model.handoffKind}>
      {parallel ? <p>并行在办 {active.length} 项</p> : null}
      {visible.length > 0 && (
        <ol className="workflow-task-steps" aria-label={model.processLabel} data-parallel={parallel || undefined}>
          {visible.map((item) => (
            <li key={item.key} data-tone={item.tone} data-linked-task={item.linked || undefined} aria-current={item.current ? 'step' : undefined}>
              <span aria-hidden="true">{item.tone === 'completed' ? <CheckOutlined /> : STEP_MARKERS[item.tone]}</span>
              <strong>{item.label}{item.attemptLabel && ` · ${item.attemptLabel}`}</strong>
              <small>
                {[
                  item.current && (item.roleLabel || (parallel ? '岗位待确认' : '')),
                  item.current && item.linked && actor,
                  item.statusLabel,
                ].filter(Boolean).join(' · ')}
                {item.linked && !sourceData && <WorkflowTaskRouteTag task={task} showCritical={false} />}
              </small>
            </li>
          ))}
          {nextFinance && <li data-tone="waiting"><span aria-hidden="true">{STEP_MARKERS.waiting}</span><strong>财务审核</strong><small>同意后流转</small></li>}
        </ol>
      )}
      {steps.length > visible.length && <p>共 {steps.length} 个办理步骤，另 {steps.length - visible.length} 步见流程详情</p>}
      {handoff && <p>{handoff}</p>}
      {reason && <p>结束原因：{reason}</p>}
    </div>
  )
}

function progressSubtitle(title, status, instance, approvedAt) {
  const ended = instance?.status === ProcessStatus.COMPLETED
  if (!title) return null
  const time = ended ? instance.resolved_at || instance.completed_at : approvedAt
  const outcome = ended && !instance.resolution_kind ? '结束结果待确认' : status
  return (
    <>
      <span>{[title, outcome].filter(Boolean).join(' · ')}</span>
      {time ? <time>{formatWorkflowTaskEventTime(time)}</time> : null}
    </>
  )
}

export default function WorkflowTaskHandlingChain({
  onMaterialDecision,
  materialTools,
  sourceDenied = false,
  renderBusiness,
  task,
  profile,
  processContext,
  processContextState = 'idle',
  onRetryProcess,
  variant = 'desktop',
  reading = 'related',
}) {
  const source = getEngineeringMaterialTaskContext(task)
  const processLinked = Boolean(task?.process_instance_id)
  const materialTask = isEngineeringMaterialTask(task)
  const canRead = !sourceDenied && canReadEngineeringMaterial(profile)
  const taskID = task?.id
  const sourceType = task?.source_type
  const sourceID = task?.source_id
  const sourceNo = task?.source_no
  const sourcePermission = SOURCE_PROCESS_PERMISSIONS[sourceType]
  const sourceProcessSupported = !processLinked && task?.task_group === 'business_followup' && Boolean(sourcePermission && sourceID && sourceNo)
  const canReadSourceProcess = !sourceDenied && sourceProcessSupported && hasActionPermission(profile, sourcePermission)
  const sourceKey = JSON.stringify([adminAccessRequestIdentity(profile), taskID, task?.version, task?.task_group, sourceType, sourceID, sourceNo,
    source?.orderID, source?.requestID, task?.process_instance_id, task?.process_node_instance_id, Boolean(profile?.disabled), canRead, canReadSourceProcess])
  const [relatedScope, setRelatedScope] = React.useState(null)
  // 同一账号和任务版本内保留已打开的关联清单，首次进入前不读取。
  if (reading === 'related' && relatedScope !== sourceKey) setRelatedScope(sourceKey)
  const orderID = source?.orderID
  const requestID = source?.requestID
  const [result, setResult] = React.useState(null)
  const [reload, setReload] = React.useState(0)
  const detailID = React.useId()
  const orderSupported = supportsWorkflowBusinessChain(task)
  const relatedOpened = relatedScope === sourceKey
  React.useEffect(() => {
    if (!relatedOpened || !canReadSourceProcess) return undefined
    const controller = new AbortController()
    setResult((previous) => previous?.key === sourceKey && previous.process ? previous : null)
    getWorkflowTaskSourceProcess({ id: taskID, source_type: sourceType, source_id: sourceID, source_no: sourceNo }, { signal: controller.signal })
      .then((process) => {
        if (!controller.signal.aborted) setResult({ key: sourceKey, process, reload, state: 'ready' })
      }, (error) => {
        if (!controller.signal.aborted) setResult({ key: sourceKey, state: isSourceActionPermissionDenied(error) ? 'denied' : 'error' })
      })
    return () => controller.abort()
  }, [relatedOpened, canReadSourceProcess, reload, sourceKey, taskID, sourceType, sourceID, sourceNo])
  React.useEffect(() => {
    if (processLinked || !orderID || !requestID || !canRead) return undefined
    const controller = new AbortController()
    setResult(null)
    getEngineeringMaterialRequest(
      { sales_order_id: orderID, request_id: requestID },
      { signal: controller.signal }
    )
      .then((request) => {
        if (controller.signal.aborted) return
        setResult({ key: sourceKey, request, state: 'ready' })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ key: sourceKey, state: isSourceActionPermissionDenied(error) ? 'denied' : 'error' })
        }
      })
    return () => controller.abort()
  }, [sourceKey, processLinked, reload, orderID, requestID, canRead])

  if (!task) return null
  const read = result?.key === sourceKey ? result : null
  const materialModel = read?.request && buildEngineeringMaterialStageModel(task, read.request)
  const current = read?.request
    ? materialModel ? { ...read, model: materialModel } : { state: 'error' }
    : read
  const sourceProcess = canReadSourceProcess ? current?.process : null
  const state = processLinked
    ? processContextState
    : sourceProcessSupported && !canReadSourceProcess
      ? 'denied'
      : canReadSourceProcess || (materialTask && source && canRead)
        ? current?.state || 'loading'
        : 'ready'
  const model = !processLinked && materialTask && canRead && source ? current?.model : null
  const retry = processLinked
    ? onRetryProcess
    : () => setReload((value) => value + 1)
  const canTrack = state === 'ready' && (processLinked ? processContext : sourceProcess || (materialTask && canRead && current?.model))
  const materialUnavailable = materialTask && !processLinked && (!source || !canRead)
  const materialNotice = source ? '当前账号未开放用料审批记录查看。' : '用料来源无法核对，请刷新任务。'
  const flowDenied = state === 'denied'
  const noFlow = state === 'ready' && !canTrack && !materialUnavailable && !model
  const deniedNotice = '当前账号无权查看流程详情。'
  const sourceData = sourceProcess && taskSourceTrackingData(sourceProcess)
  const summary = processLinked && state === 'ready' && processContext
    ? buildWorkflowProcessStageModel(processContext)
    : sourceData ? buildTrackingStageModel(sourceData) : model
  const instance = processLinked ? processContext?.process_instance : sourceProcess?.process_instance
  const title = sourceData
    ? sourceProcess.process_instance ? `来源单据 · ${trackingTitle(sourceData.summary)}` : trackingTitle(sourceData.summary)
    : summary?.processLabel
  const approvedAt = sourceData?.material_review?.finance_reviewed_at || current?.request?.finance_reviewed_at
  const status = sourceData ? trackingStatus(sourceData.summary) : approvedAt ? summary.summaryLabel : summary?.statusLabel
  const noFlowNotice = processLinked ? '暂无可查看的流程详情' : '未关联正式流程'
  let subtitle = progressSubtitle(title, status, instance, approvedAt)
  if (state === 'loading' || state === 'idle') {
    subtitle = <span role="status">正在读取任务处理链</span>
  } else if (flowDenied) {
    subtitle = deniedNotice
  } else if (state === 'error') {
    subtitle = <span role="alert">{retry ? '暂时无法读取任务处理链，请重新读取。' : '暂时无法读取任务处理链。'}</span>
  } else if (materialUnavailable) {
    subtitle = materialNotice
  } else if (noFlow) {
    subtitle = noFlowNotice
  }
  const materialReview = !sourceDenied && current?.model && current.request && task.task_group !== 'engineering_material_revision'
    ? <MaterialCheck key={sourceKey} request={current.request} onChoose={onMaterialDecision} tools={materialTools} task={task} profile={profile} />
    : !sourceDenied && materialTools && <div className="workflow-material-check__links">{materialTools}</div>
  if (!orderSupported && !processLinked && !materialTask) {
    return (
      <>
        {renderBusiness?.(null)}
        {reading === 'related' ? <AppEmpty variant="inline" description="当前为独立事项，无关联单据流程" /> : null}
      </>
    )
  }
  const matchesProgress = (detail) => {
    if (current?.request) {
      return detail.material_review.status === current.request.status &&
        detail.material_review.order_status === current.request.order_status
    }
    const nodes = recordedProcessNodes(detail.nodes)
    return detail.summary.status === instance.status &&
      detail.summary.resolution_kind === (instance.resolution_kind ?? null) &&
      nodes.length === summary.items.length &&
      nodes.every((node, index) => node.id === summary.items[index].id && node.status === summary.items[index].status)
  }
  return (
    <>
      {renderBusiness ? renderBusiness(materialReview) : materialReview && <div hidden={reading !== 'context'}>{materialReview}</div>}
      {relatedOpened && (
        <div hidden={reading !== 'related'}>
          <section
            className="workflow-task-detail-flow"
            aria-label="任务处理链"
            data-testid={
              variant === 'mobile'
                ? 'mobile-task-process-context'
                : 'workflow-task-handling-chain'
            }
            data-process-state={state}
          >
            <div className="workflow-task-progress">
              <section aria-label="本次流程">
                <section className="workflow-task-progress__group" aria-label="任务进度">
                  <WorkSectionHeading title="任务进度" icon={ForkOutlined} help={<WorkflowTaskScopeHelp kind="flow" />} />
                  <TaskProgressRow subtitle={subtitle} onClick={retry}>
                    {state === 'error' && retry ? '重新读取' : variant === 'mobile' && canTrack && retry ? '刷新流程' : null}
                  </TaskProgressRow>
                  {canTrack ? <StageSummary model={summary} material={current?.request} task={task} instance={instance} sourceData={sourceData} /> : null}
                </section>
                {canTrack && (
                  <WorkflowTrackingDetailPane
                    key={sourceKey}
                    embedded
                    taskInline
                    mobile={variant === 'mobile'}
                    paneID={detailID}
                    taskProgress={sourceData ? null : { matches: matchesProgress, reload: retry }}
                    trackingRef={sourceData ? null : trackingRefForWorkflowTask(task)}
                    overview={sourceData && (current.reload === reload
                      ? <WorkflowTaskSourceProcess data={sourceData} source={sourceProcess.source} />
                      : <p role="status">正在核对来源流程</p>)}
                    refreshKey={task.version}
                  />
                )}
                {state === 'ready' && current?.model ? (
                  <div className="workflow-task-progress__content">
                    <EngineeringMaterialPurchaseOrders
                      request={current.request}
                      canPrint={hasActionPermission(profile, PermissionCode.PURCHASE_ORDER_READ)}
                    />
                  </div>
                ) : null}
              </section>
              {orderSupported && (
                <PageTabContent active>
                  <WorkflowBusinessChain task={task} profile={profile} mobile={variant === 'mobile'} />
                </PageTabContent>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  )
}
