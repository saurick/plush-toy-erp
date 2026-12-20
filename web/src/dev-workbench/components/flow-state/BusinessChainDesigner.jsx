import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button, Flex, Popover, Typography } from 'antd'
import { useNavigate } from 'react-router-dom'
import { useDevReadingHistory } from '../useDevReadingHistory.js'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { preferredDiagramDirection } from '@/common/components/diagram/mermaidViewport.mjs'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import FlowCheckLink from './FlowCheckLink.jsx'
import DevPageHeader from '../DevPageHeader.jsx'
import {
  WorkbenchSection,
  WorkbenchToolbar,
} from '../WorkbenchPattern.jsx'
import {
  businessChainMapState,
  businessChainMapScope,
  projectBusinessChainMap,
  arrangeBusinessChainMap,
} from '../../config/devBusinessChainMap.mjs'
import {
  CHAIN_READING_LAYERS, DEFAULT_BUSINESS_CHAIN_LAYOUT, MIN_READABLE_BUSINESS_CHAIN_SCALE,
  businessChainBaseLayer, businessChainCanvasLayers, businessChainHandoffs, businessChainHandoffView, businessChainReadingFit,
} from '../../config/devBusinessChainReading.mjs'
import { useBusinessChainReading } from './useBusinessChainReading.mjs'
import BusinessChainDesignExport from './BusinessChainDesignExport.jsx'
import useBusinessChainDesignFullscreen from './useBusinessChainDesignFullscreen.mjs'
import BusinessChainDesignCanvas from './BusinessChainDesignCanvas.jsx'
import BusinessChainLegend from './BusinessChainLegend.jsx'
import { createBusinessChainViewport } from './BusinessChainDesignViewport.jsx'
import { CHAIN_DISPLAY_OPTIONS, CHAIN_LAYOUT_OPTIONS } from '../../config/devBusinessChainDesignView.mjs'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import BusinessChainNodeLibrary from './BusinessChainNodeLibrary.jsx'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import { BusinessChainActionContracts } from './BusinessChainReadingDetails.jsx'
import { applyDevFlowExplorerEntry } from '../../pages/devFlowExplorerNavigation.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_PAGE_TITLE_BY_ROUTE } from '../../config/devRoutes.mjs'
import './businessChainDesigner.css'

const initialFilters = () => ({ view: 'all', search: '', domain: '', type: '', role: '', chain: '' })

