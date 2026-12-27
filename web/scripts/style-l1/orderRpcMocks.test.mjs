import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  installOrderRpcMocks,
  mockSalesOrderItemsList,
} from './orderRpcMocks.mjs'
import { styleRpcResult } from './rpcMockResult.mjs'
import { validateProductionOrderAggregate } from '../../src/erp/utils/productionOrderModel.mjs'

const salesOrderItem = Object.freeze({
  id: 7,
  sales_order_id: 3,
  line_status: 'open',
})
const source = readFileSync(
  new URL('./orderRpcMocks.mjs', import.meta.url),
  'utf8'
)

async function orderMockHarness(routePattern) {
  const handlers = new Map()
  const page = {
    async route(pattern, handler) {
      handlers.set(pattern, handler)
    },
  }
  await installOrderRpcMocks(page, { nowUnix: () => 1_750_000_000 })
  const handler = handlers.get(routePattern)
  assert.equal(typeof handler, 'function')

  return async function call(method, params = {}) {
    let responseBody = null
    await handler({
      request: () => ({
        postDataJSON: () => ({
          jsonrpc: '2.0',
          id: method,
          method,
          params,
        }),
      }),
      fulfill: async ({ body }) => {
        responseBody = JSON.parse(body)
      },
    })
    return responseBody
  }
}

test('sales order item L1 mock rejects the old unscoped list request', () => {
  assert.equal(
    styleRpcResult(mockSalesOrderItemsList({}, salesOrderItem)).code,
    40010
  )
  assert.equal(
    styleRpcResult(mockSalesOrderItemsList({ limit: 500 }, salesOrderItem))
      .code,
    40010
  )
})

test('sales order item L1 mock follows the backend source and paging contract', () => {
  assert.deepEqual(
    mockSalesOrderItemsList(
      { sales_order_id: 3, line_status: 'open', limit: 200, offset: 0 },
      salesOrderItem
    ),
    {
      sales_order_items: [salesOrderItem],
      total: 1,
      limit: 200,
      offset: 0,
    }
  )
  assert.deepEqual(
    mockSalesOrderItemsList({ sales_order_id: 4 }, salesOrderItem)
      .sales_order_items,
    []
  )
})

test('工作概览销售汇总按订单明细分页并复用订单客户', async () => {
  const call = await orderMockHarness('**/rpc/sales_order')
  const { sales_orders: [order] } = (await call('list_sales_orders')).result.data
  const { items: [item], limit } = (await call('list_sales_order_summary')).result.data
  assert.equal(limit, 20)
  assert.equal(item.sales_order_id, order.id)
  assert.equal(item.order_no, order.order_no)
  const { customers } = (await call('list_sales_order_summary_filter_options')).result.data
  assert.equal(customers.find(({ id }) => id === order.customer_id)?.name, item.customer_name)
  assert.deepEqual(customers[0].previous_names, [])
  const next = await call('list_sales_order_summary', { limit: 1, offset: 1 })
  assert.deepEqual(next.result.data, { items: [], total: 1, limit: 1, offset: 1 })
})

test('sales order list L1 mock echoes requested paging through the shared helper', () => {
  const listCase = source.slice(
    source.indexOf("case 'list_sales_orders'"),
    source.indexOf("case 'list_sales_order_items'")
  )
  assert.match(listCase, /stylePaginatedRpcData/u)
  assert.match(listCase, /'sales_orders'/u)
  assert.match(listCase, /params/u)
  assert.doesNotMatch(listCase, /limit:\s*100|offset:\s*0/u)
})

test('BOM version list L1 mock echoes requested full-read paging', () => {
  const listCase = source.slice(
    source.indexOf("case 'list_bom_versions'"),
    source.indexOf("case 'get_bom_version'")
  )
  assert.match(listCase, /stylePaginatedRpcData/u)
  assert.match(listCase, /'bom_versions'/u)
  assert.match(listCase, /params/u)
  assert.doesNotMatch(listCase, /limit:\s*100|offset:\s*0/u)
})

test('purchase order mocks preserve filters, total and requested slices', async () => {
  const call = await orderMockHarness('**/rpc/purchase_order')
  const firstOrderPage = await call('list_purchase_orders', {
    limit: 1,
    offset: 0,
  })
  assert.equal(firstOrderPage.result.data.total, 1)
  assert.equal(firstOrderPage.result.data.limit, 1)
  assert.equal(firstOrderPage.result.data.offset, 0)
  assert.equal(firstOrderPage.result.data.purchase_orders.length, 1)

  const exhaustedOrderPage = await call('list_purchase_orders', {
    limit: 1,
    offset: 1,
  })
  assert.equal(exhaustedOrderPage.result.data.total, 1)
  assert.equal(exhaustedOrderPage.result.data.offset, 1)
  assert.deepEqual(exhaustedOrderPage.result.data.purchase_orders, [])

  const firstItemPage = await call('list_purchase_order_items', {
    purchase_order_id: 1,
    limit: 1,
    offset: 0,
  })
  assert.equal(firstItemPage.result.data.total, 1)
  assert.equal(firstItemPage.result.data.purchase_order_items.length, 1)

  const exhaustedItemPage = await call('list_purchase_order_items', {
    purchase_order_id: 1,
    limit: 1,
    offset: 1,
  })
  assert.equal(exhaustedItemPage.result.data.total, 1)
  assert.equal(exhaustedItemPage.result.data.offset, 1)
  assert.deepEqual(exhaustedItemPage.result.data.purchase_order_items, [])

  const unrelatedItems = await call('list_purchase_order_items', {
    purchase_order_id: 999,
    limit: 200,
    offset: 0,
  })
  assert.equal(unrelatedItems.result.data.total, 0)
  assert.equal(unrelatedItems.result.data.limit, 200)
})

