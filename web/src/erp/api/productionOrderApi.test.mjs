import assert from 'node:assert/strict'
import test from 'node:test'
import { productionWipFixture } from '../../../scripts/test/productionWipFixture.mjs'
import {
  createReactTestHarness,
  registerJSXTestLoader,
} from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import {
  checkAdminPages,
  checkRpcCall,
} from '../../../scripts/test/rpcPageContract.mjs'

registerJSXTestLoader()
const api = await import('./productionOrderApi.mjs')
const url = '/rpc/production_order'
test('production order list, detail and preparation read the canonical RPC and preserve the selected ID', async (t) => {
  await createReactTestHarness(t)
  const {
    listProductionOrders,
    getProductionOrder,
    getProductionOrderPreparation,
  } = await import('./productionOrderApi.mjs')
  const { production_order: order, production_order_items: items } =
    productionWipFixture()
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
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: rpc.id,
        result: { code: 0, data: replies[rpc.method] },
      })
    )
  })

  assert.deepEqual(await listProductionOrders(params), list)
  assert.deepEqual((await getProductionOrder(order.id)).order, order)
  assert.deepEqual(await getProductionOrderPreparation(order.id), preparation)

  const otherOrderID = order.id + 1
  await assert.rejects(getProductionOrder(otherOrderID), {
    isInvalidResponse: true,
  })
  await assert.rejects(
    getProductionOrderPreparation(otherOrderID),
    /物料齐套结果不完整/u
  )
  assert.deepEqual(calls, [
    ['/rpc/production_order', 'list_production_orders', params],
    [
      '/rpc/production_order',
      'get_production_order',
      { production_order_id: order.id },
    ],
    [
      '/rpc/production_order',
      'get_production_order_preparation',
      { production_order_id: order.id },
    ],
    [
      '/rpc/production_order',
      'get_production_order',
      { production_order_id: otherOrderID },
    ],
    [
      '/rpc/production_order',
      'get_production_order_preparation',
      { production_order_id: otherOrderID },
    ],
  ])
})

function dataFor(status) {
  const { production_order, production_order_items } = productionWipFixture()
  return {
    production_order: { ...production_order, status },
    production_order_items,
    production_material_requirements: [],
    material_requirements_state: 'NOT_REQUIRED',
  }
}

for (const [name, method, status] of [
  ['createProductionOrder', 'create_production_order', 'DRAFT'],
  ['saveProductionOrder', 'save_production_order', 'DRAFT'],
  ['releaseProductionOrder', 'release_production_order', 'RELEASED'],
  ['closeProductionOrder', 'close_production_order', 'CLOSED'],
  ['cancelProductionOrder', 'cancel_production_order', 'CANCELLED'],
  ['adjustProductionOrderPlan', 'adjust_production_order_plan', 'RELEASED'],
]) {
  test(`${name} 只接受带幂等键的意图和合法的单据回执`, async (t) => {
    const setResponse = mockRpc(t)
    const creating = name === 'createProductionOrder'
    const params = {
      idempotency_key: 'MO-7',
      ...(creating ? {} : { production_order_id: 7, expected_version: 1 }),
    }
    const calls = []
    const expectedParams = structuredClone(params)
    const data = dataFor(status)
    setResponse((method, params, { url }) => {
      calls.push({ method, params, url })
      return { data }
    })
    await assert.rejects(api[name]({ ...params, idempotency_key: ' ' }))
    if (!creating) {
      await assert.rejects(
        api[name]({ ...params, production_order_id: undefined, id: 7 })
      )
      await assert.rejects(api[name]({ ...params, expected_version: 0 }))
    }
    assert.equal(calls.length, 0)
    assert.deepEqual((await api[name](params)).order, data.production_order)
    assert.deepEqual(calls, [{ method, params: expectedParams, url }])
    assert.deepEqual(params, expectedParams)
    data.production_order.id = creating ? 0 : 8
    await assert.rejects(api[name](params), { isInvalidResponse: true })
    if (creating) return

    // 表头和明细都属于另一张合法单据，不能靠明细外键冲突拒绝它。
    data.production_order.order_no = 'OTHER-8'
    for (const item of data.production_order_items) {
      item.production_order_id = 8
    }
    await assert.rejects(api[name](params), { isInvalidResponse: true })

    const wrongStatus = dataFor(status === 'DRAFT' ? 'RELEASED' : 'DRAFT')
    setResponse(() => ({ data: wrongStatus }))
    await assert.rejects(api[name](params), { isInvalidResponse: true })
    if (name === 'adjustProductionOrderPlan') {
      const stale = dataFor(status)
      stale.production_order.version = params.expected_version
      setResponse(() => ({ data: stale }))
      await assert.rejects(api[name](params), { isInvalidResponse: true })
    }
  })
}

test('生产订单引用选项必须对应指定类型及请求页', async (t) => {
  const setResponse = mockRpc(t)
  const { signal } = new AbortController()
  const params = { limit: 1, offset: 1 }
  const data = {
    ...params,
    reference_type: 'product',
    options: [{ value: 1, label: '产品', selectable: true }],
    total: 2,
  }
  const read = () =>
    api.listProductionOrderReferenceOptions('product', params, { signal })
  await checkRpcCall(setResponse, read, {
    method: 'list_production_order_reference_options',
    url,
    params: { ...params, reference_type: 'product' },
    data,
    signal,
  })
  for (const patch of [
    { offset: 0 },
    { reference_type: 'unit' },
    { limit: 2 },
  ]) {
    setResponse(() => ({ data: { ...data, ...patch } }))
    await assert.rejects(read(), { isInvalidResponse: true })
  }
})

test('生产订单导出保留筛选并拒绝分页错位', (t) =>
  checkAdminPages({
    setResponse: mockRpc(t),
    load: api.listAllProductionOrders,
    url,
    method: 'list_production_orders',
    key: 'production_orders',
    filters: { status: 'RELEASED' },
    record: (id) => ({
      id,
      status: 'RELEASED',
      version: 2,
      item_count: 1,
      order_no: `MO-${id}`,
    }),
  }))

test('核对历史续页允许边界重叠，拒绝错序、缺游标和无进展，普通试算不要求游标', async (t) => {
  const respond = mockRpc(t)
  const row = { period: '2026-01', production_order_id: 7, rows: [], products: [], problems: [], contracts: [], order_no: 'MO7', input: {}, basis: 'basis', revision: 1 }
  let reviews = [row]
  respond(() => ({ data: { reviews } }))
  assert.deepEqual(await api.previewProductionCost({ period: row.period, production_order_id: 7 }), row)
  const read = () => api.listCostReviews({ period: row.period, before: 8 })
  for (const cursors of [[undefined], [0], [1.5], [8], [9, 7], [7, 7], [6, 7], Array(25).fill(8)]) {
    reviews = cursors.map((cursor) => ({ ...row, cursor }))
    await assert.rejects(read(), { isInvalidResponse: true })
  }
  reviews = [8, 7].map((cursor) => ({ ...row, cursor }))
  assert.deepEqual(await read(), reviews)
  reviews = []
  assert.deepEqual(await read(), [])
})
