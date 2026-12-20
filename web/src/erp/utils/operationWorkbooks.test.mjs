import test from 'node:test'
import assert from 'node:assert/strict'
import { applyEffectiveFieldPolicyFlags } from './adminProfileSync.mjs'
import {
  purchaseSheets,
  appendPurchase,
  manufacturingSheets,
  appendManufacturing,
  shipmentLines,
  receiptLines,
  paymentSheets,
  qualitySheets,
} from './operationWorkbooks.mjs'

const order = {
  id: 1,
  purchase_order_no: 'PO-1',
  lifecycle_status: 'approved',
  supplier_snapshot: { name: '示例供应商' },
}
const item = {
  id: 3,
  purchase_order_id: 1,
  line_no: 7,
  material_id: 5,
  unit_id: 6,
  purchased_quantity: '10',
  material_name_snapshot: '布',
  unit_name_snapshot: '米',
  unit_price: '敏感单价',
}
const makeReceipt = (id) => ({
  id,
  receipt_no: `RC-${id}`,
  purchase_order_id: 1,
  items: [
    {
      id: 10 + id,
      receipt_id: id,
      purchase_order_item_id: 3,
      material_id: 5,
      unit_id: 6,
      quantity: '4',
      posted: id === 1,
    },
  ],
  inspections: [
    {
      purchase_receipt_item_id: 10 + id,
      purchase_receipt_id: id,
      inspection_no: `QC-${id}`,
      status: 'PASSED',
      result: 'PASS',
    },
  ],
})
test('分批到货、逐批质检和入库状态分开，单价不随明细泄露', () => {
  const book = purchaseSheets({ receipts: true, quality: true })
  appendPurchase(book, order, [item], [makeReceipt(1), makeReceipt(2)])
  assert.deepEqual(
    book.map((s) => s.rows.length),
    [1, 2, 2]
  )
  assert.deepEqual(
    book[1].rows.map((r) => r[9]),
    ['已入库', '尚未入库']
  )
  assert.deepEqual(book[2].rows[1].slice(0, 5), ['PO-1', 7, 'RC-2', 1, 'QC-2'])
  assert(!JSON.stringify(book).includes('敏感单价'))
  assert.equal(purchaseSheets({ receipts: false, quality: true }).length, 1)
  assert.equal(purchaseSheets({ receipts: true, quality: false }).length, 2)
})
test('采购跨单、跨行、混单位和质检错配均中止', () => {
  for (const edit of [
    (r) => {
      r.purchase_order_id = 8
    },
    (r) => {
      r.items[0].purchase_order_item_id = 8
    },
    (r) => {
      r.items[0].unit_id = 8
    },
    (r) => {
      r.inspections[0].purchase_receipt_item_id = 8
    },
  ]) {
    const receipt = makeReceipt(1)
    edit(receipt)
    assert.throws(
      () =>
        appendPurchase(
          purchaseSheets({ receipts: true, quality: true }),
          order,
          [item],
          [receipt]
        ),
      /刷新/u
    )
  }
})
test('委外按来源和行号列出收发记录，取消行保留可追溯状态', () => {
  const book = manufacturingSheets({ facts: true })
  const context = {
    units: new Map([[6, '米']]),
    factLabel: () => '发料',
    statusLabel: () => '已取消',
  }
  const detail = {
    items: [
      {
        id: 20,
        outsourcing_order_id: 1,
        line_no: 8,
        outsourcing_quantity: '12',
        subject_type: 'MATERIAL',
      },
    ],
    facts: [
      {
        source_type: 'OUTSOURCING_ORDER',
        source_id: 1,
        source_line_id: 20,
        fact_no: 'OUT-1',
        quantity: '1.2',
        unit_id: 6,
        status: 'CANCELLED',
      },
    ],
  }
  const run = () =>
    appendManufacturing(
      book,
      { id: 1, outsourcing_order_no: 'O-1' },
      detail,
      context
    )
  run()
  assert.deepEqual(book[1].rows[0].slice(0, 5), [
    'O-1',
    8,
    'OUT-1',
    '发料',
    '已取消',
  ])
  detail.facts[0].source_line_id = 99
  assert.throws(run, /核对/u)
})
test('生产计划与工序批次分表，不从完成状态生成事实', () => {
  const context = { production: true, wip: true, facts: true }
  const book = manufacturingSheets(context)
  appendManufacturing(
    book,
    { id: 1, order_no: 'MO', status: 'RELEASED' },
    {
      items: [
        {
          id: 8,
          production_order_id: 1,
          line_no: 1,
          planned_quantity: '7',
          unit_name_snapshot: '只',
        },
      ],
      facts: [],
      wip: {
        operations: [
          { id: 10, production_order_item_id: 8, operation_code: 'HANDWORK' },
        ],
        batches: [
          {
            production_order_item_id: 8,
            production_order_operation_id: 10,
            batch_no: 'B',
            quantity: '7',
            status: 'COMPLETED',
          },
        ],
      },
    },
    context
  )
  assert.deepEqual(
    book.map((s) => s.rows.length),
    [1, 0, 1]
  )
  assert.equal(book[2].rows[0][2], 'B')
})
test('出货实数仅取已出货记录；未授权销售关联不输出销售字段', () => {
  const ctx = {
    products: new Map(),
    units: new Map(),
    shipmentStatus: (s) => s,
  }
  const rows = ['DRAFT', 'SHIPPED', 'CANCELLED'].map((status) => ({
    id: 7,
    shipment_no: 'S',
    status,
    customer_snapshot: '客户',
    items: [{ shipment_id: 7, sales_order_item_id: 1, quantity: '30' }],
  }))
  const [sheet] = shipmentLines(rows, ctx)
  assert(!sheet.headers.includes('销售单号'))
  assert.deepEqual(
    sheet.rows.map((r) => r[sheet.headers.indexOf('实出数量')]),
    [null, 30, null]
  )
  assert.throws(
    () => shipmentLines(rows, { ...ctx, sources: new Map() }),
    /核对/u
  )
  const [receipts] = receiptLines([makeReceipt(2)], {
    materials: new Map(),
    units: new Map(),
    warehouses: new Map(),
  })
  assert.equal(receipts.rows[0].at(-1), '尚未入库')
})
test('质检判定沿用列表读取范围，未启用的字段策略不能造成两种导出口径分歧', () => {
  const columns = applyEffectiveFieldPolicyFlags({
    moduleKey: 'quality-inspections',
    adminProfile: {
      effective_session: {
        field_policies: {
          'quality_inspections.default': { result: { visible: false } },
        },
      },
    },
    columns: [{ dataIndex: 'result' }],
  })
  assert.equal(columns[0].hiddenByEffectiveFieldPolicy, undefined)
  const [sheet] = qualitySheets([{ inspection_no: 'Q1', result: 'PASS' }])
  assert.equal(sheet.rows[0][sheet.headers.indexOf('判定')], '合格')
})

test('质检项目留空不造事实，付款与多条核销分表并保留冲销、零值', () => {
  const quality = qualitySheets([
    { inspection_no: 'Q1', check_items: [] },
    { inspection_no: 'Q2', check_items: [{ name: '尺寸', result: 'FAIL' }] },
  ])
  assert.deepEqual(
    quality.map((s) => s.rows.length),
    [2, 1]
  )
  assert.equal(quality[1].rows[0][3], '异常')
  const sheets = paymentSheets(
    [
      {
        payment_no: 'P',
        amount: '20',
        available_amount: '0',
        allocations: [
          { status: 'POSTED', amount: '20' },
          { status: 'REVERSED', amount: '20' },
        ],
      },
    ],
    {
      paymentStatusLabel: () => '已入账',
      financeFactTypeLabel: () => '应收',
      directionLabel: () => '收款',
    }
  )
  assert.deepEqual(
    sheets.map((s) => s.rows.length),
    [1, 2]
  )
  assert.equal(sheets[1].rows[1].at(-1), '已冲销')
  assert.equal(sheets[0].rows[0][sheets[0].headers.indexOf('可用余额')], 0)
})
