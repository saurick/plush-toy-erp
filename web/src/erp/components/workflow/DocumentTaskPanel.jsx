import React, { useEffect, useId, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import WorkflowTaskRouteTag from './WorkflowTaskRouteTag.jsx'
import { openWorkflowTaskRow } from '../../utils/workflowTaskEntry.mjs'
import { getWorkflowTaskIdentityPresentation } from '../../utils/workflowTaskIdentity.mjs'
import ProductAttachmentThumbnail from '../media/ProductAttachmentThumbnail.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppPagination from '@/common/components/pagination/AppPagination'
import SearchMatch, { SearchMatchContext } from '@/common/components/SearchMatch'
import Table from '@/common/components/table/AppTable.jsx'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { getWorkflowTaskDocumentPage } from '../../api/workflowApi.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import {
  formatWorkflowTaskSource,
  getWorkflowTaskSourceNo,
  getWorkflowTaskSourceTypeLabel,
} from '../../utils/dashboardTaskDisplay.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import {
  getWorkflowTaskOwnerRoleLabel,
  getWorkflowTaskStatusRiskTags,
} from '../../utils/workflowTaskBoard.mjs'
import { getWorkflowTaskAssigneeLabel } from '../../utils/workflowTaskEventPresentation.mjs'
import { getWorkflowTaskReasonMeta } from '../../utils/workflowTaskReason.mjs'
import { workflowTaskDocumentKey } from '../../utils/workflowTaskBoardContract.mjs'
import { isTerminalWorkflowTask } from '../../utils/workflowTaskLifecycle.mjs'
import { TaskCopyField } from './WorkflowTaskCopy.jsx'
import WorkflowTaskReason from './WorkflowTaskReason.jsx'
import WorkflowTaskStatusTag from './WorkflowTaskStatusTag.jsx'
import WorkflowTaskTiming from './WorkflowTaskTiming.jsx'
import './documentTaskPanel.css'

const RELATED_PAGE_SIZE = 10

function useDocumentPage({ scopeKey, params, view, anchor, page, refreshKey, active = true }) {
  const begin = useLatestRequestCoordinator()
  const [result, setResult] = useState(null)
  const [retryKey, setRetryKey] = useState(0)
  const key = JSON.stringify([
    scopeKey,
    params,
    {
      document_view: view,
      ...(anchor ? { document_anchor: anchor } : {}),
      document_offset: (page - 1) * params.limit,
    },
  ])
  useEffect(() => {
    if (!active) return undefined
    const request = begin('document-page')
    const [, query, projection] = JSON.parse(key)
    getWorkflowTaskDocumentPage(query, projection, { signal: request.signal })
      .then((data) => {
        if (request.isCurrent()) setResult({ key, data })
      })
      .catch((error) => {
        if (request.isCurrent()) setResult({ key, error: getActionErrorMessage(error, '读取单据任务失败') })
      })
      .finally(request.finish)
    return () => begin('document-page').finish()
  }, [active, begin, key, refreshKey, retryKey])
  return {
    ...(result?.key === key ? result : null),
    retry: () => {
      setResult(null)
      setRetryKey((value) => value + 1)
    },
  }
}

function DocumentPageFeedback({ error, retry, loadingText }) {
  return error
    ? <Alert type="error" showIcon message={error} action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={retry}>重试</Button>} />
    : <Empty variant="compact" state="loading" description={loadingText} />
}

function TaskStatus({ task, snapshot }) {
  return (
    <div className="erp-document-summary-status">
      <WorkflowTaskRouteTag task={task} />
      {getWorkflowTaskStatusRiskTags(task, snapshot * 1000).map(({ key, color, label }) => (
        <WorkflowTaskStatusTag key={key} color={color}>{label}</WorkflowTaskStatusTag>
      ))}
    </div>
  )
}

function TaskOwner({ task }) {
  return (
    <span className="erp-document-summary-owner">
      <span><SearchMatch>{getWorkflowTaskOwnerRoleLabel(task)}</SearchMatch></span>
      <span><SearchMatch>{getWorkflowTaskAssigneeLabel(task)}</SearchMatch></span>
    </span>
  )
}

