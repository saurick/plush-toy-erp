import React, { Suspense, useEffect, useState } from 'react'
import { Alert, Button } from 'antd'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import { getWorkflowTask } from '../../api/workflowApi.mjs'
import { TaskBusinessInformationContext, TaskBusinessWorkspaceContext } from '../../hooks/useBusinessPageContext.js'
import useTaskBusinessInformation from '../../hooks/useTaskBusinessInformation.js'
import useWorkflowTaskActionAccess from '../../hooks/useWorkflowTaskActionAccess.js'
import { resolveMobileTaskBusinessEntry } from '../../mobile/utils/mobileTaskBusiness.mjs'
import { getWorkflowTaskReasonMeta } from '../../utils/workflowTaskReason.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { getWorkflowTaskOwnerRoleLabel, getWorkflowTaskStatusMeta } from '../../utils/workflowTaskBoard.mjs'
import { isWorkflowApprovalTask } from '../../utils/workflowTaskActionContract.mjs'
import { isTerminalWorkflowTask } from '../../utils/workflowTaskLifecycle.mjs'
import { TaskCopyField } from './WorkflowTaskCopy.jsx'
import WorkflowTaskClassification from './WorkflowTaskClassification.jsx'
import WorkflowTaskTiming from './WorkflowTaskTiming.jsx'
import WorkflowFollowupDetails from './WorkflowFollowupDetails.jsx'

function TaskSource({ task, profile }) {
  const Source = React.useContext(TaskBusinessWorkspaceContext)
  const information = useTaskBusinessInformation(`${profile.id}:${task.id}:${task.version}:${task.source_type}:${task.source_id}`)
  if (!Source) return null
  return (
    <TaskBusinessInformationContext.Provider value={information}>
      <div ref={information.setHost}>{information.retained}</div>
      <Suspense fallback={<p role="status">正在读取单据资料…</p>}>
        <Source controls={{ device: 'desktop', sourceOnly: true, sourceTaskRead: true, task, profile, roleKey: task.owner_role_key }} />
      </Suspense>
    </TaskBusinessInformationContext.Provider>
  )
}

function ExceptionTaskAction({ task, profile, onOpenTask, retry }) {
  const access = useWorkflowTaskActionAccess({ task, adminProfile: profile, enabled: true })
  if (access.loading) return <p role="status">正在核对办理权限…</p>
  if (access.failed) return <Alert type="error" message="暂时无法确认办理权限" action={retry} />
  if (access.source !== 'backend' || !access.canHandle) return null
  return (
    <div className="tracking-reading__actions">
      <Button type="primary" onClick={() => onOpenTask(task)}>
        {isWorkflowApprovalTask(task) ? '去审批' : '去处理'}
      </Button>
    </div>
  )
}

// 追溯摘要、异常任务摘要都不能替代正式的任务和来源读取。
export function useTrackingTaskRead(taskID) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!taskID) return undefined
    const controller = new AbortController()
    getWorkflowTask(taskID, { signal: controller.signal }).then(
      (task) => { if (!controller.signal.aborted) setResult({ taskID, attempt, task }) },
      (error) => {
        if (!controller.signal.aborted) setResult({ taskID, attempt, denied: isSourceActionPermissionDenied(error), error: getActionErrorMessage(error, '读取任务资料') })
      }
    )
    return () => controller.abort()
  }, [taskID, attempt])
  if (!taskID) return null
  const retry = () => setAttempt((value) => value + 1)
  if (result?.taskID !== taskID || result.attempt !== attempt) return { loading: true }
  return { ...result, retry }
}

export default function TrackingTaskReadback({ taskID, profile, onOpenTask, events = [], sharedRead }) {
  const ownRead = useTrackingTaskRead(sharedRead ? null : taskID)
  const result = sharedRead || ownRead
  if (result.loading) return <p role="status">正在读取任务资料…</p>
  if (result.denied) return <p role="status">当前账号无权查看任务资料。</p>
  const retry = <Button size="small" onClick={result.retry}>重新读取任务</Button>
  if (result.error) return <Alert type="error" showIcon message={result.error} action={retry} />
  const { task } = result
  const reason = getWorkflowTaskReasonMeta(task)
  const number = task.task_no?.trim()
  const owner = [getWorkflowTaskOwnerRoleLabel(task), task.discovery?.assignee_name].filter(Boolean).join(' · ')
  return (
    <section className="tracking-reading__task" aria-label="任务办理资料">
      <div className="tracking-reading__section"><h3>{getWorkflowTaskDisplayName(task)}</h3><span>{getWorkflowTaskStatusMeta(task).label}</span></div>
      <dl className="tracking-reading__facts">
        {number && <div><dt>任务编号</dt><dd><TaskCopyField label="任务编号" value={number}>{number}</TaskCopyField></dd></div>}
        {owner && <div><dt>当前负责</dt><dd>{owner}</dd></div>}
        {reason.kind === 'blocked' && reason.value && <div><dt>受阻原因</dt><dd>{reason.value}</dd></div>}
      </dl>
      <WorkflowTaskClassification task={task} />
      <WorkflowTaskTiming task={task} detail events={events} includeKeys={['arrived', 'blocked', 'ended']} />
      <WorkflowFollowupDetails task={task} />
      {profile?.id && resolveMobileTaskBusinessEntry(task) && <TaskSource task={task} profile={profile} />}
      {onOpenTask && profile && !isTerminalWorkflowTask(task) && <ExceptionTaskAction task={task} profile={profile} onOpenTask={onOpenTask} retry={retry} />}
    </section>
  )
}
