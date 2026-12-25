import { useCallback, useEffect, useRef, useState } from 'react'

function releaseCapture(drag) {
  const { viewport, pointerId } = drag
  if (viewport.hasPointerCapture(pointerId)) {
    viewport.releasePointerCapture(pointerId)
  }
}

export default function useDiagramPan() {
  const drag = useRef(null)
  const [panning, setPanning] = useState(false)
  const resetPan = useCallback(() => {
    const initial = drag.current
    drag.current = null
    if (initial) releaseCapture(initial)
    setPanning(false)
  }, [])

  useEffect(
    () => () => {
      if (drag.current) releaseCapture(drag.current)
    },
    []
  )

  const start = (event) => {
    const viewport = event.currentTarget
    if (
      event.button !== 0 ||
      event.pointerType === 'touch' ||
      event.target.closest(
        'a, button, input, select, textarea, [role="button"], .erp-connections__hit'
      ) ||
      (viewport.scrollWidth <= viewport.clientWidth &&
        viewport.scrollHeight <= viewport.clientHeight)
    ) {
      return
    }

    event.preventDefault()
    drag.current = {
      viewport,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    }
    viewport.setPointerCapture(event.pointerId)
    setPanning(true)
  }

  const move = (event) => {
    const initial = drag.current
    if (!initial || initial.pointerId !== event.pointerId) return
    event.currentTarget.scrollLeft = initial.left + initial.x - event.clientX
    event.currentTarget.scrollTop = initial.top + initial.y - event.clientY
  }

  const stop = (event) => {
    if (drag.current?.pointerId !== event.pointerId) return
    resetPan()
  }

  return {
    panning,
    resetPan,
    pointerHandlers: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: stop,
      onPointerCancel: stop,
      onLostPointerCapture: stop,
    },
  }
}
