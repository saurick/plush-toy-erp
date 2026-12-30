import '../mobileTaskPresentation.css'
import React, { createContext, useContext, useLayoutEffect } from 'react'
import WorkflowTaskStepNavigation from '../../components/workflow/WorkflowTaskStepNavigation.jsx'
import { MOBILE_STEP_KEYS } from '../../utils/workflowTaskActionFlow.mjs'
import MobileDetailHeader from './MobileDetailHeader.jsx'

export const MobileTaskHeaderContext = createContext(null)

const WORKFLOW_STEP_KEYS = { detail: 'context', process: 'action', result: 'confirm' }

export function MobileTaskFlowHeaderView({
  backLabel = '返回任务列表',
  busy = false,
  canOpenProcess = false,
  currentStep = 'detail',
  onBack = () => {},
  onOpenDetail = null,
  onOpenProcess = null,
  reading = 'context',
  setReading,
  canRelate = false,
  panelPrefix,
  showSteps = true,
  title = '任务资料',
  trailing = null,
}) {
  const handling = currentStep === 'process'
  const value = handling ? 'action' : reading
  const availability = { context: true, action: handling || canOpenProcess, related: canRelate, history: true }
  return (
    <MobileDetailHeader
      title={title}
      backLabel={backLabel}
      onBack={onBack}
      busy={busy}
      trailing={trailing}
    >
      <WorkflowTaskStepNavigation
        value={value}
        availability={availability}
        busy={busy}
        mobileStepKeys={MOBILE_STEP_KEYS}
        panelPrefix={panelPrefix}
        hidden={!showSteps}
        onChange={(step) => {
          if (step === value) return
          if (step === 'action') onOpenProcess?.()
          else {
            setReading?.(step)
            if (handling) onOpenDetail?.()
          }
        }}
      />
    </MobileDetailHeader>
  )
}

export default function MobileTaskFlowHeader(props) {
  const owner = useContext(MobileTaskHeaderContext)
  const { currentStep = 'detail' } = props
  useLayoutEffect(() => {
    if (owner && owner.step === WORKFLOW_STEP_KEYS[currentStep]) owner.register(props)
  }, [owner, props, currentStep])
  return owner ? null : <MobileTaskFlowHeaderView {...props} />
}
