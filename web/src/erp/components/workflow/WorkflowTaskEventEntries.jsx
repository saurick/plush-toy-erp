import React from 'react'
import { LinkOutlined } from '@ant-design/icons'
import { Button, Popover } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import WorkflowTaskIcon from './WorkflowTaskIcon.jsx'
import './workflowTaskEventTrail.css'

function WorkflowEventAuditDetails({ item }) {
  const detailLabel = item.isRelated
    ? `查看关联任务「${item.taskName}」的${item.label}记录详情`
    : `查看${item.label}记录详情`
  const [open, setOpen] = React.useState(false)
  const trigger = React.useRef(null)
  const closeOnEscape = (event) => {
    if (!open || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  return (
    <Popover
      trigger="click"
      placement="topRight"
      open={open}
      onOpenChange={setOpen}
      content={(
        <dl className="workflow-task-event-trail__audit">
          {item.taskName ? <><dt>所属任务</dt><dd>{item.taskName}</dd></> : null}
          <dt>记录分类</dt><dd>{item.categoryLabel}</dd>
          <dt>精确时间</dt><dd>{item.timeLabel}</dd>
          {item.transitionLabel ? <><dt>{item.sourceTransition ? '来源状态' : '任务状态'}</dt><dd>{item.transitionLabel}</dd></> : null}
          <dt>{item.reasonLabel || '办理说明'}</dt><dd>{item.reasonDetail || item.reason || '未补充说明'}</dd>
          {item.versionLabel ? <><dt>任务版本</dt><dd>{item.versionLabel}</dd></> : null}
        </dl>
      )}
    >
      <Button icon={recordActionIcons.view} ref={trigger} type="text" size="small" className="erp-icon-action workflow-task-event-trail__audit-trigger" aria-label={detailLabel} aria-expanded={open} onKeyDown={closeOnEscape}>详情</Button>
    </Popover>
  )
}

export function WorkflowTaskEventEntries({ items, variant = 'desktop', label = '本任务处理记录', showSource = false }) {
  return (
    <ol
      className={`workflow-task-event-trail__list workflow-task-event-trail__list--${variant}`}
      aria-label={`${label}，最近在前，按时间倒序`}
    >
      {items.map((item) => (
        <li
          key={item.key}
          className="workflow-task-event-trail__item"
          data-business-tone={item.tone}
        >
          <span
            className="workflow-task-event-trail__marker"
            aria-hidden="true"
            data-event-marker={item.marker || 'dot'}
          >
            <WorkflowTaskIcon kind={item.marker} />
          </span>
          <div className="workflow-task-event-trail__content">
            <div className="workflow-task-event-trail__item-head">
              <strong className={showSource ? 'workflow-task-event-trail__origin' : undefined}>
                {showSource ? (
                  <span className="workflow-task-event-trail__source" data-source={item.isRelated ? 'related' : 'current'}>
                    {item.isRelated ? <><LinkOutlined aria-hidden="true" />关联任务</> : '本任务'}
                  </span>
                ) : null}
                <span className="erp-business-state-text">{item.label}</span>
                {showSource && item.isRelated ? <span className="workflow-task-event-trail__task-name">{item.taskName}</span> : null}
              </strong>
              <p className="workflow-task-event-trail__meta">
                <span>
                  <span className="workflow-task-event-trail__actor-name">{item.actorName || item.actorLabel}</span>
                  {item.actorName && item.actorRoleLabel ? <span className="workflow-task-event-trail__actor-role">（{item.actorRoleLabel}）</span> : null}
                </span>
                <span className="workflow-task-event-trail__meta-time">{item.timeLabel.replace(/:\d{2}$/u, '')}</span>
              </p>
              <WorkflowEventAuditDetails item={item} />
            </div>
            {item.sourceTransition && item.transitionLabel ? (
              <p className="workflow-task-event-trail__transition">{item.transitionLabel}</p>
            ) : null}
            {item.reason || item.reasonMissing ? (
              <p className="workflow-task-event-trail__reason">
                {item.reasonLabel || '办理说明'}：{item.reason || '未记录'}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  )
}
