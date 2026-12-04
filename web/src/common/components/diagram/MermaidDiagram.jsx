import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import DiagramViewControls from './DiagramViewControls.jsx'
import useDiagramPan from './useDiagramPan.js'
import { canRestoreOverlayFocus, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'
import { isolateOverlaySiblings, lockOverlayScroll } from '../overlay/ScopedOverlayDialog.jsx'
import {
  MERMAID_ZOOM,
  normalizeMermaidZoom,
  getMermaidDirection,
  toggleMermaidDirection,
  withMermaidDirection,
  fitMermaidZoom,
} from './mermaidViewport.mjs'
import './mermaid.css'
import { bindMermaidNodeActions } from './mermaidNodeActions.mjs'
import { getMermaidTheme } from './mermaidTheme.mjs'
import { prepareMermaidSource } from './mermaidSemantics.mjs'
import { downloadMermaidSvg, parseMermaidSvg } from './mermaidSvg.mjs'

let mermaidRenderSequence = 0
let mermaidRenderQueue = Promise.resolve()
const INSPECTION_LEAVE_DELAY = 160
const hasDescription = ({ description }) => Boolean(description?.trim())

function enqueueMermaidRender(render) {
  const queuedRender = mermaidRenderQueue.then(render, render)
  mermaidRenderQueue = queuedRender.then(
    () => undefined,
    () => undefined
  )
  return queuedRender
}

function getCurrentERPAppearance() {
  const root = typeof document === 'undefined' ? undefined : document.documentElement
  return { mode: root?.dataset.erpTheme === 'dark' ? 'dark' : 'light', accent: root?.dataset.erpAccent }
}

function useCurrentERPAppearance() {
  const [appearance, setAppearance] = useState(getCurrentERPAppearance)

  useEffect(() => {
    if (
      typeof document === 'undefined' ||
      typeof MutationObserver === 'undefined'
    ) {
      return undefined
    }

    const root = document.documentElement
    const syncTheme = () => {
      const next = getCurrentERPAppearance()
      setAppearance((previous) => previous.mode === next.mode && previous.accent === next.accent ? previous : next)
    }
    const observer = new MutationObserver(syncTheme)
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-erp-theme', 'data-erp-accent'],
    })
    syncTheme()
    return () => observer.disconnect()
  }, [])

  return appearance
}

