import { businessStatusTone } from './businessStatusTone.mjs'
import { WorkflowTaskStatus } from '../../common/consts/statuses.generated.mjs'
import { getWorkflowTaskEventStatusLabel } from '../../common/consts/workflowTaskStatusLabels.mjs'
import { getRoleDisplayName, ROLE_DISPLAY_NAMES } from './roleKeys.mjs'
import { BUSINESS_STATUS_OPTIONS } from '../config/workflowStatus.mjs'
import { isApprovalWorkflowTask } from './workflowDashboardStats.mjs'
import { workflowTaskActionInput } from './workflowTaskActionContract.mjs'

const BUSINESS_STATUS_LABELS = new Map(BUSINESS_STATUS_OPTIONS.map(({ key, label }) => [key, label]))

export { getWorkflowTaskEventStatusLabel }

const EVENT_PRESENTATIONS = Object.freeze({
  source_state_changed: {
    categoryLabel: '来源进度',
    label: '来源业务进度已更新',
    tone: 'info',
  },
  process_resumed: {
    marker: 'resume',
    categoryLabel: '恢复',
    label: '流程已恢复，任务可继续办理',
    tone: 'info',
  },
  created: {
    marker: 'created',
    categoryLabel: '进度',
    label: '任务已创建',
    approvalLabel: '审批已发起',
    tone: 'info',
  },
  payload_refreshed: {
    categoryLabel: '进度',
    label: '任务信息已更新',
    tone: 'neutral',
  },
  urge_task: {
    marker: 'remind',
    categoryLabel: '责任流转',
    label: '已催办任务',
    tone: 'warning',
  },
  urge_role: {
    marker: 'remind',
    categoryLabel: '责任流转',
    label: '已催办负责岗位',
    tone: 'warning',
  },
  urge_assignee: {
    marker: 'remind',
    categoryLabel: '责任流转',
    label: '已催办指定处理人',
    tone: 'warning',
  },
  escalate_to_pmc: {
    marker: 'escalate',
    categoryLabel: '责任流转',
    label: '已升级至计划人员（PMC）',
    tone: 'warning',
  },
  escalate_to_boss: {
    marker: 'escalate',
    categoryLabel: '责任流转',
    label: '已升级至老板',
    tone: 'warning',
  },
  reassigned: {
    marker: 'transfer',
    categoryLabel: '责任流转',
    label: '已转交处理人',
    tone: 'info',
  },
  unassigned: {
    marker: 'transfer',
    categoryLabel: '责任流转',
    label: '已交回负责岗位处理',
    tone: 'info',
  },
  recovery_withdrawn: {
    marker: 'withdrawn',
    categoryLabel: '恢复',
    label: '任务已由系统撤回',
    tone: 'neutral',
  },
  source_cancelled_withdrawal: {
    marker: 'withdrawn',
    categoryLabel: '进度',
    label: '来源取消，任务已撤回',
    tone: 'danger',
  },
})

function normalizedText(value) {
  return String(value ?? '').trim()
}

function positiveInteger(value) {
  const normalized = Number(value)
  return Number.isSafeInteger(normalized) && normalized > 0 ? normalized : 0
}

