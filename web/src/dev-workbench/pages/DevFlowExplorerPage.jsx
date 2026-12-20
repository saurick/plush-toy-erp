import React, { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Button, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn, leaveFlowReading, returnToDevReadingSource } from '../components/DevReadingNavigation.jsx'
import {
  WorkbenchNotice,
  WorkbenchSection,
  useWorkbenchDrawerFocus,
} from '../components/WorkbenchPattern.jsx'
import BusinessScenarioMap from '../components/flow-state/BusinessScenarioMap.jsx'
import { buildBusinessComposition } from '../config/devBusinessComposition.mjs'
import { buildBusinessScenes, resolveBusinessScene } from '../config/devBusinessScenes.mjs'
import BusinessChainDesigner from '../components/flow-state/BusinessChainDesigner.jsx'
import BusinessMapViewSwitch from '../components/flow-state/BusinessMapViewSwitch.jsx'
import PurchaseChainReceiptReadback from '../components/flow-state/PurchaseChainReceiptReadback.jsx'
import ProductionMaterialReadback from '../components/flow-state/ProductionMaterialReadback.jsx'
import { productionReadbackLabel } from '../components/flow-state/productionMaterialReadback.mjs'
import DevFlowNodeDirectory from './DevFlowNodeDirectory.jsx'
import { buildBusinessChainDesignLibrary } from '../config/devBusinessChainDesign.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import {
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
  devFlowExplorerChainURL,
  devFlowModelURL,
} from '../config/devRoutes.mjs'
import {
  DEV_FLOW_EXPLORER_VERIFICATION_KEYS,
  resolveDevFlowExplorerEntry,
} from './devFlowExplorerNavigation.mjs'
import './flowExplorerWorkspace.css'

const BusinessChainStepVerification = lazy(() => import('../components/flow-state/BusinessChainStepVerification.jsx'))
const DevBusinessModeling = lazy(() => import('./DevBusinessModeling.jsx'))
const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)
const scenes = buildBusinessScenes(DEV_FLOW_STATE_CATALOG, library)
const composition = buildBusinessComposition(DEV_FLOW_STATE_CATALOG, library, scenes)

