import { unitRecordMatchesLabel } from './unitQuantity.mjs'
import { bomMaterialConflictText } from './bomMaterialMatching.mjs'
import { BOMLossSource } from '../../common/consts/statuses.generated.mjs'
import { BusinessTextPolicy } from '../../common/consts/policies.generated.mjs'
import { normalizeBOMSourceNumber, parseBOMSourceNumber, bomNumbersDiffer, inferBOMSourceLossRate } from './bomSourceValues.mjs'
import {
  canLeaveBOMLossBlank,
  isValidBOMDraftLoss,
  groupBOMMaterials,
  invalidateBOMUsageSnapshots,
} from './bomMaterialGroups.mjs'
import {
  XlsxImportError as BOMXlsxImportError,
  columnIndex,
  normalizeText,
  readXlsxWorkbook,
} from './xlsxWorkbook.mjs'

export {
  XlsxImportError as BOMXlsxImportError,
  MAX_XLSX_FILE_BYTES as MAX_BOM_XLSX_FILE_BYTES,
} from './xlsxWorkbook.mjs'

export const MAX_BOM_IMPORT_ROWS = 1000

const HEADER_ALIASES = {
  materialCode: ['材料编号', '物料编号'],
  materialName: ['物料名称', '材料名称', '材料品名'],
  supplierItemNo: ['款号', '厂商料号'],
  materialSpec: ['规格'],
  color: ['颜色'],
  unit: ['单位'],
  position: ['组装部位', '部位'],
  pieceCount: ['片数'],
  unitQuantity: ['单位用量'],
  lossRate: ['损耗%', '损耗率'],
  totalQuantity: ['总用量含损耗', '总用量', '材料耗量'],
  processBase: ['加工基础'],
  processMethod: ['加工程序', '加工方式'],
  note: ['备注'],
}

function fail(message, code) {
  throw new BOMXlsxImportError(message, code)
}

function boundedNote(value, location) {
  const note = normalizeText(value)
  if ([...note].length > BusinessTextPolicy.noteMaxCharacters) {
    fail(`${location}备注不能超过 ${BusinessTextPolicy.noteMaxCharacters} 个字符`)
  }
  return note
}

function normalizedFileName(value) {
  const parts = String(value || 'BOM.xlsx').split(/[\\/]/u)
  return parts.at(-1)?.trim() || 'BOM.xlsx'
}

function normalizeHeader(value) {
  return normalizeText(value)
    .replace(/[：:]/gu, '')
    .replace(/％/gu, '%')
    .replace(/\s+/gu, '')
    .trim()
}

function headerDescriptors(row, mergeRanges) {
  const descriptors = []
  row.values.forEach((value, index) => {
    const label = normalizeHeader(value)
    if (!label) return
    const column = index + 1
    const merge = mergeRanges.find(
      (item) =>
        item.startRow === row.rowNumber &&
        item.endRow === row.rowNumber &&
        item.startColumn === column
    )
    descriptors.push({
      label,
      rawLabel: normalizeText(value),
      startColumn: column,
      endColumn: merge?.endColumn || column,
    })
  })
  return descriptors
}

function descriptorMatchesAlias(descriptor, alias, allowPrefixedLabel) {
  const normalizedAlias = normalizeHeader(alias)
  return (
    descriptor.label === normalizedAlias ||
    (allowPrefixedLabel && descriptor.label.includes(normalizedAlias))
  )
}

function descriptorsByAlias(header, aliasKey) {
  const aliases = HEADER_ALIASES[aliasKey] || [aliasKey]
  const allowPrefixedLabel = aliasKey === 'totalQuantity' || aliasKey === 'note'
  return header.descriptors.filter((descriptor) =>
    aliases.some((alias) =>
      descriptorMatchesAlias(descriptor, alias, allowPrefixedLabel)
    )
  )
}

function hasAlias(header, aliasKey) {
  return descriptorsByAlias(header, aliasKey).length > 0
}

function findMaterialDetailHeader(rows, mergeRanges) {
  for (const row of rows) {
    const header = {
      rowNumber: row.rowNumber,
      row,
      descriptors: headerDescriptors(row, mergeRanges),
    }
    if (hasAlias(header, 'materialName') && hasAlias(header, 'unitQuantity')) {
      return header
    }
  }
  fail(
    '材料分析明细表缺少“物料名称”或“单位用量”表头，无法导入',
    'unsupported_bom_sheet'
  )
}

function valuesByAlias(row, header, aliasKey) {
  const values = []
  for (const descriptor of descriptorsByAlias(header, aliasKey)) {
    for (
      let column = descriptor.startColumn;
      column <= descriptor.endColumn;
      column += 1
    ) {
      const value = normalizeText(row.values[column - 1])
      if (value && !values.includes(value)) values.push(value)
    }
  }
  return values
}

