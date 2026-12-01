import '../mobileMine.css'
import React, { useId, useRef, useState } from 'react'
import { Button } from 'antd'
import {
  BarChartOutlined,
  CalendarOutlined,
  UnorderedListOutlined,
  BellOutlined,
  KeyOutlined,
  InboxOutlined,
  LogoutOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  SwapOutlined,
  UserOutlined,
} from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { taskNeedsDesktop } from '../../utils/taskHandlingPolicy.mjs'
import Select from '@/common/components/select/AppSelect'
import { WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'
import { WORKFLOW_TASK_DUE_OPTIONS, taskListFilterRequest } from '../../utils/workflowTaskListFilters.mjs'
import { getWorkflowTaskSourceTypeLabel } from '../../utils/dashboardTaskDisplay.mjs'
import { getWorkflowTaskAssigneeLabel } from '../../utils/workflowTaskEventPresentation.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import ERPThemeToggle from '@/common/components/theme/ERPThemeToggle'
import FilterChip from '@/common/components/navigation/FilterChip'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import ScrollLoadMore from '@/common/components/scroll/ScrollLoadMore.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import LinkedDocumentTasks from '../../components/workflow/LinkedDocumentTasks.jsx'
import DocumentTaskPanel from '../../components/workflow/DocumentTaskPanel.jsx'
import MobileProgressPanel from './MobileProgressPanel'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import MobileWorkflowTrackingPanel from './MobileWorkflowTrackingPanel.jsx'
import MobileListSearch, { MobileListSearchHost } from '@/common/components/navigation/MobileListSearch'
import SearchMatch, { matchesSearchText } from '@/common/components/SearchMatch'
import { getWorkflowTaskCalendar, listWorkflowRoleTasks } from '../../api/workflowApi.mjs'
import WorkflowTaskIdentity from '../../components/workflow/WorkflowTaskIdentity.jsx'
import AccountPasswordModal from '../../components/AccountPasswordModal.jsx'
import AccountIdentity from '../../components/AccountIdentity.jsx'
import WorkflowTaskCard from '../../components/workflow/WorkflowTaskCard.jsx'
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
import MobileFilterChoices from './MobileFilterChoices.jsx'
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

import MobileWorkflowExceptionPanel from './MobileWorkflowExceptionPanel.jsx'
import WorkflowTaskCalendar from '../../components/workflow/WorkflowTaskCalendar.jsx'
import { TRACKING_VIEW_OPTIONS } from '../../utils/workflowTrackingFilters.mjs'
import useBusinessNavigate from '../../hooks/useBusinessNavigate.js'

const MOBILE_MAIN_TAB_ITEMS = [
  { key: 'tasks', label: '任务管理', Icon: InboxOutlined },
  { key: MOBILE_MAIN_TAB_KEYS.MESSAGES, label: '风险', Icon: BellOutlined },
  { key: MOBILE_MAIN_TAB_KEYS.MINE, label: '我的', Icon: UserOutlined },
]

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
  canGroupTasks,
  documentGrouped,
  documentState,
  onDocumentChange,
  onDocumentResultsReady,
  onTrackingToggle,
  trackingTaskTab,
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
  canViewTracking,
  doneTasks,
  filterItems,
  filteredTasks,
  handleLogout,
  handleOpenLegalNotice,
  handleMainScroll,
  handleSwitchEntry,
  handleSwitchMobileRole,
  mobileRoleOptions,
  initialLoading,
  loadError,
  loadErrorAfterAppend,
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
  const navigate = useBusinessNavigate()
  const navigationId = useId()
  const navigationCounts = useMobileNavigationCounts({
    adminProfile,
    roleKey: activeRoleKey,
    refreshRevision: authoritativeTaskCounts,
  })
  const isProgress = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.PROGRESS
  const isDocuments = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.DOCUMENTS
  const linkedDocuments = isDocuments && documentState.linked?.scope === accessScopeKey
  const isFollowups = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.FOLLOWUPS
  const isTracking = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TRACKING || isFollowups
  const isExceptions = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.EXCEPTIONS
  const trackingActive = isTracking || isExceptions
  const isRisk = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MESSAGES
  const tailError = !isRisk && loadErrorAfterAppend ? loadError : ''
  const [taskSearchTarget, setTaskSearchTarget] = useState(null)
  const [riskSearchTarget, setRiskSearchTarget] = useState(null)
  const listFeedback = usePageLoadFeedback({
    error: loadError,
    retry: loadTasks,
    enabled: [MOBILE_MAIN_TAB_KEYS.TODO, MOBILE_MAIN_TAB_KEYS.DONE, MOBILE_MAIN_TAB_KEYS.MESSAGES].includes(activeMainTabKey) && !initialLoading && !tailError && !(activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO && calendarState.layout === 'calendar'),
  })
  const countFeedback = usePageLoadFeedback({
    error: navigationCounts.error,
    retry: navigationCounts.refresh,
    priority: 10,
  })
  const historyFilterSummary = workflowHistoryFilterSummary(taskHistoryOptions)
  const isTasks = trackingActive || [
    MOBILE_MAIN_TAB_KEYS.TODO,
    MOBILE_MAIN_TAB_KEYS.DONE,
  ].includes(activeMainTabKey)
  const canFilterTaskList = [
    MOBILE_MAIN_TAB_KEYS.TODO,
    MOBILE_MAIN_TAB_KEYS.MESSAGES,
  ].includes(activeMainTabKey)
  const taskFacets = useWorkflowTaskAssignees(adminProfile, activeRoleKey, canFilterTaskList || activeMainTabKey === MOBILE_MAIN_TAB_KEYS.DONE)
  const activeCalendar = activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO && calendarState.layout === 'calendar' ? calendarState : null
  const canToggleDocumentSummary = canGroupTasks && !activeCalendar &&
    [MOBILE_MAIN_TAB_KEYS.TODO, MOBILE_MAIN_TAB_KEYS.DONE].includes(activeMainTabKey)
  const displayOptions = canToggleDocumentSummary ? (
    <MobileFilterChoices
      label="显示方式"
      value={documentGrouped ? 'documents' : 'tasks'}
      options={[{ value: 'tasks', label: '按任务' }, { value: 'documents', label: '按单据汇总' }]}
      onChange={(value) => onDocumentChange({ grouped: value === 'documents' })}
    />
  ) : null
  const calendarQuery = (options, keyword) => ({
    view_key: 'todo',
    role_key: activeRoleKey,
    ...taskListFilterRequest({ sourceType: options.sourceType }),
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
      className="mobile-task-layout-toggle"
      type={activeCalendar ? 'primary' : 'default'}
      icon={activeCalendar ? <CalendarOutlined /> : <UnorderedListOutlined />}
      aria-pressed={Boolean(activeCalendar)}
      aria-label={calendarState.layout === 'calendar' ? '切换到列表' : '切换到日历'}
      title={activeCalendar ? '当前为日历，点击切换到列表' : '当前为列表，点击切换到日历'}
      onClick={() => calendarState.change({ layout: calendarState.layout === 'calendar' ? 'list' : 'calendar' })}
    />
  ) : null
  const resetTaskFilters = () => {
    onTaskListOptionsChange({
      statusKey: '',
      sourceType: '',
      ...(!history ? { sortKey: activeCalendar ? taskSortKey : 'newest' } : {}),
      ...(taskHistoryOptions.due && !overdueShortcut ? { due: '' } : {}),
    })
    if (activeCalendar) activeCalendar.change({ selection: defaultTaskCalendarDate(activeCalendar.month) })
  }
  const lastTaskTab = useRef(MOBILE_MAIN_TAB_KEYS.TODO)
  const lastTrackingView = useRef(MOBILE_MAIN_TAB_KEYS.TRACKING)
  if (activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO || activeMainTabKey === MOBILE_MAIN_TAB_KEYS.DONE) lastTaskTab.current = activeMainTabKey
  if (trackingActive) lastTrackingView.current = activeMainTabKey
  const navigationItems = progressAccess?.enabled
    ? [
        {
          key: MOBILE_MAIN_TAB_KEYS.PROGRESS,
          label: '进度',
          Icon: BarChartOutlined,
        },
        ...MOBILE_MAIN_TAB_ITEMS,
      ]
    : MOBILE_MAIN_TAB_ITEMS
  const activeNavigationKey = isTasks || linkedDocuments ? 'tasks' : activeMainTabKey
  const [passwordModalOpen, setPasswordModalOpen] = useState(false)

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

  const setNextVisibleListBatch = async (items, listKey) => {
    const batchSize = getListBatchSize(listKey)
    const currentLimit = getVisibleListLimit(items, listKey)
    const remainingLoadedCount = Math.max(0, items.length - currentLimit)
    const shouldLoadNextPage =
      activeViewHasMore && remainingLoadedCount <= batchSize
    const nextLimit = shouldLoadNextPage
      ? currentLimit + batchSize
      : Math.min(items.length, currentLimit + batchSize)
    setVisibleListLimitsByKey((current) => ({
      ...current,
      [listKey]: nextLimit,
    }))
    if (shouldLoadNextPage) {
      await loadMoreActiveView()
    }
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

  const renderTaskListTail = (items, listKey) => {
    if (!activeViewHasMore && items.length <= getVisibleListLimit(items, listKey)) return null
    if (tailError) {
      return (
        <div className="mobile-role-list-control" role="alert">
          <span>{tailError}</span>
          <button
            type="button"
            className="mobile-role-list-control__button"
            onClick={loadErrorAfterAppend === 'refresh' ? loadTasks : loadMoreActiveView}
          >
            {loadErrorAfterAppend === 'refresh' ? '重新读取任务' : '重试加载更多'}
          </button>
        </div>
      )
    }
    if (loadingMore) return <div className="mobile-role-list-control" role="status">正在加载更多任务</div>
    return <ScrollLoadMore enabled={activeViewLoaded && !loading && !loadError && !coveredByDetail && !searchOpen} scrollContainerRef={scrollContainerRef} onLoadMore={() => setNextVisibleListBatch(items, listKey)} />
  }

  const renderListLimitControl = (items, listKey, noun = '条') => {
    const batchSize = getListBatchSize(listKey)
    if (items.length <= batchSize && !activeViewHasMore) return null
    const visibleLimit = getVisibleListLimit(items, listKey)
    const remainingCount = items.length - visibleLimit
    const nextCount = Math.min(batchSize, remainingCount)
    if (remainingCount <= 0 && !activeViewHasMore) return null
    const needsNextPage = activeViewHasMore && remainingCount <= batchSize
    const nounLabel = String(noun).replace(/^条/u, '') || '内容'
    const actionLabel = loadingMore
      ? `正在加载更多${nounLabel}`
      : needsNextPage
        ? `显示更多${nounLabel}`
        : `再显示 ${nextCount} ${noun}`
    return (
      <div className="mobile-role-list-control">
        <button
          type="button"
          data-testid={`mobile-role-list-toggle-${listKey}`}
          data-total-item-count={items.length}
          data-visible-item-count={visibleLimit}
          data-has-more={activeViewHasMore ? 'true' : 'false'}
          className="mobile-role-list-control__button"
          onClick={() => setNextVisibleListBatch(items, listKey)}
          disabled={loadingMore}
          aria-busy={loadingMore ? 'true' : 'false'}
        >
          <span>{actionLabel}</span>
        </button>
      </div>
    )
  }

  const openTaskBucket = ({
    mainTabKey = MOBILE_MAIN_TAB_KEYS.TODO,
    filterKey = MOBILE_TASK_FILTER_KEYS.ALL,
    messageTabKey,
    listKey = MOBILE_LIST_KEYS.TODO,
  } = {}) => {
    setActiveMainTabKey(mainTabKey)
    if (mainTabKey === MOBILE_MAIN_TAB_KEYS.TODO) {
      setActiveFilterKey(filterKey)
    }
    if (messageTabKey) {
      setActiveMessageTabKey(messageTabKey)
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
    const listMeta = !task.display_context && !identity.items.length ? resolveTaskListMeta(task) : ''
    const isSelected = String(selectedTask?.id) === String(task.id)
    const businessLabel = history ? '' : resolveTaskBusinessChip(task)
    const rejected = task.task_status_key === WorkflowTaskStatus.REJECTED
    const blocked = task.task_status_key === WorkflowTaskStatus.BLOCKED
    const statusLabel = history || task.task_status_key === WorkflowTaskStatus.BLOCKED
      ? resolveMobileTaskStatusLabel(task)
      : severity.tone === 'regular' ? '待处理' : severity.label
    const tagColor = history ? rejected ? 'error' : 'success' : severity.tagColor
    return (
      <WorkflowTaskCard
        key={task.id}
        compact
        label={`查看${getWorkflowTaskDisplayName(task)}${history ? '处理结果' : '详情'}`}
        data-mobile-task-id={task.id}
        data-task-code={task.task_code || undefined}
        className={`erp-mobile-list-item mobile-task-list-row${messageTone ? ` mobile-role-message-card mobile-role-message-card--${messageTone}` : ''}${isSelected ? ' mobile-task-list-row--selected' : ''}`}
        onOpen={onOpen || (() => {
          setSelectedTaskID(task.id)
          setDetailAction(null)
        })}
      >
        <WorkflowTaskIdentity
          task={task}
          keyword={keyword}
          compact
          layout="card"
          copyable={false}
          showTaskName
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
        {businessLabel && businessLabel !== resolveMobileTaskStatusLabel(task) ? <div className="mobile-task-list-row__business"><span>所属业务：</span><span className="mobile-task-list-business-value"><SearchMatch>{businessLabel}</SearchMatch></span></div> : null}
        {listMeta ? <div className="mobile-task-list-row__meta"><SearchMatch>{listMeta}</SearchMatch></div> : null}
        <div className="erp-task-card__footer mobile-task-list-row__footer">
          {renderTaskAssignee(task)}
          {!history && taskNeedsDesktop(task) ? <span>电脑办理</span> : null}
          <WorkflowTaskTiming task={task} includeKeys={['due', 'ended']} showDueRisk={blocked || severity.tone !== 'overdue'} />
        </div>
        <WorkflowTaskReason meta={getWorkflowTaskReasonMeta(task)} />
      </WorkflowTaskCard>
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
            className="mt-3 min-h-11 rounded-xl border border-red-300 bg-white px-4 text-sm font-semibold text-red-700"
            onClick={listFeedback.retry}
            disabled={loading || listFeedback.retrying}
          >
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
            <>
              {renderEmptyState('当前筛选下暂无任务')}
              {renderTaskListTail(filteredTasks, activeTodoListKey)}
            </>
          ) : (
            <div className="mobile-task-card-list">
              {getVisibleListItems(filteredTasks, activeTodoListKey).map(renderTaskRow)}
              {renderTaskListTail(filteredTasks, activeTodoListKey)}
            </div>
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
          <div className="space-y-3">
            {doneTasks.length === 0
              ? renderEmptyState(historyFilterSummary ? '当前筛选下暂无已办任务' : '暂无已办任务')
              : getVisibleListItems(doneTasks, MOBILE_LIST_KEYS.DONE).map(renderDoneTaskItem)}
          </div>
          {activeViewLoaded ? (
            <span
              className="sr-only"
              data-testid="mobile-role-done-count"
              role="status"
              aria-label={authoritativeTaskCounts
                ? `已办任务共 ${authoritativeTaskCounts.history} 条，当前已加载 ${doneTasks.length} 条`
                : `已办任务总数暂不可用，当前已加载 ${doneTasks.length} 条`}
            >
              {authoritativeTaskCounts?.history ?? '—'}
            </span>
          ) : null}
          {renderTaskListTail(doneTasks, MOBILE_LIST_KEYS.DONE)}
        </MobileTaskListContent>
      </section>
    </>
  )

  const riskFilterItems = [
    {
      key: MOBILE_MESSAGE_TAB_KEYS.WARNING,
      label: riskScope === 'supervised' ? '跨岗风险' : '风险',
      count: authoritativeTaskCounts?.risk ?? '—',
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
              aria-label={`${item.label}，${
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

  const renderWarningMessages = () => (
    <section
      className="mobile-role-message-section"
      aria-label={riskScope === 'supervised' ? '跨岗风险任务' : '风险任务'}
    >
      {riskTasks.length === 0 ? (
        <>
          {renderEmptyState('暂无风险任务')}
          {renderListLimitControl(
            riskTasks,
            MOBILE_LIST_KEYS.WARNING,
            '条风险'
          )}
        </>
      ) : (
        <>
          {getVisibleListItems(riskTasks, MOBILE_LIST_KEYS.WARNING).map(
            (task) => renderTaskCard(task, { messageTone: 'warning' })
          )}
          {renderListLimitControl(
            riskTasks,
            MOBILE_LIST_KEYS.WARNING,
            '条风险'
          )}
        </>
      )}
    </section>
  )

  const renderNoticeMessages = () => (
    <section className="mobile-role-message-section" aria-label="超时任务">
      {riskTasks.length === 0 ? (
        <>
          {renderEmptyState('暂无超时任务')}
          {renderListLimitControl(
            riskTasks,
            MOBILE_LIST_KEYS.NOTICE,
            '条超时'
          )}
        </>
      ) : (
        <>
          {getVisibleListItems(riskTasks, MOBILE_LIST_KEYS.NOTICE).map(
            (task) => renderTaskCard(task, { messageTone: 'notice' })
          )}
          {renderListLimitControl(
            riskTasks,
            MOBILE_LIST_KEYS.NOTICE,
            '条超时'
          )}
        </>
      )}
    </section>
  )

  const renderMessagesPanel = () => (
    <>
      {renderListFeedback()}
      <div className="mobile-role-messages">
        <MobileTaskListContent
          {...listLoadingProps}
          label={activeMessageTabKey === MOBILE_MESSAGE_TAB_KEYS.WARNING ? '正在加载风险任务' : '正在加载超时任务'}
        >
          {activeMessageTabKey === MOBILE_MESSAGE_TAB_KEYS.WARNING
            ? renderWarningMessages()
            : renderNoticeMessages()}
        </MobileTaskListContent>
      </div>
    </>
  )

  const renderMinePanel = () => {
    return (
      <section className="mobile-mine-panel">
        <section className="mobile-mine-card">
          <AccountIdentity profile={adminProfile} />
        </section>

        {adminProfile?.is_super_admin === true && mobileRoleOptions?.length > 0 ? (
          <section className="mobile-mine-card" aria-label="管理员查看范围">
            <h2>管理员视角</h2>
            <div className="mobile-admin-review">
              <label id={`${navigationId}-review-role`}>查看岗位</label>
              <Select
                placeholder="查看岗位"
                aria-label="查看岗位"
                allowClear={false /* 不可清空：当前手机入口按岗位路由和权限加载任务，切换必须指定有效岗位。 */}
                aria-labelledby={`${navigationId}-review-role`}
                value={activeRoleKey}
                onChange={handleSwitchMobileRole}
                options={mobileRoleOptions}
                popupMatchSelectWidth={false}
              />
            </div>
          </section>
        ) : null}

        <section className="mobile-mine-card mobile-task-display-settings">
          <h2>显示设置</h2>
          <ERPThemeToggle variant="settings" />
        </section>

        <section className="mobile-mine-card">
          <h2>入口与安全</h2>
          <div className="mobile-mine-actions">
            <button
              type="button"
              className="mobile-mine-action"
              onClick={() => navigate('/erp/help-center', {
                state: { mobileRoleTasksReturn: {
                  adminID: adminProfile?.id,
                  returnListState: {
                    ...Object.fromEntries(Object.entries(window.history.state || {}).filter(([key]) => key.startsWith('mobileRoleTasks'))),
                    mobileRoleTasksScrollTop: Number(scrollContainerRef.current?.scrollTop || 0),
                  },
                } },
              })}
            >
              <QuestionCircleOutlined aria-hidden="true" />
              <span>帮助与手册</span>
              <RightOutlined aria-hidden="true" />
            </button>
            <button
              type="button"
              className="mobile-mine-action"
              onClick={() => setPasswordModalOpen(true)}
            >
              <KeyOutlined aria-hidden="true" />
              <span>修改密码</span>
              <RightOutlined aria-hidden="true" />
            </button>
            {passwordModalOpen ? (
              <AccountPasswordModal
                onClose={() => setPasswordModalOpen(false)}
              />
            ) : null}
            {canEnterDesktop ? (
              <button
                type="button"
                data-testid="mobile-role-work-entry-switch"
                className="mobile-mine-action"
                onClick={handleSwitchEntry}
              >
                <SwapOutlined aria-hidden="true" />
                <span>切换工作入口</span>
                <RightOutlined aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              data-testid="mobile-privacy-rules-entry"
              className="mobile-mine-action"
              onClick={handleOpenLegalNotice}
            >
              <SafetyCertificateOutlined aria-hidden="true" />
              <span>隐私与使用规则</span>
              <RightOutlined aria-hidden="true" />
            </button>
          </div>
        </section>

        <section
          className="mobile-mine-card"
          data-testid="mobile-system-version-card"
        >
          <h2>系统信息</h2>
          <dl className="mobile-mine-facts">
            <div>
              <dt>系统版本</dt>
              <dd data-testid="mobile-system-version-value">
                {runtimeBuildIdentity.status.systemVersion}
              </dd>
            </div>
            <div>
              <dt>构建号</dt>
              <dd>{runtimeBuildIdentity.web.gitSHAShort || '未标记'}</dd>
            </div>
          </dl>
          <p
            className="mobile-mine-version"
            data-testid="mobile-system-version-status"
          >
            {runtimeBuildIdentity.status.label}
          </p>
          {runtimeBuildIdentity.status.key === 'unavailable' ? (
            <button
              type="button"
              className="mobile-mine-action"
              onClick={runtimeBuildIdentity.retry}
              disabled={runtimeBuildIdentity.loading}
            >
              <ReloadOutlined aria-hidden="true" />
              <span>
                {runtimeBuildIdentity.loading ? '核对中' : '重新核对版本'}
              </span>
              <RightOutlined aria-hidden="true" />
            </button>
          ) : null}
        </section>

        <section className="mobile-mine-card">
          <button
            type="button"
            data-testid="mobile-role-logout-button"
            className="mobile-mine-action mobile-mine-action--danger"
            onClick={handleLogout}
            disabled={loggingOut || typeof handleLogout !== 'function'}
          >
            <LogoutOutlined aria-hidden="true" />
            <span>{loggingOut ? '退出中' : '退出登录'}</span>
            <RightOutlined aria-hidden="true" />
          </button>
        </section>
      </section>
    )
  }

  const renderActiveTabPanel = () => {
    if (linkedDocuments) {
      return <LinkedDocumentTasks
        mobile
        source={documentState.linked}
        query={documentState.linkedQuery}
        refreshKey={searchRefreshKey}
        onQuery={(linkedQuery) => onDocumentChange({ linkedQuery })}
        onOpen={onOpenLinkedTask}
        onBack={() => window.history.back()}
      />
    }
    if (isExceptions) {
      return <MobileWorkflowExceptionPanel key={accessScopeKey} accessScope={accessScopeKey} profile={adminProfile} onOpenTask={onOpenLinkedTask} scrollContainerRef={scrollContainerRef} searchTarget={taskSearchTarget} refreshKey={searchRefreshKey} />
    }
    if (isTracking) {
      return <MobileWorkflowTrackingPanel accessScope={accessScopeKey} recordType={isFollowups ? 'task' : 'flow'} scrollContainerRef={scrollContainerRef} onOpenTask={onOpenLinkedTask} searchTarget={taskSearchTarget} coveredByDetail={coveredByDetail} />
    }
    if (documentGrouped) {
      return (
        <>
          {renderListFeedback()}
          {renderDocumentSummary()}
        </>
      )
    }
    if (activeMainTabKey === MOBILE_MAIN_TAB_KEYS.DONE) {
      return renderDonePanel()
    }
    if (activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MESSAGES) {
      return renderMessagesPanel()
    }
    if (activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MINE) {
      return renderMinePanel()
    }
    if (calendarState.layout === 'calendar') {
      return <WorkflowTaskCalendar
        mobile
        state={calendarState}
        scopeKey={accessScopeKey}
        query={calendarQuery(taskHistoryOptions)}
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
        const badgeCount =
          key === 'tasks'
            ? navigationCounts.counts?.todo
            : key === MOBILE_MAIN_TAB_KEYS.MESSAGES
              ? navigationCounts.counts?.risk
              : undefined
        const countDescription = Number.isSafeInteger(badgeCount)
          ? `${badgeCount} 项${key === 'tasks' ? '待办' : '风险任务'}${navigationCounts.error ? '，数量待更新' : ''}`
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
              if (active) return
              openTaskBucket({
                mainTabKey: key === 'tasks' ? lastTaskTab.current : key,
                filterKey: activeFilterKey,
              })
            }}
          >
            <MobileNavigationIcon
              Icon={Icon}
              count={badgeCount}
              risk={key === MOBILE_MAIN_TAB_KEYS.MESSAGES}
            />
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
  const activeTabLabel =
    navigationItems.find((item) => item.key === activeNavigationKey)?.label ||
    '任务'
  const hasTaskSearch = canFilterTaskList || history
  const searchShortcuts = isRisk ? riskFilterItems : filterItems
  const renderDocumentSummary = ({ keyword = '', filters = taskHistoryOptions, refreshKey = searchRefreshKey, searching = false, scrollRef = scrollContainerRef } = {}) => {
    const key = searching ? 'searchSummary' : 'summary'
    const query = buildMobileRoleTaskQuery({
      ...filters,
      keyword,
      roleKey: activeRoleKey,
      viewKey: resolveMobileRoleTaskViewKey({ mainTabKey: activeMainTabKey, filterKey: filters.shortcut || currentShortcut }),
      limit: 20,
    })
    return (
      <DocumentTaskPanel
        active
        mobile
        scrollContainerRef={scrollRef}
        coveredByDetail={coveredByDetail}
        params={query}
        scopeKey={accessScopeKey}
        state={documentState[key]}
        onStateChange={(summary) => onDocumentChange({ [key]: summary })}
        onOpenTask={(task, opener) => onOpenLinkedTask(task.id, opener)}
        onReady={searching ? undefined : onDocumentResultsReady}
        refreshKey={refreshKey}
      />
    )
  }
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
      triggerContainer={isRisk ? riskSearchTarget : taskSearchTarget}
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
        const base = isRisk ? shortcut : history ? '已办' : selection
          ? `待办日历 · ${selectionMode === 'date' ? selection : TASK_CALENDAR_SELECTION_OPTIONS.find(({ value }) => value === selectionMode)?.label}`
          : ['待办', filters.shortcut !== defaultShortcut && shortcut].filter(Boolean).join(' · ')
        return [base, period, ...taskFilterLabels(filters, null, filters.shortcut === overdueKey)].filter(Boolean).join(' · ')
      }}
      renderFilters={(options, onChange) => {
        const hasOverdueShortcut = options.shortcut === overdueKey
        const summary = taskFilterLabels(options, null, hasOverdueShortcut)
        const onReset = () => onChange({
          statusKey: '',
          sourceType: '',
          ...(history ? {} : {
            sortKey: 'newest',
            ...(!hasOverdueShortcut ? { due: '' } : {}),
          }),
        })
        return history ? (
          <MobileTaskHistoryOptions options={options} sourceTypes={taskFacets.sourceTypes} onChange={onChange} count={summary.length} summary={summary} onReset={onReset} displayOptions={displayOptions} />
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
            displayOptions={displayOptions}
          />
        )
      }}
      renderResults={documentGrouped ? (options) => renderDocumentSummary({ ...options, searching: true }) : undefined}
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

  return (
    <MobileListSearchHost
      hidden={coveredByDetail}
      className="mobile-role-tasks-page mobile-role-tasks-page--tabs erp-mobile-controls md:rounded-[28px] md:border md:border-slate-200 md:shadow-xl"
      onOpenChange={onSearchOpenChange}
      refreshKey={searchRefreshKey}
    >
      <div className="mobile-workspace-navigation" hidden={!isTasks || isProgress}>
        <div hidden={!isTasks} className="mobile-workspace-task-views">
          <SlidingTabList
            block
            className="mobile-workspace-primary-tabs"
            aria-label="任务状态"
            value={trackingActive ? trackingTaskTab : activeMainTabKey}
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
            ]}
            onChange={(key) =>
              openTaskBucket({
                mainTabKey: key,
                filterKey: activeFilterKey,
              })
            }
          />
          <div className="mobile-workspace-task-actions">
            {canViewTracking && !linkedDocuments ? (
              <Button className="mobile-workspace-tracking-action" type="link" size="small" onClick={() => onTrackingToggle(lastTrackingView.current)}>
                {trackingActive ? '返回任务列表' : '查流程与异常'}
              </Button>
            ) : null}
            <div ref={setTaskSearchTarget} className="erp-mobile-list-search-slot" />
          </div>
        </div>
        <div hidden={!trackingActive} className="mobile-workspace-tracking-views">
          <SlidingTabList
            aria-label="跟踪内容"
            value={lastTrackingView.current}
            options={TRACKING_VIEW_OPTIONS}
            onChange={setActiveMainTabKey}
          />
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
        aria-busy={!isTracking && !isExceptions && initialLoading ? 'true' : 'false'}
        data-refreshing={!isTracking && !isExceptions && (loading || loadingMore) ? 'true' : 'false'}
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
              aria-label={`${adminProfile?.is_super_admin === true ? '查看岗位' : '当前岗位'}：${roleLabel}`}
            >
              {roleLabel}
            </span>
          </div>
        </header>

        <MobileTaskListToolbar scrollContainerRef={scrollContainerRef} hidden={isDocuments || isTracking || isExceptions || activeMainTabKey === MOBILE_MAIN_TAB_KEYS.MINE}>
          {!isRisk && taskSearch}
          {hasTaskSearch && (
            <div className="mobile-role-task-query">
              {activeMainTabKey === MOBILE_MAIN_TAB_KEYS.TODO && !activeCalendar && renderTaskFilters()}
              {history && (
                <HorizontalScroll className="mobile-role-task-filters" role="group" aria-label="已办快捷筛选">
                  {renderHistoryPeriods(taskHistoryOptions.period, onTaskListOptionsChange)}
                </HorizontalScroll>
              )}
              {isRisk && renderRiskFilters()}
              {history ? (
                <MobileTaskHistoryOptions counts={taskStatusCounts} loading={loading} options={taskHistoryOptions} onChange={onTaskListOptionsChange} sourceTypes={taskFacets.sourceTypes} count={filterCount} summary={filterSummary} onReset={resetTaskFilters} triggerRef={filterTriggerRef} displayOptions={displayOptions} />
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
                  displayOptions={displayOptions}
                />
              )}
              {layoutToggle}
              {isRisk && <div ref={setRiskSearchTarget} className="erp-mobile-list-search-slot" />}
            </div>
          )}
          {isRisk && taskSearch}
        </MobileTaskListToolbar>
        {renderActiveTabPanel()}
        <MobileBackToTop enabled={!isProgress} />
      </div>

      {progressAccess?.enabled && (
        <MobileProgressPanel
          key={accessScopeKey}
          active={isProgress}
          searchSuspended={searchOpen && linkedDocuments}
          searchRefreshKey={searchRefreshKey}
          coveredByDetail={coveredByDetail}
          access={progressAccess}
          scopeKey={accessScopeKey}
          roleKey={activeRoleKey}
          adminProfile={adminProfile}
          onOpenTask={onOpenLinkedTask}
          onOpenRelatedTasks={(source) => {
            window.history.pushState({ ...window.history.state }, '')
            onDocumentChange({ linked: { ...source, scope: accessScopeKey }, linkedQuery: null })
            setActiveMainTabKey(MOBILE_MAIN_TAB_KEYS.DOCUMENTS)
          }}
        />
      )}

      {countFeedback.visible && (
        <button
          type="button"
          className="mobile-navigation-count-error"
          onClick={countFeedback.retry}
          disabled={navigationCounts.loading || countFeedback.retrying}
          aria-live="polite"
        >
          {navigationCounts.loading
            ? '正在更新角标…'
            : '角标更新失败 · 点此重试'}
        </button>
      )}
      {renderBottomNavigation()}
    </MobileListSearchHost>
  )
}