export default function BusinessChainDesigner({
  catalog, library, entry, onEntryApplied, initialRange,
  onOpenVerification, onOpenPurchaseReadback, returnToSource, restoredPurpose, readingViewSwitch, nodeDirectory,
}) {
  const navigate = useNavigate()
  const actionContracts = useRef(null)
  const legendId = useId()
  const { fullscreen, toggleFullscreen, workspaceRef, buttonRef } =
    useBusinessChainDesignFullscreen()
  const [draft, change] = useBusinessChainReading(library, initialRange)
  const [selection, setSelection] = useState(() =>
    library.byId.has(restoredPurpose?.nodeId) || library.chainDefinitions.has(restoredPurpose?.chainKey) ? restoredPurpose : null
  )
  const [notice, setNotice] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const exportTrigger = useRef(null)
  const [libraryVisible, setLibraryVisible] = useState(false)
  const resultTriggerId = useRef(null)
  const [filters, setFilters] = useState(initialFilters)
  const [nodeScope, setNodeScope] = useState('current')
  const libraryList = useRef(null)
  const searchInput = useRef(null)
  const [camera] = useState(createBusinessChainViewport)
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0, fullWidth: 0, fullHeight: 0 })
  const [showingFullRelations, setShowingFullRelations] = useState(false)
  const [modeRestore, setModeRestore] = useState(null)
  const [overviewNeighbors, setOverviewNeighbors] = useState(null)
  const [overviewView, setOverviewView] = useState('main')
  const [overviewReturn, setOverviewReturn] = useState(null)
  const [legendOpen, setLegendOpen] = useState(false)
  const [handoffsOpen, setHandoffsOpen] = useState(false)
  const legendTrigger = useRef(null)
  const handoffsTrigger = useRef(null)
  const legendPanel = useRef(null)
  const appliedEntry = useRef(null)
  const { mode: viewMode = 'mainline', highlightedRoles = [] } = draft.presentation || {}
  const map = businessChainMapState(draft, library)
  const readingSingleChain = map.scope === 'whole' && map.chainKey !== 'all' && viewMode !== 'overview'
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
    const { focus, scale, straightLanes } = businessChainReadingFit(complete, library, fitOptions)
    if (savedLayout) return { baseLayers, allLayers, focus, layout, direction }
    let visibleGraph = complete
    let visibleLayout = layout
    if (!straightLanes && (focus || scale < MIN_READABLE_BUSINESS_CHAIN_SCALE)) {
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
    map.chainKey, map.scope, map.scope === 'local' ? map.focusId : null,
    viewMode, viewMode === 'overview' ? overviewView : layers, layout, direction,
  ])
  const setPresentation = (patch) => {
    if (patch.layers) setShowingFullRelations(false)
    change((previous) => ({ ...previous, presentation: { ...previous.presentation, ...patch } }))
  }
  const setViewMode = (mode) => {
    if (mode !== 'overview') setOverviewNeighbors(null)
    setPresentation({ mode })
  }
  const handoffView = businessChainHandoffView(catalog, library, map, viewMode, layers)
  const { related } = handoffView
  const projected = useMemo(
    () => projectBusinessChainMap(draft.presentation?.layout ? draft : { ...draft, presentation: { ...draft.presentation, layout } }, library, viewMode, {
      automaticLayout: true,
      overviewView,
    }),
    [draft, library, viewMode, layout, overviewView]
  )
  const visibleOverviewNeighbors = overviewNeighbors && projected.nodes.some((node) => node.summary && node.chainKey === overviewNeighbors.chainKey)
    ? overviewNeighbors
    : null
  const scope = businessChainMapScope(draft, library)
  const resetInteraction = () => {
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
  const restoreContext = useCallback((frame) => {
    setSelection(frame?.selection ?? null)
    setFilters(frame?.filters ?? initialFilters())
    setNodeScope(frame?.nodeScope ?? 'current')
    setLibraryVisible(frame?.libraryVisible ?? false)
    setOverviewView(frame?.overviewView ?? 'main')
    setOverviewNeighbors(frame?.overviewNeighbors ?? null)
    setShowingFullRelations(frame?.showingFullRelations ?? false)
    resultTriggerId.current = frame?.resultTriggerId ?? null
    setNotice('')
    requestAnimationFrame(() => {
      if (libraryList.current) libraryList.current.scrollTop = frame?.scrollTop ?? 0
    })
  }, [])
  useEffect(() => {
    if (!entry) {
      appliedEntry.current = null
      return
    }
    if (appliedEntry.current === entry) return
    appliedEntry.current = entry
    setModeRestore(null)
    change((previous) => applyDevFlowExplorerEntry(previous, library, entry))
    const target = entry.nodeId || entry.nodeKey ? library.byId.get(entry.nodeId || `node:${entry.nodeKey}`) : null
    setSelection(target ? { nodeId: target.representedBy || target.id } : null)
    setOverviewNeighbors(null)
    setShowingFullRelations(false)
    onEntryApplied?.()
  }, [entry, library, onEntryApplied, change])
  const rememberMap = useDevReadingHistory(
    () => ({ ...captureContext(), draft, view: camera.getView() }),
    (frame) => {
      change(frame.draft)
      restoreContext(frame)
      if (frame.handoffFocus) {
        requestAnimationFrame(() => {
          const selector = `[data-handoff-focus="${CSS.escape(frame.handoffFocus)}"]`
          const button = workspaceRef.current?.querySelector(selector)
          const details = button?.closest('details')
          if (details) details.open = true
          button?.focus({ preventScroll: true })
          button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        })
      }
      if (frame.opener && (frame.draft.presentation?.mode === 'overview' || frame.opener.sectionKey)) {
        setOverviewReturn({ opener: frame.opener, view: frame.view, cameraScope: frame.cameraScope })
      } else setModeRestore(frame)
    }
  )
  const inspectSelection = (next) => {
    if (selection && (next?.anchorId || next?.overview)) rememberMap({ kind: 'selection', handoffFocus: next.handoffFocus })
    setSelection(next)
  }
  const navigateReading = (next, selected = null, kind = 'focus', opener = null) => {
    rememberMap({ opener, kind })
    change(next)
    setSelection(selected)
    setOverviewNeighbors(null)
    setShowingFullRelations(kind === 'relations')
    setNotice('')
  }
  const navigateChain = (key, mode, opener = null, nodeKey = null) => {
    if (nodeKey) {
      const target = library.byId.get(`node:${nodeKey}`)
      navigateReading(applyDevFlowExplorerEntry(draft, library, { chainKey: key, nodeKey }), { nodeId: target.representedBy || target.id }, 'chain', opener)
      return
    }
    navigateReading(applyDevFlowExplorerEntry(draft, library, { chainKey: key }, mode), null, 'chain', opener)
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
  const showLibrary = libraryVisible && !selection?.detailsOnly
  const showingOverview = map.chainKey === 'all' && map.scope === 'whole' && viewMode === 'overview'
  const contractChain = onOpenVerification && catalog.businessChains.find(({ key }) => key === map.chainKey)
  const overviewTools = showingOverview ? (
    <Flex className="erp-flow-explorer__graph-layers" role="group" aria-label="业务地图关系" wrap gap={4}>
      {[
        { value: 'main', label: '主业务流' },
        ...CHAIN_READING_LAYERS.flatMap(({ value, label, kinds }) => {
          const count = library.overview.relations.filter((edge) => kinds.includes(edge.kind)).length
          return count ? [{ value, label: `${value === 'mainline' ? '主线与结算' : label} · ${count}` }] : []
        }),
        { value: 'all', label: `全部跨链关系 · ${library.overview.relations.length}` },
      ].map(({ value, label }) => (
        <FilterChip
          key={value}
          selected={overviewView === value}
          onClick={() => {
            setOverviewNeighbors(null)
            setSelection(null)
            setOverviewView(value)
          }}
        >
          {label}
        </FilterChip>
      ))}
    </Flex>
  ) : null
  const title = DEV_PAGE_TITLE_BY_ROUTE[DEV_FLOW_EXPLORER_ROUTE]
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
        selectedRoles.length ? `高亮岗位：${selectedRoles.map(({ label }) => label).join('、')}` : '',
        layers.map((key) => CHAIN_READING_LAYERS.find((layer) => layer.value === key)?.label).join('、'),
      ].filter(Boolean).join(' · '),
    }
  }
  const renderDiagram = (resultsPanel) => (
    <>
      <SplitLayout
        className="erp-chain-design__workspace"
        resizable
        resizeRight
        role="region"
        aria-label="链路探索"
        active={showLibrary}
        data-library-visible={showLibrary}
        label="调整节点查找结果宽度"
        controls={`${legendId}-library`}
        storageKey="plush_dev_chain_nodes_width"
        initial={284}
        min={232}
        max={460}
        minOther={350}
        stackAt={600}
      >
        <DiagramViewer
          renderer={BusinessChainDesignCanvas}
          libraryVisible={showLibrary}
          setLayout={setLayout}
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
          selectedRoles={selectedRoles}
          selection={selection}
          setSelection={inspectSelection}
          notice={notice}
          setNotice={setNotice}
          camera={camera}
          cameraScope={cameraScope}
          cameraRestore={modeRestore}
          viewportSize={viewportSize}
          onViewportSizeChange={setViewportSize}
          onNavigate={navigateReading}
          onBack={selection?.nodeId && selection.anchorId ? () => navigate(-1) : undefined}
          onNavigateChain={navigateChain}
          onOpenVerification={onOpenVerification}
          onOpenPurchaseReadback={onOpenPurchaseReadback}
          layers={layers}
          layout={layout}
          direction={direction}
          readingSingleChain={readingSingleChain}
          layerSummary={layerSummary}
          onShowAllRelations={readingSingleChain ? () => navigateReading(draft, null, 'relations') : undefined}
          widthReadingHint={widthReadingHint}
          setReadingOptions={setPresentation}
        />
        {resultsPanel}
      </SplitLayout>
      {contractChain ? <BusinessChainActionContracts key={contractChain.key} catalog={catalog} chain={contractChain} detailsRef={actionContracts} hidden={fullscreen} onOpenVerification={onOpenVerification} /> : null}
      {showingOverview ? (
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
        {showingOverview ? (
          <span>图中 {projected.nodes.length} 条链路 · {projected.edges.length} 条连线 · 点连线看交接依据，点上下游看全部去向</span>
        ) : (
          <span>{projected.wholeDetail || projected.salesAcceptance ? '已载入的原始流程' : '当前范围已载入'}：{scope.nodes.length} 个节点 · {scope.edges.length} 条关系</span>
        )}
        {showingOverview ? (
          <Button ref={handoffsTrigger} type="text" onClick={() => setHandoffsOpen(true)}>
            跨链关系精确清单 · {library.overview.relations.length}
          </Button>
        ) : null}
        <Popover
          trigger="click"
          open={legendOpen}
          onOpenChange={setLegendOpen}
          destroyOnHidden
          placement="topRight"
          arrow={false}
          afterOpenChange={(visible) => {
            // Escape can return focus before the opening animation finishes.
            if (visible && legendTrigger.current?.getAttribute('aria-expanded') === 'true' &&
              !legendPanel.current?.contains(document.activeElement)) {
              legendPanel.current?.focus({ preventScroll: true })
            }
          }}
          getPopupContainer={(element) => element.closest('.erp-chain-design')}
          classNames={{ root: 'erp-chain-legend-popover' }}
          content={(
            <BusinessChainLegend
              open={legendOpen}
              workspaceRef={workspaceRef}
              panelRef={legendPanel}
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
        navigation={!fullscreen && readingViewSwitch}
        title={
          <Typography.Title level={1} aria-label={title}>
            {title}
          </Typography.Title>
          }
      >
        {returnToSource}
      </DevPageHeader>
      {!nodeDirectory && (
        <WorkbenchToolbar
          className="erp-flow-explorer__toolbar"
          role="group"
          aria-label="链路探索工具"
        >
          {scopeField}
          {search}
          <div className="erp-workbench-toolbar__actions erp-flow-explorer__graph-actions" role="group" aria-label="链路操作">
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
            {contractChain && !fullscreen && (
              <Button
                onClick={() => {
                  actionContracts.current.open = true
                  actionContracts.current.querySelector('summary')?.focus()
                }}
              >
                动作合同
              </Button>
            )}
            {map.chainKey !== 'all' && !selection?.nodeId && (
              <FlowCheckLink chainKey={map.chainKey} selection={selection} />
            )}
          </div>
          {overviewTools}
        </WorkbenchToolbar>
      )}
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
        searchRef={searchInput}
        searchDraft={modeRestore?.searchDraft}
        hidden={!showLibrary}
        library={library}
        selectedNodeId={selection?.nodeId}
        onOpenChain={(key) => {
          navigateChain(key)
          setLibraryVisible(false)
          setFilters((previous) => ({ ...previous, search: '' }))
        }}
        onInspect={(nodeId, element) => { resultTriggerId.current = element.id; setSelection({ nodeId, detailsOnly: true }) }}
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