function valueByAlias(row, header, aliasKey) {
  return valuesByAlias(row, header, aliasKey)[0] || ''
}

function looksLikeLabel(value) {
  const text = normalizeText(value)
  if (!text) return true
  return (
    /[:：]$/u.test(text) ||
    /^(?:PCS|PC|只|个|件|套)$/iu.test(text) ||
    /^(?:产品编号|产品名称|订单编号|订单号|数量|日期|定单日期|设计师|毛向)$/u.test(
      normalizeHeader(text)
    )
  )
}

function findLabeledValue(rows, labelPattern) {
  for (const row of rows) {
    for (let index = 0; index < row.values.length; index += 1) {
      const value = normalizeText(row.values[index])
      if (!value || !labelPattern.test(value)) continue
      for (let offset = 1; offset <= 4; offset += 1) {
        const candidate = normalizeText(row.values[index + offset])
        if (candidate && !looksLikeLabel(candidate)) return candidate
      }
    }
  }
  return ''
}

function findInlineValue(rows, labelPattern) {
  for (const row of rows) {
    for (const rawValue of row.values) {
      const value = normalizeText(rawValue)
      const match = value.match(labelPattern)
      const candidate = normalizeText(match?.[1])
      if (candidate) return candidate
    }
  }
  return ''
}