test('production order list mock accepts the current page filters and returns its fixture', async () => {
  const call = await orderMockHarness('**/rpc/production_order')
  const response = await call('list_production_orders', {
    include_status_counts: true,
    keyword: '',
    status: '',
    lifecycle_scope: 'current',
    date_field: 'planned_start_at',
    date_from: null,
    date_to: null,
    sort_by: 'updated_at',
    sort_direction: 'desc',
    limit: 20,
    offset: 0,
  })

  assert.equal(response.result.code, 0)
  assert.equal(
    response.result.data.production_orders[0].order_no,
    'MO-STYLE-L1-20260713'
  )
  assert.deepEqual(response.result.data.status_counts, { DRAFT: 1 })
  const invalid = await call('list_production_orders', {
    include_status_counts: 'true',
  })
  assert.notEqual(invalid.result.code, 0)
})

test('production reference mock accepts draft sales planning context without relaxing other references', async () => {
  const call = await orderMockHarness('**/rpc/production_order')
  const valid = await call('list_production_order_reference_options', {
    reference_type: 'sales_order_item',
    production_order_id: 71,
    selected_ids: [601],
  })
  assert.equal(valid.result.code, 0)
  for (const productionOrderID of [0, -1, 1.5, '71']) {
    const invalid = await call('list_production_order_reference_options', {
      reference_type: 'sales_order_item',
      production_order_id: productionOrderID,
    })
    assert.notEqual(invalid.result.code, 0)
  }
  const invalidType = await call('list_production_order_reference_options', {
    reference_type: 'product',
    production_order_id: 71,
  })
  assert.notEqual(invalidType.result.code, 0)
})

test('production WIP mock always returns the nullable finished-goods rework lineage contract', async () => {
  const call = await orderMockHarness('**/rpc/production_wip')
  const initial = await call('get_production_wip', {
    production_order_id: 71,
  })
  assert.equal(initial.result.code, 0)
  assert.equal(
    initial.result.data.production_wip_batches.every(
      (batch) =>
        Object.hasOwn(batch, 'origin_rework_fact_id') &&
        (batch.origin_rework_fact_id === null ||
          (Number.isSafeInteger(batch.origin_rework_fact_id) &&
            batch.origin_rework_fact_id > 0))
    ),
    true
  )

  const split = await call('execute_production_wip_action', {
    production_order_id: 71,
    production_wip_batch_id: 91_012,
    expected_version: initial.result.data.production_wip_batches.find(batch => batch.id === 91_012).version,
    idempotency_key: 'split-lineage-test',
    action: 'SPLIT_BATCH',
    splits: [{ quantity: '8' }, { quantity: '12' }],
  })
  assert.equal(split.result.code, 0)
  assert.equal(
    split.result.data.production_wip_batches.every((batch) =>
      Object.hasOwn(batch, 'origin_rework_fact_id')
    ),
    true
  )
})

test('production order release mock satisfies the material requirement conservation contract', async () => {
  const call = await orderMockHarness('**/rpc/production_order')
  const released = await call('release_production_order', {
    production_order_id: 71,
    expected_version: 1,
    idempotency_key: 'style-l1-production-release',
  })
  assert.equal(released.result.code, 0)

  const aggregate = validateProductionOrderAggregate(released.result.data, {
    id: 71,
    status: 'RELEASED',
  })
  assert.equal(aggregate.materialRequirements.length, 4)
  assert.equal(
    aggregate.materialRequirements.every(
      (requirement) =>
        typeof requirement.approved_over_issue_quantity === 'string' &&
        typeof requirement.effective_limit_quantity === 'string'
    ),
    true
  )
})

test('WIP mock rejects malformed actions without changing the aggregate', async () => {
  const call = await orderMockHarness('**/rpc/production_wip')
  const initial = await call('get_production_wip', { production_order_id: 71 })
  const batch = initial.result.data.production_wip_batches[0]
  const valid = { production_order_id: 71, action: 'START_OPERATION', production_wip_batch_id: batch.id, expected_version: batch.version, idempotency_key: 'mock-wip-review' }
  for (const params of [
    { ...valid, action: 'UNKNOWN' },
    { ...valid, production_wip_batch_id: 999999 },
    { ...valid, expected_version: undefined },
    { ...valid, idempotency_key: undefined },
    { ...valid, unknown_field: true },
  ]) {
    const result = await call('execute_production_wip_action', params)
    assert.notEqual(result.result.code, 0)
    assert.deepEqual(await call('get_production_wip', { production_order_id: 71 }), initial)
  }
})
