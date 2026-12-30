import assert from 'node:assert/strict'
import test from 'node:test'

import {
  TASK_BOARD_SORT_OPTIONS,
  buildWorkflowTaskBoardModel,
  buildWorkflowTaskBoardRequest,
  buildWorkflowTaskBoardRoleOptions,
  getWorkflowTaskBoardClassificationOptions,
  getWorkflowTaskBoardQuickCountRequest,
  getWorkflowTaskBoardQuickCounts,
  getWorkflowTaskBoardRequestKey,
  getWorkflowTaskBoardRiskTags,
  getWorkflowTaskBoardShortcut,
  getWorkflowTaskBoardSummaryRequestKey,
  getWorkflowTaskBoardStatusOptions,
  getWorkflowTaskBoardDueOptions,
  getWorkflowTaskActionPermission,
  getWorkflowTaskBusinessStatusLabel,
  getWorkflowTaskCodeLabel,
  getWorkflowTaskOwnerRoleLabel,
  getWorkflowTaskReason,
  getWorkflowTaskReasonLabel,
  getWorkflowTaskStatusMeta,
  getWorkflowTaskStatusRiskTags,
  hasActiveWorkflowTaskBoardFilters,
  workflowTaskBoardExtraFilterCount,
  readWorkflowTaskBoardFiltersFromSearch,
  resolveWorkflowTaskBoardResponseState,
  selectWorkflowTaskBoardShortcut,
  TASK_BOARD_ROLE_OPTIONS,
  writeWorkflowTaskBoardFiltersToSearch,
} from './workflowTaskBoard.mjs'
import { WORK_CENTER_DEFAULT_PAGE_SIZE } from './workCenterPagination.mjs'

const now = Math.floor(Date.now() / 1000)

test('单据模块与类型共用网址状态，整组请求保留分页且清空不残留', () => {
  const group = readWorkflowTaskBoardFiltersFromSearch('source_section=production&page=2')
  assert.equal(group.sourceSection, 'production')
  assert.equal(group.sourceType, 'all')
  assert.equal(buildWorkflowTaskBoardRequest(group).source_section, 'production')
  assert.equal(buildWorkflowTaskBoardRequest(group).offset, 20)
  assert.equal(workflowTaskBoardExtraFilterCount(group), 1)
  assert.equal(buildWorkflowTaskBoardRequest(group, { calendar: true }).source_section, 'production')
  const leaf = readWorkflowTaskBoardFiltersFromSearch('source=production-progress&source_section=purchase')
  assert.equal(leaf.sourceType, 'production_fact')
  assert.equal(leaf.sourceSection, 'production')
  assert.equal(workflowTaskBoardExtraFilterCount(leaf), 1)
  assert.deepEqual(readWorkflowTaskBoardFiltersFromSearch(writeWorkflowTaskBoardFiltersToSearch('', leaf)), leaf)
  const cleared = writeWorkflowTaskBoardFiltersToSearch('source_section=production&source=production_fact&q=入库', { keyword: '入库' })
  assert.equal(cleared.has('source'), false)
  assert.equal(cleared.has('source_section'), false)
  assert.equal(cleared.get('q'), '入库')
  assert.equal(readWorkflowTaskBoardFiltersFromSearch('source_section=unknown').sourceSection, 'all')
})

test('移除的事项条件不恢复、不请求，清理旧链接时保留其他筛选与页码', () => {
  const before = 'q=入库&source=outsourcing_fact&task_group=handoff_outsourcing_inbound&page=2'
  const filters = readWorkflowTaskBoardFiltersFromSearch(before)
  assert.equal(Object.hasOwn(filters, 'taskGroup'), false)
  assert.equal(workflowTaskBoardExtraFilterCount(filters), 1)
  assert.equal(Object.hasOwn(buildWorkflowTaskBoardRequest(filters), 'task_group'), false)
  assert.equal(Object.hasOwn(buildWorkflowTaskBoardRequest({ ...filters, taskGroup: 'handoff_outsourcing_inbound' }), 'task_group'), false)
  assert.equal(Object.hasOwn(buildWorkflowTaskBoardRequest(filters, { calendar: true }), 'task_group'), false)
  assert.equal(buildWorkflowTaskBoardRequest(filters).offset, 20)
  const next = writeWorkflowTaskBoardFiltersToSearch(before, filters)
  assert.equal(next.has('task_group'), false)
  assert.equal(next.get('source'), 'outsourcing_fact')
  assert.equal(next.get('q'), '入库')
  assert.equal(next.get('page'), '2')
  assert.equal(Object.hasOwn(buildWorkflowTaskBoardRequest(readWorkflowTaskBoardFiltersFromSearch(next)), 'task_group'), false)
})

