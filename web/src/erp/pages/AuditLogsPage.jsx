import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ArrowRightOutlined } from '@ant-design/icons'
import { Alert, Button, Grid, Tag, Typography } from 'antd'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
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
  getApprovalSettingsVersionEvidence,
  getAuditChanges,
  getProcessInitiationEvidence,
  summarizeChange,
} from '../utils/auditLogChanges.mjs'
import '../styles/app/audit-records.css'
import useLatestRequestCoordinator from '../hooks/useLatestRequestCoordinator.js'
import {
  APPROVAL_SETTINGS_APPLY_AUDIT_ACTION,
  PROCESS_INITIATION_AUDIT_EVENT_TYPE,
  auditSources,
  getAuditActionOptions,
} from '../utils/auditActionFilters.mjs'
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

const sourceOptions = [
  { label: '全部来源', value: '' },
  ...Object.entries(auditSources).map(([value, { label }]) => ({ value, label })),
]

const actionMetaMap = Object.assign({}, ...Object.values(auditSources).map(({ actions }) => actions))

const riskOptions = [
  { label: '全部风险（本页）', value: 'all' },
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
    return '管理员'
  }
  return emptyText
}

function getEventActorText(event = {}, { emptyText = '-' } = {}) {
  if (event.event_type === PROCESS_INITIATION_AUDIT_EVENT_TYPE) {
    return getProcessInitiationEvidence(event.payload).actor
  }
  return (
    event.actor_label ||
    getActorText(event.payload, { emptyText }) ||
    event.actor_name ||
    event.payload?.actor?.username || emptyText
  )
}

function getTargetText(payload = {}, { emptyText = '-' } = {}) {
  const target = payload.target || {}
  const targetType = String(target.type || '').trim()
  if (targetType === 'admin_user') {
    const identity = formatAdminIdentity(target, { fallback: '' })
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
    admin_user: '员工账号',
    customer_config_revision: '客户业务设置',
    role: '岗位',
    bootstrap: '系统准备',
    workflow_task: '待办事项',
  }
  return typeMap[target.type] || '相关内容'
}

function getEventTargetTypeText(event = {}) {
  return getVisibleAuditText(
    event.target_type,
    getTargetTypeText(event.payload)
  )
}

function getAuditChangeSummary(event = {}, options = {}) {
  if (event.event_type === PROCESS_INITIATION_AUDIT_EVENT_TYPE) return '已发起'
  if (event.event_key === APPROVAL_SETTINGS_APPLY_AUDIT_ACTION) {
    const { before, after } = getApprovalSettingsVersionEvidence(event.payload)
    return `生效版本：${before} → ${after}`
  }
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
    risk: registeredMeta?.risk || risk,
    intent: registeredMeta?.intent || '系统记录了一项管理操作',
    next: registeredMeta?.next || '请核对操作人、相关账号或岗位和修改内容；如有疑问，请联系系统维护人员。',
  }
}

function getSourceLabel(source, { emptyText = '-' } = {}) {
  return auditSources[source]?.label || (source ? '其他系统操作' : emptyText)
}

