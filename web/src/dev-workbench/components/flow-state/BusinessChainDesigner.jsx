import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button, Popover, Tooltip, Typography } from 'antd'
import { CloseOutlined, PlusOutlined, RedoOutlined, UndoOutlined } from '@ant-design/icons'
import { preferredDiagramDirection } from '@/common/components/diagram/mermaidViewport.mjs'
import DevPageHeader from '../DevPageHeader.jsx'
import { useDevWorkbenchJourneySnapshot } from '../DevWorkbenchJourney.jsx'
import {
  WorkbenchSection,
  WorkbenchNotice,
  WorkbenchToolbar,
} from '../WorkbenchPattern.jsx'
import {
  addBusinessChainMapNode,
  focusBusinessChainMap,
  businessChainMapState,
  businessChainMapScope,
  projectBusinessChainMap,
  showBusinessChainWhole,
  arrangeAutomaticBusinessChainMap,
  arrangeBusinessChainMap,
} from '../../config/devBusinessChainMap.mjs'
import {
  CHAIN_READING_LAYERS, DEFAULT_BUSINESS_CHAIN_LAYOUT, MIN_READABLE_BUSINESS_CHAIN_SCALE,
  businessChainBaseLayer, businessChainCanvasLayers, businessChainHandoffs, businessChainHandoffView, businessChainReadingFit,
} from '../../config/devBusinessChainReading.mjs'
import useBusinessChainDraft, { useBusinessChainReadingDraft } from './useBusinessChainDraft.mjs'
import BusinessChainDesignExport from './BusinessChainDesignExport.jsx'
import useBusinessChainDesignFullscreen from './useBusinessChainDesignFullscreen.mjs'
import BusinessChainDesignCanvas from './BusinessChainDesignCanvas.jsx'
import BusinessChainLegend from './BusinessChainLegend.jsx'
import { createBusinessChainViewport } from './BusinessChainDesignViewport.jsx'
import { CHAIN_DISPLAY_OPTIONS, CHAIN_LAYOUT_OPTIONS } from '../../config/devBusinessChainDesignView.mjs'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import BusinessChainNodeLibrary from './BusinessChainNodeLibrary.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import Modal from '@/common/components/modal/AppModal.jsx'
import { BusinessChainActionContracts } from './BusinessChainReadingDetails.jsx'
import { applyDevFlowExplorerEntry } from '../../pages/devFlowExplorerNavigation.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_PAGE_TITLE_BY_ROUTE } from '../../config/devRoutes.mjs'
import './businessChainDesigner.css'

const initialFilters = (editing) => ({ view: editing ? 'steps' : 'all', search: '', domain: '', type: '', role: '', chain: '' })
const workspaceKey = (mode, draftId) => mode === 'edit' ? `draft-${draftId}` : mode

