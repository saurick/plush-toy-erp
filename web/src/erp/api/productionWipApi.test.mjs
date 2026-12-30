import assert from 'node:assert/strict'
import test from 'node:test'
import { checkAdminAccess } from '../../../scripts/test/rpcPageContract.mjs'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import { productionWipFixture } from '../../../scripts/test/productionWipFixture.mjs'

registerJSXTestLoader()
const api = await import('./productionWipApi.mjs')
const readApi = await import('../../common/api/productionWipReadApi.mjs')
const url = '/rpc/production_wip'

test('共用工序读取接口只读，委外备单与工序操作只由 ERP 提供', () => {
  assert.deepEqual(Object.keys(readApi), ['getProductionWipData'])
  assert.deepEqual(Object.keys(api).sort(), [
    'executeProductionWipAction',
    'getProductionWip',
    'listReleasedProductionWip',
    'prepareProductionOutsourcingOrder',
  ])
})

test('工序查询拒绝无效订单，传递取消信号且不接受其他订单数据', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  const { signal } = new AbortController()
  setResponse((method, params, request) => {
    calls.push({
      method,
      params,
      url: request.url,
      cancellable: request.init.signal === signal,
    })
    return { data: productionWipFixture() }
  })
  await checkAdminAccess(() => api.getProductionWip(7), calls)
  await assert.rejects(api.getProductionWip(0), /有效的生产订单/u)
  assert.equal(calls.length, 0)
  assert.equal(
    (await api.getProductionWip(7, { signal })).productionOrder.id,
    7
  )
  await assert.rejects(api.getProductionWip(8, { signal }), {
    isInvalidResponse: true,
  })
  assert.deepEqual(
    calls,
    [7, 8].map((production_order_id) => ({
      method: 'get_production_wip',
      params: { production_order_id },
      url,
      cancellable: true,
    }))
  )
})

test('拆批只发送规范数量和版本化意图，回执必须属于选中订单', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  setResponse((method, params, request) => {
    calls.push({ method, params, url: request.url })
    return { data: productionWipFixture() }
  })
  const split = (production_order_id) =>
    api.executeProductionWipAction('SPLIT_BATCH', {
      production_order_id,
      production_wip_batch_id: 31,
      expected_version: 3,
      splits: [{ quantity: '20.00' }, { quantity: '100.000' }],
      idempotency_key: `split-${production_order_id}`,
      ignored_ui_field: 'omit',
    })
  assert.equal((await split(7)).productionOrder.id, 7)
  await assert.rejects(split(8), { isInvalidResponse: true })
  assert.deepEqual(
    calls,
    [7, 8].map((production_order_id) => ({
      method: 'execute_production_wip_action',
      url,
      params: {
        action: 'SPLIT_BATCH',
        production_order_id,
        production_wip_batch_id: 31,
        expected_version: 3,
        splits: [{ quantity: '20' }, { quantity: '100' }],
        idempotency_key: `split-${production_order_id}`,
      },
    }))
  )
})

test('共用工序查询只读取指定订单并转发取消信号', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  const { signal } = new AbortController()
  const data = productionWipFixture()
  setResponse((method, params, request) => {
    calls.push({
      method,
      params,
      url: request.url,
      cancellable: request.init.signal === signal,
    })
    return { data }
  })
  assert.deepEqual(await readApi.getProductionWipData(7, { signal }), data)
  assert.deepEqual(calls, [
    {
      method: 'get_production_wip',
      params: { production_order_id: 7 },
      url,
      cancellable: true,
    },
  ])
})

test('委外备单需返回有效的草稿编号和单号', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  const draft = { outsourcing_order_id: 31, outsourcing_order_no: 'OS-31' }
  const params = { production_order_id: 7, production_wip_batch_id: 13 }
  let data = draft
  setResponse((method, params, request) => {
    calls.push({ method, params, url: request.url })
    return { data }
  })
  await checkAdminAccess(
    () => api.prepareProductionOutsourcingOrder(params),
    calls
  )
  assert.deepEqual(await api.prepareProductionOutsourcingOrder(params), draft)
  for (const invalid of [
    { outsourcing_order_id: 0 },
    { outsourcing_order_no: ' ' },
  ]) {
    data = { ...draft, ...invalid }
    await assert.rejects(
      api.prepareProductionOutsourcingOrder(params),
      /委外草稿信息不完整/u
    )
  }
  assert.deepEqual(
    calls,
    Array(3).fill({
      method: 'prepare_production_outsourcing_order',
      params,
      url,
    })
  )
})

test('生产执行按订单游标读完全部在产工序，拒绝重复、关闭单和缺失批次', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  const { signal } = new AbortController()
  const first = productionWipFixture()
  setResponse((method, params, request) => {
    calls.push([method, params.before_id, request.init.signal === signal])
    return { data: params.before_id
      ? { orders: [], has_more: false }
      : { orders: [first], has_more: true } }
  })
  const rows = await api.listReleasedProductionWip({ signal })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].productionOrder.id, 7)
  assert.deepEqual(calls, [['list_production_wip', 0, true], ['list_production_wip', 7, true]])
  for (const data of [
    { orders: [first], has_more: true },
    { orders: [first, first], has_more: false },
    { orders: [{ ...first, production_order_items: [] }], has_more: false },
    { orders: [], has_more: true },
    { orders: [] },
    { orders: [{ ...first, production_order: { ...first.production_order, status: 'CLOSED' } }], has_more: false },
  ]) {
    setResponse(() => ({ data }))
    await assert.rejects(api.listReleasedProductionWip(), { isInvalidResponse: true })
  }
})
