import React, { useEffect, useState } from 'react'
import { Alert, Button } from 'antd'
import { ApartmentOutlined, CarOutlined, ProfileOutlined } from '@ant-design/icons'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { openWorkflowTaskRow } from '../../utils/workflowTaskEntry.mjs'
import { WorkCenterPaginationPolicy } from '../../../common/consts/policies.generated.mjs'
import { getRoleDisplayName } from '../../utils/roleKeys.mjs'
import { TRACKING_SOURCE_OPTIONS } from '../../utils/workflowTrackingFilters.mjs'
import { getWorkflowTracking, listWorkflowTracking } from '../../api/workflowApi.mjs'
import { buildWorkflowTaskProgress, supportsWorkflowBusinessChain } from '../../utils/workflowBusinessChain.mjs'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import MaterialCheck from '../sales-orders/MaterialCheck.jsx'
import useWorkflowProgressScope from './useWorkflowProgressScope.js'
import { WorkflowTaskSource } from './WorkflowTaskCopy.jsx'
import WorkflowTaskRouteTag from './WorkflowTaskRouteTag.jsx'
import { effectiveSessionAllowsPage } from '../../utils/adminProfileSync.mjs'
import { SalesDeliveryContent } from '../sales-orders/SalesDeliveryWorkspace.jsx'
import { useSalesDeliveryWorkspace } from '../sales-orders/useSalesDeliveryWorkspace.js'
import { progressBoardAccess } from '../../utils/progressBoardAccess.mjs'
import { listEngineeringMaterialRequests, getEngineeringMaterialRequest } from '../../api/masterDataOrderApi.mjs'
import { canListEngineeringMaterial, ENGINEERING_MATERIAL_STATUS } from '../../utils/engineeringMaterialTask.mjs'
import { buildTrackingCurrentProgress, MATERIAL_REVIEW_TRACKING_KIND, trackingStatus, trackingStatusColor, trackingTitle } from '../../utils/workflowTracking.mjs'
import { formatWorkflowTaskEventTime, presentWorkflowTaskEvent } from '../../utils/workflowTaskEventPresentation.mjs'
import { materialSummaryTotals, formatMaterialQuantity } from '../../utils/engineeringMaterialSummary.mjs'

// 单号仅用来缩小候选范围。先命中本次申请，再按销售订单 ID 筛选其他送审记录。
async function materialRounds(summary, signal) {
  const candidates = []
  const ids = new Set()
  let total
  for (let page = 1; !signal.aborted; page++) {
    const result = await listEngineeringMaterialRequests({ keyword: summary.source_no, page, limit: 100 }, { signal })
    if (!Number.isSafeInteger(result?.total) || result.total < 0 || (total != null && result.total !== total) ||
        !Array.isArray(result.items) || result.items.length !== Math.min(100, result.total - ids.size)) throw new Error('申请清单有变化')
    total = result.total
    for (const item of result.items) {
      if (!Number.isSafeInteger(item.id) || item.id <= 0 || ids.has(item.id)) throw new Error('申请身份无法核对')
      ids.add(item.id)
      if (item.order_no === summary.source_no) candidates.push(item)
    }
    if (ids.size >= total) break
  }
  if (signal.aborted) return
  const anchor = candidates.find((item) => item.id === summary.id)
  if (!anchor || !Number.isSafeInteger(anchor.sales_order_id) || anchor.sales_order_id <= 0) throw new Error('找不到对应申请')
  const request = await getEngineeringMaterialRequest({ sales_order_id: anchor.sales_order_id, request_id: anchor.id, preview: false }, { signal })
  if (request?.id !== anchor.id || request.sales_order_id !== anchor.sales_order_id || !Array.isArray(request.items)) throw new Error('用料依据无法核对')
  const rows = candidates.filter((item) => item.sales_order_id === anchor.sales_order_id)
    .sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at) || a.id - b.id)
  return { rows, request, position: rows.indexOf(anchor) }
}

