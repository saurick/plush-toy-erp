import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ConnectionProvider, ConnectionToolbar, DiagramLegendProvider } from './DiagramConnections.jsx'
import { useDiagramLegendVisibility } from './useDiagramLegend.mjs'
import { viewerConnectionLegend } from './diagramConnections.mjs'
import { resolveDiagramNotation, mermaidSourceType } from './diagramNotation.mjs'
import DiagramViewControls from './DiagramViewControls.jsx'
import { MermaidRenderer } from './MermaidRenderer.jsx'

const COMPACT_DIAGRAM_WIDTH = 820

function ViewerControls({ sourceType, ...props }) {
  const visibility = useDiagramLegendVisibility()
  if ('legendId' in props || 'legend' in props) throw new Error('图例开关由查看器绑定，不能指定外部目标')
  const notation = sourceType && visibility?.notation === 'flowchart'
    ? resolveDiagramNotation({ sourceType })
    : visibility?.notation
  return (
    <ConnectionToolbar>
      <DiagramViewControls {...props} notation={notation} />
    </ConnectionToolbar>
  )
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
export function DiagramViewer({ connectionLegend, connectionScope, diagramKind, notation, ...props }) {
  const { graph, label, printSize, interactiveEdges, renderer, diagram } = props
  const legend = useMemo(
    () => viewerConnectionLegend({ graph, label, printSize, interactiveEdges, connectionLegend, connectionScope, renderer, diagramKind, diagram }),
    [connectionLegend, connectionScope, graph, label, printSize, interactiveEdges, renderer, diagramKind, diagram]
  )
  const chart = graph?.chart ?? props.chart
  const type = resolveDiagramNotation({
    notation,
    graph,
    sourceType: mermaidSourceType(chart),
    diagram,
    diagramKind,
    legend: connectionLegend,
  })
  // 单独显示的节点仍有业务含义。只有图源明确提供节点且没有边时才使用节点图例。
  const nodes = connectionLegend?.nodes ?? graph?.nodes ?? diagram?.legend?.nodes
  const nodeItems = !legend && nodes?.length
    ? [{ label: `独立节点 · ${nodes.length} 个对象，排列不表示先后` }]
    : undefined
  return (
    <DiagramLegendProvider notation={type} nodeItems={nodeItems} native={Boolean(renderer)} editor={diagramKind === 'editor'}>
      <ConnectionProvider legend={legend} native={Boolean(renderer)}>
        <DiagramRenderer {...props} />
      </ConnectionProvider>
    </DiagramLegendProvider>
  )
}

function DiagramRenderer({ renderer: Renderer, responsive = false, ...props }) {
  if (Renderer) return <Renderer {...props} ViewControls={ViewerControls} />
  const { graph, ...source } = props
  if (graph) {
    source.chart = graph.chart
    source.fanOut = graph.fanOut
    if (graph.connections && !source.printSize) {
      source.interactiveNodes ??= graph.nodes
      source.interactiveEdges ??= graph.edges
    }
  }
  if (responsive) return <ResponsiveChart {...source} />
  return <MermaidRenderer {...source} ViewControls={ViewerControls} />
}
