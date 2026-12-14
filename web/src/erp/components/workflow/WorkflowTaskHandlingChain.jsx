import React from 'react'
import { createPortal } from 'react-dom'
import { ArrowRightOutlined, ForkOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { getEngineeringMaterialRequest } from '../../api/masterDataOrderApi.mjs'
import { getWorkflowTaskSourceProcess } from '../../api/workflowApi.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import {
  canReadEngineeringMaterial,
  getEngineeringMaterialTaskContext,
  isEngineeringMaterialTask,
} from '../../utils/engineeringMaterialTask.mjs'
import {
  buildCurrentTaskStageModel,
  buildEngineeringMaterialStageModel,
} from '../../utils/workflowTaskHandlingChain.mjs'
import { getProcessLabel } from '../../utils/processRuntimePresentation.mjs'
import WorkflowProcessStageTrack from './WorkflowProcessStageTrack.jsx'
import EngineeringMaterialPurchaseOrders from '../sales-orders/EngineeringMaterialPurchaseOrders.jsx'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { WorkflowTaskSourceProcess, WorkflowTrackingDetailPane } from './WorkflowTrackingDrawer.jsx'
import WorkflowBusinessChain from './WorkflowBusinessChain.jsx'
import { supportsWorkflowBusinessChain } from '../../utils/workflowBusinessChain.mjs'
import { trackingRefForWorkflowTask } from '../../utils/workflowTracking.mjs'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import WorkflowTaskScopeHelp from './WorkflowTaskScopeHelp.jsx'

const SOURCE_PROCESS_PERMISSIONS = {
  sales_order: PermissionCode.SALES_ORDER_READ,
  purchase_order: PermissionCode.PURCHASE_ORDER_READ,
}

function TaskProgressRow({ title, kind, subtitle, summary, unavailable, children, ...actionProps }) {
  const subtitleID = React.useId()

  return (
    <div className="workflow-task-progress__row">
      {unavailable ? null : (
        <button
          {...actionProps}
          type="button"
          className="workflow-task-progress__button"
          aria-describedby={subtitle ? subtitleID : undefined}
        >
          {children}
        </button>
      )}
      <div className="workflow-task-progress__identity">
        <ForkOutlined className="workflow-task-section-heading__icon" aria-hidden="true" />
        <div className="workflow-task-progress__copy">
          <div className="workflow-task-progress__title">
            <h3 className="workflow-task-progress__heading">{title}</h3>
            <span className="workflow-task-progress__help"><WorkflowTaskScopeHelp kind={kind} title={title} /></span>
          </div>
          {subtitle ? <span id={subtitleID} className="workflow-task-progress__subtitle">{subtitle}</span> : null}
        </div>
      </div>
      {summary ? <span className="workflow-task-section-summary__status">{summary}</span> : null}
    </div>
  )
}

