import React, { useRef, useState } from 'react'
import { CheckOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SearchInput from '@/common/components/SearchInput'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import ChoicePopover from '@/common/components/overlay/ChoicePopover.jsx'
import { filterDefinitionSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'
import './definitionSelect.css'

const stateTypes = [
  { key: 'source_document', label: '源单' },
  { key: 'workflow_task', label: '协同任务' },
  { key: 'process_runtime', label: '流程状态' },
  { key: 'fact_ledger', label: '业务事实' },
]

export default function DefinitionSelect({ id, label, value, selectedLabel, groups, stateObjects = false, onChange }) {
  const [keyword, setKeyword] = useState('')
  const [scopeKey, setScopeKey] = useState('')
  const searchRef = useRef(null)
  const types = stateObjects ? stateTypes.filter(({ key }) => groups.some((group) => group.scopeKey === key)) : []
  const options = filterDefinitionSelectOptions(groups, keyword, scopeKey)
  const count = options.reduce((total, group) => total + group.options.length, 0)
  const searchLabel = stateObjects ? '搜索对象名称或技术键' : '搜索定义名称或技术键'

  const clear = () => {
    setKeyword('')
    setScopeKey('')
  }
  return (
    <ChoicePopover
      kind="definition"
      triggerId={id}
      title={label}
      current={selectedLabel || label}
      closeLabel={`关闭${label}`}
      singleChoice
      onOpenChange={(next) => { if (!next) clear() }}
      renderControls={(dismiss) => (
        <div className="erp-definition-tools">
          <SearchInput ref={searchRef} aria-label={searchLabel} placeholder={searchLabel} value={keyword} onFilter={setKeyword} />
          {types.length > 0 && (
            <FilterChipGroup
              aria-label="按对象类型筛选候选"
              options={[{ value: '', label: '全部' }, ...types.map(({ key, label }) => ({ value: key, label }))]}
              value={scopeKey}
              onChange={setScopeKey}
            />
          )}
          <div className="erp-definition-tools__actions">
            <span role="status" aria-label="候选结果">{count} 项候选{selectedLabel ? ` · 当前：${selectedLabel}` : ''}</span>
            {(keyword || scopeKey) && (
              <ToolbarButton size="small" onClick={() => { clear(); searchRef.current?.focus() }}>清除条件</ToolbarButton>
            )}
            {selectedLabel && (
              <ToolbarButton size="small" onClick={() => { onChange(undefined); dismiss() }}>清空选择</ToolbarButton>
            )}
          </div>
        </div>
      )}
    >
      {(dismiss) => options.length ? options.map((group) => (
        <FilterChipGroup
          key={group.key}
          label={group.label}
          value={value}
          options={group.options.map(({ value, businessLabel }) => ({ value, label: businessLabel }))}
          selectedIndicator={<CheckOutlined aria-hidden="true" />}
          onChange={(key) => onChange(key)}
          onSelect={dismiss}
        />
      )) : <span role="status">{keyword || scopeKey ? '没有匹配的定义' : '当前范围内没有定义'}</span>}
    </ChoicePopover>
  )
}
