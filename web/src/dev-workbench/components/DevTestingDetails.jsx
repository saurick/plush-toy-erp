import { useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { useDevTestingReading, useDevTestingReportSearch, useReportPanelFocus } from '../hooks/useDevTestingReading.mjs'
import '../styles/dev-testing-simplicity.css'

// A single scoped query restores the requested material after returning from a test task.
export default function DevTestingDetails({ id, label = '查看详情', title = label, children, className = '', inline = false, sectionKey = false }) {
  const { state } = useLocation()
  const [params, setParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
  const field = sectionKey ? 'section' : 'testingDetail'
  const open = params.get(field) === id && (!sectionKey || !params.has('testingDetail'))
  const panelFocus = useReportPanelFocus(open)
  const section = useRef(null)
  const inDocument = inline || reading
  useLayoutEffect(() => {
    if (!inDocument || !open) return
    section.current?.scrollIntoView({ block: 'start' })
    section.current?.focus({ preventScroll: true })
  }, [inDocument, open])
  const select = (nextOpen) => {
    const next = new URLSearchParams(params)
    if (nextOpen) {
      if (sectionKey) next.delete('testingDetail')
      else if (next.get('view') === 'pressure') next.delete('section')
      next.set(field, id)
    } else next.delete(field)
    setParams(next, { replace: true, state, preventScrollReset: true })
  }
  if (inDocument) {
    return (
      <section ref={section} tabIndex={-1} className={`erp-dev-reading-section ${className}`} aria-label={title}>
        <h3>{label}</h3>
        <div className="erp-dev-testing-detail-content">{children}</div>
      </section>
    )
  }
  return (
    <>
      <ToolbarButton aria-haspopup="dialog" className={className} onClick={(event) => { panelFocus.remember(event.currentTarget); select(true) }}>{label}</ToolbarButton>
      <AppPanel title={title} width={920} open={open} onClose={() => { panelFocus.close(); select(false) }} afterOpenChange={panelFocus.afterOpenChange} rootClassName="erp-dev-testing-detail-drawer" destroyOnHidden>
        {open ? <div className="erp-dev-testing-detail-content">{children}</div> : null}
      </AppPanel>
    </>
  )
}
