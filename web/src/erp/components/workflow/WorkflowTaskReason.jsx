import React from 'react'
import SearchMatch from '@/common/components/SearchMatch'
import './workflowTaskReason.css'

function CompactTaskNote({ children, className }) {
  return (
    <span className={`erp-task-reason erp-task-reason--compact ${className}`}>
      <span className="erp-task-reason__text">{children}</span>
    </span>
  )
}

export default function WorkflowTaskReason({ meta, showLabel = true, waiting = false, compactNote = false, className = '' }) {
  if (!meta?.value?.trim()) return null
  const tone = meta.kind === 'blocked' && waiting ? 'waiting'
    : meta.kind === 'blocked' || meta.kind === 'rejected' ? 'danger' : ''
  const label = meta.kind === 'blocked' ? '受阻原因' : meta.label
  const content = (
    <>
      {showLabel && label ? <strong className="erp-task-reason__label">{label}：</strong> : null}<SearchMatch>{meta.value}</SearchMatch>
    </>
  )
  if (compactNote && meta.kind === 'business') {
    return <CompactTaskNote key={meta.value} className={className}>{content}</CompactTaskNote>
  }
  return <span className={`erp-task-reason${tone ? ` erp-task-reason--${tone}` : ''} ${className}`}>{content}</span>
}
