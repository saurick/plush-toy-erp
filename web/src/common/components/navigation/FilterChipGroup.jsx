import React from 'react'
import FilterChip from './FilterChip.jsx'
import FilterField from './FilterField.jsx'
import { filterSelectOptions, isEmptyFilterValue } from '../select/filterSelectOptions.mjs'

export default function FilterChipGroup({
  options,
  value,
  onChange,
  onSelect,
  disabled = false,
  loading = false,
  allowClear = false,
  emptyValue = '',
  className = '',
  label,
  labelPlacement = 'stacked',
  selectedIndicator,
  'aria-label': ariaLabel = label,
}) {
  const items = allowClear
    ? [{ value: emptyValue, label: '不限' }, ...filterSelectOptions(options, emptyValue)]
    : options
  const selected = allowClear && isEmptyFilterValue(value, emptyValue) ? emptyValue : value
  const choices = (
    <div className={`erp-filter-chip-group ${label ? '' : className}`.trim()} role="group" aria-label={ariaLabel}>
      {items.map((option) => (
        <FilterChip
          key={option.value}
          title={option.title}
          selected={selected === option.value}
          disabled={disabled || loading || option.disabled}
          count={option.count}
          onClick={() => {
            if (selected !== option.value) onChange?.(option.value, option)
            onSelect?.(option.value, option)
          }}
        >
          {option.label}
          {selected === option.value && selectedIndicator}
        </FilterChip>
      ))}
    </div>
  )
  if (!label) return choices
  // 横排标题要与选项共用一行。WebKit 会把 fieldset 的 legend 单独排在选项上方。
  if (labelPlacement === 'inline') {
    return (
      <div className={`erp-filter-field erp-filter-field--inline ${className}`.trim()}>
        <span className="erp-filter-field__label">{label}</span>
        {choices}
      </div>
    )
  }
  return <FilterField label={label} className={className} disabled={disabled || loading}>{choices}</FilterField>
}
