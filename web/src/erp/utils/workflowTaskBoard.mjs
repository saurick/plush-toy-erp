import { isCriticalWorkflowTask } from '../../common/utils/workflowRouteRole.mjs'
import { statusTagColor } from './businessStatusTone.mjs'
import { workflowTaskPayload } from './workflowTaskPayload.mjs'
import { businessDocumentSectionOptions, getBusinessDocumentSectionKey, getBusinessDocumentTypeKey } from '../config/businessModules.mjs'
import { WorkflowTaskAttention, WorkflowTaskBoardSort, WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { WORK_CENTER_DEFAULT_PAGE_SIZE, normalizeWorkCenterPageSize } from './workCenterPagination.mjs'
import { WORKFLOW_TASK_DUE_OPTIONS, normalizeTaskListFilters, taskListFilterRequest } from './workflowTaskListFilters.mjs'
import { isCompleteDateRange } from './filterDateRange.mjs'
import { isWorkflowHistoryDateFilter } from './workflowRoleTaskHistory.mjs'
import { DISCOVERY_FILTER_KEYS, DISCOVERY_REQUEST_KEYS, normalizeTaskDiscoveryFilters, taskDiscoveryRequest } from './workflowTaskDiscovery.mjs'
import {
  getWorkflowTaskDueStatus,
  isEscalatedWorkflowTask,
  isHighPriorityWorkflowTask,
} from './workflowDashboardStats.mjs'
import { isTerminalWorkflowTask } from './workflowTaskLifecycle.mjs'
import {
  getWorkflowTaskReason as resolveWorkflowTaskReason,
  getWorkflowTaskReasonMeta,
  getWorkflowTaskReasonLabel,
} from './workflowTaskReason.mjs'
import { getBusinessStatusLabel } from '../config/workflowStatus.mjs'
import { getRoleDisplayName } from './roleKeys.mjs'
import {
  getWorkflowTaskActionPermission,
} from './workflowTaskActionContract.mjs'
import {
  WORKFLOW_TASK_BOARD_LANE_KEYS,
  requireWorkflowTaskBoardResponse,
} from './workflowTaskBoardContract.mjs'

export { getWorkflowTaskActionPermission }

export const TASK_BOARD_STATUS_OPTIONS = Object.freeze([
  { value: 'all', label: '全部状态' },
  { value: 'ready', label: '待处理' },
  { value: 'blocked', label: '阻塞' },
  { value: 'rejected', label: '已驳回' },
  { value: 'withdrawn', label: '已撤回' },
  { value: 'done', label: '已完成' },
])

export const TASK_BOARD_ROLE_OPTIONS = Object.freeze([
  { value: 'boss', label: '老板' },
  { value: 'sales', label: '业务' },
  { value: 'purchase', label: '采购' },
  { value: 'engineering', label: '工程' },
  { value: 'production', label: '生产' },
  { value: 'warehouse', label: '仓库' },
  { value: 'finance', label: '财务' },
  { value: 'pmc', label: getRoleDisplayName('pmc') },
  { value: 'quality', label: '品质' },
])

export function buildWorkflowTaskBoardRoleOptions(ownerRoleKeys = []) {
  const availableRoleKeys = new Set(
    (Array.isArray(ownerRoleKeys) ? ownerRoleKeys : [])
      .map((roleKey) => String(roleKey || '').trim())
      .filter(Boolean)
  )
  const options = TASK_BOARD_ROLE_OPTIONS.filter((option) =>
    availableRoleKeys.has(option.value)
  )
  if (options.length <= 1) return options
  return [{ value: 'all', label: '全部可见岗位' }, ...options]
}

export const TASK_BOARD_DUE_OPTIONS = WORKFLOW_TASK_DUE_OPTIONS

export function getWorkflowTaskBoardStatusOptions(lane = 'all', mode = 'all', range = 'all') {
  const values = {
    actionable: ['all', 'ready'],
    exception: ['all', 'ready', 'blocked'],
    due: ['all', 'ready'],
    finished: ['all', 'done', 'rejected', 'withdrawn'],
  }[lane]
  return TASK_BOARD_STATUS_OPTIONS.filter(
    (option) =>
      (!values || values.includes(option.value)) &&
      ((mode === 'all' && range !== 'open') || !isTerminalWorkflowTask({ task_status_key: option.value }))
  )
}

export function getWorkflowTaskBoardDueOptions(lane = 'all') {
  const values = {
    actionable: ['all', 'noDue'],
    due: ['all', 'overdue', 'dueSoon'],
    finished: ['all'],
  }[lane]
  return TASK_BOARD_DUE_OPTIONS.filter(
    (option) => !values || values.includes(option.value)
  )
}

export const TASK_BOARD_SORT_OPTIONS = Object.freeze([
  { value: WorkflowTaskBoardSort.SMART, label: '智能优先' },
  { value: WorkflowTaskBoardSort.DUE_SOON, label: '最早到期' },
  { value: WorkflowTaskBoardSort.NEWEST, label: '最近创建' },
  { value: WorkflowTaskBoardSort.TIME_ASC, label: '任务时间从早到晚' },
  { value: WorkflowTaskBoardSort.TIME_DESC, label: '任务时间从晚到早' },
])

const taskTimeSortKeys = { ascend: WorkflowTaskBoardSort.TIME_ASC, descend: WorkflowTaskBoardSort.TIME_DESC }

export function workflowTaskTimeColumnSort(sort, tooltip) {
  return {
    sorter: true,
    sortOrder: Object.keys(taskTimeSortKeys).find((direction) => taskTimeSortKeys[direction] === sort) || null,
    showSorterTooltip: { title: tooltip },
  }
}

export function readWorkflowTaskTimeSort(sorter) {
  return taskTimeSortKeys[sorter?.order] || ''
}

export const DEFAULT_TASK_BOARD_FILTERS = Object.freeze({
  keyword: '',
  status: 'all',
  role: 'all',
  due: 'all',
  sourceType: 'all',
  sourceSection: 'all',
  lane: 'all',
  sort: 'smart',
  mode: 'all',
  page: 1,
  pageSize: WORK_CENTER_DEFAULT_PAGE_SIZE,
})

export const TASK_BOARD_LANE_DEFINITIONS = Object.freeze([
  {
    key: 'actionable',
    title: '常规待办',
    description: '未阻塞、未退回，也未进入到期提醒的待处理任务。',
    actionLabel: '查看全部常规待办',
    tagColor: 'blue',
  },
  {
    key: 'exception',
    title: '异常待办',
    description: '质量异常决策、处置执行及阻塞任务，关联原单据和处理分支。',
    actionLabel: '查看全部异常任务',
    tagColor: 'red',
  },
  {
    key: 'due',
    title: '到期提醒',
    description: '已经超时或即将到期的任务，优先确认办理人。',
    actionLabel: '查看全部到期提醒',
    tagColor: 'orange',
  },
  {
    key: 'finished',
    title: '已结束',
    description: '已完成、已退回或已撤回的任务只保留查看和追溯。',
    actionLabel: '查看全部已结束任务',
    tagColor: 'green',
  },
])

export const TASK_BOARD_QUICK_OPTIONS = Object.freeze({
  todo: [
    { value: 'all', label: '全部待办' },
    { value: 'exception', label: '异常待办' },
    { value: 'due', label: '到期提醒' },
  ],
  approval: [
    { value: 'all', label: '全部待审批' },
    { value: 'blocked', label: '受阻' },
  ],
  risk: [
    { value: 'all', label: '全部风险' },
    { value: WorkflowTaskAttention.OVERDUE, label: '逾期' },
    { value: WorkflowTaskAttention.BLOCKED, label: '受阻' },
  ],
  all: [
    { value: 'all', label: '全部可见' },
    { value: 'open', label: '进行中' },
    { value: 'finished', label: '已结束' },
  ],
})

export function getWorkflowTaskBoardClassificationOptions(mode) {
  const lanes = TASK_BOARD_LANE_DEFINITIONS.filter(({ key }) =>
    mode === 'todo' ? key === 'actionable' : key !== 'finished'
  )
  return [{ value: 'all', label: '全部分类' }, ...lanes.map(({ key, title }) => ({ value: key, label: title }))]
}

export function getWorkflowTaskBoardShortcut({ mode, lane, status, range }) {
  if (mode === 'todo') return ['exception', 'due'].includes(lane) ? lane : 'all'
  if (mode === 'approval') return status === 'blocked' ? 'blocked' : 'all'
  if (lane === 'finished') return 'finished'
  return range === 'open' ? 'open' : 'all'
}

export function selectWorkflowTaskBoardShortcut(filters, value) {
  const next = { ...filters, page: 1 }
  if (next.mode === 'todo') return { ...next, lane: value }
  if (next.mode === 'approval') {
    return {
      ...next,
      status: value === 'blocked' ? 'blocked' : next.status === 'blocked' ? 'all' : next.status,
    }
  }
  return {
    ...next,
    range: value === 'open' ? 'open' : undefined,
    lane: value === 'finished' ? 'finished' : next.lane === 'finished' ? 'all' : next.lane,
    status: value !== 'finished' && isTerminalWorkflowTask({ task_status_key: next.status })
      ? 'all'
      : next.status,
  }
}

const FILTER_QUERY_KEYS = Object.freeze({
  period: 'period',
  dateFrom: 'date_from',
  dateTo: 'date_to',
  dueDateFrom: 'due_date_from',
  dueDateTo: 'due_date_to',
  keyword: 'q',
  riskAttention: 'risk_attention',
  routeRole: 'route_role',
  status: 'status',
  role: 'role',
  due: 'due',
  sourceType: 'source',
  sourceSection: 'source_section',
  lane: 'lane',
  range: 'range',
  sort: 'sort',
  page: 'page',
  pageSize: 'pageSize',
  mode: 'mode',
})

const STATUS_FILTER_VALUES = new Set(
  TASK_BOARD_STATUS_OPTIONS.map((item) => item.value)
)
const ROLE_FILTER_VALUES = new Set([
  'all',
  ...TASK_BOARD_ROLE_OPTIONS.map((item) => item.value),
])
const DUE_FILTER_VALUES = new Set(
  TASK_BOARD_DUE_OPTIONS.map((item) => item.value)
)
const LANE_FILTER_VALUES = new Set(['all', ...WORKFLOW_TASK_BOARD_LANE_KEYS])
const SORT_VALUES = new Set(TASK_BOARD_SORT_OPTIONS.map((item) => item.value))
const SOURCE_SECTION_FILTER_VALUES = new Set(['all', ...businessDocumentSectionOptions().map(({ value }) => value)])

const TASK_STATUS_META = Object.freeze({
  [WorkflowTaskStatus.READY]: { label: '可执行', color: statusTagColor('task', WorkflowTaskStatus.READY) },
  [WorkflowTaskStatus.BLOCKED]: { label: '阻塞', color: statusTagColor('task', WorkflowTaskStatus.BLOCKED) },
  [WorkflowTaskStatus.REJECTED]: { label: '退回', color: statusTagColor('task', WorkflowTaskStatus.REJECTED) },
  [WorkflowTaskStatus.WITHDRAWN]: { label: '已撤回', color: statusTagColor('task', WorkflowTaskStatus.WITHDRAWN) },
  [WorkflowTaskStatus.DONE]: { label: '已完成', color: statusTagColor('task', WorkflowTaskStatus.DONE) },
})

const TASK_DUE_RISK_META = Object.freeze({
  overdue: { key: 'overdue', label: '逾期', color: 'red' },
  due_soon: { key: 'due_soon', label: '即将到期', color: 'orange' },
})

const BUSINESS_STATUS_VISIBLE_LABEL_OVERRIDES = Object.freeze({
  'IQC 待检': '来料检验（IQC）待处理',
  入库协同已完成: '入库跟进已完成',
  出货协同已完成: '出货跟进已完成',
  结算协同已完成: '结算跟进已完成',
})

export function getTaskStatusKey(task = {}) {
  return String(task.task_status_key || '').trim()
}

export function getTaskOwnerRoleKey(task = {}) {
  return String(task.owner_role_key || '').trim()
}

export function getWorkflowTaskOwnerRoleLabel(task = {}) {
  const ownerRoleKey = getTaskOwnerRoleKey(task)
  return getRoleDisplayName(ownerRoleKey, '负责岗位')
}

export function getWorkflowTaskBusinessStatusLabel(task = {}) {
  const payload = workflowTaskPayload(task)
  const explicitLabel = String(
    task.business_status_label ||
      payload.business_status_label ||
      payload.business_status_name ||
      payload.business_status_text ||
      ''
  ).trim()
  if (explicitLabel) {
    return (
      BUSINESS_STATUS_VISIBLE_LABEL_OVERRIDES[explicitLabel] || explicitLabel
    )
  }

  const businessStatusKey = String(task.business_status_key || '').trim()
  if (!businessStatusKey) return '业务状态未记录'
  return getBusinessStatusLabel(businessStatusKey)
}

export function getWorkflowTaskCodeLabel(task = {}) {
  return String(task.task_code || '').trim() || '任务已关联'
}

export function getWorkflowTaskStatusMeta(task = {}) {
  const key = getTaskStatusKey(task)
  return (
    TASK_STATUS_META[key] || {
      label: key ? '未知状态' : '未知',
      color: 'default',
    }
  )
}

export function getWorkflowTaskStatusRiskTags(task = {}, nowMs = Date.now()) {
  const statusMeta = getWorkflowTaskStatusMeta(task)
  const tags = [{ key: 'status', ...statusMeta }]
  const dueRiskMeta = TASK_DUE_RISK_META[getWorkflowTaskDueStatus(task, nowMs)]
  if (dueRiskMeta) tags.push(dueRiskMeta)
  return tags
}

export function getWorkflowTaskBoardRiskTags(task) {
  const tags = []
  if (isHighPriorityWorkflowTask(task)) tags.push({ key: 'priority', label: '高优先级', color: 'orange' })
  if (isCriticalWorkflowTask(task)) {
    tags.push({ key: 'critical', label: '关键路径', color: 'orange' })
  }
  if (Number(task.urge_count) > 0) tags.push({ key: 'urged', label: '已催办', color: 'orange' })
  if (isEscalatedWorkflowTask(task)) tags.push({ key: 'escalated', label: '已升级', color: 'red' })
  return tags
}

export function getWorkflowTaskReason(task = {}) {
  return resolveWorkflowTaskReason(task)
}

export { getWorkflowTaskReasonLabel, getWorkflowTaskReasonMeta }

export function getWorkflowTaskDueLabel(task = {}, nowMs = Date.now()) {
  const dueAt = Number(task.due_at || 0)
  if (!Number.isFinite(dueAt) || dueAt <= 0) {
    return '未设置到期'
  }

  const dueMs = dueAt * 1000
  const date = new Date(dueMs)
  const label = date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  const dueStatus = getWorkflowTaskDueStatus(task, nowMs)
  if (dueStatus === 'overdue') return `${label} 已超时`
  if (dueStatus === 'due_soon') return `${label} 即将到期`
  return label
}

function normalizeFilterValue(value, fallback = 'all') {
  const normalized = String(value || '').trim()
  return normalized || fallback
}

function normalizeKnownFilterValue(value, values, fallback = 'all') {
  const normalized = normalizeFilterValue(value, fallback)
  return values.has(normalized) ? normalized : fallback
}

function normalizePositiveInteger(value, fallback = 1) {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 1) return fallback
  return number
}

