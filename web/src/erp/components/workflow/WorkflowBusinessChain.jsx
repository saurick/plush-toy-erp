import React from 'react'
import { Button } from 'antd'
import { DownOutlined, UpOutlined } from '@ant-design/icons'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import AppEmpty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect.jsx'
import WorkflowTaskIcon from './WorkflowTaskIcon.jsx'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import {
  buildWorkflowTaskProgress,
  supportsWorkflowBusinessChain,
  isWorkflowBusinessChainException,
  taskProgressTab,
} from '../../utils/workflowBusinessChain.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'
import { formatWorkflowTaskTime } from '../../utils/workflowTaskTiming.mjs'
import { getWorkflowTaskSourceNo } from '../../utils/dashboardTaskDisplay.mjs'
import WorkflowTaskScopeHelp from './WorkflowTaskScopeHelp.jsx'
import useWorkflowProgressScope from './useWorkflowProgressScope.js'
import './workflowBusinessChain.css'

const TAB_NAMES = { pending: '待办', history: '已处理', blocked: '受阻' }
function ProgressHeader({ children, action }) {
  return (
    <div className="workflow-task-progress__row">
      <div className="workflow-task-progress__title">
        <h4 className="workflow-task-detail-flow__label">相关工作</h4>
        <WorkflowTaskScopeHelp kind="progress" />
      </div>
      {children && <div className="workflow-task-progress__subtitle">{children}</div>}
      {action}
    </div>
  )
}

