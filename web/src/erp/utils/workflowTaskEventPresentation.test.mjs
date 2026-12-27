import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildWorkflowTaskEventTrailModel,
  buildWorkflowTaskResponsibilityItems,
  formatWorkflowTaskEventTime,
  getWorkflowTaskAssigneeLabel,
  presentWorkflowTaskEvent,
} from './workflowTaskEventPresentation.mjs'

test('timeline markers follow the recorded action, including approval, recovery and withdrawal', () => {
  const actions = {
    created: 'created',
    reassigned: 'transfer',
    unassigned: 'transfer',
    urge_task: 'remind',
    urge_role: 'remind',
    urge_assignee: 'remind',
    escalate_to_pmc: 'escalate',
    escalate_to_boss: 'escalate',
    process_resumed: 'resume',
    source_cancelled_withdrawal: 'withdrawn',
    recovery_withdrawn: 'withdrawn',
  }
  for (const [type, marker] of Object.entries(actions)) {
    assert.equal(presentWorkflowTaskEvent({ event_type: type }).marker, marker, type)
  }
  for (const type of ['payload_refreshed', 'source_state_changed', 'unknown']) {
    assert.equal(presentWorkflowTaskEvent({ event_type: type, to_status_key: 'done' }).marker, undefined, type)
  }
  for (const status of ['done', 'blocked', 'rejected', 'withdrawn']) {
    const event = { event_type: 'status_changed', from_status_key: 'ready', to_status_key: status }
    assert.equal(presentWorkflowTaskEvent(event).marker, status)
    assert.equal(presentWorkflowTaskEvent(event, { approvalTask: true }).marker, status)
  }
  const ready = { event_type: 'status_changed', to_status_key: 'ready' }
  assert.equal(presentWorkflowTaskEvent(ready).marker, null)
  assert.equal(presentWorkflowTaskEvent({ ...ready, from_status_key: 'blocked' }).marker, 'resume')
})

test('optional empty explanation preserves the real action and never reuses a blocked reason', () => {
  const task = { task_group: 'generic', blocked_reason: '旧阻塞原因' }
  const item = presentWorkflowTaskEvent({ event_type: 'status_changed', from_status_key: 'blocked', to_status_key: 'ready', reason: '  ', payload: { blocked_reason: '旧阻塞原因', last_urge_reason: '上次催办说明' }, actor_display_name: '办理人', created_at: 1793370000 }, { task })
  assert.equal(item.label, '任务已恢复待处理')
  assert.equal(item.actorName, '办理人')
  assert.equal(item.reason, '')
  assert.equal(item.reasonMissing, false)
  assert.equal(item.reasonDetail, '未补充说明')
  assert.doesNotMatch(item.label, /已解决/u)
})

test('missing required reasons and followup results are marked without fabricating content', () => {
  for (const [task, status, label] of [
    [{}, 'blocked', '受阻原因'],
    [{}, 'rejected', '退回原因'],
    [{ task_group: 'business_followup' }, 'done', '处理结果'],
    [{ required_capability_key: 'finance.payment.approve' }, 'done', '审批意见'],
  ]) {
    const item = presentWorkflowTaskEvent({ event_type: 'status_changed', to_status_key: status }, { task })
    assert.equal(item.reason, '')
    assert.equal(item.reasonLabel, label)
    assert.equal(item.reasonMissing, true)
    assert.equal(item.reasonDetail, '未记录')
  }
  const result = presentWorkflowTaskEvent({ event_type: 'status_changed', to_status_key: 'done', payload: { feedback: '已核对包装要求' } }, { task: { task_group: 'business_followup' } })
  assert.equal(result.reason, '已核对包装要求')
  assert.equal(result.reasonMissing, false)
})

test('task event adapter derives approval wording from the shared task classification', () => {
  const events = [{ event_type: 'status_changed', from_status_key: 'ready', to_status_key: 'done' }]
  for (const task of [{ owner_role_key: 'boss' }, { payload: { notification_type: 'approval_required' } }]) {
    assert.equal(buildWorkflowTaskEventTrailModel({ events, task }).items[0].label, '审批已通过')
  }
  assert.equal(buildWorkflowTaskEventTrailModel({ events, task: { owner_role_key: 'warehouse' } }).items[0].label, '任务已完成')
  assert.equal(buildWorkflowTaskEventTrailModel({ events, task: { owner_role_key: 'boss' }, approvalTask: false }).items[0].label, '任务已完成')
})

