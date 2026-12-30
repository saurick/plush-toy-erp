import React from 'react'
import { Button } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { WORKFLOW_TASK_COLLABORATION_ACTIONS } from '../../utils/workflowTaskActionFlow.mjs'
import './workflowTaskSecondaryActions.css'

export function WorkflowTaskActionGroup({ label, children, className = '', hidden = false }) {
  return (
    <div className={`erp-task-operation-group ${className}`.trim()} role={label ? 'group' : undefined} aria-label={label || undefined} hidden={hidden}>
      <div className="erp-task-operation-group__controls">{children}</div>
    </div>
  )
}

export default function WorkflowTaskSecondaryActions({ actions = [], disabled = false, compact = false }) {
  if (!actions.length) return null
  return (
    <div className="erp-task-collaboration-actions" role="group" aria-label="任务协作">
      {actions.map((action) => (
        <Button
          key={action.key}
          aria-label={action.label}
          className="erp-task-secondary-actions erp-icon-action"
          icon={action.key === 'assign' ? recordActionIcons.transfer : recordActionIcons[action.key]}
          disabled={disabled || action.disabled}
          autoInsertSpace={false}
          onClick={(event) => action.onClick?.(event.currentTarget)}
        >
          {compact ? WORKFLOW_TASK_COLLABORATION_ACTIONS[action.key].compact : action.label}
        </Button>
      ))}
    </div>
  )
}
