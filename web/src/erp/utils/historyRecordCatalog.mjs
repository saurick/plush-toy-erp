import { PRODUCT_SKU_LABEL } from './referenceSelectOptions.mjs'
import { businessStatusTone } from './businessStatusTone.mjs'
import {
  OutsourcingOrderStatus,
  ProductionOrderStatus,
  PurchaseOrderStatus,
  SalesOrderStatus,
} from '../../common/consts/statuses.generated.mjs'
import { resolveBusinessStatusCounts } from './businessStatusCounts.mjs'
import { PermissionCode } from '../../common/consts/permissions.generated.mjs'

import {
  SALES_ORDER_STATUS_LABELS,
  PURCHASE_ORDER_STATUS_LABELS,
  OUTSOURCING_ORDER_STATUS_LABELS,
} from './masterDataOrderView.mjs'
import { PRODUCTION_ORDER_STATUS_META } from './productionOrderModel.mjs'

// Only terminal states supported by each history endpoint are valid filters.
function orderHistoryStates(closed, canceled, labels) {
  return [
    { value: '', label: '全部历史状态' },
    { value: closed, label: labels[closed] },
    { value: canceled, label: labels[canceled] },
  ]
}

function recordStatus(source, record) {
  if (source.kind === 'master') {
    if (record.is_active === false) return { label: '已停用', tone: 'neutral' }
    if (record.is_active === true) return { label: '已启用', tone: 'success' }
    return null
  }
  const key = record[source.statusParam]
  return source.historyStatusOptions.find((entry) => entry.value && entry.value === key)
}

export function validHistoryStatus(source, value) {
  return source?.historyStatusOptions.some((option) => option.value === value) ? value : ''
}

function text(value, fallback = '-') {
  const normalized = String(value ?? '').trim()
  return normalized || fallback
}

function snapshotName(snapshot) {
  return snapshot && typeof snapshot === 'object'
    ? text(snapshot.name || snapshot.short_name, '')
    : ''
}

function joinSummary(values = [], { emptyText = '-' } = {}) {
  return (
    values
      .map((value) => text(value, ''))
      .filter(Boolean)
      .join(' ') || emptyText
  )
}

function historyPath(path, params = {}) {
  const searchParams = new URLSearchParams({ scope: 'history' })
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim()) {
      searchParams.set(key, String(value))
    }
  })
  return `${path}?${searchParams.toString()}`
}

function masterRecord(
  source,
  record,
  { codeKey = 'code', nameKey = 'name' } = {},
  { emptyText } = {}
) {
  const code = text(record?.[codeKey], '')
  const name = text(record?.[nameKey], '')
  return {
    key: `${source.key}:${record?.id}`,
    sourceKey: source.key,
    sourceLabel: source.label,
    primary: code || (emptyText ?? '未编号记录'),
    secondary: name || (emptyText ?? '-'),
    summary: joinSummary([
      record?.short_name,
      record?.style_no,
      record?.customer_style_no,
      record?.category,
      record?.spec,
      record?.color,
      record?.size,
      record?.note,
    ], { emptyText }),
    updatedAt: record?.updated_at,
    createdAt: record?.created_at,
    link: historyPath(source.menuPath, {
      catalog: source.catalog,
      keyword: code || name,
    }),
  }
}

function sourceOrderRecord(source, record, config, { emptyText } = {}) {
  return {
    key: `${source.key}:${record?.id}`,
    sourceKey: source.key,
    sourceLabel: source.label,
    ...(source.documentType ? { documentType: source.documentType, documentID: record?.id } : {}),
    primary: text(record?.[config.numberKey], emptyText ?? '未编号记录'),
    secondary: text(config.secondary(record), emptyText ?? '-'),
    summary: joinSummary(config.summary(record), { emptyText }),
    updatedAt: record?.updated_at,
    createdAt: record?.created_at,
    link: historyPath(source.menuPath, source.documentType
      ? { [config.routeIDKey]: record.id }
      : { product_id: record.product_id, keyword: record.version }),
  }
}

function masterSource(config) {
  const source = {
    kind: 'master',
    statusParam: '',
    historyStatusOptions: [],
    ...config,
  }
  return Object.freeze({
    ...source,
    normalize: (record, options) => masterRecord(source, record, config.recordConfig, options),
  })
}

function orderSource(config) {
  const source = { kind: 'order', statusCounts: true, ...config }
  return Object.freeze({
    ...source,
    normalize: (record, options) =>
      sourceOrderRecord(source, record, config.recordConfig, options),
  })
}