test('workflow task event presentation uses approval language only for approval tasks', () => {
  const event = {
    id: 11,
    event_type: 'status_changed',
    from_status_key: 'ready',
    to_status_key: 'done',
    actor_role_key: 'boss',
    actor_username: 'boss01',
    actor_display_name: '王总',
    task_version: 4,
    created_at: 1_720_000_000,
  }

  assert.deepEqual(
    {
      label: presentWorkflowTaskEvent(event).label,
      approvalLabel: presentWorkflowTaskEvent(event, {
        approvalTask: true,
      }).label,
      transitionLabel: presentWorkflowTaskEvent(event).transitionLabel,
      actorLabel: presentWorkflowTaskEvent(event).actorLabel,
      actorName: presentWorkflowTaskEvent(event).actorName,
      actorRoleLabel: presentWorkflowTaskEvent(event).actorRoleLabel,
      versionLabel: presentWorkflowTaskEvent(event).versionLabel,
    },
    {
      label: '任务已完成',
      approvalLabel: '审批已通过',
      transitionLabel: '待处理 → 已完成',
      actorLabel: '王总（老板）',
      actorName: '王总',
      actorRoleLabel: '老板',
      versionLabel: '版本 4',
    }
  )
})

test('workflow task event presentation distinguishes exception recovery and responsibility changes', () => {
  const blocked = presentWorkflowTaskEvent({
    event_type: 'status_changed',
    from_status_key: 'ready',
    to_status_key: 'blocked',
    reason: '等待补充质检照片',
  })
  const recovered = presentWorkflowTaskEvent({
    event_type: 'status_changed',
    from_status_key: 'blocked',
    to_status_key: 'ready',
  })
  const escalated = presentWorkflowTaskEvent({
    event_type: 'escalate_to_pmc',
    actor_role_key: 'warehouse',
    actor_username: 'warehouse01',
  })
  const returnedToPool = presentWorkflowTaskEvent({
    event_type: 'unassigned',
  })

  assert.equal(blocked.categoryLabel, '异常')
  assert.equal(blocked.tone, 'warning')
  assert.equal(blocked.reason, '等待补充质检照片')
  assert.equal(recovered.categoryLabel, '恢复')
  assert.equal(recovered.label, '任务已恢复待处理')
  assert.equal(escalated.categoryLabel, '责任流转')
  assert.equal(escalated.label, '已升级至计划人员（PMC）')
  assert.equal(escalated.actorLabel, 'warehouse01（仓库）')
  assert.equal(escalated.actorName, 'warehouse01')
  assert.equal(escalated.actorRoleLabel, '仓库')
  assert.equal(returnedToPool.label, '已交回负责岗位处理')
})

test('workflow task event presentation keeps unknown event keys out of user copy', () => {
  const item = presentWorkflowTaskEvent({
    event_type: 'future_internal_event_key',
    actor_role_key: 'unknown_internal_role',
  })

  assert.equal(item.label, '任务记录已更新')
  assert.equal(item.categoryLabel, '记录')
  assert.equal(item.actorLabel, '系统')
  assert.doesNotMatch(item.label, /future_internal_event_key/u)
  assert.doesNotMatch(item.actorLabel, /unknown_internal_role/u)
})

test('workflow task event presentation keeps system withdrawal distinct from rejection', () => {
  const event = presentWorkflowTaskEvent({
    event_type: 'source_cancelled_withdrawal',
    from_status_key: 'ready',
    to_status_key: 'withdrawn',
    reason: '来源单据已取消',
  })
  assert.equal(event.label, '来源取消，任务已撤回')
  assert.equal(event.tone, 'danger')
  assert.equal(event.transitionLabel, '待处理 → 已撤回')
  assert.equal(event.reason, '来源单据已取消')

  const items = buildWorkflowTaskResponsibilityItems({
    owner_role_key: 'sales',
    task_status_key: 'withdrawn',
    blocked_reason: '来源单据已取消',
  })
  assert.equal(
    items.find((item) => item.key === 'current-reason')?.label,
    '当前撤回原因'
  )
})

