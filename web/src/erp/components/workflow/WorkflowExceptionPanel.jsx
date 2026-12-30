import React from 'react'
import { ApartmentOutlined, ScheduleOutlined } from '@ant-design/icons'
import { createPortal } from 'react-dom'
import {
  Alert,
  Button,
  Spin,
} from 'antd'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Pagination from '@/common/components/pagination/AppPagination'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { WorkflowTaskStatus } from '@/common/consts/statuses.generated.mjs'
import FilterChip from '@/common/components/navigation/FilterChip'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import MobileListSearch from '@/common/components/navigation/MobileListSearch'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import { BusinessOperationPanel, BusinessSearchInput } from '../business-list/BusinessListLayout.jsx'
import SearchMatch from '@/common/components/SearchMatch'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { message } from '@/common/utils/antdApp'
import {
  getWorkflowTask,
  listWorkflowExceptions,
} from '../../api/workflowApi.mjs'
import {
  normalizeTaskDiscoveryFilters,
  taskDiscoveryRequest,
} from '../../utils/workflowTaskDiscovery.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { createWorkCenterTablePagination, normalizeWorkCenterPageSize, WORK_CENTER_DEFAULT_PAGE_SIZE } from '../../utils/workCenterPagination.mjs'
import {
  getWorkflowTaskOwnerRoleLabel,
  getWorkflowTaskStatusMeta,
} from '../../utils/workflowTaskBoard.mjs'
import WorkflowTaskDiscoveryFilters from './WorkflowTaskDiscoveryFilters.jsx'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator'
import useWorkflowTaskAssignees from '../../hooks/useWorkflowTaskAssignees'
import MobileScrollEdge from '../../mobile/components/MobileScrollEdge.jsx'
import { usePageLoadFeedback } from '../PageLoadFeedback.jsx'
import {
  ExceptionDistribution,
  ExceptionDwell,
  exceptionDisposition,
  exceptionOrderNumbers,
  exceptionReason,
  exceptionTime,
  pendingExceptionTasks,
  WorkflowExceptionDetails,
  WorkflowExceptionStatusTag,
  WorkflowExceptionTable,
  workflowExceptionStateOptions,
} from './WorkflowExceptionBoard.jsx'
import TrackingTaskReadback from './TrackingTaskReadback.jsx'
import WorkflowExceptionPhotos from './WorkflowExceptionPhotos.jsx'
import './workflowTaskInfoCard.css'
import './workflowTaskInformation.css'
import './workflowExceptions.css'

const exceptionItemKey = (item) => item.key

