import { downloadBlob } from '../../common/utils/downloadBlob.mjs'

// 标识符按文本写入。Excel 只能可靠表示 15 位有效数字，超出时保留原始十进制文本。
export function excelQuantity(value) {
  if (value == null || value === '') return null
  const text = String(value)
  return /^-?\d+(?:\.\d+)?$/u.test(text) &&
    text.replace(/[^0-9]/gu, '').length <= 15
    ? Number(text)
    : text
}

export async function businessWorkbookBlob(sheets) {
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  return writeExcelFile(
    sheets.map(({ name, headers, rows }) => ({
      sheet: name,
      stickyRowsCount: 1,
      columns: headers.map((title) => ({
        width: Math.max(18, title.length * 2 + 4),
      })),
      data: [
        headers.map((value) => ({
          value,
          fontWeight: 'bold',
          backgroundColor: '#E6F2EF',
        })),
        ...rows.map((row) =>
          row.map((value) => {
            if (value == null || value === '') return null
            return typeof value === 'number'
              ? value
              : { type: String, value: String(value) }
          })
        ),
      ],
    }))
  ).toBlob()
}

export async function downloadBusinessWorkbook(filename, sheets) {
  const blob = await businessWorkbookBlob(sheets)
  downloadBlob(blob, `${filename}.xlsx`)
}