/* eslint-disable react/no-danger */
export function MermaidDiagram({
  chart,
  label = 'Mermaid 图表',
  showSourceOnError = true,
  themeMode,
  flowchartHtmlLabels = true,
  printSize = false,
  nativeSize = false,
  startAtNativeSize = false,
  preserveReadingZoom = false,
  interactiveNodes,
  interactiveEdges,
  inspectSequenceMessages = false,
  selectedNodeId,
  onNodeSelect,
  onNodeInspect,
  onStatusChange,
}) {
  const [inspection, setInspection] = useState(null)
  const overlay = useOverlayScope()
  const overlayRef = useRef(overlay)
  overlayRef.current = overlay
  const fullscreenVisible = overlay?.visible !== false
  const inspectionContent = useRef(null)
  const appearance = useCurrentERPAppearance()
  const fixedTheme = themeMode === 'light' || themeMode === 'dark'
  const theme = fixedTheme ? themeMode : appearance.mode
  const accent = fixedTheme ? null : appearance.accent
  const useFlowchartHtmlLabels = flowchartHtmlLabels !== false
  const initialZoomMode = printSize || startAtNativeSize ? 'manual' : 'fit-all'
  const displayLabel = String(label || '').trim() || '图表'
  const diagramId = useMemo(() => {
    mermaidRenderSequence += 1
    return `erp-markdown-mermaid-${mermaidRenderSequence}`
  }, [])
  const [zoom, setZoom] = useState(MERMAID_ZOOM.defaultValue)
  const [zoomMode, setZoomMode] = useState(initialZoomMode)
  const [fullscreenOpen, setFullscreenOpen] = useState(false)
  const [fullscreenPlaceholder, setFullscreenPlaceholder] = useState(null)
  const [inlineViewportHeight, setInlineViewportHeight] = useState()
  const [direction, setDirection] = useState('')
  const activeDirection = direction || getMermaidDirection(chart)
  const nextDirection = toggleMermaidDirection(activeDirection)
  const renderedChart = withMermaidDirection(chart, direction)
  const diagramRef = useRef(null)
  const { panning, resetPan, pointerHandlers } = useDiagramPan()

  const fullscreenOpenRef = useRef(null)
  const fullscreenExitRef = useRef(null)
  const fullscreenReturnFocusRef = useRef(null)
  const viewportRef = useRef(null)
  const canvasRef = useRef(null)
  const [renderState, setRenderState] = useState({
    status: 'loading',
    svg: '',
    error: '',
  })
  const [exportFailed, setExportFailed] = useState(false)
  const canExport = renderState.status === 'rendered' &&
    renderState.chart === chart && renderState.source === renderedChart &&
    renderState.theme === theme && renderState.htmlLabels === useFlowchartHtmlLabels
  const hasInspection = !printSize && (!onNodeInspect || fullscreenOpen) && (
    inspectSequenceMessages ||
    (typeof onNodeSelect === 'function' && interactiveNodes?.length > 0 &&
      (interactiveNodes.some(hasDescription) || interactiveEdges?.some(hasDescription)))
  )
  const isCurrentDescription = ({ id, key, label, description }) => (
    id === inspection.item.id && key === inspection.item.key &&
    label === inspection.item.label && description === inspection.item.description
  )
  const activeInspection = hasInspection && fullscreenVisible && canExport &&
    inspection?.renderState === renderState &&
    (inspectSequenceMessages || interactiveNodes?.some(isCurrentDescription) || interactiveEdges?.some(isCurrentDescription))
    ? inspection
    : null
  const activeInspectionRef = useRef(null)
  activeInspectionRef.current = activeInspection
  const inspectedItem = activeInspection?.item
  const inspect = useCallback((item, trigger, input) => {
    if (onNodeInspect && !fullscreenOpen) {
      onNodeInspect(item?.id || null, trigger)
      return
    }
    setInspection((current) => hasInspection && item && hasDescription(item) ? {
      item,
      trigger,
      renderState,
      input: input === 'hover' && current?.input === 'focus' && current.item.id === item.id ? 'focus' : input,
    } : null)
  }, [fullscreenOpen, hasInspection, onNodeInspect, renderState])
  const dismissInspection = useCallback(() => {
    const { current } = activeInspectionRef
    if (!current) return false
    const { trigger } = current
    if (inspectionContent.current?.contains(trigger.ownerDocument.activeElement)) {
      trigger.focus({ preventScroll: true })
    }
    setInspection(null)
    return true
  }, [])
  useEffect(() => {
    if (inspection && !activeInspection) {
      setInspection((current) => current === inspection ? null : current)
    }
  }, [activeInspection, inspection])
  useLayoutEffect(() => {
    if (inspectionContent.current) inspectionContent.current.scrollTop = 0
  }, [inspectedItem?.id, inspectedItem?.description])
  useEffect(() => {
    if (!activeInspection) return undefined
    const { trigger, input } = activeInspection
    const owner = trigger.ownerDocument
    const contains = (element, target) => target instanceof owner.defaultView.Node && element?.contains(target)
    const inside = (target) => contains(trigger, target) || contains(inspectionContent.current, target)
    const dismiss = () => setInspection((current) => current === activeInspection ? null : current)
    const isReading = () => trigger.matches(':hover') || inspectionContent.current?.matches(':hover') ||
      contains(inspectionContent.current, owner.activeElement) ||
      (input === 'focus' && contains(trigger, owner.activeElement))
    let closeTimer
    const closeAfterGap = () => {
      window.clearTimeout(closeTimer)
      // Allow the pointer to reach the inspection text from the mark.
      closeTimer = window.setTimeout(() => { if (!isReading()) dismiss() }, INSPECTION_LEAVE_DELAY)
    }
    const exit = (event) => {
      if (inside(event.target) && !inside(event.relatedTarget)) closeAfterGap()
    }
    const pointerOut = (event) => {
      if (input !== 'touch' && event.pointerType !== 'touch') exit(event)
    }
    const outsidePress = (event) => { if (!inside(event.target)) dismiss() }
    const escape = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        dismissInspection()
      }
    }
    owner.addEventListener('pointerout', pointerOut, true)
    owner.addEventListener('focusout', exit, true)
    owner.addEventListener('pointerdown', outsidePress, true)
    owner.addEventListener('keydown', escape)
    if (input !== 'touch' && !isReading()) closeAfterGap()
    return () => {
      window.clearTimeout(closeTimer)
      owner.removeEventListener('pointerout', pointerOut, true)
      owner.removeEventListener('focusout', exit, true)
      owner.removeEventListener('pointerdown', outsidePress, true)
      owner.removeEventListener('keydown', escape)
    }
  }, [activeInspection, dismissInspection])

  const restoreFullscreenFocus = useCallback((returnFocusElement) => {
    window.setTimeout(() => {
      if (!canRestoreOverlayFocus(overlayRef.current)) return
      const focusTarget = fullscreenOpenRef.current || returnFocusElement
      if (focusTarget?.isConnected && typeof focusTarget.focus === 'function') {
        focusTarget.focus({ preventScroll: true })
      }
    }, 0)
  }, [])

  const zoomPercent = Math.round(zoom * 100)
  const setNextZoom = useCallback((nextZoom, { mode = 'manual' } = {}) => {
    setInspection(null)
    setZoomMode(mode)
    setZoom(normalizeMermaidZoom(nextZoom))
  }, [])
  const closeFullscreen = useCallback(() => {
    setInspection(null)
    setZoomMode('fit-all')
    setFullscreenOpen(false)
  }, [])

  const fitToView = useCallback(
    (mode = 'fit-all', resetViewport = true) => {
      const viewport = viewportRef.current
      const canvas = canvasRef.current
      if (!viewport || !canvas) return false
      const canvasStyle = window.getComputedStyle(canvas)
      const padding =
        (Number.parseFloat(canvasStyle.paddingTop) || 0) +
        (Number.parseFloat(canvasStyle.paddingBottom) || 0)
      const viewportStyle = window.getComputedStyle(viewport)
      const heightLimit = Number.parseFloat(viewportStyle.maxHeight)
      // 自适应高度取上限，避免图形缩小后继续把自身高度当成新的缩放上限。
      // 固定高度和 flex 画布取实际剩余空间，计入工具栏换行。
      const constrainedHeight =
        fullscreenOpen ||
        inlineViewportHeight ||
        Number.parseFloat(viewportStyle.flexGrow) > 0
      const height =
        constrainedHeight || !Number.isFinite(heightLimit)
          ? viewport.clientHeight
          : heightLimit
      if (
        viewport.clientWidth <= 0 ||
        viewport.clientHeight <= 0 ||
        height <= padding
      ) {
        return false
      }
      const fittedZoom = fitMermaidZoom({
        width: renderState.intrinsicWidth,
        height: renderState.intrinsicHeight,
        viewportWidth: viewport.clientWidth,
        viewportHeight:
          mode === 'fit-width' ? renderState.intrinsicHeight : height - padding,
        nativeSize,
      })
      if (!resetViewport && fittedZoom === zoom) return true
      setNextZoom(fittedZoom, { mode })
      viewport.scrollTo(0, 0)
      return true
    },
    [
      fullscreenOpen,
      inlineViewportHeight,
      nativeSize,
      renderState.intrinsicWidth,
      renderState.intrinsicHeight,
      setNextZoom,
      zoom,
    ]
  )

  useLayoutEffect(() => {
    if (
      renderState.status !== 'rendered' ||
      renderState.source !== renderedChart ||
      (zoomMode === 'manual' || zoomMode === 'reset')
    ) {
      return undefined
    }
    const viewport = viewportRef.current
    if (!viewport) return undefined
    let frame
    const fit = () => fitToView(zoomMode, !preserveReadingZoom)
    const scheduleFit = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(fit)
    }
    fit()
    const observer = new ResizeObserver(scheduleFit)
    observer.observe(viewport)
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(frame)
    }
  }, [
    renderState.status,
    renderState.svg,
    renderState.source,
    renderedChart,
    fullscreenOpen,
    zoomMode,
    fitToView,
    preserveReadingZoom,
  ])

  useEffect(() => {
    setZoom(MERMAID_ZOOM.defaultValue)
    setFullscreenOpen(false)
    setInlineViewportHeight(undefined)
    setDirection('')
    setZoomMode(initialZoomMode)
    resetPan()
  }, [chart, initialZoomMode, resetPan])

  useLayoutEffect(() => {
    if (!fullscreenOpen || !fullscreenVisible) return undefined

    const root = diagramRef.current
    // 顶层显示保留 DOM 和主题继承，同时越过父级的裁剪与层叠上下文。
    root.showPopover()
    return () => {
      if (root.matches(':popover-open')) root.hidePopover()
    }
  }, [fullscreenOpen, fullscreenVisible])

  useEffect(() => {
    if (!fullscreenOpen || !fullscreenVisible || typeof document === 'undefined') {
      return undefined
    }

    const root = diagramRef.current
    const boundary = overlay?.enabled ? overlay.containerRef.current : document.body
    const releases = [lockOverlayScroll(boundary)]
    if (overlay?.enabled) releases.push(isolateOverlaySiblings(root, boundary))
    const returnFocusElement = fullscreenReturnFocusRef.current
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && (!overlay?.enabled || root.contains(event.target))) {
        event.preventDefault()
        event.stopPropagation()
        if (!dismissInspection()) closeFullscreen()
      }
    }
    document.addEventListener('keydown', closeOnEscape, true)
    const focusTimer = window.setTimeout(
      () => { if (canRestoreOverlayFocus(overlayRef.current)) fullscreenExitRef.current?.focus({ preventScroll: true }) },
      0
    )

    return () => {
      window.clearTimeout(focusTimer)
      releases.toReversed().forEach((release) => release())
      document.removeEventListener('keydown', closeOnEscape, true)
      restoreFullscreenFocus(returnFocusElement)
    }
  }, [fullscreenOpen, fullscreenVisible, overlay, restoreFullscreenFocus, closeFullscreen, dismissInspection])

  useEffect(() => {
    const source = String(renderedChart || '').trim()
    let cancelled = false
    setExportFailed(false)

    if (!source) {
      setRenderState({ status: 'empty', svg: '', error: '' })
      return undefined
    }

    async function renderMermaid() {
      // Keep the current diagram mounted while changing its presentation.
      // A different chart must not display the previous chart's content.
      setRenderState((previous) => ({
        ...(previous.chart === chart ? previous : { svg: '' }),
        status: 'loading',
        error: '',
      }))
      try {
        const mermaidModule = await import('mermaid')
        const mermaid = mermaidModule.default || mermaidModule
        if (source.includes('fa:fa-erp-') && useFlowchartHtmlLabels) {
          const { mermaidIconPack } = await import('./mermaidIcons.jsx')
          mermaid.registerIconPacks([{ name: 'fa', icons: mermaidIconPack }])
        }
        const renderTheme = getMermaidTheme({ mode: theme })
        const { svg } = await enqueueMermaidRender(async () => {
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            htmlLabels: useFlowchartHtmlLabels,
            flowchart: {
              htmlLabels: useFlowchartHtmlLabels,
              curve: 'basis',
            },
            ...renderTheme,
          })
          const renderId = `${diagramId}-${theme}-${useFlowchartHtmlLabels ? 'html' : 'svg'}-${Date.now()}`
          return mermaid.render(renderId, prepareMermaidSource(source, { mode: theme, htmlLabels: useFlowchartHtmlLabels }))
        })
        if (!cancelled) {
          const svgElement = parseMermaidSvg(svg)
          const viewBox = svgElement
            ?.getAttribute('viewBox')
            ?.trim()
            .split(/\s+/u)
          const intrinsicWidth = Number(viewBox?.[2])
          const intrinsicHeight = Number(viewBox?.[3])
          setRenderState({
            status: 'rendered',
            theme,
            htmlLabels: useFlowchartHtmlLabels,
            chart,
            source: renderedChart,
            svg,
            intrinsicWidth,
            intrinsicHeight,
            error: '',
          })
        }
      } catch (_error) {
        if (!cancelled) {
          setRenderState({
            status: 'error',
            svg: '',
            error: '请刷新页面后重试。',
          })
        }
      }
    }

    renderMermaid()
    return () => {
      cancelled = true
    }
  }, [chart, renderedChart, diagramId, theme, useFlowchartHtmlLabels])

  useEffect(() => {
    if (renderState.chart !== chart || (!interactiveNodes?.length && !inspectSequenceMessages)) {
      return undefined
    }
    return bindMermaidNodeActions(
      canvasRef.current,
      interactiveNodes,
      onNodeSelect ? (id) => {
        onNodeSelect?.(id)
        if (fullscreenOpen) closeFullscreen()
        else if (!preserveReadingZoom) setZoomMode('fit-all')
      } : undefined,
      selectedNodeId,
      { edges: interactiveEdges, inspectSequenceMessages, onInspect: inspect }
    )
  }, [
    chart,
    renderState.chart,
    renderState.svg,
    interactiveNodes,
    interactiveEdges,
    inspectSequenceMessages,
    inspect,
    selectedNodeId,
    onNodeSelect,
    preserveReadingZoom,
    fullscreenOpen,
    closeFullscreen,
  ])

  useEffect(() => { onStatusChange?.(renderState.status) }, [onStatusChange, renderState.status])

  if (renderState.status === 'empty') {
    return null
  }

  const exportSvg = () => {
    if (!canExport || (!fixedTheme && getCurrentERPAppearance().mode !== theme)) return
    try {
      // Use the renderer's SVG before the viewer binds selection and inspection.
      downloadMermaidSvg(renderState.svg, displayLabel, theme)
      setExportFailed(false)
    } catch {
      setExportFailed(true)
    }
  }

  const switchLayout = () => {
    if (!fullscreenOpen) {
      setInlineViewportHeight(viewportRef.current?.clientHeight)
    }
    setZoomMode('fit-all')
    setDirection((previous) =>
      toggleMermaidDirection(previous || getMermaidDirection(chart))
    )
  }

  const openFullscreen = () => {
    fullscreenReturnFocusRef.current =
      typeof document === 'undefined' ? null : document.activeElement
    setZoomMode('fit-all')
    onNodeInspect?.(null)
    setInspection(null)
    const root = diagramRef.current
    setFullscreenPlaceholder({
      height: root.getBoundingClientRect().height,
      margin: window.getComputedStyle(root).margin,
    })
    setInlineViewportHeight(viewportRef.current?.clientHeight)
    setFullscreenOpen(true)
  }

  const diagram = (
    <div
      ref={diagramRef}
      className={[
        'erp-markdown-mermaid',
        renderState.status === 'error' ? 'erp-markdown-mermaid--error' : '',
        fullscreenOpen ? 'erp-markdown-mermaid--fullscreen' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-mermaid-status={renderState.status}
      data-mermaid-theme={renderState.theme || theme}
      data-mermaid-accent={accent || 'fixed'}
      data-mermaid-html-labels={useFlowchartHtmlLabels ? 'true' : 'false'}
      data-mermaid-direction={activeDirection || undefined}
      data-mermaid-fullscreen={fullscreenOpen ? 'true' : 'false'}
      data-mermaid-native-size={nativeSize || undefined}
      data-mermaid-zoom-mode={zoomMode}
      popover={fullscreenOpen ? 'manual' : undefined}
      aria-busy={renderState.status === 'loading'}
      role={fullscreenOpen ? 'dialog' : undefined}
      aria-modal={fullscreenOpen ? overlay?.enabled ? 'false' : 'true' : undefined}
      aria-label={fullscreenOpen ? `${displayLabel}全屏查看` : undefined}
    >
      {renderState.status === 'loading' ? (
        <div
          className={`erp-markdown-mermaid__loading${renderState.svg ? ' erp-markdown-mermaid__loading--overlay' : ''}`}
          role="status"
        >
          {`正在渲染 ${displayLabel}...`}
        </div>
      ) : null}
      {renderState.svg ? (
        <>
          <div
            className="erp-markdown-mermaid__toolbar"
            aria-label={`${displayLabel}工具`}
          >
            <DiagramViewControls
              label={displayLabel}
              zoom={zoom}
              zoomMode={zoomMode}
              minZoom={MERMAID_ZOOM.min}
              maxZoom={MERMAID_ZOOM.max}
              onFit={fitToView}
              nextLayoutDirection={nextDirection}
              onSwitchLayout={switchLayout}
              onZoomOut={() => setNextZoom(zoom - MERMAID_ZOOM.step)}
              onZoomIn={() => setNextZoom(zoom + MERMAID_ZOOM.step)}
              onReset={() => setNextZoom(MERMAID_ZOOM.defaultValue, { mode: 'reset' })}
              onExportSvg={printSize ? undefined : exportSvg}
              exportDisabled={!canExport}
              fullscreen={fullscreenOpen}
              fullscreenButtonRef={fullscreenOpen ? fullscreenExitRef : fullscreenOpenRef}
              onFullscreen={fullscreenOpen ? closeFullscreen : openFullscreen}
            />
            {canExport && exportFailed ? (
              <div className="erp-markdown-mermaid__error" role="alert">SVG 导出失败，请重试。</div>
            ) : null}
          </div>
          {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 说明区内的长文字需要键盘滚动。 */}
          {hasInspection ? (
            <div
              ref={inspectionContent}
              className="erp-markdown-mermaid__inline-inspection"
              role="status"
              aria-label="图形说明"
              tabIndex={inspectedItem ? 0 : undefined}
            >
              {inspectedItem ? (
                <>
                  <strong>{inspectedItem.label}</strong>
                  {inspectedItem.description !== inspectedItem.label ? <> · {inspectedItem.description}</> : null}
                </>
              ) : null}
            </div>
          ) : null}
          <div
            ref={viewportRef}
            className="erp-markdown-mermaid__viewport"
            data-scroll-edges="off"
            role="region"
            aria-label={`${displayLabel}画布`}
            tabIndex={0}
            data-mermaid-panning={panning ? 'true' : undefined}
            style={{
              '--mermaid-viewport-height': inlineViewportHeight
                ? `${inlineViewportHeight}px`
                : undefined,
            }}
            {...pointerHandlers}
            onScroll={() => setInspection(null)}
          >
            <div
              ref={canvasRef}
              className="erp-markdown-mermaid__canvas"
              data-mermaid-zoom={zoomPercent}
              style={{
                '--mermaid-zoom': zoom,
                '--mermaid-intrinsic-width':
                  Number.isFinite(renderState.intrinsicWidth) &&
                  renderState.intrinsicWidth > 0
                    ? `${renderState.intrinsicWidth}px`
                    : undefined,
              }}
              // Mermaid returns the rendered SVG; securityLevel=strict is set above.
              dangerouslySetInnerHTML={{ __html: renderState.svg }}
            />
          </div>
          {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
        </>
      ) : null}
      {renderState.status === 'error' ? (
        <>
          <div className="erp-markdown-mermaid__error" role="alert">
            {`${displayLabel}渲染失败${showSourceOnError ? '，已保留源码：' : '：'}`}
            {renderState.error}
          </div>
          {showSourceOnError ? (
            <pre className="erp-markdown-mermaid__source">
              <code>{String(chart || '')}</code>
            </pre>
          ) : null}
        </>
      ) : null}
    </div>
  )

  return (
    <>
      {fullscreenOpen ? (
        <div
          className="erp-markdown-mermaid-placeholder"
          style={fullscreenPlaceholder}
          aria-hidden="true"
        />
      ) : null}
      {diagram}
    </>
  )
}
/* eslint-enable react/no-danger */
