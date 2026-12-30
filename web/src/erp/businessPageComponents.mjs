import { lazyWithDynamicImportRetry as lazyRoute } from '@/common/utils/lazyImportRetry.mjs'
import { BUSINESS_ROUTE_PATHS } from '../common/consts/businessRoutePaths.mjs'

// 只共享内容相同的业务页。收货与异常在任务内直接打开办理面板，桌面仍由各自外壳负责。
export const SalesOrdersPage = lazyRoute(() => import('./pages/SalesOrdersPage.jsx'))
export const PurchaseOrdersPage = lazyRoute(() => import('./pages/PurchaseOrdersPage.jsx'))
export const OutsourcingOrdersPage = lazyRoute(() => import('./pages/OutsourcingOrdersPage.jsx'))
export const QualityInspectionsPage = lazyRoute(() => import('./pages/QualityInspectionsPage.jsx'))
export const InventoryLedgerPage = lazyRoute(() => import('./pages/InventoryLedgerPage.jsx'))
export const ProductionOrdersPage = lazyRoute(() => import('./pages/ProductionOrdersPage.jsx'))
export const ShipmentsPage = lazyRoute(() => import('./pages/ShipmentsPage.jsx'))
export const FinancePaymentsPage = lazyRoute(() => import('./pages/FinancePaymentsPage.jsx'))
export const OperationalFactPage = lazyRoute(() => import('./pages/OperationalFactPage.jsx'))
export const BOMVersionsPage = lazyRoute(() => import('./pages/BOMVersionsPage.jsx'))

export const factModuleByPath = new Map([
  [BUSINESS_ROUTE_PATHS.productionProgress, 'production-progress'],
  [BUSINESS_ROUTE_PATHS.receivables, 'receivables'],
  [BUSINESS_ROUTE_PATHS.payables, 'payables'],
  [BUSINESS_ROUTE_PATHS.invoices, 'invoices'],
  [BUSINESS_ROUTE_PATHS.reconciliation, 'reconciliation'],
])

export const sharedPageByPath = new Map([
  ...Array.from(factModuleByPath.keys(), (path) => [path, OperationalFactPage]),
  [BUSINESS_ROUTE_PATHS.salesOrders, SalesOrdersPage],
  [BUSINESS_ROUTE_PATHS.purchaseOrders, PurchaseOrdersPage],
  [BUSINESS_ROUTE_PATHS.processingContracts, OutsourcingOrdersPage],
  [BUSINESS_ROUTE_PATHS.qualityInspections, QualityInspectionsPage],
  [BUSINESS_ROUTE_PATHS.inventory, InventoryLedgerPage],
  [BUSINESS_ROUTE_PATHS.productionOrders, ProductionOrdersPage],
  [BUSINESS_ROUTE_PATHS.shipments, ShipmentsPage],
  [BUSINESS_ROUTE_PATHS.financePayments, FinancePaymentsPage],
  ['/erp/purchase/material-bom', BOMVersionsPage],
])
