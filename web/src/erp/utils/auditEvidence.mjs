import { businessStatusTone } from './businessStatusTone.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import {
  InventoryOperationStatus, MaterialRequestStatus, ProductionExceptionExecutionStatus,
  ProductionExceptionStatus, PurchaseReceiptStatus, QualityInspectionStatus, ShipmentFinanceReleaseStatus, ShipmentStatus,
} from '../../common/consts/statuses.generated.mjs'
import { SALES_ORDER_STATUS_LABELS, PURCHASE_ORDER_STATUS_LABELS, OUTSOURCING_ORDER_STATUS_LABELS } from './masterDataOrderView.mjs'
import { PRODUCTION_ORDER_STATUS_META } from './productionOrderModel.mjs'
import { PAYMENT_STATUS_META } from '../components/finance/financePaymentStatus.mjs'
import { QUALITY_RESULT_LABELS, QUALITY_STATUS_LABELS } from './qualityInspectionLabels.mjs'
import { getApprovalSettingsVersionEvidence, summarizeChange } from './auditLogChanges.mjs'
import { APPROVAL_SETTINGS_APPLY_AUDIT_ACTION } from './auditActionFilters.mjs'

const statusLabels = {
  production_rework: { DRAFT: '草稿', POSTED: '已确认', CANCELLED: '已取消' },
  sales_order: SALES_ORDER_STATUS_LABELS,
  purchase_order: PURCHASE_ORDER_STATUS_LABELS,
  outsourcing_order: OUTSOURCING_ORDER_STATUS_LABELS,
  quality_inspection: QUALITY_STATUS_LABELS,
  purchase_receipt: {
    [PurchaseReceiptStatus.DRAFT]: '草稿', [PurchaseReceiptStatus.POSTED]: '已过账', [PurchaseReceiptStatus.CANCELLED]: '已取消',
  },
  shipment: {
    [ShipmentStatus.DRAFT]: '草稿', [ShipmentStatus.SHIPPED]: '已出货', [ShipmentStatus.CANCELLED]: '已取消',
  },
  release: {
    [ShipmentFinanceReleaseStatus.PENDING]: '待审批',
    [ShipmentFinanceReleaseStatus.APPROVED]: '已放行',
    [ShipmentFinanceReleaseStatus.REJECTED]: '已退回',
  },
  inventory_operation: {
    [InventoryOperationStatus.DRAFT]: '草稿',
    [InventoryOperationStatus.SUBMITTED]: '已提交',
    [InventoryOperationStatus.APPROVED]: '已批准待过账',
    [InventoryOperationStatus.POSTED]: '已过账',
    [InventoryOperationStatus.CANCELLED]: '已取消',
    [InventoryOperationStatus.REJECTED]: '已退回',
  },
  production_exception_decision: {
    [ProductionExceptionStatus.SUBMITTED]: '已提交',
    [ProductionExceptionStatus.APPROVED]: '已批准',
    [ProductionExceptionStatus.REJECTED]: '已拒绝',
    [ProductionExceptionStatus.CANCELLED]: '已取消',
  },
  execution: {
    [ProductionExceptionExecutionStatus.PENDING]: '待执行',
    [ProductionExceptionExecutionStatus.APPLIED]: '已执行',
    [ProductionExceptionExecutionStatus.REVERSED]: '已撤销',
  },
  engineering_material_request: {
    [MaterialRequestStatus.SUBMITTED]: '已提交',
    [MaterialRequestStatus.BOSS_APPROVED]: '老板已审核',
    [MaterialRequestStatus.APPROVED]: '已批准采购',
    [MaterialRequestStatus.REJECTED]: '已退回',
  },
}

export function isHistoryDocumentType(type) {
  return type === 'production_order' || type === 'finance_payment' ||
    (Object.hasOwn(statusLabels, type) && type !== 'release' && type !== 'execution')
}

function statusLabel(domain, status) {
  if (!status) return ''
  if (domain === 'production_order') return PRODUCTION_ORDER_STATUS_META[status]?.label || ''
  if (domain === 'finance_payment') return PAYMENT_STATUS_META[status]?.[0] || ''
  return Object.hasOwn(statusLabels, domain) && Object.hasOwn(statusLabels[domain], status)
    ? statusLabels[domain][status] : ''
}

