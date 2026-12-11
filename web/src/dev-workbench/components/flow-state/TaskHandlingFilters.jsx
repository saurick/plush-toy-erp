import React from 'react'
import { Button } from 'antd'
import { RollbackOutlined } from '@ant-design/icons'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import SearchInput from '@/common/components/SearchInput'
import { WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { TASK_HANDLING_FILTERS } from '../../config/devTaskHandling.mjs'

export default function TaskHandlingFilters({ values, onChange, onClear, examplesAction }) {
  const hasFilters = values.q || values.examples || TASK_HANDLING_FILTERS.some(({ key }) => values[key])

  return (
    <WorkbenchToolbar
      role="group"
      aria-label="任务清单筛选"
      tabIndex={-1}
      tools={(
        <>
          <Button
            size="small"
            type="text"
            disabled={!hasFilters}
            icon={<RollbackOutlined aria-hidden="true" />}
            onClick={(event) => {
              const filters = event.currentTarget.closest('[role="group"]')
              onClear()
              filters?.focus({ preventScroll: true })
            }}
          >
            清空筛选
          </Button>
          {examplesAction}
        </>
      )}
    >
      <div className="erp-dev-task-filters__groups">
        <SearchInput allowClear aria-label="搜索办理事项" placeholder="搜索办理事项" value={values.q} maxLength={100} onSearch={(value) => onChange('q', value)} />
        {TASK_HANDLING_FILTERS.map(({ key, label, options, placeholder }) => (
          <AppSelect
            key={key}
            label={label}
            aria-label={label}
            placeholder={placeholder}
            options={options}
            value={values[key] || undefined}
            onChange={(value) => onChange(key, value)}
          />
        ))}
      </div>
    </WorkbenchToolbar>
  )
}
