import test from 'node:test'
import assert from 'node:assert/strict'
import { businessWorkbookBlob } from './businessWorkbook.mjs'
import { readTemplateRows } from './xlsxWorkbook.mjs'
import {
  supplierHeaders,
  supplierDraft,
  productionDraft,
  paymentDraft,
  countTemplate,
  countDraft,
} from './draftWorkbooks.mjs'

const part = { id: 1, code: 'SUP', name: '样例加工厂', is_active: true }
const refs = {
  suppliers: [part],
  materials: [
    { id: 2, code: '001', name: '布料', default_unit_id: 9, is_active: true },
  ],
  products: [
    { id: 3, code: 'P', name: '玩具', default_unit_id: 9, is_active: true },
  ],
  skus: [
    {
      id: 4,
      sku_code: 'K',
      product_id: 3,
      default_unit_id: 9,
      is_active: true,
    },
  ],
  processes: [
    {
      id: 5,
      code: 'S',
      name: '车缝',
      outsourcing_enabled: true,
      is_active: true,
    },
  ],
  units: [{ id: 9, name: '件', precision: 0, is_active: true }],
}
const raw = (...values) => ({
  rowNumber: 2,
  values,
  cellTypes: values.map((x) => (typeof x === 'number' ? 'n' : 's')),
  percentStyles: [],
})
const { signal } = new AbortController()

test('采购模板往返，多行保留前导零、空单价、材料快照，禁止串单及错误数量', async () => {
  const headers = supplierHeaders(false, true)
  const values = ['PO-1', 'SUP', 'CNY', '001', '12', '', '备注']
  const file = await businessWorkbookBlob([
    { name: '采购订单', headers, rows: [values, values] },
  ])
  const rows = await readTemplateRows(await file.arrayBuffer(), headers)
  const draft = supplierDraft(rows, refs, { prices: true })
  assert.equal(draft.values.items.length, 2)
  assert.equal(draft.values.items[1].line_no, 2)
  assert.equal(draft.values.items[0].material_code_snapshot, '001')
  assert.equal(draft.values.items[0].unit_price, '')
  for (const [idx, value] of [
    [0, 'PO-2'],
    [1, 'OTH'],
    [2, 'XYZ'],
    [3, 'BAD'],
    [3, 1],
    [4, '0'],
    [4, '1.01'],
    [5, '-1'],
  ]) {
    const other = [...values]
    other[idx] = value
    assert.throws(
      () =>
        supplierDraft([raw(...values), raw(...other)], refs, { prices: true }),
      /第 2 行/u
    )
  }
  assert(!supplierHeaders(false, false).includes('单价'))
  await assert.rejects(
    readTemplateRows(await file.arrayBuffer(), supplierHeaders(false, false)),
    /模板/u
  )
})

test('委外加工仅关联可用对象，校验规格归属、工序和单位', () => {
  const row = raw('O-1', 'SUP', 'CNY', '产品', 'P', 'K', 'S', '车缝', '15', '')
  const parse = (data) => supplierDraft([row], data, { outsourcing: true })
  const line = parse(refs).values.items[0]
  assert.equal(line.product_id, 3)
  assert.equal(line.product_sku_id, 4)
  assert.equal(line.process_id, 5)
  assert.equal(line.unit_name_snapshot, '件')
  assert.throws(
    () => parse({ ...refs, skus: [{ ...refs.skus[0], product_id: 10 }] }),
    /不属于/u
  )
  assert.throws(
    () =>
      parse({
        ...refs,
        processes: [{ ...refs.processes[0], outsourcing_enabled: false }],
      }),
    /未启用/u
  )
  assert.throws(() => parse({ ...refs, units: [] }), /单位/u)
  assert.throws(() => parse({ ...refs, suppliers: [part, part] }), /不唯一/u)
})

test('生产仅精确匹配可排产销售行，拒绝重复、无余量和超计划', async () => {
  const option = {
    value: 8,
    sales_order_no: 'SO',
    sales_line_no: 2,
    selectable: true,
    remaining_plannable_quantity: '12',
    product_value: 1,
    unit_value: 2,
    unit_precision: 0,
  }
  const row = raw('MO', 'SO', '2', '12', '')
  const load = async () => ({ total: 1, options: [option] })
  const draft = await productionDraft([row], load, signal)
  assert.equal(draft.values.items[0].sales_order_item_id, 8)
  assert.equal(draft.values.items[0].bom_header_id, null)
  await assert.rejects(productionDraft([row, row], load, signal), /重复/u)
  await assert.rejects(
    productionDraft([raw('MO', 'SO', '2', '13')], load, signal),
    /余量/u
  )
  await assert.rejects(
    productionDraft([raw('MO', 'SO', '1', '1')], load, signal),
    /唯一/u
  )
  option.selectable = false
  await assert.rejects(productionDraft([row], load, signal), /唯一/u)
})

test('收付款按方向匹配往来方，单笔带入，不导入退款、核销或过账', () => {
  const row = raw('PAY', '付款', 'SUP', '45.60', 'CNY', '备注')
  const draft = paymentDraft([row], [], [part])
  assert.equal(draft.values.amount, '45.60')
  assert.equal(draft.values.direction, 'DISBURSEMENT')
  assert(!('status' in draft.values))
  assert.throws(() => paymentDraft([row], [part], []), /供应商/u)
  assert.throws(() => paymentDraft([row, row], [], [part]), /一笔/u)
  assert.throws(
    () => paymentDraft([raw('PAY', '退款', 'SUP', '2', 'CNY')], [], [part]),
    /方向/u
  )
})

test('实盘模板按库存身份回填，允许零和换序，拒绝串批、改动账面数、重复和缺行', () => {
  const records = [1, 2].map((lot_id) => ({
    id: lot_id,
    subject_id: 6,
    unit_id: 9,
    lot_id,
    quantity: '10',
  }))
  const template = countTemplate(records, () => '相同显示名')
  const inputs = template.map(([code, label], i) => raw(code, label, String(i)))
  const apply = (rows) =>
    countDraft(rows, records, template, [{ value: 9, precision: 0 }])
  assert.deepEqual(apply([...inputs].reverse()).values, ['0', '1'])
  assert.throws(() => apply([inputs[0], inputs[0]]), /重复/u)
  assert.throws(() => apply([inputs[0]]), /行数/u)
  const other = countTemplate(
    [{ ...records[0], quantity: '11' }],
    () => '相同显示名'
  )
  assert.throws(
    () => apply([raw(other[0][0], '相同显示名', '1'), inputs[1]]),
    /盘点范围变化/u
  )
})
