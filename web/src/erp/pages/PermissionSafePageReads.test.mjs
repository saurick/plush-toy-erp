import assert from 'node:assert/strict'

import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

function read(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

const masterDataPage = read('./MasterDataPage.jsx')
const masterDataConfig = read(
  '../components/master-data/masterDataPageConfig.mjs'
)
const masterDataForm = read('../components/master-data/MasterDataForm.jsx')
const inventoryPage = read('./InventoryLedgerPage.jsx')

test('master data main reads and optional dictionaries use separate exact permission guards', () => {
  for (const permission of [
    'customer.read',
    'supplier.read',
    'material.read',
    'process.read',
    'product.read',
    'product_sku.read',
  ]) {
    assert.match(
      masterDataConfig,
      new RegExp(`read: ['"]${permission.replaceAll('.', '\\.')}['"]`, 'u')
    )
  }

  assert.match(
    masterDataPage,
    /if \(!canReadCurrentRecord\) \{[\s\S]*setRecordPage\(\{ records: \[\], total: 0, pagination \}\)[\s\S]*setSelectedRecord\(null\)[\s\S]*return true[\s\S]*config\.list/u
  )
  assert.match(
    masterDataPage,
    /effectiveType === 'product_skus' && canReadProducts/u
  )
  assert.match(
    masterDataPage,
    /effectiveType === 'suppliers' && canReadProcesses/u
  )
  assert.match(
    masterDataPage,
    /canReadProductSKUs[\s\S]*key: 'product_skus'[\s\S]*\.filter\(Boolean\)/u
  )
  assert.match(masterDataForm, /disabled=\{!canEditSupplierProcesses\}/u)
})

test('inventory optional reference dictionaries cannot fail the whole page for a narrower role', () => {
  assert.match(
    inventoryPage,
    /if \(!canReadInventory\) \{[\s\S]*setListResults\(\{\}\)[\s\S]*setSelectedRow\(null\)[\s\S]*request\.finish\(\)[\s\S]*return[\s\S]*setLoading\(true\)/u
  )
  assert.match(
    inventoryPage,
    /subjectType !== 'PRODUCT' \|\| !canReadProductSKUs/u
  )
})

test('库存预留按来源权限读取，作业恢复与仓库字典不借用页面权限', () => {
  const views = read('../utils/warehouseViews.mjs')
  assert.match(views, /reservationReadPermissions = \['warehouse\.inventory\.read', 'sales_order\.read'\]/u)
  assert.match(views, /allowed\('warehouse\.outbound\.read'\) && reservationReadPermissions\.some\(allowed\)[\s\S]*items\.push\(\{ key: 'reservations'/u)
  assert.match(inventoryPage, /reservations: \{ readPermissions: reservationReadPermissions \}[\s\S]*activeKey === 'reservations'[\s\S]*viewOverrides=\{reservationConfig\}/u)
  assert.match(inventoryPage, /if \(!id \|\| !canReadOperations\) return null[\s\S]*await getInventoryOperation/u)
  assert.match(inventoryPage, /enabled: canReadInventory && !operationsOnly && !taskOperation/u)
  assert.match(read('./PurchaseReceiptsPage.jsx'), /canReadInventory \? listAllWarehouses/u)
  assert.match(read('./ShipmentsPage.jsx'), /if \(!canRead\) \{[\s\S]*return false[\s\S]*listShipments\(/u)
})

test('工序视图不读取生产记录，跨单进入异常时按所选行定位', () => {
  const layout = read('../components/production-records/ProductionRecordsLayout.jsx')
  const facts = read('./OperationalFactsPage.jsx')
  assert.match(layout, /productionDisplay: activeKey[\s\S]*<Outlet context=\{workspaceContext\}/u)
  assert.match(facts, /productionDisplay === 'process' && canReadProductionProcess\(adminProfile\)/u)
  assert.match(facts, /useOperationalFactQuery\(\{\s*enabled: contentView !== 'process'/u)
  assert.match(read('../components/operational-facts/useOperationalFactQuery.mjs'), /if \(!enabled \|\| !config[\s\S]*await config\.list\(/u)
  assert.match(read('../components/business-visualizations/ProductionProcessProgress.jsx'), /onOpenExceptions\(product\.orderID\)/u)
  assert.match(facts, /display: 'exceptions', production_order_id: orderID/u)
})
