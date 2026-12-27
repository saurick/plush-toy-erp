import React from 'react'
import { RightOutlined } from '@ant-design/icons'
import './mobileMenu.css'

const MobileMenuItem = React.forwardRef(({ icon, label, summary, warning, danger, ...props }, ref) => {
  return (
    <button ref={ref} type="button" className={`mobile-mine-action${danger ? ' mobile-mine-action--danger' : ''}`} {...props}>
      {icon}
      <span>{label}</span>
      {summary && <span className="mobile-mine-summary" data-warning={warning || undefined}>{summary}</span>}
      {!danger && <RightOutlined aria-hidden="true" />}
    </button>
  )
})

MobileMenuItem.displayName = 'MobileMenuItem'

export default MobileMenuItem
