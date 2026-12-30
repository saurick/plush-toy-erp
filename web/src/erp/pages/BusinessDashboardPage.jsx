import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Tag } from 'antd'
import {
  ArrowLeftOutlined,
} from '@ant-design/icons'
import {
  useLocation,
  useOutletContext,
} from 'react-router-dom'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import usePaneSearchParams from '../hooks/usePaneSearchParams.js'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import SearchInput from '@/common/components/SearchInput'
import { PageHeaderCard, BusinessOperationPanel, SelectionActionBar, SelectionClearAction, BusinessActionTooltip, useBusinessTableRecordOpen } from '../components/business-list/BusinessListLayout.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { listBusinessProgress } from '../api/businessProgressApi.mjs'
import { loadDocumentGalleryProducts } from '../api/documentProductGalleryApi.mjs'
import AppTable from '@/common/components/table/AppTable.jsx'
import { applyBusinessServerColumnSorters, readBusinessServerTableSort } from '../utils/moduleTableColumns.mjs'
import WorkflowTaskPagination from '../components/workflow/WorkflowTaskPagination.jsx'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'
import {
  progressAttention, progressQueryFromURL,
  resolveProgressSort,
  progressExtraFilters,
  progressFilterCount,
  progressFilterReset,
  withProgressFilters,
} from '../utils/businessProgress.mjs'

import BusinessProgressFilterFields, {
  ProgressDueFilters,
  ProgressBlockedFilter,
  ProgressDeliveryFilters,
} from '../components/business-visualizations/BusinessProgressFilters.jsx'
import { progressDeliveryColumns } from '../components/business-visualizations/ProgressDeliveryLines.jsx'
import { Dwell } from '../components/business-visualizations/DeliverySignals.jsx'
import { BusinessProgressSort } from '@/common/consts/statuses.generated.mjs'
import BusinessProgressDrawer from '../components/business-visualizations/BusinessProgressDrawer.jsx'
import { getWorkflowWorkbenchRoleKeys } from '../utils/workflowDashboardStats.mjs'
import { defaultProgressView, progressBoardAccess, progressBoardViews, progressTaskNavigation, scopeProgressBoardQuery } from '../utils/progressBoardAccess.mjs'
import SalesDeliveryWorkspace from '../components/sales-orders/SalesDeliveryWorkspace.jsx'
import { useSalesDeliveryWorkspace } from '../components/sales-orders/useSalesDeliveryWorkspace.js'
import {
  ProgressIdentity,
  ProgressDue,
  ProgressOrderDelivery,
  ProgressDelivery,
  ProgressAttention,
} from '../components/business-visualizations/ProgressCompactContent.jsx'
import AnchoredControlPopover, { FilterPopoverButton } from '@/common/components/overlay/AnchoredControlPopover.jsx'
import BusinessFilterPopoverContent from '../components/business-list/BusinessFilterPopoverContent.jsx'
import '../styles/app/progress-board.css'

const progressSortFields = {
  order_no: BusinessProgressSort.ORDER_NO,
  due_date: BusinessProgressSort.DUE_DATE,
  product: BusinessProgressSort.PRODUCT,
  remaining_quantity: BusinessProgressSort.REMAINING,
  completed_quantity: BusinessProgressSort.COMPLETED,
}

