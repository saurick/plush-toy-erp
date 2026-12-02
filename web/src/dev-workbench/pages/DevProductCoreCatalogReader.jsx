import React, { lazy, Suspense, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import BusinessChainDesigner from '../components/flow-state/BusinessChainDesigner.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'

const BusinessChainStepVerification = lazy(() => import('../components/flow-state/BusinessChainStepVerification.jsx'))

export default function DevProductCoreCatalogReader({ active, catalogView, onCatalogViewChange }) {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const requestedChain = params.get('chain')
  const range = DEV_FLOW_STATE_CATALOG.businessChains.some(({ key }) => key === requestedChain) ? requestedChain : 'all'
  const [verification, setVerification] = useState(null)
  const trigger = useRef(null)
  const openVerification = (chainKey, stepKey, element) => {
    const chain = DEV_FLOW_STATE_CATALOG.businessChains.find(({ key }) => key === chainKey)
    const step = chain?.steps.find(({ key }) => key === stepKey)
    if (!step) return
    trigger.current = element
    setVerification({ chain, step })
  }
  return (
    <>
      <BusinessChainDesigner
        catalog={DEV_FLOW_STATE_CATALOG}
        initialRange={range}
        catalogView={catalogView}
        catalogActive={active}
        requestedNodeId={params.get('node')}
        onCatalogViewChange={onCatalogViewChange}
        onCloseCatalogNode={() => {
          if (!params.has('node')) return
          const next = new URLSearchParams(params)
          next.delete('node')
          setParams(next, { replace: true, state: location.state })
        }}
        onOpenVerification={openVerification}
        catalogRestore={location.state?.flowRestoreFrame?.sourceContext}
      />
      <AppDrawer
        title="规则与验证"
        open={active && Boolean(verification)}
        width="min(760px, 100vw)"
        destroyOnHidden
        onClose={() => setVerification(null)}
        afterOpenChange={(open) => {
          if (!open && trigger.current?.isConnected) trigger.current.focus({ preventScroll: true })
        }}
      >
        {verification ? (
          <Suspense fallback={<p role="status">正在读取动作核验…</p>}>
            <BusinessChainStepVerification catalog={DEV_FLOW_STATE_CATALOG} chain={verification.chain} step={verification.step} />
          </Suspense>
        ) : null}
      </AppDrawer>
    </>
  )
}
