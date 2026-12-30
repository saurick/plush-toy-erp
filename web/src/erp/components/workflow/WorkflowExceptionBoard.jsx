import React from 'react'
import { Button } from 'antd'
import { ClockCircleOutlined, CloseOutlined, ExclamationCircleFilled, TeamOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import PercentageStackBar, { stackPercent } from '@/common/components/diagram/PercentageStackBar.jsx'
import FilterChip from '@/common/components/navigation/FilterChip'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import { statisticsRatio } from '../../utils/businessStatistics.mjs'
import { formatWorkflowTaskTime } from '../../utils/workflowTaskTiming.mjs'
import WorkflowDuration from './WorkflowDuration.jsx'
import { elapsedSeconds } from './workflowDurations.mjs'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import Table from '@/common/components/table/AppTable.jsx'
import Pagination from '@/common/components/pagination/AppPagination'
import { businessTagColor } from '../../utils/businessStatusTone.mjs'
import { createWorkCenterTablePagination } from '../../utils/workCenterPagination.mjs'
import { openWorkflowTaskRow } from '../../utils/workflowTaskEntry.mjs'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import { WorkflowTaskStatus } from '@/common/consts/statuses.generated.mjs'
import { BusinessDataTable } from '../business-list/BusinessListLayout.jsx'
import {
  getWorkflowTaskOwnerRoleLabel,
  getWorkflowTaskStatusMeta,
} from '../../utils/workflowTaskBoard.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import TrackingReading from './TrackingReading.jsx'
import TrackingTaskReadback from './TrackingTaskReadback.jsx'
import WorkflowExceptionPhotos from './WorkflowExceptionPhotos.jsx'

const dispositions = {
  SCRAP: '报废',
  WIP_CONCESSION: '在制让步',
  OVER_ISSUE: '超领',
  REWORK_ORIGINAL: '原厂返工',
  REWORK_SWITCH: '换厂返工',
  REMAKE: '补料重做',
  RETURN_TO_VENDOR: '退回厂商',
  REPLACE: '换货',
  REWORK: '返工复检',
}
const phases = [
  { value: 'pending_plan', label: '待定方案', tone: 'warning' },
  { value: 'executing', label: '执行与复检中', tone: 'info' },
  { value: 'closed', label: '已处理完', tone: 'success' },
]
const states = {
  open: phases[0],
  executing: phases[1],
  closed: phases[2],
  corrected: { label: '检验更正后合格', tone: 'success' },
}

export function pendingExceptionTasks(item) {
  return item.tasks.filter((task) => [WorkflowTaskStatus.READY, WorkflowTaskStatus.BLOCKED].includes(task.task_status_key))
}

export const exceptionDisposition = (item) =>
  dispositions[item.disposition] || (item.state === 'open' && !item.disposition ? '待业务确定方案' : '—')
export const exceptionReason = (item) => item.reason || '具体不合格项见检验记录'
export const exceptionTime = (item) => item.occurred_at?.slice(0, 16).replace('T', ' ') || '—'
function ExceptionOrderNumbers({ item }) {
  return <BusinessCopyField label="订单号" value={item.orders.map((order) => order.number)}>{exceptionOrderNumbers(item)}</BusinessCopyField>
}

export const exceptionOrderNumbers = (item) => item.orders.map((order) => order.number).join('、') || '无可见订单关联'

export function WorkflowExceptionStatusTag({ value }) {
  const state = states[value]
  return <BusinessStatusTag color={businessTagColor(state?.tone)}>{state?.label || '—'}</BusinessStatusTag>
}

export function workflowExceptionStateOptions(data, compact) {
  return [
    { label: '全部异常', value: '', count: data ? data.open + data.closed : '—' },
    { label: '未处理完', value: 'open', count: data?.open ?? '—' },
    ...(compact ? phases.map(({ value, label }) => ({ value, label, count: data?.[value] ?? '—' })) : []),
  ]
}

export function ExceptionDistribution({ data, state = '', onSelect, children }) {
  const total = data ? data.open + data.closed : 0
  const parts = phases.map(({ value: key, label }) => ({
    key,
    label,
    value: data?.[key],
    text: data?.[key] ?? '—',
    percent: total ? statisticsRatio(data[key], total) : 0,
    tone: `workflow-exceptions__segment--${key}`,
  }))
  return (
    <div className="workflow-exceptions__distribution">
      {children}
      {total > 0 && (
        <div className="workflow-exceptions__track">
          <PercentageStackBar name="异常处置阶段" parts={parts} total={total} unit="单" onSelect={onSelect} filterValue={state} />
        </div>
      )}
      <HorizontalScroll className="workflow-exceptions__states workflow-exceptions__phases" role="group" aria-label="处置阶段">
        {parts.map((part) => (
          <FilterChip
            key={part.key}
            className="erp-filter-chip--reserve-clear"
            count={total ? `${part.text} · ${stackPercent(part)}` : part.text}
            selected={state === part.key}
            removable
            onClick={() => onSelect(part.key)}
          >
            {part.value > 0 && <i className={`workflow-exceptions__marker ${part.tone}`} aria-hidden="true" />}
            {part.label}
          </FilterChip>
        ))}
      </HorizontalScroll>
    </div>
  )
}

export function ExceptionDwell({ item }) {
  if (item.state !== 'open' && item.state !== 'executing') return null
  return <WorkflowDuration label="已滞留" seconds={elapsedSeconds(item.occurred_unix, item.snapshot_at)} />
}

const subline = (value) => <span className="workflow-exceptions__subline">{value}</span>

function CurrentExceptionWork({ item }) {
  const tasks = pendingExceptionTasks(item)
  const task = tasks[0]
  if (!task) return subline(['closed', 'corrected'].includes(item.state) ? '—' : '无可见待办')
  const status = getWorkflowTaskStatusMeta(task)
  return (
    <>
      {getWorkflowTaskDisplayName(task)}
      {subline([
        getWorkflowTaskOwnerRoleLabel(task),
        task.discovery?.assignee_name || '未指定办理人',
        status.label,
        tasks.length > 1 ? `另有 ${tasks.length - 1} 项` : '',
      ].filter(Boolean).join(' · '))}
    </>
  )
}

export function WorkflowExceptionTable({ items, selectedKey, detailID, onSelect, pagination: params, split }) {
  const listRef = React.useRef(null)
  const pagination = createWorkCenterTablePagination(params)
  const { current: page, pageSize } = pagination
  React.useLayoutEffect(() => { if (listRef.current) listRef.current.scrollTop = 0 }, [page, pageSize])
  const columns = [
    {
      title: '异常单号与原因',
      key: 'exception',
      width: split ? '29%' : '24%',
      render: (_, item) => (
        <>
          <BusinessCopyField label="异常单号" value={item.number} className="workflow-exceptions__number">
            <button
              data-business-cell-interaction="identity"
              type="button"
              className="erp-task-title-entry"
              data-task-entry
              data-exception-record={item.key}
              aria-expanded={selectedKey === item.key}
              aria-controls={selectedKey === item.key ? detailID : undefined}
              onClick={() => onSelect(item.key)}
            >
              <span>{item.number}</span>{recordActionIcons.view}
            </button>
          </BusinessCopyField>
          {subline(exceptionReason(item))}
        </>
      ),
    },
    {
      title: split ? '订单与批次' : '订单',
      key: 'order',
      width: split ? '21%' : '14%',
      render: (_, item) => (
        <>
          <ExceptionOrderNumbers item={item} />
          {split && item.batch_no && subline(<BusinessCopyField label="批次" value={item.batch_no}>批次 {item.batch_no}</BusinessCopyField>)}
        </>
      ),
    },
    !split && { title: '批次', dataIndex: 'batch_no', width: '12%', render: (value) => <BusinessCopyField label="批次" value={value}>{value || '—'}</BusinessCopyField> },
    {
      title: '处理状态',
      key: 'state',
      width: split ? '24%' : '16%',
      render: (_, item) => (
        <>
          <WorkflowExceptionStatusTag value={item.state} />
          {subline(exceptionDisposition(item))}
          {split && subline(<time>发生于 {exceptionTime(item)}</time>)}
          <ExceptionDwell item={item} />
        </>
      ),
    },
    { title: '当前待办', key: 'task', width: split ? '26%' : '20%', render: (_, item) => <div className="workflow-exceptions__work"><CurrentExceptionWork item={item} /></div> },
    !split && { title: '发生时间', key: 'time', width: '14%', render: (_, item) => <time>{exceptionTime(item)}</time> },
  ].filter(Boolean)
  const tableProps = {
    rowKey: 'key',
    columns,
    dataSource: items,
    scroll: split ? undefined : { x: 800 },
    onRow: (item) => ({
      'data-selected': item.key === selectedKey || undefined,
      onClick: (event) => openWorkflowTaskRow(event, () => onSelect(item.key)),
    }),
  }
  return (
    <div className="workflow-exceptions__list">
      {split ? (
        <>
          <div className="workflow-exceptions__rows" ref={listRef}>
            <Table {...tableProps} size="small" scrollToolbar sticky={{ getContainer: () => listRef.current }} pagination={false} tableLayout="fixed" />
          </div>
          <div className="erp-task-pagination"><Pagination {...pagination} /></div>
        </>
      ) : <BusinessDataTable {...tableProps} pagination={pagination} emptyDescription="当前条件下没有可跟踪的异常" />}
    </div>
  )
}

function ExceptionTasks({ item, profile, onOpenTask }) {
  const [selectedID, select] = React.useState(null)
  const pending = pendingExceptionTasks(item)
  const tasks = [...pending, ...item.tasks.filter((task) => !pending.includes(task))]
  const selected = tasks.find((task) => task.id === selectedID)
  return (
    <section aria-label="关联任务">
      {tasks.length ? (
        <AppReadTable className="tracking-reading__table">
          <thead><tr><th>关联任务</th><th>岗位与办理人</th><th>状态</th></tr></thead>
          <tbody>
            {tasks.map((task) => {
              const status = getWorkflowTaskStatusMeta(task)
              return (
                <tr key={task.id} data-row-action aria-selected={task.id === selectedID} onClick={(event) => openWorkflowTaskRow(event, () => select(task.id))}>
                  <td>
                    <button data-business-cell-interaction="task-identity" type="button" className="erp-task-title-entry erp-task-title-entry--compact" onClick={() => select(task.id)} aria-pressed={task.id === selectedID}>
                      <span>{getWorkflowTaskDisplayName(task)}</span>{recordActionIcons.view}
                    </button>
                    {task.discovery?.path && <small>{task.discovery.path}</small>}
                  </td>
                  <td>{[getWorkflowTaskOwnerRoleLabel(task), task.discovery?.assignee_name].filter(Boolean).join(' · ')}</td>
                  <td><BusinessStatusTag color={status.color}>{status.label}</BusinessStatusTag></td>
                </tr>
              )
            })}
          </tbody>
        </AppReadTable>
      ) : <p>暂无可见关联任务</p>}
      {item.task_ids.length > tasks.length && <p>共 {item.task_ids.length} 项，当前可列出 {tasks.length} 项。</p>}
      {selected && (
        <div className="tracking-reading__selection">
          <TrackingTaskReadback key={selected.id} taskID={selected.id} profile={profile} onOpenTask={onOpenTask} />
        </div>
      )}
    </section>
  )
}

function ExceptionHistory({ item, closed, owner }) {
  const stages = ['异常发现登记', '责任与方案判定', '返工 / 补料 / 特采执行', '复检核销闭环']
  const phase = closed ? 3 : item.state === 'open' ? 1 : item.awaiting_recheck ? 3 : 2
  const pending = pendingExceptionTasks(item)
  const tasks = item.tasks.map((task) => {
    const current = pending.includes(task)
    const seconds = elapsedSeconds(task.created_at, current ? item.snapshot_at : task.completed_at)
    return { task, seconds, current }
  }).sort((a, b) => (a.task.created_at ?? Infinity) - (b.task.created_at ?? Infinity) || a.task.id - b.task.id)
  const longest = Math.max(0, ...tasks.map(({ seconds }) => seconds ?? 0))
  return (
    <section aria-label="处置记录">
      <WorkSectionHeading flat icon={ClockCircleOutlined} title="处置记录" />
      <ol className="workflow-exceptions__route" aria-label="异常闭环链路">
        {stages.map((stage, index) => (
          <li key={stage} aria-current={phase === index ? 'step' : undefined}>
            <strong>{stage}</strong>
            {phase === index && <span>{closed ? states[item.state].label : owner || '暂无可见负责岗位'}</span>}
          </li>
        ))}
      </ol>
      {item.recheck_failures > 0 && <p className="workflow-exceptions__loop">↩ 复检不合格 ×{item.recheck_failures}</p>}
      <ol className="workflow-exceptions__timeline" aria-label="按开始时间排列">
        <li><strong>异常登记</strong> · {exceptionTime(item)}{subline(exceptionReason(item))}</li>
        {tasks.map(({ task, seconds, current }) => (
          <li key={task.id} data-current={current || undefined}>
            <span>{getWorkflowTaskDisplayName(task)}</span> · {getWorkflowTaskStatusMeta(task).label}
            {subline([getWorkflowTaskOwnerRoleLabel(task), task.discovery?.assignee_name || (current && '未指定办理人')].filter(Boolean).join(' · '))}
            {subline([
              task.created_at > 0 && `开始 ${formatWorkflowTaskTime(task.created_at, { exact: true })}`,
              task.completed_at > 0 && `结束 ${formatWorkflowTaskTime(task.completed_at, { exact: true })}`,
            ].filter(Boolean).join(' · '))}
            <WorkflowDuration seconds={seconds} longest={longest} label={current ? '已停留' : '历时'} />
          </li>
        ))}
      </ol>
      {item.task_ids.length > tasks.length && <p>共 {item.task_ids.length} 项，当前列出 {tasks.length} 项。</p>}
    </section>
  )
}

export function WorkflowExceptionDetails({ item, id, onClose, onOpenTask, profile, focus }) {
  const heading = React.useRef(null)
  React.useLayoutEffect(() => { if (focus) heading.current?.focus({ preventScroll: true }) }, [focus])
  const pending = pendingExceptionTasks(item)
  const owner = [...new Set(pending.map(getWorkflowTaskOwnerRoleLabel))].join('、')
  const closed = ['closed', 'corrected'].includes(item.state)
  const history = (
    <>
      <div className={closed ? 'tracking-reading__selection' : 'tracking-reading__notice'}>
        {!closed && <ExclamationCircleFilled aria-hidden />}
        <div><strong>{exceptionReason(item)}</strong>
          <p>处置方案 · {exceptionDisposition(item)}</p>
        </div>
      </div>
      <ExceptionHistory item={item} owner={owner} closed={closed} />
    </>
  )
  const facts = (
    <>
      <dl className="tracking-reading__facts">
        <div><dt>异常单号</dt><dd><BusinessCopyField label="异常单号" value={item.number} /></dd></div>
        <div><dt>关联订单</dt><dd><ExceptionOrderNumbers item={item} /></dd></div>
        {item.batch_no && <div><dt>关联批次</dt><dd><BusinessCopyField label="批次" value={item.batch_no} /></dd></div>}
        <div><dt>发生时间</dt><dd>{exceptionTime(item)}</dd></div>
        <div><dt>处置方案</dt><dd>{exceptionDisposition(item)}</dd></div>
      </dl>
      <WorkflowExceptionPhotos sources={item.quality_photo_sources} />
    </>
  )
  return (
    <aside id={id} className="workflow-exceptions__record" aria-label="异常详情">
      <TrackingReading
        label="异常信息"
        heading={(
          <>
            <div className="tracking-reading__title">
              <h2 ref={heading} tabIndex={-1}>{item.number}</h2>
              <WorkflowExceptionStatusTag value={item.state} />
              <ExceptionDwell item={item} />
              <small>异常单</small>
              <Button type="text" icon={<CloseOutlined aria-hidden="true" />} aria-label="关闭异常详情" onClick={onClose} />
            </div>
            <div className="tracking-reading__document">{exceptionOrderNumbers(item)}</div>
            <div className="tracking-reading__meta">
              {owner && <span><TeamOutlined aria-hidden="true" />负责岗位 <strong>{owner}</strong></span>}
              <span><ClockCircleOutlined aria-hidden="true" />发生于 <strong>{exceptionTime(item)}</strong></span>
            </div>
          </>
        )}
        tabs={[
          { label: '处置追溯', value: 'history', children: history },
          { label: '关联任务', value: 'related', children: <ExceptionTasks item={item} profile={profile} onOpenTask={onOpenTask} /> },
          { label: '异常资料', value: 'data', children: facts },
        ]}
      />
    </aside>
  )
}
