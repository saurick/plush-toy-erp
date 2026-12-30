import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownOutlined, ArrowUpOutlined, ClockCircleOutlined, ExclamationCircleOutlined, ForkOutlined, HistoryOutlined, LeftOutlined, ProfileOutlined, ReloadOutlined, TeamOutlined } from '@ant-design/icons'
import { Alert, Button, Space, Spin, Timeline } from 'antd'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import WorkflowDuration from './WorkflowDuration.jsx'
import { timedTrackingStages } from './workflowDurations.mjs'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { ProcessStatus } from '@/common/consts/statuses.generated.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { getWorkflowTask, getWorkflowTracking } from '../../api/workflowApi.mjs'
import { getProcessNodeLabel, getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { formatWorkflowTaskEventTime, presentWorkflowTaskEvent } from '../../utils/workflowTaskEventPresentation.mjs'
import { buildTrackingCurrentProgress, isFlowTracking, MATERIAL_REVIEW_TRACKING_KIND, trackingHandoff, trackingResponsibilityParts, trackingStatus, trackingStatusColor, trackingTitle } from '../../utils/workflowTracking.mjs'
import { BusinessEventMark, BusinessStateText, BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import TrackingWorkspace from './TrackingWorkspace.jsx'
import WorkflowTaskIcon from './WorkflowTaskIcon.jsx'
import WorkflowProcessStageTrack from './WorkflowProcessStageTrack.jsx'
import WorkflowResponsibilities from './WorkflowResponsibilities.jsx'
import WorkflowInitiator from './WorkflowInitiator.jsx'
import WorkflowExceptionPanel from './WorkflowExceptionPanel.jsx'
import { getWorkflowTaskSourceNo } from '../../utils/dashboardTaskDisplay.mjs'
import WorkflowTaskIdentity from './WorkflowTaskIdentity.jsx'
import { WorkflowTaskCopySummary, WorkflowTaskSource } from './WorkflowTaskCopy.jsx'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import { getWorkflowTaskIdentity } from '../../utils/workflowTaskIdentity.mjs'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import { isWorkflowApprovalTask } from '../../utils/workflowTaskActionContract.mjs'
import { businessTagColor } from '../../utils/businessStatusTone.mjs'
import './workflowTaskInfoCard.css'
import './workflowTaskInformation.css'
import './workflowTracking.css'

function TrackingHeading({ icon, children, extra, headingRef }) {
  return (
    <WorkSectionHeading flat icon={icon} title={children} headingRef={headingRef}>
      {extra}
    </WorkSectionHeading>
  )
}

function TrackingExceptions({ workspace, profile, trackingRef, onOpenTask, refreshKey, mobile, scrollRef, active }) {
  return (
    <section className="erp-workflow-tracking-exceptions">
      <TrackingHeading icon={ExclamationCircleOutlined}>
        {trackingRef.kind === 'task' ? '本任务异常跟踪' : '本流程异常跟踪'}
      </TrackingHeading>
      <WorkflowExceptionPanel inlineTasks={workspace} profile={profile} trackingRef={trackingRef} onOpenTask={onOpenTask} compact mobile={mobile} active={active} scrollContainerRef={scrollRef} refreshKey={refreshKey} />
    </section>
  )
}

function TrackingAssociation({ summary }) {
  const { items } = getWorkflowTaskIdentity(summary)
  if (!items.length) return null
  return (
    <section className="erp-workflow-tracking-identity">
      <TrackingHeading icon={ProfileOutlined} extra={<span className="erp-workflow-tracking-identity-count">{items.length} 项</span>}>
        关联产品与物料
      </TrackingHeading>
      <div className="erp-workflow-tracking-identity-body">
        <WorkflowTaskIdentity task={summary} summaryCopyable={false} />
        <WorkflowTaskCopySummary task={summary} compact includeTask={false} includeLink={false} />
      </div>
    </section>
  )
}

function StepRecords({ step, truncated }) {
  return (
    <div className="workflow-step-records" aria-label="审批意见与交接记录" role="group">
      {step.records.map((entry) => (
        <p key={entry.key}>
          {entry.timeLabel} · {entry.actorLabel} · {entry.label}
          {entry.transitionLabel && (entry.taskTransition || entry.sourceTransition) && ` · ${entry.transitionLabel}`}
          {entry.reason && ` · ${entry.reason}`}
        </p>
      ))}
      {!step.records.length && <p>暂无可见的审批或交接记录</p>}
      {truncated && <p>仅列出已加载的记录，可在处理记录中加载更早记录。</p>}
    </div>
  )
}

function InlineJourney({ model, progress, summary, showResponsibilities, truncated }) {
  const [picked, setPicked] = useState(null)
  const steps = model?.items || []
  const parallel = steps.filter((step) => step.current).length > 1
  const pending = progress.filter((step) => !steps.some((item) => item.current && step.nodeID != null && step.nodeID === item.id))
  return (
    <div className="workflow-inline-journey">
      {model?.loopLabel && <strong className="workflow-process-stage__return">↩ {model.loopLabel}</strong>}
      {steps.length ? (
        <ol aria-label="本次流程步骤" data-parallel={parallel || undefined}>
          {steps.map((item) => {
            const assigned = item.current ? progress.filter((step) => step.nodeID != null && step.nodeID === item.id) : []
            return (
              <li key={item.key} data-tone={item.tone} aria-current={item.current ? 'step' : undefined}>
                <div className="workflow-inline-journey__row">
                  <button type="button" className="erp-task-title-entry" aria-pressed={picked === item.key} onClick={() => setPicked(picked === item.key ? null : item.key)}>
                    <strong>{item.label}{item.attemptLabel && ` · ${item.attemptLabel}`}</strong>{recordActionIcons.view}
                  </button>
                  <span className="workflow-inline-journey__status">{item.statusLabel}</span>
                  {!assigned.length && <span>{item.roleLabel}</span>}
                  {item.actor && <span>{item.actor}</span>}
                </div>
                {(item.startedAtLabel || item.completedAtLabel) && (
                  <div className="workflow-inline-journey__row workflow-inline-journey__times">
                    {item.startedAtLabel && item.startedAtLabel === item.completedAtLabel ? (
                      <span>开始与结束 <time>{item.completedAtLabel}</time></span>
                    ) : (
                      <>
                        {item.startedAtLabel && <span>开始 <time>{item.startedAtLabel}</time></span>}
                        {item.completedAtLabel && <span>结束 <time>{item.completedAtLabel}</time></span>}
                      </>
                    )}
                  </div>
                )}
                <WorkflowDuration seconds={item.seconds} longest={model.longest} label={item.current ? '已停留' : '历时'} />
                {item.reason && <p>{item.reason}</p>}
                {picked === item.key && <StepRecords step={item} truncated={truncated} />}
                {assigned.map((step) => (
                  <div className="workflow-inline-journey__row" key={step.key}>
                    {showResponsibilities && <WorkflowResponsibilities items={[step.responsibility]} />}
                    {step.reason && <span>{step.reasonLabel} · {step.reason}</span>}
                    <span className="workflow-inline-journey__instruction">{step.nextStep}</span>
                  </div>
                ))}
              </li>
            )
          })}
        </ol>
      ) : <p>暂无可查看的流转步骤</p>}
      {pending.map((step) => (
        <div className="workflow-inline-journey__row" key={step.key}>
          {step.label && !steps.some((item) => item.current) && <strong>{step.label}</strong>}
          {showResponsibilities && <WorkflowResponsibilities items={[step.responsibility]} />}
          {step.reason && <span>{step.reasonLabel} · {step.reason}</span>}
          <span className="workflow-inline-journey__instruction">{step.nextStep}</span>
        </div>
      ))}
      {!progress.length && summary.status !== ProcessStatus.COMPLETED && <p>{trackingHandoff(summary)}</p>}
    </div>
  )
}

function TrackingJourney({ data, workspace, stepID, onStepChange, showResponsibilities = true, taskInline = false }) {
  const detailID = useId()
  const detailRef = useRef(null)
  const currentRef = useRef(null)
  const { summary } = data
  const flow = isFlowTracking(summary)
  const progress = buildTrackingCurrentProgress(data)
  const model = flow ? timedTrackingStages(data) : null
  if (taskInline) return <InlineJourney truncated={data.events_truncated} model={model} progress={progress} summary={summary} showResponsibilities={showResponsibilities} />
  const inspected = model?.items.find((step) => (step.id ?? step.key) === stepID)
  const historical = inspected && !inspected.current ? inspected : null
  const waiting = flow && summary.status !== ProcessStatus.COMPLETED && !progress.length
  const unlocatedBlock = flow && summary.status === ProcessStatus.BLOCKED && !progress.some((step) => step.blocked)
  const progressTitle = progress.length || waiting || unlocatedBlock
    ? (flow ? '当前进度' : '当前办理') : '办理结果'
  const selectedID = inspected ? inspected.id ?? inspected.key : progress.length === 1 ? progress[0].nodeID : null

  const selectStep = (id) => {
    const next = id === stepID ? null : id
    onStepChange(next)
    requestAnimationFrame(() => {
      const target = next != null ? detailRef.current : currentRef.current
      target?.scrollIntoView({ block: 'nearest' })
    })
  }
  const returnToCurrent = () => {
    onStepChange(null)
    currentRef.current?.focus({ preventScroll: true })
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="erp-workflow-tracking-journey">
      <div className="erp-workflow-tracking-current" ref={currentRef} role="group" aria-label="当前进度" tabIndex={-1}>
        <TrackingHeading
          icon={TeamOutlined}
          extra={progress.length > 1 ? <span className="erp-workflow-tracking-meta">{progress.length} 项并行</span> : null}
        >
          {progressTitle}
        </TrackingHeading>
        <div className="erp-workflow-tracking-branches" data-parallel={progress.length > 1 || undefined}>
          {progress.map((step) => (
            <div key={step.key} className="erp-workflow-tracking-current-step" data-blocked={step.blocked || undefined}>
              <div className="erp-workflow-tracking-current-task">
                {step.label ? <strong>{step.label}</strong> : null}
                {showResponsibilities ? <WorkflowResponsibilities items={[step.responsibility]} /> : null}
                {(flow || !workspace) && (
                  <BusinessStatusTag color={businessTagColor(step.blocked ? 'warning' : 'info')}>{step.statusLabel}</BusinessStatusTag>
                )}
              </div>
              <dl className="erp-workflow-tracking-step-guidance">
                {step.reasonLabel ? <div className="erp-workflow-tracking-block-reason" data-missing={!step.reason || undefined}><dt>{step.reasonLabel}</dt><dd>{step.reason || '暂无可查看的原因'}</dd></div> : null}
                {(!workspace || !step.blocked) && <div><dt>下一步</dt><dd>{step.nextStep}</dd></div>}
              </dl>
              {step.taskID && (!workspace || step.dueAt) ? (
                <div className="erp-workflow-tracking-entry-meta">
                  <span className="erp-workflow-tracking-meta">
                    <ClockCircleOutlined aria-hidden /> {step.dueAt ? `截止 ${formatWorkflowTaskEventTime(step.dueAt).replace(/:\d{2}$/u, '')}` : '未设截止'}
                  </span>
                </div>
              ) : null}
            </div>
        ))}
        </div>
        {unlocatedBlock ? <p>流程受阻，暂无可查看的受阻环节。</p> : null}
        {!progress.length && !unlocatedBlock ? <p>{waiting && summary.kind === MATERIAL_REVIEW_TRACKING_KIND ? '等待当前审核任务确认' : trackingHandoff(summary)}</p> : null}
      </div>
      {model?.items.length ? (
        <section className="erp-workflow-tracking-stages" aria-label="已发生的流程节点">
          <TrackingHeading icon={ForkOutlined}>流转步骤</TrackingHeading>
          <WorkflowProcessStageTrack model={model} selectedStepID={selectedID} stepDetailID={detailID} onSelectStep={selectStep} />
        </section>
      ) : !flow && !workspace ? (
        <p className="erp-workflow-tracking-meta">这条跟进按本任务记录追踪。</p>
      ) : null}
      <div id={detailID} ref={detailRef} aria-live="polite" hidden={!inspected}>
        {historical ? (
          <div className="erp-workflow-tracking-current" role="group" aria-label="所选环节">
            <div className="erp-workflow-tracking-current-task">
              <h3>{historical.label}</h3>
              <BusinessStatusTag color={businessTagColor(historical.tone === 'completed' ? 'success' : historical.tone === 'rejected' ? 'warning' : 'neutral')}>
                {historical.statusLabel}{historical.attemptLabel ? ` · ${historical.attemptLabel}` : ''}
              </BusinessStatusTag>
              {!workspace && <Button className="erp-icon-action" icon={recordActionIcons.route} type="link" size="small" onClick={returnToCurrent}>{progress.length ? '回到当前环节' : '回到流程概况'}</Button>}
            </div>
            <dl className="erp-workflow-tracking-step-guidance">
              {historical.actor ? <div><dt>办理人</dt><dd>{historical.actor}</dd></div> : null}
              {historical.startedAtLabel ? <div><dt>开始时间</dt><dd>{historical.startedAtLabel}</dd></div> : null}
              {historical.completedAtLabel ? <div><dt>结束时间</dt><dd>{historical.completedAtLabel}</dd></div> : null}
              {historical.reason ? <div><dt>处理说明</dt><dd>{historical.reason}</dd></div> : null}
            </dl>
          </div>
        ) : null}
        {inspected && <StepRecords step={inspected} truncated={data.events_truncated} />}
      </div>
    </div>
  )
}

export default function WorkflowTrackingDrawer(props) {
  return <WorkflowTrackingView {...props} />
}

export function WorkflowTrackingDetailPane(props) {
  return <WorkflowTrackingView {...props} pane />
}

function TaskFlowDetailGroup({ label, icon, children }) {
  return (
    <section className="erp-task-flow-detail__group" aria-label={label}>
      <WorkSectionHeading as="h4" title={label} icon={icon} />
      <div>{children}</div>
    </section>
  )
}

function TaskFlowDetail({ data, source, exceptions, history }) {
  const { summary } = data
  const hasInitiator = summary.initiator_name || summary.initiator_role_key || summary.started_at
  return (
    <div className="erp-task-flow-detail">
      {source && <WorkflowTaskSource task={{ source_type: source.type, source_id: source.id, source_no: source.no }} />}
      <TaskFlowDetailGroup label="流转步骤" icon={ForkOutlined}>
        <TrackingJourney data={data} showResponsibilities={!source} taskInline />
      </TaskFlowDetailGroup>
      <TaskFlowDetailGroup label="发起信息" icon={TeamOutlined}>
        {hasInitiator ? (
          <div className="erp-task-flow-detail__origin">
            <WorkflowInitiator summary={summary} compact />
            {summary.started_at ? <time>发起于 {formatWorkflowTaskEventTime(summary.started_at)}</time> : null}
          </div>
        ) : source ? '来源资料未提供发起信息' : '未记录发起信息'}
      </TaskFlowDetailGroup>
      <TaskFlowDetailGroup label="异常跟踪" icon={ExclamationCircleOutlined}>
        {exceptions || (source ? '来源资料未提供异常跟踪' : '此类流程未提供异常跟踪')}
      </TaskFlowDetailGroup>
      {history || <TaskFlowDetailGroup label="全部节点处理记录" icon={HistoryOutlined}>来源资料未提供节点记录</TaskFlowDetailGroup>}
    </div>
  )
}

export function WorkflowTaskSourceProcess({ data, source }) {
  return (
    <section aria-label="来源单据流程">
      <TaskFlowDetail data={data} source={source} />
    </section>
  )
}

function WorkflowTrackingView({ inWorkspace = false, profile, trackingRef, expectedSourceType, expectedSourceID, onClose, onOpenTask, onAfterClose, refreshKey = '', closeLabel = '返回列表', open = Boolean(trackingRef), overview = null, overviewFooter = null, navigation = null, preferredTaskID, sourceAction, pane = false, embedded = false, taskInline = false, showActions = true, taskProgress, paneID, suspended = false, journeyStep, onJourneyStepChange, detailReturnScroll, mobile = false, mobileScrollRef }) {
  const [result, setResult] = useState(null)
  const [reload, setReload] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState(false)
  const [oldestFirst, setOldestFirst] = useState(false)
  const [openingTask, setOpeningTask] = useState(null)
  const [taskError, setTaskError] = useState('')
  const [selectedTaskID, setSelectedTaskID] = useState(null)
  const appendRequest = useRef(null)
  const latestResult = useRef(result)
  latestResult.current = result
  const taskRequest = useRef(null)
  const historyHeading = useRef(null)
  const focusHistoryAfterAppend = useRef(false)
  const paneBody = useRef(null)
  const detailBody = useRef(null)
  const taskButton = useRef(null)
  const returnPosition = useRef(null)
  const restoredPosition = useRef('')
  const [inspectedStep, setInspectedStep] = useState(null)
  const kind = trackingRef?.kind
  const id = trackingRef?.id
  const traceTitle = kind === 'task' ? '任务追溯' : '流程追溯'
  const identity = `${kind}:${id}`
  const stepID = onJourneyStepChange ? journeyStep : inspectedStep?.identity === identity ? inspectedStep.id : null
  const key = JSON.stringify([kind, id, expectedSourceType, expectedSourceID, refreshKey, reload])
  useLayoutEffect(() => {
    if (paneBody.current) paneBody.current.scrollTop = 0
    setOldestFirst(false)
  }, [kind, id])
  useEffect(() => {
    setOpeningTask(null)
    if (suspended) return undefined
    setTaskError('')
    setSelectedTaskID(null)
    if (!kind || !id) {
      setResult(null)
      return undefined
    }
    const controller = new AbortController()
    setLoadingMore(false)
    // A task may cover the mobile drawer. Keep the same flow and its loaded history underneath.
    if (!mobile || latestResult.current?.key !== key || !latestResult.current.data) {
      setMoreError(false)
      getWorkflowTracking({ kind, id }, { signal: controller.signal }).then(
        (data) => {
          if (controller.signal.aborted) return
          const matches = !expectedSourceID || (data.summary.source_type === expectedSourceType && data.summary.source_id === expectedSourceID)
          setResult(matches ? { key, data } : { key, error: true })
        },
        (error) => { if (!controller.signal.aborted) setResult({ key, error: true, denied: mobile ? isReadAccessDenied(error) : isSourceActionPermissionDenied(error) }) }
      )
    }
    return () => {
      controller.abort()
      appendRequest.current?.abort()
      appendRequest.current = null
      taskRequest.current?.abort()
      taskRequest.current = null
      focusHistoryAfterAppend.current = false
    }
  }, [kind, id, key, suspended, expectedSourceType, expectedSourceID, mobile])
  const current = result?.key === key ? result : null
  const data = current?.data
  // 嵌入订单时滚动发生在进度正文，等流程详情撑开后再恢复。
  const scrollHost = embedded && mobile && mobileScrollRef ? mobileScrollRef : paneBody
  useLayoutEffect(() => {
    if (!open || suspended || !data) return undefined
    const local = returnPosition.current?.identity === identity ? returnPosition.current : null
    const top = local?.top ?? detailReturnScroll
    const token = `${identity}:${top}`
    if (!Number.isFinite(top) || (!local && restoredPosition.current === token)) return undefined
    const frame = requestAnimationFrame(() => {
      const scroller = scrollHost?.current || detailBody.current?.closest('.app-panel-body')
      if (!scroller) return
      scroller.scrollTop = top
      taskButton.current?.focus({ preventScroll: true })
      returnPosition.current = null
      restoredPosition.current = token
    })
    return () => cancelAnimationFrame(frame)
  }, [data, detailReturnScroll, identity, open, suspended, scrollHost])
  const readableTasks = (data?.summary.current_tasks || []).flatMap((task) => {
    const access = data.current_task_access.find((item) => item.task_id === task.task_id)
    return access?.can_read ? [{ ...task, canHandle: access.can_handle }] : []
  })
  const availableTasks = onOpenTask ? readableTasks : []
  const selectedTask = availableTasks.length === 1 ? availableTasks[0] : availableTasks.find((task) => task.task_id === (selectedTaskID ?? preferredTaskID))
  const taskName = selectedTask ? getWorkflowTaskDisplayName(selectedTask) : ''
  const taskActionLabel = !selectedTask ? '选择任务后继续' : selectedTask.canHandle
    ? isWorkflowApprovalTask(selectedTask) && selectedTask.status === 'ready' ? `去审批${availableTasks.length > 1 ? ` · ${taskName}` : ''}` : `去处理${taskName}`
    : `查看${availableTasks.length > 1 ? taskName : '任务'}`
  useEffect(() => {
    if (focusHistoryAfterAppend.current) {
      focusHistoryAfterAppend.current = false
      historyHeading.current?.focus()
    }
  }, [data])
  const loadMore = async () => {
    if (!data?.events_truncated || appendRequest.current) return
    const controller = new AbortController()
    appendRequest.current = controller
    setLoadingMore(true)
    setMoreError(false)
    try {
      const older = await getWorkflowTracking({ kind, id, before_event_id: data.next_event_id }, { signal: controller.signal })
      if (!controller.signal.aborted) {
        // The final page removes its button, so keep focus inside the drawer.
        focusHistoryAfterAppend.current = !mobile && !older.events_truncated
        setResult((previous) => previous?.key === key ? {
          key,
          data: {
            ...older,
            events: [...new Map([...previous.data.events, ...older.events].map((event) => [event.id, event])).values()],
            events_truncated: older.events_truncated && Boolean(older.events.length) && older.next_event_id !== data.next_event_id,
          },
        } : previous)
      }
    } catch (error) {
      if (controller.signal.aborted) return
      const denied = mobile ? isReadAccessDenied(error) : taskInline && isSourceActionPermissionDenied(error)
      if (denied) setResult({ key, error: true, denied: true })
      else setMoreError(true)
    } finally {
      if (appendRequest.current === controller) appendRequest.current = null
      if (!controller.signal.aborted) setLoadingMore(false)
    }
  }
  const openTask = async (taskID) => {
    if (!onOpenTask || taskRequest.current || !availableTasks.some((task) => task.task_id === taskID && (!inWorkspace || task.canHandle))) return
    const controller = new AbortController()
    taskRequest.current = controller
    setOpeningTask(taskID)
    setTaskError('')
    try {
      // Tracking access does not grant task access. Read the authoritative task
      // before handing it to the existing permission checks and action drawer.
      const task = await getWorkflowTask(taskID, { signal: controller.signal })
      if (!controller.signal.aborted) {
        const top = (scrollHost?.current || detailBody.current?.closest('.app-panel-body'))?.scrollTop || 0
        returnPosition.current = { identity, top }
        onOpenTask(task, top)
      }
    } catch (error) {
      if (!controller.signal.aborted) setTaskError(getActionErrorMessage(error, '打开当前任务失败，请重试'))
    } finally {
      if (taskRequest.current === controller) taskRequest.current = null
      if (!controller.signal.aborted) setOpeningTask(null)
    }
  }
  const summary = data?.summary
  const showTask = (task, multiple) => {
    const label = isWorkflowApprovalTask(task) && task.status === 'ready' ? '去审批' : '去处理'
    const taskID = task.task_id
    return (
      <Button
        icon={recordActionIcons.openSource}
        key={taskID}
        type="primary"
        className="erp-icon-action erp-workflow-tracking-open-task"
        aria-label={`${label} · ${getWorkflowTaskDisplayName(task)}`}
        disabled={Boolean(openingTask)}
        loading={openingTask === taskID}
        onClick={(event) => {
          taskButton.current = event.currentTarget
          openTask(taskID)
        }}
      >
        {multiple ? `${label} · ${getWorkflowTaskDisplayName(task)}` : label}
      </Button>
    )
  }
  const eventItems = (inWorkspace && oldestFirst ? data?.events.slice().reverse() : data?.events)?.map((event) => {
    const task = data.tasks.find((item) => item.task_id === event.task_id)
    const node = data.nodes.find((item) => item.id === task?.node_instance_id)
    const presented = presentWorkflowTaskEvent(event, { approvalTask: node?.node_type === 'approval' })
    return {
      key: event.id,
      dot: <BusinessEventMark tone={presented.tone}>{presented.marker && <WorkflowTaskIcon kind={presented.marker} />}</BusinessEventMark>,
      children: (
        <div className="erp-workflow-tracking-event">
          <div>
            <strong><BusinessStateText tone={presented.tone}>{presented.label}</BusinessStateText></strong>
            {(!inWorkspace || isFlowTracking(summary)) && <span>{node ? getProcessNodeLabel(node) : getWorkflowTaskDisplayName(task)}</span>}
            <span className="erp-workflow-tracking-meta">{presented.actorLabel} · {presented.timeLabel}</span>
          </div>
          {presented.transitionLabel && (presented.sourceTransition || presented.taskTransition || event.event_type === 'created') && (
            <p className="erp-workflow-tracking-meta">
              {presented.sourceTransition ? '来源状态' : presented.taskTransition ? '任务状态' : '初始任务状态'} · {presented.transitionLabel}
            </p>
          )}
          {presented.reason ? <p className="erp-workflow-tracking-reason">{presented.reason}</p> : null}
        </div>
      ),
    }
  }) || []
  // 明细重新读取时，流程可能已由另一岗位推进。摘要和明细必须一起核对。
  const changed = data && taskProgress && !taskProgress.matches(data)
  const refresh = taskProgress?.reload || (() => setReload((value) => value + 1))
  const footer = !inWorkspace && showActions && trackingRef && !taskProgress && !(taskInline && current?.error) ? (
    <div className="erp-workflow-tracking-footer">
      {taskError ? <p role="alert" className="erp-workflow-tracking-task-error">{taskError}</p> : null}
      {availableTasks.length > 1 ? (
        <Select
          label="选择当前任务"
          className="erp-workflow-tracking-task-select"
          aria-label="选择当前任务"
          placeholder="选择要进入的当前任务"
          value={selectedTask?.task_id}
          disabled={Boolean(openingTask)}
          options={availableTasks.map((task) => ({ value: task.task_id, label: `${getWorkflowTaskDisplayName(task)} · ${trackingResponsibilityParts(task).join(' · ')}` }))}
          onChange={(value) => { setSelectedTaskID(value); setTaskError('') }}
        />
          ) : null}
      <div className="erp-workflow-tracking-footer-actions">
        <Button
          icon={<ReloadOutlined aria-hidden />}
          loading={!current}
          disabled={!current || Boolean(openingTask)}
          onClick={refresh}
        >
          刷新进度
        </Button>
        {summary ? sourceAction : null}
        {availableTasks.length ? <Button icon={recordActionIcons.openSource} ref={taskButton} type={selectedTask?.canHandle ? 'primary' : 'default'} className="erp-icon-action erp-workflow-tracking-open-task" aria-label={taskActionLabel} aria-haspopup="dialog" disabled={!selectedTask} loading={Boolean(openingTask)} onClick={() => openTask(selectedTask.task_id)}>{taskActionLabel}</Button> : null}
      </div>
    </div>
  ) : overviewFooter
  const historyContent = (
    <>
      {eventItems.length ? <Timeline items={eventItems} /> : taskInline ? null : <Empty variant={inWorkspace ? 'inline' : undefined} description={summary && isFlowTracking(summary) ? '暂无人工任务处理记录' : '暂无处理记录'} />}
      {mobile ? (
        <MobileListContinuation
          scrollRef={mobileScrollRef}
          active={open && !suspended}
          loaded={eventItems.length}
          showCount={false}
          hasMore={Boolean(data?.events_truncated)}
          loading={loadingMore}
          error={moreError ? '更早记录读取失败，已加载记录仍保留。' : ''}
          onMore={loadMore}
        />
      ) : (
        <>
          {moreError ? <p role="alert">更早记录读取失败，已加载记录仍保留。</p> : null}
          {data?.events_truncated ? <Space><Button className="erp-icon-action" icon={moreError ? recordActionIcons.reload : recordActionIcons.more} onClick={loadMore} loading={loadingMore} aria-label={moreError ? '重新读取更早记录' : '加载更早记录'}>{moreError ? '重新读取更早记录' : '加载更早记录'}</Button></Space> : null}
        </>
      )}
    </>
  )
  const inlineHistory = eventItems.length || data?.events_truncated ? (
    <section data-reading-group className="erp-workflow-tracking-history" aria-label="整条流程处理记录">
      <WorkSectionHeading
        icon={HistoryOutlined}
        headingRef={historyHeading}
        className="erp-workflow-tracking-history-heading"
        title={<strong>全部节点处理记录</strong>}
      >
        <span>{data.events_truncated ? '当前账号可见 · 已加载 ' : '当前账号可见 '}{eventItems.length} 条</span>
      </WorkSectionHeading>
      {historyContent}
    </section>
  ) : <TaskFlowDetailGroup label="全部节点处理记录" icon={HistoryOutlined}>暂无可见节点记录</TaskFlowDetailGroup>
  const history = data && (
    <section className="erp-workflow-tracking-history" aria-label={isFlowTracking(summary) ? '整条流程处理记录' : '本任务处理记录'}>
      <TrackingHeading
        icon={HistoryOutlined}
        headingRef={historyHeading}
        extra={inWorkspace && eventItems.length > 1 ? (
          <Button type="text" size="small" icon={oldestFirst ? <ArrowUpOutlined aria-hidden /> : <ArrowDownOutlined aria-hidden />} onClick={() => setOldestFirst(!oldestFirst)}>
            {oldestFirst ? '最早在前' : '最近在前'}
          </Button>
        ) : null}
      >
        <strong>{isFlowTracking(summary) ? '全部节点处理记录' : '处理记录'}</strong>
        {eventItems.length > 0 && <span className="erp-workflow-tracking-meta">{data.events_truncated ? '已加载 ' : ''}{eventItems.length} 条</span>}
      </TrackingHeading>
      {historyContent}
    </section>
  )
  const journey = data && <TrackingJourney data={data} workspace={inWorkspace} stepID={stepID} onStepChange={onJourneyStepChange || ((step) => setInspectedStep({ identity, id: step }))} />
  const exceptions = data && kind !== MATERIAL_REVIEW_TRACKING_KIND && (
    <TrackingExceptions workspace={inWorkspace} profile={profile} key={key} trackingRef={{ kind, id }} onOpenTask={onOpenTask} refreshKey={reload} mobile={mobile} scrollRef={mobileScrollRef} active={open && !suspended} />
  )
  const body = !trackingRef ? overview : !current ? <Spin tip="正在读取任务进度"><div className="erp-workflow-tracking-loading" /></Spin> : current.denied ? (
    <Empty variant="inline" state="denied" description={kind === 'task' ? '当前账号无权查看任务详情。' : '当前账号无权查看流程详情。'} />
  ) : changed ? (
    <Alert type="warning" showIcon message="流程进度已变化，请重新读取。" action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={refresh}>重新读取</Button>} />
  ) : current.error ? (
    <Alert
      type="error"
      showIcon
      message="暂时无法读取任务进度"
      action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={refresh}>重新读取</Button>}
    />
      ) : inWorkspace ? (
        <TrackingWorkspace
          key={key}
          data={data}
          profile={profile}
          history={history}
          journey={journey}
          exceptions={exceptions}
          association={<TrackingAssociation summary={summary} />}
          error={taskError}
          readable={readableTasks}
          action={showActions && onOpenTask ? showTask : null}
          sourceAction={sourceAction}
          scrollRef={paneBody}
        />
      ) : taskInline ? (
        <TaskFlowDetail
          data={data}
          exceptions={kind !== MATERIAL_REVIEW_TRACKING_KIND
            ? <WorkflowExceptionPanel trackingRef={{ kind, id }} compact mobile={mobile} active={open && !suspended} scrollContainerRef={mobileScrollRef} refreshKey={reload} />
            : null}
          history={inlineHistory}
        />
      ) : (
        <div key={identity} ref={detailBody} className="erp-workflow-tracking-detail">
          <section className="erp-workflow-tracking-summary" aria-label="流程概况">
            <div className="erp-workflow-tracking-heading">
              <h2>{trackingTitle(summary)}</h2>
              <BusinessStatusTag color={trackingStatusColor(summary)}>{trackingStatus(summary)}</BusinessStatusTag>
            </div>
            <div className="erp-workflow-tracking-source">
              <WorkflowTaskSource task={summary} label={getWorkflowTaskSourceNo(summary)} />
            </div>
            <div className="erp-workflow-tracking-origin">
              <WorkflowInitiator summary={summary} compact />
              <span className="erp-workflow-tracking-meta">
                <BusinessHelpLabel label={`发起于 ${formatWorkflowTaskEventTime(summary.started_at).replace(/:\d{2}$/u, '')}`} description={`精确发起时间：${formatWorkflowTaskEventTime(summary.started_at)}`} />
              </span>
            </div>
            {journey}
            <TrackingAssociation summary={summary} />
            {exceptions}
          </section>
          {history}
        </div>
  )
  if (pane) { return (
    <section className="erp-workflow-tracking-pane" id={paneID} data-embedded={embedded || undefined} data-task-inline={taskInline || undefined} aria-label="流程详情" aria-busy={Boolean(trackingRef && !current)}>
      {inWorkspace ? body : <div className="erp-workflow-tracking-pane-body" ref={paneBody}>{body}</div>}
      {footer ? <div className="erp-workflow-tracking-pane-footer">{footer}</div> : null}
    </section>
  ) }
  return (
    <AppPanel
      sidePanel={{ purpose: 'tracking' }}
      title={inWorkspace ? traceTitle : '流程跟踪'}
      closeIcon={<LeftOutlined aria-hidden />}
      closable={{ placement: 'start', 'aria-label': closeLabel }}
      open={open}
      onClose={onClose}
      afterOpenChange={(open) => { if (!open) onAfterClose?.() }}
      width="min(760px, 100vw)"
      forceRender
      className="erp-workflow-drawer erp-workflow-tracking-drawer"
      footer={footer}
    >
      {navigation}
      {body}
      <MobileBackToTop mobileOnly enabled={Boolean(trackingRef)} />
    </AppPanel>
  )
}
