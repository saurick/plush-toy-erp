import { useEffect, useRef, useState } from 'react'

export default function useDevVisualizationInspection(initial) {
  const [selected, setSelected] = useState(initial)
  const [hovered, setHovered] = useState(null)
  const [focused, setFocused] = useState(null)
  const leaveTimer = useRef(null)
  useEffect(() => () => clearTimeout(leaveTimer.current), [])

  const keepHover = () => clearTimeout(leaveTimer.current)
  const closeHover = () => {
    keepHover()
    setHovered(null)
  }
  return {
    current: hovered ?? focused ?? selected,
    selected,
    select: setSelected,
    readout: { onPointerEnter: keepHover, onPointerLeave: closeHover },
    preview: (item) => ({
      onFocus: () => { closeHover(); setFocused(item) },
      onBlur: () => setFocused(null),
      onPointerEnter: (event) => {
        if (event.pointerType === 'touch') return
        keepHover()
        setHovered(item)
      },
      onPointerLeave: () => {
        keepHover()
        leaveTimer.current = setTimeout(closeHover, 140)
      },
      onKeyDown: (event) => {
        if (event.key === 'Escape' && (hovered !== null || focused !== null)) {
          event.stopPropagation()
          closeHover()
          setFocused(null)
        }
      },
    }),
  }
}
