import React, { useLayoutEffect, useRef, useState } from 'react'
import { ConnectionSurface } from '@/common/components/diagram/DiagramConnections.jsx'
import useDiagramReadingZoom from '@/common/components/diagram/useDiagramReadingZoom.js'
import useDiagramPan from '@/common/components/diagram/useDiagramPan.js'
import { DEFAULT_DIAGRAM_ZOOM_MODE, MERMAID_ZOOM, fitNativeDiagramZoom, stepDiagramZoom } from '@/common/components/diagram/mermaidViewport.mjs'
import { downloadDiagramCanvas } from '@/common/components/diagram/downloadDiagramCanvas.js'

const initial = { mode: DEFAULT_DIAGRAM_ZOOM_MODE, scale: 1 }

export default function BusinessScenarioMapCanvas({ ViewControls, heading, handoffButton, children, selection, selectionScope, onSelectedEdgeChange }) {
  const frame = useRef(null)
  const area = useRef(null)
  const sheet = useRef(null)
  const toggle = useRef(null)
  const [vertical, setVertical] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState(initial)
  const [size, setSize] = useState(null)
  const { pointerHandlers, resetPan, panning } = useDiagramPan()

  useLayoutEffect(() => {
    const viewport = area.current
    const drawing = sheet.current.firstElementChild
    const measure = () => {
      const next = {
        width: drawing.offsetWidth,
        height: drawing.offsetHeight,
        viewportWidth: viewport.clientWidth,
        viewportHeight: parseFloat(getComputedStyle(viewport).maxHeight),
      }
      setSize((prev) => prev && Object.keys(next).every((key) => Object.is(prev[key], next[key])) ? prev : next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    observer.observe(drawing)
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [vertical, fullscreen])

  const requested = size?.width && size.viewportWidth && view.mode.startsWith('fit')
    ? fitNativeDiagramZoom({ ...size, viewportHeight: view.mode === 'fit-width' ? Infinity : size.viewportHeight })
    : view.scale
  const zoom = useDiagramReadingZoom(view.mode, requested, sheet, children, fullscreen)
  const change = (mode, scale = 1) => {
    resetPan()
    setView({ mode, scale })
    area.current.scrollTo(0, 0)
  }
  useLayoutEffect(() => {
    const onChange = () => {
      if (!fullscreen && document.fullscreenElement !== frame.current) return
      setFullscreen(document.fullscreenElement === frame.current)
      setView(initial)
      toggle.current.focus({ preventScroll: true })
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [fullscreen])
  useLayoutEffect(() => {
    const viewport = area.current
    const wheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      if (view.mode === DEFAULT_DIAGRAM_ZOOM_MODE) return
      setView({ mode: 'manual', scale: stepDiagramZoom(zoom, event.deltaY < 0 ? 1 : -1, MERMAID_ZOOM) })
    }
    viewport.addEventListener('wheel', wheel, { passive: false })
    return () => viewport.removeEventListener('wheel', wheel)
  }, [zoom, view.mode])

  const switchFullscreen = async () => {
    setError('')
    try {
      if (fullscreen) await document.exitFullscreen()
      else await frame.current.requestFullscreen()
    } catch {
      setError('当前浏览器无法切换全屏。')
    }
  }
  const download = () => {
    setError('')
    try {
      downloadDiagramCanvas(sheet.current.firstElementChild, heading.title)
    } catch {
      setError('业务链阶段路线导出失败，请重试。')
    }
  }
  return (
    <section ref={frame} className="erp-scene__drawing">
      <div className="erp-scene__heading">
        <ViewControls
          heading={heading}
          label={heading.title}
          zoom={zoom}
          zoomMode={view.mode}
          readingCanvas={sheet}
          readingViewport={area}
          drawing={children}
          minZoom={MERMAID_ZOOM.min}
          maxZoom={MERMAID_ZOOM.max}
          nextLayoutDirection={vertical ? 'LR' : 'TB'}
          onSwitchLayout={() => { setVertical(!vertical); change(DEFAULT_DIAGRAM_ZOOM_MODE) }}
          onZoom={(scale) => change('manual', scale)}
          onFit={change}
          onReset={() => change('reset')}
          exportAction={{ onClick: download }}
          fullscreen={fullscreen}
          fullscreenButtonRef={toggle}
          onFullscreen={switchFullscreen}
        />
        {handoffButton}
      </div>
      {error && <p role="alert">{error}</p>}
      <ConnectionSurface selectionScope={selectionScope} onSelectedEdgeChange={onSelectedEdgeChange}>
        <div ref={area} className="erp-scene__canvas erp-diagram-canvas" role="group" tabIndex={-1} aria-label="业务链主线和条件分支" data-panning={panning} {...pointerHandlers}>
          <div ref={sheet} className="erp-scene__sheet" style={size ? { width: size.width * zoom, height: size.height * zoom } : undefined}>
            {children(vertical, zoom)}
          </div>
        </div>
      </ConnectionSurface>
      {fullscreen && <p>{selection.title} · {selection.branch?.outcome || selection.hint}</p>}
    </section>
  )
}