export const HISTORY_RECORD_SOURCES = Object.freeze([
  masterSource({
    key: 'customers',
    primaryLabel: '客户编号',
    secondaryLabel: '客户名称',
    label: '客户档案',
    menuPath: '/erp/master/partners/customers',
    responseKey: 'customers',
    readPermissions: [PermissionCode.CUSTOMER_READ],
  }),
  masterSource({
    key: 'suppliers',
    primaryLabel: '供应商编号',
    secondaryLabel: '供应商或加工厂名称',
    label: '供应商与加工厂',
    menuPath: '/erp/master/partners/suppliers',
    responseKey: 'suppliers',
    readPermissions: [PermissionCode.SUPPLIER_READ],
  }),
  masterSource({
    key: 'materials',
    primaryLabel: '材料编号',
    secondaryLabel: '材料名称',
    label: '材料档案',
    menuPath: '/erp/master/materials',
    responseKey: 'materials',
    readPermissions: [PermissionCode.MATERIAL_READ],
  }),
  masterSource({
    key: 'products',
    primaryLabel: '产品编号',
    secondaryLabel: '产品名称',
    label: '产品档案',
    menuPath: '/erp/master/products',
    responseKey: 'products',
    readPermissions: [PermissionCode.PRODUCT_READ],
    catalog: 'products',
  }),
  masterSource({
    key: 'product_skus',
    primaryLabel: '规格编号（SKU）',
    secondaryLabel: '规格名称（SKU）',
    label: PRODUCT_SKU_LABEL,
    menuPath: '/erp/master/products',
    responseKey: 'product_skus',
    readPermissions: [PermissionCode.PRODUCT_SKU_READ],
    catalog: 'product_skus',
    recordConfig: { codeKey: 'sku_code', nameKey: 'sku_name' },
  }),
  masterSource({
    key: 'processes',
    primaryLabel: '环节编号',
    secondaryLabel: '环节名称',
    label: '加工环节',
    menuPath: '/erp/engineering/processes',
    responseKey: 'processes',
    readPermissions: [PermissionCode.PROCESS_READ],
  }),
  orderSource({
    key: 'sales_orders',
    primaryLabel: '销售订单号',
    secondaryLabel: '客户',
    documentType: 'sales_order',
    label: '销售订单',
    menuPath: '/erp/sales/project-orders/sales-orders',
    responseKey: 'sales_orders',
    readPermissions: [PermissionCode.SALES_ORDER_READ],
    statusParam: 'lifecycle_status',
    historyStatusOptions: orderHistoryStates(SalesOrderStatus.CLOSED, SalesOrderStatus.CANCELED, SALES_ORDER_STATUS_LABELS),
    recordConfig: {
      numberKey: 'order_no',
      routeIDKey: 'sales_order_id',
      secondary: (record) =>
        snapshotName(record?.customer_snapshot) || record?.customer_name,
      summary: (record) => [record?.customer_order_no, record?.sales_owner, record?.settlement_reason, record?.note],
    },
  }),
  orderSource({
    key: 'purchase_orders',
    primaryLabel: '采购订单号',
    secondaryLabel: '供应商',
    documentType: 'purchase_order',
    label: '采购订单',
    menuPath: '/erp/purchase/accessories',
    responseKey: 'purchase_orders',
    readPermissions: [PermissionCode.PURCHASE_ORDER_READ],
    statusParam: 'lifecycle_status',
    historyStatusOptions: orderHistoryStates(PurchaseOrderStatus.CLOSED, PurchaseOrderStatus.CANCELED, PURCHASE_ORDER_STATUS_LABELS),
    recordConfig: {
      numberKey: 'purchase_order_no',
      routeIDKey: 'purchase_order_id',
      secondary: (record) =>
        snapshotName(record?.supplier_snapshot),
      summary: (record) => [record?.supplier_purchase_order_no, record?.settlement_reason, record?.note],
    },
  }),
  orderSource({
    key: 'outsourcing_orders',
    primaryLabel: '委外订单号',
    secondaryLabel: '加工厂',
    documentType: 'outsourcing_order',
    label: '委外订单',
    menuPath: '/erp/purchase/processing-contracts',
    responseKey: 'outsourcing_orders',
    readPermissions: [PermissionCode.OUTSOURCING_ORDER_READ],
    statusParam: 'lifecycle_status',
    historyStatusOptions: orderHistoryStates(OutsourcingOrderStatus.CLOSED, OutsourcingOrderStatus.CANCELED, OUTSOURCING_ORDER_STATUS_LABELS),
    recordConfig: {
      numberKey: 'outsourcing_order_no',
      routeIDKey: 'outsourcing_order_id',
      secondary: (record) => snapshotName(record?.supplier_snapshot),
      summary: (record) => [record?.source_order_no, record?.settlement_reason, record?.note],
    },
  }),
  orderSource({
    key: 'production_orders',
    primaryLabel: '生产订单号',
    secondaryLabel: '备注',
    documentType: 'production_order',
    label: '生产订单',
    menuPath: '/erp/production/orders',
    responseKey: 'production_orders',
    readPermissions: [PermissionCode.PMC_PLAN_READ, PermissionCode.PRODUCTION_WIP_READ],
    permissionMode: 'any',
    statusParam: 'status',
    historyStatusOptions: orderHistoryStates(ProductionOrderStatus.CLOSED, ProductionOrderStatus.CANCELLED, {
      [ProductionOrderStatus.CLOSED]: PRODUCTION_ORDER_STATUS_META[ProductionOrderStatus.CLOSED].label,
      [ProductionOrderStatus.CANCELLED]: PRODUCTION_ORDER_STATUS_META[ProductionOrderStatus.CANCELLED].label,
    }),
    recordConfig: {
      numberKey: 'order_no',
      routeIDKey: 'production_order_id',
      secondary: (record) => record?.note,
      summary: (record) => [record?.close_reason, record?.cancel_reason],
    },
  }),
  orderSource({
    key: 'bom_versions',
    primaryLabel: 'BOM 版本号',
    secondaryLabel: '来源订单号',
    statusCounts: false,
    label: 'BOM 版本',
    menuPath: '/erp/purchase/material-bom',
    responseKey: 'bom_versions',
    readPermissions: [PermissionCode.BOM_READ],
    statusParam: 'status',
    historyStatusOptions: [
      { value: '', label: '全部历史状态' },
      { value: 'ARCHIVED', label: '已归档', tone: 'closed' },
    ],
    recordConfig: {
      numberKey: 'version',
      secondary: (record) => record?.source_order_no,
      summary: (record) => [record?.designer, record?.maker, record?.note],
    },
  }),
])

