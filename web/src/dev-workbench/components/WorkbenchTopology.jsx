import { useLayoutEffect, useRef, useState } from 'react'
import DiagramCaption from '@/common/components/diagram/DiagramCaption.jsx'
import { visibleRun } from '@/common/components/diagram/diagramRouting.mjs'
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
    const measure = () =>
      setPoints(
        Object.fromEntries(
          stations.map((el) => [
            el.dataset.station,
            { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight },
          ])
        )
      )
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    stations.forEach((el) => observer.observe(el))
    measure()
    return () => observer.disconnect()
  }, [vertical])
  return (
    <svg ref={lines} className="erp-infra-lines" aria-hidden="true">
      {edges.map(({ from, to, label, failed, stopped, tone: sourceTone }) => {
        const a = points[from]
        const b = points[to]
        if (!a || !b) return null
        const dx = Math.sign(b.x - a.x)
        const dy = Math.sign(b.y - a.y)
        const diagonal = dx && dy
        const sidePort = diagonal ? vertical : !dy
        const x = a.x + a.w / 2 + dx * (sidePort ? a.w / 2 : 28)
        const y = a.y + a.h / 2 + dy * (sidePort ? 22 : a.h / 2)
        const endX = b.x + b.w / 2 - dx * (sidePort ? b.w / 2 : 28)
        const endY = b.y + b.h / 2 - dy * (sidePort ? 22 : b.h / 2)
        const midX = (x + endX) / 2
        const midY = (y + endY) / 2
        const run = { start: { x, y }, end: { x: endX, y: endY } }
        let path = `M${x} ${y} L${endX} ${endY}`
        if (diagonal && vertical) {
          path = `M${x} ${y} H${midX} V${endY} H${endX}`
          run.start.x = run.end.x = midX
        } else if (diagonal) {
          path = `M${x} ${y} V${midY} H${endX} V${endY}`
          run.start.y = run.end.y = midY
        }
        const caption = visibleRun(run, 0, diagonal ? 0 : 8)
        const tone = failed ? 'failure' : stopped ? 'muted' : sourceTone
        return (
          <g key={from + to} data-tone={tone}>
            <path
              d={path}
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              strokeDasharray={failed || stopped ? '4 3' : undefined}
            />
            <path
              d="M0 0l-8 -4v8z"
              transform={`translate(${endX} ${endY}) rotate(${sidePort ? (dx < 0 ? 180 : 0) : dy * 90})`}
              fill="currentColor"
            />
            <DiagramCaption x={caption.x} y={caption.y} fill="currentColor">{label}</DiagramCaption>
          </g>
        )
      })}
    </svg>
  )
}

export default function WorkbenchTopology({ title, nodes, edges, selected, onSelect, columns = 4, compact = false }) {
  const stations = Object.entries(nodes).map(([id, { label, detail, Icon, tone }]) => (
    <button
      key={id}
      type="button"
      data-station={id}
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
      aria-label={title}
    >
      <Connections edges={edges} vertical={direction === 'TB'} />
      {stations}
    </div>
  )
  return (
    <DiagramViewer renderer={WorkbenchDiagramCanvas} title={title} layout="fluid" directionBreakpoint={compact ? 660 : 0}>
      {draw}
    </DiagramViewer>
  )
}