test('task filter count excludes search, visible category and sorting, counting a date range once', () => {
  assert.equal(workflowTaskBoardExtraFilterCount({ keyword: '小熊', mode: 'approval', lane: 'actionable', sort: 'newest' }), 1)
  assert.equal(workflowTaskBoardExtraFilterCount({ lane: 'finished', period: 'custom', dateFrom: '2026-10-01', dateTo: '2026-10-22', status: 'done', role: 'warehouse', sourceType: 'sales_order' }), 4)
  assert.equal(workflowTaskBoardExtraFilterCount({ due: 'overdue' }), 1)
  assert.equal(workflowTaskBoardExtraFilterCount({ due: 'overdue' }, { calendar: true }), 0)
})

test('all-task pages retain every server row and restore pagination, sorting and filters', () => {
  const filters = readWorkflowTaskBoardFiltersFromSearch('mode=todo&page=2&sort=newest&q=包装&role=warehouse')
  assert.deepEqual(readWorkflowTaskBoardFiltersFromSearch(writeWorkflowTaskBoardFiltersToSearch('', filters)), filters)
  const request = buildWorkflowTaskBoardRequest(filters)
  assert.deepEqual(request, { todo_only: true, lane_key: 'all', sort: 'newest', keyword: '包装', owner_role_key: 'warehouse', limit: 20, offset: 20 })
  const tasks = Array.from({ length: 20 }, (_, index) => ({ id: 21 + index, version: 1, task_status_key: index % 2 ? 'blocked' : 'ready' }))
  const response = { snapshot_at: now, total: 45, counts: { actionable: 25, exception: 10, due: 10, finished: 0 }, lanes: [{ key: 'all', total: 45, limit: 20, offset: 20, tasks }], source_types: [], owner_role_keys: [] }
  const model = buildWorkflowTaskBoardModel(response, filters)
  assert.equal(model.pageCount, 3)
  assert.equal(model.page, 2)
  assert.equal(model.visibleLanes.length, 1)
  assert.equal(model.visibleLanes[0].title, '全部待办')
  assert.equal(model.visibleLanes[0].count, 45)
  assert.deepEqual(model.visibleLanes[0].tasks, tasks)
  assert.deepEqual(buildWorkflowTaskBoardRequest(filters, { calendar: true }), { todo_only: true, keyword: '包装', owner_role_key: 'warehouse', limit: 20, offset: 0 })
})

test('terminal status filters focus the finished category and survive URL restoration', () => {
  for (const status of ['done', 'rejected', 'withdrawn']) {
    const filters = readWorkflowTaskBoardFiltersFromSearch(`status=${status}&q=包装&role=warehouse&due=overdue`)
    assert.equal(filters.lane, 'finished')
    assert.equal(filters.status, status)
    assert.equal(filters.due, 'all')
    const request = buildWorkflowTaskBoardRequest(filters)
    assert.equal(request.lane_key, 'finished')
    assert.equal(request.status, status)
    assert.equal(request.keyword, '包装')
    assert.equal(request.owner_role_key, 'warehouse')
    assert.equal(request.limit, WORK_CENTER_DEFAULT_PAGE_SIZE)
    assert.deepEqual(readWorkflowTaskBoardFiltersFromSearch(writeWorkflowTaskBoardFiltersToSearch('', filters)), filters)
    assert.equal(buildWorkflowTaskBoardRequest({ mode: 'approval', status }).lane_key, 'all')
  }
  assert.equal(readWorkflowTaskBoardFiltersFromSearch('status=ready').lane, 'all')
  assert.equal(readWorkflowTaskBoardFiltersFromSearch('lane=exception&status=done').status, 'all')
})

test('待办常规分类仍可从筛选查看，审批受阻走独立状态筛选并统计完整结果', () => {
  const regular = readWorkflowTaskBoardFiltersFromSearch('mode=todo&lane=actionable')
  assert.equal(getWorkflowTaskBoardShortcut(regular), 'all')
  assert.equal(workflowTaskBoardExtraFilterCount(regular), 1)
  assert.deepEqual(getWorkflowTaskBoardClassificationOptions('todo').map(({ label }) => label), ['全部分类', '常规待办'])
  assert.equal(buildWorkflowTaskBoardRequest(regular).lane_key, 'actionable')

  const approval = readWorkflowTaskBoardFiltersFromSearch('mode=approval&q=包装&role=warehouse&sort=newest&page=2')
  const blocked = selectWorkflowTaskBoardShortcut(approval, 'blocked')
  const request = buildWorkflowTaskBoardRequest(blocked)
  assert.deepEqual(request, {
    approval_only: true,
    status: 'blocked',
    lane_key: 'all',
    keyword: '包装',
    owner_role_key: 'warehouse',
    sort: 'newest',
    limit: 20,
    offset: 0,
  })
  assert.equal(buildWorkflowTaskBoardRequest(selectWorkflowTaskBoardShortcut(blocked, 'all')).status, undefined)
  assert.equal(getWorkflowTaskBoardShortcut(readWorkflowTaskBoardFiltersFromSearch(writeWorkflowTaskBoardFiltersToSearch('', blocked))), 'blocked')
  assert.deepEqual(getWorkflowTaskBoardQuickCountRequest(blocked, request), {
    approval_only: true,
    lane_key: 'all',
    keyword: '包装',
    owner_role_key: 'warehouse',
    sort: 'smart',
    limit: 1,
    offset: 0,
  })
  assert.deepEqual(getWorkflowTaskBoardQuickCounts(blocked, { total: 28 }, { total: 51 }), { all: 51, blocked: 28 })
})

