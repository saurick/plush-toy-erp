/* eslint-disable no-bitwise -- the browser fixture needs valid ZIP CRC32 fields. */
import { Buffer } from 'node:buffer'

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

function createStoredZip(entries) {
  const localParts = []
  const centralParts = []
  let localOffset = 0

  for (const [name, content] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name)
    const contentBuffer = Buffer.from(content)
    const checksum = crc32(contentBuffer)
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0x0800, 6)
    localHeader.writeUInt16LE(0, 8)
    localHeader.writeUInt32LE(checksum, 14)
    localHeader.writeUInt32LE(contentBuffer.length, 18)
    localHeader.writeUInt32LE(contentBuffer.length, 22)
    localHeader.writeUInt16LE(nameBuffer.length, 26)
    localParts.push(localHeader, nameBuffer, contentBuffer)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(0, 10)
    centralHeader.writeUInt32LE(checksum, 16)
    centralHeader.writeUInt32LE(contentBuffer.length, 20)
    centralHeader.writeUInt32LE(contentBuffer.length, 24)
    centralHeader.writeUInt16LE(nameBuffer.length, 28)
    centralHeader.writeUInt32LE(localOffset, 42)
    centralParts.push(centralHeader, nameBuffer)
    localOffset += localHeader.length + nameBuffer.length + contentBuffer.length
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

function createSheetXml(rows, merges) {
  const rowXml = rows
    .map((values, rowIndex) => {
      const cells = values
        .map((value, columnIndex) => {
          if (value === null || value === undefined || value === '') return ''
          const reference = `${columnLetters(columnIndex + 1)}${rowIndex + 1}`
          if (typeof value === 'object') {
            return `<c r="${reference}"${value.style ? ` s="${value.style}"` : ''}>${value.formula ? `<f>${escapeXml(value.formula)}</f>` : ''}<v>${escapeXml(value.value)}</v></c>`
          }
          return `<c r="${reference}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`
        })
        .join('')
      return `<row r="${rowIndex + 1}">${cells}</row>`
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rowXml}</sheetData><mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells></worksheet>`
}

export function createBOMImportWorkbookFixture({
  grouped = false,
  mergedNotes = false,
  unmatchedProduct = false,
  highPrecision = false,
  additionalParts = 0,
  unmatchedGroups = 0,
  additionalColumns = 0,
} = {}) {
  const merges = ['H5:I5']
  const rows = [
    ['样式测试公司', null, null, null, null, '毛向:单方向'],
    ['物 料 分 析 明 细 表'],
    [
      '产品编号：',
      unmatchedProduct ? 'PROD-UNMATCHED' : 'PROD-STYLE-L1',
      '订单编号:',
      'ORDER-IMPORT-L1',
      null,
      '数量:PCS',
      '100',
      '含备品0',
    ],
    [
      '产品名称:',
      unmatchedProduct ? '未关联样式产品' : '样式产品',
      null,
      null,
      null,
      '日 期:',
      '46041',
      '设计师：样式设计员',
    ],
    [
      '物料名称',
      '厂商料号',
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
      '样式材料',
      '示例织造AB-001#-02#米白',
      '短毛绒 300g',
      '个',
      '前片*1',
      '0.5',
      '55',
      '贴衬',
      '激光',
      '已匹配行',
    ],
    [
      '尚未建档材料',
      'SUP-MISSING',
      '测试规格',
      '个',
      '后片*1',
      '1',
      '100',
      null,
      null,
      '待补全行',
    ],
    ['审核：', null, null, null, '制表：样式制表员'],
  ]
  if (grouped) {
    rows.splice(
      rows.length - 1,
      0,
      [
        null,
        null,
        null,
        null,
        '袖片*2',
        '0.123456789',
        '13.58024679',
        '贴衬',
        '激光',
      ],
      [
        null,
        null,
        '999',
        null,
        null,
        { formula: 'SUM(F7:F8)', value: '1.123456789' },
        { formula: 'SUM(G7:G8)', value: '113.58024679' },
      ],
      ['尚未建档材料', 'SUP-OTHER', '另一规格', '个', '尾片*1', '1', '100']
    )
  }
  if (mergedNotes) {
    merges.push('H6:J6', 'I7:J7')
    rows[5].splice(
      7,
      3,
      '衣片、披肩与腰带按尺寸配套，每端保留缝合位置。'.repeat(3),
      null,
      null
    )
    rows[6].splice(7, 3, '布底贴12g衬', '长度61mm，每端留一个孔', null)
  }
  if (highPrecision) {
    const [materialName, supplierItemNo] = rows[5]
    rows[5][5] = { value: '0.0123456789012345', style: 1 }
    rows[5][6] = { value: '1.358024679135795', style: 2, formula: 'F6*G$3*1.1' }
    rows[6][0] = materialName
    rows[6][1] = supplierItemNo
    rows[6][5] = { value: '0.02', style: 1 }
    rows[6][6] = { value: '2.2', style: 2, formula: 'F7*G$3*1.1' }
  }
  for (let index = 0; index < additionalParts; index += 1) {
    rows.splice(rows.length - 1, 0, [
      '样式材料', '示例织造AB-001#-02#米白', '短毛绒 300g', '个',
      `预览部位${index + 3}`, '0.5', '55', '贴衬', '激光', '分页核对',
    ])
  }
  if (unmatchedGroups) {
    rows.slice(5, -1).forEach((row, index) => {
      const group = Math.floor(index * unmatchedGroups / (rows.length - 6)) + 1
      row.splice(0, 3, `待匹配材料${group}`, `TEST-${group}`, '测试规格')
    })
  }
  for (let index = 0; index < additionalColumns; index += 1) {
    rows[4].push(`原表补充列${index + 1}`)
    for (const row of rows.slice(5, -1)) {
      row[10 + index] = `补充内容${index + 1}`
    }
  }
  return createStoredZip({
    'xl/workbook.xml':
      '<?xml version="1.0"?><workbook xmlns:r="relationships"><sheets><sheet name="材料分析明细表" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': createSheetXml(rows, merges),
    ...(highPrecision ? { 'xl/styles.xml': '<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="0.000"/><numFmt numFmtId="165" formatCode="0.00"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>' } : {}),
  })
}
