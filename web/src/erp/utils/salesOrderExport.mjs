import { SalesOrderExportPolicy } from '../../common/consts/policies.generated.mjs'

export function validateSalesOrderExport(data) {
  const rows = data?.sales_orders
  if (
    !Array.isArray(rows) || !Number.isSafeInteger(data?.total) ||
    data.total !== rows.length || data.total > SalesOrderExportPolicy.maxRows ||
    rows.some((row) => !Number.isSafeInteger(row?.id) || row.id <= 0) ||
    new Set(rows.map((row) => row.id)).size !== rows.length ||
    new TextEncoder().encode(JSON.stringify(data)).byteLength > SalesOrderExportPolicy.maxBytes
  ) {
    const error = new Error('销售订单导出内容不完整，请重新读取')
    error.isInvalidResponse = true
    throw error
  }
  return rows
}

// 单头、明细和出货批次属于同一快照。以单头顺序分组，不能静默忽略游离行。
export function validateSalesWorkbook(data, delivery) {
  const orders = validateSalesOrderExport(data)
  const lines = data.sales_order_items
  const batches = delivery ? data.shipments : []
  const invalid = () => {
    const error = new Error('销售明细与订单不一致，请刷新后重新导出')
    error.isInvalidResponse = true
    throw error
  }
  if (!Array.isArray(lines) || !Array.isArray(batches) ||
      (!delivery && 'shipments' in data)) invalid()
  const byOrder = new Map(orders.map((order) => [
    order.id, { order, items: [], shipments: [] },
  ]))
  let size = lines.length
  for (const [records, key] of [[lines, 'items'], [batches, 'shipments']]) {
    const seen = new Set()
    for (const record of records) {
      const parent = byOrder.get(record?.sales_order_id)
      if (!parent || !Number.isSafeInteger(record.id) || record.id <= 0 || seen.has(record.id)) invalid()
      if (key === 'shipments') {
        if (!Array.isArray(record.items) || !record.items.length) invalid()
        size += record.items.length
      }
      seen.add(record.id)
      parent[key].push(record)
    }
  }
  if (size > SalesOrderExportPolicy.maxRows) invalid()
  for (const { order, items } of byOrder.values()) {
    if (order.item_count !== items.length || !Number.isSafeInteger(order.version) || order.version <= 0) invalid()
  }
  return [...byOrder.values()]
}
