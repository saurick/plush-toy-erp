import { createElement } from 'react'
import assert from 'node:assert/strict'
import test from 'node:test'
import { businessFormHarness } from '../../../../scripts/test/businessFormHarness.mjs'
import { resolveBusinessDetailCopyText } from '../../utils/businessTableCopy.mjs'
import {
  applyModuleColumnOrder,
  applyModuleColumnVisibility,
  resolveModuleHiddenColumns,
} from '../../utils/moduleTableColumns.mjs'

test('状态、判定和记录效力各自显示、排序和导出，保留个人选择', async (t) => {
  const ui = await businessFormHarness(t)
  const { buildQualityInspectionDataColumns, buildQualityInspectionExportColumns } = await import('./qualityInspectionColumns.jsx')
  const columns = buildQualityInspectionDataColumns({})
  const keys = ['status', 'result', 'superseded_at']
  const saved = ['subject_type', 'status', 'inspection_no']
  for (const order of [[], saved, ['inspection_no', 'status', 'result', 'inspection_type']]) {
    const ordered = applyModuleColumnOrder(columns, order)
    const visible = applyModuleColumnVisibility(ordered, resolveModuleHiddenColumns(order, [], columns))
    assert.deepEqual(visible.filter(({ dataIndex }) => keys.includes(dataIndex)).map(({ dataIndex }) => dataIndex), keys)
  }
  assert.deepEqual(resolveModuleHiddenColumns(saved, ['status'], columns).filter((key) => keys.includes(key)), ['status'])
  const exported = buildQualityInspectionExportColumns({})
  for (const group of [columns, exported]) {
    const rate = group.find((c) => c.dataIndex === 'defect_rate_percent')
    assert.equal(rate.title, '估算不良比例')
    assert.equal(rate.exportTitle, rate.title)
    assert.equal(rate.sortable, false)
    assert.equal(rate.sorter, undefined)
  }
  for (const [record, expected] of [
    [{ status: 'DRAFT' }, ['草稿', '', '当前记录']],
    [{ status: 'SUBMITTED' }, ['已提交', '', '当前记录']],
    [{ status: 'PASSED', result: 'PASS' }, ['合格', '合格', '当前记录']],
    [{ status: 'PASSED', result: 'CONCESSION' }, ['合格', '让步接收', '当前记录']],
    [{ status: 'CANCELLED' }, ['已取消', '', '当前记录']],
    [{ status: 'PASSED', result: 'PASS', superseded_at: 123 }, ['合格', '合格', '已替代']],
    [{ status: 'REJECTED', result: 'REJECT', superseded_at: 123 }, ['不合格', '不合格', '已替代']],
  ]) {
    for (const [index, key] of keys.entries()) {
      const column = columns.find(({ dataIndex }) => dataIndex === key)
      await ui.render(createElement('div', null, column.render(record[key], record)))
      assert.equal(document.body.textContent.trim(), expected[index] || '-')
      assert.equal(column.sortValue(record), expected[index])
      assert.equal(column.exportValue(record), expected[index])
      assert.equal(exported.find(({ dataIndex }) => dataIndex === key).exportValue(record), expected[index])
    }
  }
  const pass = { status: 'PASSED', result: 'PASS' }
  const concession = { ...pass, result: 'CONCESSION' }
  assert.equal(columns.find((c) => c.dataIndex === 'status').sorter(pass, concession), 0)
  assert.notEqual(columns.find((c) => c.dataIndex === 'result').sorter(pass, concession), 0)
})

test('检验对象按分类定名，展示、排序、导出按实际对象，仓库与原批次状态独立', async (t) => {
  const ui = await businessFormHarness(t)
  const { buildQualityInspectionDataColumns, buildQualityInspectionExportColumns } = await import('./qualityInspectionColumns.jsx')
  const subject = (columns) => columns.find((c) => c.dataIndex === 'subject_type')
  for (const [activeGroup, title] of Object.entries({
    ALL: '检验对象',
OUTSOURCING_RETURN: '检验对象',
INCOMING: '来料材料',
    PROCESS: '在制品（WIP）',
FINAL: '产品',
FINISHED_GOODS: '产品',
  })) {
    const options = { activeGroup }
    const columns = buildQualityInspectionDataColumns(options)
    assert.equal(subject(columns).title, title)
    assert.equal(subject(columns).exportTitle, title)
    assert.equal(subject(buildQualityInspectionExportColumns(options)).exportTitle, title)
    assert.ok(resolveModuleHiddenColumns(['subject_type'], ['subject_type'], columns).includes('subject_type'))
  }
  const columns = buildQualityInspectionDataColumns({
    materialOptions: [{ value: 8, label: 'M2 白棉' }, { value: 1, label: 'M10 黑棉' }],
    warehouseOptions: [{ value: 3, label: '原料仓' }],
  })
  const column = subject(columns)
  const row = { subject_type: 'MATERIAL', material_id: 8, warehouse_id: 3, original_lot_status: 'HOLD' }
  await ui.render(createElement('div', null, column.render(null, row)))
  assert.equal(document.body.textContent.trim(), 'M2 白棉')
  assert.equal(column.exportValue(row), 'M2 白棉')
  assert.ok(column.sorter(row, { ...row, material_id: 1 }) < 0)
  assert.equal(columns.find((c) => c.dataIndex === 'warehouse_id').exportValue(row), '原料仓')
  assert.equal(columns.find((c) => c.dataIndex === 'original_lot_status').exportValue(row), '冻结')
  const wip = { inspection_type: 'PRODUCTION_STAGE', product_code: 'P1', product_name: '小熊', batch_quantity: 0 }
  assert.equal(column.sortValue(wip), 'P1 小熊')
  await ui.render(createElement('div', null, column.render(null, wip)))
  assert.match(document.body.textContent, /P1 小熊.*批次数量：0/u)
})

