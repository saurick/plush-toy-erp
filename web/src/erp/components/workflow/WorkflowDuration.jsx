import React from 'react'
import { durationText } from './workflowDurations.mjs'
import './workflowDuration.css'

export default function WorkflowDuration({ seconds, longest, label = '已停留', overdue = false }) {
  if (seconds == null && !overdue) return null
  const risk = overdue || seconds >= 72 * 3600 ? 'danger' : seconds >= 24 * 3600 ? 'warning' : undefined
  const warning = overdue ? '已逾期' : risk === 'danger' ? (label === '历时' ? '耗时过长' : '阻塞预警') : risk ? '关注' : ''
  return (
    <span className="workflow-duration" data-risk={risk}>
      <span>{[seconds != null && `${label} ${durationText(seconds)}`, warning].filter(Boolean).join(' · ')}</span>
      {longest > 0 && seconds != null && (
        <span className="workflow-duration__scale" aria-hidden="true">
          <i style={{ width: `${100 * seconds / longest}%` }} />
        </span>
      )}
    </span>
  )
}
