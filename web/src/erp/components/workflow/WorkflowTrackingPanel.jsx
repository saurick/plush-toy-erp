import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Alert, Button, Spin } from 'antd'
import { TableOutlined, VerticalRightOutlined } from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SearchMatch from '@/common/components/SearchMatch'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented.jsx'
import Table from '@/common/components/table/AppTable.jsx'
import ProductAttachmentThumbnail from '../media/ProductAttachmentThumbnail.jsx'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { BusinessOperationPanel, BusinessSearchInput, SelectFilter } from '../business-list/BusinessListLayout.jsx'
import { DateRangeFilter } from '../business-list/BusinessDateInputs.jsx'
import { clearTrackingSource, clearTrackingSelection, clearTrackingFilters, readTrackingFilters, writeTrackingFilters, readTrackingPagination, writeTrackingPagination, TRACKING_SCOPE_OPTIONS, TRACKING_STATUS_OPTIONS, TRACKING_ROLE_OPTIONS, TRACKING_SOURCE_OPTIONS } from '../../utils/workflowTrackingFilters.mjs'
import { listWorkflowTracking } from '../../api/workflowApi.mjs'
import { formatWorkflowTaskEventTime } from '../../utils/workflowTaskEventPresentation.mjs'
import { WORKFLOW_TASKS_CHANGED } from '../../utils/workflowTaskChanges.mjs'
import { openWorkflowTaskRow } from '../../utils/workflowTaskEntry.mjs'
import { getWorkflowTaskIdentityPresentation } from '../../utils/workflowTaskIdentity.mjs'
import BusinessStatusFilter from '../business-list/BusinessStatusFilter.jsx'
import { applyBusinessServerColumnSorters, readBusinessServerTableSort } from '../../utils/moduleTableColumns.mjs'
import { resolveBusinessStatusCounts } from '../../utils/businessStatusCounts.mjs'
import WorkflowTrackingDrawer, { WorkflowTrackingDetailPane } from './WorkflowTrackingDrawer.jsx'
import { trackingEntryLabel, WorkflowTrackingProgress } from './WorkflowTrackingListItem.jsx'
import { WorkflowTaskSource } from './WorkflowTaskCopy.jsx'
import { WorkflowTrackingAttentionFilter } from './WorkflowTrackingQuickFilters.jsx'
import WorkflowTaskPagination from './WorkflowTaskPagination.jsx'
import { isWorkflowTrackingKind, trackingTitle, trackingStatus, trackingStatusColor, MATERIAL_REVIEW_TRACKING_KIND } from '../../utils/workflowTracking.mjs'
import SplitDivider, { useSplitWidth } from '@/common/components/layout/SplitDivider.jsx'
import './workflowTracking.css'

const sortFields = { started_at: 'started_at' }
const SPLIT_MIN_WIDTH = 930
const DIVIDER_WIDTH = 12
const DETAIL_MIN = 480
const entryKey = (entry) => entry ? `${entry.kind}:${entry.id}` : ''

