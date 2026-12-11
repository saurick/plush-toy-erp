import { Button } from 'antd'
import { useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import { useDevTestingReading, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import { useWorkbenchDrawerFocus } from './WorkbenchPattern.jsx'
import '../styles/dev-testing-simplicity.css'

// A single scoped query restores the requested material after returning from a test task.
export default function DevTestingDetails({ id, label = '查看详情', title = label, children, className = '', inline = false }) {
  const { state } = useLocation()
  const [params, setParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
  const open = params.get('testingDetail') === id
  const drawerFocus = useWorkbenchDrawerFocus()
  const section = useRef(null)
  const inDocument = inline || reading
  useLayoutEffect(() => {
    if (!inDocument || !open) return
    section.current?.scrollIntoView({ block: 'start' })
    section.current?.focus({ preventScroll: true })
  }, [inDocument, open])
  const select = (nextOpen) => {
    const next = new URLSearchParams(params)
    if (nextOpen) next.set('testingDetail', id)
    else next.delete('testingDetail')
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
      <Button type="link" className={className} onClick={(event) => { drawerFocus.remember(event.currentTarget); select(true) }}>{label}</Button>
      <Drawer title={title} width={920} open={open} onClose={() => { drawerFocus.close(); select(false) }} afterOpenChange={drawerFocus.afterOpenChange} rootClassName="erp-dev-testing-detail-drawer" destroyOnHidden>
        {open ? <div className="erp-dev-testing-detail-content">{children}</div> : null}
      </Drawer>
    </>
  )
}
