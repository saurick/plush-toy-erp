import React from 'react'
import { CheckOutlined } from '@ant-design/icons'
import FilterChipGroup from '../navigation/FilterChipGroup.jsx'
import ChoicePopover from '../overlay/ChoicePopover.jsx'
import { filterSelectOptions, isEmptyFilterValue } from './filterSelectOptions.mjs'

// 紧凑单选与行内按钮共用选项和查询空值。必选范围不能退回“不限”。
export default function FixedFilterPicker({
  label, value, options, onChange, className, triggerRef, emptyValue = '', emptyLabel, placeholder = '请选择',
}) {
  const items = emptyLabel
    ? [{ value: emptyValue, label: emptyLabel }, ...filterSelectOptions(options, emptyValue)]
    : options
  const selected = emptyLabel && isEmptyFilterValue(value, emptyValue) ? emptyValue : value
  const current = items.find((item) => item.value === selected)
  return (
    <ChoicePopover
      kind="fixed"
      className={className}
      triggerRef={triggerRef}
      label={label}
      title={`选择${label}`}
      current={current?.selectedLabel ?? current?.label ?? placeholder}
      closeLabel={`关闭${label}面板`}
      singleChoice
    >
      {(dismiss) => (
        <FilterChipGroup
          aria-label={label}
          options={items}
          value={selected}
          selectedIndicator={<CheckOutlined aria-hidden="true" />}
          onChange={onChange}
          onSelect={dismiss}
        />
      )}
    </ChoicePopover>
  )
}
