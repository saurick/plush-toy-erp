import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button, Popover, Tooltip, Typography } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import DevPageHeader from '../DevPageHeader.jsx'
import { useDevWorkbenchJourneySnapshot } from '../DevWorkbenchJourney.jsx'
import {
  WorkbenchSection,
  WorkbenchNotice,
} from '../WorkbenchPattern.jsx'
import {
  CHAIN_CONNECTION_HINT,
  CHAIN_DESIGN_DOMAINS,
  CHAIN_DESIGN_TYPES,
  buildBusinessChainDesignLibrary,
} from '../../config/devBusinessChainDesign.mjs'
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
import { CHAIN_READING_LAYERS, businessChainBaseLayer, businessChainHandoffView } from '../../config/devBusinessChainReading.mjs'
import useBusinessChainDraft, { useBusinessChainReadingDraft } from './useBusinessChainDraft.mjs'
import BusinessChainDesignDrafts from './BusinessChainDesignDrafts.jsx'
import { CHAIN_CANVAS_OPERATIONS, CHAIN_CANVAS_RELATIONS } from '../../config/devBusinessChainExport.mjs'
import useBusinessChainDesignFullscreen from './useBusinessChainDesignFullscreen.mjs'
import BusinessChainDesignCanvas, { BusinessChainSystemOutline } from './BusinessChainDesignCanvas.jsx'
import { createBusinessChainViewport } from './BusinessChainDesignViewport.jsx'
import { CHAIN_DISPLAY_OPTIONS, CHAIN_LAYOUT_OPTIONS, CHAIN_DESIGN_OUTLINE_GROUPS, CHAIN_OUTLET_LEGEND, CHAIN_RECORD_END_LEGEND, CHAIN_TERMINAL_LEGEND, businessChainNodeOutline } from '../../config/devBusinessChainDesignView.mjs'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import BusinessChainNodeLibrary from './BusinessChainNodeLibrary.jsx'
import DiagramNodeIcon from '@/common/components/diagram/DiagramNodeIcon.jsx'
import { diagramDomainStyle } from '@/common/components/diagram/diagramSemantics.mjs'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import Modal from '@/common/components/modal/AppModal.jsx'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import BusinessChainDesignDetails from './BusinessChainDesignDetails.jsx'
import { ChainHandoffDetails } from './BusinessChainReadingDetails.jsx'
import { applyDevFlowExplorerEntry } from '../../pages/devFlowExplorerNavigation.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_PAGE_TITLE_BY_ROUTE, devFlowExplorerChainURL } from '../../config/devRoutes.mjs'
import './businessChainDesigner.css'

const initialFilters = (editing) => ({ view: editing ? 'steps' : 'all', search: '', domain: '', type: '', role: '', chain: '' })
const workspaceKey = (mode, draftId) => mode === 'edit' ? `draft-${draftId}` : mode

