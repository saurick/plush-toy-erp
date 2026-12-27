import assert from 'node:assert/strict'
import test from 'node:test'
import { registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'

registerJSXTestLoader()
const attachmentApi = await import('./attachmentApi.mjs')
const inventoryApi = await import('./inventoryApi.mjs')
const purchaseApi = await import('./purchaseApi.mjs')
const inventoryReadApi = await import('../../common/api/inventoryReadApi.mjs')
const purchaseReceiptReadApi =
  await import('../../common/api/purchaseReceiptReadApi.mjs')
const invalidResponse = (error) => error.isInvalidResponse === true

test('attachment reads distinguish an empty list from a missing or malformed list', async (t) => {
  const setRpcResponse = mockRpc(t)
  setRpcResponse(async () => ({ data: { attachments: [] } }))
  assert.deepEqual(await attachmentApi.listBusinessAttachments(), [])
  for (const response of [
    {},
    { data: null },
    { data: {} },
    { data: { attachments: {} } },
  ]) {
    setRpcResponse(async () => response)
    await assert.rejects(
      attachmentApi.listBusinessAttachments(),
      invalidResponse
    )
  }
})

test('attachment writes and downloads require an identified result', async (t) => {
  const setRpcResponse = mockRpc(t)
  for (const execute of [
    attachmentApi.downloadBusinessAttachment,
    attachmentApi.withdrawBusinessAttachment,
  ]) {
    for (const attachment of [undefined, null, {}, [], { id: 0 }]) {
      setRpcResponse(async () => ({ data: { attachment } }))
      await assert.rejects(execute({ id: 7 }), invalidResponse)
    }
    setRpcResponse(async () => ({ data: { attachment: { id: 7 } } }))
    assert.equal((await execute({ id: 7 })).id, 7)
  }
  setRpcResponse(async () => ({ data: {} }))
  await assert.rejects(
    attachmentApi.clearProductImage({ product_id: 7 }),
    invalidResponse
  )
})

test('inventory list pages preserve legitimate empty results and reject missing pagination', async (t) => {
  const setRpcResponse = mockRpc(t)
  for (const [load, key] of [
    [inventoryApi.listInventoryBalances, 'inventory_balances'],
    [inventoryApi.listInventoryLots, 'inventory_lots'],
    [inventoryApi.listInventoryTxns, 'inventory_txns'],
    [inventoryApi.listInventoryOperations, 'inventory_operations'],
  ]) {
    const emptyPage = { [key]: [], total: 0, limit: 50, offset: 0 }
    setRpcResponse(async () => ({ data: emptyPage }))
    assert.deepEqual(await load(), emptyPage)
    for (const data of [
      undefined,
      {},
      { ...emptyPage, [key]: null },
      { ...emptyPage, total: undefined },
      { ...emptyPage, limit: 0 },
      { ...emptyPage, offset: -1 },
    ]) {
      setRpcResponse(async () => ({ data }))
      await assert.rejects(load(), invalidResponse)
    }
  }
})

test('shared receipt reads preserve formal RPC filters, cancellation and ERP entry points', async (t) => {
  const setRpcResponse = mockRpc(t)
  assert.equal(
    inventoryApi.listInventoryTxns,
    inventoryReadApi.listInventoryTxns
  )
  assert.equal(
    purchaseApi.listPurchaseReceipts,
    purchaseReceiptReadApi.listPurchaseReceipts
  )
  assert.equal(
    purchaseApi.getPurchaseReceipt,
    purchaseReceiptReadApi.getPurchaseReceipt
  )

  const { signal } = new AbortController()
  const calls = [
    [
      inventoryReadApi.listInventoryTxns,
      '/rpc/inventory',
      'list_inventory_txns',
      {
        source_type: 'PURCHASE_RECEIPT',
        source_id: 7,
        txn_type: 'IN',
        limit: 20,
      },
      { inventory_txns: [], total: 0, offset: 0, limit: 20 },
    ],
    [
      purchaseReceiptReadApi.listPurchaseReceipts,
      '/rpc/purchase',
      'list_purchase_receipts',
      { keyword: 'PBR-7', limit: 20 },
      { purchase_receipts: [{ id: 7 }] },
    ],
    [
      purchaseReceiptReadApi.getPurchaseReceipt,
      '/rpc/purchase',
      'get_purchase_receipt',
      { id: 7 },
      { purchase_receipt: { id: 7 } },
    ],
  ]
  for (const [read, domain, method, params, data] of calls) {
    setRpcResponse(async (actualMethod, actualParams, { url, init }) => {
      assert.equal(url, domain)
      assert.equal(actualMethod, method)
      assert.deepEqual(actualParams, params)
      assert.equal(init.signal, signal)
      return { data }
    })
    assert.deepEqual(
      await read(params, { signal }),
      data.purchase_receipt || data
    )
  }
})

test('inventory operation reads and writes cannot return silent null receipts', async (t) => {
  const setRpcResponse = mockRpc(t)
  for (const execute of [
    inventoryApi.createInventoryOperation,
    inventoryApi.saveInventoryOperationDraft,
    inventoryApi.postInventoryOperation,
    inventoryApi.cancelInventoryOperation,
    inventoryApi.getInventoryOperation,
  ]) {
    setRpcResponse(async () => ({ data: {} }))
    await assert.rejects(execute({ id: 7 }), invalidResponse)
    setRpcResponse(async () => ({
      data: { inventory_operation: { id: 7, version: 2, status: 'POSTED' } },
    }))
    assert.equal((await execute({ id: 7 })).id, 7)
  }
})