export function normalizeWorkflowTaskBoardFilters(filters = {}) {
  const mode = ['todo', 'approval'].includes(filters.mode) ? filters.mode : 'all'
  const status = normalizeKnownFilterValue(filters.status, STATUS_FILTER_VALUES)
  const range = mode === 'all' && filters.range === 'open' ? 'open' : undefined
  const requestedLane = (mode !== 'all' || range === 'open') && filters.lane === 'finished'
    ? 'all'
    : normalizeKnownFilterValue(filters.lane, LANE_FILTER_VALUES)
  const lane = requestedLane === 'all' && mode === 'all' && !range && isTerminalWorkflowTask({ task_status_key: status })
    ? 'finished'
    : requestedLane
  const due = normalizeKnownFilterValue(filters.due, DUE_FILTER_VALUES)
  const dueDateFrom = filters.dueDateFrom || ''
  const dueDateTo = filters.dueDateTo || ''
  const hasDueDates = lane !== 'finished' && due === 'all' && isCompleteDateRange({
    dateFrom: dueDateFrom || dueDateTo,
    dateTo: dueDateTo || dueDateFrom,
  })
  const sourceType = getBusinessDocumentTypeKey(normalizeFilterValue(filters.sourceType))
  const sourceSection = sourceType === 'all'
    ? normalizeKnownFilterValue(filters.sourceSection, SOURCE_SECTION_FILTER_VALUES)
    : getBusinessDocumentSectionKey(sourceType) || 'all'
  return {
    ...normalizeTaskDiscoveryFilters(filters, { includeStage: true }),
    ...normalizeTaskListFilters({ routeRole: filters.routeRole }),
    ...(hasDueDates ? { dueDateFrom, dueDateTo } : {}),
    ...(lane === 'finished' && isWorkflowHistoryDateFilter(filters) && filters.period ? { period: filters.period, dateFrom: filters.dateFrom || '', dateTo: filters.dateTo || '' } : {}),
    keyword: String(filters.keyword || '').trim(),
    ...(Object.values(WorkflowTaskAttention).includes(filters.riskAttention) ? { riskAttention: filters.riskAttention } : {}),
    status: (mode === 'approval' && status === 'blocked') || getWorkflowTaskBoardStatusOptions(lane, mode, range).some(
      (option) => option.value === status
    )
      ? status
      : 'all',
    role: normalizeKnownFilterValue(filters.role, ROLE_FILTER_VALUES),
    due: lane !== 'finished' && getWorkflowTaskBoardDueOptions(lane).some(
      (option) => option.value === due
    )
      ? due
      : 'all',
    sourceType,
    sourceSection,
    lane,
    ...(range ? { range } : {}),
    sort: normalizeKnownFilterValue(filters.sort, SORT_VALUES, 'smart'),
    mode,
    page: normalizePositiveInteger(filters.page),
    pageSize: normalizeWorkCenterPageSize(filters.pageSize),
  }
}