export default function BusinessChainDesigner({
  catalog, entry, onEntryApplied, initialRange, startBlank = false, startDesign = false, onWorkspaceModeChange,
  onOpenVerification, returnToSource, restoredPurpose, catalogView, onCatalogViewChange, catalogRestore,
  catalogActive = true, requestedNodeId, onCloseCatalogNode,
}) {
  const catalogReading = Boolean(catalogView)
  const nodeCatalog = catalogView === 'nodes'
  const legendId = useId()
  const { fullscreen, toggleFullscreen, workspaceRef, buttonRef } =
    useBusinessChainDesignFullscreen()
  const library = useMemo(
    () => buildBusinessChainDesignLibrary(catalog),
    [catalog]
  )
  const draftModel = useBusinessChainDraft(library)
  const { open: openDraft, openBlank, persisted, activeId, tabs } = draftModel
  const [mode, setMode] = useState(startBlank ? 'edit' : 'browse')
  const editingView = mode === 'edit'
  const [readingDraft, setReadingDraft] = useBusinessChainReadingDraft(library, initialRange, catalogReading ? 'plush-workbench:capability-map:reading' : undefined)
  const draft = editingView ? draftModel.draft : readingDraft
  const change = editingView ? draftModel.change : setReadingDraft
  const [connecting, setConnecting] = useState(null)
  const [selection, setSelection] = useState(() =>
    library.chainDefinitions.has(catalogRestore?.chainKey) ? { chainKey: catalogRestore.chainKey }
      : library.chainDefinitions.has(restoredPurpose?.chainKey) ? restoredPurpose : null
  )
  useEffect(() => {
    if (nodeCatalog && library.byId.has(requestedNodeId)) {
      setSelection({ nodeId: requestedNodeId, detailsOnly: true })
    }
  }, [library, nodeCatalog, requestedNodeId])
  const [notice, setNotice] = useState('')
  const [libraryVisible, setLibraryVisible] = useState(false)
  const resultTriggerId = useRef(null)
  const [filters, setFilters] = useState(() => initialFilters(startBlank))
  const [nodeScope, setNodeScope] = useState('current')
  const libraryList = useRef(null)
  const searchInput = useRef(null)
  const [history, setHistory] = useState([])
  const [camera] = useState(createBusinessChainViewport)
  const savedWorkspaces = useRef({})
  const [modeRestore, setModeRestore] = useState(() => catalogRestore?.camera ? { view: catalogRestore.camera } : null)
  const [overviewNeighbors, setOverviewNeighbors] = useState(null)
  const [overviewView, setOverviewView] = useState(() => catalogRestore?.overviewView === 'all' ? 'all' : 'main')
  const [overviewReturn, setOverviewReturn] = useState(null)
  const [legendOpen, setLegendOpen] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const legendTrigger = useRef(null)
  const legendPanel = useRef(null)
  const appliedEntry = useRef(null)
  const { mode: viewMode = 'mainline', highlightedRoles = [] } = draft.presentation || {}
  const selectedRoles = library.roles.filter(({ value }) => highlightedRoles.includes(value))
  const layout = draft.presentation?.layout || 'flow'
  const layers = draft.presentation?.layers || ['mainline']
  const setPresentation = editingView ? draftModel.changePresentation : (patch) => {
    setReadingDraft((previous) => ({ ...previous, presentation: { ...previous.presentation, ...patch } }))
  }
  const setViewMode = (mode) => {
    if (mode !== 'overview') setOverviewNeighbors(null)
    setPresentation({ mode })
  }
  const map = businessChainMapState(draft, library)
  const handoffView = businessChainHandoffView(catalog, library, map, viewMode, layers)
  const { related } = handoffView
  const legendRelations = viewMode === 'overview' ? ['known'] : ['known', 'exception', 'correction', 'unknown']
  const projected = useMemo(
    () => projectBusinessChainMap(draft, library, viewMode, {
      automaticLayout: !editingView,
      overviewView: catalogReading ? overviewView : undefined,
    }),
    [draft, library, viewMode, editingView, catalogReading, overviewView]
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
    overviewNeighbors,
    scrollTop: libraryList.current?.scrollTop || 0,
    resultTriggerId: resultTriggerId.current,
  }), [selection, filters, nodeScope, libraryVisible, overviewNeighbors])
  const restoreContext = useCallback((frame, editing) => {
    setSelection(frame?.selection ?? null)
    setFilters(frame?.filters ?? initialFilters(editing))
    setNodeScope(frame?.nodeScope ?? 'current')
    setLibraryVisible(frame?.libraryVisible ?? false)
    setOverviewNeighbors(frame?.overviewNeighbors ?? null)
    resultTriggerId.current = frame?.resultTriggerId ?? null
    setConnecting(null)
    setNotice('')
    requestAnimationFrame(() => {
      if (libraryList.current) libraryList.current.scrollTop = frame?.scrollTop ?? 0
    })
  }, [])
  useDevWorkbenchJourneySnapshot(catalogReading ? 'capability-map' : 'flow-explorer', () => ({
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
    const draftId = next === 'edit' && !startBlank ? openDraft(readingDraft) : activeId
    switchWorkspace(next, draftId)
  }, [mode, startBlank, openDraft, readingDraft, activeId, switchWorkspace])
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
    if (entry.openLibrary) {
      setSelection(null)
      setNodeScope('all')
      setLibraryVisible(true)
      setFilters(initialFilters(false))
    } else {
      setReadingDraft((previous) => applyDevFlowExplorerEntry(previous, library, entry))
      if (entry.nodeKey) {
        const target = library.byId.get(`node:${entry.nodeKey}`)
        setSelection({ nodeId: target.representedBy || target.id })
      }
    }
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
    setConnecting(null)
    setNotice('')
  }
  const navigateChain = (key, mode = key === 'all' ? 'overview' : viewMode === 'overview' ? 'mainline' : viewMode, opener = null, nodeKey = null) => {
    if (nodeKey) {
      const target = library.byId.get(`node:${nodeKey}`)
      navigateReading(applyDevFlowExplorerEntry(draft, library, { chainKey: key, nodeKey }), { nodeId: target.representedBy || target.id }, 'chain', opener)
      return
    }
    const next = arrangeAutomaticBusinessChainMap(showBusinessChainWhole(draft, library, key), library, mode, layout)
    const defaultLayer = key === 'all' ? 'mainline' : businessChainBaseLayer(library.chainDefinitions.get(key))
    const nextLayers = defaultLayer !== 'mainline' && layers.length && !layers.includes(defaultLayer) ? [...layers, defaultLayer] : layers
    navigateReading({ ...next, presentation: { ...draft.presentation, mode, highlightedRoles, layout, layers: nextLayers } }, null, 'chain', opener)
  }
  const returnReading = (preserveGranularity = false) => {
    const previous = history.at(-1)
    if (!previous) return
    const keepGranularity = preserveGranularity === true && previous.draft.presentation?.mode !== 'overview'
    change(keepGranularity ? { ...previous.draft, presentation: { ...previous.draft.presentation, mode: viewMode, highlightedRoles } } : previous.draft)
    setHistory((items) => items.slice(0, -1))
    restoreContext(previous, editingView)
    if (!previous.overviewReturn) setModeRestore(previous)
    setOverviewReturn(previous.overviewReturn ? { ...previous.overviewReturn, view: previous.view } : null)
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
    const next = arrangeBusinessChainMap(draft, library, viewMode, value)
    change({ ...next, presentation: { ...draft.presentation, mode: viewMode, highlightedRoles, layout: value, layers } })
    setOverviewNeighbors(null)
    resetInteraction()
    setNotice(value === 'lanes' ? '已按业务领域划分泳道。' : '已按阶段排布。')
  }
  const showLibrary = nodeCatalog || editingView || (libraryVisible && !selection?.detailsOnly)
  const showingOverview = map.chainKey === 'all' && map.scope === 'whole' && viewMode === 'overview'
  const overviewTools = catalogReading && showingOverview ? (
    <SlidingSegmented
      aria-label="业务地图关系"
      value={overviewView}
      options={[
          { value: 'main', label: '主业务流' },
          { value: 'all', label: `全部跨链关系 · ${library.overview.relations.length}` },
        ]}
      onChange={setOverviewView}
    />
  ) : null
  const openFromCatalog = (key, mode, opener, nodeKey) => {
    navigateChain(key, mode, opener, nodeKey)
    onCatalogViewChange('map')
  }
  const selectedCatalogNode = library.byId.get(selection?.nodeId || selection?.anchorId)
  const title = DEV_PAGE_TITLE_BY_ROUTE[DEV_FLOW_EXPLORER_ROUTE]
  const overviewShortcutLabel = '返回业务全流程地图'
  const readingTools = (search) => (
    <div className="erp-chain-design__file-actions">
      {returnToSource}
      {search}
      {!editingView && !catalogReading ? (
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
      {!nodeCatalog ? <BusinessChainDesignDrafts
        editingView={editingView}
        onNew={addDraftTab}
        onUndo={onUndo}
        onRedo={onRedo}
        exportDisabled={!scope.nodes.length}
        onNotice={setNotice}
        getGraph={() => {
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
        }}
      /> : null}
    </div>
  )
  const renderNodeCatalog = (search, resultsPanel) => (
    <WorkbenchSection flat title="标准节点与输入输出合同" tools={search} className="erp-dev-product-node-catalog">
      {resultsPanel}
      <AppDrawer
        title={selectedCatalogNode?.label || '标准节点'}
        open={catalogActive && Boolean(selectedCatalogNode)}
        width="min(660px, 100vw)"
        destroyOnHidden
        onClose={() => {
          setSelection(null)
          onCloseCatalogNode()
        }}
        afterOpenChange={(open) => {
          if (!open && resultTriggerId.current) document.getElementById(resultTriggerId.current)?.focus({ preventScroll: true })
        }}
      >
        {selectedCatalogNode ? (
          selection?.overview ? (
            <ChainHandoffDetails catalog={catalog} relation={selection.overview} originChainKey={selectedCatalogNode.chainKey} onNavigate={openFromCatalog} />
          ) : (
            <>
              <Button onClick={() => {
                const next = addBusinessChainMapNode(draft, library, selectedCatalogNode.id)
                navigateReading(focusBusinessChainMap(next, library, selectedCatalogNode.id), { nodeId: selectedCatalogNode.id })
                onCatalogViewChange('map')
              }}
              >
                在业务链中定位
              </Button>
              <BusinessChainDesignDetails
                key={selectedCatalogNode.id}
                catalog={catalog}
                library={library}
                node={selectedCatalogNode}
                draft={draft}
                onInspect={(nodeId) => setSelection({ nodeId, detailsOnly: true })}
                onRelation={(overview) => setSelection({ overview, anchorId: selectedCatalogNode.id })}
              />
            </>
          )
        ) : null}
      </AppDrawer>
    </WorkbenchSection>
  )
  const renderWorkspace = (search, resultsPanel) => (
    <WorkbenchSection
      flat
      className="erp-chain-design"
      aria-label={catalogReading ? '业务地图' : '流程探索'}
      title={catalogReading ? showingOverview ? 'ERP 业务全景' : undefined : undefined}
      tools={catalogReading ? readingTools(search) : undefined}
    >
      {!catalogReading ? <DevPageHeader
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
                  if (!showingOverview) navigateChain('all', 'overview', event.currentTarget)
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
        tools={readingTools(search)}
        context={editingView && tabs.length > 1 ? (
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
        ) : null}
      /> : null}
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
          returnAction={history.length > 0 ? <Button type="text" onClick={returnReading}>返回来处</Button> : null}
          resultTriggerId={resultTriggerId}
          overviewTools={overviewTools}
          onSelectOverviewChain={catalogReading ? (chainKey) => setSelection({ chainKey }) : undefined}
          renderOverviewChainAction={catalogReading ? (chainKey) => (
            <DevReadingLink
              to={devFlowExplorerChainURL(chainKey)}
              fromLabel="业务地图"
              captureSourceContext={() => ({ chainKey, overviewView, camera: camera.getView() })}
            >
              进入流程探索
            </DevReadingLink>
          ) : undefined}
          fullscreen={fullscreen}
          toggleFullscreen={toggleFullscreen}
          fullscreenButtonRef={buttonRef}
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
          cameraRestore={modeRestore}
          onNavigate={navigateReading}
          onNavigateChain={navigateChain}
          onOpenVerification={onOpenVerification}
          onReturn={() => history.at(-1)?.kind === 'focus' ? returnReading(true) : navigateChain(map.chainKey, viewMode)}
          layers={layers}
          layout={layout}
          setReadingOptions={setPresentation}
        />
        {resultsPanel}
      </div>
      {catalogReading && showingOverview ? (
        <details className="erp-dev-capability-handoff-table">
          <summary>跨链关系精确清单 · {library.overview.relations.length}</summary>
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="跨链关系精确清单">
              <thead><tr><th scope="col">来源链路</th><th scope="col">关系与条件</th><th scope="col">目标链路</th></tr></thead>
              <tbody>
                {library.overview.relations.map((relation) => (
                  <tr key={relation.key}>
                    <th scope="row">
                      <Button type="link" onClick={() => setSelection({ chainKey: relation.fromChainKey })}>{library.chainDefinitions.get(relation.fromChainKey).label}</Button>
                    </th>
                    <td>{relation.label}</td>
                    <td>
                      <Button type="link" onClick={() => setSelection({ chainKey: relation.toChainKey })}>{library.chainDefinitions.get(relation.toChainKey).label}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
      <footer className="erp-chain-design__footer">
        <span>{editingView ? '本地草稿 · ' : ''}{projected.wholeDetail || projected.salesAcceptance ? '已载入的原始流程' : '当前范围已载入'}：{scope.nodes.length} 个节点 · {scope.edges.length} 条关系</span>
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
          content={
            <div
              className="erp-chain-design__legend"
              aria-label="画布图例"
              role="dialog"
              ref={legendPanel}
              tabIndex={-1}
              onKeyDownCapture={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                event.stopPropagation()
                setLegendOpen(false)
                legendTrigger.current?.focus({ preventScroll: true })
              }}
            >
              <div>
                <strong>业务领域</strong>
                {Object.entries(CHAIN_DESIGN_DOMAINS).map(([key, label]) => (
                  <span
                    className="erp-chain-design__legend-item"
                    key={key}
                    data-domain={key}
                    style={diagramDomainStyle(key)}
                  >
                    <i
                      className="erp-chain-design__legend-swatch"
                      aria-hidden="true"
                    />
                    {label}
                  </span>
                ))}
              </div>
              <div>
                <strong>节点类型与轮廓</strong>
                <ul className="erp-chain-design__legend-outline-groups">
                  {CHAIN_DESIGN_OUTLINE_GROUPS.map(({ key, label }) => (
                    <li className="erp-chain-design__legend-outline-group" key={key}>
                      <span className="erp-chain-design__legend-node" data-node-outline={key} aria-hidden="true">
                        {key === 'shallow-cut' && <BusinessChainSystemOutline width={48} height={24} />}
                      </span>
                      <span className="erp-chain-design__legend-outline-name">{label}</span>
                      <span className="erp-chain-design__legend-outline-types">
                        {Object.entries(CHAIN_DESIGN_TYPES)
                          .filter(([type]) => businessChainNodeOutline(type) === key)
                          .map(([type, name]) => (
                            <span className="erp-chain-design__legend-item" key={type} data-type={type}>
                              <DiagramNodeIcon type={type} />
                              {name}
                            </span>
                          ))}
                      </span>
                    </li>
                  ))}
                </ul>
                <span className="erp-chain-design__legend-item">
                  <i className="erp-chain-design__legend-node" data-node-outline="capsule" aria-hidden="true" />
                  {CHAIN_TERMINAL_LEGEND}
                </span>
                <span className="erp-chain-design__legend-item">
                  <i className="erp-chain-design__legend-node" data-node-outline="double" data-terminal-record aria-hidden="true">◉</i>
                  {CHAIN_RECORD_END_LEGEND}
                </span>
                <span className="erp-chain-design__legend-item" data-exception-node>
                  <i className="erp-chain-design__legend-node" aria-hidden="true" />
                  异常分支节点
                </span>
              </div>
              <div>
                <strong>业务关系</strong>
                <span className="erp-chain-design__legend-item">
                  <span className="erp-chain-design__legend-outlet" aria-hidden="true">条件</span>
                  {CHAIN_OUTLET_LEGEND}
                </span>
                {legendRelations.map((kind) => (
                  <span className="erp-chain-design__legend-item" key={kind} data-legend-edge={kind}>
                    <svg
                      className="erp-chain-design__legend-line"
                      viewBox="0 0 64 24"
                      aria-hidden="true"
                      focusable="false"
                    >
                      {kind !== 'unknown' ? (
                        <defs>
                          <marker
                            id={`${legendId}-${kind}`}
                            viewBox="0 0 10 10"
                            refX="9"
                            refY="5"
                            markerWidth="7"
                            markerHeight="7"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 0 L 10 5 L 0 10 z" />
                          </marker>
                        </defs>
                      ) : null}
                      <path
                        className="erp-chain-design__edge"
                        d="M 3 12 H 55"
                        markerEnd={
                          kind === 'unknown' ? undefined : `url(#${legendId}-${kind})`
                        }
                      />
                    </svg>
                    {CHAIN_CANVAS_RELATIONS[kind]}
                  </span>
                ))}
              </div>
              {editingView && (
                <div>
                  <strong>拖线提示</strong>
                  <span>{CHAIN_CONNECTION_HINT}</span>
                </div>
              )}
              <div>
                <strong>画布操作</strong>
                <span>{CHAIN_CANVAS_OPERATIONS}</span>
              </div>
            </div>
          }
        >
          <Button ref={legendTrigger} type="text" aria-expanded={legendOpen} aria-label="图例与操作说明">图例与操作</Button>
        </Popover>
      </footer>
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
          if (nodeCatalog) openFromCatalog(key)
          else navigateChain(key)
          setLibraryVisible(false)
          setFilters((previous) => ({ ...previous, search: '' }))
        }}
        onInspect={(nodeId, element) => { resultTriggerId.current = element.id; setConnecting(null); setSelection({ nodeId, detailsOnly: true }) }}
        onToggle={() => {
          if (nodeCatalog) onCatalogViewChange('map')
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
        {nodeCatalog ? renderNodeCatalog : renderWorkspace}
      </BusinessChainNodeLibrary>
    </div>
  )
}