function TaskEntry({ task, onOpenTask, context, onKeyDown }) {
  const name = getWorkflowTaskDisplayName(task)
  return (
    <Button
      data-business-cell-interaction="task-identity"
      icon={recordActionIcons.openSource}
      type="link"
      size="small"
      aria-label={context ? `打开 ${context} 的${name}` : undefined}
      className="erp-icon-action erp-document-summary-entry"
      data-task-entry
      data-document-task-entry
      onKeyDown={onKeyDown}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        onOpenTask(task, event.currentTarget)
      }}
    >
      <SearchMatch>{name}</SearchMatch>
    </Button>
  )
}

function TaskRecord({ task, snapshot }) {
  const ended = isTerminalWorkflowTask(task)
  return (
    <WorkflowTaskTiming
      task={task}
      compact
      includeKeys={[ended ? 'ended' : 'due']}
      showDueRisk={false}
      nowMs={snapshot * 1000}
    />
  )
}

function DocumentPagination({ page, limit, total, onChange, label, group, pageSizeOptions }) {
  if (total <= limit && !pageSizeOptions) {
    return group ? <span role="status">共 {total} 个汇总项</span> : null
  }
  return (
    <AppPagination
      aria-label={label}
      current={page}
      pageSize={limit}
      total={total}
      simple={false}
      showSizeChanger={pageSizeOptions ? { 'aria-label': '每页汇总项数', showSearch: false } : false}
      showTotal={group ? (count, [first, last]) => `第 ${first}–${last} 个 / 共 ${count} 个汇总项` : undefined}
      pageSizeOptions={pageSizeOptions}
      onChange={(next, nextSize) => onChange(nextSize === limit ? next : 1, nextSize)}
    />
  )
}

function DocumentRelatedRecords({ scopeKey, params, task, view, page, onPage, refreshKey, onOpenTask, onKeyDown }) {
  const history = view === 'history'
  const title = history ? '处理记录' : '待处理'
  const query = { ...params, limit: RELATED_PAGE_SIZE }
  const { data, error, retry } = useDocumentPage({ scopeKey, params: query, view, anchor: task.id, page, refreshKey })
  const maxPage = data ? Math.max(1, Math.ceil(data.total / RELATED_PAGE_SIZE)) : 1
  useEffect(() => {
    if (data && page > maxPage) onPage(maxPage)
  }, [data, maxPage, onPage, page])
  let content = <DocumentPageFeedback error={error} retry={retry} loadingText={`正在读取本单${title}…`} />
  if (data?.total === 0) {
    content = <p>本单暂无{title}{!history && '事项'}</p>
  } else if (data) {
    content = (
      <>
        <ul>
          {data.rows.map(({ task: record }) => (
            <li key={record.id} data-task-id={record.id}>
              <div className="erp-document-summary-record-line">
                <TaskEntry task={record} onKeyDown={onKeyDown} context={getWorkflowTaskSourceNo(task)} onOpenTask={onOpenTask} />
                <TaskStatus task={record} snapshot={data.snapshot_at} />
              </div>
              <div className="erp-document-summary-record-line">
                <TaskOwner task={record} />
                <TaskRecord task={record} snapshot={data.snapshot_at} />
              </div>
              <WorkflowTaskReason meta={getWorkflowTaskReasonMeta(record)} />
            </li>
          ))}
        </ul>
        <DocumentPagination page={page} limit={RELATED_PAGE_SIZE} total={data.total} onChange={onPage} label={`${title}分页`} />
      </>
    )
  }
  return (
    <section className="erp-document-summary-records" aria-label={`本单${title}`}>
      <h3>{title}{data ? ` ${data.total} 项` : ''}</h3>
      {content}
    </section>
  )
}

export function DocumentSummaryToggle({ pressed, onToggle }) {
  return (
    <Button
      icon={recordActionIcons.collaborate}
      className="erp-icon-action erp-document-summary-toggle"
      type={pressed ? 'primary' : 'default'}
      aria-pressed={pressed}
      onClick={onToggle}
    >
      按单据汇总
    </Button>
  )
}

