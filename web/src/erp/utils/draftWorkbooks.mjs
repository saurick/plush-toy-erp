import { sha256 } from 'js-sha256'
import { isBusinessCurrency } from '../../common/consts/businessCurrency.mjs'
import { FinancePaymentDirection } from '../../common/consts/statuses.generated.mjs'
import { XlsxImportError } from './xlsxWorkbook.mjs'
import {
  numeric20Scale6QuantityUnits,
  compareNumeric20Scale6Values,
} from './numeric20Scale6.mjs'
import {
  isQuantityTextWithinUnitPrecision,
  unitPrecisionErrorMessage,
  unitPrecisionFromOptions,
} from './unitQuantity.mjs'
import { PRODUCTION_WIP_ROUTE_CODE } from './productionWipModel.mjs'
import { PRODUCTION_ORDER_REFERENCE_PAGE_SIZE } from './productionOrderReferencePagination.mjs'
import {
  buildPurchaseOrderItemSourceValuesFromMaterial,
  buildOutsourcingOrderItemSourceValuesFromMaterial,
  buildOutsourcingOrderItemSourceValuesFromProduct,
  buildOutsourcingOrderItemSourceValuesFromProductSKU,
} from './sourceOrderLineValues.mjs'

export function supplierHeaders(outsourcing, prices) {
  return [
    ...(outsourcing
      ? [
          '加工合同号*',
          '加工厂编号*',
          '币种*',
          '加工品类*',
          '产品或材料编号*',
          'SKU 编号',
          '工序编号*',
          '加工项目',
          '加工数量*',
        ]
      : ['采购单号*', '供应商编号*', '币种*', '材料编号*', '采购数量*']),
    ...(prices ? ['单价'] : []),
    '明细备注',
  ]
}
export const productionHeaders = [
  '生产单号*',
  '销售单号*',
  '销售行号*',
  '计划数量*',
  '明细备注',
]
export const paymentHeaders = [
  '收付款单号*',
  '方向*',
  '往来方编号*',
  '金额*',
  '币种*',
  '款项说明',
]
export const countHeaders = ['盘点行标识*', '选定库存*', '实盘数量*']

function reject(row, message) {
  throw new XlsxImportError(`第 ${row.rowNumber} 行：${message}`)
}

function validate(row, headers) {
  headers.forEach((title, i) => {
    const value = row.values[i]
    if (!value && title.endsWith('*')) {
      reject(row, `请填写${title.slice(0, -1)}`)
    }
    if (!value) return
    const text = ['s', 'inlineStr', 'str'].includes(row.cellTypes[i])
    if (
      !text &&
      (row.cellTypes[i] !== 'n' || /编号|单号|合同号|标识/u.test(title))
    ) {
      reject(row, `${title.replace('*', '')}请按文本格式填写`)
    }
    if (row.percentStyles[i]) reject(row, '数量、金额不能使用百分比')
    if (title === '币种*' && !isBusinessCurrency(value)) {
      reject(row, '币种请填写系统支持的币种代码')
    }
    if (/单号|合同号/u.test(title) && value.length > 64) reject(row, '单号过长')
  })
}

function lookup(records, key = 'code') {
  const map = new Map()
  for (const record of records) {
    const code = record[key]
    if (code) {
      map.set(code, map.has(code) || record.is_active !== true ? null : record)
    }
  }
  return (row, code, label) => {
    const record = map.get(code)
    if (!record) reject(row, `${label}不存在、已停用或不唯一，请核对编号`)
    return record
  }
}

function quantity(row, text, precision, allowZero = false) {
  const units = numeric20Scale6QuantityUnits(text)
  if (units === null || (!allowZero && units === '0')) {
    reject(row, allowZero ? '实盘数量须为非负数' : '数量须大于零，最多六位小数')
  }
  if (!isQuantityTextWithinUnitPrecision(text, precision)) {
    reject(row, unitPrecisionErrorMessage(precision))
  }
  return text
}

