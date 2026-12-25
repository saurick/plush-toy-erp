import assert from 'node:assert/strict'
import test from 'node:test'
import { businessWorkbookBlob, excelQuantity } from './businessWorkbook.mjs'
import { readXlsxWorkbook } from './xlsxWorkbook.mjs'
import { validateSalesOrderExport } from './salesOrderExport.mjs'
import {
  bomDetailSheet,
  bomUsageWorkbook,
  collectDetails,
  salesDetailSheets,
} from './detailWorkbook.mjs'

const options = {
  delivery: true,
  units: new Map([[5, '件']]),
  showDate: true,
  showSource: true,
}
function example() {
  return {
    order: {
      id: 1,
      order_no: '001',
      lifecycle_status: 'active',
      customer_order_no: 'PO',
      customer_snapshot: { name: '=测试' },
    },
    items: [
      {
        id: 3,
        sales_order_id: 1,
        line_no: 1,
        unit_id: 5,
        ordered_quantity: '100',
        shipped_quantity: '60',
        unshipped_quantity: '40',
        current_delivery_date: '2026-12-31',
        amount: '秘密',
      },
    ],
    shipments: ['40', '20'].map((quantity, i) => ({
      id: i + 1,
      sales_order_id: 1,
      shipment_no: `SH${i}`,
      shipped_at: 1791648000,
      status: 'SHIPPED',
      items: [
        {
          id: 10 + i,
          shipment_id: i + 1,
          sales_order_item_id: 3,
          unit_id: 5,
          quantity,
        },
      ],
    })),
  }
}

test('销售对账整单行仅一次，分批出货逐笔关联，工作簿保留文本与数值精度', async () => {
  const sheets = salesDetailSheets([example()], options)
  const blob = await businessWorkbookBlob(sheets)
  const [orders, shipments] = (await readXlsxWorkbook(await blob.arrayBuffer()))
    .sheets
  assert.equal(orders.rows.length, 2)
  assert.deepEqual(orders.rows[1].values.slice(-3), ['100', '60', '40'])
  assert.equal(orders.rows[1].values[0], '001')
  assert.equal(orders.rows[1].values[3], '=测试')
  assert.equal(orders.rows[1].formulas.length, 0)
  assert.equal(orders.rows[1].cellTypes.at(-1), 'n')
  assert.deepEqual(
    shipments.rows.slice(1).map((row) => row.values.at(-1)),
    ['40', '20']
  )
  assert.ok(!JSON.stringify(sheets).includes('秘密'))
  assert.equal(excelQuantity('12345678901234.123456'), '12345678901234.123456')
  assert.equal(excelQuantity('0'), 0)
  assert.equal(excelQuantity(null), null)
})

test('普通订单明细不含交付和受限字段，未生效留空，未出货保留零', () => {
  const detail = example()
  const basic = salesDetailSheets([detail], {
    ...options,
    delivery: false,
    showDate: false,
    showSource: false,
  })
  assert.equal(basic.length, 1)
  assert.doesNotMatch(JSON.stringify(basic), /PO|交期|出货|SH0/u)
  detail.shipments = []
  detail.items[0].shipped_quantity = '0'
  detail.items[0].unshipped_quantity = '100'
  const [orders, batches] = salesDetailSheets([detail], options)
  assert.deepEqual(orders.rows[0].slice(-2), [0, 100])
  assert.equal(batches.rows.length, 0)
  detail.order.lifecycle_status = 'draft'
  assert.deepEqual(salesDetailSheets([detail], options)[0].rows[0].slice(-2), [
    null,
    null,
  ])
})

test('接口拒绝重复订单 ID，工作簿拒绝重复关联编号和不守恒的未出货数', () => {
  const first = example()
  const second = example()
  assert.throws(
    () =>
      validateSalesOrderExport({
        sales_orders: [first.order, second.order],
        total: 2,
      }),
    /不完整/u
  )
  assert.throws(() => salesDetailSheets([first, second], options), /核对/u)
  second.order.id = 2
  second.items[0].sales_order_id = 2
  assert.throws(
    () => salesDetailSheets([first, second], { ...options, delivery: false }),
    /核对/u
  )
  first.items[0].unshipped_quantity = '50'
  assert.throws(() => salesDetailSheets([first], options), /不一致/u)
  Object.assign(first.items[0], {
    ordered_quantity: '60.000001',
    unshipped_quantity: '0.000001',
  })
  assert.equal(salesDetailSheets([first], options)[0].rows[0].at(-1), 0.000001)
})

