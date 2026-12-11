import '../mobileTaskPresentation.css'
import React, { createContext, useContext, useLayoutEffect } from 'react'
import WorkflowTaskStepNavigation from '../../components/workflow/WorkflowTaskStepNavigation.jsx'
import MobileDetailHeader from './MobileDetailHeader.jsx'

export const MobileTaskHeaderContext = createContext(null)

const MOBILE_STEP_KEYS = { context: 'detail', action: 'process', confirm: 'result' }
const WORKFLOW_STEP_KEYS = { detail: 'context', process: 'action', result: 'confirm' }

export function MobileTaskFlowHeaderView({
  backLabel = '返回任务列表',
  busy = false,
  canOpenProcess = false,
  canOpenReceipt = false,
  currentStep = 'detail',
  onBack = () => {},
  onOpenDetail = null,
  onOpenProcess = null,
  onOpenReceipt = null,
  processUnavailableLabel = '当前不可办理',
  receiptUnavailableLabel = '办理后开放',
  panelPrefix,
  showSteps = true,
  title = '任务信息',
  trailing = null,
}) {
  const value = WORKFLOW_STEP_KEYS[currentStep]
  const actions = {
    context: onOpenDetail,
    action: canOpenProcess ? onOpenProcess : null,
    confirm: canOpenReceipt ? onOpenReceipt : null,
  }
  const availability = {
    context: value === 'context' || Boolean(actions.context),
    action: value === 'action' || Boolean(actions.action),
    confirm: value === 'confirm' || Boolean(actions.confirm),
  }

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
        actionUnavailableLabel={processUnavailableLabel}
        resultUnavailableLabel={receiptUnavailableLabel}
        hidden={!showSteps}
        onChange={(step) => { if (step !== value) actions[step]?.() }}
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
