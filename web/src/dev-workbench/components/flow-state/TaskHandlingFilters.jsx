import React, { useRef } from 'react'
import { Button } from 'antd'
import { CheckOutlined, RollbackOutlined } from '@ant-design/icons'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { TASK_HANDLING_FILTERS } from '../../config/devTaskHandling.mjs'

export default function TaskHandlingFilters({ values, onChange, onClear }) {
  const filtersRef = useRef(null)
  const hasFilters = TASK_HANDLING_FILTERS.some(({ key }) => values[key])

  return (
    <div ref={filtersRef} className="erp-dev-task-filters" role="group" aria-label="任务清单筛选" tabIndex={-1}>
      <div className="erp-dev-task-filters__groups">
        {TASK_HANDLING_FILTERS.map(({ key, label, options }) => (
          <FilterChipGroup
            key={key}
            label={label}
            options={options}
            value={values[key]}
            onChange={(value) => onChange(key, value)}
            selectedIndicator={<CheckOutlined aria-hidden="true" />}
            allowClear
          />
        ))}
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
