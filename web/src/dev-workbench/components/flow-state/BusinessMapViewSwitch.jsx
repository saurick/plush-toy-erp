import { lazy, Suspense, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Outlet, parsePath, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_STATUS_FLOWS_ROUTE, devFlowExplorerChainURL, devFlowExplorerLibraryURL } from '../../config/devRoutes.mjs'

const BusinessMapVersions = lazy(() => import('./BusinessMapVersions.jsx'))

const views = [
  { value: 'nodes', label: '标准节点库', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '?library=all' },
  { value: 'flow', label: '链路图', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '?chain=all' },
  { value: 'scene', label: '业务场景', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '' },
  { value: 'fulfillment', label: '订单履约', pathname: DEV_STATUS_FLOWS_ROUTE, search: '' },
]

function scopePosition({ value, chain, node, fulfillment }, next, remembered) {
  // 场景已有选中对象，切换视图时沿用它。返回原视图仍使用该视图保存的筛选和位置。
  if (value === 'scene' && chain) {
    if (next === 'nodes' && node) return parsePath(devFlowExplorerLibraryURL({ node }))
    if (next === 'fulfillment' && fulfillment) return parsePath(fulfillment)
    if (next === 'flow' && new URLSearchParams(remembered?.search).get('chain') !== chain) {
      return parsePath(devFlowExplorerChainURL(chain))
    }
  }
  return remembered
}

// The canvas and fulfillment pages own different headers. Keep the segmented
// control and its indicator alive when the route changes the header slot.
export function BusinessMapNavigation() {
  const [host] = useState(() => document.createElement('div'))
  const [active, setActive] = useState(null)
  return (
    <>
      <Outlet context={{ host, setActive }} />
      {active && createPortal(<ViewOptions active={active} />, host)}
    </>
  )
}

export default function BusinessMapViewSwitch({ id, value, chain, node, fulfillment }) {
  const slot = useRef(null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const { host, setActive } = useOutletContext()
  useLayoutEffect(() => {
    slot.current.append(host)
    return () => {
      host.remove()
      setActive(null)
    }
  }, [host, setActive])
  const { search, hash, state } = useLocation()
  const navigate = useNavigate()
  const change = useCallback((next) => {
    if (next === value) return
    const { pathname, search: defaultSearch } = views.find((view) => view.value === next)
    const positions = { ...state?.businessMapPositions, [value]: { search, hash } }
    const position = scopePosition({ value, chain, node, fulfillment }, next, positions[next])
    navigate({ pathname, search: defaultSearch, ...position }, {
      state: { ...state, businessMapPositions: positions, flowGraph: next === 'flow' },
      preventScrollReset: true,
    })
  }, [value, chain, node, fulfillment, search, hash, state, navigate])
  useLayoutEffect(() => {
    setActive({ value, change })
  }, [setActive, value, change])
  return (
    <>
      <div id={id} ref={slot} className="erp-dev-map-views" />
      <ToolbarButton aria-haspopup="dialog" onClick={() => setVersionsOpen(true)}>版本依据</ToolbarButton>
      <AppPanel title="版本依据" open={versionsOpen} onClose={() => setVersionsOpen(false)} destroyOnHidden>
        {versionsOpen && (
          <Suspense fallback={<span role="status">正在读取版本依据…</span>}>
            <BusinessMapVersions chainKey={chain} showLinks={value !== 'nodes'} />
          </Suspense>
        )}
      </AppPanel>
    </>
  )
}

function ViewOptions({ active }) {
  const { value, change } = active
  const control = useRef(null)
  useLayoutEffect(() => {
    const root = control.current
    const container = root?.closest('.erp-dev-map-views')
    const selected = root?.querySelector('.erp-segmented-item-selected')
    if (!container || !selected) return undefined
    const reveal = () => revealChildInScrollContainer(container, selected, 'inline')
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(container)
    return () => observer.disconnect()
  }, [value])
  return (
    <SlidingSegmented
      ref={control}
      aria-label="业务地图视图"
      value={value}
      options={views}
      onChange={change}
    />
  )
}
