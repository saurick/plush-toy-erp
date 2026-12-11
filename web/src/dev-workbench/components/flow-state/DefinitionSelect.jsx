import React, { useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import SearchInput from '@/common/components/SearchInput'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import Select from '@/common/components/select/AppSelect'
import { DEFINITION_SELECT_CLASS_NAMES, renderDefinitionSelectOption } from './FlowStateShared.jsx'
import { filterDefinitionSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'
import './definitionSelect.css'

const stateTypes = [
  { key: 'source_document', label: '源单' },
  { key: 'workflow_task', label: '协同任务' },
  { key: 'process_runtime', label: '流程状态' },
  { key: 'fact_ledger', label: '业务事实' },
]

export default function DefinitionSelect({ id, label, value, selectedLabel, groups, stateObjects = false, onChange }) {
  const [open, setOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [scopeKey, setScopeKey] = useState('')
  const selectRef = useRef(null)
  const popupRef = useRef(null)
  const searchRef = useRef(null)
  const searchFocusFrame = useRef(null)
  const types = stateObjects ? stateTypes.filter(({ key }) => groups.some((group) => group.scopeKey === key)) : []
  const options = filterDefinitionSelectOptions(groups, keyword, scopeKey)
  const count = options.reduce((total, group) => total + group.options.length, 0)
  const searchLabel = stateObjects ? '搜索对象名称或技术键' : '搜索定义名称或技术键'

  const clear = () => {
    setKeyword('')
    setScopeKey('')
  }
  const close = (restoreFocus = false) => {
    if (restoreFocus) selectRef.current?.focus({ preventScroll: true })
    setOpen(false)
    clear()
  }

  useEffect(() => {
    if (!open) return undefined
    searchFocusFrame.current = window.requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(searchFocusFrame.current)
  }, [open])

  const renderPopup = (menu) => (
    <div
      ref={popupRef}
      className="erp-dev-rule-definition-popup"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget?.id !== id) close()
      }}
      onKeyDownCapture={(event) => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        const enterOptions = event.key === 'ArrowDown' && event.target === searchRef.current?.input
        if (event.key !== 'Escape' && !enterOptions) return
        event.preventDefault()
        event.stopPropagation()
        if (enterOptions) {
          window.cancelAnimationFrame(searchFocusFrame.current)
          selectRef.current?.focus({ preventScroll: true })
        }
        else close(true)
      }}
    >
      <div className="erp-dev-rule-definition-popup__search">
        <SearchInput
          ref={searchRef}
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={keyword}
          onFilter={setKeyword}
        />
        {types.length > 0 ? (
          <div className="erp-filter-chip-group" role="group" aria-label="按对象类型筛选候选">
            {[{ key: '', label: '全部' }, ...types].map(({ key, label: typeLabel }) => (
              <FilterChip key={key} selected={scopeKey === key} onClick={() => setScopeKey(key)}>{typeLabel}</FilterChip>
            ))}
          </div>
        ) : null}
      </div>
      {menu}
      <div className="erp-dev-rule-definition-popup__footer">
        <span role="status" aria-label="候选结果">{count} 项候选{selectedLabel ? ` · 当前：${selectedLabel}` : ''}</span>
        <Button type="link" size="small" disabled={!keyword && !scopeKey} onClick={() => { clear(); searchRef.current?.focus() }}>
          清除条件
        </Button>
      </div>
    </div>
  )

  return (
    <Select
      ref={selectRef}
      id={id}
      placeholder={label}
      aria-label={label}
      virtual={false}
      listHeight={264}
      popupMatchSelectWidth={false}
      classNames={DEFINITION_SELECT_CLASS_NAMES}
      value={value}
      labelRender={() => selectedLabel}
      options={options}
      optionRender={renderDefinitionSelectOption}
      notFoundContent={keyword || scopeKey ? '没有匹配的定义' : '当前范围内没有定义'}
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true)
        else if (!popupRef.current?.contains(document.activeElement)) close()
      }}
      onInputKeyDown={(event) => {
        if (!open) return
        if (event.key === 'Escape') close(true)
        if (event.key === 'Tab' && !event.shiftKey) {
          event.preventDefault()
          searchRef.current?.focus()
        }
      }}
      onChange={onChange}
      onSelect={() => close(true)}
      popupRender={renderPopup}
    />
  )
}