function normalizeDateLike(value, uses1904Dates) {
  const text = normalizeText(value)
  if (!text) return ''
  if (/^\d+(?:\.\d+)?$/u.test(text)) {
    const serial = Number(text)
    if (serial > 1000 && serial < 100000) {
      const epoch = uses1904Dates
        ? Date.UTC(1904, 0, 1)
        : Date.UTC(1899, 11, 30)
      const date = new Date(epoch + Math.trunc(serial) * 86400000)
      return `${date.getUTCFullYear()}-${String(
        date.getUTCMonth() + 1
      ).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
    }
  }
  const match = text.match(
    /^(\d{4})[/.\-年](\d{1,2})[/.\-月](\d{1,2})(?:日)?$/u
  )
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return ''
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(
    2,
    '0'
  )}-${String(day).padStart(2, '0')}`
}

function extractProductContext(sheet, header, uses1904Dates) {
  const topRows = sheet.rows.filter((row) => row.rowNumber < header.rowNumber)
  const allRows = sheet.rows
  return {
    code: findLabeledValue(topRows, /产品编号/u),
    name: findLabeledValue(topRows, /产品名称|品\s*名/u),
    sourceOrderNo: findLabeledValue(topRows, /订单编号|订单号/u),
    quantityText: findLabeledValue(topRows, /数量/u),
    spareText: findInlineValue(topRows, /含备品\s*[:：]?\s*(.+)$/u),
    printDate: normalizeDateLike(
      findLabeledValue(topRows, /日\s*期|定单日期/u),
      uses1904Dates
    ),
    designer: findInlineValue(topRows, /设计师\s*[:：]\s*(.+)$/u),
    maker: findInlineValue(allRows, /制表\s*[:：]\s*(.+)$/u),
    auditor: findInlineValue(allRows, /审核\s*[:：]\s*(.+)$/u),
    hairDirection: findInlineValue(topRows, /毛向\s*[:：]\s*(.+)$/u),
  }
}

function quantityInputText(value) {
  const text = normalizeText(value)
  return normalizeBOMSourceNumber(text) || text
}

function normalizeLossRate(value, percentColumn = false) {
  const text = normalizeText(value)
  const match = text.match(/^\+?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?([%％])?$/u)
  if (!match) return null
  const integer = match[1] || '0'
  const digits = `${integer}${match[2] || match[3] || ''}`
  if (!/[1-9]/u.test(digits)) return '0'
  const exponent = Number(match[4] || 0)
  const point = integer.length + exponent - (match[5] || percentColumn ? 2 : 0)
  // Keep extreme input visible for validation without expanding an unbounded exponent.
  if (!Number.isSafeInteger(point) || Math.abs(point) > digits.length + 400) return text
  const expanded = point <= 0
    ? `0.${'0'.repeat(-point)}${digits}`
    : point >= digits.length
      ? `${digits}${'0'.repeat(point - digits.length)}`
      : `${digits.slice(0, point)}.${digits.slice(point)}`
  const [whole, decimal = ''] = expanded.split('.')
  const normalizedInteger = whole.replace(/^0+(?=\d)/u, '')
  const fraction = decimal.replace(/0+$/u, '')
  return fraction ? `${normalizedInteger}.${fraction}` : normalizedInteger
}

function inferLossRate({ orderQuantity, totalQuantity, unitQuantity }) {
  return inferBOMSourceLossRate({ orderQuantity, totalQuantity, unitQuantity })
}

function lossRateFromHeader(header) {
  for (const descriptor of descriptorsByAlias(header, 'totalQuantity')) {
    const match = descriptor.rawLabel
      .replace(/％/gu, '%')
      .match(/含损耗\s*([0-9]+(?:\.[0-9]+)?)\s*%/u)
    if (match) return normalizeLossRate(`${match[1]}%`)
  }
  return null
}

function lossRatesDiffer(left, right) {
  if (left === null || right === null) return false
  return bomNumbersDiffer(left, right)
}

function resolveLossRate({
  explicitValue,
  percentColumn = false,
  headerDefault,
  orderQuantity,
  totalQuantity,
  unitQuantity,
}) {
  const explicitText = normalizeText(explicitValue)
  const explicit = explicitText
    ? normalizeLossRate(explicitText, percentColumn)
    : null
  const inferred = inferLossRate({
    orderQuantity,
    totalQuantity,
    unitQuantity,
  })

  if (explicitText && explicit === null) {
    return {
      value: '',
      source: BOMLossSource.UNRESOLVED,
      issue: `原表损耗率“${explicitText}”无法识别`,
    }
  }
  if (explicit !== null && !parseBOMSourceNumber(explicit)) {
    return {
      value: explicit,
      source: BOMLossSource.UNRESOLVED,
      issue: `原表损耗率“${explicitText}”转换后超出有效范围，请核对原值`,
    }
  }
  if (explicit !== null && lossRatesDiffer(explicit, inferred)) {
    return {
      value: '',
      source: BOMLossSource.UNRESOLVED,
      issue: '原表损耗率与单位用量、订单数量、总用量不一致',
    }
  }
  if (explicit !== null) {
    return { value: explicit, source: BOMLossSource.EXPLICIT, issue: '' }
  }
  if (inferred !== null) {
    return headerDefault !== null && !lossRatesDiffer(inferred, headerDefault)
      ? { value: headerDefault, source: BOMLossSource.HEADER, issue: '' }
      : { value: inferred, source: BOMLossSource.CALCULATED, issue: '' }
  }
  if (headerDefault !== null) {
    return { value: headerDefault, source: BOMLossSource.HEADER, issue: '' }
  }
  return {
    value: '',
    source: BOMLossSource.UNRESOLVED,
    issue: '原表未给出可确认的损耗率',
  }
}

function isFooterRow(row) {
  const joined = row.values.map(normalizeText).filter(Boolean).join(' ')
  return /^(?:合计|审核|制表)/u.test(joined)
}

// 只识别同一用量列、引用前面明细且没有身份或部位的汇总。带乘除等运算的行不能自动当成用量或直接丢弃。
function materialSubtotals(sheet, header) {
  const columns = descriptorsByAlias(header, 'unitQuantity')
  const totals = new Set()
  const ambiguous = new Set()
  for (const row of sheet.rows) {
    if (row.rowNumber <= header.rowNumber || isFooterRow(row)) continue
    if (valueByAlias(row, header, 'materialName') || valueByAlias(row, header, 'materialCode') || valueByAlias(row, header, 'position')) continue
    for (const { startColumn } of columns) {
      const formula = row.formulas[startColumn - 1] || ''
      const match = formula.replace(/\s+/gu, '').match(/^=?SUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)([*/+-].+)?$/iu)
      if (!match || columnIndex(match[1]) !== startColumn || columnIndex(match[3]) !== startColumn ||
          Number(match[2]) <= header.rowNumber || Number(match[2]) > Number(match[4]) || Number(match[4]) >= row.rowNumber) continue
      if (match[5]) ambiguous.add(row.rowNumber)
      else totals.add(row.rowNumber)
    }
  }
  if (sheet.sourceHidden || ambiguous.size) {
    const hidden = sheet.sourceHidden ? '材料分析明细表已隐藏。' : ''
    const rows = ambiguous.size ? `第 ${[...ambiguous].slice(0, 8).join('、')}${ambiguous.size > 8 ? ' 等' : ''} 行有汇总后再计算的公式，可能重复计量。` : ''
    fail(`${hidden}${rows}请核对工作表版本和小计行后重新选表，当前草稿未改动。`, sheet.sourceHidden ? 'hidden_source_sheet' : 'verify_subtotals')
  }
  return totals
}

function extractProcessing(row, header, mergeRanges) {
  const processBase = valuesByAlias(row, header, 'processBase').join(' / ')
  const processMethod = valuesByAlias(row, header, 'processMethod').join(' / ')
  const columns = descriptorsByAlias(header, 'processMethod').flatMap(
    ({ startColumn, endColumn }) =>
      Array.from(
        { length: endColumn - startColumn + 1 },
        (_, i) => startColumn + i
      )
  )
  if (hasAlias(header, 'processBase') || columns.length !== 2) {
    return { processBase, processMethod }
  }
  const [baseColumn, methodColumn] = columns
  const merged = mergeRanges.some(
    (range) =>
      range.startRow <= row.rowNumber &&
      range.endRow >= row.rowNumber &&
      range.startColumn <= baseColumn &&
      range.endColumn >= methodColumn
  )
  // A merged row contains one instruction, while two separate cells describe
  // preparation and the following cutting/processing method.
  return merged
    ? { processBase, processMethod }
    : {
        processBase: normalizeText(row.values[baseColumn - 1]),
        processMethod: normalizeText(row.values[methodColumn - 1]),
      }
}

function extractProcessingAndNote(row, header, mergeRanges) {
  const processingColumns = ['processBase', 'processMethod'].flatMap((key) =>
    descriptorsByAlias(header, key).flatMap(({ startColumn, endColumn }) =>
      Array.from(
        { length: endColumn - startColumn + 1 },
        (_, i) => startColumn + i
      )
    )
  )
  const noteDescriptors = descriptorsByAlias(header, 'note')
  const values = [...row.values]
  const notes = valuesByAlias(row, header, 'note')
  for (const range of mergeRanges) {
    if (
      range.startRow > row.rowNumber ||
      range.endRow < row.rowNumber ||
      !processingColumns.includes(range.startColumn) ||
      !noteDescriptors.some(
        ({ startColumn, endColumn }) =>
          range.startColumn <= endColumn && range.endColumn >= startColumn
      )
    ) {
      continue
    }
    // A source instruction spanning processing and remarks is one remark;
    // keep independent processing cells on the same row in their own fields.
    for (
      let column = range.startColumn;
      column <= range.endColumn;
      column += 1
    ) {
      const text = normalizeText(values[column - 1])
      if (text) notes.push(text)
      values[column - 1] = ''
    }
  }
  return {
    ...extractProcessing({ ...row, values }, header, mergeRanges),
    note: [...new Set(notes)].join(' / '),
  }
}

function carryMaterialIdentity(carried, current) {
  const startsNewMaterial = Boolean(
    current.materialName || current.materialCode
  )
  if (startsNewMaterial) {
    carried.materialCode = current.materialCode
    carried.materialName = current.materialName
    carried.supplierItemNo = current.supplierItemNo
    carried.materialSpec = current.materialSpec
    carried.color = current.color
    carried.unit = current.unit
    return
  }
  for (const key of ['supplierItemNo', 'materialSpec', 'color', 'unit']) {
    if (current[key]) carried[key] = current[key]
  }
}

function truncateText(value, maxLength) {
  return normalizeText(value).slice(0, maxLength)
}

function extractHeaderNote(header) {
  for (const descriptor of descriptorsByAlias(header, 'note')) {
    const match = descriptor.rawLabel.match(/^备注\s*[:：]\s*(.+)$/u)
    if (match?.[1]) return normalizeText(match[1])
  }
  return ''
}

function extractBOMRows(sheet, header, context, subtotals) {
  const rows = []
  const carried = {
    materialCode: '',
    materialName: '',
    supplierItemNo: '',
    materialSpec: '',
    color: '',
    unit: '',
  }
  const headerDefaultLossRate = lossRateFromHeader(header)

  for (const row of sheet.rows) {
    if (row.rowNumber <= header.rowNumber || isFooterRow(row)) continue
    const current = {
      materialCode: valueByAlias(row, header, 'materialCode'),
      materialName: valueByAlias(row, header, 'materialName'),
      supplierItemNo: valueByAlias(row, header, 'supplierItemNo'),
      materialSpec: valueByAlias(row, header, 'materialSpec'),
      color: valueByAlias(row, header, 'color'),
      unit: valueByAlias(row, header, 'unit'),
    }
    if (subtotals.has(row.rowNumber)) continue
    carryMaterialIdentity(carried, current)

    const position = valueByAlias(row, header, 'position')
    const rawUnitQuantity = valueByAlias(row, header, 'unitQuantity')
    if ((current.materialName || current.materialCode || position || rawUnitQuantity) &&
        [...row.values, ...row.formulas].some((value) => String(value ?? '').includes('#REF!'))) {
      fail(`Excel 第 ${row.rowNumber} 行包含无效单元格引用，请修正后重新导入`, 'broken_material_reference')
    }
    if (!position && !rawUnitQuantity) continue

    const totalQuantity = valueByAlias(row, header, 'totalQuantity')
    const lossDescriptor = descriptorsByAlias(header, 'lossRate').find(
      (descriptor) => normalizeText(row.values[descriptor.startColumn - 1])
    )
    const loss = resolveLossRate({
      percentColumn:
        Boolean(lossDescriptor?.label.includes('%')) &&
        !row.percentStyles?.[lossDescriptor.startColumn - 1],
      explicitValue: valueByAlias(row, header, 'lossRate'),
      headerDefault: headerDefaultLossRate,
      orderQuantity: context.quantityText,
      totalQuantity,
      unitQuantity: rawUnitQuantity,
    })
    const { processBase, processMethod, note } = extractProcessingAndNote(
      row,
      header,
      sheet.mergeRanges
    )
    const quantityDescriptor = descriptorsByAlias(header, 'unitQuantity')[0]
    const totalDescriptor = descriptorsByAlias(header, 'totalQuantity')[0]
    const columnValue = (descriptor) => ({
      label: descriptor?.rawLabel || '',
      format: descriptor ? row.numberFormats?.[descriptor.startColumn - 1] || '' : '',
      formula: descriptor ? row.formulas?.[descriptor.startColumn - 1] || '' : '',
    })
    const quantitySource = columnValue(quantityDescriptor)
    const totalSource = columnValue(totalDescriptor)
    const lossSource = columnValue(lossDescriptor || descriptorsByAlias(header, 'lossRate')[0])
    rows.push({
      rowNumber: row.rowNumber,
      materialCode: carried.materialCode,
      materialName: carried.materialName,
      supplierItemNo: carried.supplierItemNo,
      materialSpec: carried.materialSpec,
      color: carried.color,
      unit: carried.unit,
      position: truncateText(position, 255),
      pieceCount: truncateText(valueByAlias(row, header, 'pieceCount'), 64),
      quantity: quantityInputText(rawUnitQuantity),
      rawQuantity: rawUnitQuantity,
      lossRate: loss.value,
      lossSource: loss.source,
      lossIssue: loss.issue,
      totalUsageSnapshot: quantityInputText(totalQuantity),
      rawTotalUsage: totalQuantity,
      processBase: truncateText(processBase, 255),
      processMethod: truncateText(processMethod, 255),
      note: boundedNote(note, `第 ${row.rowNumber} 行`),
      sourceSnapshot: {
        row_number: row.rowNumber,
        sheet_name: sheet.name,
        order_quantity: context.quantityText || '',
        quantity_value: rawUnitQuantity,
        quantity_label: quantitySource.label,
        quantity_format: quantitySource.format,
        total_value: totalQuantity,
        total_label: totalSource.label,
        total_format: totalSource.format,
        total_formula: totalSource.formula,
        loss_value: valueByAlias(row, header, 'lossRate'),
        loss_label: lossSource.label,
        loss_format: lossSource.format,
        loss_rate: loss.value,
        loss_source: loss.source,
        unit: carried.unit,
      },
      sourceCells: header.descriptors.map((descriptor) => ({
        column: descriptor.startColumn,
        value: row.values.slice(descriptor.startColumn - 1, descriptor.endColumn).filter(Boolean).join(' / '),
        numeric: descriptor.startColumn === descriptor.endColumn && row.cellTypes?.[descriptor.startColumn - 1] === 'n',
        numberFormat: descriptor.startColumn === descriptor.endColumn ? row.numberFormats?.[descriptor.startColumn - 1] || '' : '',
      })),
    })
    if (rows.length > MAX_BOM_IMPORT_ROWS) {
      fail('BOM 明细超过 1000 行，请拆分文件后再导入', 'too_many_bom_rows')
    }
  }
  if (rows.length <= 0) {
    fail('材料分析明细表中没有可导入的单位用量行', 'empty_bom_rows')
  }
  return rows
}

export async function parseBOMXlsx(input, options = {}) {
  const fileName = normalizedFileName(options.fileName)
  if (!/\.xlsx$/iu.test(fileName)) {
    fail('仅支持 .xlsx 格式的 BOM Excel 文件', 'unsupported_file_type')
  }

  const workbook = await readXlsxWorkbook(input, {
    sheetFilter: (sheet) => /材料分析明细/u.test(normalizeText(sheet.name)),
  })
  if (workbook.sheets.length <= 0) {
    fail(
      '未找到“材料分析明细表”工作表，请选择现有 BOM 明细格式',
      'missing_bom_sheet'
    )
  }
  if (workbook.sheets.length > 1) {
    fail(
      '一个 Excel 中只能保留一张材料分析明细表，请拆成一个文件一个 BOM',
      'multiple_bom_sheets'
    )
  }
  const sheet = workbook.sheets[0]
  const header = findMaterialDetailHeader(sheet.rows, sheet.mergeRanges)
  const subtotals = materialSubtotals(sheet, header)
  const context = extractProductContext(sheet, header, workbook.uses1904Dates)
  return {
    fileName,
    sheetName: sheet.name,
    headerRowNumber: header.rowNumber,
    columns: header.descriptors.map((descriptor) => ({ label: descriptor.rawLabel, column: descriptor.startColumn, endColumn: descriptor.endColumn })),
    context: {
      ...context,
      sourceNote: extractHeaderNote(header),
    },
    rows: extractBOMRows(sheet, header, context, subtotals),
  }
}

function positiveID(value) {
  const id = Number(value || 0)
  return Number.isSafeInteger(id) && id > 0 ? id : undefined
}

function comparisonText(value) {
  return normalizeText(value).toLocaleLowerCase('zh-CN')
}

function sameText(left, right) {
  const normalizedLeft = comparisonText(left)
  const normalizedRight = comparisonText(right)
  return Boolean(normalizedLeft && normalizedLeft === normalizedRight)
}

function usableRecords(records) {
  return (Array.isArray(records) ? records : []).filter(
    (record) => positiveID(record?.id) && record?.is_active !== false
  )
}

function matchProduct(context, products) {
  const records = usableRecords(products)
  if (context.code) {
    const codeMatches = records.filter((record) =>
      [record.code, record.style_no, record.customer_style_no].some((value) =>
        sameText(value, context.code)
      )
    )
    if (codeMatches.length === 1) {
      return { status: 'matched', by: '产品编号', record: codeMatches[0] }
    }
    if (codeMatches.length > 1) {
      return { status: 'ambiguous', by: '产品编号', record: null }
    }
    return { status: 'missing', by: '产品编号', record: null }
  }
  if (context.name) {
    const nameMatches = records.filter((record) =>
      sameText(record.name, context.name)
    )
    if (nameMatches.length === 1) {
      return { status: 'matched', by: '产品名称', record: nameMatches[0] }
    }
    if (nameMatches.length > 1) {
      return { status: 'ambiguous', by: '产品名称', record: null }
    }
  }
  return { status: 'missing', by: '', record: null }
}

function matchMaterial(source, materials) {
  const records = usableRecords(materials)
  if (source.materialCode) {
    const codeMatches = records.filter((record) =>
      sameText(record.code, source.materialCode)
    )
    if (codeMatches.length === 1) {
      return { status: 'matched', by: '材料编号', record: codeMatches[0] }
    }
    if (codeMatches.length > 1) {
      return { status: 'ambiguous', by: '材料编号', record: null }
    }
    return { status: 'missing', by: '材料编号', record: null }
  }

  let matches = records.filter((record) =>
    sameText(record.name, source.materialName)
  )
  if (source.supplierItemNo) {
    // Supplier references are not globally unique (for example 客供). Require
    // the material name as well; a conflicting reference needs manual review.
    matches = matches.filter((record) =>
      sameText(record.supplier_item_no, source.supplierItemNo)
    )
  }
  if (matches.length === 1) {
    return {
      status: 'matched',
      by: source.supplierItemNo ? '材料名称/款号' : '材料名称',
      record: matches[0],
    }
  }
  if (matches.length > 1 && source.materialSpec) {
    const specMatches = matches.filter((record) =>
      sameText(record.spec, source.materialSpec)
    )
    if (specMatches.length > 0) matches = specMatches
  }
  if (matches.length > 1 && source.color) {
    const colorMatches = matches.filter((record) =>
      sameText(record.color, source.color)
    )
    if (colorMatches.length > 0) matches = colorMatches
  }
  if (matches.length === 1) {
    return { status: 'matched', by: '材料名称/规格', record: matches[0] }
  }
  return {
    status: matches.length > 1 ? 'ambiguous' : 'missing',
    by: matches.length > 1 ? '材料名称' : '',
    record: null,
  }
}

function matchUnit(sourceUnit, units) {
  const matches = usableRecords(units).filter((record) =>
    unitRecordMatchesLabel(record, sourceUnit)
  )
  if (matches.length === 1) {
    return { status: 'matched', by: '单位代码/名称', record: matches[0] }
  }
  return {
    status: matches.length > 1 ? 'ambiguous' : 'missing',
    by: matches.length > 1 ? '单位代码/名称' : '',
    record: null,
  }
}

function buildSourceNote(parsed) {
  const source = `Excel 导入来源：${parsed.fileName}（${parsed.sheetName}）`
  const originalNote = normalizeText(parsed.context?.sourceNote)
  return boundedNote(
    originalNote ? `${source}；原表备注：${originalNote}` : source,
    '整单'
  )
}

function matchStatusLabel(match) {
  if (match.status === 'conflict') return match.label
  if (match.status === 'matched') return `已按${match.by}唯一匹配`
  if (match.status === 'ambiguous') return `${match.by || '资料'}存在多个匹配项`
  return '未匹配到现有资料'
}

export function buildBOMImportDraft(
  parsed,
  { products = [], materials = [], units = [] } = {}
) {
  if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length <= 0) {
    fail('Excel 解析结果中没有 BOM 明细', 'empty_bom_rows')
  }
  const productMatch = matchProduct(parsed.context || {}, products)
  const items = parsed.rows.map((row) => {
    for (const [key, label] of [['materialCode', '材料编号'], ['materialName', '物料名称'], ['supplierItemNo', '厂商料号'], ['materialSpec', '规格'], ['color', '颜色']]) {
      if ([...String(row[key] || '')].length > 255) fail(`原表第 ${row.rowNumber} 行${label}不能超过 255 个字符`)
    }
    let materialMatch = matchMaterial(row, materials)
    const conflict = bomMaterialConflictText({ _import_source: row }, materialMatch.record, units)
    if (conflict) materialMatch = { status: 'conflict', record: null, label: conflict }
    const unitMatch = matchUnit(row.unit, units)
    return {
      _material_group_key:
        row.materialName || row.materialCode
          ? JSON.stringify(
              [
                row.materialCode,
                row.materialName,
                row.supplierItemNo,
                row.materialSpec,
                row.color,
                row.unit,
              ].map(comparisonText)
            )
          : undefined,
      material_id: positiveID(materialMatch.record?.id),
      quantity: normalizeBOMSourceNumber(row.quantity || row.rawQuantity) || row.quantity || row.rawQuantity || '',
      unit_id: positiveID(unitMatch.record?.id),
      loss_rate: row.lossRate,
      position: row.position,
      piece_count: row.pieceCount,
      total_usage_snapshot: row.totalUsageSnapshot,
      source_snapshot: row.sourceSnapshot ? {
        ...row.sourceSnapshot,
        file_name: parsed.fileName,
        material_code: row.materialCode || '',
        material_name: row.materialName || '',
        supplier_item_no: row.supplierItemNo || '',
        material_spec: row.materialSpec || '',
        color: row.color || '',
      } : undefined,
      process_base: row.processBase,
      process_method: row.processMethod,
      note: row.note,
      _import_source: {
        rowNumber: row.rowNumber,
        materialCode: row.materialCode,
        materialName: row.materialName,
        supplierItemNo: row.supplierItemNo,
        materialSpec: row.materialSpec,
        color: row.color,
        unit: row.unit,
        cells: row.sourceCells,
        rawQuantity: row.rawQuantity,
        rawTotalUsage: row.rawTotalUsage,
        lossSource: row.lossSource,
        lossIssue: row.lossIssue,
        materialMatchStatus: materialMatch.status,
        associatedMaterialID: positiveID(materialMatch.record?.id),
        materialMatchLabel: matchStatusLabel(materialMatch),
        unitMatchStatus: unitMatch.status,
        unitMatchLabel: matchStatusLabel(unitMatch),
      },
    }
  })
  const values = {
    product_id: positiveID(productMatch.record?.id),
    version: '',
    source_order_no: parsed.context?.sourceOrderNo || '',
    quantity_text: parsed.context?.quantityText || '',
    spare_text: parsed.context?.spareText || '',
    print_date: parsed.context?.printDate || '',
    designer: truncateText(parsed.context?.designer, 255),
    maker: truncateText(parsed.context?.maker, 255),
    auditor: truncateText(parsed.context?.auditor, 255),
    hair_direction: truncateText(parsed.context?.hairDirection, 255),
    note: buildSourceNote(parsed),
    items,
  }
  return {
    values,
    review: {
      fileName: parsed.fileName,
      sheetName: parsed.sheetName,
      rowCount: items.length,
      columns: parsed.columns,
      productCode: parsed.context?.code || '',
      productName: parsed.context?.name || '',
      quantityText: values.quantity_text,
      productMatchStatus: productMatch.status,
      productMatchLabel: matchStatusLabel(productMatch),
      lossEvidence: parsed.rows.reduce(
        (counts, row) => ({
          ...counts,
          [row.lossSource]: Number(counts[row.lossSource] || 0) + 1,
        }),
        {}
      ),
    },
  }
}

