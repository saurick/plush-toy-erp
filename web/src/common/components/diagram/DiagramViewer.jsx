import React, { useLayoutEffect, useRef, useState } from 'react'
import { ConnectionProvider, ConnectionToolbar } from './DiagramConnections.jsx'
import DiagramViewControls from './DiagramViewControls.jsx'
import { MermaidRenderer } from './MermaidRenderer.jsx'

const COMPACT_DIAGRAM_WIDTH = 820

function ViewerControls(props) {
  return <ConnectionToolbar><DiagramViewControls {...props} /></ConnectionToolbar>
}

function ResponsiveChart(props) {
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
      <MermaidRenderer {...props} ViewControls={ViewerControls} showSourceOnError={false} nativeSize={compact} preserveReadingZoom />
      {compact ? <p>可放大或选「适配宽度」查看细节。</p> : null}
    </div>
  )
}

// Native renderers own their domain model, camera and selection. They receive
// the same controls as source charts without nesting a second viewport.
export function DiagramViewer({ connectionLegend, ...props }) {
  return (
    <ConnectionProvider legend={connectionLegend}>
      <DiagramRenderer {...props} />
    </ConnectionProvider>
  )
}

function DiagramRenderer({ renderer: Renderer, responsive = false, ...props }) {
  if (Renderer) return <Renderer {...props} ViewControls={ViewerControls} />
  const { graph, ...source } = props
  if (graph) {
    source.chart = graph.chart
    source.fanOut = graph.fanOut
  }
  if (responsive) return <ResponsiveChart {...source} />
  return <MermaidRenderer {...source} ViewControls={ViewerControls} />
}
