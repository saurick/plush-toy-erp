import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import { DEV_FLOW_DEFAULT_SCENE, DEV_FLOW_EXPLORER_ROUTE, DEV_FLOW_MODEL_DEFAULT_CHAIN, DEV_STATUS_FLOWS_ROUTE } from '../../config/devRoutes.mjs'
import { leaveFlowReading } from '../DevReadingNavigation.jsx'

const views = [
  { value: 'scene', label: '按场景看', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '' },
  { value: 'model', label: '组合与核验', pathname: DEV_FLOW_EXPLORER_ROUTE, search: `?model=${DEV_FLOW_MODEL_DEFAULT_CHAIN}` },
  { value: 'flow', label: '链路图', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '?chain=all' },
  { value: 'fulfillment', label: '订单履约', pathname: DEV_STATUS_FLOWS_ROUTE, search: '' },
  { value: 'nodes', label: '标准节点库', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '?library=all' },
]

function scopePosition(value, next, search, remembered) {
  if (!(value === 'scene' && next === 'model') && !(value === 'model' && next === 'scene')) return remembered
  const current = new URLSearchParams(search).get(value) || DEV_FLOW_DEFAULT_SCENE
  const previous = new URLSearchParams(remembered?.search).get(next) || (next === 'scene' ? DEV_FLOW_DEFAULT_SCENE : '')
  return remembered && previous === current ? remembered : { search: `?${new URLSearchParams({ [next]: current })}` }
}

// The canvas and fulfillment pages own different headers. Keep the segmented
// control and its indicator alive when the route changes the header slot.
export function BusinessMapNavigation() {
  const [host] = useState(() => document.createElement('div'))
  const [active, setActive] = useState(null)
  return (
    <>
      <Outlet context={{ host, setActive }} />
      {active && createPortal(<ViewOptions value={active} />, host)}
    </>
  )
}

export default function BusinessMapViewSwitch({ value }) {
  const slot = useRef(null)
  const { host, setActive } = useOutletContext()
  useLayoutEffect(() => {
    slot.current.append(host)
    return () => {
      host.remove()
      setActive(null)
    }
  }, [host, setActive])
  useLayoutEffect(() => setActive(value), [setActive, value])
  return <div ref={slot} className="erp-dev-map-views" />
}

function ViewOptions({ value }) {
  const { search, hash, state } = useLocation()
  const navigate = useNavigate()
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
      onChange={(next) => {
        if (next === value) return
        const { pathname, search: defaultSearch } = views.find((view) => view.value === next)
        const readingSearch = value === 'scene' ? state?.sceneReturn ?? search : search
        const positions = { ...state?.businessMapPositions, [value]: { search: readingSearch, hash } }
        const position = scopePosition(value, next, readingSearch, positions[next])
        const viewState = value === 'model' || next === 'model' ? leaveFlowReading(state) : state
        navigate({ pathname, search: defaultSearch, ...position }, {
          state: { ...viewState, businessMapPositions: positions, flowGraph: next === 'flow', sceneReturn: undefined },
          preventScrollReset: true,
        })
      }}
    />
  )
}