test('任务查询按真实状态恢复进行中和历史，并保留适用的独立条件', () => {
  const all = readWorkflowTaskBoardFiltersFromSearch('view=documents&q=样品&source=sales_order&sort=time_desc&page=2')
  const ongoing = selectWorkflowTaskBoardShortcut(all, 'open')
  const search = writeWorkflowTaskBoardFiltersToSearch('view=documents', ongoing)
  assert.equal(search.get('view'), 'documents')
  assert.equal(search.get('range'), 'open')
  const restored = readWorkflowTaskBoardFiltersFromSearch(search)
  assert.equal(getWorkflowTaskBoardShortcut(restored), 'open')
  const request = buildWorkflowTaskBoardRequest(restored)
  assert.deepEqual(request, {
    lane_key: 'all',
    status: 'open',
    keyword: '样品',
    source_type: 'sales_order',
    source_section: 'sales',
    sort: 'time_desc',
    limit: 20,
    offset: 0,
  })
  assert.equal(getWorkflowTaskBoardQuickCountRequest(restored, request).status, undefined)
  const full = { total: 85, counts: { actionable: 32, exception: 13, due: 24, finished: 16 } }
  assert.deepEqual(getWorkflowTaskBoardQuickCounts(restored, { total: 69 }, full), { all: 85, open: 69, finished: 16 })
  const ready = readWorkflowTaskBoardFiltersFromSearch('status=ready')
  const due = readWorkflowTaskBoardFiltersFromSearch('due=overdue')
  assert.equal(getWorkflowTaskBoardQuickCounts(ready, full).finished, null)
  assert.equal(getWorkflowTaskBoardQuickCounts(due, full).finished, null)
  const history = readWorkflowTaskBoardFiltersFromSearch('lane=finished&period=custom&date_from=2026-10-01&date_to=2026-10-22&status=withdrawn')
  assert.equal(getWorkflowTaskBoardShortcut(history), 'finished')
  assert.equal(buildWorkflowTaskBoardRequest(history).status, 'withdrawn')
  assert.equal(buildWorkflowTaskBoardRequest(history).date_from, '2026-10-01')
  assert.equal(buildWorkflowTaskBoardRequest(selectWorkflowTaskBoardShortcut(history, 'all')).status, undefined)
})

test('risk rows display every recorded reason independently of the work queue status', () => {
  assert.deepEqual(getWorkflowTaskBoardRiskTags({
    priority: 3, critical_path: true, urge_count: 2, escalated_at: now,
  }).map(({ label }) => label), ['高优先级', '关键路径', '已催办', '已升级'])
  assert.deepEqual(getWorkflowTaskBoardRiskTags({ critical_path: false, payload: { critical_path: true } }).map(({ label }) => label), ['关键路径'])
  assert.deepEqual(getWorkflowTaskBoardRiskTags({ priority: 2, last_urged_at: now, payload: { is_critical_path: true } }), [])
})

test('workflowTaskBoard: 待我处理保留网址范围，清除结束状态并使用专属查询', () => {
  const filters = readWorkflowTaskBoardFiltersFromSearch('mode=todo&lane=finished&status=done&q=包装')
  assert.equal(filters.mode, 'todo')
  assert.equal(filters.lane, 'all')
  assert.equal(filters.status, 'all')
  assert.deepEqual(buildWorkflowTaskBoardRequest(filters), { todo_only: true, keyword: '包装', lane_key: 'all', sort: 'smart', limit: 20, offset: 0 })
  assert.deepEqual(readWorkflowTaskBoardFiltersFromSearch(writeWorkflowTaskBoardFiltersToSearch('', filters)), filters)
  assert.equal(buildWorkflowTaskBoardRequest({ mode: 'approval' }).todo_only, undefined)
  assert.equal(buildWorkflowTaskBoardRequest({ mode: 'todo' }).approval_only, undefined)
  assert.deepEqual(getWorkflowTaskBoardStatusOptions('all', 'todo').map((item) => item.value), ['all', 'ready', 'blocked'])
  const response = {
    snapshot_at: now,
total: 6,
    counts: { actionable: 3, exception: 2, due: 1, finished: 0 },
    lanes: [{ key: 'all', total: 6, limit: 20, offset: 0, tasks: [] }],
    source_types: [],
owner_role_keys: [],
  }
  const model = buildWorkflowTaskBoardModel(response, { mode: 'todo' })
  assert.deepEqual(model.visibleLanes.map((lane) => lane.key), ['all'])
  response.total += 1
  response.counts.finished = 1
  response.lanes[0].total += 1
  assert.throws(() => buildWorkflowTaskBoardModel(response, { mode: 'todo' }), /暂时无法显示/)
})

