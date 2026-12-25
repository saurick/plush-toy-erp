import { BOM_IMPORT_EXAMPLE_COLUMNS, BOM_IMPORT_EXAMPLE_SHEET } from '../data/bomImportFormat.mjs'
import { bomLossRateToPercent, calculateBOMUsage } from './bomMaterialGroups.mjs'
import { isBOMDecimalText, normalizeBOMSourceNumber, sumBOMSourceNumbers } from './bomSourceValues.mjs'
import { MAX_BOM_IMPORT_ROWS } from './bomXlsxImport.mjs'
import { excelQuantity } from './businessWorkbook.mjs'
import { WorkbookIssue } from './detailWorkbook.mjs'
import { formatUnixDate } from './masterDataOrderView.mjs'

const widths = [12, 20, 22, 16, 12, 8, 17, 8, 16, 11, 18, 13, 13, 22]
const grid = {
  borderStyle: 'thin',
  borderColor: '#666666',
  align: 'center',
  alignVertical: 'center',
  wrap: true,
}
const bold = { fontWeight: 'bold' }

function text(value, style) {
  return { type: String, value: String(value ?? ''), ...style }
}

function span(value, columnSpan, style) {
  return [text(value, { columnSpan, ...style }), ...Array(columnSpan - 1).fill(null)]
}

function decimal(value, style) {
  const number = excelQuantity(value)
  return typeof number === 'number' ? { type: Number, value: number, ...style } : text(value, style)
}

// Excel 公式只引用本表的固定列。写入十进制缓存，未打开过的下载文件也能直接交给导入器。
function worksheetFeature(results) {
  const worksheet = {
    transformElementAttributes(tag, attrs) {
      return tag === 'pageSetup' ? { ...attrs, fitToWidth: '1', fitToHeight: '0' } : attrs
    },
    transform(xml) {
      let index = 0
      const sheet = xml
        .replace('<sheetViews', '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews')
        .replaceAll('</f>', () => {
          const value = results[index++]
          return value ? `</f><v>${value}</v>` : '</f>'
        })
      if (index !== results.length) throw new WorkbookIssue('用量公式生成失败，请重新导出')
      return sheet
    },
  }
  return { files: { transform: { 'xl/worksheets/sheet{id}.xml': worksheet } } }
}

