import {
  SalesOrderStatus,
  ShipmentStatus,
} from '../../common/consts/statuses.generated.mjs'
import { WorkbookExportPolicy } from '../../common/consts/policies.generated.mjs'
import { groupWorkbookItems, workbookHeaders, workbookIndex } from './workbookSnapshot.mjs'
import { productOption } from './referenceSelectOptions.mjs'
import { excelQuantity } from './businessWorkbook.mjs'
import { isBOMDecimalText } from './bomSourceValues.mjs'
import {
  SALES_ORDER_STATUS_LABELS,
  formatUnixDate,
  statusText,
} from './masterDataOrderView.mjs'
import {
  numeric20Scale6QuantityUnits,
  addNumeric20Scale6Units,
} from './numeric20Scale6.mjs'

export class WorkbookIssue extends Error {}

function requireComplete(condition) {
  if (!condition) {
    throw new WorkbookIssue('来源记录不完整或已变化，请刷新列表后重新核对')
  }
}

// 仅用于仍需按单核对版本的接口。限制在途请求，按筛选顺序收集，失败时取消同批余下请求。
const DETAIL_WINDOW = 4
export async function collectDetails(records, load, signal, progress) {
  if (!records?.length) throw new WorkbookIssue('当前没有可导出的记录')
  const limit = WorkbookExportPolicy.maxRows
  let size = 0
  let bytes = 0
  const encoder = new TextEncoder()
  const checkSize = (count) => {
    if (count > limit) {
      throw new WorkbookIssue(`明细超过 ${limit} 行，请缩小筛选范围后分批导出`)
    }
  }
  checkSize(records.reduce((total, row) => total + (row.item_count ?? 0), 0))
  const result = []
  const batch = new AbortController()
  const cancel = () => batch.abort()
  signal.throwIfAborted()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (let start = 0; start < records.length; start += DETAIL_WINDOW) {
      const group = records.slice(start, start + DETAIL_WINDOW)
      const loaded = await Promise.all(
        group.map((record) => load(record, batch.signal))
      )
      for (const [index, detail] of loaded.entries()) {
        signal.throwIfAborted()
        const record = group[index]
        bytes += encoder.encode(JSON.stringify(detail)).byteLength
        if (bytes > WorkbookExportPolicy.maxBytes) {
          throw new WorkbookIssue('明细数据过大，请缩小筛选范围后分批导出')
        }
        requireComplete(
          Array.isArray(detail.items) &&
            (record.item_count == null || record.item_count === detail.items.length)
        )
        size += detail.items.length
        checkSize(size)
        result.push(detail)
      }
      progress(result.length, records.length)
      signal.throwIfAborted()
    }
  } catch (error) {
    cancel()
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
  }
  return result
}

function unitName(units, id) {
  const name = units.get(id)
  if (!name) throw new WorkbookIssue('明细单位未找到，请核对单位资料后再导出')
  return name
}

