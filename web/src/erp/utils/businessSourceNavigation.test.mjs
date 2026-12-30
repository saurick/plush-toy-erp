import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  businessSourceInventoryRouteFor,
  businessSourceRouteFor,
  sourceRouteFor,
} from './businessSourceNavigation.mjs'

test('business source navigation emits the query owned by each direct target page', () => {
  assert.equal(businessSourceRouteFor(' finance_payment ', 19), '/erp/finance/payments?finance_payment_id=19')
  for (const id of [null, true, [11], '1e2', '0x10', 1.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(businessSourceRouteFor('FINANCE_PAYMENT', id, { keyword: 'PAY-19' }), '')
  }
  assert.equal(
    businessSourceRouteFor('SALES_ORDER', 11),
    '/erp/sales/project-orders/sales-orders?sales_order_id=11'
  )
  assert.equal(
    businessSourceRouteFor('PRODUCTION_ORDER', 12),
    '/erp/production/orders?production_order_id=12'
  )
  assert.equal(
    businessSourceRouteFor('PRODUCTION_FACT', 13),
    '/erp/production/progress?fact_id=13'
  )
  assert.equal(
    businessSourceRouteFor('OUTSOURCING_ORDER', 14),
    '/erp/purchase/processing-contracts?outsourcing_order_id=14'
  )
  assert.equal(
    businessSourceRouteFor('OUTSOURCING_FACT', 141),
    '/erp/purchase/processing-contracts?outsourcing_fact_id=141'
  )
  assert.equal(
    businessSourceRouteFor('PURCHASE_ORDER', 15),
    '/erp/purchase/accessories?purchase_order_id=15'
  )
  assert.equal(
    businessSourceRouteFor('PURCHASE_RECEIPT', 16),
    '/erp/warehouse/inbound?receipt_id=16'
  )
  assert.equal(
    businessSourceRouteFor('QUALITY_INSPECTION', 17),
    '/erp/production/quality-inspections?quality_inspection_id=17'
  )
  assert.equal(
    businessSourceRouteFor('SHIPMENT', 18),
    '/erp/warehouse/shipments?shipment_id=18'
  )
})

test('异常定位保留来源 ID 并进入生产执行与异常', () => {
  assert.equal(sourceRouteFor('PRODUCTION_EXCEPTION'), '/erp/production/progress')
  assert.equal(businessSourceRouteFor('PRODUCTION_EXCEPTION', 13),
    '/erp/production/progress?display=exceptions&production_exception_id=13')
})

test('business source navigation fails closed for unsupported or ambiguous source ids', () => {
  for (const sourceType of [
    'PRODUCTION_ORDER_MATERIAL_REQUIREMENT',
    'PURCHASE_RETURN',
    'FINANCE_FACT',
    'unknown',
    '',
  ]) {
    assert.equal(sourceRouteFor(sourceType), '')
    assert.equal(businessSourceRouteFor(sourceType, 99), '')
  }
  assert.equal(businessSourceRouteFor('SALES_ORDER', 0), '')
  assert.equal(businessSourceRouteFor('SALES_ORDER', 'not-an-id'), '')
})

test('business source navigation carries the readable source number beside the exact id', () => {
  assert.equal(
    businessSourceRouteFor('PURCHASE_RECEIPT', 16, {
      keyword: 'PR-001',
      source: 'finance-payable',
    }),
    '/erp/warehouse/inbound?receipt_id=16&link_keyword=PR-001&link_source=finance-payable&link_fields=document_no%2Csource_no'
  )
})

test('business source inventory navigation uses the posted fact itself as the ledger source', () => {
  assert.equal(
    businessSourceInventoryRouteFor('production', 21),
    '/erp/warehouse/inventory?source_type=PRODUCTION_FACT&source_id=21&view=txns'
  )
  assert.equal(
    businessSourceInventoryRouteFor('outsourcing', 22),
    '/erp/warehouse/inventory?source_type=OUTSOURCING_FACT&source_id=22&view=txns'
  )
  assert.equal(
    businessSourceInventoryRouteFor('shipments', 23),
    '/erp/warehouse/inventory?source_type=SHIPMENT&source_id=23&view=txns'
  )
  assert.equal(businessSourceInventoryRouteFor('reservations', 24), '')
  assert.equal(businessSourceInventoryRouteFor('production', 0), '')
})

test('direct source route keys are consumed by their target pages', () => {
  const pageSource = (relativePath) =>
    readFileSync(
      fileURLToPath(new URL(`../pages/${relativePath}`, import.meta.url)),
      'utf8'
    )

  const contracts = [
    ['SalesOrdersPage.jsx', 'sales_order_id', 'getSalesOrder'],
    ['ProductionOrdersPage.jsx', 'production_order_id', 'getProductionOrder'],
    [
      'OutsourcingOrdersPage.jsx',
      'outsourcing_order_id',
      'getOutsourcingOrder',
    ],
    [
      'OutsourcingOrdersPage.jsx',
      'outsourcing_fact_id',
      'readOutsourcingFact',
    ],
    ['PurchaseOrdersPage.jsx', 'purchase_order_id', 'getPurchaseOrder'],
    [
      'QualityInspectionsPage.jsx',
      'quality_inspection_id',
      'getQualityInspection',
    ],
  ]
  for (const [page, queryKey, loader] of contracts) {
    const source =
      page === 'OutsourcingOrdersPage.jsx'
        ? readFileSync(
            new URL(
              '../components/outsourcing-orders/useOutsourcingOrderQuery.mjs',
              import.meta.url
            ),
            'utf8'
          )
        : pageSource(page)
    assert.match(source, new RegExp(`["']${queryKey}["']`, 'u'))
    assert.match(source, new RegExp(`\\b${loader}\\b`, 'u'))
  }

  const productionFacts = readFileSync(
    new URL(
      '../components/operational-facts/useOperationalFactQuery.mjs',
      import.meta.url
    ),
    'utf8'
  )
  assert.match(productionFacts, /'fact_id'/u)
  assert.match(productionFacts, /await readProductionFact\(routeFactID/u)
  assert.match(
    productionFacts,
    /fact\.id !== routeFactID/u
  )

  const purchaseReceipts = pageSource('PurchaseReceiptsPage.jsx')
  assert.match(purchaseReceipts, /'receipt_id'/u)
  assert.match(purchaseReceipts, /\bgetPurchaseReceipt\b/u)
  assert.match(pageSource('ShipmentsPage.jsx'), /'shipment_id'/u)
})
