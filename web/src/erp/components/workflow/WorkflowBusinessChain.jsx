import React from 'react'
import { Button, Tag } from 'antd'
import {
  AimOutlined,
  BranchesOutlined,
} from '@ant-design/icons'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect.jsx'
import { getWorkflowTask } from '../../api/workflowApi.mjs'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import {
  buildWorkflowTaskProgress,
  supportsWorkflowBusinessChain,
} from '../../utils/workflowBusinessChain.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'
import { formatWorkflowTaskTime } from '../../utils/workflowTaskTiming.mjs'
import WorkflowProgressMarker from './WorkflowProgressMarker.jsx'
import WorkflowTaskScopeHelp from './WorkflowTaskScopeHelp.jsx'
import useWorkflowProgressScope from './useWorkflowProgressScope.js'
import './workflowBusinessChain.css'

const OPEN = new Set([WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED])
const scrollerFor = (node) =>
  node?.closest('.ant-drawer-body, .mobile-role-tasks-page__detail-main')

function ProgressHeader({ locate, summary }) {
  return (
    <div
      className="workflow-business-chain__heading workflow-task-section-heading"
      data-tone="progress"
    >
      <div className="workflow-task-progress__title">
        <h3 className="workflow-task-detail-flow__label">
          <BranchesOutlined
            className="workflow-task-section-heading__icon"
            aria-hidden="true"
          />
          任务进度
        </h3>
        <WorkflowTaskScopeHelp kind="progress" />
      </div>
      {summary ? <span className="workflow-task-section-summary__status">{summary}</span> : null}
      {locate ? (
        <Button
          type="text"
          size="small"
          data-locate-task=""
          aria-label="定位本任务"
          icon={<AimOutlined aria-hidden="true" />}
          onClick={locate}
        >
          定位本任务
        </Button>
      ) : null}
    </div>
  )
}

function ScopeStatus({ scope, label }) {
  if (scope.error) {
    return (
      <div className="workflow-task-progress-tree__notice" role="alert">
        {scope.truncated
          ? `后续${label}读取失败，已加载的任务保留。`
          : `${label}暂时读取失败。`}
        <Button type="link" size="small" onClick={scope.next}>
          重试{label}
        </Button>
      </div>
    )
  }
  if (scope.busy) {
    return (
      <p className="workflow-task-progress-tree__notice" role="status">
        正在读取{label}…
      </p>
    )
  }
  if (scope.truncated) {
    return (
      <Button size="small" onClick={scope.next}>
        继续加载{label}
      </Button>
    )
  }
  return null
}