export function hasActiveWorkflowTaskBoardFilters(filters = {}) {
  const normalized = normalizeWorkflowTaskBoardFilters(filters)
  return (
    Boolean(normalized.routeRole) ||
    Boolean(normalized.period) ||
    Boolean(normalized.dueDateFrom || normalized.dueDateTo) ||
    DISCOVERY_FILTER_KEYS.some((key) => Boolean(normalized[key])) ||
    normalized.keyword !== DEFAULT_TASK_BOARD_FILTERS.keyword ||
    normalized.status !== DEFAULT_TASK_BOARD_FILTERS.status ||
    normalized.role !== DEFAULT_TASK_BOARD_FILTERS.role ||
    normalized.due !== DEFAULT_TASK_BOARD_FILTERS.due ||
    normalized.sourceType !== DEFAULT_TASK_BOARD_FILTERS.sourceType ||
    normalized.sourceSection !== DEFAULT_TASK_BOARD_FILTERS.sourceSection ||
    normalized.mode !== DEFAULT_TASK_BOARD_FILTERS.mode
  )
}

export function workflowTaskBoardExtraFilterCount(filters = {}, { calendar = false } = {}) {
  const normalized = normalizeWorkflowTaskBoardFilters(filters)
  return [
    normalized.routeRole,
    normalized.period,
    ...DISCOVERY_FILTER_KEYS.map((key) => normalized[key]),
    normalized.status !== DEFAULT_TASK_BOARD_FILTERS.status && !(normalized.mode === 'approval' && normalized.status === 'blocked'),
    !calendar && normalized.lane !== 'all' && normalized.lane !== getWorkflowTaskBoardShortcut(normalized),
    normalized.role !== DEFAULT_TASK_BOARD_FILTERS.role,
    !calendar && (normalized.due !== DEFAULT_TASK_BOARD_FILTERS.due || normalized.dueDateFrom || normalized.dueDateTo),
    normalized.sourceType !== DEFAULT_TASK_BOARD_FILTERS.sourceType || normalized.sourceSection !== DEFAULT_TASK_BOARD_FILTERS.sourceSection,
  ].filter(Boolean).length
}