export function supplierDraft(
  rows,
  refs,
  { outsourcing = false, prices = false } = {}
) {
  const headers = supplierHeaders(outsourcing, prices)
  const [no, supplierCode, currency] = rows[0].values
  const findMaterial = lookup(refs.materials)
  const findProduct = lookup(refs.products || [])
  const findSKU = lookup(refs.skus || [], 'sku_code')
  const findProcess = lookup(refs.processes || [])
  const units = new Map(
    refs.units.filter((u) => u.is_active).map((u) => [u.id, u])
  )
  const labels = new Map()
  validate(rows[0], headers)
  const partner = lookup(refs.suppliers)(
    rows[0],
    supplierCode,
    outsourcing ? '加工厂' : '供应商'
  )
  const items = rows.map((row, i) => {
    validate(row, headers)
    const v = row.values
    if (v[0] !== no || v[1] !== supplierCode || v[2] !== currency) {
      reject(row, '每份文件只建一单，单号、供应商和币种须一致')
    }
    const product = outsourcing && v[3] === '产品'
    if (outsourcing && !product && v[3] !== '材料') {
      reject(row, '加工品类请填写产品或材料')
    }
    const subject = product
      ? findProduct(row, v[4], '产品')
      : findMaterial(row, v[outsourcing ? 4 : 3], '材料')
    const sku = outsourcing && v[5] ? findSKU(row, v[5], '产品规格') : null
    if (sku && (!product || sku.product_id !== subject.id)) {
      reject(row, '规格不属于该产品')
    }
    const unit = units.get(sku?.default_unit_id || subject.default_unit_id)
    if (!unit) reject(row, '默认单位不存在或已停用')
    const amount = quantity(row, v[outsourcing ? 8 : 4], unit.precision)
    const price = prices ? v[headers.length - 2] : ''
    if (price && numeric20Scale6QuantityUnits(price) === null) {
      reject(row, '单价须为非负数，最多六位小数')
    }
    const line = {
      line_no: i + 1,
      unit_price: price || '',
      note: v[headers.length - 1] || '',
    }
    labels.set(
      row.rowNumber,
      [subject.name, sku?.sku_name, unit.name].filter(Boolean).join(' · ')
    )
    if (!outsourcing) {
      return {
        ...line,
        ...buildPurchaseOrderItemSourceValuesFromMaterial(subject),
        purchased_quantity: amount,
      }
    }
    const process = findProcess(row, v[6], '工序')
    if (!process.outsourcing_enabled) reject(row, '工序未启用委外加工')
    const warning =
      partner.process_ids?.length && !partner.process_ids.includes(process.id)
        ? '（加工厂未登记此工序，请核对）'
        : ''
    labels.set(
      row.rowNumber,
      `${labels.get(row.rowNumber)} · ${process.name}${warning}`
    )
    return {
      ...line,
      ...(product
        ? buildOutsourcingOrderItemSourceValuesFromProduct(subject, unit)
        : buildOutsourcingOrderItemSourceValuesFromMaterial(subject, unit)),
      ...(sku
        ? buildOutsourcingOrderItemSourceValuesFromProductSKU(sku, unit)
        : {}),
      unit_id: unit.id,
      process_id: process.id,
      process_name_snapshot: process.name,
      process_category_snapshot: process.category || '',
      processing_item: v[7] || '',
      outsourcing_quantity: amount,
    }
  })
  return {
    partner,
    labels,
    summary: `${partner.name} · ${no} · ${
      items.length
    } 行，日期和结算条件请在建单页核对`,
    values: {
      [outsourcing ? 'outsourcing_order_no' : 'purchase_order_no']: no,
      supplier_id: partner.id,
      currency,
      items,
    },
  }
}

