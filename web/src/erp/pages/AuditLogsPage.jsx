import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ArrowRightOutlined } from '@ant-design/icons'
import { Alert, Button, Grid, Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { BusinessStateText, BusinessStatusTag } from '../components/business-list/BusinessEventMark.jsx'
import RecordDetailLayout, { recordDetailRow, useRecordDetailLayout } from '../components/business-list/RecordDetailLayout.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import AppPagination from '@/common/components/pagination/AppPagination'
import FilterField from '@/common/components/navigation/FilterField.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import { RpcDomain } from '../../common/consts/rpcMethods.generated.mjs'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { AUTH_SCOPE } from '@/common/auth/auth'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError, JsonRpc } from '@/common/utils/jsonRpc'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessPageLayout,
  PageHeaderCard,
  BusinessSearchInput,
  SelectFilter,
} from '../components/business-list/BusinessListLayout.jsx'
import { DocumentAction, DocumentStatusTimeline } from '../components/business-list/DocumentStatusHistory.jsx'
import { DateRangeFilter } from '../components/business-list/BusinessDateInputs.jsx'
import {
  BusinessListToolbarActions,
  useBusinessColumnOrder,
} from '../components/business-list/BusinessListToolbarActions.jsx'
import useBusinessListExport from '../hooks/useBusinessListExport.js'
import { getWorkflowTracking } from '../api/workflowApi.mjs'
import { WorkflowTrackingDetailPane } from '../components/workflow/WorkflowTrackingDrawer.jsx'
import { listAllPaginatedRecords } from '../utils/referencePagination.mjs'
import { currentBusinessDate } from '../utils/businessDate.mjs'
import {
  getAuditChanges,
  getProcessInitiationEvidence,
  summarizeChange,
} from '../utils/auditLogChanges.mjs'
import '../styles/app/audit-records.css'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import {
  APPROVAL_SETTINGS_APPLY_AUDIT_ACTION,
  PROCESS_INITIATION_AUDIT_EVENT_TYPE,
  auditFocusOptions,
  masterAuditTargets,
  auditSources,
  getAuditActionOptions,
} from '../utils/auditActionFilters.mjs'
import { auditComparison, auditEvidenceSummary, auditResultFields, auditRowKey } from '../utils/auditEvidence.mjs'
import { buildAuditLogParams } from '../utils/auditLogParams.mjs'
import { adminAccessRequestIdentity } from '../utils/adminAccessRequestIdentity.mjs'
import { formatAdminIdentity } from '../utils/adminIdentity.mjs'
import { isSourceActionPermissionDenied } from '../utils/sourceActionAccess.mjs'
import {
  DEFAULT_BUSINESS_PAGE_SIZE,
  createBusinessTablePagination,
} from '../utils/businessPagination.mjs'

const { Text, Title } = Typography

const DRAWER_FOCUS_RESTORE_FALLBACK_MS = 600

const riskLabelMap = {
  high: '高风险',
  warning: '需核对',
  normal: '常规',
}

const riskColorMap = {
  high: 'red',
  warning: 'orange',
  normal: 'blue',
}

const systemSourceOptions = [
  { label: '全部来源', value: '' },
  ...Object.entries(auditSources).map(([value, { label }]) => ({ value, label })),
]

const actionMetaMap = Object.assign({}, ...Object.values(auditSources).map(({ actions }) => actions))

const riskOptions = [
  { label: '全部风险', value: 'all' },
  { label: '高风险', value: 'high' },
  { label: '需核对', value: 'warning' },
  { label: '常规', value: 'normal' },
]

function normalizeAuditEvents(events = []) {
  return Array.isArray(events)
    ? events.map((event) => ({
        ...event,
        payload:
          event && typeof event.payload === 'object' && event.payload !== null
            ? event.payload
            : {},
      }))
    : []
}

function formatTime(event = {}, { emptyText = '-' } = {}) {
  if (event.created_at_iso) {
    const date = new Date(event.created_at_iso)
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleString('zh-CN', { hour12: false })
    }
  }
  const unix = Number(event.created_at || 0)
  if (unix > 0) {
    return new Date(unix * 1000).toLocaleString('zh-CN', { hour12: false })
  }
  return emptyText
}

function getActorText(payload = {}, { emptyText = '-' } = {}) {
  const actor = payload.actor || {}
  const identity = formatAdminIdentity(actor, { fallback: '' })
  if (identity) return identity
  if (actor.id) {
    const account = formatAdminIdentity({ display_name: actor.account_name, username: actor.account_username }, { fallback: '' })
    return account ? `${account} · 当前账号` : `账号 #${actor.id}`
  }
  return emptyText
}

function getEventActorText(event = {}, { emptyText = '-' } = {}) {
  if (event.event_type === PROCESS_INITIATION_AUDIT_EVENT_TYPE) {
    return getProcessInitiationEvidence(event.payload).actor
  }
  return (
    event.actor_label ||
    getActorText(event.payload, { emptyText: '' }) ||
    event.actor_name ||
    event.payload?.actor?.username || emptyText
  )
}

