import React, { useEffect, useState } from 'react'
import { Alert, Button } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { listBusinessProgressOwners } from '../../api/businessProgressApi.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import FilterChip from '@/common/components/navigation/FilterChip'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import RemoteReferenceSelect, { ReferenceRecordsProvider } from '../RemoteReferenceSelect.jsx'
import FilterSelect from '@/common/components/select/FilterSelect.jsx'
import FilterField from '@/common/components/navigation/FilterField.jsx'
import { savedTextFilterValue, withSavedTextFilter } from '../../utils/businessFilterPresentation.mjs'
import { canReadReference } from '../../utils/remoteReferences.mjs'
import MobileFilterChoices from '../../mobile/components/MobileFilterChoices.jsx'
import { DateRangeFilter } from '../business-list/BusinessDateInputs.jsx'
import {
  PROGRESS_SCOPE_OPTIONS,
  PROGRESS_DELIVERY_STATUS_OPTIONS,
  PROGRESS_DELIVERY_VIEW_OPTIONS,
  progressDueOptions,
} from '../../utils/businessProgress.mjs'

const countLabel = (value) =>
  Number.isSafeInteger(value) ? value.toLocaleString('zh-CN') : '—'

export function ProgressDeliveryFilters({ query, counts, onChange, showCounts = true, compact = false }) {
  const current = query.delivery_status || 'all'
  const options = compact
    ? PROGRESS_DELIVERY_STATUS_OPTIONS.filter(({ value }) =>
        current === 'all' ? value === 'all' || value === 'overdue' : value === current
      )
    : PROGRESS_DELIVERY_STATUS_OPTIONS
  return (
    <div className="erp-progress-due-options" role="group" aria-label="交付明细状态">
      {options.map(({ value, label }) => {
        const count = countLabel(value === 'all' ? counts?.total : counts?.delivery?.[value] ?? counts?.[value])
        return (
          <FilterChip
            key={value}
            selected={current === value}
            removable={value !== 'all'}
            data-attention={compact && value === 'overdue' && counts?.overdue > 0 ? 'overdue' : undefined}
            aria-label={compact ? `${label} ${count} 条` : undefined}
            count={showCounts ? (compact ? count : `${count} 条`) : undefined}
            onClick={() => onChange({ delivery_status: current === value ? 'all' : value })}
          >
            {compact && value === 'all' ? '全部' : label}
          </FilterChip>
        )
      })}
    </div>
  )
}

export function ProgressDueFilters({
  query,
  counts,
  onChange,
  className = 'erp-progress-due-options',
  compact = false,
  showCounts = true,
}) {
  return (
    <div
      className={className}
      role="group"
      aria-label="交期情况"
    >
      {progressDueOptions(query.scope).filter(({ value }) => !compact || value !== 'undated').map(({ value, label }) => {
        const count = showCounts ? countLabel(counts?.[value === 'all' ? 'total' : value]) : undefined
        return (
          <FilterChip
            key={value}
            data-attention={compact && value === 'overdue' && showCounts && counts?.overdue > 0 ? 'overdue' : undefined}
            selected={query.due_status === value}
            removable={value !== 'all'}
            count={count}
            aria-label={showCounts ? `${label} ${count}` : undefined}
            onClick={() =>
              onChange({ due_status: query.due_status === value ? 'all' : value })
            }
          >
            {compact ? { all: '全部', overdue: '已逾期', due_soon: '7天内' }[value] : label}
          </FilterChip>
        )
      })}
    </div>
  )
}

export function ProgressBlockedFilter({ query, counts, taskAccess, onChange, compact = false, showCounts = true }) {
  if (query.scope === 'ended' || query.display === 'lines') return null
  const count = showCounts ? countLabel(taskAccess === false ? undefined : counts?.blocked) : undefined
  return (
    <FilterChip
      data-attention={compact && showCounts && taskAccess === true && counts?.blocked > 0 ? 'blocked' : undefined}
      selected={query.blocked_only}
      removable
      disabled={taskAccess === false}
      count={count}
      title={taskAccess === false ? '无权查看关联任务' : undefined}
      aria-label={showCounts ? `仅看任务受阻 ${count}` : undefined}
      onClick={() => onChange({ blocked_only: !query.blocked_only })}
    >
      {compact ? '受阻' : '仅看任务受阻'}
    </FilterChip>
  )
}

