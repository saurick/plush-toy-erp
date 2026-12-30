import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'

import { purchaseInvoiceAccess } from './purchaseInvoiceAccess.mjs'

export function getFinanceWorkspaceViews(moduleKey, adminProfile) {
  const can = (permission) => hasActionPermission(adminProfile, permission)
  const payments = can(PermissionCode.FINANCE_PAYMENT_READ)
  if (moduleKey === 'finance-payments') {
    return payments ? [{ value: 'payments', label: '收付款记录' }] : []
  }
  if (!['receivables', 'payables'].includes(moduleKey)) return []

  const payable = moduleKey === 'payables'
  const accounts = can(payable ? PermissionCode.FINANCE_PAYABLE_READ : PermissionCode.FINANCE_RECEIVABLE_READ)
  const records = can(PermissionCode.FINANCE_RECONCILIATION_READ)
  const views = []
  if (accounts) {
    views.push({ value: 'list', label: '账款列表' }, { value: 'due', label: '到期顺序' })
  }
  if (records) views.push({ value: 'records', label: '单笔核对' })
  if (payable && records && purchaseInvoiceAccess(adminProfile).read) {
    views.push({ value: 'invoice-checks', label: '采购三单核对' })
  }
  if (accounts && payments) {
    if (can(payable ? PermissionCode.SUPPLIER_READ : PermissionCode.CUSTOMER_READ)) {
      views.push({ value: 'statement', label: payable ? '供应期间对账' : '客户期间对账' })
    }
    if (payable && [
      PermissionCode.PURCHASE_RECEIPT_READ,
      PermissionCode.PURCHASE_RETURN_READ,
      PermissionCode.PURCHASE_RECEIPT_ADJUSTMENT_READ,
    ].every(can)) {
      views.push({ value: 'source-adjustments', label: '采购待调整' })
    }
    views.push({ value: 'credits', label: '账款调整' })
  }
  return views
}

export function resolveFinanceWorkspaceView({
  views,
  requestedView,
  savedView,
  hasRecordContext,
}) {
  if (views.some((view) => view.value === requestedView)) return requestedView
  if (hasRecordContext) {
    // 无显式核对视图的业务深链指向原账款，不能把原单 ID 交给另一类记录。
    return views.find(({ value }) => value === 'list' || value === 'payments')?.value
  }
  return views.some((view) => view.value === savedView)
    ? savedView
    : views[0]?.value
}

// 单笔核对与调整接口按各自读取权限返回双方记录，尚不支持按往来类型筛选。
// 在完整查询结果上统一切分，再计算同口径的状态计数、页数和导出范围。
export function financeAccountPage(rows, matches, { status, offset = 0, limit } = {}) {
  const scoped = rows.filter(matches)
  const counts = {}
  for (const row of scoped) {
    if (row.status) counts[row.status] = (counts[row.status] || 0) + 1
  }
  const filtered = status ? scoped.filter((row) => row.status === status) : scoped
  return {
    rows: limit ? filtered.slice(offset, offset + limit) : filtered,
    total: filtered.length,
    status_counts: counts,
  }
}
