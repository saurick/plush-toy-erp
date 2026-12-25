import assert from 'node:assert/strict'
import test from 'node:test'
import { bomAnalysisBlob } from './bomAnalysisWorkbook.mjs'
import { buildBOMImportDraft, MAX_BOM_IMPORT_ROWS, parseBOMXlsx } from './bomXlsxImport.mjs'
import { readXlsxWorkbook } from './xlsxWorkbook.mjs'
import { BOM_IMPORT_EXAMPLE_COLUMNS, BOM_IMPORT_EXAMPLE_SHEET } from '../data/bomImportFormat.mjs'

const version = { id: 5, product_id: 11, version: 'V3', edit_version: 9, status: 'DRAFT' }
const refs = {
  products: [{ id: 11, code: '00012', name: '毛绒熊' }],
  materials: [
    {
      id: 21,
      category: '主料',
      name: '短毛绒',
      supplier_item_no: '001',
      spec: '51"',
      color: '蓝',
      default_unit_id: 1,
    },
    { id: 22, name: '填充棉', default_unit_id: 2 },
  ],
  units: [
    { id: 1, name: '码' },
    { id: 2, name: '千克' },
  ],
}
const part = {
  bom_header_id: 5,
  material_id: 21,
  unit_id: 1,
  position: '前片',
  piece_count: '2',
  quantity: '0.42',
  loss_rate: '0.05',
  process_base: '贴衬',
  process_method: '热裁',
  note: '=1+2',
}
const file = { fileName: '材料分析明细表-00012-V3.xlsx' }

async function exportBytes(values, references = refs) {
  const detail = { ...version, ...values }
  const blob = await bomAnalysisBlob(version, { ...references, detail }, '示例工厂')
  return blob.arrayBuffer()
}

test('按示例列序导出，部位、损耗、加工和表头可原样带入新草稿，小计不重复计量', async () => {
  const bytes = await exportBytes({
    quantity_text: '100',
    source_order_no: '0007',
    spare_text: '2',
    hair_direction: '顺毛',
    designer: '甲',
    maker: '乙',
    auditor: '丙',
    print_date: Date.UTC(2026, 3, 1, 8) / 1000,
    items: [
      {
        ...part,
        total_usage_snapshot: '9999',
        source_snapshot: { material_name: '旧名', total_formula: 'OLD()' },
      },
      { ...part, quantity: '0.08' },
      { ...part, material_id: 22, unit_id: 2, loss_rate: '0', process_base: '' },
      { ...part, position: '后片' },
    ],
  })
  const { sheets } = await readXlsxWorkbook(bytes)
  assert.deepEqual(
    sheets.map((sheet) => sheet.name),
    [BOM_IMPORT_EXAMPLE_SHEET]
  )
  const [sheet] = sheets
  assert.deepEqual(
    sheet.rows[4].values,
    BOM_IMPORT_EXAMPLE_COLUMNS.map(({ title }) => title)
  )
  assert(
    sheet.mergeRanges.some((range) => range.startColumn === 2 && range.startRow === 6 && range.endRow === 7)
  )
  assert.equal(sheet.rows[5].formulas[13], undefined)
  assert.match(sheet.rows[5].formulas[10], /I6\*\(1\+J6\/100\)\*\$K\$3/u)
  assert.equal(sheet.rows[7].formulas[8], 'SUM(I6:I7)')
  assert.equal(sheet.rows[7].values[10], '52.5')
  const parsed = await parseBOMXlsx(bytes, file)
  assert.deepEqual(
    parsed.rows.map((row) => row.rawTotalUsage),
    ['44.1', '8.4', '42', '44.1']
  )
  const { values } = buildBOMImportDraft(parsed, refs)
  assert.deepEqual(
    [
      values.product_id,
      values.version,
      values.source_order_no,
      values.quantity_text,
      values.spare_text,
      values.designer,
      values.maker,
      values.auditor,
      values.hair_direction,
      values.print_date,
    ],
    [11, '', '0007', '100', '2', '甲', '乙', '丙', '顺毛', '2026-04-01']
  )
  assert.deepEqual(
    values.items.map((item) => item.material_id),
    [21, 21, 22, 21]
  )
  assert.deepEqual(
    values.items.map((item) => item.unit_id),
    [1, 1, 2, 1]
  )
  for (const [key, value] of Object.entries(part)) {
    if (key !== 'bom_header_id') assert.equal(values.items[0][key], value, key)
  }
  assert.equal(values.items[2].loss_rate, '0')
  assert.equal(values.items[2].process_base, '')
  assert.equal(values.items[2].source_snapshot.supplier_item_no, '')
})

test('没有有效数量时保留空合计，长小数无损回导，合计行不当部位', async () => {
  const exact = { ...part, quantity: '0.01234567890123456789', loss_rate: '0.01234567890123456789' }
  for (const quantity of ['', '100 PCS', '100']) {
    const bytes = await exportBytes({ items: [exact, { ...exact }], quantity_text: quantity })
    const parsed = await parseBOMXlsx(bytes, file)
    assert.equal(parsed.context.quantityText, quantity)
    assert.equal(parsed.context.sourceOrderNo, '')
    assert.equal(parsed.rows.length, 2)
    for (const row of parsed.rows) {
      assert.equal(row.quantity, exact.quantity)
      assert.equal(row.lossRate, exact.loss_rate)
      assert.equal(Boolean(row.rawTotalUsage), quantity === '100')
    }
  }
})

test('版本漂移、缺项、跨单、超出导入容量时拒绝下载', async () => {
  for (const values of [
    { edit_version: 10, items: [part] },
    { status: 'ACTIVE', items: [part] },
    { items: [] },
    { items: [{ ...part, bom_header_id: 7 }] },
    { items: [{ ...part, material_id: 41 }] },
    { items: [{ ...part, unit_id: 41 }] },
    { items: [{ ...part, loss_rate: '' }] },
    { items: Array(MAX_BOM_IMPORT_ROWS + 1).fill(part) },
  ]) {
    await assert.rejects(exportBytes(values), /已变化|没有材料|不完整|最多支持/u)
  }
})

test('1000 个同料部位导出后能直接回导全部明细，末行小计不占部位名额', async () => {
  const items = Array.from({ length: MAX_BOM_IMPORT_ROWS }, (_, index) => ({
    ...part,
    position: `部位${index + 1}`,
  }))
  const bytes = await exportBytes({ items, quantity_text: '100' })
  const parsed = await parseBOMXlsx(bytes, file)
  assert.equal(parsed.rows.length, items.length)
  assert.equal(parsed.rows.at(-1).position, items.at(-1).position)
  assert.equal(parsed.rows.at(-1).rawTotalUsage, '44.1')
})