// Actions do not determine the resulting state or audit risk.
const actionTones = {
  submit: 'info',
  generate: 'info',
  request_date: 'info',
  release: 'info',
  adjust_plan: 'info',
  replan_submit: 'info',
  replan_approve: 'success',
  replan_reject: 'warning',
  replan_withdraw: 'closed',
  handover: 'info',
  complete_terms: 'info',
  update_delivery: 'info',
  activate: 'success',
  approve: 'success',
  confirm: 'success',
  confirm_date: 'success',
  post: 'success',
  receive_more: 'success',
  ship: 'success',
  finance_release: 'success',
  pass: 'success',
  execute: 'success',
  boss_approve: 'success',
  finance_approve: 'success',
  reject: 'warning',
  finance_reject: 'warning',
  boss_reject: 'warning',
  finance_reject_request: 'warning',
  concession: 'warning',
  correct: 'warning',
  short_close: 'warning',
  fail: 'danger',
  cancel: 'danger',
  reverse: 'danger',
  close: 'closed',
  end_date: 'closed',
}

export function documentActionTone({ event_key: action, event_type: kind }) {
  if (kind === 'production_exception_decision' && action === 'reject') return 'danger'
  return Object.hasOwn(actionTones, action) ? actionTones[action] : 'neutral'
}

export function resultOnly(event) {
  return event.source === 'business' && event.payload?.origin === 'result'
}

// A missing pair belongs to the adjacent run only, not to other actions or pages.
export function resultRunLength(events, index) {
  if (!resultOnly(events[index]) || (index + 1 < events.length && resultOnly(events[index + 1]))) return 0
  let start = index
  while (start > 0 && resultOnly(events[start - 1])) start--
  return index - start + 1
}

function stateEvidence(kind, action, payload) {
  const release = kind === 'shipment' && ['finance_release', 'finance_reject'].includes(action)
  const execution = kind === 'production_exception_decision' && ['execute', 'reverse'].includes(action)
  const domain = release ? 'release' : execution ? 'execution' : kind
  const before = statusLabel(domain, payload.from_status)
  const after = statusLabel(domain, payload.to_status)
  const concession = kind === 'quality_inspection' && action === 'concession' && payload.to_status === QualityInspectionStatus.PASSED
  return {
    title: release ? '财务放行状态' : execution ? '执行状态' : '状态变化',
    before,
    after: concession ? QUALITY_RESULT_LABELS.CONCESSION : after,
    beforeTone: businessStatusTone(domain, payload.from_status),
    afterTone: concession ? businessStatusTone('quality_result', 'CONCESSION') : businessStatusTone(domain, payload.to_status),
  }
}

export function auditComparison(event) {
  const { event_key: action, event_type: kind, payload = {} } = event
  if ([APPROVAL_SETTINGS_APPLY_AUDIT_ACTION, PermissionCode.CUSTOMER_CONFIG_ACTIVATE, PermissionCode.CUSTOMER_CONFIG_ROLLBACK].includes(action)) {
    const { before, after } = getApprovalSettingsVersionEvidence(payload)
    return {
      title: '版本证据',
      left: '前一版',
      right: action === PermissionCode.CUSTOMER_CONFIG_ROLLBACK ? '恢复版' : '生效版',
      before,
      after,
      changed: before !== '未记录' && after !== '未记录' && before !== after,
    }
  }
  if (event.source !== 'business' || resultOnly(event) || payload.from_status === payload.to_status) return null
  const state = stateEvidence(kind, action, payload)
  return state.before && state.after ? { ...state, left: '变更前', right: '变更后', changed: true } : null
}

