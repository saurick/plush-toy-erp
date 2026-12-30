import React, {
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Button } from 'antd'
import { ConnectionProvider, ConnectionSurface } from './DiagramConnections.jsx'
import { useConnectionLegend, useDiagramLegendVisibility } from './useDiagramLegend.mjs'
import { assertMermaidConnections, mermaidConnections } from './mermaidConnections.mjs'
import { ERP_LIGHT_PALETTE, ERP_DARK_PALETTE } from '../../theme/erpThemePalette.mjs'
import { DiagramPresentationContext } from './DiagramPresentationContext.mjs'
import useDiagramReadingZoom from './useDiagramReadingZoom.js'
import useDiagramPan from './useDiagramPan.js'
import { deferSplitMeasure } from '../layout/splitMeasure.mjs'
import { canRestoreOverlayFocus, useOverlayScope } from '../overlay/OverlayScopeContext.mjs'
import { isolateOverlaySiblings, lockOverlayScroll } from '../overlay/ScopedOverlayDialog.jsx'
import {
  DEFAULT_DIAGRAM_ZOOM_MODE,
  DIAGRAM_READING_MODE,
  MERMAID_ZOOM,
  normalizeMermaidZoom,
  getMermaidDirection,
  isMermaidStateDiagram,
  toggleMermaidDirection,
  withMermaidDirection,
  fitMermaidZoom,
} from './mermaidViewport.mjs'
import './mermaid.css'
import { bindMermaidNodeActions } from './mermaidNodeActions.mjs'
import { getMermaidTheme, usesDetailedMermaidStyle } from './mermaidTheme.mjs'
import { applyStateArrowheads, prepareMermaidSource } from './mermaidSemantics.mjs'
import { downloadMermaidSvg, parseMermaidSvg } from './mermaidSvg.mjs'
import { centerDiagramSvg, centerSvgCaption } from './diagramBounds.mjs'
import { layoutMermaidFlow } from './mermaidFlowLayout.mjs'

let mermaidRenderSequence = 0
let mermaidRenderQueue = Promise.resolve()
const INSPECTION_LEAVE_DELAY = 160
const hasDescription = ({ description }) => Boolean(description?.trim())

// 选线后切回节点会触发画布重新适配和自动滚动，键盘焦点仍在时保留节点说明。
function retainFocusedInspection(current) {
  const focused = current?.input === 'focus' && current.trigger.matches(':focus')
  return current?.pinned || focused ? current : null
}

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

function measureDiagramArea(viewport, canvas, fixedHeight) {
  const canvasStyle = getComputedStyle(canvas)
  const padding = parseFloat(canvasStyle.paddingTop) + parseFloat(canvasStyle.paddingBottom)
  const style = getComputedStyle(viewport)
  const limit = parseFloat(style.maxHeight)
  // Auto-height diagrams must use their height limit, otherwise each resize
  // can make the previous scaled content the new upper bound.
  const constrained = fixedHeight || parseFloat(style.flexGrow) > 0 || !Number.isFinite(limit)
  const width = viewport.clientWidth
  const height = (constrained ? viewport.clientHeight : limit) - padding
  return width > 0 && height > 0 ? { width, height } : null
}

// 流程连线和业务节点优先使用各自的图例。其他 Mermaid 图按实际渲染的图种与标记说明。
function mermaidItems(type, drawing) {
  switch (type) {
    case 'sequence':
      return [
        { label: '纵向生命线 · 参与者' },
        ...(drawing?.querySelector('.messageText') ? [{ label: '横向消息 · 从发送方到接收方' }] : []),
      ]
    case 'er':
      return [
        { label: '实体框 · 数据对象及字段' },
        ...(drawing?.querySelector('.relationshipLine, .edgePath') ? [{ label: '线端标记 · 关联数量约束' }] : []),
      ]
    case 'mindmap':
      return [
        { label: '中心节点 · 主题' },
        ...(drawing?.querySelector('.mindmap-edge, .edge, .edgePaths path') ? [{ label: '分支 · 下级主题归属' }] : []),
      ]
    case 'stateDiagram':
      return [{ label: '状态框 · 对象所处状态' }]
    case 'flowchart':
    case 'flowchart-v2':
    case 'graph':
      return [{ label: '独立节点 · 排列不表示办理顺序' }]
    default:
      return undefined
  }
}

