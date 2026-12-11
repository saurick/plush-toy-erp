import { useLocation, useNavigate } from 'react-router-dom'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { DEV_FLOW_EXPLORER_ROUTE, DEV_STATUS_FLOWS_ROUTE } from '../../config/devRoutes.mjs'

const views = [
  { value: 'flow', label: '链路图', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '' },
  { value: 'fulfillment', label: '订单履约', pathname: DEV_STATUS_FLOWS_ROUTE, search: '' },
  { value: 'nodes', label: '标准节点库', pathname: DEV_FLOW_EXPLORER_ROUTE, search: '?library=all' },
]

export default function BusinessMapViewSwitch({ value }) {
  const { search, hash, state } = useLocation()
  const navigate = useNavigate()
  return (
    <SlidingSegmented
      aria-label="业务地图视图"
      value={value}
      options={views}
      onChange={(next) => {
        if (next === value) return
        const { pathname, search: defaultSearch } = views.find((view) => view.value === next)
        const positions = { ...state?.businessMapPositions, [value]: { search, hash } }
        navigate({ pathname, search: defaultSearch, ...positions[next] }, {
          state: { ...state, businessMapPositions: positions },
          preventScrollReset: true,
        })
      }}
    />
  )
}
