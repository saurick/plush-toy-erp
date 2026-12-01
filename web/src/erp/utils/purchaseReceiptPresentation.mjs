import { formatUnitQuantitySummary } from './sourceOrderAmounts.mjs'

export function isPartiallyPostedPurchaseReceipt(receipt) {
  if (Number(receipt?.pending_inbound_lines) > 0) return true
  const lines = receipt?.items
  return Array.isArray(lines) &&
    lines.some((item) => item?.posted === true) &&
    lines.some((item) => item?.posted === false)
}

export function purchaseReceiptLineInboundLabel(item) {
  if (item?.posted === true) return '已入库'
  if (item?.posted !== false) return '入库结果待核对'
  return item.rejection_disposed === true ? '已拒收处置' : '尚未入库'
}

export function purchaseReceiptQuantitySummary(items, unitOptions) {
  const lines = Array.isArray(items) ? items : []
  const posted = lines.filter((item) => item?.posted === true)
  const disposed = lines.filter((item) => item?.posted === false && item.rejection_disposed === true)
  const confirmed = lines.length > 0 && lines.every((item) => typeof item?.posted === 'boolean')
  return {
    received: formatUnitQuantitySummary(lines, 'quantity', unitOptions),
    posted: confirmed
      ? formatUnitQuantitySummary(posted, 'quantity', unitOptions, { emptyText: posted.length ? '待核对' : '0' })
      : '待核对',
    disposed: formatUnitQuantitySummary(disposed, 'quantity', unitOptions, { emptyText: '' }),
  }
}
