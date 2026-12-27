import React from 'react'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import { statusTagColor } from '../../utils/businessStatusTone.mjs'
import SearchMatch from '@/common/components/SearchMatch'
import { ProcessStatus, WorkflowTaskStatus } from '@/common/consts/statuses.generated.mjs'
import { getWorkflowTaskSourceNo } from '../../utils/dashboardTaskDisplay.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { formatWorkflowTaskEventTime, getWorkflowTaskEventStatusLabel } from '../../utils/workflowTaskEventPresentation.mjs'
import { getWorkflowResponsibilityParts } from '../../utils/workflowTaskLabels.mjs'
import { isFlowTracking, trackingHandoff, trackingResponsibilityParts, trackingStatus, trackingStatusColor, trackingTitle } from '../../utils/workflowTracking.mjs'
import WorkflowResponsibilities from './WorkflowResponsibilities.jsx'
import { WorkflowTaskSource } from './WorkflowTaskCopy.jsx'
import { WorkflowTaskAssociation } from './WorkflowTaskIdentity.jsx'

export function trackingEntryLabel(entry) {
  return `${entry.kind === 'task' ? '任务跟踪' : '流程跟踪'}：${[getWorkflowTaskSourceNo(entry), trackingTitle(entry)].filter(Boolean).join(' · ')}`
}

export function WorkflowTrackingDocument({ entry, keyword, copyable = true }) {
  const sourceHeading = (
    <strong className="erp-workflow-tracking-document">
      <WorkflowTaskSource task={entry} copyable={copyable} showUnavailable={false} />
    </strong>
  )
  return (
    <div className="erp-task-identity erp-task-identity--compact">
      <WorkflowTaskAssociation
        task={entry}
        keyword={keyword}
        heading={sourceHeading}
        emptyLabel={entry.display_context ? undefined : '关联内容未提供'}
        copyable={copyable}
        showStyleNo
      />
    </div>
  )
}

function WorkflowTrackingCurrentTask({ task, standalone }) {
  const blocked = task.status === WorkflowTaskStatus.BLOCKED
  const responsibility = blocked || standalone
    ? getWorkflowResponsibilityParts({ roleKey: task.owner_role_key, assigneeName: task.assignee_name })
    : trackingResponsibilityParts(task)
  return (
    <div className="erp-workflow-tracking-progress-line">
      {!standalone && <strong><SearchMatch>{getWorkflowTaskDisplayName(task)}</SearchMatch></strong>}
      <WorkflowResponsibilities items={[responsibility]} />
      {blocked && !standalone && <BusinessStatusTag color={statusTagColor('task', task.status)}>{getWorkflowTaskEventStatusLabel(task.status)}</BusinessStatusTag>}
    </div>
  )
}

export function WorkflowTrackingProgress({ entry, concise = false }) {
  const tasks = entry.current_tasks
  const processBlocked = isFlowTracking(entry) && entry.status === ProcessStatus.BLOCKED &&
    !tasks.some((task) => task.status === WorkflowTaskStatus.BLOCKED)
  return (
    <div className="erp-workflow-tracking-progress">
      {tasks.length ? (
        <>
          {tasks.map((task) => <WorkflowTrackingCurrentTask key={task.task_id} task={task} standalone={concise && entry.kind === 'task'} />)}
          {processBlocked ? <BusinessStatusTag color={trackingStatusColor(entry)}>{trackingStatus(entry)}</BusinessStatusTag> : null}
        </>
      ) : (
        <div className="erp-workflow-tracking-progress-line">
          {concise
            ? <span>{entry.completed_at ? `结束于 ${formatWorkflowTaskEventTime(entry.completed_at).replace(/:\d{2}$/u, '')}` : trackingHandoff(entry)}</span>
            : <><strong><SearchMatch>{trackingTitle(entry)}</SearchMatch></strong><BusinessStatusTag color={trackingStatusColor(entry)}>{trackingHandoff(entry)}</BusinessStatusTag></>}
        </div>
      )}
    </div>
  )
}
