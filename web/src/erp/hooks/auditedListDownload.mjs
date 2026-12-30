// Summary request keys include serialized search filters. Keep them local.
function exportKey(requestKey) {
  for (const key of ['sales-summary', 'outsourcing-summary']) {
    if (requestKey.startsWith(`${key}:{`) && requestKey.endsWith('}')) return key
  }
  return requestKey
}

export async function auditedListDownload({
  requestKey, scope, filename, rowCount, columnCount, signal, current, record, download,
}) {
  if (!current()) return false
  const recorded = await record({
    export_key: exportKey(requestKey),
    ...(scope ? { scope } : {}),
    filename,
    row_count: rowCount,
    column_count: columnCount,
  }, { signal })
  if (recorded !== true) throw new Error('导出登记未完成，未生成文件，请重试')
  if (!current()) return false
  return download()
}
