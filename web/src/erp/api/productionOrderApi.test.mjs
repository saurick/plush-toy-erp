import assert from 'node:assert/strict'

import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'
import { productionWipFixture } from '../../../scripts/test/productionWipFixture.mjs'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

const source = readFileSync(
  new URL('./productionOrderApi.mjs', import.meta.url),
  'utf8'
)

test('production order mutation and reference clients use the canonical domain and methods', () => {
  assert.match(source, /url:\s*'production_order'/u)
  for (const method of [
    'create_production_order',
    'save_production_order',
    'release_production_order',
    'close_production_order',
    'cancel_production_order',
    'adjust_production_order_plan',
    'list_production_order_reference_options',
  ]) {
    assert.match(source, new RegExp(`['"]${method}['"]`, 'u'))
  }
  assert.doesNotMatch(
    source,
    /rpc\.call\(\s*['"](?:createProductionOrder|saveProductionOrder)/u
  )
  assert.doesNotMatch(source, /params\.id\b/u)
})

test('production order list, detail and preparation read the canonical RPC and preserve the selected ID', async (t) => {
  await createReactTestHarness(t)
  const { listProductionOrders, getProductionOrder, getProductionOrderPreparation } = await import('./productionOrderApi.mjs')
  const { production_order: order, production_order_items: items } = productionWipFixture()
  const params = { keyword: order.order_no, limit: 20, offset: 0 }
  const list = {
    production_orders: [{ ...order, item_count: items.length }],
    total: 1,
    limit: params.limit,
    offset: params.offset,
  }
  const preparation = {
    production_order_id: order.id,
    order_version: order.version,
    inventory_scope: 'NONE',
    state: 'NOT_REQUIRED',
    unknown_reason: '',
    items: [],
  }
  const replies = {
    list_production_orders: list,
    get_production_order: {
      production_order: order,
      production_order_items: items,
      production_material_requirements: [],
      material_requirements_state: 'NOT_REQUIRED',
    },
    get_production_order_preparation: preparation,
  }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const rpc = JSON.parse(body)
    calls.push([url, rpc.method, rpc.params])
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { code: 0, data: replies[rpc.method] } }))
  })

  assert.deepEqual(await listProductionOrders(params), list)
  assert.deepEqual((await getProductionOrder(order.id)).order, order)
  assert.deepEqual(await getProductionOrderPreparation(order.id), preparation)

  const otherOrderID = order.id + 1
  await assert.rejects(getProductionOrder(otherOrderID), { isInvalidResponse: true })
  await assert.rejects(getProductionOrderPreparation(otherOrderID), /物料齐套结果不完整/u)
  assert.deepEqual(calls, [
    ['/rpc/production_order', 'list_production_orders', params],
    ['/rpc/production_order', 'get_production_order', { production_order_id: order.id }],
    ['/rpc/production_order', 'get_production_order_preparation', { production_order_id: order.id }],
    ['/rpc/production_order', 'get_production_order', { production_order_id: otherOrderID }],
    ['/rpc/production_order', 'get_production_order_preparation', { production_order_id: otherOrderID }],
  ])
})

test('production order mutation wrappers fail closed before clearing attempts', () => {
  assert.match(source, /requireProductionOrderKey\(params\.idempotency_key\)/u)
  assert.match(source, /positiveSafeInteger\(params\.production_order_id\)/u)
  assert.match(source, /positiveSafeInteger\(params\.expected_version\)/u)
  assert.match(source, /validateProductionOrderAggregate/u)
})

test('production order reference API binds response pagination to the request', () => {
  assert.match(
    source,
    /validateProductionOrderOptions\(dataOf\(result\), referenceType, \{/u
  )
  assert.match(source, /limit: params\.limit/u)
  assert.match(source, /offset: params\.offset/u)
})

test('production order export can read every filtered page strictly', () => {
  assert.match(
    source,
    /export async function listAllProductionOrders[\s\S]*?listAllPaginatedRecords\(\s*listProductionOrders,\s*params,\s*'production_orders'/u
  )
})
