import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DiagramViewer } from './DiagramViewer.jsx'
import { ConnectionPath, ConnectionSurface } from './DiagramConnections.jsx'
import { downloadDiagramCanvas } from './downloadDiagramCanvas.js'
import useDiagramFullscreen from './useDiagramFullscreen.js'
import useDiagramPan from './useDiagramPan.js'
import { DEFAULT_DIAGRAM_ZOOM_MODE, fitNativeDiagramZoom, MERMAID_ZOOM, normalizeMermaidZoom } from './mermaidViewport.mjs'
import './documentTopology.css'

// 上游、下游分开遍历。合单时不沿共同上游再进入无关分支，回环只访问一次。
export function lineageSelection(edges, selected) {
  const marked = new Set()
  for (const [from, to] of [['from_key', 'to_key'], ['to_key', 'from_key']]) {
    const visited = new Set([selected])
    for (const key of visited) {
      for (const edge of edges) {
        if (edge[from] === key) visited.add(edge[to])
      }
    }
    for (const key of visited) marked.add(key)
  }
  return marked
}

const pitch = 222
const width = 172
const stride = 98
// 列间 50px 分成同列回接、跨列和相邻列三条固定通道，不随单据数增宽。
function pathBetween(a, b, loop) {
  const y = a.y + 44
  const end = b.y + 44
  const right = a.x + width
  if (a.x === b.x) {
    const x = loop ? a.x : right
    const bus = x + (loop ? -16 : 16)
    return `M ${x} ${y} H ${bus} V ${end} H ${x}`
  }
  if (!loop && b.x === a.x + pitch) {
    const bus = (right + b.x) / 2
    return `M ${right} ${y} H ${bus} V ${end} H ${b.x}`
  }
  const forward = b.x > a.x
  const startX = forward ? right : a.x
  const endX = forward ? b.x : b.x + width
  const offset = forward ? 20 : -20
  // 标题底部与首排卡片之间留出两条横线，回环与普通来源分别走线。
  const lane = loop ? 58 : 51
  return `M ${startX} ${y} H ${startX + offset} V ${lane} H ${endX - offset} V ${end} H ${endX}`
}

const title = '单据血缘拓扑'
const overview = { mode: DEFAULT_DIAGRAM_ZOOM_MODE, zoom: 1 }

// 画布和图例共用可见端点，受限或截断的单据不参与连线与高亮。
function topologyModel(stages, edges) {
  const positions = new Map()
  for (const [column, stage] of stages.entries()) {
    stage.nodes.forEach((node, index) => positions.set(node.key, {
      ...node,
      x: column * pitch + 28,
      y: index * stride + 64,
    }))
  }
  const nodes = [...positions.values()].map(({ key, label, number }) => ({
    key,
    label: [label, number].filter(Boolean).join(' · '),
  }))
  const visible = edges.filter((edge) => positions.has(edge.from_key) && positions.has(edge.to_key))
  const wires = visible.map((edge, index) => {
    const a = positions.get(edge.from_key)
    const b = positions.get(edge.to_key)
    const label = [edge.label, edge.quantity, edge.unit].filter(Boolean).join(' ')
    return {
      key: String(index),
      from: a.key,
      to: b.key,
      kind: edge.is_loop ? 'exception' : 'main',
      label,
      accessibleLabel: `${a.number} → ${b.number} ${label}`,
      d: pathBetween(a, b, edge.is_loop),
    }
  })
  return {
    positions,
    visible,
    legend: {
      nodes,
      edges: wires,
      labels: { main: '来源与流转', exception: '返工、退回或纠正' },
    },
  }
}

