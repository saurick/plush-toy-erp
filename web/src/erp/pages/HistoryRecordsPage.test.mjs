import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

const source = fs.readFileSync(
  new URL('./HistoryRecordsPage.jsx', import.meta.url),
  'utf8'
)

test('业务历史查询按菜单与读取权限选择真实来源并固定只读 history 合同', () => {
  assert.match(source, /getHistoryCenterSources/u)
  assert.match(source, /visibleMenuPaths/u)
  assert.match(source, /hasActionPermission/u)
  assert.match(source, /buildHistoryListParams/u)
})

test('业务历史查询在当前页查看详情与状态，不提供跨对象写动作', () => {
  assert.match(source, /<RecordDetailLayout/u)
  assert.match(source, /useDocumentStatusHistory/u)
  assert.doesNotMatch(source, /history-view-detail|查看详情/u)
  assert.match(source, /history-view-status/u)
  assert.match(source, /open=\{!preview\.wide && Boolean\(detailRecord\)\}/u)
  assert.doesNotMatch(source, /前往所属模块|useNavigate|navigate\(/u)
  assert.doesNotMatch(source, /archive[A-Z]|restore[A-Z]|delete[A-Z]/u)
  assert.doesNotMatch(source, /一键归档|一键恢复|移入回收站/u)
})

test('业务历史查询保留来源与查询地址，失败关闭旧记录并提供重试与完整导出', () => {
  assert.match(source, /searchParams.get\('source'\)/u)
  assert.match(source, /searchParams.get\('keyword'\)/u)
  assert.match(source, /searchParams.get\('page'\)/u)
  assert.match(source, /setRecords\(\[\]\)/u)
  assert.match(source, /setDetailView\(null\)/u)
  assert.match(source, /message="历史记录加载失败"/u)
  assert.match(source, /onClick=\{loadRecords\}/u)
  assert.match(source, /listAllPaginatedRecords/u)
  assert.match(source, /onRow=\{onRecordRow\}/u)
  assert.match(source, /useBusinessColumnOrder/u)
  assert.match(source, /activeSource\.key === 'sales_orders'[\s\S]*?await exportSalesOrders\(listParams, \{ signal \}\)[\s\S]*?normalizeHistoryRecords\(activeSource, rows, \{ emptyText: '' \}\)/u)
})
