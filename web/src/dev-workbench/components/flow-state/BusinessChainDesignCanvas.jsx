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
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { deferSplitMeasure } from '@/common/components/layout/splitMeasure.mjs'
import { useSplitWidth, WorkspaceSplitter } from '@/common/components/layout/SplitDivider.jsx'
import { continuationBoxes } from '@/common/components/diagram/wireRouting.mjs'
import { CONNECTIONS } from '@/common/components/diagram/diagramConnections.mjs'
import { ConnectionTarget, DiagramLegendLayout } from '@/common/components/diagram/DiagramConnections.jsx'
import { useDiagramLegendVisibility } from '@/common/components/diagram/useDiagramLegend.mjs'
import { spotlight } from '../../config/devNodeTaskPackage.mjs'
import { MapSignal } from './BusinessMapLenses.jsx'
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
function endEventPosition(node, port, nodeSize) {
  if (!port) return null
  const x = port.x - node.x
  const y = port.y - node.y
  const side = x === 0 ? 'left' : x === nodeSize.width ? 'right' : y === 0 ? 'top' : 'bottom'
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

function SharedNodeDetails({ ids, library, catalog, composition, onFocus, onInspect }) {
  const [choice, select] = useState(ids[0])
  const id = ids.includes(choice) ? choice : ids[0]
  return (
    <>
      <div className="erp-model-row">
        <FixedFilterPicker
          label="所属流程"
          options={ids.map((value) => ({ value, label: library.byId.get(value).variantLabel }))}
          value={id}
          onChange={select}
        />
        <Button onClick={() => onFocus(id)}>聚焦此流程</Button>
      </div>
      <section aria-label={library.byId.get(id).variantLabel}>
        <BusinessChainDesignDetails key={id} catalog={catalog} library={library} entry={composition.get(id)} onInspect={onInspect} />
      </section>
    </>
  )
}

export default function BusinessChainDesignCanvas({
  ViewControls,
  lenses,
  libraryVisible,
  setLayout,
  resultTriggerId,
  fullscreenControl,
  fullscreenButtonRef,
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
  widthReadingHint,
  setReadingOptions,
}) {
  const [hovered, setHovered] = useState(null)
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
  const fullscreen = fullscreenControl.active
  const previousFullscreen = useRef(fullscreen)
  const scopedViews = useRef(new Map())
  const closingNeighbor = useRef(null)
  const neighborReveal = useRef(null)
  const surface = useRef(null)
  const [focusedRelation, setFocusedRelation] = useState(null)
  const [tracedEdge, setTracedEdge] = useState(null)
  // 从接入条件返回时恢复当前节点的视图。切换节点不使用另一节点的状态和审批选择。
  const canvasArea = useRef(null)
  // 只调整字级，不让连续缩放触发整张图的布局和路由计算。
  const updateNodeFont = useCallback((zoom) => {
    const scale = Math.min(1.24, Math.max(1, 0.85 / Math.max(zoom, BUSINESS_CHAIN_ZOOM.min)))
    canvasArea.current?.style.setProperty('--chain-node-font-scale', String(scale))
  }, [])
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
  const plotPercent = !showDetails ? 100 : inspectorOnly ? 0 : diagramWidth.value
  const readingNodeDetails = map.chainKey !== 'all' && viewMode !== 'overview'
  // 按完整区域排布节点，按分栏后的实际画布重新取景。
  const sceneWidth = viewportSize.fullWidth
  const sceneHeight = viewportSize.fullHeight
  const sceneViewport = useMemo(() => ({ width: sceneWidth, height: sceneHeight }), [sceneWidth, sceneHeight])
  const restoreReadingView = cameraRestore?.kind === 'selection' || (
    cameraRestore?.kind === 'focus' ||
    (cameraRestore?.kind === 'chain' && Boolean(cameraRestore.selection?.relationOriginChainKey))
  )
  const restoredReadingSelection = restoreReadingView && cameraRestore.cameraScope === cameraScope && cameraRestore.selection === selection
  const { notation } = useDiagramLegendVisibility()
  if (notation !== CHAIN_DISPLAY_OPTIONS[viewMode].notation) throw new Error('业务链路的图形记法与展示粒度不一致')
  const overview = viewMode === 'overview'
  const [fitRequest, setFitRequest] = useState(null)
  const [neighborHeight, setNeighborHeight] = useState(0)
  const neighborId = useId()
  const neighborKey = overviewNeighbors?.chainKey
  const neighborScale = useSyncExternalStore(
    camera.subscribe,
    useCallback(() => {
      const { zoom, zoomMode } = camera.getZoomSnapshot()
      return neighborKey && zoomMode !== INITIAL_BUSINESS_CHAIN_VIEW.mode ? zoom : 1
    }, [camera, neighborKey])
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
  }, [onViewportSizeChange, fullscreen, plotPercent])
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
        // 手动缩放的居中基准随镜头保存，开合资料栏不重算原点。
        manualSize: mode === 'manual' ? { width: area.clientWidth, height: area.clientHeight } : undefined,
        x: focus.x - (focus.x - previous.x) * ratio,
        y: focus.y - (focus.y - previous.y) * ratio,
      }
    }, { defer })
  }, [camera])
  useEffect(() => {
    const area = viewport.current
    const wheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      if (camera.getView().mode === INITIAL_BUSINESS_CHAIN_VIEW.mode) return
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? area.clientHeight
            : 1
      const rect = area.getBoundingClientRect()
      zoomTo((scale) => scale * Math.exp(-event.deltaY * unit * 0.002), {
        anchor: { x: event.clientX - rect.left, y: event.clientY - rect.top },
        defer: true,
      })
    }
    area.addEventListener('wheel', wheel, { passive: false })
    return () => area.removeEventListener('wheel', wheel)
  }, [camera, zoomTo])
  const arrow = useId().replaceAll(':', '')
  const { scopeSummary } = projected
  const { globalOverview, detailLayers, wholeMapDetails, listedHandoffs } = handoffView
  // 详情按原流程查，画布选中和焦点按合并后的节点定位。
  const canvasId = useCallback((id) => projected.visibleId?.get(id) ?? id, [projected])
  const selectedCanvasId = canvasId(selection?.canvasNodeId || selection?.nodeId)
  // 单链的节点和走线与视口无关。只有多链分区需要在窗口变化时重新排布。
  const layoutViewport = projected.wholeDetail ? sceneViewport : undefined
  const drawing = useMemo(() => projectBusinessChainDrawing(projected, library, {
    scope: map.scope,
    mode: viewMode,
    layout,
    expandedNodes: map.expandedNodes,
    layers: detailLayers ? layers : undefined,
    selection: selection && { ...selection, nodeId: selectedCanvasId },
    viewportSize: layoutViewport,
    direction,
  }), [projected, library, map.scope, viewMode, layout, map.expandedNodes, detailLayers, layers, selection, selectedCanvasId, layoutViewport, direction])
  const nextDirection = direction === 'TB' ? 'LR' : 'TB'
  const overviewWidth = overview ? sceneWidth : 0
  const reading = useMemo(() => overview
    ? arrangeBusinessChainOverview(drawing, library.overview, { viewportWidth: overviewWidth, direction })
    : drawing,
  [overview, drawing, library.overview, overviewWidth, direction])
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
    ...orientBusinessChainPoint(entry, direction, nodeSize),
    width: 100,
    height: 20,
  }))
  const nodeLayers = useMemo(() => new Map(graph.nodes.filter((node) => !node.summary)
    .map(({ id }) => [id, businessChainStepLayer(library.byId.get(id), library)])), [graph.nodes, library])
  const routes = useMemo(() => routeBusinessChainEdges(graph, direction), [graph, direction])
  const incomingPorts = new Map(routes.map((route) => [route.to, route.segments.at(-1).end]))
  const canMeasureLabels = !inspectorOnly && viewportSize.width > 0
  const layoutRouteLabels = useCallback((element) => {
    if (canMeasureLabels) positionBusinessChainEdgeLabels(element, routes)
  }, [routes, canMeasureLabels])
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
  const revealNeighborControl = useCallback((target) => {
    const area = viewport.current
    if (!area.clientWidth || !area.clientHeight) return
    const { left, top } = area.getBoundingClientRect()
    const box = target.getBoundingClientRect()
    const dx = Math.max(0, left + 8 - box.left) + Math.min(0, left + area.clientWidth - 8 - box.right)
    const dy = Math.max(0, top + 8 - box.top) + Math.min(0, top + area.clientHeight - 8 - box.bottom)
    if (!dx && !dy) return
    // 键盘焦点或布局变化可能已触发原生滚动，按当前图纸位置定位。
    const origin = surface.current.getBoundingClientRect()
    camera.update((view) => ({
      ...view, x: origin.left - left + dx, y: origin.top - top + dy,
    }))
  }, [camera])
  useLayoutEffect(() => {
    const details = neighborPanel.current?.querySelector('[data-neighbor-selection]')
    if (neighborRelation && details) revealNeighborControl(details)
  }, [neighborRelation, neighborHeight, direction, revealNeighborControl])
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
      if (!neighborRelation) revealNeighborControl(panel.querySelector('header'))
      return
    }
    camera.update((view) => {
      if (view.mode === INITIAL_BUSINESS_CHAIN_VIEW.mode) return view
      const left = panelPosition.x * view.scale
      const top = panelPosition.y * view.scale
      const visibleHeight = Math.min(180, Math.max(76, viewportSize.height - 84))
      return {
        ...view,
        x: Math.max(12 - left, Math.min(view.x, viewportSize.width - 12 - panelPosition.width - left)),
        y: Math.max(12 - top, Math.min(view.y, viewportSize.height - visibleHeight - top)),
      }
    })
    neighborPanel.current?.querySelector('[data-close-overview-neighbors]')?.focus({ preventScroll: true })
  }, [panelPosition, neighborKey, neighborRelation, direction, viewportSize, cameraRestore, overviewReturn, camera, revealNeighborControl])
  const legend = useChainLegend(surface, viewport, cameraScope, selection?.edgeKey, revealNeighborControl, routes)
  const emphasizeWires = legend.hits.length > 0
  const close = (returnToAnchor = false) => {
    const id = selectedCanvasId || canvasId(selection?.anchorId || selection?.to)
    const returnToNode = selection?.anchorId && selection.from
    if (returnToAnchor && returnToNode) {
      setSelection({ nodeId: selection.anchorId, shared: selection.anchorShared, highlightOnly: selection.anchorHighlightOnly })
      if (selection.anchorHighlightOnly) {
        requestAnimationFrame(() => surface.current?.querySelector(`[data-design-node="${CSS.escape(id)}"] button`)?.focus({ preventScroll: true }))
      }
      return
    }
    if (readingNodeDetails) legend.clear()
    setSelection(showDetails && selectedOnCanvas && !selection.detailsOnly
      ? { nodeId: selection.nodeId, shared: sharedNodes.has(selection.nodeId), highlightOnly: true, resting: readingNodeDetails }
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
  const fit = (mode, { resetEmpty = false, preserve } = {}) => {
    if (!nodes.length) {
      if (resetEmpty) camera.update(INITIAL_BUSINESS_CHAIN_VIEW)
      return
    }
    const area = viewport.current
    // 全图会收回滚动条，不能沿用放大时被滚动条挤窄的宽高。
    const fitSize = !area.clientWidth ? sceneViewport : {
      width: mode === 'fit-all' ? area.offsetWidth : area.clientWidth,
      height: mode === 'fit-all' ? area.offsetHeight : area.clientHeight,
    }
    if (!fitSize.width || !fitSize.height) {
      camera.update(preserve ?? { ...INITIAL_BUSINESS_CHAIN_VIEW, mode })
      return
    }
    const bounds = [...nodes.map((node) => ({ ...node, ...nodeSize })), ...bands, ...overviewBands, ...sectionFrames, ...stageTitles]
    if (panelPosition && mode === INITIAL_BUSINESS_CHAIN_VIEW.mode) {
      bounds.push({ ...panelPosition, height: neighborHeight })
    }
    const lines = surface.current.querySelector(':scope > .erp-chain-design__lines')
    const reserve = []
    const labels = []
    // 适配宽度时连线和旁注已经计入边界，顶部只需保留少量空白。
    const padding = mode === 'fit-width' ? 10 : readingNodeDetails && mode === 'fit-all' ? 12 : wholeMapDetails ? 16 : 28
    const marker = lines.querySelector('[data-design-arrow]')
    const markerReach = Math.hypot(marker.markerWidth.baseVal.value, marker.markerHeight.baseVal.value)
    // 接续编号常显。单链只量可见图元，整组的 SVG 边界会包含隐藏的悬停旁注。
    const visibleMark = (mark) => mark.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    for (const [x, y, right, bottom] of continuationBoxes(routes)) {
      bounds.push({ x, y, width: right - x, height: bottom - y })
    }
    for (const relation of lines.querySelectorAll('[data-design-edge]')) {
      const path = relation.querySelector('.erp-chain-design__edge')
      if (!visibleMark(path)) continue
      bounds.push(path.getBBox())
      const label = relation.querySelector('[data-readable-label]')
      if (label && (wholeMapDetails || visibleMark(label))) {
        // 标签有独立的平移。按父组取图纸坐标，多链切换标注密度时沿用目标层级的取景。
        const box = relation.getBBox()
        if (wholeMapDetails) reserve.push(box)
        labels.push({ box, callout: relation.hasAttribute('data-edge-callout') })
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
      // 对称预留箭头等额外空间，不改变可见图形的中心。
      const reflected = reserve.map(({ x, y, width, height }) => ({
        x: frame.left + frame.right - x - width, y: frame.top + frame.bottom - y - height, width, height,
      }))
      return fitBusinessChainBounds([...visible, ...reserve, ...reflected], fitSize, mode, padding)
    }
    // 展开新步骤或重排时沿用手动比例和位置，滚动边界随当前图形重新测量。
    if (preserve) {
      const { bounds } = fitBounds(businessChainLabelDetail(wholeMapDetails, preserve.scale))
      camera.update({ ...preserve, bounds })
      return
    }
    let view = fitBounds('full')
    if (businessChainLabelDetail(wholeMapDetails, view.scale) === 'inline') view = fitBounds('inline')
    if (businessChainLabelDetail(wholeMapDetails, view.scale) === 'structure') view = fitBounds('structure')
    camera.update({ ...view, fitSize })
  }
  const chooseFit = (mode) => {
    // A reading pane is still useful after fitting. Measure the visible canvas beside it.
    if (mode === 'fit-width' && (!readingNodeDetails || narrow)) setSelection(null)
    if (neighborKey) dismissNeighbors(false)
    setFitRequest({ mode, scope: cameraScope })
    setNotice(mode === 'fit-width' ? '已适配宽度，滚轮可上下查看。' : mode === 'fit-all' ? '已显示全图。' : '')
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
    // 窗口调宽可能触发自动转向。此时仍在阅读同一份图，应延续主动选择的适配方式。
    const resizing = previousSceneViewport.current !== sceneViewport && previousDraft.current === draft
    previousSceneViewport.current = sceneViewport
    previousDraft.current = draft
    const scopeChanged = previousScope.current !== cameraScope
    if (scopeChanged) {
      if (previousScope.current && !neighborKey) scopedViews.current.set(previousScope.current, camera.getView())
      previousScope.current = cameraScope
    }
    const restore = (view) => {
      if (view && neighborKey) return camera.update(view)
      fitRef.current(view?.mode ?? INITIAL_BUSINESS_CHAIN_VIEW.mode, {
        resetEmpty: true,
        preserve: view?.mode === 'manual' || view?.mode === 'reset' ? view : null,
      })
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
    // 进出全屏都按当前可用尺寸适应全图，其他阅读范围仍保留各自的取景。
    if (fullscreenChanged) fitRef.current(INITIAL_BUSINESS_CHAIN_VIEW.mode, { resetEmpty: true })
    else if (requested) fitRef.current(requested.mode, { resetEmpty: true })
    else if (scopeChanged && !neighborKey) {
      const view = camera.getView()
      restore(resizing && view.mode !== 'manual' ? view : scopedViews.current.get(cameraScope))
    } else if (!neighborKey && !keepRestoredCamera()) restore(camera.getView())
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
  const inspect = (id, target) => {
    if (camera.getView().mode !== 'manual') revealNeighborControl(target)
    setSelection({ nodeId: id, shared: sharedNodes.has(id), highlightOnly: !showDetails || !selection.nodeId })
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
    setNotice('')
  }
  const selectedBranch = assessment?.relation?.branchLabel ? assessment.relation : null
  const loadedNode =
    !selection?.shared && selectedNode && map.visibleIds.includes(selectedNode.id)
  const focusCandidate = selection?.resting ? null : selectedCanvasId || canvasId(selection?.anchorId)
  const selectedOnCanvas = nodes.some((node) => node.id === selectedCanvasId)
  const focusId = selection?.chainKey
    ? nodes.some((node) => node.id === `map:${selection.chainKey}`) ? `map:${selection.chainKey}` : null
    : nodes.some((node) => node.id === focusCandidate) ? focusCandidate : null
  // 悬停或键盘预览才追踪跨层关系。首次点选及展开详情均只突出直接关系。
  const lit = lenses && !selection && !emphasizeWires && nodes.some((node) => node.id === hovered)
    ? spotlight(graph.edges, hovered)
    : null
  const selectedReadingEdge = readingNodeDetails && graph.edges.find((edge) => edge.key === selection?.edgeKey)
  const origins = new Set(selectedReadingEdge ? [selectedReadingEdge.from, selectedReadingEdge.to] : [focusId])
  const directEdges = graph.edges.filter((edge) => origins.has(edge.from) || origins.has(edge.to))
  const adjacent = new Set(directEdges.map((edge) => edge.key))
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
    const area = viewport.current
    if (before.mode === INITIAL_BUSINESS_CHAIN_VIEW.mode) {
      sidebarReveal.current = null
      if (area.clientWidth && area.clientHeight &&
        (panelPosition || before.fitSize?.width !== area.offsetWidth || before.fitSize?.height !== area.offsetHeight)) {
        fitRef.current(before.mode)
      }
      return
    }
    if (!showDetails) {
      const view = restorable?.original ?? before
      const width = viewport.current.clientWidth
      if (width && map.scope !== 'local' && view.mode.startsWith('fit-') && view.fitSize && view.fitSize.width !== width) {
        fitRef.current(view.mode)
      } else if (restorable) camera.update(view)
      sidebarReveal.current = null
      return
    }
    if (restoredReadingSelection || !focusId || inspectorOnly || !viewportSize.width) return
    // 普通点选保留用户的手动取景。查找结果和跨节点定位仍须揭示目标。
    if (before.mode === 'manual' && !selection?.detailsOnly && !selection?.anchorId) return
    const control = surface.current.querySelector(`[data-design-node="${CSS.escape(focusId)}"] .erp-chain-design__node-body`)
    if (!control) return
    revealNeighborControl(control)
    const adjusted = camera.getView()
    if (adjusted !== before) sidebarReveal.current = { scope: cameraScope, original: restorable?.original || before, adjusted }
  }, [camera, cameraScope, map.scope, showDetails, selection?.detailsOnly, selection?.anchorId, restoredReadingSelection, focusId, inspectorOnly, viewportSize.width, viewportSize.height, panelPosition, neighborHeight, revealNeighborControl])
  const overviewInGraph = Boolean(selection?.overview && graph.edges.some((edge) => edge.overview?.key === selection.overview.key))
  const traced = globalOverview && !selection && graph.edges.find((edge) => edge.key === tracedEdge)
  const emphasized = traced ? new Set([traced.from, traced.to]) : overviewInGraph
    ? new Set([`map:${selection.overview.fromChainKey}`, `map:${selection.overview.toChainKey}`]) : nearby
  const hasEmphasis = Boolean(traced || overviewInGraph || focusId || selectedReadingEdge)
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
    setSelection(null)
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
            presentation: { ...previous.presentation, mode: 'all' },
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
          change((previous) => ({ ...previous, presentation: { ...previous.presentation, mode: 'all' }, map: { ...map, expandedNodes: [...new Set([...map.expandedNodes, selectedNode.id])] } }))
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
    if (event.key === 'Escape' && selection) {
      event.preventDefault()
      close(true)
      return
    }
    if (event.key === 'Escape' && neighborKey) {
      event.preventDefault()
      dismissNeighbors()
    }
  }
  const focusedName = map.focusId && library.byId.get(map.focusId).label
  const scopeCount = !draft.nodes.length ? '尚未加载链路'
    : globalOverview ? `${nodes.length} 条链路`
      : scopeSummary ? `${scopeSummary.count} 步`
        : overview || viewMode === 'all' ? `${nodes.length} 个节点` : `已显 ${nodes.length} / ${projected.totalNodes} 节点`
  const toolbar = (
    <WorkbenchToolbar
      className="erp-chain-design__toolbar erp-chain-design__canvas-bar"
      onKeyDown={(event) => {
        if (event.target.closest('.erp-chain-design__canvas-actions')) handleCanvasKeyDown(event)
      }}
    >
      <div className="erp-chain-design__toolbar-row erp-chain-design__reading-controls" role="group" aria-label="图形显示">
        <div className="erp-chain-design__settings">
          <BusinessChainDesignViewPanel
            mode={viewMode}
            layout={layout}
            onModeChange={(value) => {
              setSelection(null)
              setViewMode(value)
              setNotice('')
            }}
            onLayoutChange={setLayout}
          />
        </div>
        {inspectorOnly ? (
          fullscreen && <ToolbarButton onClick={fullscreenControl.exit}>退出全屏</ToolbarButton>
        ) : (
          <div className="erp-chain-design__canvas-actions" role="group" aria-label="画布操作">
            <BusinessChainDesignViewportControls
              ViewControls={ViewControls}
              camera={camera}
              label="画布"
              readingViewport={viewport}
              drawing={graph}
              onZoomChange={updateNodeFont}
              heading={{
                children: lenses?.summary,
                title: (
                  <span className="erp-chain-design__scope-label">
                    <span className="erp-chain-design__scope-title">业务链路</span>
                    <span className="erp-chain-design__scope-summary" role="status" aria-label="当前探索范围">
                      {focusedName && <span className="erp-chain-design__scope-focus" title={focusedName}>局部 {focusedName}</span>}
                      <span className="erp-chain-design__scope-count">{scopeCount}</span>
                    </span>
                  </span>
                ),
              }}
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
              exportAction={exportAction}
              fitDisabled={!nodes.length}
              fullscreenControl={fullscreenControl}
              fullscreenButtonRef={fullscreenButtonRef}
              fullscreenLabel="全屏探索"
              exitFullscreenLabel="退出全屏"
            />
          </div>
        )}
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
        style={{ '--chain-plot-width': `${plotPercent}%` }}
      >
        <Splitter.Panel className="erp-chain-design__diagram-panel" size={`${plotPercent}%`} min={showDetails && !inspectorOnly ? '35%' : 0} resizable={showDetails && !inspectorOnly}>
          <BusinessChainDesignViewport
            ref={viewport}
            camera={camera}
            viewportSize={viewportSize}
            panelVisible={panelVisible}
            surface={surface}
            layoutRouteLabels={layoutRouteLabels}
            denseSections={wholeMapDetails}
            readingHint={widthReadingHint}
            width={width}
            height={height}
            className="erp-chain-design__viewport erp-diagram-canvas"
            role="region"
            tabIndex={0}
            aria-label="流程探索画布"
            data-view-mode={viewMode}
            data-chain-notation={notation}
            data-direction={direction}
            data-map-scope={map.scope}
            data-reading-layers={detailLayers ? layers.join(' ') : undefined}
            onClick={(event) => {
              if (!readingNodeDetails || event.target.closest('[data-design-node], [data-design-edge], button, a')) return
              legend.clear()
              setSelection(null)
              setNotice('')
            }}
            data-neighbors-open={neighborKey || undefined}
          >
            <>
              {!nodes.length && !projected.nodes.length ? (
                <div className="erp-chain-design__empty">
                  <strong>没有可显示的节点</strong>
                  <p>请重新选择流程范围。</p>
                  <Button onClick={() => onNavigateChain('all')}>加载业务全流程地图</Button>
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
                const highlighted = traced ? traced.key === edge.key
                  : overviewInGraph ? selection.overview.key === edge.overview?.key
                    : adjacent.has(edge.key)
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
                    data-map-muted={(lit && (!lit.has(edge.from) || !lit.has(edge.to))) || undefined}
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
                    data-direct-relation={(readingSingleChain && direct) || undefined}
                    data-contextual-label={contextualLabel || undefined}
                    data-muted={
                      (!(lit?.has(edge.from) && lit.has(edge.to)) && (hasEmphasis || emphasizeWires) && (!highlighted || legend.matchedNodes.size > 0) && !legend.wires.has(edge.key)) ||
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
                      if (event.target.matches(':focus-visible') && !readingNodeDetails) legend.hover({ key: edge.key })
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
              const card = lenses?.cards.get(node.id)
              const type = node.summary ? 'group' : item.type
              const outline = businessChainNodeOutline(type, item.terminal)
              const eventPosition = outline === 'end' ? endEventPosition(node, incomingPorts.get(node.id), nodeSize) : null
              const overviewCard = node.summary
              const handoffs = overviewCard ? businessChainHandoffs(catalog, node.chainKey) : []
              const handoffCount = handoffs.length
              const outputs = handoffs.filter((edge) => edge.fromChainKey === node.chainKey)
              const cues = [...new Set((outputs.length ? outputs : handoffs).map((edge) => edge.readingLabel))]
              const activeChain = overviewCard && globalOverview && graph.edges.some((edge) => edge.from === node.id || edge.to === node.id)
              const exception = nodeLayers.get(node.id) === 'exception'
              const branchEndpoint = legend.nodes.has(node.id)
              const folded = graph.folded?.get(node.id)
              const hint = folded && `已折叠 ${folded} 条相邻关系，切到节点明细查看`
              const nodeDescription = [!overviewCard && CHAIN_DESIGN_DOMAINS[item.domain], exception && '异常分支节点', hint].filter(Boolean).join(' ')
              const descriptionId = `${arrow}-${node.id}-description`
              const roleLabels = (item.roles || []).map((key) => library.roles.find((entry) => entry.value === key)?.label).filter(Boolean)
              return (
                <div
                  key={node.id}
                  className="erp-chain-design__node"
                  data-design-node={node.id}
                  data-map-tone={card?.signal}
                  data-map-muted={(lit && !lit.has(node.id)) || card?.match === false || undefined}
                  data-route-role={readingSingleChain ? node.routeRole : undefined}
                  data-route-lit={legend.routeNodes.has(node.id) || undefined}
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
                    (!lit?.has(node.id) && (hasEmphasis || emphasizeWires) && !branchEndpoint && (legend.matchedNodes.size > 0 || !emphasized.has(node.id)) && !(emphasizeWires && neighborHighlights.has(node.chainKey))) ||
                    undefined
                  }
                  data-selected={focusId === node.id || (overviewCard && neighborHighlights.has(node.chainKey)) || undefined}
                  data-overview-endpoint={(overviewCard && neighborRelation && neighborHighlights.has(node.chainKey)) || undefined}
                  style={{ ...diagramDomainStyle(item.domain), ...graph.nodeSize, left: node.x, top: node.y }}
                >
                  <button
                    type="button"
                    className="erp-chain-design__node-body"
                    onMouseEnter={() => setHovered(node.id)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(node.id)}
                    onBlur={() => setHovered(null)}
                    title={hint || undefined}
                    aria-label={`查看${node.summary ? globalOverview ? '明细' : '步骤' : '节点'}：${item.label}`}
                    aria-pressed={!node.summary ? selectedCanvasId === node.id || (selection?.edgeKey && focusId === node.id) || false : undefined}
                    aria-describedby={nodeDescription ? descriptionId : undefined}
                    onClick={(event) => {
                      if (!node.summary) {
                        inspect(node.id, event.currentTarget)
                      } else if (node.chainKey === map.chainKey) {
                        setSelection(null)
                        setViewMode('exception')
                        setNotice('')
                      } else {
                        onNavigateChain(node.chainKey, 'all', { cardKey: node.chainKey })
                      }
                    }}
                  >
                    {['object', 'store'].includes(outline) && <BusinessChainDataOutline outline={outline} width={nodeSize.width} height={nodeSize.height} />}
                    {!overviewCard && (
                      <small
                        className="erp-chain-design__node-type"
                        title={nodeDescription}
                        style={eventPosition && { '--event-x': `${eventPosition.left}px`, '--event-y': `${eventPosition.top}px` }}
                      >
                        <BusinessChainSymbol type={type} terminal={item.terminal} />
                        <span>
                          {outline === 'end'
                            ? `${CHAIN_DESIGN_TYPES[type]} · 本次流程结束`
                            : [CHAIN_DESIGN_TYPES[type], roleLabels.length > 1 ? `${roleLabels.length} 个岗位` : roleLabels[0]].filter(Boolean).join(' · ')}
                        </span>
                      </small>
                    )}
                    <strong>{item.label}</strong>
                    {overviewCard && (
                      <small className="erp-chain-design__outlets">
                        <BusinessChainSymbol type="group" />
                        {outputs.length ? '→ ' : '← '}{cues.length > 2 ? `${cues[0]}等 ${cues.length} 项` : cues.join(' · ')}
                      </small>
                    )}
                    {outline !== 'end' && (item.terminal || item.entry) && (
                      <small>{item.terminal ? (type === 'record' ? '终止记录' : '本次终止') : '链路入口'}</small>
                    )}
                    <MapSignal card={card} />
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
        <Splitter.Panel className="erp-chain-design__details-panel" size={`${100 - plotPercent}%`} min={showDetails ? inspectorOnly ? '100%' : MIN_DETAIL_WIDTH : 0} max={inspectorOnly ? '100%' : '60%'} resizable={showDetails && !inspectorOnly}>
          {showDetails ? (
            <CanvasCard
              key={selectedNode?.id || JSON.stringify(selection)}
              title={selectedSummary?.label || (selection.overview ? '链路衔接' : selectedNode?.label || '接入条件')}
              subtitle={selectedNode?.source.type === 'approval' ? `${CHAIN_DESIGN_DOMAINS[selectedNode.domain]} · ${CHAIN_DESIGN_TYPES[selectedNode.type]}` : undefined}
              compactNode={Boolean(selectedNode && selectedNode.source.type !== 'approval')}
              onBack={onBack}
              onClose={() => close()}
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
            <SharedNodeDetails
              key={selectedNode.id}
              ids={sharedNodes.get(selectedNode.id)}
              {...{ library, catalog, composition }}
              onInspect={inspectRelatedNode}
              onFocus={(id) => onNavigate(focusBusinessChainMap(draft, library, id), { nodeId: id })}
            />
          ) : selectedNode ? (
            <BusinessChainDesignDetails
              key={selectedNode.id}
              catalog={catalog}
              library={library}
              entry={composition.get(selectedNode.id)}
              onInspect={inspectRelatedNode}
              onExpand={overview ? undefined : (direction) => {
                change((previous) => {
                  const next = expandBusinessChainMap(previous, library, selectedNode.id, direction)
                  const ids = businessChainNeighbors(library, selectedNode.id, direction)
                    .map((edge) => direction === 'upstream' ? edge.from : edge.to)
                  return { ...next, presentation: { ...previous.presentation, mode: 'all' }, map: { ...next.map, expandedNodes: [...new Set([...next.map.expandedNodes, selectedNode.id, ...ids])] } }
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
        inspectorOnly={inspectorOnly}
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