test('workflowTaskBoard: 分类只提供可以匹配的状态和日期条件', () => {
  assert.deepEqual(
    getWorkflowTaskBoardStatusOptions('finished').map((option) => option.value),
    ['all', 'rejected', 'withdrawn', 'done']
  )
  assert.deepEqual(
    getWorkflowTaskBoardDueOptions('due').map((option) => option.value),
    ['all', 'overdue', 'dueSoon']
  )
  for (const [lane, status, due] of [
    ['finished', 'blocked', 'overdue'],
    ['actionable', 'done', 'dueSoon'],
    ['due', 'rejected', 'noDue'],
    ['exception', 'done', 'all'],
  ]) {
    const filters = readWorkflowTaskBoardFiltersFromSearch(
      `lane=${lane}&status=${status}&due=${due}&q=兔子&role=engineering&pageSize=20`
    )
    const request = buildWorkflowTaskBoardRequest(filters)
    assert.equal(request.status, undefined)
    assert.equal(request.due, undefined)
    assert.equal(request.keyword, '兔子')
    assert.equal(request.owner_role_key, 'engineering')
    assert.equal(request.lane_key, lane)
    assert.equal(request.limit, 20)
    const restored = readWorkflowTaskBoardFiltersFromSearch(
      writeWorkflowTaskBoardFiltersToSearch('', filters)
    )
    assert.deepEqual(restored, filters)
  }
  assert.equal(
    buildWorkflowTaskBoardRequest({ lane: 'finished', status: 'done' }).status,
    'done'
  )
  assert.equal(
    buildWorkflowTaskBoardRequest({ lane: 'exception', due: 'overdue' }).due,
    'overdue'
  )
  for (const due of ['overdue', 'dueSoon']) {
    assert.equal(
      buildWorkflowTaskBoardRequest({ lane: 'exception', due }).due,
      due,
      '截止时间只使用独立到期条件，切换到阻塞分类后仍保留'
    )
  }
})

test('截止日期范围随网址恢复，日历、快捷条件和已结束任务各自使用自己的时间', () => {
  const dates = { dueDateFrom: '2026-11-18', dueDateTo: '2026-11-19' }
  const url = writeWorkflowTaskBoardFiltersToSearch('q=包装', { ...dates, keyword: '包装', page: 2 })
  const filters = readWorkflowTaskBoardFiltersFromSearch(url)
  const request = buildWorkflowTaskBoardRequest(filters)
  assert.equal(request.due_date_from, dates.dueDateFrom)
  assert.equal(request.due_date_to, dates.dueDateTo)
  assert.equal(request.offset, 20)
  assert.equal(request.date_from, undefined)
  assert.equal(workflowTaskBoardExtraFilterCount(filters), 1)
  assert.equal(workflowTaskBoardExtraFilterCount(filters, { calendar: true }), 0)
  for (const field of ['dueDateFrom', 'dueDateTo']) {
    const singleDay = readWorkflowTaskBoardFiltersFromSearch(writeWorkflowTaskBoardFiltersToSearch('', { [field]: dates.dueDateFrom }))
    const query = buildWorkflowTaskBoardRequest(singleDay)
    assert.equal(singleDay[field], dates.dueDateFrom)
    assert.equal(query.due_date_from, dates.dueDateFrom)
    assert.equal(query.due_date_to, dates.dueDateFrom)
    assert.equal(workflowTaskBoardExtraFilterCount(singleDay), 1)
  }
  for (const query of [
    buildWorkflowTaskBoardRequest(filters, { calendar: true }),
    buildWorkflowTaskBoardRequest({ ...filters, due: 'noDue' }),
    buildWorkflowTaskBoardRequest({ ...filters, lane: 'finished' }),
    buildWorkflowTaskBoardRequest({ ...filters, dueDateFrom: '2026-11-20' }),
  ]) {
    assert.equal(query.due_date_from, undefined)
    assert.equal(query.due_date_to, undefined)
  }
})

const tasks = Object.freeze([
  {
    id: 1,
    task_name: '应收对账',
    task_status_key: 'ready',
    owner_role_key: 'finance',
    source_type: 'receivables',
    source_no: 'AR-001',
    due_at: now + 3600,
    payload: {},
  },
  {
    id: 2,
    task_name: '仓库入库确认',
    task_status_key: 'blocked',
    owner_role_key: 'warehouse',
    source_type: 'inbound',
    source_no: 'IN-001',
    due_at: now - 3600,
    payload: { blocked_reason: '库位未确认' },
  },
  {
    id: 3,
    task_name: '采购审批',
    task_status_key: 'done',
    owner_role_key: 'boss',
    source_type: 'accessories-purchase',
    source_no: 'PO-001',
    payload: {},
  },
])

