import React from 'react'
import { Button } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { relationFilterLabel, relationFiltersActive } from '../../config/devFulfillmentRelations.mjs'
import { fulfillmentRoleOptions } from '../../../erp/utils/workflowFulfillment.mjs'
import './businessRelations.css'

const labels = { role: '参与岗位', machine: '状态对象', permission: '办理权限' }
const activeKeys = (filters) => Object.keys(labels).filter(
  (key) => filters[key] && filters[key] !== 'all'
)

function AppliedRelationFilters({ keys, catalog, actions, filters, onChange }) {
  return keys.map((key) => (
    <Button
      key={key}
      className="erp-dev-relation-filter-value"
      aria-label={`移除${labels[key]}筛选`}
      onClick={() => onChange({ [key]: 'all' })}
    >
      {relationFilterLabel(catalog, actions, key, filters[key])}
      <CloseOutlined />
    </Button>
  ))
}

export function BusinessChainRoleFilter({ catalog, actions, filters, onChange }) {
  const roles = new Set(actions.flatMap((action) => action.roleKeys))
  const roleOptions = fulfillmentRoleOptions.filter(({ value }) => roles.has(value))
  const { role } = filters
  if (role && role !== 'all' && !roleOptions.some(({ value }) => value === role)) {
    roleOptions.push({ value: role, label: relationFilterLabel(catalog, actions, 'role', role) })
  }

  return (
    <div className="erp-dev-relation-filters" data-relation-filters>
      <FixedFilterPicker
        className="erp-dev-fulfillment-guide__role-select"
        label="参与岗位"
        emptyLabel="全部岗位"
        emptyValue="all"
        value={filters.role}
        options={roleOptions}
        onChange={(role) => onChange({ role })}
      />
      {['machine', 'permission'].map((dimension) => {
        const values = new Set(actions.flatMap((action) => action[dimension === 'machine' ? 'machineKeys' : 'permissionKeys'] || []))
        const selected = filters[dimension]
        if (selected && selected !== 'all') values.add(selected)
        return (
          <FixedFilterPicker
            key={dimension}
            className="erp-dev-fulfillment-guide__role-select"
            label={labels[dimension]}
            emptyLabel={dimension === 'machine' ? '全部对象' : '全部权限'}
            emptyValue="all"
            value={selected}
            options={[...values].map((value) => ({
              value,
              label: relationFilterLabel(catalog, actions, dimension, value),
            }))}
            onChange={(value) => onChange({ [dimension]: value })}
          />
        )
      })}
    </div>
  )
}

export function AppliedRuleFilters({ catalog, actions, filters, onChange }) {
  if (!relationFiltersActive(filters)) return null
  return (
    <div className="erp-dev-relation-filters" data-relation-filters>
      <AppliedRelationFilters
        keys={activeKeys(filters)}
        catalog={catalog}
        actions={actions}
        filters={filters}
        onChange={onChange}
      />
    </div>
  )
}
