import React from 'react'
import SearchMatch from '@/common/components/SearchMatch'
import './workflowTaskReason.css'

function CompactTaskNote({ children, className }) {
  const text = React.useRef(null)
  const id = React.useId()
  const [long, setLong] = React.useState(false)
  const [expanded, setExpanded] = React.useState(false)

  React.useLayoutEffect(() => {
    const node = text.current
    const measure = () => {
      if (node.clientWidth) setLong(node.scrollHeight > 2 * parseFloat(getComputedStyle(node).lineHeight) + 1)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return (
    <span className={`erp-task-reason erp-task-reason--compact ${className}`}>
      <span ref={text} id={id} className="erp-task-reason__text" data-expanded={expanded}>{children}</span>
      {long && (
        <button
          type="button"
          className="erp-task-reason__toggle"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? '收起' : '展开全文'}
        </button>
      )}
    </span>
  )
}

export default function WorkflowTaskReason({ meta, showLabel = true, waiting = false, collapseNotes = false, className = '' }) {
  if (!meta?.value?.trim()) return null
  const tone = meta.kind === 'blocked' && waiting ? 'waiting'
    : meta.kind === 'blocked' || meta.kind === 'rejected' ? 'danger' : ''
  const label = meta.kind === 'blocked' ? '受阻原因' : meta.label
  const content = (
    <>
      {showLabel && label ? <strong className="erp-task-reason__label">{label}：</strong> : null}<SearchMatch>{meta.value}</SearchMatch>
    </>
  )
  if (collapseNotes && meta.kind === 'business') {
    return <CompactTaskNote key={meta.value} className={className}>{content}</CompactTaskNote>
  }
  return <span className={`erp-task-reason${tone ? ` erp-task-reason--${tone}` : ''} ${className}`}>{content}</span>
}
