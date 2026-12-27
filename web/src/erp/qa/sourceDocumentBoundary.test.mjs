import assert from 'node:assert/strict'

import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

const source = readFileSync(
  fileURLToPath(new URL('../api/masterDataOrderApi.mjs', import.meta.url)),
  'utf8'
)
const salesOrderPageSource = readFileSync(
  fileURLToPath(new URL('../pages/SalesOrdersPage.jsx', import.meta.url)),
  'utf8'
)
const salesOrderEditorSource = readFileSync(
  fileURLToPath(
    new URL(
      '../components/sales-orders/useSalesOrderEditor.mjs',
      import.meta.url
    )
  ),
  'utf8'
)
const masterDataPageSource = readFileSync(
  fileURLToPath(new URL('../pages/MasterDataPage.jsx', import.meta.url)),
  'utf8'
)
const masterDataPageConfigSource = readFileSync(
  fileURLToPath(
    new URL(
      '../components/master-data/masterDataPageConfig.mjs',
      import.meta.url
    )
  ),
  'utf8'
)

test('masterDataOrderApi: outsourcing contract has no retired sales-order foreign key', () => {
  assert.doesNotMatch(source, /source_sales_order_id/u)
})

test('MasterDataPage: owner and contacts save through backend aggregate API', () => {
  assert.match(masterDataPageConfigSource, /saveCustomerWithContacts/)
  assert.match(masterDataPageConfigSource, /saveSupplierWithContacts/)
  assert.match(masterDataPageSource, /saveWithContacts\(\{/)

  for (const functionName of [
    'createContact',
    'updateContact',
    'disableContact',
  ]) {
    assert.doesNotMatch(
      masterDataPageSource,
      new RegExp(`${functionName}\\s*\\(`)
    )
  }
})

test('SalesOrdersPage: order form save uses single transaction API', () => {
  assert.match(salesOrderPageSource, /useSalesOrderEditor\(\{/u)
  assert.match(
    salesOrderEditorSource,
    /save:\s*async\s*\(\)\s*=>\s*\{\s*const result = await saveSalesOrderWithItems\(params\)\s*return result\.sales_order/u
  )
  assert.match(
    salesOrderEditorSource,
    /expected_version:\s*editingOrder\.version/
  )
  assert.match(salesOrderEditorSource, /listAllSalesOrderItems/)

  for (const functionName of [
    'createSalesOrder',
    'updateSalesOrder',
    'addSalesOrderItem',
    'updateSalesOrderItem',
    'removeSalesOrderItem',
  ]) {
    assert.doesNotMatch(
      salesOrderEditorSource,
      new RegExp(`${functionName}\\s*\\(`)
    )
  }
})

test('来源单禁止单行旁路写入、跨域过账和直接提交审批', () => {
  assert.doesNotMatch(
    source,
    /call\(\s*'(?:submit_sales_order|(?:submit|approve)_purchase_order|(?:create|update)_sales_order|(?:add|update|remove)_sales_order_item)'/u
  )
  assert.doesNotMatch(
    source,
    /\b(?:createSalesOrder|updateSalesOrder|addSalesOrderItem|updateSalesOrderItem|removeSalesOrderItem|submitSalesOrder|shipSalesOrder|markAsShipped|generateInvoice|reserveStock|deductInventory|receivePayment|postPurchaseReceipt|receiveInventory|generatePayable|paySupplier|postOutsourcingFact|issueMaterial|receiveReturn|postInventory)\b/u
  )
})

// A retired command must not survive even in an unexercised branch.
test('库存、采购与事实入口禁止直接写账、无来源创建和已撤销动作', () => {
  for (const [path, forbidden] of [
    [
      'inventory',
      /\b(?:submit_inventory_operation|approve_inventory_operation|reject_inventory_operation|createInventoryTxn|postInventoryAdjustment|shipInventory|cancelShipment|changeInventoryLotStatus|reserveStock)\b/u,
    ],
    [
      'purchase',
      /\b(?:create_purchase_receipt_draft|create_purchase_receipt_with_items|idempotency_payload_hash|createQualityInspection|postInventoryAdjustment|generatePayable|generateInvoice|paySupplier)\b/u,
    ],
    [
      'operationalFact',
      /\b(?:consume_stock_reservation|create_production_fact|create_outsourcing_fact|createOutsourcingFact|create_stock_reservation|createStockReservation|create_finance_fact|create_shipment|add_shipment_item|approve_production_exception|reject_production_exception|execute_production_exception|post_finance_payment|workflow_task\w*|generateReceivable|generateInvoice|postGeneralLedger)\b/u,
    ],
  ]) {
    assert.doesNotMatch(
      readFileSync(new URL(`../api/${path}Api.mjs`, import.meta.url)),
      forbidden
    )
  }
})
