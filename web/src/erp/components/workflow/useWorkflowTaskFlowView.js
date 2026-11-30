import { useLayoutEffect, useRef, useState } from 'react'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { trackingRefForWorkflowTask } from '../../utils/workflowTracking.mjs'

export default function useWorkflowTaskFlowView(task, profile, { step = 'context', openInHistory, onOpen, onClose } = {}) {
  const tracking = trackingRefForWorkflowTask(task)
  const scope = task ? JSON.stringify([
    adminAccessRequestIdentity(profile), Boolean(profile?.disabled),
    task.id, tracking?.kind, tracking?.id, step,
  ]) : ''
  const [openScope, setOpenScope] = useState('')
  const [host, setHost] = useState(null)
  const source = useRef(null)
  const active = Boolean(scope && (openInHistory ?? (openScope === scope)))

  useLayoutEffect(() => {
    const origin = source.current
    if (origin && origin.scope !== scope) {
      source.current = null
      setOpenScope('')
    } else if (active) {
      if (!host) return
      const scroller = origin?.scroller || host.closest('.ant-drawer-body, .mobile-role-tasks-page__detail-main')
      if (scroller) scroller.scrollTop = 0
      host.focus({ preventScroll: true })
    } else if (origin) {
      source.current = null
      if (origin.scroller) origin.scroller.scrollTop = origin.scrollTop
      if (origin.trigger.isConnected) origin.trigger.focus({ preventScroll: true })
    }
  }, [active, host, scope])

  const open = (trigger) => {
    const scroller = trigger.closest('.ant-drawer-body, .mobile-role-tasks-page__detail-main')
    source.current = { scope, trigger, scroller, scrollTop: scroller?.scrollTop || 0 }
    if (onOpen) onOpen()
    else setOpenScope(scope)
  }

  return { active, host, setHost, open, close: onClose || (() => setOpenScope('')) }
}
