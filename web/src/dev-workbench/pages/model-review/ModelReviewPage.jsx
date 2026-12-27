import React, { useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import DevPageNav, { useDevWorkspaceNavigation } from '../../components/DevPageNav.jsx'
import DevPageHeader, { DevPageRefresh } from '../../components/DevPageHeader.jsx'
import { useReviewSettings } from './useReviewSettings.mjs'
import '../modeling/modelWorkspace.css'
import '../modeling/nodeArchive.css'
import './review.css'

const Verification = React.lazy(() => import('./Verification.jsx'))
const Governance = React.lazy(() => import('./Governance.jsx'))

export default function ModelReviewPage({ tool, view }) {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const [revision, reload] = useState(0)
  const { reviewMode, setReviewMode } = useDevWorkspaceNavigation()
  const customer = new URLSearchParams(
    params.getAll('customer').map((value) => ['customer', value])
  ).toString()
  const { overview, settings } = useReviewSettings(customer)
  const update = (delta, replace = true) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(delta)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { state, replace, preventScrollReset: true })
  }
  const props = { view, params, update, settings, overview, revision, reviewMode, setReviewMode }
  const Panel = tool.key === 'coverage' ? Verification : Governance
  return (
    <main className="erp-dev-workspace-page erp-dev-tool-page erp-review-page" data-model-review={view}>
      <DevPageNav />
      <DevPageHeader title={<h1>{tool.label}</h1>}>
        <DevPageRefresh label="刷新视图" onClick={() => reload((i) => i + 1)} />
      </DevPageHeader>
      <React.Suspense fallback={<div role="status">正在读取登记依据…</div>}>
        <Panel key={`${tool.key}-${revision}`} {...props} />
      </React.Suspense>
    </main>
  )
}