function TopologyCanvas({ ViewControls, stages, model, selected, onSelect, children }) {
  const surface = useRef(null)
  const viewport = useRef(null)
  const sheet = useRef(null)
  const ink = useRef(null)
  const fullscreenButton = useRef(null)
  const inline = useRef(null)
  const [view, setView] = useState(overview)
  const [size, setSize] = useState(null)
  const [exportFailed, setExportFailed] = useState(false)
  const { pointerHandlers, panning, resetPan } = useDiagramPan()
  const fullscreenControl = useDiagramFullscreen(surface, {
    button: fullscreenButton,
    beforeEnter() {
      const { scrollLeft, scrollTop } = viewport.current
      inline.current = { view, scrollLeft, scrollTop }
    },
    onRejected() { inline.current = null },
    onChange(active) {
      resetPan()
      if (active) setView(overview)
      else if (inline.current) setView(inline.current.view)
    },
  })
  const fullscreen = fullscreenControl.active
  const { positions, visible, legend } = model
  const marked = lineageSelection(visible, selected)

  // 原图可能以空阶段结尾。按当前文字、卡片和折线的并集居中，不能按列数推算。
  useLayoutEffect(() => {
    const area = viewport.current
    const content = ink.current
    const measure = () => {
      if (!area.clientWidth || !area.clientHeight) return
      const bounds = content.getBBox()
      const next = {
        x: bounds.x - 12,
        y: bounds.y - 12,
        width: bounds.width + 24,
        height: bounds.height + 24,
        viewportWidth: area.clientWidth,
        viewportHeight: area.clientHeight,
      }
      setSize((old) => old && Object.keys(next).every((k) => old[k] === next[k]) ? old : next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(content)
    measure()
    return () => observer.disconnect()
  }, [model, fullscreen])

  const fitting = view.mode === DEFAULT_DIAGRAM_ZOOM_MODE
  const zoom = size && fitting ? fitNativeDiagramZoom(size)
    : size && view.mode === 'fit-width' ? fitNativeDiagramZoom({ ...size, viewportHeight: Infinity })
      : view.zoom
  useLayoutEffect(() => {
    if (fullscreen || !inline.current || !size) return
    const { scrollLeft, scrollTop } = inline.current
    inline.current = null
    viewport.current.scrollTo(scrollLeft, scrollTop)
  }, [fullscreen, size])

  const changeView = (mode, scale = 1) => {
    resetPan()
    setView({ mode, zoom: normalizeMermaidZoom(scale) })
    if (mode !== 'manual') viewport.current.scrollTo(0, 0)
  }
  const exportDrawing = () => {
    try {
      downloadDiagramCanvas(sheet.current, title)
      setExportFailed(false)
    } catch {
      setExportFailed(true)
    }
  }
  return (
    <div className="erp-document-topology" ref={surface}>
      <ViewControls
        label={title}
        heading={{ section: true, counts: `${positions.size} 份单据 · ${legend.edges.length} 条关联` }}
        zoom={zoom}
        zoomMode={view.mode}
        minZoom={MERMAID_ZOOM.min}
        maxZoom={MERMAID_ZOOM.max}
        readingViewport={viewport}
        drawing={model}
        onFit={changeView}
        onZoom={(scale) => changeView('manual', scale)}
        onReset={() => changeView('reset')}
        fixedLayoutReason="按履约阶段从左到右对照单据"
        exportAction={{ onClick: exportDrawing, disabled: !size }}
        fullscreenControl={fullscreenControl}
        fullscreenButtonRef={fullscreenButton}
      />
      <ConnectionSurface selectionScope={selected}>
        {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 画布接收点击放大后的焦点，键盘可滚动查阅。 */}
        <div
          className="erp-document-topology__view erp-diagram-canvas"
          ref={viewport}
          tabIndex={0}
          role="region"
          aria-label="单据血缘拓扑画布"
          data-panning={panning}
          {...pointerHandlers}
        >
          <div
            className="erp-document-topology__stage"
            style={size ? { width: size.width * zoom, height: size.height * zoom } : undefined}
          >
            <div
              className="erp-document-topology__sheet"
              ref={sheet}
              style={{ transform: `scale(${zoom})` }}
            >
              <svg
                width={size?.width}
                height={size?.height}
                viewBox={size ? `${size.x} ${size.y} ${size.width} ${size.height}` : undefined}
                role="group"
                aria-label={title}
              >
                <g ref={ink}>
                  {stages.map((stage, index) => (
                    <g key={stage.label} transform={`translate(${index * pitch + 28} 0)`}>
                      <text x="0" y="22" fontWeight="600">{stage.label}</text>
                      <text x="0" y="40">{stage.note}</text>
                    </g>
                  ))}
                  {legend.edges.map((edge) => (
                    <ConnectionPath
                      key={edge.key}
                      edge={edge}
                      d={edge.d}
                      strokeWidth={edge.kind === 'exception' ? 2 : 1.5}
                      opacity={selected && !(marked.has(edge.from) && marked.has(edge.to)) ? 0.12 : 1}
                    />
                  ))}
                  {[...positions.values()].map((node) => (
                    <foreignObject key={node.key} x={node.x} y={node.y} width={width} height={88}>
                      <button
                        type="button"
                        className="erp-document-topology__node"
                        data-graph-node={node.key}
                        data-tone={node.tone}
                        data-dim={Boolean(selected && !marked.has(node.key))}
                        aria-pressed={selected === node.key}
                        title={[node.label, node.number, node.status, node.metric].join(' · ')}
                        onClick={() => onSelect(node.key)}
                      >
                        <span>{node.label}</span>
                        <strong>{node.number}</strong>
                        <span>{node.status}</span>
                        <span>{node.metric}</span>
                      </button>
                    </foreignObject>
                  ))}
                </g>
              </svg>
            </div>
          </div>
        </div>
        {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
      </ConnectionSurface>
      {exportFailed && <p role="alert">图形导出失败，请重试。</p>}
      {children && <div className="erp-document-topology__detail">{children}</div>}
    </div>
  )
}

export default function DocumentTopology({ stages, edges, selected, onSelect, children }) {
  const model = useMemo(() => topologyModel(stages, edges), [stages, edges])
  if (!model.positions.size) return <p>暂无可查看的关联单据</p>
  return (
    <DiagramViewer
      renderer={TopologyCanvas}
      notation="lineage"
      connectionLegend={model.legend}
      connectionScope="order-lineage"
      stages={stages}
      model={model}
      selected={selected}
      onSelect={onSelect}
    >
      {children}
    </DiagramViewer>
  )
}
