import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Button } from 'antd'
import DiagramViewControls from './DiagramViewControls.jsx'
import useDiagramPan from './useDiagramPan.js'
import { canRestoreOverlayFocus, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'
import { isolateOverlaySiblings, lockOverlayScroll } from '../overlay/ScopedOverlayDialog.jsx'
import {
  DEFAULT_DIAGRAM_ZOOM_MODE,
  MERMAID_ZOOM,
  normalizeMermaidZoom,
  getMermaidDirection,
  toggleMermaidDirection,
  withMermaidDirection,
  fitMermaidZoom,
} from './mermaidViewport.mjs'
import './mermaid.css'
import { bindMermaidNodeActions } from './mermaidNodeActions.mjs'
import { getMermaidTheme, usesDetailedMermaidStyle } from './mermaidTheme.mjs'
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
  heading,
  showSourceOnError = true,
  themeMode,
  flowchartHtmlLabels = true,
  detailed,
  printSize = false,
  nativeSize = false,
  defaultZoomMode = DEFAULT_DIAGRAM_ZOOM_MODE,
  preserveReadingZoom = false,
  initialReadingViewport,
  readingEntryKey,
  readingViewportRef,
  interactiveNodes,
  interactiveEdges,
  selectedNodeId,
  onNodeSelect,
  onNodeInspect,
  getFullscreenNodeAction,
  onFullscreenNodeOpen,
  onStatusChange,
}) {
  const [inspection, setInspection] = useState(null)
  const overlay = useOverlayScope()
  const overlayRef = useRef(overlay)
  overlayRef.current = overlay
  const fullscreenVisible = overlay?.visible !== false
  const inspectionContent = useRef(null)
  const inspectionActionButton = useRef(null)
  const appearance = useCurrentERPAppearance()
  const fixedMode = printSize ? 'light' : themeMode
  const fixedTheme = fixedMode === 'light' || fixedMode === 'dark'
  const theme = fixedTheme ? fixedMode : appearance.mode
  const accent = fixedTheme ? null : appearance.accent
  const useFlowchartHtmlLabels = !printSize && flowchartHtmlLabels !== false
  const reserveInteractionSpace = Boolean(onNodeSelect && interactiveNodes?.length)
  const initialZoomMode = printSize ? 'manual' : defaultZoomMode
  const displayLabel = String(label || '').trim() || '图表'
  const diagramId = useMemo(() => {
    mermaidRenderSequence += 1
    return `erp-markdown-mermaid-${mermaidRenderSequence}`
  }, [])
  const [zoom, setZoom] = useState(() => initialReadingViewport?.zoom ?? MERMAID_ZOOM.defaultValue)
  const [zoomMode, setZoomMode] = useState(() => initialReadingViewport?.zoomMode ?? initialZoomMode)
  const [fullscreenOpen, setFullscreenOpen] = useState(false)
  const [fullscreenPlaceholder, setFullscreenPlaceholder] = useState(null)
  const [inlineViewportHeight, setInlineViewportHeight] = useState()
  const [direction, setDirection] = useState(() => initialReadingViewport?.direction ?? '')
  const sourceDirection = getMermaidDirection(chart)
  const detailedFlowchart = usesDetailedMermaidStyle({
    direction: sourceDirection,
    detailed,
    interactive: Boolean(interactiveNodes?.length || interactiveEdges?.length),
    printSize,
  })
  const activeDirection = direction || sourceDirection
  const nextDirection = toggleMermaidDirection(activeDirection)
  const renderedChart = withMermaidDirection(chart, direction)
  const diagramRef = useRef(null)
  const { panning, resetPan, pointerHandlers } = useDiagramPan()

  const fullscreenOpenRef = useRef(null)
  const fullscreenExitRef = useRef(null)
  const fullscreenReturnFocusRef = useRef(null)
  const shouldRestoreFullscreenFocus = useRef(true)
  const viewportRef = useRef(null)
  const canvasRef = useRef(null)
  const [readingRestore, setReadingRestore] = useState(initialReadingViewport)
  const previousChart = useRef({ chart, initialZoomMode, readingEntryKey })
  const [renderState, setRenderState] = useState({
    status: 'loading',
    svg: '',
    error: '',
  })
  const [exportFailed, setExportFailed] = useState(false)
  useImperativeHandle(readingViewportRef, () => ({
    read() {
      const viewport = viewportRef.current
      if (!viewport) return undefined
      return { direction, zoom, zoomMode, top: viewport.scrollTop, left: viewport.scrollLeft }
    },
    focusFullscreenControl() {
      if (!fullscreenOpen || !fullscreenExitRef.current) return false
      fullscreenExitRef.current.focus({ preventScroll: true })
      return true
    },
  }), [direction, zoom, zoomMode, fullscreenOpen])
  const canExport = renderState.status === 'rendered' &&
    renderState.chart === chart && renderState.source === renderedChart &&
    renderState.theme === theme && renderState.htmlLabels === useFlowchartHtmlLabels &&
    renderState.detailed === detailedFlowchart
  const diagramStatus = renderState.status === 'rendered' && !canExport ? 'loading' : renderState.status
  const svg = renderState.chart === chart ? renderState.svg : ''
  const hasInspection = !printSize && (!onNodeInspect || fullscreenOpen) &&
    typeof onNodeSelect === 'function' && interactiveNodes?.length > 0 &&
    (interactiveNodes.some(hasDescription) || interactiveEdges?.some(hasDescription))
  const isCurrentDescription = ({ id, key, label, description }) => (
    id === inspection.item.id && key === inspection.item.key &&
    label === inspection.item.label && description === inspection.item.description
  )
  const activeInspection = hasInspection && fullscreenVisible && canExport &&
    inspection?.renderState === renderState &&
    (interactiveNodes?.some(isCurrentDescription) || interactiveEdges?.some(isCurrentDescription))
    ? inspection
    : null
  const activeInspectionRef = useRef(null)
  activeInspectionRef.current = activeInspection
  const inspectedItem = activeInspection?.item
  const fullscreenNodeId = activeInspection?.pinned ? inspectedItem.id : undefined
  const fullscreenAction = fullscreenNodeId ? getFullscreenNodeAction?.(fullscreenNodeId) : null
  const inspect = useCallback((item, trigger, input) => {
    if (onNodeInspect && !fullscreenOpen) {
      onNodeInspect(item?.id || null, trigger)
      return
    }
    setInspection((current) => {
      if (!hasInspection || !item || !hasDescription(item)) return null
      if (current?.pinned && (input === 'hover' || input === 'focus')) return current
      const keepFocus = input === 'hover' && current?.input === 'focus' && current.item.id === item.id
      return {
        item,
        trigger,
        renderState,
        input: keepFocus || input === 'keyboard' ? 'focus' : input,
      }
    })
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
  useLayoutEffect(() => {
    if (activeInspection?.pinned) inspectionActionButton.current?.focus({ preventScroll: true })
  }, [activeInspection])
  useEffect(() => {
    if (!activeInspection || activeInspection.pinned) return undefined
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
    // Let the outside control receive its click before the inspection row can move it.
    const outsideClick = (event) => { if (!inside(event.target)) dismiss() }
    const escape = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        dismissInspection()
      }
    }
    owner.addEventListener('pointerout', pointerOut, true)
    owner.addEventListener('focusout', exit, true)
    owner.addEventListener('click', outsideClick, true)
    owner.addEventListener('keydown', escape)
    if (input !== 'touch' && !isReading()) closeAfterGap()
    return () => {
      window.clearTimeout(closeTimer)
      owner.removeEventListener('pointerout', pointerOut, true)
      owner.removeEventListener('focusout', exit, true)
      owner.removeEventListener('click', outsideClick, true)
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
    setInspection((current) => current?.pinned ? current : null)
    setZoomMode(mode)
    setZoom(normalizeMermaidZoom(nextZoom))
  }, [])
  const restoreDefaultZoom = useCallback(() => {
    setZoomMode(initialZoomMode)
    if (initialZoomMode === 'reset') setZoom(MERMAID_ZOOM.defaultValue)
  }, [initialZoomMode])
  const closeFullscreen = useCallback(() => {
    setInspection(null)
    restoreDefaultZoom()
    setFullscreenOpen(false)
  }, [restoreDefaultZoom])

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
    const previous = previousChart.current
    const entryChanged = previous.readingEntryKey !== readingEntryKey
    if (!entryChanged && previous.chart === chart && previous.initialZoomMode === initialZoomMode) return
    previousChart.current = { chart, initialZoomMode, readingEntryKey }
    const restored = entryChanged ? initialReadingViewport : undefined
    setReadingRestore(restored)
    setZoom(restored?.zoom ?? MERMAID_ZOOM.defaultValue)
    if (restored || !fullscreenOpen) setDirection(restored?.direction ?? '')
    if (!fullscreenOpen) setInlineViewportHeight(undefined)
    setZoomMode(restored?.zoomMode ?? initialZoomMode)
    setInspection(null)
    if (!restored) viewportRef.current?.scrollTo(0, 0)
    resetPan()
  }, [chart, initialZoomMode, readingEntryKey, initialReadingViewport, fullscreenOpen, resetPan])

  useLayoutEffect(() => {
    if (
      renderState.status !== 'rendered' ||
      renderState.source !== renderedChart ||
      readingRestore ||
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
    readingRestore,
  ])

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!readingRestore || !viewport || !canExport) return
    viewport.scrollTo({ top: readingRestore.top, left: readingRestore.left, behavior: 'instant' })
    setReadingRestore(undefined)
  }, [canExport, readingRestore])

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
      if (shouldRestoreFullscreenFocus.current) restoreFullscreenFocus(returnFocusElement)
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
        const renderTheme = getMermaidTheme({ mode: theme, detailed: detailedFlowchart })
        const { svg } = await enqueueMermaidRender(async () => {
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            htmlLabels: useFlowchartHtmlLabels,
            flowchart: {
              htmlLabels: useFlowchartHtmlLabels,
              curve: 'basis',
              diagramPadding: reserveInteractionSpace ? 30 : 16,
            },
            ...renderTheme,
          })
          const renderId = `${diagramId}-${theme}-${useFlowchartHtmlLabels ? 'html' : 'svg'}-${Date.now()}`
          return mermaid.render(renderId, prepareMermaidSource(source, {
            mode: theme,
            htmlLabels: useFlowchartHtmlLabels,
            detailed: detailedFlowchart,
          }))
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
            detailed: detailedFlowchart,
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
  }, [chart, renderedChart, diagramId, theme, useFlowchartHtmlLabels, detailedFlowchart, reserveInteractionSpace])

  useEffect(() => {
    if (renderState.chart !== chart || !interactiveNodes?.length) {
      return undefined
    }
    return bindMermaidNodeActions(
      canvasRef.current,
      interactiveNodes,
      onNodeSelect ? (id, item, trigger) => {
        if (fullscreenOpen && getFullscreenNodeAction?.(id)) {
          setInspection({ item, trigger, renderState, pinned: true })
          return
        }
        if (fullscreenOpen && onFullscreenNodeOpen) {
          trigger.focus({ preventScroll: true })
          shouldRestoreFullscreenFocus.current = false
          onFullscreenNodeOpen(id, trigger)
          closeFullscreen()
          return
        }
        const focused = trigger.ownerDocument.activeElement
        onNodeSelect(id)
        if (!fullscreenOpen && !preserveReadingZoom) restoreDefaultZoom()
        if (fullscreenOpen && diagramRef.current?.contains(focused) &&
          !diagramRef.current.contains(trigger.ownerDocument.activeElement)) focused.focus({ preventScroll: true })
      } : undefined,
      fullscreenNodeId ?? selectedNodeId,
      { edges: interactiveEdges, onInspect: inspect }
    )
  }, [
    chart,
    renderState,
    interactiveNodes,
    interactiveEdges,
    inspect,
    selectedNodeId,
    onNodeSelect,
    preserveReadingZoom,
    restoreDefaultZoom,
    fullscreenOpen,
    getFullscreenNodeAction,
    fullscreenNodeId,
    closeFullscreen,
    onFullscreenNodeOpen,
  ])

  useEffect(() => { onStatusChange?.(diagramStatus) }, [onStatusChange, diagramStatus])

  if (diagramStatus === 'empty' && !fullscreenOpen) {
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
    restoreDefaultZoom()
    setDirection((previous) =>
      toggleMermaidDirection(previous || getMermaidDirection(chart))
    )
  }

  const openFullscreen = () => {
    shouldRestoreFullscreenFocus.current = true
    fullscreenReturnFocusRef.current =
      typeof document === 'undefined' ? null : document.activeElement
    restoreDefaultZoom()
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
      data-mermaid-status={diagramStatus}
      data-mermaid-theme={renderState.theme || theme}
      data-mermaid-accent={accent || 'fixed'}
      data-mermaid-html-labels={useFlowchartHtmlLabels ? 'true' : 'false'}
      data-mermaid-detailed={detailedFlowchart || undefined}
      data-mermaid-direction={activeDirection || undefined}
      data-mermaid-fullscreen={fullscreenOpen ? 'true' : 'false'}
      data-mermaid-native-size={nativeSize || undefined}
      data-mermaid-zoom-mode={zoomMode}
      popover={fullscreenOpen ? 'manual' : undefined}
      aria-busy={diagramStatus === 'loading'}
      role={fullscreenOpen ? 'dialog' : undefined}
      aria-modal={fullscreenOpen ? overlay?.enabled ? 'false' : 'true' : undefined}
      aria-label={fullscreenOpen ? `${displayLabel}全屏查看` : undefined}
    >
      {diagramStatus === 'loading' ? (
        <div
          className={`erp-markdown-mermaid__loading${svg ? ' erp-markdown-mermaid__loading--overlay' : ''}`}
          role="status"
        >
          {`正在渲染 ${displayLabel}...`}
        </div>
      ) : null}
      {svg || fullscreenOpen ? (
        <>
          <div
            className="erp-markdown-mermaid__toolbar"
            aria-label={`${displayLabel}工具`}
          >
            {heading ? <div className="erp-markdown-mermaid__heading">{heading}</div> : null}
            <DiagramViewControls
              label={displayLabel}
              zoom={zoom}
              zoomMode={zoomMode}
              minZoom={MERMAID_ZOOM.min}
              maxZoom={MERMAID_ZOOM.max}
              onFit={fitToView}
              nextLayoutDirection={nextDirection}
              onSwitchLayout={switchLayout}
              onZoom={setNextZoom}
              onReset={() => setNextZoom(MERMAID_ZOOM.defaultValue, { mode: 'reset' })}
              exportAction={printSize ? undefined : { onClick: exportSvg, disabled: !canExport }}
              fullscreen={fullscreenOpen}
              fullscreenButtonRef={fullscreenOpen ? fullscreenExitRef : fullscreenOpenRef}
              onFullscreen={fullscreenOpen ? closeFullscreen : openFullscreen}
              disabled={!svg}
            />
            {canExport && exportFailed ? (
              <div className="erp-markdown-mermaid__error" role="alert">SVG 导出失败，请重试。</div>
            ) : null}
          </div>
          {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 说明区内的长文字需要键盘滚动。 */}
          <div
            ref={viewportRef}
            className={`erp-markdown-mermaid__viewport${detailedFlowchart || fullscreenOpen ? ' erp-diagram-canvas' : ''}`}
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
            onScroll={() => setInspection((current) => current?.pinned ? current : null)}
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
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
          {hasInspection ? (
            <div
              ref={inspectionContent}
              className="erp-markdown-mermaid__inline-inspection"
              data-active={inspectedItem ? true : undefined}
              tabIndex={inspectedItem ? 0 : undefined}
            >
              <span role="status" aria-label="图形说明">
                {inspectedItem ? (
                  <>
                    <strong>{inspectedItem.label}</strong>
                    {inspectedItem.description !== inspectedItem.label ? <> · {inspectedItem.description}</> : null}
                  </>
                ) : null}
              </span>
              {fullscreenAction ? (
                <Button
                  ref={inspectionActionButton}
                  className="erp-markdown-mermaid__inspection-action"
                  type="link"
                  size="small"
                  onClick={fullscreenAction.onClick}
                >
                  {fullscreenAction.label}
                </Button>
              ) : null}
            </div>
          ) : null}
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