export default function WorkflowExceptionPanel({
  profile,
  roleKey = '',
  onOpenTask,
  compact = false,
  inlineTasks = false,
  active = true,
  refreshKey = 0,
  initialQuery = {},
  onQueryChange,
  scrollContainerRef,
  mobile,
  continuous = mobile ?? Boolean(scrollContainerRef),
  searchTarget,
  renderRefreshControl,
  trackingRef,
  toolbarContainer = null,
}) {
  const [filters, setFilters] = React.useState(() => compact ? {} : normalizeTaskDiscoveryFilters(initialQuery.filters))
  const assignees = useWorkflowTaskAssignees(profile, roleKey, !compact)
  const [keyword, setKeyword] = React.useState(initialQuery.keyword || '')
  const [state, setState] = React.useState(initialQuery.state || '')
  const [selectedKey, setSelectedKey] = React.useState(initialQuery.selectedKey || '')
  const detailID = React.useId()
  const desktop = !compact && !trackingRef
  const [page, setPage] = React.useState(initialQuery.page || 1)
  const [pageSize, setPageSize] = React.useState(() => normalizeWorkCenterPageSize(initialQuery.pageSize))
  const [loadedCount, setLoadedCount] = React.useState(initialQuery.loadedCount || WORK_CENTER_DEFAULT_PAGE_SIZE)
  const [loading, setLoading] = React.useState(false)
  const [result, setResult] = React.useState(null)
  const [readingTask, setReadingTask] = React.useState(null)
  const [opening, setOpening] = React.useState(null)
  const [actionError, setActionError] = React.useState('')
  const taskRead = React.useRef(null)
  const resultRef = React.useRef(null)
  const loadedCountRef = React.useRef(loadedCount)
  const appendPending = React.useRef(false)
  const panelRef = React.useRef(null)
  const restoreScroll = React.useRef(initialQuery.scrollTop || 0)
  const begin = useLatestRequestCoordinator()
  resultRef.current = result
  loadedCountRef.current = loadedCount
  const access = `${profile?.id}:${JSON.stringify(profile?.effective_session || profile?.permissions || [])}`
  const queryScope = {
    ...(compact ? {} : taskDiscoveryRequest(filters)),
    ...(roleKey ? { owner_role_key: roleKey } : {}),
    ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
    ...(trackingRef ? { tracking_kind: trackingRef.kind, tracking_id: trackingRef.id } : {}),
  }
  const summaryKey = `${access}:${JSON.stringify(queryScope)}`
  const request = JSON.stringify({
    ...queryScope,
    ...(state ? { state } : {}),
    limit: compact ? WORK_CENTER_DEFAULT_PAGE_SIZE : pageSize,
    offset: compact ? 0 : (page - 1) * pageSize,
  })
  const key = `${access}:${request}`
  React.useEffect(() => {
    onQueryChange?.({ ...(compact ? {} : { filters, selectedKey, pageSize }), keyword, state, page, loadedCount })
  }, [compact, filters, keyword, state, selectedKey, page, pageSize, loadedCount, onQueryChange])
  React.useEffect(() => () => taskRead.current?.abort(), [key, refreshKey, selectedKey])
  const load = React.useCallback(async ({ append = false, showRefreshFeedback = false } = {}) => {
    const previous = resultRef.current?.key === key ? resultRef.current : null
    if (append && (appendPending.current || !previous?.hasMore)) return
    const read = begin('exceptions')
    appendPending.current = append
    setLoading(true)
    setActionError('')
    try {
      const params = JSON.parse(request)
      let offset = append ? previous.nextOffset : params.offset
      let rows = append ? previous.data.items : []
      let data
      let hasMore
      do {
        data = await listWorkflowExceptions({ ...params, offset }, { signal: read.signal })
        if (!read.isCurrent()) return
        const batch = data.items
        rows = [...new Map([...rows, ...batch].map((item) => [item.key, item])).values()]
        offset += batch.length
        hasMore = batch.length > 0 && offset < data.view_total
      } while (compact && !append && hasMore && offset < loadedCountRef.current)
      setResult({
        key,
        summaryKey,
        data: { ...data, items: rows },
        nextOffset: offset,
        hasMore,
        updatedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      })
      if (compact) setLoadedCount(Math.max(WORK_CENTER_DEFAULT_PAGE_SIZE, offset))
      if (showRefreshFeedback) message.success({ key: 'mobile-exceptions-refresh', content: '异常跟踪已刷新' })
    } catch (error) {
      if (!read.isCurrent()) return
      const feedback = getActionErrorMessage(error, append ? '读取更多异常跟踪信息' : '读取异常跟踪信息')
      setResult(previous?.data && !isReadAccessDenied(error)
        ? { ...previous, appendError: append ? feedback : '', refreshError: append ? previous.refreshError : feedback }
        : { key, error: feedback })
    } finally {
      if (read.isCurrent()) {
        appendPending.current = false
        setLoading(false)
        read.finish()
      }
    }
  }, [begin, compact, key, request, summaryKey])
  React.useEffect(() => {
    load()
    return () => { const read = begin('exceptions'); read.finish() }
  }, [begin, load, refreshKey])
  const current = result?.key === key ? result : null
  const summaryData = result?.summaryKey === summaryKey ? result.data : undefined
  const [wide, setWide] = React.useState(false)
  const [listOnly, setListOnly] = React.useState(false)
  React.useLayoutEffect(() => {
    if (!desktop || !panelRef.current) return undefined
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width > 1022))
    observer.observe(panelRef.current)
    return () => observer.disconnect()
  }, [desktop])
  const selected = desktop && !listOnly
    ? current?.data?.items.find((item) => item.key === selectedKey) || (wide && !selectedKey ? current?.data?.items[0] : null)
    : null
  const activeOpening = opening?.key === key && opening?.selectedKey === selectedKey
  const loadFeedback = usePageLoadFeedback({
    error: current?.error || current?.refreshError || current?.appendError,
    retry: () => load({ append: Boolean(current?.appendError && !current?.error && !current?.refreshError) }),
  })
  const scrollContainer = () => scrollContainerRef?.current || panelRef.current?.closest('.app-panel-body, .erp-admin-content')
  React.useLayoutEffect(() => {
    if (current?.data && restoreScroll.current !== null) {
      const container = scrollContainerRef?.current || panelRef.current?.closest('.app-panel-body, .erp-admin-content')
      if (container) container.scrollTop = restoreScroll.current
      restoreScroll.current = null
    }
  }, [current, scrollContainerRef])
  const resetPosition = () => {
    restoreScroll.current = null
    setPage(1)
    setLoadedCount(WORK_CENTER_DEFAULT_PAGE_SIZE)
    setSelectedKey('')
    scrollContainer()?.scrollTo?.({ top: 0 })
  }
  const selectState = (next) => {
    setState(state === next ? '' : next)
    resetPosition()
  }
  const search = { value: keyword, onSearch: (value) => { setKeyword(value); resetPosition() } }
  const openTask = async (id) => {
    if (taskRead.current && !taskRead.current.signal.aborted) return
    const controller = new AbortController()
    taskRead.current = controller
    setOpening({ id, key, selectedKey })
    setActionError('')
    try {
      const task = await getWorkflowTask(id, { signal: controller.signal })
      if (!controller.signal.aborted) onOpenTask?.(task)
    } catch (error) {
      if (!controller.signal.aborted) {
        setActionError(getActionErrorMessage(error, '打开异常关联任务'))
      }
    } finally {
      if (taskRead.current === controller) taskRead.current = null
      if (!controller.signal.aborted) setOpening(null)
    }
  }
  const renderTask = (task, showPath = true) => (
    <div key={task.id} className="workflow-exceptions__task">
      {onOpenTask ? (
        <Button
          className="erp-icon-action"
          icon={recordActionIcons.openSource}
          type="link"
          loading={activeOpening && opening?.id === task.id}
          aria-pressed={inlineTasks ? readingTask === task.id : undefined}
          onClick={() => inlineTasks ? setReadingTask(task.id) : openTask(task.id)}
        >
          <SearchMatch>{getWorkflowTaskDisplayName(task)}</SearchMatch>
        </Button>
      ) : <strong>{getWorkflowTaskDisplayName(task)}</strong>}
      <span>
        {getWorkflowTaskOwnerRoleLabel(task)} ·{' '}
        {task.discovery?.assignee_name ? `${task.discovery.assignee_name} · ` : [WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(task.task_status_key) ? '未指定办理人 · ' : ''}
        {getWorkflowTaskStatusMeta(task).label}
      </span>
      {showPath && task.discovery?.path ? <small>{task.discovery.path}</small> : null}
      {inlineTasks && readingTask === task.id && (
        <TrackingTaskReadback key={task.id} taskID={task.id} profile={profile} onOpenTask={onOpenTask} />
      )}
    </div>
  )
  const renderException = (item) => {
    const pending = pendingExceptionTasks(item)
    const processed = item.tasks.filter((task) => !pending.includes(task))
    return (
      <BusinessCard as="article" mobile={mobile} className="workflow-exceptions__item" key={item.key}>
        <div className="workflow-exceptions__heading">
          <strong><SearchMatch>{item.number}</SearchMatch></strong>
          <WorkflowExceptionStatusTag value={item.state} />
          <ExceptionDwell item={item} />
        </div>
        <p>
          <SearchMatch>{exceptionOrderNumbers(item)}</SearchMatch>
          {item.batch_no && <> · <SearchMatch>{item.batch_no}</SearchMatch></>}
        </p>
        <p><SearchMatch>{exceptionReason(item)}</SearchMatch></p>
        <p>
          处置：{exceptionDisposition(item)} ·
          发生于 {exceptionTime(item)}
        </p>
        {item.task_ids.length ? (
          <>
            {pending.length ? (
              <div className="workflow-exceptions__pending">
                <WorkSectionHeading flat icon={ScheduleOutlined} title="当前待办" />
                {pending.map((task) => renderTask(task, false))}
              </div>
            ) : null}
            {processed.length > 0 || item.task_ids.length > item.tasks.length ? (
              <section className="workflow-exceptions__tasks">
                <WorkSectionHeading flat icon={ApartmentOutlined} title="其他关联任务" />
                {processed.map((task) => renderTask(task))}
                {item.task_ids.length > item.tasks.length ? (
                  <p>
                    当前列出前 {item.tasks.length}{' '}
                    项，可从关联任务进入完整处理链继续查看。
                  </p>
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}
        <WorkflowExceptionPhotos sources={item.quality_photo_sources} />
      </BusinessCard>
    )
  }
  const filterControls = (
    <WorkflowTaskDiscoveryFilters
      labelPlacement={toolbarContainer ? 'inline' : 'stacked'}
      profile={profile}
      roleKey={roleKey}
      value={filters}
      people={assignees.people}
      peopleError={assignees.error}
      onRetryPeople={assignees.reload}
      onChange={(next) => {
        setFilters(next)
        resetPosition()
      }}
    />
  )
  const selectRecord = (next) => {
    setActionError('')
    setListOnly(false)
    setSelectedKey(next)
  }
  const returnRecord = React.useRef('')
  const closeRecord = () => {
    returnRecord.current = selected?.key || ''
    setListOnly(true)
    setSelectedKey('')
  }
  React.useLayoutEffect(() => {
    // 关闭分栏会换回整页表格，等新表格挂载后再恢复原行焦点。
    if (selected || !returnRecord.current) return
    const buttons = panelRef.current?.querySelectorAll('[data-exception-record]') || []
    Array.from(buttons).find((button) => button.dataset.exceptionRecord === returnRecord.current)?.focus()
    returnRecord.current = ''
  }, [selected])
  const changePage = (next, size) => {
    setSelectedKey('')
    setPage(next)
    setPageSize(size)
    scrollContainer()?.scrollTo?.({ top: 0 })
  }
  const pagination = {
    current: page,
    pageSize,
    total: current?.data?.view_total ?? 0,
    onChange: changePage,
  }
  const stateOptions = workflowExceptionStateOptions(summaryData, compact)
  const stateFilters = (
    <HorizontalScroll className="workflow-exceptions__states" role="group" aria-label="异常处理状态">
      {stateOptions.map(({ label, value, count }) => (
        <React.Fragment key={value}>
          {value === 'pending_plan' && <span className="workflow-exceptions__state-divider" aria-hidden="true" />}
          <FilterChip
            className={desktop && value ? 'erp-filter-chip--reserve-clear' : ''}
            count={count}
            selected={state === value}
            removable={Boolean(value)}
            onClick={() => selectState(value)}
          >
            {label}
          </FilterChip>
        </React.Fragment>
      ))}
    </HorizontalScroll>
  )
  const controls = (
    <div className="workflow-exceptions__controls">
      {compact ? (
        <>
          <MobileListSearch
            triggerContainer={searchTarget}
            aria-label="搜索异常单号、订单、批次或原因"
            placeholder="搜异常单或原因"
            searchHint="可搜索：异常单号、订单、批次、原因"
            browseFilters={{ state }}
            scope={({ state }) => ['异常跟踪', stateOptions.find(({ value }) => value === state)?.label].filter(Boolean).join(' · ')}
            renderShortcuts={(filters, onChange) => stateOptions.map(({ value, label }) => (
              <FilterChip
                key={value}
                selected={filters.state === value}
                removable={Boolean(value)}
                onClick={() => {
                  const state = filters.state === value ? '' : value
                  if (state !== filters.state) onChange({ state })
                }}
              >
                {label}
              </FilterChip>
            ))}
            onOpen={() => setActionError('')}
            getItemKey={exceptionItemKey}
            loadPage={async ({ keyword, filters: { state }, cursor = 0, signal }) => {
              const data = await listWorkflowExceptions({ ...queryScope, keyword, ...(state ? { state } : {}), limit: WORK_CENTER_DEFAULT_PAGE_SIZE, offset: cursor }, { signal })
              const nextOffset = cursor + data.items.length
              return {
                items: data.items,
                total: data.view_total,
                nextCursor: data.items.length && nextOffset < data.view_total ? nextOffset : null,
              }
            }}
            renderPage={({ items }) => (
              <div className="mobile-workspace-exceptions">
                <div className="workflow-exceptions workflow-exceptions--mobile">
                  {actionError && <Alert type="error" showIcon message={actionError} />}
                  {items.map(renderException)}
                </div>
              </div>
            )}
          />
          {stateFilters}
        </>
      ) : (
        <BusinessOperationPanel
          compact
          commandSummary={(
            <>
              <ExceptionDistribution data={summaryData} state={state} onSelect={selectState}>
                {stateFilters}
              </ExceptionDistribution>
              {filterControls}
            </>
          )}
          filters={(
            <BusinessSearchInput
              {...search}
              aria-label="搜索异常单号、订单、批次或原因"
              placeholder="搜异常单或原因"
              searchHint="可搜索：异常单号、订单、批次、原因"
              maxLength={100}
            />
          )}
        />
      )}
      {compact && <MobileScrollEdge scrollContainerRef={scrollContainerRef} />}
    </div>
  )
  return (
    <section ref={panelRef} className={`workflow-exceptions${compact ? ' workflow-exceptions--mobile erp-mobile-controls' : ' workflow-exceptions--board'}`} aria-label="异常跟踪" aria-busy={loading}>
      {!trackingRef && (toolbarContainer ? createPortal(controls, toolbarContainer) : controls)}
      {renderRefreshControl?.({ key, onRefresh: load, busy: loading, enabled: !activeOpening, lastUpdated: current?.updatedAt })}
      {actionError ? (
        <Alert type="error" showIcon message={actionError} />
        ) : null}
      {loadFeedback.visible && (current.error || current.refreshError) ? <Alert type="error" showIcon message={current.error || current.refreshError} description={current.refreshError ? '已保留上次结果。' : undefined} action={<Button className="erp-icon-action" icon={recordActionIcons.reload} loading={loading || loadFeedback.retrying} onClick={loadFeedback.retry}>重试</Button>} /> : null}
      {!current ? (
        <Spin tip="正在读取异常跟踪信息">
          <div className="workflow-exceptions__loading" />
        </Spin>
        ) : current.error ? null : (
          <>
            {desktop ? (
              <SplitLayout
                className="workflow-exceptions__workspace"
                resizable
                resizeRight
                label="调整异常详情宽度"
                controls={detailID}
                storageKey="plush_erp_exception_detail_width"
                initialRatio={0.44}
                min={350}
                minOther={660}
                stackAt={1022}
              >
                <WorkflowExceptionTable split={wide && Boolean(selected)} items={current.data.items} selectedKey={selected?.key} detailID={detailID} onSelect={selectRecord} pagination={pagination} />
                {selected && (
                  <WorkflowExceptionDetails
                    key={JSON.stringify([selected.key, key, refreshKey])}
                    id={detailID}
                    item={selected}
                    focus={selectedKey === selected.key}
                    profile={profile}
                    onOpenTask={onOpenTask}
                    onClose={closeRecord}
                  />
                )}
              </SplitLayout>
            ) : current.data.items.length ? (
              current.data.items.map(renderException)
            ) : (
              <Empty
                variant={trackingRef ? 'inline' : 'default'}
                description={trackingRef?.kind === 'task' ? '本任务暂无可见异常' : trackingRef ? '本流程暂无可见异常' : '当前条件下没有可跟踪的异常'}
              />
            )}
            {compact && continuous ? (
              <MobileListContinuation
                scrollRef={scrollContainerRef}
                active={active && !current.refreshError && (!current.appendError || loadFeedback.visible)}
                waiting={loading || loadFeedback.retrying}
                loading={loading && appendPending.current}
                loaded={current.data.items.length}
                total={current.data.view_total}
                batchSize={WORK_CENTER_DEFAULT_PAGE_SIZE}
                hasMore={current.hasMore}
                error={loadFeedback.visible && !current.refreshError && current.appendError ? `${current.appendError}，已加载记录仍保留。` : ''}
                onMore={() => load({ append: true })}
                onRetry={loadFeedback.retry}
              />
            ) : compact ? (
              <div className="workflow-exceptions__more">
                {current.data.items.length ? <span role="status">{current.hasMore ? `已显示 ${current.data.items.length} / 共 ${current.data.view_total} 条` : `已显示全部 ${current.data.view_total} 条`}</span> : null}
                {current.appendError ? loadFeedback.visible && !current.refreshError ? <><p role="alert">{current.appendError}，已加载记录仍保留。</p><Button className="erp-icon-action" icon={recordActionIcons.reload} loading={loading || loadFeedback.retrying} onClick={loadFeedback.retry}>重新读取更多</Button></> : null : loading ? <Spin size="small" /> : current.hasMore ? <Button className="erp-icon-action" icon={recordActionIcons.more} onClick={() => load({ append: true })}>加载更多</Button> : null}
              </div>
            ) : !desktop ? <Pagination {...createWorkCenterTablePagination(pagination)} /> : null}
          </>
        )}
    </section>
  )
}