test('拒绝放行未出货、冲正、串单、串行、混单位、重复和缺失出货', () => {
  for (const change of [
    (d) => {
      d.shipments[0].status = 'DRAFT'
      d.shipments[0].finance_release_status = 'APPROVED'
    },
    (d) => {
      d.shipments[0].status = 'CANCELLED'
    },
    (d) => {
      d.shipments[0].sales_order_id = 2
    },
    (d) => {
      d.shipments[0].items[0].sales_order_item_id = 4
    },
    (d) => {
      d.shipments[0].items[0].unit_id = 6
    },
    (d) => {
      d.shipments.push(d.shipments[0])
    },
    (d) => {
      d.shipments.pop()
    },
    (d) => {
      d.items[0].shipped_quantity = null
    },
  ]) {
    const d = example()
    change(d)
    assert.throws(() => salesDetailSheets([d], options), /核对/u)
  }
})

test('BOM 明细保留 0 损耗和空快照，拒绝跨版本材料行', () => {
  const details = [
    {
      version: { id: 7, version: 'V2', product_label: '小熊' },
      items: [
        {
          bom_header_id: 7,
          material_id: 8,
          unit_id: 5,
          quantity: '0.1',
          loss_rate: '0',
        },
      ],
    },
  ]
  const run = () =>
    bomDetailSheet(
      details,
      new Map([[8, { code: 'A', name: '布' }]]),
      options.units,
      () => '草稿'
    )
  assert.deepEqual(run()[0].rows[0].slice(9, 12), [0.1, 0, undefined])
  details[0].items[0].bom_header_id = 9
  assert.throws(run, /核对/u)
})

test('按筛选顺序读取，取消、超量或明细缺失时不交付部分结果', async () => {
  const abort = new AbortController()
  const load = async (record) => ({ items: [record.id] })
  const list = [
    { id: 3, item_count: 1 },
    { id: 1, item_count: 1 },
  ]
  const rows = await collectDetails(list, load, abort.signal, () => {})
  assert.deepEqual(
    rows.map((row) => row.items[0]),
    [3, 1]
  )
  await assert.rejects(
    collectDetails([{ item_count: 2 }], load, abort.signal, assert.fail),
    /核对/u
  )
  await assert.rejects(
    collectDetails(
      [{ item_count: 99999 }],
      assert.fail,
      abort.signal,
      assert.fail
    ),
    /缩小/u
  )
  await assert.rejects(
    collectDetails(list, load, abort.signal, () => abort.abort()),
    { name: 'AbortError' }
  )
})

test('并发读取按原顺序返回，失败取消同批未完成的请求，不再读取下一批', async () => {
  const list = Array.from({ length: 9 }, (_, id) => ({ id }))
  const request = new AbortController()
  let active = 0
  let peak = 0
  const progress = []
  const results = await collectDetails(list, async ({ id }) => {
    active++
    peak = Math.max(active, peak)
    await Promise.resolve()
    if (id % 2 === 0) await Promise.resolve()
    active--
    return { items: [id] }
  }, request.signal, (count) => progress.push(count))
  assert.equal(peak, 4)
  assert.deepEqual(progress, [4, 8, 9])
  assert.deepEqual(results.flatMap((row) => row.items), list.map(({ id }) => id))
  const signals = []
  await assert.rejects(collectDetails(list, async ({ id }, signal) => {
    signals.push(signal)
    if (id === 2) throw new Error('中断批次')
    await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    return { items: [] }
  }, request.signal, assert.fail), /中断批次/u)
  assert.equal(signals.length, 4)
  assert.ok(signals.every((signal) => signal.aborted))
})

test('BOM 用料快照拒绝漏行、重复引用、跨版本行、无效版次及损耗', () => {
  const version = { id: 1, status: 'DRAFT', version: 'V1', edit_version: 1, product_id: 2, item_count: 1 }
  const item = { id: 1, bom_header_id: 1, material_id: 3, unit_id: 4, quantity: '0.123456789123456789', loss_rate: '0' }
  const data = {
    total: 1,
    bom_versions: [version],
    bom_items: [item],
    products: [{ id: 2, code: 'P', name: '样品' }],
    materials: [{ id: 3, code: 'M', name: '布' }],
    units: [{ id: 4, name: '米' }],
  }
  const run = (patch) => bomUsageWorkbook({ ...data, ...patch }, { DRAFT: '草稿' })
  assert.equal(run({})[0].rows[0][9], item.quantity)
  for (const patch of [
    { total: 2 }, { bom_items: [] }, { bom_items: [item, item] },
    { bom_versions: [{ ...version, edit_version: 0 }] },
    { bom_versions: [{ ...version, status: 'invalid' }] },
    { bom_items: [{ ...item, bom_header_id: 9 }] },
    { bom_items: [{ ...item, quantity: '0' }] },
    { bom_items: [{ ...item, loss_rate: '-1' }] },
    { products: [] }, { materials: [] }, { units: [] }, { units: [...data.units, ...data.units] },
  ]) assert.throws(() => run(patch))
})
