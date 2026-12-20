import { SalesOrderExportPolicy } from '../../common/consts/policies.generated.mjs'
import {
  PurchaseReceiptStatus,
  FinanceAllocationStatus,
  ShipmentStatus,
} from '../../common/consts/statuses.generated.mjs'
import {
  formatUnixDate,
  PURCHASE_ORDER_STATUS_LABELS,
  PURCHASE_ORDER_ITEM_STATUS_LABELS,
  OUTSOURCING_ORDER_STATUS_LABELS,
  OUTSOURCING_ORDER_ITEM_STATUS_LABELS,
} from './masterDataOrderView.mjs'
import { excelQuantity as qty } from './businessWorkbook.mjs'
import { CHECK_RESULT_LABELS } from './incomingAcceptance.mjs'
import { WorkbookIssue } from './detailWorkbook.mjs'
import { purchaseReceiptLineInboundLabel } from './purchaseReceiptPresentation.mjs'
import {
  QUALITY_RESULT_LABELS,
  QUALITY_STATUS_LABELS,
} from './qualityInspectionLabels.mjs'
import { PRODUCTION_ORDER_STATUS_META } from './productionOrderModel.mjs'
import {
  productionWipOperationDisplayLabel,
  productionWipStatusMeta,
} from './productionWipModel.mjs'

function sheet(name, headers) {
  return { name, headers, rows: [] }
}

export function checkSource(condition) {
  if (!condition) {
    throw new WorkbookIssue(
      '明细与来源不一致或读取不完整，请刷新列表后重新核对'
    )
  }
}

const date = (value) => formatUnixDate(value, { emptyText: '' })
const supplier = (order) =>
  order.supplier_snapshot?.name || order.supplier_snapshot?.short_name
const receiptStatus = {
  [PurchaseReceiptStatus.DRAFT]: '草稿',
  [PurchaseReceiptStatus.POSTED]: '已入库',
  [PurchaseReceiptStatus.CANCELLED]: '已取消',
}

export function addDetail(sheetData, row) {
  checkSource(row.length === sheetData.headers.length)
  if (sheetData.rows.length >= SalesOrderExportPolicy.maxRows) {
    throw new WorkbookIssue('工作表明细过多，请缩小筛选范围后分批导出')
  }
  sheetData.rows.push(row)
}

function linesByID(order, items, field) {
  checkSource(
    order.id > 0 &&
      Array.isArray(items) &&
      (order.item_count == null || order.item_count === items.length)
  )
  const map = new Map()
  const numbers = new Set()
  for (const item of items) {
    checkSource(
      item[field] === order.id &&
        item.id > 0 &&
        item.line_no > 0 &&
        !map.has(item.id) &&
        !numbers.has(item.line_no)
    )
    map.set(item.id, item)
    numbers.add(item.line_no)
  }
  return map
}

export function purchaseSheets({ receipts, quality }) {
  const sheets = [
    sheet('采购明细', [
      '采购单号',
      '行号',
      '供应商',
      '订单状态',
      '行状态',
      '材料编号',
      '材料名称',
      '规格',
      '颜色',
      '采购数量',
      '单位',
      '下单日期',
      '预计到货日期',
      '供应商确认到货日期',
      '备注',
    ]),
  ]
  if (receipts) {
    sheets.push(
      sheet('到货与入库', [
        '采购单号',
        '采购行号',
        '收货单号',
        '收货行号',
        '材料名称',
        '到货日期',
        '登记数量',
        '单位',
        '收货单状态',
        '入库结果',
        '批号',
      ])
    )
  }
  if (receipts && quality) {
    sheets.push(
      sheet('来料质检', [
        '采购单号',
        '采购行号',
        '收货单号',
        '收货行号',
        '质检单号',
        '状态',
        '判定',
        '检验日期',
        '处置说明',
      ])
    )
  }
  return sheets
}

