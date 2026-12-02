import React, { useRef } from 'react'
import { Button, Checkbox } from 'antd'
import { RollbackOutlined } from '@ant-design/icons'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import SearchInput from '@/common/components/SearchInput'
import { TASK_HANDLING_FILTERS } from '../../config/devTaskHandling.mjs'

export default function TaskHandlingFilters({ values, onChange, onClear }) {
  const filtersRef = useRef(null)
  const hasFilters = values.q || values.examples || TASK_HANDLING_FILTERS.some(({ key }) => values[key])

  return (
    <div ref={filtersRef} className="erp-dev-task-filters" role="group" aria-label="任务清单筛选" tabIndex={-1}>
      <div className="erp-dev-task-filters__groups">
        <SearchInput allowClear aria-label="搜索办理事项" placeholder="搜索办理事项" value={values.q} maxLength={100} onSearch={(value) => onChange('q', value)} />
        {TASK_HANDLING_FILTERS.map(({ key, label, options }) => (
          <AppSelect
            key={key}
            label={label}
            aria-label={label}
            placeholder="不限"
            options={options}
            value={values[key] || undefined}
            onChange={(value) => onChange(key, value)}
          />
        ))}
        <Checkbox checked={values.examples} onChange={(event) => onChange('examples', event.target.checked ? '1' : '')}>仅看办理示例</Checkbox>
      </div>
      <Button
        size="small"
        type="text"
        disabled={!hasFilters}
        icon={<RollbackOutlined aria-hidden="true" />}
        onClick={() => {
          onClear()
          filtersRef.current?.focus({ preventScroll: true })
        }}
      >
        清空筛选
      </Button>
    </div>
  )
}