function TaskRow({ item, anchor, onOpen, opening }) {
  const ended = !OPEN.has(item.task_status_key)
  const scope = item.current ? '本任务' : item.related ? '关联任务' : '同单任务'
  const taskInfo = item.current ? anchor : item
  const due = formatWorkflowTaskTime(taskInfo.due_at, { exact: true })
  const reason =
    item.task_status_key === WorkflowTaskStatus.BLOCKED &&
    taskInfo.blocked_reason
  return (
    <li
      data-task-row={item.id}
      className="workflow-task-progress-tree__task"
      aria-current={item.current ? 'step' : undefined}
    >
      <div className="workflow-task-progress-tree__task-heading" tabIndex={-1} data-progress-current={item.id}>
        <span className="workflow-task-progress-tree__name">
          {item.name}
          {item.current ? <Tag>本任务</Tag> : null}
        </span>
        <span className="workflow-task-progress-tree__owner">
          {[
            item.roleLabel,
            item.personLabel || (item.assignee_id ? '已分配' : '未指定办理人'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span
          className="workflow-task-progress-tree__status"
          data-status={item.task_status_key}
        >
          <WorkflowProgressMarker status={item.task_status_key} />
          {item.statusLabel}
        </span>
      </div>
      <div className="workflow-task-progress-tree__detail">
        <dl>
          <div>
            <dt>任务范围</dt>
            <dd>
              {scope}
              {item.related && item.inOrder ? ' · 同属所选单据' : ''}
            </dd>
          </div>
          {item.stageLabel ? (
            <div>
              <dt>环节</dt>
              <dd>{item.stageLabel}</dd>
            </div>
            ) : null}
          {item.source_no ? (
            <div>
              <dt>来源单据</dt>
              <dd>{item.source_no}</dd>
            </div>
            ) : null}
          {item.batch_no ? (
            <div>
              <dt>批次</dt>
              <dd>{item.batch_no}</dd>
            </div>
            ) : null}
          {item.operationLabel ? (
            <div>
              <dt>工序</dt>
              <dd>{item.operationLabel}</dd>
            </div>
            ) : null}
          {item.exception_no ? (
            <div>
              <dt>异常单</dt>
              <dd>{item.exception_no}</dd>
            </div>
            ) : null}
          {due ? (
            <div>
              <dt>处理截止</dt>
              <dd>{due}</dd>
            </div>
            ) : null}
          {reason ? (
            <div>
              <dt>阻塞原因</dt>
              <dd>{reason}</dd>
            </div>
            ) : null}
          {ended && item.completed_at ? (
            <div>
              <dt>结束时间</dt>
              <dd>{formatWorkflowTaskEventTime(item.completed_at)}</dd>
            </div>
            ) : null}
        </dl>
        {onOpen && !item.current ? (
          <Button
            size="small"
            className="workflow-task-progress-tree__open-task"
            data-progress-task-id={item.id}
            disabled={opening}
            onClick={(event) => onOpen(item.id, event.currentTarget)}
          >
            打开任务
          </Button>
          ) : null}
      </div>
    </li>
  )
}

function Stage({ group, partial, taskRow }) {
  const pending = group.tasks.filter(
    (item) => !item.current && OPEN.has(item.task_status_key)
  )
  const current = group.tasks.find((item) => item.current)
  const history = group.tasks
    .filter((item) => !item.current && !OPEN.has(item.task_status_key))
    .sort(
      (a, b) => (b.completed_at || 0) - (a.completed_at || 0) || b.id - a.id
    )
  const blocked = group.tasks.filter(
    (item) => item.task_status_key === WorkflowTaskStatus.BLOCKED
  ).length
  const counts = [
    pending.length &&
      `${pending.length} 项${pending.every((item) => item.related) ? '关联待办' : '待办'}`,
    history.length && `${history.length} 项已处理`,
  ].filter(Boolean)
  const label =
    [...counts, blocked && `${blocked} 项受阻`].filter(Boolean).join(' · ') ||
    (current ? '本任务' : partial ? '明细待核对' : '暂无可见任务')
  return (
    <section
      className="workflow-task-progress-tree__group"
      data-group-key={group.key}
      data-current={group.current || undefined}
    >
      <header className="workflow-task-progress-tree__group-heading">
        <WorkflowProgressMarker
          tone={blocked ? 'blocked' : group.open ? 'active' : 'neutral'}
        >
          {group.number || <BranchesOutlined />}
        </WorkflowProgressMarker>
        <span className="workflow-task-progress-tree__name">
          <strong>
            {group.label}
            {group.exception ? ' · 异常分支' : ''}
          </strong>
          {group.current ? (
            <Tag>本任务所在组</Tag>
          ) : null}
        </span>
        <span className="workflow-task-progress-tree__counts">{label}</span>
      </header>
      <div className="workflow-task-progress-tree__group-body">
        {group.tasks.length ? (
          <div
            className="workflow-task-progress-tree__columns"
            aria-hidden="true"
          >
            <span>任务</span>
            <span>负责岗位 · 办理人</span>
            <span>状态</span>
          </div>
          ) : null}
        {current || pending.length ? (
          <ul className="workflow-task-progress-tree__rows">
            {current ? taskRow(current) : null}
            {pending.map(taskRow)}
          </ul>
          ) : null}
        {history.length ? (
          <section>
            <h4 className="workflow-task-progress-tree__section-title">
              已处理任务 {history.length} 项
            </h4>
            <ul className="workflow-task-progress-tree__rows">
              {history.map(taskRow)}
            </ul>
          </section>
          ) : null}
        {!group.tasks.length ? (
          <p className="workflow-business-chain__hint">
            {partial
                ? '已加载的任务中暂无本环节明细。'
                : '当前账号暂无本环节可见任务。'}
          </p>
          ) : null}
        {group.number && group.groups.length ? (
          <section>
            <h4 className="workflow-task-progress-tree__section-title">
              本阶段环节与岗位
            </h4>
            <ul className="workflow-task-progress-tree__rules">
              {group.groups.map((stage) => (
                <li
                  className="workflow-task-progress-tree__rule"
                  key={stage.key}
                >
                  <strong>{stage.label}</strong> ·{' '}
                  {stage.role || '以任务责任岗位为准'}
                </li>
                ))}
            </ul>
          </section>
          ) : null}
      </div>
    </section>
  )
}

function Progress({
  task,
  identity,
  onOpenTask,
  returnTo,
  onProgressRestored,
  showGuidance,
}) {
  const readSequence = React.useRef(0)
  const [sourceChoice, setSourceChoice] = React.useState(
    returnTo?.sourceKey || ''
  )
  const [restorePosition, setRestorePosition] = React.useState(returnTo)
  const initialSource =
    Boolean(restorePosition) &&
    (!returnTo?.sourceKey || returnTo.sourceKey === sourceChoice)
  const related = useWorkflowProgressScope({
    identity,
    readSequence,
    taskID: task.id,
    view: 'task',
    restoreOffset: restorePosition?.taskOffset,
  })
  const order = useWorkflowProgressScope({
    identity,
    readSequence,
    taskID: task.id,
    view: 'order',
    sourceKey: sourceChoice,
    restoreOffset: initialSource ? returnTo?.orderOffset : 0,
  })
  const selectedSource = order.sources.find(
    (source) => source.key === (order.sourceKey || sourceChoice)
  )
  const model = React.useMemo(
    () =>
      buildWorkflowTaskProgress({
        taskItems: related.items || [],
        orderItems: order.items || [],
        anchor: task,
        source: selectedSource,
      }),
    [related.items, order.items, task, selectedSource]
  )
  const root = React.useRef(null)
  const navigation = React.useRef(null)
  const [opening, setOpening] = React.useState(false)
  const [openError, setOpenError] = React.useState(false)
  const restored = React.useRef(null)
  const returnKey = returnTo ? JSON.stringify(returnTo) : null
  React.useEffect(() => {
    const controller = new AbortController()
    navigation.current = controller
    setOpening(false)
    setOpenError(false)
    return () => controller.abort()
  }, [sourceChoice])
  React.useLayoutEffect(() => {
    if (
      !returnTo ||
      !initialSource ||
      restored.current === returnKey ||
      related.busy ||
      order.busy
    ) {
      return undefined
    }
    if (
      (!related.error &&
        related.truncated &&
        related.offset < returnTo.taskOffset) ||
      (!order.error && order.truncated && order.offset < returnTo.orderOffset)
    ) {
      return undefined
    }
    const element = root.current
    const scroller = scrollerFor(element)
    const top = returnTo.scrollTop || 0
    let frame
    let limit
    let observer
    let lastHeight
    let allowClamp = false
    let stopped = false
    const stop = () => {
      stopped = true
      cancelAnimationFrame(frame)
      clearTimeout(limit)
      observer?.disconnect()
    }
    const restore = () => {
      if (stopped) return
      const trigger =
        element?.querySelector(
          `[data-progress-task-id="${returnTo.triggerTaskID}"]`
        ) ||
        element?.querySelector(
          `[data-progress-current="${returnTo.triggerTaskID}"]`
        )
      if (!trigger && (related.error || order.error)) return
      const height = scroller?.scrollHeight || 0
      // Other sections can still be mounting. Assigning scrollTop too early
      // clamps it to the shorter content, even if the trigger already exists.
      if (scroller && !allowClamp && height - scroller.clientHeight + 1 < top) {
        return
      }
      if (height !== lastHeight) {
        lastHeight = height
        frame = requestAnimationFrame(restore)
        return
      }
      const row = trigger || element?.querySelector('[data-locate-task]')
      if (scroller) scroller.scrollTop = top
      row?.focus({ preventScroll: true })
      const rowBox = row?.getBoundingClientRect()
      const scrollBox = scroller?.getBoundingClientRect()
      if (
        rowBox &&
        (!scrollBox ||
          rowBox.bottom > scrollBox.bottom ||
          rowBox.top < scrollBox.top)
      ) {
        row.scrollIntoView?.({ block: 'nearest' })
      }
      restored.current = returnKey
      stop()
      onProgressRestored?.()
    }
    const schedule = () => {
      if (stopped) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(restore)
    }
    if (scroller && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule)
      for (const child of [scroller, ...scroller.children]) {
        observer.observe(child)
      }
    }
    // An updated document may really be shorter than the saved position.
    limit = setTimeout(() => {
      allowClamp = true
      schedule()
    }, 750)
    schedule()
    return stop
  }, [
    returnTo,
    returnKey,
    onProgressRestored,
    initialSource,
    related.busy,
    related.error,
    related.truncated,
    related.offset,
    order.busy,
    order.error,
    order.truncated,
    order.offset,
  ])
  const openTask =
    onOpenTask &&
    (async (id, trigger) => {
      const signal = navigation.current?.signal
      if (opening || !signal || signal.aborted) return
      const position = {
        sourceKey: selectedSource?.key || '',
        triggerTaskID: id,
        taskOffset: related.offset,
        orderOffset: order.offset,
        scrollTop: scrollerFor(trigger)?.scrollTop || 0,
      }
      setOpening(true)
      setOpenError(false)
      try {
        const next = await getWorkflowTask(id, { signal })
        if (!signal.aborted) onOpenTask(next, position)
      } catch {
        if (!signal.aborted) setOpenError(true)
      } finally {
        if (!signal.aborted) setOpening(false)
      }
    })
  const renderTask = (item) => (
    <TaskRow
      key={item.id}
      item={item}
      anchor={task}
      onOpen={openTask}
      opening={opening}
    />
  )
  const selectedGroup = model.groups.find((group) => group.current)
  const locate = () => {
    if (!selectedGroup) return
    requestAnimationFrame(() => {
      const trigger = root.current?.querySelector(
        `[data-progress-current="${task.id}"]`
      )
      trigger?.focus({ preventScroll: true })
      trigger?.scrollIntoView?.({ block: 'nearest' })
    })
  }
  const partial =
    related.truncated ||
    order.truncated ||
    related.busy ||
    order.busy ||
    related.error ||
    order.error ||
    !selectedSource
  const chooseSource = (value) => {
    setRestorePosition(null)
    setSourceChoice(value)
  }
  return (
    <section
      ref={root}
      className="workflow-task-info-card workflow-task-progress-tree"
      aria-label="任务进度"
    >
      <ProgressHeader locate={selectedGroup ? locate : undefined} />
      <div className="workflow-task-progress-tree__scope">
        {order.sources.length > 1 ? (
          <Select
            label="选择单据"
            aria-label="选择进度单据"
            placeholder="选择要查看的单据"
            value={selectedSource?.key}
            options={order.sources.map((source) => ({
              value: source.key,
              label: source.no || '单号未记录',
            }))}
            onChange={chooseSource}
          />
        ) : selectedSource ? (
          <span>
            {{
              sales_order: '销售订单',
              purchase_order: '采购单',
              production_order: '生产单',
            }[selectedSource.kind] || '来源单据'}{' '}
            · {selectedSource.no || '单号未记录'}
          </span>
        ) : null}
        {order.sources.length > 1 && !selectedSource ? (
          <span>选择单据后，其可见任务会加入下方清单。</span>
        ) : null}
      </div>
      {openError ? <p role="alert">任务暂时无法打开，请重试。</p> : null}
      {related.truncated || order.truncated ? (
        <p className="workflow-business-chain__hint">
          以下数量仅含已加载的任务。
        </p>
      ) : null}
      <div className="workflow-task-progress-tree__stages">
        {[...model.groups, ...model.emptyStages].sort(
          (a, b) => Number(b.current) - Number(a.current) || (a.number || 9) - (b.number || 9)
        ).map((group) => (
          <Stage
            key={group.key}
            group={group}
            partial={partial}
            taskRow={renderTask}
          />
        ))}
      </div>
      {!model.tasks.length &&
      !related.busy &&
      !order.busy &&
      !related.error &&
      !order.error &&
      !related.truncated &&
      !order.truncated ? (
        <AppEmpty
          variant="inline"
          description={
            order.sources.length > 1 && !selectedSource
              ? '暂无直接关联任务'
              : '暂无可见任务'
          }
        />
      ) : null}
      <div className="workflow-task-progress-tree__loading">
        <ScopeStatus scope={related} label="关联任务" />
        <ScopeStatus scope={order} label="单据任务" />
        {order.error && sourceChoice && !order.sources.length ? (
          <Button size="small" onClick={() => chooseSource('')}>
            重新选择单据
          </Button>
        ) : null}
      </div>
      {showGuidance && selectedSource ? (
        <p className="workflow-business-chain__hint">
          入库、检验和发货结果以对应单据为准。
        </p>
      ) : null}
    </section>
  )
}

export default function WorkflowBusinessChain({
  task,
  profile,
  onOpenTask,
  returnTo,
  onProgressRestored,
  showGuidance = true,
}) {
  const supported = supportsWorkflowBusinessChain(task)
  if (!supported) {
    return (
      <section className="workflow-task-info-card workflow-task-section-summary" aria-label="任务进度">
        <ProgressHeader summary="此类任务未提供任务进度" />
      </section>
    )
  }
  if (!hasActionPermission(profile, PermissionCode.WORKFLOW_TASK_READ)) {
    return (
      <section
        className="workflow-task-info-card workflow-task-progress-tree"
        aria-label="任务进度"
      >
        <ProgressHeader />
        <AppEmpty
          variant="inline"
          state="denied"
          description="当前账号无权查看任务进度"
        />
      </section>
    )
  }
  const identity = JSON.stringify([
    adminAccessRequestIdentity(profile),
    task.id,
    task.version,
    task.source_type,
    task.source_id,
    task.source_no,
  ])
  return (
    <Progress
      key={identity}
      identity={identity}
      task={task}
      onOpenTask={onOpenTask}
      returnTo={returnTo}
      onProgressRestored={onProgressRestored}
      showGuidance={showGuidance}
    />
  )
}
