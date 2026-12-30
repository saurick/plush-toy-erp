import React from 'react'
import { workflowTaskRouteRole } from '../../../common/utils/workflowRouteRole.mjs'
import WorkflowTaskStatusTag from './WorkflowTaskStatusTag.jsx'

export default function WorkflowTaskRouteTag({ task, showCritical = true }) {
  if (!task) return null
  const hasRoute = Boolean(task.task_group || task.discovery?.stage_key)
  const { key, label, reason, critical } = workflowTaskRouteRole(task)
  return (
    <>
      {hasRoute && <WorkflowTaskStatusTag data-route-role={key} title={reason}>{label}</WorkflowTaskStatusTag>}
      {showCritical && critical && <WorkflowTaskStatusTag tone="critical" color="orange">关键路径</WorkflowTaskStatusTag>}
    </>
  )
}