export function auditResultFields(event, { groupResultOnly = false } = {}) {
  const { event_key: action, event_type: kind, payload = {} } = event
  const result = []
  if (event.source === 'security') {
    const { login_method, account_hint, rpc_method, suppressed_count } = payload.after || {}
    if (login_method) result.push(['登录方式', { admin_login: '密码', sms_login: '短信', partner_login: '合作方' }[login_method] || '未记录'])
    if (account_hint) result.push(['账号提示', account_hint])
    if (rpc_method) result.push(['访问接口', rpc_method === 'unknown' ? '未登记接口' : rpc_method])
    if (suppressed_count) result.push(['同类省略记录', String(suppressed_count)])
  } else if (event.source === 'business') {
    if (resultOnly(event)) {
      if (action === 'reject' && ['sales_order', 'purchase_order'].includes(kind)) {
        result.push(['办理结果', '单据已取消', 'danger'])
      }
      if (!groupResultOnly) result.push(['前后状态', '未记录'])
    } else if (payload.from_status || payload.to_status) {
      const state = stateEvidence(kind, action, payload)
      if (!payload.from_status) result.push(['初始状态', state.after || '未记录', state.afterTone])
      else if (!state.before || !state.after) {
        result.push(['变更前', state.before || '未记录', state.beforeTone], ['变更后', state.after || '未记录', state.afterTone])
      } else if (payload.from_status === payload.to_status) {
        result.push(['状态', `仍为${state.after}`, state.afterTone])
      }
    }
    if (['cancel', 'reject', 'boss_reject', 'finance_reject', 'finance_reject_request', 'reverse', 'short_close'].includes(action) && !payload.reason) {
      result.push(['原因或说明', '未记录'])
    }
    if (payload.reason) result.push(['原因或说明', payload.reason])
    if (action === 'finance_release' || action === 'finance_reject') result.push(['放行范围', '本次仅处理财务放行，实际出货请核对出货记录。'])
    if (kind === 'production_exception_decision' && action === 'approve') result.push(['处理范围', '本次仅批准申请，实际执行另行记录。'])
  } else if (Array.isArray(payload.approval_changes)) {
    if (!payload.approval_changes.length) result.push(['审批责任', '所比较的审批规则与办理岗位未变化'])
    for (const row of payload.approval_changes) result.push([row.label, `${row.before} → ${row.after}`])
  } else if (action === PermissionCode.CUSTOMER_CONFIG_PUBLISH) {
    result.push(['保存版本', getApprovalSettingsVersionEvidence(payload).after], ['保存结果', '已保存，是否启用请核对生效记录'])
  } else if (event.source === 'sensitive_access' && ['business_list.export', 'business_list.export_operational'].includes(action)) {
    const detail = payload.after || {}
    result.push(['服务端结果', '已登记导出'], ['列表', detail.record_label], ['行数', String(detail.row_count)], ['列数', String(detail.column_count)], ['文件名摘要', detail.filename])
    result.push(['导出标识', detail.export_key])
    if (detail.scope) result.push(['历史来源', detail.scope])
  } else if (event.source === 'sensitive_access' && action === 'print_template.render_pdf') {
    result.push(['服务端结果', '已生成 PDF'], ['模板标识', payload.after?.template_key], ['文件大小', `${payload.after?.pdf_bytes} 字节`])
  } else if (event.source === 'sensitive_access') {
    result.push(['服务端结果', action === 'attachment.download' ? '已读取附件原件' : '已生成导出结果'], ['记录数', String(payload.record_count ?? '未记录')])
    if (action === 'attachment.download' && payload.target?.id) result.push(['附件编号', String(payload.target.id)])
  } else if (['admin_user.password.reset', 'admin_user.password.change'].includes(action)) {
    const reset = payload.after?.reset_to_temporary ? '已生成临时密码' : '已重置密码'
    result.push(['操作结果', action === 'admin_user.password.reset' ? reset : '已修改密码'])
  }
  if (Number.isSafeInteger(payload.after?.revoked_session_count)) result.push(['失效登录', `${String(payload.after.revoked_session_count)} 个`])
  return result
}

export function auditEvidenceSummary(event, { limit } = {}) {
  if (event.source === 'masterdata') return summarizeChange(event.payload, { limit })
  const comparison = auditComparison(event)
  const parts = []
  if (comparison) {
    parts.push(comparison.changed
      ? `${comparison.title}：${comparison.before} → ${comparison.after}`
      : `${comparison.left}：${comparison.before}，${comparison.right}：${comparison.after}`)
  }
  const fields = auditResultFields(event)
  for (const [name, value] of fields) parts.push(`${name}：${value}`)
  for (const { label, value } of event.payload?.references || []) parts.push(`${label}：${value}`)
  return (limit ? parts.slice(0, limit) : parts).join('；')
}

export function auditRowKey(event) {
  if (!Number.isSafeInteger(event.id) || event.id <= 0) return ''
  return event.source === 'business'
    ? [event.source, event.payload.origin, event.event_type, event.event_key, event.id].join('/')
    : String(event.id)
}
