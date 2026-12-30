import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

function readSource(relativePath) {
  return readFileSync(
    fileURLToPath(new URL(relativePath, import.meta.url)),
    'utf8'
  )
}

// 查询失败时即使保留上次订单供核对，也要暂停导出。
const orderExportGuard = /const blocked = loading \|\| Boolean\(queryFailure\)[\s\S]*?exportDisabled=\{blocked \|\| exporting \|\| total === 0\}/u

const formalBusinessListCases = [
  {
    title: '主数据',
    path: '../pages/MasterDataPage.jsx',
    completeList: /config\.listAll\(recordListParams,\s*\{ signal \}\)/u,
  },
  {
    title: '销售订单',
    path: '../pages/SalesOrdersPage.jsx',
    exportGuard: orderExportGuard,
    completeList: /return routeSelectedID > 0 \? \{ id: routeSelectedID \} : orderListParams[\s\S]*?exportSalesOrders\(exportParams, \{ signal \}\)[\s\S]*?single \? \{ id: single.id \} : exportParams[\s\S]*?exportSalesWorkbook\(params, delivery, \{ signal \}\)/u,
  },
  {
    title: '采购订单',
    path: '../pages/PurchaseOrdersPage.jsx',
    exportGuard: orderExportGuard,
    completeList: /listAllPurchaseOrders\(orderListParams,\s*\{ signal \}\)/u,
  },
  {
    title: '采购入库',
    path: '../pages/PurchaseReceiptsPage.jsx',
    completeList:
      /listAllPurchaseReceipts\(receiptListParams,\s*\{\s*signal,\s*\}\)/u,
  },
  {
    title: '质量检验',
    path: '../pages/QualityInspectionsPage.jsx',
    queryPath: '../components/quality-inspections/qualityInspectionQueries.mjs',
    completeList: /loadQualityInspectionList\(\{ \.\.\.query, signal, all: true \}\)/u,
  },
  {
    title: '库存台账',
    path: '../pages/InventoryLedgerPage.jsx',
    completeList: /loadInventoryList\(\{ signal, all: true \}\)/u,
  },
  {
    title: '物料清单',
    path: '../pages/BOMVersionsPage.jsx',
    completeList: /listAllBOMVersions\(bomListParams,\s*\{ signal \}\)/u,
  },
  {
    title: '出货单',
    path: '../pages/ShipmentsPage.jsx',
    completeList: /listAllShipments\(shipmentListParams,\s*\{ signal \}\)/u,
  },
  {
    title: '委外订单',
    path: '../pages/OutsourcingOrdersPage.jsx',
    queryPath: '../components/outsourcing-orders/useOutsourcingOrderQuery.mjs',
    completeList:
      /listAllOutsourcingOrders\(outsourcingListParams,\s*\{\s*signal,\s*\}\)/u,
  },
  {
    title: '业务记录',
    path: '../pages/OperationalFactsPage.jsx',
    queryPath: '../components/operational-facts/useOperationalFactQuery.mjs',
    completeList: /activeConfig\.listAll\(/u,
  },
  {
    title: '生产订单',
    path: '../pages/ProductionOrdersPage.jsx',
    completeList:
      /listAllProductionOrders\(productionOrderListParams,\s*\{\s*signal,\s*\}\)/u,
  },
]

for (const pageCase of formalBusinessListCases) {
  test(`${pageCase.title}: exports the complete filtered result in the active column order`, () => {
    const source = readSource(pageCase.path)

    assert.match(source, /useBusinessListExport\(\{/u)
    assert.match(
      readSource(pageCase.queryPath || pageCase.path),
      pageCase.completeList
    )
    assert.match(source, pageCase.exportGuard ?? /exportDisabled=\{loading \|\| exporting\b/u)
    assert.ok(
      source.includes('BusinessListToolbarActions') ||
        source.includes('列设置'),
      `${pageCase.path} must expose column ordering`
    )
    assert.ok(
      source.includes('columnOrderModal') ||
        source.includes('<ColumnOrderModal'),
      `${pageCase.path} must mount the column-order panel`
    )
    assert.doesNotMatch(source, /downloadBusinessList/u)
  })
}

test('config-driven lists expose strict complete-pagination readers', () => {
  const masterDataConfig = readSource(
    '../components/master-data/masterDataPageConfig.mjs'
  )
  const operationalFactConfig = readSource(
    '../components/operational-facts/operationalFactPageConfig.mjs'
  )

  for (const listAllName of [
    'listAllCustomers',
    'listAllSuppliers',
    'listAllMaterials',
    'listAllProcesses',
    'listAllProducts',
    'listAllProductSKUs',
  ]) {
    assert.match(masterDataConfig, new RegExp(`listAll: ${listAllName}`, 'u'))
  }
  for (const listAllName of [
    'listAllProductionFacts',
    'listAllOutsourcingFacts',
    'listAllShipments',
    'listAllStockReservations',
    'listAllFinanceFacts',
  ]) {
    assert.match(
      operationalFactConfig,
      new RegExp(`listAll: ${listAllName}`, 'u')
    )
  }
})

test('finance keeps complete filtered export and production exceptions stay non-exportable', () => {
  const finance = readSource('../components/finance/useFinancePaymentExports.mjs')
  const workflowModule = readSource('../pages/WorkflowBusinessModulePage.jsx')
  const productionException = readSource(
    '../components/production-exceptions/ProductionExceptionDecisionPanel.jsx'
  )

  assert.match(finance, /listAllFinancePayments\(/u)
  assert.match(finance, /listAllFinanceCreditNotes\(/u)
  assert.match(workflowModule, /showExport=\{false\}/u)
  assert.match(productionException, /showExport=\{false\}/u)
})

test('业务列表统一下载 Excel，保留原筛选、权限和独立专项导出', () => {
  const toolbar = readSource('../components/business-list/BusinessListToolbarActions.jsx')
  assert.match(toolbar, /showExport \? \[\{[\s\S]*?导出筛选结果（Excel）[\s\S]*?onClick: onExport,/u)
  assert.match(toolbar, /!column\.hiddenByEffectiveFieldPolicy/u)
  assert.match(toolbar, /businessWorkbookBlob\([\s\S]*?if \(!current\(\) \|\| owner !== getToken\(AUTH_SCOPE.ADMIN\)\) return false[\s\S]*?downloadBlob\(blob, `\$\{filename\}\.xlsx`\)/u)
  for (const file of [
    ...formalBusinessListCases.map(({ path }) => path),
    '../pages/AuditLogsPage.jsx',
    '../pages/HistoryRecordsPage.jsx',
    '../components/purchase-orders/PurchaseOrderOperationPanel.jsx',
    '../pages/FinancePaymentsPage.jsx',
    '../components/finance/FinanceCreditNotesPanel.jsx',
  ]) {
    const source = readSource(file)
    assert.match(source, /(?:onExport|exportOrders)=\{export\w+\}/u, file)
    assert.doesNotMatch(source, /onExportExcel|\.csv/iu, file)
  }
  for (const file of [
    '../components/workbench/SalesOrderSummaryPanel.jsx',
    '../components/outsourcing-orders/OutsourcingOrderSummaryPanel.jsx',
    '../components/business-visualizations/PurchaseFollowupPanel.jsx',
    '../components/finance/FinanceStatementPanel.jsx',
  ]) assert.match(readSource(file), /onClick=\{exportRows\}/u, file)
  for (const file of [
    '../components/business-list/BusinessListToolbarActions.jsx',
    '../components/finance/useFinancePaymentExports.mjs',
    '../components/finance/FinanceStatementPanel.jsx',
    '../hooks/useBusinessListExport.js',
  ]) assert.doesNotMatch(readSource(file), /csv|onExportExcel/iu, file)
})