test('workflowTaskBoard: 状态文案和原因从任务或 payload 收口', () => {
  assert.deepEqual(getWorkflowTaskStatusMeta(tasks[0]), {
    label: '可执行',
    color: 'blue',
  })
  assert.deepEqual(
    getWorkflowTaskStatusMeta({
      task_status_key: 'unknown_task_status_key',
    }),
    {
      label: '未知状态',
      color: 'default',
    }
  )
  assert.equal(getWorkflowTaskReason(tasks[1]), '库位未确认')
  assert.equal(getWorkflowTaskReasonLabel(tasks[1]), '阻塞原因')
  assert.equal(
    getWorkflowTaskReason({
      task_status_key: 'rejected',
      payload: {
        blocked_reason: '旧阻塞原因',
        rejected_reason: '资料不完整',
      },
    }),
    '资料不完整'
  )
  assert.equal(
    getWorkflowTaskReasonLabel({
      task_status_key: 'rejected',
      payload: { rejected_reason: '资料不完整' },
    }),
    '退回原因'
  )
  assert.deepEqual(
    getWorkflowTaskStatusMeta({ task_status_key: 'withdrawn' }),
    { label: '已撤回', color: 'default' }
  )
  assert.equal(
    getWorkflowTaskReasonLabel({ task_status_key: 'withdrawn' }),
    '撤回原因'
  )
})

test('workflowTaskBoard: 主状态与时间风险独立展示且各最多一个', () => {
  const nowMs = 1_800_000_000_000
  const dueAt = (offsetMs) => Math.floor((nowMs + offsetMs) / 1000)

  assert.deepEqual(
    getWorkflowTaskStatusRiskTags(
      {
        task_status_key: 'blocked',
        due_at: dueAt(-60_000),
      },
      nowMs
    ),
    [
      { key: 'status', label: '阻塞', color: 'orange' },
      { key: 'overdue', label: '逾期', color: 'red' },
    ]
  )
  assert.deepEqual(
    getWorkflowTaskStatusRiskTags(
      {
        task_status_key: 'ready',
        due_at: dueAt(60 * 60 * 1000),
      },
      nowMs
    ),
    [
      { key: 'status', label: '可执行', color: 'blue' },
      { key: 'due_soon', label: '即将到期', color: 'orange' },
    ]
  )
  assert.deepEqual(
    getWorkflowTaskStatusRiskTags(
      {
        task_status_key: 'blocked',
        due_at: dueAt(2 * 24 * 60 * 60 * 1000),
      },
      nowMs
    ),
    [{ key: 'status', label: '阻塞', color: 'orange' }]
  )
  assert.deepEqual(
    getWorkflowTaskStatusRiskTags(
      {
        task_status_key: 'done',
        due_at: dueAt(-60_000),
      },
      nowMs
    ),
    [{ key: 'status', label: '已完成', color: 'green' }]
  )
})

test('FL_workflow_business_status__retains_business_status_snapshot workflowTaskBoard: 业务状态使用统一字典且不透出内部 key', () => {
  assert.equal(
    getWorkflowTaskBusinessStatusLabel({
      business_status_key: 'shipping_released',
    }),
    '已放行待出库'
  )
  assert.equal(
    getWorkflowTaskBusinessStatusLabel({
      business_status_key: 'unknown_business_status_key',
    }),
    '未知业务状态'
  )
  assert.equal(
    getWorkflowTaskBusinessStatusLabel({
      business_status_key: 'shipping_released',
      payload: { business_status_label: '客户确认中' },
    }),
    '客户确认中'
  )
  assert.equal(getWorkflowTaskBusinessStatusLabel({}), '业务状态未记录')
})

test('workflowTaskBoard: 负责岗位展示不透出 owner_role_key', () => {
  const warehouseTask = {
    id: 20,
    task_status_key: 'ready',
    owner_role_key: 'warehouse',
    task_group: 'warehouse_inbound',
    source_type: 'inbound',
  }
  assert.equal(getWorkflowTaskOwnerRoleLabel(warehouseTask), '仓库')
  assert.equal(
    getWorkflowTaskOwnerRoleLabel({
      ...warehouseTask,
      owner_role_key: 'engineering',
    }),
    '工程'
  )
  assert.equal(
    getWorkflowTaskOwnerRoleLabel({
      ...warehouseTask,
      owner_role_key: 'unknown_role_key',
    }),
    '负责岗位'
  )
})

test('workflowTaskBoard: 岗位筛选包含工程岗位', () => {
  assert.deepEqual(
    TASK_BOARD_ROLE_OPTIONS.find((item) => item.value === 'engineering'),
    { value: 'engineering', label: '工程' }
  )
})

