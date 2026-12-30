import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import {
  CalendarOutlined,
  DownloadOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { Alert, Button } from 'antd'
import dayjs from 'dayjs'
import useBusinessPageState from '../../hooks/useBusinessPageState.js'
import { useBusinessSplit } from '../business-list/BusinessSplitContext.jsx'
import { businessReadingContainer, captureReadingPosition, restoreReadingPosition } from '../business-list/useBusinessListStickyHeader.js'
import { createVisualizationTablePagination } from '@/common/utils/pagination.mjs'
import { currentBusinessDate } from '../../utils/businessDate.mjs'
import { moveBusinessDate } from '../../utils/businessVisualizationModels.mjs'
import {
  PURCHASE_FOLLOWUP_LABELS,
  purchaseTermAvailability,
  purchaseFollowupPageChange,
  purchaseReviewFilters,
  arrivalCalendarOpen,
  showsArrivalCalendar,
} from '../../utils/purchaseFollowup.mjs'
import {
  BusinessDataTable, BusinessActionTooltip, SelectionActionBar, SelectionClearAction,
  BusinessOperationPanel,
  BusinessSearchInput,
  SelectFilter,
  ToolbarButton,
} from '../business-list/BusinessListLayout.jsx'
import { DateInput } from '../business-list/BusinessDateInputs.jsx'
import useBusinessListExport from '../../hooks/useBusinessListExport.js'
import { getPurchaseOrder, listAllPurchaseFollowups } from '../../api/masterDataOrderApi.mjs'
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
import useBusinessNavigate from '../../hooks/useBusinessNavigate.js'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { BusinessLineageEmptyState, BusinessSourceDocument } from '../help/BusinessContextHelp.jsx'
import RelatedSourceDocument from '../business-list/BusinessSourceDocument.jsx'

const incomingReads = SourceActionReadPermissions[`${RpcDomain.QUALITY}.${RpcMethod.quality.LIST_QUALITY_INSPECTIONS}`]
const dateSourceLabel = {
  line: '明细交期',
  confirmed: '供应商已确认',
  expected: '整单预计',
}

// 跨单据只带回来源位置和标识。授权、选中行与可办动作均取返回后的新结果。
function useFollowupOrigin({ board, query, visible, error }) {
  const { key } = useLocation()
  const navigation = useNavigationType()
  const splitOpen = useBusinessSplit()?.open === true
  const [saved, remember] = useBusinessPageState('followupOrigin', null)
  const origin = navigation === 'POP' && saved?.location === key ? saved : null
  const leaving = useRef(false)
  const rowID = useId()
  useLayoutEffect(() => {
    if (!visible || saved?.location !== key) {
      leaving.current = false
      return
    }
    if (!origin || leaving.current || (!board && !error)) return
    const row = document.getElementById(rowID)
    const link = row && [...row.querySelectorAll('a[href]')].find((item) => item.getAttribute('href') === origin.href)
    const card = row?.closest('.ant-table-wrapper')
    const container = businessReadingContainer(card, splitOpen)
    if (board && origin.query === query && link && card && container) {
      restoreReadingPosition(origin.position, card, container)
      link.focus({ preventScroll: true })
    }
    remember(null)
  }, [board, error, key, origin, query, remember, rowID, saved, splitOpen, visible])
  return (record) => ({
    id: record.key === origin?.row ? rowID : undefined,
    onClickCapture(event) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target.closest('a.erp-source-document-link[href]')
      const card = link?.closest('.ant-table-wrapper')
      const container = businessReadingContainer(card, splitOpen)
      if (!container) return
      leaving.current = true
      remember({
        location: key,
        query,
        row: record.key,
        href: link.getAttribute('href'),
        position: captureReadingPosition(card, container) || { scrollTop: 0 },
      })
    },
  })
}

