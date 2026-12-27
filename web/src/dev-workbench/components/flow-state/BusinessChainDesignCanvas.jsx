import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Button, Space, Splitter } from 'antd'
import { deferSplitMeasure } from '@/common/components/layout/splitMeasure.mjs'
import { useSplitWidth, WorkspaceSplitter } from '@/common/components/layout/SplitDivider.jsx'
import { CONNECTIONS } from '@/common/components/diagram/diagramConnections.mjs'
import { ConnectionTarget, DiagramLegendLayout } from '@/common/components/diagram/DiagramConnections.jsx'
import { useDiagramLegendVisibility } from '@/common/components/diagram/useDiagramLegend.mjs'
import BusinessChainSymbol from './BusinessChainSymbol.jsx'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import {
  BUSINESS_CHAIN_ZOOM,
  INITIAL_BUSINESS_CHAIN_VIEW,
  businessChainLabelDetail,
  BusinessChainDesignViewport,
  BusinessChainDesignViewportControls,
} from './BusinessChainDesignViewport.jsx'
import BusinessChainDesignViewPanel from './BusinessChainDesignViewPanel.jsx'
import { inspectConnection } from '../../config/devBusinessComposition.mjs'
import { WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import {
  CHAIN_DESIGN_NODE_SIZE as size,
  CHAIN_DESIGN_TYPES,
  CHAIN_DESIGN_DOMAINS,
  assessBusinessChainConnection,
} from '../../config/devBusinessChainDesign.mjs'
import {
  CHAIN_DISPLAY_OPTIONS, businessChainNeighbors, businessChainNodeOutline,
  orientBusinessChainPoint, routeBusinessChainEdges,
} from '../../config/devBusinessChainDesignView.mjs'
import {
  expandBusinessChainMap,
  revealBusinessChainNode,
  focusBusinessChainMap,
} from '../../config/devBusinessChainMap.mjs'
import BusinessChainDesignDetails, {
  ChainBranchRelationDetails,
  ChainDesignEvidence,
  PurchaseChainRelationDetails,
} from './BusinessChainDesignDetails.jsx'
import { diagramBounds } from '@/common/components/diagram/diagramBounds.mjs'
import {
  businessChainStepLayer, businessChainHandoffs, businessChainLaneBands,
  arrangeBusinessChainOverview, businessChainReadingLabel, businessChainOverviewBands, fitBusinessChainBounds,
} from '../../config/devBusinessChainReading.mjs'
import { chainArrowKey, chainWireStyle } from '../../config/devBusinessChainLegend.mjs'
import { projectBusinessChainDrawing } from '../../config/devBusinessChainNotation.mjs'
import BusinessChainOverviewNeighbors from './BusinessChainOverviewNeighbors.jsx'
import { ChainPurposeDetails, ChainHandoffDetails } from './BusinessChainReadingDetails.jsx'
import BusinessChainLegend, { BusinessChainArrows, BusinessChainDataOutline } from './BusinessChainLegend.jsx'
import { useChainLegend } from './useChainLegend.mjs'
import BusinessChainEdgeLabel, { positionBusinessChainEdgeLabels } from './BusinessChainEdgeLabel.jsx'

// 图例与画布并排时仍须容纳节点详情，否则图例移到图下。
const MIN_READING_WIDTH = 820
// 用户固定纵排时优先留足同排阅读空间。自动方向沿用稳定的分栏阈值，避免切图时换行与转向互相触发。
const STAGE_READING_WIDTH = 960
const MIN_DETAIL_WIDTH = 382
const routeKind = (edge) => edge.loopDirection === 'return' ? 'exception' : edge.kind

// 结束事件的文字占用原节点位置，粗圆环贴着实际入线端口，横竖排和导出共用同一落点。
function endEventPosition(node, port) {
  if (!port) return null
  const x = port.x - node.x
  const y = port.y - node.y
  const side = x === 0 ? 'left' : x === size.width ? 'right' : y === 0 ? 'top' : 'bottom'
  const center = (offset, length) => offset === 0 ? 12.6 : offset === length ? length - 12.6 : offset
  return { side, left: center(x, size.width), top: center(y, size.height) }
}

function CanvasCard({ title, subtitle, compactNode, onBack, onClose, actions, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => { ref.current?.focus({ preventScroll: true }) }, [])
  return (
    <section ref={ref} tabIndex={-1} role="dialog" aria-label={title} className="erp-chain-design__card" data-compact-node={compactNode || undefined}>
      <header>
        {onBack && <Button onClick={onBack} aria-label="返回上一项">返回</Button>}
        <div className="erp-chain-design__card-title">
          <h2 className="erp-flow-explorer__node-heading">{title}</h2>
          {subtitle ? <small className="erp-chain-design__card-subtitle">{subtitle}</small> : null}
        </div>
        <Button aria-label="关闭画布说明" onClick={onClose}>关闭</Button>
      </header>
      <div className="erp-chain-design__card-body">{children}</div>
      {actions ? <footer className="erp-chain-design__card-actions">{actions}</footer> : null}
    </section>
  )
}

export default function BusinessChainDesignCanvas({
  ViewControls,
  libraryVisible,
  setLayout,
  resultTriggerId,
  fullscreen,
  toggleFullscreen,
  fullscreenButtonRef,
  actionReview,
  exportAction,
  map,
  composition,
  projected,
  handoffView,
  overviewNeighbors,
  setOverviewNeighbors,
  overviewReturn,
  viewMode,
  setViewMode,
  catalog,
  library,
  draft,
  change,
  selection,
  setSelection,
  notice,
  setNotice,
  camera,
  cameraScope,
  cameraRestore,
  viewportSize,
  onViewportSizeChange,
  onNavigate,
  onBack,
  onNavigateChain,
  layers,
  layout,
  direction,
  readingSingleChain,
  layerSummary,
  widthReadingHint,
  setReadingOptions,
}) {
  const viewport = useRef(null)
  const focusTrigger = useRef(null)
  const neighborTrigger = useRef(null)
  const neighborPanel = useRef(null)
  const restoredOverview = useRef(null)
  const restoredMode = useRef(null)
  const restoredCamera = useRef(null)
  const sidebarReveal = useRef(null)
  const previousScope = useRef(null)
  const previousSceneViewport = useRef(null)
  const previousDraft = useRef(draft)
  const previousFullscreen = useRef(fullscreen)
  const scopedViews = useRef(new Map())
  const closingNeighbor = useRef(null)
  const neighborReveal = useRef(null)
  const panTarget = useRef(null)
  const surface = useRef(null)
  const gesture = useRef(null)
  const suppressNeighborTap = useRef(false)
  const [focusedRelation, setFocusedRelation] = useState(null)
  const [tracedEdge, setTracedEdge] = useState(null)
  const [panning, setPanning] = useState(false)
  const [highlightPath, setHighlightPath] = useState(null)
  const canvasArea = useRef(null)
  // 画布按比例记忆，检查区给两个交接节点及其类型留出同排空间。窄栏只切换可见区域。
  const diagramWidth = useSplitWidth({
    initial: 64,
    min: 40,
    max: 100 - MIN_DETAIL_WIDTH / (viewportSize.fullWidth || 1000) * 100,
    step: 1,
    storageKey: 'plush_dev_chain_diagram_percent',
  })
  const narrow = (viewportSize.fullWidth || 1000) < MIN_READING_WIDTH
  const showDetails = Boolean(selection && !selection.highlightOnly)
  const inspectorOnly = showDetails && narrow
  const readingNodeDetails = map.chainKey !== 'all' && viewMode !== 'overview'
  // The read-only sidebar clips the scene without changing its layout size.
  const sceneWidth = viewportSize.fullWidth
  const sceneHeight = viewportSize.fullHeight
  const sceneViewport = useMemo(() => ({ width: sceneWidth, height: sceneHeight }), [sceneWidth, sceneHeight])
  // 后退到动作表时画布仍隐藏，沿用进入局部流程前的取景，不能用不可见的图元重算边界。
  const restoreReadingView = Boolean(cameraRestore?.actionChain) || cameraRestore?.kind === 'selection' || (
    cameraRestore?.kind === 'focus' ||
    (cameraRestore?.kind === 'chain' && Boolean(cameraRestore.selection?.relationOriginChainKey))
  )
  const restoredReadingSelection = restoreReadingView && cameraRestore.cameraScope === cameraScope && cameraRestore.selection === selection
  useEffect(() => { setHighlightPath(null) }, [selection?.nodeId])
  const { notation } = useDiagramLegendVisibility()
  if (notation !== CHAIN_DISPLAY_OPTIONS[viewMode].notation) throw new Error('业务链路的图形记法与展示粒度不一致')
  const overview = viewMode === 'overview'
  const [fitRequest, setFitRequest] = useState(null)
  const [neighborHeight, setNeighborHeight] = useState(0)
  const canvasLegendId = useId()
  const legendId = inspectorOnly ? undefined : canvasLegendId
  const neighborId = useId()
  const neighborKey = overviewNeighbors?.chainKey
  const neighborScale = useSyncExternalStore(
    camera.subscribe,
    useCallback(() => neighborKey ? camera.getZoomSnapshot().zoom : 1, [camera, neighborKey])
  )
  useLayoutEffect(() => {
    const area = viewport.current
    const outer = area.closest('.erp-chain-design__canvas-area')
    let disposed = false
    const measure = () => {
      // 搜索结果和图例调宽时保留原有布局，避免逐帧重算整条链路的投影。
      if (disposed || !outer.clientWidth || deferSplitMeasure(outer, measure)) return
      const next = { width: area.clientWidth, height: area.clientHeight, fullWidth: outer.clientWidth, fullHeight: outer.clientHeight }
      onViewportSizeChange((previous) => Object.keys(next).every((key) => next[key] === previous[key]) ? previous : next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(outer)
    measure()
    return () => {
      disposed = true
      observer.disconnect()
    }
  }, [onViewportSizeChange])
  useLayoutEffect(() => () => camera.discardPending(), [camera])
  const zoomTo = useCallback((next, { anchor, mode = 'manual', defer = false } = {}) => {
    const area = viewport.current
    const focus = anchor || {
      x: area.clientWidth / 2,
      y: area.clientHeight / 2,
    }
    camera.update((previous) => {
      const scale = Math.max(
        BUSINESS_CHAIN_ZOOM.min,
        Math.min(BUSINESS_CHAIN_ZOOM.max, typeof next === 'function' ? next(previous.scale) : next)
      )
      const ratio = scale / previous.scale
      return {
        ...previous,
        scale,
        mode,
        x: focus.x - (focus.x - previous.x) * ratio,
        y: focus.y - (focus.y - previous.y) * ratio,
      }
    }, { defer })
  }, [camera])
  useEffect(() => {
    const area = viewport.current
    const wheel = (event) => {
      event.preventDefault()
      if (gesture.current) return
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? area.clientHeight
            : 1
      if (event.ctrlKey || event.metaKey) {
        const rect = area.getBoundingClientRect()
        zoomTo((scale) => scale * Math.exp(-event.deltaY * unit * 0.002), {
          anchor: { x: event.clientX - rect.left, y: event.clientY - rect.top },
          defer: true,
        })
      } else {
        camera.update((previous) => ({
          ...previous,
          mode: 'manual',
          x:
            previous.x -
            (event.deltaX + (event.shiftKey ? event.deltaY : 0)) * unit,
          y: previous.y - (event.shiftKey ? 0 : event.deltaY) * unit,
        }), { defer: true })
      }
    }
    area.addEventListener('wheel', wheel, { passive: false })
    return () => area.removeEventListener('wheel', wheel)
  }, [zoomTo, camera])
  const arrow = useId().replaceAll(':', '')
  const { scopeSummary } = projected
  const { globalOverview, detailLayers, wholeMapDetails, listedHandoffs } = handoffView
  // 详情按原流程查，画布选中和焦点按合并后的节点定位。
  const canvasId = useCallback((id) => projected.visibleId?.get(id) ?? id, [projected])
  const selectedCanvasId = canvasId(selection?.nodeId)
  const drawing = useMemo(() => projectBusinessChainDrawing(projected, library, {
    scope: map.scope,
    mode: viewMode,
    layout,
    expandedNodes: map.expandedNodes,
    layers: detailLayers ? layers : undefined,
    selection: selection && { ...selection, nodeId: selectedCanvasId },
    pathIds: highlightPath?.map(canvasId) || [],
    viewportSize: sceneViewport,
    direction,
  }), [projected, library, map.scope, viewMode, layout, map.expandedNodes, detailLayers, layers, selection, selectedCanvasId, highlightPath, canvasId, sceneViewport, direction])
  const nextDirection = direction === 'TB' ? 'LR' : 'TB'
  const overviewWidth = overview ? sceneWidth : 0
  const reading = useMemo(() => overview
    ? arrangeBusinessChainOverview(drawing, library.overview, { viewportWidth: overviewWidth, direction })
    : drawing, [overview, drawing, library.overview, overviewWidth, direction])
  const nodeSize = reading.nodeSize || size
  const panelPosition = useMemo(() => {
    if (!neighborKey || !viewportSize.width) return null
    const oriented = reading.nodes.map((node) => ({ ...node, ...orientBusinessChainPoint(node, direction, nodeSize) }))
    const groups = businessChainOverviewBands(oriented, library.overview)
    const group = groups.find(({ chainKeys }) => chainKeys.includes(neighborKey))
    const insert = direction === 'LR'
    const bottom = insert ? group.y + group.height : Math.max(...oriented.map(({ y }) => y + nodeSize.height))
    return {
      x: group.x,
      y: bottom + 14,
      width: Math.min(680, Math.max(1, viewportSize.width - 32)),
      shift: insert ? neighborHeight / neighborScale + 26 : 0,
    }
  }, [neighborKey, viewportSize.width, reading.nodes, library, direction, nodeSize, neighborHeight, neighborScale])
  const graph = useMemo(() => panelPosition?.shift ? {
    ...reading,
    nodes: reading.nodes.map((node) => (
      node.y >= panelPosition.y ? { ...node, y: node.y + panelPosition.shift } : node
    )),
  } : reading, [reading, panelPosition])
  const itemFor = (id) =>
    graph.nodes.find((node) => node.id === id && node.summary) ||
    library.byId.get(id)
  const nodes = direction === 'TB'
    ? graph.nodes.map((node) => ({ ...node, ...orientBusinessChainPoint(node, direction, nodeSize) }))
    : graph.nodes
  const bands = layout === 'lanes' ? businessChainLaneBands(graph, library, direction) : []
  const overviewBands = globalOverview ? businessChainOverviewBands(nodes, library.overview) : []
  const neighborRelations = useMemo(() => neighborKey ? businessChainHandoffs(catalog, neighborKey) : [], [catalog, neighborKey])
  const neighborRelation = neighborRelations.find(({ key }) => key === overviewNeighbors?.relationKey)
  const sectionFrames = (reading.sections || []).map(({ key, label, frame }) => {
    const { x, y } = orientBusinessChainPoint(frame, direction)
    const end = orientBusinessChainPoint({ x: frame.x + frame.width, y: frame.y + frame.height }, direction)
    return { key, label, x, y, width: end.x - x, height: end.y - y }
  })
  const stageTitles = (reading.stageCaptions || []).map((entry) => ({
    ...entry,
    ...orientBusinessChainPoint(entry, direction),
    width: 100,
    height: 20,
  }))
  const nodeLayers = useMemo(() => new Map(graph.nodes.filter((node) => !node.summary)
    .map(({ id }) => [id, businessChainStepLayer(library.byId.get(id), library)])), [graph.nodes, library])
  const routes = useMemo(() => routeBusinessChainEdges(graph, direction), [graph, direction])
  const incomingPorts = new Map(routes.map((route) => [route.to, route.segments.at(-1).end]))
  const layoutRouteLabels = useCallback((element) => positionBusinessChainEdgeLabels(element, routes), [routes])
  const sharedNodes = new Map(graph.nodes.filter((node) => node.sourceIds?.length > 1).map((node) => [node.id, node.sourceIds]))
  const width = Math.max(
    720,
    ...nodes.map((node) => node.x + nodeSize.width + 60),
    panelPosition ? panelPosition.x + panelPosition.width / neighborScale : 0
  )
  const height = Math.max(
    440,
    ...nodes.map((node) => node.y + nodeSize.height + 80),
    ...routes.flatMap((edge) => edge.segments.map(({ start, end }) => Math.max(start.y, end.y) + 40)),
    panelPosition ? panelPosition.y + neighborHeight / neighborScale + 16 : 0
  )
  const panelVisible = Boolean(panelPosition)
  const revealNeighborControl = useCallback((target, keepZoomMode = false) => {
    const area = viewport.current.getBoundingClientRect()
    const box = target.getBoundingClientRect()
    const dx = Math.max(0, area.left + 8 - box.left) + Math.min(0, area.right - 8 - box.right)
    const dy = Math.max(0, area.top + 8 - box.top) + Math.min(0, area.bottom - 8 - box.bottom)
    if (dx || dy) camera.update((view) => ({ ...view, x: view.x + dx, y: view.y + dy, mode: keepZoomMode ? view.mode : 'manual' }))
  }, [camera])
  useLayoutEffect(() => {
    const details = neighborPanel.current?.querySelector('[data-neighbor-selection]')
    if (neighborRelation && details) revealNeighborControl(details)
  }, [neighborRelation, revealNeighborControl])
  useLayoutEffect(() => {
    const panel = neighborPanel.current
    if (!panel) return
    const measure = () => setNeighborHeight(panel.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [panelVisible])
  useLayoutEffect(() => {
    if (!panelPosition) {
      neighborReveal.current = null
      return
    }
    if ((cameraRestore && cameraRestore !== restoredMode.current) || (overviewReturn && overviewReturn !== restoredOverview.current)) return
    const previous = neighborReveal.current
    if (previous?.chainKey === neighborKey && previous.direction === direction) return
    neighborReveal.current = { chainKey: neighborKey, direction }
    if (previous?.chainKey === neighborKey) {
      const panel = neighborPanel.current
      revealNeighborControl(panel.querySelector('[data-neighbor-selection]') || panel.querySelector('header'))
      return
    }
    camera.update((view) => {
      const left = panelPosition.x * view.scale
      const top = panelPosition.y * view.scale
      const visibleHeight = Math.min(180, Math.max(76, viewportSize.height - 84))
      return {
        ...view,
        mode: 'manual',
        x: Math.max(12 - left, Math.min(view.x, viewportSize.width - 12 - panelPosition.width - left)),
        y: Math.max(12 - top, Math.min(view.y, viewportSize.height - visibleHeight - top)),
      }
    })
    neighborPanel.current?.querySelector('[data-close-overview-neighbors]')?.focus({ preventScroll: true })
  }, [panelPosition, neighborKey, direction, viewportSize, cameraRestore, overviewReturn, camera, revealNeighborControl])
  const legend = useChainLegend(surface, cameraScope, selection?.edgeKey, revealNeighborControl, routes)
  const emphasizeWires = legend.hits.length > 0
  const close = () => {
    const id = canvasId(selection?.nodeId || selection?.anchorId || selection?.to)
    const returnToNode = selection?.anchorId && selection.from
    if (returnToNode) {
      setSelection({ nodeId: selection.anchorId, shared: selection.anchorShared, highlightOnly: selection.anchorHighlightOnly })
      if (selection.anchorHighlightOnly) {
        requestAnimationFrame(() => surface.current?.querySelector(`[data-design-node="${CSS.escape(id)}"] button`)?.focus({ preventScroll: true }))
      }
      return
    }
    // 关闭资料保留画布选中项。再次按 Esc 才取消高亮。
    setSelection(showDetails && selectedOnCanvas && !selection.detailsOnly
      ? { nodeId: selection.nodeId, shared: sharedNodes.has(selection.nodeId), highlightOnly: true }
      : null)
    if (selection?.edgeKey) {
      const { edgeKey } = selection
      requestAnimationFrame(() => surface.current?.querySelector(`[data-design-edge-key="${CSS.escape(edgeKey)}"]`)?.focus({ preventScroll: true }))
      return
    }
    if (selection?.detailsOnly && resultTriggerId.current) {
      const triggerId = resultTriggerId.current
      const document = viewport.current.ownerDocument
      requestAnimationFrame(() => document.getElementById(triggerId)?.focus({ preventScroll: true }))
      return
    }
    if (id) {
      // The narrow inspector hides the canvas until the close has rendered.
      requestAnimationFrame(() => surface.current?.querySelector(`[data-design-node="${CSS.escape(id)}"] button`)?.focus({ preventScroll: true }))
    }
  }
  const clearInteraction = useCallback(() => {
    const active = gesture.current
    gesture.current = null
    if (active?.kind === 'pan') camera.flush()
    setPanning(false)
  }, [camera])
  const cancel = () => {
    clearInteraction()
    setSelection(null)
  }
  const fit = (mode, { resetEmpty = false } = {}) => {
    if (!nodes.length) {
      if (resetEmpty) camera.update(INITIAL_BUSINESS_CHAIN_VIEW)
      return
    }
    const area = viewport.current
    const fitSize = !area.clientWidth
      ? sceneViewport : { width: area.clientWidth, height: area.clientHeight }
    if (!fitSize.width || !fitSize.height) {
      camera.update({ ...INITIAL_BUSINESS_CHAIN_VIEW, mode })
      return
    }
    const bounds = [...nodes.map((node) => ({ ...node, ...nodeSize })), ...bands, ...overviewBands, ...sectionFrames, ...stageTitles]
    const lines = surface.current.querySelector(':scope > .erp-chain-design__lines')
    const reserve = []
    const labels = []
    // 适配宽度时连线和旁注已经计入边界，顶部只需保留少量空白。
    const padding = mode === 'fit-width' ? 10 : wholeMapDetails ? 16 : 28
    const marker = lines.querySelector('[data-design-arrow]')
    const markerReach = Math.hypot(marker.markerWidth.baseVal.value, marker.markerHeight.baseVal.value)
    // The parent box contains transformed pills and leaders. SVG markers need their own extent.
    for (const relation of lines.querySelectorAll('[data-design-edge]')) {
      const path = relation.querySelector('.erp-chain-design__edge')
      bounds.push(path.getBBox())
      if (relation.hasAttribute('data-continuation')) bounds.push(relation.getBBox())
      const label = relation.querySelector('[data-readable-label]')
      if (label) {
        const box = relation.getBBox()
        reserve.push(box)
        if (!relation.hasAttribute('data-contextual-label') || label.checkVisibility({ visibilityProperty: true })) {
          labels.push({ box, callout: relation.hasAttribute('data-edge-callout') })
        }
      }
      if (!path.hasAttribute('marker-end')) continue
      const { x, y } = path.getPointAtLength(path.getTotalLength())
      const strokeWidth = Number.parseFloat(area.ownerDocument.defaultView.getComputedStyle(path).strokeWidth)
      const radius = markerReach + strokeWidth / 2
      reserve.push({ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius })
    }
    // Fit against the target detail level. Resetting from 100% must give the same
    // center as the first fit, even when the overview hides most of its captions.
    const fitBounds = (detail) => {
      const shown = labels.filter(({ callout }) => detail === 'full' || (detail === 'inline' && !callout))
      const visible = [...bounds, ...shown.map(({ box }) => box)]
      const frame = diagramBounds(visible.map(({ x, y, width, height }) => ({ left: x, top: y, right: x + width, bottom: y + height })))
      // Mirror extra clearance so hover captions and arrowheads fit without shifting the center.
      const reflected = reserve.map(({ x, y, width, height }) => ({
        x: frame.left + frame.right - x - width, y: frame.top + frame.bottom - y - height, width, height,
      }))
      return fitBusinessChainBounds([...visible, ...reserve, ...reflected], fitSize, mode, padding)
    }
    let view = fitBounds('full')
    if (businessChainLabelDetail(wholeMapDetails, view.scale) === 'inline') view = fitBounds('inline')
    if (businessChainLabelDetail(wholeMapDetails, view.scale) === 'structure') view = fitBounds('structure')
    camera.update({ ...view, fitSize })
  }
  const chooseFit = (mode) => {
    // A reading pane is still useful after fitting. Measure the visible canvas beside it.
    if (readingNodeDetails && !narrow && selection) clearInteraction()
    else cancel()
    if (neighborKey) dismissNeighbors(false)
    setFitRequest({ mode, scope: cameraScope })
    setNotice(mode === 'fit-width' ? '已适配宽度，滚轮可上下查看。' : '已显示全图。')
  }
  const fitRef = useRef(fit)
  const previousRequest = useRef(null)
  useLayoutEffect(() => {
    fitRef.current = fit
  })
  const restoreCameraSnapshot = useCallback((view) => {
    const window = viewport.current.ownerDocument.defaultView
    // The controls and splitter can finish resizing after navigation.
    restoredCamera.current = { scope: cameraScope, draft, view, width: window.innerWidth, height: window.innerHeight }
    camera.update(view)
  }, [camera, cameraScope, draft])
  const keepRestoredCamera = useCallback(() => {
    const restored = restoredCamera.current
    if (!restored || restored.scope !== cameraScope || restored.draft !== draft || restored.view !== camera.getView()) return false
    const window = viewport.current.ownerDocument.defaultView
    return window.innerWidth === restored.width && window.innerHeight === restored.height
  }, [camera, cameraScope, draft])
  useLayoutEffect(() => {
    const requested = fitRequest?.scope === cameraScope && fitRequest !== previousRequest.current ? fitRequest : null
    previousRequest.current = fitRequest
    const fullscreenChanged = previousFullscreen.current !== fullscreen
    previousFullscreen.current = fullscreen
    // 窗口调宽会触发自动换层、转向。此时仍在阅读同一份图，应延续主动选择的适配方式。
    const resizing = previousSceneViewport.current !== sceneViewport && previousDraft.current === draft
    previousSceneViewport.current = sceneViewport
    previousDraft.current = draft
    const scopeChanged = previousScope.current !== cameraScope
    if (scopeChanged) {
      if (previousScope.current && !neighborKey) scopedViews.current.set(previousScope.current, camera.getView())
      previousScope.current = cameraScope
    }
    const restore = (view) => {
      if (view?.mode === 'manual' || (view && neighborKey)) camera.update(view)
      else fitRef.current(view?.mode ?? INITIAL_BUSINESS_CHAIN_VIEW.mode, { resetEmpty: true })
    }
    if (cameraRestore && cameraRestore !== restoredMode.current) {
      restoredMode.current = cameraRestore
      if (cameraRestore.cameraScope === cameraScope) {
        if (neighborKey) neighborReveal.current = { chainKey: neighborKey, direction }
        if (restoreReadingView) {
          restoreCameraSnapshot(cameraRestore.view)
          if (cameraRestore.kind === 'focus') focusTrigger.current?.focus({ preventScroll: true })
        } else restore(cameraRestore.view)
        return
      }
    }
    if (closingNeighbor.current) {
      const { view, trigger } = closingNeighbor.current
      closingNeighbor.current = null
      if (view) restoreCameraSnapshot(view)
      else restore(view)
      trigger?.focus({ preventScroll: true })
      if (trigger) {
        requestAnimationFrame(() => {
          if (trigger.isConnected && trigger === trigger.ownerDocument.activeElement) revealNeighborControl(trigger)
        })
      }
      return
    }
    if (requested) fitRef.current(requested.mode, { resetEmpty: true })
    else if (fullscreenChanged && !neighborKey) fitRef.current(INITIAL_BUSINESS_CHAIN_VIEW.mode, { resetEmpty: true })
    else if (scopeChanged && !neighborKey) {
      const view = camera.getView()
      restore(resizing && view.mode !== 'manual' ? view : scopedViews.current.get(cameraScope))
    } else if (!neighborKey && !keepRestoredCamera() && camera.getView().mode !== 'manual') restore(camera.getView())
  }, [draft, fullscreen, libraryVisible, fitRequest, cameraScope, direction, camera, cameraRestore, neighborKey, revealNeighborControl, restoreReadingView, restoreCameraSnapshot, keepRestoredCamera, sceneViewport])
  useLayoutEffect(() => {
    if ((!overview && !overviewReturn?.opener?.sectionKey) || !overviewReturn || overviewReturn === restoredOverview.current || (neighborKey && !panelVisible)) return
    restoredOverview.current = overviewReturn
    if (overviewReturn.cameraScope === cameraScope) {
      if (neighborKey) neighborReveal.current = { chainKey: neighborKey, direction }
      restoreCameraSnapshot(overviewReturn.view)
    }
    requestAnimationFrame(() => {
      if (previousScope.current !== cameraScope) return
      const { opener } = overviewReturn
      const control = opener?.sectionKey
        ? surface.current?.querySelector(`[data-chain-section-trigger="${CSS.escape(opener.sectionKey)}"]`)
        : opener?.cardKey
          ? surface.current?.querySelector(`[data-design-node="map:${CSS.escape(opener.cardKey)}"] .erp-chain-design__node-body`)
          : neighborPanel.current?.querySelector('[data-close-overview-neighbors]')
      if (control) {
        control.focus({ preventScroll: true })
        if (!opener?.sectionKey) revealNeighborControl(control)
      }
    })
  }, [overview, overviewReturn, cameraScope, camera, neighborKey, direction, panelVisible, restoreCameraSnapshot, revealNeighborControl])
  const pan = (event) => {
    if (event.button !== 0 && event.button !== 1) return
    suppressNeighborTap.current = false
    const neighborAction = event.target.closest('.erp-chain-design__neighbors button')
    const waitForMovement = event.pointerType === 'touch' && Boolean(neighborAction)
    if (
      event.button === 0 &&
      (event.target.closest('[data-design-node], [data-design-edge]') || (neighborAction && !waitForMovement))
    ) {
      return
    }
    gesture.current = {
      kind: 'pan',
      start: { x: event.clientX, y: event.clientY },
      original: camera.getView(),
      waitForMovement,
    }
    if (waitForMovement) return
    event.preventDefault()
    setPanning(true)
    panTarget.current.focus({ preventScroll: true })
    viewport.current.setPointerCapture(event.pointerId)
  }
  const inspect = (id) => setSelection({
    nodeId: id,
    shared: sharedNodes.has(id),
    highlightOnly: !showDetails || !selection.nodeId,
  })
  const move = (event) => {
    const active = gesture.current
    if (!active) return
    const dx = event.clientX - active.start.x
    const dy = event.clientY - active.start.y
    if (!active.moved) {
      if (active.waitForMovement && Math.hypot(dx, dy) < 6) return
      if (!dx && !dy) return
      if (active.waitForMovement) {
        viewport.current.setPointerCapture(event.pointerId)
        setPanning(true)
      }
    }
    active.moved = true
    camera.update({
      ...active.original,
      mode: 'manual',
      x: active.original.x + dx,
      y: active.original.y + dy,
    }, { defer: true })
  }
  const up = (event) => {
    const active = gesture.current
    if (!active) return
    gesture.current = null
    if (viewport.current.hasPointerCapture(event.pointerId)) {
      viewport.current.releasePointerCapture(event.pointerId)
    }
    suppressNeighborTap.current = active.waitForMovement && active.moved
    camera.flush()
    setPanning(false)
  }
  const assessment =
    selection?.from && !selection.summary
      ? assessBusinessChainConnection(library, selection.from, selection.to)
      : null
  const connection = assessment && inspectConnection(library, selection.from, selection.to, assessment)
  const selectedSummary =
    selection?.chainKey &&
    library.chains.find(({ value }) => value === selection.chainKey)
  const selectedNode = library.byId.get(selection?.nodeId)
  const inspectRelatedNode = (nodeId) => {
    const anchorId = selection.nodeId || selection.to
    setSelection({ nodeId, anchorId })
    if (overview) {
      change(focusBusinessChainMap(draft, library, nodeId))
    } else if (!nodes.some((node) => node.id === canvasId(nodeId))) {
      // 先由阅读历史保存原取景。补出目标时只平移到可见区，避免整张图突然缩小。
      camera.update((view) => ({ ...view, mode: 'manual' }))
      change(revealBusinessChainNode(draft, library, anchorId, nodeId))
    }
    setNotice('')
  }
  const selectedBranch = assessment?.relation?.branchLabel ? assessment.relation : null
  const loadedNode =
    !selection?.shared && selectedNode && map.visibleIds.includes(selectedNode.id)
  const focusCandidate = canvasId(selection?.nodeId || selection?.anchorId)
  const selectedOnCanvas = nodes.some((node) => node.id === selectedCanvasId)
  const focusId = selection?.chainKey
    ? nodes.some((node) => node.id === `map:${selection.chainKey}`) ? `map:${selection.chainKey}` : null
    : nodes.some((node) => node.id === focusCandidate) ? focusCandidate : null
  const directEdges = graph.edges.filter((edge) => edge.from === focusId || edge.to === focusId)
  const selectedReadingEdge = readingSingleChain && graph.edges.find((edge) => edge.key === selection?.edgeKey)
  const linkedRoute = routes.find((edge) => edge.continuation && edge.key === selection?.edgeKey)
  const locateConnection = (id) => {
    const card = surface.current.querySelector(`[data-design-node="${CSS.escape(id)}"]`)
    if (card) revealNeighborControl(card)
  }
  const nearby = new Set([
    focusId,
    ...directEdges.flatMap((edge) => [edge.from, edge.to]),
    ...(selectedReadingEdge ? [selectedReadingEdge.from, selectedReadingEdge.to] : []),
  ])
  useLayoutEffect(() => {
    const before = camera.getView()
    const previous = sidebarReveal.current
    const restorable = previous?.scope === cameraScope && previous.adjusted === before ? previous : null
    sidebarReveal.current = restorable
    if (!showDetails) {
      const view = restorable?.original ?? before
      const width = viewport.current.clientWidth
      if (width && map.scope !== 'local' && view.mode === 'fit-all' && view.fitSize && view.fitSize.width !== width) {
        fitRef.current(view.mode)
      } else if (restorable) camera.update(view)
      sidebarReveal.current = null
      return
    }
    if (restoredReadingSelection || !focusId || inspectorOnly || !viewportSize.width) return
    const control = surface.current.querySelector(`[data-design-node="${CSS.escape(focusId)}"] .erp-chain-design__node-body`)
    if (!control) return
    revealNeighborControl(control, true)
    const adjusted = camera.getView()
    if (adjusted !== before) sidebarReveal.current = { scope: cameraScope, original: restorable?.original || before, adjusted }
  }, [camera, cameraScope, map.scope, showDetails, restoredReadingSelection, focusId, inspectorOnly, viewportSize.width, revealNeighborControl])
  const overviewInGraph = Boolean(selection?.overview && graph.edges.some((edge) => edge.overview?.key === selection.overview.key))
  const traced = globalOverview && !selection && graph.edges.find((edge) => edge.key === tracedEdge)
  const emphasized = traced ? new Set([traced.from, traced.to]) : highlightPath ? new Set(highlightPath.map(canvasId)) : overviewInGraph
    ? new Set([`map:${selection.overview.fromChainKey}`, `map:${selection.overview.toChainKey}`]) : nearby
  const hasEmphasis = Boolean(traced || highlightPath || overviewInGraph || focusId || selectedReadingEdge)
  const neighborHighlights = new Set(neighborRelation
    ? [neighborRelation.fromChainKey, neighborRelation.toChainKey]
    : neighborKey ? [neighborKey] : [])
  const dismissNeighbors = (restoreView = true) => {
    const { originView } = overviewNeighbors
    const trigger = neighborTrigger.current?.isConnected
      ? neighborTrigger.current
      : surface.current.querySelector(`[data-overview-neighbors-trigger="${CSS.escape(neighborKey)}"]`)
    if (restoreView) closingNeighbor.current = { view: originView, trigger }
    setOverviewNeighbors(null)
  }
  const openNeighbors = (chainKey, trigger) => {
    if (neighborKey === chainKey) {
      dismissNeighbors()
      return
    }
    neighborTrigger.current = trigger
    cancel()
    setNotice('')
    setOverviewNeighbors({ chainKey, relationKey: null, originView: overviewNeighbors ? overviewNeighbors.originView : camera.getView() })
  }
  const cardActions = selectedSummary ? (
    map.chainKey !== selectedSummary.value
      ? <Button onClick={() => onNavigateChain(selectedSummary.value)}>只看这条链路</Button>
      : null
  ) : selection?.overview ? null : selection?.summary ? (
    <Button
      onClick={() => {
          const ids = selection.summary.paths.flatMap((path) =>
            path.flatMap((edge) => [edge.from, edge.to])
          )
          change((previous) => ({
            ...previous,
            map: {
              ...map,
              expandedNodes: [...new Set([...map.expandedNodes, ...ids])],
            },
          }))
          setSelection(null)
        }}
    >
      展开这段节点
    </Button>
  ) : selection?.shared ? null : selectedNode ? (
    <>
      {!selectedOnCanvas && loadedNode && viewMode !== 'overview' ? (
        <Button onClick={() => {
          change((previous) => ({ ...previous, map: { ...map, expandedNodes: [...new Set([...map.expandedNodes, selectedNode.id])] } }))
          setSelection({ nodeId: selectedNode.id })
        }}
        >展开此节点
        </Button>
      ) : null}
      <Button
        ref={focusTrigger}
        type="primary"
        onClick={() => {
          onNavigate(focusBusinessChainMap(draft, library, selectedNode.id), { nodeId: selectedNode.id })
        }}
      >
        聚焦此处
      </Button>
    </>
  ) : null
  const handleCanvasKeyDown = (event) => {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !event.currentTarget.contains(event.target)
    ) {
      return
    }
    if (
      event.key === 'Escape' &&
      (selection || panning)
    ) {
      event.preventDefault()
      if (selection && !panning) close()
      else cancel()
      return
    }
    if (event.key === 'Escape' && neighborKey) {
      event.preventDefault()
      dismissNeighbors()
    }
  }
  const focusedName = map.focusId && library.byId.get(map.focusId).label
  const scopeCount = globalOverview ? `${nodes.length} 条链路`
    : !draft.nodes.length ? '尚未加载链路'
      : scopeSummary ? `${scopeSummary.count} 步` : `${nodes.length} 个节点`
  const toolbar = (
    <WorkbenchToolbar
      className="erp-chain-design__toolbar erp-chain-design__canvas-bar"
      onKeyDown={(event) => {
        if (event.target.closest('.erp-chain-design__canvas-actions')) handleCanvasKeyDown(event)
      }}
    >
      <div className="erp-chain-design__toolbar-row erp-chain-design__reading-controls" role="group" aria-label="图形显示">
        <BusinessChainDesignViewPanel
          mode={viewMode}
          layout={layout}
          onModeChange={(value) => {
            cancel()
            setViewMode(value)
            setNotice('')
          }}
          onLayoutChange={setLayout}
        />
        {actionReview}
        <span className="erp-chain-design__scope-label erp-chain-design__scope-summary" role="status" aria-label="当前探索范围">
          {focusedName && <span className="erp-chain-design__scope-focus" title={focusedName}>局部 {focusedName}</span>}
          <span className="erp-chain-design__scope-count">{layerSummary ? `${layerSummary} · ${scopeCount}` : scopeCount}</span>
        </span>
        <div className="erp-chain-design__canvas-actions" role="group" aria-label="画布操作">
          <BusinessChainDesignViewportControls
            ViewControls={ViewControls}
            camera={camera}
            viewportSize={viewportSize}
            label="画布"
            heading={{ title: '业务链路' }}
            onFit={chooseFit}
            nextLayoutDirection={nextDirection}
            onSwitchLayout={() => {
              // The closed-panel camera will be fitted to the new direction.
              if (neighborKey) setOverviewNeighbors((previous) => previous && { ...previous, originView: null })
              setReadingOptions({ direction: nextDirection })
            }}
            onZoom={zoomTo}
            proportionalZoom
            onReset={() => zoomTo(1, { mode: 'reset' })}
            legendId={legendId}
            exportAction={exportAction}
            disabled={panning || inspectorOnly}
            fitDisabled={!nodes.length || inspectorOnly}
            fullscreen={fullscreen}
            onFullscreen={toggleFullscreen}
            fullscreenButtonRef={fullscreenButtonRef}
            fullscreenLabel="全屏探索"
            exitFullscreenLabel="退出全屏"
          />
        </div>
      </div>
    </WorkbenchToolbar>
  )
  const canvasStatus = focusedRelation || notice || (projected.adjustedOverlap && '保存的位置有重叠，当前视图已重新排布。')
  const canvas = (
    <div
      ref={canvasArea}
      className="erp-chain-design__canvas-area erp-connections__plot"
      onKeyDown={handleCanvasKeyDown}
    >
      <div role="status" className="erp-chain-design__canvas-status" hidden={!canvasStatus}>
        {canvasStatus}
      </div>
      <WorkspaceSplitter
        root={canvasArea}
        enabled={showDetails && !inspectorOnly}
        size={diagramWidth}
        label="调整链路图宽度"
        className="erp-chain-design__reading-split"
      >
        <Splitter.Panel className="erp-chain-design__diagram-panel" size={`${!showDetails ? 100 : inspectorOnly ? 0 : diagramWidth.value}%`} min={showDetails && !inspectorOnly ? '35%' : 0} resizable={showDetails && !inspectorOnly}>
          <BusinessChainDesignViewport
            ref={viewport}
            camera={camera}
            panTarget={panTarget}
            surface={surface}
            layoutRouteLabels={layoutRouteLabels}
            denseSections={wholeMapDetails}
            readingHint={widthReadingHint}
            width={width}
            height={height}
            className="erp-chain-design__viewport erp-diagram-canvas"
            role="region"
            aria-label="流程探索画布"
            data-view-mode={viewMode}
            data-chain-notation={notation}
            data-direction={direction}
            data-map-scope={map.scope}
            data-reading-layers={readingSingleChain ? layers.join(' ') : undefined}
            data-neighbors-open={neighborKey || undefined}
            data-panning={panning || undefined}
            onPointerDown={pan}
            onClickCapture={(event) => {
                if (event.detail && suppressNeighborTap.current && event.target.closest('.erp-chain-design__neighbors button')) {
                  suppressNeighborTap.current = false
                  event.preventDefault()
                  event.stopPropagation()
                }
              }}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={cancel}
            onLostPointerCapture={(event) => {
                if (event.target !== event.currentTarget) return
                if (gesture.current) cancel()
              }}
          >
            <>
              {!nodes.length && !projected.nodes.length ? (
                <div className="erp-chain-design__empty">
                  <strong>没有可显示的节点</strong>
                  <p>请重新选择流程范围。</p>
                  <Button onPointerDown={(event) => event.stopPropagation()} onClick={() => onNavigateChain('all')}>加载业务全流程地图</Button>
                </div>
            ) : null}
              {sectionFrames.map(({ key, label, x, y, width, height }) => (
                <div key={key} data-chain-section={key} data-domain="group" className="erp-chain-design__section-frame" style={{ left: x, top: y, width, height }}>
                  <button
                    type="button"
                    className="erp-chain-design__section-title"
                    data-chain-section-trigger={key}
                    aria-label={`查看单链：${label}`}
                    title={label}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => onNavigateChain(key, viewMode, { sectionKey: key })}
                  >
                    <strong>{label}</strong>
                  </button>
                </div>
                ))}
              {stageTitles.map(({ key, label, x, y }) => (
                <strong key={key} data-chain-stage-caption={key} className="erp-chain-design__stage-title" style={{ left: x, top: y }}>{label}</strong>
                ))}
              {bands.map((band) => <div key={JSON.stringify([band.chainKey, band.domain])} data-lane-chain={band.chainKey} className="erp-chain-design__lane" data-domain={band.domain} style={{ ...diagramDomainStyle(band.domain), left: band.x, top: band.y, width: band.width, height: band.height }}><strong>{CHAIN_DESIGN_DOMAINS[band.domain]}</strong></div>)}
              {overviewBands.map(({ key, label, domain, x, y, width, height }) => (
                <div key={key} data-overview-band={key} data-domain={domain} className="erp-chain-design__overview-band" style={{ ...diagramDomainStyle(domain), left: x, top: y, width, height }}>
                  <strong>{label}</strong>
                </div>
                ))}
              <svg
                className="erp-chain-design__lines"
                width={width}
                height={height}
                aria-label="视图关系"
              >
                <BusinessChainArrows id={arrow} routes={routes} />
                {routes.map((edge, index) => {
                const unknown = edge.kind === 'unknown'
                const styleKind = routeKind(edge)
                const condensed =
                  edge.paths.length > 1 || edge.paths[0]?.length > 1
                const direct = Boolean(focusId && [edge.from, edge.to].includes(focusId))
                const highlighted = traced ? traced.key === edge.key : highlightPath
                  ? edge.paths.some((path) => highlightPath.includes(path[0].from) && highlightPath.includes(path.at(-1).to))
                  : overviewInGraph ? selection.overview.key === edge.overview?.key
                    : direct || selectedReadingEdge?.key === edge.key
                const { label, caption, relation, cue } = businessChainReadingLabel(edge, readingNodeDetails ? library : null)
                const contextualLabel = readingNodeDetails && !cue && !edge.branchLabel && !edge.loopDirection && label.length > 6
                const name = `${itemFor(edge.from).label}${unknown ? ' 与 ' : ' → '}${itemFor(edge.to).label}`
                const condition = relation ? `${cue} · ${relation.detail}` : edge.overview?.label || label
                const description = edge.continuation
                  ? [`接续 ${edge.continuation.number}`, condition].filter(Boolean).join(' · ')
                  : condition
                const selected = selection?.edgeKey === edge.key || (!!edge.overview && selection?.overview?.key === edge.overview.key)
                const descriptionId = description ? `${arrow}-edge-description-${index}` : undefined
                const relationTitle = description ? `${name}：${description}` : name
                const selectEdge = () =>
                  setSelection(
                    edge.overview
                      ? { overview: edge.overview, edgeKey: edge.key }
                      : {
                          from: edge.paths[0]?.[0].from || edge.from,
                          to: edge.paths[0]?.at(-1).to || edge.to,
                          label,
                          edgeKey: edge.key,
                          ...(readingNodeDetails && direct ? {
                            anchorId: selection.nodeId || focusId,
                            anchorShared: selection.shared,
                            anchorHighlightOnly: selection.highlightOnly,
                          } : {}),
                          ...(condensed ? { summary: edge } : {}),
                        }
                  )
                return (
                  <ConnectionTarget
                    key={edge.key}
                    data-design-edge={styleKind}
                    data-design-edge-key={edge.key}
                    data-continuation={edge.continuation?.number}
                    data-selected={selected || undefined}
                    data-edge-from={edge.from}
                    data-edge-to={edge.to}
                    data-condensed={condensed || undefined}
                    data-relation-kind={edge.overview?.kind}
                    data-relation-cue={relation?.type}
                    data-wire-kind={edge.wireKind}
                    data-path-kind={edge.pathKind}
                    data-flow-origin={edge.flowOrigin}
                    style={chainWireStyle(edge.wireKind, edge.pathKind)}
                    data-highlighted={highlighted || undefined}
                    data-branch-emphasis={legend.wires.has(edge.key) || undefined}
                    data-direct-relation={(readingSingleChain && direct && !highlightPath) || undefined}
                    data-contextual-label={contextualLabel || undefined}
                    data-muted={
                      ((hasEmphasis || emphasizeWires) && !highlighted && !legend.wires.has(edge.key)) ||
                      undefined
                    }
                    aria-label={`查看连线：${name}`}
                    aria-describedby={descriptionId}
                    aria-pressed={selected}
                    onMouseEnter={() => {
                      legend.hover({ key: edge.key })
                      if (edge.overview) setTracedEdge(edge.key)
                    }}
                    onMouseLeave={() => {
                      legend.hover(null)
                      setTracedEdge(null)
                    }}
                    onFocus={(event) => {
                      if (event.target.matches(':focus-visible')) legend.hover({ key: edge.key })
                      if (edge.overview) setTracedEdge(edge.key)
                      setFocusedRelation(description ? relationTitle : null)
                    }}
                    onBlur={() => {
                      legend.hover(null)
                      setTracedEdge(null)
                      setFocusedRelation(null)
                    }}
                    onActivate={selectEdge}
                  >
                    <title>{relationTitle}</title>
                    {descriptionId ? <desc id={descriptionId}>{description}</desc> : null}
                    <path className="erp-chain-design__edge-hit" d={edge.d} />
                    <path
                      className="erp-chain-design__edge"
                      d={edge.d}
                      markerStart={edge.flowOrigin ? `url(#${arrow}-${edge.flowOrigin})` : undefined}
                      markerEnd={CONNECTIONS[edge.wireKind].undirected ? undefined : `url(#${arrow}-${chainArrowKey(edge.wireKind, edge.pathKind)})`}
                    />
                    {edge.continuation?.ports.map(({ x, y }, index) => (
                      <g key={index} className="erp-chain-design__continuation" transform={`translate(${x} ${y})`}>
                        <circle r="11" />
                        <text textAnchor="middle" dominantBaseline="central">{edge.continuation.number}</text>
                      </g>
                    ))}
                    <BusinessChainEdgeLabel routeKey={edge.key} outlet={edge.branchLabel}>{caption}</BusinessChainEdgeLabel>
                  </ConnectionTarget>
                )
              })}
              </svg>
              {nodes.map((node) => {
              const item = itemFor(node.id)
              const type = node.summary ? 'group' : item.type
              const outline = businessChainNodeOutline(type, item.terminal)
              const eventPosition = outline === 'end' ? endEventPosition(node, incomingPorts.get(node.id)) : null
              const overviewCard = node.summary
              const handoffs = overviewCard ? businessChainHandoffs(catalog, node.chainKey) : []
              const handoffCount = handoffs.length
              const outputs = handoffs.filter((edge) => edge.fromChainKey === node.chainKey)
              const cues = [...new Set((outputs.length ? outputs : handoffs).map((edge) => edge.readingLabel))]
              const activeChain = overviewCard && globalOverview && graph.edges.some((edge) => edge.from === node.id || edge.to === node.id)
              const exception = nodeLayers.get(node.id) === 'exception'
              const branchEndpoint = legend.nodes.has(node.id)
              const nodeDescription = exception ? '异常分支节点' : undefined
              const descriptionId = `${arrow}-${node.id}-description`
              const roleLabels = (item.roles || []).map((key) => library.roles.find((entry) => entry.value === key)?.label).filter(Boolean)
              return (
                <div
                  key={node.id}
                  className="erp-chain-design__node"
                  data-design-node={node.id}
                  data-domain={item.domain}
                  data-type={type}
                  data-node-outline={outline}
                  data-event-side={eventPosition?.side}
                  data-terminal={item.terminal || undefined}
                  data-overview-card={overviewCard || undefined}
                  data-connected-chain={activeChain || undefined}
                  data-exception-node={exception || undefined}
                  data-branch-endpoint={branchEndpoint || undefined}
                  data-reading-neighbor={(readingSingleChain && hasEmphasis && node.id !== focusId && emphasized.has(node.id)) || undefined}
                  data-dimmed={
                    ((hasEmphasis || emphasizeWires) && !branchEndpoint && !emphasized.has(node.id) && !(emphasizeWires && neighborHighlights.has(node.chainKey))) ||
                    undefined
                  }
                  data-selected={focusId === node.id || (overviewCard && neighborHighlights.has(node.chainKey)) || undefined}
                  data-overview-endpoint={(overviewCard && neighborRelation && neighborHighlights.has(node.chainKey)) || undefined}
                  style={{ ...diagramDomainStyle(item.domain), ...graph.nodeSize, left: node.x, top: node.y }}
                >
                  <button
                    type="button"
                    className="erp-chain-design__node-body"
                    aria-label={`查看${node.summary ? '步骤' : '节点'}：${item.label}`}
                    aria-pressed={!node.summary ? selectedCanvasId === node.id || (selection?.edgeKey && focusId === node.id) || false : undefined}
                    aria-describedby={nodeDescription ? descriptionId : undefined}
                    onClick={() => {
                      if (!node.summary) {
                        inspect(node.id)
                      } else if (node.chainKey === map.chainKey) {
                        cancel()
                        setViewMode('mainline')
                        setNotice('')
                      } else {
                        onNavigateChain(node.chainKey, undefined, { cardKey: node.chainKey })
                      }
                    }}
                  >
                    {['object', 'store'].includes(outline) && <BusinessChainDataOutline outline={outline} width={size.width} height={size.height} />}
                    {!overviewCard && (
                      <small className="erp-chain-design__node-type" style={eventPosition && { left: eventPosition.left, top: eventPosition.top }}>
                        <BusinessChainSymbol type={type} terminal={item.terminal} />
                        {outline !== 'end' && (
                          <span>
                            {[CHAIN_DESIGN_TYPES[type], roleLabels.length > 1 ? `${roleLabels.length} 个岗位` : roleLabels[0]].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </small>
                    )}
                    <strong>{item.label}</strong>
                    {overviewCard && (
                      <small className="erp-chain-design__outlets">
                        <BusinessChainSymbol type="group" />
                        {outputs.length ? '→ ' : '← '}{cues.length > 2 ? `${cues[0]}等 ${cues.length} 项` : cues.join(' · ')}
                      </small>
                    )}
                    {item.terminal || item.entry ? <small>{item.terminal ? (type === 'record' ? '终止记录' : '本次终止') : '链路入口'}</small> : null}
                  </button>
                  {nodeDescription && <span id={descriptionId} hidden>{nodeDescription}</span>}
                  {handoffCount > 0 ? (
                    <button
                      type="button"
                      className="erp-chain-design__overview-neighbors-button"
                      data-overview-neighbors-trigger={node.chainKey}
                      aria-label={`查看上下游（${handoffCount}）：${item.label}`}
                      aria-expanded={neighborKey === node.chainKey}
                      aria-controls={neighborKey === node.chainKey ? neighborId : undefined}
                      onClick={(event) => openNeighbors(node.chainKey, event.currentTarget)}
                    >
                      <b>上下游 {handoffCount}</b>
                      <span>入 {handoffCount - outputs.length} · 出 {outputs.length}</span>
                    </button>
                  ) : null}
                </div>
              )
            })}
              {panelPosition && (
              <BusinessChainOverviewNeighbors
                id={neighborId}
                panelRef={neighborPanel}
                style={{ left: panelPosition.x, top: panelPosition.y, width: panelPosition.width, transform: `scale(${1 / neighborScale})` }}
                chainKey={neighborKey}
                chainDefinitions={library.chainDefinitions}
                relations={neighborRelations}
                branchKeys={legend.peers.size ? legend.peers : null}
                relationKey={overviewNeighbors.relationKey}
                onRelation={(relationKey) => setOverviewNeighbors((previous) => ({ ...previous, relationKey }))}
                onClose={() => dismissNeighbors()}
                onFocus={revealNeighborControl}
              />
                )}
            </>
          </BusinessChainDesignViewport>
        </Splitter.Panel>
        <Splitter.Panel className="erp-chain-design__details-panel" size={`${!showDetails ? 0 : inspectorOnly ? 100 : 100 - diagramWidth.value}%`} min={showDetails ? inspectorOnly ? '100%' : MIN_DETAIL_WIDTH : 0} max={inspectorOnly ? '100%' : '60%'} resizable={showDetails && !inspectorOnly}>
          {showDetails ? (
            <CanvasCard
              key={selectedNode?.id || JSON.stringify(selection)}
              title={selectedSummary?.label || (selection.overview ? '链路衔接' : selectedNode?.label || '接入条件')}
              subtitle={selectedNode?.source.type === 'approval' ? `${CHAIN_DESIGN_DOMAINS[selectedNode.domain]} · ${CHAIN_DESIGN_TYPES[selectedNode.type]}` : undefined}
              compactNode={Boolean(selectedNode && selectedNode.source.type !== 'approval')}
              onBack={onBack}
              onClose={close}
              actions={cardActions}
            >
              {linkedRoute && (
                <Space wrap>
                  <strong>接续 {linkedRoute.continuation.number}</strong>
                  {!inspectorOnly && <Button onClick={() => locateConnection(linkedRoute.from)}>定位起点</Button>}
                  {!inspectorOnly && <Button onClick={() => locateConnection(linkedRoute.to)}>定位终点</Button>}
                </Space>
              )}
              {!selectedBranch && selection.label && <p>{selection.label}</p>}
              {selectedSummary ? (
                <ChainPurposeDetails
                  catalog={catalog}
                  chainKey={selectedSummary.value}
                  listedHandoffs={detailLayers && selectedSummary.value === map.chainKey ? listedHandoffs : undefined}
                  onRelation={(overview) => setSelection({ overview, relationOriginChainKey: selectedSummary.value })}
                />
          ) : selection.overview ? (
            <ChainHandoffDetails
              catalog={catalog}
              relation={selection.overview}
              originChainKey={selection.relationOriginChainKey}
            />
          ) : selection.summary ? (
            <>
              <p>这条线来自以下登记路径。</p>
              {selection.summary.paths.map((path, index) => {
                const arrival = path.at(-1)
                const relation = library.byPair.get(JSON.stringify([arrival.from, arrival.to]))
                const evidence = relation?.evidence
                return (
                  <React.Fragment key={index}>
                    <div className="erp-chain-design__related-path">
                      {(projected.salesAcceptance || wholeMapDetails) && (library.byId.get(path[0].from)?.variantLabel || library.byId.get(arrival.to)?.variantLabel)}
                      {[path[0].from, ...path.map((edge) => edge.to)].map(
                        (id, i) => (
                          <React.Fragment key={`${id}-${i}`}>
                            {i ? <span aria-hidden="true">↓</span> : null}
                            <Button
                              onClick={() => inspectRelatedNode(id)}
                            >
                              {library.byId.get(id).label}
                            </Button>
                          </React.Fragment>
                        )
                      )}
                    </div>
                    <PurchaseChainRelationDetails library={library} relation={relation} />
                    <ChainDesignEvidence evidence={evidence} />
                  </React.Fragment>
                )
              })}
            </>
          ) : selection.shared ? (
            sharedNodes.get(selectedNode.id).map((id) => (
              <section key={id} aria-label={library.byId.get(id).variantLabel}>
                <BusinessChainDesignDetails
                  catalog={catalog}
                  library={library}
                  entry={composition.get(id)}
                  onHighlight={setHighlightPath}
                />
                <Button onClick={() => onNavigate(focusBusinessChainMap(draft, library, id), { nodeId: id })}>
                  聚焦此流程
                </Button>
              </section>
            ))
          ) : selectedNode ? (
            <BusinessChainDesignDetails
              key={selectedNode.id}
              catalog={catalog}
              library={library}
              entry={composition.get(selectedNode.id)}
              onHighlight={setHighlightPath}
              onExpand={overview ? undefined : (direction) => {
                change((previous) => {
                  const next = expandBusinessChainMap(previous, library, selectedNode.id, direction)
                  const ids = businessChainNeighbors(library, selectedNode.id, direction)
                    .map((edge) => direction === 'upstream' ? edge.from : edge.to)
                  return { ...next, map: { ...next.map, expandedNodes: [...new Set([...next.map.expandedNodes, selectedNode.id, ...ids])] } }
                })
                setNotice('已显示直接关系，可用「适应全图」查看。')
              }}
            />
          ) : selectedBranch ? (
            <ChainBranchRelationDetails
              catalog={catalog}
              library={library}
              relation={selectedBranch}
              onInspect={inspectRelatedNode}
            />
          ) : (
            <>
              <p>
                <strong>
                  {library.byId.get(selection.from).label} →{' '}
                  {library.byId.get(selection.to).label}
                </strong>
              </p>
              <p data-connection-status={assessment.status} data-connection-kind={connection.kind}>
                <strong>{connection.label}</strong> {connection.reason}
              </p>
              <PurchaseChainRelationDetails library={library} relation={assessment.relation} />
              <ChainDesignEvidence evidence={assessment.relation?.evidence} />
            </>
          )}
            </CanvasCard>
      ) : null}
        </Splitter.Panel>
      </WorkspaceSplitter>
    </div>
  )
  return (
    <>
      {toolbar}
      <DiagramLegendLayout
        className="erp-chain-design__drawing"
        legendId={legendId}
        scope="business-chain"
        minPlotWidth={widthReadingHint && draft.presentation?.direction === 'TB' && draft.presentation.layout === 'flow' ? STAGE_READING_WIDTH : MIN_READING_WIDTH}
        onKeyDown={legend.onKeyDown}
        plot={canvas}
      >
        <BusinessChainLegend controls={legend} />
      </DiagramLegendLayout>
    </>
  )
}
