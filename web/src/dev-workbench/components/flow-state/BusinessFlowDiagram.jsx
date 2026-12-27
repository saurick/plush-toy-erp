import React, { useContext, useMemo, useState } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import DiagramTypeLegend from '@/common/components/diagram/DiagramTypeLegend.jsx'
import {
  buildBusinessFlowMermaid,
  splitBusinessFlowForPrint,
} from '@/common/components/diagram/mermaidGraph.mjs'
import { FlowDiagramPrintContext } from './FlowDiagramPrintContext.mjs'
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
  const printing = useContext(FlowDiagramPrintContext)
  const [printStatus, setPrintStatus] = useState({})
  const printGraphs = useMemo(
    () =>
      printing
        ? splitBusinessFlowForPrint(flow).map((part) => {
            const graph = buildBusinessFlowMermaid(part, { role, matchingKeys })
            return { ...graph, printKey: JSON.stringify([graph.chart, part.nodes.map((node) => node.key), part.edges.map((edge) => edge.key)]) }
          })
        : [],
    [printing, flow, role, matchingKeys]
  )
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
  const printConditions = graph.edges.filter((edge) => edge.description)
  return (
    <section
      className="erp-dev-business-flow"
      aria-label={label}
      data-business-flow
      data-graph-status={
        printing
          ? printGraphs.every((part) => printStatus[part.printKey] === 'rendered')
            ? 'rendered'
            : 'loading'
          : status
      }
      data-relationships={relationships || undefined}
      data-flow-node-count={
        printing
          ? printGraphs.reduce((count, part) => count + part.nodes.length, 0)
          : graph.nodes.length
      }
      data-flow-edge-count={graph.edges.length}
    >
      {printing ? (
        printGraphs.map((part, index) => (
          <section
            key={part.printKey}
            className="erp-dev-business-flow__print-part"
            data-flow-print-part
          >
            <p>
              {label} · {index + 1}/{printGraphs.length}，跨段按同名对象衔接
            </p>
            <DiagramViewer
              graph={part}
              notation={notation}
              label={`${label}打印图 ${index + 1}`}
              printSize
              themeMode="light"
              flowchartHtmlLabels={false}
              showSourceOnError={false}
              interactiveNodes={part.nodes}
              interactiveEdges={part.edges}
              selectedNodeId={part.ids.get(selected)}
              onStatusChange={(next) =>
                setPrintStatus((previous) =>
                  previous[part.printKey] === next
                    ? previous
                    : { ...previous, [part.printKey]: next }
                )
              }
            />
          </section>
        ))
      ) : (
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
      )}
      {printing && nodeLegend}
      {legend && <p className="erp-dev-business-flow__legend">{legend}</p>}
      {printConditions.length ? (
        <dl className="erp-dev-business-flow__print-conditions">
          {printConditions.map((edge) => (
            <div key={edge.key}>
              <dt>
                {flow.nodes.find((node) => node.key === edge.from)?.label} →{' '}
                {flow.nodes.find((node) => node.key === edge.to)?.label}
              </dt>
              <dd>{edge.description}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}
