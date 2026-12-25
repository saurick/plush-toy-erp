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

test('quality list presents one decision while retaining separate status and result exports', async (t) => {
  const ui = await businessFormHarness(t)
  const { buildQualityInspectionDataColumns, buildQualityInspectionExportColumns } = await import('./qualityInspectionColumns.jsx')
  const columns = buildQualityInspectionDataColumns({})
  for (const order of [[], ['inspection_no', 'status', 'result', 'inspection_type']]) {
    const ordered = applyModuleColumnOrder(columns, order)
    const hidden = resolveModuleHiddenColumns(order, [], columns)
    const visible = applyModuleColumnVisibility(ordered, hidden)
    assert.equal(ordered.some(({ dataIndex }) => dataIndex === 'result'), false)
    assert.deepEqual(visible.filter(({ dataIndex }) => ['status', 'result'].includes(dataIndex)).map(({ dataIndex }) => dataIndex), ['status'])
  }
  const status = columns.find(({ dataIndex }) => dataIndex === 'status')
  for (const [record, expected] of [
    [{ status: 'DRAFT', result: 'PASS' }, '草稿'],
    [{ status: 'SUBMITTED' }, '已提交'],
    [{ status: 'PASSED', result: 'PASS' }, '合格'],
    [{ status: 'PASSED', result: 'CONCESSION' }, '让步接收'],
    [{ status: 'REJECTED', result: 'REJECT' }, '不合格'],
    [{ status: 'CANCELLED' }, '已取消'],
    [{ status: 'PASSED' }, '判定待核对'],
    [{ status: 'PASSED', result: 'PASS', superseded_at: 123 }, '已替代 · 合格'],
    [{ status: 'REJECTED', result: 'REJECT', superseded_at: 123 }, '已替代 · 不合格'],
  ]) {
    await ui.render(createElement('div', null, status.render(record.status, record)))
    assert.equal(document.body.textContent.trim(), expected)
    assert.equal(status.exportValue(record), expected)
  }
  const record = { status: 'PASSED', result: 'CONCESSION' }
  const exports = buildQualityInspectionExportColumns({})
  assert.equal(exports.find(({ dataIndex }) => dataIndex === 'status').exportValue(record), '合格')
  assert.equal(exports.find(({ dataIndex }) => dataIndex === 'result').exportValue(record), '让步接收')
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
