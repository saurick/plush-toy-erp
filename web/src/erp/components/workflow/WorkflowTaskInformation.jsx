import React, { useState } from 'react'
import { FileTextOutlined, FormOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { WORKFLOW_TASK_ACTION_STEPS } from '../../utils/workflowTaskActionFlow.mjs'
import { TaskBusinessStepVisibleContext, TaskHistoryStepVisibleContext } from '../../hooks/useBusinessPageContext.js'
import { WorkflowTaskSourceReadback } from './WorkflowTaskReceipt.jsx'
import WorkflowTaskHandlingChain from './WorkflowTaskHandlingChain.jsx'
import './workflowTaskInformation.css'

export function WorkflowTaskProcessing({ hidden, receipt, action, status, actions }) {
  return (
    <section hidden={hidden} className="workflow-task-info-card workflow-task-processing" aria-label="任务处理" data-testid="workflow-task-processing-section">
      <WorkSectionHeading icon={FormOutlined} title="任务处理" />
      {receipt}
      {action}
      <div className="workflow-task-processing__actions">
        {!receipt && !action ? <span className="workflow-task-processing__status">{status || '等待责任岗位办理'}</span> : null}
        {actions}
      </div>
    </section>
  )
}

export function workflowTaskSourceNotice(task, access, readable) {
  if (!Number.isSafeInteger(task?.source_id) || task.source_id <= 0 || task.source_type === 'business_followup') return null
  if (access?.loading) return '正在确认单据查看权限'
  if (access?.failed) return '暂时无法确认单据查看权限'
  if (access?.sourceAccess?.resolved === false && access?.source === 'backend') return '暂时无法确认单据查看权限'
  if (readable === false || (access?.sourceAccess?.resolved && !access.sourceAccess.allowed)) return '当前账号无权查看关联单据资料'
  return null
}

export function WorkflowTaskBusiness({ hidden, readOnlyLabel, notice, sourceReadback, materialReview, children }) {
  const hasReadback = Boolean(sourceReadback && (sourceReadback.state !== 'ready' || sourceReadback.summary))
  return (
    <section hidden={hidden} className="workflow-task-info-card workflow-task-information__business" aria-label="业务资料" data-testid="workflow-task-business-information">
      <WorkSectionHeading icon={FileTextOutlined} title="业务资料">
        {readOnlyLabel ? <span className="workflow-task-section-summary__status">{readOnlyLabel}</span> : null}
      </WorkSectionHeading>
      {children}
      {hasReadback ? <WorkflowTaskSourceReadback sourceReadback={sourceReadback} /> : null}
      {materialReview}
      {!children && !materialReview && !hasReadback ? <span>{notice || '无'}</span> : null}
    </section>
  )
}

export default function WorkflowTaskInformation({
  overview,
  receipt,
  business,
  businessNotice,
  sourceReadback,
  action,
  actions,
  processingStatus,
  readOnlyLabel,
  handling,
  records,
  view,
}) {
  const reading = view.reading || 'context'
  const showData = reading === 'context'
  const historyKey = JSON.stringify([handling?.task?.id, handling?.task?.version, handling?.task?.source_type, handling?.task?.source_id])
  const [historyScope, setHistoryScope] = useState(null)
  // 同一任务版本内保留已打开的单据状态记录，首次切到处理记录前不发起读取。
  if (reading === 'history' && historyScope !== historyKey) setHistoryScope(historyKey)
  const historyOpened = historyScope === historyKey
  return (
    <div className="workflow-task-information" role="group" aria-label={WORKFLOW_TASK_ACTION_STEPS[reading]}>
      <div hidden={!showData}>{overview}</div>
      <TaskBusinessStepVisibleContext.Provider value={showData}>
        <WorkflowTaskProcessing hidden={!showData} receipt={receipt} action={action} status={processingStatus} actions={actions} />
        <WorkflowTaskHandlingChain
          {...handling}
          reading={reading}
          renderBusiness={(materialReview) => (
            <WorkflowTaskBusiness hidden={!showData} readOnlyLabel={readOnlyLabel} notice={businessNotice} sourceReadback={sourceReadback} materialReview={materialReview}>
              {business}
            </WorkflowTaskBusiness>
          )}
        />
      </TaskBusinessStepVisibleContext.Provider>
      <div className="workflow-task-history" hidden={reading !== 'history'}>
        <TaskHistoryStepVisibleContext.Provider value={historyOpened}>
          {records}
        </TaskHistoryStepVisibleContext.Provider>
      </div>
    </div>
  )
}