export async function bomAnalysisBlob(version, { detail, products, materials, units }, companyName) {
  const product = products[0]
  const { items } = detail
  if (
    !version.edit_version ||
    ['id', 'product_id', 'version', 'edit_version', 'status'].some((key) => version[key] !== detail[key]) ||
    (version.item_count != null && version.item_count !== items.length)
  ) {
    throw new WorkbookIssue('物料清单已变化，请刷新后重新导出')
  }
  if (!items.length) throw new WorkbookIssue('该版本还没有材料明细')
  if (items.length > MAX_BOM_IMPORT_ROWS) {
    throw new WorkbookIssue(`材料分析明细表最多支持 ${MAX_BOM_IMPORT_ROWS} 个部位`)
  }
  if (product?.id !== detail.product_id || !product.code || !product.name) {
    throw new WorkbookIssue('产品资料不完整，请刷新后重新导出')
  }

  const order = normalizeBOMSourceNumber(detail.quantity_text)
  const data = [
    [
      ...span(companyName, 8, { ...bold, align: 'center', fontSize: 16, height: 25 }),
      ...span(`毛向:${detail.hair_direction || ''}`, 3),
    ],
    [
      ...span(`材料分析明细表（${detail.version}）`, 8, {
        ...bold,
        align: 'center',
        fontSize: 15,
        height: 24,
      }),
      ...span(`设计师:${detail.designer || ''}`, 3),
    ],
    [
      null,
      text('产品编号:'),
      text(product.code),
      text('订单编号:'),
      ...span(detail.source_order_no, 4),
      ...span('数量:', 2),
      decimal(order || detail.quantity_text, { ...bold, backgroundColor: '#FFF2CC' }),
    ],
    [
      null,
      text('产品名称:'),
      ...span(product.name, 3),
      ...span(`含备品${detail.spare_text || ''}`, 3),
      ...span('日期:', 2),
      text(formatUnixDate(detail.print_date, { emptyText: '' })),
    ],
    BOM_IMPORT_EXAMPLE_COLUMNS.map(({ title }) =>
      text(title, { ...grid, ...bold, height: 30, backgroundColor: '#E6F2EF' })
    ),
  ]
  const materialByID = new Map(materials.map((entry) => [entry.id, entry]))
  const unitByID = new Map(units.map((entry) => [entry.id, entry.name || entry.code]))
  const results = []
  function formula(value, result, style) {
    results.push(result)
    return { type: 'Formula', value, ...grid, ...style }
  }

  // 只合并相邻同料同单位的行，避免跨组重排或把不同单位相加。
  for (let start = 0; start < items.length;) {
    const first = items[start]
    const material = materialByID.get(first.material_id)
    const unit = unitByID.get(first.unit_id)
    if (!material?.name || !unit) throw new WorkbookIssue('材料或单位资料不完整，请刷新后重新导出')
    let end = start + 1
    while (
      end < items.length &&
      items[end].material_id === first.material_id &&
      items[end].unit_id === first.unit_id
    ) {
      end++
    }
    const group = items.slice(start, end)
    const from = data.length + 1
    const totals = []
    for (const [index, item] of group.entries()) {
      if (
        item.bom_header_id !== detail.id ||
        !isBOMDecimalText(item.quantity, { positive: true }) ||
        !isBOMDecimalText(item.loss_rate)
      ) {
        throw new WorkbookIssue('部位用量或损耗资料不完整，请刷新后重新导出')
      }
      const row = data.length + 1
      const total = calculateBOMUsage(item.quantity, item.loss_rate, order)
      totals.push(total)
      data.push([
        ...[
          material.category,
          material.name,
          material.supplier_item_no,
          material.spec,
          material.color,
          unit,
        ].map((value) => (index === 0 ? text(value, { ...grid, rowSpan: group.length }) : null)),
        text(item.position, grid),
        text(item.piece_count, grid),
        decimal(item.quantity, grid),
        decimal(bomLossRateToPercent(item.loss_rate), grid),
        formula(`IF(OR($K$3="",I${row}="",J${row}=""),"",IFERROR(I${row}*(1+J${row}/100)*$K$3,""))`, total),
        text(item.process_base, grid),
        text(item.process_method, grid),
        text(item.note, grid),
      ])
    }
    if (group.length > 1) {
      const to = data.length
      const quantities = group.map((item) => item.quantity)
      // SUM 会忽略以文本保真的超长小数，乘以 1 让 Excel 在重算时也计入这些部位。
      const numericText = quantities.some((value) => typeof excelQuantity(value) === 'string')
      const sum = numericText ? `SUMPRODUCT(I${from}:I${to}*1)` : `SUM(I${from}:I${to})`
      data.push([
        ...span(numericText ? '合计' : '材料小计', 8, { ...grid, ...bold }),
        formula(sum, sumBOMSourceNumbers(quantities), bold),
        text('', grid),
        formula(
          `IF(COUNT(K${from}:K${to})=${group.length},SUM(K${from}:K${to}),"")`,
          sumBOMSourceNumbers(totals),
          bold
        ),
        ...span('', 3, grid),
      ])
    }
    start = end
  }
  data.push([], [...span(`制表:${detail.maker || ''}`, 11), ...span(`审核:${detail.auditor || ''}`, 3)])
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  const workbook = writeExcelFile(
    data,
    {
      sheet: BOM_IMPORT_EXAMPLE_SHEET,
      columns: widths.map((width) => ({ width })),
      stickyRowsCount: 5,
      orientation: 'landscape',
      showGridLines: false,
    },
    { features: [worksheetFeature(results)] }
  )
  if (typeof workbook.toBlobWithSyncZip !== 'function') {
    throw new WorkbookIssue('Excel 导出组件版本不匹配，请刷新页面。如仍无法导出，请联系管理员更新前端。')
  }
  return workbook.toBlobWithSyncZip()
}
