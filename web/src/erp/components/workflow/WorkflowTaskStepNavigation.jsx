import React from 'react'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { WORKFLOW_TASK_ACTION_STEPS } from '../../utils/workflowTaskActionFlow.mjs'

export function workflowTaskStepPanelId(prefix, step) {
  return `${prefix}-${step}`
}

export default function WorkflowTaskStepNavigation({
  value,
  availability,
  onChange,
  busy = false,
  panelPrefix,
  mobileStepKeys,
  hidden = false,
}) {
  const mobile = Boolean(mobileStepKeys)
  return (
    <SlidingTabList
      className={mobile ? 'mobile-task-flow-steps' : 'erp-task-action-drawer__guide-steps'}
      aria-label="任务处理步骤"
      data-testid={mobile ? 'mobile-task-flow-steps' : undefined}
      hidden={hidden}
    >
      {Object.entries(WORKFLOW_TASK_ACTION_STEPS).filter(([step]) => availability[step]).map(([step, title]) => {
        const current = step === value
        const disabled = busy
        const panelId = panelPrefix ? workflowTaskStepPanelId(panelPrefix, step) : undefined
        const state = current ? 'current' : 'available'
        return (
          <button
            key={step}
            type="button"
            id={panelId ? `${panelId}-tab` : undefined}
            role="tab"
            aria-selected={current}
            aria-controls={panelId}
            aria-label={title}
            disabled={disabled}
            data-state={state}
            data-step-key={mobileStepKeys?.[step] ?? step}
            title={busy ? '正在提交，请稍候' : undefined}
            className={mobile ? 'mobile-task-flow-step' : [
              'erp-task-action-drawer__step',
              current && 'erp-task-action-drawer__step--active',
              disabled && 'erp-task-action-drawer__step--disabled',
            ].filter(Boolean).join(' ')}
            onClick={() => onChange(step)}
          >
            {mobile ? <span className="mobile-task-flow-step__copy"><span className="mobile-task-flow-step__title">{title}</span></span> : <strong>{title}</strong>}
          </button>
        )
      })}
    </SlidingTabList>
  )
}
