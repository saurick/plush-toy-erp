import { ProfileOutlined } from '@ant-design/icons'
import React from 'react'
import { getWorkflowTaskSourceNo } from '../../utils/dashboardTaskDisplay.mjs'
import WorkflowTaskIdentity from './WorkflowTaskIdentity.jsx'
import WorkflowTaskTiming from './WorkflowTaskTiming.jsx'
import WorkflowTaskClassification from './WorkflowTaskClassification.jsx'
import { TaskCopyField } from './WorkflowTaskCopy.jsx'
import WorkflowFollowupDetails from './WorkflowFollowupDetails.jsx'
import './workflowTaskInfoCard.css'

export default function WorkflowTaskInfoCard({ task, title, status, source, summary, resources, events = [], showDetails = true, className = '', titleClassName = '' }) {
  const taskNumber = typeof task?.task_no === 'string' ? task.task_no.trim() : ''
  const sourceNo = source ? getWorkflowTaskSourceNo(task) : ''
  const heading = sourceNo && typeof title === 'string' && title.endsWith(` ${sourceNo}`) ? title.slice(0, -sourceNo.length).trimEnd() || title : title
  return (
    <section className={`workflow-task-info-card ${className}`} aria-label="任务信息">
      <div className="workflow-task-info-card__heading workflow-task-section-heading">
        <h3><ProfileOutlined className="workflow-task-section-heading__icon" aria-hidden="true" />任务概况</h3>
        {status ? <span className="workflow-task-info-card__badges">{status}</span> : null}
      </div>
      <h2 className={`workflow-task-info-card__title ${titleClassName}`}>{heading}</h2>
      <div className="workflow-task-info-card__identity"><WorkflowTaskIdentity task={task} source={source} detailView /></div>
      {summary}
      <WorkflowFollowupDetails task={task} />
      {showDetails ? (
        <section key={task.id} className="workflow-task-info-card__details">
          <h3><span>任务编号、分类与时间</span></h3>
          <dl className="workflow-task-info-card__number">
            <dt>任务编号</dt>
            <dd><TaskCopyField value={taskNumber} label="任务编号">{taskNumber || '未记录'}</TaskCopyField></dd>
          </dl>
          <WorkflowTaskClassification task={task} />
          <WorkflowTaskTiming task={task} events={events} detail includeKeys={['arrived', 'blocked', 'ended']} />
        </section>
      ) : null}
      {resources ? <div className="workflow-task-info-card__actions">{resources}</div> : null}
    </section>
  )
}