function getTargetText(payload = {}, { emptyText = '-' } = {}) {
  const target = payload.target || {}
  const targetType = String(target.type || '').trim()
  if (targetType === 'payment_method') return target.key || emptyText
  if (targetType === 'role') return payload.after?.name || payload.before?.name || target.name || '岗位名称未记录'
  if (targetType === 'customer_config_revision') return '客户业务设置'
  if (targetType === 'admin_user') {
    const identity = formatAdminIdentity(target, { fallback: target.key || '' })
    if (identity) return identity
  }
  const key =
    target.name ||
    target.display_name ||
    target.displayName ||
    target.username ||
    target.no ||
    target.code ||
    target.order_no ||
    target.document_no ||
    ''
  const targetKey = String(target.key || '').trim()
  const readableTaskKey =
    targetType === 'workflow_task' &&
    targetKey &&
    !/^workflow_task\/\d+$/u.test(targetKey)
      ? targetKey
      : ''
  const id = target.id
    ? {
        admin_user: '员工账号已记录',
        role: '岗位已记录',
        workflow_task: '待办事项已记录',
      }[targetType] || '相关内容已记录'
    : ''
  return key || readableTaskKey || id || emptyText
}

function getEventTargetText(event = {}, options = {}) {
  if (event.event_type === PROCESS_INITIATION_AUDIT_EVENT_TYPE) {
    return getProcessInitiationEvidence(event.payload).instance
  }
  return getVisibleAuditText(
    event.target_label || event.target_name,
    event.event_key === APPROVAL_SETTINGS_APPLY_AUDIT_ACTION
      ? '审批责任配置'
      : getTargetText(event.payload, options)
  )
}

function hasChineseText(value) {
  return /[\u3400-\u9fff]/u.test(String(value || ''))
}

function getVisibleAuditText(value, fallback = '-') {
  const text = String(value || '').trim()
  if (!text) return fallback
  return hasChineseText(text) ? text : fallback
}

function getTargetTypeText(payload = {}) {
  const target = payload.target || {}
  const typeMap = {
    ...masterAuditTargets,
    admin_user: '员工账号',
    customer_config_revision: '客户业务设置',
    role: '岗位',
    bootstrap: '系统准备',
    workflow_task: '待办事项',
  }
  return typeMap[target.type] || '相关内容'
}

function getEventTargetTypeText(event = {}) {
  if (event.source === 'business' || event.source === 'sensitive_access') return ''
  return getVisibleAuditText(
    event.target_type,
    getTargetTypeText(event.payload)
  )
}

function getAuditChangeSummary(event = {}, options = {}) {
  if (event.event_type === PROCESS_INITIATION_AUDIT_EVENT_TYPE) return '已发起'
  const evidence = auditEvidenceSummary(event, options)
  if (evidence) {
    const account = ['admin_user.disabled.set', 'admin_user.revoked', 'admin_user.roles.set'].includes(event.event_key)
    if (!account || !getAuditChanges(event.payload).length) return evidence
    const changes = summarizeChange(event.payload, options)
    return options.limit ? changes : `${changes}；${evidence}`
  }
  if (event.source === 'business') return ''
  if (event.event_key === 'admin_bootstrap.completed') {
    return '系统已准备完成'
  }
  if (event.event_key === 'admin_bootstrap.blocked') {
    return '系统设置需要管理员检查'
  }
  return summarizeChange(event.payload, options)
}

function getActionMeta(event = {}) {
  const registeredMeta = actionMetaMap[event.event_key] || actionMetaMap[event.event_type]
  const risk = ['high', 'warning', 'normal'].includes(event.risk_level)
    ? event.risk_level
    : 'normal'
  return {
    label: registeredMeta?.label || getVisibleAuditText(event.action_label, '其他系统操作'),
    risk: event.risk_level ? risk : registeredMeta?.risk || risk,
    intent: registeredMeta?.intent || '系统记录了一项管理操作',
    next: registeredMeta?.next,
  }
}

function getSourceLabel(source, { emptyText = '-' } = {}) {
  if (source === 'business') return '业务单据'
  return auditSources[source]?.label || (source ? '其他系统操作' : emptyText)
}

