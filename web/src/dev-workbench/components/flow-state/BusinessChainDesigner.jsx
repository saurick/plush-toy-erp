import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Flex, Typography } from 'antd'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { useDevReadingHistory } from '../useDevReadingHistory.js'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import SearchInput from '@/common/components/SearchInput.jsx'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import DevPageHeader from '../DevPageHeader.jsx'
import { WorkbenchSection, useWorkbenchPanelFocus } from '../WorkbenchPattern.jsx'
import { BusinessMapToolbar } from './BusinessMapViewSwitch.jsx'
import FormulaRefBadge from '../FormulaRefBadge.jsx'
import { topologyPair } from '../../config/devModelFormulas.mjs'
import {
  businessChainMapState,
  businessChainMapScope,
  projectBusinessChainMap,
  arrangeBusinessChainMap,
} from '../../config/devBusinessChainMap.mjs'
import {
  CHAIN_READING_LAYERS, DEFAULT_BUSINESS_CHAIN_LAYOUT, MIN_READABLE_BUSINESS_CHAIN_SCALE,
  projectChainRoutes, businessChainHandoffView, businessChainReadingFit, businessChainReadingDirection, CHAIN_RELATION_LAYERS, revealChainLayer,
} from '../../config/devBusinessChainReading.mjs'
import { scenes } from '../../config/devModelIndex.mjs'
import { singleChainDrawing } from '../../config/devBusinessChainNotation.mjs'
import { useBusinessChainReading } from './useBusinessChainReading.mjs'
import { CHAIN_CANVAS_OPERATIONS } from '../../config/devBusinessChainExport.mjs'
import BusinessChainDesignExport from './BusinessChainDesignExport.jsx'
import useBusinessChainDesignFullscreen from './useBusinessChainDesignFullscreen.mjs'
import BusinessChainDesignCanvas from './BusinessChainDesignCanvas.jsx'
import { createBusinessChainViewport } from './BusinessChainDesignViewport.jsx'
import { CHAIN_DISPLAY_OPTIONS, CHAIN_LAYOUT_OPTIONS } from '../../config/devBusinessChainDesignView.mjs'
import BusinessChainDesignPicker from './BusinessChainDesignPicker.jsx'
import BusinessChainNodeLibrary from './BusinessChainNodeLibrary.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { BusinessChainActions } from './BusinessChainReadingDetails.jsx'
import { applyDevFlowExplorerEntry } from '../../pages/devFlowExplorerNavigation.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_PAGE_TITLE_BY_ROUTE } from '../../config/devRoutes.mjs'
import './businessChainDesigner.css'

const allLayers = CHAIN_READING_LAYERS.map(({ value }) => value)
const initialFilters = () => ({ view: 'all', search: '', domain: '', type: '', role: '', chain: '' })