export function getAvailableHistorySources({
  visibleMenuPaths = [],
  canReadPermission = () => false,
} = {}) {
  const visiblePathSet = new Set(visibleMenuPaths)
  return HISTORY_RECORD_SOURCES.filter((source) => {
    if (!visiblePathSet.has(source.menuPath)) return false
    const permissions = source.readPermissions || []
    return source.permissionMode === 'any'
      ? permissions.some((permission) => canReadPermission(permission))
      : permissions.every((permission) => canReadPermission(permission))
  })
}

// 集中查询服务于资料维护、单据管理、财务核对和监督；来源读取权仍独立校验。
const HISTORY_CENTER_PURPOSE_PERMISSIONS = Object.freeze([
  PermissionCode.CUSTOMER_UPDATE,
  PermissionCode.SUPPLIER_UPDATE,
  PermissionCode.MATERIAL_UPDATE,
  PermissionCode.PRODUCT_UPDATE,
  PermissionCode.PRODUCT_SKU_UPDATE,
  PermissionCode.PROCESS_UPDATE,
  PermissionCode.BOM_UPDATE,
  PermissionCode.SALES_ORDER_UPDATE,
  PermissionCode.PURCHASE_ORDER_UPDATE,
  PermissionCode.OUTSOURCING_ORDER_UPDATE,
  PermissionCode.PMC_PLAN_UPDATE,
  PermissionCode.PRODUCTION_WIP_ASSIGN,
  PermissionCode.WORKFLOW_TASK_SUPERVISE,
  PermissionCode.FINANCE_RECEIVABLE_READ,
  PermissionCode.FINANCE_PAYABLE_READ,
  PermissionCode.FINANCE_INVOICE_READ,
  PermissionCode.FINANCE_RECONCILIATION_READ,
  PermissionCode.FINANCE_PAYMENT_READ,
  PermissionCode.FINANCE_REPORT_READ,
])

export function getHistoryCenterSources({
  visibleMenuPaths = [],
  canReadPermission = () => false,
  isSuperAdmin = false,
} = {}) {
  if (!isSuperAdmin && !HISTORY_CENTER_PURPOSE_PERMISSIONS.some(canReadPermission)) {
    return []
  }
  return getAvailableHistorySources({ visibleMenuPaths, canReadPermission })
}

export function buildHistoryListParams(
  source,
  { keyword = '', status = '' } = {}
) {
  const params = {
    keyword: text(keyword, ''),
    lifecycle_scope: 'history',
  }
  if (source?.statusParam && validHistoryStatus(source, status)) {
    params[source.statusParam] = status
  }
  return params
}

export function normalizeHistoryRecords(source, records = [], options = {}) {
  if (!source || typeof source.normalize !== 'function') return []
  return (Array.isArray(records) ? records : [])
    .filter((record) => Number.isSafeInteger(record?.id) && record.id > 0)
    .map((record) => {
      const state = recordStatus(source, record)
      return {
        ...source.normalize(record, options),
        status: state?.label || (options.emptyText ?? '状态未记录'),
        inactive: source.kind === 'master' && record.is_active === false,
        statusTone: state?.tone || businessStatusTone(source.documentType, state?.value),
      }
    })
}

export function resolveHistoryStatusCounts(source, response) {
  if (source?.statusCounts) return resolveBusinessStatusCounts(response)
  const states = source?.historyStatusOptions?.filter((option) => option.value) || []
  // A single history state covers the full query, including unloaded pages.
  return states.length === 1 && Number.isSafeInteger(response?.total) && response.total >= 0
    ? { [states[0].value]: response.total }
    : null
}
