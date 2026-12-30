import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Alert, Button, Spin, Tag } from 'antd'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { isReadAccessDenied } from '@/common/consts/errorCodes'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { listBusinessProgressTasks } from '../../api/businessProgressApi.mjs'
import { SelectFilter } from '../business-list/BusinessListLayout.jsx'
import { TaskCopyField } from '../workflow/WorkflowTaskCopy.jsx'
import WorkflowTaskPagination from '../workflow/WorkflowTaskPagination.jsx'
import { getWorkflowTaskOwnerRoleLabel, TASK_BOARD_ROLE_OPTIONS } from '../../utils/workflowTaskBoard.mjs'
import { getWorkflowTaskDisplayName } from '../../utils/processRuntimePresentation.mjs'
import { progressTaskStatus } from '../../utils/businessProgress.mjs'
import './progressRelatedTasks.css'

const statusOptions = [
  { value: 'all', label: '全部任务' },
  { value: 'open', label: '待处理' },
  { value: 'ended', label: '已结束' },
]
const initialQuery = { status: 'all', role: '', size: 20, page: 1 }

function taskVisualState(record, statusMeta) {
  if (statusMeta.color === 'red') return { state: 'blocked', tagColor: 'error' }
  if (statusMeta.color === 'orange') return { state: 'handoff', tagColor: 'warning' }
  if (statusMeta.pending) return { state: 'pending', tagColor: 'blue' }
  if (record.status === 'completed') return { state: 'ended', tagColor: 'success' }
  return { state: 'ended', tagColor: 'default' }
}

function summarizeVisibleTasks({ shown, busy, local, hasMore }) {
  if (!shown || busy) return null
  if (!local || hasMore || shown.rows.length !== shown.total) {
    return { total: shown.total, breakdown: false, pending: 0, blocked: 0, ended: 0 }
  }
  let pending = 0
  let blocked = 0
  let ended = 0
  for (const record of shown.rows) {
    const statusMeta = progressTaskStatus(record)
    if (statusMeta.pending) {
      pending += 1
      if (statusMeta.color === 'red') blocked += 1
    } else {
      ended += 1
    }
  }
  return { total: shown.total, breakdown: shown.total > 0, pending, blocked, ended }
}

