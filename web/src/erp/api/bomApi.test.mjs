import assert from 'node:assert/strict'

import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  fileURLToPath(new URL('./bomApi.mjs', import.meta.url)),
  'utf8'
)

test('bomApi: uses dedicated BOM JSON-RPC domain and admin auth', () => {
  assert.match(source, /url:\s*'bom'/)
  assert.match(source, /authScope:\s*AUTH_SCOPE\.ADMIN/)
})

test('bomApi: exposes BOM version lifecycle methods only', () => {
  for (const methodName of [
    'list_bom_versions',
    'export_bom_usage',
    'get_bom_version',
    'save_bom_with_items',
    'copy_bom_version',
    'activate_bom_version',
    'archive_bom_version',
  ]) {
    assert.match(source, new RegExp(`call\\(\\s*'${methodName}'`))
  }

  for (const retiredMethodName of [
    'create_bom_draft',
    'update_bom_draft',
    'add_bom_item',
    'update_bom_item',
    'delete_bom_item',
  ]) {
    assert.doesNotMatch(source, new RegExp(`call\\(\\s*'${retiredMethodName}'`))
  }

  for (const forbiddenActionName of [
    'generatePurchaseDemand',
    'postInventory',
    'calculateCost',
    'createProductionOrder',
  ]) {
    assert.doesNotMatch(source, new RegExp(forbiddenActionName))
  }
})

test('bomApi: copy-source suggestions can read every BOM version page', () => {
  assert.match(source, /export async function listAllBOMVersions/u)
  assert.match(
    source,
    /listAllPaginatedRecords\(\s*listBOMVersions,\s*params,\s*'bom_versions'/u
  )
})

test('bomApi: detail reads forward request cancellation options', () => {
  assert.match(
    source,
    /export async function getBOMVersion\(params = \{\}, options = \{\}\)/u
  )
  assert.match(source, /call\(\s*'get_bom_version',\s*params,\s*options\s*\)/u)
})
