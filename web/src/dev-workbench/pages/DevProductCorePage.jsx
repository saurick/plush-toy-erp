import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import DevPageNav from '../components/DevPageNav.jsx'
import { devFlowExplorerChainURL, devFlowExplorerFocusURL, devFlowExplorerLibraryURL } from '../config/devRoutes.mjs'
import { PRODUCT_CAPABILITY_EVIDENCE } from '../config/devProductCoreRelations.mjs'
import { buildDevDocsLocation } from './devDocsNavigation.mjs'
import DevProductCoreChanges from './DevProductCoreChanges.jsx'

export default function DevProductCorePage() {
  const { state } = useLocation()
  const [params] = useSearchParams()
  const trace = Number(params.get('trace'))
  const traceId = Number.isSafeInteger(trace) && trace > 0 ? trace : null
  // 变更书签可能同时携带原目录筛选。优先恢复变更记录，避免误跳到文档。
  if (params.get('view') !== 'changes') {
    const catalog = params.get('catalog')
    const chain = params.get('chain')
    const node = params.get('node')
    if (catalog === 'nodes') return <Navigate replace state={state} to={devFlowExplorerLibraryURL({ chain, node })} />
    if (catalog === 'map') return <Navigate replace state={state} to={node ? devFlowExplorerFocusURL(node) : devFlowExplorerChainURL(chain || 'all')} />
    if (catalog === 'list' || params.has('capability') || params.has('ledger_status') || params.has('status')) {
      return <Navigate replace state={state} to={buildDevDocsLocation(PRODUCT_CAPABILITY_EVIDENCE)} />
    }
  }

  return (
    <div className="erp-dev-product-core-page erp-dev-workspace-page erp-dev-tool-page">
      <DevPageNav />
      <DevProductCoreChanges key={traceId ? `trace-${traceId}` : state?.productChangeId} traceId={traceId} />
    </div>
  )
}
