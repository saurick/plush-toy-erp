import React from 'react'
import { Button, Tag } from 'antd'
import {
  AimOutlined,
  BranchesOutlined,
  RightOutlined,
} from '@ant-design/icons'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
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

function ScopeStatus({ scope, label, mobile }) {
  if (mobile && scope.truncated) {
    return (
      <section className="workflow-task-progress-tree__continuation" aria-label={`${label}续读`}>
        <span>{label}</span>
        <MobileListContinuation
          loaded={scope.items.length}
          hasMore
          loading={scope.busy}
          error={scope.error ? `已加载的${label}保留，请重试。` : ''}
          onMore={scope.next}
          showCount={false}
        />
      </section>
    )
  }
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
  const scope = item.related ? '关联任务' : '同单任务'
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
          {item.current ? null : (
            <div>
              <dt>任务范围</dt>
              <dd>
                {scope}
                {item.related && item.inOrder ? ' · 同属所选单据' : ''}
              </dd>
            </div>
          )}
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
            <div className="workflow-task-progress-tree__reason">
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

function StageDisclosure({ label, expanded, onToggle, children }) {
  const id = React.useId()
  return (
    <div className="workflow-task-progress-tree__subgroup">
      <button
        type="button"
        className="workflow-task-progress-tree__disclosure"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={onToggle}
      >
        <span>{label}</span>
        <RightOutlined className="workflow-task-progress-tree__chevron" aria-hidden="true" />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded ? children : null}
      </div>
    </div>
  )
}

