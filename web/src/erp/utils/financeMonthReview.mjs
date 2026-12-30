import { PermissionCode as P } from '../../common/consts/permissions.generated.mjs'
import { canReviewCosts } from './productionCost.mjs'
import { isReviewMonth } from './monthlyCostTrial.mjs'
import { hasActionPermission } from './masterDataOrderView.mjs'

export function canReadMonthReview(profile, item) {
  const keys = [
    P.FINANCE_REPORT_READ,
    P.FIELD_FINANCE_SETTLEMENT_READ,
    P.FINANCE_PAYMENT_READ,
  ]
  if (!['settlement', 'supply', 'cost', 'handoff', 'cash'].includes(item)) {
    return false
  }
  if (['handoff', 'cost'].includes(item) && !canReviewCosts(profile)) {
    return false
  }
  if (['settlement', 'supply', 'handoff'].includes(item)) {
    keys.push(
      P.FINANCE_INVOICE_READ,
      P.FINANCE_RECEIVABLE_READ,
      P.FINANCE_PAYABLE_READ,
      P.FINANCE_RECONCILIATION_READ
    )
  }
  if (['supply', 'handoff'].includes(item)) {
    keys.push(
      P.FIELD_PROCUREMENT_COMMERCIAL_READ,
      P.FIELD_SALES_COMMERCIAL_READ,
      P.PURCHASE_ORDER_READ,
      P.PURCHASE_RECEIPT_READ,
      P.QUALITY_INSPECTION_READ,
      P.PURCHASE_RETURN_READ,
      P.PURCHASE_RECEIPT_ADJUSTMENT_READ,
      P.SHIPMENT_READ,
      P.OUTSOURCING_FACT_READ,
      P.OUTSOURCING_ORDER_READ
    )
  }
  return keys.every((key) => hasActionPermission(profile, key))
}

const validCounts = (counts) =>
  counts &&
  typeof counts === 'object' &&
  !Array.isArray(counts) &&
  Object.values(counts).every((n) => Number.isSafeInteger(n) && n >= 0)

export function requireMonthReview(review, request) {
  if (
    !review ||
    review.period !== request.period ||
    review.item !== request.item ||
    typeof review.basis !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(review.basis) ||
    !Number.isSafeInteger(review.revision) ||
    review.revision < 0 ||
    !validCounts(review.counts) ||
    (review.later_payments !== undefined &&
      (!Array.isArray(review.later_payments) ||
        review.item !== 'cash' ||
        review.later_payments.some(
          (l) =>
            l?.kind !== 'later' ||
            !l.key ||
            !l.title ||
            !l.account ||
            !l.amount ||
            !l.currency
        ))) ||
    !Array.isArray(review.lines) ||
    review.lines.some(
      (r) =>
        !r?.key ||
        !r.title ||
        ![
          'reference',
          'stop',
          'info',
          'balance',
          'payment',
          'difference',
          'invoice',
          'followup',
          'account',
          'carry',
        ].includes(r.kind)
    ) ||
    new Set(review.lines.map((r) => r.key)).size !== review.lines.length ||
    !Array.isArray(review.open_periods) ||
    !review.open_periods.every(isReviewMonth) ||
    (review.can_approve && !review.submitted) ||
    (review.submitted &&
      (review.confirmed ||
        review.changed ||
        !review.can_confirm ||
        review.history?.[0]?.evidence?.action !== 'submit')) ||
    ![
      review.changed,
      review.can_confirm,
      review.confirmed,
      review.submitted,
      review.can_approve,
    ].every((v) => typeof v === 'boolean') ||
    !Array.isArray(review.history) ||
    review.history.length !== Math.min(10, review.revision) ||
    review.history.some(
      (row, i) =>
        !row ||
        row.revision !== review.revision - i ||
        typeof row.confirmed !== 'boolean' ||
        typeof row.actor !== 'string' ||
        !row.actor ||
        typeof row.note !== 'string' ||
        !row.note ||
        !Number.isFinite(Date.parse(row.saved_at)) ||
        !validCounts(row.counts)
    ) ||
    (review.confirmed &&
      (review.changed ||
        !review.can_confirm ||
        review.history[0]?.evidence?.action !== 'approve' ||
        !review.history[0]?.confirmed)) ||
    (request.expected_revision !== undefined &&
      review.revision <= request.expected_revision)
  ) {
    throw Object.assign(new Error('月末核对结果不完整，请重新读取'), {
      isInvalidResponse: true,
    })
  }
  return review
}

export function monthReviewCounts(item, counts) {
  const lines =
    item === 'cash'
      ? []
      : [
          ['RECEIVABLE', '应收'],
          ['PAYABLE', '应付'],
          ['RECONCILIATION', '单笔对账'],
          ['cancel', '取消'],
          ['allocation', '核销及冲销'],
          ['adjustment', '账款调整'],
        ]
  lines.push(
    ['RECEIPT', '收款'],
    ['DISBURSEMENT', '付款'],
    ['reverse', '收付冲销']
  )
  return (
    lines
      .filter(([key]) => counts[key])
      .map(([key, name]) => `${name} ${counts[key]} 笔`)
      .join('、') || '本月暂无入账或冲销记录'
  )
}

export function monthReviewReminder(review) {
  const c = review.counts
  const pending = [
    ['pending_fact', '财务草稿'],
    ['pending_check', '未完成的单笔对账'],
    ['pending_payment', '未入账收付款'],
  ]
    .filter(([key]) => c[key])
    .map(([key, name]) => `${name} ${c[key]} 笔`)
  if (pending.length) return `请先处理${pending.join('、')}`
  const stops = review.lines.filter((r) => r.kind === 'stop')
  if (stops.length) return `${stops.length} 项待办 · ${stops[0].title}`
  if (!review.can_confirm) return '尚未到检查月份'
  if (review.submitted) {
    return review.can_approve
      ? '请核实提交依据并复核'
      : '等待另一名有权限的人员复核'
  }
  if (!review.changed && review.history[0]?.evidence?.action === 'draft') {
    return `已暂存 · 待处理 ${review.history[0].evidence.problems.length} 项`
  }
  if (!review.changed && review.history[0]?.evidence?.action === 'return') {
    return '已退回，请查看原因并补充依据'
  }
  if (review.changed) return '业务依据已变化，请重新核对'
  if (review.confirmed) {
    return (
      review.history[0].actor + (review.item === 'cash' ? ' 已交接' : ' 已核对')
    )
  }
  if (review.item === 'cost') return '请核对工单覆盖范围、暂估和成本变动'
  if (review.item === 'supply') return '请核实出货、采购和委外账款及三单差异'
  if (review.item === 'handoff') return '请分别登记总账、折旧和税务交接回执'
  return review.item === 'cash'
    ? '请核对银行流水和现金日记账，登记交接依据'
    : '请按往来方和币种核实余额及差额'
}

export function statementDates(month, today) {
  if (!isReviewMonth(month) || month === today.slice(0, 7)) {
    return { date_from: `${today.slice(0, 7)}-01`, date_to: today }
  }
  const [year, number] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate()
  return { date_from: `${month}-01`, date_to: `${month}-${last}` }
}