export function resolveBOMImportQuantity(currentValue, sourceValue) {
  const currentText = String(currentValue ?? '')
  const sourceNumber = normalizeBOMSourceNumber(sourceValue)
  const sourceQuantity = sourceNumber && sourceNumber !== '0' ? sourceNumber : ''
  const filled = !currentText.trim() && Boolean(sourceQuantity)
  const quantityText = filled ? sourceQuantity : currentText
  const currentNumber = normalizeBOMSourceNumber(quantityText)
  return {
    quantityText,
    sourceQuantity,
    filled,
    valid: Boolean(currentNumber && currentNumber !== '0'),
    differs: Boolean(sourceQuantity && currentText.trim() && currentNumber !== sourceQuantity),
  }
}

export function describeBOMImportQuantity(currentValue, sourceValue, { pending = false } = {}) {
  const quantity = resolveBOMImportQuantity(currentValue, sourceValue)
  if (quantity.filled) {
    return pending
      ? `同时带入原表订单数量 ${quantity.sourceQuantity}。`
      : `请填写订单数量（原表 ${quantity.sourceQuantity}），以计算总用量。`
  }
  if (!quantity.valid) return '请填写有效订单数量，以计算总用量。'
  return quantity.differs
    ? `保留当前订单数量 ${quantity.quantityText}（原表 ${quantity.sourceQuantity}），总用量按当前数量计算。`
    : ''
}