export function salesDetailSheets(
  details,
  { delivery, units, showDate, showSource }
) {
  const orders = {
    name: '订单明细',
    headers: [
      '订单编号',
      '行号',
      '状态',
      '客户',
      ...(showSource ? ['客户订单号'] : []),
      '产品需求',
      '客户款号',
      '颜色',
      ...(showDate ? ['当前交期'] : []),
      '单位',
      '订单数量',
      ...(delivery ? ['已出货数', '未出货数'] : []),
    ],
    rows: [],
  }
  const batches = {
    name: '出货明细',
    headers: [
      '订单编号',
      '行号',
      '出货单号',
      '实际出货日期',
      '单位',
      '出货数量',
    ],
    rows: [],
  }
  // 接口校验订单 ID，工作簿使用订单编号关联两张表，须排除不同来源的同号单。
  const orderNumbers = new Set()
  const shipmentItems = new Set()
  for (const { order, items, shipments } of details) {
    const byID = new Map()
    const lineNumbers = new Set()
    const delivered = new Map()
    requireComplete(
      order.order_no &&
        !orderNumbers.has(order.order_no) &&
        (!delivery || Array.isArray(shipments))
    )
    orderNumbers.add(order.order_no)
    for (const line of items) {
      requireComplete(
        line.sales_order_id === order.id &&
          line.id > 0 &&
          !byID.has(line.id) &&
          line.line_no > 0 &&
          !lineNumbers.has(line.line_no) &&
          numeric20Scale6QuantityUnits(line.ordered_quantity) !== null
      )
      byID.set(line.id, line)
      lineNumbers.add(line.line_no)
    }
    for (const shipment of delivery ? shipments : []) {
      requireComplete(
        shipment.sales_order_id === order.id &&
          shipment.status === ShipmentStatus.SHIPPED &&
          shipment.shipment_no &&
          shipment.shipped_at > 0 &&
          shipment.items?.length
      )
      for (const item of shipment.items) {
        const line = byID.get(item.sales_order_item_id)
        const quantity = numeric20Scale6QuantityUnits(item.quantity)
        requireComplete(
          line &&
            item.shipment_id === shipment.id &&
            item.id > 0 &&
            !shipmentItems.has(item.id) &&
            line.unit_id === item.unit_id &&
            quantity !== null &&
            quantity !== '0'
        )
        shipmentItems.add(item.id)
        delivered.set(
          line.id,
          addNumeric20Scale6Units(delivered.get(line.id) || '0', quantity)
        )
        batches.rows.push([
          order.order_no,
          line.line_no,
          shipment.shipment_no,
          formatUnixDate(shipment.shipped_at),
          unitName(units, item.unit_id),
          excelQuantity(item.quantity),
        ])
      }
    }
    for (const line of items) {
      const effective = [
        SalesOrderStatus.ACTIVE,
        SalesOrderStatus.CLOSED,
      ].includes(order.lifecycle_status)
      if (delivery && (effective || delivered.has(line.id))) {
        const actual = delivered.get(line.id) || '0'
        const remaining = numeric20Scale6QuantityUnits(line.unshipped_quantity)
        if (
          !effective ||
          actual !== numeric20Scale6QuantityUnits(line.shipped_quantity) ||
          remaining === null ||
          addNumeric20Scale6Units(actual, remaining) !==
            numeric20Scale6QuantityUnits(line.ordered_quantity)
        ) {
          throw new WorkbookIssue(
            `出货记录与订单明细不一致，请刷新后核对订单 ${order.order_no} 第 ${
              line.line_no
            } 行`
          )
        }
      }
      orders.rows.push([
        order.order_no,
        line.line_no,
        statusText(order.lifecycle_status, SALES_ORDER_STATUS_LABELS),
        order.customer_snapshot?.name,
        ...(showSource ? [order.customer_order_no] : []),
        line.requested_product_name || line.product_name_snapshot,
        line.customer_product_no,
        line.color_snapshot,
        ...(showDate
          ? [
              line.delivery_date_requires_review
                ? '交期待核对'
                : line.current_delivery_date,
            ]
          : []),
        unitName(units, line.unit_id),
        excelQuantity(line.ordered_quantity),
        ...(delivery
          ? [
              effective ? excelQuantity(line.shipped_quantity) : null,
              effective ? excelQuantity(line.unshipped_quantity) : null,
            ]
          : []),
      ])
    }
  }
  return delivery ? [orders, batches] : [orders]
}

export function bomUsageWorkbook(data, statusLabels) {
  const headers = workbookHeaders(data, 'bom_versions')
  const groups = groupWorkbookItems(headers, data.bom_items, 'bom_header_id')
  const products = workbookIndex(data.products)
  const materials = workbookIndex(data.materials)
  const units = new Map()
  for (const unit of workbookIndex(data.units).values()) {
    units.set(unit.id, unit.name || unit.code)
  }
  const details = headers.map((version) => {
    const product = products.get(version.product_id)
    requireComplete(
      product?.code && product.name &&
      Number.isSafeInteger(version.edit_version) && version.edit_version > 0 &&
      typeof version.version === 'string' && version.version.trim() &&
      Object.hasOwn(statusLabels, version.status)
    )
    return {
      version: { ...version, product_label: productOption(product).label },
      items: groups.get(version.id),
    }
  })
  return bomDetailSheet(details, materials, units, (status) => statusLabels[status])
}

export function bomDetailSheet(details, materials, units, statusLabel) {
  const rows = []
  for (const { version, items } of details) {
    for (const item of items) {
      const material = materials.get(item.material_id)
      requireComplete(
        item.bom_header_id === version.id &&
          material?.code && material.name &&
          isBOMDecimalText(item.quantity, { positive: true }) &&
          isBOMDecimalText(item.loss_rate)
      )
      rows.push([
        version.product_label,
        version.version,
        statusLabel(version.status),
        version.source_order_no,
        material.code,
        material.name,
        material.spec,
        item.position,
        unitName(units, item.unit_id),
        excelQuantity(item.quantity),
        excelQuantity(item.loss_rate),
        item.total_usage_snapshot,
        item.note,
      ])
    }
  }
  return [
    {
      name: '用料明细',
      headers: [
        '产品',
        'BOM 版本',
        '状态',
        '来源单号',
        '材料编号',
        '材料名称',
        '规格',
        '部位',
        '单位',
        '用量',
        '损耗率',
        '总用量快照',
        '备注',
      ],
      rows,
    },
  ]
}