function followupColumns(receipt, payable, commercial, canOpen) {
  const quantity = (key, title) => ({
    title,
dataIndex: key,
width: 130,
align: 'right',
    render: (value, row) => value ? `${value} ${row.unit_name}` : '—',
    exportValue: (row) => row[key] ? `${row[key]} ${row.unit_name}` : '',
  })
  const columns = [
    {
      title: receipt ? '收货单号' : '采购单号',
      dataIndex: 'source_no',
      width: 170,
      copyable: true,
      render: (number, row) => {
        const path = businessSourceRouteFor(row.source_type, row.source_id)
        const permission = receipt ? [PermissionCode.PURCHASE_RECEIPT_READ, PermissionCode.WAREHOUSE_INBOUND_READ] : PermissionCode.PURCHASE_ORDER_READ
        return <BusinessSourceDocument number={number} to={number && path && canOpen(path, permission) ? path : ''} />
      },
    },
    { title: '供应商', dataIndex: 'supplier_name', width: 155, copyable: true },
  ]
  if (payable) return [...columns, { title: '应付状态', key: 'status', width: 160, render: () => '尚无有效应付', exportValue: () => '尚无有效应付' }]
  if (receipt) {
    columns.push({
      title: '采购单号',
      dataIndex: 'order_no',
      width: 155,
      copyable: true,
      render: (number, row) => <RelatedSourceDocument type="PURCHASE_ORDER" id={row.order_id} number={number} showType={false} />,
    })
  }
  const material = (row) => [row.material_code, row.material_name].filter(Boolean).join(' · ')
  columns.push(
    { title: receipt ? '来源行号' : '行号', dataIndex: 'line_no', width: 88 },
    { title: '材料', key: 'material', width: 180, render: (_, row) => material(row), exportValue: material },
    ...(!receipt ? [quantity('purchased_quantity', '采购数量')] : []),
    quantity('quantity', receipt ? '待核对数量' : '待收数量'),
    { title: receipt ? '收货状态' : '到货状态',
dataIndex: 'kind',
width: 120,
      render: (kind) => PURCHASE_FOLLOWUP_LABELS[kind],
exportValue: (row) => PURCHASE_FOLLOWUP_LABELS[row.kind] },
  )
  if (!receipt) {
    columns.push({ title: '交期',
dataIndex: 'due_date',
width: 140,
      render: (date, row) => <span className="erp-arrival-calendar__date">{date || '—'}{date && <small>{dateSourceLabel[row.date_source]}</small>}</span> })
    if (commercial) {
      const prices = { missing: '缺单价', priced: '已定价' }
      columns.push({ title: '价格状态',
dataIndex: 'price_status',
width: 110,
        render: (value) => prices[value] || '—',
exportValue: (row) => prices[row.price_status] || '' })
    }
  }
  return columns
}

