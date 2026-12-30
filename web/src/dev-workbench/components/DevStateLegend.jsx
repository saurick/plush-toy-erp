import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ConnectionSample, ConnectionTarget } from '@/common/components/diagram/DiagramConnections.jsx'
import { connectionStyle } from '@/common/components/diagram/diagramConnections.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { ExampleHeading } from './LegendPurpose.jsx'
import { materialReview, stateKeys } from '../config/devLegendExamples.mjs'

const { edges, nodes, name } = materialReview
const labels = new Map(nodes.map((node) => [node.key, node.label]))
const kinds = Map.groupBy(edges, (edge) => edge.kind)
const lineColor = (kind) => connectionStyle(kind, 'state').color

// 固定案例只指定排布。连线、动作和状态名由同一张审批图提供，按端点定位，不依赖目录顺序。
function reviewLayout(width) {
  const narrow = width < 700
  const nodeWidth = narrow ? Math.min(148, (width - 64) / 2) : Math.min(172, width * 0.181)
  const half = nodeWidth / 2
  const left = half + (narrow ? 12 : width * 0.035)
  const right = width - left
  const mid = width / 2
  const centers = narrow
    ? {
        SUBMITTED: [left, 52],
        BOSS_APPROVED: [left, 184],
        APPROVED: [left, 316],
        REJECTED: [right, 184],
      }
    : {
        SUBMITTED: [left, 66],
        BOSS_APPROVED: [mid, 66],
        APPROVED: [right, 66],
        REJECTED: [right, 182],
      }
  const route = ({ from, to }) => {
    const [x, y] = centers[from]
    const [endX, endY] = centers[to]
    if (to !== 'REJECTED') {
      return narrow
        ? { d: `M${x} ${y + 30} V${endY - 30}`, label: [x, (y + endY) / 2] }
        : { d: `M${x + half} ${y} H${endX - half}`, label: [(x + endX) / 2, y] }
    }
    const first = from === 'SUBMITTED'
    if (narrow) {
      return first
        ? { d: `M${x + half} ${y} H${right} V${endY - 30}`, label: [right, 110] }
        : { d: `M${x + half} ${y} H${mid} V320 H${right} V${endY + 30}`, label: [right, 251] }
    }
    const track = endY + (first ? 19 : -15)
    return {
      d: `M${x} ${y + 30} V${track} H${right - half}`,
      label: [first ? (left + mid) / 2 : (mid + right - half) / 2, track],
    }
  }
  return { centers, route, narrow, nodeWidth }
}

function StatePlot({ visible, focus, select, highlighted }) {
  const marker = useId().replaceAll(':', '')
  const plot = useRef(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(plot.current)
    return () => observer.disconnect()
  }, [])
  const { centers, route, narrow, nodeWidth } = reviewLayout(width)
  const activeNodes = new Set(visible.flatMap((edge) => [edge.from, edge.to]))
  const position = ([x, y]) => ({ left: x, top: y })
  return (
    <div className="erp-legend-plot">
      <div ref={plot} data-narrow={narrow} className="erp-legend-plot__stage">
        {width > 0 && (
          <>
            <svg width={width} height="100%" aria-label="工程用料审批转换路径">
              <defs>
                {Array.from(kinds.keys(), (kind) => (
                  <marker
                    key={kind}
                    id={marker + kind}
                    refX="9"
                    refY="6"
                    markerWidth="11"
                    markerHeight="12"
                    markerUnits="userSpaceOnUse"
                    orient="auto"
                  >
                    <path d="M1 1L9 6L1 11" fill="none" stroke={lineColor(kind)} strokeWidth="1.7" />
                  </marker>
                ))}
              </defs>
              {edges.map((edge) => {
                const { d } = route(edge)
                const lit = visible.includes(edge)
                return (
                  <ConnectionTarget
                    key={edge.key}
                    aria-label={`${edge.label}连线`}
                    aria-pressed={focus === edge.key}
                    onActivate={() => select(edge.key)}
                    data-lit={highlighted && lit}
                    stroke={lineColor(edge.kind)}
                    strokeWidth={highlighted && lit ? 2.6 : 1.7}
                    fill="none"
                    opacity={lit ? 1 : 0.25}
                    strokeLinejoin="round"
                  >
                    <path d={d} markerEnd={`url(#${marker + edge.kind})`} />
                    <path d={d} stroke="transparent" strokeWidth="18" />
                  </ConnectionTarget>
                )
              })}
            </svg>
            {nodes.map((node) => (
              <button
                type="button"
                key={node.key}
                data-state-key={node.key}
                className="erp-legend-state"
                data-terminal={node.terminal}
                data-risk={node.risk}
                style={{ ...position(centers[node.key]), width: nodeWidth }}
                aria-pressed={focus === node.key}
                data-lit={highlighted && activeNodes.has(node.key)}
                onClick={() => select(node.key)}
              >
                <strong>{node.label}</strong>
                {node.diagramCaption && <small>{node.diagramCaption}</small>}
              </button>
            ))}
            {edges.map((edge) => (
              <button
                type="button"
                key={edge.key}
                className="erp-legend-action"
                style={{ ...position(route(edge).label), '--legend-ink': lineColor(edge.kind) }}
                data-lit={highlighted && visible.includes(edge)}
                aria-pressed={focus === edge.key}
                onClick={() => select(edge.key)}
              >
                {narrow ? edge.action : edge.label}
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

export default function DevStateLegend({ selection, preview, buttonProps, focus, select, toggle, reset, children }) {
  const visible = edges.filter((edge) => {
    if (preview) return edge.kind === preview
    if (focus) return [edge.from, edge.to, edge.key].includes(focus)
    return !selection.length || selection.includes(edge.kind)
  })
  return (
    <>
      <header>
        <strong>按转换类型查看示例</strong>
        <div className="erp-legend-filter" role="group" aria-label="按转换类型高亮">
          {stateKeys.map(({ kind, name }) => (
            <button
              type="button"
              key={kind}
              data-state-filter={kind}
              {...buttonProps(kind, toggle)}
            >
              <ConnectionSample kind={kind} notation="state" />
              {name} <b>{kinds.get(kind)?.length ?? '另例'}</b>
            </button>
          ))}
        </div>
      </header>
      {children || (
        <>
          <header>
            <ExampleHeading>{name}</ExampleHeading>
            <span>{nodes.length} 个状态 · {edges.length} 条转换</span>
            <ToolbarButton size="small" onClick={reset}>重置示例</ToolbarButton>
          </header>
          <StatePlot visible={visible} focus={preview ? null : focus} select={select} highlighted={Boolean(preview || focus || selection.length)} />
          <div className="erp-legend-conditions" aria-live="polite">
            <header>
              <h3>
                示例转换条件{!preview && labels.has(focus) && ` · ${labels.get(focus)}`} · {visible.length} 条
              </h3>
              <span>点选状态或线上动作，查看对应条件</span>
            </header>
            {visible.map((edge) => (
              <button type="button" key={edge.key} aria-pressed={focus === edge.key} onClick={() => select(edge.key)}>
                <strong style={{ color: lineColor(edge.kind) }}>{edge.action}</strong>
                <span className="erp-legend-direction">
                  {labels.get(edge.from)} <ConnectionSample notation="state" kind={edge.kind} /> {labels.get(edge.to)}
                </span>
                <span>{edge.detail}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}
