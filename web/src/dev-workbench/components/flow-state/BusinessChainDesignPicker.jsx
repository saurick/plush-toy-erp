import React from 'react'
import { CheckOutlined } from '@ant-design/icons'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import FilterField from '@/common/components/navigation/FilterField.jsx'
import ChoicePopover from '@/common/components/overlay/ChoicePopover.jsx'

const pickers = {
  topic: { label: '业务流程', title: '切换业务流程', closeLabel: '关闭流程面板' },
  scope: { label: '流程范围', title: '选择流程范围', closeLabel: '关闭范围面板', first: { value: 'all', label: '业务全流程地图' } },
  chain: { label: '业务链路', title: '选择业务链路', closeLabel: '关闭链路面板' },
}

export default function BusinessChainDesignPicker({ kind, value, groups, overview, onChange, open, onOpenChange }) {
  const { label, title, closeLabel, first = overview } = pickers[kind]
  const options = groups.flatMap((group) => group.options)
  if (first) options.unshift(first)
  const current = options.find((option) => option.value === value)?.label ?? value ?? '尚未加载链路'
  const chainChoice = (option, dismiss) => (
    <FilterChip
      key={option.value}
      selected={value === option.value}
      aria-label={option.label}
      onClick={() => {
        // 链路图可通过重选当前链路恢复整图。场景和用例保留当前阅读位置。
        if (kind === 'scope' || option.value !== value) onChange(option.value)
        dismiss()
      }}
    >
      {option.label}
      {value === option.value && <CheckOutlined aria-hidden="true" />}
    </FilterChip>
  )
  return (
    <ChoicePopover
      kind={kind}
      label={label}
      title={title}
      modeLabel="单选"
      current={current}
      closeLabel={closeLabel}
      singleChoice
      open={open}
      onOpenChange={onOpenChange}
    >
      {(dismiss) => (
        <>
          {first && <div className="erp-filter-chip-group">{chainChoice(first, dismiss)}</div>}
          {groups.map((group) => (
            <FilterField key={group.key} label={group.label}>
              <div className="erp-filter-chip-group" role="group" aria-label={group.label}>
                {group.options.map((option) => chainChoice(option, dismiss))}
              </div>
            </FilterField>
          ))}
        </>
      )}
    </ChoicePopover>
  )
}