export function readWorkflowTaskBoardFiltersFromSearch(searchParams = '') {
  const params =
    typeof searchParams.get === 'function'
      ? searchParams
      : new URLSearchParams(searchParams)
  return normalizeWorkflowTaskBoardFilters({
    ...Object.fromEntries(DISCOVERY_FILTER_KEYS.map((key) => [key, params.get(DISCOVERY_REQUEST_KEYS[key])])),
    period: params.get(FILTER_QUERY_KEYS.period) || '',
    dateFrom: params.get(FILTER_QUERY_KEYS.dateFrom) || '',
    dateTo: params.get(FILTER_QUERY_KEYS.dateTo) || '',
    dueDateFrom: params.get(FILTER_QUERY_KEYS.dueDateFrom),
    dueDateTo: params.get(FILTER_QUERY_KEYS.dueDateTo),
    keyword: params.get(FILTER_QUERY_KEYS.keyword),
    riskAttention: params.get('view') === 'risk' ? params.get(FILTER_QUERY_KEYS.riskAttention) : '',
    status: params.get(FILTER_QUERY_KEYS.status),
    role: params.get(FILTER_QUERY_KEYS.role),
    due: params.get(FILTER_QUERY_KEYS.due),
    routeRole: params.get(FILTER_QUERY_KEYS.routeRole),
    sourceType: params.get(FILTER_QUERY_KEYS.sourceType),
    sourceSection: params.get(FILTER_QUERY_KEYS.sourceSection),
    lane: params.get(FILTER_QUERY_KEYS.lane),
    range: params.get(FILTER_QUERY_KEYS.range),
    sort: params.get(FILTER_QUERY_KEYS.sort),
    mode: params.get(FILTER_QUERY_KEYS.mode),
    page: params.get(FILTER_QUERY_KEYS.page),
    pageSize: params.get(FILTER_QUERY_KEYS.pageSize),
  })
}