test('workflowTaskBoard: 负责岗位筛选只展示服务端当前可见范围', () => {
  assert.deepEqual(buildWorkflowTaskBoardRoleOptions(['warehouse']), [
    { value: 'warehouse', label: '仓库' },
  ])
  assert.deepEqual(
    buildWorkflowTaskBoardRoleOptions(['warehouse', 'sales', 'unknown']),
    [
      { value: 'all', label: '全部可见岗位' },
      { value: 'sales', label: '业务' },
      { value: 'warehouse', label: '仓库' },
    ]
  )
  assert.deepEqual(buildWorkflowTaskBoardRoleOptions([]), [])
})

test('workflowTaskBoard: 任务编号缺失时不拼内部 ID', () => {
  assert.equal(
    getWorkflowTaskCodeLabel({ id: 88, task_code: 'TASK-BIZ-001' }),
    'TASK-BIZ-001'
  )
  assert.equal(getWorkflowTaskCodeLabel({ id: 88 }), '任务已关联')
})

test('workflowTaskBoard: 全部列表使用服务端的全量计数与任务行', () => {
  const response = { snapshot_at: now, total: 12, counts: { actionable: 6, exception: 2, due: 3, finished: 1 }, lanes: [{ key: 'all', total: 12, limit: 20, offset: 0, tasks: Array.from({ length: 12 }, (_, index) => ({ id: index + 1, version: 1, task_status_key: index === 11 ? 'done' : 'ready' })) }], source_types: ['inbound', 'project-orders'], owner_role_keys: ['warehouse', 'finance'] }
  const model = buildWorkflowTaskBoardModel(response)
  assert.deepEqual(model.counts, response.counts)
  assert.equal(model.visibleLanes[0].count, 12)
  assert.equal(model.visibleLanes[0].tasks.length, 12)
})

test('workflowTaskBoard: 从 URL 读取任务管理筛选并过滤非法值', () => {
  const filters = readWorkflowTaskBoardFiltersFromSearch(
    '?q=%E5%BA%93%E4%BD%8D&status=blocked&role=warehouse&due=overdue&source=inbound&unknown=1'
  )
  assert.deepEqual(filters, {
    keyword: '库位',
    status: 'blocked',
    role: 'warehouse',
    due: 'overdue',
    sourceType: 'purchase_receipt',
    sourceSection: 'purchase',
    lane: 'all',
    sort: 'smart',
    mode: 'all',
    page: 1,
    pageSize: 20,
  })

  assert.deepEqual(
    readWorkflowTaskBoardFiltersFromSearch(
      '?status=bad&role=bad&due=bad&source='
    ),
    {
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
      pageSize: 20,
    }
  )
  assert.equal(
    readWorkflowTaskBoardFiltersFromSearch('?role=engineering').role,
    'engineering'
  )
  assert.equal(
    readWorkflowTaskBoardFiltersFromSearch('?status=pending').status,
    'all'
  )
})

test('workflowTaskBoard: 写入 URL 时保留上下文并规范 lane/page', () => {
  const params = writeWorkflowTaskBoardFiltersToSearch('keep=1&page=9', {
    keyword: ' 入库 ',
    status: 'blocked',
    role: 'warehouse',
    due: 'all',
    sourceType: 'inbound',
    lane: 'exception',
    sort: 'newest',
    page: 2,
  })

  assert.equal(
    params.toString(),
    'keep=1&q=%E5%85%A5%E5%BA%93&status=blocked&role=warehouse&source=purchase_receipt&source_section=purchase&lane=exception&sort=newest&page=2'
  )

  const cleared = writeWorkflowTaskBoardFiltersToSearch(params, {
    keyword: '',
    status: 'all',
    role: 'all',
    due: 'all',
    sourceType: 'all',
    lane: 'all',
    page: 1,
  })
  assert.equal(cleared.toString(), 'keep=1')
})

test('workflowTaskBoard: 页容量在 URL、请求与末页计算中保持一致', () => {
  const filters = readWorkflowTaskBoardFiltersFromSearch(
    'q=兔子&lane=actionable&page=3&pageSize=20&keep=1'
  )
  const request = buildWorkflowTaskBoardRequest(filters)
  assert.equal(request.limit, 20)
  assert.equal(request.offset, 40)
  assert.equal(request.keyword, '兔子')
  const restored = readWorkflowTaskBoardFiltersFromSearch(
    writeWorkflowTaskBoardFiltersToSearch('keep=1', filters)
  )
  assert.deepEqual(restored, filters)

  const response = {
    snapshot_at: now,
    total: 25,
    counts: { actionable: 25, exception: 0, due: 0, finished: 0 },
    lanes: [{ key: 'actionable', total: 25, limit: 20, offset: 40, tasks: [] }],
    source_types: [],
    owner_role_keys: [],
  }
  const model = buildWorkflowTaskBoardModel(response, filters)
  assert.equal(model.pageCount, 2)
  assert.equal(model.page, 2)
  assert.equal(model.visibleLanes[0].limit, 20)
  assert.equal(
    buildWorkflowTaskBoardRequest({ ...filters, lane: 'all' }).limit,
    20
  )
  assert.equal(
    getWorkflowTaskBoardSummaryRequestKey(request),
    getWorkflowTaskBoardSummaryRequestKey(
      buildWorkflowTaskBoardRequest({ ...filters, pageSize: 50 })
    )
  )
})

