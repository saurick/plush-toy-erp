import React, { useLayoutEffect, useRef, useState } from 'react'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'

const COMPACT_DIAGRAM_WIDTH = 820

export default function DevVisualizationMermaid(props) {
  const surface = useRef(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const container = surface.current
    const measure = () => {
      if (container.clientWidth > 0) setCompact(container.clientWidth <= COMPACT_DIAGRAM_WIDTH)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={surface}>
      <MermaidDiagram {...props} showSourceOnError={false} nativeSize={compact} startAtNativeSize={compact} preserveReadingZoom />
      {compact ? <p>图内可以滑动查看。需要总览时，可选「适应全图」。</p> : null}
    </div>
  )
}
