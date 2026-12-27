import { useLayoutEffect, useRef, useState } from 'react'
import { ConnectionStroke, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import DiagramCaption from '@/common/components/diagram/DiagramCaption.jsx'
import { topologyWire, DEFAULT_TOPOLOGY_COLUMNS } from '../config/devWorkbenchTopology.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchDiagramCanvas } from './WorkbenchDiagramCanvas.jsx'
import '../styles/dev-infrastructure.css'

// 字体、侧栏和视口改变时重测端点。两条备份路径分别接入，避免箭头重叠。
function Connections({ edges, vertical }) {
  const lines = useRef(null)
  const [points, setPoints] = useState({})
  useLayoutEffect(() => {
    const grid = lines.current.parentElement
    const stations = [...grid.querySelectorAll('[data-station]')]
    const measure = () => {
      // offsetLeft 和 offsetWidth 分别取整会使箭头越过边框。保留分数坐标，消除画布缩放。
      const transform = lines.current.getScreenCTM()
      if (!transform?.a || !transform.d) return
      setPoints(Object.fromEntries(stations.map((el) => {
        const box = el.getBoundingClientRect()
        return [el.dataset.station, {
          x: (box.left - transform.e) / transform.a,
          y: (box.top - transform.f) / transform.d,
          w: box.width / transform.a,
          h: box.height / transform.d,
        }]
      })))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    stations.forEach((el) => observer.observe(el))
    measure()
    return () => observer.disconnect()
  }, [vertical])
  return (
    <svg ref={lines} className="erp-infra-lines">
      {edges.map(({ key, from, to, label, failed, stopped, tone: sourceTone }) => {
        const a = points[from]
        const b = points[to]
        // 窄屏查阅回执时来源栏暂时隐藏，等节点重新可测再绘制连线。
        if (!a?.w || !a.h || !b?.w || !b.h) return null
        const { path, endX, endY, angle, caption } = topologyWire(a, b, vertical)
        const tone = failed ? 'failure' : stopped ? 'muted' : sourceTone
        return (
          <ConnectionTarget key={key} data-tone={tone} edgeKey={key}>
            <ConnectionStroke
              edgeKey={key}
              d={path}
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              strokeDasharray={failed || stopped ? '4 3' : undefined}
            />
            <path
              d="M0 0l-8 -4v8z"
              transform={`translate(${endX} ${endY}) rotate(${angle})`}
              fill="currentColor"
            />
            {caption && <DiagramCaption x={caption.x} y={caption.y} fill="currentColor">{label}</DiagramCaption>}
          </ConnectionTarget>
        )
      })}
    </svg>
  )
}

export default function WorkbenchTopology({
  title, ariaLabel = title, nodes, edges, selected, onSelect,
  columns = DEFAULT_TOPOLOGY_COLUMNS,
  compact = false,
  notation = 'topology',
  connectionLabels = { main: '有向连接', exception: '中断或停止' },
}) {
  const connections = {
    nodes: Object.entries(nodes).map(([key, node]) => ({ key, label: node.label })),
    labels: connectionLabels,
    minPlotWidth: compact ? 680 : 980,
    edges: edges.map((edge) => ({
      ...edge,
      key: JSON.stringify([edge.from, edge.to]),
      kind: edge.failed || edge.stopped ? 'exception' : 'main',
      accessibleLabel: `${nodes[edge.from].label} 到 ${nodes[edge.to].label}，${edge.label}`,
    })),
  }
  const stations = Object.entries(nodes).map(([id, { label, detail, Icon, tone }]) => (
    <button
      key={id}
      type="button"
      data-station={id}
      data-graph-node={id}
      data-tone={tone}
      aria-pressed={id === selected}
      onClick={() => onSelect(id)}
    >
      <Icon aria-hidden />
      <span>
        <strong>{label}</strong>
        <span>{detail}</span>
      </span>
    </button>
  ))
  const draw = (direction) => (
    <div
      className="erp-infra-graph"
      style={{ '--station-columns': columns }}
      data-vertical={direction === 'TB'}
      data-compact={compact || undefined}
      role="group"
      aria-label={ariaLabel}
    >
      <Connections edges={connections.edges} vertical={direction === 'TB'} />
      {stations}
    </div>
  )
  return (
    <DiagramViewer notation={notation} renderer={WorkbenchDiagramCanvas} connectionLegend={connections} title={title} layout="fluid" directionBreakpoint={compact ? 660 : 0}>
      {draw}
    </DiagramViewer>
  )
}
