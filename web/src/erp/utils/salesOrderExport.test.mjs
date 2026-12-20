import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSalesOrderExport, validateSalesWorkbook } from './salesOrderExport.mjs'
import { SalesOrderExportPolicy } from '../../common/consts/policies.generated.mjs'

test('sales export accepts one complete snapshot beyond a normal list page and empty results', () => {
  const rows = Array.from({ length: 401 }, (_, index) => ({ id: index + 1 }))
  assert.equal(validateSalesOrderExport({ sales_orders: rows, total: 401 }), rows)
  assert.deepEqual(validateSalesOrderExport({ sales_orders: [], total: 0 }), [])
})

test('sales export rejects truncated, duplicate, invalid and oversized responses', () => {
  for (const data of [
    {},
    { sales_orders: [{ id: 1 }], total: 2 },
    { sales_orders: [{ id: 1 }, { id: 1 }], total: 2 },
    { sales_orders: [{ id: 0 }], total: 1 },
    { sales_orders: [{ id: '1' }], total: 1 },
    { sales_orders: [{ id: Number.MAX_SAFE_INTEGER + 1 }], total: 1 },
    { sales_orders: [], total: '0' },
    { sales_orders: Array.from({ length: SalesOrderExportPolicy.maxRows + 1 }, (_, index) => ({ id: index + 1 })), total: SalesOrderExportPolicy.maxRows + 1 },
    { sales_orders: [{ id: 1, note: '中'.repeat(Math.floor(SalesOrderExportPolicy.maxBytes / 3) + 1) }], total: 1 },
  ]) {
    assert.throws(() => validateSalesOrderExport(data), (error) => error.isInvalidResponse === true)
  }
})

test('307 单按筛选顺序关联，出货批次只进入对账表', () => {
  const orders = Array.from({ length: 307 }, (_, i) => ({
    id: 307 - i, version: 1, item_count: 1,
  }))
  const lines = orders.map(({ id }) => ({ id, sales_order_id: id })).reverse()
  const data = { sales_orders: orders, sales_order_items: lines, total: orders.length }
  const shipments = [1, 2].map((id) => ({ id, sales_order_id: 37, items: [{ id }] }))
  const details = validateSalesWorkbook({ ...data, shipments }, true)
  assert.equal(details.length, 307)
  assert.deepEqual(details.map(({ items }) => items[0].id), orders.map(({ id }) => id))
  assert.deepEqual(details.find(({ order }) => order.id === 37).shipments, shipments)
  assert.ok(validateSalesWorkbook(data, false).every((detail) => !detail.shipments.length))
  assert.throws(() => validateSalesWorkbook({ ...data, shipments }, false))
})

test('明细响应拒绝漏行、重复、跨单、缺批次、错误版本与行数超限', () => {
  const line = { id: 1, sales_order_id: 3 }
  const order = { id: 3, version: 1, item_count: 1 }
  const shipment = { id: 2, sales_order_id: 3, items: [{ id: 1 }] }
  const data = { total: 1, sales_orders: [order], sales_order_items: [line], shipments: [shipment] }
  for (const patch of [
    { sales_orders: [{ ...order, version: 0 }] },
    { sales_orders: [{ ...order, item_count: 2 }] },
    { sales_order_items: [] },
    { sales_order_items: [{ ...line, sales_order_id: 4 }] },
    { sales_order_items: [line, line] },
    { shipments: undefined },
    { shipments: [shipment, shipment] },
    { shipments: [{ ...shipment, sales_order_id: 5 }] },
    { shipments: [{ ...shipment, items: [] }] },
    { shipments: [{ ...shipment, items: Array(SalesOrderExportPolicy.maxRows).fill({}) }] },
  ]) {
    assert.throws(() => validateSalesWorkbook({ ...data, ...patch }, true), (err) => err.isInvalidResponse === true)
  }
})
