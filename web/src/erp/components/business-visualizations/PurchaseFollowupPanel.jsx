import React, { useCallback } from 'react'
import {
  CalendarOutlined,
  DownloadOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { Button } from 'antd'
import dayjs from 'dayjs'
import { createVisualizationTablePagination } from '@/common/utils/pagination.mjs'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import { moveBusinessDate } from '../../utils/businessVisualizationModels.mjs'
import {
  PURCHASE_FOLLOWUP_LABELS,
  PURCHASE_FOLLOWUP_NEXT_ACTIONS,
  purchaseFollowupPageChange,
  purchaseFollowupStages,
  purchaseFollowupFocus,
  arrivalCalendarOpen,
  showsArrivalCalendar,
} from '../../utils/purchaseFollowup.mjs'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessSearchInput,
  SelectFilter,
  ToolbarButton,
} from '../business-list/BusinessListLayout.jsx'
import { DateInput } from '../business-list/BusinessDateInputs.jsx'
import useBusinessListExport from '../../hooks/useBusinessListExport.js'
import { listAllPurchaseFollowups } from '../../api/masterDataOrderApi.mjs'
import { VisualizationState } from './BusinessVisualizationFrame.jsx'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import { useOverlayScope } from '@/common/components/overlay/OverlayScopeContext.mjs'
import FilterField from '@/common/components/navigation/FilterField.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import RemoteReferenceSelect from '../RemoteReferenceSelect.jsx'
import { RpcDomain, RpcMethod } from '@/common/consts/rpcMethods.generated.mjs'
import { SourceActionReadPermissions } from '@/common/consts/sourceActionPermissions.generated.mjs'
import { PermissionCode } from '@/common/consts/permissions.generated.mjs'
import { BUSINESS_ROUTE_PATHS } from '../../utils/masterDataOrderView.mjs'
import { businessSourceRouteFor } from '../../utils/businessSourceNavigation.mjs'
import { relatedDocumentRoute } from '../../utils/relatedDocumentNavigation.mjs'
import useDesktopDocumentAccess from '../../hooks/useDesktopDocumentAccess.js'
import BusinessLink from '../business-list/BusinessLink.jsx'
import { BusinessLineageBar, BusinessLineageEmptyState, BusinessSourceDocument } from '../help/BusinessContextHelp.jsx'

const incomingReads = SourceActionReadPermissions[`${RpcDomain.QUALITY}.${RpcMethod.quality.LIST_QUALITY_INSPECTIONS}`]
const dateSourceLabel = {
  line: '明细交期',
  confirmed: '供应商已确认',
  expected: '整单预计',
}
function sourceLabel(row) {
  return row.source_type === 'purchase_order' ? '采购单' : row.line_id ? '收货单' : '收货单·整单'
}