export function mergeBOMImportedValues(currentValues, draft, mode = 'append') {
  const quantity = resolveBOMImportQuantity(currentValues?.quantity_text, draft.values.quantity_text)
  let existing = Array.isArray(currentValues?.items) ? currentValues.items : []
  if (quantity.filled) existing = invalidateBOMUsageSnapshots(existing, { quantity_text: quantity.quantityText })
  const currentQuantity = normalizeBOMSourceNumber(quantity.quantityText)
  let imported = draft.values.items.map((item) => {
    const copy = { ...item }
    delete copy.id
    delete copy.bom_header_id
    return copy
  })
  // A total from another order quantity cannot remain the current draft's total.
  if (!quantity.sourceQuantity || currentQuantity !== quantity.sourceQuantity) {
    imported = invalidateBOMUsageSnapshots(imported, { quantity_text: quantity.quantityText })
  }
  const items = mode === 'replace' ? imported : [...existing, ...imported]
  if (items.length > MAX_BOM_IMPORT_ROWS) {
    fail('BOM 明细合计超过 1000 行，请选择替换明细或拆分后再导入', 'too_many_bom_rows')
  }
  return { items, quantity_text: quantity.quantityText }
}

export function getBOMImportLineIssues(line = {}) {
  const issues = []
  if (!positiveID(line.material_id)) {
    issues.push({ field: 'material_id', message: '请选择对应物料档案' })
  }
  if (!positiveID(line.unit_id)) {
    issues.push({ field: 'unit_id', message: '请选择现有单位' })
  }
  const quantityUnits = parseBOMSourceNumber(line.quantity)
  if (
    !quantityUnits?.units
  ) {
    issues.push({
      field: 'quantity',
      message: '材料用量必须为有效正数',
    })
  }
  if (!isValidBOMDraftLoss(line.loss_rate, canLeaveBOMLossBlank(line))) {
    issues.push({
      field: 'loss_rate',
      message:
        line?._import_source?.lossIssue ||
        '损耗率必须为有效非负数',
    })
  }
  return issues
}

