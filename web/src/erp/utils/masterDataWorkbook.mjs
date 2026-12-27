import { readTemplateRows } from './xlsxWorkbook.mjs'
import { isMutationResultUnknown } from './mutationAttempt.mjs'
import {
  buildMasterDataParams,
  buildProductParams,
  buildProductSKUParams,
} from './masterDataParams.mjs'
import { MATERIAL_STOCK_CATEGORY_OPTIONS } from './warehouseClassification.mjs'
import { paymentConditionCompleteness } from './paymentConditions.mjs'
import { isEffectiveFieldVisible } from './adminProfileSync.mjs'

const unit = ['default_unit_id', '单位编号', true]
const method = ['default_payment_method', '默认付款方式']
const term = ['default_payment_term_days', '付款周期(天)']
const fields = {
  customers: [
    ['code', '客户编号', true],
    ['name', '客户名称', true],
    ['short_name', '简称'],
    method,
    term,
    ['country_region', '国家或地区'],
  ],
  suppliers: [
    ['code', '供应商编号', true],
    ['name', '供应商名称', true],
    ['short_name', '简称'],
    ['address', '经营地址'],
    method,
    [...term, true],
  ],
  products: [
    ['code', '产品编号', true],
    ['name', '产品名称', true],
    unit,
    ['style_no', '内部款号'],
    ['customer_style_no', '客户款号'],
    ['english_name', '英文名称'],
  ],
  product_skus: [
    ['sku_code', 'SKU 编号', true],
    ['sku_name', '规格名称'],
    ['product_id', '产品编号', true],
    ['color', '颜色'],
    ['color_no', '色号'],
    ['size', '尺码'],
    ['barcode', '条码'],
    ['customer_sku', '客户规格编号'],
    ['packaging_version', '包装版本'],
  ],
  materials: [
    ['code', '材料编号', true],
    ['name', '材料名称', true],
    unit,
    ['stock_category', '库存类别', true],
    ['category', '分类'],
    ['spec', '规格'],
    ['color', '颜色'],
  ],
}

export function masterImportFields(type, profile) {
  const all = fields[type] || []
  const policyKeys = {
    customers: { code: 'customer_code', short_name: 'display_name' },
    suppliers: { code: 'supplier_code' },
  }
  const visible = all.filter(([key]) =>
    isEffectiveFieldVisible(
      profile,
      `${type}.default`,
      policyKeys[type]?.[key] || key
    )
  )
  return all.some((field) => field[2] && !visible.includes(field))
    ? []
    : visible
}

export function masterTemplate(columns) {
  return columns.map(([, title, required]) => title + (required ? '*' : ''))
}

function referenceIndex(records) {
  const index = new Map()
  for (const row of records) {
    const key = row.code.trim()
    index.set(key, index.has(key) || !row.is_active ? null : row.id)
  }
  return index
}

export function readMasterRows(input, columns) {
  return readTemplateRows(input, masterTemplate(columns))
}

export function previewMasterRows(
  type,
  columns,
  rows,
  existing,
  references = []
) {
  const codeField = columns[0][0]
  const keyOf = (value) => value.trim().toUpperCase()
  const known = new Set(existing.map((record) => keyOf(record[codeField])))
  const seen = new Set()
  const duplicates = new Set()
  for (const row of rows) {
    const key = keyOf(row.values[0] || '')
    if (seen.has(key)) duplicates.add(key)
    seen.add(key)
  }
  const refs = referenceIndex(references)
  const build =
    type === 'product_skus'
      ? buildProductSKUParams
      : type === 'products'
        ? buildProductParams
        : buildMasterDataParams
  return rows.map(({ rowNumber, values, cellTypes }, index) => {
    const issues = []
    const raw = {}
    columns.forEach(([field, title, required], i) => {
      const value = values[i]
      if (!value) {
        if (required) issues.push(`缺少${title}`)
        return
      }
      if (
        !['s', 'inlineStr', 'str', 'n'].includes(cellTypes[i]) ||
        (cellTypes[i] === 'n' && /编号|条码|款号|色号/u.test(title))
      ) {
        issues.push(`${title}须按文本填写，避免丢失前导零`)
      }
      if (field === 'default_unit_id' || field === 'product_id') {
        raw[field] = refs.get(value)
        if (!raw[field]) issues.push(`${title}不存在、已停用或不唯一`)
      } else if (field === 'stock_category') {
        raw[field] = MATERIAL_STOCK_CATEGORY_OPTIONS.find(
          (item) => item.label === value
        )?.value
        if (!raw[field]) issues.push('库存类别请填主料、辅料、包材或其他材料')
      } else if (field === 'default_payment_term_days') {
        if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value))) {
          issues.push('付款周期须为非负整数')
        }
        raw[field] = value
      } else {
        raw[field] = value
      }
    })
    if (type === 'customers') {
      const pair = paymentConditionCompleteness({
        method: raw.default_payment_method,
        termDays: raw.default_payment_term_days,
      })
      if (pair.methodRequired || pair.termDaysRequired) {
        issues.push('付款方式和周期须同时填写或同时留空')
      }
    }
    if (raw[codeField]) {
      const key = keyOf(raw[codeField])
      if (known.has(key)) issues.push('编号已存在，请核对已停用资料')
      if (duplicates.has(key)) issues.push('文件内编号重复')
    }
    return {
      index,
      rowNumber,
      values,
      issue: issues.join('、'),
      params: issues.length ? null : build(raw),
    }
  })
}

// 逐条使用所属模块的正式创建入口。回执不明时停止，避免在其他会话或未知结果上重放。
export async function createMasterRows(
  rows,
  create,
  current,
  report,
  describeError
) {
  for (const row of rows) {
    if (!current()) return
    if (!row.params || row.result) continue
    let saved
    try {
      saved = await create(row.params)
    } catch (error) {
      if (current()) {
        report(row.index, isMutationResultUnknown(error)
          ? { status: 'unconfirmed', message: '本行新增结果未确认，请先按编号核对，避免重复新增' }
          : { status: 'rejected', message: `本行请求未通过。返回说明为“${describeError(error)}”` })
      }
      return
    }
    if (!current()) return
    const code = row.params.code ?? row.params.sku_code
    if (!saved?.id || (saved.code ?? saved.sku_code) !== code) {
      report(row.index, { status: 'unconfirmed', message: '保存结果未确认，请刷新列表按编号核对' })
      return
    }
    report(row.index, { status: 'created', message: '已新增' })
  }
}