export function writeWorkflowTaskBoardFiltersToSearch(
  currentSearchParams = '',
  filters = {}
) {
  const params =
    typeof currentSearchParams.get === 'function'
      ? new URLSearchParams(currentSearchParams)
      : new URLSearchParams(currentSearchParams)
  const normalized = normalizeWorkflowTaskBoardFilters(filters)

  Object.values(FILTER_QUERY_KEYS).forEach((key) => params.delete(key))
  for (const key of ['module_key', 'chain_key', 'task_group']) params.delete(key)
  DISCOVERY_FILTER_KEYS.forEach((key) => { params.delete(DISCOVERY_REQUEST_KEYS[key]); if (normalized[key]) params.set(DISCOVERY_REQUEST_KEYS[key], normalized[key]) })

  for (const key of ['routeRole', 'period', 'dateFrom', 'dateTo', 'dueDateFrom', 'dueDateTo']) {
    if (normalized[key]) params.set(FILTER_QUERY_KEYS[key], normalized[key])
  }
  if (normalized.keyword) {
    params.set(FILTER_QUERY_KEYS.keyword, normalized.keyword)
  }
  if (normalized.riskAttention) params.set(FILTER_QUERY_KEYS.riskAttention, normalized.riskAttention)
  if (normalized.status !== DEFAULT_TASK_BOARD_FILTERS.status) {
    params.set(FILTER_QUERY_KEYS.status, normalized.status)
  }
  if (normalized.role !== DEFAULT_TASK_BOARD_FILTERS.role) {
    params.set(FILTER_QUERY_KEYS.role, normalized.role)
  }
  if (normalized.due !== DEFAULT_TASK_BOARD_FILTERS.due) {
    params.set(FILTER_QUERY_KEYS.due, normalized.due)
  }
  if (normalized.sourceType !== DEFAULT_TASK_BOARD_FILTERS.sourceType) {
    params.set(FILTER_QUERY_KEYS.sourceType, normalized.sourceType)
  }
  if (normalized.sourceSection !== DEFAULT_TASK_BOARD_FILTERS.sourceSection) {
    params.set(FILTER_QUERY_KEYS.sourceSection, normalized.sourceSection)
  }
  if (normalized.lane !== DEFAULT_TASK_BOARD_FILTERS.lane) {
    params.set(FILTER_QUERY_KEYS.lane, normalized.lane)
  }
  if (normalized.range) params.set(FILTER_QUERY_KEYS.range, normalized.range)
  if (normalized.sort !== DEFAULT_TASK_BOARD_FILTERS.sort) {
    params.set(FILTER_QUERY_KEYS.sort, normalized.sort)
  }
  if (normalized.page > 1 || normalized.lane !== DEFAULT_TASK_BOARD_FILTERS.lane) {
    params.set(FILTER_QUERY_KEYS.page, String(normalized.page))
  }
  if (normalized.mode !== DEFAULT_TASK_BOARD_FILTERS.mode) {
    params.set(FILTER_QUERY_KEYS.mode, normalized.mode)
  }
  if (normalized.pageSize !== DEFAULT_TASK_BOARD_FILTERS.pageSize) {
    params.set(FILTER_QUERY_KEYS.pageSize, String(normalized.pageSize))
  }

  return params
}

