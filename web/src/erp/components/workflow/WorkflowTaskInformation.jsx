import React, { useContext } from 'react'
import { FileTextOutlined } from '@ant-design/icons'
import { supportsWorkflowBusinessChain } from '../../utils/workflowBusinessChain.mjs'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import { TaskBusinessInformationContext } from '../../hooks/useBusinessPageContext.js'
import WorkflowTaskHandlingChain from './WorkflowTaskHandlingChain.jsx'
import './workflowTaskInformation.css'

export default function WorkflowTaskInformation({ overview, details, business, businessNotice, handling, records, view }) {
  const related = view.reading === 'related' && supportsWorkflowBusinessChain(handling.task)
  const information = useContext(TaskBusinessInformationContext)
  const sourceID = Number(handling.task?.source_id)
  const hasSource = sourceID > 0 && handling.task.source_type !== 'business_followup'
  const emptyBusiness = businessNotice || (hasSource
    ? '当前任务的来源单据无法在本页定位'
    : '未关联业务单据')
  const summary = !business && !businessNotice && !hasSource ? emptyBusiness : ''

  const taskOverview = <div>{overview}</div>
  const content = (
    <>
      {details}
      <section hidden={!view.showData} className={`workflow-task-info-card workflow-task-information__business${summary ? ' workflow-task-section-summary' : ''}`} aria-label="业务资料">
        <div className="workflow-task-info-card__heading workflow-task-section-heading">
          <h3><FileTextOutlined className="workflow-task-section-heading__icon" aria-hidden="true" />业务资料</h3>
          {summary ? <span className="workflow-task-section-summary__status">{summary}</span> : null}
        </div>
        <div ref={information?.setHost} className="workflow-task-information__source" data-testid="workflow-task-business-information">{information?.retained}</div>
        {business || (summary ? null : <AppEmpty variant="inline" className="workflow-task-information__business-empty" description={emptyBusiness} />)}
      </section>
      <WorkflowTaskHandlingChain {...handling} showData={view.showData} reading={related ? 'related' : 'history'} />
      <div hidden={view.showData || related}>{records}</div>
    </>
  )

  return (
    <div className="workflow-task-information" ref={view.setInformationHost} tabIndex={-1} role="group" aria-label={view.showData ? '任务资料' : related ? '同单关联' : '处理记录'}>
      {taskOverview}
      <div className="workflow-task-information__reading">{content}</div>
    </div>
  )
}