function FollowupLink({ row, next = false, onShowOrders }) {
  const canOpen = useDesktopDocumentAccess()
  const purchase = row.source_type === 'purchase_order'
  const context = { keyword: row.source_no, source: 'purchase-followup' }
  let path = businessSourceRouteFor(row.source_type, row.source_id, context)
  let label = purchase ? '查看采购单' : '去入库办理'
  let permission = purchase ? PermissionCode.PURCHASE_ORDER_READ : PermissionCode.PURCHASE_RECEIPT_READ
  if (next && path && row.kind === 'pending_inspection') {
    path = relatedDocumentRoute(BUSINESS_ROUTE_PATHS.qualityInspections, { purchase_receipt_id: row.source_id }, context)
    label = '去质量检验'
    if (!incomingReads?.every(({ permission }) => canOpen(path, permission))) return null
    permission = PermissionCode.QUALITY_INSPECTION_READ
  } else if (next && path && row.kind === 'unsettled') {
    path = relatedDocumentRoute(BUSINESS_ROUTE_PATHS.payables, { source_type: 'PURCHASE_RECEIPT', source_id: row.source_id }, context)
    label = '去应付管理'
    permission = PermissionCode.FINANCE_PAYABLE_READ
  }
  const target = row.source_no && path && canOpen(path, permission) ? path : ''
  const openOrder = (event) => {
    event.stopPropagation()
    if (purchase && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onShowOrders()
  }
  if (!next) {
    return <BusinessSourceDocument label={sourceLabel(row)} number={row.source_no} to={target} onClick={openOrder} />
  }
  if (!target) return null
  return (
    <BusinessLink className="erp-source-document-link" to={target} onClick={openOrder}>{label}</BusinessLink>
  )
}

const followupColumns = (onShowOrders) => [
  {
    title: '来源单据',
dataIndex: 'source_no',
width: '20%',
copyable: true,
    render: (_, row) => <FollowupLink row={row} onShowOrders={onShowOrders} />,
    exportValue: (row) => `${sourceLabel(row)} ${row.source_no}`,
  },
  { title: '供应商', dataIndex: 'supplier_name', width: '13%', copyable: true },
  {
    title: '材料',
    key: 'material',
    width: '16%',
    render: (_, row) =>
      [row.material_code, row.material_name].filter(Boolean).join(' · ') ||
      '整张收货单',
    exportValue: (row) =>
      [row.material_code, row.material_name].filter(Boolean).join(' · '),
  },
  {
    title: '待办数量',
    key: 'quantity',
    width: '9%',
    render: (_, row) =>
      row.quantity ? `${row.quantity} ${row.unit_name}` : '—',
    exportValue: (row) =>
      row.quantity ? `${row.quantity} ${row.unit_name}` : '',
  },
  {
    title: '交期',
    dataIndex: 'due_date',
    width: '12%',
    render: (date, row) => (
      <span className="erp-arrival-calendar__date">
        <span>{date || '—'}</span>
        {date && <small>{dateSourceLabel[row.date_source]}</small>}
      </span>
    ),
  },
  {
    title: '需跟进事项',
    dataIndex: 'kind',
    width: '11%',
    render: (kind) => PURCHASE_FOLLOWUP_LABELS[kind],
    exportValue: (row) => PURCHASE_FOLLOWUP_LABELS[row.kind],
  },
  {
    title: '岗位与下一步',
    dataIndex: 'kind',
    key: 'next',
    width: '19%',
    render: (kind, row) => (
      <span className="erp-arrival-calendar__next">
        <span>{PURCHASE_FOLLOWUP_NEXT_ACTIONS[kind]}</span>
        <FollowupLink row={row} next onShowOrders={onShowOrders} />
      </span>
    ),
    exportValue: (row) => PURCHASE_FOLLOWUP_NEXT_ACTIONS[row.kind],
  },
]

export default function PurchaseFollowupPanel({
  board,
  loading,
  error,
  onRetry,
  viewState = {},
  onViewStateChange,
  keyword = '',
  onKeywordChange,
  supplierFilter = '',
  supplierOptions = [],
  onSupplierChange,
  queryParams,
  onShowOrders,
  onClear,
}) {
  const visible = useOverlayScope()?.visible !== false
  const columns = followupColumns(onShowOrders)
  const today = board?.as_of_date || currentBusinessDate()
  const startDate = viewState.startDate || today
  const endDate = moveBusinessDate(startDate, 13)
  const filter = viewState.filter || 'all'
  const { confirmation } = queryParams
  const canSchedule = showsArrivalCalendar(filter)
  const calendarOpen = arrivalCalendarOpen(viewState)
  const resultScope = filter === 'date' ? viewState.selectedDate
    : filter === 'period' ? `${startDate} — ${endDate}` : ''
  const unavailable = loading || Boolean(error) || !board
  const change = (patch) =>
    onViewStateChange?.(purchaseFollowupPageChange(viewState, patch))
  const counts = board?.counts || {}
  const rows = board?.rows || []
  const loadExportRows = useCallback(
    async ({ signal }) => {
      const result = await listAllPurchaseFollowups(queryParams, { signal })
      return result.rows
    },
    [queryParams]
  )
  const { exporting, exportRows } = useBusinessListExport({
    requestKey: 'purchase-followups-export',
    loadRows: loadExportRows,
    filename: `采购跟进_${today}`,
    columns,
    recordLabel: '采购跟进事项',
  })
  const stages = purchaseFollowupStages(board?.access)
  const focus = purchaseFollowupFocus(filter, stages)
  const stageCount = ({ kinds }) => kinds.reduce((sum, key) => sum + (counts[key] || 0), 0)
  const total = stages.reduce((sum, stage) => sum + stageCount(stage), 0)
  const sourceOptions = [
    { value: 'all', label: '全部交期来源' },
    { value: 'confirmed', label: '供应商确认交期' },
    { value: 'unconfirmed', label: '明细或整单预计' },
  ]
  const confirmationLabel = confirmation !== 'all' && sourceOptions.find(({ value }) => value === confirmation)?.label
  const resetSchedule = () => change({
    filter: resultScope ? 'all' : filter,
    startDate: '',
    confirmation: 'all',
    selectedDate: '',
  })
  const selectDate = (date) => change({
    filter: date ? 'date' : 'all', selectedDate: date || '', startDate: date || '',
  })
  const shift = (offset) => change({ filter: 'period', startDate: moveBusinessDate(startDate, offset) })
  const chip = (key, label, count, selected = filter === key) => (
    <FilterChip
      key={key}
      selected={selected}
      count={unavailable || (confirmationLabel && !showsArrivalCalendar(key)) ? '—' : `${count} 项`}
      disabled={unavailable}
      onClick={() => change({ filter: key })}
    >
      {label}
    </FilterChip>
  )
  return (
    <>
      <BusinessOperationPanel
        inWorkspace
        hidden={!visible}
        activeFilterCount={[supplierFilter, confirmationLabel, resultScope].filter(Boolean).length}
        onClearFilters={() => {
          resetSchedule()
          onSupplierChange?.('')
        }}
        filters={
          <>
            <BusinessSearchInput
              value={keyword}
              placeholder="搜单号、供应商、材料"
              searchHint="可搜索：单号、供应商、材料"
              aria-label="搜索单号、供应商或材料"
              onSearch={(value) => {
                change({})
                onKeywordChange?.(value)
              }}
            />
            <RemoteReferenceSelect
              referenceType="suppliers"
              component={SelectFilter}
              aria-label="跟进供应商"
              value={supplierFilter}
              options={[{ label: '全部供应商', value: '' }, ...supplierOptions]}
              placeholder="供应商"
              showSearch
              onChange={(value) => {
                change({})
                onSupplierChange?.(value || '')
              }}
            />
            {canSchedule && (
              <FilterChipGroup
                label="交期来源"
                value={confirmation}
                options={sourceOptions}
                onChange={(value) => change({ confirmation: value })}
              />
            )}
            {canSchedule && (
              <FilterField label="指定到货日期">
                <DateInput
                  aria-label="跳转到货日期"
                  placeholder="跳转日期"
                  value={viewState.selectedDate || ''}
                  onChange={selectDate}
                />
              </FilterField>
            )}
          </>
        }
        actions={(
          <ToolbarButton
            icon={<DownloadOutlined aria-hidden="true" />}
            disabled={unavailable || !board?.total || exporting}
            loading={exporting}
            onClick={exportRows}
          >
            导出当前结果
          </ToolbarButton>
        )}
      >
        <div className="erp-arrival-calendar">
          <div className="erp-arrival-calendar__followup-toolbar">
            <div className="erp-filter-chip-group" role="group" aria-label="跟进类别">
              {chip('all', '全部待办', total)}
              {stages.map((stage) => chip(stage.key, stage.label, stageCount(stage), focus === stage))}
            </div>
            <BusinessLineageBar pageKey="accessories-purchase" viewKey="followup" onParent={onShowOrders} />
            {canSchedule && (
              <ToolbarButton
                icon={<CalendarOutlined aria-hidden="true" />}
                aria-expanded={calendarOpen}
                onClick={() => onViewStateChange({ ...viewState, calendarOpen: !calendarOpen })}
              >
                {calendarOpen ? '收起日历' : '14天到货日历'}
              </ToolbarButton>
            )}
          </div>
          {focus && (
            <div className="erp-filter-chip-group" role="group" aria-label={focus.label}>
              {chip(focus.key, focus.allLabel, stageCount(focus))}
              {focus.kinds.map((key) => chip(key, PURCHASE_FOLLOWUP_LABELS[key], counts[key] || 0))}
            </div>
          )}
          {(resultScope || confirmationLabel) && (
            <div className="erp-arrival-calendar__result-scope">
              {confirmationLabel && <span>{confirmationLabel}</span>}
              {resultScope && <span role="status">{resultScope} · {unavailable ? '—' : board.total} 项</span>}
              <Button type="link" size="small" onClick={resetSchedule}>重置到货筛选</Button>
            </div>
          )}
          {calendarOpen && (
            <div className="erp-arrival-calendar__toolbar" role="region" aria-label="到货日历">
              <div className="erp-arrival-calendar__period">
                <Button aria-label="前 14 天" icon={<LeftOutlined />} onClick={() => shift(-14)} />
                <strong>{startDate} — {endDate}</strong>
                <Button aria-label="后 14 天" icon={<RightOutlined />} onClick={() => shift(14)} />
                <Button onClick={() => selectDate(today)}>今天</Button>
              </div>
              <div className="erp-arrival-calendar__calendar">
                <div
                  className="erp-arrival-calendar__days"
                  aria-label="14 天到货安排"
                >
                  {Array.from({ length: 14 }, (_, index) =>
                    moveBusinessDate(startDate, index)
                  ).map((date) => (
                    <button
                      disabled={unavailable}
                      key={date}
                      type="button"
                      aria-label={`${date}，${unavailable ? '—' : board?.days?.[date] || 0} 条待到货明细`}
                      aria-current={date === today ? 'date' : undefined}
                      aria-pressed={
                        filter === 'date' && viewState.selectedDate === date
                      }
                      className={`erp-arrival-calendar__day ${date === today ? 'erp-arrival-calendar__day--today' : ''} ${viewState.selectedDate === date ? 'erp-arrival-calendar__day--selected' : ''}`}
                      onClick={() =>
                        change({ selectedDate: date, filter: 'date' })
                      }
                    >
                      <span className="erp-arrival-calendar__day-label">
                        <span className="erp-arrival-calendar__day-number">
                          {dayjs(date).format('MM-DD')}
                        </span>
                        <small>周{'日一二三四五六'[dayjs(date).day()]}</small>
                      </span>
                      <strong className={board?.days?.[date] ? undefined : 'erp-arrival-calendar__zero'}>
                        {unavailable ? '—' : board?.days?.[date] || 0} <small>条</small>
                      </strong>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </BusinessOperationPanel>
      <VisualizationState loading={loading} error={error} onRetry={onRetry} />
      {!unavailable && (
        <BusinessDataTable
          rowKey="key"
          columns={columns}
          scroll={{ x: 'max(752px, 100%)' }}
          dataSource={rows}
          pagination={createVisualizationTablePagination({
            pagination: { current: viewState.page, pageSize: queryParams.limit },
            total: board?.total || 0,
            onChange: (page, pageSize) => change({ page, pageSize }),
          })}
          emptyDescription={(
            <BusinessLineageEmptyState
              pageKey="accessories-purchase"
              viewKey="followup"
              filtered={Boolean(keyword || supplierFilter || queryParams.order_id || filter !== 'all' || confirmation !== 'all')}
              onClear={onClear}
              onParent={onShowOrders}
            />
          )}
        />
      )}
    </>
  )
}