export async function productionDraft(rows, loadOptions, signal) {
  const cache = new Map()
  const seen = new Set()
  const labels = new Map()
  const items = []
  const no = rows[0].values[0]
  for (const row of rows) {
    validate(row, productionHeaders)
    const [orderNo, salesNo, line, amount, note] = row.values
    if (no !== orderNo) reject(row, '每份文件只能包含一个生产单号')
    if (!/^[1-9]\d*$/u.test(line)) reject(row, '销售行号须为正整数')
    if (!cache.has(salesNo)) {
      let total
      const options = []
      do {
        signal.throwIfAborted()
        const page = await loadOptions(
          'sales_order_item',
          { keyword: salesNo, limit: PRODUCTION_ORDER_REFERENCE_PAGE_SIZE, offset: options.length },
          { signal }
        )
        if (
          (total != null && page.total !== total) ||
          (!page.options.length && page.total > options.length)
        ) {
          reject(row, '可排产来源已变化，请重试')
        }
        total = page.total
        options.push(...page.options)
      } while (options.length < total)
      cache.set(salesNo, options)
    }
    const candidates = cache
      .get(salesNo)
      .filter(
        (x) => x.sales_order_no === salesNo && x.sales_line_no === Number(line)
      )
    const [source] = candidates
    if (
      candidates.length !== 1 ||
      !source.selectable ||
      !source.product_value ||
      !source.unit_value
    ) {
      reject(row, '找不到唯一可排产的销售行，请核对订单与行号')
    }
    if (seen.has(source.value)) reject(row, '销售行重复，请合并数量')
    seen.add(source.value)
    quantity(row, amount, source.unit_precision)
    if (
      source.remaining_plannable_quantity == null ||
      compareNumeric20Scale6Values(
        amount,
        source.remaining_plannable_quantity
      ) > 0
    ) {
      reject(row, '计划数量超过可排产余量或余量未确认')
    }
    labels.set(row.rowNumber, source.label)
    items.push({
      line_no: items.length + 1,
      sales_order_item_id: source.value,
      product_id: source.product_value,
      product_sku_id: source.sku_value || null,
      unit_id: source.unit_value,
      planned_quantity: amount,
      route_code: PRODUCTION_WIP_ROUTE_CODE,
      customer_inspection_required: false,
      bom_header_id: null,
      note: note || '',
    })
  }
  return {
    labels,
    summary: `${no} · ${items.length} 行，请在建单页核对 BOM、路线和客户验货要求`,
    values: { order_no: no, items },
  }
}

export function paymentDraft(rows, customers, suppliers) {
  if (rows.length !== 1) {
    throw new XlsxImportError('请每次只导入一笔普通结算收付款')
  }
  const [row] = rows
  validate(row, paymentHeaders)
  const [no, direction, code, amount, currency, note] = row.values
  if (!['收款', '付款'].includes(direction)) reject(row, '方向请填写收款或付款')
  const receipt = direction === '收款'
  const party = lookup(receipt ? customers : suppliers)(
    row,
    code,
    receipt ? '客户' : '供应商'
  )
  if (!Number(numeric20Scale6QuantityUnits(amount))) {
    reject(row, '收付款金额须为正数，最多六位小数')
  }
  return {
    summary: `${party.name} · ${direction} ${amount} ${
      currency
    }，请在表单核对时间、账户和凭据`,
    values: {
      payment_no: no,
      direction: receipt
        ? FinancePaymentDirection.RECEIPT
        : FinancePaymentDirection.DISBURSEMENT,
      counterparty_id: party.id,
      amount,
      currency,
      purpose_note: note || '',
    },
  }
}

export function countTemplate(records, display) {
  return records.map((row, i) => [
    sha256(
      JSON.stringify([
        row.id,
        row.subject_type,
        row.subject_id,
        row.product_sku_id,
        row.warehouse_id,
        row.lot_id,
        row.unit_id,
        row.quantity ?? row.expected_quantity,
        row.version,
      ])
    ).slice(0, 20),
    display(row, i),
    '',
  ])
}

export function countDraft(rows, records, template, units) {
  const counts = new Map()
  if (rows.length !== records.length) {
    throw new XlsxImportError('行数与本次盘点范围不符，请重新下载模板')
  }
  const index = new Map(template.map(([key, label], i) => [key, { label, i }]))
  for (const row of rows) {
    validate(row, countHeaders)
    const [key, label, value] = row.values
    const match = index.get(key)
    if (!match || label !== match.label || counts.has(match.i)) {
      reject(row, '盘点范围变化、行标识重复或存货不匹配，请核对原模板')
    }
    counts.set(
      match.i,
      quantity(
        row,
        value,
        unitPrecisionFromOptions(units, records[match.i].unit_id),
        true
      )
    )
  }
  return {
    summary: `已核对 ${counts.size} 行，带入后请核实实盘数并提交复核`,
    values: records.map((_, i) => counts.get(i)),
  }
}
