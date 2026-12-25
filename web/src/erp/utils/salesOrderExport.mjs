import { WorkbookExportPolicy } from '../../common/consts/policies.generated.mjs'

import { groupWorkbookItems, invalidWorkbook, workbookHeaders, workbookIndex } from './workbookSnapshot.mjs'

export function validateSalesOrderExport(data) {
  return workbookHeaders(data, 'sales_orders', '销售订单导出内容不完整，请重新读取')
}

export function validateSalesWorkbook(data, delivery) {
  const orders = validateSalesOrderExport(data)
  const lines = data.sales_order_items
  const groups = groupWorkbookItems(orders, lines, 'sales_order_id')
  if (!delivery && 'shipments' in data) invalidWorkbook()
  const byOrder = new Map()
  for (const order of orders) {
    if (!Number.isSafeInteger(order.version) || order.version <= 0) invalidWorkbook()
    byOrder.set(order.id, { order, items: groups.get(order.id), shipments: [] })
  }
  let size = lines.length
  for (const batch of workbookIndex(delivery ? data.shipments : []).values()) {
    const parent = byOrder.get(batch.sales_order_id)
    if (!parent || !Array.isArray(batch.items) || !batch.items.length) invalidWorkbook()
    size += batch.items.length
    if (size > WorkbookExportPolicy.maxRows) invalidWorkbook()
    parent.shipments.push(batch)
  }
  return [...byOrder.values()]
}
