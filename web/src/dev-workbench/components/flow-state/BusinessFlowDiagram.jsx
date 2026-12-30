import React, { useMemo, useState } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import DiagramTypeLegend from '@/common/components/diagram/DiagramTypeLegend.jsx'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { getFulfillmentSubstepCopy } from '../../config/devFulfillmentPresentation.mjs'
import './businessFlowDiagram.css'

export default function BusinessFlowDiagram({
  flow,
  label,
  title,
  notation,
  selectedKey,
  onSelect,
  selectedEdgeKey,
  onSelectEdge,
  onInspect,
  preserveReadingZoom,
  initialReadingViewport,
  readingViewportRef,
  role = 'all',
  matchingKeys,
  relationships = false,
  detailed = false,
  legend,
  connectionScope,
  directionBreakpoint,
}) {
  const [localKey, setLocalKey] = useState(null)
  const [status, setStatus] = useState('loading')
  const graph = useMemo(
    () =>
      buildBusinessFlowMermaid(
        {
          ...flow,
          nodes: flow.nodes.map((node) => ({
            ...node,
            label: getFulfillmentSubstepCopy(node),
          })),
        },
        { role, matchingKeys, detailed }
      ),
    [flow, role, matchingKeys, detailed]
  )
  const nodeLegend = <DiagramTypeLegend types={graph.types} domains={graph.domains} />
  const hasNodeLegend = graph.types.length > 0 || graph.domains.length > 0
  const selected = selectedKey === undefined ? localKey : selectedKey
  const selectEdges = Boolean(onSelectEdge)
  const interactiveEdges = useMemo(
    () => selectEdges ? graph.edges.map((edge) => ({ ...edge, selectId: edge.id })) : graph.edges,
    [graph.edges, selectEdges]
  )
  const selectedId = interactiveEdges.find((edge) => edge.key === selectedEdgeKey)?.id || graph.ids.get(selected)
  return (
    <section
      className="erp-dev-business-flow"
      aria-label={label}
      data-business-flow
      data-graph-status={status}
      data-relationships={relationships || undefined}
      data-flow-node-count={graph.nodes.length}
      data-flow-edge-count={graph.edges.length}
    >
      <DiagramViewer
        graph={graph}
        directionBreakpoint={directionBreakpoint}
        notation={notation}
        nodeLegend={hasNodeLegend ? nodeLegend : null}
        connectionScope={connectionScope ?? flow.key}
        label={label}
        detailed={detailed}
        heading={{
          title: title || label,
          counts: flow.notation === 'state'
            ? `${graph.nodes.length} 个状态 · ${graph.edges.length} 条转换`
            : `${graph.nodes.length} 个节点 · ${graph.edges.length} 条关系`,
        }}
        showSourceOnError={false}
        preserveReadingZoom={preserveReadingZoom}
        initialReadingViewport={initialReadingViewport}
        readingViewportRef={readingViewportRef}
        interactiveNodes={graph.nodes}
        interactiveEdges={interactiveEdges}
        onStatusChange={setStatus}
        onNodeInspect={
          onInspect
            ? (id) =>
                onInspect(
                  graph.nodes.find((node) => node.id === id)?.key ||
                    graph.edges.find((edge) => edge.id === id)?.from ||
                    null
                )
            : undefined
        }
        selectedNodeId={selectedId}
        onNodeSelect={(id) => {
          const node = graph.nodes.find((item) => item.id === id)
          if (node) {
            if (selectedKey === undefined) setLocalKey(node.key)
            onSelect?.(node.key)
          } else if (onSelectEdge) {
            const edge = interactiveEdges.find((item) => item.id === id)
            if (edge) onSelectEdge(edge.key)
          }
        }}
      />
      {legend && <p className="erp-dev-business-flow__legend">{legend}</p>}
    </section>
  )
}
