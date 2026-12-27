import {
  normalizeUnitPrecision,
  standardUnitForLabel,
  standardUnitLabels,
} from './unitQuantity.mjs'
import { InventoryLotStatus } from '../../common/consts/statuses.generated.mjs'

const INVENTORY_LOT_STATUS_LABELS = Object.freeze({
  [InventoryLotStatus.ACTIVE]: '可用',
  [InventoryLotStatus.HOLD]: '冻结',
  [InventoryLotStatus.REJECTED]: '不合格',
  [InventoryLotStatus.DISABLED]: '停用',
})

export function inventoryLotStatusLabel(status) {
  const key = String(status || '').trim()
  return INVENTORY_LOT_STATUS_LABELS[key] || (key ? '批次状态待核对' : '')
}

export function referenceOptionID(value) {
  const id = Number(value || 0)
  return Number.isFinite(id) && id > 0 ? id : undefined
}

function compactParts(parts = []) {
  return parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ')
}

export function uniqueReferenceOptions(records, toOption) {
  const seen = new Set()
  const options = (Array.isArray(records) ? records : [])
    .map(toOption)
    .filter((option) => option && referenceOptionID(option.value))
    .filter((option) => {
      const key = Number(option.value)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  return toOption === unitOption ? sortUnitOptions(options) : options
}

export function referenceLabel(options, value, fallbackPrefix = '记录', { emptyText = '-' } = {}) {
  const normalizedValue = referenceOptionID(value)
  if (!normalizedValue) return emptyText
  const matched = (Array.isArray(options) ? options : []).find(
    (option) => option?.value === normalizedValue
  )
  return matched?.label || `${fallbackPrefix}已关联`
}

export const PRODUCT_SKU_LABEL = '产品规格（SKU）'

export function businessSubjectLabel(subjectType, fallback = '') {
  switch (String(subjectType ?? '').trim().toUpperCase()) {
    case 'MATERIAL': return '材料'
    case 'PRODUCT': return '产品'
    case 'PRODUCT_SKU': return PRODUCT_SKU_LABEL
    case 'WIP': return '在制品（WIP）'
    case 'PROCESS': return '工序'
    case 'OTHER': return '其他业务'
    default: return fallback
  }
}

export function materialOption(material = {}) {
  const value = referenceOptionID(material.id)
  if (!value) return null
  return {
    value,
    identity: { name: compactParts([material.name]), code: material.code || '' },
    label: compactParts([
      material.code || '材料已关联',
      material.name,
      material.supplier_name,
      material.supplier_item_no,
      material.spec,
      material.color,
    ]),
  }
}

export function productOption(product = {}) {
  const value = referenceOptionID(product.id)
  if (!value) return null
  return {
    value,
    identity: { name: compactParts([product.name]), code: product.code || '', styleNo: product.style_no || '' },
    label: compactParts([
      product.code || '产品已关联',
      product.name,
      product.style_no,
    ]),
  }
}

export function productReferenceLabel(options, value, { emptyText = '-', overviewNumbers } = {}) {
  if (!overviewNumbers?.size) return referenceLabel(options, value, '产品', { emptyText })
  const id = referenceOptionID(value)
  const identity = (Array.isArray(options) ? options : []).find((option) => option.value === id)?.identity
  if (!identity) return referenceLabel(options, value, '产品', { emptyText })
  const extraNumber = (number) => overviewNumbers.has(String(number ?? '').trim()) ? '' : number
  return compactParts([extraNumber(identity.code), identity.name, extraNumber(identity.styleNo)]) || '产品已关联'
}

export function productSKUOption(sku = {}) {
  const value = referenceOptionID(sku.id)
  if (!value) return null
  return {
    value,
    identity: { name: compactParts([sku.sku_name || sku.customer_sku || sku.barcode]), code: sku.sku_code || '' },
    label: compactParts([
      sku.sku_code || `${PRODUCT_SKU_LABEL}已关联`,
      sku.sku_name || sku.customer_sku || sku.barcode,
      sku.color,
      sku.size,
    ]),
  }
}

export function unitOption(unit = {}) {
  const value = referenceOptionID(unit.id)
  if (!value) return null
  const name = String(unit.name ?? '').trim()
  const code = String(unit.code ?? '').trim()
  const label = name || code || '单位已关联'
  const aliases = standardUnitForLabel(name)?.aliases || []
  return {
    value,
    label,
    suffixLabel: label,
    searchText: [label, code, ...aliases].filter(Boolean).join(' '),
    title: label,
    precision: normalizeUnitPrecision(unit.precision),
  }
}

export function sortUnitOptions(options) {
  const names = standardUnitLabels()
  const rank = (label) =>
    names.includes(label) ? names.indexOf(label) : names.length
  return [...options].sort(
    (a, b) =>
      rank(a.label) - rank(b.label) || a.label.localeCompare(b.label, 'zh-CN')
  )
}

function partyOption(party, fallbackLabel) {
  const value = referenceOptionID(party.id)
  if (!value) return null
  const name = String(party.name ?? '').trim()
  const shortName = String(party.short_name ?? '').trim()
  return {
    value,
    identity: { name: name || shortName, code: party.code || '' },
    label: compactParts([
      party.code || `${fallbackLabel}已关联`,
      name,
      shortName !== name ? shortName : '',
    ]),
  }
}

export function customerOption(customer = {}) {
  return partyOption(customer, '客户')
}

export function supplierOption(supplier = {}) {
  return partyOption(supplier, '供应商')
}

export function processOption(process = {}) {
  const value = referenceOptionID(process.id)
  if (!value) return null
  return {
    value,
    identity: { name: compactParts([process.name]), code: process.code || '' },
    label: compactParts([
      process.code || '工序已关联',
      process.name,
      process.category,
    ]),
    disabled:
      process.is_active === false || process.outsourcing_enabled !== true,
  }
}

export function salesOrderOption(order = {}) {
  const value = referenceOptionID(order.id)
  if (!value) return null
  return {
    value,
    label: compactParts([
      order.order_no || order.document_no || '销售订单已关联',
      order.customer_snapshot?.name || order.customer_name_snapshot,
    ]),
  }
}

export function salesOrderItemOption(item = {}) {
  const value = referenceOptionID(item.id)
  if (!value) return null
  return {
    value,
    label: compactParts([
      item.line_no ? `第 ${item.line_no} 行` : '销售订单行已关联',
      item.product_name_snapshot || item.product_snapshot?.name,
      item.quantity,
    ]),
  }
}

export function purchaseOrderItemOption(item = {}) {
  const value = referenceOptionID(item.id)
  if (!value) return null
  return {
    value,
    label: compactParts([
      item.line_no ? `第 ${item.line_no} 行` : '采购订单行已关联',
      item.material_name_snapshot || item.material_snapshot?.name,
      item.quantity,
    ]),
  }
}

export function purchaseReceiptOption(receipt = {}) {
  const value = referenceOptionID(receipt.id)
  if (!value) return null
  return {
    value,
    label: compactParts([
      receipt.receipt_no || '采购入库已关联',
      receipt.supplier_name,
      receipt.status,
    ]),
  }
}

export function shipmentOption(shipment = {}) {
  const value = referenceOptionID(shipment.id)
  if (!value) return null
  return {
    value,
    label: compactParts([
      shipment.shipment_no || '出货单已关联',
      shipment.customer_snapshot,
      shipment.status,
    ]),
  }
}

export function purchaseReceiptItemOption(item = {}) {
  const value = referenceOptionID(item.id)
  if (!value) return null
  return {
    value,
    label: compactParts([
      item.source_line_no || '入库行已关联',
      item.material_name_snapshot || item.material_snapshot?.name,
      item.lot_no,
      item.quantity,
    ]),
  }
}

export function inventoryLotOption(lot = {}) {
  const value = referenceOptionID(lot.id || lot.lot_id)
  if (!value) return null
  return {
    value,
    identity: { name: lot.lot_no || '批次已关联', code: compactParts([lot.supplier_lot_no, inventoryLotStatusLabel(lot.status)]) },
    label: compactParts([
      lot.lot_no || '批次已关联',
      lot.supplier_lot_no,
      inventoryLotStatusLabel(lot.status),
    ]),
  }
}

export function warehouseOptionFromRecord(record = {}) {
  const value = referenceOptionID(record.warehouse_id || record.id)
  if (!value) return null
  const warehouseName = record.warehouse_name || record.name
  const warehouseCode = record.warehouse_code || record.code
  return {
    value,
    identity: { name: warehouseName || '', code: warehouseCode || '' },
    ...(record.type || record.warehouse_type
      ? { type: record.type || record.warehouse_type }
      : {}),
    ...(typeof record.is_active === 'boolean'
      ? { is_active: record.is_active }
      : {}),
    label:
      warehouseName || warehouseCode
        ? compactParts([warehouseName, warehouseCode])
        : '仓库已关联',
  }
}

export function productionReferenceIdentity(type, option = {}) {
  if (option.identity) return option.identity
  const names = {
    product: option.name || option.code,
    product_sku: option.sku_name || option.sku_code,
    unit: option.unit_name || option.unit_code,
    active_bom: option.bom_version,
    sales_order_item: option.sales_order_no
      ? compactParts([option.sales_order_no, option.sales_line_no ? `第 ${option.sales_line_no} 行` : ''])
      : '',
  }
  return names[type] ? { name: names[type] } : undefined
}
