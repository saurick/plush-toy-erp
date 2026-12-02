import { useLocation, useNavigate } from 'react-router-dom'
import { DEV_QUALITY_ROUTE, DEV_TESTING_ROUTE } from '../config/devRoutes.mjs'
import { getQualityGateViewGroups } from '../config/devQualityGates.mjs'
import DevTaskNav from './DevTaskNav.jsx'

const SECTIONS = [
  { value: 'reports', label: '流水线与报告' },
  { value: 'overview', label: 'CI 结果概览' },
]

export default function DevCiNavigation({ value }) {
  const location = useLocation()
  const navigate = useNavigate()
  const select = (next) => {
    if (next === value) return
    const params = new URLSearchParams(location.search)
    if (next === 'overview') {
      params.delete('view')
      params.set('section', 'ci')
    } else {
      params.set('view', 'server')
      params.delete('section')
    }
    navigate({ pathname: next === 'overview' ? DEV_QUALITY_ROUTE : DEV_TESTING_ROUTE, search: params.toString() }, { state: location.state })
  }
  return <DevTaskNav compact idPrefix="ci-reports" ariaLabel="持续集成结果" items={SECTIONS} value={value} onChange={select} />
}

export function DevQualityChecksNavigation({ value, onChange, disabled }) {
  const items = getQualityGateViewGroups(Boolean(import.meta.env.PLUSH_STANDALONE_WORKBENCH)).filter((item) => item.value !== 'governance')
  return (
    <DevTaskNav
      compact
      idPrefix="quality-gates-group"
      ariaLabel="质量门禁环境与规则"
      items={[...items, { value: 'closeout', label: 'Git 收口检查' }]}
      value={value}
      onChange={onChange}
      disabled={disabled}
      className="erp-dev-quality-tabs"
    />
  )
}