test('workflowTaskBoard: 非法页容量回到默认值，合法容量最多一百项', () => {
  for (const value of ['0', '-1', '1.5', '8', '10', '200', 'Infinity', 'bad']) {
    const filters = readWorkflowTaskBoardFiltersFromSearch(
      `lane=due&pageSize=${value}`
    )
    assert.equal(filters.pageSize, 20)
    assert.equal(buildWorkflowTaskBoardRequest(filters).limit, 20)
    assert.equal(
      writeWorkflowTaskBoardFiltersToSearch('', filters).has('pageSize'),
      false
    )
  }
  for (const pageSize of [20, 50, 100]) {
    const filters = readWorkflowTaskBoardFiltersFromSearch(
      `lane=due&page=2&pageSize=${pageSize}`
    )
    assert.equal(buildWorkflowTaskBoardRequest(filters).offset, pageSize)
    assert.equal(buildWorkflowTaskBoardRequest(filters).limit, pageSize)
  }
  assert.equal(hasActiveWorkflowTaskBoardFilters({ pageSize: 50 }), false)
})

test('workflowTaskBoard: 聚焦请求保留筛选并按每页二十条计算 offset', () => {
  assert.deepEqual(
    buildWorkflowTaskBoardRequest({
      keyword: ' 包装 ',
      status: 'ready',
      role: 'warehouse',
      due: 'dueSoon',
      sourceType: 'inbound',
      lane: 'due',
      sort: 'due_soon',
      page: 3,
    }),
    {
      keyword: '包装',
      status: 'ready',
      owner_role_key: 'warehouse',
      due: 'dueSoon',
      source_type: 'purchase_receipt',
      source_section: 'purchase',
      lane_key: 'due',
      sort: 'due_soon',
      limit: WORK_CENTER_DEFAULT_PAGE_SIZE,
      offset: 40,
    }
  )
  assert.deepEqual(buildWorkflowTaskBoardRequest({}), { lane_key: 'all', sort: 'smart', limit: 20, offset: 0 })
})

test('workflowTaskBoard: 全部与分类列表均支持排序并复用顶部摘要', () => {
  assert.deepEqual(TASK_BOARD_SORT_OPTIONS, [
    { value: 'smart', label: '智能优先' },
    { value: 'due_soon', label: '最早到期' },
    { value: 'newest', label: '最近创建' },
    { value: 'time_asc', label: '任务时间从早到晚' },
    { value: 'time_desc', label: '任务时间从晚到早' },
  ])
  assert.equal(
    readWorkflowTaskBoardFiltersFromSearch('?sort=newest').sort,
    'newest'
  )
  const dueRequest = buildWorkflowTaskBoardRequest({
    lane: 'due',
    sort: 'due_soon',
  })
  const newestRequest = buildWorkflowTaskBoardRequest({
    lane: 'due',
    sort: 'newest',
  })
  assert.equal(dueRequest.sort, 'due_soon')
  assert.equal(newestRequest.sort, 'newest')
  for (const sort of ['time_asc', 'time_desc']) {
    const fromURL = readWorkflowTaskBoardFiltersFromSearch(`?sort=${sort}&page=2`)
    assert.equal(buildWorkflowTaskBoardRequest(fromURL).sort, sort)
    assert.equal(buildWorkflowTaskBoardRequest(fromURL, { calendar: true }).sort, undefined)
  }
  assert.equal(
    getWorkflowTaskBoardSummaryRequestKey(dueRequest),
    getWorkflowTaskBoardSummaryRequestKey(newestRequest)
  )
})

test('workflowTaskBoard: 待我审批使用服务端审批筛选而非分页后本地过滤', () => {
  assert.deepEqual(buildWorkflowTaskBoardRequest({ mode: 'approval' }), {
    approval_only: true,
    lane_key: 'all',
    sort: 'smart',
    limit: WORK_CENTER_DEFAULT_PAGE_SIZE,
    offset: 0,
  })
  assert.equal(
    writeWorkflowTaskBoardFiltersToSearch('', { mode: 'approval' }).toString(),
    'mode=approval'
  )
})

