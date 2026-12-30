import React, { useState } from 'react'
import { Alert, Button } from 'antd'
import { ClockCircleOutlined, ExclamationCircleFilled, FileTextOutlined, TeamOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { WorkflowTaskStatus } from '@/common/consts/statuses.generated.mjs'
import Select from '@/common/components/select/AppSelect.jsx'
import { getRoleDisplayName } from '../../utils/roleKeys.mjs'
import { getWorkflowTaskReasonMeta } from '../../utils/workflowTaskReason.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { getWorkflowTaskSourceTypeLabel } from '../../utils/dashboardTaskDisplay.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'
import { buildTrackingCurrentProgress, isFlowTracking, MATERIAL_REVIEW_TRACKING_KIND, trackingStatus, trackingStatusColor, trackingTitle } from '../../utils/workflowTracking.mjs'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import WorkflowInitiator from './WorkflowInitiator.jsx'
import { WorkflowTaskSource } from './WorkflowTaskCopy.jsx'
import TrackingRelatedWork, { TrackingDelivery } from './TrackingRelatedWork.jsx'
import TrackingReading from './TrackingReading.jsx'
import TrackingTaskReadback, { useTrackingTaskRead } from './TrackingTaskReadback.jsx'

function TrackingDocuments({ data, readable, profile, sharedRead }) {
  const { summary } = data
  const [selected, select] = useState(null)
  const current = readable.find((task) => task.task_id === selected) || readable[0]
  return (
    <>
      <section>
        <WorkSectionHeading flat icon={FileTextOutlined} title="单据资料" />
        <dl className="tracking-reading__facts">
          <div><dt>单据类型</dt><dd>{getWorkflowTaskSourceTypeLabel(summary.source_type, '业务单据')}</dd></div>
          {summary.source_no && <div><dt>单据编号</dt><dd>{summary.source_no}</dd></div>}
          {summary.initiator_name && <div><dt>发起人</dt><dd>{summary.initiator_name}</dd></div>}
          {summary.initiator_role_key && <div><dt>发起岗位</dt><dd>{getRoleDisplayName(summary.initiator_role_key, '未记录')}</dd></div>}
          <div><dt>发起时间</dt><dd>{formatWorkflowTaskEventTime(summary.started_at)}</dd></div>
          {summary.completed_at && <div><dt>结束时间</dt><dd>{formatWorkflowTaskEventTime(summary.completed_at)}</dd></div>}
        </dl>
      </section>
      {summary.source_type === 'sales_order' && (
        <TrackingDelivery key={summary.source_id} summary={summary} profile={profile} />
      )}
      {readable.length > 1 && (
        <Select
          aria-label="查阅环节任务"
          label="查阅环节任务"
          value={current.task_id}
          onChange={select}
          options={readable.map((task) => ({ value: task.task_id, label: [getWorkflowTaskDisplayName(task), getRoleDisplayName(task.owner_role_key), task.assignee_name].filter(Boolean).join(' · ') }))}
        />
      )}
      {current && <TrackingTaskReadback key={current.task_id} taskID={current.task_id} sharedRead={sharedRead} profile={profile} events={data.events.filter((item) => item.task_id === current.task_id)} />}
    </>
  )
}

function TaskState({ data, read }) {
  const [step] = buildTrackingCurrentProgress(data)
  if (!step?.blocked) return null
  if (read?.loading && !step.reason) return <p role="status">正在核对受阻原因…</p>
  if (read?.error && !read.denied && !step.reason) {
    return <Alert type="warning" message="受阻原因暂时无法读取" action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={read.retry}>重新读取</Button>} />
  }
  if (read?.task && read.task.task_status_key !== WorkflowTaskStatus.BLOCKED) {
    return <Alert type="info" message="任务状态已变化，请刷新当前页核对。" />
  }
  const reason = (read?.task && getWorkflowTaskReasonMeta(read.task).value) || step.reason
  return (
    <div className="tracking-reading__notice">
      <ExclamationCircleFilled aria-hidden />
      <div><strong>{reason ? '受阻原因' : '受阻原因暂不可见'}</strong>
        {reason && <p>{reason}</p>}
      </div>
    </div>
  )
}

export default function TrackingWorkspace({ data, profile, scrollRef, history, association, journey, exceptions, action, error, sourceAction, readable }) {
  const { summary } = data
  const flow = isFlowTracking(summary)
  const material = summary.kind === MATERIAL_REVIEW_TRACKING_KIND
  const task = !flow && (summary.current_tasks[0] || data.tasks[0])
  // 任务创建时就可能受阻，流转记录不一定有状态变更事件。只有可读的当前任务才能补查依据。
  const blockedID = !flow && summary.status === WorkflowTaskStatus.BLOCKED && readable.find((item) => item.task_id === summary.id)?.task_id
  const blockedRead = useTrackingTaskRead(blockedID)
  const handlers = readable.filter((item) => item.canHandle)
  const role = task && getRoleDisplayName(task.owner_role_key)
  const due = task?.due_at && !task.completed_at ? task.due_at : null
  return (
    <TrackingReading
      label={flow ? '流程概况' : '任务概况'}
      className="erp-workflow-tracking-summary"
      bodyClass="erp-workflow-tracking-pane-body"
      scrollRef={scrollRef}
      heading={(
        <>
          <div className="tracking-reading__title">
            <h2>{trackingTitle(summary)}</h2>
            <BusinessStatusTag color={trackingStatusColor(summary)}>{trackingStatus(summary)}</BusinessStatusTag>
            <small>{material ? '工程用料审批' : flow ? '正式流程' : '独立任务'}</small>
          </div>
          <div className="tracking-reading__document"><WorkflowTaskSource task={summary} /></div>
          <div className="tracking-reading__meta">
            {role && <span><TeamOutlined />负责岗位 <strong>{role}</strong></span>}
            {task?.assignee_name && <span>办理人 <strong>{task.assignee_name}</strong></span>}
            {flow && (summary.initiator_name || summary.initiator_role_key) ? <WorkflowInitiator summary={summary} compact /> : null}
            <span><ClockCircleOutlined />{due ? '截止' : summary.completed_at ? '结束' : '发起'} <strong>{formatWorkflowTaskEventTime(due || summary.completed_at || summary.started_at).replace(/:\d{2}$/u, '')}</strong></span>
          </div>
          {error && <Alert type="error" showIcon message={error} />}
        </>
      )}
      tabs={[
        {
          value: 'history',
          label: flow ? '流程追溯' : '任务追溯',
          children: (
            <>
              {flow ? journey : <TaskState data={data} read={blockedRead} />}
              {association}
              {history}
              {exceptions}
            </>
          ),
        },
        { value: 'related', label: '同单及关联事项', children: <TrackingRelatedWork summary={summary} profile={profile} readable={Boolean(readable.length)} /> },
        { value: 'data', label: flow ? '单据资料' : '任务资料', children: <TrackingDocuments data={data} readable={readable} profile={profile} sharedRead={blockedRead} /> },
      ]}
      footer={sourceAction || (action && handlers.length > 0) ? (
        <>{sourceAction}{action && handlers.map((item) => action(item, handlers.length > 1))}</>
      ) : null}
    />
  )
}
