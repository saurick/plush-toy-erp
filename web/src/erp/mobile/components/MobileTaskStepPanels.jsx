import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { supportsWorkflowBusinessChain } from '../../utils/workflowBusinessChain.mjs'
import { MobileTaskFlowHeaderView, MobileTaskHeaderContext } from './MobileTaskFlowHeader.jsx'
import { TaskBusinessInformationContext, TaskBusinessStepVisibleContext } from '../../hooks/useBusinessPageContext.js'
import useTaskBusinessInformation from '../../hooks/useTaskBusinessInformation.js'
import { workflowTaskStepPanelId } from '../../components/workflow/WorkflowTaskStepNavigation.jsx'

const STEP_PANELS = { detail: 'context', action: 'action', receipt: 'confirm' }

function VisitedTaskSteps({ task, activeStep, version, children, panels, overlay }) {
  const visited = useRef({})
  const cachedVersion = useRef(version)
  const elements = useRef({})
  const positions = useRef(new Map())
  const panelPrefix = useId()
  const [header, setHeader] = useState(null)
  const [reading, setReading] = useState('context')
  const canRelate = Boolean(task && supportsWorkflowBusinessChain(task))
  const currentReading = reading === 'related' && !canRelate ? 'context' : reading
  const [inspect, setInspect] = useState(false)
  const inspecting = inspect && activeStep === 'action' && Boolean(panels?.detail)
  const visibleStep = inspecting ? 'detail' : activeStep
  useLayoutEffect(() => { setInspect(false) }, [activeStep, version])
  const information = useTaskBusinessInformation(version)
  const headerOwner = useMemo(() => ({ step: STEP_PANELS[activeStep], register: setHeader, reading: currentReading }), [activeStep, currentReading])
  if (cachedVersion.current !== version) {
    visited.current = {}
    positions.current.clear()
    cachedVersion.current = version
  }
  Object.assign(visited.current, panels, { [activeStep]: children })
  useLayoutEffect(() => {
    const pane = elements.current[visibleStep]
    const scroller = pane?.querySelector('.mobile-role-tasks-page__detail-main')
    if (!scroller) return undefined
    scroller.scrollTop = positions.current.get(visibleStep) || 0
    const save = () => { if (!pane.hidden) positions.current.set(visibleStep, scroller.scrollTop) }
    scroller.addEventListener('scroll', save, { passive: true })
    return () => scroller.removeEventListener('scroll', save)
  }, [visibleStep, version])
  return (
    <TaskBusinessInformationContext.Provider value={information}>
      <MobileTaskHeaderContext.Provider value={headerOwner}>
        <div className="mobile-task-step-panels">
          {header && (
            <MobileTaskFlowHeaderView
              {...header}
              panelPrefix={panelPrefix}
              reading={currentReading}
              setReading={setReading}
              canRelate={canRelate}
              {...(activeStep === 'action' && panels?.detail ? {
                currentStep: inspecting ? 'detail' : 'process',
                canOpenProcess: true,
                onOpenDetail: () => setInspect(true),
                onOpenProcess: () => setInspect(false),
              } : {})}
            />
          )}
          {Object.entries(STEP_PANELS).map(([screen, step]) => {
            const panelId = workflowTaskStepPanelId(panelPrefix, screen === visibleStep && step !== 'action' ? currentReading : step === 'context' ? 'detail' : step)
            return (
              <div
                key={screen}
                ref={(element) => { elements.current[screen] = element }}
                id={panelId}
                role="tabpanel"
                aria-labelledby={`${panelId}-tab`}
                data-task-panel={screen}
                hidden={screen !== visibleStep}
                style={{ display: screen === visibleStep ? 'contents' : 'none' }}
              >
                <TaskBusinessStepVisibleContext.Provider value={screen === visibleStep}>
                  {visited.current[screen] || null}
                </TaskBusinessStepVisibleContext.Provider>
              </div>
            )
          })}
        </div>
        {overlay}
      </MobileTaskHeaderContext.Provider>
    </TaskBusinessInformationContext.Provider>
  )
}

// A new task version clears inactive snapshots without resetting the current
// form's navigation. Account or task changes still replace every panel.
export default function MobileTaskStepPanels({ scopeKey, ...props }) {
  return <VisitedTaskSteps key={scopeKey} {...props} />
}
