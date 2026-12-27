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
  const current = opened?.scope === scope ? opened : null
  const page = scope && (openInHistory ?? current?.page)
  const active = page === 'task-data'
  const target = informationHost

  useLayoutEffect(() => {
    const origin = source.current
    if (origin && origin.scope !== scope) {
      source.current = null
      setOpened(null)
    } else if (active) {
      // 只有手机独立资料页需要保存来源并把焦点移到页首。
      if (!target) return
      const scroller = origin?.scroller || target.closest('.app-panel-body, .mobile-role-tasks-page__detail-main')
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
    const scroller = trigger.closest('.app-panel-body, .mobile-role-tasks-page__detail-main')
    source.current = { scope, trigger, scroller, scrollTop: scroller?.scrollTop || 0 }
    if (onOpen) onOpen(page)
    else setOpened({ scope, page, reading: current?.reading })
  }

  const selectTab = (reading) => setOpened({ scope, reading })

  return {
    active,
    showData: active || current?.reading === 'data',
    setInformationHost,
    reading: current?.reading || 'history',
    selectTab,
    openData,
    close: onClose || (() => setOpened({ scope, reading: current?.reading })),
  }
}