export function buildWorkflowTaskBoardRequest(filters = {}, { calendar = false } = {}) {
  const normalized = normalizeWorkflowTaskBoardFilters(filters)
  const params = {
    ...taskDiscoveryRequest(normalized, { includeStage: true }),
    ...taskListFilterRequest({ routeRole: normalized.routeRole }),
    limit: normalized.pageSize,
    offset: calendar ? 0 : (normalized.page - 1) * normalized.pageSize,
  }

  if (normalized.period) params.period = normalized.period
  if (normalized.dateFrom) params.date_from = normalized.dateFrom
  if (normalized.dateTo) params.date_to = normalized.dateTo
  if (!calendar && (normalized.dueDateFrom || normalized.dueDateTo)) {
    // A single populated input selects that day; the list API takes inclusive bounds.
    params.due_date_from = normalized.dueDateFrom || normalized.dueDateTo
    params.due_date_to = normalized.dueDateTo || normalized.dueDateFrom
  }
  if (normalized.keyword) params.keyword = normalized.keyword
  if (normalized.status !== DEFAULT_TASK_BOARD_FILTERS.status) {
    params.status = normalized.status
  } else if (normalized.range === 'open') {
    params.status = 'open'
  }
  if (normalized.role !== DEFAULT_TASK_BOARD_FILTERS.role) {
    params.owner_role_key = normalized.role
  }
  if (normalized.due !== DEFAULT_TASK_BOARD_FILTERS.due) {
    params.due = normalized.due
  }
  if (normalized.sourceType !== DEFAULT_TASK_BOARD_FILTERS.sourceType) {
    params.source_type = normalized.sourceType
  }
  if (normalized.sourceSection !== DEFAULT_TASK_BOARD_FILTERS.sourceSection) {
    params.source_section = normalized.sourceSection
  }
  if (!calendar) {
    params.lane_key = normalized.lane
    params.sort = normalized.sort
  }
  if (normalized.mode === 'approval') params.approval_only = true
  if (normalized.mode === 'todo') params.todo_only = true
  return params
}