test('quality export identifies the recorded inspector and superseded lineage without pretending all types are listed', async (t) => {
  await businessFormHarness(t)
  const { buildQualityInspectionExportColumns, QUALITY_INSPECTION_TYPE_FILTER_OPTIONS, QUALITY_PRODUCTION_GATE_LABELS, productionQualityGateLabel } = await import('./qualityInspectionColumns.jsx')
  assert.equal(Object.hasOwn(QUALITY_PRODUCTION_GATE_LABELS, 'NEEDLE'), false)
  assert.equal(productionQualityGateLabel('NEEDLE'), '针检（历史）')
  const columns = buildQualityInspectionExportColumns({})
  const actor = columns.find(({ dataIndex }) => dataIndex === 'inspector_id')
  assert.equal(actor.exportValue({ inspector_id: 7, inspector_name: '质检员陈' }), '质检员陈')
  assert.equal(actor.exportValue({}), '')
  assert.equal(actor.exportValue({ inspector_id: 7 }), '姓名待核对')
  assert.equal(columns.find(({ dataIndex }) => dataIndex === 'superseded_at').exportValue({ superseded_at: 123 }), '已替代')
  assert.ok(columns.some(({ dataIndex }) => dataIndex === 'correction_of_inspection_no'))
  assert.ok(columns.some(({ dataIndex }) => dataIndex === 'corrected_inspection_no'))
  assert.deepEqual(QUALITY_INSPECTION_TYPE_FILTER_OPTIONS.map(({ value }) => value), ['INCOMING', 'OUTSOURCING_RETURN', 'FINISHED_GOODS', 'PRODUCTION_STAGE'])
})

test('shipment inspections and finished production gates keep distinct labels across filter, list, decision and export', async (t) => {
  const ui = await businessFormHarness(t)
  const {
    buildQualityInspectionDataColumns,
    buildQualityInspectionExportColumns,
  } = await import('./qualityInspectionColumns.jsx')
  const { inspectionGroups, inspectionGroupForRecord } = await import('./qualityInspectionGroups.mjs')
  const { buildQualityInspectionDecisionSourceSummary } = await import('./qualityInspectionPageModel.mjs')
  const byType = ({ dataIndex }) => dataIndex === 'inspection_type'
  const source = buildQualityInspectionDataColumns({}).find(byType)
  const exported = buildQualityInspectionExportColumns({}).find(byType)
  for (const [inspection, expected, excluded] of [
    [{ source_type: 'OUTSOURCING_FACT', inspection_type: 'OUTSOURCING_RETURN', source_no: 'OS-01' }, '委外回货检验（OSP）', 'OQC'],
    [{ source_type: 'SHIPMENT', inspection_type: 'FINISHED_GOODS', source_no: 'SH-01' }, '客户出货验货', 'FQC'],
    [{ source_type: 'PRODUCTION_WIP', inspection_type: 'PRODUCTION_STAGE', gate_code: 'FINISHED_GOODS' }, '成品检验（FQC）', 'OQC'],
  ]) {
    const group = inspectionGroupForRecord(inspection)
    assert.equal(inspectionGroups.find(({ value }) => value === group)?.label, expected)
    await ui.render(createElement('div', null, source.render(inspection.inspection_type, inspection)))
    for (const text of [
      document.body.textContent,
      buildQualityInspectionDecisionSourceSummary({ inspection }).primary,
      source.exportValue(inspection),
      exported.exportValue(inspection),
    ]) {
      assert.ok(text.includes(expected), text)
      assert.ok(!text.includes(excluded), text)
    }
  }
})

test('quality copy uses the recorded source and batch without copying association placeholders', async (t) => {
  await businessFormHarness(t)
  const { buildQualityInspectionDataColumns } = await import('./qualityInspectionColumns.jsx')
  const columns = buildQualityInspectionDataColumns({
    allPurchaseReceiptItemOptions: [{ value: 5, label: '入库单 RET-001 第 2 行' }],
  })
  const source = columns.find(({ dataIndex }) => dataIndex === 'inspection_type')
  const batch = columns.find(({ dataIndex }) => dataIndex === 'inventory_lot_id')
  const incoming = { source_type: 'PURCHASE_RECEIPT', source_no: 'RET-001', purchase_receipt_item_id: 5 }
  assert.equal(resolveBusinessDetailCopyText(source, incoming), 'RET-001\n入库单 RET-001 第 2 行')
  assert.equal(resolveBusinessDetailCopyText(source, { source_type: 'SHIPMENT' }), '')
  assert.equal(resolveBusinessDetailCopyText(batch, { inventory_lot_id: 9 }), '')
  assert.equal(resolveBusinessDetailCopyText(batch, { source_type: 'PRODUCTION_WIP', wip_batch_no: 'WIP-001' }), 'WIP-001')
})