export default function WorkflowTrackingPanel({ scope, recordType, queryActions, profile, sessionKey, refreshKey, onOpenTask, onScopeChange, taskHandlingOpen = false, toolbarContainer = null }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [result, setResult] = useState(null)
  const [reload, setReload] = useState(0)
  const [panelWidth, setPanelWidth] = useState(0)
  const [inspection, setInspection] = useState(null)
  const [listOnly, setListOnly] = useState(false)
  const wide = panelWidth >= SPLIT_MIN_WIDTH
  const split = wide && !listOnly
  const listWidth = useSplitWidth({
    storageKey: 'plush_erp_tracking_list_width',
    initial: Math.round((panelWidth - DIVIDER_WIDTH) * 0.55),
    min: 430,
    max: panelWidth - DIVIDER_WIDTH - DETAIL_MIN,
  })
  const listID = useId()
  const panelRef = useRef(null)
  const listRef = useRef(null)
  const returnScroll = useRef(null)
  const paneID = useId()
  const pageScrollScope = useRef(null)
  const returnEntry = useRef('')
  const drawerOpen = useRef(false)
  const filterScope = scope
  const isTask = recordType === 'task'
  const recordLabel = isTask ? '任务记录' : '流程记录'
  const keyword = searchParams.get(`track_search_${filterScope}`) || ''
  const sourceType = searchParams.get('track_source_type') || ''
  const sourceID = Number(searchParams.get('track_source_id'))
  const source = sourceType && Number.isSafeInteger(sourceID) && sourceID > 0
    ? { source_type: sourceType, source_id: sourceID } : {}
  const filters = readTrackingFilters(searchParams, filterScope)
  const sortKey = `track_sort_${filterScope}`
  const requestedSort = searchParams.get(sortKey)
  const direction = ['asc', 'desc'].includes(requestedSort) ? requestedSort : ''
  const { page: pageNumber, pageSize } = readTrackingPagination(searchParams, filterScope)
  const changeFilters = (changes) => {
    pageScrollScope.current = filterScope
    setSearchParams((current) => clearTrackingSelection(writeTrackingFilters(current, filterScope, changes)), { replace: true })
  }
  const changePage = (number, size) => {
    if (number === pageNumber && size === pageSize) return
    pageScrollScope.current = filterScope
    setSearchParams((current) => clearTrackingSelection(writeTrackingPagination(current, filterScope, number, size)), { replace: true })
  }
  const changeSort = (_pagination, _filters, sorter, extra) => {
    if (extra.action !== 'sort') return
    const sort = readBusinessServerTableSort(sorter, sortFields)
    pageScrollScope.current = filterScope
    setSearchParams((current) => {
      const next = clearTrackingSelection(writeTrackingPagination(current, filterScope, 1, pageSize))
      if (sort) next.set(sortKey, sort.sort_direction)
      else next.delete(sortKey)
      return next
    }, { replace: true })
  }
  const hasFilters = Boolean(keyword || Object.values(filters).some(Boolean))
  const completed = filters.status === 'completed'
  const filtersKey = JSON.stringify({ scope, record_type: recordType, keyword, ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), ...source, limit: pageSize })
  const listKey = JSON.stringify([filtersKey, sessionKey])
  const paramsKey = JSON.stringify({ ...JSON.parse(filtersKey), ...(direction ? { sort_direction: direction } : {}), offset: (pageNumber - 1) * pageSize })
  const key = JSON.stringify([paramsKey, sessionKey, refreshKey, reload])
  const search = {
    resetKey: filterScope,
    value: keyword,
    onSearch: (value) => changeFilters({ search: value }),
  }
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return undefined
    const measure = () => setPanelWidth(panel.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const refresh = () => setReload((value) => value + 1)
    window.addEventListener(WORKFLOW_TASKS_CHANGED, refresh)
    return () => window.removeEventListener(WORKFLOW_TASKS_CHANGED, refresh)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    listWorkflowTracking(JSON.parse(paramsKey), { signal: controller.signal }).then(
      (page) => { if (!controller.signal.aborted) setResult({ key, listKey, paramsKey, page, total: page.total }) },
      () => { if (!controller.signal.aborted) setResult((previous) => ({ key, listKey, error: true, total: previous?.listKey === listKey ? previous.total : 0 })) }
    )
    return () => controller.abort()
  }, [key, listKey, paramsKey])
  const current = result?.key === key ? result : null
  const page = result?.listKey === listKey && result.paramsKey === paramsKey ? result.page : undefined
  const total = result?.listKey === listKey ? result.total : 0
  const lastPage = Math.max(1, Math.ceil(total / pageSize))
  const outOfRange = Boolean(current?.page && pageNumber > lastPage)
  useEffect(() => {
    if (outOfRange) setSearchParams((params) => writeTrackingPagination(params, filterScope, lastPage, pageSize), { replace: true })
  }, [outOfRange, lastPage, pageSize, filterScope, setSearchParams])
  useLayoutEffect(() => {
    if (!page || outOfRange) return
    if (pageScrollScope.current === filterScope) {
      if (split && listRef.current) listRef.current.scrollTop = 0
      else listRef.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
    }
    pageScrollScope.current = null
  }, [page, outOfRange, filterScope, split])
  const select = (entry) => {
    setListOnly(wide && !entry)
    const next = new URLSearchParams(searchParams)
    if (entry) { next.set('track_kind', entry.kind); next.set('track_id', String(entry.id)) }
    else clearTrackingSelection(next)
    setSearchParams(next, { replace: true })
  }
  const selectedKind = searchParams.get('track_kind')
  const selectedID = Number(searchParams.get('track_id'))
  const selected = isWorkflowTrackingKind(selectedKind) && Number.isSafeInteger(selectedID) && selectedID > 0
    ? { kind: selectedKind, id: selectedID } : null
  const preview = selected || (split && !outOfRange ? page?.items[0] : null)
  const selectedKey = entryKey(preview)
  // 办理栏打开时分栏可能改为单栏。节点选择跟随事项身份，不能跟随展示容器。
  const inspectionKey = JSON.stringify([sessionKey, selectedKey])
  const journey = {
    journeyStep: inspection?.key === inspectionKey ? inspection.step : null,
    onJourneyStepChange: (step) => setInspection({ key: inspectionKey, step }),
  }
  useLayoutEffect(() => {
    // 办理栏展开时清单可能暂时不再独立滚动。只有原查询恢复分栏后才能回填位置。
    const saved = returnScroll.current
    if (!saved || taskHandlingOpen) return
    if (saved.listKey !== listKey || saved.paramsKey !== paramsKey || saved.entry !== selectedKey) {
      returnScroll.current = null
    } else if (split && page && listRef.current) {
      listRef.current.scrollTop = saved.top
      returnScroll.current = null
    }
  }, [taskHandlingOpen, split, page, listKey, paramsKey, selectedKey])
  if (preview) returnEntry.current = selectedKey
  drawerOpen.current = Boolean(!split && selected) || taskHandlingOpen
  const restoreEntryFocus = () => {
    // Ant Design restores the most recent drawer trigger. After a round trip
    // through handling, that trigger can be hidden; return to the original row.
    queueMicrotask(() => {
      if (drawerOpen.current) return
      const entry = panelRef.current?.querySelector(`[data-tracking-entry="${returnEntry.current}"]`)
      const target = entry || toolbarContainer?.querySelector('input') || panelRef.current?.querySelector('input')
      target?.focus({ preventScroll: true })
    })
  }
  const openTask = onOpenTask ? (task) => {
    if (split && listRef.current) {
      returnScroll.current = { listKey, paramsKey, entry: selectedKey, top: listRef.current.scrollTop }
    }
    if (!selected && preview) select(preview)
    onOpenTask(task)
  } : undefined
  const loading = !current || outOfRange
  const emptyText = hasFilters || source.source_id ? '当前筛选下没有匹配记录' : `暂无${scope === 'started' ? '你发起的' : scope === 'participated' ? '你参与的' : '可查看的'}${recordLabel}`
  const scopeSwitch = onScopeChange ? (
    <SlidingSegmented aria-label="跟踪范围" options={TRACKING_SCOPE_OPTIONS} value={scope} onChange={onScopeChange} />
  ) : null
  const controls = (
    <div className="erp-workflow-tracking-controls" data-page-table-toolbar={toolbarContainer ? undefined : true}>
      <BusinessOperationPanel
        compact
        contentSwitch={queryActions || scopeSwitch}
        viewSwitch={queryActions && scopeSwitch}
        commandSummary={(
          <div className="erp-workflow-tracking-quick">
            <BusinessStatusFilter aria-label="流转状态" allLabel="全部" value={filters.status} options={TRACKING_STATUS_OPTIONS} counts={resolveBusinessStatusCounts(page)} loading={!current} onChange={(status) => changeFilters({ status })} />
            <WorkflowTrackingAttentionFilter value={filters.attention} disabled={completed} onChange={(attention) => changeFilters({ attention })} />
          </div>
        )}
        activeFilterCount={[filters.owner_role_key, !source.source_id && filters.source_type, filters.date_from || filters.date_to].filter(Boolean).length}
        onClearFilters={() => {
          pageScrollScope.current = filterScope
          setSearchParams((current) => clearTrackingSelection(clearTrackingFilters(current, filterScope)), { replace: true })
        }}
        filters={(
          <>
            <BusinessSearchInput placeholder="搜单号、任务、产品" searchHint="可搜索：单号、任务、产品、款号" aria-label="单号 / 任务 / 产品 / 款号" {...search} />
            <SelectFilter aria-label="当前岗位" value={filters.owner_role_key} disabled={completed} options={TRACKING_ROLE_OPTIONS} onChange={(owner_role_key) => changeFilters({ owner_role_key })} />
            {!source.source_id ? <SelectFilter aria-label="单据类型" value={filters.source_type} options={TRACKING_SOURCE_OPTIONS} onChange={(source_type) => changeFilters({ source_type })} /> : null}
            <DateRangeFilter
              options={[{ value: 'started_at', label: '发起时间' }]}
              value="started_at"
              startValue={filters.date_from}
              endValue={filters.date_to}
              onRangeChange={(date_from, date_to) => changeFilters({ date_from, date_to })}
            />
          </>
        )}
        actions={wide || source.source_id ? (
          <>
            {wide && <ToolbarButton icon={split ? <TableOutlined aria-hidden="true" /> : <VerticalRightOutlined aria-hidden="true" />} onClick={() => setListOnly(split)}>{split ? '清单' : '分栏'}</ToolbarButton>}
            {source.source_id && (
              <Button
                className="erp-icon-action"
                icon={recordActionIcons.close}
                onClick={() => {
                  const next = clearTrackingSource(searchParams)
                  pageScrollScope.current = filterScope
                  setSearchParams(next)
                }}
              >
                清除单据范围
              </Button>
            )}
          </>
        ) : null}
      />
    </div>
  )
  return (
    <div ref={panelRef} className="erp-workflow-tracking-panel" data-layout={split ? 'split' : 'list'}>
      {toolbarContainer ? createPortal(controls, toolbarContainer) : controls}
      <div
        className="erp-workflow-tracking-layout"
        style={{ '--app-split-width': `${listWidth.value}px`, '--tracking-divider-width': `${DIVIDER_WIDTH}px` }}
      >
        <section id={listID} className="erp-workflow-tracking-list" aria-label={recordLabel} aria-busy={loading}>
          <div className="erp-workflow-tracking-list-body" ref={listRef}>
            {current?.error ? <Alert type="error" showIcon message={isTask ? '任务进度加载失败' : '流程进度加载失败'} action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => setReload((value) => value + 1)}>重新读取</Button>} /> : !page || outOfRange ? (
              <Spin tip="正在读取流转记录"><div className="erp-workflow-tracking-loading" /></Spin>
            ) : page.items.length ? (
              <Table
                size="middle"
                scrollToolbar
                pagination={false}
                onChange={changeSort}
                rowKey={entryKey}
                dataSource={page.items}
                tableLayout="fixed"
                scroll={{ x: 560 }}
                sticky={split ? { getContainer: () => listRef.current } : false}
                onRow={(entry) => ({
                  className: 'erp-workflow-tracking-entry',
                  'data-selected': entryKey(entry) === selectedKey || undefined,
                  onClick: (event) => openWorkflowTaskRow(event, () => select(entry)),
                })}
                columns={applyBusinessServerColumnSorters([
                  {
                    key: 'subject',
                    title: isTask ? '任务与单据' : '流程与单据',
                    align: 'left',
                    width: '45%',
                    render: (_, entry) => {
                      const { first, imageItem, compactCountLabel } = getWorkflowTaskIdentityPresentation(entry, keyword)
                      const kind = entry.kind === MATERIAL_REVIEW_TRACKING_KIND ? '用料审批' : ''
                      return (
                        <div className="erp-workflow-tracking-entry-row">
                          {imageItem ? <ProductAttachmentThumbnail item={imageItem} /> : null}
                          <div className="erp-workbench-task-cell">
                            <button
                              data-business-cell-interaction="identity"
                              type="button"
                              className="erp-task-title-entry erp-task-title-entry--compact"
                              data-task-entry
                              data-tracking-entry={entryKey(entry)}
                              aria-current={entryKey(entry) === selectedKey || undefined}
                              aria-controls={split ? paneID : undefined}
                              aria-haspopup={wide ? undefined : 'dialog'}
                              aria-label={trackingEntryLabel(entry)}
                              onClick={(event) => {
                                event.currentTarget.focus({ preventScroll: true })
                                select(entry)
                              }}
                            >
                              <span><SearchMatch>{trackingTitle(entry)}</SearchMatch></span>{recordActionIcons.view}
                            </button>
                            <span className="erp-workflow-tracking-subject">
                              <SearchMatch>{[kind, first?.name || first?.code, compactCountLabel].filter(Boolean).join(' · ')}</SearchMatch>
                            </span>
                            <span className="erp-workflow-tracking-document"><WorkflowTaskSource task={entry} showUnavailable={false} /></span>
                          </div>
                        </div>
                      )
                    },
                  },
                  {
                    key: 'progress',
                    title: isTask ? '当前负责' : '当前进度',
                    align: 'left',
                    render: (_, entry) => <WorkflowTrackingProgress entry={entry} concise />,
                  },
                  {
                    dataIndex: 'started_at',
                    title: '发起时间',
                    width: 110,
                    align: 'left',
                    render: (value) => (
                      <time className="erp-workflow-tracking-started-at" title={formatWorkflowTaskEventTime(value)}>
                        {formatWorkflowTaskEventTime(value).replace(/:\d{2}$/u, '')}
                      </time>
                    ),
                  },
                  {
                    key: 'status',
                    title: '状态',
                    align: 'left',
                    width: 94,
                    render: (_, entry) => <BusinessStatusTag color={trackingStatusColor(entry)}>{trackingStatus(entry)}</BusinessStatusTag>,
                  },
                ], sortFields, direction ? { sort_by: 'started_at', sort_direction: direction } : null)}
              />
            ) : <Empty description={emptyText} />}
          </div>
          <WorkflowTaskPagination
            total={total}
            current={outOfRange ? lastPage : pageNumber}
            pageSize={pageSize}
            loading={loading}
            error={Boolean(current?.error)}
            onChange={changePage}
            recordLabel="流转记录"
            unit="条"
          />
        </section>
        {split && <SplitDivider size={listWidth} label="调整流转记录列表宽度" controls={listID} />}
        {split ? (
          <WorkflowTrackingDetailPane
            inWorkspace
            {...journey}
            profile={profile}
            paneID={paneID}
            trackingRef={preview}
            onOpenTask={openTask}
            refreshKey={key}
            suspended={taskHandlingOpen}
            overview={<Empty description={loading ? '正在读取流转记录' : isTask ? '暂无可预览的任务' : '暂无可预览的流程'} />}
          />
        ) : (
          <WorkflowTrackingDrawer
            inWorkspace
            {...journey}
            profile={profile}
            trackingRef={selected}
            open={Boolean(!wide && selected && !taskHandlingOpen)}
            suspended={taskHandlingOpen}
            onClose={() => select(null)}
            onOpenTask={openTask}
            onAfterClose={restoreEntryFocus}
            refreshKey={key}
          />
        )}
      </div>
    </div>
  )
}
