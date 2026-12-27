import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import {
  checkAdminPages,
  checkRpcCall,
} from '../../../scripts/test/rpcPageContract.mjs'

registerJSXTestLoader()
const api = await import('./masterDataOrderApi.mjs')
const master = '/rpc/masterdata'
for (const [name, key, method] of [
  ['Customers', 'customers'],
  ['Suppliers', 'suppliers'],
  ['Materials', 'materials'],
  ['Processes', 'processes'],
  ['Units', 'units'],
  ['Warehouses', 'warehouses'],
  ['Products', 'products'],
  ['ProductSKUs', 'product_skus'],
  ['ContactsByOwner', 'contacts', 'list_contacts_by_owner'],
]) {
  test(`主数据 ${name} 保持授权和筛选，完整获取每一页`, (t) =>
    checkAdminPages({
      setResponse: mockRpc(t),
      url: master,
      load: api[`listAll${name}`],
      key,
      method: method || `list_${key}`,
      filters: { keyword: '配件' },
    }))
}
for (const [name, key] of [
  ['Customer', 'customer'],
  ['Supplier', 'supplier'],
  ['Material', 'material'],
  ['Process', 'process'],
  ['Product', 'product'],
  ['ProductSKU', 'product_sku'],
  ['Contact', 'contact'],
]) {
  test(`${name} 主数据方法仅调用对应领域并读回准确对象`, async (t) => {
    const setResponse = mockRpc(t)
    const params = { id: 7 }
    const expected = { id: 7, name: '样本' }
    const data = { [key]: expected }
    const actions = [
      ['create', 'create'],
      ['update', 'update'],
    ]
    if (name === 'Contact') {
      actions.push(['setPrimary', 'set_primary'], ['disable', 'disable'])
    } else actions.push(['get', 'get'], ['set', 'set', 'Active', '_active'])
    for (const [prefix, method, suffix = '', tail = ''] of actions) {
      await checkRpcCall(
        setResponse,
        () => api[`${prefix}${name}${suffix}`](params),
        {
          url: master,
          method: `${method}_${key}${tail}`,
          params,
          data,
          expected,
        }
      )
    }
    if (['Customer', 'Supplier'].includes(name)) {
      const aggregate = { ...data, contacts: [{ id: 9 }] }
      await checkRpcCall(
        setResponse,
        () => api[`save${name}WithContacts`](aggregate),
        {
          url: master,
          method: `save_${key}_with_contacts`,
          params: aggregate,
          data: aggregate,
        }
      )
    }
  })
}

for (const [name, key] of [
  ['SalesOrder', 'sales_order'],
  ['PurchaseOrder', 'purchase_order'],
  ['OutsourcingOrder', 'outsourcing_order'],
]) {
  const url = `/rpc/${key}`
  const itemKey = `${key}_items`
  const idKey = `${key}_id`
  const order = { id: 7, version: 3 }
  test(`${name} 整单列表保留筛选和权限`, (t) =>
    checkAdminPages({
      setResponse: mockRpc(t),
      load: api[`listAll${name}s`],
      url,
      method: `list_${key}s`,
      key: `${key}s`,
      filters: { keyword: '样本' },
    }))
  test(`${name} 聚合保存必须返回本单、版本和明细`, async (t) => {
    const setResponse = mockRpc(t)
    const params = { id: 7, expected_version: 2, items: [{ line_no: 1 }] }
    const save = () => api[`save${name}WithItems`](params)
    const data = { [key]: order, [itemKey]: [{ id: 11 }] }
    await checkRpcCall(setResponse, save, {
      url,
      method: `save_${key}_with_items`,
      params,
      data,
    })
    for (const patch of [
      { [key]: { ...order, id: 8 } },
      { [key]: { ...order, version: '3' } },
      { [itemKey]: null },
    ]) {
      setResponse(() => ({ data: { ...data, ...patch } }))
      await assert.rejects(save(), { isInvalidResponse: true })
    }
    const actions = ['close', 'cancel']
    if (name === 'OutsourcingOrder') actions.push('confirm', 'submit')
    for (const action of actions) {
      await checkRpcCall(setResponse, () => api[`${action}${name}`](params), {
        url,
        method: `${action}_${key}`,
        params,
        data,
        expected: order,
      })
    }
  })
  test(`${name} 明细跨页前后核对同一版本，不把快照版本发给分页接口`, async (t) => {
    const setResponse = mockRpc(t)
    const calls = []
    const { signal } = new AbortController()
    const items = Array.from({ length: 201 }, (_, i) => ({
      id: i + 1,
      line_status: 'open',
    }))
    const load = () =>
      api[`listAll${name}Items`](
        { [idKey]: 7, expected_version: 3 },
        { signal }
      )
    let version = 3
    setResponse((method, params, request) => {
      calls.push([request.url, method, params, request.init.signal === signal])
      if (method === `get_${key}`) {
        return {
          data: { [key]: { id: 7, version: calls.length === 1 ? 3 : version } },
        }
      }
      const { limit, offset } = params
      return {
        data: {
          [itemKey]: items.slice(offset, offset + limit),
          limit,
          offset,
          total: 201,
        },
      }
    })
    assert.deepEqual((await load())[itemKey], items)
    const get = [url, `get_${key}`, { id: 7 }, true]
    assert.deepEqual(calls, [
      get,
      ...[0, 200].map((offset) => [
        url,
        `list_${itemKey}`,
        { [idKey]: 7, limit: 200, offset },
        true,
      ]),
      get,
    ])
    calls.length = 0
    version = 4
    await assert.rejects(load(), { code: 40922 })
    assert.equal(calls.length, 4)
  })
}
test('采购入库进度只取指定订单的服务端投影', async (t) => {
  const setResponse = mockRpc(t)
  const expected = {
    purchase_order_id: 7,
    purchase_order_no: 'PO-7',
    lifecycle_status: 'approved',
    items: [{
      purchase_order_item_id: 11,
line_no: 1,
      material_id: 21,
material_code: 'MAT-21',
material_name: '短毛绒',
      unit_id: 31,
unit_code: 'YD',
unit_name: '码',
line_status: 'open',
      purchased_quantity: '10.000006',
effective_received_quantity: '5.000001',
      draft_reserved_quantity: '2.000002',
remaining_receivable_quantity: '5.000005',
      remaining_generatable_quantity: '2.5',
can_generate: true,
disabled_reason: '',
    }],
  }
  const data = { purchase_order_receipt_progress: expected }
  const read = () => api.getPurchaseOrderReceiptProgress({ id: 7 })
  await checkRpcCall(setResponse, read, {
    url: '/rpc/purchase_order',
    method: 'get_purchase_order_receipt_progress',
    params: { id: 7 },
    data,
    expected,
  })
  setResponse(() => ({
    data: {
      purchase_order_receipt_progress: { ...expected, purchase_order_id: 8 },
    },
  }))
  await assert.rejects(read(), { isInvalidResponse: true })
  setResponse(() => ({ data: { purchase_order_receipt_progress: { ...expected, items: [{}] } } }))
  await assert.rejects(read(), { isInvalidResponse: true })
})