function buildAuditConclusion(event = {}) {
  const meta = getActionMeta(event)
  const actor = getEventActorText(event)
  const target = getEventTargetText(event)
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

function getEventDomId(event = {}) {
  return event.id || `${event.event_key || 'event'}-${event.created_at || ''}`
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
        <Tag color={riskColorMap[getActionMeta(event).risk]}>
          {riskLabelMap[getActionMeta(event).risk]}
        </Tag>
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

function AuditEventDetail({ event }) {
  if (!event) return null
  const versionEvidence = event.event_key === APPROVAL_SETTINGS_APPLY_AUDIT_ACTION
    ? getApprovalSettingsVersionEvidence(event.payload)
    : null
  const sectionLabel = versionEvidence ? '版本证据' : '字段变化'
  const changes = versionEvidence ? [] : getAuditChanges(event.payload)
  return (
    <div className="erp-audit-record-detail">
      <section aria-label="操作概况">
        <Tag color={riskColorMap[getActionMeta(event).risk]}>
          {riskLabelMap[getActionMeta(event).risk]}
        </Tag>
        <Title level={5}>{buildAuditConclusion(event)}</Title>
        <dl className="erp-audit-record-detail__facts">
          <dt>发生时间</dt>
          <dd>{formatTime(event)}</dd>
          <dt>操作人</dt>
          <dd>{getEventActorText(event)}</dd>
          <dt>业务对象</dt>
          <dd>
            {getEventTargetText(event)}（{getEventTargetTypeText(event)}）
          </dd>
          <dt>操作来源</dt>
          <dd>{getSourceLabel(event.source)}</dd>
        </dl>
      </section>
      <section aria-label={sectionLabel}>
        <Title level={5}>{sectionLabel}</Title>
        {versionEvidence ? (
          <div className="erp-audit-record-detail__versions">
            <dl>
              <dt>前一版</dt>
              <dd>{versionEvidence.before}</dd>
            </dl>
            <ArrowRightOutlined aria-hidden="true" />
            <dl>
              <dt>生效版</dt>
              <dd>{versionEvidence.after}</dd>
            </dl>
          </div>
        ) : changes.length ? (
          <TableScrollRegion className="erp-audit-record-detail__changes">
            <table data-table-lines="appearance">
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
            </table>
          </TableScrollRegion>
        ) : (
          <Text type="secondary">{getAuditChangeSummary(event)}</Text>
        )}
      </section>
      <section aria-label="核对建议">
        <Title level={5}>核对建议</Title>
        <p className="erp-audit-record-detail__guidance">{getActionMeta(event).next}</p>
      </section>
    </div>
  )
}

export default function AuditLogsPage() {
  const outletContext = useOutletContext()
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
  const [source, setSource] = useState('')
  const [action, setAction] = useState('')
  const [riskFilter, setRiskFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [createdFrom, setCreatedFrom] = useState('')
  const [createdTo, setCreatedTo] = useState('')
  const [selectedEventId, setSelectedEventId] = useState(null)
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false)
  const [trackingOpen, setTrackingOpen] = useState(false)
  const [trackingAccessResult, setTrackingAccessResult] = useState(null)
  const [trackingAccessAttempt, setTrackingAccessAttempt] = useState(0)
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
  })
  const actionOptions = useMemo(() => getAuditActionOptions(source), [source])
  const filteredEvents = useMemo(
    () =>
      events.filter(
        (event) =>
          riskFilter === 'all' || getActionMeta(event).risk === riskFilter
      ),
    [events, riskFilter]
  )
  const selectedEvent =
    filteredEvents.find((event) => getEventDomId(event) === selectedEventId) ||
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
    if (!detailDrawerOpen || !processID) return undefined
    const controller = new AbortController()
    const settle = (status) => {
      if (!controller.signal.aborted) setTrackingAccessResult({ key: trackingAccessKey, status })
    }
    // The instance can retain a different permission scope from the active configuration.
    getWorkflowTracking({ kind: 'process', id: processID }, { signal: controller.signal })
      .then(() => settle('ready'), (err) => settle(isSourceActionPermissionDenied(err) ? 'denied' : 'error'))
    return () => controller.abort()
  }, [detailDrawerOpen, processID, trackingAccessKey])
  const dateRangeInvalid = Boolean(
    createdFrom && createdTo && createdFrom > createdTo
  )
  const queryParams = useMemo(
    () =>
      buildAuditLogParams({
        source,
        ...(auditSources[source]?.actions[action]?.byEventType
          ? { eventType: action }
          : { eventKey: action }),
        keyword,
        createdFrom,
        createdTo,
      }),
    [source, action, keyword, createdFrom, createdTo]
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
  const closeDetailDrawer = useCallback(() => {
    setDetailDrawerOpen(false)
    clearFocusRestoreTimer()
    // Drawer 销毁路径若未交付动画回调，仍在关闭截止后恢复触发点。
    focusRestoreTimerRef.current = window.setTimeout(() => {
      focusRestoreTimerRef.current = null
      restoreEventTriggerFocus()
    }, DRAWER_FOCUS_RESTORE_FALLBACK_MS)
  }, [clearFocusRestoreTimer, restoreEventTriggerFocus])
  const openDetail = useCallback((record, event) => {
    const trigger = event?.currentTarget || document.activeElement
    eventTriggerRef.current =
      trigger?.querySelector?.('[data-audit-detail-trigger]') || trigger
    setTrackingAccessResult(null)
    setTrackingOpen(false)
    setSelectedEventId(getEventDomId(record))
    setDetailDrawerOpen(true)
  }, [])
  const openDetailFromRow = useCallback((record) => ({
    title: '单击查看详情',
    onClick: (event) => {
      if (!window.getSelection()?.toString()) openDetail(record, event)
    },
  }), [openDetail])
  const openTracking = () => {
    setTrackingOpen(true)
    window.requestAnimationFrame(() => trackingReturnRef.current?.focus())
  }
  const returnToRecord = () => {
    setTrackingOpen(false)
    window.requestAnimationFrame(() => trackingTriggerRef.current?.focus())
  }

  const loadData = useCallback(async () => {
    const request = beginLatestRequest('audit-logs')
    setLoading(true)
    setLoadError('')
    setEvents([])
    setTotal(0)
    setSelectedEventId(null)
    setDetailDrawerOpen(false)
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

  const columns = useMemo(
    () => [
      {
        title: '发生时间',
        key: 'time',
        width: 175,
        render: (_, record) => formatTime(record),
        exportValue: (record) => formatTime(record, { emptyText: '' }),
      },
      {
        title: '操作人',
        key: 'actor',
        width: 160,
        render: (_, record) => getEventActorText(record),
        exportValue: (record) => getEventActorText(record, { emptyText: '' }),
      },
      {
        title: '动作',
        key: 'action',
        width: 280,
        render: (_, record) => (
          <div className="erp-audit-records-page__action">
            <strong>{getActionMeta(record).label}</strong>
            <Text type="secondary">
              {getAuditChangeSummary(record, { limit: 1 })}
            </Text>
          </div>
        ),
        exportValue: (record) => getActionMeta(record).label,
      },
      {
        title: '业务对象',
        key: 'target',
        width: 180,
        render: (_, record) => getEventTargetText(record),
        exportValue: (record) => getEventTargetText(record, { emptyText: '' }),
      },
      {
        title: '风险',
        key: 'risk',
        width: 95,
        render: (_, record) => (
          <Tag color={riskColorMap[getActionMeta(record).risk]}>
            {riskLabelMap[getActionMeta(record).risk]}
          </Tag>
        ),
        exportValue: (record) => riskLabelMap[getActionMeta(record).risk],
      },
      {
        title: '操作来源',
        dataIndex: 'source',
        width: 130,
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
    []
  )
  const { tableColumns, exportColumns, openColumnOrder, columnOrderModal } =
    useBusinessColumnOrder({
      adminProfile,
      moduleKey: 'system-audit-logs',
      moduleTitle: '系统操作记录',
      columns,
    })
  const detailColumn = useMemo(
    () => ({
      title: '详情',
      key: 'detail',
      width: 105,
      fixed: 'right',
      exportable: false,
      render: (_, record) => (
        <Button
          data-audit-detail-trigger
          type="link"
          aria-haspopup="dialog"
          onClick={(event) => {
            event.stopPropagation()
            openDetail(record, event)
          }}
        >
          查看详情
        </Button>
      ),
    }),
    [openDetail]
  )
  const loadExportRows = useCallback(
    async ({ signal }) => {
      const result = await listAllPaginatedRecords(
        async (params, options) =>
          (await adminRpc.call('audit_logs', params, options))?.data,
        queryParams,
        'events',
        { signal }
      )
      return normalizeAuditEvents(result.events)
    },
    [adminRpc, queryParams]
  )
  const { exporting, exportRows } = useBusinessListExport({
    requestKey: 'audit-logs-export',
    loadRows: loadExportRows,
    filename: `系统操作记录-${currentBusinessDate()}.csv`,
    columns: exportColumns,
    recordLabel: '操作记录',
  })
  const activeFilterCount = [
    createdFrom || createdTo,
    riskFilter !== 'all',
  ].filter(Boolean).length
  const resetPage = () =>
    setPagination((previous) => ({ ...previous, current: 1 }))

  return (
    <BusinessPageLayout className="erp-audit-records-page">
      <PageHeaderCard compact title="系统操作记录" />
      <BusinessOperationPanel
        compact
        activeFilterCount={activeFilterCount}
        onClearFilters={() => {
          setCreatedFrom('')
          setCreatedTo('')
          setRiskFilter('all')
          resetPage()
        }}
        filters={
          <>
            <FilterChipGroup
              inline
              aria-label="操作来源"
              value={source}
              options={sourceOptions}
              onChange={(value) => {
                setSource(value || '')
                setAction('')
                resetPage()
              }}
            />
            <BusinessSearchInput
              value={keyword}
              placeholder="搜索操作记录"
              searchHint="按操作账号、业务对象或记录内容搜索"
              onSearch={(value) => {
                setKeyword(value)
                resetPage()
              }}
            />
            <SelectFilter
              emptyValue="all"
              aria-label="本页风险"
              value={riskFilter}
              options={riskOptions}
              onChange={(value) => {
                setRiskFilter(value)
                setSelectedEventId(null)
                setDetailDrawerOpen(false)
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
            exportDisabled={
              loading ||
              exporting ||
              !total ||
              dateRangeInvalid ||
              riskFilter !== 'all'
            }
            exportDisabledReason={
              riskFilter !== 'all'
                ? '清空本页风险条件后，可导出完整筛选结果'
                : ''
            }
            onOpenColumnOrder={openColumnOrder}
          />
        }
      >
        {source ? (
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
      <BusinessDataTable
        loading={loading}
        rowKey={getEventDomId}
        columns={[...tableColumns, detailColumn]}
        dataSource={filteredEvents}
        rowClassName="erp-audit-records-page__detail-row"
        onRow={openDetailFromRow}
        emptyDescription={
          loadError ? '操作记录读取失败，请重新加载' : '当前条件下没有操作记录'
        }
        tableHeader={
          riskFilter !== 'all' ? (
            <p className="erp-audit-records-page__scope">
              本页风险：{riskLabelMap[riskFilter]} · 显示{' '}
              {filteredEvents.length} / {events.length} 条；翻页后按新一页筛选
            </p>
          ) : null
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
      {columnOrderModal}
      <Drawer
        rootClassName="erp-audit-detail-drawer"
        title={viewingTracking ? `流程详情 · ${initiation.instance}` : '操作记录详情'}
        width={screens.md ? 640 : '100%'}
        open={detailDrawerOpen && Boolean(selectedEvent)}
        keyboard
        maskClosable
        closable={viewingTracking ? { 'aria-label': '返回操作记录详情' } : true}
        destroyOnHidden
        onClose={viewingTracking ? returnToRecord : closeDetailDrawer}
        footer={viewingTracking
          ? <Button ref={trackingReturnRef} onClick={returnToRecord}>返回记录</Button>
          : <Button onClick={closeDetailDrawer}>完成</Button>}
        afterOpenChange={(open) => {
          if (!open) {
            window.requestAnimationFrame(() => {
              if (restoreEventTriggerFocus()) clearFocusRestoreTimer()
            })
          }
        }}
      >
        {viewingTracking ? (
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
        ) : <AuditEventDetail event={selectedEvent} />}
      </Drawer>
    </BusinessPageLayout>
  )
}