function MaterialRounds({ summary }) {
  const [round, setRound] = useState(null)
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    materialRounds(summary, controller.signal).then(
      (value) => { if (!controller.signal.aborted) setResult({ summary, retry, value }) },
      () => { if (!controller.signal.aborted) setResult({ summary, retry, failed: true }) }
    )
    return () => controller.abort()
  }, [summary, retry])
  if (result?.summary !== summary || result.retry !== retry) return <span role="status">正在核对送审资料…</span>
  if (result.failed) return <p role="alert">本次用料与其他申请暂时无法核对。<Button className="erp-icon-action" icon={recordActionIcons.reload} type="link" onClick={() => setRetry((v) => v + 1)}>重新读取</Button></p>
  const { rows, position, request } = result.value
  const totals = materialSummaryTotals(request.items)
  return (
    <section className="erp-workflow-tracking-rounds" aria-label="同单用料申请">
      <WorkSectionHeading flat icon={ProfileOutlined} title={<>第 {position + 1} 次送审 · {request.items.length} 种材料</>} />
      <p>送审用量 {totals.units.map((unit) => `${formatMaterialQuantity(unit.quantity)} ${unit.name}`).join('、')}</p>
      {[position - 1, position + 1].map((n) => {
        const row = rows[n]
        return row && (
          <Button icon={n < position ? recordActionIcons.back : recordActionIcons.openSource} className="erp-workflow-tracking-round-link" type="link" key={row.id} aria-pressed={round === row.id} onClick={() => setRound(row.id)}>
            {n < position ? '上次申请' : '下次申请'} · {ENGINEERING_MATERIAL_STATUS[row.status] || '状态待核对'} · {formatWorkflowTaskEventTime(Math.floor(Date.parse(row.submitted_at) / 1000))}
          </Button>
        )
      })}
      {round && <RelatedSummary key={round} entry={{ kind: MATERIAL_REVIEW_TRACKING_KIND, id: round }} />}
      <MaterialCheck request={request} />
    </section>
  )
}

function RelatedSummary({ entry }) {
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const { id, kind } = entry
  useEffect(() => {
    const controller = new AbortController()
    getWorkflowTracking({ kind, id }, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ data }) },
      (error) => { if (!controller.signal.aborted) setResult({ denied: isSourceActionPermissionDenied(error) }) }
    )
    return () => controller.abort()
  }, [kind, id, retry])
  if (!result) return <p role="status">正在读取关联事项…</p>
  if (result.denied) return <p role="status">当前账号无权查看该事项。</p>
  if (!result.data) return <Alert type="error" message="关联事项暂时无法读取" action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => { setResult(null); setRetry(retry + 1) }}>重试</Button>} />
  const { summary, events } = result.data
  const event = events[0] && presentWorkflowTaskEvent(events[0])
  return (
    <section aria-label="所选关联事项" className="tracking-reading__selection">
      <strong>{trackingTitle(summary)} · {trackingStatus(summary)}</strong>
      <WorkflowTaskSource task={summary} />
      {buildTrackingCurrentProgress(result.data).map((step) => (
        <p key={step.key}>{[step.label, step.statusLabel, step.reason || (!step.blocked && step.nextStep)].filter(Boolean).join(' · ')}</p>
      ))}
      {event && <p>{[event.label, event.actorLabel, event.timeLabel, event.reason].filter(Boolean).join(' · ')}</p>}
    </section>
  )
}

