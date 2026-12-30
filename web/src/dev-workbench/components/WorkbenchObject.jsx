import { useState } from 'react'
import { EyeOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import BusinessDetailsModal from '@/erp/components/business-list/BusinessDetailsModal.jsx'
import { WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'

// 图、操作和详情共用调用方的当前对象。
export default function WorkbenchObject({ label, heading, summary, actions, controls, footer, embedded = false, detail, children, className = '' }) {
  const Area = embedded ? 'div' : WorkbenchSurface
  const [open, setOpen] = useState(false)
  const bar = label || heading || summary || actions || detail ? (
    <WorkbenchToolbar
      surface={!embedded && !controls}
      className="erp-workbench-object__bar"
      tools={(actions || detail) && (
        <>
          {actions}
          {detail ? <ToolbarButton icon={<EyeOutlined aria-hidden />} onClick={() => setOpen(true)}>查看详情</ToolbarButton> : null}
        </>
      )}
    >
      {heading ? <header className="erp-dev-rule-heading"><h2>{heading}</h2></header> : <strong>当前操作</strong>}
      {label !== heading && <span className="erp-workbench-object__name" aria-live="polite">{label}</span>}
      {summary}
    </WorkbenchToolbar>
  ) : null
  return (
    <div className={`erp-workbench-object ${className}`.trim()}>
      {controls ? (
        <Area {...(embedded ? { className: 'erp-workbench-stack' } : { kind: 'operations' })}>
          {controls}
          {!embedded && bar && <span className="erp-workbench-object__divider" aria-hidden="true" />}
          {bar}
        </Area>
      ) : bar}
      {children && (
        <Area className="erp-workbench-stack">
          {children}
          {footer}
        </Area>
      )}
      {detail ? <BusinessDetailsModal open={open} title={label} onClose={() => setOpen(false)}>{detail}</BusinessDetailsModal> : null}
    </div>
  )
}
