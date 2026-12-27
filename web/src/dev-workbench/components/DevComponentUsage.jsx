import React, { useState } from 'react'
import { Button } from 'antd'
import { CheckOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppModal from '@/common/components/modal/AppModal.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import ChoicePopover from '@/common/components/overlay/ChoicePopover.jsx'
import SearchInput from '@/common/components/SearchInput'
import { USAGE_LABELS } from '../config/devComponentUsage.mjs'

export function UsageFilter({ triggerRef, value, options, onChange }) {
  return (
    <ChoicePopover
      kind="fixed"
      triggerRef={triggerRef}
      title="选择引用状态"
      current={value ? `引用检查 · ${USAGE_LABELS[value]}` : '引用检查'}
      modeLabel="按样例计数，变体可分属不同状态"
      closeLabel="关闭引用检查"
      singleChoice
    >
      {(dismiss) => (
        <FilterChipGroup
          aria-label="引用状态"
          className="erp-control-usage-options"
          options={options}
          value={value}
          selectedIndicator={<CheckOutlined aria-hidden="true" />}
          onChange={onChange}
          onSelect={dismiss}
        />
      )}
    </ChoicePopover>
  )
}

export function UsageLabel({ status }) {
  if (!status || status === 'erp') return null
  return <span className="erp-control-use" data-usage-status={status}>{USAGE_LABELS[status]}</span>
}

export function UsageButton({ usage, onOpen }) {
  const text = usage.exampleOnly ? `查看 ${usage.names.join('、')} 引用`
    : usage.status === 'unknown' ? '核对引用'
      : `查看引用（${usage.count} 个文件）`
  return <ToolbarButton size="small" onClick={(event) => onOpen(usage, event.currentTarget)}>{text}</ToolbarButton>
}

const groups = [['erp', 'ERP'], ['workbench', '研发控制台'], ['demo', '演示']]

export function UsageDialog({ usage, onClose }) {
  const [query, setQuery] = useState('')
  const rows = usage.files.filter(({ file, locations }) => [file, ...locations.map(({ name }) => name)]
    .some((value) => value.toLowerCase().includes(query.trim().toLowerCase())))
  return (
    <AppModal
      open
      title={`引用位置 · ${usage.title}`}
      width={800}
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
    >
      <section className="erp-control-references" aria-label="组件引用明细">
        {usage.exampleOnly && <p>此变体仅用于演示。以下统计底层组件的引用，不能据此判断变体已在使用。</p>}
        {usage.missing.length > 0 && <p>无法唯一定位 {usage.missing.join('、')}，以下仅列已确认的引用。</p>}
        {!usage.count && usage.definitions.map((file) => <p key={file}>定义位置 <code>web/{file}</code></p>)}
        <p>
          {usage.names.join('、')} · {usage.count} 个文件引用，按文件去重。演示另列，测试不计入。
          {usage.names.length > 1 && '组合按所列控件合并统计，不代表这些文件使用了完整组合。'}
        </p>
        {usage.files.length > 0 ? (
          <SearchInput aria-label="搜索引用位置" placeholder="文件名、路径或控件名" value={query} onFilter={setQuery} allowClear />
        ) : <p>没有发现引用。清理前请核对动态加载、转导出及同文件调用。</p>}
        {usage.files.length > 0 && !rows.length && <p role="status">没有匹配的引用位置。</p>}
        {groups.map(([key, label]) => {
          const files = rows.filter(({ scope }) => scope === key)
          if (!files.length) return null
          return (
            <section key={key} aria-label={label}>
              <h3>{label} · {files.length} 个文件</h3>
              <ul>
                {files.map(({ file, locations }) => (
                  <li key={file}>
                    <code>web/{file}</code>
                    <span className="erp-control-reference-line">{locations.map(({ name, line }) => `${usage.names.length > 1 ? `${name} ` : ''}第 ${line} 行`).join('、')}</span>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </section>
    </AppModal>
  )
}