export default function BusinessChainDesigner({
  catalog, library, entry, onEntryApplied, initialRange, startBlank = false, startDesign = false, onWorkspaceModeChange,
  onOpenVerification, onOpenPurchaseReadback, returnToSource, restoredPurpose, readingViewSwitch, nodeDirectory, onOverview,
}) {
  const actionContracts = useRef(null)
  const legendId = useId()
  const { fullscreen, toggleFullscreen, workspaceRef, buttonRef } =
    useBusinessChainDesignFullscreen()
  const draftModel = useBusinessChainDraft(library)
  const { open: openDraft, openBlank, persisted, activeId, tabs } = draftModel
  const [mode, setMode] = useState(startBlank ? 'edit' : 'browse')
  const editingView = mode === 'edit'
  const [readingDraft, setReadingDraft] = useBusinessChainReadingDraft(library, initialRange)
  const draft = editingView ? draftModel.draft : readingDraft
  const change = editingView ? draftModel.change : setReadingDraft
  const [connecting, setConnecting] = useState(null)
  const [selection, setSelection] = useState(() =>
    library.chainDefinitions.has(restoredPurpose?.chainKey) ? restoredPurpose : null
  )
  const [notice, setNotice] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const exportTrigger = useRef(null)
  const [libraryVisible, setLibraryVisible] = useState(false)
  const resultTriggerId = useRef(null)
  const [filters, setFilters] = useState(() => initialFilters(startBlank))
  const [nodeScope, setNodeScope] = useState('current')
  const libraryList = useRef(null)
  const searchInput = useRef(null)
  const [history, setHistory] = useState([])
  const [camera] = useState(createBusinessChainViewport)
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0, fullWidth: 0, fullHeight: 0 })
  const [showingFullRelations, setShowingFullRelations] = useState(false)
  const savedWorkspaces = useRef({})
  const [modeRestore, setModeRestore] = useState(null)
  const [overviewNeighbors, setOverviewNeighbors] = useState(null)
  const [overviewView, setOverviewView] = useState('main')
  const [overviewReturn, setOverviewReturn] = useState(null)
  const [legendOpen, setLegendOpen] = useState(false)
  const [handoffsOpen, setHandoffsOpen] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const legendTrigger = useRef(null)
  const handoffsTrigger = useRef(null)
  const legendPanel = useRef(null)
  const appliedEntry = useRef(null)
  const { mode: viewMode = 'mainline', highlightedRoles = [] } = draft.presentation || {}
  const map = businessChainMapState(draft, library)
  const readingSingleChain = !editingView && map.scope === 'whole' && map.chainKey !== 'all' && viewMode !== 'overview'
  const selectedRoles = library.roles.filter(({ value }) => highlightedRoles.includes(value))
  const savedLayout = draft.presentation?.layout
  const savedDirection = draft.presentation?.direction
  const baseLayer = map.chainKey === 'all' ? 'mainline' : businessChainBaseLayer(library.chainDefinitions.get(map.chainKey))
  const singleChainReading = useMemo(() => {
    if (!readingSingleChain) return null
    const layout = savedLayout ?? DEFAULT_BUSINESS_CHAIN_LAYOUT
    const direction = savedDirection ?? (layout === 'flow' ? 'TB' : 'LR')
    const complete = projectBusinessChainMap(draft, library, 'all', { automaticLayout: true })
    const allLayers = businessChainCanvasLayers(complete, library, businessChainHandoffs(catalog, map.chainKey), true).map(({ value }) => value)
    const baseLayers = [baseLayer]
    if (!viewportSize.fullWidth || !viewportSize.fullHeight) return { baseLayers, allLayers, focus: true, layout, direction }
    const fitOptions = {
      baseLayers,
      allLayers,
      layout,
      direction,
      viewportSize: { width: viewportSize.fullWidth, height: viewportSize.fullHeight },
    }
    const { focus, scale } = businessChainReadingFit(complete, library, fitOptions)
    if (savedLayout) return { baseLayers, allLayers, focus, layout, direction }
    let visibleGraph = complete
    let visibleLayout = layout
    if (focus || scale < MIN_READABLE_BUSINESS_CHAIN_SCALE) {
      const staged = projectBusinessChainMap(
        { ...draft, presentation: { ...draft.presentation, layout: 'flow' } }, library, 'all', { automaticLayout: true }
      )
      if (focus || businessChainReadingFit(staged, library, { ...fitOptions, layout: 'flow', baseLayers: undefined }).scale >= MIN_READABLE_BUSINESS_CHAIN_SCALE) {
        visibleGraph = staged
        visibleLayout = 'flow'
      }
    }
    const visibleScale = (readingDirection) => businessChainReadingFit(visibleGraph, library, {
      layout: visibleLayout,
      direction: readingDirection,
      allLayers: focus ? baseLayers : allLayers,
      viewportSize: fitOptions.viewportSize,
    }).scale
    return {
      baseLayers,
      allLayers,
      focus,
      layout: visibleLayout,
      direction: savedDirection ?? preferredDiagramDirection({ LR: visibleScale('LR'), TB: visibleScale('TB') }, fitOptions.viewportSize),
    }
  }, [readingSingleChain, draft, library, map.chainKey, catalog, baseLayer, savedLayout, savedDirection, viewportSize.fullWidth, viewportSize.fullHeight])
  const layout = singleChainReading?.layout ?? savedLayout ?? DEFAULT_BUSINESS_CHAIN_LAYOUT
  const direction = singleChainReading?.direction ?? savedDirection ?? 'LR'
  const automaticLayers = readingSingleChain && draft.presentation?.layers === undefined
  const widthReadingHint = readingSingleChain && layout === 'flow' && (
    (automaticLayers && singleChainReading.focus && !showingFullRelations) ||
    (viewMode === 'mainline' && direction === 'TB')
  )
  const layers = useMemo(() => {
    if (showingFullRelations && singleChainReading) return singleChainReading.allLayers
    if (draft.presentation?.layers !== undefined) return draft.presentation.layers
    if (!singleChainReading) return [baseLayer]
    return singleChainReading.focus ? singleChainReading.baseLayers : singleChainReading.allLayers
  }, [showingFullRelations, singleChainReading, draft.presentation?.layers, baseLayer])
  const layerSummary = showingFullRelations && readingSingleChain ? '全部关系'
    : automaticLayers ? singleChainReading.focus ? '优先看主线' : '全部关系' : null
  const cameraScope = JSON.stringify([
    workspaceKey(mode, activeId), map.chainKey, map.scope, map.scope === 'local' ? map.focusId : null,
    viewMode, viewMode === 'overview' ? overviewView : layers, layout, direction,
  ])
  const setPresentation = editingView ? draftModel.changePresentation : (patch) => {
    if (patch.layers) setShowingFullRelations(false)
    setReadingDraft((previous) => ({ ...previous, presentation: { ...previous.presentation, ...patch } }))
  }
  const setViewMode = (mode) => {
    if (mode !== 'overview') setOverviewNeighbors(null)
    setPresentation({ mode })
  }
  const handoffView = businessChainHandoffView(catalog, library, map, viewMode, layers)
  const { related } = handoffView
  const projected = useMemo(
    () => projectBusinessChainMap(draft.presentation?.layout ? draft : { ...draft, presentation: { ...draft.presentation, layout } }, library, viewMode, {
      automaticLayout: !editingView,
      overviewView: overviewView === 'all' ? overviewView : undefined,
    }),
    [draft, library, viewMode, layout, editingView, overviewView]
  )
  const visibleOverviewNeighbors = overviewNeighbors && projected.nodes.some((node) => node.summary && node.chainKey === overviewNeighbors.chainKey)
    ? overviewNeighbors
    : null
  const scope = businessChainMapScope(draft, library)
  const present = new Set(scope.nodes.map((node) => node.id))
  const restoreEdit = (restore) => () => {
    restore()
    setConnecting(null)
    setSelection(null)
    setOverviewNeighbors(null)
    setNotice('')
  }
  const onUndo = editingView && draftModel.past.length ? restoreEdit(draftModel.undo) : undefined
  const onRedo = editingView && draftModel.future.length ? restoreEdit(draftModel.redo) : undefined
  const resetInteraction = () => {
    setConnecting(null)
    setSelection(null)
    setNotice('')
  }
  const captureContext = useCallback(() => ({
    selection,
    filters,
    nodeScope,
    libraryVisible,
    overviewView,
    overviewNeighbors,
    showingFullRelations,
    cameraScope,
    scrollTop: libraryList.current?.scrollTop || 0,
    resultTriggerId: resultTriggerId.current,
  }), [selection, filters, nodeScope, libraryVisible, overviewView, overviewNeighbors, showingFullRelations, cameraScope])
  const restoreContext = useCallback((frame, editing) => {
    setSelection(frame?.selection ?? null)
    setFilters(frame?.filters ?? initialFilters(editing))
    setNodeScope(frame?.nodeScope ?? 'current')
    setLibraryVisible(frame?.libraryVisible ?? false)
    setOverviewView(frame?.overviewView ?? 'main')
    setOverviewNeighbors(frame?.overviewNeighbors ?? null)
    setShowingFullRelations(frame?.showingFullRelations ?? false)
    resultTriggerId.current = frame?.resultTriggerId ?? null
    setConnecting(null)
    setNotice('')
    requestAnimationFrame(() => {
      if (libraryList.current) libraryList.current.scrollTop = frame?.scrollTop ?? 0
    })
  }, [])
  useDevWorkbenchJourneySnapshot('flow-explorer', () => ({
    ...captureContext(),
    readingDraft,
    history,
    view: camera.getView(),
    searchDraft: searchInput.current?.input?.value,
  }), (frame) => {
    setReadingDraft(frame.readingDraft)
    restoreContext(frame, editingView)
    setHistory(frame.history)
    setModeRestore(frame)
  })
  const switchWorkspace = useCallback((next, draftId, closing = false) => {
    const currentKey = workspaceKey(mode, activeId)
    const nextKey = workspaceKey(next, draftId)
    if (currentKey === nextKey) return
    const frameSelection = connecting && selection?.from === connecting
      ? (selection.anchorId ? { nodeId: selection.anchorId } : null)
      : selection
    if (closing) delete savedWorkspaces.current[currentKey]
    else {
      savedWorkspaces.current[currentKey] = {
        ...captureContext(),
        selection: frameSelection,
        history,
        view: camera.getView(),
        searchDraft: searchInput.current?.input?.value,
      }
    }
    const frame = savedWorkspaces.current[nextKey]
    restoreContext(frame, next === 'edit')
    setHistory(frame?.history ?? [])
    setOverviewReturn(null)
    setModeRestore(frame ?? null)
    setLegendOpen(false)
    setMode(next)
  }, [mode, activeId, connecting, selection, captureContext, history, camera, restoreContext])
  const switchMode = useCallback((next) => {
    if (next === mode) return
    const draftId = next === 'edit' && !startBlank ? openDraft({
      ...readingDraft,
      presentation: { ...readingDraft.presentation, layout, direction, layers },
    }) : activeId
    switchWorkspace(next, draftId)
  }, [mode, startBlank, openDraft, readingDraft, layout, direction, layers, activeId, switchWorkspace])
  const focusDraftTab = (id) => requestAnimationFrame(() => {
    const document = workspaceRef.current?.ownerDocument
    const tab = document?.getElementById(`${legendId}-draft-${id}`) || workspaceRef.current?.querySelector('.erp-dev-workspace-tool-views [aria-current="page"]')
    tab?.focus({ preventScroll: true })
  })
  const addDraftTab = () => {
    const id = openBlank()
    switchWorkspace('edit', id)
    focusDraftTab(id)
  }
  const closeDraftTab = () => {
    const id = draftModel.closeDraft()
    setConfirmClose(false)
    switchWorkspace('edit', id, true)
    focusDraftTab(id)
  }
  useEffect(() => {
    if (startBlank) {
      if (appliedEntry.current === 'blank') {
        if (persisted) onEntryApplied?.()
      } else {
        appliedEntry.current = 'blank'
        // Keep the explicit entry until the blank draft is saved in this tab.
        switchWorkspace('edit', openBlank())
      }
      return
    }
    if (!entry) {
      appliedEntry.current = null
      switchMode(startDesign ? 'edit' : 'browse')
      return
    }
    if (appliedEntry.current === entry) return
    appliedEntry.current = entry
    if (editingView) switchMode('browse')
    setModeRestore(null)
    setReadingDraft((previous) => applyDevFlowExplorerEntry(previous, library, entry))
    const target = entry.nodeId || entry.nodeKey ? library.byId.get(entry.nodeId || `node:${entry.nodeKey}`) : null
    setSelection(target ? { nodeId: target.representedBy || target.id } : null)
    setOverviewNeighbors(null)
    setShowingFullRelations(false)
    onEntryApplied?.()
  }, [startBlank, startDesign, entry, library, onEntryApplied, persisted, openBlank, editingView, setReadingDraft, switchMode, switchWorkspace])
  const navigateReading = (next, selected = null, kind = 'focus', opener = null) => {
    const frame = {
      ...captureContext(),
      draft,
      kind,
      view: camera.getView(),
      ...(viewMode === 'overview' || opener?.sectionKey ? { overviewReturn: { opener } } : {}),
    }
    setHistory((previous) => [...previous.slice(-15), frame])
    change(next)
    setSelection(selected)
    setOverviewNeighbors(null)
    setShowingFullRelations(kind === 'relations')
    setConnecting(null)
    setNotice('')
  }
  const navigateChain = (key, mode, opener = null, nodeKey = null) => {
    if (nodeKey) {
      const target = library.byId.get(`node:${nodeKey}`)
      navigateReading(applyDevFlowExplorerEntry(draft, library, { chainKey: key, nodeKey }), { nodeId: target.representedBy || target.id }, 'chain', opener)
      return
    }
    if (!editingView) {
      navigateReading(applyDevFlowExplorerEntry(draft, library, { chainKey: key }, mode), null, 'chain', opener)
      return
    }
    const nextMode = mode ?? (key === 'all' ? 'overview' : viewMode === 'overview' ? 'mainline' : viewMode)
    const next = arrangeAutomaticBusinessChainMap(showBusinessChainWhole(draft, library, key), library, nextMode, layout)
    const defaultLayer = key === 'all' ? 'mainline' : businessChainBaseLayer(library.chainDefinitions.get(key))
    const nextLayers = defaultLayer !== 'mainline' && layers.length && !layers.includes(defaultLayer) ? [...layers, defaultLayer] : layers
    navigateReading({
      ...next,
      presentation: { ...draft.presentation, layout, mode: nextMode, highlightedRoles, layers: nextLayers },
    }, null, 'chain', opener)
  }
  const returnReading = (preserveGranularity = false) => {
    const previous = history.at(-1)
    if (!previous) return
    const keepGranularity = preserveGranularity === true && previous.draft.presentation?.mode !== 'overview'
    change(keepGranularity ? { ...previous.draft, presentation: { ...previous.draft.presentation, mode: viewMode, highlightedRoles } } : previous.draft)
    setHistory((items) => items.slice(0, -1))
    restoreContext(previous, editingView)
    if (!previous.overviewReturn) setModeRestore(previous)
    setOverviewReturn(previous.overviewReturn ? { ...previous.overviewReturn, view: previous.view, cameraScope: previous.cameraScope } : null)
  }
  const addNode = (id, position) => {
    const item = library.byId.get(id)
    const alreadyLoaded = present.has(id)
    if (viewMode === 'overview') {
      const withNode = alreadyLoaded ? draft : addBusinessChainMapNode(draft, library, id, position)
      navigateReading(focusBusinessChainMap(withNode, library, id), { nodeId: id })
      return
    }
    if (alreadyLoaded && projected.salesAcceptance && library.salesAcceptanceVariants.some(({ key }) => key === item.processNode?.definitionKey)) {
      setPresentation({ salesAcceptanceVariant: item.processNode.definitionKey })
    }
    if (!alreadyLoaded) {
      change((previous) =>
        addBusinessChainMapNode(previous, library, id, position)
      )
      setNotice(`已加入“${library.byId.get(id).label}”，可逐步展开上下游。`)
    }
    setSelection(
      connecting && connecting !== id
        ? { from: connecting, to: id }
        : { nodeId: id }
    )
  }
  const scopeField = (
    <BusinessChainDesignPicker
      kind="scope"
      value={draft.nodes.length ? map.chainKey : null}
      groups={library.chainOptionGroups}
      onChange={(key) => {
        if (key !== map.chainKey || map.scope !== 'whole') navigateChain(key)
      }}
    />
  )
  const setLayout = (value) => {
    if (value === savedLayout) return
    const next = arrangeBusinessChainMap(draft, library, viewMode, value)
    change({ ...next, presentation: { ...draft.presentation, mode: viewMode, highlightedRoles, layout: value } })
    setOverviewNeighbors(null)
    resetInteraction()
    setNotice(value === 'lanes' ? '已按业务领域划分泳道。' : '已按阶段排布。')
  }
  const showLibrary = editingView || (libraryVisible && !selection?.detailsOnly)
  const showingOverview = map.chainKey === 'all' && map.scope === 'whole' && viewMode === 'overview'
  const returningFromAllRelations = history.at(-1)?.kind === 'relations'
  const contractChain = !editingView && onOpenVerification && catalog.businessChains.find(({ key }) => key === map.chainKey)
  const overviewTools = !editingView && showingOverview ? (
    <SlidingSegmented
      aria-label="业务地图关系"
      value={overviewView}
      options={[
          { value: 'main', label: '主业务流' },
          { value: 'all', label: `全部跨链关系 · ${library.overview.relations.length}` },
        ]}
      onChange={(value) => {
        setOverviewNeighbors(null)
        setOverviewView(value)
      }}
    />
  ) : null
  const title = DEV_PAGE_TITLE_BY_ROUTE[DEV_FLOW_EXPLORER_ROUTE]
  const overviewShortcutLabel = '返回业务全流程地图'
  const draftTools = editingView ? (
    <>
      <Button icon={<PlusOutlined aria-hidden="true" />} onClick={addDraftTab}>新建空白视图</Button>
      <Button icon={<UndoOutlined aria-hidden="true" />} disabled={!onUndo} onClick={onUndo}>撤销</Button>
      <Button icon={<RedoOutlined aria-hidden="true" />} disabled={!onRedo} onClick={onRedo}>重做</Button>
    </>
  ) : null
  const getExportGraph = () => {
    const chain = library.chains.find(({ value }) => value === map.chainKey)?.label || '业务全流程地图'
    return {
      surface: workspaceRef.current.querySelector('.erp-chain-design__surface'),
      scale: camera.getSnapshot().scale,
      title: chain,
      related,
      context: [
        `${map.scope === 'whole' ? '整体' : '局部'} · ${chain}`,
        map.focusId ? library.byId.get(map.focusId)?.label : '',
        CHAIN_DISPLAY_OPTIONS[viewMode].label,
        viewMode === 'overview' ? '' : CHAIN_LAYOUT_OPTIONS[layout].label,
        projected.salesAcceptance ? library.salesAcceptanceVariants.find(({ key }) => key === draft.presentation?.salesAcceptanceVariant)?.label || '合并共同步骤' : '',
        selectedRoles.length ? `高亮岗位：${selectedRoles.map(({ label }) => label).join('、')}` : '',
        layers.map((key) => CHAIN_READING_LAYERS.find((layer) => layer.value === key)?.label).join('、'),
      ].filter(Boolean).join(' · '),
    }
  }
  const draftNavigation = editingView && tabs.length > 1 ? (
    <>
      <SlidingTabList className="erp-navigation-tabs erp-navigation-tabs--options erp-chain-design__draft-tabs" aria-label="草稿页签">
        {tabs.map(({ id }) => (
          <button
            key={id}
            id={`${legendId}-draft-${id}`}
            type="button"
            role="tab"
            aria-selected={id === activeId}
            aria-controls={`${legendId}-workspace`}
            onClick={() => {
              draftModel.selectDraft(id)
              switchWorkspace('edit', id)
            }}
          >
            草稿 {id}
          </button>
        ))}
      </SlidingTabList>
      <Button
        size="small"
        type="text"
        icon={<CloseOutlined aria-hidden="true" />}
        aria-label="关闭当前草稿页签"
        title="关闭当前草稿页签"
        onClick={() => draft.nodes.length || draftModel.restoreFailed ? setConfirmClose(true) : closeDraftTab()}
      />
    </>
  ) : null
  const renderDiagram = (resultsPanel) => (
    <>
      {confirmClose ? (
        <Modal title="关闭草稿页签？" open okText="关闭页签" cancelText="继续编辑" okButtonProps={{ danger: true }} onOk={closeDraftTab} onCancel={() => setConfirmClose(false)}>
          <p>关闭会移除这个页签及其编辑记录。浏览器保留最近成功保存的一份草稿。</p>
        </Modal>
  ) : null}
      {editingView && draftModel.issue ? <WorkbenchNotice tone="error" title={draftModel.issue} action={!draftModel.restoreFailed ? <Button onClick={draftModel.retryPersistence}>重试自动保留</Button> : null} /> : null}
      <div id={`${legendId}-workspace`} role={editingView && tabs.length > 1 ? 'tabpanel' : 'region'} aria-label={editingView && tabs.length > 1 ? undefined : editingView ? '设计草稿' : '链路探索'} aria-labelledby={editingView && tabs.length > 1 ? `${legendId}-${workspaceKey(mode, activeId)}` : undefined} className="erp-chain-design__workspace" data-library-visible={showLibrary}>
        <BusinessChainDesignCanvas
          libraryVisible={showLibrary}
          scopeField={scopeField}
          setLayout={setLayout}
          returnAction={history.length > 0 && (!returningFromAllRelations || !readingSingleChain) ? (
            <Button type="text" onClick={returnReading}>{returningFromAllRelations ? '返回原位置' : '返回来处'}</Button>
          ) : null}
          resultTriggerId={resultTriggerId}
          fullscreen={fullscreen}
          toggleFullscreen={toggleFullscreen}
          fullscreenButtonRef={buttonRef}
          exportAction={{
            label: '导出当前范围',
            opensDialog: true,
            buttonRef: exportTrigger,
            disabled: !scope.nodes.length,
            onClick: () => setExportOpen(true),
          }}
          map={map}
          projected={projected}
          handoffView={handoffView}
          overviewNeighbors={visibleOverviewNeighbors}
          setOverviewNeighbors={setOverviewNeighbors}
          overviewReturn={overviewReturn}
          viewMode={viewMode}
          setViewMode={setViewMode}
          catalog={catalog}
          library={library}
          draft={draft}
          change={change}
          onUndo={onUndo}
          onRedo={onRedo}
          addNode={editingView ? addNode : undefined}
          selectedRoles={selectedRoles}
          editingView={editingView}
          connecting={connecting}
          setConnecting={setConnecting}
          selection={selection}
          setSelection={setSelection}
          notice={notice}
          setNotice={setNotice}
          camera={camera}
          cameraScope={cameraScope}
          cameraRestore={modeRestore}
          viewportSize={viewportSize}
          onViewportSizeChange={setViewportSize}
          onNavigate={navigateReading}
          onNavigateChain={navigateChain}
          onOpenVerification={onOpenVerification}
          onOpenPurchaseReadback={onOpenPurchaseReadback}
          onReturn={() => history.at(-1)?.kind === 'focus' ? returnReading(true) : navigateChain(map.chainKey, viewMode)}
          layers={layers}
          layout={layout}
          direction={direction}
          readingSingleChain={readingSingleChain}
          layerSummary={layerSummary}
          onShowAllRelations={readingSingleChain ? () => navigateReading(draft, null, 'relations') : undefined}
          onReturnFromAllRelations={readingSingleChain && returningFromAllRelations ? () => returnReading() : undefined}
          widthReadingHint={widthReadingHint}
          setReadingOptions={setPresentation}
        />
        {resultsPanel}
      </div>
      {contractChain ? <BusinessChainActionContracts key={contractChain.key} catalog={catalog} chain={contractChain} detailsRef={actionContracts} hidden={fullscreen} onOpenVerification={onOpenVerification} /> : null}
      {!editingView && showingOverview ? (
        <AppDrawer
          title="跨链关系精确清单"
          open={handoffsOpen}
          width="min(880px, 100vw)"
          destroyOnHidden
          onClose={() => setHandoffsOpen(false)}
          afterOpenChange={(open) => { if (!open) handoffsTrigger.current?.focus({ preventScroll: true }) }}
        >
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="跨链关系精确清单">
              <thead><tr><th scope="col">来源链路</th><th scope="col">关系与条件</th><th scope="col">目标链路</th></tr></thead>
              <tbody>
                {library.overview.relations.map((relation) => (
                  <tr key={relation.key}>
                    <th scope="row">
                      <Button
                        type="link"
                        onClick={() => {
                        setSelection({ chainKey: relation.fromChainKey })
                        setHandoffsOpen(false)
                      }}
                      >{library.chainDefinitions.get(relation.fromChainKey).label}
                      </Button>
                    </th>
                    <td>{relation.label}</td>
                    <td>
                      <Button
                        type="link"
                        onClick={() => {
                        setSelection({ chainKey: relation.toChainKey })
                        setHandoffsOpen(false)
                      }}
                      >{library.chainDefinitions.get(relation.toChainKey).label}
                      </Button>
                    </td>
                  </tr>
            ))}
              </tbody>
            </table>
          </div>
        </AppDrawer>
  ) : null}
      <footer className="erp-chain-design__footer">
        <span>{editingView ? '本地草稿 · ' : ''}{projected.wholeDetail || projected.salesAcceptance ? '已载入的原始流程' : '当前范围已载入'}：{scope.nodes.length} 个节点 · {scope.edges.length} 条关系</span>
        {!editingView && showingOverview ? (
          <Button ref={handoffsTrigger} type="text" onClick={() => setHandoffsOpen(true)}>
            跨链关系精确清单 · {library.overview.relations.length}
          </Button>
        ) : null}
        <Popover
          trigger="click"
          open={legendOpen}
          onOpenChange={setLegendOpen}
          placement="topRight"
          arrow={false}
          afterOpenChange={(visible) => {
            if (visible) legendPanel.current?.focus({ preventScroll: true })
          }}
          getPopupContainer={(element) => element.closest('.erp-chain-design')}
          classNames={{ root: 'erp-chain-legend-popover' }}
          content={(
            <BusinessChainLegend
              key={String(legendOpen)}
              open={legendOpen}
              workspaceRef={workspaceRef}
              panelRef={legendPanel}
              editing={editingView}
              onClose={() => {
                setLegendOpen(false)
                legendTrigger.current?.focus({ preventScroll: true })
              }}
            />
          )}
        >
          <Button ref={legendTrigger} type="text" aria-expanded={legendOpen} aria-label="图例与操作说明">图例与操作</Button>
        </Popover>
      </footer>
    </>
  )
  const renderWorkspace = (search, resultsPanel) => (
    <WorkbenchSection
      flat
      className="erp-chain-design"
      aria-label="流程探索"
    >
      <DevPageHeader
        className="erp-chain-design__header"
        title={
          <Typography.Title level={1} aria-label={title}>
            <Tooltip
              title={overviewShortcutLabel}
              trigger={['hover', 'focus']}
              placement="bottom"
              getPopupContainer={() => workspaceRef.current}
            >
              <button
                type="button"
                className="erp-chain-design__overview-shortcut"
                aria-label={`${title}，${overviewShortcutLabel}`}
                onClick={(event) => {
                    if (nodeDirectory) onOverview()
                    else if (!showingOverview) navigateChain('all', 'overview', event.currentTarget)
                  }}
              >
                {title}
              </button>
            </Tooltip>
          </Typography.Title>
          }
        onWorkspaceViewChange={({ search }, active) => {
            if (!active) onWorkspaceModeChange(search ? 'edit' : 'browse')
            return true
          }}
      >
        {returnToSource}
      </DevPageHeader>
      <WorkbenchToolbar role="group" aria-label={editingView ? '设计草稿工具' : '链路探索工具'} actions={draftNavigation} tools={nodeDirectory ? undefined : draftTools}>
        {!editingView && !fullscreen && readingViewSwitch}
        {nodeDirectory ? null : search}
        {!editingView && !nodeDirectory ? (
          <Button
            aria-expanded={showLibrary}
            onClick={() => {
                setSelection(null)
                setLibraryVisible((visible) => !visible)
                setNodeScope('all')
              }}
          >
            节点目录
          </Button>
          ) : null}
        {contractChain && !fullscreen && !nodeDirectory ? (
          <Button
            onClick={() => {
                actionContracts.current.open = true
                actionContracts.current.querySelector('summary')?.focus()
              }}
          >
            动作合同
          </Button>
          ) : null}
        {nodeDirectory ? null : overviewTools}
      </WorkbenchToolbar>
      {nodeDirectory || renderDiagram(resultsPanel)}
      {nodeDirectory ? null : (
        <BusinessChainDesignExport
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          triggerRef={exportTrigger}
          getGraph={getExportGraph}
          onNotice={setNotice}
        />
      )}
    </WorkbenchSection>
  )
  return (
    <div
      ref={workspaceRef}
      className="erp-chain-design-shell"
      data-fullscreen={fullscreen ? 'true' : undefined}
      role={fullscreen ? 'dialog' : undefined}
      aria-modal={fullscreen ? 'true' : undefined}
      aria-label={fullscreen ? '流程探索全屏' : undefined}
    >
      <BusinessChainNodeLibrary
        id={`${legendId}-library`}
        editingView={editingView}
        viewKey={workspaceKey(mode, activeId)}
        searchRef={searchInput}
        searchDraft={modeRestore?.searchDraft}
        hidden={!showLibrary}
        library={library}
        present={present}
        selectedNodeId={selection?.nodeId}
        connecting={connecting}
        onAdd={editingView ? addNode : undefined}
        onOpenChain={(key) => {
          navigateChain(key)
          setLibraryVisible(false)
          setFilters((previous) => ({ ...previous, search: '' }))
        }}
        onInspect={(nodeId, element) => { resultTriggerId.current = element.id; setConnecting(null); setSelection({ nodeId, detailsOnly: true }) }}
        onToggle={() => {
          setLibraryVisible(false)
          searchInput.current?.focus({ preventScroll: true })
        }}
        filters={filters}
        setFilters={setFilters}
        chainKey={map.chainKey}
        nodeScope={nodeScope}
        setNodeScope={setNodeScope}
        listRef={libraryList}
        onShowResults={() => { setLibraryVisible(true); setSelection(null) }}
      >
        {renderWorkspace}
      </BusinessChainNodeLibrary>
    </div>
  )
}