function eventDate(value) {
  if (value === null || value === undefined || value === '') return null
  const numeric = Number(value)
  if (Number.isFinite(numeric)) {
    if (numeric <= 0) return null
    const milliseconds = numeric < 1_000_000_000_000 ? numeric * 1000 : numeric
    const date = new Date(milliseconds)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatWorkflowTaskEventTime(value) {
  const date = eventDate(value)
  if (!date) return '时间未记录'
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function statusChangedPresentation(event, approvalTask) {
  const fromStatusKey = normalizedText(event?.from_status_key)
  const toStatusKey = normalizedText(event?.to_status_key)
  if (toStatusKey === 'done') {
    return {
      marker: toStatusKey,
      categoryLabel: '进度',
      label: approvalTask ? '审批已通过' : '任务已完成',
      tone: businessStatusTone('task', toStatusKey),
    }
  }
  if (toStatusKey === 'blocked') {
    return {
      marker: toStatusKey,
      categoryLabel: '异常',
      label: '任务受阻',
      tone: businessStatusTone('task', toStatusKey),
    }
  }
  if (toStatusKey === 'rejected') {
    return {
      marker: toStatusKey,
      categoryLabel: '异常',
      label: approvalTask ? '审批已退回' : '任务已退回',
      tone: businessStatusTone('task', toStatusKey),
    }
  }
  if (toStatusKey === 'withdrawn') {
    return {
      marker: toStatusKey,
      categoryLabel: '进度',
      label: '任务已由系统撤回',
      tone: businessStatusTone('task', toStatusKey),
    }
  }
  if (toStatusKey === 'ready') {
    return {
      marker: fromStatusKey === 'blocked' ? 'resume' : null,
      categoryLabel: fromStatusKey === 'blocked' ? '恢复' : '进度',
      label:
        fromStatusKey === 'blocked' ? '任务已恢复待处理' : '任务转为待处理',
      tone: businessStatusTone('task', toStatusKey),
    }
  }
  return {
    categoryLabel: '进度',
    label: '任务状态已更新',
    tone: businessStatusTone('task', toStatusKey),
  }
}

function eventPresentation(event, approvalTask) {
  const eventType = normalizedText(event?.event_type)
  if (eventType === 'status_changed') {
    return statusChangedPresentation(event, approvalTask)
  }
  const presentation = EVENT_PRESENTATIONS[eventType]
  if (!Object.hasOwn(EVENT_PRESENTATIONS, eventType)) {
    return {
      categoryLabel: '记录',
      label: '任务记录已更新',
      tone: 'neutral',
    }
  }
  return {
    categoryLabel: presentation.categoryLabel,
    label:
      approvalTask && presentation.approvalLabel
        ? presentation.approvalLabel
        : presentation.label,
    tone: presentation.tone,
    marker: presentation.marker,
  }
}

function eventTransitionLabel(event) {
  if (event?.event_type === 'source_state_changed') {
    const from = BUSINESS_STATUS_LABELS.get(event.payload?.from_business_status_key)
    const to = BUSINESS_STATUS_LABELS.get(event.payload?.to_business_status_key)
    return from && to && from !== to ? `${from} → ${to}` : to || from || ''
  }
  const fromLabel = getWorkflowTaskEventStatusLabel(event?.from_status_key)
  const toLabel = getWorkflowTaskEventStatusLabel(event?.to_status_key)
  if (fromLabel && toLabel && fromLabel !== toLabel) {
    return `${fromLabel} → ${toLabel}`
  }
  return toLabel || fromLabel
}

export function presentWorkflowTaskEvent(
  event = {},
  { approvalTask = false, index = 0, task = {} } = {}
) {
  const presentation = eventPresentation(event, approvalTask)
  const action = event.event_type === 'status_changed'
    ? ({ done: 'complete', blocked: 'block', rejected: 'reject', ready: 'resume' })[event.to_status_key]
    : ['reassigned', 'unassigned'].includes(event.event_type) ? 'assign'
      : /^(urge_|escalate_to_)/u.test(event.event_type || '') ? 'urge' : ''
  const input = workflowTaskActionInput(task, action)
  const reason = normalizedText(event.reason) || (
    event.event_type === 'status_changed' && event.to_status_key === 'done'
      ? normalizedText(event.payload?.feedback) : ''
  )
  const taskVersion = positiveInteger(event.task_version)
  const actorRoleKey = normalizedText(event.actor_role_key)
  const actorRoleLabel = ROLE_DISPLAY_NAMES[actorRoleKey] || ''
  const actorName =
    normalizedText(event.actor_display_name) ||
    normalizedText(event.actor_username)
  const actorLabel = actorName
    ? actorRoleLabel
      ? `${actorName}（${actorRoleLabel}）`
      : actorName
    : actorRoleLabel || '系统'
  return {
    key:
      positiveInteger(event.id) ||
      `${normalizedText(event.event_type) || 'event'}-${index}`,
    ...presentation,
    actorLabel,
    actorName,
    actorRoleLabel,
    actorRoleKey,
    reason,
    reasonLabel: input.label,
    reasonMissing: !reason && input.required,
    reasonDetail: reason || (input.required ? '未记录' : '未补充说明'),
    timeLabel: formatWorkflowTaskEventTime(event.created_at),
    // 流程跟踪直接对照任务前后状态。紧凑记录展示来源变化，任务状态在单条详情核对。
    sourceTransition: event.event_type === 'source_state_changed',
    taskTransition: event.event_type === 'status_changed' &&
      Boolean(getWorkflowTaskEventStatusLabel(event.from_status_key) && getWorkflowTaskEventStatusLabel(event.to_status_key)) &&
      event.from_status_key !== event.to_status_key,
    transitionLabel: eventTransitionLabel(event),
    versionLabel: taskVersion ? `版本 ${taskVersion}` : '',
  }
}

export function getWorkflowTaskAssigneeLabel(task = {}) {
  return positiveInteger(task.assignee_id)
    ? normalizedText(task.discovery?.assignee_name) || '已指定办理人'
    : '未指定办理人'
}

export function buildWorkflowTaskResponsibilityItems(task = {}) {
  const items = [
    {
      key: 'owner-role',
      label: '当前负责岗位',
      value: getRoleDisplayName(task.owner_role_key, '负责岗位待确认'),
    },
    {
      key: 'assignee',
      label: '处理人',
      value: getWorkflowTaskAssigneeLabel(task),
    },
    {
      key: 'status',
      label: '当前任务状态',
      value:
        getWorkflowTaskEventStatusLabel(task.task_status_key) || '状态待确认',
    },
  ]

  const urgeCount = positiveInteger(task.urge_count)
  if (urgeCount) {
    const lastUrgedAt = formatWorkflowTaskEventTime(task.last_urged_at)
    items.push({
      key: 'urge',
      label: '催办情况',
      value: `已催办 ${urgeCount} 次${
        lastUrgedAt === '时间未记录' ? '' : ` · 最近 ${lastUrgedAt}`
      }`,
    })
  }

  const escalationRoleKey = normalizedText(task.escalate_target_role_key)
  if (escalationRoleKey) {
    const escalatedAt = formatWorkflowTaskEventTime(task.escalated_at)
    items.push({
      key: 'escalation',
      label: '当前升级责任',
      value: `${getRoleDisplayName(escalationRoleKey, '升级岗位')}${
        escalatedAt === '时间未记录' ? '' : ` · ${escalatedAt}`
      }`,
    })
  }

  const currentReason = normalizedText(task.blocked_reason)
  if (currentReason) {
    items.push({
      key: 'current-reason',
      label:
        normalizedText(task.task_status_key) === WorkflowTaskStatus.REJECTED
          ? '当前退回原因'
          : normalizedText(task.task_status_key) === WorkflowTaskStatus.WITHDRAWN
            ? '当前撤回原因'
            : '当前阻塞原因',
      value: currentReason,
    })
  }
  return items
}

export function buildWorkflowTaskEventTrailModel({
  events = [],
  task = {},
  approvalTask = isApprovalWorkflowTask(task),
} = {}) {
  const normalizedEvents = Array.isArray(events) ? events.filter(Boolean) : []
  return {
    items: normalizedEvents.map((event, index) =>
      presentWorkflowTaskEvent(event, { approvalTask, index, task })
    ),
    responsibilityItems: buildWorkflowTaskResponsibilityItems(task),
    summaryLabel: normalizedEvents.length
      ? `最近 ${normalizedEvents.length} 条`
      : '暂无事件',
  }
}
