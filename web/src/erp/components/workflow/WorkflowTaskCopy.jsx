import React from 'react'
import { CopyOutlined, EllipsisOutlined, ExportOutlined, LinkOutlined } from '@ant-design/icons'
import { Button, Dropdown } from 'antd'
import SearchMatch from '@/common/components/SearchMatch'
import { showCopyFailure, showCopySuccess } from '@/common/components/feedback/copyFeedback.jsx'
import { copyTextToClipboard } from '@/common/utils/clipboard.mjs'
import {
  formatWorkflowTaskSource,
  getWorkflowTaskSourceNo,
  getWorkflowTaskSourceTypeLabel,
} from '../../utils/dashboardTaskDisplay.mjs'
import { formatWorkflowProductCopy, formatWorkflowTaskCopy } from '../../utils/workflowTaskCopy.mjs'
import { getWorkflowTaskIdentity } from '../../utils/workflowTaskIdentity.mjs'
import { workflowTaskLinkPath } from '../../utils/workflowTaskLink.mjs'
import './workflowTaskCopy.css'

async function copyTaskText(text, label, trigger, failureMessage = '复制失败，请在任务详情中选中文字复制') {
  try {
    await copyTextToClipboard(text)
    showCopySuccess(label, trigger)
  } catch {
    showCopyFailure(failureMessage)
  } finally {
    if (trigger?.isConnected && document.activeElement === document.body) {
      trigger.focus({ preventScroll: true })
    }
  }
}

export function TaskCopyButton({ text, label, showLabel = false, failureMessage }) {
  if (!text?.trim()) return null
  return (
    <Button
      type="text"
      size="small"
      className={`erp-task-copy${showLabel ? ' erp-task-copy--label' : ''}`}
      icon={<CopyOutlined aria-hidden="true" />}
      aria-label={`复制${label}`}
      title={`复制${label}`}
      onClick={(event) => {
        event.stopPropagation()
        copyTaskText(text, label, event.currentTarget, failureMessage)
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {showLabel ? `复制${label}` : null}
    </Button>
  )
}

export function TaskCopyField({ value, label, children, failureMessage }) {
  return (
    <span className="erp-task-copy-field">
      <span className="erp-task-copy-field__value">{children}</span>
      <TaskCopyButton text={value} label={label} failureMessage={failureMessage} />
    </span>
  )
}

export function WorkflowTaskSource({ task, label, copyable = true, onOpen, showUnavailable = true }) {
  const sourceNo = getWorkflowTaskSourceNo(task)
  const source = label || (!showUnavailable && task.display_context?.available === false ? getWorkflowTaskSourceTypeLabel(task.source_type, '来源单据') : sourceNo ? <><span className="erp-task-source__type">{getWorkflowTaskSourceTypeLabel(task.source_type, '业务单据')}</span>{' · '}<span className="erp-task-source__number"><SearchMatch>{sourceNo}</SearchMatch></span></> : formatWorkflowTaskSource(task))
  const content = onOpen
    ? <Button type="link" className="erp-task-source-link" onClick={onOpen}>{source}<ExportOutlined aria-hidden="true" /></Button>
    : <span className="erp-task-source">{source}</span>
  if (!copyable) return content
  return (
    <TaskCopyField value={sourceNo} label="单据编号">
      {content}
    </TaskCopyField>
  )
}

function WorkflowTaskCopyMenu({ task, assigneeLabel, includeTask, includeLink, disabled }) {
  const triggerRef = React.useRef(null)
  const [open, setOpen] = React.useState(false)
  const handleKeyDown = (event) => {
    if (!open || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }
  const path = includeLink ? workflowTaskLinkPath(task?.id) : ''
  const identity = getWorkflowTaskIdentity(task)
  const entries = [
    ...(path ? [{ key: 'link', label: '任务链接', text: new URL(path, window.location.origin).href }] : []),
    ...(includeTask ? [{ key: 'task', label: '任务信息', text: formatWorkflowTaskCopy(task, { assigneeLabel }) }] : []),
    ...(identity.available && identity.items.length ? [{ key: 'products', label: identity.items.every((item) => item.kind === 'product') ? '产品信息' : identity.items.every((item) => item.kind === 'material') ? '物料信息' : '关联内容信息', text: formatWorkflowProductCopy(identity.items) }] : []),
  ].filter((entry) => entry.text.trim())
  return (
    <Dropdown
      rootClassName="erp-task-copy-menu"
      trigger={['click']}
      open={open}
      onOpenChange={setOpen}
      autoFocus
      menu={{
        onKeyDown: handleKeyDown,
        items: [
          ...entries.map((entry) => ({ key: entry.key, label: `复制${entry.label}`, icon: entry.key === 'link' ? <LinkOutlined aria-hidden="true" /> : <CopyOutlined aria-hidden="true" /> })),
        ],
        onClick: async ({ key, domEvent }) => {
          const trigger = triggerRef.current
          const entry = entries.find((item) => item.key === key)
          domEvent.preventDefault()
          domEvent.stopPropagation()
          setOpen(false)
          if (entry) await copyTaskText(entry.text, entry.label, trigger)
          if (trigger?.isConnected) trigger.focus({ preventScroll: true })
        },
      }}
    >
      <Button ref={triggerRef} disabled={disabled} className="erp-task-more" type="text" size="small" icon={<EllipsisOutlined aria-hidden="true" />} aria-label="更多操作" aria-haspopup="menu" aria-expanded={open} onKeyDown={handleKeyDown} onClick={(event) => event.stopPropagation()} />
    </Dropdown>
  )
}

export function WorkflowTaskCopySummary({ task, assigneeLabel, compact = false, taskOnly = false, includeTask = true, includeLink = true, disabled = false }) {
  const path = workflowTaskLinkPath(task?.id)
  if (compact) return <WorkflowTaskCopyMenu key={`${task?.id}:${task?.source_type}:${task?.source_id}:${task?.display_context?.available}`} task={task} assigneeLabel={assigneeLabel} includeTask={includeTask} includeLink={includeLink} disabled={disabled} />
  return (
    <>
      <TaskCopyButton
        text={formatWorkflowTaskCopy(task, { assigneeLabel })}
        label="任务信息"
        showLabel
      />
      {path && !taskOnly ? <TaskCopyButton text={new URL(path, window.location.origin).href} label="任务链接" showLabel /> : null}
    </>
  )
}