export default function DevFlowExplorerPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { state } = location
  const currentLocation = useRef(location)
  currentLocation.current = location
  const { entry, error: entryError, verification, nodeDirectory, scene, modeling } = useMemo(
    () => resolveDevFlowExplorerEntry(params, DEV_FLOW_STATE_CATALOG, library),
    [params]
  )
  const readbackLabel = productionReadbackLabel(verification?.action.key)
  const showScene = !entryError && (scene || (verification && state?.sceneReturn != null) ||
    (!params.size && !state?.flowGraph && !state?.flowRestoreFrame?.explorerPurpose))
  const sceneQuery = verification ? state?.sceneReturn : params.toString()
  const selection = showScene ? resolveBusinessScene(scenes, new URLSearchParams(sceneQuery)) : null
  const error = entryError || (showScene && !selection ? '这个场景或步骤已变化，请重新选择。' : '')
  const verificationFocus = useWorkbenchDrawerFocus()
  const source = state?.flowReturnFrames?.at(-1)
  const fromNodeRules = Boolean(verification && source?.pathname === DEV_FLOW_EXPLORER_ROUTE &&
    (source.sourceContext?.rulesFor || new URLSearchParams(source.search).has(DEV_FLOW_EXPLORER_VERIFICATION_KEYS.step)))
  const receiptOpener = useRef(null)
  const [receiptReadbackOpen, setReceiptReadbackOpen] = useState(false)
  const openPurchaseReadback = (event) => {
    receiptOpener.current = event.currentTarget
    setReceiptReadbackOpen(true)
  }
  const materialFocus = useWorkbenchDrawerFocus()
  const [materialReadbackOpen, setMaterialReadbackOpen] = useState(false)
  const openMaterialReadback = (event) => {
    materialFocus.remember(event.currentTarget)
    setMaterialReadbackOpen(true)
  }
  const options = { state }
  const clearEntry = () => setParams(
    !error && showScene ? sceneQuery : {},
    { replace: true, state: { ...state, sceneReturn: undefined, flowGraph: !error && !showScene, flowRestoreFrame: error ? undefined : state?.flowRestoreFrame } }
  )
  const consumeEntry = () => {
    if (currentLocation.current === location && location.pathname === DEV_FLOW_EXPLORER_ROUTE) {
      clearEntry()
    }
  }
  const changeDirectory = (patch, nodeTab) => {
    const next = new URLSearchParams(window.location.pathname === location.pathname ? window.location.search : params)
    if (next.get('library') !== 'all') return
    for (const [key, value] of Object.entries(patch)) {
      // While inspecting neighbors, page one is an explicit return position too.
      if (!value || (key === 'page' && value === 1 && !patch.node)) next.delete(key)
      else next.set(key, value)
    }
    // 页签属于当前阅读位置。换节点时从办理路径开始，返回时恢复原页签。
    setParams(next, { state: { ...state, nodeTab }, replace: Boolean(nodeTab), preventScrollReset: true })
  }
  const openVerification = (chainKey, stepKey, trigger, batch) => {
    verificationFocus.remember(trigger)
    const query = { chain: chainKey, [DEV_FLOW_EXPLORER_VERIFICATION_KEYS.step]: stepKey }
    if (batch) query[DEV_FLOW_EXPLORER_VERIFICATION_KEYS.batch] = batch
    setParams(query, {
      ...options, state: { ...state, sceneReturn: showScene ? sceneQuery : undefined },
    })
  }
  const selectVerificationAction = (key) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    next.set(DEV_FLOW_EXPLORER_VERIFICATION_KEYS.step, key)
    next.delete(DEV_FLOW_EXPLORER_VERIFICATION_KEYS.batch)
    return next
  }, options)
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
              action={<Button onClick={clearEntry}>选择业务场景</Button>}
            />
          </WorkbenchSection>
        ) : modeling ? (
          <Suspense fallback={<p role="status">正在读取组合与核验…</p>}>
            <DevBusinessModeling
              key={modeling.chain.key}
              title={title}
              chain={modeling.chain}
              scene={scenes.find(({ key }) => key === modeling.chain.key)}
              initialRef={modeling.ref}
              library={library}
              composition={composition}
              onSelectChain={(key) => navigate(devFlowModelURL(key), { state: leaveFlowReading(state), preventScrollReset: true })}
            />
          </Suspense>
        ) : selection ? (
          <BusinessScenarioMap
            title={title}
            chainOptionGroups={library.chainOptionGroups}
            composition={composition}
            selection={selection}
            onSelect={(query) => setParams(query, { ...options, preventScrollReset: true })}
            onOpenVerification={openVerification}
            onOpenMaterialReadback={openMaterialReadback}
          />
        ) : (
          <BusinessChainDesigner
            catalog={DEV_FLOW_STATE_CATALOG}
            library={library}
            initialRange={verification?.chain.key || 'all'}
            entry={entry}
            onEntryApplied={consumeEntry}
            onOpenVerification={openVerification}
            onOpenPurchaseReadback={openPurchaseReadback}
            returnToSource={<DevReadingReturn />}
            restoredPurpose={state?.flowRestoreFrame?.explorerPurpose}
            readingViewSwitch={<BusinessMapViewSwitch value={nodeDirectory ? 'nodes' : 'flow'} />}
            nodeDirectory={nodeDirectory ? (
              <DevFlowNodeDirectory
                composition={composition}
                catalog={DEV_FLOW_STATE_CATALOG}
                library={library}
                params={params}
                onChange={changeDirectory}
                onOpenPurchaseReadback={openPurchaseReadback}
                onOpenChain={(chainKey, _mode, _opener, nodeKey) => navigate(devFlowExplorerChainURL(chainKey, nodeKey), { state })}
              />
            ) : null}
          />
        )}
        <AppDrawer
          title="规则与验证"
          open={Boolean(verification)}
          extra={fromNodeRules || source?.pathname === DEV_CUSTOMER_CONFIG_ROUTE ? <DevReadingReturn /> : null}
          width="min(760px, 100vw)"
          destroyOnHidden
          onClose={() => {
            if (fromNodeRules) {
              returnToDevReadingSource(navigate, state)
              return
            }
            verificationFocus.close()
            clearEntry()
          }}
          afterOpenChange={verificationFocus.afterOpenChange}
        >
          {verification ? (
            <>
              <AppSelect
                label="本链动作"
                aria-label="本链动作"
                className="erp-chain-verification-action"
                allowClear={false /* 不可清空：核验需对应一个登记动作。 */}
                value={verification.action.key}
                options={verification.chain.steps.map(({ key, label }) => ({ value: key, label }))}
                onChange={selectVerificationAction}
              />
              {readbackLabel && (
                <Button aria-haspopup="dialog" onClick={openMaterialReadback}>{readbackLabel}</Button>
              )}
              <Suspense fallback={<p role="status">正在读取动作核验…</p>}>
                <BusinessChainStepVerification
                  catalog={DEV_FLOW_STATE_CATALOG}
                  chain={verification.chain}
                  step={verification.action}
                />
              </Suspense>
            </>
          ) : null}
        </AppDrawer>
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