export function appendPurchase(sheets, order, items, receipts = []) {
  const [lines, arrivals, quality] = sheets
  const index = linesByID(order, items, 'purchase_order_id')
  for (const line of items) {
    addDetail(lines, [
      order.purchase_order_no,
      line.line_no,
      supplier(order),
      PURCHASE_ORDER_STATUS_LABELS[order.lifecycle_status],
      PURCHASE_ORDER_ITEM_STATUS_LABELS[line.line_status],
      line.material_code_snapshot,
      line.material_name_snapshot,
      line.material_spec_snapshot,
      line.color_snapshot,
      qty(line.purchased_quantity),
      line.unit_name_snapshot,
      date(order.purchase_date),
      date(line.expected_arrival_date || order.expected_arrival_date),
      date(order.supplier_confirmed_arrival_date),
      line.note,
    ])
  }
  for (const receipt of receipts) {
    checkSource(receipt.purchase_order_id === order.id && receipt.items?.length)
    const sources = new Map()
    for (const [pos, item] of receipt.items.entries()) {
      const line = index.get(item.purchase_order_item_id)
      checkSource(
        line &&
          item.receipt_id === receipt.id &&
          item.material_id === line.material_id &&
          line.unit_id === item.unit_id &&
          !sources.has(item.id)
      )
      const ref = [
        order.purchase_order_no,
        line.line_no,
        receipt.receipt_no,
        pos + 1,
      ]
      sources.set(item.id, ref)
      addDetail(arrivals, [
        ...ref,
        line.material_name_snapshot,
        date(receipt.received_at),
        qty(item.quantity),
        line.unit_name_snapshot,
        receiptStatus[receipt.status],
        purchaseReceiptLineInboundLabel(item),
        item.lot_no,
      ])
    }
    if (quality) {
      checkSource(Array.isArray(receipt.inspections))
      for (const inspection of receipt.inspections) {
        const source = sources.get(inspection.purchase_receipt_item_id)
        checkSource(
          inspection.purchase_receipt_id === receipt.id &&
            (source || !inspection.purchase_receipt_item_id)
        )
        addDetail(quality, [
          ...(source || [
            order.purchase_order_no,
            null,
            receipt.receipt_no,
            null,
          ]),
          inspection.inspection_no,
          QUALITY_STATUS_LABELS[inspection.status],
          QUALITY_RESULT_LABELS[inspection.result],
          date(inspection.inspected_at),
          inspection.decision_note,
        ])
      }
    }
  }
}

export function manufacturingSheets({ production, facts, wip }) {
  const sheets = [
    production
      ? sheet('生产明细', [
          '生产单号',
          '行号',
          '状态',
          '产品编号',
          '产品名称',
          '规格编号',
          '计划数量',
          '单位',
          'BOM 版本',
          '计划开始',
          '计划完成',
          '备注',
        ])
      : sheet('加工明细', [
          '加工合同号',
          '行号',
          '加工厂',
          '状态',
          '行状态',
          '加工对象',
          '编号',
          '名称',
          '规格编号',
          '加工项目',
          '工序',
          '加工数量',
          '单位',
          '预计回货日期',
          '备注',
        ]),
  ]
  if (facts) {
    sheets.push(
      sheet(production ? '领料与完工' : '发料与回货', [
        production ? '生产单号' : '加工合同号',
        '来源行号',
        '业务单号',
        '业务类型',
        '状态',
        '对象编号',
        '对象名称',
        '数量',
        '单位',
        '发生日期',
        '过账日期',
        '取消日期',
      ])
    )
  }
  if (production && wip) {
    sheets.push(
      sheet('工序批次', [
        '生产单号',
        '行号',
        '批次号',
        '工序',
        '状态',
        '批次数量',
        '单位',
      ])
    )
  }
  return sheets
}

