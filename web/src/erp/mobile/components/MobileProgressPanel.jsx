import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Alert, Button, Spin } from 'antd'
import { ArrowLeftOutlined } from '@ant-design/icons'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import useAppendPages from '@/common/hooks/useAppendPages.js'
import { listBusinessProgress } from '../../api/businessProgressApi.mjs'
import { loadDocumentGalleryProducts } from '../../api/documentProductGalleryApi.mjs'
import BusinessProgressFilterFields, { ProgressDueFilters, ProgressBlockedFilter, ProgressDeliveryFilters } from '../../components/business-visualizations/BusinessProgressFilters.jsx'
import BusinessProgressDrawer from '../../components/business-visualizations/BusinessProgressDrawer'
import SalesDeliveryWorkspace from '../../components/sales-orders/SalesDeliveryWorkspace.jsx'
import { useSalesDeliveryWorkspace } from '../../components/sales-orders/useSalesDeliveryWorkspace.js'
import { progressBoardViews, scopeProgressBoardQuery } from '../../utils/progressBoardAccess.mjs'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import { ProgressAttention, ProgressIdentity,
  ProgressMetrics, ProgressDelivery, ProgressDocumentNumber, ProgressLineProduct, ProgressLineRemaining, ProgressLineStatus, ProgressLineDueDate } from '../../components/business-visualizations/ProgressCompactContent.jsx'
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
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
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

const deliveryViewChanges = (display) => ({
  display: display === 'lines' ? 'lines' : '',
  due_status: '',
  delivery_status: '',
  blocked_only: false,
})

