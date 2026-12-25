import { getQualityGateViewGroups } from '../config/devQualityGates.mjs'
import DevTaskNav from './DevTaskNav.jsx'

export function DevQualityChecksNavigation({ value, onChange, disabled }) {
  const items = getQualityGateViewGroups(Boolean(import.meta.env.PLUSH_STANDALONE_WORKBENCH))
  return (
    <DevTaskNav
      compact
      idPrefix="quality-gates-group"
      ariaLabel="门禁证据分类"
      items={items}
      value={value}
      onChange={onChange}
      disabled={disabled}
      className="erp-dev-quality-tabs"
    />
  )
}
