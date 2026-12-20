import { useLayoutEffect, useRef, useState } from 'react'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { trackingRefForWorkflowTask } from '../../utils/workflowTracking.mjs'

export default function useWorkflowTaskFlowView(task, profile, { step = 'context', openInHistory, onOpen, onClose } = {}) {
  const tracking = trackingRefForWorkflowTask(task)
  const scope = task ? JSON.stringify([
    adminAccessRequestIdentity(profile), Boolean(profile?.disabled),
    task.id, tracking?.kind, tracking?.id, step,
  ]) : ''
  const [opened, setOpened] = useState(null)
  const [informationHost, setInformationHost] = useState(null)
  const source = useRef(null)
  const page = scope && (openInHistory ?? (opened?.scope === scope && opened.page))
  const active = page === 'task-data'
  const target = informationHost

  useLayoutEffect(() => {
    const origin = source.current
    if (origin && origin.scope !== scope) {
      source.current = null
      setOpened(null)
    } else if (active) {
      if (!target) return
      const scroller = origin?.scroller || target.closest('.ant-drawer-body, .mobile-role-tasks-page__detail-main')
      if (scroller) scroller.scrollTop = 0
      target.focus({ preventScroll: true })
    } else if (origin) {
      source.current = null
      if (origin.scroller) origin.scroller.scrollTop = origin.scrollTop
      if (origin.trigger.isConnected) origin.trigger.focus({ preventScroll: true })
    }
  }, [active, target, scope])

  const openData = (trigger) => {
    const page = 'task-data'
    const scroller = trigger.closest('.ant-drawer-body, .mobile-role-tasks-page__detail-main')
    source.current = { scope, trigger, scroller, scrollTop: scroller?.scrollTop || 0 }
    if (onOpen) onOpen(page)
    else setOpened({ scope, page })
  }

  return {
    active,
    showData: active,
    setInformationHost,
    openData,
    close: onClose || (() => setOpened(null)),
  }
}