export function appendManufacturing(sheets, order, detail, context) {
  const { production, factLabel, statusLabel, units } = context
  const number = production ? order.order_no : order.outsourcing_order_no
  const index = linesByID(
    order,
    detail.items,
    production ? 'production_order_id' : 'outsourcing_order_id'
  )
  for (const line of detail.items) {
    addDetail(
      sheets[0],
      production
        ? [
            number,
            line.line_no,
            PRODUCTION_ORDER_STATUS_META[order.status]?.label,
            line.product_code_snapshot,
            line.product_name_snapshot,
            line.sku_code_snapshot,
            qty(line.planned_quantity),
            line.unit_name_snapshot,
            line.bom_version_snapshot,
            date(order.planned_start_at),
            date(order.planned_end_at),
            line.note,
          ]
        : [
            number,
            line.line_no,
            supplier(order),
            OUTSOURCING_ORDER_STATUS_LABELS[order.lifecycle_status],
            OUTSOURCING_ORDER_ITEM_STATUS_LABELS[line.line_status],
            line.subject_type === 'MATERIAL' ? '材料' : '产品',
            line.material_code_snapshot || line.product_no_snapshot,
            line.material_name_snapshot || line.product_name_snapshot,
            line.sku_code_snapshot,
            line.processing_item,
            line.process_name_snapshot,
            qty(line.outsourcing_quantity),
            line.unit_name_snapshot,
            date(line.expected_return_date || order.expected_return_date),
            line.note,
          ]
    )
  }
  for (const fact of detail.facts || []) {
    checkSource(
      fact.source_type ===
        (production ? 'PRODUCTION_ORDER' : 'OUTSOURCING_ORDER') &&
        fact.source_id === order.id
    )
    const lineID = production
      ? fact.production_order_item_id
      : fact.source_line_id
    const line = index.get(lineID)
    checkSource(!lineID || line)
    addDetail(sheets[1], [
      number,
      line?.line_no,
      fact.fact_no,
      factLabel(fact.fact_type),
      statusLabel(fact.status),
      fact.subject_code,
      fact.subject_name,
      qty(fact.quantity),
      fact.unit_name || units.get(fact.unit_id),
      date(fact.occurred_at),
      date(fact.posted_at),
      date(fact.cancelled_at),
    ])
  }
  if (detail.wip) {
    const operations = new Map(detail.wip.operations.map((op) => [op.id, op]))
    for (const batch of detail.wip.batches) {
      const item = index.get(batch.production_order_item_id)
      const operation = operations.get(batch.production_order_operation_id)
      checkSource(
        item && operation && operation.production_order_item_id === item.id
      )
      addDetail(sheets.at(-1), [
        number,
        item.line_no,
        batch.batch_no,
        productionWipOperationDisplayLabel(operation),
        productionWipStatusMeta(batch.status).label,
        qty(batch.quantity),
        item.unit_name_snapshot,
      ])
    }
  }
}

export function receiptLines(
  records,
  { materials, units, warehouses, readOrder }
) {
  const result = sheet('入库明细', [
    '收货单号',
    ...(readOrder ? ['采购单号', '采购行号'] : []),
    '供应商',
    '到货日期',
    '材料',
    '仓库',
    '批号',
    '登记数量',
    '单位',
    '单据状态',
    '入库结果',
  ])
  for (const receipt of records) {
    checkSource(Array.isArray(receipt.items))
    for (const item of receipt.items) {
      checkSource(item.receipt_id === receipt.id)
      addDetail(result, [
        receipt.receipt_no,
        ...(readOrder ? [receipt.purchase_order_no, item.source_line_no] : []),
        receipt.supplier_name,
        date(receipt.received_at),
        materials.get(item.material_id),
        warehouses.get(item.warehouse_id),
        item.lot_no,
        qty(item.quantity),
        units.get(item.unit_id),
        receiptStatus[receipt.status],
        purchaseReceiptLineInboundLabel(item),
      ])
    }
  }
  return [result]
}