function buildAuditConclusion(event = {}) {
  const meta = getActionMeta(event)
  const actor = getEventActorText(event)
  const target = getEventTargetText(event)
  if (['customer_config', 'sensitive_access', 'security'].includes(event.source)) return meta.label
  if (event.source === 'masterdata') return `${meta.label} · ${target}`
  if (event.event_key === 'role.settings.set') return `${target} · 岗位设置变更`
  const after = event.payload?.after || {}
  if (event.event_key === 'admin_user.password.reset') {
    if (after.reset_to_temporary) return `${actor} 为 ${target} 生成了临时密码`
    if (after.reset_to_default) {
      return `${actor} 将 ${target} 的密码重置为默认密码`
    }
    return `${actor} 重置了 ${target} 的密码`
  }
  if (event.event_key === 'admin_user.password.change') {
    return `${actor} 修改了自己的密码`
  }
  if (event.event_key === 'admin_user.sessions.revoke_others') {
    return `${actor} 退出了本账号的其他登录，保留本次登录`
  }
  if (event.event_key === 'admin_user.disabled.set') {
    return `${actor} ${after.disabled ? '禁用了' : '恢复了'} ${target}`
  }
  if (event.event_key === 'admin_user.roles.set') {
    return `${actor} 调整了 ${target} 的员工岗位`
  }
  if (event.event_key === 'admin_user.revoked') {
    return `${actor} 注销了 ${target}`
  }
  if (event.event_key === 'role.permissions.set') {
    return `${actor} 调整了 ${target} 的岗位功能`
  }
  if (event.event_key === 'admin_bootstrap.blocked') {
    return '系统准备未完成，请联系管理员检查系统设置'
  }
  if (actor === '-' && target === '-') {
    return meta.intent
  }
  if (actor === '-') {
    return `${target}：${meta.intent}`
  }
  if (target === '-') {
    return `${actor} 执行了 ${meta.label}`
  }
  return `${actor} 对 ${target} 执行了 ${meta.label}`
}

function ProcessInitiationDetail({
  event,
  evidence,
  trackingAccess,
  trackingTriggerRef,
  onOpenTracking,
  onRetryTrackingAccess,
}) {
  return (
    <div className="erp-audit-record-detail">
      <section aria-label="操作概况">
        {auditRiskTag(event)}
        <Title level={5}>
          {evidence.processID && evidence.actor !== '未记录'
            ? `${evidence.actor} 发起了${evidence.instance}`
            : '发起流程'}
        </Title>
        <dl className="erp-audit-record-detail__facts">
          <dt>发起时间</dt>
          <dd>{formatTime(event, { emptyText: '未记录' })}</dd>
          <dt>发起人</dt>
          <dd>{evidence.actor}</dd>
          <dt>发起时岗位</dt>
          <dd>{evidence.role}</dd>
          <dt>操作来源</dt>
          <dd>{getSourceLabel(event.source, { emptyText: '未记录' })}</dd>
        </dl>
      </section>
      <section aria-label="发起结果">
        <Title level={5}>发起结果</Title>
        <dl className="erp-audit-record-detail__facts">
          <dt>实例编号</dt>
          <dd className="erp-audit-record-detail__instance">
            <span>{evidence.instance}</span>
            {trackingAccess === 'ready' ? (
              <Button ref={trackingTriggerRef} type="link" size="small" onClick={onOpenTracking}>
                查看流程
              </Button>
            ) : null}
          </dd>
          <dt>结果</dt>
          <dd><Text type="success" strong>{getAuditChangeSummary(event)}</Text></dd>
        </dl>
        {trackingAccess === 'checking' ? (
          <Text type="secondary" role="status">正在核对流程查看权限</Text>
        ) : null}
        {trackingAccess === 'denied' ? (
          <Text type="secondary">当前无权查看该流程详情。</Text>
        ) : null}
        {trackingAccess === 'error' ? (
          <div role="status">
            <Text type="secondary">暂时无法核对流程查看权限。</Text>
            <Button type="link" size="small" onClick={onRetryTrackingAccess}>重试</Button>
          </div>
        ) : null}
      </section>
      <section aria-label="核对建议">
        <Title level={5}>核对建议</Title>
        <p className="erp-audit-record-detail__guidance">{getActionMeta(event).next}</p>
      </section>
    </div>
  )
}

function auditRiskTag(event) {
  const { risk } = getActionMeta(event)
  return <BusinessStatusTag color={riskColorMap[risk]}>{riskLabelMap[risk]}</BusinessStatusTag>
}

function DocumentOperations({ event, adminRpc }) {
  const [page, setPage] = useState(1)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  const pageSize = 10
  useEffect(() => {
    const controller = new AbortController()
    const params = buildAuditLogParams({
      source: 'business',
      documentType: event.event_type,
      documentID: event.payload.target.id,
      pageSize,
      offset: (page - 1) * pageSize,
    })
    adminRpc.call('audit_logs', params, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return
      if (!Array.isArray(data?.events) || !Number.isSafeInteger(data.total) || data.total < 0) {
        throw new Error('Invalid audit page')
      }
      const rows = normalizeAuditEvents(data.events)
      if (rows.some((row) => row.source !== 'business' || row.event_type !== event.event_type || row.payload.target?.id !== event.payload.target.id)) {
        throw new Error('Mismatched audit document')
      }
      setResult({
        page,
        total: data.total,
        rows: rows.map((row) => ({
          ...row,
          action_label: getActionMeta(row).label,
          actor_name: getEventActorText(row, { emptyText: '操作人未记录' }),
        })),
      })
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ page, error: getActionErrorMessage(error, '查看单据操作记录') })
    })
    return () => controller.abort()
  }, [event, adminRpc, page, attempt])

  if (result?.page !== page) return <Text role="status">正在加载单据操作记录…</Text>
  if (result.error) return <Alert type="error" message={result.error} action={<Button onClick={() => { setResult(null); setAttempt((n) => n + 1) }}>重试</Button>} />
  return (
    <div className="erp-audit-record-detail" aria-label="该单全部操作">
      {result.rows.length ? (
        <>
          <span className="erp-audit-record-detail__count">共 {result.total} 条 · 最近在前</span>
          <DocumentStatusTimeline events={result.rows} label="该单操作记录" renderRisk={auditRiskTag} />
        </>
      ) : <Text>暂无可查的操作记录</Text>}
      {result.total > pageSize && <AppPagination current={page} pageSize={pageSize} total={result.total} onChange={setPage} />}
    </div>
  )
}

