import React from 'react'
import { ProfileOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { getWorkflowTaskSourceNo } from '../../utils/dashboardTaskDisplay.mjs'
import WorkflowTaskIdentity from './WorkflowTaskIdentity.jsx'
import WorkflowTaskTiming from './WorkflowTaskTiming.jsx'
import WorkflowTaskClassification from './WorkflowTaskClassification.jsx'
import { TaskCopyField } from './WorkflowTaskCopy.jsx'
import WorkflowFollowupDetails from './WorkflowFollowupDetails.jsx'
import './workflowTaskInfoCard.css'

export default function WorkflowTaskInfoCard({ task, title, status, source, summary, tools, attachments, resources, events = [], className = '', titleClassName = '' }) {
  const taskNumber = typeof task.task_no === 'string' ? task.task_no.trim() : ''
  const sourceNo = source ? getWorkflowTaskSourceNo(task) : ''
  const heading = sourceNo && typeof title === 'string' && title.endsWith(` ${sourceNo}`) ? title.slice(0, -sourceNo.length).trimEnd() || title : title
  return (
    <section className={`workflow-task-info-card ${className}`} aria-label="任务信息">
      <WorkSectionHeading className="workflow-task-info-card__heading" icon={ProfileOutlined} title="任务概况">
        {tools}
      </WorkSectionHeading>
      <div className="workflow-task-info-card__headline">
        <h2 className={`workflow-task-info-card__title ${titleClassName}`}>{heading}</h2>
        {status ? <span className="workflow-task-info-card__badges">{status}</span> : null}
      </div>
      {summary}
      <WorkflowFollowupDetails task={task} />
      <div className="workflow-task-info-card__identity"><WorkflowTaskIdentity task={task} source={source} detailView /></div>
      <section className="workflow-task-info-card__details" aria-label="任务明细">
        <dl className="workflow-task-info-card__number">
          <dt>任务编号</dt>
          <dd><TaskCopyField value={taskNumber} label="任务编号">{taskNumber || '未记录'}</TaskCopyField></dd>
        </dl>
        {attachments ? (
          <dl className="workflow-task-info-card__attachments">
            <dt>任务附件</dt>
            <dd>{attachments}</dd>
          </dl>
        ) : null}
        {resources}
        <WorkflowTaskClassification task={task} />
        <WorkflowTaskTiming task={task} events={events} detail compact includeKeys={['arrived', 'blocked', 'ended']} />
      </section>
    </section>
  )
}
