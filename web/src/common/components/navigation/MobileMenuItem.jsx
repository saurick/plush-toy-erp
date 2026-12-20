import React from 'react'
import { RightOutlined } from '@ant-design/icons'
import './mobileMenu.css'

export default function MobileMenuItem({ icon, label, summary, warning, danger, ...props }) {
  return (
    <button type="button" className={`mobile-mine-action${danger ? ' mobile-mine-action--danger' : ''}`} {...props}>
      {icon}
      <span>{label}</span>
      {summary && <span className="mobile-mine-summary" data-warning={warning || undefined}>{summary}</span>}
      {!danger && <RightOutlined aria-hidden="true" />}
    </button>
  )
}