function RelatedRows({ summary, direct }) {
  const [selected, setSelected] = useState('')
  const [request, setRequest] = useState({ offset: 0 })
  const [page, setPage] = useState(null)
  const { source_type, source_id } = summary
  const enabled = TRACKING_SOURCE_OPTIONS.some(({ value }) => value && value === source_type)
  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    listWorkflowTracking({ scope: 'visible', source_type, source_id, limit: WorkCenterPaginationPolicy.defaultPageSize, offset: request.offset }, { signal: controller.signal }).then(
      (data) => {
        if (controller.signal.aborted) return
        setPage((old) => ({ request, items: [...(request.offset ? old.items : []), ...data.items], next: data.offset + data.items.length, total: data.total }))
      },
      (error) => {
        if (controller.signal.aborted) return
        setPage((old) => isSourceActionPermissionDenied(error)
          ? { request, denied: true, items: [] }
          : { ...old, request, failed: true, items: old?.items || [] })
      }
    )
    return () => controller.abort()
  }, [request, enabled, source_type, source_id])
  if (page?.denied) return <Empty variant="inline" state="denied" description="当前账号无权查看同单事项" />
  const busy = enabled && page?.request !== request
  const rows = new Map()
  for (const item of direct?.items || []) {
    if (item.current) continue
    rows.set(`task:${item.id}`, {
      label: item.name,
      relation: '直接关联',
      owner: item.completed_at ? '' : [item.roleLabel, item.personLabel].filter(Boolean).join(' · '),
      completedAt: item.completed_at,
      status: item.statusLabel,
      task: item,
      routeTasks: [item],
    })
  }
  for (const entry of page?.items || []) {
    if (entry.kind === summary.kind && entry.id === summary.id) continue
    const key = `${entry.kind}:${entry.id}`
    const owner = entry.current_tasks.map((task) => [getRoleDisplayName(task.owner_role_key), task.assignee_name].filter(Boolean).join(' · ')).join('、')
    rows.set(key, {
      entry,
      label: trackingTitle(entry),
      relation: rows.get(key)?.task ? '直接关联 · 同单' : '同单',
      routeTasks: rows.get(key)?.routeTasks ?? entry.current_tasks,
      owner,
      completedAt: entry.completed_at,
      status: <BusinessStatusTag color={trackingStatusColor(entry)}>{trackingStatus(entry)}</BusinessStatusTag>,
    })
  }
  const chosen = rows.get(selected)
  return (
    <section aria-label="同单及关联事项">
      <WorkSectionHeading flat icon={ApartmentOutlined} title="关联事项">
        <span className="erp-workflow-tracking-meta">{rows.size ? `已显示 ${rows.size} 项` : ''}</span>
      </WorkSectionHeading>
      {rows.size > 0 && (
        <AppReadTable className="tracking-reading__table">
          <thead><tr><th>事项与关系</th><th>当前负责</th><th>结束时间</th><th>状态</th></tr></thead>
          <tbody>
            {Array.from(rows, ([key, row]) => (
              <tr key={key} aria-selected={key === selected} data-row-action onClick={(event) => openWorkflowTaskRow(event, () => setSelected(key))}>
                <td>
                  <button data-business-cell-interaction="task-identity" type="button" className="erp-task-title-entry erp-task-title-entry--compact" aria-pressed={key === selected} onClick={() => setSelected(key)}><span>{row.label}</span>{recordActionIcons.view}</button>
                  <small>{row.relation}</small>
                  {row.routeTasks.map((item) => (
                    <WorkflowTaskRouteTag key={item.task_id ?? item.id} task={item} showCritical={false} />
                  ))}
                </td>
                <td>{row.owner || '—'}</td>
                <td>{row.completedAt ? formatWorkflowTaskEventTime(row.completedAt) : '—'}</td>
                <td>{row.status}</td>
              </tr>
            ))}
          </tbody>
        </AppReadTable>
      )}
      {busy || direct?.busy ? <p role="status">正在读取关联事项…</p> : null}
      {!rows.size && !busy && !direct?.busy && !page?.failed && !direct?.error && <Empty variant="inline" description="暂无其他可见事项" />}
      {page?.failed && <Alert type="error" message="同单事项读取失败" action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => setRequest({ ...request })}>重试</Button>} />}
      {!busy && !page?.failed && page?.next < page?.total && <Button className="erp-icon-action" icon={recordActionIcons.more} onClick={() => setRequest({ offset: page.next })}>加载更多同单事项</Button>}
      {direct?.error && <Alert type="error" message="直接关联任务读取失败" action={<Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={direct.next}>重试</Button>} />}
      {direct?.truncated && !direct.error && <Button className="erp-icon-action" icon={recordActionIcons.more} loading={direct.busy} onClick={direct.next}>加载更多关联任务</Button>}
      {chosen?.entry && <RelatedSummary key={selected} entry={chosen.entry} />}
      {chosen?.task && (
        <section aria-label="所选关联事项" className="tracking-reading__selection">
          <strong>{chosen.label} · {chosen.status}</strong>
          <WorkflowTaskSource task={chosen.task} />
          <span>{[chosen.task.discovery?.path, chosen.task.batch_no, chosen.task.blocked_reason].filter(Boolean).join(' · ')}</span>
        </section>
      )}
    </section>
  )
}

function TaskRelations({ summary }) {
  const sequence = React.useRef(0)
  const [unavailable, setUnavailable] = useState(null)
  const scope = useWorkflowProgressScope({
    identity: `task:${summary.id}`, taskID: summary.id, view: 'task', readSequence: sequence, onUnavailable: setUnavailable,
  })
  if (unavailable) return <Empty variant="inline" description="当前任务的关联内容暂不可查看" />
  const { tasks } = buildWorkflowTaskProgress({ taskItems: scope.items, anchor: summary })
  return <RelatedRows summary={summary} direct={{ ...scope, items: tasks }} />
}

export function TrackingDelivery({ summary, profile }) {
  const orderID = summary.source_id
  const visible = summary.source_type === 'sales_order' && Number.isSafeInteger(orderID) && orderID > 0 &&
    profile && progressBoardAccess(profile).sales &&
    effectiveSessionAllowsPage(profile, 'business-dashboard', { isLocalDev: false, isSuperAdmin: profile.is_super_admin === true })
  const workspace = useSalesDeliveryWorkspace(profile, Boolean(visible))
  const { enabled, openProgress } = workspace
  useEffect(() => {
    if (enabled) openProgress(orderID)
  }, [enabled, openProgress, orderID])
  if (!enabled || workspace.frame?.orderID !== orderID) return null
  return (
    <section aria-label="订单交付">
      <WorkSectionHeading flat icon={CarOutlined} title="订单交付" />
      <SalesDeliveryContent workspace={workspace} />
    </section>
  )
}

export default function TrackingRelatedWork({ summary, profile, readable }) {
  if (summary.kind === MATERIAL_REVIEW_TRACKING_KIND && canListEngineeringMaterial(profile) && summary.source_no) {
    return <MaterialRounds summary={summary} />
  }
  if (summary.kind === 'task' && readable && supportsWorkflowBusinessChain(summary) && hasActionPermission(profile, PermissionCode.WORKFLOW_TASK_READ)) {
    return <TaskRelations summary={summary} />
  }
  return <RelatedRows summary={summary} />
}
