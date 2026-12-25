import React, { useId, useMemo } from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { ConnectionStroke, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { WorkbenchDiagramCanvas } from '../WorkbenchDiagramCanvas.jsx'
import { decisionRequirements } from '../../config/devDecisionRequirements.mjs'

const symbolTypes = {
  input: { name: '输入数据', sample: <span className="erp-decision-symbol" data-input /> },
  decision: { name: '决策', sample: <span className="erp-decision-symbol" /> },
}

function RequirementNode({ node, onSelect }) {
  const { x, y, width, height, decision, label, symbol } = node
  const lines = label.match(symbol === 'input' ? /.{1,10}/gu : /.{1,12}/gu)
  const open = () => onSelect(decision)
  const link = decision && {
    role: 'button',
    tabIndex: 0,
    'aria-label': `查看上游决策：${label}`,
    onClick: open,
    onKeyDown: (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        open()
      }
    },
  }
  return (
    <g data-graph-node={node.key} data-symbol={symbol} transform={`translate(${x} ${y})`} {...link}>
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={symbol === 'input' ? height / 2 : 0} strokeWidth="1.5" />
      {lines.map((line, i) => <text key={i} y={(i - (lines.length - 1) / 2) * 17}>{line}</text>)}
    </g>
  )
}

export default function DecisionRequirements({ entry, onSelect }) {
  const arrow = useId()
  const layouts = useMemo(() => ({ LR: decisionRequirements(entry, 'LR'), TB: decisionRequirements(entry, 'TB') }), [entry])
  const legend = useMemo(() => ({ ...layouts.LR, symbolTypes }), [layouts])
  const title = '决策需求图'
  const upstream = entry.inputs.filter((item) => item.decision).length
  const counts = `${entry.inputs.length - upstream} 项输入数据${upstream ? ` · ${upstream} 项上游决策可查看` : ''}`
  return (
    <DiagramViewer
      renderer={WorkbenchDiagramCanvas}
      notation="drd"
      title={title}
      layout="decision"
      layoutSizes={layouts}
      heading={{ title, counts }}
      connectionLegend={legend}
      connectionScope={entry.key}
    >
      {(direction) => {
        const { width, height, nodes, edges } = layouts[direction]
        return (
          <svg className="erp-decision-graph" width={width} height={height} role="group" aria-label={title} viewBox={`0 0 ${width} ${height}`}>
            <defs>
              <marker id={arrow} markerUnits="userSpaceOnUse" orient="auto" markerWidth="9" markerHeight="8" refX="9" refY="4">
                <path d="M0 0L9 4 0 8Z" fill="currentColor" />
              </marker>
            </defs>
            {edges.map((edge) => (
              <ConnectionTarget key={edge.key} edgeKey={edge.key}>
                <ConnectionStroke edgeKey={edge.key} data-from={edge.from} data-to={edge.to} d={edge.d} markerEnd={`url(#${arrow})`} stroke="currentColor" strokeWidth="1.8" fill="none" />
              </ConnectionTarget>
            ))}
            {nodes.map((node) => <RequirementNode key={node.key} node={node} onSelect={onSelect} />)}
          </svg>
        )
      }}
    </DiagramViewer>
  )
}