function AuditAction({ event, children }) {
  return event.source === 'business'
    ? <DocumentAction event={event}>{children}</DocumentAction>
    : <strong>{children}</strong>
}

function AuditEventDetail({ event, onShowDocument, documentTrigger }) {
  if (!event) return null
  const comparison = auditComparison(event)
  const results = auditResultFields(event)
  const references = event.payload?.references || []
  const changes = comparison || event.source === 'business' || event.event_key?.startsWith('admin_user.password.')
    ? [] : getAuditChanges(event.payload)
  const sectionLabel = comparison?.title || (changes.length ? '字段变化' : '操作结果')
  const targetType = getEventTargetTypeText(event)
  const target = getEventTargetText(event, { emptyText: '未记录' })
  const advice = getActionMeta(event).next
  const showEvidence = event.source !== 'business' || comparison || results.length > 0 || references.length > 0
  return (
    <div className="erp-audit-record-detail">
      <section aria-label="操作概况">
        <div className="erp-audit-record-detail__heading">
          <Title level={5}>
            {event.source === 'business' ? <AuditAction event={event}>{getActionMeta(event).label}</AuditAction> : buildAuditConclusion(event)}
          </Title>
          {auditRiskTag(event)}
        </div>
        <dl className="erp-audit-record-detail__facts">
          <dt>发生时间</dt>
          <dd>{formatTime(event)}</dd>
          <dt>操作人</dt>
          <dd>{getEventActorText(event, { emptyText: '未记录' })}</dd>
          <dt>业务对象</dt>
          <dd>
            {target}{targetType && target !== targetType && `（${targetType}）`}
          </dd>
          <dt>操作来源</dt>
          <dd>{getSourceLabel(event.source)}</dd>
        </dl>
      </section>
      {showEvidence && (
        <section aria-label={sectionLabel}>
          <Title level={5}>{sectionLabel}</Title>
          {comparison ? (
            <div className="erp-audit-record-detail__versions">
              <dl>
                <dt>{comparison.left}</dt>
                <dd><BusinessStateText tone={comparison.beforeTone}>{comparison.before}</BusinessStateText></dd>
              </dl>
              {comparison.changed && <ArrowRightOutlined aria-hidden="true" />}
              <dl>
                <dt>{comparison.right}</dt>
                <dd><BusinessStateText tone={comparison.afterTone}>{comparison.after}</BusinessStateText></dd>
              </dl>
            </div>
          ) : changes.length ? (
            <TableScrollRegion className="erp-audit-record-detail__changes">
              <AppReadTable>
                <thead>
                  <tr>
                    <th>字段</th>
                    <th>修改前</th>
                    <th>修改后</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((change) => (
                    <tr key={change.key}>
                      <th scope="row">{change.label}</th>
                      <td>{change.before}</td>
                      <td>{change.after}</td>
                    </tr>
                  ))}
                </tbody>
              </AppReadTable>
            </TableScrollRegion>
          ) : !results.length && !references.length ? (
            <Text type="secondary">{getAuditChangeSummary(event)}</Text>
          ) : null}
          {results.length > 0 && (
            <dl className="erp-audit-record-detail__facts">
              {results.map(([label, value, tone]) => <React.Fragment key={label}><dt>{label}</dt><dd><BusinessStateText tone={tone}>{value}</BusinessStateText></dd></React.Fragment>)}
            </dl>
          )}
          {references.length > 0 && (
            <dl className="erp-audit-record-detail__facts">
              {references.map(({ label, value }, index) => <React.Fragment key={index}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}
            </dl>
          )}
        </section>
      )}
      {advice && (
        <section aria-label="核对建议">
          <Title level={5}>核对建议</Title>
          <p className="erp-audit-record-detail__guidance">{advice}</p>
        </section>
      )}
      {event.source === 'business' && (
        <div><Button ref={documentTrigger} onClick={onShowDocument}>查看该单全部操作</Button></div>
      )}
    </div>
  )
}

export default function AuditLogsPage() {
  const outletContext = useOutletContext()
  // 换账号或权限范围时，连同已打开的排障详情一起丢弃上次查询。
  return <AuditLogRecords key={adminAccessRequestIdentity(outletContext?.adminProfile)} outletContext={outletContext} />
}

