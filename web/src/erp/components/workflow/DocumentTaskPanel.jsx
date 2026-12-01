import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppPagination from '@/common/components/pagination/AppPagination'
import ScrollLoadMore from '@/common/components/scroll/ScrollLoadMore.jsx'
import SearchMatch, { SearchMatchContext } from '@/common/components/SearchMatch'
import Table from '@/common/components/table/AppTable'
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
const documentRowKey = ({ task }) => workflowTaskDocumentKey(task) || `task-${task.id}`

function useDocumentPage({ scopeKey, params, view, anchor, page, refreshKey, active = true, append = false }) {
  const begin = useLatestRequestCoordinator()
  const resultRef = useRef(null)
  const [result, setResult] = useState(null)
  const [retryKey, setRetryKey] = useState(0)
  const key = JSON.stringify([
    scopeKey,
    params,
    { document_view: view, ...(anchor ? { document_anchor: anchor } : {}) },
    append ? null : page,
  ])
  useEffect(() => {
    if (!active) return undefined
    const request = begin('document-page')
    const [, query, projection] = JSON.parse(key)
    const prior = resultRef.current
    const canAppend = append && prior?.key === key && prior.refreshKey === refreshKey &&
      prior.data && prior.loadedPage < page
    const firstPage = canAppend ? prior.loadedPage + 1 : append ? 1 : page
    let data = canAppend ? prior.data : null
    let loadedPage = firstPage - 1
    const rowKey = projection.document_view === 'groups' ? documentRowKey : ({ task }) => task.id
    const publish = (error = '') => {
      if (!request.isCurrent()) return
      const next = { key, requestedPage: page, loadedPage, refreshKey, retryKey, data, error }
      resultRef.current = next
      setResult(next)
    }
    const load = async () => {
      try {
        for (let index = firstPage; index <= page; index++) {
          const offset = (index - 1) * query.limit
          const next = await getWorkflowTaskDocumentPage(query, { ...projection, document_offset: offset }, { signal: request.signal })
          if (!request.isCurrent()) return
          const rows = data ? [...new Map([...data.rows, ...next.rows].map((row) => [rowKey(row), row])).values()] : next.rows
          data = { ...next, rows }
          loadedPage = index
          if (offset + next.rows.length >= next.total || !next.rows.length) break
        }
        publish()
      } catch (error) {
        publish(getActionErrorMessage(error, '读取单据任务失败'))
      } finally {
        request.finish()
      }
    }
    load()
    return () => begin('document-page').finish()
  }, [active, append, begin, key, page, refreshKey, retryKey])
  const current = result?.key === key ? result : null
  return {
    data: current?.data,
    loading: !current || current.requestedPage !== page || current.refreshKey !== refreshKey || current.retryKey !== retryKey,
    error: current?.requestedPage === page && current.refreshKey === refreshKey && current.retryKey === retryKey ? current.error : '',
    retry: () => setRetryKey((value) => value + 1),
  }
}

function DocumentPageFeedback({ error, retry, loadingText }) {
  return error
    ? <Alert type="error" showIcon message={error} action={<Button onClick={retry}>重试</Button>} />
    : <Empty variant="compact" state="loading" description={loadingText} />
}

