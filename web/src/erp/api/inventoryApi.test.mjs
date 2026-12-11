import assert from 'node:assert/strict'

import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  fileURLToPath(new URL('./inventoryApi.mjs', import.meta.url)),
  'utf8'
)
const readSource = readFileSync(
  fileURLToPath(new URL('../../common/api/inventoryReadApi.mjs', import.meta.url)),
  'utf8'
)

test('inventoryApi: uses dedicated inventory JSON-RPC domain and admin auth', () => {
  assert.match(source, /url:\s*'inventory'/)
  assert.match(source, /authScope:\s*AUTH_SCOPE\.ADMIN/)
})

test('inventoryApi: exposes ledger reads and controlled inventory operations only', () => {
  for (const methodName of [
    'list_inventory_balances',
    'list_inventory_lots',
    'list_inventory_operations',
    'create_inventory_operation',
    'save_inventory_operation_draft',
    'post_inventory_operation',
    'cancel_inventory_operation',
    'get_inventory_operation',
  ]) {
    assert.match(source, new RegExp(`call\\(\\s*'${methodName}'`))
  }
  assert.match(source, /listInventoryBalances\(params = \{\}, options = \{\}\)/)
  assert.match(source, /listInventoryLots\(params = \{\}, options = \{\}\)/)
  assert.match(
    source,
    /listInventoryOperations\(params = \{\}, options = \{\}\)/
  )
  assert.match(source, /'list_inventory_balances',[\s\S]*params,[\s\S]*options/)
  assert.match(source, /'list_inventory_lots', params, options/)
  for (const retiredMethodName of [
    'submit_inventory_operation',
    'approve_inventory_operation',
    'reject_inventory_operation',
  ]) {
    assert.doesNotMatch(source, new RegExp(`call\\(\\s*'${retiredMethodName}'`))
  }

  for (const forbiddenActionName of [
    'createInventoryTxn',
    'postInventoryAdjustment',
    'shipInventory',
    'cancelShipment',
    'changeInventoryLotStatus',
    'reserveStock',
  ]) {
    assert.doesNotMatch(source, new RegExp(forbiddenActionName))
  }
})

test('inventoryApi: shares the paginated inventory ledger read with the workbench', () => {
  assert.match(readSource, /url:\s*'inventory'/u)
  assert.match(readSource, /authScope:\s*AUTH_SCOPE\.ADMIN/u)
  assert.match(readSource, /listInventoryTxns\(params = \{\}, options = \{\}\)/u)
  assert.deepEqual([...readSource.matchAll(/call\(\s*'([^']+)'/gu)].map((match) => match[1]), ['list_inventory_txns'])
  assert.match(readSource, /'list_inventory_txns', params, options/u)
  assert.match(readSource, /requireRpcPage\(result, 'inventory_txns'/u)
})

test('inventoryApi: source eligibility reads use strict complete pagination', () => {
  assert.match(
    source,
    /export async function listAllInventoryBalances[\s\S]*?listAllPaginatedRecords\(\s*listInventoryBalances,\s*params,\s*'inventory_balances'/u
  )
  assert.match(
    source,
    /export async function listAllInventoryLots[\s\S]*?listAllPaginatedRecords\(\s*listInventoryLots,\s*params,\s*'inventory_lots'/u
  )
  assert.match(
    source,
    /export async function listAllInventoryTxns[\s\S]*?listAllPaginatedRecords\(\s*listInventoryTxns,\s*params,\s*'inventory_txns'/u
  )
})