function AuditLogRecords({ outletContext }) {
  const adminProfile = outletContext?.adminProfile
  const beginLatestRequest = useLatestRequestCoordinator()
  const screens = Grid.useBreakpoint()
  const eventTriggerRef = useRef(null)
  const focusRestoreTimerRef = useRef(null)
  const trackingTriggerRef = useRef(null)
  const trackingReturnRef = useRef(null)
  const adminRpc = useMemo(
    () =>
      new JsonRpc({
        url: RpcDomain.ADMIN,
        basePath: ADMIN_BASE_PATH,
        authScope: AUTH_SCOPE.ADMIN,
      }),
    []
  )
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [events, setEvents] = useState([])
  const [total, setTotal] = useState(0)
  const [focus, setFocus] = useState('')
  const [source, setSource] = useState('')
  const [action, setAction] = useState('')
  const [riskFilter, setRiskFilter] = useState('all')
  const [actorKey, setActorKey] = useState('')
  const [targetKey, setTargetKey] = useState('')
  const [documentTypes, setDocumentTypes] = useState([])
  const [documentType, setDocumentType] = useState('')
  const [viewingDocument, setViewingDocument] = useState(false)
  const documentTrigger = useRef(null)
  const [keyword, setKeyword] = useState('')
  const [createdFrom, setCreatedFrom] = useState('')
  const [createdTo, setCreatedTo] = useState('')
  const [selectedEventId, setSelectedEventId] = useState(null)
  const preview = useRecordDetailLayout('plush_erp_audit_detail_width')
  const [detailOpen, setDetailOpen] = useState(false)
  const [trackingOpen, setTrackingOpen] = useState(false)
  const [trackingAccessResult, setTrackingAccessResult] = useState(null)
  const [trackingAccessAttempt, setTrackingAccessAttempt] = useState(0)
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
  })
  const business = source === 'business'
  const sourceOptions = useMemo(() => documentTypes.length
    ? [...systemSourceOptions, { label: '业务单据', value: 'business' }]
    : systemSourceOptions, [documentTypes])
  const actionOptions = useMemo(() => {
    if (!business) return getAuditActionOptions(source)
    const actions = new Map()
    for (const type of documentTypes) {
      if (documentType && documentType !== type.value) continue
      for (const option of type.actions) {
        const previous = actions.get(option.value)
        if (previous && previous.label !== option.label) {
          const label = { cancel: '取消', close: '关闭', reverse: '冲正或撤销', reject: '退回或拒绝' }[option.value]
          actions.set(option.value, { ...option, label: label || option.label })
        } else actions.set(option.value, option)
      }
    }
    return [...actions.values()]
  }, [business, source, documentType, documentTypes])
  const selectedEvent =
    events.find((event) => auditRowKey(event) === selectedEventId) ||
    null
  const initiation = selectedEvent?.event_type === PROCESS_INITIATION_AUDIT_EVENT_TYPE
    ? getProcessInitiationEvidence(selectedEvent.payload)
    : null
  const processID = initiation?.processID || 0
  const trackingAccessKey = JSON.stringify([adminAccessRequestIdentity(adminProfile), processID, trackingAccessAttempt])
  const trackingAccess = trackingAccessResult?.key === trackingAccessKey
    ? trackingAccessResult.status : 'checking'
  const viewingTracking = trackingOpen && processID > 0 && trackingAccess === 'ready'
  useEffect(() => {
    if (!detailOpen || !processID) return undefined
    const controller = new AbortController()
    const settle = (status) => {
      if (!controller.signal.aborted) setTrackingAccessResult({ key: trackingAccessKey, status })
    }
    // The instance can retain a different permission scope from the active configuration.
    getWorkflowTracking({ kind: 'process', id: processID }, { signal: controller.signal })
      .then(() => settle('ready'), (err) => settle(isSourceActionPermissionDenied(err) ? 'denied' : 'error'))
    return () => controller.abort()
  }, [detailOpen, processID, trackingAccessKey])
  const dateRangeInvalid = Boolean(
    createdFrom && createdTo && createdFrom > createdTo
  )
  const queryParams = useMemo(
    () =>
      buildAuditLogParams({
        focus,
        source,
        ...(auditSources[source]?.actions[action]?.byEventType
          ? { eventType: action }
          : { eventKey: action }),
        keyword,
        actorKey,
        targetKey,
        documentType,
        riskLevel: riskFilter,
        createdFrom,
        createdTo,
      }),
    [focus, source, action, keyword, actorKey, targetKey, documentType, riskFilter, createdFrom, createdTo]
  )

  const restoreEventTriggerFocus = useCallback(() => {
    const trigger = eventTriggerRef.current
    const { activeElement } = document
    if (
      !trigger?.isConnected ||
      (activeElement &&
        activeElement !== document.body &&
        activeElement !== trigger &&
        activeElement.isConnected)
    ) {
      return false
    }
    trigger.focus({ preventScroll: true })
    return document.activeElement === trigger
  }, [])
  const clearFocusRestoreTimer = useCallback(() => {
    if (focusRestoreTimerRef.current !== null) {
      window.clearTimeout(focusRestoreTimerRef.current)
      focusRestoreTimerRef.current = null
    }
  }, [])
  const closeDetail = useCallback(() => {
    setDetailOpen(false)
    setViewingDocument(false)
    clearFocusRestoreTimer()
    if (preview.wide) {
      window.requestAnimationFrame(restoreEventTriggerFocus)
      return
    }
    // 面板卸载时若未触发关闭回调，仍在关闭截止后恢复触发点。
    focusRestoreTimerRef.current = window.setTimeout(() => {
      focusRestoreTimerRef.current = null
      restoreEventTriggerFocus()
    }, DRAWER_FOCUS_RESTORE_FALLBACK_MS)
  }, [clearFocusRestoreTimer, preview.wide, restoreEventTriggerFocus])
  const openDetail = useCallback((record, row) => {
    clearFocusRestoreTimer()
    eventTriggerRef.current = row
    row?.focus({ preventScroll: true })
    setTrackingAccessResult(null)
    setTrackingOpen(false)
    setViewingDocument(false)
    setSelectedEventId(auditRowKey(record))
    setDetailOpen(true)
  }, [clearFocusRestoreTimer])
  const openDetailFromRow = (record) => recordDetailRow(
    preview, detailOpen && selectedEventId === auditRowKey(record), (row) => openDetail(record, row)
  )
  const openTracking = () => {
    setTrackingOpen(true)
    window.requestAnimationFrame(() => trackingReturnRef.current?.focus())
  }
  const returnFocus = useRef(null)
  useLayoutEffect(() => {
    if (trackingOpen || viewingDocument) return
    returnFocus.current?.current?.focus({ preventScroll: true })
    returnFocus.current = null
  }, [trackingOpen, viewingDocument])
  const returnToRecord = () => {
    returnFocus.current = trackingTriggerRef
    setTrackingOpen(false)
  }

  const loadData = useCallback(async () => {
    const request = beginLatestRequest('audit-logs')
    setLoading(true)
    setLoadError('')
    setEvents([])
    setTotal(0)
    setSelectedEventId(null)
    setDetailOpen(false)
    setViewingDocument(false)
    try {
      if (dateRangeInvalid) return false
      const result = await adminRpc.call(
        'audit_logs',
        {
          ...queryParams,
          limit: pagination.pageSize,
          offset: (pagination.current - 1) * pagination.pageSize,
        },
        { signal: request.signal }
      )
      if (!request.isCurrent()) {
        return false
      }
      setDocumentTypes(result.data.document_types || [])
      setEvents(normalizeAuditEvents(result?.data?.events))
      setTotal(Number(result?.data?.total || 0))
      return true
    } catch (err) {
      if (isRpcAbortError(err) || !request.isCurrent()) {
        return false
      }
      const errorMessage = getActionErrorMessage(err, '加载操作记录')
      setLoadError(errorMessage)
      return false
    } finally {
      if (request.isCurrent()) {
        setLoading(false)
        request.finish()
      }
    }
  }, [adminRpc, beginLatestRequest, dateRangeInvalid, pagination, queryParams])
  useEffect(() => {
    loadData()
  }, [loadData])
  useEffect(
    () => outletContext?.registerPageRefresh?.(loadData),
    [loadData, outletContext]
  )
  useEffect(() => clearFocusRestoreTimer, [clearFocusRestoreTimer])

  const compactList = preview.wide && detailOpen && Boolean(selectedEvent)
  const columns = useMemo(
    () => [
      {
        title: '发生时间',
        key: 'time',
        width: compactList ? 110 : 175,
        render: (_, record) => formatTime(record),
        exportValue: (record) => formatTime(record, { emptyText: '' }),
      },
      {
        title: '操作人',
        key: 'actor',
        width: compactList ? 110 : 160,
        render: (_, record) => getEventActorText(record, { emptyText: '未记录' }),
        exportValue: (record) => getEventActorText(record, { emptyText: '' }),
      },
      {
        title: '动作',
        key: 'action',
        width: compactList ? 224 : 280,
        render: (_, record) => {
          const summary = getAuditChangeSummary(record, { limit: 1 })
          return (
            <div className="erp-audit-records-page__action">
              <AuditAction event={record}>{getActionMeta(record).label}</AuditAction>
              {summary && <Text type="secondary">{summary}</Text>}
            </div>
          )
        },
        exportValue: (record) => getActionMeta(record).label,
      },
      {
        title: '业务对象',
        key: 'target',
        width: compactList ? 172 : 180,
        render: (_, record) => getEventTargetText(record),
        exportValue: (record) => getEventTargetText(record, { emptyText: '' }),
      },
      {
        title: '风险',
        key: 'risk',
        width: 95,
        render: (_, record) => auditRiskTag(record),
        exportValue: (record) => riskLabelMap[getActionMeta(record).risk],
      },
      {
        title: '操作来源',
        dataIndex: 'source',
        width: compactList ? 110 : 130,
        render: getSourceLabel,
        exportValue: (record) => getSourceLabel(record.source, { emptyText: '' }),
      },
      {
        title: '变化摘要',
        key: 'summary',
        defaultHidden: true,
        width: 320,
        render: (_, record) => getAuditChangeSummary(record),
        exportValue: getAuditChangeSummary,
      },
    ],
    [compactList]
  )
  const { tableColumns, exportColumns, openColumnOrder, columnOrderModal } =
    useBusinessColumnOrder({
      adminProfile,
      moduleKey: 'system-audit-logs',
      moduleTitle: '操作审计日志',
      columns,
    })
  const loadExportRows = useCallback(
    async ({ signal }) => {
      const result = await listAllPaginatedRecords(
        async (params, options) =>
          (await adminRpc.call('audit_logs', params, options))?.data,
        queryParams,
        'events',
        { signal },
        { recordIdentityKey: auditRowKey }
      )
      return normalizeAuditEvents(result.events)
    },
    [adminRpc, queryParams]
  )
  const { exporting, exportRows } = useBusinessListExport({
    requestKey: 'audit-logs-export',
    loadRows: loadExportRows,
    filename: `操作审计日志-${currentBusinessDate()}`,
    columns: exportColumns,
    recordLabel: '操作记录',
  })
  const returnFromDocument = () => {
    returnFocus.current = documentTrigger
    setViewingDocument(false)
  }
  const activeFilterCount = [
    createdFrom || createdTo,
    riskFilter !== 'all',
    actorKey,
    targetKey,
  ].filter(Boolean).length
  const resetPage = () =>
    setPagination((previous) => ({ ...previous, current: 1 }))

  const changeSource = (value, nextFocus = '') => {
    setFocus(nextFocus)
    setSource(value || '')
    setDocumentType('')
    setTargetKey('')
    setAction('')
    resetPage()
  }

  const detailTitle = viewingDocument ? `${getEventTargetText(selectedEvent || {})} · 全部操作` : viewingTracking ? `流程详情 · ${initiation.instance}` : '操作记录详情'
  const returnButton = viewingDocument ? <Button onClick={returnFromDocument}>返回记录</Button> : viewingTracking
    ? <Button ref={trackingReturnRef} onClick={returnToRecord}>返回记录</Button>
    : null
  const detail = viewingDocument && selectedEvent ? (
    <DocumentOperations event={selectedEvent} adminRpc={adminRpc} />
  ) : viewingTracking ? (
    <WorkflowTrackingDetailPane embedded trackingRef={{ kind: 'process', id: processID }} />
  ) : initiation ? (
    <ProcessInitiationDetail
      event={selectedEvent}
      evidence={initiation}
      trackingAccess={processID ? trackingAccess : null}
      trackingTriggerRef={trackingTriggerRef}
      onOpenTracking={openTracking}
      onRetryTrackingAccess={() => setTrackingAccessAttempt((current) => current + 1)}
    />
  ) : <AuditEventDetail event={selectedEvent} documentTrigger={documentTrigger} onShowDocument={() => setViewingDocument(true)} />

  return (
    <BusinessPageLayout className="erp-audit-records-page">
      <PageHeaderCard compact title="操作审计日志" />
      <BusinessOperationPanel
        compact
        contentSwitch={!screens.md && (
          <SelectFilter
            showSearch
            aria-label="操作来源"
            placeholder="全部来源"
            value={source || undefined}
            options={sourceOptions}
            onChange={(value) => changeSource(value)}
          />
        )}
        activeFilterCount={activeFilterCount}
        onClearFilters={() => {
          setCreatedFrom('')
          setCreatedTo('')
          setRiskFilter('all')
          setActorKey('')
          setTargetKey('')
          resetPage()
        }}
        filters={
          <>
            {screens.md && (
              <FilterChipGroup
                inline
                aria-label="操作来源"
                value={source}
                options={sourceOptions}
                onChange={(value) => changeSource(value)}
              />
            )}
            <BusinessSearchInput
              value={keyword}
              placeholder="搜索操作记录"
              searchHint="按账号、姓名、单号或操作说明搜索"
              onSearch={(value) => {
                setKeyword(value)
                resetPage()
              }}
            />
            <FilterField label="操作人">
              <BusinessSearchInput
                value={actorKey}
                placeholder="完整账号或姓名"
                aria-label="操作人"
                onSearch={(value) => {
                  setActorKey(value)
                  resetPage()
                }}
              />
            </FilterField>
            {business && (
              <FilterField label="单号">
                <BusinessSearchInput
                  value={targetKey}
                  placeholder="完整单号"
                  aria-label="单号"
                  onSearch={(value) => {
                    setTargetKey(value)
                    resetPage()
                  }}
                />
              </FilterField>
            )}
            <SelectFilter
              emptyValue="all"
              aria-label="风险等级"
              value={riskFilter}
              options={riskOptions}
              onChange={(value) => {
                setRiskFilter(value)
                resetPage()
              }}
            />
            <DateRangeFilter
              options={[{ value: 'created_at', label: '操作时间' }]}
              value="created_at"
              startValue={createdFrom}
              endValue={createdTo}
              onRangeChange={(from, to) => {
                setCreatedFrom(from)
                setCreatedTo(to)
                resetPage()
              }}
            />
          </>
        }
        actions={
          <BusinessListToolbarActions
            onExport={exportRows}
            exportDisabled={loading || exporting || !total || dateRangeInvalid}
            exportState={{ exporting, loading, invalid: dateRangeInvalid, failed: loadError }}
            onOpenColumnOrder={openColumnOrder}
          />
        }
      >
        <FilterChipGroup
          label="重点聚焦"
          labelPlacement="inline"
          value={focus}
          options={auditFocusOptions}
          onChange={(value) => changeSource('', value)}
        />
        {business ? (
          <div className="erp-audit-records-page__documents">
            <SelectFilter
              showSearch
              prefix=""
              aria-label="单据类型"
              placeholder="全部单据"
              value={documentType || undefined}
              options={documentTypes}
              onChange={(value) => {
                setDocumentType(value || '')
                setAction('')
                setTargetKey('')
                resetPage()
              }}
            />
            <SelectFilter
              showSearch
              prefix=""
              aria-label="单据操作"
              placeholder="全部操作"
              value={action || undefined}
              options={actionOptions}
              onChange={(value) => { setAction(value || ''); resetPage() }}
            />
          </div>
        ) : source && !screens.md ? (
          <SelectFilter
            showSearch
            aria-label="操作类型"
            placeholder="全部操作"
            value={action || undefined}
            options={actionOptions}
            onChange={(value) => { setAction(value || ''); resetPage() }}
          />
        ) : source ? (
          <FilterChipGroup
            label="操作类型"
            value={action}
            options={actionOptions}
            onChange={(value) => {
              setAction(value)
              resetPage()
            }}
          />
        ) : null}
      </BusinessOperationPanel>
      {dateRangeInvalid ? (
        <Alert type="warning" showIcon message="开始日期不能晚于结束日期" />
      ) : null}
      {loadError ? (
        <Alert
          type="error"
          showIcon
          message="操作记录加载失败"
          description={`${loadError}。当前不展示上一次筛选结果，请重试。`}
          action={
            <Button size="small" onClick={loadData} disabled={loading}>
              重新加载
            </Button>
          }
        />
      ) : null}
      <RecordDetailLayout
        layout={preview}
        rows={events}
        selected={detailOpen ? selectedEvent : null}
        rowKey={auditRowKey}
        onSelect={openDetail}
        onClose={viewingDocument ? returnFromDocument : viewingTracking ? returnToRecord : closeDetail}
        title={detailTitle}
        detail={detail}
        footer={returnButton}
      >
        {(onChange) => (
          <BusinessDataTable
            onChange={onChange}
            loading={loading}
            rowKey={auditRowKey}
            columns={tableColumns}
            dataSource={events}
            rowSelection={{
              type: 'radio',
              selectedRowKeys: detailOpen && selectedEvent ? [selectedEventId] : [],
              getCheckboxProps: (record) => ({
                'aria-label': `查看 ${formatTime(record)} 的${getActionMeta(record).label}记录`,
              }),
              onSelect: (record, _selected, _rows, event) => openDetail(record, event.target.closest('tr')),
            }}
            onRow={openDetailFromRow}
            emptyDescription={
              loadError ? '操作记录读取失败，请重新加载' : '当前条件下没有操作记录'
            }
            pagination={{
              ...createBusinessTablePagination({
                pagination,
                total,
                onChange: (current, pageSize) => {
                  setLoading(true)
                  setEvents([])
                  setPagination({ current, pageSize })
                },
              }),
            }}
          />
        )}
      </RecordDetailLayout>
      {columnOrderModal}
      <AppPanel
        sidePanel={{ purpose: 'audit-record' }}
        rootClassName="erp-audit-detail-drawer"
        title={detailTitle}
        width={screens.md ? 640 : '100%'}
        open={!preview.wide && detailOpen && Boolean(selectedEvent)}
        keyboard
        maskClosable
        closable={viewingDocument || viewingTracking ? { 'aria-label': '返回操作记录详情' } : true}
        destroyOnHidden
        onClose={viewingDocument ? returnFromDocument : viewingTracking ? returnToRecord : closeDetail}
        footer={returnButton || <Button onClick={closeDetail}>完成</Button>}
        afterOpenChange={(open) => {
          if (!open) {
            window.requestAnimationFrame(() => {
              if (restoreEventTriggerFocus()) clearFocusRestoreTimer()
            })
          }
        }}
      >
        {detail}
      </AppPanel>
    </BusinessPageLayout>
  )
}