function Stage({ group, partial, taskRow, expansion, onToggle }) {
  const bodyId = React.useId()
  const current = group.tasks.find((item) => item.current)
  const expanded = expansion?.stage ?? group.current
  const pending = group.tasks.filter(
    (item) => !item.current && OPEN.has(item.task_status_key)
  )
  const history = group.tasks
    .filter((item) => !item.current && !OPEN.has(item.task_status_key))
    .sort(
      (a, b) => (b.completed_at || 0) - (a.completed_at || 0) || b.id - a.id
    )
  const blocked = group.tasks.filter(
    (item) => item.task_status_key === WorkflowTaskStatus.BLOCKED
  ).length
  const ready = group.open - blocked
  const processed = group.tasks.length - group.open
  const otherBlocked = blocked - Number(current?.task_status_key === WorkflowTaskStatus.BLOCKED)
  const otherTasksLabel = `其他任务 ${pending.length} 项${otherBlocked ? ` · 受阻 ${otherBlocked} 项` : ''}`
  return (
    <section
      className="workflow-task-progress-tree__group"
      data-group-key={group.key}
      data-current={group.current || undefined}
      data-exception={group.exception || undefined}
    >
      <button
        type="button"
        className="workflow-task-progress-tree__group-heading"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => onToggle('stage', !expanded)}
      >
        <WorkflowProgressMarker
          tone={blocked ? 'blocked' : group.open ? 'active' : 'neutral'}
        >
          {group.number || <BranchesOutlined />}
        </WorkflowProgressMarker>
        <span className="workflow-task-progress-tree__name">
          <strong>{group.label}</strong>
          {group.exception ? <Tag>异常分支</Tag> : null}
          {group.current ? <Tag>本任务所在组</Tag> : null}
        </span>
        <span className="workflow-task-progress-tree__counts">
          {ready ? <span>待办 {ready}</span> : null}
          {blocked ? <span className="workflow-task-progress-tree__blocked">受阻 {blocked}</span> : null}
          {processed ? <span>已处理 {processed}</span> : null}
          {!group.tasks.length ? (partial ? '明细待核对' : '暂无可见任务') : null}
        </span>
        <RightOutlined className="workflow-task-progress-tree__chevron" aria-hidden="true" />
      </button>
      <div id={bodyId} className="workflow-task-progress-tree__group-body" hidden={!expanded}>
        {expanded ? (
          <>
            {current ? (
              <ul className="workflow-task-progress-tree__rows">{taskRow(current)}</ul>
            ) : null}
            {pending.length ? (
              current ? (
                <StageDisclosure label={otherTasksLabel} expanded={Boolean(expansion?.others)} onToggle={() => onToggle('others', !expansion?.others)}>
                  <ul className="workflow-task-progress-tree__rows">{pending.map(taskRow)}</ul>
                </StageDisclosure>
              ) : (
                <ul className="workflow-task-progress-tree__rows">{pending.map(taskRow)}</ul>
              )
            ) : null}
            {history.length ? (
              <StageDisclosure label={`已处理任务 ${history.length} 项`} expanded={Boolean(expansion?.history)} onToggle={() => onToggle('history', !expansion?.history)}>
                <ul className="workflow-task-progress-tree__rows">{history.map(taskRow)}</ul>
              </StageDisclosure>
            ) : null}
            {!group.tasks.length ? (
              <p className="workflow-business-chain__hint">
                {partial ? '已加载的任务中暂无本环节明细。' : '当前账号暂无本环节可见任务。'}
              </p>
            ) : null}
            {group.number && group.groups.length ? (
              <StageDisclosure label="本阶段环节与岗位" expanded={Boolean(expansion?.roles)} onToggle={() => onToggle('roles', !expansion?.roles)}>
                <ul className="workflow-task-progress-tree__rules">
                  {group.groups.map((stage) => (
                    <li className="workflow-task-progress-tree__rule" key={stage.key}>
                      <strong>{stage.label}</strong> ·{' '}
                      {stage.role || '以任务责任岗位为准'}
                    </li>
                  ))}
                </ul>
              </StageDisclosure>
            ) : null}
          </>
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
  mobile,
}) {
  const readSequence = React.useRef(0)
  const [sourceChoice, setSourceChoice] = React.useState(
    returnTo?.sourceKey || ''
  )
  const [restorePosition, setRestorePosition] = React.useState(returnTo)
  const [expansion, setExpansion] = React.useState(() => returnTo?.expansion || {})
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
    const group = model.groups.find(({ tasks }) => tasks.some((item) => item.id === returnTo.triggerTaskID))
    const target = group?.tasks.find((item) => item.id === returnTo.triggerTaskID)
    if (target) {
      // A task can move to another stage or to history while its detail is open.
      const state = expansion[group.key]
      const subsection = OPEN.has(target.task_status_key) ? (group.current ? 'others' : null) : 'history'
      if (!(state?.stage ?? group.current) || (subsection && !state?.[subsection])) {
        setExpansion({
          ...expansion,
          [group.key]: { ...state, stage: true, ...(subsection ? { [subsection]: true } : {}) },
        })
        return undefined
      }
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
    model.groups,
    expansion,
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
        expansion,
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
  const toggleStage = (key, disclosure, expanded) => {
    setExpansion((previous) => ({
      ...previous,
      [key]: { ...previous[key], [disclosure]: expanded },
    }))
  }
  const locate = () => {
    if (!selectedGroup) return
    if (expansion[selectedGroup.key]?.stage === false) toggleStage(selectedGroup.key, 'stage', true)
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
    setExpansion({})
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
      {model.tasks.length && (related.truncated || order.truncated || related.error || order.error) ? (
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
            expansion={expansion[group.key]}
            onToggle={(disclosure, expanded) => toggleStage(group.key, disclosure, expanded)}
          />
        ))}
      </div>
      {!partial && model.tasks.length === 1 && model.tasks[0].current ? (
        <p className="workflow-business-chain__hint">当前暂无其他关联任务。</p>
      ) : null}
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
        <ScopeStatus scope={related} label="关联任务" mobile={mobile} />
        <ScopeStatus scope={order} label="单据任务" mobile={mobile} />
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
  mobile = false,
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
      mobile={mobile}
    />
  )
}