export function shipmentLines(
  records,
  { products, units, sources, shipmentStatus }
) {
  const result = sheet('出货明细', [
    '出货单号',
    '出货状态',
    '客户',
    ...(sources ? ['销售单号', '销售行号'] : []),
    '产品',
    '箱号',
    '单据数量',
    '实出数量',
    '单位',
    '实际出货日期',
  ])
  for (const shipment of records) {
    checkSource(Array.isArray(shipment.items))
    for (const item of shipment.items) {
      checkSource(item.shipment_id === shipment.id)
      const source = sources?.get(shipment.sales_order_id)
      const line = source?.lines.get(item.sales_order_item_id)
      if (sources && item.sales_order_item_id) {
        checkSource(
          line &&
            line.unit_id === item.unit_id &&
            (!line.product_id || line.product_id === item.product_id) &&
            (!line.product_sku_id ||
              line.product_sku_id === item.product_sku_id)
        )
      }
      const actual = shipment.status === ShipmentStatus.SHIPPED
      addDetail(result, [
        shipment.shipment_no,
        shipmentStatus(shipment.status),
        shipment.customer_snapshot,
        ...(sources ? [source?.no, line?.line_no] : []),
        products.get(item.product_id),
        item.case_no,
        qty(item.quantity),
        actual ? qty(item.quantity) : null,
        units.get(item.unit_id),
        actual ? date(shipment.shipped_at) : null,
      ])
    }
  }
  return [result]
}

export function paymentSheets(
  payments,
  { paymentStatusLabel, financeFactTypeLabel, directionLabel }
) {
  const funds = sheet('收付款', [
    '收付款单号',
    '方向',
    '状态',
    '币种',
    '金额',
    '已核销',
    '可用余额',
    '来源单号',
  ])
  const allocations = sheet('核销明细', [
    '收付款单号',
    '关联单号',
    '应收或应付',
    '币种',
    '核销金额',
    '核销状态',
  ])
  for (const row of payments) {
    checkSource(Array.isArray(row.allocations))
    addDetail(funds, [
      row.payment_no,
      directionLabel(row.direction),
      paymentStatusLabel(row.status),
      row.currency,
      qty(row.amount),
      qty(row.allocated_amount),
      qty(row.available_amount),
      row.source_no,
    ])
    for (const item of row.allocations) {
      checkSource(
        [
          FinanceAllocationStatus.POSTED,
          FinanceAllocationStatus.REVERSED,
        ].includes(item.status)
      )
      addDetail(allocations, [
        row.payment_no,
        item.finance_fact_no,
        financeFactTypeLabel(item.finance_fact_type),
        item.currency,
        qty(item.amount),
        item.status === FinanceAllocationStatus.REVERSED ? '已冲销' : '已过账',
      ])
    }
  }
  return [funds, allocations]
}

export function qualitySheets(records, receiptNumbers = new Map()) {
  const inspections = sheet('质检与处置', [
    '质检单号',
    '来源单号',
    '状态',
    '判定',
    '检验日期',
    '处置说明',
    '更正原单号',
  ])
  const checks = sheet('检查项目', [
    '质检单号',
    '检查项目',
    '要求',
    '检查结果',
    '实测记录',
    '备注',
  ])
  for (const row of records) {
    checkSource(
      row.inspection_no && (!row.check_items || Array.isArray(row.check_items))
    )
    addDetail(inspections, [
      row.inspection_no,
      row.source_no || receiptNumbers.get(row.purchase_receipt_id),
      QUALITY_STATUS_LABELS[row.status],
      QUALITY_RESULT_LABELS[row.result],
      date(row.inspected_at),
      row.decision_note,
      row.correction_of_inspection_no,
    ])
    for (const check of row.check_items || []) {
      addDetail(checks, [
        row.inspection_no,
        check.name,
        check.requirement,
        CHECK_RESULT_LABELS[check.result],
        check.observation,
        check.note,
      ])
    }
  }
  return [inspections, checks]
}
