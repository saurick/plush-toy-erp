import assert from 'node:assert/strict'
import test from 'node:test'
import { currentPageRecord, inventoryOperationDisabledReason, matchesInventorySelection, sameRecordVersion } from './businessListSelection.mjs'
import { businessExportDisabledReason } from './businessExportAvailability.mjs'

test('新页只保留命中行，详情与预检还必须匹配正整数版本', () => {
  const selected = { id: 7, version: 2 }
  const next = { id: 7, version: 3 }
  assert.equal(currentPageRecord([next], selected), next)
  assert.equal(currentPageRecord([], selected), null)
  assert.equal(currentPageRecord([{ id: 8 }], selected), null)
  assert.equal(sameRecordVersion(next, selected), false)
  assert.equal(sameRecordVersion(selected, { ...selected }), true)
  assert.equal(sameRecordVersion(selected, { id: 8, version: 2 }), false)
  assert.equal(sameRecordVersion({ id: 7 }, { id: 7 }), false)
  assert.equal(sameRecordVersion(null, selected), false)
})

test('库存作业拒绝跨仓、跨批次、跨规格和旧快照同键行', () => {
  const row = { id: 1, warehouse_id: 4, lot_id: 6, subject_id: 7, product_sku_id: 8, subject_type: 'PRODUCT' }
  const other = { ...row, id: 2, warehouse_id: 5 }
  const rows = [row, other]
  assert.equal(matchesInventorySelection(rows, [row], { warehouse_id: '4' }), true)
  assert.equal(matchesInventorySelection(rows, rows, { warehouse_id: 4 }), false)
  assert.equal(matchesInventorySelection(rows, [{ ...row }], {}), false)
  assert.equal(matchesInventorySelection(rows, [], {}), false)
  for (const key of ['lot_id', 'product_sku_id', 'subject_id', 'subject_type']) {
    assert.equal(matchesInventorySelection(rows, [row], { [key]: 99 }), false)
  }
})

test('导出置灰优先提示当前操作和可恢复的错误', () => {
  assert.match(businessExportDisabledReason({ blocked: true }), /正在读取/u)
  assert.match(businessExportDisabledReason({ blocked: true, failed: true }), /查询失败/u)
  const state = { exporting: true, loading: true, failed: true, invalid: true, empty: true }
  for (const [key, expected] of [
    ['exporting', /正在准备导出/u], ['loading', /正在读取/u], ['failed', /查询失败.*重新查询/u],
    ['invalid', /筛选条件不合法/u], ['empty', /当前没有可导出/u],
  ]) {
    assert.match(businessExportDisabledReason(state), expected)
    state[key] = false
  }
  assert.equal(businessExportDisabledReason(state), '')
})

test('调拨与调整区分零选和多选，盘点上限含 200 行且执行锁优先', () => {
  const reason = inventoryOperationDisabledReason
  assert.match(reason('TRANSFER', 0), /请先选择/u)
  assert.equal(reason('TRANSFER', 1), '')
  assert.match(reason('TRANSFER', 2), /调拨仅支持单条/u)
  assert.match(reason('MANUAL_ADJUSTMENT', 201), /调整仅支持单条/u)
  assert.equal(reason('CYCLE_COUNT', 200), '')
  assert.match(reason('CYCLE_COUNT', 201), /200 行.*缩小筛选范围/u)
  assert.match(reason('CYCLE_COUNT', 201, true), /作业完成/u)
  assert.match(reason('TRANSFER', 1, false, true), /查询/u)
})
