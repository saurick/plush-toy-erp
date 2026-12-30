export function businessExportDisabledReason({ exporting, loading, blocked, failed, invalid, empty } = {}) {
  if (exporting) return '正在准备导出，请稍候'
  if (loading || (blocked && !failed)) return '正在读取列表，请稍候'
  if (failed) return '查询失败，请先重新查询或恢复上次条件'
  if (invalid) return '筛选条件不合法，请先修正'
  return empty ? '当前没有可导出的列表数据' : ''
}