export default function BusinessChainDesigner({
  catalog, library, composition, entry, onEntryApplied, initialRange, startTopology,
  returnToSource, renderReadingViewSwitch, nodeDirectory,
}) {
  const navigate = useNavigate()
  const [actionChain, setActionChain] = useState(null)
  const [actionKey, setActionKey] = useState(null)
  const [actionSearch, setActionSearch] = useState('')
  const actionTrigger = useRef(null)
  const libraryId = useId()
  const { fullscreen, toggleFullscreen, workspaceRef, buttonRef } =
    useBusinessChainDesignFullscreen()
  const [draft, change] = useBusinessChainReading(library, initialRange)
  const [selection, setSelection] = useState(null)
  const [notice, setNotice] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const exportFocus = useWorkbenchPanelFocus()
  const [libraryVisible, setLibraryVisible] = useState(false)
  const resultTriggerId = useRef(null)
  const [filters, setFilters] = useState(initialFilters)
  const libraryList = useRef(null)
  const searchInput = useRef(null)
  const [camera] = useState(createBusinessChainViewport)
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0, fullWidth: 0, fullHeight: 0 })
  const [modeRestore, setModeRestore] = useState(null)
  const [overviewNeighbors, setOverviewNeighbors] = useState(null)
  const [overviewView, setOverviewView] = useState('main')
  const [overviewReturn, setOverviewReturn] = useState(null)
  const [handoffsOpen, setHandoffsOpen] = useState(false)
  const [handoffKey, setHandoffKey] = useState(null)
  const handoff = handoffsOpen && library.overview.relations.find(({ key }) => key === handoffKey)
  const handoffsTrigger = useRef(null)
  const appliedEntry = useRef(null)
  const { mode: viewMode = 'mainline' } = draft.presentation || {}
  const map = businessChainMapState(draft, library)
  const readingSingleChain = map.scope === 'whole' && map.chainKey !== 'all' && viewMode !== 'overview'
  const relationLayer = readingSingleChain
    ? draft.presentation?.relationLayer ?? (viewMode === 'all' ? 'all' : 'mainline')
    : null
  const savedLayout = draft.presentation?.layout
  const savedDirection = draft.presentation?.direction
  const singleChainReading = useMemo(() => {
    if (!readingSingleChain) return null
    const layout = savedLayout ?? DEFAULT_BUSINESS_CHAIN_LAYOUT
    const direction = savedDirection ?? (layout === 'flow' ? 'TB' : 'LR')
    // 以完整结构比较布局和方向，切换图层只改变展示范围。
    const project = (layout) => singleChainDrawing(
      { ...draft, presentation: { ...draft.presentation, layout } }, library, 'all', 'all'
    )
    const complete = project(layout)
    if (!viewportSize.fullWidth || !viewportSize.fullHeight) return { layout, direction, complete }
    const fitOptions = {
      allLayers,
      layout,
      direction,
      viewportSize: { width: viewportSize.fullWidth, height: viewportSize.fullHeight },
    }
    // 手选布局只固定分组方式。用户没有切换横纵方向时仍按可用空间比较两种取景。
    if (savedLayout && savedDirection) return { layout, direction, complete }
    const { scale, straightLanes } = businessChainReadingFit(complete, library, fitOptions)
    let visibleGraph = complete
    let visibleLayout = layout
    if (!savedLayout && !straightLanes && scale < MIN_READABLE_BUSINESS_CHAIN_SCALE) {
      const staged = project('flow')
      if (businessChainReadingFit(staged, library, { ...fitOptions, layout: 'flow' }).scale >= MIN_READABLE_BUSINESS_CHAIN_SCALE) {
        visibleGraph = staged
        visibleLayout = 'flow'
      }
    }
    return {
      layout: visibleLayout,
      complete: visibleGraph,
      direction: savedDirection ?? businessChainReadingDirection(visibleGraph, library, { ...fitOptions, layout: visibleLayout }),
    }
  }, [readingSingleChain, draft, library, savedLayout, savedDirection, viewportSize.fullWidth, viewportSize.fullHeight])
  const layout = singleChainReading?.layout ?? savedLayout ?? DEFAULT_BUSINESS_CHAIN_LAYOUT
  const direction = singleChainReading?.direction ?? savedDirection ?? 'LR'
  const widthReadingHint = readingSingleChain && layout === 'flow' && direction === 'TB'
  const layerSummary = CHAIN_RELATION_LAYERS.find(({ value }) => value === relationLayer)?.label
  const cameraScope = JSON.stringify([
    map.chainKey, map.scope, map.scope === 'local' ? map.focusId : null,
    viewMode, viewMode === 'overview' ? overviewView : relationLayer, layout, direction,
  ])
  const setPresentation = (patch) => {
    change((previous) => ({ ...previous, presentation: { ...previous.presentation, ...patch } }))
  }
  const setViewMode = (mode) => {
    if (mode !== 'overview') setOverviewNeighbors(null)
    // 明细默认的全部关系也要随本链保留，经过概览再查看步骤时仍能核对异常。
    // 初次进入步骤的默认主线不写成手选图层，以免切到明细后仍隐藏单据。
    setPresentation(readingSingleChain && viewMode === 'all' ? { mode, relationLayer } : { mode })
  }
  const handoffView = businessChainHandoffView(catalog, library, map, viewMode, allLayers)
  const { related } = handoffView
  const projected = useMemo(() => {
    const current = { ...draft, presentation: { ...draft.presentation, layout } }
    if (!singleChainReading) return projectBusinessChainMap(current, library, viewMode, { automaticLayout: true, overviewView })
    const drawing = viewMode === 'all' && relationLayer === 'all'
      ? singleChainReading.complete
      : singleChainDrawing(current, library, viewMode, relationLayer)
    return projectChainRoutes(drawing, library, scenes.find((scene) => scene.key === map.chainKey))
  }, [draft, library, viewMode, layout, overviewView, singleChainReading, relationLayer, map.chainKey])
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
    actionChain,
    actionKey,
    actionSearch,
    actionScroll: actionChain ? window.scrollY : 0,
    libraryVisible,
    overviewView,
    overviewNeighbors,
    cameraScope,
    scrollTop: libraryList.current?.scrollTop || 0,
    resultTriggerId: resultTriggerId.current,
  }), [selection, filters, actionChain, actionKey, actionSearch, libraryVisible, overviewView, overviewNeighbors, cameraScope])
  const restoreContext = useCallback((frame) => {
    setSelection(frame?.selection ?? null)
    setFilters(frame?.filters ?? initialFilters())
    setActionChain(frame?.actionChain ?? null)
    setActionKey(frame?.actionKey ?? null)
    setActionSearch(frame?.actionSearch ?? '')
    setLibraryVisible(frame?.libraryVisible ?? false)
    setOverviewView(frame?.overviewView ?? 'main')
    setOverviewNeighbors(frame?.overviewNeighbors ?? null)
    resultTriggerId.current = frame?.resultTriggerId ?? null
    setNotice('')
    requestAnimationFrame(() => {
      if (libraryList.current) libraryList.current.scrollTop = frame?.scrollTop ?? 0
    })
  }, [])
  useLayoutEffect(() => {
    if (!modeRestore?.actionChain) return undefined
    // 定位后可能进入全屏。等画布退出全屏并释放滚动锁，再恢复动作行。
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: modeRestore.actionScroll, behavior: 'instant' })
      workspaceRef.current?.querySelector('.erp-chain-actions tr[aria-selected="true"]')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [modeRestore, workspaceRef])
  useEffect(() => {
    if (!entry) {
      appliedEntry.current = null
      return
    }
    if (appliedEntry.current === entry) return
    appliedEntry.current = entry
    setModeRestore(null)
    change((previous) => applyDevFlowExplorerEntry(previous, library, entry, startTopology ? 'mainline' : undefined))
    const target = entry.nodeId || entry.nodeKey ? library.byId.get(entry.nodeId || `node:${entry.nodeKey}`) : null
    setSelection(target ? { nodeId: target.representedBy || target.splitInto?.[0] || target.id } : null)
    setOverviewNeighbors(null)
    onEntryApplied?.()
  }, [entry, library, onEntryApplied, change, startTopology])
  const rememberMap = useDevReadingHistory(
    () => ({ ...captureContext(), draft, view: camera.getView() }),
    (frame) => {
      if (frame.actionChain && fullscreen) toggleFullscreen()
      change(frame.draft)
      restoreContext(frame)
      if (frame.opener && (frame.draft.presentation?.mode === 'overview' || frame.opener.sectionKey)) {
        setOverviewReturn({ opener: frame.opener, view: frame.view, cameraScope: frame.cameraScope })
      } else setModeRestore(frame)
    }
  )
  const inspectSelection = (next) => {
    if (readingSingleChain && next?.nodeId) {
      const node = library.byId.get(next.nodeId)
      const target = library.byId.get(node.representedBy || node.splitInto?.[0] || node.id)
      const id = projected.visibleId?.get(target.id) ?? target.id
      if (target.chainKey === map.chainKey && !projected.nodes.some((item) => item.id === id)) {
        const required = revealChainLayer(relationLayer, target, library)
        setPresentation({ mode: required === 'all' ? 'all' : viewMode, relationLayer: required })
      }
      if (target !== node) next = { ...next, canvasNodeId: target.id }
    }
    if (selection && (next?.anchorId || next?.overview)) rememberMap({ kind: 'selection' })
    setSelection(next)
  }
  const navigateReading = (next, selected = null, kind = 'focus', opener = null) => {
    rememberMap({ opener, kind })
    setActionChain(null)
    if (next.map?.chainKey !== map.chainKey) {
      setActionKey(null)
      setActionSearch('')
      setFilters(initialFilters())
      setLibraryVisible(false)
    }
    change(next)
    setSelection(selected)
    setOverviewNeighbors(null)
    setNotice('')
  }
  const navigateChain = (key, mode, opener = null, nodeKey = null) => {
    if (nodeKey) {
      const target = library.byId.get(`node:${nodeKey}`)
      navigateReading(applyDevFlowExplorerEntry(draft, library, { chainKey: key, nodeKey }), { nodeId: target.representedBy || target.splitInto?.[0] || target.id }, 'chain', opener)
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
    change({ ...next, presentation: { ...draft.presentation, mode: viewMode, layout: value } })
    setOverviewNeighbors(null)
    resetInteraction()
    setNotice(value === 'lanes' ? '已按业务领域划分泳道。' : '已按阶段排布。')
  }
  const showLibrary = libraryVisible && (!selection || selection.highlightOnly)
  const showingOverview = map.chainKey === 'all' && map.scope === 'whole' && viewMode === 'overview'
  const contractChain = catalog.businessChains.find(({ key }) => key === map.chainKey)
  const showActions = Boolean(contractChain && actionChain === map.chainKey && !fullscreen)
  const openActions = () => {
    const node = library.byId.get(selection?.nodeId)
    const step = contractChain.steps.find((entry) => entry.key === selection?.actionKey) ||
      contractChain.steps.find((entry) => node?.steps?.some(({ key }) => key === entry.key))
    if (step) {
      setActionKey(step.key)
      setActionSearch('')
    }
    setActionChain(contractChain.key)
  }
  const returnToMap = () => {
    setActionChain(null)
    requestAnimationFrame(() => actionTrigger.current?.focus())
  }
  const handleActionKeyDown = (event) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    returnToMap()
  }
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
        layerSummary,
      ].filter(Boolean).join(' · '),
    }
  }
  const renderDiagram = (resultsPanel) => (
    <>
      <SplitLayout
        className="erp-chain-design__workspace"
        data-workbench-area="content"
        hidden={showActions}
        resizable
        resizeRight
        role="region"
        aria-label="链路探索"
        active={showLibrary}
        data-library-visible={showLibrary}
        label="调整节点查找结果宽度"
        controls={libraryId}
        storageKey="plush_dev_chain_nodes_width"
        initial={284}
        min={232}
        max={460}
        minOther={350}
        stackAt={600}
      >
        <DiagramViewer
          renderer={BusinessChainDesignCanvas}
          diagramKind="editor"
          notation={CHAIN_DISPLAY_OPTIONS[viewMode].notation}
          libraryVisible={showLibrary}
          setLayout={setLayout}
          resultTriggerId={resultTriggerId}
          fullscreen={fullscreen}
          toggleFullscreen={toggleFullscreen}
          fullscreenButtonRef={buttonRef}
          actionReview={contractChain && !fullscreen && (
            <ToolbarButton ref={actionTrigger} onClick={openActions}>动作核对</ToolbarButton>
          )}
          exportAction={{
            label: '导出当前范围',
            opensDialog: true,
            disabled: !scope.nodes.length,
            onClick: (event) => {
              exportFocus.remember(event.currentTarget)
              setExportOpen(true)
            },
          }}
          map={map}
          composition={composition}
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
          layers={allLayers}
          layout={layout}
          direction={direction}
          readingSingleChain={readingSingleChain}
          relationLayer={relationLayer}
          widthReadingHint={widthReadingHint}
          setReadingOptions={setPresentation}
        />
        {resultsPanel}
      </SplitLayout>
      {contractChain && (
        <div
          hidden={!showActions}
          className="erp-chain-actions-host"
          data-workbench-area="content"
          onKeyDown={handleActionKeyDown}
        >
          {actionChain === map.chainKey && (
            <BusinessChainActions
              key={contractChain.key}
              catalog={catalog}
              chain={contractChain}
              selected={actionKey}
              setSelected={setActionKey}
              search={actionSearch}
            />
          )}
        </div>
      )}
      {showingOverview ? (
        <AppPanel
          title="跨链关系精确清单"
          open={handoffsOpen}
          width="min(880px, 100vw)"
          destroyOnHidden
          onClose={() => setHandoffsOpen(false)}
          afterOpenChange={(open) => { if (!open) handoffsTrigger.current?.focus({ preventScroll: true }) }}
        >
          {handoff && (
            <section aria-live="polite">
              {[handoff.fromChainKey, handoff.toChainKey].map((key) => library.chainDefinitions.get(key)).map((c) => (
                <p key={c.key}><strong>{c.label}</strong> · {c.summary}</p>
              ))}
            </section>
          )}
          <div className="erp-dev-tool-table-wrap">
            <AppReadTable className="erp-dev-tool-table" aria-label="跨链关系精确清单">
              <thead><tr><th scope="col">来源链路</th><th scope="col">关系与条件</th><th scope="col">目标链路</th></tr></thead>
              <tbody>
                {library.overview.relations.map((relation) => (
                  <tr
                    key={relation.key}
                    aria-selected={handoff === relation}
                    {...recordRowAction(() => setHandoffKey(relation.key), { popup: false, title: '选择链路关系' })}
                  >
                    <th scope="row">{library.chainDefinitions.get(relation.fromChainKey).label}</th>
                    <td>{relation.label}</td>
                    <td>{library.chainDefinitions.get(relation.toChainKey).label}</td>
                  </tr>
                ))}
              </tbody>
            </AppReadTable>
          </div>
        </AppPanel>
  ) : null}
      <footer hidden={showActions} className="erp-chain-design__footer">
        {selection?.highlightOnly ? (
          <>
            <strong>{library.byId.get(selection.nodeId).label}</strong>
            <ToolbarButton onClick={() => setSelection({ nodeId: selection.nodeId, shared: selection.shared })}>
              查看节点资料
            </ToolbarButton>
          </>
        ) : showingOverview ? (
          <span>图中 {projected.nodes.length} 条链路 · {projected.edges.length} 条连线 · 点连线看交接依据，点上下游看全部去向</span>
        ) : (
          <span>{CHAIN_CANVAS_OPERATIONS} · 点节点追线，点连线查条件</span>
        )}
        {showingOverview ? (
          <ToolbarButton ref={handoffsTrigger} onClick={() => { setHandoffKey(null); setHandoffsOpen(true) }}>
            跨链关系精确清单 · {library.overview.relations.length}
          </ToolbarButton>
        ) : null}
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
        navigation={!fullscreen && renderReadingViewSwitch?.(map.chainKey)}
        title={
          <Typography.Title level={1} aria-label={title}>
            {title}
          </Typography.Title>
          }
      >
        {returnToSource}
      </DevPageHeader>
      {!nodeDirectory && (
        <BusinessMapToolbar
          surface
          className="erp-flow-explorer__toolbar"
          role="group"
          aria-label="链路探索工具"
          tools={contractChain && !showActions && (
            <FormulaRefBadge
              modelTopic="handoff"
              label="衔接公式"
              extraTopics={['split']}
              context={{
                chain: contractChain.label,
                pair: topologyPair(composition, contractChain, selection, map.scope === 'local' ? map.focusId : null),
              }}
            />
          )}
        >
          {scopeField}
          {showActions ? (
            <div className="erp-chain-design__search-tools" onKeyDown={handleActionKeyDown}>
              <ToolbarButton icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={returnToMap}>返回流程图</ToolbarButton>
              <SearchInput key={contractChain.key} aria-label="搜索本链动作" placeholder="动作、岗位、条件或结果" value={actionSearch} onSearch={setActionSearch} allowClear autoFocus />
            </div>
          ) : search}
          {overviewTools}
        </BusinessMapToolbar>
      )}
      {nodeDirectory || renderDiagram(resultsPanel)}
      {nodeDirectory ? null : (
        <BusinessChainDesignExport
          open={exportOpen}
          onClose={() => {
            exportFocus.close()
            setExportOpen(false)
          }}
          afterOpenChange={exportFocus.afterOpenChange}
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
      data-choice-popup-container=""
      data-fullscreen={fullscreen ? 'true' : undefined}
      role={fullscreen ? 'dialog' : undefined}
      aria-modal={fullscreen ? 'true' : undefined}
      aria-label={fullscreen ? '流程探索全屏' : undefined}
    >
      <BusinessChainNodeLibrary
        id={libraryId}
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
        onInspect={(nodeId, element) => { resultTriggerId.current = element.id; inspectSelection({ nodeId, detailsOnly: true }) }}
        onToggle={() => {
          setLibraryVisible(false)
          searchInput.current?.focus({ preventScroll: true })
        }}
        filters={filters}
        setFilters={setFilters}
        chainKey={map.chainKey}
        listRef={libraryList}
        onShowResults={() => { setLibraryVisible(true); setSelection(null) }}
      >
        {renderWorkspace}
      </BusinessChainNodeLibrary>
    </div>
  )
}
