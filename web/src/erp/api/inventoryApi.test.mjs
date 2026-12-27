import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'
import {
  checkAdminPages,
  checkRpcCall,
} from '../../../scripts/test/rpcPageContract.mjs'

registerJSXTestLoader()
const api = await import('./inventoryApi.mjs')
const shared = await import('../../common/api/inventoryReadApi.mjs')
const url = '/rpc/inventory'

test('共用库存台账只有流水查询，ERP 不直接改余额或批次', () => {
  assert.deepEqual(Object.keys(shared), ['listInventoryTxns'])
  assert.equal(api.listInventoryTxns, shared.listInventoryTxns)
  assert.deepEqual(
    Object.keys(api).sort(),
    [
      'listInventoryTxns',
      'listInventoryBalances',
      'listInventoryLots',
      'listInventoryOperations',
      'listAllInventoryLots',
      'listAllInventoryBalances',
      'listAllInventoryTxns',
      'getInventoryDistribution',
      'getInventoryOperation',
      'createInventoryOperation',
      'saveInventoryOperationDraft',
      'cancelInventoryOperation',
      'postInventoryOperation',
    ].sort()
  )
})

for (const [name, key] of [
  ['Balances', 'inventory_balances'],
  ['Lots', 'inventory_lots'],
  ['Txns', 'inventory_txns'],
  ['Operations', 'inventory_operations'],
]) {
  test(`库存 ${name} 保留仓库、页码与取消信号，拒绝缺少分页元数据的响应`, async (t) => {
    const setResponse = mockRpc(t)
    const method = `list_${key}`
    const { signal } = new AbortController()
    const params = { warehouse_id: 5, limit: 1, offset: 1 }
    const data = { [key]: [{ id: 7 }], total: 2, limit: 1, offset: 1 }
    const load = () => api[`listInventory${name}`](params, { signal })
    await checkRpcCall(setResponse, load, { method, url, params, data, signal })
    setResponse(() => ({ data: { [key]: [] } }))
    await assert.rejects(load(), { isInvalidResponse: true })
    if (name !== 'Operations') {
      await checkAdminPages({
        setResponse,
        load: api[`listAllInventory${name}`],
        url,
        method,
        key,
        filters: { warehouse_id: 5 },
      })
    }
  })
}

for (const [name, method] of [
  ['createInventoryOperation', 'create_inventory_operation'],
  ['saveInventoryOperationDraft', 'save_inventory_operation_draft'],
  ['getInventoryOperation', 'get_inventory_operation'],
  ['postInventoryOperation', 'post_inventory_operation'],
  ['cancelInventoryOperation', 'cancel_inventory_operation'],
]) {
  test(`${name} 只调用受控库存作业接口并返回作业`, async (t) => {
    const params = { id: 7, expected_version: 2 }
    const expected = { id: 7, version: 3 }
    await checkRpcCall(mockRpc(t), () => api[name](params), {
      url,
      method,
      params,
      data: { inventory_operation: expected },
      expected,
    })
  })
}
