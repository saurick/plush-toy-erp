import React, { useContext } from 'react'
import { FileDoneOutlined, HistoryOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { TaskHistoryStepVisibleContext } from '../../hooks/useBusinessPageContext.js'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import DocumentStatusHistory from '../business-list/DocumentStatusHistory.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { buildWorkflowTaskEventTrailModel } from '../../utils/workflowTaskEventPresentation.mjs'
import { buildWorkflowTaskFlowEventItems, isRelatedTaskEvent } from '../../utils/workflowTaskFlowEventPresentation.mjs'
import { WorkflowTaskEventEntries } from './WorkflowTaskEventEntries.jsx'
import WorkflowTaskScopeHelp from './WorkflowTaskScopeHelp.jsx'

function documentSection(history, total) {
  return (
    <section className="workflow-task-info-card workflow-task-history" aria-label="单据状态记录">
      <WorkSectionHeading title="单据状态记录" icon={FileDoneOutlined}>
        {total != null && <span className="workflow-task-event-trail__count">{total} 条</span>}
      </WorkSectionHeading>
      {history}
    </section>
  )
}

function recordCount(page, items, showSource) {
  if (page.status === 'idle' || page.status === 'loading') return '读取中'
  if (page.status === 'error') return '读取失败'
  if (!items.length) return '暂无记录'
  if (!showSource) return `${page.truncated ? '最近 ' : ''}${items.length} 条`
  const related = items.filter((item) => item.isRelated).length
  return `${page.truncated ? '已加载 ' : ''}本任务 ${items.length - related} 条 · 关联 ${related} 条`
}

export default function WorkflowTaskEventTrail({
  documentProfile,
  approvalTask = false,
  className = '',
  errorMessage = '',
  onRetry,
  events = [],
  state = 'ready',
  task = {},
  truncated = false,
  variant = 'desktop',
  showResponsibility = true,
  compact = false,
  records = null,
}) {
  const historyVisible = useContext(TaskHistoryStepVisibleContext)
  const model = buildWorkflowTaskEventTrailModel({
    approvalTask,
    events,
    task,
  })
  const page = records ? records[records.scope] : { items: events, status: state, truncated }
  const showScope = Boolean(records && (records.flow.status !== 'ready' || records.flow.truncated || records.flow.items.some((event) => isRelatedTaskEvent(event, task))))
  const showSource = showScope && records.scope === 'flow'
  const title = showSource ? '处理记录' : '本任务处理记录'
  const items = records ? buildWorkflowTaskFlowEventItems({ events: page.items, task, scope: records.scope }) : model.items
  const loading = page.status === 'idle' || page.status === 'loading'
  const retry = records?.retry || onRetry
  const summary = <span className="workflow-task-event-trail__count">{recordCount(page, items, showSource)}</span>

  return (
    <React.Fragment key={task.id}>
      <section
        className={[
          'workflow-task-event-trail',
          `workflow-task-event-trail--${variant}`,
          compact ? 'workflow-task-event-trail--compact' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        aria-labelledby={`workflow-task-event-trail-title-${task.id || 'current'}`}
        data-testid="workflow-task-event-trail"
      >
        <div className="workflow-task-event-trail__body">
          <WorkSectionHeading
            className="workflow-task-event-trail__head"
            id={`workflow-task-event-trail-title-${task.id || 'current'}`}
            icon={HistoryOutlined}
            title={title}
            help={showScope ? <WorkflowTaskScopeHelp kind="records" scope={records.scope} /> : null}
          >
            {summary}
            {showScope && (
              <FilterChipGroup
                className="workflow-task-event-trail__scope"
                aria-label="处理记录范围"
                options={[{ label: '含关联任务', value: 'flow' }, { label: '只看本任务', value: 'task' }]}
                value={records.scope}
                onChange={records.changeScope}
              />
            )}
          </WorkSectionHeading>
          {showResponsibility ? (
            <dl
              className="workflow-task-event-trail__responsibility"
              aria-label="当前任务责任"
            >
              {model.responsibilityItems.map((item) => (
                <div key={item.key}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {loading ? (
            <p className="workflow-task-event-trail__state" role="status">
              正在加载{title}…
            </p>
          ) : page.status === 'error' ? (
            <p
              className="workflow-task-event-trail__state workflow-task-event-trail__state--error"
              role="alert"
            >
              {retry ? <>{title}加载失败。<Button className="erp-icon-action" icon={recordActionIcons.reload} type="link" size="small" onClick={retry}>重新读取</Button></> : errorMessage || '本任务处理记录加载失败，请刷新后重试。'}
            </p>
          ) : items.length > 0 ? (
            <>
              <WorkflowTaskEventEntries items={items} variant={variant} label={title} showSource={showSource} />
              {variant === 'mobile' && records ? (
                <MobileListContinuation
                  hasMore={page.truncated}
                  loading={page.loadingMore}
                  error={page.pageError ? '更早记录读取失败，已加载记录仍保留。' : ''}
                  loaded={items.length}
                  showCount={false}
                  onMore={records.loadOlder}
                />
              ) : page.truncated ? (
                <p
                  className="workflow-task-event-trail__state"
                  data-testid="workflow-task-event-trail-truncated"
                  role="status"
                >
                  仅显示最近 {items.length} 条，更早记录未加载。
                  {records ? <Button className="erp-icon-action" icon={page.pageError ? recordActionIcons.reload : recordActionIcons.more} size="small" loading={page.loadingMore} onClick={records.loadOlder}>{page.pageError ? '重试加载更早记录' : '加载更早记录'}</Button> : null}
                </p>
              ) : null}
            </>
          ) : (
            <Empty description={`暂无${title}`} />
          )}
        </div>
      </section>
      {documentProfile && historyVisible && (
        <DocumentStatusHistory type={task.source_type} id={task.source_id} profile={documentProfile} renderSection={documentSection} />
      )}
    </React.Fragment>
  )
}
