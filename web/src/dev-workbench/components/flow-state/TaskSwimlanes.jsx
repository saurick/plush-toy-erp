import React, { useContext, useId, useImperativeHandle, useMemo, useRef } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { ConnectionStroke, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { WorkbenchDiagramCanvas } from '../WorkbenchDiagramCanvas.jsx'
import { taskLaneDiagram } from '../../config/devTaskSwimlanes.mjs'
import { bpmnGraph, bpmnPathTypes, handoffGraph } from '../../config/devBpmn.mjs'
import { layoutBpmn, taskLines } from '../../config/devBpmnLayout.mjs'
import { FlowDiagramPrintContext } from './FlowDiagramPrintContext.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import './taskFlow.css'
import { bpmnSymbolTypes, Gateway, TaskMarker } from './BpmnLegend.jsx'

function Arrow({ edge, onSelectEdge }) {
  const { key, d, tone, label, caption } = edge
  const id = useId()
  return (
    <ConnectionTarget edgeKey={key} onActivate={onSelectEdge && (() => onSelectEdge(edge.to))} data-route={tone} style={{ color: bpmnPathTypes[tone].color }}>
      <defs>
        <marker id={id} markerUnits="userSpaceOnUse" orient="auto" markerWidth="9" markerHeight="8" refX="9" refY="4">
          <path d="M0 0L9 4 0 8Z" fill="currentColor" />
        </marker>
      </defs>
      <ConnectionStroke data-from={edge.from} data-to={edge.to} edgeKey={key} d={d} continuation={edge.continuation} markerEnd={`url(#${id})`} stroke="currentColor" fill="none" strokeWidth={bpmnPathTypes[tone].weight ?? 2.3} />
      {label && (
        <>
          {edge.leader && <line x1={edge.leader[0]} y1={edge.leader[1]} x2={edge.leader[2]} y2={edge.leader[3]} stroke="currentColor" />}
          {edge.width && <rect x={caption[0] - edge.width / 2} y={caption[1] - 11} width={edge.width} height="22" fill="var(--erp-surface-bg)" rx="4" />}
          <text x={caption[0]} y={caption[1]}>{label}</text>
        </>
      )}
    </ConnectionTarget>
  )
}

function Step({ node, selected, onPick }) {
  const { x, y, kind, label, active, key, gateway, matches } = node
  const activity = !['gateway', 'start', 'end'].includes(kind)
  const parts = taskLines(label)
  const height = (node.halfHeight || 24) * 2
  const pick = () => onPick(key)
  const interactive = (activity || node.selectable) && {
    role: 'button',
    'aria-label': label,
    'aria-pressed': selected,
    tabIndex: 0,
    onClick: pick,
    onKeyDown: (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      pick()
    },
  }
  return (
    <g
      {...interactive}
      data-graph-node={key}
      data-node-kind={kind}
      data-role-match={matches || undefined}
      data-step={interactive ? active ? 'path' : 'other' : undefined}
      transform={`translate(${x} ${y})`}
    >
      <title>{label}</title>
      {kind === 'gateway' ? <Gateway kind={gateway || 'exclusive'} x={0} y={0} />
        : activity ? (
          <>
            <rect x={-90} y={-height / 2} width={180} height={height} rx="8" />
            {kind !== 'task' && <g transform={`translate(-84 ${6 - height / 2})`}><TaskMarker kind={kind} /></g>}
            {parts.map((part, i) => <text key={i} x={kind === 'task' ? 0 : 10} y={(i - (parts.length - 1) / 2) * 18}>{part}</text>)}
          </>
        ) : (
          <>
            <circle r="12" stroke="currentColor" strokeWidth={kind === 'end' ? 3.5 : 1.5} fill="var(--erp-surface-bg)" />
            {node.selectable && parts.map((part, i) => <text key={i} y={28 + i * 17}>{part}</text>)}
          </>
        )}
    </g>
  )
}

function laneRoleLines(role, vertical) {
  if (vertical) return role.match(/.{1,15}/gu) || [role]
  if (role.includes(' / ')) return role.split(' / ').map((s) => s.trim()).filter(Boolean)
  const spaceParts = role.trim().split(/\s+/u)
  if (spaceParts.length > 1 && spaceParts.every((p) => p.length <= 6)) return spaceParts
  return role.match(/.{1,5}/gu) || [role]
}

function Pool({ diagram, title, selected, onPick, onSelectEdge }) {
  const { roles, width, height, pitch, vertical, edges, nodes } = diagram
  return (
    <svg width={width} height={height} className="erp-task-pool" role="group" aria-label={title} viewBox={`0 0 ${width} ${height}`}>
      {roles.map((role, i) => {
        const laneWidth = vertical ? pitch : width
        const laneHeight = vertical ? height : pitch
        return (
          <g key={role} data-lane={role} transform={vertical ? `translate(${i * pitch} 0)` : `translate(0 ${i * pitch})`}>
            <rect x="1" y="1" width={laneWidth - 2} height={laneHeight - 2} fill="none" stroke="var(--erp-border)" />
            <rect x="2" y="2" width={vertical ? pitch - 4 : 76} height={vertical ? 34 : pitch - 4} fill="var(--erp-surface-bg-soft)" />
            {laneRoleLines(role, vertical).map((line, j, parts) => (
              <text key={j} x={vertical ? pitch / 2 : 40} y={(vertical ? 19 : pitch / 2) + (j - (parts.length - 1) / 2) * 16}>{line}</text>
            ))}
          </g>
        )
      })}
      {edges.map((edge) => <Arrow key={edge.key} edge={edge} onSelectEdge={onSelectEdge} />)}
      {nodes.map((node) => <Step key={node.key} node={node} selected={selected === node.key} onPick={onPick} />)}
    </svg>
  )
}

export default function TaskSwimlanes({ route, flow, index, selected, onPick, viewportRef, initialViewport }) {
  const title = route ? '审批岗位交接' : '工程用料审批岗位交接'
  const layouts = useMemo(() => {
    const source = { route, flow, index }
    return { LR: taskLaneDiagram(source, 'LR'), TB: taskLaneDiagram(source, 'TB') }
  }, [route, flow, index])
  return <TaskLaneViewer title={title} layouts={layouts} scope={route ? route.steps.map((node) => node.key).join('/') : title} selected={selected} onPick={onPick} viewportRef={viewportRef} initialViewport={initialViewport} />
}

export function TaskLaneViewer({ title, metadata, layouts, scope, selected, onPick, onSelectEdge, viewportRef, initialViewport, toolbar, inline = false }) {
  const legend = useMemo(() => ({
    ...layouts.LR,
    notation: 'bpmn',
    pathTypes: bpmnPathTypes,
    symbolTypes: bpmnSymbolTypes,
    nodes: layouts.LR.nodes.map((node) => ({
      ...node,
      symbol: node.kind === 'gateway' ? node.gateway || 'exclusive' : node.kind,
    })),
  }), [layouts.LR])
  const gatewayCount = legend.nodes.filter((node) => node.kind === 'gateway').length
  const counts = `${legend.roles.length} 条泳道 · ${gatewayCount} 个网关`
  return (
    <section
      aria-label={title}
      data-business-flow
      data-notation="bpmn"
      data-graph-status="rendered"
      data-flow-node-count={layouts.LR.nodes.length}
      data-flow-edge-count={layouts.LR.edges.length}
    >
      <DiagramViewer
        renderer={WorkbenchDiagramCanvas}
        notation={legend.notation}
        title={title}
        layout={inline || toolbar ? 'inline-swimlanes' : 'swimlanes'}
        layoutSizes={inline || toolbar ? undefined : layouts}
        heading={{ title, counts, metadata }}
        back={toolbar}
        connectionLegend={legend}
        connectionScope={scope}
        viewportRef={viewportRef}
        initialViewport={initialViewport}
      >
        {(direction) => <Pool diagram={layouts[direction]} title={title} selected={selected} onPick={onPick} onSelectEdge={onSelectEdge} />}
      </DiagramViewer>
    </section>
  )
}

// 完整审批定义和办理视角共用同一个图模型。纸张分页沿用现有的分段打印合同。
export function BpmnFlow({ model, toolbar, inline, metadata, flow, stage, label, role, matchingKeys, selectedKey, onSelect, onSelectEdge, viewportRef, readingViewportRef, initialViewport }) {
  const printing = useContext(FlowDiagramPrintContext)
  const viewport = useRef(null)
  useImperativeHandle(readingViewportRef, () => ({ read: () => viewport.current?.readViewport() }), [])
  const layouts = useMemo(() => {
    const graph = bpmnGraph(model || handoffGraph(flow, stage))
    for (const node of graph.nodes) {
      node.matches = matchingKeys ? matchingKeys.has(node.key) : node.roleKeys?.includes(role)
    }
    return { LR: layoutBpmn(graph, false), TB: layoutBpmn(graph, true) }
  }, [flow, stage, model, matchingKeys, role])
  if (printing && flow) return <BusinessFlowDiagram notation="flowchart" flow={flow} label={label} role={role} matchingKeys={matchingKeys} selectedKey={selectedKey} />
  return (
    <TaskLaneViewer
      title={label}
      inline={inline}
      toolbar={toolbar}
      metadata={metadata}
      layouts={layouts}
      scope={model?.key ?? stage}
      selected={selectedKey}
      onPick={onSelect}
      onSelectEdge={onSelectEdge}
      viewportRef={viewportRef || viewport}
      initialViewport={initialViewport}
    />
  )
}