function ProgressOwnerFilter({ query, onChange }) {
  const [state, setState] = useState({ loading: true, options: [], error: '' })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState({ loading: true, options: [], error: '' })
    listBusinessProgressOwners(query.view, { signal: controller.signal })
      .then((names) => {
        if (!controller.signal.aborted) {
          setState({ loading: false, options: names.map((name) => ({ label: name, value: name })), error: '' })
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState({ loading: false, options: [], error: getActionErrorMessage(error, '读取负责人名单') })
        }
      })
    return () => controller.abort()
  }, [query.view, retry])

  const label = '办理人或业务负责人'
  return (
    <FilterField label={label}>
      <FilterSelect
        label={false}
        aria-label={label}
        placeholder="请选择人员"
        showSearch
        optionFilterProp="label"
        loading={state.loading}
        value={query.owner_name || (query.owner ? savedTextFilterValue : '')}
        options={withSavedTextFilter(state.options, query.owner)}
        onChange={(name) => onChange({ owner_name: name, owner: '' })}
      />
      {state.error && <Alert type="error" showIcon message={state.error} action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => setRetry((value) => value + 1)}>重试</Button>} />}
    </FilterField>
  )
}

export default function BusinessProgressFilterFields({
  query,
  counts,
  taskAccess,
  onChange,
  compact = false,
  open,
  adminProfile,
  allowOwnerFilter = true,
  onDeliveryViewChange,
}) {
  const fields = (
    <>
      {compact && query.view === 'orders' && onDeliveryViewChange && (
        <MobileFilterChoices
          label="查看方式"
          options={PROGRESS_DELIVERY_VIEW_OPTIONS}
          value={query.display || 'orders'}
          onChange={onDeliveryViewChange}
        />
      )}
      {compact ? <MobileFilterChoices label="记录范围" options={PROGRESS_SCOPE_OPTIONS} value={query.scope} onChange={(scope) => onChange({ scope })} /> : <FilterChipGroup
        label="记录范围"
        className="erp-business-filter-field--choices"
        options={PROGRESS_SCOPE_OPTIONS}
        value={query.scope}
        onChange={(scope) => onChange({ scope })}
      />}
      {compact && query.display === 'lines' && (
        <FilterField label="交付明细状态（单选）" className="erp-business-filter-field--choices">
          <ProgressDeliveryFilters query={query} counts={counts} onChange={onChange} showCounts={counts !== undefined} />
        </FilterField>
      )}
      {query.display !== 'lines' && (
        <FilterField label="交期情况（单选）" className="erp-business-filter-field--choices">
          <ProgressDueFilters className={compact ? undefined : 'erp-filter-chip-group'} query={query} counts={counts} onChange={onChange} />
        </FilterField>
      )}
      {query.scope !== 'ended' && query.display !== 'lines' && (
        <FilterField label="任务异常" className="erp-business-filter-field--choices">
          <ProgressBlockedFilter
            query={query}
            counts={counts}
            taskAccess={taskAccess}
            onChange={onChange}
          />
        </FilterField>
      )}
      {query.view === 'orders' && canReadReference(adminProfile, 'customers') && (
        <ReferenceRecordsProvider component={FilterField} label="客户" adminProfile={adminProfile}>
          <RemoteReferenceSelect
            referenceType="customers"
            component={FilterSelect}
            label={false}
            aria-label="客户"
            options={[{ label: '全部客户', value: '' }]}
            value={query.customer_id || ''}
            onChange={(value) => onChange({ customer_id: value || '' })}
            showSearch
          />
        </ReferenceRecordsProvider>
      )}
      {query.view === 'production' && (
        <FilterField label="销售关联" className="erp-business-filter-field--choices">
          <FilterChip
            selected={query.unlinked_only}
            removable
            count={countLabel(counts?.unlinked)}
            onClick={() => onChange({ unlinked_only: !query.unlinked_only })}
          >
            仅看未关联销售
          </FilterChip>
        </FilterField>
      )}
      {!compact && open && allowOwnerFilter && (
        <ProgressOwnerFilter
          key={`${query.view}:${adminAccessRequestIdentity(adminProfile)}`}
          query={query}
          onChange={onChange}
        />
      )}
      {!compact && (
        <DateRangeFilter
          options={[{ value: 'due_date', label: '交期', upcoming: true }]}
          startValue={query.date_from}
          endValue={query.date_to}
          allowManual={false}
          allowPartial={false}
          onRangeChange={(from, to) => onChange({ from, to })}
        />
      )}
    </>
  )
  return compact ? <div className="erp-progress-filter-fields">{fields}</div> : fields
}
