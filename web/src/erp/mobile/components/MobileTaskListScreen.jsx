import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import {
  BarChartOutlined,
  CalendarOutlined,
  UnorderedListOutlined,
  HomeOutlined,
  InboxOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { recordActionIcons } from '../../components/business-list/recordActionIcons.jsx'
import { SEARCH_ICON } from '@/common/components/SearchInput.jsx'
import MobileWorkbenchSummary from './MobileWorkbenchSummary.jsx'
import { getWorkbenchSummaryOptions } from '../../utils/workbenchSummary.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { taskNeedsDesktop } from '../../utils/taskHandlingPolicy.mjs'
import { statusTagColor } from '../../utils/businessStatusTone.mjs'
import { WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'
import { routeRoleLabel, workflowTaskRouteRole } from '../../../common/utils/workflowRouteRole.mjs'
import { WORKFLOW_TASK_DUE_OPTIONS, taskListFilterRequest } from '../../utils/workflowTaskListFilters.mjs'
import { getWorkflowTaskSourceNo, getWorkflowTaskSourceTypeLabel } from '../../utils/dashboardTaskDisplay.mjs'
import { getWorkflowTaskAssigneeLabel } from '../../utils/workflowTaskEventPresentation.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import MobileMinePanel, { MobileMinePage } from './MobileMinePanel.jsx'
import useMobileMineNavigation from '../hooks/useMobileMineNavigation.js'
import useMobileLoginSessions from '../hooks/useMobileLoginSessions.js'
import FilterChip from '@/common/components/navigation/FilterChip'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import MobileProgressPanel from './MobileProgressPanel'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import MobileWorkflowTrackingPanel from './MobileWorkflowTrackingPanel.jsx'
import MobileListSearch, { MobileListSearchHost } from '@/common/components/navigation/MobileListSearch'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import SearchMatch, { matchesSearchText } from '@/common/components/SearchMatch'
import { getWorkflowTaskCalendar, listWorkflowRoleTasks } from '../../api/workflowApi.mjs'
import WorkflowTaskIdentity from '../../components/workflow/WorkflowTaskIdentity.jsx'
import BusinessCard from '@/common/components/layout/BusinessCard.jsx'
import { WorkflowTaskSource } from '../../components/workflow/WorkflowTaskCopy.jsx'
import WorkflowTaskTiming from '../../components/workflow/WorkflowTaskTiming.jsx'
import { WorkflowTaskBlockedTag } from '../../components/workflow/WorkflowTaskBlocker.jsx'
import WorkflowTaskStatusTag from '../../components/workflow/WorkflowTaskStatusTag.jsx'
import WorkflowTaskReason from '../../components/workflow/WorkflowTaskReason.jsx'
import { getWorkflowTaskReasonMeta } from '../../utils/workflowTaskReason.mjs'
import { getWorkflowTaskIdentity } from '../../utils/workflowTaskIdentity.mjs'
import MobileTaskListContent from './MobileTaskListContent.jsx'
import MobileTaskListOptions from './MobileTaskListOptions.jsx'
import MobileTaskHistoryOptions from './MobileTaskHistoryOptions.jsx'
import useWorkflowTaskAssignees from '../../hooks/useWorkflowTaskAssignees'
import {
  buildMobileRoleTaskQuery, mergeMobileRoleTaskPage, resolveMobileRoleTaskViewKey,
  MOBILE_TASK_SORT_OPTIONS, MOBILE_TASK_STATUS_OPTIONS,
} from '../../utils/mobileTaskQueries.mjs'
import { filterMobileRoleTaskView, mobileTaskShortcutDueChange, projectMobileRoleTaskView } from '../utils/mobileRoleTaskListView.mjs'
import { WORKFLOW_HISTORY_STATUS_OPTIONS, WORKFLOW_HISTORY_PERIOD_OPTIONS, workflowHistoryFilterSummary } from '../../utils/workflowRoleTaskHistory.mjs'
import { TASK_CALENDAR_PAGE_SIZE, TASK_CALENDAR_SELECTION_OPTIONS, taskCalendarSelectionMode, defaultTaskCalendarDate } from '../../utils/workflowTaskCalendar.mjs'
import MobileTaskListToolbar from './MobileTaskListToolbar.jsx'
import MobileTaskPullRefresh from './MobileTaskPullRefresh.jsx'
import MobileNavigationIcon from './MobileNavigationIcon.jsx'
import useMobileNavigationCounts from '../hooks/useMobileNavigationCounts'
import { usePageLoadFeedback } from '../../components/PageLoadFeedback.jsx'
import {
  MOBILE_LIST_BATCH_SIZES,
  MOBILE_LIST_KEYS,
  MOBILE_MAIN_TAB_KEYS,
  MOBILE_MESSAGE_TAB_KEYS,
  MOBILE_TASK_FILTER_KEYS,
  getMobileRoleLabel,
  getTaskSeverityView,
  resolveTaskBusinessChip,
  resolveTaskListMeta,
  resolveMobileTaskStatusLabel,
} from '../utils/mobileRoleTaskModel.mjs'

import WorkflowTaskCalendar from '../../components/workflow/WorkflowTaskCalendar.jsx'

const renderHistoryPeriods = (period, onChange) =>
  WORKFLOW_HISTORY_PERIOD_OPTIONS.map(({ value, label }) => (
    <FilterChip
      key={value}
      selected={period === value}
      removable={Boolean(value)}
      onClick={() => {
        const next = period === value ? '' : value
        if (period !== next) onChange({ period: next, dateFrom: '', dateTo: '' })
      }}
    >
      {label}
    </FilterChip>
  ))

function stripDuplicateSourceNo(title, sourceNo) {
  const normalizedTitle = String(title || '').trim()
  const normalizedNo = String(sourceNo || '').trim()
  if (!normalizedTitle || !normalizedNo) return normalizedTitle
  const suffixes = [` ${normalizedNo}`, `·${normalizedNo}`, ` · ${normalizedNo}`, `：${normalizedNo}`, `:${normalizedNo}`]
  for (const suffix of suffixes) {
    if (normalizedTitle.endsWith(suffix)) {
      const trimmed = normalizedTitle.slice(0, -suffix.length).trimEnd()
      if (trimmed) return trimmed
    }
  }
  return normalizedTitle
}

function renderTaskAssignee(task) {
  const assignee = getWorkflowTaskAssigneeLabel(task)
  return (
    <span className="mobile-task-source-summary__assignee" aria-label={`办理人：${assignee}`}>
      {task.owner_role_key ? <><span><SearchMatch>{getMobileRoleLabel(task.owner_role_key)}</SearchMatch></span>{' · '}</> : null}<span className="mobile-task-assignee-name"><SearchMatch>{assignee}</SearchMatch></span>
    </span>
  )
}

export default function MobileTaskListScreen({
  calendarState,
  activeFilterKey,
  progressAccess,
  canReadTasks,
  trackingSource,
  accessScopeKey,
  activeRoleKey,
  onOpenLinkedTask,
  activeMainTabKey,
  activeMessageTabKey,
  activeViewHasData,
  activeViewHasMore,
  activeViewLoaded,
  adminProfile,
  authoritativeTaskCounts,
  taskStatusCounts,
  canEnterDesktop,
  doneTasks,
  filterItems: scopedFilters,
  filteredTasks,
  handleLogout,
  handleOpenLegalNotice,
  handleMainScroll,
  handleSwitchEntry,
  handleSwitchMobileRole,
  mobileRoleOptions,
  initialLoading,
  loadError,
  appendError,
  restoreCount,
  restartPage,
  loadTasks,
  loadMoreActiveView,
  loading,
  loadingMore,
  loggingOut,
  riskTasks,
  riskScope,
  roleLabel,
  refreshScopeKey,
  runtimeBuildIdentity,
  serverDataTime,
  scrollContainerRef,
  selectedTask,
  setActiveFilterKey,
  setActiveMainTabKey,
  setActiveMessageTabKey,
  setDetailAction,
  setSelectedTaskID,
  taskSortKey,
  taskStatusKey,
  taskHistoryOptions,
  onTaskListOptionsChange,
  coveredByDetail,
  searchOpen,
  onSearchOpenChange,
  searchRefreshKey,
  visibleListLimitsByKey,
  setVisibleListLimitsByKey,
}) {
  const navigationId = useId()
  const navigationCounts = useMobileNavigationCounts({
    canReadTasks,
    adminProfile,
    roleKey: activeRoleKey,
    refreshRevision: authoritativeTaskCounts,
  })
  const isWorkbench = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.WORKBENCH
  const [workbenchView, setWorkbenchView] = useState('')
  const workbenchScroll = useRef({})
  const summaryOptions = getWorkbenchSummaryOptions(adminProfile).map((option) => ({
    ...option,
    tabId: `${navigationId}-summary-${option.value}-tab`,
    panelId: `${navigationId}-summary-${option.value}-panel`,
  }))
  const workbenchPanel = summaryOptions.find(({ value }) => value === workbenchView)?.value ?? summaryOptions[0]?.value
  const rememberWorkbenchScroll = () => {
    if (isWorkbench && scrollContainerRef.current) {
      workbenchScroll.current[workbenchPanel] = scrollContainerRef.current.scrollTop
    }
  }
  useLayoutEffect(() => {
    const scrollContainer = scrollContainerRef.current
    if (isWorkbench && scrollContainer) {
      scrollContainer.scrollTop = workbenchScroll.current[workbenchPanel] ?? 0
    }
  }, [isWorkbench, scrollContainerRef, workbenchPanel])
  const isProgress = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.PROGRESS
  const isSourceTracking = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.SOURCE_TRACKING
  const [trackedOrderID, setTrackedOrderID] = useState(null)
  const isRisk = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MESSAGES
  const [taskSearchTarget, setTaskSearchTarget] = useState(null)
  const [summarySearchTarget, setSummarySearchTarget] = useState(null)
  const listFeedback = usePageLoadFeedback({
    error: loadError,
    retry: loadTasks,
    enabled: canReadTasks && [MOBILE_MAIN_TAB_KEYS.TODO, MOBILE_MAIN_TAB_KEYS.DONE, MOBILE_MAIN_TAB_KEYS.MESSAGES].includes(activeMainTabKey) && !initialLoading && !(activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO && calendarState.layout === 'calendar'),
  })
  const countFeedback = usePageLoadFeedback({
    error: navigationCounts.error,
    retry: navigationCounts.refresh,
    priority: 10,
  })
  const historyFilterSummary = workflowHistoryFilterSummary(taskHistoryOptions)
  const isTasks = [
    MOBILE_MAIN_TAB_KEYS.TODO,
    MOBILE_MAIN_TAB_KEYS.DONE,
    MOBILE_MAIN_TAB_KEYS.MESSAGES,
  ].includes(activeMainTabKey)
  const canFilterTaskList = [
    MOBILE_MAIN_TAB_KEYS.TODO,
    MOBILE_MAIN_TAB_KEYS.MESSAGES,
  ].includes(activeMainTabKey)
  const taskFacets = useWorkflowTaskAssignees(adminProfile, activeRoleKey, canFilterTaskList || activeMainTabKey === MOBILE_MAIN_TAB_KEYS.DONE)
  const activeCalendar = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO && calendarState.layout === 'calendar' ? calendarState : null
  const calendarQuery = (options, keyword) => ({
    view_key: 'todo',
    role_key: activeRoleKey,
    ...taskListFilterRequest({ sourceType: options.sourceType, routeRole: options.routeRole }),
    ...(keyword ? { keyword } : {}),
    ...(options.statusKey ? { status_key: options.statusKey } : {}),
  })
  const calendarMode = activeCalendar && taskCalendarSelectionMode(activeCalendar.selection)
  const history = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.DONE
  const currentShortcut = isRisk ? activeMessageTabKey : activeFilterKey
  const overdueKey = isRisk ? MOBILE_MESSAGE_TAB_KEYS.NOTICE : MOBILE_TASK_FILTER_KEYS.OVERDUE
  const defaultShortcut = isRisk ? MOBILE_MESSAGE_TAB_KEYS.WARNING : MOBILE_TASK_FILTER_KEYS.ALL
  const overdueShortcut = canFilterTaskList && currentShortcut === overdueKey
  const filterTriggerRef = useRef(null)
  const taskFilterLabels = (options, selectionMode, hasOverdueShortcut = overdueShortcut) => [
    !history && !activeCalendar && !hasOverdueShortcut && options.due && `截止时间：${WORKFLOW_TASK_DUE_OPTIONS.find(({ value }) => value === options.due)?.label}`,
    options.routeRole && `任务路线：${routeRoleLabel(options.routeRole)}`,
    options.sourceType && `单据类型：${getWorkflowTaskSourceTypeLabel(options.sourceType)}`,
    options.statusKey && `${history ? '处理结果' : '任务状态'}：${(history ? WORKFLOW_HISTORY_STATUS_OPTIONS : MOBILE_TASK_STATUS_OPTIONS).find(({ value }) => value === options.statusKey)?.label}`,
    !history && !activeCalendar && options.sortKey !== 'newest' && `排序：${MOBILE_TASK_SORT_OPTIONS.find(({ value }) => value === options.sortKey)?.label}`,
    selectionMode && selectionMode !== 'date' && TASK_CALENDAR_SELECTION_OPTIONS.find(({ value }) => value === selectionMode)?.label,
  ].filter(Boolean)
  // Visible shortcuts already show their selection and clear action.
  const filterSummary = taskFilterLabels(taskHistoryOptions, calendarMode)
  const filterCount = filterSummary.length
  const layoutToggle = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO ? (
    <Button
      className="mobile-list-view-trigger mobile-task-layout-toggle"
      type={activeCalendar ? 'primary' : 'default'}
      icon={activeCalendar ? <CalendarOutlined aria-hidden="true" /> : <UnorderedListOutlined aria-hidden="true" />}
      aria-pressed={Boolean(activeCalendar)}
      aria-label={calendarState.layout === 'calendar' ? '切换到列表' : '切换到日历'}
      title={activeCalendar ? '当前为日历，点击切换到列表' : '当前为列表，点击切换到日历'}
      onClick={() => calendarState.change({ layout: calendarState.layout === 'calendar' ? 'list' : 'calendar' })}
    />
  ) : null
  const resetTaskFilters = () => {
    onTaskListOptionsChange({
      statusKey: '',
      routeRole: '',
      sourceType: '',
      ...(!history ? { sortKey: activeCalendar ? taskSortKey : 'newest' } : {}),
      ...(taskHistoryOptions.due && !overdueShortcut ? { due: '' } : {}),
    })
    if (activeCalendar) activeCalendar.change({ selection: defaultTaskCalendarDate(activeCalendar.month) })
  }
  const navigationItems = [
    ...(canReadTasks ? [{ key: 'tasks', label: '待办', Icon: InboxOutlined }] : []),
    ...(progressAccess?.enabled ? [{ key: MOBILE_MAIN_TAB_KEYS.PROGRESS, label: '进度', Icon: BarChartOutlined }] : []),
    ...(summaryOptions.length ? [{ key: MOBILE_MAIN_TAB_KEYS.WORKBENCH, label: '汇总', Icon: HomeOutlined }] : []),
    { key: MOBILE_MAIN_TAB_KEYS.MINE, label: '我的', Icon: UserOutlined },
  ]
  const activeNavigationKey = isTasks || isSourceTracking ? 'tasks' : activeMainTabKey
  const isMine = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MINE
  const mine = useMobileMineNavigation(isMine, accessScopeKey)
  const logins = useMobileLoginSessions(isMine ? adminProfile?.id : null, mine.page === 'devices')

  // 风险视图与待办共用任务导航，但各自读取和保存查询条件。
  // Removing the overdue shortcut changes the count scope. Sorting never does.
  const unfilteredCounts = !taskHistoryOptions.keyword && !taskHistoryOptions.routeRole && !taskHistoryOptions.sourceType &&
    !taskHistoryOptions.statusKey && navigationCounts.riskScope === riskScope
    ? navigationCounts.counts : null
  const filterItems = overdueShortcut && !isRisk ? scopedFilters.map((item) =>
    item.key === overdueKey ? item : {
      ...item,
      count: unfilteredCounts?.[item.key === MOBILE_TASK_FILTER_KEYS.APPROVAL ? 'approval' : 'todo'] ?? null,
    }) : scopedFilters
  const riskCount = navigationCounts.counts?.risk
  const riskLabel = (isWorkbench ? navigationCounts.riskScope : riskScope) === 'supervised' ? '跨岗风险' : '风险'
  const activeTodoListKey =
    activeFilterKey === MOBILE_TASK_FILTER_KEYS.APPROVAL
      ? MOBILE_LIST_KEYS.APPROVAL
      : MOBILE_LIST_KEYS.TODO
  const activeFilterLabel =
    filterItems.find((item) => item.key === activeFilterKey)?.label || '当前'
  const listLoadingProps = {
    loading,
    pending: !activeViewHasData && !loadError && (loading || !activeViewLoaded),
    initialLoading,
  }
  const getListBatchSize = (listKey) =>
    MOBILE_LIST_BATCH_SIZES[listKey] || Number.POSITIVE_INFINITY

  const getVisibleListLimit = (items, listKey) => {
    const batchSize = getListBatchSize(listKey)
    const configuredLimit = Number(visibleListLimitsByKey[listKey] || 0)
    const visibleLimit = configuredLimit > 0 ? configuredLimit : batchSize
    return Math.min(items.length, visibleLimit)
  }

  const revealNextTaskBatch = async (items, listKey) => {
    const visible = getVisibleListLimit(items, listKey)
    const hasLoadedRows = items.length > visible
    if (!hasLoadedRows && !(await loadMoreActiveView())) return
    const limit = visible + getListBatchSize(listKey)
    setVisibleListLimitsByKey((current) => ({
      ...current,
      [listKey]: hasLoadedRows ? Math.min(limit, items.length) : limit,
    }))
  }

  const resetVisibleListLimit = (listKey) => {
    setVisibleListLimitsByKey((current) => {
      const next = { ...current }
      delete next[listKey]
      return next
    })
  }

  const getVisibleListItems = (items, listKey) =>
    items.slice(0, getVisibleListLimit(items, listKey))

  const renderTaskContinuation = (items, listKey, total, showCount = true) => {
    // 恢复原任务时只由恢复入口续读，普通增量会覆盖原来的可见行数。
    if (restoreCount > 0) return null
    const visibleLimit = getVisibleListLimit(items, listKey)
    return (
      <MobileListContinuation
        scrollRef={scrollContainerRef}
        active={!coveredByDetail && !searchOpen && !loadError}
        waiting={loading}
        loading={loadingMore}
        error={appendError}
        hasMore={visibleLimit < items.length || activeViewHasMore}
        loaded={visibleLimit}
        total={total}
        unit="条任务"
        batchSize={items.length > visibleLimit ? Math.min(getListBatchSize(listKey), items.length - visibleLimit) : getListBatchSize(listKey)}
        showCount={showCount}
        onMore={() => revealNextTaskBatch(items, listKey)}
        onRetry={() => loadMoreActiveView().then((success) => {
          if (success) {
            setVisibleListLimitsByKey((current) => ({
              ...current,
              [listKey]: visibleLimit + getListBatchSize(listKey),
            }))
          }
        })}
      />
    )
  }

  const openTaskBucket = ({
    mainTabKey = MOBILE_MAIN_TAB_KEYS.TODO,
    filterKey = MOBILE_TASK_FILTER_KEYS.ALL,
    listKey = MOBILE_LIST_KEYS.TODO,
  } = {}) => {
    rememberWorkbenchScroll()
    setActiveMainTabKey(mainTabKey)
    if (mainTabKey === MOBILE_MAIN_TAB_KEYS.TODO) {
      setActiveFilterKey(filterKey)
    }
    setSelectedTaskID(null)
    setDetailAction(null)
    if (
      mainTabKey !== MOBILE_MAIN_TAB_KEYS.MINE &&
      activeMainTabKey !== MOBILE_MAIN_TAB_KEYS.MINE
    ) {
      resetVisibleListLimit(listKey)
    }
  }

  const renderTaskCard = (task, { history = false, messageTone = '', keyword = '', onOpen } = {}) => {
    const severity = getTaskSeverityView(task)
    const identity = getWorkflowTaskIdentity(task)
    const routeRole = workflowTaskRouteRole(task)
    const sourceNo = task.display_context?.available === false ? '' : getWorkflowTaskSourceNo(task)
    const listMeta = !task.display_context && !identity.items.length ? resolveTaskListMeta(task) : ''
    const isSelected = String(selectedTask?.id) === String(task.id)
    const blocked = task.task_status_key === WorkflowTaskStatus.BLOCKED
    const businessLabel = history ? '' : resolveTaskBusinessChip(task)
    const showBusiness = businessLabel && !blocked && businessLabel !== resolveMobileTaskStatusLabel(task)
    const reason = getWorkflowTaskReasonMeta(task)
    // 普通阻塞也属于服务端高风险。此处只区分卡片提示，不改变风险归类或办理权限。
    const waiting = blocked && task.alert_type === 'blocked' && severity.tone !== 'overdue' && !task.is_escalated && !task.is_urged
    const statusLabel = history || task.task_status_key === WorkflowTaskStatus.BLOCKED
      ? resolveMobileTaskStatusLabel(task)
      : severity.tone === 'regular' ? '待处理' : severity.label
    const tagColor = history ? statusTagColor('task', task.task_status_key) : severity.tagColor
    return (
      <BusinessCard
        key={task.id}
        mobile
        compact
        label={`查看${getWorkflowTaskDisplayName(task)}${history ? '处理结果' : '详情'}`}
        selected={isSelected}
        data-mobile-task-id={task.id}
        data-task-code={task.task_code || undefined}
        className={`erp-mobile-list-item mobile-task-list-row${messageTone ? ` mobile-role-message-card mobile-role-message-card--${messageTone}` : ''}`}
        onOpen={onOpen || (() => {
          setSelectedTaskID(task.id)
          setDetailAction(null)
        })}
      >
        <WorkflowTaskIdentity
          task={task}
          keyword={keyword}
          compact
          layout="table"
          copyable={false}
          showTaskName
          renderCompactTitle={(title) => (
            <strong><SearchMatch>{stripDuplicateSourceNo(title, sourceNo)}</SearchMatch></strong>
          )}
          status={blocked ? (
            <WorkflowTaskBlockedTag className="mobile-task-list-status" />
          ) : (
            <WorkflowTaskStatusTag className="mobile-task-list-status" color={tagColor} tone={history ? undefined : severity.tone}>
              {statusLabel}
            </WorkflowTaskStatusTag>
          )}
          source={<WorkflowTaskSource task={task} copyable={false} showUnavailable={false} />}
        />
        {matchesSearchText(task.task_no, keyword) && <div className="mobile-task-list-row__meta">任务编号：<SearchMatch>{task.task_no}</SearchMatch></div>}
        {listMeta ? <div className="mobile-task-list-row__meta"><SearchMatch>{listMeta}</SearchMatch></div> : null}
        <BusinessCard.Footer className="mobile-task-list-row__footer">
          <span className="mobile-task-list-row__footer-meta">
            {renderTaskAssignee(task)}
            {!history && routeRole.critical ? <span className="mobile-task-list-row__critical">关键路径</span> : null}
            {showBusiness ? <span className="mobile-task-list-business-value"><SearchMatch>{businessLabel}</SearchMatch></span> : null}
            {!history && taskNeedsDesktop(task) ? <span className="mobile-task-list-row__desktop">电脑办理</span> : null}
          </span>
          <WorkflowTaskTiming task={task} includeKeys={['due', 'ended']} showDueRisk={blocked || severity.tone !== 'overdue'} />
        </BusinessCard.Footer>
        <WorkflowTaskReason
          meta={blocked && !reason?.value ? { kind: 'blocked', value: '暂无可见说明' } : reason}
          showLabel={!blocked}
          compactNote={!matchesSearchText(reason?.value, keyword)}
          waiting={waiting}
        />
      </BusinessCard>
    )
  }
  const renderTaskRow = (task) => renderTaskCard(task)

  const renderTaskFilters = () => {
    return (
      <HorizontalScroll
        data-testid="mobile-role-task-filters"
        className={`mobile-role-task-filters mobile-role-task-filters--${activeFilterKey}`}
        role="group"
        aria-label="任务快捷筛选"
      >
        {filterItems.map((item) => {
          const active = item.key === activeFilterKey
          const countAvailable =
            Number.isSafeInteger(item.count) && item.count >= 0
          return (
            <FilterChip
              key={item.key}
              data-testid={`mobile-role-filter-${item.key}`}
              selected={active}
              count={countAvailable ? item.count : '—'}
              removable={item.key !== MOBILE_TASK_FILTER_KEYS.ALL}
              aria-label={`${item.ariaLabel || item.label}，${
                countAvailable ? `共 ${item.count} 条` : '数量暂不可用'
              }`}
              className="mobile-role-task-filter"
              onClick={() => {
                const next = active ? MOBILE_TASK_FILTER_KEYS.ALL : item.key
                setActiveFilterKey(next)
                setSelectedTaskID(null)
                setDetailAction(null)
                resetVisibleListLimit(
                  next === MOBILE_TASK_FILTER_KEYS.APPROVAL
                    ? MOBILE_LIST_KEYS.APPROVAL
                    : MOBILE_LIST_KEYS.TODO
                )
              }}
            >
              {item.label}
            </FilterChip>
          )
        })}
      </HorizontalScroll>
    )
  }

  const renderEmptyState = (description) =>
    !activeViewLoaded || loading || loadError ? null : <Empty description={description} />

  const renderListFeedback = () => (
    <>
      <MobileTaskPullRefresh
        key={`${refreshScopeKey}|${activeMainTabKey}|${activeFilterKey}|${activeMessageTabKey}`}
        scrollContainerRef={scrollContainerRef}
        enabled
        busy={loading || loadingMore || initialLoading}
        onRefresh={loadTasks}
        lastUpdated={serverDataTime}
      />
      {restoreCount > 0 && !loadError && (
        <section className="mobile-role-load-error mx-4 mt-4 rounded-2xl border px-4 py-4" role="alert">
          <strong>上次查看的任务还没读到，已保留前 {restoreCount} 项。</strong>
          <p>{restartPage ? '原清单已过期，将保留筛选重新读取。' : appendError}</p>
          <Button className="erp-icon-action" icon={appendError ? recordActionIcons.reload : SEARCH_ICON} onClick={loadMoreActiveView} disabled={loading || loadingMore}>
            {appendError ? '重试并返回原任务' : '继续查找原任务'}
          </Button>
        </section>
      )}
      {listFeedback.visible ? (
        <section
          className="mobile-role-load-error mx-4 mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-red-800"
          role="alert"
        >
          <strong className="block text-base">任务加载失败</strong>
          <p className="mt-1 text-sm leading-6">
            {loadError}。
            {activeViewHasData
              ? '当前保留上次已加载内容。'
              : '当前没有可确认的任务数据，请重试。'}
          </p>
          <button
            type="button"
            className="erp-icon-action mt-3 min-h-11 rounded-xl border border-red-300 bg-white px-4 text-sm font-semibold text-red-700"
            onClick={listFeedback.retry}
            disabled={loading || listFeedback.retrying}
          >
            {recordActionIcons.reload}
            {loading ? '重新加载中' : '重新加载'}
          </button>
        </section>
      ) : null}
    </>
  )

  const renderTodoPanel = () => (
    <>
      {renderListFeedback()}
      <section className="mobile-task-results">
        <MobileTaskListContent {...listLoadingProps} label={`正在加载${activeFilterLabel}任务`}>
          {activeViewLoaded ? (
            <div
              className="erp-sr-only"
              data-testid="mobile-task-list-range"
              aria-live="polite"
            >
              已显示 {getVisibleListItems(filteredTasks, activeTodoListKey).length} 项
              {' / '}共 {filterItems.find((item) => item.key === activeFilterKey)?.count ?? '—'} 项
            </div>
          ) : null}
          {filteredTasks.length === 0 ? (
            !activeViewHasMore && renderEmptyState('当前筛选下暂无任务')
          ) : (
            <div className="mobile-task-card-list">
              {getVisibleListItems(filteredTasks, activeTodoListKey).map(renderTaskRow)}
            </div>
          )}
          {renderTaskContinuation(
            filteredTasks,
            activeTodoListKey,
            filterItems.find((item) => item.key === activeFilterKey)?.count
          )}
        </MobileTaskListContent>
      </section>
    </>
  )

  const renderDoneTaskItem = (task) => renderTaskCard(task, { history: true })

  const renderDonePanel = () => (
    <>
      {renderListFeedback()}
      <section className="mobile-task-results mobile-task-history" aria-label="已办任务">
        <MobileTaskListContent {...listLoadingProps} label="正在加载已办任务">
          <div className="mobile-task-card-list">
            {doneTasks.length === 0
              ? renderEmptyState(historyFilterSummary ? '当前筛选下暂无已办任务' : '暂无已办任务')
              : getVisibleListItems(doneTasks, MOBILE_LIST_KEYS.DONE).map(renderDoneTaskItem)}
          </div>
          {activeViewLoaded ? (
            <div className="mobile-task-history-summary" role="status">
              已显示 {getVisibleListItems(doneTasks, MOBILE_LIST_KEYS.DONE).length} / 共{' '}
              <span
                data-testid="mobile-role-done-count"
                aria-label={
                  authoritativeTaskCounts
                    ? `已办任务共 ${authoritativeTaskCounts.history} 条，当前已加载 ${doneTasks.length} 条`
                    : `已办任务总数暂不可用，当前已加载 ${doneTasks.length} 条`
                }
              >
                {authoritativeTaskCounts?.history ?? '—'}
              </span>{' '}
              条
            </div>
          ) : null}
          {renderTaskContinuation(doneTasks, MOBILE_LIST_KEYS.DONE, authoritativeTaskCounts?.history, false)}
        </MobileTaskListContent>
      </section>
    </>
  )

  const riskFilterItems = [
    {
      key: MOBILE_MESSAGE_TAB_KEYS.WARNING,
      label: riskScope === 'supervised' ? riskLabel : '全部',
      ariaLabel: riskLabel,
      // 只选超时时，全部按钮指向不带该条件的清单，不能把超时数显示成风险总数。
      count: isRisk && overdueShortcut
        ? unfilteredCounts?.risk ?? '—'
        : authoritativeTaskCounts?.risk ?? '—',
    },
    {
      key: MOBILE_MESSAGE_TAB_KEYS.NOTICE,
      label: '超时',
      count: authoritativeTaskCounts?.overdue ?? '—',
    },
  ]

  const renderRiskFilters = () => {
    return (
      <HorizontalScroll
        data-testid="mobile-role-risk-filters"
        className="mobile-role-task-filters mobile-role-risk-filters"
        role="group"
        aria-label="风险类别"
      >
        {riskFilterItems.map((item) => {
          const active = item.key === activeMessageTabKey
          const countAvailable =
            Number.isSafeInteger(item.count) && item.count >= 0
          return (
            <FilterChip
              key={item.key}
              selected={active}
              count={countAvailable ? item.count : '—'}
              removable={item.key !== MOBILE_MESSAGE_TAB_KEYS.WARNING}
              data-testid={`mobile-role-risk-filter-${item.key}`}
              aria-label={`${item.ariaLabel || item.label}，${
                countAvailable ? `共 ${item.count} 条` : '数量暂不可用'
              }`}
              className="mobile-role-task-filter"
              onClick={() => {
                const next = active ? MOBILE_MESSAGE_TAB_KEYS.WARNING : item.key
                setActiveMessageTabKey(next)
              }}
            >
              {item.label}
            </FilterChip>
          )
        })}
      </HorizontalScroll>
    )
  }

  const renderRiskPanel = () => {
    const overdue = activeMessageTabKey === MOBILE_MESSAGE_TAB_KEYS.NOTICE
    const listKey = overdue ? MOBILE_LIST_KEYS.NOTICE : MOBILE_LIST_KEYS.WARNING
    const label = overdue ? '超时' : '风险'
    return (
      <>
        {renderListFeedback()}
        <div className="mobile-role-messages">
          <MobileTaskListContent {...listLoadingProps} label={`正在加载${label}任务`}>
            <section className="mobile-role-message-section" aria-label={overdue ? '超时任务' : `${riskLabel}任务`}>
              {riskTasks.length ? (
                <div className="mobile-task-card-list">
                  {getVisibleListItems(riskTasks, listKey).map((task) =>
                    renderTaskCard(task, { messageTone: overdue ? 'notice' : 'warning' })
                  )}
                </div>
              ) : renderEmptyState(`暂无${label}任务`)}
              {renderTaskContinuation(riskTasks, listKey, authoritativeTaskCounts?.[overdue ? 'overdue' : 'risk'])}
            </section>
          </MobileTaskListContent>
        </div>
      </>
    )
  }

  const renderActiveTabPanel = () => {
    if (isWorkbench || isProgress || !canReadTasks && !isMine) return null
    if (isSourceTracking) {
      return <MobileWorkflowTrackingPanel accessScope={accessScopeKey} source={trackingSource} scrollContainerRef={scrollContainerRef} onOpenTask={onOpenLinkedTask} searchTarget={taskSearchTarget} coveredByDetail={coveredByDetail} />
    }
    if (activeMainTabKey === MOBILE_MAIN_TAB_KEYS.DONE) {
      return renderDonePanel()
    }
    if (activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MESSAGES) {
      return renderRiskPanel()
    }
    if (activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MINE) {
      return (
        <MobileMinePanel
          navigation={mine}
          logins={logins}
          identity={runtimeBuildIdentity}
          adminProfile={adminProfile}
          activeRoleKey={activeRoleKey}
          mobileRoleOptions={mobileRoleOptions}
          handleSwitchMobileRole={handleSwitchMobileRole}
          canEnterDesktop={canEnterDesktop}
          handleSwitchEntry={handleSwitchEntry}
          handleOpenLegalNotice={handleOpenLegalNotice}
          handleLogout={handleLogout}
          loggingOut={loggingOut}
        />
      )
    }
    if (calendarState.layout === 'calendar') {
      return <WorkflowTaskCalendar
        mobile
        state={calendarState}
        scopeKey={accessScopeKey}
        query={calendarQuery(taskHistoryOptions)}
        scrollRef={scrollContainerRef}
        active={!coveredByDetail && !searchOpen}
        onOpenTask={(task) => onOpenLinkedTask(task.id)}
      />
    }
    return renderTodoPanel()
  }

  const renderBottomNavigation = () => (
    <SlidingTabList
      className="mobile-role-bottom-nav"
      style={{
        gridTemplateColumns: `repeat(${navigationItems.length}, minmax(0, 1fr))`,
      }}
      aria-label="移动端主导航"
      data-testid="mobile-role-bottom-nav"
    >
      {navigationItems.map(({ key, label, Icon }) => {
        const active = key === activeNavigationKey
        const badgeCount = key === 'tasks' ? navigationCounts.counts?.todo : undefined
        const countDescription = Number.isSafeInteger(badgeCount)
          ? `${badgeCount} 项待办${navigationCounts.error ? '，数量待更新' : ''}`
          : undefined
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={label}
            aria-describedby={
              countDescription ? `${navigationId}-${key}-count` : undefined
            }
            data-testid={`mobile-role-nav-${key}`}
            aria-current={active ? 'page' : undefined}
            className={`mobile-role-bottom-nav__item ${active ? 'mobile-role-bottom-nav__item--active' : ''}`}
            onClick={() => {
              if (active && key !== 'tasks') return
              if (key === 'tasks' && calendarState.layout === 'calendar') calendarState.change({ layout: 'list' })
              openTaskBucket({
                mainTabKey: key === 'tasks' ? MOBILE_MAIN_TAB_KEYS.TODO : key,
                filterKey: MOBILE_TASK_FILTER_KEYS.ALL,
              })
            }}
          >
            <MobileNavigationIcon Icon={Icon} count={badgeCount} />
            <span className="mobile-role-bottom-nav__label">{label}</span>
            {countDescription && (
              <span id={`${navigationId}-${key}-count`} className="sr-only">
                {countDescription}
              </span>
            )}
          </button>
        )
      })}
    </SlidingTabList>
  )
  const activeTabLabel = isRisk ? riskLabel :
    navigationItems.find((item) => item.key === activeNavigationKey)?.label || '任务'
  const hasTaskSearch = canFilterTaskList || history
  const searchShortcuts = isRisk ? riskFilterItems : filterItems
  const renderSearchShortcuts = (filters, onChange) => {
    if (history) return renderHistoryPeriods(filters.period, onChange)
    if (activeCalendar) {
      return (
        <FilterChipGroup
          aria-label="任务截止"
          options={TASK_CALENDAR_SELECTION_OPTIONS}
          value={taskCalendarSelectionMode(filters.calendarSelection)}
          onChange={(value) => onChange({ calendarSelection: value === 'date' ? defaultTaskCalendarDate(activeCalendar.month) : value })}
        />
      )
    }
    return searchShortcuts.map(({ key, label, ariaLabel }) => {
      const selected = filters.shortcut === key
      return (
        <FilterChip
          key={key}
          selected={selected}
          removable={key !== defaultShortcut}
          aria-label={ariaLabel || label}
          onClick={() => {
            const next = selected ? defaultShortcut : key
            if (next !== filters.shortcut) {
              onChange({ shortcut: next, ...mobileTaskShortcutDueChange(filters.shortcut, next, overdueKey) })
            }
          }}
        >
          {label}
        </FilterChip>
      )
    })
  }
  const taskSearch = hasTaskSearch ? (
    <MobileListSearch
      key={activeMainTabKey}
      triggerContainer={taskSearchTarget}
      aria-label="搜索任务编号、订单、产品、物料或款号"
      placeholder="搜任务或单号"
      searchHint="可搜索：任务编号、任务、单号、产品、款号、物料、处理原因"
      browseFilters={{ ...taskHistoryOptions, shortcut: currentShortcut, calendarSelection: activeCalendar?.selection }}
      renderShortcuts={renderSearchShortcuts}
      scope={(filters) => {
        const selection = filters.calendarSelection
        const selectionMode = selection && taskCalendarSelectionMode(selection)
        const period = WORKFLOW_HISTORY_PERIOD_OPTIONS.find(({ value }) => value && value === filters.period)?.label
        const shortcut = searchShortcuts.find(({ key }) => key === filters.shortcut)?.label
        const base = isRisk ? (filters.shortcut === MOBILE_MESSAGE_TAB_KEYS.NOTICE ? `${riskLabel} · 超时` : riskLabel) : history ? '已办' : selection
          ? `待办日历 · ${selectionMode === 'date' ? selection : TASK_CALENDAR_SELECTION_OPTIONS.find(({ value }) => value === selectionMode)?.label}`
          : ['待办', filters.shortcut !== defaultShortcut && shortcut].filter(Boolean).join(' · ')
        return [base, period, ...taskFilterLabels(filters, null, filters.shortcut === overdueKey)].filter(Boolean).join(' · ')
      }}
      renderFilters={(options, onChange) => {
        const hasOverdueShortcut = options.shortcut === overdueKey
        const summary = taskFilterLabels(options, null, hasOverdueShortcut)
        const onReset = () => onChange({
          statusKey: '',
          routeRole: '',
          sourceType: '',
          ...(history ? {} : {
            sortKey: 'newest',
            ...(!hasOverdueShortcut ? { due: '' } : {}),
          }),
        })
        return history ? (
          <MobileTaskHistoryOptions options={options} sourceTypes={taskFacets.sourceTypes} onChange={onChange} count={summary.length} summary={summary} onReset={onReset} />
        ) : (
          <MobileTaskListOptions
            contextLabel={isRisk ? '风险' : '任务'}
            showSort={!activeCalendar}
            showDue={!hasOverdueShortcut}
            showCalendarSelection={false}
            sortKey={options.sortKey}
            statusKey={options.statusKey}
            options={options}
            sourceTypes={taskFacets.sourceTypes}
            calendarState={activeCalendar}
            onChange={onChange}
            count={summary.length}
            summary={summary}
            onReset={onReset}
          />
        )
      }}
      loadPage={async ({ keyword, filters, cursor, previous, signal }) => {
        if (activeCalendar) {
          const offset = cursor?.offset || 0
          const page = await getWorkflowTaskCalendar({
            ...calendarQuery(filters, keyword),
            calendar_month: activeCalendar.month,
            calendar_selection: filters.calendarSelection,
            limit: TASK_CALENDAR_PAGE_SIZE,
            ...(cursor ? { calendar_offset: offset, calendar_revision: cursor.revision } : {}),
          }, { signal })
          const restart = cursor && cursor.revision !== page.revision
          const nextOffset = (restart ? 0 : offset) + page.items.length
          return {
            items: page.items,
            total: page.total,
            replace: restart,
            nextCursor: page.items.length && nextOffset < page.total ? { offset: nextOffset, revision: page.revision } : null,
          }
        }
        const searchViewKey = resolveMobileRoleTaskViewKey({ mainTabKey: activeMainTabKey, filterKey: filters.shortcut })
        const page = await listWorkflowRoleTasks(buildMobileRoleTaskQuery({
          ...filters, roleKey: activeRoleKey, viewKey: searchViewKey, keyword, cursor,
        }), { signal })
        const slot = mergeMobileRoleTaskPage(previous?.data, page, { append: Boolean(previous), viewKey: searchViewKey })
        const items = projectMobileRoleTaskView(searchViewKey, slot, activeRoleKey)
        return {
          items: isRisk || history ? items : filterMobileRoleTaskView(items, filters.shortcut),
          total: slot.count_summary?.counts[searchViewKey],
          nextCursor: slot.has_more ? slot.next_cursor : null,
          data: slot,
          replace: true,
        }
      }}
      renderPage={({ items }, keyword, filters) => (
        <div className="mobile-task-results">
          <div className="mobile-task-card-list">
            {items.map((task) => renderTaskCard(task, {
              history,
              keyword,
              messageTone: isRisk ? (filters.shortcut === MOBILE_MESSAGE_TAB_KEYS.NOTICE ? 'notice' : 'warning') : '',
              onOpen: () => onOpenLinkedTask(task.id),
            }))}
          </div>
        </div>
      )}
    />
  ) : null

  const list = (
    <MobileListSearchHost
      hidden={coveredByDetail || Boolean(mine.page)}
      className="mobile-role-tasks-page mobile-role-tasks-page--tabs erp-mobile-controls md:rounded-[28px] md:border md:border-slate-200 md:shadow-xl"
      onOpenChange={onSearchOpenChange}
      refreshKey={searchRefreshKey}
    >
      {isWorkbench && (
        <header className="mobile-task-workbench__navigation erp-mobile-action-row">
          <div className="mobile-task-workbench__head">
            <h2>业务汇总</h2>
            <div ref={setSummarySearchTarget} className="erp-mobile-list-search-slot" />
          </div>
          {summaryOptions.length > 0 && (
            <SlidingTabList
              block
              fitLabels
              aria-label="业务汇总视图"
              value={workbenchPanel}
              options={summaryOptions}
              onChange={(next) => {
                rememberWorkbenchScroll()
                setWorkbenchView(next)
              }}
            />
          )}
        </header>
      )}
      <div className="mobile-workspace-navigation" hidden={!isTasks && !isSourceTracking}>
        <div className="mobile-workspace-task-views">
          {isSourceTracking ? (
            <Button icon={recordActionIcons.back} className="erp-icon-action mobile-workspace-source-back" type="link" size="small" onClick={() => openTaskBucket({ mainTabKey: MOBILE_MAIN_TAB_KEYS.TODO })}>
              返回任务列表
            </Button>
          ) : <SlidingTabList
            block
            className="mobile-workspace-primary-tabs"
            aria-label="任务状态"
            value={activeMainTabKey}
            options={[
              {
                value: MOBILE_MAIN_TAB_KEYS.TODO,
                label: (
                  <>
                    <span>待办</span>{' '}
                    <span>{navigationCounts.counts?.todo ?? ''}</span>
                  </>
                ),
              },
              {
                value: MOBILE_MAIN_TAB_KEYS.DONE,
                label: (
                  <>
                    <span>已办</span>{' '}
                    <span>{navigationCounts.counts?.history ?? ''}</span>
                  </>
                ),
              },
              {
                value: MOBILE_MAIN_TAB_KEYS.MESSAGES,
                label: (
                  <>
                    <span>风险</span>
                    {!isRisk && riskCount > 0 && (
                      <span className="mobile-task-risk-count" data-testid="mobile-task-risk-count">{riskCount}</span>
                    )}
                  </>
                ),
              },
            ]}
            onChange={(key) =>
              openTaskBucket({
                mainTabKey: key,
                filterKey: activeFilterKey,
              })
            }
          />}
          {isSourceTracking && trackingSource?.source_type === 'sales_order' &&
            progressAccess?.enabled && progressAccess.global && progressAccess.sales && (
              <Button
                className="erp-icon-action mobile-workspace-source-back"
                icon={<BarChartOutlined />}
                type="link"
                size="small"
                onClick={() => {
                  setTrackedOrderID(trackingSource.source_id)
                  setActiveMainTabKey(MOBILE_MAIN_TAB_KEYS.PROGRESS)
                }}
              >
                查看整单进度
              </Button>
            )}
          <div ref={setTaskSearchTarget} className="erp-mobile-list-search-slot mobile-workspace-task-search" />
        </div>
      </div>
      <div
        ref={scrollContainerRef}
        style={{ display: isProgress ? 'none' : undefined }}
        className={`mobile-role-tasks-page__scroll${
          activeMainTabKey !== MOBILE_MAIN_TAB_KEYS.MINE
            ? ' mobile-role-tasks-page__scroll--pull-refresh'
            : ''
        }`}
        data-testid="mobile-role-scroll"
        aria-busy={!isSourceTracking && initialLoading ? 'true' : 'false'}
        data-refreshing={!isSourceTracking && (loading || loadingMore) ? 'true' : 'false'}
        onScroll={handleMainScroll}
      >
        <header className="erp-sr-only" data-testid="mobile-task-list-header">
          <div className="flex min-w-0 items-center gap-2">
            <h1
              className="shrink-0 text-xl font-semibold tracking-normal text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500"
              data-testid="mobile-role-list-heading"
              tabIndex={-1}
            >
              {activeTabLabel}
            </h1>
            <span
              className="min-w-0 truncate text-sm text-slate-500"
              aria-label={`${adminProfile?.is_super_admin === true ? '任务查看范围' : '当前岗位'}：${roleLabel}`}
            >
              {roleLabel}
            </span>
          </div>
        </header>

        <MobileTaskListToolbar scrollContainerRef={scrollContainerRef} hidden={isWorkbench || isSourceTracking || activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MINE}>
          {taskSearch}
          {hasTaskSearch && (
            <div className="mobile-role-task-query erp-mobile-action-row">
              {activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO && !activeCalendar && renderTaskFilters()}
              {history && (
                <HorizontalScroll className="mobile-role-task-filters" role="group" aria-label="已办快捷筛选">
                  {renderHistoryPeriods(taskHistoryOptions.period, onTaskListOptionsChange)}
                </HorizontalScroll>
              )}
              {isRisk && renderRiskFilters()}
              {layoutToggle}
              {history ? (
                <MobileTaskHistoryOptions counts={taskStatusCounts} loading={loading} options={taskHistoryOptions} onChange={onTaskListOptionsChange} sourceTypes={taskFacets.sourceTypes} count={filterCount} summary={filterSummary} onReset={resetTaskFilters} triggerRef={filterTriggerRef} />
              ) : (
                <MobileTaskListOptions
                  showSort={!activeCalendar}
                  counts={taskStatusCounts}
                  loading={loading}
                  key={activeMainTabKey}
                  contextLabel={isRisk ? '风险' : '任务'}
                  sortKey={taskSortKey}
                  statusKey={taskStatusKey}
                  options={taskHistoryOptions}
                  sourceTypes={taskFacets.sourceTypes}
                  calendarState={activeCalendar}
                  onChange={onTaskListOptionsChange}
                  count={filterCount}
                  summary={filterSummary}
                  onReset={resetTaskFilters}
                  triggerRef={filterTriggerRef}
                />
              )}
            </div>
          )}
        </MobileTaskListToolbar>
        {renderActiveTabPanel()}
        {summaryOptions.map((option) => (
          <MobileWorkbenchSummary
            key={option.value}
            profile={adminProfile}
            option={option}
            visible={isWorkbench && option.value === workbenchPanel}
            searchTarget={summarySearchTarget}
            coveredByDetail={coveredByDetail}
            refreshKey={searchRefreshKey}
            scrollRef={scrollContainerRef}
            tasks={filteredTasks}
            onOpen={setSelectedTaskID}
          />
        ))}
        <MobileBackToTop enabled={!isProgress} />
      </div>

      {progressAccess?.enabled && (
        <MobileProgressPanel
          key={accessScopeKey}
          active={isProgress}
          trackedOrderID={trackedOrderID}
          onTrackedOrderChange={setTrackedOrderID}
          searchRefreshKey={searchRefreshKey}
          coveredByDetail={coveredByDetail}
          access={progressAccess}
          scopeKey={accessScopeKey}
          roleKey={activeRoleKey}
          adminProfile={adminProfile}
          onOpenTask={onOpenLinkedTask}
        />
      )}

      {countFeedback.visible && (
        <button
          type="button"
          className="erp-icon-action mobile-navigation-count-error"
          onClick={countFeedback.retry}
          disabled={navigationCounts.loading || countFeedback.retrying}
          aria-live="polite"
        >
          {recordActionIcons.reload}
          {navigationCounts.loading
            ? '正在更新角标…'
            : '角标更新失败 · 点此重试'}
        </button>
      )}
      {renderBottomNavigation()}
    </MobileListSearchHost>
  )
  return (
    <>
      {list}
      {mine.page && !coveredByDetail && (
        <MobileMinePage
          key={mine.page}
          navigation={mine}
          identity={runtimeBuildIdentity}
          adminProfile={adminProfile}
          logins={logins}
          handleLogout={handleLogout}
        />
      )}
    </>
  )
}
