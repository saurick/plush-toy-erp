import React, { useMemo, useRef, useState } from 'react'
import { Button, Typography } from 'antd'
import { useLocation, useSearchParams } from 'react-router-dom'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import {
  WorkbenchNotice,
  WorkbenchSection,
  useWorkbenchPanelFocus,
} from '../components/WorkbenchPattern.jsx'
import BusinessScenarioMap from '../components/flow-state/BusinessScenarioMap.jsx'
import { buildBusinessComposition } from '../config/devBusinessComposition.mjs'
import { buildBusinessScenes, resolveBusinessScene } from '../config/devBusinessScenes.mjs'
import BusinessChainDesigner from '../components/flow-state/BusinessChainDesigner.jsx'
import BusinessMapViewSwitch from '../components/flow-state/BusinessMapViewSwitch.jsx'
import PurchaseChainReceiptReadback from '../components/flow-state/PurchaseChainReceiptReadback.jsx'
import ProductionMaterialReadback from '../components/flow-state/ProductionMaterialReadback.jsx'
import DevFlowNodeDirectory from './DevFlowNodeDirectory.jsx'
import { buildBusinessChainDesignLibrary } from '../config/devBusinessChainDesign.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import {
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
} from '../config/devRoutes.mjs'
import { resolveDevFlowExplorerEntry } from './devFlowExplorerNavigation.mjs'
import './flowExplorerWorkspace.css'

const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
const scenes = buildBusinessScenes(DEV_FLOW_STATE_CATALOG, library)
const composition = buildBusinessComposition(DEV_FLOW_STATE_CATALOG, library, scenes)

export default function DevFlowExplorerPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const { state } = location
  const currentLocation = useRef(location)
  currentLocation.current = location
  const { entry, error: entryError, nodeDirectory, scene } = useMemo(
    () => resolveDevFlowExplorerEntry(params, DEV_FLOW_STATE_CATALOG, library),
    [params]
  )
  const directoryNode = nodeDirectory ? library.byId.get(params.get('node')) : null
  const showScene = !entryError && (scene ||
    (!params.size && !state?.flowGraph))
  const selection = showScene ? resolveBusinessScene(scenes, params) : null
  const error = entryError || (showScene && !selection ? '这个场景或步骤已变化，请重新选择。' : '')
  const invalidDirectory = error && params.get('library') === 'all'
  const receiptOpener = useRef(null)
  const [receiptReadbackOpen, setReceiptReadbackOpen] = useState(false)
  const openPurchaseReadback = (event) => {
    receiptOpener.current = event.currentTarget
    setReceiptReadbackOpen(true)
  }
  const materialFocus = useWorkbenchPanelFocus()
  const [materialReadbackOpen, setMaterialReadbackOpen] = useState(false)
  const openMaterialReadback = (event) => {
    materialFocus.remember(event.currentTarget)
    setMaterialReadbackOpen(true)
  }
  const options = { state }
  const clearEntry = () => setParams(
    invalidDirectory ? { library: 'all' } : {},
    { replace: true, state: { ...state, flowGraph: !error && !showScene, flowRestoreFrame: error ? undefined : state?.flowRestoreFrame } }
  )
  const consumeEntry = () => {
    if (currentLocation.current === location && location.pathname === DEV_FLOW_EXPLORER_ROUTE) {
      clearEntry()
    }
  }
  const changeDirectory = (patch) => {
    const next = new URLSearchParams(window.location.pathname === location.pathname ? window.location.search : params)
    if (next.get('library') !== 'all') return
    for (const [key, value] of Object.entries(patch)) {
      if (!value || (key === 'page' && value === 1 && !patch.node)) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { state, preventScrollReset: true })
  }
  const title = DEV_PAGE_TITLE_BY_ROUTE[DEV_FLOW_EXPLORER_ROUTE]
  return (
    <div className="erp-dev-workspace-page erp-dev-flow-explorer-page">
      <DevPageNav />
      <main>
        {error ? (
          <WorkbenchSection>
            <DevPageHeader
              title={<Typography.Title level={1}>{title}</Typography.Title>}
              navigation={<DevReadingReturn />}
            />
            <WorkbenchNotice
              tone="error"
              title={error}
              action={<Button onClick={clearEntry}>{invalidDirectory ? '返回标准节点库' : '选择业务场景'}</Button>}
            />
          </WorkbenchSection>
        ) : selection ? (
          <BusinessScenarioMap
            title={title}
            chainOptionGroups={library.chainOptionGroups}
            composition={composition}
            selection={selection}
            onSelect={(query, { replace = false } = {}) => setParams(query, { ...options, replace, preventScrollReset: true })}
            onOpenMaterialReadback={openMaterialReadback}
          />
        ) : (
          <BusinessChainDesigner
            composition={composition}
            catalog={DEV_FLOW_STATE_CATALOG}
            library={library}
            entry={entry}
            onEntryApplied={consumeEntry}
            onOpenPurchaseReadback={openPurchaseReadback}
            returnToSource={<DevReadingReturn />}
            renderReadingViewSwitch={(chainKey) => (
              <BusinessMapViewSwitch
                value={nodeDirectory ? 'nodes' : 'flow'}
                chain={nodeDirectory ? directoryNode?.chainKey || params.get('chain') : chainKey}
              />
            )}
            nodeDirectory={nodeDirectory ? (
              <DevFlowNodeDirectory
                composition={composition}
                catalog={DEV_FLOW_STATE_CATALOG}
                library={library}
                params={params}
                onChange={changeDirectory}
              />
            ) : null}
          />
        )}
        <PurchaseChainReceiptReadback
          open={receiptReadbackOpen}
          onClose={() => setReceiptReadbackOpen(false)}
          onAfterOpenChange={(open) => {
            if (!open && receiptOpener.current?.isConnected) receiptOpener.current.focus({ preventScroll: true })
          }}
        />
        <ProductionMaterialReadback
          open={materialReadbackOpen}
          onClose={() => {
            materialFocus.close()
            setMaterialReadbackOpen(false)
          }}
          onAfterOpenChange={materialFocus.afterOpenChange}
        />
      </main>
    </div>
  )
}
