import React, { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Button, Typography } from 'antd'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import {
  WorkbenchNotice,
  WorkbenchSection,
  useWorkbenchDrawerFocus,
} from '../components/WorkbenchPattern.jsx'
import BusinessChainDesigner from '../components/flow-state/BusinessChainDesigner.jsx'
import BusinessMapViewSwitch from '../components/flow-state/BusinessMapViewSwitch.jsx'
import PurchaseChainReceiptReadback from '../components/flow-state/PurchaseChainReceiptReadback.jsx'
import DevFlowNodeDirectory from './DevFlowNodeDirectory.jsx'
import { buildBusinessChainDesignLibrary } from '../config/devBusinessChainDesign.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import {
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_PAGE_TITLE_BY_ROUTE,
  devFlowExplorerChainURL,
} from '../config/devRoutes.mjs'
import {
  DEV_FLOW_EXPLORER_VERIFICATION_KEYS,
  resolveDevFlowExplorerEntry,
} from './devFlowExplorerNavigation.mjs'

const BusinessChainStepVerification = lazy(() => import('../components/flow-state/BusinessChainStepVerification.jsx'))
const library = buildBusinessChainDesignLibrary(DEV_FLOW_STATE_CATALOG)

export default function DevFlowExplorerPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { state } = location
  const currentLocation = useRef(location)
  currentLocation.current = location
  const { entry, error, startBlank, startDesign, verification, nodeDirectory } = useMemo(
    () => resolveDevFlowExplorerEntry(params, DEV_FLOW_STATE_CATALOG, library),
    [params]
  )
  const verificationFocus = useWorkbenchDrawerFocus()
  const receiptOpener = useRef(null)
  const [receiptReadbackOpen, setReceiptReadbackOpen] = useState(false)
  const openPurchaseReadback = (event) => {
    receiptOpener.current = event.currentTarget
    setReceiptReadbackOpen(true)
  }
  const options = { replace: true, state }
  const clearEntry = () => setParams(startBlank ? { view: 'design' } : {}, options)
  const consumeEntry = () => {
    if (currentLocation.current === location && location.pathname === DEV_FLOW_EXPLORER_ROUTE) {
      clearEntry()
    }
  }
  const changeWorkspaceMode = (mode) => setParams(mode === 'edit' ? { view: 'design' } : {}, options)
  const changeDirectory = (patch) => {
    const next = new URLSearchParams(window.location.pathname === location.pathname ? window.location.search : params)
    if (next.get('library') !== 'all') return
    for (const [key, value] of Object.entries(patch)) {
      if (!value || (key === 'page' && value === 1)) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { state, preventScrollReset: true })
  }
  const openVerification = (chainKey, stepKey, trigger) => {
    verificationFocus.remember(trigger)
    setParams({ chain: chainKey, [DEV_FLOW_EXPLORER_VERIFICATION_KEYS.step]: stepKey }, options)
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
              action={<Button onClick={clearEntry}>继续上次探索</Button>}
            />
          </WorkbenchSection>
        ) : (
          <BusinessChainDesigner
            catalog={DEV_FLOW_STATE_CATALOG}
            library={library}
            initialRange={verification?.chain.key || 'all'}
            startBlank={startBlank}
            startDesign={startDesign}
            onWorkspaceModeChange={changeWorkspaceMode}
            entry={entry}
            onEntryApplied={consumeEntry}
            onOpenVerification={openVerification}
            onOpenPurchaseReadback={openPurchaseReadback}
            returnToSource={<DevReadingReturn />}
            restoredPurpose={state?.flowRestoreFrame?.explorerPurpose}
            readingViewSwitch={<BusinessMapViewSwitch value={nodeDirectory ? 'nodes' : 'flow'} />}
            onOverview={() => setParams({ chain: 'all' }, { state })}
            nodeDirectory={nodeDirectory ? (
              <DevFlowNodeDirectory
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
          extra={state?.flowReturnFrames?.at(-1)?.pathname === DEV_CUSTOMER_CONFIG_ROUTE ? <DevReadingReturn /> : null}
          width="min(760px, 100vw)"
          destroyOnHidden
          onClose={() => {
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
                allowClear={false /* 不可清空：核验需对应一个登记动作。 */}
                value={verification.action.key}
                options={verification.chain.steps.map(({ key, label }) => ({ value: key, label }))}
                onChange={selectVerificationAction}
              />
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
      </main>
    </div>
  )
}
