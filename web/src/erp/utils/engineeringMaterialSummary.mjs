import { PurchaseOrderStatus, PurchaseOrderItemStatus } from '../../common/consts/statuses.generated.mjs'
import { BusinessTextPolicy } from '../../common/consts/policies.generated.mjs'
import {
  numeric20Scale6Units,
  numeric20Scale6TextFromUnits,
  addNumeric20Scale6Units,
} from './numeric20Scale6.mjs'
import { compareBOMUsage, multiplyBOMNumbers, sumBOMSourceNumbers, normalizeBOMSourceNumber, formatBOMSourceNumber } from './bomSourceValues.mjs'

export const materialRowKey = (item) => `${item.material_id}:${item.unit_id}`

export function materialSummaryProducts(sources = []) {
  return [
    ...new Map(
      sources.map((part) => [part.sales_order_item_id, part])
    ).values(),
  ]
}

// 只核对本次审批直接生成、仍有效的采购单。按原行列出，不以差额猜测补采或平均价格。
export function materialPurchaseLines(sources, commercial) {
  const result = new Map()
  const seen = new Set()
  for (const { order, lines } of sources) {
    if (![PurchaseOrderStatus.APPROVED, PurchaseOrderStatus.CLOSED].includes(order.lifecycle_status)) continue
    for (const line of lines) {
      if (line.purchase_order_id !== order.id || seen.has(line.id)) throw new Error('采购明细与订单不一致')
      seen.add(line.id)
      if (![PurchaseOrderItemStatus.OPEN, PurchaseOrderItemStatus.CLOSED].includes(line.line_status)) continue
      const key = materialRowKey(line)
      if (!result.has(key)) result.set(key, [])
      result.get(key).push({
        id: line.id,
orderNo: order.purchase_order_no,
quantity: line.purchased_quantity,
        ...(commercial ? { price: line.unit_price, amount: line.amount, currency: order.currency } : {}),
      })
    }
  }
  return result
}

export function materialProductUsage(parts) {
  const grouped = new Map()
  for (const part of parts) {
    if (!grouped.has(part.sales_order_item_id)) grouped.set(part.sales_order_item_id, { product: part, values: [] })
    grouped.get(part.sales_order_item_id).values.push(part.total_usage)
  }
  return Array.from(grouped.values(), ({ product, values }) => ({
    product,
    quantity: values.every((value) => normalizeBOMSourceNumber(value, { calculated: true })) ? sumBOMSourceNumbers(values) : null,
  }))
}

export function materialSummaryRows(request) {
  const parts = new Map()
  for (const part of request.sources || []) {
    const key = materialRowKey(part)
    if (!parts.has(key)) parts.set(key, [])
    parts.get(key).push(part)
  }
  return (request.items || []).map((item, index) => {
    const sources = parts.get(materialRowKey(item)) || []
    return {
      ...item,
      index,
      parts: sources,
      material_notes: [
        ...new Set(sources.map((part) => part.material_note).filter(Boolean)),
      ],
    }
  })
}

export function formatMaterialQuantity(value) {
  if (value === null || value === undefined || value === '') return '—'
  const text = normalizeBOMSourceNumber(value, { calculated: true })
  if (!text) return '—'
  const [integer, fraction] = text.split('.')
  return (
    integer.replace(/\B(?=(\d{3})+(?!\d))/gu, ',') +
    (fraction ? `.${fraction}` : '')
  )
}

export function formatMaterialSourceQuantity(value, numberFormat) {
  return numberFormat ? formatBOMSourceNumber(value, numberFormat) || '—' : formatMaterialQuantity(value)
}

export function materialSummaryTotals(items = []) {
  const units = new Map()
  for (const item of items) {
    const quantity = numeric20Scale6Units(item.required_quantity)
    if (quantity !== null) {
      const group = units.get(item.unit_id) || {
        name: item.unit_name,
        quantity: '0',
      }
      group.quantity = addNumeric20Scale6Units(group.quantity, quantity)
      units.set(item.unit_id, group)
    }
  }
  return {
    units: [...units].map(([id, group]) => ({
      id,
      name: group.name,
      quantity: numeric20Scale6TextFromUnits(group.quantity),
    })),
  }
}

export function materialStockQuantity(reference, item) {
  if (reference?.status !== 'AVAILABLE') return null
  const matching = reference.items.filter(
    (row) => row.material_id === item.material_id
  )
  const row = matching.find((stock) => stock.unit_id === item.unit_id)
  // A different stock unit cannot be treated as zero or converted implicitly.
  return row ? row.quantity : matching.length ? null : '0'
}

export function materialNoteFits(value) {
  return [...String(value || '').trim()].length <= BusinessTextPolicy.noteMaxCharacters
}

// 基准只用申请时同材料、同单位的 BOM 快照。库存和当前 BOM 不参与计算。
export function materialReviewRows(request) {
  return materialSummaryRows(request).map((item) => {
    const usage = item.parts.map((part) => multiplyBOMNumbers([part.production_quantity, part.unit_usage]))
    const complete = usage.length > 0 && usage.every((value) => value && value !== '0')
    const net = complete ? sumBOMSourceNumbers(usage) : ''
    return { ...item, net, difference: compareBOMUsage(item.required_quantity, net) }
  })
}