function ScopeStatus({ scope, label, mobile, showList }) {
  if (mobile && scope.truncated) {
    return showList ? (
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
    ) : null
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

function TaskRow({ item, anchor, source }) {
  const [expanded, setExpanded] = React.useState(false)
  const sourceNo = getWorkflowTaskSourceNo(item)
  const name = sourceNo && item.name.endsWith(` ${sourceNo}`)
    ? item.name.slice(0, -sourceNo.length).trim() || item.name : item.name
  const exception = isWorkflowBusinessChainException(item)
  const origin = item.related ? (item.inOrder ? '直接关联 · 同属所选单据' : '直接关联') : '同单任务'
  const detail = [
    origin,
    item.stageLabel !== name && item.stageLabel,
    item.operationLabel && !name.includes(item.operationLabel) && item.operationLabel,
    item.batch_no && `批次 ${item.batch_no}`,
    exception && (item.exception_no || '异常任务'),
    sourceNo && sourceNo !== (source?.no || getWorkflowTaskSourceNo(anchor)) && sourceNo,
    taskProgressTab(item) !== 'history' && item.due_at && `截止 ${formatWorkflowTaskTime(item.due_at, { exact: true })}`,
  ].filter(Boolean)
  const blocked = item.task_status_key === WorkflowTaskStatus.BLOCKED
  const person = item.personLabel || (item.assignee_id ? '已分配' : '未指派')
  return (
    <li
      data-task-row={item.id}
      data-status={item.task_status_key}
      data-related={item.related}
      data-in-order={item.inOrder}
      data-exception={exception || undefined}
      className="workflow-task-progress-tree__task"
    >
      <button
        type="button"
        className="workflow-task-progress-tree__task-heading"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="workflow-task-progress-tree__name">
          <span>{name}</span>
          <span className="workflow-task-progress-tree__status">
            <WorkflowTaskIcon kind={item.task_status_key} />{item.statusLabel}
          </span>
        </span>
        <span className="workflow-task-progress-tree__owner">
          {[item.roleLabel, person].filter(Boolean).join(' · ')}
          {taskProgressTab(item) === 'history'
            ? <span>{item.completed_at ? formatWorkflowTaskEventTime(item.completed_at) : '结束时间未记录'}</span>
            : item.related && !expanded ? <span>直接关联</span> : null}
        </span>
        {expanded ? <UpOutlined aria-hidden="true" /> : <DownOutlined aria-hidden="true" />}
        {blocked && item.blocked_reason ? <span className="workflow-task-progress-tree__reason">受阻原因：{item.blocked_reason}</span> : null}
        {expanded ? <span className="workflow-task-progress-tree__detail">{detail.join(' · ')}</span> : null}
      </button>
    </li>
  )
}

function Progress({ task, identity, onUnavailable, mobile }) {
  const readSequence = React.useRef(0)
  const [sourceChoice, setSourceChoice] = React.useState('')
  const [tab, setTab] = React.useState('')
  const [expanded, setExpanded] = React.useState(false)
  const tabID = React.useId()
  const related = useWorkflowProgressScope({ identity, readSequence, taskID: task.id, view: 'task', onUnavailable })
  const order = useWorkflowProgressScope({
    identity, readSequence, taskID: task.id, view: 'order', sourceKey: sourceChoice, onUnavailable,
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
  // 概况已标明本任务。两路合并去重后再统计其他可见任务。
  const lists = Object.fromEntries(Object.entries(model.lists).map(([key, items]) => [key, items.filter((item) => !item.current)]))
  const partial = related.truncated || order.truncated || related.busy || order.busy || related.error || order.error
  const multiple = order.sources.length > 1
  const total = lists.pending.length + lists.blocked.length + lists.history.length
  const activeTab = tab || (lists.blocked.length ? 'blocked' : lists.pending.length ? 'pending' : 'history')
  const options = ['pending', 'blocked', 'history'].map((key) => ({
    value: key,
    label: <>{TAB_NAMES[key]} <strong>{lists[key].length}</strong></>,
    tabId: `${tabID}-${key}`,
    panelId: `${tabID}-panel`,
  }))
  const sameSource = selectedSource?.no && selectedSource.no === getWorkflowTaskSourceNo(task)
  const chooseSource = (value) => {
    setSourceChoice(value)
    setTab('')
    setExpanded(true)
  }
  const blocked = lists.blocked[0]
  const scopeLabel = partial ? '当前账号可见 · 仅统计已加载的任务' : '当前账号可见'
  const action = total > 0 && (
    <button
      type="button"
      className="workflow-task-progress__button"
      aria-expanded={expanded}
      aria-label={expanded ? '收起相关工作' : '展开相关工作'}
      onClick={() => {
        if (!expanded) setTab(activeTab)
        setExpanded((value) => !value)
      }}
    >
      {expanded ? '收起' : '展开'}{expanded ? <UpOutlined aria-hidden="true" /> : <DownOutlined aria-hidden="true" />}
    </button>
  )
  return (
    <section
      className="workflow-task-progress__group workflow-task-progress-tree"
      aria-label="相关工作"
    >
      <ProgressHeader action={action}>
        {total > 0 && !expanded ? (
          <span className="workflow-task-progress-tree__counts">
            {options.map((option) => <span key={option.value} data-blocked={(option.value === 'blocked' && lists.blocked.length > 0) || undefined}>{option.label}</span>)}
            <span>{scopeLabel}</span>
          </span>
        ) : total > 0 ? scopeLabel : !partial && (!multiple || selectedSource) ? '暂无其他可见任务' : null}
      </ProgressHeader>
      {!expanded && blocked ? (
        <div className="workflow-task-progress-tree__warning">
          <WorkflowTaskIcon kind={blocked.task_status_key} />
          <span>{[blocked.name, blocked.roleLabel, blocked.personLabel, blocked.blocked_reason].filter(Boolean).join(' · ')}</span>
        </div>
      ) : null}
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
        ) : selectedSource && !sameSource ? (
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
      {expanded && total > 0 ? (
        <>
          <div className="workflow-task-progress-tree__toolbar">
            <SlidingTabList aria-label="相关工作分类" options={options} value={activeTab} onChange={setTab} />
          </div>
          <div role="tabpanel" id={`${tabID}-panel`} aria-labelledby={`${tabID}-${activeTab}`}>
            {lists[activeTab].length ? (
              <ul className="workflow-task-progress-tree__rows">{lists[activeTab].map((item) => (
                <TaskRow key={item.id} item={item} anchor={task} source={selectedSource} />
              ))}
              </ul>
            ) : <AppEmpty variant="inline" description={`${partial ? '已加载的任务中' : ''}暂无${TAB_NAMES[activeTab]}任务`} />}
          </div>
        </>
      ) : null}
      <div className="workflow-task-progress-tree__loading">
        <ScopeStatus scope={related} label="关联任务" mobile={mobile} showList={expanded || !total} />
        <ScopeStatus scope={order} label="单据任务" mobile={mobile} showList={expanded || !total} />
        {order.error && sourceChoice && !order.sources.length ? (
          <Button size="small" onClick={() => chooseSource('')}>
            重新选择单据
          </Button>
        ) : null}
      </div>
    </section>
  )
}

function WorkUnavailable({ children, action }) {
  return (
    <section className="workflow-task-progress__group" aria-label="相关工作">
      <ProgressHeader action={action}>{children}</ProgressHeader>
    </section>
  )
}

function ReadableProgress({ task, identity, mobile }) {
  const [unavailable, setUnavailable] = React.useState(null)
  // 两路读取共用锚点的权限。任一路无法确认锚点时卸载读取，丢弃两路旧数据。
  if (unavailable === 'denied') {
    return <WorkUnavailable>当前账号无权查看相关工作</WorkUnavailable>
  }
  if (unavailable === 'missing') {
    return (
      <WorkUnavailable action={<button type="button" className="workflow-task-progress__button" onClick={() => setUnavailable(null)}>重新读取相关工作</button>}>
        当前任务或所选单据暂不可查看
      </WorkUnavailable>
    )
  }
  return <Progress task={task} identity={identity} onUnavailable={setUnavailable} mobile={mobile} />
}

export default function WorkflowBusinessChain({ task, profile, mobile = false }) {
  if (!supportsWorkflowBusinessChain(task)) {
    return <WorkUnavailable>此类任务无相关工作</WorkUnavailable>
  }
  if (!hasActionPermission(profile, PermissionCode.WORKFLOW_TASK_READ)) {
    return <WorkUnavailable>当前账号无权查看相关工作</WorkUnavailable>
  }
  const identity = JSON.stringify([
    adminAccessRequestIdentity(profile),
    task.id,
    task.version,
    task.task_group,
    task.process_instance_id,
    task.process_node_instance_id,
    task.source_type,
    task.source_id,
    task.source_no,
  ])
  return <ReadableProgress key={identity} identity={identity} task={task} mobile={mobile} />
}
