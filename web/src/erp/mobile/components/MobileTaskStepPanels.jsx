import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MobileTaskFlowHeaderView, MobileTaskHeaderContext } from './MobileTaskFlowHeader.jsx'
import { workflowTaskStepPanelId } from '../../components/workflow/WorkflowTaskStepNavigation.jsx'

function TaskPanel({ version, children, overlay, activeStep }) {
  const pane = useRef(null)
  const positions = useRef(new Map())
  const panelPrefix = useId()
  const [header, setHeader] = useState(null)
  const [reading, setReading] = useState('context')
  const owner = useMemo(() => ({ register: setHeader, reading }), [reading])
  const panelId = workflowTaskStepPanelId(panelPrefix, reading)
  useLayoutEffect(() => { positions.current.clear() }, [version])
  useLayoutEffect(() => {
    const scroller = pane.current?.querySelector('.mobile-role-tasks-page__detail-main')
    if (!scroller) return undefined
    scroller.scrollTop = positions.current.get(reading) || 0
    const save = () => positions.current.set(reading, scroller.scrollTop)
    scroller.addEventListener('scroll', save, { passive: true })
    return () => scroller.removeEventListener('scroll', save)
  }, [reading, version])
  return (
    <MobileTaskHeaderContext.Provider value={owner}>
      <div className="mobile-task-step-panels">
        {header && <MobileTaskFlowHeaderView {...header} panelPrefix={panelPrefix} reading={reading} setReading={setReading} />}
        <div ref={pane} id={panelId} role="tabpanel" aria-labelledby={`${panelId}-tab`} data-task-panel={activeStep} style={{ display: 'contents' }}>
          {children}
        </div>
      </div>
      {overlay}
    </MobileTaskHeaderContext.Provider>
  )
}

// 只保留当前任务的实页。切换查阅页签时同一份表单继续挂载。
export default function MobileTaskStepPanels({ scopeKey, ...props }) {
  return <TaskPanel key={`${scopeKey}:${props.activeStep}`} {...props} />
}