test('workflow task responsibility summary avoids exposing assignee ids', () => {
  const items = buildWorkflowTaskResponsibilityItems({
    owner_role_key: 'quality',
    assignee_id: 987,
    task_status_key: 'blocked',
    blocked_reason: '等待复检',
    urge_count: 2,
    last_urged_at: 1_720_000_000,
    escalate_target_role_key: 'boss',
    escalated_at: 1_720_000_100,
  })
  const copy = items.map((item) => `${item.label}:${item.value}`).join('|')

  assert.match(copy, /当前负责岗位:品质/u)
  assert.match(copy, /处理人:已指定办理人/u)
  assert.match(copy, /催办情况:已催办 2 次/u)
  assert.match(copy, /当前升级责任:老板/u)
  assert.match(copy, /当前阻塞原因:等待复检/u)
  assert.doesNotMatch(copy, /987/u)
})

test('workflow task event trail preserves authoritative newest-first input order', () => {
  const model = buildWorkflowTaskEventTrailModel({
    task: { owner_role_key: 'warehouse', task_status_key: 'ready' },
    events: [
      { id: 3, event_type: 'urge_task' },
      { id: 2, event_type: 'created', to_status_key: 'ready' },
    ],
  })

  assert.deepEqual(
    model.items.map((item) => item.key),
    [3, 2]
  )
  assert.equal(model.summaryLabel, '最近 2 条')
  assert.equal(model.responsibilityItems[0].value, '仓库')
})

test('workflow task event time makes missing or invalid timestamps explicit', () => {
  assert.equal(formatWorkflowTaskEventTime(0), '时间未记录')
  assert.equal(formatWorkflowTaskEventTime('not-a-time'), '时间未记录')
  assert.notEqual(formatWorkflowTaskEventTime(1_720_000_000), '时间未记录')
})

test('assignee display follows assignment state even when the name is missing or stale', () => {
  assert.equal(getWorkflowTaskAssigneeLabel({}), '未指定办理人')
  assert.equal(getWorkflowTaskAssigneeLabel({ assignee_id: 0, discovery: { assignee_name: '旧办理人' } }), '未指定办理人')
  assert.equal(getWorkflowTaskAssigneeLabel({ assignee_id: 31, discovery: { assignee_name: '  小林  ' } }), '小林')
  assert.equal(getWorkflowTaskAssigneeLabel({ assignee_id: 31, discovery: { assignee_name: '  ' } }), '已指定办理人')
  assert.equal(getWorkflowTaskAssigneeLabel({ assignee_id: -1, discovery: { assignee_name: '旧办理人' } }), '未指定办理人')
  for (const task_status_key of ['done', 'rejected', 'withdrawn']) {
    assert.equal(getWorkflowTaskAssigneeLabel({ task_status_key, assignee_id: 0, discovery: { assignee_name: '旧办理人' } }), '未指定办理人')
  }
})

test('source progress and process recovery retain their actual meaning without exposing unknown payload', () => {
  const source = presentWorkflowTaskEvent({
    event_type: 'source_state_changed',
    payload: { from_business_status_key: 'project_pending', to_business_status_key: 'project_approved', secret: 'must-not-render' },
  })
  assert.equal(source.label, '来源业务进度已更新')
  assert.match(source.transitionLabel, /→/u)
  assert.doesNotMatch(JSON.stringify(source), /must-not-render/u)
  const unknown = presentWorkflowTaskEvent({ event_type: 'source_state_changed', payload: { to_business_status_key: 'unknown_internal_key' } })
  assert.equal(unknown.transitionLabel, '')
  const resumed = presentWorkflowTaskEvent({ event_type: 'process_resumed', from_status_key: 'blocked', to_status_key: 'ready', reason: '材料已补齐' })
  assert.equal(resumed.categoryLabel, '恢复')
  assert.equal(resumed.transitionLabel, '已阻塞 → 待处理')
  assert.equal(resumed.reason, '材料已补齐')
})
