import React, { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import useDiagramFullscreen from '@/common/components/diagram/useDiagramFullscreen.js'
import { DEFAULT_DIAGRAM_ZOOM_MODE, fitNativeDiagramZoom, MERMAID_ZOOM, normalizeMermaidZoom, preferredDiagramDirection, stepDiagramZoom } from '@/common/components/diagram/mermaidViewport.mjs'
import { downloadDiagramCanvas } from '@/common/components/diagram/downloadDiagramCanvas.js'
import { ConnectionSurface } from '@/common/components/diagram/DiagramConnections.jsx'
import useDiagramPan from '@/common/components/diagram/useDiagramPan.js'

const initialView = { mode: DEFAULT_DIAGRAM_ZOOM_MODE, zoom: 1 }

export function WorkbenchDiagramCanvas({ ViewControls, title, heading, formulaSlot, legendItems, layout, layoutSizes, directionBreakpoint = 0, fixedLayoutReason, download = downloadDiagramCanvas, exportTriggerRef, back, initialViewport, viewportRef, onMeasured, onZoomChange, selectedEdgeKey, children }) {
  const surface = useRef(null)
  const viewport = useRef(null)
  const sheet = useRef(null)
  const legendRef = useRef(null)
  const fullscreenButton = useRef(null)
  const inlineViewport = useRef(null)
  const pendingPosition = useRef(initialViewport)
  const [view, setView] = useState(() => initialViewport?.view ?? initialView)
  const [direction, setDirection] = useState(initialViewport?.direction)
  const [exportFailed, setExportFailed] = useState(false)
  const [size, setSize] = useState(null)
  const { panning, resetPan, pointerHandlers } = useDiagramPan()
  const fullscreenControl = useDiagramFullscreen(surface, {
    button: fullscreenButton,
    beforeEnter() {
      resetPan()
      inlineViewport.current = readViewport()
    },
    onRejected() { inlineViewport.current = null },
    onChange(expanded) {
      resetPan()
      if (expanded) setView(initialView)
      else if (inlineViewport.current) {
        const previous = inlineViewport.current
        pendingPosition.current = previous
        inlineViewport.current = null
        setDirection(previous.direction)
        setView(previous.view)
      }
    },
  })
  const fullscreen = fullscreenControl.active

  useLayoutEffect(() => {
    onMeasured?.(Boolean(size?.width && size?.height))
  }, [onMeasured, size])

  useLayoutEffect(() => {
    const area = viewport.current
    const drawing = sheet.current
    if (!area || !drawing) return undefined
    const measure = () => {
      const style = getComputedStyle(area)
      const natural = getComputedStyle(drawing)
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      const next = {
        width: parseFloat(natural.width),
        height: parseFloat(natural.height),
        viewportWidth: area.clientWidth - padding,
        // 分栏给图纸预留布局断点和画布边距，避免图例把横向职责图挤成纵向。
        inset: padding + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth),
        viewportHeight: style.getPropertyValue('--erp-figure-fit-height').trim() === 'none'
          ? Infinity
          : area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
      }
      if (!next.width || !next.height) return
      setSize((previous) => previous && Object.keys(next).every((key) => previous[key] === next[key]) ? previous : next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(drawing)
    measure()
    return () => observer.disconnect()
  }, [children, fullscreen])

  useLayoutEffect(() => {
    const position = pendingPosition.current
    if (!size || !position) return
    pendingPosition.current = null
    viewport.current.scrollTo(position.left, position.top)
  }, [size, fullscreen, view])

  const zoom = size && view.mode === DEFAULT_DIAGRAM_ZOOM_MODE ? fitNativeDiagramZoom(size)
    : size && view.mode === 'fit-width' ? fitNativeDiagramZoom({ ...size, viewportHeight: Infinity })
      : view.zoom
  const measured = Boolean(size)
  useLayoutEffect(() => {
    if (measured) onZoomChange?.(zoom, view.mode)
  }, [measured, onZoomChange, zoom, view.mode])

  useLayoutEffect(() => {
    if (!onZoomChange) return undefined
    const area = viewport.current
    const wheel = (event) => {
      if ((!event.ctrlKey && !event.metaKey) || !event.deltaY) return
      event.preventDefault()
      if (view.mode === DEFAULT_DIAGRAM_ZOOM_MODE) return
      resetPan()
      setView({ mode: 'manual', zoom: normalizeMermaidZoom(stepDiagramZoom(zoom, event.deltaY < 0 ? 1 : -1, MERMAID_ZOOM)) })
    }
    area.addEventListener('wheel', wheel, { passive: false })
    return () => area.removeEventListener('wheel', wheel)
  }, [resetPan, onZoomChange, zoom, view.mode])

  const automaticDirection = size && layoutSizes && Number.isFinite(size.viewportHeight)
    ? preferredDiagramDirection({
        LR: fitNativeDiagramZoom({ ...size, width: layoutSizes.LR.width, height: layoutSizes.LR.height }),
        TB: fitNativeDiagramZoom({ ...size, width: layoutSizes.TB.width, height: layoutSizes.TB.height }),
      }, { width: size.viewportWidth, height: size.viewportHeight })
    : size && size.width < directionBreakpoint ? 'TB' : 'LR'
  const currentDirection = direction || automaticDirection
  const nextDirection = currentDirection === 'LR' ? 'TB' : 'LR'
  const readViewport = () => inlineViewport.current ?? { direction, view, left: viewport.current.scrollLeft, top: viewport.current.scrollTop }
  const changeView = (mode, scale = 1) => {
    resetPan()
    setView({ mode, zoom: normalizeMermaidZoom(scale) })
    if (mode !== 'manual') viewport.current.scrollTo(0, 0)
  }
  const switchLayout = () => {
    setDirection(nextDirection)
    changeView(DEFAULT_DIAGRAM_ZOOM_MODE)
  }
  const exportDrawing = () => {
    try {
      download(sheet.current, title, legendRef.current)
      setExportFailed(false)
    } catch {
      setExportFailed(true)
    }
  }
  const zoomTo = (scale) => changeView('manual', scale)
  useImperativeHandle(viewportRef, () => ({ readViewport }))

  const tools = (
    <ViewControls
      label={title}
      heading={heading}
      zoom={zoom}
      zoomMode={view.mode}
      readingViewport={viewport}
      drawing={children}
      minZoom={MERMAID_ZOOM.min}
      maxZoom={MERMAID_ZOOM.max}
      onFit={changeView}
      nextLayoutDirection={nextDirection}
      fixedLayoutReason={fixedLayoutReason}
      onSwitchLayout={switchLayout}
      exportAction={{ onClick: exportDrawing, disabled: !size, buttonRef: exportTriggerRef, opensDialog: Boolean(exportTriggerRef) }}
      onZoom={zoomTo}
      onReset={() => changeView('reset')}
      fullscreenControl={fullscreenControl}
      fullscreenButtonRef={fullscreenButton}
    />
  )

  const toolbar = back ? <div className="erp-dev-visualization__figure-toolbar">{back}{tools}</div> : tools
  return (
    <div
      ref={surface}
      className="erp-dev-visualization__figure"
      data-layout={layout}
      data-direction={direction}
      style={directionBreakpoint ? { '--erp-figure-breakpoint': `${directionBreakpoint}px` } : undefined}
    >
      {formulaSlot ? (
        <div className="erp-dev-visualization__formula">
          {toolbar}
          {formulaSlot}
        </div>
      ) : toolbar}
      {exportFailed && <p role="alert">SVG 导出失败，请重试。</p>}
      <ConnectionSurface
        selectedEdgeKey={selectedEdgeKey}
        legendItems={legendItems}
        legendRef={legendRef}
        minPlotWidth={directionBreakpoint + (size?.inset ?? 0)}
      >
        {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 画布可聚焦，便于使用键盘滚动。 */}
        <div
          ref={viewport}
          className="erp-dev-visualization__figure-viewport erp-diagram-canvas"
          role="region"
          aria-label={`${title}画布`}
          tabIndex={0}
          data-panning={panning}
          {...pointerHandlers}
        >
          <div
            className="erp-dev-visualization__figure-stage"
            style={size ? {
              '--erp-figure-width': `${size.width * zoom}px`,
              '--erp-figure-height': `${size.height * zoom}px`,
              '--erp-figure-zoom': zoom,
            } : undefined}
          >
            <div ref={sheet} className="erp-dev-visualization__figure-sheet">
              {typeof children === 'function' ? children(currentDirection) : children}
            </div>
          </div>
        </div>
        {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
      </ConnectionSurface>
    </div>
  )
}
