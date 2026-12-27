import { ProfileOutlined, RightOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import React from 'react'
import { TaskBusinessInformationContext } from '../../hooks/useBusinessPageContext.js'
import { getWorkflowTaskSourceNo } from '../../utils/dashboardTaskDisplay.mjs'
import WorkflowTaskIdentity from './WorkflowTaskIdentity.jsx'
import WorkflowTaskTiming from './WorkflowTaskTiming.jsx'
import WorkflowTaskClassification from './WorkflowTaskClassification.jsx'
import { TaskCopyField } from './WorkflowTaskCopy.jsx'
import WorkflowFollowupDetails from './WorkflowFollowupDetails.jsx'
import './workflowTaskInfoCard.css'

export default function WorkflowTaskInfoCard({ task, title, status, source, summary, events = [], view, inlineData = false, className = '', titleClassName = '' }) {
  const information = React.useContext(TaskBusinessInformationContext)
  const sourceNo = source ? getWorkflowTaskSourceNo(task) : ''
  const heading = sourceNo && typeof title === 'string' && title.endsWith(` ${sourceNo}`) ? title.slice(0, -sourceNo.length).trimEnd() || title : title
  return (
    <section className={`workflow-task-info-card ${className}`} aria-label="任务信息">
      {!inlineData && (
        <div className="workflow-task-info-card__heading workflow-task-section-heading">
          <h3><ProfileOutlined className="workflow-task-section-heading__icon" aria-hidden="true" />任务概况</h3>
          <Button type="link" size="small" hidden={view.showData} onClick={(event) => view.openData(event.currentTarget)}>
            任务资料<RightOutlined aria-hidden="true" />
          </Button>
        </div>
      )}
      <div className="workflow-task-info-card__headline">
        <h2 className={`workflow-task-info-card__title ${titleClassName}`}>{heading}</h2>
        {status ? <span className="workflow-task-info-card__badges">{status}</span> : null}
      </div>
      {task.task_group === 'production_scheduling' ? <div className="workflow-task-info-card__plan" ref={information?.setSummaryHost} /> : null}
      {summary}
      <WorkflowFollowupDetails task={task} />
      <div className="workflow-task-info-card__identity"><WorkflowTaskIdentity task={task} source={source} detailView /></div>
      {!inlineData && view.showData ? (
        <WorkflowTaskDetails task={task} events={events} />
      ) : null}
    </section>
  )
}

export function WorkflowTaskDetails({ task, events, standalone = false }) {
  const taskNumber = typeof task?.task_no === 'string' ? task.task_no.trim() : ''
  return (
    <section key={task.id} className={standalone ? 'workflow-task-info-card workflow-task-info-card__details' : 'workflow-task-info-card__details'}>
      {standalone ? (
        <div className="workflow-task-info-card__heading workflow-task-section-heading">
          <h3><ProfileOutlined className="workflow-task-section-heading__icon" aria-hidden="true" />任务编号、分类与时间</h3>
        </div>
      ) : <h3>任务编号、分类与时间</h3>}
      <dl className="workflow-task-info-card__number">
        <dt>任务编号</dt>
        <dd><TaskCopyField value={taskNumber} label="任务编号">{taskNumber || '未记录'}</TaskCopyField></dd>
      </dl>
      <WorkflowTaskClassification task={task} />
      <WorkflowTaskTiming task={task} events={events} detail includeKeys={['arrived', 'blocked', 'ended']} />
    </section>
  )
}