export default function PurchaseFollowupPanel({
  board, receipt = false, canUpdate, busy, onDetails, onTerms, onDelivery,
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
  const navigate = useBusinessNavigate()
  const canOpen = useDesktopDocumentAccess()
  const payable = receipt && queryParams.kind === 'unsettled'
  const name = payable ? '整单应付核对' : receipt ? '收货明细核对' : '采购明细'
  const pageKey = receipt ? 'inbound' : 'accessories-purchase'
  const viewKey = receipt ? 'receipt-review' : 'followup'
  const columns = followupColumns(receipt, payable, board?.access.commercial, canOpen)
  const [choice, setChoice] = useBusinessPageState('followupSelection', null)
  const [source, setSource] = useState(null)
  const query = JSON.stringify(queryParams)
  const choose = (row) => setChoice(row ? { key: row.key, query } : null)
  const selected = visible && choice?.query === query
    ? board?.rows.find((row) => row.key === choice.key) || null
    : null
  const onRow = useFollowupOrigin({ board, query, visible, error })
  useEffect(() => {
    if (visible && choice && (choice.query !== query || error || (board && !selected))) setChoice(null)
  }, [visible, choice, query, error, board, selected, setChoice])
  const order = source?.row === selected ? source.order : null
  const failure = source?.row === selected && source.error
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    setSource(null)
    if (!selected || receipt) return
    if (!Number.isSafeInteger(selected.order_id) || selected.order_id <= 0 || selected.source_id !== selected.order_id) {
      setSource({ row: selected, error: '采购单定位无效，请刷新明细' })
      return
    }
    const controller = new AbortController()
    getPurchaseOrder({ id: selected.order_id }, { signal: controller.signal }).then((result) => {
      if (!result || result.id !== selected.order_id) throw new Error()
      if (!controller.signal.aborted) setSource({ row: selected, order: result })
    }).catch((cause) => {
      if (!controller.signal.aborted) setSource({ row: selected, error: getActionErrorMessage(cause, '读取采购订单') })
    })
    return () => controller.abort()
  }, [selected, receipt, retry])
  const available = purchaseTermAvailability(order, selected?.price_status === 'missing')
  const reason = busy || loading ? '请等待当前操作完成' : !selected ? '请先选择记录' :
    !receipt && !order ? failure || '正在读取采购订单' : ''
  const qualityPath = receipt && selected && relatedDocumentRoute(BUSINESS_ROUTE_PATHS.qualityInspections, { purchase_receipt_id: selected.source_id })
  const qualityAllowed = receipt && !payable && canOpen(BUSINESS_ROUTE_PATHS.qualityInspections, PermissionCode.QUALITY_INSPECTION_READ) &&
    incomingReads?.every(({ permission }) => canOpen(BUSINESS_ROUTE_PATHS.qualityInspections, permission))
  const openReceipt = () => navigate(relatedDocumentRoute(BUSINESS_ROUTE_PATHS.purchaseReceipts, { receipt_id: selected.source_id }))
  const actions = receipt ? [
    ['receipt-details', '查看收货单', openReceipt],
    ...(qualityAllowed ? [['receipt-quality', '查看来料检验', () => navigate(qualityPath)]] : []),
  ] : [
    ['purchase-details', '查看采购单详情', () => onDetails(order)],
    ...(canUpdate ? [['purchase-update-delivery', '维护交期', () => onDelivery(order), !available.delivery && '仅已审批采购单可维护交期']] : []),
    ...(canUpdate && board?.access.commercial ? [['purchase-complete-terms', '补齐价格与交期', () => onTerms(order), !available.terms && '仅已审批或已关闭且缺价的采购单可补齐条款']] : []),
  ]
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
    requestKey: payable ? 'receipt-payable-review-export' : receipt ? 'receipt-lines-export' : 'purchase-followups-export',
    loadRows: loadExportRows,
    filename: `${name}_${today}`,
    columns,
    recordLabel: name,
  })
  const categories = purchaseReviewFilters(board?.access, receipt)
  const current = filter === 'all' ? 'po_stage' : filter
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
        lineage={{ pageKey, viewKey, onParent: onShowOrders }}
        inWorkspace
        hidden={!visible}
        activeFilterCount={[supplierFilter, confirmationLabel, resultScope, queryParams.order_id, queryParams.sales_order_id].filter(Boolean).length}
        onClearFilters={onClear}
        filters={
          <>
            <BusinessSearchInput
              value={keyword}
              placeholder="搜单号、供应商、材料"
              searchHint="可搜索：单号、供应商、材料，按权限匹配关联销售单号"
              aria-label="搜索单号、供应商或材料"
              onSearch={(value) => {
                change({})
                onKeywordChange?.(value)
              }}
            />
            <RemoteReferenceSelect
              referenceType="suppliers"
              component={SelectFilter}
              aria-label="筛选供应商"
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
              {categories.map((key) => chip(key, PURCHASE_FOLLOWUP_LABELS[key], counts[key] || 0, current === key))}
            </div>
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
        <SelectionActionBar embedded selectedCount={selected ? 1 : 0} selectedLabel={selected && [selected.source_no, selected.line_no && `第 ${selected.line_no} 行`, selected.material_name].filter(Boolean).join(' · ')}>
          <SelectionClearAction selectedCount={selected ? 1 : 0} onClear={() => choose(null)} />
          {actions.map(([key, label, run, blocked]) => (
            <BusinessActionTooltip key={key} disabled={Boolean(reason || blocked)} disabledReason={reason || blocked}>
              <Button
                size="small"
                data-business-action-key={key}
                data-business-action-role={key.endsWith('details') || receipt ? 'view' : 'edit'}
                disabled={Boolean(reason || blocked)}
                onClick={run}
              >{label}
              </Button>
            </BusinessActionTooltip>
          ))}
        </SelectionActionBar>
      </BusinessOperationPanel>
      {failure && <Alert type="error" message={failure} action={<Button onClick={() => setRetry((n) => n + 1)}>重试</Button>} />}
      <VisualizationState loading={loading} error={error} onRetry={onRetry} />
      {!unavailable && (
        <BusinessDataTable
          rowKey="key"
          onRow={onRow}
          rowSelection={{
            type: 'radio',
            selectedRowKeys: selected ? [selected.key] : [],
            getCheckboxProps: () => ({ disabled: Boolean(busy) }),
            onChange: (_, records) => choose(records[0] || null),
          }}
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
              pageKey={pageKey}
              viewKey={viewKey}
              filtered={Boolean(keyword || supplierFilter || queryParams.order_id || filter !== (receipt ? 'pr_stage' : 'all') || confirmation !== 'all')}
              onClear={onClear}
              onParent={onShowOrders}
            />
          )}
        />
      )}
    </>
  )
}