export default function BusinessDashboardPage() {
  const outlet = useOutletContext()
  const adminProfile = outlet?.adminProfile || null
  const navigate = useBusinessNavigate()
  const location = useLocation()
  const actionRef = useRef(null)
  const restoreAction = useCallback((key) => {
    requestAnimationFrame(() => {
      const bar = actionRef.current
      const target = bar?.querySelector(`[role="group"] button[data-business-action-key="${key}"]:not(:disabled)`)
      const fallback = bar?.querySelector('button[aria-label^="更多操作"]') ||
        listRef.current?.querySelector('input[type="radio"]:checked') || listRef.current
      const button = target?.getClientRects().length ? target : fallback
      button?.focus({ preventScroll: true })
    })
  }, [])
  const pendingProgressReturn = useRef(location.state?.progressReturn)
  const [params, setSearchParams, readParams] = usePaneSearchParams()
  const setParams = useCallback(
    (next, options) => setSearchParams(next, { state: { ...location.state, progressReturn: undefined }, ...options }),
    [setSearchParams, location.state]
  )
  const boardAccess = useMemo(() => progressBoardAccess(adminProfile), [adminProfile])
  const deliveryWorkspace = useSalesDeliveryWorkspace(adminProfile, boardAccess.sales)
  const { openProgress: openDeliveryProgress, close: closeDeliveryProgress } = deliveryWorkspace
  const views = progressBoardViews(boardAccess)
  const selectedView = params.get('view')
  const roleKeys = getWorkflowWorkbenchRoleKeys(adminProfile || {})
  const view = views.find(({ value }) => value === selectedView)?.value || defaultProgressView(boardAccess, roleKeys.length === 1 ? roleKeys[0] : undefined)
  const listActive = view === 'orders' || view === 'production'
  const queryKey = JSON.stringify(scopeProgressBoardQuery(progressQueryFromURL(params), view, boardAccess))
  const query = useMemo(() => JSON.parse(queryKey), [queryKey])
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState(null)
  const listRef = useRef(null)
  const openProgressTask = progressTaskNavigation(outlet || {}, navigate, listRef)
  const viewQueries = useRef({})
  const deliveryQueries = useRef({})
  const begin = useLatestRequestCoordinator()
  const data =
    state?.key === queryKey && state?.profile === adminProfile
      ? state.data
      : null
  const access = data?.access
  const lines = view === 'orders' && query.display === 'lines'
  const [moreOpen, setMoreOpen] = useState(false)
  const filterTriggerRef = useRef(null)
  const filterPanelRef = useRef(null)
  const filterPanelId = React.useId()
  const closeFilters = () => {
    setMoreOpen(false)
    filterTriggerRef.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!moreOpen) return undefined
    const closeOnEscape = (event) => {
      if (event.defaultPrevented || event.key !== 'Escape') return
      event.preventDefault()
      setMoreOpen(false)
      filterTriggerRef.current?.focus()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [moreOpen])
  const update = useCallback(
    (changes) => {
      // Route rendering can lag behind the URL during consecutive filter actions.
      const previous = readParams()
      setParams(
        withProgressFilters(previous, {
          page: '',
          selected: '',
          view:
            progressQueryFromURL(previous).view ||
            view,
          ...changes,
        })
      )
      setSelection(null)
    },
    [readParams, setParams, view]
  )
  const changeView = (nextView) => {
    const previous = readParams()
    const keys = ['q', 'scope', 'due_status', 'blocked_only', 'unlinked_only', 'owner', 'owner_name', 'from', 'to', 'page', 'page_size', 'selected', 'display', 'delivery_status', 'sales_order_id', 'customer_id', 'sort_by', 'sort_direction']
    const previousView = progressQueryFromURL(previous).view || view
    if (previousView === 'orders' || previousView === 'production') {
      viewQueries.current[previousView] = Object.fromEntries(keys.filter((key) => previous.has(key)).map((key) => [key, previous.get(key)]))
    }
    keys.forEach((key) => previous.delete(key))
    for (const [key, value] of Object.entries(viewQueries.current[nextView] || {})) previous.set(key, value)
    previous.set('view', nextView)
    setParams(withProgressFilters(previous, {}))
    setSelection(null)
  }
  const openOrderLines = (row) => {
    // 逐款查阅只限定本单，避免总览里的日期、关键词或受阻条件过滤掉同单其他行。
    const orderListReturn = {
      adminID: adminProfile.id,
      rowID: row.id,
      search: location.search,
      scrollTop: listRef.current?.scrollTop || 0,
    }
    const next = withProgressFilters(new URLSearchParams(), {
      view: 'orders',
      display: 'lines',
      scope: 'all',
      sales_order_id: row.id,
      page_size: query.limit,
    })
    setParams(next, { state: { ...location.state, progressReturn: undefined, orderListReturn } })
    setSelection(null)
  }
  const changeDeliveryDisplay = (display) => {
    const origin = location.state?.orderListReturn
    if (display === 'orders' && origin?.adminID === adminProfile?.id && origin?.rowID === query.id && query.id) {
      pendingProgressReturn.current = origin
      setParams(new URLSearchParams(origin.search), {
        replace: true,
        state: { ...location.state, orderListReturn: undefined, progressReturn: undefined },
      })
      setSelection(null)
      return
    }
    const previous = readParams()
    const current = previous.get('display') === 'lines' ? 'lines' : 'orders'
    const keys = ['page', 'page_size', 'due_status', 'delivery_status', 'blocked_only', 'sort_by', 'sort_direction']
    deliveryQueries.current[current] = Object.fromEntries(keys.map((key) => [key, previous.get(key) || '']))
    const saved = deliveryQueries.current[display]
    update({
      page: saved?.page || '',
      page_size: saved?.page_size || '',
      sort_by: saved?.sort_by || '',
      sort_direction: saved?.sort_direction || '',
      display: display === 'lines' ? 'lines' : '',
      due_status: display === 'orders' ? saved?.due_status || '' : '',
      delivery_status: display === 'lines' ? saved?.delivery_status || '' : '',
      blocked_only: display === 'orders' ? saved?.blocked_only || '' : '',
    })
  }
  const progressSearch = {
    resetKey: query.view,
    value: query.keyword,
    onSearch: (keyword) => update({ q: keyword }),
  }
  const load = useCallback(async () => {
    const request = begin('business-progress')
    if (!listActive || !adminProfile?.id) {
      setLoading(false)
      request.finish()
      return false
    }
    setLoading(true)
    setError('')
    try {
      const result = await listBusinessProgress(query, {
        signal: request.signal,
      })
      if (!request.isCurrent()) return false
      setState({ key: queryKey, profile: adminProfile, data: result })
      return true
    } catch (failure) {
      if (request.isCurrent()) {
        setState(null)
        setError(getActionErrorMessage(failure, '查询业务进度'))
      }
      return false
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [adminProfile, begin, listActive, query, queryKey])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (data?.total > 0 && query.offset >= data.total) {
      update({ page: Math.ceil(data.total / query.limit) })
    }
  }, [data, query.offset, query.limit, update])
  useEffect(() => {
    if (listActive) {
      return outlet?.registerPageRefresh?.(load)
    }
    return undefined
  }, [listActive, load, outlet])
  useEffect(() => {
    setSelection(null)
    viewQueries.current = {}
    deliveryQueries.current = {}
  }, [adminProfile])
  const selectRow = useCallback((row) => {
    const next = readParams()
    if (row) next.set('selected', `${row.line ? 'line' : row.view}:${row.id}`)
    else next.delete('selected')
    setParams(next, { replace: true })
    // 同一订单的逐款切换沿用同一份详情，跨单选择立即解除原详情。
    setSelection((current) => current && row?.line && current.lineID && current.id === row.line.sales_order_id
      ? { ...current, lineID: row.id, section: 'lines', detailScroll: undefined }
      : null)
    closeDeliveryProgress()
  }, [readParams, setParams, closeDeliveryProgress])
  const openDetail = useCallback(
    (row, section = null) => {
      // A filter click can update the URL before the row renders with the new query.
      const next = readParams()
      next.set('selected', `${row.line ? 'line' : row.view}:${row.id}`)
      setParams(next, { replace: true })
      if (boardAccess.scopedDelivery && row.view === 'orders') {
        openDeliveryProgress(row.line?.sales_order_id || row.id)
        return
      }
      // 展开后列表可能由表格改排为卡片，只有首次进入时的滚动值对应全宽列表。
      const listScrollTop = listRef.current?.scrollTop
      setSelection((current) => ({
        listScrollTop: current ? undefined : listScrollTop,
        id: row.line?.sales_order_id || row.id,
        lineID: row.line ? row.id : undefined,
        view: row.view,
        orderNo: row.order_no,
        section,
        triggerKey: section === 'tasks' ? 'progress-tasks' : row.view === 'production' && section === 'lines' ? 'progress-lines' : 'progress-details',
        fromPendingTasks: section === 'tasks',
        taskQuery: section === 'tasks' ? { status: 'open' } : undefined,
        profile: adminProfile,
      }))
    },
    [adminProfile, boardAccess.scopedDelivery, openDeliveryProgress, readParams, setParams]
  )
  const filterCount = progressFilterCount(query)
  const filterCounts = loading ? undefined : data?.counts
  const filterQuery = { ...query, view }
  const extraFilters = progressExtraFilters(query)
  const hasFilters = query.id || query.keyword || filterCount > 0 || query.due_status !== 'all' ||
    lines && query.delivery_status !== 'all' || query.blocked_only
  const selectedRow =
    data?.rows.find(
      (row) => `${row.line ? 'line' : row.view}:${row.id}` === params.get('selected')
    ) || null
  const selectedKey = params.get('selected')
  const selectedID = selectedRow?.id
  useEffect(() => {
    if (data && !loading && selectedKey && !selectedRow) selectRow(null)
  }, [data, loading, selectedKey, selectedRow, selectRow])
  useEffect(() => {
    const saved = pendingProgressReturn.current
    if (data && saved && saved.adminID === adminProfile?.id) {
      pendingProgressReturn.current = null
      if (listRef.current) listRef.current.scrollTop = saved.scrollTop
      if (saved.rowID === selectedID && saved.detail && saved.detail.view === view &&
        saved.detail.id === (selectedRow?.line?.sales_order_id || selectedID)) setSelection({ ...saved.detail, profile: adminProfile })
      else restoreAction(saved.search != null ? 'progress-products' : saved.triggerKey || 'progress-tasks')
      return
    }
    if (
      selectedKey &&
      selectedID &&
      window.matchMedia('(min-width: 901px)').matches
    ) {
      listRef.current
        ?.querySelector(`[data-progress-${lines ? 'line' : 'order'}-id="${selectedID}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedKey, selectedID, lines, data, adminProfile, restoreAction, view, selectedRow])
  const closeDetail = () => {
    const list = listRef.current
    const top = selection?.listScrollTop
    restoreAction(selection?.triggerKey || 'progress-details')
    setSelection(null)
    if (list && top != null) {
      // 右栏在收起时先恢复入口焦点；卡片底部的按钮可能把原先查看的交期滚出视口。
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (list === listRef.current) list.scrollTop = top
      }))
    }
    if (location.state?.progressReturn?.detail) {
      setParams((previous) => previous, { replace: true })
    }
  }
  const openTaskFromDetail = (taskID, context) => {
    const { profile: _profile, ...detail } = selection
    openProgressTask(taskID, { rowID: selectedID, orderNo: detail.orderNo, detail: { ...detail, ...context } })
  }
  const columns = lines ? progressDeliveryColumns(data?.snapshot_at, !boardAccess.scopedDelivery) : [
    {
      title: view === 'orders' ? '订单与产品' : '生产单与产品',
      dataIndex: 'order_no',
      width: view === 'orders' ? '29%' : '28%',
      className: 'erp-progress-identity-cell',
      render: (_, row) => <ProgressIdentity sourceID={row.id} row={row} showStatus={view === 'orders' ? row.status !== 'active' : row.status !== 'RELEASED'} loadGalleryProducts={loadDocumentGalleryProducts} />,
    },
    {
      title: view === 'orders' ? '交期' : '计划结束',
      dataIndex: 'due_date',
      width: view === 'orders' ? 'max(132px, 14%)' : '13%',
      className: 'erp-progress-due-cell',
      render: (_, row) => <ProgressDue row={row} snapshotAt={data.snapshot_at} />,
    },
    ...(view === 'orders' ? [{
      title: '交付进度 按待交量',
      dataIndex: 'remaining_quantity',
      className: 'erp-progress-delivery-cell',
      render: (_, row) => <ProgressOrderDelivery row={row} />,
    }] : [
      {
        title: '当前工序',
        dataIndex: 'current_operation',
        width: '13%',
        className: 'erp-progress-operation-cell',
        render: (operation, row) => {
          const longest = row.outsourcing?.reduce((oldest, flow) =>
            flow.dwell_hours > (oldest?.dwell_hours ?? -1) ? flow : oldest, null)
          return (
            <>
              {operation ? (row.operation_count > 1 ? `${operation} 等 ${row.operation_count} 道` : operation) : '—'}
              {longest && <div>外发 <Dwell record={longest} /></div>}
            </>
          )
        },
      },
      {
        title: '有效完工 / 计划',
        dataIndex: 'completed_quantity',
        className: 'erp-progress-delivery-cell',
        render: (_, row) => <ProgressDelivery row={row} showLabel={false} showProgress />,
      },
    ]),
    {
      title: '当前事项与办理人',
      dataIndex: 'attention_task',
      width: view === 'orders' ? '25%' : '23%',
      className: 'erp-progress-attention-cell',
      render: (_, row) => (
        <ProgressAttention
          row={row}
          access={access}
          showOwnerWithoutTasks={false}
          showReason={false}
        />
      ),
    },
  ]
  const rowSelection = {
    type: 'radio',
    selectedRowKeys: selectedRow ? [selectedID] : [],
    getCheckboxProps: (row) => ({ disabled: loading, 'aria-label': `选择 ${row.order_no}${row.line ? ` 第 ${row.line.line_no} 行` : ''}` }),
    onChange: (_, rows) => selectRow(rows[0]),
  }
  const openPrimary = (row) => openDetail(row, lines ? 'lines' : null)
  const recordOpen = useBusinessTableRecordOpen({
    dataSource: data?.rows || [],
rowKey: 'id',
rowSelection,
    onOpenRecord: loading ? undefined : openPrimary,
    onRow: (row) => ({
      className: `erp-progress-row${lines ? ' erp-progress-line-row' : ''}${row.id === selectedID ? ' is-selected' : ''}`,
      [lines ? 'data-progress-line-id' : 'data-progress-order-id']: row.id,
    }),
  })
  const attention = progressAttention(selectedRow || {}, access)
  const blocked = loading ? '正在读取进度' : !selectedRow ? '请先选择一条记录' : ''
  const showTasks = Boolean(!lines && access?.tasks && openProgressTask)
  const openTasks = () => {
    if (attention.taskID) openProgressTask(attention.taskID, { rowID: selectedID, orderNo: selectedRow.order_no })
    else openDetail(selectedRow, 'tasks')
  }
  const action = (key, label, run, reason) => (
    <BusinessActionTooltip key={key} disabled={Boolean(blocked || reason)} disabledReason={blocked || reason}>
      <Button
        size="small"
        data-business-action-role="view"
        data-business-action-key={key}
        disabled={Boolean(blocked || reason)}
        onClick={run}
      >{label}
      </Button>
    </BusinessActionTooltip>
  )
  const changeSort = (_, filters, sorter, { action }) => {
    if (action !== 'sort') return
    const requested = readBusinessServerTableSort(sorter, progressSortFields)
    const sort = resolveProgressSort(query, progressQueryFromURL(readParams()), requested)
    update(sort || { sort_by: '', sort_direction: '' })
  }
  return (
    <section
      className="erp-progress-board"
      data-table-scroll-scope
      aria-label="交付进度"
    >
      <PageHeaderCard
        compact
        title="交付进度"
        viewSwitch={views.length > 1 && (
          <SlidingTabList
            aria-label="进度查看方式"
            value={view}
            onChange={changeView}
            options={views.map((tab) => ({
              ...tab,
              disabled: tab.value === 'orders' && access?.sales === false ||
                tab.value === 'production' && access?.production === false,
            }))}
          />
        )}
      />
      {listActive && (
        <BusinessOperationPanel
          compact
          commandSummary={(
            <div className="erp-progress-controls">
              {Boolean(query.id) && (
                <div className="erp-progress-order-context">
                  <Tag closable onClose={() => update({ sales_order_id: '' })}>
                    {data?.rows[0]?.order_no ? `订单：${data.rows[0].order_no}` : '仅看本单'}
                  </Tag>
                </div>
              )}
              <div className={`erp-progress-toolbar${lines ? ' erp-progress-toolbar--delivery' : ''}`}>
                {lines && !boardAccess.scopedDelivery && (
                  <Button aria-label="返回订单交付" icon={<ArrowLeftOutlined aria-hidden />} onClick={() => changeDeliveryDisplay('orders')}>
                    返回订单交付
                  </Button>
                )}
                {!lines && (
                  <div className="erp-progress-metric-row" role="group" aria-label="进度快捷筛选">
                    <ProgressDueFilters compact query={filterQuery} counts={filterCounts} onChange={update} />
                    {view === 'orders' && query.scope !== 'ended' && (
                      <FixedFilterPicker
                        label="交期预警"
                        emptyLabel="全部预警"
                        value={['overdue_blocked', 'buffer_warning', 'change_pending'].includes(query.due_status) ? query.due_status : undefined}
                        options={[
                          { label: '逾期 / 进度受阻', value: 'overdue_blocked' },
                          { label: '缓冲预警', value: 'buffer_warning' },
                          { label: '改期待审', value: 'change_pending' },
                        ]}
                        onChange={(value) => update({ due_status: value || 'all' })}
                      />
                    )}
                    <ProgressBlockedFilter compact query={filterQuery} counts={filterCounts} taskAccess={access?.tasks} onChange={update} />
                  </div>
                )}
                <div className="erp-progress-query">
                  <div className="erp-progress-lookup">
                    <SearchInput
                      className="erp-progress-search"
                      aria-label="搜索订单、客户或产品"
                      placeholder="搜单号、客户、产品"
                      {...progressSearch}
                      allowClear
                      maxLength={100}
                    />
                    <AnchoredControlPopover
                      trigger="click"
                      open={moreOpen}
                      onOpenChange={setMoreOpen}
                      placement="bottomRight"
                      classNames={{ root: 'erp-business-filter-popover' }}
                      afterOpenChange={(visible) => {
                        if (visible && [filterTriggerRef.current, document.body].includes(document.activeElement)) {
                          filterPanelRef.current?.focus({ preventScroll: true })
                        }
                      }}
                      content={
                        <BusinessFilterPopoverContent
                          id={filterPanelId}
                          panelRef={filterPanelRef}
                          triggerRef={filterTriggerRef}
                          open={moreOpen}
                          label="筛选进度"
                          onDismiss={closeFilters}
                          onClear={() => update(progressFilterReset(query))}
                          clearDisabled={!filterCount}
                        >
                          {view === 'orders' && !boardAccess.scopedDelivery && !lines && (
                            <Button
                              className="erp-icon-action"
                              icon={recordActionIcons.filter}
                              onClick={() => {
                                closeFilters()
                                changeDeliveryDisplay('lines')
                              }}
                            >
                              按产品筛选交付
                            </Button>
                          )}
                          <BusinessProgressFilterFields
                            adminProfile={adminProfile}
                            query={filterQuery}
                            counts={filterCounts}
                            taskAccess={access?.tasks}
                            allowOwnerFilter={!boardAccess.scopedDelivery}
                            open={moreOpen}
                            onChange={update}
                          />
                        </BusinessFilterPopoverContent>
                      }
                    >
                      <FilterPopoverButton
                        ref={filterTriggerRef}
                        count={filterCount}
                        aria-controls={moreOpen ? filterPanelId : undefined}
                        aria-expanded={moreOpen}
                        aria-label={filterCount ? `筛选进度，已应用 ${filterCount} 项` : '筛选进度'}
                      />
                    </AnchoredControlPopover>
                    <SupplementalHelp
                      label="进度计算"
                      aria-label="查看进度计算说明"
                      title="进度如何计算"
                      content={
                        <div className="erp-progress-help">
                          <p>
                            <strong>出货进度</strong>按已实际出货数量计算，取消的出货不计入。不同单位分开查看。
                          </p>
                          <p>
                            <strong>领料进度</strong>按计划用量与已登记领料核对，不代表库存齐套。
                          </p>
                          <p>
                            <strong>生产与质检</strong>展示批次状态，有效完工会扣除已登记返工量。
                          </p>
                          <p>
                            <strong>筛选计数</strong>
                            表示保留其他条件时，选择该项可查到的记录数；交期与任务受阻可以组合。筛选数量只统计额外条件；搜索词、已逾期、7天内和受阻快捷项不重复计数，清空筛选时保留。关联任务仅包含当前账号可见内容。
                          </p>
                        </div>
                      }
                    />
                  </div>
                  {lines && <ProgressDeliveryFilters query={filterQuery} counts={filterCounts} onChange={update} />}
                </div>
              </div>
              {extraFilters.length > 0 ? (
                <div className="erp-progress-active-filters">
                  {extraFilters.map((item) => (
                    <Tag key={item.key} closable onClose={() => update(item.clear)}>
                      {item.label}
                    </Tag>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        >
          {!error && (
            <div ref={actionRef}>
              <SelectionActionBar embedded selectedCount={selectedRow ? 1 : 0} selectedLabel={selectedRow?.line ? `${selectedRow.order_no} · 第 ${selectedRow.line.line_no} 行` : selectedRow?.order_no}>
                <SelectionClearAction selectedCount={selectedRow ? 1 : 0} onClear={() => selectRow(null)} />
                {action('progress-details', view === 'orders' ? '查看交付详情' : '查看生产进度', () => openPrimary(selectedRow))}
                {view === 'orders' && !lines && action('progress-products', '查看逐款明细', () => openOrderLines(selectedRow), selectedRow?.ordered_quantity != null && !(selectedRow.product_count > 1) && '单款订单可直接查看交付详情')}
                {view === 'production' && action('progress-lines', '查看产品明细', () => openDetail(selectedRow, 'lines'))}
                {showTasks && action('progress-tasks', '查看关联任务', openTasks, !attention.taskCount && '当前没有可见待办')}
              </SelectionActionBar>
            </div>
          )}
        </BusinessOperationPanel>
      )}
      {!listActive ? (
        <Empty description="当前账号没有可查看的进度视图" />
      ) : error ? (
        <Alert
          className="erp-progress-error"
          type="error"
          showIcon
          message={error}
          description="未显示旧结果，请重试或调整查询范围。"
          action={
            <Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={load} aria-label="重试">
              重试
            </Button>
          }
        />
      ) : (
        <section
          className="erp-progress-list-panel"
          aria-busy={loading}
          aria-label={view === 'orders' ? '订单交付进度' : '生产进度'}
        >
          <div
            className="erp-progress-list"
            data-business-record-table=""
            ref={listRef}
            tabIndex={-1}
            onClickCapture={recordOpen.onClickCapture}
            onDoubleClickCapture={recordOpen.onDoubleClickCapture}
          >
            <AppTable
              className={`erp-progress-table${lines ? ' erp-progress-table--delivery' : ''}`}
              scrollToolbar
              aria-label={lines ? '交付明细' : view === 'orders' ? '订单交付紧凑总览' : '生产执行紧凑总览'}
              rowKey="id"
              size="small"
              tableLayout="fixed"
              pagination={false}
              loading={loading}
              locale={{ emptyText: hasFilters ? '没有符合条件的记录' : '当前范围暂无记录' }}
              dataSource={data?.rows || []}
              columns={applyBusinessServerColumnSorters(columns.map((column) => ({
                ...column,
                onCell: () => ({
                  'data-label': !lines && ['order_no', 'attention_task'].includes(column.dataIndex)
                    ? undefined
                    : column.dataIndex === 'remaining_quantity' && !lines ? '交付进度' : column.title,
                }),
              })), progressSortFields, query)}
              onChange={changeSort}
              rowSelection={rowSelection}
              onRow={recordOpen.onRow}
            />
          </div>
          <WorkflowTaskPagination
            recordLabel="进度"
            unit="条"
            total={data?.total ?? 0}
            current={query.offset / query.limit + 1}
            pageSize={query.limit}
            loading={loading}
            onChange={(page, size) => update({ page, page_size: size })}
          />
        </section>
      )}
      <BusinessProgressDrawer
        selection={selection?.profile === adminProfile && selection.view === view &&
          (selection.lineID || selection.id) === selectedID && (!selection.fromPendingTasks || showTasks) ? selection : null}
        listedRow={lines ? null : selectedRow}
        onClose={closeDetail}
        adminProfile={adminProfile}
        onOpenTask={openProgressTask ? openTaskFromDetail : undefined}
        canReadProduction={boardAccess.production}
      />
      <SalesDeliveryWorkspace workspace={deliveryWorkspace} />
    </section>
  )
}