/* eslint-disable react/no-danger */
export function MermaidRenderer({
  ViewControls,
  chart,
  label,
  heading,
  toolbarAction,
  nodeLegend,
  showSourceOnError = true,
  themeMode,
  flowchartHtmlLabels = true,
  detailed,
  printSize = false,
  nativeSize: useNativeSize = false,
  preserveReadingZoom = false,
  directionBreakpoint,
  initialReadingViewport,
  readingEntryKey,
  readingViewportRef,
  interactiveNodes,
  interactiveEdges,
  fanOut,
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
  const presentation = useContext(DiagramPresentationContext)
  const sourceDirection = getMermaidDirection(chart)
  const stateDiagram = isMermaidStateDiagram(chart)
  const workbenchFlow = presentation === 'workbench' && (Boolean(sourceDirection) || stateDiagram) && !printSize
  const nativeSize = useNativeSize || workbenchFlow
  const fixedMode = printSize ? 'light' : themeMode
  const fixedTheme = fixedMode === 'light' || fixedMode === 'dark'
  const theme = fixedTheme ? fixedMode : appearance.mode
  const accent = fixedTheme ? null : appearance.accent
  const useFlowchartHtmlLabels = !printSize && flowchartHtmlLabels !== false
  const suppliedLegend = useConnectionLegend()
  const { notation } = useDiagramLegendVisibility()
  const readSourceConnections = !printSize && !suppliedLegend
  const reserveInteractionSpace = Boolean(onNodeSelect && interactiveNodes?.length)
  // 首次交互按完整图形取景。只有返回已有阅读位置时才恢复用户选择。
  const initialZoomMode = printSize ? 'manual' : DEFAULT_DIAGRAM_ZOOM_MODE
  const displayLabel = String(label || '').trim() || '文档插图'
  const diagramId = useMemo(() => {
    mermaidRenderSequence += 1
    return `erp-markdown-mermaid-${mermaidRenderSequence}`
  }, [])
  const [requestedZoom, setZoom] = useState(() => initialReadingViewport?.zoom ?? MERMAID_ZOOM.defaultValue)
  const [zoomMode, setZoomMode] = useState(() => initialReadingViewport?.zoomMode ?? initialZoomMode)
  const [fullscreenOpen, setFullscreenOpen] = useState(false)
  const [fullscreenPlaceholder, setFullscreenPlaceholder] = useState(null)
  const [inlineViewportHeight, setInlineViewportHeight] = useState()
  const [direction, setDirection] = useState(() => initialReadingViewport?.direction ?? '')
  const detailedFlowchart = usesDetailedMermaidStyle({
    direction: sourceDirection,
    detailed,
    interactive: Boolean(interactiveNodes?.length || interactiveEdges?.length),
    printSize,
  })
  // Selection and print preview can recreate edge objects. Only a change to
  // topology or caption text requires measuring and drawing the SVG again.
  const linkSignature = useMemo(() => {
    const nodes = new Map((suppliedLegend?.nodes ?? interactiveNodes)?.map((node) => [node.key, node]))
    return JSON.stringify((interactiveEdges ?? suppliedLegend?.edges ?? []).map(({ id, from, to }) => ({
      id,
      from: nodes.get(from)?.id,
      to: nodes.get(to)?.id,
      source: nodes.get(from)?.label,
      target: nodes.get(to)?.label,
    })))
  }, [interactiveNodes, interactiveEdges, suppliedLegend])
  const [vertical, setVertical] = useState(false)
  const automaticDirection = directionBreakpoint && vertical && sourceDirection === 'LR' ? 'TB' : ''
  const activeDirection = direction || automaticDirection || sourceDirection
  const nextDirection = toggleMermaidDirection(activeDirection)
  const renderedChart = withMermaidDirection(chart, direction || automaticDirection)
  const diagramRef = useRef(null)
  const { panning, resetPan, pointerHandlers } = useDiagramPan()

  const fullscreenOpenRef = useRef(null)
  const fullscreenExitRef = useRef(null)
  const fullscreenReturnFocusRef = useRef(null)
  const shouldRestoreFullscreenFocus = useRef(true)
  const viewportRef = useRef(null)
  // 用已挂载的查看器测量分栏，首帧画布还在等待 SVG。拖动结束后再排版，保留手动方向和缩放。
  useLayoutEffect(() => {
    const container = diagramRef.current
    if (!directionBreakpoint || direction || zoomMode !== DEFAULT_DIAGRAM_ZOOM_MODE || !container) return undefined
    let disposed = false
    const measure = () => {
      if (disposed || deferSplitMeasure(container, measure)) return
      if (container.clientWidth > 0) setVertical(container.clientWidth < directionBreakpoint)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => {
      disposed = true
      observer.disconnect()
    }
  }, [directionBreakpoint, direction, zoomMode, fullscreenOpen])
  const canvasRef = useRef(null)
  const [readingRestore, setReadingRestore] = useState(initialReadingViewport)
  const previousChart = useRef({ chart, initialZoomMode, readingEntryKey })
  const [renderState, setRenderState] = useState({
    status: 'loading',
    svg: '',
    error: '',
  })
  const [exportFailed, setExportFailed] = useState(false)
  const fanOutSignature = workbenchFlow && fanOut ? JSON.stringify(fanOut) : ''
  const [fanOutViewport, setFanOutViewport] = useState(null)
  const zoom = useDiagramReadingZoom(zoomMode, requestedZoom, canvasRef, renderState.svg, fullscreenOpen)
  const naturalSize = nativeSize || zoomMode === DIAGRAM_READING_MODE || zoomMode === 'reading' || zoomMode === 'reset'
  const renderFailed = renderState.status === 'error'
  useLayoutEffect(() => {
    if (!fanOutSignature || renderFailed || !viewportRef.current) return undefined
    const viewport = viewportRef.current
    const canvas = canvasRef.current
    let disposed = false
    const measure = () => {
      // 分支布局依赖可用宽度。拖动中沿用当前 SVG 适配画布，松手后再计算分支。
      if (disposed || deferSplitMeasure(viewport, measure)) return
      const area = measureDiagramArea(viewport, canvas, fullscreenOpen)
      if (!area) return
      setFanOutViewport((prev) => prev?.width === area.width && prev.height === area.height ? prev : area)
    }
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(viewport)
    window.addEventListener('resize', measure)
    return () => {
      disposed = true
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [fanOutSignature, fullscreenOpen, renderFailed])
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
    renderState.detailed === detailedFlowchart && renderState.workbenchFlow === workbenchFlow
  const diagramStatus = renderState.status === 'rendered' && !canExport ? 'loading' : renderState.status
  const svg = renderState.chart === chart ? renderState.svg : ''
  const sourceLegend = svg && readSourceConnections ? renderState.sourceLegend : undefined
  const connectionLegend = suppliedLegend ?? sourceLegend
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
  const selectedId = fullscreenNodeId ?? selectedNodeId
  const selectedEdge = selectedId && interactiveEdges?.find((edge) => edge.id === selectedId && edge.selectId === selectedId)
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

  // SVG 的小数 viewBox 会被浏览器向下取整。原生阅读时两轴向上对齐像素，避免 12px 字框被二次压小。
  const { intrinsicWidth, intrinsicHeight } = renderState
  const paperWidth = intrinsicHeight > 0
    ? Math.ceil(intrinsicWidth * Math.ceil(intrinsicHeight) / intrinsicHeight)
    : intrinsicWidth
  const paperHeight = intrinsicWidth > 0 ? intrinsicHeight * paperWidth / intrinsicWidth : intrinsicHeight
  const canvasWidth = zoomMode === DIAGRAM_READING_MODE ? paperWidth : intrinsicWidth
  const zoomPercent = Math.round(zoom * 100)
  const setNextZoom = useCallback((nextZoom, { mode = 'manual' } = {}) => {
    setInspection(retainFocusedInspection)
    setZoomMode(mode)
    setZoom(normalizeMermaidZoom(nextZoom))
  }, [])
  const restoreDefaultZoom = useCallback(() => {
    setZoomMode(initialZoomMode)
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
      const area = measureDiagramArea(viewport, canvas, fullscreenOpen || inlineViewportHeight)
      if (!area) return false
      const fittedZoom = fitMermaidZoom({
        width: mode === DIAGRAM_READING_MODE ? paperWidth : renderState.intrinsicWidth,
        height: mode === DIAGRAM_READING_MODE ? paperHeight : renderState.intrinsicHeight,
        viewportWidth: area.width,
        viewportHeight:
          mode === 'fit-width' ? renderState.intrinsicHeight : area.height,
        nativeSize: nativeSize || mode === DIAGRAM_READING_MODE,
      })
      if (!resetViewport && fittedZoom === requestedZoom) return true
      setNextZoom(fittedZoom, { mode })
      viewport.scrollTo(0, 0)
      return true
    },
    [
      fullscreenOpen,
      inlineViewportHeight,
      nativeSize,
      renderState.intrinsicWidth,
      paperWidth,
      paperHeight,
      renderState.intrinsicHeight,
      setNextZoom,
      requestedZoom,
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
      (zoomMode === 'manual' || zoomMode === 'reset' || zoomMode === 'reading')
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
    // 等分栏完成首次测量再恢复位置，避免按尚未扣除图例宽度的画布裁掉横向偏移。
    const frame = requestAnimationFrame(() => {
      viewport.scrollTo({ top: readingRestore.top, left: readingRestore.left, behavior: 'instant' })
      setReadingRestore(undefined)
    })
    return () => cancelAnimationFrame(frame)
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
      // 规范浮层也在 document 捕获 Esc，先让内层关闭，避免一次按键同时退出全屏。
      if (event.defaultPrevented || event.isComposing || root.querySelector('[data-diagram-notation] [aria-expanded="true"]')) return
      // 全屏在捕获阶段处理 Esc，调宽时优先让手柄取消本次拖动。
      if (event.target?.matches?.('.app-split-divider[data-resizing]')) return
      // 单线高亮由当前图先恢复，下一次 Esc 才退出全屏。
      if (event.target?.closest?.('[data-wire-selected]') && !activeInspectionRef.current) return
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
    if (fanOutSignature && !fanOutViewport) return undefined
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
        const renderTheme = getMermaidTheme({ mode: theme, detailed: detailedFlowchart, workbenchFlow, fanOut: Boolean(fanOutSignature) })
        const prepared = prepareMermaidSource(source, {
          mode: theme,
          htmlLabels: useFlowchartHtmlLabels,
          detailed: detailedFlowchart,
          workbenchFlow,
          notation,
        })
        const renderId = `${diagramId}-${theme}-${useFlowchartHtmlLabels ? 'html' : 'svg'}-${Date.now()}`
        const render = (code, suffix = '') => enqueueMermaidRender(async () => {
          if (cancelled) return {}
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            htmlLabels: useFlowchartHtmlLabels,
            flowchart: {
              htmlLabels: useFlowchartHtmlLabels,
              curve: workbenchFlow ? 'rounded' : 'basis',
              ...(workbenchFlow ? { nodeSpacing: 44, rankSpacing: 44 } : {}),
              diagramPadding: reserveInteractionSpace ? 30 : 16,
            },
            ...renderTheme,
          })
          const result = await mermaid.render(renderId + suffix, code)
          if (!suffix && !printSize && ['flowchart', 'flowchart-v2', 'stateDiagram'].includes(result.diagramType)) {
            // 在同一渲染队列内读取图源，避免相邻图的初始化覆盖当前配置。
            const diagram = await mermaid.mermaidAPI.getDiagramFromText(code)
            if (readSourceConnections) return { ...result, sourceLegend: mermaidConnections(diagram, diagramId) }
            assertMermaidConnections(diagram, JSON.parse(linkSignature))
          }
          return result
        })
        const { svg, sourceLegend, diagramType } = await render(prepared)
        if (!cancelled) {
          const flowLinks = JSON.parse(linkSignature)
          let references = []
          const palette = theme === 'dark' ? ERP_DARK_PALETTE : ERP_LIGHT_PALETTE
          const prepareDrawing = (markup) => {
            const drawing = parseMermaidSvg(markup)
            if (notation === 'state' && drawing) applyStateArrowheads(drawing, palette)
            return drawing
          }
          let svgElement = prepareDrawing(svg)
          if (workbenchFlow && svgElement) {
            const siblings = fanOutSignature && JSON.parse(fanOutSignature)
            const layout = (figure) => layoutMermaidFlow(figure, source, flowLinks, palette, siblings, fanOutViewport, sourceLegend)
            references = layout(svgElement)
            const unresolved = (figure) => figure.querySelectorAll('[data-flow-overflow]').length
            const pairs = (figure) => figure.querySelectorAll('path[data-continuation]').length
            const crowdedLabels = unresolved(svgElement)
            const continuations = pairs(svgElement)
            if (crowdedLabels || continuations) {
              // Compare one roomier layout before keeping an authored label that has no clear local position.
              const kind = stateDiagram ? 'state' : 'flowchart'
              const spacing = `\n%%{init: {"${kind}": {"nodeSpacing": 110, "rankSpacing": 128, "padding": 32}}}%%`
              const expanded = prepareDrawing((await render(prepared + spacing, '-expanded')).svg)
              if (cancelled) return
              if (expanded) {
                const expandedReferences = layout(expanded)
                if (unresolved(expanded) < crowdedLabels ||
                  (unresolved(expanded) === crowdedLabels && pairs(expanded) < continuations)) {
                  svgElement = expanded
                  references = expandedReferences
                }
              }
            }
          }
          // A sequence caption sits above the arrow, between both lifelines.
          const messages = svgElement?.querySelectorAll('.messageText')
          const lines = svgElement?.querySelectorAll('[data-et="message"]')
          const sequence = messages?.length && lines.length === messages.length
          if (sequence && printSize) {
            lines.forEach((line, i) => {
              if (line.localName !== 'line') return
              messages[i].setAttribute('x', String((line.x1.baseVal.value + line.x2.baseVal.value) / 2))
            })
          }
          if (svgElement && !printSize) {
            centerDiagramSvg(svgElement, {
              padding: reserveInteractionSpace ? 30 : 16,
              beforeMeasure: sequence ? () => {
                lines.forEach((line, i) => {
                  if (line.localName !== 'line') return
                  centerSvgCaption(messages[i], (line.x1.baseVal.value + line.x2.baseVal.value) / 2)
                })
              } : undefined,
            })
          }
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
            workbenchFlow,
            chart,
            source: renderedChart,
            sourceLegend,
            legendItems: !sourceLegend && readSourceConnections ? mermaidItems(diagramType ?? notation, svgElement) : undefined,
            diagramType,
            references: references.map((ref) => {
              const link = flowLinks.find((edge) => edge.id === ref.id)
              const path = link?.source && link.target ? `${link.source} → ${link.target} · ` : ''
              return { ...ref, text: `${ref.number}  ${path}${ref.label}` }
            }),
            svg: (workbenchFlow || sequence || notation === 'state') && svgElement ? svgElement.outerHTML : svg,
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
  }, [chart, renderedChart, diagramId, theme, useFlowchartHtmlLabels, detailedFlowchart, printSize, reserveInteractionSpace, workbenchFlow, stateDiagram, linkSignature, fanOutSignature, fanOutViewport, readSourceConnections, notation])

  // 换方向或主题会替换整幅 SVG。先绑定新端点，图例才能把原选择应用到新线条。
  useLayoutEffect(() => {
    if (renderState.chart !== chart || (!interactiveNodes?.length && !connectionLegend)) {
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
      selectedId,
      {
        edges: interactiveEdges?.length ? interactiveEdges : connectionLegend?.edges,
        onInspect: inspect,
        selectableWires: Boolean(connectionLegend && connectionLegend.mode !== 'readonly'),
        endpoints: connectionLegend?.nodes,
      }
    )
  }, [
    chart,
    renderState,
    interactiveNodes,
    interactiveEdges,
    connectionLegend,
    inspect,
    selectedId,
    onNodeSelect,
    preserveReadingZoom,
    restoreDefaultZoom,
    fullscreenOpen,
    getFullscreenNodeAction,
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
      downloadMermaidSvg(renderState.svg, displayLabel, theme, renderState.references)
      setExportFailed(false)
    } catch {
      setExportFailed(true)
    }
  }

  const switchLayout = () => {
    if (!fullscreenOpen && !fanOutSignature) {
      setInlineViewportHeight(viewportRef.current?.clientHeight)
    }
    restoreDefaultZoom()
    setDirection(nextDirection)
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

  // 打印和首次测量只挂载图纸。交互画布的工具栏和图例区同时出现。
  const interactive = !printSize && Boolean(svg || suppliedLegend || nodeLegend)
  const Surface = interactive ? ConnectionSurface : React.Fragment
  const surfaceProps = interactive ? {
    legendExtra: nodeLegend,
    legendItems: renderState.legendItems,
    selectedEdgeKey: selectedEdge?.key,
    intrinsicWidth: fanOutSignature ? undefined : renderState.intrinsicWidth,
    preserveNaturalWidth: Boolean(sourceLegend),
  } : {}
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
      data-mermaid-workbench-flow={workbenchFlow || undefined}
      data-mermaid-direction={activeDirection || undefined}
      data-mermaid-fullscreen={fullscreenOpen ? 'true' : 'false'}
      data-mermaid-native-size={naturalSize || undefined}
      data-mermaid-zoom-mode={zoomMode}
      popover={fullscreenOpen ? 'manual' : undefined}
      aria-busy={diagramStatus === 'loading'}
      role={fullscreenOpen ? 'dialog' : undefined}
      aria-modal={fullscreenOpen ? overlay?.enabled ? 'false' : 'true' : undefined}
      aria-label={fullscreenOpen ? `${displayLabel}全屏查看` : undefined}
    >
      {diagramStatus === 'loading' ? (
        <div
          className={`erp-markdown-mermaid__loading${svg || fanOutSignature ? ' erp-markdown-mermaid__loading--overlay' : ''}`}
          role="status"
        >
          {`正在渲染 ${displayLabel}...`}
        </div>
      ) : null}
      {svg || fullscreenOpen || (fanOutSignature && !renderFailed) ? (
        <>
          {fullscreenOpen && !interactive && (
            <Button onClick={closeFullscreen}>退出全屏</Button>
          )}
          {interactive && (
            <div
              className="erp-markdown-mermaid__toolbar"
              aria-label={`${displayLabel}工具`}
            >
              {toolbarAction}
              <ViewControls
                label={displayLabel}
                heading={heading}
                sourceType={renderState.diagramType}
                zoom={zoom}
                zoomMode={zoomMode}
                readingCanvas={canvasRef}
                readingViewport={viewportRef}
                drawing={svg}
                minZoom={MERMAID_ZOOM.min}
                maxZoom={MERMAID_ZOOM.max}
                onFit={fitToView}
                nextLayoutDirection={nextDirection}
                fixedLayoutReason={nextDirection ? undefined : '此图按图源固定方向阅读'}
                onSwitchLayout={switchLayout}
                onZoom={(scale) => setNextZoom(scale, { mode: naturalSize ? 'reading' : 'manual' })}
                onReset={() => setNextZoom(MERMAID_ZOOM.defaultValue, { mode: 'reset' })}
                exportAction={{ onClick: exportSvg, disabled: !canExport }}
                fullscreen={fullscreenOpen}
                fullscreenButtonRef={fullscreenOpen ? fullscreenExitRef : fullscreenOpenRef}
                onFullscreen={fullscreenOpen ? closeFullscreen : openFullscreen}
                disabled={!svg}
              />
              {canExport && exportFailed ? (
                <div className="erp-markdown-mermaid__error" role="alert">SVG 导出失败，请重试。</div>
              ) : null}
            </div>
          )}
          <Surface {...surfaceProps}>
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
              onScroll={() => setInspection(retainFocusedInspection)}
            >
              <div
                ref={canvasRef}
                className="erp-markdown-mermaid__canvas"
                data-mermaid-zoom={zoomPercent}
                style={{
                  '--mermaid-zoom': zoom,
                  '--mermaid-intrinsic-width':
                    Number.isFinite(canvasWidth) && canvasWidth > 0 ? `${canvasWidth}px` : undefined,
                }}
                // Mermaid returns the rendered SVG; securityLevel=strict is set above.
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </Surface>
          {renderState.references?.length > 0 && (
            <div className="erp-markdown-mermaid__references" aria-label="连线说明">
              {renderState.references.map(({ id, text }) => {
                const edge = interactiveEdges?.find((item) => item.id === id)
                return edge?.selectId && onNodeSelect ? (
                  <Button key={id} aria-pressed={selectedNodeId === edge.selectId} onClick={() => onNodeSelect(edge.selectId)}>
                    {text}
                  </Button>
                ) : <span key={id}>{text}</span>
              })}
            </div>
          )}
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
            {showSourceOnError ? `${displayLabel}渲染失败，已保留源码：${renderState.error}` : `${displayLabel}渲染失败。`}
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
      <ConnectionProvider legend={sourceLegend}>{diagram}</ConnectionProvider>
    </>
  )
}
/* eslint-enable react/no-danger */
