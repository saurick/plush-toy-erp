import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Tag } from 'antd'
import {
  ArrowLeftOutlined,
} from '@ant-design/icons'
import {
  useLocation,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from 'react-router-dom'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { listBusinessProgress } from '../api/businessProgressApi.mjs'
import { loadDocumentGalleryProducts } from '../api/documentProductGalleryApi.mjs'
import AppTable from '@/common/components/table/AppTable.jsx'
import { applyBusinessServerColumnSorters, readBusinessServerTableSort } from '../utils/moduleTableColumns.mjs'
import WorkflowTaskPagination from '../components/workflow/WorkflowTaskPagination.jsx'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import { canOpenRelatedDocumentPath } from '../utils/relatedDocumentNavigation.mjs'
import { effectiveSessionAllowsPage } from '../utils/adminProfileSync.mjs'
import { openWorkflowTaskRow } from '../utils/workflowTaskEntry.mjs'
import {
  progressQueryFromURL,
  progressExtraFilters,
  progressFilterCount,
  progressFilterReset,
  withProgressFilters,
} from '../utils/businessProgress.mjs'
import useBusinessStatistics from '../components/business-visualizations/useBusinessStatistics.jsx'
import BusinessProgressFilterFields, {
  ProgressDueFilters,
  ProgressBlockedFilter,
  ProgressDeliveryFilters,
} from '../components/business-visualizations/BusinessProgressFilters.jsx'
import { progressDeliveryColumns } from '../components/business-visualizations/ProgressDeliveryLines.jsx'
import { BusinessProgressSort } from '@/common/consts/statuses.generated.mjs'
import BusinessProgressDrawer from '../components/business-visualizations/BusinessProgressDrawer.jsx'
import { getWorkflowWorkbenchRoleKeys } from '../utils/workflowDashboardStats.mjs'
import { defaultProgressView, progressBoardAccess, progressBoardViews, scopeProgressBoardQuery } from '../utils/progressBoardAccess.mjs'
import SalesDeliveryWorkspace from '../components/sales-orders/SalesDeliveryWorkspace.jsx'
import { useSalesDeliveryWorkspace } from '../components/sales-orders/useSalesDeliveryWorkspace.js'
import {
  ProgressIdentity,
  ProgressDocumentStatus,
  ProgressDue,
  ProgressOrderDelivery,
  ProgressDelivery,
  ProgressAttention,
} from '../components/business-visualizations/ProgressCompactContent.jsx'
import { PageHeaderCard } from '../components/business-list/BusinessListLayout.jsx'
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
  const navigate = useNavigate()
  const location = useLocation()
  const pendingProgressReturn = useRef(location.state?.progressReturn)
  const [params, setSearchParams] = useSearchParams()
  const setParams = useCallback(
    (next, options) => setSearchParams(next, { state: { ...location.state, progressReturn: undefined }, ...options }),
    [setSearchParams, location.state]
  )
  const boardAccess = useMemo(() => progressBoardAccess(adminProfile), [adminProfile])
  const deliveryWorkspace = useSalesDeliveryWorkspace(adminProfile, boardAccess.sales)
  const openDeliveryProgress = deliveryWorkspace.openProgress
  const views = progressBoardViews(boardAccess)
  const selectedView = params.get('view')
  const roleKeys = getWorkflowWorkbenchRoleKeys(adminProfile || {})
  const view = views.find(({ value }) => value === selectedView)?.value || defaultProgressView(boardAccess, roleKeys.length === 1 ? roleKeys[0] : undefined)
  const statisticsActive = view === 'statistics'
  const listActive = view === 'orders' || view === 'production'
  const queryKey = JSON.stringify(scopeProgressBoardQuery(progressQueryFromURL(params), view, boardAccess))
  const query = useMemo(() => JSON.parse(queryKey), [queryKey])
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState(null)
  const listRef = useRef(null)
  const openProgressTask = (taskID, { rowID, orderNo, detail }) => {
    const historyState = window.history.state
    const progressReturn = {
      adminID: adminProfile.id,
      scrollTop: listRef.current?.scrollTop || 0,
      rowID,
      detail,
    }
    window.history.replaceState({ ...historyState, usr: { ...historyState?.usr, progressReturn } }, '')
    navigate(`/erp/task-board?task_id=${taskID}`, {
      state: { progressOrigin: { adminID: adminProfile.id, orderNo, fromDetail: Boolean(detail), index: historyState?.idx } },
    })
  }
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
      const previous = new URLSearchParams(window.location.search)
      setParams(
        withProgressFilters(previous, {
          page: '',
          selected: '',
          view:
            progressQueryFromURL(previous).view ||
            (view === 'statistics' ? '' : view),
          ...changes,
        })
      )
      setSelection(null)
    },
    [setParams, view]
  )
  const changeView = (nextView) => {
    const previous = new URLSearchParams(window.location.search)
    const keys = ['q', 'scope', 'due_status', 'blocked_only', 'unlinked_only', 'owner', 'owner_name', 'from', 'to', 'page', 'page_size', 'selected', 'display', 'delivery_status', 'sales_order_id', 'customer_id', 'sort_by', 'sort_direction']
    if (view === 'orders' || view === 'production') {
      viewQueries.current[view] = Object.fromEntries(keys.filter((key) => previous.has(key)).map((key) => [key, previous.get(key)]))
    } else if (view === 'statistics') {
      viewQueries.current.statistics = previous.get('display') === 'chart' ? { display: 'chart' } : {}
    }
    keys.forEach((key) => previous.delete(key))
    for (const [key, value] of Object.entries(viewQueries.current[nextView] || {})) previous.set(key, value)
    previous.set('view', nextView)
    setParams(nextView === 'statistics' ? previous : withProgressFilters(previous, {}))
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
    const previous = new URLSearchParams(window.location.search)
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
  const openDetail = useCallback(
    (row, section = null) => {
      // A filter click can update the URL before the row renders with the new query.
      const next = new URLSearchParams(window.location.search)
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
        fromPendingTasks: section === 'tasks',
        taskQuery: section === 'tasks' ? { status: 'open' } : undefined,
        profile: adminProfile,
      }))
    },
    [adminProfile, boardAccess.scopedDelivery, openDeliveryProgress, setParams]
  )
  const canOpen = useCallback(
    (path) => {
      if (path.startsWith('/erp/task-board')) {
        return (
          (adminProfile?.is_super_admin ||
            outlet?.allowedMenuPaths?.includes('/erp/task-board')) &&
          effectiveSessionAllowsPage(adminProfile, 'task-board', {
            isLocalDev: false,
            isSuperAdmin: adminProfile?.is_super_admin === true,
          })
        )
      }
      return canOpenRelatedDocumentPath({
        path,
        adminProfile,
        allowedMenuPaths: outlet?.allowedMenuPaths,
      })
    },
    [adminProfile, outlet?.allowedMenuPaths]
  )
  const canOpenTasks = canOpen('/erp/task-board')
  const statistics = useBusinessStatistics({
    active: statisticsActive,
    adminProfile,
    outlet,
    params,
    setParams,
    onOpenOrder: openDetail,
    canOpen,
    navigate,
  })
  const filterCount = progressFilterCount(query)
  const statusLabel = view === 'orders' ? '订单状态' : '生产单状态'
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
    const saved = pendingProgressReturn.current
    if (data && saved?.adminID === adminProfile?.id) {
      pendingProgressReturn.current = null
      if (listRef.current) listRef.current.scrollTop = saved.scrollTop
      if (saved.rowID) {
        const row = listRef.current?.querySelector(`[data-progress-${lines ? 'line' : 'order'}-id="${Number(saved.rowID)}"]`)
        const taskEntry = !saved.detail || saved.detail.fromPendingTasks
        const trigger = saved.search != null
          ? row?.querySelector('[data-progress-products]')
          : (taskEntry && row?.querySelector('.erp-progress-task-entry')) || row?.querySelector('.erp-progress-row-open')
        trigger?.focus({ preventScroll: true })
      }
      if (saved.detail) setSelection({ ...saved.detail, profile: adminProfile })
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
  }, [selectedKey, selectedID, lines, data, adminProfile])
  const closeDetail = () => {
    const list = listRef.current
    const top = selection?.listScrollTop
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
  const columns = lines ? progressDeliveryColumns(data?.snapshot_at, openDetail) : [
    {
      title: view === 'orders' ? '订单 / 产品' : '生产单 / 产品',
      dataIndex: 'order_no',
      width: '23%',
      className: 'erp-progress-identity-cell',
      render: (_, row) => <ProgressIdentity row={row} showStatus={false} loadGalleryProducts={loadDocumentGalleryProducts} onOpen={() => openDetail(row)} />,
    },
    {
      title: statusLabel,
      dataIndex: 'status',
      width: 104,
      className: 'erp-progress-status-cell',
      render: (status) => <ProgressDocumentStatus status={status} />,
    },
    {
      title: view === 'orders' ? '交期' : '计划结束',
      dataIndex: 'due_date',
      width: '12%',
      className: 'erp-progress-due-cell',
      render: (_, row) => <ProgressDue row={row} snapshotAt={data.snapshot_at} />,
    },
    ...(view === 'orders' ? [{
      title: '交付进度 按待交量',
      dataIndex: 'remaining_quantity',
      className: 'erp-progress-delivery-cell',
      render: (_, row) => <ProgressOrderDelivery row={row} onOpenDetails={() => openOrderLines(row)} />,
    }] : [
      {
        title: '当前工序',
        dataIndex: 'current_operation',
        render: (operation) => operation || '—',
      },
      {
        title: '有效完工 / 计划',
        dataIndex: 'completed_quantity',
        render: (_, row) => <ProgressDelivery row={row} showLabel={false} showProgress onOpenDetails={() => openDetail(row, 'lines')} />,
      },
    ]),
    {
      title: '当前关注 / 处理人',
      dataIndex: 'attention_task',
      width: '20%',
      className: 'erp-progress-attention-cell',
      render: (_, row) => (
        <ProgressAttention
          row={row}
          access={access}
          showOwnerWithoutTasks={false}
          onOpenTask={canOpenTasks ? (taskID) => {
            if (taskID) openProgressTask(taskID, { rowID: row.id, orderNo: row.order_no })
            else openDetail(row, 'tasks')
          } : undefined}
        />
      ),
    },
  ]
  const changeSort = (_, filters, sorter) => {
    const sort = readBusinessServerTableSort(sorter, progressSortFields)
    update(sort || { sort_by: '', sort_direction: '' })
  }
  return (
    <section
      className={`erp-progress-board${statisticsActive ? ' erp-progress-board--statistics' : ''}`}
      aria-label="进度看板"
    >
      <PageHeaderCard
        compact
        title="进度看板"
        viewSwitch={views.length > 1 && (
          <SlidingTabList
            aria-label="进度查看方式"
            value={view}
            onChange={changeView}
            options={views.map((tab) => ({
              ...tab,
              disabled: tab.value === 'orders' && access?.sales === false ||
                tab.value === 'production' && access?.production === false ||
                tab.value === 'statistics' && !statistics.canUse,
            }))}
          />
        )}
      />
      {listActive && (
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
              <Button aria-label="返回订单交付" icon={<ArrowLeftOutlined aria-hidden />} onClick={() => changeDeliveryDisplay('orders')}>返回订单交付</Button>
            )}
            {!lines && (
              <div
                className="erp-progress-metric-row"
                role="group"
                aria-label="进度快捷筛选"
              >
                <ProgressDueFilters
                  compact
                  query={filterQuery}
                  counts={filterCounts}
                  onChange={update}
                />
                <ProgressBlockedFilter
                  compact
                  query={filterQuery}
                  counts={filterCounts}
                  taskAccess={access?.tasks}
                  onChange={update}
                />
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
                        <Button onClick={() => { closeFilters(); changeDeliveryDisplay('lines') }}>按产品筛选交付</Button>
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
                    aria-label={
                      filterCount
                        ? `筛选进度，已应用 ${filterCount} 项`
                        : '筛选进度'
                    }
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
                        <strong>筛选计数</strong>表示保留其他条件时，选择该项可查到的记录数；交期与任务受阻可以组合。筛选数量只统计额外条件；搜索词、已逾期、7天内和受阻快捷项不重复计数，清空筛选时保留。关联任务仅包含当前账号可见内容。
                      </p>
                    </div>
                  }
                />
              </div>
              {lines && (
                <ProgressDeliveryFilters query={filterQuery} counts={filterCounts} onChange={update} />
              )}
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
      {statisticsActive ? (
        statistics.content
      ) : !listActive ? (
        <Empty description="当前账号没有可查看的进度视图" />
      ) : error ? (
        <Alert
          className="erp-progress-error"
          type="error"
          showIcon
          message={error}
          description="未显示旧结果，请重试或调整查询范围。"
          action={
            <Button onClick={load} aria-label="重试">
              重试
            </Button>
          }
        />
      ) : (
        <section
          className="erp-progress-list-panel"
          aria-busy={loading}
          aria-label={view === 'orders' ? '订单交付进度' : '生产执行进度'}
        >
          <div className="erp-progress-list" ref={listRef}>
            <AppTable
              className={`erp-progress-table${lines ? ' erp-progress-table--delivery' : ''}`}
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
              onRow={(row) => ({
                className: `erp-progress-row${lines ? ' erp-progress-line-row' : ''}${row.id === selectedID ? ' is-selected' : ''}`,
                [lines ? 'data-progress-line-id' : 'data-progress-order-id']: row.id,
                onClick: (event) => openWorkflowTaskRow(event, () => openDetail(row, lines ? 'lines' : null)),
              })}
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
        selection={selection?.profile === adminProfile ? selection : null}
        onClose={closeDetail}
        adminProfile={adminProfile}
        onOpenTask={canOpenTasks ? openTaskFromDetail : undefined}
        canReadProduction={boardAccess.production}
      />
      <SalesDeliveryWorkspace workspace={deliveryWorkspace} />
    </section>
  )
}
