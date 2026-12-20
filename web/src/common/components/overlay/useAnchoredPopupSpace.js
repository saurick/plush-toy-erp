import { useLayoutEffect, useState } from 'react'
import { useOverlayScope } from './OverlayScopeContext.mjs'

// Measure the trigger against the same viewport or split pane as its portal.
// The caller accounts for its own gap, arrow and padding.
export default function useAnchoredPopupSpace(open, triggerRef, sideSelector) {
  const scope = useOverlayScope()
  const pane = scope?.enabled ? scope.host : null
  const [space, setSpace] = useState()

  useLayoutEffect(() => {
    const trigger = triggerRef.current
    if (!open || !trigger) return undefined
    const viewport = window.visualViewport
    const measure = () => {
      const anchor = trigger.getBoundingClientRect()
      const bounds = pane?.getBoundingClientRect()
      const viewTop = viewport?.offsetTop ?? 0
      const top = Math.max(viewTop, bounds?.top ?? 0)
      const bottom = Math.min(viewTop + (viewport?.height ?? window.innerHeight), bounds?.bottom ?? window.innerHeight)
      const above = Math.min(bottom, anchor.top) - top
      const below = bottom - Math.max(top, anchor.bottom)
      const side = sideSelector && trigger.closest(sideSelector)
      const sideOffset = side ? Math.max(0, Math.ceil(side.getBoundingClientRect().right - anchor.right)) : null
      const height = Math.max(0, Math.floor(side ? bottom - top : Math.max(above, below)))
      const upwards = !side && above > below
      setSpace((current) => current?.height === height && current.upwards === upwards && current.sideOffset === sideOffset
        ? current : { height, upwards, sideOffset })
    }
    const onScroll = ({ target }) => {
      // Scrolling options inside the popup cannot move the trigger.
      if (target === document || target.contains?.(trigger)) measure()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(trigger)
    if (sideSelector && trigger.parentElement) observer.observe(trigger.parentElement)
    if (pane) observer.observe(pane)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    viewport?.addEventListener('resize', measure)
    viewport?.addEventListener('scroll', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', onScroll, true)
      viewport?.removeEventListener('resize', measure)
      viewport?.removeEventListener('scroll', measure)
    }
  }, [open, pane, triggerRef, sideSelector])

  return space
}
