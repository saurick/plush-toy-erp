import assert from 'node:assert/strict'
import test from 'node:test'
import { BusinessTextPolicy } from '../../common/consts/policies.generated.mjs'
import {
  formatMaterialQuantity,
  formatMaterialSourceQuantity,
  materialReviewRows,
  materialSummaryProducts,
  materialSummaryRows,
  materialSummaryTotals,
  materialStockQuantity,
  materialNoteFits,
} from './engineeringMaterialSummary.mjs'

test('summary preserves every source row and deduplicates its material notes', () => {
  const request = {
    items: [
      { material_id: 1, unit_id: 2, material_name: '布料' },
      {
        material_id: 3,
        unit_id: 2,
        material_name: '扣子',
        supplier_item_no: 'ITEM-Q',
      },
    ],
    sources: [
      {
        material_id: 3,
        unit_id: 2,
        sales_order_item_id: 4,
        product_name: '产品甲',
        material_note: '公扣母扣为一套',
      },
      {
        material_id: 3,
        unit_id: 2,
        sales_order_item_id: 4,
        product_name: '产品甲',
        material_note: '公扣母扣为一套',
      },
    ],
  }
  const rows = materialSummaryRows(request)
  assert.deepEqual(
    rows.map((row) => row.index),
    [0, 1]
  )
  assert.equal(rows[0].material_name, '布料')
  assert.deepEqual(rows[0].parts, [])
  assert.deepEqual(rows[1].material_notes, ['公扣母扣为一套'])
  assert.equal(rows[1].parts.length, 2)
  assert.equal(materialSummaryProducts(request.sources).length, 1)
  assert.deepEqual(materialSummaryRows({}), [])
})

test('quantities preserve null versus zero, precision and large exact decimal values', () => {
  assert.equal(formatMaterialQuantity(null), '—')
  assert.equal(formatMaterialQuantity(''), '—')
  assert.equal(formatMaterialQuantity('0'), '0')
  assert.equal(formatMaterialQuantity('23.999'), '23.999')
  assert.equal(
    formatMaterialQuantity('99999999999999.999999', true),
    '99,999,999,999,999.999999'
  )
  assert.equal(formatMaterialQuantity('12.100010', true), '12.10001')
  assert.equal(formatMaterialQuantity('0.0123456789012345', true), '0.0123456789012345')
  assert.equal(formatMaterialQuantity('0.99999999999999', true), '0.99999999999999')
  assert.equal(formatMaterialSourceQuantity('0.0123456789012345', '0.000'), '0.012')
  assert.equal(formatMaterialSourceQuantity('0.99999999999999', '0.00'), '1.00')
})

test('totals preserve all demand and keep different units separate', () => {
  const items = [
    { unit_id: 1, unit_name: '码', required_quantity: '1.000001' },
    { unit_id: 1, unit_name: '码', required_quantity: '2.999999' },
    { unit_id: 2, unit_name: '套', required_quantity: '10' },
  ]
  const totals = materialSummaryTotals(items)
  assert.deepEqual(totals.units, [
    { id: 1, name: '码', quantity: '4' },
    { id: 2, name: '套', quantity: '10' },
  ])
})

test('inventory missing access and incompatible units never become zero stock', () => {
  const item = { material_id: 1, unit_id: 2 }
  assert.equal(materialStockQuantity({ status: 'FORBIDDEN' }, item), null)
  assert.equal(materialStockQuantity({ status: 'UNAVAILABLE' }, item), null)
  assert.equal(
    materialStockQuantity(
      {
        status: 'AVAILABLE',
        items: [{ material_id: 1, unit_id: 3, quantity: '9' }],
      },
      item
    ),
    null
  )
  assert.equal(
    materialStockQuantity({ status: 'AVAILABLE', items: [] }, item),
    '0'
  )
  assert.equal(
    materialStockQuantity(
      { status: 'AVAILABLE', items: [{ ...item, quantity: '9.25' }] },
      item
    ),
    '9.25'
  )
})

test('Chinese and ASCII notes match the source storage boundary', () => {
  assert.equal(materialNoteFits('注'.repeat(BusinessTextPolicy.noteMaxCharacters)), true)
  assert.equal(materialNoteFits('注'.repeat(BusinessTextPolicy.noteMaxCharacters + 1)), false)
  assert.equal(materialNoteFits('a'.repeat(BusinessTextPolicy.noteMaxCharacters)), true)
  assert.equal(materialNoteFits('a'.repeat(BusinessTextPolicy.noteMaxCharacters + 1)), false)
})

test('用料审核按提交时 BOM 净用量核对，跨部位精确合计并隔离不同单位', () => {
  const part = { material_id: 1, unit_id: 2, production_quantity: '800', unit_usage: '0.1' }
  const items = [{ ...part, required_quantity: '104' }, { ...part, unit_id: 3, required_quantity: '2' }]
  const sources = [part, { ...part, unit_usage: '0.02' }, { ...part, unit_id: 3, production_quantity: '20' }]
  const [fabric, other] = materialReviewRows({ items, sources })
  assert.equal(fabric.net, '96')
  assert.deepEqual(fabric.difference, { sign: '+', amount: '8', percent: '+8.3%' })
  assert.equal(other.difference.sign, '')
  const partial = materialReviewRows({ items, sources: [part, { ...part, unit_usage: '' }] })
  assert.ok(partial.every((row) => row.difference === null))
  const negative = materialReviewRows({ items: [{ ...part, required_quantity: '79.999999' }], sources: [part] })
  assert.deepEqual(negative[0].difference, { sign: '−', amount: '0.000001', percent: '<0.1%' })
  const precise = materialReviewRows({ items, sources: [{ ...part, unit_usage: '0.000001', production_quantity: '0.000001' }] })
  assert.equal(precise[0].net, '0.000000000001')
})

test('材料耗量按订单行汇总含损耗用量，缺少一项不能按零计算', async () => {
  const { materialProductUsage } = await import('./engineeringMaterialSummary.mjs')
  const rows = materialProductUsage([
    { sales_order_item_id: 4, total_usage: '1.005' }, { sales_order_item_id: 4, total_usage: '0.01' },
    { sales_order_item_id: 5, total_usage: '1' }, { sales_order_item_id: 5, total_usage: null },
  ])
  assert.deepEqual(rows.map((row) => row.quantity), ['1.015', null])
})

test('材料采购对照仅取有效同单位采购行，分单分币种保留，金额权限独立', async () => {
  const { materialPurchaseLines } = await import('./engineeringMaterialSummary.mjs')
  const source = (id, status, unit = 1) => ({
    order: { id, lifecycle_status: status, currency: id === 1 ? 'CNY' : 'USD', purchase_order_no: `P${id}` },
    lines: [{ id, material_id: 11, unit_id: unit, purchase_order_id: id, line_status: 'open', purchased_quantity: '3.5', unit_price: '10', amount: '35' }],
  })
  const sources = [source(1, 'approved'), source(2, 'closed'), source(3, 'canceled'), source(4, 'approved', 5)]
  assert.deepEqual(materialPurchaseLines(sources, true).get('11:1').map((row) => row.currency), ['CNY', 'USD'])
  assert.deepEqual(materialPurchaseLines(sources, false).get('11:5'), [{ id: 4, orderNo: 'P4', quantity: '3.5' }])
  assert.throws(() => materialPurchaseLines([sources[0], sources[0]], true))
})
