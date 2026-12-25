/* eslint-disable no-bitwise -- the synthetic ZIP fixture needs CRC32 fields. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { groupBOMMaterials, getBOMUsage } from './bomMaterialGroups.mjs'
import { readXlsxWorkbook } from './xlsxWorkbook.mjs'
import { BusinessTextPolicy } from '../../common/consts/policies.generated.mjs'

import {
  BOMXlsxImportError,
  buildBOMImportDraft,
  describeBOMImportIssues,
  getBOMImportDraftIssues,
  mergeBOMImportedValues,
  describeBOMImportQuantity,
  parseBOMXlsx,
} from './bomXlsxImport.mjs'

test('混合草稿只允许手工新行留空损耗，导入缺值和已存行仍需核对', () => {
  const part = { material_id: 1, unit_id: 1, quantity: '2', loss_rate: null }
  const items = [
    part,
    { ...part, _import_source: { rowNumber: 5 }, loss_rate: '' },
    { ...part, _import_source: { rowNumber: 6 } },
    { ...part, source_snapshot: { loss_rate: '0.1' } },
    { ...part, id: 42 },
    { ...part, _import_source: { rowNumber: 7 }, loss_rate: '0' },
  ]
  const issues = getBOMImportDraftIssues({ product_id: 1, items })
  assert.deepEqual(issues.map(({ field, itemIndex }) => [field, itemIndex]),
    [1, 2, 3, 4].map((index) => ['loss_rate', index]))
})

test('detail import appends rows while preserving current identities and header values', () => {
  const current = { product_id: 7, version: '打样版', quantity_text: '50', note: '保留备注', items: [{ id: 91, material_id: 2, quantity: '0.5', total_usage_snapshot: '26' }] }
  const draft = { values: { product_id: 8, quantity_text: '100', items: [{ id: 5, bom_header_id: 6, material_id: 3, quantity: '1', loss_rate: '0.1', total_usage_snapshot: '110', _import_source: { rowNumber: 6 } }] } }
  const before = structuredClone({ current, draft })
  const values = mergeBOMImportedValues(current, draft)
  const { items } = values
  assert.equal(values.quantity_text, '50')
  assert.deepEqual(Object.keys(values).sort(), ['items', 'quantity_text'])
  assert.equal(items.length, 2)
  assert.deepEqual(items[0], current.items[0])
  assert.equal(items[1].id, undefined)
  assert.equal(items[1].bom_header_id, undefined)
  assert.equal(items[1].total_usage_snapshot, undefined)
  assert.deepEqual(items[1]._import_source, { rowNumber: 6 })
  assert.deepEqual({ current, draft }, before)
})

test('detail import retains Excel total precision only for the same valid order quantity', () => {
  const draft = { values: { quantity_text: '100', items: [{ total_usage_snapshot: '55.000001', quantity: '0.5' }] } }
  const equivalent = mergeBOMImportedValues({ quantity_text: '100.000000' }, draft)
  assert.equal(equivalent.quantity_text, '100.000000')
  assert.equal(equivalent.items[0].total_usage_snapshot, '55.000001')
  for (const quantity of ['0', '99', '100 PCS']) {
    const merged = mergeBOMImportedValues({ quantity_text: quantity }, draft)
    assert.equal(merged.quantity_text, quantity)
    assert.equal(merged.items[0].total_usage_snapshot, undefined)
  }
  assert.equal(mergeBOMImportedValues({}, { values: { items: draft.values.items } }).items[0].total_usage_snapshot, undefined)
  assert.equal(mergeBOMImportedValues({ quantity_text: '0' }, { values: { ...draft.values, quantity_text: '0' } }).items[0].total_usage_snapshot, undefined)
})

test('empty editor imports source order quantity and calculates exact totals without changing other headers', () => {
  const source = { order_quantity: '100', quantity_value: '0.0123456789012345', total_value: '1.358024679135795' }
  const draft = { values: { product_id: 8, quantity_text: '100', items: [{ quantity: source.quantity_value, loss_rate: '0.1', total_usage_snapshot: source.total_value, source_snapshot: source }] } }
  for (const quantity of ['', undefined, null, '   ']) {
    const current = { product_id: 7, version: '核对版', quantity_text: quantity, items: [] }
    const before = structuredClone({ current, draft })
    const values = mergeBOMImportedValues(current, draft)
    assert.equal(values.quantity_text, '100')
    assert.equal(values.items[0].total_usage_snapshot, source.total_value)
    assert.deepEqual(values.items[0].source_snapshot, source)
    assert.equal(getBOMUsage(values.items[0], values.quantity_text), '1.358024679135795')
    assert.equal(({ ...current, ...values }).product_id, 7)
    assert.equal(({ ...current, ...values }).version, '核对版')
    assert.deepEqual({ current, draft }, before)
  }
  const existing = { quantity: '0.5', loss_rate: '0.1', total_usage_snapshot: '999' }
  const values = mergeBOMImportedValues({ items: [existing] }, draft)
  assert.equal(values.items[0].total_usage_snapshot, undefined, 'filling order quantity invalidates totals on existing parts too')
  assert.equal(getBOMUsage(values.items[0], values.quantity_text), '55')
  for (const sourceQuantity of ['', '0', '-1', '100 PCS', '1e999']) {
    const missing = mergeBOMImportedValues({}, { values: { ...draft.values, quantity_text: sourceQuantity } })
    assert.equal(missing.quantity_text, '')
    assert.equal(missing.items[0].total_usage_snapshot, undefined)
    assert.equal(missing.items[0].source_snapshot.total_value, source.total_value)
  }
})

test('order quantity notices distinguish fill, difference, equivalent values and a later clear', () => {
  assert.equal(describeBOMImportQuantity('', '100', { pending: true }), '同时带入原表订单数量 100。')
  assert.equal(describeBOMImportQuantity('50', '100'), '保留当前订单数量 50（原表 100），总用量按当前数量计算。')
  assert.equal(describeBOMImportQuantity('100.000', '1e2'), '')
  assert.equal(describeBOMImportQuantity('', '100'), '请填写订单数量（原表 100），以计算总用量。')
  assert.equal(describeBOMImportQuantity('invalid', '100'), '请填写有效订单数量，以计算总用量。')
})

test('replacement removes current rows and bounds the resulting draft to 1000 parts', () => {
  const draft = { values: { quantity_text: '1', items: [{ material_id: 3, quantity: '1' }, { material_id: 3, quantity: '2' }] } }
  const current = { quantity_text: '1', items: [{ id: 91, material_id: 2 }] }
  assert.deepEqual(mergeBOMImportedValues(current, draft, 'replace'), draft.values)
  assert.equal(mergeBOMImportedValues({ ...current, items: Array.from({ length: 998 }, () => current.items[0]) }, draft).items.length, 1000)
  assert.throws(() => mergeBOMImportedValues({ ...current, items: Array.from({ length: 999 }, () => current.items[0]) }, draft), /超过 1000 行/u)
  assert.equal(mergeBOMImportedValues({ ...current, items: Array.from({ length: 1000 }, () => current.items[0]) }, draft, 'replace').items.length, 2)
})

test('supplier reference participates in material matching without inventing master data', () => {
  const supplierItemNo = '示例织造AB-001#-02#米白'
  const parsed = {
    rows: [
      { materialName: '短毛绒', supplierItemNo, quantity: '1', unit: '米' },
    ],
  }
  const materials = [
    { id: 1, code: 'MAT-1', name: '短毛绒', supplier_item_no: supplierItemNo },
    { id: 2, code: 'MAT-2', name: '短毛绒', supplier_item_no: '另一示例CD-2#' },
    {
      id: 3,
      code: 'MAT-3',
      name: '其他面料',
      supplier_item_no: supplierItemNo,
    },
  ]
  const source = structuredClone(materials)
  const draft = buildBOMImportDraft(parsed, { materials })
  assert.equal(draft.values.items[0].material_id, 1)
  assert.equal(
    draft.values.items[0]._import_source.supplierItemNo,
    supplierItemNo
  )
  for (const values of [
    [],
    [materials[1]],
    [{ ...materials[0], supplier_item_no: '' }],
    [materials[0], { ...materials[0], id: 4 }],
  ]) {
    assert.equal(
      buildBOMImportDraft(parsed, { materials: values }).values.items[0]
        .material_id,
      undefined
    )
  }
  assert.deepEqual(materials, source)
})

const CRC32_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let entry = value
  for (let bit = 0; bit < 8; bit += 1) {
    entry = (entry >>> 1) ^ (0xedb88320 & -(entry & 1))
  }
  return entry >>> 0
})

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function createZip(entries) {
  const localParts = []
  const centralParts = []
  let localOffset = 0

  for (const [name, content] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name)
    const contentBuffer = Buffer.from(content)
    const compressed = deflateRawSync(contentBuffer)
    const checksum = crc32(contentBuffer)
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0x0800, 6)
    localHeader.writeUInt16LE(8, 8)
    localHeader.writeUInt32LE(checksum, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(contentBuffer.length, 22)
    localHeader.writeUInt16LE(nameBuffer.length, 26)
    localParts.push(localHeader, nameBuffer, compressed)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(8, 10)
    centralHeader.writeUInt32LE(checksum, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(contentBuffer.length, 24)
    centralHeader.writeUInt16LE(nameBuffer.length, 28)
    centralHeader.writeUInt32LE(localOffset, 42)
    centralParts.push(centralHeader, nameBuffer)
    localOffset += localHeader.length + nameBuffer.length + compressed.length
  }

  const centralDirectory = Buffer.concat(centralParts)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(entries).length, 8)
  end.writeUInt16LE(Object.keys(entries).length, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(localOffset, 16)
  return Buffer.concat([...localParts, centralDirectory, end])
}

function columnLetters(index) {
  let value = index
  let letters = ''
  while (value > 0) {
    value -= 1
    letters = `${String.fromCharCode(65 + (value % 26))}${letters}`
    value = Math.floor(value / 26)
  }
  return letters
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function createSheetXml(rows, merges = []) {
  const rowXml = rows
    .map((values, rowIndex) => {
      const cells = values
        .map((value, columnIndex) => {
          if (value === null || value === undefined || value === '') return ''
          const reference = `${columnLetters(columnIndex + 1)}${rowIndex + 1}`
          if (typeof value === 'object') {
            return `<c r="${reference}"${value.style === undefined ? '' : ` s="${value.style}"`}>${value.formula ? `<f>${escapeXml(value.formula)}</f>` : ''}<v>${escapeXml(value.value)}</v></c>`
          }
          return `<c r="${reference}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`
        })
        .join('')
      return cells ? `<row r="${rowIndex + 1}">${cells}</row>` : `<row r="${rowIndex + 1}"/>`
    })
    .join('')
  const mergeXml = merges.length
    ? `<mergeCells count="${merges.length}">${merges
        .map((reference) => `<mergeCell ref="${reference}"/>`)
        .join('')}</mergeCells>`
    : ''
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rowXml}</sheetData>${mergeXml}</worksheet>`
}

function createWorkbook(sheets, styles, extraEntries = {}) {
  const workbookSheets = sheets
    .map(
      (sheet, index) =>
        `<sheet name="${escapeXml(sheet.name)}" state="${escapeXml(sheet.state || 'visible')}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
    )
    .join('')
  const relationships = sheets
    .map(
      (_sheet, index) =>
        `<Relationship Id="rId${index + 1}" Type="worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
    )
    .join('')
  const entries = {
    'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns:r="relationships"><sheets>${workbookSheets}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?><Relationships>${relationships}</Relationships>`,
  }
  if (styles) entries['xl/styles.xml'] = styles
  sheets.forEach((sheet, index) => {
    entries[`xl/worksheets/sheet${index + 1}.xml`] = createSheetXml(
      sheet.rows,
      sheet.merges
    )
  })
  return createZip({ ...entries, ...extraEntries })
}

function firstFormatWorkbook(styleHeader = '厂商料号') {
  return createWorkbook([
    {
      name: '材料分析明细表',
      merges: ['H5:I5'],
      rows: [
        ['测试公司', null, null, null, null, '毛向:单方向'],
        ['物 料 分 析 明 细 表'],
        [
          '产品编号：',
          '26029#',
          '订单编号:',
          'WL260102',
          null,
          '数量:PCS',
          '200',
          '含备品0',
        ],
        [
          '产品名称:',
          '测试产品',
          null,
          null,
          null,
          '日 期:',
          '46041',
          '设计师：测试员',
        ],
        [
          '物料名称',
          styleHeader,
          '规格',
          '单位',
          '组装部位',
          '单位用量',
          '总用量\n含损耗10％',
          '加工程序',
          null,
          '备注：',
        ],
        [
          '测试布料',
          'SUP-1',
          '58"',
          'Y',
          '前片*1',
          '0.5',
          '110',
          '贴衬',
          '激光',
          '布料备注',
        ],
        [null, null, null, null, '后片*1', '1', '200', null, '激光'],
        ['审核：', null, null, null, '制表：制表员'],
      ],
    },
  ])
}

function secondFormatWorkbook() {
  return createWorkbook([
    {
      name: '材料分析明细表-1',
      rows: [
        [null, '测试公司', null, null, null, null, null, null, '毛向:双方向'],
        [null, '物 料 分 析 明 细 表'],
        [
          null,
          '产品编号：',
          '26204#',
          '订单编号:',
          null,
          'XH260401',
          null,
          null,
          '数量:(PCS)',
          null,
          '100',
          '含备品2',
        ],
        [
          null,
          '产品名称:',
          '第二产品',
          null,
          null,
          null,
          null,
          null,
          '日 期:',
          null,
          '2026-04-10',
          '设计师：设计员',
        ],
        [
          '材料类别',
          '物料名称',
          '厂商料号',
          '规格',
          '颜色',
          '单位',
          '组装部位',
          '片数',
          '单位用量',
          '损耗%',
          '总用量\n含损耗',
          '加工方式',
          '加工方式',
          '备注:原表总备注',
        ],
        [
          null,
          '测试毛绒',
          '客供',
          '51"',
          '黑色',
          'Y',
          '脸*1',
          null,
          '1',
          '10',
          '110',
          '贴纸朴',
          '热裁',
        ],
        [
          null,
          null,
          null,
          null,
          null,
          null,
          '后头*2',
          null,
          '1',
          null,
          '110',
          null,
          '热裁',
        ],
        [
          null,
          '测试扣',
          null,
          '10mm',
          null,
          'PCS',
          '扣*2',
          '2',
          '2',
          null,
          '200',
          null,
          null,
          '配套使用',
        ],
      ],
    },
  ])
}

test('parseBOMXlsx: first material-detail shape keeps unit usage canonical and derives per-line loss', async () => {
  const result = await parseBOMXlsx(firstFormatWorkbook(), {
    fileName: '第一类 BOM.xlsx',
  })

  assert.equal(result.sheetName, '材料分析明细表')
  assert.equal(result.context.code, '26029#')
  assert.equal(result.context.sourceOrderNo, 'WL260102')
  assert.equal(result.context.quantityText, '200')
  assert.equal(result.context.spareText, '0')
  assert.equal(result.context.printDate, '2026-01-19')
  assert.equal(result.context.designer, '测试员')
  assert.equal(result.context.maker, '制表员')
  assert.equal(result.context.hairDirection, '单方向')
  assert.equal(result.rows.length, 2)
  assert.equal(result.rows[0].materialName, '测试布料')
  assert.equal(result.rows[0].quantity, '0.5')
  assert.equal(result.rows[0].totalUsageSnapshot, '110')
  assert.equal(result.rows[0].lossRate, '0.1')
  assert.equal(result.rows[0].processBase, '贴衬')
  assert.equal(result.rows[0].processMethod, '激光')
  assert.equal(result.rows[1].materialName, '测试布料')
  assert.equal(result.rows[1].lossRate, '0')
})

test('material import keeps row coordinates after a self-closing blank row and reports broken references', async () => {
  const name = '材料分析明细表'
  const sheet = {
    name,
    rows: [
      ['物料名称', '规格', '单位', '组装部位', '单位用量', '总用量'],
      [],
      ['模拟布料', '58"', 'Y', '前片', '1', '10'],
    ],
  }
  const result = await parseBOMXlsx(createWorkbook([sheet]), { fileName: '空行.xlsx' })
  assert.equal(result.rows[0].rowNumber, 3)
  sheet.rows[2][5] = { value: '#REF!', formula: 'A3+#REF!' }
  await assert.rejects(
    parseBOMXlsx(createWorkbook([sheet]), { fileName: '无效引用.xlsx' }),
    /第 3 行包含无效单元格引用/
  )
})

test('parseBOMXlsx: second shape normalizes explicit percentages and infers blank losses from totals', async () => {
  const result = await parseBOMXlsx(secondFormatWorkbook(), {
    fileName: '第二类 BOM.xlsx',
  })

  assert.equal(result.sheetName, '材料分析明细表-1')
  assert.equal(result.context.printDate, '2026-04-10')
  assert.equal(result.context.sourceNote, '原表总备注')
  assert.equal(result.rows.length, 3)
  assert.equal(result.rows[0].lossRate, '0.1')
  assert.equal(result.rows[0].lossSource, 'explicit')
  assert.equal(result.rows[0].processBase, '贴纸朴')
  assert.equal(result.rows[0].processMethod, '热裁')
  assert.equal(result.rows[1].lossRate, '0.1')
  assert.equal(result.rows[1].lossSource, 'calculated')
  assert.equal(result.rows[2].lossRate, '0')
  assert.equal(result.rows[2].pieceCount, '2')
})

test('隐藏的分析表和汇总后再计算的无名行阻止导入，明确部位按明细保留', async () => {
  const parse = (state, position = '', formula = '=SUM($F$2:F3)*1.03') => parseBOMXlsx(createWorkbook([{
    name: '材料分析明细表',
state,
    rows: [
      ['物料名称', '厂商料号', '规格', '单位', '组装部位', '单位用量', '总用量'],
      ['绒布', 'A', '58', '码', '左', '1', '10'],
      ['', '', '', '', '右', '2', '20'],
      ['', '', '', '', position, { formula, value: '3.09' }, '30.9'],
    ],
  }]), { fileName: '用料.xlsx' })
  for (const state of ['hidden', 'veryHidden']) {
    await assert.rejects(parse(state), /已隐藏。第 4 行.*重复计量/u)
    await assert.rejects(parse(state, '另加'), /已隐藏/u)
  }
  await assert.rejects(parse('visible'), /第 4 行.*重复计量/u)
  assert.equal((await parse('visible', '另加')).rows.length, 3)
  assert.equal((await parse('visible', '', 'SUM(F2:F3)')).rows.length, 2)
})

test('subtotal formulas are excluded before carrying identity, while actual parts without positions remain', async () => {
  const parsed = await parseBOMXlsx(
    createWorkbook([
      {
        name: '材料分析明细表',
        merges: ['H1:I1', 'H6:I6'],
        rows: [
          [
            '物料名称',
            '厂商料号',
            '规格',
            '单位',
            '组装部位',
            '单位用量',
            '总用量',
            '加工程序',
            null,
            '备注',
          ],
          [
            '合成面料',
            'SUP-A',
            '58寸',
            'Y',
            '前片',
            '0.1',
            '11',
            '贴衬',
            '热裁',
          ],
          [null, null, null, null, '后片', '0.2', '22'],
          [
            null,
            null,
            '777',
            null,
            null,
            { formula: 'SUM($F$2:F3)', value: '0.3' },
            { formula: 'SUM(G2:G3)', value: '33' },
          ],
          [null, null, null, null, '尾片', '0.02', '2.2'],
          ['合成配件', 'SUP-B', null, '套', null, '1', '100', '整套配对加工'],
          [null, null, null, null, null, '2', '200', null, '整套加工'],
          [
            '合成垫片',
            'SUP-C',
            null,
            '套',
            null,
            { formula: 'SUM(F6:F7)', value: '3' },
            '300',
          ],
        ],
      },
    ])
  )
  assert.deepEqual(
    parsed.rows.map((row) => row.rowNumber),
    [2, 3, 5, 6, 7, 8]
  )
  assert.equal(parsed.rows[2].materialSpec, '58寸')
  assert.equal(parsed.rows[0].processBase, '贴衬')
  assert.equal(parsed.rows[0].processMethod, '热裁')
  assert.equal(parsed.rows[3].processBase, '')
  assert.equal(parsed.rows[3].processMethod, '整套配对加工')
  assert.equal(parsed.rows[3].materialSpec, '')
  const draft = buildBOMImportDraft(parsed)
  assert.deepEqual(
    groupBOMMaterials(draft.values.items).map((group) => group.indexes),
    [[0, 1, 2], [3, 4], [5]]
  )
})

test('merged processing instructions crossing remarks become one row note without swallowing independent processing', async () => {
  for (const explicitBase of [false, true]) {
    const parsed = await parseBOMXlsx(
      createWorkbook([
        {
          name: '材料分析明细表',
          merges: [
            ...(!explicitBase ? ['D1:E1'] : []),
            'D2:F2',
            'E3:F3',
            'D4:E4',
          ],
          rows: [
            [
              '物料名称',
              '单位',
              '单位用量',
              explicitBase ? '加工基础' : '加工程序',
              explicitBase ? '加工方式' : null,
              '备注',
            ],
            ['合成配件', '套', '1', '衣片两端缝合，腰带留孔'],
            ['合成挂绳', '条', '1', '布底贴12g衬', '长度61mm，每端留一个孔'],
            ['合成布料', '米', '0.2', '配套激光裁剪', null, '纹向一致'],
            ['合成布料', '米', '0.1', '贴衬', '热裁', '单独备注'],
            ['合成空白', '件', '1'],
          ],
        },
      ])
    )
    const actual = parsed.rows.map(({ processBase, processMethod, note }) => ({
      processBase,
      processMethod,
      note,
    }))
    assert.deepEqual(actual, [
      { processBase: '', processMethod: '', note: '衣片两端缝合,腰带留孔' },
      {
        processBase: '布底贴12g衬',
        processMethod: '',
        note: '长度61mm,每端留一个孔',
      },
      {
        processBase: explicitBase ? '配套激光裁剪' : '',
        processMethod: explicitBase ? '' : '配套激光裁剪',
        note: '纹向一致',
      },
      { processBase: '贴衬', processMethod: '热裁', note: '单独备注' },
      { processBase: '', processMethod: '', note: '' },
    ])
    assert.deepEqual(
      buildBOMImportDraft(parsed).values.items.map(({ note }) => note || ''),
      actual.map(({ note }) => note)
    )
  }
})

test('unmatched import grouping uses full source identity and yields to selected material and unit', () => {
  const source = {
    materialName: '合成面料',
    supplierItemNo: 'SUP-A',
    materialSpec: '58寸',
    color: '白',
    unit: 'Y',
  }
  const parsed = {
    rows: [
      source,
      { ...source, position: '后片', rowNumber: 7 },
      { ...source, supplierItemNo: 'SUP-B' },
      { ...source, materialSpec: '36寸' },
      { ...source, color: '黑' },
      { ...source, unit: '米' },
      { ...source, materialCode: 'MAT-OTHER' },
      {},
      {},
    ],
  }
  const { items } = buildBOMImportDraft(parsed).values
  assert.deepEqual(
    groupBOMMaterials(items).map((group) => group.indexes),
    [[0, 1], [2], [3], [4], [5], [6], [7], [8]]
  )
  const selected = items.map((item, index) =>
    index < 3 ? { ...item, material_id: 1, unit_id: 2 } : item
  )
  assert.deepEqual(groupBOMMaterials(selected)[0].indexes, [0, 1, 2])
  assert.deepEqual(
    groupBOMMaterials(
      selected.map((item) => ({ ...item, material_id: undefined }))
    )[0].indexes,
    [0, 1]
  )
  assert.equal(items[0].material_id, undefined)
  assert.ok(getBOMImportDraftIssues({ items }).length > 0)
})

test('buildBOMImportDraft: only unique existing master data is linked and source identity stays reviewable', async () => {
  const parsed = await parseBOMXlsx(secondFormatWorkbook(), {
    fileName: '第二类 BOM.xlsx',
  })
  const draft = buildBOMImportDraft(parsed, {
    products: [
      {
        id: 11,
        code: 'P-11',
        name: '第二产品',
        style_no: '26204#',
        is_active: true,
      },
    ],
    materials: [
      {
        id: 21,
        code: 'M-21',
        name: '测试毛绒',
        supplier_item_no: '客供',
        spec: '48"',
      },
      {
        id: 22,
        code: 'M-22',
        name: '测试毛绒',
        supplier_item_no: '客供',
        spec: '51"',
      },
      { id: 23, code: 'M-23', name: '测试扣', spec: '10mm' },
    ],
    units: [
      { id: 31, code: 'YD', name: '码' },
      { id: 32, code: 'EA', name: '个' },
    ],
  })

  assert.equal(draft.values.product_id, 11)
  assert.equal(draft.values.version, '')
  assert.equal(draft.values.items[0].material_id, 22)
  assert.equal(draft.values.items[0].unit_id, 31)
  assert.equal(draft.values.items[2].material_id, 23)
  assert.equal(draft.values.items[2].unit_id, 32)
  assert.equal(draft.values.items[0].production_operation_code, undefined)
  assert.match(draft.values.note, /第二类 BOM\.xlsx/u)
  assert.match(draft.values.note, /原表总备注/u)
  assert.equal(draft.review.productMatchStatus, 'matched')
  assert.deepEqual(getBOMImportDraftIssues(draft.values), [])
})

test('buildBOMImportDraft: missing or ambiguous mappings stay blank until the user resolves them', async () => {
  const parsed = await parseBOMXlsx(secondFormatWorkbook(), {
    fileName: '第二类 BOM.xlsx',
  })
  const draft = buildBOMImportDraft(parsed, {
    products: [],
    materials: [
      {
        id: 21,
        code: 'M-21',
        name: '测试毛绒',
        supplier_item_no: '客供',
        spec: '51"',
      },
      {
        id: 22,
        code: 'M-22',
        name: '测试毛绒',
        supplier_item_no: '客供',
        spec: '51"',
      },
    ],
    units: [{ id: 31, code: 'YD', name: '码' }],
  })

  assert.equal(draft.values.product_id, undefined)
  assert.equal(draft.values.items[0].material_id, undefined)
  assert.equal(draft.values.items[2].material_id, undefined)
  assert.equal(draft.values.items[2].unit_id, undefined)
  const initialIssues = getBOMImportDraftIssues(draft.values)
  assert.ok(initialIssues.some((issue) => issue.field === 'product_id'))
  assert.ok(initialIssues.some((issue) => issue.field === 'material_id'))
  assert.ok(initialIssues.some((issue) => issue.field === 'unit_id'))

  const resolvedValues = structuredClone(draft.values)
  resolvedValues.product_id = 11
  resolvedValues.items.forEach((item, index) => {
    item.material_id = 20 + index
    item.unit_id = 31
  })
  assert.equal(getBOMImportDraftIssues(resolvedValues).length, 0)
})

test('import review counts shared selectors once and keeps each invalid part actionable', () => {
  const { values } = buildBOMImportDraft(
    {
      rows: Array.from({ length: 34 }, (_, index) => ({
        materialName: `合成材料 ${Math.floor(index / 2) + 1}`,
        unit: '件',
        rowNumber: index + 6,
        quantity: '1',
        lossRate: '0',
      })),
    },
    { units: [{ id: 1, name: '件' }] }
  )
  const issues = getBOMImportDraftIssues(values)
  assert.equal(issues.length, 18)
  assert.equal(issues[0].field, 'product_id')
  assert.deepEqual(issues[1], {
    scope: 'item',
    field: 'material_id',
    message: '请选择对应物料档案',
    itemIndex: 0,
    itemIndexes: [0, 1],
    rowNumber: 6,
  })
  assert.equal(describeBOMImportIssues(issues), '选择产品、关联 17 种物料')
  assert.equal(
    new Set(issues.flatMap((issue) => issue.itemIndexes || [])).size,
    34
  )

  const resolved = {
    ...values,
    product_id: 1,
    items: values.items.map((item, index) => ({
      ...item,
      material_id: Math.floor(index / 2) + 1,
    })),
  }
  assert.deepEqual(getBOMImportDraftIssues(resolved), [])
  const invalidParts = structuredClone(resolved)
  invalidParts.items[0].quantity = '0'
  invalidParts.items[1].quantity = ''
  invalidParts.items[1].loss_rate = '-1'
  assert.deepEqual(
    getBOMImportDraftIssues(invalidParts).map(({ field, itemIndex }) => [
      field,
      itemIndex,
    ]),
    [
      ['quantity', 0],
      ['quantity', 1],
      ['loss_rate', 1],
    ]
  )
  assert.equal(
    describeBOMImportIssues(getBOMImportDraftIssues(invalidParts)),
    '核对 2 个部位的用量、核对 1 个部位的损耗'
  )

  const cleared = structuredClone(resolved)
  cleared.product_id = undefined
  cleared.items.slice(0, 2).forEach((item) => {
    item.material_id = undefined
    item.unit_id = undefined
  })
  assert.equal(
    describeBOMImportIssues(getBOMImportDraftIssues(cleared)),
    '选择产品、关联 1 种物料、补全 1 组物料的单位'
  )
  cleared.items[1].unit_id = 2
  assert.equal(
    describeBOMImportIssues(getBOMImportDraftIssues(cleared)),
    '选择产品、关联 2 种物料、补全 1 组物料的单位'
  )
  cleared.items.splice(0, 2)
  assert.equal(
    describeBOMImportIssues(getBOMImportDraftIssues(cleared)),
    '选择产品'
  )
  assert.equal(
    describeBOMImportIssues(getBOMImportDraftIssues({ items: [] })),
    '选择产品、添加 BOM 明细'
  )
})

test('parseBOMXlsx: rejects workbooks without exactly one supported detail sheet', async () => {
  await assert.rejects(
    parseBOMXlsx(
      createWorkbook([{ name: '汇总表', rows: [['产品编号', 'P-1']] }]),
      { fileName: '汇总.xlsx' }
    ),
    (error) =>
      error instanceof BOMXlsxImportError && error.code === 'missing_bom_sheet'
  )

  const rows = [
    ['产品编号：', 'P-1'],
    ['产品名称:', '产品'],
    ['物料名称', '单位用量'],
    ['材料', '1'],
  ]
  await assert.rejects(
    parseBOMXlsx(
      createWorkbook([
        { name: '材料分析明细表', rows },
        { name: '材料分析明细表-1', rows },
      ]),
      { fileName: '两个 BOM.xlsx' }
    ),
    (error) =>
      error instanceof BOMXlsxImportError &&
      error.code === 'multiple_bom_sheets'
  )
})

test('parseBOMXlsx: rejects unsupported file types and unsafe ZIP paths', async () => {
  await assert.rejects(
    parseBOMXlsx(firstFormatWorkbook(), { fileName: '旧格式.xls' }),
    (error) =>
      error instanceof BOMXlsxImportError &&
      error.code === 'unsupported_file_type'
  )
  await assert.rejects(
    parseBOMXlsx(createZip({ '../xl/workbook.xml': '<workbook/>' }), {
      fileName: '不安全.xlsx',
    }),
    (error) =>
      error instanceof BOMXlsxImportError && error.code === 'invalid_zip_path'
  )
})

test('BOM import accepts the confirmed style-number label and original workbook label', async () => {
  const original = await parseBOMXlsx(firstFormatWorkbook('厂商料号'))
  const current = await parseBOMXlsx(firstFormatWorkbook('款号'))
  assert.deepEqual(current.rows, original.rows)
  assert.deepEqual(current.context, original.context)
})

test('BOM import retains exact source numbers and reviews six-place quantities before saving', async () => {
  const parsed = await parseBOMXlsx(
    createWorkbook([
      {
        name: '材料分析明细表',
        rows: [
          ['物料名称', '单位', '单位用量', '总用量', '损耗率'],
          ['模拟面料', 'Y', '0.00438037654384971', '0.876075308769942', '0'],
          ['模拟辅料', 'PCS', '0.25', '50', '0'],
        ],
      },
    ])
  )
  assert.equal(parsed.rows[0].quantity, '0.00438037654384971')
  assert.equal(parsed.rows[0].totalUsageSnapshot, '0.876075308769942')
  assert.equal(parsed.rows[1].quantity, '0.25')
  const draft = buildBOMImportDraft(parsed, {
    materials: [
      { id: 1, name: '模拟面料' },
      { id: 2, name: '模拟辅料' },
    ],
    units: [
      { id: 1, code: 'YD', name: '码', precision: 6 },
      { id: 2, code: 'EA', name: '个', precision: 0 },
    ],
  })
  const issues = getBOMImportDraftIssues(draft.values)
  assert.equal(draft.values.items[0].quantity, parsed.rows[0].quantity)
  assert.equal(draft.values.items[0].source_snapshot.quantity_value, parsed.rows[0].quantity)
  assert.equal(draft.values.items[0].source_snapshot.total_value, parsed.rows[0].totalUsageSnapshot)
  assert.equal(issues.filter((issue) => issue.field === 'quantity').length, 0)
  assert.ok(
    !issues.some((issue) => issue.field === 'quantity' && issue.itemIndex === 1)
  )
  assert.equal(draft.values.items[1].unit_id, 2)
})

test('business data consistency: BOM percentage headers and excess precision retain their meaning', async () => {
  const result = await parseBOMXlsx(
    createWorkbook([
      {
        name: '材料分析明细表',
        rows: [
          ['物料名称', '单位', '单位用量', '损耗%'],
          ['面料', 'Y', '1', '0.5'],
          ['面料', 'Y', '1', '1'],
          ['面料', 'Y', '1', '0.00001%'],
        ],
      },
    ])
  )
  assert.equal(result.rows[0].lossRate, '0.005')
  assert.equal(result.rows[1].lossRate, '0.01')
  assert.equal(result.rows[2].lossRate, '0.0000001')
  assert.equal(result.rows[2].lossSource, 'explicit')
  assert.equal(result.rows[2].lossIssue, '')
  const ratio = await parseBOMXlsx(
    createWorkbook([
      {
        name: '材料分析明细表',
        rows: [
          ['物料名称', '单位用量', '损耗率'],
          ['面料', '1', '0.005'],
        ],
      },
    ])
  )
  assert.equal(ratio.rows[0].lossRate, '0.005')
  const styled = await parseBOMXlsx(
    createWorkbook(
      [
        {
          name: '材料分析明细表',
          rows: [
            ['物料名称', '单位用量', '损耗%'],
            ['面料', '1', { value: '0.005', style: 1 }],
            ['面料', '1', { value: '0.01', style: 2 }],
            ['面料', '1', { value: '0.5', style: 0 }],
          ],
        },
      ],
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="0.000%"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="10"/><xf numFmtId="164"/></cellXfs></styleSheet>'
    )
  )
  assert.deepEqual(
    styled.rows.map((row) => row.lossRate),
    ['0.005', '0.01', '0.005']
  )
  const scientific = await parseBOMXlsx(createWorkbook([
    {
      name: '材料分析明细表',
      rows: [
        ['物料名称', '单位用量', '损耗%'],
        ['面料', '1', { value: '5E-3', style: 1 }],
        ['面料', '1', { value: '5E-1', style: 0 }],
        ['面料', '1', { value: '1E-4', style: 0 }],
        ['面料', '1', { value: '1E-7', style: 1 }],
      ],
    },
  ], '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="10"/></cellXfs></styleSheet>'))
  assert.deepEqual(scientific.rows.slice(0, 3).map((row) => row.lossRate), ['0.005', '0.005', '0.000001'])
  assert(scientific.rows.slice(0, 3).every((row) => !row.lossIssue))
  assert.equal(scientific.rows[3].lossSource, 'explicit')
  assert.equal(scientific.rows[3].lossIssue, '')
})

test('parsing budgets skip unrelated sheets and media while still bounding selected content', async () => {
  const sheets = [{ name: '材料分析明细表-1', rows: [['物料名称', '组装部位', '单位用量', '单位'], ['示例短毛绒', '身体', '1', '米']] }, { name: '其他工作表', rows: [] }]
  const largeXML = `<worksheet>${' '.repeat(17 * 1024 * 1024)}</worksheet>`
  const file = createWorkbook(sheets, undefined, {
    'xl/worksheets/sheet2.xml': largeXML,
    'xl/media/unused.jpg': 'x'.repeat(17 * 1024 * 1024),
  })
  const parsed = await parseBOMXlsx(file)
  assert.equal(parsed.rows.length, 1, '未读取的工作表和图片不占用材料明细解析预算')
  await assert.rejects(readXlsxWorkbook(file), (error) => error.code === 'xlsx_too_large', '读取大工作表时仍须执行单项解析预算')
  const oversizedDetail = createWorkbook(sheets.slice(0, 1), undefined, { 'xl/worksheets/sheet1.xml': largeXML })
  await assert.rejects(parseBOMXlsx(oversizedDetail), (error) => error.code === 'xlsx_too_large')
})

test('BOM import preserves long remarks and rejects oversized text without truncation', async () => {
  const note = '注'.repeat(BusinessTextPolicy.noteMaxCharacters)
  const workbook = (remark) => createWorkbook([{ name: '材料分析明细表',
rows: [
    ['物料名称', '单位', '组装部位', '单位用量', '备注'],
    ['测试布料', '码', '身体', '1', remark],
  ] }])
  const parsed = await parseBOMXlsx(workbook(note), { fileName: '备注.xlsx' })
  assert.equal(parsed.rows[0].note, note)
  const draft = buildBOMImportDraft(parsed)
  assert.equal(draft.values.items[0].note, note)
  await assert.rejects(parseBOMXlsx(workbook(`${note}溢`)), /备注不能超过 2000/u)
  const sourceNote = '原'.repeat(1000)
  assert.ok(buildBOMImportDraft({ ...parsed, context: { ...parsed.context, sourceNote } }).values.note.endsWith(sourceNote))
  assert.throws(() => buildBOMImportDraft({ ...parsed, context: { ...parsed.context, sourceNote: note } }), /整单备注不能超过 2000/u)
})