export default function ProgressRelatedTasks({ detail, source = detail?.row, mobile, active = true, visible = true, saved, scrollRef, pendingFocus, onRemember, onOpen, refreshKey }) {
  const [query, setQuery] = useState(() => ({ ...initialQuery, ...saved }))
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const cache = useRef(null)
  const deniedPreview = useRef(null)
  const { view, id } = source
  const { status, role, size, page } = query
  const group = JSON.stringify([view, id, status, role, size])
  const initial = status === 'all' && !role && size === 20
  const firstPage = detail ? { rows: detail.sections.tasks, total: detail.task_total } : null
  const previewRoles = new Set((firstPage?.rows || []).map((record) => record.role))
  const roles = !detail || detail.has_more.tasks ? TASK_BOARD_ROLE_OPTIONS : TASK_BOARD_ROLE_OPTIONS.filter((item) => previewRoles.has(item.value))
  const canReusePreview = Boolean(detail) && deniedPreview.current !== detail
  const local = canReusePreview && initial && page === 1
  const current = result && result.detail === detail && result.group === group ? result : null
  const shown = local ? firstPage : (mobile || current?.page === page ? current : null)
  const busy = !local && (!current || current.page !== page) && !current?.error
  const change = (patch) => {
    const next = { ...query, page: 1, ...patch }
    onRemember(next)
    setQuery(next)
    if (!mobile || next.page === 1) scrollRef.current?.scrollTo({ top: 0 })
  }
  const restoreTop = useRef(saved?.scrollTop)
  useLayoutEffect(() => {
    const list = scrollRef.current
    if (!active || busy || !shown || !list) return
    if (restoreTop.current != null) {
      list.scrollTop = restoreTop.current
      restoreTop.current = null
    }
    if (pendingFocus?.current) {
      const trigger = list.querySelector(`[data-progress-task-id="${pendingFocus.current}"]`)
      trigger?.focus({ preventScroll: true })
      if (trigger === document.activeElement) pendingFocus.current = null
    }
  }, [active, busy, shown, scrollRef, pendingFocus])

  useEffect(() => {
    if (!active) return undefined
    if (local) {
      cache.current = null
      return undefined
    }
    const controller = new AbortController()
    const previous = cache.current
    let loaded = mobile && previous && previous.detail === detail && previous.group === group && previous.page <= page ? previous : null
    if (mobile && !loaded && initial && detail && deniedPreview.current !== detail) {
      loaded = { detail, group, page: 1, rows: detail.sections.tasks, total: detail.task_total }
    }
    const load = async () => {
      setResult(loaded ? { ...loaded, error: '' } : null)
      try {
        const start = mobile ? (loaded?.page || 0) + 1 : page
        for (let n = start; n <= page; n++) {
          const batch = await listBusinessProgressTasks({
            view,
            id,
            limit: size,
            offset: (n - 1) * size,
            task_status: status,
            ...(role ? { owner_role_key: role } : {}),
          }, { signal: controller.signal })
          if (controller.signal.aborted) return
          const rows = mobile && loaded
            ? [...new Map([...loaded.rows, ...batch.rows].map((row) => [row.id, row])).values()]
            : batch.rows
          loaded = { detail, group, page: n, rows, total: batch.total }
          cache.current = loaded
          setResult(loaded)
          const last = Math.max(1, Math.ceil(batch.total / size))
          if (page > last && (!mobile || n >= last)) {
            setQuery((previousQuery) => ({ ...previousQuery, page: last }))
            break
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (mobile && isReadAccessDenied(error)) {
          cache.current = null
          deniedPreview.current = detail
          loaded = null
        }
        setResult({ ...loaded, detail, group, error: getActionErrorMessage(error, '读取本单关联任务') })
      }
    }
    load()
    return () => controller.abort()
  }, [active, detail, group, id, initial, local, mobile, page, retry, role, size, status, view, refreshKey])

  const more = mobile && shown && (shown.page || 1) * size < shown.total
  const summary = summarizeVisibleTasks({
    shown,
    busy,
    local,
    hasMore: Boolean(detail?.has_more?.tasks),
  })
  if (!visible) return null
  return (
    <div className="erp-progress-tasks">
      <div className="erp-progress-task-header">
        <div className="erp-progress-task-filters">
          <FilterChipGroup aria-label="本单任务状态" options={statusOptions} value={status} onChange={(value) => change({ status: value })} />
          {(role || roles.length > 1) && (
            <div className="erp-progress-task-role-filter">
              {roles.length <= 4 ? (
                <FilterChipGroup
                  label="负责岗位"
                  labelPlacement="inline"
                  allowClear
                  emptyValue=""
                  aria-label="筛选负责岗位"
                  options={roles}
                  value={role}
                  onChange={(value) => change({ role: value || '' })}
                />
              ) : (
                <div className="erp-filter-field erp-filter-field--inline">
                  <span className="erp-filter-field__label">负责岗位</span>
                  <SelectFilter
                    inline
                    aria-label="筛选负责岗位"
                    placeholder="全部岗位"
                    options={roles}
                    showSearch
                    value={role || undefined}
                    onChange={(value) => change({ role: value || '' })}
                  />
                </div>
              )}
            </div>
          )}
        </div>
        {(detail || summary) && (
          <div className="erp-progress-task-meta-bar">
            {detail && (
              <p className="erp-progress-hint erp-progress-task-scope">
                仅显示当前账号可见的关联任务。任务完成不代表已经生产、入库或出货。
              </p>
            )}
            {summary && (
              <div className="erp-progress-task-summary" aria-label="本单任务统计">
                {summary.breakdown && (
                  <>
                    <span className="erp-progress-task-summary__item">
                      待处理 {summary.pending}
                      {summary.blocked > 0 && (
                        <>
                          （<span className="erp-progress-task-summary__blocked">含受阻 {summary.blocked}</span>）
                        </>
                      )}
                    </span>
                    <span className="erp-progress-task-summary__sep" aria-hidden="true">·</span>
                    <span className="erp-progress-task-summary__item">已结束 {summary.ended}</span>
                    <span className="erp-progress-task-summary__sep" aria-hidden="true">·</span>
                  </>
                )}
                <span className="erp-progress-task-summary__total">共 {summary.total} 条</span>
              </div>
            )}
          </div>
        )}
      </div>
      {current?.error && !local && (!mobile || !shown?.rows?.length) && (
        <Alert
          className="erp-progress-task-alert"
          type="error"
          showIcon
          message={current.error}
          action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => setRetry((n) => n + 1)}>重新读取</Button>}
        />
      )}
      {shown?.rows?.length > 0 && (
        <div className="erp-progress-task-list">
          {shown.rows.map((record) => {
            const statusMeta = progressTaskStatus(record)
            const { state, tagColor } = taskVisualState(record, statusMeta)
            const roleLabel = getWorkflowTaskOwnerRoleLabel({ owner_role_key: record.role })
            const assigned = Boolean(record.owner && record.owner.trim())
            return (
              <article
                className="erp-progress-record erp-progress-task-record"
                data-task-state={state}
                key={record.id}
              >
                <div className="erp-progress-record-main">
                  <div className="erp-progress-task-heading">
                    <Tag color={tagColor} className="erp-progress-task-status">{statusMeta.label}</Tag>
                    <strong className="erp-progress-task-title">
                      {getWorkflowTaskDisplayName({ task_name: record.label, task_group: record.task_group })}
                    </strong>
                  </div>
                  {record.note && (
                    <p className={state === 'blocked' ? 'erp-progress-task-note erp-progress-danger' : 'erp-progress-task-note'}>
                      {record.note}
                    </p>
                  )}
                  <div className="erp-progress-task-details">
                    <span className="erp-progress-task-assignee">
                      <span className="erp-progress-task-role">{roleLabel}</span>
                      <span className={assigned ? 'erp-progress-task-owner' : 'erp-progress-task-owner is-unassigned'}>
                        {assigned ? record.owner : '未分配办理人'}
                      </span>
                    </span>
                    {record.date && (
                      <span className="erp-progress-task-date">
                        <span className="erp-progress-task-meta-label">日期</span>
                        <span>{record.date}</span>
                      </span>
                    )}
                    {record.number && (
                      <span className="erp-progress-task-number">
                        <TaskCopyField value={record.number} label="任务编号" failureMessage="复制失败，请选中编号手动复制">
                          {record.number}
                        </TaskCopyField>
                      </span>
                    )}
                  </div>
                </div>
                {onOpen && (
                  <div className="erp-progress-record-actions">
                    <Button
                      className="erp-icon-action erp-progress-task-open"
                      icon={recordActionIcons.openSource}
                      type={mobile || statusMeta.pending ? 'default' : 'text'}
                      size={mobile ? 'middle' : 'small'}
                      data-progress-task-id={record.id}
                      aria-label={`打开任务详情 ${record.number || record.label}`}
                      onClick={() => onOpen(record, { ...query, scrollTop: scrollRef.current?.scrollTop || 0 })}
                    >
                      打开任务详情
                    </Button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
      {busy && (!mobile || !shown?.rows?.length) && (
        <div className="erp-progress-task-loading">
          <Spin aria-label="正在读取本单任务" />
        </div>
      )}
      {shown?.total === 0 && !busy && <Empty description="暂无可见记录" />}
      {mobile ? shown?.rows?.length > 0 && <MobileListContinuation
        active={active}
        scrollRef={scrollRef}
        hasMore={more}
        loading={busy}
        error={current?.error}
        loaded={shown.rows.length}
        total={shown.total}
        batchSize={size}
        unit="条任务"
        onMore={() => change({ page: page + 1 })}
        onRetry={() => setRetry((n) => n + 1)}
      /> :
        shown?.total > 0 && <WorkflowTaskPagination
          current={page}
          pageSize={size}
          total={shown.total}
          recordLabel="本单任务"
          onChange={(nextPage, nextSize) => change({ size: nextSize, page: nextPage })}
        />}
    </div>
  )
}
