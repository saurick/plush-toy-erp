import React from 'react'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

import { SelectFilter } from './BusinessListLayout.jsx'
import {
  LIFECYCLE_SCOPE_OPTIONS,
  normalizeLifecycleScope,
} from '../../utils/lifecycleScope.mjs'

export default function LifecycleScopeFilter({ inline, value, onChange, ...props }) {
  const scopeProps = {
    'aria-label': '记录范围',
    options: LIFECYCLE_SCOPE_OPTIONS,
    value: normalizeLifecycleScope(value),
    onChange: (nextValue) => onChange?.(normalizeLifecycleScope(nextValue)),
    ...props,
  }
  return inline ? (
    <FilterChipGroup {...scopeProps} />
  ) : (
    <SelectFilter emptyValue="all" className="erp-business-filter-control--status" {...scopeProps} />
  )
}
