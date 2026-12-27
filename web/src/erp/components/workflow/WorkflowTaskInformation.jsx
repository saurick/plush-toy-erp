import React, { useContext } from 'react'
import { FileTextOutlined } from '@ant-design/icons'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { supportsWorkflowBusinessChain } from '../../utils/workflowBusinessChain.mjs'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import { TaskBusinessInformationContext } from '../../hooks/useBusinessPageContext.js'
import WorkflowTaskHandlingChain from './WorkflowTaskHandlingChain.jsx'
import './workflowTaskInformation.css'

export default function WorkflowTaskInformation({ overview, details, business, businessNotice, handling, records, view, onBeforeTabChange }) {
  const desktop = handling.variant !== 'mobile'
  const canRelate = supportsWorkflowBusinessChain(handling.task)
  const related = view.reading === 'related' && canRelate
  const id = React.useId()
  const panelID = `${id}-panel`
  const reading = view.showData ? 'data' : related ? 'related' : 'history'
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
      <WorkflowTaskHandlingChain {...handling} showData={view.showData} reading={desktop ? related ? 'related' : 'history' : undefined} />
      <div hidden={view.showData || (desktop && related)}>{records}</div>
    </>
  )

  return (
    <div className="workflow-task-information" ref={view.setInformationHost} tabIndex={-1} role="group" aria-label={!desktop && view.showData ? '任务资料' : '任务信息正文'}>
      {taskOverview}
      {desktop ? (
        <SlidingTabList
          aria-label="任务查阅"
          value={reading}
          options={[
            { value: 'history', label: '任务追溯' },
            ...(canRelate ? [{ value: 'related', label: '同单及关联事项' }] : []),
            { value: 'data', label: '任务资料' },
          ].map((option) => ({ ...option, tabId: `${id}-${option.value}`, panelId: panelID }))}
          onChange={(next) => {
            onBeforeTabChange()
            view.selectTab(next)
          }}
        />
      ) : null}
      {desktop ? (
        <div
          className="workflow-task-information__reading"
          role="tabpanel"
          id={panelID}
          aria-labelledby={`${id}-${reading}`}
          tabIndex={0}
        >
          {content}
        </div>
      ) : content}
    </div>
  )
}