export function describeBOMImportLineStatus(issues = []) {
  if (issues.length === 0) return '已匹配'
  if (issues.length > 1) return `${issues.length} 项待处理`
  return {
    material_id: '待选择物料',
    unit_id: '待选择单位',
    quantity: '用量有误',
    loss_rate: '损耗有误',
  }[issues[0].field] || '1 项待处理'
}

export function getBOMImportDraftIssues(values = {}) {
  const issues = []
  if (!positiveID(values.product_id)) {
    issues.push({
      scope: 'header',
      field: 'product_id',
      message: '请选择现有产品',
    })
  }
  const items = Array.isArray(values.items) ? values.items : []
  if (items.length <= 0) {
    issues.push({
      scope: 'items',
      field: 'items',
      message: '至少保留一条 BOM 明细',
    })
  }
  const groupByIndex = new Map(
    groupBOMMaterials(items).flatMap((group) =>
      group.indexes.map((index) => [index, group])
    )
  )
  items.forEach((line, index) => {
    for (const issue of getBOMImportLineIssues(line)) {
      // Material and unit selectors are shared by all parts in a rendered group.
      const itemIndexes = ['material_id', 'unit_id'].includes(issue.field)
        ? groupByIndex.get(index).indexes
        : [index]
      if (index !== itemIndexes[0]) continue
      issues.push({
        ...issue,
        scope: 'item',
        itemIndex: index,
        itemIndexes,
        rowNumber: line?._import_source?.rowNumber,
      })
    }
  })
  return issues
}

export function describeBOMImportIssues(issues = []) {
  const count = (field) =>
    issues.filter((issue) => issue.field === field).length
  return [
    count('product_id') && '选择产品',
    count('items') && '添加 BOM 明细',
    count('material_id') && `关联 ${count('material_id')} 种物料`,
    count('unit_id') && `补全 ${count('unit_id')} 组物料的单位`,
    count('quantity') && `核对 ${count('quantity')} 个部位的用量`,
    count('loss_rate') && `核对 ${count('loss_rate')} 个部位的损耗`,
  ]
    .filter(Boolean)
    .join('、')
}