export default function DocumentTaskPanel({
  active,
  params,
  scopeKey,
  state,
  onStateChange,
  onOpenTask,
  onPageSize,
  pageSizeOptions,
  refreshKey,
  coveredByDetail = false,
}) {
  const regionId = useId()
  const detailTrigger = useRef(null)
  const key = JSON.stringify([scopeKey, params])
  const previous = state?.key === key ? state : null
  const page = previous?.page || 1
  const selectedKey = previous?.selectedKey || ''
  const sectionState = previous?.sections || {}
  const { data, error, retry } = useDocumentPage({ scopeKey, params, view: 'groups', page, refreshKey, active })
  const maxPage = data ? Math.max(1, Math.ceil(data.total / params.limit)) : 1
  const panel = useRef(null)
  const openedTask = useRef(null)
  const wasCovered = useRef(false)
  useEffect(() => {
    const returning = wasCovered.current && !coveredByDetail
    wasCovered.current = coveredByDetail
    if (!returning || !selectedKey) return
    const taskID = openedTask.current
    const frame = requestAnimationFrame(() => {
      const target = panel.current?.querySelector(`.erp-document-summary-related [data-task-id="${taskID}"] [data-document-task-entry]`)
      const source = panel.current?.querySelector('[aria-expanded="true"].erp-document-summary-entry')
      const focusTarget = target || source
      focusTarget?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [coveredByDetail, selectedKey])
  useEffect(() => {
    if (active && data && page > maxPage) onStateChange({ ...previous, key, page: maxPage, selectedKey: '', sections: {} })
  }, [active, data, key, maxPage, onStateChange, page, previous])
  if (!active) return null

  const rows = data?.rows || []
  const change = (patch) => onStateChange({ ...previous, key, page, selectedKey, sections: sectionState, ...patch })
  const turnPage = (next, size) => {
    if (size !== params.limit) onPageSize?.(size)
    change({ page: next, selectedKey: '', sections: {} })
  }
  const openRelated = (task, button) => {
    if (selectedKey === workflowTaskDocumentKey(task)) return closeRelated()
    button?.focus({ preventScroll: true })
    detailTrigger.current = button
    change({ selectedKey: workflowTaskDocumentKey(task), sections: {} })
  }
  const restoreRelatedFocus = () => {
    const trigger = detailTrigger.current
    requestAnimationFrame(() => {
      if (trigger === detailTrigger.current && trigger?.isConnected && trigger.getClientRects().length && !trigger.closest('[inert]')) {
        trigger.focus({ preventScroll: true })
      }
    })
  }
  const closeRelated = () => {
    change({ selectedKey: '', sections: {} })
    restoreRelatedFocus()
  }
  const selected = rows.find(({ task }) => workflowTaskDocumentKey(task) === selectedKey)?.task
  const closeOnEscape = (event) => {
    if (event.key !== 'Escape' || !selected || coveredByDetail) return
    event.stopPropagation()
    closeRelated()
  }
  const relatedId = (task) => `${regionId}-document-${task.id}`
  const getRowKey = ({ task }) => workflowTaskDocumentKey(task) || `task-${task.id}`
  const related = (task) => {
    if (selectedKey !== workflowTaskDocumentKey(task)) return null
    const source = getWorkflowTaskSourceNo(task) || formatWorkflowTaskSource(task)
    return (
      <div className="erp-document-summary-related" id={relatedId(task)} role="group" aria-label={`${source} 的关联事项`}>
        {['pending', 'history'].map((view) => (
          <DocumentRelatedRecords
            key={view}
            {...{ scopeKey, params, task, view, refreshKey }}
            onKeyDown={closeOnEscape}
            onOpenTask={(record) => {
              openedTask.current = record.id
              onOpenTask(record)
            }}
            page={sectionState[view] || 1}
            onPage={(next) => change({ sections: { ...sectionState, [view]: next } })}
          />
        ))}
      </div>
    )
  }
  const sourceCell = ({ task, task_count: count }) => {
    const source = workflowTaskDocumentKey(task)
    if (!source) return <span className="erp-document-summary-meta">独立事项</span>
    const no = getWorkflowTaskSourceNo(task)
    const title = no || formatWorkflowTaskSource(task)
    const { imageItem, first, compactCountLabel } = getWorkflowTaskIdentityPresentation(task, params.keyword)
    const sourceAction = (
      <Button
        data-business-cell-interaction="expand"
        type="link"
        size="small"
        className="erp-document-summary-entry"
        aria-label={`${title} 关联事项`}
        aria-expanded={selectedKey === source}
        onKeyDown={closeOnEscape}
        aria-controls={selectedKey === source ? relatedId(task) : undefined}
        data-task-entry
        icon={<RightOutlined rotate={selectedKey === source ? 90 : 0} aria-hidden="true" />}
        onClick={(event) => openRelated(task, event.currentTarget)}
      >
        <span><SearchMatch>{title}</SearchMatch></span>
      </Button>
    )
    return (
      <div className="erp-document-summary-identity">
        {imageItem ? <ProductAttachmentThumbnail item={imageItem} /> : null}
        <div className="erp-document-summary-source">
          {first && <strong><SearchMatch>{first.name || first.code}</SearchMatch> {compactCountLabel}</strong>}
          <TaskCopyField value={no} label={`单号 ${no}`}>{sourceAction}</TaskCopyField>
          <span className="erp-document-summary-meta">{getWorkflowTaskSourceTypeLabel(task.source_type)} · {count} 项匹配</span>
        </div>
      </div>
    )
  }
  const taskCell = (task) => (
    <div className="erp-document-summary-task">
      <div className="erp-document-summary-record-line">
        <TaskEntry task={task} onOpenTask={onOpenTask} />
        <TaskStatus task={task} snapshot={data?.snapshot_at} />
      </div>
      <WorkflowTaskReason meta={getWorkflowTaskReasonMeta(task)} />
    </div>
  )
  let content = <DocumentPageFeedback error={error} retry={retry} loadingText="正在读取单据汇总…" />
  if (data && !rows.length) {
    content = <Empty variant="compact" description="没有符合条件的任务" />
  } else if (data) {
    content = (
      <>
        <Table
          size="small"
          pagination={false}
          tableLayout="fixed"
          rowKey={getRowKey}
          dataSource={rows}
          expandable={{
            showExpandColumn: false,
            expandedRowKeys: selected ? [selectedKey] : [],
            expandedRowRender: ({ task }) => related(task),
          }}
          onRow={({ task }) => ({
            'data-task-id': task.id,
            'data-selected': workflowTaskDocumentKey(task) === selectedKey && Boolean(selected) || undefined,
            onClick: (event) => openWorkflowTaskRow(event, () => {
              if (workflowTaskDocumentKey(task)) openRelated(task, event.currentTarget.querySelector('.erp-document-summary-entry'))
              else onOpenTask(task)
            }),
          })}
          columns={[
            { title: '来源单据', key: 'source', width: '24%', render: (_, row) => sourceCell(row) },
            { title: '当前关注事项', key: 'task', width: '40%', render: (_, { task }) => taskCell(task) },
            { title: '岗位与办理人', key: 'owner', width: '20%', render: (_, { task }) => <TaskOwner task={task} /> },
            { title: '任务时间', key: 'time', render: (_, { task }) => <TaskRecord task={task} snapshot={data.snapshot_at} /> },
          ]}
        />
        <div className="erp-document-summary-pagination">
          <DocumentPagination group page={page} limit={params.limit} total={data.total} onChange={turnPage} label="单据汇总分页" pageSizeOptions={pageSizeOptions} />
        </div>
      </>
    )
  }
  return (
    <SearchMatchContext.Provider value={params.keyword || ''}>
      <section
        className="erp-document-summary"
        ref={panel}
        aria-label="按单据汇总的任务列表"
      >
        {content}
      </section>
    </SearchMatchContext.Provider>
  )
}