test('workflowTaskBoard: lane/page 切换不会把上一请求响应交给新筛选建模', () => {
  const overviewRequest = buildWorkflowTaskBoardRequest({})
  const overviewResponse = {
    snapshot_at: now,
    total: 0,
    counts: { actionable: 0, exception: 0, due: 0, finished: 0 },
    lanes: ['actionable', 'exception', 'due', 'finished'].map((key) => ({
      key,
      total: 0,
      limit: 5,
      offset: 0,
      tasks: [],
    })),
    source_types: [],
    owner_role_keys: [],
  }
  const responseState = {
    requestKey: getWorkflowTaskBoardRequestKey(overviewRequest),
    response: overviewResponse,
  }

  assert.equal(
    resolveWorkflowTaskBoardResponseState(responseState, overviewRequest),
    overviewResponse
  )
  assert.equal(
    resolveWorkflowTaskBoardResponseState(
      responseState,
      buildWorkflowTaskBoardRequest({ lane: 'actionable', page: 1 })
    ),
    null
  )
  assert.equal(
    resolveWorkflowTaskBoardResponseState(
      responseState,
      buildWorkflowTaskBoardRequest({ lane: 'actionable', page: 2 })
    ),
    null
  )
})

test('workflowTaskBoard: 分类与翻页共享同一顶部摘要范围', () => {
  const overviewRequest = buildWorkflowTaskBoardRequest({
    keyword: '出货',
    role: 'warehouse',
  })
  const firstPageRequest = buildWorkflowTaskBoardRequest({
    keyword: '出货',
    role: 'warehouse',
    lane: 'actionable',
    page: 1,
  })
  const secondPageRequest = buildWorkflowTaskBoardRequest({
    keyword: '出货',
    role: 'warehouse',
    lane: 'actionable',
    page: 2,
  })

  assert.equal(
    getWorkflowTaskBoardSummaryRequestKey(overviewRequest),
    getWorkflowTaskBoardSummaryRequestKey(firstPageRequest)
  )
  assert.equal(
    getWorkflowTaskBoardSummaryRequestKey(firstPageRequest),
    getWorkflowTaskBoardSummaryRequestKey(secondPageRequest)
  )
  assert.notEqual(
    getWorkflowTaskBoardSummaryRequestKey(firstPageRequest),
    getWorkflowTaskBoardSummaryRequestKey(
      buildWorkflowTaskBoardRequest({
        keyword: '采购',
        role: 'warehouse',
        lane: 'actionable',
        page: 1,
      })
    )
  )
})

test('workflowTaskBoard: 聚焦页保留服务端总数并把越界展示页收敛到末页', () => {
  const response = {
    snapshot_at: now,
    total: 38,
    counts: { actionable: 1, exception: 1, due: 35, finished: 1 },
    lanes: [
      {
        key: 'due',
        total: 35,
        limit: 20,
        offset: 40,
        tasks: [],
      },
    ],
    source_types: ['inbound'],
    owner_role_keys: ['warehouse'],
  }
  const model = buildWorkflowTaskBoardModel(response, {
    lane: 'due',
    page: 3,
  })

  assert.equal(model.visibleLanes.length, 1)
  assert.equal(model.visibleLanes[0].count, 35)
  assert.equal(model.requestedPage, 3)
  assert.equal(model.pageCount, 2)
  assert.equal(model.page, 2)
})

test('workflowTaskBoard: 可判断任务管理是否存在活跃筛选', () => {
  assert.equal(hasActiveWorkflowTaskBoardFilters({}), false)
  assert.equal(
    hasActiveWorkflowTaskBoardFilters({
      keyword: '',
      status: 'all',
      role: 'all',
      due: 'all',
      sourceType: 'all',
    }),
    false
  )
  assert.equal(hasActiveWorkflowTaskBoardFilters({ keyword: '入库' }), true)
  assert.equal(hasActiveWorkflowTaskBoardFilters({ role: 'warehouse' }), true)
  assert.equal(hasActiveWorkflowTaskBoardFilters({ role: 'bad' }), false)
})

test('workflowTaskBoard: 退回与审批权限使用公共合同', () => {
  assert.equal(
    getWorkflowTaskActionPermission('reject', { task_group: 'finished_goods_inbound' }),
    'workflow.task.reject'
  )
  const approvalTask = { task_group: 'order_approval', required_capability_key: 'workflow.task.approve' }
  assert.equal(getWorkflowTaskActionPermission('complete', approvalTask), 'workflow.task.approve')
  assert.equal(getWorkflowTaskActionPermission('urge', approvalTask), 'workflow.task.update')
})

test('workflowTaskBoard: 所有服务端 approval capability 都使用审批权限', () => {
  const financeApproval = {
    task_status_key: 'ready',
    owner_role_key: 'finance',
    task_group: 'shipment_finance_release',
    source_type: 'shipment',
    required_capability_key: 'workflow.task.approve',
  }
  assert.equal(
    getWorkflowTaskActionPermission('complete', financeApproval),
    'workflow.task.approve'
  )
})

test('侧栏合组后委外与出货任务仍保留服务端来源分类', () => {
  for (const sourceSection of ['outsourcing', 'shipment', 'purchase', 'warehouse']) {
    assert.equal(buildWorkflowTaskBoardRequest({ sourceSection }).source_section, sourceSection)
  }
})
