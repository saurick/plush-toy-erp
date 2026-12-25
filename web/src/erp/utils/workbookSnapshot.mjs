import { WorkbookExportPolicy } from '../../common/consts/policies.generated.mjs'

export function invalidWorkbook(message = '明细与来源记录不一致，请刷新后重新导出') {
  const error = new Error(message)
  error.isInvalidResponse = true
  throw error
}

export function workbookIndex(rows, message) {
  if (!Array.isArray(rows) || rows.length > WorkbookExportPolicy.maxRows) {
    invalidWorkbook(message)
  }
  const index = new Map()
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.id) || row.id <= 0 || index.has(row.id)) {
      invalidWorkbook(message)
    }
    index.set(row.id, row)
  }
  return index
}

// 版本顺序来自服务端筛选结果。先检查完整快照，再关联明细，避免部分数据进入预览。
export function workbookHeaders(data, field, message) {
  const rows = data?.[field]
  workbookIndex(rows, message)
  if (data.total !== rows.length ||
      new TextEncoder().encode(JSON.stringify(data)).byteLength > WorkbookExportPolicy.maxBytes) {
    invalidWorkbook(message)
  }
  return rows
}

export function groupWorkbookItems(headers, lines, parentKey) {
  const groups = new Map(headers.map(({ id }) => [id, []]))
  for (const line of workbookIndex(lines).values()) {
    const items = groups.get(line[parentKey])
    if (!items) invalidWorkbook()
    items.push(line)
  }
  for (const header of headers) {
    if (header.item_count !== groups.get(header.id).length) invalidWorkbook()
  }
  return groups
}
