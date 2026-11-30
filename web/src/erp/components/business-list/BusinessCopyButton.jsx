import React from 'react'
import ClipboardCopyButton from '@/common/components/feedback/ClipboardCopyButton.jsx'
import { normalizeBusinessTableCopyText } from '../../utils/businessTableCopy.mjs'
import './businessCopy.css'

export default function BusinessCopyButton({ label, value, showLabel = false, messageApi }) {
  const copyText = normalizeBusinessTableCopyText(value)

  // Read-only forms leave clipboard actions available for the displayed value.
  return (
    <ClipboardCopyButton
      disabled={false}
      text={copyText}
      label={label}
      showLabel={showLabel}
      messageApi={messageApi}
      releasePointerFocus
      className={`erp-business-copy-button${showLabel ? ' erp-business-copy-button--label' : ''}`}
    />
  )
}

export function BusinessCopyField({ label, value, children, className = '', revealOnHover = false, messageApi }) {
  return (
    <span
      className={`erp-business-copy-field ${className}`.trim()}
      data-copy-reveal={revealOnHover ? 'hover' : undefined}
    >
      <span className="erp-business-copy-field__text">{children ?? value}</span>
      <BusinessCopyButton label={label} value={value} messageApi={messageApi} />
    </span>
  )
}
