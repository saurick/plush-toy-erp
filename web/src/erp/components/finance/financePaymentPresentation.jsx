import React from 'react'
import { BusinessStatusTag } from '../business-list/BusinessEventMark.jsx'
import {
  FinanceAllocationStatus,
  FinancePaymentDirection,
  FinancePaymentKind,
} from '../../../common/consts/statuses.generated.mjs'
import { PAYMENT_STATUS_META } from './financePaymentStatus.mjs'

export { PAYMENT_STATUS_META }

const PAYMENT_KIND_LABELS = Object.freeze({
  [FinancePaymentKind.SETTLEMENT]: '应收应付结算',
  [FinancePaymentKind.ADVANCE]: '订单预收 / 预付',
  [FinancePaymentKind.REFUND]: '实际退款',
})

export function paymentKindLabel(kind, empty = '用途待核对') {
  return PAYMENT_KIND_LABELS[kind] || (kind ? '用途待核对' : empty)
}

export const PAYMENT_KIND_FILTERS = [
  { value: '', label: '全部用途' },
  ...Object.entries(PAYMENT_KIND_LABELS).map(([value, label]) => ({ value, label })),
]

export const PAYMENT_STORAGE_PREFIX = 'plush-erp:finance-payment:last:v1:'

export const FINANCE_PAYMENT_COLUMN_ORDER_KEY = 'finance-payments-records'

export const FINANCE_CREDIT_NOTE_COLUMN_ORDER_KEY =
  'finance-credit-notes-records'

export const PAYMENT_STATUS_OPTIONS = [
  { value: '', label: '全部状态' },
  ...Object.entries(PAYMENT_STATUS_META).map(([value, [label]]) => ({
    value,
    label,
  })),
]

export const PAYMENT_DIRECTION_OPTIONS = [
  { value: '', label: '全部方向' },
  { value: FinancePaymentDirection.RECEIPT, label: '收款' },
  { value: FinancePaymentDirection.DISBURSEMENT, label: '付款' },
]

export const CREDIT_STATUS_OPTIONS = [
  { value: '', label: '全部状态' },
  { value: FinanceAllocationStatus.POSTED, label: '已调整' },
  { value: FinanceAllocationStatus.REVERSED, label: '冲销记录' },
]

export function paymentStatus(value) {
  const [label, color] = PAYMENT_STATUS_META[value] || ['状态待核对', 'default']
  return <BusinessStatusTag color={color}>{label}</BusinessStatusTag>
}

export function paymentStatusLabel(value) {
  return PAYMENT_STATUS_META[value]?.[0] || '状态待核对'
}

export function creditStatusLabel(value) {
  return value === FinanceAllocationStatus.REVERSED ? '冲销记录' : '已调整'
}

export function financeFactTypeLabel(value) {
  return value === 'RECEIVABLE' ? '应收' : '应付'
}

export function paymentAllocationExportValue(record) {
  const allocations = Array.isArray(record?.allocations)
    ? record.allocations
    : []
  if (allocations.length === 0) return '0 笔'

  return allocations
    .map((item, index) => {
      const factNo = item?.finance_fact_no || `核销明细 ${index + 1}`
      const currency = item?.currency || record?.currency || ''
      const amount = String(item?.amount ?? '').trim()
      const status =
        item?.status === FinanceAllocationStatus.REVERSED ? '已冲销' : '已过账'
      return [factNo, amount && `${amount}${currency ? ` ${currency}` : ''}`, status]
        .filter(Boolean).join(' / ')
    })
    .join('；')
}

export function partyOption(record, fallback) {
  const code = String(
    record?.customer_code || record?.supplier_code || record?.code || ''
  ).trim()
  const name = String(
    record?.name || record?.customer_name || record?.supplier_name || ''
  ).trim()
  return {
    value: Number(record?.id),
    identity: { name: name || fallback, code },
    label: [code, name].filter(Boolean).join(' ') || fallback,
  }
}

export function paymentSourceDocument(record) {
  if (record?.kind === FinancePaymentKind.REFUND) {
    return {
      type: 'FINANCE_PAYMENT',
id: record.refund_of_payment_id,
number: record.refund_of_payment_no,
      label: '原收付款单',
fallback: '原收付款单待核对',
    }
  }
  if (record?.kind === FinancePaymentKind.ADVANCE) {
    return {
      type: record.source_type,
id: record.source_id,
number: record.source_no,
      fallback: '关联订单待核对',
    }
  }
  const allocations = Array.isArray(record?.allocations) ? record.allocations : []
  if (record?.kind === FinancePaymentKind.SETTLEMENT && allocations.length === 1 && allocations[0]) {
    const fact = allocations[0]
    return {
      type: 'FINANCE_FACT',
id: fact.finance_fact_id,
number: fact.finance_fact_no,
      factType: fact.finance_fact_type,
      label: ['RECEIVABLE', 'PAYABLE'].includes(fact.finance_fact_type) ? financeFactTypeLabel(fact.finance_fact_type) : '账款',
      fallback: '1 笔核销记录',
    }
  }
  return { fallback: allocations.length ? `${String(allocations.length)} 笔核销记录` : '' }
}

export function paymentSourceReference(record, { emptyText = '—', numberOnly = false } = {}) {
  const { number, fallback } = paymentSourceDocument(record)
  return number || (numberOnly ? '' : fallback || emptyText)
}
