import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Alert, Button, Spin } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import {
  isAuthFailureCode,
  isAdminSessionUnavailableCode,
  RpcErrorCode,
} from '@/common/consts/errorCodes'
import { listBusinessProgress } from '../../api/businessProgressApi.mjs'
import { loadDocumentGalleryProducts } from '../../api/documentProductGalleryApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator'
import BusinessProgressFilterFields, { ProgressDueFilters, ProgressBlockedFilter, ProgressDeliveryFilters, ProgressDeliverySwitch } from '../../components/business-visualizations/BusinessProgressFilters.jsx'
import BusinessProgressDrawer from '../../components/business-visualizations/BusinessProgressDrawer'
import useBusinessStatistics from '../../components/business-visualizations/useBusinessStatistics.jsx'
import SalesDeliveryWorkspace from '../../components/sales-orders/SalesDeliveryWorkspace.jsx'
import { useSalesDeliveryWorkspace } from '../../components/sales-orders/useSalesDeliveryWorkspace.js'
import { progressBoardViews, scopeProgressBoardQuery } from '../../utils/progressBoardAccess.mjs'
import { canOpenRelatedDocumentPath } from '../../utils/relatedDocumentNavigation.mjs'
import WorkflowTaskCard from '../../components/workflow/WorkflowTaskCard.jsx'
import { ProgressIdentity, ProgressDue, ProgressDelivery, ProgressAttention, ProgressDocumentNumber, ProgressLineProduct, ProgressLineRemaining, ProgressLineStatus } from '../../components/business-visualizations/ProgressCompactContent.jsx'
import {
  progressQueryFromURL,
  progressExtraFilters,
  progressAttention,
  PROGRESS_DELIVERY_STATUS_OPTIONS,
  PROGRESS_DUE_OPTIONS,
  progressFilterCount,
  progressFilterReset,
  withProgressFilters,
} from '../../utils/businessProgress.mjs'
import { getWorkflowTaskOwnerRoleLabel } from '../../utils/workflowTaskBoard.mjs'
import {
  mobileProgressDefaultView,
  mobileProgressTaskSummary,
  normalizeMobileProgressQuery,
  readMobileProgressState,
} from '../utils/mobileProgress.mjs'
import MobileTaskPullRefresh from './MobileTaskPullRefresh'
import MobileScrollEdge from './MobileScrollEdge.jsx'
import MobileFilterPopover from './MobileFilterPopover'
import MobileListSearch from '@/common/components/navigation/MobileListSearch'
import SearchMatch, { matchesSearchText } from '@/common/components/SearchMatch'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import { usePageLoadFeedback } from '../../components/PageLoadFeedback.jsx'
import '../../styles/app/progress-board.css'
import '../mobileProgress.css'

const roleLabel = (key) =>
  getWorkflowTaskOwnerRoleLabel({ owner_role_key: key })
const progressFilterSummary = (query) => progressExtraFilters(query).map(({ key, label }) => {
  if (key === 'scope') return `记录范围：${label}`
  if (key === 'due_status') return `交期：${label}`
  return label
})
const timeLabel = (value) =>
  value
    ? new Date(value).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''

