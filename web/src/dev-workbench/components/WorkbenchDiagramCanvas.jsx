import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { DEFAULT_DIAGRAM_ZOOM_MODE, DIAGRAM_READING_MODE, fitNativeDiagramZoom, MERMAID_ZOOM, normalizeMermaidZoom, preferredDiagramDirection } from '@/common/components/diagram/mermaidViewport.mjs'
import { downloadDiagramCanvas } from '@/common/components/diagram/downloadDiagramCanvas.js'
import { ConnectionSurface } from '@/common/components/diagram/DiagramConnections.jsx'
import useDiagramReadingZoom from '@/common/components/diagram/useDiagramReadingZoom.js'
import useDiagramPan from '@/common/components/diagram/useDiagramPan.js'

const initialView = { mode: DEFAULT_DIAGRAM_ZOOM_MODE, zoom: 1 }

export function WorkbenchDiagramCanvas({ ViewControls, title, heading, formulaSlot, legendItems, layout, layoutSizes, directionBreakpoint = 0, fixedLayoutReason, download = downloadDiagramCanvas, exportTriggerRef, back, initialViewport, viewportRef, onMeasured, selectedEdgeKey, children }) {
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
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const { panning, resetPan, pointerHandlers } = useDiagramPan()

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
  }, [children])

  useLayoutEffect(() => {
    const position = pendingPosition.current
    if (!size || !position) return
    pendingPosition.current = null
    viewport.current.scrollTo(position.left, position.top)
  }, [size, fullscreen, view])

  useEffect(() => {
    const handleFullscreen = () => {
      const expanded = Boolean(document.fullscreenElement && document.fullscreenElement === surface.current)
      const previous = inlineViewport.current
      if (!expanded && !previous) return
      setFullscreen(expanded)
      if (expanded) setView(initialView)
      else {
        pendingPosition.current = previous
        inlineViewport.current = null
        setDirection(previous.direction)
        setView(previous.view)
      }
      requestAnimationFrame(() => {
        if (document.activeElement === document.body || surface.current?.contains(document.activeElement)) {
          fullscreenButton.current?.focus({ preventScroll: true })
        }
      })
    }
    document.addEventListener('fullscreenchange', handleFullscreen)
    return () => document.removeEventListener('fullscreenchange', handleFullscreen)
  }, [])

  const requested = size && (view.mode === DIAGRAM_READING_MODE || view.mode === DEFAULT_DIAGRAM_ZOOM_MODE) ? fitNativeDiagramZoom(size)
    : size && view.mode === 'fit-width' ? fitNativeDiagramZoom({ ...size, viewportHeight: Infinity })
      : view.zoom
  const zoom = useDiagramReadingZoom(view.mode, requested, sheet, children, fullscreen)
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
  const toggleFullscreen = async () => {
    setFullscreenError(false)
    resetPan()
    try {
      if (fullscreen) await document.exitFullscreen()
      else {
        inlineViewport.current = readViewport()
        await surface.current.requestFullscreen()
      }
    } catch {
      if (!fullscreen) inlineViewport.current = null
      setFullscreenError(true)
    }
  }

  useImperativeHandle(viewportRef, () => ({ readViewport }))

  const tools = (
    <ViewControls
      label={title}
      heading={heading}
      zoom={zoom}
      zoomMode={view.mode}
      readingCanvas={sheet}
      readingViewport={viewport}
      drawing={children}
      minZoom={MERMAID_ZOOM.min}
      maxZoom={MERMAID_ZOOM.max}
      onFit={changeView}
      nextLayoutDirection={nextDirection}
      fixedLayoutReason={fixedLayoutReason}
      onSwitchLayout={switchLayout}
      exportAction={{ onClick: exportDrawing, disabled: !size, buttonRef: exportTriggerRef, opensDialog: Boolean(exportTriggerRef) }}
      onZoom={(scale) => changeView('manual', scale)}
      onReset={() => changeView('reset')}
      fullscreen={fullscreen}
      fullscreenButtonRef={fullscreenButton}
      onFullscreen={toggleFullscreen}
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
      {fullscreenError && <p role="alert">当前浏览器无法切换全屏。</p>}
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