function TaskStatus({ task, snapshot }) {
  return (
    <div className="erp-document-summary-status">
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

function TaskEntry({ task, onOpenTask, context }) {
  const name = getWorkflowTaskDisplayName(task)
  return (
    <Button
      type="link"
      size="small"
      aria-label={context ? `打开 ${context} 的${name}` : undefined}
      className="erp-document-summary-entry"
      data-task-entry
      data-document-task-entry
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
      showSizeChanger={pageSizeOptions ? { 'aria-label': '每页汇总项数', showSearch: false } : false}
      showTotal={group ? (count, [first, last]) => `第 ${first}–${last} 个 / 共 ${count} 个汇总项` : undefined}
      pageSizeOptions={pageSizeOptions}
      onChange={(next, nextSize) => onChange(nextSize === limit ? next : 1, nextSize)}
    />
  )
}

function DocumentRelatedRecords({ scopeKey, params, task, view, page, onPage, refreshKey, onOpenTask, mobile }) {
  const history = view === 'history'
  const title = history ? '处理记录' : '待处理'
  const query = { ...params, limit: RELATED_PAGE_SIZE }
  const { data, error, loading, retry } = useDocumentPage({ scopeKey, params: query, view, anchor: task.id, page, refreshKey, append: mobile })
  const maxPage = data ? Math.max(1, Math.ceil(data.total / RELATED_PAGE_SIZE)) : 1
  useEffect(() => {
    if (data && !loading && !error && page > maxPage) onPage(maxPage)
  }, [data, error, loading, maxPage, onPage, page])
  let content = <DocumentPageFeedback error={error} retry={retry} loadingText={`正在读取本单${title}…`} />
  if (data?.total === 0) {
    content = <p>本单暂无{title}{!history && '事项'}</p>
  } else if (data) {
    content = (
      <>
        <ul>
          {data.rows.map(({ task: record }) => (
            <li key={record.id} data-task-id={record.id} data-mobile-task-id={mobile ? record.id : undefined}>
              <div className="erp-document-summary-record-line">
                <TaskEntry task={record} context={getWorkflowTaskSourceNo(task)} onOpenTask={onOpenTask} />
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
        {mobile ? (
          error ? <DocumentPageFeedback error={error} retry={retry} /> :
            (loading || page < maxPage) && <Button loading={loading} onClick={() => onPage(page + 1)}>加载更多{title}</Button>
        ) : <DocumentPagination page={page} limit={RELATED_PAGE_SIZE} total={data.total} onChange={onPage} label={`${title}分页`} />}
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
      className="erp-document-summary-toggle"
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
  onReady,
  onPageSize,
  pageSizeOptions,
  refreshKey,
  mobile = false,
  scrollContainerRef,
  coveredByDetail = false,
}) {
  const regionId = useId()
  const detailTrigger = useRef(null)
  const key = JSON.stringify([scopeKey, params])
  const previous = state?.key === key ? state : null
  const page = previous?.page || 1
  const selectedKey = previous?.selectedKey || ''
  const sectionState = previous?.sections || {}
  const { data, error, loading, retry } = useDocumentPage({ scopeKey, params, view: 'groups', page, refreshKey, active, append: mobile })
  const maxPage = data ? Math.max(1, Math.ceil(data.total / params.limit)) : 1
  useLayoutEffect(() => { if (active) onReady?.(Boolean(data || error)) }, [active, data, error, onReady])
  useEffect(() => {
    if (active && data && !loading && !error && page > maxPage) onStateChange({ ...previous, key, page: maxPage, selectedKey: '', sections: {} })
  }, [active, data, error, key, loading, maxPage, onStateChange, page, previous])
  if (!active) return null

  const rows = data?.rows || []
  const change = (patch) => onStateChange({ ...previous, key, page, selectedKey, sections: sectionState, ...patch })
  const turnPage = (next, size) => {
    if (size !== params.limit) onPageSize?.(size)
    change({ page: next, selectedKey: '', sections: {} })
  }
  const openRelated = (task, button) => {
    button.focus({ preventScroll: true })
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
  const relatedId = (task) => `${regionId}-document-${task.id}`
  const related = (task) => {
    if (selectedKey !== workflowTaskDocumentKey(task)) return null
    const source = getWorkflowTaskSourceNo(task) || formatWorkflowTaskSource(task)
    return (
      <div className="erp-document-summary-related" id={relatedId(task)} role="group" aria-label={`${source} 的关联事项`}>
        {['pending', 'history'].map((view) => (
          <DocumentRelatedRecords
            key={view}
            {...{ scopeKey, params, task, view, refreshKey, onOpenTask, mobile }}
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
    return (
      <div className="erp-document-summary-source">
        <TaskCopyField value={no} label={`单号 ${no}`}>
          <Button
            type="link"
            size="small"
            className="erp-document-summary-entry"
            aria-label={`${title} 关联事项`}
            aria-haspopup="dialog"
            icon={<RightOutlined aria-hidden="true" />}
            onClick={(event) => openRelated(task, event.currentTarget)}
          >
            <span><SearchMatch>{title}</SearchMatch></span>
          </Button>
        </TaskCopyField>
        <span className="erp-document-summary-meta">{getWorkflowTaskSourceTypeLabel(task.source_type)} · {count} 项匹配</span>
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
        {mobile ? (
          <ul className="erp-document-summary-cards" aria-label="单据及独立事项">
            {rows.map((row) => (
              <li key={documentRowKey(row)} data-task-id={row.task.id} data-mobile-task-id={row.task.id}>
                {sourceCell(row)}
                {taskCell(row.task)}
                <div className="erp-document-summary-record-line">
                  <TaskOwner task={row.task} />
                  <TaskRecord task={row.task} snapshot={data.snapshot_at} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Table
            size="small"
            pagination={false}
            tableLayout="fixed"
            rowKey={documentRowKey}
            dataSource={rows}
            onRow={({ task }) => ({ 'data-task-id': task.id })}
            columns={[
              { title: '来源单据', key: 'source', width: '24%', render: (_, row) => sourceCell(row) },
              { title: '当前关注事项', key: 'task', width: '40%', render: (_, { task }) => taskCell(task) },
              { title: '负责岗位 / 办理人', key: 'owner', width: '20%', render: (_, { task }) => <TaskOwner task={task} /> },
              { title: '任务时间', key: 'time', render: (_, { task }) => <TaskRecord task={task} snapshot={data.snapshot_at} /> },
            ]}
          />
        )}
        <Drawer
          title="单据关联事项"
          width={760}
          open={Boolean(selected) && !coveredByDetail}
          onClose={closeRelated}
          destroyOnHidden={!coveredByDetail}
          afterOpenChange={(open) => {
            if (!open && !coveredByDetail) restoreRelatedFocus()
          }}
        >
          {selected ? related(selected) : null}
        </Drawer>
        {mobile ? (
          <>
            {loading && <span role="status">正在加载更多汇总项</span>}
            {error && <div className="erp-document-summary-retry" role="alert"><span>{error}</span><Button onClick={retry}>重试</Button></div>}
            <ScrollLoadMore enabled={!loading && !error && page < maxPage} scrollContainerRef={scrollContainerRef} onLoadMore={() => change({ page: page + 1 })} />
          </>
        ) : (
          <div className="erp-document-summary-pagination">
            <DocumentPagination group page={page} limit={params.limit} total={data.total} onChange={turnPage} label="单据汇总分页" pageSizeOptions={pageSizeOptions} />
          </div>
        )}
      </>
    )
  }
  return (
    <SearchMatchContext.Provider value={params.keyword || ''}>
      <section className={`erp-document-summary${mobile ? ' erp-document-summary--mobile' : ''}`} aria-label="按单据汇总的任务列表">
        {content}
      </section>
    </SearchMatchContext.Provider>
  )
}
