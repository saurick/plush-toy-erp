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
import { Button, Dropdown, Space, Splitter } from 'antd'
import { DownOutlined } from '@ant-design/icons'
import DiagramNodeIcon from '@/common/components/diagram/DiagramNodeIcon.jsx'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import {
  BUSINESS_CHAIN_ZOOM,
  INITIAL_BUSINESS_CHAIN_VIEW,
  BusinessChainDesignViewport,
  BusinessChainDesignViewportControls,
} from './BusinessChainDesignViewport.jsx'
import BusinessChainDesignViewPanel, { BusinessChainLayerFilter } from './BusinessChainDesignViewPanel.jsx'
import BusinessChainDesignPopover from './BusinessChainDesignPopover.jsx'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import { WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import {
  CHAIN_DESIGN_NODE_SIZE as size,
  CHAIN_DESIGN_TYPES,
  CHAIN_DESIGN_DOMAINS,
  CHAIN_CONNECTION_HINT,
  CHAIN_CONNECTION_LABELS,
  assessBusinessChainConnection,
  addBusinessChainDraftEdge,
} from '../../config/devBusinessChainDesign.mjs'
import {
  businessChainEdgeLabel, businessChainNeighbors, businessChainNodeOutline, businessChainRoleHighlight, businessChainSystemOutlinePath,
  CHAIN_RELATION_CUES, orientBusinessChainPoint, routeBusinessChainEdges,
} from '../../config/devBusinessChainDesignView.mjs'
import {
  businessChainMapState,
  expandBusinessChainMap,
  growBusinessChainMap,
  collapseBusinessChainMapGrowth,
  businessChainMapCanCollapseGrowth,
  businessChainMapCanGrow,
  focusBusinessChainMap,
  arrangeBusinessChainMap,
  hideBusinessChainMapEdges,
  removeBusinessChainMapNode,
} from '../../config/devBusinessChainMap.mjs'
import BusinessChainDesignDetails, {
  ChainBranchRelationDetails,
  ChainDesignEvidence,
  PurchaseChainRelationDetails,
} from './BusinessChainDesignDetails.jsx'
import { purchaseChainEdgeContract, purchaseChainReceiptContext } from '../../config/devPurchaseChainContracts.mjs'
import {
  businessChainStepLayer, businessChainHandoffs, businessChainLaneBands, businessChainCanvasLayers,
  arrangeBusinessChainOverview, businessChainOverviewBands, fitBusinessChainBounds, projectBusinessChainReading,
} from '../../config/devBusinessChainReading.mjs'
import BusinessChainOverviewNeighbors from './BusinessChainOverviewNeighbors.jsx'
import { ChainPurposeDetails, ChainHandoffDetails, ChainHandoffList } from './BusinessChainReadingDetails.jsx'
import BusinessChainEdgeLabel, { positionBusinessChainEdgeLabels } from './BusinessChainEdgeLabel.jsx'

const connectionMarks = { known: '✓', blocked: '×', unknown: '?' }

export function BusinessChainSystemOutline({ width, height }) {
  const box = { width, height }
  return (
    <svg
      className="erp-chain-design__system-outline"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      <path className="erp-chain-design__system-face" d={businessChainSystemOutlinePath(box, 1.5)} />
      <path className="erp-chain-design__system-highlight" d={businessChainSystemOutlinePath(box, -2.5)} />
    </svg>
  )
}

const connectionPreview = (node, pointer, direction) => {
  const from = { x: node.x + size.width, y: node.y + size.height / 2 }
  const to = orientBusinessChainPoint(pointer, direction)
  const bend = Math.max(48, Math.abs(to.x - from.x) / 2)
  const pointText = (point) => {
    const { x, y } = orientBusinessChainPoint(point, direction)
    return `${x} ${y}`
  }
  return `M ${pointText(from)} C ${pointText({ ...from, x: from.x + bend })}, ${pointText({ ...to, x: to.x - bend })}, ${pointText(to)}`
}

function CanvasCard({ title, subtitle, compactNode, onClose, actions, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => { ref.current?.focus({ preventScroll: true }) }, [])
  return (
    <section ref={ref} tabIndex={-1} role="dialog" aria-label={title} className="erp-chain-design__card" data-compact-node={compactNode || undefined}>
      <header>
        <div className="erp-chain-design__card-title">
          <strong>{title}</strong>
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
  scopeField,
  libraryVisible,
  setLayout,
  returnAction,
  resultTriggerId,
  fullscreen,
  toggleFullscreen,
  fullscreenButtonRef,
  exportAction,
  map,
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
  onUndo,
  onRedo,
  addNode,
  selectedRoles,
  editingView,
  connecting,
  setConnecting,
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
  onNavigateChain,
  onOpenVerification,
  onOpenPurchaseReadback,
  onReturn,
  layers,
  layout,
  direction,
  readingSingleChain,
  layerSummary,
  onShowAllRelations,
  onReturnFromAllRelations,
  widthReadingHint,
  setReadingOptions,
}) {
  const viewport = useRef(null)
  const scopePurpose = useRef(null)
  const verificationTrigger = useRef(null)
  const focusTrigger = useRef(null)
  const neighborTrigger = useRef(null)
  const neighborPanel = useRef(null)
  const restoredOverview = useRef(null)
  const restoredMode = useRef(null)
  const restoredCamera = useRef(null)
  const sidebarReveal = useRef(null)
  const previousScope = useRef(null)
  const previousFullscreen = useRef(fullscreen)
  const scopedViews = useRef(new Map())
  const closingNeighbor = useRef(null)
  const neighborReveal = useRef(null)
  const panTarget = useRef(null)
  const surface = useRef(null)
  const gesture = useRef(null)
  const suppressClick = useRef(false)
  const suppressNeighborTap = useRef(false)
  const [pointer, setPointer] = useState(null)
  const [connectionTarget, setConnectionTarget] = useState(null)
  const [focusedRelation, setFocusedRelation] = useState(null)
  const [panning, setPanning] = useState(false)
  const [highlightPath, setHighlightPath] = useState(null)
  const [detailShare, setDetailShare] = useState(36)
  const narrow = (viewportSize.fullWidth || 1000) < 820
  const showDetails = Boolean(selection && (!narrow || !connecting || selection.from))
  const inspectorOnly = showDetails && narrow
  const readingNodeDetails = !editingView && map.chainKey !== 'all' && viewMode !== 'overview'
  // The read-only sidebar clips the scene without changing its layout size.
  const sceneWidth = editingView ? viewportSize.width : viewportSize.fullWidth
  const sceneHeight = editingView ? viewportSize.height : viewportSize.fullHeight
  const sceneViewport = useMemo(() => ({ width: sceneWidth, height: sceneHeight }), [sceneWidth, sceneHeight])
  const restoreReadingView = cameraRestore?.kind === 'relations' || (!editingView && cameraRestore?.kind === 'focus')
  const restoredReadingSelection = restoreReadingView && cameraRestore.cameraScope === cameraScope && cameraRestore.selection === selection
  useEffect(() => { setHighlightPath(null) }, [selection?.nodeId])
  const overview = viewMode === 'overview'
  const canGrowUpstream = !overview && businessChainMapCanGrow(draft, library, 'upstream')
  const canGrowDownstream = !overview && businessChainMapCanGrow(draft, library, 'downstream')
  const canCollapseGrowth = !overview && businessChainMapCanCollapseGrowth(draft, library)
  const [fitRequest, setFitRequest] = useState(null)
  const [neighborHeight, setNeighborHeight] = useState(0)
  const neighborId = useId()
  const neighborKey = overviewNeighbors?.chainKey
  const neighborScale = useSyncExternalStore(
    camera.subscribe,
    useCallback(() => neighborKey ? camera.getZoomSnapshot().zoom : 1, [camera, neighborKey])
  )
  useLayoutEffect(() => {
    const area = viewport.current
    const outer = area.closest('.erp-chain-design__canvas-area')
    const measure = () => {
      const next = { width: area.clientWidth, height: area.clientHeight, fullWidth: outer.clientWidth, fullHeight: outer.clientHeight }
      onViewportSizeChange((previous) => Object.keys(next).every((key) => next[key] === previous[key]) ? previous : next)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(outer)
    measure()
    return () => observer.disconnect()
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
  const { globalOverview, detailLayers, wholeMapDetails, scopeHandoffs, listedHandoffs } = handoffView
  const visibleGraph = useMemo(() => projectBusinessChainReading(projected, library, {
    scope: map.scope,
    mode: viewMode,
    layout,
    expandedNodes: map.expandedNodes,
    layers: detailLayers ? layers : undefined,
    selection,
    pathIds: highlightPath || [],
    viewportSize: sceneViewport,
    direction,
  }), [projected, library, map.scope, viewMode, layout, map.expandedNodes, detailLayers, layers, selection, highlightPath, sceneViewport, direction])
  const availableLayers = businessChainCanvasLayers(projected, library, scopeHandoffs, detailLayers)
  const nextDirection = direction === 'TB' ? 'LR' : 'TB'
  const overviewWidth = overview ? sceneWidth : 0
  const reading = useMemo(() => overview
    ? arrangeBusinessChainOverview(visibleGraph, library.overview, { viewportWidth: overviewWidth, direction })
    : visibleGraph, [overview, visibleGraph, library.overview, overviewWidth, direction])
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
  const roleCounts = new Map()
  for (const node of reading.nodes) {
    if (node.summary) continue
    for (const key of new Set(library.byId.get(node.id).roles)) {
      roleCounts.set(key, (roleCounts.get(key) || 0) + 1)
    }
  }
  const presentRoles = library.roles.filter(({ value }) => roleCounts.has(value))
  const absentRoles = library.roles.filter(({ value }) => !roleCounts.has(value))
  const roleGroups = [
    { key: 'present', label: '本图有节点', options: presentRoles.map((item) => ({ ...item, count: roleCounts.get(item.value) })) },
    { key: 'absent', label: '本图暂无节点', options: absentRoles },
  ].filter((group) => group.options.length)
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
  const routes = useMemo(() => routeBusinessChainEdges(graph, direction), [graph, direction])
  const layoutRouteLabels = useCallback((element) => positionBusinessChainEdgeLabels(element, routes), [routes])
  const sharedNodes = new Map(graph.nodes.filter((node) => node.sourceIds?.length > 1).map((node) => [node.id, node.sourceIds]))
  const salesVariant = draft.presentation?.salesAcceptanceVariant
  const selectVariant = (key, nodeId) => {
    cancel()
    if (projected.salesAcceptance) setReadingOptions({ salesAcceptanceVariant: key })
    if (nodeId) setSelection({ nodeId })
  }
  const connectingNode = connecting && graph.nodes.find((node) => node.id === connecting)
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
  const point = (event) => {
    const rect = surface.current.getBoundingClientRect()
    const { scale } = camera.getSnapshot()
    return {
      x: (event.clientX - rect.left) / scale,
      y: (event.clientY - rect.top) / scale,
    }
  }
  const close = () => {
    const id = (readingSingleChain ? selection?.nodeId || selection?.anchorId : selection?.anchorId || selection?.nodeId) || selection?.to
    if (selection?.overview && selection.handoffIndex) {
      setSelection({ handoffIndex: true })
      return
    }
    const returnToNode = selection?.anchorId && (selection?.from === connecting || (!editingView && selection.from))
    if (returnToNode) {
      setSelection({ nodeId: selection.anchorId })
      return
    }
    setSelection(null)
    if (selection?.edgeKey) {
      const trigger = surface.current?.querySelector(`[data-design-edge-key="${CSS.escape(selection.edgeKey)}"]`)
      requestAnimationFrame(() => trigger?.focus({ preventScroll: true }))
      return
    }
    if (selection?.detailsOnly && resultTriggerId.current) {
      const triggerId = resultTriggerId.current
      const document = viewport.current.ownerDocument
      requestAnimationFrame(() => document.getElementById(triggerId)?.focus({ preventScroll: true }))
      return
    }
    if ((selection?.chainKey === map.chainKey || selection?.relationOriginChainKey || selection?.handoffIndex) && scopePurpose.current) {
      scopePurpose.current.focus({ preventScroll: true })
      return
    }
    const item = [
      ...(surface.current?.querySelectorAll('[data-design-node]') || []),
    ].find((el) => el.dataset.designNode === id)
    item?.querySelector('button')?.focus({ preventScroll: true })
  }
  const clearInteraction = useCallback(() => {
    const active = gesture.current
    gesture.current = null
    if (active?.kind === 'pan') camera.flush()
    if (active?.kind === 'line' && viewport.current.hasPointerCapture(active.pointerId)) {
      viewport.current.releasePointerCapture(active.pointerId)
    }
    setPanning(false)
    setPointer(null)
    setConnectionTarget(null)
    setConnecting(null)
  }, [camera, setConnecting])
  const cancel = () => {
    clearInteraction()
    setSelection(null)
  }
  const cancelConnection = useCallback(() => {
    clearInteraction()
    if (connecting) {
      setSelection((current) => {
        if (current?.from !== connecting) return current
        return current.anchorId ? { nodeId: current.anchorId } : null
      })
    }
  }, [clearInteraction, connecting, setSelection])
  useLayoutEffect(() => {
    if (!editingView && (connecting || gesture.current?.kind === 'line')) cancelConnection()
  }, [editingView, connecting, cancelConnection])
  const fit = (mode, { resetEmpty = false, measuredSize } = {}) => {
    if (!nodes.length) {
      if (resetEmpty) camera.update(INITIAL_BUSINESS_CHAIN_VIEW)
      return
    }
    const area = viewport.current
    const fitSize = measuredSize ?? (!editingView && !area.clientWidth
      ? sceneViewport : { width: area.clientWidth, height: area.clientHeight })
    if (!fitSize.width || !fitSize.height) {
      camera.update({ ...INITIAL_BUSINESS_CHAIN_VIEW, mode })
      return
    }
    const bounds = [...nodes.map((node) => ({ ...node, ...nodeSize })), ...bands, ...overviewBands, ...sectionFrames, ...stageTitles]
    const lines = surface.current.querySelector(':scope > .erp-chain-design__lines')
    const marker = lines.querySelector('[data-design-arrow]')
    const markerReach = Math.hypot(marker.markerWidth.baseVal.value, marker.markerHeight.baseVal.value)
    // The parent box contains transformed pills and leaders. SVG markers need their own extent.
    for (const relation of lines.querySelectorAll('[data-design-edge]')) {
      bounds.push(relation.getBBox())
      const path = relation.querySelector('.erp-chain-design__edge[marker-end]')
      if (!path) continue
      const { x, y } = path.getPointAtLength(path.getTotalLength())
      const strokeWidth = Number.parseFloat(area.ownerDocument.defaultView.getComputedStyle(path).strokeWidth)
      const radius = markerReach * strokeWidth
      bounds.push({ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius })
    }
    // Fit all nodes even when the overview needs less than the manual zoom minimum.
    camera.update(fitBusinessChainBounds(bounds, fitSize, mode, wholeMapDetails ? 16 : 28))
  }
  const chooseFit = (mode) => {
    cancel()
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
    else if (scopeChanged && !neighborKey) restore(scopedViews.current.get(cameraScope))
    else if (!neighborKey && !keepRestoredCamera() && camera.getView().mode !== 'manual') restore(camera.getView())
  }, [draft, fullscreen, libraryVisible, fitRequest, cameraScope, direction, camera, cameraRestore, neighborKey, revealNeighborControl, restoreReadingView, restoreCameraSnapshot, keepRestoredCamera])
  const previousSceneViewport = useRef(null)
  useLayoutEffect(() => {
    if (previousSceneViewport.current === sceneViewport) return
    previousSceneViewport.current = sceneViewport
    const { mode } = camera.getView()
    if (!neighborKey && !keepRestoredCamera() && mode.startsWith('fit-')) fitRef.current(mode, { measuredSize: sceneViewport })
  }, [sceneViewport, camera, neighborKey, keepRestoredCamera])
  useLayoutEffect(() => {
    if ((!overview && !overviewReturn?.opener?.sectionKey) || !overviewReturn || overviewReturn === restoredOverview.current || (neighborKey && !panelVisible)) return
    restoredOverview.current = overviewReturn
    if (overviewReturn.cameraScope === cameraScope) {
      if (neighborKey) neighborReveal.current = { chainKey: neighborKey, direction }
      if (!editingView) restoreCameraSnapshot(overviewReturn.view)
      else if (neighborKey || overviewReturn.view.mode === 'manual') camera.update(overviewReturn.view)
      else fitRef.current(overviewReturn.view.mode)
    }
    requestAnimationFrame(() => {
      if (previousScope.current !== cameraScope) return
      const { opener } = overviewReturn
      const control = opener?.sectionKey
        ? surface.current?.querySelector(`[data-chain-section-trigger="${CSS.escape(opener.sectionKey)}"]`)
        : opener?.cardKey
          ? surface.current?.querySelector(`[data-design-node="map:${CSS.escape(opener.cardKey)}"] .erp-chain-design__node-body`)
          : neighborPanel.current?.querySelector(opener?.neighborSteps ? '[data-neighbor-steps]' : '[data-close-overview-neighbors]')
      if (control) {
        control.focus({ preventScroll: true })
        if (!opener?.sectionKey) revealNeighborControl(control)
      }
    })
  }, [overview, overviewReturn, cameraScope, camera, editingView, neighborKey, direction, panelVisible, restoreCameraSnapshot, revealNeighborControl])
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
  const startConnect = (id) => {
    setConnecting(id)
    setSelection((previous) =>
      previous?.nodeId ? previous : previous?.anchorId ? { nodeId: previous.anchorId } : null
    )
    setPointer(null)
    setConnectionTarget(null)
  }
  const inspect = (id, from = connecting) => {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    if (sharedNodes.has(id)) {
      setConnecting(null)
      setSelection({ nodeId: id, shared: true })
      return
    }
    setSelection((previous) =>
      from ? { from, to: id, anchorId: previous?.anchorId || previous?.nodeId } : { nodeId: id }
    )
  }
  const nodeAt = (element) => {
    const target = element?.closest('[data-design-node]')
    return target && surface.current.contains(target) && library.byId.has(target.dataset.designNode)
      ? target.dataset.designNode
      : null
  }
  const startLine = (event, id) => {
    if (event.button !== 0) return
    event.stopPropagation()
    startConnect(id)
    gesture.current = {
      kind: 'line',
      id,
      pointerId: event.pointerId,
      start: point(event),
      moved: false,
    }
    viewport.current.setPointerCapture(event.pointerId)
  }
  const move = (event) => {
    const active = gesture.current
    if (!active) {
      if (connecting) setConnectionTarget(event.target.closest('.erp-chain-design__port') ? null : nodeAt(event.target))
      return
    }
    if (active.kind === 'pan') {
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
      return
    }
    const position = point(event)
    const dx = position.x - active.start.x
    const dy = position.y - active.start.y
    if (Math.hypot(dx, dy) * camera.getSnapshot().scale < 4 && !active.moved) return
    active.moved = true
    setPointer(position)
    setConnectionTarget(nodeAt(event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY)))
  }
  const up = (event) => {
    const active = gesture.current
    if (!active) return
    gesture.current = null
    if (viewport.current.hasPointerCapture(event.pointerId)) {
      viewport.current.releasePointerCapture(event.pointerId)
    }
    if (active.kind === 'pan') {
      suppressNeighborTap.current = active.waitForMovement && active.moved
      camera.flush()
      setPanning(false)
      return
    }
    if (active.moved) {
      const target = nodeAt(event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY))
      if (target) inspect(target, active.id)
    }
    setPointer(null)
    setConnectionTarget(null)
    suppressClick.current = active.moved
    window.setTimeout(() => {
      suppressClick.current = false
    }, 0)
  }
  const assessment =
    selection?.from && !selection.summary
      ? assessBusinessChainConnection(library, selection.from, selection.to)
      : null
  const existingEdge =
    selection?.from &&
    !selection.summary &&
    draft.edges.find(
      (edge) =>
        (edge.from === selection.from && edge.to === selection.to) ||
        (edge.kind === 'unknown' &&
          edge.from === selection.to &&
          edge.to === selection.from)
    )
  const selectedSummary =
    selection?.chainKey &&
    library.chains.find(({ value }) => value === selection.chainKey)
  const selectedNode = library.byId.get(selection?.nodeId)
  const selectedRoleHighlight = selectedNode && businessChainRoleHighlight(selectedNode.roles, selectedRoles)
  const selectedBranch = !editingView && assessment?.relation?.branchLabel ? assessment.relation : null
  const approvalSource = selectedBranch && library.byId.get(selectedBranch.from)
  const inspectBranch = ({ from, to }) => {
    const edge = routes.find((route) => route.from === from && route.to === to && route.paths.length === 1 && route.paths[0].length === 1)
    setSelection({ from, to, anchorId: from, edgeKey: edge?.key })
  }
  const verificationChain = library.chainDefinitions.get(
    selectedNode?.chainKey || library.byId.get(selection?.to)?.chainKey
  )
  const registeredSteps = (references) => verificationChain?.steps.filter((step) =>
    references.some((reference) => reference.key === step.key || reference.edgeKey === step.edgeKey)
  ) || []
  const directSteps = registeredSteps(selectedNode?.steps || [assessment?.relation?.evidence?.step].filter(Boolean))
  const verificationSteps = directSteps.length || approvalSource?.source.type !== 'approval' ? directSteps : registeredSteps(approvalSource.steps)
  const verificationType = selectedBranch || (!editingView && selectedNode?.source.type === 'approval') ? 'primary' : 'default'
  const openVerification = (key, trigger) => onOpenVerification(verificationChain.key, key, trigger)
  const [singleStep] = verificationSteps
  const verification = onOpenVerification && !selection?.shared && verificationSteps.length ? (
    verificationSteps.length === 1 ? (
      <Button type={verificationType} aria-label={`查看${singleStep.label}的规则与验证`} onClick={(event) => openVerification(singleStep.key, event.currentTarget)}>
        规则与验证
      </Button>
    ) : (
      <Dropdown
        trigger={['click']}
        menu={{ items: verificationSteps.map(({ key, label }) => ({ key, label })), onClick: ({ key }) => openVerification(key, verificationTrigger.current) }}
      >
        <Button ref={verificationTrigger} type={verificationType} aria-haspopup="menu" icon={<DownOutlined aria-hidden="true" />} iconPosition="end">规则与验证</Button>
      </Dropdown>
    )
  ) : null
  const removableNode =
    !selection?.shared && selectedNode && map.visibleIds.includes(selectedNode.id)
  // A mainline edge represents paths; disconnect their final links without removing intermediate nodes.
  const selectedEdges = new Set(
    selection?.summary
      ? selection.summary.paths.map((path) =>
          JSON.stringify([path.at(-1).from, path.at(-1).to])
        )
      : existingEdge
        ? [JSON.stringify([existingEdge.from, existingEdge.to])]
        : []
  )
  const canRemove = editingView && (
    removableNode ||
    draft.edges.some((edge) =>
      selectedEdges.has(JSON.stringify([edge.from, edge.to]))
    )
  )
  const removeSelection = () => {
    if (!canRemove) return
    change((previous) =>
      removableNode
        ? removeBusinessChainMapNode(previous, library, selectedNode.id)
        : hideBusinessChainMapEdges(previous, library, [...selectedEdges])
    )
    cancel()
    setNotice(
      removableNode
        ? '节点及相关视图连线已移出，可撤销。'
        : '已移除视图连线，可撤销。'
    )
    panTarget.current?.focus({ preventScroll: true })
  }
  const focusCandidate = readingNodeDetails ? selection?.nodeId || selection?.anchorId : selection?.anchorId || selection?.nodeId
  const focusId = selection?.chainKey
    ? nodes.some((node) => node.id === `map:${selection.chainKey}`) ? `map:${selection.chainKey}` : null
    : nodes.some((node) => node.id === focusCandidate) ? focusCandidate : null
  const directEdges = graph.edges.filter((edge) => edge.from === focusId || edge.to === focusId)
  const selectedReadingEdge = readingSingleChain && graph.edges.find((edge) => edge.key === selection?.edgeKey)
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
      if (restorable) camera.update(restorable.original)
      sidebarReveal.current = null
      return
    }
    if (editingView || restoredReadingSelection || !focusId || inspectorOnly || !viewportSize.width) return
    const control = surface.current.querySelector(`[data-design-node="${CSS.escape(focusId)}"] .erp-chain-design__node-body`)
    if (!control) return
    revealNeighborControl(control, true)
    const adjusted = camera.getView()
    if (adjusted !== before) sidebarReveal.current = { scope: cameraScope, original: restorable?.original || before, adjusted }
  }, [camera, cameraScope, showDetails, editingView, restoredReadingSelection, focusId, inspectorOnly, viewportSize.width, revealNeighborControl])
  const overviewInGraph = Boolean(selection?.overview && graph.edges.some((edge) => edge.overview?.key === selection.overview.key))
  const emphasized = highlightPath ? new Set(highlightPath) : overviewInGraph
    ? new Set([`map:${selection.overview.fromChainKey}`, `map:${selection.overview.toChainKey}`]) : nearby
  const hasEmphasis = Boolean(highlightPath || overviewInGraph || focusId || selectedReadingEdge)
  const neighborHighlights = new Set(neighborRelation
    ? [neighborRelation.fromChainKey, neighborRelation.toChainKey]
    : neighborKey ? [neighborKey] : [])
  const pending = editingView && connecting && library.byId.get(connecting)
  const showsConnectionPorts = (node) => editingView && !node.summary && !sharedNodes.has(node.id)
  const feedbackTarget = pending && (connectionTarget || (selection?.from === connecting ? selection.to : null))
  const feedbackStatus = feedbackTarget && !sharedNodes.has(feedbackTarget)
    ? assessBusinessChainConnection(library, connecting, feedbackTarget).status
    : null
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
  const goBackToNode = () => {
    setSelection({ nodeId: selection.anchorId })
    if (!selection.handoffFocus) return
    const shell = viewport.current.closest('.erp-chain-design__canvas-area')
    const selector = `[data-handoff-focus="${CSS.escape(selection.handoffFocus)}"]`
    requestAnimationFrame(() => shell.querySelector(selector)?.focus({ preventScroll: true }))
  }
  const returnToNode = selection?.anchorId && selection.anchorId !== selection.nodeId ? (
    <Button onClick={goBackToNode}>返回原节点</Button>
  ) : null
  const cardActions = selectedSummary ? (
    map.chainKey !== selectedSummary.value
      ? <Button onClick={() => onNavigateChain(selectedSummary.value)}>只看这条链路</Button>
      : null
  ) : selection?.overview ? null : selection?.summary ? (
    <>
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
      {editingView ? <Button danger onClick={removeSelection}>移除这条视图线</Button> : null}
    </>
  ) : selection?.shared ? null : selectedNode ? (
    <>
      {!nodes.some((node) => node.id === selectedNode.id) && removableNode && viewMode !== 'overview' ? (
        <Button onClick={() => {
          change((previous) => ({ ...previous, map: { ...map, expandedNodes: [...new Set([...map.expandedNodes, selectedNode.id])] } }))
          if (editingView) addNode(selectedNode.id)
          else setSelection({ nodeId: selectedNode.id })
        }}
        >展开此节点
        </Button>
      ) : null}
      <Button
        ref={focusTrigger}
        type={verificationType === 'primary' ? 'default' : 'primary'}
        onClick={() => {
          onNavigate(focusBusinessChainMap(draft, library, selectedNode.id), { nodeId: selectedNode.id })
        }}
      >
        聚焦此处
      </Button>
      {verification}
      {editingView ? (
        <>
          {!removableNode ? <Button onClick={() => addNode(selectedNode.id)}>加入画布</Button> : null}
          <Button disabled={!nodes.some((node) => node.id === selectedNode.id)} onClick={() => startConnect(selectedNode.id)}>
            从此节点连线
          </Button>
          <Button danger disabled={!removableNode} onClick={removeSelection}>
            移出画布
          </Button>
        </>
      ) : null}
    </>
  ) : selectedBranch && (returnToNode || verification) ? (
    <>{returnToNode}{verification}</>
  ) : assessment && editingView ? (
    <>
      {assessment.action ? (
        <Button onClick={() => addNode(assessment.action)}>加入所需动作</Button>
      ) : null}
      {existingEdge ? (
        <Button danger onClick={removeSelection}>
          移除这条视图线
        </Button>
      ) : assessment.status !== 'blocked' ? (
        <Button
          type="primary"
          onClick={() => {
            change((previous) => {
              const next = addBusinessChainDraftEdge(
                previous,
                library,
                selection.from,
                selection.to
              )
              const current = businessChainMapState(next, library)
              return {
                ...next,
                map: {
                  ...current,
                  hiddenEdges: (current.hiddenEdges || []).filter(
                    (key) =>
                      key !== JSON.stringify([selection.from, selection.to])
                  ),
                },
              }
            })
            close()
            setConnecting(null)
            setNotice(
              assessment.status === 'known'
                ? '已加入视图；业务是否能办理仍以实际条件为准。'
                : '已保留无方向的待核对参考线。'
            )
          }}
        >
          {assessment.status === 'known' ? '加入视图连线' : '保留待核对参考线'}
        </Button>
      ) : null}
      {pending && <Button onClick={close}>继续选点</Button>}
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
      (connecting || selection || panning)
    ) {
      event.preventDefault()
      if (connecting) cancelConnection()
      else if ((!editingView || selection?.detailsOnly) && selection && !panning) close()
      else cancel()
      return
    }
    if (event.key === 'Escape' && neighborKey) {
      event.preventDefault()
      dismissNeighbors()
      return
    }
    if (
      !editingView || gesture.current ||
      event.target.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]'
      )
    ) {
      return
    }
    if (event.altKey) return
    if (
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === 'z'
    ) {
      event.preventDefault()
      const restore = event.shiftKey ? onRedo : onUndo
      if (restore) {
        restore()
        panTarget.current?.focus({ preventScroll: true })
      }
    } else if (
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      (!connecting || assessment) &&
      ['Delete', 'Backspace'].includes(event.key) &&
      canRemove
    ) {
      event.preventDefault()
      removeSelection()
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
      <div className="erp-chain-design__toolbar-row erp-chain-design__reading-controls" role="group" aria-label="阅读范围与视图">
        {scopeField}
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
        {projected.salesAcceptance && (
          <BusinessChainDesignPopover
            kind="sales-variant"
            label="受理流程"
            title="选择受理流程"
            closeLabel="关闭受理流程选择"
            singleChoice
            current={library.salesAcceptanceVariants.find(({ key }) => key === salesVariant)?.readingLabel || '合并共同步骤'}
          >
            {(dismiss) => [{ key: undefined, label: '合并共同步骤' }, ...library.salesAcceptanceVariants].map(({ key, label, readingLabel }) => (
              <Button key={key || 'both'} aria-pressed={key === salesVariant} onClick={() => { selectVariant(key); dismiss() }}>{readingLabel || label}</Button>
            ))}
          </BusinessChainDesignPopover>
        )}
        <BusinessChainDesignPicker
          kind="role"
          value={selectedRoles.map(({ value }) => value)}
          groups={roleGroups}
          onChange={(highlightedRoles) => setReadingOptions({ highlightedRoles })}
          hint={overview && nodes.length > 0 ? '进入业务步骤或节点明细后，可查看办理岗位。' : undefined}
        />
        <span className="erp-chain-design__scope-label erp-chain-design__scope-summary" role="status" aria-label="当前探索范围">
          {focusedName && <span className="erp-chain-design__scope-focus" title={focusedName}>局部 {focusedName}</span>}
          <span className="erp-chain-design__scope-count">{layerSummary ? `${layerSummary} · ${scopeCount}` : scopeCount}</span>
        </span>
      </div>
      <div className="erp-chain-design__toolbar-row" role="group" aria-label="显示内容与画布操作">
        {availableLayers.length > 0 && (
          <div className="erp-chain-design__display-controls">
            <BusinessChainLayerFilter
              options={availableLayers}
              layers={layers}
              onShowAll={onShowAllRelations}
              onReturn={onReturnFromAllRelations}
              onChange={(value) => {
                cancel()
                setHighlightPath(null)
                setReadingOptions({ layers: value })
              }}
            />
          </div>
        )}
        {map.chainKey !== 'all' ? (
          <Button ref={scopePurpose} onClick={() => setSelection({ chainKey: map.chainKey })}>
            用途与交接
          </Button>
        ) : scopeHandoffs.length > 0 ? (
          <Button ref={scopePurpose} onClick={() => setSelection({ handoffIndex: true })}>
            链路交接
          </Button>
        ) : null}
        <div className="erp-chain-design__canvas-actions" role="group" aria-label="画布操作">
          {returnAction}
          {map.scope !== 'whole' && draft.nodes.length > 0 ? (
            <Button onClick={onReturn}>回到整体</Button>
          ) : null}
          {!overview && (map.scope === 'local' || canCollapseGrowth) && map.visibleIds.length > 0 && !canGrowUpstream && !canGrowDownstream && (
            <span className="erp-chain-design__scope-label">已没有更多前后内容可展开</span>
          )}
          {canGrowUpstream || canGrowDownstream || canCollapseGrowth ? (
            <Space wrap>
              <div className="erp-chain-design__growth" role="group" aria-label="展开一步">
                <span className="erp-chain-design__scope-label">展开一步</span>
                <Space.Compact>
                  <Button
                    aria-label="往前展开一步"
                    disabled={!canGrowUpstream}
                    onClick={() => {
                      change((previous) => growBusinessChainMap(previous, library, 'upstream'))
                      cancel()
                      setNotice('已扩大一层上游，已有节点位置保留。')
                    }}
                  >
                    往前
                  </Button>
                  <Button
                    aria-label="往后展开一步"
                    disabled={!canGrowDownstream}
                    onClick={() => {
                      change((previous) => growBusinessChainMap(previous, library, 'downstream'))
                      cancel()
                      setNotice('已扩大一层下游，已有节点位置保留。')
                    }}
                  >
                    往后
                  </Button>
                </Space.Compact>
              </div>
              {canCollapseGrowth ? (
                <Button
                  onClick={() => {
                    change((previous) => collapseBusinessChainMapGrowth(previous, library))
                    cancel()
                    setNotice('已收起额外展开，节点位置已保留。')
                  }}
                >
                  收起扩展
                </Button>
              ) : null}
            </Space>
          ) : null}
          <BusinessChainDesignViewportControls
            camera={camera}
            label="画布"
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
  const editingHint = editingView && !inspectorOnly
    ? nodes.some(showsConnectionPorts) ? CHAIN_CONNECTION_HINT : '进入业务步骤、节点明细或加入节点后，可从节点圆点试接。'
    : ''
  const canvasStatus = pending
    ? `从“${pending.label}”连接：拖到节点松开，或点节点查看条件`
    : focusedRelation || notice || (projected.nodes.length && !nodes.length
      ? '当前选择没有链内步骤，可在顶部勾选其他内容。'
      : editingHint)
  const canvas = (
    <div
      className="erp-chain-design__canvas-area"
      onKeyDown={handleCanvasKeyDown}
    >
      <div role="status" className="erp-chain-design__canvas-status" hidden={!canvasStatus}>
        {canvasStatus}
        {pending ? <Button onClick={cancelConnection}>取消连线</Button> : null}
      </div>
      <Splitter
        className="erp-chain-design__reading-split"
        onResize={(sizes) => {
          if (showDetails && !inspectorOnly) setDetailShare(sizes[1] / (sizes[0] + sizes[1]) * 100)
        }}
      >
        <Splitter.Panel className="erp-chain-design__diagram-panel" size={`${!showDetails ? 100 : inspectorOnly ? 0 : 100 - detailShare}%`} min={showDetails && !inspectorOnly ? '35%' : 0} resizable={showDetails && !inspectorOnly}>
          <Dropdown
            trigger={['contextMenu']}
            disabled={!editingView || panning}
            getPopupContainer={(trigger) => trigger.parentElement}
            menu={{
          items: [
            { key: 'arrange', label: '自动排布', disabled: !nodes.length },
          ],
          onClick: () => {
            change(arrangeBusinessChainMap(draft, library, viewMode, layout))
            cancel()
            setNotice('已自动排布，可撤销。')
          },
        }}
          >
            <BusinessChainDesignViewport
              ref={viewport}
              camera={camera}
              panTarget={panTarget}
              surface={surface}
              layoutRouteLabels={layoutRouteLabels}
              denseSections={wholeMapDetails}
              editingView={editingView}
              readingHint={widthReadingHint}
              width={width}
              height={height}
              className="erp-chain-design__viewport erp-diagram-canvas"
              role="region"
              aria-label="流程探索画布"
              data-view-mode={viewMode}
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
              onPointerLeave={() => setConnectionTarget(null)}
              onFocus={(event) => {
                if (connecting) setConnectionTarget(nodeAt(event.target))
              }}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setConnectionTarget(null)
              }}
              onPointerCancel={() => {
                if (connecting) cancelConnection()
                else cancel()
              }}
              onLostPointerCapture={(event) => {
                if (event.target !== event.currentTarget) return
                if (gesture.current?.kind === 'line') cancelConnection()
                else if (gesture.current) cancel()
              }}
              onDragOver={editingView ? (event) => {
            if (
              event.dataTransfer.types.includes(
                'application/x-plush-chain-node'
              )
            ) {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
            }
          } : undefined}
              onDrop={editingView ? (event) => {
            const id = event.dataTransfer.getData(
              'application/x-plush-chain-node'
            )
            if (!library.byId.has(id)) return
            event.preventDefault()
            const position = point(event)
            addNode(id, orientBusinessChainPoint({
              x: position.x - size.width / 2,
              y: position.y - size.height / 2,
            }, direction))
          } : undefined}
            >
              <>
                {!nodes.length && !projected.nodes.length ? (
                  <div className="erp-chain-design__empty">
                    <strong>从一个业务节点开始</strong>
                    <p>尚未加载链路。选择上方流程范围，或从节点库加入一个节点。</p>
                    <Button onPointerDown={(event) => event.stopPropagation()} onClick={() => onNavigateChain('all')}>加载业务全流程地图</Button>
                  </div>
            ) : null}
                {sectionFrames.map(({ key, label, x, y, width, height }) => (
                  <div key={key} data-chain-section={key} data-domain="group" className="erp-chain-design__section-frame" style={{ left: x, top: y, width, height }}>
                    {editingView ? (
                      <div className="erp-chain-design__section-title"><strong>{label}</strong></div>
                    ) : (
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
                    )}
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
                  <defs>
                    {['known', 'exception', 'correction', 'highlighted', ...Object.keys(CHAIN_RELATION_CUES)].map((kind) => (
                      <marker
                        key={kind}
                        id={`${arrow}-${kind}`}
                        data-design-arrow={kind}
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="7"
                        markerHeight="7"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" />
                      </marker>
                ))}
                  </defs>
                  {routes.map((edge, index) => {
                const unknown = edge.kind === 'unknown'
                const styleKind = edge.loopDirection === 'return' ? 'exception' : edge.kind
                const condensed =
                  edge.paths.length > 1 || edge.paths[0]?.length > 1
                const branch = styleKind === 'exception' || styleKind === 'correction'
                const direct = Boolean(focusId && [edge.from, edge.to].includes(focusId))
                const highlighted = highlightPath
                  ? emphasized.has(edge.from) && emphasized.has(edge.to)
                  : overviewInGraph ? selection.overview.key === edge.overview?.key
                    : direct || selectedReadingEdge?.key === edge.key
                const label = businessChainEdgeLabel(edge)
                const relation = readingNodeDetails && !condensed && !unknown && edge.paths[0]?.length === 1
                  ? purchaseChainEdgeContract(library, library.byPair.get(JSON.stringify([edge.from, edge.to])))
                  : null
                const cue = relation && CHAIN_RELATION_CUES[relation.type]
                const caption = cue
                  ? [edge.branchLabel, cue, !edge.branchLabel && relation.caption].filter(Boolean).join(' · ')
                  : label
                const contextualLabel = readingNodeDetails && !cue && !edge.branchLabel && !edge.loopDirection && label.length > 6
                const name = `${itemFor(edge.from).label}${unknown ? ' 与 ' : ' → '}${itemFor(edge.to).label}`
                const description = relation ? `${cue} · ${relation.detail}` : edge.overview?.label || label
                const tone = !branch && relation ? relation.type : styleKind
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
                          ...(readingNodeDetails && direct ? { anchorId: focusId } : {}),
                          ...(condensed ? { summary: edge } : {}),
                        }
                  )
                return (
                  <g
                    key={edge.key}
                    data-design-edge={styleKind}
                    data-design-edge-key={edge.key}
                    data-selected={selected || undefined}
                    data-edge-from={edge.from}
                    data-edge-to={edge.to}
                    data-condensed={condensed || undefined}
                    data-relation-kind={edge.overview?.kind}
                    data-relation-cue={relation?.type}
                    data-edge-tone={tone}
                    data-highlighted={highlighted || undefined}
                    data-direct-relation={(readingSingleChain && direct && !highlightPath) || undefined}
                    data-contextual-label={contextualLabel || undefined}
                    data-muted={
                      (hasEmphasis && !highlighted) ||
                      undefined
                    }
                    role="button"
                    tabIndex={0}
                    aria-label={`查看连线：${name}`}
                    aria-describedby={descriptionId}
                    aria-pressed={selected}
                    onFocus={() => setFocusedRelation(description ? relationTitle : null)}
                    onBlur={() => setFocusedRelation(null)}
                    onClick={selectEdge}
                    onKeyDown={(event) => {
                      if (['Enter', ' '].includes(event.key)) {
                        event.preventDefault()
                        selectEdge()
                      }
                    }}
                  >
                    <title>{relationTitle}</title>
                    {descriptionId ? <desc id={descriptionId}>{description}</desc> : null}
                    <path className="erp-chain-design__edge-hit" d={edge.d} />
                    <path
                      className="erp-chain-design__edge"
                      d={edge.paintD || edge.d}
                      markerEnd={unknown ? undefined : `url(#${arrow}-${selected || (highlighted && !branch) ? 'highlighted' : tone})`}
                    />
                    <BusinessChainEdgeLabel routeKey={edge.key} outlet={edge.branchLabel}>{caption}</BusinessChainEdgeLabel>
                  </g>
                )
              })}
                  {pending && pointer && connectingNode ? (
                    <path
                      className="erp-chain-design__preview"
                      d={connectionPreview(connectingNode, pointer, direction)}
                    />
              ) : null}
                </svg>
                {nodes.map((node) => {
              const item = itemFor(node.id)
              const type = node.summary ? 'group' : item.type
              const outline = businessChainNodeOutline(type, item.terminal)
              const overviewCard = node.summary
              const handoffCount = overviewCard ? businessChainHandoffs(catalog, node.chainKey).length : 0
              const exception = !node.summary && businessChainStepLayer(item, library) === 'exception'
              const roleHighlight = !node.summary && businessChainRoleHighlight(item.roles, selectedRoles)
              const nodeDescription = [exception && '异常分支节点', roleHighlight && `${CHAIN_DESIGN_TYPES[type]}。高亮岗位：${roleHighlight.text}`].filter(Boolean).join('。')
              const descriptionId = `${arrow}-${node.id}-description`
              const roleLabels = (item.roles || []).map((key) => library.roles.find((entry) => entry.value === key)?.label).filter(Boolean)
              const hasPorts = showsConnectionPorts(node)
              const isSource = hasPorts && connecting === node.id
              const status = feedbackTarget === node.id ? feedbackStatus : null
              const feedbackId = status ? `${descriptionId}-connection` : undefined
              return (
                <div
                  key={node.id}
                  className="erp-chain-design__node"
                  data-design-node={node.id}
                  data-domain={item.domain}
                  data-type={type}
                  data-node-outline={outline}
                  data-terminal={item.terminal || undefined}
                  data-overview-card={overviewCard || undefined}
                  data-exception-node={exception || undefined}
                  data-connection-source={isSource || undefined}
                  data-connection-feedback={status || undefined}
                  data-role-highlighted={roleHighlight?.kind}
                  data-reading-neighbor={(readingSingleChain && hasEmphasis && node.id !== focusId && emphasized.has(node.id)) || undefined}
                  data-dimmed={
                    (selectedRoles.length > 0 && !node.summary && !roleHighlight) ||
                    (hasEmphasis && !emphasized.has(node.id)) ||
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
                    aria-pressed={readingSingleChain && !node.summary ? selection?.nodeId === node.id || (selection?.edgeKey && focusId === node.id) || false : undefined}
                    aria-describedby={[nodeDescription && descriptionId, feedbackId].filter(Boolean).join(' ') || undefined}
                    onClick={() => {
                      if (!node.summary) {
                        inspect(node.id)
                      } else if (node.chainKey === map.chainKey) {
                        cancel()
                        setViewMode('mainline')
                        setNotice('')
                      } else {
                        onNavigateChain(node.chainKey, editingView ? 'mainline' : undefined, { cardKey: node.chainKey })
                      }
                    }}
                  >
                    {outline === 'shallow-cut' && <BusinessChainSystemOutline width={size.width} height={size.height} />}
                    {!overviewCard && (
                      <small className="erp-chain-design__node-type">
                        <DiagramNodeIcon type={type} />
                        {roleHighlight ? (
                          <>
                            <span className="erp-chain-design__node-type-name">{CHAIN_DESIGN_TYPES[type]} ·</span>
                            <span className="erp-chain-design__role-label" data-role-label title={roleHighlight.text}>{roleHighlight.text}</span>
                          </>
                        ) : (
                          <span>
                            {node.summary
                              ? `范围内 ${node.count} 步`
                              : [CHAIN_DESIGN_TYPES[type], roleLabels.length > 1 ? `${roleLabels.length} 个岗位` : roleLabels[0]].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </small>
                    )}
                    <strong>{item.label}</strong>
                    {node.summary && <span className="erp-chain-design__chain-chevron" aria-hidden="true">›</span>}
                    {item.terminal || item.entry ? <small>{item.terminal ? (type === 'record' ? '◉ 本次终止' : '本次终止') : '链路入口'}</small> : null}
                  </button>
                  {nodeDescription && <span id={descriptionId} hidden>{nodeDescription}</span>}
                  {pending && hasPorts && (!isSource || status) ? (
                    <button
                      type="button"
                      className="erp-chain-design__target-port"
                      tabIndex={-1}
                      aria-label={`连接至${item.label}`}
                      aria-describedby={feedbackId}
                      onClick={() => inspect(node.id)}
                    >
                      {status && <span aria-hidden="true">{connectionMarks[status]}</span>}
                    </button>
                  ) : null}
                  {feedbackId && <span id={feedbackId} className="erp-chain-design__target-label">{CHAIN_CONNECTION_LABELS[status]}</span>}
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
                      上下游（{handoffCount}）
                    </button>
                  ) : null}
                  {hasPorts ? (
                    <button
                      type="button"
                      className="erp-chain-design__port"
                      aria-label={`从${item.label}拖出连线`}
                      aria-pressed={isSource}
                      title={isSource ? CHAIN_CONNECTION_LABELS.source : '拖出连线，也可点此后再点目标节点'}
                      onPointerDown={(event) => startLine(event, node.id)}
                      onClick={() => {
                        if (suppressClick.current) {
                          suppressClick.current = false
                          return
                        }
                        startConnect(node.id)
                      }}
                    />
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
                    relationKey={overviewNeighbors.relationKey}
                    onRelation={(relationKey) => setOverviewNeighbors((previous) => ({ ...previous, relationKey }))}
                    onChain={(key) => onNavigateChain(key, 'mainline', { neighborSteps: true })}
                    onClose={() => dismissNeighbors()}
                    onFocus={revealNeighborControl}
                  />
                )}
              </>
            </BusinessChainDesignViewport>
          </Dropdown>
        </Splitter.Panel>
        <Splitter.Panel className="erp-chain-design__details-panel" size={`${!showDetails ? 0 : inspectorOnly ? 100 : detailShare}%`} min={showDetails ? inspectorOnly ? '100%' : 280 : 0} max={inspectorOnly ? '100%' : '60%'} resizable={showDetails && !inspectorOnly}>
          {showDetails ? (
            <CanvasCard
              key={selectedNode?.id || JSON.stringify(selection)}
              title={selectedSummary?.label || (selection.overview ? '链路衔接' : selection.handoffIndex ? '链路交接' : selectedNode?.label || '接入条件')}
              subtitle={!editingView && selectedNode?.source.type === 'approval' ? `${CHAIN_DESIGN_DOMAINS[selectedNode.domain]} · ${CHAIN_DESIGN_TYPES[selectedNode.type]}` : undefined}
              compactNode={Boolean(!editingView && selectedNode && selectedNode.source.type !== 'approval')}
              onClose={close}
              actions={cardActions}
            >
              {!selectedBranch && selection.label && <p>{selection.label}</p>}
              {selectedRoleHighlight && <p><strong>高亮岗位</strong> {selectedRoleHighlight.text}</p>}
              {!selectedBranch ? returnToNode : null}
              {!selectedNode && !selectedBranch ? verification : null}
              {selectedSummary ? (
                <ChainPurposeDetails
                  catalog={catalog}
                  chainKey={selectedSummary.value}
                  listedHandoffs={detailLayers && selectedSummary.value === map.chainKey ? listedHandoffs : undefined}
                  onRelation={(overview) => setSelection({ overview, relationOriginChainKey: selectedSummary.value })}
                  onOpenVerification={onOpenVerification}
                />
          ) : selection.overview ? (
            <ChainHandoffDetails
              catalog={catalog}
              relation={selection.overview}
              originChainKey={selection.relationOriginChainKey}
              onNavigate={onNavigateChain}
            />
          ) : selection.handoffIndex ? (
            <ChainHandoffList
              catalog={catalog}
              relations={listedHandoffs}
              onRelation={(overview) => setSelection({ handoffIndex: true, overview })}
            />
          ) : selection.summary ? (
            <>
              <p>这条线来自以下登记路径。</p>
              {onOpenPurchaseReadback && [selection.from, selection.to].some((id) => purchaseChainReceiptContext(library.byId.get(id))) ? (
                <Button onClick={onOpenPurchaseReadback}>核对同一张收货单</Button>
              ) : null}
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
                              onClick={() =>
                                setSelection({ nodeId: id, anchorId: selection.to })
                              }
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
            <>
              <p>这一步由以下受理流程共用。选择流程可查看其上下游、接入条件和办理岗位。</p>
              {(sharedNodes.get(selectedNode.id) || []).map((id) => {
                const item = library.byId.get(id)
                return <Button key={id} onClick={() => selectVariant(item.processNode.definitionKey, id)}>{item.variantLabel}</Button>
              })}
            </>
          ) : selectedNode ? (
            <BusinessChainDesignDetails
              key={selectedNode.id}
              catalog={catalog}
              library={library}
              node={selectedNode}
              draft={draft}
              onInspectBranch={!editingView ? inspectBranch : undefined}
              onCanvas={nodes.some((node) => node.id === selectedNode.id)}
              onHighlight={setHighlightPath}
              onOpenPurchaseReadback={onOpenPurchaseReadback}
              onRelation={(overview) => setSelection({ overview, relationOriginChainKey: selectedNode.chainKey, anchorId: selectedNode.id })}
              onInspect={(nodeId, handoffFocus) =>
                setSelection({
                  nodeId,
                  anchorId: selection.anchorId || selection.nodeId,
                  handoffFocus: selection.anchorId ? selection.handoffFocus : handoffFocus,
                })
              }
              onAdd={addNode}
              canvasRelations={readingSingleChain && focusId === selectedNode.id && !selection.detailsOnly ? {
                upstream: directEdges.filter((edge) => edge.to === focusId).length,
                downstream: directEdges.filter((edge) => edge.from === focusId).length,
              } : undefined}
              onExpand={overview ? undefined : (direction, targetId) => {
                change((previous) => {
                  const next = expandBusinessChainMap(previous, library, selectedNode.id, direction, targetId)
                  const ids = targetId ? [targetId] : businessChainNeighbors(library, selectedNode.id, direction)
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
              onInspect={(nodeId) => setSelection({ nodeId, anchorId: selection.anchorId || selectedBranch.from })}
              onOpenPurchaseReadback={onOpenPurchaseReadback}
            />
          ) : (
            <>
              <p>
                <strong>
                  {library.byId.get(selection.from).label} →{' '}
                  {library.byId.get(selection.to).label}
                </strong>
              </p>
              <p data-connection-status={assessment.status}>
                <strong>{CHAIN_CONNECTION_LABELS[assessment.status]}：</strong>
                {assessment.reason}
              </p>
              <PurchaseChainRelationDetails library={library} relation={assessment.relation} onOpenPurchaseReadback={onOpenPurchaseReadback} />
              <ChainDesignEvidence evidence={assessment.relation?.evidence} />
              {existingEdge ? (
                <p className="erp-chain-design__muted">这条关系已在视图中。</p>
              ) : null}
            </>
          )}
            </CanvasCard>
      ) : null}
        </Splitter.Panel>
      </Splitter>
    </div>
  )
  return <>{toolbar}{canvas}</>
}
