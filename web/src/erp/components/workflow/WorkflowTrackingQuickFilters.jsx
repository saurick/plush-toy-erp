import React from 'react'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import { TRACKING_ATTENTION_OPTIONS } from '../../utils/workflowTrackingFilters.mjs'

export function WorkflowTrackingAttentionFilter({ value, onChange, disabled, removable = true, counts, countError = false }) {
  const showCounts = counts !== undefined
  return (
    <div className="erp-filter-chip-group" role="group" aria-label="关注事项">
      {TRACKING_ATTENTION_OPTIONS.map(({ value: option, label }) => {
        const count = counts?.[option]
        const countDescription = count !== undefined
          ? `共 ${count} 项`
          : countError ? '数量暂不可用' : '数量读取中'
        return (
          <FilterChip
            key={option}
            selected={value === option}
            removable={removable}
            disabled={disabled}
            className={showCounts ? 'erp-filter-chip--reserve-count-width' : undefined}
            count={showCounts ? count ?? '—' : undefined}
            aria-label={showCounts ? `${label}，${countDescription}` : undefined}
            onClick={() => onChange(value === option ? '' : option)}
          >
            {label}
          </FilterChip>
        )
      })}
    </div>
  )
}
