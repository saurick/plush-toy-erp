import '../mobileTaskPresentation.css'
import React, { createContext, useContext, useLayoutEffect } from 'react'
import WorkflowTaskStepNavigation from '../../components/workflow/WorkflowTaskStepNavigation.jsx'
import { MOBILE_STEP_KEYS } from '../../utils/workflowTaskActionFlow.mjs'
import MobileDetailHeader from './MobileDetailHeader.jsx'

export const MobileTaskHeaderContext = createContext(null)

export function MobileTaskFlowHeaderView({
  backLabel = '返回任务列表',
  busy = false,
  onBack = () => {},
  reading = 'context',
  setReading,
  panelPrefix,
  title = '任务详情',
  trailing = null,
}) {
  return (
    <MobileDetailHeader
      title={title}
      backLabel={backLabel}
      onBack={onBack}
      busy={busy}
      trailing={trailing}
    >
      <WorkflowTaskStepNavigation
        value={reading}
        busy={busy}
        mobileStepKeys={MOBILE_STEP_KEYS}
        panelPrefix={panelPrefix}
        onChange={(step) => setReading?.(step)}
      />
    </MobileDetailHeader>
  )
}

export default function MobileTaskFlowHeader(props) {
  const owner = useContext(MobileTaskHeaderContext)
  useLayoutEffect(() => {
    owner?.register?.(props)
  }, [owner, props])
  return owner ? null : <MobileTaskFlowHeaderView {...props} />
}