export function getWorkflowTaskBoardRequestKey(request = {}) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(request).sort(([left], [right]) =>
        left.localeCompare(right)
      )
    )
  )
}

export function getWorkflowTaskBoardSummaryRequestKey(request = {}) {
  const {
    lane_key: _laneKey,
    limit: _limit,
    offset: _offset,
    sort: _sort,
    ...summaryRequest
  } = request
  return getWorkflowTaskBoardRequestKey(summaryRequest)
}

export function getWorkflowTaskBoardQuickCountRequest(filters, request) {
  const shortcut = getWorkflowTaskBoardShortcut(filters)
  if (filters.mode === 'todo' || (filters.mode === 'all' && shortcut === 'all')) return null
  const other = filters.mode === 'approval' && shortcut === 'all' ? 'blocked' : 'all'
  const comparison = buildWorkflowTaskBoardRequest(selectWorkflowTaskBoardShortcut(filters, other))
  if (getWorkflowTaskBoardSummaryRequestKey(comparison) === getWorkflowTaskBoardSummaryRequestKey(request)) return null
  return { ...comparison, lane_key: 'all', limit: 1, offset: 0, sort: 'smart' }
}

export function getWorkflowTaskBoardQuickCounts(filters, page, comparison) {
  const { mode, lane } = filters
  if (mode === 'todo') return { all: page?.total, exception: page?.counts.exception, due: page?.counts.due }
  const shortcut = getWorkflowTaskBoardShortcut(filters)
  const totalForLane = (board) => lane === 'all' ? board?.total : board?.counts[lane]
  if (mode === 'approval') {
    const isBlocked = shortcut === 'blocked'
    return {
      all: totalForLane(isBlocked ? comparison : page),
      blocked: totalForLane(isBlocked ? page : comparison),
    }
  }
  const all = comparison === undefined ? page : comparison
  const historyCompatible = [filters.status, filters.due].every((value) => !value || value === 'all') &&
    !filters.dueDateFrom && !filters.dueDateTo
  return {
    all: lane === 'finished' ? all?.total : totalForLane(all),
    open: shortcut === 'open' ? totalForLane(page) : all ? (
      lane === 'all' || lane === 'finished' ? all.total - all.counts.finished : all.counts[lane]
    ) : undefined,
    finished: shortcut === 'finished' ? page?.counts.finished : historyCompatible ? all?.counts.finished : null,
  }
}