export default function MobileProgressPanel({
  active,
  trackedOrderID,
  onTrackedOrderChange,
  searchRefreshKey,
  coveredByDetail,
  access,
  scopeKey,
  roleKey,
  adminProfile,
  onOpenTask,
}) {
  const initial = useRef(
    readMobileProgressState(
      window.history.state,
      scopeKey,
      mobileProgressDefaultView(roleKey, access)
    )
  ).current
  const [values, setValues] = useState(initial.query)
  const queriesRef = useRef(initial.queries)
  const [selection, setSelection] = useState(initial.selection)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchFiltersOpen, setSearchFiltersOpen] = useState(false)
  const [searchTarget, setSearchTarget] = useState(null)
  const filterTriggerRef = useRef(null)
  const scrollRef = useRef(null)
  const restoreScroll = useRef(initial.scrollTop)
  const viewScrolls = useRef({})
  const scrollHistoryTimer = useRef(null)
  const views = progressBoardViews(access)
  const view = views.some(({ value }) => value === values.view) ? values.view : mobileProgressDefaultView(roleKey, access)
  const hasView = Boolean(view)
  const listActive = active && hasView
  const deliveryWorkspace = useSalesDeliveryWorkspace(adminProfile, active && access.sales, { continuous: true })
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
  const { page, loading, appending: loadingMore, error, appendError: loadMoreError, loadMore, reload: refresh } = useAppendPages({
    active: listActive && !coveredByDetail && !selection && !trackedOrderID,
    queryKey: JSON.stringify([scopeKey, queryKey]),
    slot: view,
    refreshKey: searchRefreshKey,
    errorLabel: '查询进度失败，请重试',
    loadPage: async ({ cursor = 0, signal }) => {
      const response = await listBusinessProgress({ ...query, offset: cursor }, { signal })
      const next = cursor + response.rows.length
      return { ...response, items: response.rows, nextCursor: next < response.total ? next : null }
    },
  })
  const data = useMemo(() => page && { ...page, rows: page.items }, [page])
  const hasMore = page?.nextCursor != null
  const latest = useRef({ values, selection })
  latest.current = { values, selection }

  const remember = useCallback(
    (changes = {}) => {
      clearTimeout(scrollHistoryTimer.current)
      const current = window.history.state || {}
      const mobileProgress = {
        ...(current.mobileProgress?.scope === scopeKey && current.mobileProgress.detailEntry && latest.current.selection ? { detailEntry: true } : {}),
        scope: scopeKey,
        query: latest.current.values,
        queries: queriesRef.current,
        selection: latest.current.selection,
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
  }, [active, remember, values, selection])
  useEffect(() => () => {
    clearTimeout(scrollHistoryTimer.current)
  }, [])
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
      setSelection(restored.selection)
      queriesRef.current = restored.queries
      // 相同查询也可能来自不同历史记录，仍需恢复位置并写回有效的视图状态。
      setValues(restored.query)
      restoreScroll.current = restored.scrollTop
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [access, roleKey, scopeKey])

  // 受限账号的历史查询可能没有 display，需在归一化前带上明细视图，保留交付状态。
  const applyFilters = useCallback((current, changes) => withProgressFilters(
    scopeProgressBoardQuery(current, view, access),
    changes
  ), [view, access])
  const update = useCallback((changes) => {
    const current = latest.current.values
    queriesRef.current[current.view] = current
    const switching = changes.view && changes.view !== current.view
    if (switching) viewScrolls.current[current.view] = scrollRef.current?.scrollTop || 0
    const next = normalizeMobileProgressQuery(
      switching ? queriesRef.current[changes.view] : applyFilters(current, changes),
      changes.view || mobileProgressDefaultView(roleKey, access)
    )
    queriesRef.current[next.view] = next
    latest.current = { ...latest.current, values: next }
    setValues(next)
    restoreScroll.current = switching ? viewScrolls.current[next.view] || 0 : 0
    scrollRef.current?.scrollTo({ top: 0 })
  }, [access, applyFilters, roleKey])
  const loadFeedback = usePageLoadFeedback({
    error: error || loadMoreError,
    retry: error ? refresh : loadMore,
    enabled: listActive && !selection && !coveredByDetail,
  })
  useLayoutEffect(() => {
    if (active && !coveredByDetail && !selection && data && restoreScroll.current !== null && scrollRef.current) {
      scrollRef.current.scrollTop = restoreScroll.current
      const maxScroll = Math.max(
        0,
        scrollRef.current.scrollHeight - scrollRef.current.clientHeight
      )
      if (restoreScroll.current <= maxScroll || !hasMore) {
        restoreScroll.current = null
      }
    }
  }, [active, coveredByDetail, data, hasMore, selection, values])

  useLayoutEffect(() => {
    if (!active || !hasView || loading) return
    const strip = scrollRef.current?.querySelector('.mobile-progress-risks')
    if (!strip || strip.scrollWidth <= strip.clientWidth) return
    // 从筛选面板选中行尾条件时，只移动快捷项，保留正文的滚动位置。
    const selected = strip.querySelectorAll('button[aria-pressed="true"]')
    const target = selected[selected.length - 1]
    if (target) revealChildInScrollContainer(strip, target, 'inline')
  }, [active, hasView, loading, queryKey])

  const open = useCallback((row, section) => {
    remember()
    const next = {
      id: row.line?.sales_order_id || row.id,
      lineID: row.line ? row.id : undefined,
      view: row.view,
      orderNo: row.order_no,
      section: section ?? 'overview',
      ...(section === 'tasks' ? { taskQuery: { status: 'open' } } : {}),
    }
    window.history.pushState(
      {
        ...window.history.state,
        mobileProgress: {
          ...window.history.state?.mobileProgress,
          selection: next,
          detailEntry: true,
        },
      },
      ''
    )
    setSelection(next)
  }, [remember])
  useEffect(() => {
    if (!trackedOrderID) return undefined
    if (!active || !access.sales || !access.global) {
      onTrackedOrderChange(null)
      return undefined
    }
    if (selection) {
      setSelection(null)
      return undefined
    }
    if (view !== 'orders') {
      update({ view: 'orders' })
      return undefined
    }
    // 先让主导航完成深链替换并记录进度列表，再压入同一订单的详情。
    const frame = requestAnimationFrame(() => {
      open({ id: trackedOrderID, view: 'orders' }, 'tracking')
      onTrackedOrderChange(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [active, access, trackedOrderID, onTrackedOrderChange, open, selection, update, view])
  const close = () => {
    if (window.history.state?.mobileProgress?.detailEntry) window.history.back()
    else setSelection(null)
  }
  const openTaskFromDetail = (taskID, context) => {
    remember({ selection: { ...selection, ...context } })
    onOpenTask(taskID)
  }
  const counts = data?.counts
  const options = views.map((option) => ({
    ...option,
    disabled: option.value === 'orders' && data?.access.sales === false ||
      option.value === 'production' && data?.access.production === false,
  }))
  const filtered = progressFilterCount(query) > 0 || query.due_status !== 'all' ||
    lines && query.delivery_status !== 'all' || query.blocked_only
  const filterCounts = loading ? undefined : counts
  const hasDeliverySwitch = query.view === 'orders' && !access.scopedDelivery
  const renderFilters = ({ current, onChange, open, setOpen, counts, triggerRef }) => (
    <MobileFilterPopover
      compact
      contextLabel="进度"
      title="进度筛选"
      open={open}
      onOpenChange={setOpen}
      count={progressFilterCount(current)}
      summary={progressFilterSummary(current)}
      triggerRef={triggerRef}
      onReset={() => onChange(progressFilterReset(current))}
    >
      <BusinessProgressFilterFields
        adminProfile={adminProfile}
        compact
        query={current}
        counts={counts}
        taskAccess={data?.access.tasks}
        onChange={onChange}
        onDeliveryViewChange={hasDeliverySwitch ? (display) => {
          onChange(deliveryViewChanges(display))
          setOpen(false)
        } : undefined}
      />
    </MobileFilterPopover>
  )
  const renderRow = (row, cardData, keyword = '') => {
    const ownerMatches = matchesSearchText(row.sales_owner, keyword)
    const attention = row.line ? null : progressAttention(row, cardData.access)
    const matchedOwner = ownerMatches && !attention?.detail?.includes(row.sales_owner)
    if (row.line) {
      return (
        <BusinessCard
          as="article"
          mobile
          compact
          key={row.id}
          className="mobile-progress-card mobile-progress-card-selection"
          contentClassName="mobile-progress-card-main"
          label={`查看 ${row.order_no} · ${row.product} · 第 ${row.line.line_no} 行进度`}
          onOpen={() => open(row, 'lines')}
        >
          <span className="mobile-progress-line-identity">
            <ProgressLineProduct row={row}>
              <span className="mobile-progress-line-title">
                <strong><SearchMatch>{row.product || '产品名称未填写'}</SearchMatch></strong>
                <ProgressLineStatus row={row} snapshotAt={cardData.snapshot_at} />
              </span>
            </ProgressLineProduct>
            <span className="mobile-progress-line-reference">
              <ProgressDocumentNumber number={row.order_no} />
              <span className="erp-progress-customer"><SearchMatch>{row.customer || '客户未填写'}</SearchMatch></span>
            </span>
          </span>
          {matchedOwner && <span>业务负责人：<SearchMatch>{row.sales_owner}</SearchMatch></span>}
          <span className="mobile-progress-line-facts">
            <span className="mobile-progress-line-due">
              {row.line.delivery_status !== 'undated' && (
                <span>交期 <strong><ProgressLineDueDate row={row} /></strong></span>
              )}
              <span>剩余待交 <strong><ProgressLineRemaining row={row} /></strong></span>
            </span>
            <ProgressDelivery row={row} showProgress />
          </span>
        </BusinessCard>
      )
    }
    const taskSummary = cardData.access.tasks ? mobileProgressTaskSummary(row, roleLabel) : { title: '任务无查看权限' }
    const directTaskID = onOpenTask ? taskSummary.taskID : null
    const taskInfo = <ProgressAttention row={row} access={cardData.access} compact />
    return (
      <BusinessCard
        as="article"
        mobile
        key={row.id}
        className="mobile-progress-card mobile-progress-card-selection"
        contentClassName="mobile-progress-card-main"
        actions={cardData.access.tasks && row.open_tasks > 0 ? (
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
              } else {
                open(row, 'tasks')
              }
            }}
          >
            {taskInfo}
            {directTaskID ? recordActionIcons.openSource : recordActionIcons.collaborate}
          </button>
        ) : (
          <div className="mobile-progress-task-entry mobile-progress-task-entry--empty">
            {taskInfo}
          </div>
        )}
        label={`查看 ${row.order_no} 进度`}
        onOpen={() => open(row)}
      >
        <span className="mobile-progress-card-identity">
          <ProgressIdentity row={row} showStatus={!row.active} loadGalleryProducts={loadDocumentGalleryProducts} />
        </span>
        {matchedOwner && <span>业务负责人：<SearchMatch>{row.sales_owner}</SearchMatch></span>}
        <ProgressMetrics
          snapshotAt={cardData.snapshot_at}
          row={row}
          onOpenDetails={() => open(row, 'lines')}
        />
      </BusinessCard>
    )
  }
  const searchQuery = (filters, keyword = '') => scopeProgressBoardQuery(
    progressQueryFromURL(withProgressFilters(new URLSearchParams(filters), { q: keyword })),
    view,
    access
  )
  const updateSearchFilters = (onChange, changes) => onChange((previous) =>
    Object.fromEntries(applyFilters(previous, changes))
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
      aria-label="手机交付进度"
      data-testid="mobile-progress-panel"
    >
      <div className="mobile-progress-views">
        <SlidingTabList
          block
          className="mobile-workspace-primary-tabs mobile-progress-view-switch"
          aria-label="进度视图"
          options={options}
          value={view}
          onChange={(view) => update({ view })}
        />
        {hasView && <div ref={setSearchTarget} className="erp-mobile-list-search-slot" />}
      </div>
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
        {hasView && (
        <>
          <div className="mobile-progress-controls">
            <MobileListSearch
              key={view}
              active={active}
              disabled={Boolean(selection)}
              triggerContainer={searchTarget}
              aria-label="搜索进度"
              placeholder="单号/名称"
              searchHint="可搜索：单号、名称、负责人"
              browseFilters={Object.fromEntries(new URLSearchParams(values))}
              scope={(filters) => {
                const current = searchQuery(filters)
                const searchLines = current.display === 'lines'
                const due = PROGRESS_DUE_OPTIONS.find(({ value }) => value === current.due_status && value !== 'all' && value !== 'undated')?.label
                const delivery = PROGRESS_DELIVERY_STATUS_OPTIONS.find(({ value }) => value === current.delivery_status && value !== 'all')?.label
                return [
                  view === 'orders' ? '订单交付' : '生产执行',
                  hasDeliverySwitch && (searchLines ? '产品明细' : '整单'),
                  searchLines ? delivery : due,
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
              renderFilters={(values, onChange) => renderFilters({
                current: searchQuery(values),
                onChange: (changes) => updateSearchFilters(onChange, changes),
                open: searchFiltersOpen,
                setOpen: setSearchFiltersOpen,
              })}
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
            <div className="mobile-progress-control-row erp-mobile-action-row">
              {lines && hasDeliverySwitch && (
                <Button
                  className="mobile-list-view-trigger"
                  icon={<ArrowLeftOutlined aria-hidden />}
                  onClick={() => {
                    update(deliveryViewChanges('orders'))
                    filterTriggerRef.current?.focus({ preventScroll: true })
                  }}
                >
                  返回整单
                </Button>
              )}
              <HorizontalScroll className="mobile-progress-risks" role="group" aria-label="进度快捷筛选">
                {lines ? (
                  <ProgressDeliveryFilters compact query={query} counts={filterCounts} onChange={update} />
                ) : renderProgressShortcuts(query, update, filterCounts)}
              </HorizontalScroll>
              {renderFilters({
                current: query,
                onChange: update,
                open: filtersOpen && active,
                setOpen: setFiltersOpen,
                counts: filterCounts,
                triggerRef: filterTriggerRef,
              })}
            </div>
            <MobileScrollEdge scrollContainerRef={scrollRef} enabled={active && !selection} />
          </div>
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
                <Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={loadFeedback.retry} loading={loading || loadFeedback.retrying} aria-label="重试">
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
            {data && (
              <MobileListContinuation
                scrollRef={scrollRef}
                active={active && !selection && !coveredByDetail && !error && (!loadMoreError || loadFeedback.visible)}
                waiting={loading}
                loading={loadingMore}
                hasMore={hasMore}
                loaded={data.rows.length}
                total={data.total}
                batchSize={query.limit}
                unit={lines ? '条交付明细' : query.view === 'orders' ? '张订单' : '张生产单'}
                error={loadMoreError && loadFeedback.visible ? loadMoreError : ''}
                onMore={loadMore}
                onRetry={loadFeedback.retry}
              />
            )}
          </Spin>
        </>
        )}
        <MobileBackToTop enabled={active && !selection} />
      </div>
      <BusinessProgressDrawer
        mobile
        covered={coveredByDetail}
        selection={active && !scopedOrderID && !trackedOrderID ? selection : null}
        adminProfile={adminProfile}
        onClose={close}
        canReadProduction={access.production}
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