export default function WorkflowTaskHandlingChain({
  onOpenTracking,
  trackingHost,
  onOpenTask,
  task,
  profile,
  processContext,
  processContextState = 'idle',
  onRetryProcess,
  variant = 'desktop',
  focused = false,
  orderReturn,
  onProgressRestored,
  showEmptySections = false,
}) {
  const source = getEngineeringMaterialTaskContext(task)
  const processLinked = Boolean(task?.process_instance_id)
  const materialTask = isEngineeringMaterialTask(task)
  const canRead = canReadEngineeringMaterial(profile)
  const taskID = task?.id
  const sourceType = task?.source_type
  const sourceID = task?.source_id
  const sourceNo = task?.source_no
  const sourcePermission = SOURCE_PROCESS_PERMISSIONS[sourceType]
  const sourceProcessSupported = !processLinked && task?.task_group === 'business_followup' && Boolean(sourcePermission && sourceID && sourceNo)
  const canReadSourceProcess = sourceProcessSupported && hasActionPermission(profile, sourcePermission)
  const sourceKey = JSON.stringify([adminAccessRequestIdentity(profile), taskID, task?.version, sourceType, sourceID, sourceNo,
    source?.orderID, source?.requestID, canRead, canReadSourceProcess])
  const orderID = source?.orderID
  const requestID = source?.requestID
  const [result, setResult] = React.useState(null)
  const [reload, setReload] = React.useState(0)
  const trackingOpen = Boolean(trackingHost)
  const trackingWasOpen = React.useRef(trackingOpen)
  const orderSupported = supportsWorkflowBusinessChain(task)
  const canReadOrderChain = orderSupported && hasActionPermission(profile, PermissionCode.WORKFLOW_TASK_READ)
  React.useEffect(() => {
    if (trackingOpen && !trackingWasOpen.current) setReload((value) => value + 1)
    trackingWasOpen.current = trackingOpen
  }, [trackingOpen])
  React.useEffect(() => {
    if (!canReadSourceProcess) return undefined
    const controller = new AbortController()
    setResult(null)
    getWorkflowTaskSourceProcess({ id: taskID, source_type: sourceType, source_id: sourceID, source_no: sourceNo }, { signal: controller.signal })
      .then((process) => {
        if (!controller.signal.aborted) setResult({ key: sourceKey, process, state: 'ready' })
      }, (error) => {
        if (!controller.signal.aborted) setResult({ key: sourceKey, state: isSourceActionPermissionDenied(error) ? 'denied' : 'error' })
      })
    return () => controller.abort()
  }, [canReadSourceProcess, reload, sourceKey, taskID, sourceType, sourceID, sourceNo])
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
        const model = buildEngineeringMaterialStageModel(task, request)
        setResult({ key: sourceKey, model, request, state: model ? 'ready' : 'error' })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ key: sourceKey, state: isSourceActionPermissionDenied(error) ? 'denied' : 'error' })
        }
      })
    return () => controller.abort()
  }, [sourceKey, processLinked, reload, orderID, requestID, canRead, task])

  if (!task) return null
  const current = result?.key === sourceKey ? result : null
  const sourceProcess = canReadSourceProcess ? current?.process : null
  const state = processLinked
    ? processContextState
    : sourceProcessSupported && !canReadSourceProcess
      ? 'denied'
      : canReadSourceProcess || (materialTask && source && canRead)
        ? current?.state || 'loading'
        : 'ready'
  const model = processLinked
    ? null
    : materialTask && canRead && source
      ? current?.model
      : orderSupported ? null : buildCurrentTaskStageModel(task)
  const retry = processLinked
    ? onRetryProcess
    : () => setReload((value) => value + 1)
  const standaloneTask = !processLinked && !materialTask && model?.handoffKind === 'task' && model.items.length === 1
  const canTrack = state === 'ready' && (processLinked ? processContext : sourceProcess || (materialTask && canRead && current?.model))
  const materialUnavailable = materialTask && !processLinked && (!source || !canRead)
  const materialNotice = source ? '当前账号未开放用料审批记录查看。' : '用料来源无法核对，请刷新任务。'
  const flowDenied = state === 'denied'
  const flowUnavailable = flowDenied || (showEmptySections && ((!processLinked && !canReadSourceProcess && (!materialTask || materialUnavailable)) || (state === 'ready' && !canTrack)))
  const flowSummary = showEmptySections && standaloneTask && flowUnavailable && state === 'ready' && !canTrack ? model.handoffLabel : ''
  const deniedNotice = '当前账号无权查看流程详情。'
  let trackingOverview
  if (trackingHost && !canTrack) {
    if (flowDenied) {
      trackingOverview = <AppEmpty variant="compact" state="denied" description={deniedNotice} />
    } else if (materialUnavailable) {
      trackingOverview = <AppEmpty variant="compact" state={source ? 'denied' : 'error'} description={materialNotice} />
    } else if (state === 'idle' || state === 'loading') {
      trackingOverview = <AppEmpty variant="compact" state="loading" description="正在读取流程详情…" />
    } else if (state === 'error') {
      trackingOverview = (
        <AppEmpty variant="compact" state="error" description="暂时无法读取流程详情">
          {retry ? <Button size="small" onClick={retry}>重新读取</Button> : null}
        </AppEmpty>
      )
    } else {
      trackingOverview = <AppEmpty variant="compact" description="暂无可查看的流程详情" />
    }
  }
  if (trackingHost && sourceProcess) trackingOverview = <WorkflowTaskSourceProcess key={sourceKey} process={sourceProcess} />

  const currentProgressTitle = sourceProcess ? (sourceProcess.process_instance ? `来源单据 · ${getProcessLabel(sourceProcess.process_instance)}` : '来源用料审批')
    : processContext ? getProcessLabel(processContext.process_instance) : model?.processLabel
  return (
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
      <section className="workflow-task-progress" aria-label="本次流程">
        <TaskProgressRow
          title="本次流程"
          kind="flow"
          unavailable={flowUnavailable}
          subtitle={flowSummary ? undefined : currentProgressTitle}
          summary={flowSummary}
          aria-label="查看流程详情"
          onClick={(event) => onOpenTracking?.(event.currentTarget)}
        >
          查看流程详情<ArrowRightOutlined aria-hidden="true" />
        </TaskProgressRow>
        {state === 'loading' || state === 'idle' ? (
          <p className="workflow-task-progress__content" role="status">正在读取任务处理链</p>
        ) : state === 'error' ? (
          <div className="workflow-task-progress__content" role="alert">
            <p>暂时无法读取任务处理链，请重新读取。</p>
            {retry ? (
              <Button size="small" onClick={retry}>
                重新读取
              </Button>
            ) : null}
          </div>
        ) : processLinked || flowSummary ? null : standaloneTask ? (
          <p className="workflow-task-progress__content erp-task-handling-note">{model.handoffLabel}</p>
        ) : model ? (
          <div className="workflow-task-progress__content">
            <WorkflowProcessStageTrack key={task.id} model={model} variant={variant} focusCurrent compact={focused} hideLinkedCurrent={focused} />
          </div>
        ) : null}
        {state === 'ready' && current?.model ? (
          <div className="workflow-task-progress__content">
            <EngineeringMaterialPurchaseOrders
              request={current.request}
              canOpen={hasActionPermission(profile, PermissionCode.PURCHASE_ORDER_READ)}
              task={task}
              adminID={profile?.id}
            />
          </div>
          ) : null}
        {materialUnavailable || flowDenied || (flowUnavailable && !model) ? (
          <p className="workflow-task-progress__content erp-material-summary-hint">
            {flowDenied ? deniedNotice : materialUnavailable ? materialNotice : processLinked ? '暂无可查看的流程详情' : '未关联正式流程'}
          </p>
        ) : null}
      </section>
      {canReadOrderChain || showEmptySections ? (
        <WorkflowBusinessChain mobile={variant === 'mobile'} task={task} profile={profile} onOpenTask={onOpenTask} returnTo={orderReturn} onProgressRestored={onProgressRestored} showGuidance={variant !== 'mobile'} />
      ) : null}
      {trackingHost ? createPortal(
        <WorkflowTrackingDetailPane embedded mobile={variant === 'mobile'} trackingRef={canTrack && !sourceProcess ? trackingRefForWorkflowTask(task) : null} overview={trackingOverview} refreshKey={task.version} />,
        trackingHost
      ) : null}
    </section>
  )
}