export function resolveWorkflowTaskBoardResponseState(
  responseState = null,
  request = {}
) {
  if (
    !responseState ||
    responseState.requestKey !== getWorkflowTaskBoardRequestKey(request)
  ) {
    return null
  }
  return responseState.response || null
}

function normalizeNonNegativeInteger(value) {
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : 0
}

export function buildWorkflowTaskBoardModel(response = {}, filters = {}) {
  const normalizedFilters = normalizeWorkflowTaskBoardFilters(filters)
  if (response !== null && response !== undefined) {
    requireWorkflowTaskBoardResponse(
      response,
      buildWorkflowTaskBoardRequest(normalizedFilters)
    )
  }
  const normalizedResponse = response || {}
  const responseLanes = new Map(
    (Array.isArray(normalizedResponse.lanes) ? normalizedResponse.lanes : [])
      .filter((lane) => LANE_FILTER_VALUES.has(String(lane?.key || '').trim()))
      .map((lane) => [String(lane.key).trim(), lane])
  )
  const counts = Object.fromEntries(
    TASK_BOARD_LANE_DEFINITIONS.map((definition) => {
      const responseLane = responseLanes.get(definition.key)
      const countValue = Object.hasOwn(
        normalizedResponse.counts || {},
        definition.key
      )
        ? normalizedResponse.counts[definition.key]
        : responseLane?.total
      return [definition.key, normalizeNonNegativeInteger(countValue)]
    })
  )
  const total = normalizeNonNegativeInteger(normalizedResponse.total)
  const selectedLane = normalizedFilters.lane
  const definition = selectedLane === 'all'
    ? { key: 'all', title: TASK_BOARD_QUICK_OPTIONS[normalizedFilters.mode].find(({ value }) => value === getWorkflowTaskBoardShortcut(normalizedFilters)).label }
    : TASK_BOARD_LANE_DEFINITIONS.find((lane) => lane.key === selectedLane)
  const responseLane = responseLanes.get(selectedLane)
  const selectedLaneModel = {
    ...definition,
    count: selectedLane === 'all' ? total : counts[selectedLane],
    tasks: responseLane?.tasks || [],
    limit: responseLane?.limit || normalizedFilters.pageSize,
    offset: responseLane?.offset || 0,
  }
  const pageCount = Math.max(1, Math.ceil(selectedLaneModel.count / normalizedFilters.pageSize))

  return {
    snapshotAt: normalizeNonNegativeInteger(normalizedResponse.snapshot_at),
    total,
    counts,
    visibleLanes: [selectedLaneModel],
    selectedLane,
    requestedPage: normalizedFilters.page,
    page: Math.min(normalizedFilters.page, pageCount),
    pageCount,
  }
}
