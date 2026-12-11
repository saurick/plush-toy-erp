import { useEffect } from 'react'
import './horizontalScroll.css'

export default function useHorizontalScrollInput(ref, enabled) {
  useEffect(() => {
    const scroller = ref.current
    if (!enabled || !scroller) return undefined

    let drag = null
    let suppressClick = false
    const clearDrag = () => {
      const previous = drag
      drag = null
      if (!previous?.active) return
      scroller.removeAttribute('data-scroll-dragging')
      if (scroller.hasPointerCapture(previous.pointerId)) scroller.releasePointerCapture(previous.pointerId)
    }
    const start = (event) => {
      suppressClick = false
      if (event.pointerType !== 'mouse' || event.button !== 0 || event.ctrlKey || scroller.scrollWidth <= scroller.clientWidth) return
      drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: scroller.scrollLeft, active: false }
    }
    const move = (event) => {
      if (drag?.pointerId !== event.pointerId) return
      if (event.buttons !== 1) return clearDrag()
      const distance = event.clientX - drag.x
      if (!drag.active) {
        if (Math.abs(distance) < 5) return
        if (Math.abs(event.clientY - drag.y) > Math.abs(distance)) return clearDrag()
        drag.active = true
        suppressClick = true
        scroller.setPointerCapture(event.pointerId)
        scroller.dataset.scrollDragging = 'true'
      }
      event.preventDefault()
      scroller.scrollLeft = drag.left - distance
    }
    const stop = (event) => {
      if (drag?.pointerId === event.pointerId) clearDrag()
    }
    const leave = (event) => {
      if (!drag?.active) stop(event)
    }
    const click = (event) => {
      // A completed drag must not activate a tab. Keyboard clicks still work.
      if (!suppressClick || event.detail === 0) return
      suppressClick = false
      event.preventDefault()
      event.stopPropagation()
    }
    const wheel = (event) => {
      // Devices that already send a horizontal delta scroll natively.
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.deltaX || !event.deltaY || !event.cancelable) return
      let unit = 1
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) unit = Number.parseFloat(getComputedStyle(scroller).lineHeight) || 16
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) unit = scroller.clientWidth
      const previous = scroller.scrollLeft
      scroller.scrollLeft += event.deltaY * unit
      if (scroller.scrollLeft !== previous) event.preventDefault()
    }
    const listeners = [
      ['pointerdown', start],
      ['pointermove', move],
      ['pointerup', stop],
      ['pointercancel', stop],
      ['lostpointercapture', stop],
      ['pointerleave', leave],
      ['click', click, true],
      ['wheel', wheel, { passive: false }],
    ]
    for (const listener of listeners) scroller.addEventListener(...listener)
    return () => {
      for (const listener of listeners) scroller.removeEventListener(...listener)
      clearDrag()
    }
  }, [enabled, ref])
}
