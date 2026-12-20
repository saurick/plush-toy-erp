import React, { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ConnectionSurface } from '@/common/components/diagram/DiagramConnections.jsx'
import { diagramCenterOffset } from '@/common/components/diagram/diagramBounds.mjs'
import { bindFlowCrossingGaps } from '@/common/components/diagram/mermaidFlowLayout.mjs'
import { DEFAULT_DIAGRAM_ZOOM_MODE, fitNativeDiagramZoom } from '@/common/components/diagram/mermaidViewport.mjs'
import { downloadDiagramCanvas } from '@/common/components/diagram/downloadDiagramCanvas.js'
import useDiagramPan from '@/common/components/diagram/useDiagramPan.js'
import { deferSplitMeasure } from '@/common/components/layout/splitMeasure.mjs'
import AppModal from '@/common/components/modal/AppModal.jsx'
import { layoutProjectGraph, projectGraphPreviewHeight } from '../config/devProjectGraphLayout.mjs'
import {
  projectGraphEdgeKey,
  projectGraphFlowLineKind,
  projectGraphLineKind,
} from '../config/devProjectGraph.mjs'

const MIN_ZOOM = 0.16
const MAX_ZOOM = 4
const INITIAL_VIEW = { mode: DEFAULT_DIAGRAM_ZOOM_MODE }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const arrowKinds = ['base', 'active', 'reference', 'return', 'resume']

