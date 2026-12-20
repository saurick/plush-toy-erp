import { PurchaseOrderStatus } from '../../../common/consts/statuses.generated.mjs'
import { formatNumeric20Scale6Summary } from '../../utils/numeric20Scale6.mjs'

export function purchaseOrderReceiptProgressText(order) {
  const progress = order?.receipt_progress
  if (!progress) return ''
  if (progress.needs_review) return '待核对'
  if (order.lifecycle_status === PurchaseOrderStatus.CLOSED && !progress.all_inbound) {
    return order.settlement_mode === 'short' ? '提前关闭 · 未收齐' : '已关闭 · 未收齐'
  }
  if (progress.awaiting_inspection) return '已到齐 · 待检'
  if (!progress.has_registered) return '未到货'
  if (progress.all_registered && !progress.has_inbound) return '已到齐 · 待处理'

  const line = progress.single_line
  if (line && !progress.all_inbound) {
    const ordered = formatNumeric20Scale6Summary(line.purchased_quantity)
    const registered = formatNumeric20Scale6Summary(line.registered_quantity)
    const inbound = formatNumeric20Scale6Summary(line.effective_received_quantity)
    return `已登记 ${registered} / ${ordered} ${line.unit_name} · 已入库 ${inbound} ${line.unit_name}`
  }
  if (progress.all_inbound) {
    return line ? `已全部入库 ${formatNumeric20Scale6Summary(line.effective_received_quantity)} ${line.unit_name}` : '已全部入库'
  }
  if (progress.all_registered) return '已到齐 · 部分入库'
  return progress.has_inbound ? '部分到货 · 部分入库' : '部分到货'
}