export default function MobileProgressPanel({
  active,
  searchSuspended,
  searchRefreshKey,
  coveredByDetail,
  access,
  scopeKey,
  roleKey,
  adminProfile,
  onOpenTask,
  onOpenRelatedTasks,
}) {
  const initial = useRef(
    readMobileProgressState(
      window.history.state,
      scopeKey,
      mobileProgressDefaultView(roleKey, access)
    )
  ).current
  const [values, setValues] = useState(initial.query)
  const [statisticsParams, setStatisticsParams] = useState(() => new URLSearchParams(initial.statisticsQuery))
  const updateStatisticsParams = useCallback((updater) => setStatisticsParams(updater), [])
  const queriesRef = useRef(initial.queries)
  const [selection, setSelection] = useState(initial.selection)
  const [suppressDetailOpenMotion, setSuppressDetailOpenMotion] = useState(
    Boolean(initial.selection)
  )
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [loadMoreError, setLoadMoreError] = useState('')
  const [endReached, setEndReached] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchFiltersOpen, setSearchFiltersOpen] = useState(false)
  const [searchTarget, setSearchTarget] = useState(null)
  const filterTriggerRef = useRef(null)
  const scrollRef = useRef(null)
  const loadMoreRef = useRef(null)
  const loadMorePending = useRef(false)
  const restoreScroll = useRef(initial.scrollTop)
  const scrollHistoryTimer = useRef(null)
  const appliedSearchRefresh = useRef(searchRefreshKey)
  const begin = useLatestRequestCoordinator()
  const views = progressBoardViews(access)
  const view = views.some(({ value }) => value === values.view) ? values.view : mobileProgressDefaultView(roleKey, access)
  const viewingList = view === 'orders' || view === 'production'
  const listActive = (active || searchSuspended) && viewingList
  const deliveryWorkspace = useSalesDeliveryWorkspace(adminProfile, active && access.sales)
  const scopedOrderID = active && selection?.view === 'orders' && access.scopedDelivery ? selection.id : null
  const { openProgress, close: closeDelivery } = deliveryWorkspace
  useEffect(() => {
    if (scopedOrderID) openProgress(scopedOrderID)
    else closeDelivery()
  }, [scopedOrderID, openProgress, closeDelivery])
  const query = useMemo(
    () => scopeProgressBoardQuery(progressQueryFromURL(new URLSearchParams(values)), view, access),
    [access, values, view]
  )
  const queryKey = JSON.stringify(query)
  const lines = query.display === 'lines'
  const data =
    result?.key === queryKey && result?.scope === scopeKey ? result.data : null
  const hasMore = Boolean(data && !endReached && data.rows.length < data.total)
  const resultRef = useRef(result)
  resultRef.current = result
  const latest = useRef({ values, selection, statisticsParams })
  latest.current = { values, selection, statisticsParams }

  const remember = useCallback(
    (changes = {}) => {
      clearTimeout(scrollHistoryTimer.current)
      const current = window.history.state || {}
      const mobileProgress = {
        ...(current.mobileProgress?.scope === scopeKey ? current.mobileProgress : {}),
        scope: scopeKey,
        query: latest.current.values,
        queries: queriesRef.current,
        selection: latest.current.selection,
        statisticsQuery: latest.current.statisticsParams.toString(),
        scrollTop: restoreScroll.current ?? scrollRef.current?.scrollTop ?? 0,
        ...changes,
      }
      if (JSON.stringify(current.mobileProgress) === JSON.stringify(mobileProgress)) return
      window.history.replaceState(
        { ...current, mobileProgress },
        ''
      )
    },
    [scopeKey]
  )
  useEffect(() => {
    if (active) remember()
  }, [active, remember, values, selection, statisticsParams])
  useEffect(() => () => {
    clearTimeout(scrollHistoryTimer.current)
  }, [])
  useEffect(() => {
    if (!suppressDetailOpenMotion) return undefined
    const frame = requestAnimationFrame(() => {
      setSuppressDetailOpenMotion(false)
    })
    return () => cancelAnimationFrame(frame)
  }, [suppressDetailOpenMotion])
  useEffect(() => {
    if (!active) { setFiltersOpen(false) }
  }, [active])
  useEffect(() => {
    const pop = () => {
      clearTimeout(scrollHistoryTimer.current)
      const restored = readMobileProgressState(
        window.history.state,
        scopeKey,
        mobileProgressDefaultView(roleKey, access)
      )
      setSuppressDetailOpenMotion(Boolean(restored.selection))
      setSelection(restored.selection)
      queriesRef.current = restored.queries
      setValues((current) => JSON.stringify(current) === JSON.stringify(restored.query) ? current : restored.query)
      setStatisticsParams(new URLSearchParams(restored.statisticsQuery))
      restoreScroll.current = restored.scrollTop
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [access, roleKey, scopeKey])

  const update = (changes) => {
    const current = latest.current.values
    queriesRef.current[current.view] = current
    const switching = changes.view && changes.view !== current.view
    const next = normalizeMobileProgressQuery(
      switching ? queriesRef.current[changes.view] : withProgressFilters(current, changes),
      changes.view || mobileProgressDefaultView(roleKey, access)
    )
    queriesRef.current[next.view] = next
    latest.current = { ...latest.current, values: next }
    setValues(next)
    restoreScroll.current = 0
    scrollRef.current?.scrollTo({ top: 0 })
  }
  const load = useCallback(
    async ({ append = false, preserveLoaded = false } = {}) => {
      const { current } = resultRef
      const currentData =
        current?.key === queryKey && current?.scope === scopeKey
          ? current.data
          : null
      if (
        append &&
        (loadMorePending.current ||
          !currentData ||
          currentData.rows.length >= currentData.total)
      ) {
        return false
      }
      if (append) loadMorePending.current = true
      else loadMorePending.current = false
      const request = begin('mobile-progress')
      if (!listActive) {
        loadMorePending.current = false
        setLoading(false)
        setLoadingMore(false)
        request.finish()
        return false
      }
      if (append) setLoadingMore(true)
      else {
        setLoading(true)
        setLoadingMore(false)
        setError('')
        setEndReached(false)
      }
      setLoadMoreError('')
      try {
        const rows = append ? [...currentData.rows] : []
        const seen = new Set(rows.map((row) => row.id))
        const target = preserveLoaded ? currentData?.rows.length ?? 0 : 0
        let offset = rows.length
        let response
        let grew
        do {
          response = await listBusinessProgress({ ...query, offset }, { signal: request.signal })
          if (!request.isCurrent()) return false
          const previousCount = rows.length
          for (const row of response.rows) {
            if (seen.has(row.id)) continue
            seen.add(row.id)
            rows.push(row)
          }
          grew = rows.length > previousCount
          offset += response.rows.length
        } while (grew && rows.length < target && offset < response.total)
        setEndReached(!grew || offset >= response.total)
        setResult({ key: queryKey, scope: scopeKey, data: { ...response, rows } })
        return true
      } catch (failure) {
        if (request.isCurrent()) {
          const message = getActionErrorMessage(failure, '查询进度失败，请重试')
          const accessLost =
            isAuthFailureCode(failure?.code) ||
            isAdminSessionUnavailableCode(failure?.code) ||
            Number(failure?.code) === RpcErrorCode.PERMISSION_DENIED
          if (append && !accessLost) setLoadMoreError(message)
          else {
            if (!currentData || accessLost) setResult(null)
            setError(
              currentData && !accessLost
                ? `${message}，已保留上次数据`
                : message
            )
          }
        }
        return false
      } finally {
        if (append) loadMorePending.current = false
        if (request.isCurrent()) {
          if (append) setLoadingMore(false)
          else setLoading(false)
          request.finish()
        }
      }
    },
    [listActive, begin, query, queryKey, scopeKey]
  )
  const refresh = useCallback(() => load(), [load])
  const loadFeedback = usePageLoadFeedback({
    error: error || loadMoreError,
    retry: error ? refresh : () => load({ append: true }),
    enabled: listActive && !selection,
  })
  const loadMore = useCallback(() => {
    if (!active || loading || loadingMore || error || loadMoreError || !hasMore) {
      return Promise.resolve(false)
    }
    return load({ append: true })
  }, [active, error, hasMore, load, loadMoreError, loading, loadingMore])
  useEffect(() => {
    if (listActive && appliedSearchRefresh.current !== searchRefreshKey) {
      appliedSearchRefresh.current = searchRefreshKey
      load({ preserveLoaded: true })
    } else {
      refresh()
    }
    return () => {
      const request = begin('mobile-progress')
      request.finish()
    }
  }, [refresh, load, begin, listActive, searchRefreshKey])
  useEffect(() => {
    const root = scrollRef.current
    const target = loadMoreRef.current
    if (
      !active ||
      selection ||
      !hasMore ||
      loading ||
      loadingMore ||
      loadMoreError ||
      !root ||
      !target
    ) {
      return undefined
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) loadMore()
      },
      { root, rootMargin: '0px 0px 240px' }
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [
    active,
    hasMore,
    loadMore,
    loadMoreError,
    loading,
    loadingMore,
    selection,
  ])
  useLayoutEffect(() => {
    if (active && data && restoreScroll.current !== null && scrollRef.current) {
      scrollRef.current.scrollTop = restoreScroll.current
      const maxScroll = Math.max(
        0,
        scrollRef.current.scrollHeight - scrollRef.current.clientHeight
      )
      if (restoreScroll.current <= maxScroll || !hasMore) {
        restoreScroll.current = null
      }
    }
  }, [active, data, hasMore])

  const open = (row, section, sourceOrderNo) => {
    remember()
    setSuppressDetailOpenMotion(false)
    const next = { id: row.line?.sales_order_id || row.id, lineID: row.line ? row.id : undefined, view: row.view, orderNo: row.order_no, section: section ?? null, sourceOrderNo }
    window.history.pushState(
      {
        ...window.history.state,
        mobileProgress: {
          ...window.history.state.mobileProgress,
          selection: next,
          detailEntry: true,
        },
      },
      ''
    )
    setSelection(next)
  }
  const close = () => {
    if (window.history.state?.mobileProgress?.detailEntry) window.history.back()
    else setSelection(null)
  }
  const openProductionFromDetail = (record, context) => {
    latest.current.selection = { ...selection, ...context }
    open({ id: record.id, view: 'production', order_no: record.number }, null, selection.orderNo)
  }
  const openTaskFromDetail = (taskID, context) => {
    remember({ selection: { ...selection, ...context } })
    onOpenTask(taskID)
  }
  const counts = data?.counts
  const canReadStatisticsSource = useCallback((path) => canOpenRelatedDocumentPath({
    path,
    adminProfile,
    allowedMenuPaths: adminProfile?.menus?.map((menu) => menu.path),
  }), [adminProfile])
  const statistics = useBusinessStatistics({
    active: active && view === 'statistics' && access.global,
    adminProfile,
    params: statisticsParams,
    setParams: updateStatisticsParams,
    onOpenOrder: open,
    canOpen: canReadStatisticsSource,
    allowDocumentNavigation: false,
    mobileScrollRef: scrollRef,
  })
  const options = views.map((option) => ({
    ...option,
    disabled: option.value === 'orders' && data?.access.sales === false ||
      option.value === 'production' && data?.access.production === false ||
      option.value === 'statistics' && !statistics.canUse,
  }))
  const filterCount = progressFilterCount(query)
  const filterSummary = progressFilterSummary(query)
  const filtered = filterCount > 0 || query.due_status !== 'all' ||
    lines && query.delivery_status !== 'all' || query.blocked_only
  const filterCounts = loading ? undefined : counts
  const hasDeliverySwitch = query.view === 'orders' && !access.scopedDelivery
  const filters = viewingList ? (
    <MobileFilterPopover
      compact={!hasDeliverySwitch}
      contextLabel="进度"
      title="进度筛选"
      open={filtersOpen && active}
      onOpenChange={setFiltersOpen}
      count={filterCount}
      summary={filterSummary}
      triggerRef={filterTriggerRef}
      onReset={() => update(progressFilterReset(query))}
    >
      <BusinessProgressFilterFields
        adminProfile={adminProfile}
        compact
        query={query}
        counts={filterCounts}
        taskAccess={data?.access.tasks}
        onChange={update}
      />
    </MobileFilterPopover>
  ) : null
  const renderRow = (row, cardData, keyword = '') => {
    const ownerMatches = matchesSearchText(row.sales_owner, keyword)
    const matchedOwner = ownerMatches && (row.line || !progressAttention(row, cardData.access).detail?.includes(row.sales_owner))
    if (row.line) {
      return (
        <article key={row.id} className="mobile-progress-card">
          <WorkflowTaskCard
            className="mobile-progress-card-selection"
            contentClassName="mobile-progress-card-main"
            label={`查看 ${row.order_no} · ${row.product} · 第 ${row.line.line_no} 行进度`}
            onOpen={() => open(row, 'lines')}
          >
            <span className="mobile-progress-card-identity">
              <ProgressLineProduct row={row} />
              <ProgressLineStatus row={row} snapshotAt={cardData.snapshot_at} />
            </span>
            <span className="erp-progress-reference">
              <ProgressDocumentNumber number={row.order_no} />{' · '}
              <SearchMatch>{row.customer || '客户未填写'}</SearchMatch>
            </span>
            {matchedOwner && <span>业务负责人：<SearchMatch>{row.sales_owner}</SearchMatch></span>}
            <span>交付日期 {row.due_date || '未排交期'} · 剩余待交 <ProgressLineRemaining row={row} /></span>
            <ProgressDelivery row={row} showProgress />
          </WorkflowTaskCard>
        </article>
      )
    }
    const taskSummary = mobileProgressTaskSummary(row, roleLabel)
    const directTaskID = onOpenTask ? taskSummary.taskID : null
    return (
      <article key={row.id} className="mobile-progress-card">
        <WorkflowTaskCard
          className="mobile-progress-card-selection"
          contentClassName="mobile-progress-card-main"
          label={`查看 ${row.order_no} 进度`}
          onOpen={() => open(row)}
        >
          <span className="mobile-progress-card-identity">
            <ProgressIdentity row={row} loadGalleryProducts={loadDocumentGalleryProducts} />
            <ProgressDue row={row} snapshotAt={cardData.snapshot_at} />
          </span>
          {matchedOwner && <span>业务负责人：<SearchMatch>{row.sales_owner}</SearchMatch></span>}
          <ProgressDelivery
            row={row}
            onOpenDetails={() => open(row, 'lines')}
          />
        </WorkflowTaskCard>
        {cardData.access.tasks && row.open_tasks > 0 ? (
          <button
            type="button"
            className="mobile-progress-task-entry"
            aria-label={
              directTaskID
                ? `查看 ${row.order_no} 的${taskSummary.title}`
                : `查看 ${row.order_no} 的关联任务`
            }
            onClick={() => {
              if (directTaskID) {
                remember()
                onOpenTask(directTaskID)
              } else { remember(); onOpenRelatedTasks({ view: row.view, id: row.id, orderNo: row.order_no }) }
            }}
          >
            <ProgressAttention
              row={row}
              access={cardData.access}
              compact
              suffix={<RightOutlined aria-hidden="true" />}
            />
          </button>
        ) : (
          <div className="mobile-progress-task-entry mobile-progress-task-entry--empty">
            <ProgressAttention row={row} access={cardData.access} compact />
          </div>
        )}
      </article>
    )
  }
  const searchQuery = (filters, keyword = '') => scopeProgressBoardQuery(
    progressQueryFromURL(withProgressFilters(new URLSearchParams(filters), { q: keyword })),
    view,
    access
  )
  const updateSearchFilters = (onChange, changes) => onChange((previous) =>
    Object.fromEntries(withProgressFilters(new URLSearchParams(previous), changes))
  )
  const renderProgressShortcuts = (current, onChange, counts, showCounts = true) => (
    <>
      {current.display === 'lines' ? (
        <ProgressDeliveryFilters query={current} counts={counts} onChange={onChange} showCounts={showCounts} />
      ) : (
        <ProgressDueFilters compact query={current} counts={counts} onChange={onChange} showCounts={showCounts} />
      )}
      <ProgressBlockedFilter
        compact
        query={current}
        counts={counts}
        taskAccess={data?.access.tasks}
        onChange={onChange}
        showCounts={showCounts}
      />
    </>
  )
  return (
    <section
      hidden={!active}
      className="mobile-progress-panel erp-mobile-controls"
      data-refreshing={loading || loadingMore}
      aria-label="手机进度看板"
      data-testid="mobile-progress-panel"
    >
      <div
        className="mobile-progress-scroll"
        ref={scrollRef}
        onScroll={(event) => {
          if (!active) return
          const { scrollTop } = event.currentTarget
          clearTimeout(scrollHistoryTimer.current)
          scrollHistoryTimer.current = setTimeout(() => remember({ scrollTop }), 150)
        }}
      >
        <div className="mobile-progress-controls">
          <div className="mobile-progress-control-row">
            <SlidingTabList
              block
              className="mobile-workspace-primary-tabs mobile-progress-view-switch"
              aria-label="进度视图"
              options={options}
              value={view}
              onChange={(view) => update({ view })}
            />
            <div ref={setSearchTarget} className="erp-mobile-list-search-slot" />
          </div>
          {viewingList && (
            <>
              <MobileListSearch
                key={view}
                active={active}
                suspended={searchSuspended}
                disabled={Boolean(selection)}
                triggerContainer={searchTarget}
                aria-label="搜索进度"
                placeholder="单号/名称"
                searchHint="可搜索：单号、名称、负责人"
                browseFilters={Object.fromEntries(new URLSearchParams(values))}
                scope={(filters) => {
                  const current = searchQuery(filters)
                  const due = PROGRESS_DUE_OPTIONS.find(({ value }) => value === current.due_status && value !== 'all' && value !== 'undated')?.label
                  const delivery = PROGRESS_DELIVERY_STATUS_OPTIONS.find(({ value }) => value === current.delivery_status && value !== 'all')?.label
                  return [
                    view === 'orders' ? '订单交付' : '生产执行',
                    hasDeliverySwitch && (lines ? '产品明细' : '整单'),
                    lines ? delivery : due,
                    current.blocked_only && '任务受阻',
                    ...progressFilterSummary(current),
                  ].filter(Boolean).join(' · ')
                }}
                onOpen={() => {
                  remember({ scrollTop: scrollRef.current?.scrollTop ?? 0 })
                  setFiltersOpen(false)
                  setSearchFiltersOpen(false)
                }}
                renderShortcuts={(values, onChange) => renderProgressShortcuts(
                  searchQuery(values), (changes) => updateSearchFilters(onChange, changes), undefined, false
                )}
                renderFilters={(values, onChange) => {
                  const current = searchQuery(values)
                  const updateFilters = (changes) => updateSearchFilters(onChange, changes)
                  return (
                    <MobileFilterPopover
                      compact
                      contextLabel="进度"
                      title="进度筛选"
                      open={searchFiltersOpen}
                      onOpenChange={setSearchFiltersOpen}
                      count={progressFilterCount(current)}
                      summary={progressFilterSummary(current)}
                      onReset={() => updateFilters(progressFilterReset(current))}
                    >
                      <BusinessProgressFilterFields
                        adminProfile={adminProfile}
                        compact
                        query={current}
                        taskAccess={data?.access.tasks}
                        onChange={updateFilters}
                      />
                    </MobileFilterPopover>
                  )
                }}
                loadPage={async ({ keyword, filters, cursor = 0, signal }) => {
                  const page = await listBusinessProgress({ ...searchQuery(filters, keyword), offset: cursor }, { signal })
                  const nextOffset = cursor + page.rows.length
                  return {
                    items: page.rows,
                    total: page.total,
                    data: page,
                    nextCursor: page.rows.length && nextOffset < page.total ? nextOffset : null,
                  }
                }}
                renderPage={({ items, data }, keyword) => (
                  <div className="mobile-progress-list mobile-progress-search-results">{items.map((row) => renderRow(row, data, keyword))}</div>
                )}
              />
              {hasDeliverySwitch && (
                <div className="mobile-progress-control-row">
                  <ProgressDeliverySwitch
                    query={query}
                    onChange={(display) => update({
                      display: display === 'lines' ? 'lines' : '',
                      due_status: '',
                      delivery_status: '',
                      blocked_only: '',
                    })}
                  />
                  {filters}
                </div>
            )}
              <div className="mobile-progress-control-row">
                <HorizontalScroll className="mobile-progress-risks" role="group" aria-label="进度快捷筛选">
                  {renderProgressShortcuts(query, update, filterCounts)}
                </HorizontalScroll>
                {!hasDeliverySwitch && filters}
              </div>
              <MobileScrollEdge scrollContainerRef={scrollRef} enabled={active && !selection} />
            </>
          )}
        </div>
        {view === 'statistics' && <div className="erp-progress-board erp-progress-board--statistics">{statistics.content}</div>}
        {viewingList && (
        <>
          <MobileTaskPullRefresh
            key={`${scopeKey}|${queryKey}`}
            scrollContainerRef={scrollRef}
            enabled={active && !selection}
            busy={loading || loadingMore}
            onRefresh={refresh}
            lastUpdated={timeLabel(data?.snapshot_at)}
          />
          {error && loadFeedback.visible ? (
            <Alert
              className="mobile-progress-error"
              type="error"
              showIcon
              message={error}
              action={
                <Button onClick={loadFeedback.retry} loading={loading || loadFeedback.retrying} aria-label="重试">
                  重试
                </Button>
            }
            />
        ) : null}
          <Spin spinning={loading}>
            <div
              className="mobile-progress-list"
              aria-busy={loading || loadingMore}
            >
              {data?.rows.map((row) => renderRow(row, data))}
              {data?.rows.length === 0 && (
              <Empty
                description={
                  filtered ? '没有符合条件的记录' : '当前范围暂无记录'
                }
              />
            )}
            </div>
            {data &&
            data.total > 0 &&
            (hasMore ||
              loadingMore ||
              loadMoreError ||
              data.rows.length > query.limit) && (
              <div
                className="mobile-progress-continuation"
                ref={hasMore && !loadMoreError ? loadMoreRef : null}
                role="status"
                aria-live="polite"
              >
                {loadMoreError ? loadFeedback.visible && !error ? (
                  <>
                    <span>继续加载失败</span>
                    <button
                      type="button"
                      className="erp-control-button"
                      disabled={loadingMore || loadFeedback.retrying}
                      onClick={loadFeedback.retry}
                    >
                      重试
                    </button>
                  </>
                ) : null : loadingMore ? (
                  <span>正在加载更多…</span>
                ) : hasMore ? (
                  <span>继续下滑加载</span>
                ) : (
                  <span>已显示全部 {data.rows.length} 条</span>
                )}
              </div>
            )}
          </Spin>
          {data ? (
            <div className="mobile-progress-range" role="status">
              已显示 {data.rows.length} / 共 {data.total}
              {lines ? ' 条交付明细' : query.view === 'orders' ? ' 张订单' : ' 张生产单'}
            </div>
        ) : null}
          <MobileBackToTop enabled={active && !selection} />
        </>
        )}
      </div>
      <BusinessProgressDrawer
        mobile
        suppressOpenMotion={suppressDetailOpenMotion}
        selection={active && !coveredByDetail && !scopedOrderID ? selection : null}
        sourceOrderNo={selection?.sourceOrderNo}
        adminProfile={adminProfile}
        onClose={close}
        onOpenProduction={selection?.view === 'orders' ? openProductionFromDetail : undefined}
        onOpenTask={onOpenTask ? openTaskFromDetail : undefined}
        onSectionChange={(section) =>
          setSelection((current) =>
            current ? { ...current, section } : current
          )
        }
      />
      {!coveredByDetail && <SalesDeliveryWorkspace workspace={deliveryWorkspace} onMobileClose={close} mobile />}
    </section>
  )
}