function RelationshipPlot({
  graph,
  geometry,
  zoom,
  selectedId,
  onSelect,
  highlightReturns,
  onInspect,
}) {
  const markerId = useId()
  const drawing = useRef(null)
  const localSelection = graph.nodes.some(({ id }) => id === selectedId)
  const activeEdges = graph.edges.filter(
    ({ from, to }) => from === selectedId || to === selectedId
  )
  const neighbors = new Set(activeEdges.flatMap(({ from, to }) => [from, to]))
  const { width, height, nodes, edges } = geometry
  useLayoutEffect(() => {
    const svg = drawing.current
    const layer = svg.parentElement
    const boxes = Object.values(nodes).map(({ x, y, width, height }) => ({
      left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2,
    }))
    if (graph.edges.length) {
      const { x, y, width, height } = svg.getBBox()
      boxes.push({ left: x, top: y, right: x + width, bottom: y + height })
    }
    const offset = diagramCenterOffset(boxes, width, height)
    layer.style.setProperty('--plot-x', `${offset.x * zoom}px`)
    layer.style.setProperty('--plot-y', `${offset.y * zoom}px`)
    svg.setAttribute('viewBox', `${-offset.x} ${-offset.y} ${width} ${height}`)
    return graph.flowDiagram ? bindFlowCrossingGaps(svg, [...svg.querySelectorAll('path[data-graph-edge]')]) : undefined
  }, [nodes, height, width, zoom, graph, highlightReturns])
  return (
    <div
      className="erp-dev-relations-plot__content"
      data-workbench-flow={graph.flowDiagram || undefined}
      style={{
        width: width * zoom,
        height: height * zoom,
        '--erp-relations-node-zoom': zoom,
      }}
    >
      <svg ref={drawing} viewBox={`0 0 ${width} ${height}`} aria-hidden={graph.directed || undefined}>
        {graph.directed ? (
          <defs>
            {arrowKinds.map((kind) => (
              <marker
                key={kind}
                id={`${markerId}-${kind}`}
                className={`erp-dev-relations-arrow erp-dev-relations-line--${kind}`}
                markerUnits="userSpaceOnUse"
                viewBox="0 0 8 8"
                markerWidth="8"
                markerHeight="8"
                refX="7.1"
                refY="4"
                orient="auto"
              >
                <path d="M0 .5 L7.4 4 L0 7.5 Z" />
              </marker>
            ))}
          </defs>
        ) : null}
        {graph.edges.map((edge) => {
          const key = projectGraphEdgeKey(edge)
          const active = activeEdges.includes(edge)
          const kind = projectGraphLineKind(edge, highlightReturns)
          const tone = projectGraphFlowLineKind(edge, highlightReturns)
          const arrow = tone === 'base' && active ? 'active' : tone
          const { path } = edges[key]
          return (
            <path
              key={key}
              id={`${markerId}-wire-${edge.from}-${edge.to}`}
              data-graph-edge={key}
              role={!graph.directed ? 'button' : undefined}
              tabIndex={!graph.directed ? 0 : undefined}
              aria-label={!graph.directed ? [edge.from, edge.to].map((id) => graph.nodes.find((node) => node.id === id).label).join(' 与 ') : undefined}
              data-graph-edge-kind={kind}
              data-flow-wire-role={kind === 'return' ? edge.flowRole : kind === 'reference' ? kind : undefined}
              className={`erp-dev-relations-line erp-dev-relations-line--${tone}`}
              data-active={active}
              data-muted={localSelection && !active}
              d={path}
              markerEnd={
                graph.directed ? `url(#${markerId}-${arrow})` : undefined
              }
            />
          )
        })}
        {graph.edges.map((edge) => {
          const key = projectGraphEdgeKey(edge)
          const { label, labelWidth, leader } = edges[key]
          return label && edge.label ? (
            <g
              key={key}
              className={`erp-dev-relations-line--${projectGraphFlowLineKind(edge, highlightReturns)}`}
              transform={`translate(${label[0]} ${label[1]})`}
            >
              {leader && (
                <line x1={leader[0] - label[0]} y1={leader[1] - label[1]} x2={leader[2] - label[0]} y2={leader[3] - label[1]} stroke="currentColor" />
              )}
              {labelWidth > 0 ? (
                <rect className="erp-dev-relations-line-label-bg" x={-labelWidth / 2} y={-11} width={labelWidth} height={22} rx={5} />
              ) : null}
              <text className="erp-dev-relations-line-label">{edge.label}</text>
            </g>
          ) : null
        })}
      </svg>
      {graph.nodes.map((node) => {
        const { id, label, description, role, shape, proposed, flowRole } = node
        const position = nodes[id]
        return (
          <button
            key={id}
            type="button"
            className="erp-dev-relations-plot__node"
            data-graph-node={id}
            data-neighbor={neighbors.has(id) && id !== selectedId}
            data-storage={shape === 'cylinder'}
            data-flow-node={flowRole || (shape === 'terminal' ? 'terminal' : undefined)}
            data-proposed={proposed || undefined}
            aria-label={label}
            aria-describedby={`${markerId}-${id}-description`}
            aria-pressed={id === selectedId}
            style={{
              left: `calc(${position.x * zoom}px + var(--plot-x))`,
              top: `calc(${position.y * zoom}px + var(--plot-y))`,
              width: position.width,
              height: position.height,
            }}
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch') {
                onInspect({ description, anchor: event.currentTarget })
              }
            }}
            onPointerLeave={() => onInspect(null)}
            onFocus={(event) =>
              onInspect({ description, anchor: event.currentTarget })
            }
            onBlur={() => onInspect(null)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onInspect(null)
            }}
            onClick={() => {
              onInspect(null)
              onSelect(id)
            }}
          >
            <span>{label}</span>
            {role ? <small>{role}</small> : null}
            <span id={`${markerId}-${id}-description`} hidden>
              {description}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function placeInspection(tooltip, viewport, anchor) {
  const area = viewport.getBoundingClientRect()
  const target = anchor.getBoundingClientRect()
  const { width, height } = tooltip.getBoundingClientRect()
  const gap = 6
  const middleX = (target.left + target.right - width) / 2
  const middleY = (target.top + target.bottom - height) / 2
  const candidates = [
    [middleX, target.bottom + gap],
    [middleX, target.top - height - gap],
    [target.right + gap, middleY],
    [target.left - width - gap, middleY],
    [area.left + gap, area.top + gap],
    [area.right - width - gap, area.top + gap],
    [area.left + gap, area.bottom - height - gap],
    [area.right - width - gap, area.bottom - height - gap],
  ]
  const nodes = [...viewport.querySelectorAll('[data-graph-node]')].map(
    (node) => node.getBoundingClientRect()
  )
  const positions = candidates.map(([x, y]) => [
    clamp(x, area.left + 2, area.right - width - 2),
    clamp(y, area.top + 2, area.bottom - height - 2),
  ])
  const [left, top] =
    positions.find(([x, y]) =>
      nodes.every(
        (node) =>
          x + width + 2 <= node.left ||
          x >= node.right + 2 ||
          y + height + 2 <= node.top ||
          y >= node.bottom + 2
      )
    ) ?? positions[4]
  const bounds = tooltip.offsetParent.getBoundingClientRect()
  tooltip.style.left = `${left - bounds.left}px`
  tooltip.style.top = `${top - bounds.top}px`
}

function RelationshipViewport({
  ViewControls,
  graph,
  exampleKey,
  selectedId,
  onSelect,
  highlightReturns,
  view,
  setView,
  fullscreen,
  onFullscreen,
  fullscreenButtonRef,
  inlineLegend,
  inSection,
  position,
}) {
  const viewport = useRef(null)
  const stage = useRef(null)
  const tooltip = useRef(null)
  const [size, setSize] = useState(null)
  const [inspection, setInspection] = useState(null)
  const [exportFailed, setExportFailed] = useState(false)
  const { panning, pointerHandlers } = useDiagramPan()
  const layoutWidth = size?.layoutWidth ?? 640
  const viewportWidth = size?.width ?? layoutWidth
  const defaultLayout = useMemo(
    () => layoutProjectGraph(graph, exampleKey, layoutWidth),
    [graph, exampleKey, layoutWidth]
  )
  const geometry = useMemo(
    () =>
      view.direction && view.direction !== defaultLayout.direction
        ? layoutProjectGraph(graph, exampleKey, layoutWidth, view.direction)
        : defaultLayout,
    [graph, exampleKey, layoutWidth, view.direction, defaultLayout]
  )
  const idealHeight =
    defaultLayout.height * Math.min(1, layoutWidth / defaultLayout.width) + 24
  const panelHeight = Math.round(
    clamp(
      idealHeight,
      inSection ? 170 : 260,
      layoutWidth < 510 ? 516 : inSection ? 390 : 420
    )
  )
  const inlineOverview = !fullscreen && !inSection
  const height = fullscreen
    ? '70dvh'
    : projectGraphPreviewHeight(panelHeight, size?.pageTop, size?.screenHeight, size?.insetHeight)
  const readViewport = useCallback(() => {
    const element = viewport.current
    if (!element || !stage.current) return
    const { clientWidth: width, clientHeight: height, offsetWidth } = element
    if (!width || !height) return
    const padding = window.getComputedStyle(stage.current)
    const insetWidth =
      Number.parseFloat(padding.paddingLeft) + Number.parseFloat(padding.paddingRight)
    const insetHeight =
      Number.parseFloat(padding.paddingTop) + Number.parseFloat(padding.paddingBottom)
    // Document coordinates keep the first-screen budget stable while scrolling.
    const pageTop = inlineOverview
      ? Math.ceil(element.getBoundingClientRect().top + window.scrollY)
      : undefined
    const screenHeight = inlineOverview ? window.innerHeight : undefined
    // 取景随图例宽度变化，节点与连线路由只在调宽结束时重新布局。
    const resizing = deferSplitMeasure(element, readViewport)
    setSize((previous) => {
      const layoutWidth = resizing && previous ? previous.layoutWidth : offsetWidth
      if (
        previous?.width === width &&
        previous.height === height &&
        previous.layoutWidth === layoutWidth &&
        previous.insetWidth === insetWidth &&
        previous.insetHeight === insetHeight &&
        previous.pageTop === pageTop &&
        previous.screenHeight === screenHeight
      ) return previous
      return { width, height, layoutWidth, insetWidth, insetHeight, pageTop, screenHeight }
    })
  }, [inlineOverview])
  useLayoutEffect(readViewport, [readViewport, height])
  useLayoutEffect(() => {
    const element = viewport.current
    const observer = new ResizeObserver(readViewport)
    observer.observe(element)
    if (inlineOverview) {
      const workspace = element.closest('.erp-dev-relations__workspace')
      const workbench = workspace?.closest('.erp-dev-resource-page')
      const surroundingLayout = [
        element.previousElementSibling,
        workspace,
        workbench,
      ]
      for (const target of surroundingLayout) {
        if (target) observer.observe(target)
      }
      window.addEventListener('resize', readViewport)
    }
    return () => {
      observer.disconnect()
      if (inlineOverview) window.removeEventListener('resize', readViewport)
    }
  }, [inlineOverview, readViewport])
  const availableWidth = viewportWidth - (size?.insetWidth ?? 0)
  const availableHeight =
    (size?.height ?? panelHeight) - (size?.insetHeight ?? 0)
  const fit = (viewportHeight) =>
    fitNativeDiagramZoom({
      width: geometry.width,
      height: geometry.height,
      viewportWidth: availableWidth,
      viewportHeight,
    })
  const scaleByMode = {
    'fit-all': fit(availableHeight),
    'fit-width': fit(),
    manual: view.scale,
    reset: 1,
  }
  const zoom = scaleByMode[view.mode]
  const overflows =
    geometry.width * zoom > availableWidth + 1 ||
    geometry.height * zoom > availableHeight + 1
  useLayoutEffect(() => {
    if (inspection && tooltip.current) {
      placeInspection(tooltip.current, viewport.current, inspection.anchor)
    }
  }, [inspection, viewportWidth, availableHeight, zoom])
  useLayoutEffect(() => {
    if (position && !fullscreen) {
      viewport.current.scrollTo(position.left, position.top)
    }
  }, [position, fullscreen])
  const changeView = (values) => {
    setInspection(null)
    setView({ direction: view.direction, ...values })
    viewport.current?.scrollTo(0, 0)
  }
  const exportGraph = () => {
    try {
      downloadDiagramCanvas(stage.current.firstElementChild, graph.name)
      setExportFailed(false)
    } catch {
      setExportFailed(true)
    }
  }
  const direction = geometry.direction === 'TB' ? '纵向' : '横向'
  return (
    <div
      className="erp-dev-relations-plot"
      data-graph-direction={geometry.direction}
    >
      <div className="erp-dev-relations-plot__toolbar">
        {inlineLegend || (
          <span className="erp-dev-relations__count">{direction}布局</span>
        )}
        <ViewControls
          label={graph.name}
          zoom={zoom}
          zoomMode={view.mode}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          nextLayoutDirection={geometry.direction === 'TB' ? 'LR' : 'TB'}
          onSwitchLayout={() =>
            changeView({
              direction: geometry.direction === 'TB' ? 'LR' : 'TB',
              mode: 'fit-all',
            })
          }
          onFit={(mode) => changeView({ mode })}
          onZoom={(scale) => changeView({ mode: 'manual', scale })}
          exportAction={{ onClick: exportGraph }}
          proportionalZoom
          onReset={() => changeView({ mode: 'reset' })}
          fullscreen={fullscreen}
          fullscreenButtonRef={fullscreenButtonRef}
          fullscreenLabel="全屏查看图表"
          exitFullscreenLabel="退出全屏"
          onFullscreen={onFullscreen}
        />
      </div>
      {exportFailed && <p role="alert">SVG 导出失败，请重试。</p>}
      <ConnectionSurface>
        {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 让有溢出的画布能通过键盘滚动。 */}
        <div
          ref={viewport}
          className="erp-dev-relations-plot__viewport"
          role="region"
          tabIndex={0}
          data-panning={panning}
          data-pannable={overflows}
          aria-label={`${graph.name}画布`}
          style={{ height }}
          {...pointerHandlers}
          onScroll={(event) => {
            if (inspection) setInspection(null)
            if (position && !fullscreen) {
              position.left = event.currentTarget.scrollLeft
              position.top = event.currentTarget.scrollTop
            }
          }}
        >
          <div ref={stage} className="erp-dev-relations-plot__stage erp-diagram-canvas">
            <RelationshipPlot
              graph={graph}
              geometry={geometry}
              zoom={zoom}
              highlightReturns={highlightReturns}
              selectedId={selectedId}
              onSelect={onSelect}
              onInspect={setInspection}
            />
          </div>
        </div>
        {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
      </ConnectionSurface>
      {inspection ? (
        <div
          ref={tooltip}
          className="erp-dev-relations-plot__hint"
          role="tooltip"
        >
          {inspection.description}
        </div>
      ) : null}
    </div>
  )
}

export default function DevRelationshipCanvas(props) {
  const {
    graph,
    selectedId,
    onSelect,
    visible,
    presentation,
    onHiddenFullscreen,
  } = props
  const [view, setView] = useState(() => presentation.view ?? INITIAL_VIEW)
  const [fullscreen, setFullscreen] = useState(false)
  const closeButton = useRef(null)
  const changeFullscreen = useCallback(
    (open) => {
      const next = { direction: presentation.view?.direction, mode: 'fit-all' }
      presentation.view = next
      presentation.position = { left: 0, top: 0 }
      setView(next)
      setFullscreen(open)
    },
    [presentation]
  )
  useLayoutEffect(() => {
    if (visible || !fullscreen) return
    changeFullscreen(false)
    onHiddenFullscreen?.()
  }, [visible, fullscreen, changeFullscreen, onHiddenFullscreen])
  useLayoutEffect(() => {
    if (!fullscreen || !visible) return undefined
    const closeOnEscape = (event) => {
      if (!event.defaultPrevented && event.key === 'Escape') changeFullscreen(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [fullscreen, visible, changeFullscreen])
  const selected = graph.nodes.find(({ id }) => id === selectedId)
  const changeView = (next) => {
    presentation.view = next
    setView(next)
  }
  return (
    <>
      <RelationshipViewport
        {...props}
        view={view}
        setView={changeView}
        position={presentation.position}
        onFullscreen={() => changeFullscreen(true)}
      />
      <AppModal
        title={graph.name}
        open={fullscreen && visible}
        onCancel={() => changeFullscreen(false)}
        focusTriggerAfterClose={visible}
        afterOpenChange={(open) => {
          if (open) closeButton.current?.focus({ preventScroll: true })
        }}
        width="calc(100vw - 24px)"
        centered
        footer={null}
        destroyOnHidden
        closable={false}
        className="erp-dev-relations-fullscreen"
      >
        <RelationshipViewport
          {...props}
          fullscreen
          view={view}
          setView={changeView}
          onSelect={(id) => onSelect(id, 'fullscreen')}
          fullscreenButtonRef={closeButton}
          onFullscreen={() => changeFullscreen(false)}
        />
        <p className="erp-dev-relations-fullscreen__description">
          {selected ? (
            <>
              <strong>{selected.label}</strong> {selected.description}
            </>
          ) : (
            '选择图中节点查看职责与直接关系。'
          )}
        </p>
      </AppModal>
    </>
  )
}
